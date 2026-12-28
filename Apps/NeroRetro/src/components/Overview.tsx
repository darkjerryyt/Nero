import { useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FolderOpen,
  Gamepad2,
  HardDrive,
  Library,
  Play,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { EmptyState, MetricCard, Notice, PageHead, Panel, Pill } from '@nero/gaming';
import { EMULATOR_LABELS, formatBytes, formatDate, formatDuration, PLATFORM_COLORS, PLATFORM_LABELS } from '../core/format';
import type { EmulatorsResponse, RetroLibrary, SessionState } from '../core/types';

export function Overview({
  library,
  emulators,
  sessionState,
  onOpenGame,
  onNavigate,
  onRefreshEmulators,
  notify,
}: {
  library: RetroLibrary | null;
  emulators: EmulatorsResponse | null;
  sessionState: SessionState;
  onOpenGame: (gameId: string) => void;
  onNavigate: (section: string) => void;
  onRefreshEmulators: () => Promise<void>;
  notify: (tone: 'ok' | 'err' | 'info', text: string) => void;
}) {
  const games = library?.games || [];
  const stats = useMemo(() => {
    const totalPlay = games.reduce((a, g) => a + (g.playtimeMs || 0), 0);
    const favorites = games.filter((g) => g.favorite).length;
    const verifiedStarts = (library?.compat || []).filter((c) => c.result === 'verified').length;
    const failures = (library?.compat || []).filter((c) => c.result !== 'verified').length;
    return { totalPlay, favorites, verifiedStarts, failures };
  }, [games, library]);
  const recent = useMemo(() => [...games].sort((a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0)).slice(0, 5), [games]);
  const detected = (emulators?.emulators || []).filter((e) => e.detected);
  const missing = (emulators?.emulators || []).filter((e) => !e.detected);
  const avds = emulators?.android?.avds || [];

  return (
    <div className="retro-page">
      <PageHead
        kicker="NERO GAMING · RETRO-EMULATION"
        title="NeroRetro"
        description="Alte PC- und Android-Spiele importieren, automatisch analysieren und in passenden Emulatoren oder virtuellen Maschinen starten – mit echten Startplänen, Systemprofilen und Spielstandssicherung."
        actions={(
          <>
            <button type="button" className="retro-btn primary" onClick={() => onNavigate('import')}>
              <PlusCircle size={16} /> Spiele importieren
            </button>
            <button type="button" className="retro-btn" onClick={() => onNavigate('library')}>
              <Library size={16} /> Bibliothek öffnen
            </button>
          </>
        )}
      />

      <div className="retro-metric-grid">
        <MetricCard label="Spiele in Bibliothek" value={games.length} sub={`${stats.favorites} Favoriten`} tone="accent" />
        <MetricCard label="Gesamte Spielzeit" value={formatDuration(stats.totalPlay)} sub="zählt bestätigte Sitzungen" />
        <MetricCard label="Bestätigte Starts" value={stats.verifiedStarts} sub="Fenster/Prozess bzw. Android-App geprüft" tone="ok" />
        <MetricCard label="Fehlversuche / unbestätigt" value={stats.failures} sub="mit Fehlerbericht und Vorschlägen" tone={stats.failures ? 'warn' : 'default'} />
        <MetricCard label="Erkannte Emulatoren" value={`${detected.length}/${(emulators?.emulators || []).length}`} sub={`${avds.length} AVD${avds.length === 1 ? '' : 's'} gefunden`} tone={detected.length ? 'ok' : 'warn'} />
      </div>

      <SessionStateBanner sessionState={sessionState} onOpenGame={onOpenGame} />

      <div className="retro-grid-2">
        <Panel
          title="Schnellstart"
          hint="Echte Aktionen, keine Platzhalter"
        >
          <div className="retro-quick-grid">
            <button type="button" className="retro-quick" onClick={() => onNavigate('import')}>
              <span className="retro-quick-icon"><Upload size={18} /></span>
              <span><strong>Spiele importieren</strong><small>Dateien, Ordner, ZIP, ISO, APK oder Drag-and-drop</small></span>
            </button>
            <button type="button" className="retro-quick" onClick={() => onNavigate('emulators')}>
              <span className="retro-quick-icon"><Cpu size={18} /></span>
              <span><strong>Emulatoren verwalten</strong><small>DOSBox Staging/X, 86Box, QEMU, Android-Emulator erkennen und installieren</small></span>
            </button>
            <button type="button" className="retro-quick" onClick={() => void onRefreshEmulators().then(() => notify('ok', 'Emulator-Erkennung aktualisiert.'))}>
              <span className="retro-quick-icon"><RefreshCw size={18} /></span>
              <span><strong>Erkennung aktualisieren</strong><small>Installierte Emulatoren, AVDs und Versionen neu prüfen</small></span>
            </button>
            <button type="button" className="retro-quick" onClick={() => onNavigate('compat')}>
              <span className="retro-quick-icon"><ShieldCheck size={18} /></span>
              <span><strong>Kompatibilitätsdatenbank</strong><small>Erfolgreiche Einstellungen, Fehler und Alternativen ansehen</small></span>
            </button>
          </div>
        </Panel>

        <Panel
          title="Emulatorstatus"
          hint={emulators ? `Zuletzt geprüft: ${formatDate(emulators.detectedAt)}` : 'noch nicht geprüft'}
          actions={<button type="button" className="retro-btn sm" onClick={() => onNavigate('emulators')}>Verwalten</button>}
        >
          {detected.length === 0 && missing.length === 0 && <EmptyState title="Keine Emulator-Erkennung" text="Bitte die Emulatoren-Seite öffnen." />}
          <div className="retro-emu-list">
            {(emulators?.emulators || []).map((e) => (
              <div key={e.id} className={`retro-emu-row ${e.detected ? 'ok' : ''}`}>
                <span className="retro-emu-dot" />
                <div className="retro-emu-row-main">
                  <strong>{e.name}</strong>
                  <small>{e.kindLabel}</small>
                </div>
                {e.detected ? (
                  <Pill tone="ok"><CheckCircle2 size={11} /> {e.version ? `v${e.version}` : 'erkannt'}</Pill>
                ) : (
                  <Pill tone="warn"><AlertTriangle size={11} /> fehlt</Pill>
                )}
              </div>
            ))}
          </div>
          <div className="retro-note-line">
            <strong>Windows-Kompatibilität:</strong> Kompatibilitätsschicht auf dem Host, ohne Installation nutzbar (nicht isoliert).
          </div>
          {avds.length > 0 && (
            <div className="retro-note-line">
              <strong>Android-AVDs:</strong> {avds.map((a) => `${a.name}${a.apiLevel ? ` (API ${a.apiLevel}, ${a.abi})` : ''}`).join(' · ')}
            </div>
          )}
        </Panel>
      </div>

      <Panel
        title="Zuletzt gespielt"
        hint="Start nur nach Bestätigung durch Prozess- und Fensterprüfung"
        actions={<button type="button" className="retro-btn sm" onClick={() => onNavigate('library')}>Alle Spiele</button>}
      >
        {recent.length === 0 ? (
          <EmptyState title="Noch keine Spiele" text="Importiere alte Spiele über Dateien, Ordner, Archive oder Datenträgerabbilder." />
        ) : (
          <div className="retro-recent-grid">
            {recent.map((g) => (
              <button key={g.id} type="button" className="retro-recent-card" onClick={() => onOpenGame(g.id)}>
                <span className="retro-recent-cover" style={{ ['--platform-color' as string]: PLATFORM_COLORS[g.platform] }}>
                  {g.coverDataUrl ? <img src={g.coverDataUrl} alt="" /> : <Gamepad2 size={22} />}
                </span>
                <span className="retro-recent-text">
                  <strong>{g.name}</strong>
                  <small>{PLATFORM_LABELS[g.platform]} · {g.lastPlayedAt ? formatDate(g.lastPlayedAt) : 'noch nicht gestartet'}</small>
                  <small>{formatDuration(g.playtimeMs)} · {formatBytes(g.sizeBytes)}</small>
                </span>
                <Play size={15} className="retro-recent-play" />
              </button>
            ))}
          </div>
        )}
      </Panel>

      <Notice tone="info">
        <strong>Ehrliche Einordnung:</strong> NeroRetro startet Emulatoren als eigene Prozesse und steuert deren Fenster über Windows-Mitteln (Fokus, Größe, randloses Vollbild, Screenshot, Beenden). Das Emulatorfenster wird nicht in das NeroRetro-Hauptfenster eingebettet; FPS werden für externe Fenster nicht gemessen. Windows- und Android-Systemmedien müssen rechtmäßig selbst bereitgestellt werden. Details stehen in <code>Documentation/NERO-RETRO.md</code>.
      </Notice>
    </div>
  );
}

function SessionStateBanner({ sessionState, onOpenGame }: { sessionState: SessionState; onOpenGame: (id: string) => void }) {
  const s = sessionState.session;
  if (!s || !sessionState.active) return null;
  return (
    <div className="retro-running-banner">
      <span className="retro-pulse-dot" data-state={s.verified ? 'ok' : 'warn'} />
      <div>
        <strong>{s.gameName}</strong> läuft in {EMULATOR_LABELS[s.emulator] || s.emulatorLabel}
        <small>{s.verified ? s.verifyDetail : `Start nicht bestätigt: ${s.verifyDetail}`}</small>
      </div>
      <button type="button" className="retro-btn sm" onClick={() => onOpenGame(s.gameId)}>
        <FolderOpen size={13} /> Details öffnen
      </button>
    </div>
  );
}

export { HardDrive };
