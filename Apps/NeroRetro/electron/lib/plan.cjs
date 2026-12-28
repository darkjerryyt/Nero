'use strict';
/**
 * NeroRetro – Emulator-Katalog, Systemprofile und Startpläne.
 * Reine Planungslogik: erzeugt echte Kommandozeilen für DOSBox Staging/X,
 * 86Box, QEMU und den Android-Emulator sowie für die Windows-Kompatibilität.
 * Keine Downloads, keine Registry-Änderungen, keine Adminrechte.
 */
const fs = require('fs');
const path = require('path');

const EMULATORS = {
  'dosbox-staging': {
    id: 'dosbox-staging',
    name: 'DOSBox Staging',
    kind: 'hardware-emulation',
    kindLabel: 'Hardware-Emulation (DOS)',
    platforms: ['dos'],
    license: 'GPL-2.0-or-later',
    homepage: 'https://dosbox-staging.org/',
    wingetId: 'DOSBoxStaging.DOSBoxStaging',
    exeNames: ['dosbox.exe'],
    versionArgs: ['--version'],
    description: 'Moderner DOSBox-Nachfolger für DOS-Spiele mit Sound-Blaster- und VGA-Emulation.',
    setupNote: 'Startet DOS-Spiele direkt aus einer Arbeitskopie; Laufwerk C: wird auf den Spielordner abgebildet.',
  },
  'dosbox-x': {
    id: 'dosbox-x',
    name: 'DOSBox-X',
    kind: 'hardware-emulation',
    kindLabel: 'Hardware-Emulation (DOS/Win 9x)',
    platforms: ['dos', 'win31', 'win95', 'win98'],
    license: 'GPL-2.0',
    homepage: 'https://dosbox-x.com/',
    wingetId: 'joncampbell123.DOSBox-X',
    exeNames: ['dosbox-x.exe', 'dosbox.exe'],
    versionArgs: ['-version'],
    description: 'DOSBox-Fork mit erweiterten Möglichkeiten, auch für Windows 3.x/9x-Programme.',
    setupNote: 'Für DOS und ältere Windows-Programme; bei Windows 9x sind Systemmedien nötig.',
  },
  '86box': {
    id: '86box',
    name: '86Box',
    kind: 'hardware-emulation',
    kindLabel: 'Hardware-Emulation (PC)',
    platforms: ['dos', 'win31', 'win95', 'win98', 'winme'],
    license: 'GPL-2.0',
    homepage: 'https://86box.net/',
    wingetId: '86Box.86Box',
    exeNames: ['86box.exe'],
    versionArgs: ['-?'],
    description: 'Präzise PC-Emulation (8086 bis Pentium-II-Ära) für DOS und Windows 3.x/95/98/ME.',
    setupNote: 'Jedes Spiel braucht einmalig eine eingerichtete 86Box-VM im NeroRetro-VM-Ordner (eigenes Windows-Installationsmedium nötig).',
  },
  qemu: {
    id: 'qemu',
    name: 'QEMU',
    kind: 'os-virtualization',
    kindLabel: 'Vollständige Betriebssystem-Virtualisierung',
    platforms: ['dos', 'win31', 'win95', 'win98', 'winme', 'winxp', 'winvista', 'win7', 'win8', 'win10'],
    license: 'GPL-2.0',
    homepage: 'https://www.qemu.org/',
    wingetId: 'SoftwareFreedomConservancy.QEMU',
    exeNames: ['qemu-system-i386.exe', 'qemu-system-x86_64.exe'],
    extraExeNames: ['qemu-img.exe'],
    versionArgs: ['--version'],
    description: 'Vollständige VM mit eigenem Windows-Installationsmedium, getrenntem qcow2-Datenträger und abschaltbarem Netzwerk.',
    setupNote: 'Windows-Installationsmedium (ISO) muss der Nutzer selbst bereitstellen; NeroRetro liefert keine Windows-Medien mit.',
  },
  'android-emulator': {
    id: 'android-emulator',
    name: 'Android-Emulator (Android SDK)',
    kind: 'android-emulator',
    kindLabel: 'Android-Virtualisierung (AVD)',
    platforms: ['android'],
    license: 'Android Software Development Kit License Agreement',
    homepage: 'https://developer.android.com/studio/run/emulator',
    wingetId: 'Google.AndroidStudio',
    exeNames: ['emulator.exe'],
    versionArgs: ['-version'],
    sdkBased: true,
    description: 'Android Virtual Devices (AVD) für APK-Spiele; Auflösung/DPI und Snapshots werden über ADB gesteuert.',
    setupNote: 'Android SDK (Emulator, Plattform-Tools/ADB, Systemabbild) wird benötigt; Systemabbilder unterliegen der Android-SDK-Lizenz und werden nicht mitgeliefert.',
  },
  native: {
    id: 'native',
    name: 'Windows-Kompatibilität (Host)',
    kind: 'compatibility-layer',
    kindLabel: 'Kompatibilitätsschicht (Host-Windows)',
    platforms: ['winxp', 'winvista', 'win7', 'win8', 'win10'],
    license: 'Teil von Windows',
    homepage: '',
    wingetId: '',
    exeNames: [],
    installable: false,
    description: 'Startet die Arbeitskopie direkt auf dem Host-Windows mit passender Kompatibilitätsebene. Keine Isolation, dafür schnell und ohne zusätzliche Medien.',
    setupNote: 'Läuft nicht isoliert auf dem Host; Originaldateien bleiben durch die Arbeitskopie geschützt. Netzwerk lässt sich hier nicht abschalten.',
  },
};

const METHOD_LABELS = {
  'hardware-emulation': 'Echte Hardware-Emulation',
  'os-virtualization': 'Vollständige Betriebssystem-Virtualisierung',
  'compatibility-layer': 'Kompatibilitätsschicht',
  'runtime-graphics': 'Laufzeit-/Grafikkompatibilität',
  'android-emulator': 'Android-Emulator',
};

const PLATFORM_LABELS = {
  dos: 'MS-DOS',
  win31: 'Windows 3.x',
  win95: 'Windows 95',
  win98: 'Windows 98',
  winme: 'Windows ME',
  winxp: 'Windows XP',
  winvista: 'Windows Vista',
  win7: 'Windows 7',
  win8: 'Windows 8 / 8.1',
  win10: 'Windows 10 / 11',
  android: 'Android',
  unknown: 'Unbekannt',
};

const PLATFORMS = ['dos', 'win31', 'win95', 'win98', 'winme', 'winxp', 'winvista', 'win7', 'win8', 'win10', 'android'];

const PROFILE_DEFAULTS = {
  dos: { emulator: 'dosbox-staging', cpu: '486DX2 / Pentium (emuliert)', memoryMb: 32, vga: 'VGA / SVGA', sound: 'Sound Blaster 16', resolution: '800x600', aspect: '4:3', inputMode: 'keyboard-mouse', vmDiskGb: 0 },
  win31: { emulator: '86box', cpu: '386DX / 486', memoryMb: 16, vga: 'VGA (86Box)', sound: 'Sound Blaster 16', resolution: '640x480', aspect: '4:3', inputMode: 'keyboard-mouse', vmDiskGb: 4 },
  win95: { emulator: '86box', cpu: '486DX2-66', memoryMb: 32, vga: 'S3 Trio64', sound: 'Sound Blaster 16', resolution: '800x600', aspect: '4:3', inputMode: 'keyboard-mouse', vmDiskGb: 8 },
  win98: { emulator: '86box', cpu: 'Pentium II', memoryMb: 128, vga: '3D-fähige Grafikkarte (86Box)', sound: 'Sound Blaster 16', resolution: '800x600', aspect: '4:3', inputMode: 'keyboard-mouse', vmDiskGb: 12 },
  winme: { emulator: '86box', cpu: 'Pentium III', memoryMb: 256, vga: '3D-fähige Grafikkarte (86Box)', sound: 'Sound Blaster 16', resolution: '800x600', aspect: '4:3', inputMode: 'keyboard-mouse', vmDiskGb: 16 },
  winxp: { emulator: 'native', fallback: 'qemu', guestArch: 'x86', cpu: 'Passend zur Anwendung (Host)', memoryMb: 512, vga: 'DirectX-9-Unterstützung (Host) bzw. QEMU-Standard-VGA', sound: 'Host-Audio (Windows-Kompatibilität)', resolution: '1024x768', aspect: '4:3', inputMode: 'keyboard-mouse', vmDiskGb: 32 },
  winvista: { emulator: 'native', fallback: 'qemu', guestArch: 'x86', cpu: 'Passend zur Anwendung (Host)', memoryMb: 1024, vga: 'DirectX-Unterstützung (Host) bzw. QEMU-Standard-VGA', sound: 'Host-Audio (Windows-Kompatibilität)', resolution: '1024x768', aspect: '4:3', inputMode: 'keyboard-mouse', vmDiskGb: 40 },
  win7: { emulator: 'native', fallback: 'qemu', guestArch: 'x64', cpu: 'Passend zur Anwendung (Host)', memoryMb: 2048, vga: 'DirectX-Unterstützung (Host) bzw. QEMU-Standard-VGA', sound: 'Host-Audio (Windows-Kompatibilität)', resolution: '1280x720', aspect: '16:9', inputMode: 'keyboard-mouse', vmDiskGb: 64 },
  win8: { emulator: 'native', fallback: 'qemu', guestArch: 'x64', cpu: 'Passend zur Anwendung (Host)', memoryMb: 2048, vga: 'DirectX-Unterstützung (Host)', sound: 'Host-Audio', resolution: '1280x720', aspect: '16:9', inputMode: 'keyboard-mouse', vmDiskGb: 64 },
  win10: { emulator: 'native', fallback: 'qemu', guestArch: 'x64', cpu: 'Passend zur Anwendung (Host)', memoryMb: 4096, vga: 'DirectX-Unterstützung (Host)', sound: 'Host-Audio', resolution: '1280x720', aspect: '16:9', inputMode: 'keyboard-mouse', vmDiskGb: 80 },
  android: { emulator: 'android-emulator', cpu: 'Emuliert (AVD)', memoryMb: 0, vga: 'AVD-GPU (auto)', sound: 'Android-Audio', resolution: '1280x720', aspect: '16:9', inputMode: 'touch', vmDiskGb: 0 },
};

const DEFAULT_HOTKEYS = { fullscreen: 'F11', screenshot: 'F12', back: 'F10', quit: 'Ctrl+Shift+Q' };

function randomId(prefix) {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function cleanResolution(value, fallback = '800x600') {
  const m = /^(\d{3,5})x(\d{3,5})$/.exec(String(value || '').trim());
  if (!m) return fallback;
  const w = clampInt(m[1], 320, 7680, 800);
  const h = clampInt(m[2], 200, 4320, 600);
  return `${w}x${h}`;
}

function normalizeProfile(raw, fallbackPlatform = 'dos') {
  const r = raw && typeof raw === 'object' ? raw : {};
  const platform = PLATFORMS.includes(r.platform) ? r.platform : PLATFORMS.includes(fallbackPlatform) ? fallbackPlatform : 'dos';
  const def = PROFILE_DEFAULTS[platform] || PROFILE_DEFAULTS.dos;
  const allowedEmulators = Object.values(EMULATORS).filter((e) => e.platforms.includes(platform)).map((e) => e.id);
  const emulator = allowedEmulators.includes(r.emulator) ? r.emulator : def.emulator;
  const now = Date.now();
  const out = {
    id: typeof r.id === 'string' && r.id ? r.id : randomId('prof'),
    name: String(r.name || 'Systemprofil').trim().slice(0, 80) || 'Systemprofil',
    platform,
    emulator,
    guestArch: r.guestArch === 'x64' ? 'x64' : r.guestArch === 'x86' ? 'x86' : def.guestArch || 'x86',
    cpu: String(r.cpu ?? def.cpu).slice(0, 120),
    memoryMb: clampInt(r.memoryMb ?? def.memoryMb, platform === 'android' ? 0 : 16, 65536, def.memoryMb),
    vga: String(r.vga ?? def.vga).slice(0, 120),
    sound: String(r.sound ?? def.sound).slice(0, 120),
    resolution: cleanResolution(r.resolution ?? def.resolution, def.resolution),
    aspect: ['auto', '4:3', '16:9', '16:10', '5:4', 'frei'].includes(r.aspect) ? r.aspect : def.aspect || '4:3',
    dpi: clampInt(r.dpi ?? 240, 0, 640, 240),
    apiLevel: clampInt(r.apiLevel ?? 0, 0, 99, 0),
    abi: ['x86', 'x86_64', 'arm64-v8a', 'armeabi-v7a', ''].includes(String(r.abi || '')) ? String(r.abi || '') : '',
    androidVariant: String(r.androidVariant || '').slice(0, 40),
    avdName: String(r.avdName || '').trim().slice(0, 80),
    inputMode: ['keyboard-mouse', 'gamepad', 'touch'].includes(r.inputMode) ? r.inputMode : def.inputMode || 'keyboard-mouse',
    executable: String(r.executable || '').replace(/\\/g, '/').replace(/^\/+/, '').slice(0, 400),
    args: String(r.args || '').slice(0, 1000),
    cdImage: String(r.cdImage || '').slice(0, 1000),
    osIso: String(r.osIso || '').slice(0, 1000),
    osInstalled: !!r.osInstalled,
    vmDiskGb: clampInt(r.vmDiskGb ?? def.vmDiskGb, 0, 1024, def.vmDiskGb),
    savePath: String(r.savePath || '').replace(/\\/g, '/').replace(/^\/+/, '').replace(/\.\./g, '').slice(0, 300),
    autoBackup: r.autoBackup !== false,
    network: !!r.network,
    sharedFolder: '',
    fullscreenMode: r.fullscreenMode === 'borderless' ? 'borderless' : 'window',
    volume: clampInt(r.volume ?? 80, 0, 100, 80),
    notes: String(r.notes || '').slice(0, 2000),
    createdAt: Number(r.createdAt) || now,
    updatedAt: Number(r.updatedAt) || now,
  };
  if (platform === 'winxp' || platform === 'winvista' || platform === 'win7') {
    // Kopierschutz-Hinweis aus dem Spiel kann QEMU als Primär empfehlen; Aufrufer setzt das.
    if (!allowedEmulators.includes(out.emulator)) out.emulator = def.emulator;
  }
  return out;
}

function createSuggestedProfile({ platform, detection, gameName, profileName }) {
  const p = PLATFORMS.includes(platform) ? platform : 'dos';
  const def = PROFILE_DEFAULTS[p];
  const rec = detection && detection.recommendation;
  const emulator = rec && rec.primary && EMULATORS[rec.primary] && EMULATORS[rec.primary].platforms.includes(p) ? rec.primary : def.emulator;
  const apk = detection && detection.apk ? detection.apk : null;
  const raw = {
    name: profileName || `Empfohlen – ${PLATFORM_LABELS[p] || p}`,
    platform: p,
    emulator,
    ...def,
    emulator,
    executable: detection && detection.executable ? detection.executable : '',
  };
  if (p === 'android' && apk) {
    raw.apiLevel = apk.minSdk || 30;
    raw.abi = apk.abis.includes('x86_64') ? 'x86_64' : apk.abis.includes('x86') ? 'x86' : apk.abis.includes('arm64-v8a') ? 'arm64-v8a' : apk.abis.includes('armeabi-v7a') ? 'armeabi-v7a' : '';
    raw.dpi = raw.apiLevel >= 30 ? 420 : raw.apiLevel >= 23 ? 320 : 240;
    raw.resolution = raw.apiLevel >= 30 ? '1280x720' : '800x480';
    raw.abi = raw.abi || 'x86_64';
  }
  if (p === 'win7' && detection && (detection.architecture === 'x86' || detection.architecture === 'x86_16')) raw.guestArch = 'x86';
  if (p === 'winvista' && detection && detection.architecture === 'x64') raw.guestArch = 'x64';
  if (p === 'winxp' && detection && detection.architecture === 'x64') raw.guestArch = 'x64';
  return normalizeProfile(raw, p);
}

function splitArgs(input) {
  const out = [];
  const text = String(input || '').trim();
  if (!text) return out;
  let cur = '';
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur) {
        out.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur) out.push(cur);
  return out.slice(0, 40);
}

function resolveInside(root, rel) {
  const base = path.resolve(root);
  const target = path.resolve(base, String(rel || '').replace(/\//g, path.sep));
  if (target !== base && !target.startsWith(base + path.sep)) return null;
  return target;
}

function isRegularFile(p) {
  try {
    return !!p && fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function isDelimited(text) {
  return /^[A-Za-z0-9_.\-/\\ ]+$/.test(text) && !/["\r\n]/.test(text);
}

function dosQuote(value) {
  return `"${String(value).replace(/"/g, '')}"`;
}

function buildDosboxConfig({ workDir, executable, args, cdImage, floppyImage }) {
  const lines = ['[autoexec]'];
  lines.push(`mount c ${dosQuote(path.resolve(workDir))}`);
  lines.push('c:');
  if (cdImage && fs.existsSync(cdImage)) {
    lines.push(`imgmount d ${dosQuote(cdImage)} -t iso -fs iso`);
  }
  if (floppyImage && fs.existsSync(floppyImage)) {
    lines.push(`imgmount a ${dosQuote(floppyImage)} -t floppy`);
  }
  const rel = String(executable || '').replace(/\\/g, '/');
  const dir = path.posix.dirname(rel);
  const file = path.posix.basename(rel);
  if (dir && dir !== '.') {
    lines.push(`cd ${dir.split('/').map((s) => (isDelimited(s) ? s : dosQuote(s))).join('\\')}`);
  }
  const cleanArgs = splitArgs(args).map((a) => (/^[A-Za-z0-9_.\-/=:]+$/.test(a) ? a : dosQuote(a)));
  lines.push([dosQuote(file), ...cleanArgs].join(' '));
  return lines.join('\r\n') + '\r\n';
}

function compatLayerFor(platform) {
  if (platform === 'winxp') return 'WINXPSP3';
  if (platform === 'win7') return 'WIN7RTM';
  return '';
}

function buildLaunchPlan({ game, profile, tools, paths, qmpPort, androidPort }) {
  const warn = [];
  const result = { ok: false, warnings: warn, emulator: profile.emulator, kind: EMULATORS[profile.emulator]?.kind || 'unknown', kindLabel: EMULATORS[profile.emulator]?.kindLabel || '', sessionType: profile.emulator, filesToWrite: [] };
  const fail = (code, error, extra = {}) => ({ ...result, ok: false, code, error, ...extra });
  if (!profile) return fail('NO_PROFILE', 'Kein Systemprofil ausgewählt.');
  const platform = profile.platform;
  const workDir = paths.workDir;
  const emulatorId = profile.emulator;

  if (platform === 'unknown') return fail('PLATFORM_UNKNOWN', 'Plattform nicht bestimmt. Bitte im Spiel ein Systemprofil mit Plattform wählen.');

  if (emulatorId === 'native') {
    if (!['winxp', 'winvista', 'win7', 'win8', 'win10'].includes(platform)) return fail('EMULATOR_UNSUPPORTED', 'Die Windows-Kompatibilität ist nur für Windows-Spiele gedacht.');
    const exeRel = game.executable || profile.executable || '';
    const exe = resolveInside(workDir, exeRel);
    if (!String(exeRel).trim() || !isRegularFile(exe)) return fail('EXECUTABLE_MISSING', exeRel ? `Startdatei nicht gefunden: ${exeRel}` : 'Keine Startdatei im Arbeitsordner gefunden. Bitte im Profil eine Startdatei wählen.');
    if (/\.(bat|cmd)$/i.test(exe)) return fail('BATCH_UNSUPPORTED', 'Batchdateien (.bat/.cmd) können nicht direkt über die Windows-Kompatibilität gestartet werden. Bitte eine EXE als Startdatei wählen; für DOS-Batchspiele ein DOSBox-Profil verwenden.');
    const env = { ...process.env };
    const layer = compatLayerFor(platform);
    if (layer) env.__COMPAT_LAYER = layer;
    if (!profile.network) warn.push('Windows-Kompatibilität läuft auf dem Host: Netzwerk lässt sich dabei nicht abschalten.');
    warn.push('Host-Kompatibilität ist keine Isolation. Bei Kopierschutz-/Treiberproblemen ein QEMU-Profil verwenden.');
    const args = [...splitArgs(profile.args)];
    return {
      ...result,
      ok: true,
      code: 'OK',
      exePath: exe,
      args,
      cwd: path.dirname(exe),
      env,
      compatLayer: layer || '',
      usesHostNetwork: true,
      verify: { requireWindow: true, processOnlyNoSuccess: true },
    };
  }

  if (emulatorId === 'dosbox-staging' || emulatorId === 'dosbox-x') {
    const exePath = typeof tools[emulatorId] === 'string' ? tools[emulatorId] : '';
    if (!exePath || !fs.existsSync(exePath)) return fail('EMULATOR_MISSING', `${EMULATORS[emulatorId].name} ist nicht installiert oder kein Pfad hinterlegt.`);
    const exeRel = game.executable || profile.executable || '';
    const exe = resolveInside(workDir, exeRel);
    const cdImage = profile.cdImage || game.mediaFiles?.[0]?.path || game.cdImage || '';
    if (!String(exeRel).trim() || !isRegularFile(exe)) {
      return fail('EXECUTABLE_MISSING', cdImage
        ? 'Im Arbeitsordner wurde keine Startdatei gefunden. Ein reines Datenträgerabbild (ISO/CUE) wird von DOSBox nur eingebunden, startet das Spiel aber nicht selbst. Bitte im Profil eine Startdatei im Arbeitsordner wählen oder ein QEMU-/86Box-Profil mit eigener VM verwenden.'
        : 'Startdatei im Arbeitsordner nicht gefunden. Bitte im Profil eine Startdatei wählen.');
    }
    const confPath = path.join(paths.gameDir, `start-${profile.id}.conf`);
    const content = buildDosboxConfig({
      workDir,
      executable: exeRel,
      args: profile.args,
      cdImage,
      floppyImage: profile.floppyImage || game.mediaFiles?.find?.((m) => /floppy|img|ima/i.test(m.role || m.name || ''))?.path || '',
    });
    const args = emulatorId === 'dosbox-staging' ? ['--conf', confPath, '--noconsole'] : ['-conf', confPath];
    if (!cdImage) warn.push('Kein CD-Abbild eingebunden. Falls das Spiel eine CD verlangt, im Profil ein ISO/CUE-Abbild wählen.');
    if (cdImage && !fs.existsSync(cdImage)) warn.push('CD-Abbild nicht gefunden: ' + cdImage);
    return {
      ...result,
      ok: true,
      code: 'OK',
      exePath,
      args,
      cwd: workDir,
      env: { ...process.env },
      filesToWrite: [{ path: confPath, content }],
      usesHostNetwork: false,
      cdImage: cdImage || '',
      verify: { requireWindow: true },
      notes: ['DOSBox wird von NeroRetro im Fenster gesteuert; Laufwerk C: ist die Arbeitskopie, Originaldateien bleiben unberührt.'],
    };
  }

  if (emulatorId === '86box') {
    const exePath = typeof tools['86box'] === 'string' ? tools['86box'] : '';
    if (!exePath || !fs.existsSync(exePath)) return fail('EMULATOR_MISSING', '86Box ist nicht installiert oder kein Pfad hinterlegt.');
    const vmDir = paths.vmDir;
    const cfgFile = path.join(vmDir, '86box.cfg');
    if (!fs.existsSync(cfgFile)) {
      return fail('VM_SETUP_REQUIRED', 'Für 86Box muss zuerst eine VM eingerichtet werden. NeroRetro legt den VM-Ordner an; 86Box braucht einmalig eine Konfiguration (Platine, CPU, RAM, Laufwerk) mit eigenem Windows-/DOS-Medium.', {
        setup: { exePath, args: [], cwd: vmDir, vmDir },
      });
    }
    warn.push('Konfiguration der 86Box-VM (Platine, CPU, RAM, Laufwerke, Sound) wird in 86Box selbst verwaltet; Profilwerte gelten für Anzeige und neu erstellte Profile.');
    return {
      ...result,
      ok: true,
      code: 'OK',
      exePath,
      args: ['-P', vmDir, '-N'],
      cwd: vmDir,
      env: { ...process.env },
      vmDir,
      usesHostNetwork: false,
      verify: { requireWindow: true },
    };
  }

  if (emulatorId === 'qemu') {
    const q = tools.qemu || {};
    const want64 = profile.guestArch === 'x64';
    const systemExe = want64 ? q.system64 : q.system32;
    if (!systemExe || !fs.existsSync(systemExe)) return fail('EMULATOR_MISSING', `QEMU (${want64 ? 'qemu-system-x86_64.exe' : 'qemu-system-i386.exe'}) ist nicht installiert oder kein Pfad hinterlegt.`);
    if (!q.img || !fs.existsSync(q.img)) return fail('EMULATOR_MISSING', 'qemu-img.exe wurde nicht gefunden (QEMU-Installation prüfen).');
    const vmDir = paths.vmDir;
    const disk = path.join(vmDir, 'disk.qcow2');
    const diskExists = fs.existsSync(disk);
    const osIso = profile.osIso && fs.existsSync(profile.osIso) ? profile.osIso : '';
    let createDisk = null;
    if (!diskExists) {
      if (!osIso) return fail('OS_MEDIA_REQUIRED', 'QEMU braucht ein eigenes Windows-Installationsmedium (ISO). NeroRetro liefert keine Windows-Medien mit. Bitte im Profil unter „Windows-ISO“ eine eigene Datei wählen.', { setup: { action: 'qemu-profile' } });
      const gb = Math.max(1, Number(profile.vmDiskGb) || 16);
      createDisk = { exePath: q.img, args: ['create', '-f', 'qcow2', disk, `${gb}G`] };
    }
    let boot = 'c';
    let cdrom = '';
    if (!profile.osInstalled) {
      if (!osIso) return fail('OS_MEDIA_REQUIRED', 'Die VM ist noch nicht installiert. Bitte im Profil eine eigene Windows-ISO auswählen oder „Windows ist installiert“ aktivieren.', { setup: { action: 'qemu-profile' } });
      boot = 'd';
      cdrom = osIso;
      warn.push('Installationsmodus: Die VM bootet von der Windows-ISO. Nach der Installation im Profil „Windows ist installiert“ aktivieren, damit der Datenträger nicht erneut eingebunden wird.');
    } else {
      const gameCd = profile.cdImage || game.mediaFiles?.find?.((m) => /\.(iso|cue|img)$/i.test(m.path || ''))?.path || '';
      if (gameCd && fs.existsSync(gameCd)) cdrom = gameCd;
    }
    const args = [
      '-name', String(game.name || 'NeroRetro').replace(/[",\r\n]/g, ' ').slice(0, 60),
      '-m', `${clampInt(profile.memoryMb, 64, 65536, 512)}M`,
      '-drive', `file=${disk},format=qcow2,if=ide`,
      '-rtc', 'base=localtime',
      '-boot', boot,
    ];
    if (boot === 'd' && !diskExists) {
      // frischer Datenträger: ohne Boot-Menü direkt von CD
    }
    if (cdrom) args.push('-cdrom', cdrom);
    if (profile.network) args.push('-nic', `user,model=${platform === 'winxp' || platform === 'winvista' ? 'rtl8139' : 'e1000'}`);
    else args.push('-nic', 'none');
    if (qmpPort) args.push('-qmp', `tcp:127.0.0.1:${qmpPort},server=on,wait=off`);
    warn.push('Die VM läuft getrennt vom Host; Netzwerk ist ' + (profile.network ? 'eingeschaltet (QEMU user-Netz)' : 'ausgeschaltet (-nic none)') + '. Gemeinsame Ordner sind in dieser Version nicht aktiv.');
    return {
      ...result,
      ok: true,
      code: 'OK',
      exePath: systemExe,
      args,
      cwd: vmDir,
      env: { ...process.env },
      createDisk,
      vmDisk: disk,
      qemuImg: q.img,
      qmpPort: qmpPort || 0,
      usesHostNetwork: !!profile.network,
      verify: { requireWindow: true },
      notes: ['Datenträger liegt getrennt unter dem NeroRetro-VM-Ordner; Snapshots werden über qemu-img verwaltet.'],
    };
  }

  if (emulatorId === 'android-emulator') {
    const a = tools.android || {};
    if (!a.emulator || !fs.existsSync(a.emulator)) return fail('EMULATOR_MISSING', 'Android-Emulator wurde nicht gefunden. Bitte Android SDK (Emulator) installieren oder den SDK-Pfad in den Einstellungen setzen.');
    if (!a.adb || !fs.existsSync(a.adb)) return fail('EMULATOR_MISSING', 'ADB (platform-tools) wurde nicht gefunden. Bitte Android SDK platform-tools installieren.');
    if (!profile.avdName) return fail('AVD_REQUIRED', 'Kein Android Virtual Device (AVD) ausgewählt. Bitte in den Emulatoren ein AVD anlegen oder im Profil auswählen.', { setup: { action: 'android-avd' } });
    const avds = Array.isArray(paths.avds) ? paths.avds : [];
    const avd = avds.find((x) => x.name === profile.avdName);
    if (!avd) return fail('AVD_REQUIRED', `AVD „${profile.avdName}“ existiert nicht (mehr). Bitte AVD prüfen oder neu auswählen.`, { setup: { action: 'android-avd' } });
    const apkPath = game.apkPath || game.sourcePath;
    if (!apkPath || !fs.existsSync(apkPath)) return fail('APK_MISSING', 'APK-Datei nicht gefunden: ' + (apkPath || ''));
    const apk = game.detection?.apk || {};
    if (apk.minSdk && avd.apiLevel && avd.apiLevel < apk.minSdk) {
      return fail('API_MISMATCH', `Das AVD läuft auf Android API ${avd.apiLevel}, die APK verlangt mindestens API ${apk.minSdk}. Bitte ein AVD mit passender (oder höherer) API-Stufe wählen.`, { setup: { action: 'android-avd' } });
    }
    if (apk.abis && apk.abis.length && avd.abi && /x86/.test(avd.abi) && !apk.abis.some((x) => /x86/.test(x))) {
      warn.push(`APK enthält native Bibliotheken nur für ${apk.abis.join(', ')}; das AVD ist ${avd.abi}. Die Installation kann fehlschlagen oder sehr langsam sein.`);
    }
    if (avd.apiLevel && avd.apiLevel < 21) warn.push(`AVD nutzt Android API ${avd.apiLevel} (alt). Snapshots und manche Emulator-Funktionen sind eingeschränkt.`);
    const port = androidPort || 5554;
    const args = ['-avd', profile.avdName, '-no-boot-anim', '-gpu', 'auto', '-port', String(port)];
    return {
      ...result,
      ok: true,
      code: 'OK',
      exePath: a.emulator,
      args,
      cwd: path.dirname(a.emulator),
      env: { ...process.env, ANDROID_SDK_ROOT: paths.androidSdk || process.env.ANDROID_SDK_ROOT || '' },
      usesHostNetwork: false,
      android: {
        adb: a.adb,
        serial: `emulator-${port}`,
        port,
        apkPath,
        packageName: apk.packageName || '',
        resolution: profile.resolution,
        dpi: profile.dpi,
        disableNetwork: !profile.network,
        volume: profile.volume,
        avdName: profile.avdName,
      },
      verify: { requireWindow: true, android: true },
      notes: ['APK wird nach dem Boot per ADB installiert und gestartet; Maus/Tastatur steuert das Android-Gerät wie Touch-/Tastatureingabe.'],
    };
  }

  return fail('EMULATOR_UNSUPPORTED', `Emulator ${emulatorId} wird für ${PLATFORM_LABELS[platform] || platform} nicht unterstützt.`);
}

function alternativeProfile(profile, platform = profile.platform, preferredEmulator) {
  const def = PROFILE_DEFAULTS[platform] || PROFILE_DEFAULTS.dos;
  const allowed = Object.values(EMULATORS).filter((e) => e.platforms.includes(platform)).map((e) => e.id);
  let next = preferredEmulator && allowed.includes(preferredEmulator) && preferredEmulator !== profile.emulator ? preferredEmulator : '';
  if (!next) {
    const rec = (platform === 'winxp' || platform === 'winvista' || platform === 'win7') && profile.emulator === 'native' ? 'qemu' : def.fallback || '';
    next = rec && allowed.includes(rec) && rec !== profile.emulator ? rec : allowed.find((e) => e !== profile.emulator) || profile.emulator;
  }
  const base = normalizeProfile({ ...profile, id: undefined, name: `${profile.name} – Alternative (${EMULATORS[next]?.name || next})`, emulator: next, createdAt: undefined, updatedAt: undefined }, platform);
  if (next === 'qemu' && (platform === 'winxp' || platform === 'winvista')) base.guestArch = 'x86';
  if (next === 'native' || next === 'qemu') base.osInstalled = next === 'native' ? false : base.osInstalled;
  return base;
}

function buildCompatSuggestions({ result, code, error, exitCode, game, profile, emulatorVersions = {} }) {
  const tips = [];
  const platform = profile?.platform || game?.detection?.platform || 'unknown';
  const c = code || '';
  if (c === 'EMULATOR_MISSING') {
    tips.push('Emulator installieren oder in der Emulatoren-Seite einen vorhandenen Pfad auswählen.');
    if (platform === 'android') tips.push('Android SDK installieren (Emulator + platform-tools) oder SDK-Pfad in den Einstellungen setzen.');
  }
  if (c === 'OS_MEDIA_REQUIRED') tips.push('Eigene Windows-ISO im Systemprofil bei „Windows-ISO“ eintragen (NeroRetro liefert keine Windows-Medien).');
  if (c === 'VM_SETUP_REQUIRED') tips.push('86Box öffnen und im VM-Ordner einmalig eine Maschine einrichten (Platine, CPU, RAM, Laufwerk, Sound) und das Spiel darin installieren.');
  if (c === 'AVD_REQUIRED') tips.push('In der Emulatoren-Seite ein AVD anlegen bzw. im Profil ein vorhandenes AVD auswählen.');
  if (c === 'API_MISMATCH') tips.push('Ein AVD mit passender Android-API-Stufe verwenden oder ein Systemabbild für die benötigte Version installieren.');
  if (c === 'ABI_MISMATCH' || /NO_MATCHING_ABIS/i.test(String(error || ''))) tips.push('APK-Architektur passt nicht zum AVD: ein x86_64-ABI-Image oder eine APK für die passende Architektur verwenden.');
  if (c === 'PLATFORM_UNKNOWN' || c === 'NO_PROFILE') tips.push('Im Spiel ein Systemprofil mit bekannter Plattform anlegen.');
  if (c === 'EXECUTABLE_MISSING') tips.push('Im Profil die Startdatei prüfen (muss als Datei im Arbeitsordner des Spiels liegen). Reine ISO/CUE-Abbilder sind kein Startbefehl; dafür QEMU oder 86Box mit eigener VM verwenden.');
  if (c === 'BATCH_UNSUPPORTED') tips.push('Eine EXE als Startdatei wählen; DOS-Batchspiele in einem DOSBox-Profil starten.');
  if (c === 'UNSUPPORTED_PLATFORM') tips.push('NeroRetro unterstützt nur DOS-, Windows- und Android-Spiele; für Konsolen- und Heimcomputer-ROMs ist kein Emulator integriert.');
  if (c === 'SAFETY_BACKUP_FAILED') tips.push('Sicherung vor Wiederherstellung fehlgeschlagen: freien Speicher/Schreibrechte prüfen und erneut versuchen; der alte Stand bleibt unverändert.');
  if (c === 'PROCESS_EXITED') {
    tips.push(`Der Prozess wurde mit Code ${exitCode ?? '?'} beendet. Protokollauszug im Fehlerbericht prüfen.`);
    tips.push('Anderes Systemprofil oder anderen Emulator testen (z. B. Alternative „QEMU“ bei Host-Problemen oder „Windows-Kompatibilität“ bei VM-Problemen).');
    if (game?.detection?.copyProtection?.length) tips.push('Kopierschutz-Hinweis erkannt: Original-CD/Abbild einbinden oder eine VM verwenden; alte Kopierschutztreiber laufen auf modernem Windows meist nicht.');
    if (game?.detection?.cdRequired) tips.push('CD-Abbild (ISO/CUE) im Profil einbinden, falls das Spiel einen Datenträger verlangt.');
    if (game?.detection?.directX?.length) tips.push(`DirectX-Bedarf erkannt (${game.detection.directX.join(', ')}): Windows-Kompatibilität oder QEMU mit passender Windows-Version testen.`);
  }
  if (c === 'WINDOW_TIMEOUT' || c === 'LAUNCH_UNVERIFIED') tips.push('Prozess läuft, aber kein Fenster erkannt: Emulator-Konsole/Log prüfen, VM-Setup abschließen oder anderes Profil testen. Kein Start gilt als bestätigt.');
  if (/INSTALL_FAILED/i.test(String(error || ''))) tips.push('APK-Installation im Android-Emulator fehlgeschlagen: Meldung im Fehlerbericht lesen (häufig falsche ABI oder zu alte Android-Version).');
  if (c === 'SESSION_ACTIVE') tips.push('Zuerst die laufende Sitzung beenden.');
  if (!tips.length) tips.push('Profil prüfen, Protokoll ansehen und ein alternatives Profil bzw. einen anderen Emulator testen.');
  const versions = emulatorVersions[profile?.emulator];
  if (versions) tips.push(`Verwendete Emulatorversion: ${profile?.emulator} ${versions}.`);
  return Array.from(new Set(tips)).slice(0, 8);
}

module.exports = {
  EMULATORS,
  METHOD_LABELS,
  PLATFORM_LABELS,
  PLATFORMS,
  PROFILE_DEFAULTS,
  DEFAULT_HOTKEYS,
  normalizeProfile,
  createSuggestedProfile,
  splitArgs,
  resolveInside,
  buildDosboxConfig,
  compatLayerFor,
  buildLaunchPlan,
  alternativeProfile,
  buildCompatSuggestions,
  randomId,
  clampInt,
  cleanResolution,
};
