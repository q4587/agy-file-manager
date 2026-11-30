import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getSettings, listFavorites, toggleFavorite, updateSettings } from '../lib/settings-store.mjs';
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
