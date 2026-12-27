'use strict';
/**
 * PC-Scan für „Spiele & Programme“: findet installierte Programme und Spiele, damit sie im
 * Launcher gestartet werden können.
 *
 * Quellen: Startmenü-Verknüpfungen (Benutzer + alle Benutzer), Desktop-Verknüpfungen,
 * Windows-Installationsinformationen (Registry, nur Programme mit Anzeigename und Icon-Pfad),
 * optional zusätzliche Ordner.
 *
 * Sicherheitsregeln:
 *  - Es wird nur gelesen; nichts wird gelöscht, verschoben, überschrieben oder gestartet.
 *  - Keine EXE wird ausgeführt; die Verknüpfungen werden nur über die Windows-Shell gelesen.
 *  - Deinstallations-, Setup- und Hilfsprogramme sowie Windows-Bordprogramme werden gefiltert.
 *  - Übernommen wird nur auf ausdrückliche Bestätigung des Nutzers.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const isWin = process.platform === 'win32';
const MAX_FOLDER_FILES = 1500;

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
    if (!parsed) return [];
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

/* ------------------------- reine Filter- und Hilfsfunktionen ------------------------- */

/** Dateinamen, die nie als startbares Programm oder Spiel gelten. */
const SKIP_NAME =
  /^(unins\d*|uninstall|uninst|setup|install|installer|update|updater|upgrade|repair|modify|remove|autorun|restore|readme|help|crash|werfault|elevate|squirrel|createinstallmedia|vc_?redist|xnafx|directx|dxsetup|dotnet|oalinst|vcredist|ndp\d|chrome_proxy|ehtray|rundll32|msiexec)/i;

const SKIP_SUFFIX = /\.(msi|msp|msc|cpl|bat|cmd|ps1|vbs|js|reg|url|txt|chm|pdf|html?)$/i;

/** Pfad-Fragmente von Deinstallern, Updatern, Hilfsprogrammen und Windows-Bordwerkzeugen. */
const SKIP_PATH_RE = new RegExp(
  [
    '\\\\uninstall', '\\\\update', '\\\\updater', '\\\\setup', '\\\\install', '\\\\repair', '\\\\modify', '\\\\remove',
    '\\\\firefox', '\\\\Microsoft Silverlight', '\\\\Windows Installer', '\\\\Windows NT', '\\\\Windows Media Player',
    '\\\\Xbox Game Bar', '\\\\Internet Explorer', '\\\\Microsoft Edge WebView', '\\\\Accessibility', '\\\\Python\\d',
    '\\\\Node\\.js', '\\\\Razer\\\\RzAppEngine', '\\\\LGHUB\\\\system_tray', '\\\\tmfwupdater', '\\\\App Certification Kit',
    '\\\\NVIDIA Corporation\\\\NVIDIA App\\\\CEF', '\\\\VideoLAN\\\\.*skinned',
  ].join('|'),
  'i',
);

/** Helper-/Deinstaller-EXEs, die als Verknüpfungsziel nie ein Programmstart sind. */
const SKIP_EXE = /^(unins\d*|uninstall\w*|update|updater|setup|installer|squirrel|crashpad_handler|crashreporter|elevate|squirrel\.exe|chrome_proxy|ehtray|rundll32|msiexec|launcherpatcher|tmstart(fu)?w|tmstartwuw)$/i;

const SKIP_PATH =
  /(\\uninstall|\\update|\\setup|\\install|\\repair|\\modify|\\remove|\\firefox|\\Microsoft Silverlight|\\Windows Installer|\\Windows NT|\\Windows Media Player|\\Xbox Game Bar|\\Internet Explorer|\\Microsoft Edge WebView|\\Accessibility|\\Python \\d|\\Node\\.js)/i;

const NOISE_SUFFIX =
  /\s*[-–(]\s*(uninstall|deinstall\w*|update|updater|setup|installer|readme|help|crash report(er)?|website|documentation|manual|repair|modify|remove|support|reset preferences.*|skinned|safe mode)\s*\)?\s*$/i;

const SKIP_PUBLISHER =
  /^(microsoft corporation|microsoft|apple inc\.?|google llc|mozilla|nvidia corporation|advanced micro devices.*|realtek.*|intel corporation|dell.*|hp inc\.?|lenovo.*|asus.*|msi|wacom.*|python software foundation|node\.js foundation)$/i;

const WIN_TOOLS =
  /^(notepad|calc|cmd|control|explorer|write|charmap|mstsc|taskmgr|regedit|msconfig|magnify|osk|snippingtool|mspaint|wordpad|powershell|pwsh|wsl|wt|dwm|logonui|winver|dxdiag|cleanmgr|dfrgui|systeminfo|resmon|perfmon|certmgr|compmgmt|devmgmt|diskmgmt|eventvwr|gpedit|services|tasklist|whoami|ipconfig|ping|tracert|nslookup|netstat)$/i;

function normPath(p) {
  return String(p || '')
    .trim()
    .replace(/^"|"$/g, '')
    .replace(/\//g, '\\')
    .toLowerCase();
}

function stripShellIcon(raw) {
  // Registry: „"C:\\Program Files\\App\\app.exe",0“ oder „C:\\app.exe,0“ oder nur der Pfad.
  let s = String(raw || '').trim();
  if (!s) return '';
  const m = /^"([^"]+)"\s*(?:,\s*-?\d+)?$/.exec(s);
  if (m) return m[1].trim();
  // Komma-Suffix (Icon-Index) nur abschneiden, wenn danach keine weitere Pfadkomponente folgt.
  const idx = s.lastIndexOf(',');
  if (idx > 2 && /^\s*-?\d+\s*$/.test(s.slice(idx + 1))) s = s.slice(0, idx).trim();
  return s.replace(/^"|"$/g, '').trim();
}

/** Normalisiert einen Kandidaten aus Verknüpfung, Registry oder Ordner; null, wenn unbrauchbar. */
function normalizeCandidate(raw) {
  if (!raw || typeof raw !== 'object') return null;
  let target = String(raw.target || '').trim();
  if (!target) return null;
  // .lnk/.url als Ziel: nicht weiter auflösbar → überspringen (außer Startmenü-Verknüpfung selbst).
  if (/\.(lnk|url|msi|msc|cpl|ico|dll)$/i.test(target)) return null;
  if (!/\.exe$/i.test(target)) return null;
  if (!/^[a-z]:\\/i.test(target) && !/^\\\\/.test(target)) return null;
  const args = String(raw.args || '').replace(/\u0000/g, '').trim().slice(0, 500);
  const name = String(raw.name || '').replace(/\u0000/g, '').trim().slice(0, 120) || path.basename(target).replace(/\.exe$/i, '');
  // startlink: nur mit Argumenten startbarer Eintrag (z. B. Shell-Aktion „nur Quellordner öffnen“).
  const folder = String(raw.folder || '').trim().replace(/^\\+|\\+$/g, '').slice(0, 120);
  const kind = raw.kind === 'game' ? 'game' : 'program';
  return {
    name,
    target,
    args,
    kind,
    source: String(raw.source || 'scan'),
    folder,
    publisher: String(raw.publisher || '').trim().slice(0, 120),
  };
}

function isNoiseName(name) {
  const base = String(name || '').trim();
  if (!base) return true;
  if (SKIP_NAME.test(base)) return true;
  if (NOISE_SUFFIX.test(base)) return true;
  return false;
}

/** Entscheidet, ob ein Kandidat als startbares Spiel/Programm angeboten wird. */
function describeKind(candidate) {
  const target = String((candidate && candidate.target) || '').toLowerCase();
  const name = String((candidate && candidate.name) || '').trim();
  const folder = String((candidate && candidate.folder) || '').toLowerCase();
  const publisher = String((candidate && candidate.publisher) || '').trim();
  const base = path.basename(target).replace(/\.exe$/i, '');
  if (SKIP_EXE.test(base)) return null;
  if (WIN_TOOLS.test(base)) return null;
  if (SKIP_PUBLISHER.test(publisher)) return null;
  if (SKIP_SUFFIX.test(target)) return null;
  if (SKIP_PATH_RE.test(target) || SKIP_PATH_RE.test(folder)) return null;
  // Windows-Systemordner und Startmenü-Dienste (Systemsteuerung, PowerShell, Coding-Shells) nie anbieten.
  if (/(^|\\)(windows|winsxs|system32|syswow64|systemapps|packages)\\/i.test(target)) return null;
  if (/(\\|^)(programs\\startup|start menu\\programs\\startup)(\\|$)/i.test(target)) return null;
  if (/^(control|explorer|powershell|pwsh|wscript|cscript)$/i.test(base)) return null;
  if (isNoiseName(name) || isNoiseName(base)) return null;
  if (/^windows software development kit/i.test(name)) return null;
  if (/^microsoft edge(\s|$)/i.test(name)) return null;
  // „Systemsteuerungs-Applets“ (z. B. Thrustmaster tmjoycpl) sind keine Programme zum Starten.
  if (/^(systemsteuerung|control panel)$/i.test(name)) return null;
  const gameHint =
    candidate.kind === 'game' ||
    /steam|epic games|gog|ubisoft|battle\.net|riot|game|spiel|xbox|ea app|origin|rockstar/.test(
      `${name} ${target} ${folder} ${publisher}`.toLowerCase(),
    );
  return {
    kind: gameHint ? 'game' : 'program',
    name,
    target: String(candidate.target),
    args: String(candidate.args || ''),
    folder: String(candidate.folder || ''),
    publisher,
    source: String(candidate.source || 'scan'),
  };
}

/** Entfernt Duplikate (gleicher EXE-Pfad, ohne Argumente) und begrenzt die Liste. */
function dedupeCandidates(entries, limit = 400) {
  const seen = new Set();
  const out = [];
  for (const e of entries || []) {
    if (!e || !e.target) continue;
    const key = (normPath(e.target) + '|' + String(e.args || '').trim().toLowerCase()).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
    if (out.length >= limit) break;
  }
  return out;
}

/** Vergleich für die Übernahme in „Spiele & Programme“: schon vorhanden? */
function findExisting(items, candidate) {
  if (!candidate || !candidate.target) return null;
  const t = normPath(candidate.target);
  const args = String(candidate.args || '').trim().toLowerCase();
  return (
    (items || []).find(
      (it) =>
        it &&
        normPath(it.path) === t &&
        String(it.args || '').trim().toLowerCase() === args,
    ) || null
  );
}

/** Filtert eine rohe Kandidatenliste (z. B. aus Tests oder von außen) zu startbaren Einträgen. */
function filterCandidates(rawEntries, limit = 400) {
  const out = [];
  for (const raw of rawEntries || []) {
    const norm = normalizeCandidate(raw);
    if (!norm) continue;
    const desc = describeKind(norm);
    if (desc) out.push(desc);
  }
  return dedupeCandidates(out, limit);
}

/** Startordner, die auf Spiele bzw. Spiele-Launcher hindeuten. */
const GAME_FOLDER = /steam|epic games|xboxgames|gog|ubisoft|battle\.net|riot|overwolf|rockstar|games|spiele/i;

/* ------------------------- PC-Scan (Windows) ------------------------- */

function startMenuDirs() {
  const dirs = [];
  if (process.env.APPDATA) dirs.push(path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
  if (process.env.PROGRAMDATA) dirs.push(path.join(process.env.PROGRAMDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'));
  if (process.env.USERPROFILE) dirs.push(path.join(process.env.USERPROFILE, 'Desktop'));
  if (process.env.PUBLIC) dirs.push(path.join(process.env.PUBLIC, 'Desktop'));
  return dirs.filter((d) => fs.existsSync(d));
}

/** Datei-Stamm, z. B. „Steam“ aus „…\Steam\steam.exe“, zur Anzeige der Kategorie. */
function folderFor(filePath) {
  try {
    return path.basename(path.dirname(String(filePath || '')));
  } catch {
    return '';
  }
}

function readShortcuts(dirs) {
  if (!isWin || !dirs.length) return [];
  const script =
    "$ErrorActionPreference='SilentlyContinue'; $sh=New-Object -ComObject WScript.Shell; $out=@(); " +
    `foreach($d in @(${dirs.map(psQuote).join(',')})){ ` +
    "Get-ChildItem -LiteralPath $d -Recurse -Filter '*.lnk' -ErrorAction SilentlyContinue | Select-Object -First 1500 | ForEach-Object { " +
    "$s=$sh.CreateShortcut($_.FullName); $out += [pscustomobject]@{ lnk=$_.FullName; target=$s.TargetPath; args=$s.Arguments; name=$_.BaseName; folder=$d } } }; " +
    '$out | ConvertTo-Json -Compress';
  return parseJsonArray(powershell(script, 45000)).filter((x) => x && typeof x.lnk === 'string');
}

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

function scanFolder(folder) {
  const out = [];
  if (!folder || !isWin) return out;
  let exists = false;
  try {
    exists = fs.existsSync(folder) && fs.statSync(folder).isDirectory();
  } catch {
    exists = false;
  }
  if (!exists) return out;
  const stack = [{ dir: folder, depth: 0 }];
  let seen = 0;
  while (stack.length && seen < MAX_FOLDER_FILES) {
    const cur = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(cur.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (++seen > MAX_FOLDER_FILES) break;
      const p = path.join(cur.dir, e.name);
      if (e.isDirectory()) {
        if (cur.depth < 1 && !/^(node_modules|\.git|windows|system32|temp|tmp|cache)$/i.test(e.name)) {
          stack.push({ dir: p, depth: cur.depth + 1 });
        }
        continue;
      }
      if (e.isFile() && /\.exe$/i.test(e.name)) {
        out.push({ target: p, name: e.name.replace(/\.exe$/i, ''), source: 'Ordner', folder });
      }
    }
  }
  return out;
}

function rawToCandidate(r, source) {
  return normalizeCandidate({
    name: r.name,
    target: r.target,
    args: r.args,
    source,
    folder: r.folder ? path.basename(String(r.folder).replace(/[\\/]+$/, '')) : '',
    publisher: r.publisher,
    kind: r.kind,
  });
}

function scanApps(options = {}) {
  const started = Date.now();
  const errors = [];
  const raw = [];
  try {
    for (const s of readShortcuts(startMenuDirs())) {
      const isDesktop = /\\desktop$/i.test(String(s.folder || ''));
      // Startmenü: Name der Verknüpfung, Ordner für die Spiel-Erkennung; Desktop: nur die Quelle.
      const lnkDir = path.dirname(String(s.lnk || ''));
      const sub = lnkDir.startsWith(String(s.folder || '')) ? lnkDir.slice(String(s.folder || '').length) : '';
      raw.push({
        name: s.name,
        target: s.target,
        args: s.args,
        source: isDesktop ? 'Desktop-Verknüpfung' : 'Startmenü',
        folder: isDesktop ? '' : sub.replace(/^[\\/]+/, '').slice(0, 60),
      });
    }
  } catch (e) {
    errors.push('Startmenü/Verknüpfungen: ' + String((e && e.message) || e));
  }
  try {
    for (const r of readRegistry()) {
      const target = stripShellIcon(r.DisplayIcon);
      if (!target) continue;
      // Registry-Anzeigenamen tragen oft Benutzerkennung/NUL an; nur saubere Namen übernehmen.
      const disp = String(r.DisplayName || '').replace(/\u0000/g, '').replace(/\s+for\s+[\w.\-]+\s*$/i, '').trim();
      if (r.InstallLocation && /installer\.exe$/i.test(target) && !/\\(install|update)/i.test(target)) {
        // Installer-Pfad ohne echte Exe: Installationsordner anbieten (falls eine Haupt-EXE existiert).
        continue;
      }
      raw.push({
        name: disp,
        target,
        source: 'Windows-Registry',
        folder: r.InstallLocation ? path.basename(String(r.InstallLocation).replace(/[\\/]+$/, '')) : '',
        publisher: r.Publisher ? String(r.Publisher).trim() : '',
      });
    }
  } catch (e) {
    errors.push('Registry: ' + String((e && e.message) || e));
  }
  for (const folder of Array.isArray(options.folders) ? options.folders.slice(0, 10) : []) {
    for (const f of scanFolder(String(folder))) raw.push(f);
  }
  const filtered = filterCandidates(raw, 400);
  return {
    ok: true,
    startedAt: started,
    finishedAt: Date.now(),
    durationMs: Date.now() - started,
    count: filtered.length,
    rawCount: raw.length,
    apps: filtered,
    errors,
  };
}

module.exports = {
  SKIP_NAME,
  SKIP_PUBLISHER,
  WIN_TOOLS,
  normPath,
  stripShellIcon,
  normalizeCandidate,
  isNoiseName,
  describeKind,
  dedupeCandidates,
  findExisting,
  filterCandidates,
  scanApps,
};
