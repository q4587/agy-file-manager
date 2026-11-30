import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs';
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const IMAGE_MIME = new Map([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.svg', 'image/svg+xml'],
  ['.ico', 'image/x-icon'],
  ['.bmp', 'image/bmp']
]);

const ATTACH_MEDIA_MIME = new Map([
  ['.png', { mimeType: 'image/png', kind: 'media' }],
  ['.jpg', { mimeType: 'image/jpeg', kind: 'media' }],
  ['.jpeg', { mimeType: 'image/jpeg', kind: 'media' }],
  ['.gif', { mimeType: 'image/gif', kind: 'media' }],
  ['.webp', { mimeType: 'image/webp', kind: 'media' }],
  ['.pdf', { mimeType: 'application/pdf', kind: 'doc' }],
  ['.mp3', { mimeType: 'audio/mpeg', kind: 'media' }],
  ['.wav', { mimeType: 'audio/wav', kind: 'media' }],
  ['.ogg', { mimeType: 'audio/ogg', kind: 'media' }],
  ['.m4a', { mimeType: 'audio/mp4', kind: 'media' }],
  ['.aac', { mimeType: 'audio/aac', kind: 'media' }],
  ['.flac', { mimeType: 'audio/flac', kind: 'media' }],
  ['.opus', { mimeType: 'audio/opus', kind: 'media' }],
  ['.weba', { mimeType: 'audio/webm', kind: 'media' }]
]);

const SEARCH_SKIP_DIRS = new Set([
  '.git',
  '.hg',
  '.svn',
  'node_modules',
  '.next',
  '.nuxt',
  'dist',
  'build',
  'target',
  '__pycache__',
  '.venv',
  'venv'
]);

export { SEARCH_SKIP_DIRS };

export function uriToLocalPath(input) {
  if (typeof input !== 'string' || !input.trim()) {
    throw new Error('路径不能为空');
  }
  const trimmed = input.trim();
  if (/^file:\/\//i.test(trimmed)) {
    return fileURLToPath(trimmed);
  }
  return trimmed;
}

export function isInsideRoot(canonicalRoot, canonicalTarget) {
  const rel = relative(canonicalRoot, canonicalTarget);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export function resolveRootDirectory(rootInput) {
  const rawPath = uriToLocalPath(rootInput);
  const absPath = resolve(rawPath);
  if (!existsSync(absPath)) {
    throw new Error('工作区目录不存在');
  }
  const canonicalRoot = realpathSync(absPath);
  const st = statSync(canonicalRoot);
  if (!st.isDirectory()) {
    throw new Error('工作区路径必须是文件夹');
  }
  return {
    rootPath: canonicalRoot,
    rootUri: pathToFileURL(canonicalRoot).href,
    name: basename(canonicalRoot) || canonicalRoot
  };
}

export function resolveWithinRoot(rootInput, relPath = '') {
  const root = resolveRootDirectory(rootInput);
  if (typeof relPath !== 'string' || relPath.includes('\0')) {
    throw new Error('非法的相对路径');
  }
  const cleaned = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned === '.') {
    return {
      ...root,
      relPath: '',
      targetPath: root.rootPath,
      targetUri: root.rootUri,
      stat: statSync(root.rootPath)
    };
  }
  if (cleaned.split('/').some(seg => seg === '..')) {
    throw new Error('禁止访问工作区外路径');
  }
  const candidate = resolve(root.rootPath, cleaned);
  if (!isInsideRoot(root.rootPath, candidate)) {
    throw new Error('禁止访问工作区外路径');
  }
  if (!existsSync(candidate)) {
    throw new Error('目标文件或目录不存在');
  }
  const canonicalTarget = realpathSync(candidate);
  if (!isInsideRoot(root.rootPath, canonicalTarget)) {
    throw new Error('符号链接指向工作区外，已拒绝访问');
  }
  const normalizedRel = relative(root.rootPath, canonicalTarget).split(sep).join('/');
  return {
    ...root,
    relPath: normalizedRel,
    targetPath: canonicalTarget,
    targetUri: pathToFileURL(canonicalTarget).href,
    stat: statSync(canonicalTarget)
  };
}

export function listDir(rootInput, relPath = '', { showHidden = false, maxEntries = 600 } = {}) {
  const resolved = resolveWithinRoot(rootInput, relPath);
  if (!resolved.stat.isDirectory()) {
    throw new Error('目标路径不是文件夹');
  }
  const dirents = readdirSync(resolved.targetPath, { withFileTypes: true });
  const entries = [];
  for (const dirent of dirents) {
    if (!showHidden && dirent.name.startsWith('.')) continue;
    const childAbs = join(resolved.targetPath, dirent.name);
    let childCanonical;
    let st;
    try {
      const lstat = lstatSync(childAbs);
      childCanonical = lstat.isSymbolicLink() ? realpathSync(childAbs) : childAbs;
      if (!isInsideRoot(resolved.rootPath, childCanonical)) continue;
      st = statSync(childCanonical);
    } catch {
      continue;
    }
    const isDirectory = st.isDirectory();
    const childRel = resolved.relPath ? `${resolved.relPath}/${dirent.name}` : dirent.name;
    entries.push({
      name: dirent.name,
      relPath: childRel,
      path: childCanonical,
      uri: pathToFileURL(childCanonical).href,
      isDirectory,
      size: isDirectory ? 0 : Number(st.size || 0),
      mtimeMs: Number(st.mtimeMs || 0),
      ext: isDirectory ? '' : extname(dirent.name).toLowerCase()
    });
  }
  entries.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
  const truncated = entries.length > maxEntries;
  return {
    rootPath: resolved.rootPath,
    rootUri: resolved.rootUri,
    rootName: resolved.name,
    relPath: resolved.relPath,
    truncated,
    entries: truncated ? entries.slice(0, maxEntries) : entries
  };
}

export function searchFiles(rootInput, query = '', { showHidden = false, maxResults = 80, maxVisited = 8000 } = {}) {
  const root = resolveRootDirectory(rootInput);
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) {
    return { rootPath: root.rootPath, query: '', results: [], truncated: false };
  }
  const queue = [{ absPath: root.rootPath, relPath: '' }];
  const matches = [];
  let visited = 0;
  let truncated = false;

  while (queue.length > 0) {
    const current = queue.shift();
    let dirents;
    try {
      dirents = readdirSync(current.absPath, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const dirent of dirents) {
      if (visited >= maxVisited) {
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
      } catch {
        continue;
      }
      const isDirectory = st.isDirectory();
      if (isDirectory && SEARCH_SKIP_DIRS.has(dirent.name) && !needle.includes(dirent.name.toLowerCase())) {
        continue;
      }
      const childRel = current.relPath ? `${current.relPath}/${dirent.name}` : dirent.name;
      const nameLower = dirent.name.toLowerCase();
      const relLower = childRel.toLowerCase();
      if (relLower.includes(needle)) {
        const score = nameLower === needle ? 0 : nameLower.startsWith(needle) ? 1 : nameLower.includes(needle) ? 2 : 3;
        matches.push({
          score,
          name: dirent.name,
          relPath: childRel,
          path: childCanonical,
          uri: pathToFileURL(childCanonical).href,
          isDirectory,
          size: isDirectory ? 0 : Number(st.size || 0),
          mtimeMs: Number(st.mtimeMs || 0),
          ext: isDirectory ? '' : extname(dirent.name).toLowerCase()
        });
      }
      if (isDirectory) {
        queue.push({ absPath: childCanonical, relPath: childRel });
      }
    }
    if (truncated) break;
  }

  matches.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.relPath.localeCompare(b.relPath, undefined, { sensitivity: 'base' });
  });

  if (matches.length > maxResults) truncated = true;
  return {
    rootPath: root.rootPath,
    query: String(query || '').trim(),
    truncated,
    results: matches.slice(0, maxResults).map(({ score: _score, ...item }) => item)
  };
}

function readSliceBytes(filePath, offset, maxBytes) {
  const fd = openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(maxBytes);
    const bytesRead = readSync(fd, buf, 0, maxBytes, offset);
    return buf.subarray(0, bytesRead);
  } finally {
    closeSync(fd);
  }
}

function sliceUtf8Safe(buf, trimStart = false, trimEnd = false) {
  let start = 0;
  let end = buf.length;
  if (trimStart) {
    while (start < end && start < 4 && (buf[start] & 0xc0) === 0x80) start++;
  }
  if (trimEnd && end > start) {
    // Drop a trailing incomplete UTF-8 multi-byte sequence if sliced mid-character.
    let i = end - 1;
    while (i >= Math.max(start, end - 4) && (buf[i] & 0xc0) === 0x80) i--;
    if (i >= start) {
      const lead = buf[i];
      const expected = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1;
      if (end - i < expected) end = i;
    }
  }
  return { slice: buf.subarray(start, end), consumed: end };
}

export function readPreview(rootInput, relPath, { maxTextBytes = 128 * 1024, offset = 0, maxImageBytes = 5 * 1024 * 1024 } = {}) {
  const resolved = resolveWithinRoot(rootInput, relPath);
  if (resolved.stat.isDirectory()) {
    throw new Error('目录不支持文件预览');
  }
  const name = basename(resolved.targetPath);
  const ext = extname(name).toLowerCase();
  const size = Number(resolved.stat.size || 0);
  const mtimeMs = Number(resolved.stat.mtimeMs || 0);
  const base = {
    name,
    relPath: resolved.relPath,
    path: resolved.targetPath,
    uri: resolved.targetUri,
    ext,
    size,
    mtimeMs
  };

  const imageMime = IMAGE_MIME.get(ext);
  if (imageMime) {
    if (size > maxImageBytes) {
      return { ...base, kind: 'too-large', limitBytes: maxImageBytes };
    }
    const buffer = readFileSync(resolved.targetPath);
    return {
      ...base,
      kind: 'image',
      mimeType: imageMime,
      base64: buffer.toString('base64')
    };
  }

  const safeOffset = Math.max(0, Math.min(Number(offset) || 0, size));
  const probe = readSliceBytes(resolved.targetPath, safeOffset, Math.min(maxTextBytes + 1, Math.max(size - safeOffset, 1)));
  if (safeOffset === 0) {
    const binaryProbeLen = Math.min(probe.length, 8192);
    for (let i = 0; i < binaryProbeLen; i++) {
      if (probe[i] === 0) {
        return { ...base, kind: 'binary' };
      }
    }
  }

  const hasMoreBytes = safeOffset + probe.length > safeOffset + maxTextBytes || safeOffset + maxTextBytes < size;
  const rawChunk = hasMoreBytes && probe.length > maxTextBytes ? probe.subarray(0, maxTextBytes) : probe;
  const { slice: textBuf, consumed } = sliceUtf8Safe(rawChunk, safeOffset > 0, hasMoreBytes);
  const text = textBuf.toString('utf8');
  const lines = text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/);

  return {
    ...base,
    kind: 'text',
    isMarkdown: ext === '.md' || ext === '.mdx' || ext === '.markdown',
    isJson: ext === '.json',
    truncated: safeOffset > 0 || hasMoreBytes,
    byteOffset: safeOffset,
    byteLength: textBuf.length,
    nextOffset: safeOffset + consumed,
    hasMoreBytes,
    lineCount: lines.length,
    text,
    lines
  };
}

export function prepareAttach(
  rootInput,
  relPath,
  {
    startLine = null,
    endLine = null,
    insertMode = 'auto',
    maxMediaBytes = 10 * 1024 * 1024,
    maxSnippetChars = 24000
  } = {}
) {
  const resolved = resolveWithinRoot(rootInput, relPath);
  const name = basename(resolved.targetPath);
  const size = Number(resolved.stat.size || 0);
  const isDirectory = resolved.stat.isDirectory();

  if (isDirectory) {
    return {
      ok: true,
      mode: 'mention',
      kind: 'directory',
      name,
      relPath: resolved.relPath,
      path: resolved.targetPath,
      uri: resolved.targetUri,
      isDirectory: true
    };
  }

  const sLine = Number.isInteger(Number(startLine)) && Number(startLine) > 0 ? Number(startLine) : null;
  const eLineRaw = Number.isInteger(Number(endLine)) && Number(endLine) > 0 ? Number(endLine) : sLine;
  const eLine = sLine && eLineRaw ? Math.max(sLine, eLineRaw) : null;

  if (insertMode === 'snippet' && sLine) {
    const preview = readPreview(rootInput, resolved.relPath);
    if (preview.kind !== 'text') {
      throw new Error('非文本文件不支持插入代码片段');
    }
    const sliced = preview.lines.slice(sLine - 1, eLine);
    const label = sLine === eLine ? `${resolved.relPath}#L${sLine}` : `${resolved.relPath}#L${sLine}-L${eLine}`;
    const lang = preview.ext ? preview.ext.slice(1) : '';
    const snippet = `\`${label}\`\n\`\`\`${lang}\n${sliced.join('\n')}\n\`\`\``.slice(0, maxSnippetChars);
    return {
      ok: true,
      mode: 'snippet',
      kind: 'file',
      name,
      relPath: resolved.relPath,
      path: resolved.targetPath,
      uri: resolved.targetUri,
      startLine: sLine,
      endLine: eLine,
      text: snippet,
      isDirectory: false
    };
  }

  const ext = extname(name).toLowerCase();
  const mediaSpec = insertMode !== 'mention' ? ATTACH_MEDIA_MIME.get(ext) : null;
  if (mediaSpec && size >= 0 && size <= maxMediaBytes) {
    const buffer = readFileSync(resolved.targetPath);
    return {
      ok: true,
      mode: 'media',
      kind: 'file',
      name,
      relPath: resolved.relPath,
      path: resolved.targetPath,
      uri: resolved.targetUri,
      mimeType: mediaSpec.mimeType,
      size: buffer.length,
      base64: buffer.toString('base64'),
      isDirectory: false
    };
  }

  return {
    ok: true,
    mode: 'mention',
    kind: 'file',
    name,
    relPath: resolved.relPath,
    path: resolved.targetPath,
    uri: resolved.targetUri,
    ...(sLine ? { startLine: sLine, endLine: eLine } : {}),
    size,
    oversized: Boolean(mediaSpec && size > maxMediaBytes),
    isDirectory: false
  };
}

function normalizeGitStatus(xy) {
  if (xy === '??') return { status: 'U', statusLabel: '未跟踪' };
  const c0 = xy[0] || ' ';
  const c1 = xy[1] || ' ';
  if (c0 === 'D' || c1 === 'D') return { status: 'D', statusLabel: '已删除' };
  if (c0 === 'R' || c1 === 'R') return { status: 'R', statusLabel: '重命名' };
  if (c0 === 'A' || c1 === 'A') return { status: 'A', statusLabel: '新增' };
  return { status: 'M', statusLabel: '已修改' };
}

export function listRecentChanges(rootInput, { showHidden = false, limit = 80, maxVisited = 8000 } = {}) {
  const root = resolveRootDirectory(rootInput);
  let isGitRepo = false;
  const gitChanges = [];

  try {
    const prefix = execFileSync('git', ['rev-parse', '--show-prefix'], {
      cwd: root.rootPath,
      encoding: 'utf8',
      timeout: 2500,
      stdio: ['ignore', 'pipe', 'ignore']
    }).replace(/\r?\n$/, '');
    isGitRepo = true;

    const rawStatus = execFileSync('git', ['status', '--porcelain=v1', '-uall', '-z'], {
      cwd: root.rootPath,
      encoding: 'utf8',
      maxBuffer: 4 * 1024 * 1024,
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore']
    });

    const parts = rawStatus.split('\0');
    for (let i = 0; i < parts.length; i++) {
      const rec = parts[i];
      if (!rec || rec.length < 4) continue;
      const xy = rec.slice(0, 2);
      let repoRel = rec.slice(3);
      if (xy[0] === 'R' || xy[0] === 'C') {
        // In -z format, the next NUL token is the original source path.
        i++;
      }
      if (prefix) {
        if (!repoRel.startsWith(prefix)) continue;
        repoRel = repoRel.slice(prefix.length);
      }
      const cleanRel = repoRel.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/$/, '');
      if (!cleanRel) continue;
      if (!showHidden && cleanRel.split('/').some(seg => seg.startsWith('.'))) continue;

      const { status, statusLabel } = normalizeGitStatus(xy);
      const absCandidate = resolve(root.rootPath, cleanRel);
      if (!isInsideRoot(root.rootPath, absCandidate)) continue;

      let size = 0;
      let mtimeMs = 0;
      let deleted = status === 'D' || !existsSync(absCandidate);
      let finalPath = absCandidate;
      let isDirectory = false;
      if (!deleted) {
        try {
          const lstat = lstatSync(absCandidate);
          finalPath = lstat.isSymbolicLink() ? realpathSync(absCandidate) : absCandidate;
          if (!isInsideRoot(root.rootPath, finalPath)) continue;
          const st = statSync(finalPath);
          isDirectory = st.isDirectory();
          size = isDirectory ? 0 : Number(st.size || 0);
          mtimeMs = Number(st.mtimeMs || 0);
        } catch {
          deleted = true;
        }
      }
      if (isDirectory) continue;

      gitChanges.push({
        name: basename(cleanRel),
        relPath: cleanRel,
        path: finalPath,
        uri: pathToFileURL(finalPath).href,
        isDirectory: false,
        deleted,
        status,
        statusLabel,
        size,
        mtimeMs,
        ext: extname(cleanRel).toLowerCase()
      });
      if (gitChanges.length >= limit) break;
    }
    gitChanges.sort((a, b) => a.relPath.localeCompare(b.relPath, undefined, { sensitivity: 'base' }));
  } catch {
    isGitRepo = false;
  }

  const queue = [{ absPath: root.rootPath, relPath: '' }];
  const walked = [];
  let visited = 0;
  while (queue.length > 0 && visited < maxVisited) {
    const current = queue.shift();
    let dirents;
    try {
      dirents = readdirSync(current.absPath, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const dirent of dirents) {
      if (visited >= maxVisited) break;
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
      } catch {
        continue;
      }
      const isDirectory = st.isDirectory();
      if (isDirectory && SEARCH_SKIP_DIRS.has(dirent.name)) continue;
      const childRel = current.relPath ? `${current.relPath}/${dirent.name}` : dirent.name;
      if (isDirectory) {
        queue.push({ absPath: childCanonical, relPath: childRel });
      } else {
        walked.push({
          name: dirent.name,
          relPath: childRel,
          path: childCanonical,
          uri: pathToFileURL(childCanonical).href,
          isDirectory: false,
          size: Number(st.size || 0),
          mtimeMs: Number(st.mtimeMs || 0),
          ext: extname(dirent.name).toLowerCase()
        });
      }
    }
  }
  walked.sort((a, b) => (b.mtimeMs - a.mtimeMs) || a.relPath.localeCompare(b.relPath, undefined, { sensitivity: 'base' }));

  return {
    rootPath: root.rootPath,
    rootUri: root.rootUri,
    rootName: root.name,
    isGitRepo,
    gitChanges,
    recentFiles: walked.slice(0, Math.min(limit, 50))
  };
}
