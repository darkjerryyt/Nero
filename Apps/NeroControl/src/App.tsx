import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Cpu,
  Crosshair,
  Download,
  ExternalLink,
  FileJson,
  Gamepad2,
  Gauge,
  History,
  Play,
  Plug,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  Settings,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Target,
  Timer,
  Trash2,
  Upload,
  Vibrate,
} from 'lucide-react';
import { createLogger, formatBytes, host } from '@nero/platform';
import {
  EmptyState,
  GamingShell,
  MetricCard,
  Notice,
  PageHead,
  Panel,
  Pill,
  SimBanner,
  Sparkline,
  Modal,
  collectGamingDiagnostics,
  exportGamingJson,
  formatLocalTime,
  gamingInvoke,
  importGamingJson,
  loadJsonSetting,
  nowStamp,
  publishGamingState,
  saveJsonSetting,
  useGamingPrefs,
} from '@nero/gaming';
import {
  BUTTON_LABELS_DE,
  BUTTON_LABELS_EN,
  activeConnectionLabel,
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
  buildDriftReport,
  builtinProfiles,
  cleanGamepadName,
  cloneProfile,
  computeDriftStats,
  defaultCalibration,
  defaultStickCalibration,
  defaultTriggerCalibration,
  driftDirectionLabel,
  importProfilesData,
  normalizeStick,
  normalizeTrigger,
  recommendDeadzone,
  simulateSnapshot,
  snapshotFromGamepad,
  summarizeLatency,
  validateProfile,
  type CalibrationAnalysis,
  type ControllerCalibration,
  type ControlProfile,
  type CorrectionComparison,
  type DriftReport,
  type RangeAnalysis,
  type LatencySummary,
  type PadSnapshot,
  type ReturnAnalysis,
  type StickCalibration,
  type StickSample,
  type TriggerCalibration,
  type TriggerStats,
  clamp,
} from './core/control';
import { ControllerSchematic, CurvePreview, StickDiagram, StickPad, TriggerBar } from './components/visuals';

const log = createLogger('nerocontrol');
const PROFILES_KEY = 'nerocontrol:profiles:v1';
const ACTIVE_KEY = 'nerocontrol:active:v1';
const HISTORY_KEY = 'nerocontrol:history:v1';
const APP_VERSION = '1.1.0';

type Section = 'overview' | 'drift' | 'calibration' | 'virtual' | 'profiles' | 'devicetest' | 'settings';
type DeviceTab = 'buttons' | 'triggers' | 'vibration' | 'gyro' | 'latency';

interface DriverInfo {
  ok: boolean;
  isWindows: boolean;
  checkedAt: number;
  vigem: {
    installed: boolean;
    running: boolean;
    version: string | null;
    deviceName: string | null;
    serviceStatus: string;
    startType?: string | null;
    license: string;
    project: string;
    sourceUrl: string;
    uninstallCommand: string | null;
    uninstallGuid: string | null;
  };
  hidhide: {
    installed: boolean;
    running: boolean;
    version: string | null;
    serviceStatus: string | null;
    cliPath: string | null;
    license: string;
    docsUrl: string;
  };
  helper: { available: boolean; kind: string };
  canCreate: boolean;
  error: string | null;
}

interface VirtualStatus {
  active: boolean;
  starting: boolean;
  userIndex: number | null;
  serial: number | null;
  startedAt: number | null;
  updates: number;
  lastUpdateAt: number | null;
  lastError: string | null;
  helperAvailable: boolean;
  shortcut: string;
  shortcutLabel: string;
  shortcutRegistered: boolean;
}

interface HistoryEntry {
  id: string;
  kind: 'drift' | 'latency' | 'return' | 'calibration' | 'range';
  at: number;
  model: string;
  simulated: boolean;
  summaryDe: string;
  summaryEn: string;
  data?: unknown;
}

interface ButtonAnomaly {
  key: string;
  at: number;
  kind: 'stuck' | 'multi';
  buttons: number[];
}

type ActiveGamepad = Omit<Gamepad, 'vibrationActuator'> & {
  vibrationActuator?: {
    playEffect?: (
      type: string,
      params: { startDelay?: number; duration: number; strongMagnitude?: number; weakMagnitude?: number },
    ) => Promise<string>;
    reset?: () => Promise<string>;
  } | null;
};

interface PnpDevice {
  name: string;
  manufacturer?: string;
  pnpClass?: string;
  status?: string;
  instanceId?: string;
  service?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function SliderField({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  format?: (value: number) => string;
}) {
  return (
    <label className="g-label nc-field">
      <span className="nc-field-head">
        <span>{label}</span>
        <span className="g-mono">{format ? format(value) : value.toFixed(2)}</span>
      </span>
      <input type="range" className="nc-range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export default function App() {
  const { lang, t, prefs, setLang, setTheme, ready } = useGamingPrefs();
  const [section, setSection] = useState<Section>('overview');
  const [deviceTab, setDeviceTab] = useState<DeviceTab>('buttons');
  const [profileTab, setProfileTab] = useState<'profiles' | 'integration'>('profiles');
  const [simulation, setSimulation] = useState(false);
  const simulationRef = useRef(simulation);
  simulationRef.current = simulation;

  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'warn' | 'err' } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const notify = useCallback((msg: string, tone: 'ok' | 'warn' | 'err' = 'ok') => {
    setToast({ msg, tone });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  /* ------------------------- Controller-Erkennung ------------------------- */

  const [pads, setPads] = useState<PadSnapshot[]>([]);
  const [activePadId, setActivePadId] = useState<string>('');
  const allLatestRef = useRef<PadSnapshot[]>([]);
  const virtualActiveRef = useRef(false);
  const virtualUserIndexRef = useRef<number | null>(null);
  const [connectionHistory, setConnectionHistory] = useState<
    { at: number; type: 'connected' | 'disconnected'; name: string; connection: string }[]
  >([]);

  useEffect(() => {
    let raf = 0;
    let lastPush = 0;
    const loop = (ts: number) => {
      let raw: Gamepad[] = [];
      try {
        raw =
          typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
            ? Array.from(navigator.getGamepads()).filter((g): g is Gamepad => !!g)
            : [];
      } catch {
        raw = [];
      }
      let snaps = raw.map((g) => snapshotFromGamepad(g, ts));
      snaps = filterSourcePads(snaps, { virtualActive: virtualActiveRef.current, virtualUserIndex: virtualUserIndexRef.current });
      if (simulationRef.current) snaps = [simulateSnapshot(ts), ...snaps];
      allLatestRef.current = snaps;
      if (ts - lastPush > 50) {
        lastPush = ts;
        setPads(snaps);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const onConnected = (ev: Event) => {
      const e = ev as GamepadEvent;
      const gp = e.gamepad;
      if (!gp) return;
      const name = cleanGamepadName(gp.id || `Gamepad ${gp.index}`);
      setConnectionHistory((prev) =>
        [{ at: Date.now(), type: 'connected' as const, name, connection: activeConnectionLabel(snapshotFromGamepad(gp, Date.now())) }, ...prev].slice(0, 60),
      );
      log.info('Controller verbunden', name);
    };
    const onDisconnected = (ev: Event) => {
      const e = ev as GamepadEvent;
      const gp = e.gamepad;
      const name = gp ? cleanGamepadName(gp.id || `Gamepad ${gp.index}`) : 'Controller';
      setConnectionHistory((prev) =>
        [{ at: Date.now(), type: 'disconnected' as const, name, connection: '—' }, ...prev].slice(0, 60),
      );
      log.info('Controller getrennt', name);
    };
    window.addEventListener('gamepadconnected', onConnected);
    window.addEventListener('gamepaddisconnected', onDisconnected);
    return () => {
      window.removeEventListener('gamepadconnected', onConnected);
      window.removeEventListener('gamepaddisconnected', onDisconnected);
    };
  }, []);

  const activePad = useMemo(
    () => pads.find((p) => p.id === activePadId) || pads.find((p) => !p.simulated) || pads[0] || null,
    [pads, activePadId],
  );
  const activePadIdRef = useRef('');
  const activePadRef = useRef<PadSnapshot | null>(null);
  useEffect(() => {
    activePadIdRef.current = activePad ? activePad.id : '';
    activePadRef.current = activePad;
  }, [activePad]);

  const toggleSimulation = () => {
    setSimulation((prev) => {
      const next = !prev;
      if (next) setActivePadId('simulation-nerocontrol');
      else setActivePadId('');
      return next;
    });
  };

  const buttonLabels = lang === 'de' ? BUTTON_LABELS_DE : BUTTON_LABELS_EN;
  const buttonLabel = (i: number) => buttonLabels[i] || `Button ${i}`;

  /* ------------------------- Profile & Einstellungen ------------------------- */

  const [profiles, setProfiles] = useState<ControlProfile[]>(() => builtinProfiles());
  const [activeProfileId, setActiveProfileId] = useState('builtin-general');
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [autoSwitch, setAutoSwitch] = useState(true);

  useEffect(() => {
    let alive = true;
    Promise.all([
      loadJsonSetting<ControlProfile[]>(PROFILES_KEY, builtinProfiles()),
      loadJsonSetting<string>(ACTIVE_KEY, 'builtin-general'),
      loadJsonSetting<HistoryEntry[]>(HISTORY_KEY, []),
      loadJsonSetting<boolean>('nerocontrol:autoswitch', true),
    ]).then(([storedProfiles, storedActive, storedHistory, storedAuto]) => {
      if (!alive) return;
      const valid = Array.isArray(storedProfiles)
        ? storedProfiles.map((p) => validateProfile(p)).filter((r) => r.ok && r.profile).map((r) => r.profile as ControlProfile)
        : [];
      const next = valid.length ? valid : builtinProfiles();
      setProfiles(next);
      setActiveProfileId(next.some((p) => p.id === storedActive) ? storedActive : next[0].id);
      setHistory(Array.isArray(storedHistory) ? storedHistory.slice(0, 80) : []);
      setAutoSwitch(storedAuto !== false);
      setLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || profiles[0],
    [profiles, activeProfileId],
  );
  const activeProfileRef = useRef<ControlProfile | undefined>(activeProfile);
  activeProfileRef.current = activeProfile;

  const persistProfiles = useCallback((next: ControlProfile[]) => {
    setProfiles(next);
    void saveJsonSetting(PROFILES_KEY, next);
  }, []);

  const applyActiveProfile = useCallback((id: string) => {
    setActiveProfileId(id);
    void saveJsonSetting(ACTIVE_KEY, id);
  }, []);

  const updateCalibration = useCallback(
    (updater: (cal: ControllerCalibration) => ControllerCalibration) => {
      if (!activeProfile) return;
      const next = profiles.map((p) => {
        if (p.id !== activeProfile.id) return p;
        const copy = cloneProfile(p);
        copy.calibration = updater(copy.calibration);
        return copy;
      });
      persistProfiles(next);
    },
    [activeProfile, profiles, persistProfiles],
  );

  const updateStick = useCallback(
    (side: 'left' | 'right', patch: Partial<StickCalibration>) => {
      updateCalibration((cal) => ({ ...cal, [side]: { ...cal[side], ...patch } }));
    },
    [updateCalibration],
  );

  const updateTrigger = useCallback(
    (side: 'triggerLeft' | 'triggerRight', patch: Partial<TriggerCalibration>) => {
      updateCalibration((cal) => ({ ...cal, [side]: { ...cal[side], ...patch } }));
    },
    [updateCalibration],
  );

  const pushHistory = useCallback((entry: Omit<HistoryEntry, 'id' | 'at'>) => {
    const full: HistoryEntry = {
      ...entry,
      id: `h-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      at: Date.now(),
    };
    setHistory((prev) => {
      const next = [full, ...prev].slice(0, 80);
      void saveJsonSetting(HISTORY_KEY, next);
      return next;
    });
  }, []);

  /* ------------------------- Laufende Sticks ------------------------- */

  const [liveTrail, setLiveTrail] = useState<{ left: { x: number; y: number }[]; right: { x: number; y: number }[] }>({
    left: [],
    right: [],
  });
  const [correctedTrail, setCorrectedTrail] = useState<{ left: { x: number; y: number }[]; right: { x: number; y: number }[] }>({
    left: [],
    right: [],
  });
  useEffect(() => {
    const timer = setInterval(() => {
      const pad = activePadRef.current;
      if (!pad) return;
      const lx = pad.axes[0] ?? 0;
      const ly = pad.axes[1] ?? 0;
      const rx = pad.axes[2] ?? 0;
      const ry = pad.axes[3] ?? 0;
      setLiveTrail((prev) => ({
        left: [...prev.left.slice(-70), { x: lx, y: ly }],
        right: [...prev.right.slice(-70), { x: rx, y: ry }],
      }));
      const cal = activeProfileRef.current?.calibration ?? defaultCalibration();
      const cl = normalizeStick(lx, ly, cal.left);
      const cr = normalizeStick(rx, ry, cal.right);
      setCorrectedTrail((prev) => ({
        left: [...prev.left.slice(-70), { x: cl.x, y: cl.y }],
        right: [...prev.right.slice(-70), { x: cr.x, y: cr.y }],
      }));
    }, 100);
    return () => clearInterval(timer);
  }, []);

  const leftRaw = { x: activePad?.axes[0] ?? 0, y: activePad?.axes[1] ?? 0 };
  const rightRaw = { x: activePad?.axes[2] ?? 0, y: activePad?.axes[3] ?? 0 };
  const leftCorrected = useMemo(
    () => normalizeStick(leftRaw.x, leftRaw.y, activeProfile?.calibration.left ?? defaultStickCalibration()),
    [leftRaw.x, leftRaw.y, activeProfile],
  );
  const rightCorrected = useMemo(
    () => normalizeStick(rightRaw.x, rightRaw.y, activeProfile?.calibration.right ?? defaultStickCalibration()),
    [rightRaw.x, rightRaw.y, activeProfile],
  );
  const [vizSide, setVizSide] = useState<'left' | 'right'>('left');
  const vizRaw = vizSide === 'left' ? leftRaw : rightRaw;
  const vizCorrected = vizSide === 'left' ? leftCorrected : rightCorrected;
  const vizCfg = activeProfile?.calibration[vizSide] ?? defaultStickCalibration();

  /* ------------------------- PnP-Geräte ------------------------- */

  const [pnp, setPnp] = useState<{
    ok: boolean;
    devices: PnpDevice[];
    totalDevices?: number;
    source?: string;
    note?: string;
    error?: string;
    scannedAt?: number;
  } | null>(null);
  const [pnpLoading, setPnpLoading] = useState(false);
  const loadPnp = useCallback(async () => {
    setPnpLoading(true);
    try {
      if (!host.isDesktop) {
        setPnp({ ok: false, devices: [], error: 'PnP-Abfrage nur unter Windows verfügbar.' });
        return;
      }
      const res = await gamingInvoke<{ ok: boolean; devices: PnpDevice[]; totalDevices?: number; source?: string; note?: string; error?: string; scannedAt?: number }>(
        'nero:gaming:control-devices',
      );
      setPnp({ ...res, devices: Array.isArray(res?.devices) ? res.devices : [] });
    } catch (e) {
      setPnp({ ok: false, devices: [], error: String((e as Error)?.message || e) });
    } finally {
      setPnpLoading(false);
    }
  }, []);
  useEffect(() => {
    if (section === 'overview' && !pnp && !pnpLoading) void loadPnp();
  }, [section, pnp, pnpLoading, loadPnp]);

  /* ------------------------- Drift-Diagnose ------------------------- */

  const [driftDurationSec, setDriftDurationSec] = useState(10);
  const [customDriftSec, setCustomDriftSec] = useState(15);
  const [driftSession, setDriftSession] = useState<{ active: boolean; startedAt: number; durationMs: number; model: string; simulated: boolean; targetSec: number } | null>(
    null,
  );
  const driftLeftRef = useRef<StickSample[]>([]);
  const driftRightRef = useRef<StickSample[]>([]);
  const driftStartRef = useRef(0);
  const driftDurationRef = useRef(0);
  const driftDoneRef = useRef(false);
  const [driftElapsedMs, setDriftElapsedMs] = useState(0);
  const [liveDrift, setLiveDrift] = useState<{ left: ReturnType<typeof computeDriftStats>; right: ReturnType<typeof computeDriftStats> } | null>(null);
  const [driftReport, setDriftReport] = useState<DriftReport | null>(null);

  const finalizeDrift = useCallback(
    (model: string, simulated: boolean, actualDurationMs: number) => {
      if (driftDoneRef.current) return;
      driftDoneRef.current = true;
      const leftSamples = driftLeftRef.current;
      const rightSamples = driftRightRef.current;
      setDriftSession(null);
      if (!leftSamples.length && !rightSamples.length) {
        notify(t('Keine Messwerte aufgezeichnet.', 'No measurements recorded.'), 'warn');
        return;
      }
      const conditions =
        lang === 'de'
          ? `Sticks in Ruhe gelassen; Software-Polling ~20 Hz; Messdauer ${(actualDurationMs / 1000).toFixed(1)} s; Modell: ${model}; Quelle: ${simulated ? 'Simulation (synthetisch)' : 'Gamepad-API (real)'}.`
          : `Sticks left at rest; software polling ~20 Hz; duration ${(actualDurationMs / 1000).toFixed(1)} s; model: ${model}; source: ${simulated ? 'simulation (synthetic)' : 'Gamepad API (real)'}.`;
      const report = buildDriftReport({ model, simulated, conditions, left: leftSamples, right: rightSamples, expectedDtMs: 50 });
      setDriftReport(report);
      setLiveDrift({ left: report.left, right: report.right });
      pushHistory({
        kind: 'drift',
        model,
        simulated,
        summaryDe: `Driftstärke links ${report.left.driftStrength.toFixed(3)} (${report.leftRating.labelDe}), rechts ${report.right.driftStrength.toFixed(3)} (${report.rightRating.labelDe}); ${Math.round(report.durationMs / 1000)} s.`,
        summaryEn: `Drift strength left ${report.left.driftStrength.toFixed(3)} (${report.leftRating.labelEn}), right ${report.right.driftStrength.toFixed(3)} (${report.rightRating.labelEn}); ${Math.round(report.durationMs / 1000)} s.`,
        data: report,
      });
      log.info('Drift-Diagnose abgeschlossen', { model, simulated, left: report.left.driftStrength, right: report.right.driftStrength });
      notify(t('Drift-Diagnose abgeschlossen.', 'Drift diagnosis complete.'), 'ok');
    },
    [lang, log, notify, pushHistory, t],
  );

  const startDriftTest = (seconds: number) => {
    const pad = activePadRef.current;
    if (!pad) {
      notify(t('Kein Controller verbunden. Verbinde einen Controller oder aktiviere die Simulation.', 'No controller connected. Connect a controller or enable simulation.'), 'warn');
      return;
    }
    const dur = clamp(Math.round(seconds), 2, 3600);
    driftLeftRef.current = [];
    driftRightRef.current = [];
    driftStartRef.current = performance.now();
    driftDurationRef.current = dur * 1000;
    driftDoneRef.current = false;
    setDriftElapsedMs(0);
    setLiveDrift(null);
    setDriftReport(null);
    setDriftSession({ active: true, startedAt: Date.now(), durationMs: dur * 1000, model: pad.name, simulated: pad.simulated, targetSec: dur });
  };

  const stopDriftTest = () => {
    if (!driftSession) return;
    const elapsed = performance.now() - driftStartRef.current;
    const pad = activePadRef.current;
    finalizeDrift(driftSession.model || pad?.name || '—', driftSession.simulated, elapsed);
  };

  useEffect(() => {
    if (!driftSession?.active) return;
    let cancelled = false;
    const timer = setInterval(() => {
      if (cancelled || driftDoneRef.current) return;
      const pad = activePadRef.current;
      if (!pad) return;
      const elapsed = performance.now() - driftStartRef.current;
      const tms = elapsed;
      driftLeftRef.current.push({ t: tms, x: pad.axes[0] ?? 0, y: pad.axes[1] ?? 0 });
      driftRightRef.current.push({ t: tms, x: pad.axes[2] ?? 0, y: pad.axes[3] ?? 0 });
      setDriftElapsedMs(elapsed);
      setLiveDrift({
        left: computeDriftStats(driftLeftRef.current, 50),
        right: computeDriftStats(driftRightRef.current, 50),
      });
      if (elapsed >= driftDurationRef.current) finalizeDrift(driftSession.model, driftSession.simulated, elapsed);
    }, 50);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [driftSession, finalizeDrift]);

  /* ------------------------- Rückkehr-Test ------------------------- */

  const [returnSession, setReturnSession] = useState<{ model: string; simulated: boolean } | null>(null);
  const [returnResult, setReturnResult] = useState<{ left: ReturnAnalysis; right: ReturnAnalysis } | null>(null);
  const [returnElapsedMs, setReturnElapsedMs] = useState(0);
  const returnLeftRef = useRef<StickSample[]>([]);
  const returnRightRef = useRef<StickSample[]>([]);
  const returnStartRef = useRef(0);
  const returnDoneRef = useRef(false);

  const startReturnTest = () => {
    const pad = activePadRef.current;
    if (!pad) {
      notify(t('Kein Controller verbunden.', 'No controller connected.'), 'warn');
      return;
    }
    returnLeftRef.current = [];
    returnRightRef.current = [];
    returnStartRef.current = performance.now();
    returnDoneRef.current = false;
    setReturnElapsedMs(0);
    setReturnResult(null);
    setReturnSession({ model: pad.name, simulated: pad.simulated });
  };

  useEffect(() => {
    if (!returnSession) return;
    const timer = setInterval(() => {
      if (returnDoneRef.current) return;
      const pad = activePadRef.current;
      if (!pad) return;
      const elapsed = performance.now() - returnStartRef.current;
      returnLeftRef.current.push({ t: elapsed, x: pad.axes[0] ?? 0, y: pad.axes[1] ?? 0 });
      returnRightRef.current.push({ t: elapsed, x: pad.axes[2] ?? 0, y: pad.axes[3] ?? 0 });
      setReturnElapsedMs(elapsed);
      if (elapsed >= 4000) {
        returnDoneRef.current = true;
        const left = analyzeReturn(returnLeftRef.current, 0.12);
        const right = analyzeReturn(returnRightRef.current, 0.12);
        setReturnResult({ left, right });
        setReturnSession(null);
        pushHistory({
          kind: 'return',
          model: returnSession.model,
          simulated: returnSession.simulated,
          summaryDe: `Rückkehr links ${left.deflected ? (left.timeToReturnMs === null ? 'nicht zurückgekehrt' : `${Math.round(left.timeToReturnMs)} ms`) : 'nicht ausgelenkt'}, rechts ${right.deflected ? (right.timeToReturnMs === null ? 'nicht zurückgekehrt' : `${Math.round(right.timeToReturnMs)} ms`) : 'nicht ausgelenkt'}.`,
          summaryEn: `Return left ${left.deflected ? (left.timeToReturnMs === null ? 'did not return' : `${Math.round(left.timeToReturnMs)} ms`) : 'not deflected'}, right ${right.deflected ? (right.timeToReturnMs === null ? 'did not return' : `${Math.round(right.timeToReturnMs)} ms`) : 'not deflected'}.`,
          data: { left, right },
        });
      }
    }, 50);
    return () => clearInterval(timer);
  }, [returnSession, pushHistory]);

  /* ------------------------- Virtueller Controller ------------------------- */

  const [driverInfo, setDriverInfo] = useState<DriverInfo | null>(null);
  const [driverLoading, setDriverLoading] = useState(false);
  const [vcStatus, setVcStatus] = useState<VirtualStatus | null>(null);
  const [vcBusy, setVcBusy] = useState(false);

  useEffect(() => {
    virtualActiveRef.current = !!vcStatus?.active;
    virtualUserIndexRef.current = vcStatus?.userIndex ?? null;
  }, [vcStatus?.active, vcStatus?.userIndex]);

  const loadDriverInfo = useCallback(async (force = false) => {
    if (!host.isDesktop) return;
    setDriverLoading(true);
    try {
      const info = await gamingInvoke<DriverInfo>('nero:control:driver-info', { force });
      setDriverInfo(info);
    } catch (e) {
      log.warn('Treiberstatus fehlgeschlagen', e);
    } finally {
      setDriverLoading(false);
    }
  }, []);

  const refreshVcStatus = useCallback(async () => {
    if (!host.isDesktop) return;
    try {
      const s = await gamingInvoke<VirtualStatus>('nero:control:virtual-status');
      setVcStatus(s);
    } catch {
      /* Statusabfrage ist optional */
    }
  }, []);

  useEffect(() => {
    if (!host.isDesktop) return;
    void loadDriverInfo();
    void refreshVcStatus();
    const bridge = (window as unknown as { neroDesktop?: { on?: (ch: string, cb: (data: unknown) => void) => () => void } }).neroDesktop;
    const off = bridge?.on?.('nero:control:virtual-event', (data) => {
      const evt = data as { type?: string; message?: string };
      void refreshVcStatus();
      if (evt?.type === 'emergency-stop') {
        notify(evt.message || t('Not-Aus ausgelöst.', 'Emergency stop triggered.'), 'warn');
      } else if (evt?.type === 'exited') {
        notify(evt.message || t('Virtueller Controller beendet – Originaleingabe ist wieder aktiv.', 'Virtual controller stopped – original input is active again.'), 'err');
      }
    });
    return () => {
      try {
        off?.();
      } catch {
        /* ignore */
      }
    };
  }, [loadDriverInfo, refreshVcStatus, notify, t]);

  useEffect(() => {
    if (!vcStatus?.active) return;
    const timer = setInterval(() => void refreshVcStatus(), 1000);
    return () => clearInterval(timer);
  }, [vcStatus?.active, refreshVcStatus]);

  // Korrigierte Eingaben ~60 Hz an den virtuellen Controller senden.
  useEffect(() => {
    if (!vcStatus?.active || !activePad) return;
    let cancelled = false;
    const send = () => {
      if (cancelled) return;
      const pad = activePadRef.current;
      const prof = activeProfileRef.current;
      if (!pad || !prof) return;
      const report = buildVirtualReport(pad, prof.calibration);
      void gamingInvoke('nero:control:virtual-update', report).catch(() => undefined);
    };
    send();
    const timer = setInterval(send, 16);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [vcStatus?.active, activePad?.id, activeProfileId]);

  const startVirtual = async () => {
    if (vcBusy || !host.isDesktop) return;
    if (!activePad) {
      notify(t('Kein Controller verbunden. Verbinde einen Controller oder aktiviere die Simulation.', 'No controller connected. Connect a controller or enable simulation.'), 'warn');
      return;
    }
    setVcBusy(true);
    try {
      const res = await gamingInvoke<{ ok: boolean; userIndex?: number | null; error?: string }>('nero:control:virtual-start');
      await refreshVcStatus();
      if (res.ok) {
        notify(t(`Virtueller Controller aktiv (XInput-Slot ${res.userIndex ?? '—'}).`, `Virtual controller active (XInput slot ${res.userIndex ?? '—'}).`), 'ok');
      } else {
        notify(res.error || t('Start des virtuellen Controllers fehlgeschlagen.', 'Virtual controller start failed.'), 'err');
      }
    } catch (e) {
      notify(String((e as Error)?.message || e), 'err');
    } finally {
      setVcBusy(false);
    }
  };

  const stopVirtual = async (reason: 'user' | 'emergency' = 'user') => {
    if (!host.isDesktop) return;
    try {
      const res = await gamingInvoke<{ ok: boolean; wasActive?: boolean }>('nero:control:virtual-stop');
      await refreshVcStatus();
      if (reason === 'emergency') {
        notify(t('Not-Aus: Virtueller Controller gestoppt. Originaleingabe ist wieder direkt aktiv.', 'Emergency stop: virtual controller stopped. Original input is active again.'), 'warn');
      } else if (res.wasActive) {
        notify(t('Virtueller Controller deaktiviert – Originaleingabe ist wieder direkt aktiv.', 'Virtual controller disabled – original input is active again.'), 'ok');
      }
    } catch (e) {
      notify(String((e as Error)?.message || e), 'err');
    }
  };

  const openExternal = (url: string) => {
    try {
      void gamingInvoke('nero:open-external', { url }).catch(() => undefined);
    } catch {
      /* ignore */
    }
  };

  const uninstallDriver = async () => {
    if (!driverInfo?.vigem.uninstallGuid) {
      notify(t('Kein Deinstallationseintrag für ViGEmBus gefunden.', 'No ViGEmBus uninstall entry found.'), 'warn');
      return;
    }
    try {
      const res = await gamingInvoke<{ ok: boolean; error?: string }>('nero:control:driver-uninstall', { confirm: true });
      if (res.ok) notify(t('Windows-Deinstallation von ViGEmBus gestartet. Bestätige die Abfrage von Windows.', 'Windows uninstall of ViGEmBus started. Confirm the Windows prompt.'), 'ok');
      else notify(res.error || t('Deinstallation konnte nicht gestartet werden.', 'Uninstall could not be started.'), 'err');
    } catch (e) {
      notify(String((e as Error)?.message || e), 'err');
    }
  };

  /* ------------------------- Automatische Ruhe-Kalibrierung ------------------------- */

  const REST_PERIOD_MS = 2000;
  const [restPeriods, setRestPeriods] = useState(3);
  const [restSession, setRestSession] = useState<{ active: boolean; startedAt: number; targetMs: number; model: string; simulated: boolean } | null>(null);
  const restLeftRef = useRef<StickSample[]>([]);
  const restRightRef = useRef<StickSample[]>([]);
  const restStartRef = useRef(0);
  const restDurationRef = useRef(0);
  const restDoneRef = useRef(false);
  const [restElapsed, setRestElapsed] = useState(0);
  const [restResult, setRestResult] = useState<{
    left: CalibrationAnalysis;
    right: CalibrationAnalysis;
    model: string;
    simulated: boolean;
    at: number;
    samplesLeft: StickSample[];
    samplesRight: StickSample[];
  } | null>(null);

  const finalizeRest = useCallback(
    (model: string, simulated: boolean) => {
      if (restDoneRef.current) return;
      restDoneRef.current = true;
      setRestSession(null);
      const leftSamples = restLeftRef.current;
      const rightSamples = restRightRef.current;
      if (leftSamples.length < 10 && rightSamples.length < 10) {
        notify(t('Keine Messwerte aufgezeichnet.', 'No measurements recorded.'), 'warn');
        return;
      }
      const left = analyzeRestCalibration(leftSamples, { side: 'left', periodMs: REST_PERIOD_MS });
      const right = analyzeRestCalibration(rightSamples, { side: 'right', periodMs: REST_PERIOD_MS });
      setRestResult({ left, right, model, simulated, at: Date.now(), samplesLeft: leftSamples.slice(), samplesRight: rightSamples.slice() });
      pushHistory({
        kind: 'calibration',
        model,
        simulated,
        summaryDe: `Ruhe-Kalibrierung: links ${left.labelDe} (Offset ${left.offset.toFixed(3)}, RMS ${left.noiseRms.toFixed(3)}), rechts ${right.labelDe} (Offset ${right.offset.toFixed(3)}, RMS ${right.noiseRms.toFixed(3)}).`,
        summaryEn: `Rest calibration: left ${left.labelEn} (offset ${left.offset.toFixed(3)}, RMS ${left.noiseRms.toFixed(3)}), right ${right.labelEn} (offset ${right.offset.toFixed(3)}, RMS ${right.noiseRms.toFixed(3)}).`,
        data: { left, right },
      });
      notify(t('Automatische Ruhe-Kalibrierung abgeschlossen.', 'Automatic rest calibration complete.'), 'ok');
    },
    [notify, pushHistory, t],
  );

  const startRestTest = () => {
    const pad = activePadRef.current;
    if (!pad) {
      notify(t('Kein Controller verbunden.', 'No controller connected.'), 'warn');
      return;
    }
    const periods = clamp(Math.round(restPeriods), 2, 6);
    restLeftRef.current = [];
    restRightRef.current = [];
    restStartRef.current = performance.now();
    restDurationRef.current = periods * REST_PERIOD_MS;
    restDoneRef.current = false;
    setRestElapsed(0);
    setRestResult(null);
    setRestSession({ active: true, startedAt: Date.now(), targetMs: periods * REST_PERIOD_MS, model: pad.name, simulated: pad.simulated });
  };

  const stopRestTest = () => {
    if (!restSession) return;
    const pad = activePadRef.current;
    finalizeRest(restSession.model || pad?.name || '—', restSession.simulated);
  };

  useEffect(() => {
    if (!restSession?.active) return;
    let cancelled = false;
    const timer = setInterval(() => {
      if (cancelled || restDoneRef.current) return;
      const pad = activePadRef.current;
      if (!pad) return;
      const elapsed = performance.now() - restStartRef.current;
      restLeftRef.current.push({ t: elapsed, x: pad.axes[0] ?? 0, y: pad.axes[1] ?? 0 });
      restRightRef.current.push({ t: elapsed, x: pad.axes[2] ?? 0, y: pad.axes[3] ?? 0 });
      setRestElapsed(elapsed);
      if (elapsed >= restDurationRef.current) finalizeRest(restSession.model, restSession.simulated);
    }, 50);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [restSession, finalizeRest]);

  const applyRestResult = (side: 'left' | 'right' | 'both') => {
    if (!restResult) return;
    updateCalibration((cal) => ({
      ...cal,
      ...(side === 'left' || side === 'both' ? { left: calibrationFromAnalysis(cal.left, restResult.left) } : {}),
      ...(side === 'right' || side === 'both' ? { right: calibrationFromAnalysis(cal.right, restResult.right) } : {}),
    }));
    notify(
      t(
        'Kalibrierung ins aktive Profil übernommen (Mittelpunkt, Deadzone X/Y, dynamische Deadzone).',
        'Calibration applied to the active profile (center, X/Y deadzone, dynamic deadzone).',
      ),
      'ok',
    );
  };

  const saveCalibrationAsProfile = () => {
    if (!restResult || !activeProfile) {
      notify(t('Zuerst eine Ruhe-Kalibrierung durchführen.', 'Run a rest calibration first.'), 'warn');
      return;
    }
    const copy = cloneProfile(activeProfile);
    copy.id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const stamp = new Date(restResult.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    copy.name = `${t('Kalibriert', 'Calibrated')} ${stamp}`;
    copy.builtin = false;
    copy.gameProcesses = [];
    copy.calibration = {
      ...copy.calibration,
      left: calibrationFromAnalysis(copy.calibration.left, restResult.left),
      right: calibrationFromAnalysis(copy.calibration.right, restResult.right),
    };
    persistProfiles([...profiles, copy]);
    applyActiveProfile(copy.id);
    notify(t(`Kalibrierungsprofil „${copy.name}“ gespeichert und aktiviert.`, `Calibration profile “${copy.name}” saved and activated.`), 'ok');
  };

  /* ------------------------- Bewegungsbereich-Test ------------------------- */

  const [rangeSide, setRangeSide] = useState<'left' | 'right'>('left');
  const [rangeSession, setRangeSession] = useState<{ active: boolean; startedAt: number; targetMs: number; model: string; simulated: boolean; side: 'left' | 'right' } | null>(null);
  const rangeSamplesRef = useRef<StickSample[]>([]);
  const rangeStartRef = useRef(0);
  const rangeDoneRef = useRef(false);
  const [rangeElapsed, setRangeElapsed] = useState(0);
  const [rangeResult, setRangeResult] = useState<{ side: 'left' | 'right'; analysis: RangeAnalysis; model: string; simulated: boolean; at: number } | null>(null);

  const startRangeTest = () => {
    const pad = activePadRef.current;
    if (!pad) {
      notify(t('Kein Controller verbunden.', 'No controller connected.'), 'warn');
      return;
    }
    rangeSamplesRef.current = [];
    rangeStartRef.current = performance.now();
    rangeDoneRef.current = false;
    setRangeElapsed(0);
    setRangeResult(null);
    setRangeSession({ active: true, startedAt: Date.now(), targetMs: 5000, model: pad.name, simulated: pad.simulated, side: rangeSide });
  };

  useEffect(() => {
    if (!rangeSession) return;
    const timer = setInterval(() => {
      if (rangeDoneRef.current) return;
      const pad = activePadRef.current;
      if (!pad) return;
      const elapsed = performance.now() - rangeStartRef.current;
      const side = rangeSession.side;
      rangeSamplesRef.current.push({ t: elapsed, x: side === 'left' ? pad.axes[0] ?? 0 : pad.axes[2] ?? 0, y: side === 'left' ? pad.axes[1] ?? 0 : pad.axes[3] ?? 0 });
      setRangeElapsed(elapsed);
      if (elapsed >= rangeSession.targetMs) {
        rangeDoneRef.current = true;
        const analysis = analyzeMovementRange(rangeSamplesRef.current);
        setRangeResult({ side, analysis, model: rangeSession.model, simulated: rangeSession.simulated, at: Date.now() });
        setRangeSession(null);
        pushHistory({
          kind: 'range',
          model: rangeSession.model,
          simulated: rangeSession.simulated,
          summaryDe: `Bewegungsbereich ${side === 'left' ? 'links' : 'rechts'}: ${analysis.labelDe} (X ${analysis.rangeX.toFixed(2)}, Y ${analysis.rangeY.toFixed(2)}, Balance ${analysis.balance.toFixed(2)}).`,
          summaryEn: `Movement range ${side}: ${analysis.labelEn} (X ${analysis.rangeX.toFixed(2)}, Y ${analysis.rangeY.toFixed(2)}, balance ${analysis.balance.toFixed(2)}).`,
          data: analysis,
        });
        notify(t('Bewegungsbereich-Test abgeschlossen.', 'Movement range test complete.'), 'ok');
      }
    }, 50);
    return () => clearInterval(timer);
  }, [rangeSession, pushHistory, t, notify]);

  const applyRangeCenter = () => {
    if (!rangeResult || !rangeResult.analysis.rangeOk) {
      notify(t('Zuerst einen vollständigen Bewegungsbereich messen.', 'Measure a complete movement range first.'), 'warn');
      return;
    }
    const a = rangeResult.analysis;
    updateStick(rangeResult.side, { centerOffsetX: clamp(a.spanCenterX, -0.4, 0.4), centerOffsetY: clamp(a.spanCenterY, -0.4, 0.4) });
    notify(t('Mittelpunkt aus dem Bewegungsbereich ins Profil übernommen.', 'Center from the movement range applied to the profile.'), 'ok');
  };

  /* ------------------------- Button-Test ------------------------- */

  const [pressCounts, setPressCounts] = useState<Record<number, number>>({});
  const [buttonAnomalies, setButtonAnomalies] = useState<ButtonAnomaly[]>([]);
  const prevButtonsRef = useRef<{ id: string; pressed: boolean[] }>({ id: '', pressed: [] });
  const heldSinceRef = useRef<Record<number, number>>({});
  const heldReportedRef = useRef<Record<number, boolean>>({});

  useEffect(() => {
    const pad = activePad;
    if (!pad) return;
    const buttons = Array.from({ length: Math.max(17, pad.buttons.length) }, (_, i) => pad.buttons[i] ?? { pressed: false, value: 0 });
    const prev = prevButtonsRef.current;
    if (prev.id !== pad.id) {
      prevButtonsRef.current = { id: pad.id, pressed: buttons.map((b) => b.pressed) };
      heldSinceRef.current = {};
      heldReportedRef.current = {};
      return;
    }
    const newlyPressed: number[] = [];
    const now = performance.now();
    buttons.forEach((b, i) => {
      const was = prev.pressed[i] ?? false;
      if (b.pressed && !was) {
        newlyPressed.push(i);
        heldSinceRef.current[i] = now;
        heldReportedRef.current[i] = false;
      } else if (!b.pressed && was) {
        delete heldSinceRef.current[i];
        heldReportedRef.current[i] = false;
      } else if (b.pressed && heldSinceRef.current[i] && now - heldSinceRef.current[i] > 2500 && !heldReportedRef.current[i]) {
        heldReportedRef.current[i] = true;
        setButtonAnomalies((a) => [{ key: `stuck-${i}-${Date.now()}`, at: Date.now(), kind: 'stuck' as const, buttons: [i] }, ...a].slice(0, 30));
      }
    });
    prev.pressed = buttons.map((b) => b.pressed);
    if (newlyPressed.length) {
      setPressCounts((c) => {
        const next = { ...c };
        for (const i of newlyPressed) next[i] = (next[i] ?? 0) + 1;
        return next;
      });
    }
    if (newlyPressed.length >= 2) {
      setButtonAnomalies((a) => [{ key: `multi-${newlyPressed.join('-')}-${Date.now()}`, at: Date.now(), kind: 'multi' as const, buttons: newlyPressed }, ...a].slice(0, 30));
    }
  }, [activePad]);

  /* ------------------------- Trigger-Test ------------------------- */

  const triggerLeftRef = useRef<{ t: number; v: number }[]>([]);
  const triggerRightRef = useRef<{ t: number; v: number }[]>([]);
  const [triggerStats, setTriggerStats] = useState<{ left: TriggerStats; right: TriggerStats } | null>(null);
  const [triggerTrace, setTriggerTrace] = useState<{ left: number[]; right: number[] }>({ left: [], right: [] });

  useEffect(() => {
    if (!(section === 'devicetest' && deviceTab === 'triggers')) return;
    const timer = setInterval(() => {
      const pad = activePadRef.current;
      if (!pad) return;
      const tms = performance.now();
      const lv = clamp(pad.buttons[6]?.value ?? 0, 0, 1);
      const rv = clamp(pad.buttons[7]?.value ?? 0, 0, 1);
      triggerLeftRef.current.push({ t: tms, v: lv });
      triggerRightRef.current.push({ t: tms, v: rv });
      if (triggerLeftRef.current.length > 1200) triggerLeftRef.current.shift();
      if (triggerRightRef.current.length > 1200) triggerRightRef.current.shift();
      setTriggerStats({
        left: analyzeTriggerSamples(triggerLeftRef.current, activeProfile?.calibration.triggerLeft.deadzone ?? 0.05),
        right: analyzeTriggerSamples(triggerRightRef.current, activeProfile?.calibration.triggerRight.deadzone ?? 0.05),
      });
      setTriggerTrace((prev) => ({ left: [...prev.left.slice(-119), lv], right: [...prev.right.slice(-119), rv] }));
    }, 50);
    return () => clearInterval(timer);
  }, [section, deviceTab, activeProfile?.calibration.triggerLeft.deadzone, activeProfile?.calibration.triggerRight.deadzone]);

  const resetTriggerTest = () => {
    triggerLeftRef.current = [];
    triggerRightRef.current = [];
    setTriggerStats(null);
    setTriggerTrace({ left: [], right: [] });
  };

  /* ------------------------- Vibration ------------------------- */

  const [vibLeft, setVibLeft] = useState(0.65);
  const [vibRight, setVibRight] = useState(0.65);
  const [vibDuration, setVibDuration] = useState(350);
  const [vibBusy, setVibBusy] = useState(false);
  const [vibAvailable, setVibAvailable] = useState<boolean | null>(null);
  const [vibStatus, setVibStatus] = useState('');

  useEffect(() => {
    const pad = activePadRef.current;
    if (!pad || pad.simulated) {
      setVibAvailable(null);
      return;
    }
    try {
      const gp = (navigator.getGamepads?.() ?? []).find((g) => g && g.index === pad.index) as ActiveGamepad | null;
      setVibAvailable(!!(gp?.vibrationActuator && typeof gp.vibrationActuator.playEffect === 'function'));
    } catch {
      setVibAvailable(false);
    }
  }, [activePad?.id, activePad?.index, activePad?.simulated]);

  const findActiveGamepad = (): ActiveGamepad | null => {
    const pad = activePadRef.current;
    if (!pad || pad.simulated) return null;
    try {
      return ((navigator.getGamepads?.() ?? []).find((g) => g && g.index === pad.index) as ActiveGamepad | null) || null;
    } catch {
      return null;
    }
  };

  const vibrate = useCallback(
    async (left: number, right: number, durationMs: number): Promise<boolean> => {
      const gp = findActiveGamepad();
      if (!gp) {
        setVibStatus(t('Simulation aktiv oder kein realer Controller – keine echte Vibration möglich.', 'Simulation active or no real controller – no real vibration possible.'));
        setVibAvailable(false);
        return false;
      }
      const act = gp.vibrationActuator;
      if (!act || typeof act.playEffect !== 'function') {
        setVibAvailable(false);
        setVibStatus(t('Dieser Controller unterstützt keine Vibration über die Gamepad-API.', 'This controller does not expose vibration through the Gamepad API.'));
        return false;
      }
      try {
        const res = await act.playEffect('dual-rumble', {
          startDelay: 0,
          duration: Math.max(50, Math.round(durationMs)),
          strongMagnitude: clamp(left, 0, 1),
          weakMagnitude: clamp(right, 0, 1),
        });
        setVibAvailable(true);
        setVibStatus(
          res === 'complete'
            ? t('Impuls abgeschlossen.', 'Pulse completed.')
            : t(`Impuls gesendet (Status: ${res || 'unbekannt'}).`, `Pulse sent (status: ${res || 'unknown'}).`),
        );
        return true;
      } catch (e) {
        setVibAvailable(false);
        setVibStatus(t(`Vibration fehlgeschlagen: ${(e as Error)?.message || e}`, `Vibration failed: ${(e as Error)?.message || e}`));
        return false;
      }
    },
    [t],
  );

  const runVibrationSequence = async () => {
    if (vibBusy) return;
    setVibBusy(true);
    try {
      const ok = await vibrate(vibLeft, 0, vibDuration);
      if (ok) {
        await sleep(vibDuration + 120);
        await vibrate(0, vibRight, vibDuration);
        await sleep(vibDuration + 120);
        await vibrate(vibLeft, vibRight, Math.max(vibDuration, 500));
      }
    } finally {
      setVibBusy(false);
    }
  };

  const stopVibration = async () => {
    const gp = findActiveGamepad();
    const act = gp?.vibrationActuator;
    if (!act) {
      setVibStatus(t('Kein Vibrationsaktor verfügbar.', 'No vibration actuator available.'));
      return;
    }
    try {
      if (typeof act.reset === 'function') await act.reset();
      else if (typeof act.playEffect === 'function') await act.playEffect('dual-rumble', { startDelay: 0, duration: 0, strongMagnitude: 0, weakMagnitude: 0 });
      setVibStatus(t('Vibration gestoppt.', 'Vibration stopped.'));
    } catch (e) {
      setVibStatus(t(`Stoppen fehlgeschlagen: ${(e as Error)?.message || e}`, `Stop failed: ${(e as Error)?.message || e}`));
    }
  };

  /* ------------------------- Latenz (Software) ------------------------- */

  const [latencyRunning, setLatencyRunning] = useState(false);
  const [latencySummary, setLatencySummary] = useState<LatencySummary | null>(null);
  const [latencyTrace, setLatencyTrace] = useState<number[]>([]);
  const latencyRafRef = useRef<number>(0);

  useEffect(() => () => cancelAnimationFrame(latencyRafRef.current), []);

  const startLatencyTest = () => {
    if (latencyRunning) return;
    setLatencyRunning(true);
    setLatencySummary(null);
    const intervals: number[] = [];
    const start = performance.now();
    let last = start;
    const loop = (ts: number) => {
      const dt = ts - last;
      last = ts;
      if (intervals.length > 0 || dt >= 0) intervals.push(dt);
      if (ts - start >= 5000) {
        const summary = summarizeLatency(intervals.slice(1));
        setLatencySummary(summary);
        setLatencyTrace(intervals.slice(1, 180));
        setLatencyRunning(false);
        const model = activePadRef.current?.name || '—';
        const simulated = !!activePadRef.current?.simulated;
        pushHistory({
          kind: 'latency',
          model,
          simulated,
          summaryDe: `Software-Intervall Ø ${summary.avg.toFixed(2)} ms, max ${summary.max.toFixed(2)} ms, StdAbw ${summary.stdDev.toFixed(2)} ms, ${summary.dropped} Frames > 25 ms (${summary.count} Messwerte).`,
          summaryEn: `Software interval avg ${summary.avg.toFixed(2)} ms, max ${summary.max.toFixed(2)} ms, std dev ${summary.stdDev.toFixed(2)} ms, ${summary.dropped} frames > 25 ms (${summary.count} samples).`,
          data: summary,
        });
        log.info('Software-Intervalltest abgeschlossen', summary);
      } else {
        latencyRafRef.current = requestAnimationFrame(loop);
      }
    };
    latencyRafRef.current = requestAnimationFrame(loop);
  };

  /* ------------------------- Spielintegration ------------------------- */

  const [runningProcesses, setRunningProcesses] = useState<string[]>([]);
  const [integrationLog, setIntegrationLog] = useState<{ at: number; de: string; en: string }[]>([]);
  const [autoGameName, setAutoGameName] = useState<string | null>(null);
  const autoGameRef = useRef<string | null>(null);
  const prevProfileRef = useRef<string | null>(null);

  const addIntegrationLog = useCallback((de: string, en: string) => {
    setIntegrationLog((prev) => [{ at: Date.now(), de, en }, ...prev].slice(0, 40));
  }, []);

  const checkProcesses = useCallback(async () => {
    if (!host.isDesktop || !loaded) return;
    try {
      const procs = await gamingInvoke<{ name: string; pid: number }[]>('nero:gaming:processes');
      const names = Array.from(new Set((procs || []).map((p) => String(p.name || '').toLowerCase().replace(/\.exe$/, '')).filter(Boolean))).sort();
      setRunningProcesses(names);
      if (!autoSwitch) return;
      const match = profiles.find((p) =>
        p.gameProcesses.some((g) => {
          const n = g.trim().toLowerCase().replace(/\.exe$/, '');
          return !!n && names.includes(n);
        }),
      );
      if (match) {
        if (autoGameRef.current !== match.id) {
          if (!autoGameRef.current) prevProfileRef.current = activeProfileId;
          autoGameRef.current = match.id;
          setAutoGameName(match.name);
          if (activeProfileId !== match.id) {
            applyActiveProfile(match.id);
            addIntegrationLog(
              `Spielprozess erkannt – Profil „${match.name}“ automatisch aktiviert.`,
              `Game process detected – profile “${match.name}” activated automatically.`,
            );
          }
        }
      } else if (autoGameRef.current) {
        const restore = prevProfileRef.current && profiles.some((p) => p.id === prevProfileRef.current) ? prevProfileRef.current : null;
        const restoreName = profiles.find((p) => p.id === restore)?.name;
        autoGameRef.current = null;
        setAutoGameName(null);
        prevProfileRef.current = null;
        if (restore && restore !== activeProfileId) {
          applyActiveProfile(restore);
          addIntegrationLog(
            `Spielprozess beendet – vorheriges Profil „${restoreName || restore}“ wiederhergestellt.`,
            `Game process ended – previous profile “${restoreName || restore}” restored.`,
          );
        }
      }
    } catch (e) {
      log.warn('Prozessabfrage fehlgeschlagen', e);
    }
  }, [loaded, autoSwitch, profiles, activeProfileId, applyActiveProfile, addIntegrationLog]);

  useEffect(() => {
    if (!host.isDesktop) return;
    void checkProcesses();
    const timer = setInterval(() => void checkProcesses(), 3000);
    return () => clearInterval(timer);
  }, [checkProcesses]);

  useEffect(() => {
    void saveJsonSetting('nerocontrol:autoswitch', autoSwitch);
  }, [autoSwitch]);

  /* ------------------------- Status für Launcher ------------------------- */

  useEffect(() => {
    void publishGamingState({
      controller: activePad?.name ?? null,
      connected: pads.some((p) => !p.simulated),
      simulated: simulation,
      activeProfile: activeProfile?.name ?? null,
      virtualController: !!vcStatus?.active,
      virtualSlot: vcStatus?.userIndex ?? null,
      lastDiagnosis: driftReport
        ? {
            at: driftReport.createdAt,
            driftLeft: Math.round(driftReport.left.driftStrength * 1000) / 1000,
            driftRight: Math.round(driftReport.right.driftStrength * 1000) / 1000,
            result: driftReport.leftRating.labelDe,
            resultEn: driftReport.leftRating.labelEn,
          }
        : null,
    });
  }, [activePad?.id, activePad?.name, simulation, driftReport, activeProfile?.name, vcStatus?.active, vcStatus?.userIndex]);

  /* ------------------------- Export / Import ------------------------- */

  const [busy, setBusy] = useState<string | null>(null);

  const exportDiagnostics = async () => {
    if (busy) return;
    setBusy('diag');
    try {
      const diag = await collectGamingDiagnostics('nerocontrol', 'NeroControl', APP_VERSION, lang, {
        simulation,
        activePad: activePad
          ? {
              name: activePad.name,
              id: activePad.id,
              mapping: activePad.mapping,
              connection: activePad.connection,
              axes: activePad.axes,
              buttonCount: activePad.buttons.length,
              triggerLeft: activePad.buttons[6]?.value ?? null,
              triggerRight: activePad.buttons[7]?.value ?? null,
            }
          : null,
        activeProfile: activeProfile ? cloneProfile(activeProfile) : null,
        lastDriftReport: driftReport,
        returnResult,
        latency: latencySummary,
        restCalibration: restResult ? { left: restResult.left, right: restResult.right, model: restResult.model, simulated: restResult.simulated, at: restResult.at } : null,
        rangeAnalysis: rangeResult,
        virtualController: { status: vcStatus, driver: driverInfo },
      });
      const res = await exportGamingJson(`NeroControl-Diagnose-${nowStamp()}.json`, diag);
      if (!res.cancelled) notify(t('Diagnosebericht exportiert.', 'Diagnostics report exported.'), 'ok');
    } catch (e) {
      log.error('Diagnoseexport fehlgeschlagen', e);
      notify(t('Diagnoseexport fehlgeschlagen.', 'Diagnostics export failed.'), 'err');
    } finally {
      setBusy(null);
    }
  };

  const exportActiveProfile = async () => {
    if (!activeProfile) return;
    try {
      const res = await exportGamingJson(`NeroControl-Profil-${activeProfile.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.json`, activeProfile);
      if (!res.cancelled) notify(t('Profil exportiert.', 'Profile exported.'), 'ok');
    } catch (e) {
      log.error('Profilsexport fehlgeschlagen', e);
      notify(t('Export fehlgeschlagen.', 'Export failed.'), 'err');
    }
  };

  const exportAllProfiles = async () => {
    try {
      const res = await exportGamingJson(`NeroControl-Profile-${nowStamp()}.json`, {
        schema: 'nerocontrol-profiles-1',
        exportedAt: new Date().toISOString(),
        profiles,
      });
      if (!res.cancelled) notify(t('Alle Profile exportiert.', 'All profiles exported.'), 'ok');
    } catch (e) {
      log.error('Profilsexport fehlgeschlagen', e);
      notify(t('Export fehlgeschlagen.', 'Export failed.'), 'err');
    }
  };

  const importProfiles = async () => {
    try {
      const file = await importGamingJson<unknown>(['json']);
      if (!file) return;
      const parsed = importProfilesData(file.data);
      if (!parsed.profiles.length) {
        notify(t(`Import fehlgeschlagen: ${parsed.errors.join('; ') || 'keine gültigen Profile'}`, `Import failed: ${parsed.errors.join('; ') || 'no valid profiles'}`), 'err');
        return;
      }
      const stamp = Date.now().toString(36);
      const imported = parsed.profiles.map((p, i) => ({
        ...cloneProfile(p),
        builtin: false,
        id: profiles.some((x) => x.id === p.id) ? `custom-${stamp}-${i}` : p.id,
      }));
      const next = [...profiles, ...imported];
      persistProfiles(next);
      applyActiveProfile(imported[0].id);
      notify(
        parsed.errors.length
          ? t(`${imported.length} Profil(e) importiert; ${parsed.errors.length} übersprungen.`, `${imported.length} profile(s) imported; ${parsed.errors.length} skipped.`)
          : t(`${imported.length} Profil(e) importiert.`, `${imported.length} profile(s) imported.`),
        parsed.errors.length ? 'warn' : 'ok',
      );
    } catch (e) {
      log.error('Profilimport fehlgeschlagen', e);
      notify(t('Profilimport fehlgeschlagen: ungültige Datei.', 'Profile import failed: invalid file.'), 'err');
    }
  };

  const exportDriftReport = async () => {
    if (!driftReport) return;
    try {
      const res = await exportGamingJson(`NeroControl-Driftbericht-${nowStamp()}.json`, driftReport);
      if (!res.cancelled) notify(t('Driftbericht exportiert.', 'Drift report exported.'), 'ok');
    } catch (e) {
      log.error('Berichtsexport fehlgeschlagen', e);
      notify(t('Export fehlgeschlagen.', 'Export failed.'), 'err');
    }
  };

  const applyRecommendation = (side: 'left' | 'right' | 'both') => {
    if (!driftReport || !activeProfile) {
      notify(t('Zuerst eine Drift-Diagnose durchführen.', 'Run a drift diagnosis first.'), 'warn');
      return;
    }
    updateCalibration((cal) => ({
      ...cal,
      ...(side === 'left' || side === 'both' ? { left: { ...cal.left, innerDeadzoneX: driftReport.recommendation.left, innerDeadzoneY: driftReport.recommendation.left } } : {}),
      ...(side === 'right' || side === 'both' ? { right: { ...cal.right, innerDeadzoneX: driftReport.recommendation.right, innerDeadzoneY: driftReport.recommendation.right } } : {}),
    }));
    notify(t('Empfohlene Deadzone ins Profil übernommen (Softwarekorrektur).', 'Recommended deadzone applied to profile (software correction).'), 'ok');
  };

  /* ------------------------- Profilaktionen ------------------------- */

  const duplicateProfile = (p: ControlProfile) => {
    const copy = cloneProfile(p);
    copy.id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    copy.name = `${p.name} (${t('Kopie', 'Copy')})`;
    copy.builtin = false;
    copy.gameProcesses = [];
    persistProfiles([...profiles, copy]);
    applyActiveProfile(copy.id);
    notify(t(`Profil „${copy.name}“ erstellt.`, `Profile “${copy.name}” created.`), 'ok');
  };

  const createProfile = () => {
    const base = activeProfile ? cloneProfile(activeProfile) : { id: '', name: '', builtin: false, gameProcesses: [], calibration: defaultCalibration(), vibration: { left: 0.65, right: 0.65, durationMs: 350 }, buttonMap: {} };
    base.id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    base.name = `${t('Eigenes Profil', 'Custom profile')} ${profiles.filter((p) => !p.builtin).length + 1}`;
    base.builtin = false;
    base.gameProcesses = [];
    persistProfiles([...profiles, base]);
    applyActiveProfile(base.id);
  };

  const deleteProfile = (id: string) => {
    const p = profiles.find((x) => x.id === id);
    if (!p) return;
    if (p.builtin) {
      notify(t('Standardprofile können nicht gelöscht werden.', 'Built-in profiles cannot be deleted.'), 'warn');
      return;
    }
    const next = profiles.filter((x) => x.id !== id);
    persistProfiles(next);
    if (activeProfileId === id) applyActiveProfile(next[0]?.id || 'builtin-general');
    notify(t(`Profil „${p.name}“ gelöscht.`, `Profile “${p.name}” deleted.`), 'ok');
  };

  const patchActiveProfile = (patch: Partial<ControlProfile>) => {
    if (!activeProfile) return;
    persistProfiles(profiles.map((p) => (p.id === activeProfile.id ? { ...cloneProfile(p), ...patch } : p)));
  };

  const resetActiveProfileCalibration = () => {
    if (!activeProfile) return;
    const original = builtinProfiles().find((p) => p.id === activeProfile.id);
    updateCalibration(() => (original ? cloneProfile(original).calibration : defaultCalibration()));
    notify(t('Kalibrierung auf Standard zurückgesetzt.', 'Calibration reset to defaults.'), 'ok');
  };

  /* ------------------------- Navigation ------------------------- */

  const sections = [
    { id: 'overview', label: t('Übersicht', 'Overview'), icon: <Gauge size={15} /> },
    { id: 'drift', label: t('Drift-Diagnose', 'Drift diagnosis'), icon: <Crosshair size={15} /> },
    { id: 'calibration', label: t('Kalibrierung', 'Calibration'), icon: <SlidersHorizontal size={15} /> },
    { id: 'virtual', label: t('Virtueller Controller', 'Virtual controller'), icon: <Cpu size={15} />, badge: vcStatus?.active ? t('AN', 'ON') : undefined },
    { id: 'profiles', label: t('Profile', 'Profiles'), icon: <Save size={15} /> },
    { id: 'devicetest', label: t('Gerätetest', 'Device test'), icon: <Gamepad2 size={15} /> },
    { id: 'settings', label: t('Einstellungen', 'Settings'), icon: <Settings size={15} /> },
  ];
  const sectionIcons: Record<string, React.ReactNode> = Object.fromEntries(sections.map((s) => [s.id, s.icon]));

  const [calSide, setCalSide] = useState<'left' | 'right'>('left');
  const calStick = activeProfile ? activeProfile.calibration[calSide] : defaultStickCalibration();
  const [profileJsonOpen, setProfileJsonOpen] = useState(false);

  /* ------------------------- Darstellung ------------------------- */

  const renderOverview = () => (
    <>
      {simulation && (
        <SimBanner
          text={t(
            'Simulationsmodus aktiv: Alle Stick-, Button- und Triggerwerte sind synthetische, reproduzierbare Testdaten – kein angeschlossenes Gerät.',
            'Simulation mode active: all stick, button and trigger values are synthetic, reproducible test data – no connected device.',
          )}
        />
      )}
      <PageHead
        kicker="NERO GAMING"
        title="NeroControl"
        description={t(
          'Controller-Kalibrierung und systemweite Stick-Drift-Korrektur: Live-Diagnose, automatische Ruhe-Kalibrierung, dynamische Deadzone, virtueller Xbox-360-Controller, Spielprofile und Gerätetests.',
          'Controller calibration and system-wide stick drift correction: live diagnosis, automatic rest calibration, dynamic deadzone, virtual Xbox 360 controller, game profiles and device tests.',
        )}
        actions={
          <>
            <button type="button" className={`g-btn ${simulation ? 'active' : ''}`} onClick={toggleSimulation}>
              <Gamepad2 size={14} /> {simulation ? t('Simulation beenden', 'Stop simulation') : t('Simulationsmodus', 'Simulation mode')}
            </button>
            <button type="button" className="g-btn" onClick={() => void loadPnp()} disabled={pnpLoading}>
              <RefreshCw size={14} className={pnpLoading ? 'n-spin' : ''} /> {t('PnP-Geräte neu laden', 'Reload PnP devices')}
            </button>
          </>
        }
      />

      {!activePad && (
        <Notice tone="warn">
          {t(
            'Kein Controller über die Gamepad-API erkannt. Verbinde einen kompatiblen Controller per USB oder Bluetooth und drücke eine Taste. Alternativ kannst du den klar gekennzeichneten Simulationsmodus starten.',
            'No controller detected through the Gamepad API. Connect a compatible controller via USB or Bluetooth and press a button. Alternatively start the clearly labelled simulation mode.',
          )}
        </Notice>
      )}
      {vcStatus?.active ? (
        <Notice tone="ok">
          <span>
            {t(
              `Virtueller Controller aktiv (XInput-Slot ${vcStatus.userIndex ?? '—'}), Quelle: ${activePad?.name || '—'}, Profil: ${activeProfile?.name || '—'}. Korrekturen wirken systemweit auf die Ausgabe.`,
              `Virtual controller active (XInput slot ${vcStatus.userIndex ?? '—'}), source: ${activePad?.name || '—'}, profile: ${activeProfile?.name || '—'}. Corrections apply system-wide to the output.`,
            )}
          </span>
          <button type="button" className="g-btn sm" onClick={() => setSection('virtual')}>{t('Öffnen', 'Open')}</button>
        </Notice>
      ) : null}

      <div className="g-grid g-grid-4">
        <MetricCard label={t('Verbundene Controller', 'Connected controllers')} value={pads.filter((p) => !p.simulated).length} tone={pads.some((p) => !p.simulated) ? 'ok' : 'default'} sub={simulation ? t('Simulation zusätzlich aktiv', 'Simulation also active') : t('Gamepad-API', 'Gamepad API')} />
        <MetricCard label={t('Aktives Profil', 'Active profile')} value={<span style={{ fontSize: 19 }}>{activeProfile?.name || '—'}</span>} tone="accent" sub={activeProfile?.builtin ? t('Standardprofil', 'Built-in profile') : t('Eigenes Profil', 'Custom profile')} />
        <MetricCard label={t('Aktiver Controller', 'Active controller')} value={<span style={{ fontSize: 17 }}>{activePad ? activePad.name : '—'}</span>} sub={activePad ? `${activeConnectionLabel(activePad)} · Mapping: ${activePad.mapping}` : t('nicht verbunden', 'not connected')} />
        <MetricCard label={t('Karten / Achsen', 'Buttons / axes')} value={activePad ? `${activePad.buttons.length} / ${activePad.axes.length}` : '—'} sub={activePad ? `${t('Trigger', 'Triggers')} LT ${Math.round((activePad.buttons[6]?.value ?? 0) * 100)} % · RT ${Math.round((activePad.buttons[7]?.value ?? 0) * 100)} %` : undefined} />
      </div>

      {pads.length > 0 && (
        <Panel title={t('Erkannte Gamepads', 'Detected gamepads')} hint={t('Wähle das Gerät für Diagnose und Tests.', 'Choose the device for diagnosis and tests.')}>
          <div className="g-grid g-grid-2">
            {pads.map((p) => (
              <button key={p.id} type="button" className={`nc-pad-card ${activePad?.id === p.id ? 'selected' : ''}`} onClick={() => setActivePadId(p.id)}>
                <div className="g-row g-between">
                  <strong>{p.name}</strong>
                  <span className="g-row" style={{ gap: 5 }}>
                    {p.simulated && <Pill tone="warn">{t('Simulation', 'Simulation')}</Pill>}
                    {activePad?.id === p.id && <Pill tone="accent">{t('Ausgewählt', 'Selected')}</Pill>}
                  </span>
                </div>
                <div className="g-kv g-small">
                  <dt>{t('Verbindung', 'Connection')}</dt>
                  <dd>{activeConnectionLabel(p)}</dd>
                  <dt>Mapping</dt>
                  <dd>{p.mapping}</dd>
                  <dt>{t('Achsen / Buttons', 'Axes / buttons')}</dt>
                  <dd>{p.axes.length} / {p.buttons.length}</dd>
                  <dt>{t('Geräte-ID', 'Device ID')}</dt>
                  <dd className="g-mono" style={{ fontSize: 10.5 }}>{p.id}</dd>
                </div>
              </button>
            ))}
          </div>
        </Panel>
      )}

      <div className="g-grid g-grid-2">
        <Panel
          title={t('Live-Sticks (Rohdaten)', 'Live sticks (raw data)')}
          hint={activePad ? `${t('Deadzone aus Profil', 'Deadzone from profile')}: ${Math.round((activeProfile?.calibration.left.innerDeadzoneX ?? 0) * 100)} %` : undefined}
          actions={<button type="button" className="g-btn sm ghost" onClick={() => setSection('drift')}><Crosshair size={12} /> {t('Große Live-Ansicht', 'Large live view')}</button>}
        >
          {activePad ? (
            <div className="nc-stick-pair">
              <StickPad label={t('Linker Stick', 'Left stick')} x={leftRaw.x} y={leftRaw.y} deadzone={effectiveDeadzone(activeProfile?.calibration.left ?? defaultStickCalibration(), 'x')} outerDeadzone={(activeProfile?.calibration.left.outerDeadzone ?? 1) * 100} trail={liveTrail.left} size={225} simulated={activePad.simulated} />
              <StickPad label={t('Rechter Stick', 'Right stick')} x={rightRaw.x} y={rightRaw.y} deadzone={effectiveDeadzone(activeProfile?.calibration.right ?? defaultStickCalibration(), 'x')} outerDeadzone={(activeProfile?.calibration.right.outerDeadzone ?? 1) * 100} trail={liveTrail.right} size={225} simulated={activePad.simulated} />
            </div>
          ) : (
            <EmptyState title={t('Keine Stickdaten', 'No stick data')} text={t('Controller verbinden oder Simulation starten.', 'Connect a controller or start the simulation.')} />
          )}
        </Panel>

        <Panel title={t('PnP-Geräte (Windows)', 'PnP devices (Windows)')} hint={pnp?.scannedAt ? `${t('Gescanned', 'Scanned')}: ${formatLocalTime(pnp.scannedAt)}` : pnp?.source} actions={<button type="button" className="g-btn sm ghost" onClick={() => void loadPnp()} disabled={pnpLoading}><RefreshCw size={12} /> {t('Aktualisieren', 'Refresh')}</button>}>
          {pnpLoading ? (
            <EmptyState title={t('PnP-Geräte werden gelesen …', 'Reading PnP devices …')} />
          ) : pnp && !pnp.ok ? (
            <Notice tone="warn">{pnp.error || t('PnP-Abfrage nicht verfügbar.', 'PnP query unavailable.')}</Notice>
          ) : pnp && pnp.devices.length === 0 ? (
            <EmptyState title={t('Keine Controller in den PnP-Klassen gefunden', 'No controllers found in PnP classes')} text={t('Die PnP-Abfrage prüft HID-, USB-, Bluetooth- und Xbox-Klassen nach Controller-Namen. Ein Gamepad kann trotzdem über die Gamepad-API verfügbar sein.', 'The PnP query checks HID, USB, Bluetooth and Xbox classes for controller names. A gamepad may still be available through the Gamepad API.')} />
          ) : (
            <div className="g-table-wrap g-scroll">
              <table className="g-table">
                <thead><tr><th>{t('Name', 'Name')}</th><th>{t('Hersteller', 'Manufacturer')}</th><th>{t('Klasse', 'Class')}</th><th>{t('Status', 'Status')}</th></tr></thead>
                <tbody>
                  {(pnp?.devices || []).map((d, i) => (
                    <tr key={`${d.instanceId || d.name}-${i}`}><td>{d.name}</td><td>{d.manufacturer || '—'}</td><td>{d.pnpClass || '—'}</td><td>{d.status || '—'}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pnp?.note && <div className="g-small g-muted" style={{ marginTop: 8 }}>{pnp.note}</div>}
        </Panel>
      </div>

      <div className="g-grid g-grid-2">
        <Panel title={t('Verbindungsmonitor', 'Connection monitor')}>
          {connectionHistory.length === 0 ? (
            <EmptyState title={t('Noch keine Verbindungsereignisse', 'No connection events yet')} text={t('Verbinde oder trenne einen Controller, um Ereignisse zu protokollieren.', 'Connect or disconnect a controller to log events.')} />
          ) : (
            <div className="g-list g-scroll">
              {connectionHistory.map((ev, i) => (
                <div key={`${ev.at}-${i}`} className="g-list-row">
                  <Pill tone={ev.type === 'connected' ? 'ok' : 'warn'}>{ev.type === 'connected' ? t('Verbunden', 'Connected') : t('Getrennt', 'Disconnected')}</Pill>
                  <span style={{ flex: 1, minWidth: 0 }}>{ev.name}</span>
                  <span className="g-small g-muted">{formatLocalTime(ev.at)}</span>
                </div>
              ))}
            </div>
          )}
        </Panel>
        <Panel title={t('Aktiver Controller im Detail', 'Active controller details')}>
          {activePad ? (
            <dl className="g-kv">
              <dt>{t('Name', 'Name')}</dt><dd>{activePad.name}</dd>
              <dt>Mapping</dt><dd>{activePad.mapping}{activePad.mapping !== 'standard' && <span className="g-muted"> – {t('Buttons werden ggf. abweichend zugeordnet', 'buttons may be mapped differently')}</span>}</dd>
              <dt>{t('Verbindung', 'Connection')}</dt><dd>{activeConnectionLabel(activePad)}</dd>
              <dt>{t('Achsen', 'Axes')}</dt><dd className="g-mono">{activePad.axes.map((a) => a.toFixed(3)).join(' · ') || '—'}</dd>
              <dt>{t('Trigger', 'Triggers')}</dt><dd>LT {Math.round((activePad.buttons[6]?.value ?? 0) * 100)} % · RT {Math.round((activePad.buttons[7]?.value ?? 0) * 100)} %</dd>
              <dt>{t('Rohdaten', 'Raw data')}</dt><dd>{t('Gamepad-API liefert Rohwerte. Die Kalibrierung wirkt in der Vorschau und – bei aktivem virtuellem Controller – auf die Ausgabe an Spiele. Der Treiber des Originalcontrollers wird nicht verändert.', 'Gamepad API provides raw values. Calibration applies to the preview and – with the virtual controller active – to the output sent to games. The original controller driver is not modified.')}</dd>
            </dl>
          ) : (
            <EmptyState title={t('Kein Controller ausgewählt', 'No controller selected')} />
          )}
        </Panel>
      </div>
    </>
  );

  const renderDrift = () => {
    const liveLeft = liveDrift?.left;
    const liveRight = liveDrift?.right;
    const liveSide = vizSide === 'left' ? liveLeft : liveRight;
    const driftVector = liveSide
      ? { x: liveSide.meanX, y: liveSide.meanY }
      : vizSide === 'left'
        ? driftReport
          ? { x: driftReport.left.meanX, y: driftReport.left.meanY }
          : restResult
            ? { x: restResult.left.meanX, y: restResult.left.meanY }
            : null
        : driftReport
          ? { x: driftReport.right.meanX, y: driftReport.right.meanY }
          : restResult
            ? { x: restResult.right.meanX, y: restResult.right.meanY }
            : null;
    const driftVectorMag = driftVector ? Math.hypot(driftVector.x, driftVector.y) : 0;
    const driftVectorLabel = driftVector && driftVectorMag > 0.002 ? driftDirectionLabel((Math.atan2(driftVector.y, driftVector.x) * 180) / Math.PI, lang) : undefined;
    const durationButtons = [
      { s: 10, l: '10 s' },
      { s: 30, l: '30 s' },
      { s: 60, l: '1 min' },
      { s: 300, l: '5 min' },
    ];
    const stickRow = (name: 'left' | 'right', live: typeof liveLeft, result: DriftReport | null) => {
      const st = live;
      const rating = result ? (name === 'left' ? result.leftRating : result.rightRating) : st ? assessDrift(st) : null;
      return (
        <div className="nc-drift-col">
          <div className="g-row g-between">
            <strong>{name === 'left' ? t('Linker Stick', 'Left stick') : t('Rechter Stick', 'Right stick')}</strong>
            {rating && <Pill tone={rating.level === 'ok' ? 'ok' : rating.level === 'warn' ? 'warn' : 'err'}>{lang === 'de' ? rating.labelDe : rating.labelEn}</Pill>}
          </div>
          {st ? (
            <div className="g-grid g-grid-2">
              <MetricCard label={t('Mittelpunkt-Offset', 'Center offset')} value={st.offset.toFixed(3)} tone={st.offset > 0.15 ? 'err' : st.offset > 0.08 ? 'warn' : 'ok'} sub={`x̄ ${st.meanX.toFixed(3)} · ȳ ${st.meanY.toFixed(3)}`} />
              <MetricCard label="RMS" value={st.rms.toFixed(3)} tone={st.rms > 0.05 ? 'err' : st.rms > 0.02 ? 'warn' : 'ok'} sub={t('Ruhe-Schwankung um Mittelwert', 'Rest fluctuation around mean')} />
              <MetricCard label={t('Driftstärke', 'Drift strength')} value={st.driftStrength.toFixed(3)} tone="accent" sub="Offset + RMS" />
              <MetricCard label={t('Richtung', 'Direction')} value={st.count ? driftDirectionLabel(st.directionDeg, lang) : '—'} sub={st.count ? `${st.directionDeg.toFixed(0)}° · atan2(ȳ, x̄)` : undefined} />
              <MetricCard label={t('Stabilität', 'Stability')} value={st.stability.toFixed(3)} sub="1 / (1 + 20 × RMS)" />
              <MetricCard label={t('Sprünge / Aussetzer', 'Jumps / gaps')} value={`${st.jumps} / ${st.dropouts}`} tone={st.jumps > 2 || st.dropouts > 0 ? 'warn' : 'default'} sub={`${st.count} ${t('Messwerte', 'samples')} · ${st.samplesPerSecond.toFixed(1)} Hz`} />
            </div>
          ) : (
            <EmptyState title={t('Noch keine Messung', 'No measurement yet')} text={t('Starte eine Drift-Diagnose.', 'Start a drift diagnosis.')} />
          )}
        </div>
      );
    };
    return (
      <>
        {simulation && (
          <SimBanner text={t('Simulationsmodus: Die Driftwerte stammen aus deterministischen synthetischen Stickdaten, nicht von Hardware.', 'Simulation mode: drift values come from deterministic synthetic stick data, not from hardware.')} />
        )}
        <PageHead
          kicker="NERO CONTROL"
          title={t('Stick-Drift-Diagnose', 'Stick drift diagnosis')}
          description={t(
            'Misst die tatsächliche Ruheposition beider Analogsticks über die Gamepad-API und vergleicht Originalcontroller mit der korrigierten Ausgabe. Der Originalcontroller wird dabei nicht verändert.',
            'Measures the actual rest position of both analog sticks through the Gamepad API and compares the original controller with the corrected output. The original controller is not modified.',
          )}
        />
        <Notice tone="info">
          {t(
            'Testbedingung: Controller flach halten und beide Sticks während der Messung nicht berühren. Gemessen wird die Software-Sicht der Gamepad-API (~20 Hz); mechanischer Verschleiß wird dadurch nicht repariert.',
            'Test condition: keep the controller flat and do not touch either stick during measurement. This measures the software view of the Gamepad API (~20 Hz); mechanical wear is not repaired.',
          )}
        </Notice>
        <Panel title={t('Messung', 'Measurement')} actions={
          driftSession ? (
            <button type="button" className="g-btn danger" onClick={stopDriftTest}><Square size={13} /> {t('Stoppen', 'Stop')}</button>
          ) : (
            <button type="button" className="g-btn primary" onClick={() => startDriftTest(driftDurationSec)} disabled={!activePad}><Crosshair size={14} /> {t('Diagnose starten', 'Start diagnosis')}</button>
          )
        }>
          <div className="g-row">
            {durationButtons.map((d) => (
              <button key={d.s} type="button" className={`g-btn sm ${driftDurationSec === d.s ? 'active' : ''}`} disabled={!!driftSession} onClick={() => setDriftDurationSec(d.s)}>{d.l}</button>
            ))}
            <label className="g-row g-small" style={{ gap: 6 }}>
              {t('Eigene Dauer (s)', 'Custom duration (s)')}
              <input type="number" className="g-input" style={{ width: 88 }} min={2} max={3600} value={customDriftSec} disabled={!!driftSession} onChange={(e) => setCustomDriftSec(clamp(Number(e.target.value) || 2, 2, 3600))} />
              <button type="button" className={`g-btn sm ${driftDurationSec === customDriftSec ? 'active' : ''}`} disabled={!!driftSession} onClick={() => setDriftDurationSec(customDriftSec)}>{t('übernehmen', 'apply')}</button>
            </label>
          </div>
          {driftSession && (
            <div className="nc-progress-wrap">
              <div className="g-row g-between g-small">
                <span>{t('Messung läuft', 'Measurement running')} · {driftSession.model} {driftSession.simulated && <span className="nc-sim-chip">SIMULATION</span>}</span>
                <span className="g-mono">{(driftElapsedMs / 1000).toFixed(1)} s / {driftSession.targetSec} s</span>
              </div>
              <div className="g-bar"><div className="g-bar-fill" style={{ width: `${Math.min(100, (driftElapsedMs / driftSession.durationMs) * 100)}%` }} /></div>
            </div>
          )}
          {!driftSession && !activePad && <Notice tone="warn">{t('Kein Controller verbunden. Controller anschließen oder Simulationsmodus in der Übersicht aktivieren.', 'No controller connected. Connect a controller or enable simulation mode in the overview.')}</Notice>}
        </Panel>

        <Panel
          title={t('Live-Visualisierung: Original vs. korrigierte Ausgabe', 'Live visualisation: original vs. corrected output')}
          hint={activePad ? `${activePad.name} · ${vizSide === 'left' ? t('Linker Stick', 'Left stick') : t('Rechter Stick', 'Right stick')} · ${t('echte Gamepad-API-Daten', 'real Gamepad API data')}` : undefined}
          actions={
            <>
              <button type="button" className={`g-btn sm ${vizSide === 'left' ? 'active' : ''}`} onClick={() => setVizSide('left')}>{t('Linker Stick', 'Left stick')}</button>
              <button type="button" className={`g-btn sm ${vizSide === 'right' ? 'active' : ''}`} onClick={() => setVizSide('right')}>{t('Rechter Stick', 'Right stick')}</button>
            </>
          }
        >
          {activePad ? (
            <>
              <div className="nc-live-compare">
                <StickDiagram
                  label={t('LINKS: Originalcontroller', 'LEFT: Original controller')}
                  x={vizRaw.x}
                  y={vizRaw.y}
                  deadzoneX={vizCfg.innerDeadzoneX}
                  deadzoneY={vizCfg.innerDeadzoneY}
                  outerDeadzone={vizCfg.outerDeadzone}
                  trail={liveTrail[vizSide]}
                  drift={driftVector}
                  driftLabel={driftVectorLabel}
                  color="#5db6ff"
                  size={330}
                  simulated={activePad.simulated}
                  caption={t('Rohdaten der Gamepad-API mit Deadzone und Drift-Richtung', 'Gamepad API raw data with deadzone and drift direction')}
                />
                <div className="nc-live-arrow" aria-hidden="true">→</div>
                <StickDiagram
                  label={t('RECHTS: Korrigierte Ausgabe', 'RIGHT: Corrected output')}
                  x={vizCorrected.x}
                  y={vizCorrected.y}
                  deadzoneX={0}
                  deadzoneY={0}
                  outerDeadzone={1}
                  trail={correctedTrail[vizSide]}
                  color="#00FF00"
                  size={330}
                  simulated={activePad.simulated}
                  caption={t('Ausgabe nach Profil-Korrektur (Mittelpunkt, Deadzone X/Y, Kurve)', 'Output after profile correction (center, X/Y deadzone, curve)')}
                />
              </div>
              <div className="g-grid g-grid-4" style={{ marginTop: 12 }}>
                <MetricCard label={t('Original X / Y', 'Original X / Y')} value={`${vizRaw.x.toFixed(3)} / ${vizRaw.y.toFixed(3)}`} />
                <MetricCard label={t('Korrigiert X / Y', 'Corrected X / Y')} value={`${vizCorrected.x.toFixed(3)} / ${vizCorrected.y.toFixed(3)}`} tone="accent" sub={`|r| ${vizCorrected.magnitudeOut.toFixed(3)}`} />
                <MetricCard label={t('Wirksame Deadzone X / Y', 'Effective deadzone X / Y')} value={`${(effectiveDeadzone(vizCfg, 'x') * 100).toFixed(0)} / ${(effectiveDeadzone(vizCfg, 'y') * 100).toFixed(0)} %`} sub={vizCfg.dynamicDeadzone ? t('dynamisch aktiv', 'dynamic active') : t('statisch', 'static')} />
                <MetricCard label={t('Drift-Richtung', 'Drift direction')} value={driftVector && driftVectorMag > 0.002 ? driftVectorLabel || '—' : '—'} sub={driftVector && driftVectorMag > 0.002 ? `${driftVectorMag.toFixed(3)} · ${driftVector.x.toFixed(3)} / ${driftVector.y.toFixed(3)}` : t('noch keine Messung', 'no measurement yet')} />
              </div>
            </>
          ) : (
            <EmptyState title={t('Keine Stickdaten', 'No stick data')} text={t('Controller verbinden oder Simulation starten.', 'Connect a controller or start the simulation.')} />
          )}
        </Panel>

        <div className="g-grid g-grid-2">
          <Panel title={t('Live-Anzeige', 'Live view')}>
            {activePad ? (
              <div className="nc-stick-pair">
                <StickPad label={t('Links', 'Left')} x={leftRaw.x} y={leftRaw.y} deadzone={activeProfile?.calibration.left.innerDeadzoneX ?? 0} outerDeadzone={(activeProfile?.calibration.left.outerDeadzone ?? 1) * 100} trail={liveTrail.left} size={230} simulated={activePad.simulated} />
                <StickPad label={t('Rechts', 'Right')} x={rightRaw.x} y={rightRaw.y} deadzone={activeProfile?.calibration.right.innerDeadzoneX ?? 0} outerDeadzone={(activeProfile?.calibration.right.outerDeadzone ?? 1) * 100} trail={liveTrail.right} size={230} simulated={activePad.simulated} />
              </div>
            ) : (
              <EmptyState title={t('Keine Stickdaten', 'No stick data')} />
            )}
          </Panel>
          <Panel title={t('Rückkehr zur Mittelposition', 'Return to center')} hint={t('4-Sekunden-Test: Stick kurz voll auslenken und loslassen.', '4 second test: briefly deflect the stick fully and release it.')}>
            {returnSession ? (
              <div className="g-col">
                <div className="g-row g-between g-small"><span>{t('Rückkehr-Test läuft', 'Return test running')} {returnSession.simulated && <span className="nc-sim-chip">SIMULATION</span>}</span><span className="g-mono">{(returnElapsedMs / 1000).toFixed(1)} / 4,0 s</span></div>
                <div className="g-bar"><div className="g-bar-fill" style={{ width: `${Math.min(100, (returnElapsedMs / 4000) * 100)}%` }} /></div>
              </div>
            ) : (
              <button type="button" className="g-btn" onClick={startReturnTest} disabled={!activePad}><Timer size={14} /> {t('Rückkehr messen', 'Measure return')}</button>
            )}
            {returnResult && (
              <div className="g-table-wrap" style={{ marginTop: 10 }}>
                <table className="g-table">
                  <thead><tr><th>{t('Stick', 'Stick')}</th><th>{t('Ausgelenkt', 'Deflected')}</th><th>{t('Rückkehrzeit', 'Return time')}</th><th>{t('Restwert', 'Rest value')}</th></tr></thead>
                  <tbody>
                    {(['left', 'right'] as const).map((side) => {
                      const r = returnResult[side];
                      return (
                        <tr key={side}>
                          <td>{side === 'left' ? t('Links', 'Left') : t('Rechts', 'Right')}</td>
                          <td>{r.deflected ? `${t('ja', 'yes')} (${r.peakMagnitude.toFixed(2)})` : t('nein – nicht ausgelenkt', 'no – not deflected')}</td>
                          <td>{r.deflected ? (r.timeToReturnMs === null ? t('nicht zurückgekehrt', 'did not return') : `${Math.round(r.timeToReturnMs)} ms`) : '—'}</td>
                          <td className="g-mono">{r.restMagnitude.toFixed(3)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="g-small g-muted" style={{ marginTop: 8 }}>
              {t('Rückkehrzeit = Zeit vom maximalen Ausschlag bis der Betrag unter 0,12 fällt. Wird der Stick nicht mindestens 0,5 ausgelenkt, gilt der Test als nicht ausgelenkt.', 'Return time = time from maximum deflection until magnitude drops below 0.12. If the stick is not deflected by at least 0.5, the test counts as not deflected.')}
            </div>
          </Panel>
        </div>

        <div className="g-grid g-grid-2">
          <Panel title={t('Messwerte links', 'Left values')}>{stickRow('left', liveLeft, null)}</Panel>
          <Panel title={t('Messwerte rechts', 'Right values')}>{stickRow('right', liveRight, null)}</Panel>
        </div>

        {driftReport && (
          <Panel
            title={t('Diagnosebericht', 'Diagnosis report')}
            hint={`${formatLocalTime(driftReport.createdAt)} · ${driftReport.model} · ${(driftReport.durationMs / 1000).toFixed(1)} s`}
            actions={
              <>
                <button type="button" className="g-btn sm" onClick={() => void exportDriftReport()}><Download size={13} /> JSON</button>
                <button type="button" className="g-btn sm" onClick={() => applyRecommendation('left')}>{t('Links übernehmen', 'Apply left')}</button>
                <button type="button" className="g-btn sm" onClick={() => applyRecommendation('right')}>{t('Rechts übernehmen', 'Apply right')}</button>
                <button type="button" className="g-btn sm primary" onClick={() => applyRecommendation('both')}>{t('Beide übernehmen', 'Apply both')}</button>
              </>
            }
          >
            {driftReport.simulated && <SimBanner text={t('Dieser Bericht basiert auf simulierten Daten.', 'This report is based on simulated data.')} />}
            <div className="g-table-wrap">
              <table className="g-table">
                <thead><tr><th>{t('Wert', 'Value')}</th><th>{t('Links', 'Left')}</th><th>{t('Rechts', 'Right')}</th></tr></thead>
                <tbody>
                  {[
                    [t('Bewertung', 'Assessment'), `${driftReport.leftRating.labelDe} / ${driftReport.leftRating.labelEn}`, `${driftReport.rightRating.labelDe} / ${driftReport.rightRating.labelEn}`],
                    [t('Mittelwert X / Y', 'Mean X / Y'), `${driftReport.left.meanX.toFixed(4)} / ${driftReport.left.meanY.toFixed(4)}`, `${driftReport.right.meanX.toFixed(4)} / ${driftReport.right.meanY.toFixed(4)}`],
                    [t('Min / Max X', 'Min / Max X'), `${driftReport.left.minX.toFixed(4)} / ${driftReport.left.maxX.toFixed(4)}`, `${driftReport.right.minX.toFixed(4)} / ${driftReport.right.maxX.toFixed(4)}`],
                    [t('Min / Max Y', 'Min / Max Y'), `${driftReport.left.minY.toFixed(4)} / ${driftReport.left.maxY.toFixed(4)}`, `${driftReport.right.minY.toFixed(4)} / ${driftReport.right.maxY.toFixed(4)}`],
                    [t('Schwankung X / Y', 'Spread X / Y'), `${driftReport.left.spreadX.toFixed(4)} / ${driftReport.left.spreadY.toFixed(4)}`, `${driftReport.right.spreadX.toFixed(4)} / ${driftReport.right.spreadY.toFixed(4)}`],
                    ['Offset', driftReport.left.offset.toFixed(4), driftReport.right.offset.toFixed(4)],
                    ['RMS', driftReport.left.rms.toFixed(4), driftReport.right.rms.toFixed(4)],
                    [t('Max. Abweichung', 'Max deviation'), driftReport.left.maxDeviation.toFixed(4), driftReport.right.maxDeviation.toFixed(4)],
                    [t('Driftstärke', 'Drift strength'), driftReport.left.driftStrength.toFixed(4), driftReport.right.driftStrength.toFixed(4)],
                    [t('Richtung', 'Direction'), `${driftDirectionLabel(driftReport.left.directionDeg, lang)} (${driftReport.left.directionDeg.toFixed(1)}°)`, `${driftDirectionLabel(driftReport.right.directionDeg, lang)} (${driftReport.right.directionDeg.toFixed(1)}°)`],
                    [t('Stabilität', 'Stability'), driftReport.left.stability.toFixed(4), driftReport.right.stability.toFixed(4)],
                    [t('Sprünge / Aussetzer', 'Jumps / gaps'), `${driftReport.left.jumps} / ${driftReport.left.dropouts}`, `${driftReport.right.jumps} / ${driftReport.right.dropouts}`],
                    [t('Messwerte / Messdauer', 'Samples / duration'), `${driftReport.left.count} / ${(driftReport.durationMs / 1000).toFixed(1)} s`, `${driftReport.right.count}`],
                    [t('Empfohlene Deadzone', 'Recommended deadzone'), `${(driftReport.recommendation.left * 100).toFixed(0)} %`, `${(driftReport.recommendation.right * 100).toFixed(0)} %`],
                  ].map((row) => (
                    <tr key={row[0]}><td>{row[0]}</td><td className="g-mono">{row[1]}</td><td className="g-mono">{row[2]}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="nc-report-notes">
              <strong>{t('Bewertung links', 'Left assessment')}:</strong> {(lang === 'de' ? driftReport.leftRating.reasonsDe : driftReport.leftRating.reasonsEn).join(' ')}
              <br />
              <strong>{t('Bewertung rechts', 'Right assessment')}:</strong> {(lang === 'de' ? driftReport.rightRating.reasonsDe : driftReport.rightRating.reasonsEn).join(' ')}
            </div>
            <details className="nc-details">
              <summary>{t('Berechnung und Schwellenwerte offenlegen', 'Show calculation and thresholds')}</summary>
              <ul>
                {lang === 'de' ? (
                  <>
                    <li>Offset = Abstand des Mittelwerts (x̄, ȳ) vom Idealzentrum (0, 0): √(x̄² + ȳ²).</li>
                    <li>RMS = √(Mittel der quadrierten Abweichungen aller Messwerte vom Mittelwert) – ein Maß für die Ruhe-Schwankung.</li>
                    <li>Driftstärke = Offset + RMS; hilft beim Vergleich, ist aber kein genormter Hardwarewert.</li>
                    <li>Richtung = atan2(ȳ, x̄); 0° = rechts, 90° = unten (Gamepad-Y ist positiv unten).</li>
                    <li>Stabilität = 1 / (1 + 20 × RMS), Werte nahe 1 bedeuten wenig Schwankung.</li>
                    <li>Sprung = Abstand zweier aufeinanderfolgender Messwerte &gt; 0,25 innerhalb von 400 ms; Aussetzer = Messlücke &gt; 250 ms.</li>
                    <li>Schwellen: Offset &gt; 0,080 grenzwertig, &gt; 0,150 auffällig; RMS &gt; 0,020 grenzwertig, &gt; 0,050 auffällig; &gt; 2 Sprünge grenzwertig.</li>
                    <li>Deadzone-Empfehlung = clamp(max(0,08 + 1,5·Offset + 3·RMS + 0,5·MaxAbweichung, MaxAbweichung + 0,03), 0,08, 0,40).</li>
                  </>
                ) : (
                  <>
                    <li>Offset = distance of the mean (x̄, ȳ) from the ideal center (0, 0): √(x̄² + ȳ²).</li>
                    <li>RMS = √(mean squared deviation of all samples from the mean) – a measure of rest fluctuation.</li>
                    <li>Drift strength = offset + RMS; useful for comparison, but not a standardized hardware value.</li>
                    <li>Direction = atan2(ȳ, x̄); 0° = right, 90° = down (gamepad Y is positive down).</li>
                    <li>Stability = 1 / (1 + 20 × RMS), values near 1 mean little fluctuation.</li>
                    <li>Jump = distance between consecutive samples &gt; 0.25 within 400 ms; gap = sample gap &gt; 250 ms.</li>
                    <li>Thresholds: offset &gt; 0.080 borderline, &gt; 0.150 noticeable; RMS &gt; 0.020 borderline, &gt; 0.050 noticeable; &gt; 2 jumps borderline.</li>
                    <li>Deadzone recommendation = clamp(max(0.08 + 1.5·offset + 3·RMS + 0.5·maxDeviation, maxDeviation + 0.03), 0.08, 0.40).</li>
                  </>
                )}
              </ul>
            </details>
            <div className="g-small g-muted" style={{ marginTop: 8 }}>{driftReport.conditions}</div>
          </Panel>
        )}
      </>
    );
  };

  const renderCalibration = () => {
    const rawPass: StickCalibration = {
      ...defaultStickCalibration(),
      innerDeadzoneX: 0,
      innerDeadzoneY: 0,
      outerDeadzone: 1,
      curve: 'linear',
      antiDeadzone: 0,
      centerOffsetX: 0,
      centerOffsetY: 0,
      dynamicDeadzone: false,
      noiseEstimate: 0,
    };
    const restSidePanel = (side: 'left' | 'right') => {
      if (!restResult) return null;
      const a = side === 'left' ? restResult.left : restResult.right;
      const samples = side === 'left' ? restResult.samplesLeft : restResult.samplesRight;
      if (!a || a.count === 0) return null;
      const rec = a.recommendation;
      const current = activeProfile?.calibration[side] ?? defaultStickCalibration();
      const after = calibrationFromAnalysis(current, a);
      const cmp: CorrectionComparison = compareCorrection(samples, rawPass, after);
      return (
        <Panel
          key={side}
          title={side === 'left' ? t('Ergebnis linker Stick', 'Left stick result') : t('Ergebnis rechter Stick', 'Right stick result')}
          hint={`${a.count} ${t('Messwerte', 'samples')} · ${a.periodCount} ${t('Zeitabschnitte', 'periods')} · ${(a.durationMs / 1000).toFixed(1)} s · ${t('Konfidenz', 'confidence')} ${Math.round(a.confidence * 100)} %`}
          actions={<Pill tone={a.classification === 'clean' ? 'ok' : a.classification === 'mixed' || a.classification === 'constant-drift' ? 'warn' : 'err'}>{lang === 'de' ? a.labelDe : a.labelEn}</Pill>}
        >
          <div className="g-grid g-grid-4">
            <MetricCard label={t('Mittellage X / Y', 'Mean X / Y')} value={`${a.meanX.toFixed(4)} / ${a.meanY.toFixed(4)}`} sub={`Offset ${a.offset.toFixed(4)} · ${driftDirectionLabel((Math.atan2(a.meanY, a.meanX) * 180) / Math.PI, lang)}`} />
            <MetricCard label={t('Rauschen RMS', 'Noise RMS')} value={a.noiseRms.toFixed(4)} tone={a.randomNoise ? 'warn' : 'ok'} sub={`X ${a.noiseRmsX.toFixed(4)} · Y ${a.noiseRmsY.toFixed(4)}`} />
            <MetricCard label={t('Konstante Drift', 'Constant drift')} value={a.constantDrift ? t('Ja', 'Yes') : t('Nein', 'No')} tone={a.constantDrift ? 'warn' : 'default'} sub={`${t('Stabilität', 'Consistency')} ${(a.driftConsistency * 100).toFixed(0)} %`} />
            <MetricCard label={t('Ungleichmäßig X/Y', 'Uneven X/Y')} value={a.uneven ? t('Ja', 'Yes') : t('Nein', 'No')} tone={a.uneven ? 'warn' : 'default'} sub={`${t('Faktor', 'Factor')} ${a.unevenness.toFixed(2)} · ${t('Streuung', 'Spread')} ${a.spreadX.toFixed(3)} / ${a.spreadY.toFixed(3)}`} />
          </div>
          <div className="g-grid g-grid-2" style={{ marginTop: 12 }}>
            <div className="g-table-wrap">
              <table className="g-table">
                <thead><tr><th>{t('Empfehlung', 'Recommendation')}</th><th>{t('Wert', 'Value')}</th></tr></thead>
                <tbody>
                  <tr><td>{t('Mittelpunkt-Korrektur X / Y', 'Center correction X / Y')}</td><td className="g-mono">{rec.centerOffsetX.toFixed(4)} / {rec.centerOffsetY.toFixed(4)}</td></tr>
                  <tr><td>{t('Deadzone X / Y', 'Deadzone X / Y')}</td><td className="g-mono">{Math.round(rec.deadzoneX * 100)} % / {Math.round(rec.deadzoneY * 100)} %</td></tr>
                  <tr><td>{t('Dynamische Deadzone', 'Dynamic deadzone')}</td><td>{rec.dynamicDeadzone ? t('empfohlen', 'recommended') : t('nicht nötig', 'not needed')} · max +{Math.round(rec.dynamicDeadzoneMax * 100)} % · RMS {rec.noiseEstimate.toFixed(4)}</td></tr>
                </tbody>
              </table>
            </div>
            <div className="g-table-wrap">
              <table className="g-table">
                <thead><tr><th>{t('Vorher/Nachher (Rohdaten)', 'Before/after (raw samples)')}</th><th>{t('Roh', 'Raw')}</th><th>{t('Korrigiert', 'Corrected')}</th></tr></thead>
                <tbody>
                  <tr><td>{t('Mittelpunkt-Offset', 'Center offset')}</td><td className="g-mono">{cmp.before.offset.toFixed(4)}</td><td className="g-mono">{cmp.after.offset.toFixed(4)}</td></tr>
                  <tr><td>RMS</td><td className="g-mono">{cmp.before.rms.toFixed(4)}</td><td className="g-mono">{cmp.after.rms.toFixed(4)}</td></tr>
                  <tr><td>{t('Max. Ausgabe', 'Max output')}</td><td className="g-mono">{cmp.before.maxAbs.toFixed(4)}</td><td className="g-mono">{cmp.after.maxAbs.toFixed(4)}</td></tr>
                  <tr><td>{t('Ausgabe in Deadzone', 'Output in deadzone')}</td><td className="g-mono">{cmp.improvement.outputZeroPctBefore.toFixed(1)} %</td><td className="g-mono">{cmp.improvement.outputZeroPctAfter.toFixed(1)} %</td></tr>
                  <tr><td>{t('Reduktion Offset / RMS', 'Reduction offset / RMS')}</td><td className="g-mono" colSpan={2}>{cmp.improvement.offsetReductionPct.toFixed(1)} % / {cmp.improvement.rmsReductionPct.toFixed(1)} %</td></tr>
                </tbody>
              </table>
            </div>
          </div>
          <details className="nc-details">
            <summary>{t('Zeitabschnitte anzeigen', 'Show time periods')}</summary>
            <div className="g-table-wrap" style={{ marginTop: 6 }}>
              <table className="g-table">
                <thead><tr><th>#</th><th>{t('Messwerte', 'Samples')}</th><th>{t('Mittel X', 'Mean X')}</th><th>{t('Mittel Y', 'Mean Y')}</th><th>RMS</th></tr></thead>
                <tbody>
                  {a.periods.map((p) => (
                    <tr key={p.index}><td className="g-mono">{p.index + 1}</td><td className="g-mono">{p.count}</td><td className="g-mono">{p.meanX.toFixed(4)}</td><td className="g-mono">{p.meanY.toFixed(4)}</td><td className="g-mono">{p.rms.toFixed(4)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <div className="g-row" style={{ marginTop: 10 }}>
            <button type="button" className="g-btn sm primary" onClick={() => applyRestResult(side)}><Target size={13} /> {t('Empfehlung übernehmen', 'Apply recommendation')}</button>
            <button type="button" className="g-btn sm" onClick={saveCalibrationAsProfile}><Save size={13} /> {t('Als Profil speichern', 'Save as profile')}</button>
          </div>
        </Panel>
      );
    };
    return (
    <>
      {simulation && <SimBanner text={t('Simulationsmodus: Korrektur wird an synthetischen Stickdaten demonstriert.', 'Simulation mode: correction is demonstrated on synthetic stick data.')} />}
      <PageHead
        kicker="NERO CONTROL"
        title={t('Stick-Kalibrierung & Drift-Korrektur', 'Stick calibration & drift correction')}
        description={t('Softwarekorrektur der Gamepad-API-Werte: automatische Ruhe-Kalibrierung, X/Y-Deadzone, dynamische Deadzone, Kurven, Anti-Deadzone und Mittelpunkt. Mit aktivem virtuellem Controller wirkt die Korrektur auf die Ausgabe an Spiele.', 'Software correction of Gamepad API values: automatic rest calibration, X/Y deadzone, dynamic deadzone, curves, anti-deadzone and center. With the virtual controller active, the correction applies to the output sent to games.')}
        actions={<button type="button" className="g-btn sm" disabled={!restResult} onClick={saveCalibrationAsProfile}><Save size={13} /> {t('Kalibrierung als Profil speichern', 'Save calibration as profile')}</button>}
      />
      <Notice tone="warn">
        {t(
          'Wichtig: Das ist eine Softwarekorrektur der von der Gamepad-API gelieferten Werte. Der Controller wird nicht neu kalibriert und mechanischer Verschleiß (z. B. Potentiometer-Drift) wird nicht repariert. Hardware-Kalibrierung wird von der Gamepad-API nicht bereitgestellt. Systemweite Wirkung nur bei aktivem virtuellem Controller (Bereich „Virtueller Controller“).',
          'Important: this is a software correction of values delivered by the Gamepad API. The controller is not recalibrated and mechanical wear (e.g. potentiometer drift) is not repaired. Hardware calibration is not exposed by the Gamepad API. System-wide effect only with the virtual controller active (see “Virtual controller”).',
        )}
      </Notice>

      <Panel
        title={t('Automatische Ruhe-Kalibrierung (mehrere Zeitabschnitte)', 'Automatic rest calibration (multiple periods)')}
        hint={t('Controller flach halten und Sticks nicht berühren. Messung über 2–6 Zeitabschnitte je 2 s; erkennt konstante Drift, Rauschen und X/Y-Ungleichmäßigkeit.', 'Keep the controller flat and do not touch the sticks. Measurement over 2–6 periods of 2 s each; detects constant drift, noise and X/Y unevenness.')}
        actions={
          restSession ? (
            <button type="button" className="g-btn danger" onClick={stopRestTest}><Square size={13} /> {t('Stoppen & auswerten', 'Stop & evaluate')}</button>
          ) : (
            <button type="button" className="g-btn primary" onClick={startRestTest} disabled={!activePad}><Crosshair size={14} /> {t('Ruhe-Kalibrierung starten', 'Start rest calibration')}</button>
          )
        }
      >
        <div className="g-row">
          <label className="g-row g-small" style={{ gap: 6 }}>
            {t('Zeitabschnitte', 'Periods')}
            <select className="g-select" style={{ width: 84 }} value={restPeriods} disabled={!!restSession} onChange={(e) => setRestPeriods(clamp(Number(e.target.value) || 3, 2, 6))}>
              {[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n} × 2 s</option>)}
            </select>
          </label>
          {restSession && (
            <span className="g-small g-muted">{restSession.model} {restSession.simulated && <span className="nc-sim-chip">SIMULATION</span>}</span>
          )}
        </div>
        {restSession && (
          <div className="nc-progress-wrap">
            <div className="g-row g-between g-small">
              <span>{t('Messung läuft – Sticks nicht berühren', 'Measurement running – do not touch the sticks')}</span>
              <span className="g-mono">{(restElapsed / 1000).toFixed(1)} s / {(restSession.targetMs / 1000).toFixed(1)} s</span>
            </div>
            <div className="g-bar"><div className="g-bar-fill" style={{ width: `${Math.min(100, (restElapsed / restSession.targetMs) * 100)}%` }} /></div>
          </div>
        )}
        {!activePad && !restSession && <Notice tone="warn">{t('Kein Controller verbunden. Controller anschließen oder Simulationsmodus aktivieren.', 'No controller connected. Connect a controller or enable simulation mode.')}</Notice>}
        {restResult && (
          <>
            {restResult.simulated && <SimBanner text={t('Diese Kalibrierung basiert auf simulierten Daten.', 'This calibration is based on simulated data.')} />}
            <div className="g-small g-muted" style={{ marginBottom: 8 }}>
              {t('Messung', 'Measurement')}: {formatLocalTime(restResult.at)} · {restResult.model} · {t('Empfehlungen', 'Recommendations')}: {t('Links', 'Left')} {Math.round(restResult.left.recommendation.deadzone * 100)} % / {t('Rechts', 'Right')} {Math.round(restResult.right.recommendation.deadzone * 100)} %
            </div>
            <div className="g-row" style={{ marginBottom: 10 }}>
              <button type="button" className="g-btn sm primary" onClick={() => applyRestResult('both')}><Target size={13} /> {t('Beide Empfehlungen übernehmen', 'Apply both recommendations')}</button>
              <button type="button" className="g-btn sm" onClick={() => applyRestResult('left')}>{t('Nur links', 'Left only')}</button>
              <button type="button" className="g-btn sm" onClick={() => applyRestResult('right')}>{t('Nur rechts', 'Right only')}</button>
              <button type="button" className="g-btn sm" onClick={saveCalibrationAsProfile}><Save size={13} /> {t('Als neues Profil speichern', 'Save as new profile')}</button>
            </div>
            <div className="g-col">
              {restSidePanel('left')}
              {restSidePanel('right')}
            </div>
          </>
        )}
      </Panel>

      <Panel
        title={t('Bewegungsbereich & Gleichmäßigkeit', 'Movement range & evenness')}
        hint={t('5-Sekunden-Test: Stick langsam im Kreis bis an den Anschlag bewegen. Erkennt Hub, Symmetrie und X/Y-Balance.', '5 second test: move the stick slowly in a circle to the limit. Detects range, symmetry and X/Y balance.')}
        actions={
          rangeSession ? (
            <span className="g-small g-mono">{(rangeElapsed / 1000).toFixed(1)} / 5,0 s</span>
          ) : (
            <>
              <button type="button" className={`g-btn sm ${rangeSide === 'left' ? 'active' : ''}`} onClick={() => setRangeSide('left')}>{t('Links', 'Left')}</button>
              <button type="button" className={`g-btn sm ${rangeSide === 'right' ? 'active' : ''}`} onClick={() => setRangeSide('right')}>{t('Rechts', 'Right')}</button>
              <button type="button" className="g-btn sm primary" onClick={startRangeTest} disabled={!activePad}><Play size={13} /> {t('Bewegung messen', 'Measure movement')}</button>
            </>
          )
        }
      >
        {rangeSession && (
          <div className="nc-progress-wrap">
            <div className="g-row g-between g-small">
              <span>{t('Stick im Kreis bewegen', 'Move the stick in a circle')} ({rangeSession.side === 'left' ? t('links', 'left') : t('rechts', 'right')}) {rangeSession.simulated && <span className="nc-sim-chip">SIMULATION</span>}</span>
            </div>
            <div className="g-bar"><div className="g-bar-fill" style={{ width: `${Math.min(100, (rangeElapsed / rangeSession.targetMs) * 100)}%` }} /></div>
          </div>
        )}
        {rangeResult && (
          <>
            <div className="g-grid g-grid-4">
              <MetricCard label={t('Bewertung', 'Assessment')} value={lang === 'de' ? rangeResult.analysis.labelDe : rangeResult.analysis.labelEn} tone={rangeResult.analysis.uneven ? 'warn' : rangeResult.analysis.rangeOk ? 'ok' : 'default'} sub={rangeResult.side === 'left' ? t('Linker Stick', 'Left stick') : t('Rechter Stick', 'Right stick')} />
              <MetricCard label={t('Hub X / Y', 'Range X / Y')} value={`${rangeResult.analysis.rangeX.toFixed(3)} / ${rangeResult.analysis.rangeY.toFixed(3)}`} sub={`${t('Messwerte', 'Samples')} ${rangeResult.analysis.count}`} />
              <MetricCard label={t('Asymmetrie X / Y', 'Asymmetry X / Y')} value={`${rangeResult.analysis.asymmetryX.toFixed(2)} / ${rangeResult.analysis.asymmetryY.toFixed(2)}`} tone={rangeResult.analysis.asymmetryX >= 0.3 || rangeResult.analysis.asymmetryY >= 0.3 ? 'warn' : 'default'} sub={t('0 = symmetrisch', '0 = symmetric')} />
              <MetricCard label={t('Balance X/Y', 'Balance X/Y')} value={rangeResult.analysis.balance.toFixed(2)} tone={rangeResult.analysis.balance < 0.7 ? 'warn' : 'ok'} sub={t('1 = gleichmäßig', '1 = even')} />
            </div>
            <div className="g-row" style={{ marginTop: 10 }}>
              <button type="button" className="g-btn sm" disabled={!rangeResult.analysis.rangeOk} onClick={applyRangeCenter}><Target size={13} /> {t('Mittelpunkt übernehmen', 'Apply center')}</button>
              <span className="g-small g-muted">{t('Mittelpunkt aus min/max', 'Center from min/max')}: {rangeResult.analysis.spanCenterX.toFixed(3)} / {rangeResult.analysis.spanCenterY.toFixed(3)}</span>
            </div>
          </>
        )}
        {!rangeResult && !rangeSession && <div className="g-small g-muted">{t('Ungleichmäßig: Asymmetrie ≥ 0,30 oder X/Y-Balance < 0,70 bei vollständigem Hub (≥ 0,60 je Achse).', 'Uneven: asymmetry ≥ 0.30 or X/Y balance < 0.70 with complete range (≥ 0.60 per axis).')}</div>}
      </Panel>

      <Panel
        title={t('Vorher / Nachher', 'Before / after')}
        hint={`${t('Profil', 'Profile')}: ${activeProfile?.name || '—'}`}
        actions={
          <>
            <button type="button" className={`g-btn sm ${calSide === 'left' ? 'active' : ''}`} onClick={() => setCalSide('left')}>{t('Linker Stick', 'Left stick')}</button>
            <button type="button" className={`g-btn sm ${calSide === 'right' ? 'active' : ''}`} onClick={() => setCalSide('right')}>{t('Rechter Stick', 'Right stick')}</button>
          </>
        }
      >
        <div className="g-grid g-grid-2">
          <div className="nc-cal-compare">
            <StickPad label={t('Rohdaten (Controller)', 'Raw data (controller)')} x={(calSide === 'left' ? leftRaw.x : rightRaw.x)} y={(calSide === 'left' ? leftRaw.y : rightRaw.y)} deadzone={calStick.innerDeadzoneX} outerDeadzone={calStick.outerDeadzone * 100} trail={liveTrail[calSide]} size={230} simulated={activePad?.simulated} />
            <StickPad label={t('Korrigierte Ausgabe (Software)', 'Corrected output (software)')} x={(calSide === 'left' ? leftCorrected.x : rightCorrected.x)} y={(calSide === 'left' ? leftCorrected.y : rightCorrected.y)} deadzone={0} outerDeadzone={100} trail={[]} size={230} simulated={activePad?.simulated} caption={t('Deadzone/Kurve bereits angewendet', 'Deadzone/curve already applied')} empty={!activePad} />
          </div>
          <div className="g-col">
            <div className="g-grid g-grid-2">
              <MetricCard label={t('Rohwert', 'Raw')} value={activePad ? `${(calSide === 'left' ? leftRaw.x : rightRaw.x).toFixed(3)} / ${(calSide === 'left' ? leftRaw.y : rightRaw.y).toFixed(3)}` : '—'} sub="X / Y" />
              <MetricCard label={t('Korrigiert', 'Corrected')} value={activePad ? `${(calSide === 'left' ? leftCorrected.x : rightCorrected.x).toFixed(3)} / ${(calSide === 'left' ? leftCorrected.y : rightCorrected.y).toFixed(3)}` : '—'} tone="accent" sub={`|r| ${activePad ? (calSide === 'left' ? leftCorrected.magnitudeOut : rightCorrected.magnitudeOut).toFixed(3) : '—'}`} />
            </div>
            <Notice tone="info">
              {t(
                'Rohdaten = Werte der Gamepad-API. Softwareseitige Korrektur = Deadzone, Außen-Deadzone, Kurve, Anti-Deadzone und Mittelpunkt-Offset. Hardwarekalibrierung = vom Gerät gespeicherte Kalibrierung (nicht über die Gamepad-API verfügbar).',
                'Raw data = Gamepad API values. Software correction = deadzone, outer deadzone, curve, anti-deadzone and center offset. Hardware calibration = calibration stored on the device (not available through the Gamepad API).',
              )}
            </Notice>
          </div>
        </div>
      </Panel>

      <div className="g-grid g-grid-2">
        <Panel title={t('Stick-Einstellungen', 'Stick settings')} hint={`${calSide === 'left' ? t('Linker Stick', 'Left stick') : t('Rechter Stick', 'Right stick')} · ${t('Profil', 'Profile')}: ${activeProfile?.name || '—'}`}>
          <div className="nc-form-grid">
            <SliderField label={t('Innere Deadzone X', 'Inner deadzone X')} value={calStick.innerDeadzoneX} min={0} max={0.6} step={0.01} onChange={(v) => updateStick(calSide, { innerDeadzoneX: clamp(v, 0, 0.9) })} format={(v) => `${Math.round(v * 100)} %`} />
            <SliderField label={t('Innere Deadzone Y', 'Inner deadzone Y')} value={calStick.innerDeadzoneY} min={0} max={0.6} step={0.01} onChange={(v) => updateStick(calSide, { innerDeadzoneY: clamp(v, 0, 0.9) })} format={(v) => `${Math.round(v * 100)} %`} />
            <SliderField label={t('Äußere Deadzone (Vollausschlag bei)', 'Outer deadzone (full scale at)')} value={calStick.outerDeadzone} min={0.5} max={1} step={0.01} onChange={(v) => updateStick(calSide, { outerDeadzone: clamp(v, Math.max(0.5, calStick.innerDeadzoneX + 0.05), 1) })} format={(v) => `${Math.round(v * 100)} %`} />
            <SliderField label={t('Anti-Deadzone (Mindestausgabe)', 'Anti-deadzone (minimum output)')} value={calStick.antiDeadzone} min={0} max={0.3} step={0.01} onChange={(v) => updateStick(calSide, { antiDeadzone: clamp(v, 0, 0.5) })} format={(v) => `${Math.round(v * 100)} %`} />
            <label className="g-label nc-field">
              <span>{t('Sensitivitätskurve', 'Response curve')}</span>
              <select className="g-select" value={calStick.curve} onChange={(e) => updateStick(calSide, { curve: e.target.value as StickCalibration['curve'] })}>
                <option value="linear">{t('Linear', 'Linear')}</option>
                <option value="exponential">{t('Exponentiell', 'Exponential')}</option>
                <option value="smooth">{t('Weich (Smoothstep)', 'Smooth (smoothstep)')}</option>
              </select>
            </label>
            <SliderField label={t('Exponent (nur exponentiell)', 'Exponent (exponential only)')} value={calStick.exponent} min={0.5} max={3.5} step={0.05} onChange={(v) => updateStick(calSide, { exponent: clamp(v, 0.5, 4) })} format={(v) => v.toFixed(2)} />
            <SliderField label={t('Mittelpunkt-Offset X', 'Center offset X')} value={calStick.centerOffsetX} min={-0.4} max={0.4} step={0.005} onChange={(v) => updateStick(calSide, { centerOffsetX: clamp(v, -0.5, 0.5) })} format={(v) => v.toFixed(3)} />
            <SliderField label={t('Mittelpunkt-Offset Y', 'Center offset Y')} value={calStick.centerOffsetY} min={-0.4} max={0.4} step={0.005} onChange={(v) => updateStick(calSide, { centerOffsetY: clamp(v, -0.5, 0.5) })} format={(v) => v.toFixed(3)} />
            <SliderField label={t('Dynamische Deadzone: max. Erweiterung', 'Dynamic deadzone: max extension')} value={calStick.dynamicDeadzoneMax} min={0} max={0.2} step={0.01} onChange={(v) => updateStick(calSide, { dynamicDeadzoneMax: clamp(v, 0, 0.3) })} format={(v) => `+${Math.round(v * 100)} %`} />
            <label className="g-row g-small" style={{ gap: 8, alignSelf: 'end', minHeight: 34 }}>
              <input type="checkbox" checked={calStick.dynamicDeadzone} onChange={(e) => updateStick(calSide, { dynamicDeadzone: e.target.checked })} />
              {t('Dynamische Deadzone aktiv', 'Dynamic deadzone active')}
            </label>
          </div>
          <div className="g-small g-muted" style={{ marginTop: 8 }}>
            {t('Wirksame Deadzone', 'Effective deadzone')}: X {(effectiveDeadzone(calStick, 'x') * 100).toFixed(0)} % · Y {(effectiveDeadzone(calStick, 'y') * 100).toFixed(0)} % · {t('Rauschwert (RMS)', 'Noise value (RMS)')} {calStick.noiseEstimate.toFixed(4)}
            {calStick.dynamicDeadzone && calStick.noiseEstimate === 0 && <span> – {t('Rauschwert zuerst über die automatische Ruhe-Kalibrierung messen.', 'measure the noise value with the automatic rest calibration first.')}</span>}
          </div>
          <div style={{ maxWidth: 300, marginTop: 10 }}>
            <CurvePreview cfg={calStick} label={`${t('Sensitivitätskurve', 'Response curve')} · ${calSide === 'left' ? t('links', 'left') : t('rechts', 'right')}`} />
          </div>
          <div className="g-row" style={{ marginTop: 12 }}>
            <button type="button" className="g-btn sm" disabled={!driftReport} onClick={() => applyRecommendation(calSide)}><Target size={13} /> {t('Empfohlene Deadzone übernehmen', 'Apply recommended deadzone')}</button>
            <button type="button" className="g-btn sm" onClick={() => updateStick(calSide, defaultStickCalibration())}><RotateCcw size={13} /> {t('Seite zurücksetzen', 'Reset side')}</button>
            <button type="button" className="g-btn sm" onClick={resetActiveProfileCalibration}><RotateCcw size={13} /> {t('Profil auf Standard', 'Reset profile')}</button>
          </div>
          {!driftReport && <div className="g-small g-muted" style={{ marginTop: 6 }}>{t('Für eine automatische Empfehlung zuerst in „Drift-Diagnose“ messen.', 'Run a measurement in “Drift diagnosis” for an automatic recommendation.')}</div>}
        </Panel>

        <Panel title={t('Trigger-Einstellungen', 'Trigger settings')} hint={t('Wirken auf die korrigierte Triggeranzeige und Trigger-Tests.', 'Apply to corrected trigger display and trigger tests.')}>
          {(['triggerLeft', 'triggerRight'] as const).map((side) => {
            const cfg = activeProfile ? activeProfile.calibration[side] : defaultTriggerCalibration();
            return (
              <div key={side} className="nc-trigger-config">
                <strong>{side === 'triggerLeft' ? t('Linker Trigger (LT/L2)', 'Left trigger (LT/L2)') : t('Rechter Trigger (RT/R2)', 'Right trigger (RT/R2)')}</strong>
                <div className="nc-form-grid">
                  <SliderField label={t('Deadzone', 'Deadzone')} value={cfg.deadzone} min={0} max={0.4} step={0.01} onChange={(v) => updateTrigger(side, { deadzone: clamp(v, 0, 0.9) })} format={(v) => `${Math.round(v * 100)} %`} />
                  <label className="g-label nc-field">
                    <span>{t('Kurve', 'Curve')}</span>
                    <select className="g-select" value={cfg.curve} onChange={(e) => updateTrigger(side, { curve: e.target.value as TriggerCalibration['curve'] })}>
                      <option value="linear">{t('Linear', 'Linear')}</option>
                      <option value="exponential">{t('Exponentiell', 'Exponential')}</option>
                      <option value="smooth">{t('Weich', 'Smooth')}</option>
                    </select>
                  </label>
                  <SliderField label={t('Exponent', 'Exponent')} value={cfg.exponent} min={0.5} max={3} step={0.05} onChange={(v) => updateTrigger(side, { exponent: clamp(v, 0.5, 4) })} format={(v) => v.toFixed(2)} />
                </div>
              </div>
            );
          })}
        </Panel>
      </div>
    </>
    );
  };

  const renderButtons = () => (
    <>
      {simulation && <SimBanner text={t('Simulationsmodus: Buttons werden deterministisch im 2-Sekunden-Takt simuliert.', 'Simulation mode: buttons are simulated deterministically every 2 seconds.')} />}
      <PageHead
        kicker="NERO CONTROL"
        title={t('Controller-Button-Test', 'Controller button test')}
        description={t('Drücke jede Taste, Trigger und Stick-Klicks. Die Anzeige reagiert live auf die Gamepad-API.', 'Press every button, trigger and stick click. The display reacts live to the Gamepad API.')}
        actions={<button type="button" className="g-btn sm" onClick={() => { setPressCounts({}); setButtonAnomalies([]); }}><RotateCcw size={13} /> {t('Zähler zurücksetzen', 'Reset counters')}</button>}
      />
      {!activePad ? (
        <EmptyState title={t('Kein Controller verbunden', 'No controller connected')} text={t('Controller anschließen oder Simulation aktivieren.', 'Connect a controller or enable simulation.')} />
      ) : (
        <>
          <Panel title={t('Controller-Schema', 'Controller schematic')} hint={`${activePad.name} · ${activeConnectionLabel(activePad)}`}>
            <ControllerSchematic snapshot={activePad} labels={buttonLabels} />
            <div className="g-small g-muted" style={{ marginTop: 6 }}>
              {t('Leuchtende Elemente zeigen gedrückte Tasten, Triggerwerte und Stickpositionen. Touchpad, Gyroskop und herstellerspezifische Zusatztasten werden von der Gamepad-API nicht bereitgestellt und können hier nicht getestet werden.', 'Highlighted elements show pressed buttons, trigger values and stick positions. Touchpad, gyroscope and vendor-specific extra buttons are not provided by the Gamepad API and cannot be tested here.')}
            </div>
          </Panel>
          <div className="g-grid g-grid-2">
            <Panel title={t('Button-Zustände', 'Button states')} hint={`Mapping: ${activePad.mapping}`}>
              <div className="g-table-wrap g-scroll">
                <table className="g-table">
                  <thead><tr><th>#</th><th>{t('Taste', 'Button')}</th><th>{t('Status', 'State')}</th><th>{t('Wert', 'Value')}</th><th>{t('Anzahl', 'Count')}</th></tr></thead>
                  <tbody>
                    {Array.from({ length: Math.max(17, activePad.buttons.length) }, (_, i) => {
                      const b = activePad.buttons[i] ?? { pressed: false, value: 0 };
                      return (
                        <tr key={i}>
                          <td className="g-mono">{i}</td>
                          <td>{buttonLabel(i)}</td>
                          <td><Pill tone={b.pressed ? 'accent' : 'default'}>{b.pressed ? t('Gedrückt', 'Pressed') : t('Los', 'Released')}</Pill></td>
                          <td className="g-mono">{Math.round(b.value * 100)} %</td>
                          <td className="g-mono">{pressCounts[i] ?? 0}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div className="g-small g-muted" style={{ marginTop: 8 }}>
                {t('Nicht gedrückte Standardtasten sind nicht automatisch defekt – sie wurden nur noch nicht getestet.', 'Unpressed standard buttons are not automatically faulty – they simply have not been tested yet.')}
              </div>
            </Panel>
            <Panel title={t('Erkannte Auffälligkeiten', 'Detected anomalies')} hint={t('Dauereingaben > 2,5 s und gleichzeitig neu erkannte Eingaben.', 'Stuck inputs > 2.5 s and simultaneously newly detected inputs.')}>
              {buttonAnomalies.length === 0 ? (
                <EmptyState title={t('Keine Auffälligkeiten erkannt', 'No anomalies detected')} text={t('Halte eine Taste gedrückt oder drücke mehrere Tasten gleichzeitig.', 'Hold a button or press several buttons at once.')} />
              ) : (
                <div className="g-list g-scroll">
                  {buttonAnomalies.map((a) => (
                    <div key={a.key} className="g-list-row">
                      <Pill tone={a.kind === 'stuck' ? 'warn' : 'default'}>{a.kind === 'stuck' ? t('Dauereingabe', 'Stuck input') : t('Mehrfach neu', 'Multiple new')}</Pill>
                      <span style={{ flex: 1 }}>{a.buttons.map((b) => buttonLabel(b)).join(', ')}</span>
                      <span className="g-small g-muted">{formatLocalTime(a.at)}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="g-small g-muted" style={{ marginTop: 8 }}>
                {t('Hinweis: Gleichzeitige neue Eingaben können auch beabsichtigte Tastenkombinationen sein. Eine Aussage über „Geistereingaben“ oder nicht registrierte Eingaben ist ohne Roh-HID-Zugriff nur eingeschränkt möglich.', 'Note: simultaneous new inputs may be intended button combinations. Detecting ghost inputs or unregistered inputs is limited without raw HID access.')}
              </div>
            </Panel>
          </div>
        </>
      )}
    </>
  );

  const renderTriggers = () => {
    const l = activePad?.buttons[6] ?? { pressed: false, value: 0 };
    const r = activePad?.buttons[7] ?? { pressed: false, value: 0 };
    const lCorr = normalizeTrigger(l.value, activeProfile?.calibration.triggerLeft ?? defaultTriggerCalibration());
    const rCorr = normalizeTrigger(r.value, activeProfile?.calibration.triggerRight ?? defaultTriggerCalibration());
    const statsRow = (label: string, s: TriggerStats | undefined) => (
      <tr>
        <td>{label}</td>
        <td className="g-mono">{s ? `${Math.round(s.current * 100)} %` : '—'}</td>
        <td className="g-mono">{s ? `${Math.round(s.min * 100)}–${Math.round(s.max * 100)} %` : '—'}</td>
        <td className="g-mono">{s ? s.mean.toFixed(3) : '—'}</td>
        <td className="g-mono">{s ? s.stdDev.toFixed(3) : '—'}</td>
        <td className="g-mono">{s && s.releaseMs !== null ? `${Math.round(s.releaseMs)} ms` : '—'}</td>
        <td className="g-mono">{s?.activeChanges ?? '—'}</td>
      </tr>
    );
    return (
      <>
        {simulation && <SimBanner text={t('Simulationsmodus: Triggerwerte werden periodisch synthetisch erzeugt.', 'Simulation mode: trigger values are generated synthetically.')} />}
        <PageHead kicker="NERO CONTROL" title={t('Trigger-Test', 'Trigger test')} description={t('Live-Druckwerte, Hub, Rückstellung und links/rechts-Vergleich der analogen Trigger.', 'Live pressure values, range, release and left/right comparison of analog triggers.')} actions={<button type="button" className="g-btn sm" onClick={resetTriggerTest}><RotateCcw size={13} /> {t('Test zurücksetzen', 'Reset test')}</button>} />
        {!activePad ? (
          <EmptyState title={t('Kein Controller verbunden', 'No controller connected')} />
        ) : (
          <>
            <Panel title={t('Live-Trigger', 'Live triggers')} hint={`${activePad.name} · ${activeConnectionLabel(activePad)}`}>
              <div className="g-grid g-grid-2">
                <div className="g-col">
                  <TriggerBar label={t('Linker Trigger (Index 6)', 'Left trigger (index 6)')} value={l.value} deadzone={activeProfile?.calibration.triggerLeft.deadzone} simulated={activePad.simulated} corrected={lCorr} />
                  <Sparkline values={triggerTrace.left} color="#00FF00" height={70} label={t('Keine Messwerte', 'No samples')} />
                </div>
                <div className="g-col">
                  <TriggerBar label={t('Rechter Trigger (Index 7)', 'Right trigger (index 7)')} value={r.value} deadzone={activeProfile?.calibration.triggerRight.deadzone} simulated={activePad.simulated} corrected={rCorr} />
                  <Sparkline values={triggerTrace.right} color="#36E0FF" height={70} label={t('Keine Messwerte', 'No samples')} />
                </div>
              </div>
              <div className="g-grid g-grid-4" style={{ marginTop: 12 }}>
                <MetricCard label={t('Links korrigiert', 'Left corrected')} value={`${Math.round(lCorr * 100)} %`} tone="accent" sub={`${t('Deadzone', 'Deadzone')} ${Math.round((activeProfile?.calibration.triggerLeft.deadzone ?? 0) * 100)} %`} />
                <MetricCard label={t('Rechts korrigiert', 'Right corrected')} value={`${Math.round(rCorr * 100)} %`} tone="accent" sub={`${t('Deadzone', 'Deadzone')} ${Math.round((activeProfile?.calibration.triggerRight.deadzone ?? 0) * 100)} %`} />
                <MetricCard label={t('Differenz L/R', 'Difference L/R')} value={`${Math.round((l.value - r.value) * 100)} %`} sub={t('Rohwerte', 'Raw values')} />
                <MetricCard label={t('Rohwert L / R', 'Raw L / R')} value={`${Math.round(l.value * 100)} / ${Math.round(r.value * 100)} %`} />
              </div>
            </Panel>
            <div className="g-grid g-grid-2">
              <Panel title={t('Auswertung der laufenden Messung', 'Current measurement analysis')} hint={t('Seit Öffnen des Trigger-Tests bzw. Zurücksetzen.', 'Since opening the trigger test or resetting.')}>
                <div className="g-table-wrap">
                  <table className="g-table">
                    <thead><tr><th>{t('Trigger', 'Trigger')}</th><th>{t('Aktuell', 'Current')}</th><th>{t('Min–Max', 'Min–Max')}</th><th>Ø</th><th>StdAbw</th><th>{t('Rückstellung', 'Release')}</th><th>{t('Änderungen', 'Changes')}</th></tr></thead>
                    <tbody>{statsRow(t('Links', 'Left'), triggerStats?.left)}{statsRow(t('Rechts', 'Right'), triggerStats?.right)}</tbody>
                  </table>
                </div>
                <Notice tone="info">
                  {t(
                    'Die Gamepad-API liefert bereits normierte Triggerwerte (0–1, teils mit eingebauter Deadzone). Eine unabhängige ADC-Linearität ist damit nicht messbar. Ausgewertet werden Hub, Stabilität, Änderungen und die Zeit bis zur Rückkehr unter die Deadzone; „Rückstellung“ braucht einen Ausschlag ≥ 50 %.',
                    'The Gamepad API already delivers normalised trigger values (0–1, sometimes with built-in deadzone). Independent ADC linearity therefore cannot be measured. We evaluate range, stability, changes and time to fall below the deadzone; “release” requires a peak ≥ 50 %.',
                  )}
                </Notice>
              </Panel>
              <Panel title={t('Trigger-Kurven (Profil)', 'Trigger curves (profile)')}>
                {(['triggerLeft', 'triggerRight'] as const).map((side) => {
                  const cfg = activeProfile ? activeProfile.calibration[side] : defaultTriggerCalibration();
                  return (
                    <div key={side} className="nc-trigger-config">
                      <strong>{side === 'triggerLeft' ? t('Links', 'Left') : t('Rechts', 'Right')}</strong>
                      <div className="nc-form-grid">
                        <SliderField label={t('Deadzone', 'Deadzone')} value={cfg.deadzone} min={0} max={0.4} step={0.01} onChange={(v) => updateTrigger(side, { deadzone: v })} format={(v) => `${Math.round(v * 100)} %`} />
                        <label className="g-label nc-field">
                          <span>{t('Kurve', 'Curve')}</span>
                          <select className="g-select" value={cfg.curve} onChange={(e) => updateTrigger(side, { curve: e.target.value as TriggerCalibration['curve'] })}>
                            <option value="linear">{t('Linear', 'Linear')}</option>
                            <option value="exponential">{t('Exponentiell', 'Exponential')}</option>
                            <option value="smooth">{t('Weich', 'Smooth')}</option>
                          </select>
                        </label>
                        <SliderField label={t('Exponent', 'Exponent')} value={cfg.exponent} min={0.5} max={3} step={0.05} onChange={(v) => updateTrigger(side, { exponent: v })} format={(v) => v.toFixed(2)} />
                      </div>
                    </div>
                  );
                })}
              </Panel>
            </div>
          </>
        )}
      </>
    );
  };

  const renderVibration = () => {
    const sim = !!activePad?.simulated || simulation;
    return (
      <>
        {simulation && <SimBanner text={t('Simulationsmodus: Es ist kein realer Vibrationsmotor verfügbar.', 'Simulation mode: no real vibration motor is available.')} />}
        <PageHead
          kicker="NERO CONTROL"
          title={t('Vibrationstest', 'Vibration test')}
          description={t('Steuert linken (strong) und rechten (weak) Vibrationsmotor über die Gamepad-API, sofern der Controller dies unterstützt.', 'Drives left (strong) and right (weak) vibration motors through the Gamepad API when supported by the controller.')}
        />
        {(!activePad || sim) && <Notice tone="warn">{t('Kein realer Controller aktiv: Vibrationstest nicht verfügbar. Verbinde einen Controller und wähle ihn in der Übersicht aus.', 'No real controller active: vibration test unavailable. Connect a controller and select it in the overview.')}</Notice>}
        {activePad && !sim && vibAvailable === false && <Notice tone="warn">{t('Dieser Controller meldet keinen dual-rumble-Vibrationsaktor über die Gamepad-API.', 'This controller does not expose a dual-rumble vibration actuator through the Gamepad API.')}</Notice>}
        <div className="g-grid g-grid-2">
          <Panel title={t('Intensität und Dauer', 'Intensity and duration')}>
            <div className="g-col">
              <SliderField label={t('Linker Motor (strongMagnitude)', 'Left motor (strongMagnitude)')} value={vibLeft} min={0} max={1} step={0.05} onChange={setVibLeft} format={(v) => `${Math.round(v * 100)} %`} />
              <SliderField label={t('Rechter Motor (weakMagnitude)', 'Right motor (weakMagnitude)')} value={vibRight} min={0} max={1} step={0.05} onChange={setVibRight} format={(v) => `${Math.round(v * 100)} %`} />
              <SliderField label={t('Dauer', 'Duration')} value={vibDuration} min={100} max={2000} step={50} onChange={setVibDuration} format={(v) => `${v} ms`} />
              <div className="g-row">
                <button type="button" className="g-btn" disabled={vibBusy || !activePad || sim} onClick={() => void vibrate(vibLeft, 0, vibDuration)}>{t('Nur links', 'Left only')}</button>
                <button type="button" className="g-btn" disabled={vibBusy || !activePad || sim} onClick={() => void vibrate(0, vibRight, vibDuration)}>{t('Nur rechts', 'Right only')}</button>
                <button type="button" className="g-btn primary" disabled={vibBusy || !activePad || sim} onClick={() => void vibrate(vibLeft, vibRight, vibDuration)}>{t('Beide', 'Both')}</button>
                <button type="button" className="g-btn" disabled={vibBusy || !activePad || sim} onClick={() => void runVibrationSequence()}>{vibBusy ? t('Sequenz läuft …', 'Sequence running …') : t('Testsequenz', 'Test sequence')}</button>
                <button type="button" className="g-btn danger" disabled={!activePad || sim} onClick={() => void stopVibration()}><Square size={13} /> {t('Stopp', 'Stop')}</button>
              </div>
            </div>
          </Panel>
          <Panel title={t('Status', 'Status')}>
            <div className="g-col">
              <div className="g-row">
                <Pill tone={vibAvailable === true ? 'ok' : vibAvailable === false ? 'err' : 'default'}>
                  {vibAvailable === true ? t('Vibrationsaktor erkannt', 'Actuator detected') : vibAvailable === false ? t('Nicht unterstützt', 'Not supported') : t('Noch nicht geprüft', 'Not checked yet')}
                </Pill>
                {activePad && <Pill>{activePad.name}</Pill>}
              </div>
              <div className="g-notice tone-info">{vibStatus || t('Noch kein Test ausgeführt. Manche Controller unterstützen nur einfache Rumble-Effekte oder ignorieren weakMagnitude.', 'No test run yet. Some controllers only support simple rumble effects or ignore weakMagnitude.')}</div>
              <div className="g-small g-muted">
                {t('Vergleich der Motoren: Starte „Nur links“ und „Nur rechts“ mit gleicher Intensität und beobachte, welcher Motor spürbar reagiert. Eine objektive Vibrationsstärke kann die Gamepad-API nicht messen – nur der Befehl an den Controller wird bestätigt.', 'Motor comparison: run “Left only” and “Right only” at the same intensity and observe which motor reacts. The Gamepad API cannot measure objective vibration strength – it only confirms the command to the controller.')}
              </div>
            </div>
          </Panel>
        </div>
      </>
    );
  };

  const renderGyro = () => {
    const simGyro = simulation || !!activePad?.simulated;
    const gyro = simGyro
      ? {
          gx: 12 * Math.sin(Date.now() / 900),
          gy: 8 * Math.cos(Date.now() / 1100),
          gz: 5 * Math.sin(Date.now() / 1300),
          ax: 0.04 * Math.sin(Date.now() / 700),
          ay: 0.03 * Math.cos(Date.now() / 800),
          az: 0.98,
        }
      : null;
    return (
      <>
        {simGyro && <SimBanner text={t('Simulationsmodus: Diese Sensorwerte sind synthetisch erzeugt und keine echten Gyroskop-/Beschleunigungsdaten.', 'Simulation mode: these sensor values are synthetic and not real gyroscope/accelerometer data.')} />}
        <PageHead kicker="NERO CONTROL" title={t('Gyroskop und Bewegungssensoren', 'Gyroscope and motion sensors')} description={t('Sensoren werden nur angezeigt, wenn die Plattform sie tatsächlich bereitstellt. Die Gamepad-API unter Windows liefert keine Gyro-/Accel-Daten.', 'Sensors are shown only when the platform actually provides them. The Gamepad API on Windows does not expose gyro/accel data.')} />
        {simGyro && gyro ? (
          <Panel title={t('Simulierte Sensoren (nur Demo)', 'Simulated sensors (demo only)')}>
            <div className="g-grid g-grid-3">
              <MetricCard label="Gyro X / Y / Z" value={`${gyro.gx.toFixed(1)} / ${gyro.gy.toFixed(1)} / ${gyro.gz.toFixed(1)}`} unit="°/s" tone="warn" sub={t('synthetisch', 'synthetic')} />
              <MetricCard label="Accel X / Y / Z" value={`${gyro.ax.toFixed(2)} / ${gyro.ay.toFixed(2)} / ${gyro.az.toFixed(2)}`} unit="g" tone="warn" sub={t('synthetisch', 'synthetic')} />
              <MetricCard label={t('Stabilität', 'Stability')} value={t('nicht bewertbar', 'not assessable')} sub={t('Simulation', 'Simulation')} />
            </div>
          </Panel>
        ) : (
          <Panel title={t('Sensorverfügbarkeit', 'Sensor availability')}>
            <Notice tone="warn">
              {t(
                'Nicht verfügbar: Die Chromium-Gamepad-API unter Windows stellt keine Gyroskop-, Beschleunigungs- oder Bewegungssensordaten bereit – unabhängig davon, ob ein DualSense, DualShock 4 oder Switch-Controller diese Sensoren besitzt. Auch die Gamepad-ID nennt keine Sensorfähigkeiten. Deshalb werden hier keine erfundenen Werte angezeigt, und Kalibrierung, Stabilitätstest oder Sensordrift können nicht angeboten werden.',
                'Not available: the Chromium Gamepad API on Windows does not expose gyroscope, accelerometer or motion sensor data – regardless of whether a DualSense, DualShock 4 or Switch controller has these sensors. The gamepad ID also does not list sensor capabilities. No invented values are shown here, and calibration, stability test or sensor drift cannot be offered.',
              )}
            </Notice>
            <div className="g-small g-muted" style={{ marginTop: 10 }}>
              {t(
                'Für echte Sensordaten wäre ein herstellerspezifischer HID-Zugriff (z. B. WebHID mit DualSense/HID-Berichten) oder eine native Bibliothek nötig. Das ist in NeroControl 1.1.0 nicht implementiert; der Simulationsmodus zeigt klar gekennzeichnete synthetische Demo-Werte.',
                'Real sensor data would require vendor-specific HID access (e.g. WebHID with DualSense/HID reports) or a native library. This is not implemented in NeroControl 1.1.0; simulation mode shows clearly labelled synthetic demo values.',
              )}
            </div>
          </Panel>
        )}
      </>
    );
  };

  const renderLatency = () => (
    <>
      <PageHead kicker="NERO CONTROL" title={t('Latenz- und Reaktionsanalyse', 'Latency and response analysis')} description={t('Misst ausschließlich den Software-Pfad: Abstände zwischen Animationsframes, in denen NeroControl Eingaben abfragt.', 'Measures only the software path: intervals between animation frames in which NeroControl polls input.')} />
      <Notice tone="warn">
        {t(
          'Die vollständige physische Eingabelatenz (USB-/Bluetooth-Polling, Controller-Firmware, Display, Spiel-Engine) ist mit der Gamepad-API nicht messbar. Angegeben wird der Software-Abtast-/Frame-Abstand in NeroControl. Höhere Werte können auch von Systemlast oder Hintergrundaufgaben stammen.',
          'Full physical input latency (USB/Bluetooth polling, controller firmware, display, game engine) cannot be measured with the Gamepad API. This reports the software polling/frame interval in NeroControl. Higher values may also come from system load or background tasks.',
        )}
      </Notice>
      <Panel
        title={t('Software-Intervalltest (5 Sekunden)', 'Software interval test (5 seconds)')}
        hint={`${t('Aktiver Controller', 'Active controller')}: ${activePad?.name || '—'}${activePad ? ` · ${activeConnectionLabel(activePad)}` : ''}`}
        actions={<button type="button" className="g-btn primary" onClick={startLatencyTest} disabled={latencyRunning}><Timer size={14} /> {latencyRunning ? t('Messung läuft …', 'Measurement running …') : t('Test starten', 'Start test')}</button>}
      >
        {latencySummary ? (
          <>
            <div className="g-grid g-grid-4">
              <MetricCard label={t('Durchschnitt', 'Average')} value={latencySummary.avg.toFixed(2)} unit="ms" tone="accent" sub={`${latencySummary.count} ${t('Frames', 'frames')}`} />
              <MetricCard label={t('Minimum / Maximum', 'Minimum / maximum')} value={`${latencySummary.min.toFixed(2)} / ${latencySummary.max.toFixed(2)}`} unit="ms" />
              <MetricCard label={t('Standardabweichung', 'Standard deviation')} value={latencySummary.stdDev.toFixed(2)} unit="ms" sub={`P95 ${latencySummary.p95.toFixed(2)} ms · P99 ${latencySummary.p99.toFixed(2)} ms`} />
              <MetricCard label={t('Frames > 25 ms', 'Frames > 25 ms')} value={latencySummary.dropped} tone={latencySummary.dropped > 0 ? 'warn' : 'ok'} sub={t('mögliche Aussetzer/Hänger', 'possible gaps/stutters')} />
            </div>
            {latencyTrace.length > 1 && (
              <div style={{ marginTop: 12 }}>
                <Sparkline values={latencyTrace} height={80} color="#36E0FF" label={t('Frame-Verlauf', 'Frame trace')} />
              </div>
            )}
            <div className="g-small g-muted" style={{ marginTop: 8 }}>
              {t('USB-/Bluetooth-Vergleich: Teste einmal per USB und einmal per Bluetooth (falls unterstützt). Gespeicherte Werte kannst du im Verlauf und im Diagnosebericht vergleichen. Die Verbindungsart wird nur aus der Geräte-ID abgeleitet und kann ungenau sein.', 'USB/Bluetooth comparison: test once via USB and once via Bluetooth (if supported). Compare saved results in history and diagnostics. Connection type is inferred from the device ID only and may be inaccurate.')}
            </div>
          </>
        ) : (
          <EmptyState title={t('Noch keine Messung', 'No measurement yet')} text={t('Starte den Test und bewege währenddessen Maus/Controller, um den Softwarepfad unter Last zu sehen.', 'Start the test and move mouse/controller to observe the software path under load.')} />
        )}
      </Panel>
      <Panel title={t('Was wurde nicht gemessen?', 'What was not measured?')}>
        <div className="g-kv g-small">
          <dt>{t('Gemessen', 'Measured')}</dt><dd>{t('Zeitabstände zwischen requestAnimationFrame-Aufrufen (Software-Abtastung in NeroControl).', 'Time intervals between requestAnimationFrame calls (software polling in NeroControl).')}</dd>
          <dt>{t('Nicht messbar', 'Not measurable')}</dt><dd>{t('Physische Eingabelatenz, Controller-Funklatenz, USB-Pollingrate des Controllers, Renderlatenz von Spielen, Display-Latenz.', 'Physical input latency, controller wireless latency, controller USB polling rate, game render latency, display latency.')}</dd>
          <dt>{t('Bedingungen', 'Conditions')}</dt><dd>{t('Gemessen mit ~60 Hz Bildwiederholung im Vordergrund; andere Fenster oder Energiesparmodi beeinflussen das Ergebnis. Keine Aussage über Spiel-Latenz.', 'Measured at ~60 Hz foreground refresh; other windows or power-saving modes influence the result. No claim about in-game latency.')}</dd>
        </div>
      </Panel>
    </>
  );

  const renderProfiles = () => (
    <>
      <PageHead
        kicker="NERO CONTROL"
        title={t('Controller-Profile', 'Controller profiles')}
        description={t('Deadzones, Kurven, Trigger und Vibrationswerte je Profil. Profile werden lokal gespeichert und können exportiert/importiert werden.', 'Deadzones, curves, triggers and vibration values per profile. Profiles are stored locally and can be exported/imported.')}
        actions={
          <>
            <button type="button" className="g-btn sm" onClick={createProfile}><Plus size={13} /> {t('Neues Profil', 'New profile')}</button>
            <button type="button" className="g-btn sm" onClick={() => void importProfiles()}><Upload size={13} /> {t('Importieren', 'Import')}</button>
            <button type="button" className="g-btn sm" onClick={() => void exportAllProfiles()}><Download size={13} /> {t('Alle exportieren', 'Export all')}</button>
          </>
        }
      />
      <div className="g-grid nc-profile-layout">
        <Panel title={t('Profile', 'Profiles')} hint={`${profiles.length} ${t('Profile gespeichert', 'profiles stored')}`}>
          <div className="g-list g-scroll" style={{ maxHeight: 460 }}>
            {profiles.map((p) => (
              <div key={p.id} className={`g-list-row ${p.id === activeProfile?.id ? 'selected' : ''}`}>
                <button type="button" className="nc-profile-select" onClick={() => applyActiveProfile(p.id)} title={t('Profil aktivieren', 'Activate profile')}>
                  <strong>{p.name}</strong>
                  <span className="g-small g-muted">
                    {p.builtin ? t('Standard', 'Built-in') : t('Eigenes', 'Custom')} · {t('Deadzone', 'Deadzone')} L {(p.calibration.left.innerDeadzoneX * 100).toFixed(0)} % / R {(p.calibration.right.innerDeadzoneX * 100).toFixed(0)} %
                  </span>
                </button>
                <div className="g-row" style={{ gap: 4 }}>
                  {p.id === activeProfile?.id && <Pill tone="accent">{t('Aktiv', 'Active')}</Pill>}
                  <button type="button" className="g-btn sm ghost" title={t('Duplizieren', 'Duplicate')} onClick={() => duplicateProfile(p)}><Copy size={12} /></button>
                  <button type="button" className="g-btn sm ghost" title={t('Exportieren', 'Export')} onClick={() => { applyActiveProfile(p.id); void exportActiveProfile(); }}><Download size={12} /></button>
                  {!p.builtin && <button type="button" className="g-btn sm danger" title={t('Löschen', 'Delete')} onClick={() => deleteProfile(p.id)}><Trash2 size={12} /></button>}
                </div>
              </div>
            ))}
          </div>
        </Panel>
        <Panel
          title={t('Aktives Profil bearbeiten', 'Edit active profile')}
          hint={activeProfile ? `${activeProfile.name}${activeProfile.builtin ? ` (${t('Standardprofil', 'built-in')})` : ''}` : undefined}
          actions={activeProfile && (
            <>
              <button type="button" className="g-btn sm" onClick={() => void exportActiveProfile()}><Download size={13} /> {t('Exportieren', 'Export')}</button>
              <button type="button" className="g-btn sm ghost" onClick={() => setProfileJsonOpen(true)}><FileJson size={13} /> JSON</button>
            </>
          )}
        >
          {activeProfile && (
            <div className="g-col">
              <label className="g-label nc-field">
                <span>{t('Profilname', 'Profile name')}</span>
                <input className="g-input" value={activeProfile.name} onChange={(e) => patchActiveProfile({ name: e.target.value.slice(0, 80) })} />
              </label>
              <label className="g-label nc-field">
                <span>{t('Spielprozesse (Komma-getrennt, z. B. gta5.exe, cs2.exe)', 'Game processes (comma separated, e.g. gta5.exe, cs2.exe)')}</span>
                <input className="g-input" value={activeProfile.gameProcesses.join(', ')} placeholder="game.exe, another.exe" onChange={(e) => patchActiveProfile({ gameProcesses: e.target.value.split(',').map((s) => s.trim().replace(/\.exe$/i, '')).filter(Boolean).slice(0, 30) })} />
              </label>
              <div className="g-grid g-grid-2">
                <div className="g-col">
                  <strong>{t('Kalibrierung links', 'Left calibration')}</strong>
                  <dl className="g-kv g-small">
                    <dt>Deadzone X / Y</dt><dd className="g-mono">{Math.round(activeProfile.calibration.left.innerDeadzoneX * 100)} % / {Math.round(activeProfile.calibration.left.innerDeadzoneY * 100)} %</dd>
                    <dt>{t('Äußere Deadzone', 'Outer deadzone')}</dt><dd className="g-mono">{Math.round(activeProfile.calibration.left.outerDeadzone * 100)} %</dd>
                    <dt>{t('Kurve', 'Curve')}</dt><dd>{activeProfile.calibration.left.curve} {activeProfile.calibration.left.curve === 'exponential' ? `· ^${activeProfile.calibration.left.exponent}` : ''}</dd>
                    <dt>Anti-Deadzone</dt><dd className="g-mono">{Math.round(activeProfile.calibration.left.antiDeadzone * 100)} %</dd>
                    <dt>{t('Mittelpunkt X / Y', 'Center X / Y')}</dt><dd className="g-mono">{activeProfile.calibration.left.centerOffsetX.toFixed(3)} / {activeProfile.calibration.left.centerOffsetY.toFixed(3)}</dd>
                    <dt>{t('Dynamische Deadzone', 'Dynamic deadzone')}</dt><dd>{activeProfile.calibration.left.dynamicDeadzone ? `${t('aktiv', 'active')} (+${Math.round(activeProfile.calibration.left.dynamicDeadzoneMax * 100)} %)` : t('aus', 'off')} · RMS {activeProfile.calibration.left.noiseEstimate.toFixed(4)}</dd>
                    <dt>Trigger-DZ</dt><dd className="g-mono">{Math.round(activeProfile.calibration.triggerLeft.deadzone * 100)} %</dd>
                  </dl>
                </div>
                <div className="g-col">
                  <strong>{t('Kalibrierung rechts', 'Right calibration')}</strong>
                  <dl className="g-kv g-small">
                    <dt>Deadzone X / Y</dt><dd className="g-mono">{Math.round(activeProfile.calibration.right.innerDeadzoneX * 100)} % / {Math.round(activeProfile.calibration.right.innerDeadzoneY * 100)} %</dd>
                    <dt>{t('Äußere Deadzone', 'Outer deadzone')}</dt><dd className="g-mono">{Math.round(activeProfile.calibration.right.outerDeadzone * 100)} %</dd>
                    <dt>{t('Kurve', 'Curve')}</dt><dd>{activeProfile.calibration.right.curve} {activeProfile.calibration.right.curve === 'exponential' ? `· ^${activeProfile.calibration.right.exponent}` : ''}</dd>
                    <dt>Anti-Deadzone</dt><dd className="g-mono">{Math.round(activeProfile.calibration.right.antiDeadzone * 100)} %</dd>
                    <dt>{t('Mittelpunkt X / Y', 'Center X / Y')}</dt><dd className="g-mono">{activeProfile.calibration.right.centerOffsetX.toFixed(3)} / {activeProfile.calibration.right.centerOffsetY.toFixed(3)}</dd>
                    <dt>{t('Dynamische Deadzone', 'Dynamic deadzone')}</dt><dd>{activeProfile.calibration.right.dynamicDeadzone ? `${t('aktiv', 'active')} (+${Math.round(activeProfile.calibration.right.dynamicDeadzoneMax * 100)} %)` : t('aus', 'off')} · RMS {activeProfile.calibration.right.noiseEstimate.toFixed(4)}</dd>
                    <dt>Trigger-DZ</dt><dd className="g-mono">{Math.round(activeProfile.calibration.triggerRight.deadzone * 100)} %</dd>
                  </dl>
                </div>
              </div>
              <div className="g-grid g-grid-2">
                <CurvePreview cfg={activeProfile.calibration.left} label={`${t('Kurve links', 'Left curve')} · ${activeProfile.calibration.left.curve}${activeProfile.calibration.left.curve === 'exponential' ? ` ^${activeProfile.calibration.left.exponent}` : ''}`} />
                <CurvePreview cfg={activeProfile.calibration.right} color="#36E0FF" label={`${t('Kurve rechts', 'Right curve')} · ${activeProfile.calibration.right.curve}${activeProfile.calibration.right.curve === 'exponential' ? ` ^${activeProfile.calibration.right.exponent}` : ''}`} />
              </div>
              <div className="g-row">
                <button type="button" className="g-btn sm" onClick={() => setSection('calibration')}><SlidersHorizontal size={13} /> {t('Kalibrierung bearbeiten', 'Edit calibration')}</button>
                <button type="button" className="g-btn sm" onClick={resetActiveProfileCalibration}><RotateCcw size={13} /> {t('Kalibrierung zurücksetzen', 'Reset calibration')}</button>
              </div>
              <div className="g-grid g-grid-3">
                <SliderField label={t('Vibration links', 'Vibration left')} value={activeProfile.vibration.left} min={0} max={1} step={0.05} onChange={(v) => patchActiveProfile({ vibration: { ...activeProfile.vibration, left: v } })} format={(v) => `${Math.round(v * 100)} %`} />
                <SliderField label={t('Vibration rechts', 'Vibration right')} value={activeProfile.vibration.right} min={0} max={1} step={0.05} onChange={(v) => patchActiveProfile({ vibration: { ...activeProfile.vibration, right: v } })} format={(v) => `${Math.round(v * 100)} %`} />
                <SliderField label={t('Vibrationsdauer', 'Vibration duration')} value={activeProfile.vibration.durationMs} min={50} max={1500} step={50} onChange={(v) => patchActiveProfile({ vibration: { ...activeProfile.vibration, durationMs: v } })} format={(v) => `${v} ms`} />
              </div>
              <div className="g-small g-muted">
                {t('Hinweis: Stick-Korrekturen (Mittelpunkt, Deadzone, Kurven, Trigger) wirken auf die Vorschau und bei aktivem virtuellem Controller auf die Ausgabe an Spiele. Die Button-Belegung ist nur Profil-Metadatum (Standardbelegung der Gamepad-API); eine Umbelegung ist nicht enthalten. Die automatische Profilaktivierung reagiert nur auf Prozessnamen und greift nicht in Spiele ein.', 'Note: stick corrections (center, deadzone, curves, triggers) apply to the preview and, with the virtual controller active, to the output sent to games. Button mapping is profile metadata only (standard Gamepad API mapping); remapping is not included. Automatic profile activation only reacts to process names and does not modify games.')}
              </div>
            </div>
          )}
        </Panel>
      </div>
      <Modal title={t('Profil als JSON', 'Profile as JSON')} onClose={() => setProfileJsonOpen(false)} wide>
        <pre className="g-code">{activeProfile ? JSON.stringify(activeProfile, null, 2) : ''}</pre>
      </Modal>
    </>
  );

  const renderIntegration = () => (
    <>
      <PageHead
        kicker="NERO CONTROL"
        title={t('Spielintegration', 'Game integration')}
        description={t('Ordnet Profilen Spielprozesse zu. Bei laufendem Spielprozess wird das passende Profil automatisch aktiviert und beim Beenden das vorherige Profil wiederhergestellt. Bei aktivem virtuellem Controller nutzt die Ausgabe sofort das aktive Profil.', 'Assigns game processes to profiles. When a configured game process runs, the matching profile is activated automatically and the previous profile is restored on exit. With the virtual controller active, the output uses the active profile immediately.')}
        actions={
          <>
            <button type="button" className={`g-btn ${autoSwitch ? 'active' : ''}`} onClick={() => setAutoSwitch((v) => !v)}><RefreshCw size={14} /> {autoSwitch ? t('Automatik aktiv', 'Automation on') : t('Automatik aus', 'Automation off')}</button>
            <button type="button" className="g-btn" onClick={() => void checkProcesses()}><RefreshCw size={14} /> {t('Jetzt prüfen', 'Check now')}</button>
          </>
        }
      />
      <Notice tone="info">
        {t(
          'NeroControl liest nur Prozessnamen (tasklist) und wechselt lokale Profile. Es wird kein Prozessspeicher gelesen, kein Spiel verändert und kein Anti-Cheat-System umgangen. Die Prüfung erfolgt alle 3 Sekunden. Die Korrektur wird nur über den virtuellen Controller ausgegeben, wenn dieser aktiv ist.',
          'NeroControl only reads process names (tasklist) and switches local profiles. It does not read process memory, modify games or bypass anti-cheat systems. Polling runs every 3 seconds. The correction is only output through the virtual controller when it is active.',
        )}
      </Notice>
      <div className="g-grid g-grid-4">
        <MetricCard label={t('Aktives Profil', 'Active profile')} value={<span style={{ fontSize: 18 }}>{activeProfile?.name || '—'}</span>} tone="accent" />
        <MetricCard label={t('Automatisch erkannt', 'Auto-detected')} value={<span style={{ fontSize: 18 }}>{autoGameName || '—'}</span>} sub={autoGameName ? t('Spiel läuft', 'game running') : t('kein zugeordnetes Spiel läuft', 'no assigned game running')} />
        <MetricCard label={t('Laufende Prozesse', 'Running processes')} value={runningProcesses.length} sub={t('aus tasklist (Namen)', 'from tasklist (names)')} />
        <MetricCard label={t('Zugeordnete Profile', 'Assigned profiles')} value={profiles.filter((p) => p.gameProcesses.length > 0).length} sub={`${profiles.length} ${t('Profile insgesamt', 'profiles total')}`} />
      </div>
      <div className="g-grid g-grid-2">
        <Panel title={t('Profilzuordnungen', 'Profile assignments')} actions={<button type="button" className="g-btn sm" onClick={() => setSection('profiles')}><Save size={13} /> {t('Profile bearbeiten', 'Edit profiles')}</button>}>
          <div className="g-table-wrap">
            <table className="g-table">
              <thead><tr><th>{t('Profil', 'Profile')}</th><th>{t('Prozesse', 'Processes')}</th><th>{t('Status', 'Status')}</th></tr></thead>
              <tbody>
                {profiles.map((p) => (
                  <tr key={p.id}>
                    <td>{p.name} {p.builtin && <span className="g-muted g-small">({t('Standard', 'built-in')})</span>}</td>
                    <td className="g-mono g-small">{p.gameProcesses.length ? p.gameProcesses.join(', ') : '—'}</td>
                    <td>{p.id === activeProfile?.id ? <Pill tone="accent">{t('Aktiv', 'Active')}</Pill> : p.gameProcesses.some((g) => runningProcesses.includes(g.toLowerCase())) ? <Pill tone="ok">{t('Prozess läuft', 'Process running')}</Pill> : <Pill>{t('inaktiv', 'inactive')}</Pill>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="g-small g-muted" style={{ marginTop: 8 }}>
            {t('Prozessnamen ohne .exe eintragen (z. B. „cs2“ für cs2.exe). Die Zuordnung bearbeitest du im Reiter „Profile“ beim aktiven Profil.', 'Enter process names without .exe (e.g. “cs2” for cs2.exe). Edit assignments in the “Profiles” tab for the active profile.')}
          </div>
        </Panel>
        <Panel title={t('Ereignisprotokoll', 'Event log')} hint={t('Automatische Profilwechsel dieser Sitzung.', 'Automatic profile switches in this session.')}>
          {integrationLog.length === 0 ? (
            <EmptyState title={t('Noch keine automatischen Wechsel', 'No automatic switches yet')} text={t('Starte ein Spiel, dessen Prozessname einem Profil zugeordnet ist.', 'Start a game whose process name is assigned to a profile.')} />
          ) : (
            <div className="g-list g-scroll">
              {integrationLog.map((e, i) => (
                <div key={`${e.at}-${i}`} className="g-list-row">
                  <span style={{ flex: 1, fontSize: 12 }}>{t(e.de, e.en)}</span>
                  <span className="g-small g-muted">{formatLocalTime(e.at)}</span>
                </div>
              ))}
            </div>
          )}
          {autoGameName && <Notice tone="ok">{t(`Aktives Spielprofil: ${autoGameName}`, `Active game profile: ${autoGameName}`)}</Notice>}
        </Panel>
      </div>
    </>
  );

  const renderHistory = (asSettings = false) => (
    <>
      <PageHead
        kicker="NERO CONTROL"
        title={asSettings ? t('Einstellungen', 'Settings') : t('Verlauf, Diagnose und Firmware', 'History, diagnostics and firmware')}
        description={asSettings ? t('Allgemeine Einstellungen, Sicherheit, Diagnose, Verlauf und Geräteinformationen.', 'General settings, safety, diagnostics, history and device information.') : t('Lokale Testergebnisse, Supportbericht und Geräteinformationen.', 'Local test results, support report and device information.')}
        actions={
          <>
            <button type="button" className="g-btn" onClick={() => void exportDiagnostics()} disabled={busy === 'diag'}><Download size={14} /> {t('Diagnose exportieren', 'Export diagnostics')}</button>
            <button type="button" className="g-btn ghost" onClick={() => setSection('profiles')}><Save size={14} /> {t('Profile', 'Profiles')}</button>
          </>
        }
      />
      {asSettings && (
        <div className="g-grid g-grid-2">
          <Panel title={t('Allgemein', 'General')} hint={t('Sprache und Design werden in der Seitenleiste umgeschaltet.', 'Language and theme are switched in the sidebar.')}>
            <div className="g-col">
              <div className="g-row g-between">
                <div>
                  <strong>{t('Spielintegration (Auto-Aktivierung)', 'Game integration (auto activation)')}</strong>
                  <div className="g-small g-muted">{t('Profil automatisch aktivieren, wenn ein zugeordneter Spielprozess läuft.', 'Automatically activate a profile when an assigned game process runs.')}</div>
                </div>
                <button type="button" className={`g-btn sm ${autoSwitch ? 'active' : ''}`} onClick={() => setAutoSwitch((v) => !v)}>
                  {autoSwitch ? t('Aktiv', 'On') : t('Aus', 'Off')}
                </button>
              </div>
              <div className="g-row g-between">
                <div>
                  <strong>{t('Simulationsmodus', 'Simulation mode')}</strong>
                  <div className="g-small g-muted">{t('Synthetische, klar gekennzeichnete Stickdaten ohne Gerät.', 'Synthetic, clearly labelled stick data without a device.')}</div>
                </div>
                <button type="button" className={`g-btn sm ${simulation ? 'active' : ''}`} onClick={toggleSimulation}>
                  {simulation ? t('Aktiv', 'On') : t('Aus', 'Off')}
                </button>
              </div>
              <dl className="g-kv g-small">
                <dt>{t('Version', 'Version')}</dt><dd>NeroControl {APP_VERSION}</dd>
                <dt>{t('System', 'System')}</dt><dd>{host.isDesktop ? 'Windows (Desktop)' : 'Browser / Android'}</dd>
                <dt>{t('Virtueller Controller', 'Virtual controller')}</dt><dd>{vcStatus?.active ? t('aktiv', 'active') : t('inaktiv', 'inactive')}</dd>
                <dt>{t('Kalibrierungsprofile', 'Calibration profiles')}</dt><dd>{profiles.length}</dd>
              </dl>
            </div>
          </Panel>
          <Panel title={t('Sicherheit', 'Safety')}>
            <div className="g-col g-small">
              <div className="g-row"><ShieldCheck size={14} /> {t('Keine automatische Treiberinstallation, keine Adminrechte nötig.', 'No automatic driver installation, no admin rights needed.')}</div>
              <div className="g-row"><ShieldCheck size={14} /> {t('Keine Anti-Cheat-Umgehung, keine versteckten Eingabefilter.', 'No anti-cheat bypass, no hidden input filters.')}</div>
              <div className="g-row"><ShieldAlert size={14} /> {t('Not-Aus für den virtuellen Controller: Strg+Alt+F12 oder Button im Bereich „Virtueller Controller“.', 'Emergency stop for the virtual controller: Ctrl+Alt+F12 or button in the “Virtual controller” section.')}</div>
              <div className="g-row"><ShieldAlert size={14} /> {t('Bei Absturz wird der virtuelle Controller automatisch entfernt; Originaleingabe bleibt aktiv.', 'On crash the virtual controller is removed automatically; original input stays active.')}</div>
              <div className="g-row"><button type="button" className="g-btn sm" onClick={() => setSection('virtual')}><Cpu size={13} /> {t('Treiberstatus anzeigen', 'Show driver status')}</button></div>
            </div>
          </Panel>
        </div>
      )}
      <div className="g-grid g-grid-2">
        <Panel title={t('Gespeicherte Testergebnisse', 'Saved test results')} hint={`${history.length} ${t('Einträge (max. 80)', 'entries (max 80)')}`} actions={history.length > 0 ? <button type="button" className="g-btn sm" onClick={() => { setHistory([]); void saveJsonSetting(HISTORY_KEY, []); }}><Trash2 size={13} /> {t('Leeren', 'Clear')}</button> : undefined}>
          {history.length === 0 ? (
            <EmptyState title={t('Noch keine Tests gespeichert', 'No tests saved yet')} text={t('Führe Drift-, Rückkehr- oder Latenztests aus.', 'Run drift, return or latency tests.')} />
          ) : (
            <div className="g-list g-scroll" style={{ maxHeight: 420 }}>
              {history.map((h) => (
                <div key={h.id} className="g-list-row">
                  <Pill tone={h.kind === 'drift' ? 'accent' : h.kind === 'return' ? 'default' : h.kind === 'calibration' ? 'ok' : h.kind === 'range' ? 'warn' : 'ok'}>
                    {h.kind === 'drift'
                      ? t('Drift', 'Drift')
                      : h.kind === 'return'
                        ? t('Rückkehr', 'Return')
                        : h.kind === 'calibration'
                          ? t('Kalibrierung', 'Calibration')
                          : h.kind === 'range'
                            ? t('Bewegung', 'Range')
                            : t('Latenz', 'Latency')}
                  </Pill>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12 }}>{t(h.summaryDe, h.summaryEn)}</div>
                    <div className="g-small g-muted">{formatLocalTime(h.at)} · {h.model} {h.simulated && <span className="nc-sim-chip">SIMULATION</span>}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
        <div className="g-col">
          <Panel title={t('Firmware und Hardware-Kalibrierung', 'Firmware and hardware calibration')}>
            <div className="g-col">
              <Pill tone="warn">{t('Nicht verfügbar über Gamepad-API', 'Not available through Gamepad API')}</Pill>
              <div className="g-small g-muted">
                {t(
                  'Die Gamepad-API liefert weder Firmwareversion noch vom Gerät gespeicherte Kalibrierdaten. NeroControl zeigt deshalb keine erfundenen Firmwareinformationen an und bietet keine Firmwareupdates an – Updates ausschließlich über offizielle Herstellerwerkzeuge.',
                  'The Gamepad API provides neither firmware version nor device-stored calibration data. NeroControl therefore shows no invented firmware information and offers no firmware updates – use official vendor tools only.',
                )}
              </div>
              <dl className="g-kv g-small">
                <dt>{t('Grundlage', 'Source')}</dt><dd>{t('PnP-Geräteabfrage (Name, Hersteller, Klasse, Status) und Gamepad-API (Achsen, Buttons, Mapping).', 'PnP device query (name, manufacturer, class, status) and Gamepad API (axes, buttons, mapping).')}</dd>
                <dt>{t('Kalibrierung', 'Calibration')}</dt><dd>{t('Nur Softwarekorrektur in NeroControl-Profilen.', 'Software correction in NeroControl profiles only.')}</dd>
              </dl>
            </div>
          </Panel>
          <Panel title={t('Geräteinfo (PnP)', 'Device info (PnP)')}>
            {pnp && pnp.devices.length > 0 ? (
              <div className="g-table-wrap g-scroll" style={{ maxHeight: 220 }}>
                <table className="g-table">
                  <thead><tr><th>{t('Name', 'Name')}</th><th>{t('Klasse', 'Class')}</th><th>{t('Service', 'Service')}</th></tr></thead>
                  <tbody>{pnp.devices.map((d, i) => <tr key={`${d.instanceId || d.name}-${i}`}><td>{d.name}</td><td>{d.pnpClass || '—'}</td><td className="g-mono g-small">{d.service || '—'}</td></tr>)}</tbody>
                </table>
              </div>
            ) : (
              <EmptyState title={t('Keine PnP-Gerätedaten geladen', 'No PnP device data loaded')} text={t('In der Übersicht „PnP-Geräte neu laden“ ausführen.', 'Run “Reload PnP devices” in the overview.')} />
            )}
          </Panel>
        </div>
      </div>
    </>
  );

  const renderVirtual = () => {
    const drv = driverInfo;
    const vc = vcStatus;
    return (
      <>
        {simulation && (
          <SimBanner text={t(
            'Simulationsmodus: Der simulierte Controller kann als Quelle für den virtuellen Controller dienen. Die Ausgabe am virtuellen Gerät ist real, die Eingabewerte sind synthetisch.',
            'Simulation mode: the simulated controller can act as the source for the virtual controller. The output on the virtual device is real, the input values are synthetic.',
          )} />
        )}
        <PageHead
          kicker="NERO CONTROL"
          title={t('Virtueller Controller', 'Virtual controller')}
          description={t(
            'Systemweite Stick-Drift-Korrektur: Der Originalcontroller wird gelesen, das aktive Profil rechnet die Eingaben um, ein virtueller Xbox-360-Controller gibt sie an Spiele aus.',
            'System-wide stick drift correction: the original controller is read, the active profile transforms the input, and a virtual Xbox 360 controller outputs it to games.',
          )}
          actions={
            <>
              <button type="button" className="g-btn" disabled={driverLoading} onClick={() => { void loadDriverInfo(true); void refreshVcStatus(); }}>
                <RefreshCw size={14} className={driverLoading ? 'n-spin' : ''} /> {t('Status aktualisieren', 'Refresh status')}
              </button>
              <button type="button" className="g-btn" onClick={() => { void loadDriverInfo(true); void refreshVcStatus(); }}>
                <Cpu size={14} /> {t('Treiberstatus', 'Driver status')}
              </button>
            </>
          }
        />
        <Notice tone="warn">
          {t(
            'NeroControl installiert keinen Treiber und benötigt keine Adminrechte. Voraussetzung ist der bereits installierte, signierte ViGEmBus-Treiber. Es gibt keine Anti-Cheat-Umgehung, keine versteckten Eingabefilter und keine Änderungen an Spielen.',
            'NeroControl does not install a driver and needs no admin rights. Prerequisite is the already installed, signed ViGEmBus driver. There is no anti-cheat bypass, no hidden input filter and no modification of games.',
          )}
        </Notice>
        <div className="g-grid g-grid-3">
          <Panel title={t('ViGEmBus-Treiber', 'ViGEmBus driver')} actions={<Pill tone={drv?.vigem.installed ? (drv.vigem.running ? 'ok' : 'warn') : 'err'}>{drv?.vigem.installed ? (drv.vigem.running ? t('Aktiv', 'Active') : t('Nicht aktiv', 'Not running')) : t('Nicht installiert', 'Not installed')}</Pill>}>
            {drv ? (
              <div className="g-col">
                <dl className="g-kv g-small">
                  <dt>{t('Version', 'Version')}</dt><dd className="g-mono">{drv.vigem.version || '—'}</dd>
                  <dt>{t('Dienst', 'Service')}</dt><dd className="g-mono">{drv.vigem.serviceStatus}</dd>
                  <dt>{t('Gerät', 'Device')}</dt><dd>{drv.vigem.deviceName || '—'}</dd>
                  <dt>{t('Lizenz', 'License')}</dt><dd>{drv.vigem.license}</dd>
                  <dt>{t('Projekt', 'Project')}</dt><dd className="g-small">{drv.vigem.project}</dd>
                </dl>
                <div className="g-row">
                  <button type="button" className="g-btn sm ghost" onClick={() => openExternal(drv.vigem.sourceUrl)}><ExternalLink size={12} /> {t('Offizielle Quelle', 'Official source')}</button>
                </div>
              </div>
            ) : (
              <Notice tone="warn">{t('Treiberstatus nur in der Windows-App verfügbar.', 'Driver status is available in the Windows app only.')}</Notice>
            )}
          </Panel>
          <Panel title={t('Helfer & Ausgabe', 'Helper & output')}>
            <dl className="g-kv g-small">
              <dt>{t('Helfer', 'Helper')}</dt><dd><Pill tone={drv?.helper.available ? 'ok' : 'err'}>{drv?.helper.available ? t('vorhanden', 'available') : t('fehlt', 'missing')}</Pill></dd>
              <dt>{t('Typ', 'Type')}</dt><dd className="g-small">{drv?.helper.kind || '—'}</dd>
              <dt>{t('Ausgabe', 'Output')}</dt><dd>Xbox 360 Controller (XUSB / XInput)</dd>
              <dt>{t('Admin-Rechte', 'Admin rights')}</dt><dd>{t('nicht erforderlich', 'not required')}</dd>
              <dt>{t('Not-Aus', 'Emergency stop')}</dt><dd><span className="g-mono">{vc?.shortcutLabel || 'Strg+Alt+F12'}</span>{vc?.shortcutRegistered && <> <Pill tone="ok">{t('registriert', 'registered')}</Pill></>}</dd>
            </dl>
          </Panel>
          <Panel title={t('Original ausblenden (HidHide)', 'Hide original (HidHide)')}>
            <Pill tone={drv?.hidhide.installed ? 'ok' : 'default'}>{drv?.hidhide.installed ? t('HidHide installiert', 'HidHide installed') : t('HidHide nicht installiert', 'HidHide not installed')}</Pill>
            <div className="g-small g-muted" style={{ marginTop: 8 }}>
              {t(
                'Ohne Eingabefilter sehen Spiele Original- und virtuellen Controller gleichzeitig. Das kann doppelte Eingaben erzeugen. HidHide (separates Tool) kann das Originalgerät für ausgewählte Spiele ausblenden, während NeroControl es weiter liest. NeroControl installiert HidHide nicht automatisch.',
                'Without an input filter, games see the original and the virtual controller at the same time. This can cause duplicate inputs. HidHide (separate tool) can hide the original device for selected games while NeroControl still reads it. NeroControl does not install HidHide automatically.',
              )}
            </div>
            <div className="g-row" style={{ marginTop: 8 }}>
              <button type="button" className="g-btn sm ghost" onClick={() => openExternal(drv?.hidhide.docsUrl || 'https://docs.nefarius.at/projects/HidHide/')}><ExternalLink size={12} /> {t('HidHide-Doku', 'HidHide docs')}</button>
            </div>
          </Panel>
        </div>

        <Panel
          title={t('Virtuellen Controller steuern', 'Control virtual controller')}
          hint={t('Originalcontroller → Profil-Korrektur → virtueller Xbox-360-Controller (XInput)', 'Original controller → profile correction → virtual Xbox 360 controller (XInput)')}
          actions={
            <>
              <button type="button" className="g-btn danger" disabled={!vc?.active} onClick={() => void stopVirtual('emergency')}><Square size={13} /> {t('Not-Aus', 'Emergency stop')}</button>
              {vc?.active ? (
                <button type="button" className="g-btn" onClick={() => void stopVirtual('user')}><Power size={14} /> {t('Deaktivieren', 'Disable')}</button>
              ) : (
                <button type="button" className="g-btn primary" disabled={vcBusy || !!vc?.starting || !drv?.canCreate || !activePad} onClick={() => void startVirtual()}>
                  <Play size={14} /> {vcBusy || vc?.starting ? t('Startet …', 'Starting …') : t('Virtuellen Controller starten', 'Start virtual controller')}
                </button>
              )}
            </>
          }
        >
          {drv && !drv.canCreate && <Notice tone="warn">{drv.error || t('Virtueller Controller nicht verfügbar.', 'Virtual controller unavailable.')}</Notice>}
          {!activePad && <Notice tone="warn">{t('Kein Quellcontroller. Verbinde einen Controller oder aktiviere den Simulationsmodus in der Übersicht.', 'No source controller. Connect a controller or enable simulation mode in the overview.')}</Notice>}
          {vc?.lastError && <Notice tone="err">{vc.lastError}</Notice>}
          <div className="g-grid g-grid-4">
            <MetricCard label={t('Status', 'Status')} value={<span style={{ fontSize: 18 }}>{vc?.active ? t('Aktiv', 'Active') : vc?.starting ? t('Startet', 'Starting') : t('Inaktiv', 'Inactive')}</span>} tone={vc?.active ? 'accent' : 'default'} sub={vc?.active && vc.startedAt ? `${t('seit', 'since')} ${formatLocalTime(vc.startedAt)}` : undefined} />
            <MetricCard label={t('XInput-Slot', 'XInput slot')} value={vc?.userIndex ?? '—'} sub="Xbox 360 Controller (virtuell)" />
            <MetricCard label={t('Quellgerät', 'Source device')} value={<span style={{ fontSize: 16 }}>{activePad ? activePad.name : '—'}</span>} sub={activePad ? (activePad.simulated ? t('Simulation', 'Simulation') : activeConnectionLabel(activePad)) : undefined} />
            <MetricCard label={t('Berichte gesendet', 'Reports sent')} value={vc?.updates ?? 0} sub={vc?.lastUpdateAt ? `${t('Letzter', 'Last')} ${formatLocalTime(vc.lastUpdateAt)}` : undefined} />
          </div>
          <dl className="g-kv g-small" style={{ marginTop: 12 }}>
            <dt>{t('Aktives Profil', 'Active profile')}</dt><dd>{activeProfile?.name || '—'} ({t('Mittelpunkt, Deadzone, Kurve, Trigger', 'center, deadzone, curve, triggers')})</dd>
            <dt>{t('Rückfall', 'Fallback')}</dt><dd>{t('Bei Fehler, Absturz oder Not-Aus wird das virtuelle Gerät entfernt. Die Originaleingabe bleibt direkt nutzbar; es sind keine Änderungen an Systemtreibern nötig.', 'On error, crash or emergency stop the virtual device is removed. Original input remains directly usable; no system driver changes are needed.')}</dd>
          </dl>
          <div className="g-row" style={{ marginTop: 10 }}>
            {drv?.vigem.installed && (
              <button type="button" className="g-btn sm danger" onClick={() => void uninstallDriver()}>
                <Trash2 size={12} /> {t('ViGEmBus deinstallieren (Windows-Abfrage)', 'Uninstall ViGEmBus (Windows prompt)')}
              </button>
            )}
            <button type="button" className="g-btn sm ghost" onClick={() => void gamingInvoke('nero:control:open-apps').catch(() => undefined)}>
              <ExternalLink size={12} /> {t('Windows-App-Liste öffnen', 'Open Windows app list')}
            </button>
          </div>
          {drv?.vigem.uninstallCommand && <div className="g-small g-muted g-mono" style={{ marginTop: 6 }}>{t('Deinstallationsbefehl', 'Uninstall command')}: {drv.vigem.uninstallCommand}</div>}
        </Panel>

        <div className="g-grid g-grid-2">
          <Panel title={t('Ablauf und Zuordnung', 'Flow and routing')}>
            <div className="g-col g-small">
              <div>1. {t('Originalcontroller wird über die Gamepad-API gelesen (Quelle).', 'Original controller is read via the Gamepad API (source).')}</div>
              <div>2. {t('Profil-Korrektur (Mittelpunkt, Deadzone X/Y, dynamische Deadzone, Kurve, Trigger) wirkt auf jeden Bericht.', 'Profile correction (center, X/Y deadzone, dynamic deadzone, curve, triggers) applies to every report.')}</div>
              <div>3. {t('Korrigierte Werte gehen an den virtuellen Xbox-360-Controller (XInput). Spiele lesen ihn wie einen echten Controller.', 'Corrected values go to the virtual Xbox 360 controller (XInput). Games read it like a real controller.')}</div>
              <div>4. {t('Der eigene virtuelle Controller wird über seinen XInput-Slot aus der Quellenliste gefiltert (keine Rückkopplung).', 'The own virtual controller is filtered from the source list by its XInput slot (no feedback loop).')}</div>
              <div>5. {t('Button- und Triggerzustände werden übernommen; die Y-Achse wird für XInput invertiert.', 'Button and trigger states are forwarded; the Y axis is inverted for XInput.')}</div>
            </div>
            <Notice tone="info">{t('Hinweis: Das virtuelle Gerät ist ein generischer Xbox-360-Controller. Spiele sehen dessen Geräte-ID, nicht die des Originals. Herstellerspezifische Funktionen (z. B. DualSense-Haptik, Gyro, Touchpad) werden nicht übertragen.', 'Note: the virtual device is a generic Xbox 360 controller. Games see its device ID, not the original one. Vendor-specific features (e.g. DualSense haptics, gyro, touchpad) are not forwarded.')}</Notice>
          </Panel>
          <Panel title={t('Sicherheit', 'Safety')}>
            <div className="g-col g-small">
              <div className="g-row"><ShieldCheck size={14} /> {t('Keine automatische Treiberinstallation.', 'No automatic driver installation.')}</div>
              <div className="g-row"><ShieldCheck size={14} /> {t('Keine Adminrechte erforderlich; Deinstallation nur über die Windows-Abfrage.', 'No admin rights required; uninstall only via the Windows prompt.')}</div>
              <div className="g-row"><ShieldCheck size={14} /> {t('Kein Anti-Cheat-Umgehen, kein Eingriff in Spiele, keine versteckten Filter.', 'No anti-cheat bypass, no game modification, no hidden filters.')}</div>
              <div className="g-row"><ShieldAlert size={14} /> {t('Not-Aus: Button oben oder global Strg+Alt+F12. Danach ist die Originaleingabe sofort wieder direkt aktiv.', 'Emergency stop: button above or global Ctrl+Alt+F12. Original input is directly active again immediately.')}</div>
              <div className="g-row"><ShieldAlert size={14} /> {t('Programmabsturz: Windows entfernt den virtuellen Controller automatisch (Watchdog 4 s).', 'Application crash: Windows removes the virtual controller automatically (4 s watchdog).')}</div>
            </div>
          </Panel>
        </div>
      </>
    );
  };

  const renderDeviceTest = () => (
    <>
      <PageHead
        kicker="NERO CONTROL"
        title={t('Gerätetest', 'Device test')}
        description={t('Button-, Trigger-, Vibrations-, Gyro- und Latenztests mit echten Live-Daten der Gamepad-API.', 'Button, trigger, vibration, gyro and latency tests with real live data from the Gamepad API.')}
      />
      <div className="g-tabs">
        {(
          [
            ['buttons', t('Buttons', 'Buttons')],
            ['triggers', t('Trigger', 'Triggers')],
            ['vibration', t('Vibration', 'Vibration')],
            ['gyro', t('Gyro & Sensoren', 'Gyro & sensors')],
            ['latency', t('Latenz', 'Latency')],
          ] as [DeviceTab, string][]
        ).map(([id, label]) => (
          <button key={id} type="button" className={`g-tab ${deviceTab === id ? 'active' : ''}`} onClick={() => setDeviceTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {deviceTab === 'buttons' && renderButtons()}
      {deviceTab === 'triggers' && renderTriggers()}
      {deviceTab === 'vibration' && renderVibration()}
      {deviceTab === 'gyro' && renderGyro()}
      {deviceTab === 'latency' && renderLatency()}
    </>
  );

  const renderProfilesSection = () => (
    <>
      <div className="g-tabs">
        <button type="button" className={`g-tab ${profileTab === 'profiles' ? 'active' : ''}`} onClick={() => setProfileTab('profiles')}>
          {t('Profile', 'Profiles')}
        </button>
        <button type="button" className={`g-tab ${profileTab === 'integration' ? 'active' : ''}`} onClick={() => setProfileTab('integration')}>
          <Plug size={12} /> {t('Spielintegration & Auto-Aktivierung', 'Game integration & auto activation')}
        </button>
      </div>
      {profileTab === 'profiles' ? renderProfiles() : renderIntegration()}
    </>
  );

  const renderSettings = () => renderHistory(true);

  const renderSection = () => {
    switch (section) {
      case 'overview':
        return renderOverview();
      case 'drift':
        return renderDrift();
      case 'calibration':
        return renderCalibration();
      case 'virtual':
        return renderVirtual();
      case 'profiles':
        return renderProfilesSection();
      case 'devicetest':
        return renderDeviceTest();
      case 'settings':
        return renderSettings();
      default:
        return renderOverview();
    }
  };

  if (!ready) return <div className="n-app g-app" />;

  return (
    <GamingShell
      appId="nerocontrol"
      name="NeroControl"
      subtitle={t('Controller Toolkit', 'Controller toolkit')}
      sections={sections}
      active={section}
      onSection={(id) => setSection(id as Section)}
      version={APP_VERSION}
      lang={lang}
      theme={prefs.theme}
      onLang={setLang}
      onTheme={setTheme}
      headerRight={
        <Pill tone={activePad ? (activePad.simulated ? 'warn' : 'ok') : 'default'}>
          {activePad ? (activePad.simulated ? t('Simulation', 'Simulation') : `${t('Verbunden', 'Connected')}: ${activePad.name}`) : t('Kein Controller', 'No controller')}
        </Pill>
      }
    >
      {renderSection()}
      {toast && (
        <div className={`nc-toast ${toast.tone}`} role="status">
          {toast.tone === 'ok' ? <CheckCircle2 size={15} /> : toast.tone === 'warn' ? <AlertTriangle size={15} /> : <AlertTriangle size={15} />}
          <span>{toast.msg}</span>
        </div>
      )}
    </GamingShell>
  );
}
