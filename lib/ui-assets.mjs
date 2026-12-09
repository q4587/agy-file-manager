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
    --fm-folder-tab: color-mix(in srgb, var(--foreground, #18181b) 38%, var(--background, #ffffff));
    --fm-folder-body: color-mix(in srgb, var(--foreground, #18181b) 16%, var(--background, #ffffff));
    --fm-folder-stroke: color-mix(in srgb, var(--foreground, #18181b) 42%, transparent);
    --fm-file-body: color-mix(in srgb, var(--foreground, #18181b) 14%, var(--background, #ffffff));
    --fm-file-fold: color-mix(in srgb, var(--foreground, #18181b) 40%, transparent);
    --fm-tok-kw: #7c3aed;
    --fm-tok-str: #059669;
    --fm-tok-cmt: #71717a;
    --fm-tok-num: #d97706;
    --fm-tok-key: #2563eb;
    --fm-tok-tag: #db2777;
    --fm-tok-fn: #0284c7;
    --fm-mono: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace);
    color: var(--fm-fg);
    background: var(--fm-bg);
    font: 13px/1.45 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .dark .agy-fm-surface,
  [data-theme="dark"] .agy-fm-surface,
  .vscode-dark .agy-fm-surface {
    --fm-tok-kw: #c084fc;
    --fm-tok-str: #34d399;
    --fm-tok-cmt: #8b949e;
    --fm-tok-num: #fbbf24;
    --fm-tok-key: #60a5fa;
    --fm-tok-tag: #f472b6;
    --fm-tok-fn: #38bdf8;
  }
  @media (prefers-color-scheme: dark) {
    .agy-fm-surface {
      --fm-tok-kw: #c084fc;
      --fm-tok-str: #34d399;
      --fm-tok-cmt: #8b949e;
      --fm-tok-num: #fbbf24;
      --fm-tok-key: #60a5fa;
      --fm-tok-tag: #f472b6;
      --fm-tok-fn: #38bdf8;
    }
  }
  .agy-fm-surface * { box-sizing: border-box; }
  .agy-fm-head {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    height: 40px; padding: 0 12px; border-bottom: 1px solid var(--fm-border);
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
    display: flex; flex-direction: column; gap: 6px; padding: 8px 10px;
    border-bottom: 1px solid var(--fm-border); background: var(--fm-bg); flex: none;
  }
  .agy-fm-row { display: flex; align-items: center; gap: 5px; min-width: 0; }
  .agy-fm-select, .agy-fm-input {
    min-width: 0; flex: 1; height: 28px; padding: 0 8px; border-radius: 6px;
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
    position: absolute; left: 8px; color: var(--fm-muted); pointer-events: none;
    display: inline-flex; align-items: center;
  }
  .agy-fm-search-wrap .agy-fm-input { padding-left: 26px; padding-right: 24px; }
  .agy-fm-search-clear {
    position: absolute; right: 4px; width: 18px; height: 18px; padding: 0; border: 0;
    border-radius: 9999px; background: transparent; color: var(--fm-muted);
    display: none; align-items: center; justify-content: center; cursor: pointer;
  }
  .agy-fm-search-clear:hover { background: var(--fm-secondary); color: var(--fm-fg); }
  .agy-fm-btn {
    height: 28px; padding: 0 8px; border-radius: 6px; border: 1px solid var(--fm-border);
    background: var(--fm-card); color: var(--fm-fg); font: inherit; font-size: 12px; font-weight: 500;
    cursor: pointer; white-space: nowrap; flex: none; display: inline-flex; align-items: center; justify-content: center; gap: 5px;
    transition: background 120ms ease, border-color 120ms ease, color 120ms ease;
  }
  .agy-fm-btn:hover { background: var(--fm-secondary); }
  .agy-fm-btn.icon-only { width: 28px; padding: 0; color: var(--fm-muted); }
  .agy-fm-btn.icon-only:hover { color: var(--fm-fg); }
  .agy-fm-btn.primary {
    background: var(--fm-primary); color: var(--fm-primary-fg); border-color: transparent;
  }
  .agy-fm-btn.primary:hover { filter: brightness(1.08); background: var(--fm-primary); }
  .agy-fm-btn.danger {
    background: #dc2626; color: #ffffff; border-color: transparent;
  }
  .agy-fm-btn.active {
    background: color-mix(in srgb, var(--fm-primary) 12%, transparent);
    border-color: color-mix(in srgb, var(--fm-primary) 42%, transparent);
    color: var(--fm-primary);
  }
  .agy-fm-btn.star-active { color: #f59e0b; border-color: color-mix(in srgb, #f59e0b 45%, var(--fm-border)); }
  .agy-fm-btn.sm { height: 22px; padding: 0 7px; font-size: 11px; border-radius: 5px; }
  .agy-fm-btn.xs { height: 19px; padding: 0 6px; font-size: 10.5px; border-radius: 4px; }
  .agy-fm-btn.icon-sm { width: 22px; height: 22px; padding: 0; border-radius: 5px; color: var(--fm-muted); }
  .agy-fm-btn.icon-sm:hover { color: var(--fm-fg); }
  .agy-fm-btn.icon-xs { width: 19px; height: 19px; padding: 0; border-radius: 4px; color: var(--fm-muted); }
  .agy-fm-btn.icon-xs:hover { color: var(--fm-fg); }
  .agy-fm-btn:disabled { opacity: 0.48; cursor: not-allowed; }
  .agy-fm-tabs-row {
    display: flex; align-items: center; justify-content: space-between; gap: 6px;
  }
  .agy-fm-tabs {
    display: inline-flex; align-items: center; padding: 2px; border-radius: 7px;
    border: 1px solid var(--fm-border); background: var(--fm-card); gap: 2px; flex: none;
  }
  .agy-fm-tab {
    height: 22px; padding: 0 8px; border: 0; border-radius: 5px; background: transparent;
    color: var(--fm-muted); font: inherit; font-size: 11.5px; font-weight: 500; cursor: pointer;
    display: inline-flex; align-items: center; gap: 4px; white-space: nowrap;
    transition: background 120ms ease, color 120ms ease;
  }
  .agy-fm-tab:hover { color: var(--fm-fg); }
  .agy-fm-tab[aria-selected="true"] {
    background: var(--fm-bg); color: var(--fm-fg);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1);
  }
  .agy-fm-tab-cnt {
    font-size: 10px; padding: 0 4px; border-radius: 9999px;
    background: color-mix(in srgb, var(--fm-primary) 16%, transparent);
    color: var(--fm-primary); font-variant-numeric: tabular-nums;
  }
  .agy-fm-ws-actions {
    display: inline-flex; align-items: center; gap: 3px; min-width: 0;
  }
  .agy-fm-recent-bar {
    display: none; align-items: center; justify-content: space-between; gap: 6px;
    padding: 5px 10px; border-bottom: 1px solid var(--fm-border);
    background: var(--fm-card); font-size: 11px; color: var(--fm-muted); flex: none;
  }
  .agy-fm-recent-bar.show { display: flex; }
  .agy-fm-subtabs { display: inline-flex; align-items: center; gap: 4px; }
  .agy-fm-subtab {
    height: 20px; padding: 0 7px; border-radius: 5px; border: 1px solid transparent;
    background: transparent; color: var(--fm-muted); font: inherit; font-size: 11px; cursor: pointer;
  }
  .agy-fm-subtab[aria-pressed="true"] {
    background: var(--fm-bg); color: var(--fm-fg); border-color: var(--fm-border); font-weight: 500;
  }
  .agy-fm-cdp-banner {
    display: none; flex-direction: column; gap: 6px; padding: 8px 10px;
    border-bottom: 1px solid var(--fm-border);
    background: color-mix(in srgb, #f59e0b 10%, var(--fm-card));
    font-size: 11.5px; line-height: 1.45; flex: none;
  }
  .agy-fm-cdp-banner.show { display: flex; }
  .agy-fm-cdp-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .agy-fm-split { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
  .agy-fm-tree {
    flex: 1 1 54%; min-height: 110px; overflow: auto; padding: 4px 6px;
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
    flex: 1 1 46%; min-height: 130px; display: flex; flex-direction: column; overflow: hidden;
    background: var(--fm-bg);
  }
  .agy-fm-preview.hidden { display: none; }
  .agy-fm-node {
    position: relative; display: flex; align-items: center; gap: 4px; height: 23px;
    padding-right: 6px; border-radius: 5px; cursor: pointer; user-select: none; min-width: 0;
    margin: 0.5px 0; transition: background 80ms ease;
  }
  .agy-fm-node:hover { background: var(--fm-hover); }
  .agy-fm-node.selected {
    background: color-mix(in srgb, var(--fm-primary) 13%, transparent);
  }
  .agy-fm-node.deleted .agy-fm-name {
    text-decoration: line-through; opacity: 0.65;
  }
  .agy-fm-chk {
    width: 13px; height: 13px; margin: 0 2px 0 0; accent-color: var(--fm-primary); flex: none; cursor: pointer;
  }
  .agy-fm-caret {
    width: 14px; height: 14px; display: inline-flex; align-items: center; justify-content: center;
    color: color-mix(in srgb, var(--fm-fg) 52%, transparent); flex: none;
    transition: transform 110ms ease;
  }
  .agy-fm-caret[data-open="true"] { transform: rotate(90deg); }
  .agy-fm-ico { width: 16px; height: 16px; display: inline-flex; align-items: center; justify-content: center; flex: none; }
  .agy-fm-name {
    flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: 12.5px; font-weight: 400; line-height: 22px; letter-spacing: -0.005em;
  }
  .agy-fm-status {
    font-size: 10px; font-weight: 600; font-family: var(--fm-mono); line-height: 1;
    padding: 2px 4px; border-radius: 4px; flex: none;
  }
  .agy-fm-status[data-s="M"] { color: #d97706; background: color-mix(in srgb, #f59e0b 14%, transparent); }
  .agy-fm-status[data-s="A"], .agy-fm-status[data-s="U"] { color: #16a34a; background: color-mix(in srgb, #22c55e 14%, transparent); }
  .agy-fm-status[data-s="D"] { color: #dc2626; background: color-mix(in srgb, #ef4444 14%, transparent); }
  .agy-fm-status[data-s="R"] { color: #2563eb; background: color-mix(in srgb, #3b82f6 14%, transparent); }
  .agy-fm-actions { display: none; align-items: center; gap: 3px; flex: none; margin-left: 4px; }
  .agy-fm-node:hover .agy-fm-actions, .agy-fm-node.selected .agy-fm-actions { display: inline-flex; }
  .agy-fm-node:hover .agy-fm-status, .agy-fm-node.selected .agy-fm-status { display: none; }
  .agy-fm-match-row {
    display: flex; flex-direction: column; gap: 2px; padding: 5px 8px; border-radius: 6px;
    cursor: pointer; margin: 1px 0;
  }
  .agy-fm-match-row:hover { background: var(--fm-hover); }
  .agy-fm-match-head {
    display: flex; align-items: center; justify-content: space-between; gap: 6px; min-width: 0;
    font-size: 11.5px; font-weight: 500;
  }
  .agy-fm-match-path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--fm-fg); }
  .agy-fm-match-ln { font-family: var(--fm-mono); font-size: 10.5px; color: var(--fm-primary); flex: none; }
  .agy-fm-match-code {
    font-family: var(--fm-mono); font-size: 11px; color: var(--fm-muted);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .agy-fm-batch-bar {
    display: none; align-items: center; justify-content: space-between; gap: 6px;
    padding: 6px 10px; border-top: 1px solid var(--fm-border); background: var(--fm-card);
    font-size: 12px; flex: none;
  }
  .agy-fm-batch-bar.show { display: flex; }
  .agy-fm-phead {
    display: flex; align-items: center; justify-content: space-between; gap: 6px;
    padding: 6px 10px; border-bottom: 1px solid var(--fm-border); background: var(--fm-card);
    flex: none; min-width: 0;
  }
  .agy-fm-ptitle-wrap { display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1; }
  .agy-fm-ptitle {
    min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-family: var(--fm-mono); font-size: 11.5px; font-weight: 600;
  }
  .agy-fm-meta {
    color: var(--fm-muted); font-size: 11px; flex: none; font-variant-numeric: tabular-nums;
  }
  .agy-fm-pbar {
    display: flex; align-items: center; gap: 5px; padding: 6px 10px;
    border-bottom: 1px solid var(--fm-border); flex-wrap: wrap; flex: none;
    background: var(--fm-bg);
  }
  .agy-fm-pbody { flex: 1; min-height: 0; overflow: auto; }
  .agy-fm-code {
    width: 100%; border-collapse: collapse; font-family: var(--fm-mono); font-size: 12px; line-height: 1.55;
  }
  .agy-fm-line td { padding: 0 10px; vertical-align: top; }
  .agy-fm-ln {
    width: 1%; min-width: 40px; text-align: right; color: var(--fm-muted); user-select: none;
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
  .agy-fm-tok-kw { color: var(--fm-tok-kw); font-weight: 500; }
  .agy-fm-tok-str { color: var(--fm-tok-str); }
  .agy-fm-tok-cmt { color: var(--fm-tok-cmt); font-style: italic; }
  .agy-fm-tok-num { color: var(--fm-tok-num); }
  .agy-fm-tok-key { color: var(--fm-tok-key); }
  .agy-fm-tok-tag { color: var(--fm-tok-tag); }
  .agy-fm-tok-fn { color: var(--fm-tok-fn); }
  .agy-fm-preview-foot {
    display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap;
    padding: 8px 12px; border-top: 1px solid var(--fm-border); background: var(--fm-card);
    font-size: 11.5px; color: var(--fm-muted);
  }
  .agy-fm-diff-add { background: color-mix(in srgb, #22c55e 14%, transparent); }
  .agy-fm-diff-add .agy-fm-src { color: color-mix(in srgb, #16a34a 85%, var(--fm-fg)); }
  .agy-fm-diff-del { background: color-mix(in srgb, #ef4444 13%, transparent); }
  .agy-fm-diff-del .agy-fm-src { color: color-mix(in srgb, #dc2626 85%, var(--fm-fg)); }
  .agy-fm-diff-hunk { background: color-mix(in srgb, var(--fm-primary) 10%, transparent); color: var(--fm-primary); }
  .agy-fm-diff-meta { color: var(--fm-muted); }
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
  .agy-fm-ctx-menu {
    position: fixed; z-index: 9999; min-width: 196px; padding: 4px; border-radius: 9px;
    border: 1px solid var(--fm-border); background: var(--fm-card); color: var(--fm-fg);
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.24); display: flex; flex-direction: column; gap: 1px;
    font: 12.5px/1.4 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif;
  }
  .agy-fm-ctx-item {
    display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px 9px; border: 0;
    border-radius: 6px; background: transparent; color: var(--fm-fg); font: inherit;
    text-align: left; cursor: pointer; white-space: nowrap;
  }
  .agy-fm-ctx-item:hover { background: var(--fm-hover); }
  .agy-fm-ctx-item.danger { color: #ef4444; }
  .agy-fm-ctx-item:disabled { opacity: 0.45; cursor: not-allowed; }
  .agy-fm-ctx-sep { height: 1px; margin: 3px 6px; background: var(--fm-border); }
  .agy-fm-modal-backdrop {
    position: fixed; inset: 0; z-index: 10000; background: rgba(0, 0, 0, 0.42);
    display: flex; align-items: center; justify-content: center; padding: 16px;
  }
  .agy-fm-modal {
    width: 100%; max-width: 340px; border-radius: 10px; border: 1px solid var(--fm-border);
    background: var(--fm-bg); color: var(--fm-fg); box-shadow: 0 16px 40px rgba(0, 0, 0, 0.28);
    overflow: hidden;
  }
  .agy-fm-modal-head {
    padding: 11px 14px; font-weight: 600; font-size: 13px; border-bottom: 1px solid var(--fm-border);
  }
  .agy-fm-modal-body { padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; font-size: 12.5px; }
  .agy-fm-modal-foot {
    padding: 9px 14px; border-top: 1px solid var(--fm-border); display: flex; justify-content: flex-end; gap: 6px;
    background: var(--fm-card);
  }
  .agy-fm-preview-backdrop {
    position: fixed; inset: 0; z-index: 9997; background: rgba(0, 0, 0, 0.45);
    display: flex; align-items: center; justify-content: center; padding: 24px 28px;
  }
  .agy-fm-preview.expanded-modal {
    width: 100%; height: 100%; max-width: 1180px; max-height: 100%;
    border: 1px solid var(--fm-border); border-radius: 12px;
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.36); overflow: hidden;
    flex: none !important;
  }
  .agy-fm-preview.expanded-modal .agy-fm-img-wrap img { max-height: calc(100vh - 180px); }
  .agy-fm-settings-modal { width: 100%; max-width: 540px; max-height: calc(100vh - 48px); display: flex; flex-direction: column; }
  .agy-fm-settings-body { padding: 14px 16px; overflow: auto; display: flex; flex-direction: column; gap: 14px; }
  .agy-fm-settings-group { border: 1px solid var(--fm-border); border-radius: 10px; background: var(--fm-card); overflow: hidden; }
  .agy-fm-settings-group-title {
    padding: 8px 12px; font-size: 11.5px; font-weight: 600; color: var(--fm-muted);
    border-bottom: 1px solid var(--fm-border); background: color-mix(in srgb, var(--fm-bg) 50%, var(--fm-card));
  }
  .agy-fm-setting-row {
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    padding: 9px 12px; border-bottom: 1px solid color-mix(in srgb, var(--fm-border) 60%, transparent);
    font-size: 12.5px;
  }
  .agy-fm-setting-row:last-child { border-bottom: 0; }
  .agy-fm-setting-info { min-width: 0; flex: 1; }
  .agy-fm-setting-label { font-weight: 500; color: var(--fm-fg); }
  .agy-fm-setting-desc { font-size: 11px; color: var(--fm-muted); margin-top: 2px; line-height: 1.4; }
  .agy-fm-switch {
    position: relative; width: 34px; height: 20px; border-radius: 9999px; border: 0;
    background: var(--fm-secondary); cursor: pointer; flex: none; transition: background 140ms ease;
  }
  .agy-fm-switch[aria-checked="true"] { background: var(--fm-primary); }
  .agy-fm-switch::after {
    content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px;
    border-radius: 9999px; background: #ffffff; transition: transform 140ms ease;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
  }
  .agy-fm-switch[aria-checked="true"]::after { transform: translateX(14px); }
`;

export const SHARED_UI_HELPERS_SOURCE = `
(function () {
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
      '<rect x="8" y="8" width="112" height="112" rx="28" fill="#2563EB"/>' +
      '<path d="M28 42C28 36.5 32.5 32 38 32H54L62 41H90C95.5 41 100 45.5 100 51V86C100 91.5 95.5 96 90 96H38C32.5 96 28 91.5 28 86V42Z" fill="#FFFFFF"/>' +
      '<path d="M46 54V78M46 61H58M46 76H60" stroke="#2563EB" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<rect x="61" y="56.5" width="23" height="9" rx="4.5" fill="#2563EB"/>' +
      '<rect x="63" y="71.5" width="21" height="9" rx="4.5" fill="#2563EB"/>' +
      '</svg>';
  }

  function toolbarIcon(name, size = 14) {
    if (name === 'caret') {
      return '<svg width="8" height="8" viewBox="0 0 10 10" fill="none" aria-hidden="true">' +
        '<path d="M3 1.5L7.5 5L3 8.5V1.5Z" fill="currentColor"/>' +
        '</svg>';
    }
    if (name === 'vscode') {
      return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
        '<path d="M17.5 2.5L21 4.2v15.6l-3.5 1.7L9 14l-4.5 3.4L3 16.5V7.5l1.5-.9L9 10l8.5-7.5z" stroke="#3B82F6" stroke-width="1.9" stroke-linejoin="round"/>' +
        '</svg>';
    }
    if (name === 'antigravity-ide') {
      return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
        '<path d="M12 3l8 16h-4l-4-8-4 8H4L12 3z" fill="currentColor"/>' +
        '</svg>';
    }
    if (name === 'star-filled') {
      return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
        '<path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9L12 2.5z"/>' +
        '</svg>';
    }
    const base = '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
    if (name === 'terminal') return base + '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/></svg>';
    if (name === 'finder') return base + '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 4c-1.5 3.5-1.5 7 0 9.5h2v2.5"/><path d="M8.5 9.5v1.5M15.5 9.5v1.5"/><path d="M8 15.5c1.6 1.4 6.4 1.4 8 0"/></svg>';
    if (name === 'more') return base + '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/></svg>';
    if (name === 'folder-tree') return base + '<path d="M20 10a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2.5a1 1 0 0 1-.8-.4l-.9-1.2A1 1 0 0 0 15 3h-2a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1Z"/><path d="M20 21a1 1 0 0 0 1-1v-3a1 1 0 0 0-1-1h-2.9a1 1 0 0 1-.88-.55l-.42-.85a1 1 0 0 0-.92-.6H13a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1Z"/><path d="M3 5a2 2 0 0 0 2 2h3"/><path d="M3 3v13a2 2 0 0 0 2 2h3"/></svg>';
    if (name === 'folder-open') return base + '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/></svg>';
    if (name === 'search') return base + '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
    if (name === 'refresh') return base + '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>';
    if (name === 'folder-plus') return base + '<path d="M4 5a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5z"/><path d="M12 10v6"/><path d="M9 13h6"/></svg>';
    if (name === 'file-plus') return base + '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>';
    if (name === 'close') return base + '<path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
    if (name === 'chevron') return base + '<path d="m9 6 6 6-6 6"/></svg>';
    if (name === 'insert') return base + '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';
    if (name === 'copy') return base + '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
    if (name === 'duplicate') return base + '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/></svg>';
    if (name === 'paste') return base + '<path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/></svg>';
    if (name === 'edit') return base + '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
    if (name === 'trash') return base + '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>';
    if (name === 'star') return base + '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
    if (name === 'locate') return base + '<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>';
    if (name === 'diff') return base + '<path d="M12 3v18"/><path d="M5 8h4M7 6v4M15 16h4"/></svg>';
    if (name === 'check-square') return base + '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>';
    if (name === 'eye') return base + '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
    if (name === 'maximize') return base + '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
    if (name === 'minimize') return base + '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></svg>';
    if (name === 'settings') return base + '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
    if (name === 'tag') return base + '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/></svg>';
    return base + '<circle cx="12" cy="12" r="9"/></svg>';
  }

  let iconTheme = null;
  let scaledSvgCache = Object.create(null);

  function setIconTheme(bundle) {
    if (!bundle || typeof bundle !== 'object' || !bundle.svgs) return;
    iconTheme = bundle;
    scaledSvgCache = Object.create(null);
  }

  function hasIconTheme() {
    return Boolean(iconTheme && iconTheme.svgs);
  }

  function getScaledThemeSvg(iconId) {
    if (!iconTheme || !iconId || !iconTheme.svgs || !iconTheme.svgs[iconId]) return '';
    if (scaledSvgCache[iconId]) return scaledSvgCache[iconId];
    const raw = iconTheme.svgs[iconId];
    const scaled = raw.replace(/^<svg\\b([^>]*)>/i, (_m, attrs) => {
      const cleaned = attrs
        .replace(/\\s+(?:width|height)=("[^"]*"|'[^']*')/gi, '')
        .replace(/\\s+aria-hidden=("[^"]*"|'[^']*')/gi, '');
      return '<svg width="15" height="15" aria-hidden="true"' + cleaned + '>';
    });
    scaledSvgCache[iconId] = scaled;
    return scaled;
  }

  function resolveThemeIconId(entry) {
    if (!iconTheme) return '';
    const name = String(entry && entry.name || '').toLowerCase();
    if (entry && entry.isDirectory) {
      if (name && iconTheme.folderNames && iconTheme.folderNames[name]) {
        return iconTheme.folderNames[name];
      }
      return iconTheme.defaultFolder || 'folder';
    }
    if (name && iconTheme.fileNames && iconTheme.fileNames[name]) {
      return iconTheme.fileNames[name];
    }
    if (name && iconTheme.fileExtensions) {
      let idx = name.indexOf('.');
      while (idx >= 0 && idx < name.length - 1) {
        const sub = name.slice(idx + 1);
        if (iconTheme.fileExtensions[sub]) return iconTheme.fileExtensions[sub];
        idx = name.indexOf('.', idx + 1);
      }
    }
    const ext = String(entry && entry.ext || '').replace(/^\\./, '').toLowerCase();
    if (ext && iconTheme.fileExtensions && iconTheme.fileExtensions[ext]) {
      return iconTheme.fileExtensions[ext];
    }
    return iconTheme.defaultFile || 'document';
  }

  function entryIcon(entry, expanded = false) {
    const themed = getScaledThemeSvg(resolveThemeIconId(entry));
    if (themed) return themed;

    if (entry && entry.isDirectory) {
      if (expanded) {
        return '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
          '<path d="M1.5 3.2C1.5 2.54 2.04 2 2.7 2H6.1L7.3 3.3H13.3C13.96 3.3 14.5 3.84 14.5 4.5V6H3.2C2.35 6 1.63 6.57 1.42 7.38L1.5 3.2Z" fill="var(--fm-folder-tab)"/>' +
          '<path d="M2.2 5.6H13.9C14.62 5.6 15.16 6.26 15.02 6.96L13.92 12.56C13.81 13.12 13.32 13.52 12.75 13.52H2.2C1.54 13.52 1 12.98 1 12.32V6.8C1 6.14 1.54 5.6 2.2 5.6Z" fill="var(--fm-folder-body)" stroke="var(--fm-folder-stroke)" stroke-width="1"/>' +
          '</svg>';
      }
      return '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
        '<path d="M1.5 3.3C1.5 2.58 2.08 2 2.8 2H6.1L7.35 3.35H13.2C13.92 3.35 14.5 3.93 14.5 4.65V6.2H1.5V3.3Z" fill="var(--fm-folder-tab)"/>' +
        '<rect x="1.5" y="4.8" width="13" height="8.7" rx="1.3" fill="var(--fm-folder-body)" stroke="var(--fm-folder-stroke)" stroke-width="1"/>' +
        '</svg>';
    }

    return '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
      '<path d="M3.5 2.2C3.5 1.81 3.81 1.5 4.2 1.5H9.6L13 4.9V13.8C13 14.19 12.69 14.5 12.3 14.5H4.2C3.81 14.5 3.5 14.19 3.5 13.8V2.2Z" fill="var(--fm-file-body)" stroke="var(--fm-folder-stroke)" stroke-width="0.95" stroke-linejoin="round"/>' +
      '<path d="M9.6 1.5V4.4C9.6 4.68 9.82 4.9 10.1 4.9H13L9.6 1.5Z" fill="var(--fm-file-fold)"/>' +
      '</svg>';
  }

  function buildChangeTree(items) {
    const root = { relPath: '', name: '', isDirectory: true, children: new Map() };
    for (const item of Array.isArray(items) ? items : []) {
      const parts = String(item.relPath || '').split('/').filter(Boolean);
      if (!parts.length) continue;
      let cur = root;
      for (let i = 0; i < parts.length; i++) {
        const seg = parts[i];
        const isLast = i === parts.length - 1;
        const relPath = parts.slice(0, i + 1).join('/');
        if (isLast) {
          cur.children.set(seg, { ...item, isDirectory: false, children: null });
        } else {
          let dirNode = cur.children.get(seg);
          if (!dirNode || !dirNode.isDirectory) {
            dirNode = { relPath, name: seg, isDirectory: true, children: new Map() };
            cur.children.set(seg, dirNode);
          }
          cur = dirNode;
        }
      }
    }
    function sortNode(node) {
      if (!node.children) return [];
      const arr = [...node.children.values()];
      arr.sort((a, b) => {
        if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
        return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
      });
      return arr.map(child => child.isDirectory ? { ...child, list: sortNode(child) } : child);
    }
    return sortNode(root);
  }

  const KW_RE = /^(?:import|export|from|default|const|let|var|function|async|await|return|if|else|for|while|do|switch|case|break|continue|try|catch|finally|throw|new|typeof|instanceof|void|delete|yield|static|readonly|class|extends|implements|interface|type|enum|namespace|declare|public|private|protected|true|false|null|undefined|this|super|def|elif|pass|with|as|in|not|and|or|lambda|func|package|defer|go|chan|select|range|struct|impl|fn|pub|mut|use|mod|match|SELECT|FROM|WHERE|INSERT|UPDATE|DELETE|JOIN|ORDER|BY|GROUP|LIMIT|AS|AND|OR|CREATE|TABLE)$/;
  const TYPE_RE = /^(?:string|number|boolean|any|unknown|never|object|symbol|bigint|int|float|double|bool|str|list|dict|tuple|Promise|Array|Record|Map|Set|WeakMap|WeakSet|RegExp|Error|Date|Math|JSON|Object|Number|String|Boolean|Buffer|URL|console|window|document|globalThis)$/;
  const JSON_TOK_RE = /"(?:\\\\.|[^"\\\\])*"(?=\\s*:)|"(?:\\\\.|[^"\\\\])*"|\\b(?:true|false|null)\\b|-?\\b\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?\\b/g;
  const CODE_TOK_RE = /\\/\\/.*$|\\/\\*[\\s\\S]*?\\*\\/|<!--[\\s\\S]*?-->|#(?![0-9a-fA-F]{3,8}\\b).*$|"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|\`(?:\\\\.|[^\`\\\\])*\`|<\\/?[A-Za-z][\\w:-]*|\\b[A-Za-z_$][\\w$-]*(?=\\s*[=:(])|\\b\\d+(?:\\.\\d+)?\\b|\\b[A-Za-z_$][\\w$]*\\b/gm;

  function highlightSinglePass(raw, re, classify) {
    let out = '';
    let last = 0;
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(raw)) !== null) {
      if (m.index > last) out += escapeHtml(raw.slice(last, m.index));
      const tok = m[0];
      const cls = classify(tok, raw, m.index);
      out += cls ? ('<span class="' + cls + '">' + escapeHtml(tok) + '</span>') : escapeHtml(tok);
      last = m.index + tok.length;
      if (re.lastIndex === m.index) re.lastIndex++;
    }
    if (last < raw.length) out += escapeHtml(raw.slice(last));
    return out || ' ';
  }

  function highlightCodeLine(line, ext) {
    const raw = String(line || '');
    if (!raw) return ' ';
    if (raw.length > 2000) return escapeHtml(raw);
    const cleanExt = String(ext || '').toLowerCase();
    if (cleanExt === '.txt' || cleanExt === '.log') return escapeHtml(raw);
    if (cleanExt === '.json') {
      return highlightSinglePass(raw, JSON_TOK_RE, function (tok, src, idx) {
        if (tok.startsWith('"')) {
          const rest = src.slice(idx + tok.length);
          return /^\\s*:/.test(rest) ? 'agy-fm-tok-key' : 'agy-fm-tok-str';
        }
        return 'agy-fm-tok-num';
      });
    }
    const isMarkupOrCss = cleanExt === '.html' || cleanExt === '.htm' || cleanExt === '.vue' || cleanExt === '.xml' || cleanExt === '.svg' || cleanExt === '.css' || cleanExt === '.scss' || cleanExt === '.less' || cleanExt === '.jsx' || cleanExt === '.tsx';
    const hasHashCmt = cleanExt === '.py' || cleanExt === '.sh' || cleanExt === '.bash' || cleanExt === '.zsh' || cleanExt === '.yaml' || cleanExt === '.yml' || cleanExt === '.toml' || cleanExt === '.rb' || cleanExt === '.conf' || cleanExt === '.env' || cleanExt === '';
    return highlightSinglePass(raw, CODE_TOK_RE, function (tok, src, idx) {
      if (tok.startsWith('//') || tok.startsWith('/*') || tok.startsWith('<!--')) return 'agy-fm-tok-cmt';
      if (tok.startsWith('#')) return hasHashCmt ? 'agy-fm-tok-cmt' : '';
      if (tok.startsWith('"') || tok.startsWith("'") || tok.startsWith('\`')) return 'agy-fm-tok-str';
      if (tok.startsWith('<')) return isMarkupOrCss ? 'agy-fm-tok-tag' : '';
      if (/^\\d/.test(tok)) return 'agy-fm-tok-num';
      const nextCh = src.slice(idx + tok.length).match(/^\\s*([=:(])/)?.[1] || '';
      if (nextCh === '(' && !/^(?:if|for|while|switch|catch|return|await|throw|typeof)$/.test(tok)) return 'agy-fm-tok-fn';
      if (KW_RE.test(tok)) return 'agy-fm-tok-kw';
      if (TYPE_RE.test(tok)) return 'agy-fm-tok-key';
      if (nextCh === ':' || (nextCh === '=' && isMarkupOrCss)) return 'agy-fm-tok-key';
      return '';
    });
  }

  function formatJsonText(text) {
    try {
      const parsed = JSON.parse(text);
      const formatted = JSON.stringify(parsed, null, 2);
      return { ok: true, text: formatted, lines: formatted.split(/\\r?\\n/) };
    } catch {
      return { ok: false };
    }
  }

  function renderDiffTable(diffData) {
    const table = document.createElement('table');
    table.className = 'agy-fm-code';
    const tbody = document.createElement('tbody');
    for (const row of diffData.lines || []) {
      const tr = document.createElement('tr');
      const cls = row.type === 'add' ? 'agy-fm-diff-add'
        : row.type === 'del' ? 'agy-fm-diff-del'
        : row.type === 'hunk' ? 'agy-fm-diff-hunk'
        : 'agy-fm-diff-meta';
      tr.className = 'agy-fm-line ' + cls;
      const tdOld = document.createElement('td');
      tdOld.className = 'agy-fm-ln';
      tdOld.textContent = row.oldLine != null ? String(row.oldLine) : '';
      const tdNew = document.createElement('td');
      tdNew.className = 'agy-fm-ln';
      tdNew.textContent = row.newLine != null ? String(row.newLine) : '';
      const tdSrc = document.createElement('td');
      tdSrc.className = 'agy-fm-src';
      tdSrc.textContent = row.text || ' ';
      tr.append(tdOld, tdNew, tdSrc);
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    return table;
  }

  function showInputModal({ title, placeholder = '', defaultValue = '', confirmText = '确定' } = {}) {
    return new Promise(resolve => {
      const backdrop = document.createElement('div');
      backdrop.className = 'agy-fm-modal-backdrop agy-fm-surface';
      backdrop.setAttribute('data-agy-file-manager-root', 'modal');
      backdrop.innerHTML =
        '<div class="agy-fm-modal" role="dialog" aria-modal="true">' +
          '<div class="agy-fm-modal-head">' + escapeHtml(title || '') + '</div>' +
          '<div class="agy-fm-modal-body">' +
            '<input type="text" class="agy-fm-input" placeholder="' + escapeHtml(placeholder) + '" />' +
          '</div>' +
          '<div class="agy-fm-modal-foot">' +
            '<button type="button" class="agy-fm-btn sm" data-m="cancel">取消</button>' +
            '<button type="button" class="agy-fm-btn sm primary" data-m="ok">' + escapeHtml(confirmText) + '</button>' +
          '</div>' +
        '</div>';
      const input = backdrop.querySelector('input');
      input.value = defaultValue || '';
      const done = val => {
        backdrop.remove();
        resolve(val);
      };
      backdrop.querySelector('[data-m="cancel"]').addEventListener('click', () => done(null));
      backdrop.querySelector('[data-m="ok"]').addEventListener('click', () => done(input.value));
      backdrop.addEventListener('click', ev => { if (ev.target === backdrop) done(null); });
      input.addEventListener('keydown', ev => {
        if (ev.key === 'Enter') { ev.preventDefault(); done(input.value); }
        if (ev.key === 'Escape') { ev.preventDefault(); done(null); }
      });
      document.body.appendChild(backdrop);
      setTimeout(() => { input.focus(); input.select(); }, 0);
    });
  }

  function showConfirmModal({ title, message, confirmText = '确认', danger = false } = {}) {
    return new Promise(resolve => {
      const backdrop = document.createElement('div');
      backdrop.className = 'agy-fm-modal-backdrop agy-fm-surface';
      backdrop.setAttribute('data-agy-file-manager-root', 'modal');
      backdrop.innerHTML =
        '<div class="agy-fm-modal" role="dialog" aria-modal="true">' +
          '<div class="agy-fm-modal-head">' + escapeHtml(title || '') + '</div>' +
          '<div class="agy-fm-modal-body">' + escapeHtml(message || '') + '</div>' +
          '<div class="agy-fm-modal-foot">' +
            '<button type="button" class="agy-fm-btn sm" data-m="cancel">取消</button>' +
            '<button type="button" class="agy-fm-btn sm ' + (danger ? 'danger' : 'primary') + '" data-m="ok">' + escapeHtml(confirmText) + '</button>' +
          '</div>' +
        '</div>';
      const done = val => {
        backdrop.remove();
        resolve(val);
      };
      backdrop.querySelector('[data-m="cancel"]').addEventListener('click', () => done(false));
      backdrop.querySelector('[data-m="ok"]').addEventListener('click', () => done(true));
      backdrop.addEventListener('click', ev => { if (ev.target === backdrop) done(false); });
      document.body.appendChild(backdrop);
      backdrop.querySelector('[data-m="ok"]').focus();
    });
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
    setIconTheme,
    hasIconTheme,
    buildChangeTree,
    highlightCodeLine,
    formatJsonText,
    renderDiffTable,
    showInputModal,
    showConfirmModal,
    renderSimpleMarkdown
  };
})();
`;
