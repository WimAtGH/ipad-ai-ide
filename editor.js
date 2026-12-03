const STORAGE_KEY = 'ipad_ai_ide_files_v1';
const DEFAULT_FILES = [
  {
    id: 'f1',
    name: 'index.html',
    content: '<!DOCTYPE html>\n<html>\n<head>\n  <style>\n    body { font-family: sans-serif; background: #111; color: #14b8a6; text-align: center; padding: 40px; }\n  </style>\n</head>\n<body>\n  <h1>Hello from iPad AI IDE!</h1>\n  <script>\n    console.log("Sandbox ready!");\n  <\/script>\n</body>\n</html>'
  }
];

let state = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null') || {
  files: DEFAULT_FILES,
  activeId: 'f1'
};

let syncTimer = null;
const saveState = () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { if (typeof updateDetachedPreview === 'function') updateDetachedPreview(); }, 400);
};

const getActiveFile = () => state.files.find(f => f.id === state.activeId) || state.files[0];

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
    getValue: () => cm.getValue(),
    setValue: (v) => cm.setValue(v),
    setMode: (m) => cm.setOption('mode', m),
    refresh: () => cm.refresh(),
    undo: () => cm.undo()

  };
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
    tab.innerHTML = `<span>${file.name}</span>` + (state.files.length > 1 ? `<span class="close">×</span>` : '');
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
  });
}

function loadActiveFile() {
  const f = getActiveFile();
  if (!f) return;
  state.activeId = f.id;
  editor.setMode(modeFor(f.name));
  if (editor.getValue() !== f.content) editor.setValue(f.content);
  renderTabs();
}

document.getElementById('btn-new').onclick = () => {
  const name = prompt('New file name (e.g. app.js, style.css):', 'script.js');
  if (!name) return;
  const id = 'f' + Date.now();
  state.files.push({ id, name: name.trim(), content: '' });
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
  if (!detachedWin || detachedWin.closed) return;
  if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
  const blob = new Blob([buildPreviewHTML()], { type: 'text/html' });
  previewBlobUrl = URL.createObjectURL(blob);
  detachedWin.location.replace(previewBlobUrl);
}

function runPreview() {
  const consoleBox = document.getElementById('console-box');
  consoleBox.innerHTML = '<div style="color:#71717a;">Console output:</div>';
  document.getElementById('preview-frame').srcdoc = buildPreviewHTML();
  document.getElementById('preview-modal').classList.add('open');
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

document.getElementById('btn-run').onclick = runPreview;
document.getElementById('btn-reload-preview').onclick = runPreview;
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
};
document.getElementById('btn-close-preview').onclick = () => document.getElementById('preview-modal').classList.remove('open');
document.getElementById('btn-ai').onclick = () => {
  document.getElementById('ai-drawer').classList.toggle('open');
  setTimeout(() => editor.refresh(), 50);
};

window.IDE = {
  getActiveFile,
    openOrUpdateFile(name, content) {
    let f = state.files.find(x => x.name === name);
    if (f) {
      f.prevContent = f.content;
      f.content = content;
    } else {
      f = { id: 'f' + Date.now() + Math.floor(Math.random() * 999), name, content };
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
    return state.files.map(f => ({ name: f.name, bytes: f.content.length }));
  },
  readFile(name) {
    const f = state.files.find(x => x.name === name);
    return f ? f.content : null;
  },
  writeFile(name, content) {
    const cleanName = name.trim();
    let f = state.files.find(x => x.name === cleanName);
    if (f) {
      f.content = content;
    } else {
      f = { id: 'f' + Date.now() + Math.floor(Math.random() * 1000), name: cleanName, content };
      state.files.push(f);
    }
    state.activeId = f.id;
    saveState();
    loadActiveFile();
    return f;
  },
  deleteFile(name) {
    const idx = state.files.findIndex(x => x.name === name);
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
      ? state.files.find(x => x.name === oldName)
      : getActiveFile();
    if (!f) return false;
    const collision = state.files.find(x => x.name === cleanNew && x.id !== f.id);
    if (collision) return false;
    f.name = cleanNew;
    saveState();
    loadActiveFile();
    return true;
  },
};

loadActiveFile();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}
