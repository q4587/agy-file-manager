export const SHARED_UI_CSS = `
  .agy-fm-surface {
    --fm-bg: var(--background, #ffffff);
    --fm-fg: var(--foreground, #18181b);
    --fm-card: var(--card, color-mix(in srgb, var(--secondary, #f4f4f5) 55%, var(--background, #ffffff)));
    --fm-muted: var(--muted-foreground, #71717a);
    --fm-border: var(--border, rgba(120, 120, 140, 0.2));
    --fm-hover: color-mix(in srgb, var(--foreground, #18181b) 6%, transparent);
    --fm-secondary: var(--secondary, rgba(120, 120, 140, 0.12));
    --fm-primary: var(--primary, #2563eb);
    --fm-primary-fg: var(--primary-foreground, #ffffff);
    --fm-mono: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);
    color: var(--fm-fg);
    background: var(--fm-bg);
    font: 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .agy-fm-surface * { box-sizing: border-box; }
  .agy-fm-head {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    height: 42px; padding: 0 12px; border-bottom: 1px solid var(--fm-border);
    background: var(--fm-bg); flex: none;
  }
  .agy-fm-title {
    display: inline-flex; align-items: center; gap: 8px; min-width: 0;
    font-weight: 600; font-size: 13px; letter-spacing: -0.01em;
  }
  .agy-fm-badge {
    display: inline-flex; align-items: center; height: 18px; padding: 0 6px; border-radius: 9999px;
    background: var(--fm-secondary); color: var(--fm-muted); font-size: 10.5px; font-weight: 500;
    font-variant-numeric: tabular-nums;
  }
  .agy-fm-toolbar {
    display: flex; flex-direction: column; gap: 7px; padding: 8px 10px;
    border-bottom: 1px solid var(--fm-border); background: var(--fm-bg); flex: none;
  }
  .agy-fm-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
  .agy-fm-select, .agy-fm-input {
    min-width: 0; flex: 1; height: 30px; padding: 0 9px; border-radius: 7px;
    border: 1px solid var(--fm-border); background: var(--fm-card); color: var(--fm-fg);
    font: inherit; font-size: 12px; outline: none; transition: border-color 140ms ease, box-shadow 140ms ease;
  }
  .agy-fm-select:focus, .agy-fm-input:focus {
    border-color: var(--fm-primary);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--fm-primary) 16%, transparent);
  }
  .agy-fm-search-wrap {
    position: relative; display: flex; align-items: center; flex: 1; min-width: 0;
  }
  .agy-fm-search-ico {
    position: absolute; left: 9px; color: var(--fm-muted); pointer-events: none;
    display: inline-flex; align-items: center;
  }
  .agy-fm-search-wrap .agy-fm-input { padding-left: 28px; padding-right: 26px; }
  .agy-fm-search-clear {
    position: absolute; right: 5px; width: 20px; height: 20px; padding: 0; border: 0;
    border-radius: 9999px; background: transparent; color: var(--fm-muted);
    display: none; align-items: center; justify-content: center; cursor: pointer;
  }
  .agy-fm-search-clear:hover { background: var(--fm-secondary); color: var(--fm-fg); }
  .agy-fm-btn {
    height: 30px; padding: 0 9px; border-radius: 7px; border: 1px solid var(--fm-border);
    background: var(--fm-card); color: var(--fm-fg); font: inherit; font-size: 12px; font-weight: 500;
    cursor: pointer; white-space: nowrap; flex: none; display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    transition: background 120ms ease, border-color 120ms ease, color 120ms ease;
  }
  .agy-fm-btn:hover { background: var(--fm-secondary); }
  .agy-fm-btn.icon-only { width: 30px; padding: 0; color: var(--fm-muted); }
  .agy-fm-btn.icon-only:hover { color: var(--fm-fg); }
  .agy-fm-btn.primary {
    background: var(--fm-primary); color: var(--fm-primary-fg); border-color: transparent;
  }
  .agy-fm-btn.primary:hover { filter: brightness(1.08); background: var(--fm-primary); }
  .agy-fm-btn.active {
    background: color-mix(in srgb, var(--fm-primary) 12%, transparent);
    border-color: color-mix(in srgb, var(--fm-primary) 42%, transparent);
    color: var(--fm-primary);
  }
  .agy-fm-btn.sm { height: 23px; padding: 0 7px; font-size: 11px; border-radius: 6px; }
  .agy-fm-btn.icon-sm { width: 24px; height: 24px; padding: 0; border-radius: 6px; color: var(--fm-muted); }
  .agy-fm-btn.icon-sm:hover { color: var(--fm-fg); }
  .agy-fm-btn:disabled { opacity: 0.48; cursor: not-allowed; }
  .agy-fm-cdp-banner {
    display: none; flex-direction: column; gap: 7px; padding: 8px 10px;
    border-bottom: 1px solid var(--fm-border);
    background: color-mix(in srgb, #f59e0b 10%, var(--fm-card));
    font-size: 11.5px; line-height: 1.45; flex: none;
  }
  .agy-fm-cdp-banner.show { display: flex; }
  .agy-fm-cdp-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .agy-fm-split { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  .agy-fm-tree {
    flex: 1 1 52%; min-height: 110px; overflow: auto; padding: 6px;
    scrollbar-gutter: stable;
  }
  .agy-fm-vsplit {
    height: 5px; flex: none; cursor: row-resize; border-top: 1px solid var(--fm-border);
    background: transparent; transition: background 120ms ease;
  }
  .agy-fm-vsplit:hover, .agy-fm-vsplit[data-dragging="true"] {
    background: color-mix(in srgb, var(--fm-primary) 26%, transparent);
  }
  .agy-fm-vsplit.hidden { display: none; }
  .agy-fm-preview {
    flex: 1 1 48%; min-height: 130px; display: flex; flex-direction: column; overflow: hidden;
    background: var(--fm-bg);
  }
  .agy-fm-preview.hidden { display: none; }
  .agy-fm-node {
    position: relative; display: flex; align-items: center; gap: 6px; height: 28px;
    padding-right: 6px; border-radius: 6px; cursor: pointer; user-select: none; min-width: 0;
    transition: background 100ms ease;
  }
  .agy-fm-node:hover { background: var(--fm-hover); }
  .agy-fm-node.selected {
    background: color-mix(in srgb, var(--fm-primary) 13%, transparent);
    box-shadow: inset 2px 0 0 var(--fm-primary);
  }
  .agy-fm-caret {
    width: 14px; height: 14px; display: inline-flex; align-items: center; justify-content: center;
    color: var(--fm-muted); flex: none; transition: transform 120ms ease;
  }
  .agy-fm-caret[data-open="true"] { transform: rotate(90deg); color: var(--fm-fg); }
  .agy-fm-ico { width: 15px; height: 15px; display: inline-flex; align-items: center; justify-content: center; flex: none; }
  .agy-fm-name {
    flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: 12.5px; letter-spacing: -0.005em;
  }
  .agy-fm-node.dir .agy-fm-name { font-weight: 500; }
  .agy-fm-meta {
    color: var(--fm-muted); font-size: 11px; flex: none; font-variant-numeric: tabular-nums;
  }
  .agy-fm-actions { display: none; align-items: center; gap: 4px; flex: none; }
  .agy-fm-node:hover .agy-fm-actions, .agy-fm-node.selected .agy-fm-actions { display: inline-flex; }
  .agy-fm-node:hover .agy-fm-meta, .agy-fm-node.selected .agy-fm-meta { display: none; }
  .agy-fm-phead {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 7px 10px; border-bottom: 1px solid var(--fm-border); background: var(--fm-card);
    flex: none; min-width: 0;
  }
  .agy-fm-ptitle-wrap { display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1; }
  .agy-fm-ptitle {
    min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-family: var(--fm-mono); font-size: 11.5px; font-weight: 600;
  }
  .agy-fm-pbar {
    display: flex; align-items: center; gap: 6px; padding: 6px 10px;
    border-bottom: 1px solid var(--fm-border); flex-wrap: wrap; flex: none;
    background: var(--fm-bg);
  }
  .agy-fm-pbody { flex: 1; min-height: 0; overflow: auto; }
  .agy-fm-code {
    width: 100%; border-collapse: collapse; font-family: var(--fm-mono); font-size: 12px; line-height: 1.55;
  }
  .agy-fm-line td { padding: 0 10px; vertical-align: top; }
  .agy-fm-ln {
    width: 1%; min-width: 42px; text-align: right; color: var(--fm-muted); user-select: none;
    cursor: pointer; border-right: 1px solid var(--fm-border); opacity: 0.72;
    font-variant-numeric: tabular-nums; transition: opacity 100ms ease, color 100ms ease;
  }
  .agy-fm-ln:hover { color: var(--fm-fg); opacity: 1; }
  .agy-fm-src { white-space: pre; tab-size: 2; }
  .agy-fm-line.hl { background: color-mix(in srgb, var(--fm-primary) 14%, transparent); }
  .agy-fm-line.hl .agy-fm-ln {
    color: var(--fm-primary); font-weight: 600; opacity: 1;
    box-shadow: inset 2px 0 0 var(--fm-primary);
  }
  .agy-fm-md { padding: 14px 16px; font-size: 13px; line-height: 1.65; overflow-wrap: anywhere; }
  .agy-fm-md h1, .agy-fm-md h2 {
    margin: 14px 0 6px; padding-bottom: 4px; border-bottom: 1px solid var(--fm-border);
    font-weight: 600; letter-spacing: -0.01em;
  }
  .agy-fm-md h3, .agy-fm-md h4 { margin: 10px 0 4px; font-weight: 600; }
  .agy-fm-md blockquote {
    margin: 8px 0; padding: 2px 10px; border-left: 3px solid var(--fm-primary);
    color: var(--fm-muted); background: var(--fm-card); border-radius: 0 6px 6px 0;
  }
  .agy-fm-md pre {
    background: var(--fm-card); border: 1px solid var(--fm-border); border-radius: 8px;
    padding: 10px 12px; overflow: auto; font-family: var(--fm-mono); font-size: 12px;
  }
  .agy-fm-md code {
    font-family: var(--fm-mono); background: var(--fm-secondary);
    padding: 1px 5px; border-radius: 4px; font-size: 12px;
  }
  .agy-fm-md pre code { background: transparent; padding: 0; }
  .agy-fm-img-wrap {
    display: flex; align-items: center; justify-content: center; padding: 16px; min-height: 100%;
    background-image:
      linear-gradient(45deg, color-mix(in srgb, var(--fm-fg) 4%, transparent) 25%, transparent 25%),
      linear-gradient(-45deg, color-mix(in srgb, var(--fm-fg) 4%, transparent) 25%, transparent 25%),
      linear-gradient(45deg, transparent 75%, color-mix(in srgb, var(--fm-fg) 4%, transparent) 75%),
      linear-gradient(-45deg, transparent 75%, color-mix(in srgb, var(--fm-fg) 4%, transparent) 75%);
    background-size: 16px 16px;
    background-position: 0 0, 0 8px, 8px -8px, -8px 0;
  }
  .agy-fm-img-wrap img {
    max-width: 100%; max-height: 340px; border-radius: 8px;
    border: 1px solid var(--fm-border); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.12); object-fit: contain;
  }
  .agy-fm-empty {
    padding: 24px 16px; color: var(--fm-muted); text-align: center; font-size: 12px; line-height: 1.55;
  }
  .agy-fm-toast {
    position: absolute; left: 12px; right: 12px; bottom: 12px; padding: 8px 11px; border-radius: 8px;
    background: var(--fm-card); border: 1px solid var(--fm-border);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.22); font-size: 12px; z-index: 40;
    display: none; align-items: center; gap: 7px;
  }
  .agy-fm-toast.show { display: flex; }
  .agy-fm-toast-dot { width: 7px; height: 7px; border-radius: 9999px; background: #22c55e; flex: none; }
  .agy-fm-toast.err { border-color: color-mix(in srgb, #ef4444 45%, var(--fm-border)); color: #ef4444; }
  .agy-fm-toast.err .agy-fm-toast-dot { background: #ef4444; }
`;

export const SHARED_UI_HELPERS_SOURCE = `
(function () {
  if (globalThis.__agyFileManagerUi) return;

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatSize(bytes) {
    if (!Number.isFinite(bytes) || bytes < 1024) return (bytes || 0) + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function brandIcon(size = 18) {
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 128 128" fill="none" aria-hidden="true">' +
      '<rect x="10" y="10" width="108" height="108" rx="26" fill="#18181B" stroke="#3F3F46" stroke-width="4"/>' +
      '<path d="M32 39C32 34.6 35.6 31 40 31H54L61 39H88C92.4 39 96 42.6 96 47V88C96 92.4 92.4 96 88 96H40C35.6 96 32 92.4 32 88V39Z" fill="#27272A" stroke="#52525B" stroke-width="4" stroke-linejoin="round"/>' +
      '<path d="M45 55V78M45 61H57M45 76H61" stroke="#71717A" stroke-width="4" stroke-linecap="round"/>' +
      '<rect x="59" y="56" width="23" height="10" rx="3" fill="#6EA8FE"/>' +
      '<rect x="63" y="71" width="19" height="10" rx="3" fill="#F4F4F5"/>' +
      '<path d="M84 35L93 26M93 26H85M93 26V34" stroke="#6EA8FE" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>' +
      '</svg>';
  }

  function toolbarIcon(name, size = 14) {
    const base = '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
    if (name === 'folder-tree') {
      return base + '<path d="M4 5a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v3H4V5z"/><path d="M4 10h16v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7z"/><path d="M9 14h6"/></svg>';
    }
    if (name === 'search') {
      return base + '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
    }
    if (name === 'refresh') {
      return base + '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>';
    }
    if (name === 'folder-plus') {
      return base + '<path d="M4 5a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5z"/><path d="M12 10v6"/><path d="M9 13h6"/></svg>';
    }
    if (name === 'close') {
      return base + '<path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
    }
    if (name === 'chevron') {
      return base + '<path d="m9 6 6 6-6 6"/></svg>';
    }
    if (name === 'insert') {
      return base + '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';
    }
    if (name === 'copy') {
      return base + '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
    }
    if (name === 'eye') {
      return base + '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
    }
    return base + '<circle cx="12" cy="12" r="9"/></svg>';
  }

  function entryIcon(entry, expanded = false) {
    if (entry && entry.isDirectory) {
      if (expanded) {
        return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
          '<path d="M3 6.5A2.5 2.5 0 0 1 5.5 4H10l2 2.5h6.5A2.5 2.5 0 0 1 21 9v1.5H7.2a2 2 0 0 0-1.92 1.45L3 19V6.5z" fill="#60A5FA" fill-opacity="0.22" stroke="#3B82F6" stroke-width="1.7" stroke-linejoin="round"/>' +
          '<path d="M5.3 12h15.1l-2.1 7.1a1.5 1.5 0 0 1-1.44 1.07H4.2a1 1 0 0 1-.96-1.28L5.3 12z" fill="#60A5FA" fill-opacity="0.32" stroke="#3B82F6" stroke-width="1.7" stroke-linejoin="round"/>' +
          '</svg>';
      }
      return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
        '<path d="M3 6.5A2.5 2.5 0 0 1 5.5 4H10l2 2.5h6.5A2.5 2.5 0 0 1 21 9v8.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11z" fill="#60A5FA" fill-opacity="0.2" stroke="#3B82F6" stroke-width="1.7" stroke-linejoin="round"/>' +
        '</svg>';
    }

    const ext = (entry && entry.ext ? String(entry.ext) : '').toLowerCase();
    let color = '#94A3B8';
    let inner = '<path d="M9 13h6M9 17h4" stroke="#94A3B8" stroke-width="1.6" stroke-linecap="round"/>';

    if (['.ts', '.tsx', '.mts', '.cts'].includes(ext)) {
      color = '#3B82F6';
      inner = '<path d="m9.5 13-2 2 2 2M14.5 13l2 2-2 2" stroke="#3B82F6" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>';
    } else if (['.js', '.jsx', '.mjs', '.cjs'].includes(ext)) {
      color = '#F59E0B';
      inner = '<path d="m9.5 13-2 2 2 2M14.5 13l2 2-2 2" stroke="#F59E0B" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>';
    } else if (['.json', '.yaml', '.yml', '.toml', '.xml'].includes(ext)) {
      color = '#EAB308';
      inner = '<path d="M10 12.5c-1 0-1.2.6-1.2 1.3v.6c0 .5-.4.8-.8.9.4.1.8.4.8.9v.6c0 .7.2 1.3 1.2 1.3M14 12.5c1 0 1.2.6 1.2 1.3v.6c0 .5.4.8.8.9-.4.1-.8.4-.8.9v.6c0 .7-.2 1.3-1.2 1.3" stroke="#EAB308" stroke-width="1.5" stroke-linecap="round"/>';
    } else if (['.md', '.mdx', '.markdown'].includes(ext)) {
      color = '#8B5CF6';
      inner = '<path d="M8.5 17v-4.5l2 2 2-2V17M15.5 12.5v4.5m0 0-1.5-1.5m1.5 1.5 1.5-1.5" stroke="#8B5CF6" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>';
    } else if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.bmp'].includes(ext)) {
      color = '#10B981';
      inner = '<circle cx="10" cy="13.5" r="1.1" fill="#10B981"/><path d="m8 18 2.8-2.8 1.9 1.8 1.8-2.2L16.5 18" stroke="#10B981" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>';
    } else if (['.css', '.scss', '.less', '.html', '.vue', '.svelte'].includes(ext)) {
      color = '#06B6D4';
      inner = '<path d="M9 13h6M9 16.5h6" stroke="#06B6D4" stroke-width="1.6" stroke-linecap="round"/>';
    } else if (['.sh', '.bash', '.zsh', '.py', '.go', '.rs', '.java', '.kt'].includes(ext)) {
      color = '#EC4899';
      inner = '<path d="m8.5 13 2.5 2-2.5 2M12.5 17h3" stroke="#EC4899" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>';
    }

    return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
      '<path d="M6 3.5h8l4.5 4.5v11.5a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 6 3.5z" fill="' + color + '" fill-opacity="0.1" stroke="' + color + '" stroke-width="1.6" stroke-linejoin="round"/>' +
      '<path d="M14 3.5V8h4.5" stroke="' + color + '" stroke-width="1.6" stroke-linejoin="round"/>' +
      inner +
      '</svg>';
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
      const inline = function (s) {
        return escapeHtml(s)
          .replace(/\`([^\`]+)\`/g, '<code>$1</code>')
          .replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>');
      };
      if (/^---+$/.test(line.trim())) {
        html += '<hr style="border:0;border-top:1px solid var(--fm-border);margin:10px 0"/>';
        continue;
      }
      const bq = line.match(/^>\\s?(.*)$/);
      if (bq) {
        html += '<blockquote>' + inline(bq[1]) + '</blockquote>';
        continue;
      }
      const h = line.match(/^(#{1,4})\\s+(.*)$/);
      if (h) {
        const lvl = h[1].length;
        html += '<h' + lvl + '>' + inline(h[2]) + '</h' + lvl + '>';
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

  globalThis.__agyFileManagerUi = {
    escapeHtml,
    formatSize,
    brandIcon,
    toolbarIcon,
    entryIcon,
    renderSimpleMarkdown
  };
})();
`;
