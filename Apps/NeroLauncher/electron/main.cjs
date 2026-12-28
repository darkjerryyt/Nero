'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile, spawn, spawnSync } = require('child_process');
const { createNeroApp } = require('./nero-main.cjs');
const MANIFEST = require('./apps.cjs');
const D = require('./discovery.cjs');
const RELEASE_NOTES = require('./release-notes.cjs');
const { createDiscoveryScanner } = require('./discovery-scan.cjs');
const APP_SCAN = require('./app-scan.cjs');

const isWin = process.platform === 'win32';
/** Voreingestellte öffentliche Update-Quelle; im Update-Center änderbar. */
const DEFAULT_UPDATE_URL = 'https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json';
/** Frühere Freebuff-Standardadresse (pausiert); gespeicherte Altwerte gelten wie "keine eigene Quelle". */
const LEGACY_UPDATE_URLS = new Set(['https://nero-update-portal-64gh6w.freebuff.site/updates.json']);
function normalizeUpdateSource(value) {
  const src = typeof value === 'string' ? value.trim() : '';
  if (!src || LEGACY_UPDATE_URLS.has(src)) return DEFAULT_UPDATE_URL;
  return src;
}

function ensureDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* ignore */
  }
}

function psQuote(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}

createNeroApp({
  appId: 'nerolauncher',
  productName: 'NeroLauncher',
  title: 'Nero Launcher',
  docsFolder: 'NeroEcosystem',
  windowOptions: { width: 1400, height: 920, minWidth: 1040, minHeight: 700 },
  extensions: [],
  setup: (ctx) => {
    const { ipcMain, app, dialog, shell, dataDir, docsDir, pickAppearanceImage, clearAppearanceImage, getAppearanceImage } = ctx;
    require('./gaming-core.cjs').registerGamingCore(ctx, { appId: 'nerolauncher', productName: 'NeroLauncher' });
    const configFile = () => path.join(dataDir(), 'launcher.json');
    const docsRoot = () => path.join(app.getPath('documents'), 'NeroEcosystem');
    const backupDir = () => path.join(docsRoot(), 'Backups');

    function loadConfig() {
      try {
        return JSON.parse(fs.readFileSync(configFile(), 'utf8')) || {};
      } catch {
        return {};
      }
    }
    function saveConfig(cfg) {
      ensureDir(dataDir());
      fs.writeFileSync(configFile(), JSON.stringify(cfg, null, 2), 'utf8');
    }

    /* Design & Hintergrund liegen jetzt zentral in platform.json (%APPDATA%\NeroEcosystem),
       damit sie nach Updates, nach dem Schließen und in allen Nero-Programmen erhalten bleiben. */
    function platformFile() {
      return path.join(dataDir(), 'platform.json');
    }
    function readPlatformSettings() {
      try {
        const state = JSON.parse(fs.readFileSync(platformFile(), 'utf8')) || {};
        return state.settings && typeof state.settings === 'object' ? state.settings : {};
      } catch {
        return {};
      }
    }
    async function patchPlatformSettings(patch) {
      let state = {};
      try {
        state = JSON.parse(fs.readFileSync(platformFile(), 'utf8')) || {};
      } catch {
        state = {};
      }
      state.settings = { ...(state.settings && typeof state.settings === 'object' ? state.settings : {}), ...patch };
      ensureDir(dataDir());
      const tmp = platformFile() + '.tmp';
      await fsp.writeFile(tmp, JSON.stringify(state, null, 2), 'utf8');
      await fsp.rename(tmp, platformFile());
      return state.settings;
    }

    /** Einmalige Übernahme der alten Launcher-Farben/-Bilder aus launcher.json in platform.json. */
    function migrateAppearanceToPlatform() {
      try {
        let state = {};
        try {
          state = JSON.parse(fs.readFileSync(platformFile(), 'utf8')) || {};
        } catch {
          state = {};
        }
        if (state.appearanceMigratedFromLauncher) return;
        const cfg = loadConfig();
        const has = (k) => Object.prototype.hasOwnProperty.call(cfg, k);
        const settings = { ...(state.settings && typeof state.settings === 'object' ? state.settings : {}) };
        if (has('accentColor') && /^#[0-9a-fA-F]{6}$/.test(String(cfg.accentColor || ''))) settings.accent = String(cfg.accentColor).toUpperCase();
        if (has('bgColor') && /^#[0-9a-fA-F]{6}$/.test(String(cfg.bgColor || ''))) settings.bgColor = String(cfg.bgColor).toUpperCase();
        if (has('panelColor') && /^#[0-9a-fA-F]{6}$/.test(String(cfg.panelColor || ''))) settings.panelColor = String(cfg.panelColor).toUpperCase();
        if (has('bgDim') && Number.isFinite(Number(cfg.bgDim))) settings.bgDim = Math.min(90, Math.max(0, Math.round(Number(cfg.bgDim))));
        if (has('bgImage') && /^background\.(png|jpg|jpeg|webp|bmp|gif)$/i.test(String(cfg.bgImage || '')) && fs.existsSync(path.join(dataDir(), String(cfg.bgImage)))) {
          settings.bgImage = String(cfg.bgImage);
        }
        state.settings = settings;
        state.appearanceMigratedFromLauncher = true;
        ensureDir(dataDir());
        fs.writeFileSync(platformFile(), JSON.stringify(state, null, 2), 'utf8');
      } catch {
        /* Migration darf den Start nicht verhindern */
      }
    }
    migrateAppearanceToPlatform();

    function bundledDefaultReleaseDir() {
      try {
        const f = path.join(process.resourcesPath || '', 'launcher-defaults.json');
        if (fs.existsSync(f)) {
          const parsed = JSON.parse(fs.readFileSync(f, 'utf8'));
          if (parsed && parsed.releaseDir) return parsed.releaseDir;
        }
      } catch {
        /* ignore */
      }
      return null;
    }

    function effectiveReleaseDir() {
      const cfg = loadConfig();
      const candidates = [
        cfg.releaseDir,
        process.env.NERO_RELEASES_DIR,
        path.join(docsRoot(), 'Releases', 'Windows'),
        bundledDefaultReleaseDir(),
        path.resolve(__dirname, '..', '..', '..', '..', 'Releases', 'Windows'),
      ].filter(Boolean);
      for (const c of candidates) {
        try {
          if (fs.existsSync(c)) return c;
        } catch {
          /* ignore */
        }
      }
      return cfg.releaseDir || candidates[candidates.length - 1] || '';
    }

    function releaseDirExists() {
      try {
        return fs.existsSync(effectiveReleaseDir());
      } catch {
        return false;
      }
    }

    function androidReleaseDir() {
      const win = effectiveReleaseDir();
      return win ? path.join(path.dirname(win), 'Android') : '';
    }

    /* ---------------- Windows-Abfragen ---------------- */

    /* Kurzzeit-Caches für teure Abfragen (PowerShell, Verzeichnisgrößen, Cloud-Datei).
       Ohne sie startet die Statusabfrage alle paar Sekunden mehrere PowerShell-Prozesse,
       läuft Installationsordner komplett durch und liest die Cloud-Datei mehrfach –
       das lässt die Oberfläche beim Scrollen und bei Updates stocken. */
    const CACHE_TTL = { registry: 30000, processes: 1500, cloud: 1500 };
    const DIR_SIZE_TTL = 60 * 1000;
    let registryCache = { at: 0, value: null };
    let processCache = { at: 0, value: null };
    let cloudCache = { at: 0, url: '', value: null };
    const exeVersionCache = new Map();
    const dirSizeCache = new Map();

    function powershell(script, timeout = 20000) {
      const r = powershellFull(script, timeout);
      return r.stdout;
    }

    function powershellFull(script, timeout = 20000) {
      if (!isWin) return { stdout: '', stderr: '', status: -1 };
      try {
        const r = spawnSync(
          'powershell.exe',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
          { encoding: 'utf8', windowsHide: true, timeout },
        );
        return { stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim(), status: r.status };
      } catch (e) {
        return { stdout: '', stderr: String((e && e.message) || e), status: -1 };
      }
    }

    /** Führt ein Programm asynchron aus (blockiert den Hauptprozess nicht). */
    function runFileAsync(file, args, timeout = 10000) {
      return new Promise((resolve) => {
        try {
          execFile(
            file,
            args,
            { encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 },
            (err, stdout) => resolve({ error: err || null, stdout: String(stdout || '') }),
          );
        } catch (e) {
          resolve({ error: e, stdout: '' });
        }
      });
    }

    function registryEntries() {
      const now = Date.now();
      if (registryCache.value && now - registryCache.at < CACHE_TTL.registry) return registryCache.value;
      const script =
        "$ErrorActionPreference='SilentlyContinue'; " +
        "$p=@('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'," +
        "'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'," +
        "'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'); " +
        "Get-ItemProperty $p | Where-Object { $_.DisplayName -like 'Nero*' } | " +
        'Select-Object DisplayName,DisplayVersion,InstallLocation,DisplayIcon,UninstallString | ConvertTo-Json -Compress';
      const out = powershell(script);
      let value = [];
      if (out) {
        try {
          const parsed = JSON.parse(out);
          value = Array.isArray(parsed) ? parsed : [parsed];
        } catch {
          value = [];
        }
      }
      registryCache = { at: Date.now(), value };
      return value;
    }

    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    const TASKLIST_NO_WINDOW = /^(|n\/a|n\/v|nicht zutreffend|not applicable|olemainthreadwndname)$/i;

    /** Zerlegt eine CSV-Zeile von tasklist (Anführungszeichen, doppelte Anführungszeichen). */
    function parseTasklistCsv(out) {
      const rows = [];
      for (const line of String(out || '').split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const fields = [];
        let cur = '';
        let quoted = false;
        for (let i = 0; i < trimmed.length; i++) {
          const ch = trimmed[i];
          if (quoted) {
            if (ch === '"') {
              if (trimmed[i + 1] === '"') {
                cur += '"';
                i += 1;
              } else {
                quoted = false;
              }
            } else {
              cur += ch;
            }
          } else if (ch === '"') {
            quoted = true;
          } else if (ch === ',') {
            fields.push(cur);
            cur = '';
          } else {
            cur += ch;
          }
        }
        fields.push(cur);
        rows.push(fields);
      }
      return rows;
    }

    /**
     * Liest laufende Nero*-Prozesse. `names` enthält alle Prozessnamen, `windowed` zusätzlich die
     * Namen von Prozessen mit sichtbarem Hauptfenster (z. B. der Electron-Hauptprozess einer
     * portablen App, während der Entpack-Stub selbst kein Fenster hat).
     * Nutzt tasklist (nativ, schnell) statt PowerShell, damit die Oberfläche nicht stockt.
     */
    function runningProcessInfo() {
      const now = Date.now();
      if (processCache.value && now - processCache.at < CACHE_TTL.processes) return processCache.value;
      const names = new Set();
      const windowed = new Set();
      if (!isWin) {
        const empty = { names, windowed };
        processCache = { at: now, value: empty };
        return empty;
      }
      const list = spawnSync('tasklist', ['/FI', 'IMAGENAME eq Nero*', '/FO', 'CSV', '/NH'], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 8000,
      });
      if (!list.error) {
        const images = new Map();
        for (const f of parseTasklistCsv(list.stdout)) {
          const image = (f[0] || '').trim();
          if (!/^nero.*\.exe$/i.test(image)) continue;
          const lower = image.toLowerCase();
          names.add(lower);
          if (!images.has(lower)) images.set(lower, image);
        }
        for (const [lower, image] of images) {
          const detail = spawnSync('tasklist', ['/V', '/FI', `IMAGENAME eq ${image}`, '/FO', 'CSV', '/NH'], {
            encoding: 'utf8',
            windowsHide: true,
            timeout: 8000,
          });
          if (detail.error) continue;
          for (const f of parseTasklistCsv(detail.stdout)) {
            const title = (f[8] || '').trim();
            if (!TASKLIST_NO_WINDOW.test(title)) {
              windowed.add(lower);
              break;
            }
          }
        }
        const info = { names, windowed };
        processCache = { at: Date.now(), value: info };
        return info;
      }
      // Fallback, falls tasklist nicht verfügbar ist.
      const out = powershell(
        "Get-Process | Where-Object { $_.ProcessName -like 'Nero*' } | ForEach-Object { $_.ProcessName + '|' + $(if ($_.MainWindowHandle -ne 0) { '1' } else { '0' }) }",
        10000,
      );
      for (const line of out.split(/\r?\n/)) {
        const m = /^([^|]+)\|([01])$/.exec(line.trim());
        if (!m) continue;
        const n = m[1].trim().toLowerCase() + '.exe';
        names.add(n);
        if (m[2] === '1') windowed.add(n);
      }
      const info = { names, windowed };
      processCache = { at: Date.now(), value: info };
      return info;
    }

    let runningInfoAsyncPending = null;

    /** Wie runningProcessInfo(), aber asynchron (tasklist per execFile) – für die regelmäßige Aktualisierung. */
    async function runningProcessInfoAsync() {
      const names = new Set();
      const windowed = new Set();
      if (!isWin) return { names, windowed };
      const list = await runFileAsync('tasklist', ['/FI', 'IMAGENAME eq Nero*', '/FO', 'CSV', '/NH'], 8000);
      if (!list.error) {
        const images = new Map();
        for (const f of parseTasklistCsv(list.stdout)) {
          const image = (f[0] || '').trim();
          if (!/^nero.*\.exe$/i.test(image)) continue;
          const lower = image.toLowerCase();
          names.add(lower);
          if (!images.has(lower)) images.set(lower, image);
        }
        for (const [lower, image] of images) {
          const detail = await runFileAsync('tasklist', ['/V', '/FI', `IMAGENAME eq ${image}`, '/FO', 'CSV', '/NH'], 8000);
          if (detail.error) continue;
          for (const f of parseTasklistCsv(detail.stdout)) {
            const title = (f[8] || '').trim();
            if (!TASKLIST_NO_WINDOW.test(title)) {
              windowed.add(lower);
              break;
            }
          }
        }
        return { names, windowed };
      }
      const out = await runFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          "Get-Process | Where-Object { $_.ProcessName -like 'Nero*' } | ForEach-Object { $_.ProcessName + '|' + $(if ($_.MainWindowHandle -ne 0) { '1' } else { '0' }) }",
        ],
        10000,
      );
      for (const line of out.stdout.split(/\r?\n/)) {
        const m = /^([^|]+)\|([01])$/.exec(line.trim());
        if (!m) continue;
        const n = m[1].trim().toLowerCase() + '.exe';
        names.add(n);
        if (m[2] === '1') windowed.add(n);
      }
      return { names, windowed };
    }

    /** Stellt sicher, dass die Prozessliste frisch ist, ohne den Hauptprozess zu blockieren. */
    async function ensureRunningProcessInfo() {
      if (processCache.value && Date.now() - processCache.at < CACHE_TTL.processes) return processCache.value;
      if (!runningInfoAsyncPending) {
        runningInfoAsyncPending = runningProcessInfoAsync()
          .then((info) => {
            processCache = { at: Date.now(), value: info };
            return info;
          })
          .finally(() => {
            runningInfoAsyncPending = null;
          });
      }
      return runningInfoAsyncPending;
    }

    /**
     * Beendet Prozesse mit den angegebenen Namen. Freundliches Schließen sendet `CloseMainWindow`
     * nur an Prozesse mit sichtbarem Hauptfenster, wartet, versucht es erneut, falls das Fenster
     * erst während des Wartens erscheint, und beendet nur dann zwangsweise, wenn gar kein Fenster
     * existiert (z. B. ein noch entpackender portabler Stub). `force` beendet sofort zwangsweise.
     */
    async function closeProcesses(names, force = false) {
      const procNames = [...new Set((names || []).filter((n) => n && /^[a-z0-9_. -]+$/i.test(n)))];
      if (!procNames.length) return { ok: false, stillRunning: false };
      const keys = procNames.map((n) => `${n.toLowerCase()}.exe`);
      const aliveKeys = () => {
        const info = runningProcessInfo();
        return keys.filter((k) => info.names.has(k));
      };
      const hasWindow = () => {
        const info = runningProcessInfo();
        return keys.some((k) => info.windowed.has(k));
      };
      const forceKill = () => {
        let any = false;
        for (const n of procNames) {
          const r = spawnSync('taskkill', ['/IM', `${n}.exe`, '/F', '/T'], { windowsHide: true, encoding: 'utf8' });
          if (r.status === 0) any = true;
        }
        return any;
      };
      const waitGone = async (ms) => {
        const end = Date.now() + ms;
        while (Date.now() < end) {
          await sleep(300);
          if (!aliveKeys().length) return true;
        }
        return !aliveKeys().length;
      };
      if (force) {
        const killed = forceKill();
        await waitGone(3000);
        const still = aliveKeys().length > 0;
        return { ok: killed || !still, stillRunning: still };
      }
      // Freundliches Schließen nur an Prozesse mit sichtbarem Hauptfenster senden.
      const cond = procNames.map((n) => `$_.ProcessName -ieq ${psQuote(n)}`).join(' -or ');
      const sendClose = () => {
        powershell(
          `Get-Process -ErrorAction SilentlyContinue | Where-Object { (${cond}) -and $_.MainWindowHandle -ne 0 } | ForEach-Object { $_.CloseMainWindow() | Out-Null }`,
          10000,
        );
      };
      sendClose();
      let gone = await waitGone(6000);
      if (!gone && hasWindow()) {
        // Fenster erschien erst während des Wartens (z. B. portable App noch im Entpacken)?
        sendClose();
        gone = await waitGone(5000);
      }
      if (!gone && !aliveKeys().length) gone = true;
      if (!gone && !hasWindow()) {
        // Kein Fenster vorhanden (z. B. portabler Entpack-Stub oder gerade erst startender Prozess):
        // beenden, sonst öffnet er später doch ein Fenster.
        forceKill();
        await waitGone(2500);
      }
      return { ok: true, stillRunning: aliveKeys().length > 0 };
    }

    /** Startet einen NSIS-Installer still und wartet auf den Exit-Code (über PowerShell, wie ein manueller Start). */
    function runInstaller(installerPath, timeout = 300000) {
      const script = `$p = Start-Process -FilePath ${psQuote(installerPath)} -ArgumentList '/S' -WindowStyle Hidden -PassThru -Wait; Write-Output ('NERO_EXIT=' + $p.ExitCode)`;
      const out = powershell(script, timeout);
      const m = /NERO_EXIT=(-?\d+)/.exec(out);
      return m ? Number(m[1]) : null;
    }

    function exeVersion(exePath) {
      let key = exePath;
      try {
        const st = fs.statSync(exePath);
        key = `${exePath}|${st.size}|${st.mtimeMs}`;
        if (exeVersionCache.has(key)) return exeVersionCache.get(key);
      } catch {
        /* Datei nicht lesbar: normale Abfrage versuchen */
      }
      const out = powershell(
        `$ErrorActionPreference='SilentlyContinue'; (Get-Item -LiteralPath ${psQuote(exePath)}).VersionInfo.ProductVersion`,
        8000,
      );
      const version = out ? out.split(/\r?\n/)[0].trim() || null : null;
      if (exeVersionCache.size > 80) exeVersionCache.clear();
      exeVersionCache.set(key, version);
      return version;
    }

    function dirSize(dir, limit = 40000) {
      let total = 0;
      let count = 0;
      if (!dir) return 0;
      const now = Date.now();
      const cached = dirSizeCache.get(dir);
      if (cached && now - cached.at < DIR_SIZE_TTL) return cached.value;
      const stack = [dir];
      while (stack.length && count < limit) {
        const cur = stack.pop();
        let entries;
        try {
          entries = fs.readdirSync(cur, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const e of entries) {
          count += 1;
          const p = path.join(cur, e.name);
          if (e.isDirectory()) stack.push(p);
          else if (e.isFile()) {
            try {
              total += fs.statSync(p).size;
            } catch {
              /* ignore */
            }
          }
        }
      }
      if (dirSizeCache.size > 80) dirSizeCache.clear();
      dirSizeCache.set(dir, { at: Date.now(), value: total });
      return total;
    }

    /* ---------------- Status-Ermittlung ---------------- */

    let cache = { at: 0, value: null };

    function scanApps() {
      const cfg = loadConfig();
      const regs = registryEntries();
      const procInfo = runningProcessInfo();
      const running = procInfo.names;
      const windowed = procInfo.windowed;
      const relDir = effectiveReleaseDir();

      const apps = MANIFEST.map((app) => {
        let exePath = null;
        let installDir = null;
        let installed = false;
        let installedVersion = null;
        let source = 'none';
        let uninstaller = null;

        const custom = cfg.paths && cfg.paths[app.id];
        if (custom && fs.existsSync(custom)) {
          exePath = custom;
          installDir = path.dirname(custom);
          installed = true;
          source = 'custom';
        }

        if (!exePath) {
          const names = [app.productName.toLowerCase(), app.name.toLowerCase()];
          const reg = regs.find((r) => {
            const dn = String(r.DisplayName || '').toLowerCase();
            return names.some((n) => dn === n || dn.startsWith(n + ' '));
          });
          if (reg) {
            installedVersion = reg.DisplayVersion || null;
            const unStr = String(reg.UninstallString || '');
            const um = /^"([^"]+\.exe)"/i.exec(unStr) || /^(\S+\.exe)/i.exec(unStr);
            const regUninstaller = um ? um[1] : '';
            let regDir = reg.InstallLocation ? String(reg.InstallLocation).replace(/^"|"$/g, '') : '';
            if (!regDir && regUninstaller) regDir = path.dirname(regUninstaller);
            let cand = regDir ? path.join(regDir, `${app.productName}.exe`) : '';
            if ((!cand || !fs.existsSync(cand)) && reg.DisplayIcon) {
              const icon = String(reg.DisplayIcon).replace(/^"|"$/g, '').replace(/,\d+$/, '');
              if (icon.toLowerCase().endsWith('.exe') && fs.existsSync(icon)) cand = icon;
            }
            if (cand && fs.existsSync(cand)) {
              exePath = cand;
              installDir = path.dirname(cand);
              installed = true;
              source = 'installer';
            }
            if (regUninstaller && fs.existsSync(regUninstaller)) uninstaller = regUninstaller;
          }
        }

        if (!exePath && isWin) {
          const bases = [
            process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs') : '',
            process.env.ProgramFiles || '',
            process.env['ProgramFiles(x86)'] || '',
          ].filter(Boolean);
          for (const base of bases) {
            const cand = path.join(base, app.productName, `${app.productName}.exe`);
            if (fs.existsSync(cand)) {
              exePath = cand;
              installDir = path.dirname(cand);
              installed = true;
              source = 'installer';
              break;
            }
          }
        }

        // Portables Programm: Installationskopie oder Release-EXE
        if (!exePath && app.portable) {
          const installedCopy = process.env.LOCALAPPDATA
            ? path.join(process.env.LOCALAPPDATA, 'Programs', app.productName, `${app.productName}.exe`)
            : '';
          if (installedCopy && fs.existsSync(installedCopy)) {
            exePath = installedCopy;
            installDir = path.dirname(installedCopy);
            installed = true;
            source = 'installer';
          } else if (relDir && app.portableExe) {
            const cand = path.join(relDir, app.portableExe);
            if (fs.existsSync(cand)) {
              exePath = cand;
              source = 'portable-release';
            }
          }
        }

        if (exePath && !installedVersion) {
          if (source === 'portable-release') installedVersion = app.version;
          else installedVersion = exeVersion(exePath) || app.version || null;
        }

        if (installDir && !uninstaller) {
          const u = path.join(installDir, `Uninstall ${app.productName}.exe`);
          if (fs.existsSync(u)) uninstaller = u;
        }

        const processName = exePath ? path.basename(exePath).toLowerCase() : `${app.productName}.exe`.toLowerCase();
        const matchNames = new Set([processName, `${app.productName}.exe`.toLowerCase()]);
        if (app.portable && app.portableExe) matchNames.add(app.portableExe.toLowerCase());
        const runningNow = [...matchNames].some((n) => running.has(n));
        // Sichtbares Hauptfenster vorhanden? (Bei portablen Apps hat der Entpack-Stub keins,
        // erst der gestartete Electron-Hauptprozess öffnet das Fenster.)
        const windowOpen = [...matchNames].some((n) => windowed.has(n));

        const installerPath = app.installer && relDir ? path.join(relDir, app.installer) : null;
        const installerAvailable = !!(installerPath && fs.existsSync(installerPath));
        const portableAvailable = !!(app.portable && relDir && app.portableExe && fs.existsSync(path.join(relDir, app.portableExe)));
        const apkPath = androidReleaseDir() && app.apk ? path.join(androidReleaseDir(), app.apk) : null;
        const offer = cloudOfferFor(app.id, app.version || null, installerAvailable || portableAvailable);

        return {
          ...app,
          cloudOffer: offer
            ? { version: offer.version, file: offer.file, size: offer.size || null, notes: offer.notes || '' }
            : null,
          installed,
          runnable: !!exePath,
          running: runningNow,
          windowOpen,
          exePath,
          installDir,
          installedVersion,
          sizeBytes: installDir ? dirSize(installDir) : exePath ? (() => { try { return fs.statSync(exePath).size; } catch { return 0; } })() : 0,
          source,
          uninstaller,
          installerPath,
          installerAvailable,
          portableAvailable,
          apkPath: apkPath && fs.existsSync(apkPath) ? apkPath : null,
        };
      });

      return {
        apps,
        releaseDir: relDir,
        releaseDirExists: releaseDirExists(),
        dataDir: dataDir(),
        docsDir: docsRoot(),
        backupDir: backupDir(),
        platform: process.platform,
      };
    }

    function invalidate() {
      cache = { at: 0, value: null };
      registryCache = { at: 0, value: null };
      processCache = { at: 0, value: null };
      exeVersionCache.clear();
      dirSizeCache.clear();
    }

    function getStatus(force = false) {
      const now = Date.now();
      if (!force && cache.value && now - cache.at < 4000) return cache.value;
      const value = scanApps();
      cache = { at: now, value };
      return value;
    }

    function findApp(appId) {
      const appDef = MANIFEST.find((a) => a.id === appId);
      if (!appDef) return null;
      return getStatus(true).apps.find((a) => a.id === appId) || null;
    }

    /* ---------------- Backups ---------------- */

    function listBackups() {
      const dir = backupDir();
      try {
        return fs
          .readdirSync(dir)
          .filter((f) => f.toLowerCase().endsWith('.zip'))
          .map((f) => {
            const st = fs.statSync(path.join(dir, f));
            return { name: f, size: st.size, updatedAt: st.mtimeMs };
          })
          .sort((a, b) => b.updatedAt - a.updatedAt);
      } catch {
        return [];
      }
    }

    /* ---------------- IPC-Handler ---------------- */

    ipcMain.handle('nero:launcher:list', async () => {
      const [, extras] = await Promise.all([ensureRunningProcessInfo(), extrasWithStatusAsync()]);
      const status = getStatus(false);
      return {
        ...status,
        backups: listBackups(),
        extras,
        launcherSettings: launcherSettings(),
        checksumsAvailable: Object.keys(readChecksums()).length > 0,
      };
    });

    // payload.path (Text) setzt den Ordner ohne Dialog – für Automatisierung/Tests.
    // payload.path === '' setzt den Ordner zurück.
    ipcMain.handle('nero:launcher:select-release-dir', async (_ev, payload) => {
      const p = payload || {};
      if (typeof p.path === 'string') {
        const cfg = loadConfig();
        if (!p.path.trim()) {
          delete cfg.releaseDir;
          saveConfig(cfg);
          invalidate();
          return { ok: true, cleared: true, releaseDir: effectiveReleaseDir() };
        }
        const dir = p.path.trim();
        if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
          return { ok: false, error: 'Ordner nicht gefunden.' };
        }
        cfg.releaseDir = dir;
        saveConfig(cfg);
        invalidate();
        return { ok: true, releaseDir: dir };
      }
      const res = await dialog.showOpenDialog({
        title: 'Ordner der Nero-Installationspakete wählen (Releases\\Windows)',
        defaultPath: p.current ? p.current : docsRoot(),
        properties: ['openDirectory'],
      });
      if (res.canceled || !res.filePaths.length) return { cancelled: true };
      const cfg = loadConfig();
      cfg.releaseDir = res.filePaths[0];
      saveConfig(cfg);
      invalidate();
      return { ok: true, releaseDir: cfg.releaseDir };
    });

    // payload.path (Text) setzt die Programmdatei ohne Dialog; payload.path === '' entfernt den eigenen Pfad.
    ipcMain.handle('nero:launcher:select-exe', async (_ev, payload) => {
      const p = payload || {};
      const appId = p.appId;
      const appDef = MANIFEST.find((a) => a.id === appId);
      if (!appDef) return { ok: false, error: 'Unbekannte App' };
      let chosen = '';
      if (typeof p.path === 'string') {
        if (!p.path.trim()) {
          const cfg = loadConfig();
          if (cfg.paths) {
            delete cfg.paths[appId];
            saveConfig(cfg);
          }
          invalidate();
          return { ok: true, cleared: true };
        }
        chosen = p.path.trim();
        if (!fs.existsSync(chosen) || !fs.statSync(chosen).isFile()) {
          return { ok: false, error: 'Programmdatei nicht gefunden.' };
        }
        if (!/\.exe$/i.test(chosen)) {
          return { ok: false, error: 'Bitte eine Programmdatei (.exe) wählen.' };
        }
      } else {
        const res = await dialog.showOpenDialog({
          title: `Programmdatei für ${appDef.name} wählen`,
          properties: ['openFile'],
          filters: [{ name: 'Programm', extensions: ['exe'] }],
        });
        if (res.canceled || !res.filePaths.length) return { cancelled: true };
        chosen = res.filePaths[0];
      }
      const cfg = loadConfig();
      cfg.paths = cfg.paths || {};
      cfg.paths[appId] = chosen;
      saveConfig(cfg);
      invalidate();
      return { ok: true, exePath: chosen };
    });

    ipcMain.handle('nero:launcher:launch', async (_ev, payload) => {
      const appId = payload && payload.appId;
      const app = findApp(appId);
      if (!app) return { ok: false, error: 'Unbekannte App' };
      if (!app.exePath || !fs.existsSync(app.exePath)) {
        return { ok: false, error: `app_not_installed: ${app.name} ist nicht installiert.` };
      }
      const args = [];
      if (payload && payload.openPath) args.push(`--open=${payload.openPath}`);
      else if (payload && payload.recentId) args.push(`--recent=${payload.recentId}`);
      try {
        // Keine internen Test-/Smoke-Variablen an gestartete Programme weitergeben.
        const childEnv = { ...process.env };
        for (const key of Object.keys(childEnv)) {
          if (key.startsWith('NERO_SMOKE')) delete childEnv[key];
        }
        const child = spawn(app.exePath, args, {
          cwd: path.dirname(app.exePath),
          detached: true,
          stdio: 'ignore',
          env: childEnv,
        });
        // Fehler beim Start (z. B. beschädigte/keine ausführbare Datei) dürfen den Hauptprozess nicht abstürzen lassen.
        child.on('error', () => undefined);
        child.unref();
        return { ok: true };
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e) };
      }
    });

    ipcMain.handle('nero:launcher:close', async (_ev, payload) => {
      const app = findApp(payload && payload.appId);
      if (!app) return { ok: false, error: 'Unbekannte App' };
      if (!app.running) return { ok: true, message: `${app.name} läuft nicht.` };
      // Mögliche Prozessnamen sammeln: Programmname, EXE-Name und portable Datei
      // (der Entpack-Stub einer portablen App heißt anders als der spätere App-Prozess).
      const names = [app.productName, `${app.productName}.exe`];
      if (app.exePath) names.push(path.basename(app.exePath).replace(/\.exe$/i, ''));
      if (app.portable && app.portableExe) names.push(path.basename(app.portableExe).replace(/\.exe$/i, ''));
      const forced = !!(payload && payload.force);
      const res = await closeProcesses(names, forced);
      invalidate();
      const after = findApp(app.id);
      const still = !!(after && after.running);
      if (forced) {
        return {
          ok: res.ok || !still,
          stillRunning: still,
          message: still ? `${app.name} konnte nicht beendet werden.` : `${app.name} wurde beendet.`,
        };
      }
      return {
        ok: true,
        stillRunning: still,
        message: still ? `${app.name} reagiert nicht auf Schließen – Fenster ist noch offen.` : `${app.name} wurde geschlossen.`,
      };
    });

    function createDesktopShortcut(exePath, productName) {
      const desktop = path.join(app.getPath('desktop'), `${productName}.lnk`);
      const script =
        `$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${psQuote(desktop)}); ` +
        `$s.TargetPath=${psQuote(exePath)}; $s.WorkingDirectory=${psQuote(path.dirname(exePath))}; $s.Save()`;
      powershell(script, 8000);
    }

    function runUninstaller(uninstallerPath, timeout = 180000) {
      const script = `$p = Start-Process -FilePath ${psQuote(uninstallerPath)} -ArgumentList '/S' -WindowStyle Hidden -PassThru -Wait; Write-Output ('NERO_EXIT=' + $p.ExitCode)`;
      const out = powershell(script, timeout);
      const m = /NERO_EXIT=(-?\d+)/.exec(out);
      return m ? Number(m[1]) : null;
    }

    async function waitUntilGone(filePath, timeoutMs = 30000) {
      const end = Date.now() + timeoutMs;
      while (Date.now() < end) {
        if (!filePath || !fs.existsSync(filePath)) return true;
        await sleep(400);
      }
      return !filePath || !fs.existsSync(filePath);
    }

    /** Entfernt eine NSIS-Installation still und wartet, bis die Programmdateien weg sind. */
    async function uninstallNsis(appState, appDef) {
      const uninstaller = appState && appState.uninstaller;
      if (!uninstaller || !fs.existsSync(uninstaller)) {
        return { ok: false, error: `Kein Deinstallationsprogramm für ${appDef.name} gefunden.` };
      }
      const exe = appState.exePath;
      const rc = runUninstaller(uninstaller, 180000);
      const gone = await waitUntilGone(exe, 30000);
      if (gone && appState.installDir && fs.existsSync(appState.installDir)) {
        try {
          const left = fs.readdirSync(appState.installDir);
          if (left.every((n) => n.toLowerCase().startsWith('uninstall '))) {
            fs.rmSync(appState.installDir, { recursive: true, force: true });
          }
        } catch {
          /* Reste dürfen bleiben */
        }
      }
      invalidate();
      if (rc === 0 || gone) return { ok: true };
      return { ok: false, error: `Deinstallation fehlgeschlagen (Exit ${rc ?? 'unbekannt'}).` };
    }

    async function performOperate(appId, action, installerOverride = null) {
      const appDef = MANIFEST.find((a) => a.id === appId);
      if (!appDef) return { ok: false, error: 'Unbekannte App' };
      if (!isWin) return { ok: false, error: 'Die Programmverwaltung ist nur unter Windows verfügbar.' };
      // Achtung: nicht `app` nennen – das würde das Electron-`app`-Modul (app.getPath) überdecken.
      const st = findApp(appId);
      const relDir = effectiveReleaseDir();

      if (action === 'uninstall') {
        // Installationskopie von NeroCut (portabel) entfernen
        if (appDef.portable) {
          const installedCopy = process.env.LOCALAPPDATA
            ? path.join(process.env.LOCALAPPDATA, 'Programs', appDef.productName)
            : '';
          if (installedCopy && fs.existsSync(installedCopy)) {
            if (st && st.running) return { ok: false, error: `${appDef.name} läuft noch. Bitte zuerst schließen.` };
            try {
              fs.rmSync(installedCopy, { recursive: true, force: true });
              const lnk = path.join(app.getPath('desktop'), `${appDef.productName}.lnk`);
              if (fs.existsSync(lnk)) fs.unlinkSync(lnk);
              invalidate();
              return { ok: true, message: `${appDef.name} wurde deinstalliert. Die portable Release-Datei bleibt erhalten.` };
            } catch (e) {
              return { ok: false, error: String((e && e.message) || e) };
            }
          }
          return { ok: false, error: `${appDef.name} ist nicht installiert (nur portable Datei vorhanden).` };
        }
        if (!st || !st.installed) {
          return { ok: false, error: `${appDef.name} ist nicht installiert.` };
        }
        if (st.running) return { ok: false, error: `${appDef.name} läuft noch. Bitte zuerst schließen.` };
        const res = await uninstallNsis(st, appDef);
        return res.ok ? { ok: true, message: `${appDef.name} wurde deinstalliert.` } : res;
      }

      if (action === 'install' || action === 'update' || action === 'repair') {
        if (st && st.running) {
          return { ok: false, error: `${appDef.name} läuft noch. Bitte zuerst schließen.` };
        }
        if (appDef.portable) {
          const src = installerOverride && fs.existsSync(installerOverride)
            ? installerOverride
            : relDir && appDef.portableExe
              ? path.join(relDir, appDef.portableExe)
              : '';
          if (!src || !fs.existsSync(src)) {
            return { ok: false, error: `Portable Datei ${appDef.portableExe} fehlt im Release-Ordner.` };
          }
          const targetDir = path.join(process.env.LOCALAPPDATA || app.getPath('userData'), 'Programs', appDef.productName);
          try {
            ensureDir(targetDir);
            const target = path.join(targetDir, `${appDef.productName}.exe`);
            fs.copyFileSync(src, target);
            createDesktopShortcut(target, appDef.productName);
            invalidate();
            return { ok: true, message: `${appDef.name} wurde installiert (Kopie + Desktop-Verknüpfung).` };
          } catch (e) {
            return { ok: false, error: `Installation fehlgeschlagen: ${String((e && e.message) || e)}` };
          }
        }
        const installer = installerOverride && fs.existsSync(installerOverride)
          ? installerOverride
          : appDef.installer && relDir
            ? path.join(relDir, appDef.installer)
            : '';
        if (!installer || !fs.existsSync(installer)) {
          return { ok: false, error: `Installationspaket ${appDef.installer} fehlt im Release-Ordner (${relDir || 'nicht gesetzt'}).` };
        }
        const verb = action === 'update' ? 'Aktualisierung' : action === 'repair' ? 'Reparatur' : 'Installation';
        // Vorhandene Version zuerst sauber entfernen und dann frisch installieren.
        // Einstellungen, Verlauf und Dokumente bleiben erhalten (App-Daten werden nicht gelöscht).
        if (st && st.installed) {
          const un = await uninstallNsis(st, appDef);
          if (!un.ok) {
            return { ok: false, error: `${verb} fehlgeschlagen: ${un.error}` };
          }
          await sleep(900);
        }
        let status = runInstaller(installer, 300000);
        invalidate();
        let check = findApp(appId);
        if (status !== 0 || !check || !check.installed) {
          // Zweiter Versuch (z. B. wenn ein beschädigter Registry-Eintrag entfernt werden musste)
          await sleep(2000);
          status = runInstaller(installer, 300000);
          invalidate();
          check = findApp(appId);
        }
        if (status === 0 && check && check.installed) {
          return { ok: true, message: `${verb} von ${appDef.name} abgeschlossen.` };
        }
        return {
          ok: false,
          error: `${verb} fehlgeschlagen (Exit ${status ?? 'unbekannt'}${check && check.installed ? '' : ', Programm nicht gefunden'}).`,
        };
      }

      return { ok: false, error: 'Unbekannte Aktion' };
    }

    ipcMain.handle('nero:launcher:operate', async (ev, payload) => {
      const appId = payload && payload.appId;
      const action = payload && payload.action;
      const def = MANIFEST.find((a) => a.id === appId);
      const before = def ? findApp(appId) : null;
      let override = null;
      // Reparatur nutzt immer das lokale Paket der installierten Version – kein stiller Versionssprung.
      if (def && (action === 'install' || action === 'update')) {
        const offer = cloudOfferForOperate(appId);
        if (offer) {
          const pkg = await ensureCloudPackage(appId, progressSender(ev, appId));
          if (!pkg.ok) return { ok: false, error: pkg.error || 'Cloud-Paket konnte nicht geladen werden.' };
          override = pkg.path;
          progressSender(ev, appId)({ phase: 'install', received: 0, total: null });
        }
      }
      const res = await performOperate(appId, action, override);
      if (def) {
        const after = res && res.ok ? findApp(appId) : null;
        appendUpdateLog({
          appId,
          name: def.name,
          action: String(action),
          fromVersion: before ? before.installedVersion || null : null,
          toVersion: after ? after.installedVersion || null : res && res.ok ? def.version : null,
          ok: !!(res && res.ok),
          message: (res && (res.message || res.error)) || '',
        });
      }
      return res;
    });

    ipcMain.handle('nero:launcher:reveal', (_ev, payload) => {
      const app = findApp(payload && payload.appId);
      if (app && app.exePath && fs.existsSync(app.exePath)) {
        shell.showItemInFolder(app.exePath);
        return { ok: true };
      }
      return { ok: false, error: 'Programmdatei nicht gefunden.' };
    });

    ipcMain.handle('nero:launcher:reveal-path', (_ev, payload) => {
      const p = String((payload && payload.path) || '');
      if (p && fs.existsSync(p)) {
        shell.showItemInFolder(p);
        return { ok: true };
      }
      return { ok: false, error: 'Datei nicht gefunden.' };
    });

    ipcMain.handle('nero:launcher:open-release-folder', async () => {
      const dir = effectiveReleaseDir();
      if (dir && fs.existsSync(dir)) {
        await shell.openPath(dir);
        return { ok: true };
      }
      return { ok: false, error: 'Release-Ordner nicht gefunden.' };
    });

    ipcMain.handle('nero:launcher:open-backup-folder', async () => {
      ensureDir(backupDir());
      await shell.openPath(backupDir());
      return { ok: true };
    });

    async function performBackup() {
      try {
        ensureDir(backupDir());
        const now = new Date();
        const stamp = now.toISOString().replace(/[:T]/g, '-').slice(0, 19) + '-' + String(now.getMilliseconds()).padStart(3, '0');
        const zip = path.join(backupDir(), `Nero-Backup-${stamp}.zip`);
        const sourceDir = dataDir();
        if (!fs.existsSync(sourceDir) || fs.readdirSync(sourceDir).length === 0) {
          ensureDir(sourceDir);
          fs.writeFileSync(path.join(sourceDir, 'backup-marker.txt'), `Nero-Backup ${new Date().toISOString()}`, 'utf8');
        }
        const script =
          "$ErrorActionPreference='Stop'; try { Compress-Archive -Path " +
          psQuote(path.join(sourceDir, '*')) +
          ' -DestinationPath ' +
          psQuote(zip) +
          " -Force; Write-Output 'NERO_OK' } catch { Write-Output ('NERO_ERR=' + $_.Exception.Message) }";
        const r = powershellFull(script, 120000);
        if (!fs.existsSync(zip)) return { ok: false, error: `Backup fehlgeschlagen. ${r.stdout || r.stderr}`.trim() };
        return { ok: true, name: path.basename(zip), message: `Backup erstellt: ${path.basename(zip)}` };
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e) };
      }
    }

    ipcMain.handle('nero:launcher:backup', async () => performBackup());

    ipcMain.handle('nero:launcher:restore-backup', async (_ev, payload) => {
      const name = String((payload && payload.name) || '');
      if (!name || name.includes('..') || !/^[a-zA-Z0-9._-]+\.zip$/.test(name)) {
        return { ok: false, error: 'Ungültiger Backup-Name.' };
      }
      const zip = path.join(backupDir(), name);
      if (!fs.existsSync(zip)) return { ok: false, error: 'Backup nicht gefunden.' };
      // Erst in einen Temp-Ordner entpacken, prüfen, dann den kompletten Datenordner ersetzen.
      // So verschwinden auch Einträge, die erst nach dem Backup erstellt wurden.
      const tmp = path.join(app.getPath('temp'), `nero-restore-${Date.now()}`);
      try {
        ensureDir(tmp);
        const script =
          "$ErrorActionPreference='Stop'; try { Expand-Archive -Path " +
          psQuote(zip) +
          ' -DestinationPath ' +
          psQuote(tmp) +
          " -Force; Write-Output 'NERO_OK' } catch { Write-Output ('NERO_ERR=' + $_.Exception.Message) }";
        const r = powershellFull(script, 120000);
        if (!r.stdout.includes('NERO_OK')) {
          return { ok: false, error: `Wiederherstellung fehlgeschlagen. ${r.stdout || r.stderr}`.trim() };
        }
        const entries = fs.readdirSync(tmp);
        if (!entries.length) return { ok: false, error: 'Das Backup ist leer.' };
        const target = dataDir();
        ensureDir(target);
        for (const e of fs.readdirSync(target)) {
          fs.rmSync(path.join(target, e), { recursive: true, force: true });
        }
        for (const e of entries) {
          fs.cpSync(path.join(tmp, e), path.join(target, e), { recursive: true, force: true });
        }
        invalidate();
        return { ok: true, message: `Backup ${name} wurde wiederhergestellt. Bitte Apps neu starten.` };
      } catch (e) {
        return { ok: false, error: `Wiederherstellung fehlgeschlagen: ${String((e && e.message) || e)}` };
      } finally {
        try {
          fs.rmSync(tmp, { recursive: true, force: true });
        } catch {
          /* Temp-Reste dürfen bleiben */
        }
      }
    });

    /* ---------------- Launcher-Einstellungen, Update-Center, PC-Erkennung ---------------- */

    function launcherSettings() {
      const cfg = loadConfig();
      const u = cfg.update || {};
      const b = cfg.backup || {};
      const ps = readPlatformSettings();
      const psAccent = /^#[0-9a-fA-F]{6}$/.test(String(ps.accent || '')) ? String(ps.accent).toUpperCase() : '';
      return {
        notifications: cfg.notifications !== false,
        splash: cfg.splash !== false,
        startPage: ['home', 'apps', 'updates', 'discovery', 'projects', 'extras', 'backup'].includes(cfg.startPage) ? cfg.startPage : 'home',
        updateCheck: ['manual', 'daily', 'weekly'].includes(u.check) ? u.check : 'daily',
        updateSource: normalizeUpdateSource(u.source),
        autoInstall: !!u.autoInstall,
        lastCheckedAt: typeof u.lastCheckedAt === 'number' ? u.lastCheckedAt : null,
        autoBackup: !!b.auto,
        backupDays: Math.min(30, Math.max(1, Number(b.days) || 7)),
        scanExtended: !!cfg.scanExtended,
        discoveryFolders: Array.isArray(cfg.discoveryFolders) ? cfg.discoveryFolders.filter((p) => typeof p === 'string') : [],
        accentColor: psAccent && psAccent !== '#00FF00' ? psAccent : '',
        bgColor: /^#[0-9a-fA-F]{6}$/.test(String(ps.bgColor || '')) ? String(ps.bgColor).toUpperCase() : '',
        panelColor: /^#[0-9a-fA-F]{6}$/.test(String(ps.panelColor || '')) ? String(ps.panelColor).toUpperCase() : '',
        bgDim: Math.min(90, Math.max(0, Math.round(Number.isFinite(Number(ps.bgDim)) ? Number(ps.bgDim) : 55))),
        bgImage: /^background\.(png|jpg|jpeg|webp|bmp|gif)$/i.test(String(ps.bgImage || '')) ? String(ps.bgImage) : '',
      };
    }

    function notifySystem(title, body) {
      try {
        const { Notification } = require('electron');
        if (Notification.isSupported()) new Notification({ title, body }).show();
      } catch {
        /* Benachrichtigungen sind optional */
      }
    }

    ipcMain.handle('nero:launcher:settings-get', () => ({ ok: true, settings: launcherSettings() }));
    ipcMain.handle('nero:launcher:settings-set', async (_ev, payload) => {
      const p = payload || {};
      const cfg = loadConfig();
      if (typeof p.notifications === 'boolean') cfg.notifications = p.notifications;
      if (typeof p.splash === 'boolean') cfg.splash = p.splash;
      if (typeof p.startPage === 'string' && ['home', 'apps', 'updates', 'discovery', 'projects', 'extras', 'backup'].includes(p.startPage)) {
        cfg.startPage = p.startPage;
      }
      cfg.update = cfg.update || {};
      if (typeof p.updateSource === 'string') {
        const src = p.updateSource.trim();
        if (src && !D.isAllowedUpdateUrl(src)) {
          return { ok: false, error: 'Bitte eine vollständige HTTPS-Adresse zu updates.json angeben.' };
        }
        cfg.update.source = normalizeUpdateSource(src);
      }
      if (['manual', 'daily', 'weekly'].includes(p.updateCheck)) cfg.update.check = p.updateCheck;
      if (typeof p.autoInstall === 'boolean') cfg.update.autoInstall = p.autoInstall;
      cfg.backup = cfg.backup || {};
      if (typeof p.autoBackup === 'boolean') cfg.backup.auto = p.autoBackup;
      if (p.backupDays != null) cfg.backup.days = Math.min(30, Math.max(1, Number(p.backupDays) || 7));
      if (typeof p.scanExtended === 'boolean') cfg.scanExtended = p.scanExtended;
      const hexOrEmpty = (v) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim().toUpperCase() : '');
      const appearancePatch = {};
      if (p.accentColor !== undefined) {
        if (p.accentColor && !hexOrEmpty(p.accentColor)) return { ok: false, error: 'Akzentfarbe muss ein Hex-Wert wie #00FF00 sein.' };
        appearancePatch.accent = hexOrEmpty(p.accentColor) || '#00FF00';
      }
      if (p.bgColor !== undefined) {
        if (p.bgColor && !hexOrEmpty(p.bgColor)) return { ok: false, error: 'Hintergrundfarbe muss ein Hex-Wert wie #070A09 sein.' };
        appearancePatch.bgColor = hexOrEmpty(p.bgColor);
      }
      if (p.panelColor !== undefined) {
        if (p.panelColor && !hexOrEmpty(p.panelColor)) return { ok: false, error: 'Flächenfarbe muss ein Hex-Wert wie #0F1513 sein.' };
        appearancePatch.panelColor = hexOrEmpty(p.panelColor);
      }
      if (p.bgDim != null) appearancePatch.bgDim = Math.min(90, Math.max(0, Math.round(Number(p.bgDim) || 0)));
      if (p.bgImage !== undefined) {
        if (p.bgImage === '' || (typeof p.bgImage === 'string' && /^background\.(png|jpg|jpeg|webp|bmp|gif)$/i.test(p.bgImage))) {
          appearancePatch.bgImage = p.bgImage;
        }
      }
      saveConfig(cfg);
      if (Object.keys(appearancePatch).length) await patchPlatformSettings(appearancePatch);
      return { ok: true, settings: launcherSettings() };
    });

    /* ---------------- Erscheinungsbild: gemeinsame Speicherung in platform.json ---------------- */

    ipcMain.handle('nero:launcher:appearance-image-pick', () => pickAppearanceImage());
    ipcMain.handle('nero:launcher:appearance-image-clear', () => clearAppearanceImage());
    ipcMain.handle('nero:launcher:appearance-image-get', () => getAppearanceImage());

    function updateLogFile() {
      return path.join(dataDir(), 'update-log.json');
    }

    function readUpdateLog() {
      try {
        const raw = JSON.parse(fs.readFileSync(updateLogFile(), 'utf8'));
        const entries = Array.isArray(raw && raw.entries) ? raw.entries : Array.isArray(raw) ? raw : [];
        return { version: 1, entries: entries.filter((e) => e && typeof e === 'object').slice(0, 200) };
      } catch {
        return { version: 1, entries: [] };
      }
    }

    function appendUpdateLog(entry) {
      try {
        const log = readUpdateLog();
        log.entries.unshift({ ts: Date.now(), ...entry });
        log.entries = log.entries.slice(0, 200);
        ensureDir(dataDir());
        const tmp = updateLogFile() + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(log, null, 2), 'utf8');
        fs.renameSync(tmp, updateLogFile());
      } catch {
        /* Protokoll ist optional */
      }
    }

    function readChecksums() {
      const rel = effectiveReleaseDir();
      const candidates = rel ? [path.join(rel, 'SHA256SUMS.txt'), path.join(path.dirname(rel), 'SHA256SUMS.txt')] : [];
      for (const f of candidates) {
        try {
          if (fs.existsSync(f)) return D.parseChecksums(fs.readFileSync(f, 'utf8'));
        } catch {
          /* nächste Datei versuchen */
        }
      }
      return {};
    }

    async function sha256File(filePath) {
      return await new Promise((resolve, reject) => {
        const h = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath);
        stream.on('error', reject);
        stream.on('data', (d) => h.update(d));
        stream.on('end', () => resolve(h.digest('hex')));
      });
    }

    const hashCache = new Map();
    async function cachedSha256(filePath) {
      try {
        const stat = fs.statSync(filePath);
        const key = `${filePath}|${stat.size}|${stat.mtimeMs}`;
        if (hashCache.has(key)) return hashCache.get(key);
        const hash = await sha256File(filePath);
        hashCache.set(key, hash);
        return hash;
      } catch {
        return null;
      }
    }

    /* ---------------- Cloud-Update-Quelle ---------------- */

    function cloudUpdatesFile() {
      return path.join(dataDir(), 'cloud-updates.json');
    }

    function cloudSourceUrl() {
      const cfg = loadConfig();
      return normalizeUpdateSource(cfg.update && cfg.update.source);
    }

    function readCloudCache() {
      try {
        const c = JSON.parse(fs.readFileSync(cloudUpdatesFile(), 'utf8'));
        if (!c || c.version !== 1 || typeof c.url !== 'string') return null;
        return c;
      } catch {
        return null;
      }
    }

    function writeCloudCache(cache) {
      try {
        ensureDir(dataDir());
        const tmp = cloudUpdatesFile() + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(cache, null, 2), 'utf8');
        fs.renameSync(tmp, cloudUpdatesFile());
      } catch {
        /* Cache ist optional */
      }
      cloudCache = { at: 0, url: '', value: null };
    }

    function cloudState() {
      const url = cloudSourceUrl();
      const now = Date.now();
      if (cloudCache.value && cloudCache.url === url && now - cloudCache.at < CACHE_TTL.cloud) return cloudCache.value;
      const empty = { configured: !!url, url, fetchedAt: null, generatedAt: null, error: null, apps: [] };
      let value = empty;
      const cache = url ? readCloudCache() : null;
      if (cache && cache.url === url) {
        value = {
          ...empty,
          fetchedAt: typeof cache.fetchedAt === 'number' ? cache.fetchedAt : null,
          generatedAt: typeof cache.generatedAt === 'number' ? cache.generatedAt : null,
          error: typeof cache.error === 'string' ? cache.error : null,
          apps: Array.isArray(cache.apps) ? cache.apps : [],
        };
      }
      cloudCache = { at: Date.now(), url, value };
      return value;
    }

    /** Lädt updates.json von der eingetragenen Cloud-Adresse und merkt sich das Ergebnis. */
    async function fetchCloudUpdates() {
      const url = cloudSourceUrl();
      if (!url) return { ok: false, error: 'Keine Update-Quelle eingerichtet.' };
      if (!D.isAllowedUpdateUrl(url)) return { ok: false, error: 'Die Update-Quelle muss eine HTTPS-Adresse sein.' };
      const prev = readCloudCache();
      const keep = prev && prev.url === url ? prev : null;
      const fail = (error) => {
        writeCloudCache({
          version: 1,
          url,
          fetchedAt: keep ? keep.fetchedAt || null : null,
          generatedAt: keep ? keep.generatedAt || null : null,
          error,
          apps: keep && Array.isArray(keep.apps) ? keep.apps : [],
        });
        return { ok: false, error };
      };
      if (typeof fetch !== 'function') return fail('Netzwerkfunktion ist nicht verfügbar.');
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 15000);
      try {
        const res = await fetch(url, {
          signal: ctrl.signal,
          headers: { accept: 'application/json', 'cache-control': 'no-cache' },
        });
        if (!res.ok) return fail(`Server antwortet mit HTTP ${res.status}.`);
        // Umleitungen dürfen nicht von HTTPS auf ungesichertes HTTP wechseln.
        if (res.url && !D.isAllowedUpdateUrl(res.url)) return fail('Die Update-Quelle leitet auf eine unzulässige Adresse um.');
        if (Number(res.headers.get('content-length') || 0) > 1024 * 1024) return fail('Manifest ist zu groß (max. 1 MB).');
        let text = '';
        let bytes = 0;
        const decoder = new TextDecoder();
        for await (const chunk of res.body) {
          bytes += chunk.length;
          if (bytes > 1024 * 1024) return fail('Manifest ist zu groß (max. 1 MB).');
          text += decoder.decode(chunk, { stream: true });
        }
        text += decoder.decode();
        let parsed;
        try {
          parsed = JSON.parse(text);
        } catch {
          return fail('Manifest ist kein gültiges JSON.');
        }
        const check = D.parseUpdateManifest(parsed, url);
        if (!check.ok) return fail(check.error || 'Manifest ist ungültig.');
        const now = Date.now();
        writeCloudCache({
          version: 1,
          url,
          fetchedAt: now,
          generatedAt: check.generatedAt || now,
          error: null,
          apps: check.apps,
        });
        return { ok: true, fetchedAt: now, apps: check.apps };
      } catch (e) {
        return fail(
          ctrl.signal.aborted
            ? 'Zeitüberschreitung beim Abruf der Update-Quelle.'
            : `Abruf fehlgeschlagen: ${String((e && e.message) || e)}`,
        );
      } finally {
        clearTimeout(timer);
      }
    }

    /** Cloud-Eintrag für eine App, wenn er neuer ist als das lokale Angebot (oder lokal fehlt). */
    function cloudOfferFor(appId, localLatestVersion, localAvailable) {
      const cloud = cloudState();
      if (!cloud.configured || !cloud.apps.length) return null;
      const entry = cloud.apps.find((a) => a && a.appId === appId);
      return D.chooseCloudOffer(entry, localLatestVersion, localAvailable);
    }

    function cloudOfferForOperate(appId) {
      const def = MANIFEST.find((a) => a.id === appId);
      if (!def) return null;
      const st = findApp(appId);
      const localAvailable = !!(st && (st.installerAvailable || st.portableAvailable));
      return cloudOfferFor(appId, def.version, localAvailable);
    }

    /** Cloud-Pakete (aktuelle und Vorgängerversion), die älter als die installierte Version sind (für Rollback). */
    function cloudRollbackFor(appId, installedVersion) {
      const cloud = cloudState();
      if (!cloud.configured || !cloud.apps.length || !installedVersion) return [];
      const entry = cloud.apps.find((a) => a && a.appId === appId);
      if (!entry) return [];
      const seen = new Set();
      return [entry, ...(Array.isArray(entry.previous) ? entry.previous : [])].filter((p) => {
        if (!p || !p.sha256 || !p.url || typeof p.version !== 'string') return false;
        if (D.compareVersions(p.version, installedVersion) >= 0) return false;
        if (seen.has(p.version)) return false;
        seen.add(p.version);
        return true;
      });
    }

    /** Meldet Download-Fortschritt an das Fenster, das die Aktion gestartet hat (höchstens ~8-mal pro Sekunde). */
    function progressSender(ev, appId) {
      let lastAt = 0;
      let lastPhase = '';
      let lastReceived = -1;
      return (p) => {
        try {
          const phase = p && p.phase === 'install' ? 'install' : 'download';
          const received = Number(p && p.received) || 0;
          const total = p && p.total != null ? Number(p.total) || null : null;
          const now = Date.now();
          const finished = total != null && received >= total;
          if (phase === lastPhase && !finished && lastReceived >= 0 && now - lastAt < 120) return;
          lastAt = now;
          lastPhase = phase;
          lastReceived = received;
          if (ev && ev.sender && !ev.sender.isDestroyed()) {
            ev.sender.send('nero:launcher:update-progress', { appId, phase, received, total });
          }
        } catch {
          /* Fortschritt ist optional */
        }
      };
    }

    async function downloadCloudFile(url, dest, expectedSha, maxBytes = 800 * 1024 * 1024, onProgress = null) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10 * 60 * 1000);
      const part = dest + '.part';
      let stream = null;
      let streamError = null;
      try {
        const res = await fetch(url, { signal: ctrl.signal });
        if (!res.ok) return { ok: false, error: `Download fehlgeschlagen (HTTP ${res.status}).` };
        if (res.url && !D.isAllowedUpdateUrl(res.url)) {
          return { ok: false, error: 'Der Download leitet auf eine unzulässige Adresse um.' };
        }
        const len = Number(res.headers.get('content-length') || 0);
        if (len && len > maxBytes) return { ok: false, error: 'Datei ist zu groß.' };
        ensureDir(path.dirname(dest));
        stream = fs.createWriteStream(part);
        stream.on('error', (e) => {
          streamError = e;
        });
        const hash = crypto.createHash('sha256');
        let total = 0;
        if (typeof onProgress === 'function') onProgress({ phase: 'download', received: 0, total: len || null });
        for await (const chunk of res.body) {
          if (streamError) throw streamError;
          total += chunk.length;
          if (total > maxBytes) throw new Error('Datei ist zu groß.');
          hash.update(chunk);
          if (typeof onProgress === 'function') onProgress({ phase: 'download', received: total, total: len || null });
          if (!stream.write(chunk)) {
            await new Promise((resolve, reject) => {
              stream.once('drain', resolve);
              stream.once('error', reject);
            });
          }
        }
        await new Promise((resolve, reject) => {
          if (streamError) return reject(streamError);
          stream.once('error', reject);
          stream.end(resolve);
        });
        stream = null;
        const actual = hash.digest('hex');
        if (actual !== expectedSha) {
          try {
            fs.rmSync(part, { force: true });
          } catch {
            /* ignore */
          }
          return { ok: false, error: 'Prüfsumme des Downloads stimmt nicht – Datei wurde verworfen.' };
        }
        fs.renameSync(part, dest);
        return { ok: true, path: dest, bytes: total };
      } catch (e) {
        try {
          if (stream) stream.destroy();
        } catch {
          /* ignore */
        }
        try {
          fs.rmSync(part, { force: true });
        } catch {
          /* ignore */
        }
        return {
          ok: false,
          error: ctrl.signal.aborted
            ? 'Download abgebrochen (Zeitüberschreitung).'
            : `Download fehlgeschlagen: ${String((e && e.message) || e)}`,
        };
      } finally {
        clearTimeout(timer);
      }
    }

    /** Lädt das Cloud-Paket einer App herunter (oder nutzt eine bereits geprüfte Kopie). */
    async function ensureCloudPackage(appId, onProgress = null) {
      let offer = null;
      if (appId === 'nerolauncher') {
        const rel = effectiveReleaseDir();
        let files = [];
        try {
          files = (rel ? fs.readdirSync(rel) : []).filter((f) => /^NeroLauncher-Setup-\d+(?:\.\d+){1,3}\.exe$/i.test(f));
        } catch {
          files = [];
        }
        files.sort((a, b) => D.compareVersions(D.installerVersionFromName(b), D.installerVersionFromName(a)));
        const localLatest = files[0] ? D.installerVersionFromName(files[0]) || app.getVersion() : app.getVersion();
        offer = cloudOfferFor('nerolauncher', localLatest, !!files[0]);
      } else {
        offer = cloudOfferForOperate(appId);
      }
      if (!offer) return { ok: false, error: 'Kein Cloud-Paket für dieses Programm verfügbar.' };
      if (!offer.sha256) {
        return { ok: false, error: 'Im Cloud-Manifest fehlt die SHA-256-Prüfsumme – Download abgebrochen.' };
      }
      const dest = path.join(dataDir(), 'downloads', path.basename(offer.file));
      try {
        if (fs.existsSync(dest)) {
          const actual = await sha256File(dest);
          if (actual === offer.sha256) return { ok: true, path: dest, cached: true };
          fs.rmSync(dest, { force: true });
        }
      } catch {
        /* neu laden */
      }
      const dl = await downloadCloudFile(offer.url, dest, offer.sha256, undefined, onProgress);
      if (!dl.ok) return dl;
      return { ok: true, path: dl.path };
    }

    function rollbackCandidatesFor(appDef, currentVersion) {
      const rel = effectiveReleaseDir();
      if (!rel || !appDef) return [];
      let files = [];
      try {
        files = fs.readdirSync(rel);
      } catch {
        files = [];
      }
      return D.rollbackCandidates(appDef, files, currentVersion)
        .map((c) => ({ ...c, path: path.join(rel, c.file) }))
        .filter((c) => {
          try {
            return fs.existsSync(c.path) && fs.statSync(c.path).isFile();
          } catch {
            return false;
          }
        });
    }

    async function updateCenterState() {
      const status = getStatus(true);
      const rel = effectiveReleaseDir();
      const checksums = readChecksums();
      const checksumsAvailable = Object.keys(checksums).length > 0;
      const apps = status.apps.map((app) => {
        const def = MANIFEST.find((a) => a.id === app.id);
        const fileAvailable = !!(app.installerAvailable || app.portableAvailable);
        const localFile = fileAvailable ? (app.portable ? app.portableExe || null : app.installer || null) : null;
        const localLatest = app.version || (localFile ? D.installerVersionFromName(localFile) : null);
        const offer = cloudOfferFor(app.id, localLatest, fileAvailable);
        const installerFile = offer ? offer.file : localFile;
        const installerVersion = offer ? offer.version : localFile ? D.installerVersionFromName(localFile) || app.version : null;
        const installedVersion = app.installed ? app.installedVersion || (app.source === 'portable-release' ? app.version : null) : null;
        const latestVersion = offer ? offer.version : app.version || installerVersion;
        const updateAvailable = !!(app.installed && installedVersion && D.compareVersions(installedVersion, latestVersion) < 0);
        const packageFromCloud = !!offer;
        const installAvailable = !app.installed && (fileAvailable || packageFromCloud);
        let stateKey = 'no-package';
        if (updateAvailable) stateKey = 'update';
        else if (app.installed) stateKey = 'current';
        else if (installAvailable) stateKey = 'install';
        else if (app.runnable) stateKey = 'portable';
        const localRollback = app.installed ? rollbackCandidatesFor(def || app, installedVersion) : [];
        const cloudRollback = app.installed ? cloudRollbackFor(app.id, installedVersion) : [];
        const rollback = [
          ...localRollback.map((r) => ({ file: r.file, version: r.version, source: 'local' })),
          ...cloudRollback
            .filter((c) => !localRollback.some((r) => D.compareVersions(r.version, c.version) === 0))
            .map((c) => ({ file: c.file, version: c.version, source: 'cloud' })),
        ];
        const expected = installerFile ? (offer ? offer.sha256 : D.checksumFor(checksums, installerFile)) : null;
        return {
          appId: app.id,
          name: app.name,
          description: app.description,
          accent: app.accent,
          iconKey: app.iconKey,
          installed: app.installed,
          runnable: app.runnable,
          running: app.running,
          source: app.source,
          installedVersion,
          latestVersion,
          installerFile,
          installerVersion,
          portable: !!app.portable,
          installerAvailable: fileAvailable,
          packageFromCloud,
          cloud: offer
            ? { version: offer.version, file: offer.file, url: offer.url, sha256: offer.sha256 || null, size: offer.size || null, notes: offer.notes || '' }
            : null,
          state: stateKey,
          updateAvailable,
          installAvailable,
          checksumExpected: expected,
          checksumAvailable: !!expected,
          rollback: rollback.map((r) => ({ file: r.file, version: r.version, source: r.source })),
          history: RELEASE_NOTES[app.id] || [],
          exePath: app.exePath,
        };
      });
      const ls = launcherSettings();
      // Nero Launcher selbst (Selbst-Update aus dem Release-Ordner)
      const selfFiles = [];
      try {
        for (const f of rel ? fs.readdirSync(rel) : []) {
          if (/^NeroLauncher-Setup-\d+(?:\.\d+){1,3}\.exe$/i.test(f)) selfFiles.push(f);
        }
      } catch {
        /* Release-Ordner fehlt */
      }
      selfFiles.sort((a, b) => D.compareVersions(D.installerVersionFromName(b), D.installerVersionFromName(a)));
      const selfFile = selfFiles[0] || null;
      const selfLocalLatest = selfFile ? D.installerVersionFromName(selfFile) || app.getVersion() : app.getVersion();
      const selfOffer = cloudOfferFor('nerolauncher', selfLocalLatest, !!selfFile);
      const selfLatest = selfOffer ? selfOffer.version : selfLocalLatest;
      const selfCurrent = app.getVersion();
      const selfInstalled = path.basename(process.execPath).toLowerCase() === 'nerolauncher.exe';
      const selfInstallerFile = selfOffer ? selfOffer.file : selfFile;
      const selfExpected = selfInstallerFile ? (selfOffer ? selfOffer.sha256 : D.checksumFor(checksums, selfInstallerFile)) : null;
      const selfEntry = {
        appId: 'nerolauncher',
        name: 'Nero Launcher',
        description: 'Zentrale Plattform – Selbst-Update aus dem Release-Ordner oder der Cloud-Quelle.',
        accent: '#00FF00',
        iconKey: 'launcher',
        installed: true,
        runnable: true,
        running: true,
        source: selfInstalled ? 'installer' : 'portable',
        installedVersion: selfCurrent,
        latestVersion: selfLatest,
        installerFile: selfInstallerFile,
        installerVersion: selfInstallerFile ? selfLatest : null,
        portable: false,
        installerAvailable: !!selfFile,
        packageFromCloud: !!selfOffer,
        cloud: selfOffer
          ? { version: selfOffer.version, file: selfOffer.file, url: selfOffer.url, sha256: selfOffer.sha256 || null, size: selfOffer.size || null, notes: selfOffer.notes || '' }
          : null,
        state: D.compareVersions(selfCurrent, selfLatest) < 0 ? 'update' : 'current',
        updateAvailable: D.compareVersions(selfCurrent, selfLatest) < 0,
        installAvailable: false,
        checksumExpected: selfExpected,
        checksumAvailable: !!selfExpected,
        rollback: [],
        history: RELEASE_NOTES.nerolauncher || [],
        exePath: process.execPath,
        selfUpdate: true,
      };
      const cs = cloudState();
      return {
        ok: true,
        generatedAt: Date.now(),
        releaseDir: rel,
        releaseDirExists: releaseDirExists(),
        checksumsAvailable,
        apps: [selfEntry, ...apps],
        history: readUpdateLog().entries,
        schedule: { check: ls.updateCheck, autoInstall: ls.autoInstall, lastCheckedAt: ls.lastCheckedAt },
        cloud: {
          configured: cs.configured,
          url: cs.url,
          fetchedAt: cs.fetchedAt,
          generatedAt: cs.generatedAt,
          error: cs.error,
          appCount: cs.apps.length,
        },
        pendingUpdates: apps.filter((a) => a.updateAvailable).length,
        installableCount: apps.filter((a) => a.installAvailable).length,
      };
    }

    async function verifyPackage(payload) {
      const p = payload || {};
      const appDef = MANIFEST.find((a) => a.id === p.appId);
      const isSelf = p.appId === 'nerolauncher';
      if (!appDef && !isSelf) return { ok: false, error: 'Unbekannte App' };
      const kind = p.kind === 'apk' ? 'apk' : 'installer';
      let pathToCheck = null;
      if (kind === 'apk') {
        if (!appDef) return { ok: false, error: 'Für den Launcher gibt es keine APK-Prüfung.' };
        const st = findApp(appDef.id);
        pathToCheck = st && st.apkPath ? st.apkPath : null;
      } else {
        const rel = effectiveReleaseDir();
        if (isSelf) {
          let files = [];
          try {
            files = (rel ? fs.readdirSync(rel) : []).filter((f) => /^NeroLauncher-Setup-\d+(?:\.\d+){1,3}\.exe$/i.test(f));
          } catch {
            files = [];
          }
          files.sort((a, b) => D.compareVersions(D.installerVersionFromName(b), D.installerVersionFromName(a)));
          if (rel && files[0]) pathToCheck = path.join(rel, files[0]);
        } else {
          const fname = appDef.portable ? appDef.portableExe : appDef.installer;
          if (rel && fname) pathToCheck = path.join(rel, fname);
        }
      }
      if (!pathToCheck || !fs.existsSync(pathToCheck)) {
        return { ok: false, error: kind === 'apk' ? 'APK nicht gefunden.' : 'Installationspaket nicht gefunden.' };
      }
      const checksums = readChecksums();
      const expected = D.checksumFor(checksums, path.basename(pathToCheck));
      const actual = await cachedSha256(pathToCheck);
      if (!actual) return { ok: false, error: 'Datei konnte nicht gelesen werden.' };
      return {
        ok: expected ? actual === expected : true,
        verified: !!expected,
        hasExpected: !!expected,
        expected,
        actual,
        file: path.basename(pathToCheck),
        path: pathToCheck,
        message: expected
          ? actual === expected
            ? 'Prüfsumme stimmt.'
            : 'Prüfsumme stimmt NICHT – Paket wurde verändert.'
          : 'Keine Prüfsumme in SHA256SUMS.txt hinterlegt.',
      };
    }

    ipcMain.handle('nero:launcher:verify-package', async (_ev, payload) => verifyPackage(payload));

    // Stellt die neuesten Installer aus dem Release-Ordner samt updates.json für eine Cloud bereit.
    ipcMain.handle('nero:launcher:update-export', async () => {
      const rel = effectiveReleaseDir();
      if (!rel || !fs.existsSync(rel)) return { ok: false, error: 'Release-Ordner nicht gefunden.' };
      const outDir = path.join(docsRoot(), 'Cloud-Updates');
      try {
        ensureDir(outDir);
        let files = [];
        try {
          files = fs.readdirSync(rel);
        } catch {
          files = [];
        }
        const entries = [];
        const selfFiles = files
          .filter((f) => /^NeroLauncher-Setup-\d+(?:\.\d+){1,3}\.exe$/i.test(f))
          .sort((a, b) => D.compareVersions(D.installerVersionFromName(b), D.installerVersionFromName(a)));
        if (selfFiles[0]) {
          entries.push({ appId: 'nerolauncher', name: 'Nero Launcher', version: D.installerVersionFromName(selfFiles[0]), file: selfFiles[0] });
        }
        for (const def of MANIFEST) {
          const wanted = def.portable ? def.portableExe : def.installer;
          if (!wanted) continue;
          const actual = files.find((f) => f.toLowerCase() === String(wanted).toLowerCase());
          if (actual) entries.push({ appId: def.id, name: def.name, version: def.version, file: actual });
        }
        const manifestApps = [];
        for (const e of entries) {
          const src = path.join(rel, e.file);
          const dst = path.join(outDir, e.file);
          const sha = await cachedSha256(src);
          if (!sha) continue;
          let size = 0;
          try {
            size = fs.statSync(src).size;
          } catch {
            continue;
          }
          let needCopy = true;
          try {
            needCopy = !fs.existsSync(dst) || fs.statSync(dst).size !== size;
          } catch {
            needCopy = true;
          }
          if (needCopy) fs.copyFileSync(src, dst);
          manifestApps.push({ appId: e.appId, name: e.name, version: e.version, file: e.file, sha256: sha, size });
        }
        if (!manifestApps.length) return { ok: false, error: 'Keine Installationspakete im Release-Ordner gefunden.' };
        const manifest = { schema: 1, generatedAt: Date.now(), apps: manifestApps };
        fs.writeFileSync(path.join(outDir, 'updates.json'), JSON.stringify(manifest, null, 2), 'utf8');
        fs.writeFileSync(
          path.join(outDir, 'SHA256SUMS.txt'),
          manifestApps.map((a) => `${a.sha256}  ${a.file}`).join('\n') + '\n',
          'utf8',
        );
        await shell.openPath(outDir);
        return {
          ok: true,
          dir: outDir,
          count: manifestApps.length,
          message: `${manifestApps.length} Paket(e) für die Cloud vorbereitet: ${outDir}. Lade den ganzen Ordner hoch und trage die Adresse der updates.json als Update-Quelle ein.`,
        };
      } catch (e) {
        return { ok: false, error: `Export fehlgeschlagen: ${String((e && e.message) || e)}` };
      }
    });

    ipcMain.handle('nero:launcher:update-center', async () => updateCenterState());

    ipcMain.handle('nero:launcher:update-check', async (ev, payload) => {
      const p = payload || {};
      const cfg = loadConfig();
      cfg.update = cfg.update || {};
      const schedule = ['manual', 'daily', 'weekly'].includes(cfg.update.check) ? cfg.update.check : 'daily';
      const last = typeof cfg.update.lastCheckedAt === 'number' ? cfg.update.lastCheckedAt : 0;
      const interval = schedule === 'daily' ? 86400000 : schedule === 'weekly' ? 7 * 86400000 : 0;
      const due = p.force ? true : schedule === 'manual' ? false : !last || Date.now() - last >= interval;
      if (!due) {
        const before = await updateCenterState();
        return { ok: true, due: false, checkedAt: last, pendingUpdates: before.pendingUpdates, updated: [], message: 'Die nächste planmäßige Prüfung ist noch nicht fällig.' };
      }
      let cloud = null;
      if (cloudSourceUrl()) {
        const fetched = await fetchCloudUpdates();
        cloud = { ok: fetched.ok, error: fetched.error || null, apps: fetched.ok ? fetched.apps.length : 0 };
      }
      const before = await updateCenterState();
      cfg.update.lastCheckedAt = Date.now();
      saveConfig(cfg);
      const updated = [];
      if (p.force !== true && schedule !== 'manual' && cfg.update.autoInstall && p.auto !== false) {
        for (const a of D.batchUpdateTargets(before.apps)) {
          let override = null;
          if (a.packageFromCloud) {
            const pkg = await ensureCloudPackage(a.appId, progressSender(ev, a.appId));
            if (!pkg.ok) {
              updated.push({ appId: a.appId, ok: false, message: pkg.error || 'Cloud-Paket konnte nicht geladen werden.' });
              continue;
            }
            override = pkg.path;
            progressSender(ev, a.appId)({ phase: 'install', received: 0, total: null });
          } else {
            const ver = await verifyPackage({ appId: a.appId, kind: 'installer' });
            if (ver.hasExpected && !ver.ok) {
              updated.push({ appId: a.appId, ok: false, message: 'Prüfsumme stimmt nicht – Update übersprungen.' });
              continue;
            }
          }
          const st = findApp(a.appId);
          if (st && st.running) {
            updated.push({ appId: a.appId, ok: false, message: `${a.name} läuft noch – Update übersprungen.` });
            continue;
          }
          const result = await performOperate(a.appId, 'update', override);
          const after = result.ok ? findApp(a.appId) : null;
          appendUpdateLog({
            appId: a.appId,
            name: a.name,
            action: 'auto-update',
            fromVersion: a.installedVersion,
            toVersion: result.ok ? after?.installedVersion || a.latestVersion : null,
            ok: result.ok,
            message: result.message || result.error || '',
          });
          updated.push({ appId: a.appId, ok: result.ok, message: result.message || result.error || '' });
          if (cfg.notifications !== false) {
            notifySystem('Nero Update-Center', result.ok ? `${a.name} wurde automatisch aktualisiert.` : `${a.name}: ${result.error || 'Update fehlgeschlagen.'}`);
          }
        }
      }
      const parts = [];
      if (cloud && !cloud.ok) parts.push(`Cloud-Quelle nicht erreichbar: ${cloud.error}`);
      if (cloud && cloud.ok) parts.push(`Cloud-Quelle: ${cloud.apps} Eintrag/Einträge.`);
      return {
        ok: true,
        due: true,
        checkedAt: cfg.update.lastCheckedAt,
        pendingUpdates: before.pendingUpdates,
        updated,
        cloud,
        message: parts.join(' ') || undefined,
      };
    });

    // Startet den Installer eines neueren Launchers (Selbst-Update). Der Installer wird nur auf
    // ausdrückliche Nutzeraktion über die Windows-Shell geöffnet; die laufende App bleibt unberührt.
    ipcMain.handle('nero:launcher:run-self-update', async (ev) => {
      const rel = effectiveReleaseDir();
      let files = [];
      try {
        files = (rel ? fs.readdirSync(rel) : []).filter((f) => /^NeroLauncher-Setup-\d+(?:\.\d+){1,3}\.exe$/i.test(f));
      } catch {
        files = [];
      }
      files.sort((a, b) => D.compareVersions(D.installerVersionFromName(b), D.installerVersionFromName(a)));
      const newest = files[0] || null;
      const localLatest = newest ? D.installerVersionFromName(newest) || app.getVersion() : app.getVersion();
      const offer = cloudOfferFor('nerolauncher', localLatest, !!newest);
      let installerPath = rel && newest ? path.join(rel, newest) : null;
      let installerName = newest;
      let installerVersion = newest ? D.installerVersionFromName(newest) : null;
      if (offer) {
        const pkg = await ensureCloudPackage('nerolauncher', progressSender(ev, 'nerolauncher'));
        if (!pkg.ok) return { ok: false, error: pkg.error || 'Cloud-Paket konnte nicht geladen werden.' };
        installerPath = pkg.path;
        installerName = path.basename(pkg.path);
        installerVersion = offer.version;
      }
      if (!installerPath) {
        if (!cloudSourceUrl()) return { ok: false, error: 'Kein NeroLauncher-Installer im Release-Ordner gefunden.' };
        return { ok: true, upToDate: true, message: 'Nero Launcher ist bereits aktuell.' };
      }
      if (D.compareVersions(app.getVersion(), installerVersion || '0.0.0') >= 0) {
        return { ok: true, upToDate: true, message: 'Nero Launcher ist bereits aktuell.' };
      }
      if (!offer) {
        const checksums = readChecksums();
        const expected = D.checksumFor(checksums, installerName);
        if (expected) {
          const actual = await cachedSha256(installerPath);
          if (!actual || actual !== expected) return { ok: false, error: `Prüfsumme von ${installerName} stimmt nicht – Update abgebrochen.` };
        }
      }
      const err = await shell.openPath(installerPath);
      if (err) return { ok: false, error: `Installer konnte nicht geöffnet werden: ${err}` };
      return { ok: true, installer: installerName, message: `Installer ${installerName} wurde geöffnet. Bitte folge den Schritten und starte den Launcher danach neu.` };
    });

    ipcMain.handle('nero:launcher:update-all', async (ev) => {
      const state0 = await updateCenterState();
      const targets = D.batchUpdateTargets(state0.apps);
      if (!targets.length) return { ok: true, results: [], message: 'Alle Programme sind aktuell.' };
      const results = [];
      for (const a of targets) {
        let override = null;
        if (a.packageFromCloud) {
          const pkg = await ensureCloudPackage(a.appId, progressSender(ev, a.appId));
          if (!pkg.ok) {
            results.push({ appId: a.appId, name: a.name, ok: false, message: pkg.error || 'Cloud-Paket konnte nicht geladen werden.' });
            continue;
          }
          override = pkg.path;
          progressSender(ev, a.appId)({ phase: 'install', received: 0, total: null });
        } else {
          const ver = await verifyPackage({ appId: a.appId, kind: 'installer' });
          if (ver.hasExpected && !ver.ok) {
            results.push({ appId: a.appId, name: a.name, ok: false, message: 'Prüfsumme stimmt nicht – Update übersprungen.' });
            continue;
          }
        }
        const st = findApp(a.appId);
        if (st && st.running) {
          results.push({ appId: a.appId, name: a.name, ok: false, message: `${a.name} läuft noch.` });
          continue;
        }
        const result = await performOperate(a.appId, 'update', override);
        const after = result.ok ? findApp(a.appId) : null;
        appendUpdateLog({
          appId: a.appId,
          name: a.name,
          action: 'update',
          fromVersion: a.installedVersion,
          toVersion: result.ok ? after?.installedVersion || a.latestVersion : null,
          ok: result.ok,
          message: result.message || result.error || '',
        });
        results.push({ appId: a.appId, name: a.name, ok: result.ok, message: result.message || result.error || '' });
      }
      return { ok: results.every((r) => r.ok), results };
    });

    ipcMain.handle('nero:launcher:rollback', async (_ev, payload) => {
      const p = payload || {};
      const appDef = MANIFEST.find((a) => a.id === p.appId);
      if (!appDef) return { ok: false, error: 'Unbekannte App' };
      if (!isWin) return { ok: false, error: 'Rollback ist nur unter Windows verfügbar.' };
      const st = findApp(appDef.id);
      if (!st || !st.installed) return { ok: false, error: `${appDef.name} ist nicht installiert.` };
      if (st.running) return { ok: false, error: `${appDef.name} läuft noch. Bitte zuerst schließen.` };
      const local = rollbackCandidatesFor(appDef, st.installedVersion || null);
      const cloudCandidates = cloudRollbackFor(appDef.id, st.installedVersion || null);
      const picked = D.pickRollbackCandidate(local, cloudCandidates, p.file);
      if (!picked) {
        return { ok: false, error: 'Keine frühere Version im Release-Ordner oder in der Cloud-Quelle gefunden.' };
      }
      if (p.version && D.compareVersions(String(p.version), picked.version) !== 0) {
        return { ok: false, error: 'Version und Datei passen nicht zusammen.' };
      }
      const chosen = { file: picked.file, version: picked.version, path: null };
      let cloudPkg = null;
      if (picked.source === 'cloud') {
        cloudPkg = picked.package;
      } else {
        const localHit = local.find((c) => c.file.toLowerCase() === chosen.file.toLowerCase());
        if (!localHit || !localHit.path) return { ok: false, error: 'Die gewählte Rollback-Datei ist nicht verfügbar.' };
        chosen.path = localHit.path;
      }
      let installerPath = chosen.path;
      if (cloudPkg) {
        if (!cloudPkg.sha256 || !cloudPkg.url) {
          return { ok: false, error: 'Für die Rollback-Version fehlt die SHA-256-Prüfsumme in der Cloud-Quelle.' };
        }
        const dest = path.join(dataDir(), 'downloads', path.basename(cloudPkg.file));
        let cachedOk = false;
        try {
          if (fs.existsSync(dest)) {
            const actual = await sha256File(dest);
            cachedOk = actual === cloudPkg.sha256;
            if (!cachedOk) fs.rmSync(dest, { force: true });
          }
        } catch {
          cachedOk = false;
        }
        if (!cachedOk) {
          progressSender(_ev, appDef.id)({ phase: 'download', received: 0, total: cloudPkg.size || null });
          const dl = await downloadCloudFile(cloudPkg.url, dest, cloudPkg.sha256, undefined, progressSender(_ev, appDef.id));
          if (!dl.ok) return { ok: false, error: dl.error || 'Rollback-Paket konnte nicht geladen werden.' };
        }
        installerPath = dest;
        progressSender(_ev, appDef.id)({ phase: 'install', received: 0, total: null });
      } else {
        const checksums = readChecksums();
        const expected = D.checksumFor(checksums, chosen.file);
        if (expected) {
          const actual = await cachedSha256(chosen.path);
          if (!actual || actual !== expected) {
            return { ok: false, error: `Prüfsumme von ${chosen.file} stimmt nicht – Rollback abgebrochen.` };
          }
        }
      }
      const fromVersion = st.installedVersion || null;
      const res = await performOperate(appDef.id, 'install', installerPath);
      const after = res.ok ? findApp(appDef.id) : null;
      appendUpdateLog({
        appId: appDef.id,
        name: appDef.name,
        action: 'rollback',
        fromVersion,
        toVersion: res.ok ? after?.installedVersion || chosen.version : null,
        ok: res.ok,
        message: res.ok ? `Rollback auf ${chosen.version} (${chosen.file}${cloudPkg ? ', Cloud-Quelle' : ''})` : res.error || '',
      });
      return res.ok
        ? { ok: true, version: chosen.version, file: chosen.file, message: `Rollback erfolgreich: ${appDef.name} ${chosen.version} ist installiert.` }
        : res;
    });

    ipcMain.handle('nero:launcher:device-info', () => {
      let disk = null;
      try {
        const st = typeof fs.statfsSync === 'function' ? fs.statfsSync((process.env.SystemDrive || 'C:') + '\\') : null;
        if (st) disk = { free: Number(st.bavail) * Number(st.bsize), total: Number(st.blocks) * Number(st.bsize) };
      } catch {
        /* Laufwerksinfo ist optional */
      }
      const cpus = os.cpus();
      return {
        ok: true,
        hostname: os.hostname(),
        platformLabel: process.platform === 'win32' ? 'Windows' : process.platform,
        osVersion: os.release(),
        arch: process.arch,
        cpuModel: (cpus[0] || {}).model || '',
        cpuCount: cpus.length,
        totalMem: os.totalmem(),
        freeMem: os.freemem(),
        uptime: os.uptime(),
        systemDrive: process.env.SystemDrive || 'C:',
        disk,
        dataDir: dataDir(),
        docsDir: docsRoot(),
      };
    });

    ipcMain.handle('nero:launcher:autostart-get', () => {
      if (!isWin) return { ok: true, supported: false, enabled: false };
      try {
        return { ok: true, supported: true, enabled: !!app.getLoginItemSettings().openAtLogin };
      } catch (e) {
        return { ok: false, supported: true, enabled: false, error: String((e && e.message) || e) };
      }
    });

    ipcMain.handle('nero:launcher:autostart-set', (_ev, payload) => {
      if (!isWin) return { ok: false, supported: false, error: 'Autostart ist nur unter Windows verfügbar.' };
      const enabled = !!(payload && payload.enabled);
      try {
        app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath, args: [] });
        const settings = app.getLoginItemSettings();
        return { ok: true, supported: true, enabled: !!settings.openAtLogin };
      } catch (e) {
        return { ok: false, supported: true, error: String((e && e.message) || e) };
      }
    });

    /* PC-Erkennung (inkl. Nero Launcher selbst) */
    const launcherSelf = {
      id: 'nerolauncher',
      name: 'Nero Launcher',
      productName: 'NeroLauncher',
      packageName: 'app.nero.launcher',
      version: app.getVersion(),
      installer: `NeroLauncher-Setup-${app.getVersion()}.exe`,
      apk: `NeroLauncher-${app.getVersion()}-android.apk`,
      extensions: [],
      portable: false,
      description: 'Zentrale Plattform',
    };
    const discovery = createDiscoveryScanner({
      manifest: [launcherSelf, ...MANIFEST],
      getConfig: loadConfig,
      docsRoot,
      dataDir,
      backupDir,
      effectiveReleaseDir,
    });

    ipcMain.handle('nero:launcher:discovery-start', async (_ev, payload) => {
      if (!isWin) return { ok: false, error: 'Der PC-Scan ist nur unter Windows verfügbar.' };
      const p = payload || {};
      const cfg = loadConfig();
      return discovery.start({
        extended: p.extended != null ? !!p.extended : !!cfg.scanExtended,
        includeExternal: !!p.includeExternal,
      });
    });

    ipcMain.handle('nero:launcher:discovery-status', () => ({ ok: true, ...discovery.status() }));
    ipcMain.handle('nero:launcher:discovery-cancel', () => discovery.cancel());

    ipcMain.handle('nero:launcher:discovery-folders-pick', async () => {
      const res = await dialog.showOpenDialog({
        title: 'Zusätzlichen Ordner für den PC-Scan wählen',
        properties: ['openDirectory'],
      });
      if (res.canceled || !res.filePaths.length) return { cancelled: true };
      const dir = res.filePaths[0];
      const cfg = loadConfig();
      const folders = Array.isArray(cfg.discoveryFolders) ? cfg.discoveryFolders : [];
      if (!folders.some((f) => f.toLowerCase() === dir.toLowerCase())) folders.push(dir);
      cfg.discoveryFolders = folders;
      saveConfig(cfg);
      return { ok: true, path: dir, folders: cfg.discoveryFolders, settings: launcherSettings() };
    });

    ipcMain.handle('nero:launcher:discovery-folders-remove', (_ev, payload) => {
      const dir = String((payload && payload.path) || '');
      const cfg = loadConfig();
      cfg.discoveryFolders = (Array.isArray(cfg.discoveryFolders) ? cfg.discoveryFolders : []).filter(
        (f) => f.toLowerCase() !== dir.toLowerCase(),
      );
      saveConfig(cfg);
      return { ok: true, folders: cfg.discoveryFolders, settings: launcherSettings() };
    });

    ipcMain.handle('nero:launcher:discovery-register', async (_ev, payload) => {
      const p = payload || {};
      if (p.appId === 'nerolauncher') {
        return { ok: true, alreadyIntegrated: true, message: 'Nero Launcher ist bereits aktiv.' };
      }
      const def = MANIFEST.find((a) => a.id === p.appId);
      if (!def) return { ok: false, error: 'Unbekannte App' };
      const scanned = discovery.status().result;
      const found = scanned && Array.isArray(scanned.apps) ? scanned.apps.find((a) => a.appId === def.id) : null;
      if (!found) return { ok: false, error: 'Kein Scan-Ergebnis vorhanden. Bitte zuerst scannen.' };
      const exePaths = Array.isArray(found.exePaths) ? found.exePaths : [];
      const chosen = p.exePath
        ? exePaths.find((x) => x.toLowerCase() === String(p.exePath).toLowerCase())
        : exePaths[0];
      if (!chosen) return { ok: false, error: `Die gewählte Datei wurde im Scan nicht als ${def.name} bestätigt.` };
      if (!fs.existsSync(chosen)) return { ok: false, error: 'Programmdatei nicht mehr vorhanden.' };
      if (!/\.exe$/i.test(chosen)) return { ok: false, error: 'Nur .exe-Dateien können registriert werden.' };
      const st = findApp(def.id);
      if (st && st.runnable && st.installed) {
        return { ok: true, alreadyIntegrated: true, exePath: st.exePath, message: `${def.name} ist bereits eingebunden (${st.exePath}).` };
      }
      const cfg = loadConfig();
      cfg.paths = cfg.paths || {};
      cfg.paths[def.id] = chosen;
      saveConfig(cfg);
      invalidate();
      return { ok: true, exePath: chosen, message: `${def.name} wurde in den Launcher aufgenommen: ${chosen}` };
    });

    /* Automatisches Backup (optional, Einstellungen -> Backup) */
    const autoBackupTimer = setTimeout(async () => {
      try {
        const cfg = loadConfig();
        const b = cfg.backup || {};
        if (!b.auto) return;
        const days = Math.min(30, Math.max(1, Number(b.days) || 7));
        const newest = listBackups()[0] || null;
        if (newest && Date.now() - newest.updatedAt < days * 86400000) return;
        const res = await performBackup();
        if (cfg.notifications !== false) {
          notifySystem('Nero Launcher', res.ok ? 'Automatisches Backup wurde erstellt.' : `Automatisches Backup fehlgeschlagen: ${res.error || ''}`);
        }
      } catch {
        /* Automatisches Backup darf den Start nie stören */
      }
    }, 4000);
    if (autoBackupTimer && typeof autoBackupTimer.unref === 'function') autoBackupTimer.unref();

    /* ---------------- Spiele & Programme (frei hinzufügbare Starts) ---------------- */

    function extrasFile() {
      return path.join(dataDir(), 'extras.json');
    }

    function loadExtras() {
      try {
        const raw = JSON.parse(fs.readFileSync(extrasFile(), 'utf8'));
        const items = Array.isArray(raw && raw.items) ? raw.items : Array.isArray(raw) ? raw : [];
        return items.filter((i) => i && typeof i.id === 'string' && typeof i.path === 'string');
      } catch {
        return [];
      }
    }

    function saveExtras(items) {
      ensureDir(dataDir());
      const tmp = extrasFile() + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ version: 1, items }, null, 2), 'utf8');
      fs.renameSync(tmp, extrasFile());
    }

    /** Zerlegt eine Argumentzeile; Anführungszeichen gruppieren Leerzeichen. */
    function parseArgsString(input) {
      const out = [];
      const s = String(input || '');
      let cur = '';
      let quote = null;
      let has = false;
      for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (quote) {
          if (ch === quote) quote = null;
          else cur += ch;
        } else if (ch === '"' || ch === "'") {
          quote = ch;
          has = true;
        } else if (/\s/.test(ch)) {
          if (has || cur.length) {
            out.push(cur);
            cur = '';
            has = false;
          }
        } else {
          cur += ch;
          has = true;
        }
      }
      if (has || cur.length) out.push(cur);
      return out;
    }

    function safeProcName(filePath) {
      const n = path.basename(String(filePath || '')).replace(/\.exe$/i, '');
      return /^[a-z0-9_. -]+$/i.test(n) ? n : null;
    }

    function runningNamesOf(procNames) {
      const set = new Set();
      if (!isWin) return set;
      const clean = procNames.filter((n) => /^[a-z0-9_. -]+$/i.test(n));
      if (!clean.length) return set;
      const cond = clean.map((n) => `$_.ProcessName -ieq ${psQuote(n)}`).join(' -or ');
      const out = powershell(`Get-Process | Where-Object { ${cond} } | Select-Object -ExpandProperty ProcessName`, 10000);
      for (const line of out.split(/\r?\n/)) {
        const n = line.trim().toLowerCase();
        if (n) set.add(n);
      }
      return set;
    }

    function normDir(p) {
      return String(p || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
    }

    /** Laufende Prozesse mit Pfad (für Steam-Spiele: Prozess liegt im Spielordner). */
    function processPaths() {
      const out = powershell(
        "Get-Process -ErrorAction SilentlyContinue | ForEach-Object { $p=$null; try { $p=$_.Path } catch {}; if($p){ $_.ProcessName + '|' + $p } }",
        10000,
      );
      const list = [];
      for (const line of out.split(/\r?\n/)) {
        const i = line.indexOf('|');
        if (i <= 0) continue;
        const name = line.slice(0, i).trim();
        const exe = normDir(line.slice(i + 1));
        if (name && exe) list.push({ name, path: exe });
      }
      return list;
    }

    function dirProcesses(procs, dir) {
      const root = normDir(dir);
      if (!root) return [];
      return procs.filter((p) => p.path.startsWith(root + '\\'));
    }

    async function iconDataUrl(filePath) {
      try {
        const img = await app.getFileIcon(filePath, { size: 'large' });
        if (img && !img.isEmpty()) return img.resize({ width: 40, height: 40 }).toDataURL();
      } catch {
        /* Symbol ist optional */
      }
      return null;
    }

    let extraNamesCache = { at: 0, set: new Set() };
    let extraNamesPending = null;
    let extraPathsCache = { at: 0, list: [] };
    let extraPathsPending = null;

    /** Alle laufenden Prozessnamen (ohne .exe) über tasklist – asynchron und kurz gecacht. */
    async function allRunningNamesAsync() {
      if (extraNamesCache.at && Date.now() - extraNamesCache.at < 1500) return extraNamesCache.set;
      if (!extraNamesPending) {
        extraNamesPending = runFileAsync('tasklist', ['/FO', 'CSV', '/NH'], 8000)
          .then((r) => {
            if (r.error) return extraNamesCache.set;
            const set = new Set();
            for (const f of parseTasklistCsv(r.stdout)) {
              const image = (f[0] || '').trim().toLowerCase();
              if (!/\.exe$/.test(image)) continue;
              set.add(image.replace(/\.exe$/, ''));
            }
            extraNamesCache = { at: Date.now(), set };
            return set;
          })
          .finally(() => {
            extraNamesPending = null;
          });
      }
      return extraNamesPending;
    }

    /** Alle laufenden Prozesse mit Pfad (für Steam-Spiele) – asynchron, 10 s gecacht. */
    async function processPathsAsync() {
      if (extraPathsCache.at && Date.now() - extraPathsCache.at < 10000) return extraPathsCache.list;
      if (!extraPathsPending) {
        extraPathsPending = runFileAsync(
          'powershell.exe',
          [
            '-NoProfile',
            '-ExecutionPolicy',
            'Bypass',
            '-Command',
            "Get-Process -ErrorAction SilentlyContinue | ForEach-Object { $p=$null; try { $p=$_.Path } catch {}; if($p){ $_.ProcessName + '|' + $p } }",
          ],
          10000,
        )
          .then((r) => {
            if (r.error) return extraPathsCache.list;
            const list = [];
            for (const line of r.stdout.split(/\r?\n/)) {
              const i = line.indexOf('|');
              if (i <= 0) continue;
              const name = line.slice(0, i).trim();
              const exe = normDir(line.slice(i + 1));
              if (name && exe) list.push({ name, path: exe });
            }
            extraPathsCache = { at: Date.now(), list };
            return list;
          })
          .finally(() => {
            extraPathsPending = null;
          });
      }
      return extraPathsPending;
    }

    /** Gemeinsame Statusberechnung für Spiele/Programme. */
    function buildExtrasStatus(items, running, procs) {
      return items
        .map((it) => {
          let exists = false;
          try {
            exists = fs.existsSync(it.path) && fs.statSync(it.path).isFile();
          } catch {
            exists = false;
          }
          const launcable = /\.(exe|lnk|bat|cmd)$/i.test(it.path);
          const proc = safeProcName(it.path);
          const runningNow = it.steamAppId && it.installDir
            ? dirProcesses(procs, it.installDir).length > 0
            : !!(exists && proc && running.has(proc.toLowerCase()));
          return {
            ...it,
            exists,
            runnable: exists && launcable,
            running: runningNow,
          };
        })
        .sort(
          (a, b) =>
            Number(!!b.favorite) - Number(!!a.favorite) ||
            (b.lastLaunchedAt || 0) - (a.lastLaunchedAt || 0) ||
            String(a.name).localeCompare(String(b.name), 'de'),
        );
    }

    function extrasWithStatus() {
      const items = loadExtras();
      const exeNames = items.filter((i) => /\.exe$/i.test(i.path)).map((i) => safeProcName(i.path)).filter(Boolean);
      const running = runningNamesOf(exeNames);
      const hasSteam = items.some((i) => i.steamAppId && i.installDir);
      const procs = hasSteam ? processPaths() : [];
      return buildExtrasStatus(items, running, procs);
    }

    async function extrasWithStatusAsync() {
      const items = loadExtras();
      const hasSteam = items.some((i) => i.steamAppId && i.installDir);
      const [running, procs] = await Promise.all([
        allRunningNamesAsync(),
        hasSteam ? processPathsAsync() : Promise.resolve([]),
      ]);
      return buildExtrasStatus(items, running, procs);
    }

    function guessKind(filePath) {
      const p = String(filePath || '').toLowerCase();
      return /steam|epic games|gog|game|spiel|ubisoft|battle\.net|riot/.test(p) ? 'game' : 'program';
    }

    ipcMain.handle('nero:launcher:extras-list', async () => ({ items: await extrasWithStatusAsync(), file: extrasFile() }));

    ipcMain.handle('nero:launcher:extras-pick', async () => {
      const res = await dialog.showOpenDialog({
        title: 'Spiel oder Programm wählen',
        properties: ['openFile'],
        filters: [
          { name: 'Programme & Verknüpfungen', extensions: ['exe', 'lnk', 'bat', 'cmd'] },
          { name: 'Alle Dateien', extensions: ['*'] },
        ],
      });
      if (res.canceled || !res.filePaths.length) return { cancelled: true };
      const p = res.filePaths[0];
      return {
        ok: true,
        path: p,
        name: path.basename(p).replace(/\.(exe|lnk|bat|cmd)$/i, ''),
        kind: guessKind(p),
      };
    });

    /** Legt einen Eintrag für „Spiele & Programme“ an (gemeinsam für Einzel- und Sammelübernahme). */
    function extraItemFrom(filePath, p, withFavorite) {
      const item = {
        id: 'extra-' + crypto.randomUUID(),
        name: String(p.name || '').trim().slice(0, 80) || path.basename(filePath).replace(/\.(exe|lnk|bat|cmd)$/i, ''),
        path: filePath,
        args: String(p.args || '').trim().slice(0, 500),
        kind: p.kind === 'game' ? 'game' : 'program',
        favorite: withFavorite ? !!p.favorite : false,
        addedAt: Date.now(),
        lastLaunchedAt: null,
        launchCount: 0,
        icon: null,
      };
      const steamAppId = /^\d{1,10}$/.test(String(p.steamAppId || '')) ? String(p.steamAppId) : '';
      const installDir = typeof p.installDir === 'string' ? p.installDir.trim().slice(0, 400) : '';
      if (steamAppId) item.steamAppId = steamAppId;
      if (steamAppId && installDir) item.installDir = installDir;
      return item;
    }

    function isExistingFile(filePath) {
      try {
        return !!filePath && fs.existsSync(filePath) && fs.statSync(filePath).isFile();
      } catch {
        return false;
      }
    }

    ipcMain.handle('nero:launcher:extras-add', async (_ev, payload) => {
      const p = payload || {};
      const filePath = String(p.path || '').trim();
      if (!filePath) return { ok: false, error: 'Kein Pfad angegeben.' };
      if (!isExistingFile(filePath)) return { ok: false, error: 'Datei nicht gefunden.' };
      const items = loadExtras();
      const item = extraItemFrom(filePath, p, true);
      const existing = APP_SCAN.findExisting(items, { target: filePath, args: item.args });
      if (existing) return { ok: true, item: existing, existing: true, message: `„${existing.name}“ ist bereits vorhanden.` };
      item.icon = await iconDataUrl(filePath);
      items.push(item);
      saveExtras(items);
      return { ok: true, item };
    });

    // Sammelübernahme aus dem PC-Scan: nur Klick im Dialog; vorhandene Einträge werden übersprungen.
    ipcMain.handle('nero:launcher:extras-add-many', async (_ev, payload) => {
      const list = Array.isArray(payload && payload.items) ? payload.items.slice(0, 200) : [];
      if (!list.length) return { ok: false, error: 'Keine Einträge ausgewählt.' };
      const items = loadExtras();
      let added = 0;
      for (const p of list) {
        const filePath = String((p && p.path) || '').trim();
        if (!isExistingFile(filePath)) continue;
        const item = extraItemFrom(filePath, p || {}, false);
        if (APP_SCAN.findExisting(items, { target: filePath, args: item.args })) continue;
        item.icon = await iconDataUrl(filePath);
        items.push(item);
        added++;
      }
      if (added) saveExtras(items);
      return { ok: true, added, message: added ? `${added} Eintrag/Einträge hinzugefügt.` : 'Alle ausgewählten Einträge sind bereits vorhanden.' };
    });

    ipcMain.handle('nero:launcher:extras-update', (_ev, payload) => {
      const p = payload || {};
      const items = loadExtras();
      const it = items.find((i) => i.id === p.id);
      if (!it) return { ok: false, error: 'Eintrag nicht gefunden.' };
      if (typeof p.name === 'string' && p.name.trim()) it.name = p.name.trim().slice(0, 80);
      if (typeof p.args === 'string') it.args = p.args.trim().slice(0, 500);
      if (p.kind === 'game' || p.kind === 'program') it.kind = p.kind;
      if (typeof p.favorite === 'boolean') it.favorite = p.favorite;
      if (typeof p.path === 'string' && p.path.trim() && p.path.trim() !== it.path) {
        const np = p.path.trim();
        if (!fs.existsSync(np) || !fs.statSync(np).isFile()) return { ok: false, error: 'Neue Datei nicht gefunden.' };
        it.path = np;
        // Ein geänderter Pfad ist kein Steam-Spiel mehr; alte Steam-Felder würden sonst falsch schließen.
        delete it.steamAppId;
        delete it.installDir;
      }
      saveExtras(items);
      return { ok: true };
    });

    ipcMain.handle('nero:launcher:extras-remove', (_ev, payload) => {
      const id = payload && payload.id;
      const items = loadExtras();
      const rest = items.filter((i) => i.id !== id);
      if (rest.length === items.length) return { ok: false, error: 'Eintrag nicht gefunden.' };
      saveExtras(rest);
      return { ok: true, message: 'Eintrag entfernt. Die Datei bleibt erhalten.' };
    });

    ipcMain.handle('nero:launcher:extras-launch', async (_ev, payload) => {
      const id = payload && payload.id;
      const items = loadExtras();
      const it = items.find((i) => i.id === id);
      if (!it) return { ok: false, error: 'Eintrag nicht gefunden.' };
      if (!fs.existsSync(it.path)) return { ok: false, error: `Datei nicht gefunden: ${it.path}` };
      const extraArgs = parseArgsString(it.args || '');
      try {
        const childEnv = { ...process.env };
        for (const key of Object.keys(childEnv)) {
          if (key.startsWith('NERO_SMOKE')) delete childEnv[key];
        }
        if (/\.exe$/i.test(it.path)) {
          const child = spawn(it.path, extraArgs, {
            cwd: path.dirname(it.path),
            detached: true,
            stdio: 'ignore',
            env: childEnv,
          });
          child.on('error', () => undefined);
          child.unref();
        } else {
          // .lnk/.bat/.cmd über die Windows-Shell öffnen (Argumente gelten nur für .exe).
          const err = await shell.openPath(it.path);
          if (err) return { ok: false, error: `Start fehlgeschlagen: ${err}` };
        }
      } catch (e) {
        return { ok: false, error: `Start fehlgeschlagen: ${String((e && e.message) || e)}` };
      }
      it.lastLaunchedAt = Date.now();
      it.launchCount = (it.launchCount || 0) + 1;
      saveExtras(items);
      return { ok: true, message: `${it.name} wird gestartet …` };
    });

    ipcMain.handle('nero:launcher:extras-close', async (_ev, payload) => {
      const id = payload && payload.id;
      const items = loadExtras();
      const it = items.find((i) => i.id === id);
      if (!it) return { ok: false, error: 'Eintrag nicht gefunden.' };
      if (it.steamAppId && it.installDir) {
        const names = [...new Set(dirProcesses(processPaths(), it.installDir).map((p) => p.name))];
        const clean = names.filter((n) => /^[a-z0-9_. -]+$/i.test(n));
        if (!clean.length) return { ok: true, stillRunning: false, message: `${it.name} läuft nicht.` };
        const forced = !!(payload && payload.force);
        const res = await closeProcesses(clean, forced);
        const still = dirProcesses(processPaths(), it.installDir).length > 0;
        return {
          ok: res.ok || !still,
          stillRunning: still,
          message: still
            ? forced
              ? `${it.name} konnte nicht beendet werden.`
              : `${it.name} reagiert nicht auf Schließen – Fenster ist noch offen.`
            : `${it.name} wurde beendet.`,
        };
      }
      if (!/\.exe$/i.test(it.path)) {
        return { ok: false, error: 'Schließen wird nur für .exe-Programme unterstützt.' };
      }
      const procName = safeProcName(it.path);
      if (!procName) return { ok: false, error: 'Ungültiger Prozessname.' };
      if (!runningNamesOf([procName]).has(procName.toLowerCase())) {
        return { ok: true, stillRunning: false, message: `${it.name} läuft nicht.` };
      }
      const forced = !!(payload && payload.force);
      const res = await closeProcesses([procName], forced);
      const still = res.stillRunning;
      return {
        ok: res.ok || !still,
        stillRunning: still,
        message: still
          ? forced
            ? `${it.name} konnte nicht beendet werden.`
            : `${it.name} reagiert nicht auf Schließen – Fenster ist noch offen.`
          : `${it.name} wurde beendet.`,
      };
    });

    // Nach Spielen und Programmen suchen (Startmenü, Desktop-Verknüpfungen, Registry); übernommen wird nur auf Klick.
    ipcMain.handle('nero:launcher:extras-scan', async () => {
      let res = null;
      try {
        res = APP_SCAN.scanApps();
      } catch (e) {
        return { ok: false, error: `Scan fehlgeschlagen: ${String((e && e.message) || e)}` };
      }
      const items = loadExtras();
      const apps = res.apps.map((a) => ({ ...a, already: !!APP_SCAN.findExisting(items, a) }));
      return { ok: true, count: apps.length, apps, durationMs: res.durationMs, errors: res.errors || [] };
    });

    ipcMain.handle('nero:launcher:extras-reveal', async (_ev, payload) => {
      const it = loadExtras().find((i) => i.id === (payload && payload.id));
      if (!it) return { ok: false, error: 'Datei nicht gefunden.' };
      if (it.steamAppId && it.installDir && fs.existsSync(it.installDir)) {
        const err = await shell.openPath(it.installDir);
        return err ? { ok: false, error: err } : { ok: true };
      }
      if (!fs.existsSync(it.path)) return { ok: false, error: 'Datei nicht gefunden.' };
      shell.showItemInFolder(it.path);
      return { ok: true };
    });

    ipcMain.handle('nero:launcher:search-files', async (_ev, payload) => {
      const query = String((payload && payload.query) || '').toLowerCase();
      const knownExt = new Set();
      for (const a of MANIFEST) for (const e of a.extensions) knownExt.add(e.toLowerCase());
      const results = [];
      const stack = [{ dir: docsRoot(), depth: 0 }];
      let visited = 0;
      while (stack.length && results.length < 200 && visited < 4000) {
        const { dir, depth } = stack.pop();
        let entries;
        try {
          entries = await fsp.readdir(dir, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const e of entries) {
          visited += 1;
          if (visited > 4000) break;
          const p = path.join(dir, e.name);
          if (e.isDirectory()) {
            if (depth < 5 && !e.name.startsWith('.') && e.name !== 'Backups') stack.push({ dir: p, depth: depth + 1 });
            continue;
          }
          if (!e.isFile()) continue;
          const m = /\.([a-z0-9]+)$/i.exec(e.name);
          if (!m || !knownExt.has(m[1].toLowerCase())) continue;
          if (query && !e.name.toLowerCase().includes(query) && !p.toLowerCase().includes(query)) continue;
          const appDef = MANIFEST.find((a) => a.extensions.includes(m[1].toLowerCase()));
          try {
            const st = await fsp.stat(p);
            results.push({ name: e.name, path: p, app: appDef ? appDef.id : null, size: st.size, updatedAt: st.mtimeMs });
          } catch {
            /* ignore */
          }
        }
      }
      results.sort((a, b) => b.updatedAt - a.updatedAt);
      return { results };
    });

    /* ---------------- NeroSwitch: konvertierte Dateien speichern/öffnen ---------------- */

    const switchDir = () => path.join(docsDir, 'NeroSwitch');
    const switchSafeName = (name) => {
      const base = path.basename(String(name || '')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
      if (!base) return '';
      return base.length > 180 ? base.slice(base.length - 180) : base;
    };
    const switchDecode = (b64) => {
      const s = String(b64 || '');
      if (!s || s.length > 600 * 1024 * 1024) return null;
      if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return null;
      try {
        return Buffer.from(s, 'base64');
      } catch {
        return null;
      }
    };
    const switchUniquePath = (dir, name) => {
      let candidate = path.join(dir, name);
      if (!fs.existsSync(candidate)) return candidate;
      const ext = path.extname(name);
      const stem = name.slice(0, name.length - ext.length);
      for (let i = 1; i < 10000; i += 1) {
        candidate = path.join(dir, `${stem} (${i})${ext}`);
        if (!fs.existsSync(candidate)) return candidate;
      }
      return path.join(dir, `${stem}-${Date.now()}${ext}`);
    };

    ipcMain.handle('nero:launcher:switch-save', async (_ev, payload) => {
      try {
        const p = payload || {};
        const name = switchSafeName(p.name);
        if (!name) return { ok: false, error: 'Ungültiger Dateiname.' };
        const buf = switchDecode(p.dataBase64);
        if (!buf || !buf.length) return { ok: false, error: 'Die konvertierte Datei ist leer oder beschädigt.' };
        ensureDir(switchDir());
        const ext = path.extname(name).slice(1).toLowerCase();
        const res = await dialog.showSaveDialog({
          title: 'Konvertierte Datei speichern',
          defaultPath: path.join(switchDir(), name),
          filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }, { name: 'Alle Dateien', extensions: ['*'] }] : undefined,
        });
        if (res.canceled || !res.filePath) return { cancelled: true };
        await fsp.writeFile(res.filePath, buf);
        return { ok: true, path: res.filePath, name: path.basename(res.filePath), size: buf.length };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    });

    ipcMain.handle('nero:launcher:switch-save-many', async (_ev, payload) => {
      try {
        const list = Array.isArray(payload && payload.files) ? payload.files : [];
        if (!list.length) return { ok: false, error: 'Keine konvertierten Dateien vorhanden.' };
        ensureDir(switchDir());
        const res = await dialog.showOpenDialog({
          title: 'Zielordner für konvertierte Dateien wählen',
          defaultPath: switchDir(),
          properties: ['openDirectory', 'createDirectory'],
        });
        if (res.canceled || !res.filePaths.length) return { cancelled: true };
        const dir = res.filePaths[0];
        const saved = [];
        for (const f of list) {
          const name = switchSafeName(f && f.name);
          const buf = switchDecode(f && f.dataBase64);
          if (!name || !buf || !buf.length) return { ok: false, error: `Datei konnte nicht gespeichert werden: ${String(f && f.name)}` };
          const target = switchUniquePath(dir, name);
          await fsp.writeFile(target, buf);
          saved.push({ name: path.basename(target), path: target, size: buf.length });
        }
        return { ok: true, dir, saved };
      } catch (e) {
        return { ok: false, error: e && e.message ? e.message : String(e) };
      }
    });

    ipcMain.handle('nero:launcher:switch-open', async (_ev, payload) => {
      const p = String((payload && payload.path) || '');
      if (!p || !fs.existsSync(p) || !fs.statSync(p).isFile()) return { ok: false, error: 'Datei nicht gefunden.' };
      const err = await shell.openPath(p);
      return err ? { ok: false, error: err } : { ok: true };
    });

    ipcMain.handle('nero:launcher:switch-reveal', async (_ev, payload) => {
      const p = String((payload && payload.path) || '');
      if (!p || !fs.existsSync(p)) return { ok: false, error: 'Datei nicht gefunden.' };
      shell.showItemInFolder(p);
      return { ok: true };
    });
  },
});
