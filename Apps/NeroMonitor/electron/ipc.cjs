'use strict';
/* NeroMonitor – Hauptprozess-IPC
 * Echte Hardware-Messwerte über Windows-CIM (locale-unabhängige Klassen) und nvidia-smi.
 * Keine erfundenen Werte: fehlt ein Sensor, bleibt das Feld null.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const core = require('./gaming-core.cjs');

const isWin = process.platform === 'win32';
const PS_PREFIX =
  "$ProgressPreference='SilentlyContinue'; $ErrorActionPreference='SilentlyContinue'; " +
  '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $OutputEncoding=[System.Text.Encoding]::UTF8; ';

const DEFAULT_OVERLAY = {
  enabled: false,
  position: 'top-left',
  x: 24,
  y: 24,
  width: 350,
  height: 250,
  opacity: 0.92,
  mode: 'compact',
  metrics: { fps: true, frametime: true, cpu: true, gpu: true, ram: true, temp: true },
  modules: { clock: true, notes: true, companion: true },
  notesText: '',
  hotkeyToggle: 'CommandOrControl+Alt+O',
  hotkeyRecord: 'CommandOrControl+Alt+R',
};
const POSITIONS = ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'center', 'free'];
const DEFAULT_THRESHOLDS = { cpuTempC: 85, gpuTempC: 85, cpuLoad: 95, ramPct: 92, frametimeMs: 25 };

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function normalizeOverlay(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const srcMetrics = r.metrics && typeof r.metrics === 'object' ? r.metrics : {};
  const metrics = {};
  for (const key of Object.keys(DEFAULT_OVERLAY.metrics)) metrics[key] = srcMetrics[key] !== undefined ? !!srcMetrics[key] : DEFAULT_OVERLAY.metrics[key];
  const srcModules = r.modules && typeof r.modules === 'object' ? r.modules : {};
  const modules = {};
  for (const key of Object.keys(DEFAULT_OVERLAY.modules)) modules[key] = srcModules[key] !== undefined ? !!srcModules[key] : DEFAULT_OVERLAY.modules[key];
  const pos = POSITIONS.includes(r.position) ? r.position : DEFAULT_OVERLAY.position;
  return {
    enabled: !!r.enabled,
    position: pos,
    x: clampNum(r.x, -4000, 12000, DEFAULT_OVERLAY.x),
    y: clampNum(r.y, -4000, 12000, DEFAULT_OVERLAY.y),
    width: Math.round(clampNum(r.width, 220, 800, DEFAULT_OVERLAY.width)),
    height: Math.round(clampNum(r.height, 90, 700, DEFAULT_OVERLAY.height)),
    opacity: clampNum(r.opacity, 0.25, 1, DEFAULT_OVERLAY.opacity),
    mode: r.mode === 'extended' || r.mode === 'combined' ? r.mode : 'compact',
    metrics,
    modules,
    notesText: typeof r.notesText === 'string' ? r.notesText.slice(0, 500) : '',
    hotkeyToggle: typeof r.hotkeyToggle === 'string' ? r.hotkeyToggle.slice(0, 80) : DEFAULT_OVERLAY.hotkeyToggle,
    hotkeyRecord: typeof r.hotkeyRecord === 'string' ? r.hotkeyRecord.slice(0, 80) : DEFAULT_OVERLAY.hotkeyRecord,
  };
}

function normalizeThresholds(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    cpuTempC: clampNum(r.cpuTempC, 40, 115, DEFAULT_THRESHOLDS.cpuTempC),
    gpuTempC: clampNum(r.gpuTempC, 40, 115, DEFAULT_THRESHOLDS.gpuTempC),
    cpuLoad: clampNum(r.cpuLoad, 30, 100, DEFAULT_THRESHOLDS.cpuLoad),
    ramPct: clampNum(r.ramPct, 30, 100, DEFAULT_THRESHOLDS.ramPct),
    frametimeMs: clampNum(r.frametimeMs, 4, 200, DEFAULT_THRESHOLDS.frametimeMs),
  };
}

exports.register = function register(ctx, meta) {
  const { ipcMain, app, BrowserWindow, dataDir } = ctx;
  const appId = (meta && meta.appId) || 'neromonitor';
  const smokeMode = !!process.env.NERO_SMOKE_OUT;
  const appDir = path.join(dataDir(), 'gaming', appId);
  const overlayFile = path.join(appDir, 'overlay.json');
  const thresholdsFile = path.join(appDir, 'thresholds.json');

  function ensureDir() {
    try {
      fs.mkdirSync(appDir, { recursive: true });
    } catch {
      /* ignore */
    }
  }
  function readJson(file, fallback) {
    try {
      const raw = fs.readFileSync(file, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : fallback;
    } catch {
      return fallback;
    }
  }
  function writeJson(file, value) {
    try {
      ensureDir();
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
      fs.renameSync(tmp, file);
    } catch {
      /* ignore */
    }
  }

  /* ------------------------- Hardware-Sampler ------------------------- */

  let sampler = null;
  let samplerBuf = '';
  let samplerStartedAt = 0;
  let latest = null;
  let lastError = null;
  let sampleCount = 0;

  const SAMPLE_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$nvidia = Get-Command nvidia-smi.exe -ErrorAction SilentlyContinue
while ($true) {
  $ts = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  $os = Get-CimInstance Win32_OperatingSystem | Select-Object -First 1
  $cpu = Get-CimInstance Win32_PerfFormattedData_PerfOS_Processor -Filter "Name='_Total'" | Select-Object -First 1
  $disk = Get-CimInstance Win32_PerfFormattedData_PerfDisk_PhysicalDisk -Filter "Name='_Total'" | Select-Object -First 1
  $net = @(Get-CimInstance Win32_PerfFormattedData_Tcpip_NetworkInterface)
  $total = 0.0; $free = 0.0
  if ($os) { $total = [double]$os.TotalVisibleMemorySize * 1024.0; $free = [double]$os.FreePhysicalMemory * 1024.0 }
  $rx = 0.0; $tx = 0.0
  foreach ($n in $net) { $rx += [double]$n.BytesReceivedPersec; $tx += [double]$n.BytesSentPersec }
  $cpuClock = $null
  try { $ci = Get-CimInstance Win32_Processor | Select-Object -First 1; if ($ci -and $ci.CurrentClockSpeed -gt 0) { $cpuClock = [double]$ci.CurrentClockSpeed } } catch {}
  $cpuTemp = $null
  try {
    $tz = @(Get-CimInstance -Namespace 'root/wmi' -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop)
    if ($tz.Count -gt 0) {
      $k = ([double]$tz[0].CurrentTemperature) / 10.0
      $c = $k - 273.15
      if ($c -gt 5 -and $c -lt 130) { $cpuTemp = [math]::Round($c, 1) }
    }
  } catch {}
  $gpuName = $null
  try { $g = Get-CimInstance Win32_VideoController | Where-Object { $_.Name -notmatch 'Microsoft Basic' } | Select-Object -First 1; if ($g) { $gpuName = [string]$g.Name } } catch {}
  $gpuUtil = $null; $gpuTemp = $null; $gpuClock = $null; $gpuFan = $null; $gpuPower = $null; $vramUsed = $null; $vramTotal = $null
  if ($nvidia) {
    try {
      $line = & $nvidia.Source --query-gpu=utilization.gpu,temperature.gpu,clocks.gr,fan.speed,power.draw,memory.used,memory.total --format=csv,noheader,nounits 2>$null | Select-Object -First 1
      if ($line) {
        $p = $line -split ',\\s*'
        if ($p.Count -ge 7) {
          if ($p[0] -match '^[0-9.]+$') { $gpuUtil = [double]$p[0] }
          if ($p[1] -match '^[0-9.]+$') { $gpuTemp = [double]$p[1] }
          if ($p[2] -match '^[0-9.]+$') { $gpuClock = [double]$p[2] }
          if ($p[3] -match '^[0-9.]+$') { $gpuFan = [double]$p[3] }
          if ($p[4] -match '^[0-9.]+$') { $gpuPower = [double]$p[4] }
          if ($p[5] -match '^[0-9.]+$') { $vramUsed = [double]$p[5] * 1048576.0 }
          if ($p[6] -match '^[0-9.]+$') { $vramTotal = [double]$p[6] * 1048576.0 }
        }
      }
    } catch {}
  }
  $cpuLoad = $null
  if ($cpu) { $cpuLoad = [double]$cpu.PercentProcessorTime }
  $diskActive = $null; $diskRead = $null; $diskWrite = $null
  if ($disk) { $diskActive = [double]$disk.PercentDiskTime; $diskRead = [double]$disk.DiskReadBytesPersec; $diskWrite = [double]$disk.DiskWriteBytesPersec }
  $obj = [pscustomobject]@{
    ts = $ts
    cpuLoad = $cpuLoad
    cpuClockMHz = $cpuClock
    cpuTempC = $cpuTemp
    ramTotal = $total
    ramUsed = $total - $free
    gpuName = $gpuName
    gpuUtil = $gpuUtil
    gpuTempC = $gpuTemp
    gpuClockMHz = $gpuClock
    gpuFanPct = $gpuFan
    gpuPowerW = $gpuPower
    gpuVramUsed = $vramUsed
    gpuVramTotal = $vramTotal
    diskActivePct = $diskActive
    diskReadBps = $diskRead
    diskWriteBps = $diskWrite
    netRxBps = $rx
    netTxBps = $tx
    nvidiaSmi = [bool]$nvidia
  }
  [Console]::Out.WriteLine('NERO_MON:' + ($obj | ConvertTo-Json -Compress -Depth 3))
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 1000
}`;

  function handleSamplerLine(line) {
    const idx = line.indexOf('NERO_MON:');
    if (idx < 0) return;
    try {
      const parsed = JSON.parse(line.slice(idx + 'NERO_MON:'.length));
      if (!parsed || typeof parsed !== 'object') return;
      parsed.source = parsed.nvidiaSmi ? 'cim+nvidia-smi' : 'cim';
      parsed.receivedAt = Date.now();
      parsed.seq = ++sampleCount;
      if (parsed.cpuLoad === undefined) parsed.cpuLoad = null;
      if (parsed.ramTotal > 0) parsed.ramPct = (parsed.ramUsed / parsed.ramTotal) * 100;
      else parsed.ramPct = null;
      latest = parsed;
      lastError = null;
    } catch (e) {
      lastError = `Ungültige Sampler-Ausgabe: ${String((e && e.message) || e)}`;
    }
  }

  function startSampler() {
    if (!isWin) {
      lastError = 'Hardware-Sampler ist nur unter Windows verfügbar.';
      return false;
    }
    if (sampler && !sampler.killed && sampler.exitCode === null) return true;
    try {
      const encoded = Buffer.from(PS_PREFIX + SAMPLE_SCRIPT, 'utf16le').toString('base64');
      sampler = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
      );
      samplerStartedAt = Date.now();
      samplerBuf = '';
      sampler.stdout.on('data', (d) => {
        samplerBuf += d.toString('utf8');
        let nl;
        while ((nl = samplerBuf.indexOf('\n')) >= 0) {
          const line = samplerBuf.slice(0, nl).trim();
          samplerBuf = samplerBuf.slice(nl + 1);
          if (line) handleSamplerLine(line);
        }
        if (samplerBuf.length > 200000) samplerBuf = '';
      });
      sampler.stderr.on('data', (d) => {
        const text = d.toString('utf8').trim();
        if (text) lastError = text.slice(0, 400);
      });
      sampler.on('error', (e) => {
        lastError = `Sampler konnte nicht gestartet werden: ${String((e && e.message) || e)}`;
        sampler = null;
      });
      sampler.on('exit', (code) => {
        if (code && code !== 0) lastError = `Sampler beendet (Exit ${code}).`;
        sampler = null;
      });
      lastError = null;
      return true;
    } catch (e) {
      lastError = `Sampler konnte nicht gestartet werden: ${String((e && e.message) || e)}`;
      sampler = null;
      return false;
    }
  }

  function stopSampler() {
    if (sampler && sampler.exitCode === null) {
      try {
        sampler.kill();
      } catch {
        /* ignore */
      }
    }
    sampler = null;
  }

  function samplerState() {
    return {
      ok: sampler !== null,
      running: sampler !== null && sampler.exitCode === null,
      platform: process.platform,
      startedAt: samplerStartedAt || null,
      lastError,
      latest,
    };
  }

  /* ------------------------- Prozessübersicht ------------------------- */

  let procCache = { at: 0, value: [], error: null };
  async function sampleProcesses() {
    if (Date.now() - procCache.at < 1800) return procCache;
    if (!isWin) {
      procCache = { at: Date.now(), value: [], error: 'Nur Windows' };
      return procCache;
    }
    const script = `
$items = @(Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.Name -ne '_Total' -and $_.Name -ne 'Idle' } | Sort-Object PercentProcessorTime -Descending | Select-Object -First 10 | ForEach-Object {
  @{ name = [string]$_.Name; pid = [int]$_.IDProcess; cpuPct = [double]$_.PercentProcessorTime; memMB = [math]::Round(([double]$_.WorkingSetPrivate / 1048576.0), 1) }
})
$items | ConvertTo-Json -Depth 3 -Compress`;
    const res = await core.runPowerShellJson(script, { timeoutMs: 9000 });
    if (!res.ok || res.value === null) {
      procCache = { at: Date.now(), value: [], error: res.error || 'Prozessabfrage fehlgeschlagen' };
      return procCache;
    }
    const arr = Array.isArray(res.value) ? res.value : [res.value];
    procCache = {
      at: Date.now(),
      value: arr
        .filter((p) => p && p.name)
        .map((p) => ({
          name: String(p.name),
          pid: Number(p.pid) || 0,
          cpuPct: Number.isFinite(Number(p.cpuPct)) ? Number(p.cpuPct) : 0,
          memMB: Number.isFinite(Number(p.memMB)) ? Number(p.memMB) : 0,
        })),
      error: null,
    };
    return procCache;
  }

  /* ------------------------- Overlay und Hotkeys ------------------------- */

  let overlayWin = null;
  let overlayConfig = normalizeOverlay(readJson(overlayFile, DEFAULT_OVERLAY));
  let thresholds = normalizeThresholds(readJson(thresholdsFile, DEFAULT_THRESHOLDS));
  let registeredAccels = [];
  let hotkeys = { toggleOverlay: false, toggleRecord: false, skipped: false };
  let applyingBounds = false;

  function workArea() {
    try {
      const { screen } = require('electron');
      return screen.getPrimaryDisplay().workArea || { x: 0, y: 0, width: 1920, height: 1080 };
    } catch {
      return { x: 0, y: 0, width: 1920, height: 1080 };
    }
  }

  function coordsForPosition(cfg) {
    const wa = workArea();
    const m = 20;
    const maxX = wa.x + wa.width - cfg.width - m;
    const maxY = wa.y + wa.height - cfg.height - m;
    let x = clampNum(cfg.x, wa.x, Math.max(wa.x, maxX), wa.x + m);
    let y = clampNum(cfg.y, wa.y, Math.max(wa.y, maxY), wa.y + m);
    if (cfg.position === 'top-left') {
      x = wa.x + m;
      y = wa.y + m;
    } else if (cfg.position === 'top-right') {
      x = Math.max(wa.x, maxX);
      y = wa.y + m;
    } else if (cfg.position === 'bottom-left') {
      x = wa.x + m;
      y = Math.max(wa.y, maxY);
    } else if (cfg.position === 'bottom-right') {
      x = Math.max(wa.x, maxX);
      y = Math.max(wa.y, maxY);
    } else if (cfg.position === 'center') {
      x = wa.x + Math.round((wa.width - cfg.width) / 2);
      y = wa.y + Math.round((wa.height - cfg.height) / 2);
    }
    return { x: Math.round(x), y: Math.round(y) };
  }

  function broadcastOverlayState() {
    const mw = ctx.mainWindowRef();
    if (mw && !mw.isDestroyed()) {
      try {
        mw.webContents.send('nero:gaming:monitor-overlay-state', { config: overlayConfig, hotkeys });
      } catch {
        /* ignore */
      }
    }
  }

  function createOverlayWindow() {
    if (overlayWin && !overlayWin.isDestroyed()) return overlayWin;
    const coords = coordsForPosition(overlayConfig);
    overlayWin = new BrowserWindow({
      x: coords.x,
      y: coords.y,
      width: overlayConfig.width,
      height: overlayConfig.height,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      show: false,
      hasShadow: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });
    overlayWin.setAlwaysOnTop(true, 'floating');
    try {
      overlayWin.setOpacity(overlayConfig.opacity);
    } catch {
      /* ignore */
    }
    overlayWin.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { query: { overlay: '1' } });
    overlayWin.once('ready-to-show', () => {
      if (overlayConfig.enabled && !smokeMode && overlayWin && !overlayWin.isDestroyed()) overlayWin.showInactive();
    });
    const persistBounds = () => {
      if (applyingBounds || !overlayWin || overlayWin.isDestroyed()) return;
      try {
        const b = overlayWin.getBounds();
        overlayConfig = normalizeOverlay({ ...overlayConfig, x: b.x, y: b.y, width: b.width, height: b.height, position: 'free' });
        writeJson(overlayFile, overlayConfig);
        broadcastOverlayState();
      } catch {
        /* ignore */
      }
    };
    overlayWin.on('moved', persistBounds);
    overlayWin.on('resized', persistBounds);
    overlayWin.on('closed', () => {
      overlayWin = null;
    });
    return overlayWin;
  }

  function applyOverlayConfig() {
    if (overlayConfig.enabled) {
      const win = createOverlayWindow();
      const coords = coordsForPosition(overlayConfig);
      applyingBounds = true;
      try {
        win.setBounds({ x: coords.x, y: coords.y, width: overlayConfig.width, height: overlayConfig.height });
        win.setOpacity(overlayConfig.opacity);
      } catch {
        /* ignore */
      }
      applyingBounds = false;
      if (!smokeMode && win && !win.isDestroyed()) win.showInactive();
    } else if (overlayWin && !overlayWin.isDestroyed()) {
      overlayWin.hide();
    }
  }

  function unregisterHotkeys() {
    try {
      const { globalShortcut } = require('electron');
      for (const acc of registeredAccels) {
        try {
          globalShortcut.unregister(acc);
        } catch {
          /* ignore */
        }
      }
    } catch {
      /* ignore */
    }
    registeredAccels = [];
  }

  function registerHotkeys() {
    unregisterHotkeys();
    hotkeys = { toggleOverlay: false, toggleRecord: false, skipped: false };
    if (smokeMode || !isWin) {
      hotkeys.skipped = true;
      return hotkeys;
    }
    let globalShortcut;
    try {
      globalShortcut = require('electron').globalShortcut;
    } catch {
      hotkeys.skipped = true;
      return hotkeys;
    }
    const entries = [
      ['toggleOverlay', overlayConfig.hotkeyToggle],
      ['toggleRecord', overlayConfig.hotkeyRecord],
    ];
    for (const [action, accel] of entries) {
      if (!accel || typeof accel !== 'string') continue;
      let ok = false;
      try {
        ok = globalShortcut.register(accel, () => {
          const mw = ctx.mainWindowRef();
          if (mw && !mw.isDestroyed()) mw.webContents.send('nero:gaming:monitor-hotkey', { action });
        });
      } catch {
        ok = false;
      }
      hotkeys[action] = !!ok;
      if (ok) registeredAccels.push(accel);
    }
    return hotkeys;
  }

  /* ------------------------- Lebenszyklus ------------------------- */

  let mainHooked = false;
  app.on('browser-window-created', (_event, win) => {
    if (mainHooked) return;
    mainHooked = true;
    win.on('closed', () => {
      stopSampler();
      unregisterHotkeys();
      if (overlayWin && !overlayWin.isDestroyed()) {
        try {
          overlayWin.destroy();
        } catch {
          /* ignore */
        }
      }
    });
  });
  app.on('will-quit', () => {
    stopSampler();
    unregisterHotkeys();
  });

  /* ------------------------- IPC ------------------------- */

  ipcMain.handle('nero:gaming:monitor-start', () => {
    const started = startSampler();
    return { ...samplerState(), ok: started };
  });

  ipcMain.handle('nero:gaming:monitor-stop', () => {
    stopSampler();
    return samplerState();
  });

  ipcMain.handle('nero:gaming:monitor-latest', () => samplerState());

  ipcMain.handle('nero:gaming:monitor-processes', async () => {
    const res = await sampleProcesses();
    return { ok: !res.error, processes: res.value, error: res.error, sampledAt: res.at };
  });

  ipcMain.handle('nero:gaming:monitor-hardware', async () => {
    try {
      const info = await core.getSystemInfo();
      return info;
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('nero:gaming:monitor-thresholds-get', () => ({ ok: true, thresholds }));
  ipcMain.handle('nero:gaming:monitor-thresholds-set', (_ev, payload) => {
    thresholds = normalizeThresholds(payload && payload.thresholds ? payload.thresholds : payload);
    writeJson(thresholdsFile, thresholds);
    return { ok: true, thresholds };
  });

  let companionCache = { at: 0, value: { steam: false, discord: false, xbox: false } };
  async function sampleCompanions() {
    if (Date.now() - companionCache.at < 4000) return companionCache.value;
    if (!isWin) {
      companionCache = { at: Date.now(), value: { steam: false, discord: false, xbox: false } };
      return companionCache.value;
    }
    const script = `
$out = @{}
foreach ($n in @('Discord','steam','GameBar','XboxGameBarWidgets','XboxPcApp')) {
  $out[$n] = [bool](Get-Process -Name $n -ErrorAction SilentlyContinue | Select-Object -First 1)
}
$out | ConvertTo-Json -Compress`;
    const res = await core.runPowerShellJson(script, { timeoutMs: 5000 });
    const v = res && res.ok && res.value && typeof res.value === 'object' ? res.value : {};
    const has = (re) => Object.keys(v).some((k) => re.test(k) && v[k]);
    const value = {
      discord: has(/^discord$/i),
      steam: has(/^steam$/i),
      xbox: has(/^(gamebar|xboxgamebarwidgets|xboxpcapp)$/i),
    };
    companionCache = { at: Date.now(), value };
    return value;
  }

  ipcMain.handle('nero:gaming:monitor-companion-status', async () => ({ ok: true, ...(await sampleCompanions()) }));

  ipcMain.handle('nero:gaming:monitor-overlay-get', () => ({
    ok: true,
    config: overlayConfig,
    hotkeys,
    overlayOpen: !!(overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible()),
  }));

  ipcMain.handle('nero:gaming:monitor-overlay-set', (_ev, payload) => {
    const wasEnabled = overlayConfig.enabled;
    const patch = payload && payload.config && typeof payload.config === 'object' ? payload.config : payload || {};
    const prevHotkeys = `${overlayConfig.hotkeyToggle}|${overlayConfig.hotkeyRecord}`;
    overlayConfig = normalizeOverlay({
      ...overlayConfig,
      ...patch,
      metrics: { ...overlayConfig.metrics, ...((patch && patch.metrics) || {}) },
      modules: { ...overlayConfig.modules, ...((patch && patch.modules) || {}) },
    });
    if (patch.position && POSITIONS.includes(patch.position) && patch.position !== 'free') {
      const coords = coordsForPosition(overlayConfig);
      overlayConfig.x = coords.x;
      overlayConfig.y = coords.y;
    }
    writeJson(overlayFile, overlayConfig);
    applyOverlayConfig();
    if (!wasEnabled && overlayConfig.enabled) startSampler();
    const nextHotkeys = `${overlayConfig.hotkeyToggle}|${overlayConfig.hotkeyRecord}`;
    if (prevHotkeys !== nextHotkeys || !registeredAccels.length) registerHotkeys();
    broadcastOverlayState();
    return { ok: true, config: overlayConfig, hotkeys };
  });

  ipcMain.handle('nero:gaming:monitor-overlay-close', () => {
    overlayConfig = normalizeOverlay({ ...overlayConfig, enabled: false });
    writeJson(overlayFile, overlayConfig);
    if (overlayWin && !overlayWin.isDestroyed()) overlayWin.hide();
    broadcastOverlayState();
    return { ok: true, config: overlayConfig };
  });

  registerHotkeys();
};

exports._test = { normalizeOverlay, normalizeThresholds, DEFAULT_OVERLAY, DEFAULT_THRESHOLDS };
