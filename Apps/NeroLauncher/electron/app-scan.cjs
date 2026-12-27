'use strict';
/**
 * PC-Scan für „Spiele & Programme“: findet installierte Programme und Spiele, damit sie im
 * Launcher gestartet werden können.
 *
 * Quellen: Startmenü- und Desktop-Verknüpfungen (.lnk, alle Benutzer) und Windows-
 * Installationsinformationen (Registry: Anzeigename + Icon-Pfad).
 *
 * Sicherheitsregeln:
 *  - Es wird nur gelesen; nichts wird gelöscht, verschoben, überschrieben oder gestartet.
 *  - Keine EXE wird ausgeführt; Verknüpfungen werden nur über die Windows-Shell gelesen.
 *  - Deinstaller, Setup-/Update-Hilfsprogramme und Windows-Bordwerkzeuge werden gefiltert.
 *  - Übernommen wird nur auf ausdrückliche Bestätigung des Nutzers.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const isWin = process.platform === 'win32';
const LIMIT = 400;

/* ------------------------- Filterregeln ------------------------- */

/** Namen, die nie ein Programmstart sind (Deinstaller, Setup, Hilfe, Redistributables). */
const NOISE_NAME =
  /^(unins\d*|uninstall|uninst|setup|install|installer|update|updater|upgrade|repair|modify|remove|autorun|restore|readme|help|crash|werfault|elevate|squirrel|createinstallmedia|vc_?redist|xnafx|directx|dxsetup|dotnet|oalinst|vcredist|ndp\d|chrome_proxy|ehtray|rundll32|msiexec)/i;

/** Zusätze am Namen („… – Update“, „… (Safe Mode)“). */
const NOISE_SUFFIX =
  /\s*[-–(]\s*(uninstall|deinstall\w*|update|updater|setup|installer|readme|help|crash report(er)?|website|documentation|manual|repair|modify|remove|support|reset preferences.*|skinned|safe mode)\s*\)?\s*$/i;

/** EXE-Dateinamen von Hilfsprogrammen und Launcher-Aktualisierern. */
const SKIP_EXE =
  /^(unins\d*|uninstall\w*|setup\w*|installer\w*|update|updater|squirrel|crashpad_handler|crashreporter|elevate|chrome_proxy|ehtray|rundll32|msiexec|launcherpatcher|tmstart(fu)?w|tmstartwuw)$/i;

/** Windows-Bordwerkzeuge, die kein „Programm“ im Sinne der Liste sind. */
const WIN_TOOLS =
  /^(notepad|calc|cmd|control|explorer|write|charmap|mstsc|taskmgr|regedit|msconfig|magnify|osk|snippingtool|mspaint|wordpad|powershell|pwsh|wsl|wt|dwm|logonui|winver|dxdiag|cleanmgr|dfrgui|systeminfo|resmon|perfmon|certmgr|compmgmt|devmgmt|diskmgmt|eventvwr|gpedit|services|tasklist|whoami|ipconfig|ping|tracert|nslookup|netstat|wscript|cscript)$/i;

/** Pfade von Updatern, Hilfsprogrammen und Windows-Bordwerkzeugen (wird gegen Ziel und Ordner geprüft). */
const SKIP_PATH_RE = new RegExp(
  [
    '\\\\uninstall', '\\\\update', '\\\\updater', '\\\\setup', '\\\\install', '\\\\repair', '\\\\modify', '\\\\remove',
    '\\\\firefox', '\\\\firefox.exe', '\\\\microsoft silverlight', '\\\\windows installer', '\\\\windows nt', '\\\\windows media player',
    '\\\\xbox game bar', '\\\\internet explorer', '\\\\microsoft edge webview', '\\\\accessibility', '\\\\python\\d',
    '\\\\node\\.js', '\\\\razer\\\\rzappengine', '\\\\lghub\\\\system_tray', '\\\\tmfwupdater', '\\\\app certification kit',
    '\\\\nvidia corporation\\\\nvidia app\\\\cef', '\\\\videolan\\\\.*skinned',
  ].join('|'),
  'i',
);

/** Systemordner von Windows, Dienste und Startmenü-Dateien werden nie angeboten. */
const SKIP_SYSTEM_RE = /(^|\\)(windows|winsxs|system32|syswow64|systemapps|packages)\\|\\(programs|start menu\\programs)\\startup(\\|$)/i;

/** Hersteller, deren Programme keine Spiele/Anwendungen zum Starten sind. */
const SKIP_PUBLISHER =
  /^(microsoft corporation|microsoft|apple inc\.?|google llc|mozilla|nvidia corporation|advanced micro devices.*|realtek.*|intel corporation|dell.*|hp inc\.?|lenovo.*|asus.*|msi|wacom.*|python software foundation|node\.js foundation)$/i;

/** Namen, die als Registry-Eintrag von Systemwerkzeugen nie ein Programm sind. */
const SKIP_DISPLAY_NAME = /^(microsoft edge(\s|$)|windows software development kit|systemsteuerung|control panel)/i;

/** Hinweise auf Spiele in Name, Pfad, Ordner oder Hersteller. */
const GAME_HINT = /steam|epic games|gog|ubisoft|battle\.net|riot|overwolf|rockstar|xboxgames|game|spiel|xbox|ea app|origin|games/i;

/** Steam-Werkzeuge, die keine Spiele sind (Redistributables, Runtimes, VR). */
const STEAM_SKIP_IDS = new Set(['228980', '1070560', '1391110', '1628350', '2180100', '1887720', '250820']);
const STEAM_SKIP_NAME = /^(steamworks common redistributables|steam linux runtime|proton\b|steamvr\b|steam vr\b|steam link\b|steam controller\b)/i;

/* ------------------------- Hilfsfunktionen ------------------------- */

function normPath(p) {
  return String(p || '')
    .replace(/\u0000/g, '')
    .trim()
    .replace(/^"|"$/g, '')
    .replace(/\//g, '\\')
    .replace(/\\{2,}/g, '\\')
    .toLowerCase();
}

function keyOf(target, args) {
  return `${normPath(target)}|${String(args || '').trim().toLowerCase()}`;
}

function cleanText(value, max) {
  return String(value || '').replace(/\u0000/g, '').trim().slice(0, max);
}

/**
 * Registry: „"C:\\App\\app.exe",0“, „C:\\app.exe,12“ oder nur der Pfad.
 * Ein Komma-Suffix wird nur abgeschnitten, wenn danach nur eine Zahl steht.
 */
function stripShellIcon(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const quoted = /^"([^"]+)"\s*(?:,\s*-?\d+)?$/.exec(s);
  if (quoted) return quoted[1].trim();
  const idx = s.lastIndexOf(',');
  if (idx > 2 && /^\s*-?\d+\s*$/.test(s.slice(idx + 1))) return s.slice(0, idx).trim().replace(/^"|"$/g, '');
  return s.replace(/^"|"$/g, '').trim();
}

/** Prüft, ob ein Kandidat startbar ist, und leitet die Art (Spiel/Programm) ab. */
function classify(c) {
  const target = c.target.toLowerCase();
  const folder = c.folder.toLowerCase();
  const base = path.basename(target).replace(/\.exe$/, '');
  if (SKIP_EXE.test(base) || WIN_TOOLS.test(base)) return null;
  if (SKIP_PUBLISHER.test(c.publisher)) return null;
  if (SKIP_PATH_RE.test(target) || SKIP_PATH_RE.test(folder) || SKIP_SYSTEM_RE.test(target)) return null;
  if (NOISE_NAME.test(c.name) || NOISE_NAME.test(base)) return null;
  if (NOISE_SUFFIX.test(c.name) || NOISE_SUFFIX.test(base)) return null;
  if (SKIP_DISPLAY_NAME.test(c.name)) return null;
  const isGame = !!c.steamAppId || GAME_HINT.test(`${c.name} ${target} ${folder} ${c.publisher}`);
  return { ...c, kind: isGame ? 'game' : 'program' };
}

/** Normalisiert und prüft rohe Kandidaten (aus Verknüpfungen, Registry oder Tests). */
function filterCandidates(rawEntries, limit = LIMIT) {
  const seen = new Set();
  const out = [];
  for (const raw of rawEntries || []) {
    if (!raw || typeof raw !== 'object') continue;
    const target = String(raw.target || '').trim();
    if (!/^[a-z]:\\/i.test(target) && !/^\\\\/.test(target)) continue;
    if (!/\.exe$/i.test(target)) continue;
    const steamAppId = /^\d{1,10}$/.test(String(raw.steamAppId || '')) ? String(raw.steamAppId) : '';
    const installDir = cleanText(raw.installDir, 400);
    const candidate = classify({
      name: cleanText(raw.name, 120) || path.basename(target).replace(/\.exe$/i, ''),
      target,
      args: cleanText(raw.args, 500),
      source: cleanText(raw.source, 40) || 'scan',
      folder: cleanText(raw.folder, 120).replace(/^\\+|\\+$/g, ''),
      publisher: cleanText(raw.publisher, 120),
      ...(steamAppId ? { steamAppId } : {}),
      ...(steamAppId && installDir ? { installDir } : {}),
    });
    if (!candidate) continue;
    const key = keyOf(candidate.target, candidate.args);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(candidate);
    if (out.length >= limit) break;
  }
  return out;
}

/** Vergleich für die Übernahme: steht dieser Eintrag schon in „Spiele & Programme“? */
function findExisting(items, candidate) {
  if (!candidate || !candidate.target) return null;
  const key = keyOf(candidate.target, candidate.args);
  return (items || []).find((it) => it && keyOf(it.path, it.args) === key) || null;
}

/* ------------------------- Windows-Quellen ------------------------- */

function psQuote(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}

function powershell(script, timeout = 30000) {
  if (!isWin) return '';
  try {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], {
      encoding: 'utf8',
      windowsHide: true,
      timeout,
      maxBuffer: 16 * 1024 * 1024,
    });
    return String(r.stdout || '').trim();
  } catch {
    return '';
  }
}

function parseJsonArray(out) {
  if (!out) return [];
  try {
    const parsed = JSON.parse(out);
    return parsed ? (Array.isArray(parsed) ? parsed : [parsed]) : [];
  } catch {
    return [];
  }
}

function shortcutDirs() {
  const env = process.env;
  return [
    env.APPDATA && path.join(env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    env.PROGRAMDATA && path.join(env.PROGRAMDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    env.USERPROFILE && path.join(env.USERPROFILE, 'Desktop'),
    env.PUBLIC && path.join(env.PUBLIC, 'Desktop'),
  ].filter((d) => d && fs.existsSync(d));
}

/** Liest die .lnk-Verknüpfungen der Startmenü- und Desktop-Ordner (inkl. Unterordner). */
function readShortcuts(dirs) {
  if (!isWin || !dirs.length) return [];
  const script =
    "$ErrorActionPreference='SilentlyContinue'; $sh=New-Object -ComObject WScript.Shell; $out=@(); " +
    `Get-ChildItem -LiteralPath @(${dirs.map(psQuote).join(',')}) -Recurse -Filter '*.lnk' -ErrorAction SilentlyContinue | ` +
    'Select-Object -First 1500 | ForEach-Object { ' +
    "$s=$sh.CreateShortcut($_.FullName); $out += [pscustomobject]@{ lnk=$_.FullName; target=$s.TargetPath; args=$s.Arguments; name=$_.BaseName } }; " +
    '$out | ConvertTo-Json -Compress';
  return parseJsonArray(powershell(script, 45000)).filter((x) => x && typeof x.lnk === 'string');
}

/** Steam-Bibliotheksordner aus libraryfolders.vdf („path“ oder alte Form „1“) plus Steam-Ordner selbst. */
function steamLibraryDirs(vdfText, steamRoot) {
  const out = [];
  const add = (value) => {
    if (!value) return;
    const dir = String(value).replace(/\\\\/g, '\\').replace(/\//g, '\\').trim().replace(/\\+$/, '');
    if (!/^[a-z]:\\/i.test(dir) && !/^\\\\/.test(dir)) return;
    if (out.some((x) => x.toLowerCase() === dir.toLowerCase())) return;
    out.push(dir);
  };
  add(steamRoot);
  for (const m of String(vdfText || '').matchAll(/"(path|\d+)"\s+"([^"]+)"/gi)) add(m[2]);
  return out;
}

/** Liest ein Steam-App-Manifest (appmanifest_*.acf): App-ID, Name und Installationsordner. */
function parseSteamManifest(text) {
  const fields = {};
  for (const m of String(text || '').matchAll(/^\s*"([A-Za-z0-9_]+)"\s+"([^"]*)"/gm)) {
    const k = m[1].toLowerCase();
    if (!(k in fields)) fields[k] = m[2];
  }
  const appId = /^\d{1,10}$/.test(fields.appid || '') ? fields.appid : '';
  const name = cleanText((fields.name || '').replace(/\\\\/g, '\\'), 120);
  const installDir = (fields.installdir || '').replace(/\\\\/g, '\\').trim();
  if (!appId || !name || !installDir) return null;
  return { appId, name, installDir };
}

/** Steam-Installationsordner aus der Registry (Benutzer- oder Systeminstallation). */
function readSteamRoot() {
  if (!isWin) return '';
  const out = powershell(
    "$ErrorActionPreference='SilentlyContinue'; " +
    "$a=(Get-ItemProperty 'HKCU:\\Software\\Valve\\Steam' -ErrorAction SilentlyContinue).SteamPath; " +
    "$b=(Get-ItemProperty 'HKLM:\\SOFTWARE\\WOW6432Node\\Valve\\Steam' -ErrorAction SilentlyContinue).InstallPath; " +
    'if($a){$a}; if($b -and $b -ne $a){$b}',
    10000,
  );
  for (const line of out.split(/\r?\n/)) {
    const p = line.trim().replace(/\//g, '\\').replace(/\\+$/, '');
    if (/^[a-z]:\\/i.test(p)) return p;
  }
  return '';
}

/** Steam-Spiele aus allen Bibliotheken (Ziel: steam.exe mit „-applaunch <App-ID>“). */
function readSteamGames(root) {
  if (!root) return [];
  const steamExe = path.join(root, 'steam.exe');
  let steamExists = false;
  try {
    steamExists = fs.statSync(steamExe).isFile();
  } catch {
    steamExists = false;
  }
  if (!steamExists) return [];
  let vdf = '';
  for (const rel of ['steamapps/libraryfolders.vdf', 'config/libraryfolders.vdf']) {
    try {
      vdf = fs.readFileSync(path.join(root, rel), 'utf8');
      if (vdf) break;
    } catch {
      /* nächste Datei versuchen */
    }
  }
  const out = [];
  for (const lib of steamLibraryDirs(vdf, root)) {
    const appsDir = path.join(lib, 'steamapps');
    let files = [];
    try {
      files = fs.readdirSync(appsDir).filter((f) => /^appmanifest_\d+\.acf$/i.test(f));
    } catch {
      continue;
    }
    for (const file of files) {
      let text = '';
      try {
        text = fs.readFileSync(path.join(appsDir, file), 'utf8');
      } catch {
        continue;
      }
      const m = parseSteamManifest(text);
      if (!m || STEAM_SKIP_IDS.has(m.appId) || STEAM_SKIP_NAME.test(m.name)) continue;
      const installDir = path.join(appsDir, 'common', m.installDir);
      try {
        if (!fs.statSync(installDir).isDirectory()) continue;
      } catch {
        continue;
      }
      out.push({
        name: m.name,
        target: steamExe,
        args: `-applaunch ${m.appId}`,
        source: 'Steam',
        folder: 'Steam',
        publisher: 'Steam',
        steamAppId: m.appId,
        installDir,
      });
      if (out.length >= LIMIT) return out;
    }
  }
  return out;
}

/** Programme aus Windows-Installationsinformationen (Registry). */
function readRegistry() {
  if (!isWin) return [];
  const script =
    "$ErrorActionPreference='SilentlyContinue'; " +
    "$p=@('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'," +
    "'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'," +
    "'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'); " +
    "Get-ItemProperty $p | Where-Object { $_.DisplayName -and $_.DisplayIcon -and -not $_.SystemComponent } | " +
    'Select-Object DisplayName,DisplayIcon,Publisher,InstallLocation | ConvertTo-Json -Compress';
  return parseJsonArray(powershell(script, 30000)).filter((x) => x && x.DisplayName);
}

function dirName(p) {
  return p ? path.basename(String(p).replace(/[\\/]+$/, '')) : '';
}

/* ------------------------- Scan ------------------------- */

function scanApps() {
  const started = Date.now();
  const errors = [];
  const raw = [];
  try {
    const dirs = shortcutDirs();
    for (const s of readShortcuts(dirs)) {
      const root = dirs.find((d) => String(s.lnk).toLowerCase().startsWith(d.toLowerCase() + '\\')) || '';
      const isDesktop = /\\desktop$/i.test(root);
      // Startmenü: Unterordner für die Spiel-Erkennung (z. B. „Games“); Desktop: nur die Quelle.
      const sub = isDesktop ? '' : path.dirname(String(s.lnk)).slice(root.length).replace(/^[\\/]+/, '');
      raw.push({
        name: s.name,
        target: s.target,
        args: s.args,
        source: isDesktop ? 'Desktop-Verknüpfung' : 'Startmenü',
        folder: sub.slice(0, 60),
      });
    }
  } catch (e) {
    errors.push('Startmenü/Verknüpfungen: ' + String((e && e.message) || e));
  }
  try {
    for (const r of readRegistry()) {
      const target = stripShellIcon(r.DisplayIcon);
      if (!target) continue;
      raw.push({
        // Registry-Anzeigenamen tragen oft den Benutzernamen an („… for name“); der bleibt weg.
        name: cleanText(r.DisplayName, 160).replace(/\s+for\s+[\w.\-]+\s*$/i, ''),
        target,
        source: 'Windows-Registry',
        folder: dirName(r.InstallLocation),
        publisher: cleanText(r.Publisher, 120),
      });
    }
  } catch (e) {
    errors.push('Registry: ' + String((e && e.message) || e));
  }
  try {
    const steamRoot = readSteamRoot();
    if (steamRoot) raw.push(...readSteamGames(steamRoot));
  } catch (e) {
    errors.push('Steam: ' + String((e && e.message) || e));
  }
  const apps = filterCandidates(raw);
  return { ok: true, durationMs: Date.now() - started, count: apps.length, apps, errors };
}

module.exports = {
  NOISE_NAME,
  NOISE_SUFFIX,
  SKIP_EXE,
  WIN_TOOLS,
  SKIP_PUBLISHER,
  normPath,
  keyOf,
  stripShellIcon,
  classify,
  filterCandidates,
  findExisting,
  steamLibraryDirs,
  parseSteamManifest,
  readSteamGames,
  scanApps,
};
