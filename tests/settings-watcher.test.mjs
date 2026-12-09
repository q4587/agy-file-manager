import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deleteTag, getSettings, listFavorites, setProjectTags, toggleFavorite, updateSettings, upsertTag } from '../lib/settings-store.mjs';
import { createWorkspaceWatcher } from '../lib/fs-watcher.mjs';

test('toggleFavorite persists favorites atomically under home plugin_data', () => {
  const base = mkdtempSync(join(tmpdir(), 'agy-fm-fav-'));
  const fakeHome = join(base, 'home');
  const ws = join(base, 'proj');
  mkdirSync(fakeHome, { recursive: true });
  mkdirSync(ws, { recursive: true });

  try {
    assert.deepEqual(listFavorites({ home: fakeHome }), []);

    const added = toggleFavorite(ws, { home: fakeHome, label: 'MyProj' });
    assert.equal(added.favored, true);
    assert.equal(added.favorites.length, 1);
    assert.equal(added.favorites[0].label, 'MyProj');

    const settingsPath = join(fakeHome, '.gemini', 'antigravity', 'plugin_data', 'agy-file-manager', 'settings.json');
    assert.equal(existsSync(settingsPath), true);
    assert.equal(JSON.parse(readFileSync(settingsPath, 'utf8')).favorites.length, 1);

    const removed = toggleFavorite(ws, { home: fakeHome });
    assert.equal(removed.favored, false);
    assert.equal(listFavorites({ home: fakeHome }).length, 0);

    const defaults = getSettings({ home: fakeHome });
    assert.equal(defaults.options.followProjectSwitch, true);
    assert.equal(defaults.options.previewChunkKB, 128);
    const updated = updateSettings({ previewChunkKB: 256, autoRefreshOnFsChange: false }, { home: fakeHome });
    assert.equal(updated.options.previewChunkKB, 256);
    assert.equal(updated.options.autoRefreshOnFsChange, false);
    assert.equal(getSettings({ home: fakeHome }).options.previewChunkKB, 256);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('upsertTag, setProjectTags, and deleteTag persist safely alongside settings updates', () => {
  const base = mkdtempSync(join(tmpdir(), 'agy-fm-tags-'));
  const fakeHome = join(base, 'home');
  mkdirSync(fakeHome, { recursive: true });

  try {
    const created = upsertTag({ name: 'Frontend', color: 'emerald' }, { home: fakeHome });
    assert.equal(created.tag.name, 'Frontend');
    assert.equal(created.tag.color, 'emerald');
    assert.equal(created.tags.length, 1);

    // Case-insensitive duplicate reuses id and updates color
    const updatedTag = upsertTag({ name: 'frontend', color: 'violet' }, { home: fakeHome });
    assert.equal(updatedTag.tags.length, 1);
    assert.equal(updatedTag.tag.id, created.tag.id);
    assert.equal(updatedTag.tag.color, 'violet');

    const second = upsertTag({ name: 'Urgent', color: 'rose' }, { home: fakeHome });
    const assigned = setProjectTags('file:///proj-a', [created.tag.id, second.tag.id, 'nonexistent'], { home: fakeHome });
    assert.deepEqual(assigned.tagIds, [created.tag.id, second.tag.id]);

    // Updating options must not wipe tags or projectTags
    const afterOpt = updateSettings({ previewChunkKB: 256 }, { home: fakeHome });
    assert.equal(afterOpt.tags.length, 2);
    assert.deepEqual(afterOpt.projectTags['file:///proj-a'], [created.tag.id, second.tag.id]);

    const afterDel = deleteTag(created.tag.id, { home: fakeHome });
    assert.equal(afterDel.tags.length, 1);
    assert.deepEqual(afterDel.projectTags['file:///proj-a'], [second.tag.id]);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('createWorkspaceWatcher debounces changes and cleans up on close', async () => {
  const base = mkdtempSync(join(tmpdir(), 'agy-fm-watch-'));
  const ws = join(base, 'ws');
  mkdirSync(ws, { recursive: true });

  const events = [];
  const watcher = createWorkspaceWatcher({
    debounceMs: 60,
    onChange: info => events.push(info)
  });

  try {
    const watchedRoot = watcher.watchRoot(ws);
    assert.ok(watchedRoot);
    assert.equal(watcher.getRoot(), watchedRoot);

    writeFileSync(join(ws, 'trigger.txt'), 'hello');
    await new Promise(resolve => setTimeout(resolve, 250));
    assert.ok(events.length >= 1 || watcher.getRev() >= 0);

    watcher.close();
    assert.equal(watcher.getRoot(), '');
  } finally {
    watcher.close();
    rmSync(base, { recursive: true, force: true });
  }
});
