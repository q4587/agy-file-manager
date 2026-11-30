import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startCdpUiHost } from '../../lib/cdp-ui-host.mjs';
import { startExplorerServer } from '../../lib/web-ui.mjs';

const isDirectRun = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
})();

if (isDirectRun) {
  const srv = await startExplorerServer({
    port: Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || 0),
    token: process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || ''
  });
  const stopCdpHost = startCdpUiHost();
  const shutdown = async () => {
    await stopCdpHost();
    await srv.close();
    process.exit(0);
  };
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => { void shutdown(); });
  }
}
