(() => {
  const version = globalThis.__agyFileManagerVersion || '0.1.0';
  if (globalThis.__agyFileManager?.version === version && globalThis.__agyFileManager.active) return;
  globalThis.__agyFileManager?.dispose?.();

  let disposed = false;
  let seq = 0;
  const pending = new Map();

  globalThis.__agyFileManagerResolve = (id, ok, value) => {
    const entry = pending.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    pending.delete(id);
    if (ok) entry.resolve(value);
    else entry.reject(new Error(value?.message || '操作失败'));
  };

  function rpc(method, params = {}) {
    if (typeof globalThis.__agyFileManagerHost !== 'function') {
      return Promise.reject(new Error('File Manager 后端桥接未就绪'));
    }
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${method} 请求超时`));
      }, 10000);
      pending.set(id, { resolve, reject, timer });
      try {
        globalThis.__agyFileManagerHost(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        pending.delete(id);
        reject(err);
      }
    });
  }

  function getFiber(el) {
    if (!el || typeof el !== 'object') return null;
    const key = Object.keys(el).find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
    return key ? el[key] : null;
  }

  function getProviders(el) {
    const out = [];
    for (let node = getFiber(el); node; node = node.return) {
      if (node.tag === 10 && node.memoizedProps?.value !== undefined) {
        out.push(node.memoizedProps.value);
      }
    }
    return out;
  }

  function pageSource() {
    return document.querySelector('[aria-label="Message input"],[data-agy-original-aria-label="Message input"]')
      || document.querySelector('a[href="/customizations"]')
      || document.querySelector('#root')?.firstElementChild
      || document.body?.firstElementChild;
  }

  function extractProjectFolderUri(project) {
    const resources = project?.projectResources?.resources;
    if (!Array.isArray(resources) || !resources.length) return '';
    for (const res of resources) {
      const uri = res?.type?.case === 'folderUri'
        ? res.type.value
        : res?.type?.case === 'gitFolder'
          ? res.type.value?.folderUri
          : (res?.folderUri || res?.uri || '');
      if (typeof uri === 'string' && uri.trim()) return uri.trim();
    }
    return '';
  }

  function listNativeProjects() {
    try {
      const vals = getProviders(pageSource());
      const pms = vals.find(v => v?.core?.projectManagementService)?.core?.projectManagementService;
      const rawList = pms?.projectsStateProvider?.getState?.() || [];
      const projects = [];
      for (const entry of rawList) {
        const proj = entry?.project;
        if (!proj || proj.archived) continue;
        if (proj.backendType === 2 || proj.backendType === 3 || entry?.isCloud) continue;
        const uri = extractProjectFolderUri(proj);
        if (!uri) continue;
        projects.push({
          id: proj.id || '',
          name: proj.name || uri.split('/').filter(Boolean).pop() || uri,
          uri
        });
      }
      return projects;
    } catch {
      return [];
    }
  }

  function currentConversationWorkspace() {
    try {
      const vals = getProviders(pageSource());
      const st = vals.map(v => v?.store).find(s => typeof s?.getState === 'function')?.getState?.();
      const pathname = location.pathname || '';
      const m = pathname.match(/^\/c\/([a-zA-Z0-9_-]+)/);
      const cid = m ? m[1] : '';
      const summaries = st?.conversations?.summaries || st?.cascade?.summaries || {};
      const summary = cid ? summaries[cid] : null;
      const meta = summary?.metadata || {};
      const ws = Array.isArray(meta.workspaces) ? meta.workspaces[0] : null;
      const uri = ws?.workspaceFolderAbsoluteUri || meta.workspaceFolderAbsoluteUri || summary?.workspaceFolderAbsoluteUri || '';
      if (uri) return uri;
      const projParam = new URLSearchParams(location.search).get('project');
      if (projParam) {
        const match = listNativeProjects().find(p => p.id === projParam);
        if (match?.uri) return match.uri;
      }
      return '';
    } catch {
      return '';
    }
  }

  function findComposer() {
    const boxEl =
      document.querySelector('[data-testid="conversation-view"] [data-testid="agent-input-box"]') ||
      document.querySelector('[data-testid="agent-input-box"]') ||
      document.querySelector('[aria-label="Message input"],[data-agy-original-aria-label="Message input"]');
    if (!boxEl) return null;
    for (let node = getFiber(boxEl); node; node = node.return) {
      const val = node.memoizedProps?.value;
      if (!val || typeof val !== 'object') continue;
      const box = val.inputBoxRef?.current;
      const editor = box?.lexicalRef?.current || (typeof val.getLexicalEditor === 'function' ? val.getLexicalEditor() : null);
      if (box || editor) return { box, editor, boxEl };
    }
    return null;
  }

  function resolveMentionHelpers() {
    const entries = Object.entries(Object.getOwnPropertyDescriptors(globalThis))
      .filter(([, d]) => 'value' in d && typeof d.value === 'function')
      .map(([, d]) => d.value);
    let fileMention = null;
    let createScopeNode = null;
    let insertNodes = null;
    for (const fn of entries) {
      let src = '';
      try { src = Function.prototype.toString.call(fn); } catch { continue; }
      if (!fileMention && src.includes('ContextScopeItemSchema') && src.includes('absoluteUri:') && !src.includes('switch(') && src.length < 220) {
        fileMention = fn;
      }
      if (!createScopeNode && src.includes('ContextScopeItemSchema') && /scopeItem:\{case:[A-Za-z_$]/.test(src) && src.includes('absoluteUri:') && !src.includes('switch(') && src.length < 200) {
        createScopeNode = fn;
      }
      if (!insertNodes && src.includes('.isCollapsed()') && src.includes('.insertNodes(') && src.includes('discrete:!0') && src.length < 300) {
        insertNodes = fn;
      }
    }
    return { fileMention, createScopeNode, insertNodes };
  }

  function insertPlainText(editor, boxEl, text) {
    const editable = boxEl?.querySelector?.('[contenteditable="true"]') || editor?.getRootElement?.();
    if (editable) editable.focus();
    if (typeof document.execCommand === 'function') {
      if (document.execCommand('insertText', false, text)) return true;
    }
    return false;
  }

  async function insertPayloadIntoComposer(payload) {
    const target = findComposer();
    if (!target) throw new Error('当前页面未找到可用的会话输入框');
    const { box, editor, boxEl } = target;

    if (payload.mode === 'media' && payload.base64 && typeof box?.attachFiles === 'function' && typeof File === 'function') {
      const raw = atob(payload.base64);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const file = new File([bytes], payload.name || 'attachment', { type: payload.mimeType || 'application/octet-stream' });
      await box.attachFiles([file]);
      editor?.focus?.();
      box.getInputCardElement?.()?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      return { ok: true, mode: 'media', name: payload.name || file.name };
    }

    if (payload.mode === 'snippet' && payload.text) {
      const text = payload.text.endsWith('\n') ? payload.text : payload.text + '\n';
      if (insertPlainText(editor, boxEl, text)) {
        box?.getInputCardElement?.()?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        return { ok: true, mode: 'snippet', name: payload.name || '' };
      }
      throw new Error('无法向当前输入框写入代码片段');
    }

    const uri = String(payload.uri || '').trim();
    const isDir = Boolean(payload.isDirectory || payload.kind === 'directory');
    if (editor && uri) {
      const { fileMention, createScopeNode, insertNodes } = resolveMentionHelpers();
      let inserted = false;
      if (isDir && insertNodes && createScopeNode) {
        insertNodes(editor, createScopeNode('directory', uri));
        inserted = true;
      } else if (!isDir && fileMention) {
        fileMention(editor, uri);
        inserted = true;
      } else if (insertNodes && createScopeNode) {
        insertNodes(editor, createScopeNode(isDir ? 'directory' : 'file', uri));
        inserted = true;
      }
      if (inserted) {
        if (payload.startLine) {
          const suffix = payload.endLine && payload.endLine !== payload.startLine
            ? `#L${payload.startLine}-L${payload.endLine} `
            : `#L${payload.startLine} `;
          insertPlainText(editor, boxEl, suffix);
        }
        editor.focus?.();
        box?.getInputCardElement?.()?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        return { ok: true, mode: 'mention', name: payload.name || '' };
      }
    }

    const fallback = payload.relPath
      ? (payload.startLine
          ? `@${payload.relPath}#L${payload.startLine}${payload.endLine && payload.endLine !== payload.startLine ? `-L${payload.endLine}` : ''} `
          : `@${payload.relPath} `)
      : '';
    if (fallback && insertPlainText(editor, boxEl, fallback)) {
      return { ok: true, mode: 'text-fallback', name: payload.name || '' };
    }
    throw new Error('当前输入框暂不支持直接插入');
  }

  // Inject scoped stylesheet
  const styleId = 'agy-file-manager-styles';
  document.getElementById(styleId)?.remove();
  const style = document.createElement('style');
  style.id = styleId;
  style.textContent = `
    [data-agy-file-manager-root="titlebar-btn"]{
      display:inline-flex;align-items:center;justify-content:center;gap:4px;
      height:28px;padding:0 8px;border-radius:6px;border:1px solid transparent;
      background:transparent;color:var(--muted-foreground,#71717a);cursor:pointer;
      font:inherit;font-size:12px;line-height:1;transition:background 120ms ease,color 120ms ease,border-color 120ms ease;
      -webkit-app-region:no-drag;app-region:no-drag;flex:none;
    }
    [data-agy-file-manager-root="titlebar-btn"]:hover{
      background:var(--secondary,rgba(120,120,140,.14));color:var(--foreground);
    }
    [data-agy-file-manager-root="titlebar-btn"][data-active="true"]{
      background:color-mix(in srgb,var(--primary,#2563eb) 14%,transparent);
      border-color:color-mix(in srgb,var(--primary,#2563eb) 32%,transparent);
      color:var(--primary,#2563eb);
    }
    [data-agy-file-manager-root="drawer"]{
      position:relative;display:flex;flex-direction:column;height:100%;min-width:260px;max-width:calc(100vw - 280px);
      background:var(--background);color:var(--foreground);border-left:1px solid var(--border);
      box-sizing:border-box;z-index:26;overflow:hidden;font-size:13px;line-height:1.45;
    }
    [data-agy-file-manager-root="drawer"][data-mode="overlay"]{
      position:fixed;top:38px;right:0;bottom:0;height:auto;box-shadow:-6px 0 24px rgba(0,0,0,.18);
    }
    .agy-fm-resizer{
      position:absolute;left:-3px;top:0;bottom:0;width:6px;cursor:col-resize;z-index:30;
    }
    .agy-fm-resizer:hover,.agy-fm-resizer[data-dragging="true"]{
      background:color-mix(in srgb,var(--primary,#2563eb) 40%,transparent);
    }
    .agy-fm-head{
      display:flex;align-items:center;justify-content:space-between;gap:8px;
      padding:8px 10px;border-bottom:1px solid var(--border);background:var(--card,var(--background));flex:none;
    }
    .agy-fm-title{font-weight:600;font-size:13px;display:flex;align-items:center;gap:6px;min-width:0}
    .agy-fm-toolbar{
      display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-bottom:1px solid var(--border);flex:none;
    }
    .agy-fm-row{display:flex;align-items:center;gap:6px;min-width:0}
    .agy-fm-select,.agy-fm-input{
      min-width:0;flex:1;height:28px;padding:0 8px;border-radius:6px;border:1px solid var(--border);
      background:var(--card,var(--background));color:var(--foreground);font:inherit;font-size:12px;outline:none;
    }
    .agy-fm-select:focus,.agy-fm-input:focus{border-color:var(--primary,#2563eb)}
    .agy-fm-btn{
      height:28px;padding:0 8px;border-radius:6px;border:1px solid var(--border);
      background:var(--secondary,rgba(120,120,140,.12));color:var(--foreground);font:inherit;font-size:12px;
      cursor:pointer;white-space:nowrap;flex:none;display:inline-flex;align-items:center;gap:4px;
    }
    .agy-fm-btn:hover{filter:brightness(1.06)}
    .agy-fm-btn.primary{background:var(--primary,#2563eb);color:var(--primary-foreground,#fff);border-color:transparent}
    .agy-fm-btn.active{border-color:var(--primary,#2563eb);color:var(--primary,#2563eb)}
    .agy-fm-btn.sm{height:22px;padding:0 6px;font-size:11px;border-radius:5px}
    .agy-fm-split{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden}
    .agy-fm-tree{flex:1 1 52%;min-height:120px;overflow:auto;padding:4px 6px}
    .agy-fm-preview{flex:1 1 48%;min-height:140px;border-top:1px solid var(--border);display:flex;flex-direction:column;overflow:hidden}
    .agy-fm-preview.hidden{display:none}
    .agy-fm-node{
      display:flex;align-items:center;gap:5px;height:26px;padding-right:6px;border-radius:6px;
      cursor:pointer;user-select:none;min-width:0;
    }
    .agy-fm-node:hover{background:var(--secondary,rgba(120,120,140,.12))}
    .agy-fm-node.selected{background:color-mix(in srgb,var(--primary,#2563eb) 16%,transparent)}
    .agy-fm-caret{width:14px;text-align:center;color:var(--muted-foreground);font-size:10px;flex:none}
    .agy-fm-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px}
    .agy-fm-meta{color:var(--muted-foreground);font-size:11px;flex:none}
    .agy-fm-actions{display:none;align-items:center;gap:4px;flex:none}
    .agy-fm-node:hover .agy-fm-actions,.agy-fm-node.selected .agy-fm-actions{display:inline-flex}
    .agy-fm-phead{
      display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;
      border-bottom:1px solid var(--border);background:var(--card,var(--background));flex:none;min-width:0;
    }
    .agy-fm-ptitle{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--font-mono,monospace);font-size:11.5px;font-weight:600}
    .agy-fm-pbar{display:flex;align-items:center;gap:6px;padding:6px 10px;border-bottom:1px solid var(--border);flex-wrap:wrap;flex:none}
    .agy-fm-pbody{flex:1;min-height:0;overflow:auto}
    .agy-fm-code{width:100%;border-collapse:collapse;font-family:var(--font-mono,monospace);font-size:12px;line-height:1.5}
    .agy-fm-line td{padding:0 8px;vertical-align:top}
    .agy-fm-ln{width:1%;min-width:38px;text-align:right;color:var(--muted-foreground);user-select:none;cursor:pointer;border-right:1px solid var(--border);opacity:.78}
    .agy-fm-ln:hover{color:var(--foreground);opacity:1}
    .agy-fm-src{white-space:pre;tab-size:2}
    .agy-fm-line.hl{background:color-mix(in srgb,var(--primary,#2563eb) 16%,transparent)}
    .agy-fm-line.hl .agy-fm-ln{color:var(--primary,#2563eb);font-weight:600;opacity:1}
    .agy-fm-md{padding:12px 14px;font-size:13px;line-height:1.6;overflow-wrap:anywhere}
    .agy-fm-md pre{background:var(--card,var(--secondary));border:1px solid var(--border);border-radius:6px;padding:10px;overflow:auto;font-family:var(--font-mono,monospace);font-size:12px}
    .agy-fm-md code{font-family:var(--font-mono,monospace);background:var(--secondary);padding:1px 4px;border-radius:4px;font-size:12px}
    .agy-fm-md pre code{background:transparent;padding:0}
    .agy-fm-empty{padding:18px 12px;color:var(--muted-foreground);text-align:center;font-size:12px}
    .agy-fm-toast{
      position:absolute;left:10px;right:10px;bottom:10px;padding:8px 10px;border-radius:8px;
      background:var(--card,var(--background));border:1px solid var(--border);box-shadow:0 8px 24px rgba(0,0,0,.22);
      font-size:12px;z-index:40;display:none;
    }
    .agy-fm-toast.show{display:block}
    .agy-fm-toast.err{border-color:#dc2626;color:#ef4444}
    [data-agy-file-manager-root="project-menu-item"]{
      display:flex;align-items:center;gap:8px;width:100%;padding:6px 10px;border:0;border-radius:6px;
      background:transparent;color:var(--foreground);font:inherit;font-size:13px;line-height:18px;
      text-align:left;cursor:pointer;white-space:nowrap;
    }
    [data-agy-file-manager-root="project-menu-item"]:hover{
      background:var(--secondary,rgba(120,120,140,.14));
    }
    [data-agy-file-manager-root="project-menu-sep"]{
      height:1px;margin:4px 6px;background:var(--border);
    }
  `;
  document.head.appendChild(style);

  const WIDTH_KEY = 'agy_fm_drawer_width';
  function readSavedWidth() {
    try {
      const n = Number(localStorage.getItem(WIDTH_KEY));
      if (Number.isFinite(n) && n >= 260 && n <= 680) return Math.round(n);
    } catch {}
    return 360;
  }

  const state = {
    open: false,
    width: readSavedWidth(),
    roots: [],
    activeRoot: '',
    showHidden: false,
    searchQuery: '',
    expanded: new Set(['']),
    dirCache: new Map(),
    searchResults: null,
    selectedRel: '',
    preview: null,
    mdRendered: false,
    lineStart: null,
    lineEnd: null
  };

  let drawerEl = null;
  let titlebarBtn = null;
  let lastClickedProject = null;
  let lastClickAt = 0;

  function folderTreeSvg(size = 16) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h5l2 2h9a1 1 0 0 1 1 1v3H4V4z"/><path d="M4 10h17v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8z"/><path d="M9 14h6"/></svg>`;
  }

  function escapeHtml(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function formatSize(bytes) {
    if (!Number.isFinite(bytes) || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function renderSimpleMarkdown(md) {
    const lines = String(md || '').split(/\r?\n/);
    let html = '';
    let inCode = false;
    let codeBuf = [];
    for (const line of lines) {
      if (/^```/.test(line)) {
        if (!inCode) {
          inCode = true;
          codeBuf = [];
        } else {
          html += `<pre><code>${escapeHtml(codeBuf.join('\n'))}</code></pre>`;
          inCode = false;
        }
        continue;
      }
      if (inCode) { codeBuf.push(line); continue; }
      const inline = s => escapeHtml(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      const h = line.match(/^(#{1,4})\s+(.*)$/);
      if (h) html += `<h${h[1].length} style="margin:10px 0 4px">${inline(h[2])}</h${h[1].length}>`;
      else if (/^[-*]\s+/.test(line)) html += `<div style="padding-left:14px">• ${inline(line.replace(/^[-*]\s+/, ''))}</div>`;
      else if (!line.trim()) html += '<div style="height:8px"></div>';
      else html += `<p style="margin:4px 0">${inline(line)}</p>`;
    }
    if (inCode) html += `<pre><code>${escapeHtml(codeBuf.join('\n'))}</code></pre>`;
    return html;
  }

  let toastTimer = null;
  function showToast(msg, isError = false) {
    const toastEl = drawerEl?.querySelector('.agy-fm-toast');
    if (!toastEl) return;
    clearTimeout(toastTimer);
    toastEl.textContent = msg;
    toastEl.className = 'agy-fm-toast show' + (isError ? ' err' : '');
    toastTimer = setTimeout(() => { toastEl.className = 'agy-fm-toast'; }, 2800);
  }

  async function loadDir(relPath) {
    if (!state.activeRoot) return [];
    const data = await rpc('fs.tree', { root: state.activeRoot, path: relPath || '', hidden: state.showHidden });
    state.dirCache.set(relPath || '', data.entries || []);
    return data.entries || [];
  }

  async function insertEntry(relPath, opts = {}) {
    if (!state.activeRoot) return;
    try {
      const payload = await rpc('fs.prepareAttach', {
        root: state.activeRoot,
        path: relPath,
        insertMode: opts.insertMode || 'auto',
        startLine: opts.startLine || null,
        endLine: opts.endLine || null
      });
      const res = await insertPayloadIntoComposer(payload);
      const label = res.mode === 'media' ? '媒体附件' : res.mode === 'snippet' ? '代码片段' : '引用';
      showToast(`已插入${label}：${res.name || relPath}`);
    } catch (err) {
      showToast(err.message || '插入失败', true);
    }
  }

  function refreshRootsList() {
    const projects = listNativeProjects();
    const curWs = currentConversationWorkspace();
    const roots = [];
    const seen = new Set();
    const pushRoot = (uri, label) => {
      const clean = String(uri || '').trim();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      roots.push({ uri: clean, label });
    };
    if (curWs) {
      const matched = projects.find(p => p.uri === curWs);
      pushRoot(curWs, matched ? `${matched.name} (当前会话)` : `${curWs.split('/').filter(Boolean).pop() || curWs} (当前会话)`);
    }
    for (const p of projects) {
      pushRoot(p.uri, p.name);
    }
    state.roots = roots;
    if (!state.activeRoot && roots.length) {
      state.activeRoot = roots[0].uri;
    }
    renderRootSelect();
  }

  function renderRootSelect() {
    const select = drawerEl?.querySelector('.agy-fm-select');
    if (!select) return;
    select.innerHTML = '';
    const hasActive = state.activeRoot && state.roots.some(r => r.uri === state.activeRoot);
    const items = hasActive || !state.activeRoot
      ? state.roots
      : [{ uri: state.activeRoot, label: decodeURIComponent(state.activeRoot.replace(/^file:\/\//i, '').split('/').filter(Boolean).pop() || state.activeRoot) }, ...state.roots];
    if (!items.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '（无工作区）';
      select.appendChild(opt);
      return;
    }
    for (const item of items) {
      const opt = document.createElement('option');
      opt.value = item.uri;
      const cleanPath = decodeURIComponent(item.uri.replace(/^file:\/\//i, ''));
      opt.textContent = `${item.label} — ${cleanPath}`;
      if (item.uri === state.activeRoot) opt.selected = true;
      select.appendChild(opt);
    }
  }

  async function setActiveRoot(uri) {
    state.activeRoot = uri || '';
    state.expanded = new Set(['']);
    state.dirCache.clear();
    state.selectedRel = '';
    state.preview = null;
    state.searchResults = null;
    const searchInput = drawerEl?.querySelector('[data-fm="search"]');
    if (searchInput) searchInput.value = '';
    const previewPane = drawerEl?.querySelector('.agy-fm-preview');
    if (previewPane) previewPane.classList.add('hidden');
    renderRootSelect();
    renderTree();
    if (!state.activeRoot) return;
    void rpc('panel.setRoot', { root: state.activeRoot }).catch(() => {});
    try {
      await loadDir('');
      renderTree();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  function renderPreview() {
    if (!drawerEl || !state.preview) return;
    const p = state.preview;
    const titleEl = drawerEl.querySelector('.agy-fm-ptitle');
    const metaEl = drawerEl.querySelector('[data-fm="pmeta"]');
    const mdBtn = drawerEl.querySelector('[data-fm="md-toggle"]');
    const snipBtn = drawerEl.querySelector('[data-fm="insert-snippet"]');
    const insBtn = drawerEl.querySelector('[data-fm="insert-file"]');
    const hintEl = drawerEl.querySelector('[data-fm="line-hint"]');
    const bodyEl = drawerEl.querySelector('.agy-fm-pbody');

    titleEl.textContent = p.relPath;
    metaEl.textContent = p.kind === 'text'
      ? `${formatSize(p.size)} · ${p.lineCount} 行${p.truncated ? ' (已截断)' : ''}`
      : formatSize(p.size);

    mdBtn.style.display = p.kind === 'text' && p.isMarkdown ? 'inline-flex' : 'none';
    mdBtn.textContent = state.mdRendered ? '源码视图' : '渲染视图';

    const hasRange = p.kind === 'text' && state.lineStart !== null;
    snipBtn.style.display = hasRange ? 'inline-flex' : 'none';
    if (hasRange) {
      const s = Math.min(state.lineStart, state.lineEnd || state.lineStart);
      const e = Math.max(state.lineStart, state.lineEnd || state.lineStart);
      hintEl.textContent = s === e ? `已选 L${s}` : `已选 L${s}-L${e}`;
      insBtn.textContent = `插入引用 (L${s}${s === e ? '' : `-L${e}`})`;
    } else {
      hintEl.textContent = p.kind === 'text' ? '点击行号选范围' : '';
      insBtn.textContent = '插入到会话框';
    }

    if (p.kind === 'image') {
      bodyEl.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;padding:14px"><img alt="${escapeHtml(p.name)}" style="max-width:100%;max-height:320px;border-radius:6px;border:1px solid var(--border)" src="data:${p.mimeType};base64,${p.base64}" /></div>`;
      return;
    }
    if (p.kind === 'binary') {
      bodyEl.innerHTML = `<div class="agy-fm-empty">二进制文件（${formatSize(p.size)}），可直接插入到会话框</div>`;
      return;
    }
    if (p.kind === 'too-large') {
      bodyEl.innerHTML = `<div class="agy-fm-empty">文件超过预览限制（${formatSize(p.size)}），仍可直接插入到会话框</div>`;
      return;
    }
    if (p.kind === 'text' && state.mdRendered && p.isMarkdown) {
      bodyEl.innerHTML = `<div class="agy-fm-md">${renderSimpleMarkdown(p.text)}</div>`;
      return;
    }

    const s = hasRange ? Math.min(state.lineStart, state.lineEnd || state.lineStart) : -1;
    const e = hasRange ? Math.max(state.lineStart, state.lineEnd || state.lineStart) : -1;
    const table = document.createElement('table');
    table.className = 'agy-fm-code';
    const tbody = document.createElement('tbody');
    p.lines.forEach((lineText, idx) => {
      const ln = idx + 1;
      const tr = document.createElement('tr');
      tr.className = 'agy-fm-line' + (ln >= s && ln <= e ? ' hl' : '');
      const tdLn = document.createElement('td');
      tdLn.className = 'agy-fm-ln';
      tdLn.textContent = String(ln);
      tdLn.addEventListener('click', ev => {
        if (ev.shiftKey && state.lineStart !== null) state.lineEnd = ln;
        else if (state.lineStart === ln && state.lineEnd === ln) { state.lineStart = null; state.lineEnd = null; }
        else { state.lineStart = ln; state.lineEnd = ln; }
        renderPreview();
      });
      const tdSrc = document.createElement('td');
      tdSrc.className = 'agy-fm-src';
      tdSrc.textContent = lineText || ' ';
      tr.append(tdLn, tdSrc);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    bodyEl.innerHTML = '';
    bodyEl.appendChild(table);
  }

  async function openPreview(relPath) {
    if (!state.activeRoot || !drawerEl) return;
    state.selectedRel = relPath;
    state.lineStart = null;
    state.lineEnd = null;
    state.mdRendered = false;
    renderTree();
    const previewPane = drawerEl.querySelector('.agy-fm-preview');
    previewPane.classList.remove('hidden');
    drawerEl.querySelector('.agy-fm-ptitle').textContent = relPath;
    drawerEl.querySelector('[data-fm="pmeta"]').textContent = '加载中…';
    drawerEl.querySelector('.agy-fm-pbody').innerHTML = '<div class="agy-fm-empty">正在读取文件…</div>';
    try {
      state.preview = await rpc('fs.preview', { root: state.activeRoot, path: relPath });
      renderPreview();
    } catch (err) {
      drawerEl.querySelector('.agy-fm-pbody').innerHTML = `<div class="agy-fm-empty">${escapeHtml(err.message)}</div>`;
    }
  }

  function createTreeRow(entry, depth, isSearch) {
    const row = document.createElement('div');
    row.className = 'agy-fm-node' + (state.selectedRel === entry.relPath ? ' selected' : '');
    row.style.paddingLeft = `${6 + depth * 14}px`;

    const caret = document.createElement('span');
    caret.className = 'agy-fm-caret';
    caret.textContent = entry.isDirectory && !isSearch ? (state.expanded.has(entry.relPath) ? '▼' : '▶') : '';
    row.appendChild(caret);

    const icon = document.createElement('span');
    icon.textContent = entry.isDirectory ? '📁' : '📄';
    icon.style.flex = 'none';
    row.appendChild(icon);

    const name = document.createElement('span');
    name.className = 'agy-fm-name';
    name.textContent = isSearch ? entry.relPath : entry.name;
    name.title = entry.relPath;
    row.appendChild(name);

    if (!entry.isDirectory) {
      const meta = document.createElement('span');
      meta.className = 'agy-fm-meta';
      meta.textContent = formatSize(entry.size);
      row.appendChild(meta);
    }

    const actions = document.createElement('span');
    actions.className = 'agy-fm-actions';
    const insertBtn = document.createElement('button');
    insertBtn.type = 'button';
    insertBtn.className = 'agy-fm-btn sm primary';
    insertBtn.textContent = '插入';
    insertBtn.addEventListener('click', ev => {
      ev.stopPropagation();
      void insertEntry(entry.relPath);
    });
    actions.appendChild(insertBtn);
    row.appendChild(actions);

    row.addEventListener('click', async () => {
      if (entry.isDirectory) {
        if (isSearch) {
          state.searchResults = null;
          const si = drawerEl?.querySelector('[data-fm="search"]');
          if (si) si.value = '';
        }
        if (state.expanded.has(entry.relPath)) {
          state.expanded.delete(entry.relPath);
          renderTree();
        } else {
          state.expanded.add(entry.relPath);
          if (!state.dirCache.has(entry.relPath)) {
            try { await loadDir(entry.relPath); } catch (err) { showToast(err.message, true); }
          }
          renderTree();
        }
      } else {
        void openPreview(entry.relPath);
      }
    });
    return row;
  }

  function renderTree() {
    const pane = drawerEl?.querySelector('.agy-fm-tree');
    if (!pane) return;
    pane.innerHTML = '';
    if (!state.activeRoot) {
      pane.innerHTML = '<div class="agy-fm-empty">未检测到工作区，可点击「目录」打开任意本地文件夹。</div>';
      return;
    }
    if (state.searchResults !== null) {
      if (!state.searchResults.length) {
        pane.innerHTML = '<div class="agy-fm-empty">没有匹配的文件</div>';
        return;
      }
      const frag = document.createDocumentFragment();
      for (const item of state.searchResults) frag.appendChild(createTreeRow(item, 0, true));
      pane.appendChild(frag);
      return;
    }
    const rootItems = state.dirCache.get('');
    if (!rootItems) {
      pane.innerHTML = '<div class="agy-fm-empty">正在读取目录…</div>';
      return;
    }
    if (!rootItems.length) {
      pane.innerHTML = '<div class="agy-fm-empty">目录为空</div>';
      return;
    }
    const frag = document.createDocumentFragment();
    function walk(rel, depth) {
      for (const item of state.dirCache.get(rel) || []) {
        frag.appendChild(createTreeRow(item, depth, false));
        if (item.isDirectory && state.expanded.has(item.relPath)) walk(item.relPath, depth + 1);
      }
    }
    walk('', 0);
    pane.appendChild(frag);
  }

  function ensureDrawer() {
    if (drawerEl && drawerEl.isConnected) return drawerEl;
    drawerEl = document.createElement('div');
    drawerEl.setAttribute('data-agy-file-manager-root', 'drawer');
    drawerEl.setAttribute('data-testid', 'agy-file-manager-drawer');
    drawerEl.innerHTML = `
      <div class="agy-fm-resizer" title="拖拽调整宽度"></div>
      <div class="agy-fm-head">
        <span class="agy-fm-title">${folderTreeSvg(15)}<span>文件树</span></span>
        <button type="button" class="agy-fm-btn sm" data-fm="close">关闭</button>
      </div>
      <div class="agy-fm-toolbar">
        <div class="agy-fm-row">
          <select class="agy-fm-select" title="选择项目或工作区"></select>
          <button type="button" class="agy-fm-btn" data-fm="dir-btn">目录</button>
          <button type="button" class="agy-fm-btn" data-fm="hidden-btn">.*</button>
          <button type="button" class="agy-fm-btn" data-fm="refresh-btn">刷新</button>
        </div>
        <div class="agy-fm-row" data-fm="custom-row" style="display:none">
          <input type="text" class="agy-fm-input" data-fm="custom-input" placeholder="输入本地文件夹路径…" />
          <button type="button" class="agy-fm-btn primary" data-fm="apply-root">打开</button>
        </div>
        <div class="agy-fm-row">
          <input type="text" class="agy-fm-input" data-fm="search" placeholder="搜索文件名或相对路径…" />
        </div>
      </div>
      <div class="agy-fm-split">
        <div class="agy-fm-tree"></div>
        <div class="agy-fm-preview hidden">
          <div class="agy-fm-phead">
            <span class="agy-fm-ptitle"></span>
            <span class="agy-fm-meta" data-fm="pmeta"></span>
            <button type="button" class="agy-fm-btn sm" data-fm="close-preview">收起</button>
          </div>
          <div class="agy-fm-pbar">
            <button type="button" class="agy-fm-btn sm primary" data-fm="insert-file">插入到会话框</button>
            <button type="button" class="agy-fm-btn sm" data-fm="insert-snippet" style="display:none">插入选中代码</button>
            <button type="button" class="agy-fm-btn sm" data-fm="md-toggle" style="display:none">渲染视图</button>
            <button type="button" class="agy-fm-btn sm" data-fm="copy-path">复制路径</button>
            <span class="agy-fm-meta" data-fm="line-hint" style="margin-left:auto"></span>
          </div>
          <div class="agy-fm-pbody"></div>
        </div>
      </div>
      <div class="agy-fm-toast"></div>
    `;

    const resizer = drawerEl.querySelector('.agy-fm-resizer');
    resizer.addEventListener('pointerdown', ev => {
      ev.preventDefault();
      const startX = ev.clientX;
      const startW = state.width;
      resizer.setAttribute('data-dragging', 'true');
      const onMove = moveEv => {
        const next = Math.max(260, Math.min(680, Math.round(startW + (startX - moveEv.clientX))));
        state.width = next;
        drawerEl.style.width = `${next}px`;
        if (drawerEl.getAttribute('data-mode') !== 'overlay') drawerEl.style.flex = `0 0 ${next}px`;
      };
      const onUp = () => {
        resizer.removeAttribute('data-dragging');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        try { localStorage.setItem(WIDTH_KEY, String(state.width)); } catch {}
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });

    drawerEl.querySelector('[data-fm="close"]').addEventListener('click', () => closeDrawer());
    drawerEl.querySelector('.agy-fm-select').addEventListener('change', e => void setActiveRoot(e.target.value));
    drawerEl.querySelector('[data-fm="dir-btn"]').addEventListener('click', () => {
      const row = drawerEl.querySelector('[data-fm="custom-row"]');
      const show = row.style.display === 'none';
      row.style.display = show ? 'flex' : 'none';
      if (show) drawerEl.querySelector('[data-fm="custom-input"]').focus();
    });
    drawerEl.querySelector('[data-fm="apply-root"]').addEventListener('click', () => {
      const val = drawerEl.querySelector('[data-fm="custom-input"]').value.trim();
      if (!val) return;
      drawerEl.querySelector('[data-fm="custom-row"]').style.display = 'none';
      void setActiveRoot(val);
    });
    drawerEl.querySelector('[data-fm="hidden-btn"]').addEventListener('click', async e => {
      state.showHidden = !state.showHidden;
      e.currentTarget.classList.toggle('active', state.showHidden);
      state.dirCache.clear();
      for (const dir of state.expanded) { try { await loadDir(dir); } catch {} }
      renderTree();
    });
    drawerEl.querySelector('[data-fm="refresh-btn"]').addEventListener('click', async () => {
      refreshRootsList();
      state.dirCache.clear();
      for (const dir of state.expanded) { try { await loadDir(dir); } catch {} }
      renderTree();
      if (state.selectedRel) void openPreview(state.selectedRel);
    });

    let searchTimer = null;
    drawerEl.querySelector('[data-fm="search"]').addEventListener('input', e => {
      const q = e.target.value.trim();
      clearTimeout(searchTimer);
      if (!q) {
        state.searchResults = null;
        renderTree();
        return;
      }
      searchTimer = setTimeout(async () => {
        if (!state.activeRoot) return;
        try {
          const res = await rpc('fs.search', { root: state.activeRoot, q, hidden: state.showHidden });
          state.searchResults = res.results || [];
          renderTree();
        } catch (err) {
          showToast(err.message, true);
        }
      }, 180);
    });

    drawerEl.querySelector('[data-fm="close-preview"]').addEventListener('click', () => {
      drawerEl.querySelector('.agy-fm-preview').classList.add('hidden');
    });
    drawerEl.querySelector('[data-fm="md-toggle"]').addEventListener('click', () => {
      state.mdRendered = !state.mdRendered;
      renderPreview();
    });
    drawerEl.querySelector('[data-fm="insert-file"]').addEventListener('click', () => {
      if (!state.preview) return;
      const s = state.lineStart !== null ? Math.min(state.lineStart, state.lineEnd || state.lineStart) : null;
      const e = state.lineStart !== null ? Math.max(state.lineStart, state.lineEnd || state.lineStart) : null;
      void insertEntry(state.preview.relPath, { insertMode: s ? 'mention' : 'auto', startLine: s, endLine: e });
    });
    drawerEl.querySelector('[data-fm="insert-snippet"]').addEventListener('click', () => {
      if (!state.preview || state.lineStart === null) return;
      const s = Math.min(state.lineStart, state.lineEnd || state.lineStart);
      const e = Math.max(state.lineStart, state.lineEnd || state.lineStart);
      void insertEntry(state.preview.relPath, { insertMode: 'snippet', startLine: s, endLine: e });
    });
    drawerEl.querySelector('[data-fm="copy-path"]').addEventListener('click', async () => {
      if (!state.preview) return;
      try {
        await navigator.clipboard.writeText(state.preview.path);
        showToast(`已复制路径：${state.preview.path}`);
      } catch (err) {
        showToast(`复制失败：${err.message}`, true);
      }
    });

    return drawerEl;
  }

  function mountDrawer() {
    if (!state.open) return;
    const el = ensureDrawer();
    const auxSplit = document.querySelector('[data-testid="aux-pane-split"]');
    if (auxSplit && auxSplit.offsetWidth > 0) {
      if (el.parentElement !== auxSplit) auxSplit.appendChild(el);
      el.setAttribute('data-mode', 'split');
      el.style.flex = `0 0 ${state.width}px`;
      el.style.width = `${state.width}px`;
    } else {
      if (el.parentElement !== document.body) document.body.appendChild(el);
      el.setAttribute('data-mode', 'overlay');
      el.style.flex = '';
      el.style.width = `${state.width}px`;
    }
    syncTitlebarBtnState();
  }

  async function openDrawer({ rootUri = '' } = {}) {
    state.open = true;
    mountDrawer();
    refreshRootsList();
    if (rootUri) {
      await setActiveRoot(rootUri);
    } else if (state.activeRoot && !state.dirCache.has('')) {
      await setActiveRoot(state.activeRoot);
    } else if (!state.activeRoot && state.roots.length) {
      await setActiveRoot(state.roots[0].uri);
    } else {
      renderTree();
    }
  }

  function closeDrawer() {
    state.open = false;
    drawerEl?.remove();
    syncTitlebarBtnState();
  }

  function syncTitlebarBtnState() {
    if (!titlebarBtn) return;
    titlebarBtn.setAttribute('data-active', state.open ? 'true' : 'false');
  }

  function mountTitlebarButton() {
    const anchor = document.querySelector('[data-testid="titlebar-more-actions"]')
      || document.querySelector('[data-testid="toggle-overview-panel"]')
      || document.querySelector('[data-testid="toggle-aux-sidebar"]');
    if (!anchor?.parentElement) return;
    if (titlebarBtn && titlebarBtn.isConnected && titlebarBtn.parentElement === anchor.parentElement) {
      syncTitlebarBtnState();
      return;
    }
    titlebarBtn?.remove();
    titlebarBtn = document.createElement('button');
    titlebarBtn.type = 'button';
    titlebarBtn.setAttribute('data-agy-file-manager-root', 'titlebar-btn');
    titlebarBtn.setAttribute('data-testid', 'agy-file-manager-titlebar-btn');
    titlebarBtn.title = '打开/收起文件树 (Agy File Manager)';
    titlebarBtn.innerHTML = `${folderTreeSvg(15)}<span>文件树</span>`;
    titlebarBtn.addEventListener('click', () => {
      if (state.open) closeDrawer();
      else void openDrawer();
    });
    anchor.parentElement.insertBefore(titlebarBtn, anchor);
    syncTitlebarBtnState();
  }

  function findProjectForSidebarButton(btn) {
    const projects = listNativeProjects();
    if (!projects.length) return null;
    for (let node = getFiber(btn), depth = 0; node && depth < 10; node = node.return, depth++) {
      const p = node.memoizedProps;
      const candId = p?.project?.id || p?.projectId || p?.item?.id;
      if (typeof candId === 'string' && candId) {
        const hit = projects.find(pr => pr.id === candId);
        if (hit) return hit;
      }
      const candName = p?.project?.name || p?.projectName || p?.title;
      if (typeof candName === 'string' && candName) {
        const hit = projects.find(pr => pr.name === candName);
        if (hit) return hit;
      }
    }
    let container = btn.parentElement;
    for (let i = 0; i < 4 && container; i++, container = container.parentElement) {
      const text = (container.textContent || '').trim();
      const hit = projects.find(pr => pr.name && text.includes(pr.name));
      if (hit) return hit;
    }
    return null;
  }

  function isProjectMenu(menuEl) {
    if (!menuEl || menuEl.closest?.('[data-agy-file-manager-root]')) return false;
    const text = menuEl.textContent || '';
    const markers = [
      '复制项目名称', 'Copy Project Name',
      '项目设置', 'Project Settings',
      '在访达中显示', 'Reveal in Finder',
      'Show in File Explorer', 'Show in File Manager',
      '删除项目', 'Delete Project'
    ];
    let hits = 0;
    for (const m of markers) {
      if (text.includes(m)) hits++;
    }
    return hits >= 2;
  }

  function injectProjectMenuItems() {
    const candidates = document.querySelectorAll('[role="menu"], [data-radix-menu-content], [data-base-ui-menu-popup]');
    for (const menu of candidates) {
      if (!isProjectMenu(menu)) continue;
      if (menu.querySelector('[data-agy-file-manager-root="project-menu-item"]')) continue;
      const proj = Date.now() - lastClickAt < 4000 ? lastClickedProject : null;
      if (!proj?.uri) continue;

      const listContainer = menu.querySelector('[role="menuitem"]')?.parentElement || menu;
      const deleteItem = [...listContainer.children].find(el => {
        const txt = el.textContent || '';
        return txt.includes('删除项目') || txt.includes('Delete Project');
      }) || null;

      const sep = document.createElement('div');
      sep.setAttribute('data-agy-file-manager-root', 'project-menu-sep');

      const itemBtn = document.createElement('button');
      itemBtn.type = 'button';
      itemBtn.setAttribute('role', 'menuitem');
      itemBtn.setAttribute('data-agy-file-manager-root', 'project-menu-item');
      itemBtn.setAttribute('data-testid', 'agy-file-manager-project-open');
      const isEnglish = !(menu.textContent || '').includes('项目设置');
      itemBtn.innerHTML = `${folderTreeSvg(15)}<span>${isEnglish ? 'Open in File Tree' : '在文件树中打开'}</span>`;
      itemBtn.addEventListener('click', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        void openDrawer({ rootUri: proj.uri });
      });

      if (deleteItem) {
        listContainer.insertBefore(sep, deleteItem);
        listContainer.insertBefore(itemBtn, sep);
      } else {
        listContainer.appendChild(sep);
        listContainer.appendChild(itemBtn);
      }
    }
  }

  const onPointerDownCapture = event => {
    if (disposed) return;
    const btn = event.target?.closest?.('button, [role="button"]');
    if (!btn || btn.closest?.('[data-agy-file-manager-root]')) return;
    const rect = btn.getBoundingClientRect?.();
    if (!rect || rect.left > 420) return;
    const proj = findProjectForSidebarButton(btn);
    if (proj?.uri) {
      lastClickedProject = proj;
      lastClickAt = Date.now();
    }
  };
  document.addEventListener('pointerdown', onPointerDownCapture, true);

  let rafPending = false;
  function syncDom() {
    if (disposed) return;
    mountTitlebarButton();
    injectProjectMenuItems();
    if (state.open) mountDrawer();
  }

  const observer = new MutationObserver(() => {
    if (disposed || rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => {
      rafPending = false;
      syncDom();
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });
  syncDom();

  globalThis.__agyFileManager = {
    version,
    active: true,
    openDrawer,
    closeDrawer,
    dispose() {
      disposed = true;
      observer.disconnect();
      document.removeEventListener('pointerdown', onPointerDownCapture, true);
      titlebarBtn?.remove();
      drawerEl?.remove();
      document.getElementById(styleId)?.remove();
      for (const el of document.querySelectorAll('[data-agy-file-manager-root]')) el.remove();
      for (const item of pending.values()) {
        clearTimeout(item.timer);
        item.reject(new Error('已卸载'));
      }
      pending.clear();
    }
  };
})();
