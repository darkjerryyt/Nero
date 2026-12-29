import { describe, it, expect, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { colorDistance, hexToRgb, kelvinToHex, kelvinToRgb, normalizeHex, rgbToHex } from '../src/core/color';
import {
  pruneScreenSyncMemory,
  recordScreenSync,
  screenSyncTargets,
  type ScreenSyncMemory,
} from '../src/core/sync';
import {
  SCENES,
  capabilityLabels,
  clampKelvin,
  filterDevices,
  providerCounts,
  selectedDevices,
  stateSummary,
  supportsAction,
  targetIdsForAction,
} from '../src/core/light';
import type { LightCapabilities, LightDevice } from '../src/core/types';

const require = createRequire(import.meta.url);
const colorLib = require('../electron/lib/color.cjs');
const configLib = require('../electron/lib/config.cjs');
const netLib = require('../electron/lib/net.cjs');
const httpLib = require('../electron/lib/http.cjs');
const goveeLan = require('../electron/lib/providers/govee-lan.cjs');
const goveeCloud = require('../electron/lib/providers/govee-cloud.cjs');
const wled = require('../electron/lib/providers/wled.cjs');
const hue = require('../electron/lib/providers/hue.cjs');
const ha = require('../electron/lib/providers/homeassistant.cjs');
const screenLib = require('../electron/lib/screen.cjs');

let tmp = '';
afterEach(() => {
  if (tmp) {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
    tmp = '';
  }
});

function caps(partial: Partial<LightCapabilities> = {}): LightCapabilities {
  return { power: true, brightness: true, color: true, colorTemp: true, colorTempMin: 2000, colorTempMax: 6500, ...partial };
}

function dev(id: string, overrides: Partial<LightDevice> = {}): LightDevice {
  return {
    id,
    provider: 'wled',
    providerLabel: 'WLED',
    name: `Gerät ${id}`,
    model: 'WLED',
    room: '',
    address: '192.168.1.50',
    available: true,
    capabilities: caps(),
    state: {},
    ...overrides,
  };
}

/* ----------------------------- Kernlogik (TS) ----------------------------- */

describe('Farblogik', () => {
  it('liest Hex-Werte in allen gängigen Schreibweisen', () => {
    expect(hexToRgb('#FF8800')).toEqual({ r: 255, g: 136, b: 0 });
    expect(hexToRgb('ff8800')).toEqual({ r: 255, g: 136, b: 0 });
    expect(hexToRgb('#f80')).toEqual({ r: 255, g: 136, b: 0 });
    expect(hexToRgb('rot')).toBeNull();
    expect(hexToRgb('#12345')).toBeNull();
    expect(normalizeHex(' #0f0 ')).toBe('#00FF00');
    expect(normalizeHex('xyz')).toBeNull();
    expect(rgbToHex(300, -5, 16.4)).toBe('#FF0010');
  });

  it('berechnet Kelvin-Näherungen plausibel', () => {
    const warm = kelvinToRgb(2700);
    const cold = kelvinToRgb(6500);
    expect(warm.r).toBe(255);
    expect(warm.b).toBeLessThan(warm.r);
    expect(cold.b).toBeGreaterThanOrEqual(cold.r - 10);
    expect(kelvinToHex(2700)).toMatch(/^#[0-9A-F]{6}$/);
    expect(kelvinToRgb(100).b).toBeGreaterThanOrEqual(0);
  });

  it('berechnet den Farbabstand als größten Kanaldifferenzwert', () => {
    expect(colorDistance('#FF0000', '#FF0000')).toBe(0);
    expect(colorDistance('#FF0000', '#FE0000')).toBe(1);
    expect(colorDistance('#000000', '#FFFFFF')).toBe(255);
    expect(colorDistance('kaputt', '#FFFFFF')).toBe(Infinity);
  });
});

describe('Geräte-Helfer', () => {
  it('erkennt unterstützte Aktionen', () => {
    const c = caps({ color: false, colorTemp: false });
    expect(supportsAction(c, 'power')).toBe(true);
    expect(supportsAction(c, 'brightness')).toBe(true);
    expect(supportsAction(c, 'color')).toBe(false);
    expect(supportsAction(c, 'colorTemp')).toBe(false);
  });

  it('wählt nur verfügbare, ausgewählte Geräte mit passender Fähigkeit aus', () => {
    const devices = [
      dev('a'),
      dev('b', { available: false }),
      dev('c', { capabilities: caps({ color: false }) }),
      dev('d', { provider: 'hue' }),
    ];
    expect(targetIdsForAction(devices, ['a', 'b', 'c'], 'color')).toEqual(['a']);
    expect(targetIdsForAction(devices, ['a', 'b', 'c'], 'brightness')).toEqual(['a', 'c']);
    expect(targetIdsForAction(devices, ['d', 'a'], 'power')).toEqual(['a', 'd']);
    expect(selectedDevices(devices, ['d', 'x']).map((d) => d.id)).toEqual(['d']);
  });

  it('filtert nach Suche und Quelle', () => {
    const devices = [
      dev('a', { name: 'Wohnzimmer Strip', room: 'Wohnzimmer', model: 'WLED 0.14' }),
      dev('b', { name: 'Stehlampe', provider: 'hue', providerLabel: 'Philips Hue', address: 'bridge.local' }),
    ];
    expect(filterDevices(devices, '', 'all')).toHaveLength(2);
    expect(filterDevices(devices, 'wohn', 'all').map((d) => d.id)).toEqual(['a']);
    expect(filterDevices(devices, 'bridge', 'all').map((d) => d.id)).toEqual(['b']);
    expect(filterDevices(devices, '', 'hue').map((d) => d.id)).toEqual(['b']);
    expect(filterDevices(devices, 'nichts', 'all')).toEqual([]);
    expect(providerCounts(devices)).toEqual({ 'govee-lan': 0, 'govee-cloud': 0, wled: 1, hue: 1, homeassistant: 0 });
  });

  it('beschreibt Zustände und Fähigkeiten', () => {
    expect(stateSummary(dev('a', { available: false }))).toBe('Nicht erreichbar');
    expect(stateSummary(dev('a', { state: { power: false } }))).toBe('Aus');
    expect(stateSummary(dev('a', { state: { power: true, brightness: 42, color: '#112233' } }))).toBe('An · 42 % · #112233');
    expect(stateSummary(dev('a', { state: { power: true, brightness: 80, colorTempK: 3000 } }))).toBe('An · 80 % · 3000 K');
    expect(stateSummary(dev('a', { state: {} }))).toBe('Status unbekannt');
    expect(capabilityLabels(caps({ color: false, colorTemp: false }))).toEqual(['Ein/Aus', 'Helligkeit']);
    expect(clampKelvin(1000, caps())).toBe(2000);
    expect(clampKelvin(9000, caps())).toBe(6500);
    expect(clampKelvin(4321.6, caps())).toBe(4322);
  });

  it('enthält gültige Szenen', () => {
    expect(SCENES.length).toBeGreaterThanOrEqual(8);
    for (const s of SCENES) {
      expect(s.swatch).toMatch(/^#[0-9A-F]{6}$/i);
      if (s.action === 'color') expect(normalizeHex(String(s.value))).not.toBeNull();
      else expect(Number(s.value)).toBeGreaterThanOrEqual(2000);
    }
  });
});

/* ----------------------------- Hauptprozess-Module ----------------------------- */

describe('Farbanalyse (BGRA)', () => {
  it('berechnet Durchschnitt und dominante Farbe', () => {
    // 2x2 Bild: 3 rote Pixel, 1 blauer Pixel (BGRA)
    const buf = Buffer.from([
      0, 0, 255, 255, 0, 0, 255, 255,
      0, 0, 255, 255, 255, 0, 0, 255,
    ]);
    const avg = colorLib.analyzeBgraColor(buf, 2, 2, 'average');
    expect(avg.ok).toBe(true);
    expect(avg.r).toBe(Math.round((255 * 3) / 4));
    expect(avg.b).toBe(Math.round(255 / 4));
    const dom = colorLib.analyzeBgraColor(buf, 2, 2, 'dominant');
    expect(dom).toMatchObject({ ok: true, r: 255, g: 0, b: 0, hex: '#FF0000' });
    expect(colorLib.analyzeBgraColor(Buffer.alloc(0), 2, 2, 'average').ok).toBe(false);
    expect(colorLib.analyzeBgraColor(Buffer.alloc(4), 2, 2, 'average').ok).toBe(false);
    // Transparente Pixel werden ignoriert
    const transparent = Buffer.from([0, 0, 255, 255, 10, 20, 30, 0]);
    const onlyOpaque = colorLib.analyzeBgraColor(transparent, 2, 1, 'average');
    expect(onlyOpaque.hex).toBe('#FF0000');
  });

  it('rechnet zwischen RGB, xy und Kelvin um', () => {
    const [x, y] = colorLib.rgbToXy(255, 0, 0);
    expect(x).toBeGreaterThan(0.6);
    expect(y).toBeLessThan(0.4);
    const back = colorLib.xyToRgb(0.68, 0.32);
    expect(back.r).toBeGreaterThan(200);
    expect(back.g).toBeLessThan(80);
    const white = colorLib.rgbToXy(0, 0, 0);
    expect(white).toEqual([0.3127, 0.329]);
    expect(colorLib.kelvinToRgb(6500).b).toBeGreaterThan(200);
    expect(colorLib.parseHex('#abc')).toMatchObject({ r: 170, g: 187, b: 204, hex: '#AABBCC' });
  });
});

describe('Konfiguration und Adressen', () => {
  it('normalisiert Hosts und lehnt ungültige/unsichere Adressen ab', () => {
    expect(netLib.normalizeBaseUrl('192.168.1.50')).toBe('http://192.168.1.50');
    expect(netLib.normalizeBaseUrl(' http://WLED.Local:8080/json/info ')).toBe('http://wled.local:8080');
    expect(netLib.normalizeBaseUrl('https://example.org/')).toBe('https://example.org');
    expect(netLib.normalizeBaseUrl('ftp://example.org')).toBe('');
    expect(netLib.normalizeBaseUrl('http://user:pass@example.org')).toBe('');
    expect(netLib.normalizeBaseUrl('')).toBe('');
    expect(netLib.normalizeBaseUrl('http://')).toBe('');
    expect(netLib.normalizeLanHost(' 192.168.1.101 ')).toBe('192.168.1.101');
    expect(netLib.normalizeLanHost('http://192.168.1.101/')).toBe('192.168.1.101');
    expect(netLib.normalizeLanHost('bad host')).toBe('');
    expect(netLib.normalizeLanHost('http://a@b')).toBe('');
  });

  it('prüft HTTP-Adressen und JSON-Antworten', () => {
    expect(httpLib.parseHttpUrl('http://127.0.0.1:8080/api')).not.toBeNull();
    expect(httpLib.parseHttpUrl('file:///C:/Windows/win.ini')).toBeNull();
    expect(httpLib.parseHttpUrl('javascript:alert(1)')).toBeNull();
    expect(httpLib.parseJson('{"a":1}')).toEqual({ ok: true, value: { a: 1 } });
    expect(httpLib.parseJson('kaputt')).toEqual({ ok: false, value: null });
  });

  it('normalisiert Konfiguration, entfernt Unbekanntes und begrenzt Werte', () => {
    const cfg = configLib.normalizeConfig(
      {
        version: 9,
        unknownField: 'weg',
        goveeApiKey: '  key-123  ',
        goveeLanHosts: '192.168.1.5, 192.168.1.6\n192.168.1.5',
        wledHosts: ['192.168.1.50', ' 192.168.1.50 ', 'ftp://bad', 'http://user:pw@bad', 'wled.local:8080'],
        hueBridges: [
          { host: '192.168.1.20', username: 'abc' },
          { host: 'http://192.168.1.20/', username: 'neu' },
          { host: 'ftp://x', username: 'y' },
          '192.168.1.21',
        ],
        homeAssistant: { url: ' http://ha.local:8123/ ', token: ' tok ', extra: 1 },
        selectedDevices: ['a', 'a', 5, 'b'],
        screen: { displayId: 'screen:0:0', mode: 'quatsch', intervalMs: 50 },
      },
      { host: netLib.normalizeBaseUrl },
    );
    expect(cfg.unknownField).toBeUndefined();
    expect(cfg.goveeApiKey).toBe('key-123');
    expect(cfg.goveeLanHosts).toEqual(['192.168.1.5', '192.168.1.6']);
    expect(cfg.wledHosts).toEqual(['http://192.168.1.50', 'http://wled.local:8080']);
    expect(cfg.hueBridges).toEqual([
      { host: 'http://192.168.1.20', username: 'abc' },
      { host: 'http://192.168.1.21', username: '' },
    ]);
    expect(cfg.homeAssistant).toEqual({ url: 'http://ha.local:8123/', token: 'tok' });
    expect(cfg.selectedDevices).toEqual(['a', 'b']);
    expect(cfg.screen).toEqual({ displayId: 'screen:0:0', mode: 'average', intervalMs: 100 });

    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nerolight-cfg-'));
    const file = path.join(tmp, 'NeroLight', 'config.json');
    const saved = configLib.saveConfig(file, cfg, { host: netLib.normalizeBaseUrl });
    expect(saved.version).toBe(1);
    expect(configLib.loadConfig(file, { host: netLib.normalizeBaseUrl })).toEqual(saved);
    // Beschädigte Datei → Standardwerte
    fs.writeFileSync(file, '{ kaputt', 'utf8');
    const fallback = configLib.loadConfig(file, {});
    expect(fallback).toMatchObject({ goveeApiKey: '', wledHosts: [], screen: { mode: 'average', intervalMs: 250 } });
  });

  it('bot-Test der Bildschirmquellen mit Attrappen', async () => {
    const sources = [{ id: 'screen:0:0', name: 'Bildschirm 1', display_id: '11' }];
    const desktopCapturer = {
      getSources: async (opts: { thumbnailSize: { width: number } }) => {
        if (opts.thumbnailSize.width === 0) return sources;
        return [
          {
            id: 'screen:0:0',
            name: 'Bildschirm 1',
            thumbnail: {
              isEmpty: () => false,
              getSize: () => ({ width: 2, height: 1 }),
              getBitmap: () => Buffer.from([0, 0, 255, 255, 0, 255, 0, 255]),
            },
          },
        ];
      },
    };
    const screen = {
      getAllDisplays: () => [{ id: 11, size: { width: 1920, height: 1080 }, bounds: { x: 0, y: 0 } }],
      getPrimaryDisplay: () => ({ id: 11 }),
    };
    const list = await screenLib.listScreenSources(desktopCapturer, screen);
    expect(list).toEqual([{ id: 'screen:0:0', label: 'Bildschirm 1', width: 1920, height: 1080, primary: true }]);
    const sample = await screenLib.sampleScreenColor(desktopCapturer, 'screen:0:0', 'average');
    expect(sample.ok).toBe(true);
    expect(sample.hex).toBe('#808000');
    const missing = await screenLib.sampleScreenColor(desktopCapturer, 'screen:9:9', 'dominant');
    // Bei nur einer Quelle wird diese verwendet; dominant wählt den grünen Pixel.
    expect(missing).toMatchObject({ ok: true, r: 0, g: 255, b: 0 });
  });
});

/* ----------------------------- Provider-Parser ----------------------------- */

describe('Govee LAN Parser', () => {
  it('liest Scan-Antworten', () => {
    const raw = JSON.stringify({
      msg: { cmd: 'scan', data: { ip: '192.168.1.100', device: 'AA:BB:CC:DD:EE:FF', sku: 'H6159', wifiVersionSoft: '1.02.05' } },
    });
    expect(goveeLan.parseScanResponse(raw)).toEqual({
      ip: '192.168.1.100',
      device: 'AA:BB:CC:DD:EE:FF',
      sku: 'H6159',
      name: '',
      firmware: '1.02.05',
    });
    expect(goveeLan.parseScanResponse('{"msg":{"cmd":"devStatus","data":{}}}')).toBeNull();
    expect(goveeLan.parseScanResponse('kaputt')).toBeNull();
  });

  it('liest devStatus-Antworten inklusive Farbe und Kelvin', () => {
    const withKelvin = goveeLan.parseDevStatus(
      JSON.stringify({ msg: { cmd: 'devStatus', data: { onOff: 1, brightness: 73, colorTemInKelvin: 4500, color: { r: 1, g: 2, b: 3 } } } }),
    );
    expect(withKelvin.state).toEqual({ power: true, brightness: 73, colorTempK: 4500 });
    const withRgb = goveeLan.parseDevStatus(
      JSON.stringify({ msg: { cmd: 'devStatus', data: { onOff: 0, brightness: 0, colorTemInKelvin: 0, color: { r: 255, g: 128, b: 0 } } } }),
    );
    expect(withRgb.state).toEqual({ power: false, brightness: 0, color: '#FF8000' });
    expect(goveeLan.parseDevStatus('{"msg":{"cmd":"scan","data":{}}}')).toBeNull();
  });
});

describe('Govee Cloud Parser', () => {
  it('erkennt Fähigkeiten und Temperaturbereiche', () => {
    const parsed = goveeCloud.parseDevicesResponse({
      code: 200,
      msg: 'success',
      data: [
        {
          sku: 'H6159',
          device: 'dev-1',
          deviceName: 'Wohnzimmer',
          type: 'devices.types.light',
          capabilities: [
            { type: 'devices.capabilities.on_off', instance: 'powerSwitch', parameters: { dataType: 'ENUM', options: [{ name: 'on', value: 1 }, { name: 'off', value: 0 }] } },
            { type: 'devices.capabilities.range', instance: 'brightness', parameters: { dataType: 'INTEGER', range: { min: 1, max: 100 } } },
            { type: 'devices.capabilities.color_setting', instance: 'colorRgb', parameters: { dataType: 'INTEGER' } },
            { type: 'devices.capabilities.color_setting', instance: 'colorTem', parameters: { dataType: 'INTEGER', range: { min: 2000, max: 9000 } } },
          ],
        },
        {
          sku: 'H5083',
          device: 'plug-1',
          deviceName: 'Steckdose',
          capabilities: [{ type: 'devices.capabilities.on_off', instance: 'powerSwitch' }],
        },
        { sku: '', device: 'kaputt' },
      ],
    });
    expect(parsed.ok).toBe(true);
    expect(parsed.devices).toHaveLength(2);
    expect(parsed.devices[0]).toMatchObject({ sku: 'H6159', device: 'dev-1', name: 'Wohnzimmer' });
    expect(parsed.devices[0].capabilities).toEqual({
      power: true,
      brightness: true,
      color: true,
      colorTemp: true,
      colorTempMin: 2000,
      colorTempMax: 9000,
    });
    expect(parsed.devices[1].capabilities).toMatchObject({ power: true, brightness: false, color: false, colorTemp: false });
    expect(goveeCloud.parseDevicesResponse({ code: 401, msg: 'invalid key', data: [] })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Schlüssel/),
    });
    expect(goveeCloud.parseDevicesResponse({ code: 429, data: [] }).error).toMatch(/Ratenlimit/);
  });

  it('wertet Steuerantworten aus', () => {
    expect(goveeCloud.parseControlResponse(true, 200, '{"code":200,"msg":"success"}').ok).toBe(true);
    expect(goveeCloud.parseControlResponse(false, 401, '{"code":401,"msg":"unauthorized"}')).toMatchObject({ ok: false });
    expect(goveeCloud.parseControlResponse(false, 429, '{"code":429,"msg":"rate limit"}').message).toMatch(/Ratenlimit/);
    expect(goveeCloud.parseControlResponse(false, 500, '').ok).toBe(false);
  });

  it('hält die Ratenlimits der Cloud ein (pro Gerät und global)', async () => {
    goveeCloud._resetRateLimits();
    const stamps: { key: string; at: number }[] = [];
    const run = (key: string) =>
      goveeCloud.scheduleCloud(key, async () => {
        stamps.push({ key, at: Date.now() });
      });
    const t0 = Date.now();
    await Promise.all([run('dev-1'), run('dev-1'), run('dev-2')]);
    const dev1 = stamps.filter((s) => s.key === 'dev-1');
    expect(dev1).toHaveLength(2);
    expect(dev1[1].at - dev1[0].at).toBeGreaterThanOrEqual(480);
    expect(stamps[2].at - t0).toBeGreaterThanOrEqual(60);
    const sorted = [...stamps].sort((a, b) => a.at - b.at);
    for (let i = 1; i < sorted.length; i += 1) {
      expect(sorted[i].at - sorted[i - 1].at).toBeGreaterThanOrEqual(90);
    }
  });
});

describe('WLED Parser', () => {
  it('liest Zustand und Segmente', () => {
    const state = wled.stateFromWled({ on: true, bri: 255, seg: [{ id: 0, col: [[255, 128, 0], [0, 0, 0], [0, 0, 0]] }] });
    expect(state).toEqual({ power: true, brightness: 100, color: '#FF8000' });
    expect(wled.stateFromWled({ on: false, bri: 0 })).toEqual({ power: false, brightness: 0 });
    expect(wled.segmentIds({ seg: [{ id: 0 }, { id: 2 }, { id: 2 }] })).toEqual([0, 2]);
    expect(wled.segmentIds({})).toEqual([0]);
    expect(wled.colorSegments([0, 1], 1, 2, 3)).toEqual([
      { id: 0, col: [[1, 2, 3], [1, 2, 3], [1, 2, 3]] },
      { id: 1, col: [[1, 2, 3], [1, 2, 3], [1, 2, 3]] },
    ]);
  });
});

describe('Hue Parser', () => {
  it('erkennt Fähigkeiten und Zustand', () => {
    const color = hue.lightCapabilities({
      type: 'Extended color light',
      capabilities: { control: { colorgamut: [[0.7, 0.3], [0.17, 0.7], [0.15, 0.06]], ct: { min: 153, max: 500 } } },
    });
    expect(color).toEqual({ power: true, brightness: true, color: true, colorTemp: true, colorTempMin: 2000, colorTempMax: 6536 });
    const dim = hue.lightCapabilities({ type: 'Dimmable light' });
    expect(dim).toMatchObject({ power: true, brightness: true, color: false, colorTemp: false });
    const plug = hue.lightCapabilities({ type: 'On/Off plug-in unit' });
    expect(plug).toMatchObject({ power: true, brightness: false, color: false, colorTemp: false });
    const ctOnly = hue.lightCapabilities({ type: 'Color temperature light', capabilities: { control: {} } });
    expect(ctOnly).toMatchObject({ color: false, colorTemp: true });

    expect(hue.lightState({ state: { on: true, bri: 254, reachable: true, colormode: 'ct', ct: 370 } })).toEqual({
      power: true,
      brightness: 100,
      colorTempK: 2703,
    });
    const xyState = hue.lightState({ state: { on: true, bri: 127, reachable: true, colormode: 'xy', xy: [0.68, 0.32] } });
    expect(xyState.power).toBe(true);
    expect(xyState.brightness).toBe(50);
    expect(xyState.color).toMatch(/^#[0-9A-F]{6}$/);
  });

  it('wertet Bridge-Antworten und SSDP aus', () => {
    expect(hue.hueResult([{ success: { '/lights/1/state/on': true } }]).ok).toBe(true);
    expect(hue.hueResult([{ error: { type: 101, description: 'link button not pressed' } }])).toMatchObject({ ok: false });
    expect(hue.hueResult([{ error: { type: 1, description: 'unauthorized user' } }]).message).toMatch(/nicht gekoppelt/i);
    expect(hue.hueResult(null).ok).toBe(false);

    const ssdp = hue.parseSsdpResponses([
      'HTTP/1.1 200 OK\r\nLOCATION: http://192.168.1.23:80/description.xml\r\nhue-bridgeid: ECB5FAFFFE123456\r\n\r\n',
      'HTTP/1.1 200 OK\r\nLOCATION: http://192.168.1.99/desc.xml\r\nSERVER: Linux UPnP/1.0\r\n\r\n',
      'Müll ohne Header',
    ]);
    expect(ssdp).toEqual(['192.168.1.23']);
  });
});

describe('Home Assistant Parser', () => {
  it('leitet Fähigkeiten aus supported_color_modes ab', () => {
    const color = ha.capabilitiesFromAttributes({
      supported_color_modes: ['color_temp', 'xy'],
      min_color_temp_kelvin: 2200,
      max_color_temp_kelvin: 6500,
    });
    expect(color).toEqual({ power: true, brightness: true, color: true, colorTemp: true, colorTempMin: 2200, colorTempMax: 6500 });
    const dim = ha.capabilitiesFromAttributes({ supported_color_modes: ['brightness'] });
    expect(dim).toMatchObject({ power: true, brightness: true, color: false, colorTemp: false });
    const onoff = ha.capabilitiesFromAttributes({ supported_color_modes: ['onoff'] });
    expect(onoff).toMatchObject({ power: true, brightness: false, color: false, colorTemp: false });
    const legacy = ha.capabilitiesFromAttributes({ rgb_color: [1, 2, 3], min_mireds: 153, max_mireds: 500 });
    expect(legacy).toMatchObject({ color: true, colorTemp: true, colorTempMin: 2000, colorTempMax: 6536 });
    const modesAsObjects = ha.capabilitiesFromAttributes({ supported_color_modes: [{ color_temp: { min_mireds: 153, max_mireds: 400 } }] });
    expect(modesAsObjects).toMatchObject({ colorTemp: true, colorTempMin: 2500, colorTempMax: 6536 });
  });

  it('liest Zustände aus Entitäten', () => {
    const state = ha.stateFromEntity({
      entity_id: 'light.wohnzimmer',
      state: 'on',
      attributes: {
        brightness: 128,
        color_mode: 'color_temp',
        color_temp_kelvin: 2700,
        rgb_color: [255, 0, 0],
      },
    });
    expect(state.power).toBe(true);
    expect(state.brightness).toBe(50);
    expect(state.colorTempK).toBe(2700);
    const xyOnly = ha.stateFromEntity({ state: 'off', attributes: { xy_color: [0.68, 0.32], brightness: 255 } });
    expect(xyOnly.power).toBe(false);
    expect(xyOnly.brightness).toBe(100);
    expect(xyOnly.color).toMatch(/^#[0-9A-F]{6}$/);
    const mired = ha.stateFromEntity({ state: 'on', attributes: { color_temp: 250 } });
    expect(mired.colorTempK).toBe(4000);
  });
});

/* ----------------------------- Bildschirm-Sync ----------------------------- */

describe('Bildschirm-Sync Zielauswahl', () => {
  it('sendet an neue Ziele und bei sichtbarer Farbänderung, aber nicht doppelt', () => {
    const memory: ScreenSyncMemory = { sent: {} };
    expect(screenSyncTargets(memory, ['a', 'b'], '#808080')).toEqual(['a', 'b']);

    recordScreenSync(memory, ['a'], '#808080');
    // b hat die Farbe nie bekommen (z. B. Fehler) → wird weiter versucht, a nicht erneut.
    expect(screenSyncTargets(memory, ['a', 'b'], '#808080')).toEqual(['b']);

    recordScreenSync(memory, ['b'], '#808080');
    expect(screenSyncTargets(memory, ['a', 'b'], '#7E8082')).toEqual([]); // Abstand < 3

    // Neues Gerät während laufendem Sync bekommt die aktuelle Farbe sofort.
    expect(screenSyncTargets(memory, ['a', 'b', 'c'], '#808080')).toEqual(['c']);

    // Sichtbare Änderung geht an alle.
    expect(screenSyncTargets(memory, ['a', 'b', 'c'], '#FF0000')).toEqual(['a', 'b', 'c']);
    recordScreenSync(memory, ['a', 'b', 'c'], '#FF0000');
    expect(screenSyncTargets(memory, ['a', 'b', 'b', 'c'], '#FF0000')).toEqual([]);
  });

  it('vergisst abgewählte Geräte, damit sie bei erneuter Auswahl neu beliefert werden', () => {
    const memory: ScreenSyncMemory = { sent: { a: '#112233', b: '#112233' } };
    pruneScreenSyncMemory(memory, ['a']);
    expect(Object.keys(memory.sent)).toEqual(['a']);
    expect(screenSyncTargets(memory, ['a', 'b'], '#112233')).toEqual(['b']);
  });
});

/* ------------------------------ Govee LAN ------------------------------ */

describe('Govee LAN Befehle', () => {
  it('baut die Steuerpakete korrekt', () => {
    expect(JSON.parse(goveeLan.SCAN_MESSAGE.toString('utf8'))).toEqual({ msg: { cmd: 'scan', data: { account_topic: 'reserve' } } });
    expect(goveeLan.buildCommand('power', true)).toEqual({ ok: true, payload: { msg: { cmd: 'turn', data: { value: 1 } } } });
    expect(goveeLan.buildCommand('power', false).payload.msg.data.value).toBe(0);
    expect(goveeLan.buildCommand('brightness', 42)).toEqual({ ok: true, payload: { msg: { cmd: 'brightness', data: { value: 42 } } } });
    expect(goveeLan.buildCommand('brightness', 150).payload.msg.data.value).toBe(100);
    expect(goveeLan.buildCommand('brightness', -5).payload.msg.data.value).toBe(0);
    expect(goveeLan.buildCommand('brightness', 'x').ok).toBe(false);
    expect(goveeLan.buildCommand('color', '#FF8000')).toEqual({
      ok: true,
      payload: { msg: { cmd: 'colorwc', data: { color: { r: 255, g: 128, b: 0 }, colorTemInKelvin: 0 } } },
    });
    expect(goveeLan.buildCommand('color', 'grün').ok).toBe(false);
    expect(goveeLan.buildCommand('colorTemp', 1500).payload.msg.data).toEqual({ color: { r: 0, g: 0, b: 0 }, colorTemInKelvin: 2000 });
    expect(goveeLan.buildCommand('colorTemp', 12000).payload.msg.data.colorTemInKelvin).toBe(9000);
    expect(goveeLan.buildCommand('colorTemp', 4000).payload.msg.cmd).toBe('colorwc');
    expect(goveeLan.buildCommand('colorTemp', 'x').ok).toBe(false);
    expect(goveeLan.buildCommand('explode', 1).ok).toBe(false);
  });
});

/* ------------------------ Govee Cloud über HTTP ------------------------ */

describe('Govee Cloud HTTP-Ablauf (lokaler Testserver)', () => {
  function startCloud(): Promise<{ base: string; requests: { method: string; url: string; headers: http.IncomingHttpHeaders; body: any }[]; server: http.Server }> {
    const requests: { method: string; url: string; headers: http.IncomingHttpHeaders; body: any }[] = [];
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let body: any = null;
        try {
          body = raw ? JSON.parse(raw) : null;
        } catch {
          body = raw;
        }
        requests.push({ method: req.method || '', url: req.url || '', headers: req.headers, body });
        if (req.headers['govee-api-key'] !== 'key-123') {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ code: 401, msg: 'invalid key' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (req.method === 'GET' && req.url === '/router/api/v1/user/devices') {
          res.end(
            JSON.stringify({
              code: 200,
              msg: 'success',
              data: [
                {
                  sku: 'H6159',
                  device: 'dev-1',
                  deviceName: 'Strip',
                  type: 'devices.types.light',
                  capabilities: [
                    { type: 'devices.capabilities.on_off', instance: 'powerSwitch' },
                    { type: 'devices.capabilities.range', instance: 'brightness', parameters: { range: { min: 1, max: 100 } } },
                    { type: 'devices.capabilities.color_setting', instance: 'colorRgb' },
                    { type: 'devices.capabilities.color_setting', instance: 'colorTem', parameters: { range: { min: 2000, max: 9000 } } },
                  ],
                },
                { sku: 'H5083', device: 'plug-1', deviceName: 'Steckdose', capabilities: [{ type: 'devices.capabilities.on_off', instance: 'powerSwitch' }] },
              ],
            }),
          );
          return;
        }
        if (req.method === 'POST' && req.url === '/router/api/v1/device/control') {
          res.end(JSON.stringify({ code: 200, msg: 'success' }));
          return;
        }
        res.end(JSON.stringify({ code: 404, msg: 'not found' }));
      });
    });
    return new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        resolve({ base: `http://127.0.0.1:${addr.port}/router/api/v1`, requests, server });
      });
    });
  }

  it('scannt Geräte und sendet Steuerbefehle mit API-Schlüssel', async () => {
    const cloud = await startCloud();
    const ctxFor = (key: string) => ({
      config: { goveeApiKey: key },
      request: httpLib.request,
      parseJson: httpLib.parseJson,
      cloudBase: cloud.base,
    });
    try {
      goveeCloud._resetRateLimits();
      const scan = await goveeCloud.scan(ctxFor('key-123'));
      expect(scan.status).toMatchObject({ ok: true, count: 2 });
      expect(cloud.requests[0].headers['govee-api-key']).toBe('key-123');
      expect(scan.devices[0].device.id).toBe('govee-cloud:dev-1');
      expect(scan.devices[0].device.capabilities).toMatchObject({ power: true, brightness: true, color: true, colorTemp: true });
      const strip = scan.devices[0].meta;
      const plug = scan.devices[1].meta;

      const on = await goveeCloud.control(strip, 'power', true, ctxFor('key-123'));
      expect(on).toMatchObject({ ok: true });
      const bri = await goveeCloud.control(plug, 'brightness', 50, ctxFor('key-123'));
      expect(bri).toMatchObject({ ok: true });
      const col = await goveeCloud.control(strip, 'color', '#FF8000', ctxFor('key-123'));
      expect(col).toMatchObject({ ok: true });
      const temp = await goveeCloud.control(strip, 'colorTemp', 2700, ctxFor('key-123'));
      expect(temp).toMatchObject({ ok: true });

      const controlReqs = cloud.requests.filter((r) => r.method === 'POST');
      for (const r of controlReqs) {
        expect(r.url).toBe('/router/api/v1/device/control');
        expect(r.headers['govee-api-key']).toBe('key-123');
        expect(typeof r.body.requestId).toBe('string');
      }
      expect(controlReqs[0].body.payload).toEqual({
        sku: 'H6159',
        device: 'dev-1',
        capability: { type: 'devices.capabilities.on_off', instance: 'powerSwitch', value: 1 },
      });
      expect(controlReqs[1].body.payload).toEqual({
        sku: 'H5083',
        device: 'plug-1',
        capability: { type: 'devices.capabilities.range', instance: 'brightness', value: 51 },
      });
      expect(controlReqs[2].body.payload.capability).toEqual({
        type: 'devices.capabilities.color_setting',
        instance: 'colorRgb',
        value: 0xff8000,
      });
      expect(controlReqs[3].body.payload.capability).toEqual({
        type: 'devices.capabilities.color_setting',
        instance: 'colorTem',
        value: 2700,
      });

      const bad = await goveeCloud.scan(ctxFor('falsch'));
      expect(bad.status.ok).toBe(false);
      expect(bad.status.message).toMatch(/Schlüssel/);
    } finally {
      await new Promise<void>((resolve) => cloud.server.close(() => resolve()));
    }
  });
});

/* --------------------- HTTP-Weiterleitungen (Sicherheit) --------------------- */

describe('HTTP-Helfer: Weiterleitungen', () => {
  function listen(handler: http.RequestListener): Promise<{ server: http.Server; base: string }> {
    const server = http.createServer(handler);
    return new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        resolve({ server, base: `http://127.0.0.1:${addr.port}` });
      });
    });
  }

  it('entfernt Zugangsdaten-Header bei Weiterleitung an einen anderen Ursprung', async () => {
    const received: http.IncomingHttpHeaders[] = [];
    const target = await listen((req, res) => {
      received.push(req.headers);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
    const source = await listen((req, res) => {
      if (req.url === '/same') {
        received.push(req.headers);
        res.writeHead(302, { Location: '/ziel' });
        res.end();
        return;
      }
      if (req.url === '/ziel') {
        received.push(req.headers);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
        return;
      }
      received.push(req.headers);
      res.writeHead(307, { Location: `${target.base}/ziel` });
      res.end();
    });
    try {
      const res = await httpLib.request(`${source.base}/cross`, {
        headers: { Authorization: 'Bearer secret-token', 'Govee-API-Key': 'secret-govee', Cookie: 'sid=1', 'X-Custom': 'ja' },
      });
      expect(res.ok).toBe(true);
      // received[0] = erster Aufruf am Quellserver, received[1] = Weiterleitungsziel
      expect(received[0].authorization).toBe('Bearer secret-token');
      expect(received[1].authorization).toBeUndefined();
      expect(received[1]['govee-api-key']).toBeUndefined();
      expect(received[1].cookie).toBeUndefined();
      expect(received[1]['x-custom']).toBe('ja');

      const same = await httpLib.request(`${source.base}/same`, {
        headers: { Authorization: 'Bearer secret-token', 'Govee-API-Key': 'secret-govee' },
      });
      expect(same.ok).toBe(true);
      // received[2] = /same, received[3] = /ziel auf demselben Ursprung
      expect(received[3].authorization).toBe('Bearer secret-token');
      expect(received[3]['govee-api-key']).toBe('secret-govee');
    } finally {
      await new Promise<void>((resolve) => source.server.close(() => resolve()));
      await new Promise<void>((resolve) => target.server.close(() => resolve()));
    }
  });

  it('lehnt Weiterleitungen auf andere Schemata ab', async () => {
    const source = await listen((req, res) => {
      res.writeHead(302, { Location: 'file:///C:/Windows/win.ini' });
      res.end();
    });
    try {
      const res = await httpLib.request(`${source.base}/x`);
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/Weiterleitung/i);
    } finally {
      await new Promise<void>((resolve) => source.server.close(() => resolve()));
    }
  });
});
