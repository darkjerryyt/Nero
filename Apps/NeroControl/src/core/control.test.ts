import { describe, expect, it } from 'vitest';
import {
  analyzeMovementRange,
  analyzeRestCalibration,
  analyzeReturn,
  analyzeTriggerSamples,
  buildVirtualReport,
  calibrationFromAnalysis,
  compareCorrection,
  effectiveDeadzone,
  filterSourcePads,
  assessDrift,
  builtinProfiles,
  buildDriftReport,
  cleanGamepadName,
  cloneProfile,
  computeDriftStats,
  curveValue,
  defaultCalibration,
  driftDirectionLabel,
  importProfilesData,
  normalizeStick,
  normalizeTrigger,
  recommendDeadzone,
  simulateSnapshot,
  snapshotFromGamepad,
  summarizeLatency,
  validateProfile,
  XUSB_BUTTONS,
  type PadSnapshot,
} from './control';

const sample = (t: number, x: number, y: number) => ({ t, x, y });

describe('Kalibrierung und Kurven', () => {
  it('lineare Kurve ist Identität, exponentielle und weiche Kurve bleiben monoton', () => {
    expect(curveValue(0.5, 'linear', 2)).toBe(0.5);
    expect(curveValue(0.5, 'exponential', 2)).toBe(0.25);
    expect(curveValue(0.5, 'smooth', 1)).toBe(0.5);
    expect(curveValue(0, 'smooth', 1)).toBe(0);
    expect(curveValue(1, 'exponential', 3)).toBe(1);
    for (const curve of ['linear', 'exponential', 'smooth'] as const) {
      let prev = -1;
      for (let i = 0; i <= 10; i++) {
        const v = curveValue(i / 10, curve, 2);
        expect(v).toBeGreaterThanOrEqual(prev);
        prev = v;
      }
    }
  });

  it('innere Deadzone unterdrückt Ruhewerte achsenweise', () => {
    const cfg = { ...defaultCalibration().left, innerDeadzoneX: 0.1, innerDeadzoneY: 0.2 };
    const out = normalizeStick(0.09, 0.15, cfg);
    expect(out.x).toBe(0);
    expect(out.y).toBe(0);
    const moved = normalizeStick(0.6, -0.6, cfg);
    expect(moved.x).toBeGreaterThan(0.5);
    expect(moved.y).toBeLessThan(-0.4);
  });

  it('separiert X- und Y-Deadzone sowie Außen-Deadzone', () => {
    const cfg = { ...defaultCalibration().left, innerDeadzoneX: 0.05, innerDeadzoneY: 0.25, outerDeadzone: 0.8 };
    expect(normalizeStick(0.1, 0.2, cfg).x).toBeGreaterThan(0);
    expect(normalizeStick(0.1, 0.2, cfg).y).toBe(0);
    expect(normalizeStick(0.9, 0, cfg).x).toBe(1);
  });

  it('Anti-Deadzone hebt das Minimum für aktive Eingaben an', () => {
    const cfg = { ...defaultCalibration().left, innerDeadzoneX: 0.1, innerDeadzoneY: 0.1, antiDeadzone: 0.1 };
    const out = normalizeStick(0.11, 0, cfg);
    expect(out.x).toBeGreaterThanOrEqual(0.1);
    expect(normalizeStick(0.05, 0, cfg).x).toBe(0);
  });

  it('Mittelpunkt-Offset wird vor der Deadzone abgezogen', () => {
    const cfg = { ...defaultCalibration().left, innerDeadzoneX: 0.05, innerDeadzoneY: 0.05, centerOffsetX: 0.1, centerOffsetY: -0.05 };
    expect(normalizeStick(0.1, -0.05, cfg).x).toBe(0);
    expect(normalizeStick(0.7, 0, cfg).x).toBeGreaterThan(0.5);
  });

  it('Trigger-Deadzone und -Kurve normalisieren korrekt', () => {
    const cfg = { deadzone: 0.1, curve: 'linear' as const, exponent: 1 };
    expect(normalizeTrigger(0.05, cfg)).toBe(0);
    expect(normalizeTrigger(0.55, cfg)).toBeCloseTo(0.5, 5);
    expect(normalizeTrigger(1, cfg)).toBe(1);
    const exp = { deadzone: 0, curve: 'exponential' as const, exponent: 2 };
    expect(normalizeTrigger(0.5, exp)).toBeCloseTo(0.25, 5);
  });
});

describe('Driftanalyse', () => {
  it('berechnet Mittelwert, Offset, RMS und Richtung bei konstantem Offset', () => {
    const samples = Array.from({ length: 20 }, (_, i) => sample(i * 50, 0.1, 0));
    const st = computeDriftStats(samples);
    expect(st.count).toBe(20);
    expect(st.meanX).toBeCloseTo(0.1, 5);
    expect(st.offset).toBeCloseTo(0.1, 5);
    expect(st.rms).toBeCloseTo(0, 5);
    expect(st.directionDeg).toBeCloseTo(0, 5);
    expect(st.spreadX).toBe(0);
  });

  it('erkennt Jitter, Sprünge und Aussetzer', () => {
    const samples = [sample(0, 0, 0), sample(50, 0.6, 0), sample(100, -0.4, 0), sample(600, 0.05, 0), sample(650, 0.05, 0)];
    const st = computeDriftStats(samples, 50);
    expect(st.jumps).toBeGreaterThanOrEqual(2);
    expect(st.dropouts).toBe(1);
    expect(st.maxDeviation).toBeGreaterThan(0);
  });

  it('leere Eingabe liefert sichere Nullwerte', () => {
    const st = computeDriftStats([]);
    expect(st.count).toBe(0);
    expect(st.driftStrength).toBe(0);
  });

  it('Bewertung und Empfehlung reagieren auf Offset', () => {
    const calm = computeDriftStats(Array.from({ length: 30 }, (_, i) => sample(i * 50, 0.005, 0.002)));
    const bad = computeDriftStats(Array.from({ length: 30 }, (_, i) => sample(i * 50, 0.22, -0.05)));
    expect(assessDrift(calm).level).toBe('ok');
    expect(assessDrift(bad).level).toBe('critical');
    expect(recommendDeadzone(calm)).toBeGreaterThanOrEqual(0.08);
    expect(recommendDeadzone(bad)).toBeGreaterThan(recommendDeadzone(calm));
    expect(recommendDeadzone(bad)).toBeLessThanOrEqual(0.4);
  });

  it('Richtungsbezeichnungen sind sprachabhängig', () => {
    expect(driftDirectionLabel(0, 'de')).toBe('Rechts');
    expect(driftDirectionLabel(90, 'en')).toBe('Down');
    expect(driftDirectionLabel(180, 'de')).toBe('Links');
    expect(driftDirectionLabel(270, 'en')).toBe('Up');
  });

  it('Driftbericht enthält Empfehlung, Bewertung und Dauer', () => {
    const left = Array.from({ length: 30 }, (_, i) => sample(i * 50, 0.02, 0.01));
    const right = Array.from({ length: 30 }, (_, i) => sample(i * 50, -0.01, 0.01));
    const report = buildDriftReport({ model: 'Testpad', simulated: true, conditions: 'Labor', left, right });
    expect(report.schema).toBe('nerocontrol-drift-1');
    expect(report.samplesLeft).toBe(30);
    expect(report.leftRating.level).toBe('ok');
    expect(report.recommendation.left).toBeGreaterThanOrEqual(0.08);
    expect(report.durationMs).toBe(1450);
  });

  it('Rückkehr zur Mitte wird nur nach Auslenkung gemessen', () => {
    const none = analyzeReturn([sample(0, 0.05, 0), sample(50, 0.04, 0)]);
    expect(none.deflected).toBe(false);
    expect(none.timeToReturnMs).toBeNull();
    const samples = [sample(0, 0.9, 0), sample(50, 0.8, 0), sample(100, 0.3, 0), sample(150, 0.05, 0), sample(200, 0.04, 0)];
    const ret = analyzeReturn(samples, 0.12);
    expect(ret.deflected).toBe(true);
    expect(ret.timeToReturnMs).toBe(150);
    expect(ret.peakMagnitude).toBeCloseTo(0.9, 5);
  });
});

describe('Trigger, Latenz und Profile', () => {
  it('analysiert Triggerhub, Spitze und Rückstellzeit', () => {
    const samples = [
      { t: 0, v: 0 },
      { t: 50, v: 0.5 },
      { t: 100, v: 1 },
      { t: 150, v: 0.6 },
      { t: 200, v: 0.02 },
      { t: 250, v: 0 },
    ];
    const st = analyzeTriggerSamples(samples, 0.05);
    expect(st.peak).toBe(1);
    expect(st.range).toBe(1);
    expect(st.releaseMs).toBe(100);
    expect(st.activeChanges).toBe(5);
    expect(st.current).toBe(0);
  });

  it('Latenz-Zusammenfassung berechnet Perzentile und verworfene Frames', () => {
    const s = summarizeLatency([16.7, 16.8, 17, 40, 16.6]);
    expect(s.count).toBe(5);
    expect(s.max).toBe(40);
    expect(s.dropped).toBe(1);
    expect(s.p95).toBeGreaterThanOrEqual(17);
    expect(summarizeLatency([]).count).toBe(0);
  });

  it('Standardprofile sind gültig und unabhängig kopierbar', () => {
    const profiles = builtinProfiles();
    expect(profiles.length).toBeGreaterThanOrEqual(6);
    expect(profiles.map((p) => p.name)).toContain('FPS');
    for (const p of profiles) expect(validateProfile(p).ok, p.id).toBe(true);
    const copy = cloneProfile(profiles[0]);
    copy.calibration.left.innerDeadzoneX = 0.4;
    expect(profiles[0].calibration.left.innerDeadzoneX).not.toBe(0.4);
  });

  it('ungültige Profile werden mit Fehlern abgelehnt', () => {
    const bad = { ...cloneProfile(builtinProfiles()[0]), calibration: { ...builtinProfiles()[0].calibration, left: { ...builtinProfiles()[0].calibration.left, innerDeadzoneX: 2 } } };
    const res = validateProfile(bad);
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toContain('innerDeadzoneX');
    expect(validateProfile(null).ok).toBe(false);
  });

  it('Import akzeptiert Einzelprofil, Liste und Sammlung', () => {
    const p = builtinProfiles()[0];
    expect(importProfilesData(p).profiles).toHaveLength(1);
    expect(importProfilesData([p, builtinProfiles()[1]]).profiles).toHaveLength(2);
    expect(importProfilesData({ profiles: [p] }).profiles).toHaveLength(1);
    expect(importProfilesData({ quatsch: true }).errors).toContain('Keine Profile gefunden');
  });

  it('Simulation liefert deterministische, klar markierte Werte', () => {
    const a = simulateSnapshot(1234);
    const b = simulateSnapshot(1234);
    expect(a).toEqual(b);
    expect(a.simulated).toBe(true);
    expect(a.buttons).toHaveLength(17);
    expect(a.axes).toHaveLength(4);
    expect(Math.abs(a.axes[0])).toBeLessThan(0.2);
    expect(a.buttons[6].value).toBeGreaterThanOrEqual(0);
    expect(simulateSnapshot(2000).axes[0]).not.toBe(a.axes[0]);
  });

  it('Gamepad-Snapshot übernimmt Achsen, Buttons und Verbindungshinweis', () => {
    const pad = {
      index: 0,
      id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 02fd)',
      mapping: 'standard',
      connected: true,
      axes: [0.1, -0.2, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
      timestamp: 1,
    } as unknown as Gamepad;
    const snap = snapshotFromGamepad(pad, 99);
    expect(snap.simulated).toBe(false);
    expect(snap.mapping).toBe('standard');
    expect(snap.name).toContain('Xbox Wireless Controller');
    expect(snap.connection).toContain('Bluetooth');
    expect(snap.timestamp).toBe(99);
    expect(cleanGamepadName('DualSense (Vendor: 054c)')).toBe('DualSense');
  });
});

describe('Dynamische Deadzone und erweiterte Kalibrierung', () => {
  it('Standardwerte enthalten die Felder der dynamischen Deadzone', () => {
    const cfg = defaultCalibration().left;
    expect(cfg.dynamicDeadzone).toBe(false);
    expect(cfg.dynamicDeadzoneMax).toBeGreaterThan(0);
    expect(cfg.noiseEstimate).toBe(0);
  });

  it('dynamicDeadzone erweitert die Deadzone um 3 × Rauschen bis zum Maximum', () => {
    const base = { ...defaultCalibration().left, innerDeadzoneX: 0.05, innerDeadzoneY: 0.05 };
    const dyn = { ...base, dynamicDeadzone: true, dynamicDeadzoneMax: 0.1, noiseEstimate: 0.02 };
    expect(effectiveDeadzone(base, 'x')).toBeCloseTo(0.05, 5);
    expect(effectiveDeadzone(dyn, 'x')).toBeCloseTo(0.11, 5);
    expect(normalizeStick(0.1, 0, base).x).toBeGreaterThan(0);
    expect(normalizeStick(0.1, 0, dyn).x).toBe(0);
    const capped = { ...dyn, dynamicDeadzoneMax: 0.02 };
    expect(effectiveDeadzone(capped, 'y')).toBeCloseTo(0.07, 5);
  });

  it('erkennt konstante Drift über mehrere Zeitabschnitte', () => {
    const samples = [];
    for (let p = 0; p < 3; p++) {
      for (let i = 0; i < 40; i++) samples.push(sample(p * 2000 + i * 50, 0.05 + (i % 2 ? 0.0005 : -0.0005), 0.01));
    }
    const a = analyzeRestCalibration(samples, { side: 'left', periodMs: 2000 });
    expect(a.count).toBe(120);
    expect(a.periodCount).toBe(3);
    expect(a.offset).toBeGreaterThan(0.04);
    expect(a.constantDrift).toBe(true);
    expect(a.randomNoise).toBe(false);
    expect(a.classification).toBe('constant-drift');
    expect(a.driftConsistency).toBeGreaterThan(0.6);
    expect(a.recommendation.centerOffsetX).toBeCloseTo(0.05, 2);
    expect(a.recommendation.centerOffsetY).toBeCloseTo(0.01, 2);
    expect(a.recommendation.deadzoneX).toBeGreaterThanOrEqual(0.06);
    expect(a.confidence).toBeGreaterThan(0.5);
  });

  it('erkennt zufälliges Rauschen und empfiehlt dynamische Deadzone', () => {
    const samples = Array.from({ length: 120 }, (_, i) => {
      const sign = i % 2 === 0 ? 1 : -1;
      return sample(i * 50, sign * 0.07, sign * 0.05);
    });
    const a = analyzeRestCalibration(samples, { periodMs: 2000 });
    expect(a.randomNoise).toBe(true);
    expect(a.constantDrift).toBe(false);
    expect(a.noiseRms).toBeGreaterThan(0.04);
    expect(a.classification).toBe('random-noise');
    expect(a.recommendation.dynamicDeadzone).toBe(true);
    expect(a.recommendation.dynamicDeadzoneMax).toBeGreaterThan(0);
    expect(a.recommendation.noiseEstimate).toBeGreaterThan(0);
  });

  it('erkennt ungleichmäßiges X/Y-Verhalten und Kombinationen', () => {
    const unevenSamples = Array.from({ length: 120 }, (_, i) => sample(i * 50, i % 2 === 0 ? 0.03 : -0.03, 0));
    const u = analyzeRestCalibration(unevenSamples, { periodMs: 2000 });
    expect(u.uneven).toBe(true);
    expect(u.unevenness).toBeGreaterThanOrEqual(1.8);
    expect(u.classification === 'uneven' || u.classification === 'mixed').toBe(true);
    const mixed = analyzeRestCalibration(
      Array.from({ length: 120 }, (_, i) => sample(i * 50, 0.08 + (i % 2 ? 0.05 : -0.05), 0)),
      { periodMs: 2000 },
    );
    expect(mixed.constantDrift).toBe(true);
    expect(mixed.randomNoise).toBe(true);
    expect(mixed.classification).toBe('mixed');
  });

  it('leere Messung liefert insufficient und sichere Werte', () => {
    const a = analyzeRestCalibration([], { side: 'right' });
    expect(a.side).toBe('right');
    expect(a.classification).toBe('insufficient');
    expect(a.count).toBe(0);
    expect(a.recommendation.deadzone).toBe(0.08);
  });

  it('Kalibrierungsempfehlung und Vorher/Nachher-Vergleich', () => {
    const samples = Array.from({ length: 60 }, (_, i) => sample(i * 50, 0.1 + (i % 2 ? 0.002 : -0.002), 0.05));
    const analysis = analyzeRestCalibration(samples, { side: 'left', periodMs: 2000 });
    const before = defaultCalibration().left;
    const after = calibrationFromAnalysis(before, analysis);
    expect(after.centerOffsetX).toBeCloseTo(analysis.recommendation.centerOffsetX, 4);
    expect(after.innerDeadzoneX).toBe(analysis.recommendation.deadzoneX);
    expect(after.innerDeadzoneY).toBe(analysis.recommendation.deadzoneY);
    const cmp = compareCorrection(samples, before, after);
    expect(cmp.count).toBe(60);
    expect(cmp.before.activeRatio).toBeGreaterThan(0);
    expect(cmp.after.offset).toBeLessThan(cmp.before.offset);
    expect(cmp.after.activeRatio).toBeLessThanOrEqual(cmp.before.activeRatio);
    expect(cmp.improvement.offsetReductionPct).toBeGreaterThan(0);
    expect(cmp.improvement.outputZeroPctAfter).toBe(100);
  });

  it('analysiert Bewegungsbereich auf Hub, Symmetrie und Balance', () => {
    const circle = Array.from({ length: 120 }, (_, i) => {
      const a = (i / 120) * Math.PI * 2;
      return sample(i * 40, Math.cos(a) * 0.95, Math.sin(a) * 0.95);
    });
    const r = analyzeMovementRange(circle);
    expect(r.rangeOk).toBe(true);
    expect(r.uneven).toBe(false);
    expect(r.balance).toBeGreaterThan(0.9);
    expect(r.rangeX).toBeGreaterThan(1.7);
    const skewed = Array.from({ length: 120 }, (_, i) => {
      const a = (i / 120) * Math.PI * 2;
      return sample(i * 40, Math.cos(a) * 0.95, Math.sin(a) * 0.45);
    });
    const s = analyzeMovementRange(skewed);
    expect(s.rangeOk).toBe(true);
    expect(s.uneven).toBe(true);
    expect(s.balance).toBeLessThan(0.7);
    expect(analyzeMovementRange([]).labelDe).toContain('wenige');
  });

  it('alte Profile ohne neue Felder bleiben gültig und werden ergänzt', () => {
    const p = builtinProfiles()[0];
    const legacy = JSON.parse(JSON.stringify(p));
    delete legacy.calibration.left.dynamicDeadzone;
    delete legacy.calibration.left.dynamicDeadzoneMax;
    delete legacy.calibration.left.noiseEstimate;
    const res = validateProfile(legacy);
    expect(res.ok).toBe(true);
    expect(res.profile?.calibration.left.dynamicDeadzone).toBe(false);
    expect(res.profile?.calibration.left.dynamicDeadzoneMax).toBe(0.08);
    const bad = JSON.parse(JSON.stringify(p));
    bad.calibration.left.dynamicDeadzoneMax = 0.9;
    expect(validateProfile(bad).ok).toBe(false);
  });
});

describe('Virtueller Controller: XUSB-Bericht und Quellenfilter', () => {
  const makePad = (axes: number[], buttons: { pressed: boolean; value: number }[]): PadSnapshot => ({
    index: 0,
    id: 'Testpad',
    name: 'Testpad',
    mapping: 'standard',
    connected: true,
    axes,
    buttons,
    timestamp: 1,
    simulated: false,
    connection: 'USB',
  });
  const mkButtons = (overrides: Record<number, { pressed: boolean; value: number }> = {}) =>
    Array.from({ length: 17 }, (_, i) => overrides[i] ?? { pressed: false, value: 0 });

  it('überträgt Buttons, Trigger und invertiert die Y-Achse', () => {
    const cal = defaultCalibration();
    cal.left.centerOffsetX = 0.1;
    cal.left.innerDeadzoneX = 0.05;
    const pad = makePad([0.1, -0.5, 0.4, 0.4], mkButtons({ 0: { pressed: true, value: 1 }, 6: { pressed: true, value: 0.55 }, 12: { pressed: true, value: 1 } }));
    const rep = buildVirtualReport(pad, cal);
    expect(rep.buttons & XUSB_BUTTONS.A).toBe(XUSB_BUTTONS.A);
    expect(rep.buttons & XUSB_BUTTONS.DPAD_UP).toBe(XUSB_BUTTONS.DPAD_UP);
    expect(rep.lx).toBe(0);
    expect(rep.ly).toBeGreaterThan(0); // Gamepad Y negativ (oben) → XInput Y positiv
    expect(rep.ry).toBeLessThan(0); // Gamepad Y positiv (unten) → XInput Y negativ
    expect(rep.lt).toBeGreaterThan(120);
    expect(rep.lt).toBeLessThan(150);
    expect(rep.rt).toBe(0);
    expect(rep.lx).toBeGreaterThanOrEqual(-32768);
    expect(rep.lx).toBeLessThanOrEqual(32767);
  });

  it('Deadzone unterdrückt Ruhewerte im virtuellen Bericht', () => {
    const pad = makePad([0.01, -0.01, 0.01, 0.01], mkButtons({ 1: { pressed: true, value: 1 } }));
    const rep = buildVirtualReport(pad, defaultCalibration());
    expect(rep.lx).toBe(0);
    expect(rep.ly).toBe(0);
    expect(rep.rx).toBe(0);
    expect(rep.ry).toBe(0);
    expect(rep.buttons).toBe(XUSB_BUTTONS.B);
  });

  it('Quellenfilter entfernt nur den eigenen virtuellen Controller', () => {
    const physical = { ...makePad([0, 0, 0, 0], mkButtons()), index: 0, id: 'Xbox 360 Controller (XInput)' };
    const virtualPad = { ...makePad([0, 0, 0, 0], mkButtons()), index: 1, id: 'Xbox 360 Controller (XInput)' };
    const sim = { ...makePad([0, 0, 0, 0], mkButtons()), index: -1, simulated: true };
    const all = [physical, virtualPad, sim];
    const filtered = filterSourcePads(all, { virtualActive: true, virtualUserIndex: 1 });
    expect(filtered.map((p) => p.index)).toEqual([0, -1]);
    expect(filterSourcePads(all, { virtualActive: false, virtualUserIndex: 1 })).toHaveLength(3);
    expect(filterSourcePads(all, { virtualActive: true, virtualUserIndex: null })).toHaveLength(3);
  });
});
