import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildRendererSource, handleRendererRpc } from '../lib/cdp-ui-host.mjs';

test('buildRendererSource generates syntactically valid browser script', () => {
  const src = buildRendererSource({ version: '0.1.0' });
  assert.match(src, /__agyFileManager/);
  assert.match(src, /agy-file-manager-titlebar-btn/);
  assert.match(src, /agy-file-manager-settings-trigger/);
  assert.match(src, /agy-file-manager-project-tags/);
  assert.match(src, /project-tag-filter/);
  assert.match(src, /openProjectTagModal/);
  assert.match(src, /isTagHidden/);
  assert.match(src, /data-agy-fm-tag-hidden/);
  assert.match(src, /getRowLabelText/);
  assert.match(src, /data-agy-fm-project-list/);
  assert.match(src, /resolveSidebarSettingsTarget/);
  assert.match(src, /group\/plugin-row/);
  assert.match(src, /toolbarIcon\('folder-tree',\s*16\)/);
  assert.match(src, /OBSERVER_IGNORE_SELECTOR/);
  assert.match(src, /在文件树中打开/);
  assert.match(src, /最近变动/);
  assert.match(src, /在 VS Code 中打开/);
  assert.doesNotThrow(() => new Function(src));
});

test('handleRendererRpc dispatches fs and panel state methods', async () => {
  const base = mkdtempSync(join(tmpdir(), 'agy-fm-rpc-'));
  const ws = join(base, 'proj');
  mkdirSync(ws, { recursive: true });
  writeFileSync(join(ws, 'index.ts'), 'export const x = 1;\n');

  const state = { activeRoot: '' };
  try {
    const tree = await handleRendererRpc({ method: 'fs.tree', params: { root: ws, path: '' } }, state);
    assert.equal(tree.entries[0].name, 'index.ts');

    const recent = await handleRendererRpc({ method: 'fs.recent', params: { root: ws } }, state);
    assert.equal(recent.recentFiles[0].name, 'index.ts');

    const apps = await handleRendererRpc({ method: 'app.list', params: {} }, state);
    assert.equal(apps.apps.length, 4);

    const search = await handleRendererRpc({ method: 'fs.search', params: { root: ws, q: 'index' } }, state);
    assert.equal(search.results.length, 1);

    const contentSearch = await handleRendererRpc({ method: 'fs.searchContent', params: { root: ws, q: 'export const' } }, state);
    assert.equal(contentSearch.matches.length, 1);
    assert.equal(contentSearch.matches[0].line, 1);

    const created = await handleRendererRpc({ method: 'fs.create', params: { root: ws, parentPath: '', name: 'extra.ts' } }, state);
    assert.equal(created.relPath, 'extra.ts');
    const dup = await handleRendererRpc({ method: 'fs.duplicate', params: { root: ws, path: 'extra.ts' } }, state);
    assert.equal(dup.name, 'extra copy.ts');
    const renamed = await handleRendererRpc({ method: 'fs.rename', params: { root: ws, path: dup.relPath, newName: 'renamed.ts' } }, state);
    assert.equal(renamed.relPath, 'renamed.ts');

    const preview = await handleRendererRpc({ method: 'fs.preview', params: { root: ws, path: 'index.ts' } }, state);
    assert.equal(preview.kind, 'text');
    assert.deepEqual(preview.lines, ['export const x = 1;']);

    const attach = await handleRendererRpc({ method: 'fs.prepareAttach', params: { root: ws, path: 'index.ts', startLine: 1, endLine: 1 } }, state);
    assert.equal(attach.mode, 'mention');
    assert.equal(attach.startLine, 1);

    await handleRendererRpc({ method: 'panel.setRoot', params: { root: ws } }, state);
    const got = await handleRendererRpc({ method: 'panel.getState', params: {} }, state);
    assert.equal(got.activeRoot, ws);

    const iconBundle = await handleRendererRpc({ method: 'ui.iconTheme', params: {} }, state);
    assert.ok(Object.keys(iconBundle.svgs || {}).length >= 200);
    assert.equal(iconBundle.folderNames.src, 'folder-orange-code');
    assert.equal(iconBundle.fileNames['package.json'], 'node');

    const launcherSt = await handleRendererRpc({ method: 'launcher.status', params: {} }, state);
    assert.equal(typeof launcherSt.exists, 'boolean');
    assert.equal(typeof launcherSt.manualCommand, 'string');

    const createdTag = await handleRendererRpc({ method: 'tags.upsert', params: { name: 'Core', color: 'cyan' } }, state);
    assert.equal(createdTag.tag.name, 'Core');
    const projSet = await handleRendererRpc({ method: 'tags.setProject', params: { projectKey: ws, tagIds: [createdTag.tag.id] } }, state);
    assert.deepEqual(projSet.tagIds, [createdTag.tag.id]);
    const listedTags = await handleRendererRpc({ method: 'tags.list', params: {} }, state);
    assert.ok(listedTags.tags.some(t => t.id === createdTag.tag.id));
    await handleRendererRpc({ method: 'tags.delete', params: { id: createdTag.tag.id } }, state);

    await assert.rejects(() => handleRendererRpc({ method: 'unknown.op' }, state), /未知方法/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
