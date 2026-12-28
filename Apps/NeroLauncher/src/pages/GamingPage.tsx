import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Clock,
  Crosshair,
  Download,
  Gamepad2,
  HardDrive,
  Joystick,
  Keyboard,
  Library,
  Play,
  RefreshCw,
  Settings,
  Video,
  Wifi,
} from 'lucide-react';
import { formatBytes, formatDate, host } from '@nero/platform';
import { EmptyState, MetricCard, PageHead, Panel, Pill, gamingInvoke, readGamingStates } from '@nero/gaming';
import type { LauncherCtx } from '../ctx';
import { GAMING_IDS } from '../apps';
import { AppGlyph, shortVersion, statusLabel, versionsDiffer } from '../ui/Brand';
import './GamingPage.css';

type StateMap = Record<string, Record<string, any>>;

const CONTROLLER_RE = /xbox|xinput|controller|gamepad|dualsense|dualshock|joy-?con|8bitdo|game control/i;
const CONTROLLER_EXCLUDE_RE = /keyboard|mouse|hub|audio|headset|dock|enumerator|bluetooth radio|adapter/i;

function fmtTime(value: unknown): string {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '–';
  try {
    return new Date(n).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch {
    return '–';
  }
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function fmt(value: number | null, digits = 0, unit = ''): string {
  if (value === null) return '–';
  return `${value.toFixed(digits)}${unit ? ` ${unit}` : ''}`;
}

export function GamingPage({ ctx }: { ctx: LauncherCtx }) {
  const [states, setStates] = useState<StateMap>({});
  const [pnpDevices, setPnpDevices] = useState<string[]>([]);
  const [gamepads, setGamepads] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [lastLoadedAt, setLastLoadedAt] = useState<number | null>(null);
  const [outsideMessage, setOutsideMessage] = useState<string | null>(null);

  const gamingApps = useMemo(
    () =>
      GAMING_IDS.map((id) => ctx.apps.find((a) => a.id === id)).filter(
        (a): a is NonNullable<typeof a> => Boolean(a),
      ),
    [ctx.apps],
  );
  const installedGaming = gamingApps.filter((a) => a.installed || a.runnable);
  const installedCount = installedGaming.length;

  const updatesAny = ctx.updates as unknown as {
    apps?: Array<{ appId?: string; id?: string; updateAvailable?: boolean; latestVersion?: string }>;
  } | null;

  const loadStates = useCallback(async () => {
    if (!host.isDesktop) return;
    setLoading(true);
    try {
      const st = (await readGamingStates()) as StateMap;
      setStates(st || {});
      setLastLoadedAt(Date.now());
      setOutsideMessage(null);
    } catch (e) {
      setOutsideMessage(e instanceof Error ? e.message : 'Gaming-Status konnte nicht gelesen werden.');
    } finally {
      setLoading(false);
    }
  }, []);

  // PnP-Abfrage startet einen PowerShell-Prozess: seltener als die leichten State-Dateien laden.
  const loadDevices = useCallback(async () => {
    if (!host.isDesktop) return;
    try {
      const devs = await gamingInvoke<Array<Record<string, any>>>('nero:gaming:devices', {
        classes: ['HIDClass', 'XnaComposite', 'XboxComposite'],
      });
      const names = (Array.isArray(devs) ? devs : [])
        .map((d) => String(d?.friendlyName || d?.name || d?.deviceName || ''))
        .filter((n) => n && CONTROLLER_RE.test(n) && !CONTROLLER_EXCLUDE_RE.test(n));
      setPnpDevices(Array.from(new Set(names)).slice(0, 12));
    } catch {
      setPnpDevices([]);
    }
  }, []);

  useEffect(() => {
    void loadStates();
    void loadDevices();
    const stateTimer = window.setInterval(() => void loadStates(), 6000);
    const deviceTimer = window.setInterval(() => void loadDevices(), 30000);
    return () => {
      window.clearInterval(stateTimer);
      window.clearInterval(deviceTimer);
    };
  }, [loadStates, loadDevices]);

  useEffect(() => {
    const readPads = () => {
      try {
        const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean) : [];
        setGamepads(pads.map((p) => (p ? p.id : '')).filter(Boolean));
      } catch {
        setGamepads([]);
      }
    };
    readPads();
    window.addEventListener('gamepadconnected', readPads);
    window.addEventListener('gamepaddisconnected', readPads);
    const timer = window.setInterval(readPads, 2000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('gamepadconnected', readPads);
      window.removeEventListener('gamepaddisconnected', readPads);
    };
  }, []);

  const control = states.nerocontrol || {};
  const monitor = states.neromonitor || {};
  const ping = states.neroping || {};
  const input = states.neroinput || {};
  const hub = states.nerogamehub || {};
  const storage = states.nerostorage || {};
  const replay = states.neroreplay || {};

  const diag = control.lastDiagnosis as
    | { at?: number; result?: string; resultEn?: string; driftLeft?: number; driftRight?: number }
    | null
    | undefined;
  const pingLast = ping.last as
    | { at?: number; avg?: number; jitter?: number; loss?: number; min?: number; max?: number }
    | null
    | undefined;
  const lastScan = storage.lastScan as
    | { at?: number; root?: string; scannedBytes?: number; scannedFiles?: number; candidates?: number }
    | null
    | undefined;
  const lastClip = replay.lastClip as any;
  const lastClipName = typeof lastClip === 'string' ? lastClip : lastClip?.name || null;
  const inputLastTest = input.lastTest as { at?: number; name?: string; device?: string } | null | undefined;

  const controllerCount = gamepads.length || pnpDevices.length;
  const controllerSub =
    gamepads.length > 0
      ? `${gamepads.length} über Gamepad-API · ${pnpDevices.length} per PnP erkannt`
      : pnpDevices.length > 0
        ? `PnP erkannt: ${pnpDevices.slice(0, 2).join(', ')}${pnpDevices.length > 2 ? ` +${pnpDevices.length - 2}` : ''}`
        : 'Kein Controller erkannt (Gamepad-API/PnP)';

  const recordingActive = Boolean(replay.recording);
  const monitoringActive = Boolean(monitor.monitoring);
  const monitorSub = monitoringActive
    ? [
        num(monitor.fps) !== null ? `${fmt(num(monitor.fps), 1)} FPS` : null,
        num(monitor.cpu) !== null ? `CPU ${fmt(num(monitor.cpu), 0, '%')}` : null,
        num(monitor.gpu) !== null ? `GPU ${fmt(num(monitor.gpu), 0, '%')}` : null,
        num(monitor.temp) !== null ? `${fmt(num(monitor.temp), 0, '°C')}` : null,
      ]
        .filter(Boolean)
        .join(' · ') || 'Monitoring aktiv'
    : 'Monitoring nicht aktiv';

  const activities = useMemo(() => {
    const items: Array<{ at: number; text: string }> = [];
    if (hub.lastGame) items.push({ at: Number(hub.lastLaunchedAt) || 0, text: `Zuletzt gespielt: ${hub.lastGame}` });
    if (lastClipName) items.push({ at: Number(lastClip?.createdAt) || 0, text: `Letzter Replay-Clip: ${lastClipName}` });
    if (diag) items.push({ at: Number(diag.at) || 0, text: `Controller-Diagnose: ${diag.result || diag.resultEn || 'Bericht erstellt'}` });
    if (pingLast) items.push({ at: Number(pingLast.at) || 0, text: `Ping ${ping.target ? `zu ${ping.target}` : ''}: ${fmt(num(pingLast.avg), 1, 'ms')} · Jitter ${fmt(num(pingLast.jitter), 1, 'ms')}` });
    if (lastScan) items.push({ at: Number(lastScan.at) || 0, text: `Speicheranalyse: ${formatBytes(Number(lastScan.scannedBytes) || 0)} in ${lastScan.root || 'Laufwerk'}` });
    if (inputLastTest) items.push({ at: Number(inputLastTest.at) || 0, text: `Eingabegeräte-Test: ${inputLastTest.name || inputLastTest.device || 'Bericht erstellt'}` });
    if (monitoringActive) items.push({ at: Number(monitor.updatedAt) || 0, text: `Monitoring aktiv: ${monitorSub}` });
    return items.sort((a, b) => b.at - a.at).slice(0, 6);
  }, [hub, lastClipName, diag, pingLast, ping, lastScan, inputLastTest, monitoringActive, monitorSub]);

  function updateState(appId: string) {
    const upd = updatesAny?.apps?.find((u) => (u.appId || u.id) === appId);
    const app = gamingApps.find((a) => a.id === appId);
    const installedVersion = app ? ((app as unknown as { installedVersion?: string }).installedVersion || null) : null;
    const differs = installedVersion ? versionsDiffer(installedVersion, app?.version || '1.0.0') : false;
    return {
      available: Boolean(upd?.updateAvailable || differs),
      latest: upd?.latestVersion || (differs ? app?.version : null),
    };
  }

  return (
    <div className="page gaming-page g-app">
      <PageHead
        kicker="NERO GAMING SUITE"
        title="Gaming"
        description="Acht eigenständige Gaming-Programme mit gemeinsamem Design, einheitlicher Versionsverwaltung und zentraler Aktualisierung. Statuswerte stammen aus den installierten Programmen; fehlende Messungen werden nicht erfunden."
        actions={
          <>
            <button type="button" className="n-btn" onClick={() => ctx.navigate('apps')}>
              Alle Programme
            </button>
            <button type="button" className="n-btn" onClick={() => ctx.navigate('updates')}>
              Update-Center
            </button>
            <button
              type="button"
              className="n-btn"
              onClick={() => void Promise.all([loadStates(), loadDevices()])}
              disabled={loading || !host.isDesktop}
            >
              <RefreshCw size={14} /> Aktualisieren
            </button>
          </>
        }
      />

      {!host.isDesktop && (
        <div className="gp-note">
          Die Live-Daten der Gaming-Suite (Controller, Diagnosen, Monitoring, Aufnahmen) sind nur in der Windows-Version des
          Launchers verfügbar. In der Web-Vorschau werden keine Messwerte angezeigt.
        </div>
      )}
      {outsideMessage && <div className="gp-note gp-note-warn">{outsideMessage}</div>}

      <div className="gp-metrics">
        <MetricCard
          label="Gaming-Programme"
          value={`${installedCount}/${gamingApps.length}`}
          sub={installedCount === gamingApps.length ? 'Alle Programme verfügbar' : `${gamingApps.length - installedCount} nicht installiert`}
          tone={installedCount === gamingApps.length ? 'ok' : 'default'}
        />
        <MetricCard
          label="Controller"
          value={controllerCount > 0 ? controllerCount : '0'}
          sub={controllerSub}
          tone={controllerCount > 0 ? 'ok' : 'default'}
        />
        <MetricCard
          label="Installierte Spiele"
          value={hub.gameCount !== undefined ? String(num(hub.gameCount) ?? 0) : '–'}
          sub={
            hub.gameCount !== undefined
              ? `${num(hub.installedCount) ?? 0} installiert${hub.lastGame ? ` · zuletzt: ${hub.lastGame}` : ''}`
              : 'NeroGameHub hat noch keine Bibliothek gemeldet'
          }
          tone={num(hub.gameCount) ? 'accent' : 'default'}
        />
        <MetricCard
          label="Aufnahme"
          value={recordingActive ? (replay.instantReplay ? 'Instant' : 'Aktiv') : 'Bereit'}
          sub={lastClipName ? `Letzter Clip: ${lastClipName}` : 'Kein Clip gespeichert'}
          tone={recordingActive ? 'warn' : 'default'}
        />
      </div>

      <div className="gp-two-col">
        <Panel
          title="Systemstatus"
          hint="Live von diesem Computer"
          actions={
            <span className="gp-loaded">
              <Clock size={12} /> {lastLoadedAt ? `Stand ${new Date(lastLoadedAt).toLocaleTimeString('de-DE')}` : 'Noch nicht geladen'}
            </span>
          }
        >
          <div className="gp-status-grid">
            <div className="gp-status-item">
              <span className="gp-status-label">Gamepads (Gamepad-API)</span>
              <strong>{gamepads.length > 0 ? `${gamepads.length} erkannt` : 'Keine erkannt'}</strong>
              {gamepads.length > 0 && <span className="gp-status-sub">{gamepads.slice(0, 2).join(' · ')}</span>}
            </div>
            <div className="gp-status-item">
              <span className="gp-status-label">Controller-Kandidaten (PnP)</span>
              <strong>{pnpDevices.length > 0 ? `${pnpDevices.length} erkannt` : 'Keine erkannt'}</strong>
              {pnpDevices.length > 0 && <span className="gp-status-sub">{pnpDevices.slice(0, 3).join(', ')}</span>}
            </div>
            <div className="gp-status-item">
              <span className="gp-status-label">Leistung (NeroMonitor)</span>
              <strong>{monitoringActive ? monitorSub : 'Monitoring nicht aktiv'}</strong>
              <span className="gp-status-sub">{monitoringActive ? `Overlay: ${monitor.overlay ? 'an' : 'aus'}` : 'NeroMonitor starten und Monitoring einschalten'}</span>
            </div>
            <div className="gp-status-item">
              <span className="gp-status-label">Netzwerk (NeroPing)</span>
              <strong>
                {pingLast
                  ? `${fmt(num(pingLast.avg), 1, 'ms')} · Jitter ${fmt(num(pingLast.jitter), 1, 'ms')}`
                  : ping.running
                    ? `Messung läuft${ping.target ? ` (${ping.target})` : ''}`
                    : 'Keine Messung'}
              </strong>
              <span className="gp-status-sub">
                {pingLast ? `Paketverlust ${fmt(num(pingLast.loss), 1, '%')} · Ziel ${ping.target || '–'}` : 'NeroPing für Live-Messwerte öffnen'}
              </span>
            </div>
            <div className="gp-status-item">
              <span className="gp-status-label">System</span>
              <strong>{ctx.device?.cpuModel || 'Hardwareinfo in PC-Erkennung'}</strong>
              <span className="gp-status-sub">
                {ctx.device?.totalMem ? `RAM ${formatBytes(ctx.device.totalMem)}` : 'RAM-Angabe nicht verfügbar'}
                {ctx.device?.disk ? ` · Laufwerk ${formatBytes(ctx.device.disk.free)} frei` : ''}
              </span>
            </div>
            <div className="gp-status-item">
              <span className="gp-status-label">Speicher (NeroStorage)</span>
              <strong>{lastScan ? `${formatBytes(Number(lastScan.scannedBytes) || 0)} analysiert` : 'Kein Scan gemeldet'}</strong>
              <span className="gp-status-sub">
                {lastScan ? `${lastScan.root || '–'} · ${lastScan.scannedFiles ?? '–'} Dateien · ${fmtTime(lastScan.at)}` : 'NeroStorage für eine Analyse öffnen'}
              </span>
            </div>
          </div>
        </Panel>

        <Panel title="Letzte Aktivitäten" hint="Aus den Gaming-Programmen">
          {activities.length === 0 ? (
            <EmptyState
              title="Noch keine Gaming-Aktivitäten"
              text="Sobald du ein Spiel startest, eine Controller-Diagnose erstellst, eine Aufnahme speicherst oder eine Analyse durchführst, erscheint der Verlauf hier."
            />
          ) : (
            <ul className="gp-activity-list">
              {activities.map((item, idx) => (
                <li key={idx}>
                  <span className="gp-activity-dot" />
                  <span className="gp-activity-text">{item.text}</span>
                  <span className="gp-activity-time">{item.at ? fmtTime(item.at) : '–'}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="gp-recent-box">
            <div className="gp-status-label">Letzte Controller-Diagnose</div>
            {diag ? (
              <>
                <strong>{diag.result || diag.resultEn || 'Bericht vorhanden'}</strong>
                <span className="gp-status-sub">
                  Drift links {num(diag.driftLeft) !== null ? fmt(num(diag.driftLeft), 3) : '–'} · rechts{' '}
                  {num(diag.driftRight) !== null ? fmt(num(diag.driftRight), 3) : '–'} · {fmtTime(diag.at)}
                </span>
              </>
            ) : (
              <span className="gp-status-sub">Noch keine Drift-Diagnose in NeroControl erstellt.</span>
            )}
          </div>
        </Panel>
      </div>

      <section>
        <div className="gp-section-head">
          <div>
            <h2>Gaming-Programme</h2>
            <span>Alle Programme eigenständig startbar und zentral verwaltbar</span>
          </div>
          <button type="button" className="n-btn" onClick={() => ctx.navigate('updates')}>
            Updates prüfen
          </button>
        </div>
        <div className="gp-program-grid">
          {gamingApps.map((app) => {
            const st = statusLabel(app);
            const upd = updateState(app.id);
            return (
              <article key={app.id} className="gp-program-card">
                <div className="gp-card-head">
                  <AppGlyph app={app} size={22} tile={46} />
                  <div className="gp-card-title">
                    <strong>{app.name}</strong>
                    <span>Version {shortVersion(app.version)}</span>
                  </div>
                  <Pill tone={app.installed ? 'ok' : app.runnable ? 'accent' : 'default'}>{st.text}</Pill>
                </div>
                <p className="gp-card-desc">{app.description}</p>
                <div className="gp-card-meta">
                  <span>
                    Update:{' '}
                    {upd.available
                      ? `verfügbar${upd.latest ? ` · ${shortVersion(String(upd.latest))}` : ''}`
                      : app.installed
                        ? 'kein Update bekannt'
                        : app.cloudOffer
                          ? `herunterladbar (v${shortVersion(app.cloudOffer.version)})`
                          : 'Installation ausstehend'}
                  </span>
                  {app.running && <span className="gp-running">läuft</span>}
                </div>
                <div className="gp-card-actions">
                  <button type="button" className="n-btn primary" disabled={!app.runnable} onClick={() => ctx.launchApp(app)}>
                    <Play size={14} /> Starten
                  </button>
                  {!app.installed && !app.runnable && (!!app.cloudOffer || app.installerAvailable || app.portableAvailable) && (
                    <button
                      type="button"
                      className="n-btn primary"
                      disabled={ctx.busyKey !== null && ctx.busyKey.endsWith(`:${app.id}`)}
                      title={app.cloudOffer && !app.installerAvailable && !app.portableAvailable ? 'Wird aus der Cloud-Update-Quelle heruntergeladen und per SHA-256 geprüft.' : ''}
                      onClick={() => void ctx.operateApp(app, 'install')}
                    >
                      {ctx.busyKey === `install:${app.id}` ? <RefreshCw size={14} className="n-spin" /> : <Download size={14} />}
                      {app.cloudOffer && !app.installerAvailable && !app.portableAvailable ? 'Herunterladen' : 'Installieren'}
                    </button>
                  )}
                  {upd.available && (
                    <button type="button" className="n-btn" onClick={() => void ctx.operateApp(app, 'update')}>
                      <RefreshCw size={14} /> Aktualisieren
                    </button>
                  )}
                  <button type="button" className="n-btn" onClick={() => ctx.navigate('app', app.id)}>
                    <Settings size={14} /> Verwalten
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <Panel title="Schnellzugriffe" hint="Direkt zum passenden Gaming-Programm">
        <div className="gp-quick-grid">
          {[
            { id: 'nerocontrol', label: 'Controller testen', hint: 'Drift, Kalibrierung, Buttons', icon: <Gamepad2 size={16} /> },
            { id: 'neromonitor', label: 'Performance überwachen', hint: 'FPS, CPU, GPU, Overlay', icon: <Activity size={16} /> },
            { id: 'neroping', label: 'Netzwerk prüfen', hint: 'Ping, Jitter, Paketverlust', icon: <Wifi size={16} /> },
            { id: 'neroinput', label: 'Eingabegeräte testen', hint: 'Tastatur und Maus', icon: <Keyboard size={16} /> },
            { id: 'nerogamehub', label: 'Spielebibliothek öffnen', hint: 'Spiele erkennen und starten', icon: <Library size={16} /> },
            { id: 'nerostorage', label: 'Speicher analysieren', hint: 'Laufwerke und Caches', icon: <HardDrive size={16} /> },
            { id: 'neroreplay', label: 'Aufnahme starten', hint: 'Screenshot und Instant Replay', icon: <Video size={16} /> },
            { id: 'neroretro', label: 'Alte Spiele starten', hint: 'DOS, Windows, Android', icon: <Joystick size={16} /> },
          ].map((q) => {
            const app = ctx.apps.find((a) => a.id === q.id);
            return (
              <button
                key={q.id}
                type="button"
                className="gp-quick"
                onClick={() => ctx.navigate('app', q.id)}
                title={app ? `${app.name} · ${statusLabel(app).text}` : q.label}
              >
                <span className="gp-quick-icon">{q.icon}</span>
                <span className="gp-quick-text">
                  <strong>{q.label}</strong>
                  <span>{q.hint}</span>
                </span>
                {app && !app.runnable && <span className="gp-quick-badge">nicht installiert</span>}
                <ArrowRight size={14} className="gp-quick-arrow" />
              </button>
            );
          })}
        </div>
        <div className="gp-footer-links">
          <button type="button" className="n-btn" onClick={() => ctx.navigate('apps')}>
            <Crosshair size={14} /> Programme und Updates verwalten
          </button>
          <span className="gp-footer-note">Stand: {lastLoadedAt ? formatDate(lastLoadedAt) : '–'} · lokale Verarbeitung, keine Cloud erforderlich</span>
        </div>
      </Panel>
    </div>
  );
}
