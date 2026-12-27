import { RefreshCw, Plus, Gamepad2, AppWindow } from 'lucide-react';
import type { ExtraItem } from '../launcher-api';
import { filterScanApps, knownKeys, preselect, scanKey, type ScanExtrasState } from '../scan-extras-state';
import { Modal } from '../ui/Brand';

/**
 * Dialog „PC nach Spielen & Programmen scannen“: zeigt die Funde als Liste mit Auswahlfeldern.
 * Übernommen wird nur, was angehakt ist; Einträge, die schon in „Spiele & Programme“ stehen,
 * sind als „Bereits vorhanden“ markiert und nicht auswählbar.
 */
export default function ScanExtrasDialog({
  state,
  existing,
  onChange,
  onAdd,
  onClose,
}: {
  state: ScanExtrasState;
  existing: ExtraItem[];
  onChange: (next: ScanExtrasState) => void;
  onAdd: () => void;
  onClose: () => void;
}) {
  const known = knownKeys(existing);
  const isKnown = (a: { target: string; args?: string }) => known.has(scanKey(a));
  const visible = filterScanApps(state.apps, state.query);
  const selectedCount = state.apps.filter((a) => state.selected[scanKey(a)] && !a.already && !isKnown(a)).length;

  return (
    <Modal
      title="PC nach Spielen & Programmen scannen"
      onClose={onClose}
      foot={
        state.status === 'done' ? (
          <>
            <button type="button" className="n-btn" onClick={onClose} disabled={state.busy}>
              Abbrechen
            </button>
            <button
              type="button"
              className="n-btn primary"
              onClick={onAdd}
              disabled={state.busy || selectedCount === 0}
              title={selectedCount === 0 ? 'Bitte mindestens ein Programm auswählen' : ''}
            >
              {state.busy ? <RefreshCw size={14} className="n-spin" /> : <Plus size={14} />} Ausgewählte hinzufügen
              {selectedCount > 0 ? ` (${selectedCount})` : ''}
            </button>
          </>
        ) : undefined
      }
    >
      <div className="scan-extras">
        {state.status === 'scanning' && (
          <div className="loading-line">
            <RefreshCw size={15} className="n-spin" /> Startmenü, Desktop, Windows-Registry und Steam-Bibliotheken werden durchsucht …
          </div>
        )}
        {state.status === 'error' && <div className="n-small err-text">{state.error || 'Scan fehlgeschlagen.'}</div>}
        {state.status === 'done' && (
          <>
            <div className="n-small n-muted">
              {state.apps.length} Programme und Spiele gefunden ({state.durationMs} ms). Der Scan liest nur Verknüpfungen,
              Registrierung und Steam-Bibliotheksdateien; nichts wird gestartet oder verändert.
            </div>
            {state.errors.length > 0 && <div className="n-small n-muted">Hinweise: {state.errors.join(' · ')}</div>}
            {state.apps.length === 0 ? (
              <div className="n-small n-muted">Keine Programme gefunden.</div>
            ) : (
              <>
                <div className="scan-extras-bar">
                  <input
                    className="n-input"
                    placeholder="Filtern nach Name, Pfad oder Quelle …"
                    value={state.query}
                    onChange={(e) => onChange({ ...state, query: e.target.value })}
                  />
                  <button
                    type="button"
                    className="n-btn sm"
                    onClick={() => onChange({ ...state, selected: preselect(state.apps, known) })}
                  >
                    Alle wählen
                  </button>
                  <button type="button" className="n-btn sm" onClick={() => onChange({ ...state, selected: {} })}>
                    Keine
                  </button>
                </div>
                {visible.length === 0 ? (
                  <div className="n-small n-muted">Kein Treffer für „{state.query.trim()}“.</div>
                ) : (
                  <div className="scan-extras-list">
                    {visible.map((a) => {
                      const key = scanKey(a);
                      const already = a.already || isKnown(a);
                      return (
                        <label key={key} className={`scan-extras-row ${already ? 'already' : ''}`}>
                          <input
                            type="checkbox"
                            checked={already || !!state.selected[key]}
                            disabled={already}
                            onChange={(e) => onChange({ ...state, selected: { ...state.selected, [key]: e.target.checked } })}
                          />
                          <span className="scan-extras-icon">
                            {a.kind === 'game' ? <Gamepad2 size={16} /> : <AppWindow size={16} />}
                          </span>
                          <span className="scan-extras-main">
                            <span className="scan-extras-name">
                              <strong>{a.name}</strong>
                              <span className="n-badge">{a.kind === 'game' ? 'Spiel' : 'Programm'}</span>
                              {already && <span className="n-badge ok">Bereits vorhanden</span>}
                            </span>
                            <span className="n-small n-muted n-mono scan-extras-path" title={a.target}>
                              {a.installDir || a.target}
                            </span>
                            <span className="n-small n-muted">
                              {a.source}
                              {a.folder ? ` · ${a.folder}` : ''}
                              {a.publisher ? ` · ${a.publisher}` : ''}
                              {a.args ? ` · ${a.args}` : ''}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
