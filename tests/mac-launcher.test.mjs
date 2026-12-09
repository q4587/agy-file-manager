import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AUTO_RELAUNCH_COOLDOWN_MS,
  cleanGuiEnv,
  isRemoteSshEnvironment,
  recordAutoRelaunchAttempt,
  recordDebugPortReady,
  resetAutoRelaunchCircuit,
  scheduleRelaunchWithDebugPort,
  shouldAutoRelaunchMac
} from '../lib/cdp-inserter.mjs';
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
    assert.match(launchScript, /NODE_USE_ENV_PROXY/);
    assert.match(launchScript, /ANTIGRAVITY_SIDECAR_/);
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

test('cleanGuiEnv and isRemoteSshEnvironment scrub sidecar vars and detect headless SSH', () => {
  const cleaned = cleanGuiEnv({
    PATH: '/usr/bin',
    ELECTRON_RUN_AS_NODE: '1',
    NODE_OPTIONS: '--max-old-space-size=4096',
    NODE_USE_ENV_PROXY: '0',
    ANTIGRAVITY_SIDECAR_WEB_PORT: '9000',
    ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:5000',
    AGY_RELAUNCH_TARGET: '/Applications/Antigravity.app'
  });
  assert.equal(cleaned.PATH, '/usr/bin');
  assert.equal(cleaned.ELECTRON_RUN_AS_NODE, undefined);
  assert.equal(cleaned.NODE_OPTIONS, undefined);
  assert.equal(cleaned.NODE_USE_ENV_PROXY, undefined);
  assert.equal(cleaned.ANTIGRAVITY_SIDECAR_WEB_PORT, undefined);
  assert.equal(cleaned.ANTIGRAVITY_LS_ADDRESS, undefined);
  assert.equal(cleaned.AGY_RELAUNCH_TARGET, undefined);

  assert.equal(isRemoteSshEnvironment({ platform: 'linux', env: { SSH_CONNECTION: '1 2 3 4' } }), true);
  assert.equal(isRemoteSshEnvironment({ platform: 'linux', env: { SSH_CONNECTION: '1 2 3 4', DISPLAY: ':0' } }), false);
  assert.equal(isRemoteSshEnvironment({ platform: 'win32', env: { SSH_CONNECTION: '1 2 3 4' } }), false);
});

test('shouldAutoRelaunchMac enforces session dedupe, cooldown, circuit breaker, and reset', () => {
  const base = mkdtempSync(join(tmpdir(), 'agy-fm-relaunch-state-'));
  try {
    const envA = { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:1001' };
    const envB = { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:1002' };
    const envC = { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:1003' };

    assert.equal(shouldAutoRelaunchMac({ dataDir: base, platform: 'darwin', env: {}, enabled: true }).reason, 'non-interactive');
    assert.equal(shouldAutoRelaunchMac({ dataDir: base, platform: 'darwin', env: envA, enabled: true, now: 1000 }).relaunch, true);

    recordAutoRelaunchAttempt({ dataDir: base, env: envA, now: 1000 });
    assert.equal(shouldAutoRelaunchMac({ dataDir: base, platform: 'darwin', env: envA, enabled: true, now: 2000 }).reason, 'already-attempted-session');
    assert.equal(shouldAutoRelaunchMac({ dataDir: base, platform: 'darwin', env: envB, enabled: true, now: 2000 }).reason, 'cooldown');

    const afterCooldown = 1000 + AUTO_RELAUNCH_COOLDOWN_MS + 100;
    assert.equal(shouldAutoRelaunchMac({ dataDir: base, platform: 'darwin', env: envB, enabled: true, now: afterCooldown }).relaunch, true);

    recordAutoRelaunchAttempt({ dataDir: base, env: envB, now: afterCooldown });
    const afterSecondCooldown = afterCooldown + AUTO_RELAUNCH_COOLDOWN_MS + 100;
    assert.equal(shouldAutoRelaunchMac({ dataDir: base, platform: 'darwin', env: envC, enabled: true, now: afterSecondCooldown }).reason, 'circuit-open');

    recordDebugPortReady({ dataDir: base });
    assert.equal(shouldAutoRelaunchMac({ dataDir: base, platform: 'darwin', env: envC, enabled: true, now: afterSecondCooldown }).relaunch, true);

    recordAutoRelaunchAttempt({ dataDir: base, env: envC, now: afterSecondCooldown });
    resetAutoRelaunchCircuit({ dataDir: base });
    assert.equal(shouldAutoRelaunchMac({ dataDir: base, platform: 'darwin', env: envA, enabled: true, now: afterSecondCooldown + AUTO_RELAUNCH_COOLDOWN_MS + 100 }).relaunch, true);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

test('scheduleRelaunchWithDebugPort on darwin uses SIGTERM shell script without osascript and cleans env', () => {
  const calls = [];
  const res = scheduleRelaunchWithDebugPort({
    platform: 'darwin',
    appPath: '/Applications/Antigravity.app',
    now: Date.now() + 900000,
    env: {
      PATH: '/usr/bin',
      ELECTRON_RUN_AS_NODE: '1',
      NODE_USE_ENV_PROXY: '0',
      ANTIGRAVITY_SIDECAR_WEB_PORT: '1234'
    },
    spawnImpl: (cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      return { unref() {} };
    }
  });
  assert.equal(res.scheduled, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, '/bin/sh');
  assert.equal(calls[0].args[0], '-c');
  assert.match(calls[0].args[1], /trap '' HUP TERM/);
  assert.match(calls[0].args[1], /kill -TERM/);
  assert.doesNotMatch(calls[0].args[1], /osascript/);
  assert.equal(calls[0].opts.env.ELECTRON_RUN_AS_NODE, undefined);
  assert.equal(calls[0].opts.env.NODE_USE_ENV_PROXY, undefined);
  assert.equal(calls[0].opts.env.ANTIGRAVITY_SIDECAR_WEB_PORT, undefined);
  assert.equal(calls[0].opts.env.AGY_RELAUNCH_TARGET, '/Applications/Antigravity.app');
});
