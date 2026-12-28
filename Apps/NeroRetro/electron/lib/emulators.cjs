'use strict';
/**
 * NeroRetro – Emulator-Erkennung, Versionsabfrage, Android-AVD-Verwaltung
 * und Installation über winget (nur Katalog-Pakete, keine beliebigen EXEs).
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, spawnSync } = require('child_process');
const { EMULATORS } = require('./plan.cjs');

function run(exe, args, opts = {}) {
  return new Promise((resolve) => {
    let child;
    const timeoutMs = opts.timeoutMs || 15000;
    try {
      child = spawn(exe, args, {
        cwd: opts.cwd,
        env: opts.env || process.env,
        windowsHide: opts.windowsHide !== false,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      resolve({ ok: false, code: -1, stdout: '', stderr: String((e && e.message) || e), spawnError: true });
      return;
    }
    let stdout = '';
    let stderr = '';
    let done = false;
    const finish = (res) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(res);
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      finish({ ok: false, code: -2, stdout, stderr, timeout: true });
    }, timeoutMs);
    child.stdout.on('data', (d) => {
      stdout += d.toString('utf8');
      if (opts.onData) opts.onData(d.toString('utf8'));
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString('utf8');
      if (opts.onData) opts.onData(d.toString('utf8'));
    });
    child.on('error', (e) => finish({ ok: false, code: -1, stdout, stderr: String((e && e.message) || e), spawnError: true }));
    child.on('close', (code) => finish({ ok: code === 0, code, stdout, stderr }));
  });
}

function existsFile(p) {
  try {
    return !!p && fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function existsDir(p) {
  try {
    return !!p && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function envRoots() {
  const roots = [];
  for (const key of ['ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432']) {
    if (process.env[key]) roots.push(process.env[key]);
  }
  if (process.env.LOCALAPPDATA) {
    roots.push(path.join(process.env.LOCALAPPDATA, 'Programs'));
    roots.push(process.env.LOCALAPPDATA);
  }
  if (process.env.ProgramData) roots.push(process.env.ProgramData);
  return Array.from(new Set(roots.filter(Boolean)));
}

function findExeInKnownFolders(exeNames, folderHints = []) {
  const roots = envRoots();
  const direct = [];
  for (const root of roots) {
    for (const hint of folderHints) {
      for (const exe of exeNames) {
        direct.push(path.join(root, hint, exe));
        direct.push(path.join(root, hint, hint, exe));
      }
    }
  }
  for (const p of direct) if (existsFile(p)) return p;
  // Höchstens zwei Ebenen in Programmordnern suchen (nur bekannte Namen).
  const nameSet = new Set(exeNames.map((n) => n.toLowerCase()));
  for (const root of roots) {
    let entries = [];
    try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { continue; }
    for (const ent of entries) {
      if (!ent.isDirectory() || ent.name === 'WindowsApps') continue;
      const dir = path.join(root, ent.name);
      let sub = [];
      try { sub = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
      for (const s of sub) {
        if (s.isFile() && nameSet.has(s.name.toLowerCase())) return path.join(dir, s.name);
        if (s.isDirectory() && /bin|emulator/i.test(s.name)) {
          for (const n of exeNames) {
            const p = path.join(dir, s.name, n);
            if (existsFile(p)) return p;
          }
        }
      }
    }
  }
  return '';
}

function whereExe(name) {
  if (process.platform !== 'win32') return '';
  try {
    const res = spawnSync('where.exe', [name], { encoding: 'utf8', timeout: 4000, windowsHide: true });
    if (res.status === 0) {
      const first = String(res.stdout || '').split(/\r?\n/).map((s) => s.trim()).find((s) => s && existsFile(s));
      return first || '';
    }
  } catch {
    /* ignore */
  }
  return '';
}

function findWinget() {
  const direct = whereExe('winget.exe');
  if (direct) return direct;
  if (process.env.LOCALAPPDATA) {
    const p = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', 'winget.exe');
    if (existsFile(p)) return p;
  }
  return '';
}

function sdkCandidates(cfg) {
  const list = [];
  if (cfg && cfg.androidSdk) list.push(cfg.androidSdk);
  if (process.env.ANDROID_HOME) list.push(process.env.ANDROID_HOME);
  if (process.env.ANDROID_SDK_ROOT) list.push(process.env.ANDROID_SDK_ROOT);
  if (process.env.LOCALAPPDATA) list.push(path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'));
  if (process.env.USERPROFILE) list.push(path.join(process.env.USERPROFILE, 'AppData', 'Local', 'Android', 'Sdk'));
  list.push('C:\\Android\\Sdk');
  return Array.from(new Set(list.filter(Boolean)));
}

function resolveAndroid(cfg) {
  const configured = cfg && cfg.paths && cfg.paths['android-emulator'] ? String(cfg.paths['android-emulator']) : '';
  let emulatorPath = '';
  let adbPath = '';
  let sdkPath = '';
  if (configured) {
    if (existsDir(configured)) {
      sdkPath = configured;
      emulatorPath = path.join(configured, 'emulator', 'emulator.exe');
      adbPath = path.join(configured, 'platform-tools', 'adb.exe');
    } else {
      emulatorPath = configured;
      const parent = path.dirname(configured);
      sdkPath = path.basename(parent).toLowerCase() === 'emulator' ? path.dirname(parent) : parent;
      adbPath = path.join(sdkPath, 'platform-tools', 'adb.exe');
    }
  }
  for (const sdk of sdkCandidates({ androidSdk: sdkPath || (cfg && cfg.androidSdk) })) {
    if (!emulatorPath) {
      const p = path.join(sdk, 'emulator', 'emulator.exe');
      if (existsFile(p)) { emulatorPath = p; sdkPath = sdk; }
    }
    if (!adbPath) {
      const p = path.join(sdk, 'platform-tools', 'adb.exe');
      if (existsFile(p)) { adbPath = p; if (!sdkPath) sdkPath = sdk; }
    }
  }
  if (!emulatorPath) {
    const p = whereExe('emulator.exe');
    if (p) emulatorPath = p;
  }
  if (!adbPath) {
    const p = whereExe('adb.exe');
    if (p) adbPath = p;
  }
  return { sdkPath, emulatorPath, adbPath, configured: !!configured };
}

function avdmanagerPath(sdkPath) {
  if (!sdkPath) return '';
  const candidates = [
    path.join(sdkPath, 'cmdline-tools', 'latest', 'bin', 'avdmanager.bat'),
    path.join(sdkPath, 'cmdline-tools', 'bin', 'avdmanager.bat'),
    path.join(sdkPath, 'tools', 'bin', 'avdmanager.bat'),
  ];
  for (const c of candidates) if (existsFile(c)) return c;
  const base = path.join(sdkPath, 'cmdline-tools');
  if (existsDir(base)) {
    try {
      for (const ent of fs.readdirSync(base, { withFileTypes: true })) {
        if (!ent.isDirectory()) continue;
        const p = path.join(base, ent.name, 'bin', 'avdmanager.bat');
        if (existsFile(p)) return p;
      }
    } catch { /* ignore */ }
  }
  const p = whereExe('avdmanager.bat');
  return p || '';
}

function parseVersionText(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const line of lines) {
    const m = /(?:version\s*)?v?(\d+\.\d+(?:\.\d+)?(?:[-\w.]*\d)?)/i.exec(line);
    if (m) return m[1];
  }
  const first = lines.find((l) => !/usage|help|options|^\[?usage/i.test(l));
  return first ? first.slice(0, 60) : '';
}

async function readVersion(exe, versionArgs) {
  if (!existsFile(exe)) return '';
  const args = Array.isArray(versionArgs) && versionArgs.length ? versionArgs : ['--version'];
  const res = await run(exe, args, { timeoutMs: 6000 });
  const text = (res.stdout || '') + '\n' + (res.stderr || '');
  return parseVersionText(text);
}

async function detectEmulator(id, cfg) {
  const meta = EMULATORS[id];
  if (!meta) return null;
  const configured = !!(cfg && cfg.paths && cfg.paths[id]);
  const out = { id, name: meta.name, kind: meta.kind, kindLabel: meta.kindLabel, license: meta.license, homepage: meta.homepage, wingetId: meta.wingetId, description: meta.description, setupNote: meta.setupNote, installable: meta.installable !== false, platforms: meta.platforms, configured, exePath: '', detected: false, version: '', source: 'none', missingReason: '', extra: {} };
  if (id === 'android-emulator') {
    const a = resolveAndroid(cfg);
    out.exePath = a.emulatorPath;
    out.detected = !!a.emulatorPath;
    out.extra = { sdkPath: a.sdkPath, adbPath: a.adbPath, avdmanagerPath: avdmanagerPath(a.sdkPath) };
    out.source = out.detected ? (a.configured ? 'configured' : 'auto') : 'none';
    if (out.detected) out.version = await readVersion(a.emulatorPath, ['-version']);
    else out.missingReason = 'Android SDK (emulator/emulator.exe) nicht gefunden.';
    return out;
  }
  if (id === 'qemu') {
    let exe = '';
    if (configured) {
      const p = String(cfg.paths[id]);
      if (existsDir(p)) exe = path.join(p, 'qemu-system-i386.exe');
      else exe = p;
    }
    if (!existsFile(exe)) {
      exe = findExeInKnownFolders(['qemu-system-i386.exe', 'qemu-system-x86_64.exe'], ['qemu', 'QEMU']) || whereExe('qemu-system-i386.exe') || whereExe('qemu-system-x86_64.exe');
    }
    out.exePath = exe;
    if (existsFile(exe)) {
      const dir = path.dirname(exe);
      const system32 = path.join(dir, 'qemu-system-i386.exe');
      const system64 = path.join(dir, 'qemu-system-x86_64.exe');
      const img = path.join(dir, 'qemu-img.exe');
      out.detected = existsFile(system32) || existsFile(system64);
      out.extra = { dir, system32: existsFile(system32) ? system32 : '', system64: existsFile(system64) ? system64 : '', img: existsFile(img) ? img : '' };
      out.source = configured ? 'configured' : 'auto';
      out.version = await readVersion(existsFile(system32) ? system32 : system64, ['--version']);
      if (!out.extra.img) out.missingReason = 'qemu-img.exe fehlt in der QEMU-Installation.';
    } else {
      out.detected = false;
      out.missingReason = 'QEMU nicht gefunden.';
    }
    return out;
  }
  let exe = configured ? String(cfg.paths[id]) : '';
  if (exe && existsDir(exe)) {
    for (const n of meta.exeNames) if (existsFile(path.join(exe, n))) { exe = path.join(exe, n); break; }
  }
  if (!existsFile(exe)) {
    const hints = id === 'dosbox-staging' ? ['DOSBox Staging', 'DOSBoxStaging', 'DOSBox'] : id === 'dosbox-x' ? ['DOSBox-X', 'DOSBox-X Windows'] : id === '86box' ? ['86Box', '86Box Windows'] : [meta.name];
    exe = findExeInKnownFolders(meta.exeNames, hints) || meta.exeNames.map((n) => whereExe(n)).find(Boolean) || '';
  }
  out.exePath = existsFile(exe) ? exe : '';
  out.detected = !!out.exePath;
  out.source = out.detected ? (configured ? 'configured' : 'auto') : 'none';
  if (out.detected) out.version = await readVersion(out.exePath, meta.versionArgs);
  else out.missingReason = `${meta.name} nicht gefunden.`;
  return out;
}

function readIni(file) {
  const out = {};
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([^#;=\s][^=]*?)\s*=\s*(.*)\s*$/.exec(line);
      if (m) out[m[1].trim()] = m[2].trim();
    }
  } catch { /* ignore */ }
  return out;
}

async function listAvds(androidInfo) {
  const emulator = androidInfo && androidInfo.emulatorPath;
  if (!emulator || !existsFile(emulator)) return [];
  const res = await run(emulator, ['-list-avds'], { timeoutMs: 10000, env: { ...process.env, ANDROID_SDK_ROOT: androidInfo.sdkPath || '', ANDROID_HOME: androidInfo.sdkPath || '' } });
  const names = String(res.stdout || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !/^INFO|^WARNING|^ERROR|\s/i.test(s));
  const avdRoot = path.join(os.homedir(), '.android', 'avd');
  const out = [];
  for (const name of Array.from(new Set(names)).slice(0, 40)) {
    let dir = path.join(avdRoot, `${name}.avd`);
    try {
      const ini = readIni(path.join(avdRoot, `${name}.ini`));
      if (ini.path) dir = ini.path.replace(/^"|"$/g, '');
    } catch { /* ignore */ }
    const cfg = readIni(path.join(dir, 'config.ini'));
    const sysdir = cfg['image.sysdir.1'] || cfg['image.sysdir.2'] || '';
    let apiLevel = 0;
    const m = /android-(\d+)/.exec(sysdir) || /android-(\d+)/.exec(cfg.target || '');
    if (m) apiLevel = Number(m[1]);
    let abi = cfg['abi.type'] || '';
    if (!abi) {
      const a = /;([^;]+)$/.exec(sysdir);
      if (a) abi = a[1];
    }
    out.push({ name, apiLevel: apiLevel || null, abi: abi || '', variant: /google_apis_playstore/.test(sysdir) ? 'google_apis_playstore' : /google_apis/.test(sysdir) ? 'google_apis' : /default/.test(sysdir) ? 'default' : '', resolution: cfg['hw.lcd.width'] && cfg['hw.lcd.height'] ? `${cfg['hw.lcd.width']}x${cfg['hw.lcd.height']}` : '', dpi: Number(cfg['hw.lcd.density']) || null, dir });
  }
  return out;
}

function listSystemImages(sdkPath) {
  const base = sdkPath ? path.join(sdkPath, 'system-images') : '';
  const out = [];
  if (!base || !existsDir(base)) return out;
  let apis = [];
  try { apis = fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { return out; }
  for (const api of apis) {
    const apiDir = path.join(base, api.name);
    let variants = [];
    try { variants = fs.readdirSync(apiDir, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { continue; }
    for (const v of variants) {
      let abis = [];
      try { abis = fs.readdirSync(path.join(apiDir, v.name), { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { continue; }
      for (const abi of abis) {
        const imgDir = path.join(apiDir, v.name, abi.name);
        if (!existsFile(path.join(imgDir, 'system.img')) && !existsFile(path.join(imgDir, 'userdata.img')) && !existsFile(path.join(imgDir, 'ramdisk.img'))) continue;
        const am = /android-(\d+)/.exec(api.name);
        out.push({ id: `system-images;${api.name};${v.name};${abi.name}`, apiLevel: am ? Number(am[1]) : null, variant: v.name, abi: abi.name, path: imgDir });
      }
    }
  }
  return out;
}

async function createAvd({ name, imageId, sdkPath }) {
  const cleanName = String(name || '').trim();
  if (!/^[A-Za-z0-9_.-]{1,40}$/.test(cleanName)) return { ok: false, error: 'AVD-Name darf nur Buchstaben, Zahlen, Punkt, Bindestrich und Unterstrich enthalten (max. 40 Zeichen).' };
  const images = listSystemImages(sdkPath);
  if (!images.some((i) => i.id === imageId)) return { ok: false, error: 'Das gewählte Systemabbild ist nicht installiert.' };
  const tool = avdmanagerPath(sdkPath);
  if (!tool) return { ok: false, error: 'avdmanager.bat nicht gefunden (Android SDK cmdline-tools fehlen).' };
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn('cmd.exe', ['/d', '/s', '/c', `"${tool}" create avd -n "${cleanName}" -k "${imageId}" --force`], {
        cwd: sdkPath,
        env: { ...process.env, ANDROID_SDK_ROOT: sdkPath, ANDROID_HOME: sdkPath, JAVA_HOME: process.env.JAVA_HOME || '' },
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (e) {
      resolve({ ok: false, error: String((e && e.message) || e) });
      return;
    }
    let output = '';
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ ...r, output: output.slice(-3000) });
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      finish({ ok: false, error: 'Timeouterlaubnis: AVD-Erstellung dauerte zu lange.' });
    }, 120000);
    child.stdout.on('data', (d) => { output += d.toString('utf8'); });
    child.stderr.on('data', (d) => { output += d.toString('utf8'); });
    try { child.stdin.write('no\n'); child.stdin.end(); } catch { /* ignore */ }
    child.on('error', (e) => finish({ ok: false, error: String((e && e.message) || e) }));
    child.on('close', (code) => {
      if (code === 0 && output.includes('created') || (code === 0 && existsDir(path.join(os.homedir(), '.android', 'avd', `${cleanName}.avd`)))) {
        finish({ ok: true, name: cleanName });
      } else {
        finish({ ok: false, error: `avdmanager endete mit Code ${code}.`, code });
      }
    });
  });
}

async function installEmulator(id, onProgress) {
  const meta = EMULATORS[id];
  if (!meta || meta.installable === false || !meta.wingetId) return { ok: false, error: 'Für diesen Emulator ist keine automatische Installation hinterlegt.' };
  const winget = findWinget();
  if (!winget) return { ok: false, error: 'winget wurde nicht gefunden. Bitte den Emulator manuell installieren und anschließend den Pfad auswählen.' };
  const args = ['install', '--id', meta.wingetId, '--exact', '--accept-package-agreements', '--accept-source-agreements', '--disable-interactivity'];
  const res = await run(winget, args, {
    timeoutMs: 20 * 60 * 1000,
    windowsHide: true,
    onData: (chunk) => {
      if (typeof onProgress === 'function') {
        try { onProgress(chunk.slice(-1200)); } catch { /* ignore */ }
      }
    },
  });
  const output = ((res.stdout || '') + '\n' + (res.stderr || '')).slice(-6000);
  const already = /already installed|bereits installiert|No installed package found matching|Kein installiertes Paket/i.test(output);
  const ok = res.ok || (already && /bereits installiert|already installed/i.test(output));
  let error = '';
  if (!ok) {
    if (res.timeout) error = 'winget-Installation hat das Zeitlimit überschritten.';
    else error = `winget endete mit Code ${res.code}. Hinweis: Windows kann für die Installation eine Bestätigung (UAC) anzeigen; ohne Adminrechte kann winget scheitern.`;
  }
  return { ok, code: res.code, output, error, wingetId: meta.wingetId, already };
}

async function detectAll(cfg) {
  const list = [];
  for (const id of Object.keys(EMULATORS)) {
    if (EMULATORS[id].installable === false) continue;
    const info = await detectEmulator(id, cfg || {});
    if (info) list.push(info);
  }
  const androidEmu = list.find((e) => e.id === 'android-emulator');
  const android = androidEmu ? androidEmu.extra : { sdkPath: '', adbPath: '', avdmanagerPath: '' };
  const avds = androidEmu && androidEmu.detected ? await listAvds({ emulatorPath: androidEmu.exePath, sdkPath: android.sdkPath }) : [];
  const systemImages = listSystemImages(android.sdkPath);
  const qemu = list.find((e) => e.id === 'qemu');
  return {
    detectedAt: Date.now(),
    emulators: list,
    android: { sdkPath: android.sdkPath || '', emulatorPath: androidEmu?.exePath || '', adbPath: android.adbPath || '', avdmanagerPath: android.avdmanagerPath || '', avds, systemImages },
    qemuTools: qemu && qemu.detected ? qemu.extra : {},
    winget: { available: !!findWinget(), path: findWinget() ? 'winget' : '' },
    tools: buildToolsMap(list),
  };
}

function buildToolsMap(list) {
  const map = {};
  for (const e of list) {
    if (e.id === 'qemu') map.qemu = { system32: e.extra?.system32 || '', system64: e.extra?.system64 || '', img: e.extra?.img || '', dir: e.extra?.dir || '' };
    else if (e.id === 'android-emulator') map.android = { emulator: e.exePath || '', adb: e.extra?.adbPath || '', avdmanager: e.extra?.avdmanagerPath || '', sdkPath: e.extra?.sdkPath || '' };
    else map[e.id] = e.exePath || '';
  }
  return map;
}

module.exports = {
  run,
  detectEmulator,
  detectAll,
  listAvds,
  listSystemImages,
  createAvd,
  installEmulator,
  findWinget,
  avdmanagerPath,
  resolveAndroid,
  parseVersionText,
  buildToolsMap,
  existsFile,
  existsDir,
};
