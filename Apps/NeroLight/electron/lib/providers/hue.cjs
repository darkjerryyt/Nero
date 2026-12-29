'use strict';
/** Philips Hue: lokale Bridge-API v1 (Kopplung über /api, Lichter, Gruppen, SSDP-Suche). */
const dgram = require('dgram');
const os = require('os');
const { normalizeBaseUrl } = require('../net.cjs');
const { parseHex, rgbToHex, rgbToXy, xyToRgb } = require('../color.cjs');

const DEFAULT_CT_MIN_MIRED = 153;
const DEFAULT_CT_MAX_MIRED = 500;

function kelvinFromMired(mired) {
  const m = Number(mired);
  if (!Number.isFinite(m) || m <= 0) return undefined;
  return Math.round(1_000_000 / m);
}

function miredFromKelvin(kelvin) {
  const k = Number(kelvin);
  if (!Number.isFinite(k) || k <= 0) return null;
  return Math.round(1_000_000 / k);
}

/** Wertet eine Hue-Antwort aus, die aus Erfolgs-/Fehlerobjekten besteht. */
function hueResult(response) {
  if (!response) return { ok: false, message: 'Leere Antwort der Hue-Bridge.' };
  if (Array.isArray(response)) {
    const errors = response.filter((r) => r && r.error);
    if (errors.length) {
      const e = errors[0].error;
      const desc = String((e && e.description) || 'Unbekannter Fehler');
      const type = Number(e && e.type);
      if (type === 1 || type === 4 || type === 101) return { ok: false, message: 'Bridge nicht gekoppelt oder Kopplungstaste nicht gedrückt.' };
      if (type === 901) return { ok: false, message: 'Bridge nicht erreichbar.' };
      return { ok: false, message: desc };
    }
    return { ok: true, message: 'Befehl an Hue-Bridge gesendet.' };
  }
  if (typeof response === 'object' && response.error) {
    const e = response.error;
    return { ok: false, message: String((e && e.description) || 'Unbekannter Fehler der Hue-Bridge.') };
  }
  return { ok: true, message: 'Befehl an Hue-Bridge gesendet.' };
}

function lightCapabilities(light) {
  const type = String(light.type || '');
  const ctrl = light.capabilities && typeof light.capabilities === 'object' ? light.capabilities.control || {} : {};
  const caps = {
    power: true,
    brightness: true,
    color: false,
    colorTemp: false,
    colorTempMin: 2000,
    colorTempMax: 6500,
  };
  if (/on\/off/i.test(type) && !/dimmable/i.test(type)) {
    caps.brightness = false;
  }
  if (Array.isArray(ctrl.colorgamut) && ctrl.colorgamut.length) caps.color = true;
  if (ctrl.ct && typeof ctrl.ct === 'object' && Number(ctrl.ct.min) > 0 && Number(ctrl.ct.max) > 0) {
    caps.colorTemp = true;
    caps.colorTempMin = Math.round(1_000_000 / Number(ctrl.ct.max));
    caps.colorTempMax = Math.round(1_000_000 / Number(ctrl.ct.min));
  } else if (/color temperature/i.test(type)) {
    caps.colorTemp = true;
  }
  if (/extended color/i.test(type) && !ctrl.colorgamut) caps.color = true;
  return caps;
}

/** Liest den Zustand eines Hue-Lichts. */
function lightState(light) {
  const s = (light && light.state) || {};
  const state = {};
  if (typeof s.on === 'boolean') state.power = s.on;
  // Erreichbarkeit (s.reachable) wird separat als available geführt; der Zustand bleibt erhalten.
  if (typeof s.bri === 'number' && Number.isFinite(s.bri)) {
    state.brightness = Math.round((Math.max(1, Math.min(254, s.bri)) / 254) * 100);
  }
  const mode = String(s.colormode || '');
  const xy = Array.isArray(s.xy) && s.xy.length >= 2 ? s.xy : null;
  const ct = typeof s.ct === 'number' && s.ct > 0 ? s.ct : null;
  if (mode === 'ct' && ct) {
    state.colorTempK = kelvinFromMired(ct);
  } else if (xy) {
    const rgb = xyToRgb(xy[0], xy[1]);
    state.color = rgbToHex(rgb.r, rgb.g, rgb.b);
  } else if (ct) {
    state.colorTempK = kelvinFromMired(ct);
  } else if (typeof s.hue === 'number' && typeof s.sat === 'number') {
    state.color = hueSatToHex(s.hue, s.sat);
  }
  return state;
}

function hueSatToHex(hue, sat) {
  const h = ((Number(hue) || 0) / 65535) * 6;
  const s = Math.max(0, Math.min(1, (Number(sat) || 0) / 254));
  const v = 1;
  const i = Math.floor(h);
  const f = h - i;
  const p = v * (1 - s);
  const q = v * (1 - f * s);
  const t = v * (1 - (1 - f) * s);
  const table = [
    [v, t, p],
    [q, v, p],
    [p, v, t],
    [p, q, v],
    [t, p, v],
    [v, p, q],
  ][i % 6];
  return rgbToHex(table[0] * 255, table[1] * 255, table[2] * 255);
}

async function bridgeRequest(ctx, base, username, path, options = {}) {
  const url = `${base}/api/${encodeURIComponent(username)}${path}`;
  return ctx.request(url, options);
}

async function scan(ctx) {
  const bridges = Array.isArray(ctx.config.hueBridges) ? ctx.config.hueBridges : [];
  const label = 'Philips Hue';
  if (!bridges.length) {
    return {
      status: { provider: 'hue', label, ok: false, skipped: true, count: 0, message: 'Keine Hue-Bridge hinterlegt.' },
      devices: [],
    };
  }
  const devices = [];
  const errors = [];
  let unpaired = 0;

  await Promise.all(
    bridges.map(async (bridge) => {
      const base = normalizeBaseUrl(bridge && bridge.host);
      const username = String((bridge && bridge.username) || '').trim();
      if (!base) {
        errors.push('Ungültige Bridge-Adresse.');
        return;
      }
      if (!username) {
        unpaired += 1;
        errors.push(`${base.replace(/^https?:\/\//, '')}: nicht gekoppelt`);
        return;
      }
      const lightsRes = await bridgeRequest(ctx, base, username, '/lights', { timeoutMs: 5000, maxBytes: 1_000_000 });
      if (!lightsRes.ok && !lightsRes.text) {
        errors.push(`${base.replace(/^https?:\/\//, '')}: ${lightsRes.error || 'nicht erreichbar'}`);
        return;
      }
      const lightsJson = ctx.parseJson(lightsRes.text);
      if (!lightsRes.ok) {
        errors.push(`${base.replace(/^https?:\/\//, '')}: HTTP ${lightsRes.status}`);
        return;
      }
      if (!lightsJson.ok || !lightsJson.value || typeof lightsJson.value !== 'object') {
        errors.push(`${base.replace(/^https?:\/\//, '')}: ungültige Antwort`);
        return;
      }
      const lightsObj = lightsJson.value;
      if (Array.isArray(lightsObj)) {
        // Fehlerantwort der Bridge (z. B. nicht autorisierter Benutzer).
        const res = hueResult(lightsObj);
        errors.push(`${base.replace(/^https?:\/\//, '')}: ${res.message}`);
        return;
      }

      // Gruppen (Räume) für die Anzeige des Raumnamens, optional.
      const roomByLight = new Map();
      const groupsRes = await bridgeRequest(ctx, base, username, '/groups', { timeoutMs: 4000, maxBytes: 300_000 });
      if (groupsRes.ok) {
        const g = ctx.parseJson(groupsRes.text);
        if (g.ok && g.value && typeof g.value === 'object' && !Array.isArray(g.value)) {
          for (const key of Object.keys(g.value)) {
            const group = g.value[key];
            if (!group || !Array.isArray(group.lights)) continue;
            const room = String(group.name || '').trim();
            const isRoom = ['Room', 'Zone'].includes(String(group.type || ''));
            if (!room || !isRoom) continue;
            for (const id of group.lights) {
              if (!roomByLight.has(String(id))) roomByLight.set(String(id), room);
            }
          }
        }
      }

      for (const lightId of Object.keys(lightsObj)) {
        const light = lightsObj[lightId];
        if (!light || typeof light !== 'object') continue;
        const name = String(light.name || `Hue-Licht ${lightId}`).trim();
        const model = [light.productname || light.modelid, light.manufacturername].filter(Boolean).join(' · ') || 'Philips Hue';
        const available = !(light.state && light.state.reachable === false);
        const caps = lightCapabilities(light);
        const state = lightState(light);
        const ctrl = light.capabilities && light.capabilities.control ? light.capabilities.control : {};
        devices.push({
          device: {
            id: `hue:${base}:${lightId}`,
            provider: 'hue',
            providerLabel: 'Philips Hue',
            name,
            model,
            room: roomByLight.get(String(lightId)) || '',
            address: base.replace(/^https?:\/\//, ''),
            available,
            capabilities: caps,
            state,
            detail: available ? undefined : 'Licht ist laut Bridge nicht erreichbar (Strom getrennt?)',
          },
          meta: {
            base,
            username,
            lightId,
            ctMin: ctrl.ct && Number(ctrl.ct.min) > 0 ? Number(ctrl.ct.min) : DEFAULT_CT_MIN_MIRED,
            ctMax: ctrl.ct && Number(ctrl.ct.max) > 0 ? Number(ctrl.ct.max) : DEFAULT_CT_MAX_MIRED,
          },
        });
      }
    }),
  );

  // Stabile Sortierung nach Raum und Name.
  devices.sort((a, b) => {
    const ra = `${a.device.room} ${a.device.name}`.toLowerCase();
    const rb = `${b.device.room} ${b.device.name}`.toLowerCase();
    return ra.localeCompare(rb, 'de');
  });

  const ok = devices.length > 0;
  let message;
  if (ok) message = `${devices.length} Hue-Licht(er) gefunden${errors.length ? `, Hinweise: ${errors[0]}` : ''}.`;
  else if (errors.length) message = errors[0];
  else message = 'Keine Hue-Lichter gefunden.';
  const allMissing = !ok && unpaired === bridges.length;
  return {
    status: {
      provider: 'hue',
      label,
      ok,
      skipped: allMissing,
      count: devices.length,
      message: allMissing ? 'Bridge noch nicht gekoppelt.' : message,
    },
    devices,
  };
}

async function control(meta, action, value, ctx) {
  const base = normalizeBaseUrl(meta && meta.base);
  const username = String((meta && meta.username) || '');
  const lightId = String((meta && meta.lightId) || '');
  if (!base || !username || !lightId) return { ok: false, message: 'Bridge- oder Lichtdaten fehlen.' };
  let body;
  let nextState = {};
  if (action === 'power') {
    body = { on: !!value };
    nextState = { power: !!value };
  } else if (action === 'brightness') {
    const pct = Math.max(0, Math.min(100, Number(value)));
    const bri = Math.max(1, Math.min(254, Math.round((pct / 100) * 254)));
    body = { on: true, bri };
    nextState = { power: true, brightness: Math.round((bri / 254) * 100) };
  } else if (action === 'color') {
    const rgb = parseHex(value);
    if (!rgb) return { ok: false, message: 'Ungültige Farbe.' };
    body = { on: true, xy: rgbToXy(rgb.r, rgb.g, rgb.b) };
    nextState = { power: true, color: rgb.hex };
  } else if (action === 'colorTemp') {
    const miredRaw = miredFromKelvin(value);
    if (miredRaw === null) return { ok: false, message: 'Ungültige Farbtemperatur.' };
    const ctMin = Number(meta.ctMin) || DEFAULT_CT_MIN_MIRED;
    const ctMax = Number(meta.ctMax) || DEFAULT_CT_MAX_MIRED;
    const ct = Math.max(Math.min(ctMin, ctMax), Math.min(Math.max(ctMin, ctMax), miredRaw));
    body = { on: true, ct };
    nextState = { power: true, colorTempK: kelvinFromMired(ct) };
  } else {
    return { ok: false, message: 'Unbekannte Aktion.' };
  }

  const res = await bridgeRequest(ctx, base, username, `/lights/${encodeURIComponent(lightId)}/state`, {
    method: 'PUT',
    body,
    timeoutMs: 5000,
  });
  if (!res.ok && !res.text) return { ok: false, message: res.error || 'Hue-Bridge nicht erreichbar.' };
  const parsed = ctx.parseJson(res.text);
  if (parsed.ok && parsed.value !== null) {
    const result = hueResult(parsed.value);
    if (!result.ok) return { ok: false, message: result.message };
    return { ok: true, message: result.message, state: nextState };
  }
  if (!res.ok) return { ok: false, message: `Hue-Bridge antwortet mit HTTP ${res.status}.` };
  return { ok: true, message: 'Befehl an Hue-Bridge gesendet.', state: nextState };
}

function parseSsdpResponses(responses) {
  const hosts = new Set();
  for (const raw of responses) {
    const text = String(raw || '');
    const lower = text.toLowerCase();
    if (!/hue-bridgeid|ipbridge|philips hue/i.test(lower)) continue;
    const m = /^location:\s*(\S+)/im.exec(text);
    if (!m) continue;
    try {
      const u = new URL(m[1]);
      if (u.hostname) hosts.add(u.hostname.toLowerCase());
    } catch {
      /* ignorieren */
    }
  }
  return [...hosts].sort();
}

function discoverHue(timeoutMs = 2400) {
  return new Promise((resolve) => {
    const responses = [];
    let socket;
    let closed = false;
    let timer = null;
    const finish = () => {
      if (closed) return;
      closed = true;
      if (timer) clearTimeout(timer);
      try {
        socket.close();
      } catch {
        /* ignore */
      }
      resolve(parseSsdpResponses(responses));
    };
    try {
      socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    } catch {
      resolve([]);
      return;
    }
    socket.on('error', () => finish());
    socket.on('message', (msg) => responses.push(msg.toString('utf8')));
    const query = Buffer.from(
      [
        'M-SEARCH * HTTP/1.1',
        'HOST: 239.255.255.250:1900',
        'MAN: "ssdp:discover"',
        'MX: 2',
        'ST: ssdp:all',
        '',
        '',
      ].join('\r\n'),
      'utf8',
    );
    socket.bind(0, () => {
      try {
        socket.setBroadcast(true);
        socket.setMulticastTTL(2);
        const local = [];
        try {
          const ifaces = os.networkInterfaces();
          for (const name of Object.keys(ifaces)) {
            for (const addr of ifaces[name] || []) {
              if (addr && addr.family === 'IPv4' && !addr.internal) local.push(addr.address);
            }
          }
        } catch {
          /* ignore */
        }
        const send = () => {
          try {
            socket.send(query, 1900, '239.255.255.250');
          } catch {
            /* ignore */
          }
        };
        for (const addr of local) {
          try {
            socket.addMembership('239.255.255.250', addr);
          } catch {
            /* ignore */
          }
        }
        send();
        setTimeout(() => {
          if (!closed) send();
        }, 700);
      } catch {
        /* ignore */
      }
      timer = setTimeout(finish, timeoutMs);
    });
  });
}

async function pair(host, ctx) {
  const base = normalizeBaseUrl(host);
  if (!base) return { ok: false, error: 'Ungültige Bridge-Adresse (z. B. 192.168.1.23).' };
  const res = await ctx.request(`${base}/api`, {
    method: 'POST',
    body: { devicetype: 'nerolight#pc', generateclientkey: true },
    timeoutMs: 9000,
  });
  if (!res.ok && !res.text) return { ok: false, error: res.error || 'Bridge nicht erreichbar.' };
  const parsed = ctx.parseJson(res.text);
  if (!parsed.ok || !Array.isArray(parsed.value)) {
    return { ok: false, error: `Unerwartete Antwort der Bridge (HTTP ${res.status}).` };
  }
  for (const item of parsed.value) {
    if (item && item.success && typeof item.success.username === 'string' && item.success.username) {
      return { ok: true, host: base, username: item.success.username };
    }
    if (item && item.error) {
      const e = item.error;
      const type = Number(e.type);
      const desc = String(e.description || 'Unbekannter Fehler');
      if (type === 101 || /link button/i.test(desc)) {
        return { ok: false, error: 'Kopplungstaste der Bridge wurde nicht gedrückt. Bitte Taste drücken und sofort erneut versuchen.' };
      }
      return { ok: false, error: desc };
    }
  }
  return { ok: false, error: 'Bridge hat keinen API-Benutzer geliefert.' };
}

module.exports = {
  id: 'hue',
  label: 'Philips Hue',
  scan,
  control,
  pair,
  discover: discoverHue,
  parseSsdpResponses,
  hueResult,
  lightCapabilities,
  lightState,
};
