(function () {
  const GH_KEY = 'ipad_ai_ide_gh_v1';
  const SHA_KEY = 'ipad_ai_ide_gh_shas_v1';
  const cfg = Object.assign(
    { token: '', owner: 'wimatgh', repo: 'ipad-ai-ide', branch: 'main' },
    JSON.parse(localStorage.getItem(GH_KEY) || '{}')
  );
  const saveCfg = () => localStorage.setItem(GH_KEY, JSON.stringify(cfg));

  // Remembers the git blob SHA of every file as last pulled/pushed, per owner/repo@branch.
  // That is how "Push Changed" knows which files you actually edited.
  const repoKey = () => (cfg.owner + '/' + cfg.repo + '@' + cfg.branch).toLowerCase();
  const loadShas = () => {
    try { return (JSON.parse(localStorage.getItem(SHA_KEY) || '{}'))[repoKey()] || {}; }
    catch (_) { return {}; }
  };
  const saveShas = (map) => {
    let all = {};
    try { all = JSON.parse(localStorage.getItem(SHA_KEY) || '{}'); } catch (_) {}
    all[repoKey()] = map;
    try { localStorage.setItem(SHA_KEY, JSON.stringify(all)); } catch (_) {}
  };
  let shas = loadShas();

  // Helper to build GitHub API endpoint safely without chat URL-stripping
  const apiBase = () => {
    const host = ['api', 'github', 'com'].join('.');
    return 'https:' + '//' + host + '/repos/' + cfg.owner.trim() + '/' + cfg.repo.trim();
  };
  const encPath = (p) => p.split('/').map(encodeURIComponent).join('/');
  const contentsUrl = (path) => apiBase() + '/contents/' + encPath(path);

  const cleanToken = () => cfg.token.replace(/[^\x21-\x7E]/g, '').trim();
  const authHeaders = (extra) => Object.assign({
    'Authorization': 'Bearer ' + cleanToken(),
    'Accept': 'application/vnd.github+json'
  }, extra || {});

  // UTF-8 safe Base64 encode/decode (no deprecated escape/unescape)
  const toB64 = (str) => {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  };
  const fromB64 = (b64) => {
    const bin = atob(b64.replace(/\s+/g, ''));
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  };

  // Git blob SHA-1 of a text file (same hash GitHub reports), used to detect local edits
  async function gitBlobSha(text) {
    if (!(window.crypto && crypto.subtle)) return null;
    const body = new TextEncoder().encode(text);
    const head = new TextEncoder().encode('blob ' + body.length + '\0');
    const all = new Uint8Array(head.length + body.length);
    all.set(head, 0);
    all.set(body, head.length);
    const digest = await crypto.subtle.digest('SHA-1', all);
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // Only text files are pulled into the IDE (it is a text editor)
  const TEXT_EXT = /\.(html?|css|scss|js|mjs|cjs|jsx|ts|tsx|json|md|markdown|txt|svg|xml|py|yml|yaml|toml|csv|sh|gitignore)$/i;
  const TEXT_NAMES = /(^|\/)(\.gitignore|\.gitattributes|\.nojekyll|CNAME|LICENSE|Makefile)$/;
  const MAX_BYTES = 1000000;
  const isTextPath = (p) => TEXT_EXT.test(p) || TEXT_NAMES.test(p);

  // Add "Git" button to header right after "AI"
  const header = document.querySelector('header');
  const gitBtn = document.createElement('button');
  gitBtn.id = 'btn-git';
  gitBtn.textContent = 'Git';
  header.appendChild(gitBtn);

  const inputStyle = 'height:30px;resize:none;background:#09090b;color:#f4f4f5;border:1px solid #27272a;border-radius:6px;padding:5px 8px;';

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
        <textarea id="gh-owner" rows="1" placeholder="Owner" spellcheck="false" autocapitalize="off" autocorrect="off" style="flex:1;${inputStyle}"></textarea>
        <textarea id="gh-repo" rows="1" placeholder="Repo" spellcheck="false" autocapitalize="off" autocorrect="off" style="flex:1;${inputStyle}"></textarea>
      </div>
      <textarea id="gh-branch" rows="1" placeholder="Branch (e.g. main)" spellcheck="false" autocapitalize="off" autocorrect="off" style="width:100%;${inputStyle}"></textarea>
      <textarea id="gh-tok" rows="1" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" placeholder="GitHub Token (github_pat_...)" style="width:100%;overflow:hidden;white-space:nowrap;-webkit-text-security:disc;${inputStyle}"></textarea>
      <button id="gh-pull" style="width:100%;">Pull Whole Repo (keeps folders)</button>
      <div style="display:flex;gap:6px;">
        <button id="gh-push" class="primary" style="flex:1;">Push Active File</button>
        <button id="gh-push-changed" class="primary" style="flex:1;">Push Changed Files</button>
      </div>
      <div id="gh-status" style="font-size:12px;color:#a1a1aa;min-height:18px;white-space:pre-wrap;"></div>
    </div>
  `;
  document.body.appendChild(modal);

  const ownerEl = document.getElementById('gh-owner');
  const repoEl = document.getElementById('gh-repo');
  const branchEl = document.getElementById('gh-branch');
  const tokEl = document.getElementById('gh-tok');
  const statusEl = document.getElementById('gh-status');
  const setStatus = (t) => { statusEl.textContent = t; };

  ownerEl.value = cfg.owner;
  repoEl.value = cfg.repo;
  branchEl.value = cfg.branch;
  tokEl.value = cfg.token;

  const onTarget = () => { shas = loadShas(); };
  ownerEl.oninput = () => { cfg.owner = ownerEl.value.trim(); saveCfg(); onTarget(); };
  repoEl.oninput = () => { cfg.repo = repoEl.value.trim(); saveCfg(); onTarget(); };
  branchEl.oninput = () => { cfg.branch = branchEl.value.trim() || 'main'; saveCfg(); onTarget(); };
  tokEl.oninput = () => { cfg.token = tokEl.value.trim(); saveCfg(); };

  gitBtn.onclick = () => { modal.style.display = 'flex'; };
  document.getElementById('gh-close').onclick = () => { modal.style.display = 'none'; };

  async function ghJson(url, init) {
    const res = await fetch(url, init);
    let out = null;
    try { out = await res.json(); } catch (_) {}
    if (!res.ok) throw new Error((out && out.message) || ('HTTP ' + res.status));
    return out;
  }

  // Run async work over a list with limited concurrency
  async function pool(items, limit, worker) {
    let i = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) { const idx = i++; await worker(items[idx], idx); }
    });
    await Promise.all(runners);
  }

  // ---- PULL: every text file in the branch, with its folder path --------------------------
  document.getElementById('gh-pull').onclick = async () => {
    if (!cleanToken()) { setStatus('Enter your GitHub token first.'); return; }
    try {
      setStatus('Reading file list from ' + cfg.branch + '...');
      const tree = await ghJson(
        apiBase() + '/git/trees/' + encodeURIComponent(cfg.branch) + '?recursive=1&t=' + Date.now(),
        { headers: authHeaders() }
      );
      const blobs = (tree.tree || []).filter(n => n.type === 'blob');
      const wanted = blobs.filter(n => isTextPath(n.path) && (n.size || 0) <= MAX_BYTES);
      const skipped = blobs.length - wanted.length;
      if (!wanted.length) { setStatus('No text files found on branch "' + cfg.branch + '".'); return; }

      const fetched = [];
      let done = 0;
      await pool(wanted, 4, async (node) => {
        const blob = await ghJson(apiBase() + '/git/blobs/' + node.sha, { headers: authHeaders() });
        fetched.push({ path: node.path, sha: node.sha, content: fromB64(blob.content) });
        setStatus('Downloading ' + (++done) + '/' + wanted.length + '...');
      });

      // Warn before replacing local edits
      const clobber = fetched.filter(f => {
        const local = window.IDE.readExact(f.path);
        return local !== null && local !== f.content;
      });
      if (clobber.length) {
        const sample = clobber.slice(0, 8).map(f => '• ' + f.path).join('\n') + (clobber.length > 8 ? '\n• …' : '');
        if (!confirm(`Pulling will overwrite ${clobber.length} local file(s) that differ:\n\n${sample}\n\n(You can recover them with History.) Continue?`)) {
          setStatus('Pull cancelled.');
          return;
        }
      }

      fetched.sort((a, b) => a.path.localeCompare(b.path));
      const openPath = fetched.some(f => f.path === 'index.html') ? 'index.html' : fetched[0].path;
      const r = window.IDE.importFiles(fetched.map(f => ({ path: f.path, content: f.content })), { open: openPath });

      const map = {};
      fetched.forEach(f => { map[f.path] = f.sha; });
      shas = map;
      saveShas(map);

      setStatus(`Pulled ${fetched.length} files from "${cfg.branch}": ${r.added} new, ${r.updated} updated, ${r.unchanged} unchanged` +
        (skipped ? `. Skipped ${skipped} non-text/large file(s).` : '.') +
        (tree.truncated ? '\nGitHub truncated the file list (repo is very large).' : ''));
    } catch (err) {
      setStatus('Pull error: ' + err.message);
    }
  };

  // Lightweight syntax guard (uses window.IDE.checkSyntax if exposed, otherwise built-in check)
  function validateBeforePush(name, content) {
    if (window.IDE && typeof window.IDE.checkSyntax === 'function') {
      return window.IDE.checkSyntax(name, content);
    }
    if (/\.json$/i.test(name)) {
      try { JSON.parse(content); return { ok: true }; }
      catch (e) { return { ok: false, error: 'Invalid JSON: ' + e.message }; }
    }
    if (/\.m?js$/i.test(name)) {
      try { new Function(content); return { ok: true }; }
      catch (e) {
        // ES modules legitimately fail `new Function`; only flag non-module syntax errors
        if (/\b(import|export)\b/.test(content)) return { ok: true };
        return { ok: false, error: 'JS SyntaxError: ' + e.message };
      }
    }
    if (/\.html?$/i.test(name)) {
      const scripts = [...content.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
      for (let i = 0; i < scripts.length; i++) {
        if (!scripts[i][2].trim()) continue;
        if (/type\s*=\s*["']?(module|importmap|application\/json|text\/template)/i.test(scripts[i][1])) continue;
        try { new Function(scripts[i][2]); }
        catch (e) { return { ok: false, error: `Inline <script> #${i + 1}: ${e.message}` }; }
      }
    }
    return { ok: true };
  }
  const isOkResult = (r) => r === true || (r && r.ok !== false);
  const errOf = (r) => (r && (r.error || r.message)) || String(r);

  // Create/update one file at its full repo path; returns the new blob sha
  async function putFile(path, content) {
    // Fetch latest SHA first so GitHub never rejects with 409 Conflict
    let sha = null;
    const check = await fetch(contentsUrl(path) + '?ref=' + encodeURIComponent(cfg.branch) + '&t=' + Date.now(), { headers: authHeaders() });
    if (check.ok) { const meta = await check.json(); sha = meta.sha; }
    else if (check.status !== 404) {
      let m = ''; try { m = (await check.json()).message; } catch (_) {}
      throw new Error(m || ('HTTP ' + check.status));
    }
    const body = { message: `Update ${path} via iPad AI IDE`, content: toB64(content), branch: cfg.branch };
    if (sha) body.sha = sha;
    const out = await ghJson(contentsUrl(path), {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body)
    });
    return out.content.sha;
  }

  // ---- PUSH ACTIVE FILE (to its real folder path) ------------------------------------------
  document.getElementById('gh-push').onclick = async () => {
    const active = window.IDE.getActiveFile();
    if (!cleanToken() || !active) { setStatus('Missing token or active file.'); return; }
    const path = active.path || active.name;

    const checkRes = validateBeforePush(path, active.content);
    const isOk = isOkResult(checkRes);
    if (!isOk) {
      const errMsg = errOf(checkRes);
      setStatus('Blocked: ' + errMsg);
      if (!confirm(`⚠️ Syntax issue in ${path}:\n${errMsg}\n\nPush anyway?`)) return;
    }

    const lines = active.content.split('\n').length;
    const bytes = new Blob([active.content]).size;
    const summary = [
      `Target: ${cfg.owner}/${cfg.repo} (${cfg.branch})`,
      `File: ${path}`,
      `Size: ${lines} lines (${bytes} bytes)`,
      `Syntax: ${isOk ? 'OK ✓' : 'WARNING ⚠️'}`
    ].join('\n');
    if (!confirm(`Push active file to GitHub?\n\n${summary}`)) return;

    setStatus(`Pushing ${path}...`);
    try {
      shas[path] = await putFile(path, active.content);
      saveShas(shas);
      setStatus(`Pushed ${path}! GitHub Pages deploys in ~30s.`);
    } catch (err) {
      setStatus('Push error: ' + err.message);
    }
  };

  // ---- PUSH CHANGED FILES (new or edited since last pull/push) ------------------------------
  document.getElementById('gh-push-changed').onclick = async () => {
    if (!cleanToken()) { setStatus('Enter your GitHub token first.'); return; }
    try {
      setStatus('Comparing local files with last sync...');
      const all = window.IDE.exportFiles().filter(f => isTextPath(f.path));
      const changed = [];
      for (const f of all) {
        const sha = await gitBlobSha(f.content);
        if (sha === null || sha !== shas[f.path]) changed.push(f);
      }
      if (!changed.length) { setStatus('Nothing changed since the last pull/push.'); return; }

      const bad = changed.map(f => ({ f, r: validateBeforePush(f.path, f.content) })).filter(x => !isOkResult(x.r));
      const list = changed.slice(0, 12).map(f => '• ' + f.path).join('\n') + (changed.length > 12 ? '\n• …' : '');
      let msg = `Push ${changed.length} changed file(s) to ${cfg.owner}/${cfg.repo} (${cfg.branch})?\n\n${list}`;
      if (bad.length) {
        msg += `\n\n⚠️ Syntax warnings:\n` + bad.slice(0, 5).map(x => `• ${x.f.path}: ${errOf(x.r)}`).join('\n');
      }
      if (!confirm(msg)) { setStatus('Push cancelled.'); return; }

      let ok = 0;
      const failures = [];
      for (const f of changed) {
        setStatus(`Pushing ${ok + failures.length + 1}/${changed.length}: ${f.path}`);
        try {
          shas[f.path] = await putFile(f.path, f.content);
          saveShas(shas);
          ok++;
        } catch (err) {
          failures.push(f.path + ' (' + err.message + ')');
        }
      }
      setStatus(`Pushed ${ok}/${changed.length} files.` +
        (failures.length ? '\nFailed:\n' + failures.join('\n') : ' GitHub Pages deploys in ~30s.') +
        '\nNote: files deleted locally are not deleted on GitHub.');
    } catch (err) {
      setStatus('Push error: ' + err.message);
    }
  };
})();
