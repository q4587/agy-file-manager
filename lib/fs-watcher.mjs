import { watch } from 'node:fs';
import { resolveRootDirectory } from './fs-service.mjs';

function shouldIgnoreFileName(name) {
  if (!name) return false;
  const s = String(name).replace(/\\/g, '/');
  return s === '.DS_Store' || s.endsWith('/.DS_Store') || s === '.git/index.lock' || s.endsWith('.tmp');
}

export function createWorkspaceWatcher({ debounceMs = 380, onChange } = {}) {
  let currentRoot = '';
  let watcher = null;
  let timer = null;
  let rev = 0;

  const stopWatcher = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (watcher) {
      try { watcher.close(); } catch {}
      watcher = null;
    }
  };

  const watchRoot = rootInput => {
    if (!rootInput) {
      currentRoot = '';
      stopWatcher();
      return '';
    }
    let resolved;
    try {
      resolved = resolveRootDirectory(rootInput);
    } catch {
      return currentRoot;
    }
    if (resolved.rootPath === currentRoot && watcher) return currentRoot;
    stopWatcher();
    currentRoot = resolved.rootPath;
    try {
      watcher = watch(
        currentRoot,
        { recursive: process.platform === 'darwin' || process.platform === 'win32' },
        (_eventType, filename) => {
          if (shouldIgnoreFileName(filename)) return;
          if (timer) clearTimeout(timer);
          timer = setTimeout(() => {
            timer = null;
            rev++;
            try { onChange?.({ rootPath: currentRoot, rev }); } catch {}
          }, debounceMs);
          timer.unref?.();
        }
      );
      watcher.on?.('error', () => { stopWatcher(); });
    } catch {
      stopWatcher();
    }
    return currentRoot;
  };

  return {
    watchRoot,
    getRoot: () => currentRoot,
    getRev: () => rev,
    close: () => {
      currentRoot = '';
      stopWatcher();
    }
  };
}
