import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const THEME_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'symbols', 'theme.json');
let cachedBundle = null;

export function getIconThemeBundle() {
  if (cachedBundle) return cachedBundle;
  try {
    cachedBundle = JSON.parse(readFileSync(THEME_PATH, 'utf8'));
  } catch {
    cachedBundle = {
      svgs: {},
      fileNames: {},
      fileExtensions: {},
      folderNames: {},
      defaultFile: 'document',
      defaultFolder: 'folder'
    };
  }
  return cachedBundle;
}
