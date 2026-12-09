import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  connectCdp,
  defaultCdpPortFile,
  isHubTarget,
  isPowertoolsEnabled,
  isRemoteSshEnvironment,
  recordAutoRelaunchAttempt,
  recordDebugPortReady,
  resetAutoRelaunchCircuit,
  scheduleRelaunchWithDebugPort,
  shouldAutoRelaunchMac
} from './cdp-inserter.mjs';
import { createMacDirectLauncher, inspectMacDirectLauncher, removeMacDirectLauncher, revealMacDirectLauncher } from './mac-launcher.mjs';
import { listDir, listRecentChanges, prepareAttach, readPreview, searchFiles } from './fs-service.mjs';
import {
  copyEntryToDir,
  copyFileToSystemClipboard,
  createEntry,
  duplicateEntry,
  prepareDiffAttach,
  readFormattedJsonPage,
  readGitDiff,
  renameEntry,
  searchContent,
  trashEntry
} from './fs-ops.mjs';
import {
  deleteTag,
  getSettings,
  listFavorites,
  setProjectTags,
  toggleFavorite,
  updateSettings,
  upsertTag
} from './settings-store.mjs';
import { createWorkspaceWatcher } from './fs-watcher.mjs';
import { listSupportedApps, openInExternalApp } from './app-opener.mjs';
import { getIconThemeBundle } from './icon-theme.mjs';
import { SHARED_UI_CSS, SHARED_UI_HELPERS_SOURCE } from './ui-assets.mjs';

const LIB_DIR = dirname(fileURLToPath(import.meta.url));
const RENDERER_SCRIPT_PATH = join(LIB_DIR, 'renderer-ui.js');
const PKG_PATH = join(LIB_DIR, '..', 'package.json');

export function buildRendererSource({ version = '' } = {}) {
  const pkgVersion = version || (() => {
    try { return JSON.parse(readFileSync(PKG_PATH, 'utf8')).version || '0.1.0'; } catch { return '0.1.0'; }
  })();
  const script = readFileSync(RENDERER_SCRIPT_PATH, 'utf8');
  return `if (window === window.top && globalThis.__agyFileManager?.version !== ${JSON.stringify(pkgVersion)} && !globalThis.__agyFileManagerBootPending) {
  globalThis.__agyFileManagerVersion = ${JSON.stringify(pkgVersion)};
  globalThis.__agyFileManagerCss = ${JSON.stringify(SHARED_UI_CSS)};
  globalThis.__agyFileManagerBootPending = true;
  try {
    globalThis.__agyFileManager?.dispose?.();
    ${SHARED_UI_HELPERS_SOURCE}
    ${script}
  } catch (err) {
    console.error('[agy-file-manager]', err);
  } finally {
    delete globalThis.__agyFileManagerBootPending;
  }
}`;
}

export async function handleRendererRpc(request, state = { activeRoot: '', watcher: null }) {
  const method = request?.method;
  const params = request?.params && typeof request.params === 'object' ? request.params : {};
  if (method === 'fs.tree') {
    if (params.root) state.watcher?.watchRoot?.(params.root);
    return listDir(params.root || '', params.path || '', { showHidden: Boolean(params.hidden) });
  }
  if (method === 'fs.recent') {
    if (params.root) state.watcher?.watchRoot?.(params.root);
    return listRecentChanges(params.root || '', { showHidden: Boolean(params.hidden) });
  }
  if (method === 'fs.search') {
    return searchFiles(params.root || '', params.q || '', { showHidden: Boolean(params.hidden) });
  }
  if (method === 'fs.searchContent') {
    return searchContent(params.root || '', params.q || '', { showHidden: Boolean(params.hidden) });
  }
  if (method === 'fs.preview') {
    return readPreview(params.root || '', params.path || '', {
      offset: params.offset || 0,
      maxTextBytes: params.maxTextBytes || 128 * 1024
    });
  }
  if (method === 'fs.previewJson') {
    return readFormattedJsonPage(params.root || '', params.path || '', {
      lineOffset: params.lineOffset || 0,
      lineLimit: params.lineLimit || 400
    });
  }
  if (method === 'fs.diff') {
    return readGitDiff(params.root || '', params.path || '');
  }
  if (method === 'fs.prepareAttach') {
    return prepareAttach(params.root || '', params.path || '', {
      startLine: params.startLine,
      endLine: params.endLine,
      insertMode: params.insertMode || 'auto'
    });
  }
  if (method === 'fs.prepareDiffAttach') {
    return prepareDiffAttach(params.root || '', params.path || '');
  }
  if (method === 'fs.create') {
    return createEntry(params.root || '', params.parentPath || '', params.name || '', {
      isDirectory: Boolean(params.isDirectory)
    });
  }
  if (method === 'fs.rename') {
    return renameEntry(params.root || '', params.path || '', params.newName || '');
  }
  if (method === 'fs.duplicate') {
    return duplicateEntry(params.root || '', params.path || '');
  }
  if (method === 'fs.copyToDir') {
    return copyEntryToDir(params.root || '', params.srcPath || '', params.destDir || '');
  }
  if (method === 'fs.trash') {
    return trashEntry(params.root || '', params.path || '');
  }
  if (method === 'fs.copyClipboard') {
    const target = Array.isArray(params.paths) && params.paths.length ? params.paths : (params.path || '');
    return copyFileToSystemClipboard(params.root || '', target);
  }
  if (method === 'settings.favorites') {
    return { favorites: listFavorites() };
  }
  if (method === 'settings.toggleFavorite') {
    return toggleFavorite(params.root || '', { label: params.label });
  }
  if (method === 'settings.get') {
    return getSettings();
  }
  if (method === 'settings.set') {
    return updateSettings(params.options || {});
  }
  if (method === 'tags.list') {
    const s = getSettings();
    return { tags: s.tags, projectTags: s.projectTags };
  }
  if (method === 'tags.upsert') {
    return upsertTag({ id: params.id, name: params.name, color: params.color });
  }
  if (method === 'tags.delete') {
    return deleteTag(params.id);
  }
  if (method === 'tags.setProject') {
    return setProjectTags(params.projectKey, params.tagIds);
  }
  if (method === 'launcher.status') {
    return { ...inspectMacDirectLauncher(), powertoolsEnabled: isPowertoolsEnabled() };
  }
  if (method === 'launcher.create') {
    return createMacDirectLauncher();
  }
  if (method === 'launcher.remove') {
    return removeMacDirectLauncher();
  }
  if (method === 'launcher.reveal') {
    return revealMacDirectLauncher();
  }
  if (method === 'launcher.relaunch') {
    resetAutoRelaunchCircuit();
    return await scheduleRelaunchWithDebugPort();
  }
  if (method === 'ui.iconTheme') {
    return getIconThemeBundle();
  }
  if (method === 'app.open') {
    return openInExternalApp(params.root || '', params.path || '', params.appId, { line: params.line });
  }
  if (method === 'app.list') {
    return { apps: listSupportedApps() };
  }
  if (method === 'panel.setRoot') {
    state.activeRoot = typeof params.root === 'string' ? params.root : '';
    if (state.activeRoot) state.watcher?.watchRoot?.(state.activeRoot);
    return { ok: true, activeRoot: state.activeRoot };
  }
  if (method === 'panel.watchRoot') {
    if (params.root) state.watcher?.watchRoot?.(params.root);
    return { ok: true, root: state.watcher?.getRoot?.() || '' };
  }
  if (method === 'panel.getState') {
    return { ok: true, activeRoot: state.activeRoot || '' };
  }
  throw new Error(`未知方法: ${String(method || '')}`);
}

export function startCdpUiHost({
  portFile = defaultCdpPortFile(),
  fetchImpl = globalThis.fetch,
  connect = connectCdp,
  pollIntervalMs = 4000,
  version = ''
} = {}) {
  const clients = new Map();
  const sharedState = { activeRoot: '', watcher: null };
  const watcher = createWorkspaceWatcher({
    debounceMs: 700,
    onChange: info => {
      if (!sharedState.activeRoot) return;
      const expr = `globalThis.__agyFileManagerOnFsChange?.(${JSON.stringify(info)})`;
      for (const client of clients.values()) {
        client.cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true }).catch(() => {});
      }
    }
  });
  sharedState.watcher = watcher;
  let stopped = false;
  let polling = false;
  let timer = null;
  let everConnectedPort = false;
  let missingPortPolls = 0;
  let autoRelaunchAttempted = false;

  const attachTarget = async target => {
    const cdp = await connect(target.webSocketDebuggerUrl);
    let origin = '';
    try { origin = new URL(target.url).origin; } catch {}
    const entry = {
      id: target.id,
      url: target.url,
      origin,
      endpoint: target.webSocketDebuggerUrl,
      cdp
    };
    clients.set(target.id, entry);

    const resolveRpc = async (reqId, ok, value) => {
      const expr = `globalThis.__agyFileManagerResolve?.(${JSON.stringify(reqId)}, ${Boolean(ok)}, ${JSON.stringify(value)})`;
      await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true }).catch(() => {});
    };

    cdp.onEvent?.(async event => {
      if (event.method !== 'Runtime.bindingCalled' || event.params?.name !== '__agyFileManagerHost') return;
      let req;
      try {
        req = JSON.parse(event.params.payload || '{}');
      } catch {
        return;
      }
      if (!req?.id) return;
      try {
        const result = await handleRendererRpc(req, sharedState);
        await resolveRpc(req.id, true, result);
      } catch (err) {
        await resolveRpc(req.id, false, { message: err?.message || '操作失败' });
      }
    });

    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Runtime.addBinding', { name: '__agyFileManagerHost' });
    const source = buildRendererSource({ version });
    const added = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source });
    entry.scriptId = added?.identifier || '';
    const evalRes = await cdp.send('Runtime.evaluate', { expression: source, returnByValue: true });
    if (evalRes?.exceptionDetails) {
      throw new Error(evalRes.exceptionDetails.exception?.description || evalRes.exceptionDetails.text || '注入脚本失败');
    }
  };

  const maybeAutoRelaunch = () => {
    if (everConnectedPort || autoRelaunchAttempted || process.platform !== 'darwin') return;
    if (isRemoteSshEnvironment()) return;
    missingPortPolls++;
    if (missingPortPolls < 2) return;
    if (isPowertoolsEnabled()) return;
    if (getSettings().options?.macAutoRelaunch !== true) return;
    const decision = shouldAutoRelaunchMac({ enabled: true });
    if (!decision.relaunch) {
      if (decision.reason === 'already-attempted-session' || decision.reason === 'circuit-open') {
        autoRelaunchAttempted = true;
      }
      return;
    }
    autoRelaunchAttempted = true;
    recordAutoRelaunchAttempt();
    void scheduleRelaunchWithDebugPort();
  };

  const poll = async () => {
    if (stopped || polling) return;
    polling = true;
    try {
      if (!existsSync(portFile)) {
        maybeAutoRelaunch();
        return;
      }
      const port = Number(readFileSync(portFile, 'utf8').split('\n')[0].trim());
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        maybeAutoRelaunch();
        return;
      }
      const res = await fetchImpl(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(3000) });
      if (!res.ok) {
        maybeAutoRelaunch();
        return;
      }
      if (!everConnectedPort) {
        everConnectedPort = true;
        recordDebugPortReady();
      }
      missingPortPolls = 0;
      const targets = await res.json();
      if (!Array.isArray(targets)) return;
      const hubs = targets.filter(isHubTarget);
      const hubIds = new Set(hubs.map(t => t.id));

      for (const [id, client] of clients) {
        if (!hubIds.has(id)) {
          client.cdp.close();
          clients.delete(id);
        }
      }

      for (const target of hubs) {
        let client = clients.get(target.id);
        let targetOrigin = '';
        try { targetOrigin = new URL(target.url).origin; } catch {}
        try {
          if (client && (client.endpoint !== target.webSocketDebuggerUrl || (targetOrigin && client.origin !== targetOrigin))) {
            client.cdp.close();
            clients.delete(target.id);
            client = null;
          }
          if (!client) {
            await attachTarget(target);
          } else {
            const check = await client.cdp.send('Runtime.evaluate', {
              expression: `Boolean(!globalThis.__agyFileManager && !globalThis.__agyFileManagerBootPending && document.readyState !== 'loading')`,
              returnByValue: true
            });
            if (check?.result?.value === true) {
              await client.cdp.send('Runtime.evaluate', { expression: buildRendererSource({ version }) });
            }
          }
        } catch {
          clients.get(target.id)?.cdp.close();
          clients.delete(target.id);
        }
      }
    } catch {
      // Ignore transient polling errors when Antigravity is restarting or port is closed.
    } finally {
      polling = false;
    }
  };

  const initialTimer = setTimeout(() => { if (!stopped) void poll(); }, 1200);
  initialTimer.unref?.();
  timer = setInterval(() => { void poll(); }, pollIntervalMs);
  timer.unref?.();

  return async () => {
    stopped = true;
    clearTimeout(initialTimer);
    if (timer) clearInterval(timer);
    try { watcher.close(); } catch {}
    for (const client of clients.values()) {
      try {
        if (client.scriptId) {
          await client.cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: client.scriptId }).catch(() => {});
        }
        await client.cdp.send('Runtime.evaluate', { expression: 'globalThis.__agyFileManager?.dispose?.()' }).catch(() => {});
        client.cdp.close();
      } catch {}
    }
    clients.clear();
  };
}
