'use strict';
/**
 * NeroRetro – Hauptprozess-IPC: Bibliothek, Import/Analyse, Systemprofile,
 * Emulatorverwaltung, Sitzungen, Spielstände/Snapshots, Kompatibilitätsdatenbank.
 *
 * Sicherheit:
 *  - liest Originaldateien nur; Arbeitskopien liegen unter %APPDATA%\NeroEcosystem\NeroRetro
 *  - keine Shell-Strings, keine Adminrechte, keine Registry-Änderungen
 *  - Netzwerk in QEMU standardmäßig aus (-nic none); gemeinsame Ordner aus
 *  - Löschen entfernt nur NeroRetro-eigene Kopien, niemals Originalpfade
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const detect = require('./lib/detect.cjs');
const planLib = require('./lib/plan.cjs');
const emuLib = require('./lib/emulators.cjs');
const sessionLib = require('./lib/session.cjs');
const zip = require('./lib/zip.cjs');

const PLATFORMS = planLib.PLATFORMS;
const EMULATORS = planLib.EMULATORS;
const LIB_SCHEMA = 'nero-retro-library-1';
const MAX_COVER_BYTES = 2 * 1024 * 1024;

function readJson(file, fallback) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function nowStamp() {
  const d = new Date();
  const p = (n, l = 2) => String(n).padStart(l, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

async function dirSize(target) {
  let total = 0;
  let count = 0;
  async function walk(p) {
    if (count > 20000) return;
    let st;
    try { st = await fsp.lstat(p); } catch { return; }
    if (st.isSymbolicLink()) return;
    if (st.isFile()) {
      total += st.size;
      count++;
      return;
    }
    if (st.isDirectory()) {
      let ents = [];
      try { ents = await fsp.readdir(p); } catch { return; }
      for (const e of ents) await walk(path.join(p, e));
    }
  }
  await walk(target);
  return { total, count };
}

async function copyOverwrite(srcDir, dstDir, onlyFile = '') {
  let copied = 0;
  async function copyFile(from, to) {
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.copyFile(from, to);
    copied++;
  }
  if (onlyFile) {
    await copyFile(path.join(srcDir, onlyFile), dstDir);
    return copied;
  }
  async function walk(from, to) {
    let ents = [];
    try { ents = await fsp.readdir(from, { withFileTypes: true }); } catch { return; }
    for (const ent of ents) {
      const f = path.join(from, ent.name);
      const t = path.join(to, ent.name);
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        await fsp.mkdir(t, { recursive: true });
        await walk(f, t);
      } else if (ent.isFile()) await copyFile(f, t);
    }
  }
  await walk(srcDir, dstDir);
  return copied;
}

function sanitizeFileName(name) {
  return String(name || 'datei').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 180) || 'datei';
}

function freePort() {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(0));
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

async function portPairFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => {
      const s2 = net.createServer();
      s2.once('error', () => { s.close(); resolve(false); });
      s2.listen(port + 1, '127.0.0.1', () => {
        s2.close(() => s.close(() => resolve(true)));
      });
    });
  });
}

async function pickAndroidPort() {
  for (let p = 5554; p <= 5584; p += 2) {
    if (await portPairFree(p)) return p;
  }
  return 5554;
}

function normInput(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const hk = r.hotkeys && typeof r.hotkeys === 'object' ? r.hotkeys : {};
  const cleanKey = (v, fb) => String(v || fb).trim().slice(0, 30) || fb;
  return {
    mode: ['keyboard-mouse', 'gamepad', 'touch'].includes(r.mode) ? r.mode : 'keyboard-mouse',
    controllerIndex: Number.isFinite(Number(r.controllerIndex)) ? Math.max(-1, Math.min(15, Math.round(Number(r.controllerIndex)))) : -1,
    hotkeys: {
      fullscreen: cleanKey(hk.fullscreen, planLib.DEFAULT_HOTKEYS.fullscreen),
      screenshot: cleanKey(hk.screenshot, planLib.DEFAULT_HOTKEYS.screenshot),
      back: cleanKey(hk.back, planLib.DEFAULT_HOTKEYS.back),
      quit: cleanKey(hk.quit, planLib.DEFAULT_HOTKEYS.quit),
    },
  };
}

function trimDetection(d) {
  if (!d) return null;
  return {
    platform: d.platform,
    candidates: (d.candidates || []).slice(0, 6),
    architecture: d.architecture,
    fileType: d.fileType,
    executable: d.executable || '',
    entryCandidates: (d.entryCandidates || []).slice(0, 10),
    confidence: d.confidence,
    needsConfirmation: !!d.needsConfirmation,
    unsupported: !!d.unsupported,
    unsupportedLabel: d.unsupportedLabel || '',
    warnings: (d.warnings || []).slice(0, 12),
    runtime: (d.runtime || []).slice(0, 12),
    directX: (d.directX || []).slice(0, 12),
    dependencies: (d.dependencies || []).slice(0, 20),
    copyProtection: (d.copyProtection || []).slice(0, 8),
    cdRequired: !!d.cdRequired,
    additionalMedia: (d.additionalMedia || []).slice(0, 6),
    hints: (d.hints || []).slice(0, 16),
    recommendation: d.recommendation || null,
    apk: d.apk ? {
      packageName: d.apk.packageName || '',
      versionName: d.apk.versionName || '',
      minSdk: d.apk.minSdk ?? null,
      targetSdk: d.apk.targetSdk ?? null,
      abis: d.apk.abis || [],
      googleServices: !!d.apk.googleServices,
      hasNativeLibs: !!d.apk.hasNativeLibs,
      manifestParsed: !!d.apk.manifestParsed,
      permissions: (d.apk.permissions || []).slice(0, 12),
    } : null,
    iso: d.iso ? { format: d.iso.format, volumeId: d.iso.volumeId, bootable: !!d.iso.bootable, entries: d.iso.entries || 0 } : null,
    cue: d.cue || null,
    archive: d.archive || null,
  };
}

exports.register = function register(ctx) {
  const { ipcMain, app, dialog, shell, dataDir } = ctx;
  const root = path.join(dataDir(), 'NeroRetro');
  const gamesDir = path.join(root, 'games');
  const vmsDir = path.join(root, 'vms');
  const savesDir = path.join(root, 'saves');
  const shotsDir = path.join(root, 'screenshots');
  const libraryFile = path.join(root, 'library.json');
  const emulatorsFile = path.join(root, 'emulators.json');
  for (const d of [root, gamesDir, vmsDir, savesDir, shotsDir]) {
    try { fs.mkdirSync(d, { recursive: true }); } catch { /* ignore */ }
  }

  const mainWindow = () => (typeof ctx.mainWindowRef === 'function' ? ctx.mainWindowRef() : null);
  const send = (payload) => {
    try {
      const mw = mainWindow();
      if (mw && !mw.isDestroyed()) mw.webContents.send('nero:retro:event', payload);
    } catch { /* ignore */ }
  };

  function loadLibrary() {
    const lib = readJson(libraryFile, { schema: LIB_SCHEMA, games: [], compat: [], settings: {} });
    if (!Array.isArray(lib.games)) lib.games = [];
    if (!Array.isArray(lib.compat)) lib.compat = [];
    if (!lib.settings || typeof lib.settings !== 'object') lib.settings = {};
    lib.schema = LIB_SCHEMA;
    return lib;
  }
  function saveLibrary(lib) {
    lib.updatedAt = Date.now();
    writeJsonAtomic(libraryFile, lib);
  }
  function loadEmuCfg() {
    const cfg = readJson(emulatorsFile, { paths: {}, androidSdk: '' });
    if (!cfg.paths || typeof cfg.paths !== 'object') cfg.paths = {};
    if (typeof cfg.androidSdk !== 'string') cfg.androidSdk = '';
    return cfg;
  }
  function saveEmuCfg(cfg) {
    writeJsonAtomic(emulatorsFile, cfg);
  }
  function findGame(lib, gameId) {
    return lib.games.find((g) => g.id === gameId) || null;
  }
  function gamePaths(game) {
    const gameDir = path.join(gamesDir, game.id);
    const workDir = path.join(gameDir, 'files');
    return { gameDir, workDir };
  }
  function profileVmDir(gameId, profileId) {
    return path.join(vmsDir, gameId, profileId);
  }
  function publicLibrary(lib) {
    return { ok: true, library: lib || loadLibrary(), root };
  }

  function publishState(lib) {
    try {
      const st = session.getStatus();
      const s = st.session;
      const stateDir = path.join(ctx.dataDir(), 'gaming', 'state');
      fs.mkdirSync(stateDir, { recursive: true });
      const doc = {
        appId: 'neroretro',
        updatedAt: Date.now(),
        libraryCount: (lib || loadLibrary()).games.length,
        running: !!st.active,
        activeGame: st.active && s ? s.gameName : '',
        activePlatform: st.active && s ? s.platform : '',
        activeEmulator: st.active && s ? s.emulator : '',
        verified: st.active && s ? !!s.verified : false,
        startedAt: st.active && s ? s.startedAt : 0,
        lastResult: s ? s.result || '' : '',
        lastGame: s ? s.gameName : '',
      };
      writeJsonAtomic(path.join(stateDir, 'neroretro.json'), doc);
    } catch { /* Statusmeldung optional */ }
  }

  async function refreshDetected() {
    const cfg = loadEmuCfg();
    const detected = await emuLib.detectAll(cfg);
    return { cfg, detected };
  }

  /* ------------------------- Sitzungsmanager ------------------------- */

  const session = new sessionLib.SessionManager({
    root,
    getMainWindow: mainWindow,
    onEvent: (ev) => {
      send(ev);
      if (ev.type === 'session' || ev.type === 'result') publishState();
    },
    onResult: (s, { result, code, detail, exitCode }) => {
      try {
        const lib = loadLibrary();
        const game = findGame(lib, s.gameId);
        const profile = game ? game.profiles.find((p) => p.id === s.profileId) : null;
        const suggestions = result === 'verified' ? [] : planLib.buildCompatSuggestions({
          result, code, error: detail, exitCode, game, profile,
          emulatorVersions: { [s.emulator]: s.emulatorVersion || '' },
        });
        const entry = {
          id: planLib.randomId('cmp'),
          gameId: s.gameId,
          gameName: s.gameName,
          profileId: s.profileId,
          profileName: s.profileName,
          platform: s.platform,
          emulator: s.emulator,
          emulatorVersion: s.emulatorVersion || '',
          kind: s.kind,
          result,
          code,
          detail,
          exitCode: exitCode ?? null,
          suggestions,
          changes: result === 'verified' ? [`Profil „${s.profileName}“ (${s.emulator})`] : [],
          createdAt: Date.now(),
        };
        lib.compat.unshift(entry);
        if (lib.compat.length > 400) lib.compat.length = 400;
        if (game) {
          if (result === 'verified') {
            game.lastPlayedAt = Date.now();
            game.launchCount = (game.launchCount || 0) + 1;
            const ap = game.activeProfileId;
            const activeProfile = game.profiles.find((p) => p.id === ap);
            if (activeProfile && activeProfile.id === s.profileId) game.lastSuccessfulProfileId = s.profileId;
          }
          saveLibrary(lib);
        }
        publishState(lib);
      } catch (e) {
        try { console.error('[NeroRetro] Ergebnis konnte nicht gespeichert werden', e); } catch { /* ignore */ }
      }
    },
    onEnd: async (s) => {
      try {
        const lib = loadLibrary();
        const game = findGame(lib, s.gameId);
        if (!game) {
          publishState(lib);
          return;
        }
        if (s.verified) {
          const elapsed = Math.max(0, (s.endedAt || Date.now()) - s.startedAt);
          game.playtimeMs = (game.playtimeMs || 0) + elapsed;
          game.lastPlayedAt = s.endedAt || Date.now();
        }
        const profile = game.profiles.find((p) => p.id === s.profileId);
        if (s.verified && profile && profile.autoBackup && profile.savePath && !s.android) {
          try {
            const { workDir } = gamePaths(game);
            const source = planLib.resolveInside(workDir, profile.savePath);
            if (source && fs.existsSync(source)) {
              const entry = await createFileSave(lib, game, profile, source, {
                auto: true,
                name: `Automatisch nach Sitzung – ${profile.savePath}`,
                note: `Automatische Sicherung nach Sitzung (${planLib.PLATFORM_LABELS[profile.platform] || profile.platform})`,
              });
              if (entry) game.saves.unshift(entry);
            }
          } catch { /* automatische Sicherung darf das Sitzungsende nicht blockieren */ }
        }
        game.lastSession = {
          id: s.id, profileId: s.profileId, emulator: s.emulator, startedAt: s.startedAt, endedAt: s.endedAt || Date.now(),
          verified: !!s.verified, result: s.result || (s.verified ? 'verified' : 'failed'), code: s.resultCode || '', detail: s.verifyDetail || '', exitCode: s.exitCode ?? null,
        };
        saveLibrary(lib);
        publishState(lib);
      } catch { /* ignore */ }
    },
  });

  function toolMapFromDetected(detected) {
    return detected.tools || {};
  }

  async function makePlan(game, profile, extra = {}) {
    const { cfg, detected } = await refreshDetected();
    const { gameDir, workDir } = gamePaths(game);
    const vmDir = profileVmDir(game.id, profile.id);
    const qmpPort = profile.emulator === 'qemu' ? await freePort() : 0;
    const androidPort = profile.emulator === 'android-emulator' ? await pickAndroidPort() : 0;
    const tools = toolMapFromDetected(detected);
    const plan = planLib.buildLaunchPlan({
      game,
      profile,
      tools,
      qmpPort,
      androidPort,
      paths: { gameDir, workDir, vmDir, avds: detected.android.avds, androidSdk: detected.android.sdkPath, retroRoot: root },
    });
    const emuInfo = detected.emulators.find((e) => e.id === profile.emulator);
    plan.emulatorVersion = profile.emulator === 'native' ? `Windows ${process.getSystemVersion?.() || ''}`.trim() : (emuInfo?.version || '');
    return { plan, detected, cfg, gameDir, workDir, vmDir, qmpPort, detectedEmulators: detected.emulators };
  }

  function recordStartFailure(game, profile, code, error, detail) {
    try {
      const lib = loadLibrary();
      const g = findGame(lib, game.id);
      const suggestions = planLib.buildCompatSuggestions({ code, error, game: g || game, profile, emulatorVersions: {} });
      const entry = {
        id: planLib.randomId('cmp'),
        gameId: game.id,
        gameName: game.name,
        profileId: profile?.id || '',
        profileName: profile?.name || '',
        platform: profile?.platform || game.detection?.platform || 'unknown',
        emulator: profile?.emulator || '',
        emulatorVersion: '',
        kind: profile ? EMULATORS[profile.emulator]?.kind || '' : '',
        result: 'failed',
        code,
        detail: error || '',
        suggestions,
        changes: [],
        createdAt: Date.now(),
      };
      lib.compat.unshift(entry);
      if (lib.compat.length > 400) lib.compat.length = 400;
      saveLibrary(lib);
      return { entry, suggestions };
    } catch {
      return { entry: null, suggestions: [] };
    }
  }

  /* ------------------------- Import & Analyse ------------------------- */

  ipcMain.handle('nero:retro:info', () => ({
    appId: 'neroretro',
    version: app.getVersion(),
    root,
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    emulatorCatalog: Object.values(EMULATORS).map((e) => ({ id: e.id, name: e.name, kind: e.kind, kindLabel: e.kindLabel, license: e.license, homepage: e.homepage, wingetId: e.wingetId, description: e.description, platforms: e.platforms })),
    methodLabels: planLib.METHOD_LABELS,
  }));

  ipcMain.handle('nero:retro:library-get', () => publicLibrary());

  ipcMain.handle('nero:retro:pick-import', async (_ev, payload) => {
    const mode = String((payload && payload.mode) || 'files');
    const win = mainWindow();
    if (mode === 'folder') {
      const res = await dialog.showOpenDialog(win, { title: 'Spieleordner auswählen', properties: ['openDirectory'] });
      return res.canceled || !res.filePaths.length ? { ok: true, paths: [] } : { ok: true, paths: [res.filePaths[0]] };
    }
    const filterMap = {
      files: [{ name: 'Spieldateien', extensions: ['exe', 'com', 'bat', 'cmd', 'zip', '7z', 'rar', 'iso', 'img', 'cue', 'apk'] }, { name: 'Alle Dateien', extensions: ['*'] }],
      archive: [{ name: 'Archive', extensions: ['zip', '7z', 'rar'] }, { name: 'Alle Dateien', extensions: ['*'] }],
      image: [{ name: 'Datenträgerabbilder', extensions: ['iso', 'img', 'cue', 'bin'] }, { name: 'Alle Dateien', extensions: ['*'] }],
      apk: [{ name: 'Android-APK', extensions: ['apk'] }, { name: 'Alle Dateien', extensions: ['*'] }],
    };
    const res = await dialog.showOpenDialog(win, { title: 'Spieldateien auswählen', properties: ['openFile', 'multiSelections'], filters: filterMap[mode] || filterMap.files });
    return res.canceled || !res.filePaths.length ? { ok: true, paths: [] } : { ok: true, paths: res.filePaths.slice(0, 20) };
  });

  ipcMain.handle('nero:retro:analyze-import', async (_ev, payload) => {
    const paths = Array.isArray(payload && payload.paths) ? payload.paths.map(String).filter(Boolean).slice(0, 20) : [];
    if (!paths.length) return { ok: false, error: 'Keine Dateien oder Ordner angegeben.', drafts: [] };
    const lib = loadLibrary();
    const drafts = [];
    const errors = [];
    for (const p of paths) {
      try {
        if (!fs.existsSync(p)) {
          errors.push({ path: p, error: 'Pfad nicht gefunden.' });
          continue;
        }
        const draft = detect.analyzePath(p);
        const detection = draft.detection;
        const platform = detection.platform;
        const suggested = platform !== 'unknown' ? planLib.createSuggestedProfile({ platform, detection, gameName: draft.suggestedName }) : null;
        if (suggested) {
          if (detection.cdRequired || draft.sourceType === 'image') {
            const media = draft.sourceType === 'image' ? p : (detection.mediaFiles?.[0]?.path || '');
            if (media && /\.(iso|cue|img)$/i.test(media)) suggested.cdImage = media;
          }
          if (detection.executable) suggested.executable = detection.executable;
        }
        const existing = lib.games.find((g) => g.sourcePath && path.resolve(g.sourcePath) === path.resolve(p));
        drafts.push({
          draftId: planLib.randomId('imp'),
          sourcePath: p,
          sourceName: path.basename(p),
          sourceType: draft.sourceType,
          suggestedName: draft.suggestedName,
          sizeBytes: draft.sizeBytes || 0,
          detection: trimDetection(detection),
          rawDetection: detection,
          suggestedProfile: suggested,
          duplicateGameId: existing ? existing.id : null,
        });
      } catch (e) {
        errors.push({ path: p, error: String((e && e.message) || e) });
      }
    }
    return { ok: drafts.length > 0, drafts: drafts.map(({ rawDetection, ...rest }) => rest), errors, error: drafts.length ? '' : errors[0]?.error || 'Analyse fehlgeschlagen.' };
  });

  function findExternal7z() {
    const candidates = [
      'C:\\Program Files\\7-Zip\\7z.exe',
      'C:\\Program Files (x86)\\7-Zip\\7z.exe',
      process.env.ProgramFiles ? path.join(process.env.ProgramFiles, '7-Zip', '7z.exe') : '',
      process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], '7-Zip', '7z.exe') : '',
    ].filter(Boolean);
    for (const c of candidates) if (emuLib.existsFile(c)) return c;
    return '';
  }

  ipcMain.handle('nero:retro:confirm-import', async (_ev, payload) => {
    const input = payload && payload.draft && typeof payload.draft === 'object' ? payload.draft : null;
    if (!input || !input.sourcePath) return { ok: false, code: 'BAD_REQUEST', error: 'Importdaten fehlen.' };
    const sourcePath = String(input.sourcePath);
    if (!fs.existsSync(sourcePath)) return { ok: false, code: 'SOURCE_MISSING', error: 'Quelldatei nicht mehr vorhanden.' };
    const lib = loadLibrary();
    const existing = lib.games.find((g) => path.resolve(g.sourcePath || '') === path.resolve(sourcePath));
    if (existing) return { ok: false, code: 'DUPLICATE', error: 'Dieses Spiel ist bereits in der Bibliothek.', existingGameId: existing.id };

    // Immer neu analysieren (nicht dem Renderer vertrauen)
    const fresh = detect.analyzePath(sourcePath);
    let detection = fresh.detection;
    if (detection.unsupported) {
      return { ok: false, code: 'UNSUPPORTED_PLATFORM', error: `Nicht unterstützte Plattform: ${detection.unsupportedLabel || 'unbekannt'}. NeroRetro unterstützt nur DOS-, Windows- und Android-Spiele; für diese Plattform ist kein Emulator integriert.` };
    }
    const overridePlatform = PLATFORMS.includes(input.platform) ? input.platform : '';
    if (detection.needsConfirmation && !overridePlatform) {
      return { ok: false, code: 'CONFIRMATION_REQUIRED', error: 'Die Plattform ist nicht eindeutig erkannt. Bitte die Zielplattform im Import bestätigen.' };
    }
    const platform = overridePlatform || detection.platform;
    if (!PLATFORMS.includes(platform)) return { ok: false, code: 'PLATFORM_REQUIRED', error: 'Bitte eine Zielplattform auswählen.' };

    const gameId = planLib.randomId('game');
    const managedDir = path.join(gamesDir, gameId);
    const workDir = path.join(managedDir, 'files');
    fs.mkdirSync(workDir, { recursive: true });
    let executable = '';
    let entryCandidates = [];
    let mediaFiles = [];
    let apkPath = '';
    let sourceType = fresh.sourceType;
    const warnings = [...(detection.warnings || [])];
    try {
      const ext = path.extname(sourcePath).toLowerCase();
      if (fresh.sourceType === 'folder') {
        await fsp.cp(sourcePath, workDir, { recursive: true, force: true });
        const folderDet = detect.analyzeFolder(workDir);
        detection = { ...detection, detectionFromFolder: undefined, executable: folderDet.executable, entryCandidates: folderDet.entryCandidates, mediaFiles: folderDet.mediaFiles };
        executable = folderDet.executable || '';
        entryCandidates = folderDet.entryCandidates || [];
        mediaFiles = (folderDet.mediaFiles || []).map((m) => ({ path: m.path, rel: m.rel, name: m.name, role: /\.(iso|img|cue|bin)$/i.test(m.name) ? 'cd' : 'media' }));
        warnings.push(...(folderDet.warnings || []));
      } else if (fresh.sourceType === 'file') {
        const dest = path.join(workDir, path.basename(sourcePath));
        await fsp.copyFile(sourcePath, dest);
        executable = path.basename(sourcePath);
        entryCandidates = [executable];
      } else if (fresh.sourceType === 'archive') {
        if (ext === '.zip') {
          zip.extractZipFile(sourcePath, workDir);
          const folderDet = detect.analyzeFolder(workDir);
          executable = folderDet.executable || '';
          entryCandidates = folderDet.entryCandidates || [];
          mediaFiles = (folderDet.mediaFiles || []).map((m) => ({ path: m.path, rel: m.rel, name: m.name, role: /\.(iso|img|cue|bin)$/i.test(m.name) ? 'cd' : 'media' }));
          warnings.push(...(folderDet.warnings || []));
          detection = { ...detection, architecture: detection.architecture === 'unknown' ? folderDet.architecture : detection.architecture, runtime: Array.from(new Set([...(detection.runtime || []), ...(folderDet.runtime || [])])), directX: Array.from(new Set([...(detection.directX || []), ...(folderDet.directX || [])])), dependencies: Array.from(new Set([...(detection.dependencies || []), ...(folderDet.dependencies || [])])), copyProtection: Array.from(new Set([...(detection.copyProtection || []), ...(folderDet.copyProtection || [])])), apk: detection.apk || null };
        } else if (ext === '.7z' || ext === '.rar') {
          const seven = findExternal7z();
          if (!seven) {
            fs.rmSync(managedDir, { recursive: true, force: true });
            return { ok: false, code: 'ARCHIVE_TOOL_MISSING', error: `${ext}-Archive benötigen 7-Zip auf diesem PC (7z.exe wurde nicht gefunden). Alternativ als ZIP packen oder 7-Zip installieren.` };
          }
          const res = await emuLib.run(seven, ['x', '-y', `-o${workDir}`, sourcePath], { timeoutMs: 300000 });
          if (!res.ok) {
            fs.rmSync(managedDir, { recursive: true, force: true });
            return { ok: false, code: 'EXTRACT_FAILED', error: 'Archiv konnte nicht entpackt werden (7-Zip Code ' + res.code + ').' };
          }
          const folderDet = detect.analyzeFolder(workDir);
          executable = folderDet.executable || '';
          entryCandidates = folderDet.entryCandidates || [];
          mediaFiles = (folderDet.mediaFiles || []).map((m) => ({ path: m.path, rel: m.rel, name: m.name, role: /\.(iso|img|cue|bin)$/i.test(m.name) ? 'cd' : 'media' }));
        }
      } else if (fresh.sourceType === 'apk') {
        apkPath = path.join(managedDir, sanitizeFileName(path.basename(sourcePath) || 'spiel.apk'));
        if (!/\.apk$/i.test(apkPath)) apkPath += '.apk';
        await fsp.copyFile(sourcePath, apkPath);
      } else if (fresh.sourceType === 'image') {
        // Datenträgerabbild als Kopie in den verwalteten Spielordner übernehmen; Original bleibt unverändert.
        const cdDir = path.join(workDir, 'cd');
        fs.mkdirSync(cdDir, { recursive: true });
        const copyInto = (src) => {
          const dest = path.join(cdDir, sanitizeFileName(path.basename(src)));
          if (path.resolve(src) !== path.resolve(dest)) fs.copyFileSync(src, dest);
          return dest;
        };
        const mainCopy = copyInto(sourcePath);
        mediaFiles = [{ path: mainCopy, name: path.basename(mainCopy), role: 'cd' }];
        if (ext === '.cue') {
          const cue = detect.parseCue(sourcePath);
          for (const ref of cue.files) {
            const abs = planLib.resolveInside(path.dirname(sourcePath), ref);
            if (abs && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
              const trackCopy = copyInto(abs);
              mediaFiles.push({ path: trackCopy, name: path.basename(trackCopy), role: 'cd-track' });
            }
          }
        }
        warnings.push('Datenträgerabbild wurde als Kopie in den Spielordner übernommen; das Original bleibt unverändert.');
      }
    } catch (e) {
      try { fs.rmSync(managedDir, { recursive: true, force: true }); } catch { /* ignore */ }
      return { ok: false, code: 'IMPORT_FAILED', error: 'Import fehlgeschlagen: ' + String((e && e.message) || e) };
    }

    // Startdatei: Nutzerauswahl nur akzeptieren, wenn sie im Arbeitsordner liegt/existiert
    let chosenExe = executable;
    if (input.executable && typeof input.executable === 'string' && ['file', 'folder', 'archive'].includes(fresh.sourceType)) {
      const rel = String(input.executable).replace(/\\/g, '/').replace(/^\/+/, '');
      const abs = planLib.resolveInside(workDir, rel);
      if (abs && fs.existsSync(abs)) chosenExe = rel;
      else if (fresh.sourceType === 'file' && rel === path.basename(sourcePath)) chosenExe = rel;
    }
    executable = chosenExe || '';

    const name = String(input.name || fresh.suggestedName || 'Spiel').trim().slice(0, 120) || 'Spiel';
    const yearRaw = Number(input.year);
    const year = Number.isFinite(yearRaw) && yearRaw >= 1970 && yearRaw <= 2100 ? Math.round(yearRaw) : 0;
    const categories = Array.isArray(input.categories)
      ? input.categories.map((c) => String(c || '').trim().slice(0, 30)).filter(Boolean).slice(0, 10)
      : String(input.categories || '').split(',').map((s) => s.trim().slice(0, 30)).filter(Boolean).slice(0, 10);

    // Neues Systemprofil passend zur bestätigten Plattform
    const profile = planLib.createSuggestedProfile({ platform, detection, gameName: name });
    if (executable && ['file', 'folder', 'archive'].includes(fresh.sourceType)) profile.executable = executable;
    if (mediaFiles[0] && /\.(iso|cue|img)$/i.test(mediaFiles[0].path || '') && ['dos', 'win31', 'win95', 'win98', 'winme', 'winxp', 'winvista', 'win7'].includes(platform)) {
      profile.cdImage = mediaFiles[0].path;
    }

    const game = {
      id: gameId,
      name,
      description: String(input.description || '').trim().slice(0, 2000),
      year,
      originalPlatform: String(input.originalPlatform || planLib.PLATFORM_LABELS[platform] || '').slice(0, 80),
      platform,
      sourcePath,
      sourceType,
      managedDir: `games/${gameId}`,
      workDir: `games/${gameId}/files`,
      executable: executable || '',
      entryCandidates: Array.from(new Set([executable, ...entryCandidates].filter(Boolean))).slice(0, 12),
      mediaFiles,
      apkPath,
      sizeBytes: fresh.sizeBytes || 0,
      detection: trimDetection({ ...detection, executable, entryCandidates: Array.from(new Set([executable, ...entryCandidates].filter(Boolean))).slice(0, 12) }),
      profiles: [profile],
      activeProfileId: profile.id,
      profileBackups: [],
      input: normInput({ mode: profile.inputMode }),
      favorite: false,
      categories,
      coverDataUrl: '',
      addedAt: Date.now(),
      lastPlayedAt: 0,
      playtimeMs: 0,
      launchCount: 0,
      screenshots: [],
      saves: [],
      warnings,
    };
    lib.games.unshift(game);
    saveLibrary(lib);
    publishState(lib);
    return { ok: true, game, library: lib, duplicate: false };
  });

  /* ------------------------- Spieldetails & Entfernen ------------------------- */

  ipcMain.handle('nero:retro:game-update', (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    const patch = payload.patch && typeof payload.patch === 'object' ? payload.patch : {};
    if (typeof patch.name === 'string') {
      const n = patch.name.trim().slice(0, 120);
      if (n) game.name = n;
    }
    if (typeof patch.description === 'string') game.description = patch.description.trim().slice(0, 2000);
    if (patch.year !== undefined) {
      const y = Number(patch.year);
      game.year = Number.isFinite(y) && y >= 1970 && y <= 2100 ? Math.round(y) : 0;
    }
    if (typeof patch.originalPlatform === 'string') game.originalPlatform = patch.originalPlatform.trim().slice(0, 80);
    if (patch.favorite !== undefined) game.favorite = !!patch.favorite;
    if (patch.categories !== undefined) {
      game.categories = Array.isArray(patch.categories)
        ? patch.categories.map((c) => String(c || '').trim().slice(0, 30)).filter(Boolean).slice(0, 10)
        : String(patch.categories || '').split(',').map((s) => s.trim().slice(0, 30)).filter(Boolean).slice(0, 10);
    }
    if (patch.input !== undefined) game.input = normInput({ ...(game.input || {}), ...(patch.input || {}) });
    if (patch.activeProfileId && game.profiles.some((p) => p.id === patch.activeProfileId)) game.activeProfileId = patch.activeProfileId;
    saveLibrary(lib);
    return { ok: true, game, library: lib };
  });

  ipcMain.handle('nero:retro:game-cover-pick', async (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    const res = await dialog.showOpenDialog(mainWindow(), { title: 'Coverbild auswählen', properties: ['openFile'], filters: [{ name: 'Bilder', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] });
    if (res.canceled || !res.filePaths.length) return { ok: true, cancelled: true };
    const f = res.filePaths[0];
    const st = fs.statSync(f);
    if (st.size > MAX_COVER_BYTES) return { ok: false, error: 'Coverbild ist größer als 2 MB.' };
    const ext = path.extname(f).toLowerCase();
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : ext === '.gif' ? 'image/gif' : 'image/jpeg';
    game.coverDataUrl = `data:${mime};base64,${fs.readFileSync(f).toString('base64')}`;
    saveLibrary(lib);
    return { ok: true, game, library: lib };
  });

  ipcMain.handle('nero:retro:game-cover-clear', (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    game.coverDataUrl = '';
    saveLibrary(lib);
    return { ok: true, game, library: lib };
  });

  ipcMain.handle('nero:retro:game-remove', (_ev, payload) => {
    const gameId = payload && payload.gameId;
    const deleteManaged = !!payload.deleteManaged;
    const lib = loadLibrary();
    const game = findGame(lib, gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    const st = session.getStatus();
    if (st.active && st.session && st.session.gameId === gameId) return { ok: false, code: 'SESSION_ACTIVE', error: 'Das Spiel läuft gerade. Bitte die Sitzung zuerst beenden.' };
    lib.games = lib.games.filter((g) => g.id !== gameId);
    saveLibrary(lib);
    if (deleteManaged) {
      // Nur NeroRetro-eigene Kopien löschen; sourcePath (Original) bleibt immer unberührt.
      for (const dir of [path.join(gamesDir, gameId), path.join(vmsDir, gameId), path.join(savesDir, gameId), path.join(shotsDir, gameId)]) {
        try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
      }
    }
    publishState(lib);
    return { ok: true, library: lib, deleteManaged, originalsUntouched: true };
  });

  ipcMain.handle('nero:retro:game-open-folder', async (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    const kind = String(payload.kind || 'work');
    let dir = gamePaths(game).workDir;
    if (kind === 'managed') dir = path.join(gamesDir, game.id);
    else if (kind === 'vm') {
      const profile = game.profiles.find((p) => p.id === (payload.profileId || game.activeProfileId)) || game.profiles[0];
      dir = profileVmDir(game.id, profile ? profile.id : 'default');
      fs.mkdirSync(dir, { recursive: true });
    } else if (kind === 'saves') dir = path.join(savesDir, game.id);
    else if (kind === 'source') {
      const p = game.sourcePath;
      if (p) {
        try { shell.showItemInFolder(p); return { ok: true }; } catch { /* ignore */ }
      }
      return { ok: false, error: 'Originalpfad nicht verfügbar.' };
    }
    try {
      fs.mkdirSync(dir, { recursive: true });
      const err = await shell.openPath(dir);
      return err ? { ok: false, error: err } : { ok: true };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  /* ------------------------- Systemprofile ------------------------- */

  function backupProfile(game, profile, reason) {
    game.profileBackups = game.profileBackups || [];
    game.profileBackups.unshift({ id: planLib.randomId('pback'), createdAt: Date.now(), reason, profile: JSON.parse(JSON.stringify(profile)) });
    if (game.profileBackups.length > 15) game.profileBackups.length = 15;
  }

  async function snapshotVmBeforeChange(game, profile, tagNote) {
    try {
      if (profile.emulator !== 'qemu') return null;
      const disk = path.join(profileVmDir(game.id, profile.id), 'disk.qcow2');
      if (!fs.existsSync(disk)) return null;
      const { detected } = await refreshDetected();
      const qemu = detected.tools.qemu || {};
      if (!qemu.img || !fs.existsSync(qemu.img)) return null;
      const tag = `profil-${nowStamp()}`;
      const res = await emuLib.run(qemu.img, ['snapshot', '-c', tag, disk], { timeoutMs: 30000 });
      if (!res.ok) return null;
      return { id: planLib.randomId('save'), kind: 'qemu-snapshot', tag, name: `VM-Snapshot vor Profiländerung (${tag})`, createdAt: Date.now(), sizeBytes: 0, profileId: profile.id, emulator: 'qemu', auto: true, note: tagNote || 'Sicherung vor Änderung am Systemprofil', restorable: true, targetPath: disk };
    } catch {
      return null;
    }
  }

  ipcMain.handle('nero:retro:profile-create', async (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    let profile;
    const base = payload.baseProfileId ? game.profiles.find((p) => p.id === payload.baseProfileId) : null;
    if (base) {
      profile = planLib.normalizeProfile({ ...base, id: undefined, name: (payload.name || `${base.name} (Kopie)`).slice(0, 80), createdAt: undefined, updatedAt: undefined }, base.platform);
    } else {
      const platform = PLATFORMS.includes(payload.platform) ? payload.platform : game.platform;
      profile = planLib.createSuggestedProfile({ platform, detection: game.detection, gameName: game.name, profileName: payload.name || `Profil – ${planLib.PLATFORM_LABELS[platform] || platform}` });
      if (profile.executable === '' || !profile.executable) profile.executable = game.executable || '';
    }
    game.profiles.push(profile);
    if (!game.activeProfileId) game.activeProfileId = profile.id;
    saveLibrary(lib);
    return { ok: true, profile, game, library: lib };
  });

  ipcMain.handle('nero:retro:profile-update', async (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    const idx = game.profiles.findIndex((p) => p.id === (payload && payload.profileId));
    if (idx < 0) return { ok: false, error: 'Systemprofil nicht gefunden.' };
    const old = game.profiles[idx];
    const patch = payload.patch && typeof payload.patch === 'object' ? payload.patch : {};
    const next = planLib.normalizeProfile({ ...old, ...patch, id: old.id, createdAt: old.createdAt, updatedAt: Date.now() }, old.platform);
    if (patch.platform && PLATFORMS.includes(patch.platform) && patch.platform !== old.platform) {
      const allowed = Object.values(EMULATORS).filter((e) => e.platforms.includes(patch.platform)).map((e) => e.id);
      if (!allowed.includes(next.emulator)) next.emulator = planLib.PROFILE_DEFAULTS[patch.platform]?.emulator || allowed[0] || next.emulator;
    }
    if (patch.emulator && EMULATORS[patch.emulator] && !EMULATORS[patch.emulator].platforms.includes(next.platform)) {
      return { ok: false, error: `${EMULATORS[patch.emulator].name} unterstützt ${planLib.PLATFORM_LABELS[next.platform] || next.platform} nicht.` };
    }
    const st = session.getStatus();
    const runningThis = st.active && st.session && st.session.gameId === game.id && st.session.profileId === old.id;
    if (runningThis) return { ok: false, code: 'SESSION_ACTIVE', error: 'Profil wird gerade verwendet. Bitte die Sitzung zuerst beenden.' };
    const changed = JSON.stringify({ ...old, updatedAt: 0 }) !== JSON.stringify({ ...next, updatedAt: 0 });
    if (changed) {
      backupProfile(game, old, 'Vor Profiländerung');
      const snap = await snapshotVmBeforeChange(game, old, 'Vor Änderung am Systemprofil');
      if (snap) game.saves.unshift(snap);
    }
    game.profiles[idx] = next;
    saveLibrary(lib);
    return { ok: true, profile: next, game, library: lib, changed };
  });

  ipcMain.handle('nero:retro:profile-duplicate', (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    const base = game.profiles.find((p) => p.id === (payload && payload.profileId));
    if (!base) return { ok: false, error: 'Systemprofil nicht gefunden.' };
    const copy = planLib.normalizeProfile({ ...base, id: undefined, name: `${base.name} (Kopie)`.slice(0, 80), createdAt: undefined, updatedAt: undefined }, base.platform);
    game.profiles.push(copy);
    saveLibrary(lib);
    return { ok: true, profile: copy, game, library: lib };
  });

  ipcMain.handle('nero:retro:profile-reset', async (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    const idx = game.profiles.findIndex((p) => p.id === (payload && payload.profileId));
    if (idx < 0) return { ok: false, error: 'Systemprofil nicht gefunden.' };
    const activeSt = session.getStatus();
    if (activeSt.active && activeSt.session && activeSt.session.gameId === game.id) return { ok: false, code: 'SESSION_ACTIVE', error: 'Bitte die laufende Sitzung zuerst beenden, bevor das Profil zurückgesetzt wird.' };
    const old = game.profiles[idx];
    const suggested = planLib.createSuggestedProfile({ platform: old.platform, detection: game.detection, gameName: game.name, profileName: old.name });
    const fresh = planLib.normalizeProfile({ ...suggested, id: old.id, createdAt: old.createdAt, executable: old.executable || game.executable || suggested.executable, cdImage: old.cdImage, osIso: old.osIso, updatedAt: Date.now() }, old.platform);
    backupProfile(game, old, 'Vor Zurücksetzen des Profils');
    const snap = await snapshotVmBeforeChange(game, old, 'Vor Zurücksetzen des Profils');
    if (snap) game.saves.unshift(snap);
    game.profiles[idx] = fresh;
    saveLibrary(lib);
    return { ok: true, profile: fresh, game, library: lib };
  });

  ipcMain.handle('nero:retro:profile-delete', async (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    if (game.profiles.length <= 1) return { ok: false, error: 'Das letzte Systemprofil kann nicht gelöscht werden.' };
    const idx = game.profiles.findIndex((p) => p.id === (payload && payload.profileId));
    if (idx < 0) return { ok: false, error: 'Systemprofil nicht gefunden.' };
    const old = game.profiles[idx];
    const st = session.getStatus();
    if (st.active && st.session && st.session.gameId === game.id && st.session.profileId === old.id) return { ok: false, code: 'SESSION_ACTIVE', error: 'Profil wird gerade verwendet.' };
    backupProfile(game, old, 'Vor Löschen des Profils');
    game.profiles.splice(idx, 1);
    if (game.activeProfileId === old.id) game.activeProfileId = game.profiles[0].id;
    saveLibrary(lib);
    return { ok: true, game, library: lib };
  });

  ipcMain.handle('nero:retro:profile-set-active', (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    if (!game.profiles.some((p) => p.id === (payload && payload.profileId))) return { ok: false, error: 'Systemprofil nicht gefunden.' };
    game.activeProfileId = payload.profileId;
    saveLibrary(lib);
    return { ok: true, game, library: lib };
  });

  ipcMain.handle('nero:retro:profile-restore', async (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    const backup = (game.profileBackups || []).find((b) => b.id === (payload && payload.backupId));
    if (!backup) return { ok: false, error: 'Profil-Sicherung nicht gefunden.' };
    const idx = game.profiles.findIndex((p) => p.id === backup.profile.id);
    if (idx < 0) return { ok: false, error: 'Das gesicherte Profil existiert nicht mehr in den Profilen.' };
    const old = game.profiles[idx];
    backupProfile(game, old, 'Vor Wiederherstellen eines Profils');
    const st = session.getStatus();
    if (st.active && st.session && st.session.gameId === game.id && st.session.profileId === old.id) return { ok: false, code: 'SESSION_ACTIVE', error: 'Profil wird gerade verwendet.' };
    game.profiles[idx] = planLib.normalizeProfile({ ...backup.profile, id: old.id, updatedAt: Date.now() }, backup.profile.platform);
    saveLibrary(lib);
    return { ok: true, game, library: lib };
  });

  ipcMain.handle('nero:retro:profile-alternative', async (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    const base = game.profiles.find((p) => p.id === (payload && payload.profileId)) || game.profiles.find((p) => p.id === game.activeProfileId) || game.profiles[0];
    if (!base) return { ok: false, error: 'Kein Systemprofil vorhanden.' };
    const alt = planLib.alternativeProfile(base, base.platform, payload.emulator);
    const nameBase = `Alternative – ${EMULATORS[alt.emulator]?.name || alt.emulator}`;
    alt.name = nameBase.slice(0, 80);
    alt.createdAt = Date.now();
    alt.updatedAt = Date.now();
    game.profiles.push(alt);
    game.activeProfileId = alt.id;
    saveLibrary(lib);
    return { ok: true, profile: alt, game, library: lib };
  });

  /* ------------------------- Emulatorverwaltung ------------------------- */

  ipcMain.handle('nero:retro:emulators-list', async () => {
    try {
      const { cfg, detected } = await refreshDetected();
      return { ok: true, ...detected, config: { paths: cfg.paths || {}, androidSdk: cfg.androidSdk || '' }, root };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e), emulators: [], android: { avds: [], systemImages: [] } };
    }
  });

  ipcMain.handle('nero:retro:emulator-set-path', async (_ev, payload) => {
    const id = String((payload && payload.id) || '');
    if (!EMULATORS[id] || id === 'native') return { ok: false, error: 'Unbekannter Emulator.' };
    const cfg = loadEmuCfg();
    const raw = String((payload && payload.path) || '').trim();
    if (!raw) {
      delete cfg.paths[id];
      if (id === 'android-emulator') cfg.androidSdk = '';
      saveEmuCfg(cfg);
    } else {
      const p = path.resolve(raw);
      if (!fs.existsSync(p)) return { ok: false, error: 'Pfad existiert nicht.' };
      const isDir = fs.statSync(p).isDirectory();
      if (isDir && id !== 'android-emulator' && id !== 'qemu') return { ok: false, error: 'Bitte eine ausführbare .exe-Datei auswählen.' };
      if (!isDir && !/\.(exe|bat|cmd)$/i.test(p)) return { ok: false, error: 'Nur .exe/.bat/.cmd-Dateien sind erlaubt.' };
      cfg.paths[id] = p;
      if (id === 'android-emulator') {
        const sdk = isDir ? p : path.basename(path.dirname(p)).toLowerCase() === 'emulator' ? path.dirname(path.dirname(p)) : path.dirname(p);
        cfg.androidSdk = sdk;
      }
      saveEmuCfg(cfg);
    }
    const detected = await emuLib.detectAll(cfg);
    return { ok: true, ...detected, config: { paths: cfg.paths || {}, androidSdk: cfg.androidSdk || '' }, root };
  });

  ipcMain.handle('nero:retro:emulator-install', async (_ev, payload) => {
    const id = String((payload && payload.id) || '');
    if (!EMULATORS[id]) return { ok: false, error: 'Unbekannter Emulator.' };
    send({ type: 'emulator-install-progress', id, output: 'Installation wird gestartet …' });
    const result = await emuLib.installEmulator(id, (chunk) => send({ type: 'emulator-install-progress', id, output: chunk }));
    const { cfg, detected } = await refreshDetected();
    send({ type: 'emulator-install-done', id, ok: result.ok });
    return { ok: result.ok, result, ...detected, config: { paths: cfg.paths || {}, androidSdk: cfg.androidSdk || '' }, error: result.error };
  });

  ipcMain.handle('nero:retro:avd-list', async () => {
    const { detected } = await refreshDetected();
    return { ok: true, android: detected.android };
  });

  ipcMain.handle('nero:retro:avd-create', async (_ev, payload) => {
    const { cfg, detected } = await refreshDetected();
    const sdkPath = detected.android.sdkPath;
    if (!sdkPath) return { ok: false, error: 'Android SDK nicht gefunden. Bitte zuerst den SDK-Pfad setzen.' };
    const result = await emuLib.createAvd({ name: payload && payload.name, imageId: payload && payload.imageId, sdkPath });
    const after = await emuLib.detectAll(cfg);
    return { ...result, ...after, config: { paths: cfg.paths || {}, androidSdk: cfg.androidSdk || '' }, error: result.ok ? '' : result.error };
  });

  ipcMain.handle('nero:retro:pick-path', async (_ev, payload) => {
    const kind = String((payload && payload.kind) || 'file');
    const win = mainWindow();
    if (['folder', 'saveFolder', 'androidSdk'].includes(kind)) {
      const res = await dialog.showOpenDialog(win, { title: kind === 'androidSdk' ? 'Android-SDK-Ordner auswählen' : kind === 'saveFolder' ? 'Spielstand-Ordner auswählen' : 'Ordner auswählen', properties: ['openDirectory'] });
      return res.canceled || !res.filePaths.length ? { ok: true, path: '' } : { ok: true, path: res.filePaths[0] };
    }
    const filters = kind === 'iso'
      ? [{ name: 'Datenträgerabbild', extensions: ['iso', 'img', 'cue'] }, { name: 'Alle Dateien', extensions: ['*'] }]
      : kind === 'emulator'
        ? [{ name: 'Programm', extensions: ['exe', 'bat', 'cmd'] }]
        : kind === 'image'
          ? [{ name: 'Bilder', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }]
          : [{ name: 'Alle Dateien', extensions: ['*'] }];
    const res = await dialog.showOpenDialog(win, { title: 'Datei auswählen', properties: ['openFile'], filters });
    return res.canceled || !res.filePaths.length ? { ok: true, path: '' } : { ok: true, path: res.filePaths[0] };
  });

  /* ------------------------- Sitzungen ------------------------- */

  ipcMain.handle('nero:retro:session-get', () => ({ ok: true, ...session.getStatus() }));

  ipcMain.handle('nero:retro:session-start', async (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, code: 'GAME_MISSING', error: 'Spiel nicht gefunden.' };
    const profile = game.profiles.find((p) => p.id === (payload.profileId || game.activeProfileId)) || game.profiles[0];
    if (!profile) return { ok: false, code: 'NO_PROFILE', error: 'Kein Systemprofil vorhanden.' };
    if (session.getStatus().active) return { ok: false, code: 'SESSION_ACTIVE', error: 'Es läuft bereits eine Sitzung. Bitte zuerst beenden.' };
    const { plan, detected } = await makePlan(game, profile);
    if (!plan.ok) {
      const rec = recordStartFailure(game, profile, plan.code, plan.error);
      send({ type: 'result', result: 'failed', code: plan.code, detail: plan.error, gameId: game.id });
      return { ok: false, code: plan.code, error: plan.error, setup: plan.setup || null, suggestions: rec.suggestions, library: loadLibrary() };
    }
    // QEMU: automatischer Snapshot vor dem Start (nur wenn Datenträger bereits existiert)
    try {
      if (profile.emulator === 'qemu' && profile.autoBackup) {
        const disk = path.join(profileVmDir(game.id, profile.id), 'disk.qcow2');
        const qemu = detected.tools.qemu || {};
        if (fs.existsSync(disk) && qemu.img && fs.existsSync(qemu.img)) {
          const tag = `auto-${nowStamp()}`;
          const r = await emuLib.run(qemu.img, ['snapshot', '-c', tag, disk], { timeoutMs: 30000 });
          if (r.ok) {
            const freshLib = loadLibrary();
            const g = findGame(freshLib, game.id);
            if (g) {
              g.saves.unshift({ id: planLib.randomId('save'), kind: 'qemu-snapshot', tag, name: `Automatischer VM-Snapshot vor Start (${tag})`, createdAt: Date.now(), sizeBytes: 0, profileId: profile.id, emulator: 'qemu', auto: true, note: 'Automatisch vor dem Start erstellt', restorable: true, targetPath: disk });
              saveLibrary(freshLib);
            }
          }
        }
      }
    } catch { /* automatischer Snapshot optional */ }

    const res = await session.start({ game, profile, plan });
    if (!res.ok) {
      // Fehlschläge vor dem Spawn protokolliert der Sitzungsmanager bereits selbst (onResult).
      const rec = res.recorded
        ? { suggestions: planLib.buildCompatSuggestions({ code: res.code, error: res.error, game, profile, emulatorVersions: {} }) }
        : recordStartFailure(game, profile, res.code, res.error);
      return { ...res, suggestions: rec.suggestions, library: loadLibrary() };
    }
    return { ...res, library: loadLibrary() };
  });

  ipcMain.handle('nero:retro:session-stop', async (_ev, payload) => {
    const force = !!(payload && payload.force);
    const st = session.getStatus();
    if (!st.active || !st.session) return { ok: true, alreadyStopped: true, library: loadLibrary() };
    const active = session.active;
    // Android: automatischer AVD-Snapshot vor dem Beenden
    if (active && active.android && active.profile && active.profile.autoBackup && active.verified) {
      try {
        const tag = `auto-${nowStamp()}`;
        const snap = await session.androidSnapshot('save', tag);
        if (snap && snap.ok) {
          const lib = loadLibrary();
          const g = findGame(lib, active.gameId);
          if (g) {
            g.saves.unshift({ id: planLib.randomId('save'), kind: 'android-snapshot', androidName: tag, name: `Android-Snapshot vor Beenden (${tag})`, createdAt: Date.now(), sizeBytes: 0, profileId: active.profileId, emulator: 'android-emulator', auto: true, note: `AVD ${active.android.avdName}`, restorable: true });
            saveLibrary(lib);
          }
        }
      } catch { /* optional */ }
    }
    const res = await session.stop(force);
    return { ...res, library: loadLibrary() };
  });

  ipcMain.handle('nero:retro:session-focus-emulator', async () => session.focusEmulator());
  ipcMain.handle('nero:retro:session-back', () => session.focusMainWindow());
  ipcMain.handle('nero:retro:session-fullscreen', async (_ev, payload) => {
    const res = await session.setFullscreen(!!(payload && payload.enabled));
    return { ...res, ...session.getStatus() };
  });
  ipcMain.handle('nero:retro:session-window-size', async (_ev, payload) => {
    let w = Number(payload && payload.width);
    let h = Number(payload && payload.height);
    if (!w || !h) {
      const m = /^(\d+)x(\d+)$/.exec(String((payload && payload.preset) || ''));
      if (m) { w = Number(m[1]); h = Number(m[2]); }
    }
    const res = await session.setWindowSize(w, h);
    return { ...res, ...session.getStatus() };
  });

  ipcMain.handle('nero:retro:session-screenshot', async () => {
    const st = session.getStatus();
    if (!st.active || !st.session) return { ok: false, error: 'Keine aktive Sitzung.' };
    const s = st.session;
    fs.mkdirSync(path.join(shotsDir, s.gameId), { recursive: true });
    const file = path.join(shotsDir, s.gameId, `shot-${nowStamp()}-${Math.random().toString(36).slice(2, 6)}.png`);
    const res = await session.screenshot(file);
    if (!res.ok) return res;
    const meta = { id: planLib.randomId('shot'), file: path.relative(shotsDir, file).replace(/\\/g, '/'), name: `Screenshot ${new Date().toLocaleString('de-DE')}`, createdAt: Date.now(), method: res.method, sizeBytes: res.sizeBytes };
    const lib = loadLibrary();
    const game = findGame(lib, s.gameId);
    if (game) {
      game.screenshots = game.screenshots || [];
      game.screenshots.unshift(meta);
      saveLibrary(lib);
    }
    return { ok: true, screenshot: meta, library: lib, method: res.method };
  });

  ipcMain.handle('nero:retro:screenshot-data', (_ev, payload) => {
    try {
      const lib = loadLibrary();
      const game = findGame(lib, payload && payload.gameId);
      if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
      const shot = (game.screenshots || []).find((x) => x.id === payload.screenshotId);
      if (!shot) return { ok: false, error: 'Screenshot nicht gefunden.' };
      const abs = planLib.resolveInside(shotsDir, shot.file);
      if (!abs || !fs.existsSync(abs)) return { ok: false, error: 'Screenshotdatei fehlt.' };
      const st = fs.statSync(abs);
      if (st.size > 12 * 1024 * 1024) return { ok: false, error: 'Screenshot zu groß.' };
      return { ok: true, dataUrl: `data:image/png;base64,${fs.readFileSync(abs).toString('base64')}`, shot };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('nero:retro:screenshot-delete', (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    const shot = (game.screenshots || []).find((x) => x.id === payload.screenshotId);
    if (!shot) return { ok: false, error: 'Screenshot nicht gefunden.' };
    const abs = planLib.resolveInside(shotsDir, shot.file);
    if (abs && fs.existsSync(abs)) { try { fs.unlinkSync(abs); } catch { /* ignore */ } }
    game.screenshots = game.screenshots.filter((x) => x.id !== shot.id);
    saveLibrary(lib);
    return { ok: true, library: lib };
  });

  ipcMain.handle('nero:retro:session-android-snapshot', async (_ev, payload) => {
    const st = session.getStatus();
    if (!st.active || !st.session || !st.session.android) return { ok: false, error: 'Keine aktive Android-Sitzung.' };
    const action = String((payload && payload.action) || 'save');
    let name = String((payload && payload.name) || '').trim();
    if (!name) name = `manuell-${nowStamp()}`;
    if (!/^[A-Za-z0-9_.-]{1,60}$/.test(name)) return { ok: false, error: 'Ungültiger Snapshot-Name (nur Buchstaben, Zahlen, . _ -).' };
    const s = st.session;
    if (action === 'list') {
      return session.androidSnapshot('list', '');
    }
    if (action === 'load') {
      // Sicherung vor Wiederherstellung
      const safety = `vor-wiederherstellung-${nowStamp()}`;
      const saved = await session.androidSnapshot('save', safety);
      if (!saved.ok) return { ok: false, error: 'Sicherung vor Wiederherstellung fehlgeschlagen: ' + (saved.output || '') };
      const lib0 = loadLibrary();
      const g0 = findGame(lib0, s.gameId);
      if (g0) {
        g0.saves.unshift({ id: planLib.randomId('save'), kind: 'android-snapshot', androidName: safety, name: `Android-Sicherung vor Wiederherstellung (${safety})`, createdAt: Date.now(), sizeBytes: 0, profileId: s.profileId, emulator: 'android-emulator', auto: true, note: `AVD ${s.android.avdName}`, restorable: true });
        saveLibrary(lib0);
      }
      const res = await session.androidSnapshot('load', name);
      if (!res.ok) return { ok: false, error: 'Android-Snapshot konnte nicht geladen werden: ' + (res.output || '') };
      return { ok: true, output: res.output, library: loadLibrary() };
    }
    const res = await session.androidSnapshot(action, name);
    if (!res.ok) return { ok: false, error: 'Android-Snapshot-Aktion fehlgeschlagen: ' + (res.output || '') };
    const lib = loadLibrary();
    const game = findGame(lib, s.gameId);
    if (game) {
      if (action === 'save') {
        game.saves.unshift({ id: planLib.randomId('save'), kind: 'android-snapshot', androidName: name, name: `Android-Snapshot: ${name}`, createdAt: Date.now(), sizeBytes: 0, profileId: s.profileId, emulator: 'android-emulator', auto: false, note: `AVD ${s.android.avdName}`, restorable: true });
      } else if (action === 'delete') {
        game.saves = game.saves.filter((x) => !(x.kind === 'android-snapshot' && x.androidName === name));
      }
      saveLibrary(lib);
    }
    return { ok: true, output: res.output, library: lib };
  });

  /* ------------------------- Spielstände & Snapshots ------------------------- */

  async function createFileSave(lib, game, profile, source, opts = {}) {
    if (!source || !fs.existsSync(source)) throw new Error('Sicherungsquelle nicht gefunden.');
    const saveId = planLib.randomId('save');
    const backupDir = path.join(savesDir, game.id, saveId);
    fs.mkdirSync(backupDir, { recursive: true });
    const st = fs.statSync(source);
    const contentDir = path.join(backupDir, 'content');
    if (st.isDirectory()) {
      await fsp.cp(source, contentDir, { recursive: true, force: true });
    } else {
      fs.mkdirSync(contentDir, { recursive: true });
      await fsp.copyFile(source, path.join(contentDir, path.basename(source)));
    }
    const size = await dirSize(backupDir);
    return {
      id: saveId,
      kind: 'files',
      name: opts.name || `Manuelle Sicherung – ${new Date().toLocaleString('de-DE')}`,
      createdAt: Date.now(),
      sizeBytes: size.total,
      profileId: profile?.id || game.activeProfileId || '',
      emulator: profile?.emulator || '',
      auto: !!opts.auto,
      note: opts.note || '',
      restorable: true,
      sourceKind: st.isDirectory() ? 'dir' : 'file',
      targetPath: source,
      backupRel: `${game.id}/${saveId}`,
      fileName: st.isFile() ? path.basename(source) : '',
    };
  }

  ipcMain.handle('nero:retro:saves-create', async (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    const profile = game.profiles.find((p) => p.id === (payload.profileId || game.activeProfileId)) || game.profiles[0];
    let source = String((payload && payload.sourcePath) || '').trim();
    if (!source) {
      if (!profile || !profile.savePath) return { ok: false, code: 'NO_SAVE_PATH', error: 'Kein Spielstand-Ordner im Profil eingetragen. Bitte im Profil „Spielstand-Ordner“ setzen oder eine Sicherungsquelle wählen.' };
      const { workDir } = gamePaths(game);
      source = planLib.resolveInside(workDir, profile.savePath) || '';
      if (!source) return { ok: false, error: 'Ungültiger Spielstand-Pfad im Profil.' };
    }
    const abs = path.resolve(source);
    if (!fs.existsSync(abs)) return { ok: false, error: 'Sicherungsquelle existiert nicht: ' + abs };
    // Schutz: Spielstand-Quelle muss im Arbeitsordner des Spiels oder ein ausdrücklich per Dialog gewählter Ordner sein.
    const insideWork = abs.startsWith(path.resolve(gamePaths(game).workDir) + path.sep);
    if (!insideWork && !payload.explicitPath) return { ok: false, error: 'Sicherungsquelle liegt außerhalb des Arbeitsordners. Bitte über „Ordner wählen“ bestätigen.' };
    try {
      const entry = await createFileSave(lib, game, profile, abs, {
        name: String((payload && payload.name) || '').trim().slice(0, 80) || undefined,
        note: insideWork ? 'Arbeitskopie des Spiels' : 'Vom Nutzer gewählter Ordner/Datei',
      });
      game.saves.unshift(entry);
      saveLibrary(lib);
      return { ok: true, entry, library: lib };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('nero:retro:saves-restore', async (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    const entry = (game.saves || []).find((s) => s.id === (payload && payload.saveId));
    if (!entry) return { ok: false, error: 'Sicherung nicht gefunden.' };
    const activeSt = session.getStatus();
    if (activeSt.active && activeSt.session && activeSt.session.gameId === game.id) return { ok: false, code: 'SESSION_ACTIVE', error: 'Bitte die laufende Sitzung zuerst beenden, bevor ein Spielstand wiederhergestellt wird.' };

    if (entry.kind === 'qemu-snapshot') {
      const { detected } = await refreshDetected();
      const qemu = detected.tools.qemu || {};
      if (!qemu.img || !fs.existsSync(qemu.img)) return { ok: false, error: 'qemu-img.exe nicht gefunden.' };
      const disk = planLib.resolveInside(vmsDir, path.relative(vmsDir, entry.targetPath || ''));
      if (!disk || !fs.existsSync(disk)) return { ok: false, error: 'VM-Datenträger nicht gefunden.' };
      // Sicherung vor Wiederherstellung (immer)
      const safetyTag = `vor-wiederherstellung-${nowStamp()}`;
      const safety = await emuLib.run(qemu.img, ['snapshot', '-c', safetyTag, disk], { timeoutMs: 30000 });
      if (!safety.ok) {
        return { ok: false, code: 'SAFETY_BACKUP_FAILED', error: 'Sicherung vor Wiederherstellung fehlgeschlagen; der VM-Snapshot wurde nicht wiederhergestellt: ' + (safety.stderr || safety.stdout || '').slice(0, 200) };
      }
      game.saves.unshift({ id: planLib.randomId('save'), kind: 'qemu-snapshot', tag: safetyTag, name: `VM-Sicherung vor Wiederherstellung (${safetyTag})`, createdAt: Date.now(), sizeBytes: 0, profileId: entry.profileId, emulator: 'qemu', auto: true, note: 'Automatisch vor Wiederherstellung erstellt', restorable: true, targetPath: disk });
      const res = await emuLib.run(qemu.img, ['snapshot', '-a', entry.tag, disk], { timeoutMs: 30000 });
      if (!res.ok) return { ok: false, error: 'VM-Snapshot konnte nicht wiederhergestellt werden: ' + (res.stderr || res.stdout || '').slice(0, 200) };
      saveLibrary(lib);
      return { ok: true, safetyCreated: true, library: lib };
    }

    if (entry.kind === 'android-snapshot') {
      return { ok: false, error: 'Android-Snapshots lassen sich nur in einer laufenden Android-Sitzung über den Sitzungsbereich wiederherstellen.' };
    }

    if (entry.kind === 'files') {
      const backupRoot = path.join(savesDir, entry.backupRel || '');
      const contentDir = path.join(backupRoot, 'content');
      if (!fs.existsSync(contentDir)) return { ok: false, error: 'Sicherungsdateien fehlen.' };
      const target = entry.targetPath;
      if (!target) return { ok: false, error: 'Ziel der Sicherung unbekannt.' };
      // Sicherung des aktuellen Zustands vor dem Zurückschreiben (verpflichtend, sofern ein Ziel existiert)
      let safetyId = '';
      if (fs.existsSync(target)) {
        try {
          const safety = await createFileSave(lib, game, game.profiles.find((p) => p.id === entry.profileId), target, { auto: true, name: `Sicherung vor Wiederherstellung – ${new Date().toLocaleString('de-DE')}`, note: 'Automatisch vor Wiederherstellung erstellt' });
          game.saves.unshift(safety);
          safetyId = safety.id;
        } catch (e) {
          return { ok: false, code: 'SAFETY_BACKUP_FAILED', error: 'Sicherung vor Wiederherstellung fehlgeschlagen; der Spielstand wurde nicht zurückgeschrieben: ' + String((e && e.message) || e) };
        }
      }
      let copied = 0;
      try {
        if (entry.sourceKind === 'file') {
          copied = await copyOverwrite(contentDir, target, entry.fileName || '');
        } else {
          fs.mkdirSync(target, { recursive: true });
          copied = await copyOverwrite(contentDir, target);
        }
      } catch (e) {
        return { ok: false, error: 'Wiederherstellen fehlgeschlagen: ' + String((e && e.message) || e) };
      }
      saveLibrary(lib);
      return { ok: true, copied, safetySaveId: safetyId, safetyCreated: !!safetyId, library: lib };
    }
    return { ok: false, error: 'Unbekannte Sicherungsart.' };
  });

  ipcMain.handle('nero:retro:saves-delete', async (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    const entry = (game.saves || []).find((s) => s.id === (payload && payload.saveId));
    if (!entry) return { ok: false, error: 'Sicherung nicht gefunden.' };
    let extraError = '';
    if (entry.kind === 'qemu-snapshot') {
      const { detected } = await refreshDetected();
      const qemu = detected.tools.qemu || {};
      const disk = entry.targetPath;
      if (qemu.img && disk && fs.existsSync(disk) && fs.existsSync(qemu.img)) {
        const res = await emuLib.run(qemu.img, ['snapshot', '-d', entry.tag, disk], { timeoutMs: 20000 });
        if (!res.ok) extraError = 'Snapshot konnte nicht aus dem Datenträger gelöscht werden: ' + (res.stderr || '').slice(0, 160);
      }
    } else if (entry.kind === 'android-snapshot') {
      const st = session.getStatus();
      if (st.active && st.session && st.session.android && st.session.gameId === game.id) {
        await session.androidSnapshot('delete', entry.androidName);
      }
    } else if (entry.kind === 'files') {
      const backupRoot = planLib.resolveInside(savesDir, entry.backupRel || '');
      if (backupRoot && fs.existsSync(backupRoot)) {
        try { fs.rmSync(backupRoot, { recursive: true, force: true }); } catch (e) { extraError = String((e && e.message) || e); }
      }
    }
    game.saves = game.saves.filter((s) => s.id !== entry.id);
    saveLibrary(lib);
    return { ok: true, library: lib, warning: extraError };
  });

  ipcMain.handle('nero:retro:vm-snapshot-create', async (_ev, payload) => {
    const lib = loadLibrary();
    const game = findGame(lib, payload && payload.gameId);
    if (!game) return { ok: false, error: 'Spiel nicht gefunden.' };
    const profile = game.profiles.find((p) => p.id === (payload.profileId || game.activeProfileId));
    if (!profile || profile.emulator !== 'qemu') return { ok: false, error: 'VM-Snapshots sind nur für QEMU-Profile verfügbar.' };
    const st = session.getStatus();
    if (st.active && st.session && st.session.gameId === game.id) return { ok: false, code: 'SESSION_ACTIVE', error: 'VM-Snapshot nur bei beendeter Sitzung möglich (qemu-img arbeitet offline).' };
    const { detected } = await refreshDetected();
    const qemu = detected.tools.qemu || {};
    const disk = path.join(profileVmDir(game.id, profile.id), 'disk.qcow2');
    if (!qemu.img || !fs.existsSync(qemu.img)) return { ok: false, error: 'qemu-img.exe nicht gefunden.' };
    if (!fs.existsSync(disk)) return { ok: false, error: 'Noch kein VM-Datenträger vorhanden. Bitte die VM einmal starten/installieren.' };
    const clean = String((payload && payload.name) || '').trim().replace(/[^A-Za-z0-9_.-]/g, '-').slice(0, 50) || `snapshot-${nowStamp()}`;
    const tag = clean.startsWith('auto-') || clean.startsWith('vor-') || clean.startsWith('profil-') ? 'manuell-' + clean : clean;
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,60}$/.test(tag)) return { ok: false, error: 'Ungültiger Snapshot-Name.' };
    const res = await emuLib.run(qemu.img, ['snapshot', '-c', tag, disk], { timeoutMs: 30000 });
    if (!res.ok) return { ok: false, error: 'Snapshot fehlgeschlagen: ' + (res.stderr || res.stdout || '').slice(0, 200) };
    const entry = { id: planLib.randomId('save'), kind: 'qemu-snapshot', tag, name: `VM-Snapshot: ${tag}`, createdAt: Date.now(), sizeBytes: 0, profileId: profile.id, emulator: 'qemu', auto: false, note: 'Manueller VM-Snapshot (qcow2)', restorable: true, targetPath: disk };
    game.saves.unshift(entry);
    saveLibrary(lib);
    return { ok: true, entry, library: lib };
  });

  /* ------------------------- Kompatibilitätsdatenbank ------------------------- */

  ipcMain.handle('nero:retro:compat-list', (_ev, payload) => {
    const lib = loadLibrary();
    const gameId = payload && payload.gameId;
    const items = gameId ? lib.compat.filter((c) => c.gameId === gameId) : lib.compat;
    return { ok: true, items };
  });

  ipcMain.handle('nero:retro:compat-clear', (_ev, payload) => {
    const lib = loadLibrary();
    const gameId = payload && payload.gameId;
    lib.compat = gameId ? lib.compat.filter((c) => c.gameId !== gameId) : [];
    saveLibrary(lib);
    return { ok: true, library: lib };
  });

  ipcMain.handle('nero:retro:diagnostics', async () => {
    const lib = loadLibrary();
    const { detected, cfg } = await refreshDetected();
    const st = session.getStatus();
    return {
      ok: true,
      diagnostics: {
        schema: 'nero-retro-diagnostics-1',
        generatedAt: new Date().toISOString(),
        app: { appId: 'neroretro', version: app.getVersion(), electron: process.versions.electron, platform: process.platform, arch: process.arch },
        root,
        emulators: detected.emulators.map((e) => ({ id: e.id, detected: e.detected, version: e.version, source: e.source, exePath: e.exePath, missingReason: e.missingReason })),
        android: { sdkPath: detected.android.sdkPath, avds: detected.android.avds, systemImages: detected.android.systemImages },
        config: { paths: cfg.paths, androidSdk: cfg.androidSdk },
        session: st,
        games: lib.games.map((g) => ({ id: g.id, name: g.name, platform: g.platform, sourcePath: g.sourcePath, detection: g.detection, profiles: g.profiles, activeProfileId: g.activeProfileId, saves: (g.saves || []).map((s) => ({ ...s, targetPath: s.targetPath })), lastSession: g.lastSession || null })),
        compatibility: lib.compat,
      },
    };
  });

  session.publishState = publishState;
  publishState();
};

module.exports = exports;
