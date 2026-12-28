'use strict';
/**
 * Gemeinsamer Nero-Gaming-Core für Electron-Hauptprozesse.
 * Wird von allen Gaming-Programmen über config.setup(ctx) registriert.
 *
 * Kanäle (Präfix nero:gaming:):
 *   info, system-info, devices, processes, app-exe, launch-exe,
 *   pick-file, pick-folder, open-folder, state-set, state-get, states,
 *   diagnostics
 *
 * Sicherheit: keine beliebigen PowerShell-Befehle aus dem Renderer,
 * keine Admin-Rechte, keine Hintergrunddienste, nur lesende Abfragen und
 * explizit angeforderte lokale Aktionen.
 */
const os = require('os');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { spawn } = require('child_process');

const isWin = process.platform === 'win32';
const PS_PREFIX =
  "$ProgressPreference='SilentlyContinue'; $ErrorActionPreference='SilentlyContinue'; " +
  '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $OutputEncoding=[System.Text.Encoding]::UTF8; ';

function runCommand(cmd, args, opts = {}) {
  const timeoutMs = opts.timeoutMs || 15000;
  return new Promise((resolve) => {
    let child;
    let done = false;
    try {
      child = spawn(cmd, args, { cwd: opts.cwd, windowsHide: true, shell: false });
    } catch (e) {
      resolve({ ok: false, code: -1, stdout: '', stderr: String((e && e.message) || e) });
      return;
    }
    let stdout = '';
    let stderr = '';
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
      finish({ ok: false, code: -2, stdout, stderr, error: 'timeout' });
    }, timeoutMs);
    child.stdout.on('data', (d) => {
      stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString('utf8');
    });
    child.on('error', (e) => finish({ ok: false, code: -1, stdout, stderr: String((e && e.message) || e) }));
    child.on('close', (code) => finish({ ok: code === 0, code, stdout, stderr }));
  });
}

function runPowerShell(script, opts = {}) {
  if (!isWin) return Promise.resolve({ ok: false, code: -1, stdout: '', stderr: 'PowerShell nur unter Windows verfügbar.' });
  const encoded = Buffer.from(PS_PREFIX + String(script || ''), 'utf16le').toString('base64');
  return runCommand(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { timeoutMs: opts.timeoutMs || 15000, cwd: opts.cwd },
  );
}

function parseJsonLoose(text) {
  const raw = String(text || '').replace(/^\uFEFF/, '').trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    /* mehrzeilige oder mit Warnungen vermischte Ausgabe */
  }
  for (let i = raw.length - 1; i >= 0; i--) {
    const ch = raw[i];
    if (ch === '}' || ch === ']') {
      const open = ch === '}' ? '{' : '[';
      const start = raw.lastIndexOf(open, i);
      if (start < 0) continue;
      try {
        return JSON.parse(raw.slice(start, i + 1));
      } catch {
        /* weiter suchen */
      }
    }
  }
  return null;
}

async function runPowerShellJson(script, opts = {}) {
  const res = await runPowerShell(script, opts);
  const value = parseJsonLoose(res.stdout);
  return { ok: res.ok && value !== null, value, raw: res.stdout, error: res.stderr || res.error || (value === null ? 'Keine JSON-Ausgabe' : '') };
}

let cache = new Map();
function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return Promise.resolve(hit.value);
  return Promise.resolve(fn()).then((value) => {
    cache.set(key, { at: Date.now(), value });
    return value;
  });
}

async function getSystemInfo() {
  return cached('system-info', 8000, async () => {
    const base = {
      ok: true,
      source: 'powershell-cim',
      hostname: os.hostname(),
      os: os.release(),
      arch: os.arch(),
      cpuCount: os.cpus().length,
      cpuName: (os.cpus()[0] && os.cpus()[0].model) || '',
      totalRam: os.totalmem(),
      freeRam: os.freemem(),
      gpuName: null,
      gpuDriver: null,
      gpuVram: null,
      osCaption: null,
      osBuild: null,
      manufacturer: null,
      model: null,
      drives: [],
    };
    if (!isWin) return base;
    const script = `
$os = Get-CimInstance Win32_OperatingSystem | Select-Object -First 1
$cs = Get-CimInstance Win32_ComputerSystem | Select-Object -First 1
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$gpu = Get-CimInstance Win32_VideoController | Select-Object -First 1
$disks = @(Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3" | ForEach-Object {
  @{ id = [string]$_.DeviceID; label = [string]$_.VolumeName; total = [int64]$_.Size; free = [int64]$_.FreeSpace }
})
[pscustomobject]@{
  osCaption = [string]$os.Caption; osVersion = [string]$os.Version; osBuild = [string]$os.BuildNumber
  manufacturer = [string]$cs.Manufacturer; model = [string]$cs.Model
  cpuName = [string]$cpu.Name; cpuCores = [int]$cpu.NumberOfCores; cpuLogical = [int]$cpu.NumberOfLogicalProcessors; cpuMaxClockMHz = [int]$cpu.MaxClockSpeed
  totalRam = [int64]$os.TotalVisibleMemorySize * 1024; freeRam = [int64]$os.FreePhysicalMemory * 1024
  gpuName = [string]$gpu.Name; gpuDriver = [string]$gpu.DriverVersion; gpuVram = [int64]$gpu.AdapterRAM
  drives = $disks
} | ConvertTo-Json -Depth 5 -Compress`;
    const res = await runPowerShellJson(script, { timeoutMs: 12000 });
    if (!res.ok || !res.value || typeof res.value !== 'object') return base;
    const v = res.value;
    return {
      ...base,
      osCaption: v.osCaption || null,
      osBuild: v.osBuild ? String(v.osBuild) : null,
      manufacturer: v.manufacturer || null,
      model: v.model || null,
      cpuName: v.cpuName || base.cpuName,
      cpuCores: Number.isFinite(Number(v.cpuCores)) ? Number(v.cpuCores) : null,
      cpuLogical: Number.isFinite(Number(v.cpuLogical)) ? Number(v.cpuLogical) : base.cpuCount,
      cpuMaxClockMHz: Number.isFinite(Number(v.cpuMaxClockMHz)) ? Number(v.cpuMaxClockMHz) : null,
      totalRam: Number(v.totalRam) || base.totalRam,
      freeRam: Number(v.freeRam) || base.freeRam,
      gpuName: v.gpuName || null,
      gpuDriver: v.gpuDriver || null,
      gpuVram: Number.isFinite(Number(v.gpuVram)) && Number(v.gpuVram) > 0 ? Number(v.gpuVram) : null,
      drives: Array.isArray(v.drives) ? v.drives : v.drives ? [v.drives] : [],
    };
  });
}

const DEVICE_CLASSES = new Set([
  'HIDClass',
  'USB',
  'Bluetooth',
  'Mouse',
  'Keyboard',
  'XnaComposite',
  'XboxComposite',
  'AudioEndpoint',
  'Camera',
  'Display',
]);

async function listDevices(classes) {
  const wanted = Array.isArray(classes) && classes.length ? classes.filter((c) => DEVICE_CLASSES.has(c)) : Array.from(DEVICE_CLASSES);
  if (!isWin) return [];
  const list = wanted.map((c) => `'${c}'`).join(',');
  return cached(`devices:${wanted.join(',')}`, 3500, async () => {
    const script = `
$cls = @(${list})
$items = @(Get-CimInstance Win32_PnPEntity | Where-Object { $_.Status -eq 'OK' -and ($cls -contains [string]$_.PNPClass) } | ForEach-Object {
  @{ name = [string]$_.Name; manufacturer = [string]$_.Manufacturer; pnpClass = [string]$_.PNPClass; status = [string]$_.Status; instanceId = [string]$_.DeviceID; service = [string]$_.Service }
})
$items | ConvertTo-Json -Depth 3 -Compress`;
    const res = await runPowerShellJson(script, { timeoutMs: 12000 });
    if (!res.ok || res.value === null) return [];
    const arr = Array.isArray(res.value) ? res.value : [res.value];
    return arr.filter((d) => d && d.name);
  });
}

function parseTasklistCsv(stdout) {
  const out = [];
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    const cols = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < t.length; i++) {
      const ch = t[i];
      if (ch === '"') {
        inQ = !inQ;
      } else if (ch === ',' && !inQ) {
        cols.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    cols.push(cur);
    if (cols.length < 2) continue;
    const name = cols[0].replace(/\.exe$/i, '').trim();
    const pid = Number(cols[1]);
    if (name && Number.isFinite(pid)) out.push({ name, pid });
  }
  return out;
}

async function listProcesses() {
  if (isWin) {
    const res = await runCommand('tasklist.exe', ['/FO', 'CSV', '/NH'], { timeoutMs: 8000 });
    if (res.ok) return parseTasklistCsv(res.stdout);
  }
  return [];
}

async function findAppExe(productName, appId) {
  const safeName = String(productName || '').replace(/[^A-Za-z0-9_-]/g, '');
  if (!safeName) return null;
  const candidates = [];
  if (isWin) {
    const local = process.env.LOCALAPPDATA;
    if (local) candidates.push(path.join(local, 'Programs', safeName, `${safeName}.exe`));
    const appData = process.env.APPDATA;
    if (appData) {
      try {
        const cfgFile = path.join(appData, 'NeroEcosystem', 'launcher.json');
        const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
        const maps = [cfg.paths, cfg.appPaths, cfg.customPaths, cfg.customExe];
        for (const map of maps) {
          if (map && typeof map === 'object' && typeof map[appId] === 'string') candidates.push(map[appId]);
        }
      } catch {
        /* keine launcher.json */
      }
    }
  }
  for (const c of candidates) {
    try {
      if (c && fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    } catch {
      /* ignore */
    }
  }
  return null;
}

function registerGamingCore(ctx, meta = {}) {
  const { ipcMain, app, dialog, shell, dataDir, docsDir } = ctx;
  const appId = String(meta.appId || 'nerogaming');
  const productName = String(meta.productName || appId);
  const gamingRoot = path.join(dataDir(), 'gaming');
  const stateDir = path.join(gamingRoot, 'state');
  const appDataDir = path.join(gamingRoot, appId);
  for (const dir of [gamingRoot, stateDir, appDataDir]) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      /* ignore */
    }
  }
  const safeStateFile = (id) => path.join(stateDir, `${String(id).replace(/[^a-z0-9_-]/gi, '_')}.json`);
  const mainWindow = () => (typeof ctx.mainWindowRef === 'function' ? ctx.mainWindowRef() : undefined);

  ipcMain.handle('nero:gaming:info', () => ({
    appId,
    productName,
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    os: os.release(),
    hostname: os.hostname(),
    appDataDir,
    docsDir: docsDir(),
    gamingRoot,
  }));

  ipcMain.handle('nero:gaming:system-info', () => getSystemInfo());
  ipcMain.handle('nero:gaming:devices', (_ev, payload) => listDevices(payload && payload.classes));
  ipcMain.handle('nero:gaming:processes', () => listProcesses());

  ipcMain.handle('nero:gaming:app-exe', async (_ev, payload) => {
    const p = payload || {};
    const exe = await findAppExe(p.productName || productName, p.appId || appId);
    return { exePath: exe };
  });

  ipcMain.handle('nero:gaming:launch-exe', async (_ev, payload) => {
    try {
      const exePath = String((payload && payload.exePath) || '');
      const args = Array.isArray(payload && payload.args) ? payload.args.map(String).slice(0, 30) : [];
      if (!exePath || !fs.existsSync(exePath) || !/\.(exe|bat|cmd|lnk)$/i.test(exePath)) {
        return { ok: false, error: 'Datei nicht gefunden oder nicht startbar.' };
      }
      if (isWin && /\.lnk$/i.test(exePath)) {
        await shell.openPath(exePath);
        return { ok: true };
      }
      const child = spawn(exePath, args, { detached: true, stdio: 'ignore', windowsHide: false });
      child.unref();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('nero:gaming:pick-file', async (_ev, payload) => {
    const exts = Array.isArray(payload && payload.extensions)
      ? payload.extensions.map((e) => String(e).replace(/[^a-z0-9]/gi, '')).filter(Boolean).slice(0, 12)
      : [];
    const filters = [];
    if (exts.length) filters.push({ name: 'Dateien', extensions: exts });
    filters.push({ name: 'Alle Dateien', extensions: ['*'] });
    const res = await dialog.showOpenDialog(mainWindow(), {
      title: String((payload && payload.title) || 'Datei auswählen'),
      properties: ['openFile'],
      filters,
    });
    if (res.canceled || !res.filePaths.length) return null;
    const p = res.filePaths[0];
    return { path: p, name: path.basename(p) };
  });

  ipcMain.handle('nero:gaming:pick-folder', async (_ev, payload) => {
    const res = await dialog.showOpenDialog(mainWindow(), {
      title: String((payload && payload.title) || 'Ordner auswählen'),
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths.length) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('nero:gaming:open-folder', async (_ev, payload) => {
    const dir = String((payload && payload.path) || '');
    if (!dir) return { ok: false, error: 'Kein Pfad.' };
    try {
      if (!fs.existsSync(dir)) return { ok: false, error: 'Pfad existiert nicht.' };
      const err = await shell.openPath(dir);
      return err ? { ok: false, error: err } : { ok: true };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('nero:gaming:state-set', async (_ev, payload) => {
    try {
      const state = payload && payload.state && typeof payload.state === 'object' ? payload.state : {};
      const doc = { appId, updatedAt: Date.now(), ...state };
      const text = JSON.stringify(doc);
      if (text.length > 128 * 1024) return false;
      const file = safeStateFile(appId);
      const tmp = `${file}.tmp`;
      await fsp.writeFile(tmp, text, 'utf8');
      await fsp.rename(tmp, file);
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('nero:gaming:state-get', async (_ev, payload) => {
    try {
      const id = String((payload && payload.appId) || appId);
      const raw = await fsp.readFile(safeStateFile(id), 'utf8');
      return JSON.parse(raw);
    } catch {
      return null;
    }
  });

  ipcMain.handle('nero:gaming:states', async () => {
    const states = {};
    try {
      for (const name of await fsp.readdir(stateDir)) {
        if (!name.endsWith('.json')) continue;
        try {
          const parsed = JSON.parse(await fsp.readFile(path.join(stateDir, name), 'utf8'));
          if (parsed && parsed.appId) states[parsed.appId] = parsed;
        } catch {
          /* beschädigte Statusdatei überspringen */
        }
      }
    } catch {
      /* noch keine Statusdateien */
    }
    return { states };
  });

  ipcMain.handle('nero:gaming:diagnostics', async () => ({
    appId,
    productName,
    version: app.getVersion(),
    generatedAt: new Date().toISOString(),
    info: await new Promise((resolve) => resolve({
      platform: process.platform,
      arch: process.arch,
      os: os.release(),
      hostname: os.hostname(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      appDataDir,
      docsDir: docsDir(),
    })),
    system: await getSystemInfo(),
  }));
}

module.exports = {
  registerGamingCore,
  runCommand,
  runPowerShell,
  runPowerShellJson,
  getSystemInfo,
  listDevices,
  listProcesses,
  findAppExe,
  parseTasklistCsv,
};
