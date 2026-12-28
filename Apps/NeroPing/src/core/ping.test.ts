import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PING_SETTINGS,
  buildTips,
  computePingStats,
  isValidTarget,
  normalizePingSettings,
  parsePingOutput,
  samplesToCsv,
  sessionToCsv,
  validateProfile,
  validateSession,
  type PingSample,
  type PingSession,
} from './ping';

function sample(seq: number, rttMs: number | null, at = 1_700_000_000_000 + seq * 1000): PingSample {
  return { seq, at, ok: rttMs !== null, rttMs, ttl: rttMs === null ? null : 64, error: rttMs === null ? 'Zeitüberschreitung' : null };
}

describe('computePingStats', () => {
  it('liefert Nullwerte für eine leere Messreihe', () => {
    const s = computePingStats([]);
    expect(s).toMatchObject({ sent: 0, received: 0, lost: 0, lossPct: 0, min: 0, max: 0, avg: 0, jitter: 0, drops: 0, current: null, lastError: null });
  });

  it('berechnet Min, Max, Mittelwert und Paketverlust', () => {
    const s = computePingStats([sample(1, 10), sample(2, 20), sample(3, 30), sample(4, null)]);
    expect(s.sent).toBe(4);
    expect(s.received).toBe(3);
    expect(s.lost).toBe(1);
    expect(s.lossPct).toBe(25);
    expect(s.min).toBe(10);
    expect(s.max).toBe(30);
    expect(s.avg).toBe(20);
    expect(s.current).toBeNull();
    expect(s.lastError).toBe('Zeitüberschreitung');
  });

  it('berechnet Jitter als mittlere absolute Differenz aufeinanderfolgender Werte', () => {
    const s = computePingStats([sample(1, 10), sample(2, 20), sample(3, 15)]);
    expect(s.jitter).toBeCloseTo(7.5, 5);
  });

  it('zählt Verbindungsabbrüche als zusammenhängende Fehlerfolgen', () => {
    const s = computePingStats([sample(1, 10), sample(2, null), sample(3, null), sample(4, 12), sample(5, null), sample(6, 9)]);
    expect(s.drops).toBe(2);
    expect(s.lossPct).toBeCloseTo(50, 5);
  });

  it('verwendet den letzten erfolgreichen Wert als aktuellen Ping', () => {
    const s = computePingStats([sample(1, 11), sample(2, 17)]);
    expect(s.current).toBe(17);
    expect(s.lastError).toBeNull();
  });
});

describe('parsePingOutput', () => {
  it('parst englische Windows-Ausgabe', () => {
    expect(parsePingOutput('Reply from 1.1.1.1: bytes=32 time=12ms TTL=57')).toEqual({ ok: true, rttMs: 12, ttl: 57, error: null });
  });

  it('parst deutsche Windows-Ausgabe', () => {
    expect(parsePingOutput('Antwort von 1.1.1.1: Bytes=32 Zeit=23ms TTL=118')).toEqual({ ok: true, rttMs: 23, ttl: 118, error: null });
  });

  it('führt Zeit<1ms als 0,5 ms', () => {
    const p = parsePingOutput('Antwort von 127.0.0.1: Bytes=32 Zeit<1ms TTL=128');
    expect(p.ok).toBe(true);
    expect(p.rttMs).toBe(0.5);
    expect(p.ttl).toBe(128);
  });

  it('erkennt Zeitüberschreitung', () => {
    const p = parsePingOutput('Zeitüberschreitung der Anforderung.');
    expect(p.ok).toBe(false);
    expect(p.rttMs).toBeNull();
    expect(p.error).toContain('Zeitüberschreitung');
  });

  it('erkennt nicht auflösbare Hostnamen', () => {
    const p = parsePingOutput('Ping-Anforderung konnte Host "gibtsnicht.invalid" nicht finden.');
    expect(p.ok).toBe(false);
    expect(p.error).toContain('Hostname');
  });
});

describe('Validierung und Export', () => {
  it('akzeptiert gültige Ziele und lehnt Shell-Zeichen ab', () => {
    expect(isValidTarget('1.1.1.1')).toBe(true);
    expect(isValidTarget('example.com')).toBe(true);
    expect(isValidTarget('2001:4860:4860::8888')).toBe(true);
    expect(isValidTarget('example.com; calc')).toBe(false);
    expect(isValidTarget('a&b')).toBe(false);
    expect(isValidTarget('')).toBe(false);
  });

  it('erzeugt CSV mit Kopfzeile und Escaping', () => {
    const csv = samplesToCsv([
      { seq: 1, at: 1_700_000_000_000, ok: true, rttMs: 12.5, ttl: 57, error: null },
      { seq: 2, at: 1_700_000_001_000, ok: false, rttMs: null, ttl: null, error: 'Fehler, mit "Zitat"' },
    ]);
    expect(csv.split('\r\n')[0]).toBe('seq,timestamp,iso_time,ok,rtt_ms,ttl,error');
    expect(csv).toContain('1,1700000000000,2023-11-14T22:13:20.000Z,1,12.5,57,');
    expect(csv).toContain('"Fehler, mit ""Zitat"""');
  });

  it('erzeugt Session-CSV mit Kopfdaten', () => {
    const session: PingSession = {
      id: 's1',
      name: 'Test',
      host: '1.1.1.1',
      startedAt: 1_700_000_000_000,
      endedAt: 1_700_000_003_000,
      intervalMs: 1000,
      timeoutMs: 1500,
      stats: computePingStats([sample(1, 10), sample(2, 20)]),
      samples: [sample(1, 10), sample(2, 20)],
    };
    const csv = sessionToCsv(session);
    expect(csv).toContain('# NeroPing Session;host=1.1.1.1;name=Test;');
    expect(csv).toContain('1,1700000001000');
  });

  it('validiert und normalisiert Sessions', () => {
    const session = validateSession({
      id: 'abc',
      name: '  Abend  ',
      host: 'example.com',
      intervalMs: 1000,
      timeoutMs: 1500,
      samples: [
        { seq: 1, at: 10, ok: true, rttMs: 15, ttl: 55 },
        { seq: 2, at: 20, ok: false, rttMs: null, error: 'timeout' },
      ],
    });
    expect(session?.host).toBe('example.com');
    expect(session?.stats.avg).toBe(15);
    expect(validateSession({ id: 'x', host: 'bad host', samples: [] })).toBeNull();
    expect(validateSession({ id: 'x', host: 'example.com', samples: [] })).toBeNull();
  });

  it('validiertSpielprofile und filtert ungültige Server', () => {
    const p = validateProfile({ name: 'Valorant', game: 'Valorant', servers: ['1.1.1.1', 'bad;host', '1.1.1.1', '8.8.8.8'], notes: 'EU' });
    expect(p?.servers).toEqual(['1.1.1.1', '8.8.8.8']);
    expect(validateProfile({ name: '', servers: ['1.1.1.1'] })).toBeNull();
    expect(validateProfile({ name: 'Leer', servers: [] })).toBeNull();
  });

  it('normalisiert Einstellungen mit Grenzen', () => {
    const s = normalizePingSettings({ intervalMs: 10, timeoutMs: 99999, durationSec: '60', compareRounds: 1000, warnLossPct: -5 });
    expect(s.intervalMs).toBe(250);
    expect(s.timeoutMs).toBe(10000);
    expect(s.durationSec).toBe(60);
    expect(s.compareRounds).toBe(100);
    expect(s.warnLossPct).toBe(0);
    expect(normalizePingSettings(null)).toEqual(DEFAULT_PING_SETTINGS);
  });
});

describe('buildTips', () => {
  it('meldet Paketverlust, hohen Ping, Jitter und schwaches WLAN', () => {
    const stats = computePingStats([sample(1, 120), sample(2, null), sample(3, 180)]);
    const tips = buildTips(stats, { warnPingMs: 80, warnJitterMs: 15, warnLossPct: 1 }, 40, 'de');
    expect(tips.some((x) => x.includes('Paketverlust'))).toBe(true);
    expect(tips.some((x) => x.includes('Durchschnitt'))).toBe(true);
    expect(tips.some((x) => x.includes('Jitter'))).toBe(true);
    expect(tips.some((x) => x.includes('WLAN-Signal'))).toBe(true);
  });

  it('gibt bei unauffälligen Werten einen sachlichen Hinweis', () => {
    const stats = computePingStats([sample(1, 12), sample(2, 14)]);
    const tips = buildTips(stats, { warnPingMs: 80, warnJitterMs: 15, warnLossPct: 1 }, 85, 'en');
    expect(tips).toHaveLength(1);
    expect(tips[0]).toContain('within');
  });
});
