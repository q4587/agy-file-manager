import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openInExternalApp, resolveExternalApp } from '../lib/app-opener.mjs';

test('resolveExternalApp locates VS Code, Antigravity IDE, and Terminal on macOS', () => {
  const existing = new Set([
    '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code',
    '/Applications/Antigravity IDE.app/Contents/Resources/app/bin/antigravity-ide',
    '/System/Applications/Utilities/Terminal.app'
  ]);
  const exists = p => existing.has(p);

  const vscode = resolveExternalApp('vscode', { platform: 'darwin', exists, env: {} });
  assert.equal(vscode?.mode, 'vscode-cli');
  assert.match(vscode.command, /bin\/code$/);

  const ide = resolveExternalApp('antigravity-ide', { platform: 'darwin', exists, env: {} });
  assert.equal(ide?.mode, 'vscode-cli');
  assert.match(ide.command, /antigravity-ide$/);

  const term = resolveExternalApp('terminal', { platform: 'darwin', exists, env: {} });
  assert.equal(term?.mode, 'mac-terminal');
  assert.match(term.command, /Terminal\.app$/);

  const finder = resolveExternalApp('finder', { platform: 'darwin', exists, env: {} });
  assert.equal(finder?.mode, 'mac-finder');
  assert.equal(finder.command, '/usr/bin/open');
});

test('openInExternalApp passes line numbers to editors and parent dir to terminal', () => {
  const base = mkdtempSync(join(tmpdir(), 'agy-fm-open-'));
  const ws = join(base, 'ws');
  mkdirSync(join(ws, 'src'), { recursive: true });
  const file = join(ws, 'src', 'index.js');
  writeFileSync(file, 'const x = 1;\n');

  const existing = new Set([
    '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code',
    '/Applications/Antigravity IDE.app/Contents/Resources/app/bin/antigravity-ide',
    '/System/Applications/Utilities/Terminal.app'
  ]);
  const calls = [];
  const spawnImpl = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    return { on() {}, unref() {} };
  };

  try {
    const rRoot = openInExternalApp(ws, '', 'vscode', {
      platform: 'darwin',
      exists: p => existing.has(p),
      spawnImpl
    });
    assert.equal(rRoot.ok, true);
    assert.deepEqual(calls[0].args, [rRoot.path]);

    const r1 = openInExternalApp(ws, 'src/index.js', 'vscode', {
      line: 12,
      platform: 'darwin',
      exists: p => existing.has(p),
      spawnImpl
    });
    assert.equal(r1.ok, true);
    assert.deepEqual(calls[1].args, ['-g', `${r1.path}:12:1`]);

    const r2 = openInExternalApp(ws, 'src/index.js', 'antigravity-ide', {
      line: 5,
      platform: 'darwin',
      exists: p => existing.has(p),
      spawnImpl
    });
    assert.equal(r2.ok, true);
    assert.deepEqual(calls[2].args, ['-g', `${r2.path}:5:1`]);

    const r3 = openInExternalApp(ws, 'src/index.js', 'terminal', {
      platform: 'darwin',
      exists: p => existing.has(p),
      spawnImpl
    });
    assert.equal(r3.ok, true);
    assert.equal(calls[3].cmd, '/usr/bin/open');
    assert.equal(calls[3].args[2], r3.path);
    assert.match(r3.path, /\/src$/);

    assert.throws(() => openInExternalApp(ws, '../outside', 'vscode', {
      platform: 'darwin',
      exists: p => existing.has(p),
      spawnImpl
    }), /工作区外/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
