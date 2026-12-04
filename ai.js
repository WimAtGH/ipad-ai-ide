(function () {
  const AI_KEY = 'ipad_ai_ide_cfg_v1';
  const cfg = Object.assign(
    { provider: 'groq', groqCred: '', orCred: '', orModel: 'openrouter/free', localUrl: 'http://127.0.0.1:8080', localModel: 'local', includeFile: true },
    JSON.parse(localStorage.getItem(AI_KEY) || '{}')
  );
  const saveCfg = () => localStorage.setItem(AI_KEY, JSON.stringify(cfg));
  const messages = [];
  let activeCtrl = null;

  const style = document.createElement('style');
  style.textContent = `
    #ai-drawer, #ai-msgs, .ai-foot { background:#141417 !important; color:#cbd5e1 !important; }
    .ai-head { display:flex; align-items:center; justify-content:space-between; padding:8px 10px; border-bottom:1px solid #27272a; background:#1a1a1f; }
    .ai-cfg { padding:8px 10px; border-bottom:1px solid #27272a; display:flex; flex-direction:column; gap:6px; background:#17171c; }
    .ai-cfg.hidden { display:none; }
    .ai-row { display:flex; flex-direction:column; gap:3px; font-size:11px; color:#94a3b8; }
    .ai-select, .ai-line {
      width:100%; background:#1e1e24; color:#cbd5e1; border:1px solid #2e2e36;
      border-radius:6px; padding:6px 8px; font-size:13px; font-family:inherit;
    }
    .ai-line { height:32px; resize:none; overflow:hidden; white-space:nowrap; line-height:18px; -webkit-text-security:disc; }
    .ai-plain { -webkit-text-security:none; }
    .ai-select:focus, .ai-line:focus, #ai-prompt:focus { outline:none; border-color:#14b8a6; }
    #ai-msgs { flex:1; min-height:0; overflow-y:auto; -webkit-overflow-scrolling:touch; padding:10px; display:flex; flex-direction:column; gap:10px; font-size:13px; }
    .msg { padding:8px 10px; border-radius:8px; line-height:1.45; white-space:pre-wrap; word-break:break-word; color:#cbd5e1; }
    .msg.user { background:#152c2b; border:1px solid #0f766e; align-self:flex-end; max-width:90%; }
    .msg.assistant { background:#1a1a1f; border:1px solid #27272a; align-self:stretch; }
    .code-wrap { margin:6px 0; border:1px solid #27272a; border-radius:6px; overflow:hidden; background:#1e1e24; }
    .code-bar { display:flex; justify-content:space-between; align-items:center; padding:4px 8px; background:#23232a; border-bottom:1px solid #27272a; font-size:11px; color:#94a3b8; }
    .code-pre { margin:0; padding:8px; overflow-x:auto; font-family:monospace; font-size:12px; color:#cbd5e1; }
    .ai-foot { padding:8px; border-top:1px solid #27272a; display:flex; flex-direction:column; gap:6px; }
    #ai-prompt {
      width:100%; min-height:54px; max-height:140px; resize:none; background:#1e1e24;
      color:#cbd5e1; border:1px solid #2e2e36; border-radius:6px; padding:8px; font-size:14px; font-family:inherit;
    }
  `;
  document.head.appendChild(style);

  const drawer = document.getElementById('ai-drawer');
  drawer.innerHTML = `
    <div class="ai-head">
      <strong style="color:var(--teal);font-size:14px;">AI Assistant</strong>
      <div style="display:flex;gap:6px;">
        <button id="ai-toggle-cfg">Keys</button>
        <button id="ai-clear">Clear</button>
        <button id="ai-close">×</button>
      </div>
    </div>
    <div class="ai-cfg" id="ai-cfg-box">
      <div class="ai-row">
        <span>Provider</span>
        <select id="ai-prov" class="ai-select">
          <option value="groq">Groq (openai/gpt-oss-120b)</option>
          <option value="openrouter">OpenRouter (Free / Custom)</option>
          <option value="local">Local (ToshLLM / llama.cpp)</option>
        </select>
      </div>
      <div class="ai-row" id="row-groq">
        <span>Groq Credential</span>
        <textarea id="cred-g" class="ai-line" rows="1" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" placeholder="gsk_..."></textarea>
      </div>
      <div class="ai-row" id="row-or" style="display:none;">
        <span>OpenRouter Credential</span>
        <textarea id="cred-o" class="ai-line" rows="1" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" placeholder="sk-or-..."></textarea>
        <span style="margin-top:4px;">OpenRouter Model</span>
        <textarea id="model-o" class="ai-line ai-plain" rows="1" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off"></textarea>
      </div>
      <div class="ai-row" id="row-local" style="display:none;">
        <span>Local Server URL</span>
        <textarea id="url-l" class="ai-line ai-plain" rows="1" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" placeholder="http://127.0.0.1:8080"></textarea>
        <span style="margin-top:4px;">Model Name (optional)</span>
        <textarea id="model-l" class="ai-line ai-plain" rows="1" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" placeholder="local"></textarea>
      </div>
      <div class="ai-row" id="row-or" style="display:none;">
        <span>OpenRouter Credential</span>
        <textarea id="cred-o" class="ai-line" rows="1" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" placeholder="sk-or-..."></textarea>
        <span style="margin-top:4px;">OpenRouter Model</span>
        <textarea id="model-o" class="ai-line ai-plain" rows="1" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off"></textarea>
      </div>
      <div class="ai-row" id="row-nv" style="display:none;">
        <span>NVIDIA NIM Credential</span>
        <textarea id="cred-n" class="ai-line" rows="1" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" placeholder="nvapi-..."></textarea>
      </div>
    </div>
    <div id="ai-msgs"></div>
    <div class="ai-foot">
      <label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted);">
        <input type="checkbox" id="ai-ctx" /> Include active file context
      </label>
      <textarea id="ai-prompt" placeholder="Ask AI to write or edit code... (Enter to send)"></textarea>
      <button id="ai-send" class="primary" style="width:100%;">Send</button>
    </div>
  `;

  const provEl = document.getElementById('ai-prov');
  const gEl = document.getElementById('cred-g');
  const oEl = document.getElementById('cred-o');
  const lUrlEl = document.getElementById('url-l');
  const lModEl = document.getElementById('model-l');
  const mEl = document.getElementById('model-o');
  const ctxEl = document.getElementById('ai-ctx');
  const promptEl = document.getElementById('ai-prompt');
  const msgsEl = document.getElementById('ai-msgs');

  provEl.value = cfg.provider;
  gEl.value = cfg.groqCred;
  oEl.value = cfg.orCred;
  lUrlEl.value = cfg.localUrl || 'http://127.0.0.1:8080';
  lModEl.value = cfg.localModel || 'local';
  mEl.value = cfg.orModel;
  ctxEl.checked = cfg.includeFile;

  function syncProviderUI() {
    document.getElementById('row-groq').style.display = provEl.value === 'groq' ? 'flex' : 'none';
    document.getElementById('row-or').style.display = provEl.value === 'openrouter' ? 'flex' : 'none';
    document.getElementById('row-local').style.display = provEl.value === 'local' ? 'flex' : 'none';
  }

  syncProviderUI();

  provEl.onchange = () => { cfg.provider = provEl.value; saveCfg(); syncProviderUI(); };
  gEl.oninput = () => { cfg.groqCred = gEl.value.trim(); saveCfg(); };
  oEl.oninput = () => { cfg.orCred = oEl.value.trim(); saveCfg(); };
  lUrlEl.oninput = () => { cfg.localUrl = lUrlEl.value.trim() || 'http://127.0.0.1:8080'; saveCfg(); };
  lModEl.oninput = () => { cfg.localModel = lModEl.value.trim() || 'local'; saveCfg(); };
  mEl.oninput = () => { cfg.orModel = mEl.value.trim() || 'openrouter/free'; saveCfg(); };
  ctxEl.onchange = () => { cfg.includeFile = ctxEl.checked; saveCfg(); };

  document.getElementById('ai-toggle-cfg').onclick = () => document.getElementById('ai-cfg-box').classList.toggle('hidden');
  document.getElementById('ai-close').onclick = () => drawer.classList.remove('open');
  document.getElementById('ai-clear').onclick = () => {
    if (activeCtrl) { activeCtrl.abort(); activeCtrl = null; }
    messages.length = 0;
    msgsEl.innerHTML = '';
  };

  function appendMessage(role, text) {
    const div = document.createElement('div');
    div.className = 'msg ' + role;
    if (role === 'user') {
      div.textContent = text;
    } else {
        if (!text.includes('```') && /<!doctype html>|<html[\s>]/i.test(text)) {
        const start = text.search(/<!doctype html>|<html[\s>]/i);
        const before = text.slice(0, start).trim();
        const rawHtml = text.slice(start).trim();
        text = (before ? before + '\n' : '') + '```html\n' + rawHtml + '\n```';
      }
      const chunks = text.split('```');
      chunks.forEach((chunk, idx) => {
        if (idx % 2 === 0) {
          if (chunk) {
            const span = document.createElement('span');
            span.textContent = chunk;
            div.appendChild(span);
          }
        } else {
          const nl = chunk.indexOf('\n');
          let lang = nl > -1 ? chunk.slice(0, nl).trim() || 'code' : 'code';
          let code = (nl > -1 ? chunk.slice(nl + 1) : chunk).trim();
          const cmdMatch = lang === 'code' && !code.includes('\n') && code.match(/^(rename|delete|close)\s+(.+)$/i);
          if (cmdMatch) {
            lang = cmdMatch[1].toLowerCase();
            code = cmdMatch[2].trim();
          }

          if (lang.toLowerCase() === 'rename') {
            const parts = code.split('->').map(s => s.trim());
            const oldName = parts.length > 1 ? parts[0] : null;
            const newName = parts.length > 1 ? parts[1] : parts[0];
            let prevName = null;

            const wrap = document.createElement('div');
            wrap.className = 'code-wrap';
            const bar = document.createElement('div');
            bar.className = 'code-bar';
            bar.innerHTML = `<span>Rename → <strong>${newName}</strong></span>`;

            const btns = document.createElement('div');
            btns.style.cssText = 'display:flex;gap:4px;';

            const applyBtn = document.createElement('button');
            applyBtn.textContent = 'Rename';
            applyBtn.style.cssText = 'padding:3px 7px;font-size:11px;';
            applyBtn.onclick = () => {
              const f = oldName ? { name: oldName } : window.IDE.getActiveFile();
              if (!f) return;
              prevName = f.name;
              const ok = window.IDE.renameFile(oldName, newName);
              applyBtn.textContent = ok ? 'Renamed!' : 'Name exists';
              setTimeout(() => (applyBtn.textContent = 'Rename'), 1400);
            };

            const undoBtn = document.createElement('button');
            undoBtn.textContent = 'Undo';
            undoBtn.style.cssText = 'padding:3px 7px;font-size:11px;';
            undoBtn.onclick = () => {
              if (!prevName) return;
              window.IDE.renameFile(newName, prevName);
              undoBtn.textContent = 'Undone!';
              setTimeout(() => (undoBtn.textContent = 'Undo'), 1200);
            };

            btns.append(applyBtn, undoBtn);
            bar.appendChild(btns);
            wrap.appendChild(bar);
            div.appendChild(wrap);
            if (idx === 1) setTimeout(() => { if (window.IDE && window.IDE.renameFile) applyBtn.click(); }, 0);
            return;
          }

          if (lang.toLowerCase() === 'delete') {
            const targetName = code.trim();
            const wrap = document.createElement('div');
            wrap.className = 'code-wrap';
            const bar = document.createElement('div');
            bar.className = 'code-bar';
            bar.innerHTML = `<span>Delete → <strong>${targetName}</strong></span>`;

            const btns = document.createElement('div');
            btns.style.cssText = 'display:flex;gap:4px;';

            const delBtn = document.createElement('button');
            delBtn.textContent = 'Delete';
            delBtn.style.cssText = 'padding:3px 7px;font-size:11px;';
            delBtn.onclick = () => {
              const ok = window.IDE.deleteFile(targetName);
              delBtn.textContent = ok ? 'Deleted!' : 'Not found';
              setTimeout(() => (delBtn.textContent = 'Delete'), 1400);
            };

            btns.append(delBtn);
            bar.appendChild(btns);
            wrap.appendChild(bar);
            div.appendChild(wrap);
            return;
          }

          if (lang.toLowerCase() === 'patch' || lang.toLowerCase().startsWith('patch:')) {
            const patchTarget = lang.includes(':') ? lang.slice(lang.indexOf(':') + 1).trim() : null;
            const blocks = [];
            const re = /<<+SEARCH\n([\s\S]*?)\n===\n([\s\S]*?)(?:\n>>+|$)/g;
            let m;
            while ((m = re.exec(code)) !== null) {
              blocks.push({ search: m[1], replace: m[2] });
            }

            const wrap = document.createElement('div');
            wrap.className = 'code-wrap';
            const bar = document.createElement('div');
            bar.className = 'code-bar';
            const labelSpan = document.createElement('span');
            const targetTag = patchTarget ? ` → ${patchTarget}` : '';
            labelSpan.textContent = `Patch${targetTag} (${blocks.length} edit${blocks.length === 1 ? '' : 's'})`;
            bar.appendChild(labelSpan);

            const btns = document.createElement('div');
            btns.style.cssText = 'display:flex;gap:4px;';

            const pre = document.createElement('pre');
            pre.className = 'code-pre';
            pre.textContent = code;
            pre.style.display = 'none';

            const toggleBtn = document.createElement('button');
            toggleBtn.textContent = 'Show';
            toggleBtn.style.cssText = 'padding:3px 7px;font-size:11px;';
            toggleBtn.onclick = () => {
              const hidden = pre.style.display === 'none';
              pre.style.display = hidden ? 'block' : 'none';
              toggleBtn.textContent = hidden ? 'Hide' : 'Show';
            };

            let backupCode = null;
            let resolvedName = patchTarget;
            const applyBtn = document.createElement('button');
            applyBtn.textContent = 'Apply';
            applyBtn.style.cssText = 'padding:3px 7px;font-size:11px;';
            applyBtn.onclick = () => {
              if (!blocks.length) return;
              const activeF = window.IDE.getActiveFile();
              resolvedName = patchTarget || (activeF ? activeF.name : null);
              const original = patchTarget && window.IDE.readFile
                ? window.IDE.readFile(patchTarget)
                : (activeF ? activeF.content : null);

              if (original === null) {
                labelSpan.textContent = `⚠️ File not found: ${patchTarget}`;
                labelSpan.style.color = '#f87171';
                return;
              }

              backupCode = original;
              let updated = original;
              let matched = 0;

              for (const b of blocks) {
                if (updated.includes(b.search)) {
                  updated = updated.replace(b.search, () => b.replace);
                  matched++;
                } else {
                  const trimSearch = b.search.split('\n').map(l => l.trim()).join('\n');
                  const lines = updated.split('\n');
                  const sLen = b.search.split('\n').length;
                  for (let i = 0; i <= lines.length - sLen; i++) {
                    const sliceTrim = lines.slice(i, i + sLen).map(l => l.trim()).join('\n');
                    if (sliceTrim === trimSearch) {
                      lines.splice(i, sLen, b.replace);
                      updated = lines.join('\n');
                      matched++;
                      break;
                    }
                  }
                }
              }

              if (matched === 0) {
                labelSpan.textContent = `⚠️ Search block not found${targetTag}`;
                labelSpan.style.color = '#f87171';
                return;
              }

              if (patchTarget && window.IDE.writeFile) {
                window.IDE.writeFile(patchTarget, updated);
              } else {
                window.IDE.replaceActiveContent(updated);
              }

              if (window.IDE.checkSyntax) {
                const check = window.IDE.checkSyntax(resolvedName, updated);
                if (!check.ok) {
                  labelSpan.textContent = `⚠️ ${check.error}`;
                  labelSpan.style.color = '#f87171';
                } else {
                  labelSpan.textContent = `Patched${targetTag} (${matched}/${blocks.length})`;
                  labelSpan.style.color = '';
                }
              } else {
                labelSpan.textContent = `Patched${targetTag} (${matched}/${blocks.length})`;
              }
              applyBtn.textContent = 'Applied!';
              setTimeout(() => (applyBtn.textContent = 'Apply'), 1200);
            };

            const undoBtn = document.createElement('button');
            undoBtn.textContent = 'Undo';
            undoBtn.style.cssText = 'padding:3px 7px;font-size:11px;';
            undoBtn.onclick = () => {
              if (backupCode === null) return;
              if (patchTarget && window.IDE.writeFile) {
                window.IDE.writeFile(patchTarget, backupCode);
              } else {
                window.IDE.replaceActiveContent(backupCode);
              }
              labelSpan.textContent = `Patch${targetTag} (${blocks.length} edit${blocks.length === 1 ? '' : 's'})`;
              labelSpan.style.color = '';
              undoBtn.textContent = 'Undone!';
              setTimeout(() => (undoBtn.textContent = 'Undo'), 1200);
            };

            btns.append(toggleBtn, applyBtn, undoBtn);
            bar.appendChild(btns);
            wrap.append(bar, pre);
            div.appendChild(wrap);

            if (idx === 1) setTimeout(() => { if (window.IDE) applyBtn.click(); }, 0);
            return;
          }

        const isPatch = lang.toLowerCase() === 'patch' || lang.toLowerCase().startsWith('patch:');
        if (isPatch) {
          const patchTarget = lang.includes(':') ? lang.slice(lang.indexOf(':') + 1).trim() : null;
          const wrap = document.createElement('div');
          wrap.className = 'code-wrap';
          const bar = document.createElement('div');
          bar.className = 'code-bar';
          const labelSpan = document.createElement('span');
          labelSpan.textContent = `Patch${patchTarget ? ': ' + patchTarget : ''}`;
          bar.appendChild(labelSpan);

          const btns = document.createElement('div');
          btns.style.cssText = 'display:flex;gap:4px;';
          const pre = document.createElement('pre');
          pre.className = 'code-pre';
          pre.textContent = code;
          pre.style.display = 'none';

          const toggleBtn = document.createElement('button');
          toggleBtn.textContent = 'Show';
          toggleBtn.style.cssText = 'padding:3px 7px;font-size:11px;';
          toggleBtn.onclick = () => {
            const hidden = pre.style.display === 'none';
            pre.style.display = hidden ? 'block' : 'none';
            toggleBtn.textContent = hidden ? 'Hide' : 'Show';
          };

          // Resilient parser: handles <<<SEARCH / === / >>> AND swapped >>> / === delimiter orders
          function parseHunks(raw) {
            const hunks = [];
            const re = /<{3,}\s*(?:SEARCH)?\r?\n([\s\S]*?)\r?\n(={3,}|>{3,}(?:\s*REPLACE)?)\r?\n([\s\S]*?)\r?\n(>{3,}(?:\s*REPLACE)?|={3,})(?=\r?\n|$)/g;
            let m;
            while ((m = re.exec(raw)) !== null) {
              hunks.push({ search: m[1], replace: m[3] });
            }
            return hunks;
          }

          let backupCode = null;
          const applyBtn = document.createElement('button');
          applyBtn.textContent = 'Apply';
          applyBtn.style.cssText = 'padding:3px 7px;font-size:11px;';
          applyBtn.onclick = () => {
            const f = window.IDE.getActiveFile();
            const targetName = patchTarget || (f && f.name);
            let src = patchTarget && window.IDE.readFile ? window.IDE.readFile(patchTarget) : (f ? f.content : null);
            if (src === null) {
              labelSpan.textContent = `⚠️ File not found: ${targetName}`;
              labelSpan.style.color = '#f87171';
              return;
            }
            const hunks = parseHunks(code);
            if (!hunks.length) {
              labelSpan.textContent = '⚠️ No valid SEARCH/REPLACE blocks found';
              labelSpan.style.color = '#f87171';
              return;
            }
            backupCode = src;
            let matched = 0;
            for (const h of hunks) {
              if (src.includes(h.search)) {
                src = src.replace(h.search, () => h.replace);
                matched++;
              }
            }
            if (!matched) {
              labelSpan.textContent = `⚠️ Search snippet not found in ${targetName}`;
              labelSpan.style.color = '#f87171';
              return;
            }
            if (patchTarget && window.IDE.writeFile) {
              window.IDE.writeFile(patchTarget, src);
            } else {
              window.IDE.replaceActiveContent(src);
            }
            labelSpan.textContent = `Patched ${targetName} (${matched}/${hunks.length})`;
            labelSpan.style.color = '';
            applyBtn.textContent = 'Applied!';
            setTimeout(() => (applyBtn.textContent = 'Apply'), 1200);
          };

          const undoBtn = document.createElement('button');
          undoBtn.textContent = 'Undo';
          undoBtn.style.cssText = 'padding:3px 7px;font-size:11px;';
          undoBtn.onclick = () => {
            if (backupCode === null) return;
            if (patchTarget && window.IDE.writeFile) {
              window.IDE.writeFile(patchTarget, backupCode);
            } else {
              window.IDE.replaceActiveContent(backupCode);
            }
            labelSpan.textContent = `Patch${patchTarget ? ': ' + patchTarget : ''}`;
            labelSpan.style.color = '';
            undoBtn.textContent = 'Undone!';
            setTimeout(() => (undoBtn.textContent = 'Undo'), 1200);
          };

          btns.append(toggleBtn, applyBtn, undoBtn);
          bar.appendChild(btns);
          wrap.append(bar, pre);
          div.appendChild(wrap);
          return;
        }

        if (lang.toLowerCase() === 'read') {
          const badge = document.createElement('div');
          badge.className = 'code-wrap';
          badge.innerHTML = `<div class="code-bar"><span>Reading <strong>${code.trim()}</strong>…</span></div>`;
          div.appendChild(badge);
          return;
          }

          const targetFile = lang.toLowerCase().startsWith('file:') ? lang.slice(5).trim() : null;
          const lineCount = code.split('\n').length;
          const wrap = document.createElement('div');
          wrap.className = 'code-wrap';

          const bar = document.createElement('div');
          bar.className = 'code-bar';
          const labelSpan = document.createElement('span');
          labelSpan.textContent = targetFile
            ? `New/Edit: ${targetFile} (${lineCount} lines)`
            : `${lang} (${lineCount} lines)`;
          bar.appendChild(labelSpan);

          const btns = document.createElement('div');
          btns.style.cssText = 'display:flex;gap:4px;';

          const pre = document.createElement('pre');
          pre.className = 'code-pre';
          pre.textContent = code;
          pre.style.display = 'none';

          const toggleBtn = document.createElement('button');
          toggleBtn.textContent = 'Show';
          toggleBtn.style.cssText = 'padding:3px 7px;font-size:11px;';
          toggleBtn.onclick = () => {
            const hidden = pre.style.display === 'none';
            pre.style.display = hidden ? 'block' : 'none';
            toggleBtn.textContent = hidden ? 'Hide' : 'Show';
          };

          let backupCode = null;
          const applyBtn = document.createElement('button');
          applyBtn.textContent = 'Apply';
          applyBtn.style.cssText = 'padding:3px 7px;font-size:11px;';
          applyBtn.onclick = () => {
            const f = window.IDE.getActiveFile();
            const existing = targetFile && window.IDE.readFile ? window.IDE.readFile(targetFile) : (f ? f.content : '');
            if (!targetFile && existing && existing.split('\n').length > 15 && lineCount < existing.split('\n').length * 0.5) {
              if (!confirm(`Replace ${f.name} (${existing.split('\n').length} lines) with ${lineCount}-line ${lang} snippet?`)) return;
            }
            if (f) backupCode = f.content;
            if (targetFile && window.IDE.writeFile) {
              window.IDE.writeFile(targetFile, code);
            } else {
              window.IDE.replaceActiveContent(code);
            }
            if (window.IDE.checkSyntax) {
              const check = window.IDE.checkSyntax(targetFile || (f && f.name), code);
              if (!check.ok) {
                labelSpan.textContent = `⚠️ ${check.error}`;
                labelSpan.style.color = '#f87171';
              } else {
                labelSpan.textContent = `${targetFile ? 'Saved ' + targetFile : lang} (${lineCount} lines)`;
                labelSpan.style.color = '';
              }
            }
            applyBtn.textContent = 'Applied!';
            setTimeout(() => (applyBtn.textContent = 'Apply'), 1200);
          };

          const undoBtn = document.createElement('button');
          undoBtn.textContent = 'Undo';
          undoBtn.style.cssText = 'padding:3px 7px;font-size:11px;';
          undoBtn.onclick = () => {
            if (backupCode === null) return;
            window.IDE.replaceActiveContent(backupCode);
            labelSpan.textContent = `${lang} (${lineCount} lines)`;
            labelSpan.style.color = '';
            undoBtn.textContent = 'Undone!';
            setTimeout(() => (undoBtn.textContent = 'Undo'), 1200);
          };

          btns.append(toggleBtn, applyBtn, undoBtn);
          bar.appendChild(btns);
          wrap.append(bar, pre);
          div.appendChild(wrap);

          if (idx === 1 && targetFile) setTimeout(() => { if (window.IDE) applyBtn.click(); }, 0);
        }
      });
    }
    msgsEl.appendChild(div);
    msgsEl.scrollTop = msgsEl.scrollHeight;
    return div;
  }

    async function sendPrompt(autoPrompt, hop = 0) {
    const isAuto = typeof autoPrompt === 'string';
    const text = isAuto ? autoPrompt.trim() : promptEl.value.trim();
    if (!text) return;
    const slash = text.match(/^\/(new|rename|delete|close)\s*(.*)$/i);
    if (!isAuto && slash && window.IDE) {
      const cmd = slash[1].toLowerCase();
      const arg = slash[2].trim();
      promptEl.value = '';
      appendMessage('user', text);
      if (cmd === 'new' && arg) {
        if (window.IDE.readFile && window.IDE.readFile(arg) !== null) {
          appendMessage('assistant', `⚠️ "${arg}" already exists! Use /rename or pick another name.`);
        } else {
          window.IDE.writeFile(arg, '');
          appendMessage('assistant', `Created blank file: ${arg}`);
        }
      } else if (cmd === 'rename' && arg) {
        const parts = arg.split(/\s+to\s+|->/i).map(s => s.trim());
        const ok = parts.length > 1
          ? window.IDE.renameFile(parts[0], parts[1])
          : window.IDE.renameFile(null, parts[0]);
        appendMessage('assistant', ok ? `Renamed to ${parts[parts.length - 1]}` : 'Rename failed (check name)');
      } else if (cmd === 'delete' && arg) {
        const ok = window.IDE.deleteFile(arg);
        appendMessage('assistant', ok ? `Deleted ${arg}` : `Not found: ${arg}`);
      } else if (cmd === 'close') {
        const ok = window.IDE.closeFile ? window.IDE.closeFile(arg || null) : false;
        appendMessage('assistant', ok ? 'Closed tab.' : 'Nothing to close.');
      }
      return;
    }
    const prov = cfg.provider;
    const isGroq = prov === 'groq';
    const isLocal = prov === 'local';
    const rawCred = isGroq ? cfg.groqCred : (isLocal ? 'local' : cfg.orCred);
    const cred = (rawCred || '').replace(/[^a-zA-Z0-9._-]/g, '');
    if (!isLocal && !cred) {
      appendMessage('assistant', `Please enter your ${isGroq ? 'Groq' : 'OpenRouter'} credential above first.`);
      return;
    }

    if (!isAuto) {
      promptEl.value = '';
      appendMessage('user', text);
    }

    // Keep only short prompt text in history so tokens never blow up
    messages.push({ role: 'user', content: text });

    // Send only the last 4 turns + a single snapshot of the current active file
    const outgoing = [
      { role: 'system', content: 'You are an expert web developer assistant inside an iPad code editor. NEVER output XML tool tags like <tool_call> or <ifm|tool_calls>. Always respond using standard markdown triple-backtick fenced blocks. To read another open tab first, output ONLY ```read\nfilename.ext\n```. For targeted edits, prefer ```patch or ```patch:filename.ext with:\n<<<SEARCH\nexact existing lines\n===\nreplacement lines\n>>>\nFor new files or full rewrites, output the complete code inside ```file:filename.ext (or ```html / ```js). To rename, use ```rename\nnewname.ext\n```. To delete, use ```delete\nfilename.ext\n```.' },
      ...messages.slice(-4)
    ];

    if (cfg.includeFile && window.IDE) {
      const f = window.IDE.getActiveFile();
      const allTabs = window.IDE.listFiles ? window.IDE.listFiles().map(x => x.name).join(', ') : '';
      if (f) {
        outgoing[outgoing.length - 1] = {
          role: 'user',
          content: text + (allTabs ? '\n\nOpen tabs: ' + allTabs : '') + '\n\nActive file (' + f.name + '):\n```\n' + f.content + '\n```'
        };
      }
    }

    const statusDiv = appendMessage('assistant', 'Thinking...');
    const defaultLocal = 'http:' + '//127.0.0.1:8080';
    const localEndpoint = (cfg.localUrl || defaultLocal).replace(/\/+$/, '') + '/v1/chat/completions';
    const url = isGroq
      ? 'https://api.groq.com/openai/v1/chat/completions'
      : (isLocal ? localEndpoint : 'https://openrouter.ai/api/v1/chat/completions');
    const model = isGroq
      ? 'openai/gpt-oss-120b'
      : (isLocal ? (cfg.localModel || 'local') : (cfg.orModel || 'openrouter/free').trim());
    const t0 = performance.now();
    if (activeCtrl) activeCtrl.abort();
    activeCtrl = new AbortController();

    try {
      const res = await fetch(url, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        signal: activeCtrl.signal,
        headers: {
          'Authorization': 'Bearer ' + cred,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model,
          messages: outgoing
        })
      });
      const data = await res.json();
      const elapsedSec = (performance.now() - t0) / 1000;
      statusDiv.remove();
      if (!res.ok) throw new Error(data.error?.message || ('HTTP ' + res.status));

      const msgObj = data.choices?.[0]?.message || {};
      const reply = (msgObj.content || msgObj.reasoning || '').trim() || '(Model returned empty response — try again or switch provider)';
      const outTokens = data.usage?.completion_tokens || Math.ceil(reply.length / 4);
      const tps = (outTokens / Math.max(elapsedSec, 0.05)).toFixed(1);

      messages.push({ role: 'assistant', content: reply });
      const msgDiv = appendMessage('assistant', reply);

      const meta = document.createElement('div');
      meta.style.cssText = 'margin-top:6px;font-size:11px;color:var(--muted);text-align:right;';
      meta.textContent = `${outTokens} tokens • ${elapsedSec.toFixed(2)}s • ${tps} tok/s`;
      msgDiv.appendChild(meta);

      const readMatch = reply.match(/```read\s*\n([^\n`]+)\n```/i);
      if (readMatch && hop < 2 && window.IDE && window.IDE.readFile) {
        const reqName = readMatch[1].trim();
        const fileData = window.IDE.readFile(reqName);
        const followUp = fileData !== null
          ? `Contents of ${reqName}:\n\`\`\`\n${fileData}\n\`\`\``
          : `File "${reqName}" is not open in any tab.`;
        setTimeout(() => sendPrompt(followUp, hop + 1), 50);
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      if (!statusDiv.parentNode) msgsEl.appendChild(statusDiv);
      statusDiv.textContent = `Error (${url.split('/')[2]}, key len ${cred.length}): ${err.message}`;
    } finally {

      activeCtrl = null;
    }
  }

  const sendBtn = document.getElementById('ai-send');
  const enhBtn = document.createElement('button');
  enhBtn.id = 'ai-enhance';
  enhBtn.type = 'button';
  enhBtn.textContent = '✨ Enhance';
  enhBtn.style.cssText = 'width:100%;background:#1e1e24;border:1px solid #2e2e36;color:#cbd5e1;padding:6px 10px;border-radius:6px;font-size:12px;cursor:pointer;';
  sendBtn.parentNode.insertBefore(enhBtn, sendBtn);

  async function enhancePrompt() {
    const raw = promptEl.value.trim();
    if (!raw) return;
    const isGroq = cfg.provider === 'groq';
    const isLocal = cfg.provider === 'local';
    const rawCred = isGroq ? cfg.groqCred : (isLocal ? 'local' : cfg.orCred);
    const cred = (rawCred || '').replace(/[^a-zA-Z0-9._-]/g, '');
    if (!isLocal && !cred) return alert('Add an API key first.');

    const defaultLocal = ['http:', '', '127.0.0.1:8080'].join('/');
    const localEndpoint = (cfg.localUrl || defaultLocal).trim().replace(/\/+$/, '') + '/v1/chat/completions';
    const url = isGroq
      ? ['https:', '', 'api.groq.com', 'openai', 'v1', 'chat', 'completions'].join('/')
      : (isLocal ? localEndpoint : ['https:', '', 'openrouter.ai', 'api', 'v1', 'chat', 'completions'].join('/'));
    const model = isGroq
      ? 'openai/gpt-oss-120b'
      : (isLocal ? (cfg.localModel || 'local') : (cfg.orModel || 'openrouter/free').trim());
    const f = window.IDE?.getActiveFile?.();
    const tabs = window.IDE?.listFiles ? window.IDE.listFiles().map(x => x.name).join(', ') : '';
    const ctx = (f ? `Active file: ${f.name}. ` : '') + (tabs ? `Open tabs: ${tabs}.` : '');

    enhBtn.disabled = true;
    enhBtn.textContent = 'Enhancing...';
    if (activeCtrl) activeCtrl.abort();
    activeCtrl = new AbortController();

    try {
      const res = await fetch(url, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
        signal: activeCtrl.signal,
        headers: {
          'Authorization': 'Bearer ' + cred,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: 'system',
              content: 'Rewrite the user\'s rough coding request into a clear, specific, concise prompt for an AI code editor assistant. Preserve the user\'s exact intent strictly—never add unrequested features or styling changes. Reference exact filenames from the provided IDE context when relevant, and ask for targeted <<<SEARCH / === / >>> patches rather than full file rewrites. Output ONLY the improved prompt text with no quotes or commentary.'
            },
            { role: 'user', content: `${ctx}\n\nRough prompt: ${raw}` }
          ]
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error?.message || ('HTTP ' + res.status));
      const improved = (data.choices?.[0]?.message?.content || '').trim();
      if (improved) {
        promptEl.value = improved;
        promptEl.style.height = 'auto';
        promptEl.style.height = Math.min(promptEl.scrollHeight, 140) + 'px';
      }
    } catch (err) {
      if (err.name !== 'AbortError') alert('Enhance failed: ' + err.message);
    } finally {
      activeCtrl = null;
      enhBtn.disabled = false;
      enhBtn.textContent = '✨ Enhance';
    }
  }

  enhBtn.onclick = enhancePrompt;
  sendBtn.onclick = () => sendPrompt();
  promptEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendPrompt();
    }
  });
})();
