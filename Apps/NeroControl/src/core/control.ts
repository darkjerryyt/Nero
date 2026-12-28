/* NeroControl – framework-freier Kern: Kalibrierung, Driftanalyse, Profile, Simulation. */

export type CurveType = 'linear' | 'exponential' | 'smooth';

export interface StickCalibration {
  innerDeadzoneX: number;
  innerDeadzoneY: number;
  outerDeadzone: number;
  curve: CurveType;
  exponent: number;
  antiDeadzone: number;
  centerOffsetX: number;
  centerOffsetY: number;
  /** Dynamische Deadzone: erweitert die Deadzone bis dynamicDeadzoneMax um 3 × noiseEstimate. */
  dynamicDeadzone: boolean;
  dynamicDeadzoneMax: number;
  /** Gemessene Ruhe-Rausch-RMS (0..0.5), von analyzeRestCalibration empfohlen. */
  noiseEstimate: number;
}

export interface TriggerCalibration {
  deadzone: number;
  curve: CurveType;
  exponent: number;
}

export interface ControllerCalibration {
  left: StickCalibration;
  right: StickCalibration;
  triggerLeft: TriggerCalibration;
  triggerRight: TriggerCalibration;
}

export interface VibrationSettings {
  left: number;
  right: number;
  durationMs: number;
}

export interface ControlProfile {
  id: string;
  name: string;
  builtin: boolean;
  gameProcesses: string[];
  calibration: ControllerCalibration;
  vibration: VibrationSettings;
  buttonMap: Record<string, string>;
}

export interface PadButton {
  pressed: boolean;
  value: number;
}

export interface PadSnapshot {
  index: number;
  id: string;
  name: string;
  mapping: string;
  connected: boolean;
  axes: number[];
  buttons: PadButton[];
  timestamp: number;
  simulated: boolean;
  connection: string;
}

export interface StickSample {
  t: number;
  x: number;
  y: number;
}

export interface StickDriftStats {
  count: number;
  durationMs: number;
  meanX: number;
  meanY: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  spreadX: number;
  spreadY: number;
  offset: number;
  rms: number;
  maxDeviation: number;
  driftStrength: number;
  directionDeg: number;
  stability: number;
  jumps: number;
  dropouts: number;
  samplesPerSecond: number;
}

export type DriftLevel = 'ok' | 'warn' | 'critical';

export interface DriftAssessment {
  level: DriftLevel;
  labelDe: string;
  labelEn: string;
  reasonsDe: string[];
  reasonsEn: string[];
}

export interface TriggerStats {
  count: number;
  min: number;
  max: number;
  range: number;
  mean: number;
  stdDev: number;
  peak: number;
  releaseMs: number | null;
  activeChanges: number;
  current: number;
}

export interface ReturnAnalysis {
  deflected: boolean;
  peakMagnitude: number;
  timeToReturnMs: number | null;
  restMagnitude: number;
}

export interface LatencySummary {
  count: number;
  avg: number;
  min: number;
  max: number;
  stdDev: number;
  p95: number;
  p99: number;
  dropped: number;
}

export interface DriftReport {
  schema: 'nerocontrol-drift-1';
  id: string;
  createdAt: number;
  model: string;
  simulated: boolean;
  durationMs: number;
  conditions: string;
  left: StickDriftStats;
  right: StickDriftStats;
  leftRating: DriftAssessment;
  rightRating: DriftAssessment;
  recommendation: { left: number; right: number };
  samplesLeft: number;
  samplesRight: number;
}

export const BUTTON_LABELS_DE = [
  'A / ✕',
  'B / ○',
  'X / □',
  'Y / △',
  'LB / L1',
  'RB / R1',
  'LT / L2 (Trigger)',
  'RT / R2 (Trigger)',
  'Back / Share',
  'Start / Options',
  'Linker Stick-Klick',
  'Rechter Stick-Klick',
  'D-Pad Oben',
  'D-Pad Unten',
  'D-Pad Links',
  'D-Pad Rechts',
  'Guide / Home',
];

export const BUTTON_LABELS_EN = [
  'A / Cross',
  'B / Circle',
  'X / Square',
  'Y / Triangle',
  'LB / L1',
  'RB / R1',
  'LT / L2 (Trigger)',
  'RT / R2 (Trigger)',
  'Back / Share',
  'Start / Options',
  'Left stick click',
  'Right stick click',
  'D-Pad Up',
  'D-Pad Down',
  'D-Pad Left',
  'D-Pad Right',
  'Guide / Home',
];

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function roundTo(value: number, digits = 3): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

export function defaultStickCalibration(): StickCalibration {
  return {
    innerDeadzoneX: 0.08,
    innerDeadzoneY: 0.08,
    outerDeadzone: 1,
    curve: 'linear',
    exponent: 2,
    antiDeadzone: 0,
    centerOffsetX: 0,
    centerOffsetY: 0,
    dynamicDeadzone: false,
    dynamicDeadzoneMax: 0.08,
    noiseEstimate: 0,
  };
}

export function normalizeStickCalibration(raw: Partial<StickCalibration> | undefined | null): StickCalibration {
  const base = defaultStickCalibration();
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    ...base,
    ...src,
    innerDeadzoneX: clamp(Number.isFinite(Number(src.innerDeadzoneX)) ? Number(src.innerDeadzoneX) : base.innerDeadzoneX, 0, 0.9),
    innerDeadzoneY: clamp(Number.isFinite(Number(src.innerDeadzoneY)) ? Number(src.innerDeadzoneY) : base.innerDeadzoneY, 0, 0.9),
    outerDeadzone: clamp(Number.isFinite(Number(src.outerDeadzone)) ? Number(src.outerDeadzone) : base.outerDeadzone, 0.5, 1),
    exponent: clamp(Number.isFinite(Number(src.exponent)) ? Number(src.exponent) : base.exponent, 0.2, 4),
    antiDeadzone: clamp(Number.isFinite(Number(src.antiDeadzone)) ? Number(src.antiDeadzone) : base.antiDeadzone, 0, 0.5),
    centerOffsetX: clamp(Number.isFinite(Number(src.centerOffsetX)) ? Number(src.centerOffsetX) : base.centerOffsetX, -0.5, 0.5),
    centerOffsetY: clamp(Number.isFinite(Number(src.centerOffsetY)) ? Number(src.centerOffsetY) : base.centerOffsetY, -0.5, 0.5),
    dynamicDeadzone: src.dynamicDeadzone === true,
    dynamicDeadzoneMax: clamp(Number.isFinite(Number(src.dynamicDeadzoneMax)) ? Number(src.dynamicDeadzoneMax) : base.dynamicDeadzoneMax, 0, 0.3),
    noiseEstimate: clamp(Number.isFinite(Number(src.noiseEstimate)) ? Number(src.noiseEstimate) : base.noiseEstimate, 0, 0.5),
  };
}

/** Wirksame innere Deadzone je Achse inklusive optionaler dynamischer Erweiterung. */
export function effectiveDeadzone(cfg: StickCalibration, axis: 'x' | 'y'): number {
  const base = axis === 'x' ? cfg.innerDeadzoneX : cfg.innerDeadzoneY;
  if (!cfg.dynamicDeadzone) return base;
  const noise = clamp(Number.isFinite(cfg.noiseEstimate) ? cfg.noiseEstimate : 0, 0, 0.3);
  const maxExtra = clamp(Number.isFinite(cfg.dynamicDeadzoneMax) ? cfg.dynamicDeadzoneMax : 0, 0, 0.3);
  return clamp(base + Math.min(maxExtra, noise * 3), 0, 0.9);
}

export function defaultTriggerCalibration(): TriggerCalibration {
  return { deadzone: 0.05, curve: 'linear', exponent: 1.5 };
}

export function defaultCalibration(): ControllerCalibration {
  return {
    left: defaultStickCalibration(),
    right: defaultStickCalibration(),
    triggerLeft: defaultTriggerCalibration(),
    triggerRight: defaultTriggerCalibration(),
  };
}

function profile(
  id: string,
  name: string,
  left: Partial<StickCalibration>,
  right: Partial<StickCalibration>,
  triggerLeft: Partial<TriggerCalibration>,
  triggerRight: Partial<TriggerCalibration>,
  vibration: Partial<VibrationSettings> = {},
): ControlProfile {
  return {
    id,
    name,
    builtin: true,
    gameProcesses: [],
    calibration: {
      left: { ...defaultStickCalibration(), ...left },
      right: { ...defaultStickCalibration(), ...right },
      triggerLeft: { ...defaultTriggerCalibration(), ...triggerLeft },
      triggerRight: { ...defaultTriggerCalibration(), ...triggerRight },
    },
    vibration: { left: 0.65, right: 0.65, durationMs: 350, ...vibration },
    buttonMap: {},
  };
}

export const DEFAULT_BUTTON_MAP: Record<string, string> = {
  '0': 'A',
  '1': 'B',
  '2': 'X',
  '3': 'Y',
  '4': 'LB',
  '5': 'RB',
  '6': 'LT',
  '7': 'RT',
  '8': 'Back',
  '9': 'Start',
  '10': 'LS',
  '11': 'RS',
  '12': 'D-Up',
  '13': 'D-Down',
  '14': 'D-Left',
  '15': 'D-Right',
  '16': 'Guide',
};

export function builtinProfiles(): ControlProfile[] {
  return [
    profile('builtin-fps', 'FPS', { innerDeadzoneX: 0.05, innerDeadzoneY: 0.05, outerDeadzone: 0.95, curve: 'exponential', exponent: 1.8 }, { innerDeadzoneX: 0.05, innerDeadzoneY: 0.05, outerDeadzone: 0.95, curve: 'exponential', exponent: 1.8 }, { deadzone: 0.03, curve: 'exponential', exponent: 1.5 }, { deadzone: 0.03, curve: 'exponential', exponent: 1.5 }),
    profile('builtin-racing', 'Racing', { innerDeadzoneX: 0.03, innerDeadzoneY: 0.03, outerDeadzone: 1, curve: 'smooth' }, { innerDeadzoneX: 0.03, innerDeadzoneY: 0.03, outerDeadzone: 1, curve: 'smooth' }, { deadzone: 0.04, curve: 'exponential', exponent: 1.3 }, { deadzone: 0.04, curve: 'exponential', exponent: 1.3 }),
    profile('builtin-platform', 'Plattformspiele', { innerDeadzoneX: 0.1, innerDeadzoneY: 0.1, outerDeadzone: 0.98, curve: 'linear' }, { innerDeadzoneX: 0.1, innerDeadzoneY: 0.1, outerDeadzone: 0.98, curve: 'linear' }, { deadzone: 0.06, curve: 'linear' }, { deadzone: 0.06, curve: 'linear' }),
    profile('builtin-simulation', 'Simulation', { innerDeadzoneX: 0.04, innerDeadzoneY: 0.04, outerDeadzone: 1, curve: 'smooth' }, { innerDeadzoneX: 0.04, innerDeadzoneY: 0.04, outerDeadzone: 1, curve: 'smooth' }, { deadzone: 0.05, curve: 'smooth' }, { deadzone: 0.05, curve: 'smooth' }),
    profile('builtin-fighting', 'Fighting Games', { innerDeadzoneX: 0.12, innerDeadzoneY: 0.12, outerDeadzone: 0.96, curve: 'linear', antiDeadzone: 0.05 }, { innerDeadzoneX: 0.12, innerDeadzoneY: 0.12, outerDeadzone: 0.96, curve: 'linear', antiDeadzone: 0.05 }, { deadzone: 0.05, curve: 'linear' }, { deadzone: 0.05, curve: 'linear' }),
    profile('builtin-general', 'Allgemeine Nutzung', {}, {}, {}, {}),
  ];
}

export function cloneProfile(p: ControlProfile): ControlProfile {
  return {
    ...p,
    gameProcesses: [...p.gameProcesses],
    calibration: {
      left: { ...p.calibration.left },
      right: { ...p.calibration.right },
      triggerLeft: { ...p.calibration.triggerLeft },
      triggerRight: { ...p.calibration.triggerRight },
    },
    vibration: { ...p.vibration },
    buttonMap: { ...p.buttonMap },
  };
}

export function curveValue(t: number, curve: CurveType, exponent: number): number {
  const v = clamp(t, 0, 1);
  if (curve === 'exponential') return Math.pow(v, clamp(Number.isFinite(exponent) ? exponent : 2, 0.2, 4));
  if (curve === 'smooth') return v * v * (3 - 2 * v);
  return v;
}

function normalizeAxis(value: number, deadzone: number, cfg: StickCalibration): number {
  const raw = clamp(Number.isFinite(value) ? value : 0, -1, 1);
  const dz = clamp(Number.isFinite(deadzone) ? deadzone : 0, 0, 0.9);
  const abs = Math.abs(raw);
  if (abs <= dz) return 0;
  let t = (abs - dz) / (1 - dz);
  const outer = clamp(Number.isFinite(cfg.outerDeadzone) ? cfg.outerDeadzone : 1, dz + 0.05, 1);
  t = clamp(t / outer, 0, 1);
  t = curveValue(t, cfg.curve, cfg.exponent);
  const anti = clamp(Number.isFinite(cfg.antiDeadzone) ? cfg.antiDeadzone : 0, 0, 0.5);
  if (anti > 0 && t > 0) t = anti + (1 - anti) * t;
  return Math.sign(raw) * clamp(t, 0, 1);
}

export function normalizeStick(rawX: number, rawY: number, cfg: StickCalibration): { x: number; y: number; magnitudeRaw: number; magnitudeOut: number } {
  const cx = clamp(Number.isFinite(cfg.centerOffsetX) ? cfg.centerOffsetX : 0, -0.5, 0.5);
  const cy = clamp(Number.isFinite(cfg.centerOffsetY) ? cfg.centerOffsetY : 0, -0.5, 0.5);
  const x = clamp(rawX - cx, -1, 1);
  const y = clamp(rawY - cy, -1, 1);
  const outX = normalizeAxis(x, effectiveDeadzone(cfg, 'x'), cfg);
  const outY = normalizeAxis(y, effectiveDeadzone(cfg, 'y'), cfg);
  return { x: outX, y: outY, magnitudeRaw: Math.hypot(x, y), magnitudeOut: Math.hypot(outX, outY) };
}

export function normalizeTrigger(value: number, cfg: TriggerCalibration): number {
  const v = clamp(Number.isFinite(value) ? value : 0, 0, 1);
  const dz = clamp(Number.isFinite(cfg.deadzone) ? cfg.deadzone : 0, 0, 0.9);
  if (v <= dz) return 0;
  const t = (v - dz) / (1 - dz);
  return clamp(curveValue(t, cfg.curve, cfg.exponent), 0, 1);
}

/* ------------------------------ Statistik ------------------------------ */

export function computeDriftStats(samples: StickSample[], expectedDtMs = 50): StickDriftStats {
  const nums = samples.filter((s) => Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.t));
  if (!nums.length) {
    return {
      count: 0,
      durationMs: 0,
      meanX: 0,
      meanY: 0,
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      spreadX: 0,
      spreadY: 0,
      offset: 0,
      rms: 0,
      maxDeviation: 0,
      driftStrength: 0,
      directionDeg: 0,
      stability: 1,
      jumps: 0,
      dropouts: 0,
      samplesPerSecond: 0,
    };
  }
  let sumX = 0;
  let sumY = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const s of nums) {
    sumX += s.x;
    sumY += s.y;
    minX = Math.min(minX, s.x);
    maxX = Math.max(maxX, s.x);
    minY = Math.min(minY, s.y);
    maxY = Math.max(maxY, s.y);
  }
  const n = nums.length;
  const meanX = sumX / n;
  const meanY = sumY / n;
  let sq = 0;
  let maxDeviation = 0;
  let jumps = 0;
  let dropouts = 0;
  const maxGap = Math.max(250, expectedDtMs * 3.5);
  for (let i = 0; i < n; i++) {
    const dx = nums[i].x - meanX;
    const dy = nums[i].y - meanY;
    sq += dx * dx + dy * dy;
    maxDeviation = Math.max(maxDeviation, Math.hypot(dx, dy));
    if (i > 0) {
      const dt = nums[i].t - nums[i - 1].t;
      if (dt > maxGap) dropouts++;
      if (dt >= 0 && dt < 400 && Math.hypot(nums[i].x - nums[i - 1].x, nums[i].y - nums[i - 1].y) > 0.25) jumps++;
    }
  }
  const rms = Math.sqrt(sq / n);
  const offset = Math.hypot(meanX, meanY);
  const durationMs = Math.max(0, nums[n - 1].t - nums[0].t);
  const driftStrength = offset + rms;
  return {
    count: n,
    durationMs,
    meanX,
    meanY,
    minX,
    maxX,
    minY,
    maxY,
    spreadX: maxX - minX,
    spreadY: maxY - minY,
    offset,
    rms,
    maxDeviation,
    driftStrength,
    directionDeg: (Math.atan2(meanY, meanX) * 180) / Math.PI,
    stability: 1 / (1 + 20 * rms),
    jumps,
    dropouts,
    samplesPerSecond: durationMs > 0 ? (n - 1) / (durationMs / 1000) : 0,
  };
}

export function driftDirectionLabel(deg: number, lang: 'de' | 'en'): string {
  const a = ((deg % 360) + 360) % 360;
  const namesDe = ['Rechts', 'Unten rechts', 'Unten', 'Unten links', 'Links', 'Oben links', 'Oben', 'Oben rechts'];
  const namesEn = ['Right', 'Lower right', 'Down', 'Lower left', 'Left', 'Upper left', 'Up', 'Upper right'];
  const idx = Math.round(a / 45) % 8;
  return (lang === 'de' ? namesDe : namesEn)[idx];
}

export function assessDrift(stats: StickDriftStats): DriftAssessment {
  const reasonsDe: string[] = [];
  const reasonsEn: string[] = [];
  let level: DriftLevel = 'ok';
  const bump = (l: DriftLevel) => {
    if (l === 'critical' || (l === 'warn' && level === 'ok')) level = l;
  };
  if (stats.count < 10) {
    return {
      level: 'warn',
      labelDe: 'Zu wenige Messwerte',
      labelEn: 'Not enough samples',
      reasonsDe: [`Nur ${stats.count} Messwerte – mindestens 10 nötig.`],
      reasonsEn: [`Only ${stats.count} samples – at least 10 required.`],
    };
  }
  if (stats.offset > 0.15) {
    bump('critical');
    reasonsDe.push(`Mittelpunkt weicht um ${stats.offset.toFixed(3)} von der Mitte ab (> 0,150).`);
    reasonsEn.push(`Mean center deviates by ${stats.offset.toFixed(3)} (> 0.150).`);
  } else if (stats.offset > 0.08) {
    bump('warn');
    reasonsDe.push(`Mittelpunkt weicht um ${stats.offset.toFixed(3)} ab (> 0,080).`);
    reasonsEn.push(`Mean center deviates by ${stats.offset.toFixed(3)} (> 0.080).`);
  }
  if (stats.rms > 0.05) {
    bump('critical');
    reasonsDe.push(`Ruhe-Schwankung RMS ${stats.rms.toFixed(3)} (> 0,050).`);
    reasonsEn.push(`Rest fluctuation RMS ${stats.rms.toFixed(3)} (> 0.050).`);
  } else if (stats.rms > 0.02) {
    bump('warn');
    reasonsDe.push(`Ruhe-Schwankung RMS ${stats.rms.toFixed(3)} (> 0,020).`);
    reasonsEn.push(`Rest fluctuation RMS ${stats.rms.toFixed(3)} (> 0.020).`);
  }
  if (stats.jumps > 2) {
    bump('warn');
    reasonsDe.push(`${stats.jumps} Sprünge > 0,25 zwischen Messwerten erkannt.`);
    reasonsEn.push(`${stats.jumps} jumps > 0.25 between samples detected.`);
  }
  if (stats.dropouts > 0) {
    bump('warn');
    reasonsDe.push(`${stats.dropouts} Aussetzer (> ${Math.round(Math.max(250, 50 * 3.5))} ms Abstand) erkannt.`);
    reasonsEn.push(`${stats.dropouts} gaps detected.`);
  }
  if (!reasonsDe.length) {
    reasonsDe.push('Mittelpunkt, Ruhe-Schwankung und Signalverlauf liegen innerhalb der Schwellenwerte.');
    reasonsEn.push('Center, rest fluctuation and signal continuity are within thresholds.');
  }
  const labels: Record<DriftLevel, { de: string; en: string }> = {
    ok: { de: 'Unauffällig', en: 'Normal' },
    warn: { de: 'Grenzwertig', en: 'Borderline' },
    critical: { de: 'Auffällig', en: 'Noticeable' },
  };
  return { level, labelDe: labels[level].de, labelEn: labels[level].en, reasonsDe, reasonsEn };
}

export function recommendDeadzone(stats: StickDriftStats): number {
  const base = 0.08 + stats.offset * 1.5 + stats.rms * 3 + stats.maxDeviation * 0.5;
  return roundTo(clamp(Math.max(base, stats.maxDeviation + 0.03, 0.08), 0.08, 0.4), 2);
}

export function analyzeReturn(samples: StickSample[], threshold = 0.12): ReturnAnalysis {
  if (!samples.length) return { deflected: false, peakMagnitude: 0, timeToReturnMs: null, restMagnitude: 0 };
  let peakIdx = 0;
  let peakMag = 0;
  for (let i = 0; i < samples.length; i++) {
    const m = Math.hypot(samples[i].x, samples[i].y);
    if (m > peakMag) {
      peakMag = m;
      peakIdx = i;
    }
  }
  const tail = samples.slice(-10);
  const restMagnitude = tail.reduce((a, s) => a + Math.hypot(s.x, s.y), 0) / Math.max(1, tail.length);
  if (peakMag < 0.5) return { deflected: false, peakMagnitude: peakMag, timeToReturnMs: null, restMagnitude };
  let returnIdx: number | null = null;
  for (let i = peakIdx + 1; i < samples.length; i++) {
    if (Math.hypot(samples[i].x, samples[i].y) <= threshold) {
      returnIdx = i;
      break;
    }
  }
  return {
    deflected: true,
    peakMagnitude: peakMag,
    timeToReturnMs: returnIdx === null ? null : Math.max(0, samples[returnIdx].t - samples[peakIdx].t),
    restMagnitude,
  };
}

export function analyzeTriggerSamples(samples: { t: number; v: number }[], deadzone = 0.05): TriggerStats {
  const nums = samples.filter((s) => Number.isFinite(s.v) && Number.isFinite(s.t));
  if (!nums.length) {
    return { count: 0, min: 0, max: 0, range: 0, mean: 0, stdDev: 0, peak: 0, releaseMs: null, activeChanges: 0, current: 0 };
  }
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let peakIdx = 0;
  let peak = 0;
  let changes = 0;
  for (let i = 0; i < nums.length; i++) {
    const v = clamp(nums[i].v, 0, 1);
    min = Math.min(min, v);
    max = Math.max(max, v);
    sum += v;
    if (v > peak) {
      peak = v;
      peakIdx = i;
    }
    if (i > 0 && Math.abs(v - nums[i - 1].v) > 0.01) changes++;
  }
  const mean = sum / nums.length;
  const variance = nums.length > 1 ? nums.reduce((a, s) => a + (clamp(s.v, 0, 1) - mean) ** 2, 0) / (nums.length - 1) : 0;
  let releaseMs: number | null = null;
  if (peak >= 0.5) {
    for (let i = peakIdx + 1; i < nums.length; i++) {
      if (nums[i].v <= deadzone) {
        releaseMs = Math.max(0, nums[i].t - nums[peakIdx].t);
        break;
      }
    }
  }
  return {
    count: nums.length,
    min,
    max,
    range: max - min,
    mean,
    stdDev: Math.sqrt(variance),
    peak,
    releaseMs,
    activeChanges: changes,
    current: clamp(nums[nums.length - 1].v, 0, 1),
  };
}

export function summarizeLatency(intervalsMs: number[]): LatencySummary {
  const nums = intervalsMs.filter((v) => Number.isFinite(v) && v >= 0);
  if (!nums.length) return { count: 0, avg: 0, min: 0, max: 0, stdDev: 0, p95: 0, p99: 0, dropped: 0 };
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  const variance = nums.length > 1 ? nums.reduce((a, b) => a + (b - mean) ** 2, 0) / (nums.length - 1) : 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * (sorted.length - 1)))];
  return {
    count: nums.length,
    avg: mean,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    stdDev: Math.sqrt(variance),
    p95: pct(0.95),
    p99: pct(0.99),
    dropped: nums.filter((v) => v > 25).length,
  };
}

export function validateProfile(raw: unknown): { ok: boolean; errors: string[]; profile?: ControlProfile } {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') return { ok: false, errors: ['Kein Objekt'] };
  const p = raw as Partial<ControlProfile>;
  if (typeof p.id !== 'string' || !p.id.trim()) errors.push('id fehlt');
  if (typeof p.name !== 'string' || !p.name.trim()) errors.push('name fehlt');
  const cal = p.calibration as Partial<ControllerCalibration> | undefined;
  if (!cal || typeof cal !== 'object') errors.push('calibration fehlt');
  const checkStick = (side: StickCalibration | undefined, name: string) => {
    if (!side || typeof side !== 'object') {
      errors.push(`${name} fehlt`);
      return;
    }
    for (const key of ['innerDeadzoneX', 'innerDeadzoneY', 'outerDeadzone', 'exponent', 'antiDeadzone', 'centerOffsetX', 'centerOffsetY'] as const) {
      if (typeof side[key] !== 'number' || !Number.isFinite(side[key])) errors.push(`${name}.${key} ungültig`);
    }
    if (side.innerDeadzoneX < 0 || side.innerDeadzoneX > 0.9) errors.push(`${name}.innerDeadzoneX außerhalb 0..0.9`);
    if (side.innerDeadzoneY < 0 || side.innerDeadzoneY > 0.9) errors.push(`${name}.innerDeadzoneY außerhalb 0..0.9`);
    if (side.outerDeadzone < 0.5 || side.outerDeadzone > 1) errors.push(`${name}.outerDeadzone außerhalb 0.5..1`);
    if (!['linear', 'exponential', 'smooth'].includes(side.curve)) errors.push(`${name}.curve ungültig`);
    // Optionale Felder aus Version 1.1.0 (alte Profile bleiben gültig).
    if (side.dynamicDeadzone !== undefined && typeof side.dynamicDeadzone !== 'boolean') errors.push(`${name}.dynamicDeadzone ungültig`);
    if (side.dynamicDeadzoneMax !== undefined && (typeof side.dynamicDeadzoneMax !== 'number' || !Number.isFinite(side.dynamicDeadzoneMax) || side.dynamicDeadzoneMax < 0 || side.dynamicDeadzoneMax > 0.3)) {
      errors.push(`${name}.dynamicDeadzoneMax außerhalb 0..0.3`);
    }
    if (side.noiseEstimate !== undefined && (typeof side.noiseEstimate !== 'number' || !Number.isFinite(side.noiseEstimate) || side.noiseEstimate < 0 || side.noiseEstimate > 0.5)) {
      errors.push(`${name}.noiseEstimate außerhalb 0..0.5`);
    }
  };
  const checkTrigger = (t: TriggerCalibration | undefined, name: string) => {
    if (!t || typeof t !== 'object') {
      errors.push(`${name} fehlt`);
      return;
    }
    if (typeof t.deadzone !== 'number' || t.deadzone < 0 || t.deadzone > 0.9) errors.push(`${name}.deadzone ungültig`);
    if (!['linear', 'exponential', 'smooth'].includes(t.curve)) errors.push(`${name}.curve ungültig`);
    if (typeof t.exponent !== 'number' || !Number.isFinite(t.exponent)) errors.push(`${name}.exponent ungültig`);
  };
  if (cal && typeof cal === 'object') {
    checkStick(cal.left, 'left');
    checkStick(cal.right, 'right');
    checkTrigger(cal.triggerLeft, 'triggerLeft');
    checkTrigger(cal.triggerRight, 'triggerRight');
  }
  const vib = p.vibration as Partial<VibrationSettings> | undefined;
  if (!vib || typeof vib !== 'object' || typeof vib.left !== 'number' || typeof vib.right !== 'number' || typeof vib.durationMs !== 'number') {
    errors.push('vibration ungültig');
  }
  if (!Array.isArray(p.gameProcesses) || p.gameProcesses.some((g) => typeof g !== 'string')) errors.push('gameProcesses ungültig');
  if (!p.buttonMap || typeof p.buttonMap !== 'object') errors.push('buttonMap ungültig');
  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    profile: {
      id: p.id!,
      name: p.name!,
      builtin: !!p.builtin,
      gameProcesses: p.gameProcesses as string[],
      calibration: {
        left: normalizeStickCalibration(cal!.left),
        right: normalizeStickCalibration(cal!.right),
        triggerLeft: { ...cal!.triggerLeft! },
        triggerRight: { ...cal!.triggerRight! },
      },
      vibration: { ...(vib as VibrationSettings) },
      buttonMap: { ...(p.buttonMap as Record<string, string>) },
    },
  };
}

export function importProfilesData(raw: unknown): { profiles: ControlProfile[]; errors: string[] } {
  const errors: string[] = [];
  const items: unknown[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { profiles?: unknown[] }).profiles)
      ? (raw as { profiles: unknown[] }).profiles
      : raw && typeof raw === 'object' && 'calibration' in raw
        ? [raw]
        : [];
  if (!items.length) return { profiles: [], errors: ['Keine Profile gefunden'] };
  const profiles: ControlProfile[] = [];
  items.forEach((item, i) => {
    const res = validateProfile(item);
    if (res.ok && res.profile) profiles.push(res.profile);
    else errors.push(`Profil ${i + 1}: ${res.errors.join(', ')}`);
  });
  return { profiles, errors };
}

export function buildDriftReport(input: {
  model: string;
  simulated: boolean;
  conditions: string;
  left: StickSample[];
  right: StickSample[];
  expectedDtMs?: number;
}): DriftReport {
  const left = computeDriftStats(input.left, input.expectedDtMs);
  const right = computeDriftStats(input.right, input.expectedDtMs);
  return {
    schema: 'nerocontrol-drift-1',
    id: `drift-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
    model: input.model,
    simulated: input.simulated,
    durationMs: Math.max(left.durationMs, right.durationMs),
    conditions: input.conditions,
    left,
    right,
    leftRating: assessDrift(left),
    rightRating: assessDrift(right),
    recommendation: { left: recommendDeadzone(left), right: recommendDeadzone(right) },
    samplesLeft: input.left.length,
    samplesRight: input.right.length,
  };
}

/* ------------------------------ Simulation ------------------------------ */

const EMPTY_BUTTONS = 17;

export function simulateSnapshot(timeMs: number): PadSnapshot {
  const t = timeMs / 1000;
  const lx = 0.03 + 0.022 * Math.sin(t * 0.7);
  const ly = -0.02 + 0.016 * Math.cos(t * 0.9);
  const rx = -0.025 + 0.015 * Math.sin(t * 1.1);
  const ry = 0.028 + 0.02 * Math.cos(t * 0.55);
  const lt = clamp(0.5 + 0.5 * Math.sin(t * 0.8), 0, 1);
  const rt = clamp(0.5 + 0.5 * Math.cos(t * 0.65), 0, 1);
  const buttons: PadButton[] = Array.from({ length: EMPTY_BUTTONS }, (_, i) => ({ pressed: false, value: 0 }));
  const cycle = Math.floor(t / 2) % 4;
  const map: Record<number, number> = { 0: cycle === 0 ? 1 : 0, 1: cycle === 1 ? 1 : 0, 2: cycle === 2 ? 1 : 0, 3: cycle === 3 ? 1 : 0 };
  for (const [idx, pressed] of Object.entries(map)) {
    buttons[Number(idx)] = { pressed: pressed === 1, value: pressed };
  }
  buttons[6] = { pressed: lt > 0.15, value: lt };
  buttons[7] = { pressed: rt > 0.15, value: rt };
  buttons[4] = { pressed: Math.floor(t / 3) % 5 === 0, value: Math.floor(t / 3) % 5 === 0 ? 1 : 0 };
  buttons[5] = { pressed: Math.floor(t / 3) % 7 === 0, value: Math.floor(t / 3) % 7 === 0 ? 1 : 0 };
  return {
    index: -1,
    id: 'simulation-nerocontrol',
    name: 'Simulierter Standard-Controller',
    mapping: 'standard',
    connected: true,
    axes: [lx, ly, rx, ry],
    buttons,
    timestamp: timeMs,
    simulated: true,
    connection: 'simulation',
  };
}

export function snapshotFromGamepad(pad: Gamepad, timestamp: number): PadSnapshot {
  const rawId = pad.id || 'Unbekannter Controller';
  const connection = /bluetooth|\bbt\b|wireless/i.test(rawId) ? 'Bluetooth / kabellos (laut Geräte-ID)' : 'USB / unbekannt (laut Geräte-ID)';
  return {
    index: pad.index,
    id: pad.id || `gamepad-${pad.index}`,
    name: cleanGamepadName(rawId),
    mapping: pad.mapping || 'non-standard',
    connected: pad.connected,
    axes: Array.from(pad.axes),
    buttons: pad.buttons.map((b) => ({ pressed: !!b.pressed, value: Number.isFinite(b.value) ? b.value : b.pressed ? 1 : 0 })),
    timestamp,
    simulated: false,
    connection,
  };
}

export function cleanGamepadName(id: string): string {
  const cut = id.split('(')[0].trim();
  return cut || id;
}

export function activeConnectionLabel(snapshot: PadSnapshot): string {
  if (snapshot.simulated) return 'Simulation';
  return snapshot.connection;
}

/* ---------------------- Erweiterte Ruhe-Kalibrierung ---------------------- */

export type CalibrationClassification = 'clean' | 'constant-drift' | 'random-noise' | 'uneven' | 'mixed' | 'insufficient';

export interface CalibrationPeriod {
  index: number;
  count: number;
  meanX: number;
  meanY: number;
  rms: number;
}

export interface CalibrationRecommendation {
  centerOffsetX: number;
  centerOffsetY: number;
  deadzoneX: number;
  deadzoneY: number;
  deadzone: number;
  dynamicDeadzone: boolean;
  dynamicDeadzoneMax: number;
  noiseEstimate: number;
}

export interface CalibrationAnalysis {
  schema: 'nerocontrol-calibration-1';
  side: 'left' | 'right';
  count: number;
  durationMs: number;
  periodMs: number;
  periodCount: number;
  periods: CalibrationPeriod[];
  meanX: number;
  meanY: number;
  offsetX: number;
  offsetY: number;
  offset: number;
  noiseRms: number;
  noiseRmsX: number;
  noiseRmsY: number;
  maxDeviation: number;
  spreadX: number;
  spreadY: number;
  unevenness: number;
  uneven: boolean;
  driftConsistency: number;
  constantDrift: boolean;
  randomNoise: boolean;
  classification: CalibrationClassification;
  labelDe: string;
  labelEn: string;
  recommendation: CalibrationRecommendation;
  confidence: number;
}

function emptyAnalysis(side: 'left' | 'right', periodMs: number): CalibrationAnalysis {
  const rec: CalibrationRecommendation = {
    centerOffsetX: 0,
    centerOffsetY: 0,
    deadzoneX: 0.08,
    deadzoneY: 0.08,
    deadzone: 0.08,
    dynamicDeadzone: false,
    dynamicDeadzoneMax: 0.08,
    noiseEstimate: 0,
  };
  return {
    schema: 'nerocontrol-calibration-1',
    side,
    count: 0,
    durationMs: 0,
    periodMs,
    periodCount: 0,
    periods: [],
    meanX: 0,
    meanY: 0,
    offsetX: 0,
    offsetY: 0,
    offset: 0,
    noiseRms: 0,
    noiseRmsX: 0,
    noiseRmsY: 0,
    maxDeviation: 0,
    spreadX: 0,
    spreadY: 0,
    unevenness: 1,
    uneven: false,
    driftConsistency: 1,
    constantDrift: false,
    randomNoise: false,
    classification: 'insufficient',
    labelDe: 'Zu wenige Messwerte',
    labelEn: 'Not enough samples',
    recommendation: rec,
    confidence: 0,
  };
}

/**
 * Analysiert Ruhemesswerte über mehrere Zeitabschnitte:
 *  - Mittellage (Mittelwert) und Offset je Achse
 *  - konstante Drift (Offset vorhanden, Abschnittsmittel stabil)
 *  - zufälliges Rauschen (RMS / Maximalabweichung)
 *  - ungleichmäßiges Verhalten (X/Y-Anisotropie von Rauschen/Streuung)
 */
export function analyzeRestCalibration(
  samples: StickSample[],
  opts: { side?: 'left' | 'right'; periodMs?: number } = {},
): CalibrationAnalysis {
  const side = opts.side === 'right' ? 'right' : 'left';
  const periodMs = clamp(Number.isFinite(opts.periodMs) ? Number(opts.periodMs) : 2000, 250, 60000);
  const nums = samples.filter((s) => Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.t));
  if (nums.length < 10) return emptyAnalysis(side, periodMs);
  const t0 = nums[0].t;
  const n = nums.length;
  let sumX = 0;
  let sumY = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const s of nums) {
    sumX += s.x;
    sumY += s.y;
    minX = Math.min(minX, s.x);
    maxX = Math.max(maxX, s.x);
    minY = Math.min(minY, s.y);
    maxY = Math.max(maxY, s.y);
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let sqX = 0;
  let sqY = 0;
  let maxDeviation = 0;
  const buckets = new Map<number, { sx: number; sy: number; sq: number; count: number }>();
  for (const s of nums) {
    const dx = s.x - meanX;
    const dy = s.y - meanY;
    sqX += dx * dx;
    sqY += dy * dy;
    maxDeviation = Math.max(maxDeviation, Math.hypot(dx, dy));
    const idx = Math.max(0, Math.floor((s.t - t0) / periodMs));
    const b = buckets.get(idx) || { sx: 0, sy: 0, sq: 0, count: 0 };
    b.sx += s.x;
    b.sy += s.y;
    b.sq += dx * dx + dy * dy;
    b.count += 1;
    buckets.set(idx, b);
  }
  const noiseRmsX = Math.sqrt(sqX / n);
  const noiseRmsY = Math.sqrt(sqY / n);
  const noiseRms = Math.sqrt((sqX + sqY) / (2 * n));
  const durationMs = Math.max(0, nums[n - 1].t - t0);
  const periods: CalibrationPeriod[] = Array.from(buckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([index, b]) => ({
      index,
      count: b.count,
      meanX: b.sx / b.count,
      meanY: b.sy / b.count,
      rms: Math.sqrt(b.sq / b.count),
    }));
  // Stabilität der Abschnittsmittel: kleine Abweichung => konstante Drift.
  let periodDeviation = 0;
  for (const p of periods) periodDeviation += Math.hypot(p.meanX - meanX, p.meanY - meanY);
  periodDeviation = periods.length ? periodDeviation / periods.length : 0;
  const offset = Math.hypot(meanX, meanY);
  const driftConsistency = offset > 0.001 ? clamp(1 - periodDeviation / offset, 0, 1) : 1;
  const constantDrift = periods.length >= 2 ? offset >= 0.03 && driftConsistency >= 0.6 : offset >= 0.06 && noiseRms <= 0.015;
  const randomNoise = noiseRms >= 0.015 || maxDeviation >= 0.06;
  const spreadX = maxX - minX;
  const spreadY = maxY - minY;
  const axisHi = Math.max(noiseRmsX, noiseRmsY);
  const axisLo = Math.min(noiseRmsX, noiseRmsY);
  const unevenness = roundTo(axisHi / Math.max(axisLo, 0.002), 2);
  const uneven = unevenness >= 1.8 && axisHi >= 0.008;
  const flags = [constantDrift, randomNoise, uneven].filter(Boolean).length;
  const classification: CalibrationClassification = flags >= 2 ? 'mixed' : constantDrift ? 'constant-drift' : randomNoise ? 'random-noise' : uneven ? 'uneven' : 'clean';
  const labels: Record<CalibrationClassification, { de: string; en: string }> = {
    clean: { de: 'Unauffällig', en: 'Normal' },
    'constant-drift': { de: 'Konstante Drift', en: 'Constant drift' },
    'random-noise': { de: 'Zufälliges Rauschen', en: 'Random noise' },
    uneven: { de: 'Ungleichmäßig (X/Y)', en: 'Uneven (X/Y)' },
    mixed: { de: 'Mehrere Auffälligkeiten', en: 'Multiple findings' },
    insufficient: { de: 'Zu wenige Messwerte', en: 'Not enough samples' },
  };
  const axisDeadzone = (mean: number, rms: number) => roundTo(clamp(Math.max(0.06 + 1.5 * Math.abs(mean) + 3 * rms, 0.06), 0.05, 0.4), 2);
  const deadzoneX = axisDeadzone(meanX, noiseRmsX);
  const deadzoneY = axisDeadzone(meanY, noiseRmsY);
  const recommendation: CalibrationRecommendation = {
    centerOffsetX: roundTo(clamp(meanX, -0.45, 0.45), 4),
    centerOffsetY: roundTo(clamp(meanY, -0.45, 0.45), 4),
    deadzoneX,
    deadzoneY,
    deadzone: Math.max(deadzoneX, deadzoneY),
    dynamicDeadzone: randomNoise,
    dynamicDeadzoneMax: roundTo(clamp(noiseRms * 3, 0.02, 0.2), 2),
    noiseEstimate: roundTo(clamp(noiseRms, 0, 0.5), 4),
  };
  const confidence = clamp(0.5 * Math.min(1, durationMs / Math.max(1, periodMs * 3)) + 0.5 * Math.min(1, n / 200), 0, 1);
  return {
    schema: 'nerocontrol-calibration-1',
    side,
    count: n,
    durationMs,
    periodMs,
    periodCount: periods.length,
    periods,
    meanX: roundTo(meanX, 5),
    meanY: roundTo(meanY, 5),
    offsetX: roundTo(meanX, 5),
    offsetY: roundTo(meanY, 5),
    offset: roundTo(offset, 5),
    noiseRms: roundTo(noiseRms, 5),
    noiseRmsX: roundTo(noiseRmsX, 5),
    noiseRmsY: roundTo(noiseRmsY, 5),
    maxDeviation: roundTo(maxDeviation, 5),
    spreadX: roundTo(spreadX, 5),
    spreadY: roundTo(spreadY, 5),
    unevenness,
    uneven,
    driftConsistency: roundTo(driftConsistency, 3),
    constantDrift,
    randomNoise,
    classification,
    labelDe: labels[classification].de,
    labelEn: labels[classification].en,
    recommendation,
    confidence: roundTo(confidence, 3),
  };
}

/** Überträgt die Empfehlung einer Kalibrierungsanalyse in eine Stick-Kalibrierung. */
export function calibrationFromAnalysis(base: StickCalibration, analysis: CalibrationAnalysis): StickCalibration {
  const r = analysis.recommendation;
  return {
    ...normalizeStickCalibration(base),
    innerDeadzoneX: clamp(r.deadzoneX, 0.05, 0.4),
    innerDeadzoneY: clamp(r.deadzoneY, 0.05, 0.4),
    centerOffsetX: clamp(r.centerOffsetX, -0.5, 0.5),
    centerOffsetY: clamp(r.centerOffsetY, -0.5, 0.5),
    dynamicDeadzone: r.dynamicDeadzone,
    dynamicDeadzoneMax: clamp(r.dynamicDeadzoneMax, 0, 0.3),
    noiseEstimate: clamp(r.noiseEstimate, 0, 0.5),
  };
}

/* ---------------------- Vorher/Nachher-Vergleich ---------------------- */

export interface CorrectionStats {
  count: number;
  meanX: number;
  meanY: number;
  offset: number;
  rms: number;
  maxAbs: number;
  activeRatio: number;
}

export interface CorrectionComparison {
  count: number;
  before: CorrectionStats;
  after: CorrectionStats;
  improvement: {
    offsetReductionPct: number;
    rmsReductionPct: number;
    outputZeroPctBefore: number;
    outputZeroPctAfter: number;
  };
}

function correctionStats(samples: StickSample[], cfg: StickCalibration): CorrectionStats {
  let sx = 0;
  let sy = 0;
  let maxAbs = 0;
  let active = 0;
  let zeros = 0;
  const outs: { x: number; y: number }[] = [];
  for (const s of samples) {
    const out = normalizeStick(s.x, s.y, cfg);
    outs.push({ x: out.x, y: out.y });
    sx += out.x;
    sy += out.y;
    maxAbs = Math.max(maxAbs, Math.abs(out.x), Math.abs(out.y));
    if (out.x === 0 && out.y === 0) zeros++;
    else active++;
  }
  const n = samples.length || 1;
  const meanX = sx / n;
  const meanY = sy / n;
  let sq = 0;
  for (const o of outs) sq += (o.x - meanX) ** 2 + (o.y - meanY) ** 2;
  return {
    count: samples.length,
    meanX: roundTo(meanX, 5),
    meanY: roundTo(meanY, 5),
    offset: roundTo(Math.hypot(meanX, meanY), 5),
    rms: roundTo(Math.sqrt(sq / n), 5),
    maxAbs: roundTo(maxAbs, 5),
    activeRatio: roundTo(active / n, 3),
  };
}

function zeroRatio(samples: StickSample[], cfg: StickCalibration): number {
  if (!samples.length) return 0;
  let zeros = 0;
  for (const s of samples) {
    const out = normalizeStick(s.x, s.y, cfg);
    if (out.x === 0 && out.y === 0) zeros++;
  }
  return roundTo((zeros / samples.length) * 100, 1);
}

/** Vergleicht die Ausgabe derselben Ruhemesswerte mit zwei Kalibrierungen. */
export function compareCorrection(samples: StickSample[], before: StickCalibration, after: StickCalibration): CorrectionComparison {
  const nums = samples.filter((s) => Number.isFinite(s.x) && Number.isFinite(s.y));
  const b = correctionStats(nums, normalizeStickCalibration(before));
  const a = correctionStats(nums, normalizeStickCalibration(after));
  const pct = (from: number, to: number) => (from > 0.00001 ? roundTo(((from - to) / from) * 100, 1) : 0);
  return {
    count: nums.length,
    before: b,
    after: a,
    improvement: {
      offsetReductionPct: pct(b.offset, a.offset),
      rmsReductionPct: pct(b.rms, a.rms),
      outputZeroPctBefore: zeroRatio(nums, normalizeStickCalibration(before)),
      outputZeroPctAfter: zeroRatio(nums, normalizeStickCalibration(after)),
    },
  };
}

/* ---------------------- Bewegungsbereich / Gleichmäßigkeit ---------------------- */

export interface RangeAnalysis {
  count: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  rangeX: number;
  rangeY: number;
  spanCenterX: number;
  spanCenterY: number;
  asymmetryX: number;
  asymmetryY: number;
  balance: number;
  rangeOk: boolean;
  uneven: boolean;
  labelDe: string;
  labelEn: string;
}

/** Analysiert eine Bewegungsmessung (Stick kreisen/auslenken) auf Hub, Symmetrie und X/Y-Balance. */
export function analyzeMovementRange(samples: StickSample[]): RangeAnalysis {
  const nums = samples.filter((s) => Number.isFinite(s.x) && Number.isFinite(s.y));
  if (nums.length < 10) {
    return {
      count: nums.length,
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      rangeX: 0,
      rangeY: 0,
      spanCenterX: 0,
      spanCenterY: 0,
      asymmetryX: 0,
      asymmetryY: 0,
      balance: 0,
      rangeOk: false,
      uneven: false,
      labelDe: 'Zu wenige Messwerte',
      labelEn: 'Not enough samples',
    };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const s of nums) {
    minX = Math.min(minX, s.x);
    maxX = Math.max(maxX, s.x);
    minY = Math.min(minY, s.y);
    maxY = Math.max(maxY, s.y);
  }
  const rangeX = maxX - minX;
  const rangeY = maxY - minY;
  // Asymmetrie: 0 = symmetrisch um 0, 1 = nur eine Richtung.
  const asymmetryX = rangeX > 0.05 ? clamp(Math.abs(maxX + minX) / rangeX, 0, 1) : 0;
  const asymmetryY = rangeY > 0.05 ? clamp(Math.abs(maxY + minY) / rangeY, 0, 1) : 0;
  const balance = Math.max(rangeX, rangeY) > 0.05 ? clamp(Math.min(rangeX, rangeY) / Math.max(rangeX, rangeY), 0, 1) : 0;
  const rangeOk = rangeX >= 0.6 && rangeY >= 0.6;
  const uneven = (asymmetryX >= 0.3 || asymmetryY >= 0.3 || balance < 0.7) && rangeOk;
  const labelDe = !rangeOk ? 'Bewegung unvollständig' : uneven ? 'Ungleichmäßig' : 'Gleichmäßig';
  const labelEn = !rangeOk ? 'Incomplete movement' : uneven ? 'Uneven' : 'Even';
  return {
    count: nums.length,
    minX: roundTo(minX, 4),
    maxX: roundTo(maxX, 4),
    minY: roundTo(minY, 4),
    maxY: roundTo(maxY, 4),
    rangeX: roundTo(rangeX, 4),
    rangeY: roundTo(rangeY, 4),
    spanCenterX: roundTo((minX + maxX) / 2, 4),
    spanCenterY: roundTo((minY + maxY) / 2, 4),
    asymmetryX: roundTo(asymmetryX, 3),
    asymmetryY: roundTo(asymmetryY, 3),
    balance: roundTo(balance, 3),
    rangeOk,
    uneven,
    labelDe,
    labelEn,
  };
}

/* ---------------------- Virtueller Controller (XUSB/XInput) ---------------------- */

export const XUSB_BUTTONS = {
  DPAD_UP: 0x0001,
  DPAD_DOWN: 0x0002,
  DPAD_LEFT: 0x0004,
  DPAD_RIGHT: 0x0008,
  START: 0x0010,
  BACK: 0x0020,
  LEFT_THUMB: 0x0040,
  RIGHT_THUMB: 0x0080,
  LEFT_SHOULDER: 0x0100,
  RIGHT_SHOULDER: 0x0200,
  GUIDE: 0x0400,
  A: 0x1000,
  B: 0x2000,
  X: 0x4000,
  Y: 0x8000,
} as const;

/** Mapping der Standard-Gamepad-API-Button-Indizes auf XUSB-Button-Bits. */
export const XUSB_BUTTON_INDEX_MAP: Record<number, number> = {
  0: XUSB_BUTTONS.A,
  1: XUSB_BUTTONS.B,
  2: XUSB_BUTTONS.X,
  3: XUSB_BUTTONS.Y,
  4: XUSB_BUTTONS.LEFT_SHOULDER,
  5: XUSB_BUTTONS.RIGHT_SHOULDER,
  8: XUSB_BUTTONS.BACK,
  9: XUSB_BUTTONS.START,
  10: XUSB_BUTTONS.LEFT_THUMB,
  11: XUSB_BUTTONS.RIGHT_THUMB,
  12: XUSB_BUTTONS.DPAD_UP,
  13: XUSB_BUTTONS.DPAD_DOWN,
  14: XUSB_BUTTONS.DPAD_LEFT,
  15: XUSB_BUTTONS.DPAD_RIGHT,
  16: XUSB_BUTTONS.GUIDE,
};

export interface VirtualReport {
  buttons: number;
  lt: number;
  rt: number;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
}

/**
 * Erzeugt den korrigierten XUSB-Bericht für den virtuellen Xbox-360-Controller.
 * Achsen: Gamepad-API liefert Y positiv nach unten, XInput erwartet Y positiv nach oben
 * → Y wird invertiert. Trigger werden über ihre Deadzone/Kurve normalisiert (0..255).
 */
export function buildVirtualReport(snapshot: PadSnapshot, calibration: ControllerCalibration): VirtualReport {
  const cal = calibration || defaultCalibration();
  const axis = (i: number) => {
    const v = snapshot.axes[i];
    return Number.isFinite(v) ? v : 0;
  };
  const stick = (x: number, y: number, cfg: StickCalibration) => normalizeStick(x, y, normalizeStickCalibration(cfg));
  const left = stick(axis(0), axis(1), cal.left);
  const right = stick(axis(2), axis(3), cal.right);
  const trigVal = (i: number) => {
    const b = snapshot.buttons[i];
    if (!b) return 0;
    return clamp(Number.isFinite(b.value) ? b.value : b.pressed ? 1 : 0, 0, 1);
  };
  const lt = Math.round(normalizeTrigger(trigVal(6), { ...defaultTriggerCalibration(), ...(cal.triggerLeft || {}) }) * 255);
  const rt = Math.round(normalizeTrigger(trigVal(7), { ...defaultTriggerCalibration(), ...(cal.triggerRight || {}) }) * 255);
  let buttons = 0;
  snapshot.buttons.forEach((b, idx) => {
    const bit = XUSB_BUTTON_INDEX_MAP[idx];
    if (!bit) return;
    const pressed = !!b && (b.pressed || (Number.isFinite(b.value) && b.value > 0.5));
    if (pressed) buttons |= bit;
  });
  const toX = (v: number) => {
    const n = Math.round(clamp(v, -1, 1) * 32767);
    return n === 0 ? 0 : n;
  };
  return {
    buttons: buttons & 0xffff,
    lt: clamp(lt, 0, 255),
    rt: clamp(rt, 0, 255),
    lx: toX(left.x),
    ly: toX(-left.y),
    rx: toX(right.x),
    ry: toX(-right.y),
  };
}

/**
 * Entfernt den eigenen virtuellen Controller aus der Quellenliste der Gamepad-API,
 * damit keine Rückkopplung (virtuell → virtuell) und keine Doppelquelle entsteht.
 */
export function filterSourcePads(
  pads: PadSnapshot[],
  opts: { virtualActive: boolean; virtualUserIndex: number | null },
): PadSnapshot[] {
  if (!opts.virtualActive) return pads;
  return pads.filter((p) => {
    if (p.simulated) return true;
    if (opts.virtualUserIndex !== null && typeof opts.virtualUserIndex === 'number') return p.index !== opts.virtualUserIndex;
    return true;
  });
}
