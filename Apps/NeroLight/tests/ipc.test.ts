import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const require = createRequire(import.meta.url);

let tmp = '';
let handlers: Map<string, (ev: unknown, payload: unknown) => unknown>;
let call: (name: string, payload?: unknown) => Promise<any>;
const servers: http.Server[] = [];

async function startServer(handler: http.RequestListener): Promise<string> {
  const server = http.createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  return `127.0.0.1:${addr.port}`;
}

function readBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      try {
        resolve(text ? JSON.parse(text) : null);
      } catch {
        resolve(text);
      }
    });
  });
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(text);
}

async function makeWledServer(): Promise<{ host: () => string; requests: any[] }> {
  const requests: any[] = [];
  let state: any = { on: true, bri: 128, seg: [{ id: 0, col: [[255, 0, 0], [0, 0, 0], [0, 0, 0]] }, { id: 1, col: [[0, 0, 255], [0, 0, 0], [0, 0, 0]] }] };
  let host = '';
  host = await startServer((req, res) => {
    if (req.method === 'GET' && req.url === '/json/info') {
      sendJson(res, 200, { name: 'Wohnzimmer Strip', ver: '0.14.0', leds: { count: 60 }, brand: 'WLED', product: 'ESP32' });
      return;
    }
    if (req.method === 'GET' && req.url === '/json/state') {
      sendJson(res, 200, state);
      return;
    }
    if (req.method === 'POST' && req.url === '/json/state') {
      readBody(req).then((body) => {
        requests.push(body);
        state = { ...state, ...body };
        if (body.seg) {
          state.seg = body.seg.map((s: any) => ({ ...s }));
        }
        sendJson(res, 200, state);
      });
      return;
    }
    sendJson(res, 404, { error: 'not found' });
  });
  return { host: () => host, requests };
}

async function makeHueServer(opts: { press?: boolean } = {}): Promise<{ host: () => string; puts: any[]; pairRequests: any[]; lightsRequests: any[]; setPress: (v: boolean) => void }> {
  let press = opts.press !== false;
  const puts: any[] = [];
  const pairRequests: any[] = [];
  const lightsRequests: any[] = [];
  let host = '';
  const lights = {
    '1': {
      name: 'Deckenlampe',
      type: 'Extended color light',
      modelid: 'LCT015',
      productname: 'Hue color lamp',
      manufacturername: 'Signify Netherlands B.V.',
      state: { on: true, bri: 254, reachable: true, colormode: 'xy', xy: [0.3, 0.3] },
      capabilities: { control: { colorgamut: [[0.7, 0.3], [0.17, 0.7], [0.15, 0.06]], ct: { min: 153, max: 500 } } },
    },
    '2': {
      name: 'Flur',
      type: 'Dimmable light',
      modelid: 'LWA001',
      state: { on: false, bri: 1, reachable: false },
      capabilities: { control: {} },
    },
  };
  host = await startServer((req, res) => {
    const url = req.url || '';
    if (req.method === 'POST' && url === '/api') {
      readBody(req).then((body) => {
        pairRequests.push(body);
        if (press) {
          press = false; // Hue erlaubt nur eine erfolgreiche Kopplung pro Tastendruck
          sendJson(res, 200, [{ success: { username: 'testuser', clientkey: 'key' } }]);
        } else {
          sendJson(res, 200, [{ error: { type: 101, address: '', description: 'link button not pressed' } }]);
        }
      });
      return;
    }
    if (url === '/api/testuser/lights' && req.method === 'GET') {
      lightsRequests.push(url);
      sendJson(res, 200, lights);
      return;
    }
    if (url === '/api/testuser/groups' && req.method === 'GET') {
      sendJson(res, 200, {
        '1': { name: 'Wohnzimmer', type: 'Room', lights: ['1', '2'] },
        '2': { name: 'Alle Lichter', type: 'LightGroup', lights: ['1', '2'] },
      });
      return;
    }
    const m = /^\/api\/testuser\/lights\/(\d+)\/state$/.exec(url);
    if (m && req.method === 'PUT') {
      readBody(req).then((body) => {
        puts.push({ id: m[1], body });
        sendJson(res, 200, [{ success: { [`/lights/${m[1]}/state`]: body } }]);
      });
      return;
    }
    if (url.includes('/api/falsch/')) {
      sendJson(res, 200, [{ error: { type: 1, address: '/', description: 'unauthorized user' } }]);
      return;
    }
    sendJson(res, 404, [{ error: { type: 3, address: url, description: 'resource not available' } }]);
  });
  return {
    host: () => host,
    puts,
    pairRequests,
    lightsRequests,
    setPress: (v: boolean) => {
      press = v;
    },
  };
}

async function makeHaServer(token = 'geheim-token'): Promise<{ host: () => string; calls: any[]; statesRequests: { auth: string | undefined }[] }> {
  const calls: any[] = [];
  const statesRequests: { auth: string | undefined }[] = [];
  let host = '';
  host = await startServer((req, res) => {
    const url = req.url || '';
    if (req.headers.authorization !== `Bearer ${token}`) {
      sendJson(res, 401, { message: 'Unauthorized' });
      return;
    }
    if (req.method === 'GET' && url === '/api/states') {
      statesRequests.push({ auth: req.headers.authorization });
      sendJson(res, 200, [
        {
          entity_id: 'light.wohnzimmer',
          state: 'on',
          attributes: {
            friendly_name: 'Wohnzimmerlicht',
            supported_color_modes: ['color_temp', 'xy'],
            min_color_temp_kelvin: 2000,
            max_color_temp_kelvin: 6500,
            brightness: 128,
            color_mode: 'color_temp',
            color_temp_kelvin: 3000,
          },
        },
        {
          entity_id: 'light.flur',
          state: 'on',
          attributes: { friendly_name: 'Flur', supported_color_modes: ['brightness'], brightness: 255 },
        },
        {
          entity_id: 'light.defekt',
          state: 'unavailable',
          attributes: { friendly_name: 'Defekt', supported_color_modes: ['onoff'] },
        },
        { entity_id: 'switch.steckdose', state: 'on', attributes: { friendly_name: 'Steckdose' } },
      ]);
      return;
    }
    if (req.method === 'POST' && /^\/api\/services\/light\/(turn_on|turn_off)$/.test(url)) {
      readBody(req).then((body) => {
        calls.push({ url, body });
        sendJson(res, 200, []);
      });
      return;
    }
    sendJson(res, 404, { message: 'not found' });
  });
  return { host: () => host, calls, statesRequests };
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nerolight-ipc-'));
  handlers = new Map();
  delete require.cache[require.resolve('../electron/ipc.cjs')];
  const ipc = require('../electron/ipc.cjs');
  ipc.registerLightIpc({
    ipcMain: { handle: (ch: string, fn: (ev: unknown, payload: unknown) => unknown) => handlers.set(ch, fn) },
    app: { getVersion: () => '1.0.0' },
    dataDir: () => tmp,
  });
  call = async (name: string, payload?: unknown) => {
    const fn = handlers.get(`nero:light:${name}`);
    if (!fn) throw new Error(`Kanal fehlt: nero:light:${name}`);
    return fn({}, payload);
  };
});

afterEach(async () => {
  for (const s of servers.splice(0)) {
    await new Promise<void>((resolve) => s.close(() => resolve()));
  }
  try {
    fs.rmSync(tmp, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
});

describe('NeroLight IPC – Basis', () => {
  it('liefert Info und Standardkonfiguration', async () => {
    const info = await call('info');
    expect(info).toMatchObject({ appId: 'app.nero.light', productName: 'NeroLight', version: '1.0.0' });
    const cfg = await call('config-get');
    expect(cfg.ok).toBe(true);
    expect(cfg.config).toMatchObject({
      goveeApiKey: '',
      goveeLanHosts: [],
      wledHosts: [],
      hueBridges: [],
      homeAssistant: { url: '', token: '' },
      selectedDevices: [],
      screen: { displayId: '', mode: 'average', intervalMs: 250 },
    });
  });

  it('speichert Einstellungen normalisiert und lädt sie wieder', async () => {
    const res = await call('config-set', {
      goveeApiKey: '  abc  ',
      goveeLanHosts: ['192.168.1.5'],
      wledHosts: ['192.168.1.50', 'ftp://verboten', 'http://user:pw@verboten'],
      homeAssistant: { url: 'http://ha.local:8123', token: 'tok' },
      selectedDevices: ['wled:http://192.168.1.50', 'wled:http://192.168.1.50'],
      hacker: 'feld',
    });
    expect(res.ok).toBe(true);
    expect(res.config.goveeApiKey).toBe('abc');
    expect(res.config.wledHosts).toEqual(['http://192.168.1.50']);
    expect(res.config.hacker).toBeUndefined();
    expect(res.config.selectedDevices).toEqual(['wled:http://192.168.1.50']);
    const file = path.join(tmp, 'NeroLight', 'config.json');
    expect(fs.existsSync(file)).toBe(true);
    const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(onDisk.homeAssistant).toEqual({ url: 'http://ha.local:8123', token: 'tok' });

    // Teil-Update überschreibt andere Felder nicht
    const res2 = await call('config-set', { homeAssistant: { token: 'neu' } });
    expect(res2.config.homeAssistant).toEqual({ url: 'http://ha.local:8123', token: 'neu' });
    expect(res2.config.goveeApiKey).toBe('abc');
    expect(res2.config.wledHosts).toEqual(['http://192.168.1.50']);
  });

  it('behandelt leere Scan-Auswahl und unbekannte Aktionen sauber', async () => {
    const empty = await call('scan', { providers: [] });
    expect(empty).toMatchObject({ ok: true, devices: [], providers: [], total: 0 });
    const unknown = await call('control', { ids: ['gibt-es-nicht'], action: 'power', value: true });
    expect(unknown.ok).toBe(false);
    expect(unknown.results[0]).toMatchObject({ ok: false, id: 'gibt-es-nicht' });
    expect((await call('control', { ids: ['x'], action: 'quatsch', value: 1 })).ok).toBe(false);
    expect((await call('control', { ids: [], action: 'power', value: true })).ok).toBe(false);
    expect((await call('control', { ids: ['x'], action: 'power', value: 'ja' })).ok).toBe(false);
    expect((await call('control', { ids: ['x'], action: 'brightness', value: 120 })).ok).toBe(false);
    expect((await call('control', { ids: ['x'], action: 'color', value: 'rot' })).ok).toBe(false);
    expect((await call('control', { ids: ['x'], action: 'colorTemp', value: 500 })).ok).toBe(false);
  });

  it('meldet nicht konfigurierte Quellen als übersprungen', async () => {
    const res = await call('scan', { providers: ['govee-cloud', 'wled', 'hue', 'homeassistant'] });
    expect(res.ok).toBe(true);
    expect(res.devices).toEqual([]);
    const byId: Record<string, any> = {};
    for (const s of res.providers) byId[s.provider] = s;
    expect(byId['govee-cloud']).toMatchObject({ skipped: true, count: 0 });
    expect(byId.wled).toMatchObject({ skipped: true, count: 0 });
    expect(byId.hue).toMatchObject({ skipped: true, count: 0 });
    expect(byId.homeassistant).toMatchObject({ skipped: true, count: 0 });
    expect(res.providers.map((s: any) => s.provider)).toEqual(['govee-cloud', 'wled', 'hue', 'homeassistant']);
  });
});

describe('NeroLight IPC – WLED', () => {
  it('findet, liest und steuert einen WLED-Controller', async () => {
    const srv = await makeWledServer();
    const res0 = await call('config-set', { wledHosts: [srv.host()] });
    expect(res0.ok).toBe(true);

    const scan = await call('scan', { providers: ['wled'] });
    expect(scan.ok).toBe(true);
    expect(scan.devices).toHaveLength(1);
    const d = scan.devices[0];
    expect(d).toMatchObject({
      id: `wled:http://${srv.host()}`,
      provider: 'wled',
      name: 'Wohnzimmer Strip',
      available: true,
      state: { power: true, brightness: 50, color: '#FF0000' },
    });
    expect(d.model).toContain('WLED');
    expect(d.model).toContain('60 LEDs');

    const on = await call('control', { ids: [d.id], action: 'brightness', value: 75 });
    expect(on.ok).toBe(true);
    expect(srv.requests[0]).toMatchObject({ on: true, bri: 191 });
    expect(on.results[0].state.brightness).toBe(75);

    const col = await call('control', { ids: [d.id], action: 'color', value: '#00ff00' });
    expect(col.ok).toBe(true);
    const colorReq = srv.requests[1];
    expect(colorReq.seg).toEqual([
      { id: 0, col: [[0, 255, 0], [0, 255, 0], [0, 255, 0]] },
      { id: 1, col: [[0, 255, 0], [0, 255, 0], [0, 255, 0]] },
    ]);
    expect(col.results[0].state.color).toBe('#00FF00');

    const temp = await call('control', { ids: [d.id], action: 'colorTemp', value: 4000 });
    expect(temp.ok).toBe(true);
    expect(temp.results[0].state.colorTempK).toBe(4000);
    const tempReq = srv.requests[2];
    expect(tempReq.seg[0].col[0][0]).toBe(255);
    expect(tempReq.seg[0].col[0][2]).toBeGreaterThan(150);

    const off = await call('control', { ids: [d.id], action: 'power', value: false });
    expect(off.ok).toBe(true);
    expect(srv.requests[3]).toEqual({ on: false });
    expect(off.results[0].state.power).toBe(false);

    // Nach erneutem Scan ist der Zustand wieder der Gerätezustand
    const scan2 = await call('scan', { providers: ['wled'] });
    expect(scan2.devices[0].state.power).toBe(false);
  });

  it('meldet nicht erreichbare WLED-Hosts ehrlich', async () => {
    const closed = await startServer((_req, res) => res.end(''));
    // Server sofort schließen, damit der Port abgelehnt wird
    await new Promise<void>((resolve) => servers.pop()!.close(() => resolve()));
    await call('config-set', { wledHosts: [closed, 'kein gueltiger host!!'] });
    const scan = await call('scan', { providers: ['wled'] });
    expect(scan.ok).toBe(true);
    expect(scan.devices).toHaveLength(0);
    expect(scan.providers[0].ok).toBe(false);
    expect(scan.providers[0].message).toMatch(/WLED/);
  });
});

describe('NeroLight IPC – Philips Hue', () => {
  it('koppelt eine Bridge und steuert Hue-Lichter', async () => {
    const srv = await makeHueServer();
    const host = srv.host();

    // Ohne Tastendruck: klare Fehlermeldung
    srv.setPress(false);
    const failed = await call('hue-pair', { host });
    expect(failed.ok).toBe(false);
    expect(failed.error).toMatch(/Kopplungstaste/);
    expect((await call('config-get')).config.hueBridges).toEqual([]);

    // Mit Tastendruck: koppeln
    srv.setPress(true);
    const paired = await call('hue-pair', { host: `http://${host}/` });
    expect(paired.ok).toBe(true);
    expect(paired.username).toBe('testuser');
    expect(paired.config.hueBridges).toEqual([{ host: `http://${host}`, username: 'testuser' }]);
    expect(srv.pairRequests[0]).toMatchObject({ devicetype: expect.stringMatching(/^nerolight#/), generateclientkey: true });

    // Ungültige Adresse
    const bad = await call('hue-pair', { host: 'ftp://boese' });
    expect(bad.ok).toBe(false);

    const scan = await call('scan', { providers: ['hue'] });
    expect(scan.ok).toBe(true);
    expect(scan.devices).toHaveLength(2);
    const lamp = scan.devices.find((d: any) => d.id.endsWith(':1'));
    const flur = scan.devices.find((d: any) => d.id.endsWith(':2'));
    expect(lamp).toMatchObject({
      id: `hue:http://${host}:1`,
      provider: 'hue',
      name: 'Deckenlampe',
      room: 'Wohnzimmer',
      available: true,
      capabilities: { power: true, brightness: true, color: true, colorTemp: true, colorTempMin: 2000 },
    });
    expect(lamp.state).toMatchObject({ power: true, brightness: 100 });
    expect(lamp.state.color).toMatch(/^#[0-9A-F]{6}$/);
    expect(flur).toMatchObject({ name: 'Flur', available: false, capabilities: { color: false, colorTemp: false, brightness: true } });
    expect(flur.detail).toMatch(/nicht erreichbar/i);

    const color = await call('control', { ids: [lamp.id], action: 'color', value: '#FF0000' });
    expect(color.ok).toBe(true);
    expect(srv.puts[0].body.on).toBe(true);
    expect(srv.puts[0].body.xy[0]).toBeCloseTo(0.7006, 3);
    expect(srv.puts[0].body.xy[1]).toBeCloseTo(0.2993, 3);
    expect(color.results[0].state.color).toBe('#FF0000');

    const temp = await call('control', { ids: [lamp.id], action: 'colorTemp', value: 2700 });
    expect(temp.ok).toBe(true);
    expect(srv.puts[1].body).toEqual({ on: true, ct: 370 });
    expect(temp.results[0].state.colorTempK).toBe(2703);

    const dim = await call('control', { ids: [lamp.id], action: 'brightness', value: 50 });
    expect(dim.ok).toBe(true);
    expect(srv.puts[2].body).toEqual({ on: true, bri: 127 });

    const off = await call('control', { ids: [lamp.id], action: 'power', value: false });
    expect(off.ok).toBe(true);
    expect(srv.puts[3].body).toEqual({ on: false });

    // Nicht erreichbares Licht wird abgelehnt
    const un = await call('control', { ids: [flur.id], action: 'power', value: true });
    expect(un.ok).toBe(false);
    expect(un.results[0].message).toMatch(/nicht erreichbar/i);

    // Farbe wird vom Hue-Provider nicht unterstützt (nur Helligkeit) → sauberer Fehler
    const badColor = await call('control', { ids: [flur.id], action: 'color', value: '#FF0000' });
    expect(badColor.ok).toBe(false);
  });

  it('meldet ungültige Hue-Zugangsdaten als Hinweis', async () => {
    const srv = await makeHueServer();
    const host = srv.host();
    await call('config-set', { hueBridges: [{ host, username: 'falsch' }] });
    const scan = await call('scan', { providers: ['hue'] });
    expect(scan.devices).toHaveLength(0);
    expect(scan.providers[0].ok).toBe(false);
    expect(scan.providers[0].message).toMatch(/HTTP 404|nicht gekoppelt|ungültig/i);
  });
});

describe('NeroLight IPC – Home Assistant', () => {
  it('übernimmt light.*-Entitäten und steuert sie über Dienste', async () => {
    const srv = await makeHaServer('geheim-token');
    const host = srv.host();
    const saved = await call('config-set', { homeAssistant: { url: `http://${host}`, token: 'geheim-token' } });
    expect(saved.ok).toBe(true);

    const scan = await call('scan', { providers: ['homeassistant'] });
    expect(scan.ok).toBe(true);
    expect(scan.devices).toHaveLength(3);
    expect(scan.devices.some((d: any) => d.id === 'homeassistant:switch.steckdose')).toBe(false);
    const wz = scan.devices.find((d: any) => d.id === 'homeassistant:light.wohnzimmer');
    const flur = scan.devices.find((d: any) => d.id === 'homeassistant:light.flur');
    const defekt = scan.devices.find((d: any) => d.id === 'homeassistant:light.defekt');
    expect(wz).toMatchObject({
      name: 'Wohnzimmerlicht',
      provider: 'homeassistant',
      available: true,
      capabilities: { power: true, brightness: true, color: true, colorTemp: true, colorTempMin: 2000, colorTempMax: 6500 },
    });
    expect(wz.state).toMatchObject({ power: true, brightness: 50, colorTempK: 3000 });
    expect(flur.capabilities).toMatchObject({ power: true, brightness: true, color: false, colorTemp: false });
    expect(defekt.available).toBe(false);
    expect(srv.statesRequests[0].auth).toBe('Bearer geheim-token');

    const on = await call('control', { ids: [wz.id], action: 'brightness', value: 40 });
    expect(on.ok).toBe(true);
    expect(srv.calls[0]).toEqual({ url: '/api/services/light/turn_on', body: { entity_id: 'light.wohnzimmer', brightness_pct: 40 } });
    expect(on.results[0].state.brightness).toBe(40);

    const col = await call('control', { ids: [wz.id], action: 'color', value: '#3366CC' });
    expect(col.ok).toBe(true);
    expect(srv.calls[1]).toEqual({ url: '/api/services/light/turn_on', body: { entity_id: 'light.wohnzimmer', rgb_color: [51, 102, 204] } });

    const temp = await call('control', { ids: [wz.id], action: 'colorTemp', value: 4500 });
    expect(temp.ok).toBe(true);
    expect(srv.calls[2]).toEqual({ url: '/api/services/light/turn_on', body: { entity_id: 'light.wohnzimmer', color_temp_kelvin: 4500 } });

    const off = await call('control', { ids: [flur.id, wz.id], action: 'power', value: false });
    expect(off.ok).toBe(true);
    expect(srv.calls.slice(3).map((c) => c.body)).toEqual(
      expect.arrayContaining([
        { entity_id: 'light.wohnzimmer' },
        { entity_id: 'light.flur' },
      ]),
    );
    expect(srv.calls.slice(3).every((c) => c.url === '/api/services/light/turn_off')).toBe(true);

    const un = await call('control', { ids: [defekt.id], action: 'power', value: true });
    expect(un.ok).toBe(false);
  });

  it('meldet ungültigen Home-Assistant-Token', async () => {
    const srv = await makeHaServer('richtig');
    const host = srv.host();
    await call('config-set', { homeAssistant: { url: `http://${host}`, token: 'falsch' } });
    const scan = await call('scan', { providers: ['homeassistant'] });
    expect(scan.devices).toHaveLength(0);
    expect(scan.providers[0].ok).toBe(false);
    expect(scan.providers[0].message).toMatch(/Token ungültig/i);
  });
});
