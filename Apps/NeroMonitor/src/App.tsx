import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Cpu,
  Download,
  Eye,
  FileText,
  Gauge,
  HardDrive,
  Layers,
  Monitor,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Save,
  Settings,
  Square,
  Thermometer,
  Trash2,
} from 'lucide-react';
import { createLogger, formatBytes, host } from '@nero/platform';
import {
  DEFAULT_OVERLAY_CONFIG,
  DEFAULT_THRESHOLDS,
  buildSessionSample,
  compareSessions,
  downsampleSamples,
  evaluateThresholds,
  normalizeOverlayConfig,
  normalizeThresholds,
  samplesToCsv,
  summarizeFps,
  summarizeSession,
  type BenchmarkResult,
  type FpsSummary,
  type MonitorSample,
  type OverlayConfig,
  type SessionRecord,
  type SessionSample,
  type Thresholds,
} from './core/stats';
import {
  collectGamingDiagnostics,
  exportGamingJson,
  formatLocalTime,
  formatNumber,
  gamingInvoke,
  useGamingPrefs,
  EmptyState,
  GamingShell,
  MetricCard,
  Notice,
  PageHead,
  Panel,
  Pill,
  Sparkline,
  publishGamingState,
  loadJsonSetting,
  saveJsonSetting,
  nowStamp,
} from '@nero/gaming';

const log = createLogger('neromonitor');
const SESSIONS_KEY = 'neromonitor:sessions';
const BENCH_KEY = 'neromonitor:benchmarks';
const THRESH_KEY = 'neromonitor:thresholds';
const OVERLAY_KEY = 'neromonitor:overlay';

interface SamplerState {
  ok: boolean;
  running: boolean;
  lastError?: string | null;
  latest: MonitorSample | null;
  platform?: string;
}

interface ProcessRow {
  name: string;
  pid: number;
  cpuPct: number;
  memMB: number;
}

interface HardwareInfo {
  ok?: boolean;
  hostname?: string;
  osCaption?: string | null;
  osBuild?: string | null;
  os?: string;
  cpuName?: string;
  cpuCores?: number | null;
  cpuLogical?: number | null;
  cpuMaxClockMHz?: number | null;
  totalRam?: number;
  freeRam?: number;
  gpuName?: string | null;
  gpuDriver?: string | null;
  gpuVram?: number | null;
  manufacturer?: string | null;
  model?: string | null;
  drives?: { id: string; label: string; total: number; free: number }[];
}

interface HotkeyState {
  toggleOverlay: boolean;
  toggleRecord: boolean;
  skipped?: boolean;
}

interface ToastItem {
  id: number;
  text: string;
  kind: 'ok' | 'err' | 'warn';
}

type OverlayConfigPatch = Partial<Omit<OverlayConfig, 'metrics' | 'modules'>> & {
  metrics?: Partial<OverlayConfig['metrics']>;
  modules?: Partial<OverlayConfig['modules']>;
};

const ZERO_FPS: FpsSummary = {
  samples: 0,
  avgFps: 0,
  minFps: 0,
  maxFps: 0,
  avgFrametimeMs: 0,
  maxFrametimeMs: 0,
  low1Fps: 0,
  low01Fps: 0,
};

function desktopOn(channel: string, callback: (data: unknown) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const bridge = window.neroDesktop as unknown as { on?: (ch: string, cb: (data: unknown) => void) => () => void } | undefined;
  if (!bridge?.on) return () => undefined;
  return bridge.on(channel, callback);
}

function MonitorOverlay({ t, lang }: { t: (de: string, en: string) => string; lang: 'de' | 'en' }) {
  const [sample, setSample] = useState<MonitorSample | null>(null);
  const [fps, setFps] = useState(0);
  const [ft, setFt] = useState(0);
  const [cfg, setCfg] = useState<OverlayConfig>(DEFAULT_OVERLAY_CONFIG);
  const [now, setNow] = useState(() => new Date());
  const [companions, setCompanions] = useState({ steam: false, discord: false, xbox: false });

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (cfg.mode !== 'combined' || !cfg.modules.companion) return;
    let alive = true;
    const poll = async () => {
      if (!host.isDesktop) return;
      try {
        const res = await gamingInvoke<{ ok?: boolean; steam?: boolean; discord?: boolean; xbox?: boolean }>('nero:gaming:monitor-companion-status');
        if (alive && res) setCompanions({ steam: !!res.steam, discord: !!res.discord, xbox: !!res.xbox });
      } catch {
        /* Status bleibt beim letzten Wert */
      }
    };
    void poll();
    const id = window.setInterval(poll, 5000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [cfg.mode, cfg.modules.companion]);

  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    return () => {
      document.documentElement.style.background = '';
      document.body.style.background = '';
    };
  }, []);

  useEffect(() => {
    let alive = true;
    let raf = 0;
    let last = performance.now();
    let lastUi = 0;
    const fts: number[] = [];
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      if (dt > 0 && dt < 2000) {
        fts.push(dt);
        if (fts.length > 240) fts.shift();
      }
      if (now - lastUi > 500) {
        const s = summarizeFps(fts);
        setFps(s.avgFps);
        setFt(fts.length ? fts[fts.length - 1] : 0);
        lastUi = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const pollLatest = async () => {
      if (!alive) return;
      try {
        const st = await gamingInvoke<SamplerState>('nero:gaming:monitor-latest');
        if (alive && st.latest) setSample(st.latest);
      } catch {
        /* Overlay bleibt bei letztem Wert */
      }
    };
    const pollCfg = async () => {
      if (!alive) return;
      try {
        const res = await gamingInvoke<{ config?: OverlayConfig }>('nero:gaming:monitor-overlay-get');
        if (alive && res?.config) setCfg(normalizeOverlayConfig(res.config));
      } catch {
        /* ignore */
      }
    };
    void gamingInvoke('nero:gaming:monitor-start').catch(() => undefined);
    void pollLatest();
    void pollCfg();
    const a = window.setInterval(pollLatest, 700);
    const b = window.setInterval(pollCfg, 1500);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.clearInterval(a);
      window.clearInterval(b);
    };
  }, []);

  const metrics = cfg.metrics;
  const tempMain = sample ? (sample.gpuTempC ?? sample.cpuTempC) : null;
  const gpuText = sample && sample.gpuUtil !== null ? `${sample.gpuUtil.toFixed(0)} %` : '—';
  const ramPct = sample?.ramPct ?? (sample && sample.ramTotal && sample.ramUsed ? (sample.ramUsed / sample.ramTotal) * 100 : null);
  const closeOverlay = () => {
    void gamingInvoke('nero:gaming:monitor-overlay-close').catch(() => undefined);
  };
  const fmtTemp = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(0)}°C` : '—');

  return (
    <div className={`mon-overlay-root ${cfg.mode}`}>
      <div className="mon-overlay-head">
        <span className="g-dot" />
        <strong>NERO MONITOR</strong>
        <span className="mon-overlay-mode">
          {cfg.mode === 'combined' ? t('Kombiniert', 'Combined') : cfg.mode === 'extended' ? t('Erweitert', 'Extended') : t('Kompakt', 'Compact')}
        </span>
        <button type="button" className="mon-overlay-close" onClick={closeOverlay} title={t('Overlay schließen', 'Close overlay')}>
          ×
        </button>
      </div>
      <div className={`mon-overlay-grid ${cfg.mode === 'extended' ? 'extended' : ''}`}>
        {metrics.fps && (
          <div className="mon-ov-metric">
            <span>FPS</span>
            <strong>{fps.toFixed(1)}</strong>
          </div>
        )}
        {metrics.frametime && (
          <div className="mon-ov-metric">
            <span>Frametime</span>
            <strong>{ft.toFixed(1)} ms</strong>
          </div>
        )}
        {metrics.cpu && (
          <div className="mon-ov-metric">
            <span>CPU</span>
            <strong>{sample && sample.cpuLoad !== null ? `${sample.cpuLoad.toFixed(0)} %` : '—'}</strong>
          </div>
        )}
        {metrics.gpu && (
          <div className="mon-ov-metric">
            <span>GPU</span>
            <strong>{gpuText}</strong>
          </div>
        )}
        {metrics.ram && (
          <div className="mon-ov-metric">
            <span>RAM</span>
            <strong>{typeof ramPct === 'number' ? `${ramPct.toFixed(0)} %` : '—'}</strong>
          </div>
        )}
        {metrics.temp && (
          <div className="mon-ov-metric">
            <span>Temp</span>
            <strong>{fmtTemp(tempMain)}</strong>
          </div>
        )}
        {cfg.mode === 'extended' && (
          <>
            <div className="mon-ov-metric">
              <span>CPU Temp</span>
              <strong>{fmtTemp(sample?.cpuTempC)}</strong>
            </div>
            <div className="mon-ov-metric">
              <span>VRAM</span>
              <strong>{sample?.gpuVramUsed ? formatBytes(sample.gpuVramUsed) : '—'}</strong>
            </div>
            <div className="mon-ov-metric">
              <span>{t('Takt', 'Clock')}</span>
              <strong>{sample?.gpuClockMHz ? `${sample.gpuClockMHz.toFixed(0)} MHz` : sample?.cpuClockMHz ? `${sample.cpuClockMHz.toFixed(0)} MHz` : '—'}</strong>
            </div>
            <div className="mon-ov-metric">
              <span>{t('Netz', 'Net')}</span>
              <strong>{sample ? `${formatBytes(sample.netRxBps ?? 0)}/s` : '—'}</strong>
            </div>
          </>
        )}
      </div>
      {cfg.mode === 'combined' && (
        <div className="mon-overlay-widgets">
          {cfg.modules.clock && (
            <div className="mon-ov-widget">
              <span>{t('Uhrzeit', 'Clock')}</span>
              <strong>
                {now.toLocaleTimeString(lang === 'de' ? 'de-DE' : 'en-US', { hour: '2-digit', minute: '2-digit' })}
              </strong>
              <small>{now.toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-US', { day: '2-digit', month: '2-digit', year: 'numeric' })}</small>
            </div>
          )}
          {cfg.modules.notes && (
            <div className="mon-ov-widget mon-ov-notes">
              <span>{t('Notizen', 'Notes')}</span>
              <p>{cfg.notesText.trim() || t('Keine Notiz hinterlegt', 'No notes set')}</p>
            </div>
          )}
          {cfg.modules.companion && (
            <div className="mon-ov-widget">
              <span>{t('App-Status', 'App status')}</span>
              <div className="mon-ov-apps">
                <em className={companions.steam ? 'on' : ''}>
                  <i /> Steam {companions.steam ? t('läuft', 'running') : 'aus'}
                </em>
                <em className={companions.discord ? 'on' : ''}>
                  <i /> Discord {companions.discord ? t('läuft', 'running') : 'aus'}
                </em>
                <em className={companions.xbox ? 'on' : ''}>
                  <i /> Xbox {companions.xbox ? t('läuft', 'running') : 'aus'}
                </em>
              </div>
            </div>
          )}
        </div>
      )}
      <div className="mon-overlay-foot">
        {cfg.mode === 'combined'
          ? lang === 'de'
            ? 'Eigenes Overlay, keine Spiel-Hooks · Steam/Discord/Xbox nur Prozessstatus, keine Steuerung'
            : 'Own overlay, no game hooks · Steam/Discord/Xbox process status only, no control'
          : lang === 'de'
            ? 'Nur NeroMonitor-Fenster (rAF) · Sensorwerte real, fehlende Sensoren „—“'
            : 'NeroMonitor window only (rAF) · real sensors, missing show “—”'}
      </div>
    </div>
  );
}

function FrametimeGraph({ frames, limit }: { frames: number[]; limit: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(280, c.clientWidth || 600);
    const h = 120;
    c.width = Math.floor(w * dpr);
    c.height = Math.floor(h * dpr);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      const y = (h / 4) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    const valid = frames.filter((v) => Number.isFinite(v) && v > 0);
    if (valid.length < 2) {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.font = '11px Segoe UI, sans-serif';
      ctx.fillText('Warte auf Frames …', 10, h / 2);
      return;
    }
    const maxMs = Math.max(limit * 1.35, 33.4, ...valid);
    const step = w / (valid.length - 1);
    const yOf = (v: number) => h - 6 - (Math.min(maxMs, v) / maxMs) * (h - 14);
    const limitY = yOf(limit);
    ctx.strokeStyle = 'rgba(255,176,32,0.55)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, limitY);
    ctx.lineTo(w, limitY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    valid.forEach((v, i) => {
      const x = i * step;
      const y = yOf(v);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = '#00FF00';
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = 'rgba(0,255,0,0.08)';
    ctx.fill();
    if (valid.length) {
      const lastX = (valid.length - 1) * step;
      const lastY = yOf(valid[valid.length - 1]);
      ctx.fillStyle = '#00FF00';
      ctx.beginPath();
      ctx.arc(lastX, lastY, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [frames, limit]);
  return <canvas ref={canvasRef} className="mon-canvas" height={120} aria-label="Frametime-Verlauf" />;
}

function HardwareSection({
  hardware,
  samplerError,
  samplerRunning,
  onRefresh,
  t,
}: {
  hardware: HardwareInfo | null;
  samplerError: string | null;
  samplerRunning: boolean;
  onRefresh: () => void;
  t: (de: string, en: string) => string;
}) {
  const gpuNvidiaAvailable = hardware?.gpuName ? /nvidia/i.test(hardware.gpuName) : false;
  const sensors: { name: string; available: string; note: string }[] = [
    {
      name: t('CPU-Auslastung', 'CPU load'),
      available: samplerRunning ? t('verfügbar (CIM)', 'available (CIM)') : t('nicht aktiv', 'not active'),
      note: 'Win32_PerfFormattedData_PerfOS_Processor',
    },
    {
      name: t('CPU-Temperatur', 'CPU temperature'),
      available: gpuNvidiaAvailable ? t('abhängig von ACPI-Thermalzone', 'depends on ACPI thermal zone') : t('abhängig von ACPI-Thermalzone', 'depends on ACPI thermal zone'),
      note: t('MSAcpi_ThermalZoneTemperature; fehlt oft oder braucht Rechte – dann bleibt der Wert leer.', 'MSAcpi_ThermalZoneTemperature; often missing or needs rights – value stays empty.'),
    },
    {
      name: t('GPU-Auslastung/Temperatur/Takt/Lüfter/Leistung', 'GPU usage/temp/clock/fan/power'),
      available: hardware?.gpuName && /nvidia/i.test(hardware.gpuName) ? t('nvidia-smi, falls installiert', 'nvidia-smi if installed') : t('derzeit nicht verfügbar', 'currently unavailable'),
      note: t('Nur NVIDIA über nvidia-smi; AMD/Intel werden derzeit nicht über eine Hersteller-API gelesen.', 'NVIDIA only via nvidia-smi; AMD/Intel are not read through a vendor API yet.'),
    },
    {
      name: t('RAM / VRAM', 'RAM / VRAM'),
      available: samplerRunning ? t('verfügbar', 'available') : t('nicht aktiv', 'not active'),
      note: t('RAM aus Win32_OperatingSystem; VRAM nur über nvidia-smi.', 'RAM from Win32_OperatingSystem; VRAM only via nvidia-smi.'),
    },
    {
      name: t('Laufwerk / Netzwerk', 'Disk / network'),
      available: samplerRunning ? t('verfügbar (CIM)', 'available (CIM)') : t('nicht aktiv', 'not active'),
      note: 'Win32_PerfFormattedData_PerfDisk_PhysicalDisk / Tcpip_NetworkInterface',
    },
    {
      name: t('Spiel-FPS / Frametime', 'Game FPS / frametime'),
      available: t('nicht unterstützt', 'not supported'),
      note: t('NeroMonitor misst nur sein eigenes Fenster (requestAnimationFrame). Für fremde Spiele wären PresentMon/ETW oder Hooks nötig; das ist nicht implementiert.', 'NeroMonitor measures only its own window (requestAnimationFrame). External games would need PresentMon/ETW or hooks; not implemented.'),
    },
  ];
  const kv = (label: string, value: React.ReactNode) => (
    <>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </>
  );
  return (
    <div className="g-col">
      <PageHead
        kicker="NERO GAMING"
        title={t('Hardware & Sensoren', 'Hardware & sensors')}
        description={t('Reale Hardwareübersicht aus Windows-CIM und die Verfügbarkeit jedes Messwerts.', 'Real hardware overview from Windows CIM and availability of every metric.')}
        actions={
          <button type="button" className="g-btn" onClick={onRefresh}>
            <RefreshCw size={14} /> {t('Aktualisieren', 'Refresh')}
          </button>
        }
      />
      {samplerError && (
        <Notice tone="warn">
          <AlertTriangle size={15} /> {t('Sampler-Hinweis:', 'Sampler note:')} {samplerError}
        </Notice>
      )}
      <div className="g-grid g-grid-2">
        <Panel title={t('Hardware', 'Hardware')}>
          {hardware ? (
            <dl className="g-kv">
              {kv(t('Hostname', 'Hostname'), hardware.hostname || '—')}
              {kv(t('Betriebssystem', 'Operating system'), hardware.osCaption ? `${hardware.osCaption} (${hardware.osBuild || hardware.os || ''})` : hardware.os || '—')}
              {kv(t('Hersteller / Modell', 'Manufacturer / model'), [hardware.manufacturer, hardware.model].filter(Boolean).join(' ') || '—')}
              {kv('CPU', hardware.cpuName || '—')}
              {kv(t('Kerne / Threads', 'Cores / threads'), `${hardware.cpuCores ?? '—'} / ${hardware.cpuLogical ?? '—'}`)}
              {kv(t('CPU-Basistakt', 'CPU base clock'), hardware.cpuMaxClockMHz ? `${hardware.cpuMaxClockMHz} MHz` : '—')}
              {kv(t('Arbeitsspeicher', 'Memory'), hardware.totalRam ? `${formatBytes(hardware.totalRam)} (${t('frei', 'free')} ${formatBytes(hardware.freeRam ?? 0)})` : '—')}
              {kv('GPU', hardware.gpuName || t('nicht erkannt', 'not detected'))}
              {kv(t('GPU-Treiber', 'GPU driver'), hardware.gpuDriver || '—')}
            </dl>
          ) : (
            <EmptyState title={t('Hardware wird geladen …', 'Loading hardware …')} />
          )}
        </Panel>
        <Panel title={t('Laufwerke', 'Drives')}>
          {hardware?.drives?.length ? (
            <div className="g-col">
              {hardware.drives.map((d) => {
                const used = Math.max(0, d.total - d.free);
                const pct = d.total > 0 ? (used / d.total) * 100 : 0;
                return (
                  <div key={d.id} className="g-col" style={{ gap: 4 }}>
                    <div className="g-row g-between">
                      <strong>{d.id} {d.label ? `· ${d.label}` : ''}</strong>
                      <span className="g-small g-muted">{formatBytes(used)} / {formatBytes(d.total)}</span>
                    </div>
                    <div className="g-bar">
                      <div className={`g-bar-fill ${pct > 90 ? 'err' : pct > 75 ? 'warn' : ''}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState title={t('Keine Laufwerksdaten', 'No drive data')} />
          )}
        </Panel>
      </div>
      <Panel title={t('Sensorverfügbarkeit', 'Sensor availability')} hint={t('Nicht verfügbare Werte werden nie erfunden.', 'Unavailable values are never invented.')}>
        <div className="g-table-wrap">
          <table className="g-table">
            <thead>
              <tr>
                <th>{t('Messwert', 'Metric')}</th>
                <th>{t('Status', 'Status')}</th>
                <th>{t('Quelle / Hinweis', 'Source / note')}</th>
              </tr>
            </thead>
            <tbody>
              {sensors.map((s) => (
                <tr key={s.name}>
                  <td>{s.name}</td>
                  <td><Pill tone={/verfügbar|available/i.test(s.available) && !/nicht verfügbar|unavailable/i.test(s.available) ? 'ok' : 'warn'}>{s.available}</Pill></td>
                  <td className="g-muted">{s.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

export default function App() {
  const { lang, t, prefs, setLang, setTheme } = useGamingPrefs();
  const overlayMode = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('overlay') === '1';
  if (overlayMode) return <MonitorOverlay t={t} lang={lang} />;
  return <MonitorMain lang={lang} t={t} theme={prefs.theme} setLang={setLang} setTheme={setTheme} />;
}

function MonitorMain({
  lang,
  t,
  theme,
  setLang,
  setTheme,
}: {
  lang: 'de' | 'en';
  t: (de: string, en: string) => string;
  theme: 'dark' | 'light' | 'system';
  setLang: (l: 'de' | 'en') => void;
  setTheme: (th: 'dark' | 'light' | 'system') => void;
}) {
  const [section, setSection] = useState('overview');
  const [monitoring, setMonitoring] = useState(true);
  const [latest, setLatest] = useState<MonitorSample | null>(null);
  const [samplerRunning, setSamplerRunning] = useState(false);
  const [samplerError, setSamplerError] = useState<string | null>(null);
  const [hardware, setHardware] = useState<HardwareInfo | null>(null);
  const [processes, setProcesses] = useState<ProcessRow[]>([]);
  const [procError, setProcError] = useState<string | null>(null);
  const [fpsInfo, setFpsInfo] = useState<FpsSummary>(ZERO_FPS);
  const [liveFt, setLiveFt] = useState(0);
  const [recentFrames, setRecentFrames] = useState<number[]>([]);
  const [fpsHist, setFpsHist] = useState<number[]>([]);
  const [cpuHist, setCpuHist] = useState<number[]>([]);
  const [gpuHist, setGpuHist] = useState<number[]>([]);
  const [ramHist, setRamHist] = useState<number[]>([]);
  const [thresholds, setThresholds] = useState<Thresholds>(DEFAULT_THRESHOLDS);
  const [thresholdDraft, setThresholdDraft] = useState<Thresholds>(DEFAULT_THRESHOLDS);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [benchmarks, setBenchmarks] = useState<BenchmarkResult[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [compareA, setCompareA] = useState<string>('');
  const [compareB, setCompareB] = useState<string>('');
  const [recording, setRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [bench, setBench] = useState<{ running: boolean; duration: number; elapsed: number; result: BenchmarkResult | null }>({
    running: false,
    duration: 60,
    elapsed: 0,
    result: null,
  });
  const [overlayConfig, setOverlayConfig] = useState<OverlayConfig>(DEFAULT_OVERLAY_CONFIG);
  const [hotkeys, setHotkeys] = useState<HotkeyState>({ toggleOverlay: false, toggleRecord: false });
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastSeq = useRef(1);

  const toast = useCallback((text: string, kind: ToastItem['kind'] = 'ok') => {
    const id = toastSeq.current++;
    setToasts((prev) => [...prev.slice(-2), { id, text, kind }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 4200);
  }, []);

  /* Refs für Intervalle, Hotkeys und lang laufende Aufzeichnungen */
  const latestRef = useRef<MonitorSample | null>(null);
  latestRef.current = latest;
  const fpsInfoRef = useRef(fpsInfo);
  fpsInfoRef.current = fpsInfo;
  const liveFtRef = useRef(liveFt);
  liveFtRef.current = liveFt;
  const frameTimesRef = useRef<number[]>([]);
  const captureFramesRef = useRef<number[]>([]);
  const captureActiveRef = useRef(false);
  const recordingRef = useRef(false);
  const recordingStartedRef = useRef(0);
  const recordingSamplesRef = useRef<SessionSample[]>([]);
  const benchRunningRef = useRef(false);
  const benchDurationRef = useRef(60);
  const benchStartRef = useRef(0);
  const benchmarkSamplesRef = useRef<SessionSample[]>([]);
  const finishBenchmarkRef = useRef<() => void>(() => undefined);
  const sessionsRef = useRef<SessionRecord[]>([]);
  const benchmarksRef = useRef<BenchmarkResult[]>([]);
  const overlayConfigRef = useRef(overlayConfig);
  overlayConfigRef.current = overlayConfig;
  const saveOverlayRef = useRef<(patch: OverlayConfigPatch) => Promise<void>>(async () => undefined);
  const toggleRecordingRef = useRef<() => void>(() => undefined);

  /* ------------------------- Laden ------------------------- */

  useEffect(() => {
    let alive = true;
    (async () => {
      const [s, b, th, ov] = await Promise.all([
        loadJsonSetting<SessionRecord[]>(SESSIONS_KEY, []),
        loadJsonSetting<BenchmarkResult[]>(BENCH_KEY, []),
        loadJsonSetting<Thresholds>(THRESH_KEY, DEFAULT_THRESHOLDS),
        loadJsonSetting<OverlayConfig>(OVERLAY_KEY, DEFAULT_OVERLAY_CONFIG),
      ]);
      if (!alive) return;
      const ss = Array.isArray(s) ? s.filter((x) => x && typeof x.id === 'string' && x.summary) : [];
      const bs = Array.isArray(b) ? b.filter((x) => x && typeof x.id === 'string' && x.summary) : [];
      const nth = normalizeThresholds(th);
      const nov = normalizeOverlayConfig(ov);
      setSessions(ss);
      sessionsRef.current = ss;
      setBenchmarks(bs);
      benchmarksRef.current = bs;
      setThresholds(nth);
      setThresholdDraft(nth);
      setOverlayConfig(nov);
      setSelectedSessionId(ss[0]?.id ?? null);
      if (ss.length > 1) {
        setCompareA(ss[ss.length - 1].id);
        setCompareB(ss[0].id);
      }
      if (host.isDesktop) {
        try {
          const res = await gamingInvoke<{ config?: OverlayConfig; hotkeys?: HotkeyState }>('nero:gaming:monitor-overlay-get');
          if (alive && res?.config) {
            const c = normalizeOverlayConfig(res.config);
            setOverlayConfig(c);
            if (res.hotkeys) setHotkeys(res.hotkeys);
          }
        } catch {
          /* Hauptprozess-Konfiguration nicht erreichbar */
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const refreshHardware = useCallback(() => {
    if (!host.isDesktop) return;
    gamingInvoke<HardwareInfo>('nero:gaming:monitor-hardware')
      .then((h) => {
        if (h) setHardware(h);
      })
      .catch((e) => {
        log.warn('Hardwareabfrage fehlgeschlagen', e);
      });
  }, []);

  useEffect(() => {
    refreshHardware();
  }, [refreshHardware]);

  /* ------------------------- Hardware-Sampler ------------------------- */

  useEffect(() => {
    if (!host.isDesktop) {
      setSamplerError(t('Hardware-Monitoring ist nur unter Windows verfügbar.', 'Hardware monitoring is only available on Windows.'));
      setSamplerRunning(false);
      return;
    }
    let alive = true;
    let timer = 0;
    const poll = async () => {
      try {
        const st = await gamingInvoke<SamplerState>('nero:gaming:monitor-latest');
        if (!alive) return;
        if (st.latest) setLatest(st.latest);
        setSamplerRunning(!!st.running);
        setSamplerError(st.lastError ?? null);
        if (monitoring && !st.running) {
          void gamingInvoke<SamplerState>('nero:gaming:monitor-start').catch(() => undefined);
        }
      } catch (e) {
        if (!alive) return;
        setSamplerRunning(false);
        setSamplerError(String((e as Error).message || e));
      }
      if (alive && monitoring) timer = window.setTimeout(poll, 1000);
    };
    if (monitoring) {
      void gamingInvoke<SamplerState>('nero:gaming:monitor-start')
        .then((st) => {
          if (!alive) return;
          setSamplerRunning(!!st.running);
          setSamplerError(st.lastError ?? null);
          if (st.latest) setLatest(st.latest);
        })
        .catch((e) => {
          if (alive) setSamplerError(String((e as Error).message || e));
        });
      void poll();
    } else {
      void gamingInvoke('nero:gaming:monitor-stop').catch(() => undefined);
      setSamplerRunning(false);
    }
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [monitoring, t]);

  const refreshProcesses = useCallback(() => {
    if (!host.isDesktop) return;
    gamingInvoke<{ ok: boolean; processes: ProcessRow[]; error?: string | null }>('nero:gaming:monitor-processes')
      .then((res) => {
        setProcesses(res.processes ?? []);
        setProcError(res.ok ? null : res.error ?? null);
      })
      .catch((e) => setProcError(String((e as Error).message || e)));
  }, []);

  useEffect(() => {
    if (!host.isDesktop) return;
    refreshProcesses();
    const id = window.setInterval(refreshProcesses, 3000);
    return () => window.clearInterval(id);
  }, [refreshProcesses]);

  /* ------------------------- rAF-FPS (eigenes Fenster) ------------------------- */

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let lastUi = 0;
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      if (dt > 0 && dt < 2000) {
        frameTimesRef.current.push(dt);
        if (frameTimesRef.current.length > 3600) frameTimesRef.current.shift();
        liveFtRef.current = dt;
        if (captureActiveRef.current) {
          captureFramesRef.current.push(dt);
          if (captureFramesRef.current.length > 300000) captureFramesRef.current.splice(0, captureFramesRef.current.length - 300000);
        }
      }
      if (now - lastUi >= 500) {
        const recent = frameTimesRef.current.slice(-240);
        const s = summarizeFps(recent);
        setFpsInfo(s);
        fpsInfoRef.current = s;
        setLiveFt(liveFtRef.current);
        setRecentFrames(recent.slice(-180));
        lastUi = now;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  /* ------------------------- Aufzeichnung / Benchmark abschließen ------------------------- */

  const stopRecording = useCallback(() => {
    if (!recordingRef.current) return;
    recordingRef.current = false;
    captureActiveRef.current = false;
    setRecording(false);
    const samples = recordingSamplesRef.current.slice();
    const frames = captureFramesRef.current.slice();
    captureFramesRef.current = [];
    recordingSamplesRef.current = [];
    if (!samples.length) {
      toast(t('Zu wenige Messpunkte – Aufzeichnung verworfen.', 'Too few samples – recording discarded.'), 'warn');
      return;
    }
    const summary = summarizeSession(samples, frames);
    const rec: SessionRecord = {
      id: `s-${Date.now().toString(36)}`,
      name: `${t('Aufzeichnung', 'Recording')} ${new Date().toLocaleString('de-DE')}`,
      startedAt: recordingStartedRef.current,
      endedAt: Date.now(),
      createdAt: Date.now(),
      summary,
      samples: downsampleSamples(samples, 600),
    };
    const next = [rec, ...sessionsRef.current].slice(0, 20);
    sessionsRef.current = next;
    setSessions(next);
    setSelectedSessionId(rec.id);
    void saveJsonSetting(SESSIONS_KEY, next);
    log.info('Aufzeichnung gespeichert', `${summary.sampleCount} Messpunkte, Ø ${summary.avgFps.toFixed(1)} FPS`);
    toast(t('Aufzeichnung gespeichert.', 'Recording saved.'));
  }, [t, toast]);

  const startRecording = useCallback(() => {
    if (recordingRef.current) return;
    if (benchRunningRef.current) {
      toast(t('Während des Benchmarks keine zweite Aufzeichnung starten.', 'Cannot start a second recording during benchmark.'), 'warn');
      return;
    }
    captureFramesRef.current = [];
    captureActiveRef.current = true;
    recordingSamplesRef.current = [];
    recordingStartedRef.current = Date.now();
    recordingRef.current = true;
    setRecording(true);
    setRecordingSec(0);
    log.info('Aufzeichnung gestartet');
    toast(t('Aufzeichnung gestartet.', 'Recording started.'));
  }, [t, toast]);

  toggleRecordingRef.current = () => {
    if (recordingRef.current) stopRecording();
    else startRecording();
  };

  const finishBenchmark = useCallback(() => {
    if (!benchRunningRef.current) return;
    benchRunningRef.current = false;
    captureActiveRef.current = false;
    const samples = benchmarkSamplesRef.current.slice();
    const frames = captureFramesRef.current.slice();
    captureFramesRef.current = [];
    benchmarkSamplesRef.current = [];
    const duration = benchDurationRef.current;
    const actual = Math.max(0.1, (Date.now() - benchStartRef.current) / 1000);
    if (!samples.length) {
      setBench((b) => ({ ...b, running: false }));
      toast(t('Benchmark ohne Messpunkte beendet.', 'Benchmark ended without samples.'), 'warn');
      return;
    }
    const summary = summarizeSession(samples, frames);
    const result: BenchmarkResult = {
      id: `b-${Date.now().toString(36)}`,
      name: `${t('Benchmark', 'Benchmark')} ${duration}s`,
      createdAt: Date.now(),
      durationSeconds: duration,
      actualSeconds: actual,
      summary,
    };
    const next = [result, ...benchmarksRef.current].slice(0, 10);
    benchmarksRef.current = next;
    setBenchmarks(next);
    void saveJsonSetting(BENCH_KEY, next);
    setBench((b) => ({ ...b, running: false, elapsed: actual, result }));
    log.info('Benchmark abgeschlossen', `${summary.sampleCount} Messpunkte, Ø ${summary.avgFps.toFixed(1)} FPS`);
    toast(t('Benchmark abgeschlossen.', 'Benchmark finished.'));
  }, [t, toast]);
  finishBenchmarkRef.current = finishBenchmark;

  const startBenchmark = useCallback(
    (duration: number) => {
      if (benchRunningRef.current) return;
      if (recordingRef.current) {
        toast(t('Erst die laufende Aufzeichnung beenden.', 'Stop the active recording first.'), 'warn');
        return;
      }
      const d = Math.max(5, Math.min(600, Math.round(duration || 60)));
      benchDurationRef.current = d;
      benchStartRef.current = Date.now();
      benchmarkSamplesRef.current = [];
      captureFramesRef.current = [];
      captureActiveRef.current = true;
      benchRunningRef.current = true;
      setBench({ running: true, duration: d, elapsed: 0, result: null });
      log.info('Benchmark gestartet', `${d}s`);
    },
    [t, toast],
  );

  /* ------------------------- 1-Hz-Intervall: Verlauf + Aufzeichnung ------------------------- */

  useEffect(() => {
    const id = window.setInterval(() => {
      const f = fpsInfoRef.current;
      const ft = liveFtRef.current;
      const s = latestRef.current;
      setFpsHist((h) => [...h.slice(-119), f.avgFps]);
      if (s) {
        if (typeof s.cpuLoad === 'number' && Number.isFinite(s.cpuLoad)) setCpuHist((h) => [...h.slice(-119), s.cpuLoad as number]);
        if (typeof s.gpuUtil === 'number' && Number.isFinite(s.gpuUtil)) setGpuHist((h) => [...h.slice(-119), s.gpuUtil as number]);
        const rp = s.ramPct ?? (s.ramTotal && s.ramUsed ? (s.ramUsed / s.ramTotal) * 100 : null);
        if (typeof rp === 'number' && Number.isFinite(rp)) setRamHist((h) => [...h.slice(-119), rp]);
      }
      if (recordingRef.current) {
        const rec = buildSessionSample(Date.now(), f.avgFps, ft, s);
        recordingSamplesRef.current.push(rec);
        if (recordingSamplesRef.current.length > 20000) recordingSamplesRef.current.shift();
        setRecordingSec(Math.max(0, Math.round((Date.now() - recordingStartedRef.current) / 1000)));
      }
      if (benchRunningRef.current) {
        const elapsed = (Date.now() - benchStartRef.current) / 1000;
        const rec = buildSessionSample(Date.now(), f.avgFps, ft, s);
        benchmarkSamplesRef.current.push(rec);
        setBench((b) => (b.running ? { ...b, elapsed } : b));
        if (elapsed >= benchDurationRef.current) finishBenchmarkRef.current();
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  /* ------------------------- Overlay und Hotkeys ------------------------- */

  const saveOverlay = useCallback(
    async (patch: OverlayConfigPatch) => {
      if (!host.isDesktop) {
        setOverlayConfig((c) => normalizeOverlayConfig({ ...c, ...patch, metrics: { ...c.metrics, ...(patch.metrics || {}) } }));
        return;
      }
      try {
        const res = await gamingInvoke<{ ok: boolean; config: OverlayConfig; hotkeys: HotkeyState }>('nero:gaming:monitor-overlay-set', { config: patch });
        if (res?.config) {
          setOverlayConfig(normalizeOverlayConfig(res.config));
          if (res.hotkeys) setHotkeys(res.hotkeys);
        }
      } catch (e) {
        toast(String((e as Error).message || e), 'err');
      }
    },
    [toast],
  );
  saveOverlayRef.current = saveOverlay;

  useEffect(() => {
    const offHotkey = desktopOn('nero:gaming:monitor-hotkey', (data) => {
      const action = (data as { action?: string } | null)?.action;
      if (action === 'toggleOverlay') void saveOverlayRef.current({ enabled: !overlayConfigRef.current.enabled });
      else if (action === 'toggleRecord') toggleRecordingRef.current();
    });
    const offState = desktopOn('nero:gaming:monitor-overlay-state', (data) => {
      const d = data as { config?: OverlayConfig; hotkeys?: HotkeyState } | null;
      if (d?.config) setOverlayConfig(normalizeOverlayConfig(d.config));
      if (d?.hotkeys) setHotkeys(d.hotkeys);
    });
    return () => {
      offHotkey();
      offState();
    };
  }, []);

  /* ------------------------- Status für Launcher ------------------------- */

  useEffect(() => {
    void publishGamingState({
      monitoring,
      fps: Number(fpsInfo.avgFps.toFixed(1)),
      cpu: latest?.cpuLoad ?? null,
      gpu: latest?.gpuUtil ?? null,
      temp: latest?.gpuTempC ?? latest?.cpuTempC ?? null,
      overlay: overlayConfig.enabled,
      recording,
      updatedAt: Date.now(),
    });
  }, [monitoring, fpsInfo.avgFps, latest, overlayConfig.enabled, recording]);

  useEffect(() => {
    void saveJsonSetting(OVERLAY_KEY, overlayConfig).catch(() => undefined);
  }, [overlayConfig]);

  /* ------------------------- Aktionen ------------------------- */

  const warnings = useMemo(() => evaluateThresholds(latest, thresholds, liveFt), [latest, thresholds, liveFt]);
  const ramPct = latest?.ramPct ?? (latest && latest.ramTotal && latest.ramUsed ? (latest.ramUsed / latest.ramTotal) * 100 : null);
  const vramPct = latest?.gpuVramUsed && latest.gpuVramTotal ? (latest.gpuVramUsed / latest.gpuVramTotal) * 100 : null;
  const selectedSession = sessions.find((s) => s.id === selectedSessionId) ?? sessions[0] ?? null;
  const sessionA = sessions.find((s) => s.id === compareA) ?? null;
  const sessionB = sessions.find((s) => s.id === compareB) ?? null;
  const comparison = sessionA && sessionB ? compareSessions(sessionA.summary, sessionB.summary) : [];

  const saveThresholds = async () => {
    const next = normalizeThresholds(thresholdDraft);
    setThresholds(next);
    setThresholdDraft(next);
    await saveJsonSetting(THRESH_KEY, next);
    if (host.isDesktop) {
      try {
        await gamingInvoke('nero:gaming:monitor-thresholds-set', { thresholds: next });
      } catch {
        /* lokaler Wert bleibt gespeichert */
      }
    }
    toast(t('Schwellwerte gespeichert.', 'Thresholds saved.'));
  };

  const exportSessionCsv = async (rec: SessionRecord | null) => {
    if (!rec) {
      toast(t('Keine Aufzeichnung zum Exportieren.', 'No recording to export.'), 'warn');
      return;
    }
    try {
      const csv = samplesToCsv(rec.samples);
      const safe = rec.name.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60) || 'NeroMonitor';
      const res = await host.saveFile({
        name: `${safe}-${nowStamp()}.csv`,
        extensions: ['csv'],
        data: new TextEncoder().encode(csv),
        mime: 'text/csv',
        subdir: 'NeroMonitor',
      });
      if (!res.cancelled) toast(t('CSV exportiert.', 'CSV exported.'));
    } catch (e) {
      toast(String((e as Error).message || e), 'err');
    }
  };

  const exportDiagnostics = async () => {
    try {
      const data = await collectGamingDiagnostics('neromonitor', 'NeroMonitor', '1.2.0', lang, {
        thresholds,
        overlay: overlayConfig,
        sessions: sessions.map((s) => ({ id: s.id, name: s.name, summary: s.summary })),
        benchmarks: benchmarks.map((b) => ({ id: b.id, name: b.name, summary: b.summary })),
        hardware,
        sampler: { running: samplerRunning, error: samplerError, lastSample: latest },
      });
      const res = await exportGamingJson(`NeroMonitor-Diagnose-${nowStamp()}`, data, 'NeroMonitor');
      if (!res.cancelled) toast(t('Diagnose exportiert.', 'Diagnostics exported.'));
    } catch (e) {
      toast(String((e as Error).message || e), 'err');
    }
  };

  const deleteSession = (id: string) => {
    const next = sessionsRef.current.filter((s) => s.id !== id);
    sessionsRef.current = next;
    setSessions(next);
    void saveJsonSetting(SESSIONS_KEY, next);
    if (selectedSessionId === id) setSelectedSessionId(next[0]?.id ?? null);
    if (compareA === id) setCompareA(next[0]?.id ?? '');
    if (compareB === id) setCompareB(next[0]?.id ?? '');
  };

  const renameSession = (id: string, name: string) => {
    const next = sessionsRef.current.map((s) => (s.id === id ? { ...s, name: name.slice(0, 80) || s.name } : s));
    sessionsRef.current = next;
    setSessions(next);
    void saveJsonSetting(SESSIONS_KEY, next);
  };

  const sections = [
    { id: 'overview', label: t('Übersicht', 'Overview'), icon: <Gauge size={15} /> },
    { id: 'overlay', label: 'Overlay', icon: <Eye size={15} /> },
    { id: 'sessions', label: t('Aufzeichnung', 'Recordings'), icon: <Layers size={15} />, badge: sessions.length || undefined },
    { id: 'benchmark', label: 'Benchmark', icon: <Activity size={15} /> },
    { id: 'hardware', label: t('Hardware', 'Hardware'), icon: <HardDrive size={15} /> },
    { id: 'settings', label: t('Einstellungen', 'Settings'), icon: <Settings size={15} /> },
  ];

  const tempGpu = latest?.gpuTempC;
  const tempCpu = latest?.cpuTempC;
  const tempsMissing = tempGpu == null && tempCpu == null;
  const fmtVal = (v: number | null | undefined, digits = 1) => (typeof v === 'number' && Number.isFinite(v) ? formatNumber(v, digits) : '—');

  const recordingElapsed = `${String(Math.floor(recordingSec / 60)).padStart(2, '0')}:${String(recordingSec % 60).padStart(2, '0')}`;

  return (
    <GamingShell
      appId="neromonitor"
      name="NeroMonitor"
      subtitle="PC Performance Monitoring"
      version="1.2.0"
      lang={lang}
      theme={theme}
      onLang={setLang}
      onTheme={setTheme}
      sections={sections}
      active={section}
      onSection={setSection}
      headerRight={
        <>
          <button type="button" className={`g-btn sm ${monitoring ? 'active' : ''}`} onClick={() => setMonitoring((m) => !m)} title={t('Hardware-Sampler starten/anhalten', 'Start/stop hardware sampler')}>
            {monitoring ? <Pause size={13} /> : <Play size={13} />}
            {monitoring ? t('Monitoring aktiv', 'Monitoring active') : t('Monitoring pausiert', 'Monitoring paused')}
          </button>
          <button type="button" className={`g-btn sm ${recording ? 'danger' : ''}`} onClick={() => (recording ? stopRecording() : startRecording())}>
            {recording ? <Square size={13} /> : <Radio size={13} />}
            {recording ? `${t('Stopp', 'Stop')} ${recordingElapsed}` : t('Aufzeichnen', 'Record')}
          </button>
        </>
      }
    >
      {section === 'overview' && (
        <>
          <PageHead
            kicker="NERO GAMING · MONITOR"
            title={t('Systemübersicht', 'System overview')}
            description={t(
              'Reale Hardware-Messwerte über Windows-CIM und nvidia-smi. FPS und Frametime werden ausschließlich für das NeroMonitor-Fenster (requestAnimationFrame) gemessen – nicht für fremde Spiele.',
              'Real hardware metrics via Windows CIM and nvidia-smi. FPS and frametime are measured only for the NeroMonitor window (requestAnimationFrame) – not for external games.',
            )}
            actions={
              <>
                <Pill tone={samplerRunning ? 'ok' : 'warn'}>
                  <span className="g-dot" /> {samplerRunning ? t('Sampler läuft', 'Sampler running') : t('Sampler inaktiv', 'Sampler inactive')}
                </Pill>
                <Pill tone={recording ? 'err' : 'default'}>{recording ? `${t('Aufnahme', 'Recording')} ${recordingElapsed}` : t('Keine Aufnahme', 'Not recording')}</Pill>
              </>
            }
          />
          {!host.isDesktop && (
            <Notice tone="warn">
              <AlertTriangle size={15} /> {t('Hardware-Monitoring und Overlay sind nur in der Windows-Desktop-Version verfügbar.', 'Hardware monitoring and overlay are available only in the Windows desktop version.')}
            </Notice>
          )}
          {samplerError && (
            <Notice tone="warn">
              <AlertTriangle size={15} /> {t('Sampler-Hinweis:', 'Sampler note:')} {samplerError}
            </Notice>
          )}
          {warnings.length > 0 && (
            <Notice tone={warnings.some((w) => w.severity === 'crit') ? 'err' : 'warn'}>
              <AlertTriangle size={15} />
              <div>
                <strong>{t('Grenzwert-Warnungen', 'Threshold warnings')}:</strong>{' '}
                {warnings.map((w) => `${w.key === 'frametimeMs' ? 'Frametime' : w.key === 'cpuLoad' ? 'CPU' : w.key === 'ramPct' ? 'RAM' : w.key === 'cpuTempC' ? 'CPU-Temp' : 'GPU-Temp'} ${formatNumber(w.value, 1)} (${t('Grenze', 'limit')} ${w.limit})`).join(' · ')}
              </div>
            </Notice>
          )}

          <div className="g-grid g-grid-4">
            <MetricCard
              label={t('FPS (eigenes Fenster)', 'FPS (own window)')}
              value={fpsInfo.samples ? formatNumber(fpsInfo.avgFps, 1) : '—'}
              unit="FPS"
              tone="accent"
              sub={`1% Low ${fpsInfo.samples ? formatNumber(fpsInfo.low1Fps, 1) : '—'} · 0.1% Low ${fpsInfo.samples ? formatNumber(fpsInfo.low01Fps, 1) : '—'}`}
            />
            <MetricCard
              label="Frametime"
              value={liveFt > 0 ? formatNumber(liveFt, 1) : '—'}
              unit="ms"
              tone={liveFt >= thresholds.frametimeMs ? 'warn' : 'default'}
              sub={`${t('Ø', 'avg')} ${fpsInfo.samples ? formatNumber(fpsInfo.avgFrametimeMs, 1) : '—'} ms · ${t('max', 'max')} ${fpsInfo.samples ? formatNumber(fpsInfo.maxFrametimeMs, 1) : '—'} ms`}
            />
            <MetricCard
              label={t('CPU-Temperatur', 'CPU temperature')}
              value={fmtVal(tempCpu, 1)}
              unit="°C"
              tone={typeof tempCpu === 'number' && tempCpu >= thresholds.cpuTempC ? 'warn' : 'default'}
              sub={tempCpu == null ? t('Sensor nicht verfügbar (ACPI)', 'Sensor unavailable (ACPI)') : `${t('Takt', 'clock')} ${fmtVal(latest?.cpuClockMHz, 0)} MHz`}
            />
            <MetricCard
              label={t('GPU-Temperatur', 'GPU temperature')}
              value={fmtVal(tempGpu, 1)}
              unit="°C"
              tone={typeof tempGpu === 'number' && tempGpu >= thresholds.gpuTempC ? 'warn' : 'default'}
              sub={tempGpu == null ? t('nicht verfügbar (nvidia-smi / AMD/Intel)', 'unavailable (nvidia-smi / AMD/Intel)') : `${t('Takt', 'clock')} ${fmtVal(latest?.gpuClockMHz, 0)} MHz`}
            />
          </div>

          <div className="g-grid g-grid-4">
            <MetricCard label={t('CPU-Auslastung', 'CPU load')} value={fmtVal(latest?.cpuLoad, 1)} unit="%" tone={typeof latest?.cpuLoad === 'number' && latest.cpuLoad >= thresholds.cpuLoad ? 'warn' : 'default'} sub={latest?.cpuLoad == null ? t('keine Daten', 'no data') : t('Win32_PerfFormattedData', 'Win32_PerfFormattedData')} />
            <MetricCard label={t('GPU-Auslastung', 'GPU load')} value={fmtVal(latest?.gpuUtil, 0)} unit="%" tone="default" sub={latest?.gpuName ?? t('Sensordaten fehlen', 'sensor data missing')} />
            <MetricCard
              label="RAM"
              value={fmtVal(ramPct, 1)}
              unit="%"
              tone={typeof ramPct === 'number' && ramPct >= thresholds.ramPct ? 'warn' : 'default'}
              sub={latest?.ramUsed != null && latest?.ramTotal ? `${formatBytes(latest.ramUsed)} / ${formatBytes(latest.ramTotal)}` : '—'}
            />
            <MetricCard
              label={t('VRAM', 'VRAM')}
              value={vramPct != null ? formatNumber(vramPct, 0) : latest?.gpuVramUsed != null ? formatNumber(latest.gpuVramUsed / 1048576, 0) : '—'}
              unit={vramPct != null ? '%' : 'MB'}
              tone="default"
              sub={latest?.gpuVramUsed != null && latest?.gpuVramTotal ? `${formatNumber(latest.gpuVramUsed / 1048576, 0)} / ${formatNumber(latest.gpuVramTotal / 1048576, 0)} MB` : t('nur mit nvidia-smi', 'nvidia-smi only')}
            />
          </div>

          <div className="g-grid g-grid-2">
            <Panel
              title={t('Frametime-Verlauf', 'Frametime history')}
              hint={t('NeroMonitor-Fenster (rAF), letzte ~180 Frames; gestrichelte Linie = Warnschwelle', 'NeroMonitor window (rAF), last ~180 frames; dashed line = warning threshold')}
              actions={<Pill tone={fpsInfo.samples ? 'accent' : 'default'}>{fpsInfo.samples ? `${fpsInfo.samples} ${t('Frames', 'frames')}` : t('wartet', 'waiting')}</Pill>}
            >
              <FrametimeGraph frames={recentFrames} limit={thresholds.frametimeMs} />
            </Panel>
            <Panel title={t('FPS-Verlauf', 'FPS history')} hint={t('gesammelt im 1-Sekunden-Takt', 'sampled once per second')}>
              {fpsHist.length >= 2 ? <Sparkline values={fpsHist} height={76} label={t('FPS-Verlauf', 'FPS history')} /> : <div className="g-spark-empty" style={{ height: 76 }}>{t('Sammle Messwerte …', 'Collecting samples …')}</div>}
              <div className="g-row g-between g-small g-muted" style={{ marginTop: 6 }}>
                <span>{t('aktuell', 'current')}: {fmtVal(fpsInfo.avgFps, 1)} FPS</span>
                <span>{t('Ø', 'avg')}: {fmtVal(fpsInfo.avgFps, 1)} FPS</span>
              </div>
            </Panel>
          </div>

          <div className="g-grid g-grid-2">
            <Panel title={t('Auslastungsverlauf', 'Utilisation history')} hint={t('CPU, GPU und RAM (jeweils 0–100 %)', 'CPU, GPU and RAM (0–100 % each)')}>
              <div className="g-col">
                {[
                  { label: `CPU ${fmtVal(latest?.cpuLoad, 0)} %`, values: cpuHist, color: '#00FF00' },
                  { label: `GPU ${fmtVal(latest?.gpuUtil, 0)} %`, values: gpuHist, color: '#36E0FF' },
                  { label: `RAM ${fmtVal(ramPct, 0)} %`, values: ramHist, color: '#FFB020' },
                ].map((row) => (
                  <div key={row.label} className="g-col" style={{ gap: 2 }}>
                    <span className="g-small g-muted">{row.label}</span>
                    <Sparkline values={row.values} height={34} color={row.color} label={row.label} />
                  </div>
                ))}
              </div>
            </Panel>
            <Panel
              title={t('Top-Prozesse', 'Top processes')}
              hint={procError ? procError : t('nach CPU-Anteil, alle 3 s aktualisiert', 'by CPU share, refreshed every 3 s')}
              actions={
                <button type="button" className="g-btn ghost sm" onClick={refreshProcesses}>
                  <RefreshCw size={12} />
                </button>
              }
            >
              {processes.length ? (
                <div className="g-table-wrap">
                  <table className="g-table">
                    <thead>
                      <tr>
                        <th>{t('Prozess', 'Process')}</th>
                        <th>PID</th>
                        <th>CPU %</th>
                        <th>RAM</th>
                      </tr>
                    </thead>
                    <tbody>
                      {processes.slice(0, 6).map((p) => (
                        <tr key={`${p.pid}-${p.name}`}>
                          <td>{p.name}</td>
                          <td className="g-mono">{p.pid}</td>
                          <td className="g-mono">{formatNumber(p.cpuPct, 1)}</td>
                          <td className="g-mono">{formatNumber(p.memMB, 0)} MB</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState title={t('Keine Prozessdaten', 'No process data')} text={host.isDesktop ? t('Abfrage läuft …', 'Query running …') : t('Nur unter Windows verfügbar.', 'Windows only.')} />
              )}
            </Panel>
          </div>

          <Panel
            title={t('Hardware & laufende Messung', 'Hardware & active measurement')}
            actions={
              <button type="button" className="g-btn ghost sm" onClick={() => setSection('hardware')}>
                {t('Alle Sensoren', 'All sensors')}
              </button>
            }
          >
            <div className="g-grid g-grid-3">
              <div className="g-col">
                <span className="g-small g-muted">CPU</span>
                <strong>{hardware?.cpuName || '—'}</strong>
                <span className="g-small g-muted">{hardware?.cpuCores ?? '—'} {t('Kerne', 'cores')} / {hardware?.cpuLogical ?? '—'} {t('Threads', 'threads')}</span>
              </div>
              <div className="g-col">
                <span className="g-small g-muted">GPU</span>
                <strong>{hardware?.gpuName || latest?.gpuName || '—'}</strong>
                <span className="g-small g-muted">{t('Treiber', 'Driver')} {hardware?.gpuDriver || '—'}</span>
              </div>
              <div className="g-col">
                <span className="g-small g-muted">{t('Netzwerk', 'Network')}</span>
                <strong>↓ {formatBytes(latest?.netRxBps ?? 0)}/s · ↑ {formatBytes(latest?.netTxBps ?? 0)}/s</strong>
                <span className="g-small g-muted">{t('Laufwerk', 'Disk')}: {fmtVal(latest?.diskActivePct, 1)} % {t('aktiv', 'active')}</span>
              </div>
            </div>
            {tempsMissing && (
              <Notice tone="warn">
                <Thermometer size={15} /> {t('Keine Temperatursensoren verfügbar. Ohne ACPI-Thermalzone bzw. nvidia-smi werden keine Temperaturwerte angezeigt.', 'No temperature sensors available. Without ACPI thermal zone or nvidia-smi no temperature values are shown.')}
              </Notice>
            )}
          </Panel>
        </>
      )}

      {section === 'overlay' && (
        <>
          <PageHead
            kicker="NERO GAMING · OVERLAY"
            title={t('Ingame-Overlay', 'In-game overlay')}
            description={t(
              'Transparentes, immer im Vordergrund liegendes Overlay-Fenster. Es zeigt ausschließlich echte Messwerte; Position, Größe und Transparenz lassen sich live ändern. Ziehen am Kopfbereich verschiebt das Overlay.',
              'Transparent always-on-top overlay window. It shows only real measurements; position, size and transparency can be changed live. Drag the header to move it.',
            )}
          />
          <div className="g-grid g-grid-2">
            <Panel title={t('Overlay-Steuerung', 'Overlay controls')}>
              <div className="g-col">
                <div className="g-row g-between">
                  <div>
                    <strong>{t('Overlay anzeigen', 'Show overlay')}</strong>
                    <div className="g-small g-muted">{t('Startet den Sampler automatisch, falls nötig.', 'Starts the sampler automatically if needed.')}</div>
                  </div>
                  <button type="button" className={`g-btn ${overlayConfig.enabled ? 'primary' : ''}`} onClick={() => void saveOverlay({ enabled: !overlayConfig.enabled })}>
                    {overlayConfig.enabled ? <Eye size={14} /> : <Monitor size={14} />}
                    {overlayConfig.enabled ? t('Overlay aktiv – ausblenden', 'Overlay active – hide') : t('Overlay einblenden', 'Show overlay')}
                  </button>
                </div>
                <div className="g-grid g-grid-2">
                  <label className="g-label">
                    {t('Modus', 'Mode')}
                    <select
                      className="g-select"
                      value={overlayConfig.mode}
                      onChange={(e) =>
                        void saveOverlay({
                          mode: e.target.value === 'extended' ? 'extended' : e.target.value === 'combined' ? 'combined' : 'compact',
                        })
                      }
                    >
                      <option value="compact">{t('Kompakt', 'Compact')}</option>
                      <option value="extended">{t('Erweitert', 'Extended')}</option>
                      <option value="combined">{t('Kombiniert (Performance, Uhr, Notizen, App-Status)', 'Combined (performance, clock, notes, app status)')}</option>
                    </select>
                  </label>
                  <label className="g-label">
                    {t('Transparenz', 'Opacity')}
                    <input type="range" min={0.25} max={1} step={0.05} value={overlayConfig.opacity} onChange={(e) => void saveOverlay({ opacity: Number(e.target.value) })} />
                    <span className="g-small g-muted">{Math.round(overlayConfig.opacity * 100)} %</span>
                  </label>
                  <label className="g-label">
                    {t('Breite', 'Width')} ({overlayConfig.width} px)
                    <input type="range" min={240} max={640} step={10} value={overlayConfig.width} onChange={(e) => void saveOverlay({ width: Number(e.target.value) })} />
                  </label>
                  <label className="g-label">
                    {t('Höhe', 'Height')} ({overlayConfig.height} px)
                    <input type="range" min={120} max={560} step={10} value={overlayConfig.height} onChange={(e) => void saveOverlay({ height: Number(e.target.value) })} />
                  </label>
                </div>
                <div>
                  <div className="g-section-title">{t('Position', 'Position')}</div>
                  <div className="g-row">
                    {([
                      ['top-left', t('Oben links', 'Top left')],
                      ['top-right', t('Oben rechts', 'Top right')],
                      ['bottom-left', t('Unten links', 'Bottom left')],
                      ['bottom-right', t('Unten rechts', 'Bottom right')],
                      ['center', t('Mitte', 'Center')],
                    ] as [OverlayConfig['position'], string][]).map(([pos, label]) => (
                      <button key={pos} type="button" className={`g-btn sm ${overlayConfig.position === pos ? 'active' : ''}`} onClick={() => void saveOverlay({ position: pos })}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="g-small g-muted" style={{ marginTop: 6 }}>
                    {t('Frei ziehbar; aktuelle Koordinaten', 'Freely draggable; current coordinates')}: x {overlayConfig.x} · y {overlayConfig.y}{overlayConfig.position === 'free' ? '' : ` (${overlayConfig.position})`}
                  </div>
                </div>
              </div>
            </Panel>
            <Panel title={t('Angezeigte Werte', 'Shown metrics')} hint={t('Nicht verfügbare Sensoren zeigen „—“.', 'Unavailable sensors show “—”.')}>
              <div className="g-col">
                {([
                  ['fps', 'FPS (eigenes Fenster)', 'FPS (own window)'],
                  ['frametime', 'Frametime', 'Frametime'],
                  ['cpu', 'CPU-Auslastung', 'CPU load'],
                  ['gpu', 'GPU-Auslastung', 'GPU load'],
                  ['ram', 'RAM', 'RAM'],
                  ['temp', 'Temperatur', 'Temperature'],
                ] as [keyof OverlayConfig['metrics'], string, string][]).map(([key, de, en]) => (
                  <label key={key} className="g-row g-between" style={{ cursor: 'pointer' }}>
                    <span>{t(de, en)}</span>
                    <input
                      type="checkbox"
                      checked={overlayConfig.metrics[key]}
                      onChange={(e) => void saveOverlay({ metrics: { [key]: e.target.checked } as Partial<OverlayConfig['metrics']> })}
                    />
                  </label>
                ))}
              </div>
            </Panel>
          </div>
          {overlayConfig.mode === 'combined' && (
            <Panel
              title={t('Kombiniert: Zusatzmodule', 'Combined: extra modules')}
              hint={t(
                'Eigenes Overlay-Fenster. Keine Spiel-Hooks, keine Steam-/Discord-Steuerung, kein Discord-Sprachchat und keine Game-Bar-Integration – Steam, Discord und Xbox werden nur als laufender Prozess angezeigt.',
                'Own overlay window. No game hooks, no Steam/Discord control, no Discord voice chat and no Game Bar integration – Steam, Discord and Xbox are only shown as running processes.',
              )}
            >
              <div className="g-col">
                {([
                  ['clock', 'Uhrzeit & Datum', 'Clock & date'],
                  ['notes', 'Notizen', 'Notes'],
                  ['companion', 'App-Status (Steam, Discord, Xbox)', 'App status (Steam, Discord, Xbox)'],
                ] as [keyof OverlayConfig['modules'], string, string][]).map(([key, de, en]) => (
                  <label key={key} className="g-row g-between" style={{ cursor: 'pointer' }}>
                    <span>{t(de, en)}</span>
                    <input
                      type="checkbox"
                      checked={overlayConfig.modules[key]}
                      onChange={(e) => void saveOverlay({ modules: { [key]: e.target.checked } as Partial<OverlayConfig['modules']> })}
                    />
                  </label>
                ))}
                <label className="g-label">
                  {t('Notiztext für das Overlay', 'Overlay note text')}
                  <input
                    className="g-input"
                    value={overlayConfig.notesText}
                    maxLength={500}
                    placeholder={t('z. B. Quest-Schritt, Boss-Phase, Aufnahme-Hinweis …', 'e.g. quest step, boss phase, capture note …')}
                    onChange={(e) => void saveOverlay({ notesText: e.target.value })}
                  />
                </label>
                <div className="g-small g-muted">
                  {t(
                    'Die angezeigten FPS beziehen sich auf das Overlay-Fenster selbst (rAF), nicht auf ein Spiel. Für echte Spiel-FPS wäre eine externe Messung oder ein Eingriff ins Spiel nötig, den NeroMonitor bewusst nicht vornimmt.',
                    'Shown FPS refer to the overlay window itself (rAF), not to a game. Real game FPS would need external measurement or game injection, which NeroMonitor deliberately does not do.',
                  )}
                </div>
              </div>
            </Panel>
          )}
          <Panel title={t('Globale Hotkeys', 'Global hotkeys')} hint={t('Nur wirksam, solange NeroMonitor läuft. Belegte Kombinationen werden als Fehlschlag gemeldet.', 'Only active while NeroMonitor runs. Taken combinations are reported as failure.')}>
            <div className="g-grid g-grid-2">
              <label className="g-label">
                {t('Overlay ein-/ausblenden', 'Toggle overlay')}
                <input
                  className="g-input"
                  value={overlayConfig.hotkeyToggle}
                  onChange={(e) => setOverlayConfig((c) => ({ ...c, hotkeyToggle: e.target.value }))}
                  onBlur={() => void saveOverlay({ hotkeyToggle: overlayConfig.hotkeyToggle })}
                  placeholder="CommandOrControl+Alt+O"
                />
                <span className="g-small">
                  {hotkeys.skipped ? t('Hotkeys im Testmodus deaktiviert', 'Hotkeys disabled in test mode') : hotkeys.toggleOverlay ? t('registriert', 'registered') : t('nicht registriert (belegt oder ungültig)', 'not registered (taken or invalid)')}
                </span>
              </label>
              <label className="g-label">
                {t('Aufzeichnung starten/stoppen', 'Start/stop recording')}
                <input
                  className="g-input"
                  value={overlayConfig.hotkeyRecord}
                  onChange={(e) => setOverlayConfig((c) => ({ ...c, hotkeyRecord: e.target.value }))}
                  onBlur={() => void saveOverlay({ hotkeyRecord: overlayConfig.hotkeyRecord })}
                  placeholder="CommandOrControl+Alt+R"
                />
                <span className="g-small">
                  {hotkeys.skipped ? t('Hotkeys im Testmodus deaktiviert', 'Hotkeys disabled in test mode') : hotkeys.toggleRecord ? t('registriert', 'registered') : t('nicht registriert (belegt oder ungültig)', 'not registered (taken or invalid)')}
                </span>
              </label>
            </div>
          </Panel>
        </>
      )}

      {section === 'sessions' && (
        <>
          <PageHead
            kicker="NERO GAMING · AUFZEICHNUNG"
            title={t('Aufzeichnungen & Vergleich', 'Recordings & comparison')}
            description={t(
              'Jede Aufzeichnung speichert echte Hardware-Samples und die Frametimes des NeroMonitor-Fensters im Sekundentakt. Große Verläufe werden für die Ablage auf 600 Punkte reduziert; der CSV-Export enthält die gespeicherten Punkte.',
              'Each recording stores real hardware samples and NeroMonitor-window frametimes once per second. Stored histories are reduced to 600 points; CSV export contains the stored points.',
            )}
            actions={
              <button type="button" className={`g-btn ${recording ? 'danger' : 'primary'}`} onClick={() => (recording ? stopRecording() : startRecording())}>
                {recording ? <Square size={14} /> : <Radio size={14} />}
                {recording ? `${t('Aufzeichnung stoppen', 'Stop recording')} (${recordingElapsed})` : t('Neue Aufzeichnung', 'New recording')}
              </button>
            }
          />
          {recording && (
            <Notice tone="info">
              <span className="mon-rec-dot" /> {t('Aufzeichnung läuft', 'Recording active')}: {recordingElapsed} · {recordingSamplesRef.current.length} {t('Messpunkte', 'samples')}
            </Notice>
          )}
          {sessions.length === 0 ? (
            <EmptyState title={t('Noch keine Aufzeichnungen', 'No recordings yet')} text={t('Starte eine Aufzeichnung und beende sie, um eine Session zu speichern.', 'Start a recording and stop it to save a session.')} />
          ) : (
            <div className="g-grid g-grid-3 mon-session-layout">
              <Panel title={t('Gespeicherte Sessions', 'Saved sessions')} hint={`${sessions.length} / 20`} className="mon-session-list">
                <div className="g-col g-scroll" style={{ maxHeight: 460 }}>
                  {sessions.map((s) => (
                    <button key={s.id} type="button" className={`g-list-row ${selectedSession?.id === s.id ? 'selected' : ''}`} onClick={() => setSelectedSessionId(s.id)} style={{ textAlign: 'left', cursor: 'pointer', color: 'inherit' }}>
                      <div className="g-col" style={{ gap: 2, flex: 1, minWidth: 0 }}>
                        <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</strong>
                        <span className="g-small g-muted">{formatLocalTime(s.createdAt)} · {Math.round(s.summary.durationSeconds)} s · Ø {formatNumber(s.summary.avgFps, 1)} FPS</span>
                      </div>
                    </button>
                  ))}
                </div>
              </Panel>
              <div className="g-col g-span-2">
                {selectedSession && (
                  <>
                    <Panel
                      title={t('Session-Details', 'Session details')}
                      actions={
                        <>
                          <button type="button" className="g-btn sm" onClick={() => void exportSessionCsv(selectedSession)}>
                            <Download size={12} /> CSV
                          </button>
                          <button type="button" className="g-btn sm danger" onClick={() => deleteSession(selectedSession.id)}>
                            <Trash2 size={12} /> {t('Löschen', 'Delete')}
                          </button>
                        </>
                      }
                    >
                      <div className="g-col">
                        <label className="g-label">
                          {t('Name', 'Name')}
                          <input className="g-input" value={selectedSession.name} onChange={(e) => renameSession(selectedSession.id, e.target.value)} />
                        </label>
                        <div className="g-grid g-grid-4">
                          <MetricCard label={t('Ø FPS', 'Avg FPS')} value={formatNumber(selectedSession.summary.avgFps, 1)} tone="accent" />
                          <MetricCard label="1% Low" value={formatNumber(selectedSession.summary.low1Fps, 1)} />
                          <MetricCard label="0.1% Low" value={formatNumber(selectedSession.summary.low01Fps, 1)} />
                          <MetricCard label={t('Dauer', 'Duration')} value={formatNumber(selectedSession.summary.durationSeconds, 0)} unit="s" sub={`${selectedSession.summary.sampleCount} ${t('Punkte', 'samples')}`} />
                        </div>
                        <div className="g-grid g-grid-4">
                          <MetricCard label="CPU Ø" value={selectedSession.summary.avgCpuPct != null ? formatNumber(selectedSession.summary.avgCpuPct, 1) : '—'} unit="%" />
                          <MetricCard label="GPU Ø" value={selectedSession.summary.avgGpuPct != null ? formatNumber(selectedSession.summary.avgGpuPct, 1) : '—'} unit="%" />
                          <MetricCard label={t('GPU-Temp max.', 'GPU temp max')} value={selectedSession.summary.maxGpuTempC != null ? formatNumber(selectedSession.summary.maxGpuTempC, 1) : '—'} unit="°C" />
                          <MetricCard label="RAM Ø" value={selectedSession.summary.avgRamPct != null ? formatNumber(selectedSession.summary.avgRamPct, 1) : '—'} unit="%" />
                        </div>
                        <div className="g-small g-muted">
                          {t('Gemessen', 'Measured')}: {formatLocalTime(selectedSession.startedAt)} – {formatLocalTime(selectedSession.endedAt)} · {t('Ø Frametime', 'avg frametime')} {formatNumber(selectedSession.summary.avgFrametimeMs, 2)} ms
                        </div>
                      </div>
                    </Panel>
                    <Panel title={t('FPS-Verlauf der Session', 'Session FPS history')}>
                      {selectedSession.samples.length >= 2 ? (
                        <Sparkline values={selectedSession.samples.map((s) => s.fps)} height={80} label={t('FPS der Session', 'Session FPS')} />
                      ) : (
                        <EmptyState title={t('Zu wenige Punkte', 'Too few points')} />
                      )}
                    </Panel>
                  </>
                )}
              </div>
            </div>
          )}
          {sessions.length >= 2 && (
            <Panel title={t('Sessions vergleichen', 'Compare sessions')} hint={t('Delta = Session B minus Session A', 'Delta = session B minus session A')}>
              <div className="g-row" style={{ marginBottom: 10 }}>
                <label className="g-label" style={{ flex: 1, minWidth: 180 }}>
                  Session A
                  <select className="g-select" value={compareA} onChange={(e) => setCompareA(e.target.value)}>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </label>
                <label className="g-label" style={{ flex: 1, minWidth: 180 }}>
                  Session B
                  <select className="g-select" value={compareB} onChange={(e) => setCompareB(e.target.value)}>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </label>
              </div>
              {comparison.length > 0 && (
                <div className="g-table-wrap">
                  <table className="g-table">
                    <thead>
                      <tr>
                        <th>{t('Messwert', 'Metric')}</th>
                        <th>A</th>
                        <th>B</th>
                        <th>Delta</th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparison.map((row) => (
                        <tr key={row.key}>
                          <td>{row.key}</td>
                          <td className="g-mono">{row.a != null ? formatNumber(row.a, row.key === 'avgFrametimeMs' ? 2 : 1) : '—'}</td>
                          <td className="g-mono">{row.b != null ? formatNumber(row.b, row.key === 'avgFrametimeMs' ? 2 : 1) : '—'}</td>
                          <td className={`g-mono ${row.delta != null && row.delta > 0 && row.key !== 'avgFrametimeMs' ? 'mon-good' : row.delta != null && row.delta > 0 ? 'mon-bad' : ''}`}>
                            {row.delta != null ? `${row.delta > 0 ? '+' : ''}${formatNumber(row.delta, row.key === 'avgFrametimeMs' ? 2 : 1)}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          )}
        </>
      )}

      {section === 'benchmark' && (
        <>
          <PageHead
            kicker="NERO GAMING · BENCHMARK"
            title="Benchmark"
            description={t(
              'Zeitgesteuerter Lauf mit Hardware-Samples und Frametimes des NeroMonitor-Fensters. Das Ergebnis wird lokal gespeichert und kann mit früheren Läufen verglichen werden.',
              'Timed run with hardware samples and NeroMonitor-window frametimes. The result is stored locally and can be compared with earlier runs.',
            )}
          />
          <Panel title={t('Neuer Benchmark', 'New benchmark')}>
            <div className="g-row">
              <span className="g-small g-muted">{t('Dauer', 'Duration')}:</span>
              {[15, 30, 60, 120].map((d) => (
                <button key={d} type="button" className={`g-btn sm ${bench.duration === d && !bench.running ? 'active' : ''}`} disabled={bench.running} onClick={() => setBench((b) => ({ ...b, duration: d }))}>
                  {d} s
                </button>
              ))}
              <label className="g-label" style={{ width: 120 }}>
                {t('Eigene Dauer', 'Custom')}
                <input className="g-input" type="number" min={5} max={600} value={bench.duration} disabled={bench.running} onChange={(e) => setBench((b) => ({ ...b, duration: Math.max(5, Math.min(600, Number(e.target.value) || 5)) }))} />
              </label>
              <button type="button" className="g-btn primary" disabled={bench.running || recording} onClick={() => startBenchmark(bench.duration)}>
                <Play size={14} /> {bench.running ? t('Läuft …', 'Running …') : t('Benchmark starten', 'Start benchmark')}
              </button>
              {bench.running && <Pill tone="accent">{formatNumber(bench.elapsed, 1)} / {bench.duration} s</Pill>}
            </div>
            {bench.running && (
              <div style={{ marginTop: 12 }}>
                <div className="g-bar">
                  <div className="g-bar-fill" style={{ width: `${Math.min(100, (bench.elapsed / bench.duration) * 100)}%` }} />
                </div>
                <div className="g-small g-muted" style={{ marginTop: 5 }}>
                  {t('Läuft – Fenster sichtbar lassen. Während des Benchmarks nicht minimieren; rAF wird sonst gedrosselt.', 'Running – keep window visible. Do not minimize during benchmark; rAF is throttled otherwise.')}
                </div>
              </div>
            )}
            {!bench.running && recording && <Notice tone="warn">{t('Eine Aufzeichnung läuft. Beende sie vor dem Benchmark.', 'A recording is active. Stop it before benchmarking.')}</Notice>}
          </Panel>
          {bench.result && (
            <Panel title={t('Letztes Ergebnis', 'Latest result')} hint={`${formatLocalTime(bench.result.createdAt)} · ${formatNumber(bench.result.actualSeconds, 1)} s`}>
              <div className="g-grid g-grid-4">
                <MetricCard label={t('Ø FPS', 'Avg FPS')} value={formatNumber(bench.result.summary.avgFps, 1)} tone="accent" />
                <MetricCard label="1% Low" value={formatNumber(bench.result.summary.low1Fps, 1)} />
                <MetricCard label="0.1% Low" value={formatNumber(bench.result.summary.low01Fps, 1)} />
                <MetricCard label={t('Ø Frametime', 'Avg frametime')} value={formatNumber(bench.result.summary.avgFrametimeMs, 2)} unit="ms" />
              </div>
              <div className="g-grid g-grid-4" style={{ marginTop: 12 }}>
                <MetricCard label="CPU Ø" value={bench.result.summary.avgCpuPct != null ? formatNumber(bench.result.summary.avgCpuPct, 1) : '—'} unit="%" />
                <MetricCard label="GPU Ø" value={bench.result.summary.avgGpuPct != null ? formatNumber(bench.result.summary.avgGpuPct, 1) : '—'} unit="%" />
                <MetricCard label={t('GPU-Temp max.', 'GPU temp max')} value={bench.result.summary.maxGpuTempC != null ? formatNumber(bench.result.summary.maxGpuTempC, 1) : '—'} unit="°C" />
                <MetricCard label="RAM Ø" value={bench.result.summary.avgRamPct != null ? formatNumber(bench.result.summary.avgRamPct, 1) : '—'} unit="%" />
              </div>
            </Panel>
          )}
          <Panel title={t('Gespeicherte Benchmarks', 'Stored benchmarks')} hint={`${benchmarks.length} / 10`}>
            {benchmarks.length === 0 ? (
              <EmptyState title={t('Noch keine Benchmarks', 'No benchmarks yet')} />
            ) : (
              <div className="g-table-wrap">
                <table className="g-table">
                  <thead>
                    <tr>
                      <th>{t('Zeitpunkt', 'Time')}</th>
                      <th>{t('Dauer', 'Duration')}</th>
                      <th>Ø FPS</th>
                      <th>1% Low</th>
                      <th>0.1% Low</th>
                      <th>{t('Ø Frametime', 'Avg frametime')}</th>
                      <th>CPU Ø</th>
                      <th>GPU Ø</th>
                      <th>GPU-Temp max.</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {benchmarks.map((b) => (
                      <tr key={b.id}>
                        <td>{formatLocalTime(b.createdAt)}</td>
                        <td>{Math.round(b.durationSeconds)} s</td>
                        <td className="g-mono">{formatNumber(b.summary.avgFps, 1)}</td>
                        <td className="g-mono">{formatNumber(b.summary.low1Fps, 1)}</td>
                        <td className="g-mono">{formatNumber(b.summary.low01Fps, 1)}</td>
                        <td className="g-mono">{formatNumber(b.summary.avgFrametimeMs, 2)} ms</td>
                        <td className="g-mono">{b.summary.avgCpuPct != null ? `${formatNumber(b.summary.avgCpuPct, 1)} %` : '—'}</td>
                        <td className="g-mono">{b.summary.avgGpuPct != null ? `${formatNumber(b.summary.avgGpuPct, 1)} %` : '—'}</td>
                        <td className="g-mono">{b.summary.maxGpuTempC != null ? `${formatNumber(b.summary.maxGpuTempC, 1)} °C` : '—'}</td>
                        <td>
                          <button
                            type="button"
                            className="g-btn ghost sm"
                            onClick={() => {
                              const next = benchmarksRef.current.filter((x) => x.id !== b.id);
                              benchmarksRef.current = next;
                              setBenchmarks(next);
                              void saveJsonSetting(BENCH_KEY, next);
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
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

      {section === 'hardware' && <HardwareSection hardware={hardware} samplerError={samplerError} samplerRunning={samplerRunning} onRefresh={refreshHardware} t={t} />}

      {section === 'settings' && (
        <>
          <PageHead
            kicker="NERO GAMING · EINSTELLUNGEN"
            title={t('Schwellwerte, Diagnose & Protokoll', 'Thresholds, diagnostics & log')}
            description={t('Warnschwellen werden lokal gespeichert und nur zur Anzeige ausgewertet. Der Diagnoseexport enthält Hardwareinformationen, letzte Messwerte und das Nero-Protokoll.', 'Warning thresholds are stored locally and only evaluated for display. Diagnostics export contains hardware info, latest measurements and the Nero log.')}
          />
          <div className="g-grid g-grid-2">
            <Panel title={t('Warnschwellen', 'Warning thresholds')} hint={t('Warnung ab 95 % des Grenzwerts, kritisch ab 110 %.', 'Warning from 95 % of limit, critical from 110 %.')}>
              <div className="g-grid g-grid-2">
                {([
                  ['cpuTempC', t('CPU-Temperatur (°C)', 'CPU temperature (°C)'), 40, 115],
                  ['gpuTempC', t('GPU-Temperatur (°C)', 'GPU temperature (°C)'), 40, 115],
                  ['cpuLoad', t('CPU-Auslastung (%)', 'CPU load (%)'), 30, 100],
                  ['ramPct', t('RAM-Auslastung (%)', 'RAM usage (%)'), 30, 100],
                  ['frametimeMs', t('Frametime (ms)', 'Frametime (ms)'), 4, 200],
                ] as [keyof Thresholds, string, number, number][]).map(([key, label, min, max]) => (
                  <label key={key} className="g-label">
                    {label}
                    <input
                      className="g-input"
                      type="number"
                      min={min}
                      max={max}
                      value={thresholdDraft[key]}
                      onChange={(e) => setThresholdDraft((d) => ({ ...d, [key]: Number(e.target.value) }))}
                    />
                  </label>
                ))}
              </div>
              <div className="g-row" style={{ marginTop: 12 }}>
                <button type="button" className="g-btn primary" onClick={() => void saveThresholds()}>
                  <Save size={14} /> {t('Schwellwerte speichern', 'Save thresholds')}
                </button>
                <button type="button" className="g-btn ghost" onClick={() => setThresholdDraft(thresholds)}>
                  {t('Zurücksetzen', 'Reset')}
                </button>
              </div>
            </Panel>
            <Panel title={t('Diagnose & Support', 'Diagnostics & support')}>
              <div className="g-col">
                <div className="g-kv">
                  <dt>{t('Version', 'Version')}</dt>
                  <dd>NeroMonitor 1.2.0</dd>
                  <dt>{t('Sampler', 'Sampler')}</dt>
                  <dd>{samplerRunning ? t('läuft', 'running') : t('inaktiv', 'inactive')}</dd>
                  <dt>{t('Letzter Messwert', 'Last sample')}</dt>
                  <dd>{latest ? formatLocalTime(latest.receivedAt ?? latest.ts) : '—'}</dd>
                  <dt>{t('Quelle', 'Source')}</dt>
                  <dd>{latest?.source ?? '—'}</dd>
                  <dt>{t('Sessions / Benchmarks', 'Sessions / benchmarks')}</dt>
                  <dd>{sessions.length} / {benchmarks.length}</dd>
                  <dt>{t('Overlay', 'Overlay')}</dt>
                  <dd>{overlayConfig.enabled ? t('aktiv', 'active') : t('aus', 'off')}</dd>
                </div>
                <button type="button" className="g-btn primary" onClick={() => void exportDiagnostics()}>
                  <FileText size={14} /> {t('Diagnosebericht exportieren (JSON)', 'Export diagnostics (JSON)')}
                </button>
                <Notice>
                  {t(
                    'Hinweis zur Messgenauigkeit: FPS/Frametime gelten nur für das NeroMonitor-Fenster (rAF) und werden bei minimiertem/verdecktem Fenster gedrosselt. Hardwarewerte stammen aus Windows-CIM bzw. nvidia-smi; fehlende Sensoren bleiben leer.',
                    'Measurement note: FPS/frametime apply only to the NeroMonitor window (rAF) and are throttled when minimized/occluded. Hardware values come from Windows CIM or nvidia-smi; missing sensors stay empty.',
                  )}
                </Notice>
              </div>
            </Panel>
          </div>
          <Panel title={t('Gespeicherte Daten', 'Stored data')}>
            <div className="g-row">
              <span className="g-small g-muted">{t('Aufzeichnungen und Benchmarks liegen lokal im Nero-Profil (KV-Speicher).', 'Recordings and benchmarks are stored locally in the Nero profile (KV store).')}</span>
              <button type="button" className="g-btn ghost sm" onClick={() => { setSessions([]); sessionsRef.current = []; setSelectedSessionId(null); setCompareA(''); setCompareB(''); void saveJsonSetting(SESSIONS_KEY, []); }}>
                <Trash2 size={12} /> {t('Alle Sessions löschen', 'Delete all sessions')}
              </button>
              <button type="button" className="g-btn ghost sm" onClick={() => { setBenchmarks([]); benchmarksRef.current = []; void saveJsonSetting(BENCH_KEY, []); }}>
                <Trash2 size={12} /> {t('Alle Benchmarks löschen', 'Delete all benchmarks')}
              </button>
            </div>
          </Panel>
        </>
      )}

      <div className="mon-toasts" aria-live="polite">
        {toasts.map((item) => (
          <div key={item.id} className={`mon-toast tone-${item.kind}`}>
            {item.text}
          </div>
        ))}
      </div>
    </GamingShell>
  );
}
