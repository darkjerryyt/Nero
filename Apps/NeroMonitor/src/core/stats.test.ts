import { describe, expect, it } from 'vitest';
import {
  buildSessionSample,
  compareSessions,
  downsampleSamples,
  evaluateThresholds,
  lowFpsFromFrametimes,
  normalizeOverlayConfig,
  normalizeThresholds,
  samplesToCsv,
  summarizeFps,
  summarizeSession,
  type MonitorSample,
  type SessionSample,
} from './stats';

function frames(count: number, ms: number): number[] {
  return Array.from({ length: count }, () => ms);
}

function sample(partial: Partial<MonitorSample> = {}): MonitorSample {
  return {
    ts: 1000,
    cpuLoad: 20,
    cpuTempC: 55,
    ramTotal: 16 * 1024 ** 3,
    ramUsed: 8 * 1024 ** 3,
    ramPct: 50,
    gpuUtil: 40,
    gpuTempC: 60,
    ...partial,
  };
}

describe('NeroMonitor core stats', () => {
  it('berechnet FPS aus 60-Hz-Frametimes', () => {
    const s = summarizeFps(frames(120, 1000 / 60));
    expect(s.samples).toBe(120);
    expect(s.avgFps).toBeCloseTo(60, 5);
    expect(s.avgFrametimeMs).toBeCloseTo(16.6667, 3);
    expect(s.low1Fps).toBeCloseTo(60, 5);
  });

  it('berechnet 1%-Low aus langsamen Einzelframes', () => {
    const ft = [...frames(99, 10), ...frames(1, 100)];
    const low = lowFpsFromFrametimes(ft, 0.01);
    expect(low).toBeCloseTo(10, 5);
    const s = summarizeFps(ft);
    expect(s.low1Fps).toBeCloseTo(10, 5);
    expect(s.maxFrametimeMs).toBe(100);
    expect(s.minFps).toBeCloseTo(10, 5);
  });

  it('berechnet 0,1%-Low bei 1000 Frames', () => {
    const ft = [...frames(999, 10), 1000];
    expect(lowFpsFromFrametimes(ft, 0.001)).toBeCloseTo(1, 5);
  });

  it('behandelt leere und ungültige Frametime-Listen', () => {
    const s = summarizeFps([]);
    expect(s).toMatchObject({ samples: 0, avgFps: 0, low1Fps: 0, low01Fps: 0 });
    expect(summarizeFps([0, -5, NaN]).samples).toBe(0);
    expect(lowFpsFromFrametimes([], 0.01)).toBe(0);
  });

  it('bewertet Schwellwerte für Temperaturen, Last und Frametime', () => {
    const t = normalizeThresholds({ cpuTempC: 80, gpuTempC: 90, cpuLoad: 95, ramPct: 90, frametimeMs: 20 });
    expect(evaluateThresholds(sample({ cpuLoad: 20, cpuTempC: 55, gpuTempC: 60 }), t, 10)).toHaveLength(0);
    const warnings = evaluateThresholds(sample({ cpuLoad: 97, cpuTempC: 82, gpuTempC: 100, ramPct: 95 }), t, 25);
    expect(warnings.map((w) => w.key).sort()).toEqual(['cpuLoad', 'cpuTempC', 'frametimeMs', 'gpuTempC', 'ramPct'].sort());
    const crit = warnings.find((w) => w.key === 'gpuTempC');
    expect(crit?.severity).toBe('crit');
    expect(warnings[0].severity).toBe('crit');
  });

  it('meldet Warnung knapp unterhalb des Schwellwerts erst ab 95 %', () => {
    const t = normalizeThresholds({ cpuTempC: 80 });
    expect(evaluateThresholds(sample({ cpuTempC: 75 }), t, 10)).toHaveLength(0);
    expect(evaluateThresholds(sample({ cpuTempC: 77 }), t, 10)[0]?.severity).toBe('warn');
  });

  it('ignoriert fehlende Sensoren in der Schwellwertprüfung', () => {
    const t = normalizeThresholds({});
    const w = evaluateThresholds(sample({ cpuTempC: null, gpuUtil: null, gpuTempC: null, ramPct: null, cpuLoad: null }), t, null);
    expect(w).toHaveLength(0);
    expect(evaluateThresholds(null, t, 20)).toHaveLength(0);
  });

  it('normalisiert und begrenzt Schwellwerte und Overlay-Konfiguration', () => {
    expect(normalizeThresholds({ cpuTempC: 999, gpuTempC: 'x', ramPct: 5 })).toMatchObject({ cpuTempC: 115, gpuTempC: 85, ramPct: 30 });
    const o = normalizeOverlayConfig({ opacity: 5, width: 50, height: 9999, position: 'quatsch', mode: 'extended', metrics: { fps: false } });
    expect(o.opacity).toBe(1);
    expect(o.width).toBe(220);
    expect(o.height).toBe(700);
    expect(o.position).toBe('top-left');
    expect(o.mode).toBe('extended');
    expect(o.metrics.fps).toBe(false);
    expect(o.metrics.cpu).toBe(true);
    const c = normalizeOverlayConfig({ mode: 'combined', modules: { notes: false }, notesText: 'x'.repeat(900) });
    expect(c.mode).toBe('combined');
    expect(c.modules.clock).toBe(true);
    expect(c.modules.notes).toBe(false);
    expect(c.notesText).toHaveLength(500);
  });

  it('erzeugt CSV mit Kopfzeile, ISO-Zeit und leeren Werten für fehlende Sensoren', () => {
    const s1 = buildSessionSample(1700000000000, 59.94, 16.68, sample());
    const s2 = buildSessionSample(1700000001000, 30, 33.3, sample({ cpuTempC: null, gpuUtil: null, ramPct: null, ramUsed: null }));
    const csv = samplesToCsv([s1, s2]);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toContain('timestamp_iso,ts_ms,fps,frametime_ms,cpu_pct,gpu_pct,cpu_temp_c,gpu_temp_c,ram_pct');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('59.9,16.68,20.0,40.0,55.0,60.0,50.0');
    expect(lines[2]).toContain(',30.0,33.30,20.0,,,60.0,,,,,,');
    expect(lines[2]).toContain('1700000001000,30.0,33.30,20.0,,,60.0');
  });

  it('fasst eine Session zusammen und vergleicht zwei Sessions', () => {
    const t0 = 2000;
    const samples: SessionSample[] = [
      buildSessionSample(t0, 60, 16.7, sample()),
      buildSessionSample(t0 + 1000, 50, 20, sample({ cpuLoad: 40, cpuTempC: 70, gpuUtil: 80, gpuTempC: 75, ramPct: 60 })),
      buildSessionSample(t0 + 2000, 55, 18, sample({ cpuTempC: 90, cpuLoad: 60, gpuUtil: 60, ramPct: 55 })),
    ];
    const a = summarizeSession(samples, [16.7, 20, 18]);
    expect(a.sampleCount).toBe(3);
    expect(a.durationSeconds).toBeCloseTo(2, 5);
    expect(a.avgCpuPct).toBeCloseTo(40, 5);
    expect(a.avgGpuPct).toBeCloseTo(60, 5);
    expect(a.maxCpuTempC).toBe(90);
    expect(a.avgRamPct).toBeCloseTo(55, 5);
    const b = { ...a, avgFps: a.avgFps + 10, avgGpuPct: null };
    const rows = compareSessions(a, b);
    const fpsRow = rows.find((r) => r.key === 'avgFps')!;
    expect(fpsRow.delta).toBeCloseTo(10, 5);
    const gpuRow = rows.find((r) => r.key === 'avgGpuPct')!;
    expect(gpuRow.delta).toBeNull();
  });

  it('reduziert große Aufzeichnungen auf die gewünschte Punktzahl', () => {
    const samples = Array.from({ length: 5000 }, (_, i) => buildSessionSample(i, 60, 16.7, sample()));
    const ds = downsampleSamples(samples, 600);
    expect(ds).toHaveLength(600);
    expect(ds[0].ts).toBe(0);
    expect(ds[ds.length - 1].ts).toBe(4999);
    expect(downsampleSamples(samples.slice(0, 10), 600)).toHaveLength(10);
  });
});
