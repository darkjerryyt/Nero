'use strict';
/**
 * NeroControl – virtueller Xbox-360-Controller über ViGEmBus.
 *
 * Technik: Der Helfer NeroViGEmBridge.exe spricht direkt mit dem installierten
 * ViGEmBus-Treiber (BSD-3-Clause) über die dokumentierten IOCTLs der
 * ViGEmClient-Schnittstelle (MIT). NeroControl installiert keinen Treiber,
 * benötigt keine Adminrechte und verändert keine Systemeinstellungen.
 *
 * Sicherheit:
 *  - Absturz von NeroControl oder des Helfers: Windows entfernt das virtuelle
 *    Gerät automatisch (Handle geschlossen); die Originaleingabe bleibt direkt
 *    nutzbar.
 *  - Watchdog im Helfer: ohne Lebenszeichen > 4 s wird der Controller abgesteckt.
 *  - Hauptprozess sendet neutrale Berichte, wenn der Renderer keine Eingaben
 *    mehr liefert (verhindert hängende Tasten).
 *  - Not-Aus per globalem Kürzel Strg+Alt+F12 und per Oberfläche.
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { runPowerShellJson } = require('./gaming-core.cjs');

const isWin = process.platform === 'win32';
const EMERGENCY_SHORTCUT = 'CommandOrControl+Alt+F12';
const EMERGENCY_LABEL = 'Strg+Alt+F12';
const NEUTRAL_REPORT = { buttons: 0, lt: 0, rt: 0, lx: 0, ly: 0, rx: 0, ry: 0 };

function resolveHelperPath(app) {
  const candidates = [];
  try {
    if (app && app.isPackaged && process.resourcesPath) candidates.push(path.join(process.resourcesPath, 'NeroViGEmBridge.exe'));
  } catch {
    /* ignore */
  }
  candidates.push(path.join(__dirname, '..', 'native', 'NeroViGEmBridge.exe'));
  candidates.push(path.join(__dirname, '..', '..', 'native', 'NeroViGEmBridge.exe'));
  for (const c of candidates) {
    try {
      if (fs.existsSync(c) && fs.statSync(c).isFile()) return c;
    } catch {
      /* ignore */
    }
  }
  return candidates[0];
}

const DRIVER_QUERY = `
$svc = Get-Service ViGEmBus -ErrorAction SilentlyContinue | Select-Object -First 1
$bus = Get-CimInstance Win32_PnPEntity -ErrorAction SilentlyContinue | Where-Object { $_.Service -eq 'ViGEmBus' } | Select-Object -First 1
$un = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'ViGEm*' } | Select-Object -First 1
$hh = Get-Service HidHide -ErrorAction SilentlyContinue | Select-Object -First 1
$hhun = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'HidHide*' } | Select-Object -First 1
$hhcli = @('C:\\Program Files\\Nefarius Software Solutions\\HidHide\\x64\\HidHideCLI.exe','C:\\Program Files\\Nefarius Software Solutions\\HidHide\\HidHideCLI.exe') | Where-Object { Test-Path $_ } | Select-Object -First 1
[pscustomobject]@{
  vigemService = if ($svc) { [string]$svc.Status } else { '' }
  vigemStart = if ($svc) { [string]$svc.StartType } else { '' }
  vigemDevice = if ($bus) { [string]$bus.Name } else { '' }
  vigemVersion = if ($un) { [string]$un.DisplayVersion } else { '' }
  vigemUninstall = if ($un) { [string]$un.UninstallString } else { '' }
  hidhideService = if ($hh) { [string]$hh.Status } else { '' }
  hidhideVersion = if ($hhun) { [string]$hhun.DisplayVersion } else { '' }
  hidhideCli = [string]$hhcli
} | ConvertTo-Json -Compress`;

function register(ctx, _meta) {
  const { ipcMain, app, shell } = ctx;
  let globalShortcut = null;
  try {
    globalShortcut = require('electron').globalShortcut;
  } catch {
    globalShortcut = null;
  }

  const helperPath = resolveHelperPath(app);
  let helperAvailable = false;
  try {
    helperAvailable = fs.existsSync(helperPath) && fs.statSync(helperPath).isFile();
  } catch {
    helperAvailable = false;
  }

  let driverCache = { at: 0, value: null };
  const state = {
    active: false,
    starting: false,
    serial: null,
    userIndex: null,
    startedAt: null,
    updates: 0,
    lastUpdateAt: null,
    lastError: null,
    emergencyShortcutRegistered: false,
  };
  // Jeder Helferprozess hat einen eigenen Sitzungszustand. Ein alter Prozess kann so
  // einen sofortigen Neustart nicht mehr verändern (Stop/Start-Race).
  let current = null;
  let shortcutRegistered = false;

  const notifyRenderer = (event) => {
    try {
      const win = typeof ctx.mainWindowRef === 'function' ? ctx.mainWindowRef() : null;
      if (win && win.webContents && !win.webContents.isDestroyed()) win.webContents.send('nero:control:virtual-event', event);
    } catch {
      /* Fenster bereits geschlossen */
    }
  };

  async function getDriverInfo(force = false) {
    if (!force && driverCache.value && Date.now() - driverCache.at < 15000) return driverCache.value;
    const base = {
      ok: true,
      isWindows: isWin,
      checkedAt: Date.now(),
      vigem: {
        installed: false,
        running: false,
        version: null,
        deviceName: null,
        serviceStatus: 'nicht geprüft',
        license: 'BSD-3-Clause (Treiber) / MIT (Client-Protokoll)',
        project: 'Nefarius ViGEmBus 1.22.0 (archiviert, letzte Version)',
        sourceUrl: 'https://github.com/nefarius/ViGEmBus/releases',
        uninstallCommand: null,
        uninstallGuid: null,
      },
      hidhide: {
        installed: false,
        running: false,
        version: null,
        serviceStatus: null,
        cliPath: null,
        license: 'Gratis-Tool von Nefarius (Treiber signiert); nicht mitgeliefert',
        docsUrl: 'https://docs.nefarius.at/projects/HidHide/',
      },
      helper: { available: helperAvailable, kind: 'NeroViGEmBridge.exe (eigener Helfer, .NET Framework 4)' },
      canCreate: false,
      error: null,
    };
    if (!isWin) {
      base.error = 'Virtueller Controller nur unter Windows verfügbar.';
      driverCache = { at: Date.now(), value: base };
      return base;
    }
    try {
      const res = await runPowerShellJson(DRIVER_QUERY, { timeoutMs: 12000 });
      const v = res.ok && res.value && typeof res.value === 'object' ? res.value : {};
      const vigemStatus = String(v.vigemService || '');
      const hhStatus = String(v.hidhideService || '');
      const uninstallCommand = String(v.vigemUninstall || '');
      const guidMatch = /\/[xX]\s*\{([0-9A-Fa-f-]{36})\}/.exec(uninstallCommand);
      base.vigem = {
        ...base.vigem,
        installed: !!vigemStatus || Number(v.vigemVersion || '') > 0 || !!v.vigemDevice,
        running: vigemStatus.toLowerCase() === 'running',
        version: v.vigemVersion ? String(v.vigemVersion) : null,
        deviceName: v.vigemDevice ? String(v.vigemDevice) : null,
        serviceStatus: vigemStatus || 'nicht gefunden',
        startType: v.vigemStart ? String(v.vigemStart) : null,
        uninstallCommand: uninstallCommand || null,
        uninstallGuid: guidMatch ? guidMatch[1] : null,
      };
      base.hidhide = {
        ...base.hidhide,
        installed: !!hhStatus || !!v.hidhideVersion,
        running: hhStatus.toLowerCase() === 'running',
        version: v.hidhideVersion ? String(v.hidhideVersion) : null,
        serviceStatus: hhStatus || null,
        cliPath: v.hidhideCli ? String(v.hidhideCli) : null,
      };
      base.canCreate = base.vigem.installed && base.vigem.running && base.helper.available;
      if (!base.vigem.installed) base.error = 'ViGEmBus ist nicht installiert. Eine Installation erfolgt nicht automatisch.';
      else if (!base.vigem.running) base.error = 'Der ViGEmBus-Dienst ist nicht gestartet.';
      else if (!base.helper.available) base.error = 'Der Helfer NeroViGEmBridge.exe fehlt.';
    } catch (e) {
      base.error = String((e && e.message) || e);
    }
    driverCache = { at: Date.now(), value: base };
    return base;
  }

  function registerEmergencyShortcut() {
    if (!globalShortcut || shortcutRegistered) return;
    try {
      shortcutRegistered = globalShortcut.register(EMERGENCY_SHORTCUT, () => {
        stopVirtual('emergency');
      });
      state.emergencyShortcutRegistered = shortcutRegistered;
    } catch {
      shortcutRegistered = false;
      state.emergencyShortcutRegistered = false;
    }
  }

  function unregisterEmergencyShortcut() {
    if (!globalShortcut || !shortcutRegistered) return;
    try {
      globalShortcut.unregister(EMERGENCY_SHORTCUT);
    } catch {
      /* ignore */
    }
    shortcutRegistered = false;
    state.emergencyShortcutRegistered = false;
  }

  function clearHeartbeat(session) {
    if (session && session.heartbeat) {
      clearInterval(session.heartbeat);
      session.heartbeat = null;
    }
  }

  function writeTo(session, obj) {
    if (!session || !session.proc || !session.proc.stdin || session.proc.stdin.destroyed) return false;
    try {
      session.proc.stdin.write(JSON.stringify(obj) + '\n');
      return true;
    } catch {
      return false;
    }
  }

  function writeHelper(obj) {
    return current && !current.exited && !current.stopping ? writeTo(current, obj) : false;
  }

  function cleanupProcess(session) {
    if (current !== session) return;
    clearHeartbeat(session);
    unregisterEmergencyShortcut();
    session.proc = null;
    current = null;
    state.active = false;
    state.starting = false;
    state.serial = null;
    state.userIndex = null;
    state.lastUpdateAt = null;
    session.staleReset = false;
  }

  function stopVirtual(reason = 'user') {
    const session = current;
    const wasActive = state.active;
    if (session) {
      session.stopping = true;
      clearHeartbeat(session);
      if (session.pendingCreate) {
        session.pendingCreate({ ok: false, error: 'Start abgebrochen.' });
        session.pendingCreate = null;
      }
      writeTo(session, { cmd: 'stop' });
      const child = session.proc;
      session.stopTimer = setTimeout(() => {
        try {
          if (child && !child.killed) child.kill();
        } catch {
          /* ignore */
        }
      }, 1200);
      // Sitzung sofort abtrennen: ein neuer Start ist unabhängig vom alten Prozess.
      current = null;
    }
    state.active = false;
    state.starting = false;
    state.userIndex = null;
    state.serial = null;
    state.lastUpdateAt = null;
    unregisterEmergencyShortcut();
    if (wasActive && reason === 'emergency') {
      notifyRenderer({ type: 'emergency-stop', message: 'Not-Aus: Virtueller Controller wurde gestoppt.' });
    }
    return { ok: true, wasActive, reason };
  }

  function startVirtual() {
    const existing = current;
    if (existing && state.active && !existing.stopping) {
      return Promise.resolve({ ok: true, userIndex: existing.userIndex, alreadyActive: true });
    }
    if (existing && existing.starting && existing.pendingCreate) {
      return new Promise((resolve) => {
        const prev = existing.pendingCreate;
        existing.pendingCreate = (r) => {
          prev(r);
          resolve(r);
        };
      });
    }
    return getDriverInfo().then((drv) => {
      if (!drv.canCreate) return { ok: false, error: drv.error || 'Virtueller Controller nicht verfügbar.' };
      const session = {
        proc: null,
        stopping: false,
        starting: true,
        serial: null,
        userIndex: null,
        updates: 0,
        lastUpdateAt: null,
        staleReset: false,
        heartbeat: null,
        pendingCreate: null,
        stopTimer: null,
        exited: false,
        stdoutBuf: '',
        stderr: '',
      };
      current = session;
      state.lastError = null;
      state.starting = true;
      state.lastUpdateAt = null;
      try {
        session.proc = spawn(helperPath, [], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      } catch (e) {
        current = null;
        state.starting = false;
        state.lastError = String((e && e.message) || e);
        return { ok: false, error: state.lastError };
      }
      const child = session.proc;
      return new Promise((resolve) => {
        let settled = false;
        const finish = (result) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          if (session.pendingCreate === finish) session.pendingCreate = null;
          if (!result.ok) {
            session.stopping = true;
            if (current === session) {
              state.starting = false;
              state.lastError = result.error || 'Start fehlgeschlagen.';
            }
            try {
              if (child && !child.killed) child.kill();
            } catch {
              /* ignore */
            }
          }
          resolve(result);
        };
        session.pendingCreate = finish;
        const timeout = setTimeout(() => finish({ ok: false, error: 'Zeitüberschreitung beim Erstellen des virtuellen Controllers.' }), 9000);
        const handleLine = (line) => {
          if (session.exited) return;
          let evt;
          try {
            evt = JSON.parse(line);
          } catch {
            return;
          }
          if (evt.event === 'ready') {
            if (current !== session || session.stopping) return;
            if (evt.ok) writeTo(session, { cmd: 'create' });
            else finish({ ok: false, error: 'ViGEmBus konnte nicht geöffnet werden.' });
          } else if (evt.event === 'created') {
            if (!evt.ok) {
              finish({ ok: false, error: evt.error || 'Virtueller Controller konnte nicht erstellt werden.' });
              return;
            }
            if (current !== session || session.stopping) {
              writeTo(session, { cmd: 'stop' });
              finish({ ok: false, error: 'Start abgebrochen.' });
              return;
            }
            session.serial = evt.serial || 1;
            session.userIndex = Number.isInteger(evt.userIndex) ? evt.userIndex : null;
            session.lastUpdateAt = null;
            session.staleReset = false;
            state.active = true;
            state.starting = false;
            state.serial = session.serial;
            state.userIndex = session.userIndex;
            state.startedAt = Date.now();
            state.updates = 0;
            state.lastUpdateAt = null;
            state.lastError = null;
            // Sofort neutralen Bericht senden, damit keine alten Achswerte aktiv sind.
            writeTo(session, { cmd: 'update', ...NEUTRAL_REPORT });
            registerEmergencyShortcut();
            clearHeartbeat(session);
            session.heartbeat = setInterval(() => {
              if (current !== session || !state.active || session.exited) return;
              const stale = session.lastUpdateAt === null || Date.now() - session.lastUpdateAt > 1500;
              if (stale) {
                if (!session.staleReset) {
                  session.staleReset = true;
                  writeTo(session, { cmd: 'update', ...NEUTRAL_REPORT });
                } else {
                  writeTo(session, { cmd: 'ping' });
                }
              } else {
                session.staleReset = false;
                writeTo(session, { cmd: 'ping' });
              }
            }, 500);
            finish({ ok: true, userIndex: session.userIndex, serial: session.serial });
          } else if (evt.event === 'error') {
            if (current === session) state.lastError = evt.message || 'Fehler im Helfer.';
            if (evt.stage !== 'update' && session.pendingCreate) {
              finish({ ok: false, error: evt.message || 'Fehler im Helfer.' });
            }
          }
        };
        child.stdout.on('data', (d) => {
          session.stdoutBuf += d.toString('utf8');
          let idx;
          while ((idx = session.stdoutBuf.indexOf('\n')) >= 0) {
            const line = session.stdoutBuf.slice(0, idx).trim();
            session.stdoutBuf = session.stdoutBuf.slice(idx + 1);
            if (line) handleLine(line);
          }
        });
        child.stderr.on('data', (d) => {
          session.stderr += d.toString('utf8');
        });
        child.on('error', (e) => {
          const msg = `Helfer konnte nicht gestartet werden: ${String((e && e.message) || e)}`;
          if (current === session) state.lastError = msg;
          if (session.pendingCreate) finish({ ok: false, error: msg });
        });
        child.on('exit', (code) => {
          session.exited = true;
          if (session.stopTimer) {
            clearTimeout(session.stopTimer);
            session.stopTimer = null;
          }
          clearHeartbeat(session);
          if (session.pendingCreate) {
            session.pendingCreate({ ok: false, error: state.lastError || `Helfer beendet (Code ${code}).` });
          }
          if (current !== session) return; // alter, bereits abgetrennter Prozess
          const wasActive = state.active;
          const wasStopping = session.stopping;
          cleanupProcess(session);
          if (wasActive && !wasStopping) {
            state.lastError = 'Virtueller Controller wurde unerwartet entfernt. Die Originaleingabe ist wieder direkt aktiv.';
            notifyRenderer({ type: 'exited', code, message: state.lastError });
          } else if (!wasStopping && code !== 0 && !state.lastError) {
            state.lastError = session.stderr.trim() || `Helfer beendet (Code ${code}).`;
          }
        });
      });
    });
  }

  function virtualStatus() {
    return {
      active: state.active,
      starting: state.starting,
      userIndex: state.userIndex,
      serial: state.serial,
      startedAt: state.startedAt,
      updates: state.updates,
      lastUpdateAt: state.lastUpdateAt,
      lastError: state.lastError,
      helperAvailable,
      shortcut: EMERGENCY_SHORTCUT,
      shortcutLabel: EMERGENCY_LABEL,
      shortcutRegistered: state.emergencyShortcutRegistered,
    };
  }

  /* ------------------------------ IPC ------------------------------ */

  ipcMain.handle('nero:control:driver-info', async (_ev, payload) => getDriverInfo(!!(payload && payload.force)));

  ipcMain.handle('nero:control:virtual-status', () => virtualStatus());

  ipcMain.handle('nero:control:virtual-start', async () => {
    const res = await startVirtual();
    return res;
  });

  ipcMain.handle('nero:control:virtual-update', (_ev, payload) => {
    const session = current;
    if (!state.active || !session || session.stopping || session.exited) return { ok: false, error: 'Virtueller Controller nicht aktiv.' };
    const p = payload || {};
    const int = (v, min, max) => {
      const n = Math.round(Number(v));
      return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 0;
    };
    const report = {
      cmd: 'update',
      buttons: int(p.buttons, 0, 0xffff),
      lt: int(p.lt, 0, 255),
      rt: int(p.rt, 0, 255),
      lx: int(p.lx, -32768, 32767),
      ly: int(p.ly, -32768, 32767),
      rx: int(p.rx, -32768, 32767),
      ry: int(p.ry, -32768, 32767),
    };
    const ok = writeTo(session, report);
    if (ok) {
      const now = Date.now();
      session.updates += 1;
      session.lastUpdateAt = now;
      state.updates = session.updates;
      state.lastUpdateAt = now;
    }
    return { ok };
  });

  ipcMain.handle('nero:control:virtual-stop', () => stopVirtual('user'));

  ipcMain.handle('nero:control:open-apps', async () => {
    try {
      if (isWin) await shell.openExternal('ms-settings:appsfeatures');
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('nero:control:driver-uninstall', async (_ev, payload) => {
    if (!isWin) return { ok: false, error: 'Nur unter Windows verfügbar.' };
    if (!payload || payload.confirm !== true) return { ok: false, error: 'Bestätigung erforderlich.' };
    const info = await getDriverInfo(true);
    const guid = info.vigem.uninstallGuid;
    if (!guid) return { ok: false, error: 'Kein ViGEmBus-Deinstallationseintrag gefunden.' };
    try {
      stopVirtual('uninstall');
      const child = spawn('msiexec.exe', ['/x', guid], { detached: true, stdio: 'ignore', windowsHide: false });
      child.unref();
      return { ok: true, started: true };
    } catch (e) {
      return { ok: false, error: String((e && e.message) || e) };
    }
  });

  if (app && typeof app.on === 'function') {
    app.on('before-quit', () => {
      try {
        const session = current;
        if (session) {
          session.stopping = true;
          clearHeartbeat(session);
          writeTo(session, { cmd: 'stop' });
          try {
            if (session.proc && !session.proc.killed) session.proc.kill();
          } catch {
            /* ignore */
          }
          current = null;
        }
        unregisterEmergencyShortcut();
      } catch {
        /* ignore */
      }
    });
  }
}

module.exports = { register, EMERGENCY_SHORTCUT, resolveHelperPath };
