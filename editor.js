const STORAGE_KEY = 'ipad_ai_ide_files_v1';
const DEFAULT_FILES = [
  {
    id: 'f1',
    name: 'index.html',
    path: 'index.html',
    content: '<!DOCTYPE html>\n<html>\n<head>\n  <style>\n    body { font-family: sans-serif; background: #111; color: #14b8a6; text-align: center; padding: 40px; }\n  </style>\n</head>\n<body>\n  <h1>Hello from iPad AI IDE!</h1>\n  <script>\n    console.log("Sandbox ready!");\n  <\/script>\n</body>\n</html>'
  }
];

let state = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null') || {
  files: DEFAULT_FILES,
  folders: [],
  activeId: 'f1'
};

// Ensure folders array exists (migration)
if (!state.folders) state.folders = [];
// Ensure files have path property
state.files.forEach(f => { if (!f.path) f.path = f.name; });

let syncTimer = null;
let saveState = () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { if (typeof updateDetachedPreview === 'function') updateDetachedPreview(); }, 400);
};

const getActiveFile = () => state.files.find(f => f.id === state.activeId) || state.files[0];

// Folder helpers
function ensureFolder(path) {
  if (!path) return;
  const parts = path.split('/').filter(Boolean);
  for (let i = 1; i <= parts.length; i++) {
    const folderPath = parts.slice(0, i).join('/');
    if (!state.folders.includes(folderPath)) {
      state.folders.push(folderPath);
    }
  }
}

function getFilesInFolder(folderPath) {
  if (!folderPath) return state.files.filter(f => !f.path.includes('/'));
  return state.files.filter(f => {
    const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
    return dir === folderPath;
  });
}

function getSubFolders(folderPath) {
  const prefix = folderPath ? folderPath + '/' : '';
  const subfolders = new Set();
  state.folders.forEach(f => {
    if (f.startsWith(prefix) && f !== folderPath) {
      const rest = f.slice(prefix.length);
      const firstSeg = rest.split('/')[0];
      if (firstSeg) subfolders.add(folderPath ? folderPath + '/' + firstSeg : firstSeg);
    }
  });
  // Also infer from file paths
  state.files.forEach(f => {
    if (f.path.includes('/')) {
      const parts = f.path.split('/');
      for (let i = 1; i < parts.length; i++) {
        subfolders.add(parts.slice(0, i).join('/'));
      }
    }
  });
  return [...subfolders].sort();
}

function renderFileTree() {
  const container = document.getElementById('file-tree');
  if (!container) return;
  container.innerHTML = '';
  buildTreeLevel(container, '');
}

function buildTreeLevel(container, folderPath) {
  const subfolders = getSubFolders(folderPath).sort();
  const files = getFilesInFolder(folderPath).sort((a, b) => a.path.localeCompare(b.path));

  subfolders.forEach(folder => {
    const name = folder.slice(folderPath ? folderPath.length + 1 : 0);
    const el = document.createElement('div');
    el.className = 'tree-item tree-folder';
    el.innerHTML = `<span class="icon folder-icon">📂</span><span class="label">${escHtml(name)}</span>`;
    const children = document.createElement('div');
    children.className = 'tree-folder-children';
    buildTreeLevel(children, folder);

    let expanded = true;
    el.querySelector('.folder-icon').addEventListener('click', (e) => {
      e.stopPropagation();
      expanded = !expanded;
      el.querySelector('.folder-icon').textContent = expanded ? '📂' : '📁';
      children.classList.toggle('collapsed', !expanded);
    });

    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showFolderContextMenu(e, folder);
    });

    // Long press for folder actions
    let lpTimer;
    el.addEventListener('touchstart', () => { lpTimer = setTimeout(() => showFolderContextMenu({ clientX: el.getBoundingClientRect().left, clientY: el.getBoundingClientRect().bottom, preventDefault(){} }, folder), 600); });
    el.addEventListener('touchend', () => clearTimeout(lpTimer));
    el.addEventListener('touchmove', () => clearTimeout(lpTimer));

    container.appendChild(el);
    container.appendChild(children);
  });

  files.forEach(file => {
    const el = document.createElement('div');
    el.className = 'tree-item' + (file.id === state.activeId ? ' active' : '');
    el.style.paddingLeft = (folderPath ? 16 : 8) + 'px';
    const icon = fileIcon(file.path);
    el.innerHTML = `<span class="icon">${icon}</span><span class="label">${escHtml(file.name)}</span>`;
    el.onclick = () => {
      state.activeId = file.id;
      saveState(); loadActiveFile();
    };
    // Long press for file actions
    let lpTimer;
    el.addEventListener('touchstart', () => { lpTimer = setTimeout(() => showFileContextMenu({ clientX: el.getBoundingClientRect().left + 80, clientY: el.getBoundingClientRect().bottom, preventDefault(){} }, file), 600); });
    el.addEventListener('touchend', () => clearTimeout(lpTimer));
    el.addEventListener('touchmove', () => clearTimeout(lpTimer));
    container.appendChild(el);
  });
}

function fileIcon(name) {
  if (name.endsWith('.html') || name.endsWith('.htm')) return '🌐';
  if (name.endsWith('.css')) return '🎨';
  if (name.endsWith('.js') || name.endsWith('.ts')) return '⚡';
  if (name.endsWith('.json')) return '📋';
  if (name.endsWith('.md')) return '📝';
  if (name.endsWith('.py')) return '🐍';
  if (name.endsWith('.png') || name.endsWith('.jpg') || name.endsWith('.svg') || name.endsWith('.ico')) return '🖼️';
  return '📄';
}

function escHtml(s) { return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

function showFileContextMenu(e, file) {
  const actions = ['Rename', 'Delete', 'Move to folder'];
  const pick = prompt(`File: ${file.name}\n\nActions:\n1. Rename\n2. Delete\n3. Move to folder\n\nEnter number:`);
  const idx = parseInt(pick, 10);
  if (idx === 1) {
    const newName = prompt('New name:', file.name);
    if (newName && newName.trim() && newName.trim() !== file.name) {
      const dir = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) + '/' : '';
      file.name = newName.trim();
      file.path = dir + file.name;
      saveState(); loadActiveFile();
    }
  } else if (idx === 2) {
    if (confirm('Delete ' + file.name + '?')) {
      state.files = state.files.filter(f => f.id !== file.id);
      if (state.files.length === 0) state.files.push({ id: 'f' + Date.now(), name: 'index.html', path: 'index.html', content: '' });
      if (!state.files.some(f => f.id === state.activeId)) state.activeId = state.files[0].id;
      saveState(); loadActiveFile();
    }
  } else if (idx === 3) {
    const folder = prompt('Move to folder path (leave empty for root):\n\nExisting folders:\n' + (state.folders.join('\n') || '(none)'));
    if (folder !== null) {
      const trimmed = folder.trim();
      ensureFolder(trimmed);
      file.path = trimmed ? trimmed + '/' + file.name : file.name;
      saveState(); loadActiveFile();
    }
  }
}

function showFolderContextMenu(e, folderPath) {
  const actions = ['New file in folder', 'Delete folder', 'Rename folder'];
  const pick = prompt(`Folder: ${folderPath}\n\nActions:\n1. New file here\n2. Delete folder\n3. Rename folder\n\nEnter number:`);
  const idx = parseInt(pick, 10);
  if (idx === 1) {
    const name = prompt('New file name:', 'untitled.js');
    if (name && name.trim()) {
      const id = 'f' + Date.now() + Math.floor(Math.random() * 999);
      const path = folderPath + '/' + name.trim();
      state.files.push({ id, name: name.trim(), path, content: '' });
      ensureFolder(folderPath);
      state.activeId = id;
      saveState(); loadActiveFile();
    }
  } else if (idx === 2) {
    if (confirm('Delete folder "' + folderPath + '" and all contents?')) {
      state.files = state.files.filter(f => !f.path.startsWith(folderPath + '/'));
      state.folders = state.folders.filter(f => f !== folderPath && !f.startsWith(folderPath + '/'));
      if (!state.files.some(f => f.id === state.activeId)) state.activeId = state.files[0]?.id;
      if (state.files.length === 0) state.files.push({ id: 'f' + Date.now(), name: 'index.html', path: 'index.html', content: '' });
      saveState(); loadActiveFile();
    }
  } else if (idx === 3) {
    const newName = prompt('Rename folder "' + folderPath + '" to (name only):', folderPath.split('/').pop());
    if (newName && newName.trim()) {
      const parent = folderPath.includes('/') ? folderPath.slice(0, folderPath.lastIndexOf('/')) : '';
      const newPath = parent ? parent + '/' + newName.trim() : newName.trim();
      // Update all file paths and folder references
      state.files.forEach(f => {
        if (f.path === folderPath || f.path.startsWith(folderPath + '/')) {
          f.path = newPath + f.path.slice(folderPath.length);
        }
      });
      state.folders = state.folders.map(f => {
        if (f === folderPath) return newPath;
        if (f.startsWith(folderPath + '/')) return newPath + f.slice(folderPath.length);
        return f;
      });
      saveState(); loadActiveFile();
    }
  }
}

function modeFor(name) {
  if (name.endsWith('.js') || name.endsWith('.json')) return 'javascript';
  if (name.endsWith('.css')) return 'css';
  if (name.endsWith('.py')) return 'python';
  if (name.endsWith('.md')) return 'markdown';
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
  state.files.forEach(file => {
    const tab = document.createElement('div');
    tab.className = 'tab' + (file.id === state.activeId ? ' active' : '');
    const display = file.path && file.path.includes('/') ? file.path.split('/').pop() : file.name;
    tab.innerHTML = `<span>${escHtml(display)}</span>` + (state.files.length > 1 ? `<span class="close">×</span>` : '');
    tab.onclick = (e) => {
      if (e.target.classList.contains('close')) {
        state.files = state.files.filter(x => x.id !== file.id);
        if (state.activeId === file.id) state.activeId = state.files[0].id;
      } else {
        state.activeId = file.id;
      }
      saveState(); loadActiveFile();
    };
    bar.appendChild(tab);
    if (file.id === state.activeId) {
      requestAnimationFrame(() => tab.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' }));
    }
  });
  renderFileTree();
}

function loadActiveFile() {
  const f = getActiveFile();
  if (!f) return;
  state.activeId = f.id;
  editor.setMode(modeFor(f.name));
  if (editor.getValue() !== f.content) editor.setValue(f.content);
  renderTabs();
  renderFileTree();
}

document.getElementById('btn-new').onclick = () => {
  const name = prompt('New file path (e.g. src/app.js, styles/main.css):', 'script.js');
  if (!name) return;
  const trimmed = name.trim();
  const parts = trimmed.split('/');
  const fileName = parts.pop();
  const folderPath = parts.join('/');
  if (folderPath) ensureFolder(folderPath);
  const id = 'f' + Date.now() + Math.floor(Math.random() * 999);
  state.files.push({ id, name: fileName, path: trimmed, content: '' });
  state.activeId = id;
  saveState(); loadActiveFile();
};

document.getElementById('btn-open').onclick = () => document.getElementById('file-input').click();
document.getElementById('file-input').onchange = (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const id = 'f' + Date.now();
    state.files.push({ id, name: file.name, content: reader.result });
    state.activeId = id;
    saveState(); loadActiveFile();
  };
  reader.readAsText(file);
  e.target.value = '';
};

document.getElementById('btn-save').onclick = () => {
  const f = getActiveFile();
  if (!f) return;
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([f.content], { type: 'application/octet-stream' }));
  a.href = url;
  a.download = f.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

let detachedWin = null;
function buildPreviewHTML() {
  const active = getActiveFile();
  const css = state.files.filter(f => f.name.endsWith('.css')).map(f => f.content).join('\n');
  const js = state.files.filter(f => f.name.endsWith('.js')).map(f => f.content).join('\n');
  let html = active.name.endsWith('.html')
    ? active.content
    : `<!DOCTYPE html><html><head><style>${css}</style></head><body><script>${active.content}<\/script></body></html>`;
      html = html.replace(/<script\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)><\/script>/gi, (m, a, src, b) => {
      const name = src.split('/').pop().split('?')[0];
      const tab = state.files.find(f => (f.name === name || f.path.endsWith('/' + name)) && f.content.trim().length > 20);
      if (tab) return `<script>\n${tab.content}\n<\/script>`;
      return /crossorigin/i.test(a + b) ? m : `<script${a} src="${src}" crossorigin="anonymous"${b}><\/script>`;
    });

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

  if (active.name.endsWith('.html') && (css || js)) {
    html = html.replace('</head>', `<style>${css}</style></head>`).replace('</body>', `<script>${js}<\/script></body>`);
  }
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
    const { Muxer, StreamTarget } = await import(muxerUrl);

    const origW = canvas.width, origH = canvas.height;
    canvas.width = width;
    canvas.height = height;
    if (typeof window.onResize4K === 'function') window.onResize4K(width, height);

    const chunks = [];
    const target = new StreamTarget({
      onData: (data, position) => chunks.push({ data: data.slice(), position })
    });
    const muxer = new Muxer({
      target,
      video: { codec: 'avc', width, height },
      fastStart: false
    });

    const encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (e) => log(e.message, 'error')
    });

    encoder.configure({
      codec: 'avc1.640033',
      width,
      height,
      bitrate: fps >= 60 ? 50_000_000 : 35_000_000,
      framerate: fps
    });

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
    chunks.sort((a, b) => a.position - b.position);
    const blob = new Blob(chunks.map(c => c.data), { type: 'video/mp4' });
    chunks.length = 0;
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
      const a = document.createElement('a');
      a.href = url;
      a.download = `stock-4k-${Date.now()}.mp4`;
      a.click();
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
    openOrUpdateFile(name, content) {
    let f = state.files.find(x => x.name === name || x.path === name);
    if (f) {
      f.prevContent = f.content;
      f.content = content;
    } else {
      const parts = name.split('/');
      const fileName = parts.pop();
      const folderPath = parts.join('/');
      if (folderPath) ensureFolder(folderPath);
      f = { id: 'f' + Date.now() + Math.floor(Math.random() * 999), name: fileName, path: name, content };
      state.files.push(f);
    }
    state.activeId = f.id;
    saveState();
    loadActiveFile();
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
    return state.files.map(f => ({ name: f.name, path: f.path || f.name, bytes: f.content.length }));
  },
  readFile(name) {
    const f = state.files.find(x => x.name === name || x.path === name);
    return f ? f.content : null;
  },
  writeFile(name, content) {
    const cleanName = name.trim();
    let f = state.files.find(x => x.name === cleanName || x.path === cleanName);
    if (f) {
      f.content = content;
    } else {
      const parts = cleanName.split('/');
      const fileName = parts.pop();
      const folderPath = parts.join('/');
      if (folderPath) ensureFolder(folderPath);
      f = { id: 'f' + Date.now() + Math.floor(Math.random() * 1000), name: fileName, path: cleanName, content };
      state.files.push(f);
    }
    state.activeId = f.id;
    saveState();
    loadActiveFile();
    return f;
  },
  deleteFile(name) {
    const idx = state.files.findIndex(x => x.name === name || x.path === name);
    if (idx === -1) return false;
    state.files.splice(idx, 1);
    if (state.files.length === 0) {
      state.files.push({ id: 'f' + Date.now(), name: 'index.html', content: '' });
    }
    if (!state.files.some(x => x.id === state.activeId)) {
      state.activeId = state.files[0].id;
    }
    saveState();
    loadActiveFile();
    return true;
  },
    renameFile(oldName, newName) {
    const cleanNew = (newName || '').trim();
    if (!cleanNew) return false;
    const f = oldName
      ? state.files.find(x => x.name === oldName || x.path === oldName)
      : getActiveFile();
    if (!f) return false;
    const collision = state.files.find(x => (x.name === cleanNew || x.path === cleanNew) && x.id !== f.id);
    if (collision) return false;
    const parts = cleanNew.split('/');
    const fileName = parts.pop();
    const folderPath = parts.join('/');
    if (folderPath) ensureFolder(folderPath);
    f.name = fileName;
    f.path = cleanNew;
    saveState();
    loadActiveFile();
    return true;
  },
  getTree() {
    return { folders: state.folders.slice(), files: state.files.map(f => ({ id: f.id, name: f.name, path: f.path })) };
  },
  createFolder(path) {
    ensureFolder(path.trim());
    saveState();
    renderFileTree();
  },
  moveFile(oldPath, newPath) {
    const f = state.files.find(x => x.path === oldPath || x.name === oldPath);
    if (!f) return false;
    const parts = newPath.split('/');
    const fileName = parts.pop();
    const folderPath = parts.join('/');
    if (folderPath) ensureFolder(folderPath);
    f.name = fileName;
    f.path = newPath;
    saveState();
    loadActiveFile();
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
    const all = loadSnaps();
    const list = all[file.name] || [];
    if (list[0] && list[0].content === file.content) return; // Skip identical content
    list.unshift({ ts: Date.now(), content: file.content });
    if (list.length > MAX_SNAPS) list.length = MAX_SNAPS;
    all[file.name] = list;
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
      const list = loadSnaps()[f.name] || [];
      if (!list.length) {
        alert('No snapshots saved yet for ' + f.name + '.');
        return;
      }
      const choices = list.map((s, i) => {
        const t = new Date(s.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        return `${i + 1}. ${t} (${s.content.length} chars)`;
      }).join('\n');
      const pick = prompt(`Restore snapshot for ${f.name} (enter number 1-${list.length}):\n\n${choices}`, '1');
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
  const sidebar = document.getElementById('sidebar');
  sidebar.classList.toggle('collapsed');
};

document.getElementById('btn-collapse-sidebar').onclick = () => {
  document.getElementById('sidebar').classList.add('collapsed');
};

document.getElementById('btn-new-folder').onclick = () => {
  const path = prompt('New folder path (e.g. src/components, assets/images):', 'src');
  if (!path) return;
  ensureFolder(path.trim());
  saveState(); renderFileTree();
};

document.getElementById('btn-new-file-side').onclick = () => {
  const name = prompt('New file path (e.g. src/utils.js):', 'untitled.js');
  if (!name) return;
  const trimmed = name.trim();
  const parts = trimmed.split('/');
  const fileName = parts.pop();
  const folderPath = parts.join('/');
  if (folderPath) ensureFolder(folderPath);
  const id = 'f' + Date.now() + Math.floor(Math.random() * 999);
  state.files.push({ id, name: fileName, path: trimmed, content: '' });
  state.activeId = id;
  saveState(); loadActiveFile();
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

// Update file opener to store path
const origFileInputHandler = document.getElementById('file-input').onchange;
document.getElementById('file-input').onchange = (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const id = 'f' + Date.now() + Math.floor(Math.random() * 999);
    state.files.push({ id, name: file.name, path: file.name, content: reader.result });
    state.activeId = id;
    saveState(); loadActiveFile();
  };
  reader.readAsText(file);
  e.target.value = '';
};

loadActiveFile();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
