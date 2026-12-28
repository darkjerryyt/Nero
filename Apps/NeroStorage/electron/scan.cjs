'use strict';
/**
 * NeroStorage – reine Scan- und Sicherheitslogik (framework-frei, testbar).
 * Keine Funktion in dieser Datei löscht oder verändert Dateien.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');

const PROTECTED_SEGMENTS = new Set([
  'windows',
  'system32',
  'syswow64',
  'winsxs',
  'system volume information',
  '$recycle.bin',
  'recovery',
  '$windows.~bt',
  '$windows.~ws',
  'boot',
  'efi',
  'perflogs',
  'config.msi',
  'msocache',
  'programdata/microsoft',
  'windowsapps',
  'pagefile.sys',
  'hiberfil.sys',
  'swapfile.sys',
  // Spielstände und typische Konfigurationsordner: nicht als Bereinigungskandidaten vorschlagen.
  // Die Liste ist bewusst konservativ; weitere eigene Ordner können als Ausschlüsse ergänzt werden.
  'saved games',
  'savedgames',
  'savegames',
  'saved',
  'saves',
  'save data',
  'savedata',
  'my games',
  'config',
  'configs',
  'configuration',
  'spielstände',
  'spielstaende',
]);

const PROTECTED_BASENAMES = new Set([
  'bootmgr',
  'ntldr',
  'bootnxt',
  'bcd',
  'desktop.ini',
  'pagefile.sys',
  'hiberfil.sys',
  'swapfile.sys',
  'ntuser.dat',
  'usrclass.dat',
]);

const CACHE_SEGMENTS = new Set([
  'cache',
  'cache_data',
  'code cache',
  'gpucache',
  'appcache',
  'webcache',
  'shadercache',
  'shader_cache',
  'd3dscache',
  'dxcache',
  'glcache',
  'nv_cache',
  'blob_storage',
]);

const SHADER_SEGMENTS = new Set(['shadercache', 'shader_cache', 'd3dscache', 'dxcache', 'glcache']);

const TEMP_EXTS = new Set(['.tmp', '.temp', '.bak', '.old', '.dmp']);
const LOG_EXTS = new Set(['.log', '.etl', '.dmp']);
const DOWNLOAD_EXTS = new Set(['.part', '.crdownload', '.partial', '.download']);
const INSTALLER_EXTS = new Set(['.exe', '.msi', '.msp']);
const ARCHIVE_EXTS = new Set(['.zip', '.7z', '.rar', '.iso']);

const CATEGORY_ORDER = ['shader-cache', 'cache', 'downloads', 'installers', 'temp', 'logs'];

function normalizePath(p) {
  return path.resolve(String(p || '')).replace(/[\\/]+$/, '').toLowerCase();
}

function isProtectedPath(target) {
  const resolved = path.resolve(String(target || ''));
  const parts = resolved.split(/[\\/]+/).filter(Boolean).map((s) => s.toLowerCase());
  if (!parts.length) return true;
  if (PROTECTED_SEGMENTS.has(parts[parts.length - 1])) return true;
  for (let i = 0; i < parts.length; i++) {
    if (PROTECTED_SEGMENTS.has(parts[i])) return true;
    if (i > 0) {
      const pair = `${parts[i - 1]}/${parts[i]}`;
      if (PROTECTED_SEGMENTS.has(pair)) return true;
      if (parts[i - 1] === 'program files' && parts[i] === 'windowsapps') return true;
    }
  }
  return PROTECTED_BASENAMES.has(parts[parts.length - 1]);
}

function isUnderRoot(target, root) {
  const t = normalizePath(target);
  const r = normalizePath(root);
  if (!t || !r) return false;
  if (t === r) return true;
  return t.startsWith(r.endsWith(path.sep) ? r : r + path.sep);
}

function matchesExclusion(target, exclusions) {
  if (!Array.isArray(exclusions) || !exclusions.length) return false;
  const norm = normalizePath(target);
  const base = path.basename(norm);
  for (const raw of exclusions) {
    const ex = String(raw || '').trim();
    if (!ex) continue;
    if (/[\\/]/.test(ex)) {
      const en = normalizePath(ex);
      if (norm === en || norm.startsWith(en + path.sep)) return true;
    } else {
      const lower = ex.toLowerCase();
      const segs = norm.split(/[\\/]+/).filter(Boolean);
      if (segs.includes(lower) || base === lower || base.startsWith(lower + '.')) return true;
    }
  }
  return false;
}

/**
 * Ordnet eine Datei einer Bereinigungskategorie zu.
 * @returns {{category:string, reason:string, safe:boolean}|null}
 */
function classifyCandidate(info) {
  const filePath = String((info && info.path) || '');
  if (!filePath) return null;
  const resolved = path.resolve(filePath);
  if (isProtectedPath(resolved)) return null;
  const lower = resolved.toLowerCase();
  const ext = path.extname(lower);
  const segments = lower.split(/[\\/]+/).filter(Boolean);
  const base = segments[segments.length - 1] || '';
  const size = Number(info && info.size) || 0;
  const mtime = Number(info && info.mtimeMs) || 0;
  const oldDays = Number.isFinite(Number(info && info.oldDays)) ? Number(info.oldDays) : 30;
  const ageDays = mtime > 0 ? (Date.now() - mtime) / 86400000 : 0;

  if (DOWNLOAD_EXTS.has(ext)) {
    return { category: 'downloads', reason: `ext:${ext}`, safe: true };
  }
  if (segments.some((s) => SHADER_SEGMENTS.has(s)) && ext !== '.exe' && ext !== '.dll' && ext !== '.sys') {
    return { category: 'shader-cache', reason: 'shader-cache', safe: true };
  }
  const inCacheLike = segments.some((s) => CACHE_SEGMENTS.has(s) || /(^|[_-])(cache|shadercache|gpucache)([_-]|$)/.test(s));
  if (inCacheLike && ext !== '.exe' && ext !== '.dll' && ext !== '.sys') {
    return { category: 'cache', reason: 'cache-folder', safe: true };
  }
  if (TEMP_EXTS.has(ext)) {
    return { category: 'temp', reason: `ext:${ext}`, safe: true };
  }
  if (LOG_EXTS.has(ext)) {
    return { category: 'logs', reason: `ext:${ext}`, safe: true };
  }
  if (INSTALLER_EXTS.has(ext) || ARCHIVE_EXTS.has(ext)) {
    const inDownloadLike =
      segments.some((s) => s === 'downloads' || s === 'desktop' || s === 'temp' || s === 'tmp' || s === 'setup' || s === 'installer') ||
      /(setup|installer|install|_x64|win64)/i.test(base);
    if (inDownloadLike && ageDays >= oldDays) {
      return { category: 'installers', reason: `age:${Math.floor(ageDays)}d`, safe: true };
    }
    return null;
  }
  if (size > 0 && ageDays >= oldDays && /\.(msi|msp)$/.test(ext)) {
    return { category: 'installers', reason: `age:${Math.floor(ageDays)}d`, safe: true };
  }
  return null;
}

function topFolderOf(relPath) {
  const parts = String(relPath || '').split(/[\\/]+/).filter(Boolean);
  return parts.length > 1 ? parts[0] : '(Stammordner)';
}

/**
 * Validiert Löschkandidaten gegen Allowlist + Scan-Wurzeln, ohne etwas zu ändern.
 */
function previewDelete(paths, allowedSet, roots) {
  const list = Array.isArray(paths) ? paths.map(String) : [];
  const allow = allowedSet instanceof Set ? allowedSet : new Set(Array.isArray(allowedSet) ? allowedSet.map(normalizePath) : []);
  const rootList = Array.isArray(roots) ? roots : roots ? [roots] : [];
  return list.map((raw) => {
    const resolved = path.resolve(raw);
    const norm = normalizePath(resolved);
    const base = { path: resolved, size: 0, allowed: false, reason: '' };
    if (!allow.has(norm)) return { ...base, reason: 'not-in-allowlist' };
    if (isProtectedPath(resolved)) return { ...base, reason: 'protected' };
    if (rootList.length && !rootList.some((r) => isUnderRoot(resolved, r))) return { ...base, reason: 'outside-roots' };
    try {
      const st = fs.lstatSync(resolved);
      if (st.isSymbolicLink()) return { ...base, reason: 'symlink' };
      if (!st.isFile()) return { ...base, reason: 'not-a-file' };
      base.size = st.size;
      base.allowed = true;
      base.reason = 'ok';
      return base;
    } catch {
      return { ...base, reason: 'missing' };
    }
  });
}

/**
 * Rekursiver Scan mit Kappung. Verändert keine Dateien.
 * @param {string} root
 * @param {{exclusions?:string[], oldDays?:number, minLargeBytes?:number, maxDepth?:number, maxEntries?:number, timeLimitMs?:number, shouldCancel?:()=>boolean}} options
 * @param {(p:object)=>void} [onProgress]
 */
async function scanTree(root, options = {}, onProgress) {
  const startedAt = Date.now();
  const resolvedRoot = path.resolve(String(root || ''));
  const oldDays = Number.isFinite(Number(options.oldDays)) ? Math.max(1, Number(options.oldDays)) : 30;
  const minLargeBytes = Number.isFinite(Number(options.minLargeBytes)) ? Math.max(0, Number(options.minLargeBytes)) : 100 * 1024 * 1024;
  const maxDepth = Number.isFinite(Number(options.maxDepth)) ? Math.max(1, Math.min(20, Number(options.maxDepth))) : 8;
  const maxEntries = Number.isFinite(Number(options.maxEntries)) ? Math.max(1, Number(options.maxEntries)) : 200000;
  const timeLimitMs = Number.isFinite(Number(options.timeLimitMs)) ? Math.max(1000, Number(options.timeLimitMs)) : 60000;
  const exclusions = Array.isArray(options.exclusions) ? options.exclusions : [];
  const shouldCancel = typeof options.shouldCancel === 'function' ? options.shouldCancel : () => false;

  const result = {
    root: resolvedRoot,
    roots: [resolvedRoot],
    startedAt,
    finishedAt: startedAt,
    durationMs: 0,
    scannedFiles: 0,
    scannedBytes: 0,
    scannedDirs: 0,
    skippedDirs: 0,
    topFolders: [],
    largestFiles: [],
    candidates: [],
    categories: {},
    truncated: false,
    truncatedReason: null,
    cancelled: false,
    errors: [],
    options: { exclusions, oldDays, minLargeBytes, maxDepth, maxEntries, timeLimitMs },
  };

  let rootStat;
  try {
    rootStat = await fsp.stat(resolvedRoot);
  } catch (e) {
    result.errors.push(`Wurzel nicht lesbar: ${e.code || e.message}`);
    result.finishedAt = Date.now();
    result.durationMs = result.finishedAt - startedAt;
    return result;
  }
  if (!rootStat.isDirectory()) {
    result.errors.push('Wurzel ist kein Ordner.');
    result.finishedAt = Date.now();
    result.durationMs = result.finishedAt - startedAt;
    return result;
  }

  const stack = [{ dir: resolvedRoot, depth: 0, rel: '' }];
  const folderSizes = new Map();
  const folderFiles = new Map();
  const largest = [];
  const candidates = [];
  let processed = 0;
  let lastReport = 0;

  while (stack.length) {
    if (shouldCancel()) {
      result.cancelled = true;
      result.truncated = true;
      result.truncatedReason = 'cancelled';
      break;
    }
    if (Date.now() - startedAt > timeLimitMs) {
      result.truncated = true;
      result.truncatedReason = 'time-limit';
      break;
    }
    if (processed >= maxEntries) {
      result.truncated = true;
      result.truncatedReason = 'entry-limit';
      break;
    }
    const cur = stack.pop();
    let entries;
    try {
      entries = await fsp.readdir(cur.dir, { withFileTypes: true });
    } catch (e) {
      result.errors.push(`${cur.dir}: ${e.code || e.message}`);
      continue;
    }
    result.scannedDirs++;
    for (const entry of entries) {
      processed++;
      if (processed % 250 === 0) {
        const now = Date.now();
        if (now - lastReport > 200) {
          lastReport = now;
          if (typeof onProgress === 'function') {
            onProgress({
              currentPath: cur.dir,
              scannedFiles: result.scannedFiles,
              scannedBytes: result.scannedBytes,
              scannedDirs: result.scannedDirs,
            });
          }
          if (processed >= maxEntries) {
            result.truncated = true;
            result.truncatedReason = 'entry-limit';
            break;
          }
          if (now - startedAt > timeLimitMs) {
            result.truncated = true;
            result.truncatedReason = 'time-limit';
            break;
          }
        }
      }
      const full = path.join(cur.dir, entry.name);
      if (entry.isSymbolicLink()) {
        if (entry.isDirectory() || entry.isSymbolicLink()) result.skippedDirs++;
        continue;
      }
      if (isProtectedPath(full) || matchesExclusion(full, exclusions)) {
        if (entry.isDirectory()) result.skippedDirs++;
        continue;
      }
      if (entry.isDirectory()) {
        if (cur.depth + 1 > maxDepth) {
          result.truncated = true;
          result.truncatedReason = result.truncatedReason || 'depth-limit';
          continue;
        }
        stack.push({ dir: full, depth: cur.depth + 1, rel: cur.rel ? path.join(cur.rel, entry.name) : entry.name });
        continue;
      }
      if (!entry.isFile()) continue;
      let st;
      try {
        st = await fsp.lstat(full);
      } catch {
        continue;
      }
      if (st.isSymbolicLink() || !st.isFile()) continue;
      result.scannedFiles++;
      result.scannedBytes += st.size;
      const rel = cur.rel ? path.join(cur.rel, entry.name) : entry.name;
      const top = topFolderOf(rel);
      folderSizes.set(top, (folderSizes.get(top) || 0) + st.size);
      folderFiles.set(top, (folderFiles.get(top) || 0) + 1);

      const largeEntry = { path: full, size: st.size, mtimeMs: st.mtimeMs, topFolder: top };
      if (st.size >= minLargeBytes) {
        if (largest.length < 100) {
          largest.push(largeEntry);
          largest.sort((a, b) => b.size - a.size);
        } else if (st.size > largest[largest.length - 1].size) {
          largest[largest.length - 1] = largeEntry;
          largest.sort((a, b) => b.size - a.size);
        }
      }

      const cand = classifyCandidate({ path: full, size: st.size, mtimeMs: st.mtimeMs, oldDays });
      if (cand) {
        const item = {
          path: full,
          size: st.size,
          mtimeMs: st.mtimeMs,
          category: cand.category,
          reason: cand.reason,
          safe: cand.safe !== false,
          topFolder: top,
        };
        candidates.push(item);
        const cat = result.categories[cand.category] || { count: 0, bytes: 0 };
        cat.count++;
        cat.bytes += st.size;
        result.categories[cand.category] = cat;
      }
    }
  }

  result.topFolders = Array.from(folderSizes.entries())
    .map(([name, bytes]) => ({ name, bytes, files: folderFiles.get(name) || 0 }))
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 40);
  result.largestFiles = largest.sort((a, b) => b.size - a.size);
  result.candidates = candidates.sort((a, b) => b.size - a.size).slice(0, 3000);
  result.finishedAt = Date.now();
  result.durationMs = result.finishedAt - startedAt;
  return result;
}

function categoryLabel(category, lang) {
  const de = {
    'shader-cache': 'Shader-Cache',
    cache: 'Cache',
    downloads: 'Downloadreste',
    installers: 'Alte Installer',
    temp: 'Temporär',
    logs: 'Protokolle',
  };
  const en = {
    'shader-cache': 'Shader cache',
    cache: 'Cache',
    downloads: 'Download leftovers',
    installers: 'Old installers',
    temp: 'Temporary',
    logs: 'Logs',
  };
  return (lang === 'en' ? en : de)[category] || category;
}

function candidatesToCsv(candidates, lang) {
  const header = ['path', 'sizeBytes', 'modified', 'category', 'categoryLabel', 'reason', 'safe'];
  const esc = (v) => {
    const s = String(v ?? '');
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [header.join(';')];
  for (const c of Array.isArray(candidates) ? candidates : []) {
    lines.push(
      [
        c.path,
        c.size,
        c.mtimeMs ? new Date(c.mtimeMs).toISOString() : '',
        c.category,
        categoryLabel(c.category, lang),
        c.reason,
        c.safe ? 'yes' : 'no',
      ]
        .map(esc)
        .join(';'),
    );
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

module.exports = {
  CATEGORY_ORDER,
  TEMP_EXTS,
  LOG_EXTS,
  DOWNLOAD_EXTS,
  INSTALLER_EXTS,
  normalizePath,
  isProtectedPath,
  isUnderRoot,
  matchesExclusion,
  classifyCandidate,
  topFolderOf,
  previewDelete,
  scanTree,
  categoryLabel,
  candidatesToCsv,
};
