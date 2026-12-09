import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { cleanGuiEnv } from '../lib/cdp-inserter.mjs';

const sleep = ms => new Promise(resolvePromise => setTimeout(resolvePromise, ms));

function listPidsByPrefix(prefix) {
  try {
    const out = execFileSync('/bin/ps', ['-axo', 'pid=,args='], { encoding: 'utf8' });
    const selfPid = String(process.pid);
    const pids = [];
    for (const line of out.split('\n')) {
      const m = line.match(/^\s*(\d+)\s+(.*)$/);
      if (!m || m[1] === selfPid) continue;
      if (m[2].startsWith(prefix)) pids.push(Number(m[1]));
    }
    return pids.filter(n => Number.isInteger(n) && n > 0);
  } catch {
    return [];
  }
}

function signalPids(pids, sig) {
  for (const pid of pids) {
    try { process.kill(pid, sig); } catch {}
  }
}

function resolveDarwinTarget(explicitPath) {
  if (explicitPath && existsSync(explicitPath)) return explicitPath;
  const candidates = [
    '/Applications/Antigravity.app',
    join(resolve(homedir()), 'Applications', 'Antigravity.app')
  ];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return explicitPath || 'Antigravity';
}

async function main() {
  for (const sig of ['SIGHUP', 'SIGTERM']) {
    process.on(sig, () => {});
  }
  const args = process.argv.slice(2);
  const explicitAppPath = args[0] || '';
  const platform = process.platform;
  const targetEnv = cleanGuiEnv(process.env);

  if (platform === 'darwin') {
    const target = resolveDarwinTarget(explicitAppPath);
    if (target.endsWith('.app')) {
      const mainPids = listPidsByPrefix(`${target}/Contents/MacOS/`);
      signalPids(mainPids, 'SIGTERM');
      const contentsPrefix = `${target}/Contents/`;
      const termDeadline = Date.now() + 10000;
      while (Date.now() < termDeadline && listPidsByPrefix(contentsPrefix).length) {
        await sleep(250);
      }
      let remaining = listPidsByPrefix(contentsPrefix);
      if (remaining.length) {
        signalPids(remaining, 'SIGTERM');
        const waitMore = Date.now() + 2000;
        while (Date.now() < waitMore && listPidsByPrefix(contentsPrefix).length) {
          await sleep(250);
        }
        remaining = listPidsByPrefix(contentsPrefix);
        if (remaining.length) {
          signalPids(remaining, 'SIGKILL');
          const killDeadline = Date.now() + 3000;
          while (Date.now() < killDeadline && listPidsByPrefix(contentsPrefix).length) {
            await sleep(200);
          }
        }
      }
      await sleep(1000);
    }
    const child = spawn('/usr/bin/open', ['-a', target, '--args', '--remote-debugging-port=0'], {
      detached: true,
      stdio: 'ignore',
      env: targetEnv
    });
    child.unref();
    return;
  }

  if (explicitAppPath && existsSync(explicitAppPath)) {
    const child = spawn(explicitAppPath, ['--remote-debugging-port=0'], {
      detached: true,
      stdio: 'ignore',
      env: targetEnv
    });
    child.unref();
  }
}

void main();
