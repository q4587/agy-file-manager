import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const PLUGIN_ID = 'agy-file-manager';

function atomicJson(filePath, value) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = join(dirname(filePath), `.${PLUGIN_ID}-${randomUUID()}.tmp`);
  try {
    writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
    renameSync(tmp, filePath);
  } finally {
    try { unlinkSync(tmp); } catch {}
  }
}

export function uninstallFileManager({ home = homedir() } = {}) {
  const root = join(resolve(home), '.gemini');
  const configPath = join(root, 'config', 'config.json');
  const dest = join(root, 'config', 'plugins', PLUGIN_ID);
  const dataDir = join(root, 'antigravity', 'plugin_data', PLUGIN_ID);

  if (existsSync(dest)) rmSync(dest, { recursive: true, force: true });
  if (existsSync(dataDir)) rmSync(dataDir, { recursive: true, force: true });

  if (existsSync(configPath)) {
    const config = JSON.parse(readFileSync(configPath, 'utf8'));
    if (config.plugins) delete config.plugins[PLUGIN_ID];
    if (config.sidecars) {
      for (const k of Object.keys(config.sidecars)) {
        if (k === PLUGIN_ID || k.startsWith(`${PLUGIN_ID}/`)) delete config.sidecars[k];
      }
    }
    atomicJson(configPath, config);
  }

  return { removed: true, id: PLUGIN_ID };
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
})();

if (isMain) {
  const args = process.argv.slice(2);
  const homeIdx = args.indexOf('--home');
  uninstallFileManager({ home: homeIdx >= 0 ? args[homeIdx + 1] : undefined });
  console.log(`已卸载 ${PLUGIN_ID}，未影响 agy-powertools 或其他插件。`);
}
