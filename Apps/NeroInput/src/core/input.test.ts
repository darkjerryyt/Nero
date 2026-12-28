import { describe, expect, it } from 'vitest';
import {
  ALL_KEYS,
  clickStats,
  compareInputReports,
  createInputReport,
  filterReports,
  formatReportText,
  isKnownKeyCode,
  labelForKeyCode,
  makeSimulatedReport,
  maxClicksInWindow,
  parseInputReport,
  pollingStats,
  reactionStats,
  repeatStats,
  reportsToCsv,
  validateInputReport,
  type InputReport,
} from './input';

describe('Tastaturmodell', () => {
  it('hat eindeutige Tastencodes und bekannte Sondertasten', () => {
    const codes = ALL_KEYS.map((k) => k.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(isKnownKeyCode('KeyW')).toBe(true);
    expect(isKnownKeyCode('NumpadEnter')).toBe(true);
    expect(isKnownKeyCode('KeyFoo')).toBe(false);
  });

  it('liefert lesbare Bezeichnungen für bekannte und unbekannte Codes', () => {
    expect(labelForKeyCode('ShiftLeft')).toBe('Shift');
    expect(labelForKeyCode('ArrowUp')).toBe('↑');
    expect(labelForKeyCode('KeyQ')).toBe('Q');
    expect(labelForKeyCode('WeirdCode')).toBe('WeirdCode');
  });
});

describe('Reaktionszeit', () => {
  it('berechnet Statistiken aus gültigen Versuchen und zählt frühe/fehlerhafte', () => {
    const s = reactionStats([
      { ms: 200, correct: true },
      { ms: 220, correct: true },
      { ms: 180, correct: true },
      { ms: 0, correct: false, early: true },
      { ms: 0, correct: false },
    ]);
    expect(s.trialCount).toBe(5);
    expect(s.validCount).toBe(3);
    expect(s.earlyCount).toBe(1);
    expect(s.incorrectCount).toBe(1);
    expect(s.meanMs).toBe(200);
    expect(s.medianMs).toBe(200);
    expect(s.minMs).toBe(180);
    expect(s.maxMs).toBe(220);
    expect(s.bestMs).toBe(180);
    expect(s.stdDevMs).toBeCloseTo(20, 5);
  });

  it('liefert Nullen ohne gültige Versuche', () => {
    const s = reactionStats([{ ms: 0, correct: false, early: true }]);
    expect(s.validCount).toBe(0);
    expect(s.meanMs).toBe(0);
    expect(s.minMs).toBe(0);
  });
});

describe('Mausklicks und Doppelklicks', () => {
  it('zählt Doppelklick-Intervalle unterhalb der Schwelle', () => {
    const c = clickStats([0, 120, 400, 1200, 1280, 2400], 300);
    expect(c.count).toBe(6);
    expect(c.doubleClickCount).toBe(3);
    expect(c.maxIntervalMs).toBe(1120);
    expect(c.thresholdMs).toBe(300);
  });

  it('berechnet Spitzen-Klickrate im gleitenden Fenster', () => {
    expect(maxClicksInWindow([0, 100, 200, 300, 1500, 1600], 1000)).toBe(4);
    expect(maxClicksInWindow([], 1000)).toBe(0);
    const c = clickStats([0, 100, 200, 300]);
    expect(c.peakCps).toBe(4);
    expect(c.avgCps).toBeGreaterThan(10);
  });

  it('ignoriert ungültige Zeitstempel', () => {
    const c = clickStats([0, Number.NaN, 100, Number.POSITIVE_INFINITY, 1500]);
    expect(c.count).toBe(3);
    expect(c.doubleClickCount).toBe(1);
  });
});

describe('Polling-Schätzung und Wiederholrate', () => {
  it('schätzt 250 Hz aus 4-ms-Intervallen', () => {
    const ts = Array.from({ length: 21 }, (_, i) => i * 4 + (i % 2 ? 0.4 : -0.2));
    const p = pollingStats(ts, 50);
    expect(p.sampleCount).toBe(21);
    expect(p.estimatedHz).toBeCloseTo(250, 0);
    expect(p.gapCount).toBe(0);
  });

  it('erkennt Lücken über der Schwelle', () => {
    const p = pollingStats([0, 4, 8, 200, 204], 50);
    expect(p.gapCount).toBe(1);
    expect(p.maxGapMs).toBe(192);
  });

  it('berechnet die Tasten-Wiederholrate aus Intervallen', () => {
    const r = repeatStats([33, 32, 34, 33, 0, Number.NaN]);
    expect(r.count).toBe(4);
    expect(r.medianIntervalMs).toBe(33);
    expect(r.hz).toBeCloseTo(30.3, 1);
  });
});

describe('Berichte', () => {
  it('erstellt und validiert einen Bericht', () => {
    const rep = createInputReport({ deviceLabel: 'Test', keyboard: { keyDownCount: 3, testedCodes: ['KeyA'] } });
    expect(rep.schema).toBe('nero-input-report-1');
    expect(validateInputReport(rep)).toBe(true);
    expect(rep.keyboard.keyDownCount).toBe(3);
    expect(rep.simulated).toBe(false);
  });

  it('lehnt fremde oder kaputte Berichte ab', () => {
    expect(validateInputReport(null)).toBe(false);
    expect(validateInputReport({ schema: 'other' })).toBe(false);
    expect(() => parseInputReport('kein json')).toThrow(/JSON/);
    expect(() => parseInputReport(JSON.stringify({ schema: 'x' }))).toThrow(/Format/);
  });

  it('liest einen exportierten Bericht wieder ein', () => {
    const rep = makeSimulatedReport(7);
    expect(parseInputReport(JSON.stringify(rep)).id).toBe(rep.id);
    expect(rep.simulated).toBe(true);
  });

  it('erzeugt deterministische Simulationsdaten mit Kennzeichnung', () => {
    const a = makeSimulatedReport(42);
    const b = makeSimulatedReport(42);
    expect(a.simulated).toBe(true);
    expect(a.deviceLabel).toContain('SIMULATION');
    expect(a.keyboard.keyDownCount).toBe(b.keyboard.keyDownCount);
    expect(a.mouse.clicks).toBe(b.mouse.clicks);
    expect(a.reaction.meanMs).toBe(b.reaction.meanMs);
    expect(a.mouse.pollingHz).toBeGreaterThan(200);
  });

  it('vergleicht zwei Berichte mit Delta und Bewertungsrichtung', () => {
    const a = makeSimulatedReport(1);
    const b = { ...makeSimulatedReport(2), reaction: { ...a.reaction, meanMs: a.reaction.meanMs - 25 } };
    const rows = compareInputReports(a, b);
    const rx = rows.find((r) => r.metric === 'reactionMean')!;
    expect(rx.delta).toBe(-25);
    expect(rx.better).toBe('lower');
    expect(rows.find((r) => r.metric === 'polling')!.better).toBe('higher');
  });

  it('filtert nach Suche und Simulationsstatus', () => {
    const sim = makeSimulatedReport(3);
    const real = createInputReport({ deviceLabel: 'Gaming-Maus' });
    const all = [sim, real];
    expect(filterReports(all, { query: 'gaming' })).toHaveLength(1);
    expect(filterReports(all, { includeSimulated: false })).toHaveLength(1);
    expect(filterReports(all, { query: 'simulation' })).toHaveLength(1);
  });

  it('exportiert CSV korrekt mit Escaping', () => {
    const rep = createInputReport({ deviceLabel: 'Maus, "Pro"', notes: 'Zeile1\nZeile2' });
    const csv = reportsToCsv([rep]);
    const lines = csv.split('\r\n');
    expect(lines[0]).toContain('pollingHz');
    expect(csv).toContain('"Maus, ""Pro"""');
    expect(csv).toContain('"Zeile1\nZeile2"');
  });

  it('formatiert Textberichte auf Deutsch und Englisch', () => {
    const rep: InputReport = makeSimulatedReport(9);
    const de = formatReportText(rep, 'de');
    const en = formatReportText(rep, 'en');
    expect(de).toContain('Testbericht');
    expect(de).toContain('Simuliert: JA');
    expect(de).toContain('Messgrenze');
    expect(en).toContain('Test report');
    expect(en).toContain('Simulated: YES');
    expect(en).toContain('Measurement limit');
  });
});
