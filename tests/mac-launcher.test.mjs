import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createMacDirectLauncher,
  inspectMacDirectLauncher,
  isOwnedMacLauncher,
  macDirectLauncherPath,
  removeMacDirectLauncher
} from '../lib/mac-launcher.mjs';

test('createMacDirectLauncher, inspectMacDirectLauncher, and removeMacDirectLauncher manage standalone app bundle', () => {
  const base = mkdtempSync(join(tmpdir(), 'agy-fm-launcher-'));
  const fakeHome = join(base, 'home');
  const fakeSourceApp = join(fakeHome, 'Applications', 'Antigravity.app');
  mkdirSync(join(fakeSourceApp, 'Contents', 'Resources'), { recursive: true });
  writeFileSync(join(fakeSourceApp, 'Contents', 'Resources', 'app.icns'), 'ICNS');

  const lsregisterCalls = [];
  try {
    const before = inspectMacDirectLauncher({ home: fakeHome, platform: 'darwin' });
    assert.equal(before.supported, true);
    assert.equal(before.exists, false);

    // Non-existent /Applications/Antigravity.app falls back cleanly if fakeSourceApp exists in ~/Applications
    const created = createMacDirectLauncher({
      home: fakeHome,
      platform: 'darwin',
      execSyncImpl: (cmd, args) => lsregisterCalls.push({ cmd, args })
    });
    assert.equal(created.ok, true);
    assert.equal(created.appPath, macDirectLauncherPath({ home: fakeHome }));
    assert.equal(isOwnedMacLauncher(created.appPath), true);
    assert.equal(existsSync(join(created.appPath, 'Contents', 'Info.plist')), true);
    assert.equal(existsSync(join(created.appPath, 'Contents', 'Resources', 'app.icns')), true);

    const launchScript = readFileSync(join(created.appPath, 'Contents', 'MacOS', 'launch'), 'utf8');
    assert.match(launchScript, /--remote-debugging-port=0/);
    assert.ok((statSync(join(created.appPath, 'Contents', 'MacOS', 'launch')).mode & 0o111) !== 0);

    const after = inspectMacDirectLauncher({ home: fakeHome, platform: 'darwin' });
    assert.equal(after.exists, true);

    const removed = removeMacDirectLauncher({ home: fakeHome, platform: 'darwin' });
    assert.equal(removed.removed, true);
    assert.equal(existsSync(created.appPath), false);

    // Refuses to overwrite/remove foreign app bundles without our marker
    mkdirSync(created.appPath, { recursive: true });
    assert.throws(() => createMacDirectLauncher({ home: fakeHome, platform: 'darwin' }), /非本插件创建/);
    assert.throws(() => removeMacDirectLauncher({ home: fakeHome, platform: 'darwin' }), /拒绝删除/);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
