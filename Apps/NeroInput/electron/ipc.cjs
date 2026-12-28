'use strict';
// App-spezifische IPC-Kanäle für NeroInput (Präfix nero:gaming:...).
const core = require('./gaming-core.cjs');

const DEVICE_RE =
  /mouse|maus|keyboard|tastatur|hid|gamepad|controller|receiver|wireless|usb|key|touch|trackpad|trackball|input/i;

exports.register = function register(ctx) {
  const { ipcMain } = ctx;

  ipcMain.handle('nero:gaming:input-devices', async () => {
    try {
      const all = await core.listDevices(['Mouse', 'Keyboard', 'HIDClass', 'USB']);
      const seen = new Set();
      const devices = [];
      for (const d of Array.isArray(all) ? all : []) {
        const name = String(d.name || '').trim();
        const pnpClass = String(d.pnpClass || '').trim();
        if (!name) continue;
        const relevant =
          pnpClass === 'Mouse' ||
          pnpClass === 'Keyboard' ||
          DEVICE_RE.test(name) ||
          /mouse|keyboard/i.test(String(d.service || ''));
        if (!relevant) continue;
        const key = `${name}|${pnpClass}`;
        if (seen.has(key)) continue;
        seen.add(key);
        devices.push({
          name,
          manufacturer: String(d.manufacturer || '').trim(),
          pnpClass,
          status: String(d.status || ''),
          instanceId: String(d.instanceId || ''),
          service: String(d.service || ''),
        });
      }
      const rank = (c) => (c === 'Mouse' ? 0 : c === 'Keyboard' ? 1 : c === 'HIDClass' ? 2 : 3);
      devices.sort((a, b) => rank(a.pnpClass) - rank(b.pnpClass) || a.name.localeCompare(b.name));
      return {
        ok: true,
        devices: devices.slice(0, 100),
        total: devices.length,
        generatedAt: Date.now(),
        source: 'Windows PnP (CIM Win32_PnPEntity)',
      };
    } catch (e) {
      return {
        ok: false,
        devices: [],
        total: 0,
        generatedAt: Date.now(),
        error: String((e && e.message) || e),
      };
    }
  });
};
