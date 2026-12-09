import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { manualLaunchCommand } from './cdp-inserter.mjs';

export const MAC_LAUNCHER_NAME = 'Antigravity (File Manager).app';
export const MAC_LAUNCHER_BUNDLE_ID = 'com.agy-file-manager.launcher';
const MARKER_FILE = '.agy-file-manager-launcher';
const LSREGISTER_PATH = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';

function shQuote(str) {
  return `'${String(str).replace(/'/g, `'\\''`)}'`;
}

export function macDirectLauncherPath({ home = homedir() } = {}) {
  return join(resolve(home), 'Applications', MAC_LAUNCHER_NAME);
}

export function resolveMacSourceApp({ home = homedir(), exists = existsSync } = {}) {
  const candidates = [
    '/Applications/Antigravity.app',
    join(resolve(home), 'Applications', 'Antigravity.app')
  ];
  for (const p of candidates) {
    if (exists(p)) return p;
  }
  return '';
}

export function isOwnedMacLauncher(appPath, { exists = existsSync } = {}) {
  if (!appPath || !exists(appPath)) return false;
  try {
    if (lstatSync(appPath).isSymbolicLink()) return false;
  } catch {
    return false;
  }
  const marker = join(appPath, 'Contents', 'Resources', MARKER_FILE);
  try {
    if (exists(marker) && readFileSync(marker, 'utf8').trim() === MAC_LAUNCHER_BUNDLE_ID) return true;
  } catch {}
  return false;
}

export function inspectMacDirectLauncher({ home = homedir(), platform = process.platform, exists = existsSync } = {}) {
  const appPath = macDirectLauncherPath({ home });
  const sourceAppPath = platform === 'darwin' ? resolveMacSourceApp({ home, exists }) : '';
  const owned = platform === 'darwin' ? isOwnedMacLauncher(appPath, { exists }) : false;
  return {
    supported: platform === 'darwin',
    exists: owned,
    appPath,
    sourceAppPath,
    manualCommand: manualLaunchCommand({ platform })
  };
}

function findSourceIcon(sourceAppPath) {
  const resDir = join(sourceAppPath, 'Contents', 'Resources');
  if (!existsSync(resDir)) return '';
  try {
    const files = readdirSync(resDir);
    const preferred = files.find(f => /^electron\.icns$|^app\.icns$|^antigravity\.icns$/i.test(f))
      || files.find(f => /\.icns$/i.test(f));
    return preferred ? join(resDir, preferred) : '';
  } catch {
    return '';
  }
}

export function createMacDirectLauncher({
  home = homedir(),
  platform = process.platform,
  execSyncImpl = execFileSync
} = {}) {
  if (platform !== 'darwin') {
    throw new Error('一次直启图标仅支持 macOS');
  }
  const sourceAppPath = resolveMacSourceApp({ home });
  if (!sourceAppPath) {
    throw new Error('未在 /Applications 或 ~/Applications 中找到 Antigravity.app');
  }
  const appPath = macDirectLauncherPath({ home });
  if (existsSync(appPath) && !isOwnedMacLauncher(appPath)) {
    throw new Error(`目标路径已存在非本插件创建的应用：${appPath}`);
  }

  const contentsDir = join(appPath, 'Contents');
  const macosDir = join(contentsDir, 'MacOS');
  const resourcesDir = join(contentsDir, 'Resources');
  mkdirSync(macosDir, { recursive: true });
  mkdirSync(resourcesDir, { recursive: true });

  const iconSrc = findSourceIcon(sourceAppPath);
  let hasIcon = false;
  if (iconSrc) {
    try {
      copyFileSync(iconSrc, join(resourcesDir, 'app.icns'));
      hasIcon = true;
    } catch {}
  }

  writeFileSync(join(resourcesDir, MARKER_FILE), `${MAC_LAUNCHER_BUNDLE_ID}\n`, 'utf8');

  const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
  <key>CFBundleDisplayName</key><string>Antigravity (File Manager)</string>
  <key>CFBundleExecutable</key><string>launch</string>
  <key>CFBundleIdentifier</key><string>${MAC_LAUNCHER_BUNDLE_ID}</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>Antigravity (File Manager)</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0.0</string>
  <key>CFBundleVersion</key><string>1</string>
  ${hasIcon ? '<key>CFBundleIconFile</key><string>app.icns</string>' : ''}
  <key>LSUIElement</key><true/>
</dict>
</plist>
`;
  writeFileSync(join(contentsDir, 'Info.plist'), plist, 'utf8');

  const launchScript = `#!/bin/sh
unset ELECTRON_RUN_AS_NODE NODE_OPTIONS NODE_USE_ENV_PROXY ANTIGRAVITY_LS_ADDRESS ANTIGRAVITY_CSRF_TOKEN ANTIGRAVITY_AGENTAPI_EXE
for _agy_k in $(env | cut -d= -f1 | grep '^ANTIGRAVITY_SIDECAR_'); do unset "$_agy_k"; done
exec /usr/bin/open -a ${shQuote(sourceAppPath)} --args --remote-debugging-port=0 "$@"
`;
  const launchPath = join(macosDir, 'launch');
  writeFileSync(launchPath, launchScript, 'utf8');
  chmodSync(launchPath, 0o755);

  try {
    if (existsSync(LSREGISTER_PATH)) {
      execSyncImpl(LSREGISTER_PATH, ['-f', appPath], { timeout: 5000, stdio: 'ignore' });
    }
  } catch {}

  return {
    ok: true,
    created: true,
    appPath,
    sourceAppPath
  };
}

export function removeMacDirectLauncher({ home = homedir(), platform = process.platform } = {}) {
  if (platform !== 'darwin') throw new Error('一次直启图标仅支持 macOS');
  const appPath = macDirectLauncherPath({ home });
  if (!existsSync(appPath)) return { ok: true, removed: false, appPath };
  if (!isOwnedMacLauncher(appPath)) {
    throw new Error('该应用不是由 agy-file-manager 创建，已拒绝删除');
  }
  rmSync(appPath, { recursive: true, force: true });
  return { ok: true, removed: true, appPath };
}

export function revealMacDirectLauncher({ home = homedir(), platform = process.platform, spawnImpl = spawn } = {}) {
  if (platform !== 'darwin') throw new Error('仅支持 macOS 访达定位');
  const appPath = macDirectLauncherPath({ home });
  if (!existsSync(appPath)) throw new Error('尚未生成一次直启图标');
  const child = spawnImpl('/usr/bin/open', ['-R', appPath], { detached: true, stdio: 'ignore' });
  child.on?.('error', () => {});
  child.unref?.();
  return { ok: true, appPath };
}
