import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isInsideRoot, readPreview, resolveRootDirectory, resolveWithinRoot, SEARCH_SKIP_DIRS } from './fs-service.mjs';

function validateEntryName(rawName) {
  if (typeof rawName !== 'string') throw new Error('名称不能为空');
  const trimmed = rawName.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..' || /[\\/\0]/.test(trimmed)) {
    throw new Error('名称包含非法字符（不能包含 /、\\ 或为空）');
  }
  return trimmed;
}

function parseUnifiedDiffLines(rawDiff) {
  const out = [];
  let oldLine = 0;
  let newLine = 0;
  for (const line of String(rawDiff || '').split(/\r?\n/)) {
    if (line.startsWith('diff --git') || line.startsWith('index ') || line.startsWith('--- ') || line.startsWith('+++ ') || line.startsWith('new file') || line.startsWith('deleted file')) {
      out.push({ type: 'meta', text: line, oldLine: null, newLine: null });
      continue;
    }
    const hunk = line.match(/^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      out.push({ type: 'hunk', text: line, oldLine: null, newLine: null });
      continue;
    }
    if (line.startsWith('+')) {
      out.push({ type: 'add', text: line, oldLine: null, newLine: newLine++ });
    } else if (line.startsWith('-')) {
      out.push({ type: 'del', text: line, oldLine: oldLine++, newLine: null });
    } else if (line.startsWith(' ') || line === '') {
      if (out.length > 0 && line !== '') {
        out.push({ type: 'ctx', text: line, oldLine: oldLine++, newLine: newLine++ });
      }
    } else {
      out.push({ type: 'meta', text: line, oldLine: null, newLine: null });
    }
  }
  return out;
}

export function readGitDiff(rootInput, relPath = '', { maxRawChars = 256 * 1024 } = {}) {
  const root = resolveRootDirectory(rootInput);
  const cleanRel = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleanRel || cleanRel.split('/').some(seg => seg === '..')) {
    throw new Error('请指定工作区内的具体文件');
  }
  const absCandidate = resolve(root.rootPath, cleanRel);
  if (!isInsideRoot(root.rootPath, absCandidate)) {
    throw new Error('禁止访问工作区外路径');
  }

  let repoRel = cleanRel;
  try {
    const prefix = execFileSync('git', ['rev-parse', '--show-prefix'], {
      cwd: root.rootPath,
      encoding: 'utf8',
      timeout: 2500,
      stdio: ['ignore', 'pipe', 'ignore']
    }).replace(/\r?\n$/, '');
    if (prefix) repoRel = `${prefix}${cleanRel}`;
  } catch {
    throw new Error('当前工作区不是 Git 仓库');
  }

  let statusLine = '';
  try {
    statusLine = execFileSync('git', ['status', '--porcelain=v1', '--', cleanRel], {
      cwd: root.rootPath,
      encoding: 'utf8',
      timeout: 2500,
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch {}

  if (statusLine.startsWith('??')) {
    const preview = readPreview(root.rootPath, cleanRel);
    if (preview.kind !== 'text') {
      return { ok: true, relPath: cleanRel, hasDiff: false, isBinary: true, lines: [], rawDiff: '' };
    }
    const lines = [
      { type: 'meta', text: `new file ${cleanRel}`, oldLine: null, newLine: null },
      { type: 'hunk', text: `@@ -0,0 +1,${preview.lines.length} @@`, oldLine: null, newLine: null },
      ...preview.lines.map((t, idx) => ({ type: 'add', text: `+${t}`, oldLine: null, newLine: idx + 1 }))
    ];
    const rawDiff = `--- /dev/null\n+++ b/${cleanRel}\n@@ -0,0 +1,${preview.lines.length} @@\n${preview.lines.map(t => `+${t}`).join('\n')}`.slice(0, maxRawChars);
    return { ok: true, relPath: cleanRel, hasDiff: true, untracked: true, lines, rawDiff };
  }

  let rawDiff = '';
  try {
    rawDiff = execFileSync('git', ['diff', 'HEAD', '--', cleanRel], {
      cwd: root.rootPath,
      encoding: 'utf8',
      maxBuffer: 2 * 1024 * 1024,
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore']
    });
  } catch {
    rawDiff = execFileSync('git', ['diff', '--', cleanRel], {
      cwd: root.rootPath,
      encoding: 'utf8',
      maxBuffer: 2 * 1024 * 1024,
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore']
    });
  }

  const trimmed = rawDiff.slice(0, maxRawChars);
  const truncated = rawDiff.length > maxRawChars;
  if (!trimmed.trim()) {
    return { ok: true, relPath: cleanRel, hasDiff: false, lines: [], rawDiff: '' };
  }
  return {
    ok: true,
    relPath: cleanRel,
    repoRel,
    hasDiff: true,
    truncated,
    lines: parseUnifiedDiffLines(trimmed),
    rawDiff: trimmed
  };
}

export function prepareDiffAttach(rootInput, relPath, { maxSnippetChars = 24000 } = {}) {
  const diff = readGitDiff(rootInput, relPath);
  if (!diff.hasDiff || !diff.rawDiff) {
    throw new Error('该文件当前没有可插入的 Git Diff 变动');
  }
  const text = `\`${diff.relPath} (git diff)\`\n\`\`\`diff\n${diff.rawDiff.trimEnd()}\n\`\`\``.slice(0, maxSnippetChars);
  return {
    ok: true,
    mode: 'snippet',
    kind: 'file',
    name: `${basename(diff.relPath)} (diff)`,
    relPath: diff.relPath,
    text
  };
}

export function searchContent(
  rootInput,
  query = '',
  {
    showHidden = false,
    maxMatches = 120,
    maxPerFile = 5,
    maxFileBytes = 512 * 1024,
    maxVisited = 6000
  } = {}
) {
  const root = resolveRootDirectory(rootInput);
  const needle = String(query || '').trim();
  if (!needle) {
    return { rootPath: root.rootPath, query: '', matches: [], truncated: false };
  }
  const needleLower = needle.toLowerCase();
  const matches = [];
  let truncated = false;

  // Try ripgrep first for speed; fallback to pure-Node scan if rg is unavailable.
  try {
    const rgArgs = [
      '--json',
      '--fixed-strings',
      '--smart-case',
      '--line-number',
      '--max-count', String(maxPerFile),
      '--max-filesize', `${Math.round(maxFileBytes / 1024)}K`,
      ...(showHidden ? ['--hidden'] : []),
      '--glob', '!.git/**',
      '--glob', '!node_modules/**',
      '--glob', '!dist/**',
      '--glob', '!build/**',
      '--',
      needle,
      '.'
    ];
    const out = execFileSync('rg', rgArgs, {
      cwd: root.rootPath,
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
      timeout: 4000,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    for (const line of out.split(/\r?\n/)) {
      if (!line) continue;
      let ev;
      try { ev = JSON.parse(line); } catch { continue; }
      if (ev.type !== 'match') continue;
      const rel = String(ev.data?.path?.text || '').replace(/^\.\//, '').replace(/\\/g, '/');
      if (!rel) continue;
      const lineNum = Number(ev.data?.line_number || 1);
      const rawLine = String(ev.data?.lines?.text || '').replace(/\r?\n$/, '');
      matches.push({
        name: basename(rel),
        relPath: rel,
        path: join(root.rootPath, rel),
        uri: pathToFileURL(join(root.rootPath, rel)).href,
        line: lineNum,
        text: rawLine.trim().slice(0, 200),
        ext: extname(rel).toLowerCase()
      });
      if (matches.length >= maxMatches) {
        truncated = true;
        break;
      }
    }
    return { rootPath: root.rootPath, query: needle, matches, truncated };
  } catch (err) {
    // Exit status 1 from rg means 0 matches; ENOENT means rg is not installed.
    if (err && typeof err.status === 'number' && err.status === 1) {
      return { rootPath: root.rootPath, query: needle, matches: [], truncated: false };
    }
  }

  const queue = [{ absPath: root.rootPath, relPath: '' }];
  let visited = 0;
  while (queue.length > 0 && !truncated) {
    const current = queue.shift();
    let dirents;
    try { dirents = readdirSync(current.absPath, { withFileTypes: true }); } catch { continue; }
    for (const dirent of dirents) {
      if (visited >= maxVisited || matches.length >= maxMatches) {
        truncated = true;
        break;
      }
      visited++;
      if (!showHidden && dirent.name.startsWith('.')) continue;
      const childAbs = join(current.absPath, dirent.name);
      let childCanonical;
      let st;
      try {
        const lstat = lstatSync(childAbs);
        childCanonical = lstat.isSymbolicLink() ? realpathSync(childAbs) : childAbs;
        if (!isInsideRoot(root.rootPath, childCanonical)) continue;
        st = statSync(childCanonical);
      } catch { continue; }
      const isDir = st.isDirectory();
      if (isDir && SEARCH_SKIP_DIRS.has(dirent.name)) continue;
      const childRel = current.relPath ? `${current.relPath}/${dirent.name}` : dirent.name;
      if (isDir) {
        queue.push({ absPath: childCanonical, relPath: childRel });
        continue;
      }
      if (st.size > maxFileBytes || st.size === 0) continue;
      let buf;
      try { buf = readFileSync(childCanonical); } catch { continue; }
      const probeLen = Math.min(buf.length, 4096);
      let isBin = false;
      for (let k = 0; k < probeLen; k++) {
        if (buf[k] === 0) { isBin = true; break; }
      }
      if (isBin) continue;
      const lines = buf.toString('utf8').split(/\r?\n/);
      let perFile = 0;
      for (let idx = 0; idx < lines.length; idx++) {
        if (lines[idx].toLowerCase().includes(needleLower)) {
          matches.push({
            name: dirent.name,
            relPath: childRel,
            path: childCanonical,
            uri: pathToFileURL(childCanonical).href,
            line: idx + 1,
            text: lines[idx].trim().slice(0, 200),
            ext: extname(dirent.name).toLowerCase()
          });
          perFile++;
          if (matches.length >= maxMatches) {
            truncated = true;
            break;
          }
          if (perFile >= maxPerFile) break;
        }
      }
    }
  }

  return { rootPath: root.rootPath, query: needle, matches, truncated };
}

export function createEntry(rootInput, parentRelPath = '', rawName, { isDirectory = false } = {}) {
  const name = validateEntryName(rawName);
  const parent = resolveWithinRoot(rootInput, parentRelPath);
  if (!parent.stat.isDirectory()) {
    throw new Error('目标父路径必须是文件夹');
  }
  const dest = resolve(parent.targetPath, name);
  if (!isInsideRoot(parent.rootPath, dest)) {
    throw new Error('禁止在工作区外创建');
  }
  if (existsSync(dest)) {
    throw new Error(`已存在同名文件或文件夹: ${name}`);
  }
  if (isDirectory) mkdirSync(dest, { recursive: false });
  else writeFileSync(dest, '', 'utf8');
  const relPath = relative(parent.rootPath, dest).split(sep).join('/');
  return {
    ok: true,
    name,
    relPath,
    path: dest,
    uri: pathToFileURL(dest).href,
    isDirectory: Boolean(isDirectory)
  };
}

export function renameEntry(rootInput, relPath, rawNewName) {
  const cleanRel = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleanRel) throw new Error('不能重命名工作区根目录');
  const newName = validateEntryName(rawNewName);
  const target = resolveWithinRoot(rootInput, cleanRel);
  const dest = resolve(dirname(target.targetPath), newName);
  if (!isInsideRoot(target.rootPath, dest)) {
    throw new Error('禁止移动到工作区外');
  }
  if (existsSync(dest)) {
    throw new Error(`目标名称已存在: ${newName}`);
  }
  renameSync(target.targetPath, dest);
  const nextRel = relative(target.rootPath, dest).split(sep).join('/');
  return {
    ok: true,
    name: newName,
    relPath: nextRel,
    path: dest,
    uri: pathToFileURL(dest).href,
    isDirectory: target.stat.isDirectory()
  };
}

function uniqueSiblingPath(dirPath, baseName, suffixWord = 'copy') {
  const ext = extname(baseName);
  const stem = ext && baseName.length > ext.length ? baseName.slice(0, -ext.length) : baseName;
  for (let n = 1; n < 1000; n++) {
    const tag = n === 1 ? ` ${suffixWord}` : ` ${suffixWord} ${n}`;
    const candidateName = `${stem}${tag}${ext}`;
    const candidate = join(dirPath, candidateName);
    if (!existsSync(candidate)) return { path: candidate, name: candidateName };
  }
  throw new Error('无法生成唯一副本名称');
}

export function duplicateEntry(rootInput, relPath) {
  const cleanRel = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleanRel) throw new Error('不能在工作区内直接创建根目录的副本');
  const target = resolveWithinRoot(rootInput, cleanRel);
  const parentDir = dirname(target.targetPath);
  const { path: dest, name } = uniqueSiblingPath(parentDir, basename(target.targetPath), 'copy');
  cpSync(target.targetPath, dest, { recursive: true, force: false, errorOnExist: true });
  const nextRel = relative(target.rootPath, dest).split(sep).join('/');
  return {
    ok: true,
    name,
    relPath: nextRel,
    path: dest,
    uri: pathToFileURL(dest).href,
    isDirectory: target.stat.isDirectory()
  };
}

export function copyEntryToDir(rootInput, srcRelPath, destDirRelPath = '') {
  const cleanSrc = String(srcRelPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleanSrc) throw new Error('不能粘贴整个根目录');
  const src = resolveWithinRoot(rootInput, cleanSrc);
  const destDir = resolveWithinRoot(rootInput, destDirRelPath);
  if (!destDir.stat.isDirectory()) {
    throw new Error('粘贴目标必须是文件夹');
  }
  if (src.stat.isDirectory()) {
    const relToSrc = relative(src.targetPath, destDir.targetPath);
    if (relToSrc === '' || (!relToSrc.startsWith('..') && !isAbsolute(relToSrc))) {
      throw new Error('不能将目录拷贝到自身或子目录中');
    }
  }
  const baseName = basename(src.targetPath);
  let destPath = join(destDir.targetPath, baseName);
  let finalName = baseName;
  if (existsSync(destPath)) {
    const uniq = uniqueSiblingPath(destDir.targetPath, baseName, 'copy');
    destPath = uniq.path;
    finalName = uniq.name;
  }
  cpSync(src.targetPath, destPath, { recursive: true, force: false, errorOnExist: true });
  const nextRel = relative(src.rootPath, destPath).split(sep).join('/');
  return {
    ok: true,
    name: finalName,
    relPath: nextRel,
    path: destPath,
    uri: pathToFileURL(destPath).href,
    isDirectory: src.stat.isDirectory()
  };
}

export function trashEntry(
  rootInput,
  relPath,
  {
    platform = process.platform,
    home = homedir(),
    execSyncImpl = execFileSync
  } = {}
) {
  const cleanRel = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleanRel) throw new Error('不能删除工作区根目录');
  const target = resolveWithinRoot(rootInput, cleanRel);

  if (platform === 'darwin') {
    try {
      execSyncImpl('/usr/bin/osascript', [
        '-e', 'on run argv',
        '-e', 'tell application "Finder" to delete POSIX file (item 1 of argv)',
        '-e', 'end run',
        target.targetPath
      ], { timeout: 5000, stdio: ['ignore', 'ignore', 'ignore'] });
      if (!existsSync(target.targetPath)) {
        return { ok: true, relPath: target.relPath, trashed: true };
      }
    } catch {}

    const trashDir = join(home, '.Trash');
    if (existsSync(trashDir)) {
      const baseName = basename(target.targetPath);
      const dest = existsSync(join(trashDir, baseName))
        ? uniqueSiblingPath(trashDir, baseName, `${Date.now()}`).path
        : join(trashDir, baseName);
      try {
        renameSync(target.targetPath, dest);
      } catch {
        cpSync(target.targetPath, dest, { recursive: true });
        rmSync(target.targetPath, { recursive: true, force: true });
      }
      return { ok: true, relPath: target.relPath, trashed: true };
    }
  }

  rmSync(target.targetPath, { recursive: true, force: true });
  return { ok: true, relPath: target.relPath, trashed: true };
}

const jsonFormatCache = new Map();

function summarizeJsonValue(val) {
  if (Array.isArray(val)) return `Array (${val.length} 项)`;
  if (val && typeof val === 'object') return `Object (${Object.keys(val).length} 键)`;
  return typeof val;
}

export function readFormattedJsonPage(
  rootInput,
  relPath,
  {
    lineOffset = 0,
    lineLimit = 400,
    maxFileBytes = 24 * 1024 * 1024
  } = {}
) {
  const resolved = resolveWithinRoot(rootInput, relPath);
  if (resolved.stat.isDirectory()) throw new Error('目录不支持 JSON 解析');
  const size = Number(resolved.stat.size || 0);
  if (size > maxFileBytes) {
    throw new Error(`JSON 文件过大（${Math.round(size / 1024 / 1024)} MB，上限 ${Math.round(maxFileBytes / 1024 / 1024)} MB）`);
  }
  const cacheKey = `${resolved.targetPath}:${Number(resolved.stat.mtimeMs || 0)}:${size}`;
  let cached = jsonFormatCache.get(cacheKey);
  if (!cached) {
    const raw = readFileSync(resolved.targetPath, 'utf8');
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(`JSON 解析失败：${err.message}`);
    }
    const summary = summarizeJsonValue(parsed);
    const formatted = JSON.stringify(parsed, null, 2);
    const lines = formatted === '' ? [] : formatted.split(/\r?\n/);
    if (jsonFormatCache.size >= 3) {
      const oldestKey = jsonFormatCache.keys().next().value;
      if (oldestKey !== undefined) jsonFormatCache.delete(oldestKey);
    }
    cached = { lines, summary };
    jsonFormatCache.set(cacheKey, cached);
  }
  const totalLines = cached.lines.length;
  const start = Math.max(0, Math.min(Number(lineOffset) || 0, totalLines));
  const limit = Math.max(50, Math.min(Number(lineLimit) || 400, 2000));
  const slice = cached.lines.slice(start, start + limit);
  return {
    ok: true,
    relPath: resolved.relPath,
    size,
    summary: cached.summary,
    totalLines,
    lineOffset: start,
    lineLimit: limit,
    hasPrevLines: start > 0,
    hasMoreLines: start + slice.length < totalLines,
    lines: slice
  };
}

export function copyFileToSystemClipboard(
  rootInput,
  relPathOrPaths = '',
  {
    platform = process.platform,
    execSyncImpl = execFileSync
  } = {}
) {
  const rawList = Array.isArray(relPathOrPaths) ? relPathOrPaths : [relPathOrPaths];
  const targets = rawList.map(p => resolveWithinRoot(rootInput, String(p || '')));
  if (!targets.length) throw new Error('请选择要拷贝的文件或文件夹');
  const paths = targets.map(t => t.targetPath);
  const labelName = targets.length === 1 ? basename(targets[0].targetPath) : `${targets.length} 个项目`;

  if (platform === 'darwin') {
    try {
      execSyncImpl('/usr/bin/osascript', [
        '-e', 'use framework "AppKit"',
        '-e', 'use framework "Foundation"',
        '-e', 'on run argv',
        '-e', 'set pb to current application\'s NSPasteboard\'s generalPasteboard()',
        '-e', 'pb\'s clearContents()',
        '-e', 'set urlList to current application\'s NSMutableArray\'s array()',
        '-e', 'set pathList to current application\'s NSMutableArray\'s array()',
        '-e', 'repeat with p in argv',
        '-e', 'set s to p as text',
        '-e', 'urlList\'s addObject:(current application\'s NSURL\'s fileURLWithPath:s)',
        '-e', 'pathList\'s addObject:s',
        '-e', 'end repeat',
        '-e', 'pb\'s writeObjects:urlList',
        '-e', 'pb\'s setPropertyList:pathList forType:"NSFilenamesPboardType"',
        '-e', 'end run',
        ...paths
      ], { timeout: 5000, stdio: ['ignore', 'ignore', 'pipe'] });
    } catch (err) {
      if (targets.length === 1) {
        execSyncImpl('/usr/bin/osascript', [
          '-e', 'on run argv',
          '-e', 'set the clipboard to (POSIX file (item 1 of argv))',
          '-e', 'end run',
          paths[0]
        ], { timeout: 5000, stdio: ['ignore', 'ignore', 'pipe'] });
      } else {
        throw err;
      }
    }
    return { ok: true, path: paths[0], paths, count: paths.length, name: labelName };
  }
  if (platform === 'win32') {
    execSyncImpl('powershell.exe', [
      '-NoProfile', '-Command',
      '$c = New-Object System.Collections.Specialized.StringCollection; foreach ($p in $args) { $c.Add($p) | Out-Null }; [System.Windows.Forms.Clipboard]::SetFileDropList($c)',
      ...paths
    ], { timeout: 5000, stdio: ['ignore', 'ignore', 'pipe'] });
    return { ok: true, path: paths[0], paths, count: paths.length, name: labelName };
  }
  throw new Error('当前系统暂不支持拷贝文件对象到剪贴板，请使用“复制绝对路径”');
}
