import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { resolveRootDirectory } from './fs-service.mjs';

function settingsFilePath(home = homedir()) {
  return join(resolve(home), '.gemini', 'antigravity', 'plugin_data', 'agy-file-manager', 'settings.json');
}

function writeAtomicJson(filePath, data) {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = join(dirname(filePath), `.settings-${randomUUID()}.tmp`);
  try {
    writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
    renameSync(tmp, filePath);
  } finally {
    try { unlinkSync(tmp); } catch {}
  }
}

export function readSettings({ home = homedir() } = {}) {
  const filePath = settingsFilePath(home);
  try {
    if (!existsSync(filePath)) return { favorites: [] };
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    const favorites = Array.isArray(raw?.favorites)
      ? raw.favorites.filter(f => f && typeof f.uri === 'string' && f.uri.trim())
      : [];
    return { favorites };
  } catch {
    return { favorites: [] };
  }
}

export function listFavorites(opts = {}) {
  return readSettings(opts).favorites;
}

export function toggleFavorite(rootInput, { label = '', home = homedir() } = {}) {
  const resolved = resolveRootDirectory(rootInput);
  const current = readSettings({ home });
  const existsIdx = current.favorites.findIndex(f => f.uri === resolved.rootUri || f.path === resolved.rootPath);
  let favored = false;
  if (existsIdx >= 0) {
    current.favorites.splice(existsIdx, 1);
  } else {
    current.favorites.unshift({
      uri: resolved.rootUri,
      path: resolved.rootPath,
      label: String(label || '').trim() || basename(resolved.rootPath) || resolved.rootPath
    });
    favored = true;
  }
  writeAtomicJson(settingsFilePath(home), current);
  return { favored, favorites: current.favorites };
}
