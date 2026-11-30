import { timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { listDir, prepareAttach, readPreview, searchFiles } from './fs-service.mjs';
import { insertIntoComposer, probeCdpStatus, scheduleRelaunchWithDebugPort } from './cdp-inserter.mjs';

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
    :root {
      color-scheme: light dark;
      --fm-bg: var(--background, #ffffff);
      --fm-fg: var(--foreground, #18181b);
      --fm-card: var(--card, #f8fafc);
      --fm-muted: var(--muted-foreground, #71717a);
      --fm-border: var(--border, rgba(120, 120, 140, 0.22));
      --fm-secondary: var(--secondary, rgba(120, 120, 140, 0.12));
      --fm-primary: var(--primary, #2563eb);
      --fm-primary-fg: var(--primary-foreground, #ffffff);
      --fm-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; padding: 0; background: var(--fm-bg); color: var(--fm-fg); font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .app { display: flex; flex-direction: column; height: 100%; overflow: hidden; }
    .toolbar { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; border-bottom: 1px solid var(--fm-border); background: var(--fm-bg); flex: none; }
    .row { display: flex; align-items: center; gap: 6px; min-width: 0; }
    select, input[type="text"] {
      min-width: 0; flex: 1; height: 28px; padding: 0 8px; border-radius: 6px;
      border: 1px solid var(--fm-border); background: var(--fm-card); color: var(--fm-fg);
      font: inherit; font-size: 12px; outline: none;
    }
    select:focus, input[type="text"]:focus { border-color: var(--fm-primary); }
    button {
      height: 28px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--fm-border);
      background: var(--fm-secondary); color: var(--fm-fg); font: inherit; font-size: 12px;
      cursor: pointer; white-space: nowrap; flex: none; display: inline-flex; align-items: center; gap: 4px;
    }
    button:hover { filter: brightness(1.06); }
    button.primary { background: var(--fm-primary); color: var(--fm-primary-fg); border-color: transparent; }
    button.active { border-color: var(--fm-primary); color: var(--fm-primary); }
    button.sm { height: 22px; padding: 0 6px; font-size: 11px; border-radius: 5px; }
    button:disabled { opacity: 0.5; cursor: not-allowed; }
    .cdp-banner {
      display: none; flex-direction: column; gap: 6px; padding: 8px 10px;
      border-bottom: 1px solid var(--fm-border);
      background: color-mix(in srgb, #f59e0b 11%, var(--fm-card));
      font-size: 11.5px; line-height: 1.4; flex: none;
    }
    .cdp-banner.show { display: flex; }
    .cdp-banner-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .split { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
    .tree-pane { flex: 1 1 52%; min-height: 120px; overflow: auto; padding: 4px 6px; }
    .preview-pane { flex: 1 1 48%; min-height: 140px; border-top: 1px solid var(--fm-border); display: flex; flex-direction: column; overflow: hidden; background: var(--fm-bg); }
    .preview-pane.hidden { display: none; }
    .tree-node {
      display: flex; align-items: center; gap: 5px; height: 26px; padding-right: 6px;
      border-radius: 6px; cursor: pointer; user-select: none; min-width: 0;
    }
    .tree-node:hover { background: var(--fm-secondary); }
    .tree-node.selected { background: color-mix(in srgb, var(--fm-primary) 16%, transparent); }
    .tree-caret { width: 14px; text-align: center; color: var(--fm-muted); font-size: 10px; flex: none; }
    .tree-icon { width: 14px; text-align: center; flex: none; font-size: 12px; }
    .tree-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; }
    .tree-meta { color: var(--fm-muted); font-size: 11px; flex: none; }
    .tree-actions { display: none; align-items: center; gap: 4px; flex: none; }
    .tree-node:hover .tree-actions, .tree-node.selected .tree-actions { display: inline-flex; }
    .preview-head {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 6px 10px; border-bottom: 1px solid var(--fm-border); background: var(--fm-card); flex: none; min-width: 0;
    }
    .preview-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--fm-mono); font-size: 11.5px; font-weight: 600; }
    .preview-sub { color: var(--fm-muted); font-size: 11px; white-space: nowrap; flex: none; }
    .preview-bar { display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-bottom: 1px solid var(--fm-border); flex-wrap: wrap; flex: none; }
    .preview-body { flex: 1; min-height: 0; overflow: auto; }
    .code-table { width: 100%; border-collapse: collapse; font-family: var(--fm-mono); font-size: 12px; line-height: 1.5; }
    .code-line td { padding: 0 8px; vertical-align: top; }
    .code-ln {
      width: 1%; min-width: 38px; text-align: right; color: var(--fm-muted); user-select: none;
      cursor: pointer; border-right: 1px solid var(--fm-border); opacity: 0.78;
    }
    .code-ln:hover { color: var(--fm-fg); opacity: 1; }
    .code-src { white-space: pre; tab-size: 2; }
    .code-line.hl { background: color-mix(in srgb, var(--fm-primary) 16%, transparent); }
    .code-line.hl .code-ln { color: var(--fm-primary); font-weight: 600; opacity: 1; }
    .md-view { padding: 12px 14px; font-size: 13px; line-height: 1.6; overflow-wrap: anywhere; }
    .md-view pre { background: var(--fm-card); border: 1px solid var(--fm-border); border-radius: 6px; padding: 10px; overflow: auto; font-family: var(--fm-mono); font-size: 12px; }
    .md-view code { font-family: var(--fm-mono); background: var(--fm-secondary); padding: 1px 4px; border-radius: 4px; font-size: 12px; }
    .md-view pre code { background: transparent; padding: 0; }
    .img-wrap { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 16px; min-height: 100%; }
    .img-wrap img { max-width: 100%; max-height: 360px; border-radius: 6px; border: 1px solid var(--fm-border); object-fit: contain; }
    .empty { padding: 18px 12px; color: var(--fm-muted); text-align: center; font-size: 12px; }
    .toast {
      position: fixed; left: 12px; right: 12px; bottom: 10px; padding: 8px 10px; border-radius: 8px;
      background: var(--fm-card); border: 1px solid var(--fm-border); box-shadow: 0 8px 24px rgba(0,0,0,0.2);
      font-size: 12px; z-index: 50; display: none;
    }
    .toast.show { display: block; }
    .toast.err { border-color: #dc2626; color: #ef4444; }
  </style>
</head>
<body>
  <div class="app">
    <div class="toolbar">
      <div class="row">
        <select id="rootSelect" title="选择工作区根目录"></select>
        <button id="customRootBtn" type="button" title="指定任意本地目录">目录</button>
        <button id="hiddenBtn" type="button" title="显示或隐藏 .* 文件">.*</button>
        <button id="refreshBtn" type="button" title="刷新目录树">刷新</button>
      </div>
      <div class="row" id="customRootRow" style="display:none">
        <input id="customRootInput" type="text" placeholder="输入本地文件夹路径，例如 /Users/..." />
        <button id="applyRootBtn" type="button" class="primary">打开</button>
      </div>
      <div class="row">
        <input id="searchInput" type="text" placeholder="搜索文件名或相对路径…" />
        <button id="clearSearchBtn" type="button" style="display:none">清空</button>
      </div>
    </div>

    <div id="cdpBanner" class="cdp-banner">
      <div id="cdpBannerText">未检测到调试端口，点击插入将自动复制到剪贴板；也可带调试端口重启以恢复直接插入。</div>
      <div class="cdp-banner-actions">
        <button id="relaunchBtn" type="button" class="sm primary">带调试端口重启</button>
        <button id="copyCmdBtn" type="button" class="sm">复制启动命令</button>
        <button id="retryCdpBtn" type="button" class="sm">重试检测</button>
      </div>
    </div>

    <div class="split">
      <div id="treePane" class="tree-pane">
        <div class="empty">正在等待工作区…</div>
      </div>

      <div id="previewPane" class="preview-pane hidden">
        <div class="preview-head">
          <span id="previewTitle" class="preview-title"></span>
          <span id="previewMeta" class="preview-sub"></span>
          <button id="closePreviewBtn" type="button" class="sm">收起</button>
        </div>
        <div class="preview-bar">
          <button id="insertFileBtn" type="button" class="sm primary">插入到会话框</button>
          <button id="insertSnippetBtn" type="button" class="sm" style="display:none">插入选中代码</button>
          <button id="mdToggleBtn" type="button" class="sm" style="display:none">渲染视图</button>
          <button id="copyPathBtn" type="button" class="sm">复制路径</button>
          <span id="lineRangeHint" class="preview-sub" style="margin-left:auto"></span>
        </div>
        <div id="previewBody" class="preview-body"></div>
      </div>
    </div>
  </div>
  <div id="toast" class="toast"></div>

  <script>
    (function () {
      const INITIAL_DEFAULT_ROOT = ${JSON.stringify(defaultRoot)};
      const state = {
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
        lineEnd: null,
        cdpStatus: { cdpReady: true, manualCommand: '', powertoolsEnabled: false }
      };

      const el = {
        rootSelect: document.getElementById('rootSelect'),
        customRootBtn: document.getElementById('customRootBtn'),
        customRootRow: document.getElementById('customRootRow'),
        customRootInput: document.getElementById('customRootInput'),
        applyRootBtn: document.getElementById('applyRootBtn'),
        hiddenBtn: document.getElementById('hiddenBtn'),
        refreshBtn: document.getElementById('refreshBtn'),
        searchInput: document.getElementById('searchInput'),
        clearSearchBtn: document.getElementById('clearSearchBtn'),
        cdpBanner: document.getElementById('cdpBanner'),
        cdpBannerText: document.getElementById('cdpBannerText'),
        relaunchBtn: document.getElementById('relaunchBtn'),
        copyCmdBtn: document.getElementById('copyCmdBtn'),
        retryCdpBtn: document.getElementById('retryCdpBtn'),
        treePane: document.getElementById('treePane'),
        previewPane: document.getElementById('previewPane'),
        previewTitle: document.getElementById('previewTitle'),
        previewMeta: document.getElementById('previewMeta'),
        closePreviewBtn: document.getElementById('closePreviewBtn'),
        insertFileBtn: document.getElementById('insertFileBtn'),
        insertSnippetBtn: document.getElementById('insertSnippetBtn'),
        mdToggleBtn: document.getElementById('mdToggleBtn'),
        copyPathBtn: document.getElementById('copyPathBtn'),
        lineRangeHint: document.getElementById('lineRangeHint'),
        previewBody: document.getElementById('previewBody'),
        toast: document.getElementById('toast')
      };

      let toastTimer = null;
      function showToast(msg, isError) {
        clearTimeout(toastTimer);
        el.toast.textContent = msg;
        el.toast.className = 'toast show' + (isError ? ' err' : '');
        toastTimer = setTimeout(() => { el.toast.className = 'toast'; }, 3200);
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

      function formatSize(bytes) {
        if (!Number.isFinite(bytes) || bytes < 1024) return (bytes || 0) + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
      }

      function escapeHtml(str) {
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      function renderSimpleMarkdown(md) {
        const lines = String(md || '').split(/\\r?\\n/);
        let html = '';
        let inCode = false;
        let codeLang = '';
        let codeBuf = [];
        for (const line of lines) {
          const fence = line.match(/^\`\`\`([\\w-]*)/);
          if (fence) {
            if (!inCode) {
              inCode = true;
              codeLang = fence[1] || '';
              codeBuf = [];
            } else {
              html += '<pre><code data-lang="' + escapeHtml(codeLang) + '">' + escapeHtml(codeBuf.join('\\n')) + '</code></pre>';
              inCode = false;
            }
            continue;
          }
          if (inCode) {
            codeBuf.push(line);
            continue;
          }
          const inline = text => escapeHtml(text)
            .replace(/\`([^\`]+)\`/g, '<code>$1</code>')
            .replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>');
          const h = line.match(/^(#{1,4})\\s+(.*)$/);
          if (h) {
            const lvl = h[1].length;
            html += '<h' + lvl + ' style="margin:10px 0 4px">' + inline(h[2]) + '</h' + lvl + '>';
          } else if (/^[-*]\\s+/.test(line)) {
            html += '<div style="padding-left:14px">• ' + inline(line.replace(/^[-*]\\s+/, '')) + '</div>';
          } else if (!line.trim()) {
            html += '<div style="height:8px"></div>';
          } else {
            html += '<p style="margin:4px 0">' + inline(line) + '</p>';
          }
        }
        if (inCode) {
          html += '<pre><code>' + escapeHtml(codeBuf.join('\\n')) + '</code></pre>';
        }
        return html;
      }

      async function loadDir(relPath) {
        if (!state.activeRoot) return [];
        const qs = new URLSearchParams({
          root: state.activeRoot,
          path: relPath || '',
          hidden: state.showHidden ? '1' : '0'
        });
        const data = await apiFetch('/api/tree?' + qs.toString(), { method: 'GET' });
        state.dirCache.set(relPath || '', data.entries || []);
        return data.entries || [];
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
        el.previewPane.classList.remove('hidden');
        el.previewTitle.textContent = relPath;
        el.previewMeta.textContent = '加载中…';
        el.previewBody.innerHTML = '<div class="empty">正在读取文件…</div>';
        try {
          const qs = new URLSearchParams({ root: state.activeRoot, path: relPath });
          const data = await apiFetch('/api/preview?' + qs.toString(), { method: 'GET' });
          state.preview = data;
          renderPreview();
        } catch (err) {
          el.previewMeta.textContent = '读取失败';
          el.previewBody.innerHTML = '<div class="empty">' + escapeHtml(err.message) + '</div>';
        }
      }

      function renderPreview() {
        const p = state.preview;
        if (!p) return;
        el.previewTitle.textContent = p.relPath;
        el.previewMeta.textContent = p.kind === 'text'
          ? formatSize(p.size) + ' · ' + p.lineCount + ' 行' + (p.truncated ? ' (已截断)' : '')
          : formatSize(p.size);

        el.mdToggleBtn.style.display = p.kind === 'text' && p.isMarkdown ? 'inline-flex' : 'none';
        el.mdToggleBtn.textContent = state.mdRendered ? '源码视图' : '渲染视图';

        const hasRange = p.kind === 'text' && state.lineStart !== null;
        el.insertSnippetBtn.style.display = hasRange ? 'inline-flex' : 'none';
        if (hasRange) {
          const s = Math.min(state.lineStart, state.lineEnd || state.lineStart);
          const e = Math.max(state.lineStart, state.lineEnd || state.lineStart);
          el.lineRangeHint.textContent = s === e ? ('已选 L' + s) : ('已选 L' + s + '-L' + e);
          el.insertFileBtn.textContent = '插入引用 (L' + s + (s === e ? '' : '-L' + e) + ')';
        } else {
          el.lineRangeHint.textContent = p.kind === 'text' ? '点击行号可选择行范围' : '';
          el.insertFileBtn.textContent = '插入到会话框';
        }

        if (p.kind === 'image') {
          el.previewBody.innerHTML = '<div class="img-wrap"><img alt="' + escapeHtml(p.name) + '" src="data:' + p.mimeType + ';base64,' + p.base64 + '" /></div>';
          return;
        }
        if (p.kind === 'binary') {
          el.previewBody.innerHTML = '<div class="empty">二进制文件（' + formatSize(p.size) + '），可直接点击上方“插入到会话框”</div>';
          return;
        }
        if (p.kind === 'too-large') {
          el.previewBody.innerHTML = '<div class="empty">文件超过预览大小限制（' + formatSize(p.size) + '），仍可直接插入到会话框</div>';
          return;
        }
        if (p.kind === 'text' && state.mdRendered && p.isMarkdown) {
          el.previewBody.innerHTML = '<div class="md-view">' + renderSimpleMarkdown(p.text) + '</div>';
          return;
        }
        const s = hasRange ? Math.min(state.lineStart, state.lineEnd || state.lineStart) : -1;
        const e = hasRange ? Math.max(state.lineStart, state.lineEnd || state.lineStart) : -1;
        const table = document.createElement('table');
        table.className = 'code-table';
        const tbody = document.createElement('tbody');
        p.lines.forEach((lineText, idx) => {
          const ln = idx + 1;
          const tr = document.createElement('tr');
          tr.className = 'code-line' + (ln >= s && ln <= e ? ' hl' : '');
          const tdLn = document.createElement('td');
          tdLn.className = 'code-ln';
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
          tdSrc.className = 'code-src';
          tdSrc.textContent = lineText || ' ';
          tr.appendChild(tdLn);
          tr.appendChild(tdSrc);
          tbody.appendChild(tr);
        });
        table.appendChild(tbody);
        el.previewBody.innerHTML = '';
        el.previewBody.appendChild(table);
      }

      function createRow(entry, depth, isSearch) {
        const row = document.createElement('div');
        row.className = 'tree-node' + (state.selectedRel === entry.relPath ? ' selected' : '');
        row.style.paddingLeft = (6 + depth * 14) + 'px';

        const caret = document.createElement('span');
        caret.className = 'tree-caret';
        caret.textContent = entry.isDirectory && !isSearch
          ? (state.expanded.has(entry.relPath) ? '▼' : '▶')
          : '';
        row.appendChild(caret);

        const icon = document.createElement('span');
        icon.className = 'tree-icon';
        icon.textContent = entry.isDirectory ? '📁' : '📄';
        row.appendChild(icon);

        const name = document.createElement('span');
        name.className = 'tree-name';
        name.textContent = isSearch ? entry.relPath : entry.name;
        name.title = entry.relPath;
        row.appendChild(name);

        if (!entry.isDirectory) {
          const meta = document.createElement('span');
          meta.className = 'tree-meta';
          meta.textContent = formatSize(entry.size);
          row.appendChild(meta);
        }

        const actions = document.createElement('span');
        actions.className = 'tree-actions';
        const insertBtn = document.createElement('button');
        insertBtn.type = 'button';
        insertBtn.className = 'sm primary';
        insertBtn.textContent = '插入';
        insertBtn.title = '插入到当前会话输入框';
        insertBtn.addEventListener('click', ev => {
          ev.stopPropagation();
          void insertEntry(entry.relPath);
        });
        actions.appendChild(insertBtn);
        row.appendChild(actions);

        row.addEventListener('click', async () => {
          if (entry.isDirectory) {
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
          } else {
            void openPreview(entry.relPath);
          }
        });
        return row;
      }

      function renderTree() {
        el.treePane.innerHTML = '';
        if (!state.activeRoot) {
          el.treePane.innerHTML = '<div class="empty">未检测到当前工作区，可点击右上角「目录」打开任意本地文件夹。</div>';
          return;
        }
        if (state.searchResults !== null) {
          if (!state.searchResults.length) {
            el.treePane.innerHTML = '<div class="empty">没有匹配的文件</div>';
            return;
          }
          const frag = document.createDocumentFragment();
          for (const item of state.searchResults) {
            frag.appendChild(createRow(item, 0, true));
          }
          el.treePane.appendChild(frag);
          return;
        }
        const rootEntries = state.dirCache.get('');
        if (!rootEntries) {
          el.treePane.innerHTML = '<div class="empty">正在读取目录…</div>';
          return;
        }
        if (!rootEntries.length) {
          el.treePane.innerHTML = '<div class="empty">目录为空</div>';
          return;
        }
        const frag = document.createDocumentFragment();
        function walk(rel, depth) {
          const items = state.dirCache.get(rel) || [];
          for (const item of items) {
            frag.appendChild(createRow(item, depth, false));
            if (item.isDirectory && state.expanded.has(item.relPath)) {
              walk(item.relPath, depth + 1);
            }
          }
        }
        walk('', 0);
        el.treePane.appendChild(frag);
      }

      async function setActiveRoot(rootVal) {
        state.activeRoot = rootVal || '';
        state.expanded = new Set(['']);
        state.dirCache.clear();
        state.selectedRel = '';
        state.preview = null;
        el.previewPane.classList.add('hidden');
        renderRootSelect();
        renderTree();
        if (!state.activeRoot) return;
        try {
          await loadDir('');
          renderTree();
        } catch (err) {
          showToast(err.message, true);
          el.treePane.innerHTML = '<div class="empty">' + escapeHtml(err.message) + '</div>';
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
        renderTree();
      });
      el.refreshBtn.addEventListener('click', async () => {
        void refreshCdpStatus();
        state.dirCache.clear();
        for (const dir of state.expanded) {
          try { await loadDir(dir); } catch {}
        }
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
          showToast('已复制路径：' + state.preview.path);
        } catch (err) {
          showToast('复制失败：' + err.message, true);
        }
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
