const STORAGE_KEY = 'ipad_ai_ide_files_v1';
const DEFAULT_FILES = [
  {
    id: 'f1',
    name: 'index.html',
    path: 'index.html',
    content: '<!DOCTYPE html>\n<html>\n<head>\n  <style>\n    body { font-family: sans-serif; background: #111; color: #14b8a6; text-align: center; padding: 40px; }\n  </style>\n</head>\n<body>\n  <h1>Hello from iPad AI IDE!</h1>\n  <script>\n    console.log("Sandbox ready!");\n  <\/script>\n</body>\n</html>'
  }
];

// ---------------------------------------------------------------------------
// Path helpers
// ---------------------------------------------------------------------------
function normPath(p) {
  const parts = String(p || '').replace(/\\/g, '/').split('/').map(s => s.trim()).filter(s => s && s !== '.');
  if (parts.includes('..')) return null;
  return parts.join('/');
}
function baseName(p) { return p.slice(p.lastIndexOf('/') + 1); }
function dirName(p) { return p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''; }
function joinPath(dir, name) { return dir ? dir + '/' + name : name; }
function newId() { return 'f' + Date.now() + Math.floor(Math.random() * 100000); }

// ---------------------------------------------------------------------------
// State (+ migration from older saved versions)
//   files:          every file in the project  { id, name, path, content }
//   folders:        explicit folder paths (so empty folders survive)
//   openIds:        which files are open as tabs (closing a tab never deletes a file)
//   collapsed:      folder paths that are collapsed in the explorer
//   selectedFolder: target folder for "new file" / "new folder"
// ---------------------------------------------------------------------------
let state = null;
try { state = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch (_) {}
if (!state || !Array.isArray(state.files) || !state.files.length) {
  state = { files: JSON.parse(JSON.stringify(DEFAULT_FILES)), folders: [], activeId: 'f1' };
}
if (!Array.isArray(state.folders)) state.folders = [];
if (!Array.isArray(state.collapsed)) state.collapsed = [];
if (typeof state.selectedFolder !== 'string') state.selectedFolder = '';

(function migrate() {
  const seen = new Set();
  state.files.forEach(f => {
    if (typeof f.content !== 'string') f.content = '';
    let p = normPath(f.path || f.name) || normPath(f.name) || 'untitled';
    // De-duplicate identical paths from older versions (e.g. same file opened twice)
    if (seen.has(p)) {
      const dir = dirName(p), base = baseName(p), dot = base.lastIndexOf('.');
      const stem = dot > 0 ? base.slice(0, dot) : base, ext = dot > 0 ? base.slice(dot) : '';
      let n = 2, cand;
      do { cand = joinPath(dir, stem + '-' + n + ext); n++; } while (seen.has(cand));
      p = cand;
    }
    seen.add(p);
    f.path = p;
    f.name = baseName(p);
    ensureFolder(dirName(p));
  });
  if (!Array.isArray(state.openIds)) state.openIds = state.files.map(f => f.id);
})();

let syncTimer = null;
let saveState = () => {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch (e) { console.warn('Could not save state:', e); }
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { if (typeof updateDetachedPreview === 'function') updateDetachedPreview(); }, 400);
};

const getActiveFile = () => state.files.find(f => f.id === state.activeId) || state.files[0];

// Keep state internally consistent (call after any structural change)
function normalizeState() {
  if (!state.files.length) {
    state.files.push({ id: newId(), name: 'index.html', path: 'index.html', content: '' });
  }
  const ids = new Set(state.files.map(f => f.id));
  state.openIds = state.openIds.filter((id, i, a) => ids.has(id) && a.indexOf(id) === i);
  if (!ids.has(state.activeId)) state.activeId = state.openIds[0] || state.files[0].id;
  if (!state.openIds.includes(state.activeId)) state.openIds.push(state.activeId);
}

// ---------------------------------------------------------------------------
// Folder / file model
// ---------------------------------------------------------------------------
function ensureFolder(path) {
  if (!path) return;
  const parts = path.split('/').filter(Boolean);
  for (let i = 1; i <= parts.length; i++) {
    const folderPath = parts.slice(0, i).join('/');
    if (!state.folders.includes(folderPath)) state.folders.push(folderPath);
  }
}

function isFolder(path) {
  return !!path && (state.folders.includes(path) || state.files.some(f => f.path.startsWith(path + '/')));
}

// A path is blocked if a file already sits where a folder (or a parent folder) would need to be
function parentIsFile(path) {
  const parts = path.split('/');
  for (let i = 1; i < parts.length; i++) {
    if (state.files.some(f => f.path === parts.slice(0, i).join('/'))) return true;
  }
  return false;
}

function allFolders() {
  const set = new Set();
  const add = p => {
    const parts = p.split('/').filter(Boolean);
    for (let i = 1; i <= parts.length; i++) set.add(parts.slice(0, i).join('/'));
  };
  state.folders.forEach(add);
  state.files.forEach(f => add(dirName(f.path)));
  return [...set].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

// Direct child folders of folderPath only
function getSubFolders(folderPath) {
  const prefix = folderPath ? folderPath + '/' : '';
  const out = new Set();
  const consider = p => {
    if (!p || p === folderPath || !p.startsWith(prefix)) return;
    const seg = p.slice(prefix.length).split('/')[0];
    if (seg) out.add(prefix + seg);
  };
  state.folders.forEach(consider);
  state.files.forEach(f => consider(dirName(f.path)));
  return [...out];
}

function getFilesInFolder(folderPath) {
  return state.files.filter(f => dirName(f.path) === folderPath);
}

// Find a file by full path first; fall back to bare file name (used by the AI helper)
function findFile(ref) {
  if (!ref) return null;
  const r = normPath(ref);
  if (!r) return null;
  const exact = state.files.find(x => x.path === r);
  if (exact) return exact;
  const byName = state.files.filter(x => x.name === r);
  if (!byName.length) return null;
  return byName.find(x => x.id === state.activeId) || byName[0];
}

function createFile(rawPath, content = '', silent = false) {
  const warn = m => { if (!silent) alert(m); };
  const path = normPath(rawPath);
  if (!path) { warn('Invalid file path.'); return null; }
  const existing = state.files.find(f => f.path === path);
  if (existing) return existing;
  if (isFolder(path)) { warn('A folder named "' + path + '" already exists.'); return null; }
  if (parentIsFile(path)) { warn('A file is in the way of that folder path.'); return null; }
  ensureFolder(dirName(path));
  const f = { id: newId(), name: baseName(path), path, content };
  state.files.push(f);
  return f;
}

function createFolder(rawPath) {
  const path = normPath(rawPath);
  if (!path) { alert('Invalid folder path.'); return null; }
  if (state.files.some(f => f.path === path) || parentIsFile(path)) {
    alert('A file is in the way of that folder path.');
    return null;
  }
  ensureFolder(path);
  // make sure it and its parents are visible
  state.collapsed = state.collapsed.filter(c => c !== path && !path.startsWith(c + '/'));
  state.selectedFolder = path;
  return path;
}

function relocateFile(file, rawNewPath) {
  const newPath = normPath(rawNewPath);
  if (!newPath) { alert('Invalid path.'); return false; }
  if (newPath === file.path) return true;
  if (state.files.some(f => f.path === newPath && f.id !== file.id)) { alert('"' + newPath + '" already exists.'); return false; }
  if (isFolder(newPath)) { alert('A folder named "' + newPath + '" already exists.'); return false; }
  if (parentIsFile(newPath)) { alert('A file is in the way of that folder path.'); return false; }
  ensureFolder(dirName(newPath));
  file.path = newPath;
  file.name = baseName(newPath);
  return true;
}

function relocateFolder(oldPath, rawNewPath) {
  const newPath = normPath(rawNewPath);
  if (!newPath) { alert('Invalid folder path.'); return false; }
  if (newPath === oldPath) return true;
  if (newPath.startsWith(oldPath + '/')) { alert("A folder can't be moved into itself."); return false; }
  if (isFolder(newPath) || state.files.some(f => f.path === newPath)) { alert('"' + newPath + '" already exists.'); return false; }
  if (parentIsFile(newPath)) { alert('A file is in the way of that folder path.'); return false; }
  const remap = p => p === oldPath ? newPath : (p.startsWith(oldPath + '/') ? newPath + p.slice(oldPath.length) : p);
  state.files.forEach(f => { f.path = remap(f.path); f.name = baseName(f.path); });
  state.folders = [...new Set(state.folders.map(remap))];
  state.collapsed = state.collapsed.map(remap);
  state.selectedFolder = remap(state.selectedFolder);
  ensureFolder(newPath);
  return true;
}

function deleteFileById(id) {
  state.files = state.files.filter(f => f.id !== id);
  state.openIds = state.openIds.filter(x => x !== id);
}

function deleteFolderPath(folderPath) {
  const ids = state.files.filter(f => f.path.startsWith(folderPath + '/')).map(f => f.id);
  state.files = state.files.filter(f => !ids.includes(f.id));
  state.openIds = state.openIds.filter(x => !ids.includes(x));
  state.folders = state.folders.filter(f => f !== folderPath && !f.startsWith(folderPath + '/'));
  state.collapsed = state.collapsed.filter(f => f !== folderPath && !f.startsWith(folderPath + '/'));
  if (state.selectedFolder === folderPath || state.selectedFolder.startsWith(folderPath + '/')) {
    state.selectedFolder = dirName(folderPath);
  }
}

function revealFile(file) {
  const dir = dirName(file.path);
  state.collapsed = state.collapsed.filter(c => !(dir === c || dir.startsWith(c + '/')));
}

function openFile(id) {
  const f = state.files.find(x => x.id === id);
  if (!f) return;
  if (!state.openIds.includes(id)) state.openIds.push(id);
  state.activeId = id;
  state.selectedFolder = dirName(f.path);
  revealFile(f);
  saveState(); loadActiveFile();
  if (window.innerWidth <= 760) document.getElementById('sidebar').classList.add('collapsed');
}

function closeTab(id) {
  const idx = state.openIds.indexOf(id);
  if (idx === -1 || state.openIds.length <= 1) return;
  state.openIds.splice(idx, 1);
  if (state.activeId === id) state.activeId = state.openIds[Math.min(idx, state.openIds.length - 1)];
  saveState(); loadActiveFile();
}

// ---------------------------------------------------------------------------
// Explorer UI
// ---------------------------------------------------------------------------
function escHtml(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function fileIcon(name) {
  const n = name.toLowerCase();
  if (n.endsWith('.html') || n.endsWith('.htm')) return '🌐';
  if (n.endsWith('.css')) return '🎨';
  if (n.endsWith('.js') || n.endsWith('.mjs') || n.endsWith('.ts')) return '⚡';
  if (n.endsWith('.json')) return '📋';
  if (n.endsWith('.md')) return '📝';
  if (n.endsWith('.py')) return '🐍';
  if (n.endsWith('.png') || n.endsWith('.jpg') || n.endsWith('.jpeg') || n.endsWith('.svg') || n.endsWith('.ico') || n.endsWith('.gif') || n.endsWith('.webp')) return '🖼️';
  return '📄';
}

const byLabel = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

function renderFileTree() {
  const container = document.getElementById('file-tree');
  if (!container) return;
  const scroll = container.scrollTop;
  container.innerHTML = '';

  const root = document.createElement('div');
  root.className = 'tree-item tree-root' + (!state.selectedFolder ? ' selected-folder' : '');
  root.innerHTML = '<span class="chev"></span><span class="icon">🗂️</span><span class="label">Project root</span>';
  root.onclick = () => { state.selectedFolder = ''; saveState(); renderFileTree(); };
  container.appendChild(root);

  buildTreeLevel(container, '', 0);
  container.scrollTop = scroll;
}

function moreButton(onTap) {
  const b = document.createElement('span');
  b.className = 'more';
  b.textContent = '⋯';
  b.title = 'Actions';
  b.onclick = (e) => { e.stopPropagation(); onTap(); };
  return b;
}

function buildTreeLevel(container, folderPath, depth) {
  const pad = 8 + depth * 14;

  getSubFolders(folderPath).sort((a, b) => byLabel(baseName(a), baseName(b))).forEach(folder => {
    const collapsed = state.collapsed.includes(folder);
    const el = document.createElement('div');
    el.className = 'tree-item tree-folder' + (state.selectedFolder === folder ? ' selected-folder' : '');
    el.style.paddingLeft = pad + 'px';
    el.innerHTML =
      `<span class="chev">${collapsed ? '▸' : '▾'}</span>` +
      `<span class="icon">${collapsed ? '📁' : '📂'}</span>` +
      `<span class="label">${escHtml(baseName(folder))}</span>`;
    el.appendChild(moreButton(() => showFolderMenu(folder)));
    el.onclick = () => {
      state.collapsed = collapsed ? state.collapsed.filter(c => c !== folder) : [...state.collapsed, folder];
      state.selectedFolder = folder;
      saveState(); renderFileTree();
    };
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); showFolderMenu(folder); });
    container.appendChild(el);
    if (!collapsed) buildTreeLevel(container, folder, depth + 1);
  });

  getFilesInFolder(folderPath).sort((a, b) => byLabel(a.name, b.name)).forEach(file => {
    const el = document.createElement('div');
    el.className = 'tree-item tree-file' + (file.id === state.activeId ? ' active' : '');
    el.style.paddingLeft = pad + 'px';
    el.title = file.path;
    el.innerHTML =
      `<span class="chev"></span>` +
      `<span class="icon">${fileIcon(file.name)}</span>` +
      `<span class="label">${escHtml(file.name)}</span>`;
    el.appendChild(moreButton(() => showFileMenu(file)));
    el.onclick = () => openFile(file.id);
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); showFileMenu(file); });
    container.appendChild(el);
  });
}

// Bottom-sheet action menu (replaces numbered prompt() menus)
function actionSheet(title, items) {
  const old = document.getElementById('action-sheet');
  if (old) old.remove();
  const overlay = document.createElement('div');
  overlay.id = 'action-sheet';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:95;background:rgba(0,0,0,.6);display:flex;align-items:flex-end;justify-content:center;padding:12px;';
  const box = document.createElement('div');
  box.style.cssText = 'width:100%;max-width:420px;max-height:75dvh;overflow-y:auto;background:var(--panel);border:1px solid var(--border);border-radius:12px;padding:8px;display:flex;flex-direction:column;gap:6px;';
  const h = document.createElement('div');
  h.textContent = title;
  h.style.cssText = 'padding:6px 8px;font-size:12px;color:var(--muted);word-break:break-all;';
  box.appendChild(h);
  items.forEach(it => {
    const b = document.createElement('button');
    b.textContent = it.label;
    b.style.cssText = 'text-align:left;padding:12px 14px;font-size:15px;white-space:normal;';
    if (it.danger) b.style.color = '#f87171';
    b.onclick = () => { overlay.remove(); it.run(); };
    box.appendChild(b);
  });
  const cancel = document.createElement('button');
  cancel.textContent = 'Cancel';
  cancel.style.cssText = 'padding:12px 14px;font-size:15px;';
  cancel.onclick = () => overlay.remove();
  box.appendChild(cancel);
  overlay.onclick = (e) => { if (e.target === overlay) overlay.remove(); };
  overlay.appendChild(box);
  document.body.appendChild(overlay);
}

// Tap-to-choose destination folder
function pickFolder(title, exclude, cb) {
  const items = [{ label: '/  (project root)', run: () => cb('') }];
  allFolders().forEach(p => {
    if (exclude && (p === exclude || p.startsWith(exclude + '/'))) return;
    items.push({ label: p + '/', run: () => cb(p) });
  });
  actionSheet(title, items);
}

function afterStructureChange() {
  normalizeState();
  saveState();
  loadActiveFile();
}

function showFileMenu(file) {
  actionSheet(file.path, [
    { label: '✏️  Rename', run: () => {
        const n = prompt('New name:', file.name);
        if (!n || !n.trim() || n.trim() === file.name) return;
        if (relocateFile(file, joinPath(dirName(file.path), n.trim()))) afterStructureChange();
      } },
    { label: '📂  Move to folder…', run: () => pickFolder('Move "' + file.name + '" to…', null, (dest) => {
        if (relocateFile(file, joinPath(dest, file.name))) {
          if (dest) state.collapsed = state.collapsed.filter(c => !(dest === c || dest.startsWith(c + '/')));
          afterStructureChange();
        }
      }) },
    { label: '📑  Duplicate', run: () => {
        const dir = dirName(file.path), dot = file.name.lastIndexOf('.');
        const stem = dot > 0 ? file.name.slice(0, dot) : file.name, ext = dot > 0 ? file.name.slice(dot) : '';
        let n = 1, cand;
        do { cand = joinPath(dir, stem + '-copy' + (n > 1 ? n : '') + ext); n++; } while (state.files.some(f => f.path === cand));
        const f = createFile(cand, file.content);
        if (f) { state.openIds.push(f.id); state.activeId = f.id; afterStructureChange(); }
      } },
    { label: '🗑️  Delete', danger: true, run: () => {
        if (!confirm('Delete ' + file.path + '?')) return;
        deleteFileById(file.id);
        afterStructureChange();
      } }
  ]);
}

function showFolderMenu(folder) {
  actionSheet(folder + '/', [
    { label: '📄  New file here', run: () => {
        const n = prompt('New file name (or sub-path) in ' + folder + '/:', 'untitled.js');
        if (!n || !n.trim()) return;
        const f = createFile(joinPath(folder, n.trim()));
        if (f) openFile(f.id);
      } },
    { label: '📁  New subfolder', run: () => {
        const n = prompt('New folder name in ' + folder + '/:', 'new-folder');
        if (!n || !n.trim()) return;
        if (createFolder(joinPath(folder, n.trim()))) { saveState(); renderFileTree(); }
      } },
    { label: '✏️  Rename folder', run: () => {
        const n = prompt('Rename folder to:', baseName(folder));
        if (!n || !n.trim() || n.trim() === baseName(folder)) return;
        if (relocateFolder(folder, joinPath(dirName(folder), n.trim()))) afterStructureChange();
      } },
    { label: '📂  Move folder to…', run: () => pickFolder('Move "' + baseName(folder) + '" to…', folder, (dest) => {
        if (relocateFolder(folder, joinPath(dest, baseName(folder)))) afterStructureChange();
      }) },
    { label: '🗑️  Delete folder and contents', danger: true, run: () => {
        const n = state.files.filter(f => f.path.startsWith(folder + '/')).length;
        if (!confirm('Delete folder "' + folder + '" and its ' + n + ' file(s)?')) return;
        deleteFolderPath(folder);
        afterStructureChange();
      } }
  ]);
}

function modeFor(name) {
  const n = name.toLowerCase();
  if (n.endsWith('.js') || n.endsWith('.mjs') || n.endsWith('.ts') || n.endsWith('.json')) return 'javascript';
  if (n.endsWith('.css')) return 'css';
  if (n.endsWith('.py')) return 'python';
  if (n.endsWith('.md')) return 'markdown';
  if (n.endsWith('.svg') || n.endsWith('.xml')) return 'xml';
  return 'htmlmixed';
}

// Initialize CodeMirror if loaded, otherwise fallback to native dark textarea
const wrap = document.getElementById('editor-wrap');
let editor;
if (window.CodeMirror) {
  const cm = CodeMirror(wrap, {
    theme: 'material-darker',
    lineNumbers: true,
    autoCloseBrackets: true,
    matchBrackets: true,
    tabSize: 2,
    lineWrapping: true
  });
  cm.on('change', () => {
    const f = getActiveFile();
    if (f) { f.content = cm.getValue(); saveState(); }
  });
  editor = {
    cm,
    getValue: () => cm.getValue(),
    setValue: (v) => cm.setValue(v),
    setMode: (m) => cm.setOption('mode', m),
    refresh: () => cm.refresh(),
    undo: () => cm.undo()
  };
  window.editor = editor;
} else {
  const ta = document.createElement('textarea');
  ta.spellcheck = false;
  ta.style.cssText = 'width:100%;height:100%;background:#09090b;color:#f4f4f5;border:none;padding:12px;font-family:monospace;font-size:14px;line-height:1.5;resize:none;outline:none;';
  wrap.appendChild(ta);
  ta.addEventListener('input', () => {
    const f = getActiveFile();
    if (f) { f.content = ta.value; saveState(); }
  });
  editor = {
    getValue: () => ta.value,
    setValue: (v) => { ta.value = v; },
    setMode: () => {},
    refresh: () => {}
  };
}

function renderTabs() {
  const bar = document.getElementById('tabs-bar');
  bar.innerHTML = '';
  const open = state.openIds.map(id => state.files.find(f => f.id === id)).filter(Boolean);
  open.forEach(file => {
    const tab = document.createElement('div');
    tab.className = 'tab' + (file.id === state.activeId ? ' active' : '');
    tab.title = file.path;
    // If two open tabs share a file name, show the parent folder too
    const clash = open.some(o => o.id !== file.id && o.name === file.name);
    const parent = baseName(dirName(file.path));
    const display = clash && parent ? parent + '/' + file.name : file.name;
    tab.innerHTML = `<span>${escHtml(display)}</span>` + (open.length > 1 ? `<span class="close">×</span>` : '');
    tab.onclick = (e) => {
      if (e.target.classList.contains('close')) closeTab(file.id);
      else openFile(file.id);
    };
    bar.appendChild(tab);
    if (file.id === state.activeId) {
      requestAnimationFrame(() => tab.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' }));
    }
  });
  renderFileTree();
}

function loadActiveFile() {
  normalizeState();
  const f = getActiveFile();
  if (!f) return;
  editor.setMode(modeFor(f.name));
  if (editor.getValue() !== f.content) {
    editor.setValue(f.content);
    if (editor.cm) editor.cm.clearHistory(); // don't let Undo bleed into the previous file
  }
  renderTabs();
}

document.getElementById('btn-new').onclick = () => {
  const name = prompt('New file path (e.g. src/app.js, styles/main.css):', joinPath(state.selectedFolder, 'untitled.js'));
  if (!name || !name.trim()) return;
  const f = createFile(name.trim());
  if (f) openFile(f.id);
};

document.getElementById('btn-open').onclick = () => document.getElementById('file-input').click();
document.getElementById('file-input').onchange = (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    // Imported into the currently selected folder; replaces content if the same path already exists
    const path = joinPath(state.selectedFolder, file.name);
    const existing = state.files.find(f => f.path === path);
    if (existing) {
      if (confirm(path + ' already exists. Replace its content?')) { existing.prevContent = existing.content; existing.content = reader.result; openFile(existing.id); }
    } else {
      const f = createFile(path, reader.result);
      if (f) openFile(f.id);
    }
  };
  reader.readAsText(file);
  e.target.value = '';
};

// ---------------------------------------------------------------------------
// Saving: let the person choose WHERE the file goes
//   1. Browsers with the File System Access API (desktop Chrome/Edge): real "Save As" dialog
//   2. iPad / iPhone Safari: share sheet -> "Save to Files" -> pick any folder
//   3. Fallback: normal download into the Downloads folder
// ---------------------------------------------------------------------------
const MIME_BY_EXT = {
  html: 'text/html', htm: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript',
  json: 'application/json', md: 'text/markdown', svg: 'image/svg+xml', xml: 'application/xml',
  py: 'text/x-python', txt: 'text/plain', csv: 'text/csv', mp4: 'video/mp4'
};
function mimeFor(name) {
  const ext = (name.split('.').pop() || '').toLowerCase();
  return MIME_BY_EXT[ext] || 'text/plain';
}

async function saveBlobAs(blob, filename) {
  // 1. Native save dialog
  if (window.showSaveFilePicker) {
    try {
      const handle = await window.showSaveFilePicker({ suggestedName: filename });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return 'picked';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled';
    }
  }
  // 2. Share sheet (Save to Files). Must be started straight from the tap, so no awaits before it.
  if (navigator.share && navigator.canShare) {
    const types = [blob.type || mimeFor(filename), 'text/plain'];
    for (const type of types) {
      try {
        const file = new File([blob], filename, { type });
        if (!navigator.canShare({ files: [file] })) continue;
        await navigator.share({ files: [file] });
        return 'shared';
      } catch (e) {
        if (e && e.name === 'AbortError') return 'cancelled';
        // anything else: try the next option / fall back to a download
      }
    }
  }
  // 3. Plain download
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}

document.getElementById('btn-save').onclick = () => {
  const f = getActiveFile();
  if (!f) return;
  saveBlobAs(new Blob([f.content], { type: mimeFor(f.name) }), f.name);
};

let detachedWin = null;
// Resolve a relative reference (e.g. "../js/app.js") against the HTML file that contains it
function resolveRef(basePath, ref) {
  ref = String(ref || '').split('#')[0].split('?')[0].trim();
  if (!ref || /^([a-z][a-z0-9+.-]*:)?\/\//i.test(ref) || /^(data|blob|mailto|javascript):/i.test(ref)) return null;
  const parts = ref.startsWith('/') ? [] : dirName(basePath).split('/').filter(Boolean);
  ref.split('/').forEach(seg => {
    if (!seg || seg === '.') return;
    if (seg === '..') parts.pop(); else parts.push(seg);
  });
  return parts.join('/');
}

function buildPreviewHTML() {
  const active = getActiveFile();
  const isHtml = /\.html?$/i.test(active.name);
  const used = new Set();

  // Exact project path first; fall back to file name so flat projects keep working
  const lookup = (ref) => {
    const p = resolveRef(active.path, ref);
    if (p === null) return null;
    return state.files.find(f => f.path === p) || state.files.find(f => f.name === baseName(p)) || null;
  };
  const safeJs = (s) => s.replace(/<\/script/gi, '<\\/script');

  let html;
  if (!isHtml) {
    const css = state.files.filter(f => f.name.endsWith('.css')).map(f => f.content).join('\n');
    html = `<!DOCTYPE html><html><head><style>${css}</style></head><body><script>${safeJs(active.content)}<\/script></body></html>`;
  } else {
    html = active.content;

    // <script src="local.js"> -> inline the project file
    html = html.replace(/<script\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)><\/script>/gi, (m, a, src, b) => {
      const tab = lookup(src);
      if (tab && tab.content.trim().length > 20) {
        used.add(tab.id);
        return `<script>\n${safeJs(tab.content)}\n<\/script>`;
      }
      return /crossorigin/i.test(a + b) ? m : `<script${a} src="${src}" crossorigin="anonymous"${b}><\/script>`;
    });

    // <link rel="stylesheet" href="local.css"> -> inline the project file
    html = html.replace(/<link\b[^>]*>/gi, (tag) => {
      if (!/rel=["']?stylesheet/i.test(tag)) return tag;
      const h = tag.match(/href=["']([^"']+)["']/i);
      if (!h) return tag;
      const tab = lookup(h[1]);
      if (!tab) return tag;
      used.add(tab.id);
      return `<style>\n${tab.content}\n</style>`;
    });

    // Nothing referenced? Keep the old "separate css/js tabs belong to this page" behaviour,
    // but only for files in the same folder (or below) as the HTML file.
    if (!used.size) {
      const dir = dirName(active.path);
      const near = state.files.filter(f => f.id !== active.id && (!dir || f.path.startsWith(dir + '/')));
      const css = near.filter(f => f.name.endsWith('.css')).map(f => f.content).join('\n');
      const js = near.filter(f => f.name.endsWith('.js')).map(f => f.content).join('\n');
      if (css || js) {
        html = html.replace('</head>', `<style>${css}</style></head>`).replace('</body>', `<script>${safeJs(js)}<\/script></body>`);
      }
    }
  }

  const hook = `<script>
    ['log','warn','error'].forEach(m => {
      const orig = console[m];
      console[m] = (...args) => {
        const msg = { type: 'ide-log', level: m, text: args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ') };
        if (window.opener && !window.opener.closed) window.opener.postMessage(msg, '*');
        if (parent !== window) parent.postMessage(msg, '*');
        orig.apply(console, args);
      };
    });
    window.onerror = (msg, s, line) => {
      const err = { type: 'ide-log', level: 'error', text: msg + ' (line ' + line + ')' };
      if (window.opener && !window.opener.closed) window.opener.postMessage(err, '*');
      if (parent !== window) parent.postMessage(err, '*');
    };
  <\/script>`;

  return hook + html;
}

let previewBlobUrl = null;

function updateDetachedPreview() {
  if (document.getElementById('preview-modal').classList.contains('open')) {
    document.getElementById('preview-frame').srcdoc = buildPreviewHTML();
  }
  if (!detachedWin || detachedWin.closed) return;
  if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
  const blob = new Blob([buildPreviewHTML()], { type: 'text/html' });
  previewBlobUrl = URL.createObjectURL(blob);
  detachedWin.location.replace(previewBlobUrl);
}

let isSplitPreview = window.innerWidth > 760;

function syncPreviewLayout() {
  const modal = document.getElementById('preview-modal');
  const resizer = document.getElementById('split-resizer');
  const editorWrap = document.getElementById('editor-wrap');
  const aiDrawer = document.getElementById('ai-drawer');
  const splitBtn = document.getElementById('btn-toggle-split');

  const isOpen = modal.classList.contains('open');
  const aiOpen = aiDrawer.classList.contains('open');
  const activeSplit = isOpen && isSplitPreview;
  const activeFull = isOpen && !isSplitPreview;

  modal.classList.toggle('split', activeSplit);
  resizer.classList.toggle('visible', activeSplit);
  editorWrap.style.display = (activeFull || (activeSplit && aiOpen)) ? 'none' : '';
  aiDrawer.style.flex = (activeSplit && aiOpen) ? '1 1 50%' : '';
  aiDrawer.style.width = (activeSplit && aiOpen) ? '50%' : '';
  aiDrawer.style.minWidth = (activeSplit && aiOpen) ? '320px' : '';
  modal.style.width = activeFull ? '100%' : (activeSplit ? (modal.style.width || '50%') : '');
  modal.style.maxWidth = activeFull ? '100%' : '';
  splitBtn.textContent = isSplitPreview ? 'Full' : 'Split';
  setTimeout(() => editor.refresh(), 50);
}

function runPreview() {
  const consoleBox = document.getElementById('console-box');
  consoleBox.innerHTML = '<div style="color:#71717a;">Console output:</div>';
  document.getElementById('preview-frame').srcdoc = buildPreviewHTML();
  document.getElementById('preview-modal').classList.add('open');
  syncPreviewLayout();
  updateDetachedPreview();
}

window.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'ide-log') {
    const line = document.createElement('div');
    if (e.data.level === 'error') line.className = 'log-err';
    line.textContent = `[${e.data.level}] ${e.data.text}`;
    const box = document.getElementById('console-box');
    box.appendChild(line);
    box.scrollTop = box.scrollHeight;
  }
});

// --- 4K MP4 Exporter ---
const EXPORT_BRIDGE_SCRIPT = `
<script>
window.addEventListener('message', async (ev) => {
  if (!ev.data || ev.data.type !== 'ide-export-4k') return;
  const { width, height, fps, duration } = ev.data;
  const totalFrames = Math.round(fps * duration);
  const log = (msg, lvl = 'log') => parent.postMessage({ type: 'ide-log', level: lvl, text: '[4K Export] ' + msg }, '*');

  try {
    if (!('VideoEncoder' in window)) throw new Error('WebCodecs VideoEncoder not supported on this iPadOS version.');
    const canvas = document.querySelector('canvas');
    if (!canvas) throw new Error('No <canvas> element found in preview.');
    if (typeof window.renderAt !== 'function') throw new Error('window.renderAt() is not exposed on window (if using <script type="module">, add window.renderAt = renderAt).');

    window.__IS_EXPORTING__ = true;
    if (!window.__IDE_RESIZE_GUARD__) {
      window.__IDE_RESIZE_GUARD__ = true;
      window.addEventListener('resize', (e) => { if (window.__IS_EXPORTING__) e.stopImmediatePropagation(); }, true);
    }
    log('Loading mp4-muxer & initializing ' + width + 'x' + height + ' @ ' + fps + 'fps (' + totalFrames + ' frames)...');
    const muxerUrl = 'https://' + 'esm.sh' + '/mp4-muxer@5.1.3';
    const { Muxer, ArrayBufferTarget } = await import(muxerUrl);

    const origW = canvas.width, origH = canvas.height;
    canvas.width = width;
    canvas.height = height;
    if (typeof window.onResize4K === 'function') window.onResize4K(width, height);

    // ArrayBufferTarget + in-memory fast start = one complete, seekable MP4 (moov atom first).
    // NOTE: do not switch back to StreamTarget and stitch its chunks together by hand. On finalize the
    // muxer re-writes the mdat header at an EARLIER file position, so concatenating the chunks gives a
    // corrupt file ("moov atom not found" in VLC / ffmpeg).
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({
      target,
      video: { codec: 'avc', width, height },
      fastStart: 'in-memory'
    });

    const encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (e) => log(e.message, 'error')
    });

    // Pick the H.264 level that really fits this size + fps (4K@30 needs level 5.1, 4K@60 needs 5.2)
    const mbs = Math.ceil(width / 16) * Math.ceil(height / 16);
    const mbps = mbs * fps;
    const LEVELS = [[0x28, 245760, 8192], [0x2a, 522240, 8704], [0x32, 589824, 22080], [0x33, 983040, 36864], [0x34, 2073600, 36864]];
    const fit = LEVELS.filter(l => mbps <= l[1] && mbs <= l[2]);
    const hex2 = n => n.toString(16).padStart(2, '0');
    const candidates = [];
    (fit.length ? fit : [LEVELS[LEVELS.length - 1]]).forEach(l => {
      candidates.push('avc1.6400' + hex2(l[0]));   // High profile
      candidates.push('avc1.4d00' + hex2(l[0]));   // Main profile fallback
    });
    let encConfig = null;
    for (const codec of candidates) {
      const c = { codec, width, height, bitrate: fps >= 60 ? 50_000_000 : 35_000_000, framerate: fps, avc: { format: 'avc' } };
      try {
        const r = await VideoEncoder.isConfigSupported(c);
        if (r && r.supported) { encConfig = c; break; }
      } catch (_) {}
    }
    if (!encConfig) throw new Error('This device cannot H.264-encode ' + width + 'x' + height + ' @ ' + fps + 'fps.');
    log('Encoder: ' + encConfig.codec);
    encoder.configure(encConfig);

    const snapThumb = () => {
      const tc = document.createElement('canvas');
      tc.width = 320; tc.height = 180;
      tc.getContext('2d').drawImage(canvas, 0, 0, 320, 180);
      const url = tc.toDataURL('image/jpeg', 0.8);
      tc.width = 0; tc.height = 0;
      return url;
    };

    let firstFrameUrl = '', lastFrameUrl = '';
    for (let f = 0; f < totalFrames; f++) {
      while (encoder.encodeQueueSize > 3) {
        await new Promise(r => setTimeout(r, 10));
      }
      const t = f / fps;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      if (typeof window.renderAt === 'function') {
        await window.renderAt(t, duration, width, height);
      }
      await new Promise(r => requestAnimationFrame(r));
      if (f === 0) firstFrameUrl = snapThumb();
      if (f === totalFrames - 1) lastFrameUrl = snapThumb();
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round(t * 1_000_000),
        duration: Math.round((1 / fps) * 1_000_000)
      });
      encoder.encode(frame, { keyFrame: f % fps === 0 });
      frame.close();
      if (f % fps === 0 || f === totalFrames - 1) {
        await encoder.flush();
        log('Rendered ' + (f + 1) + '/' + totalFrames + ' frames (' + Math.round(((f + 1) / totalFrames) * 100) + '%)');
        await new Promise(r => setTimeout(r, 20));
      }
    }

    await encoder.flush();
    encoder.close();
    canvas.width = 1;
    canvas.height = 1;

    muxer.finalize();
    const blob = new Blob([target.buffer], { type: 'video/mp4' });
    target.buffer = null;
    const url = URL.createObjectURL(blob);

    canvas.width = origW;
    canvas.height = origH;
    if (typeof window.onResize4K === 'function') window.onResize4K(origW, origH);
    window.__IS_EXPORTING__ = false;
    const mb = (blob.size / (1024 * 1024)).toFixed(1);

    log('Done! Ready (' + mb + ' MB).');

    parent.postMessage({
      type: 'ide-export-4k-done',
      blob: blob,
      mb: mb,
      firstFrameUrl: firstFrameUrl,
      lastFrameUrl: lastFrameUrl
    }, '*');

  } catch (err) {
    window.__IS_EXPORTING__ = false;
    log(err.message || String(err), 'error');
    parent.postMessage({ type: 'ide-export-4k-fail' }, '*');
  }
});
<\/script>`;

const WEBGL_PRESERVE_SHIM = `<script>
(function(){
  const origGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function(type, attrs) {
    if (type === 'webgl' || type === 'webgl2' || type === 'experimental-webgl') {
      attrs = Object.assign({}, attrs, { preserveDrawingBuffer: true });
    }
    return origGetContext.call(this, type, attrs);
  };
})();
<\/script>`;

const _origBuildPreviewHTML = buildPreviewHTML;
buildPreviewHTML = function () {
  return WEBGL_PRESERVE_SHIM + _origBuildPreviewHTML() + EXPORT_BRIDGE_SCRIPT;
};


window.addEventListener('message', (e) => {
  if (!e.data) return;
  const btn = document.getElementById('btn-export-4k');
  if (e.data.type === 'ide-export-4k-done') {
    if (btn) { btn.disabled = false; btn.textContent = 'Export 4K'; }
    const blob = e.data.blob || new Blob([e.data.buffer], { type: 'video/mp4' });
    const url = URL.createObjectURL(blob);
    const mb = (blob.size / (1024 * 1024)).toFixed(1);

    const box = document.getElementById('console-box');
    box.innerHTML += `<div style="color:#14b8a6;">[4K Export] Done! Ready (${mb} MB).</div>`;
    box.scrollTop = box.scrollHeight;

    const old = document.getElementById('mp4-review-modal');
    if (old) old.remove();

    const overlay = document.createElement('div');
    overlay.id = 'mp4-review-modal';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:90;background:rgba(12,12,15,0.95);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px;gap:12px;';
    overlay.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;width:100%;max-width:960px;">
        <span style="color:#14b8a6;font-weight:600;font-size:14px;">4K Loop Check (${mb} MB · MP4)</span>
        <div style="display:flex;gap:8px;">
          <button id="btn-save-mp4" class="primary">Save MP4</button>
          <button id="btn-close-mp4">Close</button>
        </div>
      </div>
      <video id="mp4-review-video" src="${url}" loop autoplay muted playsinline controls style="width:100%;max-width:960px;max-height:55dvh;background:#000;border:1px solid #27272a;border-radius:8px;"></video>
      <div style="display:flex;gap:10px;width:100%;max-width:960px;">
        <div style="flex:1;text-align:center;">
          <div style="font-size:11px;color:#a1a1aa;margin-bottom:4px;">Frame 0 (Start)</div>
          <img src="${e.data.firstFrameUrl || ''}" style="width:100%;border-radius:6px;border:1px solid #27272a;" />
        </div>
        <div style="flex:1;text-align:center;">
          <div style="font-size:11px;color:#a1a1aa;margin-bottom:4px;">Final Frame (Seam → Frame 0)</div>
          <img src="${e.data.lastFrameUrl || ''}" style="width:100%;border-radius:6px;border:1px solid #27272a;" />
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    document.getElementById('btn-save-mp4').onclick = () => {
      saveBlobAs(blob, `stock-4k-${Date.now()}.mp4`);
    };
    document.getElementById('btn-close-mp4').onclick = () => {
      URL.revokeObjectURL(url);
      overlay.remove();
    };
  } else if (e.data.type === 'ide-export-4k-fail') {
    if (btn) { btn.disabled = false; btn.textContent = 'Export 4K'; }
  }
});

document.getElementById('btn-export-4k')?.addEventListener('click', () => {
  const secStr = prompt('Clip duration in seconds (seamless loop):', '10');
  if (!secStr) return;
  const duration = Math.max(1, parseFloat(secStr) || 10);
  const fpsStr = prompt('Frame rate (30 or 60):', '30');
  if (!fpsStr) return;
  const fps = parseInt(fpsStr, 10) === 60 ? 60 : 30;

  const btn = document.getElementById('btn-export-4k');
  btn.disabled = true;
  btn.textContent = 'Rendering...';

  const frame = document.getElementById('preview-frame');
  frame.contentWindow.postMessage({
    type: 'ide-export-4k',
    width: 3840,
    height: 2160,
    fps,
    duration
  }, '*');
});

document.getElementById('btn-run').onclick = runPreview;
document.getElementById('btn-reload-preview').onclick = runPreview;

document.getElementById('btn-toggle-split').onclick = () => {
  isSplitPreview = !isSplitPreview;
  syncPreviewLayout();
};

document.getElementById('btn-close-preview').onclick = () => {
  document.getElementById('preview-modal').classList.remove('open');
  syncPreviewLayout();
};

document.getElementById('btn-popout-preview').onclick = () => {
  if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
  const blob = new Blob([buildPreviewHTML()], { type: 'text/html' });
  previewBlobUrl = URL.createObjectURL(blob);
  detachedWin = window.open(previewBlobUrl, 'ipad_ide_preview', 'width=480,height=720');
  if (!detachedWin) {
    alert('Allow pop-ups in Safari to detach the preview window.');
    return;
  }
  document.getElementById('preview-modal').classList.remove('open');
  syncPreviewLayout();
};

// Touch & Mouse Drag Divider for iPad Split Screen
const resizer = document.getElementById('split-resizer');
resizer.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  resizer.classList.add('dragging');
  const frame = document.getElementById('preview-frame');
  const modal = document.getElementById('preview-modal');
  const mainRect = document.querySelector('main').getBoundingClientRect();
  frame.style.pointerEvents = 'none';

  const onMove = (ev) => {
    const newWidth = mainRect.right - ev.clientX;
    modal.style.width = `${Math.max(240, Math.min(mainRect.width - 240, newWidth))}px`;
    editor.refresh();
  };

  const onUp = () => {
    resizer.classList.remove('dragging');
    frame.style.pointerEvents = 'auto';
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
});

document.getElementById('btn-ai').onclick = () => {
  const aiDrawer = document.getElementById('ai-drawer');
  const isNowOpen = aiDrawer.classList.toggle('open');
  if (isNowOpen && document.getElementById('preview-modal').classList.contains('open')) {
    isSplitPreview = true;
  }
  syncPreviewLayout();
};

window.IDE = {
  getActiveFile,
  // Create or overwrite the file at an exact project path. Pass {open:false} to leave tabs alone.
  openOrUpdateFile(name, content, opts = {}) {
    const path = normPath(name);
    if (!path) return null;
    let f = state.files.find(x => x.path === path);
    if (f) {
      f.prevContent = f.content;
      f.content = content;
    } else {
      f = createFile(path, content, true);
      if (!f) return null;
    }
    if (opts.open === false) {
      saveState();
      if (f.id === state.activeId) loadActiveFile(); else renderFileTree();
    } else {
      openFile(f.id);
    }
    return f;
  },
  // Bulk import (used by GitHub pull): one save/render for the whole batch.
  importFiles(list, opts = {}) {
    const res = { added: 0, updated: 0, unchanged: 0, skipped: 0 };
    (list || []).forEach(({ path, content }) => {
      const p = normPath(path);
      if (!p || typeof content !== 'string') { res.skipped++; return; }
      const f = state.files.find(x => x.path === p);
      if (f) {
        if (f.content === content) { res.unchanged++; return; }
        if (window.IDE._snapshot) window.IDE._snapshot(f);
        f.prevContent = f.content;
        f.content = content;
        res.updated++;
      } else if (createFile(p, content, true)) {
        res.added++;
      } else {
        res.skipped++;
      }
    });
    const target = opts.open && state.files.find(x => x.path === normPath(opts.open));
    if (target) {
      if (!state.openIds.includes(target.id)) state.openIds.push(target.id);
      state.activeId = target.id;
      revealFile(target);
    }
    normalizeState();
    // Force the editor to reload even when the active file's text changed under it
    const act = getActiveFile();
    if (act && editor.getValue() !== act.content) editor.setValue(act.content);
    saveState();
    loadActiveFile();
    return res;
  },
  exportFiles() {
    return state.files.map(f => ({ path: f.path, content: f.content }));
  },
  readExact(path) {
    const f = state.files.find(x => x.path === normPath(path));
    return f ? f.content : null;
  },
  replaceActiveContent(newCode) {
    const f = getActiveFile();
    if (!f) return;
    f.prevContent = f.content; // Save exact snapshot before overwriting
    f.content = newCode;
    editor.setValue(newCode);
    saveState();
  },
  undo() {
    const f = getActiveFile();
    if (!f || f.prevContent === undefined) return;
    const temp = f.content;
    f.content = f.prevContent;
    f.prevContent = temp; // Tapping Undo again redoes it!
    editor.setValue(f.content);
    saveState();
  },
  listFiles() {
    return state.files.map(f => ({ name: f.name, path: f.path, bytes: f.content.length }));
  },
  readFile(name) {
    const f = findFile(name);
    return f ? f.content : null;
  },
  writeFile(name, content) {
    let f = findFile(name);
    if (f) {
      f.content = content;
    } else {
      f = createFile(String(name || '').trim(), content, true);
      if (!f) return null;
    }
    if (!state.openIds.includes(f.id)) state.openIds.push(f.id);
    state.activeId = f.id;
    revealFile(f);
    saveState();
    loadActiveFile();
    return f;
  },
  deleteFile(name) {
    const f = findFile(name);
    if (!f) return false;
    deleteFileById(f.id);
    afterStructureChange();
    return true;
  },
  closeFile(name) {
    const f = name ? findFile(name) : getActiveFile();
    if (!f || !state.openIds.includes(f.id) || state.openIds.length <= 1) return false;
    closeTab(f.id);
    return true;
  },
  // newName without a "/" keeps the file in its current folder; with a "/" it is a full path.
  renameFile(oldName, newName) {
    const clean = (newName || '').trim();
    if (!clean) return false;
    const f = oldName ? findFile(oldName) : getActiveFile();
    if (!f) return false;
    const target = normPath(clean.includes('/') ? clean : joinPath(dirName(f.path), clean));
    if (!target) return false;
    if (state.files.some(x => x.path === target && x.id !== f.id) || isFolder(target) || parentIsFile(target)) return false;
    relocateFile(f, target);
    afterStructureChange();
    return true;
  },
  getTree() {
    return { folders: allFolders(), files: state.files.map(f => ({ id: f.id, name: f.name, path: f.path })) };
  },
  createFolder(path) {
    if (!createFolder(String(path || '').trim())) return false;
    saveState();
    renderFileTree();
    return true;
  },
  moveFile(oldPath, newPath) {
    const f = findFile(oldPath);
    if (!f) return false;
    const target = normPath(newPath);
    if (!target) return false;
    if (state.files.some(x => x.path === target && x.id !== f.id) || isFolder(target) || parentIsFile(target)) return false;
    relocateFile(f, target);
    afterStructureChange();
    return true;
  },
};

// === Per-File Auto-Snapshots & Toolbar Copy/History ===
(function () {
  const SNAP_KEY = 'ipad_ide_snaps_v1';
  const MAX_SNAPS = 8; // Keeps last 8 snapshots per file to stay well within iOS localStorage limits
  let snapTimer = null;

  function loadSnaps() {
    try { return JSON.parse(localStorage.getItem(SNAP_KEY) || '{}'); }
    catch { return {}; }
  }

  function saveSnapshot(file) {
    if (!file || !file.name) return;
    const key = file.path || file.name; // keyed by full path so same-named files in different folders don't share history
    const all = loadSnaps();
    const list = all[key] || [];
    if (list[0] && list[0].content === file.content) return; // Skip identical content
    list.unshift({ ts: Date.now(), content: file.content });
    if (list.length > MAX_SNAPS) list.length = MAX_SNAPS;
    all[key] = list;
    try {
      localStorage.setItem(SNAP_KEY, JSON.stringify(all));
    } catch {
      // If quota is tight on Safari, trim older entries and retry once
      Object.keys(all).forEach(k => { all[k] = all[k].slice(0, 3); });
      try { localStorage.setItem(SNAP_KEY, JSON.stringify(all)); } catch {}
    }
  }

  // Auto-snapshot 4s after typing/saving stops
  const origSaveState = saveState;
  window.saveState = saveState = () => {
    origSaveState();
    clearTimeout(snapTimer);
    snapTimer = setTimeout(() => saveSnapshot(getActiveFile()), 4000);
  };

  window.IDE._snapshot = saveSnapshot;

  // Also snapshot right before programmatic overwrites
  ['replaceActiveContent', 'openOrUpdateFile', 'writeFile'].forEach(fn => {
    const orig = window.IDE[fn];
    if (typeof orig === 'function') {
      window.IDE[fn] = function (...args) {
        saveSnapshot(getActiveFile());
        const res = orig.apply(this, args);
        saveSnapshot(getActiveFile());
        return res;
      };
    }
  });

  // One-tap Copy button (avoids iPad Safari Select-All truncation)
  const btnCopy = document.getElementById('btn-copy');
  if (btnCopy) {
    btnCopy.onclick = async () => {
      const f = getActiveFile();
      const text = f ? f.content : '';
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;opacity:0;';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      const orig = btnCopy.textContent;
      btnCopy.textContent = 'Copied!';
      setTimeout(() => { btnCopy.textContent = orig; }, 1200);
    };
  }

  // One-tap History / Restore button
  const btnHistory = document.getElementById('btn-history');
  if (btnHistory) {
    btnHistory.onclick = () => {
      const f = getActiveFile();
      if (!f) return;
      const list = loadSnaps()[f.path || f.name] || [];
      if (!list.length) {
        alert('No snapshots saved yet for ' + (f.path || f.name) + '.');
        return;
      }
      const choices = list.map((s, i) => {
        const t = new Date(s.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        return `${i + 1}. ${t} (${s.content.length} chars)`;
      }).join('\n');
      const pick = prompt(`Restore snapshot for ${f.path || f.name} (enter number 1-${list.length}):\n\n${choices}`, '1');
      const idx = parseInt(pick, 10) - 1;
      if (!isNaN(idx) && list[idx]) {
        saveSnapshot(f); // Save current state first so restore is reversible
        window.IDE.replaceActiveContent(list[idx].content);
      }
    };
  }
})();

// Sidebar toggle
document.getElementById('btn-toggle-sidebar').onclick = () => {
  document.getElementById('sidebar').classList.toggle('collapsed');
};

document.getElementById('btn-collapse-sidebar').onclick = () => {
  document.getElementById('sidebar').classList.add('collapsed');
};

// "New folder" / "New file" buttons create inside the folder currently selected in the explorer
document.getElementById('btn-new-folder').onclick = () => {
  const path = prompt('New folder path (e.g. src/components):', joinPath(state.selectedFolder, 'new-folder'));
  if (!path || !path.trim()) return;
  if (createFolder(path.trim())) { saveState(); renderFileTree(); }
};

document.getElementById('btn-new-file-side').onclick = () => {
  const name = prompt('New file path (e.g. src/utils.js):', joinPath(state.selectedFolder, 'untitled.js'));
  if (!name || !name.trim()) return;
  const f = createFile(name.trim());
  if (f) openFile(f.id);
};

// Sidebar resizer
(function() {
  const sidebarResizer = document.getElementById('sidebar-resizer');
  if (!sidebarResizer) return;
  sidebarResizer.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    sidebarResizer.classList.add('dragging');
    const sidebar = document.getElementById('sidebar');
    const mainEl = document.querySelector('main');

    const onMove = (ev) => {
      const mainRect = mainEl.getBoundingClientRect();
      const newWidth = ev.clientX - mainRect.left;
      sidebar.style.width = Math.max(160, Math.min(360, newWidth)) + 'px';
    };
    const onUp = () => {
      sidebarResizer.classList.remove('dragging');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  });
})();

loadActiveFile();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
