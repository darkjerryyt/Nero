import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FileCode2,
  FileText,
  FolderOpen,
  Gamepad2,
  HardDrive,
  Image as ImageIcon,
  Info,
  KeyRound,
  Layers,
  Play,
  Plus,
  RotateCcw,
  Save,
  ShieldAlert,
  SlidersHorizontal,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { EmptyState, exportGamingJson, Modal, Notice, Panel, Pill } from '@nero/gaming';
import { api } from '../core/api';
import {
  ARCH_LABELS,
  EMULATOR_LABELS,
  emulatorsForPlatform,
  formatBytes,
  formatDate,
  formatDuration,
  gameReadiness,
  PLATFORM_COLORS,
  PLATFORM_LABELS,
  PLATFORMS,
  READINESS_LABELS,
  RESOLUTION_PRESETS,
  resultLabel,
} from '../core/format';
import type {
  EmulatorsResponse,
  GameInput,
  ProfileBackup,
  RetroGame,
  RetroLibrary,
  RetroPlatform,
  RetroProfile,
  RetroSave,
  RetroScreenshot,
  SessionState,
} from '../core/types';

type DetailTab = 'overview' | 'profiles' | 'saves' | 'files' | 'input' | 'compat';

const TAB_LABELS: Array<{ id: DetailTab; label: string }> = [
  { id: 'overview', label: 'Übersicht' },
  { id: 'profiles', label: 'Systemprofil' },
  { id: 'saves', label: 'Spielstände & Snapshots' },
  { id: 'files', label: 'Dateien & Screenshots' },
  { id: 'input', label: 'Eingabe & Controller' },
  { id: 'compat', label: 'Kompatibilität' },
];

function cloneProfile(p: RetroProfile): RetroProfile {
  return { ...p };
}

function inputFromGame(game: RetroGame): GameInput {
  return {
    mode: game.input?.mode || (game.platform === 'android' ? 'touch' : 'keyboard-mouse'),
    controllerIndex: Number.isInteger(game.input?.controllerIndex) ? game.input.controllerIndex : 0,
    hotkeys: {
      fullscreen: game.input?.hotkeys?.fullscreen || 'Alt+Enter',
      screenshot: game.input?.hotkeys?.screenshot || 'F12',
      back: game.input?.hotkeys?.back || 'Esc',
      quit: game.input?.hotkeys?.quit || 'Alt+F4',
    },
  };
}

export function GameDetail({
  game,
  library,
  emulators,
  sessionState,
  starting,
  onBack,
  onLibrary,
  onStartGame,
  onRemoved,
  onNavigate,
  notify,
}: {
  game: RetroGame;
  library: RetroLibrary;
  emulators: EmulatorsResponse | null;
  sessionState: SessionState;
  starting: boolean;
  onBack: () => void;
  onLibrary: (lib: RetroLibrary) => void;
  onStartGame: (gameId: string, profileId?: string) => Promise<void>;
  onRemoved: () => void;
  onNavigate: (section: string) => void;
  notify: (tone: 'ok' | 'err' | 'info', text: string) => void;
}) {
  const [tab, setTab] = useState<DetailTab>('overview');
  const readiness = gameReadiness(game);
  const activeProfile = game.profiles.find((p) => p.id === game.activeProfileId) || game.profiles[0];
  const runningThisGame = sessionState.active && sessionState.session?.gameId === game.id;
  const activeAndroidHere = runningThisGame && !!sessionState.session?.android;

  return (
    <div className="retro-page">
      <div className="retro-detail-head">
        <button type="button" className="retro-btn ghost sm" onClick={onBack}><ArrowLeft size={14} /> Bibliothek</button>
        <div className="retro-detail-cover" style={{ ['--platform-color' as string]: PLATFORM_COLORS[game.platform] }}>
          {game.coverDataUrl ? <img src={game.coverDataUrl} alt={`Cover von ${game.name}`} /> : <span>{game.name.charAt(0).toUpperCase()}</span>}
        </div>
        <div className="retro-detail-title">
          <div className="retro-detail-pills">
            <Pill tone={readiness === 'ready' ? 'ok' : readiness === 'needs-setup' ? 'warn' : 'err'}>{READINESS_LABELS[readiness]}</Pill>
            <Pill tone="accent">{PLATFORM_LABELS[game.platform]}</Pill>
            {game.year > 0 && <Pill>{game.year}</Pill>}
            {game.favorite && <Pill tone="warn"><Star size={11} fill="currentColor" /> Favorit</Pill>}
            {runningThisGame && <Pill tone="ok">Sitzung läuft</Pill>}
          </div>
          <h1>{game.name}</h1>
          <p>
            {game.originalPlatform || 'Ursprüngliche Plattform unbekannt'}
            {activeProfile ? ` · Profil „${activeProfile.name}“ · ${EMULATOR_LABELS[activeProfile.emulator] || activeProfile.emulator}` : ''}
            {` · ${formatDuration(game.playtimeMs)} Spielzeit`}
            {game.lastPlayedAt ? ` · zuletzt ${formatDate(game.lastPlayedAt)}` : ''}
          </p>
        </div>
        <div className="retro-detail-actions">
          <button
            type="button"
            className="retro-btn primary"
            disabled={starting || runningThisGame || readiness === 'unconfirmed'}
            onClick={() => void onStartGame(game.id, game.activeProfileId)}
            title={runningThisGame ? 'Es läuft bereits eine Sitzung.' : 'Spiel mit dem aktiven Systemprofil starten'}
          >
            <Play size={16} /> {starting ? 'Starte …' : 'Spiel starten'}
          </button>
          <button
            type="button"
            className="retro-btn"
            onClick={async () => {
              const r = await api.gameUpdate(game.id, { favorite: !game.favorite });
              if (r.library) onLibrary(r.library);
            }}
            title={game.favorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
          >
            <Star size={15} fill={game.favorite ? 'currentColor' : 'none'} /> {game.favorite ? 'Favorit' : 'Favorisieren'}
          </button>
        </div>
      </div>

      {game.platform === 'unknown' && (
        <Notice tone="warn"><AlertTriangle size={14} /> Die Plattform ist nicht bestätigt. Bitte das Spiel entfernen und mit einer bestätigten Plattform neu importieren, bevor es gestartet wird.</Notice>
      )}

      <div className="retro-tabs" role="tablist">
        {TAB_LABELS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`retro-tab ${tab === t.id ? 'active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.id === 'saves' && <span>{game.saves.length}</span>}
            {t.id === 'files' && <span>{game.screenshots.length}</span>}
            {t.id === 'compat' && <span>{(library.compat || []).filter((c) => c.gameId === game.id).length}</span>}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <OverviewTab
          game={game}
          emulators={emulators}
          onLibrary={onLibrary}
          onRemoved={onRemoved}
          onNavigate={onNavigate}
          notify={notify}
        />
      )}
      {tab === 'profiles' && (
        <ProfilesTab
          game={game}
          emulators={emulators}
          runningThisGame={runningThisGame}
          onLibrary={onLibrary}
          notify={notify}
        />
      )}
      {tab === 'saves' && (
        <SavesTab
          game={game}
          activeProfile={activeProfile}
          runningThisGame={runningThisGame}
          activeAndroidHere={activeAndroidHere}
          onLibrary={onLibrary}
          notify={notify}
        />
      )}
      {tab === 'files' && (
        <FilesTab
          game={game}
          runningThisGame={runningThisGame}
          onLibrary={onLibrary}
          notify={notify}
        />
      )}
      {tab === 'input' && <InputTab game={game} runningThisGame={runningThisGame} onLibrary={onLibrary} notify={notify} />}
      {tab === 'compat' && <CompatTab game={game} library={library} onLibrary={onLibrary} notify={notify} />}
    </div>
  );
}

/* ---------------------------------- Übersicht ---------------------------------- */

function OverviewTab({
  game,
  emulators,
  onLibrary,
  onRemoved,
  onNavigate,
  notify,
}: {
  game: RetroGame;
  emulators: EmulatorsResponse | null;
  onLibrary: (lib: RetroLibrary) => void;
  onRemoved: () => void;
  onNavigate: (section: string) => void;
  notify: (tone: 'ok' | 'err' | 'info', text: string) => void;
}) {
  const [meta, setMeta] = useState({
    name: game.name,
    description: game.description,
    year: game.year ? String(game.year) : '',
    originalPlatform: game.originalPlatform,
    categories: game.categories.join(', '),
  });
  const [busy, setBusy] = useState('');
  const [removeOpen, setRemoveOpen] = useState(false);
  const [deleteManaged, setDeleteManaged] = useState(false);
  const det = game.detection;

  useEffect(() => {
    setMeta({
      name: game.name,
      description: game.description,
      year: game.year ? String(game.year) : '',
      originalPlatform: game.originalPlatform,
      categories: game.categories.join(', '),
    });
  }, [game.id]);

  async function saveMeta() {
    setBusy('meta');
    try {
      const r = await api.gameUpdate(game.id, {
        name: meta.name,
        description: meta.description,
        year: meta.year,
        originalPlatform: meta.originalPlatform,
        categories: meta.categories,
      });
      if (r.ok && r.library) {
        onLibrary(r.library);
        notify('ok', 'Spieldaten gespeichert.');
      } else notify('err', r.error || 'Speichern fehlgeschlagen.');
    } finally {
      setBusy('');
    }
  }

  async function cover(action: 'pick' | 'clear') {
    setBusy('cover');
    try {
      const r = action === 'pick' ? await api.gameCoverPick(game.id) : await api.gameCoverClear(game.id);
      if (r.ok && r.library) {
        onLibrary(r.library);
        if (!('cancelled' in r) || !r.cancelled) notify('ok', action === 'pick' ? 'Coverbild gesetzt.' : 'Coverbild entfernt.');
      } else if (!('cancelled' in r)) notify('err', r.error || 'Coveraktion fehlgeschlagen.');
    } finally {
      setBusy('');
    }
  }

  async function openFolder(kind: 'work' | 'managed' | 'vm' | 'saves' | 'source') {
    const r = await api.gameOpenFolder(game.id, game.activeProfileId ? kind : kind);
    if (!r.ok) notify('err', r.error || 'Ordner konnte nicht geöffnet werden.');
  }

  async function removeGame() {
    setBusy('remove');
    try {
      const r = await api.gameRemove(game.id, deleteManaged);
      if (r.ok && r.library) {
        notify('ok', deleteManaged ? 'Spiel und NeroRetro-Kopien entfernt. Originaldateien blieben unberührt.' : 'Spiel aus der Bibliothek entfernt. Arbeitskopien und Originaldateien blieben erhalten.');
        setRemoveOpen(false);
        onRemoved();
      } else notify('err', r.error || 'Entfernen fehlgeschlagen.');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="retro-detail-grid">
      <div className="retro-detail-col">
        <Panel title="Erkennung & Analyse" hint="Beim Import automatisch ermittelt">
          {det ? (
            <>
              <div className="retro-detect-head">
                <Pill tone={det.needsConfirmation ? 'warn' : 'ok'}>{PLATFORM_LABELS[det.platform]}</Pill>
                <Pill>{det.fileType}</Pill>
                <Pill>{ARCH_LABELS[det.architecture] || det.architecture}</Pill>
                <Pill tone={det.confidence === 'high' ? 'ok' : det.confidence === 'medium' ? 'warn' : 'err'}>Konfidenz {det.confidence}</Pill>
                {det.needsConfirmation && <Pill tone="warn">Bestätigung nötig</Pill>}
              </div>
              <dl className="retro-detect-dl">
                <dt>Startdatei</dt>
                <dd>{game.executable || det.executable || '– keine erkannt –'}</dd>
                {game.entryCandidates.length > 1 && (<><dt>Weitere Startkandidaten</dt><dd>{game.entryCandidates.join(', ')}</dd></>)}
                {det.apk && (<><dt>Android-Paket</dt><dd>{det.apk.packageName || 'unbekannt'} {det.apk.versionName ? `v${det.apk.versionName}` : ''} · min. API {det.apk.minSdk ?? '?'} · Ziel {det.apk.targetSdk ?? '?'} · ABIs {det.apk.abis.join(', ') || 'keine nativen'} · Google-Dienste: {det.apk.googleServices ? 'Hinweis gefunden' : 'kein Hinweis'}</dd></>)}
                {det.iso && (<><dt>Datenträger</dt><dd>{det.iso.format}{det.iso.volumeId ? ` · „${det.iso.volumeId}“` : ''} · {det.iso.bootable ? 'startfähig (El Torito)' : 'nicht startfähig erkannt'}</dd></>)}
                {det.runtime.length > 0 && (<><dt>Laufzeiten</dt><dd>{det.runtime.join(', ')}</dd></>)}
                {det.directX.length > 0 && (<><dt>Grafik / DirectX</dt><dd>{det.directX.join(', ')}</dd></>)}
                {det.dependencies.length > 0 && (<><dt>Abhängigkeiten</dt><dd>{det.dependencies.join(', ')}</dd></>)}
                {det.copyProtection.length > 0 && (<><dt>Kopierschutz-Hinweise</dt><dd>{det.copyProtection.join(', ')}</dd></>)}
                {det.hints.length > 0 && (<><dt>Hinweise</dt><dd>{det.hints.join(', ')}</dd></>)}
                {det.recommendation && (<><dt>Empfehlung</dt><dd><strong>{EMULATOR_LABELS[det.recommendation.primary] || det.recommendation.primary}</strong>{det.recommendation.alternatives.length > 0 ? ` · Alternativen: ${det.recommendation.alternatives.map((a) => EMULATOR_LABELS[a] || a).join(', ')}` : ''}<br />{det.recommendation.reason}</dd></>)}
              </dl>
              {det.warnings.length > 0 && (
                <div className="retro-warning-list">
                  {det.warnings.map((w, i) => <div key={i}><AlertTriangle size={13} /> {w}</div>)}
                </div>
              )}
            </>
          ) : (
            <EmptyState title="Keine Analysedaten" text="Für dieses Spiel liegen keine Erkennungsdaten vor." />
          )}
        </Panel>

        {game.lastSession && (
          <Panel title="Letzte Sitzung" hint={formatDate(game.lastSession.endedAt || game.lastSession.startedAt)}>
            <div className="retro-detect-head">
              <Pill tone={game.lastSession.result === 'verified' ? 'ok' : game.lastSession.result === 'failed' ? 'err' : 'warn'}>{resultLabel(game.lastSession.result)}</Pill>
              <Pill>{EMULATOR_LABELS[game.lastSession.emulator] || game.lastSession.emulator}</Pill>
              <code>{game.lastSession.code}</code>
            </div>
            <p className="retro-hint-text">{game.lastSession.detail || 'Keine Details protokolliert.'}</p>
          </Panel>
        )}

        <Panel title="Bibliotheksdaten" hint="Lokal gespeichert – Original bleibt unverändert">
          <div className="retro-field-row">
            <label className="retro-field">
              <span>Spielname</span>
              <input value={meta.name} onChange={(e) => setMeta((m) => ({ ...m, name: e.target.value }))} maxLength={120} />
            </label>
            <label className="retro-field narrow">
              <span>Jahr</span>
              <input value={meta.year} onChange={(e) => setMeta((m) => ({ ...m, year: e.target.value.replace(/[^\d]/g, '').slice(0, 4) }))} placeholder="1998" />
            </label>
          </div>
          <div className="retro-field-row">
            <label className="retro-field">
              <span>Ursprüngliche Plattform</span>
              <input value={meta.originalPlatform} onChange={(e) => setMeta((m) => ({ ...m, originalPlatform: e.target.value }))} placeholder="z. B. MS-DOS, Windows 98, Android 4.4" maxLength={80} />
            </label>
            <label className="retro-field">
              <span>Kategorien (Komma-getrennt)</span>
              <input value={meta.categories} onChange={(e) => setMeta((m) => ({ ...m, categories: e.target.value }))} placeholder="Klassiker, Adventure" />
            </label>
          </div>
          <label className="retro-field">
            <span>Beschreibung</span>
            <textarea rows={3} value={meta.description} onChange={(e) => setMeta((m) => ({ ...m, description: e.target.value }))} maxLength={2000} />
          </label>
          <div className="retro-draft-actions">
            <button type="button" className="retro-btn primary sm" disabled={busy === 'meta' || !meta.name.trim()} onClick={() => void saveMeta()}>
              <Save size={14} /> {busy === 'meta' ? 'Speichere …' : 'Spieldaten speichern'}
            </button>
            <button type="button" className="retro-btn sm" disabled={busy === 'cover'} onClick={() => void cover('pick')}>
              <ImageIcon size={14} /> Coverbild wählen …
            </button>
            {game.coverDataUrl && (
              <button type="button" className="retro-btn ghost sm" disabled={busy === 'cover'} onClick={() => void cover('clear')}>
                <X size={13} /> Cover entfernen
              </button>
            )}
          </div>
        </Panel>
      </div>

      <div className="retro-detail-col">
        <Panel title="Dateien & Ordner" hint="Original bleibt an seinem Ort">
          <dl className="retro-detect-dl">
            <dt>Original</dt>
            <dd className="retro-break"><code>{game.sourcePath || '–'}</code></dd>
            <dt>Arbeitsordner</dt>
            <dd className="retro-break"><code>{game.workDir}</code></dd>
            {game.apkPath && (<><dt>APK-Kopie</dt><dd className="retro-break"><code>{game.apkPath}</code></dd></>)}
            <dt>Größe</dt>
            <dd>{formatBytes(game.sizeBytes)} · hinzugefügt {formatDate(game.addedAt)}</dd>
            {game.mediaFiles.length > 0 && (
              <>
                <dt>Datenträger / Medien</dt>
                <dd>{game.mediaFiles.map((m) => `${m.name}${m.role ? ` (${m.role})` : ''}`).join(' · ')}</dd>
              </>
            )}
          </dl>
          <div className="retro-draft-actions">
            <button type="button" className="retro-btn sm" onClick={() => void openFolder('work')}><FolderOpen size={14} /> Arbeitsordner</button>
            <button type="button" className="retro-btn sm" onClick={() => void openFolder('managed')}><FolderOpen size={14} /> Spielordner</button>
            <button type="button" className="retro-btn sm" onClick={() => void openFolder('vm')}><HardDrive size={14} /> VM-Ordner</button>
            <button type="button" className="retro-btn sm" onClick={() => void openFolder('saves')}><Save size={14} /> Sicherungen</button>
            <button type="button" className="retro-btn sm" onClick={() => void openFolder('source')}><FileText size={14} /> Original anzeigen</button>
          </div>
          {game.warnings.length > 0 && (
            <div className="retro-warning-list">
              {game.warnings.map((w, i) => <div key={i}><Info size={13} /> {w}</div>)}
            </div>
          )}
        </Panel>

        <Panel title="Emulator-Empfehlung" hint="Aus Analyse und Profilen">
          <div className="retro-emu-list">
            {(emulators?.emulators || []).filter((e) => e.id !== 'native' || true).map((e) => (
              <div key={e.id} className={`retro-emu-row ${e.detected ? 'ok' : ''}`}>
                <span className="retro-emu-dot" />
                <div className="retro-emu-row-main"><strong>{e.name}</strong><small>{e.kindLabel}</small></div>
                {e.detected ? <Pill tone="ok"><CheckCircle2 size={11} /> erkannt{e.version ? ` · ${e.version}` : ''}</Pill> : <Pill tone="warn">fehlt</Pill>}
              </div>
            ))}
          </div>
          <button type="button" className="retro-btn sm" onClick={() => onNavigate('emulators')}>
            <SlidersHorizontal size={14} /> Zur Emulatorverwaltung
          </button>
          <div className="retro-hint-text">Emulatoren werden im Hauptbereich „Emulatoren“ installiert und konfiguriert. Das aktive Profil bestimmt, welche Technik beim Start verwendet wird.</div>
        </Panel>

        <Panel title="Aus Bibliothek entfernen" hint="Originaldateien werden nie gelöscht">
          <p className="retro-hint-text">
            Das Spiel wird aus der Bibliothek genommen. Die Originaldatei unter <code>{game.sourcePath}</code> bleibt unangetastet. Optional können die von NeroRetro angelegten Kopien (Arbeitsordner, VM-Datenträger, Sicherungen, Screenshots) gelöscht werden.
          </p>
          <button type="button" className="retro-btn danger sm" onClick={() => { setDeleteManaged(false); setRemoveOpen(true); }}>
            <Trash2 size={14} /> Spiel entfernen …
          </button>
        </Panel>
      </div>

      {removeOpen && (
        <Modal title={`„${game.name}“ entfernen?`} onClose={() => setRemoveOpen(false)}>
          <p>Das Spiel wird aus der NeroRetro-Bibliothek entfernt. Die <strong>Originaldateien bleiben immer erhalten</strong>.</p>
          <label className="retro-checkbox">
            <input type="checkbox" checked={deleteManaged} onChange={(e) => setDeleteManaged(e.target.checked)} />
            <span>Auch die von NeroRetro angelegten Kopien löschen (Arbeitsordner, VM-Datenträger, Spielstände, Screenshots unter %APPDATA%\NeroEcosystem\NeroRetro).</span>
          </label>
          <div className="retro-modal-actions">
            <button type="button" className="retro-btn ghost" onClick={() => setRemoveOpen(false)} disabled={busy === 'remove'}>Abbrechen</button>
            <button type="button" className="retro-btn danger" onClick={() => void removeGame()} disabled={busy === 'remove'}>{busy === 'remove' ? 'Entferne …' : 'Entfernen'}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ---------------------------------- Profile ---------------------------------- */

function ProfilesTab({
  game,
  emulators,
  runningThisGame,
  onLibrary,
  notify,
}: {
  game: RetroGame;
  emulators: EmulatorsResponse | null;
  runningThisGame: boolean;
  onLibrary: (lib: RetroLibrary) => void;
  notify: (tone: 'ok' | 'err' | 'info', text: string) => void;
}) {
  const [selectedId, setSelectedId] = useState(game.activeProfileId);
  const selectedProfile = game.profiles.find((p) => p.id === selectedId) || game.profiles.find((p) => p.id === game.activeProfileId) || game.profiles[0];
  const [form, setForm] = useState<RetroProfile>(() => cloneProfile(selectedProfile));
  const [busy, setBusy] = useState('');
  const [altEmulator, setAltEmulator] = useState('');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [backupToRestore, setBackupToRestore] = useState<ProfileBackup | null>(null);
  const formKey = `${game.id}:${selectedProfile?.id}:${selectedProfile?.updatedAt}`;

  useEffect(() => {
    const p = game.profiles.find((x) => x.id === selectedId) || game.profiles.find((x) => x.id === game.activeProfileId) || game.profiles[0];
    if (p) {
      if (p.id !== selectedId) setSelectedId(p.id);
      setForm(cloneProfile(p));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formKey]);

  const options = useMemo(() => {
    const list = emulatorsForPlatform(form.platform);
    if (!list.some((o) => o.id === form.emulator)) {
      const extra = emulatorsForPlatform(form.platform);
      if (!extra.some((o) => o.id === form.emulator)) return list;
    }
    return list;
  }, [form.platform, form.emulator]);

  const altOptions = options.filter((o) => o.id !== form.emulator);
  const defaultAlt = altOptions[0]?.id || '';
  const chosenAlt = altOptions.some((o) => o.id === altEmulator) ? altEmulator : defaultAlt;
  const avds = emulators?.android?.avds || [];

  function setF<K extends keyof RetroProfile>(key: K, value: RetroProfile[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function save() {
    if (!selectedProfile) return;
    setBusy('save');
    try {
      const r = await api.profileUpdate(game.id, selectedProfile.id, form);
      if (r.ok && r.library) {
        onLibrary(r.library);
        notify('ok', r.changed === false ? 'Keine Änderungen am Profil.' : 'Systemprofil gespeichert (vorherige Fassung und ggf. VM-Snapshot gesichert).');
      } else notify('err', r.error || 'Profil konnte nicht gespeichert werden.');
    } finally {
      setBusy('');
    }
  }

  async function run(label: string, fn: () => Promise<{ ok: boolean; error?: string; library?: RetroLibrary; profile?: RetroProfile }>, okText: string) {
    setBusy(label);
    try {
      const r = await fn();
      if (r.ok) {
        if (r.library) onLibrary(r.library);
        notify('ok', okText);
      } else notify('err', r.error || 'Aktion fehlgeschlagen.');
    } finally {
      setBusy('');
    }
  }

  async function createProfile() {
    setBusy('create');
    try {
      const r = await api.profileCreate(game.id, undefined, form.platform);
      if (r.ok && r.library && r.profile) {
        onLibrary(r.library);
        setSelectedId(r.profile.id);
        notify('ok', `Neues Profil „${r.profile.name}“ angelegt.`);
      } else notify('err', r.error || 'Profil konnte nicht angelegt werden.');
    } finally {
      setBusy('');
    }
  }

  async function deleteProfile() {
    if (!selectedProfile) return;
    setBusy('delete');
    try {
      const r = await api.profileDelete(game.id, selectedProfile.id);
      if (r.ok && r.library) {
        onLibrary(r.library);
        const remaining = r.game?.profiles || [];
        setSelectedId(r.game?.activeProfileId || remaining[0]?.id || '');
        notify('ok', 'Profil gelöscht (Sicherung der Profilfassung bleibt erhalten).');
      } else notify('err', r.error || 'Profil konnte nicht gelöscht werden.');
      setDeleteOpen(false);
    } finally {
      setBusy('');
    }
  }

  const isAndroid = form.platform === 'android';
  const isNative = form.emulator === 'native';
  const isQemu = form.emulator === 'qemu';
  const is86Box = form.emulator === '86box';
  const showMedia = !isNative && !isAndroid && !isQemu;

  return (
    <div className="retro-detail-grid">
      <div className="retro-detail-col">
        <Panel
          title="Systemprofile"
          hint={`${game.profiles.length} Profil${game.profiles.length === 1 ? '' : 'e'} · aktives Profil wird beim Start verwendet`}
          actions={<button type="button" className="retro-btn sm" disabled={!!busy} onClick={() => void createProfile()}><Plus size={14} /> Neues Profil</button>}
        >
          <div className="retro-profile-list">
            {game.profiles.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`retro-profile-item ${selectedProfile?.id === p.id ? 'selected' : ''}`}
                onClick={() => setSelectedId(p.id)}
              >
                <span className="retro-profile-item-main">
                  <strong>{p.name}</strong>
                  <small>{PLATFORM_LABELS[p.platform]} · {EMULATOR_LABELS[p.emulator] || p.emulator}</small>
                  <small>{p.resolution} · {p.memoryMb} MB · {p.cpu}</small>
                </span>
                <span className="retro-profile-badges">
                  {game.activeProfileId === p.id && <Pill tone="accent">Aktiv</Pill>}
                  <ChevronRight size={14} />
                </span>
              </button>
            ))}
          </div>
          <div className="retro-hint-text">Änderungen an einem Profil sichern automatisch die vorherige Fassung; bei QEMU-VMs mit vorhandenem Datenträger wird zusätzlich ein VM-Snapshot erstellt.</div>
        </Panel>

        <Panel title="Profil-Sicherungen" hint={`${(game.profileBackups || []).length} gespeicherte Fassungen`}>
          {(game.profileBackups || []).length === 0 ? (
            <EmptyState title="Keine Profil-Sicherungen" text="Vor Änderungen, Zurücksetzen oder Löschen wird automatisch eine Sicherung angelegt." />
          ) : (
            <div className="retro-backup-list">
              {(game.profileBackups || []).map((b) => (
                <div key={b.id} className="retro-backup-row">
                  <div>
                    <strong>{b.profile.name}</strong>
                    <small>{formatDate(b.createdAt)} · {b.reason}</small>
                    <small>{PLATFORM_LABELS[b.profile.platform]} · {EMULATOR_LABELS[b.profile.emulator] || b.profile.emulator}</small>
                  </div>
                  <button type="button" className="retro-btn sm" disabled={!!busy} onClick={() => setBackupToRestore(b)}>
                    <RotateCcw size={13} /> Wiederherstellen
                  </button>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <div className="retro-detail-col">
        <Panel
          title={selectedProfile ? `Profil bearbeiten: ${selectedProfile.name}` : 'Profil bearbeiten'}
          hint={isNative ? 'Windows-Kompatibilitätsschicht (Host) – nicht isoliert' : isAndroid ? 'Android-Emulator (AVD)' : isQemu ? 'Vollständige Betriebssystem-Virtualisierung (QEMU)' : is86Box ? 'Echte Hardware-Emulation (86Box)' : 'DOSBox-basierte Emulation'}
          actions={selectedProfile && game.activeProfileId !== selectedProfile.id ? (
            <button
              type="button"
              className="retro-btn sm"
              disabled={!!busy}
              onClick={() => void run('active', () => api.profileSetActive(game.id, selectedProfile.id), 'Profil als aktiv gesetzt.')}
            >
              <CheckCircle2 size={14} /> Als aktives Profil setzen
            </button>
          ) : <Pill tone="accent">Aktives Profil</Pill>}
        >
          {!selectedProfile ? (
            <EmptyState title="Kein Profil" text="Bitte ein Profil anlegen." />
          ) : (
            <div className="retro-profile-form">
              <div className="retro-form-section">
                <h4>Allgemein</h4>
                <div className="retro-field-row">
                  <label className="retro-field">
                    <span>Profilname</span>
                    <input value={form.name} onChange={(e) => setF('name', e.target.value)} maxLength={80} />
                  </label>
                  <label className="retro-field">
                    <span>Plattform</span>
                    <select
                      value={form.platform}
                      onChange={(e) => {
                        const platform = e.target.value as RetroPlatform;
                        const allowed = emulatorsForPlatform(platform);
                        setForm((f) => ({
                          ...f,
                          platform,
                          emulator: (allowed.some((o) => o.id === f.emulator) ? f.emulator : (allowed[0]?.id || f.emulator)) as RetroProfile['emulator'],
                        }));
                      }}
                    >
                      {PLATFORMS.map((p) => <option key={p} value={p}>{PLATFORM_LABELS[p]}</option>)}
                    </select>
                  </label>
                </div>
                <div className="retro-field-row">
                  <label className="retro-field">
                    <span>Emulator / Technik</span>
                    <select value={form.emulator} onChange={(e) => setF('emulator', e.target.value as RetroProfile['emulator'])}>
                      {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                    </select>
                  </label>
                  <label className="retro-field">
                    <span>Eingabemodus</span>
                    <select value={form.inputMode} onChange={(e) => setF('inputMode', e.target.value as RetroProfile['inputMode'])}>
                      <option value="keyboard-mouse">Tastatur & Maus</option>
                      <option value="gamepad">Gamepad / Controller</option>
                      <option value="touch">Touch-Emulation (Maus als Finger)</option>
                    </select>
                  </label>
                </div>
                {isNative && (
                  <Notice tone="warn">
                    <ShieldAlert size={14} /> Host-Kompatibilität ändert keine Systemeinstellungen, setzt aber nur die Kompatibilitätsebene pro Prozess. Keine Isolation, kein Netzwerk-Schalter. Für Isolation ein QEMU-Profil verwenden.
                  </Notice>
                )}
              </div>

              <div className="retro-form-section">
                <h4>System</h4>
                {!isNative && (
                  <div className="retro-field-row">
                    <label className="retro-field">
                      <span>{isAndroid ? 'Virtuelle CPU' : 'CPU'}</span>
                      <input value={form.cpu} onChange={(e) => setF('cpu', e.target.value)} placeholder="z. B. Pentium II" />
                    </label>
                    <label className="retro-field narrow">
                      <span>RAM (MB)</span>
                      <input type="number" min={4} max={65536} value={form.memoryMb} onChange={(e) => setF('memoryMb', Number(e.target.value) || 0)} />
                    </label>
                    {!isAndroid && (
                      <label className="retro-field narrow">
                        <span>Bitness (QEMU)</span>
                        <select value={form.guestArch} onChange={(e) => setF('guestArch', e.target.value as RetroProfile['guestArch'])}>
                          <option value="x86">x86 (32 Bit)</option>
                          <option value="x64">x64 (64 Bit)</option>
                        </select>
                      </label>
                    )}
                  </div>
                )}
                {isAndroid ? (
                  <>
                    <div className="retro-field-row">
                      <label className="retro-field">
                        <span>Auflösung (AVD-Anzeige)</span>
                        <select value={form.resolution} onChange={(e) => setF('resolution', e.target.value)}>
                          {Array.from(new Set([...RESOLUTION_PRESETS, form.resolution])).map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                      </label>
                      <label className="retro-field narrow">
                        <span>DPI</span>
                        <input type="number" min={80} max={640} value={form.dpi} onChange={(e) => setF('dpi', Number(e.target.value) || 0)} />
                      </label>
                      <label className="retro-field narrow">
                        <span>Android-API (Ziel)</span>
                        <input type="number" min={1} max={40} value={form.apiLevel} onChange={(e) => setF('apiLevel', Number(e.target.value) || 0)} />
                      </label>
                      <label className="retro-field narrow">
                        <span>ABI</span>
                        <input value={form.abi} onChange={(e) => setF('abi', e.target.value)} placeholder="x86_64" />
                      </label>
                    </div>
                    <div className="retro-field-row">
                      <label className="retro-field">
                        <span>AVD (virtuelles Android-Gerät)</span>
                        <select value={form.avdName} onChange={(e) => setF('avdName', e.target.value)}>
                          <option value="">– bitte wählen –</option>
                          {avds.map((a) => (
                            <option key={a.name} value={a.name}>{a.name}{a.apiLevel ? ` (API ${a.apiLevel}, ${a.abi})` : ''}</option>
                          ))}
                          {form.avdName && !avds.some((a) => a.name === form.avdName) && <option value={form.avdName}>{form.avdName} (nicht gefunden)</option>}
                        </select>
                      </label>
                      <label className="retro-field">
                        <span>Systemvariante</span>
                        <input value={form.androidVariant} onChange={(e) => setF('androidVariant', e.target.value)} placeholder="z. B. default, google_apis" />
                      </label>
                    </div>
                    <div className="retro-hint-text">
                      Der AVD wird beim Start mit der gewählten Auflösung und DPI gestartet (adb <code>wm size</code>/<code>wm density</code>). Systemabbilder und Lizenzen werden nicht von NeroRetro verwaltet; AVDs unter „Emulatoren“ anlegen. Touch wird mit der Maus bedient (Klick = Tippen, Ziehen = Wischen); Tastatur- und Gamepad-Eingaben werden an das Emulatorfenster weitergereicht.
                    </div>
                  </>
                ) : !isNative ? (
                  <>
                    <div className="retro-field-row">
                      <label className="retro-field">
                        <span>Grafik</span>
                        <input value={form.vga} onChange={(e) => setF('vga', e.target.value)} placeholder="z. B. S3 Trio64, Voodoo3" />
                      </label>
                      <label className="retro-field">
                        <span>Sound</span>
                        <input value={form.sound} onChange={(e) => setF('sound', e.target.value)} placeholder="z. B. Sound Blaster 16" />
                      </label>
                    </div>
                    <div className="retro-field-row">
                      <label className="retro-field">
                        <span>Auflösung</span>
                        <select value={form.resolution} onChange={(e) => setF('resolution', e.target.value)}>
                          {Array.from(new Set([...RESOLUTION_PRESETS, form.resolution])).map((r) => <option key={r} value={r}>{r}</option>)}
                        </select>
                      </label>
                      <label className="retro-field narrow">
                        <span>Seitenverhältnis</span>
                        <select value={form.aspect} onChange={(e) => setF('aspect', e.target.value)}>
                          <option value="auto">Automatisch</option>
                          <option value="4:3">4:3</option>
                          <option value="16:9">16:9</option>
                          <option value="16:10">16:10</option>
                          <option value="1:1">1:1</option>
                        </select>
                      </label>
                    </div>
                    <div className="retro-hint-text">
                      {isQemu
                        ? 'QEMU erhält den gewählten Grafikadapter (Standard: std/VGA). DirectX im Gast hängt vom Gast-Betriebssystem und dessen Treibern ab.'
                        : 'Hinweis: Auflösung, Bildfilter und V-Sync werden vom Emulator bzw. Spiel gesteuert. Soweit die Emulator-Konfiguration Felder dafür unterstützt, werden sie gesetzt (DOSBox: Ausgabemodus, Fensterauflösung); andernfalls gelten die Emulator-Standardwerte.'}
                    </div>
                  </>
                ) : (
                  <div className="retro-hint-text">Die Host-Hardware wird direkt verwendet. CPU, RAM, Grafik und Sound werden nicht simuliert.</div>
                )}
              </div>

              <div className="retro-form-section">
                <h4>Start & Medien</h4>
                {!isAndroid ? (
                  <div className="retro-field-row">
                    <label className="retro-field">
                      <span>Startdatei (relativ im Arbeitsordner)</span>
                      {game.entryCandidates.length > 1 && !isQemu && !is86Box ? (
                        <select value={form.executable} onChange={(e) => setF('executable', e.target.value)}>
                          <option value="">– keine –</option>
                          {game.entryCandidates.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      ) : (
                        <input value={form.executable} onChange={(e) => setF('executable', e.target.value)} placeholder={isQemu || is86Box ? 'Für QEMU/86Box nicht nötig' : 'z. B. GAME.EXE'} />
                      )}
                    </label>
                    <label className="retro-field">
                      <span>Argumente (optional)</span>
                      <input value={form.args} onChange={(e) => setF('args', e.target.value)} placeholder="z. B. -nosound" />
                    </label>
                  </div>
                ) : (
                  <div className="retro-hint-text">Start über die APK: <code>{game.apkPath || game.sourcePath || '–'}</code> – wird per <code>adb install -r</code> installiert und über die Launcher-Aktivität gestartet.</div>
                )}

                {showMedia && (
                  <div className="retro-field-row">
                    <label className="retro-field">
                      <span>CD-/DVD-Abbild (ISO/IMG/CUE, optional)</span>
                      <input value={form.cdImage} onChange={(e) => setF('cdImage', e.target.value)} placeholder="Pfad zum Abbild" />
                    </label>
                    <button
                      type="button"
                      className="retro-btn sm"
                      onClick={async () => {
                        const r = await api.pickPath('iso');
                        if (r.path) setF('cdImage', r.path);
                      }}
                    >
                      <FolderOpen size={14} /> Abbild wählen …
                    </button>
                  </div>
                )}
                {is86Box && (
                  <Notice tone="info">
                    <Info size={14} /> 86Box nutzt pro VM einen eigenen Ordner und eine <code>86box.cfg</code>. Beim ersten Start legt NeroRetro den VM-Ordner an und bricht mit <code>VM_SETUP_REQUIRED</code> ab, wenn noch keine <code>86box.cfg</code> existiert. Bitte 86Box einmal öffnen, die gewünschte Maschine konfigurieren und die Konfiguration speichern – danach startet NeroRetro die VM im VM-Ordner. Ein CD-Abbild wird als Laufwerk in die Startargumente übernommen, sofern 86Box es unterstützt.
                  </Notice>
                )}
                {(isQemu || selectedProfile.emulator === 'qemu') && (
                  <>
                    <div className="retro-field-row">
                      <label className="retro-field">
                        <span>Windows-/OS-Installationsmedium (ISO, optional)</span>
                        <input value={form.osIso} onChange={(e) => setF('osIso', e.target.value)} placeholder="Eigenes rechtmäßiges Installationsmedium" />
                      </label>
                      <button
                        type="button"
                        className="retro-btn sm"
                        onClick={async () => {
                          const r = await api.pickPath('iso');
                          if (r.path) setF('osIso', r.path);
                        }}
                      >
                        <FolderOpen size={14} /> ISO wählen …
                      </button>
                    </div>
                    <div className="retro-field-row">
                      <label className="retro-checkbox">
                        <input type="checkbox" checked={form.osInstalled} onChange={(e) => setF('osInstalled', e.target.checked)} />
                        <span>Gast-Betriebssystem ist bereits im qcow2-Datenträger installiert (ISO nur zum Installieren einbinden)</span>
                      </label>
                      <label className="retro-field narrow">
                        <span>VM-Datenträger (GB)</span>
                        <input type="number" min={0.25} max={512} step={0.25} value={form.vmDiskGb} onChange={(e) => setF('vmDiskGb', Number(e.target.value) || 0.25)} />
                      </label>
                    </div>
                    <div className="retro-hint-text">
                      NeroRetro erstellt beim ersten Start einen leeren qcow2-Datenträger unter <code>vms\&lt;SpielId&gt;\&lt;ProfilId&gt;</code> und bindet ihn mit dem gewählten ISO als CD-ROM ein. Windows-Installationsmedien werden nicht mitgeliefert oder geladen. Nach der Installation „Gast-Betriebssystem installiert“ aktivieren, damit das ISO nicht mehr eingebunden wird.
                    </div>
                  </>
                )}
              </div>

              <div className="retro-form-section">
                <h4>Sicherung, Isolation & Fenster</h4>
                <div className="retro-field-row">
                  <label className="retro-field">
                    <span>Spielstand-Ordner (relativ im Arbeitsordner)</span>
                    <input value={form.savePath} onChange={(e) => setF('savePath', e.target.value)} placeholder="z. B. SAVES" />
                  </label>
                  <label className="retro-field narrow">
                    <span>Vollbildart</span>
                    <select value={form.fullscreenMode} onChange={(e) => setF('fullscreenMode', e.target.value as RetroProfile['fullscreenMode'])}>
                      <option value="window">Fenster</option>
                      <option value="borderless">Randloses Vollbild (Win32)</option>
                    </select>
                  </label>
                </div>
                <div className="retro-check-row">
                  <label className="retro-checkbox">
                    <input type="checkbox" checked={form.autoBackup} onChange={(e) => setF('autoBackup', e.target.checked)} />
                    <span>Automatische Sicherung {isQemu ? 'vor VM-Start (QEMU-Snapshot)' : isAndroid ? 'vor dem Beenden (AVD-Snapshot)' : 'soweit technisch möglich (Spielstandordner vor Änderungen)'}</span>
                  </label>
                  <label className="retro-checkbox">
                    <input type="checkbox" checked={form.network} onChange={(e) => setF('network', e.target.checked)} disabled={isNative} />
                    <span>
                      {isQemu
                        ? 'Netzwerk in der VM aktivieren (Standard: aus, QEMU startet mit -nic none)'
                        : isAndroid
                          ? 'WLAN & mobile Daten im AVD aktivieren (Standard: aus, per adb deaktiviert)'
                          : isNative
                            ? 'Netzwerk: Host-Kompatibilität kann das Netzwerk nicht abschalten (immer aktiv)'
                            : 'Netzwerk (für diese Emulatoren nicht steuerbar – sie nutzen kein Gastnetzwerk)'}
                    </span>
                  </label>
                </div>
                <div className="retro-field-row">
                  <label className="retro-field">
                    <span>Lautstärke ({isAndroid ? 'Android-Medienstrom, 0–100' : 'für diesen Emulator nicht steuerbar'})</span>
                    <input type="range" min={0} max={100} value={form.volume} disabled={!isAndroid} onChange={(e) => setF('volume', Number(e.target.value))} />
                  </label>
                  <div className="retro-hint-text retro-volume-value">{form.volume} %{!isAndroid && ' – wird ignoriert; Lautstärke im Emulator/System regeln'}</div>
                </div>
                <div className="retro-hint-text">
                  <Layers size={12} /> Gemeinsame Ordner: aus (Standard). In dieser Version wird kein Host-Ordner in Gäste freigegeben.
                </div>
                <label className="retro-field">
                  <span>Notizen</span>
                  <textarea rows={2} value={form.notes} onChange={(e) => setF('notes', e.target.value)} maxLength={1000} placeholder="z. B. Startparameter, bekannte Probleme, erfolgreiche Einstellungen" />
                </label>
              </div>

              <div className="retro-draft-actions retro-profile-actions">
                <button type="button" className="retro-btn primary" disabled={!!busy || !form.name.trim()} onClick={() => void save()}>
                  <Save size={15} /> {busy === 'save' ? 'Speichere …' : 'Profil speichern'}
                </button>
                <button type="button" className="retro-btn" disabled={!!busy} onClick={() => void run('dup', () => api.profileDuplicate(game.id, selectedProfile.id), 'Profil dupliziert.')}>
                  <Copy size={14} /> Duplizieren
                </button>
                <button type="button" className="retro-btn" disabled={!!busy || runningThisGame} onClick={() => void run('reset', () => api.profileReset(game.id, selectedProfile.id), 'Profil auf Vorschlag zurückgesetzt (Sicherung angelegt).')}>
                  <RotateCcw size={14} /> Zurücksetzen
                </button>
                <button type="button" className="retro-btn danger" disabled={!!busy || runningThisGame || game.profiles.length <= 1} onClick={() => setDeleteOpen(true)}>
                  <Trash2 size={14} /> Löschen
                </button>
              </div>

              <div className="retro-alt-profile">
                <strong>Alternatives Profil ausprobieren</strong>
                <div className="retro-field-row">
                  <label className="retro-field">
                    <span>Andere Technik für {PLATFORM_LABELS[form.platform]}</span>
                    <select value={chosenAlt} onChange={(e) => setAltEmulator(e.target.value)} disabled={altOptions.length === 0}>
                      {altOptions.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                      {altOptions.length === 0 && <option value="">Keine Alternative verfügbar</option>}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="retro-btn sm"
                    disabled={!!busy || !chosenAlt}
                    onClick={() => void run('alt', () => api.profileAlternative(game.id, selectedProfile.id, chosenAlt), 'Alternatives Profil erstellt und als aktiv gesetzt.')}
                  >
                    <Plus size={14} /> Alternatives Profil anlegen
                  </button>
                </div>
                <div className="retro-hint-text">Legt eine neue Profilvariante mit der gewählten Technik an (z. B. 86Box statt QEMU, QEMU statt Host-Kompatibilität) und aktiviert sie. Das bisherige Profil bleibt erhalten.</div>
              </div>
            </div>
          )}
        </Panel>
      </div>

      {deleteOpen && selectedProfile && (
        <Modal title={`Profil „${selectedProfile.name}“ löschen?`} onClose={() => setDeleteOpen(false)}>
          <p>Das Profil wird gelöscht. Eine Sicherung der Profilfassung bleibt unter „Profil-Sicherungen“ erhalten. VM-Datenträger und Spielstände werden nicht gelöscht.</p>
          <div className="retro-modal-actions">
            <button type="button" className="retro-btn ghost" onClick={() => setDeleteOpen(false)} disabled={busy === 'delete'}>Abbrechen</button>
            <button type="button" className="retro-btn danger" onClick={() => void deleteProfile()} disabled={busy === 'delete'}>{busy === 'delete' ? 'Lösche …' : 'Profil löschen'}</button>
          </div>
        </Modal>
      )}

      {backupToRestore && (
        <Modal title="Profil-Fassung wiederherstellen?" onClose={() => setBackupToRestore(null)}>
          <p>Die aktuelle Fassung von „{backupToRestore.profile.name}“ wird vorher gesichert. Danach wird die Fassung vom {formatDate(backupToRestore.createdAt)} wiederhergestellt ({backupToRestore.reason}).</p>
          <div className="retro-modal-actions">
            <button type="button" className="retro-btn ghost" onClick={() => setBackupToRestore(null)} disabled={!!busy}>Abbrechen</button>
            <button
              type="button"
              className="retro-btn primary"
              disabled={!!busy}
              onClick={() => {
                const b = backupToRestore;
                setBackupToRestore(null);
                void run('restore', () => api.profileRestore(game.id, b.id), 'Profil-Sicherung wiederhergestellt.');
              }}
            >
              Wiederherstellen
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ---------------------------- Spielstände & Snapshots ---------------------------- */

const SAVE_KIND_LABELS: Record<string, string> = {
  files: 'Dateisicherung',
  'qemu-snapshot': 'VM-Snapshot (QEMU, qcow2)',
  'android-snapshot': 'Android-AVD-Snapshot',
};

function SavesTab({
  game,
  activeProfile,
  runningThisGame,
  activeAndroidHere,
  onLibrary,
  notify,
}: {
  game: RetroGame;
  activeProfile?: RetroProfile;
  runningThisGame: boolean;
  activeAndroidHere: boolean;
  onLibrary: (lib: RetroLibrary) => void;
  notify: (tone: 'ok' | 'err' | 'info', text: string) => void;
}) {
  const [createOpen, setCreateOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [sourcePath, setSourcePath] = useState('');
  const [picked, setPicked] = useState(false);
  const [vmName, setVmName] = useState('');
  const [busy, setBusy] = useState('');
  const [restoreTarget, setRestoreTarget] = useState<RetroSave | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RetroSave | null>(null);
  const saves = [...(game.saves || [])].sort((a, b) => b.createdAt - a.createdAt);
  const qemuProfile = activeProfile?.emulator === 'qemu';

  async function pickSource(kind: 'saveFolder' | 'file') {
    const r = await api.pickPath(kind);
    if (r.path) {
      setSourcePath(r.path);
      setPicked(true);
    }
  }

  async function createSave() {
    setBusy('create');
    try {
      const r = await api.savesCreate(game.id, saveName.trim(), sourcePath.trim(), picked);
      if (r.ok && r.library) {
        onLibrary(r.library);
        notify('ok', `Sicherung „${r.entry?.name || saveName || 'Spielstand'}“ erstellt (${formatBytes(r.entry?.sizeBytes || 0)}).`);
        setCreateOpen(false);
        setSaveName('');
        setSourcePath('');
        setPicked(false);
      } else notify('err', r.error || 'Sicherung fehlgeschlagen.');
    } finally {
      setBusy('');
    }
  }

  async function createVmSnapshot() {
    if (!activeProfile) return;
    setBusy('vm');
    try {
      const r = await api.vmSnapshotCreate(game.id, activeProfile.id, vmName.trim());
      if (r.ok && r.library) {
        onLibrary(r.library);
        notify('ok', `VM-Snapshot „${r.entry?.tag || vmName}“ erstellt.`);
        setVmName('');
      } else notify('err', r.error || 'VM-Snapshot fehlgeschlagen.');
    } finally {
      setBusy('');
    }
  }

  async function restore() {
    const target = restoreTarget;
    if (!target) return;
    setBusy('restore');
    try {
      let r: { ok: boolean; library?: RetroLibrary; error?: string; copied?: number; safetyCreated?: boolean };
      if (target.kind === 'android-snapshot') {
        r = await api.androidSnapshot('load', target.androidName || target.name);
        if (r.ok) r = { ...r, safetyCreated: true };
      } else {
        r = await api.savesRestore(game.id, target.id);
      }
      if (r.ok && r.library) {
        onLibrary(r.library);
        notify('ok', target.kind === 'files'
          ? `Sicherung wiederhergestellt (${r.copied ?? 0} Datei(en) zurückgeschrieben${r.safetyCreated ? ', vorherige Sicherung angelegt' : ''}).`
          : 'Snapshot wiederhergestellt; vorherige Sicherung wurde angelegt.');
        setRestoreTarget(null);
      } else notify('err', r.error || 'Wiederherstellen fehlgeschlagen.');
    } finally {
      setBusy('');
    }
  }

  async function removeSave() {
    const target = deleteTarget;
    if (!target) return;
    setBusy('delete');
    try {
      const r = await api.savesDelete(game.id, target.id);
      if (r.ok && r.library) {
        onLibrary(r.library);
        notify(r.warning ? 'info' : 'ok', r.warning || 'Sicherung gelöscht.');
      } else notify('err', r.error || 'Löschen fehlgeschlagen.');
      setDeleteTarget(null);
    } finally {
      setBusy('');
    }
  }

  function restoreBlockedReason(s: RetroSave): string {
    if (s.kind === 'android-snapshot') {
      return activeAndroidHere ? '' : 'Android-Snapshots können nur in einer laufenden Android-Sitzung dieses Spiels geladen werden (AVD-Snapshot).';
    }
    return runningThisGame ? 'Bitte die laufende Sitzung zuerst beenden.' : '';
  }

  return (
    <div className="retro-detail-col">
      <Panel
        title="Spielstände & Snapshots"
        hint="Mehrere Sicherungen · Originaldateien bleiben unverändert"
        actions={(
          <>
            <button type="button" className="retro-btn primary sm" onClick={() => { setSaveName(''); setSourcePath(''); setPicked(false); setCreateOpen(true); }}>
              <Plus size={14} /> Sicherung erstellen …
            </button>
          </>
        )}
      >
        <div className="retro-save-info-grid">
          <div><strong><Save size={14} /> Dateisicherungen</strong><span>Kopieren den im Profil eingetragenen Spielstand-Ordner <code>{activeProfile?.savePath || '–'}</code> oder einen selbst gewählten Ordner/eine Datei. Vor dem Wiederherstellen wird der aktuelle Stand automatisch gesichert.</span></div>
          <div><strong><HardDrive size={14} /> VM-Snapshots (QEMU)</strong><span>Nutzen interne qcow2-Snapshots (<code>qemu-img snapshot</code>). Nur bei beendeter Sitzung; vor Start und vor Profiländerungen wird automatisch gesichert, sofern die Option aktiv ist.</span></div>
          <div><strong><Gamepad2 size={14} /> Android-Snapshots</strong><span>AVD-Snapshots (<code>adb emu avd snapshot</code>). Speichern in der laufenden Sitzung über die Sitzungsleiste, Laden/Löschen hier – vor dem Laden wird eine Sicherung angelegt.</span></div>
        </div>

        {qemuProfile && activeProfile && (
          <div className="retro-vm-snapshot-row">
            <label className="retro-field">
              <span>Neuer VM-Snapshot für Profil „{activeProfile.name}“ (nur bei beendeter Sitzung)</span>
              <input value={vmName} onChange={(e) => setVmName(e.target.value)} placeholder="Name, z. B. vor-level-3 (leer = Zeitstempel)" maxLength={50} />
            </label>
            <button type="button" className="retro-btn sm" disabled={!!busy || runningThisGame} onClick={() => void createVmSnapshot()}>
              {busy === 'vm' ? 'Erstelle …' : 'VM-Snapshot erstellen'}
            </button>
          </div>
        )}
        {activeProfile?.platform === 'android' && !activeAndroidHere && (
          <Notice tone="info"><Info size={14} /> Android-Snapshots speicherst du während der laufenden Sitzung über „Mehr → Android-Snapshot“ in der Sitzungsleiste. Hier kannst du vorhandene Snapshots laden (nur bei laufender Sitzung) oder Einträge löschen.</Notice>
        )}
      </Panel>

      {saves.length === 0 ? (
        <Panel title="Gespeicherte Sicherungen">
          <EmptyState title="Noch keine Spielstände oder Snapshots" text="Erstelle eine Dateisicherung, einen QEMU-VM-Snapshot oder starte eine Android-Sitzung und speichere dort einen AVD-Snapshot." />
        </Panel>
      ) : (
        <div className="retro-save-list">
          {saves.map((s) => {
            const blocker = restoreBlockedReason(s);
            const profile = game.profiles.find((p) => p.id === s.profileId);
            return (
              <Panel key={s.id} className="retro-save-card">
                <div className="retro-save-main">
                  <div className="retro-save-head">
                    <strong>{s.name}</strong>
                    <Pill tone={s.kind === 'qemu-snapshot' ? 'accent' : s.kind === 'android-snapshot' ? 'ok' : 'default'}>{SAVE_KIND_LABELS[s.kind] || s.kind}</Pill>
                    {s.auto && <Pill tone="warn">Automatisch</Pill>}
                  </div>
                  <div className="retro-save-meta">
                    <span><Clock size={12} /> {formatDate(s.createdAt)}</span>
                    {s.kind === 'files' && <span>{formatBytes(s.sizeBytes)}</span>}
                    {s.tag && <span>Tag: <code>{s.tag}</code></span>}
                    {s.androidName && <span>Snapshot: <code>{s.androidName}</code></span>}
                    {profile && <span>Profil: {profile.name}</span>}
                    {s.note && <span>{s.note}</span>}
                  </div>
                  {s.kind === 'files' && s.targetPath && <div className="retro-save-path"><code>{s.targetPath}</code></div>}
                </div>
                <div className="retro-save-actions">
                  <button
                    type="button"
                    className="retro-btn primary sm"
                    disabled={!!blocker || !!busy}
                    title={blocker || 'Sicherung wiederherstellen'}
                    onClick={() => setRestoreTarget(s)}
                  >
                    <RotateCcw size={13} /> Wiederherstellen
                  </button>
                  <button type="button" className="retro-btn danger sm" disabled={!!busy} onClick={() => setDeleteTarget(s)}>
                    <Trash2 size={13} /> Löschen
                  </button>
                </div>
                {blocker && <div className="retro-save-blocker">{blocker}</div>}
              </Panel>
            );
          })}
        </div>
      )}

      {createOpen && (
        <Modal title="Spielstand-Sicherung erstellen" onClose={() => { if (!busy) setCreateOpen(false); }}>
          <p className="retro-hint-text">
            Ohne Quellenangabe wird der im Profil eingetragene Spielstand-Ordner relativ zum Arbeitsordner gesichert{activeProfile?.savePath ? <> (<code>{activeProfile.savePath}</code>)</> : ' (im Profil ist noch kein Spielstand-Ordner eingetragen)'}. Du kannst auch einen Ordner oder eine Datei ausdrücklich auswählen; der Pfad wird dann bestätigt.
          </p>
          <label className="retro-field">
            <span>Name der Sicherung (optional)</span>
            <input value={saveName} onChange={(e) => setSaveName(e.target.value)} placeholder="z. B. Vor Endgegner" maxLength={80} />
          </label>
          <label className="retro-field">
            <span>Quelle (Ordner oder Datei)</span>
            <input value={sourcePath} onChange={(e) => { setSourcePath(e.target.value); setPicked(false); }} placeholder="Leer lassen für Spielstand-Ordner aus dem Profil" />
          </label>
          <div className="retro-draft-actions">
            <button type="button" className="retro-btn sm" onClick={() => void pickSource('saveFolder')}><FolderOpen size={14} /> Ordner wählen …</button>
            <button type="button" className="retro-btn sm" onClick={() => void pickSource('file')}><FileText size={14} /> Datei wählen …</button>
            {sourcePath && <button type="button" className="retro-btn ghost sm" onClick={() => { setSourcePath(''); setPicked(false); }}><X size={13} /> Quelle zurücksetzen</button>}
          </div>
          {sourcePath && <div className="retro-hint-text">Ausgewählte Quelle: <code>{sourcePath}</code>{picked ? ' (ausdrücklich bestätigt)' : ''}</div>}
          <div className="retro-modal-actions">
            <button type="button" className="retro-btn ghost" disabled={!!busy} onClick={() => setCreateOpen(false)}>Abbrechen</button>
            <button type="button" className="retro-btn primary" disabled={!!busy} onClick={() => void createSave()}>{busy === 'create' ? 'Sichere …' : 'Sicherung erstellen'}</button>
          </div>
        </Modal>
      )}

      {restoreTarget && (
        <Modal title="Sicherung wiederherstellen?" onClose={() => { if (!busy) setRestoreTarget(null); }}>
          {restoreTarget.kind === 'files' && (
            <>
              <p>Die Dateien aus „{restoreTarget.name}“ werden an den Zielort <code>{restoreTarget.targetPath}</code> zurückgeschrieben und überschreiben dort den aktuellen Spielstand.</p>
              <Notice tone="info">Vorher wird der aktuelle Stand automatisch als Sicherung „Sicherung vor Wiederherstellung“ angelegt. Originaldateien außerhalb des Zielorts bleiben unberührt.</Notice>
            </>
          )}
          {restoreTarget.kind === 'qemu-snapshot' && (
            <>
              <p>Der QEMU-Snapshot <code>{restoreTarget.tag}</code> wird in den VM-Datenträger geladen. Die VM muss beendet sein.</p>
              <Notice tone="info">Vorher wird ein Sicherheits-Snapshot des aktuellen VM-Stands erstellt.</Notice>
            </>
          )}
          {restoreTarget.kind === 'android-snapshot' && (
            <>
              <p>Der AVD-Snapshot <code>{restoreTarget.androidName}</code> wird im laufenden Android-Emulator geladen.</p>
              <Notice tone="info">Vorher wird ein Sicherheits-Snapshot des aktuellen AVD-Stands erstellt.</Notice>
            </>
          )}
          <div className="retro-modal-actions">
            <button type="button" className="retro-btn ghost" disabled={!!busy} onClick={() => setRestoreTarget(null)}>Abbrechen</button>
            <button type="button" className="retro-btn primary" disabled={!!busy} onClick={() => void restore()}>{busy === 'restore' ? 'Stelle wieder her …' : 'Wiederherstellen'}</button>
          </div>
        </Modal>
      )}

      {deleteTarget && (
        <Modal title="Sicherung löschen?" onClose={() => { if (!busy) setDeleteTarget(null); }}>
          <p>„{deleteTarget.name}“ ({SAVE_KIND_LABELS[deleteTarget.kind] || deleteTarget.kind}) wird dauerhaft gelöscht. Spiele, Profile und Originaldateien sind nicht betroffen.</p>
          {deleteTarget.kind === 'android-snapshot' && !activeAndroidHere && (
            <Notice tone="warn">Die laufende Android-Sitzung ist nicht aktiv; der Eintrag wird entfernt, der Snapshot im AVD aber nicht gelöscht. Zum Löschen im AVD die Android-Sitzung dieses Spiels starten und hier löschen.</Notice>
          )}
          {deleteTarget.kind === 'qemu-snapshot' && <div className="retro-hint-text">Der Snapshot wird mit <code>qemu-img snapshot -d</code> aus dem qcow2-Datenträger entfernt, sofern QEMU installiert ist.</div>}
          <div className="retro-modal-actions">
            <button type="button" className="retro-btn ghost" disabled={!!busy} onClick={() => setDeleteTarget(null)}>Abbrechen</button>
            <button type="button" className="retro-btn danger" disabled={!!busy} onClick={() => void removeSave()}>{busy === 'delete' ? 'Lösche …' : 'Endgültig löschen'}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ---------------------------- Dateien & Screenshots ---------------------------- */

function ScreenshotThumb({ gameId, shot, onOpen, onDelete }: { gameId: string; shot: RetroScreenshot; onOpen: (dataUrl: string) => void; onDelete: () => void }) {
  const [dataUrl, setDataUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    api.screenshotData(gameId, shot.id).then((r) => {
      if (!alive) return;
      if (r.ok && r.dataUrl) setDataUrl(r.dataUrl);
      else setError(r.error || 'Bild nicht lesbar');
    }).catch((e) => { if (alive) setError(String((e as Error).message || e)); });
    return () => { alive = false; };
  }, [gameId, shot.id]);

  return (
    <div className="retro-shot-card">
      <button type="button" className="retro-shot-thumb" onClick={() => dataUrl && onOpen(dataUrl)} disabled={!dataUrl} title={dataUrl ? 'Screenshot vergrößert ansehen' : error || 'Lade …'}>
        {dataUrl ? <img src={dataUrl} alt={shot.name} /> : <span>{error || 'Lade …'}</span>}
      </button>
      <div className="retro-shot-meta">
        <strong>{shot.name}</strong>
        <small>{formatDate(shot.createdAt)} · {shot.method} · {formatBytes(shot.sizeBytes)}</small>
      </div>
      <button type="button" className="retro-btn danger sm" onClick={onDelete}><Trash2 size={12} /> Löschen</button>
    </div>
  );
}

function FilesTab({
  game,
  runningThisGame,
  onLibrary,
  notify,
}: {
  game: RetroGame;
  runningThisGame: boolean;
  onLibrary: (lib: RetroLibrary) => void;
  notify: (tone: 'ok' | 'err' | 'info', text: string) => void;
}) {
  const [preview, setPreview] = useState<string>('');
  const [shotToDelete, setShotToDelete] = useState<RetroScreenshot | null>(null);
  const [busy, setBusy] = useState('');
  const [shotsBusy, setShotsBusy] = useState(false);
  const det = game.detection;

  async function takeScreenshot() {
    setShotsBusy(true);
    try {
      const r = await api.sessionScreenshot();
      if (r.ok && r.library) {
        onLibrary(r.library);
        notify('ok', `Screenshot aufgenommen (${r.method || 'Bild'}).`);
      } else notify('err', r.error || 'Screenshot fehlgeschlagen.');
    } finally {
      setShotsBusy(false);
    }
  }

  async function deleteShot() {
    if (!shotToDelete) return;
    setBusy('shot');
    try {
      const r = await api.screenshotDelete(game.id, shotToDelete.id);
      if (r.ok && r.library) {
        onLibrary(r.library);
        notify('ok', 'Screenshot gelöscht.');
      } else notify('err', r.error || 'Löschen fehlgeschlagen.');
      setShotToDelete(null);
    } finally {
      setBusy('');
    }
  }

  async function openFolder(kind: 'work' | 'managed' | 'vm' | 'saves' | 'source') {
    const r = await api.gameOpenFolder(game.id, kind);
    if (!r.ok) notify('err', r.error || 'Ordner konnte nicht geöffnet werden.');
  }

  return (
    <div className="retro-detail-col">
      <Panel title="Spielstände & Screenshots" hint="Screenshots werden aus dem Emulatorfenster, per adb oder QMP erzeugt">
        <div className="retro-draft-actions">
          <button type="button" className="retro-btn primary sm" disabled={!runningThisGame || shotsBusy} onClick={() => void takeScreenshot()} title={runningThisGame ? 'Screenshot der laufenden Sitzung aufnehmen' : 'Nur während einer laufenden Sitzung dieses Spiels möglich'}>
            <Camera size={14} /> {shotsBusy ? 'Aufnahme …' : 'Screenshot aufnehmen'}
          </button>
          <button type="button" className="retro-btn sm" onClick={() => void openFolder('managed')}><FolderOpen size={14} /> Spielordner öffnen</button>
          <button type="button" className="retro-btn sm" onClick={() => void openFolder('saves')}><Save size={14} /> Sicherungsordner öffnen</button>
        </div>
        {!runningThisGame && <div className="retro-hint-text">Screenshots können nur während einer laufenden Sitzung dieses Spiels aufgenommen werden. In der Sitzungsleiste gibt es zusätzlich die Schaltfläche „Screenshot“.</div>}
        {game.screenshots.length === 0 ? (
          <EmptyState title="Noch keine Screenshots" text="Starte das Spiel und nutze „Screenshot“ in der Sitzungsleiste oder hier auf der Seite." />
        ) : (
          <div className="retro-shot-grid">
            {game.screenshots.map((shot) => (
              <ScreenshotThumb key={shot.id} gameId={game.id} shot={shot} onOpen={(dataUrl) => setPreview(dataUrl)} onDelete={() => setShotToDelete(shot)} />
            ))}
          </div>
        )}
      </Panel>

      <Panel title="Dateien" hint="Original unverändert · Arbeitskopie im NeroRetro-Datenordner">
        <dl className="retro-detect-dl">
          <dt>Original</dt>
          <dd className="retro-break"><code>{game.sourcePath || '–'}</code></dd>
          <dt>Arbeitsordner</dt>
          <dd className="retro-break"><code>{game.workDir}</code></dd>
          {game.apkPath && (<><dt>APK-Kopie</dt><dd className="retro-break"><code>{game.apkPath}</code></dd></>)}
          <dt>Startdatei</dt>
          <dd>{game.executable || '–'}</dd>
          {det?.entryCandidates && det.entryCandidates.length > 0 && (<><dt>Startkandidaten</dt><dd>{game.entryCandidates.join(', ')}</dd></>)}
          <dt>Quelltyp / Größe</dt>
          <dd>{game.sourceType} · {formatBytes(game.sizeBytes)}</dd>
          {game.mediaFiles.length > 0 && (<><dt>Medien</dt><dd className="retro-break">{game.mediaFiles.map((m) => `${m.name}${m.role ? ` (${m.role})` : ''}`).join(' · ')}</dd></>)}
          {det?.apk && (<><dt>APK</dt><dd>{det.apk.packageName || 'unbekannt'} {det.apk.versionName ? `v${det.apk.versionName}` : ''} · ABIs {det.apk.abis.join(', ') || 'keine nativen'}</dd></>)}
        </dl>
        <div className="retro-draft-actions">
          <button type="button" className="retro-btn sm" onClick={() => void openFolder('work')}><FolderOpen size={14} /> Arbeitsordner</button>
          <button type="button" className="retro-btn sm" onClick={() => void openFolder('managed')}><FolderOpen size={14} /> Spielordner</button>
          <button type="button" className="retro-btn sm" onClick={() => void openFolder('vm')}><HardDrive size={14} /> VM-Ordner</button>
          <button type="button" className="retro-btn sm" onClick={() => void openFolder('source')}><FileText size={14} /> Original anzeigen</button>
        </div>
        <div className="retro-hint-text"><Info size={12} /> NeroRetro ändert oder löscht die Originaldatei nicht. Neue Dateien entstehen ausschließlich unter %APPDATA%\NeroEcosystem\NeroRetro.</div>
      </Panel>

      {preview && (
        <Modal title="Screenshot" onClose={() => setPreview('')} wide>
          <img src={preview} alt="Screenshot in voller Größe" className="retro-shot-full" />
        </Modal>
      )}

      {shotToDelete && (
        <Modal title="Screenshot löschen?" onClose={() => { if (!busy) setShotToDelete(null); }}>
          <p>„{shotToDelete.name}“ wird dauerhaft aus dem Screenshot-Ordner gelöscht.</p>
          <div className="retro-modal-actions">
            <button type="button" className="retro-btn ghost" disabled={!!busy} onClick={() => setShotToDelete(null)}>Abbrechen</button>
            <button type="button" className="retro-btn danger" disabled={!!busy} onClick={() => void deleteShot()}>{busy === 'shot' ? 'Lösche …' : 'Screenshot löschen'}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ------------------------------- Eingabe & Controller ------------------------------- */

interface PadInfo {
  index: number;
  id: string;
  mapping: string;
  connected: boolean;
}

function readGamepads(): PadInfo[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return [];
  return Array.from(navigator.getGamepads())
    .filter((p): p is Gamepad => !!p)
    .map((p) => ({ index: p.index, id: p.id, mapping: p.mapping, connected: p.connected }));
}

function InputTab({
  game,
  runningThisGame,
  onLibrary,
  notify,
}: {
  game: RetroGame;
  runningThisGame: boolean;
  onLibrary: (lib: RetroLibrary) => void;
  notify: (tone: 'ok' | 'err' | 'info', text: string) => void;
}) {
  const [input, setInput] = useState<GameInput>(() => inputFromGame(game));
  const [pads, setPads] = useState<PadInfo[]>(() => readGamepads());
  const [busy, setBusy] = useState('');
  useEffect(() => { setInput(inputFromGame(game)); }, [game.id]);
  useEffect(() => {
    const update = () => setPads(readGamepads());
    update();
    window.addEventListener('gamepadconnected', update);
    window.addEventListener('gamepaddisconnected', update);
    return () => {
      window.removeEventListener('gamepadconnected', update);
      window.removeEventListener('gamepaddisconnected', update);
    };
  }, []);

  async function saveInput() {
    setBusy('save');
    try {
      const r = await api.gameUpdate(game.id, { input });
      if (r.ok && r.library) {
        onLibrary(r.library);
        notify('ok', 'Eingabe- und Tastenbelegung gespeichert.');
      } else notify('err', r.error || 'Speichern fehlgeschlagen.');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="retro-detail-grid">
      <div className="retro-detail-col">
        <Panel title="Eingabe" hint="Pro Spiel gespeichert">
          <label className="retro-field">
            <span>Bevorzugter Eingabemodus</span>
            <select value={input.mode} onChange={(e) => setInput((v) => ({ ...v, mode: e.target.value as GameInput['mode'] }))}>
              <option value="keyboard-mouse">Tastatur & Maus</option>
              <option value="gamepad">Gamepad / Controller</option>
              <option value="touch">Touch-Emulation (Maus als Finger)</option>
            </select>
          </label>
          <label className="retro-field">
            <span>Bevorzugter Controller</span>
            <select value={input.controllerIndex} onChange={(e) => setInput((v) => ({ ...v, controllerIndex: Number(e.target.value) }))}>
              {pads.length === 0 && <option value={input.controllerIndex}>Kein Controller verbunden</option>}
              {pads.map((p) => <option key={p.index} value={p.index}>#{p.index}: {p.id}{p.mapping === 'standard' ? ' (Standard-Mapping)' : ''}</option>)}
            </select>
          </label>
          <div className="retro-check-row">
            <button type="button" className="retro-btn sm" onClick={() => setPads(readGamepads())}><RotateCcw size={13} /> Controller neu suchen</button>
            <Pill tone={pads.length ? 'ok' : 'warn'}>{pads.length} Controller erkannt</Pill>
          </div>
          <Notice tone="info">
            <Info size={14} /> Xbox-, PlayStation- und generische XInput-/DirectInput-Controller werden vom Windows-System und dem Emulator gelesen. NeroRetro reicht Tastatur-/Gamepad-Eingaben über das fokussierte Emulatorfenster durch (Gamepad-Standard: XInput). Die <strong>individuelle Tastenbelegung im Emulator</strong> (z. B. DOSBox-Keymapper, 86Box-Eingabegeräte, Android-Touch-Tasten) wird nicht von NeroRetro ersetzt – sie bleibt im Emulator bzw. Spiel. Die Hotkeys unten sind NeroRetro-Metadaten für deine Belegung; die Sitzungsleiste und das Emulatorfenster bieten die zugehörigen Funktionen direkt an.
          </Notice>
        </Panel>

        <Panel title="Hotkeys (Dokumentation pro Spiel)" hint="Gespeichert und im Fehlerbericht exportiert">
          <div className="retro-field-row">
            <label className="retro-field"><span>Vollbild umschalten</span><input value={input.hotkeys.fullscreen} onChange={(e) => setInput((v) => ({ ...v, hotkeys: { ...v.hotkeys, fullscreen: e.target.value } }))} /></label>
            <label className="retro-field"><span>Screenshot</span><input value={input.hotkeys.screenshot} onChange={(e) => setInput((v) => ({ ...v, hotkeys: { ...v.hotkeys, screenshot: e.target.value } }))} /></label>
          </div>
          <div className="retro-field-row">
            <label className="retro-field"><span>Zurück zu NeroRetro</span><input value={input.hotkeys.back} onChange={(e) => setInput((v) => ({ ...v, hotkeys: { ...v.hotkeys, back: e.target.value } }))} /></label>
            <label className="retro-field"><span>Emulator beenden</span><input value={input.hotkeys.quit} onChange={(e) => setInput((v) => ({ ...v, hotkeys: { ...v.hotkeys, quit: e.target.value } }))} /></label>
          </div>
          <div className="retro-hint-text">
            <KeyRound size={12} /> Diese Angaben werden pro Spiel gespeichert und in Diagnoseberichten angezeigt. Die Schaltflächen in der Sitzungsleiste (Vollbild, Screenshot, Zu NeroRetro, Beenden) funktionieren unabhängig von Tastenkürzeln, da globale Tastatur-Hooks in dieser Version nicht eingerichtet werden.
          </div>
          <div className="retro-draft-actions">
            <button type="button" className="retro-btn primary sm" disabled={!!busy} onClick={() => void saveInput()}><Save size={14} /> {busy === 'save' ? 'Speichere …' : 'Eingabe speichern'}</button>
          </div>
          {runningThisGame && <div className="retro-hint-text">Eine Sitzung läuft: Eingaben wirken im fokussierten Emulatorfenster; Änderungen hier gelten ab dem nächsten Start.</div>}
        </Panel>
      </div>

      <div className="retro-detail-col">
        <Panel title="Unterstützte Geräte" hint="Ehrlicher Umfang">
          <div className="retro-table-wrap">
            <table className="retro-table">
              <thead><tr><th>Gerät</th><th>Status</th><th>Hinweis</th></tr></thead>
              <tbody>
                <tr><td>Tastatur & Maus</td><td><Pill tone="ok">unterstützt</Pill></td><td>Im Emulatorfenster; Android: Maus als Touch (Klick/Ziehen), Tastatur als Texteingabe.</td></tr>
                <tr><td>Xbox-Controller</td><td><Pill tone="ok">unterstützt</Pill></td><td>XInput unter Windows; im Emulator als Gamepad/Joystick wählbar, sofern der Emulator dies anbietet.</td></tr>
                <tr><td>PlayStation-Controller</td><td><Pill tone="warn">treiberabhängig</Pill></td><td>Erfordert einen Windows-Treiber (z. B. DS4Windows/DualSense-Treiber), damit Windows ihn als Gamepad bereitstellt.</td></tr>
                <tr><td>Generische Gamepads</td><td><Pill tone="ok">unterstützt</Pill></td><td>XInput oder DirectInput; Erkennung über die Gamepad-Schnittstelle des Browsers/Electron.</td></tr>
                <tr><td>Virtuelle Touch-Eingabe (Android)</td><td><Pill tone="ok">unterstützt</Pill></td><td>Mausklick und Ziehen im Android-Emulatorfenster; Bildschirmtastatur über die Emulator-Werkzeuge.</td></tr>
                <tr><td>Individuelle Tastenbelegung im Emulator</td><td><Pill tone="warn">nicht integriert</Pill></td><td>NeroRetro speichert nur den bevorzugten Controller und Hotkey-Notizen; die Emulator-interne Belegung bleibt im Emulator.</td></tr>
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
}

/* ---------------------------------- Kompatibilität ---------------------------------- */

function CompatTab({
  game,
  library,
  onLibrary,
  notify,
}: {
  game: RetroGame;
  library: RetroLibrary;
  onLibrary: (lib: RetroLibrary) => void;
  notify: (tone: 'ok' | 'err' | 'info', text: string) => void;
}) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const items = (library.compat || []).filter((c) => c.gameId === game.id).sort((a, b) => b.createdAt - a.createdAt);

  function exportReport() {
    exportGamingJson(`neroretro-fehlerbericht-${game.id}`, {
      schema: 'nero-retro-error-report-1',
      generatedAt: new Date().toISOString(),
      game: {
        id: game.id, name: game.name, platform: game.platform, sourcePath: game.sourcePath,
        detection: game.detection, profiles: game.profiles, activeProfileId: game.activeProfileId,
        input: game.input, lastSession: game.lastSession || null,
      },
      entries: items,
    });
    notify('ok', 'Fehlerbericht als JSON exportiert.');
  }

  async function clear() {
    setBusy(true);
    try {
      const r = await api.compatClear(game.id);
      if (r.library) onLibrary(r.library);
      notify('ok', 'Kompatibilitätseinträge dieses Spiels geleert.');
      setConfirmClear(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="retro-detail-col">
      <Panel
        title="Kompatibilität dieses Spiels"
        hint="Erfolge, Fehlversuche, Emulatorversionen und Änderungen"
        actions={(
          <>
            <button type="button" className="retro-btn sm" onClick={exportReport}><Download size={14} /> Fehlerbericht exportieren</button>
            <button type="button" className="retro-btn danger sm" disabled={items.length === 0 || busy} onClick={() => setConfirmClear(true)}><Trash2 size={14} /> Einträge leeren</button>
          </>
        )}
      >
        {items.length === 0 ? (
          <EmptyState title="Noch keine Kompatibilitätseinträge" text="Startversuche und Sitzungen dieses Spiels werden hier automatisch protokolliert." />
        ) : (
          <div className="retro-compat-list">
            {items.map((e) => (
              <div key={e.id} className="retro-compat-item">
                <div className="retro-compat-title">
                  <Pill tone={e.result === 'verified' ? 'ok' : e.result === 'failed' ? 'err' : 'warn'}>{resultLabel(e.result)}</Pill>
                  <span>{formatDate(e.createdAt)} · {EMULATOR_LABELS[e.emulator] || e.emulator}{e.emulatorVersion ? ` ${e.emulatorVersion}` : ''} · Profil „{e.profileName}“</span>
                </div>
                <dl className="retro-detect-dl">
                  <dt>Code</dt><dd><code>{e.code}</code></dd>
                  <dt>Details</dt><dd>{e.detail}</dd>
                  {e.changes.length > 0 && (<><dt>Änderungen</dt><dd>{e.changes.join(' · ')}</dd></>)}
                </dl>
                {e.suggestions.length > 0 && (
                  <div className="retro-suggestion-box">
                    <strong>Alternativen</strong>
                    <ul>{e.suggestions.map((s, i) => <li key={i}>{s}</li>)}</ul>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Panel>

      {confirmClear && (
        <Modal title="Kompatibilitätseinträge dieses Spiels leeren?" onClose={() => setConfirmClear(false)}>
          <p>Die Fehlerberichte und Kompatibilitätseinträge dieses Spiels werden dauerhaft entfernt. Profil, Spielstände und Originaldateien bleiben erhalten.</p>
          <div className="retro-modal-actions">
            <button type="button" className="retro-btn ghost" onClick={() => setConfirmClear(false)} disabled={busy}>Abbrechen</button>
            <button type="button" className="retro-btn danger" onClick={() => void clear()} disabled={busy}>{busy ? 'Leere …' : 'Endgültig leeren'}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
