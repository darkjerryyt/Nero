'use strict';
/**
 * Govee LAN-API: UDP-Scan auf 239.255.255.250:4001 (Antworten auf 4002),
 * Steuerung an Port 4003. Kein Konto und kein Govee Desktop nötig.
 */
const dgram = require('dgram');
const os = require('os');
const { normalizeLanHost } = require('../net.cjs');

const DISCOVERY_ADDR = '239.255.255.250';
const DISCOVERY_PORT = 4001;
const LISTEN_PORT = 4002;
const CONTROL_PORT = 4003;
const SCAN_WINDOW_MS = 2500;
const MANUAL_TIMEOUT_MS = 1200;
const KELVIN_MIN = 2000;
const KELVIN_MAX = 9000;

const SCAN_MESSAGE = Buffer.from(
  JSON.stringify({ msg: { cmd: 'scan', data: { account_topic: 'reserve' } } }),
  'utf8',
);

function localIPv4List() {
  const out = [];
  try {
    const ifaces = os.networkInterfaces();
    for (const name of Object.keys(ifaces)) {
      for (const addr of ifaces[name] || []) {
        if (addr && addr.family === 'IPv4' && !addr.internal) out.push(addr.address);
      }
    }
  } catch {
    /* ignore */
  }
  return out;
}

/**
 * Wertet ein Govee-LAN-Scan-Paket aus. Liefert null, wenn es keine Geräteantwort ist.
 * Exportiert für Tests.
 */
function parseScanResponse(raw) {
  let data;
  try {
    data = typeof raw === 'string' ? JSON.parse(raw) : JSON.parse(raw.toString('utf8'));
  } catch {
    return null;
  }
  const msg = data && data.msg;
  if (!msg || msg.cmd !== 'scan' || !msg.data || typeof msg.data !== 'object') return null;
  const d = msg.data;
  if (!d.ip && !d.device) return null;
  return {
    ip: String(d.ip || '').trim(),
    device: String(d.device || '').trim(),
    sku: String(d.sku || '').trim(),
    name: String(d.deviceName || d.name || '').trim(),
    firmware: String(d.wifiVersionSoft || d.wifiVersionHard || d.bleVersionSoft || '').trim(),
  };
}

/**
 * Wertet eine Antwort auf "devStatus" aus. Exportiert für Tests.
 */
function parseDevStatus(raw) {
  let data;
  try {
    data = typeof raw === 'string' ? JSON.parse(raw) : JSON.parse(raw.toString('utf8'));
  } catch {
    return null;
  }
  const msg = data && data.msg;
  if (!msg || msg.cmd !== 'devStatus' || !msg.data || typeof msg.data !== 'object') return null;
  const d = msg.data;
  const state = {};
  if (typeof d.onOff === 'number') state.power = d.onOff !== 0;
  if (typeof d.brightness === 'number' && Number.isFinite(d.brightness)) {
    state.brightness = Math.max(0, Math.min(100, Math.round(d.brightness)));
  }
  if (typeof d.colorTemInKelvin === 'number' && d.colorTemInKelvin > 0) {
    state.colorTempK = Math.round(d.colorTemInKelvin);
  } else if (d.color && typeof d.color === 'object') {
    const r = Number(d.color.r) || 0;
    const g = Number(d.color.g) || 0;
    const b = Number(d.color.b) || 0;
    if (r || g || b) state.color = `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
  }
  return { state, raw: d };
}

function defaultCapabilities() {
  return { power: true, brightness: true, color: true, colorTemp: true, colorTempMin: KELVIN_MIN, colorTempMax: KELVIN_MAX };
}

function publicDevice(id, name, model, address, available, state, detail) {
  return {
    id,
    provider: 'govee-lan',
    providerLabel: 'Govee LAN',
    name,
    model,
    room: '',
    address,
    available,
    capabilities: defaultCapabilities(),
    state,
    detail,
  };
}

function queryDevStatus(host, timeoutMs = MANUAL_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let socket;
    let done = false;
    let timer = null;
    const finish = (state) => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      try {
        socket.close();
      } catch {
        /* ignore */
      }
      resolve(state);
    };
    try {
      socket = dgram.createSocket('udp4');
    } catch {
      resolve(null);
      return;
    }
    const payload = Buffer.from(JSON.stringify({ msg: { cmd: 'devStatus', data: {} } }), 'utf8');
    socket.on('error', () => finish(null));
    socket.on('message', (msg) => {
      const parsed = parseDevStatus(msg);
      if (parsed) finish(parsed.state);
    });
    socket.bind(0, () => {
      try {
        socket.send(payload, CONTROL_PORT, host, (err) => {
          if (err) finish(null);
        });
      } catch {
        finish(null);
      }
    });
    timer = setTimeout(() => finish(null), timeoutMs);
  });
}

function discoverLan() {
  return new Promise((resolve) => {
    const found = new Map();
    let socket;
    let timer = null;
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      if (timer) clearTimeout(timer);
      try {
        socket.close();
      } catch {
        /* ignore */
      }
      resolve([...found.values()]);
    };
    try {
      socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    } catch {
      resolve([]);
      return;
    }
    socket.on('error', () => close());
    socket.on('message', (msg) => {
      const info = parseScanResponse(msg);
      if (!info || !info.ip) return;
      const key = info.device || info.ip;
      if (!found.has(key)) found.set(key, info);
    });
    socket.bind(LISTEN_PORT, () => {
      try {
        socket.setBroadcast(true);
        socket.setMulticastTTL(2);
        for (const addr of localIPv4List()) {
          try {
            socket.addMembership(DISCOVERY_ADDR, addr);
          } catch {
            /* Schnittstelle ohne Multicast ignorieren */
          }
        }
      } catch {
        /* Multicast evtl. nicht möglich; Broadcast trotzdem versuchen */
      }
      const send = (target) => {
        try {
          socket.send(SCAN_MESSAGE, DISCOVERY_PORT, target);
        } catch {
          /* ignore */
        }
      };
      send(DISCOVERY_ADDR);
      send('255.255.255.255');
      setTimeout(() => {
        if (!closed) {
          send(DISCOVERY_ADDR);
          send('255.255.255.255');
        }
      }, 500);
      timer = setTimeout(close, SCAN_WINDOW_MS);
    });
  });
}

async function scan(ctx) {
  const hosts = Array.isArray(ctx.config.goveeLanHosts) ? ctx.config.goveeLanHosts : [];
  const [discovered, manualStates] = await Promise.all([
    discoverLan(),
    Promise.all(
      hosts.map(async (h) => {
        const host = normalizeLanHost(h);
        if (!host) return null;
        return { host, state: await queryDevStatus(host) };
      }),
    ),
  ]);

  const devices = [];
  const seenIps = new Set();
  for (const info of discovered) {
    const id = `govee-lan:${info.device || `ip:${info.ip}`}`;
    const name = info.name || (info.sku ? `Govee ${info.sku}` : `Govee ${info.ip}`);
    const model = [info.sku, info.firmware ? `Firmware ${info.firmware}` : ''].filter(Boolean).join(' · ') || 'Govee LAN';
    devices.push({
      device: publicDevice(id, name, model, info.ip, true, {}, 'Lokal im Netzwerk gefunden (UDP)'),
      meta: { ip: info.ip, device: info.device, sku: info.sku, name },
    });
    seenIps.add(info.ip);
  }
  for (const entry of manualStates) {
    if (!entry || seenIps.has(entry.host)) continue;
    const reachable = !!entry.state;
    devices.push({
      device: publicDevice(
        `govee-lan:ip:${entry.host}`,
        `Govee ${entry.host}`,
        'Govee LAN (manuelle IP)',
        entry.host,
        reachable,
        reachable ? entry.state : {},
        reachable ? 'Manuelle IP, Gerät antwortet' : 'Keine Antwort auf devStatus (Gerät aus, anderes Netz oder falsche IP?)',
      ),
      meta: { ip: entry.host, device: '', sku: '', name: `Govee ${entry.host}` },
    });
    seenIps.add(entry.host);
  }

  const available = devices.filter((d) => d.device.available).length;
  const unreachable = devices.length - available;
  let message;
  if (devices.length === 0) message = 'Keine Govee-Geräte per LAN gefunden (LAN-Steuerung im Gerät aktiviert?).';
  else if (unreachable > 0) message = `${available} gefunden, ${unreachable} manuelle IP ohne Antwort.`;
  else message = `${devices.length} Gerät(e) im LAN gefunden.`;
  return {
    status: { provider: 'govee-lan', label: 'Govee LAN', ok: available > 0, count: available, message },
    devices,
  };
}

function sendCommand(ip, payload) {
  return new Promise((resolve) => {
    let socket;
    try {
      socket = dgram.createSocket('udp4');
    } catch {
      resolve({ ok: false, message: 'UDP-Socket konnte nicht geöffnet werden.' });
      return;
    }
    const buf = Buffer.from(JSON.stringify(payload), 'utf8');
    socket.on('error', (e) => {
      try {
        socket.close();
      } catch {
        /* ignore */
      }
      resolve({ ok: false, message: `UDP-Fehler: ${e.message}` });
    });
    socket.bind(0, () => {
      try {
        socket.send(buf, CONTROL_PORT, ip, (err) => {
          if (err) {
            try {
              socket.close();
            } catch {
              /* ignore */
            }
            resolve({ ok: false, message: `Senden fehlgeschlagen: ${err.message}` });
            return;
          }
          // Zweites Paket 60 ms später: LAN-Geräte bestätigen nicht, daher doppelt senden.
          setTimeout(() => {
            try {
              socket.send(buf, CONTROL_PORT, ip, () => {
                try {
                  socket.close();
                } catch {
                  /* ignore */
                }
                resolve({ ok: true, message: 'Befehl per LAN gesendet (ohne Bestätigung).' });
              });
            } catch (e) {
              try {
                socket.close();
              } catch {
                /* ignore */
              }
              resolve({ ok: false, message: `Senden fehlgeschlagen: ${e.message}` });
            }
          }, 60);
        });
      } catch (e) {
        try {
          socket.close();
        } catch {
          /* ignore */
        }
        resolve({ ok: false, message: `Senden fehlgeschlagen: ${e.message}` });
      }
    });
  });
}

/** Baut das Govee-LAN-Steuerpaket (rein, ohne Socket – für Tests und control()). */
function buildCommand(action, value) {
  if (action === 'power') {
    return { ok: true, payload: { msg: { cmd: 'turn', data: { value: value ? 1 : 0 } } } };
  }
  if (action === 'brightness') {
    const bri = Math.max(0, Math.min(100, Math.round(Number(value))));
    if (!Number.isFinite(bri)) return { ok: false, message: 'Ungültige Helligkeit.' };
    return { ok: true, payload: { msg: { cmd: 'brightness', data: { value: bri } } } };
  }
  if (action === 'color') {
    const { parseHex } = require('../color.cjs');
    const rgb = parseHex(value);
    if (!rgb) return { ok: false, message: 'Ungültige Farbe.' };
    return { ok: true, payload: { msg: { cmd: 'colorwc', data: { color: { r: rgb.r, g: rgb.g, b: rgb.b }, colorTemInKelvin: 0 } } } };
  }
  if (action === 'colorTemp') {
    const k = Number(value);
    if (!Number.isFinite(k)) return { ok: false, message: 'Ungültige Farbtemperatur.' };
    const kelvin = Math.max(KELVIN_MIN, Math.min(KELVIN_MAX, Math.round(k)));
    return { ok: true, payload: { msg: { cmd: 'colorwc', data: { color: { r: 0, g: 0, b: 0 }, colorTemInKelvin: kelvin } } } };
  }
  return { ok: false, message: 'Unbekannte Aktion.' };
}

async function control(meta, action, value) {
  const ip = normalizeLanHost(meta && meta.ip);
  if (!ip) return { ok: false, message: 'Keine IP-Adresse für dieses Gerät gespeichert.' };
  const built = buildCommand(action, value);
  if (!built.ok) return { ok: false, message: built.message };
  return sendCommand(ip, built.payload);
}

module.exports = {
  id: 'govee-lan',
  label: 'Govee LAN',
  scan,
  control,
  buildCommand,
  SCAN_MESSAGE,
  parseScanResponse,
  parseDevStatus,
  KELVIN_MIN,
  KELVIN_MAX,
};
