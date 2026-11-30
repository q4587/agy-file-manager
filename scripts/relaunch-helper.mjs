import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function isAntigravityRunningMac() {
  try {
    const out = execFileSync('/usr/bin/pgrep', ['-f', '/Antigravity\\.app/Contents/'], { encoding: 'utf8' });
    return Boolean(out.trim());
  } catch {
    return false;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const appPath = args[0] || '/Applications/Antigravity.app';
  const platform = process.platform;

  if (platform === 'darwin') {
    try {
      execFileSync('/usr/bin/osascript', ['-e', 'tell application "Antigravity" to quit'], { timeout: 3000 });
    } catch {}
    const deadline = Date.now() + 7000;
    while (Date.now() < deadline && isAntigravityRunningMac()) {
      await sleep(250);
    }
    const target = existsSync(appPath) ? appPath : 'Antigravity';
    const child = spawn('/usr/bin/open', ['-a', target, '--args', '--remote-debugging-port=0'], {
      detached: true,
      stdio: 'ignore'
    });
    child.unref();
    return;
  }

  if (appPath && existsSync(appPath)) {
    const child = spawn(appPath, ['--remote-debugging-port=0'], {
      detached: true,
      stdio: 'ignore'
    });
    child.unref();
  }
}

void main();
