'use strict';
/**
 * NeroGameHub – lokale Spieleerkennung.
 * Liest ausschließlich vorhandene Bibliotheks-/Manifest-Dateien und
 * Registry-Einträge. Es werden keine Spiele verändert, verschoben oder gestartet.
 */
const fs = require('fs');
const path = require('path');

const EXE_BAD =
  /(^|[\\/ _.-])(unins\d*|uninstall|uninstaller|redist|vcredist|dxsetup|dxwebsetup|setup|installer|install|crash|crashhandler|crashreport|crashreporter|report|updater|update|helper|eac|easyanticheat|battleye|beservice|notification|touchup|prereq|oalinst|dotnet|physx|launcherhelper|cleanup)([\\/ _.-]|$)/i;
const SKIP_DIRS = /^(redist|redistributable|_commonredist|support|supportfiles|engine|tools|easyanticheat|battleye|__installer|installer|uninstall|docs?|manual|sdk|source|symbols|crashreporter|directx|dotnet|vcredist|prerequisites?)$/i;

function normPath(p) {
  return String(p || '').replace(/\//g, '\\').replace(/\\+/g, '\\').replace(/\\$/, '');
}

function pathKey(p) {
  return normPath(p).toLowerCase();
}

function unescapeVdf(s) {
  return String(s).replace(/\\\\/g, '\\').replace(/\\"/g, '"');
}

function safeStat(p) {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
}

function readTextSafe(file, maxBytes = 4 * 1024 * 1024) {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > maxBytes) return null;
    return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    return null;
  }
}

function readDirSafe(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

/* ------------------------------ Parser ------------------------------ */

/** Liest Pfade aus libraryfolders.vdf (neues Format "path" "..." und altes Format "1" "D:\\..."). */
function parseSteamLibraryFolders(text) {
  const out = [];
  const seen = new Set();
  const add = (raw) => {
    const value = unescapeVdf(raw).trim();
    if (!value) return;
    if (!/^[A-Za-z]:[\\/]|^\\\\/.test(value)) return;
    const key = pathKey(value);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(value);
    }
  };
  for (const m of String(text || '').matchAll(/"path"\s+"((?:[^"\\]|\\.)*)"/gi)) add(m[1]);
  for (const m of String(text || '').matchAll(/"\d+"\s+"((?:[^"\\]|\\.)*)"/gi)) add(m[1]);
  return out;
}

/** Liest appmanifest_*.acf (Steam). */
function parseSteamAppManifest(text) {
  const fields = {};
  for (const m of String(text || '').matchAll(/^\s*"([^"]+)"\s+"([^"]*)"\s*$/gm)) {
    fields[m[1].toLowerCase()] = m[2];
  }
  const name = (fields.name || '').trim();
  const installDir = (fields.installdir || '').trim();
  if (!name || !installDir) return null;
  const size = Number(fields.sizeondisk);
  const updated = Number(fields.lastupdated);
  return {
    appId: (fields.appid || '').trim() || null,
    name,
    installDir,
    sizeBytes: Number.isFinite(size) && size > 0 ? size : null,
    lastUpdated: Number.isFinite(updated) && updated > 0 ? updated * 1000 : null,
  };
}

/** Liest ein Epic-Manifest (*.item JSON). */
function parseEpicManifest(input) {
  let data;
  try {
    data = typeof input === 'string' ? JSON.parse(input.replace(/^\uFEFF/, '')) : input;
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const name = String(data.DisplayName || data.AppName || '').trim();
  const installLocation = String(data.InstallLocation || '').trim();
  if (!name || !installLocation) return null;
  const launchExecutable = String(data.LaunchExecutable || '').trim();
  const size = Number(data.InstallSize);
  return {
    appId: String(data.AppName || '').trim() || null,
    name,
    installLocation,
    launchExecutable,
    exePath: launchExecutable ? path.join(installLocation, launchExecutable) : null,
    sizeBytes: Number.isFinite(size) && size > 0 ? size : null,
  };
}

/* --------------------------- EXE-Heuristik --------------------------- */

function stripName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\b(v|version)\s*\d+(\.\d+)*\b/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

function exeScore(exePath, installDir, gameName) {
  const base = path.basename(exePath).replace(/\.exe$/i, '');
  const normBase = stripName(base);
  const normGame = stripName(gameName);
  let score = 0;
  if (normGame && normBase === normGame) score += 100;
  else if (normGame && normBase && (normBase.startsWith(normGame) || normGame.startsWith(normBase))) score += 65;
  else if (normGame && normBase && (normBase.includes(normGame) || normGame.includes(normBase))) score += 40;
  if (/(game|client|shipping|main|play)/i.test(base)) score += 8;
  if (/(launcher|server|editor|benchmark|config|settings)/i.test(base)) score -= 12;
  const rel = path.relative(installDir, exePath);
  const depth = rel.split(/[\\/]/).length - 1;
  score += Math.max(0, 12 - depth * 4);
  const st = safeStat(exePath);
  if (st) {
    if (st.size > 50 * 1024 * 1024) score += 18;
    else if (st.size > 5 * 1024 * 1024) score += 10;
    else if (st.size < 100 * 1024) score -= 8;
  }
  if (/\\(bin|binaries|win64|x64|game|client|release)\\/i.test(rel)) score += 6;
  return score;
}

/**
 * Sucht die wahrscheinlichste Spiel-EXE im Installationsordner (max. Tiefe 3, read-only).
 * Gibt null zurück, wenn keine passende EXE gefunden wird.
 */
function findGameExe(installDir, name, maxEntries = 400) {
  if (!installDir || !safeStat(installDir)) return null;
  const candidates = [];
  const queue = [{ dir: installDir, depth: 0 }];
  let visited = 0;
  while (queue.length && visited < maxEntries) {
    const { dir, depth } = queue.shift();
    for (const entry of readDirSafe(dir)) {
      visited++;
      if (visited > maxEntries) break;
      const full = path.join(dir, entry.name);
      let isDir = entry.isDirectory();
      let isFile = entry.isFile();
      if (entry.isSymbolicLink && entry.isSymbolicLink()) {
        const st = safeStat(full);
        if (!st) continue;
        isDir = st.isDirectory();
        isFile = st.isFile();
      }
      if (isDir) {
        if (depth < 3 && !SKIP_DIRS.test(entry.name) && !entry.name.startsWith('.')) queue.push({ dir: full, depth: depth + 1 });
        continue;
      }
      if (!isFile || !/\.exe$/i.test(entry.name)) continue;
      const rel = path.relative(installDir, full);
      if (EXE_BAD.test(rel)) continue;
      const st = safeStat(full);
      if (st && st.size < 16 * 1024) continue; // Mini-Stubs/Reparaturtools
      candidates.push({ full, score: exeScore(full, installDir, name) });
    }
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score || a.full.length - b.full.length);
  return candidates[0].full;
}

/* ------------------------------ Scan ------------------------------ */

const REG_SCRIPT = `
$steam = @()
foreach ($p in @('HKCU:\\Software\\Valve\\Steam','HKLM:\\SOFTWARE\\WOW6432Node\\Valve\\Steam','HKLM:\\SOFTWARE\\Valve\\Steam')) {
  try { $v = Get-ItemProperty -Path $p -ErrorAction Stop; if ($v) { $sp = $v.SteamPath; if (-not $sp) { $sp = $v.InstallPath }; if ($sp) { $steam += @{ path = [string]$sp } } } } catch {}
}
$gog = @()
foreach ($p in @('HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\Games\\*','HKLM:\\SOFTWARE\\GOG.com\\Games\\*','HKCU:\\SOFTWARE\\GOG.com\\Games\\*')) {
  try { Get-ItemProperty -Path $p -ErrorAction SilentlyContinue | ForEach-Object { if ($_.InstallLocation) { $gog += @{ name = [string]$_.DisplayName; dir = [string]$_.InstallLocation; appId = [string]$_.GameID } } } } catch {}
}
$ubisoft = @()
foreach ($p in @('HKLM:\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs\\*','HKLM:\\SOFTWARE\\Ubisoft\\Launcher\\Installs\\*')) {
  try { Get-ItemProperty -Path $p -ErrorAction SilentlyContinue | ForEach-Object { if ($_.InstallDir) { $ubisoft += @{ name = [string]$_.DisplayName; dir = [string]$_.InstallDir; appId = [string]$_.UplayId } } } } catch {}
}
$ea = @()
foreach ($p in @('HKLM:\\SOFTWARE\\EA Games\\*','HKLM:\\SOFTWARE\\WOW6432Node\\EA Games\\*','HKCU:\\SOFTWARE\\EA Games\\*')) {
  try { Get-ItemProperty -Path $p -ErrorAction SilentlyContinue | ForEach-Object { $d = $_.'Install Dir'; if ($d) { $ea += @{ name = [string]$_.DisplayName; dir = [string]$d } } } } catch {}
}
$bnet = @()
$uninstallPaths = @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*')
$bnetNames = 'Overwatch|Diablo|World of Warcraft|StarCraft|Hearthstone|Call of Duty|Blizzard|Battle\\.net'
foreach ($p in $uninstallPaths) {
  try {
    Get-ItemProperty -Path $p -ErrorAction SilentlyContinue | Where-Object { (([string]$_.DisplayName -match $bnetNames) -or ([string]$_.Publisher -match 'Blizzard|Activision')) -and $_.InstallLocation } | ForEach-Object { $bnet += @{ name = [string]$_.DisplayName; dir = [string]$_.InstallLocation } }
  } catch {}
}
[pscustomobject]@{ steam = @($steam); gog = @($gog); ubisoft = @($ubisoft); ea = @($ea); bnet = @($bnet) } | ConvertTo-Json -Depth 5 -Compress
`;

function toArray(value) {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function pushGame(games, game) {
  games.push({
    id: `${game.platform}-${game.appId || pathKey(game.installPath || game.exePath || game.name)}`,
    platform: game.platform,
    platformLabel: game.platformLabel,
    appId: game.appId || null,
    name: game.name,
    installPath: game.installPath || '',
    exePath: game.exePath || null,
    sizeBytes: Number.isFinite(game.sizeBytes) && game.sizeBytes > 0 ? game.sizeBytes : null,
    source: game.source || game.platform,
  });
}

function scanSteam(reg, env) {
  const candidates = [];
  for (const s of toArray(reg.steam)) {
    if (s && s.path) candidates.push(s.path);
  }
  const pf = [env['ProgramFiles(x86)'], env.ProgramFiles, 'C:\\Program Files (x86)', 'C:\\Program Files'].filter(Boolean);
  for (const base of pf) candidates.push(path.join(base, 'Steam'));
  const roots = [];
  const seen = new Set();
  for (const c of candidates) {
    const k = pathKey(c);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    const real = safeStat(c);
    if (real && real.isDirectory()) roots.push(normPath(c));
  }
  if (!roots.length) {
    return { launcher: { id: 'steam', label: 'Steam', found: false, count: 0, note: 'Steam nicht gefunden.' }, games: [] };
  }
  const libraries = [];
  const libSeen = new Set();
  const addLib = (p) => {
    const k = pathKey(p);
    if (!k || libSeen.has(k)) return;
    const st = safeStat(p);
    if (st && st.isDirectory()) {
      libSeen.add(k);
      libraries.push(normPath(p));
    }
  };
  for (const root of roots) {
    addLib(root);
    for (const rel of ['steamapps\\libraryfolders.vdf', 'config\\libraryfolders.vdf']) {
      const text = readTextSafe(path.join(root, rel));
      if (text) for (const p of parseSteamLibraryFolders(text)) addLib(p);
    }
  }
  const games = [];
  const seenApps = new Set();
  for (const lib of libraries) {
    const sa = path.join(lib, 'steamapps');
    for (const entry of readDirSafe(sa)) {
      if (!entry.isFile() || !/^appmanifest_.*\.acf$/i.test(entry.name)) continue;
      const manifest = parseSteamAppManifest(readTextSafe(path.join(sa, entry.name)) || '');
      if (!manifest) continue;
      const key = manifest.appId || `${manifest.name}|${manifest.installDir}`;
      if (seenApps.has(key)) continue;
      seenApps.add(key);
      const installPath = path.join(sa, 'common', manifest.installDir);
      const exePath = findGameExe(installPath, manifest.name);
      pushGame(games, {
        platform: 'steam',
        platformLabel: 'Steam',
        appId: manifest.appId,
        name: manifest.name,
        installPath: normPath(installPath),
        exePath: exePath ? normPath(exePath) : null,
        sizeBytes: manifest.sizeBytes,
      });
    }
  }
  return {
    launcher: {
      id: 'steam',
      label: 'Steam',
      found: true,
      count: games.length,
      note: games.length ? `${libraries.length} Bibliothek(en) gelesen.` : 'Steam gefunden, keine installierten Spiele in den Bibliotheken.',
    },
    games,
  };
}

function scanEpic(env, regError) {
  const manifestDirs = [path.join(env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests')];
  const foundDirs = manifestDirs.filter((d) => safeStat(d) && safeStat(d).isDirectory());
  const games = [];
  for (const dir of foundDirs) {
    for (const entry of readDirSafe(dir)) {
      if (!entry.isFile() || !/\.item$/i.test(entry.name)) continue;
      const parsed = parseEpicManifest(readTextSafe(path.join(dir, entry.name)) || '');
      if (!parsed) continue;
      let exePath = parsed.exePath;
      if (!exePath || !safeStat(exePath)) exePath = findGameExe(parsed.installLocation, parsed.name);
      pushGame(games, {
        platform: 'epic',
        platformLabel: 'Epic Games',
        appId: parsed.appId,
        name: parsed.name,
        installPath: normPath(parsed.installLocation),
        exePath: exePath ? normPath(exePath) : null,
        sizeBytes: parsed.sizeBytes,
      });
    }
  }
  return {
    launcher: {
      id: 'epic',
      label: 'Epic Games',
      found: foundDirs.length > 0,
      count: games.length,
      note: foundDirs.length ? (games.length ? 'Manifeste gelesen.' : 'Epic-Manifestordner leer.') : 'Epic-Manifestordner nicht gefunden.',
    },
    games,
  };
}

function scanGog(reg) {
  const entries = toArray(reg.gog).filter((e) => e && e.dir);
  const games = [];
  const seen = new Set();
  for (const e of entries) {
    const dir = normPath(e.dir);
    const k = pathKey(dir);
    if (seen.has(k)) continue;
    seen.add(k);
    const name = String(e.name || path.basename(dir)).trim();
    const exe = findGameExe(dir, name);
    pushGame(games, {
      platform: 'gog',
      platformLabel: 'GOG',
      appId: e.appId || null,
      name,
      installPath: dir,
      exePath: exe ? normPath(exe) : null,
      sizeBytes: null,
    });
  }
  return {
    launcher: {
      id: 'gog',
      label: 'GOG',
      found: entries.length > 0,
      count: games.length,
      note: entries.length ? 'Registry-Einträge gelesen.' : 'Keine GOG-Registry-Einträge gefunden.',
    },
    games,
  };
}

function scanRegistryFolderLauncher(reg, key, cfg) {
  const entries = toArray(reg[key]).filter((e) => e && e.dir);
  const games = [];
  const seen = new Set();
  for (const e of entries) {
    const dir = normPath(e.dir);
    const k = pathKey(dir);
    if (seen.has(k)) continue;
    seen.add(k);
    const name = String(e.name || path.basename(dir)).trim();
    if (!name) continue;
    const exe = findGameExe(dir, name);
    pushGame(games, {
      platform: cfg.platform,
      platformLabel: cfg.label,
      appId: e.appId || null,
      name,
      installPath: dir,
      exePath: exe ? normPath(exe) : null,
      sizeBytes: null,
      source: cfg.source,
    });
  }
  // Zusätzliche bekannte Standardordner (best effort)
  for (const base of cfg.folders || []) {
    const st = safeStat(base);
    if (!st || !st.isDirectory()) continue;
    for (const entry of readDirSafe(base)) {
      if (!entry.isDirectory()) continue;
      const dir = normPath(path.join(base, entry.name));
      const k = pathKey(dir);
      if (seen.has(k)) continue;
      const exe = findGameExe(dir, entry.name);
      if (!exe) continue;
      seen.add(k);
      pushGame(games, {
        platform: cfg.platform,
        platformLabel: cfg.label,
        appId: null,
        name: entry.name,
        installPath: dir,
        exePath: normPath(exe),
        sizeBytes: null,
        source: `${cfg.source} (Ordner)`,
      });
    }
  }
  return {
    launcher: {
      id: cfg.platform,
      label: cfg.label,
      found: games.length > 0 || entries.length > 0,
      count: games.length,
      note: games.length ? cfg.note : `${cfg.label} nicht gefunden oder keine Spiele erkannt.`,
    },
    games,
  };
}

function scanXbox(env) {
  const games = [];
  const seen = new Set();
  let foundDir = false;
  for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('')) {
    const base = `${letter}:\\XboxGames`;
    const st = safeStat(base);
    if (!st || !st.isDirectory()) continue;
    foundDir = true;
    for (const entry of readDirSafe(base)) {
      if (!entry.isDirectory()) continue;
      const gameRoot = path.join(base, entry.name);
      const probe = path.join(gameRoot, 'Content');
      const stProbe = safeStat(probe);
      const searchRoot = stProbe && stProbe.isDirectory() ? probe : gameRoot;
      const key = pathKey(searchRoot);
      if (seen.has(key)) continue;
      const exe = findGameExe(searchRoot, entry.name);
      if (!exe) continue;
      seen.add(key);
      pushGame(games, {
        platform: 'xbox',
        platformLabel: 'Xbox',
        appId: null,
        name: entry.name,
        installPath: normPath(searchRoot),
        exePath: normPath(exe),
        sizeBytes: null,
        source: 'xbox-folder',
      });
    }
  }
  return {
    launcher: {
      id: 'xbox',
      label: 'Xbox',
      found: foundDir,
      count: games.length,
      note: foundDir ? 'Ordnererkennung (XboxGames); keine Xbox-App-Metadaten gelesen.' : 'Kein XboxGames-Ordner gefunden.',
    },
    games,
  };
}

function scanRiot(env) {
  const bases = [];
  for (const root of [env.SystemDrive || 'C:', 'C:', 'D:']) bases.push(path.join(`${root}\\`, 'Riot Games'));
  const games = [];
  const seenBase = new Set();
  for (const base of bases) {
    const k = pathKey(base);
    if (seenBase.has(k)) continue;
    seenBase.add(k);
    const st = safeStat(base);
    if (!st || !st.isDirectory()) continue;
    for (const entry of readDirSafe(base)) {
      if (!entry.isDirectory()) continue;
      const dir = normPath(path.join(base, entry.name));
      const exe = findGameExe(dir, entry.name);
      if (!exe) continue;
      pushGame(games, {
        platform: 'riot',
        platformLabel: 'Riot Games',
        appId: null,
        name: entry.name,
        installPath: dir,
        exePath: normPath(exe),
        sizeBytes: null,
        source: 'riot-folder',
      });
    }
  }
  return {
    launcher: {
      id: 'riot',
      label: 'Riot Games',
      found: games.length > 0,
      count: games.length,
      note: games.length ? 'Ordnererkennung unter Riot Games.' : 'Keine Riot-Games-Installation gefunden.',
    },
    games,
  };
}

function mergeScannedGames(games) {
  const out = [];
  const seenExe = new Set();
  const seenId = new Set();
  for (const g of games) {
    const exeKey = g.exePath ? pathKey(g.exePath) : '';
    if (exeKey && seenExe.has(exeKey)) continue;
    if (seenId.has(g.id)) continue;
    if (exeKey) seenExe.add(exeKey);
    seenId.add(g.id);
    out.push(g);
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'de', { sensitivity: 'base' }));
}

async function scanGames(deps = {}) {
  const started = Date.now();
  const env = deps.env || process.env;
  const runPS = deps.runPowerShellJson || require('./gaming-core.cjs').runPowerShellJson;
  let reg = {};
  let regError = null;
  try {
    const res = await runPS(REG_SCRIPT, { timeoutMs: 15000 });
    if (res && res.ok && res.value) {
      reg = Array.isArray(res.value) ? res.value[0] || {} : res.value;
    } else {
      regError = (res && res.error) || 'Registry-Abfrage fehlgeschlagen.';
    }
  } catch (e) {
    regError = String((e && e.message) || e);
  }
  const results = [];
  const errors = [];
  const tasks = [
    ['steam', () => scanSteam(reg, env)],
    ['epic', () => scanEpic(env, regError)],
    ['gog', () => scanGog(reg)],
    [
      'ubisoft',
      () =>
        scanRegistryFolderLauncher(reg, 'ubisoft', {
          platform: 'ubisoft',
          label: 'Ubisoft Connect',
          source: 'ubisoft-registry',
          note: 'Registry-Einträge/Ordner gelesen.',
          folders: [path.join(env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Ubisoft', 'Ubisoft Game Launcher', 'games')],
        }),
    ],
    [
      'ea',
      () =>
        scanRegistryFolderLauncher(reg, 'ea', {
          platform: 'ea',
          label: 'EA App',
          source: 'ea-registry',
          note: 'Registry-Einträge/Ordner gelesen.',
          folders: [path.join(env.ProgramFiles || 'C:\\Program Files', 'EA Games')],
        }),
    ],
    [
      'battlenet',
      () =>
        scanRegistryFolderLauncher(reg, 'bnet', {
          platform: 'battlenet',
          label: 'Battle.net',
          source: 'battlenet-registry',
          note: 'Best-Effort über Deinstallations-Einträge (Blizzard/Activision).',
          folders: [],
        }),
    ],
    ['xbox', () => scanXbox(env)],
    ['riot', () => scanRiot(env)],
  ];
  for (const [id, fn] of tasks) {
    try {
      results.push(fn());
    } catch (e) {
      errors.push(`${id}: ${String((e && e.message) || e)}`);
      results.push({ launcher: { id, label: id, found: false, count: 0, note: 'Fehler beim Lesen.' }, games: [] });
    }
  }
  const launchers = results.map((r) => r.launcher);
  if (regError) errors.push(`Registry: ${regError}`);
  const merged = mergeScannedGames(results.flatMap((r) => r.games));
  return {
    games: merged,
    launchers,
    scannedAt: Date.now(),
    durationMs: Date.now() - started,
    errors,
  };
}

module.exports = {
  parseSteamLibraryFolders,
  parseSteamAppManifest,
  parseEpicManifest,
  findGameExe,
  exeScore,
  mergeScannedGames,
  scanGames,
  normPath,
  pathKey,
  readDirSafe,
  readTextSafe,
  safeStat,
};
