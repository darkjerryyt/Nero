'use strict';
// NeroControl – app-spezifische IPC-Kanäle (gemeinsame Helfer aus gaming-core.cjs).
const { listDevices } = require('./gaming-core.cjs');
const virtualController = require('./virtual-controller.cjs');

const CONTROLLER_RE = /xbox|controller|gamepad|dualshock|dualsense|wireless controller|joy-?con|pro controller|8bitdo|logitech|steam controller|f310|f710|f510|hid-compliant game/i;

exports.register = function register(ctx, _meta) {
  const { ipcMain } = ctx;

  virtualController.register(ctx, _meta);

  ipcMain.handle('nero:gaming:control-devices', async () => {
    try {
      const all = await listDevices(['HIDClass', 'USB', 'Bluetooth', 'XnaComposite', 'XboxComposite']);
      const devices = all.filter((d) => CONTROLLER_RE.test(String(d.name || '')) || /XboxComposite|XnaComposite/i.test(String(d.pnpClass || '')));
      return {
        ok: true,
        devices,
        totalDevices: all.length,
        scannedAt: Date.now(),
        source: 'Win32_PnPEntity (HID/USB/Bluetooth/Xbox)',
        note: 'PnP-Gerätenamen können Herstellerangaben enthalten; verbundene Gamepads meldet zusätzlich die Gamepad-API.',
      };
    } catch (e) {
      return { ok: false, devices: [], totalDevices: 0, scannedAt: Date.now(), source: 'Win32_PnPEntity', error: String((e && e.message) || e) };
    }
  });

  ipcMain.handle('nero:gaming:control-firmware', async () => ({
    available: false,
    reason: 'Die Browser-Gamepad-API unter Windows liefert keine Firmware- oder Hardware-Kalibrierdaten. Firmwareupdates nur über offizielle Herstellerwerkzeuge.',
  }));
};

exports.CONTROLLER_RE = CONTROLLER_RE;
