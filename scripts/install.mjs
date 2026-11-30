import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const PLUGIN_ID = 'agy-file-manager';
const COPY_ITEMS = [
  'plugin.json',
  'package.json',
  'README.md',
  'install.sh',
  'uninstall.sh',
  'assets',
  'lib',
  'sidecars',
  'scripts'
];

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

export function installFileManager({
  source = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  home = homedir()
} = {}) {
  const root = join(resolve(home), '.gemini');
  const configPath = join(root, 'config', 'config.json');
  const dest = join(root, 'config', 'plugins', PLUGIN_ID);
  const staging = join(root, 'antigravity', 'plugin_data', PLUGIN_ID, `staging-${randomUUID()}`);

  const manifest = JSON.parse(readFileSync(join(source, 'plugin.json'), 'utf8'));
  if (manifest.name !== PLUGIN_ID) {
    throw new Error(`无效插件清单: ${manifest.name}`);
  }

  mkdirSync(staging, { recursive: true });
  try {
    for (const item of COPY_ITEMS) {
      const from = join(source, item);
      if (existsSync(from)) cpSync(from, join(staging, item), { recursive: true });
    }
    mkdirSync(dirname(dest), { recursive: true });
    if (existsSync(dest)) rmSync(dest, { recursive: true, force: true });
    renameSync(staging, dest);
  } catch (err) {
    rmSync(staging, { recursive: true, force: true });
    throw err;
  }

  const config = existsSync(configPath) ? JSON.parse(readFileSync(configPath, 'utf8')) : {};
  config.plugins ||= {};
  const prev = config.plugins[PLUGIN_ID];
  config.plugins[PLUGIN_ID] = { ...(prev && typeof prev === 'object' ? prev : {}), enabled: true };
  atomicJson(configPath, config);

  return { id: PLUGIN_ID, version: manifest.version, destination: dest, configPath };
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  return resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
})();

if (isMain) {
  const args = process.argv.slice(2);
  const homeIdx = args.indexOf('--home');
  const res = installFileManager({ home: homeIdx >= 0 ? args[homeIdx + 1] : undefined });
  console.log(`已安装 ${res.id} v${res.version} -> ${res.destination}`);
  console.log('未改动 agy-powertools 或其他插件；重启 Antigravity 后即可在右侧辅助栏使用。');
}
