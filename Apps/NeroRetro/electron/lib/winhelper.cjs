'use strict';
/** Brücke zur Windows-Fenstersteuerung (win32.ps1): nur Win32-API, keine Administration. */
const path = require('path');
const { spawn } = require('child_process');

const HELPER = path.join(__dirname, '..', 'helpers', 'win32.ps1');

function callWin(payload, timeoutMs = 12000) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ ok: false, error: 'Fenstersteuerung ist nur unter Windows verfügbar.' });
      return;
    }
    let child;
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', HELPER, '-Payload', JSON.stringify(payload || {})], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      resolve({ ok: false, error: String((e && e.message) || e) });
      return;
    }
    let stdout = '';
    let stderr = '';
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(r);
    };
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      finish({ ok: false, error: 'Fensterhelfer hat das Zeitlimit überschritten.', timeout: true });
    }, timeoutMs);
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
    child.on('error', (e) => finish({ ok: false, error: String((e && e.message) || e) }));
    child.on('close', () => {
      const text = stdout.replace(/^\uFEFF/, '').trim();
      try {
        const start = text.lastIndexOf('{');
        const json = start >= 0 ? JSON.parse(text.slice(start)) : null;
        if (json && typeof json === 'object') finish(json);
        else finish({ ok: false, error: stderr.trim() || 'Ungültige Antwort vom Fensterhelfer.' });
      } catch (e) {
        finish({ ok: false, error: stderr.trim() || `Antwort nicht lesbar: ${String((e && e.message) || e)}` });
      }
    });
  });
}

module.exports = {
  HELPER,
  findWindow: (pid) => callWin({ action: 'find', pid }),
  focusWindow: (hwnd) => callWin({ action: 'focus', hwnd: String(hwnd ?? '') }),
  placeWindow: (hwnd, { x, y, w, h, clientW, clientH }) => callWin({ action: 'place', hwnd: String(hwnd ?? ''), x: x || 0, y: y || 0, w: w || 0, h: h || 0, clientW: clientW || 0, clientH: clientH || 0 }),
  borderless: (hwnd) => callWin({ action: 'borderless', hwnd: String(hwnd ?? '') }),
  restoreWindow: (hwnd, state) => callWin({ action: 'restore', hwnd: String(hwnd ?? ''), ...state }),
  closeWindow: (hwnd) => callWin({ action: 'close', hwnd: String(hwnd ?? '') }),
  screenshot: (hwnd, out) => callWin({ action: 'screenshot', hwnd: String(hwnd ?? ''), out: String(out || '') }, 20000),
  probe: () => callWin({ action: 'probe' }),
};
