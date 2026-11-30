import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listDir, listRecentChanges, prepareAttach, readPreview, searchFiles } from '../lib/fs-service.mjs';

function makeFixture() {
  const base = mkdtempSync(join(tmpdir(), 'agy-fm-fs-'));
  const ws = join(base, 'workspace');
  const outside = join(base, 'outside');
  mkdirSync(join(ws, 'src'), { recursive: true });
  mkdirSync(join(ws, 'node_modules', 'pkg'), { recursive: true });
  mkdirSync(outside, { recursive: true });

  writeFileSync(join(ws, '.env'), 'SECRET=1\n');
  writeFileSync(join(ws, 'README.md'), '# Title\n\nHello\n');
  writeFileSync(join(ws, 'src', 'app.js'), 'const a = 1;\nconst b = 2;\nconsole.log(a + b);\n');
  writeFileSync(join(ws, 'src', 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  writeFileSync(join(ws, 'src', 'bin.dat'), Buffer.from([0x01, 0x00, 0x02, 0x03]));
  writeFileSync(join(ws, 'node_modules', 'pkg', 'index.js'), 'module.exports = 1;\n');
  writeFileSync(join(outside, 'secret.txt'), 'top-secret\n');
  try {
    symlinkSync(join(outside, 'secret.txt'), join(ws, 'escape-link.txt'));
  } catch {}

  return { base, ws, cleanup: () => rmSync(base, { recursive: true, force: true }) };
}

test('listDir sorts directories first, hides dotfiles by default, and blocks symlink escapes', () => {
  const { ws, cleanup } = makeFixture();
  try {
    const res = listDir(ws, '');
    const names = res.entries.map(e => e.name);
    assert.deepEqual(names, ['node_modules', 'src', 'README.md']);

    const withHidden = listDir(ws, '', { showHidden: true });
    assert.ok(withHidden.entries.some(e => e.name === '.env'));
    assert.ok(!withHidden.entries.some(e => e.name === 'escape-link.txt'));

    assert.throws(() => listDir(ws, '../outside'), /工作区外/);
  } finally {
    cleanup();
  }
});

test('searchFiles finds nested workspace files while skipping node_modules', () => {
  const { ws, cleanup } = makeFixture();
  try {
    const res = searchFiles(ws, 'app.js');
    assert.equal(res.results.length, 1);
    assert.equal(res.results[0].relPath, 'src/app.js');

    const pkgRes = searchFiles(ws, 'index.js');
    assert.equal(pkgRes.results.length, 0);
  } finally {
    cleanup();
  }
});

test('readPreview detects markdown, text truncation, images, and binary files', () => {
  const { ws, cleanup } = makeFixture();
  try {
    const md = readPreview(ws, 'README.md');
    assert.equal(md.kind, 'text');
    assert.equal(md.isMarkdown, true);
    assert.equal(md.lineCount, 3);

    const trunc = readPreview(ws, 'src/app.js', { maxTextBytes: 10 });
    assert.equal(trunc.kind, 'text');
    assert.equal(trunc.truncated, true);
    assert.equal(trunc.hasMoreBytes, true);
    const nextChunk = readPreview(ws, 'src/app.js', { maxTextBytes: 100, offset: trunc.nextOffset });
    assert.equal(nextChunk.kind, 'text');
    assert.equal(nextChunk.hasMoreBytes, false);
    assert.equal(trunc.text + nextChunk.text, 'const a = 1;\nconst b = 2;\nconsole.log(a + b);\n');

    const img = readPreview(ws, 'src/logo.png');
    assert.equal(img.kind, 'image');
    assert.equal(img.mimeType, 'image/png');

    const bin = readPreview(ws, 'src/bin.dat');
    assert.equal(bin.kind, 'binary');

    assert.throws(() => readPreview(ws, 'escape-link.txt'), /工作区外|不存在/);
  } finally {
    cleanup();
  }
});

test('prepareAttach produces mention, media, and snippet payloads', () => {
  const { ws, cleanup } = makeFixture();
  try {
    const rootPayload = prepareAttach(ws, '');
    assert.equal(rootPayload.mode, 'mention');
    assert.equal(rootPayload.isDirectory, true);
    assert.equal(rootPayload.relPath, '');
    assert.equal(rootPayload.name, 'workspace');

    const dirPayload = prepareAttach(ws, 'src');
    assert.equal(dirPayload.mode, 'mention');
    assert.equal(dirPayload.isDirectory, true);

    const fileMention = prepareAttach(ws, 'src/app.js', { startLine: 2, endLine: 3 });
    assert.equal(fileMention.mode, 'mention');
    assert.equal(fileMention.startLine, 2);
    assert.equal(fileMention.endLine, 3);

    const snippet = prepareAttach(ws, 'src/app.js', { startLine: 1, endLine: 2, insertMode: 'snippet' });
    assert.equal(snippet.mode, 'snippet');
    assert.match(snippet.text, /src\/app\.js#L1-L2/);
    assert.match(snippet.text, /const a = 1;/);

    const media = prepareAttach(ws, 'src/logo.png');
    assert.equal(media.mode, 'media');
    assert.equal(media.mimeType, 'image/png');
    assert.ok(media.base64.length > 0);
  } finally {
    cleanup();
  }
});

test('listRecentChanges reports git status changes and mtime-ordered recent files', () => {
  const base = mkdtempSync(join(tmpdir(), 'agy-fm-recent-'));
  const ws = join(base, 'repo');
  mkdirSync(join(ws, 'src'), { recursive: true });
  writeFileSync(join(ws, 'README.md'), '# Init\n');
  writeFileSync(join(ws, 'src', 'a.js'), 'const a = 1;\n');

  try {
    execFileSync('git', ['init'], { cwd: ws, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: ws, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: ws, stdio: 'ignore' });
    execFileSync('git', ['add', '.'], { cwd: ws, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: ws, stdio: 'ignore' });

    writeFileSync(join(ws, 'src', 'a.js'), 'const a = 2;\n');
    writeFileSync(join(ws, 'src', 'b.js'), 'const b = 3;\n');
    const older = new Date(Date.now() - 60000);
    utimesSync(join(ws, 'README.md'), older, older);

    const res = listRecentChanges(ws);
    assert.equal(res.isGitRepo, true);
    const byRel = new Map(res.gitChanges.map(x => [x.relPath, x]));
    assert.equal(byRel.get('src/a.js')?.status, 'M');
    assert.equal(byRel.get('src/b.js')?.status, 'U');
    assert.ok(res.recentFiles.length >= 3);
    assert.notEqual(res.recentFiles[res.recentFiles.length - 1].relPath, 'src/b.js');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
