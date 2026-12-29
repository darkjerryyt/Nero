'use strict';
/**
 * Govee Cloud OpenAPI (https://openapi.api.govee.com): generische Fähigkeitserkennung
 * für Ein/Aus, Helligkeit, Farbe und Farbtemperatur. Beachtet die Ratenlimits
 * (ca. 100 ms global, ca. 520 ms pro Gerät).
 */
const crypto = require('crypto');
const { parseHex } = require('../color.cjs');

const BASE = 'https://openapi.api.govee.com/router/api/v1';

/** Basis-URL: im Betrieb fest die offizielle API; Tests können ctx.cloudBase setzen. */
function baseFor(ctx) {
  return (ctx && typeof ctx.cloudBase === 'string' && /^https?:\/\//i.test(ctx.cloudBase) ? ctx.cloudBase : BASE).replace(/\/+$/, '');
}
const GLOBAL_GAP_MS = 120;
const DEVICE_GAP_MS = 540;

const lastGlobal = { at: 0 };
const lastPerDevice = new Map();
let queue = Promise.resolve();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Serialisiert Cloud-Aufrufe und hält die Ratenlimits ein. */
function scheduleCloud(deviceKey, fn) {
  const run = async () => {
    for (;;) {
      const now = Date.now();
      const waitGlobal = lastGlobal.at + GLOBAL_GAP_MS - now;
      const waitDevice = (lastPerDevice.get(deviceKey) || 0) + DEVICE_GAP_MS - now;
      const wait = Math.max(0, waitGlobal, waitDevice);
      if (wait <= 0) break;
      await sleep(wait);
    }
    const stamp = Date.now();
    lastGlobal.at = stamp;
    lastPerDevice.set(deviceKey, stamp);
    // Aufräumen, damit die Map bei vielen Geräten nicht wächst.
    if (lastPerDevice.size > 200) {
      for (const [k, t] of lastPerDevice) {
        if (stamp - t > 60_000) lastPerDevice.delete(k);
      }
    }
    return fn();
  };
  const result = queue.then(run, run);
  queue = result.catch(() => undefined);
  return result;
}

function extractRange(cap) {
  if (!cap || typeof cap !== 'object') return null;
  const params = cap.parameters && typeof cap.parameters === 'object' ? cap.parameters : {};
  const candidates = [params.range, params.options, cap.range, params];
  for (const c of candidates) {
    if (!c || typeof c !== 'object') continue;
    const min = Number(c.min);
    const max = Number(c.max);
    if (Number.isFinite(min) && Number.isFinite(max) && max > min) return { min, max };
  }
  return null;
}

/** Wertet die Geräteantwort von GET /user/devices aus. Exportiert für Tests. */
function parseDevicesResponse(body) {
  if (!body || typeof body !== 'object') return { ok: false, error: 'Ungültige Antwort der Govee Cloud.', devices: [] };
  const code = Number(body.code);
  if (code && code !== 200) {
    const msg = String(body.msg || body.message || `Fehlercode ${code}`);
    if (code === 401 || code === 403) return { ok: false, error: 'API-Schlüssel ungültig oder nicht berechtigt.', devices: [] };
    if (code === 429) return { ok: false, error: 'Govee-Ratenlimit erreicht – bitte kurz warten.', devices: [] };
    return { ok: false, error: msg, devices: [] };
  }
  const list = Array.isArray(body.data) ? body.data : [];
  const devices = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const deviceId = String(item.device || '').trim();
    const sku = String(item.sku || '').trim();
    if (!deviceId || !sku) continue;
    const caps = Array.isArray(item.capabilities) ? item.capabilities : [];
    const capabilities = {
      power: false,
      brightness: false,
      color: false,
      colorTemp: false,
      colorTempMin: 2000,
      colorTempMax: 9000,
    };
    let brightnessRange = null;
    for (const cap of caps) {
      if (!cap || typeof cap !== 'object') continue;
      const type = String(cap.type || '');
      const instance = String(cap.instance || '');
      if (type === 'devices.capabilities.on_off' || (instance === 'powerSwitch' && /on_off/i.test(type))) {
        capabilities.power = true;
      } else if (type === 'devices.capabilities.range' && instance === 'brightness') {
        capabilities.brightness = true;
        brightnessRange = extractRange(cap);
      } else if (type === 'devices.capabilities.color_setting') {
        if (instance === 'colorRgb') capabilities.color = true;
        if (instance === 'colorTem') {
          capabilities.colorTemp = true;
          const range = extractRange(cap);
          if (range) {
            capabilities.colorTempMin = Math.round(range.min);
            capabilities.colorTempMax = Math.round(range.max);
          }
        }
      }
    }
    // Unplausible Temperaturbereiche auf übliche Govee-Werte begrenzen.
    if (capabilities.colorTempMin < 1000) capabilities.colorTempMin = 1000;
    if (capabilities.colorTempMax > 20000) capabilities.colorTempMax = 20000;
    const name = String(item.deviceName || item.device || sku).trim() || sku;
    const type = String(item.type || '').trim();
    devices.push({
      sku,
      device: deviceId,
      name,
      model: [sku, type].filter(Boolean).join(' · '),
      capabilities,
      brightnessRange,
    });
  }
  return { ok: true, devices };
}

/** Wertet eine Steuerantwort aus. Exportiert für Tests. */
function parseControlResponse(httpOk, status, body) {
  let parsed = body;
  if (typeof body === 'string') {
    try {
      parsed = JSON.parse(body);
    } catch {
      parsed = null;
    }
  }
  if (parsed && typeof parsed === 'object' && parsed.code !== undefined) {
    const code = Number(parsed.code);
    if (code === 200 || code === 201) return { ok: true, message: 'Befehl über Govee Cloud gesendet.' };
    const msg = String(parsed.msg || parsed.message || `Fehlercode ${code}`);
    if (code === 401 || code === 403) return { ok: false, message: 'API-Schlüssel ungültig oder nicht berechtigt.' };
    if (code === 429) return { ok: false, message: 'Govee-Ratenlimit erreicht – bitte kurz warten.' };
    return { ok: false, message: msg };
  }
  if (httpOk) return { ok: true, message: 'Befehl über Govee Cloud gesendet.' };
  if (status === 401 || status === 403) return { ok: false, message: 'API-Schlüssel ungültig oder nicht berechtigt.' };
  if (status === 429) return { ok: false, message: 'Govee-Ratenlimit erreicht – bitte kurz warten.' };
  return { ok: false, message: `Govee Cloud antwortet mit HTTP ${status || 'Fehler'}.` };
}

async function scan(ctx) {
  const apiKey = String(ctx.config.goveeApiKey || '').trim();
  const label = 'Govee Cloud';
  if (!apiKey) {
    return {
      status: { provider: 'govee-cloud', label, ok: false, skipped: true, count: 0, message: 'Kein API-Schlüssel hinterlegt.' },
      devices: [],
    };
  }
  const res = await ctx.request(`${baseFor(ctx)}/user/devices`, {
    headers: { 'Govee-API-Key': apiKey },
    timeoutMs: 12000,
  });
  if (!res.ok && !res.text) {
    return { status: { provider: 'govee-cloud', label, ok: false, count: 0, message: res.error || 'Govee Cloud nicht erreichbar.' }, devices: [] };
  }
  if (res.status === 401 || res.status === 403) {
    return { status: { provider: 'govee-cloud', label, ok: false, count: 0, message: 'API-Schlüssel ungültig oder nicht berechtigt.' }, devices: [] };
  }
  if (res.status === 429) {
    return { status: { provider: 'govee-cloud', label, ok: false, count: 0, message: 'Govee-Ratenlimit erreicht – bitte kurz warten.' }, devices: [] };
  }
  const parsedJson = ctx.parseJson(res.text);
  if (!res.ok || !parsedJson.ok) {
    const err = parsedJson.ok ? parseControlResponse(false, res.status, parsedJson.value).message : `Govee Cloud antwortet mit HTTP ${res.status}.`;
    return { status: { provider: 'govee-cloud', label, ok: false, count: 0, message: err }, devices: [] };
  }
  const parsed = parseDevicesResponse(parsedJson.value);
  if (!parsed.ok) {
    return { status: { provider: 'govee-cloud', label, ok: false, count: 0, message: parsed.error }, devices: [] };
  }
  const devices = parsed.devices.map((d) => ({
    device: {
      id: `govee-cloud:${d.device}`,
      provider: 'govee-cloud',
      providerLabel: 'Govee Cloud',
      name: d.name,
      model: d.model || 'Govee',
      room: '',
      address: 'Govee Cloud',
      available: true,
      capabilities: d.capabilities,
      state: {},
      detail: 'Status wird nach dem ersten Befehl angezeigt',
    },
    meta: {
      sku: d.sku,
      device: d.device,
      name: d.name,
      brightnessRange: d.brightnessRange,
      colorTempMin: d.capabilities.colorTempMin,
      colorTempMax: d.capabilities.colorTempMax,
    },
  }));
  return {
    status: {
      provider: 'govee-cloud',
      label,
      ok: true,
      count: devices.length,
      message: devices.length ? `${devices.length} Gerät(e) über die Cloud gefunden.` : 'Keine Geräte im Govee-Konto gefunden.',
    },
    devices,
  };
}

async function control(meta, action, value, ctx) {
  const apiKey = String((ctx && ctx.config && ctx.config.goveeApiKey) || '').trim();
  if (!apiKey) return { ok: false, message: 'Kein Govee-API-Schlüssel hinterlegt.' };
  const sku = String((meta && meta.sku) || '');
  const device = String((meta && meta.device) || '');
  if (!sku || !device) return { ok: false, message: 'Geräteinformationen fehlen.' };

  let capability;
  if (action === 'power') {
    capability = { type: 'devices.capabilities.on_off', instance: 'powerSwitch', value: value ? 1 : 0 };
  } else if (action === 'brightness') {
    const min = meta.brightnessRange && Number.isFinite(meta.brightnessRange.min) ? meta.brightnessRange.min : 1;
    const max = meta.brightnessRange && Number.isFinite(meta.brightnessRange.max) ? meta.brightnessRange.max : 100;
    const pct = Math.max(0, Math.min(100, Number(value)));
    const scaled = min === 0 ? Math.round((pct / 100) * max) : Math.round(min + (pct / 100) * (max - min));
    capability = { type: 'devices.capabilities.range', instance: 'brightness', value: Math.max(0, Math.min(max, scaled)) };
  } else if (action === 'color') {
    const rgb = parseHex(value);
    if (!rgb) return { ok: false, message: 'Ungültige Farbe.' };
    const intVal = ((rgb.r & 255) << 16) | ((rgb.g & 255) << 8) | (rgb.b & 255);
    capability = { type: 'devices.capabilities.color_setting', instance: 'colorRgb', value: intVal };
  } else if (action === 'colorTemp') {
    const min = Number(meta.colorTempMin) || 2000;
    const max = Number(meta.colorTempMax) || 9000;
    const kelvin = Math.max(min, Math.min(max, Math.round(Number(value))));
    capability = { type: 'devices.capabilities.color_setting', instance: 'colorTem', value: kelvin };
  } else {
    return { ok: false, message: 'Unbekannte Aktion.' };
  }

  return scheduleCloud(device, async () => {
    const res = await ctx.request(`${baseFor(ctx)}/device/control`, {
      method: 'POST',
      headers: { 'Govee-API-Key': apiKey },
      body: { requestId: crypto.randomUUID(), payload: { sku, device, capability } },
      timeoutMs: 10000,
    });
    if (!res.ok && !res.text) return { ok: false, message: res.error || 'Govee Cloud nicht erreichbar.' };
    return parseControlResponse(res.ok, res.status, res.text);
  });
}

module.exports = {
  id: 'govee-cloud',
  label: 'Govee Cloud',
  scan,
  control,
  parseDevicesResponse,
  parseControlResponse,
  scheduleCloud,
  _resetRateLimits: () => {
    lastGlobal.at = 0;
    lastPerDevice.clear();
  },
};
