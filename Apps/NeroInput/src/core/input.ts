/* NeroInput – reine Rechen- und Berichtslogik (ohne DOM, testbar). */

export interface KeyDef {
  code: string;
  label: string;
  flex?: number;
}

const K = (code: string, label: string, flex = 1): KeyDef => ({ code, label, flex });

export const KEY_ROWS: KeyDef[][] = [
  [
    K('Escape', 'Esc', 1.1),
    K('F1', 'F1', 1),
    K('F2', 'F2', 1),
    K('F3', 'F3', 1),
    K('F4', 'F4', 1),
    K('F5', 'F5', 1),
    K('F6', 'F6', 1),
    K('F7', 'F7', 1),
    K('F8', 'F8', 1),
    K('F9', 'F9', 1),
    K('F10', 'F10', 1),
    K('F11', 'F11', 1),
    K('F12', 'F12', 1),
  ],
  [
    K('Backquote', '`'),
    K('Digit1', '1'),
    K('Digit2', '2'),
    K('Digit3', '3'),
    K('Digit4', '4'),
    K('Digit5', '5'),
    K('Digit6', '6'),
    K('Digit7', '7'),
    K('Digit8', '8'),
    K('Digit9', '9'),
    K('Digit0', '0'),
    K('Minus', '-'),
    K('Equal', '='),
    K('Backspace', 'Backspace', 1.9),
  ],
  [
    K('Tab', 'Tab', 1.5),
    K('KeyQ', 'Q'),
    K('KeyW', 'W'),
    K('KeyE', 'E'),
    K('KeyR', 'R'),
    K('KeyT', 'T'),
    K('KeyY', 'Y'),
    K('KeyU', 'U'),
    K('KeyI', 'I'),
    K('KeyO', 'O'),
    K('KeyP', 'P'),
    K('BracketLeft', '['),
    K('BracketRight', ']'),
    K('Backslash', '\\', 1.4),
  ],
  [
    K('CapsLock', 'Caps', 1.7),
    K('KeyA', 'A'),
    K('KeyS', 'S'),
    K('KeyD', 'D'),
    K('KeyF', 'F'),
    K('KeyG', 'G'),
    K('KeyH', 'H'),
    K('KeyJ', 'J'),
    K('KeyK', 'K'),
    K('KeyL', 'L'),
    K('Semicolon', ';'),
    K('Quote', "'"),
    K('Enter', 'Enter', 2.2),
  ],
  [
    K('ShiftLeft', 'Shift', 2.2),
    K('KeyZ', 'Z'),
    K('KeyX', 'X'),
    K('KeyC', 'C'),
    K('KeyV', 'V'),
    K('KeyB', 'B'),
    K('KeyN', 'N'),
    K('KeyM', 'M'),
    K('Comma', ','),
    K('Period', '.'),
    K('Slash', '/'),
    K('ShiftRight', 'Shift', 2.6),
  ],
  [
    K('ControlLeft', 'Ctrl', 1.4),
    K('MetaLeft', 'Win', 1.2),
    K('AltLeft', 'Alt', 1.2),
    K('Space', 'Space', 6.2),
    K('AltRight', 'AltGr', 1.2),
    K('MetaRight', 'Win', 1.2),
    K('ContextMenu', 'Menu', 1.2),
    K('ControlRight', 'Ctrl', 1.4),
  ],
];

export const EXTRA_KEYS: KeyDef[] = [
  K('PrintScreen', 'PrtSc'),
  K('ScrollLock', 'ScrLk'),
  K('Pause', 'Pause'),
  K('Insert', 'Ins'),
  K('Delete', 'Del'),
  K('Home', 'Home'),
  K('End', 'End'),
  K('PageUp', 'PgUp'),
  K('PageDown', 'PgDn'),
  K('ArrowUp', '↑'),
  K('ArrowDown', '↓'),
  K('ArrowLeft', '←'),
  K('ArrowRight', '→'),
  K('NumLock', 'Num'),
  K('NumpadDivide', 'Num /'),
  K('NumpadMultiply', 'Num *'),
  K('NumpadSubtract', 'Num -'),
  K('Numpad7', 'Num 7'),
  K('Numpad8', 'Num 8'),
  K('Numpad9', 'Num 9'),
  K('NumpadAdd', 'Num +'),
  K('Numpad4', 'Num 4'),
  K('Numpad5', 'Num 5'),
  K('Numpad6', 'Num 6'),
  K('Numpad1', 'Num 1'),
  K('Numpad2', 'Num 2'),
  K('Numpad3', 'Num 3'),
  K('NumpadEnter', 'Num Enter'),
  K('Numpad0', 'Num 0'),
  K('NumpadDecimal', 'Num .'),
];

export const ALL_KEYS: KeyDef[] = [...KEY_ROWS.flat(), ...EXTRA_KEYS];
export const ALL_KEY_CODES: string[] = ALL_KEYS.map((k) => k.code);
const KNOWN_CODES = new Set(ALL_KEY_CODES);

export function isKnownKeyCode(code: string): boolean {
  return KNOWN_CODES.has(code);
}

export function labelForKeyCode(code: string): string {
  const def = ALL_KEYS.find((k) => k.code === code);
  if (def) return def.label;
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ');
}

export function buttonName(button: number, lang: 'de' | 'en'): string {
  const names: Record<number, [string, string]> = {
    0: ['Links', 'Left'],
    1: ['Mitte', 'Middle'],
    2: ['Rechts', 'Right'],
    3: ['Seite zurück', 'Back'],
    4: ['Seite vor', 'Forward'],
  };
  const pair = names[button];
  if (pair) return lang === 'de' ? pair[0] : pair[1];
  return lang === 'de' ? `Taste ${button}` : `Button ${button}`;
}

function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function sortedNums(values: number[]): number[] {
  return values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
}

export function median(values: number[]): number {
  const s = sortedNums(values);
  if (!s.length) return 0;
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function mean(values: number[]): number {
  const s = values.filter((v) => Number.isFinite(v));
  return s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0;
}

export function stdDev(values: number[]): number {
  const s = values.filter((v) => Number.isFinite(v));
  if (s.length < 2) return 0;
  const m = mean(s);
  return Math.sqrt(s.reduce((a, b) => a + (b - m) ** 2, 0) / (s.length - 1));
}

export function percentile(values: number[], p: number): number {
  const s = sortedNums(values);
  if (!s.length) return 0;
  const pos = Math.min(1, Math.max(0, p)) * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return s[lo];
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/* ------------------------------------------------------------------ */
/* Reaktionszeit                                                       */
/* ------------------------------------------------------------------ */

export interface ReactionTrial {
  ms: number;
  correct: boolean;
  early?: boolean;
}

export interface ReactionSummary {
  trialCount: number;
  validCount: number;
  earlyCount: number;
  incorrectCount: number;
  meanMs: number;
  medianMs: number;
  minMs: number;
  maxMs: number;
  stdDevMs: number;
  bestMs: number;
}

export function reactionStats(trials: ReactionTrial[]): ReactionSummary {
  const list = Array.isArray(trials) ? trials : [];
  const valid = list.filter((x) => x && x.correct && !x.early && Number.isFinite(x.ms) && x.ms > 0);
  const vals = valid.map((x) => x.ms);
  const earlyCount = list.filter((x) => x && x.early).length;
  const incorrectCount = list.filter((x) => x && !x.correct && !x.early).length;
  const sorted = sortedNums(vals);
  return {
    trialCount: list.length,
    validCount: valid.length,
    earlyCount,
    incorrectCount,
    meanMs: mean(vals),
    medianMs: median(vals),
    minMs: sorted.length ? sorted[0] : 0,
    maxMs: sorted.length ? sorted[sorted.length - 1] : 0,
    stdDevMs: stdDev(vals),
    bestMs: sorted.length ? sorted[0] : 0,
  };
}

/* ------------------------------------------------------------------ */
/* Mausklicks, Doppelklicks, Polling und Latenz                        */
/* ------------------------------------------------------------------ */

export function maxClicksInWindow(timestampsMs: number[], windowMs = 1000): number {
  const s = sortedNums(timestampsMs);
  if (!s.length || windowMs <= 0) return 0;
  let best = 0;
  let left = 0;
  for (let right = 0; right < s.length; right++) {
    while (s[right] - s[left] > windowMs) left++;
    best = Math.max(best, right - left + 1);
  }
  return best;
}

export interface ClickSummary {
  count: number;
  durationMs: number;
  intervalsMs: number[];
  meanIntervalMs: number;
  medianIntervalMs: number;
  minIntervalMs: number;
  maxIntervalMs: number;
  doubleClickCount: number;
  doubleClickRate: number;
  peakCps: number;
  avgCps: number;
  thresholdMs: number;
}

export function clickStats(timestampsMs: number[], thresholdMs = 500): ClickSummary {
  const s = sortedNums(timestampsMs);
  const threshold = Number.isFinite(thresholdMs) && thresholdMs > 0 ? thresholdMs : 500;
  const intervals: number[] = [];
  for (let i = 1; i < s.length; i++) {
    const dt = s[i] - s[i - 1];
    if (dt >= 0) intervals.push(dt);
  }
  const doubleClickCount = intervals.filter((dt) => dt > 0 && dt <= threshold).length;
  const durationMs = s.length > 1 ? s[s.length - 1] - s[0] : 0;
  const durationSec = durationMs / 1000;
  return {
    count: s.length,
    durationMs,
    intervalsMs: intervals,
    meanIntervalMs: mean(intervals),
    medianIntervalMs: median(intervals),
    minIntervalMs: intervals.length ? Math.min(...intervals) : 0,
    maxIntervalMs: intervals.length ? Math.max(...intervals) : 0,
    doubleClickCount,
    doubleClickRate: intervals.length ? doubleClickCount / intervals.length : 0,
    peakCps: maxClicksInWindow(s, 1000),
    avgCps: durationSec > 0.05 ? s.length / durationSec : 0,
    thresholdMs: threshold,
  };
}

export interface PollingSummary {
  sampleCount: number;
  durationMs: number;
  meanIntervalMs: number;
  medianIntervalMs: number;
  p95IntervalMs: number;
  jitterMs: number;
  estimatedHz: number;
  gapCount: number;
  gapThresholdMs: number;
  maxGapMs: number;
}

/** Schätzung der Pointer-Event-Rate aus Zeitstempeln (Browser-Pfad, keine Hardware-Garantie). */
export function pollingStats(timestampsMs: number[], gapThresholdMs = 50): PollingSummary {
  const s = sortedNums(timestampsMs);
  const threshold = Number.isFinite(gapThresholdMs) && gapThresholdMs > 0 ? gapThresholdMs : 50;
  const intervals: number[] = [];
  for (let i = 1; i < s.length; i++) {
    const dt = s[i] - s[i - 1];
    if (dt > 0) intervals.push(dt);
  }
  const med = median(intervals);
  const gaps = intervals.filter((i) => i > threshold);
  return {
    sampleCount: s.length,
    durationMs: s.length > 1 ? s[s.length - 1] - s[0] : 0,
    meanIntervalMs: mean(intervals),
    medianIntervalMs: med,
    p95IntervalMs: percentile(intervals, 0.95),
    jitterMs: stdDev(intervals),
    estimatedHz: med > 0 ? 1000 / med : 0,
    gapCount: gaps.length,
    gapThresholdMs: threshold,
    maxGapMs: gaps.length ? Math.max(...gaps) : 0,
  };
}

export interface RepeatSummary {
  count: number;
  medianIntervalMs: number;
  hz: number;
  minIntervalMs: number;
  maxIntervalMs: number;
}

export function repeatStats(intervalsMs: number[]): RepeatSummary {
  const s = sortedNums(intervalsMs).filter((v) => v > 0);
  const med = median(s);
  return {
    count: s.length,
    medianIntervalMs: med,
    hz: med > 0 ? 1000 / med : 0,
    minIntervalMs: s.length ? s[0] : 0,
    maxIntervalMs: s.length ? s[s.length - 1] : 0,
  };
}

/* ------------------------------------------------------------------ */
/* Berichte                                                            */
/* ------------------------------------------------------------------ */

export interface InputReport {
  schema: 'nero-input-report-1';
  id: string;
  createdAt: string;
  deviceLabel: string;
  simulated: boolean;
  keyboard: {
    testedCodes: string[];
    keyDownCount: number;
    maxSimultaneous: number;
    unknownCodes: string[];
    rolloverNote: string;
  };
  mouse: {
    clicks: number;
    byButton: Record<string, number>;
    doubleClickCount: number;
    doubleClickThresholdMs: number;
    peakCps: number;
    wheelEvents: number;
    movementSamples: number;
    pollingHz: number;
    pollingMedianMs: number;
    pollingP95Ms: number;
    pollingGaps: number;
    latencyMeanMs: number;
    latencyP95Ms: number;
  };
  reaction: {
    trialCount: number;
    validCount: number;
    earlyCount: number;
    meanMs: number;
    medianMs: number;
    minMs: number;
    maxMs: number;
    stdDevMs: number;
  };
  repeat: {
    count: number;
    hz: number;
    medianIntervalMs: number;
  };
  notes: string;
}

export interface InputReportInput {
  deviceLabel?: string;
  simulated?: boolean;
  keyboard?: Partial<InputReport['keyboard']>;
  mouse?: Partial<InputReport['mouse']>;
  reaction?: Partial<InputReport['reaction']>;
  repeat?: Partial<InputReport['repeat']>;
  notes?: string;
}

export function createInputReport(input: InputReportInput = {}): InputReport {
  const kb = input.keyboard || {};
  const ms = input.mouse || {};
  const rc = input.reaction || {};
  const rp = input.repeat || {};
  const now = Date.now();
  const id = `inp-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    schema: 'nero-input-report-1',
    id,
    createdAt: new Date(now).toISOString(),
    deviceLabel: String(input.deviceLabel || 'Standard-Eingabegeräte').slice(0, 120),
    simulated: !!input.simulated,
    keyboard: {
      testedCodes: Array.isArray(kb.testedCodes) ? kb.testedCodes.map(String).slice(0, 200) : [],
      keyDownCount: num(kb.keyDownCount),
      maxSimultaneous: num(kb.maxSimultaneous),
      unknownCodes: Array.isArray(kb.unknownCodes) ? kb.unknownCodes.map(String).slice(0, 50) : [],
      rolloverNote: String(kb.rolloverNote || '').slice(0, 400),
    },
    mouse: {
      clicks: num(ms.clicks),
      byButton: ms.byButton && typeof ms.byButton === 'object' ? { ...ms.byButton } : {},
      doubleClickCount: num(ms.doubleClickCount),
      doubleClickThresholdMs: num(ms.doubleClickThresholdMs, 500),
      peakCps: num(ms.peakCps),
      wheelEvents: num(ms.wheelEvents),
      movementSamples: num(ms.movementSamples),
      pollingHz: num(ms.pollingHz),
      pollingMedianMs: num(ms.pollingMedianMs),
      pollingP95Ms: num(ms.pollingP95Ms),
      pollingGaps: num(ms.pollingGaps),
      latencyMeanMs: num(ms.latencyMeanMs),
      latencyP95Ms: num(ms.latencyP95Ms),
    },
    reaction: {
      trialCount: num(rc.trialCount),
      validCount: num(rc.validCount),
      earlyCount: num(rc.earlyCount),
      meanMs: num(rc.meanMs),
      medianMs: num(rc.medianMs),
      minMs: num(rc.minMs),
      maxMs: num(rc.maxMs),
      stdDevMs: num(rc.stdDevMs),
    },
    repeat: {
      count: num(rp.count),
      hz: num(rp.hz),
      medianIntervalMs: num(rp.medianIntervalMs),
    },
    notes: String(input.notes || '').slice(0, 1000),
  };
}

export function validateInputReport(raw: unknown): raw is InputReport {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Partial<InputReport>;
  if (r.schema !== 'nero-input-report-1') return false;
  if (typeof r.id !== 'string' || !r.id) return false;
  if (typeof r.createdAt !== 'string' || Number.isNaN(new Date(r.createdAt).getTime())) return false;
  if (!r.keyboard || typeof r.keyboard !== 'object') return false;
  if (!r.mouse || typeof r.mouse !== 'object') return false;
  if (!r.reaction || typeof r.reaction !== 'object') return false;
  if (!r.repeat || typeof r.repeat !== 'object') return false;
  if (!Array.isArray(r.keyboard.testedCodes) || !Array.isArray(r.keyboard.unknownCodes)) return false;
  if (!Number.isFinite(r.keyboard.keyDownCount) || !Number.isFinite(r.keyboard.maxSimultaneous)) return false;
  if (!Number.isFinite(r.mouse.clicks) || !Number.isFinite(r.reaction.meanMs)) return false;
  return true;
}

export function parseInputReport(text: string): InputReport {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Bericht ist kein gültiges JSON.');
  }
  if (!validateInputReport(raw)) throw new Error('Bericht hat kein gültiges NeroInput-Format.');
  return raw;
}

export interface ReportComparisonRow {
  metric: string;
  labelDe: string;
  labelEn: string;
  unit: string;
  a: number | null;
  b: number | null;
  delta: number | null;
  better: 'lower' | 'higher' | 'neutral';
}

export function compareInputReports(a: InputReport, b: InputReport): ReportComparisonRow[] {
  const rows: { metric: string; labelDe: string; labelEn: string; unit: string; a: number; b: number; better: 'lower' | 'higher' | 'neutral' }[] = [
    { metric: 'keys', labelDe: 'Getestete Tasten', labelEn: 'Tested keys', unit: '', a: a.keyboard.testedCodes.length, b: b.keyboard.testedCodes.length, better: 'higher' },
    { metric: 'keyDowns', labelDe: 'Tastendrücke', labelEn: 'Key presses', unit: '', a: a.keyboard.keyDownCount, b: b.keyboard.keyDownCount, better: 'neutral' },
    { metric: 'rollover', labelDe: 'Max. gleichzeitig', labelEn: 'Max. simultaneous', unit: '', a: a.keyboard.maxSimultaneous, b: b.keyboard.maxSimultaneous, better: 'higher' },
    { metric: 'clicks', labelDe: 'Mausklicks', labelEn: 'Mouse clicks', unit: '', a: a.mouse.clicks, b: b.mouse.clicks, better: 'neutral' },
    { metric: 'doubleClicks', labelDe: 'Doppelklick-Intervalle', labelEn: 'Double-click intervals', unit: '', a: a.mouse.doubleClickCount, b: b.mouse.doubleClickCount, better: 'neutral' },
    { metric: 'peakCps', labelDe: 'Spitzen-Klickrate', labelEn: 'Peak click rate', unit: 'Klicks/s', a: a.mouse.peakCps, b: b.mouse.peakCps, better: 'higher' },
    { metric: 'polling', labelDe: 'Gemessene Pointer-Rate', labelEn: 'Measured pointer rate', unit: 'Hz', a: a.mouse.pollingHz, b: b.mouse.pollingHz, better: 'higher' },
    { metric: 'latency', labelDe: 'Mittlere Ereignis-Latenz', labelEn: 'Mean event latency', unit: 'ms', a: a.mouse.latencyMeanMs, b: b.mouse.latencyMeanMs, better: 'lower' },
    { metric: 'reactionMean', labelDe: 'Reaktionszeit (Mittel)', labelEn: 'Reaction time (mean)', unit: 'ms', a: a.reaction.meanMs, b: b.reaction.meanMs, better: 'lower' },
    { metric: 'reactionMedian', labelDe: 'Reaktionszeit (Median)', labelEn: 'Reaction time (median)', unit: 'ms', a: a.reaction.medianMs, b: b.reaction.medianMs, better: 'lower' },
    { metric: 'repeatHz', labelDe: 'Tasten-Wiederholrate', labelEn: 'Key repeat rate', unit: 'Hz', a: a.repeat.hz, b: b.repeat.hz, better: 'neutral' },
  ];
  return rows.map((r) => ({
    ...r,
    a: Number.isFinite(r.a) && r.a !== 0 ? r.a : r.a === 0 ? 0 : null,
    b: Number.isFinite(r.b) && r.b !== 0 ? r.b : r.b === 0 ? 0 : null,
    delta: Number.isFinite(r.a) && Number.isFinite(r.b) ? r.b - r.a : null,
  }));
}

export function filterReports(
  reports: InputReport[],
  options: { query?: string; includeSimulated?: boolean } = {},
): InputReport[] {
  const q = (options.query || '').trim().toLowerCase();
  const includeSimulated = options.includeSimulated !== false;
  return reports.filter((r) => {
    if (!includeSimulated && r.simulated) return false;
    if (!q) return true;
    return (
      r.deviceLabel.toLowerCase().includes(q) ||
      r.notes.toLowerCase().includes(q) ||
      r.id.toLowerCase().includes(q) ||
      (r.simulated ? 'simulation simulated' : '').includes(q)
    );
  });
}

function csvCell(value: unknown): string {
  const s = String(value ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function reportsToCsv(reports: InputReport[]): string {
  const header = [
    'id', 'createdAt', 'deviceLabel', 'simulated', 'testedKeys', 'keyDownCount', 'maxSimultaneous', 'clicks',
    'doubleClickCount', 'peakCps', 'wheelEvents', 'movementSamples', 'pollingHz', 'pollingMedianMs', 'pollingGaps',
    'latencyMeanMs', 'latencyP95Ms', 'reactionValid', 'reactionMeanMs', 'reactionMedianMs', 'reactionMinMs',
    'reactionMaxMs', 'repeatHz', 'notes',
  ];
  const lines = [header.join(',')];
  for (const r of reports) {
    lines.push(
      [
        r.id, r.createdAt, r.deviceLabel, r.simulated, r.keyboard.testedCodes.length, r.keyboard.keyDownCount,
        r.keyboard.maxSimultaneous, r.mouse.clicks, r.mouse.doubleClickCount, r.mouse.peakCps, r.mouse.wheelEvents,
        r.mouse.movementSamples, r.mouse.pollingHz, r.mouse.pollingMedianMs, r.mouse.pollingGaps,
        r.mouse.latencyMeanMs, r.mouse.latencyP95Ms, r.reaction.validCount, r.reaction.meanMs, r.reaction.medianMs,
        r.reaction.minMs, r.reaction.maxMs, r.repeat.hz, r.notes,
      ]
        .map(csvCell)
        .join(','),
    );
  }
  return lines.join('\r\n');
}

export function formatReportText(report: InputReport, lang: 'de' | 'en'): string {
  const de = lang === 'de';
  const lines = [
    `${de ? 'NeroInput – Testbericht' : 'NeroInput – Test report'}`,
    `${de ? 'Erstellt' : 'Created'}: ${report.createdAt}`,
    `${de ? 'ID' : 'ID'}: ${report.id}`,
    `${de ? 'Gerät/Profil' : 'Device/profile'}: ${report.deviceLabel}`,
    `${de ? 'Simuliert' : 'Simulated'}: ${report.simulated ? (de ? 'JA – synthetische Daten' : 'YES – synthetic data') : de ? 'Nein – echte Eingaben' : 'No – real input'}`,
    '',
    `${de ? 'Tastatur' : 'Keyboard'}: ${report.keyboard.testedCodes.length} ${de ? 'Tasten' : 'keys'}, ${report.keyboard.keyDownCount} ${de ? 'Drücke' : 'presses'}, max. ${report.keyboard.maxSimultaneous} ${de ? 'gleichzeitig' : 'simultaneous'}`,
    `${de ? 'Rollover-Hinweis' : 'Rollover note'}: ${report.keyboard.rolloverNote || '—'}`,
    `${de ? 'Maus' : 'Mouse'}: ${report.mouse.clicks} ${de ? 'Klicks' : 'clicks'}, ${report.mouse.doubleClickCount} ${de ? 'Doppelklick-Intervalle' : 'double-click intervals'} (<= ${report.mouse.doubleClickThresholdMs} ms), ${report.mouse.wheelEvents} ${de ? 'Radereignisse' : 'wheel events'}`,
    `${de ? 'Spitzen-Klickrate' : 'Peak click rate'}: ${report.mouse.peakCps.toFixed(1)} /s`,
    `${de ? 'Pointer-Rate (Browser)' : 'Pointer rate (browser)'}: ${report.mouse.pollingHz.toFixed(1)} Hz (Median ${report.mouse.pollingMedianMs.toFixed(2)} ms, P95 ${report.mouse.pollingP95Ms.toFixed(2)} ms, ${report.mouse.pollingGaps} ${de ? 'Lücken' : 'gaps'})`,
    `${de ? 'Ereignis-Latenz (DOM→Paint)' : 'Event latency (DOM→paint)'}: ${de ? 'Mittel' : 'Mean'} ${report.mouse.latencyMeanMs.toFixed(2)} ms, P95 ${report.mouse.latencyP95Ms.toFixed(2)} ms`,
    `${de ? 'Reaktionszeit' : 'Reaction time'}: ${report.reaction.validCount}/${report.reaction.trialCount} ${de ? 'gültig' : 'valid'}, ${de ? 'Mittel' : 'Mean'} ${report.reaction.meanMs.toFixed(1)} ms, ${de ? 'Median' : 'Median'} ${report.reaction.medianMs.toFixed(1)} ms, ${de ? 'Spanne' : 'Range'} ${report.reaction.minMs.toFixed(1)}–${report.reaction.maxMs.toFixed(1)} ms`,
    `${de ? 'Tasten-Wiederholrate (OS)' : 'Key repeat rate (OS)'}: ${report.repeat.hz.toFixed(1)} Hz (${report.repeat.medianIntervalMs.toFixed(1)} ms, ${report.repeat.count} ${de ? 'Intervalle' : 'intervals'})`,
    '',
    `${de ? 'Hinweis' : 'Note'}: ${report.notes || '—'}`,
    '',
    de
      ? 'Messgrenze: NeroInput nutzt DOM-/Pointer-/Keyboard-Events. Hardware-Polling, NKRO/Ghosting und physische Latenz lassen sich damit nicht beweisen.'
      : 'Measurement limit: NeroInput uses DOM/pointer/keyboard events. Hardware polling, NKRO/ghosting and physical latency cannot be proven with it.',
  ];
  return lines.join('\r\n');
}

/* Deterministischer PRNG für reproduzierbare Simulationsdaten. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeSimulatedReport(seed = 20261228): InputReport {
  const rnd = mulberry32(seed);
  const codes = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'KeyE', 'Digit1', 'Tab', 'ControlLeft'];
  const tested = codes.slice(0, 6 + Math.floor(rnd() * 5));
  const trials: ReactionTrial[] = Array.from({ length: 5 }, () => {
    const base = 205 + rnd() * 70;
    const early = rnd() < 0.08;
    return { ms: early ? 0 : Math.round((base + (rnd() - 0.5) * 28) * 10) / 10, correct: !early, early };
  });
  const rs = reactionStats(trials);
  const intervals = Array.from({ length: 20 }, () => 3.6 + rnd() * 1.1);
  const poll = pollingStats(intervals.map((dt, i) => i * 4.2 + dt), 50);
  const clicks = 12 + Math.floor(rnd() * 8);
  return createInputReport({
    deviceLabel: `SIMULATION (Seed ${seed})`,
    simulated: true,
    keyboard: {
      testedCodes: tested,
      keyDownCount: 38 + Math.floor(rnd() * 30),
      maxSimultaneous: 4 + Math.floor(rnd() * 3),
      unknownCodes: [],
      rolloverNote: 'Simulierte Daten – keine reale Tastatur getestet.',
    },
    mouse: {
      clicks,
      byButton: { '0': Math.ceil(clicks * 0.65), '1': 1, '2': Math.floor(clicks * 0.3) },
      doubleClickCount: 2 + Math.floor(rnd() * 2),
      doubleClickThresholdMs: 500,
      peakCps: 4 + Math.floor(rnd() * 3),
      wheelEvents: 8 + Math.floor(rnd() * 10),
      movementSamples: 600 + Math.floor(rnd() * 500),
      pollingHz: poll.estimatedHz,
      pollingMedianMs: poll.medianIntervalMs,
      pollingP95Ms: poll.p95IntervalMs,
      pollingGaps: poll.gapCount,
      latencyMeanMs: 6 + rnd() * 4,
      latencyP95Ms: 12 + rnd() * 6,
    },
    reaction: {
      trialCount: rs.trialCount,
      validCount: rs.validCount,
      earlyCount: rs.earlyCount,
      meanMs: rs.meanMs,
      medianMs: rs.medianMs,
      minMs: rs.minMs,
      maxMs: rs.maxMs,
      stdDevMs: rs.stdDevMs,
    },
    repeat: { count: 14, hz: 28 + rnd() * 4, medianIntervalMs: 32 },
    notes: 'Synthetischer Bericht aus dem Simulationsmodus. Keine Messung an echter Hardware.',
  });
}
