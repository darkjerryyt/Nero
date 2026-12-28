import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Disc3,
  FileArchive,
  FileCode2,
  FolderOpen,
  Gamepad2,
  Info,
  Package,
  PlusCircle,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { Notice, PageHead, Panel, Pill } from '@nero/gaming';
import { api, pathForDroppedFile } from '../core/api';
import {
  ARCH_LABELS,
  EMULATOR_LABELS,
  formatBytes,
  PLATFORM_LABELS,
  PLATFORMS,
} from '../core/format';
import type { EmulatorsResponse, ImportDraft, RetroLibrary, RetroPlatform } from '../core/types';

interface DraftEdit {
  draft: ImportDraft;
  name: string;
  platform: RetroPlatform | '';
  year: string;
  categories: string;
  description: string;
  executable: string;
}

function toEdit(d: ImportDraft): DraftEdit {
  const p = d.detection.platform;
  return {
    draft: d,
    name: d.suggestedName,
    platform: p && p !== 'unknown' && !d.detection.needsConfirmation ? p : p && p !== 'unknown' && d.detection.candidates.length === 1 ? p : '',
    year: '',
    categories: '',
    description: '',
    executable: d.detection.executable || d.suggestedProfile?.executable || '',
  };
}

export function ImportView({
  emulators,
  incomingPaths,
  onConsumedPaths,
  onLibrary,
  onOpenGame,
  notify,
}: {
  emulators: EmulatorsResponse | null;
  incomingPaths: string[];
  onConsumedPaths: () => void;
  onLibrary: (lib: RetroLibrary) => void;
  onOpenGame: (gameId: string) => void;
  notify: (tone: 'ok' | 'err' | 'info', text: string) => void;
}) {
  const [edits, setEdits] = useState<DraftEdit[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const dragDepth = useRef(0);

  const analyzePaths = useCallback(async (paths: string[]) => {
    const clean = Array.from(new Set(paths.filter(Boolean)));
    if (!clean.length) {
      notify('info', 'Keine Dateien erkannt. Bitte Dateien, Ordner oder Archive auswählen.');
      return;
    }
    setBusy('analysis');
    setError('');
    try {
      const res = await api.analyzeImport(clean);
      if (res.errors && res.errors.length) {
        setError(res.errors.map((e) => `${e.path}: ${e.error}`).join(' · '));
      }
      if (res.drafts && res.drafts.length) {
        setEdits((prev) => [...prev, ...res.drafts.map(toEdit)]);
        notify('ok', `${res.drafts.length} Eintr${res.drafts.length === 1 ? 'ag' : 'äge'} analysiert. Bitte prüfen und importieren.`);
      } else if (!res.errors?.length) {
        setError(res.error || 'Analyse lieferte kein Ergebnis.');
      }
    } catch (e) {
      setError(String((e as Error).message || e));
    } finally {
      setBusy('');
    }
  }, [notify]);

  useEffect(() => {
    if (incomingPaths.length) {
      void analyzePaths(incomingPaths);
      onConsumedPaths();
    }
  }, [incomingPaths, analyzePaths, onConsumedPaths]);

  async function pick(mode: 'files' | 'folder' | 'archive' | 'image' | 'apk') {
    try {
      const res = await api.pickImport(mode);
      if (res.paths && res.paths.length) await analyzePaths(res.paths);
    } catch (e) {
      notify('err', String((e as Error).message || e));
    }
  }

  function updateEdit(id: string, patch: Partial<DraftEdit>) {
    setEdits((prev) => prev.map((e) => (e.draft.draftId === id ? { ...e, ...patch } : e)));
  }

  function removeEdit(id: string) {
    setEdits((prev) => prev.filter((e) => e.draft.draftId !== id));
  }

  async function confirmOne(edit: DraftEdit, silent = false): Promise<boolean> {
    if (!edit.platform) {
      notify('err', 'Bitte die Zielplattform auswählen – ohne Bestätigung wird keine Umgebung gestartet.');
      return false;
    }
    setError('');
    try {
      const res = await api.confirmImport({
        sourcePath: edit.draft.sourcePath,
        name: edit.name,
        platform: edit.platform,
        year: edit.year,
        categories: edit.categories,
        description: edit.description,
        executable: edit.executable || undefined,
      });
      if (!res.ok) {
        if (!silent) setError(res.error || 'Import fehlgeschlagen.');
        return false;
      }
      if (res.library) onLibrary(res.library);
      setEdits((prev) => prev.filter((e) => e.draft.draftId !== edit.draft.draftId));
      if (!silent) {
        notify('ok', `„${res.game?.name}“ wurde in die Bibliothek übernommen.`);
        if (res.game) onOpenGame(res.game.id);
      }
      return true;
    } catch (e) {
      if (!silent) setError(String((e as Error).message || e));
      return false;
    }
  }

  async function confirmAll() {
    if (!edits.length) return;
    setBusy('import');
    let ok = 0;
    const failed: string[] = [];
    for (const edit of edits) {
      if (!edit.platform) {
        failed.push(`${edit.name}: Plattform fehlt`);
        continue;
      }
      setBusy(`import:${edit.draft.draftId}`);
      const done = await confirmOne(edit, true);
      if (done) ok++;
      else failed.push(`${edit.name}: Import fehlgeschlagen`);
    }
    setBusy('');
    if (failed.length) setError(failed.join(' · '));
    if (ok) notify('ok', `${ok} Spiel${ok === 1 ? '' : 'e'} importiert${failed.length ? `, ${failed.length} nicht` : ''}.`);
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files || []);
    const paths = files.map((f) => pathForDroppedFile(f)).filter(Boolean);
    if (!paths.length) {
      notify('err', 'Dateipfade konnten nicht gelesen werden. Bitte die Schaltflächen zum Auswählen verwenden.');
      return;
    }
    void analyzePaths(paths);
  }

  const hasEmulators = (emulators?.emulators || []).some((e) => e.detected);

  return (
    <div className="retro-page">
      <PageHead
        kicker="Import & Analyse"
        title="Spiele hinzufügen"
        description="NeroRetro liest nur: Originaldateien werden nicht verändert. Arbeitskopien und entpackte Archive liegen unter %APPDATA%\NeroEcosystem\NeroRetro."
        actions={edits.length > 1 ? (
          <button type="button" className="retro-btn primary" disabled={!!busy} onClick={() => void confirmAll()}>
            <CheckCircle2 size={16} /> Alle importieren ({edits.length})
          </button>
        ) : undefined}
      />

      <div
        className={`retro-dropzone ${dragOver ? 'over' : ''}`}
        onDragEnter={(e) => { e.preventDefault(); dragDepth.current++; setDragOver(true); }}
        onDragOver={(e) => { e.preventDefault(); }}
        onDragLeave={(e) => { e.preventDefault(); dragDepth.current = Math.max(0, dragDepth.current - 1); if (!dragDepth.current) setDragOver(false); }}
        onDrop={onDrop}
      >
        <div className="retro-dropzone-icon"><Upload size={28} /></div>
        <div>
          <strong>Spiele per Drag-and-drop hier ablegen</strong>
          <span>Einzelne Dateien, ganze Spieleordner, ZIP/7z/RAR-Archive, ISO/IMG/CUE-Abbilder oder APK-Dateien</span>
        </div>
        <div className="retro-dropzone-actions">
          <button type="button" className="retro-btn" onClick={() => void pick('files')} disabled={!!busy}><FileCode2 size={15} /> Dateien</button>
          <button type="button" className="retro-btn" onClick={() => void pick('folder')} disabled={!!busy}><FolderOpen size={15} /> Ordner</button>
          <button type="button" className="retro-btn" onClick={() => void pick('archive')} disabled={!!busy}><FileArchive size={15} /> Archiv</button>
          <button type="button" className="retro-btn" onClick={() => void pick('image')} disabled={!!busy}><Disc3 size={15} /> Datenträgerabbild</button>
          <button type="button" className="retro-btn" onClick={() => void pick('apk')} disabled={!!busy}><Smartphone size={15} /> APK</button>
        </div>
      </div>

      {busy === 'analysis' && <Notice tone="info"><strong>Analyse läuft …</strong> Dateien werden gelesen (bei großen Archiven/Datenträgern kann das dauern).</Notice>}
      {error && <Notice tone="err"><AlertTriangle size={14} /> {error}</Notice>}
      {!hasEmulators && (
        <Notice tone="warn">
          Es ist noch kein Emulator installiert oder erkannt. Import und Analyse funktionieren trotzdem; zum Starten können Emulatoren in der <strong>Emulatoren</strong>-Seite installiert werden. Windows-Kompatibilität und Android-SDK-Erkennung sind davon getrennt.
        </Notice>
      )}

      {edits.length === 0 && busy !== 'analysis' && (
        <Panel title="Erkennung" hint="Heuristik mit ehrlicher Unsicherheit">
          <div className="retro-import-help">
            <div><strong>Erkannt werden:</strong> Betriebssystem/Plattform, Architektur (x86, x64, ARM, 16 Bit), Dateityp, Startdatei, Laufzeit- und DirectX-Hinweise, mögliche Kopierschutz-/CD-Hinweise und eine empfohlene Emulator- oder Virtualisierungsmethode.</div>
            <div><strong>Unklare Fälle:</strong> Wenn die Plattform nicht eindeutig ist, verlangt der Import eine Bestätigung. Ohne Bestätigung wird kein falsches System gestartet.</div>
            <div><strong>Archive:</strong> ZIP wird direkt entpackt; 7z/RAR benötigen ein installiertes 7-Zip (7z.exe), sonst wird der Import mit Hinweis abgebrochen. Originalarchive bleiben unangetastet.</div>
            <div><strong>APK:</strong> Paketname, Version, Mindest-API und native ABIs werden aus dem Manifest gelesen; Google-Dienste-Hinweise werden gemeldet.</div>
            <div><strong>ISO/IMG:</strong> Datenträgerabbilder werden nur lesend eingebunden (ISO9660- und Startsektor-Prüfung).</div>
          </div>
        </Panel>
      )}

      {edits.map((edit) => {
        const det = edit.draft.detection;
        const busyThis = busy === `import:${edit.draft.draftId}`;
        const autoProfile = edit.draft.suggestedProfile;
        return (
          <Panel
            key={edit.draft.draftId}
            className="retro-draft-panel"
            title={(
              <span className="retro-draft-title">
                {edit.draft.sourceType === 'apk' ? <Smartphone size={16} /> : edit.draft.sourceType === 'image' ? <Disc3 size={16} /> : edit.draft.sourceType === 'archive' ? <Archive size={16} /> : <Gamepad2 size={16} />}
                {edit.draft.sourceName}
              </span>
            )}
            hint={`${edit.draft.sourceType} · ${formatBytes(edit.draft.sizeBytes)}`}
            actions={<button type="button" className="retro-btn ghost sm" onClick={() => removeEdit(edit.draft.draftId)} title="Aus Importliste entfernen"><Trash2 size={14} /> Entfernen</button>}
          >
            {edit.draft.duplicateGameId && (
              <Notice tone="warn">Dieses Spiel ist bereits in der Bibliothek (gleicher Originalpfad).</Notice>
            )}
            <div className="retro-draft-grid">
              <div className="retro-draft-left">
                <div className="retro-detect-head">
                  <Pill tone={det.needsConfirmation ? 'warn' : 'ok'}>
                    {det.needsConfirmation ? <AlertTriangle size={11} /> : <CheckCircle2 size={11} />}
                    {det.needsConfirmation ? 'Plattform bestätigen' : `Erkannt: ${PLATFORM_LABELS[det.platform]}`}
                  </Pill>
                  <Pill tone={det.confidence === 'high' ? 'ok' : det.confidence === 'medium' ? 'warn' : 'err'}>Konfidenz {det.confidence}</Pill>
                  <Pill>{det.fileType}</Pill>
                  <Pill>{ARCH_LABELS[det.architecture] || det.architecture}</Pill>
                </div>
                {det.candidates.length > 0 && (
                  <div className="retro-candidate-row">
                    <span>Mögliche Plattformen:</span>
                    {det.candidates.map((c) => (
                      <button
                        key={c.platform}
                        type="button"
                        className={`retro-chip ${edit.platform === c.platform ? 'active' : ''}`}
                        title={c.reason}
                        onClick={() => updateEdit(edit.draft.draftId, { platform: c.platform })}
                      >
                        {PLATFORM_LABELS[c.platform]} <small>{Math.round(c.score * 100)} %</small>
                      </button>
                    ))}
                  </div>
                )}
                <dl className="retro-detect-dl">
                  <dt>Startdatei</dt>
                  <dd>{edit.executable || '– keine erkannt –'}</dd>
                  {det.apk && (
                    <>
                      <dt>Android-Paket</dt>
                      <dd>{det.apk.packageName || 'unbekannt'} {det.apk.versionName ? `v${det.apk.versionName}` : ''}</dd>
                      <dt>Android-API</dt>
                      <dd>min. {det.apk.minSdk ?? '?'} · Ziel {det.apk.targetSdk ?? '?'} · ABIs: {det.apk.abis.join(', ') || 'keine nativen'}</dd>
                    </>
                  )}
                  {det.iso && (
                    <>
                      <dt>Datenträger</dt>
                      <dd>{det.iso.format}{det.iso.volumeId ? ` · „${det.iso.volumeId}“` : ''} · {det.iso.bootable ? 'startfähig (El Torito)' : 'nicht startfähig erkannt'}</dd>
                    </>
                  )}
                  {det.runtime.length > 0 && (<><dt>Laufzeiten</dt><dd>{det.runtime.join(', ')}</dd></>)}
                  {det.directX.length > 0 && (<><dt>Grafik/DirectX</dt><dd>{det.directX.join(', ')}</dd></>)}
                  {det.dependencies.length > 0 && (<><dt>Abhängigkeiten</dt><dd>{det.dependencies.join(', ')}</dd></>)}
                  {det.copyProtection.length > 0 && (<><dt>Kopierschutz-Hinweise</dt><dd>{det.copyProtection.join(', ')}</dd></>)}
                  {det.hints.length > 0 && (<><dt>Hinweise</dt><dd>{det.hints.join(', ')}</dd></>)}
                  {det.cdRequired && (<><dt>Datenträger</dt><dd>CD/DVD wird möglicherweise verlangt</dd></>)}
                  {det.additionalMedia.length > 0 && (<><dt>Weitere Medien</dt><dd>{det.additionalMedia.join(', ')}</dd></>)}
                </dl>
                {det.warnings.length > 0 && (
                  <div className="retro-warning-list">
                    {det.warnings.map((w, i) => <div key={i}><AlertTriangle size={13} /> {w}</div>)}
                  </div>
                )}
                {det.recommendation && (
                  <Notice tone="info">
                    <strong>Empfehlung:</strong> {EMULATOR_LABELS[det.recommendation.primary] || det.recommendation.primary}
                    {det.recommendation.alternatives.length > 0 && ` (Alternativen: ${det.recommendation.alternatives.map((a) => EMULATOR_LABELS[a] || a).join(', ')})`}
                    <br />{det.recommendation.reason}
                  </Notice>
                )}
              </div>

              <div className="retro-draft-right">
                {det.unsupported && (
                  <Notice tone="warn">
                    <strong>Nicht unterstützte Plattform{det.unsupportedLabel ? `: ${det.unsupportedLabel}` : ''}.</strong>{' '}
                    NeroRetro unterstützt nur DOS-, Windows- und Android-Spiele. Für diese Plattform ist kein Emulator integriert; ein Import ist nicht möglich.
                  </Notice>
                )}
                <label className="retro-field">
                  <span>Zielplattform (Pflicht)</span>
                  <select value={edit.platform} disabled={!!det.unsupported} onChange={(e) => updateEdit(edit.draft.draftId, { platform: e.target.value as RetroPlatform | '' })}>
                    <option value="">– bitte wählen –</option>
                    {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABELS[p]}</option>)}
                  </select>
                </label>
                <label className="retro-field">
                  <span>Spielname</span>
                  <input value={edit.name} onChange={(e) => updateEdit(edit.draft.draftId, { name: e.target.value })} maxLength={120} />
                </label>
                <div className="retro-field-row">
                  <label className="retro-field">
                    <span>Erscheinungsjahr (optional)</span>
                    <input value={edit.year} onChange={(e) => updateEdit(edit.draft.draftId, { year: e.target.value.replace(/[^\d]/g, '').slice(0, 4) })} placeholder="z. B. 1998" />
                  </label>
                  <label className="retro-field">
                    <span>Kategorien (Komma-getrennt)</span>
                    <input value={edit.categories} onChange={(e) => updateEdit(edit.draft.draftId, { categories: e.target.value })} placeholder="z. B. Shooter, Klassiker" />
                  </label>
                </div>
                {det.entryCandidates.length > 1 ? (
                  <label className="retro-field">
                    <span>Startdatei</span>
                    <select value={edit.executable} onChange={(e) => updateEdit(edit.draft.draftId, { executable: e.target.value })}>
                      <option value="">– keine –</option>
                      {det.entryCandidates.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </label>
                ) : (
                  <label className="retro-field">
                    <span>Startdatei (relativ im Arbeitsordner)</span>
                    <input value={edit.executable} onChange={(e) => updateEdit(edit.draft.draftId, { executable: e.target.value })} placeholder="z. B. GAME.EXE" />
                  </label>
                )}
                <label className="retro-field">
                  <span>Beschreibung (optional)</span>
                  <textarea rows={2} value={edit.description} onChange={(e) => updateEdit(edit.draft.draftId, { description: e.target.value })} maxLength={2000} />
                </label>
                {autoProfile && edit.platform === autoProfile.platform && (
                  <div className="retro-suggested-profile">
                    <strong><Package size={14} /> Vorgeschlagenes Systemprofil</strong>
                    <span>{EMULATOR_LABELS[autoProfile.emulator] || autoProfile.emulator} · {autoProfile.cpu} · {autoProfile.memoryMb} MB · {autoProfile.vga} · {autoProfile.resolution}</span>
                    {autoProfile.platform === 'android' && (
                      <small>Android API {autoProfile.apiLevel || '?'} · ABI {autoProfile.abi || '?'} · DPI {autoProfile.dpi}</small>
                    )}
                  </div>
                )}
                <div className="retro-draft-actions">
                  <button
                    type="button"
                    className="retro-btn primary"
                    disabled={!!busy || !edit.platform || !!edit.draft.duplicateGameId || !!det.unsupported}
                    onClick={() => void confirmOne(edit)}
                  >
                    <PlusCircle size={15} /> {busyThis ? 'Importiere …' : 'Importieren'}
                  </button>
                  <button type="button" className="retro-btn ghost" disabled={!!busy} onClick={() => removeEdit(edit.draft.draftId)}>Abbrechen</button>
                </div>
                <div className="retro-hint-text"><Info size={12} /> Original bleibt unverändert: {edit.draft.sourcePath}</div>
              </div>
            </div>
          </Panel>
        );
      })}
    </div>
  );
}
