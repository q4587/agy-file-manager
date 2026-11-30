import { timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { listDir, listRecentChanges, prepareAttach, readPreview, searchFiles } from './fs-service.mjs';
import { insertIntoComposer, probeCdpStatus, scheduleRelaunchWithDebugPort } from './cdp-inserter.mjs';
import { listSupportedApps, openInExternalApp } from './app-opener.mjs';
import { SHARED_UI_CSS, SHARED_UI_HELPERS_SOURCE } from './ui-assets.mjs';

function findPreloadJs(env = process.env) {
  const candidates = [
    env.ANTIGRAVITY_APP_DATA_DIR && join(env.ANTIGRAVITY_APP_DATA_DIR, 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
    join(homedir(), '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'preload.js')
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) {
      try { return readFileSync(p, 'utf8'); } catch {}
    }
  }
  return '';
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > maxBytes) {
        reject(new Error('请求体过大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) { resolve({}); return; }
      try { resolve(JSON.parse(raw)); }
      catch { reject(new Error('请求 JSON 格式无效')); }
    });
    req.on('error', reject);
  });
}

export function buildFallbackText(payload) {
  if (!payload || typeof payload !== 'object') return '';
  if (payload.mode === 'snippet' && payload.text) {
    return payload.text;
  }
  const ref = payload.relPath || payload.path || payload.name || '';
  if (!ref) return '';
  if (payload.startLine) {
    const suffix = payload.endLine && payload.endLine !== payload.startLine
      ? `#L${payload.startLine}-L${payload.endLine}`
      : `#L${payload.startLine}`;
    return `@${ref}${suffix}`;
  }
  return `@${ref}`;
}

export function renderExplorerHtml({ defaultRoot = '' } = {}) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>File Tree</title>
  <script src="/preload.js"></script>
  <style>
    :root { color-scheme: light dark; }
    html, body { height: 100%; margin: 0; padding: 0; overflow: hidden; }
    .app { display: flex; flex-direction: column; height: 100%; overflow: hidden; position: relative; }
    ${SHARED_UI_CSS}
  </style>
</head>
<body class="agy-fm-surface">
  <div class="app">
    <div class="agy-fm-head">
      <span class="agy-fm-title" id="brandTitle"></span>
      <div class="agy-fm-ws-actions">
        <button id="wsCopyAbsBtn" type="button" class="agy-fm-btn icon-sm" title="复制项目绝对路径"></button>
        <button id="wsVscodeBtn" type="button" class="agy-fm-btn icon-sm" title="在 VS Code 中打开项目"></button>
        <button id="wsIdeBtn" type="button" class="agy-fm-btn icon-sm" title="在 Antigravity IDE 中打开项目"></button>
        <button id="wsTermBtn" type="button" class="agy-fm-btn icon-sm" title="在终端中打开项目"></button>
        <span class="agy-fm-badge" id="countBadge">0</span>
      </div>
    </div>

    <div class="agy-fm-toolbar">
      <div class="agy-fm-row">
        <select id="rootSelect" class="agy-fm-select" title="选择工作区根目录"></select>
        <button id="customRootBtn" type="button" class="agy-fm-btn icon-only" title="指定任意本地目录"></button>
        <button id="hiddenBtn" type="button" class="agy-fm-btn icon-only" title="显示或隐藏 .* 文件" style="font-family:var(--fm-mono);font-size:11px">.*</button>
        <button id="refreshBtn" type="button" class="agy-fm-btn icon-only" title="刷新目录树"></button>
      </div>
      <div class="agy-fm-row" id="customRootRow" style="display:none">
        <input id="customRootInput" type="text" class="agy-fm-input" placeholder="输入本地文件夹路径，例如 /Users/..." />
        <button id="applyRootBtn" type="button" class="agy-fm-btn primary">打开</button>
      </div>
      <div class="agy-fm-tabs-row">
        <div class="agy-fm-tabs" role="tablist">
          <button id="tabTreeBtn" type="button" class="agy-fm-tab" role="tab" aria-selected="true">文件树</button>
          <button id="tabRecentBtn" type="button" class="agy-fm-tab" role="tab" aria-selected="false"><span>最近变动</span><span id="recentCnt" class="agy-fm-tab-cnt" style="display:none">0</span></button>
        </div>
        <div class="agy-fm-search-wrap">
          <span class="agy-fm-search-ico" id="searchIcon"></span>
          <input id="searchInput" type="text" class="agy-fm-input" placeholder="搜索文件…" />
          <button id="clearSearchBtn" type="button" class="agy-fm-search-clear" title="清空搜索"></button>
        </div>
      </div>
    </div>

    <div id="recentBar" class="agy-fm-recent-bar">
      <div class="agy-fm-subtabs">
        <button id="subGitBtn" type="button" class="agy-fm-subtab" aria-pressed="true">Git 变动</button>
        <button id="subMtimeBtn" type="button" class="agy-fm-subtab" aria-pressed="false">最近修改</button>
      </div>
      <span>右键行可外部打开</span>
    </div>

    <div id="cdpBanner" class="agy-fm-cdp-banner">
      <div id="cdpBannerText">未检测到调试端口，点击插入将自动复制到剪贴板；也可带调试端口重启以恢复直接插入。</div>
      <div class="agy-fm-cdp-actions">
        <button id="relaunchBtn" type="button" class="agy-fm-btn sm primary">带调试端口重启</button>
        <button id="copyCmdBtn" type="button" class="agy-fm-btn sm">复制启动命令</button>
        <button id="retryCdpBtn" type="button" class="agy-fm-btn sm">重试检测</button>
      </div>
    </div>

    <div class="agy-fm-split" id="splitPane">
      <div id="treePane" class="agy-fm-tree">
        <div class="agy-fm-empty">正在等待工作区…</div>
      </div>
      <div id="vsplit" class="agy-fm-vsplit hidden" title="拖拽调整预览区高度"></div>
      <div id="previewPane" class="agy-fm-preview hidden">
        <div class="agy-fm-phead">
          <span class="agy-fm-ptitle-wrap">
            <span class="agy-fm-ico" id="previewIcon"></span>
            <span id="previewTitle" class="agy-fm-ptitle"></span>
          </span>
          <span id="previewMeta" class="agy-fm-badge"></span>
          <button id="closePreviewBtn" type="button" class="agy-fm-btn icon-sm" title="收起预览"></button>
        </div>
        <div class="agy-fm-pbar">
          <button id="insertFileBtn" type="button" class="agy-fm-btn sm primary"></button>
          <button id="insertSnippetBtn" type="button" class="agy-fm-btn sm" style="display:none">插入选中代码</button>
          <button id="mdToggleBtn" type="button" class="agy-fm-btn sm" style="display:none"></button>
          <button id="copyPathBtn" type="button" class="agy-fm-btn sm"></button>
          <button id="openVscodeBtn" type="button" class="agy-fm-btn icon-sm" title="在 VS Code 中打开"></button>
          <button id="openIdeBtn" type="button" class="agy-fm-btn icon-sm" title="在 Antigravity IDE 中打开"></button>
          <button id="openTermBtn" type="button" class="agy-fm-btn icon-sm" title="在终端中打开所在目录"></button>
          <span id="lineRangeHint" class="agy-fm-meta" style="margin-left:auto"></span>
        </div>
        <div id="previewBody" class="agy-fm-pbody"></div>
      </div>
    </div>
    <div id="toast" class="agy-fm-toast"></div>
  </div>

  <script>
    ${SHARED_UI_HELPERS_SOURCE}
    (function () {
      const ui = globalThis.__agyFileManagerUi;
      const INITIAL_DEFAULT_ROOT = ${JSON.stringify(defaultRoot)};
      const state = {
        activeTab: 'tree',
        recentSub: 'auto',
        roots: [],
        activeRoot: '',
        showHidden: false,
        searchQuery: '',
        expanded: new Set(['']),
        recentCollapsed: new Set(),
        dirCache: new Map(),
        recentData: null,
        searchResults: null,
        selectedRel: '',
        preview: null,
        mdRendered: false,
        lineStart: null,
        lineEnd: null,
        cdpStatus: { cdpReady: true, manualCommand: '', powertoolsEnabled: false }
      };

      const el = {
        brandTitle: document.getElementById('brandTitle'),
        wsCopyAbsBtn: document.getElementById('wsCopyAbsBtn'),
        wsVscodeBtn: document.getElementById('wsVscodeBtn'),
        wsIdeBtn: document.getElementById('wsIdeBtn'),
        wsTermBtn: document.getElementById('wsTermBtn'),
        countBadge: document.getElementById('countBadge'),
        rootSelect: document.getElementById('rootSelect'),
        customRootBtn: document.getElementById('customRootBtn'),
        customRootRow: document.getElementById('customRootRow'),
        customRootInput: document.getElementById('customRootInput'),
        applyRootBtn: document.getElementById('applyRootBtn'),
        hiddenBtn: document.getElementById('hiddenBtn'),
        refreshBtn: document.getElementById('refreshBtn'),
        tabTreeBtn: document.getElementById('tabTreeBtn'),
        tabRecentBtn: document.getElementById('tabRecentBtn'),
        recentCnt: document.getElementById('recentCnt'),
        recentBar: document.getElementById('recentBar'),
        subGitBtn: document.getElementById('subGitBtn'),
        subMtimeBtn: document.getElementById('subMtimeBtn'),
        searchIcon: document.getElementById('searchIcon'),
        searchInput: document.getElementById('searchInput'),
        clearSearchBtn: document.getElementById('clearSearchBtn'),
        cdpBanner: document.getElementById('cdpBanner'),
        cdpBannerText: document.getElementById('cdpBannerText'),
        relaunchBtn: document.getElementById('relaunchBtn'),
        copyCmdBtn: document.getElementById('copyCmdBtn'),
        retryCdpBtn: document.getElementById('retryCdpBtn'),
        splitPane: document.getElementById('splitPane'),
        treePane: document.getElementById('treePane'),
        vsplit: document.getElementById('vsplit'),
        previewPane: document.getElementById('previewPane'),
        previewIcon: document.getElementById('previewIcon'),
        previewTitle: document.getElementById('previewTitle'),
        previewMeta: document.getElementById('previewMeta'),
        closePreviewBtn: document.getElementById('closePreviewBtn'),
        insertFileBtn: document.getElementById('insertFileBtn'),
        insertSnippetBtn: document.getElementById('insertSnippetBtn'),
        mdToggleBtn: document.getElementById('mdToggleBtn'),
        copyPathBtn: document.getElementById('copyPathBtn'),
        openVscodeBtn: document.getElementById('openVscodeBtn'),
        openIdeBtn: document.getElementById('openIdeBtn'),
        openTermBtn: document.getElementById('openTermBtn'),
        lineRangeHint: document.getElementById('lineRangeHint'),
        previewBody: document.getElementById('previewBody'),
        toast: document.getElementById('toast')
      };

      el.brandTitle.innerHTML = ui.brandIcon(18) + '<span>File Tree</span>';
      el.wsCopyAbsBtn.innerHTML = ui.toolbarIcon('copy', 12);
      el.wsVscodeBtn.innerHTML = ui.toolbarIcon('vscode', 13);
      el.wsIdeBtn.innerHTML = ui.toolbarIcon('antigravity-ide', 13);
      el.wsTermBtn.innerHTML = ui.toolbarIcon('terminal', 13);
      el.customRootBtn.innerHTML = ui.toolbarIcon('folder-plus', 14);
      el.refreshBtn.innerHTML = ui.toolbarIcon('refresh', 14);
      el.searchIcon.innerHTML = ui.toolbarIcon('search', 12);
      el.clearSearchBtn.innerHTML = ui.toolbarIcon('close', 11);
      el.closePreviewBtn.innerHTML = ui.toolbarIcon('close', 13);
      el.copyPathBtn.innerHTML = ui.toolbarIcon('copy', 12) + '<span>复制绝对路径</span>';
      el.openVscodeBtn.innerHTML = ui.toolbarIcon('vscode', 13);
      el.openIdeBtn.innerHTML = ui.toolbarIcon('antigravity-ide', 13);
      el.openTermBtn.innerHTML = ui.toolbarIcon('terminal', 13);

      let toastTimer = null;
      function showToast(msg, isError) {
        clearTimeout(toastTimer);
        el.toast.innerHTML = '<span class="agy-fm-toast-dot"></span><span>' + ui.escapeHtml(msg) + '</span>';
        el.toast.className = 'agy-fm-toast show' + (isError ? ' err' : '');
        toastTimer = setTimeout(() => { el.toast.className = 'agy-fm-toast'; }, 3200);
      }

      async function apiFetch(path, options) {
        const fetcher = window.sidecar && typeof window.sidecar.fetch === 'function'
          ? window.sidecar.fetch
          : function (u, opts) {
              const p = new URLSearchParams(window.location.search);
              const t = p.get('token');
              const headers = new Headers((opts && opts.headers) || {});
              headers.set('Content-Type', 'application/json');
              if (t) headers.set('X-Sidecar-Token', t);
              return fetch(u, Object.assign({}, opts || {}, { headers }));
            };
        const res = await fetcher(path, options);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const err = new Error(data.error || ('请求失败 (' + res.status + ')'));
          err.data = data;
          err.status = res.status;
          throw err;
        }
        return data;
      }

      function renderCdpBanner(status) {
        state.cdpStatus = status || { cdpReady: true };
        if (state.cdpStatus.cdpReady) {
          el.cdpBanner.classList.remove('show');
          return;
        }
        el.cdpBannerText.textContent = state.cdpStatus.powertoolsEnabled
          ? '未检测到调试端口，点击插入将自动复制到剪贴板；可等待 Powertools 自动重启或手动立即重启。'
          : '未检测到调试端口，点击插入将自动复制到剪贴板；可点击下方按钮带调试端口重启以直接插入输入框。';
        el.cdpBanner.classList.add('show');
      }

      async function refreshCdpStatus() {
        try {
          const status = await apiFetch('/api/cdp-status', { method: 'GET' });
          renderCdpBanner(status);
        } catch {}
      }

      async function loadDir(relPath) {
        if (!state.activeRoot) return [];
        const qs = new URLSearchParams({
          root: state.activeRoot,
          path: relPath || '',
          hidden: state.showHidden ? '1' : '0'
        });
        const data = await apiFetch('/api/tree?' + qs.toString(), { method: 'GET' });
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

      function refLabelFor(entry) {
        return entry.relPath ? ('@' + entry.relPath) : ('@' + (entry.name || decodeURIComponent(String(state.activeRoot || '').replace(/^file:\\/\\//i, ''))));
      }

      function currentRootEntry() {
        const meta = state.rootMeta || {};
        const abs = meta.rootPath || decodeURIComponent(String(state.activeRoot || '').replace(/^file:\\/\\//i, ''));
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

      async function loadRecent() {
        if (!state.activeRoot) return null;
        const qs = new URLSearchParams({
          root: state.activeRoot,
          hidden: state.showHidden ? '1' : '0'
        });
        const data = await apiFetch('/api/recent?' + qs.toString(), { method: 'GET' });
        state.recentData = data;
        syncTabsUi();
        return data;
      }

      function resolveRecentMode() {
        const rd = state.recentData;
        if (state.recentSub === 'git' && rd && rd.isGitRepo) return 'git';
        if (state.recentSub === 'mtime') return 'mtime';
        if (rd && rd.isGitRepo && rd.gitChanges && rd.gitChanges.length > 0) return 'git';
        return 'mtime';
      }

      function syncTabsUi() {
        el.tabTreeBtn.setAttribute('aria-selected', state.activeTab === 'tree' ? 'true' : 'false');
        el.tabRecentBtn.setAttribute('aria-selected', state.activeTab === 'recent' ? 'true' : 'false');
        const rd = state.recentData;
        const gitCount = (rd && rd.gitChanges && rd.gitChanges.length) || 0;
        el.recentCnt.textContent = String(gitCount);
        el.recentCnt.style.display = gitCount > 0 ? 'inline-flex' : 'none';
        const mode = resolveRecentMode();
        el.recentBar.classList.toggle('show', state.activeTab === 'recent');
        el.subGitBtn.style.display = rd && rd.isGitRepo ? 'inline-flex' : 'none';
        el.subGitBtn.setAttribute('aria-pressed', mode === 'git' ? 'true' : 'false');
        el.subGitBtn.textContent = 'Git 变动 (' + gitCount + ')';
        el.subMtimeBtn.setAttribute('aria-pressed', mode === 'mtime' ? 'true' : 'false');
      }

      let ctxMenuEl = null;
      function closeContextMenu() {
        if (ctxMenuEl) {
          ctxMenuEl.remove();
          ctxMenuEl = null;
        }
      }

      async function copyAbsPath(relPath) {
        if (!state.activeRoot) return;
        try {
          let absPath = '';
          if (!relPath) {
            const qs = new URLSearchParams({ root: state.activeRoot, path: '' });
            const res = await apiFetch('/api/tree?' + qs.toString(), { method: 'GET' });
            absPath = res.rootPath || decodeURIComponent(String(state.activeRoot).replace(/^file:\\/\\//i, ''));
          } else {
            const qs = new URLSearchParams({ root: state.activeRoot, path: relPath });
            const res = await apiFetch('/api/preview?' + qs.toString(), { method: 'GET' }).catch(() => null);
            if (res && res.path) {
              absPath = res.path;
            } else {
              const treeRes = await apiFetch('/api/tree?' + new URLSearchParams({ root: state.activeRoot, path: relPath }).toString(), { method: 'GET' });
              absPath = treeRes.rootPath ? (treeRes.rootPath + '/' + relPath) : '';
            }
          }
          if (!absPath) throw new Error('无法解析绝对路径');
          await navigator.clipboard.writeText(absPath);
          showToast('已复制绝对路径：' + absPath);
        } catch (err) {
          showToast('复制失败：' + err.message, true);
        }
      }

      async function openInApp(relPath, appId, line) {
        if (!state.activeRoot) return;
        try {
          const res = await apiFetch('/api/open-app', {
            method: 'POST',
            body: JSON.stringify({ root: state.activeRoot, path: relPath || '', appId, line: line || null })
          });
          showToast('已在 ' + res.label + ' 中打开');
        } catch (err) {
          showToast(err.message, true);
        }
      }

      function showRowContextMenu(x, y, entry) {
        closeContextMenu();
        const menu = document.createElement('div');
        menu.className = 'agy-fm-ctx-menu agy-fm-surface';
        menu.setAttribute('role', 'menu');
        const addItem = (iconName, label, onClick, disabled) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'agy-fm-ctx-item';
          btn.setAttribute('role', 'menuitem');
          btn.disabled = Boolean(disabled);
          btn.innerHTML = ui.toolbarIcon(iconName, 14) + '<span>' + ui.escapeHtml(label) + '</span>';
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
        addItem('insert', '插入到会话框', () => void insertEntry(entry.relPath), isDeleted);
        addItem('copy', '复制绝对路径', () => {
          if (entry.path) {
            void navigator.clipboard.writeText(entry.path).then(() => showToast('已复制绝对路径：' + entry.path));
          } else {
            void copyAbsPath(entry.relPath);
          }
        }, isDeleted);
        addItem('copy', '复制相对引用 (@path)', async () => {
          try {
            const ref = refLabelFor(entry);
            await navigator.clipboard.writeText(ref);
            showToast('已复制 ' + ref);
          } catch {}
        });
        addSep();
        addItem('vscode', '在 VS Code 中打开', () => void openInApp(entry.relPath, 'vscode'), isDeleted);
        addItem('antigravity-ide', '在 Antigravity IDE 中打开', () => void openInApp(entry.relPath, 'antigravity-ide'), isDeleted);
        addItem('terminal', '在终端中打开', () => void openInApp(entry.relPath, 'terminal'), isDeleted);
        document.body.appendChild(menu);
        const rect = menu.getBoundingClientRect();
        menu.style.left = Math.max(8, Math.min(x, (window.innerWidth || 1280) - rect.width - 8)) + 'px';
        menu.style.top = Math.max(8, Math.min(y, (window.innerHeight || 800) - rect.height - 8)) + 'px';
        ctxMenuEl = menu;
      }

      async function insertEntry(relPath, opts) {
        if (!state.activeRoot) return;
        try {
          const payload = {
            root: state.activeRoot,
            path: relPath,
            conversationId: (window.sidecar && window.sidecar.conversationId) || '',
            insertMode: (opts && opts.insertMode) || 'auto',
            startLine: opts && opts.startLine ? opts.startLine : null,
            endLine: opts && opts.endLine ? opts.endLine : null
          };
          const res = await apiFetch('/api/insert', {
            method: 'POST',
            body: JSON.stringify(payload)
          });
          const modeLabel = res.mode === 'media' ? '媒体附件' : res.mode === 'snippet' ? '代码片段' : '引用';
          showToast('已插入' + modeLabel + '：' + (res.name || relPath));
        } catch (err) {
          const fallbackText = err && err.data && err.data.fallbackText;
          if (err && err.data && err.data.code === 'CDP_UNAVAILABLE') {
            void refreshCdpStatus();
          }
          if (fallbackText && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            try {
              await navigator.clipboard.writeText(fallbackText);
              showToast('未检测到调试端口，已复制引用到剪贴板，按 Cmd+V 即可粘贴');
              return;
            } catch {}
          }
          showToast(err.message, true);
        }
      }

      async function openPreview(relPath) {
        if (!state.activeRoot) return;
        state.selectedRel = relPath;
        state.lineStart = null;
        state.lineEnd = null;
        state.mdRendered = false;
        renderTree();
        el.vsplit.classList.remove('hidden');
        el.previewPane.classList.remove('hidden');
        el.previewTitle.textContent = relPath;
        el.previewMeta.textContent = '加载中…';
        el.previewBody.innerHTML = '<div class="agy-fm-empty">正在读取文件…</div>';
        try {
          const qs = new URLSearchParams({ root: state.activeRoot, path: relPath });
          const data = await apiFetch('/api/preview?' + qs.toString(), { method: 'GET' });
          state.preview = data;
          renderPreview();
        } catch (err) {
          el.previewMeta.textContent = '读取失败';
          el.previewBody.innerHTML = '<div class="agy-fm-empty">' + ui.escapeHtml(err.message) + '</div>';
        }
      }

      function renderPreview() {
        const p = state.preview;
        if (!p) return;
        el.previewIcon.innerHTML = ui.entryIcon(p);
        el.previewTitle.textContent = p.relPath;
        el.previewMeta.textContent = p.kind === 'text'
          ? ui.formatSize(p.size) + ' · ' + p.lineCount + ' 行' + (p.truncated ? ' (截断)' : '')
          : ui.formatSize(p.size);

        el.mdToggleBtn.style.display = p.kind === 'text' && p.isMarkdown ? 'inline-flex' : 'none';
        el.mdToggleBtn.innerHTML = ui.toolbarIcon('eye', 12) + '<span>' + (state.mdRendered ? '源码视图' : '渲染视图') + '</span>';

        const hasRange = p.kind === 'text' && state.lineStart !== null;
        el.insertSnippetBtn.style.display = hasRange ? 'inline-flex' : 'none';
        if (hasRange) {
          const s = Math.min(state.lineStart, state.lineEnd || state.lineStart);
          const e = Math.max(state.lineStart, state.lineEnd || state.lineStart);
          el.lineRangeHint.textContent = s === e ? ('L' + s) : ('L' + s + '-L' + e);
          el.insertFileBtn.innerHTML = ui.toolbarIcon('insert', 12) + '<span>插入引用 (L' + s + (s === e ? '' : '-L' + e) + ')</span>';
        } else {
          el.lineRangeHint.textContent = p.kind === 'text' ? '点击行号选范围' : '';
          el.insertFileBtn.innerHTML = ui.toolbarIcon('insert', 12) + '<span>插入会话框</span>';
        }

        if (p.kind === 'image') {
          el.previewBody.innerHTML = '<div class="agy-fm-img-wrap"><img alt="' + ui.escapeHtml(p.name) + '" src="data:' + p.mimeType + ';base64,' + p.base64 + '" /></div>';
          return;
        }
        if (p.kind === 'binary') {
          el.previewBody.innerHTML = '<div class="agy-fm-empty">二进制文件（' + ui.formatSize(p.size) + '），可直接点击上方“插入会话框”</div>';
          return;
        }
        if (p.kind === 'too-large') {
          el.previewBody.innerHTML = '<div class="agy-fm-empty">文件超过预览限制（' + ui.formatSize(p.size) + '），仍可直接插入会话框</div>';
          return;
        }
        if (p.kind === 'text' && state.mdRendered && p.isMarkdown) {
          el.previewBody.innerHTML = '<div class="agy-fm-md">' + ui.renderSimpleMarkdown(p.text) + '</div>';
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
            if (ev.shiftKey && state.lineStart !== null) {
              state.lineEnd = ln;
            } else if (state.lineStart === ln && state.lineEnd === ln) {
              state.lineStart = null;
              state.lineEnd = null;
            } else {
              state.lineStart = ln;
              state.lineEnd = ln;
            }
            renderPreview();
          });
          const tdSrc = document.createElement('td');
          tdSrc.className = 'agy-fm-src';
          tdSrc.textContent = lineText || ' ';
          tr.appendChild(tdLn);
          tr.appendChild(tdSrc);
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        el.previewBody.innerHTML = '';
        el.previewBody.appendChild(table);
      }

      function createRow(entry, depth, isSearch, isRecentMode) {
        const isExp = Boolean(
          entry.isDirectory && !isSearch && (
            isRecentMode ? !state.recentCollapsed.has(entry.relPath) : state.expanded.has(entry.relPath)
          )
        );
        const row = document.createElement('div');
        row.className = 'agy-fm-node' + (entry.isDirectory ? ' dir' : '') + (entry.deleted ? ' deleted' : '') + (state.selectedRel === entry.relPath ? ' selected' : '');
        row.style.paddingLeft = (4 + depth * 14) + 'px';
        row.title = entry.isDirectory
          ? (entry.isRoot ? (entry.path || entry.name) : entry.relPath)
          : (entry.relPath + (entry.statusLabel ? (' · ' + entry.statusLabel) : '') + ' (' + ui.formatSize(entry.size) + ')');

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
              showToast('已复制 ' + ref);
            } catch {}
          });
          actions.appendChild(copyBtn);

          const insertBtn = document.createElement('button');
          insertBtn.type = 'button';
          insertBtn.className = 'agy-fm-btn xs primary';
          insertBtn.innerHTML = ui.toolbarIcon('insert', 10) + '<span>插入</span>';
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
        moreBtn.title = '更多操作（复制绝对路径 / 外部打开）';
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

        row.addEventListener('click', async () => {
          closeContextMenu();
          if (entry.isDirectory) {
            if (isRecentMode) {
              if (state.recentCollapsed.has(entry.relPath)) state.recentCollapsed.delete(entry.relPath);
              else state.recentCollapsed.add(entry.relPath);
              renderTree();
              return;
            }
            if (isSearch) {
              state.searchQuery = '';
              state.searchResults = null;
              el.searchInput.value = '';
              el.clearSearchBtn.style.display = 'none';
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

      function renderTree() {
        el.treePane.innerHTML = '';
        syncTabsUi();
        if (!state.activeRoot) {
          el.countBadge.textContent = '0';
          el.treePane.innerHTML = '<div class="agy-fm-empty">未检测到当前工作区，可点击右上角目录按钮打开任意本地文件夹。</div>';
          return;
        }
        if (state.searchResults !== null) {
          el.countBadge.textContent = String(state.searchResults.length);
          if (!state.searchResults.length) {
            el.treePane.innerHTML = '<div class="agy-fm-empty">没有匹配的文件或文件夹</div>';
            return;
          }
          const frag = document.createDocumentFragment();
          for (const item of state.searchResults) {
            frag.appendChild(createRow(item, 0, true, false));
          }
          el.treePane.appendChild(frag);
          return;
        }
        if (state.activeTab === 'recent') {
          const rd = state.recentData;
          if (!rd) {
            el.countBadge.textContent = '…';
            el.treePane.innerHTML = '<div class="agy-fm-empty">正在扫描最近变动…</div>';
            return;
          }
          const mode = resolveRecentMode();
          const rawItems = mode === 'git' ? (rd.gitChanges || []) : (rd.recentFiles || []);
          el.countBadge.textContent = String(rawItems.length);
          if (!rawItems.length) {
            el.treePane.innerHTML = '<div class="agy-fm-empty">' + (mode === 'git' ? '当前 Git 工作区无未提交变动，可切换到「最近修改」查看近期文件。' : '未找到最近修改的文件。') + '</div>';
            return;
          }
          const treeNodes = ui.buildChangeTree(rawItems);
          const frag = document.createDocumentFragment();
          frag.appendChild(createRow(currentRootEntry(), 0, false, true));
          function walkRecent(nodes, depth) {
            for (const node of nodes) {
              frag.appendChild(createRow(node, depth, false, true));
              if (node.isDirectory && !state.recentCollapsed.has(node.relPath) && Array.isArray(node.list)) {
                walkRecent(node.list, depth + 1);
              }
            }
          }
          if (!state.recentCollapsed.has('')) {
            walkRecent(treeNodes, 1);
          }
          el.treePane.appendChild(frag);
          return;
        }
        const rootEntries = state.dirCache.get('');
        if (!rootEntries) {
          el.countBadge.textContent = '…';
          el.treePane.innerHTML = '<div class="agy-fm-empty">正在读取目录…</div>';
          return;
        }
        el.countBadge.textContent = String(rootEntries.length);
        const frag = document.createDocumentFragment();
        frag.appendChild(createRow(currentRootEntry(), 0, false, false));
        function walk(rel, depth) {
          const items = state.dirCache.get(rel) || [];
          for (const item of items) {
            frag.appendChild(createRow(item, depth, false, false));
            if (item.isDirectory && state.expanded.has(item.relPath)) {
              walk(item.relPath, depth + 1);
            }
          }
        }
        if (state.expanded.has('')) {
          walk('', 1);
        }
        el.treePane.appendChild(frag);
      }

      async function setActiveRoot(rootVal) {
        state.activeRoot = rootVal || '';
        state.expanded = new Set(['']);
        state.recentCollapsed = new Set();
        state.dirCache.clear();
        state.recentData = null;
        state.selectedRel = '';
        state.preview = null;
        el.vsplit.classList.add('hidden');
        el.previewPane.classList.add('hidden');
        renderRootSelect();
        syncTabsUi();
        renderTree();
        if (!state.activeRoot) return;
        try {
          await Promise.all([loadDir(''), loadRecent().catch(() => null)]);
          renderTree();
        } catch (err) {
          showToast(err.message, true);
          el.treePane.innerHTML = '<div class="agy-fm-empty">' + ui.escapeHtml(err.message) + '</div>';
        }
      }

      function renderRootSelect() {
        el.rootSelect.innerHTML = '';
        if (!state.roots.length && !state.activeRoot) {
          const opt = document.createElement('option');
          opt.value = '';
          opt.textContent = '（无工作区）';
          el.rootSelect.appendChild(opt);
          return;
        }
        const seen = new Set(state.roots);
        const list = state.activeRoot && !seen.has(state.activeRoot)
          ? [state.activeRoot, ...state.roots]
          : state.roots;
        for (const r of list) {
          const opt = document.createElement('option');
          opt.value = r;
          const clean = r.replace(/^file:\\/\\//i, '');
          const parts = clean.split('/').filter(Boolean);
          opt.textContent = (parts[parts.length - 1] || clean) + ' — ' + decodeURIComponent(clean);
          if (r === state.activeRoot) opt.selected = true;
          el.rootSelect.appendChild(opt);
        }
      }

      function applyWorkspaceUris(uris) {
        const clean = Array.isArray(uris) ? uris.filter(Boolean) : [];
        state.roots = clean;
        if (clean.length && (!state.activeRoot || !clean.includes(state.activeRoot))) {
          void setActiveRoot(clean[0]);
        } else {
          renderRootSelect();
        }
      }

      el.vsplit.addEventListener('pointerdown', ev => {
        ev.preventDefault();
        const startY = ev.clientY;
        const startH = el.previewPane.getBoundingClientRect().height;
        const maxH = Math.max(160, el.splitPane.getBoundingClientRect().height - 120);
        el.vsplit.setAttribute('data-dragging', 'true');
        const onMove = moveEv => {
          const nextH = Math.max(130, Math.min(maxH, Math.round(startH + (startY - moveEv.clientY))));
          el.previewPane.style.flex = '0 0 ' + nextH + 'px';
        };
        const onUp = () => {
          el.vsplit.removeAttribute('data-dragging');
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });

      el.wsCopyAbsBtn.addEventListener('click', () => void copyAbsPath(''));
      el.wsVscodeBtn.addEventListener('click', () => void openInApp('', 'vscode'));
      el.wsIdeBtn.addEventListener('click', () => void openInApp('', 'antigravity-ide'));
      el.wsTermBtn.addEventListener('click', () => void openInApp('', 'terminal'));
      el.tabTreeBtn.addEventListener('click', () => {
        state.activeTab = 'tree';
        renderTree();
      });
      el.tabRecentBtn.addEventListener('click', async () => {
        state.activeTab = 'recent';
        renderTree();
        try {
          await loadRecent();
          renderTree();
        } catch (err) {
          showToast(err.message, true);
        }
      });
      el.subGitBtn.addEventListener('click', () => {
        state.recentSub = 'git';
        renderTree();
      });
      el.subMtimeBtn.addEventListener('click', () => {
        state.recentSub = 'mtime';
        renderTree();
      });
      document.addEventListener('pointerdown', ev => {
        if (ctxMenuEl && !ev.target.closest('.agy-fm-ctx-menu')) closeContextMenu();
      }, true);
      document.addEventListener('keydown', ev => {
        if (ev.key === 'Escape') closeContextMenu();
      }, true);

      el.rootSelect.addEventListener('change', () => {
        void setActiveRoot(el.rootSelect.value);
      });
      el.customRootBtn.addEventListener('click', () => {
        const show = el.customRootRow.style.display === 'none';
        el.customRootRow.style.display = show ? 'flex' : 'none';
        if (show) el.customRootInput.focus();
      });
      el.applyRootBtn.addEventListener('click', () => {
        const val = el.customRootInput.value.trim();
        if (!val) return;
        el.customRootRow.style.display = 'none';
        if (!state.roots.includes(val)) state.roots = [val, ...state.roots];
        void setActiveRoot(val);
      });
      el.hiddenBtn.addEventListener('click', async () => {
        state.showHidden = !state.showHidden;
        el.hiddenBtn.classList.toggle('active', state.showHidden);
        state.dirCache.clear();
        for (const dir of state.expanded) {
          try { await loadDir(dir); } catch {}
        }
        await loadRecent().catch(() => null);
        renderTree();
      });
      el.refreshBtn.addEventListener('click', async () => {
        void refreshCdpStatus();
        state.dirCache.clear();
        for (const dir of state.expanded) {
          try { await loadDir(dir); } catch {}
        }
        await loadRecent().catch(() => null);
        renderTree();
        if (state.selectedRel) void openPreview(state.selectedRel);
      });

      el.relaunchBtn.addEventListener('click', async () => {
        el.relaunchBtn.disabled = true;
        try {
          const res = await apiFetch('/api/relaunch', { method: 'POST', body: '{}' });
          if (res.scheduled) {
            showToast('正在带调试端口重启 Antigravity，请稍候…');
          } else {
            showToast('未能自动重启，请使用“复制启动命令”手动重开', true);
          }
        } catch (err) {
          showToast(err.message, true);
        } finally {
          setTimeout(() => { el.relaunchBtn.disabled = false; }, 3000);
        }
      });
      el.copyCmdBtn.addEventListener('click', async () => {
        const cmd = state.cdpStatus.manualCommand || 'open -a "Antigravity" --args --remote-debugging-port=0';
        try {
          await navigator.clipboard.writeText(cmd);
          showToast('已复制启动命令');
        } catch (err) {
          showToast('复制失败：' + err.message, true);
        }
      });
      el.retryCdpBtn.addEventListener('click', () => {
        void refreshCdpStatus();
      });

      let searchTimer = null;
      el.searchInput.addEventListener('input', () => {
        const q = el.searchInput.value.trim();
        state.searchQuery = q;
        el.clearSearchBtn.style.display = q ? 'inline-flex' : 'none';
        clearTimeout(searchTimer);
        if (!q) {
          state.searchResults = null;
          renderTree();
          return;
        }
        searchTimer = setTimeout(async () => {
          if (!state.activeRoot) return;
          try {
            const qs = new URLSearchParams({
              root: state.activeRoot,
              q,
              hidden: state.showHidden ? '1' : '0'
            });
            const data = await apiFetch('/api/search?' + qs.toString(), { method: 'GET' });
            state.searchResults = data.results || [];
            renderTree();
          } catch (err) {
            showToast(err.message, true);
          }
        }, 180);
      });
      el.clearSearchBtn.addEventListener('click', () => {
        el.searchInput.value = '';
        state.searchQuery = '';
        state.searchResults = null;
        el.clearSearchBtn.style.display = 'none';
        renderTree();
      });

      el.closePreviewBtn.addEventListener('click', () => {
        el.vsplit.classList.add('hidden');
        el.previewPane.classList.add('hidden');
      });
      el.mdToggleBtn.addEventListener('click', () => {
        state.mdRendered = !state.mdRendered;
        renderPreview();
      });
      el.insertFileBtn.addEventListener('click', () => {
        if (!state.preview) return;
        const s = state.lineStart !== null ? Math.min(state.lineStart, state.lineEnd || state.lineStart) : null;
        const e = state.lineStart !== null ? Math.max(state.lineStart, state.lineEnd || state.lineStart) : null;
        void insertEntry(state.preview.relPath, {
          insertMode: s ? 'mention' : 'auto',
          startLine: s,
          endLine: e
        });
      });
      el.insertSnippetBtn.addEventListener('click', () => {
        if (!state.preview || state.lineStart === null) return;
        const s = Math.min(state.lineStart, state.lineEnd || state.lineStart);
        const e = Math.max(state.lineStart, state.lineEnd || state.lineStart);
        void insertEntry(state.preview.relPath, {
          insertMode: 'snippet',
          startLine: s,
          endLine: e
        });
      });
      el.copyPathBtn.addEventListener('click', async () => {
        if (!state.preview) return;
        try {
          await navigator.clipboard.writeText(state.preview.path);
          showToast('已复制绝对路径：' + state.preview.path);
        } catch (err) {
          showToast('复制失败：' + err.message, true);
        }
      });
      el.openVscodeBtn.addEventListener('click', () => {
        if (!state.preview) return;
        const line = state.lineStart !== null ? Math.min(state.lineStart, state.lineEnd || state.lineStart) : null;
        void openInApp(state.preview.relPath, 'vscode', line);
      });
      el.openIdeBtn.addEventListener('click', () => {
        if (!state.preview) return;
        const line = state.lineStart !== null ? Math.min(state.lineStart, state.lineEnd || state.lineStart) : null;
        void openInApp(state.preview.relPath, 'antigravity-ide', line);
      });
      el.openTermBtn.addEventListener('click', () => {
        if (!state.preview) return;
        void openInApp(state.preview.relPath, 'terminal');
      });

      void refreshCdpStatus();
      if (window.sidecar && typeof window.sidecar.getWorkspaceUris === 'function') {
        window.sidecar.onWorkspaceChange(applyWorkspaceUris);
        void window.sidecar.getWorkspaceUris().then(uris => {
          if (uris && uris.length) applyWorkspaceUris(uris);
          else if (INITIAL_DEFAULT_ROOT) applyWorkspaceUris([INITIAL_DEFAULT_ROOT]);
          else renderTree();
        });
      } else if (INITIAL_DEFAULT_ROOT) {
        applyWorkspaceUris([INITIAL_DEFAULT_ROOT]);
      } else {
        renderTree();
      }
    })();
  </script>
</body>
</html>`;
}

export function startExplorerServer({
  port = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || 0),
  token = process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '',
  defaultRoot = '',
  env = process.env,
  inserter = insertIntoComposer,
  cdpStatusProvider = probeCdpStatus,
  relauncher = scheduleRelaunchWithDebugPort
} = {}) {
  const preloadJs = findPreloadJs(env);
  const cleanToken = typeof token === 'string' ? token.trim() : '';

  const isAuthorized = (req, url) => {
    if (url.pathname === '/preload.js' || url.pathname === '/api/health') return true;
    if (!cleanToken) return true;
    const rawHeader = req.headers['x-sidecar-token'];
    const provided = String((Array.isArray(rawHeader) ? rawHeader[0] : rawHeader) || url.searchParams.get('token') || '');
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(cleanToken, 'utf8');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  };

  const json = (res, status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.method !== 'GET' && !isAuthorized(req, url)) {
      return json(res, 401, { error: 'unauthorized' });
    }
    if (req.method === 'GET' && url.pathname === '/preload.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(preloadJs);
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/health') {
      return json(res, 200, { ok: true, id: 'agy-file-manager' });
    }
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderExplorerHtml({ defaultRoot }));
      return;
    }
    if (url.pathname.startsWith('/api/') && !isAuthorized(req, url)) {
      return json(res, 401, { error: 'unauthorized' });
    }

    try {
      if (req.method === 'GET' && url.pathname === '/api/cdp-status') {
        const status = await cdpStatusProvider();
        return json(res, 200, status);
      }
      if (req.method === 'POST' && url.pathname === '/api/relaunch') {
        const result = await relauncher();
        return json(res, 200, result);
      }
      if (req.method === 'GET' && url.pathname === '/api/tree') {
        const root = url.searchParams.get('root') || '';
        const rel = url.searchParams.get('path') || '';
        const showHidden = url.searchParams.get('hidden') === '1';
        return json(res, 200, listDir(root, rel, { showHidden }));
      }
      if (req.method === 'GET' && url.pathname === '/api/recent') {
        const root = url.searchParams.get('root') || '';
        const showHidden = url.searchParams.get('hidden') === '1';
        return json(res, 200, listRecentChanges(root, { showHidden }));
      }
      if (req.method === 'GET' && url.pathname === '/api/apps') {
        return json(res, 200, { apps: listSupportedApps() });
      }
      if (req.method === 'POST' && url.pathname === '/api/open-app') {
        const body = await readJsonBody(req);
        return json(res, 200, openInExternalApp(body.root || '', body.path || '', body.appId, { line: body.line }));
      }
      if (req.method === 'GET' && url.pathname === '/api/search') {
        const root = url.searchParams.get('root') || '';
        const q = url.searchParams.get('q') || '';
        const showHidden = url.searchParams.get('hidden') === '1';
        return json(res, 200, searchFiles(root, q, { showHidden }));
      }
      if (req.method === 'GET' && url.pathname === '/api/preview') {
        const root = url.searchParams.get('root') || '';
        const rel = url.searchParams.get('path') || '';
        return json(res, 200, readPreview(root, rel));
      }
      if (req.method === 'POST' && url.pathname === '/api/insert') {
        const body = await readJsonBody(req);
        const payload = prepareAttach(body.root || '', body.path || '', {
          startLine: body.startLine,
          endLine: body.endLine,
          insertMode: body.insertMode || 'auto'
        });
        try {
          const inserted = await inserter(payload, { conversationId: body.conversationId || '' });
          return json(res, 200, inserted);
        } catch (insertErr) {
          if (insertErr?.code === 'CDP_UNAVAILABLE' || insertErr?.code === 'NO_COMPOSER') {
            return json(res, 503, {
              error: insertErr.message,
              code: insertErr.code,
              fallbackText: buildFallbackText(payload)
            });
          }
          throw insertErr;
        }
      }
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    } catch (err) {
      return json(res, 400, { error: err.message || '请求失败', code: err.code || '' });
    }
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        port: addr.port,
        close: () => new Promise(done => server.close(() => done()))
      });
    });
  });
}
