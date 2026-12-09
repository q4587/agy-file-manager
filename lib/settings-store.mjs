import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { resolveRootDirectory } from './fs-service.mjs';

export const TAG_COLORS = Object.freeze(['blue', 'emerald', 'amber', 'rose', 'violet', 'cyan', 'orange', 'slate']);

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

function sanitizeTags(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 24) : '';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    const color = TAG_COLORS.includes(item.color) ? item.color : 'blue';
    out.push({ id, name, color });
  }
  return out;
}

function sanitizeProjectTags(raw, validIds) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [k, list] of Object.entries(raw)) {
    const projectKey = typeof k === 'string' ? k.trim() : '';
    if (!projectKey || !Array.isArray(list)) continue;
    const filtered = [];
    const seen = new Set();
    for (const id of list) {
      if (typeof id !== 'string') continue;
      const tid = id.trim();
      if (!tid || !validIds.has(tid) || seen.has(tid)) continue;
      seen.add(tid);
      filtered.push(tid);
    }
    if (filtered.length) out[projectKey] = filtered;
  }
  return out;
}

export function readSettings({ home = homedir() } = {}) {
  const filePath = settingsFilePath(home);
  try {
    if (!existsSync(filePath)) return { favorites: [], options: { ...DEFAULT_SETTINGS }, tags: [], projectTags: {} };
    const raw = JSON.parse(readFileSync(filePath, 'utf8'));
    const favorites = Array.isArray(raw?.favorites)
      ? raw.favorites.filter(f => f && typeof f.uri === 'string' && f.uri.trim())
      : [];
    const options = sanitizeOptions(raw?.options || {});
    const tags = sanitizeTags(raw?.tags);
    const validIds = new Set(tags.map(t => t.id));
    const projectTags = sanitizeProjectTags(raw?.projectTags, validIds);
    return { favorites, options, tags, projectTags };
  } catch {
    return { favorites: [], options: { ...DEFAULT_SETTINGS }, tags: [], projectTags: {} };
  }
}

export function getSettings(opts = {}) {
  return readSettings(opts);
}

export function updateSettings(patch = {}, { home = homedir() } = {}) {
  const current = readSettings({ home });
  const nextOptions = sanitizeOptions({ ...current.options, ...(patch && typeof patch === 'object' ? patch : {}) });
  const next = {
    favorites: current.favorites,
    options: nextOptions,
    tags: current.tags,
    projectTags: current.projectTags
  };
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

export function upsertTag({ id = '', name = '', color = 'blue' } = {}, { home = homedir() } = {}) {
  const cleanName = typeof name === 'string' ? name.trim().slice(0, 24) : '';
  if (!cleanName) throw new Error('标签名称不能为空');
  const cleanColor = TAG_COLORS.includes(color) ? color : 'blue';
  const current = readSettings({ home });
  const tags = current.tags.map(t => ({ ...t }));
  const cleanId = typeof id === 'string' ? id.trim() : '';
  let target = cleanId ? tags.find(t => t.id === cleanId) : null;
  if (!target) {
    const lower = cleanName.toLowerCase();
    target = tags.find(t => t.name.toLowerCase() === lower) || null;
  }
  if (target) {
    target.name = cleanName;
    target.color = cleanColor;
  } else {
    target = { id: `tag-${randomUUID().slice(0, 8)}`, name: cleanName, color: cleanColor };
    tags.push(target);
  }
  const next = { ...current, tags };
  writeAtomicJson(settingsFilePath(home), next);
  return { tag: target, tags: next.tags, projectTags: next.projectTags };
}

export function deleteTag(tagId, { home = homedir() } = {}) {
  const cleanId = typeof tagId === 'string' ? tagId.trim() : '';
  if (!cleanId) throw new Error('无效标签 ID');
  const current = readSettings({ home });
  const tags = current.tags.filter(t => t.id !== cleanId);
  const validIds = new Set(tags.map(t => t.id));
  const projectTags = sanitizeProjectTags(current.projectTags, validIds);
  const next = { ...current, tags, projectTags };
  writeAtomicJson(settingsFilePath(home), next);
  return { tags: next.tags, projectTags: next.projectTags };
}

export function setProjectTags(projectKey, tagIds = [], { home = homedir() } = {}) {
  const cleanKey = typeof projectKey === 'string' ? projectKey.trim() : '';
  if (!cleanKey) throw new Error('无效项目标识');
  const current = readSettings({ home });
  const validIds = new Set(current.tags.map(t => t.id));
  const filtered = [];
  const seen = new Set();
  for (const rawId of Array.isArray(tagIds) ? tagIds : []) {
    if (typeof rawId !== 'string') continue;
    const tid = rawId.trim();
    if (!tid || !validIds.has(tid) || seen.has(tid)) continue;
    seen.add(tid);
    filtered.push(tid);
  }
  const projectTags = { ...current.projectTags };
  if (filtered.length) projectTags[cleanKey] = filtered;
  else delete projectTags[cleanKey];
  const next = { ...current, projectTags };
  writeAtomicJson(settingsFilePath(home), next);
  return { projectKey: cleanKey, tagIds: filtered, tags: next.tags, projectTags: next.projectTags };
}
