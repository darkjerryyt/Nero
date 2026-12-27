import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AppWindow,
  Archive,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ChevronRight,
  Command,
  Download,
  FileSearch,
  FileText,
  FolderKanban,
  FolderOpen,
  Gamepad2,
  History,
  LayoutDashboard,
  Menu,
  Moon,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Star,
  Sun,
  X,
} from 'lucide-react';
import {
  applyTheme,
  clearRecents,
  createLogger,
  formatBytes,
  formatDate,
  getRecents,
  getSettings,
  host,
  removeRecent,
  toggleFavoriteApp,
  toggleRecentFavorite,
  updateSettings,
  type NeroSettings,
  type RecentEntry,
} from '@nero/platform';
import { APPS, APP_BY_ID } from './apps';
import type { LauncherCtx, OpAction, PageId, ToastKind } from './ctx';
import * as api from './launcher-api';
import type {
  AppStatus,
  ExtraItem,
  ExtraPatch,
  FoundFile,
  LauncherConfig,
  ScanApp,
  LauncherState,
  UpdateCenter,
} from './launcher-api';
import Dashboard from './pages/Dashboard';
import { AppDetailPage, AppsPage } from './pages/Apps';
import DiscoveryPage from './pages/Discovery';
import UpdatesPage from './pages/Updates';
import ProjectsPage from './pages/Projects';
import ExtrasPage from './pages/Extras';
import BackupPage from './pages/Backup';
import SettingsPage from './pages/Settings';
import { AppGlyph, ExtraIcon, Modal, NAV_META, NeroMark, shortVersion } from './ui/Brand';

const log = createLogger('launcher');

interface ToastItem {
  id: number;
  message: string;
  kind: ToastKind;
}

interface ScanExtrasState {
  status: 'scanning' | 'done' | 'error';
  apps: ScanApp[];
  durationMs: number;
  errors: string[];
  error: string | null;
  selected: Record<string, boolean>;
  query: string;
  busy: boolean;
}

interface ConfirmState {
  title: string;
  text: string;
  label: string;
  danger?: boolean;
  action: () => Promise<void> | void;
}

interface ExtraDialogState {
  mode: 'add' | 'edit';
  id?: string;
  name: string;
  path: string;
  args: string;
  kind: 'game' | 'program';
}

interface PaletteEntry {
  key: string;
  group: string;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  run: () => void;
}

const PALETTE_PAGES: { id: PageId; label: string; hint: string }[] = [
  { id: 'home', label: 'Übersicht', hint: 'Dashboard mit Status, Favoriten und Projekten' },
  { id: 'apps', label: 'Programme', hint: 'Installieren, starten, reparieren, deinstallieren' },
  { id: 'discovery', label: 'PC-Erkennung', hint: 'Vorhandene Nero-Programme und Projekte finden' },
  { id: 'updates', label: 'Update-Center', hint: 'Updates, Prüfsummen, Rollback, Verlauf' },
  { id: 'projects', label: 'Projekte', hint: 'Zuletzt verwendete Projekte und Dateisuche' },
  { id: 'extras', label: 'Spiele & Programme', hint: 'Eigene Starts verwalten' },
  { id: 'backup', label: 'Backup', hint: 'Sicherungen erstellen und wiederherstellen' },
  { id: 'settings', label: 'Einstellungen', hint: 'Design, Start, Updates, Datenschutz, Gerät' },
];

function pageTitle(page: PageId, selectedAppId: string | null, apps: AppStatus[]): string {
  if (page === 'app') return apps.find((a) => a.id === selectedAppId)?.name || 'Programm';
  return NAV_META[page]?.label || 'NERO';
}

function Splash({ leaving, onDismiss }: { leaving: boolean; onDismiss: () => void }) {
  return (
    <div className={`splash ${leaving ? 'leaving' : ''}`} onClick={onDismiss} role="presentation" aria-label="NERO startet">
      <div className="splash-grid" aria-hidden="true" />
      <div className="splash-glow" aria-hidden="true" />
      <div className="splash-inner">
        <div className="splash-mark">
          <span className="splash-ring" aria-hidden="true" />
          <NeroMark size={92} />
        </div>
        <div className="splash-word" aria-label="NERO">
          {'NERO'.split('').map((ch, i) => (
            <span key={i} style={{ animationDelay: `${0.25 + i * 0.09}s` }}>
              {ch}
            </span>
          ))}
        </div>
        <div className="splash-sub">CREATIVE & PRODUCTIVITY ECOSYSTEM</div>
        <div className="splash-bar">
          <span />
        </div>
        <div className="splash-version">Launcher 2.0.0 · lokal &amp; offline</div>
      </div>
    </div>
  );
}

export default function App() {
  const [page, setPage] = useState<PageId>('home');
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);
  const [status, setStatus] = useState<LauncherState | null>(null);
  const [recents, setRecents] = useState<RecentEntry[]>([]);
  const [settings, setSettings] = useState<NeroSettings>(() => getSettings());
  const [config, setConfig] = useState<LauncherConfig | null>(null);
  const [device, setDevice] = useState<LauncherCtx['device']>(null);
  const [updates, setUpdates] = useState<UpdateCenter | null>(null);
  const [query, setQuery] = useState('');
  const [files, setFiles] = useState<FoundFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [forceCloseId, setForceCloseId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [extraDialog, setExtraDialog] = useState<ExtraDialogState | null>(null);
  const [scanExtras, setScanExtras] = useState<ScanExtrasState | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [paletteFiles, setPaletteFiles] = useState<FoundFile[]>([]);
  const [paletteFilesLoading, setPaletteFilesLoading] = useState(false);
  const [splashVisible, setSplashVisible] = useState(true);
  const [splashLeaving, setSplashLeaving] = useState(false);

  const toastSeq = useRef(1);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const configRef = useRef(config);
  configRef.current = config;
  const mainRef = useRef<HTMLElement | null>(null);
  const paletteInputRef = useRef<HTMLInputElement | null>(null);
  const splashDone = useRef(false);
  const startPageApplied = useRef(false);
  const autoCheckStarted = useRef(false);

  const toast = useCallback((message: string, kind: ToastKind = 'ok') => {
    const id = toastSeq.current++;
    setToasts((prev) => [...prev.slice(-3), { id, message, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 5200);
  }, []);

  /* ------------------------- Daten laden ------------------------- */

  const refresh = useCallback(async () => {
    try {
      const [st, rc, dev] = await Promise.all([api.loadStatus(), getRecents(), api.loadDeviceInfo()]);
      setStatus(st);
      setRecents(rc);
      if (st.launcherSettings) setConfig(st.launcherSettings);
      if (dev) setDevice(dev);
    } catch (e) {
      log.error('Status konnte nicht geladen werden', e);
    }
  }, []);

  const refreshUpdates = useCallback(async () => {
    if (!host.isDesktop) return;
    const data = await api.loadUpdateCenter();
    if (data) setUpdates(data);
  }, []);

  useEffect(() => {
    setSettings(getSettings());
    void refresh();
    if (host.isDesktop) void refreshUpdates();
    const timer = setInterval(() => {
      if (host.isDesktop) void refresh();
    }, 5000);
    return () => clearInterval(timer);
  }, [refresh, refreshUpdates]);

  // Dateisuche (nur Desktop) mit kurzer Verzögerung
  useEffect(() => {
    if (!host.isDesktop || query.trim().length < 2) {
      setFiles([]);
      setFilesLoading(false);
      return;
    }
    let cancelled = false;
    setFilesLoading(true);
    const timer = setTimeout(async () => {
      const res = await api.searchFiles(query);
      if (!cancelled) {
        setFiles(res);
        setFilesLoading(false);
      }
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  // Startseite aus den Launcher-Einstellungen einmalig anwenden
  useEffect(() => {
    if (startPageApplied.current || !config) return;
    startPageApplied.current = true;
    if (config.startPage && config.startPage !== 'home' && PALETTE_PAGES.some((p) => p.id === config.startPage)) {
      setPage(config.startPage);
    }
  }, [config]);

  const hideSplash = useCallback(() => {
    if (splashDone.current) return;
    splashDone.current = true;
    setSplashLeaving(true);
    setTimeout(() => setSplashVisible(false), 420);
  }, []);

  // Splashscreen: sofort ausblendbar, automatisch nach kurzer Animation
  useEffect(() => {
    if (splashDone.current) return;
    if (config && config.splash === false) {
      hideSplash();
      return;
    }
    const timer = setTimeout(hideSplash, 1750);
    return () => clearTimeout(timer);
  }, [config, hideSplash]);

  // Automatische Updateprüfung beim Start (nur wenn täglich/wöchentlich eingestellt)
  useEffect(() => {
    if (!host.isDesktop || autoCheckStarted.current || !config) return;
    if (config.updateCheck === 'manual') {
      autoCheckStarted.current = true;
      return;
    }
    autoCheckStarted.current = true;
    (async () => {
      try {
        const res = await api.checkUpdates(false, true);
        if (!res.ok) return;
        if (res.due) {
          if (res.updated && res.updated.length > 0) {
            const failed = res.updated.filter((u) => !u.ok);
            toast(
              `${res.updated.length - failed.length} Update(s) automatisch installiert.${failed.length ? ' Fehlgeschlagen: ' + failed.map((f) => f.appId).join(', ') : ''}`,
              failed.length ? 'warn' : 'ok',
            );
          } else if (res.pendingUpdates) {
            toast(`${res.pendingUpdates} Update(s) im Update-Center verfügbar.`, 'warn');
          }
          await refreshUpdates();
          await refresh();
        }
      } catch (e) {
        log.warn('Automatische Updateprüfung fehlgeschlagen', e);
      }
    })();
  }, [config, refresh, refreshUpdates, toast]);

  // Tastaturkürzel: Strg+K öffnet die Kommandosuche
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      } else if (e.key === 'Escape' && paletteOpen) {
        setPaletteOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paletteOpen]);

  useEffect(() => {
    if (paletteOpen) {
      setPaletteQuery('');
      setPaletteFiles([]);
      setTimeout(() => paletteInputRef.current?.focus(), 30);
    }
  }, [paletteOpen]);

  useEffect(() => {
    if (!paletteOpen || !host.isDesktop || paletteQuery.trim().length < 2) {
      setPaletteFiles([]);
      setPaletteFilesLoading(false);
      return;
    }
    let cancelled = false;
    setPaletteFilesLoading(true);
    const timer = setTimeout(async () => {
      const res = await api.searchFiles(paletteQuery);
      if (!cancelled) {
        setPaletteFiles(res);
        setPaletteFilesLoading(false);
      }
    }, 260);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [paletteOpen, paletteQuery]);

  /* ------------------------- Ableitungen ------------------------- */

  const apps: AppStatus[] = useMemo(
    () =>
      status?.apps ??
      APPS.map((a) => ({
        ...a,
        installed: false,
        runnable: false,
        running: false,
        exePath: null,
        installDir: null,
        installedVersion: null,
        sizeBytes: 0,
        source: 'none',
        uninstaller: null,
        installerPath: null,
        installerAvailable: false,
        portableAvailable: false,
        apkPath: null,
      })),
    [status],
  );
  const extras: ExtraItem[] = status?.extras ?? [];

  /* ------------------------- Navigation ------------------------- */

  const navigate = useCallback((next: PageId, appId?: string | null) => {
    setPage(next);
    setSelectedAppId(next === 'app' ? appId ?? null : null);
    setNavOpen(false);
    setPaletteOpen(false);
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, []);

  /* ------------------------- Aktionen ------------------------- */

  async function handleLaunch(app: AppStatus) {
    setBusyKey(`launch:${app.id}`);
    const res = await api.launchApp(app.id);
    if (!res.ok) {
      if (res.error && res.error.startsWith('app_not_installed')) {
        toast(`${app.name} ist noch nicht installiert. Öffne „Programme“ und installiere die App.`, 'warn');
        navigate('apps');
      } else {
        toast(res.error || `Start von ${app.name} fehlgeschlagen.`, 'err');
      }
    } else {
      toast(res.message || `${app.name} wird gestartet …`);
    }
    setBusyKey(null);
    setTimeout(() => void refresh(), 1200);
  }

  async function handleOpenRecent(entry: RecentEntry) {
    const app = APP_BY_ID[entry.app];
    setBusyKey(`recent:${entry.id}`);
    const res = entry.path
      ? await api.launchApp(entry.app, { openPath: entry.path })
      : await api.launchApp(entry.app, { recentId: entry.id });
    if (!res.ok) {
      if (res.error && res.error.startsWith('app_not_installed')) {
        toast(`${app ? app.name : entry.app} ist nicht installiert. Bitte zuerst unter „Programme“ installieren.`, 'warn');
        navigate('apps');
      } else {
        toast(res.error || 'Projekt konnte nicht geöffnet werden.', 'err');
      }
    } else {
      toast(`${entry.name} wird geöffnet …`);
      setTimeout(() => void refresh(), 1200);
    }
    setBusyKey(null);
  }

  async function handleOperate(app: AppStatus, action: OpAction) {
    setBusyKey(`${action}:${app.id}`);
    const res = await api.operateApp(app.id, action);
    if (res.ok) {
      toast(res.message || 'Aktion abgeschlossen.');
    } else {
      toast(res.error || 'Aktion fehlgeschlagen.', 'err');
    }
    setBusyKey(null);
    await refresh();
    void refreshUpdates();
  }

  async function handleClose(app: AppStatus, force = false) {
    setBusyKey(`close:${app.id}`);
    const res = await api.closeApp(app.id, force);
    if (res.ok) {
      toast(res.message || `${app.name} wurde geschlossen.`, res.stillRunning ? 'warn' : 'ok');
      if (res.stillRunning) setForceCloseId(app.id);
      else setForceCloseId(null);
    } else {
      toast(res.error || 'Schließen fehlgeschlagen.', 'err');
    }
    setBusyKey(null);
    await refresh();
  }

  async function handleSelectReleaseDir() {
    const res = await api.selectReleaseDir(status?.releaseDir || '');
    if (res.cancelled) return;
    if (res.ok || res.releaseDir) {
      toast(`Release-Ordner gesetzt: ${res.releaseDir}`, 'ok');
    } else {
      toast(res.error || 'Ordner konnte nicht gesetzt werden.', 'err');
    }
    await refresh();
    void refreshUpdates();
  }

  async function handleSelectExe(app: AppStatus) {
    const res = await api.selectExe(app.id);
    if (res.cancelled) return;
    if (res.ok) toast(`Programmdatei für ${app.name} gesetzt.`);
    else toast(res.error || 'Pfad konnte nicht gesetzt werden.', 'err');
    await refresh();
  }

  async function handleReveal(app: AppStatus) {
    const res = await api.revealApp(app.id);
    if (!res.ok) toast(res.error || 'Pfad nicht gefunden.', 'warn');
  }

  /* ------------------------- Spiele & Programme ------------------------- */

  async function handlePickExtra() {
    const res = await api.pickExtra();
    if (res.cancelled) return;
    if (!res.ok || !res.path) {
      toast(res.error || 'Auswahl fehlgeschlagen.', 'err');
      return;
    }
    setExtraDialog({
      mode: 'add',
      name: res.name || '',
      path: res.path,
      args: '',
      kind: res.kind === 'game' ? 'game' : 'program',
    });
  }

  async function chooseExtraFile() {
    const res = await api.pickExtra();
    if (res.cancelled || !res.ok || !res.path) return;
    const pickedPath = res.path;
    setExtraDialog((prev) =>
      prev
        ? {
            ...prev,
            path: pickedPath,
            name: prev.name.trim() ? prev.name : res.name || '',
            kind: prev.mode === 'add' ? (res.kind === 'game' ? 'game' : 'program') : prev.kind,
          }
        : prev,
    );
  }

  async function saveExtraDialog() {
    if (!extraDialog) return;
    const d = extraDialog;
    if (!d.path.trim()) {
      toast('Bitte eine Programmdatei wählen.', 'warn');
      return;
    }
    const res =
      d.mode === 'add'
        ? await api.addExtra({ path: d.path.trim(), name: d.name.trim(), args: d.args, kind: d.kind })
        : await api.updateExtra(d.id!, { name: d.name.trim(), args: d.args, kind: d.kind, path: d.path.trim() });
    if (res.ok) {
      toast(d.mode === 'add' ? `„${d.name.trim() || d.path}“ hinzugefügt.` : 'Eintrag gespeichert.');
      setExtraDialog(null);
    } else {
      toast(res.error || 'Speichern fehlgeschlagen.', 'err');
    }
    await refresh();
  }

  async function handleExtraPatch(id: string, patch: ExtraPatch) {
    const res = await api.updateExtra(id, patch);
    if (!res.ok) toast(res.error || 'Aktualisierung fehlgeschlagen.', 'err');
    await refresh();
  }

  async function handleLaunchExtra(ex: ExtraItem) {
    setBusyKey(`extra-launch:${ex.id}`);
    const res = await api.launchExtra(ex.id);
    if (!res.ok) toast(res.error || 'Start fehlgeschlagen.', 'err');
    else toast(res.message || `${ex.name} wird gestartet …`);
    setBusyKey(null);
    setTimeout(() => void refresh(), 1500);
  }

  async function handleCloseExtra(ex: ExtraItem) {
    setBusyKey(`extra-close:${ex.id}`);
    const res = await api.closeExtra(ex.id);
    if (res.ok) toast(res.message || `${ex.name} wurde geschlossen.`, res.stillRunning ? 'warn' : 'ok');
    else toast(res.error || 'Schließen fehlgeschlagen.', 'err');
    setBusyKey(null);
    await refresh();
  }

  /* ------------------------- PC-Scan für Spiele & Programme ------------------------- */

  const scanKey = (a: { target: string; args?: string }) => `${a.target.toLowerCase()}|${String(a.args || '').trim().toLowerCase()}`;

  async function handleScanExtras() {
    setScanExtras({ status: 'scanning', apps: [], durationMs: 0, errors: [], error: null, selected: {}, query: '', busy: false });
    const res = await api.scanApps();
    if (!res.ok) {
      setScanExtras((prev) =>
        prev ? { ...prev, status: 'error', error: res.error || 'Scan fehlgeschlagen.' } : prev,
      );
      return;
    }
    const apps = res.apps || [];
    // Vorauswahl: alle Einträge, deren Datei noch nicht in „Spiele & Programme“ steht.
    const known = new Set((status?.extras || []).map((x) => scanKey({ target: x.path, args: x.args })));
    const selected: Record<string, boolean> = {};
    for (const a of apps) if (!a.already && !known.has(scanKey(a))) selected[scanKey(a)] = true;
    setScanExtras((prev) =>
      prev
        ? {
            ...prev,
            status: 'done',
            apps,
            durationMs: res.durationMs || 0,
            errors: res.errors || [],
            error: null,
            selected,
          }
        : prev,
    );
  }

  async function handleScanAdd() {
    if (!scanExtras || scanExtras.status !== 'done' || scanExtras.busy) return;
    const chosen = scanExtras.apps.filter((a) => scanExtras.selected[scanKey(a)]);
    if (!chosen.length) {
      toast('Bitte mindestens ein Programm auswählen.', 'warn');
      return;
    }
    setScanExtras((prev) => (prev ? { ...prev, busy: true } : prev));
    const res = await api.addExtras(
      chosen.map((a) => ({ path: a.target, name: a.name, args: a.args, kind: a.kind })),
    );
    setScanExtras((prev) => (prev ? { ...prev, busy: false } : prev));
    if (!res.ok) {
      toast(res.error || 'Übernahme fehlgeschlagen.', 'err');
      return;
    }
    const added = res.added ?? 0;
    toast(
      added > 0
        ? `${added} Eintrag/Einträge zu „Spiele & Programme“ hinzugefügt.`
        : res.message || 'Alle ausgewählten Einträge sind bereits vorhanden.',
      'ok',
    );
    setScanExtras(null);
    await refresh();
  }

  function askRemoveExtra(ex: ExtraItem) {
    setConfirm({
      title: 'Eintrag entfernen',
      text: `„${ex.name}“ wird aus „Spiele & Programme“ entfernt. Die Datei selbst bleibt auf dem Computer erhalten.`,
      label: 'Entfernen',
      danger: true,
      action: async () => {
        const res = await api.removeExtra(ex.id);
        toast(res.ok ? res.message || 'Eintrag entfernt.' : res.error || 'Entfernen fehlgeschlagen.', res.ok ? 'ok' : 'err');
        await refresh();
      },
    });
  }

  /* ------------------------- Einstellungen & Verlauf ------------------------- */

  function persistSettings(patch: Partial<NeroSettings>) {
    const next = { ...settingsRef.current, ...patch };
    setSettings(next);
    applyTheme(next);
    void updateSettings(patch).then((saved) => setSettings(saved));
  }

  async function persistConfig(patch: Partial<LauncherConfig>): Promise<boolean> {
    const prev = configRef.current;
    setConfig((c) => (c ? { ...c, ...patch } : c));
    try {
      const saved = await api.saveLauncherSettings(patch);
      if (saved) {
        setConfig(saved);
        setStatus((s) => (s ? { ...s, launcherSettings: saved } : s));
      }
      return true;
    } catch (e) {
      setConfig(prev);
      toast(e instanceof Error ? e.message : 'Einstellungen konnten nicht gespeichert werden.', 'err');
      return false;
    }
  }

  async function handleFavoriteApp(appId: string) {
    const saved = await toggleFavoriteApp(appId as NeroSettings['favorites'][number]);
    setSettings(saved);
  }

  async function handleToggleRecentFavorite(entry: RecentEntry) {
    await toggleRecentFavorite(entry.id);
    setRecents(await getRecents());
  }

  async function handleRemoveRecent(entry: RecentEntry) {
    await removeRecent(entry.id);
    setRecents(await getRecents());
    toast(`„${entry.name}“ aus dem Verlauf entfernt.`);
  }

  function askClearRecents() {
    setConfirm({
      title: 'Verlauf löschen',
      text: 'Alle zuletzt verwendeten Projekte werden aus dem Verlauf entfernt. Die Dateien selbst bleiben erhalten.',
      label: 'Verlauf löschen',
      danger: true,
      action: async () => {
        await clearRecents();
        setRecents(await getRecents());
        toast('Verlauf gelöscht.');
      },
    });
  }

  async function handleOpenFile(f: FoundFile) {
    if (!f.app) return;
    setBusyKey(`file:${f.path}`);
    const res = await api.launchApp(f.app, { openPath: f.path });
    if (!res.ok) {
      if (res.error && res.error.startsWith('app_not_installed')) {
        toast(`${APP_BY_ID[f.app]?.name || f.app} ist nicht installiert.`, 'warn');
        navigate('apps');
      } else {
        toast(res.error || 'Datei konnte nicht geöffnet werden.', 'err');
      }
    } else {
      toast(`${f.name} wird geöffnet …`);
    }
    setBusyKey(null);
  }

  async function openPathFolder(filePath: string) {
    const res = await api.revealPath(filePath);
    if (!res.ok) toast(res.error || 'Pfad nicht gefunden.', 'warn');
  }

  function askUninstall(app: AppStatus) {
    setConfirm({
      title: `${app.name} deinstallieren`,
      text: `Das Programm ${app.name} (Version ${shortVersion(app.installedVersion) || app.version}) wird von diesem Computer entfernt. Dokumente, Einstellungen und Verlauf bleiben erhalten.`,
      label: 'Deinstallieren',
      danger: true,
      action: async () => {
        await handleOperate(app, 'uninstall');
      },
    });
  }

  function askRestore(name: string) {
    setConfirm({
      title: 'Backup wiederherstellen',
      text: `Einstellungen, Verlauf und Anwendungsdaten werden aus „${name}“ wiederhergestellt. Bitte schließe vorher alle Nero-Anwendungen.`,
      label: 'Wiederherstellen',
      action: async () => {
        const res = await api.restoreBackup(name);
        toast(res.ok ? res.message || 'Backup wiederhergestellt.' : res.error || 'Wiederherstellung fehlgeschlagen.', res.ok ? 'ok' : 'err');
        await refresh();
        void refreshUpdates();
      },
    });
  }

  async function handleBackup() {
    setBusyKey('backup');
    const res = await api.createBackup();
    toast(res.ok ? res.message || 'Backup erstellt.' : res.error || 'Backup fehlgeschlagen.', res.ok ? 'ok' : 'err');
    setBusyKey(null);
    await refresh();
  }

  function toggleQuickTheme() {
    persistSettings({ theme: settings.theme === 'light' ? 'dark' : 'light' });
  }

  /* ------------------------- Kontext für Seiten ------------------------- */

  const ctx: LauncherCtx = {
    page,
    selectedAppId,
    status,
    apps,
    recents,
    extras,
    settings,
    config,
    device,
    updates,
    busyKey,
    forceCloseId,
    query,
    files,
    filesLoading,
    setQuery,
    navigate,
    refresh,
    refreshUpdates,
    toast,
    launchApp: (app) => void handleLaunch(app),
    closeApp: (app, force) => void handleClose(app, force),
    operateApp: handleOperate,
    selectExe: (app) => void handleSelectExe(app),
    revealApp: (app) => void handleReveal(app),
    askUninstall,
    selectReleaseDir: () => void handleSelectReleaseDir(),
    toggleFavorite: (appId) => void handleFavoriteApp(appId),
    openRecent: (entry) => void handleOpenRecent(entry),
    toggleRecentFavorite: (entry) => void handleToggleRecentFavorite(entry),
    removeRecent: (entry) => void handleRemoveRecent(entry),
    askClearRecents,
    openFile: (f) => void handleOpenFile(f),
    revealPath: (p) => void openPathFolder(p),
    updateExtraItem: (id, patch) => void handleExtraPatch(id, patch),
    launchExtra: (ex) => void handleLaunchExtra(ex),
    closeExtra: (ex) => void handleCloseExtra(ex),
    askRemoveExtra,
    openAddExtra: () => void handlePickExtra(),
    openScanExtras: () => void handleScanExtras(),
    scanExtras: scanExtras
      ? { apps: scanExtras.apps, durationMs: scanExtras.durationMs, errors: scanExtras.errors }
      : null,
    openEditExtra: (ex) =>
      setExtraDialog({ mode: 'edit', id: ex.id, name: ex.name, path: ex.path, args: ex.args || '', kind: ex.kind }),
    createBackup: () => void handleBackup(),
    askRestore,
    persistSettings,
    persistConfig,
  };

  /* ------------------------- Kommandosuche ------------------------- */

  const paletteEntries: PaletteEntry[] = useMemo(() => {
    const q = paletteQuery.trim().toLowerCase();
    const match = (s: string) => !q || s.toLowerCase().includes(q);
    const entries: PaletteEntry[] = [];
    for (const p of PALETTE_PAGES) {
      if (match(p.label) || match(p.hint)) {
        entries.push({
          key: `page:${p.id}`,
          group: 'Navigation',
          title: p.label,
          subtitle: p.hint,
          icon: NAV_META[p.id]?.icon || <LayoutDashboard size={16} />,
          run: () => navigate(p.id),
        });
      }
    }
    for (const a of apps) {
      if (match(a.name) || match(a.description) || a.extensions.some((e) => match(e))) {
        entries.push({
          key: `app:${a.id}`,
          group: 'Programme',
          title: a.name,
          subtitle: `Version ${shortVersion(a.version)} · ${a.installed ? 'installiert' : a.runnable ? 'portabel' : 'nicht installiert'}`,
          icon: <AppGlyph app={a} size={16} tile={30} />,
          run: () => navigate('app', a.id),
        });
      }
    }
    for (const r of recents) {
      if (q && (match(r.name) || match(r.path || ''))) {
        entries.push({
          key: `recent:${r.id}`,
          group: 'Projekte',
          title: r.name,
          subtitle: `${APP_BY_ID[r.app]?.name || r.app} · ${r.path || formatDate(r.updatedAt)}`,
          icon: APP_BY_ID[r.app] ? <AppGlyph app={APP_BY_ID[r.app]} size={15} tile={28} /> : <FolderKanban size={15} />,
          run: () => {
            setPaletteOpen(false);
            void handleOpenRecent(r);
          },
        });
      }
    }
    for (const ex of extras) {
      if (match(ex.name) || match(ex.path)) {
        entries.push({
          key: `extra:${ex.id}`,
          group: 'Spiele & Programme',
          title: ex.name,
          subtitle: `${ex.kind === 'game' ? 'Spiel' : 'Programm'} · ${ex.path}`,
          icon: (
            <span className="palette-extra-icon">
              <ExtraIcon ex={ex} />
            </span>
          ),
          run: () => {
            setPaletteOpen(false);
            void handleLaunchExtra(ex);
          },
        });
      }
    }
    for (const f of paletteFiles) {
      const app = f.app ? APP_BY_ID[f.app] : undefined;
      entries.push({
        key: `file:${f.path}`,
        group: 'Dateien im Nero-Ordner',
        title: f.name,
        subtitle: `${app ? app.name : 'Datei'} · ${formatBytes(f.size)} · ${f.path}`,
        icon: app ? <AppGlyph app={app} size={15} tile={28} /> : <FileText size={15} />,
        run: () => {
          setPaletteOpen(false);
          void handleOpenFile(f);
        },
      });
    }
    if (q) {
      const quick: { label: string; hint: string; icon: React.ReactNode; run: () => void; show: boolean }[] = [
        {
          label: 'Backup erstellen',
          hint: 'Sichert Einstellungen und Anwendungsdaten',
          icon: <Archive size={16} />,
          run: () => {
            setPaletteOpen(false);
            void handleBackup();
          },
          show: host.isDesktop,
        },
        {
          label: 'PC-Erkennung starten',
          hint: 'Vorhandene Nero-Programme finden',
          icon: <FileSearch size={16} />,
          run: () => navigate('discovery'),
          show: host.isDesktop,
        },
        {
          label: 'Design wechseln (Dunkel/Hell)',
          hint: 'Zuletzt verwendetes Theme umschalten',
          icon: settings.theme === 'light' ? <Moon size={16} /> : <Sun size={16} />,
          run: () => {
            setPaletteOpen(false);
            toggleQuickTheme();
          },
          show: true,
        },
      ];
      for (const a of quick) {
        if (a.show && match(a.label)) {
          entries.push({
            key: `action:${a.label}`,
            group: 'Aktionen',
            title: a.label,
            subtitle: a.hint,
            icon: a.icon,
            run: a.run,
          });
        }
      }
    }
    return entries;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paletteQuery, apps, recents, extras, paletteFiles, settings.theme]);

  const groupedPalette = useMemo(() => {
    const groups: { name: string; items: PaletteEntry[] }[] = [];
    for (const e of paletteEntries) {
      let g = groups.find((x) => x.name === e.group);
      if (!g) {
        g = { name: e.group, items: [] };
        groups.push(g);
      }
      g.items.push(e);
    }
    return groups;
  }, [paletteEntries]);

  /* ------------------------- Sidebar & Topbar ------------------------- */

  const installedCount = apps.filter((a) => a.installed || a.runnable).length;
  const pendingUpdates = updates?.pendingUpdates ?? 0;
  const platformLabel = host.isDesktop ? 'Windows' : host.isAndroid ? 'Android' : 'Web-Vorschau';
  const initials = (settings.userName.trim().charAt(0) || 'N').toUpperCase();
  const launcherVersion = apps.find((a) => a.id === 'nerolauncher')?.version || '2.0.0';

  const navGroups: { title: string; items: { id: PageId; label: string; icon: React.ReactNode; badge?: string | number; accent?: boolean }[] }[] = [
    {
      title: 'Übersicht',
      items: [{ id: 'home', label: 'Dashboard', icon: NAV_META.home.icon }],
    },
    {
      title: 'Ökosystem',
      items: [
        { id: 'apps', label: 'Programme', icon: NAV_META.apps.icon, badge: installedCount || undefined },
        { id: 'discovery', label: 'PC-Erkennung', icon: NAV_META.discovery.icon },
        { id: 'updates', label: 'Update-Center', icon: NAV_META.updates.icon, badge: pendingUpdates || undefined, accent: pendingUpdates > 0 },
        { id: 'projects', label: 'Projekte', icon: NAV_META.projects.icon, badge: recents.length || undefined },
        { id: 'extras', label: 'Spiele & Programme', icon: NAV_META.extras.icon, badge: extras.length || undefined },
        { id: 'backup', label: 'Backup', icon: NAV_META.backup.icon },
      ],
    },
    {
      title: 'System',
      items: [{ id: 'settings', label: 'Einstellungen', icon: <SettingsIcon size={17} /> }],
    },
  ];

  function renderPage() {
    switch (page) {
      case 'home':
        return <Dashboard ctx={ctx} />;
      case 'apps':
        return <AppsPage ctx={ctx} />;
      case 'app':
        return <AppDetailPage ctx={ctx} />;
      case 'discovery':
        return <DiscoveryPage ctx={ctx} />;
      case 'updates':
        return <UpdatesPage ctx={ctx} />;
      case 'projects':
        return <ProjectsPage ctx={ctx} />;
      case 'extras':
        return <ExtrasPage ctx={ctx} />;
      case 'backup':
        return <BackupPage ctx={ctx} />;
      case 'settings':
        return <SettingsPage ctx={ctx} />;
      default:
        return <Dashboard ctx={ctx} />;
    }
  }

  return (
    <div className="n-app launcher-shell">
      <div className="shell-body">
        <aside className={`sidebar ${navOpen ? 'open' : ''}`}>
          <button type="button" className="brand" onClick={() => navigate('home')} title="Zur Übersicht">
            <NeroMark size={38} />
            <span className="brand-text">
              <span className="brand-name">NERO</span>
              <span className="brand-sub">Creative &amp; Productivity Ecosystem</span>
            </span>
          </button>

          <nav className="nav" aria-label="Hauptnavigation">
            {navGroups.map((g) => (
              <div key={g.title} className="nav-group">
                <div className="nav-group-title">{g.title}</div>
                {g.items.map((it) => {
                  const active = page === it.id || (it.id === 'apps' && page === 'app');
                  return (
                    <button
                      key={it.id}
                      type="button"
                      className={`nav-item ${active ? 'active' : ''}`}
                      onClick={() => navigate(it.id)}
                    >
                      <span className="nav-icon">{it.icon}</span>
                      <span className="nav-label">{it.label}</span>
                      {it.badge !== undefined && <span className={`nav-badge ${it.accent ? 'accent' : ''}`}>{it.badge}</span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

          <div className="sidebar-foot">
            <button type="button" className="sidebar-profile" onClick={() => navigate('settings')} title="Profil & Einstellungen">
              <span className="profile-avatar">{initials}</span>
              <span className="sidebar-profile-text">
                <strong>{settings.userName || 'Lokales Profil'}</strong>
                <span>Alle Einstellungen · offline</span>
              </span>
              <ChevronRight size={15} />
            </button>
            <div className="sidebar-version">
              <span className="status-dot ok" /> Nero Launcher {shortVersion(launcherVersion)}
              <span className="n-muted">· {platformLabel}</span>
            </div>
          </div>
        </aside>

        {navOpen && <div className="nav-scrim" onClick={() => setNavOpen(false)} />}

        <div className="shell-main">
          <header className="topbar">
            <button type="button" className="n-btn icon ghost topbar-menu" onClick={() => setNavOpen(true)} aria-label="Navigation öffnen">
              <Menu size={18} />
            </button>
            <div className="topbar-title">
              {page === 'app' ? (
                <button type="button" className="cron" onClick={() => navigate('apps')}>
                  Programme <ChevronRight size={13} /> <span>{pageTitle(page, selectedAppId, apps)}</span>
                </button>
              ) : (
                <span>{pageTitle(page, selectedAppId, apps)}</span>
              )}
            </div>
            <button type="button" className="topbar-search" onClick={() => setPaletteOpen(true)}>
              <Search size={15} />
              <span>Programme, Projekte, Dateien oder Befehle suchen …</span>
              <kbd>
                <Command size={11} /> K
              </kbd>
            </button>
            <div className="topbar-actions">
              <button
                type="button"
                className={`topbar-btn ${pendingUpdates > 0 ? 'has-dot' : ''}`}
                title={pendingUpdates > 0 ? `${pendingUpdates} Update(s) verfügbar` : 'Update-Center'}
                onClick={() => navigate('updates')}
              >
                <Download size={17} />
              </button>
              <button
                type="button"
                className="topbar-btn"
                title={settings.theme === 'light' ? 'Zu dunklem Design wechseln' : 'Zu hellem Design wechseln'}
                onClick={toggleQuickTheme}
              >
                {settings.theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
              </button>
              <button type="button" className="topbar-avatar" title="Profil & Einstellungen" onClick={() => navigate('settings')}>
                {initials}
              </button>
            </div>
          </header>

          <main className="page-scroll" ref={mainRef}>
            {renderPage()}
          </main>

          <footer className="statusbar">
            <span className="statusbar-item">
              <span className="status-dot ok" /> Nero Launcher {shortVersion(launcherVersion)}
            </span>
            <span className="statusbar-item n-muted">
              {platformLabel} · lokal &amp; offline
              {config ? ` · Updates: ${config.updateCheck === 'manual' ? 'manuell' : config.updateCheck === 'daily' ? 'täglich' : 'wöchentlich'}` : ''}
            </span>
            <span className="grow" />
            {status?.releaseDirExists === false && host.isDesktop && (
              <span className="statusbar-item warn-text">
                <AlertTriangle size={12} /> Release-Ordner nicht gefunden
              </span>
            )}
            <span className="statusbar-item n-muted">
              {installedCount} von {apps.length} Programmen verfügbar
            </span>
          </footer>
        </div>
      </div>

      {/* Kommandosuche */}
      {paletteOpen && (
        <div className="n-backdrop palette-backdrop" onClick={() => setPaletteOpen(false)}>
          <div className="palette" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Suche und Befehle">
            <div className="palette-input-row">
              <Search size={17} />
              <input
                ref={paletteInputRef}
                type="text"
                value={paletteQuery}
                onChange={(e) => setPaletteQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && paletteEntries.length > 0) {
                    e.preventDefault();
                    paletteEntries[0].run();
                  } else if (e.key === 'Escape') {
                    setPaletteOpen(false);
                  }
                }}
                placeholder="Programme, Projekte, Dateien oder Befehle suchen …"
                aria-label="Kommandosuche"
              />
              <button type="button" className="n-btn icon ghost sm" onClick={() => setPaletteOpen(false)} aria-label="Suche schließen">
                <X size={16} />
              </button>
            </div>
            <div className="palette-results">
              {groupedPalette.length === 0 && !paletteFilesLoading && (
                <div className="palette-empty n-small n-muted">
                  {paletteQuery.trim().length >= 2 && host.isDesktop
                    ? `Keine Treffer für „${paletteQuery.trim()}“ in Navigation, Programmen, Projekten und Dateien.`
                    : 'Keine Treffer. Tippe mindestens zwei Zeichen für die Dateisuche.'}
                </div>
              )}
              {paletteFilesLoading && (
                <div className="palette-empty n-small n-muted">
                  <RefreshCw size={13} className="n-spin" /> Dateisuche läuft …
                </div>
              )}
              {groupedPalette.map((g) => (
                <div key={g.name} className="palette-group">
                  <div className="palette-group-title">{g.name}</div>
                  {g.items.slice(0, 8).map((e) => (
                    <button key={e.key} type="button" className="palette-item" onClick={e.run}>
                      <span className="palette-item-icon">{e.icon}</span>
                      <span className="palette-item-text">
                        <strong>{e.title}</strong>
                        <span className="n-small n-muted">{e.subtitle}</span>
                      </span>
                      <ArrowRight size={14} />
                    </button>
                  ))}
                </div>
              ))}
            </div>
            <div className="palette-foot n-small n-muted">
              <span>
                <kbd>Enter</kbd> ersten Treffer öffnen
              </span>
              <span>
                <kbd>Esc</kbd> schließen
              </span>
              <span>
                <kbd>Strg</kbd> + <kbd>K</kbd> Suche umschalten
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Toasts */}
      {toasts.length > 0 && (
        <div className="n-toasts">
          {toasts.map((t) => (
            <div key={t.id} className={`n-toast ${t.kind === 'ok' ? '' : t.kind}`}>
              <span className="toast-icon">
                {t.kind === 'ok' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
              </span>
              <span>{t.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Bestätigungsdialog */}
      {confirm && (
        <Modal
          title={confirm.title}
          onClose={() => setConfirm(null)}
          foot={
            <>
              <button type="button" className="n-btn" onClick={() => setConfirm(null)}>
                Abbrechen
              </button>
              <button
                type="button"
                className={`n-btn ${confirm.danger ? 'danger' : 'primary'}`}
                onClick={() => {
                  const action = confirm.action;
                  setConfirm(null);
                  void action();
                }}
              >
                {confirm.label}
              </button>
            </>
          }
        >
          <p>{confirm.text}</p>
        </Modal>
      )}

      {/* Dialog: Spiel oder Programm */}
      {extraDialog && (
        <Modal
          title={extraDialog.mode === 'add' ? 'Spiel oder Programm hinzufügen' : 'Eintrag bearbeiten'}
          onClose={() => setExtraDialog(null)}
          foot={
            <>
              <button type="button" className="n-btn" onClick={() => setExtraDialog(null)}>
                Abbrechen
              </button>
              <button type="button" className="n-btn primary" onClick={() => void saveExtraDialog()}>
                {extraDialog.mode === 'add' ? 'Hinzufügen' : 'Speichern'}
              </button>
            </>
          }
        >
          <div className="extra-form">
            <div className="n-field">
              <label htmlFor="extra-path">Datei (.exe, .lnk, .bat, .cmd)</label>
              <div className="n-row">
                <input
                  id="extra-path"
                  className="n-input n-mono"
                  value={extraDialog.path}
                  onChange={(e) => setExtraDialog({ ...extraDialog, path: e.target.value })}
                  placeholder="C:\...\Spiel.exe"
                />
                <button type="button" className="n-btn" onClick={() => void chooseExtraFile()}>
                  <FolderOpen size={14} /> Datei wählen
                </button>
              </div>
            </div>
            <div className="n-field">
              <label htmlFor="extra-name">Name</label>
              <input
                id="extra-name"
                className="n-input"
                value={extraDialog.name}
                onChange={(e) => setExtraDialog({ ...extraDialog, name: e.target.value })}
                placeholder="Name im Launcher"
              />
            </div>
            <div className="n-field">
              <label>Art</label>
              <div className="segmented">
                <button
                  type="button"
                  className={`n-btn ${extraDialog.kind === 'game' ? 'active' : ''}`}
                  onClick={() => setExtraDialog({ ...extraDialog, kind: 'game' })}
                >
                  <Gamepad2 size={15} /> Spiel
                </button>
                <button
                  type="button"
                  className={`n-btn ${extraDialog.kind === 'program' ? 'active' : ''}`}
                  onClick={() => setExtraDialog({ ...extraDialog, kind: 'program' })}
                >
                  <AppWindow size={15} /> Programm
                </button>
              </div>
            </div>
            <div className="n-field">
              <label htmlFor="extra-args">Argumente (optional, nur für .exe)</label>
              <input
                id="extra-args"
                className="n-input n-mono"
                value={extraDialog.args}
                onChange={(e) => setExtraDialog({ ...extraDialog, args: e.target.value })}
                placeholder='z. B. --fullscreen "Mein Spiel"'
              />
            </div>
          </div>
        </Modal>
      )}

      {/* Dialog: PC nach Spielen & Programmen scannen */}
      {scanExtras && (
        <Modal
          title="PC nach Spielen & Programmen scannen"
          onClose={() => setScanExtras(null)}
          foot={
            scanExtras.status === 'done' ? (
              <>
                <button type="button" className="n-btn" onClick={() => setScanExtras(null)} disabled={scanExtras.busy}>
                  Abbrechen
                </button>
                <button
                  type="button"
                  className="n-btn primary"
                  onClick={() => void handleScanAdd()}
                  disabled={scanExtras.busy || scanExtras.apps.length === 0}
                >
                  {scanExtras.busy ? <RefreshCw size={14} className="n-spin" /> : <Plus size={14} />} Ausgewählte hinzufügen
                </button>
              </>
            ) : undefined
          }
        >
          <div className="scan-extras">
            {scanExtras.status === 'scanning' && (
              <div className="loading-line">
                <RefreshCw size={15} className="n-spin" /> Startmenü, Desktop und Windows-Registry werden durchsucht …
              </div>
            )}
            {scanExtras.status === 'error' && (
              <div className="n-small err-text">{scanExtras.error || 'Scan fehlgeschlagen.'}</div>
            )}
            {scanExtras.status === 'done' && (
              <>
                <div className="n-small n-muted">
                  {scanExtras.apps.length} Programme und Spiele gefunden ({scanExtras.durationMs} ms). Der Scan liest nur
                  Verknüpfungen und Registrierung; nichts wird gestartet oder verändert.
                </div>
                {scanExtras.errors.length > 0 && (
                  <div className="n-small n-muted">Hinweise: {scanExtras.errors.join(' · ')}</div>
                )}
                {scanExtras.apps.length === 0 ? (
                  <div className="n-small n-muted">Keine Programme gefunden.</div>
                ) : (
                  <>
                    <div className="scan-extras-bar">
                      <input
                        className="n-input"
                        placeholder="Filtern nach Name …"
                        value={scanExtras.query}
                        onChange={(e) => setScanExtras({ ...scanExtras, query: e.target.value })}
                      />
                      <button
                        type="button"
                        className="n-btn sm"
                        onClick={() => {
                          const known = new Set((status?.extras || []).map((x) => scanKey({ target: x.path, args: x.args })));
                          const next: Record<string, boolean> = {};
                          for (const a of scanExtras.apps) if (!a.already && !known.has(scanKey(a))) next[scanKey(a)] = true;
                          setScanExtras({ ...scanExtras, selected: next });
                        }}
                      >
                        Alle wählen
                      </button>
                      <button
                        type="button"
                        className="n-btn sm"
                        onClick={() => setScanExtras({ ...scanExtras, selected: {} })}
                      >
                        Keine
                      </button>
                    </div>
                    <div className="scan-extras-list">
                      {scanExtras.apps
                        .filter((a) => {
                          const q = scanExtras.query.trim().toLowerCase();
                          return !q || `${a.name} ${a.target} ${a.source}`.toLowerCase().includes(q);
                        })
                        .map((a) => {
                          const key = scanKey(a);
                          const checked = !!scanExtras.selected[key];
                          const alreadyInList = a.already || (status?.extras || []).some((x) => scanKey({ target: x.path, args: x.args }) === key);
                          return (
                            <label key={key} className={`scan-extras-row ${alreadyInList ? 'already' : ''}`}>
                              <input
                                type="checkbox"
                                checked={checked || alreadyInList}
                                disabled={alreadyInList}
                                onChange={(e) =>
                                  setScanExtras({
                                    ...scanExtras,
                                    selected: { ...scanExtras.selected, [key]: e.target.checked },
                                  })
                                }
                              />
                              <span className="scan-extras-icon">
                                {a.kind === 'game' ? <Gamepad2 size={16} /> : <AppWindow size={16} />}
                              </span>
                              <span className="scan-extras-main">
                                <span className="scan-extras-name">
                                  <strong>{a.name}</strong>
                                  <span className="n-badge">{a.kind === 'game' ? 'Spiel' : 'Programm'}</span>
                                  {alreadyInList && <span className="n-badge ok">Bereits vorhanden</span>}
                                </span>
                                <span className="n-small n-muted n-mono scan-extras-path" title={a.target}>
                                  {a.target}
                                </span>
                                <span className="n-small n-muted">
                                  {a.source}
                                  {a.folder ? ` · ${a.folder}` : ''}
                                  {a.publisher ? ` · ${a.publisher}` : ''}
                                </span>
                              </span>
                            </label>
                          );
                        })}
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </Modal>
      )}

      {/* Splashscreen */}
      {splashVisible && <Splash leaving={splashLeaving} onDismiss={hideSplash} />}
    </div>
  );
}
