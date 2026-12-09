(() => {
  const version = globalThis.__agyFileManagerVersion || '0.1.0';
  if (globalThis.__agyFileManager?.version === version && globalThis.__agyFileManager.active) return;
  globalThis.__agyFileManager?.dispose?.();

  const ui = globalThis.__agyFileManagerUi;
  if (!ui) return;

  function boot() {
    if (globalThis.__agyFileManager?.version === version && globalThis.__agyFileManager.active) return;
    if (!document.head || !document.body || document.readyState === 'loading') {
      if (!globalThis.__agyFileManagerWaitTimer) {
        const retry = () => {
          globalThis.__agyFileManagerWaitTimer = null;
          setTimeout(boot, 250);
        };
        if (document.readyState === 'loading') {
          globalThis.__agyFileManagerWaitTimer = true;
          document.addEventListener('DOMContentLoaded', retry, { once: true });
        } else {
          globalThis.__agyFileManagerWaitTimer = setTimeout(retry, 200);
        }
      }
      return;
    }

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
      const routeProjMatch = pathname.match(/^\/projects?\/([a-zA-Z0-9_-]+)/);
      if (routeProjMatch) {
        const hit = listNativeProjects().find(p => p.id === routeProjMatch[1]);
        if (hit?.uri) return hit.uri;
      }
      const pms = vals.find(v => v?.core?.projectManagementService)?.core?.projectManagementService;
      const activeProjId = st?.activeProjectId || st?.currentProjectId || st?.selectedProjectId || pms?.activeProjectId || '';
      if (activeProjId) {
        const hit = listNativeProjects().find(p => p.id === activeProjId);
        if (hit?.uri) return hit.uri;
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

  function buildContextScopePayload(payload = {}) {
    const uri = String(payload?.uri || '').trim();
    const isDir = Boolean(payload?.isDirectory || payload?.kind === 'directory');
    const rawStart = Number(payload?.startLine);
    const startLine = Number.isFinite(rawStart) && rawStart > 0 ? Math.max(1, Math.trunc(rawStart)) : 0;
    const rawEnd = Number(payload?.endLine);
    const endLine = startLine > 0
      ? Math.max(startLine, Number.isFinite(rawEnd) && rawEnd > 0 ? Math.trunc(rawEnd) : startLine)
      : 0;
    const displayName = String(payload?.name || '').trim() || (uri.split('/').pop() || 'file');

    if (payload?.mode === 'snippet' && payload?.text) {
      if (uri && startLine > 0) {
        const startZero = startLine - 1;
        const endZero = endLine - 1;
        const displayRange = `L${startLine}${endLine !== startLine ? `-${endLine}` : ''}`;
        const protoRange = `L${startZero}-${endZero}`;
        return {
          kind: 'textBlock',
          scopeItem: {
            textBlock: {
              fileLineRange: { absoluteUri: uri, startLine: startZero, endLine: endZero },
              content: String(payload.text)
            }
          },
          markdown: `[${displayName}#${displayRange}](textBlock;${uri}#${protoRange})`
        };
      }
      const encoded = encodeURIComponent(String(payload.text)).replaceAll('(', '%28').replaceAll(')', '%29');
      return {
        kind: 'textBlock',
        scopeItem: {
          textBlock: {
            label: 'code_block',
            content: String(payload.text)
          }
        },
        markdown: `[Code snippet](textBlock;label:code_block:${encoded})`
      };
    }

    if (!uri) return null;

    if (isDir) {
      return {
        kind: 'directory',
        scopeItem: { directory: { absoluteUri: uri } },
        markdown: `[${displayName}](directory;${uri})`
      };
    }

    if (startLine > 0) {
      const startZero = startLine - 1;
      const endZero = endLine - 1;
      const displayRange = `L${startLine}${endLine !== startLine ? `-${endLine}` : ''}`;
      const protoRange = `L${startZero}-${endZero}`;
      return {
        kind: 'fileLineRange',
        scopeItem: { fileLineRange: { absoluteUri: uri, startLine: startZero, endLine: endZero } },
        markdown: `[${displayName}#${displayRange}](fileLineRange;${uri}#${protoRange})`
      };
    }

    return {
      kind: 'file',
      scopeItem: { file: { absoluteUri: uri } },
      markdown: `[${displayName}](file;${uri})`
    };
  }

  function insertMentionViaPaste(editor, boxEl, scopeItem, markdown) {
    const editable = boxEl?.querySelector?.('[contenteditable="true"]') || editor?.getRootElement?.();
    if (!editable) return null;
    editable.focus();

    function dispatchPaste(entries) {
      if (typeof ClipboardEvent !== 'function' || typeof DataTransfer !== 'function') return false;
      const dt = new DataTransfer();
      for (const [k, v] of entries) {
        dt.setData(k, v);
      }
      const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
      editable.dispatchEvent(ev);
      return Boolean(ev.defaultPrevented);
    }

    const lexicalPayload = JSON.stringify({
      namespace: editor?._config?.namespace || '',
      nodes: [
        {
          type: 'contextScopeItemMention',
          version: 1,
          trigger: '@',
          value: 'contextScopeItemMention',
          data: { data: JSON.stringify(scopeItem) }
        }
      ]
    });
    if (dispatchPaste([['application/x-lexical-editor', lexicalPayload], ['text/plain', ' ']])) {
      return 'lexical-paste';
    }

    if (typeof markdown === 'string' && markdown.endsWith(')')) {
      const semiIdx = markdown.indexOf(';');
      if (semiIdx !== -1 && !markdown.slice(semiIdx + 1, -1).includes(')')) {
        if (dispatchPaste([['text/plain', markdown + ' ']])) {
          return 'markdown-paste';
        }
      }
    }
    return null;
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
      const scopePayload = buildContextScopePayload(payload);
      const channel = scopePayload
        ? insertMentionViaPaste(editor, boxEl, scopePayload.scopeItem, scopePayload.markdown)
        : null;
      if (channel) {
        editor?.focus?.();
        box?.getInputCardElement?.()?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        return { ok: true, mode: 'snippet', kind: scopePayload.kind, channel, name: payload.name || '' };
      }
      const text = payload.text.endsWith('\n') ? payload.text : payload.text + '\n';
      if (insertPlainText(editor, boxEl, text)) {
        box?.getInputCardElement?.()?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        return { ok: true, mode: 'snippet', name: payload.name || '' };
      }
      throw new Error('无法向当前输入框写入代码片段');
    }

    const uri = String(payload.uri || '').trim();
    if (editor && uri) {
      const scopePayload = buildContextScopePayload(payload);
      const channel = scopePayload
        ? insertMentionViaPaste(editor, boxEl, scopePayload.scopeItem, scopePayload.markdown)
        : null;
      if (channel) {
        editor.focus?.();
        box?.getInputCardElement?.()?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        return { ok: true, mode: 'mention', kind: scopePayload.kind, channel, name: payload.name || '' };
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

  const styleId = 'agy-file-manager-styles';
  document.getElementById(styleId)?.remove();
  const style = document.createElement('style');
  style.id = styleId;
  style.textContent = `
    ${globalThis.__agyFileManagerCss || ''}
    [data-agy-file-manager-root="titlebar-btn"]{
      display:inline-flex;align-items:center;justify-content:center;gap:5px;
      height:28px;padding:0 8px;border-radius:7px;border:1px solid transparent;
      background:transparent;color:var(--muted-foreground,#71717a);cursor:pointer;
      font:inherit;font-size:12px;font-weight:500;line-height:1;
      transition:background 120ms ease,color 120ms ease,border-color 120ms ease;
      -webkit-app-region:no-drag;app-region:no-drag;flex:none;
    }
    [data-agy-file-manager-root="titlebar-btn"]:hover{
      background:var(--secondary,rgba(120,120,140,.14));color:var(--foreground);
    }
    [data-agy-file-manager-root="titlebar-btn"][data-active="true"]{
      background:color-mix(in srgb,var(--primary,#2563eb) 14%,transparent);
      border-color:color-mix(in srgb,var(--primary,#2563eb) 36%,transparent);
      color:var(--primary,#2563eb);
    }
    [data-agy-file-manager-root="drawer"]{
      position:relative;display:flex;flex-direction:column;height:100%;min-width:260px;max-width:calc(100vw - 280px);
      border-left:1px solid var(--border);z-index:26;overflow:hidden;
    }
    [data-agy-file-manager-root="drawer"][data-mode="overlay"]{
      position:fixed;top:38px;right:0;bottom:0;height:auto;box-shadow:-8px 0 28px rgba(0,0,0,.22);
    }
    .agy-fm-resizer{
      position:absolute;left:-3px;top:0;bottom:0;width:6px;cursor:col-resize;z-index:30;
    }
    .agy-fm-resizer:hover,.agy-fm-resizer[data-dragging="true"]{
      background:color-mix(in srgb,var(--primary,#2563eb) 40%,transparent);
    }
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
    .agy-fm-proj-tags{
      display:inline-flex;align-items:center;gap:3px;margin-left:6px;flex:0 1 auto;min-width:0;max-width:128px;overflow:hidden;vertical-align:middle;
    }
    .agy-fm-proj-tag{
      display:inline-flex;align-items:center;max-width:64px;height:16px;padding:0 5px;border-radius:999px;
      border:1px solid color-mix(in srgb,var(--tag-color,#3b82f6) 34%,transparent);
      background:color-mix(in srgb,var(--tag-color,#3b82f6) 14%,transparent);
      color:var(--tag-color,#3b82f6);font-size:10px;font-weight:500;line-height:1;
      white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;
    }
    .agy-fm-proj-tag:hover{
      background:color-mix(in srgb,var(--tag-color,#3b82f6) 24%,transparent);
    }
    .agy-fm-proj-tag-more{
      --tag-color:var(--muted-foreground,#71717a);max-width:none;padding:0 4px;
    }
    .agy-fm-tag-filter-bar{
      display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:4px 8px 6px;
    }
    .agy-fm-tag-chip{
      display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 7px;border-radius:999px;
      border:1px solid var(--border);background:transparent;color:var(--muted-foreground,#71717a);
      font:inherit;font-size:11px;line-height:1;cursor:pointer;white-space:nowrap;
      transition:background 120ms ease,color 120ms ease,border-color 120ms ease;
    }
    .agy-fm-tag-chip:hover{
      background:var(--secondary,rgba(120,120,140,.14));color:var(--foreground);
    }
    .agy-fm-tag-chip[data-active="true"]{
      border-color:color-mix(in srgb,var(--tag-color,var(--primary,#2563eb)) 45%,transparent);
      background:color-mix(in srgb,var(--tag-color,var(--primary,#2563eb)) 16%,transparent);
      color:var(--tag-color,var(--primary,#2563eb));font-weight:600;
    }
    .agy-fm-tag-dot{
      width:6px;height:6px;border-radius:999px;background:var(--tag-color,#3b82f6);flex:none;
    }
    .agy-fm-tag-chip-cnt{
      opacity:.72;font-size:10px;
    }
    .agy-fm-tag-manage-btn{
      display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;padding:0;
      border-radius:999px;border:1px dashed var(--border);background:transparent;
      color:var(--muted-foreground,#71717a);cursor:pointer;margin-left:auto;flex:none;
    }
    .agy-fm-tag-manage-btn:hover{
      color:var(--foreground);background:var(--secondary,rgba(120,120,140,.14));
    }
    [data-agy-fm-tag-hidden="true"]{
      display:none !important;
    }
    .agy-fm-tag-modal{
      width:min(420px,92vw);max-height:82vh;display:flex;flex-direction:column;
    }
    .agy-fm-tag-list{
      display:flex;flex-direction:column;gap:6px;max-height:240px;overflow-y:auto;margin-bottom:10px;
    }
    .agy-fm-tag-item{
      display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;
      border:1px solid var(--border);border-radius:8px;background:transparent;
    }
    .agy-fm-tag-item-left{
      display:flex;align-items:center;gap:8px;min-width:0;flex:1;cursor:pointer;
    }
    .agy-fm-tag-create{
      display:flex;flex-direction:column;gap:8px;padding-top:10px;border-top:1px solid var(--border);
    }
    .agy-fm-tag-colors{
      display:flex;align-items:center;gap:6px;flex-wrap:wrap;
    }
    .agy-fm-color-dot{
      width:18px;height:18px;border-radius:999px;border:2px solid transparent;cursor:pointer;padding:0;
      background:var(--tag-color,#3b82f6);
    }
    .agy-fm-color-dot[data-selected="true"]{
      outline:2px solid var(--foreground);outline-offset:1px;
    }
  `;
  document.head.appendChild(style);

  const WIDTH_KEY = 'agy_fm_drawer_width';
  function readSavedWidth() {
    try {
      const n = Number(localStorage.getItem(WIDTH_KEY));
      if (Number.isFinite(n) && n >= 260 && n <= 680) return Math.round(n);
    } catch {}
    return 372;
  }

  const state = {
    open: false,
    width: readSavedWidth(),
    activeTab: 'tree', // 'tree' | 'recent'
    recentSub: 'auto', // 'auto' | 'git' | 'mtime'
    roots: [],
    favorites: [],
    tags: [],
    projectTags: {},
    activeTagFilter: '',
    activeRoot: '',
    showHidden: false,
    searchQuery: '',
    searchMode: 'name', // 'name' | 'content'
    expanded: new Set(['']),
    recentCollapsed: new Set(),
    dirCache: new Map(),
    recentData: null,
    searchResults: null,
    contentMatches: null,
    selectedRel: '',
    multiMode: false,
    selectedSet: new Set(),
    copiedEntry: null,
    preview: null,
    previewExpanded: false,
    previewMode: 'code', // 'code' | 'diff' | 'md'
    diffData: null,
    syntaxHighlight: true,
    jsonFormatted: false,
    jsonPage: null,
    visibleLineLimit: 400,
    targetLine: null,
    mdRendered: false,
    lineStart: null,
    lineEnd: null,
    options: {
      showHiddenByDefault: false,
      followProjectSwitch: true,
      autoRefreshOnFsChange: true,
      macAutoRelaunch: false,
      syntaxHighlight: true,
      previewChunkKB: 128,
      visibleLinesStep: 400,
      defaultRecentSub: 'auto',
      defaultSearchMode: 'name'
    }
  };

  let lastFollowedWs = '';
  let lastSeenHref = '';
  let followCheckTimer = null;
  let settingsModalEl = null;
  let tagModalEl = null;
  let sidebarSettingsBtn = null;

  let drawerEl = null;
  let titlebarBtn = null;
  let ctxMenuEl = null;
  let previewBackdropEl = null;
  let lastClickedProject = null;
  let lastClickAt = 0;

  function getPreviewEl() {
    return previewBackdropEl?.querySelector('.agy-fm-preview')
      || drawerEl?.querySelector('.agy-fm-preview')
      || null;
  }

  function setPreviewExpanded(expanded) {
    const previewEl = getPreviewEl();
    const splitEl = drawerEl?.querySelector('.agy-fm-split');
    const btn = previewEl?.querySelector('[data-fm="expand-preview"]');
    const next = Boolean(expanded && previewEl && splitEl);
    state.previewExpanded = next;
    if (!next) {
      if (previewEl) {
        previewEl.classList.remove('expanded-modal');
        if (splitEl && previewEl.parentElement !== splitEl) splitEl.appendChild(previewEl);
      }
      previewBackdropEl?.remove();
      previewBackdropEl = null;
      if (btn) {
        btn.title = '放大窗口查看';
        btn.innerHTML = ui.toolbarIcon('maximize', 13);
      }
      return;
    }
    if (!previewBackdropEl) {
      previewBackdropEl = document.createElement('div');
      previewBackdropEl.className = 'agy-fm-preview-backdrop agy-fm-surface';
      previewBackdropEl.setAttribute('data-agy-file-manager-root', 'preview-modal');
      previewBackdropEl.addEventListener('click', ev => {
        if (ev.target === previewBackdropEl) setPreviewExpanded(false);
      });
    }
    previewEl.classList.add('expanded-modal');
    previewBackdropEl.appendChild(previewEl);
    if (previewBackdropEl.parentElement !== document.body) {
      document.body.appendChild(previewBackdropEl);
    }
    if (btn) {
      btn.title = '还原小窗口';
      btn.innerHTML = ui.toolbarIcon('minimize', 13);
    }
  }

  function closeContextMenu() {
    if (ctxMenuEl) {
      ctxMenuEl.remove();
      ctxMenuEl = null;
    }
  }

  function rootUriToPath(uri) {
    return decodeURIComponent(String(uri || '').replace(/^file:\/\//i, ''));
  }

  async function copyAbsPath(relPath = '') {
    if (!state.activeRoot) return;
    try {
      let absPath = '';
      if (!relPath) {
        const res = await rpc('fs.tree', { root: state.activeRoot, path: '' });
        absPath = res.rootPath || rootUriToPath(state.activeRoot);
      } else {
        const res = await rpc('fs.prepareAttach', { root: state.activeRoot, path: relPath, insertMode: 'mention' });
        absPath = res.path || '';
      }
      if (!absPath) throw new Error('无法解析绝对路径');
      await navigator.clipboard.writeText(absPath);
      showToast(`已复制绝对路径：${absPath}`);
    } catch (err) {
      showToast(`复制失败：${err.message}`, true);
    }
  }

  async function openInApp(relPath, appId, line = null) {
    if (!state.activeRoot) return;
    try {
      const res = await rpc('app.open', { root: state.activeRoot, path: relPath || '', appId, line });
      showToast(`已在 ${res.label} 中打开`);
    } catch (err) {
      showToast(err.message || '打开应用失败', true);
    }
  }

  function refLabelFor(entry) {
    return entry.relPath ? `@${entry.relPath}` : `@${entry.name || rootUriToPath(state.activeRoot)}`;
  }

  function currentRootEntry() {
    const meta = state.rootMeta || {};
    const abs = meta.rootPath || rootUriToPath(state.activeRoot);
    const name = meta.rootName || abs.split('/').filter(Boolean).pop() || abs;
    return {
      name,
      relPath: '',
      path: abs,
      uri: meta.rootUri || state.activeRoot,
      isDirectory: true,
      isRoot: true
    };
  }

  function showRowContextMenu(x, y, entry) {
    closeContextMenu();
    const menu = document.createElement('div');
    menu.className = 'agy-fm-ctx-menu agy-fm-surface';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('data-agy-file-manager-root', 'row-ctx-menu');

    const addItem = (iconName, label, onClick, disabled = false) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'agy-fm-ctx-item';
      btn.setAttribute('role', 'menuitem');
      btn.disabled = disabled;
      btn.innerHTML = `${ui.toolbarIcon(iconName, 14)}<span>${ui.escapeHtml(label)}</span>`;
      btn.addEventListener('click', ev => {
        ev.stopPropagation();
        closeContextMenu();
        onClick();
      });
      menu.appendChild(btn);
    };
    const addSep = () => {
      const sep = document.createElement('div');
      sep.className = 'agy-fm-ctx-sep';
      menu.appendChild(sep);
    };

    const isDeleted = Boolean(entry.deleted);
    const isRoot = Boolean(entry.isRoot);
    const parentRel = entry.isDirectory ? entry.relPath : (entry.relPath.includes('/') ? entry.relPath.slice(0, entry.relPath.lastIndexOf('/')) : '');

    addItem('insert', '插入到会话框', () => void insertEntry(entry.relPath), isDeleted);
    if (!entry.isDirectory && !isDeleted) {
      addItem('diff', '查看 Git Diff', () => { void openPreview(entry.relPath, null, { mode: 'diff' }); });
    }
    addItem('locate', '在文件树中定位', () => { void locateInTree(entry.relPath); }, isDeleted || isRoot);
    addSep();
    addItem('copy', '复制绝对路径', () => void copyAbsPath(entry.relPath), isDeleted);
    addItem('copy', '复制相对引用 (@path)', async () => {
      try {
        const ref = refLabelFor(entry);
        await navigator.clipboard.writeText(ref);
        showToast(`已复制 ${ref}`);
      } catch {}
    });
    addItem('duplicate', '拷贝（用于站内粘贴）', () => copyItemToStage(entry), isDeleted || isRoot);
    if (!isRoot && !isDeleted) {
      addItem('duplicate', '创建副本', () => void duplicateItem(entry));
    }
    if (entry.isDirectory && !isDeleted && state.copiedEntry) {
      addItem('paste', `粘贴「${state.copiedEntry.name}」到此处`, () => void pasteIntoDir(entry.relPath));
    }
    addItem('copy', entry.isDirectory ? '拷贝文件夹到系统剪贴板' : '拷贝文件到系统剪贴板', () => void copyToSystemClipboard(entry.relPath), isDeleted);
    addSep();
    if (entry.isDirectory && !isDeleted) {
      addItem('file-plus', '在此新建文件…', () => void promptNewEntry(parentRel, false));
      addItem('folder-plus', '在此新建文件夹…', () => void promptNewEntry(parentRel, true));
      addSep();
    }
    if (!isRoot && !isDeleted) {
      addItem('edit', '重命名…', () => void promptRenameEntry(entry));
      addItem('trash', '移入废纸篓…', () => void confirmTrashEntry(entry));
      addSep();
    }
    addItem('finder', '在访达中显示', () => void openInApp(entry.relPath, 'finder'), isDeleted);
    addItem('vscode', '在 VS Code 中打开', () => void openInApp(entry.relPath, 'vscode'), isDeleted);
    addItem('antigravity-ide', '在 Antigravity IDE 中打开', () => void openInApp(entry.relPath, 'antigravity-ide'), isDeleted);
    addItem('terminal', '在终端中打开', () => void openInApp(entry.relPath, 'terminal'), isDeleted);

    document.body.appendChild(menu);
    const rect = menu.getBoundingClientRect();
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    menu.style.left = `${Math.max(8, Math.min(x, vw - rect.width - 8))}px`;
    menu.style.top = `${Math.max(8, Math.min(y, vh - rect.height - 8))}px`;
    ctxMenuEl = menu;
  }

  let toastTimer = null;
  function showToast(msg, isError = false) {
    const toastEl = drawerEl?.querySelector('.agy-fm-toast');
    if (!toastEl) return;
    clearTimeout(toastTimer);
    toastEl.innerHTML = `<span class="agy-fm-toast-dot"></span><span>${ui.escapeHtml(msg)}</span>`;
    toastEl.className = 'agy-fm-toast show' + (isError ? ' err' : '');
    toastTimer = setTimeout(() => { toastEl.className = 'agy-fm-toast'; }, 2800);
  }

  async function loadDir(relPath) {
    if (!state.activeRoot) return [];
    const data = await rpc('fs.tree', { root: state.activeRoot, path: relPath || '', hidden: state.showHidden });
    if (!relPath) {
      state.rootMeta = {
        rootPath: data.rootPath || '',
        rootUri: data.rootUri || state.activeRoot,
        rootName: data.rootName || ''
      };
    }
    state.dirCache.set(relPath || '', data.entries || []);
    return data.entries || [];
  }

  async function loadRecent() {
    if (!state.activeRoot) return null;
    const data = await rpc('fs.recent', { root: state.activeRoot, hidden: state.showHidden });
    state.recentData = data;
    syncTabsUi();
    return data;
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

  let iconThemeLoading = null;
  async function loadIconTheme() {
    if (ui.hasIconTheme?.()) return;
    if (!iconThemeLoading) {
      iconThemeLoading = rpc('ui.iconTheme')
        .then(bundle => {
          ui.setIconTheme?.(bundle);
          if (state.open) {
            renderTree();
            if (state.preview) renderPreview();
          }
        })
        .catch(() => {});
    }
    return iconThemeLoading;
  }

  function applySettingsOptions(opts, { applyDefaults = false } = {}) {
    if (!opts || typeof opts !== 'object') return;
    state.options = { ...state.options, ...opts };
    state.syntaxHighlight = Boolean(state.options.syntaxHighlight);
    if (applyDefaults) {
      state.showHidden = Boolean(state.options.showHiddenByDefault);
      state.recentSub = state.options.defaultRecentSub || 'auto';
      state.searchMode = state.options.defaultSearchMode || 'name';
      state.visibleLineLimit = Number(state.options.visibleLinesStep) || 400;
    }
    const hiddenBtn = drawerEl?.querySelector('[data-fm="hidden-btn"]');
    if (hiddenBtn) hiddenBtn.classList.toggle('active', state.showHidden);
  }

  async function loadSettings({ applyDefaults = false } = {}) {
    try {
      const res = await rpc('settings.get');
      if (Array.isArray(res?.favorites)) state.favorites = res.favorites;
      if (Array.isArray(res?.tags)) state.tags = res.tags;
      if (res?.projectTags && typeof res.projectTags === 'object') state.projectTags = res.projectTags;
      if (res?.options) applySettingsOptions(res.options, { applyDefaults });
      syncFavBtn();
      renderRootSelect();
      syncProjectTagsUi();
    } catch {}
  }

  const TAG_COLOR_HEX = {
    blue: '#3b82f6',
    emerald: '#10b981',
    amber: '#f59e0b',
    rose: '#f43f5e',
    violet: '#8b5cf6',
    cyan: '#06b6d4',
    orange: '#f97316',
    slate: '#64748b'
  };

  function getTagColorHex(color) {
    return TAG_COLOR_HEX[color] || TAG_COLOR_HEX.blue;
  }

  function closeTagModal() {
    if (tagModalEl) {
      tagModalEl.remove();
      tagModalEl = null;
    }
  }

  async function openProjectTagModal(proj = null) {
    closeTagModal();
    try {
      const latest = await rpc('tags.list');
      if (Array.isArray(latest?.tags)) state.tags = latest.tags;
      if (latest?.projectTags && typeof latest.projectTags === 'object') state.projectTags = latest.projectTags;
    } catch {}

    const backdrop = document.createElement('div');
    backdrop.className = 'agy-fm-modal-backdrop agy-fm-surface';
    backdrop.setAttribute('data-agy-file-manager-root', 'tag-modal');
    backdrop.addEventListener('click', ev => {
      if (ev.target === backdrop) closeTagModal();
    });

    const modal = document.createElement('div');
    modal.className = 'agy-fm-modal agy-fm-tag-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');

    const head = document.createElement('div');
    head.className = 'agy-fm-modal-head';
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px';
    const titleText = proj ? `项目标签 · ${proj.name}` : '项目标签管理';
    head.innerHTML = `<span style="display:inline-flex;align-items:center;gap:8px;min-width:0"><span style="flex:none;display:inline-flex">${ui.toolbarIcon('tag', 16)}</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${ui.escapeHtml(titleText)}</span></span>`;
    const closeX = document.createElement('button');
    closeX.type = 'button';
    closeX.className = 'agy-fm-btn icon-sm';
    closeX.innerHTML = ui.toolbarIcon('close', 14);
    closeX.addEventListener('click', closeTagModal);
    head.appendChild(closeX);

    const body = document.createElement('div');
    body.className = 'agy-fm-settings-body';

    const listEl = document.createElement('div');
    listEl.className = 'agy-fm-tag-list';

    const usageCount = tagId => {
      let n = 0;
      for (const ids of Object.values(state.projectTags || {})) {
        if (Array.isArray(ids) && ids.includes(tagId)) n++;
      }
      return n;
    };

    const currentProjectTagIds = () => {
      if (!proj) return [];
      return Array.isArray(state.projectTags?.[proj.uri])
        ? state.projectTags[proj.uri]
        : (Array.isArray(state.projectTags?.[proj.id]) ? state.projectTags[proj.id] : []);
    };

    const renderList = () => {
      listEl.innerHTML = '';
      if (!state.tags.length) {
        const empty = document.createElement('div');
        empty.className = 'agy-fm-setting-desc';
        empty.style.padding = '8px 2px';
        empty.textContent = '暂无标签，在下方输入名称即可创建。';
        listEl.appendChild(empty);
        return;
      }
      const selectedSet = new Set(currentProjectTagIds());
      for (const tag of state.tags) {
        const item = document.createElement('div');
        item.className = 'agy-fm-tag-item';
        const left = document.createElement(proj ? 'label' : 'div');
        left.className = 'agy-fm-tag-item-left';
        if (proj) {
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = selectedSet.has(tag.id);
          cb.addEventListener('change', async () => {
            const nextIds = cb.checked
              ? [...new Set([...currentProjectTagIds(), tag.id])]
              : currentProjectTagIds().filter(id => id !== tag.id);
            try {
              const res = await rpc('tags.setProject', { projectKey: proj.uri, tagIds: nextIds });
              if (res?.tags) state.tags = res.tags;
              if (res?.projectTags) state.projectTags = res.projectTags;
              syncProjectTagsUi();
              renderList();
            } catch (err) {
              showToast(err.message || '更新项目标签失败', true);
            }
          });
          left.appendChild(cb);
        }
        const badge = document.createElement('span');
        badge.className = 'agy-fm-proj-tag';
        badge.style.setProperty('--tag-color', getTagColorHex(tag.color));
        badge.style.maxWidth = '180px';
        badge.textContent = tag.name;
        left.appendChild(badge);
        if (!proj) {
          const cnt = document.createElement('span');
          cnt.className = 'agy-fm-setting-desc';
          cnt.textContent = `${usageCount(tag.id)} 个项目`;
          left.appendChild(cnt);
        }

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'agy-fm-btn icon-sm';
        delBtn.title = '删除标签';
        delBtn.innerHTML = ui.toolbarIcon('close', 12);
        delBtn.addEventListener('click', async () => {
          try {
            const res = await rpc('tags.delete', { id: tag.id });
            if (Array.isArray(res?.tags)) state.tags = res.tags;
            if (res?.projectTags) state.projectTags = res.projectTags;
            if (state.activeTagFilter === tag.id) state.activeTagFilter = '';
            syncProjectTagsUi();
            renderList();
          } catch (err) {
            showToast(err.message || '删除标签失败', true);
          }
        });

        item.append(left, delBtn);
        listEl.appendChild(item);
      }
    };

    const createBox = document.createElement('div');
    createBox.className = 'agy-fm-tag-create';
    const inputRow = document.createElement('div');
    inputRow.style.cssText = 'display:flex;gap:6px;align-items:center';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'agy-fm-input';
    nameInput.placeholder = '输入新标签名称（最多24字）';
    nameInput.maxLength = 24;
    nameInput.style.flex = '1';

    let chosenColor = 'blue';
    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'agy-fm-btn sm primary';
    addBtn.textContent = proj ? '添加并应用' : '新建标签';

    const colorRow = document.createElement('div');
    colorRow.className = 'agy-fm-tag-colors';
    const colorBtns = [];
    for (const [colorKey, hex] of Object.entries(TAG_COLOR_HEX)) {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'agy-fm-color-dot';
      dot.title = colorKey;
      dot.style.setProperty('--tag-color', hex);
      dot.setAttribute('data-selected', colorKey === chosenColor ? 'true' : 'false');
      dot.addEventListener('click', () => {
        chosenColor = colorKey;
        for (const b of colorBtns) b.setAttribute('data-selected', b === dot ? 'true' : 'false');
      });
      colorBtns.push(dot);
      colorRow.appendChild(dot);
    }

    const submitNewTag = async () => {
      const rawName = nameInput.value.trim();
      if (!rawName) return;
      try {
        const res = await rpc('tags.upsert', { name: rawName, color: chosenColor });
        if (Array.isArray(res?.tags)) state.tags = res.tags;
        if (res?.projectTags) state.projectTags = res.projectTags;
        if (proj && res?.tag?.id) {
          const nextIds = [...new Set([...currentProjectTagIds(), res.tag.id])];
          const applied = await rpc('tags.setProject', { projectKey: proj.uri, tagIds: nextIds });
          if (applied?.tags) state.tags = applied.tags;
          if (applied?.projectTags) state.projectTags = applied.projectTags;
        }
        nameInput.value = '';
        syncProjectTagsUi();
        renderList();
      } catch (err) {
        showToast(err.message || '创建标签失败', true);
      }
    };
    addBtn.addEventListener('click', () => { void submitNewTag(); });
    nameInput.addEventListener('keydown', ev => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        void submitNewTag();
      }
    });

    inputRow.append(nameInput, addBtn);
    createBox.append(inputRow, colorRow);
    body.append(listEl, createBox);

    const foot = document.createElement('div');
    foot.className = 'agy-fm-modal-foot';
    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'agy-fm-btn sm primary';
    doneBtn.textContent = '完成';
    doneBtn.addEventListener('click', closeTagModal);
    foot.appendChild(doneBtn);

    modal.append(head, body, foot);
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);
    tagModalEl = backdrop;
    renderList();
    nameInput.focus();
  }

  function closeSettingsModal() {
    if (settingsModalEl) {
      settingsModalEl.remove();
      settingsModalEl = null;
    }
  }

  async function openSettingsModal() {
    closeSettingsModal();
    const [, launcherStatus] = await Promise.all([
      loadSettings(),
      rpc('launcher.status').catch(() => null)
    ]);
    const backdrop = document.createElement('div');
    backdrop.className = 'agy-fm-modal-backdrop agy-fm-surface';
    backdrop.setAttribute('data-agy-file-manager-root', 'settings-modal');
    backdrop.addEventListener('click', ev => {
      if (ev.target === backdrop) closeSettingsModal();
    });

    const modal = document.createElement('div');
    modal.className = 'agy-fm-modal agy-fm-settings-modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');

    const head = document.createElement('div');
    head.className = 'agy-fm-modal-head';
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px';
    head.innerHTML = `<span style="display:inline-flex;align-items:center;gap:8px">${ui.brandIcon(18)}<span>Agy File Manager 设置</span><span class="agy-fm-badge">v${ui.escapeHtml(version)}</span></span>`;
    const closeX = document.createElement('button');
    closeX.type = 'button';
    closeX.className = 'agy-fm-btn icon-sm';
    closeX.innerHTML = ui.toolbarIcon('close', 14);
    closeX.addEventListener('click', closeSettingsModal);
    head.appendChild(closeX);

    const body = document.createElement('div');
    body.className = 'agy-fm-settings-body';

    const savePatch = async patch => {
      try {
        const res = await rpc('settings.set', { options: patch });
        if (res?.options) applySettingsOptions(res.options, { applyDefaults: true });
        if (state.open && state.preview) renderPreview();
        if (state.open) renderTree();
        showToast('设置已保存');
      } catch (err) {
        showToast(err.message || '保存设置失败', true);
      }
    };

    const makeGroup = title => {
      const g = document.createElement('div');
      g.className = 'agy-fm-settings-group';
      const t = document.createElement('div');
      t.className = 'agy-fm-settings-group-title';
      t.textContent = title;
      g.appendChild(t);
      return g;
    };

    const makeToggleRow = (label, desc, key) => {
      const row = document.createElement('div');
      row.className = 'agy-fm-setting-row';
      row.innerHTML = `<div class="agy-fm-setting-info"><div class="agy-fm-setting-label">${ui.escapeHtml(label)}</div><div class="agy-fm-setting-desc">${ui.escapeHtml(desc)}</div></div>`;
      const sw = document.createElement('button');
      sw.type = 'button';
      sw.className = 'agy-fm-switch';
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', state.options[key] ? 'true' : 'false');
      sw.addEventListener('click', () => {
        const next = !state.options[key];
        sw.setAttribute('aria-checked', next ? 'true' : 'false');
        void savePatch({ [key]: next });
      });
      row.appendChild(sw);
      return row;
    };

    const makeSelectRow = (label, desc, key, choices) => {
      const row = document.createElement('div');
      row.className = 'agy-fm-setting-row';
      row.innerHTML = `<div class="agy-fm-setting-info"><div class="agy-fm-setting-label">${ui.escapeHtml(label)}</div><div class="agy-fm-setting-desc">${ui.escapeHtml(desc)}</div></div>`;
      const sel = document.createElement('select');
      sel.className = 'agy-fm-select';
      sel.style.cssText = 'flex:0 0 130px;height:26px';
      for (const c of choices) {
        const opt = document.createElement('option');
        opt.value = String(c.value);
        opt.textContent = c.label;
        if (String(state.options[key]) === String(c.value)) opt.selected = true;
        sel.appendChild(opt);
      }
      sel.addEventListener('change', () => {
        const raw = sel.value;
        const val = typeof state.options[key] === 'number' ? Number(raw) : raw;
        void savePatch({ [key]: val });
      });
      row.appendChild(sel);
      return row;
    };

    const g1 = makeGroup('常规与稳定性');
    g1.appendChild(makeToggleRow('切换项目时自动跟随', '在左侧栏切换会话或项目时自动更新右侧文件树', 'followProjectSwitch'));
    g1.appendChild(makeToggleRow('文件变动自动刷新', '监听工作区文件改动（已自动忽略 node_modules / .git / dist）', 'autoRefreshOnFsChange'));
    g1.appendChild(makeToggleRow('默认显示 .* 隐藏文件', '打开新工作区时默认显示以点开头的配置文件', 'showHiddenByDefault'));
    g1.appendChild(makeSelectRow('最近变动默认视图', '切换到「最近变动」标签时的默认子视图', 'defaultRecentSub', [
      { value: 'auto', label: '智能 (优先 Git)' },
      { value: 'git', label: 'Git 变动' },
      { value: 'mtime', label: '最近修改' }
    ]));

    const g2 = makeGroup('预览、高亮与大文件性能');
    g2.appendChild(makeToggleRow('默认开启代码高亮', '按语言语法高亮源码与 JSON（超长单行自动跳过着色防卡顿）', 'syntaxHighlight'));
    g2.appendChild(makeSelectRow('单次分段读取大小', '超大文件每次预览读取的字节上限', 'previewChunkKB', [
      { value: 64, label: '64 KB (极速)' },
      { value: 128, label: '128 KB (推荐)' },
      { value: 256, label: '256 KB' }
    ]));
    g2.appendChild(makeSelectRow('每页渲染行数', '预览表格与大 JSON 分页每次渲染的行数', 'visibleLinesStep', [
      { value: 200, label: '200 行' },
      { value: 400, label: '400 行 (推荐)' },
      { value: 800, label: '800 行' }
    ]));

    const g3 = makeGroup(`常用工作区收藏 (${state.favorites.length})`);
    if (!state.favorites.length) {
      const empty = document.createElement('div');
      empty.className = 'agy-fm-setting-row';
      empty.innerHTML = '<div class="agy-fm-setting-desc">暂无收藏工作区，可在文件树顶部点击星标收藏常用项目。</div>';
      g3.appendChild(empty);
    } else {
      for (const fav of state.favorites) {
        const row = document.createElement('div');
        row.className = 'agy-fm-setting-row';
        row.innerHTML = `<div class="agy-fm-setting-info"><div class="agy-fm-setting-label">★ ${ui.escapeHtml(fav.label || fav.path)}</div><div class="agy-fm-setting-desc" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${ui.escapeHtml(fav.path || fav.uri)}</div></div>`;
        const acts = document.createElement('div');
        acts.className = 'agy-fm-row';
        const openBtn = document.createElement('button');
        openBtn.type = 'button';
        openBtn.className = 'agy-fm-btn xs primary';
        openBtn.textContent = '打开';
        openBtn.addEventListener('click', () => {
          closeSettingsModal();
          void openDrawer({ rootUri: fav.uri });
        });
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'agy-fm-btn xs';
        delBtn.textContent = '移除';
        delBtn.addEventListener('click', async () => {
          const res = await rpc('settings.toggleFavorite', { root: fav.uri });
          state.favorites = res?.favorites || [];
          renderRootSelect();
          syncFavBtn();
          void openSettingsModal();
        });
        acts.append(openBtn, delBtn);
        row.appendChild(acts);
        g3.appendChild(row);
      }
    }

    const gLaunch = makeGroup('独立启动与调试端口（不依赖 Powertools）');
    if (launcherStatus?.supported) {
      const launchRow = document.createElement('div');
      launchRow.className = 'agy-fm-setting-row';
      const statusText = launcherStatus.exists
        ? `已生成：${launcherStatus.appPath}`
        : '未生成 — 生成后从 ~/Applications 直启图标打开 Antigravity，可一步开启调试端口并避免二次重启';
      launchRow.innerHTML = `<div class="agy-fm-setting-info"><div class="agy-fm-setting-label">macOS 一次直启图标</div><div class="agy-fm-setting-desc">${ui.escapeHtml(statusText)}</div></div>`;
      const launchActs = document.createElement('div');
      launchActs.className = 'agy-fm-row';
      if (!launcherStatus.exists) {
        const createBtn = document.createElement('button');
        createBtn.type = 'button';
        createBtn.className = 'agy-fm-btn xs primary';
        createBtn.textContent = '生成一次直启图标';
        createBtn.addEventListener('click', async () => {
          try {
            const res = await rpc('launcher.create');
            showToast(`已生成直启图标：${res.appPath}`);
            void openSettingsModal();
          } catch (err) {
            showToast(err.message || '生成失败', true);
          }
        });
        launchActs.appendChild(createBtn);
      } else {
        const revBtn = document.createElement('button');
        revBtn.type = 'button';
        revBtn.className = 'agy-fm-btn xs primary';
        revBtn.textContent = '在访达中显示';
        revBtn.addEventListener('click', async () => {
          try { await rpc('launcher.reveal'); } catch (err) { showToast(err.message || '打开访达失败', true); }
        });
        const remBtn = document.createElement('button');
        remBtn.type = 'button';
        remBtn.className = 'agy-fm-btn xs';
        remBtn.textContent = '移除';
        remBtn.addEventListener('click', async () => {
          try {
            await rpc('launcher.remove');
            showToast('已移除直启图标');
            void openSettingsModal();
          } catch (err) {
            showToast(err.message || '移除失败', true);
          }
        });
        launchActs.append(revBtn, remBtn);
      }
      launchRow.appendChild(launchActs);
      gLaunch.appendChild(launchRow);
    }
    gLaunch.appendChild(makeToggleRow(
      '独立无端口时自动带参重启',
      '仅在未启用 Powertools 且启动 Antigravity 未带 --remote-debugging-port=0 时自动带参重启一次',
      'macAutoRelaunch'
    ));
    const relaunchRow = document.createElement('div');
    relaunchRow.className = 'agy-fm-setting-row';
    relaunchRow.innerHTML = '<div class="agy-fm-setting-info"><div class="agy-fm-setting-label">手动带调试端口重启</div><div class="agy-fm-setting-desc">立即关闭并以 --remote-debugging-port=0 重启当前 Antigravity 实例</div></div>';
    const relaunchBtn = document.createElement('button');
    relaunchBtn.type = 'button';
    relaunchBtn.className = 'agy-fm-btn xs';
    relaunchBtn.textContent = '立即重启';
    relaunchBtn.addEventListener('click', async () => {
      const ok = await ui.showConfirmModal({
        title: '带调试端口重启 Antigravity',
        message: '将关闭当前 Antigravity 并以 --remote-debugging-port=0 重新启动，确定继续吗？',
        confirmText: '确认重启'
      });
      if (!ok) return;
      try {
        await rpc('launcher.relaunch');
        showToast('正在后台调度重启 Antigravity…');
      } catch (err) {
        showToast(err.message || '重启失败', true);
      }
    });
    relaunchRow.appendChild(relaunchBtn);
    gLaunch.appendChild(relaunchRow);

    const gTags = makeGroup('项目标签');
    const tagRow = document.createElement('div');
    tagRow.className = 'agy-fm-setting-row';
    tagRow.innerHTML = `<div class="agy-fm-setting-info"><div class="agy-fm-setting-label">左侧项目列表标签</div><div class="agy-fm-setting-desc">当前已配置 ${state.tags.length} 个标签，可在项目右键菜单或此处管理与筛选</div></div>`;
    const manageTagsBtn = document.createElement('button');
    manageTagsBtn.type = 'button';
    manageTagsBtn.className = 'agy-fm-btn sm';
    manageTagsBtn.textContent = '管理标签';
    manageTagsBtn.addEventListener('click', () => {
      closeSettingsModal();
      void openProjectTagModal(null);
    });
    tagRow.appendChild(manageTagsBtn);
    gTags.appendChild(tagRow);

    const g4 = makeGroup('关于与隔离说明');
    const aboutRow = document.createElement('div');
    aboutRow.className = 'agy-fm-setting-row';
    aboutRow.innerHTML = '<div class="agy-fm-setting-info"><div class="agy-fm-setting-label">配置路径</div><div class="agy-fm-setting-desc">~/.gemini/antigravity/plugin_data/agy-file-manager/settings.json</div></div>';
    const openTreeBtn = document.createElement('button');
    openTreeBtn.type = 'button';
    openTreeBtn.className = 'agy-fm-btn sm primary';
    openTreeBtn.textContent = '打开文件树';
    openTreeBtn.addEventListener('click', () => {
      closeSettingsModal();
      void openDrawer();
    });
    aboutRow.appendChild(openTreeBtn);
    g4.appendChild(aboutRow);

    body.append(g1, gLaunch, g2, g3, gTags, g4);

    const foot = document.createElement('div');
    foot.className = 'agy-fm-modal-foot';
    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'agy-fm-btn sm primary';
    doneBtn.textContent = '完成';
    doneBtn.addEventListener('click', closeSettingsModal);
    foot.appendChild(doneBtn);

    modal.append(head, body, foot);
    backdrop.appendChild(modal);
    document.body.appendChild(backdrop);
    settingsModalEl = backdrop;
  }

  async function loadFavorites() {
    try {
      const res = await rpc('settings.favorites');
      state.favorites = Array.isArray(res?.favorites) ? res.favorites : [];
      syncFavBtn();
      renderRootSelect();
    } catch {}
  }

  function isCurrentFavored() {
    if (!state.activeRoot) return false;
    const curPath = rootUriToPath(state.activeRoot);
    return state.favorites.some(f => f.uri === state.activeRoot || f.path === curPath);
  }

  function syncFavBtn() {
    const btn = drawerEl?.querySelector('[data-fm="fav-btn"]');
    if (!btn) return;
    const fav = isCurrentFavored();
    btn.classList.toggle('star-active', fav);
    btn.title = fav ? '取消收藏当前工作区' : '收藏当前工作区';
    btn.innerHTML = ui.toolbarIcon(fav ? 'star-filled' : 'star', 14);
  }

  async function toggleCurrentFavorite() {
    if (!state.activeRoot) return;
    try {
      const res = await rpc('settings.toggleFavorite', { root: state.activeRoot });
      state.favorites = Array.isArray(res?.favorites) ? res.favorites : [];
      syncFavBtn();
      renderRootSelect();
      showToast(res?.favored ? '已收藏该工作区' : '已取消收藏');
    } catch (err) {
      showToast(err.message || '收藏失败', true);
    }
  }

  function syncMultiBar() {
    if (!drawerEl) return;
    const btn = drawerEl.querySelector('[data-fm="multi-btn"]');
    if (btn) btn.classList.toggle('active', state.multiMode);
    const bar = drawerEl.querySelector('[data-fm="batch-bar"]');
    const cnt = drawerEl.querySelector('[data-fm="batch-count"]');
    const show = state.multiMode || state.selectedSet.size > 0;
    if (bar) bar.classList.toggle('show', show);
    if (cnt) cnt.textContent = `已选 ${state.selectedSet.size} 项`;
  }

  async function batchInsert() {
    const items = Array.from(state.selectedSet);
    if (!items.length) return;
    let ok = 0;
    let lastErr = '';
    for (const rel of items) {
      try {
        const payload = await rpc('fs.prepareAttach', { root: state.activeRoot, path: rel, insertMode: 'auto' });
        await insertPayloadIntoComposer(payload);
        ok++;
      } catch (err) {
        lastErr = err?.message || '插入失败';
      }
    }
    if (ok) showToast(`已批量插入 ${ok}/${items.length} 项到会话框`);
    else showToast(lastErr || '批量插入失败', true);
  }

  async function batchCopyRefs() {
    const items = Array.from(state.selectedSet);
    if (!items.length) return;
    const text = items.map(rel => (rel ? `@${rel}` : `@${currentRootEntry().name}`)).join(' ');
    try {
      await navigator.clipboard.writeText(text);
      showToast(`已复制 ${items.length} 个 @引用`);
    } catch (err) {
      showToast(`复制失败：${err.message}`, true);
    }
  }

  async function batchCopyFiles() {
    const items = Array.from(state.selectedSet);
    if (!items.length || !state.activeRoot) return;
    try {
      const res = await rpc('fs.copyClipboard', { root: state.activeRoot, paths: items });
      showToast(`已拷贝 ${res.name || `${items.length} 项`} 到系统剪贴板（可在访达 Cmd+V 粘贴）`);
    } catch (err) {
      showToast(err.message || '批量拷贝到剪贴板失败', true);
    }
  }

  async function insertDiffEntry(relPath) {
    if (!state.activeRoot) return;
    try {
      const payload = await rpc('fs.prepareDiffAttach', { root: state.activeRoot, path: relPath });
      await insertPayloadIntoComposer(payload);
      showToast(`已插入 Diff：${payload.name || relPath}`);
    } catch (err) {
      showToast(err.message || '插入 Diff 失败', true);
    }
  }

  async function locateInTree(relPath) {
    if (!state.activeRoot || !relPath) return;
    state.activeTab = 'tree';
    state.searchResults = null;
    state.contentMatches = null;
    const si = drawerEl?.querySelector('[data-fm="search"]');
    const cb = drawerEl?.querySelector('[data-fm="search-clear"]');
    if (si) si.value = '';
    if (cb) cb.style.display = 'none';
    const parts = relPath.split('/').filter(Boolean);
    const parents = [''];
    for (let i = 0; i < parts.length - 1; i++) {
      parents.push(parts.slice(0, i + 1).join('/'));
    }
    for (const dir of parents) {
      state.expanded.add(dir);
      if (!state.dirCache.has(dir)) {
        try { await loadDir(dir); } catch {}
      }
    }
    state.selectedRel = relPath;
    renderTree();
    const row = drawerEl?.querySelector('.agy-fm-tree .agy-fm-node.selected');
    row?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }

  async function refreshParentAndRecent(parentRel = '') {
    state.dirCache.delete(parentRel || '');
    try { await loadDir(parentRel || ''); } catch {}
    await loadRecent().catch(() => null);
    renderTree();
  }

  async function promptNewEntry(parentRel, isDirectory) {
    if (!state.activeRoot) return;
    const name = await ui.showInputModal({
      title: isDirectory ? '新建文件夹' : '新建文件',
      placeholder: isDirectory ? '例如 components/ui' : '例如 index.ts 或 utils/helper.js',
      confirmText: '创建'
    });
    if (!name || !name.trim()) return;
    try {
      const res = await rpc('fs.create', {
        root: state.activeRoot,
        parentPath: parentRel || '',
        name: name.trim(),
        isDirectory
      });
      state.expanded.add(parentRel || '');
      await refreshParentAndRecent(parentRel || '');
      showToast(`已创建：${res.relPath}`);
      if (!isDirectory && res.relPath) {
        await locateInTree(res.relPath);
        void openPreview(res.relPath);
      }
    } catch (err) {
      showToast(err.message || '创建失败', true);
    }
  }

  async function promptRenameEntry(entry) {
    if (!state.activeRoot || !entry?.relPath) return;
    const nextName = await ui.showInputModal({
      title: '重命名',
      defaultValue: entry.name,
      confirmText: '重命名'
    });
    if (!nextName || !nextName.trim() || nextName.trim() === entry.name) return;
    try {
      const res = await rpc('fs.rename', {
        root: state.activeRoot,
        path: entry.relPath,
        newName: nextName.trim()
      });
      const parentRel = entry.relPath.includes('/') ? entry.relPath.slice(0, entry.relPath.lastIndexOf('/')) : '';
      state.dirCache.clear();
      if (state.selectedRel === entry.relPath) state.selectedRel = res.relPath;
      await refreshParentAndRecent(parentRel);
      for (const dir of state.expanded) {
        if (dir && !state.dirCache.has(dir)) { try { await loadDir(dir); } catch {} }
      }
      renderTree();
      if (state.preview?.relPath === entry.relPath) void openPreview(res.relPath);
      showToast(`已重命名为 ${res.name}`);
    } catch (err) {
      showToast(err.message || '重命名失败', true);
    }
  }

  async function duplicateItem(entry) {
    if (!state.activeRoot || !entry?.relPath) return;
    try {
      const res = await rpc('fs.duplicate', { root: state.activeRoot, path: entry.relPath });
      const parentRel = entry.relPath.includes('/') ? entry.relPath.slice(0, entry.relPath.lastIndexOf('/')) : '';
      await refreshParentAndRecent(parentRel);
      showToast(`已创建副本：${res.relPath}`);
    } catch (err) {
      showToast(err.message || '创建副本失败', true);
    }
  }

  function copyItemToStage(entry) {
    if (!entry?.relPath) return;
    state.copiedEntry = { relPath: entry.relPath, name: entry.name, isDirectory: Boolean(entry.isDirectory) };
    showToast(`已拷贝「${entry.name}」，可在目标目录右键粘贴`);
  }

  async function pasteIntoDir(destDirRel = '') {
    if (!state.activeRoot || !state.copiedEntry?.relPath) return;
    try {
      const res = await rpc('fs.copyToDir', {
        root: state.activeRoot,
        srcPath: state.copiedEntry.relPath,
        destDir: destDirRel || ''
      });
      state.expanded.add(destDirRel || '');
      await refreshParentAndRecent(destDirRel || '');
      showToast(`已粘贴到：${res.relPath}`);
    } catch (err) {
      showToast(err.message || '粘贴失败', true);
    }
  }

  async function copyToSystemClipboard(relPath = '') {
    if (!state.activeRoot) return;
    try {
      const res = await rpc('fs.copyClipboard', { root: state.activeRoot, path: relPath || '' });
      showToast(`已拷贝「${res.name || '文件'}」到系统剪贴板`);
    } catch (err) {
      showToast(err.message || '拷贝到剪贴板失败', true);
    }
  }

  async function confirmTrashEntry(entry) {
    if (!state.activeRoot || !entry?.relPath) return;
    const confirmed = await ui.showConfirmModal({
      title: '移入废纸篓',
      message: `确定要将「${entry.relPath}」移入废纸篓吗？`,
      confirmText: '移入废纸篓',
      danger: true
    });
    if (!confirmed) return;
    try {
      await rpc('fs.trash', { root: state.activeRoot, path: entry.relPath });
      state.selectedSet.delete(entry.relPath);
      syncMultiBar();
      const parentRel = entry.relPath.includes('/') ? entry.relPath.slice(0, entry.relPath.lastIndexOf('/')) : '';
      if (state.preview?.relPath === entry.relPath) {
        setPreviewExpanded(false);
        state.preview = null;
        state.selectedRel = '';
        getPreviewEl()?.classList.add('hidden');
        drawerEl?.querySelector('.agy-fm-vsplit')?.classList.add('hidden');
      }
      state.dirCache.clear();
      await refreshParentAndRecent(parentRel);
      for (const dir of state.expanded) {
        if (dir && !state.dirCache.has(dir)) { try { await loadDir(dir); } catch {} }
      }
      renderTree();
      showToast(`已移入废纸篓：${entry.relPath}`);
    } catch (err) {
      showToast(err.message || '移入废纸篓失败', true);
    }
  }

  let fsRefreshTimer = null;
  let lastFocusRefresh = 0;
  function scheduleWorkspaceRefresh() {
    if (disposed || !state.open || !state.activeRoot) return;
    clearTimeout(fsRefreshTimer);
    fsRefreshTimer = setTimeout(async () => {
      if (disposed || !state.open || !state.activeRoot) return;
      state.dirCache.clear();
      for (const dir of state.expanded) {
        try { await loadDir(dir); } catch {}
      }
      await loadRecent().catch(() => null);
      renderTree();
      if (state.preview?.relPath) {
        if (state.previewMode === 'diff') {
          try {
            state.diffData = await rpc('fs.diff', { root: state.activeRoot, path: state.preview.relPath });
            renderPreview();
          } catch {}
        }
      }
    }, 180);
  }

  globalThis.__agyFileManagerOnFsChange = info => {
    if (disposed || !state.open || !state.activeRoot || !state.options.autoRefreshOnFsChange) return;
    if (typeof document.visibilityState === 'string' && document.visibilityState === 'hidden') return;
    const curPath = rootUriToPath(state.activeRoot);
    if (info?.rootPath && curPath && info.rootPath !== curPath) return;
    scheduleWorkspaceRefresh();
  };

  function syncConversationWorkspace({ forceSwitch = false } = {}) {
    if (!state.options.followProjectSwitch && !forceSwitch) return false;
    const convWs = currentConversationWorkspace();
    const hrefChanged = location.href !== lastSeenHref;
    if (hrefChanged) lastSeenHref = location.href;
    if (convWs && (convWs !== lastFollowedWs || (forceSwitch && convWs !== state.activeRoot))) {
      lastFollowedWs = convWs;
      refreshRootsList();
      if ((state.open || forceSwitch) && convWs !== state.activeRoot) {
        void setActiveRoot(convWs);
        return true;
      }
    } else if (hrefChanged && state.open) {
      refreshRootsList();
    }
    return false;
  }

  function scheduleFollowCheck() {
    if (disposed) return;
    clearTimeout(followCheckTimer);
    followCheckTimer = setTimeout(() => {
      if (!disposed) syncConversationWorkspace();
      setTimeout(() => { if (!disposed) syncConversationWorkspace(); }, 220);
    }, 80);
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
      pushRoot(curWs, matched ? `${matched.name} · 当前会话` : `${curWs.split('/').filter(Boolean).pop() || curWs} · 当前会话`);
    }
    for (const p of projects) pushRoot(p.uri, p.name);
    for (const f of state.favorites || []) pushRoot(f.uri, `★ ${f.label || f.path}`);
    state.roots = roots;
    if (!state.activeRoot && roots.length) state.activeRoot = roots[0].uri;
    renderRootSelect();
    syncFavBtn();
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
    const favSet = new Set((state.favorites || []).map(f => f.uri));
    for (const item of items) {
      const opt = document.createElement('option');
      opt.value = item.uri;
      const cleanPath = decodeURIComponent(item.uri.replace(/^file:\/\//i, ''));
      const prefix = favSet.has(item.uri) && !String(item.label).startsWith('★') ? '★ ' : '';
      opt.textContent = `${prefix}${item.label} — ${cleanPath}`;
      if (item.uri === state.activeRoot) opt.selected = true;
      select.appendChild(opt);
    }
  }

  async function setActiveRoot(uri) {
    setPreviewExpanded(false);
    state.activeRoot = uri || '';
    state.expanded = new Set(['']);
    state.recentCollapsed = new Set();
    state.dirCache.clear();
    state.recentData = null;
    state.selectedRel = '';
    state.selectedSet.clear();
    state.preview = null;
    state.diffData = null;
    state.searchResults = null;
    state.contentMatches = null;
    const searchInput = drawerEl?.querySelector('[data-fm="search"]');
    const clearBtn = drawerEl?.querySelector('[data-fm="search-clear"]');
    if (searchInput) searchInput.value = '';
    if (clearBtn) clearBtn.style.display = 'none';
    getPreviewEl()?.classList.add('hidden');
    drawerEl?.querySelector('.agy-fm-vsplit')?.classList.add('hidden');
    renderRootSelect();
    syncFavBtn();
    syncMultiBar();
    syncTabsUi();
    renderTree();
    if (!state.activeRoot) return;
    void rpc('panel.setRoot', { root: state.activeRoot }).catch(() => {});
    try {
      await Promise.all([loadDir(''), loadRecent().catch(() => null)]);
      renderTree();
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function loadJsonPage(lineOffset = 0) {
    if (!state.activeRoot || !state.preview) return;
    try {
      const page = await rpc('fs.previewJson', {
        root: state.activeRoot,
        path: state.preview.relPath,
        lineOffset: Math.max(0, lineOffset),
        lineLimit: 400
      });
      state.jsonPage = page;
      state.jsonFormatted = true;
      state.previewMode = 'code';
      renderPreview();
      const bodyEl = getPreviewEl()?.querySelector('.agy-fm-pbody');
      if (bodyEl) bodyEl.scrollTop = 0;
    } catch (err) {
      showToast(err.message || 'JSON 解析失败', true);
    }
  }

  async function loadMorePreviewBytes() {
    if (!state.activeRoot || !state.preview?.hasMoreBytes) return;
    try {
      const next = await rpc('fs.preview', {
        root: state.activeRoot,
        path: state.preview.relPath,
        offset: state.preview.nextOffset || 0
      });
      if (next.kind === 'text') {
        state.preview = {
          ...state.preview,
          lines: [...state.preview.lines, ...next.lines],
          lineCount: state.preview.lineCount + next.lines.length,
          text: state.preview.text + next.text,
          nextOffset: next.nextOffset,
          hasMoreBytes: next.hasMoreBytes,
          truncated: next.hasMoreBytes || state.preview.byteOffset > 0
        };
        state.visibleLineLimit += next.lines.length;
        renderPreview();
      }
    } catch (err) {
      showToast(err.message || '加载后续内容失败', true);
    }
  }

  function renderPreview() {
    const previewEl = getPreviewEl();
    if (!drawerEl || !previewEl || !state.preview) return;
    const p = state.preview;
    const titleIconEl = previewEl.querySelector('[data-fm="picon"]');
    const titleEl = previewEl.querySelector('.agy-fm-ptitle');
    const metaEl = previewEl.querySelector('[data-fm="pmeta"]');
    const mdBtn = previewEl.querySelector('[data-fm="md-toggle"]');
    const diffBtn = previewEl.querySelector('[data-fm="diff-toggle"]');
    const insertDiffBtn = previewEl.querySelector('[data-fm="insert-diff"]');
    const hlBtn = previewEl.querySelector('[data-fm="hl-toggle"]');
    const jsonBtn = previewEl.querySelector('[data-fm="json-toggle"]');
    const snipBtn = previewEl.querySelector('[data-fm="insert-snippet"]');
    const insBtn = previewEl.querySelector('[data-fm="insert-file"]');
    const hintEl = previewEl.querySelector('[data-fm="line-hint"]');
    const bodyEl = previewEl.querySelector('.agy-fm-pbody');

    titleIconEl.innerHTML = ui.entryIcon(p);
    titleEl.textContent = p.relPath;
    if (p.kind === 'text' && state.jsonFormatted && state.jsonPage) {
      metaEl.textContent = `${ui.formatSize(p.size)} · ${state.jsonPage.summary} · 共 ${state.jsonPage.totalLines} 行`;
    } else {
      metaEl.textContent = p.kind === 'text'
        ? `${ui.formatSize(p.size)} · ${p.lineCount} 行${p.hasMoreBytes ? '+' : ''}${p.truncated ? ' (分段)' : ''}`
        : ui.formatSize(p.size);
    }

    const isJson = p.kind === 'text' && /\.json$/i.test(p.name || '');
    mdBtn.style.display = p.kind === 'text' && p.isMarkdown ? 'inline-flex' : 'none';
    mdBtn.classList.toggle('active', state.previewMode === 'md');
    diffBtn.style.display = p.kind === 'text' ? 'inline-flex' : 'none';
    diffBtn.classList.toggle('active', state.previewMode === 'diff');
    insertDiffBtn.style.display = state.previewMode === 'diff' && state.diffData?.hasDiff ? 'inline-flex' : 'none';
    hlBtn.style.display = p.kind === 'text' && state.previewMode === 'code' ? 'inline-flex' : 'none';
    hlBtn.classList.toggle('active', state.syntaxHighlight);
    jsonBtn.style.display = isJson && state.previewMode === 'code' ? 'inline-flex' : 'none';
    jsonBtn.classList.toggle('active', state.jsonFormatted);

    const hasRange = p.kind === 'text' && state.previewMode === 'code' && state.lineStart !== null;
    snipBtn.style.display = hasRange ? 'inline-flex' : 'none';
    if (hasRange) {
      const s = Math.min(state.lineStart, state.lineEnd || state.lineStart);
      const e = Math.max(state.lineStart, state.lineEnd || state.lineStart);
      hintEl.textContent = s === e ? `L${s}` : `L${s}-L${e}`;
      insBtn.innerHTML = `${ui.toolbarIcon('insert', 12)}<span>插入引用 (L${s}${s === e ? '' : `-L${e}`})</span>`;
    } else {
      hintEl.textContent = state.previewMode === 'diff' ? 'Git Diff' : (p.kind === 'text' ? '点击行号选范围' : '');
      insBtn.innerHTML = `${ui.toolbarIcon('insert', 12)}<span>插入会话框</span>`;
    }

    if (state.previewMode === 'diff') {
      if (!state.diffData) {
        bodyEl.innerHTML = '<div class="agy-fm-empty">正在读取 Git Diff…</div>';
        return;
      }
      if (!state.diffData.ok || !state.diffData.hasDiff) {
        bodyEl.innerHTML = `<div class="agy-fm-empty">${ui.escapeHtml(state.diffData.reason || '当前文件无 Git Diff 改动')}</div>`;
        return;
      }
      bodyEl.innerHTML = '';
      bodyEl.appendChild(ui.renderDiffTable(state.diffData));
      return;
    }

    if (p.kind === 'image') {
      bodyEl.innerHTML = `<div class="agy-fm-img-wrap"><img alt="${ui.escapeHtml(p.name)}" src="data:${p.mimeType};base64,${p.base64}" /></div>`;
      return;
    }
    if (p.kind === 'binary') {
      bodyEl.innerHTML = `<div class="agy-fm-empty">二进制文件（${ui.formatSize(p.size)}），可直接插入到会话框</div>`;
      return;
    }
    if (p.kind === 'too-large') {
      bodyEl.innerHTML = `<div class="agy-fm-empty">文件超过预览限制（${ui.formatSize(p.size)}），仍可直接插入到会话框</div>`;
      return;
    }
    if (p.kind === 'text' && state.previewMode === 'md' && p.isMarkdown) {
      bodyEl.innerHTML = `<div class="agy-fm-md">${ui.renderSimpleMarkdown(p.text)}</div>`;
      return;
    }

    let lines = p.lines;
    let baseLineNum = 1;
    let isPagedJson = false;
    if (isJson && state.jsonFormatted && state.jsonPage) {
      lines = state.jsonPage.lines;
      baseLineNum = state.jsonPage.lineOffset + 1;
      isPagedJson = true;
    } else if (isJson && state.jsonFormatted && !p.truncated) {
      const formatted = ui.formatJsonText(p.text);
      if (formatted.ok) lines = formatted.lines;
    }

    const renderCount = isPagedJson ? lines.length : Math.min(lines.length, state.visibleLineLimit);
    const s = hasRange ? Math.min(state.lineStart, state.lineEnd || state.lineStart) : -1;
    const e = hasRange ? Math.max(state.lineStart, state.lineEnd || state.lineStart) : -1;
    const ext = (p.ext || '').toLowerCase();
    const table = document.createElement('table');
    table.className = 'agy-fm-code';
    const tbody = document.createElement('tbody');
    let targetRowEl = null;
    let hasOversizeLine = false;
    for (let idx = 0; idx < renderCount; idx++) {
      const lineText = lines[idx];
      const ln = baseLineNum + idx;
      const tr = document.createElement('tr');
      const isHl = ln >= s && ln <= e;
      tr.className = 'agy-fm-line' + (isHl ? ' hl' : '');
      if (state.targetLine && ln === state.targetLine) targetRowEl = tr;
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
      const tooLong = lineText.length > 1500;
      if (tooLong) hasOversizeLine = true;
      const clipped = lineText.length > 4000 ? `${lineText.slice(0, 4000)} … [单行过长已截断，共 ${lineText.length} 字符]` : lineText;
      if (state.syntaxHighlight && !tooLong) tdSrc.innerHTML = ui.highlightCodeLine(clipped, ext);
      else tdSrc.textContent = clipped || ' ';
      tr.append(tdLn, tdSrc);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    bodyEl.innerHTML = '';
    bodyEl.appendChild(table);

    if (isPagedJson || lines.length > renderCount || p.hasMoreBytes || (isJson && !state.jsonFormatted && (p.truncated || hasOversizeLine))) {
      const foot = document.createElement('div');
      foot.className = 'agy-fm-preview-foot';
      const info = document.createElement('span');
      const acts = document.createElement('div');
      acts.className = 'agy-fm-row';
      if (isPagedJson) {
        const endLn = baseLineNum + Math.max(0, lines.length - 1);
        info.textContent = `JSON 分页：L${baseLineNum}-L${endLn} / 共 ${state.jsonPage.totalLines} 行`;
        const prevBtn = document.createElement('button');
        prevBtn.type = 'button';
        prevBtn.className = 'agy-fm-btn xs';
        prevBtn.textContent = '上一页';
        prevBtn.disabled = !state.jsonPage.hasPrevLines;
        prevBtn.addEventListener('click', () => void loadJsonPage(state.jsonPage.lineOffset - 400));
        const nextBtn = document.createElement('button');
        nextBtn.type = 'button';
        nextBtn.className = 'agy-fm-btn xs primary';
        nextBtn.textContent = '下一页';
        nextBtn.disabled = !state.jsonPage.hasMoreLines;
        nextBtn.addEventListener('click', () => void loadJsonPage(state.jsonPage.lineOffset + 400));
        const rawBtn = document.createElement('button');
        rawBtn.type = 'button';
        rawBtn.className = 'agy-fm-btn xs';
        rawBtn.textContent = '退出格式化';
        rawBtn.addEventListener('click', () => { state.jsonFormatted = false; state.jsonPage = null; renderPreview(); });
        acts.append(prevBtn, nextBtn, rawBtn);
      } else {
        info.textContent = `已渲染 ${renderCount} / ${lines.length} 行` + (p.hasMoreBytes ? `（文件 ${ui.formatSize(p.size)}）` : '');
        if (lines.length > renderCount) {
          const moreLinesBtn = document.createElement('button');
          moreLinesBtn.type = 'button';
          moreLinesBtn.className = 'agy-fm-btn xs';
          moreLinesBtn.textContent = '展开下 400 行';
          moreLinesBtn.addEventListener('click', () => { state.visibleLineLimit += 400; renderPreview(); });
          acts.appendChild(moreLinesBtn);
        }
        if (p.hasMoreBytes) {
          const moreBytesBtn = document.createElement('button');
          moreBytesBtn.type = 'button';
          moreBytesBtn.className = 'agy-fm-btn xs';
          moreBytesBtn.textContent = '加载下一段 (+128KB)';
          moreBytesBtn.addEventListener('click', () => void loadMorePreviewBytes());
          acts.appendChild(moreBytesBtn);
        }
        if (isJson && (p.truncated || hasOversizeLine)) {
          const fmtLargeBtn = document.createElement('button');
          fmtLargeBtn.type = 'button';
          fmtLargeBtn.className = 'agy-fm-btn xs primary';
          fmtLargeBtn.textContent = '格式化大 JSON (分页)';
          fmtLargeBtn.addEventListener('click', () => void loadJsonPage(0));
          acts.appendChild(fmtLargeBtn);
        }
      }
      foot.append(info, acts);
      bodyEl.appendChild(foot);
    }
    if (targetRowEl) {
      state.targetLine = null;
      requestAnimationFrame(() => targetRowEl.scrollIntoView({ block: 'center', behavior: 'smooth' }));
    }
  }

  async function openPreview(relPath, targetLine = null, { mode = 'code' } = {}) {
    if (!state.activeRoot || !drawerEl) return;
    state.selectedRel = relPath;
    state.lineStart = targetLine || null;
    state.lineEnd = targetLine || null;
    state.targetLine = targetLine || null;
    state.visibleLineLimit = targetLine ? Math.max(400, targetLine + 100) : 400;
    state.previewMode = mode;
    state.diffData = null;
    state.jsonFormatted = false;
    state.jsonPage = null;
    state.mdRendered = false;
    renderTree();
    const previewEl = getPreviewEl();
    drawerEl.querySelector('.agy-fm-vsplit')?.classList.remove('hidden');
    previewEl?.classList.remove('hidden');
    if (previewEl) {
      previewEl.querySelector('.agy-fm-ptitle').textContent = relPath;
      previewEl.querySelector('[data-fm="pmeta"]').textContent = '加载中…';
      previewEl.querySelector('.agy-fm-pbody').innerHTML = '<div class="agy-fm-empty">正在读取文件…</div>';
    }
    try {
      const chunkBytes = (Number(state.options.previewChunkKB) || 128) * 1024;
      state.preview = await rpc('fs.preview', { root: state.activeRoot, path: relPath, maxTextBytes: chunkBytes });
      if (mode === 'diff') {
        state.diffData = await rpc('fs.diff', { root: state.activeRoot, path: relPath }).catch(err => ({ ok: false, reason: err.message }));
      }
      renderPreview();
    } catch (err) {
      if (previewEl) {
        previewEl.querySelector('.agy-fm-pbody').innerHTML = `<div class="agy-fm-empty">${ui.escapeHtml(err.message)}</div>`;
      }
    }
  }

  function syncTabsUi() {
    if (!drawerEl) return;
    const treeTab = drawerEl.querySelector('[data-fm="tab-tree"]');
    const recentTab = drawerEl.querySelector('[data-fm="tab-recent"]');
    const recentCnt = drawerEl.querySelector('[data-fm="recent-cnt"]');
    const recentBar = drawerEl.querySelector('[data-fm="recent-bar"]');
    const subGit = drawerEl.querySelector('[data-fm="sub-git"]');
    const subMtime = drawerEl.querySelector('[data-fm="sub-mtime"]');
    if (treeTab) treeTab.setAttribute('aria-selected', state.activeTab === 'tree' ? 'true' : 'false');
    if (recentTab) recentTab.setAttribute('aria-selected', state.activeTab === 'recent' ? 'true' : 'false');

    const rd = state.recentData;
    const gitCount = rd?.gitChanges?.length || 0;
    if (recentCnt) {
      recentCnt.textContent = String(gitCount);
      recentCnt.style.display = gitCount > 0 ? 'inline-flex' : 'none';
    }
    const mode = resolveRecentMode();
    if (recentBar) {
      recentBar.classList.toggle('show', state.activeTab === 'recent');
    }
    if (subGit) {
      subGit.style.display = rd?.isGitRepo ? 'inline-flex' : 'none';
      subGit.setAttribute('aria-pressed', mode === 'git' ? 'true' : 'false');
      subGit.textContent = `Git 变动 (${gitCount})`;
    }
    if (subMtime) {
      subMtime.setAttribute('aria-pressed', mode === 'mtime' ? 'true' : 'false');
    }
  }

  function resolveRecentMode() {
    const rd = state.recentData;
    if (state.recentSub === 'git' && rd?.isGitRepo) return 'git';
    if (state.recentSub === 'mtime') return 'mtime';
    if (rd?.isGitRepo && rd.gitChanges?.length > 0) return 'git';
    return 'mtime';
  }

  function createTreeRow(entry, depth, isSearch, isRecentMode = false) {
    const row = document.createElement('div');
    const isExp = Boolean(
      entry.isDirectory && !isSearch && (
        isRecentMode ? !state.recentCollapsed.has(entry.relPath) : state.expanded.has(entry.relPath)
      )
    );
    row.className = 'agy-fm-node' + (entry.isDirectory ? ' dir' : '') + (entry.deleted ? ' deleted' : '') + (state.selectedRel === entry.relPath ? ' selected' : '');
    row.style.paddingLeft = `${4 + depth * 14}px`;
    row.title = entry.isDirectory
      ? (entry.isRoot ? (entry.path || entry.name) : entry.relPath)
      : `${entry.relPath}${entry.statusLabel ? ` · ${entry.statusLabel}` : ''} (${ui.formatSize(entry.size)})`;

    if (state.multiMode && !entry.deleted && !entry.isRoot) {
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.className = 'agy-fm-chk';
      chk.checked = state.selectedSet.has(entry.relPath);
      chk.addEventListener('click', ev => {
        ev.stopPropagation();
        if (chk.checked) state.selectedSet.add(entry.relPath);
        else state.selectedSet.delete(entry.relPath);
        syncMultiBar();
      });
      row.appendChild(chk);
    }

    const caret = document.createElement('span');
    caret.className = 'agy-fm-caret';
    if (entry.isDirectory && !isSearch) {
      caret.innerHTML = ui.toolbarIcon('caret', 8);
      if (isExp) caret.setAttribute('data-open', 'true');
    }
    row.appendChild(caret);

    const icon = document.createElement('span');
    icon.className = 'agy-fm-ico';
    icon.innerHTML = ui.entryIcon(entry, isExp);
    row.appendChild(icon);

    const name = document.createElement('span');
    name.className = 'agy-fm-name';
    name.textContent = isSearch ? entry.relPath : entry.name;
    row.appendChild(name);

    if (!entry.isDirectory && entry.status) {
      const stBadge = document.createElement('span');
      stBadge.className = 'agy-fm-status';
      stBadge.setAttribute('data-s', entry.status);
      stBadge.textContent = entry.status;
      row.appendChild(stBadge);
    }

    const actions = document.createElement('span');
    actions.className = 'agy-fm-actions';

    if (!entry.deleted) {
      if (!entry.isDirectory && (isRecentMode || entry.status)) {
        const diffBtn = document.createElement('button');
        diffBtn.type = 'button';
        diffBtn.className = 'agy-fm-btn icon-xs';
        diffBtn.title = '查看 Git Diff';
        diffBtn.innerHTML = ui.toolbarIcon('diff', 11);
        diffBtn.addEventListener('click', ev => {
          ev.stopPropagation();
          void openPreview(entry.relPath, null, { mode: 'diff' });
        });
        actions.appendChild(diffBtn);
      }

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'agy-fm-btn icon-xs';
      copyBtn.title = '复制 @相对路径';
      copyBtn.innerHTML = ui.toolbarIcon('copy', 11);
      copyBtn.addEventListener('click', async ev => {
        ev.stopPropagation();
        try {
          const ref = refLabelFor(entry);
          await navigator.clipboard.writeText(ref);
          showToast(`已复制 ${ref}`);
        } catch {}
      });
      actions.appendChild(copyBtn);

      const insertBtn = document.createElement('button');
      insertBtn.type = 'button';
      insertBtn.className = 'agy-fm-btn xs primary';
      insertBtn.innerHTML = `${ui.toolbarIcon('insert', 10)}<span>插入</span>`;
      insertBtn.title = '插入到当前会话输入框';
      insertBtn.addEventListener('click', ev => {
        ev.stopPropagation();
        void insertEntry(entry.relPath);
      });
      actions.appendChild(insertBtn);
    }

    const moreBtn = document.createElement('button');
    moreBtn.type = 'button';
    moreBtn.className = 'agy-fm-btn icon-xs';
    moreBtn.title = '更多操作（复制 / Diff / 打开 / 重命名 / 删除）';
    moreBtn.innerHTML = ui.toolbarIcon('more', 12);
    moreBtn.addEventListener('click', ev => {
      ev.stopPropagation();
      const rect = moreBtn.getBoundingClientRect();
      showRowContextMenu(rect.right, rect.bottom + 4, entry);
    });
    actions.appendChild(moreBtn);
    row.appendChild(actions);

    row.addEventListener('contextmenu', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      showRowContextMenu(ev.clientX, ev.clientY, entry);
    });

    row.addEventListener('click', async ev => {
      closeContextMenu();
      if ((ev.metaKey || ev.ctrlKey) && !entry.deleted && !entry.isRoot) {
        state.multiMode = true;
        if (state.selectedSet.has(entry.relPath)) state.selectedSet.delete(entry.relPath);
        else state.selectedSet.add(entry.relPath);
        syncMultiBar();
        renderTree();
        return;
      }
      if (entry.isDirectory) {
        if (isRecentMode) {
          if (state.recentCollapsed.has(entry.relPath)) state.recentCollapsed.delete(entry.relPath);
          else state.recentCollapsed.add(entry.relPath);
          renderTree();
          return;
        }
        if (isSearch) {
          state.searchResults = null;
          state.contentMatches = null;
          const si = drawerEl?.querySelector('[data-fm="search"]');
          const cb = drawerEl?.querySelector('[data-fm="search-clear"]');
          if (si) si.value = '';
          if (cb) cb.style.display = 'none';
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
      } else if (entry.deleted) {
        showToast('该文件已在工作区删除，无法预览或插入', true);
      } else {
        void openPreview(entry.relPath);
      }
    });
    return row;
  }

  function createContentMatchRow(match) {
    const row = document.createElement('div');
    row.className = 'agy-fm-match-row';
    row.title = `${match.relPath}:${match.line}`;
    row.innerHTML = `<div class="agy-fm-match-head"><span class="agy-fm-match-path">${ui.escapeHtml(match.relPath)}</span><span class="agy-fm-match-ln">L${match.line}</span></div><div class="agy-fm-match-code">${ui.escapeHtml(match.text)}</div>`;
    row.addEventListener('click', () => {
      void openPreview(match.relPath, match.line);
    });
    row.addEventListener('contextmenu', ev => {
      ev.preventDefault();
      showRowContextMenu(ev.clientX, ev.clientY, {
        name: match.name,
        relPath: match.relPath,
        path: match.path,
        uri: match.uri,
        isDirectory: false
      });
    });
    return row;
  }

  function renderTree() {
    const pane = drawerEl?.querySelector('.agy-fm-tree');
    const badge = drawerEl?.querySelector('[data-fm="count-badge"]');
    if (!pane) return;
    pane.innerHTML = '';
    syncTabsUi();
    syncMultiBar();
    if (!state.activeRoot) {
      if (badge) badge.textContent = '0';
      pane.innerHTML = '<div class="agy-fm-empty">未检测到工作区，可点击右上角目录按钮打开任意本地文件夹。</div>';
      return;
    }
    if (state.searchMode === 'content' && state.contentMatches !== null) {
      if (badge) badge.textContent = String(state.contentMatches.length);
      if (!state.contentMatches.length) {
        pane.innerHTML = '<div class="agy-fm-empty">未在工作区文件中搜索到匹配内容</div>';
        return;
      }
      const frag = document.createDocumentFragment();
      for (const m of state.contentMatches) frag.appendChild(createContentMatchRow(m));
      pane.appendChild(frag);
      return;
    }
    if (state.searchResults !== null) {
      if (badge) badge.textContent = String(state.searchResults.length);
      if (!state.searchResults.length) {
        pane.innerHTML = '<div class="agy-fm-empty">没有匹配的文件或文件夹</div>';
        return;
      }
      const frag = document.createDocumentFragment();
      for (const item of state.searchResults) frag.appendChild(createTreeRow(item, 0, true, false));
      pane.appendChild(frag);
      return;
    }
    if (state.activeTab === 'recent') {
      const rd = state.recentData;
      if (!rd) {
        if (badge) badge.textContent = '…';
        pane.innerHTML = '<div class="agy-fm-empty">正在扫描最近变动…</div>';
        return;
      }
      const mode = resolveRecentMode();
      const rawItems = mode === 'git' ? (rd.gitChanges || []) : (rd.recentFiles || []);
      if (badge) badge.textContent = String(rawItems.length);
      if (!rawItems.length) {
        pane.innerHTML = `<div class="agy-fm-empty">${mode === 'git' ? '当前 Git 工作区无未提交变动，可切换到「最近修改」查看近期文件。' : '未找到最近修改的文件。'}</div>`;
        return;
      }
      const treeNodes = ui.buildChangeTree(rawItems);
      const frag = document.createDocumentFragment();
      const rootNode = currentRootEntry();
      frag.appendChild(createTreeRow(rootNode, 0, false, true));
      function walkRecent(nodes, depth) {
        for (const node of nodes) {
          frag.appendChild(createTreeRow(node, depth, false, true));
          if (node.isDirectory && !state.recentCollapsed.has(node.relPath) && Array.isArray(node.list)) {
            walkRecent(node.list, depth + 1);
          }
        }
      }
      if (!state.recentCollapsed.has('')) {
        walkRecent(treeNodes, 1);
      }
      pane.appendChild(frag);
      return;
    }
    const rootItems = state.dirCache.get('');
    if (!rootItems) {
      if (badge) badge.textContent = '…';
      pane.innerHTML = '<div class="agy-fm-empty">正在读取目录…</div>';
      return;
    }
    if (badge) badge.textContent = String(rootItems.length);
    const frag = document.createDocumentFragment();
    const rootNode = currentRootEntry();
    frag.appendChild(createTreeRow(rootNode, 0, false, false));
    function walk(rel, depth) {
      for (const item of state.dirCache.get(rel) || []) {
        frag.appendChild(createTreeRow(item, depth, false, false));
        if (item.isDirectory && state.expanded.has(item.relPath)) walk(item.relPath, depth + 1);
      }
    }
    if (state.expanded.has('')) {
      walk('', 1);
    }
    pane.appendChild(frag);
  }

  function ensureDrawer() {
    if (drawerEl && drawerEl.isConnected) return drawerEl;
    drawerEl = document.createElement('div');
    drawerEl.className = 'agy-fm-surface';
    drawerEl.setAttribute('data-agy-file-manager-root', 'drawer');
    drawerEl.setAttribute('data-testid', 'agy-file-manager-drawer');
    drawerEl.innerHTML = `
      <div class="agy-fm-resizer" title="拖拽调整宽度"></div>
      <div class="agy-fm-head">
        <span class="agy-fm-title">${ui.brandIcon(18)}<span>文件树</span><span class="agy-fm-badge" data-fm="count-badge">0</span></span>
        <div class="agy-fm-ws-actions">
          <button type="button" class="agy-fm-btn icon-sm" data-fm="ws-copy-abs" title="复制项目绝对路径">${ui.toolbarIcon('copy', 12)}</button>
          <button type="button" class="agy-fm-btn icon-sm" data-fm="ws-finder" title="在访达中显示项目">${ui.toolbarIcon('finder', 13)}</button>
          <button type="button" class="agy-fm-btn icon-sm" data-fm="ws-vscode" title="在 VS Code 中打开项目">${ui.toolbarIcon('vscode', 13)}</button>
          <button type="button" class="agy-fm-btn icon-sm" data-fm="ws-ide" title="在 Antigravity IDE 中打开项目">${ui.toolbarIcon('antigravity-ide', 13)}</button>
          <button type="button" class="agy-fm-btn icon-sm" data-fm="ws-term" title="在终端中打开项目">${ui.toolbarIcon('terminal', 13)}</button>
          <button type="button" class="agy-fm-btn icon-sm" data-fm="open-settings" title="文件树设置">${ui.toolbarIcon('settings', 13)}</button>
          <button type="button" class="agy-fm-btn icon-sm" data-fm="close" title="关闭面板">${ui.toolbarIcon('close', 14)}</button>
        </div>
      </div>
      <div class="agy-fm-toolbar">
        <div class="agy-fm-row">
          <select class="agy-fm-select" title="选择项目或工作区"></select>
          <button type="button" class="agy-fm-btn icon-only" data-fm="fav-btn" title="收藏当前工作区">${ui.toolbarIcon('star', 14)}</button>
          <button type="button" class="agy-fm-btn icon-only" data-fm="new-file-btn" title="在根目录新建文件">${ui.toolbarIcon('file-plus', 14)}</button>
          <button type="button" class="agy-fm-btn icon-only" data-fm="new-folder-btn" title="在根目录新建文件夹">${ui.toolbarIcon('folder-plus', 14)}</button>
          <button type="button" class="agy-fm-btn icon-only" data-fm="dir-btn" title="打开任意本地目录">${ui.toolbarIcon('folder-open', 14)}</button>
          <button type="button" class="agy-fm-btn icon-only" data-fm="hidden-btn" title="显示/隐藏 .* 文件" style="font-family:var(--fm-mono);font-size:11px">.*</button>
          <button type="button" class="agy-fm-btn icon-only" data-fm="refresh-btn" title="刷新目录树">${ui.toolbarIcon('refresh', 14)}</button>
        </div>
        <div class="agy-fm-row" data-fm="custom-row" style="display:none">
          <input type="text" class="agy-fm-input" data-fm="custom-input" placeholder="输入本地文件夹路径，例如 /Users/..." />
          <button type="button" class="agy-fm-btn primary" data-fm="apply-root">打开</button>
        </div>
        <div class="agy-fm-tabs-row">
          <div class="agy-fm-tabs" role="tablist">
            <button type="button" class="agy-fm-tab" role="tab" data-fm="tab-tree" aria-selected="true">文件树</button>
            <button type="button" class="agy-fm-tab" role="tab" data-fm="tab-recent" aria-selected="false"><span>最近变动</span><span class="agy-fm-tab-cnt" data-fm="recent-cnt" style="display:none">0</span></button>
          </div>
          <button type="button" class="agy-fm-btn sm" data-fm="multi-btn" title="开启多选以批量插入（也可 Cmd/Ctrl+点击）">${ui.toolbarIcon('check-square', 12)}<span>多选</span></button>
        </div>
        <div class="agy-fm-row">
          <div class="agy-fm-search-wrap">
            <span class="agy-fm-search-ico">${ui.toolbarIcon('search', 12)}</span>
            <input type="text" class="agy-fm-input" data-fm="search" placeholder="搜索文件名…" />
            <button type="button" class="agy-fm-search-clear" data-fm="search-clear" title="清空搜索">${ui.toolbarIcon('close', 11)}</button>
          </div>
          <div class="agy-fm-tabs" role="group" title="切换按文件名或按文件内容搜索">
            <button type="button" class="agy-fm-tab" data-fm="smode-name" aria-selected="true">文件名</button>
            <button type="button" class="agy-fm-tab" data-fm="smode-content" aria-selected="false">内容</button>
          </div>
        </div>
      </div>
      <div class="agy-fm-recent-bar" data-fm="recent-bar">
        <div class="agy-fm-subtabs">
          <button type="button" class="agy-fm-subtab" data-fm="sub-git" aria-pressed="true">Git 变动</button>
          <button type="button" class="agy-fm-subtab" data-fm="sub-mtime" aria-pressed="false">最近修改</button>
        </div>
        <span>右键行可看 Diff / 操作</span>
      </div>
      <div class="agy-fm-split">
        <div class="agy-fm-tree"></div>
        <div class="agy-fm-batch-bar" data-fm="batch-bar">
          <span class="agy-fm-meta" data-fm="batch-count">已选 0 项</span>
          <div class="agy-fm-row">
            <button type="button" class="agy-fm-btn xs primary" data-fm="batch-insert">批量插入</button>
            <button type="button" class="agy-fm-btn xs" data-fm="batch-copy-files">拷贝文件</button>
            <button type="button" class="agy-fm-btn xs" data-fm="batch-copy">复制 @</button>
            <button type="button" class="agy-fm-btn xs" data-fm="batch-clear">清空</button>
          </div>
        </div>
        <div class="agy-fm-vsplit hidden" title="拖拽调整预览区高度"></div>
        <div class="agy-fm-preview hidden">
          <div class="agy-fm-phead">
            <span class="agy-fm-ptitle-wrap">
              <span class="agy-fm-ico" data-fm="picon"></span>
              <span class="agy-fm-ptitle"></span>
            </span>
            <span class="agy-fm-badge" data-fm="pmeta"></span>
            <button type="button" class="agy-fm-btn icon-sm" data-fm="locate-tree" title="在文件树中定位">${ui.toolbarIcon('locate', 13)}</button>
            <button type="button" class="agy-fm-btn icon-sm" data-fm="expand-preview" title="放大窗口查看">${ui.toolbarIcon('maximize', 13)}</button>
            <button type="button" class="agy-fm-btn icon-sm" data-fm="close-preview" title="收起预览">${ui.toolbarIcon('close', 13)}</button>
          </div>
          <div class="agy-fm-pbar">
            <button type="button" class="agy-fm-btn sm primary" data-fm="insert-file">${ui.toolbarIcon('insert', 12)}<span>插入会话框</span></button>
            <button type="button" class="agy-fm-btn sm" data-fm="insert-snippet" style="display:none">插入选中代码</button>
            <button type="button" class="agy-fm-btn sm" data-fm="diff-toggle" style="display:none">${ui.toolbarIcon('diff', 12)}<span>Diff</span></button>
            <button type="button" class="agy-fm-btn sm primary" data-fm="insert-diff" style="display:none">${ui.toolbarIcon('insert', 12)}<span>插入 Diff</span></button>
            <button type="button" class="agy-fm-btn sm" data-fm="md-toggle" style="display:none">${ui.toolbarIcon('eye', 12)}<span>渲染</span></button>
            <button type="button" class="agy-fm-btn sm" data-fm="hl-toggle" style="display:none">高亮</button>
            <button type="button" class="agy-fm-btn sm" data-fm="json-toggle" style="display:none">格式化</button>
            <button type="button" class="agy-fm-btn sm" data-fm="copy-path" title="复制绝对路径">${ui.toolbarIcon('copy', 12)}<span>路径</span></button>
            <button type="button" class="agy-fm-btn icon-sm" data-fm="copy-clipboard" title="拷贝文件到系统剪贴板">${ui.toolbarIcon('duplicate', 13)}</button>
            <button type="button" class="agy-fm-btn icon-sm" data-fm="open-finder" title="在访达中显示">${ui.toolbarIcon('finder', 13)}</button>
            <button type="button" class="agy-fm-btn icon-sm" data-fm="open-vscode" title="在 VS Code 中打开">${ui.toolbarIcon('vscode', 13)}</button>
            <button type="button" class="agy-fm-btn icon-sm" data-fm="open-ide" title="在 Antigravity IDE 中打开">${ui.toolbarIcon('antigravity-ide', 13)}</button>
            <button type="button" class="agy-fm-btn icon-sm" data-fm="open-term" title="在终端中打开所在目录">${ui.toolbarIcon('terminal', 13)}</button>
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

    const vsplit = drawerEl.querySelector('.agy-fm-vsplit');
    vsplit.addEventListener('pointerdown', ev => {
      ev.preventDefault();
      const previewEl = drawerEl.querySelector('.agy-fm-preview');
      const splitEl = drawerEl.querySelector('.agy-fm-split');
      if (!previewEl || !splitEl) return;
      const startY = ev.clientY;
      const startH = previewEl.getBoundingClientRect().height;
      const maxH = Math.max(160, splitEl.getBoundingClientRect().height - 120);
      vsplit.setAttribute('data-dragging', 'true');
      const onMove = moveEv => {
        const nextH = Math.max(130, Math.min(maxH, Math.round(startH + (startY - moveEv.clientY))));
        previewEl.style.flex = `0 0 ${nextH}px`;
      };
      const onUp = () => {
        vsplit.removeAttribute('data-dragging');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });

    drawerEl.querySelector('[data-fm="ws-copy-abs"]').addEventListener('click', () => void copyAbsPath(''));
    drawerEl.querySelector('[data-fm="ws-finder"]').addEventListener('click', () => void openInApp('', 'finder'));
    drawerEl.querySelector('[data-fm="ws-vscode"]').addEventListener('click', () => void openInApp('', 'vscode'));
    drawerEl.querySelector('[data-fm="ws-ide"]').addEventListener('click', () => void openInApp('', 'antigravity-ide'));
    drawerEl.querySelector('[data-fm="ws-term"]').addEventListener('click', () => void openInApp('', 'terminal'));
    drawerEl.querySelector('[data-fm="open-settings"]').addEventListener('click', () => void openSettingsModal());
    drawerEl.querySelector('[data-fm="fav-btn"]').addEventListener('click', () => void toggleCurrentFavorite());
    drawerEl.querySelector('[data-fm="new-file-btn"]').addEventListener('click', () => void promptNewEntry('', false));
    drawerEl.querySelector('[data-fm="new-folder-btn"]').addEventListener('click', () => void promptNewEntry('', true));

    drawerEl.querySelector('[data-fm="multi-btn"]').addEventListener('click', () => {
      state.multiMode = !state.multiMode;
      if (!state.multiMode) state.selectedSet.clear();
      syncMultiBar();
      renderTree();
    });
    drawerEl.querySelector('[data-fm="batch-insert"]').addEventListener('click', () => void batchInsert());
    drawerEl.querySelector('[data-fm="batch-copy-files"]').addEventListener('click', () => void batchCopyFiles());
    drawerEl.querySelector('[data-fm="batch-copy"]').addEventListener('click', () => void batchCopyRefs());
    drawerEl.querySelector('[data-fm="batch-clear"]').addEventListener('click', () => {
      state.selectedSet.clear();
      state.multiMode = false;
      syncMultiBar();
      renderTree();
    });

    drawerEl.querySelector('[data-fm="tab-tree"]').addEventListener('click', () => {
      state.activeTab = 'tree';
      renderTree();
    });
    drawerEl.querySelector('[data-fm="tab-recent"]').addEventListener('click', async () => {
      state.activeTab = 'recent';
      renderTree();
      try {
        await loadRecent();
        renderTree();
      } catch (err) {
        showToast(err.message, true);
      }
    });
    drawerEl.querySelector('[data-fm="sub-git"]').addEventListener('click', () => {
      state.recentSub = 'git';
      renderTree();
    });
    drawerEl.querySelector('[data-fm="sub-mtime"]').addEventListener('click', () => {
      state.recentSub = 'mtime';
      renderTree();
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
      await loadRecent().catch(() => null);
      renderTree();
    });
    drawerEl.querySelector('[data-fm="refresh-btn"]').addEventListener('click', async () => {
      refreshRootsList();
      state.dirCache.clear();
      for (const dir of state.expanded) { try { await loadDir(dir); } catch {} }
      await loadRecent().catch(() => null);
      renderTree();
      if (state.selectedRel) void openPreview(state.selectedRel);
    });

    const searchInput = drawerEl.querySelector('[data-fm="search"]');
    const searchClear = drawerEl.querySelector('[data-fm="search-clear"]');
    const smodeNameBtn = drawerEl.querySelector('[data-fm="smode-name"]');
    const smodeContentBtn = drawerEl.querySelector('[data-fm="smode-content"]');
    let searchTimer = null;
    const runSearch = async () => {
      const q = searchInput.value.trim();
      searchClear.style.display = q ? 'inline-flex' : 'none';
      clearTimeout(searchTimer);
      if (!q) {
        state.searchResults = null;
        state.contentMatches = null;
        renderTree();
        return;
      }
      searchTimer = setTimeout(async () => {
        if (!state.activeRoot) return;
        try {
          if (state.searchMode === 'content') {
            const res = await rpc('fs.searchContent', { root: state.activeRoot, q, hidden: state.showHidden });
            state.searchResults = null;
            state.contentMatches = res.matches || [];
          } else {
            const res = await rpc('fs.search', { root: state.activeRoot, q, hidden: state.showHidden });
            state.contentMatches = null;
            state.searchResults = res.results || [];
          }
          renderTree();
        } catch (err) {
          showToast(err.message, true);
        }
      }, 180);
    };
    const setSearchMode = mode => {
      state.searchMode = mode;
      smodeNameBtn.setAttribute('aria-selected', mode === 'name' ? 'true' : 'false');
      smodeContentBtn.setAttribute('aria-selected', mode === 'content' ? 'true' : 'false');
      searchInput.placeholder = mode === 'content' ? '搜索文件内容…' : '搜索文件名…';
      void runSearch();
    };
    smodeNameBtn.addEventListener('click', () => setSearchMode('name'));
    smodeContentBtn.addEventListener('click', () => setSearchMode('content'));
    searchInput.addEventListener('input', () => void runSearch());
    searchClear.addEventListener('click', () => {
      searchInput.value = '';
      searchClear.style.display = 'none';
      state.searchResults = null;
      state.contentMatches = null;
      renderTree();
    });

    drawerEl.querySelector('[data-fm="locate-tree"]').addEventListener('click', () => {
      if (state.preview?.relPath) {
        setPreviewExpanded(false);
        void locateInTree(state.preview.relPath);
      }
    });
    drawerEl.querySelector('[data-fm="expand-preview"]').addEventListener('click', () => {
      setPreviewExpanded(!state.previewExpanded);
    });
    drawerEl.querySelector('[data-fm="close-preview"]').addEventListener('click', () => {
      setPreviewExpanded(false);
      getPreviewEl()?.classList.add('hidden');
      drawerEl.querySelector('.agy-fm-vsplit')?.classList.add('hidden');
    });
    drawerEl.querySelector('[data-fm="diff-toggle"]').addEventListener('click', async () => {
      if (!state.preview) return;
      if (state.previewMode === 'diff') {
        state.previewMode = 'code';
        renderPreview();
        return;
      }
      state.previewMode = 'diff';
      state.diffData = null;
      renderPreview();
      try {
        state.diffData = await rpc('fs.diff', { root: state.activeRoot, path: state.preview.relPath });
        renderPreview();
      } catch (err) {
        state.diffData = { ok: false, reason: err.message };
        renderPreview();
      }
    });
    drawerEl.querySelector('[data-fm="insert-diff"]').addEventListener('click', () => {
      if (!state.preview) return;
      void insertDiffEntry(state.preview.relPath);
    });
    drawerEl.querySelector('[data-fm="md-toggle"]').addEventListener('click', () => {
      state.mdRendered = !state.mdRendered;
      state.previewMode = state.mdRendered ? 'md' : 'code';
      renderPreview();
    });
    drawerEl.querySelector('[data-fm="hl-toggle"]').addEventListener('click', () => {
      state.syntaxHighlight = !state.syntaxHighlight;
      renderPreview();
    });
    drawerEl.querySelector('[data-fm="json-toggle"]').addEventListener('click', () => {
      if (!state.preview) return;
      if (state.jsonFormatted) {
        state.jsonFormatted = false;
        state.jsonPage = null;
        renderPreview();
        return;
      }
      if (state.preview.truncated) {
        void loadJsonPage(0);
      } else {
        state.jsonFormatted = true;
        renderPreview();
      }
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
        showToast(`已复制绝对路径：${state.preview.path}`);
      } catch (err) {
        showToast(`复制失败：${err.message}`, true);
      }
    });
    drawerEl.querySelector('[data-fm="copy-clipboard"]').addEventListener('click', () => {
      if (!state.preview) return;
      void copyToSystemClipboard(state.preview.relPath);
    });
    drawerEl.querySelector('[data-fm="open-finder"]').addEventListener('click', () => {
      if (!state.preview) return;
      void openInApp(state.preview.relPath, 'finder');
    });
    drawerEl.querySelector('[data-fm="open-vscode"]').addEventListener('click', () => {
      if (!state.preview) return;
      const line = state.lineStart !== null ? Math.min(state.lineStart, state.lineEnd || state.lineStart) : null;
      void openInApp(state.preview.relPath, 'vscode', line);
    });
    drawerEl.querySelector('[data-fm="open-ide"]').addEventListener('click', () => {
      if (!state.preview) return;
      const line = state.lineStart !== null ? Math.min(state.lineStart, state.lineEnd || state.lineStart) : null;
      void openInApp(state.preview.relPath, 'antigravity-ide', line);
    });
    drawerEl.querySelector('[data-fm="open-term"]').addEventListener('click', () => {
      if (!state.preview) return;
      void openInApp(state.preview.relPath, 'terminal');
    });

    return drawerEl;
  }

  function mountDrawer() {
    if (!state.open) return;
    const el = ensureDrawer();
    const auxSplit = document.querySelector('[data-testid="aux-pane-split"]');
    if (auxSplit && auxSplit.offsetWidth > 0) {
      if (el.parentElement !== auxSplit) auxSplit.appendChild(el);
      if (el.getAttribute('data-mode') !== 'split') el.setAttribute('data-mode', 'split');
      const w = `${state.width}px`;
      if (el.style.flex !== `0 0 ${w}`) el.style.flex = `0 0 ${w}`;
      if (el.style.width !== w) el.style.width = w;
    } else {
      if (el.parentElement !== document.body) document.body.appendChild(el);
      if (el.getAttribute('data-mode') !== 'overlay') el.setAttribute('data-mode', 'overlay');
      if (el.style.flex) el.style.flex = '';
      const w = `${state.width}px`;
      if (el.style.width !== w) el.style.width = w;
    }
    syncTitlebarBtnState();
  }

  async function openDrawer({ rootUri = '' } = {}) {
    state.open = true;
    mountDrawer();
    void loadIconTheme();
    await loadSettings({ applyDefaults: !state.activeRoot });
    refreshRootsList();
    const convWs = currentConversationWorkspace();
    if (rootUri) {
      lastFollowedWs = rootUri;
      await setActiveRoot(rootUri);
    } else if (convWs && (convWs !== lastFollowedWs || !state.activeRoot)) {
      lastFollowedWs = convWs;
      await setActiveRoot(convWs);
    } else if (state.activeRoot && !state.dirCache.has('')) {
      await setActiveRoot(state.activeRoot);
    } else if (!state.activeRoot && state.roots.length) {
      await setActiveRoot(state.roots[0].uri);
    } else {
      renderTree();
    }
  }

  function closeDrawer() {
    setPreviewExpanded(false);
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
    titlebarBtn.innerHTML = `${ui.brandIcon(15)}<span>文件树</span>`;
    titlebarBtn.addEventListener('click', () => {
      if (state.open) closeDrawer();
      else void openDrawer();
    });
    anchor.parentElement.insertBefore(titlebarBtn, anchor);
    syncTitlebarBtnState();
  }

  function isHorizontalSidebarRow(element) {
    const style = globalThis.getComputedStyle?.(element);
    if (style) return /^(inline-)?flex$/.test(style.display) && /^row(-reverse)?$/.test(style.flexDirection);
    const classes = typeof element.className === 'string' ? element.className.split(/\s+/) : [];
    return classes.includes('group/plugin-row') ||
      (classes.some(name => /^(inline-)?flex$/.test(name)) && !classes.some(name => /^flex-col(-reverse)?$/.test(name)));
  }

  function resolveSidebarSettingsTarget() {
    const navSelector = '[data-testid="sidebar-navigation-items"]';
    const customizations = document.querySelector('a[href="/customizations"]');
    const navContainer = customizations?.closest?.(navSelector) || document.querySelector(navSelector);
    if (customizations && navContainer) {
      for (let anchor = customizations; anchor?.parentElement; anchor = anchor.parentElement) {
        if (anchor.parentElement === navContainer) {
          return { parent: navContainer, before: anchor, anchorLink: customizations };
        }
      }
    }
    if (customizations?.parentElement) {
      let anchor = customizations;
      // 跳过外层横向 flex 行容器，避免把独立入口按钮并排挤进「插件」行内
      let row = anchor.parentElement;
      while (
        row?.parentElement &&
        row.parentElement !== document.body &&
        row.parentElement !== document.documentElement &&
        isHorizontalSidebarRow(row)
      ) {
        anchor = row;
        row = anchor.parentElement;
      }
      return { parent: anchor.parentElement, before: anchor, anchorLink: customizations };
    }
    return navContainer ? { parent: navContainer, before: null, anchorLink: null } : null;
  }

  function mountSidebarSettingsEntry() {
    const target = resolveSidebarSettingsTarget();
    if (!target?.parent) return;
    if (
      sidebarSettingsBtn &&
      sidebarSettingsBtn.isConnected &&
      sidebarSettingsBtn.parentElement === target.parent &&
      (target.before ? sidebarSettingsBtn.nextElementSibling === target.before : sidebarSettingsBtn.nextElementSibling === null)
    ) {
      return;
    }
    sidebarSettingsBtn?.remove();
    const anchorLink = target.anchorLink;
    const isEnglish = Boolean(anchorLink && /customizations/i.test(anchorLink.textContent || '') && !/自定义/.test(anchorLink.textContent || ''));
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('data-agy-file-manager-root', 'sidebar-settings');
    btn.setAttribute('data-testid', 'agy-file-manager-settings-trigger');
    btn.className = 'flex w-full items-center justify-start h-8 min-w-0 gap-1.5 px-2 py-1 rounded-lg text-secondary-foreground hover:bg-sidebar-muted transition-colors duration-150';
    btn.style.cssText = 'border:0;background:transparent;font:inherit;cursor:pointer;text-align:left;';
    btn.title = isEnglish ? 'Agy File Manager Settings' : '文件树设置 (Agy File Manager)';
    btn.innerHTML = `<span class="shrink-0 inline-flex items-center justify-center opacity-80">${ui.toolbarIcon('folder-tree', 16)}</span><span class="truncate">${isEnglish ? 'File Tree Settings' : '文件树设置'}</span>`;
    btn.addEventListener('click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      void openSettingsModal();
    });
    if (target.before && target.before.parentElement === target.parent) {
      target.parent.insertBefore(btn, target.before);
    } else {
      target.parent.appendChild(btn);
    }
    sidebarSettingsBtn = btn;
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
      itemBtn.innerHTML = `${ui.brandIcon(15)}<span>${isEnglish ? 'Open in File Tree' : '在文件树中打开'}</span>`;
      itemBtn.addEventListener('click', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        void openDrawer({ rootUri: proj.uri });
      });

      const tagBtn = document.createElement('button');
      tagBtn.type = 'button';
      tagBtn.setAttribute('role', 'menuitem');
      tagBtn.setAttribute('data-agy-file-manager-root', 'project-menu-tags');
      tagBtn.setAttribute('data-testid', 'agy-file-manager-project-tags');
      tagBtn.className = 'agy-fm-project-menu-btn';
      tagBtn.style.cssText = 'display:flex;align-items:center;gap:8px;width:100%;padding:6px 10px;border:0;border-radius:6px;background:transparent;color:var(--foreground);font:inherit;font-size:13px;line-height:18px;text-align:left;cursor:pointer;white-space:nowrap;';
      tagBtn.innerHTML = `${ui.toolbarIcon('tag', 15)}<span>${isEnglish ? 'Edit Tags' : '编辑标签'}</span>`;
      tagBtn.addEventListener('mouseenter', () => { tagBtn.style.background = 'var(--secondary,rgba(120,120,140,.14))'; });
      tagBtn.addEventListener('mouseleave', () => { tagBtn.style.background = 'transparent'; });
      tagBtn.addEventListener('click', ev => {
        ev.preventDefault();
        ev.stopPropagation();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        void openProjectTagModal(proj);
      });

      if (deleteItem) {
        listContainer.insertBefore(sep, deleteItem);
        listContainer.insertBefore(tagBtn, sep);
        listContainer.insertBefore(itemBtn, tagBtn);
      } else {
        listContainer.appendChild(sep);
        listContainer.appendChild(itemBtn);
        listContainer.appendChild(tagBtn);
      }
    }
  }

  function findProjectByFiberExact(el, byId, byName) {
    for (let node = getFiber(el), depth = 0; node && depth < 6; node = node.return, depth++) {
      const p = node.memoizedProps;
      const candId = p?.project?.id || p?.projectId || (p?.item?.projectResources ? p.item.id : '');
      if (typeof candId === 'string' && candId && byId.has(candId)) {
        return byId.get(candId);
      }
      const candName = p?.project?.name || p?.projectName;
      if (typeof candName === 'string' && candName && byName.has(candName)) {
        return byName.get(candName);
      }
    }
    return null;
  }

  function getRowLabelText(el) {
    let out = '';
    for (const node of el.childNodes) {
      if (node.nodeType === 1 && node.getAttribute?.('data-agy-file-manager-root') === 'project-tags') continue;
      out += node.textContent || '';
    }
    return out.trim();
  }

  function findSidebarProjectEntries() {
    const projects = listNativeProjects();
    if (!projects.length) return { entries: [], listEl: null };
    const byId = new Map();
    const byName = new Map();
    for (const p of projects) {
      if (p.id) byId.set(p.id, p);
      if (p.name && !byName.has(p.name)) byName.set(p.name, p);
    }
    const sidebarRoot =
      document.querySelector('[role="navigation"][aria-label="Sidebar"]') ||
      document.querySelector('[role="navigation"][data-agy-original-aria-label="Sidebar"]') ||
      document.querySelector('[data-testid="sidebar-navigation-items"]')?.closest('aside, nav, [role="navigation"]') ||
      document.querySelector('aside');
    if (!sidebarRoot) return { entries: [], listEl: null };

    const seenUri = new Set();
    const matched = [];
    const candidates = sidebarRoot.querySelectorAll('button, [role="button"], [role="treeitem"]');
    for (const el of candidates) {
      if (el.closest('[data-agy-file-manager-root], [data-agy-powertools-root], [data-testid="sidebar-navigation-items"], [data-testid="conversation-row-sidebar"]')) {
        continue;
      }
      if (el.querySelector('a[href^="/c/"]') || el.closest('a[href^="/c/"]')) continue;
      // 已被标签筛选隐藏的项目宽高为 0，必须放行以免切换标签后列表容器漂移且无法切回「全部」
      const isTagHidden = Boolean(el.closest('[data-agy-fm-tag-hidden="true"]'));
      if (!isTagHidden) {
        const rect = el.getBoundingClientRect?.();
        if (!rect || rect.width <= 0 || rect.height <= 0 || rect.left > 420) continue;
      }

      let proj = findProjectByFiberExact(el, byId, byName);
      if (!proj) {
        const txt = getRowLabelText(el);
        if (txt && txt.length <= 80 && byName.has(txt)) {
          proj = byName.get(txt);
        }
      }
      if (!proj || seenUri.has(proj.uri)) continue;
      seenUri.add(proj.uri);
      matched.push({ proj, rowEl: el });
    }
    if (!matched.length) return { entries: [], listEl: null };

    let listEl = null;
    if (matched.length >= 2) {
      const firstAncestors = [];
      for (let p = matched[0].rowEl.parentElement; p && p !== sidebarRoot.parentElement; p = p.parentElement) {
        firstAncestors.push(p);
      }
      for (const anc of firstAncestors) {
        if (matched.every(m => anc.contains(m.rowEl))) {
          listEl = anc;
          break;
        }
      }
      if (listEl) listEl.setAttribute('data-agy-fm-project-list', 'true');
    } else {
      listEl = matched[0].rowEl.closest('[data-agy-fm-project-list="true"]');
      if (!listEl) {
        let prev = matched[0].rowEl;
        let cur = prev.parentElement;
        while (cur && cur !== sidebarRoot && cur.children.length <= 1) {
          prev = cur;
          cur = cur.parentElement;
        }
        listEl = prev !== matched[0].rowEl ? prev : (cur?.parentElement || cur);
      }
    }

    const entries = matched.map(({ proj, rowEl }) => {
      let blockEl = rowEl;
      if (listEl) {
        while (blockEl.parentElement && blockEl.parentElement !== listEl) {
          blockEl = blockEl.parentElement;
        }
      }
      return { proj, rowEl, blockEl };
    });
    return { entries, listEl };
  }

  function getProjectTagIds(proj) {
    const byUri = state.projectTags?.[proj.uri];
    if (Array.isArray(byUri) && byUri.length) return byUri;
    const byId = state.projectTags?.[proj.id];
    return Array.isArray(byId) ? byId : [];
  }

  function syncProjectTagsUi() {
    const tagById = new Map((state.tags || []).map(t => [t.id, t]));
    if (state.activeTagFilter && state.activeTagFilter !== '__untagged__' && !tagById.has(state.activeTagFilter)) {
      state.activeTagFilter = '';
    }
    if (!state.tags.length) {
      state.activeTagFilter = '';
    }

    const { entries, listEl } = findSidebarProjectEntries();
    if (!entries.length) {
      if (state.activeTagFilter) state.activeTagFilter = '';
      for (const el of document.querySelectorAll('[data-agy-fm-tag-hidden]')) {
        el.removeAttribute('data-agy-fm-tag-hidden');
      }
      document.querySelector('[data-agy-file-manager-root="project-tag-filter"]')?.remove();
      return;
    }

    for (const { proj, rowEl, blockEl } of entries) {
      const ids = getProjectTagIds(proj).filter(id => tagById.has(id));
      const existing = rowEl.querySelector('[data-agy-file-manager-root="project-tags"]');
      const sig = ids.map(id => {
        const t = tagById.get(id);
        return `${t.id}:${t.name}:${t.color}`;
      }).join('|');

      if (!ids.length) {
        existing?.remove();
      } else if (existing?.dataset?.tagSig !== sig) {
        const wrap = existing || document.createElement('span');
        wrap.setAttribute('data-agy-file-manager-root', 'project-tags');
        wrap.className = 'agy-fm-proj-tags';
        wrap.dataset.tagSig = sig;
        wrap.innerHTML = '';

        const visibleIds = ids.slice(0, 2);
        for (const tid of visibleIds) {
          const t = tagById.get(tid);
          const pill = document.createElement('span');
          pill.className = 'agy-fm-proj-tag';
          pill.style.setProperty('--tag-color', getTagColorHex(t.color));
          pill.textContent = t.name;
          pill.title = `${t.name}（点击筛选）`;
          pill.addEventListener('click', ev => {
            ev.preventDefault();
            ev.stopPropagation();
            state.activeTagFilter = state.activeTagFilter === t.id ? '' : t.id;
            syncProjectTagsUi();
          });
          wrap.appendChild(pill);
        }
        if (ids.length > 2) {
          const more = document.createElement('span');
          more.className = 'agy-fm-proj-tag agy-fm-proj-tag-more';
          more.textContent = `+${ids.length - 2}`;
          more.title = ids.map(id => tagById.get(id)?.name).filter(Boolean).join('、');
          wrap.appendChild(more);
        }

        if (!existing) {
          const labelSpan = rowEl.querySelector('span.truncate, span:not([class*="shrink-0"])');
          if (labelSpan?.parentElement === rowEl && labelSpan.nextSibling) {
            rowEl.insertBefore(wrap, labelSpan.nextSibling);
          } else {
            rowEl.appendChild(wrap);
          }
        }
      }

      const hidden = state.activeTagFilter === '__untagged__'
        ? ids.length > 0
        : (state.activeTagFilter ? !ids.includes(state.activeTagFilter) : false);
      if (hidden) blockEl.setAttribute('data-agy-fm-tag-hidden', 'true');
      else blockEl.removeAttribute('data-agy-fm-tag-hidden');
    }

    if (!state.activeTagFilter) {
      for (const el of document.querySelectorAll('[data-agy-fm-tag-hidden]')) {
        el.removeAttribute('data-agy-fm-tag-hidden');
      }
    }

    const oldFilter = document.querySelector('[data-agy-file-manager-root="project-tag-filter"]');
    if (!state.tags.length || !listEl?.parentElement) {
      oldFilter?.remove();
      return;
    }

    const counts = new Map();
    let untaggedCount = 0;
    for (const { proj } of entries) {
      const ids = getProjectTagIds(proj).filter(id => tagById.has(id));
      if (!ids.length) untaggedCount++;
      for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
    }

    const filterSig = [
      state.activeTagFilter,
      entries.length,
      untaggedCount,
      ...state.tags.map(t => `${t.id}:${t.name}:${t.color}:${counts.get(t.id) || 0}`)
    ].join('|');

    if (oldFilter && oldFilter.parentElement === listEl.parentElement && oldFilter.nextElementSibling === listEl && oldFilter.dataset.filterSig === filterSig) {
      return;
    }

    const bar = oldFilter || document.createElement('div');
    bar.setAttribute('data-agy-file-manager-root', 'project-tag-filter');
    bar.className = 'agy-fm-tag-filter-bar';
    bar.dataset.filterSig = filterSig;
    bar.innerHTML = '';

    const makeChip = (label, filterKey, colorHex, countText) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'agy-fm-tag-chip';
      btn.setAttribute('data-active', state.activeTagFilter === filterKey ? 'true' : 'false');
      if (colorHex) {
        btn.style.setProperty('--tag-color', colorHex);
        const dot = document.createElement('span');
        dot.className = 'agy-fm-tag-dot';
        btn.appendChild(dot);
      }
      const txt = document.createElement('span');
      txt.textContent = label;
      btn.appendChild(txt);
      if (countText !== undefined) {
        const cnt = document.createElement('span');
        cnt.className = 'agy-fm-tag-chip-cnt';
        cnt.textContent = String(countText);
        btn.appendChild(cnt);
      }
      btn.addEventListener('click', () => {
        state.activeTagFilter = state.activeTagFilter === filterKey ? '' : filterKey;
        syncProjectTagsUi();
      });
      return btn;
    };

    bar.appendChild(makeChip('全部', '', '', entries.length));
    for (const t of state.tags) {
      const cnt = counts.get(t.id) || 0;
      if (cnt > 0 || state.activeTagFilter === t.id) {
        bar.appendChild(makeChip(t.name, t.id, getTagColorHex(t.color), cnt));
      }
    }
    if (untaggedCount > 0 && untaggedCount < entries.length) {
      bar.appendChild(makeChip('未标记', '__untagged__', '#64748b', untaggedCount));
    }

    const manageBtn = document.createElement('button');
    manageBtn.type = 'button';
    manageBtn.className = 'agy-fm-tag-manage-btn';
    manageBtn.title = '管理项目标签';
    manageBtn.innerHTML = ui.toolbarIcon('tag', 11);
    manageBtn.addEventListener('click', () => {
      void openProjectTagModal(null);
    });
    bar.appendChild(manageBtn);

    if (bar.parentElement !== listEl.parentElement || bar.nextElementSibling !== listEl) {
      listEl.parentElement.insertBefore(bar, listEl);
    }
  }

  const onPointerDownCapture = event => {
    if (disposed) return;
    if (ctxMenuEl && !event.target?.closest?.('[data-agy-file-manager-root="row-ctx-menu"]')) {
      closeContextMenu();
    }
    const btn = event.target?.closest?.('button, [role="button"], [role="treeitem"], a[href]');
    if (!btn || btn.closest?.('[data-agy-file-manager-root]')) return;
    const rect = btn.getBoundingClientRect?.();
    if (!rect || rect.left > 420) return;
    const proj = findProjectForSidebarButton(btn);
    if (proj?.uri) {
      lastClickedProject = proj;
      lastClickAt = Date.now();
    }
    scheduleFollowCheck();
  };
  const onKeyDown = event => {
    if (event.key === 'Escape') {
      closeContextMenu();
      if (tagModalEl) closeTagModal();
      else if (settingsModalEl) closeSettingsModal();
      else if (state.previewExpanded) setPreviewExpanded(false);
    }
  };
  const onWindowFocus = () => {
    if (disposed || !state.open || !state.activeRoot) return;
    syncConversationWorkspace();
    if (!state.options.autoRefreshOnFsChange) return;
    const now = Date.now();
    if (now - lastFocusRefresh < 2500) return;
    lastFocusRefresh = now;
    scheduleWorkspaceRefresh();
  };
  const onRouteChange = () => {
    if (!disposed) scheduleFollowCheck();
  };
  document.addEventListener('pointerdown', onPointerDownCapture, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('focus', onWindowFocus);
  window.addEventListener('popstate', onRouteChange);
  window.addEventListener('hashchange', onRouteChange);

  const OBSERVER_IGNORE_SELECTOR = '[data-agy-file-manager-root],[data-agy-powertools-root],[contenteditable],[data-markdown-root],[data-testid="planner-response-text"],[data-testid="user-input-step"],.monaco-editor,.xterm,.react-tooltip';
  let syncTimer = null;
  function syncDom() {
    if (disposed) return;
    if (typeof document.visibilityState === 'string' && document.visibilityState === 'hidden') return;
    try { mountTitlebarButton(); } catch {}
    try { mountSidebarSettingsEntry(); } catch {}
    try { injectProjectMenuItems(); } catch {}
    try { syncProjectTagsUi(); } catch {}
    try {
      if (location.href !== lastSeenHref) syncConversationWorkspace();
    } catch {}
    try { if (state.open) mountDrawer(); } catch {}
  }

  function scheduleSyncDom(delay = 80) {
    if (disposed || syncTimer) return;
    syncTimer = setTimeout(() => {
      syncTimer = null;
      syncDom();
    }, delay);
  }

  const observer = new MutationObserver(records => {
    if (disposed) return;
    if (records.every(r => r.target?.closest?.(OBSERVER_IGNORE_SELECTOR))) return;
    scheduleSyncDom(80);
  });
  observer.observe(document.body, { childList: true, subtree: true });
  void loadSettings({ applyDefaults: true });
  syncDom();

  globalThis.__agyFileManager = {
    version,
    active: true,
    openDrawer,
    closeDrawer,
    openSettingsModal,
    dispose() {
      disposed = true;
      clearTimeout(fsRefreshTimer);
      clearTimeout(followCheckTimer);
      clearTimeout(syncTimer);
      delete globalThis.__agyFileManagerOnFsChange;
      setPreviewExpanded(false);
      closeTagModal();
      closeSettingsModal();
      closeContextMenu();
      observer.disconnect();
      document.removeEventListener('pointerdown', onPointerDownCapture, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('focus', onWindowFocus);
      window.removeEventListener('popstate', onRouteChange);
      window.removeEventListener('hashchange', onRouteChange);
      sidebarSettingsBtn?.remove();
      titlebarBtn?.remove();
      drawerEl?.remove();
      document.getElementById(styleId)?.remove();
      for (const el of document.querySelectorAll('[data-agy-fm-tag-hidden]')) el.removeAttribute('data-agy-fm-tag-hidden');
      for (const el of document.querySelectorAll('[data-agy-fm-project-list]')) el.removeAttribute('data-agy-fm-project-list');
      for (const el of document.querySelectorAll('[data-agy-file-manager-root]')) el.remove();
      for (const item of pending.values()) {
        clearTimeout(item.timer);
        item.reject(new Error('已卸载'));
      }
      pending.clear();
    }
  };
  }
  boot();
})();
