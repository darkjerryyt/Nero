/* Pure Berechnungslogik für NeroMonitor (framework-frei, testbar). */

export interface MonitorSample {
  ts: number;
  receivedAt?: number;
  seq?: number;
  source?: string;
  cpuLoad: number | null;
  cpuClockMHz?: number | null;
  cpuTempC: number | null;
  ramTotal: number | null;
  ramUsed: number | null;
  ramPct?: number | null;
  gpuName?: string | null;
  gpuUtil: number | null;
  gpuTempC: number | null;
  gpuClockMHz?: number | null;
  gpuFanPct?: number | null;
  gpuPowerW?: number | null;
  gpuVramUsed?: number | null;
  gpuVramTotal?: number | null;
  diskActivePct?: number | null;
  diskReadBps?: number | null;
  diskWriteBps?: number | null;
  netRxBps?: number | null;
  netTxBps?: number | null;
  nvidiaSmi?: boolean;
}

export interface SessionSample {
  ts: number;
  fps: number;
  frametimeMs: number;
  cpuPct: number | null;
  gpuPct: number | null;
  cpuTempC: number | null;
  gpuTempC: number | null;
  ramPct: number | null;
  ramUsed: number | null;
  vramUsed: number | null;
  diskActivePct: number | null;
  netRxBps: number | null;
  netTxBps: number | null;
}

export interface FpsSummary {
  samples: number;
  avgFps: number;
  minFps: number;
  maxFps: number;
  avgFrametimeMs: number;
  maxFrametimeMs: number;
  low1Fps: number;
  low01Fps: number;
}

export interface SessionSummary {
  sampleCount: number;
  durationSeconds: number;
  avgFps: number;
  low1Fps: number;
  low01Fps: number;
  avgFrametimeMs: number;
  avgCpuPct: number | null;
  avgGpuPct: number | null;
  maxCpuTempC: number | null;
  maxGpuTempC: number | null;
  avgRamPct: number | null;
}

export interface SessionRecord {
  id: string;
  name: string;
  startedAt: number;
  endedAt: number;
  createdAt: number;
  summary: SessionSummary;
  samples: SessionSample[];
}

export interface BenchmarkResult {
  id: string;
  name: string;
  createdAt: number;
  durationSeconds: number;
  actualSeconds: number;
  summary: SessionSummary;
}

export interface Thresholds {
  cpuTempC: number;
  gpuTempC: number;
  cpuLoad: number;
  ramPct: number;
  frametimeMs: number;
}

export type ThresholdKey = keyof Thresholds;

export interface WarningItem {
  key: ThresholdKey;
  value: number;
  limit: number;
  severity: 'warn' | 'crit';
}

export interface OverlayMetrics {
  fps: boolean;
  frametime: boolean;
  cpu: boolean;
  gpu: boolean;
  ram: boolean;
  temp: boolean;
}

export interface OverlayModules {
  clock: boolean;
  notes: boolean;
  companion: boolean;
}

export interface OverlayConfig {
  enabled: boolean;
  position: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center' | 'free';
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  mode: 'compact' | 'extended' | 'combined';
  metrics: OverlayMetrics;
  modules: OverlayModules;
  notesText: string;
  hotkeyToggle: string;
  hotkeyRecord: string;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  cpuTempC: 85,
  gpuTempC: 85,
  cpuLoad: 95,
  ramPct: 92,
  frametimeMs: 25,
};

export const DEFAULT_OVERLAY_CONFIG: OverlayConfig = {
  enabled: false,
  position: 'top-left',
  x: 24,
  y: 24,
  width: 350,
  height: 250,
  opacity: 0.92,
  mode: 'compact',
  metrics: { fps: true, frametime: true, cpu: true, gpu: true, ram: true, temp: true },
  modules: { clock: true, notes: true, companion: true },
  notesText: '',
  hotkeyToggle: 'CommandOrControl+Alt+O',
  hotkeyRecord: 'CommandOrControl+Alt+R',
};

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function average(values: number[]): number | null {
  const nums = values.filter((v) => Number.isFinite(v));
  if (!nums.length) return null;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

/** 1%-Low / 0,1%-Low: Durchschnitt der langsamsten X % Frames, in FPS umgerechnet. */
export function lowFpsFromFrametimes(frameTimesMs: number[], fraction: number): number {
  const valid = frameTimesMs.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => b - a);
  if (!valid.length) return 0;
  const take = Math.max(1, Math.ceil(valid.length * clamp(fraction, 0, 1)));
  const slowest = valid.slice(0, take);
  const avgMs = slowest.reduce((a, b) => a + b, 0) / slowest.length;
  return avgMs > 0 ? 1000 / avgMs : 0;
}

export function summarizeFps(frameTimesMs: number[]): FpsSummary {
  const valid = frameTimesMs.filter((v) => Number.isFinite(v) && v > 0);
  if (!valid.length) {
    return { samples: 0, avgFps: 0, minFps: 0, maxFps: 0, avgFrametimeMs: 0, maxFrametimeMs: 0, low1Fps: 0, low01Fps: 0 };
  }
  const avgMs = valid.reduce((a, b) => a + b, 0) / valid.length;
  const minMs = Math.min(...valid);
  const maxMs = Math.max(...valid);
  return {
    samples: valid.length,
    avgFps: avgMs > 0 ? 1000 / avgMs : 0,
    minFps: maxMs > 0 ? 1000 / maxMs : 0,
    maxFps: minMs > 0 ? 1000 / minMs : 0,
    avgFrametimeMs: avgMs,
    maxFrametimeMs: maxMs,
    low1Fps: lowFpsFromFrametimes(valid, 0.01),
    low01Fps: lowFpsFromFrametimes(valid, 0.001),
  };
}

export function summarizeSession(samples: SessionSample[], frameTimesMs: number[]): SessionSummary {
  const fps = summarizeFps(frameTimesMs);
  const durationSeconds =
    samples.length >= 2 ? Math.max(0, (samples[samples.length - 1].ts - samples[0].ts) / 1000) : samples.length ? Math.max(1, samples.length) : 0;
  const cpu = average(samples.map((s) => s.cpuPct ?? NaN));
  const gpu = average(samples.map((s) => s.gpuPct ?? NaN));
  const ram = average(samples.map((s) => s.ramPct ?? NaN));
  const temps = (key: 'cpuTempC' | 'gpuTempC'): number | null => {
    const vals = samples.map((s) => s[key]).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    return vals.length ? Math.max(...vals) : null;
  };
  return {
    sampleCount: samples.length,
    durationSeconds,
    avgFps: fps.avgFps,
    low1Fps: fps.low1Fps,
    low01Fps: fps.low01Fps,
    avgFrametimeMs: fps.avgFrametimeMs,
    avgCpuPct: cpu,
    avgGpuPct: gpu,
    maxCpuTempC: temps('cpuTempC'),
    maxGpuTempC: temps('gpuTempC'),
    avgRamPct: ram,
  };
}

export function evaluateThresholds(
  sample: MonitorSample | null,
  thresholds: Thresholds,
  frametimeMs: number | null,
): WarningItem[] {
  const out: WarningItem[] = [];
  if (!sample) return out;
  const check = (key: ThresholdKey, value: number | null | undefined, limit: number) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isFinite(limit) || limit <= 0) return;
    if (value >= limit) out.push({ key, value, limit, severity: value >= limit * 1.1 ? 'crit' : 'warn' });
    else if (value >= limit * 0.95) out.push({ key, value, limit, severity: 'warn' });
  };
  check('cpuTempC', sample.cpuTempC, thresholds.cpuTempC);
  check('gpuTempC', sample.gpuTempC, thresholds.gpuTempC);
  check('cpuLoad', sample.cpuLoad, thresholds.cpuLoad);
  check('ramPct', sample.ramPct ?? (sample.ramTotal && sample.ramUsed ? (sample.ramUsed / sample.ramTotal) * 100 : null), thresholds.ramPct);
  if (frametimeMs !== null && Number.isFinite(frametimeMs)) check('frametimeMs', frametimeMs, thresholds.frametimeMs);
  if (out.length > 1) {
    // Kritische vor Warnungen sortieren
    out.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'crit' ? -1 : 1));
  }
  return out;
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",;\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function samplesToCsv(samples: SessionSample[]): string {
  const header = [
    'timestamp_iso',
    'ts_ms',
    'fps',
    'frametime_ms',
    'cpu_pct',
    'gpu_pct',
    'cpu_temp_c',
    'gpu_temp_c',
    'ram_pct',
    'ram_used_bytes',
    'vram_used_bytes',
    'disk_active_pct',
    'net_rx_bytes_per_s',
    'net_tx_bytes_per_s',
  ];
  const lines = [header.join(',')];
  for (const s of samples) {
    lines.push(
      [
        csvCell(new Date(s.ts).toISOString()),
        csvCell(s.ts),
        csvCell(Number.isFinite(s.fps) ? s.fps.toFixed(1) : ''),
        csvCell(Number.isFinite(s.frametimeMs) ? s.frametimeMs.toFixed(2) : ''),
        csvCell(s.cpuPct !== null ? s.cpuPct.toFixed(1) : ''),
        csvCell(s.gpuPct !== null ? s.gpuPct.toFixed(1) : ''),
        csvCell(s.cpuTempC !== null ? s.cpuTempC.toFixed(1) : ''),
        csvCell(s.gpuTempC !== null ? s.gpuTempC.toFixed(1) : ''),
        csvCell(s.ramPct !== null ? s.ramPct.toFixed(1) : ''),
        csvCell(s.ramUsed !== null ? Math.round(s.ramUsed) : ''),
        csvCell(s.vramUsed !== null ? Math.round(s.vramUsed) : ''),
        csvCell(s.diskActivePct !== null ? s.diskActivePct.toFixed(1) : ''),
        csvCell(s.netRxBps !== null ? Math.round(s.netRxBps) : ''),
        csvCell(s.netTxBps !== null ? Math.round(s.netTxBps) : ''),
      ].join(','),
    );
  }
  return lines.join('\r\n') + '\r\n';
}

export interface ComparisonRow {
  key: string;
  a: number | null;
  b: number | null;
  delta: number | null;
}

export function compareSessions(a: SessionSummary, b: SessionSummary): ComparisonRow[] {
  const row = (key: string, x: number | null, y: number | null): ComparisonRow => ({
    key,
    a: x,
    b: y,
    delta: x !== null && y !== null ? y - x : null,
  });
  return [
    row('avgFps', a.avgFps, b.avgFps),
    row('low1Fps', a.low1Fps, b.low1Fps),
    row('low01Fps', a.low01Fps, b.low01Fps),
    row('avgFrametimeMs', a.avgFrametimeMs, b.avgFrametimeMs),
    row('avgCpuPct', a.avgCpuPct, b.avgCpuPct),
    row('avgGpuPct', a.avgGpuPct, b.avgGpuPct),
    row('maxCpuTempC', a.maxCpuTempC, b.maxCpuTempC),
    row('maxGpuTempC', a.maxGpuTempC, b.maxGpuTempC),
    row('avgRamPct', a.avgRamPct, b.avgRamPct),
    row('durationSeconds', a.durationSeconds, b.durationSeconds),
  ];
}

/** Speichert große Aufzeichnungen kompakt: höchstens maxPoints Stichproben. */
export function downsampleSamples(samples: SessionSample[], maxPoints = 600): SessionSample[] {
  if (samples.length <= maxPoints) return samples.slice();
  const out: SessionSample[] = [];
  const step = (samples.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) out.push(samples[Math.round(i * step)]);
  return out;
}

export function normalizeThresholds(raw: unknown): Thresholds {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Thresholds>;
  const num = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? clamp(n, min, max) : fallback;
  };
  return {
    cpuTempC: num(r.cpuTempC, 40, 115, DEFAULT_THRESHOLDS.cpuTempC),
    gpuTempC: num(r.gpuTempC, 40, 115, DEFAULT_THRESHOLDS.gpuTempC),
    cpuLoad: num(r.cpuLoad, 30, 100, DEFAULT_THRESHOLDS.cpuLoad),
    ramPct: num(r.ramPct, 30, 100, DEFAULT_THRESHOLDS.ramPct),
    frametimeMs: num(r.frametimeMs, 4, 200, DEFAULT_THRESHOLDS.frametimeMs),
  };
}

const POSITIONS: OverlayConfig['position'][] = ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'center', 'free'];

export function normalizeOverlayConfig(raw: unknown): OverlayConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<OverlayConfig>;
  const m = (r.metrics && typeof r.metrics === 'object' ? r.metrics : {}) as Partial<OverlayMetrics>;
  const mod = (r.modules && typeof r.modules === 'object' ? r.modules : {}) as Partial<OverlayModules>;
  const num = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? clamp(n, min, max) : fallback;
  };
  return {
    enabled: !!r.enabled,
    position: POSITIONS.includes(r.position as OverlayConfig['position']) ? (r.position as OverlayConfig['position']) : 'top-left',
    x: Math.round(num(r.x, -4000, 12000, DEFAULT_OVERLAY_CONFIG.x)),
    y: Math.round(num(r.y, -4000, 12000, DEFAULT_OVERLAY_CONFIG.y)),
    width: Math.round(num(r.width, 220, 800, DEFAULT_OVERLAY_CONFIG.width)),
    height: Math.round(num(r.height, 90, 700, DEFAULT_OVERLAY_CONFIG.height)),
    opacity: num(r.opacity, 0.25, 1, DEFAULT_OVERLAY_CONFIG.opacity),
    mode: r.mode === 'extended' || r.mode === 'combined' ? r.mode : 'compact',
    metrics: {
      fps: m.fps !== undefined ? !!m.fps : true,
      frametime: m.frametime !== undefined ? !!m.frametime : true,
      cpu: m.cpu !== undefined ? !!m.cpu : true,
      gpu: m.gpu !== undefined ? !!m.gpu : true,
      ram: m.ram !== undefined ? !!m.ram : true,
      temp: m.temp !== undefined ? !!m.temp : true,
    },
    modules: {
      clock: mod.clock !== undefined ? !!mod.clock : true,
      notes: mod.notes !== undefined ? !!mod.notes : true,
      companion: mod.companion !== undefined ? !!mod.companion : true,
    },
    notesText: typeof r.notesText === 'string' ? r.notesText.slice(0, 500) : '',
    hotkeyToggle: typeof r.hotkeyToggle === 'string' ? r.hotkeyToggle.slice(0, 80) : DEFAULT_OVERLAY_CONFIG.hotkeyToggle,
    hotkeyRecord: typeof r.hotkeyRecord === 'string' ? r.hotkeyRecord.slice(0, 80) : DEFAULT_OVERLAY_CONFIG.hotkeyRecord,
  };
}

export function buildSessionSample(
  ts: number,
  fps: number,
  frametimeMs: number,
  sample: MonitorSample | null,
): SessionSample {
  return {
    ts,
    fps: Number.isFinite(fps) ? fps : 0,
    frametimeMs: Number.isFinite(frametimeMs) ? frametimeMs : 0,
    cpuPct: sample && sample.cpuLoad !== null && Number.isFinite(sample.cpuLoad) ? sample.cpuLoad : null,
    gpuPct: sample && sample.gpuUtil !== null && Number.isFinite(sample.gpuUtil) ? sample.gpuUtil : null,
    cpuTempC: sample && sample.cpuTempC !== null && Number.isFinite(sample.cpuTempC) ? sample.cpuTempC : null,
    gpuTempC: sample && sample.gpuTempC !== null && Number.isFinite(sample.gpuTempC) ? sample.gpuTempC : null,
    ramPct:
      sample && sample.ramPct !== undefined && sample.ramPct !== null && Number.isFinite(sample.ramPct)
        ? sample.ramPct
        : sample && sample.ramTotal && sample.ramUsed
          ? (sample.ramUsed / sample.ramTotal) * 100
          : null,
    ramUsed: sample && sample.ramUsed !== null ? sample.ramUsed : null,
    vramUsed: sample && sample.gpuVramUsed !== undefined && sample.gpuVramUsed !== null ? sample.gpuVramUsed : null,
    diskActivePct:
      sample && sample.diskActivePct !== undefined && sample.diskActivePct !== null && Number.isFinite(sample.diskActivePct)
        ? sample.diskActivePct
        : null,
    netRxBps: sample && sample.netRxBps !== undefined && sample.netRxBps !== null && Number.isFinite(sample.netRxBps) ? sample.netRxBps : null,
    netTxBps: sample && sample.netTxBps !== undefined && sample.netTxBps !== null && Number.isFinite(sample.netTxBps) ? sample.netTxBps : null,
  };
}
