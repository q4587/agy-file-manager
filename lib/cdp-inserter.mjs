import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HUB_TITLE_RE = /(?:(?:^| - |\(\d+\) )Antigravity(?:\s*(?:\([^)]+\)|\[[^\]]+\]))?|(?:\s|^)(?:\((?:SSH|WSL):\s*[^)]+\)|\[(?:SSH|WSL):\s*[^\]]+\]))$/;
const HUB_PATH_RE = /^\/(?:c\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}|powertools|customizations|automations)(?:\/|$)/;

export function defaultCdpPortFile({ platform = process.platform, env = process.env, home = homedir() } = {}) {
  const override = env.ANTIGRAVITY_CDP_PORT_FILE || env.AGY_BROWSER_ACTIVE_PORT_FILE;
  if (typeof override === 'string' && override.trim()) return override.trim();
  const userDataDir = env.ANTIGRAVITY_USER_DATA_DIR?.trim()
    || (platform === 'darwin'
      ? join(home, 'Library', 'Application Support', 'Antigravity')
      : platform === 'win32'
        ? join(env.APPDATA || join(home, 'AppData', 'Roaming'), 'Antigravity')
        : join(env.XDG_CONFIG_HOME || join(home, '.config'), 'Antigravity'));
  return join(userDataDir, 'DevToolsActivePort');
}

export function manualLaunchCommand({ platform = process.platform } = {}) {
  if (platform === 'darwin') {
    return 'open -a "Antigravity" --args --remote-debugging-port=0';
  }
  if (platform === 'win32') {
    return 'Antigravity.exe --remote-debugging-port=0';
  }
  return 'antigravity --remote-debugging-port=0';
}

export function isPowertoolsEnabled({ home = homedir() } = {}) {
  const configPath = join(resolve(home), '.gemini', 'config', 'config.json');
  try {
    if (!existsSync(configPath)) return false;
    const cfg = JSON.parse(readFileSync(configPath, 'utf8'));
    return cfg?.plugins?.['agy-powertools']?.enabled === true;
  } catch {
    return false;
  }
}

export async function probeCdpStatus({
  portFile = defaultCdpPortFile(),
  fetchImpl = globalThis.fetch,
  home = homedir(),
  platform = process.platform
} = {}) {
  const powertoolsEnabled = isPowertoolsEnabled({ home });
  const manualCommand = manualLaunchCommand({ platform });
  if (!existsSync(portFile)) {
    return { cdpReady: false, port: 0, reason: 'port-file-missing', powertoolsEnabled, manualCommand };
  }
  const port = Number(readFileSync(portFile, 'utf8').split('\n')[0].trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { cdpReady: false, port: 0, reason: 'port-invalid', powertoolsEnabled, manualCommand };
  }
  try {
    const res = await fetchImpl(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1200) });
    if (!res.ok) {
      return { cdpReady: false, port, reason: `http-${res.status}`, powertoolsEnabled, manualCommand };
    }
    const targets = await res.json();
    const page = selectTargetPage(targets);
    return {
      cdpReady: Boolean(page?.webSocketDebuggerUrl),
      port,
      reason: page?.webSocketDebuggerUrl ? 'ok' : 'no-hub-page',
      powertoolsEnabled,
      manualCommand
    };
  } catch {
    return { cdpReady: false, port, reason: 'unreachable', powertoolsEnabled, manualCommand };
  }
}

let lastRelaunchAt = 0;

export function scheduleRelaunchWithDebugPort({
  platform = process.platform,
  appPath = '/Applications/Antigravity.app',
  spawnImpl = spawn,
  now = Date.now(),
  cooldownMs = 8000
} = {}) {
  if (now - lastRelaunchAt < cooldownMs) {
    return { scheduled: false, reason: 'cooldown', manualCommand: manualLaunchCommand({ platform }) };
  }
  if (platform !== 'darwin' && !existsSync(appPath)) {
    return { scheduled: false, reason: 'unsupported-platform-path', manualCommand: manualLaunchCommand({ platform }) };
  }
  lastRelaunchAt = now;
  const helperPath = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'relaunch-helper.mjs');
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1' };
  delete env.NODE_OPTIONS;
  const child = spawnImpl(process.execPath, [helperPath, appPath], {
    detached: true,
    stdio: 'ignore',
    env
  });
  child.unref?.();
  return { scheduled: true, reason: 'scheduled', manualCommand: manualLaunchCommand({ platform }) };
}

function isLoopbackHttpsPage(target) {
  try {
    const url = new URL(target?.url || '');
    return target?.type === 'page' && url.protocol === 'https:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

export function isHubTarget(target) {
  if (!isLoopbackHttpsPage(target)) return false;
  try {
    return HUB_TITLE_RE.test(target.title || '') || HUB_PATH_RE.test(new URL(target.url).pathname);
  } catch {
    return false;
  }
}

export function selectTargetPage(targets, conversationId = '') {
  const list = Array.isArray(targets) ? targets : [];
  const hubs = list.filter(isHubTarget);
  if (!hubs.length) return null;
  if (conversationId) {
    const exact = hubs.find(t => {
      try {
        const p = new URL(t.url).pathname;
        return p === `/c/${conversationId}` || p.startsWith(`/c/${conversationId}/`);
      } catch {
        return false;
      }
    });
    if (exact) return exact;
  }
  return hubs[0];
}

export function connectCdp(wsUrl, { WebSocketImpl = globalThis.WebSocket, timeoutMs = 4000 } = {}) {
  if (typeof WebSocketImpl !== 'function') {
    return Promise.reject(new Error('当前 Node 运行时不支持 WebSocket'));
  }
  return new Promise((resolve, reject) => {
    const socket = new WebSocketImpl(wsUrl);
    const pending = new Map();
    const listeners = new Set();
    let seq = 0;
    const timer = setTimeout(() => {
      try { socket.close(); } catch {}
      reject(new Error('连接 Antigravity 调试端口超时'));
    }, timeoutMs);

    const failAll = msg => {
      for (const item of pending.values()) {
        clearTimeout(item.timer);
        item.reject(new Error(msg));
      }
      pending.clear();
    };

    socket.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('无法连接 Antigravity 调试端口'));
    });
    socket.addEventListener('close', () => failAll('调试连接已关闭'));
    socket.addEventListener('message', event => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      const entry = pending.get(msg.id);
      if (entry) {
        clearTimeout(entry.timer);
        pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(msg.error.message));
        else entry.resolve(msg.result);
      } else {
        for (const fn of listeners) {
          try { fn(msg); } catch {}
        }
      }
    });
    socket.addEventListener('open', () => {
      clearTimeout(timer);
      resolve({
        onEvent(fn) {
          if (typeof fn === 'function') listeners.add(fn);
          return () => listeners.delete(fn);
        },
        close() {
          try { socket.close(); } catch {}
        },
        send(method, params = {}) {
          if (socket.readyState !== 1) return Promise.reject(new Error('调试连接已关闭'));
          return new Promise((res, rej) => {
            const id = ++seq;
            const cmdTimer = setTimeout(() => {
              pending.delete(id);
              rej(new Error(`${method} 执行超时`));
            }, 8000);
            pending.set(id, { resolve: res, reject: rej, timer: cmdTimer });
            socket.send(JSON.stringify({ id, method, params }));
          });
        }
      });
    });
  });
}

function buildBrowserInsertExpression(payload) {
  return `(async function(payload) {
    function findComposer() {
      const boxEl =
        document.querySelector('[data-testid="conversation-view"] [data-testid="agent-input-box"]') ||
        document.querySelector('[data-testid="agent-input-box"]') ||
        document.querySelector('[aria-label="Message input"]');
      if (!boxEl) return null;
      const fiberKey = Object.keys(boxEl).find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
      if (!fiberKey) return null;
      for (let node = boxEl[fiberKey]; node; node = node.return) {
        const props = node.memoizedProps;
        const val = props?.value;
        if (!val || typeof val !== 'object') continue;
        const box = val.inputBoxRef?.current;
        const editor = box?.lexicalRef?.current || (typeof val.getLexicalEditor === 'function' ? val.getLexicalEditor() : null);
        if (box || editor) return { box, editor, boxEl };
      }
      return null;
    }

    function resolveMentionHelpers() {
      const entries = Object.entries(Object.getOwnPropertyDescriptors(globalThis))
        .filter(([, d]) => 'value' in d && typeof d.value === 'function')
        .map(([, d]) => d.value);
      let fileMention = null;
      let createScopeNode = null;
      let insertNodes = null;
      for (const fn of entries) {
        let src = '';
        try { src = Function.prototype.toString.call(fn); } catch { continue; }
        if (!fileMention && src.includes('ContextScopeItemSchema') && src.includes('absoluteUri:') && !src.includes('switch(') && src.length < 220) {
          fileMention = fn;
        }
        if (!createScopeNode && src.includes('ContextScopeItemSchema') && /scopeItem:\\{case:[A-Za-z_$]/.test(src) && src.includes('absoluteUri:') && !src.includes('switch(') && src.length < 200) {
          createScopeNode = fn;
        }
        if (!insertNodes && src.includes('.isCollapsed()') && src.includes('.insertNodes(') && src.includes('discrete:!0') && src.length < 300) {
          insertNodes = fn;
        }
      }
      return { fileMention, createScopeNode, insertNodes };
    }

    function insertPlainText(editor, boxEl, text) {
      const editable = boxEl?.querySelector?.('[contenteditable="true"]') || editor?.getRootElement?.();
      if (editable) editable.focus();
      if (typeof document.execCommand === 'function') {
        const ok = document.execCommand('insertText', false, text);
        if (ok) return true;
      }
      return false;
    }

    const target = findComposer();
    if (!target) {
      return { ok: false, code: 'NO_COMPOSER', error: '当前窗口未找到可用的会话输入框' };
    }
    const { box, editor, boxEl } = target;

    if (payload.mode === 'media' && payload.base64 && typeof box?.attachFiles === 'function' && typeof File === 'function') {
      const raw = atob(payload.base64);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const file = new File([bytes], payload.name || 'attachment', { type: payload.mimeType || 'application/octet-stream' });
      await box.attachFiles([file]);
      editor?.focus?.();
      box.getInputCardElement?.()?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
      return { ok: true, mode: 'media', name: payload.name || file.name };
    }

    if (payload.mode === 'snippet' && payload.text) {
      const text = (payload.text.endsWith('\\n') ? payload.text : payload.text + '\\n');
      if (insertPlainText(editor, boxEl, text)) {
        box?.getInputCardElement?.()?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        return { ok: true, mode: 'snippet', name: payload.name || '' };
      }
      return { ok: false, code: 'INSERT_FAILED', error: '无法向当前输入框写入代码片段' };
    }

    const uri = String(payload.uri || '').trim();
    const isDir = Boolean(payload.isDirectory || payload.kind === 'directory');
    if (editor && uri) {
      const { fileMention, createScopeNode, insertNodes } = resolveMentionHelpers();
      let insertedMention = false;
      if (isDir && insertNodes && createScopeNode) {
        insertNodes(editor, createScopeNode('directory', uri));
        insertedMention = true;
      } else if (!isDir && fileMention) {
        fileMention(editor, uri);
        insertedMention = true;
      } else if (insertNodes && createScopeNode) {
        insertNodes(editor, createScopeNode(isDir ? 'directory' : 'file', uri));
        insertedMention = true;
      }
      if (insertedMention) {
        if (payload.startLine) {
          const lineSuffix = payload.endLine && payload.endLine !== payload.startLine
            ? '#L' + payload.startLine + '-L' + payload.endLine + ' '
            : '#L' + payload.startLine + ' ';
          insertPlainText(editor, boxEl, lineSuffix);
        }
        editor.focus?.();
        box?.getInputCardElement?.()?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        return { ok: true, mode: 'mention', kind: isDir ? 'directory' : 'file', name: payload.name || '' };
      }
    }

    const fallbackText = payload.relPath
      ? (payload.startLine
          ? '@' + payload.relPath + '#L' + payload.startLine + (payload.endLine && payload.endLine !== payload.startLine ? '-L' + payload.endLine : '') + ' '
          : '@' + payload.relPath + ' ')
      : '';
    if (fallbackText && insertPlainText(editor, boxEl, fallbackText)) {
      return { ok: true, mode: 'text-fallback', name: payload.name || '' };
    }
    return { ok: false, code: 'INSERT_UNSUPPORTED', error: '当前输入框暂不支持直接插入该文件' };
  })(${JSON.stringify(payload)})`;
}

export async function insertIntoComposer(
  payload,
  {
    conversationId = '',
    portFile = defaultCdpPortFile(),
    fetchImpl = globalThis.fetch,
    connect = connectCdp
  } = {}
) {
  if (!existsSync(portFile)) {
    const err = new Error('未检测到 Antigravity 调试端口（DevToolsActivePort）');
    err.code = 'CDP_UNAVAILABLE';
    throw err;
  }
  const port = Number(readFileSync(portFile, 'utf8').split('\n')[0].trim());
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    const err = new Error('调试端口文件无效');
    err.code = 'CDP_UNAVAILABLE';
    throw err;
  }
  let targets;
  try {
    const listRes = await fetchImpl(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(4000) });
    if (!listRes.ok) {
      const err = new Error(`调试接口查询失败 (HTTP ${listRes.status})`);
      err.code = 'CDP_UNAVAILABLE';
      throw err;
    }
    targets = await listRes.json();
  } catch (err) {
    if (!err.code) err.code = 'CDP_UNAVAILABLE';
    throw err;
  }
  const page = selectTargetPage(targets, conversationId);
  if (!page?.webSocketDebuggerUrl) {
    const err = new Error('未找到活动的 Antigravity 会话窗口');
    err.code = 'CDP_UNAVAILABLE';
    throw err;
  }
  const cdp = await connect(page.webSocketDebuggerUrl);
  try {
    const res = await cdp.send('Runtime.evaluate', {
      expression: buildBrowserInsertExpression(payload),
      awaitPromise: true,
      returnByValue: true
    });
    if (res?.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || '插入脚本执行失败');
    }
    const out = res?.result?.value;
    if (!out?.ok) {
      const err = new Error(out?.error || '插入会话框失败');
      if (out?.code) err.code = out.code;
      throw err;
    }
    return out;
  } finally {
    cdp.close();
  }
}
