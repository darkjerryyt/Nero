'use strict';
/** App-spezifische IPC-Kanäle von NeroLight (Präfix "nero:light:"). */
const path = require('path');
const { request, parseJson } = require('./lib/http.cjs');
const { normalizeConfig, loadConfig, saveConfig, cloneConfig } = require('./lib/config.cjs');
const { normalizeBaseUrl } = require('./lib/net.cjs');
const { parseHex, clamp } = require('./lib/color.cjs');
const { listScreenSources, sampleScreenColor } = require('./lib/screen.cjs');
const goveeLan = require('./lib/providers/govee-lan.cjs');
const goveeCloud = require('./lib/providers/govee-cloud.cjs');
const wled = require('./lib/providers/wled.cjs');
const hue = require('./lib/providers/hue.cjs');
const homeAssistant = require('./lib/providers/homeassistant.cjs');

const PROVIDERS = {
  'govee-lan': goveeLan,
  'govee-cloud': goveeCloud,
  wled,
  hue,
  homeassistant: homeAssistant,
};
const PROVIDER_IDS = Object.keys(PROVIDERS);
const ACTIONS = new Set(['power', 'brightness', 'color', 'colorTemp']);

const normalizers = {
  host: (raw) => {
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (!text) return '';
    // Einträge in Hue-Bridge-Liste können auch als "ip" oder "ip,user" vorliegen.
    const base = normalizeBaseUrl(text);
    return base;
  },
};

function supportsAction(capabilities, action) {
  if (!capabilities || typeof capabilities !== 'object') return false;
  if (action === 'power') return !!capabilities.power;
  if (action === 'brightness') return !!capabilities.brightness;
  if (action === 'color') return !!capabilities.color;
  if (action === 'colorTemp') return !!capabilities.colorTemp;
  return false;
}

/**
 * Registriert alle NeroLight-Kanäle. Wird aus electron/main.cjs im setup-Callback aufgerufen.
 * @param {object} setup Kontext aus createNeroApp
 */
function registerLightIpc(setup) {
  const { ipcMain, app, dataDir } = setup;
  const configFile = path.join(dataDir(), 'NeroLight', 'config.json');
  const registry = new Map(); // id -> { device, meta }
  let config = loadConfig(configFile, normalizers);

  const persist = (next) => {
    config = saveConfig(configFile, next, normalizers);
    return config;
  };

  const providerCtx = () => ({
    config: cloneConfig(config),
    request,
    parseJson,
  });

  /* ---------------- info ---------------- */
  ipcMain.handle('nero:light:info', () => ({
    appId: 'app.nero.light',
    productName: 'NeroLight',
    version: app.getVersion(),
    platform: process.platform === 'win32' ? 'windows' : process.platform,
    electron: process.versions.electron,
    node: process.versions.node,
    root: path.join(__dirname, '..'),
  }));

  /* ---------------- Konfiguration ---------------- */
  ipcMain.handle('nero:light:config-get', () => ({ ok: true, config: cloneConfig(config) }));

  ipcMain.handle('nero:light:config-set', (_ev, payload) => {
    try {
      const patch = payload && typeof payload === 'object' ? payload : {};
      const current = cloneConfig(config);
      const merged = {
        ...current,
        ...patch,
        homeAssistant: {
          ...current.homeAssistant,
          ...(patch.homeAssistant && typeof patch.homeAssistant === 'object' ? patch.homeAssistant : {}),
        },
        screen: {
          ...current.screen,
          ...(patch.screen && typeof patch.screen === 'object' ? patch.screen : {}),
        },
      };
      // Unbekannte Felder werden durch normalizeConfig entfernt.
      const saved = persist(merged);
      return { ok: true, config: cloneConfig(saved) };
    } catch (e) {
      return { ok: false, config: cloneConfig(config), error: `Speichern fehlgeschlagen: ${String((e && e.message) || e)}` };
    }
  });

  /* ---------------- Suche ---------------- */
  ipcMain.handle('nero:light:scan', async (_ev, payload) => {
    try {
      const p = payload && typeof payload === 'object' ? payload : {};
      let selectedProviders;
      if (Array.isArray(p.providers)) {
        selectedProviders = p.providers.map(String).filter((id, i, arr) => PROVIDER_IDS.includes(id) && arr.indexOf(id) === i);
      } else {
        selectedProviders = PROVIDER_IDS;
      }
      registry.clear();
      if (!selectedProviders.length) {
        return { ok: true, devices: [], providers: [], scannedAt: Date.now(), total: 0 };
      }
      const ctx = providerCtx();
      const settled = await Promise.all(
        selectedProviders.map(async (id) => {
          const provider = PROVIDERS[id];
          try {
            const result = await provider.scan(ctx);
            return {
              status: result.status || { provider: id, label: provider.label, ok: false, count: 0, message: 'Keine Antwort.' },
              devices: Array.isArray(result.devices) ? result.devices : [],
            };
          } catch (e) {
            return {
              status: { provider: id, label: provider.label, ok: false, count: 0, message: `Fehler: ${String((e && e.message) || e)}` },
              devices: [],
            };
          }
        }),
      );
      const devices = [];
      const statuses = [];
      for (const item of settled) {
        statuses.push(item.status);
        for (const entry of item.devices) {
          if (!entry || !entry.device || !entry.device.id || registry.has(entry.device.id)) continue;
          registry.set(entry.device.id, { device: entry.device, meta: entry.meta || {} });
          devices.push(entry.device);
        }
      }
      // Reihenfolge stabil nach Quelle (wie in PROVIDER_ORDER der Oberfläche), dann Name.
      const order = new Map(PROVIDER_IDS.map((id, i) => [id, i]));
      statuses.sort((a, b) => (order.get(a.provider) ?? 99) - (order.get(b.provider) ?? 99));
      devices.sort((a, b) => {
        const pa = order.get(a.provider) ?? 99;
        const pb = order.get(b.provider) ?? 99;
        if (pa !== pb) return pa - pb;
        const ra = `${a.room} ${a.name}`.toLowerCase();
        const rb = `${b.room} ${b.name}`.toLowerCase();
        return ra.localeCompare(rb, 'de');
      });
      return { ok: true, devices, providers: statuses, scannedAt: Date.now(), total: devices.length };
    } catch (e) {
      return { ok: false, devices: [], providers: [], scannedAt: Date.now(), error: `Suche fehlgeschlagen: ${String((e && e.message) || e)}` };
    }
  });

  /* ---------------- Steuerung ---------------- */
  ipcMain.handle('nero:light:control', async (_ev, payload) => {
    const p = payload && typeof payload === 'object' ? payload : {};
    const action = String(p.action || '');
    if (!ACTIONS.has(action)) {
      return { ok: false, results: [], error: 'Unbekannte Aktion.' };
    }
    if (!Array.isArray(p.ids) || p.ids.length === 0) {
      return { ok: false, results: [], error: 'Keine Geräte ausgewählt.' };
    }
    const ids = [...new Set(p.ids.filter((id) => typeof id === 'string' && id && id.length <= 200))].slice(0, 300);
    if (!ids.length) return { ok: false, results: [], error: 'Keine gültigen Geräte-IDs.' };

    let value;
    if (action === 'power') {
      if (typeof p.value !== 'boolean') return { ok: false, results: [], error: 'Ungültiger Ein/Aus-Wert.' };
      value = p.value;
    } else if (action === 'brightness') {
      const n = Number(p.value);
      if (!Number.isFinite(n) || n < 0 || n > 100) return { ok: false, results: [], error: 'Helligkeit muss zwischen 0 und 100 liegen.' };
      value = Math.round(n);
    } else if (action === 'color') {
      const rgb = parseHex(p.value);
      if (!rgb) return { ok: false, results: [], error: 'Ungültige Farbe (erwartet #RRGGBB).' };
      value = rgb.hex;
    } else if (action === 'colorTemp') {
      const n = Number(p.value);
      if (!Number.isFinite(n) || n < 1000 || n > 40000) return { ok: false, results: [], error: 'Farbtemperatur muss zwischen 1000 K und 40000 K liegen.' };
      value = Math.round(n);
    }

    const ctx = providerCtx();
    const results = await Promise.all(
      ids.map(async (id) => {
        const entry = registry.get(id);
        if (!entry) return { id, ok: false, message: 'Unbekanntes Gerät – bitte zuerst suchen.' };
        const device = entry.device;
        if (!supportsAction(device.capabilities, action)) {
          return { id, ok: false, message: 'Dieses Gerät unterstützt die Aktion nicht.' };
        }
        if (!device.available) {
          return { id, ok: false, message: 'Gerät ist nicht erreichbar.' };
        }
        const provider = PROVIDERS[device.provider];
        if (!provider) return { id, ok: false, message: 'Unbekannte Gerätequelle.' };
        let actionValue = value;
        if (action === 'colorTemp') {
          const min = Number(device.capabilities.colorTempMin) || 2000;
          const max = Number(device.capabilities.colorTempMax) || 6500;
          actionValue = Math.round(clamp(value, Math.min(min, max), Math.max(min, max)));
        }
        try {
          const res = await provider.control(entry.meta, action, actionValue, ctx);
          if (!res || !res.ok) {
            return { id, ok: false, message: (res && res.message) || 'Befehl fehlgeschlagen.' };
          }
          // Optimistischen Zustand setzen, falls die Quelle keinen eigenen Zustand zurückliefert
          // (z. B. Govee LAN ohne Bestätigung, Govee Cloud ohne Statusabfrage).
          let optimistic;
          if (action === 'power') optimistic = { power: !!value };
          else if (action === 'brightness') optimistic = { power: true, brightness: value };
          else if (action === 'color') optimistic = { power: true, color: value };
          else optimistic = { power: true, colorTempK: actionValue };
          const nextState = { ...device.state, ...optimistic, ...(res.state || {}) };
          if (action === 'color') delete nextState.colorTempK;
          if (action === 'colorTemp' && !res.state) delete nextState.color;
          if (action === 'power' && !value) delete nextState.colorTempK;
          // Frisch gespeicherten Zustand im öffentlichen Gerät und im Registry-Eintrag halten.
          device.state = nextState;
          entry.device = device;
          return { id, ok: true, message: res.message || 'Gesendet.', state: nextState };
        } catch (e) {
          return { id, ok: false, message: `Fehler: ${String((e && e.message) || e)}` };
        }
      }),
    );
    const ok = results.length > 0 && results.every((r) => r.ok);
    return { ok, results };
  });

  /* ---------------- Hue ---------------- */
  ipcMain.handle('nero:light:hue-discover', async () => {
    try {
      const bridges = await hue.discover();
      return { ok: true, bridges };
    } catch (e) {
      return { ok: false, bridges: [], error: `Suche fehlgeschlagen: ${String((e && e.message) || e)}` };
    }
  });

  ipcMain.handle('nero:light:hue-pair', async (_ev, payload) => {
    try {
      const rawHost = payload && typeof payload === 'object' ? payload.host : payload;
      const host = normalizeBaseUrl(rawHost);
      if (!host) return { ok: false, error: 'Ungültige Bridge-Adresse (z. B. 192.168.1.23).' };
      const paired = await hue.pair(host, providerCtx());
      if (!paired.ok) return { ok: false, error: paired.error || 'Kopplung fehlgeschlagen.' };
      const next = cloneConfig(config);
      const bridges = Array.isArray(next.hueBridges) ? next.hueBridges : [];
      const existing = bridges.find((b) => normalizeBaseUrl(b.host) === host);
      if (existing) existing.username = paired.username;
      else bridges.push({ host, username: paired.username });
      next.hueBridges = bridges;
      const saved = persist(next);
      return { ok: true, host, username: paired.username, config: cloneConfig(saved) };
    } catch (e) {
      return { ok: false, error: `Kopplung fehlgeschlagen: ${String((e && e.message) || e)}` };
    }
  });

  /* ---------------- Bildschirm-Farbsync ---------------- */
  ipcMain.handle('nero:light:screen-sources', async () => {
    try {
      const electron = require('electron');
      const displays = await listScreenSources(electron.desktopCapturer, electron.screen);
      return { ok: true, displays };
    } catch (e) {
      return { ok: false, displays: [], error: `Bildschirme konnten nicht gelesen werden: ${String((e && e.message) || e)}` };
    }
  });

  ipcMain.handle('nero:light:screen-sample', async (_ev, payload) => {
    try {
      const p = payload && typeof payload === 'object' ? payload : {};
      const displayId = typeof p.displayId === 'string' ? p.displayId.slice(0, 100) : '';
      const mode = p.mode === 'dominant' ? 'dominant' : 'average';
      const electron = require('electron');
      return await sampleScreenColor(electron.desktopCapturer, displayId, mode);
    } catch (e) {
      return { ok: false, error: `Bildschirmfarbe konnte nicht gelesen werden: ${String((e && e.message) || e)}` };
    }
  });
}

module.exports = { registerLightIpc };
