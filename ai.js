(function () {
  const AI_KEY = 'ipad_ai_ide_cfg_v1';
  const cfg = Object.assign(
    { provider: 'groq', groqCred: '', orCred: '', orModel: 'openrouter/free', includeFile: true },
    JSON.parse(localStorage.getItem(AI_KEY) || '{}')
  );
  const saveCfg = () => localStorage.setItem(AI_KEY, JSON.stringify(cfg));
  const messages = [];

  const style = document.createElement('style');
  style.textContent = `
    .ai-head { display:flex; align-items:center; justify-content:space-between; padding:8px 10px; border-bottom:1px solid var(--border); }
    .ai-cfg { padding:8px 10px; border-bottom:1px solid var(--border); display:flex; flex-direction:column; gap:6px; background:#121215; }
    .ai-cfg.hidden { display:none; }
    .ai-row { display:flex; flex-direction:column; gap:3px; font-size:11px; color:var(--muted); }
    .ai-select, .ai-line {
      width:100%; background:#09090b; color:var(--text); border:1px solid var(--border);
      border-radius:6px; padding:6px 8px; font-size:13px; font-family:inherit;
    }
    .ai-line { height:32px; resize:none; overflow:hidden; white-space:nowrap; line-height:18px; -webkit-text-security:disc; }
    .ai-plain { -webkit-text-security:none; }
    .ai-select:focus, .ai-line:focus, #ai-prompt:focus { outline:none; border-color:var(--teal); }
    #ai-msgs { flex:1; min-height:0; overflow-y:auto; -webkit-overflow-scrolling:touch; padding:10px; display:flex; flex-direction:column; gap:10px; font-size:13px; }
    .msg { padding:8px 10px; border-radius:8px; line-height:1.45; white-space:pre-wrap; word-break:break-word; }
    .msg.user { background:#132a28; border:1px solid #0f766e; align-self:flex-end; max-width:90%; }
    .msg.assistant { background:#121215; border:1px solid var(--border); align-self:stretch; }
    .code-wrap { margin:6px 0; border:1px solid var(--border); border-radius:6px; overflow:hidden; background:#09090b; }
    .code-bar { display:flex; justify-content:space-between; align-items:center; padding:4px 8px; background:#18181b; border-bottom:1px solid var(--border); font-size:11px; color:var(--muted); }
    .code-pre { margin:0; padding:8px; overflow-x:auto; font-family:monospace; font-size:12px; color:#e4e4e7; }
    .ai-foot { padding:8px; border-top:1px solid var(--border); display:flex; flex-direction:column; gap:6px; background:var(--panel); }
    #ai-prompt {
      width:100%; min-height:54px; max-height:120px; resize:none; background:#09090b;
      color:var(--text); border:1px solid var(--border); border-radius:6px; padding:8px; font-size:14px; font-family:inherit;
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
  const mEl = document.getElementById('model-o');
  const ctxEl = document.getElementById('ai-ctx');
  const promptEl = document.getElementById('ai-prompt');
  const msgsEl = document.getElementById('ai-msgs');

  provEl.value = cfg.provider;
  gEl.value = cfg.groqCred;
  oEl.value = cfg.orCred;
  mEl.value = cfg.orModel;
  ctxEl.checked = cfg.includeFile;

  function syncProviderUI() {
    const isGroq = provEl.value === 'groq';
    document.getElementById('row-groq').style.display = isGroq ? 'flex' : 'none';
    document.getElementById('row-or').style.display = isGroq ? 'none' : 'flex';
  }
  syncProviderUI();

  provEl.onchange = () => { cfg.provider = provEl.value; saveCfg(); syncProviderUI(); };
  gEl.oninput = () => { cfg.groqCred = gEl.value.trim(); saveCfg(); };
  oEl.oninput = () => { cfg.orCred = oEl.value.trim(); saveCfg(); };
  mEl.oninput = () => { cfg.orModel = mEl.value.trim() || 'openrouter/free'; saveCfg(); };
  ctxEl.onchange = () => { cfg.includeFile = ctxEl.checked; saveCfg(); };

  document.getElementById('ai-toggle-cfg').onclick = () => document.getElementById('ai-cfg-box').classList.toggle('hidden');
  document.getElementById('ai-close').onclick = () => drawer.classList.remove('open');
  document.getElementById('ai-clear').onclick = () => { messages.length = 0; msgsEl.innerHTML = ''; };

    function appendMessage(role, text) {
    const div = document.createElement('div');
    div.className = 'msg ' + role;
    if (role === 'user') {
      div.textContent = text;
    } else {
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
          const lang = nl > -1 ? chunk.slice(0, nl).trim() || 'code' : 'code';
          const code = (nl > -1 ? chunk.slice(nl + 1) : chunk).trim();
          const lineCount = code.split('\n').length;

          const wrap = document.createElement('div');
          wrap.className = 'code-wrap';

          const bar = document.createElement('div');
          bar.className = 'code-bar';
          bar.innerHTML = `<span>${lang} (${lineCount} lines)</span>`;

          const btns = document.createElement('div');
          btns.style.cssText = 'display:flex;gap:4px;';

          const pre = document.createElement('pre');
          pre.className = 'code-pre';
          pre.textContent = code;
          pre.style.display = 'none'; // Collapsed by default!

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
            if (f) backupCode = f.content;
            window.IDE.replaceActiveContent(code);
            applyBtn.textContent = 'Applied!';
            setTimeout(() => (applyBtn.textContent = 'Apply'), 1200);
          };

          const undoBtn = document.createElement('button');
          undoBtn.textContent = 'Undo';
          undoBtn.style.cssText = 'padding:3px 7px;font-size:11px;';
          undoBtn.onclick = () => {
            if (backupCode === null) return;
            window.IDE.replaceActiveContent(backupCode);
            undoBtn.textContent = 'Undone!';
            setTimeout(() => (undoBtn.textContent = 'Undo'), 1200);
          };

          btns.append(toggleBtn, applyBtn, undoBtn);
          bar.appendChild(btns);
          wrap.append(bar, pre);
          div.appendChild(wrap);
        }
      });
    }
    msgsEl.appendChild(div);
    msgsEl.scrollTop = msgsEl.scrollHeight;
    return div;
  }

    async function sendPrompt() {
    const text = promptEl.value.trim();
    if (!text) return;
    const isGroq = cfg.provider === 'groq';
    const rawCred = isGroq ? cfg.groqCred : cfg.orCred;
    const cred = rawCred.replace(/[^a-zA-Z0-9._-]/g, '');
    if (!cred) {
      appendMessage('assistant', `Please enter your ${isGroq ? 'Groq' : 'OpenRouter'} credential above first.`);
      return;
    }

    promptEl.value = '';
    appendMessage('user', text);

        // Keep only short prompt text in history so tokens never blow up
    messages.push({ role: 'user', content: text });

    // Send only the last 4 turns + a single snapshot of the current active file
    const outgoing = [
      { role: 'system', content: 'You are an expert web developer assistant inside an iPad code editor. Return complete, clean code inside fenced markdown code blocks when editing files.' },
      ...messages.slice(-4)
    ];

    if (cfg.includeFile && window.IDE) {
      const f = window.IDE.getActiveFile();
      if (f) {
        outgoing[outgoing.length - 1] = {
          role: 'user',
          content: text + '\n\nCurrent file (' + f.name + '):\n```\n' + f.content + '\n```'
        };
      }
    }

    const statusDiv = appendMessage('assistant', 'Thinking...');
    const s = String.fromCharCode(47);
    const d = String.fromCharCode(46);
    const p = 'https' + String.fromCharCode(58) + s + s;
    const url = isGroq
      ? p + 'api' + d + 'groq' + d + 'com' + s + 'openai' + s + 'v1' + s + 'chat' + s + 'completions'
      : p + 'openrouter' + d + 'ai' + s + 'api' + s + 'v1' + s + 'chat' + s + 'completions';
    const model = isGroq ? 'openai/gpt-oss-120b' : (cfg.orModel || 'openrouter/free').trim();
    const t0 = performance.now();

    try {
      const res = await fetch(url, {
        method: 'POST',
        mode: 'cors',
        credentials: 'omit',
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

      const reply = data.choices?.[0]?.message?.content || '(No response)';
      const outTokens = data.usage?.completion_tokens || Math.ceil(reply.length / 4);
      const tps = (outTokens / Math.max(elapsedSec, 0.05)).toFixed(1);

      messages.push({ role: 'assistant', content: reply });
      const msgDiv = appendMessage('assistant', reply);

      const meta = document.createElement('div');
      meta.style.cssText = 'margin-top:6px;font-size:11px;color:var(--muted);text-align:right;';
      meta.textContent = `${outTokens} tokens • ${elapsedSec.toFixed(2)}s • ${tps} tok/s`;
      msgDiv.appendChild(meta);
    } catch (err) {
      statusDiv.textContent = `Error (${url.split('/')[2]}, key len ${cred.length}): ${err.message}`;
    }
  }

  document.getElementById('ai-send').onclick = sendPrompt;
  promptEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendPrompt();
    }
  });
})();
