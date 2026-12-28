import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  FileText,
  Globe,
  Info,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  Server,
  Settings as SettingsIcon,
  Square,
  Timer,
  Trash2,
  Upload,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import { createLogger, formatBytes } from '@nero/platform';
import {
  EmptyState,
  GamingShell,
  MetricCard,
  Modal,
  Notice,
  PageHead,
  Panel,
  Pill,
  Sparkline,
  collectGamingDiagnostics,
  downloadTextFile,
  exportGamingJson,
  formatLocalTime,
  formatMs,
  formatNumber,
  gamingInvoke,
  importGamingJson,
  loadJsonSetting,
  nowStamp,
  publishGamingState,
  roundTo,
  saveJsonSetting,
  useGamingPrefs,
} from '@nero/gaming';
import {
  DEFAULT_PING_SETTINGS,
  buildTips,
  computePingStats,
  isValidTarget,
  normalizePingSettings,
  samplesToCsv,
  sessionToCsv,
  validateProfile,
  validateSession,
  type GameProfile,
  type PingSample,
  type PingSession,
  type PingSettings,
  type PingStats,
} from './core/ping';

const log = createLogger('neroping');
const APP_VERSION = '1.0.0';
const SESSIONS_LIMIT = 40;
const PRESETS = ['1.1.1.1', '8.8.8.8', 'google.com', 'cloudflare.com'];

interface PingResult {
  ok: boolean;
  host: string;
  at: number;
  rttMs: number | null;
  ttl: number | null;
  error: string | null;
}

interface DnsResult {
  ok: boolean;
  host: string;
  durationMs: number | null;
  addresses: { address: string; family: number }[];
  ipv4: string[];
  ipv6: string[];
  reverse: string[];
  error: string | null;
}

interface TcpResult {
  ok: boolean;
  host: string;
  port: number;
  connectMs: number | null;
  localPort?: number | null;
  remoteAddress?: string | null;
  error: string | null;
}

interface WifiInfo {
  name: string;
  ssid: string | null;
  state: string | null;
  signalPct: number | null;
  radioType: string | null;
  receiveRate: string | null;
  transmitRate: string | null;
}

interface AdapterInfo {
  name: string;
  description: string;
  status: string;
  linkSpeed: string;
  mac: string;
  ipv4: string[];
  gateway: string[];
  dns: string[];
}

interface AdaptersResult {
  ok: boolean;
  adapters: AdapterInfo[];
  wifi: WifiInfo[];
  connectionType: string | null;
  error: string | null;
}

interface ThroughputResult {
  ok: boolean;
  rxBps: number;
  txBps: number;
  error: string | null;
}

interface CompareRow {
  target: string;
  samples: PingSample[];
  stats: PingStats;
  running: boolean;
}

interface ProfileEditor {
  id?: string;
  name: string;
  game: string;
  servers: string;
  notes: string;
}

type SectionId = 'live' | 'tests' | 'sessions' | 'profiles' | 'info';

function rateText(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '0 B/s';
  return `${formatBytes(Math.round(bps))}/s`;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sampleTone(settings: PingSettings, kind: 'ping' | 'jitter' | 'loss', value: number): 'default' | 'ok' | 'warn' | 'err' {
  if (!Number.isFinite(value) || value <= 0) return 'default';
  if (kind === 'loss') return value > settings.warnLossPct * 2 ? 'err' : value > settings.warnLossPct ? 'warn' : 'ok';
  if (kind === 'ping') return value > settings.warnPingMs * 2 ? 'err' : value > settings.warnPingMs ? 'warn' : 'ok';
  return value > settings.warnJitterMs * 2 ? 'err' : value > settings.warnJitterMs ? 'warn' : 'ok';
}

async function singlePing(host: string, timeoutMs: number, seq: number): Promise<PingSample> {
  try {
    const res = await gamingInvoke<PingResult>('nero:gaming:ping-once', { host, timeoutMs });
    return { seq, at: res.at || Date.now(), ok: !!res.ok, rttMs: res.rttMs, ttl: res.ttl, error: res.error };
  } catch (e) {
    return { seq, at: Date.now(), ok: false, rttMs: null, ttl: null, error: String((e as Error)?.message || e) };
  }
}

export default function App() {
  const { lang, prefs, setLang, setTheme, t } = useGamingPrefs();
  const [active, setActive] = useState<SectionId>('live');
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'warn' | 'err' } | null>(null);
  const toastTimer = useRef<number | null>(null);

  const notify = useCallback((text: string, tone: 'ok' | 'warn' | 'err' = 'ok') => {
    setToast({ text, tone });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  /* ------------------------- Einstellungen ------------------------- */
  const [settings, setSettings] = useState<PingSettings>({ ...DEFAULT_PING_SETTINGS });
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const updateSettings = useCallback((patch: Partial<PingSettings>) => {
    setSettings((prev) => {
      const next = normalizePingSettings({ ...prev, ...patch });
      void saveJsonSetting('neroping:settings', next);
      return next;
    });
  }, []);

  /* ------------------------- Live-Monitor ------------------------- */
  const [liveHost, setLiveHost] = useState('1.1.1.1');
  const [liveRunning, setLiveRunning] = useState(false);
  const [liveSamples, setLiveSamples] = useState<PingSample[]>([]);
  const [liveStartedAt, setLiveStartedAt] = useState<number>(Date.now);
  const [liveError, setLiveError] = useState<string | null>(null);
  const liveSamplesRef = useRef<PingSample[]>([]);
  const liveSeq = useRef(0);
  const liveStartedRef = useRef<number>(Date.now());

  const liveStats = useMemo(() => computePingStats(liveSamples), [liveSamples]);
  const liveChartValues = useMemo(
    () => liveSamples.filter((s) => s.ok && s.rttMs !== null).slice(-80).map((s) => Number(s.rttMs)),
    [liveSamples],
  );

  /* ------------------------- Adapter / Durchsatz ------------------------- */
  const [adapters, setAdapters] = useState<AdaptersResult | null>(null);
  const [adaptersLoading, setAdaptersLoading] = useState(false);
  const [throughput, setThroughput] = useState<ThroughputResult | null>(null);

  const refreshAdapters = useCallback(async () => {
    setAdaptersLoading(true);
    try {
      const res = await gamingInvoke<AdaptersResult>('nero:gaming:network-adapters');
      setAdapters(res);
      log.info('Netzwerkadapter aktualisiert', `${res.adapters?.length ?? 0} Adapter`);
    } catch (e) {
      setAdapters({ ok: false, adapters: [], wifi: [], connectionType: null, error: String((e as Error)?.message || e) });
      log.error('Netzwerkadapter konnten nicht gelesen werden', e);
    } finally {
      setAdaptersLoading(false);
    }
  }, []);

  /* ------------------------- Tests ------------------------- */
  const [testRunning, setTestRunning] = useState<'duration' | 'compare' | null>(null);
  const [testProgress, setTestProgress] = useState<{ done: number; total: number } | null>(null);
  const [durationSamples, setDurationSamples] = useState<PingSample[]>([]);
  const [lastTest, setLastTest] = useState<PingSession | null>(null);
  const [singleResult, setSingleResult] = useState<PingResult | null>(null);
  const [singleRunning, setSingleRunning] = useState(false);
  const [compareInput, setCompareInput] = useState('1.1.1.1\n8.8.8.8');
  const [compareRows, setCompareRows] = useState<CompareRow[]>([]);
  const cancelRef = useRef(false);

  const [dnsHost, setDnsHost] = useState('example.com');
  const [dnsRunning, setDnsRunning] = useState(false);
  const [dnsResult, setDnsResult] = useState<DnsResult | null>(null);

  const [tcpHost, setTcpHost] = useState('1.1.1.1');
  const [tcpPort, setTcpPort] = useState('443');
  const [tcpRunning, setTcpRunning] = useState(false);
  const [tcpResult, setTcpResult] = useState<TcpResult | null>(null);

  const durationStats = useMemo(() => computePingStats(durationSamples), [durationSamples]);

  /* ------------------------- Verlauf ------------------------- */
  const [sessions, setSessions] = useState<PingSession[]>([]);
  const [viewSession, setViewSession] = useState<PingSession | null>(null);

  const saveSessions = useCallback((updater: (prev: PingSession[]) => PingSession[]) => {
    setSessions((prev) => {
      const next = updater(prev).slice(0, SESSIONS_LIMIT);
      void saveJsonSetting('neroping:sessions', next).catch(() => undefined);
      return next;
    });
  }, []);

  const addSession = useCallback(
    (name: string, host: string, startedAt: number, samples: PingSample[], s: PingSettings): PingSession | null => {
      if (!samples.length) return null;
      const session = validateSession({
        id: `ping-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name,
        host,
        startedAt,
        endedAt: Date.now(),
        intervalMs: s.intervalMs,
        timeoutMs: s.timeoutMs,
        samples,
      });
      if (!session) return null;
      saveSessions((prev) => [session, ...prev]);
      return session;
    },
    [saveSessions],
  );

  /* ------------------------- Profile ------------------------- */
  const [profiles, setProfiles] = useState<GameProfile[]>([]);
  const [profileEditor, setProfileEditor] = useState<ProfileEditor | null>(null);

  const persistProfiles = useCallback((next: GameProfile[]) => {
    setProfiles(next);
    void saveJsonSetting('neroping:profiles', next).catch(() => undefined);
  }, []);

  /* ------------------------- Laden ------------------------- */
  useEffect(() => {
    let alive = true;
    (async () => {
      const rawSettings = await loadJsonSetting<unknown>('neroping:settings', DEFAULT_PING_SETTINGS);
      const rawSessions = await loadJsonSetting<unknown[]>('neroping:sessions', []);
      const rawProfiles = await loadJsonSetting<unknown[]>('neroping:profiles', []);
      if (!alive) return;
      setSettings(normalizePingSettings(rawSettings));
      setSessions(
        (Array.isArray(rawSessions) ? rawSessions : [])
          .map((x) => validateSession(x))
          .filter((x): x is PingSession => !!x)
          .slice(0, SESSIONS_LIMIT),
      );
      setProfiles(
        (Array.isArray(rawProfiles) ? rawProfiles : [])
          .map((x) => validateProfile(x))
          .filter((x): x is GameProfile => !!x),
      );
    })().catch((e) => log.error('Laden fehlgeschlagen', e));
    void refreshAdapters();
    return () => {
      alive = false;
      cancelRef.current = true;
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, [refreshAdapters]);

  /* ------------------------- Live-Schleife ------------------------- */
  useEffect(() => {
    if (!liveRunning) return;
    let cancelled = false;
    let timer = 0;
    const run = async () => {
      const t0 = performance.now();
      const seq = ++liveSeq.current;
      const result = await singlePing(liveHost, settingsRef.current.timeoutMs, seq);
      if (cancelled) return;
      setLiveError(result.ok ? null : result.error || 'Keine Antwort');
      setLiveSamples((prev) => {
        const next = [...prev, result].slice(-settingsRef.current.historyLimit);
        liveSamplesRef.current = next;
        return next;
      });
      const elapsed = performance.now() - t0;
      timer = window.setTimeout(() => void run(), Math.max(50, settingsRef.current.intervalMs - elapsed));
    };
    void run();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [liveRunning, liveHost]);

  /* ------------------------- Durchsatz-Polling ------------------------- */
  useEffect(() => {
    if (!(liveRunning || testRunning !== null)) return;
    let stopped = false;
    const tick = async () => {
      try {
        const res = await gamingInvoke<ThroughputResult>('nero:gaming:network-throughput');
        if (!stopped) setThroughput(res);
      } catch {
        /* Durchsatz ist optional */
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 2000);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
  }, [liveRunning, testRunning]);

  /* ------------------------- Zustand für Launcher ------------------------- */
  useEffect(() => {
    const s = liveStats;
    void publishGamingState({
      running: liveRunning || testRunning !== null,
      target: liveHost,
      last: s.sent
        ? {
            at: Date.now(),
            avg: roundTo(s.avg, 1),
            min: roundTo(s.min, 1),
            max: roundTo(s.max, 1),
            jitter: roundTo(s.jitter, 1),
            loss: roundTo(s.lossPct, 1),
          }
        : null,
    });
  }, [liveRunning, testRunning, liveHost, liveStats]);

  /* ------------------------- Aktionen ------------------------- */
  const startLive = useCallback(
    (hostOverride?: string) => {
      const target = (hostOverride ?? liveHost).trim();
      if (!isValidTarget(target)) {
        notify(t('Ungültiges Ziel. Bitte Hostname oder IP-Adresse eingeben.', 'Invalid target. Enter a hostname or IP address.'), 'err');
        return;
      }
      if (hostOverride !== undefined) setLiveHost(target);
      liveSeq.current = 0;
      liveSamplesRef.current = [];
      setLiveSamples([]);
      setLiveError(null);
      liveStartedRef.current = Date.now();
      setLiveStartedAt(liveStartedRef.current);
      setLiveRunning(true);
      log.info('Live-Monitor gestartet', target);
    },
    [liveHost, notify, t],
  );

  const stopLive = useCallback(() => {
    setLiveRunning(false);
    const samples = liveSamplesRef.current;
    if (samples.length) {
      const session = addSession(
        `${liveHost} · ${new Date(liveStartedRef.current).toLocaleString(lang === 'de' ? 'de-DE' : 'en-US')}`,
        liveHost,
        liveStartedRef.current,
        samples,
        settingsRef.current,
      );
      if (session) notify(t('Messung beendet und im Verlauf gespeichert.', 'Measurement stopped and saved to history.'));
    }
    log.info('Live-Monitor gestoppt', `${samples.length} Messungen`);
  }, [addSession, lang, liveHost, notify, t]);

  const startPreset = (host: string) => {
    if (liveRunning) {
      setLiveRunning(false);
      startLive(host);
      window.setTimeout(() => setLiveRunning(true), 0);
    } else {
      setLiveHost(host);
    }
  };

  const runSingle = async () => {
    const host = liveHost.trim();
    if (!isValidTarget(host)) {
      notify(t('Ungültiges Ziel.', 'Invalid target.'), 'err');
      return;
    }
    setSingleRunning(true);
    try {
      const res = await gamingInvoke<PingResult>('nero:gaming:ping-once', { host, timeoutMs: settingsRef.current.timeoutMs });
      setSingleResult({ ...res, at: res.at || Date.now() });
    } catch (e) {
      setSingleResult({ ok: false, host, at: Date.now(), rttMs: null, ttl: null, error: String((e as Error)?.message || e) });
    } finally {
      setSingleRunning(false);
    }
  };

  const runDurationTest = async () => {
    if (testRunning) return;
    const host = liveHost.trim();
    if (!isValidTarget(host)) {
      notify(t('Ungültiges Ziel.', 'Invalid target.'), 'err');
      return;
    }
    const s = settingsRef.current;
    cancelRef.current = false;
    setTestRunning('duration');
    setDurationSamples([]);
    setLastTest(null);
    const total = Math.max(1, Math.round((s.durationSec * 1000) / s.intervalMs));
    setTestProgress({ done: 0, total });
    const started = Date.now();
    const samples: PingSample[] = [];
    for (let i = 0; i < total && !cancelRef.current; i++) {
      const t0 = performance.now();
      const smp = await singlePing(host, s.timeoutMs, i + 1);
      samples.push(smp);
      setDurationSamples([...samples]);
      setTestProgress({ done: i + 1, total });
      const wait = Math.max(0, s.intervalMs - (performance.now() - t0));
      if (i < total - 1 && wait > 0 && !cancelRef.current) await delay(wait);
    }
    const cancelled = cancelRef.current;
    const session = addSession(
      `${t('Dauer-Ping', 'Duration ping')} ${s.durationSec}s${cancelled ? ` (${t('abgebrochen', 'cancelled')})` : ''}`,
      host,
      started,
      samples,
      s,
    );
    setLastTest(session);
    setTestRunning(null);
    setTestProgress(null);
    if (session) {
      notify(
        cancelled
          ? t('Test abgebrochen – Teilergebnis gespeichert.', 'Test cancelled – partial result saved.')
          : t('Dauer-Ping abgeschlossen und gespeichert.', 'Duration ping finished and saved.'),
        cancelled ? 'warn' : 'ok',
      );
      log.info('Dauer-Ping beendet', `${samples.length} Messungen, Verlust ${session.stats.lossPct.toFixed(1)}%`);
    }
  };

  const runCompare = async (targetsOverride?: string[]) => {
    if (testRunning) return;
    const raw = targetsOverride ?? Array.from(new Set(compareInput.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean)));
    const invalid = raw.filter((x) => !isValidTarget(x));
    if (invalid.length) {
      notify(`${t('Ungültige Ziele: ', 'Invalid targets: ')}${invalid.slice(0, 3).join(', ')}`, 'err');
      return;
    }
    const targets = raw.filter(isValidTarget).slice(0, 8);
    if (!targets.length) {
      notify(t('Bitte mindestens einen Server angeben.', 'Enter at least one server.'), 'warn');
      return;
    }
    const s = settingsRef.current;
    cancelRef.current = false;
    setTestRunning('compare');
    const rounds = s.compareRounds;
    setTestProgress({ done: 0, total: rounds });
    let rows: CompareRow[] = targets.map((target) => ({ target, samples: [], stats: computePingStats([]), running: true }));
    setCompareRows(rows);
    for (let round = 0; round < rounds && !cancelRef.current; round++) {
      const t0 = performance.now();
      const results = await Promise.all(rows.map((row): Promise<PingSample> => singlePing(row.target, s.timeoutMs, round + 1)));
      rows = rows.map((row, i) => {
        const samples = [...row.samples, results[i]];
        return { ...row, samples, stats: computePingStats(samples), running: true };
      });
      setCompareRows(rows);
      setTestProgress({ done: round + 1, total: rounds });
      const wait = Math.max(0, s.intervalMs - (performance.now() - t0));
      if (round < rounds - 1 && wait > 0 && !cancelRef.current) await delay(wait);
    }
    setCompareRows((prev) => prev.map((r) => ({ ...r, running: false })));
    setTestRunning(null);
    setTestProgress(null);
    notify(
      cancelRef.current
        ? t('Vergleich abgebrochen.', 'Comparison cancelled.')
        : t('Serververgleich abgeschlossen.', 'Server comparison finished.'),
      cancelRef.current ? 'warn' : 'ok',
    );
  };

  const cancelTest = () => {
    cancelRef.current = true;
  };

  const runDns = async () => {
    const host = dnsHost.trim();
    if (!isValidTarget(host)) {
      notify(t('Ungültiger Hostname.', 'Invalid hostname.'), 'err');
      return;
    }
    setDnsRunning(true);
    try {
      const res = await gamingInvoke<DnsResult>('nero:gaming:dns-lookup', { host });
      setDnsResult(res);
    } catch (e) {
      setDnsResult({ ok: false, host, durationMs: null, addresses: [], ipv4: [], ipv6: [], reverse: [], error: String((e as Error)?.message || e) });
    } finally {
      setDnsRunning(false);
    }
  };

  const runTcp = async () => {
    const host = tcpHost.trim();
    const port = Number(tcpPort);
    if (!isValidTarget(host)) {
      notify(t('Ungültiger Host.', 'Invalid host.'), 'err');
      return;
    }
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      notify(t('Ungültiger Port (1–65535).', 'Invalid port (1–65535).'), 'err');
      return;
    }
    setTcpRunning(true);
    try {
      const res = await gamingInvoke<TcpResult>('nero:gaming:tcp-test', { host, port, timeoutMs: 3000 });
      setTcpResult(res);
    } catch (e) {
      setTcpResult({ ok: false, host, port, connectMs: null, error: String((e as Error)?.message || e) });
    } finally {
      setTcpRunning(false);
    }
  };

  const exportLiveCsv = async () => {
    if (!liveSamples.length) return;
    const res = await downloadTextFile(`NeroPing-${liveHost}-${nowStamp()}.csv`, samplesToCsv(liveSamples), 'text/csv');
    if (!res.cancelled) notify(t('CSV exportiert.', 'CSV exported.'));
  };

  const exportSessionFile = async (session: PingSession, format: 'csv' | 'json') => {
    try {
      const base = `NeroPing-${session.host}-${nowStamp()}`;
      const res =
        format === 'csv'
          ? await downloadTextFile(`${base}.csv`, sessionToCsv(session), 'text/csv')
          : await exportGamingJson(`${base}.json`, { schema: 'neroping-session-1', exportedAt: new Date().toISOString(), session }, 'NeroPing');
      if (!res.cancelled) notify(format === 'csv' ? 'CSV exportiert.' : 'JSON exportiert.');
    } catch (e) {
      notify(String((e as Error)?.message || e), 'err');
    }
  };

  const deleteSession = (session: PingSession) => {
    if (!window.confirm(t(`Messung „${session.name}“ wirklich löschen?`, `Delete measurement "${session.name}"?`))) return;
    saveSessions((prev) => prev.filter((s) => s.id !== session.id));
    if (viewSession?.id === session.id) setViewSession(null);
    notify(t('Messung gelöscht.', 'Measurement deleted.'));
  };

  const openNewProfile = () => setProfileEditor({ name: '', game: '', servers: liveHost || '', notes: '' });
  const openEditProfile = (p: GameProfile) =>
    setProfileEditor({ id: p.id, name: p.name, game: p.game, servers: p.servers.join('\n'), notes: p.notes });

  const saveProfileEditor = () => {
    if (!profileEditor) return;
    const existing = profileEditor.id ? profiles.find((p) => p.id === profileEditor.id) : undefined;
    const validated = validateProfile({
      id: profileEditor.id,
      name: profileEditor.name,
      game: profileEditor.game,
      servers: profileEditor.servers.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean),
      notes: profileEditor.notes,
      createdAt: existing?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
    });
    if (!validated) {
      notify(t('Profil benötigt einen Namen und mindestens einen gültigen Server.', 'Profile needs a name and at least one valid server.'), 'err');
      return;
    }
    persistProfiles(existing ? profiles.map((p) => (p.id === validated.id ? validated : p)) : [...profiles, validated]);
    setProfileEditor(null);
    notify(t('Profil gespeichert.', 'Profile saved.'));
  };

  const duplicateProfile = (p: GameProfile) => {
    persistProfiles([
      ...profiles,
      { ...p, id: `profile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`, name: `${p.name} (${t('Kopie', 'Copy')})`, createdAt: Date.now(), updatedAt: Date.now() },
    ]);
    notify(t('Profil dupliziert.', 'Profile duplicated.'));
  };

  const deleteProfile = (p: GameProfile) => {
    if (!window.confirm(t(`Profil „${p.name}“ wirklich löschen?`, `Delete profile "${p.name}"?`))) return;
    persistProfiles(profiles.filter((x) => x.id !== p.id));
    notify(t('Profil gelöscht.', 'Profile deleted.'));
  };

  const exportProfiles = async () => {
    try {
      const res = await exportGamingJson(`NeroPing-Profile-${nowStamp()}.json`, { schema: 'neroping-profiles-1', exportedAt: new Date().toISOString(), profiles }, 'NeroPing');
      if (!res.cancelled) notify(t('Profile exportiert.', 'Profiles exported.'));
    } catch (e) {
      notify(String((e as Error)?.message || e), 'err');
    }
  };

  const importProfiles = async () => {
    try {
      const res = await importGamingJson<unknown>(['json']);
      if (!res) return;
      const raw = Array.isArray(res.data) ? res.data : (res.data as { profiles?: unknown[] })?.profiles;
      if (!Array.isArray(raw)) throw new Error(t('Keine Profilliste in der Datei.', 'No profile list in file.'));
      const imported = raw.map((x) => validateProfile(x)).filter((x): x is GameProfile => !!x);
      if (!imported.length) {
        notify(t('Keine gültigen Profile gefunden.', 'No valid profiles found.'), 'warn');
        return;
      }
      const byId = new Map(profiles.map((p) => [p.id, p]));
      for (const p of imported) byId.set(p.id, p);
      persistProfiles(Array.from(byId.values()));
      notify(t(`${imported.length} Profil(e) importiert.`, `${imported.length} profile(s) imported.`));
    } catch (e) {
      notify(String((e as Error)?.message || e), 'err');
    }
  };

  const startProfile = (p: GameProfile) => {
    setActive('live');
    startLive(p.servers[0]);
    notify(t(`Profil „${p.name}“ aktiv – überwache ${p.servers[0]}.`, `Profile "${p.name}" active – monitoring ${p.servers[0]}.`));
  };

  const compareProfile = (p: GameProfile) => {
    setCompareInput(p.servers.join('\n'));
    setActive('tests');
    void runCompare(p.servers);
  };

  const exportSettings = async () => {
    try {
      const res = await exportGamingJson(`NeroPing-Einstellungen-${nowStamp()}.json`, { schema: 'neroping-settings-1', settings }, 'NeroPing');
      if (!res.cancelled) notify(t('Einstellungen exportiert.', 'Settings exported.'));
    } catch (e) {
      notify(String((e as Error)?.message || e), 'err');
    }
  };

  const importSettings = async () => {
    try {
      const res = await importGamingJson<{ settings?: unknown } | unknown>(['json']);
      if (!res) return;
      const raw = (res.data && typeof res.data === 'object' && 'settings' in (res.data as Record<string, unknown>) ? (res.data as { settings?: unknown }).settings : res.data) ?? {};
      const next = normalizePingSettings(raw);
      setSettings(next);
      await saveJsonSetting('neroping:settings', next);
      notify(t('Einstellungen importiert.', 'Settings imported.'));
    } catch (e) {
      notify(String((e as Error)?.message || e), 'err');
    }
  };

  const exportDiagnostics = async () => {
    try {
      const data = await collectGamingDiagnostics('neroping', 'NeroPing', APP_VERSION, lang, {
        settings,
        live: { host: liveHost, running: liveRunning, stats: liveStats, sampleCount: liveSamples.length },
        comparison: compareRows.map((r) => ({ target: r.target, stats: r.stats })),
        lastTest: lastTest ? { name: lastTest.name, host: lastTest.host, stats: lastTest.stats } : null,
        adapters,
        throughput,
      });
      const res = await exportGamingJson(`NeroPing-Diagnose-${nowStamp()}.json`, data, 'NeroPing');
      if (!res.cancelled) notify(t('Diagnosebericht exportiert.', 'Diagnostics report exported.'));
    } catch (e) {
      notify(String((e as Error)?.message || e), 'err');
    }
  };

  const wifiSignal = adapters?.wifi?.find((w) => w.signalPct !== null)?.signalPct ?? null;
  const tips = useMemo(() => buildTips(liveStats, settings, wifiSignal, lang), [liveStats, settings, wifiSignal, lang]);

  const sections = [
    { id: 'live', label: t('Live-Diagnose', 'Live diagnostics'), icon: <Activity size={15} />, badge: liveRunning ? 'LIVE' : undefined },
    { id: 'tests', label: t('Tests', 'Tests'), icon: <Timer size={15} /> },
    { id: 'sessions', label: t('Verlauf', 'History'), icon: <FileText size={15} />, badge: sessions.length || undefined },
    { id: 'profiles', label: t('Spielprofile', 'Game profiles'), icon: <Server size={15} />, badge: profiles.length || undefined },
    { id: 'info', label: t('Einstellungen & Info', 'Settings & info'), icon: <SettingsIcon size={15} /> },
  ];

  return (
    <GamingShell
      appId="neroping"
      name="NeroPing"
      subtitle={t('Netzwerkdiagnose', 'Network diagnostics')}
      version={APP_VERSION}
      lang={lang}
      theme={prefs.theme}
      onLang={setLang}
      onTheme={setTheme}
      sections={sections}
      active={active}
      onSection={(id) => setActive(id as SectionId)}
      headerRight={
        <span className="g-offline-pill">
          <span className={`g-dot ${liveRunning ? 'np-pulse' : ''}`} /> {liveRunning ? 'LIVE' : t('Bereit', 'Ready')}
        </span>
      }
    >
      {toast && (
        <div className={`np-toast tone-${toast.tone}`} role="status">
          {toast.text}
        </div>
      )}

      {active === 'live' && (
        <>
          <PageHead
            kicker="NERO GAMING · NEROPING"
            title={t('Netzwerkdiagnose', 'Network diagnostics')}
            description={t(
              'Ping, Jitter, Paketverlust und Verbindungsabbrüche in Echtzeit messen. Alle Messwerte stammen aus echten ICMP-Anfragen dieses PCs; keine Route wird verändert.',
              'Measure ping, jitter, packet loss and connection drops in real time. All values come from real ICMP requests from this PC; no routing is changed.',
            )}
          />

          <Panel>
            <div className="np-target-bar">
              <label className="g-label np-target-input">
                {t('Zielserver oder Hostname', 'Target server or hostname')}
                <input
                  className="g-input g-mono"
                  value={liveHost}
                  onChange={(e) => setLiveHost(e.target.value)}
                  disabled={liveRunning}
                  placeholder="1.1.1.1"
                  spellCheck={false}
                />
              </label>
              <div className="g-col np-target-actions">
                <span className="g-label">{t('Schnellwahl', 'Quick presets')}</span>
                <div className="g-row">
                  {PRESETS.map((p) => (
                    <button key={p} type="button" className={`g-btn sm ${liveHost === p ? 'active' : ''}`} onClick={() => startPreset(p)}>
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              <div className="g-row np-live-buttons">
                {liveRunning ? (
                  <button type="button" className="g-btn danger" onClick={stopLive}>
                    <Square size={14} /> {t('Stopp', 'Stop')}
                  </button>
                ) : (
                  <button type="button" className="g-btn primary" onClick={() => startLive()}>
                    <Play size={14} /> {t('Live starten', 'Start live')}
                  </button>
                )}
                <button type="button" className="g-btn" onClick={() => void runSingle()} disabled={singleRunning}>
                  <Zap size={14} /> {singleRunning ? t('Pingt …', 'Pinging …') : t('Einzelping', 'Single ping')}
                </button>
                <button type="button" className="g-btn ghost" onClick={() => void exportLiveCsv()} disabled={!liveSamples.length}>
                  <Download size={14} /> CSV
                </button>
              </div>
            </div>
            {singleResult && (
              <div className="np-single-result">
                {singleResult.ok ? (
                  <Pill tone="ok">
                    <CheckCircle2 size={12} /> {singleResult.host}: {formatMs(singleResult.rttMs)} · TTL {singleResult.ttl ?? '—'}
                  </Pill>
                ) : (
                  <Pill tone="err">
                    <AlertTriangle size={12} /> {singleResult.host}: {singleResult.error || t('Keine Antwort', 'No reply')}
                  </Pill>
                )}
              </div>
            )}
            {!liveRunning && liveSamples.length > 0 && (
              <div className="g-row np-single-result">
                <Pill tone="ok">{liveStats.sent} {t('Messungen', 'samples')} · {t('zuletzt', 'last')} {formatLocalTime(liveSamples[liveSamples.length - 1].at)}</Pill>
              </div>
            )}
            {liveError && liveRunning && (
              <div className="np-single-result">
                <Pill tone="warn">
                  <AlertTriangle size={12} /> {liveError}
                </Pill>
              </div>
            )}
          </Panel>

          <div className="g-grid g-grid-3">
            <MetricCard
              label={t('Aktueller Ping', 'Current ping')}
              value={liveStats.current !== null ? formatNumber(liveStats.current, 1) : '—'}
              unit="ms"
              sub={liveStats.sent ? `${t('Letzte Messung', 'Latest sample')} ${formatLocalTime(liveSamples[liveSamples.length - 1]?.at)}` : t('Noch keine Messung', 'No measurement yet')}
              tone={liveStats.current !== null ? sampleTone(settings, 'ping', liveStats.current) : 'default'}
            />
            <MetricCard
              label={t('Durchschnitt', 'Average')}
              value={liveStats.received ? formatNumber(liveStats.avg, 1) : '—'}
              unit="ms"
              sub={`${liveStats.received}/${liveStats.sent} ${t('Antworten', 'replies')}`}
              tone={liveStats.received ? sampleTone(settings, 'ping', liveStats.avg) : 'default'}
            />
            <MetricCard
              label={t('Jitter', 'Jitter')}
              value={liveStats.received ? formatNumber(liveStats.jitter, 1) : '—'}
              unit="ms"
              sub={t('Mittlere absolute Differenz', 'Mean absolute difference')}
              tone={liveStats.received > 1 ? sampleTone(settings, 'jitter', liveStats.jitter) : 'default'}
            />
            <MetricCard
              label={t('Min / Max', 'Min / max')}
              value={liveStats.received ? `${formatNumber(liveStats.min, 1)} / ${formatNumber(liveStats.max, 1)}` : '—'}
              unit="ms"
              sub={t('Erfolgreiche Messungen', 'Successful samples')}
            />
            <MetricCard
              label={t('Paketverlust', 'Packet loss')}
              value={liveStats.sent ? formatNumber(liveStats.lossPct, 1) : '—'}
              unit="%"
              sub={liveStats.sent ? `${liveStats.lost} ${t('von', 'of')} ${liveStats.sent} ${t('fehlgeschlagen', 'failed')}` : '—'}
              tone={liveStats.sent ? sampleTone(settings, 'loss', liveStats.lossPct) : 'default'}
            />
            <MetricCard
              label={t('Verbindungsabbrüche', 'Connection drops')}
              value={liveStats.sent ? liveStats.drops : '—'}
              sub={t('Zusammenhängende Fehlerfolgen', 'Consecutive failure runs')}
              tone={liveStats.drops > 0 ? 'warn' : liveStats.sent ? 'ok' : 'default'}
            />
          </div>

          <div className="g-grid g-grid-2 np-dash-grid">
            <Panel
              title={t('Ping-Verlauf', 'Ping history')}
              hint={`${t('Erfolgreiche Messungen', 'Successful samples')} · ${t('Fenster', 'window')} ${settings.historyLimit}`}
              actions={
                <button type="button" className="g-btn sm ghost" onClick={() => setLiveHost((h) => h)} title={t('Aktuell', 'Current')}>
                  <RefreshCw size={13} /> {liveSamples.length}
                </button>
              }
            >
              <div className="np-chart-box">
                {liveChartValues.length >= 2 ? (
                  <Sparkline values={liveChartValues} height={150} color="#00FF00" label={t('Ping-Verlauf in ms', 'Ping history in ms')} />
                ) : (
                  <EmptyState
                    title={t('Noch kein Verlauf', 'No history yet')}
                    text={t('Starte die Live-Messung oder einen Test, um echte Messwerte darzustellen.', 'Start the live measurement or a test to display real measurements.')}
                  />
                )}
              </div>
              <div className="np-legend">
                <span><i className="np-dot ok" /> {t('Antwortzeit in ms', 'Response time in ms')}</span>
                <span>{t('Fehlschläge werden im Paketverlust gezählt, nicht als Nullwert gezeichnet.', 'Failed samples count as packet loss and are not drawn as zero.')}</span>
              </div>
              {liveStats.sent > 0 && liveStats.lastError && (
                <Notice tone="warn">
                  <AlertTriangle size={14} /> {t('Letzter Fehler', 'Latest error')}: {liveStats.lastError}
                </Notice>
              )}
              <div className="np-chart-foot">
                <span>{t('Gespeichert', 'Saved')}: {sessions.length}</span>
                <span>{t('Rohdaten bleiben lokal', 'Raw data stays local')}</span>
              </div>
            </Panel>

            <Panel
              title={t('Verbindung & Adapter', 'Connection & adapters')}
              hint={adapters?.connectionType ? `${t('Aktiver Typ', 'Active type')}: ${adapters.connectionType}` : t('Adapterdaten', 'Adapter data')}
              actions={
                <button type="button" className="g-btn sm ghost" onClick={() => void refreshAdapters()} disabled={adaptersLoading}>
                  <RefreshCw size={13} className={adaptersLoading ? 'n-spin' : ''} /> {t('Aktualisieren', 'Refresh')}
                </button>
              }
            >
              {adaptersLoading && !adapters ? (
                <div className="g-muted g-small">{t('Adapter werden gelesen …', 'Reading adapters …')}</div>
              ) : adapters && adapters.adapters.length ? (
                <div className="g-col">
                  {adapters.adapters.map((a) => (
                    <div key={`${a.name}-${a.mac}`} className="np-adapter">
                      <div className="g-row g-between">
                        <strong>{a.name}</strong>
                        <Pill tone={/up|connected|verbunden/i.test(a.status) ? 'ok' : 'default'}>{a.status || '—'}</Pill>
                      </div>
                      <div className="g-small g-muted">{a.description}</div>
                      <div className="np-adapter-meta">
                        {a.ipv4.length > 0 && <span>IPv4: <b className="g-mono">{a.ipv4.join(', ')}</b></span>}
                        {a.gateway.length > 0 && <span>{t('Gateway', 'Gateway')}: <b className="g-mono">{a.gateway.join(', ')}</b></span>}
                        {a.linkSpeed && <span>{t('Tempo', 'Speed')}: <b>{a.linkSpeed}</b></span>}
                        {a.dns.length > 0 && <span>DNS: <b className="g-mono">{a.dns.slice(0, 3).join(', ')}</b></span>}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState
                  title={t('Keine Adapterdaten', 'No adapter data')}
                  text={adapters?.error || t('Die Windows-Netzwerkabfrage lieferte keine aktiven Adapter.', 'The Windows network query returned no active adapters.')}
                />
              )}

              {adapters && adapters.wifi.length > 0 && (
                <div className="np-wifi">
                  <div className="g-section-title"><Wifi size={13} /> WLAN</div>
                  {adapters.wifi.map((w) => (
                    <div key={w.name} className="g-col">
                      <div className="g-row g-between">
                        <span><b>{w.ssid || t('Nicht verbunden', 'Not connected')}</b> <span className="g-muted">({w.name})</span></span>
                        <Pill tone={w.signalPct !== null && w.signalPct >= 60 ? 'ok' : w.signalPct !== null ? 'warn' : 'default'}>
                          {w.signalPct !== null ? `${w.signalPct} %` : w.state || '—'}
                        </Pill>
                      </div>
                      {w.signalPct !== null && (
                        <div className="g-bar">
                          <div className={`g-bar-fill ${w.signalPct < 40 ? 'err' : w.signalPct < 60 ? 'warn' : ''}`} style={{ width: `${w.signalPct}%` }} />
                        </div>
                      )}
                      <div className="np-adapter-meta">
                        {w.radioType && <span>{w.radioType}</span>}
                        {w.receiveRate && <span>RX {w.receiveRate}</span>}
                        {w.transmitRate && <span>TX {w.transmitRate}</span>}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="np-divider" />
              <div className="g-row g-between">
                <span className="g-small g-muted">{t('Netzwerkaktivität (alle Adapter, CIM)', 'Network activity (all adapters, CIM)')}</span>
                {throughput && !throughput.ok && <Pill tone="warn">{throughput.error || t('nicht verfügbar', 'unavailable')}</Pill>}
              </div>
              <div className="g-grid g-grid-2 np-throughput">
                <div className="np-throughput-item">
                  <span className="g-muted g-small">Down</span>
                  <strong>{throughput?.ok ? rateText(throughput.rxBps) : '—'}</strong>
                </div>
                <div className="np-throughput-item">
                  <span className="g-muted g-small">Up</span>
                  <strong>{throughput?.ok ? rateText(throughput.txBps) : '—'}</strong>
                </div>
              </div>
            </Panel>
          </div>

          <Panel title={t('Befunde & Hinweise', 'Findings & tips')} hint={t('Abgeleitet aus den aktuellen Messwerten', 'Derived from current measurements')}>
            <div className="np-tips">
              {tips.map((tip, i) => (
                <div key={i} className="np-tip">
                  <Info size={14} />
                  <span>{tip}</span>
                </div>
              ))}
            </div>
            <div className="np-note">
              {t(
                'Hinweis: Ping misst ICMP-Antworten. Manche Spielserver oder Router blockieren ICMP; nutze dann den TCP-Verbindungstest. NeroPing verspricht keine Ping-Verbesserung und verändert keine Route.',
                'Note: ping measures ICMP replies. Some game servers or routers block ICMP; use the TCP connection test in that case. NeroPing does not promise ping improvements and does not change routing.',
              )}
            </div>
          </Panel>
        </>
      )}

      {active === 'tests' && (
        <>
          <PageHead
            kicker="NERO GAMING · NEROPING"
            title={t('Tests & Messreihen', 'Tests & measurement runs')}
            description={t(
              'Dauer-Ping, Stabilitätsprüfung, Serververgleich, DNS-Auflösung und TCP-Verbindungstest – alle Ergebnisse werden aus echten Messungen erzeugt.',
              'Duration ping, stability test, server comparison, DNS resolution and TCP connection test – every result comes from real measurements.',
            )}
          />
          <div className="g-grid g-grid-2">
            <Panel
              title={t('Dauer-Ping & Stabilität', 'Duration ping & stability')}
              hint={`${t('Ziel', 'Target')}: ${liveHost} · ${t('Dauer', 'Duration')} ${settings.durationSec}s`}
              actions={
                testRunning === 'duration' ? (
                  <button type="button" className="g-btn danger sm" onClick={cancelTest}>
                    <Square size={13} /> {t('Abbrechen', 'Cancel')}
                  </button>
                ) : (
                  <button type="button" className="g-btn primary sm" onClick={() => void runDurationTest()} disabled={testRunning !== null}>
                    <Play size={13} /> {t('Starten', 'Start')}
                  </button>
                )
              }
            >
              <div className="g-grid g-grid-2 np-form-grid">
                <label className="g-label">
                  {t('Testdauer (Sekunden)', 'Test duration (seconds)')}
                  <input
                    className="g-input"
                    type="number"
                    min={5}
                    max={1800}
                    value={settings.durationSec}
                    onChange={(e) => updateSettings({ durationSec: Number(e.target.value) })}
                    disabled={testRunning !== null}
                  />
                </label>
                <label className="g-label">
                  {t('Intervall (ms)', 'Interval (ms)')}
                  <input
                    className="g-input"
                    type="number"
                    min={250}
                    max={10000}
                    step={50}
                    value={settings.intervalMs}
                    onChange={(e) => updateSettings({ intervalMs: Number(e.target.value) })}
                    disabled={testRunning !== null}
                  />
                </label>
              </div>
              {testRunning === 'duration' && testProgress && (
                <div className="g-col np-progress">
                  <div className="g-row g-between g-small">
                    <span>{t('Läuft …', 'Running …')}</span>
                    <span className="g-mono">{testProgress.done} / {testProgress.total}</span>
                  </div>
                  <div className="g-bar">
                    <div className="g-bar-fill" style={{ width: `${Math.round((testProgress.done / Math.max(1, testProgress.total)) * 100)}%` }} />
                  </div>
                </div>
              )}
              {durationSamples.length > 0 && (
                <>
                  <div className="g-grid g-grid-3 np-test-metrics">
                    <MetricCard label={t('Durchschnitt', 'Average')} value={durationStats.received ? formatNumber(durationStats.avg, 1) : '—'} unit="ms" />
                    <MetricCard label={t('Jitter', 'Jitter')} value={durationStats.received ? formatNumber(durationStats.jitter, 1) : '—'} unit="ms" />
                    <MetricCard label={t('Verlust', 'Loss')} value={formatNumber(durationStats.lossPct, 1)} unit="%" tone={durationStats.lossPct > 0 ? 'warn' : 'ok'} />
                  </div>
                  <div className="np-chart-box">
                    <Sparkline values={durationSamples.filter((s) => s.ok && s.rttMs !== null).map((s) => Number(s.rttMs))} height={100} label={t('Ping-Verlauf', 'Ping history')} />
                  </div>
                </>
              )}
              {lastTest && (
                <div className="g-row g-between np-last-test">
                  <div>
                    <div className="g-small g-muted">{t('Letzter Test', 'Last test')}: {lastTest.name}</div>
                    <div className="g-small">
                      {t('Gesendet', 'Sent')}: {lastTest.stats.sent} · {t('Empfangen', 'Received')}: {lastTest.stats.received} · {t('Verlust', 'Loss')}: {formatNumber(lastTest.stats.lossPct, 1)} % · {t('Abbrüche', 'Drops')}: {lastTest.stats.drops}
                    </div>
                  </div>
                  <div className="g-row">
                    <button type="button" className="g-btn sm ghost" onClick={() => void exportSessionFile(lastTest, 'csv')}><Download size={13} /> CSV</button>
                    <button type="button" className="g-btn sm ghost" onClick={() => setViewSession(lastTest)}><Eye size={13} /> {t('Ansehen', 'View')}</button>
                  </div>
                </div>
              )}
              {testRunning === 'duration' && durationSamples.length === 0 && <div className="g-muted g-small">{t('Warte auf erste Antwort …', 'Waiting for first reply …')}</div>}
            </Panel>

            <Panel
              title={t('Einzelping & Verbindungstest', 'Single ping & connection test')}
              hint={t('Direkte Prüfungen ohne Dauerbetrieb', 'Direct checks without continuous monitoring')}
            >
              <div className="g-col">
                <div className="g-row g-between np-check-row">
                  <div>
                    <strong className="g-small">ICMP · {liveHost}</strong>
                    <div className="g-small g-muted">{t('Ein Paket an das Live-Ziel', 'One packet to the live target')}</div>
                  </div>
                  <div className="g-row">
                    <button type="button" className="g-btn sm" onClick={() => void runSingle()} disabled={singleRunning}>
                      <Zap size={13} /> {singleRunning ? '…' : t('Pingen', 'Ping')}
                    </button>
                    {singleResult && (
                      <Pill tone={singleResult.ok ? 'ok' : 'err'}>
                        {singleResult.ok ? `${formatMs(singleResult.rttMs)} · TTL ${singleResult.ttl ?? '—'}` : singleResult.error || t('Keine Antwort', 'No reply')}
                      </Pill>
                    )}
                  </div>
                </div>

                <div className="np-divider" />
                <div className="g-col">
                  <div className="g-section-title"><Globe size={13} /> DNS</div>
                  <div className="np-inline-form">
                    <input className="g-input g-mono" value={dnsHost} onChange={(e) => setDnsHost(e.target.value)} placeholder="example.com" spellCheck={false} />
                    <button type="button" className="g-btn" onClick={() => void runDns()} disabled={dnsRunning}>
                      <Globe size={13} /> {dnsRunning ? t('Löst auf …', 'Resolving …') : t('DNS testen', 'Test DNS')}
                    </button>
                  </div>
                  {dnsResult && (
                    dnsResult.ok ? (
                      <div className="np-result-box">
                        <div className="g-row g-between">
                          <strong>{dnsResult.host}</strong>
                          <Pill tone="ok">{formatMs(dnsResult.durationMs, 1)}</Pill>
                        </div>
                        <div className="g-small g-mono">{dnsResult.addresses.map((a) => `${a.address} (IPv${a.family})`).join(', ') || dnsResult.ipv4.concat(dnsResult.ipv6).join(', ')}</div>
                        {dnsResult.reverse.length > 0 && <div className="g-small g-muted">PTR: {dnsResult.reverse.join(', ')}</div>}
                        {dnsResult.ipv6.length > 0 && <div className="g-small g-muted">IPv6: {dnsResult.ipv6.slice(0, 4).join(', ')}</div>}
                      </div>
                    ) : (
                      <Notice tone="warn"><AlertTriangle size={14} /> {dnsResult.error || t('Auflösung fehlgeschlagen', 'Resolution failed')}</Notice>
                    )
                  )}
                </div>

                <div className="np-divider" />
                <div className="g-col">
                  <div className="g-section-title"><Server size={13} /> TCP</div>
                  <div className="np-inline-form np-tcp-form">
                    <input className="g-input g-mono" value={tcpHost} onChange={(e) => setTcpHost(e.target.value)} placeholder="Host" spellCheck={false} />
                    <input className="g-input g-mono np-port" value={tcpPort} onChange={(e) => setTcpPort(e.target.value)} placeholder="443" inputMode="numeric" />
                    <button type="button" className="g-btn" onClick={() => void runTcp()} disabled={tcpRunning}>
                      <Server size={13} /> {tcpRunning ? t('Verbinde …', 'Connecting …') : t('Verbinden', 'Connect')}
                    </button>
                  </div>
                  {tcpResult && (
                    tcpResult.ok ? (
                      <div className="np-result-box">
                        <div className="g-row g-between">
                          <strong>{tcpResult.host}:{tcpResult.port}</strong>
                          <Pill tone="ok">{t('Verbunden', 'Connected')} · {formatMs(tcpResult.connectMs, 1)}</Pill>
                        </div>
                        <div className="g-small g-muted g-mono">{tcpResult.remoteAddress || tcpResult.host} · {t('lokaler Port', 'local port')} {tcpResult.localPort ?? '—'}</div>
                        <div className="g-small g-muted">{t('Misst nur den TCP-Verbindungsaufbau, kein Spielprotokoll.', 'Measures TCP handshake time only, not a game protocol.')}</div>
                      </div>
                    ) : (
                      <Notice tone="warn"><AlertTriangle size={14} /> {tcpResult.error || t('Verbindung fehlgeschlagen', 'Connection failed')}</Notice>
                    )
                  )}
                </div>
              </div>
            </Panel>
          </div>

          <Panel
            title={t('Serververgleich', 'Server comparison')}
            hint={t('Mehrere Ziele gleichzeitig pro Runde messen', 'Measure multiple targets concurrently per round')}
            actions={
              testRunning === 'compare' ? (
                <button type="button" className="g-btn danger sm" onClick={cancelTest}><Square size={13} /> {t('Abbrechen', 'Cancel')}</button>
              ) : (
                <button type="button" className="g-btn primary sm" onClick={() => void runCompare()} disabled={testRunning !== null}>
                  <Play size={13} /> {t('Vergleich starten', 'Start comparison')}
                </button>
              )
            }
          >
            <div className="np-compare-top">
              <label className="g-label np-compare-targets">
                {t('Server (eine Zeile, Komma oder Semikolon getrennt, max. 8)', 'Servers (one per line, comma or semicolon separated, max. 8)')}
                <textarea
                  className="g-textarea g-mono"
                  rows={3}
                  value={compareInput}
                  onChange={(e) => setCompareInput(e.target.value)}
                  disabled={testRunning !== null}
                  spellCheck={false}
                />
              </label>
              <div className="g-col np-compare-opts">
                <label className="g-label">
                  {t('Runden pro Server', 'Rounds per server')}
                  <input
                    className="g-input"
                    type="number"
                    min={2}
                    max={100}
                    value={settings.compareRounds}
                    onChange={(e) => updateSettings({ compareRounds: Number(e.target.value) })}
                    disabled={testRunning !== null}
                  />
                </label>
                {testRunning === 'compare' && testProgress && (
                  <div className="g-col">
                    <div className="g-row g-between g-small"><span>{t('Läuft …', 'Running …')}</span><span className="g-mono">{testProgress.done} / {testProgress.total}</span></div>
                    <div className="g-bar"><div className="g-bar-fill" style={{ width: `${Math.round((testProgress.done / Math.max(1, testProgress.total)) * 100)}%` }} /></div>
                  </div>
                )}
              </div>
            </div>
            {compareRows.length > 0 ? (
              <div className="g-table-wrap np-table-wrap">
                <table className="g-table">
                  <thead>
                    <tr>
                      <th>{t('Server', 'Server')}</th>
                      <th>{t('Aktuell', 'Current')}</th>
                      <th>{t('Ø', 'Avg')}</th>
                      <th>{t('Min', 'Min')}</th>
                      <th>{t('Max', 'Max')}</th>
                      <th>{t('Jitter', 'Jitter')}</th>
                      <th>{t('Verlust', 'Loss')}</th>
                      <th>{t('Abbrüche', 'Drops')}</th>
                      <th>{t('Messungen', 'Samples')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compareRows.map((r) => (
                      <tr key={r.target}>
                        <td className="g-mono">{r.target} {r.running && <span className="np-running-dot" />}</td>
                        <td>{r.stats.current !== null ? formatMs(r.stats.current) : '—'}</td>
                        <td>{r.stats.received ? formatMs(r.stats.avg) : '—'}</td>
                        <td>{r.stats.received ? formatMs(r.stats.min) : '—'}</td>
                        <td>{r.stats.received ? formatMs(r.stats.max) : '—'}</td>
                        <td>{r.stats.received > 1 ? formatMs(r.stats.jitter) : '—'}</td>
                        <td><Pill tone={r.stats.lossPct > settings.warnLossPct ? 'err' : r.stats.lossPct > 0 ? 'warn' : 'ok'}>{formatNumber(r.stats.lossPct, 1)} %</Pill></td>
                        <td>{r.stats.drops}</td>
                        <td>{r.stats.sent}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                title={t('Noch kein Vergleich', 'No comparison yet')}
                text={t('Trage Server ein und starte den Vergleich. Jede Runde sendet an alle Server gleichzeitig ein ICMP-Paket.', 'Enter servers and start the comparison. Each round sends one ICMP packet to all servers concurrently.')}
              />
            )}
          </Panel>
        </>
      )}

      {active === 'sessions' && (
        <>
          <PageHead
            kicker="NERO GAMING · NEROPING"
            title={t('Messverlauf', 'Measurement history')}
            description={t(
              'Gespeicherte Live- und Testmessungen bleiben lokal. Du kannst sie ansehen, als CSV oder JSON exportieren und löschen.',
              'Saved live and test measurements stay local. You can view them, export them as CSV or JSON, and delete them.',
            )}
            actions={
              sessions.length > 0 ? (
                <button type="button" className="g-btn ghost sm" onClick={() => void exportGamingJson(`NeroPing-Verlauf-${nowStamp()}.json`, { schema: 'neroping-sessions-1', sessions }, 'NeroPing')}>
                  <Download size={13} /> {t('Alle exportieren', 'Export all')}
                </button>
              ) : undefined
            }
          />
          <Panel>
            {sessions.length === 0 ? (
              <EmptyState
                title={t('Noch keine gespeicherten Messungen', 'No saved measurements yet')}
                text={t('Beende eine Live-Messung oder starte einen Dauer-Ping, um Ergebnisse im Verlauf zu speichern.', 'Stop a live measurement or run a duration ping to save results to history.')}
              />
            ) : (
              <div className="g-table-wrap">
                <table className="g-table">
                  <thead>
                    <tr>
                      <th>{t('Name', 'Name')}</th>
                      <th>{t('Ziel', 'Target')}</th>
                      <th>{t('Zeit', 'Time')}</th>
                      <th>{t('Ø', 'Avg')}</th>
                      <th>{t('Jitter', 'Jitter')}</th>
                      <th>{t('Verlust', 'Loss')}</th>
                      <th>{t('Aktionen', 'Actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.map((s) => (
                      <tr key={s.id}>
                        <td><strong>{s.name}</strong></td>
                        <td className="g-mono">{s.host}</td>
                        <td>{formatLocalTime(s.startedAt)}</td>
                        <td>{s.stats.received ? formatMs(s.stats.avg) : '—'}</td>
                        <td>{s.stats.received > 1 ? formatMs(s.stats.jitter) : '—'}</td>
                        <td><Pill tone={s.stats.lossPct > 0 ? 'warn' : 'ok'}>{formatNumber(s.stats.lossPct, 1)} %</Pill></td>
                        <td>
                          <div className="g-row np-action-row">
                            <button type="button" className="g-btn sm ghost" title={t('Ansehen', 'View')} onClick={() => setViewSession(s)}><Eye size={13} /></button>
                            <button type="button" className="g-btn sm ghost" title="CSV" onClick={() => void exportSessionFile(s, 'csv')}><Download size={13} /></button>
                            <button type="button" className="g-btn sm ghost" title="JSON" onClick={() => void exportSessionFile(s, 'json')}><FileText size={13} /></button>
                            <button type="button" className="g-btn sm danger" title={t('Löschen', 'Delete')} onClick={() => deleteSession(s)}><Trash2 size={13} /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}

      {active === 'profiles' && (
        <>
          <PageHead
            kicker="NERO GAMING · NEROPING"
            title={t('Spielprofile', 'Game profiles')}
            description={t(
              'Ordne Spielen typische Server zu und starte Überwachung oder Vergleich mit einem Klick. Profile werden lokal gespeichert und können exportiert/importiert werden.',
              'Assign typical servers to games and start monitoring or comparison with one click. Profiles are stored locally and can be exported/imported.',
            )}
            actions={
              <div className="g-row">
                <button type="button" className="g-btn ghost sm" onClick={() => void importProfiles()}><Upload size={13} /> {t('Importieren', 'Import')}</button>
                <button type="button" className="g-btn ghost sm" onClick={() => void exportProfiles()}><Download size={13} /> {t('Exportieren', 'Export')}</button>
                <button type="button" className="g-btn primary sm" onClick={openNewProfile}><Plus size={13} /> {t('Neues Profil', 'New profile')}</button>
              </div>
            }
          />
          {profiles.length === 0 ? (
            <Panel>
              <EmptyState
                title={t('Noch keine Spielprofile', 'No game profiles yet')}
                text={t('Lege ein Profil an, z. B. „Valorant“ mit den Servern deiner Region. Server werden als Hostname oder IP eingetragen.', 'Create a profile, e.g. "Valorant" with servers for your region. Servers are entered as hostname or IP.')}
              />
            </Panel>
          ) : (
            <div className="g-grid g-grid-2">
              {profiles.map((p) => (
                <Panel
                  key={p.id}
                  title={<><Server size={15} /> {p.name}</>}
                  hint={p.game || t('Allgemein', 'General')}
                  actions={
                    <div className="g-row">
                      <button type="button" className="g-btn sm primary" onClick={() => startProfile(p)}><Activity size={13} /> {t('Überwachen', 'Monitor')}</button>
                      <button type="button" className="g-btn sm ghost" onClick={() => compareProfile(p)}><Zap size={13} /> {t('Vergleich', 'Compare')}</button>
                    </div>
                  }
                >
                  <div className="np-profile-servers">
                    {p.servers.map((srv) => (
                      <span key={srv} className="np-server-chip g-mono">{srv}</span>
                    ))}
                  </div>
                  {p.notes && <p className="np-profile-notes">{p.notes}</p>}
                  <div className="g-row g-between np-profile-foot">
                    <span className="g-small g-muted">{t('Aktualisiert', 'Updated')}: {formatLocalTime(p.updatedAt)}</span>
                    <div className="g-row np-action-row">
                      <button type="button" className="g-btn sm ghost" title={t('Bearbeiten', 'Edit')} onClick={() => openEditProfile(p)}><Pencil size={13} /></button>
                      <button type="button" className="g-btn sm ghost" title={t('Duplizieren', 'Duplicate')} onClick={() => duplicateProfile(p)}><Copy size={13} /></button>
                      <button type="button" className="g-btn sm danger" title={t('Löschen', 'Delete')} onClick={() => deleteProfile(p)}><Trash2 size={13} /></button>
                    </div>
                  </div>
                </Panel>
              ))}
            </div>
          )}
          <Notice tone="info">
            <Info size={14} />
            <span>
              {t(
                'Profile ändern keine Spiel- oder Systemkonfiguration. Sie starten ausschließlich Messungen an den eingetragenen Servern; Anti-Cheat- oder Spielprozesse werden nicht berührt.',
                'Profiles do not change game or system configuration. They only start measurements to the listed servers; anti-cheat or game processes are not touched.',
              )}
            </span>
          </Notice>
        </>
      )}

      {active === 'info' && (
        <>
          <PageHead
            kicker="NERO GAMING · NEROPING"
            title={t('Einstellungen & Methodik', 'Settings & methodology')}
            description={t(
              'Messparameter, Export/Import, Diagnosebericht und nachvollziehbare Berechnungsgrundlagen.',
              'Measurement parameters, export/import, diagnostics report and transparent calculation methods.',
            )}
          />
          <div className="g-grid g-grid-2">
            <Panel title={t('Messparameter', 'Measurement parameters')} hint={t('Änderungen gelten für die nächste Messung bzw. den nächsten Test.', 'Changes apply to the next measurement or test.')}>
              <div className="g-grid g-grid-2 np-form-grid">
                <label className="g-label">{t('Intervall (ms)', 'Interval (ms)')}<input className="g-input" type="number" min={250} max={10000} step={50} value={settings.intervalMs} onChange={(e) => updateSettings({ intervalMs: Number(e.target.value) })} /></label>
                <label className="g-label">Timeout (ms)<input className="g-input" type="number" min={250} max={10000} step={50} value={settings.timeoutMs} onChange={(e) => updateSettings({ timeoutMs: Number(e.target.value) })} /></label>
                <label className="g-label">{t('Verlaufsfenster (Messungen)', 'History window (samples)')}<input className="g-input" type="number" min={30} max={600} value={settings.historyLimit} onChange={(e) => updateSettings({ historyLimit: Number(e.target.value) })} /></label>
                <label className="g-label">{t('Testdauer (s)', 'Test duration (s)')}<input className="g-input" type="number" min={5} max={1800} value={settings.durationSec} onChange={(e) => updateSettings({ durationSec: Number(e.target.value) })} /></label>
                <label className="g-label">{t('Vergleichsrunden', 'Comparison rounds')}<input className="g-input" type="number" min={2} max={100} value={settings.compareRounds} onChange={(e) => updateSettings({ compareRounds: Number(e.target.value) })} /></label>
                <label className="g-label">{t('Richtwert Ping (ms)', 'Ping threshold (ms)')}<input className="g-input" type="number" min={10} max={2000} value={settings.warnPingMs} onChange={(e) => updateSettings({ warnPingMs: Number(e.target.value) })} /></label>
                <label className="g-label">{t('Richtwert Jitter (ms)', 'Jitter threshold (ms)')}<input className="g-input" type="number" min={1} max={1000} value={settings.warnJitterMs} onChange={(e) => updateSettings({ warnJitterMs: Number(e.target.value) })} /></label>
                <label className="g-label">{t('Richtwert Verlust (%)', 'Loss threshold (%)')}<input className="g-input" type="number" min={0} max={100} step={0.1} value={settings.warnLossPct} onChange={(e) => updateSettings({ warnLossPct: Number(e.target.value) })} /></label>
              </div>
              <div className="g-row np-settings-actions">
                <button type="button" className="g-btn ghost sm" onClick={() => void exportSettings()}><Download size={13} /> {t('Einstellungen exportieren', 'Export settings')}</button>
                <button type="button" className="g-btn ghost sm" onClick={() => void importSettings()}><Upload size={13} /> {t('Einstellungen importieren', 'Import settings')}</button>
              </div>
            </Panel>

            <Panel title={t('Diagnose & Support', 'Diagnostics & support')} hint={`NeroPing ${APP_VERSION} · lokal · offline`}>
              <p className="np-text">
                {t(
                  'Der Diagnosebericht enthält App- und Systeminformationen, aktuelle Einstellungen, Messwerte, Adapterdaten und die relevanten Log-Einträge. Es werden keine Daten automatisch gesendet.',
                  'The diagnostics report contains app and system information, current settings, measurements, adapter data and relevant log entries. No data is sent automatically.',
                )}
              </p>
              <div className="g-row">
                <button type="button" className="g-btn primary" onClick={() => void exportDiagnostics()}><Save size={14} /> {t('Diagnosebericht exportieren', 'Export diagnostics report')}</button>
                <button type="button" className="g-btn ghost" onClick={() => void refreshAdapters()} disabled={adaptersLoading}><RefreshCw size={14} /> {t('Adapter neu lesen', 'Refresh adapters')}</button>
              </div>
              <div className="np-divider" />
              <dl className="g-kv">
                <dt>{t('Version', 'Version')}</dt><dd>{APP_VERSION}</dd>
                <dt>{t('Plattform', 'Platform')}</dt><dd>Windows · Electron</dd>
                <dt>{t('Datenhaltung', 'Data storage')}</dt><dd>{t('lokal (AppData / kv)', 'local (AppData / kv)')}</dd>
                <dt>{t('Cloud', 'Cloud')}</dt><dd>{t('keine', 'none')}</dd>
              </dl>
            </Panel>
          </div>

          <Panel title={t('Messmethodik & Grenzen', 'Measurement methodology & limits')}>
            <div className="np-method">
              <div>
                <h3>ICMP-Ping</h3>
                <p>{t('Jede Probe startet Windows ping.exe mit genau einem Paket (-n 1) und dem eingestellten Timeout (-w). Die Laufzeit wird aus der Antwort (Zeit/time in ms) gelesen; TTL wird mitgeführt. „Zeit<1ms“ bedeutet eine Auflösung unterhalb der Windows-Ausgabe und wird als 0,5 ms geführt.', 'Each probe runs Windows ping.exe with exactly one packet (-n 1) and the configured timeout (-w). The latency is read from the reply (time/Zeit in ms); TTL is recorded. "time<1ms" is below Windows output resolution and is stored as 0.5 ms.')}</p>
              </div>
              <div>
                <h3>{t('Kennzahlen', 'Metrics')}</h3>
                <p>{t('Paketverlust = fehlgeschlagene Proben / gesendete Proben. Jitter = Mittelwert der absoluten Differenzen aufeinanderfolgender erfolgreicher Antworten. Verbindungsabbrüche = Anzahl zusammenhängender Fehlerfolgen. Min/Max/Ø beziehen sich nur auf erfolgreiche Antworten.', 'Packet loss = failed samples / sent samples. Jitter = mean absolute difference of consecutive successful replies. Connection drops = number of consecutive failure runs. Min/max/avg use successful replies only.')}</p>
              </div>
              <div>
                <h3>{t('Grenzen', 'Limits')}</h3>
                <p>{t('Gemessen wird die ICMP-Umlaufzeit von diesem PC zum Ziel. Das ist nicht automatisch die Latenz eines Spiels (eigene Server, TCP/UDP-Protokoll, Warteschlangen). ICMP kann von Servern/Routern blockiert werden; der TCP-Test prüft den Verbindungsaufbau, nicht den Spielverkehr. Die Reihenfolge und Laufzeit hängt auch vom Windows-Ping-Prozess ab; sehr kleine Unterschiede sind daher nicht als physische Latenz zu werten.', 'Measured is the ICMP round-trip time from this PC to the target. This is not automatically game latency (different servers, TCP/UDP protocol, queues). Servers/routers may block ICMP; the TCP test checks connection establishment, not game traffic. Timing also includes the Windows ping process, so very small differences are not physical latency.')}</p>
              </div>
              <div>
                <h3>{t('Datenschutz', 'Privacy')}</h3>
                <p>{t('Alle Proben, Profile und Verläufe bleiben auf diesem Gerät. Es gibt keine Telemetrie, keine Konten und keine Cloud-Verbindung.', 'All samples, profiles and history stay on this device. There is no telemetry, no accounts and no cloud connection.')}</p>
              </div>
            </div>
          </Panel>
        </>
      )}

      {profileEditor && (
        <Modal title={profileEditor.id ? t('Profil bearbeiten', 'Edit profile') : t('Neues Spielprofil', 'New game profile')} onClose={() => setProfileEditor(null)}>
          <div className="g-col">
            <label className="g-label">
              {t('Profilname *', 'Profile name *')}
              <input className="g-input" value={profileEditor.name} onChange={(e) => setProfileEditor({ ...profileEditor, name: e.target.value })} placeholder={t('z. B. Valorant EU', 'e.g. Valorant EU')} />
            </label>
            <label className="g-label">
              {t('Spiel', 'Game')}
              <input className="g-input" value={profileEditor.game} onChange={(e) => setProfileEditor({ ...profileEditor, game: e.target.value })} placeholder={t('optional', 'optional')} />
            </label>
            <label className="g-label">
              {t('Server (eine Zeile oder Komma; Hostname/IP)', 'Servers (one per line or comma; hostname/IP)')}
              <textarea className="g-textarea g-mono" rows={4} value={profileEditor.servers} onChange={(e) => setProfileEditor({ ...profileEditor, servers: e.target.value })} placeholder={'1.1.1.1\n8.8.8.8'} spellCheck={false} />
            </label>
            <label className="g-label">
              {t('Notizen', 'Notes')}
              <textarea className="g-textarea" rows={3} value={profileEditor.notes} onChange={(e) => setProfileEditor({ ...profileEditor, notes: e.target.value })} />
            </label>
            <div className="g-row g-between">
              <span className="g-small g-muted">{t('Ungültige Server werden beim Speichern ignoriert.', 'Invalid servers are ignored on save.')}</span>
              <div className="g-row">
                <button type="button" className="g-btn ghost" onClick={() => setProfileEditor(null)}>{t('Abbrechen', 'Cancel')}</button>
                <button type="button" className="g-btn primary" onClick={saveProfileEditor}><Save size={14} /> {t('Speichern', 'Save')}</button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {viewSession && (
        <Modal
          title={viewSession.name}
          onClose={() => setViewSession(null)}
          wide
        >
          <div className="g-row g-between">
            <div>
              <div className="g-small g-muted">{t('Ziel', 'Target')}: <span className="g-mono">{viewSession.host}</span> · {formatLocalTime(viewSession.startedAt)} – {formatLocalTime(viewSession.endedAt)}</div>
              <div className="g-small g-muted">{t('Intervall', 'Interval')}: {viewSession.intervalMs} ms · Timeout: {viewSession.timeoutMs} ms</div>
            </div>
            <Pill tone={viewSession.stats.lossPct > 0 ? 'warn' : 'ok'}>{t('Verlust', 'Loss')} {formatNumber(viewSession.stats.lossPct, 1)} %</Pill>
          </div>
          <div className="g-grid g-grid-4">
            <MetricCard label={t('Durchschnitt', 'Average')} value={viewSession.stats.received ? formatNumber(viewSession.stats.avg, 1) : '—'} unit="ms" />
            <MetricCard label={t('Min / Max', 'Min / max')} value={`${formatNumber(viewSession.stats.min, 1)} / ${formatNumber(viewSession.stats.max, 1)}`} unit="ms" />
            <MetricCard label={t('Jitter', 'Jitter')} value={formatNumber(viewSession.stats.jitter, 1)} unit="ms" />
            <MetricCard label={t('Abbrüche', 'Drops')} value={viewSession.stats.drops} sub={`${viewSession.stats.received}/${viewSession.stats.sent} ${t('Antworten', 'replies')}`} />
          </div>
          <div className="np-chart-box">
            <Sparkline values={viewSession.samples.filter((s) => s.ok && s.rttMs !== null).map((s) => Number(s.rttMs))} height={120} label={t('Ping-Verlauf', 'Ping history')} />
          </div>
          <div className="g-table-wrap g-scroll np-session-samples">
            <table className="g-table">
              <thead>
                <tr><th>#</th><th>{t('Zeit', 'Time')}</th><th>{t('Ergebnis', 'Result')}</th><th>{t('TTL', 'TTL')}</th><th>{t('Fehler', 'Error')}</th></tr>
              </thead>
              <tbody>
                {viewSession.samples.slice(-150).map((s) => (
                  <tr key={`${s.seq}-${s.at}`}>
                    <td className="g-mono">{s.seq}</td>
                    <td>{new Date(s.at).toLocaleTimeString('de-DE')}</td>
                    <td>{s.ok ? <Pill tone="ok">{formatMs(s.rttMs)}</Pill> : <Pill tone="err">{t('Verlust', 'Lost')}</Pill>}</td>
                    <td className="g-mono">{s.ttl ?? '—'}</td>
                    <td className="g-small g-muted">{s.error ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="g-row g-between">
            <span className="g-small g-muted">{t('Es werden die letzten 150 Proben angezeigt; Export enthält alle.', 'Showing the latest 150 samples; export contains all.')}</span>
            <div className="g-row">
              <button type="button" className="g-btn ghost sm" onClick={() => void exportSessionFile(viewSession, 'csv')}><Download size={13} /> CSV</button>
              <button type="button" className="g-btn ghost sm" onClick={() => void exportSessionFile(viewSession, 'json')}><FileText size={13} /> JSON</button>
              <button type="button" className="g-btn ghost sm" onClick={() => setViewSession(null)}><X size={13} /> {t('Schließen', 'Close')}</button>
            </div>
          </div>
        </Modal>
      )}
    </GamingShell>
  );
}
