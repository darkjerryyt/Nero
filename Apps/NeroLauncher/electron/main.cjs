'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { createNeroApp } = require('./nero-main.cjs');
const MANIFEST = require('./apps.cjs');

const isWin = process.platform === 'win32';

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
  setup: ({ ipcMain, app, dialog, shell, dataDir, docsDir }) => {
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

    function powershell(script, timeout = 20000) {
      if (!isWin) return '';
      try {
        const r = spawnSync(
          'powershell.exe',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
          { encoding: 'utf8', windowsHide: true, timeout },
        );
        return (r.stdout || '').trim();
      } catch {
        return '';
      }
    }

    function registryEntries() {
      const script =
        "$ErrorActionPreference='SilentlyContinue'; " +
        "$p=@('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'," +
        "'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'," +
        "'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'); " +
        "Get-ItemProperty $p | Where-Object { $_.DisplayName -like 'Nero*' } | " +
        'Select-Object DisplayName,DisplayVersion,InstallLocation,DisplayIcon,UninstallString | ConvertTo-Json -Compress';
      const out = powershell(script);
      if (!out) return [];
      try {
        const parsed = JSON.parse(out);
        return Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        return [];
      }
    }

    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    function runningProcessNames() {
      const names = new Set();
      if (!isWin) return names;
      // PowerShell statt tasklist: funktioniert auch zuverlässig in der verpackten App.
      const out = powershell(
        "Get-Process | Where-Object { $_.ProcessName -like 'Nero*' } | Select-Object -ExpandProperty ProcessName",
        10000,
      );
      for (const line of out.split(/\r?\n/)) {
        const n = line.trim().toLowerCase();
        if (n) {
          names.add(n + '.exe');
        }
      }
      return names;
    }

    /** Startet einen NSIS-Installer still und wartet auf den Exit-Code (über PowerShell, wie ein manueller Start). */
    function runInstaller(installerPath, timeout = 300000) {
      const script = `$p = Start-Process -FilePath ${psQuote(installerPath)} -ArgumentList '/S' -WindowStyle Hidden -PassThru -Wait; Write-Output ('NERO_EXIT=' + $p.ExitCode)`;
      const out = powershell(script, timeout);
      const m = /NERO_EXIT=(-?\d+)/.exec(out);
      return m ? Number(m[1]) : null;
    }

    function exeVersion(exePath) {
      const out = powershell(
        `$ErrorActionPreference='SilentlyContinue'; (Get-Item -LiteralPath ${psQuote(exePath)}).VersionInfo.ProductVersion`,
        8000,
      );
      return out ? out.split(/\r?\n/)[0].trim() || null : null;
    }

    function dirSize(dir, limit = 40000) {
      let total = 0;
      let count = 0;
      if (!dir) return 0;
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
      return total;
    }

    /* ---------------- Status-Ermittlung ---------------- */

    let cache = { at: 0, value: null };

    function scanApps() {
      const cfg = loadConfig();
      const regs = registryEntries();
      const running = runningProcessNames();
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
        const runningNow =
          running.has(processName) || running.has(`${app.productName}.exe`.toLowerCase());

        const installerPath = app.installer && relDir ? path.join(relDir, app.installer) : null;
        const installerAvailable = !!(installerPath && fs.existsSync(installerPath));
        const portableAvailable = !!(app.portable && relDir && app.portableExe && fs.existsSync(path.join(relDir, app.portableExe)));
        const apkPath = androidReleaseDir() && app.apk ? path.join(androidReleaseDir(), app.apk) : null;

        return {
          ...app,
          installed,
          runnable: !!exePath,
          running: runningNow,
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

    ipcMain.handle('nero:launcher:list', () => {
      const status = getStatus(true);
      return { ...status, backups: listBackups() };
    });

    ipcMain.handle('nero:launcher:select-release-dir', async (_ev, payload) => {
      const res = await dialog.showOpenDialog({
        title: 'Ordner der Nero-Installationspakete wählen (Releases\\Windows)',
        defaultPath: payload && payload.current ? payload.current : docsRoot(),
        properties: ['openDirectory'],
      });
      if (res.canceled || !res.filePaths.length) return { cancelled: true };
      const cfg = loadConfig();
      cfg.releaseDir = res.filePaths[0];
      saveConfig(cfg);
      invalidate();
      return { releaseDir: cfg.releaseDir };
    });

    ipcMain.handle('nero:launcher:select-exe', async (_ev, payload) => {
      const appId = payload && payload.appId;
      const appDef = MANIFEST.find((a) => a.id === appId);
      if (!appDef) return { ok: false, error: 'Unbekannte App' };
      const res = await dialog.showOpenDialog({
        title: `Programmdatei für ${appDef.name} wählen`,
        properties: ['openFile'],
        filters: [{ name: 'Programm', extensions: ['exe'] }],
      });
      if (res.canceled || !res.filePaths.length) return { cancelled: true };
      const cfg = loadConfig();
      cfg.paths = cfg.paths || {};
      cfg.paths[appId] = res.filePaths[0];
      saveConfig(cfg);
      invalidate();
      return { ok: true, exePath: res.filePaths[0] };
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
      const procName = app.exePath ? path.basename(app.exePath).replace(/\.exe$/i, '') : app.productName;
      if (payload && payload.force) {
        const r = spawnSync('taskkill', ['/IM', `${procName}.exe`, '/F', '/T'], { windowsHide: true, encoding: 'utf8' });
        invalidate();
        return { ok: r.status === 0, message: r.status === 0 ? `${app.name} wurde beendet.` : r.stderr || 'Beenden fehlgeschlagen.' };
      }
      powershell(`Get-Process -Name ${psQuote(procName)} -ErrorAction SilentlyContinue | ForEach-Object { $_.CloseMainWindow() | Out-Null }`);
      // Warten, bis der Prozess wirklich beendet ist (max. 5 Sekunden).
      const key = `${procName}.exe`.toLowerCase();
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        await sleep(300);
        if (!runningProcessNames().has(key)) break;
      }
      invalidate();
      const after = findApp(app.id);
      return {
        ok: true,
        stillRunning: !!(after && after.running),
        message: after && after.running ? `${app.name} reagiert nicht auf Schließen – Fenster ist noch offen.` : `${app.name} wurde geschlossen.`,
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

    ipcMain.handle('nero:launcher:operate', async (_ev, payload) => {
      const appId = payload && payload.appId;
      const action = payload && payload.action; // install | update | repair | uninstall
      const appDef = MANIFEST.find((a) => a.id === appId);
      if (!appDef) return { ok: false, error: 'Unbekannte App' };
      if (!isWin) return { ok: false, error: 'Die Programmverwaltung ist nur unter Windows verfügbar.' };
      const app = findApp(appId);
      const relDir = effectiveReleaseDir();

      if (action === 'uninstall') {
        // Installationskopie von NeroCut (portabel) entfernen
        if (appDef.portable) {
          const installedCopy = process.env.LOCALAPPDATA
            ? path.join(process.env.LOCALAPPDATA, 'Programs', appDef.productName)
            : '';
          if (installedCopy && fs.existsSync(installedCopy)) {
            if (app && app.running) return { ok: false, error: `${appDef.name} läuft noch. Bitte zuerst schließen.` };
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
        if (!app || !app.installed) {
          return { ok: false, error: `${appDef.name} ist nicht installiert.` };
        }
        if (app.running) return { ok: false, error: `${appDef.name} läuft noch. Bitte zuerst schließen.` };
        const res = await uninstallNsis(app, appDef);
        return res.ok ? { ok: true, message: `${appDef.name} wurde deinstalliert.` } : res;
      }

      if (action === 'install' || action === 'update' || action === 'repair') {
        if (app && app.running) {
          return { ok: false, error: `${appDef.name} läuft noch. Bitte zuerst schließen.` };
        }
        if (appDef.portable) {
          const src = relDir && appDef.portableExe ? path.join(relDir, appDef.portableExe) : '';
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
        const installer = appDef.installer && relDir ? path.join(relDir, appDef.installer) : '';
        if (!installer || !fs.existsSync(installer)) {
          return { ok: false, error: `Installationspaket ${appDef.installer} fehlt im Release-Ordner (${relDir || 'nicht gesetzt'}).` };
        }
        const verb = action === 'update' ? 'Aktualisierung' : action === 'repair' ? 'Reparatur' : 'Installation';
        // Vorhandene Version zuerst sauber entfernen und dann frisch installieren.
        // Einstellungen, Verlauf und Dokumente bleiben erhalten (App-Daten werden nicht gelöscht).
        if (app && app.installed) {
          const un = await uninstallNsis(app, appDef);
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

    ipcMain.handle('nero:launcher:backup', async () => {
      try {
        ensureDir(backupDir());
        const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
        const zip = path.join(backupDir(), `Nero-Backup-${stamp}.zip`);
        const sourceDir = dataDir();
        if (!fs.existsSync(sourceDir) || fs.readdirSync(sourceDir).length === 0) {
          ensureDir(sourceDir);
          fs.writeFileSync(path.join(sourceDir, 'backup-marker.txt'), `Nero-Backup ${new Date().toISOString()}`, 'utf8');
        }
        const script = `Compress-Archive -Path ${psQuote(path.join(sourceDir, '*'))} -DestinationPath ${psQuote(zip)} -Force`;
        const out = powershell(script, 120000);
        if (!fs.existsSync(zip)) return { ok: false, error: `Backup fehlgeschlagen. ${out}` };
        return { ok: true, name: path.basename(zip), message: `Backup erstellt: ${path.basename(zip)}` };
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e) };
      }
    });

    ipcMain.handle('nero:launcher:restore-backup', async (_ev, payload) => {
      const name = String((payload && payload.name) || '');
      if (!name || name.includes('..') || !/^[a-zA-Z0-9._-]+\.zip$/.test(name)) {
        return { ok: false, error: 'Ungültiger Backup-Name.' };
      }
      const zip = path.join(backupDir(), name);
      if (!fs.existsSync(zip)) return { ok: false, error: 'Backup nicht gefunden.' };
      const script = `Expand-Archive -Path ${psQuote(zip)} -DestinationPath ${psQuote(dataDir())} -Force`;
      const out = powershell(script, 120000);
      invalidate();
      return fs.existsSync(dataDir())
        ? { ok: true, message: `Backup ${name} wurde wiederhergestellt. Bitte Apps neu starten.`, output: out }
        : { ok: false, error: `Wiederherstellung fehlgeschlagen. ${out}` };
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
  },
});
