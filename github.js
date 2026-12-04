(function () {
  const GH_KEY = 'ipad_ai_ide_gh_v1';
  const cfg = Object.assign(
    { token: '', owner: 'wimatgh', repo: 'ipad-ai-ide', branch: 'main' },
    JSON.parse(localStorage.getItem(GH_KEY) || '{}')
  );
  const saveCfg = () => localStorage.setItem(GH_KEY, JSON.stringify(cfg));
  const shas = {}; // Stores file SHA hashes required by GitHub PUT API

  // Helper to build GitHub API endpoint safely without chat URL-stripping
  const ghEndpoint = (path) => {
    const host = ['api', 'github', 'com'].join('.');
    return 'https:' + '//' + host + '/repos/' + cfg.owner.trim() + '/' + cfg.repo.trim() + '/contents/' + path;
  };

  // UTF-8 safe Base64 encode/decode
  const toB64 = (str) => btoa(unescape(encodeURIComponent(str)));
  const fromB64 = (b64) => decodeURIComponent(escape(atob(b64.replace(/\s+/g, ''))));

  // Add "Git" button to header right after "AI"
  const header = document.querySelector('header');
  const gitBtn = document.createElement('button');
  gitBtn.id = 'btn-git';
  gitBtn.textContent = 'Git';
  header.appendChild(gitBtn);

  // Build compact Git modal
  const modal = document.createElement('div');
  modal.style.cssText = 'display:none;position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:999;align-items:center;justify-content:center;padding:16px;';
  modal.innerHTML = `
    <div style="width:100%;max-width:420px;background:#121215;border:1px solid #27272a;border-radius:10px;padding:14px;display:flex;flex-direction:column;gap:8px;color:#f4f4f5;font-size:13px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <strong style="color:#14b8a6;font-size:14px;">GitHub Sync</strong>
        <button id="gh-close">×</button>
      </div>
      <div style="display:flex;gap:6px;">
        <textarea id="gh-owner" rows="1" placeholder="Owner" style="flex:1;height:30px;resize:none;background:#09090b;color:#f4f4f5;border:1px solid #27272a;border-radius:6px;padding:5px 8px;"></textarea>
        <textarea id="gh-repo" rows="1" placeholder="Repo" style="flex:1;height:30px;resize:none;background:#09090b;color:#f4f4f5;border:1px solid #27272a;border-radius:6px;padding:5px 8px;"></textarea>
      </div>
      <textarea id="gh-tok" rows="1" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" placeholder="GitHub Token (github_pat_...)" style="width:100%;height:30px;resize:none;overflow:hidden;white-space:nowrap;background:#09090b;color:#f4f4f5;border:1px solid #27272a;border-radius:6px;padding:5px 8px;-webkit-text-security:disc;"></textarea>
      <div style="display:flex;gap:6px;margin-top:4px;">
        <button id="gh-pull" style="flex:1;">Pull Repo Files</button>
        <button id="gh-push" class="primary" style="flex:1;">Push Active Tab</button>
      </div>
      <div id="gh-status" style="font-size:12px;color:#a1a1aa;min-height:18px;"></div>
    </div>
  `;
  document.body.appendChild(modal);

  const ownerEl = document.getElementById('gh-owner');
  const repoEl = document.getElementById('gh-repo');
  const tokEl = document.getElementById('gh-tok');
  const statusEl = document.getElementById('gh-status');

  ownerEl.value = cfg.owner;
  repoEl.value = cfg.repo;
  tokEl.value = cfg.token;

  ownerEl.oninput = () => { cfg.owner = ownerEl.value.trim(); saveCfg(); };
  repoEl.oninput = () => { cfg.repo = repoEl.value.trim(); saveCfg(); };
  tokEl.oninput = () => { cfg.token = tokEl.value.trim(); saveCfg(); };

  gitBtn.onclick = () => { modal.style.display = 'flex'; };
  document.getElementById('gh-close').onclick = () => { modal.style.display = 'none'; };

  // Pull core IDE files into tabs
  document.getElementById('gh-pull').onclick = async () => {
    const cleanTok = cfg.token.replace(/[^\x21-\x7E]/g, '').trim();
    if (!cleanTok) { statusEl.textContent = 'Enter your GitHub token first.'; return; }

    const filesToPull = ['index.html', 'editor.js', 'ai.js', 'sw.js', 'github.js'];
    statusEl.textContent = 'Pulling files from GitHub...';

    for (const name of filesToPull) {
      try {
        const res = await fetch(ghEndpoint(name) + '?ref=' + cfg.branch + '&t=' + Date.now(), {
          headers: { 'Authorization': 'Bearer ' + cleanTok, 'Accept': 'application/vnd.github+json' }
        });
        if (!res.ok) continue;
        const data = await res.json();
        shas[name] = data.sha;
        window.IDE.openOrUpdateFile(name, fromB64(data.content));
      } catch (_) {}
    }
    statusEl.textContent = 'Pulled repo files into tabs!';
  };

  // Lightweight syntax guard (uses window.IDE.checkSyntax if exposed, otherwise built-in check)
  function validateBeforePush(name, content) {
    if (window.IDE && typeof window.IDE.checkSyntax === 'function') {
      return window.IDE.checkSyntax(name, content);
    }
    if (name.endsWith('.json')) {
      try { JSON.parse(content); return { ok: true }; }
      catch (e) { return { ok: false, error: 'Invalid JSON: ' + e.message }; }
    }
    if (name.endsWith('.js')) {
      try { new Function(content); return { ok: true }; }
      catch (e) { return { ok: false, error: 'JS SyntaxError: ' + e.message }; }
    }
    if (name.endsWith('.html')) {
      const scripts = [...content.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
      for (let i = 0; i < scripts.length; i++) {
        if (!scripts[i][1].trim()) continue;
        try { new Function(scripts[i][1]); }
        catch (e) { return { ok: false, error: `Inline <script> #${i + 1}: ${e.message}` }; }
      }
    }
    return { ok: true };
  }

  // Push currently active tab to GitHub (with syntax guard + pre-push summary)
  document.getElementById('gh-push').onclick = async () => {
    const cleanTok = cfg.token.replace(/[^\x21-\x7E]/g, '').trim();
    const active = window.IDE.getActiveFile();
    if (!cleanTok || !active) { statusEl.textContent = 'Missing token or active file.'; return; }

    // 1. Pre-push syntax check
    const checkRes = validateBeforePush(active.name, active.content);
    const isOk = checkRes === true || (checkRes && checkRes.ok !== false);
    if (!isOk) {
      const errMsg = (checkRes && (checkRes.error || checkRes.message)) || String(checkRes);
      statusEl.textContent = 'Blocked: ' + errMsg;
      const force = confirm(`⚠️ Syntax issue in ${active.name}:\n${errMsg}\n\nPush anyway?`);
      if (!force) return;
    }

    // 2. Pre-push file summary confirmation
    const lines = active.content.split('\n').length;
    const bytes = new Blob([active.content]).size;
    const summary = [
      `Target: ${cfg.owner}/${cfg.repo} (${cfg.branch})`,
      `File: ${active.name}`,
      `Size: ${lines} lines (${bytes} bytes)`,
      `Syntax: ${isOk ? 'OK ✓' : 'WARNING ⚠️'}`
    ].join('\n');
    if (!confirm(`Push active tab to GitHub?\n\n${summary}`)) return;

    statusEl.textContent = `Pushing ${active.name}...`;
    try {
      // Fetch latest SHA first so GitHub never rejects with 409 Conflict
      const check = await fetch(ghEndpoint(active.name) + '?ref=' + cfg.branch + '&t=' + Date.now(), {
        headers: { 'Authorization': 'Bearer ' + cleanTok, 'Accept': 'application/vnd.github+json' }
      });
      if (check.ok) {
        const meta = await check.json();
        shas[active.name] = meta.sha;
      }

      const body = {
        message: `Update ${active.name} via iPad AI IDE`,
        content: toB64(active.content),
        branch: cfg.branch
      };
      if (shas[active.name]) body.sha = shas[active.name];

      const res = await fetch(ghEndpoint(active.name), {
        method: 'PUT',
        headers: {
          'Authorization': 'Bearer ' + cleanTok,
          'Accept': 'application/vnd.github+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.message || ('HTTP ' + res.status));
      shas[active.name] = out.content.sha;
      statusEl.textContent = `Pushed ${active.name}! GitHub Pages deploys in ~30s.`;
    } catch (err) {
      statusEl.textContent = 'Push error: ' + err.message;
    }
  };
})();
