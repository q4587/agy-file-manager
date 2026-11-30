import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { resolveRootDirectory } from './fs-service.mjs';

export const DEFAULT_SETTINGS = Object.freeze({
  showHiddenByDefault: false,
  followProjectSwitch: true,
  autoRefreshOnFsChange: true,
  macAutoRelaunch: false,
  syntaxHighlight: true,
  previewChunkKB: 128,
  visibleLinesStep: 400,
  defaultRecentSub: 'auto',
  defaultSearchMode: 'name'
});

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

function sanitizeOptions(raw = {}) {
  const chunk = Number(raw.previewChunkKB);
  const step = Number(raw.visibleLinesStep);
  const recentSub = raw.defaultRecentSub === 'git' || raw.defaultRecentSub === 'mtime' ? raw.defaultRecentSub : 'auto';
  const searchMode = raw.defaultSearchMode === 'content' ? 'content' : 'name';
  return {
    showHiddenByDefault: typeof raw.showHiddenByDefault === 'boolean' ? raw.showHiddenByDefault : DEFAULT_SETTINGS.showHiddenByDefault,
    followProjectSwitch: typeof raw.followProjectSwitch === 'boolean' ? raw.followProjectSwitch : DEFAULT_SETTINGS.followProjectSwitch,
    autoRefreshOnFsChange: typeof raw.autoRefreshOnFsChange === 'boolean' ? raw.autoRefreshOnFsChange : DEFAULT_SETTINGS.autoRefreshOnFsChange,
    macAutoRelaunch: typeof raw.macAutoRelaunch === 'boolean' ? raw.macAutoRelaunch : DEFAULT_SETTINGS.macAutoRelaunch,
    syntaxHighlight: typeof raw.syntaxHighlight === 'boolean' ? raw.syntaxHighlight : DEFAULT_SETTINGS.syntaxHighlight,
    previewChunkKB: [64, 128, 256].includes(chunk) ? chunk : DEFAULT_SETTINGS.previewChunkKB,
    visibleLinesStep: [200, 400, 800].includes(step) ? step : DEFAULT_SETTINGS.visibleLinesStep,
    defaultRecentSub: recentSub,
    defaultSearchMode: searchMode
  };
}

export function readSettings({ home = homedir() } = {}) {
  const filePath = settingsFilePath(home);
  try {
    if (!existsSync(filePath)) return { favorites: [], options: { ...DEFAULT_SETTINGS } };
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    const favorites = Array.isArray(raw?.favorites)
      ? raw.favorites.filter(f => f && typeof f.uri === 'string' && f.uri.trim())
      : [];
    const options = sanitizeOptions(raw?.options || {});
    return { favorites, options };
  } catch {
    return { favorites: [], options: { ...DEFAULT_SETTINGS } };
  }
}

export function getSettings(opts = {}) {
  return readSettings(opts);
}

export function updateSettings(patch = {}, { home = homedir() } = {}) {
  const current = readSettings({ home });
  const nextOptions = sanitizeOptions({ ...current.options, ...(patch && typeof patch === 'object' ? patch : {}) });
  const next = { favorites: current.favorites, options: nextOptions };
  writeAtomicJson(settingsFilePath(home), next);
  return next;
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
