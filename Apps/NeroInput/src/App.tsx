import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  FlaskConical,
  Gauge,
  Info,
  Keyboard,
  Mouse,
  Play,
  RefreshCw,
  RotateCcw,
  Settings as SettingsIcon,
  Target,
  Timer,
  Trash2,
  Upload,
} from 'lucide-react';
import { createLogger } from '@nero/platform';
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
  collectGamingDiagnostics,
  computeStats,
  downloadTextFile,
  exportGamingJson,
  formatLocalTime,
  formatNumber,
  gamingInvoke,
  getGamingInfo,
  importGamingJson,
  loadJsonSetting,
  nowStamp,
  publishGamingState,
  saveJsonSetting,
  useGamingPrefs,
  type GamingInfo,
} from '@nero/gaming';
import {
  ALL_KEYS,
  EXTRA_KEYS,
  KEY_ROWS,
  buttonName,
  clickStats,
  compareInputReports,
  createInputReport,
  filterReports,
  formatReportText,
  isKnownKeyCode,
  labelForKeyCode,
  makeSimulatedReport,
  pollingStats,
  reactionStats,
  repeatStats,
  reportsToCsv,
  validateInputReport,
  type ClickSummary,
  type InputReport,
  type PollingSummary,
  type ReactionTrial,
  type RepeatSummary,
} from './core/input';

const log = createLogger('neroinput');
const SETTINGS_KEY = 'neroinput:settings';
const REPORTS_KEY = 'neroinput:reports';
const APP_VERSION = '1.1.0';

interface InputSettings {
  profileName: string;
  deviceLabel: string;
  doubleClickMs: number;
  pollGapMs: number;
  reactionTrials: number;
}

const DEFAULT_SETTINGS: InputSettings = {
  profileName: 'Standard',
  deviceLabel: 'Standard-Eingabegeräte',
  doubleClickMs: 500,
  pollGapMs: 50,
  reactionTrials: 5,
};

function bounded(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeSettings(raw: unknown): InputSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<InputSettings>;
  return {
    profileName: String(r.profileName ?? DEFAULT_SETTINGS.profileName).trim().slice(0, 60) || DEFAULT_SETTINGS.profileName,
    deviceLabel: String(r.deviceLabel ?? DEFAULT_SETTINGS.deviceLabel).trim().slice(0, 120) || DEFAULT_SETTINGS.deviceLabel,
    doubleClickMs: Math.round(bounded(r.doubleClickMs, 100, 1500, DEFAULT_SETTINGS.doubleClickMs)),
    pollGapMs: Math.round(bounded(r.pollGapMs, 10, 500, DEFAULT_SETTINGS.pollGapMs)),
    reactionTrials: Math.round(bounded(r.reactionTrials, 3, 20, DEFAULT_SETTINGS.reactionTrials)),
  };
}

interface PnpDevice {
  name: string;
  manufacturer: string;
  pnpClass: string;
  status: string;
  instanceId: string;
  service: string;
}

interface KeyEventItem {
  code: string;
  key: string;
  at: number;
  repeat: boolean;
}

interface TrailPoint {
  nx: number;
  ny: number;
  t: number;
  speed: number;
}

interface DoubleClickItem {
  at: number;
  intervalMs: number;
  button: number;
}

interface LastTestMeta {
  at: number;
  keysTested: number;
  mouseClicks: number;
  simulated: boolean;
}

type SectionId = 'overview' | 'keyboard' | 'mouse' | 'reaction' | 'reports' | 'settings';

function rolloverNoteFor(max: number, lang: 'de' | 'en'): string {
  if (lang === 'de') {
    if (max <= 0) return 'Noch keine gleichzeitigen Tastendrücke gemessen.';
    if (max >= 6) return `Mindestens ${max} Tasten gleichzeitig vom Browser/OS gemeldet. Das zeigt die Erkennung über den Windows-/Browser-Pfad, beweist aber kein Hardware-NKRO der Tastatur.`;
    return `${max} Taste(n) gleichzeitig vom Browser/OS gemeldet. Für eine Rollover-Aussage mindestens 6 Tasten gleichzeitig halten; Hardware-Ghosting ist über DOM-Events nicht beweisbar.`;
  }
  if (max <= 0) return 'No simultaneous key presses measured yet.';
  if (max >= 6) return `At least ${max} keys were reported simultaneously by browser/OS. This shows detection through the Windows/browser path but does not prove hardware NKRO.`;
  return `${max} key(s) reported simultaneously by browser/OS. Hold at least 6 keys at once for a rollover statement; hardware ghosting cannot be proven through DOM events.`;
}

export default function App() {
  const { lang, t, prefs, setLang, setTheme } = useGamingPrefs();
  const de = lang === 'de';

  const [section, setSection] = useState<SectionId>('overview');
  const sectionRef = useRef<SectionId>(section);
  sectionRef.current = section;

  const [settings, setSettings] = useState<InputSettings>(DEFAULT_SETTINGS);
  const settingsRef = useRef<InputSettings>(settings);
  settingsRef.current = settings;

  const [reports, setReports] = useState<InputReport[]>([]);
  const reportsRef = useRef<InputReport[]>(reports);
  reportsRef.current = reports;

  const [simMode, setSimMode] = useState(false);
  const simModeRef = useRef(false);
  simModeRef.current = simMode;
  const [simReport, setSimReport] = useState<InputReport | null>(null);
  const simReportRef = useRef<InputReport | null>(null);
  simReportRef.current = simReport;

  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'warn' | 'err' } | null>(null);
  const toastTimer = useRef<number | null>(null);
  const showToast = useCallback((text: string, tone: 'ok' | 'warn' | 'err' = 'ok') => {
    setToast({ text, tone });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  /* ------------------------- Geräte ------------------------- */

  const [devices, setDevices] = useState<PnpDevice[]>([]);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [deviceLoading, setDeviceLoading] = useState(false);
  const [deviceAt, setDeviceAt] = useState<number | null>(null);

  const refreshDevices = useCallback(async () => {
    setDeviceLoading(true);
    try {
      const res = await gamingInvoke<{ ok: boolean; devices: PnpDevice[]; error?: string }>('nero:gaming:input-devices');
      setDevices(Array.isArray(res?.devices) ? res.devices : []);
      setDeviceError(res?.ok ? null : res?.error || (de ? 'Geräteabfrage nicht verfügbar.' : 'Device query unavailable.'));
      setDeviceAt(Date.now());
    } catch (e) {
      setDevices([]);
      setDeviceError(String((e as Error)?.message || e));
    } finally {
      setDeviceLoading(false);
    }
  }, [de]);

  useEffect(() => {
    void refreshDevices();
  }, [refreshDevices]);

  const [info, setInfo] = useState<GamingInfo | null>(null);
  useEffect(() => {
    void getGamingInfo().then((v) => setInfo(v));
  }, []);

  /* ------------------------- Tastatur ------------------------- */

  const [pressedCodes, setPressedCodes] = useState<string[]>([]);
  const pressedRef = useRef<Set<string>>(new Set());
  const [keyCounts, setKeyCounts] = useState<Record<string, number>>({});
  const keyCountsRef = useRef<Record<string, number>>({});
  const [keyDownCount, setKeyDownCount] = useState(0);
  const keyDownCountRef = useRef(0);
  const [maxSimultaneous, setMaxSimultaneous] = useState(0);
  const maxSimultaneousRef = useRef(0);
  const [unknownCodes, setUnknownCodes] = useState<string[]>([]);
  const unknownRef = useRef<Set<string>>(new Set());
  const [keyEvents, setKeyEvents] = useState<KeyEventItem[]>([]);
  const [lastKey, setLastKey] = useState<KeyEventItem | null>(null);
  const [repeatInfo, setRepeatInfo] = useState<RepeatSummary>({ count: 0, medianIntervalMs: 0, hz: 0, minIntervalMs: 0, maxIntervalMs: 0 });
  const repeatRef = useRef<{ code: string | null; lastAt: number; intervals: number[] }>({ code: null, lastAt: 0, intervals: [] });
  const [hotkeys, setHotkeys] = useState<string[]>([]);
  const [layoutMap, setLayoutMap] = useState<Record<string, string> | null>(null);
  const [layoutError, setLayoutError] = useState<string | null>(null);

  useEffect(() => {
    const kb = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard;
    if (!kb || typeof kb.getLayoutMap !== 'function') {
      setLayoutError(de ? 'Keyboard-Layout-API nicht verfügbar.' : 'Keyboard layout API unavailable.');
      return;
    }
    kb.getLayoutMap()
      .then((map) => {
        const obj: Record<string, string> = {};
        map.forEach((v, k) => {
          obj[k] = v;
        });
        setLayoutMap(obj);
        setLayoutError(null);
      })
      .catch(() => {
        setLayoutMap(null);
        setLayoutError(de ? 'Layout konnte nicht gelesen werden.' : 'Layout could not be read.');
      });
  }, [de]);

  /* ------------------------- Maus ------------------------- */

  const mousePadRef = useRef<HTMLDivElement | null>(null);
  const trailRef = useRef<TrailPoint[]>([]);
  const [trail, setTrail] = useState<TrailPoint[]>([]);
  const [mousePos, setMousePos] = useState<{ nx: number; ny: number; speed: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const moveTsRef = useRef<number[]>([]);
  const lastPollAtRef = useRef(0);
  const [polling, setPolling] = useState<PollingSummary | null>(null);
  const [pollHistory, setPollHistory] = useState<number[]>([]);
  const clickTsRef = useRef<Record<number, number[]>>({});
  const allClicksRef = useRef<number[]>([]);
  const [clickSummary, setClickSummary] = useState<ClickSummary | null>(null);
  const [clickCounts, setClickCounts] = useState<Record<number, number>>({});
  const [doubleClicks, setDoubleClicks] = useState<DoubleClickItem[]>([]);
  const doubleClickCountRef = useRef(0);
  const wheelCountRef = useRef(0);
  const [wheelCount, setWheelCount] = useState(0);
  const [lastWheel, setLastWheel] = useState<{ deltaY: number; at: number } | null>(null);
  const latencyRef = useRef<number[]>([]);
  const [latencyStats, setLatencyStats] = useState<{ count: number; mean: number; p95: number; min: number; max: number }>({
    count: 0,
    mean: 0,
    p95: 0,
    min: 0,
    max: 0,
  });

  /* ------------------------- Reaktion ------------------------- */

  const [reactionTrials, setReactionTrials] = useState<ReactionTrial[]>([]);
  const reactionSummary = useMemo(() => reactionStats(reactionTrials), [reactionTrials]);
  const [reactionPhase, setReactionPhase] = useState<'idle' | 'waiting' | 'ready' | 'result'>('idle');
  const reactionPhaseRef = useRef<'idle' | 'waiting' | 'ready' | 'result'>('idle');
  const reactionReadyAtRef = useRef(0);
  const reactionTimerRef = useRef<number | null>(null);
  const [lastReactionMs, setLastReactionMs] = useState<number | null>(null);

  /* ------------------------- Berichte/Einstellungen ------------------------- */

  const [lastTestMeta, setLastTestMeta] = useState<LastTestMeta | null>(null);
  const [compareA, setCompareA] = useState('');
  const [compareB, setCompareB] = useState('');
  const [reportQuery, setReportQuery] = useState('');
  const [includeSimReports, setIncludeSimReports] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const rawSettings = await loadJsonSetting<unknown>(SETTINGS_KEY, null);
        if (alive && rawSettings) setSettings(sanitizeSettings(rawSettings));
        const rawReports = await loadJsonSetting<unknown>(REPORTS_KEY, []);
        if (alive && Array.isArray(rawReports)) {
          const valid = rawReports.filter(validateInputReport).slice(0, 80);
          setReports(valid);
          reportsRef.current = valid;
        }
      } catch (e) {
        log.warn('Gespeicherte Einstellungen/Berichte konnten nicht geladen werden', e);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const commitReports = useCallback((next: InputReport[]) => {
    const capped = next.slice(0, 80);
    reportsRef.current = capped;
    setReports(capped);
    void saveJsonSetting(REPORTS_KEY, capped);
  }, []);

  const updateSettings = useCallback((patch: Partial<InputSettings>) => {
    const next = sanitizeSettings({ ...settingsRef.current, ...patch });
    settingsRef.current = next;
    setSettings(next);
    void saveJsonSetting(SETTINGS_KEY, next);
  }, []);

  /* ------------------------- Reset ------------------------- */

  const resetReaction = useCallback(() => {
    if (reactionTimerRef.current) window.clearTimeout(reactionTimerRef.current);
    reactionTimerRef.current = null;
    reactionPhaseRef.current = 'idle';
    setReactionPhase('idle');
    setReactionTrials([]);
    setLastReactionMs(null);
  }, []);

  const resetSession = useCallback(() => {
    pressedRef.current.clear();
    setPressedCodes([]);
    keyCountsRef.current = {};
    setKeyCounts({});
    keyDownCountRef.current = 0;
    setKeyDownCount(0);
    maxSimultaneousRef.current = 0;
    setMaxSimultaneous(0);
    unknownRef.current = new Set();
    setUnknownCodes([]);
    setKeyEvents([]);
    setLastKey(null);
    repeatRef.current = { code: null, lastAt: 0, intervals: [] };
    setRepeatInfo(repeatStats([]));
    setHotkeys([]);
    trailRef.current = [];
    setTrail([]);
    setMousePos(null);
    moveTsRef.current = [];
    setPolling(null);
    setPollHistory([]);
    clickTsRef.current = {};
    allClicksRef.current = [];
    setClickSummary(null);
    setClickCounts({});
    setDoubleClicks([]);
    doubleClickCountRef.current = 0;
    wheelCountRef.current = 0;
    setWheelCount(0);
    setLastWheel(null);
    latencyRef.current = [];
    setLatencyStats({ count: 0, mean: 0, p95: 0, min: 0, max: 0 });
    resetReaction();
  }, [resetReaction]);

  const resetRollover = useCallback(() => {
    maxSimultaneousRef.current = pressedRef.current.size;
    setMaxSimultaneous(pressedRef.current.size);
    setHotkeys([]);
  }, []);

  /* ------------------------- Live: Tastatur-Ereignisse ------------------------- */

  useEffect(() => {
    const typingTarget = (target: EventTarget | null): boolean => {
      const el = target as HTMLElement | null;
      if (!el || !el.tagName) return false;
      const tag = el.tagName.toUpperCase();
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };
    const blockKeys = new Set([
      'Tab', 'Space', 'Backspace', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
      'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12', 'ContextMenu',
    ]);
    const onDown = (e: KeyboardEvent) => {
      if (typingTarget(e.target) || simModeRef.current) return;
      if (blockKeys.has(e.code) && !e.ctrlKey && !e.metaKey && sectionRef.current !== 'settings') {
        e.preventDefault();
      }
      const now = performance.now();
      if (e.repeat) {
        const r = repeatRef.current;
        if (r.code === e.code && r.lastAt > 0) {
          const dt = now - r.lastAt;
          if (dt > 0 && dt < 300) {
            r.intervals.push(dt);
            if (r.intervals.length > 60) r.intervals.shift();
            setRepeatInfo(repeatStats(r.intervals));
          }
        }
        r.code = e.code;
        r.lastAt = now;
        setLastKey({ code: e.code, key: e.key, at: Date.now(), repeat: true });
        return;
      }

      pressedRef.current.add(e.code);
      const pressed = Array.from(pressedRef.current);
      setPressedCodes(pressed);
      if (pressed.length > maxSimultaneousRef.current) {
        maxSimultaneousRef.current = pressed.length;
        setMaxSimultaneous(pressed.length);
      }
      const nextCounts = { ...keyCountsRef.current, [e.code]: (keyCountsRef.current[e.code] || 0) + 1 };
      keyCountsRef.current = nextCounts;
      setKeyCounts(nextCounts);
      keyDownCountRef.current += 1;
      setKeyDownCount(keyDownCountRef.current);
      if (!isKnownKeyCode(e.code) && !unknownRef.current.has(e.code)) {
        unknownRef.current.add(e.code);
        setUnknownCodes(Array.from(unknownRef.current));
      }
      const item: KeyEventItem = { code: e.code, key: e.key, at: Date.now(), repeat: false };
      setLastKey(item);
      setKeyEvents((prev) => [item, ...prev].slice(0, 16));
      if (repeatRef.current.code !== e.code) {
        repeatRef.current.intervals = [];
        setRepeatInfo(repeatStats([]));
      }
      repeatRef.current.code = e.code;
      repeatRef.current.lastAt = now;
      if (pressed.length >= 2) {
        const combo = [...pressed].sort().map(labelForKeyCode).join(' + ');
        setHotkeys((prev) => [combo, ...prev.filter((x) => x !== combo)].slice(0, 12));
      }
    };
    const onUp = (e: KeyboardEvent) => {
      if (simModeRef.current) return;
      if (pressedRef.current.delete(e.code)) setPressedCodes(Array.from(pressedRef.current));
    };
    const onBlur = () => {
      pressedRef.current.clear();
      setPressedCodes([]);
    };
    window.addEventListener('keydown', onDown, { passive: false });
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  /* ------------------------- Live: Reaktionstest ------------------------- */

  const triggerReaction = useCallback(() => {
    if (simModeRef.current) return;
    const phase = reactionPhaseRef.current;
    if (phase === 'waiting') {
      if (reactionTimerRef.current) window.clearTimeout(reactionTimerRef.current);
      reactionTimerRef.current = null;
      reactionPhaseRef.current = 'idle';
      setReactionPhase('idle');
      setReactionTrials((prev) => [...prev, { ms: 0, correct: false, early: true }]);
      setLastReactionMs(null);
    } else if (phase === 'ready') {
      const ms = Math.max(0, performance.now() - reactionReadyAtRef.current);
      reactionPhaseRef.current = 'result';
      setReactionPhase('result');
      setReactionTrials((prev) => [...prev, { ms, correct: true }]);
      setLastReactionMs(ms);
    }
  }, []);

  const startReactionTrial = useCallback(() => {
    if (simModeRef.current) return;
    if (reactionTimerRef.current) window.clearTimeout(reactionTimerRef.current);
    reactionPhaseRef.current = 'waiting';
    setReactionPhase('waiting');
    setLastReactionMs(null);
    const delay = 1200 + Math.random() * 2300;
    reactionTimerRef.current = window.setTimeout(() => {
      reactionTimerRef.current = null;
      if (reactionPhaseRef.current !== 'waiting') return;
      reactionReadyAtRef.current = performance.now();
      reactionPhaseRef.current = 'ready';
      setReactionPhase('ready');
    }, delay);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName?.toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      if (reactionPhaseRef.current === 'waiting' || reactionPhaseRef.current === 'ready') {
        e.preventDefault();
        triggerReaction();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [triggerReaction]);

  /* ------------------------- Live: Maus-Ereignisse ------------------------- */

  const handlePadMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (simModeRef.current) return;
    const rect = mousePadRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
    const now = performance.now();
    const native = e.nativeEvent as PointerEvent & { getCoalescedEvents?: () => PointerEvent[] };
    const stamps: number[] = [];
    try {
      const coalesced = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
      for (const c of coalesced) {
        if (Number.isFinite(c.timeStamp) && c.timeStamp > 0) stamps.push(c.timeStamp);
      }
    } catch {
      /* Koaleszenz optional */
    }
    if (!stamps.length) stamps.push(e.timeStamp > 0 ? e.timeStamp : now);
    moveTsRef.current.push(...stamps);
    if (moveTsRef.current.length > 1400) moveTsRef.current.splice(0, moveTsRef.current.length - 1400);

    const prev = trailRef.current[trailRef.current.length - 1];
    const dt = prev ? now - prev.t : 0;
    let speed = 0;
    if (prev && dt > 0) {
      const dx = ((nx - prev.nx) * rect.width) / 2;
      const dy = ((ny - prev.ny) * rect.height) / 2;
      speed = Math.hypot(dx, dy) / (dt / 1000);
    }
    trailRef.current.push({ nx, ny, t: now, speed });
    if (trailRef.current.length > 180) trailRef.current.shift();

    if (rafRef.current === null) {
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        setTrail([...trailRef.current]);
        setMousePos({ nx, ny, speed });
      });
    }

    if (now - lastPollAtRef.current > 180) {
      lastPollAtRef.current = now;
      const recent = moveTsRef.current.slice(-1000);
      const ps = pollingStats(recent, settingsRef.current.pollGapMs);
      setPolling(ps);
      const diffs: number[] = [];
      for (let i = 1; i < recent.length && diffs.length < 80; i++) {
        const d = recent[i] - recent[i - 1];
        if (d > 0) diffs.push(d);
      }
      setPollHistory(diffs);
    }
  };

  const handlePadDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (simModeRef.current) return;
    e.preventDefault();
    const now = performance.now();
    const button = e.button;
    const arr = clickTsRef.current[button] || [];
    const prev = arr[arr.length - 1];
    arr.push(now);
    clickTsRef.current[button] = arr;
    allClicksRef.current.push(now);
    if (allClicksRef.current.length > 4000) allClicksRef.current.shift();
    const threshold = settingsRef.current.doubleClickMs;
    if (prev !== undefined) {
      const interval = now - prev;
      if (interval > 0 && interval <= threshold) {
        doubleClickCountRef.current += 1;
        setDoubleClicks((list) => [{ at: Date.now(), intervalMs: interval, button }, ...list].slice(0, 30));
      }
    }
    setClickCounts((prevCounts) => ({ ...prevCounts, [button]: (prevCounts[button] || 0) + 1 }));
    setClickSummary(clickStats(allClicksRef.current, threshold));

    const evTs = e.timeStamp > 0 ? e.timeStamp : now;
    window.requestAnimationFrame(() => {
      const delta = performance.now() - evTs;
      if (delta >= 0 && delta < 600) {
        latencyRef.current.push(delta);
        if (latencyRef.current.length > 400) latencyRef.current.shift();
        const cs = computeStats(latencyRef.current);
        setLatencyStats({ count: cs.count, mean: cs.mean, p95: cs.p95, min: cs.min, max: cs.max });
      }
    });
  };

  useEffect(() => {
    if (section !== 'mouse' || simMode) return;
    const el = mousePadRef.current;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      if (simModeRef.current) return;
      ev.preventDefault();
      wheelCountRef.current += 1;
      setWheelCount(wheelCountRef.current);
      setLastWheel({ deltaY: ev.deltaY, at: Date.now() });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [section, simMode]);

  useEffect(() => {
    setClickSummary(allClicksRef.current.length ? clickStats(allClicksRef.current, settings.doubleClickMs) : null);
  }, [settings.doubleClickMs]);

  useEffect(() => {
    if (moveTsRef.current.length > 1) {
      setPolling(pollingStats(moveTsRef.current.slice(-1000), settings.pollGapMs));
    }
  }, [settings.pollGapMs]);

  /* ------------------------- Simulationsmodus ------------------------- */

  const toggleSimulation = useCallback(() => {
    const next = !simModeRef.current;
    simModeRef.current = next;
    setSimMode(next);
    resetSession();
    if (next) {
      const rep = makeSimulatedReport(20261228);
      simReportRef.current = rep;
      setSimReport(rep);
    } else {
      simReportRef.current = null;
      setSimReport(null);
    }
  }, [resetSession]);

  /* ------------------------- Berichte ------------------------- */

  const buildReport = useCallback((): InputReport => {
    if (simModeRef.current) {
      const base = simReportRef.current || makeSimulatedReport(20261228);
      return {
        ...base,
        id: `inp-sim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
        simulated: true,
      };
    }
    const s = settingsRef.current;
    const cstats = clickStats(allClicksRef.current, s.doubleClickMs);
    const pstats = pollingStats(moveTsRef.current.slice(-1200), s.pollGapMs);
    const lat = computeStats(latencyRef.current);
    const rstats = reactionStats(reactionTrials);
    const rp = repeatStats(repeatRef.current.intervals);
    const byButton: Record<string, number> = {};
    for (const [btn, arr] of Object.entries(clickTsRef.current)) byButton[btn] = arr.length;
    return createInputReport({
      deviceLabel: s.deviceLabel || s.profileName,
      simulated: false,
      keyboard: {
        testedCodes: Object.keys(keyCountsRef.current),
        keyDownCount: keyDownCountRef.current,
        maxSimultaneous: maxSimultaneousRef.current,
        unknownCodes: Array.from(unknownRef.current),
        rolloverNote: rolloverNoteFor(maxSimultaneousRef.current, lang),
      },
      mouse: {
        clicks: allClicksRef.current.length,
        byButton,
        doubleClickCount: doubleClickCountRef.current,
        doubleClickThresholdMs: s.doubleClickMs,
        peakCps: cstats.peakCps,
        wheelEvents: wheelCountRef.current,
        movementSamples: moveTsRef.current.length,
        pollingHz: pstats.estimatedHz,
        pollingMedianMs: pstats.medianIntervalMs,
        pollingP95Ms: pstats.p95IntervalMs,
        pollingGaps: pstats.gapCount,
        latencyMeanMs: lat.mean,
        latencyP95Ms: lat.p95,
      },
      reaction: {
        trialCount: rstats.trialCount,
        validCount: rstats.validCount,
        earlyCount: rstats.earlyCount,
        meanMs: rstats.meanMs,
        medianMs: rstats.medianMs,
        minMs: rstats.minMs,
        maxMs: rstats.maxMs,
        stdDevMs: rstats.stdDevMs,
      },
      repeat: { count: rp.count, hz: rp.hz, medianIntervalMs: rp.medianIntervalMs },
      notes: 'Messung über DOM-/Pointer-/Keyboard-Events. Hardware-Polling, NKRO/Ghosting und physische Latenz sind damit nicht bewiesen.',
    });
  }, [lang, reactionTrials]);

  const saveCurrentReport = useCallback(() => {
    const rep = buildReport();
    commitReports([rep, ...reportsRef.current]);
    const meta: LastTestMeta = {
      at: Date.now(),
      keysTested: rep.keyboard.testedCodes.length,
      mouseClicks: rep.mouse.clicks,
      simulated: rep.simulated,
    };
    setLastTestMeta(meta);
    setCompareA((prev) => prev || rep.id);
    setCompareB((prev) => prev || reportsRef.current.find((r) => r.id !== rep.id)?.id || '');
    showToast(rep.simulated ? (de ? 'Simulationsbericht gespeichert (als simuliert markiert).' : 'Simulation report saved (marked as simulated).') : de ? 'Testbericht gespeichert.' : 'Test report saved.', 'ok');
    return rep;
  }, [buildReport, commitReports, de, showToast]);

  const deleteReport = useCallback((id: string) => {
    commitReports(reportsRef.current.filter((r) => r.id !== id));
    setCompareA((prev) => (prev === id ? '' : prev));
    setCompareB((prev) => (prev === id ? '' : prev));
    showToast(de ? 'Bericht gelöscht.' : 'Report deleted.', 'ok');
  }, [commitReports, de, showToast]);

  const exportReport = useCallback(async (rep: InputReport, kind: 'json' | 'csv' | 'txt') => {
    try {
      if (kind === 'json') {
        const res = await exportGamingJson(`NeroInput-Bericht-${nowStamp()}`, rep, 'NeroInput');
        if (!res.cancelled) showToast(de ? 'JSON-Bericht exportiert.' : 'JSON report exported.', 'ok');
      } else if (kind === 'csv') {
        const res = await downloadTextFile(`NeroInput-Bericht-${nowStamp()}.csv`, reportsToCsv([rep]), 'text/csv');
        if (!res.cancelled) showToast(de ? 'CSV-Bericht exportiert.' : 'CSV report exported.', 'ok');
      } else {
        const res = await downloadTextFile(`NeroInput-Bericht-${nowStamp()}.txt`, formatReportText(rep, lang), 'text/plain');
        if (!res.cancelled) showToast(de ? 'Textbericht exportiert.' : 'Text report exported.', 'ok');
      }
    } catch (e) {
      showToast(de ? `Export fehlgeschlagen: ${(e as Error).message}` : `Export failed: ${(e as Error).message}`, 'err');
    }
  }, [de, lang, showToast]);

  const exportAllCsv = useCallback(async () => {
    if (!reportsRef.current.length) return showToast(de ? 'Keine Berichte zum Exportieren.' : 'No reports to export.', 'warn');
    try {
      const res = await downloadTextFile(`NeroInput-Berichte-${nowStamp()}.csv`, reportsToCsv(reportsRef.current), 'text/csv');
      if (!res.cancelled) showToast(de ? 'Alle Berichte als CSV exportiert.' : 'All reports exported as CSV.', 'ok');
    } catch (e) {
      showToast(String((e as Error)?.message || e), 'err');
    }
  }, [de, showToast]);

  const importReports = useCallback(async () => {
    try {
      const file = await importGamingJson<unknown>(['json']);
      if (!file) return;
      const raw = file.data as { reports?: unknown } | unknown[];
      const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { reports?: unknown }).reports) ? (raw as { reports: unknown[] }).reports : [raw];
      const valid = list.filter(validateInputReport);
      if (!valid.length) {
        showToast(de ? 'Keine gültigen NeroInput-Berichte in der Datei.' : 'No valid NeroInput reports in the file.', 'err');
        return;
      }
      const existing = new Set(reportsRef.current.map((r) => r.id));
      const added = valid.filter((r) => !existing.has(r.id));
      commitReports([...added, ...reportsRef.current]);
      showToast(de ? `${added.length} Bericht(e) importiert.` : `${added.length} report(s) imported.`, 'ok');
    } catch (e) {
      showToast(de ? `Import fehlgeschlagen: ${(e as Error).message}` : `Import failed: ${(e as Error).message}`, 'err');
    }
  }, [commitReports, de, showToast]);

  const exportDiagnostics = useCallback(async () => {
    try {
      const diag = await collectGamingDiagnostics('neroinput', 'NeroInput', APP_VERSION, lang, {
        settings: settingsRef.current,
        currentSummary: buildReport(),
        devices,
        capabilities: {
          pointerEvents: typeof window.PointerEvent !== 'undefined',
          coalescedEvents: typeof PointerEvent !== 'undefined' && 'getCoalescedEvents' in PointerEvent.prototype,
          keyboardLayoutMap: !!layoutMap,
          keyboardLockApi: !!(navigator as Navigator & { keyboard?: unknown }).keyboard,
        },
      });
      const res = await exportGamingJson(`NeroInput-Diagnose-${nowStamp()}`, diag, 'NeroInput');
      if (!res.cancelled) showToast(de ? 'Diagnose exportiert.' : 'Diagnostics exported.', 'ok');
    } catch (e) {
      showToast(de ? `Diagnose fehlgeschlagen: ${(e as Error).message}` : `Diagnostics failed: ${(e as Error).message}`, 'err');
    }
  }, [buildReport, de, devices, lang, layoutMap, showToast]);

  const exportProfile = useCallback(async () => {
    try {
      const s = settingsRef.current;
      const safeName = s.profileName.replace(/[^a-zA-Z0-9._-]+/g, '_') || 'Profil';
      const res = await exportGamingJson(`NeroInput-Profil-${safeName}`, { schema: 'nero-input-profile-1', exportedAt: new Date().toISOString(), settings: s }, 'NeroInput');
      if (!res.cancelled) showToast(de ? 'Profil exportiert.' : 'Profile exported.', 'ok');
    } catch (e) {
      showToast(String((e as Error)?.message || e), 'err');
    }
  }, [de, showToast]);

  const importProfile = useCallback(async () => {
    try {
      const file = await importGamingJson<{ schema?: string; settings?: unknown } | unknown>(['json']);
      if (!file) return;
      const data = file.data as { settings?: unknown };
      const raw = data && typeof data === 'object' && data.settings !== undefined ? data.settings : file.data;
      const next = sanitizeSettings(raw);
      updateSettings(next);
      showToast(de ? `Profil „${next.profileName}“ importiert.` : `Profile "${next.profileName}" imported.`, 'ok');
    } catch (e) {
      showToast(de ? `Profilimport fehlgeschlagen: ${(e as Error).message}` : `Profile import failed: ${(e as Error).message}`, 'err');
    }
  }, [de, showToast, updateSettings]);

  /* ------------------------- Status für Launcher ------------------------- */

  useEffect(() => {
    const liveSim = simMode && simReport;
    void publishGamingState({
      simulated: simMode,
      devices: simMode ? 0 : devices.length,
      lastTest: lastTestMeta,
      live: {
        keysTested: liveSim ? simReport.keyboard.testedCodes.length : Object.keys(keyCounts).length,
        mouseClicks: liveSim ? simReport.mouse.clicks : clickSummary?.count ?? 0,
        keyDownCount: liveSim ? simReport.keyboard.keyDownCount : keyDownCount,
        reportCount: reports.length,
      },
    });
  }, [simMode, simReport, devices.length, keyCounts, keyDownCount, clickSummary?.count, lastTestMeta, reports.length]);

  /* ------------------------- Abgeleitete Werte ------------------------- */

  const effectiveClick = useMemo(() => {
    if (simMode && simReport) {
      return {
        count: simReport.mouse.clicks,
        doubleClickCount: simReport.mouse.doubleClickCount,
        peakCps: simReport.mouse.peakCps,
        pollingHz: simReport.mouse.pollingHz,
      };
    }
    return {
      count: clickSummary?.count ?? 0,
      doubleClickCount: doubleClicks.length,
      peakCps: clickSummary?.peakCps ?? 0,
      pollingHz: polling?.estimatedHz ?? 0,
    };
  }, [simMode, simReport, clickSummary, doubleClicks.length, polling?.estimatedHz]);

  const filteredReports = useMemo(() => filterReports(reports, { query: reportQuery, includeSimulated: includeSimReports }), [reports, reportQuery, includeSimReports]);
  const comparison = useMemo(() => {
    const a = reports.find((r) => r.id === compareA);
    const b = reports.find((r) => r.id === compareB);
    return a && b && a.id !== b.id ? compareInputReports(a, b) : null;
  }, [reports, compareA, compareB]);

  const comboNow = useMemo(() => [...pressedCodes].sort().map(labelForKeyCode).join(' + '), [pressedCodes]);
  const testedKeys = Object.keys(keyCounts).length;
  const lastReport = reports[0] ?? null;

  const navSections = useMemo(() => {
    if (simMode) {
      return [{ id: 'overview', label: t('Simulation', 'Simulation'), icon: <FlaskConical size={15} />, badge: 'SIM' }];
    }
    return [
      { id: 'overview', label: t('Übersicht & Geräte', 'Overview & devices'), icon: <Activity size={15} /> },
      { id: 'keyboard', label: t('Tastatur', 'Keyboard'), icon: <Keyboard size={15} />, badge: testedKeys || undefined },
      { id: 'mouse', label: t('Maus', 'Mouse'), icon: <Mouse size={15} />, badge: effectiveClick.count || undefined },
      { id: 'reaction', label: t('Reaktion & Hotkeys', 'Reaction & hotkeys'), icon: <Timer size={15} /> },
      { id: 'reports', label: t('Berichte & Vergleich', 'Reports & comparison'), icon: <ClipboardList size={15} />, badge: reports.length || undefined },
      { id: 'settings', label: t('Profile & Einstellungen', 'Profiles & settings'), icon: <SettingsIcon size={15} /> },
    ];
  }, [simMode, t, testedKeys, effectiveClick.count, reports.length]);

  /* ------------------------- Render-Helfer ------------------------- */

  const resetBtn = (
    <button type="button" className="g-btn ghost sm" onClick={resetSession} title={t('Alle aktuellen Messwerte zurücksetzen', 'Reset all current measurements')}>
      <RotateCcw size={13} /> {t('Sitzung zurücksetzen', 'Reset session')}
    </button>
  );

  const simToggleBtn = (
    <button
      type="button"
      className={`g-btn sm ${simMode ? 'active' : 'ghost'}`}
      onClick={toggleSimulation}
      title={t('Simulationsmodus mit klar gekennzeichneten synthetischen Daten', 'Simulation mode with clearly marked synthetic data')}
    >
      <FlaskConical size={13} /> {simMode ? t('Simulation beenden', 'End simulation') : t('Simulation', 'Simulation')}
    </button>
  );

  /* ------------------------- Simulation ------------------------- */

  const renderSimulation = () => {
    const rep = simReport;
    return (
      <>
        <SimBanner
          text={t(
            'Simulationsmodus aktiv: Alle angezeigten Werte sind synthetische, reproduzierbare Testdaten. Es wurde keine reale Tastatur oder Maus gemessen; echte Eingaben sind deaktiviert.',
            'Simulation mode active: all shown values are synthetic, reproducible test data. No real keyboard or mouse was measured; real input is disabled.',
          )}
        />
        <div className="g-grid g-grid-4">
          <MetricCard label={t('Getestete Tasten', 'Tested keys')} value={rep?.keyboard.testedCodes.length ?? 0} tone="accent" />
          <MetricCard label={t('Tastendrücke', 'Key presses')} value={rep?.keyboard.keyDownCount ?? 0} sub={t('max. gleichzeitig', 'max. simultaneous') + `: ${rep?.keyboard.maxSimultaneous ?? 0}`} />
          <MetricCard label={t('Mausklicks', 'Mouse clicks')} value={rep?.mouse.clicks ?? 0} sub={`${t('Doppelklick-Intervalle', 'double-click intervals')}: ${rep?.mouse.doubleClickCount ?? 0}`} />
          <MetricCard label={t('Spitzen-Klickrate', 'Peak click rate')} value={formatNumber(rep?.mouse.peakCps ?? 0, 1)} unit="/s" />
          <MetricCard label={t('Pointer-Rate (Browser)', 'Pointer rate (browser)')} value={formatNumber(rep?.mouse.pollingHz ?? 0, 0)} unit="Hz" sub={`Median ${formatNumber(rep?.mouse.pollingMedianMs ?? 0, 2)} ms`} />
          <MetricCard label={t('Ereignis-Latenz', 'Event latency')} value={formatNumber(rep?.mouse.latencyMeanMs ?? 0, 1)} unit="ms" sub={`P95 ${formatNumber(rep?.mouse.latencyP95Ms ?? 0, 1)} ms`} tone="ok" />
          <MetricCard label={t('Reaktionszeit (Mittel)', 'Reaction time (mean)')} value={formatNumber(rep?.reaction.meanMs ?? 0, 1)} unit="ms" sub={`Median ${formatNumber(rep?.reaction.medianMs ?? 0, 1)} ms`} />
          <MetricCard label={t('Wiederholrate (OS)', 'Repeat rate (OS)')} value={formatNumber(rep?.repeat.hz ?? 0, 1)} unit="Hz" />
        </div>
        <Panel
          title={t('Synthetischer Bericht', 'Synthetic report')}
          hint={`${t('Seed', 'Seed')} 20261228 · ${rep ? formatLocalTime(rep.createdAt) : '—'}`}
          actions={
            <>
              <button
                type="button"
                className="g-btn sm ghost"
                onClick={() => {
                  const seed = Math.floor(Math.random() * 1_000_000_000);
                  const next = makeSimulatedReport(seed);
                  simReportRef.current = next;
                  setSimReport(next);
                }}
              >
                <RefreshCw size={13} /> {t('Neue Simulationsdaten', 'New simulation data')}
              </button>
              <button type="button" className="g-btn sm primary" onClick={saveCurrentReport}>
                <ClipboardList size={13} /> {t('Als Testbericht speichern', 'Save as test report')}
              </button>
            </>
          }
        >
          {rep ? (
            <div className="g-col">
              <Notice tone="warn">
                {t(
                  'Kennzeichnung: simuliert = true. Dieser Bericht enthält keine Messung an Hardware und darf nicht als reale Geräteleistung bewertet werden.',
                  'Marking: simulated = true. This report contains no hardware measurement and must not be rated as real device performance.',
                )}
              </Notice>
              <dl className="g-kv">
                <dt>{t('Gerät/Profil', 'Device/profile')}</dt>
                <dd>{rep.deviceLabel}</dd>
                <dt>{t('Getestete Codes', 'Tested codes')}</dt>
                <dd className="g-mono">{rep.keyboard.testedCodes.join(', ')}</dd>
                <dt>{t('Rollover-Hinweis', 'Rollover note')}</dt>
                <dd>{rep.keyboard.rolloverNote}</dd>
                <dt>{t('Mausbewegungs-Samples', 'Mouse movement samples')}</dt>
                <dd>{rep.mouse.movementSamples}</dd>
                <dt>{t('Polling-Lücken', 'Polling gaps')}</dt>
                <dd>{rep.mouse.pollingGaps}</dd>
                <dt>{t('Tasten-Wiederholung', 'Key repeat')}</dt>
                <dd>{formatNumber(rep.repeat.hz, 1)} Hz · {formatNumber(rep.repeat.medianIntervalMs, 1)} ms · {rep.repeat.count} {t('Intervalle', 'intervals')}</dd>
                <dt>{t('Hinweis', 'Note')}</dt>
                <dd>{rep.notes}</dd>
              </dl>
              <div className="g-row">
                <button type="button" className="g-btn sm" onClick={() => void exportReport(rep, 'json')}>
                  <Download size={13} /> JSON
                </button>
                <button type="button" className="g-btn sm" onClick={() => void exportReport(rep, 'csv')}>
                  <Download size={13} /> CSV
                </button>
                <button type="button" className="g-btn sm" onClick={() => void exportReport(rep, 'txt')}>
                  <Download size={13} /> {t('Text', 'Text')}
                </button>
              </div>
            </div>
          ) : (
            <EmptyState title={t('Keine Simulationsdaten', 'No simulation data')} />
          )}
        </Panel>
      </>
    );
  };

  /* ------------------------- Übersicht ------------------------- */

  const renderOverview = () => (
    <>
      <PageHead
        kicker="NERO GAMING"
        title="NeroInput"
        description={t(
          'Maus- und Tastaturdiagnose mit echten DOM-Eingabeereignissen, Messberichten und klar gekennzeichnetem Simulationsmodus.',
          'Mouse and keyboard diagnostics with real DOM input events, reports and a clearly marked simulation mode.',
        )}
        actions={
          <>
            <button type="button" className="g-btn primary sm" onClick={() => setSection('keyboard')}>
              <Keyboard size={14} /> {t('Tastatur testen', 'Test keyboard')}
            </button>
            <button type="button" className="g-btn sm" onClick={() => setSection('mouse')}>
              <Mouse size={14} /> {t('Maus testen', 'Test mouse')}
            </button>
            {resetBtn}
          </>
        }
      />
      <div className="g-grid g-grid-4">
        <MetricCard label={t('Erkannte Eingabegeräte', 'Detected input devices')} value={devices.length} sub={deviceAt ? formatLocalTime(deviceAt) : t('wird geladen', 'loading')} tone="accent" />
        <MetricCard label={t('Getestete Tasten', 'Tested keys')} value={testedKeys} sub={`${keyDownCount} ${t('Drücke', 'presses')}`} />
        <MetricCard label={t('Mausklicks', 'Mouse clicks')} value={effectiveClick.count} sub={`${t('max.', 'peak')} ${formatNumber(effectiveClick.peakCps, 1)}/s`} />
        <MetricCard label={t('Gespeicherte Berichte', 'Saved reports')} value={reports.length} sub={lastTestMeta ? formatLocalTime(lastTestMeta.at) : t('noch keine', 'none yet')} />
      </div>

      {lastTestMeta && (
        <Notice tone={lastTestMeta.simulated ? 'warn' : 'ok'}>
          {t('Letzter Test', 'Last test')}: {formatLocalTime(lastTestMeta.at)} · {lastTestMeta.simulated ? t('SIMULIERT', 'SIMULATED') : t('echte Eingaben', 'real input')} · {lastTestMeta.keysTested} {t('Tasten', 'keys')} · {lastTestMeta.mouseClicks} {t('Klicks', 'clicks')}
        </Notice>
      )}

      <div className="g-grid g-grid-2">
        <Panel
          title={t('Eingabegeräte (Windows PnP)', 'Input devices (Windows PnP)')}
          hint={t('Nur lesende Abfrage über CIM; keine Treiber, keine Hintergrunddienste.', 'Read-only CIM query; no drivers, no background services.')}
          actions={
            <button type="button" className="g-btn sm ghost" onClick={() => void refreshDevices()} disabled={deviceLoading}>
              <RefreshCw size={13} className={deviceLoading ? 'n-spin' : ''} /> {t('Aktualisieren', 'Refresh')}
            </button>
          }
        >
          {deviceError ? (
            <Notice tone="warn">{de ? 'Geräteabfrage nicht verfügbar: ' : 'Device query unavailable: '}{deviceError}</Notice>
          ) : devices.length === 0 ? (
            <EmptyState title={deviceLoading ? t('Geräte werden gelesen …', 'Reading devices …') : t('Keine Eingabegeräte gefunden', 'No input devices found')} text={t('PnP-Geräteklassen Mouse/Keyboard/HID/USB.', 'PnP classes Mouse/Keyboard/HID/USB.')} />
          ) : (
            <div className="g-table-wrap">
              <table className="g-table">
                <thead>
                  <tr>
                    <th>{t('Gerät', 'Device')}</th>
                    <th>{t('Hersteller', 'Manufacturer')}</th>
                    <th>{t('Klasse', 'Class')}</th>
                  </tr>
                </thead>
                <tbody>
                  {devices.slice(0, 14).map((d) => (
                    <tr key={`${d.instanceId}-${d.name}`}>
                      <td>{d.name}</td>
                      <td className="g-muted">{d.manufacturer || '—'}</td>
                      <td><Pill>{d.pnpClass || '—'}</Pill></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {devices.length > 14 && <div className="g-small g-muted ni-mt">{t(`… und ${devices.length - 14} weitere Geräte`, `… and ${devices.length - 14} more devices`)}</div>}
        </Panel>

        <Panel title={t('Messpfad und Grenzen', 'Measurement path and limits')}>
          <div className="g-col">
            <Notice tone="info">
              <Info size={15} />
              <span>
                {t(
                  'NeroInput empfängt Tastatur- und Mausereignisse über das Windows-/Chromium-Eingabesystem (DOM-Events). Es liest keine Raw-Input-Geräte direkt aus und installiert keine Treiber.',
                  'NeroInput receives keyboard and mouse events through the Windows/Chromium input path (DOM events). It does not read raw input devices directly and installs no drivers.',
                )}
              </span>
            </Notice>
            <div className="ni-cap-list">
              <div><CheckCircle2 size={14} /> {t('Pointer Events', 'Pointer Events')}: <Pill tone="ok">{t('verfügbar', 'available')}</Pill></div>
              <div><CheckCircle2 size={14} /> {t('Koaleszierte Pointer-Events', 'Coalesced pointer events')}: <Pill tone={typeof PointerEvent !== 'undefined' && 'getCoalescedEvents' in PointerEvent.prototype ? 'ok' : 'warn'}>{typeof PointerEvent !== 'undefined' && 'getCoalescedEvents' in PointerEvent.prototype ? t('verfügbar', 'available') : t('nicht verfügbar', 'unavailable')}</Pill></div>
              <div><CheckCircle2 size={14} /> {t('Tastatur-Layoutkarte', 'Keyboard layout map')}: <Pill tone={layoutMap ? 'ok' : 'warn'}>{layoutMap ? t('verfügbar', 'available') : layoutError || t('nicht verfügbar', 'unavailable')}</Pill></div>
              <div><CheckCircle2 size={14} /> {t('Browser-Pointer-Rate', 'Browser pointer rate')}: <Pill tone="accent">{formatNumber(polling?.estimatedHz ?? 0, 0)} Hz</Pill></div>
            </div>
            <div className="ni-cap-list">
              <div><AlertTriangle size={14} /> {t('Hardware-Polling, NKRO/Ghosting und physische Latenz sind mit DOM-Events nicht beweisbar.', 'Hardware polling, NKRO/ghosting and physical latency cannot be proven with DOM events.')}</div>
              <div><AlertTriangle size={14} /> {t('Keine Makros, keine Automatisierung, keine Umgehung von Anti-Cheat-Systemen.', 'No macros, no automation, no anti-cheat bypass.')}</div>
            </div>
            <div className="g-row">
              <button type="button" className="g-btn sm" onClick={() => setSection('reports')}><ClipboardList size={13} /> {t('Berichte öffnen', 'Open reports')}</button>
              <button type="button" className="g-btn sm" onClick={() => setSection('reaction')}><Target size={13} /> {t('Reaktionstest', 'Reaction test')}</button>
              <button type="button" className="g-btn sm ghost" onClick={() => void exportDiagnostics()}><Download size={13} /> {t('Diagnose', 'Diagnostics')}</button>
            </div>
          </div>
        </Panel>
      </div>

      <Panel title={t('Letzte Tastenereignisse', 'Recent key events')} actions={<span className="g-small g-muted">{t('Drücke eine Taste, um die Live-Erkennung zu starten.', 'Press a key to start live detection.')}</span>}>
        {keyEvents.length === 0 ? (
          <EmptyState title={t('Noch keine Eingaben erfasst', 'No input captured yet')} text={t('Öffne „Tastatur“ oder „Maus“ und teste die Geräte.', 'Open "Keyboard" or "Mouse" and test the devices.')} />
        ) : (
          <div className="g-list">
            {keyEvents.slice(0, 6).map((ev, i) => (
              <div key={`${ev.at}-${ev.code}-${i}`} className="g-list-row">
                <Pill tone="accent">{ev.code}</Pill>
                <span className="g-mono">{ev.key}</span>
                <span className="g-muted g-small">{labelForKeyCode(ev.code)}</span>
                <span className="g-muted g-small ni-ml-auto">{formatLocalTime(ev.at)}</span>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </>
  );

  /* ------------------------- Tastatur ------------------------- */

  const renderKeyboard = () => (
    <>
      <PageHead
        kicker={t('TASTATUR', 'KEYBOARD')}
        title={t('Interaktive Tastaturdiagnose', 'Interactive keyboard diagnostics')}
        description={t(
          'Physische Tasten über event.code testen: Einzeltasten, gleichzeitige Drücke, unbekannte Codes, hotkeys und OS-Wiederholrate.',
          'Test physical keys via event.code: single keys, simultaneous presses, unknown codes, hotkeys and OS repeat rate.',
        )}
        actions={resetBtn}
      />
      <div className="g-grid g-grid-4">
        <MetricCard label={t('Getestete Tasten', 'Tested keys')} value={testedKeys} sub={`${ALL_KEYS.length} ${t('bekannte Codes', 'known codes')}`} tone="accent" />
        <MetricCard label={t('Tastendrücke', 'Key presses')} value={keyDownCount} />
        <MetricCard label={t('Max. gleichzeitig', 'Max. simultaneous')} value={maxSimultaneous} sub={pressedCodes.length ? `${pressedCodes.length} ${t('aktuell', 'current')}` : t('aktuell: 0', 'current: 0')} tone={maxSimultaneous >= 6 ? 'ok' : 'default'} />
        <MetricCard label={t('Unbekannte Codes', 'Unknown codes')} value={unknownCodes.length} sub={unknownCodes.slice(0, 2).join(', ') || '—'} tone={unknownCodes.length ? 'warn' : 'default'} />
      </div>

      <Panel
        title={t('Live-Tastatur', 'Live keyboard')}
        hint={t('Aktive Tasten leuchten grün; getestete Tasten zeigen die Drückanzahl.', 'Active keys glow green; tested keys show press count.')}
        actions={
          layoutMap ? (
            <Pill tone="ok">{t('Layoutkarte aktiv', 'Layout map active')}</Pill>
          ) : (
            <Pill tone="warn">{layoutError || t('Layoutkarte nicht verfügbar', 'Layout map unavailable')}</Pill>
          )
        }
      >
        <div className="ni-keyboard" aria-label={t('Tastaturansicht', 'Keyboard view')}>
          {KEY_ROWS.map((row, r) => (
            <div className="ni-key-row" key={r}>
              {row.map((k) => {
                const pressed = pressedCodes.includes(k.code);
                const count = keyCounts[k.code] || 0;
                return (
                  <div
                    key={k.code}
                    className={`ni-key ${pressed ? 'pressed' : ''} ${count ? 'tested' : ''}`}
                    style={{ flexGrow: k.flex ?? 1 }}
                    title={`${k.code}${layoutMap?.[k.code] ? ` · Layout: ${layoutMap[k.code]}` : ''}`}
                  >
                    <span className="ni-key-label">{k.label}</span>
                    {layoutMap?.[k.code] && layoutMap[k.code].toLowerCase() !== k.label.toLowerCase() && (
                      <span className="ni-key-layout">{layoutMap[k.code]}</span>
                    )}
                    {count > 0 && <span className="ni-key-count">{count}</span>}
                  </div>
                );
              })}
            </div>
          ))}
          <div className="ni-extra-keys">
            {EXTRA_KEYS.map((k) => {
              const pressed = pressedCodes.includes(k.code);
              const count = keyCounts[k.code] || 0;
              return (
                <div key={k.code} className={`ni-key ni-key-extra ${pressed ? 'pressed' : ''} ${count ? 'tested' : ''}`} title={k.code}>
                  <span className="ni-key-label">{k.label}</span>
                  {count > 0 && <span className="ni-key-count">{count}</span>}
                </div>
              );
            })}
          </div>
        </div>
        <div className="ni-key-legend g-small g-muted">
          <span><i className="ni-swatch tested" /> {t('getestet', 'tested')}</span>
          <span><i className="ni-swatch pressed" /> {t('gedrückt', 'pressed')}</span>
          <span>{t('Code-Beispiel', 'Code example')}: <span className="g-mono">{lastKey?.code ?? '—'}</span> → {t('Taste', 'key')}: <span className="g-mono">{lastKey?.key ?? '—'}</span></span>
          {unknownCodes.length > 0 && <span className="ni-warn-text">{t('Unbekannt', 'Unknown')}: <span className="g-mono">{unknownCodes.join(', ')}</span></span>}
        </div>
      </Panel>

      <div className="g-grid g-grid-2">
        <Panel
          title={t('Rollover- / Ghosting-Test', 'Rollover / ghosting test')}
          hint={t('Halte mehrere Tasten gleichzeitig (z. B. W, A, S, D, Shift, Space) und beobachte, welche ankommen.', 'Hold several keys at once (e.g. W, A, S, D, Shift, Space) and watch which arrive.')}
          actions={<button type="button" className="g-btn sm ghost" onClick={resetRollover}><RotateCcw size={13} /> {t('Rollover zurücksetzen', 'Reset rollover')}</button>}
        >
          <div className="g-col">
            <div className="g-row">
              <Pill tone={maxSimultaneous >= 6 ? 'ok' : maxSimultaneous >= 3 ? 'warn' : 'default'}>{t('Max. gleichzeitig', 'Max. simultaneous')}: {maxSimultaneous}</Pill>
              <Pill tone={pressedCodes.length ? 'accent' : 'default'}>{t('Aktuell', 'Current')}: {pressedCodes.length}</Pill>
            </div>
            <div className="ni-pressed-chips">
              {pressedCodes.length === 0 ? (
                <span className="g-muted g-small">{t('Keine Taste gedrückt.', 'No key held.')}</span>
              ) : (
                pressedCodes.map((code) => (
                  <span key={code} className="ni-chip active">{labelForKeyCode(code)} <small>{code}</small></span>
                ))
              )}
            </div>
            <Notice tone={maxSimultaneous >= 6 ? 'ok' : 'warn'}>{rolloverNoteFor(maxSimultaneous, lang)}</Notice>
            <p className="g-small g-muted ni-text">
              {t(
                'Der Test erfasst alle keydown/keyup-Ereignisse, die Windows und Chromium an die App weitergeben. Verlorene oder vertauschte Tasten (Ghosting) können sowohl von der Tastaturhardware als auch von USB-Hub, Treiber, Layout oder Browser begrenzt werden. Ein bestandener Test beweist daher keine NKRO-Hardware.',
                'The test records all keydown/keyup events passed by Windows and Chromium to the app. Lost or swapped keys (ghosting) can be limited by keyboard hardware, USB hub, driver, layout or browser. Passing the test therefore does not prove NKRO hardware.',
              )}
            </p>
            {(repeatInfo.count > 0 || repeatInfo.hz > 0 || repeatRef.current.intervals.length > 0) && (
              <div className="g-small g-muted">
                {t('Wiederholrate der zuletzt gehaltenen Taste (OS)', 'Repeat rate of last held key (OS)')}: <strong>{formatNumber(repeatInfo.hz, 1)} Hz</strong> · {formatNumber(repeatInfo.medianIntervalMs, 1)} ms · {de ? `${repeatInfo.count} Intervalle` : `${repeatInfo.count} intervals`}
              </div>
            )}
          </div>
        </Panel>

        <Panel title={t('Hotkeys und letzte Ereignisse', 'Hotkeys and recent events')} hint={comboNow ? `${t('Aktuelle Kombination', 'Current combination')}: ${comboNow}` : t('Mehrere Tasten gleichzeitig drücken, um eine Kombination zu sehen.', 'Press multiple keys at once to see a combination.')}>
          <div className="g-col">
            <div className="ni-pressed-chips">
              {hotkeys.length === 0 ? (
                <span className="g-muted g-small">{t('Noch keine Kombinationen erfasst.', 'No combinations captured yet.')}</span>
              ) : (
                hotkeys.map((h) => <span key={h} className="ni-chip">{h}</span>)
              )}
            </div>
            <div className="g-table-wrap">
              <table className="g-table">
                <thead>
                  <tr><th>{t('Zeit', 'Time')}</th><th>code</th><th>key</th><th>{t('Art', 'Type')}</th></tr>
                </thead>
                <tbody>
                  {keyEvents.length === 0 ? (
                    <tr><td colSpan={4} className="g-muted">{t('Noch keine Tastenereignisse.', 'No key events yet.')}</td></tr>
                  ) : (
                    keyEvents.slice(0, 8).map((ev, i) => (
                      <tr key={`${ev.at}-${ev.code}-${i}`}>
                        <td className="g-small g-muted">{formatLocalTime(ev.at)}</td>
                        <td className="g-mono">{ev.code}</td>
                        <td className="g-mono">{ev.key}</td>
                        <td>{ev.repeat ? <Pill tone="warn">{t('Wiederholung', 'repeat')}</Pill> : <Pill>{t('Drücken', 'down')}</Pill>}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <button type="button" className="g-btn sm" onClick={() => { setKeyEvents([]); setHotkeys([]); }}><RotateCcw size={13} /> {t('Ereignisliste leeren', 'Clear event list')}</button>
          </div>
        </Panel>
      </div>
    </>
  );

  /* ------------------------- Maus ------------------------- */

  const renderMouse = () => {
    const c = settings.doubleClickMs;
    return (
      <>
        <PageHead
          kicker={t('MAUS', 'MOUSE')}
          title={t('Mausdiagnose und Bewegungsanalyse', 'Mouse diagnostics and movement analysis')}
          description={t(
            'Klicktest, Doppelklick-Intervalle, Mausrad, Seitentasten, Bewegungsverlauf, Pointer-Rate und Ereignis-Latenz.',
            'Click test, double-click intervals, wheel, side buttons, movement trail, pointer rate and event latency.',
          )}
          actions={resetBtn}
        />
        <div className="g-grid g-grid-4">
          <MetricCard label={t('Mausklicks', 'Mouse clicks')} value={clickSummary?.count ?? 0} sub={`${clickSummary?.avgCps ? formatNumber(clickSummary.avgCps, 1) : '0'} ${t('Ø Klicks/s', 'avg clicks/s')}`} tone="accent" />
          <MetricCard label={t('Spitzen-Klickrate', 'Peak click rate')} value={formatNumber(clickSummary?.peakCps ?? 0, 1)} unit="/s" />
          <MetricCard label={t('Doppelklick-Intervalle', 'Double-click intervals')} value={doubleClicks.length} sub={`<= ${c} ms`} tone={doubleClicks.length ? 'warn' : 'default'} />
          <MetricCard label={t('Mausrad-Ereignisse', 'Wheel events')} value={wheelCount} sub={lastWheel ? `ΔY ${formatNumber(lastWheel.deltaY, 0)}` : '—'} />
          <MetricCard label={t('Pointer-Rate (Browser)', 'Pointer rate (browser)')} value={formatNumber(polling?.estimatedHz ?? 0, 0)} unit="Hz" sub={polling ? `Median ${formatNumber(polling.medianIntervalMs, 2)} ms` : t('Maus bewegen', 'move the mouse')} tone="ok" />
          <MetricCard label={t('Ereignis-Latenz (Mittel)', 'Event latency (mean)')} value={formatNumber(latencyStats.mean, 2)} unit="ms" sub={`P95 ${formatNumber(latencyStats.p95, 2)} ms`} />
          <MetricCard label={t('Bewegungs-Samples', 'Movement samples')} value={moveTsRef.current.length} />
          <MetricCard label={t('Lücken', 'Gaps')} value={polling?.gapCount ?? 0} sub={polling ? `> ${polling.gapThresholdMs} ms` : '—'} tone={(polling?.gapCount ?? 0) > 0 ? 'warn' : 'default'} />
        </div>

        <div className="g-grid g-grid-2">
          <Panel
            title={t('Klick- und Bewegungsfläche', 'Click and movement pad')}
            hint={t('Links-, Mittel-, Rechtsklick und Seitentasten (3/4) hier ausführen; Mausrad über der Fläche drehen.', 'Click left, middle, right and side buttons (3/4) here; scroll wheel over the pad.')}
          >
            <div
              ref={mousePadRef}
              className="ni-pad"
              onPointerMove={handlePadMove}
              onPointerDown={handlePadDown}
              onContextMenu={(e) => e.preventDefault()}
              aria-label={t('Maus-Testfläche', 'Mouse test pad')}
            >
              <svg className="ni-pad-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <line x1="50" y1="0" x2="50" y2="100" stroke="rgba(255,255,255,0.08)" strokeWidth="0.3" />
                <line x1="0" y1="50" x2="100" y2="50" stroke="rgba(255,255,255,0.08)" strokeWidth="0.3" />
                <circle cx="50" cy="50" r="22" fill="none" stroke="rgba(0,255,0,0.12)" strokeWidth="0.4" strokeDasharray="1.5 1.5" />
                {trail.length > 1 && (
                  <polyline
                    points={trail.map((p) => `${((p.nx + 1) * 50).toFixed(2)},${((p.ny + 1) * 50).toFixed(2)}`).join(' ')}
                    fill="none"
                    stroke="#00FF00"
                    strokeWidth="0.9"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    opacity="0.85"
                  />
                )}
                {mousePos && <circle cx={(mousePos.nx + 1) * 50} cy={(mousePos.ny + 1) * 50} r="1.7" fill="#00FF00" stroke="#04130b" strokeWidth="0.5" />}
              </svg>
              <div className="ni-pad-hint g-small">
                {mousePos ? `${t('X', 'X')} ${formatNumber(mousePos.nx, 2)} · ${t('Y', 'Y')} ${formatNumber(mousePos.ny, 2)} · ${formatNumber(mousePos.speed, 0)} px/s` : t('Maus hierher bewegen und klicken', 'Move mouse here and click')}
              </div>
            </div>
            <div className="ni-mouse-buttons">
              {[0, 1, 2, 3, 4].map((b) => (
                <div key={b} className={`ni-mouse-btn ${(clickCounts[b] || 0) > 0 ? 'tested' : ''}`}>
                  <span>{buttonName(b, lang)}</span>
                  <strong>{clickCounts[b] || 0}</strong>
                </div>
              ))}
            </div>
          </Panel>

          <Panel
            title={t('Doppelklick und Klickfrequenz', 'Double-click and click frequency')}
            hint={t(`Doppelklick gilt bei gleicher Taste innerhalb von ${c} ms (einstellbar).`, `Double-click applies to the same button within ${c} ms (configurable).`)}
            actions={<button type="button" className="g-btn sm ghost" onClick={() => { allClicksRef.current = []; clickTsRef.current = {}; doubleClickCountRef.current = 0; setClickSummary(null); setClickCounts({}); setDoubleClicks([]); }}>{t('Klicks zurücksetzen', 'Reset clicks')}</button>}
          >
            <div className="g-col">
              <div className="g-grid g-grid-3">
                <MetricCard label={t('Ø Intervall', 'Mean interval')} value={formatNumber(clickSummary?.meanIntervalMs ?? 0, 1)} unit="ms" />
                <MetricCard label={t('Median Intervall', 'Median interval')} value={formatNumber(clickSummary?.medianIntervalMs ?? 0, 1)} unit="ms" />
                <MetricCard label={t('Min. Intervall', 'Min interval')} value={formatNumber(clickSummary?.minIntervalMs ?? 0, 1)} unit="ms" />
              </div>
              <div className="g-section-title">{t('Gemessene Doppelklick-Intervalle', 'Measured double-click intervals')}</div>
              {doubleClicks.length === 0 ? (
                <EmptyState title={t('Noch keine Doppelklicks erkannt', 'No double-clicks detected yet')} text={t('Schnell zweimal mit derselben Maustaste auf die Testfläche klicken.', 'Quickly click the test pad twice with the same mouse button.')} />
              ) : (
                <div className="g-list g-scroll">
                  {doubleClicks.slice(0, 12).map((dc, i) => (
                    <div key={`${dc.at}-${i}`} className="g-list-row">
                      <Pill tone="warn">{buttonName(dc.button, lang)}</Pill>
                      <span className="g-mono">{formatNumber(dc.intervalMs, 1)} ms</span>
                      <span className="g-small g-muted ni-ml-auto">{formatLocalTime(dc.at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Panel>
        </div>

        <div className="g-grid g-grid-2">
          <Panel
            title={t('Pointer-Rate, Aussetzer und Bewegungsverlauf', 'Pointer rate, dropouts and movement trail')}
            hint={t('Browser-gemessene Ereignisrate aus pointermove-Zeitstempeln; keine Garantie für die Hardware-Pollingrate.', 'Browser-measured event rate from pointermove timestamps; not a guarantee for hardware polling rate.')}
            actions={<button type="button" className="g-btn sm ghost" onClick={() => { moveTsRef.current = []; trailRef.current = []; setTrail([]); setPolling(null); setPollHistory([]); setMousePos(null); }}>{t('Bewegung zurücksetzen', 'Reset movement')}</button>}
          >
            <div className="g-col">
              <div className="g-grid g-grid-4">
                <MetricCard label={t('Geschätzte Rate', 'Estimated rate')} value={formatNumber(polling?.estimatedHz ?? 0, 0)} unit="Hz" tone="accent" />
                <MetricCard label={t('Median-Intervall', 'Median interval')} value={formatNumber(polling?.medianIntervalMs ?? 0, 2)} unit="ms" />
                <MetricCard label="P95" value={formatNumber(polling?.p95IntervalMs ?? 0, 2)} unit="ms" />
                <MetricCard label={t('Jitter (σ)', 'Jitter (σ)')} value={formatNumber(polling?.jitterMs ?? 0, 2)} unit="ms" />
              </div>
              <Sparkline values={pollHistory} label={t('Intervall-Verlauf', 'Interval history')} height={64} />
              <div className="g-small g-muted">
                {t('Letzte 80 Intervalle. Lücken', 'Last 80 intervals. Gaps')}: <strong>{polling?.gapCount ?? 0}</strong> {polling?.maxGapMs ? `(max. ${formatNumber(polling.maxGapMs, 1)} ms)` : ''} · {t('Schwelle', 'threshold')} {settings.pollGapMs} ms
              </div>
              <Notice tone="info">{t('Werte werden durch Windows-Zeitplanung, Browser-Event-Loop und Koaleszenz beeinflusst. Hohe Werte belegen keine Hardware-Pollingrate.', 'Values are influenced by Windows scheduling, browser event loop and coalescing. High values do not prove hardware polling rate.')}</Notice>
            </div>
          </Panel>

          <Panel
            title={t('Ereignis-Latenz (Software-Messung)', 'Event latency (software measurement)')}
            hint={t('Gemessen: Zeit vom DOM-Ereignis bis zum nächsten Paint (requestAnimationFrame). Enthält Event-Loop und Rendering.', 'Measured: time from DOM event to next paint (requestAnimationFrame). Includes event loop and rendering.')}
          >
            <div className="g-col">
              <div className="g-grid g-grid-4">
                <MetricCard label={t('Proben', 'Samples')} value={latencyStats.count} />
                <MetricCard label="Ø" value={formatNumber(latencyStats.mean, 2)} unit="ms" tone="ok" />
                <MetricCard label="P95" value={formatNumber(latencyStats.p95, 2)} unit="ms" />
                <MetricCard label={t('Spanne', 'Range')} value={`${formatNumber(latencyStats.min, 1)}–${formatNumber(latencyStats.max, 1)}`} unit="ms" />
              </div>
              <p className="g-small g-muted ni-text">
                {t(
                  'Diese Messung erfasst die software-seitige Verarbeitung in der App (Eingabe-Ereignis → Handler → nächster Frame). Sie misst nicht die physische Latenz von Schalter, USB/Bluetooth, Treiber oder Bildschirm und ist nicht mit Hardware-Latenzmessungen vergleichbar.',
                  'This measures software-side processing in the app (input event → handler → next frame). It does not measure physical latency of switches, USB/Bluetooth, driver or display and is not comparable to hardware latency tests.',
                )}
              </p>
              <button type="button" className="g-btn sm ghost" onClick={() => { latencyRef.current = []; setLatencyStats({ count: 0, mean: 0, p95: 0, min: 0, max: 0 }); }}><RotateCcw size={13} /> {t('Latenzproben zurücksetzen', 'Reset latency samples')}</button>
            </div>
          </Panel>
        </div>
      </>
    );
  };

  /* ------------------------- Reaktion ------------------------- */

  const renderReaction = () => (
    <>
      <PageHead
        kicker={t('REAKTION', 'REACTION')}
        title={t('Reaktionszeit, Hotkeys und Wiederholung', 'Reaction time, hotkeys and repeat rate')}
        description={t(
          'Reaktionszeitmessung per Leertaste, Enter oder Klick mit dokumentierter Methodik. Falsche frühe Eingaben werden als „zu früh“ gezählt.',
          'Reaction time via Space, Enter or click with documented method. Incorrect early input is counted as "too early".',
        )}
        actions={resetBtn}
      />
      <div className="g-grid g-grid-4">
        <MetricCard label={t('Gültige Versuche', 'Valid trials')} value={`${reactionSummary.validCount}/${reactionSummary.trialCount}`} sub={`${reactionSummary.earlyCount} ${t('zu früh', 'early')}`} tone="accent" />
        <MetricCard label={t('Mittelwert', 'Mean')} value={formatNumber(reactionSummary.meanMs, 1)} unit="ms" />
        <MetricCard label={t('Median', 'Median')} value={formatNumber(reactionSummary.medianMs, 1)} unit="ms" />
        <MetricCard label={t('Beste Zeit', 'Best time')} value={formatNumber(reactionSummary.bestMs, 1)} unit="ms" tone="ok" />
      </div>

      <div className="g-grid g-grid-2">
        <Panel
          title={t('Reaktionszeittest', 'Reaction time test')}
          hint={t(`Ziel: ${settings.reactionTrials} gültige Versuche. Nach dem Start zufällig 1,2–3,5 s warten, dann sofort drücken.`, `Target: ${settings.reactionTrials} valid trials. After start wait randomly 1.2–3.5 s, then press immediately.`)}
          actions={<button type="button" className="g-btn sm ghost" onClick={resetReaction}><RotateCcw size={13} /> {t('Test zurücksetzen', 'Reset test')}</button>}
        >
          <div className="g-col">
            <div
              className={`ni-target phase-${reactionPhase}`}
              role="button"
              tabIndex={0}
              onPointerDown={(e) => {
                e.preventDefault();
                if (reactionPhase === 'waiting' || reactionPhase === 'ready') triggerReaction();
                else startReactionTrial();
              }}
              onKeyDown={(e) => {
                if (e.code === 'Space' || e.code === 'Enter') {
                  e.preventDefault();
                  if (reactionPhase === 'waiting' || reactionPhase === 'ready') triggerReaction();
                  else startReactionTrial();
                }
              }}
              aria-label={t('Reaktionsziel', 'Reaction target')}
            >
              {reactionPhase === 'idle' && (
                <>
                  <Play size={26} />
                  <strong>{t('Runde starten', 'Start trial')}</strong>
                  <span>{t('Klicken oder Leertaste drücken', 'Click or press Space')}</span>
                </>
              )}
              {reactionPhase === 'waiting' && (
                <>
                  <Timer size={26} />
                  <strong>{t('Warten …', 'Wait …')}</strong>
                  <span>{t('Noch nicht drücken!', 'Do not press yet!')}</span>
                </>
              )}
              {reactionPhase === 'ready' && (
                <>
                  <Target size={28} />
                  <strong>{t('JETZT!', 'NOW!')}</strong>
                  <span>{t('Leertaste, Enter oder Klick', 'Space, Enter or click')}</span>
                </>
              )}
              {reactionPhase === 'result' && (
                <>
                  <CheckCircle2 size={26} />
                  <strong>{formatNumber(lastReactionMs ?? 0, 1)} ms</strong>
                  <span>{t('Klicken für nächste Runde', 'Click for next trial')}</span>
                </>
              )}
            </div>
            <div className="g-small g-muted">
              {t('Methodik', 'Method')}: {t(
                'Die Zielzeit startet, wenn das grüne Signal tatsächlich erscheint (performance.now() im selben Frame). Gemessen wird bis zum keydown/pointerdown des Nutzers. Das sind Software-Zeiten inklusive Browser- und Eingabegeräte-Latenz; kein Laborwert.',
                'The timer starts when the green signal actually appears (performance.now() in the same frame). It stops at the user keydown/pointerdown. These are software times including browser and input device latency; not a lab value.',
              )}
            </div>
            <div className="g-table-wrap">
              <table className="g-table">
                <thead>
                  <tr><th>#</th><th>{t('Ergebnis', 'Result')}</th><th>{t('Wert', 'Value')}</th></tr>
                </thead>
                <tbody>
                  {reactionTrials.length === 0 ? (
                    <tr><td colSpan={3} className="g-muted">{t('Noch keine Versuche.', 'No trials yet.')}</td></tr>
                  ) : (
                    reactionTrials.map((tr, i) => (
                      <tr key={i}>
                        <td>{i + 1}</td>
                        <td>{tr.early ? <Pill tone="warn">{t('zu früh', 'too early')}</Pill> : tr.correct ? <Pill tone="ok">{t('gültig', 'valid')}</Pill> : <Pill tone="err">{t('falsch', 'incorrect')}</Pill>}</td>
                        <td className="g-mono">{tr.early || !tr.correct ? '—' : `${formatNumber(tr.ms, 1)} ms`}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="g-small g-muted">
              {t('Streuung (σ)', 'Std. dev. (σ)')}: {formatNumber(reactionSummary.stdDevMs, 1)} ms · {t('Spanne', 'Range')}: {formatNumber(reactionSummary.minMs, 1)}–{formatNumber(reactionSummary.maxMs, 1)} ms · {t('Fehlerhaft', 'Incorrect')}: {reactionSummary.incorrectCount}
            </div>
          </div>
        </Panel>

        <div className="g-col">
          <Panel title={t('Hotkey-Test', 'Hotkey test')} hint={t('Mehrere Tasten gleichzeitig halten; Kombinationen werden fortlaufend erkannt.', 'Hold multiple keys at once; combinations are detected continuously.')}>
            <div className="g-col">
              <div className="ni-combo-display">
                <span className="g-small g-muted">{t('Aktuell gedrückt', 'Currently held')}</span>
                <strong>{comboNow || '—'}</strong>
                <div className="ni-pressed-chips">
                  {pressedCodes.length === 0 ? <span className="g-small g-muted">{t('Keine Taste gedrückt.', 'No key held.')}</span> : pressedCodes.map((c) => <span key={c} className="ni-chip active">{labelForKeyCode(c)}</span>)}
                </div>
              </div>
              <div className="g-section-title">{t('Erkannte Kombinationen', 'Detected combinations')}</div>
              <div className="ni-pressed-chips">
                {hotkeys.length === 0 ? <span className="g-small g-muted">{t('Noch keine Kombination erfasst.', 'No combination detected yet.')}</span> : hotkeys.map((h) => <span key={h} className="ni-chip">{h}</span>)}
              </div>
              <button type="button" className="g-btn sm ghost" onClick={() => setHotkeys([])}><RotateCcw size={13} /> {t('Kombinationen leeren', 'Clear combinations')}</button>
            </div>
          </Panel>
          <Panel title={t('Tasten-Wiederholrate (OS)', 'Key repeat rate (OS)')} hint={t('Eine Taste gedrückt halten. Gemessen wird der Abstand der Wiederholungsereignisse (keydown mit repeat=true).', 'Hold a key down. Measures the interval of repeat events (keydown with repeat=true).')}>
            <div className="g-grid g-grid-3">
              <MetricCard label={t('Rate', 'Rate')} value={formatNumber(repeatInfo.hz, 1)} unit="Hz" tone="accent" />
              <MetricCard label={t('Median', 'Median')} value={formatNumber(repeatInfo.medianIntervalMs, 1)} unit="ms" />
              <MetricCard label={t('Intervalle', 'Intervals')} value={repeatInfo.count} />
            </div>
            <p className="g-small g-muted ni-text ni-mt">
              {t('Das ist die Wiederholrate der Windows-Tastatureinstellung bzw. des Geräts, nicht die USB-Pollingrate. Sie kann je nach Tastatur und Windows-Einstellung abweichen.', 'This is the Windows key repeat setting / device repeat rate, not the USB polling rate. It can vary by keyboard and Windows setting.')}
            </p>
          </Panel>
        </div>
      </div>
    </>
  );

  /* ------------------------- Berichte ------------------------- */

  const renderReports = () => (
    <>
      <PageHead
        kicker={t('BERICHTE', 'REPORTS')}
        title={t('Testberichte, Vergleich und Export', 'Test reports, comparison and export')}
        description={t(
          'Berichte werden lokal gespeichert und können als JSON, CSV oder Text exportiert und wieder importiert werden. Simulierte Berichte sind dauerhaft markiert.',
          'Reports are stored locally and can be exported/imported as JSON, CSV or text. Simulated reports are permanently marked.',
        )}
        actions={
          <>
            <button type="button" className="g-btn primary sm" onClick={() => saveCurrentReport()}><ClipboardList size={14} /> {t('Aktuellen Bericht speichern', 'Save current report')}</button>
            {resetBtn}
          </>
        }
      />
      <Panel
        title={t('Gespeicherte Berichte', 'Saved reports')}
        hint={t(`${reports.length} gespeichert (max. 80)`, `${reports.length} saved (max. 80)`)}
        actions={
          <>
            <button type="button" className="g-btn sm" onClick={() => void exportAllCsv()}><Download size={13} /> CSV</button>
            <button type="button" className="g-btn sm" onClick={() => void importReports()}><Upload size={13} /> {t('Importieren', 'Import')}</button>
            <button type="button" className="g-btn sm ghost" onClick={() => void exportDiagnostics()}><Download size={13} /> {t('Diagnose', 'Diagnostics')}</button>
          </>
        }
      >
        <div className="g-col">
          <div className="g-row">
            <input className="g-input ni-search" placeholder={t('Berichte durchsuchen (Gerät, Notiz, ID) …', 'Search reports (device, note, ID) …')} value={reportQuery} onChange={(e) => setReportQuery(e.target.value)} />
            <label className="g-row g-small g-muted ni-inline-check">
              <input type="checkbox" checked={includeSimReports} onChange={(e) => setIncludeSimReports(e.target.checked)} /> {t('Simulierte anzeigen', 'Show simulated')}
            </label>
          </div>
          {filteredReports.length === 0 ? (
            <EmptyState
              title={reports.length === 0 ? t('Noch keine Berichte gespeichert', 'No reports saved yet') : t('Keine Treffer', 'No matches')}
              text={reports.length === 0 ? t('Führe Tests durch und speichere den aktuellen Bericht.', 'Run tests and save the current report.') : t('Suche oder Filter anpassen.', 'Adjust search or filter.')}
            />
          ) : (
            <div className="g-table-wrap">
              <table className="g-table">
                <thead>
                  <tr>
                    <th>{t('Erstellt', 'Created')}</th>
                    <th>{t('Gerät / Profil', 'Device / profile')}</th>
                    <th>{t('Art', 'Type')}</th>
                    <th>{t('Tasten', 'Keys')}</th>
                    <th>{t('Klicks', 'Clicks')}</th>
                    <th>{t('Reaktion Ø', 'Reaction mean')}</th>
                    <th>{t('Polling', 'Polling')}</th>
                    <th>{t('Export', 'Export')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReports.map((r) => (
                    <tr key={r.id}>
                      <td className="g-small g-muted">{formatLocalTime(r.createdAt)}</td>
                      <td>{r.deviceLabel}</td>
                      <td>{r.simulated ? <Pill tone="warn">{t('simuliert', 'simulated')}</Pill> : <Pill tone="ok">{t('echt', 'real')}</Pill>}</td>
                      <td>{r.keyboard.testedCodes.length}</td>
                      <td>{r.mouse.clicks}</td>
                      <td>{r.reaction.validCount ? `${formatNumber(r.reaction.meanMs, 1)} ms` : '—'}</td>
                      <td>{r.mouse.pollingHz ? `${formatNumber(r.mouse.pollingHz, 0)} Hz` : '—'}</td>
                      <td>
                        <div className="g-row ni-row-tight">
                          <button type="button" className="g-btn sm ghost" title="JSON" onClick={() => void exportReport(r, 'json')}>JSON</button>
                          <button type="button" className="g-btn sm ghost" title="CSV" onClick={() => void exportReport(r, 'csv')}>CSV</button>
                          <button type="button" className="g-btn sm ghost" title={t('Text', 'Text')} onClick={() => void exportReport(r, 'txt')}>TXT</button>
                          <button type="button" className="g-btn sm ghost danger" title={t('Löschen', 'Delete')} onClick={() => deleteReport(r.id)}><Trash2 size={12} /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Panel>

      <Panel title={t('Berichte vergleichen', 'Compare reports')} hint={t('Zwei gespeicherte Berichte auswählen; Δ = B − A.', 'Select two saved reports; Δ = B − A.')}>
        <div className="g-col">
          <div className="g-row">
            <label className="g-label ni-select-label">
              {t('Bericht A', 'Report A')}
              <select className="g-select" value={compareA} onChange={(e) => setCompareA(e.target.value)}>
                <option value="">—</option>
                {reports.map((r) => (
                  <option key={r.id} value={r.id}>{formatLocalTime(r.createdAt)} · {r.deviceLabel}{r.simulated ? ' · SIM' : ''}</option>
                ))}
              </select>
            </label>
            <label className="g-label ni-select-label">
              {t('Bericht B', 'Report B')}
              <select className="g-select" value={compareB} onChange={(e) => setCompareB(e.target.value)}>
                <option value="">—</option>
                {reports.map((r) => (
                  <option key={r.id} value={r.id}>{formatLocalTime(r.createdAt)} · {r.deviceLabel}{r.simulated ? ' · SIM' : ''}</option>
                ))}
              </select>
            </label>
          </div>
          {!comparison ? (
            <EmptyState title={t('Zwei verschiedene Berichte auswählen', 'Select two different reports')} text={reports.length < 2 ? t('Speichere mindestens zwei Berichte.', 'Save at least two reports.') : t('Wähle oben Bericht A und Bericht B.', 'Choose report A and report B above.')} />
          ) : (
            <div className="g-table-wrap">
              <table className="g-table">
                <thead>
                  <tr><th>{t('Messwert', 'Metric')}</th><th>A</th><th>B</th><th>Δ</th></tr>
                </thead>
                <tbody>
                  {comparison.map((row) => (
                    <tr key={row.metric}>
                      <td>{de ? row.labelDe : row.labelEn}</td>
                      <td className="g-mono">{row.a === null ? '—' : `${formatNumber(row.a, row.unit === 'Hz' ? 0 : 2)}${row.unit ? ` ${row.unit}` : ''}`}</td>
                      <td className="g-mono">{row.b === null ? '—' : `${formatNumber(row.b, row.unit === 'Hz' ? 0 : 2)}${row.unit ? ` ${row.unit}` : ''}`}</td>
                      <td className="g-mono">
                        {row.delta === null ? '—' : (
                          <span className={row.delta === 0 || row.better === 'neutral' ? '' : (row.better === 'lower') === (row.delta < 0) ? 'ni-good' : 'ni-bad'}>
                            {row.delta > 0 ? '+' : ''}{formatNumber(row.delta, row.unit === 'Hz' ? 0 : 2)}{row.unit ? ` ${row.unit}` : ''}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Notice tone="info">
            {t(
              'Vergleiche zwischen verschiedenen Geräten, Sitzungen oder simulierten Daten sind nur eingeschränkt aussagekräftig. Bewertungspfeile („besser“) sind Richtwerte, keine Hardware-Garantie.',
              'Comparisons across devices, sessions or simulated data have limited validity. Rating colours ("better") are guidelines, not hardware guarantees.',
            )}
          </Notice>
        </div>
      </Panel>
    </>
  );

  /* ------------------------- Einstellungen ------------------------- */

  const renderSettings = () => (
    <>
      <PageHead
        kicker={t('EINSTELLUNGEN', 'SETTINGS')}
        title={t('Profil, Schwellwerte und Diagnose', 'Profile, thresholds and diagnostics')}
        description={t('Einstellungen werden lokal gespeichert und können als JSON-Profil exportiert/importiert werden.', 'Settings are stored locally and can be exported/imported as a JSON profile.')}
        actions={resetBtn}
      />
      <div className="g-grid g-grid-2">
        <Panel
          title={t('Testprofil', 'Test profile')}
          actions={
            <>
              <button type="button" className="g-btn sm" onClick={() => void exportProfile()}><Download size={13} /> {t('Profil exportieren', 'Export profile')}</button>
              <button type="button" className="g-btn sm" onClick={() => void importProfile()}><Upload size={13} /> {t('Profil importieren', 'Import profile')}</button>
            </>
          }
        >
          <div className="g-col">
            <div className="ni-form-grid">
              <label className="g-label">
                {t('Profilname', 'Profile name')}
                <input className="g-input" value={settings.profileName} maxLength={60} onChange={(e) => updateSettings({ profileName: e.target.value })} />
              </label>
              <label className="g-label">
                {t('Gerätebezeichnung im Bericht', 'Device label in report')}
                <input className="g-input" value={settings.deviceLabel} maxLength={120} onChange={(e) => updateSettings({ deviceLabel: e.target.value })} />
              </label>
              <label className="g-label">
                {t('Doppelklick-Schwelle (ms, 100–1500)', 'Double-click threshold (ms, 100–1500)')}
                <input className="g-input" type="number" min={100} max={1500} value={settings.doubleClickMs} onChange={(e) => updateSettings({ doubleClickMs: Number(e.target.value) })} />
              </label>
              <label className="g-label">
                {t('Lücken-Schwelle Pointer (ms, 10–500)', 'Pointer gap threshold (ms, 10–500)')}
                <input className="g-input" type="number" min={10} max={500} value={settings.pollGapMs} onChange={(e) => updateSettings({ pollGapMs: Number(e.target.value) })} />
              </label>
              <label className="g-label">
                {t('Ziel-Reaktionsversuche (3–20)', 'Target reaction trials (3–20)')}
                <input className="g-input" type="number" min={3} max={20} value={settings.reactionTrials} onChange={(e) => updateSettings({ reactionTrials: Math.round(Number(e.target.value)) })} />
              </label>
            </div>
            <div className="g-row">
              <button type="button" className="g-btn sm ghost" onClick={() => { updateSettings(DEFAULT_SETTINGS); showToast(de ? 'Profil auf Standard zurückgesetzt.' : 'Profile reset to defaults.', 'ok'); }}>
                <RotateCcw size={13} /> {t('Standardwerte', 'Defaults')}
              </button>
            </div>
            <Notice tone="info">
              {t('Die Doppelklick-Schwelle wirkt auf die Erkennung in NeroInput, nicht auf die Windows-Mauseinstellung. Werte werden beim Ändern sofort auf die aktuelle Sitzung angewendet.', 'The double-click threshold affects detection in NeroInput, not the Windows mouse setting. Values apply to the current session immediately.')}
            </Notice>
          </div>
        </Panel>

        <Panel title={t('Simulation', 'Simulation')}>
          <div className="g-col">
            <Notice tone="warn">
              {t(
                'Der Simulationsmodus erzeugt reproduzierbare synthetische Testdaten (Seed-basiert) und deaktiviert echte Eingaben. Gespeicherte Simulationsberichte tragen dauerhaft simulated=true und werden in Berichten und Exporten als „simuliert“ gekennzeichnet.',
                'Simulation mode creates reproducible synthetic test data (seed-based) and disables real input. Saved simulation reports permanently carry simulated=true and are marked "simulated" in reports and exports.',
              )}
            </Notice>
            <div className="g-row">
              <button type="button" className={`g-btn ${simMode ? 'active' : ''}`} onClick={toggleSimulation}><FlaskConical size={14} /> {simMode ? t('Simulation beenden', 'End simulation') : t('Simulation starten', 'Start simulation')}</button>
              <Pill tone={simMode ? 'warn' : 'default'}>{simMode ? t('SIMULATION AKTIV', 'SIMULATION ACTIVE') : t('Live-Modus (echte Events)', 'Live mode (real events)')}</Pill>
            </div>
          </div>
        </Panel>
      </div>

      <Panel title={t('Diagnose und Supportinformationen', 'Diagnostics and support information')} actions={<button type="button" className="g-btn sm" onClick={() => void exportDiagnostics()}><Download size={13} /> {t('Diagnose exportieren', 'Export diagnostics')}</button>}>
        <div className="g-col">
          <dl className="g-kv">
            <dt>{t('Programm', 'Application')}</dt><dd>NeroInput {APP_VERSION}</dd>
            <dt>{t('Plattform', 'Platform')}</dt><dd>{info ? `${info.platform} · ${info.arch} · ${info.os}` : de ? 'wird geladen' : 'loading'}</dd>
            <dt>Electron / Chrome</dt><dd>{info ? `${info.electron} / ${info.chrome}` : '—'}</dd>
            <dt>{t('Datenordner', 'Data folder')}</dt><dd className="g-mono">{info?.appDataDir ?? '—'}</dd>
            <dt>{t('Dokumente', 'Documents')}</dt><dd className="g-mono">{info?.docsDir ?? '—'}</dd>
            <dt>{t('Gespeicherte Berichte', 'Saved reports')}</dt><dd>{reports.length}</dd>
            <dt>{t('Letzter Test', 'Last test')}</dt><dd>{lastTestMeta ? `${formatLocalTime(lastTestMeta.at)} · ${lastTestMeta.simulated ? (de ? 'simuliert' : 'simulated') : de ? 'echt' : 'real'}` : '—'}</dd>
            <dt>{t('Protokoll', 'Log')}</dt><dd>{t('Lokaler Ringpuffer (gemeinsame Nero-Protokollierung), keine Telemetrie.', 'Local ring buffer (shared Nero logging), no telemetry.')}</dd>
          </dl>
          <Notice tone="info">
            {t(
              'NeroInput speichert Einstellungen und Berichte in der lokalen Nero-KV-Ablage. Es werden keine Daten an Cloud-Dienste gesendet.',
              'NeroInput stores settings and reports in the local Nero KV store. No data is sent to cloud services.',
            )}
          </Notice>
        </div>
      </Panel>
    </>
  );

  return (
    <GamingShell
      appId="neroinput"
      name="NeroInput"
      subtitle={t('Maus- und Tastaturdiagnose', 'Mouse and keyboard diagnostics')}
      version={APP_VERSION}
      lang={lang}
      theme={prefs.theme}
      onLang={setLang}
      onTheme={setTheme}
      sections={navSections}
      active={simMode ? 'overview' : section}
      onSection={(id) => {
        if (!simMode) setSection(id as SectionId);
      }}
      headerRight={
        <>
          {simToggleBtn}
          {!simMode && section !== 'overview' && (
            <button type="button" className="g-btn sm ghost" onClick={resetSession} title={t('Sitzung zurücksetzen', 'Reset session')}>
              <RotateCcw size={13} />
            </button>
          )}
        </>
      }
    >
      {simMode ? renderSimulation() : section === 'overview' ? renderOverview() : section === 'keyboard' ? renderKeyboard() : section === 'mouse' ? renderMouse() : section === 'reaction' ? renderReaction() : section === 'reports' ? renderReports() : renderSettings()}

      {toast && (
        <div className={`ni-toast tone-${toast.tone}`} role="status">
          {toast.tone === 'err' ? <AlertTriangle size={14} /> : toast.tone === 'warn' ? <Info size={14} /> : <CheckCircle2 size={14} />}
          <span>{toast.text}</span>
        </div>
      )}
    </GamingShell>
  );
}
