import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  Expand,
  Monitor,
  Play,
  Power,
  RefreshCw,
  Save,
  Square,
  StopCircle,
  X,
} from 'lucide-react';
import { Notice, Pill } from '@nero/gaming';
import { api } from '../core/api';
import { EMULATOR_LABELS, formatUptime, RESOLUTION_PRESETS } from '../core/format';
import type { RetroLibrary, SessionState } from '../core/types';

export function SessionBar({
  sessionState,
  library,
  onLibrary,
  notify,
  onOpenGame,
}: {
  sessionState: SessionState;
  library: RetroLibrary | null;
  onLibrary: (lib: RetroLibrary) => void;
  notify: (tone: 'ok' | 'err' | 'info', text: string) => void;
  onOpenGame: (gameId: string) => void;
}) {
  const s = sessionState.session;
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState('');
  const [preset, setPreset] = useState('800x600');
  const [androidName, setAndroidName] = useState('');
  const [expanded, setExpanded] = useState(false);

  const game = useMemo(() => (library && s ? library.games.find((g) => g.id === s.gameId) || null : null), [library, s]);
  const profile = useMemo(() => (game && s ? game.profiles.find((p) => p.id === s.profileId) || null : null), [game, s]);

  useEffect(() => {
    if (!sessionState.active) return undefined;
    const t = window.setInterval(() => setTick((x) => x + 1), 1000);
    return () => window.clearInterval(t);
  }, [sessionState.active]);

  useEffect(() => {
    if (profile && RESOLUTION_PRESETS.includes(profile.resolution)) setPreset(profile.resolution);
  }, [profile?.id, profile?.resolution]);

  if (!s) return null;
  const active = sessionState.active;
  if (!active && !s.resultReported && !s.endedAt) return null;
  if (!active) return null; // Beendete Sitzungen werden über Meldungen/Detailseite angezeigt.

  const uptime = Date.now() - s.startedAt + tick * 0;
  const statusTone = s.verified ? 'ok' : s.status === 'failed' ? 'err' : 'warn';
  const statusText = s.verified
    ? 'Start bestätigt'
    : s.status === 'verifying'
      ? 'Start wird geprüft …'
      : s.status === 'failed'
        ? 'Start fehlgeschlagen'
        : 'Nicht bestätigt';

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    try {
      await fn();
    } finally {
      setBusy('');
    }
  }

  return (
    <div className={`retro-session-bar ${expanded ? 'expanded' : ''}`} role="status" aria-live="polite">
      <div className="retro-session-main">
        <div className="retro-session-info">
          <div className="retro-session-game">
            <span className="retro-pulse-dot" data-state={s.verified ? 'ok' : 'warn'} />
            <button type="button" className="retro-linkbtn" onClick={() => onOpenGame(s.gameId)} title="Spieldetails öffnen">
              {s.gameName}
            </button>
            <span className="retro-session-sub">
              {s.platform} · {EMULATOR_LABELS[s.emulator] || s.emulatorLabel} · {s.profileName}
            </span>
          </div>
          <div className="retro-session-meta">
            <Pill tone={statusTone}>{statusText}</Pill>
            <span className="retro-mono">{formatUptime(uptime)}</span>
            {s.fullscreen && <Pill tone="accent">Randlos-Vollbild</Pill>}
            <span className="retro-session-detail" title={s.verifyDetail}>{s.verifyDetail}</span>
          </div>
        </div>
        <div className="retro-session-actions">
          <button type="button" className="retro-btn primary sm" disabled={!s.window || !!busy} onClick={() => run('focus', async () => {
            const r = await api.sessionFocusEmulator();
            if (!r.ok) notify('err', r.error || 'Emulatorfenster konnte nicht in den Vordergrund geholt werden.');
          })} title="Emulatorfenster in den Vordergrund holen">
            <Monitor size={14} /> Zum Emulator
          </button>
          <button type="button" className="retro-btn sm" disabled={!s.window || !!busy} onClick={() => run('fs', async () => {
            const r = await api.sessionFullscreen(!s.fullscreen);
            if (!r.ok) notify('err', r.error || 'Vollbild konnte nicht umgeschaltet werden.');
          })} title="Randloses Vollbild des Emulatorfensters umschalten">
            <Expand size={14} /> {s.fullscreen ? 'Fenster' : 'Vollbild'}
          </button>
          <button type="button" className="retro-btn sm" disabled={!!busy} onClick={() => run('shot', async () => {
            const r = await api.sessionScreenshot();
            if (r.ok && r.library) {
              onLibrary(r.library);
              notify('ok', `Screenshot gespeichert (${r.method || 'Bild'}).`);
            } else notify('err', r.error || 'Screenshot fehlgeschlagen.');
          })} title="Screenshot des Emulatorfensters">
            <Camera size={14} /> Screenshot
          </button>
          <button type="button" className="retro-btn sm" disabled={!!busy} onClick={() => run('back', async () => {
            await api.sessionBack();
            notify('info', 'NeroRetro ist wieder im Vordergrund; das Spiel läuft weiter.');
          })} title="NeroRetro in den Vordergrund holen">
            <ArrowLeft size={14} /> Zu NeroRetro
          </button>
          <button type="button" className="retro-btn sm" onClick={() => setExpanded((x) => !x)} title="Weitere Steuerung">
            {expanded ? <X size={14} /> : <RefreshCw size={14} />} {expanded ? 'Weniger' : 'Mehr'}
          </button>
          <button type="button" className="retro-btn danger sm" disabled={!!busy} onClick={() => run('stop', async () => {
            const r = await api.sessionStop(false);
            if (r.library) onLibrary(r.library);
            notify('info', 'Sitzung beendet.');
          })} title="Emulator sauber beenden">
            <StopCircle size={14} /> {busy === 'stop' ? 'Beendet …' : 'Beenden'}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="retro-session-extra">
          <div className="retro-session-row">
            <label className="retro-inline-field">
              <span>Fenstergröße (Inhalt)</span>
              <select value={preset} onChange={(e) => setPreset(e.target.value)}>
                {RESOLUTION_PRESETS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </label>
            <button type="button" className="retro-btn sm" disabled={!s.window || !!busy} onClick={() => run('size', async () => {
              const [w, h] = preset.split('x').map(Number);
              const r = await api.sessionWindowSize(w, h);
              if (r.ok) notify('ok', `Fenstergröße auf ${preset} gesetzt.`);
              else notify('err', r.error || 'Fenstergröße konnte nicht gesetzt werden.');
            })} title="Emulatorfenster auf die gewählte Auflösung setzen">
              <Square size={13} /> Auflösung anwenden
            </button>
            <span className="retro-hint-text">
              Auflösung, Bildfilter und V-Sync im Spiel selbst verwaltet der Emulator. FPS werden für externe Emulatorfenster nicht gemessen.
            </span>
          </div>
          {s.android && (
            <div className="retro-session-row">
              <label className="retro-inline-field">
                <span>Android-Snapshot</span>
                <input value={androidName} onChange={(e) => setAndroidName(e.target.value)} placeholder="Name, z. B. level-3" maxLength={60} />
              </label>
              <button type="button" className="retro-btn sm" disabled={!!busy || !androidName.trim()} onClick={() => run('snap', async () => {
                const r = await api.androidSnapshot('save', androidName.trim());
                if (r.ok) {
                  if (r.library) onLibrary(r.library);
                  notify('ok', `Android-Snapshot „${androidName.trim()}“ gespeichert.`);
                  setAndroidName('');
                } else notify('err', r.error || 'Snapshot fehlgeschlagen.');
              })} title="AVD-Snapshot der laufenden Android-Sitzung speichern">
                <Save size={13} /> Snapshot speichern
              </button>
              <button type="button" className="retro-btn sm" disabled={!!busy} onClick={() => run('list', async () => {
                const r = await api.androidSnapshot('list');
                notify(r.ok ? 'info' : 'err', r.ok ? `AVD-Snapshots: ${(r.output || '–').replace(/\s+/g, ' ').slice(0, 300)}` : r.error || 'Liste fehlgeschlagen.');
              })} title="Vorhandene AVD-Snapshots auflisten">
                <Play size={13} /> Snapshot-Liste
              </button>
              <span className="retro-hint-text">AVD: {s.android.avdName} · Serie {s.android.serial} · Laden/Löschen in der Spielstandliste.</span>
            </div>
          )}
          {s.notes.length > 0 && (
            <div className="retro-session-row">
              <Notice tone="info">
                {s.notes.join(' ')}
              </Notice>
            </div>
          )}
          {s.logs.length > 0 && (
            <details className="retro-session-logs">
              <summary>Emulator-Protokoll (letzte {s.logs.length} Zeilen)</summary>
              <pre>{s.logs.slice(-14).join('\n')}</pre>
            </details>
          )}
          <div className="retro-session-row">
            <button type="button" className="retro-btn sm" disabled={!!busy} onClick={() => run('force', async () => {
              const r = await api.sessionStop(true);
              if (r.library) onLibrary(r.library);
              notify('info', 'Sitzung sofort beendet.');
            })} title="Emulator sofort beenden, falls das saubere Beenden nicht reagiert">
              <Power size={13} /> Hart beenden
            </button>
            <span className="retro-hint-text">„Beenden“ schließt das Emulatorfenster sauber (Android: emu kill, QEMU: QMP quit); „Hart beenden“ beendet den Prozessbaum sofort.</span>
          </div>
        </div>
      )}
    </div>
  );
}
