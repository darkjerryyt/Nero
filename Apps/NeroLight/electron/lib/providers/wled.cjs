'use strict';
/** WLED: lokale JSON-API (/json/info, /json/state). Farbtemperatur wird als RGB-Näherung gesendet. */
const { normalizeBaseUrl } = require('../net.cjs');
const { parseHex, rgbToHex, kelvinToRgb } = require('../color.cjs');

function stateFromWled(body) {
  if (!body || typeof body !== 'object') return {};
  const state = {};
  if (typeof body.on === 'boolean') state.power = body.on;
  if (typeof body.bri === 'number' && Number.isFinite(body.bri)) {
    state.brightness = Math.round((Math.max(0, Math.min(255, body.bri)) / 255) * 100);
  }
  const seg = Array.isArray(body.seg) && body.seg.length ? body.seg[0] : null;
  const col = seg && Array.isArray(seg.col) && Array.isArray(seg.col[0]) ? seg.col[0] : null;
  if (col && col.length >= 3) {
    const r = Math.max(0, Math.min(255, Math.round(Number(col[0]) || 0)));
    const g = Math.max(0, Math.min(255, Math.round(Number(col[1]) || 0)));
    const b = Math.max(0, Math.min(255, Math.round(Number(col[2]) || 0)));
    state.color = rgbToHex(r, g, b);
  }
  return state;
}

function segmentIds(body) {
  if (body && Array.isArray(body.seg) && body.seg.length) {
    const ids = body.seg.map((s, i) => (s && Number.isFinite(Number(s.id)) ? Number(s.id) : i));
    return [...new Set(ids)];
  }
  return [0];
}

function colorSegments(ids, r, g, b) {
  return ids.map((id) => ({ id, col: [[r, g, b], [r, g, b], [r, g, b]] }));
}

function capabilitiesFor() {
  return { power: true, brightness: true, color: true, colorTemp: true, colorTempMin: 2000, colorTempMax: 6500 };
}

async function scan(ctx) {
  const hosts = Array.isArray(ctx.config.wledHosts) ? ctx.config.wledHosts : [];
  const label = 'WLED';
  if (!hosts.length) {
    return {
      status: { provider: 'wled', label, ok: false, skipped: true, count: 0, message: 'Keine WLED-Hosts hinterlegt.' },
      devices: [],
    };
  }
  const results = await Promise.all(
    hosts.map(async (rawHost) => {
      const base = normalizeBaseUrl(rawHost);
      if (!base) return { error: `Ungültige Adresse: ${rawHost}` };
      const infoRes = await ctx.request(`${base}/json/info`, { timeoutMs: 4500, maxBytes: 200_000 });
      if (!infoRes.ok) return { error: infoRes.error || `HTTP ${infoRes.status}`, base };
      const infoJson = ctx.parseJson(infoRes.text);
      const info = infoJson.ok && infoJson.value && typeof infoJson.value === 'object' ? infoJson.value : null;
      if (!info) return { error: 'Keine gültige WLED-Antwort (/json/info).', base };
      const stateRes = await ctx.request(`${base}/json/state`, { timeoutMs: 4500, maxBytes: 400_000 });
      const stateJson = stateRes.ok ? ctx.parseJson(stateRes.text) : { ok: false, value: null };
      const rawState = stateJson.ok && stateJson.value && typeof stateJson.value === 'object' ? stateJson.value : null;
      const state = stateFromWled(rawState);
      const name = String(info.name || '').trim() || `WLED ${base.replace(/^https?:\/\//, '')}`;
      const ledCount = info.leds && Number.isFinite(Number(info.leds.count)) ? Number(info.leds.count) : null;
      const modelParts = ['WLED'];
      const version = String(info.ver || '').trim();
      if (version) modelParts.push(version);
      if (ledCount) modelParts.push(`${ledCount} LEDs`);
      const detailParts = [];
      if (info.brand) detailParts.push(String(info.brand));
      if (info.product) detailParts.push(String(info.product));
      if (info.arch) detailParts.push(String(info.arch));
      return {
        base,
        device: {
          id: `wled:${base}`,
          provider: 'wled',
          providerLabel: 'WLED',
          name,
          model: modelParts.join(' · '),
          room: '',
          address: base.replace(/^https?:\/\//, ''),
          available: true,
          capabilities: capabilitiesFor(),
          state,
          detail: detailParts.join(' · ') || undefined,
        },
        meta: { base, segments: segmentIds(rawState) },
      };
    }),
  );

  const devices = [];
  const errors = [];
  for (const r of results) {
    if (r.device) {
      devices.push({ device: r.device, meta: r.meta });
    } else if (r.error) {
      errors.push(r.base ? `${r.base.replace(/^https?:\/\//, '')}: ${r.error}` : r.error);
    }
  }
  const ok = devices.length > 0;
  const message = ok
    ? `${devices.length} WLED-Gerät(e) erreichbar${errors.length ? `, ${errors.length} nicht erreichbar (${errors[0]})` : ''}.`
    : errors.length
      ? `Kein WLED erreichbar: ${errors[0]}`
      : 'Keine WLED-Geräte gefunden.';
  return { status: { provider: 'wled', label, ok, count: devices.length, message }, devices };
}

async function control(meta, action, value, ctx) {
  const base = normalizeBaseUrl(meta && meta.base);
  if (!base) return { ok: false, message: 'Ungültige WLED-Adresse.' };
  let body;
  let nextState = {};
  if (action === 'power') {
    body = { on: !!value };
    nextState = { power: !!value };
  } else if (action === 'brightness') {
    const pct = Math.max(0, Math.min(100, Math.round(Number(value))));
    body = { on: true, bri: Math.round((pct / 100) * 255) };
    nextState = { power: true, brightness: pct };
  } else if (action === 'color') {
    const rgb = parseHex(value);
    if (!rgb) return { ok: false, message: 'Ungültige Farbe.' };
    const segs = Array.isArray(meta.segments) && meta.segments.length ? meta.segments : [0];
    body = { on: true, seg: colorSegments(segs, rgb.r, rgb.g, rgb.b) };
    nextState = { power: true, color: rgb.hex };
  } else if (action === 'colorTemp') {
    const kelvin = Math.max(2000, Math.min(6500, Math.round(Number(value))));
    const rgb = kelvinToRgb(kelvin);
    const segs = Array.isArray(meta.segments) && meta.segments.length ? meta.segments : [0];
    body = { on: true, seg: colorSegments(segs, rgb.r, rgb.g, rgb.b) };
    nextState = { power: true, color: rgbToHex(rgb.r, rgb.g, rgb.b), colorTempK: kelvin };
  } else {
    return { ok: false, message: 'Unbekannte Aktion.' };
  }

  const res = await ctx.request(`${base}/json/state`, { method: 'POST', body, timeoutMs: 5000, maxBytes: 400_000 });
  if (!res.ok && !res.text) return { ok: false, message: res.error || 'WLED nicht erreichbar.' };
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) return { ok: false, message: 'WLED verlangt Zugangsdaten (nicht unterstützt).' };
    return { ok: false, message: `WLED antwortet mit HTTP ${res.status}.` };
  }
  let state = nextState;
  const parsed = ctx.parseJson(res.text);
  if (parsed.ok && parsed.value && typeof parsed.value === 'object') {
    const fresh = stateFromWled(parsed.value);
    state = { ...nextState, ...fresh };
    if (fresh.power === false) {
      delete state.colorTempK;
    }
    if (fresh.power === false && action === 'power') {
      state = { ...fresh, power: false };
    }
  }
  return { ok: true, message: 'WLED-Befehl gesendet.', state };
}

module.exports = { id: 'wled', label: 'WLED', scan, control, stateFromWled, segmentIds, colorSegments };
