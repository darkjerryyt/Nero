import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  HelpCircle,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { EmptyState, exportGamingJson, Modal, Notice, PageHead, Panel, Pill } from '@nero/gaming';
import { api } from '../core/api';
import { EMULATOR_LABELS, formatDate, resultLabel } from '../core/format';
import type { RetroLibrary } from '../core/types';

export function CompatView({
  library,
  onLibrary,
  notify,
}: {
  library: RetroLibrary | null;
  onLibrary: (lib: RetroLibrary) => void;
  notify: (tone: 'ok' | 'err' | 'info', text: string) => void;
}) {
  const [gameId, setGameId] = useState('all');
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const entries = library?.compat || [];
  const games = library?.games || [];
  const filtered = useMemo(() => {
    const list = gameId === 'all' ? entries : entries.filter((e) => e.gameId === gameId);
    return [...list].sort((a, b) => b.createdAt - a.createdAt);
  }, [entries, gameId]);

  async function refresh() {
    setBusy(true);
    try {
      const r = await api.compatList(gameId === 'all' ? undefined : gameId);
      if (!r.ok) notify('err', 'Kompatibilitätsdaten konnten nicht geladen werden.');
      else notify('ok', `${r.items.length} Einträge geladen.`);
    } finally {
      setBusy(false);
    }
  }

  async function clearAll() {
    setBusy(true);
    try {
      const r = await api.compatClear(gameId === 'all' ? undefined : gameId);
      if (r.library) onLibrary(r.library);
      notify('ok', gameId === 'all' ? 'Kompatibilitätsdatenbank geleert.' : 'Einträge dieses Spiels geleert.');
      setConfirmClear(false);
    } catch (e) {
      notify('err', String((e as Error).message || e));
    } finally {
      setBusy(false);
    }
  }

  async function exportDiagnostics() {
    try {
      const d = await api.diagnostics();
      exportGamingJson('neroretro-diagnose', d.diagnostics);
      notify('ok', 'Diagnose als JSON exportiert.');
    } catch (e) {
      notify('err', String((e as Error).message || e));
    }
  }

  const verified = filtered.filter((e) => e.result === 'verified').length;
  const failed = filtered.filter((e) => e.result === 'failed').length;

  return (
    <div className="retro-page">
      <PageHead
        kicker="Kompatibilitätsdatenbank"
        title="Kompatibilität & Fehlerberichte"
        description="NeroRetro protokolliert lokal, welche Umgebung funktionierte, welche Startprüfung bestand und welche Fehler mit Emulatorversion und Änderungen auftraten."
        actions={(
          <>
            <button type="button" className="retro-btn" disabled={busy} onClick={() => void exportDiagnostics()}>
              <Download size={15} /> Diagnose exportieren
            </button>
            <button type="button" className="retro-btn" disabled={busy} onClick={() => void refresh()}>
              <ShieldCheck size={15} /> Daten neu laden
            </button>
          </>
        )}
      />

      <Notice tone="info">
        <strong>Startdefinition:</strong> Ein Start gilt erst als bestätigt, wenn das Emulatorfenster mit stabilem Prozess existiert (DOSBox, 86Box, QEMU), die VM nach dem Start weiterläuft (QEMU) bzw. die Android-App nach dem Start im Paketprozess läuft (adb <code>pidof</code>). Ein bloß gestarteter Prozess ist kein Erfolg.
      </Notice>

      <div className="retro-toolbar">
        <label className="retro-field compact">
          <span>Spiel filtern</span>
          <select value={gameId} onChange={(e) => setGameId(e.target.value)}>
            <option value="all">Alle Spiele</option>
            {games.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </label>
        <div className="retro-compat-summary">
          <Pill tone="ok"><CheckCircle2 size={11} /> {verified} bestätigt</Pill>
          <Pill tone="err"><AlertTriangle size={11} /> {failed} fehlgeschlagen</Pill>
          <Pill tone="warn"><HelpCircle size={11} /> {filtered.length - verified - failed} unbestätigt</Pill>
        </div>
        <button type="button" className="retro-btn danger sm" disabled={busy || filtered.length === 0} onClick={() => setConfirmClear(true)}>
          <Trash2 size={14} /> {gameId === 'all' ? 'Datenbank leeren' : 'Einträge des Spiels leeren'}
        </button>
      </div>

      {filtered.length === 0 ? (
        <Panel title="Einträge">
          <EmptyState
            title="Noch keine Kompatibilitätsdaten"
            text="Sobald ein Spiel gestartet oder ein Startversuch abgebrochen wird, erscheint hier ein Eintrag mit Emulatorversion, Ergebnis und Fehlerbericht."
          />
        </Panel>
      ) : (
        <div className="retro-compat-list">
          {filtered.map((e) => (
            <Panel
              key={e.id}
              className="retro-compat-card"
              title={(
                <span className="retro-compat-title">
                  {e.gameName}
                  <Pill tone={e.result === 'verified' ? 'ok' : e.result === 'failed' ? 'err' : 'warn'}>
                    {resultLabel(e.result)}
                  </Pill>
                </span>
              )}
              hint={`${formatDate(e.createdAt)} · ${EMULATOR_LABELS[e.emulator] || e.emulator}${e.emulatorVersion ? ` ${e.emulatorVersion}` : ''} · Profil „${e.profileName}“ (${e.platform})`}
            >
              <dl className="retro-detect-dl">
                <dt>Ergebnis</dt>
                <dd><code>{e.code}</code> – {e.detail}</dd>
                {typeof e.exitCode === 'number' && (<><dt>Exit-Code</dt><dd>{e.exitCode}</dd></>)}
                {e.changes.length > 0 && (<><dt>Änderungen am Profil</dt><dd>{e.changes.join(' · ')}</dd></>)}
              </dl>
              {e.suggestions.length > 0 && (
                <div className="retro-suggestion-box">
                  <strong>Mögliche Alternativen</strong>
                  <ul>
                    {e.suggestions.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
              )}
            </Panel>
          ))}
        </div>
      )}

      {confirmClear && (
        <Modal
          title={gameId === 'all' ? 'Kompatibilitätsdatenbank leeren?' : 'Einträge dieses Spiels leeren?'}
          onClose={() => setConfirmClear(false)}
        >
          <p>Die gespeicherten Kompatibilitäts- und Fehlerberichte werden dauerhaft entfernt. Spiele, Profile, Spielstände und Originaldateien sind nicht betroffen.</p>
          <div className="retro-modal-actions">
            <button type="button" className="retro-btn ghost" onClick={() => setConfirmClear(false)} disabled={busy}>Abbrechen</button>
            <button type="button" className="retro-btn danger" onClick={() => void clearAll()} disabled={busy}>{busy ? 'Leere …' : 'Endgültig leeren'}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
