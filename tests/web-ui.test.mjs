import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildFallbackText, renderExplorerHtml, startExplorerServer } from '../lib/web-ui.mjs';
import { getIconThemeBundle } from '../lib/icon-theme.mjs';
import { SHARED_UI_HELPERS_SOURCE } from '../lib/ui-assets.mjs';
import { probeCdpStatus, selectTargetPage } from '../lib/cdp-inserter.mjs';

test('explorer HTTP API enforces token and handles tree, preview, insert, cdp-status, and relaunch', async () => {
  const base = mkdtempSync(join(tmpdir(), 'agy-fm-web-'));
  const ws = join(base, 'ws');
  mkdirSync(ws, { recursive: true });
  writeFileSync(join(ws, 'hello.txt'), 'line1\nline2\n');

  const insertedCalls = [];
  let relaunchCalls = 0;
  const srv = await startExplorerServer({
    port: 0,
    token: 'secret-token-123',
    defaultRoot: ws,
    cdpStatusProvider: async () => ({
      cdpReady: false,
      port: 0,
      reason: 'port-file-missing',
      powertoolsEnabled: true,
      manualCommand: 'open -a "Antigravity" --args --remote-debugging-port=0'
    }),
    relauncher: async () => {
      relaunchCalls++;
      return { scheduled: true, reason: 'scheduled' };
    },
    inserter: async (payload, ctx) => {
      insertedCalls.push({ payload, ctx });
      return { ok: true, mode: payload.mode, name: payload.name };
    }
  });

  try {
    const baseUrl = `http://127.0.0.1:${srv.port}`;

    const health = await fetch(`${baseUrl}/api/health`).then(r => r.json());
    assert.equal(health.ok, true);

    const unauth = await fetch(`${baseUrl}/api/tree?root=${encodeURIComponent(ws)}`);
    assert.equal(unauth.status, 401);

    const cdpStatus = await fetch(`${baseUrl}/api/cdp-status`, {
      headers: { 'X-Sidecar-Token': 'secret-token-123' }
    }).then(r => r.json());
    assert.equal(cdpStatus.cdpReady, false);
    assert.equal(cdpStatus.powertoolsEnabled, true);

    const relaunch = await fetch(`${baseUrl}/api/relaunch`, {
      method: 'POST',
      headers: { 'X-Sidecar-Token': 'secret-token-123' },
      body: '{}'
    }).then(r => r.json());
    assert.equal(relaunch.scheduled, true);
    assert.equal(relaunchCalls, 1);

    const treeRes = await fetch(`${baseUrl}/api/tree?root=${encodeURIComponent(ws)}`, {
      headers: { 'X-Sidecar-Token': 'secret-token-123' }
    });
    assert.equal(treeRes.status, 200);
    const treeData = await treeRes.json();
    assert.equal(treeData.entries[0].name, 'hello.txt');

    const recentRes = await fetch(`${baseUrl}/api/recent?root=${encodeURIComponent(ws)}`, {
      headers: { 'X-Sidecar-Token': 'secret-token-123' }
    });
    assert.equal(recentRes.status, 200);
    const recentData = await recentRes.json();
    assert.equal(recentData.recentFiles[0].name, 'hello.txt');

    const appsRes = await fetch(`${baseUrl}/api/apps`, {
      headers: { 'X-Sidecar-Token': 'secret-token-123' }
    });
    assert.equal(appsRes.status, 200);
    const appsData = await appsRes.json();
    assert.equal(appsData.apps.length, 4);

    const scRes = await fetch(`${baseUrl}/api/search-content?root=${encodeURIComponent(ws)}&q=line2`, {
      headers: { 'X-Sidecar-Token': 'secret-token-123' }
    });
    assert.equal(scRes.status, 200);
    const scData = await scRes.json();
    assert.equal(scData.matches.length, 1);
    assert.equal(scData.matches[0].line, 2);

    const createRes = await fetch(`${baseUrl}/api/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': 'secret-token-123' },
      body: JSON.stringify({ root: ws, parentPath: '', name: 'created.txt' })
    });
    assert.equal(createRes.status, 200);
    assert.equal((await createRes.json()).relPath, 'created.txt');

    const prevRes = await fetch(`${baseUrl}/api/preview?root=${encodeURIComponent(ws)}&path=hello.txt`, {
      headers: { 'X-Sidecar-Token': 'secret-token-123' }
    });
    const prevData = await prevRes.json();
    assert.equal(prevData.kind, 'text');
    assert.deepEqual(prevData.lines, ['line1', 'line2']);

    const insRes = await fetch(`${baseUrl}/api/insert`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sidecar-Token': 'secret-token-123'
      },
      body: JSON.stringify({
        root: ws,
        path: 'hello.txt',
        conversationId: 'conv-42',
        startLine: 1,
        endLine: 2
      })
    });
    assert.equal(insRes.status, 200);
    const insData = await insRes.json();
    assert.equal(insData.ok, true);
    assert.equal(insertedCalls.length, 1);
    assert.equal(insertedCalls[0].ctx.conversationId, 'conv-42');
    assert.equal(insertedCalls[0].payload.startLine, 1);
    assert.equal(insertedCalls[0].payload.endLine, 2);
  } finally {
    await srv.close();
    rmSync(base, { recursive: true, force: true });
  }
});

test('insert returns 503 with fallbackText when CDP is unavailable', async () => {
  const base = mkdtempSync(join(tmpdir(), 'agy-fm-fb-'));
  const ws = join(base, 'ws');
  mkdirSync(ws, { recursive: true });
  writeFileSync(join(ws, 'app.js'), 'a\nb\nc\n');

  const srv = await startExplorerServer({
    port: 0,
    token: 'tok',
    inserter: async () => {
      const err = new Error('未检测到调试端口');
      err.code = 'CDP_UNAVAILABLE';
      throw err;
    }
  });

  try {
    const res = await fetch(`http://127.0.0.1:${srv.port}/api/insert`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': 'tok' },
      body: JSON.stringify({ root: ws, path: 'app.js', startLine: 2, endLine: 3 })
    });
    assert.equal(res.status, 503);
    const data = await res.json();
    assert.equal(data.code, 'CDP_UNAVAILABLE');
    assert.equal(data.fallbackText, '@app.js#L2-L3');
  } finally {
    await srv.close();
    rmSync(base, { recursive: true, force: true });
  }
});

test('buildFallbackText and probeCdpStatus handle missing port file and snippets', async () => {
  assert.equal(buildFallbackText({ relPath: 'a/b.ts' }), '@a/b.ts');
  assert.equal(buildFallbackText({ relPath: 'a/b.ts', startLine: 5, endLine: 5 }), '@a/b.ts#L5');
  assert.equal(buildFallbackText({ mode: 'snippet', text: '```js\nx\n```' }), '```js\nx\n```');

  const status = await probeCdpStatus({ portFile: '/tmp/nonexistent-devtools-port-file-xyz', home: '/tmp/nonexistent-home-xyz' });
  assert.equal(status.cdpReady, false);
  assert.equal(status.reason, 'port-file-missing');
  assert.equal(status.powertoolsEnabled, false);
});

test('renderExplorerHtml embeds valid shared UI script and SVG brand markers', () => {
  const html = renderExplorerHtml({ defaultRoot: '/tmp/demo' });
  assert.match(html, /agy-fm-surface/);
  assert.match(html, /__agyFileManagerUi/);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length >= 1);
  for (const [, code] of scripts) {
    assert.doesNotThrow(() => new Function(code));
  }
});

test('shared highlightCodeLine highlights JS/Vue/JSON cleanly and skips >2000 char lines', () => {
  const prevUi = globalThis.__agyFileManagerUi;
  delete globalThis.__agyFileManagerUi;
  try {
    // Stale __agyFileManagerUi from an older version must be replaced when helpers re-run.
    globalThis.__agyFileManagerUi = { stale: true };
    new Function(SHARED_UI_HELPERS_SOURCE)();
    const ui = globalThis.__agyFileManagerUi;
    assert.equal(ui.stale, undefined);
    const icons = [
      'caret', 'vscode', 'antigravity-ide', 'terminal', 'finder', 'more',
      'folder-tree', 'folder-open', 'search', 'refresh', 'folder-plus',
      'file-plus', 'close', 'chevron', 'insert', 'copy', 'duplicate',
      'paste', 'edit', 'trash', 'star', 'star-filled', 'locate', 'diff',
      'check-square', 'eye', 'maximize', 'minimize', 'settings'
    ];
    const fallbackSvg = ui.toolbarIcon('nonexistent-icon-xyz', 14);
    const seen = new Set();
    for (const name of icons) {
      const svg = ui.toolbarIcon(name, 14);
      assert.notEqual(svg, fallbackSvg, `icon ${name} fell back to circle`);
      assert.ok(!seen.has(svg), `icon ${name} duplicated another icon`);
      seen.add(svg);
    }
    assert.match(ui.highlightCodeLine('const x = fn("hi");', '.ts'), /agy-fm-tok-kw/);
    assert.match(ui.highlightCodeLine('const x = fn("hi");', '.ts'), /agy-fm-tok-fn/);
    assert.match(ui.highlightCodeLine('<div class="a">', '.vue'), /agy-fm-tok-tag/);
    // Ensure string containing "false" in JSON is not nested with tok-num span
    const jsonHtml = ui.highlightCodeLine('  "status": "false",', '.json');
    assert.match(jsonHtml, /agy-fm-tok-key/);
    assert.match(jsonHtml, /agy-fm-tok-str/);
    assert.doesNotMatch(jsonHtml, /agy-fm-tok-num/);
    // Long single-line protection
    const longHtml = ui.highlightCodeLine('const a = 1;'.repeat(300), '.js');
    assert.doesNotMatch(longHtml, /agy-fm-tok-/);
    // Clean bright brand icon (not dark muddy block) and Antigravity IDE Symbols file/folder icons
    const brandSvg = ui.brandIcon(18);
    assert.match(brandSvg, /#2563EB/);
    assert.doesNotMatch(brandSvg, /#18181B/);
    const theme = getIconThemeBundle();
    ui.setIconTheme(theme);
    assert.equal(ui.hasIconTheme(), true);
    const pkgSvg = ui.entryIcon({ name: 'package.json', isDirectory: false, ext: '.json' });
    assert.match(pkgSvg, /width="15" height="15"/);
    assert.notEqual(pkgSvg, ui.entryIcon({ name: 'unknown.bin', isDirectory: false, ext: '.bin' }));
    assert.notEqual(
      ui.entryIcon({ name: 'src', isDirectory: true }),
      ui.entryIcon({ name: 'node_modules', isDirectory: true })
    );
  } finally {
    if (prevUi) globalThis.__agyFileManagerUi = prevUi;
    else delete globalThis.__agyFileManagerUi;
  }
});

test('selectTargetPage prefers exact conversation hub page', () => {
  const pages = [
    { type: 'page', title: 'Antigravity', url: 'https://127.0.0.1:1234/c/other-id', webSocketDebuggerUrl: 'ws://1' },
    { type: 'page', title: 'Antigravity', url: 'https://127.0.0.1:1234/c/target-id', webSocketDebuggerUrl: 'ws://2' }
  ];
  const picked = selectTargetPage(pages, 'target-id');
  assert.equal(picked.webSocketDebuggerUrl, 'ws://2');
});
