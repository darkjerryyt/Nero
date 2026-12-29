'use strict';
/** Home Assistant REST API: liest light.*-Entitäten und steuert sie über Dienste. */
const { normalizeBaseUrl } = require('../net.cjs');
const { parseHex, rgbToHex, xyToRgb } = require('../color.cjs');

const COLOR_MODES = new Set(['xy', 'rgb', 'rgbw', 'rgbww', 'hs', 'rgbct']);
const TEMP_MODES = new Set(['color_temp', 'color_temp_kelvin']);

function normalizeModes(attrs) {
  const raw = attrs && attrs.supported_color_modes;
  if (!Array.isArray(raw)) return null;
  const out = [];
  for (const item of raw) {
    if (typeof item === 'string') out.push(item);
    else if (item && typeof item === 'object') {
      for (const key of Object.keys(item)) out.push(key);
    }
  }
  return out;
}

function capabilitiesFromAttributes(attrs) {
  const a = attrs && typeof attrs === 'object' ? attrs : {};
  const modes = normalizeModes(a);
  const caps = {
    power: true,
    brightness: true,
    color: false,
    colorTemp: false,
    colorTempMin: 2000,
    colorTempMax: 6500,
  };
  if (modes && modes.length) {
    caps.brightness = modes.some((m) => m !== 'onoff' && m !== 'unknown');
    caps.color = modes.some((m) => COLOR_MODES.has(m));
    caps.colorTemp = modes.some((m) => TEMP_MODES.has(m));
  } else {
    // Ältere Home-Assistant-Versionen ohne supported_color_modes.
    caps.color = Array.isArray(a.rgb_color) || Array.isArray(a.xy_color) || Array.isArray(a.hs_color);
    caps.colorTemp = typeof a.color_temp === 'number' || typeof a.min_mireds === 'number';
  }
  caps.brightness = caps.brightness || caps.color || caps.colorTemp;
  if (!caps.power && !modes) caps.power = true;

  // Einige HA-Versionen liefern die Grenzen innerhalb von supported_color_modes als Objekt.
  let modeMinMired = 0;
  let modeMaxMired = 0;
  if (Array.isArray(a.supported_color_modes)) {
    for (const item of a.supported_color_modes) {
      if (!item || typeof item !== 'object') continue;
      const ct = item.color_temp;
      if (ct && typeof ct === 'object') {
        const lo = Number(ct.min_mireds);
        const hi = Number(ct.max_mireds);
        if (Number.isFinite(lo) && lo > 0 && Number.isFinite(hi) && hi > lo) {
          modeMinMired = lo;
          modeMaxMired = hi;
        }
      }
    }
  }

  const minK = Number(a.min_color_temp_kelvin);
  const maxK = Number(a.max_color_temp_kelvin);
  if (Number.isFinite(minK) && minK > 0 && Number.isFinite(maxK) && maxK > minK) {
    caps.colorTempMin = Math.round(minK);
    caps.colorTempMax = Math.round(maxK);
  } else {
    const minMired = modeMinMired || Number(a.min_mireds);
    const maxMired = modeMaxMired || Number(a.max_mireds);
    if (Number.isFinite(minMired) && minMired > 0 && Number.isFinite(maxMired) && maxMired > minMired) {
      caps.colorTempMin = Math.round(1_000_000 / maxMired);
      caps.colorTempMax = Math.round(1_000_000 / minMired);
    }
  }
  if (caps.colorTempMin < 1000) caps.colorTempMin = 1000;
  if (caps.colorTempMax > 20000) caps.colorTempMax = 20000;
  return caps;
}

function stateFromEntity(entity) {
  const attrs = (entity && entity.attributes) || {};
  const state = {};
  if (typeof entity.state === 'string') state.power = entity.state === 'on';
  if (typeof attrs.brightness === 'number' && Number.isFinite(attrs.brightness)) {
    state.brightness = Math.round((Math.max(0, Math.min(255, attrs.brightness)) / 255) * 100);
  }
  let colorTempK;
  if (typeof attrs.color_temp_kelvin === 'number' && attrs.color_temp_kelvin > 0) {
    colorTempK = Math.round(attrs.color_temp_kelvin);
  } else if (typeof attrs.color_temp === 'number' && attrs.color_temp > 0) {
    colorTempK = Math.round(1_000_000 / attrs.color_temp);
  }
  const rgb = Array.isArray(attrs.rgb_color) && attrs.rgb_color.length >= 3 ? attrs.rgb_color : null;
  const xy = Array.isArray(attrs.xy_color) && attrs.xy_color.length >= 2 ? attrs.xy_color : null;
  if (rgb) {
    state.color = rgbToHex(rgb[0], rgb[1], rgb[2]);
  } else if (xy) {
    const c = xyToRgb(xy[0], xy[1]);
    state.color = rgbToHex(c.r, c.g, c.b);
  }
  const colorMode = String(attrs.color_mode || '');
  if (colorTempK && (!state.color || colorMode === 'color_temp' || colorMode === 'color_temp_kelvin')) {
    state.colorTempK = colorTempK;
  }
  return state;
}

async function scan(ctx) {
  const label = 'Home Assistant';
  const url = normalizeBaseUrl(ctx.config.homeAssistant && ctx.config.homeAssistant.url);
  const token = String((ctx.config.homeAssistant && ctx.config.homeAssistant.token) || '').trim();
  if (!url || !token) {
    return {
      status: {
        provider: 'homeassistant',
        label,
        ok: false,
        skipped: true,
        count: 0,
        message: !url ? 'Keine Home-Assistant-Adresse hinterlegt.' : 'Kein Home-Assistant-Token hinterlegt.',
      },
      devices: [],
    };
  }
  const res = await ctx.request(`${url}/api/states`, {
    headers: { Authorization: `Bearer ${token}` },
    timeoutMs: 10000,
    maxBytes: 6_000_000,
  });
  if (!res.ok && !res.text) {
    return { status: { provider: 'homeassistant', label, ok: false, count: 0, message: res.error || 'Home Assistant nicht erreichbar.' }, devices: [] };
  }
  if (res.status === 401 || res.status === 403) {
    return { status: { provider: 'homeassistant', label, ok: false, count: 0, message: 'Token ungültig oder nicht berechtigt.' }, devices: [] };
  }
  const parsed = ctx.parseJson(res.text);
  if (!res.ok || !parsed.ok || !Array.isArray(parsed.value)) {
    return { status: { provider: 'homeassistant', label, ok: false, count: 0, message: `Home Assistant antwortet mit HTTP ${res.status || 'Fehler'}.` }, devices: [] };
  }
  const devices = [];
  const seen = new Set();
  for (const entity of parsed.value) {
    if (!entity || typeof entity !== 'object') continue;
    const entityId = String(entity.entity_id || '');
    if (!entityId.startsWith('light.') || seen.has(entityId)) continue;
    seen.add(entityId);
    const attrs = entity.attributes && typeof entity.attributes === 'object' ? entity.attributes : {};
    const name = String(attrs.friendly_name || entityId.slice('light.'.length)).trim() || entityId;
    const available = entity.state !== 'unavailable' && entity.state !== 'unknown';
    const caps = capabilitiesFromAttributes(attrs);
    const state = stateFromEntity(entity);
    const detailParts = [];
    if (Array.isArray(attrs.effect_list) && attrs.effect_list.length) detailParts.push(`${attrs.effect_list.length} Effekte`);
    if (attrs.entity_picture) detailParts.push('Entitätsbild vorhanden');
    devices.push({
      device: {
        id: `homeassistant:${entityId}`,
        provider: 'homeassistant',
        providerLabel: 'Home Assistant',
        name,
        model: entityId,
        room: '',
        address: url.replace(/^https?:\/\//, ''),
        available,
        capabilities: caps,
        state,
        detail: available ? detailParts.join(' · ') || undefined : 'In Home Assistant als nicht verfügbar gemeldet',
      },
      meta: { entityId, url, token },
    });
  }
  devices.sort((a, b) => a.device.name.localeCompare(b.device.name, 'de'));
  return {
    status: {
      provider: 'homeassistant',
      label,
      ok: true,
      count: devices.filter((d) => d.device.available).length,
      message: devices.length ? `${devices.length} Licht-Entität(en) aus Home Assistant.` : 'Keine light.*-Entitäten in Home Assistant gefunden.',
    },
    devices,
  };
}

async function control(meta, action, value, ctx) {
  const url = normalizeBaseUrl(meta && meta.url);
  const token = String((meta && meta.token) || '');
  const entityId = String((meta && meta.entityId) || '');
  if (!url || !token || !entityId) return { ok: false, message: 'Home-Assistant-Zugangsdaten fehlen.' };
  let service;
  let body;
  let nextState = {};
  if (action === 'power') {
    service = value ? 'turn_on' : 'turn_off';
    body = { entity_id: entityId };
    nextState = { power: !!value };
  } else if (action === 'brightness') {
    const pct = Math.max(0, Math.min(100, Math.round(Number(value))));
    service = 'turn_on';
    body = { entity_id: entityId, brightness_pct: Math.max(1, pct) };
    nextState = { power: true, brightness: pct };
  } else if (action === 'color') {
    const rgb = parseHex(value);
    if (!rgb) return { ok: false, message: 'Ungültige Farbe.' };
    service = 'turn_on';
    body = { entity_id: entityId, rgb_color: [rgb.r, rgb.g, rgb.b] };
    nextState = { power: true, color: rgb.hex };
  } else if (action === 'colorTemp') {
    const kelvin = Math.round(Number(value));
    if (!Number.isFinite(kelvin)) return { ok: false, message: 'Ungültige Farbtemperatur.' };
    service = 'turn_on';
    body = { entity_id: entityId, color_temp_kelvin: kelvin };
    nextState = { power: true, colorTempK: kelvin };
  } else {
    return { ok: false, message: 'Unbekannte Aktion.' };
  }

  const res = await ctx.request(`${url}/api/services/light/${service}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body,
    timeoutMs: 7000,
  });
  if (!res.ok && !res.text) return { ok: false, message: res.error || 'Home Assistant nicht erreichbar.' };
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) return { ok: false, message: 'Token ungültig oder nicht berechtigt.' };
    if (res.status === 400) return { ok: false, message: 'Home Assistant hat den Befehl abgelehnt (Entität oder Wert nicht unterstützt).' };
    return { ok: false, message: `Home Assistant antwortet mit HTTP ${res.status}.` };
  }
  return { ok: true, message: 'Befehl an Home Assistant gesendet.', state: nextState };
}

module.exports = {
  id: 'homeassistant',
  label: 'Home Assistant',
  scan,
  control,
  capabilitiesFromAttributes,
  stateFromEntity,
};
