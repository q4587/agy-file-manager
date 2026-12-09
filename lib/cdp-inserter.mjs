import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const AUTO_RELAUNCH_COOLDOWN_MS = 60 * 1000;
export const AUTO_RELAUNCH_MAX_CONSECUTIVE = 2;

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

export function cleanGuiEnv(env = process.env) {
  const copy = { ...(env || {}) };
  for (const key of Object.keys(copy)) {
    const upper = key.toUpperCase();
    if (
      upper === 'ELECTRON_RUN_AS_NODE' ||
      upper === 'NODE_OPTIONS' ||
      upper === 'NODE_USE_ENV_PROXY' ||
      upper.startsWith('ANTIGRAVITY_SIDECAR_') ||
      upper === 'ANTIGRAVITY_LS_ADDRESS' ||
      upper === 'ANTIGRAVITY_CSRF_TOKEN' ||
      upper === 'ANTIGRAVITY_AGENTAPI_EXE' ||
      upper.startsWith('AGY_RELAUNCH_')
    ) {
      delete copy[key];
    }
  }
  return copy;
}

export function isRemoteSshEnvironment({ env = process.env, platform = process.platform } = {}) {
  if (platform === 'win32') return false;
  if (env?.DISPLAY || env?.WAYLAND_DISPLAY) return false;
  return Boolean(
    env?.ANTIGRAVITY_VSCODE_HOST === '1' ||
    env?.SSH_CONNECTION ||
    env?.SSH_CLIENT ||
    env?.SSH_TTY
  );
}

export function relaunchStatePath({ home = homedir(), dataDir } = {}) {
  if (dataDir) return join(resolve(dataDir), 'relaunch-state.json');
  return join(resolve(home), '.gemini', 'antigravity', 'plugin_data', 'agy-file-manager', 'relaunch-state.json');
}

function readJsonSafe(filePath, fallback = {}) {
  try {
    if (!existsSync(filePath)) return fallback;
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeAtomicJson(filePath, value) {
  try {
    mkdirSync(dirname(filePath), { recursive: true });
    const tmp = join(dirname(filePath), `.relaunch-${randomUUID()}.tmp`);
    try {
      writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
      renameSync(tmp, filePath);
    } finally {
      try { unlinkSync(tmp); } catch {}
    }
  } catch {}
}

export function shouldAutoRelaunchMac({
  home = homedir(),
  dataDir,
  platform = process.platform,
  env = process.env,
  enabled = true,
  now = Date.now()
} = {}) {
  if (platform !== 'darwin') return { relaunch: false, reason: 'not-darwin' };
  if (!enabled) return { relaunch: false, reason: 'disabled' };
  if (isRemoteSshEnvironment({ env, platform })) return { relaunch: false, reason: 'ssh-remote' };
  if (!env?.ANTIGRAVITY_LS_ADDRESS || env?.ELECTRON_OZONE_PLATFORM_HINT === 'headless') {
    return { relaunch: false, reason: 'non-interactive' };
  }
  const state = readJsonSafe(relaunchStatePath({ home, dataDir }), {});
  if (state.lastAutoRelaunchLsAddress && state.lastAutoRelaunchLsAddress === env.ANTIGRAVITY_LS_ADDRESS) {
    return { relaunch: false, reason: 'already-attempted-session' };
  }
  if (
    (state.lastAutoRelaunchAt && now - state.lastAutoRelaunchAt < AUTO_RELAUNCH_COOLDOWN_MS) ||
    (state.lastRelaunchAt && now - state.lastRelaunchAt < AUTO_RELAUNCH_COOLDOWN_MS)
  ) {
    return { relaunch: false, reason: 'cooldown' };
  }
  if ((state.consecutiveAutoRelaunches || 0) >= AUTO_RELAUNCH_MAX_CONSECUTIVE) {
    return { relaunch: false, reason: 'circuit-open' };
  }
  return { relaunch: true, reason: 'ready' };
}

export function recordAutoRelaunchAttempt({
  home = homedir(),
  dataDir,
  env = process.env,
  now = Date.now()
} = {}) {
  const filePath = relaunchStatePath({ home, dataDir });
  const prev = readJsonSafe(filePath, {});
  const next = {
    ...prev,
    lastAutoRelaunchAt: now,
    lastRelaunchAt: now,
    lastAutoRelaunchLsAddress: env?.ANTIGRAVITY_LS_ADDRESS || '',
    consecutiveAutoRelaunches: (prev.consecutiveAutoRelaunches || 0) + 1
  };
  writeAtomicJson(filePath, next);
  return next;
}

export function recordDebugPortReady({ home = homedir(), dataDir } = {}) {
  const filePath = relaunchStatePath({ home, dataDir });
  if (!existsSync(filePath)) return null;
  const prev = readJsonSafe(filePath, null);
  if (!prev) return null;
  if (!prev.consecutiveAutoRelaunches && !prev.lastRelaunchAt && !prev.lastAutoRelaunchAt) return prev;
  const next = {
    ...prev,
    consecutiveAutoRelaunches: 0,
    lastRelaunchAt: 0,
    lastAutoRelaunchAt: 0
  };
  writeAtomicJson(filePath, next);
  return next;
}

export function resetAutoRelaunchCircuit({ home = homedir(), dataDir } = {}) {
  return recordDebugPortReady({ home, dataDir });
}

let lastRelaunchAt = 0;

function resolveDarwinTargetApp({ appPath = '', home = homedir() } = {}) {
  if (appPath && typeof appPath === 'string' && appPath.trim()) return appPath.trim();
  const candidates = [
    '/Applications/Antigravity.app',
    join(resolve(home), 'Applications', 'Antigravity.app')
  ];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return 'Antigravity';
}

export function scheduleRelaunchWithDebugPort({
  platform = process.platform,
  appPath = '',
  home = homedir(),
  dataDir,
  env = process.env,
  spawnImpl = spawn,
  now = Date.now(),
  cooldownMs = 8000
} = {}) {
  const manualCommand = manualLaunchCommand({ platform });
  if (isRemoteSshEnvironment({ env, platform })) {
    return { scheduled: false, reason: 'ssh-remote', manualCommand };
  }
  if (now - lastRelaunchAt < cooldownMs) {
    return { scheduled: false, reason: 'cooldown', manualCommand };
  }
  if (platform === 'darwin') {
    lastRelaunchAt = now;
    const resolvedTarget = resolveDarwinTargetApp({ appPath, home });
    const hasBundlePath = resolvedTarget.endsWith('.app');
    // 用 SIGTERM 先通知主 Electron 进程落盘退出，避免 osascript 触发 macOS TCC 自动化弹窗
    const lines = [
      "trap '' HUP TERM",
      ...(hasBundlePath ? [
        'bundle_pids() { /bin/ps -axo pid=,args= | /usr/bin/awk -v self="$$" -v p="$1" \'{ pid=$1; sub(/^ *[0-9]+ +/, ""); if (pid != self && index($0, p) == 1) print pid }\'; }',
        'bundle_alive() { /bin/ps -axo pid=,args= | /usr/bin/awk -v self="$$" -v p="$AGY_RELAUNCH_TARGET/Contents/" \'{ pid=$1; sub(/^ *[0-9]+ +/, ""); if (pid != self && index($0, p) == 1) found=1 } END { exit !found }\'; }',
        'main_pids=$(bundle_pids "$AGY_RELAUNCH_TARGET/Contents/MacOS/")',
        'if [ -n "$main_pids" ]; then kill -TERM $main_pids >/dev/null 2>&1 || true; fi',
        'i=0; while [ $i -lt 40 ] && bundle_alive; do sleep 0.25; i=$((i+1)); done',
        'pids=$(bundle_pids "$AGY_RELAUNCH_TARGET/Contents/")',
        'if [ -n "$pids" ]; then kill -TERM $pids >/dev/null 2>&1 || true; i=0; while [ $i -lt 8 ] && bundle_alive; do sleep 0.25; i=$((i+1)); done; pids=$(bundle_pids "$AGY_RELAUNCH_TARGET/Contents/"); if [ -n "$pids" ]; then kill -KILL $pids >/dev/null 2>&1 || true; i=0; while [ $i -lt 15 ] && bundle_alive; do sleep 0.2; i=$((i+1)); done; fi; fi',
        'sleep 1.0'
      ] : []),
      'target="$AGY_RELAUNCH_TARGET"; unset AGY_RELAUNCH_TARGET',
      '/usr/bin/open -a "$target" --args --remote-debugging-port=0 >/dev/null 2>&1'
    ];
    const childEnv = { ...cleanGuiEnv(env), AGY_RELAUNCH_TARGET: resolvedTarget };
    const child = spawnImpl('/bin/sh', ['-c', lines.join('\n')], {
      detached: true,
      stdio: 'ignore',
      env: childEnv
    });
    child?.unref?.();
    return { scheduled: true, target: resolvedTarget, reason: 'scheduled', manualCommand };
  }
  const fallbackPath = appPath || '';
  if (!existsSync(fallbackPath)) {
    return { scheduled: false, reason: 'unsupported-platform-path', manualCommand };
  }
  lastRelaunchAt = now;
  const helperPath = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'relaunch-helper.mjs');
  const childEnv = { ...cleanGuiEnv(env), ELECTRON_RUN_AS_NODE: '1' };
  const child = spawnImpl(process.execPath, [helperPath, fallbackPath], {
    detached: true,
    stdio: 'ignore',
    env: childEnv
  });
  child?.unref?.();
  return { scheduled: true, target: fallbackPath, reason: 'scheduled', manualCommand };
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

export function buildContextScopePayload(payload = {}) {
  const uri = String(payload?.uri || '').trim();
  const isDir = Boolean(payload?.isDirectory || payload?.kind === 'directory');
  const rawStart = Number(payload?.startLine);
  const startLine = Number.isFinite(rawStart) && rawStart > 0 ? Math.max(1, Math.trunc(rawStart)) : 0;
  const rawEnd = Number(payload?.endLine);
  const endLine = startLine > 0
    ? Math.max(startLine, Number.isFinite(rawEnd) && rawEnd > 0 ? Math.trunc(rawEnd) : startLine)
    : 0;
  const displayName = String(payload?.name || '').trim() || (uri.split('/').pop() || 'file');

  if (payload?.mode === 'snippet' && payload?.text) {
    if (uri && startLine > 0) {
      const startZero = startLine - 1;
      const endZero = endLine - 1;
      const displayRange = 'L' + startLine + (endLine !== startLine ? '-' + endLine : '');
      const protoRange = 'L' + startZero + '-' + endZero;
      return {
        kind: 'textBlock',
        scopeItem: {
          textBlock: {
            fileLineRange: { absoluteUri: uri, startLine: startZero, endLine: endZero },
            content: String(payload.text)
          }
        },
        markdown: '[' + displayName + '#' + displayRange + '](textBlock;' + uri + '#' + protoRange + ')'
      };
    }
    const encoded = encodeURIComponent(String(payload.text)).replaceAll('(', '%28').replaceAll(')', '%29');
    return {
      kind: 'textBlock',
      scopeItem: {
        textBlock: {
          label: 'code_block',
          content: String(payload.text)
        }
      },
      markdown: '[Code snippet](textBlock;label:code_block:' + encoded + ')'
    };
  }

  if (!uri) return null;

  if (isDir) {
    return {
      kind: 'directory',
      scopeItem: { directory: { absoluteUri: uri } },
      markdown: '[' + displayName + '](directory;' + uri + ')'
    };
  }

  if (startLine > 0) {
    const startZero = startLine - 1;
    const endZero = endLine - 1;
    const displayRange = 'L' + startLine + (endLine !== startLine ? '-' + endLine : '');
    const protoRange = 'L' + startZero + '-' + endZero;
    return {
      kind: 'fileLineRange',
      scopeItem: { fileLineRange: { absoluteUri: uri, startLine: startZero, endLine: endZero } },
      markdown: '[' + displayName + '#' + displayRange + '](fileLineRange;' + uri + '#' + protoRange + ')'
    };
  }

  return {
    kind: 'file',
    scopeItem: { file: { absoluteUri: uri } },
    markdown: '[' + displayName + '](file;' + uri + ')'
  };
}

export function buildBrowserInsertExpression(payload) {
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

    ${buildContextScopePayload.toString()}

    function insertMentionViaPaste(editor, boxEl, scopeItem, markdown) {
      const editable = boxEl?.querySelector?.('[contenteditable="true"]') || editor?.getRootElement?.();
      if (!editable) return null;
      editable.focus();

      function dispatchPaste(entries) {
        if (typeof ClipboardEvent !== 'function' || typeof DataTransfer !== 'function') return false;
        const dt = new DataTransfer();
        for (const [k, v] of entries) {
          dt.setData(k, v);
        }
        const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
        editable.dispatchEvent(ev);
        return Boolean(ev.defaultPrevented);
      }

      const lexicalPayload = JSON.stringify({
        namespace: editor?._config?.namespace || '',
        nodes: [
          {
            type: 'contextScopeItemMention',
            version: 1,
            trigger: '@',
            value: 'contextScopeItemMention',
            data: { data: JSON.stringify(scopeItem) }
          }
        ]
      });
      if (dispatchPaste([['application/x-lexical-editor', lexicalPayload], ['text/plain', ' ']])) {
        return 'lexical-paste';
      }

      if (typeof markdown === 'string' && markdown.endsWith(')')) {
        const semiIdx = markdown.indexOf(';');
        if (semiIdx !== -1 && !markdown.slice(semiIdx + 1, -1).includes(')')) {
          if (dispatchPaste([['text/plain', markdown + ' ']])) {
            return 'markdown-paste';
          }
        }
      }
      return null;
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
      const scopePayload = buildContextScopePayload(payload);
      const channel = scopePayload
        ? insertMentionViaPaste(editor, boxEl, scopePayload.scopeItem, scopePayload.markdown)
        : null;
      if (channel) {
        editor?.focus?.();
        box?.getInputCardElement?.()?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        return { ok: true, mode: 'snippet', kind: scopePayload.kind, channel, name: payload.name || '' };
      }
      const text = (payload.text.endsWith('\\n') ? payload.text : payload.text + '\\n');
      if (insertPlainText(editor, boxEl, text)) {
        box?.getInputCardElement?.()?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        return { ok: true, mode: 'snippet', name: payload.name || '' };
      }
      return { ok: false, code: 'INSERT_FAILED', error: '无法向当前输入框写入代码片段' };
    }

    const uri = String(payload.uri || '').trim();
    if (editor && uri) {
      const scopePayload = buildContextScopePayload(payload);
      const channel = scopePayload
        ? insertMentionViaPaste(editor, boxEl, scopePayload.scopeItem, scopePayload.markdown)
        : null;
      if (channel) {
        editor.focus?.();
        box?.getInputCardElement?.()?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
        return { ok: true, mode: 'mention', kind: scopePayload.kind, channel, name: payload.name || '' };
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
