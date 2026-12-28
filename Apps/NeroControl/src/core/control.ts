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
  };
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
  const outX = normalizeAxis(x, cfg.innerDeadzoneX, cfg);
  const outY = normalizeAxis(y, cfg.innerDeadzoneY, cfg);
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
        left: { ...cal!.left! },
        right: { ...cal!.right! },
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
