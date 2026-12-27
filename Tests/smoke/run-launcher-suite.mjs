// Führt den vollständigen Launcher-Integrationstest aus und räumt danach alle Testreste auf.
//
// Aufruf:
//   node Tests/smoke/run-launcher-suite.mjs [--exe <NeroLauncher.exe>] [--apps a,b,c] [--keep]
//
// Ablauf:
//   1. Zustand vor dem Test erfassen (installierte Programme, AppData-Schnappschuss, Backups)
//   2. Testumgebung vorbereiten (Suchdateien, Test-Programm-Kopie, Test-Skript mit Konfiguration)
//   3. Verpackten Launcher unsichtbar starten; das Test-Skript prüft im Renderer über die echte IPC:
//      Installation/Start/Schließen/Deinstallation, Pfadwahl, Backup/Wiederherstellen, Dateisuche,
//      Spiele-&-Programme-Verwaltung
//   4. In jedem Fall aufräumen: Testprozesse beenden, Testdateien löschen, Backup-ZIPs entfernen,
//      AppData zurückspielen, Programme auf den Ausgangszustand bringen (vorher installierte
//      Programme wie NeroPrint werden wiederhergestellt, alle übrigen Testinstallationen entfernt)
//   5. Ergebnis nach Tests/smoke/launcher-suite-result.json schreiben, Exit-Code 0 nur bei Erfolg
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const smokeDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(smokeDir, '..', '..');
const args = process.argv.slice(2);
const argValue = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};

const launcherExe = argValue('--exe')
  ? path.resolve(argValue('--exe'))
  : path.join(root, 'Apps', 'NeroLauncher', 'release', 'win-unpacked', 'NeroLauncher.exe');
const keepFixtures = args.includes('--keep');
const manifest = require(path.join(root, 'Apps', 'NeroLauncher', 'electron', 'apps.cjs'));

const ENV = process.env;
const RELEASES_WIN = path.join(root, 'Releases', 'Windows');
const APPDATA_DIR = path.join(ENV.APPDATA, 'NeroEcosystem');
const LOCAL_PROGRAMS = path.join(ENV.LOCALAPPDATA, 'Programs');
const TMP_ROOT = path.join(os.tmpdir(), 'nero-launcher-suite');
const DATA_SNAPSHOT = path.join(TMP_ROOT, 'appdata-snapshot');
const RESULT_FILE = path.join(smokeDir, 'launcher-suite-result.json');

function psQuote(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}

function runPowerShell(script, timeout = 300000) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    timeout,
  });
  return { stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim(), status: r.status };
}

function folderPath(kind, fallback) {
  try {
    const r = runPowerShell(`[Environment]::GetFolderPath('${kind}')`, 15000);
    if (r.stdout && fs.existsSync(r.stdout)) return r.stdout;
  } catch {
    /* Fallback */
  }
  return fallback;
}

const DOCUMENTS = folderPath('MyDocuments', path.join(os.homedir(), 'Documents'));
const DESKTOP = folderPath('Desktop', path.join(os.homedir(), 'Desktop'));
const DOCS_ROOT = path.join(DOCUMENTS, 'NeroEcosystem');
const BACKUP_DIR = path.join(DOCS_ROOT, 'Backups');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

// Desktop-Verknüpfungen, die schon vor dem Test existierten (z. B. eigene portable NeroCut-Verknüpfung):
// Dateiname → Sicherungskopie. Sie werden vor dem Test gesichert und danach wiederhergestellt.
const preDesktopLinks = new Map();

function runWait(exePath, argList = [], timeout = 300000) {
  const argStr = argList.length ? ` -ArgumentList ${argList.map((a) => `'${a}'`).join(',')}` : '';
  const script = `$p = Start-Process -FilePath ${psQuote(exePath)}${argStr} -WindowStyle Hidden -PassThru -Wait; Write-Output ('NERO_EXIT=' + $p.ExitCode)`;
  const r = runPowerShell(script, timeout);
  const m = /NERO_EXIT=(-?\d+)/.exec(r.stdout);
  return m ? Number(m[1]) : null;
}

function killImage(imageName) {
  if (!imageName) return;
  spawnSync('taskkill', ['/IM', imageName, '/F', '/T'], { windowsHide: true, encoding: 'utf8' });
}

// Laufende Nero-Prozesse als "Name:PID" (für den Vorher/Nachher-Vergleich der Restprüfung).
function listNeroProcesses() {
  const out = runPowerShell(
    "Get-Process | Where-Object { $_.ProcessName -like 'Nero*' -or $_.ProcessName -eq 'NeroTestSpiel' } | ForEach-Object { $_.ProcessName + ':' + $_.Id }",
    15000,
  ).stdout;
  return out
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function registryNeroEntries() {
  const script =
    "$ErrorActionPreference='SilentlyContinue'; " +
    "Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' | " +
    "Where-Object { $_.DisplayName -like 'Nero*' } | Select-Object DisplayName,DisplayVersion,InstallLocation,UninstallString,PSChildName | ConvertTo-Json -Compress";
  const out = runPowerShell(script, 30000).stdout;
  if (!out) return [];
  try {
    const parsed = JSON.parse(out);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

function regFor(app) {
  const prefix = app.name.toLowerCase() + ' ';
  return registryNeroEntries().find((r) => {
    const dn = String(r.DisplayName || '').toLowerCase();
    return dn === app.name.toLowerCase() || dn.startsWith(prefix);
  });
}

function installDirOf(app) {
  return path.join(LOCAL_PROGRAMS, app.productName);
}

function exeOf(app) {
  return path.join(installDirOf(app), `${app.productName}.exe`);
}

function isInstalled(app) {
  if (fs.existsSync(exeOf(app))) return true;
  return !!regFor(app);
}

function uninstallerOf(app) {
  const local = path.join(installDirOf(app), `Uninstall ${app.productName}.exe`);
  if (fs.existsSync(local)) return local;
  const reg = regFor(app);
  if (reg && reg.UninstallString) {
    const m = /^"([^"]+\.exe)"/i.exec(reg.UninstallString) || /^(\S+\.exe)/i.exec(reg.UninstallString);
    if (m && fs.existsSync(m[1])) return m[1];
  }
  return null;
}

function forceCleanApp(app) {
  const images = [`${app.productName}.exe`];
  if (app.portable) images.push(app.portableExe || '', 'NeroCut.exe');
  for (const img of images) if (img) killImage(img);
  const dir = installDirOf(app);
  const un = uninstallerOf(app);
  if (un) runWait(un, ['/S'], 180000);
  // Auf das Verschwinden der EXE warten, dann Ordner entfernen
  for (let i = 0; i < 40 && fs.existsSync(exeOf(app)); i++) spawnSync('powershell.exe', ['-NoProfile', '-Command', 'Start-Sleep -Milliseconds 500'], { windowsHide: true });
  try {
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
  // Verwaiste Registry-Einträge dieses Programms entfernen
  const script =
    "$ErrorActionPreference='SilentlyContinue'; Get-ChildItem 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall' | ForEach-Object { $p = Get-ItemProperty $_.PSPath; " +
    `if ($p.DisplayName -like ${psQuote(app.name + '*')}) { Remove-Item $_.PSPath -Recurse -Force } }`;
  runPowerShell(script, 30000);
  for (const lnk of [`${app.productName}.lnk`, `${app.name}.lnk`]) {
    if (preDesktopLinks.has(lnk)) continue; // bestand schon vor dem Test → nicht anfassen
    try {
      fs.rmSync(path.join(DESKTOP, lnk), { force: true });
    } catch {
      /* ignore */
    }
  }
}

function listDirSafe(dir) {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

/* ---------------- 1) Ausgangszustand erfassen ---------------- */

if (!fs.existsSync(launcherExe)) {
  console.error(`[suite] Launcher nicht gefunden: ${launcherExe}`);
  process.exit(2);
}

const extraApps = argValue('--apps');
const allIds = extraApps
  ? extraApps.split(',').map((s) => s.trim()).filter(Boolean)
  : ['nerotabelle', 'neronotizen', 'neroslides', 'neroprint', 'nerocut', 'neroedit'].filter((id) => {
      const def = manifest.find((a) => a.id === id);
      if (!def) return false;
      if (def.portable) return !!def.portableExe && fs.existsSync(path.join(RELEASES_WIN, def.portableExe));
      return !!def.installer && fs.existsSync(path.join(RELEASES_WIN, def.installer));
    });
const testedApps = allIds.map((id) => manifest.find((a) => a.id === id)).filter(Boolean);
if (!testedApps.length) {
  console.error('[suite] Keine testbaren Apps gefunden.');
  process.exit(2);
}
log(`[suite] Launcher: ${launcherExe}`);
log(`[suite] Testprogramme: ${testedApps.map((a) => a.name).join(', ')}`);

/** Prüft, ob ein Ordner leer ist (auch verschachtelt nur leere Unterordner). */
function isDirEmptyRecursive(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const e of entries) {
    if (!e.isDirectory() || !isDirEmptyRecursive(path.join(dir, e.name))) return false;
  }
  return true;
}

const preState = {};
for (const app of testedApps) {
  const docsExisted = {};
  for (const n of [app.productName, app.name]) docsExisted[n] = fs.existsSync(path.join(DOCS_ROOT, n));
  preState[app.id] = { installed: isInstalled(app), installedDir: fs.existsSync(installDirOf(app)), docsExisted };
}
const preBackups = listDirSafe(BACKUP_DIR).filter((f) => f.toLowerCase().endsWith('.zip'));
const appDataExisted = fs.existsSync(APPDATA_DIR);

log('[suite] Zustand vor dem Test:');
for (const app of testedApps) log(`[suite]   ${app.name}: ${preState[app.id].installed ? 'installiert' : 'nicht installiert'}`);

/* ---------------- 2) Testumgebung vorbereiten ---------------- */

fs.rmSync(TMP_ROOT, { recursive: true, force: true });
fs.mkdirSync(TMP_ROOT, { recursive: true });
if (appDataExisted) fs.cpSync(APPDATA_DIR, DATA_SNAPSHOT, { recursive: true });

// Vorhandene Desktop-Verknüpfungen der Testprogramme sichern, bevor Testinstallationen sie überschreiben.
for (const app of testedApps) {
  for (const lnk of [`${app.productName}.lnk`, `${app.name}.lnk`]) {
    const full = path.join(DESKTOP, lnk);
    if (preDesktopLinks.has(lnk) || !fs.existsSync(full)) continue;
    try {
      const dst = path.join(TMP_ROOT, `desktop-${lnk}`);
      fs.copyFileSync(full, dst);
      preDesktopLinks.set(lnk, dst);
    } catch {
      /* Sicherung ist optional */
    }
  }
}

// Testreste vorheriger Läufe entfernen (nur Programme, die vorher nicht installiert waren)
for (const app of testedApps) {
  if (!preState[app.id].installed) forceCleanApp(app);
}

const token = 'q7x3findbar';
const backupToken = 'bk9z2versteckt';
const SEARCH_DIR = path.join(DOCS_ROOT, 'Integrationstest-Suche');
fs.rmSync(SEARCH_DIR, { recursive: true, force: true });
fs.mkdirSync(path.join(SEARCH_DIR, 'Unterordner'), { recursive: true });
const searchSpec = [
  { file: `Suchtest-${token}.nerotext`, app: 'nerotext', sub: '' },
  { file: `Suchtest-${token}.xlsx`, app: 'nerotabelle', sub: '' },
  { file: `Suchtest-${token}.neronotizen`, app: 'neronotizen', sub: '' },
  { file: `Suchtest-${token}.pptx`, app: 'neroslides', sub: '' },
  { file: `Suchtest-${token}.neroedit`, app: 'neroedit', sub: '' },
  { file: `Suchtest-${token}.stl`, app: 'neroprint', sub: '' },
  { file: `Suchtest-${token}.nerocut`, app: 'nerocut', sub: '' },
  { file: `Suchtest-${token}-tief.nerotext`, app: 'nerotext', sub: 'Unterordner' },
];
const manifestExt = (appId) => {
  const def = manifest.find((a) => a.id === appId);
  return !!(def && def.extensions && def.extensions.length);
};
const activeSearch = searchSpec.filter((f) => manifestExt(f.app));
for (const f of activeSearch) {
  fs.writeFileSync(path.join(SEARCH_DIR, f.sub, f.file), 'Nero Integrationstest', 'utf8');
}
const nonExePath = path.join(TMP_ROOT, 'keine-exe.txt');
fs.writeFileSync(nonExePath, 'Das ist kein Programm.', 'utf8');
fs.mkdirSync(BACKUP_DIR, { recursive: true });
const backupProbeFile = path.join(BACKUP_DIR, `Suchtest-${backupToken}.nerotext`);
fs.writeFileSync(backupProbeFile, 'darf nicht gefunden werden', 'utf8');

// Test-Programm für den Spiele-&-Programme-Launcher: Kopie von mstsc.exe mit eigenem Prozessnamen
const extrasDir = path.join(TMP_ROOT, 'extras');
fs.mkdirSync(extrasDir, { recursive: true });
const extraExe = path.join(extrasDir, 'NeroTestSpiel.exe');
const srcExe = ['mstsc.exe', 'charmap.exe']
  .map((n) => path.join(ENV.SystemRoot || 'C:\\Windows', 'System32', n))
  .find((p) => fs.existsSync(p));
if (!srcExe) {
  console.error('[suite] Keine geeignete Test-EXE in System32 gefunden.');
  process.exit(2);
}
fs.copyFileSync(srcExe, extraExe);

const expectInstallDir = {};
for (const app of testedApps) expectInstallDir[app.id] = installDirOf(app);

const config = {
  apps: testedApps.map((a) => a.id),
  expectInstallDir,
  nerocutReleaseExe: path.join(RELEASES_WIN, 'NeroCut-0.3.1-win-x64.exe'),
  desktopNeroCutLnk: path.join(DESKTOP, 'NeroCut.lnk'),
  releaseDir: RELEASES_WIN,
  missingPath: path.join(TMP_ROOT, 'gibt-es-nicht.exe'),
  nonExePath,
  traversalName: '../ausbruch.zip',
  searchToken: token,
  backupSearchToken: backupToken,
  searchFiles: activeSearch.map((f) => ({ name: f.file, app: f.app })),
  extraExe,
  launchWaitMs: 30000,
  windowWaitMs: 120000,
  extraWaitMs: 20000,
};

const template = fs.readFileSync(path.join(smokeDir, 'launcher-suite.template.js'), 'utf8');
if (!template.includes('__NERO_TEST_CONFIG__')) {
  console.error('[suite] Vorlage enthält keinen Konfigurationsplatzhalter.');
  process.exit(2);
}
const evalFile = path.join(TMP_ROOT, 'launcher-suite.eval.js');
fs.writeFileSync(evalFile, template.replaceAll('__NERO_TEST_CONFIG__', JSON.stringify(config, null, 2)), 'utf8');
const outFile = path.join(smokeDir, 'launcher-suite-raw.json');
fs.rmSync(outFile, { force: true });

/* ---------------- 3) Test ausführen ---------------- */

// Bereits laufende Nero-Prozesse (z. B. ein vom Nutzer geöffneter Launcher) sind keine Testreste.
const preRunningIds = new Set(listNeroProcesses().map((x) => x.split(':').pop()));
let evalResult = null;
let evalError = null;
let raw = null;
const startedAt = Date.now();
try {
  // Eigenes Chromium-Profil im Temp-Ordner: So stört ein bereits laufender, installierter
  // Launcher (gleicher Single-Instance-Schutz) den Test nicht; die App-Daten bleiben `%APPDATA%/NeroEcosystem`.
  const profileDir = path.join(TMP_ROOT, 'profile');
  const run = spawnSync(launcherExe, [`--user-data-dir=${profileDir}`], {
    env: { ...ENV, NERO_SMOKE_OUT: outFile, NERO_SMOKE_EVAL_FILE: evalFile },
    // stdio 'ignore': Der Launcher startet Programme, die sonst die geerbten Ausgabe-Pipes
    // offen halten und spawnSync erst nach deren Beenden zurückkehren lassen würden.
    stdio: 'ignore',
    windowsHide: false,
    timeout: 900000,
  });
  log(`[suite] Launcher beendet nach ${Math.round((Date.now() - startedAt) / 1000)} s (Exit ${run.status}${run.error ? ', ' + run.error.message : ''}).`);
  if (fs.existsSync(outFile)) {
    raw = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    evalResult = raw.evalResult || null;
    evalError = raw.evalError || raw.error || null;
    fs.rmSync(outFile, { force: true });
  } else {
    evalError = 'Keine Ergebnisdatei geschrieben (Launcher nicht gestartet oder abgebrochen).';
  }
} catch (e) {
  evalError = String((e && e.message) || e);
} finally {
  /* ---------------- 4) Aufräumen ---------------- */
  log('[suite] Räume Testreste auf …');
  for (const app of testedApps) {
    // Testprozesse beenden
    killImage(`${app.productName}.exe`);
    if (app.portable) killImage('NeroCut-0.3.1-win-x64.exe');
  }
  killImage('NeroTestSpiel.exe');

  // Aufräum-Schleife (zwei Durchläufe, falls ein Deinstaller kurz nacharbeitet)
  for (let round = 0; round < 2; round++) {
    for (const app of testedApps) {
      if (preState[app.id].installed) {
        if (!isInstalled(app)) {
          log(`[suite]   ${app.name} war vorher installiert – wird wiederhergestellt.`);
          const installer = path.join(RELEASES_WIN, app.installer || '');
          if (app.installer && fs.existsSync(installer)) runWait(installer, ['/S'], 300000);
        }
      } else {
        // Auch wenn die Installation schon weg ist: Verknüpfungen, Registry-Reste und
        // Testprozesse dieses Programms zuverlässig entfernen.
        if (isInstalled(app) || fs.existsSync(installDirOf(app))) {
          log(`[suite]   ${app.name}: Testinstallation wird entfernt.`);
        }
        forceCleanApp(app);
      }
    }
  }

  // Desktop-Verknüpfungen wiederherstellen, die schon vor dem Test existierten
  for (const [lnk, backup] of preDesktopLinks) {
    try {
      fs.copyFileSync(backup, path.join(DESKTOP, lnk));
    } catch {
      /* ignore */
    }
  }

  // Testdateien und Fixtures entfernen
  fs.rmSync(SEARCH_DIR, { recursive: true, force: true });
  fs.rmSync(backupProbeFile, { force: true });

  // Leere Dokumentordner entfernen, die erst durch den Teststart angelegt wurden (z. B. NeroEdit).
  for (const app of testedApps) {
    if (preState[app.id].installed) continue;
    for (const n of [app.productName, app.name]) {
      if (preState[app.id].docsExisted[n]) continue;
      const dir = path.join(DOCS_ROOT, n);
      if (fs.existsSync(dir) && isDirEmptyRecursive(dir)) {
        try {
          fs.rmSync(dir, { recursive: true, force: true });
        } catch {
          /* ignore */
        }
      }
    }
  }

  // Neu erzeugte Backup-ZIPs aus dem Test entfernen (nur Dateien, die es vorher nicht gab)
  const createdBackups = listDirSafe(BACKUP_DIR)
    .filter((f) => f.toLowerCase().endsWith('.zip') && !preBackups.includes(f))
    .map((f) => path.join(BACKUP_DIR, f));
  for (const f of createdBackups) {
    try {
      fs.rmSync(f, { force: true });
    } catch {
      /* ignore */
    }
  }
  // AppData zurückspielen (entfernt Test-KV-Einträge, extras.json usw.)
  try {
    if (appDataExisted) {
      if (fs.existsSync(DATA_SNAPSHOT)) {
        fs.rmSync(APPDATA_DIR, { recursive: true, force: true });
        fs.cpSync(DATA_SNAPSHOT, APPDATA_DIR, { recursive: true });
      }
    } else {
      fs.rmSync(APPDATA_DIR, { recursive: true, force: true });
    }
  } catch (e) {
    log(`[suite] WARNUNG beim Zurückspielen von AppData: ${e.message}`);
  }

  if (!keepFixtures) {
    fs.rmSync(TMP_ROOT, { recursive: true, force: true });
  }
}

/* ---------------- 5) Abschlussprüfung ---------------- */

const leftovers = [];
for (const app of testedApps) {
  const installedNow = isInstalled(app);
  if (preState[app.id].installed && !installedNow) leftovers.push(`${app.name}: war vorher installiert, ist jetzt nicht installiert`);
  if (!preState[app.id].installed && (installedNow || fs.existsSync(installDirOf(app)))) leftovers.push(`${app.name}: Testinstallation noch vorhanden`);
  if (!preState[app.id].installed) {
    for (const lnk of [`${app.productName}.lnk`, `${app.name}.lnk`]) {
      if (!preDesktopLinks.has(lnk) && fs.existsSync(path.join(DESKTOP, lnk))) leftovers.push(`${lnk} noch auf dem Desktop`);
    }
  }
  if (preState[app.id].installed && !fs.existsSync(path.join(DESKTOP, `${app.productName}.lnk`))) {
    leftovers.push(`${app.name}: Desktop-Verknüpfung fehlt nach Wiederherstellung`);
  }
  if (!preState[app.id].installed) {
    for (const n of [app.productName, app.name]) {
      if (preState[app.id].docsExisted[n]) continue;
      const dir = path.join(DOCS_ROOT, n);
      if (fs.existsSync(dir) && isDirEmptyRecursive(dir)) leftovers.push(`Leerer Dokumentordner ${n} noch vorhanden`);
    }
  }
}
if (fs.existsSync(SEARCH_DIR)) leftovers.push('Such-Testordner noch vorhanden');
const backupsNow = listDirSafe(BACKUP_DIR).filter((f) => f.toLowerCase().endsWith('.zip'));
if (backupsNow.some((f) => !preBackups.includes(f))) leftovers.push('Test-Backup-ZIP noch vorhanden');
// Bei --keep bleiben die Fixtures absichtlich liegen (Fehlersuche) und zählen nicht als Rest.
if (!keepFixtures && (fs.existsSync(extraExe) || fs.existsSync(extrasDir))) leftovers.push('Test-Programm noch vorhanden');
const runningNow = listNeroProcesses().filter((x) => !preRunningIds.has(x.split(':').pop()));
if (runningNow.length) leftovers.push(`Testprozesse laufen noch: ${runningNow.map((x) => x.split(':')[0]).join(', ')}`);
if (appDataExisted && !fs.existsSync(path.join(APPDATA_DIR, 'kv')) && fs.existsSync(path.join(DATA_SNAPSHOT, 'kv'))) {
  leftovers.push('AppData-Schnappschuss nicht vollständig zurückgespielt');
}

const summary = {
  timestamp: new Date().toISOString(),
  launcherExe,
  testedApps: testedApps.map((a) => a.id),
  preState,
  durationSeconds: Math.round((Date.now() - startedAt) / 1000),
  evalError,
  smokeOk: raw ? !!raw.ok : false,
  ok: !!(evalResult && evalResult.ok) && !evalError && leftovers.length === 0,
  failures: evalResult ? evalResult.failures : [],
  leftovers,
  result: evalResult,
};
fs.writeFileSync(RESULT_FILE, JSON.stringify(summary, null, 2), 'utf8');

log('');
if (evalError) log(`[suite] FEHLER: ${evalError}`);
if (evalResult) {
  for (const id of testedApps.map((a) => a.id)) {
    const rec = evalResult.apps && evalResult.apps[id];
    if (!rec) continue;
    const mark = (n) => (rec.checks.find((c) => c.name === n)?.ok ? 'ok' : 'FEHLER');
    log(
      `[suite] ${id.padEnd(12)} install=${mark('install')} (${rec.install?.ms ?? '?'} ms) status=${mark('status-installed')} start=${mark('launch')} laeuft=${mark('running-after-launch')} schliessen=${mark('close')} deinstall=${mark('uninstall')} (${rec.uninstall?.ms ?? '?'} ms) weg=${mark('gone-after-uninstall')}`,
    );
  }
  const groupCount = (prefix) => evalResult.checks.filter((c) => c.name.startsWith(prefix)).length;
  const groupFail = (prefix) => evalResult.failures.filter((f) => f.startsWith(prefix)).length;
  for (const p of ['path:', 'backup:', 'suche:', 'extras:']) {
    log(`[suite] ${p.padEnd(8)} ${groupCount(p) - groupFail(p)}/${groupCount(p)} Prüfungen ok`);
  }
  if (evalResult.failures.length) {
    log('[suite] Fehlgeschlagene Prüfungen:');
    for (const f of evalResult.failures) log(`[suite]   - ${f}`);
  }
}
log(`[suite] Testreste: ${leftovers.length === 0 ? 'keine' : ''}`);
for (const l of leftovers) log(`[suite]   - ${l}`);
log(`[suite] Ergebnis: ${summary.ok ? 'BESTANDEN' : 'FEHLGESCHLAGEN'} (${summary.durationSeconds} s) → ${path.relative(root, RESULT_FILE)}`);
process.exit(summary.ok ? 0 : 1);
