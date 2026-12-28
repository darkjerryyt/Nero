import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Check,
  Clock,
  Database,
  Download,
  FileText,
  FileWarning,
  FolderOpen,
  FolderSearch,
  HardDrive,
  History,
  Info,
  ListFilter,
  Play,
  RefreshCw,
  ScrollText,
  Search,
  Settings as SettingsIcon,
  Shield,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { createLogger, formatBytes } from '@nero/platform';
import {
  collectGamingDiagnostics,
  downloadTextFile,
  exportGamingJson,
  formatLocalTime,
  gamingInvoke,
  importGamingJson,
  loadJsonSetting,
  Modal,
  Notice,
  PageHead,
  Panel,
  Pill,
  publishGamingState,
  saveJsonSetting,
  useGamingPrefs,
  GamingShell,
  MetricCard,
  EmptyState,
} from '@nero/gaming';

const log = createLogger('nerostorage');

interface Drive {
  id: string;
  label: string;
  fileSystem: string;
  driveType: number;
  total: number;
  free: number;
}

interface Defaults {
  homeDir: string;
  downloadsDir: string;
  localAppData: string;
  tempDir: string;
  docsDir: string;
  drives: string[];
}

type Category = 'shader-cache' | 'cache' | 'downloads' | 'installers' | 'temp' | 'logs';

interface Candidate {
  path: string;
  size: number;
  mtimeMs: number;
  category: Category;
  reason: string;
  safe: boolean;
  topFolder: string;
}

interface ScanResult {
  root: string;
  roots: string[];
  startedAt: number;
  finishedAt: number;
  durationMs: number;
  scannedFiles: number;
  scannedBytes: number;
  scannedDirs: number;
  skippedDirs: number;
  topFolders: { name: string; bytes: number; files: number }[];
  largestFiles: { path: string; size: number; mtimeMs: number; topFolder: string }[];
  candidates: Candidate[];
  categories: Partial<Record<Category, { count: number; bytes: number }>>;
  truncated: boolean;
  truncatedReason: string | null;
  cancelled: boolean;
  errors: string[];
}

interface ScanStatus {
  running: boolean;
  state: 'idle' | 'running' | 'done' | 'cancelled' | 'error';
  root: string | null;
  currentPath: string;
  scannedFiles: number;
  scannedBytes: number;
  scannedDirs: number;
  startedAt: number | null;
  finishedAt: number | null;
  error: string | null;
  result: ScanResult | null;
}

interface PreviewItem {
  path: string;
  size: number;
  allowed: boolean;
  reason: string;
}

interface PreviewResult {
  ok: boolean;
  error?: string;
  items: PreviewItem[];
  totalAllowed: number;
  allowedCount: number;
  deniedCount: number;
}

interface DeleteResult {
  ok: boolean;
  error?: string;
  movedCount: number;
  failedCount: number;
  movedBytes: number;
  results: { path: string; ok: boolean; error?: string; size: number }[];
}

interface HistoryEntry {
  at: number;
  path: string;
  size: number;
  action: string;
}

interface SettingsState {
  root: string;
  exclusions: string[];
  oldDays: number;
  minLargeBytes: number;
}

const SETTINGS_KEY = 'nerostorage:settings';
const DEFAULTS: SettingsState = { root: '', exclusions: [], oldDays: 30, minLargeBytes: 100 * 1024 * 1024 };
const SECTION_IDS = ['drives', 'analysis', 'cleanup', 'reports', 'settings'] as const;
type SectionId = (typeof SECTION_IDS)[number];

const CATEGORIES: Category[] = ['shader-cache', 'cache', 'downloads', 'installers', 'temp', 'logs'];

function catTone(c: Category): 'default' | 'ok' | 'warn' | 'err' | 'accent' {
  if (c === 'shader-cache' || c === 'cache') return 'accent';
  if (c === 'installers') return 'warn';
  if (c === 'downloads') return 'warn';
  return 'default';
}

function reasonText(reason: string, t: (de: string, en: string) => string): string {
  if (reason.startsWith('ext:')) return `${t('Endung', 'extension')} ${reason.slice(4)}`;
  if (reason.startsWith('age:')) return `${t('Alter', 'age')} ${reason.slice(4)}`;
  if (reason === 'cache-folder') return t('Cache-Ordner', 'cache folder');
  if (reason === 'shader-cache') return t('Shader-Cache', 'shader cache');
  if (reason === 'not-in-allowlist') return t('Nicht in der geprüften Kandidatenliste', 'Not in the verified candidate list');
  if (reason === 'protected') return t('Geschützter Systempfad', 'Protected system path');
  if (reason === 'outside-roots') return t('Außerhalb des analysierten Ordners', 'Outside the scanned root');
  if (reason === 'symlink') return t('Verknüpfung wird nicht gelöscht', 'Link is not deleted');
  if (reason === 'not-a-file') return t('Keine Datei', 'Not a file');
  if (reason === 'missing') return t('Datei nicht mehr vorhanden', 'File no longer exists');
  if (reason === 'ok') return t('Geprüft', 'Verified');
  return reason;
}

export default function App() {
  const { lang, t, prefs, setLang, setTheme } = useGamingPrefs();
  const [section, setSection] = useState<SectionId>('drives');
  const [drives, setDrives] = useState<Drive[]>([]);
  const [drivesSource, setDrivesSource] = useState('');
  const [drivesLoading, setDrivesLoading] = useState(false);
  const [defaults, setDefaults] = useState<Defaults | null>(null);
  const [settings, setSettings] = useState<SettingsState>(DEFAULTS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [status, setStatus] = useState<ScanStatus | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [deleted, setDeleted] = useState<Set<string>>(new Set());
  const [category, setCategory] = useState<'all' | Category>('all');
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [deleteResult, setDeleteResult] = useState<DeleteResult | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'info' | 'warn' | 'err' | 'ok'; text: string } | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<{ exclusionsText: string; oldDays: string; minLargeMB: string }>({
    exclusionsText: '',
    oldDays: '30',
    minLargeMB: '100',
  });
  const lastFinishedRef = useRef<number | null>(null);
  const rootRef = useRef('');
  rootRef.current = settings.root;

  const flash = useCallback((tone: 'info' | 'warn' | 'err' | 'ok', text: string) => {
    setNotice({ tone, text });
  }, []);

  const applyStatus = useCallback(
    (s: ScanStatus) => {
      setStatus(s);
      if (s.state === 'done' && s.result && s.finishedAt && lastFinishedRef.current !== s.finishedAt) {
        lastFinishedRef.current = s.finishedAt;
        const r = s.result;
        log.info(`Analyse abgeschlossen: ${r.root}`, { files: r.scannedFiles, bytes: r.scannedBytes, candidates: r.candidates.length });
        void publishGamingState({
          lastScan: {
            at: r.finishedAt,
            root: r.root,
            scannedBytes: r.scannedBytes,
            scannedFiles: r.scannedFiles,
            candidates: r.candidates.length,
            truncated: r.truncated,
          },
        });
        if (!r.truncated && !r.cancelled) flash('ok', t('Analyse abgeschlossen.', 'Scan completed.'));
      }
      if (s.state === 'cancelled' && s.finishedAt && lastFinishedRef.current !== s.finishedAt) {
        lastFinishedRef.current = s.finishedAt;
        flash('warn', t('Analyse wurde abgebrochen. Die bisherigen Teilergebnisse sind sichtbar.', 'Scan was cancelled. Partial results are shown.'));
      }
      if (s.state === 'error' && s.error) flash('err', s.error);
    },
    [flash, t],
  );

  const refreshStatus = useCallback(async () => {
    try {
      const s = await gamingInvoke<ScanStatus>('nero:gaming:storage-scan-status');
      applyStatus(s);
    } catch (e) {
      log.warn('Scanstatus nicht lesbar', e);
    }
  }, [applyStatus]);

  const loadDrives = useCallback(async () => {
    setDrivesLoading(true);
    try {
      const res = await gamingInvoke<{ ok: boolean; source: string; drives: Drive[] }>('nero:gaming:storage-drives');
      setDrives(res.drives || []);
      setDrivesSource(res.source || '');
    } catch (e) {
      log.error('Laufwerke konnten nicht gelesen werden', e);
      flash('err', t('Laufwerke konnten nicht gelesen werden.', 'Could not read drives.'));
    } finally {
      setDrivesLoading(false);
    }
  }, [flash, t]);

  const loadHistory = useCallback(async () => {
    try {
      const hist = await gamingInvoke<HistoryEntry[]>('nero:gaming:storage-history');
      setHistory(Array.isArray(hist) ? hist : []);
    } catch {
      setHistory([]);
    }
  }, []);

  useEffect(() => {
    void loadDrives();
    void loadHistory();
    void gamingInvoke<Defaults>('nero:gaming:storage-defaults')
      .then((d) => {
        setDefaults(d);
        setSettings((prev) => ({ ...prev, root: prev.root || d.homeDir }));
      })
      .catch(() => undefined);
    void loadJsonSetting<SettingsState>(SETTINGS_KEY, DEFAULTS).then((saved) => {
      const merged = { ...DEFAULTS, ...saved, exclusions: Array.isArray(saved?.exclusions) ? saved.exclusions : [] };
      setSettings((prev) => ({ ...merged, root: prev.root || merged.root || '' }));
      setSettingsDraft({
        exclusionsText: merged.exclusions.join('\n'),
        oldDays: String(merged.oldDays),
        minLargeMB: String(Math.round(merged.minLargeBytes / (1024 * 1024))),
      });
      setSettingsLoaded(true);
    });
    void refreshStatus();
  }, [loadDrives, loadHistory, refreshStatus]);

  // Root aus Defaults nachladen, falls Einstellungen zuerst geladen wurden
  useEffect(() => {
    if (defaults && !settings.root) setSettings((prev) => ({ ...prev, root: defaults.homeDir }));
  }, [defaults, settings.root]);

  // Fortschritt abfragen, solange die Analyse läuft
  useEffect(() => {
    if (!status?.running) return;
    const id = window.setInterval(() => {
      void refreshStatus();
    }, 350);
    return () => window.clearInterval(id);
  }, [status?.running, refreshStatus]);

  // Einstellungen speichern, sobald geladen und geändert
  async function saveSettings(next: SettingsState) {
    setSettings(next);
    await saveJsonSetting(SETTINGS_KEY, next);
  }

  async function startScan(rootOverride?: string) {
    const root = (rootOverride ?? settings.root).trim();
    if (!root) {
      flash('warn', t('Bitte einen Ordner oder ein Laufwerk auswählen.', 'Please choose a folder or drive.'));
      return;
    }
    setNotice(null);
    setPreview(null);
    setDeleteResult(null);
    setDeleted(new Set());
    setSelected([]);
    setBusy('scan');
    try {
      const res = await gamingInvoke<{ ok: boolean; error?: string; root?: string }>('nero:gaming:storage-scan-start', {
        root,
        exclusions: settings.exclusions,
        oldDays: settings.oldDays,
        minLargeBytes: settings.minLargeBytes,
      });
      if (!res.ok) {
        flash('err', res.error || t('Analyse konnte nicht gestartet werden.', 'Could not start scan.'));
        return;
      }
      if (rootOverride) setSettings((prev) => ({ ...prev, root }));
      setSection('analysis');
      await refreshStatus();
      // Polling startet, sobald running true ist
      window.setTimeout(() => void refreshStatus(), 250);
    } catch (e) {
      log.error('Analyse konnte nicht gestartet werden', e);
      flash('err', String((e as Error).message || e));
    } finally {
      setBusy(null);
    }
  }

  async function cancelScan() {
    setBusy('cancel');
    try {
      const res = await gamingInvoke<{ ok: boolean; error?: string }>('nero:gaming:storage-scan-cancel');
      if (!res.ok) flash('warn', res.error || t('Abbruch nicht möglich.', 'Cancel not possible.'));
      await refreshStatus();
    } finally {
      setBusy(null);
    }
  }

  const result = status?.result || null;
  const visibleCandidates = useMemo(() => {
    if (!result) return [];
    const q = query.trim().toLowerCase();
    return result.candidates.filter((c) => {
      if (deleted.has(c.path)) return false;
      if (category !== 'all' && c.category !== category) return false;
      if (q && !c.path.toLowerCase().includes(q) && !c.category.includes(q)) return false;
      return true;
    });
  }, [result, deleted, category, query]);

  const selectedCandidates = useMemo(() => {
    if (!result) return [];
    const set = new Set(selected);
    return result.candidates.filter((c) => set.has(c.path) && !deleted.has(c.path));
  }, [result, selected, deleted]);

  const selectedBytes = useMemo(() => selectedCandidates.reduce((a, b) => a + b.size, 0), [selectedCandidates]);

  function toggleSelected(p: string) {
    setSelected((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  }

  function selectVisible() {
    setSelected((prev) => {
      const set = new Set(prev);
      for (const c of visibleCandidates) set.add(c.path);
      return Array.from(set);
    });
  }

  async function openPreview(paths: string[]) {
    if (!paths.length) {
      flash('warn', t('Keine Dateien ausgewählt.', 'No files selected.'));
      return;
    }
    setBusy('preview');
    setNotice(null);
    try {
      const res = await gamingInvoke<PreviewResult>('nero:gaming:storage-preview-delete', { paths });
      if (!res.ok) {
        flash('err', res.error || t('Vorschau fehlgeschlagen.', 'Preview failed.'));
        return;
      }
      setPreview(res);
    } catch (e) {
      flash('err', String((e as Error).message || e));
    } finally {
      setBusy(null);
    }
  }

  async function confirmDelete() {
    const allowedPaths = (preview?.items || []).filter((i) => i.allowed).map((i) => i.path);
    if (!allowedPaths.length) return;
    setBusy('delete');
    try {
      const res = await gamingInvoke<DeleteResult>('nero:gaming:storage-delete', { paths: allowedPaths, confirm: true });
      setPreview(null);
      setDeleteResult(res);
      const moved = new Set((res.results || []).filter((r) => r.ok).map((r) => r.path));
      if (moved.size) {
        setDeleted((prev) => new Set([...prev, ...moved]));
        setSelected((prev) => prev.filter((p) => !moved.has(p)));
        flash('ok', `${res.movedCount} ${t('Datei(en) in den Windows-Papierkorb verschoben.', 'file(s) moved to the Windows Recycle Bin.')}`);
        log.info('Dateien in Papierkorb verschoben', { moved: res.movedCount, bytes: res.movedBytes });
      }
      if (res.failedCount > 0) {
        flash('warn', `${res.failedCount} ${t('Datei(en) konnten nicht verschoben werden.', 'file(s) could not be moved.')}`);
      }
      await loadHistory();
    } catch (e) {
      flash('err', String((e as Error).message || e));
    } finally {
      setBusy(null);
    }
  }

  async function reveal(p: string, action: 'reveal' | 'open' = 'reveal') {
    const res = await gamingInvoke<{ ok: boolean; error?: string }>('nero:gaming:storage-open-path', { path: p, action });
    if (!res?.ok) flash('warn', res?.error || t('Pfad konnte nicht geöffnet werden.', 'Could not open path.'));
  }

  async function pickFolder() {
    try {
      const picked = await gamingInvoke<{ path: string; name: string } | null>('nero:gaming:pick-folder', {
        title: t('Ordner für die Analyse wählen', 'Choose folder to scan'),
      });
      if (picked?.path) setSettings((prev) => ({ ...prev, root: picked.path }));
    } catch (e) {
      flash('warn', String((e as Error).message || e));
    }
  }

  async function exportReport(kind: 'json' | 'csv' | 'diagnostics') {
    setBusy(kind);
    try {
      if (kind === 'json') {
        if (!result) return flash('warn', t('Noch kein Analyseergebnis vorhanden.', 'No scan result yet.'));
        const saved = await exportGamingJson(`NeroStorage-Bericht-${new Date().toISOString().slice(0, 10)}`, {
          schema: 'nerostorage-report-1',
          generatedAt: new Date().toISOString(),
          settings,
          result: { ...result, candidates: result.candidates.filter((c) => !deleted.has(c.path)) },
        });
        if (!saved.cancelled) flash('ok', t('Bericht gespeichert.', 'Report saved.'));
      } else if (kind === 'csv') {
        if (!result) return flash('warn', t('Noch kein Analyseergebnis vorhanden.', 'No scan result yet.'));
        const header = ['path', 'sizeBytes', 'modified', 'category', 'reason', 'safe'];
        const esc = (v: unknown) => {
          const s = String(v ?? '');
          return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        };
        const lines = [header.join(';')];
        for (const c of result.candidates.filter((x) => !deleted.has(x.path))) {
          lines.push(
            [c.path, c.size, c.mtimeMs ? new Date(c.mtimeMs).toISOString() : '', c.category, c.reason, c.safe ? 'yes' : 'no']
              .map(esc)
              .join(';'),
          );
        }
        const saved = await downloadTextFile(
          `NeroStorage-Kandidaten-${new Date().toISOString().slice(0, 10)}.csv`,
          '\uFEFF' + lines.join('\r\n') + '\r\n',
          'text/csv',
        );
        if (!saved.cancelled) flash('ok', t('CSV gespeichert.', 'CSV saved.'));
      } else {
        const diag = await collectGamingDiagnostics('nerostorage', 'NeroStorage', '1.1.0', lang, {
          settings,
          lastScan: result
            ? {
                root: result.root,
                scannedFiles: result.scannedFiles,
                scannedBytes: result.scannedBytes,
                candidates: result.candidates.length,
                truncated: result.truncated,
                durationMs: result.durationMs,
              }
            : null,
        });
        const saved = await exportGamingJson(`NeroStorage-Diagnose-${new Date().toISOString().slice(0, 10)}`, diag);
        if (!saved.cancelled) flash('ok', t('Diagnose gespeichert.', 'Diagnostics saved.'));
      }
    } catch (e) {
      log.error('Export fehlgeschlagen', e);
      flash('err', String((e as Error).message || e));
    } finally {
      setBusy(null);
    }
  }

  async function saveSettingsFromDraft() {
    const exclusions = settingsDraft.exclusionsText
      .split(/\r?\n|;/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 100);
    const oldDays = Math.max(1, Math.min(3650, parseInt(settingsDraft.oldDays, 10) || 30));
    const minMB = Math.max(1, Math.min(100000, parseInt(settingsDraft.minLargeMB, 10) || 100));
    const next = { ...settings, exclusions, oldDays, minLargeBytes: minMB * 1024 * 1024 };
    await saveSettings(next);
    setSettingsDraft({ exclusionsText: exclusions.join('\n'), oldDays: String(oldDays), minLargeMB: String(minMB) });
    flash('ok', t('Einstellungen gespeichert.', 'Settings saved.'));
  }

  async function exportSettings() {
    const saved = await exportGamingJson('NeroStorage-Einstellungen', { schema: 'nerostorage-settings-1', settings });
    if (!saved.cancelled) flash('ok', t('Einstellungen exportiert.', 'Settings exported.'));
  }

  async function importSettings() {
    try {
      const file = await importGamingJson<{ settings?: Partial<SettingsState> } | Partial<SettingsState>>();
      if (!file) return;
      const raw = (file.data && 'settings' in file.data && file.data.settings) || file.data;
      const exclusions = Array.isArray((raw as SettingsState).exclusions)
        ? (raw as SettingsState).exclusions.map(String).filter(Boolean).slice(0, 100)
        : settings.exclusions;
      const next: SettingsState = {
        ...settings,
        exclusions,
        oldDays: Math.max(1, Math.min(3650, Number((raw as SettingsState).oldDays) || settings.oldDays)),
        minLargeBytes: Math.max(
          1024 * 1024,
          Number((raw as SettingsState).minLargeBytes) || settings.minLargeBytes,
        ),
      };
      await saveSettings(next);
      setSettingsDraft({
        exclusionsText: next.exclusions.join('\n'),
        oldDays: String(next.oldDays),
        minLargeMB: String(Math.round(next.minLargeBytes / (1024 * 1024))),
      });
      flash('ok', `${t('Einstellungen importiert aus', 'Settings imported from')} ${file.name}`);
    } catch (e) {
      flash('err', t('Einstellungen konnten nicht importiert werden: ', 'Could not import settings: ') + String((e as Error).message || e));
    }
  }

  const sections = [
    { id: 'drives', label: t('Laufwerke', 'Drives'), icon: <HardDrive size={15} /> },
    { id: 'analysis', label: t('Analyse', 'Analysis'), icon: <FolderSearch size={15} />, badge: result?.candidates.length || undefined },
    { id: 'cleanup', label: t('Bereinigung', 'Cleanup'), icon: <Trash2 size={15} />, badge: selected.length || undefined },
    { id: 'reports', label: t('Berichte', 'Reports'), icon: <BarChart3 size={15} /> },
    { id: 'settings', label: t('Einstellungen', 'Settings'), icon: <SettingsIcon size={15} /> },
  ];

  return (
    <GamingShell
      appId="nerostorage"
      name="NeroStorage"
      subtitle={t('Speicheranalyse', 'Storage analysis')}
      version="1.1.0"
      lang={lang}
      theme={prefs.theme}
      onLang={setLang}
      onTheme={setTheme}
      sections={sections}
      active={section}
      onSection={(id) => setSection(id as SectionId)}
      headerRight={
        status?.running ? (
          <Pill tone="accent">
            <RefreshCw size={11} className="nr-spin" /> {t('Analyse läuft', 'Scan running')}
          </Pill>
        ) : (
          <button type="button" className="g-btn sm ghost" onClick={() => void loadDrives()} disabled={drivesLoading}>
            <RefreshCw size={12} /> {t('Laufwerke aktualisieren', 'Refresh drives')}
          </button>
        )
      }
    >
      {notice && (
        <Notice tone={notice.tone}>
          <span>{notice.text}</span>
          <button type="button" className="g-btn sm ghost nr-notice-close" onClick={() => setNotice(null)} aria-label={t('Schließen', 'Close')}>
            <X size={12} />
          </button>
        </Notice>
      )}

      {section === 'drives' && (
        <>
          <PageHead
            kicker="NERO GAMING · STORAGE"
            title={t('Laufwerke', 'Drives')}
            description={t(
              'Laufwerksübersicht mit echtem Belegungsstand. Wähle ein Laufwerk oder einen Ordner für die Analyse. Es wird nichts verändert.',
              'Drive overview with real usage. Choose a drive or folder to scan. Nothing is changed.',
            )}
            actions={
              <button type="button" className="g-btn ghost" onClick={() => void loadDrives()} disabled={drivesLoading}>
                <RefreshCw size={14} className={drivesLoading ? 'nr-spin' : ''} /> {t('Aktualisieren', 'Refresh')}
              </button>
            }
          />
          {drives.length === 0 ? (
            <Panel>
              <EmptyState
                title={drivesLoading ? t('Laufwerke werden gelesen …', 'Reading drives …') : t('Keine Laufwerke gefunden', 'No drives found')}
                text={drivesSource ? `${t('Quelle', 'Source')}: ${drivesSource}` : undefined}
              />
            </Panel>
          ) : (
            <div className="nr-drive-grid">
              {drives.map((d) => {
                const used = Math.max(0, d.total - d.free);
                const pct = d.total > 0 ? Math.min(100, (used / d.total) * 100) : 0;
                const tone = pct > 92 ? 'err' : pct > 80 ? 'warn' : '';
                return (
                  <article key={d.id} className="g-panel nr-drive-card">
                    <div className="nr-drive-head">
                      <span className="nr-drive-icon">
                        <HardDrive size={20} />
                      </span>
                      <div>
                        <h2>{d.id}{d.label ? ` · ${d.label}` : ''}</h2>
                        <span className="g-muted g-small">
                          {d.driveType === 2 ? t('Wechseldatenträger', 'Removable') : d.driveType === 4 ? t('Netzlaufwerk', 'Network drive') : t('Lokales Laufwerk', 'Local drive')}
                          {d.fileSystem ? ` · ${d.fileSystem}` : ''}
                        </span>
                      </div>
                    </div>
                    <div className="nr-drive-used">
                      <strong>{formatBytes(used)}</strong>
                      <span className="g-muted"> / {formatBytes(d.total)} {t('belegt', 'used')}</span>
                    </div>
                    <div className="g-bar">
                      <div className={`g-bar-fill ${tone}`} style={{ width: `${pct}%` }} />
                    </div>
                    <div className="g-row g-between nr-drive-foot">
                      <span className="g-small">
                        {t('Frei', 'Free')}: <strong>{formatBytes(d.free)}</strong> · {pct.toFixed(1)} % {t('belegt', 'used')}
                      </span>
                      <button
                        type="button"
                        className="g-btn primary sm"
                        onClick={() => {
                          const root = d.id.endsWith(':') ? `${d.id}\\` : d.id;
                          setSettings((prev) => ({ ...prev, root }));
                          setSection('analysis');
                        }}
                      >
                        <Play size={12} /> {t('Analysieren', 'Scan')}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          <Panel title={t('Schnellstart', 'Quick start')} hint={t('Beliebte Analyseziele', 'Common scan targets')}>
            <div className="g-row">
              {defaults && (
                <>
                  <button type="button" className="g-btn" onClick={() => void startScan(defaults.homeDir)} disabled={!!status?.running}>
                    <FolderOpen size={13} /> {t('Benutzerordner', 'User profile')} · {defaults.homeDir}
                  </button>
                  <button type="button" className="g-btn" onClick={() => void startScan(defaults.downloadsDir)} disabled={!!status?.running}>
                    <Download size={13} /> Downloads
                  </button>
                  <button type="button" className="g-btn" onClick={() => void startScan(defaults.tempDir)} disabled={!!status?.running}>
                    <FileWarning size={13} /> {t('Temp-Ordner', 'Temp folder')}
                  </button>
                </>
              )}
              <button type="button" className="g-btn ghost" onClick={() => setSection('analysis')}>
                <FolderSearch size={13} /> {t('Eigenen Ordner wählen', 'Choose custom folder')}
              </button>
            </div>
            <div className="g-notice tone-info nr-mt">
              <Shield size={15} />
              <span>
                {t(
                  'NeroStorage löscht nichts automatisch. Kandidaten werden zuerst geprüft und nur nach ausdrücklicher Bestätigung in den Windows-Papierkorb verschoben. Spielstände, Konfigurationen und Systemordner sind geschützt.',
                  'NeroStorage never deletes anything automatically. Candidates are verified first and only moved to the Windows Recycle Bin after explicit confirmation. Game saves, configurations and system folders are protected.',
                )}
              </span>
            </div>
          </Panel>
        </>
      )}

      {section === 'analysis' && (
        <>
          <PageHead
            kicker="NERO GAMING · STORAGE"
            title={t('Analyse', 'Analysis')}
            description={t(
              'Ordner rekursiv nach Größen, großen Dateien und sicheren Bereinigungskandidaten durchsuchen. Die Analyse ist rein lesend.',
              'Recursively scan folders for sizes, large files and safe cleanup candidates. The scan is read-only.',
            )}
            actions={
              status?.running ? (
                <button type="button" className="g-btn danger" onClick={() => void cancelScan()} disabled={busy === 'cancel'}>
                  <Square size={13} /> {t('Abbrechen', 'Cancel')}
                </button>
              ) : (
                <button type="button" className="g-btn primary" onClick={() => void startScan()} disabled={busy === 'scan'}>
                  {busy === 'scan' ? <RefreshCw size={13} className="nr-spin" /> : <Play size={13} />} {t('Analyse starten', 'Start scan')}
                </button>
              )
            }
          />
          <Panel title={t('Analyseziel', 'Scan target')} hint={t('Grenzen: Tiefe 8, max. 200.000 Einträge, 60 s Zeitlimit; Systemordner und Verknüpfungen werden übersprungen.', 'Limits: depth 8, max. 200,000 entries, 60 s time limit; system folders and links are skipped.')}>
            <div className="nr-root-row">
              <label className="g-label nr-grow">
                <span>{t('Ordner oder Laufwerk', 'Folder or drive')}</span>
                <input
                  className="g-input g-mono"
                  value={settings.root}
                  onChange={(e) => setSettings((prev) => ({ ...prev, root: e.target.value }))}
                  placeholder="C:\\Users\\…"
                  disabled={!!status?.running}
                />
              </label>
              <button type="button" className="g-btn" onClick={() => void pickFolder()} disabled={!!status?.running}>
                <FolderOpen size={13} /> {t('Ordner wählen', 'Browse')}
              </button>
            </div>
            <div className="g-row nr-mt">
              {defaults && (
                <>
                  <button type="button" className="g-btn sm ghost" onClick={() => setSettings((p) => ({ ...p, root: defaults.homeDir }))} disabled={!!status?.running}>
                    {t('Benutzerordner', 'User profile')}
                  </button>
                  <button type="button" className="g-btn sm ghost" onClick={() => setSettings((p) => ({ ...p, root: defaults.downloadsDir }))} disabled={!!status?.running}>
                    Downloads
                  </button>
                  <button type="button" className="g-btn sm ghost" onClick={() => setSettings((p) => ({ ...p, root: defaults.localAppData }))} disabled={!!status?.running}>
                    LocalAppData
                  </button>
                </>
              )}
              {drives.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  className="g-btn sm ghost"
                  onClick={() => setSettings((p) => ({ ...p, root: d.id.endsWith(':') ? `${d.id}\\` : d.id }))}
                  disabled={!!status?.running}
                >
                  {d.id}
                </button>
              ))}
            </div>
            <div className="nr-option-strip">
              <span><ListFilter size={12} /> {t('Alte Installer ab', 'Old installers from')} {settings.oldDays} {t('Tagen', 'days')}</span>
              <span><Database size={12} /> {t('Große Dateien ab', 'Large files from')} {formatBytes(settings.minLargeBytes)}</span>
              <span><Shield size={12} /> {settings.exclusions.length} {t('Ausschlüsse', 'exclusions')}</span>
            </div>
          </Panel>

          {status?.running && (
            <Panel title={t('Analyse läuft …', 'Scan running …')} hint={status.currentPath}>
              <div className="g-grid g-grid-3">
                <MetricCard label={t('Dateien', 'Files')} value={status.scannedFiles.toLocaleString('de-DE')} />
                <MetricCard label={t('Gelesen', 'Scanned')} value={formatBytes(status.scannedBytes)} tone="accent" />
                <MetricCard label={t('Ordner', 'Folders')} value={status.scannedDirs.toLocaleString('de-DE')} />
              </div>
              <div className="nr-progress nr-mt">
                <span />
              </div>
              <div className="g-small g-muted nr-mt">{t('Die Dauer hängt von Dateimenge und Laufwerk ab. Abbrechen ist jederzeit möglich.', 'Duration depends on file count and drive. You can cancel at any time.')}</div>
            </Panel>
          )}

          {result && !status?.running && (
            <>
              {result.truncated && (
                <Notice tone="warn">
                  <AlertTriangle size={15} />
                  <span>
                    {result.cancelled
                      ? t('Die Analyse wurde vorzeitig beendet. Ergebnis ist unvollständig.', 'The scan ended early. Result is incomplete.')
                      : t(
                          'Die Analyse wurde gekappt (Zeit-, Tiefen- oder Eintragslimit). Das Ergebnis ist unvollständig.',
                          'The scan was capped (time, depth or entry limit). Result is incomplete.',
                        )}
                  </span>
                </Notice>
              )}
              {result.errors.length > 0 && (
                <Notice tone="warn">
                  <Info size={15} />
                  <span>{result.errors.slice(0, 3).join(' · ')}{result.errors.length > 3 ? ` (+${result.errors.length - 3})` : ''}</span>
                </Notice>
              )}
              <div className="g-grid g-grid-4">
                <MetricCard label={t('Dateien gesamt', 'Total files')} value={result.scannedFiles.toLocaleString('de-DE')} sub={result.root} />
                <MetricCard label={t('Datenmenge', 'Total size')} value={formatBytes(result.scannedBytes)} tone="accent" sub={`${t('Dauer', 'Duration')} ${(result.durationMs / 1000).toFixed(1)} s`} />
                <MetricCard
                  label={t('Kandidaten', 'Candidates')}
                  value={result.candidates.filter((c) => !deleted.has(c.path)).length.toLocaleString('de-DE')}
                  tone="warn"
                  sub={formatBytes(result.candidates.filter((c) => !deleted.has(c.path)).reduce((a, b) => a + b.size, 0))}
                />
                <MetricCard label={t('Große Dateien', 'Large files')} value={result.largestFiles.length} sub={`≥ ${formatBytes(settings.minLargeBytes)}`} />
              </div>

              <div className="g-grid g-grid-2">
                <Panel title={t('Größte Ordner', 'Largest folders')} hint={t('Summe je Ordner auf oberster Ebene', 'Total per top-level folder')}>
                  {result.topFolders.length === 0 ? (
                    <EmptyState title={t('Keine Ordnerdaten', 'No folder data')} />
                  ) : (
                    <div className="nr-folder-list">
                      {result.topFolders.slice(0, 12).map((f) => {
                        const max = result.topFolders[0]?.bytes || 1;
                        return (
                          <div key={f.name} className="nr-folder-row">
                            <div className="g-row g-between">
                              <span className="nr-folder-name" title={f.name}>{f.name}</span>
                              <span className="g-mono g-small">{formatBytes(f.bytes)} · {f.files.toLocaleString('de-DE')} {t('Dateien', 'files')}</span>
                            </div>
                            <div className="g-bar">
                              <div className="g-bar-fill" style={{ width: `${Math.max(2, (f.bytes / max) * 100)}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </Panel>
                <Panel title={t('Größte Dateien', 'Largest files')} hint={t('Top 100 ab Schwellwert', 'Top 100 above threshold')}>
                  {result.largestFiles.length === 0 ? (
                    <EmptyState title={t('Keine großen Dateien gefunden', 'No large files found')} text={t('Schwellwert in den Einstellungen anpassbar.', 'Adjust threshold in settings.')} />
                  ) : (
                    <div className="g-table-wrap nr-table-scroll">
                      <table className="g-table">
                        <thead>
                          <tr>
                            <th>{t('Datei', 'File')}</th>
                            <th>{t('Größe', 'Size')}</th>
                            <th />
                          </tr>
                        </thead>
                        <tbody>
                          {result.largestFiles.slice(0, 40).map((f) => (
                            <tr key={f.path}>
                              <td>
                                <div className="nr-path" title={f.path}>{f.path}</div>
                              </td>
                              <td className="g-mono">{formatBytes(f.size)}</td>
                              <td>
                                <button type="button" className="g-btn sm ghost" onClick={() => void reveal(f.path)} title={t('Im Ordner zeigen', 'Show in folder')}>
                                  <FolderOpen size={12} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Panel>
              </div>

              <Panel
                title={t('Bereinigungskandidaten', 'Cleanup candidates')}
                hint={t(
                  'Nur Vorschläge. Nichts wird ohne Prüfung und Bestätigung verschoben. Dateien werden in den Papierkorb gelegt, nicht endgültig gelöscht.',
                  'Suggestions only. Nothing is moved without verification and confirmation. Files go to the Recycle Bin, not permanently deleted.',
                )}
                actions={
                  <div className="g-row">
                    <button type="button" className="g-btn sm ghost" onClick={selectVisible} disabled={visibleCandidates.length === 0}>
                      <Check size={12} /> {t('Sichtbare auswählen', 'Select visible')}
                    </button>
                    <button type="button" className="g-btn sm ghost" onClick={() => setSelected([])} disabled={selected.length === 0}>
                      <X size={12} /> {t('Auswahl leeren', 'Clear selection')}
                    </button>
                    <button
                      type="button"
                      className="g-btn primary sm"
                      disabled={selected.length === 0 || busy === 'preview'}
                      onClick={() => {
                        setSection('cleanup');
                        void openPreview(selected);
                      }}
                    >
                      <Shield size={12} /> {t('Auswahl prüfen', 'Verify selection')} ({selected.length})
                    </button>
                  </div>
                }
              >
                <div className="g-row nr-filter-row">
                  <div className="nr-search">
                    <Search size={13} />
                    <input
                      className="g-input"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={t('Pfad oder Kategorie suchen …', 'Search path or category …')}
                    />
                  </div>
                  <div className="g-tabs">
                    <button type="button" className={`g-tab ${category === 'all' ? 'active' : ''}`} onClick={() => setCategory('all')}>
                      {t('Alle', 'All')} ({result.candidates.filter((c) => !deleted.has(c.path)).length})
                    </button>
                    {CATEGORIES.map((c) => {
                      const info = result.categories[c];
                      if (!info || info.count === 0) return null;
                      return (
                        <button key={c} type="button" className={`g-tab ${category === c ? 'active' : ''}`} onClick={() => setCategory(c)}>
                          {t(
                            c === 'shader-cache' ? 'Shader-Cache' : c === 'cache' ? 'Cache' : c === 'downloads' ? 'Downloadreste' : c === 'installers' ? 'Alte Installer' : c === 'temp' ? 'Temporär' : 'Protokolle',
                            c === 'shader-cache' ? 'Shader cache' : c === 'cache' ? 'Cache' : c === 'downloads' ? 'Downloads' : c === 'installers' ? 'Old installers' : c === 'temp' ? 'Temporary' : 'Logs',
                          )}{' '}
                          ({info.count})
                        </button>
                      );
                    })}
                  </div>
                  <span className="g-small g-muted nr-filter-sum">
                    {t('Ausgewählt', 'Selected')}: {selectedCandidates.length} · {formatBytes(selectedBytes)}
                  </span>
                </div>
                {visibleCandidates.length === 0 ? (
                  <EmptyState
                    title={result.candidates.length === 0 ? t('Keine Bereinigungskandidaten gefunden', 'No cleanup candidates found') : t('Keine Treffer für Filter', 'No matches for filter')}
                    text={result.candidates.length === 0 ? t('Das ist ein gutes Zeichen. Große Dateien und Ordner findest du oben.', 'That is a good sign. See large files and folders above.') : undefined}
                  />
                ) : (
                  <div className="g-table-wrap nr-table-scroll nr-cand-table">
                    <table className="g-table">
                      <thead>
                        <tr>
                          <th>
                            <input
                              type="checkbox"
                              aria-label={t('Alle sichtbaren auswählen', 'Select all visible')}
                              checked={visibleCandidates.length > 0 && visibleCandidates.every((c) => selected.includes(c.path))}
                              onChange={(e) => {
                                if (e.target.checked) selectVisible();
                                else setSelected((prev) => prev.filter((p) => !visibleCandidates.some((c) => c.path === p)));
                              }}
                            />
                          </th>
                          <th>{t('Datei', 'File')}</th>
                          <th>{t('Kategorie', 'Category')}</th>
                          <th>{t('Größe', 'Size')}</th>
                          <th>{t('Geändert', 'Modified')}</th>
                          <th>{t('Grund', 'Reason')}</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {visibleCandidates.slice(0, 500).map((c) => (
                          <tr key={c.path} className={selected.includes(c.path) ? 'nr-selected-row' : ''}>
                            <td>
                              <input
                                type="checkbox"
                                aria-label={`${t('Auswählen', 'Select')} ${c.path}`}
                                checked={selected.includes(c.path)}
                                onChange={() => toggleSelected(c.path)}
                              />
                            </td>
                            <td>
                              <div className="nr-path" title={c.path}>{c.path}</div>
                            </td>
                            <td>
                              <Pill tone={catTone(c.category)}>
                                {t(
                                  c.category === 'shader-cache' ? 'Shader-Cache' : c.category === 'cache' ? 'Cache' : c.category === 'downloads' ? 'Downloadreste' : c.category === 'installers' ? 'Alte Installer' : c.category === 'temp' ? 'Temporär' : 'Protokolle',
                                  c.category === 'shader-cache' ? 'Shader cache' : c.category === 'cache' ? 'Cache' : c.category === 'downloads' ? 'Downloads' : c.category === 'installers' ? 'Old installers' : c.category === 'temp' ? 'Temporary' : 'Logs',
                                )}
                              </Pill>
                            </td>
                            <td className="g-mono">{formatBytes(c.size)}</td>
                            <td className="g-small g-muted">{c.mtimeMs ? formatLocalTime(c.mtimeMs) : '—'}</td>
                            <td className="g-small g-muted">{reasonText(c.reason, t)}</td>
                            <td>
                              <button type="button" className="g-btn sm ghost" onClick={() => void reveal(c.path)} title={t('Im Ordner zeigen', 'Show in folder')}>
                                <FolderOpen size={12} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {visibleCandidates.length > 500 && (
                      <div className="g-small g-muted nr-table-note">
                        {t('Erste 500 von', 'First 500 of')} {visibleCandidates.length} {t('Kandidaten sichtbar. Filter eingrenzen oder Bericht exportieren.', 'candidates shown. Narrow filter or export report.')}
                      </div>
                    )}
                  </div>
                )}
              </Panel>
            </>
          )}

          {!result && !status?.running && (
            <Panel>
              <EmptyState
                title={t('Noch keine Analyse durchgeführt', 'No scan performed yet')}
                text={t('Wähle oben ein Ziel und starte die Analyse.', 'Choose a target above and start the scan.')}
              />
            </Panel>
          )}
        </>
      )}

      {section === 'cleanup' && (
        <>
          <PageHead
            kicker="NERO GAMING · STORAGE"
            title={t('Bereinigung', 'Cleanup')}
            description={t(
              'Jede Bereinigung wird vorab angezeigt und erfordert eine ausdrückliche Bestätigung. Dateien werden in den Windows-Papierkorb verschoben. Wiederherstellung nur über den Papierkorb.',
              'Every cleanup is previewed first and requires explicit confirmation. Files are moved to the Windows Recycle Bin. Recovery only via the Recycle Bin.',
            )}
            actions={
              <div className="g-row">
                <button type="button" className="g-btn" disabled={selected.length === 0 || busy === 'preview'} onClick={() => void openPreview(selected)}>
                  <Shield size={13} /> {t('Auswahl prüfen', 'Verify selection')} ({selected.length})
                </button>
                <button type="button" className="g-btn ghost" disabled={selected.length === 0} onClick={() => setSelected([])}>
                  <X size={13} /> {t('Auswahl leeren', 'Clear selection')}
                </button>
              </div>
            }
          />
          <div className="g-notice tone-warn">
            <AlertTriangle size={16} />
            <span>
              {t(
                'Keine automatische Bereinigung. NeroStorage löscht keine Spielstände, Konfigurationen oder Spieldateien und keine Ordner. Nur geprüfte Dateien aus der letzten Analyse können in den Papierkorb verschoben werden.',
                'No automatic cleanup. NeroStorage never deletes game saves, configurations, game files or folders. Only verified files from the last scan can be moved to the Recycle Bin.',
              )}
            </span>
          </div>
          {deleteResult && (
            <Notice tone={deleteResult.failedCount > 0 ? 'warn' : 'ok'}>
              <span>
                {t('Papierkorb-Vorgang', 'Recycle Bin result')}: {deleteResult.movedCount} {t('verschoben', 'moved')} ({formatBytes(deleteResult.movedBytes || 0)}), {deleteResult.failedCount} {t('fehlgeschlagen', 'failed')}.
              </span>
            </Notice>
          )}
          <Panel
            title={t('Ausgewählte Dateien', 'Selected files')}
            hint={`${selectedCandidates.length} ${t('Dateien', 'files')} · ${formatBytes(selectedBytes)}`}
          >
            {selectedCandidates.length === 0 ? (
              <EmptyState
                title={t('Keine Dateien ausgewählt', 'No files selected')}
                text={t('Wähle in der Analyse Kandidaten aus oder prüfe die Auswahl dort.', 'Select candidates in the Analysis view or verify the selection there.')}
              />
            ) : (
              <>
                <div className="g-table-wrap nr-table-scroll">
                  <table className="g-table">
                    <thead>
                      <tr>
                        <th>{t('Datei', 'File')}</th>
                        <th>{t('Kategorie', 'Category')}</th>
                        <th>{t('Größe', 'Size')}</th>
                        <th>{t('Grund', 'Reason')}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {selectedCandidates.map((c) => (
                        <tr key={c.path}>
                          <td><div className="nr-path" title={c.path}>{c.path}</div></td>
                          <td><Pill tone={catTone(c.category)}>{c.category}</Pill></td>
                          <td className="g-mono">{formatBytes(c.size)}</td>
                          <td className="g-small g-muted">{reasonText(c.reason, t)}</td>
                          <td>
                            <button type="button" className="g-btn sm ghost" onClick={() => toggleSelected(c.path)} title={t('Entfernen', 'Remove')}>
                              <X size={12} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="g-row nr-mt">
                  <button type="button" className="g-btn primary" disabled={busy === 'preview'} onClick={() => void openPreview(selected)}>
                    <Shield size={13} /> {t('Vorschau und Bestätigung öffnen', 'Open preview and confirmation')}
                  </button>
                </div>
              </>
            )}
          </Panel>
          <Panel title={t('Bereinigungsverlauf', 'Cleanup history')} hint={t('Lokale Historie der in den Papierkorb verschobenen Dateien', 'Local history of files moved to the Recycle Bin')}>
            {history.length === 0 ? (
              <EmptyState title={t('Noch keine Bereinigung durchgeführt', 'No cleanup performed yet')} />
            ) : (
              <div className="g-table-wrap nr-table-scroll">
                <table className="g-table">
                  <thead>
                    <tr>
                      <th>{t('Zeit', 'Time')}</th>
                      <th>{t('Datei', 'File')}</th>
                      <th>{t('Größe', 'Size')}</th>
                      <th>{t('Aktion', 'Action')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {history.slice(0, 50).map((h, i) => (
                      <tr key={`${h.at}-${i}`}>
                        <td className="g-small g-muted">{formatLocalTime(h.at)}</td>
                        <td><div className="nr-path" title={h.path}>{h.path}</div></td>
                        <td className="g-mono">{formatBytes(h.size)}</td>
                        <td><Pill tone="ok">{t('Papierkorb', 'Recycle Bin')}</Pill></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}

      {section === 'reports' && (
        <>
          <PageHead
            kicker="NERO GAMING · STORAGE"
            title={t('Berichte', 'Reports')}
            description={t(
              'Analyseergebnisse, Kandidaten und Diagnosedaten lokal exportieren. Es werden keine Daten an Cloud-Dienste gesendet.',
              'Export scan results, candidates and diagnostics locally. No data is sent to cloud services.',
            )}
          />
          <div className="g-grid g-grid-3">
            <Panel title={t('Analysebericht (JSON)', 'Scan report (JSON)')}>
              <p className="g-small g-muted">
                {t('Vollständiges Ergebnis mit Einstellungen, Ordnergrößen, großen Dateien und Kandidaten.', 'Complete result with settings, folder sizes, large files and candidates.')}
              </p>
              <button type="button" className="g-btn primary" disabled={!result || busy === 'json'} onClick={() => void exportReport('json')}>
                <FileText size={13} /> JSON {t('speichern', 'save')}
              </button>
            </Panel>
            <Panel title={t('Kandidatenliste (CSV)', 'Candidate list (CSV)')}>
              <p className="g-small g-muted">
                {t('Semikolon-getrennt, UTF-8 mit BOM, direkt in Excel/Calc öffnenbar.', 'Semicolon-separated, UTF-8 with BOM, opens directly in Excel/Calc.')}
              </p>
              <button type="button" className="g-btn primary" disabled={!result || busy === 'csv'} onClick={() => void exportReport('csv')}>
                <ScrollText size={13} /> CSV {t('speichern', 'save')}
              </button>
            </Panel>
            <Panel title={t('Diagnose', 'Diagnostics')}>
              <p className="g-small g-muted">
                {t('System-, App- und Log-Informationen für Support (ohne Zugangsdaten).', 'System, app and log information for support (without credentials).')}
              </p>
              <button type="button" className="g-btn" disabled={busy === 'diagnostics'} onClick={() => void exportReport('diagnostics')}>
                <Shield size={13} /> {t('Diagnose speichern', 'Save diagnostics')}
              </button>
            </Panel>
          </div>
          <Panel title={t('Letzte Analyse', 'Last scan')}>
            {result ? (
              <dl className="g-kv">
                <dt>{t('Wurzel', 'Root')}</dt><dd className="g-mono">{result.root}</dd>
                <dt>{t('Dauer', 'Duration')}</dt><dd>{(result.durationMs / 1000).toFixed(1)} s</dd>
                <dt>{t('Dateien', 'Files')}</dt><dd>{result.scannedFiles.toLocaleString('de-DE')}</dd>
                <dt>{t('Datenmenge', 'Total size')}</dt><dd>{formatBytes(result.scannedBytes)}</dd>
                <dt>{t('Kandidaten', 'Candidates')}</dt><dd>{result.candidates.filter((c) => !deleted.has(c.path)).length}</dd>
                <dt>{t('Gekappt', 'Truncated')}</dt><dd>{result.truncated ? t('Ja', 'Yes') : t('Nein', 'No')}</dd>
                <dt>{t('Zeitpunkt', 'Timestamp')}</dt><dd>{formatLocalTime(result.finishedAt)}</dd>
              </dl>
            ) : (
              <EmptyState title={t('Noch kein Bericht vorhanden', 'No report yet')} text={t('Starte zuerst eine Analyse.', 'Start a scan first.')} />
            )}
          </Panel>
        </>
      )}

      {section === 'settings' && (
        <>
          <PageHead
            kicker="NERO GAMING · STORAGE"
            title={t('Einstellungen', 'Settings')}
            description={t(
              'Analyse-Schwellwerte, Ausschlüsse und Export/Import der Einstellungen. Alle Daten bleiben lokal.',
              'Scan thresholds, exclusions and settings export/import. All data stays local.',
            )}
          />
          <Panel title={t('Analyse-Regeln', 'Scan rules')}>
            <div className="g-grid g-grid-2">
              <label className="g-label">
                <span>{t('Alte Installer/Archive ab Alter (Tage)', 'Old installers/archives from age (days)')}</span>
                <input
                  className="g-input"
                  type="number"
                  min={1}
                  max={3650}
                  value={settingsDraft.oldDays}
                  onChange={(e) => setSettingsDraft((p) => ({ ...p, oldDays: e.target.value }))}
                />
              </label>
              <label className="g-label">
                <span>{t('Große Dateien ab (MB)', 'Large files from (MB)')}</span>
                <input
                  className="g-input"
                  type="number"
                  min={1}
                  max={100000}
                  value={settingsDraft.minLargeMB}
                  onChange={(e) => setSettingsDraft((p) => ({ ...p, minLargeMB: e.target.value }))}
                />
              </label>
            </div>
            <label className="g-label nr-mt">
              <span>{t('Ausschlüsse (ein Pfad oder Ordnername pro Zeile)', 'Exclusions (one path or folder name per line)')}</span>
              <textarea
                className="g-textarea g-mono"
                rows={5}
                value={settingsDraft.exclusionsText}
                onChange={(e) => setSettingsDraft((p) => ({ ...p, exclusionsText: e.target.value }))}
                placeholder={'C:\\Users\\…\\Steam\\steamapps\\common\\MeinSpiel\nnode_modules'}
              />
            </label>
            <div className="g-row nr-mt">
              <button type="button" className="g-btn primary" onClick={() => void saveSettingsFromDraft()}>
                <Check size={13} /> {t('Einstellungen speichern', 'Save settings')}
              </button>
              <button type="button" className="g-btn" onClick={() => void exportSettings()}>
                <Download size={13} /> {t('Einstellungen exportieren', 'Export settings')}
              </button>
              <button type="button" className="g-btn" onClick={() => void importSettings()}>
                <FolderOpen size={13} /> {t('Einstellungen importieren', 'Import settings')}
              </button>
            </div>
          </Panel>
          <Panel title={t('Schutzregeln', 'Protection rules')}>
            <div className="g-col">
              <div className="g-notice tone-ok">
                <Shield size={15} />
                <span>
                  {t(
                    'Geschützt: Windows-, System- und Wiederherstellungsordner, $Recycle.Bin, System Volume Information, ProgramData\\Microsoft, WindowsApps, Systemdateien sowie alle Dateien, die nicht als Kandidat der letzten Analyse geprüft wurden. Ordner werden nie gelöscht.',
                    'Protected: Windows, system and recovery folders, $Recycle.Bin, System Volume Information, ProgramData\\Microsoft, WindowsApps, system files and any file not verified as a candidate in the last scan. Folders are never deleted.',
                  )}
                </span>
              </div>
              <div className="g-notice">
                <Info size={15} />
                <span>
                  {t(
                    'Gelöschte Dateien wandern in den Windows-Papierkorb und können dort wiederhergestellt werden, solange der Papierkorb nicht geleert wurde. NeroStorage prüft nicht, ob eine Datei für ein Spiel wichtig ist – prüfe die Vorschau vor der Bestätigung.',
                    'Deleted files go to the Windows Recycle Bin and can be restored there as long as the Recycle Bin is not emptied. NeroStorage cannot know whether a file matters to a game – review the preview before confirming.',
                  )}
                </span>
              </div>
            </div>
          </Panel>
          <Panel title={t('Über NeroStorage', 'About NeroStorage')}>
            <dl className="g-kv">
              <dt>{t('Version', 'Version')}</dt><dd>1.1.0</dd>
              <dt>{t('Analyse', 'Scan')}</dt><dd>{t('Rein lesend, Tiefe 8, max. 200.000 Einträge, 60 s', 'Read-only, depth 8, max. 200,000 entries, 60 s')}</dd>
              <dt>{t('Löschen', 'Delete')}</dt><dd>{t('Nur geprüfte Kandidaten, nur nach Bestätigung, in den Papierkorb', 'Verified candidates only, confirmation required, Recycle Bin only')}</dd>
              <dt>{t('Speicherort', 'Data location')}</dt><dd>{t('Lokale Einstellungen und Historie unter %APPDATA%\\NeroEcosystem', 'Local settings and history under %APPDATA%\\NeroEcosystem')}</dd>
            </dl>
          </Panel>
        </>
      )}

      {preview && (
        <Modal title={t('Löschvorschau und Bestätigung', 'Deletion preview and confirmation')} onClose={() => setPreview(null)} wide>
          <div className="g-notice tone-warn">
            <AlertTriangle size={16} />
            <span>
              {t(
                'Die folgenden Dateien werden in den Windows-Papierkorb verschoben. Das ist keine endgültige Löschung, aber die Dateien sind danach am bisherigen Ort nicht mehr vorhanden. Bitte prüfe die Liste.',
                'The following files will be moved to the Windows Recycle Bin. This is not a permanent deletion, but the files will no longer exist at their current location. Review the list carefully.',
              )}
            </span>
          </div>
          <div className="g-row g-between">
            <span className="g-small">
              {preview.allowedCount} {t('erlaubt', 'allowed')} · {formatBytes(preview.totalAllowed || 0)} · {preview.deniedCount} {t('abgelehnt', 'denied')}
            </span>
          </div>
          <div className="g-table-wrap nr-table-scroll nr-preview-table">
            <table className="g-table">
              <thead>
                <tr>
                  <th>{t('Status', 'Status')}</th>
                  <th>{t('Datei', 'File')}</th>
                  <th>{t('Größe', 'Size')}</th>
                  <th>{t('Grund', 'Reason')}</th>
                </tr>
              </thead>
              <tbody>
                {preview.items.map((it) => (
                  <tr key={it.path}>
                    <td>
                      {it.allowed ? <Pill tone="ok"><Check size={11} /> {t('Erlaubt', 'Allowed')}</Pill> : <Pill tone="err"><X size={11} /> {t('Abgelehnt', 'Denied')}</Pill>}
                    </td>
                    <td><div className="nr-path" title={it.path}>{it.path}</div></td>
                    <td className="g-mono">{formatBytes(it.size)}</td>
                    <td className="g-small g-muted">{reasonText(it.reason, t)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="g-row g-between">
            <button type="button" className="g-btn ghost" onClick={() => setPreview(null)} disabled={busy === 'delete'}>
              {t('Abbrechen', 'Cancel')}
            </button>
            <button
              type="button"
              className="g-btn danger"
              disabled={preview.allowedCount === 0 || busy === 'delete'}
              onClick={() => void confirmDelete()}
            >
              {busy === 'delete' ? <RefreshCw size={13} className="nr-spin" /> : <Trash2 size={13} />} {t('In den Papierkorb verschieben', 'Move to Recycle Bin')} ({preview.allowedCount})
            </button>
          </div>
        </Modal>
      )}
    </GamingShell>
  );
}
