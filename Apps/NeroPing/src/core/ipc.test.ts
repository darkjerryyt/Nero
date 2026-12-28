import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const ipc = require('../../electron/ipc.cjs') as {
  isValidHost: (v: string) => boolean;
  parsePingOutput: (text: string) => { ok: boolean; rttMs: number | null; ttl: number | null; error: string | null };
  parseNetshWlan: (text: string) => { name: string; ssid: string | null; signalPct: number | null; radioType: string | null; receiveRate: string | null }[];
};

describe('Hauptprozess-Parser', () => {
  it('validiert Hosts ohne Shell-Zeichen', () => {
    expect(ipc.isValidHost('8.8.8.8')).toBe(true);
    expect(ipc.isValidHost('dns.google')).toBe(true);
    expect(ipc.isValidHost('::1')).toBe(true);
    expect(ipc.isValidHost('x; shutdown')).toBe(false);
    expect(ipc.isValidHost('-n')).toBe(false);
  });

  it('parst deutsche und englische Ping-Antworten', () => {
    expect(ipc.parsePingOutput('Antwort von 8.8.8.8: Bytes=32 Zeit=14ms TTL=117')).toMatchObject({ ok: true, rttMs: 14, ttl: 117 });
    expect(ipc.parsePingOutput('Reply from 8.8.8.8: bytes=32 time<1ms TTL=128')).toMatchObject({ ok: true, rttMs: 0.5, ttl: 128 });
  });

  it('parst WLAN-Ausgabe (deutsch) mit SSID und Signal', () => {
    const text = [
      'Schnittstelle Name : WLAN',
      'Status : Verbunden',
      'SSID : MeinNetz',
      'BSSID : aa:bb:cc:dd:ee:ff',
      'Funktyp : 802.11ac',
      'Signal : 72 %',
      'Empfangsrate (MBit/s) : 433,3',
      'Übertragungsrate (MBit/s) : 433,3',
    ].join('\r\n');
    const wifi = ipc.parseNetshWlan(text);
    expect(wifi).toHaveLength(1);
    expect(wifi[0]).toMatchObject({ name: 'WLAN', ssid: 'MeinNetz', signalPct: 72, radioType: '802.11ac' });
    expect(wifi[0].receiveRate).toContain('433');
  });

  it('parst englische WLAN-Ausgabe', () => {
    const text = 'Name : Wi-Fi\nState : connected\nSSID : Test\nSignal : 55%\nRadio type : 802.11ax\nReceive rate (Mbps) : 600\nTransmit rate (Mbps) : 600';
    const wifi = ipc.parseNetshWlan(text);
    expect(wifi[0].ssid).toBe('Test');
    expect(wifi[0].signalPct).toBe(55);
    expect(wifi[0].radioType).toBe('802.11ax');
  });
});
