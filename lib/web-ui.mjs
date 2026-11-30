import { timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { listDir, listRecentChanges, prepareAttach, readPreview, searchFiles } from './fs-service.mjs';
import {
  copyEntryToDir,
  copyFileToSystemClipboard,
  createEntry,
  duplicateEntry,
  prepareDiffAttach,
  readFormattedJsonPage,
  readGitDiff,
  renameEntry,
  searchContent,
  trashEntry
} from './fs-ops.mjs';
import { getSettings, listFavorites, toggleFavorite, updateSettings } from './settings-store.mjs';
import { createWorkspaceWatcher } from './fs-watcher.mjs';
import { insertIntoComposer, probeCdpStatus, scheduleRelaunchWithDebugPort } from './cdp-inserter.mjs';
import { createMacDirectLauncher, inspectMacDirectLauncher, removeMacDirectLauncher, revealMacDirectLauncher } from './mac-launcher.mjs';
import { listSupportedApps, openInExternalApp } from './app-opener.mjs';
import { getIconThemeBundle } from './icon-theme.mjs';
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
        <button id="wsFinderBtn" type="button" class="agy-fm-btn icon-sm" title="在访达中显示项目"></button>
        <button id="wsVscodeBtn" type="button" class="agy-fm-btn icon-sm" title="在 VS Code 中打开项目"></button>
        <button id="wsIdeBtn" type="button" class="agy-fm-btn icon-sm" title="在 Antigravity IDE 中打开项目"></button>
        <button id="wsTermBtn" type="button" class="agy-fm-btn icon-sm" title="在终端中打开项目"></button>
        <span class="agy-fm-badge" id="countBadge">0</span>
      </div>
    </div>

    <div class="agy-fm-toolbar">
      <div class="agy-fm-row">
        <select id="rootSelect" class="agy-fm-select" title="选择工作区根目录"></select>
        <button id="favBtn" type="button" class="agy-fm-btn icon-only" title="收藏当前工作区"></button>
        <button id="newFileBtn" type="button" class="agy-fm-btn icon-only" title="在根目录新建文件"></button>
        <button id="newFolderBtn" type="button" class="agy-fm-btn icon-only" title="在根目录新建文件夹"></button>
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
        <button id="multiBtn" type="button" class="agy-fm-btn sm" title="开启多选以批量插入"></button>
      </div>
      <div class="agy-fm-row">
        <div class="agy-fm-search-wrap">
          <span class="agy-fm-search-ico" id="searchIcon"></span>
          <input id="searchInput" type="text" class="agy-fm-input" placeholder="搜索文件名…" />
          <button id="clearSearchBtn" type="button" class="agy-fm-search-clear" title="清空搜索"></button>
        </div>
        <div class="agy-fm-tabs" role="group" title="切换按文件名或按文件内容搜索">
          <button id="smodeNameBtn" type="button" class="agy-fm-tab" aria-selected="true">文件名</button>
          <button id="smodeContentBtn" type="button" class="agy-fm-tab" aria-selected="false">内容</button>
        </div>
      </div>
    </div>

    <div id="recentBar" class="agy-fm-recent-bar">
      <div class="agy-fm-subtabs">
        <button id="subGitBtn" type="button" class="agy-fm-subtab" aria-pressed="true">Git 变动</button>
        <button id="subMtimeBtn" type="button" class="agy-fm-subtab" aria-pressed="false">最近修改</button>
      </div>
      <span>右键行可看 Diff / 操作</span>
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
      <div id="batchBar" class="agy-fm-batch-bar">
        <span id="batchCount" class="agy-fm-meta">已选 0 项</span>
        <div class="agy-fm-row">
          <button id="batchInsertBtn" type="button" class="agy-fm-btn xs primary">批量插入</button>
          <button id="batchCopyFilesBtn" type="button" class="agy-fm-btn xs">拷贝文件</button>
          <button id="batchCopyBtn" type="button" class="agy-fm-btn xs">复制 @</button>
          <button id="batchClearBtn" type="button" class="agy-fm-btn xs">清空</button>
        </div>
      </div>
      <div id="vsplit" class="agy-fm-vsplit hidden" title="拖拽调整预览区高度"></div>
      <div id="previewPane" class="agy-fm-preview hidden">
        <div class="agy-fm-phead">
          <span class="agy-fm-ptitle-wrap">
            <span class="agy-fm-ico" id="previewIcon"></span>
            <span id="previewTitle" class="agy-fm-ptitle"></span>
          </span>
          <span id="previewMeta" class="agy-fm-badge"></span>
          <button id="locateTreeBtn" type="button" class="agy-fm-btn icon-sm" title="在文件树中定位"></button>
          <button id="expandPreviewBtn" type="button" class="agy-fm-btn icon-sm" title="放大窗口查看"></button>
          <button id="closePreviewBtn" type="button" class="agy-fm-btn icon-sm" title="收起预览"></button>
        </div>
        <div class="agy-fm-pbar">
          <button id="insertFileBtn" type="button" class="agy-fm-btn sm primary"></button>
          <button id="insertSnippetBtn" type="button" class="agy-fm-btn sm" style="display:none">插入选中代码</button>
          <button id="diffToggleBtn" type="button" class="agy-fm-btn sm" style="display:none"></button>
          <button id="insertDiffBtn" type="button" class="agy-fm-btn sm primary" style="display:none"></button>
          <button id="mdToggleBtn" type="button" class="agy-fm-btn sm" style="display:none"></button>
          <button id="hlToggleBtn" type="button" class="agy-fm-btn sm" style="display:none">高亮</button>
          <button id="jsonToggleBtn" type="button" class="agy-fm-btn sm" style="display:none">格式化</button>
          <button id="copyPathBtn" type="button" class="agy-fm-btn sm"></button>
          <button id="copyClipboardBtn" type="button" class="agy-fm-btn icon-sm" title="拷贝文件到系统剪贴板"></button>
          <button id="openFinderBtn" type="button" class="agy-fm-btn icon-sm" title="在访达中显示"></button>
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
        favorites: [],
        activeRoot: '',
        showHidden: false,
        searchQuery: '',
        searchMode: 'name',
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
        previewMode: 'code',
        diffData: null,
        syntaxHighlight: true,
        jsonFormatted: false,
        jsonPage: null,
        visibleLineLimit: 400,
        lastPrimaryUri: '',
        targetLine: null,
        mdRendered: false,
        lineStart: null,
        lineEnd: null,
        cdpStatus: { cdpReady: true, manualCommand: '', powertoolsEnabled: false }
      };

      const el = {
        brandTitle: document.getElementById('brandTitle'),
        wsCopyAbsBtn: document.getElementById('wsCopyAbsBtn'),
        wsFinderBtn: document.getElementById('wsFinderBtn'),
        wsVscodeBtn: document.getElementById('wsVscodeBtn'),
        wsIdeBtn: document.getElementById('wsIdeBtn'),
        wsTermBtn: document.getElementById('wsTermBtn'),
        countBadge: document.getElementById('countBadge'),
        rootSelect: document.getElementById('rootSelect'),
        favBtn: document.getElementById('favBtn'),
        newFileBtn: document.getElementById('newFileBtn'),
        newFolderBtn: document.getElementById('newFolderBtn'),
        customRootBtn: document.getElementById('customRootBtn'),
        customRootRow: document.getElementById('customRootRow'),
        customRootInput: document.getElementById('customRootInput'),
        applyRootBtn: document.getElementById('applyRootBtn'),
        hiddenBtn: document.getElementById('hiddenBtn'),
        refreshBtn: document.getElementById('refreshBtn'),
        tabTreeBtn: document.getElementById('tabTreeBtn'),
        tabRecentBtn: document.getElementById('tabRecentBtn'),
        multiBtn: document.getElementById('multiBtn'),
        recentCnt: document.getElementById('recentCnt'),
        recentBar: document.getElementById('recentBar'),
        subGitBtn: document.getElementById('subGitBtn'),
        subMtimeBtn: document.getElementById('subMtimeBtn'),
        searchIcon: document.getElementById('searchIcon'),
        searchInput: document.getElementById('searchInput'),
        clearSearchBtn: document.getElementById('clearSearchBtn'),
        smodeNameBtn: document.getElementById('smodeNameBtn'),
        smodeContentBtn: document.getElementById('smodeContentBtn'),
        cdpBanner: document.getElementById('cdpBanner'),
        cdpBannerText: document.getElementById('cdpBannerText'),
        relaunchBtn: document.getElementById('relaunchBtn'),
        copyCmdBtn: document.getElementById('copyCmdBtn'),
        retryCdpBtn: document.getElementById('retryCdpBtn'),
        splitPane: document.getElementById('splitPane'),
        treePane: document.getElementById('treePane'),
        batchBar: document.getElementById('batchBar'),
        batchCount: document.getElementById('batchCount'),
        batchInsertBtn: document.getElementById('batchInsertBtn'),
        batchCopyFilesBtn: document.getElementById('batchCopyFilesBtn'),
        batchCopyBtn: document.getElementById('batchCopyBtn'),
        batchClearBtn: document.getElementById('batchClearBtn'),
        vsplit: document.getElementById('vsplit'),
        previewPane: document.getElementById('previewPane'),
        previewIcon: document.getElementById('previewIcon'),
        previewTitle: document.getElementById('previewTitle'),
        previewMeta: document.getElementById('previewMeta'),
        locateTreeBtn: document.getElementById('locateTreeBtn'),
        expandPreviewBtn: document.getElementById('expandPreviewBtn'),
        closePreviewBtn: document.getElementById('closePreviewBtn'),
        insertFileBtn: document.getElementById('insertFileBtn'),
        insertSnippetBtn: document.getElementById('insertSnippetBtn'),
        diffToggleBtn: document.getElementById('diffToggleBtn'),
        insertDiffBtn: document.getElementById('insertDiffBtn'),
        mdToggleBtn: document.getElementById('mdToggleBtn'),
        hlToggleBtn: document.getElementById('hlToggleBtn'),
        jsonToggleBtn: document.getElementById('jsonToggleBtn'),
        copyPathBtn: document.getElementById('copyPathBtn'),
        copyClipboardBtn: document.getElementById('copyClipboardBtn'),
        openFinderBtn: document.getElementById('openFinderBtn'),
        openVscodeBtn: document.getElementById('openVscodeBtn'),
        openIdeBtn: document.getElementById('openIdeBtn'),
        openTermBtn: document.getElementById('openTermBtn'),
        lineRangeHint: document.getElementById('lineRangeHint'),
        previewBody: document.getElementById('previewBody'),
        toast: document.getElementById('toast')
      };

      el.brandTitle.innerHTML = ui.brandIcon(18) + '<span>File Tree</span>';
      el.wsCopyAbsBtn.innerHTML = ui.toolbarIcon('copy', 12);
      el.wsFinderBtn.innerHTML = ui.toolbarIcon('finder', 13);
      el.wsVscodeBtn.innerHTML = ui.toolbarIcon('vscode', 13);
      el.wsIdeBtn.innerHTML = ui.toolbarIcon('antigravity-ide', 13);
      el.wsTermBtn.innerHTML = ui.toolbarIcon('terminal', 13);
      el.favBtn.innerHTML = ui.toolbarIcon('star', 14);
      el.newFileBtn.innerHTML = ui.toolbarIcon('file-plus', 14);
      el.newFolderBtn.innerHTML = ui.toolbarIcon('folder-plus', 14);
      el.customRootBtn.innerHTML = ui.toolbarIcon('folder-open', 14);
      el.refreshBtn.innerHTML = ui.toolbarIcon('refresh', 14);
      el.multiBtn.innerHTML = ui.toolbarIcon('check-square', 12) + '<span>多选</span>';
      el.searchIcon.innerHTML = ui.toolbarIcon('search', 12);
      el.clearSearchBtn.innerHTML = ui.toolbarIcon('close', 11);
      el.locateTreeBtn.innerHTML = ui.toolbarIcon('locate', 13);
      el.expandPreviewBtn.innerHTML = ui.toolbarIcon('maximize', 13);
      el.closePreviewBtn.innerHTML = ui.toolbarIcon('close', 13);
      el.diffToggleBtn.innerHTML = ui.toolbarIcon('diff', 12) + '<span>Diff</span>';
      el.insertDiffBtn.innerHTML = ui.toolbarIcon('insert', 12) + '<span>插入 Diff</span>';
      el.copyPathBtn.innerHTML = ui.toolbarIcon('copy', 12) + '<span>路径</span>';
      el.copyClipboardBtn.innerHTML = ui.toolbarIcon('duplicate', 13);
      el.openFinderBtn.innerHTML = ui.toolbarIcon('finder', 13);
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

      let previewBackdropEl = null;
      function setPreviewExpanded(expanded) {
        const next = Boolean(expanded && el.previewPane && el.splitPane);
        state.previewExpanded = next;
        if (!next) {
          el.previewPane.classList.remove('expanded-modal');
          if (el.previewPane.parentElement !== el.splitPane) el.splitPane.appendChild(el.previewPane);
          if (previewBackdropEl) { previewBackdropEl.remove(); previewBackdropEl = null; }
          el.expandPreviewBtn.title = '放大窗口查看';
          el.expandPreviewBtn.innerHTML = ui.toolbarIcon('maximize', 13);
          return;
        }
        if (!previewBackdropEl) {
          previewBackdropEl = document.createElement('div');
          previewBackdropEl.className = 'agy-fm-preview-backdrop agy-fm-surface';
          previewBackdropEl.addEventListener('click', ev => {
            if (ev.target === previewBackdropEl) setPreviewExpanded(false);
          });
        }
        el.previewPane.classList.add('expanded-modal');
        previewBackdropEl.appendChild(el.previewPane);
        if (previewBackdropEl.parentElement !== document.body) document.body.appendChild(previewBackdropEl);
        el.expandPreviewBtn.title = '还原小窗口';
        el.expandPreviewBtn.innerHTML = ui.toolbarIcon('minimize', 13);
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

      function currentRootPath() {
        return decodeURIComponent(String(state.activeRoot || '').replace(/^file:\\/\\//i, ''));
      }

      let iconThemeLoading = null;
      function loadIconTheme() {
        if (ui.hasIconTheme && ui.hasIconTheme()) return Promise.resolve();
        if (!iconThemeLoading) {
          iconThemeLoading = apiFetch('/api/icon-theme', { method: 'GET' })
            .then(bundle => {
              if (ui.setIconTheme) ui.setIconTheme(bundle);
              renderTree();
              if (state.preview) renderPreview();
            })
            .catch(() => {});
        }
        return iconThemeLoading;
      }

      async function loadFavorites() {
        try {
          const res = await apiFetch('/api/favorites', { method: 'GET' });
          state.favorites = Array.isArray(res && res.favorites) ? res.favorites : [];
          syncFavBtn();
          renderRootSelect();
        } catch {}
      }

      function isCurrentFavored() {
        if (!state.activeRoot) return false;
        const curPath = currentRootPath();
        return state.favorites.some(f => f.uri === state.activeRoot || f.path === curPath);
      }

      function syncFavBtn() {
        const fav = isCurrentFavored();
        el.favBtn.classList.toggle('star-active', fav);
        el.favBtn.title = fav ? '取消收藏当前工作区' : '收藏当前工作区';
        el.favBtn.innerHTML = ui.toolbarIcon(fav ? 'star-filled' : 'star', 14);
      }

      async function toggleCurrentFavorite() {
        if (!state.activeRoot) return;
        try {
          const res = await apiFetch('/api/favorites/toggle', {
            method: 'POST',
            body: JSON.stringify({ root: state.activeRoot })
          });
          state.favorites = Array.isArray(res && res.favorites) ? res.favorites : [];
          syncFavBtn();
          renderRootSelect();
          showToast(res && res.favored ? '已收藏该工作区' : '已取消收藏');
        } catch (err) {
          showToast(err.message || '收藏失败', true);
        }
      }

      function syncMultiBar() {
        el.multiBtn.classList.toggle('active', state.multiMode);
        const show = state.multiMode || state.selectedSet.size > 0;
        el.batchBar.classList.toggle('show', show);
        el.batchCount.textContent = '已选 ' + state.selectedSet.size + ' 项';
      }

      async function batchInsert() {
        const items = Array.from(state.selectedSet);
        if (!items.length) return;
        let ok = 0;
        for (const rel of items) {
          try {
            await apiFetch('/api/insert', {
              method: 'POST',
              body: JSON.stringify({
                root: state.activeRoot,
                path: rel,
                conversationId: (window.sidecar && window.sidecar.conversationId) || '',
                insertMode: 'auto'
              })
            });
            ok++;
          } catch {}
        }
        if (ok) showToast('已批量插入 ' + ok + '/' + items.length + ' 项到会话框');
        else showToast('批量插入失败（请确认调试端口已就绪）', true);
      }

      async function batchCopyRefs() {
        const items = Array.from(state.selectedSet);
        if (!items.length) return;
        const text = items.map(r => (r ? ('@' + r) : ('@' + currentRootEntry().name))).join(' ');
        try {
          await navigator.clipboard.writeText(text);
          showToast('已复制 ' + items.length + ' 个 @引用');
        } catch (err) {
          showToast('复制失败：' + err.message, true);
        }
      }

      async function batchCopyFiles() {
        const items = Array.from(state.selectedSet);
        if (!items.length || !state.activeRoot) return;
        try {
          const res = await apiFetch('/api/copy-clipboard', {
            method: 'POST',
            body: JSON.stringify({ root: state.activeRoot, paths: items })
          });
          showToast('已拷贝 ' + (res.name || (items.length + ' 项')) + ' 到系统剪贴板（可在访达 Cmd+V 粘贴）');
        } catch (err) {
          showToast(err.message || '批量拷贝到剪贴板失败', true);
        }
      }

      async function insertDiffEntry(relPath) {
        if (!state.activeRoot) return;
        try {
          const res = await apiFetch('/api/insert-diff', {
            method: 'POST',
            body: JSON.stringify({
              root: state.activeRoot,
              path: relPath,
              conversationId: (window.sidecar && window.sidecar.conversationId) || ''
            })
          });
          showToast('已插入 Diff：' + (res.name || relPath));
        } catch (err) {
          const fallbackText = err && err.data && err.data.fallbackText;
          if (fallbackText && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            try {
              await navigator.clipboard.writeText(fallbackText);
              showToast('未检测到调试端口，已复制 Diff 到剪贴板，按 Cmd+V 即可粘贴');
              return;
            } catch {}
          }
          showToast(err.message || '插入 Diff 失败', true);
        }
      }

      async function locateInTree(relPath) {
        if (!state.activeRoot || !relPath) return;
        state.activeTab = 'tree';
        state.searchQuery = '';
        state.searchResults = null;
        state.contentMatches = null;
        el.searchInput.value = '';
        el.clearSearchBtn.style.display = 'none';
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
        const row = el.treePane.querySelector('.agy-fm-node.selected');
        if (row && typeof row.scrollIntoView === 'function') {
          row.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }

      async function refreshParentAndRecent(parentRel) {
        state.dirCache.delete(parentRel || '');
        try { await loadDir(parentRel || ''); } catch {}
        await loadRecent().catch(() => null);
        renderTree();
      }

      async function promptNewEntry(parentRel, isDirectory) {
        if (!state.activeRoot) return;
        const name = await ui.showInputModal({
          title: isDirectory ? '新建文件夹' : '新建文件',
          placeholder: isDirectory ? '例如 components/ui' : '例如 index.ts',
          confirmText: '创建'
        });
        if (!name || !name.trim()) return;
        try {
          const res = await apiFetch('/api/create', {
            method: 'POST',
            body: JSON.stringify({ root: state.activeRoot, parentPath: parentRel || '', name: name.trim(), isDirectory })
          });
          state.expanded.add(parentRel || '');
          await refreshParentAndRecent(parentRel || '');
          showToast('已创建：' + res.relPath);
          if (!isDirectory && res.relPath) {
            await locateInTree(res.relPath);
            void openPreview(res.relPath);
          }
        } catch (err) {
          showToast(err.message || '创建失败', true);
        }
      }

      async function promptRenameEntry(entry) {
        if (!state.activeRoot || !entry || !entry.relPath) return;
        const nextName = await ui.showInputModal({
          title: '重命名',
          defaultValue: entry.name,
          confirmText: '重命名'
        });
        if (!nextName || !nextName.trim() || nextName.trim() === entry.name) return;
        try {
          const res = await apiFetch('/api/rename', {
            method: 'POST',
            body: JSON.stringify({ root: state.activeRoot, path: entry.relPath, newName: nextName.trim() })
          });
          const parentRel = entry.relPath.includes('/') ? entry.relPath.slice(0, entry.relPath.lastIndexOf('/')) : '';
          state.dirCache.clear();
          if (state.selectedRel === entry.relPath) state.selectedRel = res.relPath;
          await refreshParentAndRecent(parentRel);
          for (const dir of state.expanded) {
            if (dir && !state.dirCache.has(dir)) { try { await loadDir(dir); } catch {} }
          }
          renderTree();
          if (state.preview && state.preview.relPath === entry.relPath) void openPreview(res.relPath);
          showToast('已重命名为 ' + res.name);
        } catch (err) {
          showToast(err.message || '重命名失败', true);
        }
      }

      async function duplicateItem(entry) {
        if (!state.activeRoot || !entry || !entry.relPath) return;
        try {
          const res = await apiFetch('/api/duplicate', {
            method: 'POST',
            body: JSON.stringify({ root: state.activeRoot, path: entry.relPath })
          });
          const parentRel = entry.relPath.includes('/') ? entry.relPath.slice(0, entry.relPath.lastIndexOf('/')) : '';
          await refreshParentAndRecent(parentRel);
          showToast('已创建副本：' + res.relPath);
        } catch (err) {
          showToast(err.message || '创建副本失败', true);
        }
      }

      function copyItemToStage(entry) {
        if (!entry || !entry.relPath) return;
        state.copiedEntry = { relPath: entry.relPath, name: entry.name, isDirectory: Boolean(entry.isDirectory) };
        showToast('已拷贝「' + entry.name + '」，可在目标目录右键粘贴');
      }

      async function pasteIntoDir(destDirRel) {
        if (!state.activeRoot || !state.copiedEntry || !state.copiedEntry.relPath) return;
        try {
          const res = await apiFetch('/api/copy-to-dir', {
            method: 'POST',
            body: JSON.stringify({ root: state.activeRoot, srcPath: state.copiedEntry.relPath, destDir: destDirRel || '' })
          });
          state.expanded.add(destDirRel || '');
          await refreshParentAndRecent(destDirRel || '');
          showToast('已粘贴到：' + res.relPath);
        } catch (err) {
          showToast(err.message || '粘贴失败', true);
        }
      }

      async function copyToSystemClipboard(relPath) {
        if (!state.activeRoot) return;
        try {
          const res = await apiFetch('/api/copy-clipboard', {
            method: 'POST',
            body: JSON.stringify({ root: state.activeRoot, path: relPath || '' })
          });
          showToast('已拷贝「' + (res.name || '文件') + '」到系统剪贴板');
        } catch (err) {
          showToast(err.message || '拷贝到剪贴板失败', true);
        }
      }

      async function confirmTrashEntry(entry) {
        if (!state.activeRoot || !entry || !entry.relPath) return;
        const confirmed = await ui.showConfirmModal({
          title: '移入废纸篓',
          message: '确定要将「' + entry.relPath + '」移入废纸篓吗？',
          confirmText: '移入废纸篓',
          danger: true
        });
        if (!confirmed) return;
        try {
          await apiFetch('/api/trash', {
            method: 'POST',
            body: JSON.stringify({ root: state.activeRoot, path: entry.relPath })
          });
          state.selectedSet.delete(entry.relPath);
          syncMultiBar();
          const parentRel = entry.relPath.includes('/') ? entry.relPath.slice(0, entry.relPath.lastIndexOf('/')) : '';
          if (state.preview && state.preview.relPath === entry.relPath) {
            state.preview = null;
            state.selectedRel = '';
            el.vsplit.classList.add('hidden');
            el.previewPane.classList.add('hidden');
          }
          state.dirCache.clear();
          await refreshParentAndRecent(parentRel);
          for (const dir of state.expanded) {
            if (dir && !state.dirCache.has(dir)) { try { await loadDir(dir); } catch {} }
          }
          renderTree();
          showToast('已移入废纸篓：' + entry.relPath);
        } catch (err) {
          showToast(err.message || '移入废纸篓失败', true);
        }
      }

      let fsRefreshTimer = null;
      let lastFocusRefresh = 0;
      let eventSource = null;
      function scheduleWorkspaceRefresh() {
        if (!state.activeRoot) return;
        clearTimeout(fsRefreshTimer);
        fsRefreshTimer = setTimeout(async () => {
          if (!state.activeRoot) return;
          state.dirCache.clear();
          for (const dir of state.expanded) {
            try { await loadDir(dir); } catch {}
          }
          await loadRecent().catch(() => null);
          renderTree();
          if (state.preview && state.preview.relPath && state.previewMode === 'diff') {
            try {
              const qs = new URLSearchParams({ root: state.activeRoot, path: state.preview.relPath });
              state.diffData = await apiFetch('/api/diff?' + qs.toString(), { method: 'GET' });
              renderPreview();
            } catch {}
          }
        }, 200);
      }

      function reconnectEvents() {
        if (eventSource) {
          try { eventSource.close(); } catch {}
          eventSource = null;
        }
        if (!state.activeRoot || typeof EventSource !== 'function') return;
        const p = new URLSearchParams(window.location.search);
        const t = p.get('token') || '';
        const qs = new URLSearchParams({ root: state.activeRoot });
        if (t) qs.set('token', t);
        try {
          eventSource = new EventSource('/api/events?' + qs.toString());
          eventSource.onmessage = () => scheduleWorkspaceRefresh();
        } catch {}
      }

      function showRowContextMenu(x, y, entry) {
        closeContextMenu();
        const menu = document.createElement('div');
        menu.className = 'agy-fm-ctx-menu agy-fm-surface';
        menu.setAttribute('role', 'menu');
        const addItem = (iconName, label, onClick, disabled, danger) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'agy-fm-ctx-item' + (danger ? ' danger' : '');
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
        const isRoot = Boolean(entry.isRoot);
        const parentRel = entry.isDirectory ? entry.relPath : (entry.relPath.includes('/') ? entry.relPath.slice(0, entry.relPath.lastIndexOf('/')) : '');
        addItem('insert', '插入到会话框', () => void insertEntry(entry.relPath), isDeleted);
        if (!entry.isDirectory && !isDeleted) {
          addItem('diff', '查看 Git Diff', () => void openPreview(entry.relPath, null, 'diff'));
        }
        addItem('locate', '在文件树中定位', () => void locateInTree(entry.relPath), isDeleted || isRoot);
        addSep();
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
        addItem('duplicate', '拷贝（用于站内粘贴）', () => copyItemToStage(entry), isDeleted || isRoot);
        if (!isRoot && !isDeleted) {
          addItem('duplicate', '创建副本', () => void duplicateItem(entry));
        }
        if (entry.isDirectory && !isDeleted && state.copiedEntry) {
          addItem('paste', '粘贴「' + state.copiedEntry.name + '」到此处', () => void pasteIntoDir(entry.relPath));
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
          addItem('trash', '移入废纸篓…', () => void confirmTrashEntry(entry), false, true);
          addSep();
        }
        addItem('finder', '在访达中显示', () => void openInApp(entry.relPath, 'finder'), isDeleted);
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

      async function loadJsonPage(lineOffset) {
        if (!state.activeRoot || !state.preview) return;
        try {
          const qs = new URLSearchParams({
            root: state.activeRoot,
            path: state.preview.relPath,
            lineOffset: String(Math.max(0, lineOffset || 0)),
            lineLimit: '400'
          });
          const page = await apiFetch('/api/preview-json?' + qs.toString(), { method: 'GET' });
          state.jsonPage = page;
          state.jsonFormatted = true;
          state.previewMode = 'code';
          renderPreview();
          el.previewBody.scrollTop = 0;
        } catch (err) {
          showToast(err.message || 'JSON 解析失败', true);
        }
      }

      async function loadMorePreviewBytes() {
        if (!state.activeRoot || !state.preview || !state.preview.hasMoreBytes) return;
        try {
          const qs = new URLSearchParams({
            root: state.activeRoot,
            path: state.preview.relPath,
            offset: String(state.preview.nextOffset || 0)
          });
          const next = await apiFetch('/api/preview?' + qs.toString(), { method: 'GET' });
          if (next.kind === 'text') {
            state.preview = Object.assign({}, state.preview, {
              lines: state.preview.lines.concat(next.lines),
              lineCount: state.preview.lineCount + next.lines.length,
              text: state.preview.text + next.text,
              nextOffset: next.nextOffset,
              hasMoreBytes: next.hasMoreBytes,
              truncated: Boolean(next.hasMoreBytes || state.preview.byteOffset > 0)
            });
            state.visibleLineLimit += next.lines.length;
            renderPreview();
          }
        } catch (err) {
          showToast(err.message || '加载后续内容失败', true);
        }
      }

      async function openPreview(relPath, targetLine, mode) {
        if (!state.activeRoot) return;
        const nextMode = mode || 'code';
        state.selectedRel = relPath;
        state.lineStart = targetLine || null;
        state.lineEnd = targetLine || null;
        state.targetLine = targetLine || null;
        state.visibleLineLimit = targetLine ? Math.max(400, targetLine + 100) : 400;
        state.previewMode = nextMode;
        state.diffData = null;
        state.jsonFormatted = false;
        state.jsonPage = null;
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
          if (nextMode === 'diff') {
            state.diffData = await apiFetch('/api/diff?' + qs.toString(), { method: 'GET' }).catch(err => ({ ok: false, reason: err.message }));
          }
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
        if (p.kind === 'text' && state.jsonFormatted && state.jsonPage) {
          el.previewMeta.textContent = ui.formatSize(p.size) + ' · ' + state.jsonPage.summary + ' · 共 ' + state.jsonPage.totalLines + ' 行';
        } else {
          el.previewMeta.textContent = p.kind === 'text'
            ? ui.formatSize(p.size) + ' · ' + p.lineCount + ' 行' + (p.hasMoreBytes ? '+' : '') + (p.truncated ? ' (分段)' : '')
            : ui.formatSize(p.size);
        }

        const isJson = p.kind === 'text' && /\\.json$/i.test(p.name || '');
        el.mdToggleBtn.style.display = p.kind === 'text' && p.isMarkdown ? 'inline-flex' : 'none';
        el.mdToggleBtn.classList.toggle('active', state.previewMode === 'md');
        el.mdToggleBtn.innerHTML = ui.toolbarIcon('eye', 12) + '<span>' + (state.mdRendered ? '源码' : '渲染') + '</span>';
        el.diffToggleBtn.style.display = p.kind === 'text' ? 'inline-flex' : 'none';
        el.diffToggleBtn.classList.toggle('active', state.previewMode === 'diff');
        el.insertDiffBtn.style.display = state.previewMode === 'diff' && state.diffData && state.diffData.hasDiff ? 'inline-flex' : 'none';
        el.hlToggleBtn.style.display = p.kind === 'text' && state.previewMode === 'code' ? 'inline-flex' : 'none';
        el.hlToggleBtn.classList.toggle('active', state.syntaxHighlight);
        el.jsonToggleBtn.style.display = isJson && state.previewMode === 'code' ? 'inline-flex' : 'none';
        el.jsonToggleBtn.classList.toggle('active', state.jsonFormatted);

        const hasRange = p.kind === 'text' && state.previewMode === 'code' && state.lineStart !== null;
        el.insertSnippetBtn.style.display = hasRange ? 'inline-flex' : 'none';
        if (hasRange) {
          const s = Math.min(state.lineStart, state.lineEnd || state.lineStart);
          const e = Math.max(state.lineStart, state.lineEnd || state.lineStart);
          el.lineRangeHint.textContent = s === e ? ('L' + s) : ('L' + s + '-L' + e);
          el.insertFileBtn.innerHTML = ui.toolbarIcon('insert', 12) + '<span>插入引用 (L' + s + (s === e ? '' : '-L' + e) + ')</span>';
        } else {
          el.lineRangeHint.textContent = state.previewMode === 'diff' ? 'Git Diff' : (p.kind === 'text' ? '点击行号选范围' : '');
          el.insertFileBtn.innerHTML = ui.toolbarIcon('insert', 12) + '<span>插入会话框</span>';
        }

        if (state.previewMode === 'diff') {
          if (!state.diffData) {
            el.previewBody.innerHTML = '<div class="agy-fm-empty">正在读取 Git Diff…</div>';
            return;
          }
          if (!state.diffData.ok || !state.diffData.hasDiff) {
            el.previewBody.innerHTML = '<div class="agy-fm-empty">' + ui.escapeHtml(state.diffData.reason || '当前文件无 Git Diff 改动') + '</div>';
            return;
          }
          el.previewBody.innerHTML = '';
          el.previewBody.appendChild(ui.renderDiffTable(state.diffData));
          return;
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
        if (p.kind === 'text' && state.previewMode === 'md' && p.isMarkdown) {
          el.previewBody.innerHTML = '<div class="agy-fm-md">' + ui.renderSimpleMarkdown(p.text) + '</div>';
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
          tr.className = 'agy-fm-line' + (ln >= s && ln <= e ? ' hl' : '');
          if (state.targetLine && ln === state.targetLine) targetRowEl = tr;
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
          const tooLong = lineText.length > 1500;
          if (tooLong) hasOversizeLine = true;
          const clipped = lineText.length > 4000 ? (lineText.slice(0, 4000) + ' … [单行过长已截断，共 ' + lineText.length + ' 字符]') : lineText;
          if (state.syntaxHighlight && !tooLong) tdSrc.innerHTML = ui.highlightCodeLine(clipped, ext);
          else tdSrc.textContent = clipped || ' ';
          tr.appendChild(tdLn);
          tr.appendChild(tdSrc);
          tbody.appendChild(tr);
        }
        table.appendChild(tbody);
        el.previewBody.innerHTML = '';
        el.previewBody.appendChild(table);
        if (isPagedJson || lines.length > renderCount || p.hasMoreBytes || (isJson && !state.jsonFormatted && (p.truncated || hasOversizeLine))) {
          const foot = document.createElement('div');
          foot.className = 'agy-fm-preview-foot';
          const info = document.createElement('span');
          const acts = document.createElement('div');
          acts.className = 'agy-fm-row';
          if (isPagedJson) {
            const endLn = baseLineNum + Math.max(0, lines.length - 1);
            info.textContent = 'JSON 分页：L' + baseLineNum + '-L' + endLn + ' / 共 ' + state.jsonPage.totalLines + ' 行';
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
            info.textContent = '已渲染 ' + renderCount + ' / ' + lines.length + ' 行' + (p.hasMoreBytes ? ('（文件 ' + ui.formatSize(p.size) + '）') : '');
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
          el.previewBody.appendChild(foot);
        }
        if (targetRowEl) {
          state.targetLine = null;
          requestAnimationFrame(() => targetRowEl.scrollIntoView({ block: 'center', behavior: 'smooth' }));
        }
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
              void openPreview(entry.relPath, null, 'diff');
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
              state.searchQuery = '';
              state.searchResults = null;
              state.contentMatches = null;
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

      function createContentMatchRow(match) {
        const row = document.createElement('div');
        row.className = 'agy-fm-match-row';
        row.title = match.relPath + ':' + match.line;
        row.innerHTML = '<div class="agy-fm-match-head"><span class="agy-fm-match-path">' + ui.escapeHtml(match.relPath) + '</span><span class="agy-fm-match-ln">L' + match.line + '</span></div><div class="agy-fm-match-code">' + ui.escapeHtml(match.text) + '</div>';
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
        el.treePane.innerHTML = '';
        syncTabsUi();
        syncMultiBar();
        if (!state.activeRoot) {
          el.countBadge.textContent = '0';
          el.treePane.innerHTML = '<div class="agy-fm-empty">未检测到当前工作区，可点击右上角目录按钮打开任意本地文件夹。</div>';
          return;
        }
        if (state.searchMode === 'content' && state.contentMatches !== null) {
          el.countBadge.textContent = String(state.contentMatches.length);
          if (!state.contentMatches.length) {
            el.treePane.innerHTML = '<div class="agy-fm-empty">未在工作区文件中搜索到匹配内容</div>';
            return;
          }
          const frag = document.createDocumentFragment();
          for (const m of state.contentMatches) frag.appendChild(createContentMatchRow(m));
          el.treePane.appendChild(frag);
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
        setPreviewExpanded(false);
        state.activeRoot = rootVal || '';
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
        el.vsplit.classList.add('hidden');
        el.previewPane.classList.add('hidden');
        renderRootSelect();
        syncFavBtn();
        syncMultiBar();
        syncTabsUi();
        renderTree();
        reconnectEvents();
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
        const seen = new Set();
        const combined = [];
        const addRoot = (r, label) => {
          const clean = String(r || '').trim();
          if (!clean || seen.has(clean)) return;
          seen.add(clean);
          combined.push({ uri: clean, label: label || '' });
        };
        if (state.activeRoot) addRoot(state.activeRoot);
        for (const r of state.roots) addRoot(r);
        for (const f of state.favorites || []) addRoot(f.uri, f.label);
        if (!combined.length) {
          const opt = document.createElement('option');
          opt.value = '';
          opt.textContent = '（无工作区）';
          el.rootSelect.appendChild(opt);
          return;
        }
        const favSet = new Set((state.favorites || []).map(f => f.uri));
        for (const item of combined) {
          const opt = document.createElement('option');
          opt.value = item.uri;
          const clean = item.uri.replace(/^file:\\/\\//i, '');
          const parts = clean.split('/').filter(Boolean);
          const name = item.label || parts[parts.length - 1] || clean;
          opt.textContent = (favSet.has(item.uri) ? '★ ' : '') + name + ' — ' + decodeURIComponent(clean);
          if (item.uri === state.activeRoot) opt.selected = true;
          el.rootSelect.appendChild(opt);
        }
      }

      function applyWorkspaceUris(uris) {
        const clean = Array.isArray(uris) ? uris.filter(Boolean) : [];
        state.roots = clean;
        const primary = clean[0] || '';
        const primaryChanged = primary && primary !== state.lastPrimaryUri;
        if (primaryChanged) state.lastPrimaryUri = primary;
        if (clean.length && (primaryChanged || !state.activeRoot || !clean.includes(state.activeRoot))) {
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
      el.wsFinderBtn.addEventListener('click', () => void openInApp('', 'finder'));
      el.wsVscodeBtn.addEventListener('click', () => void openInApp('', 'vscode'));
      el.wsIdeBtn.addEventListener('click', () => void openInApp('', 'antigravity-ide'));
      el.wsTermBtn.addEventListener('click', () => void openInApp('', 'terminal'));
      el.favBtn.addEventListener('click', () => void toggleCurrentFavorite());
      el.newFileBtn.addEventListener('click', () => void promptNewEntry('', false));
      el.newFolderBtn.addEventListener('click', () => void promptNewEntry('', true));
      el.multiBtn.addEventListener('click', () => {
        state.multiMode = !state.multiMode;
        if (!state.multiMode) state.selectedSet.clear();
        syncMultiBar();
        renderTree();
      });
      el.batchInsertBtn.addEventListener('click', () => void batchInsert());
      el.batchCopyFilesBtn.addEventListener('click', () => void batchCopyFiles());
      el.batchCopyBtn.addEventListener('click', () => void batchCopyRefs());
      el.batchClearBtn.addEventListener('click', () => {
        state.selectedSet.clear();
        state.multiMode = false;
        syncMultiBar();
        renderTree();
      });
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
        if (ev.key === 'Escape') {
          closeContextMenu();
          if (state.previewExpanded) setPreviewExpanded(false);
        }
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
      const runSearch = () => {
        const q = el.searchInput.value.trim();
        state.searchQuery = q;
        el.clearSearchBtn.style.display = q ? 'inline-flex' : 'none';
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
            const qs = new URLSearchParams({
              root: state.activeRoot,
              q,
              hidden: state.showHidden ? '1' : '0'
            });
            if (state.searchMode === 'content') {
              const data = await apiFetch('/api/search-content?' + qs.toString(), { method: 'GET' });
              state.searchResults = null;
              state.contentMatches = data.matches || [];
            } else {
              const data = await apiFetch('/api/search?' + qs.toString(), { method: 'GET' });
              state.contentMatches = null;
              state.searchResults = data.results || [];
            }
            renderTree();
          } catch (err) {
            showToast(err.message, true);
          }
        }, 180);
      };
      const setSearchMode = mode => {
        state.searchMode = mode;
        el.smodeNameBtn.setAttribute('aria-selected', mode === 'name' ? 'true' : 'false');
        el.smodeContentBtn.setAttribute('aria-selected', mode === 'content' ? 'true' : 'false');
        el.searchInput.placeholder = mode === 'content' ? '搜索文件内容…' : '搜索文件名…';
        runSearch();
      };
      el.smodeNameBtn.addEventListener('click', () => setSearchMode('name'));
      el.smodeContentBtn.addEventListener('click', () => setSearchMode('content'));
      el.searchInput.addEventListener('input', runSearch);
      el.clearSearchBtn.addEventListener('click', () => {
        el.searchInput.value = '';
        state.searchQuery = '';
        state.searchResults = null;
        state.contentMatches = null;
        el.clearSearchBtn.style.display = 'none';
        renderTree();
      });

      el.locateTreeBtn.addEventListener('click', () => {
        if (state.preview && state.preview.relPath) {
          setPreviewExpanded(false);
          void locateInTree(state.preview.relPath);
        }
      });
      el.expandPreviewBtn.addEventListener('click', () => {
        setPreviewExpanded(!state.previewExpanded);
      });
      el.closePreviewBtn.addEventListener('click', () => {
        setPreviewExpanded(false);
        el.vsplit.classList.add('hidden');
        el.previewPane.classList.add('hidden');
      });
      el.diffToggleBtn.addEventListener('click', async () => {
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
          const qs = new URLSearchParams({ root: state.activeRoot, path: state.preview.relPath });
          state.diffData = await apiFetch('/api/diff?' + qs.toString(), { method: 'GET' });
          renderPreview();
        } catch (err) {
          state.diffData = { ok: false, reason: err.message };
          renderPreview();
        }
      });
      el.insertDiffBtn.addEventListener('click', () => {
        if (!state.preview) return;
        void insertDiffEntry(state.preview.relPath);
      });
      el.mdToggleBtn.addEventListener('click', () => {
        state.mdRendered = !state.mdRendered;
        state.previewMode = state.mdRendered ? 'md' : 'code';
        renderPreview();
      });
      el.hlToggleBtn.addEventListener('click', () => {
        state.syntaxHighlight = !state.syntaxHighlight;
        renderPreview();
      });
      el.jsonToggleBtn.addEventListener('click', () => {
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
      el.copyClipboardBtn.addEventListener('click', () => {
        if (!state.preview) return;
        void copyToSystemClipboard(state.preview.relPath);
      });
      el.openFinderBtn.addEventListener('click', () => {
        if (!state.preview) return;
        void openInApp(state.preview.relPath, 'finder');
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

      window.addEventListener('focus', () => {
        if (!state.activeRoot) return;
        const now = Date.now();
        if (now - lastFocusRefresh < 2000) return;
        lastFocusRefresh = now;
        scheduleWorkspaceRefresh();
      });

      void refreshCdpStatus();
      void loadIconTheme();
      void loadFavorites();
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

  const sseClients = new Set();
  const watcher = createWorkspaceWatcher({
    debounceMs: 380,
    onChange: info => {
      const payload = `data: ${JSON.stringify(info)}\n\n`;
      for (const clientRes of sseClients) {
        try { clientRes.write(payload); } catch {}
      }
    }
  });

  const deliverInsert = async (res, payload, body) => {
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
      if (req.method === 'GET' && url.pathname === '/api/events') {
        const root = url.searchParams.get('root') || '';
        if (root) {
          try { watcher.watchRoot(root); } catch {}
        }
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive'
        });
        res.write(': ok\n\n');
        sseClients.add(res);
        req.on('close', () => sseClients.delete(res));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/tree') {
        const root = url.searchParams.get('root') || '';
        const rel = url.searchParams.get('path') || '';
        const showHidden = url.searchParams.get('hidden') === '1';
        if (root) watcher.watchRoot(root);
        return json(res, 200, listDir(root, rel, { showHidden }));
      }
      if (req.method === 'GET' && url.pathname === '/api/recent') {
        const root = url.searchParams.get('root') || '';
        const showHidden = url.searchParams.get('hidden') === '1';
        if (root) watcher.watchRoot(root);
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
      if (req.method === 'GET' && url.pathname === '/api/search-content') {
        const root = url.searchParams.get('root') || '';
        const q = url.searchParams.get('q') || '';
        const showHidden = url.searchParams.get('hidden') === '1';
        return json(res, 200, searchContent(root, q, { showHidden }));
      }
      if (req.method === 'GET' && url.pathname === '/api/preview') {
        const root = url.searchParams.get('root') || '';
        const rel = url.searchParams.get('path') || '';
        const offset = Number(url.searchParams.get('offset') || 0);
        return json(res, 200, readPreview(root, rel, { offset, maxTextBytes: 128 * 1024 }));
      }
      if (req.method === 'GET' && url.pathname === '/api/preview-json') {
        const root = url.searchParams.get('root') || '';
        const rel = url.searchParams.get('path') || '';
        const lineOffset = Number(url.searchParams.get('lineOffset') || 0);
        const lineLimit = Number(url.searchParams.get('lineLimit') || 400);
        return json(res, 200, readFormattedJsonPage(root, rel, { lineOffset, lineLimit }));
      }
      if (req.method === 'GET' && url.pathname === '/api/diff') {
        const root = url.searchParams.get('root') || '';
        const rel = url.searchParams.get('path') || '';
        return json(res, 200, readGitDiff(root, rel));
      }
      if (req.method === 'POST' && url.pathname === '/api/insert') {
        const body = await readJsonBody(req);
        const payload = prepareAttach(body.root || '', body.path || '', {
          startLine: body.startLine,
          endLine: body.endLine,
          insertMode: body.insertMode || 'auto'
        });
        return await deliverInsert(res, payload, body);
      }
      if (req.method === 'POST' && url.pathname === '/api/insert-diff') {
        const body = await readJsonBody(req);
        const payload = prepareDiffAttach(body.root || '', body.path || '');
        return await deliverInsert(res, payload, body);
      }
      if (req.method === 'POST' && url.pathname === '/api/create') {
        const body = await readJsonBody(req);
        return json(res, 200, createEntry(body.root || '', body.parentPath || '', body.name || '', {
          isDirectory: Boolean(body.isDirectory)
        }));
      }
      if (req.method === 'POST' && url.pathname === '/api/rename') {
        const body = await readJsonBody(req);
        return json(res, 200, renameEntry(body.root || '', body.path || '', body.newName || ''));
      }
      if (req.method === 'POST' && url.pathname === '/api/duplicate') {
        const body = await readJsonBody(req);
        return json(res, 200, duplicateEntry(body.root || '', body.path || ''));
      }
      if (req.method === 'POST' && url.pathname === '/api/copy-to-dir') {
        const body = await readJsonBody(req);
        return json(res, 200, copyEntryToDir(body.root || '', body.srcPath || '', body.destDir || ''));
      }
      if (req.method === 'POST' && url.pathname === '/api/trash') {
        const body = await readJsonBody(req);
        return json(res, 200, trashEntry(body.root || '', body.path || ''));
      }
      if (req.method === 'POST' && url.pathname === '/api/copy-clipboard') {
        const body = await readJsonBody(req);
        const target = Array.isArray(body.paths) && body.paths.length ? body.paths : (body.path || '');
        return json(res, 200, copyFileToSystemClipboard(body.root || '', target));
      }
      if (req.method === 'GET' && url.pathname === '/api/favorites') {
        return json(res, 200, { favorites: listFavorites() });
      }
      if (req.method === 'GET' && url.pathname === '/api/icon-theme') {
        return json(res, 200, getIconThemeBundle());
      }
      if (req.method === 'POST' && url.pathname === '/api/favorites/toggle') {
        const body = await readJsonBody(req);
        return json(res, 200, toggleFavorite(body.root || '', { label: body.label }));
      }
      if (req.method === 'GET' && url.pathname === '/api/settings') {
        return json(res, 200, getSettings());
      }
      if (req.method === 'POST' && url.pathname === '/api/settings') {
        const body = await readJsonBody(req);
        return json(res, 200, updateSettings(body.options || {}));
      }
      if (req.method === 'GET' && url.pathname === '/api/launcher/status') {
        return json(res, 200, inspectMacDirectLauncher());
      }
      if (req.method === 'POST' && url.pathname === '/api/launcher/create') {
        return json(res, 200, createMacDirectLauncher());
      }
      if (req.method === 'POST' && url.pathname === '/api/launcher/remove') {
        return json(res, 200, removeMacDirectLauncher());
      }
      if (req.method === 'POST' && url.pathname === '/api/launcher/reveal') {
        return json(res, 200, revealMacDirectLauncher());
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
        close: () => new Promise(done => {
          try { watcher.close(); } catch {}
          for (const clientRes of sseClients) {
            try { clientRes.end(); } catch {}
          }
          sseClients.clear();
          server.close(() => done());
        })
      });
    });
  });
}
