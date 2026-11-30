import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { resolveWithinRoot } from './fs-service.mjs';

function findInPath(names, { platform = process.platform, env = process.env, exists = existsSync } = {}) {
  const rawPath = env?.PATH || env?.Path || '';
  if (!rawPath) return '';
  const delim = platform === 'win32' ? ';' : ':';
  for (const dir of rawPath.split(delim).filter(Boolean)) {
    for (const name of names) {
      const candidate = join(dir, platform === 'win32' && !/\.(exe|cmd|bat)$/i.test(name) ? `${name}.exe` : name);
      if (exists(candidate)) return candidate;
    }
  }
  return '';
}

function firstExisting(candidates, exists = existsSync) {
  for (const p of candidates) {
    if (p && exists(p)) return p;
  }
  return '';
}

export function resolveExternalApp(
  appId,
  {
    platform = process.platform,
    env = process.env,
    home = homedir(),
    exists = existsSync,
    readdir = readdirSync
  } = {}
) {
  const id = String(appId || '').trim().toLowerCase();
  if (id === 'vscode') {
    if (platform === 'darwin') {
      const cli = firstExisting([
        '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code',
        join(home, 'Applications', 'Visual Studio Code.app', 'Contents', 'Resources', 'app', 'bin', 'code')
      ], exists) || findInPath(['code'], { platform, env, exists });
      if (cli) return { id: 'vscode', label: 'VS Code', kind: 'editor', mode: 'vscode-cli', command: cli };
      const app = firstExisting([
        '/Applications/Visual Studio Code.app',
        join(home, 'Applications', 'Visual Studio Code.app')
      ], exists);
      if (app) return { id: 'vscode', label: 'VS Code', kind: 'editor', mode: 'mac-open', command: app };
      return null;
    }
    if (platform === 'win32') {
      const exe = firstExisting([
        env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs', 'Microsoft VS Code', 'Code.exe'),
        env.PROGRAMFILES && join(env.PROGRAMFILES, 'Microsoft VS Code', 'Code.exe')
      ], exists) || findInPath(['code'], { platform, env, exists });
      return exe ? { id: 'vscode', label: 'VS Code', kind: 'editor', mode: 'vscode-cli', command: exe } : null;
    }
    const linuxCmd = firstExisting([
      join(home, '.local', 'bin', 'code'),
      '/usr/bin/code',
      '/usr/local/bin/code',
      '/snap/bin/code'
    ], exists) || findInPath(['code'], { platform, env, exists });
    return linuxCmd ? { id: 'vscode', label: 'VS Code', kind: 'editor', mode: 'vscode-cli', command: linuxCmd } : null;
  }

  if (id === 'antigravity-ide') {
    if (platform === 'darwin') {
      const cli = firstExisting([
        '/Applications/Antigravity IDE.app/Contents/Resources/app/bin/antigravity-ide',
        join(home, 'Applications', 'Antigravity IDE.app', 'Contents', 'Resources', 'app', 'bin', 'antigravity-ide')
      ], exists) || findInPath(['antigravity-ide'], { platform, env, exists });
      if (cli) return { id: 'antigravity-ide', label: 'Antigravity IDE', kind: 'editor', mode: 'vscode-cli', command: cli };
      const app = firstExisting([
        '/Applications/Antigravity IDE.app',
        join(home, 'Applications', 'Antigravity IDE.app')
      ], exists);
      if (app) return { id: 'antigravity-ide', label: 'Antigravity IDE', kind: 'editor', mode: 'mac-open', command: app };
      return null;
    }
    if (platform === 'win32') {
      const exe = firstExisting([
        env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs', 'Antigravity IDE', 'Antigravity IDE.exe'),
        env.PROGRAMFILES && join(env.PROGRAMFILES, 'Antigravity IDE', 'Antigravity IDE.exe')
      ], exists) || findInPath(['antigravity-ide'], { platform, env, exists });
      return exe ? { id: 'antigravity-ide', label: 'Antigravity IDE', kind: 'editor', mode: 'vscode-cli', command: exe } : null;
    }
    const linuxCmd = firstExisting([
      join(home, '.local', 'bin', 'antigravity-ide'),
      '/usr/bin/antigravity-ide',
      '/usr/local/bin/antigravity-ide'
    ], exists) || findInPath(['antigravity-ide'], { platform, env, exists });
    return linuxCmd ? { id: 'antigravity-ide', label: 'Antigravity IDE', kind: 'editor', mode: 'vscode-cli', command: linuxCmd } : null;
  }

  if (id === 'terminal') {
    if (platform === 'darwin') {
      const app = firstExisting([
        '/Applications/iTerm.app',
        join(home, 'Applications', 'iTerm.app'),
        '/Applications/Ghostty.app',
        join(home, 'Applications', 'Ghostty.app'),
        '/Applications/Warp.app',
        join(home, 'Applications', 'Warp.app'),
        '/System/Applications/Utilities/Terminal.app'
      ], exists);
      if (app) return { id: 'terminal', label: '终端', kind: 'terminal', mode: 'mac-terminal', command: app };
      return null;
    }
    if (platform === 'win32') {
      const winApps = env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Microsoft', 'WindowsApps');
      let wt = firstExisting([winApps && join(winApps, 'wt.exe')], exists) || findInPath(['wt'], { platform, env, exists });
      if (!wt && winApps) {
        try {
          if (readdir(winApps).some(n => String(n).toLowerCase() === 'wt.exe')) wt = join(winApps, 'wt.exe');
        } catch {}
      }
      if (wt) return { id: 'terminal', label: '终端', kind: 'terminal', mode: 'wt', command: wt };
      const cmdExe = env.ComSpec || 'cmd.exe';
      return { id: 'terminal', label: '终端', kind: 'terminal', mode: 'win-cmd', command: cmdExe };
    }
    const termCmd = findInPath(['ghostty', 'wezterm', 'kitty', 'alacritty', 'gnome-terminal', 'konsole', 'x-terminal-emulator'], { platform, env, exists });
    return termCmd ? { id: 'terminal', label: '终端', kind: 'terminal', mode: 'linux-terminal', command: termCmd } : null;
  }

  if (id === 'finder') {
    if (platform === 'darwin') {
      return { id: 'finder', label: '访达', kind: 'system', mode: 'mac-finder', command: '/usr/bin/open' };
    }
    if (platform === 'win32') {
      return { id: 'finder', label: '文件资源管理器', kind: 'system', mode: 'win-finder', command: 'explorer.exe' };
    }
    return { id: 'finder', label: '文件管理器', kind: 'system', mode: 'linux-finder', command: 'xdg-open' };
  }

  return null;
}

export function listSupportedApps(opts = {}) {
  return ['vscode', 'antigravity-ide', 'terminal', 'finder'].map(id => {
    const found = resolveExternalApp(id, opts);
    return {
      id,
      label: id === 'vscode' ? 'VS Code' : id === 'antigravity-ide' ? 'Antigravity IDE' : id === 'finder' ? (opts.platform === 'win32' ? '资源管理器' : '访达') : '终端',
      available: Boolean(found)
    };
  });
}

export function openInExternalApp(
  rootInput,
  relPath = '',
  appId,
  {
    line = null,
    platform = process.platform,
    env = process.env,
    home = homedir(),
    exists = existsSync,
    readdir = readdirSync,
    spawnImpl = spawn
  } = {}
) {
  const resolved = resolveWithinRoot(rootInput, relPath);
  const app = resolveExternalApp(appId, { platform, env, home, exists, readdir });
  if (!app) {
    const name = appId === 'vscode' ? 'VS Code' : appId === 'antigravity-ide' ? 'Antigravity IDE' : appId === 'finder' ? '访达' : '终端';
    throw new Error(`未在本机检测到 ${name}`);
  }

  const isDir = resolved.stat.isDirectory();
  const targetPath = resolved.targetPath;
  const targetDir = isDir ? targetPath : dirname(targetPath);
  const lineNum = Number.isInteger(Number(line)) && Number(line) > 0 ? Number(line) : null;

  let command = app.command;
  let args = [];
  const spawnOptions = { detached: true, stdio: 'ignore', env };

  if (app.mode === 'vscode-cli') {
    args = !isDir && lineNum ? ['-g', `${targetPath}:${lineNum}:1`] : [targetPath];
    spawnOptions.windowsHide = true;
  } else if (app.mode === 'mac-open') {
    command = '/usr/bin/open';
    args = ['-a', app.command, targetPath];
  } else if (app.mode === 'mac-terminal') {
    command = '/usr/bin/open';
    args = ['-a', app.command, targetDir];
  } else if (app.mode === 'mac-finder') {
    command = '/usr/bin/open';
    args = isDir ? [targetPath] : ['-R', targetPath];
  } else if (app.mode === 'win-finder') {
    args = isDir ? [targetPath] : [`/select,${targetPath}`];
  } else if (app.mode === 'linux-finder') {
    args = [targetDir];
  } else if (app.mode === 'wt') {
    args = ['-d', targetDir];
  } else if (app.mode === 'win-cmd') {
    args = ['/c', 'start', 'cmd.exe', '/k', `cd /d "${targetDir}"`];
  } else if (app.mode === 'linux-terminal') {
    spawnOptions.cwd = targetDir;
    args = [];
  }

  const child = spawnImpl(command, args, spawnOptions);
  child?.on?.('error', () => {});
  child?.unref?.();

  return {
    ok: true,
    appId: app.id,
    label: app.label,
    path: app.kind === 'terminal' ? targetDir : targetPath,
    line: lineNum
  };
}
