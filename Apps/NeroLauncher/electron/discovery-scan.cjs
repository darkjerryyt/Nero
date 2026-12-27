'use strict';
/**
 * NERO PC Discovery – findet vorhandene Nero-Programme, Projekte, Konfigurationen und
 * Installationspakete. Sicherheitsregeln:
 *  - Es wird nichts gelöscht, verschoben oder überschrieben.
 *  - Keine EXE wird ausgeführt; Metadaten werden nur gelesen (PowerShell-Versionsinfo).
 *  - Dokumenteninhalte werden nicht gelesen (nur Dateinamen/Größen gezählt).
 *  - Netzlaufwerke werden nicht automatisch durchsucht; nur ausdrücklich gewählte Ordner.
 *  - Fremde Anwendungen werden nicht als Nero-Programme eingestuft.
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const D = require('./discovery.cjs');

const isWin = process.platform === 'win32';

function psQuote(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}

function powershell(script, timeout = 20000) {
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
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch {
    return [];
  }
}

function systemDrive() {
  return (process.env.SystemDrive || 'C:').replace(/\\+$/, '') + '\\';
}

function fixedDrives() {
  if (!isWin) return [systemDrive()];
  const out = powershell(
    "Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Select-Object -ExpandProperty DeviceID",
    9000,
  );
  const drives = out
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => /^[A-Za-z]:$/.test(s))
    .map((s) => s + '\\');
  return drives.length ? drives : [systemDrive()];
}

function registryNeroEntries() {
  if (!isWin) return [];
  const out = powershell(
    "$ErrorActionPreference='SilentlyContinue'; " +
      "$p=@('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'," +
      "'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'," +
      "'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'); " +
      "Get-ItemProperty $p | Where-Object { $_.DisplayName -like 'Nero*' } | " +
      'Select-Object DisplayName,DisplayVersion,InstallLocation,DisplayIcon,UninstallString,Publisher | ConvertTo-Json -Compress',
    15000,
  );
  return parseJsonArray(out);
}

const META_SCRIPT = (paths) =>
  "$ErrorActionPreference='SilentlyContinue'; $out=@(); " +
  `foreach($p in @(${paths.map(psQuote).join(',')})){ ` +
  '$i=Get-Item -LiteralPath $p -ErrorAction SilentlyContinue; if($i -and -not $i.PSIsContainer){ $v=$i.VersionInfo; ' +
  '$out += [pscustomobject]@{ path=$p; productName=$v.ProductName; companyName=$v.CompanyName; fileDescription=$v.FileDescription; originalFilename=$v.OriginalFilename; internalName=$v.InternalName; productVersion=$v.ProductVersion; fileVersion=$v.FileVersion } } }; ' +
  '$out | ConvertTo-Json -Compress';

function exeMetadata(paths) {
  const out = new Map();
  if (!isWin) return out;
  const unique = [...new Set(paths)].slice(0, 80);
  for (let i = 0; i < unique.length; i += 25) {
    const chunk = unique.slice(i, i + 25);
    for (const item of parseJsonArray(powershell(META_SCRIPT(chunk), 25000))) {
      if (item && typeof item.path === 'string') out.set(item.path, item);
    }
  }
  return out;
}

function shortcutTargets() {
  const dirs = [
    process.env.USERPROFILE ? path.join(process.env.USERPROFILE, 'Desktop') : '',
    process.env.PUBLIC ? path.join(process.env.PUBLIC, 'Desktop') : '',
    process.env.APPDATA ? path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : '',
    process.env.PROGRAMDATA ? path.join(process.env.PROGRAMDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs') : '',
  ].filter((d) => d && fs.existsSync(d));
  if (!isWin || !dirs.length) return [];
  const script =
    "$ErrorActionPreference='SilentlyContinue'; $sh=New-Object -ComObject WScript.Shell; $out=@(); " +
    `Get-ChildItem -Path @(${dirs.map(psQuote).join(',')}) -Recurse -Filter 'Nero*.lnk' -ErrorAction SilentlyContinue | Select-Object -First 60 | ForEach-Object { ` +
    '$s=$sh.CreateShortcut($_.FullName); $out += [pscustomobject]@{ shortcut=$_.FullName; target=$s.TargetPath } }; ' +
    '$out | ConvertTo-Json -Compress';
  return parseJsonArray(powershell(script, 20000)).filter((x) => x && typeof x.shortcut === 'string');
}

function createDiscoveryScanner(opts) {
  const { manifest, getConfig, docsRoot, backupDir, effectiveReleaseDir } = opts;
  const appByExt = new Map();
  for (const app of manifest) for (const ext of app.extensions || []) appByExt.set(ext.toLowerCase(), app.id);
  const dataDir = opts.dataDir ? opts.dataDir() : path.join(process.env.APPDATA || '', 'NeroEcosystem');

  let cancelFlag = false;
  let state = {
    id: 0,
    running: false,
    phase: 'idle',
    currentPath: '',
    scannedDirs: 0,
    scannedFiles: 0,
    percent: 0,
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    options: null,
    error: null,
    result: null,
    folders: [],
  };

  function snapshot() {
    return { ...state, folders: currentFolders() };
  }

  function currentFolders() {
    const cfg = getConfig();
    return Array.isArray(cfg.discoveryFolders) ? cfg.discoveryFolders.filter((p) => typeof p === 'string') : [];
  }

  function progress(phase, percent, currentPath) {
    state.phase = phase;
    state.percent = Math.round(percent);
    if (currentPath !== undefined) state.currentPath = String(currentPath || '');
  }

  async function countProjectsInDir(root, acc, depthLimit = 5, followHidden = false) {
    const stack = [{ dir: root, depth: 0 }];
    let visited = 0;
    while (stack.length && visited < 3000) {
      const { dir, depth } = stack.pop();
      let entries;
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        visited++;
        if (visited > 3000) break;
        if (e.name.startsWith('.') && !followHidden) continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (depth < depthLimit && e.name !== 'Backups' && e.name !== 'Releases' && e.name !== 'node_modules') {
            stack.push({ dir: p, depth: depth + 1 });
          }
          continue;
        }
        if (!e.isFile()) continue;
        const ext = (e.name.split('.').pop() || '').toLowerCase();
        const appId = appByExt.get(ext);
        if (!appId) continue;
        try {
          const st = await fsp.stat(p);
          acc.count++;
          acc.totalSize += st.size;
          const b = acc.byApp[appId] || (acc.byApp[appId] = { count: 0, size: 0, lastModified: 0 });
          b.count++;
          b.size += st.size;
          b.lastModified = Math.max(b.lastModified, st.mtimeMs);
        } catch {
          /* ignore */
        }
      }
    }
    return acc;
  }

  function classifyPackageFile(fileName) {
    for (const app of manifest) {
      const lower = String(fileName).toLowerCase();
      if (app.installer && lower === app.installer.toLowerCase()) return { appId: app.id, version: app.version };
      if (app.portable && app.portableExe && lower === app.portableExe.toLowerCase()) return { appId: app.id, version: app.version };
      if (!app.portable && lower.startsWith(String(app.productName).toLowerCase() + '-setup-') && lower.endsWith('.exe')) {
        return { appId: app.id, version: D.installerVersionFromName(fileName) || null };
      }
      if (app.portable && lower.startsWith('nerocut-') && lower.endsWith('-win-x64.exe')) {
        return { appId: app.id, version: D.installerVersionFromName(fileName) || null };
      }
    }
    return null;
  }

  async function scanFolderForCandidates(root, acc, depthLimit, maxDirs) {
    const stack = [{ dir: root, depth: 0 }];
    let dirs = 0;
    while (stack.length && dirs < maxDirs) {
      if (cancelFlag) return;
      const { dir, depth } = stack.pop();
      dirs++;
      state.scannedDirs++;
      state.currentPath = dir;
      let entries;
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const e of entries) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (depth < depthLimit && !D.shouldSkipDir(e.name)) stack.push({ dir: p, depth: depth + 1 });
          continue;
        }
        if (!e.isFile()) continue;
        state.scannedFiles++;
        const lower = e.name.toLowerCase();
        const pkg = lower.endsWith('.exe') ? classifyPackageFile(e.name) : null;
        if (pkg) {
          try {
            const st = await fsp.stat(p);
            acc.packages.push({ file: e.name, path: p, appId: pkg.appId, version: pkg.version, size: st.size, source: 'ordnerscan' });
          } catch {
            /* ignore */
          }
          continue;
        }
        if (lower.endsWith('.exe') && /^nero/i.test(e.name)) {
          acc.exeCandidates.push({ path: p, hint: D.filenameHintsApp(e.name, manifest), source: 'ordnerscan' });
        }
      }
      if (dirs % 15 === 0) await new Promise((r) => setImmediate(r));
    }
  }

  async function run(options) {
    const started = Date.now();
    const acc = {
      scans: new Map(),
      exeCandidates: [],
      packages: [],
      shortcuts: [],
      registry: [],
      missing: [],
      unknown: [],
      unconfirmed: [],
      notes: [],
    };
    const ev = (appId) => {
      let e = acc.scans.get(appId);
      if (!e) {
        e = { sources: new Set(), exePaths: new Set(), versions: new Set(), installDirs: new Set(), registry: [], shortcuts: [], notes: new Set() };
        acc.scans.set(appId, e);
      }
      return e;
    };
    const addExe = (p, appIdHint, source, extra = {}) => {
      if (!p) return;
      try {
        if (!fs.existsSync(p) || !fs.statSync(p).isFile()) return;
      } catch {
        return;
      }
      // Deinstaller (z. B. unins000.exe, Uninstall NeroText.exe) sind keine Programmdateien.
      if (/^(unins|uninstall)/i.test(path.basename(p))) return;
      if (!acc.exeCandidates.some((c) => c.path.toLowerCase() === p.toLowerCase())) {
        acc.exeCandidates.push({ path: p, hint: appIdHint || null, source, ...extra });
      } else if (appIdHint) {
        const ex = acc.exeCandidates.find((c) => c.path.toLowerCase() === p.toLowerCase());
        if (ex && !ex.hint) ex.hint = appIdHint;
      }
    };

    const cfg = getConfig();
    const folders = currentFolders();
    const extended = !!options.extended;
    const includeExternal = !!options.includeExternal;
    const roots = isWin ? fixedDrives() : [systemDrive()];
    const scanRoots = extended ? (includeExternal ? roots : roots.filter((r) => r.toLowerCase() === systemDrive().toLowerCase())) : [];

    /* 1) Registry */
    progress('registry', 4, 'Windows-Installationsinformationen');
    for (const reg of registryNeroEntries()) {
      const appId = D.classifyInstallName(reg.DisplayName, manifest);
      acc.registry.push({
        displayName: String(reg.DisplayName || ''),
        version: String(reg.DisplayVersion || ''),
        installLocation: String(reg.InstallLocation || '').replace(/^"|"$/g, ''),
        appId,
      });
      if (!appId) {
        acc.unknown.push({ kind: 'registry', name: String(reg.DisplayName || ''), detail: 'Registry-Eintrag „Nero*“ ohne bekannte Zuordnung', path: String(reg.InstallLocation || '') });
        continue;
      }
      const e = ev(appId);
      e.registry.push({ displayName: reg.DisplayName, version: reg.DisplayVersion || '', installLocation: reg.InstallLocation || '' });
      e.sources.add('Registry');
      if (reg.DisplayVersion) e.versions.add(String(reg.DisplayVersion));
      const unStr = String(reg.UninstallString || '');
      const um = /^"([^"]+\.exe)"/i.exec(unStr) || /^(\S+\.exe)/i.exec(unStr);
      const uninstaller = um ? um[1] : '';
      let regDir = String(reg.InstallLocation || '').replace(/^"|"$/g, '');
      if (!regDir && uninstaller) regDir = path.dirname(uninstaller);
      const app = manifest.find((a) => a.id === appId);
      if (regDir) e.installDirs.add(regDir);
      let cand = regDir && app ? path.join(regDir, `${app.productName}.exe`) : '';
      if ((!cand || !fs.existsSync(cand)) && reg.DisplayIcon) {
        const icon = String(reg.DisplayIcon).replace(/^"|"$/g, '').replace(/,\d+$/, '');
        if (icon.toLowerCase().endsWith('.exe') && fs.existsSync(icon)) cand = icon;
      }
      if (cand && fs.existsSync(cand)) {
        addExe(cand, appId, 'Registry');
      } else if (app) {
        acc.missing.push({ appId, name: app.name, reason: 'Registry-Eintrag vorhanden, Programmdatei fehlt', path: regDir || '(unbekannt)' });
        e.notes.add('Registry-Eintrag ohne gefundene Programmdatei');
      }
    }
    await new Promise((r) => setImmediate(r));

    /* 2) Bekannte Installationsorte */
    progress('known', 10, 'Bekannte Nero-Installationsordner');
    const pf = [process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs') : '', process.env.ProgramFiles || '', process.env['ProgramFiles(x86)'] || ''].filter(Boolean);
    for (const app of manifest) {
      for (const base of pf) {
        const dir = path.join(base, app.productName);
        if (!fs.existsSync(dir)) continue;
        const exe = path.join(dir, `${app.productName}.exe`);
        if (fs.existsSync(exe)) {
          addExe(exe, app.id, 'Installationsordner');
          ev(app.id).sources.add('Installationsordner');
          ev(app.id).installDirs.add(dir);
        } else {
          // Verzeichnis ohne EXE: beschädigte/unvollständige Komponente
          acc.missing.push({ appId: app.id, name: app.name, reason: 'Installationsordner vorhanden, Programmdatei fehlt', path: dir });
          ev(app.id).notes.add('Unvollständiger Installationsordner');
        }
      }
      if (app.portable && app.portableExe && effectiveReleaseDir()) {
        const rel = path.join(effectiveReleaseDir(), app.portableExe);
        if (fs.existsSync(rel)) addExe(rel, app.id, 'Release-Paket (portabel)');
      }
    }
    for (const [appId, exe] of Object.entries(cfg.paths || {})) {
      if (typeof exe === 'string' && exe) addExe(exe, appId, 'Launcher-Pfad');
    }
    await new Promise((r) => setImmediate(r));

    /* 3) Verknüpfungen */
    progress('shortcuts', 18, 'Desktop- und Startmenü-Verknüpfungen');
    for (const s of shortcutTargets()) {
      acc.shortcuts.push(s);
      const target = String(s.target || '');
      const base = path.basename(target);
      const hint = D.filenameHintsApp(base, manifest) || D.classifyInstallName(path.basename(s.shortcut).replace(/\.lnk$/i, ''), manifest);
      if (!target.toLowerCase().endsWith('.exe')) continue;
      if (!fs.existsSync(target)) continue;
      addExe(target, hint, 'Verknüpfung');
      if (hint) {
        const e = ev(hint);
        e.sources.add('Verknüpfung');
        e.shortcuts.push({ shortcut: s.shortcut, target });
      }
    }
    await new Promise((r) => setImmediate(r));

    /* 4) Benutzerdefinierte Ordner (ausdrücklich vom Nutzer gewählt) */
    progress('folders', 24, 'Zusätzliche Ordner');
    for (const folder of folders) {
      if (cancelFlag) break;
      try {
        if (!fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) continue;
      } catch {
        continue;
      }
      progress('folders', Math.min(48, 24 + 6), folder);
      await scanFolderForCandidates(folder, acc, 4, 600);
    }
    await new Promise((r) => setImmediate(r));

    /* 5) Erweiterter Laufwerksscan (optional) */
    if (extended && !cancelFlag) {
      progress('drives', 50, scanRoots.join(', '));
      for (let ri = 0; ri < scanRoots.length; ri++) {
        const root = scanRoots[ri];
        if (cancelFlag) break;
        await scanFolderForCandidates(root, acc, 5, 6000);
        progress('drives', 50 + ((ri + 1) / Math.max(1, scanRoots.length)) * 38, root);
      }
    }

    /* 6) Release-Pakete in bekannten Ordnern */
    progress('packages', 90, 'Installationspakete');
    const pkgDirs = new Set();
    if (effectiveReleaseDir()) pkgDirs.add(effectiveReleaseDir());
    pkgDirs.add(path.join(docsRoot(), 'Releases', 'Windows'));
    for (const f of folders) pkgDirs.add(f);
    for (const dir of pkgDirs) {
      let names = [];
      try {
        names = await fsp.readdir(dir);
      } catch {
        continue;
      }
      for (const name of names) {
        if (!/\.exe$/i.test(name)) continue;
        const pkg = classifyPackageFile(name);
        if (!pkg) continue;
        const p = path.join(dir, name);
        if (acc.packages.some((x) => x.path.toLowerCase() === p.toLowerCase())) continue;
        try {
          const st = await fsp.stat(p);
          acc.packages.push({ file: name, path: p, appId: pkg.appId, version: pkg.version, size: st.size, source: 'Release-Ordner' });
        } catch {
          /* ignore */
        }
      }
    }
    for (const pkg of acc.packages) {
      const e = ev(pkg.appId);
      e.sources.add('Installationspaket');
    }
    await new Promise((r) => setImmediate(r));

    /* 7) Metadaten der gefundenen EXEs prüfen */
    progress('metadata', 93, 'Programm-Metadaten prüfen');
    const metas = exeMetadata(acc.exeCandidates.map((c) => c.path));
    for (const cand of acc.exeCandidates) {
      const meta = metas.get(cand.path);
      const cls = D.classifyExecutableMeta(meta, manifest);
      if (cls.appId) {
        const e = ev(cls.appId);
        e.exePaths.add(cand.path);
        e.sources.add(cand.source);
        if (cand.source === 'Installationsordner' || cand.source === 'Registry' || cand.source === 'Verknüpfung') {
          e.installDirs.add(path.dirname(cand.path));
        }
        const ver = meta && (meta.productVersion || meta.fileVersion);
        if (ver) {
          const clean = String(ver).trim().split(/\s+/)[0];
          if (/\d+\.\d+/.test(clean)) e.versions.add(clean);
        }
        e.meta = { productName: meta ? meta.productName : '', companyName: meta ? meta.companyName : '', productVersion: meta ? meta.productVersion : '' };
      } else if (cand.hint) {
        // Dateiname deutet auf Nero hin, Metadaten bestätigen aber nicht → nicht zuordnen!
        acc.unconfirmed.push({
          path: cand.path,
          name: path.basename(cand.path),
          hint: manifest.find((a) => a.id === cand.hint)?.name || cand.hint,
          reason: cls.reason || 'Metadaten passen nicht',
        });
      } else if (/^nero/i.test(path.basename(cand.path))) {
        acc.unknown.push({
          kind: 'exe',
          name: path.basename(cand.path),
          path: cand.path,
          appId: cand.hint || null,
          detail: cls.reason || 'Keine Übereinstimmung mit bekannten Nero-Produkten',
        });
      }
    }
    /* 8) Projekte, Konfiguration, Backups */
    progress('projects', 96, docsRoot());
    const projects = { root: docsRoot(), count: 0, totalSize: 0, byApp: {} };
    try {
      await countProjectsInDir(docsRoot(), projects);
    } catch {
      /* ignore */
    }
    const configInfo = { dir: dataDir, exists: fs.existsSync(dataDir), kvFiles: 0, hasPlatform: false, hasLauncher: false, hasExtras: false };
    try {
      configInfo.hasPlatform = fs.existsSync(path.join(dataDir, 'platform.json'));
      configInfo.hasLauncher = fs.existsSync(path.join(dataDir, 'launcher.json'));
      configInfo.hasExtras = fs.existsSync(path.join(dataDir, 'extras.json'));
      const kv = path.join(dataDir, 'kv');
      if (fs.existsSync(kv)) configInfo.kvFiles = fs.readdirSync(kv).filter((f) => f.endsWith('.kv')).length;
    } catch {
      /* ignore */
    }
    const backups = { dir: backupDir(), count: 0, totalSize: 0, latest: null };
    try {
      for (const f of fs.readdirSync(backupDir()).filter((x) => x.toLowerCase().endsWith('.zip'))) {
        const st = fs.statSync(path.join(backupDir(), f));
        backups.count++;
        backups.totalSize += st.size;
        if (!backups.latest || st.mtimeMs > backups.latest.updatedAt) backups.latest = { name: f, updatedAt: st.mtimeMs, size: st.size };
      }
    } catch {
      /* ignore */
    }

    /* 9) Zusammenfassung */
    progress('summary', 98, 'Zusammenfassung');
    const apps = manifest.map((app) => {
      const e = acc.scans.get(app.id);
      const exePaths = e ? [...e.exePaths] : [];
      const versions = e ? [...e.versions] : [];
      versions.sort((a, b) => D.compareVersions(b, a));
      const reg = e && e.registry.length ? e.registry[0] : null;
      const missing = acc.missing.filter((m) => m.appId === app.id);
      const pkgs = acc.packages.filter((p) => p.appId === app.id);
      const found = exePaths.length > 0 || pkgs.length > 0 || !!reg;
      const duplicates = exePaths.length > 1 ? exePaths : [];
      return {
        appId: app.id,
        name: app.name,
        productName: app.productName,
        found,
        installed: exePaths.length > 0,
        exePath: exePaths[0] || null,
        exePaths,
        installDir: exePaths.length ? path.dirname(exePaths[0]) : reg && reg.installLocation ? reg.installLocation : e && e.installDirs.size ? [...e.installDirs][0] : null,
        version: (versions[0] || (reg && reg.version) || null),
        versions,
        sources: e ? [...e.sources] : [],
        registry: e ? e.registry : [],
        shortcuts: e ? e.shortcuts : [],
        packages: pkgs,
        duplicates,
        damaged: missing.length > 0,
        missing,
        notes: e ? [...e.notes] : [],
        meta: (e && e.meta) || null,
      };
    });

    const result = {
      startedAt: started,
      finishedAt: Date.now(),
      durationMs: Date.now() - started,
      cancelled: cancelFlag,
      options: { extended, includeExternal, folders },
      scanned: { dirs: state.scannedDirs, files: state.scannedFiles, roots: scanRoots },
      apps,
      projects,
      config: configInfo,
      backups,
      packages: acc.packages,
      registry: acc.registry,
      shortcuts: acc.shortcuts,
      unconfirmed: acc.unconfirmed,
      unknown: acc.unknown,
      drives: roots,
      summary: {
        foundApps: apps.filter((a) => a.found).length,
        installedApps: apps.filter((a) => a.installed).length,
        missingApps: apps.filter((a) => !a.found).length,
        duplicates: apps.filter((a) => a.duplicates.length > 1).length,
        damaged: acc.missing.length,
        projects: projects.count,
        packages: acc.packages.length,
        unconfirmed: acc.unconfirmed.length,
        unknown: acc.unknown.length,
      },
    };
    return result;
  }

  async function start(options = {}) {
    if (state.running) return { ok: false, error: 'Ein Scan läuft bereits.' };
    cancelFlag = false;
    const id = Date.now();
    state = {
      id,
      running: true,
      phase: 'start',
      currentPath: '',
      scannedDirs: 0,
      scannedFiles: 0,
      percent: 1,
      startedAt: Date.now(),
      finishedAt: null,
      durationMs: null,
      options: { extended: !!options.extended, includeExternal: !!options.includeExternal },
      error: null,
      result: null,
      folders: [],
    };
    (async () => {
      try {
        const result = await run(options);
        state.result = result;
        state.percent = 100;
        state.phase = result.cancelled ? 'cancelled' : 'done';
      } catch (e) {
        state.error = String((e && e.message) || e);
        state.phase = 'error';
      } finally {
        state.running = false;
        state.finishedAt = Date.now();
        state.durationMs = state.startedAt ? state.finishedAt - state.startedAt : 0;
        state.currentPath = '';
      }
    })();
    return { ok: true, id };
  }

  return {
    start,
    cancel() {
      if (state.running) {
        cancelFlag = true;
        return { ok: true };
      }
      return { ok: false, error: 'Kein Scan aktiv.' };
    },
    status: snapshot,
    fixedDrives,
  };
}

module.exports = { createDiscoveryScanner, fixedDrives };
