import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installFileManager } from '../scripts/install.mjs';
import { uninstallFileManager } from '../scripts/uninstall.mjs';

test('install and uninstall isolate agy-file-manager without touching agy-powertools', () => {
  const home = mkdtempSync(join(tmpdir(), 'agy-fm-install-'));
  const geminiCfgDir = join(home, '.gemini', 'config');
  const powertoolsDir = join(geminiCfgDir, 'plugins', 'agy-powertools');
  mkdirSync(powertoolsDir, { recursive: true });
  writeFileSync(join(powertoolsDir, 'plugin.json'), JSON.stringify({ name: 'agy-powertools', version: '2.18.0' }));
  writeFileSync(join(geminiCfgDir, 'config.json'), JSON.stringify({
    plugins: { 'agy-powertools': { enabled: true } },
    sidecars: { 'agy-powertools/inspector': { schemaVersion: 1 } }
  }, null, 2));

  try {
    const installed = installFileManager({ home });
    assert.equal(installed.id, 'agy-file-manager');
    assert.ok(existsSync(join(installed.destination, 'plugin.json')));
    assert.ok(existsSync(join(installed.destination, 'assets', 'logo.svg')));
    assert.ok(existsSync(join(installed.destination, 'sidecars', 'explorer', 'sidecar.json')));

    const cfgAfterInstall = JSON.parse(readFileSync(join(geminiCfgDir, 'config.json'), 'utf8'));
    assert.deepEqual(cfgAfterInstall.plugins['agy-powertools'], { enabled: true });
    assert.deepEqual(cfgAfterInstall.plugins['agy-file-manager'], { enabled: true });
    assert.deepEqual(cfgAfterInstall.sidecars['agy-powertools/inspector'], { schemaVersion: 1 });
    assert.ok(existsSync(join(powertoolsDir, 'plugin.json')));

    uninstallFileManager({ home });
    assert.ok(!existsSync(installed.destination));
    const cfgAfterUninstall = JSON.parse(readFileSync(join(geminiCfgDir, 'config.json'), 'utf8'));
    assert.equal(cfgAfterUninstall.plugins['agy-file-manager'], undefined);
    assert.deepEqual(cfgAfterUninstall.plugins['agy-powertools'], { enabled: true });
    assert.ok(existsSync(join(powertoolsDir, 'plugin.json')));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
