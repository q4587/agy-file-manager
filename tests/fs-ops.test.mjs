import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  copyEntryToDir,
  copyFileToSystemClipboard,
  createEntry,
  duplicateEntry,
  prepareDiffAttach,
  readGitDiff,
  renameEntry,
  searchContent,
  trashEntry
} from '../lib/fs-ops.mjs';

test('createEntry, renameEntry, duplicateEntry, copyEntryToDir, and trashEntry operate safely inside workspace', () => {
  const base = mkdtempSync(join(tmpdir(), 'agy-fm-ops-'));
  const fakeHome = join(base, 'home');
  const ws = join(base, 'ws');
  mkdirSync(join(fakeHome, '.Trash'), { recursive: true });
  mkdirSync(join(ws, 'sub'), { recursive: true });

  try {
    const createdFile = createEntry(ws, '', 'notes.txt', { isDirectory: false });
    assert.equal(createdFile.ok, true);
    assert.equal(createdFile.relPath, 'notes.txt');
    writeFileSync(createdFile.path, 'hello world\nsecond line\n');

    const createdDir = createEntry(ws, '', 'docs', { isDirectory: true });
    assert.equal(createdDir.isDirectory, true);

    assert.throws(() => createEntry(ws, '', '../escape.txt'), /非法字符/);
    assert.throws(() => createEntry(ws, '', 'notes.txt'), /已存在/);

    const dup = duplicateEntry(ws, 'notes.txt');
    assert.equal(dup.name, 'notes copy.txt');
    assert.equal(readFileSync(dup.path, 'utf8'), 'hello world\nsecond line\n');

    const copied = copyEntryToDir(ws, 'notes.txt', 'docs');
    assert.equal(copied.relPath, 'docs/notes.txt');
    assert.equal(readFileSync(copied.path, 'utf8'), 'hello world\nsecond line\n');

    // Cycle guard: cannot copy a folder into itself
    assert.throws(() => copyEntryToDir(ws, 'sub', 'sub'), /自身或子目录/);

    const renamed = renameEntry(ws, 'docs/notes.txt', 'readme.md');
    assert.equal(renamed.relPath, 'docs/readme.md');
    assert.equal(existsSync(join(realpathSync(ws), 'docs/notes.txt')), false);

    // Trash moves to fakeHome/.Trash on darwin fallback when osascript throws
    const trashed = trashEntry(ws, 'docs/readme.md', {
      platform: 'darwin',
      home: fakeHome,
      execSyncImpl: () => { throw new Error('finder unavailable'); }
    });
    assert.equal(trashed.trashed, true);
    assert.equal(existsSync(renamed.path), false);
    assert.equal(existsSync(join(fakeHome, '.Trash', 'readme.md')), true);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('searchContent finds matches across workspace files (Node fallback when rg missing)', () => {
  const base = mkdtempSync(join(tmpdir(), 'agy-fm-sc-'));
  const ws = join(base, 'ws');
  mkdirSync(join(ws, 'src'), { recursive: true });
  mkdirSync(join(ws, 'node_modules', 'pkg'), { recursive: true });
  writeFileSync(join(ws, 'src', 'alpha.js'), 'const a = 1;\nconst FIND_ME = 42;\n');
  writeFileSync(join(ws, 'src', 'binary.bin'), Buffer.from([0x00, 0x01, 0x46, 0x49, 0x4e, 0x44]));
  writeFileSync(join(ws, 'node_modules', 'pkg', 'index.js'), 'const FIND_ME = "ignored";\n');

  const prevPath = process.env.PATH;
  try {
    // Force PATH to empty so searchContent exercises its pure-Node fallback path as well.
    process.env.PATH = '';
    const res = searchContent(ws, 'find_me');
    assert.equal(res.matches.length, 1);
    assert.equal(res.matches[0].relPath, 'src/alpha.js');
    assert.equal(res.matches[0].line, 2);
    assert.match(res.matches[0].text, /FIND_ME/);
  } finally {
    process.env.PATH = prevPath;
    rmSync(base, { recursive: true, force: true });
  }
});

test('readGitDiff and prepareDiffAttach return diff lines for modified and untracked files', () => {
  const base = mkdtempSync(join(tmpdir(), 'agy-fm-diff-'));
  const ws = join(base, 'repo');
  mkdirSync(ws, { recursive: true });

  try {
    execFileSync('git', ['init'], { cwd: ws, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: ws, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.name', 'Test'], { cwd: ws, stdio: 'ignore' });
    writeFileSync(join(ws, 'a.js'), 'const v = 1;\n');
    execFileSync('git', ['add', 'a.js'], { cwd: ws, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: ws, stdio: 'ignore' });

    writeFileSync(join(ws, 'a.js'), 'const v = 2;\nconst w = 3;\n');
    const diff = readGitDiff(ws, 'a.js');
    assert.equal(diff.ok, true);
    assert.equal(diff.hasDiff, true);
    assert.ok(diff.lines.some(l => l.type === 'del' && l.text.includes('v = 1')));
    assert.ok(diff.lines.some(l => l.type === 'add' && l.text.includes('w = 3')));

    const payload = prepareDiffAttach(ws, 'a.js');
    assert.equal(payload.mode, 'snippet');
    assert.match(payload.text, /```diff/);

    writeFileSync(join(ws, 'newfile.txt'), 'brand new\n');
    const untrackedDiff = readGitDiff(ws, 'newfile.txt');
    assert.equal(untrackedDiff.hasDiff, true);
    assert.equal(untrackedDiff.untracked, true);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('copyFileToSystemClipboard supports single file/folder and multiple paths', () => {
  const base = mkdtempSync(join(tmpdir(), 'agy-fm-clip-'));
  const ws = join(base, 'ws');
  mkdirSync(join(ws, 'dir'), { recursive: true });
  writeFileSync(join(ws, 'clip.txt'), 'abc');

  const calls = [];
  try {
    const res = copyFileToSystemClipboard(ws, 'clip.txt', {
      platform: 'darwin',
      execSyncImpl: (cmd, args) => { calls.push({ cmd, args }); }
    });
    assert.equal(res.ok, true);
    assert.equal(res.count, 1);
    assert.equal(res.name, 'clip.txt');
    assert.equal(calls[0].cmd, '/usr/bin/osascript');
    assert.match(calls[0].args[calls[0].args.length - 1], /clip\.txt$/);

    const multiRes = copyFileToSystemClipboard(ws, ['clip.txt', 'dir'], {
      platform: 'darwin',
      execSyncImpl: (cmd, args) => { calls.push({ cmd, args }); }
    });
    assert.equal(multiRes.ok, true);
    assert.equal(multiRes.count, 2);
    assert.equal(multiRes.paths.length, 2);
    assert.match(calls[1].args.join(' '), /NSFilenamesPboardType/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
