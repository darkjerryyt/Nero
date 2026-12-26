import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppWindow,
  Archive,
  AlertTriangle,
  ArrowRight,
  Gamepad2,
  Paintbrush,
  Pencil,
  Plus,
  Boxes,
  CheckCircle2,
  Clapperboard,
  Clock,
  Download,
  FileSearch,
  FileText,
  FolderKanban,
  FolderOpen,
  HardDrive,
  History,
  Info,
  LayoutDashboard,
  Moon,
  NotebookPen,
  Palette,
  Play,
  Power,
  Presentation,
  RefreshCw,
  RotateCcw,
  Search,
  Settings as SettingsIcon,
  Sparkles,
  Star,
  Sun,
  Table2,
  Trash2,
  Wrench,
  X,
  Zap,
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
import { APPS, APP_BY_ID, type AppDefinition } from './apps';
import * as api from './launcher-api';
import type { AppStatus, ExtraItem, FoundFile, LauncherState } from './launcher-api';

const log = createLogger('launcher');

type TabId = 'home' | 'projects' | 'apps' | 'extras' | 'backup' | 'settings';

interface ToastItem {
  id: number;
  message: string;
  kind: 'ok' | 'err' | 'warn';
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

const NEWS = [
  {
    date: 'Dezember 2026',
    title: 'Neu: NeroEdit und der Spiele- & Programm-Launcher',
    text: 'NeroEdit 1.0.0 ergänzt die Suite um Bildbearbeitung mit Ebenen, Auswahlwerkzeugen, Pinseln, Filtern und dem .neroedit-Format. Im neuen Tab „Spiele & Programme“ lassen sich eigene Spiele und Programme hinzufügen, starten, schließen und verwalten.',
  },
  {
    date: 'Dezember 2026',
    title: 'NERO ECOSYSTEM 1.0.0 veröffentlicht',
    text: 'NeroText, NeroTabelle, NeroNotizen, NeroSlides und NeroEdit starten in Version 1.0.0. NeroCut (0.3.1 / Android 0.1.1) und NeroPrint (1.1.0) sind über den Launcher integriert.',
  },
  {
    date: 'Dezember 2026',
    title: 'Gemeinsame Plattform',
    text: 'Einheitliches Design mit Neon-Grün, zentrale Einstellungen, gemeinsamer Verlauf, Autosaves und Backup. Alle Daten bleiben lokal und offline nutzbar.',
  },
  {
    date: 'Dezember 2026',
    title: 'Windows & Android',
    text: 'Jede Anwendung erscheint als Windows-Installer und als Android-APK. Der Launcher öffnet Projekte mit der passenden Anwendung.',
  },
];

function AppGlyph({ app, size = 22 }: { app: AppDefinition; size?: number }) {
  const Icon =
    app.iconKey === 'text'
      ? FileText
      : app.iconKey === 'table'
        ? Table2
        : app.iconKey === 'notes'
          ? NotebookPen
          : app.iconKey === 'slides'
            ? Presentation
            : app.iconKey === 'edit'
              ? Paintbrush
              : app.iconKey === 'cut'
                ? Clapperboard
                : Boxes;
  return (
    <span className="app-glyph" style={{ ['--tile-accent' as string]: app.accent }}>
      <Icon size={size} />
    </span>
  );
}

function shortVersion(v: string | null | undefined): string {
  if (!v) return '';
  const parts = v.trim().replace(/^v/i, '').split('.');
  while (parts.length > 3 && parts[parts.length - 1] === '0') parts.pop();
  return parts.slice(0, 3).join('.');
}

function versionsDiffer(installed: string | null | undefined, target: string): boolean {
  if (!installed) return false;
  const a = installed.trim().replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const b = target.trim().replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(a.length, b.length, 3);
  for (let i = 0; i < len; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return true;
  return false;
}

function statusLabel(app: AppStatus): { text: string; cls: string } {
  if (!host.isDesktop) {
    return app.installed ? { text: 'Installiert', cls: 'ok' } : { text: 'Nicht installiert', cls: '' };
  }
  if (app.installed) return { text: 'Installiert', cls: 'ok' };
  if (app.runnable) return { text: 'Startbereit (portabel)', cls: 'ok' };
  return { text: 'Nicht installiert', cls: '' };
}

function Tile({
  app,
  favorite,
  busy,
  onFavorite,
  onLaunch,
  onManage,
  onInstall,
}: {
  app: AppStatus;
  favorite: boolean;
  busy: boolean;
  onFavorite: () => void;
  onLaunch: () => void;
  onManage: () => void;
  onInstall: () => void;
}) {
  const st = statusLabel(app);
  const canLaunch = app.runnable;
  const canInstall = app.installerAvailable || app.portableAvailable;
  return (
    <div className={`n-card app-tile ${app.running ? 'running' : ''}`}>
      <div className="tile-top">
        <AppGlyph app={app} size={26} />
        <div className="tile-heading">
          <div className="tile-name">{app.name}</div>
          <div className="tile-versions">
            <span className="n-badge">v{app.version}</span>
            <span className={`n-badge ${st.cls}`}>
              <span className="status-dot" />
              {st.text}
            </span>
            {app.running && <span className="n-badge ok">Läuft</span>}
          </div>
        </div>
        <button
          type="button"
          className={`n-btn icon ghost ${favorite ? 'fav' : ''}`}
          title={favorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
          onClick={onFavorite}
        >
          <Star size={16} fill={favorite ? 'currentColor' : 'none'} />
        </button>
      </div>
      <p className="tile-desc">{app.description}</p>
      <div className="tile-meta n-small n-muted">
        {app.sizeBytes > 0 && (
          <span>
            <HardDrive size={12} /> {formatBytes(app.sizeBytes)}
          </span>
        )}
        <span>
          <Zap size={12} /> {app.apk ? 'Windows + Android' : 'Windows'}
        </span>
      </div>
      <div className="tile-actions">
        <button type="button" className="n-btn primary" disabled={!canLaunch || busy} onClick={onLaunch}>
          {busy ? <RefreshCw size={15} className="n-spin" /> : <Play size={15} />}
          Starten
        </button>
        {!app.installed && !app.runnable && canInstall && (
          <button type="button" className="n-btn" disabled={busy} onClick={onInstall}>
            <Download size={15} /> Installieren
          </button>
        )}
        <button type="button" className="n-btn ghost" onClick={onManage}>
          Verwalten <ArrowRight size={14} />
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState<TabId>('home');
  const [status, setStatus] = useState<LauncherState | null>(null);
  const [recents, setRecents] = useState<RecentEntry[]>([]);
  const [settings, setSettings] = useState<NeroSettings>(() => getSettings());
  const [query, setQuery] = useState('');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [forceCloseId, setForceCloseId] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [files, setFiles] = useState<FoundFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [extraFilter, setExtraFilter] = useState<'all' | 'game' | 'program'>('all');
  const [extraDialog, setExtraDialog] = useState<ExtraDialogState | null>(null);
  const toastSeq = useRef(1);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const toast = useCallback((message: string, kind: ToastItem['kind'] = 'ok') => {
    const id = toastSeq.current++;
    setToasts((prev) => [...prev.slice(-3), { id, message, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4800);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [st, rc] = await Promise.all([api.loadStatus(), getRecents()]);
      setStatus(st);
      setRecents(rc);
    } catch (e) {
      log.error('Status konnte nicht geladen werden', e);
    }
  }, []);

  useEffect(() => {
    setSettings(getSettings());
    void refresh();
    const timer = setInterval(() => {
      if (host.isDesktop) void refresh();
    }, 5000);
    return () => clearInterval(timer);
  }, [refresh]);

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

  const apps: AppStatus[] = status?.apps ?? APPS.map((a) => ({ ...a, installed: false, runnable: false, running: false, exePath: null, installDir: null, installedVersion: null, sizeBytes: 0, source: 'none', uninstaller: null, installerPath: null, installerAvailable: false, portableAvailable: false, apkPath: null }));

  const extras: ExtraItem[] = status?.extras ?? [];
  const filterExtra = (list: ExtraItem[]): ExtraItem[] => {
    const k = extraFilter;
    const q = query.trim().toLowerCase();
    return list.filter((e) => {
      if (k === 'game' && e.kind !== 'game') return false;
      if (k === 'program' && e.kind !== 'program') return false;
      if (!q) return true;
      return e.name.toLowerCase().includes(q) || e.path.toLowerCase().includes(q) || (e.args || '').toLowerCase().includes(q);
    });
  };
  const favoriteIds = settings.favorites;
  const installedCount = apps.filter((a) => a.installed || a.runnable).length;
  const favoriteApps = apps.filter((a) => favoriteIds.includes(a.id as NeroSettings['favorites'][number]));

  const filteredApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return apps;
    return apps.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.extensions.some((e) => e.includes(q)),
    );
  }, [apps, query]);

  const filteredRecents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return recents.filter((r) => {
      if (projectFilter !== 'all' && r.app !== projectFilter) return false;
      if (!q) return true;
      return r.name.toLowerCase().includes(q) || (r.path || '').toLowerCase().includes(q) || r.app.includes(q);
    });
  }, [recents, projectFilter, query]);

  const recentCounts = useMemo(() => {
    const counts: Record<string, number> = { all: recents.length };
    for (const a of APPS) counts[a.id] = 0;
    for (const r of recents) counts[r.app] = (counts[r.app] || 0) + 1;
    return counts;
  }, [recents]);

  /* ------------------------- Aktionen ------------------------- */

  async function handleLaunch(app: AppStatus) {
    setBusyKey(`launch:${app.id}`);
    const res = await api.launchApp(app.id);
    if (!res.ok) {
      if (res.error && res.error.startsWith('app_not_installed')) {
        toast(`${app.name} ist noch nicht installiert. Öffne „Programme“ und installiere die App.`, 'warn');
        setTab('apps');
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
        toast(`${app ? app.name : entry.app} ist nicht installiert. Bitte zuerst im Tab „Programme“ installieren.`, 'warn');
        setTab('apps');
      } else {
        toast(res.error || 'Projekt konnte nicht geöffnet werden.', 'err');
      }
    } else {
      toast(`${entry.name} wird geöffnet …`);
      setTimeout(() => void refresh(), 1200);
    }
    setBusyKey(null);
  }

  async function handleOperate(app: AppStatus, action: 'install' | 'update' | 'repair' | 'uninstall') {
    setBusyKey(`${action}:${app.id}`);
    const res = await api.operateApp(app.id, action);
    if (res.ok) {
      toast(res.message || 'Aktion abgeschlossen.');
    } else {
      toast(res.error || 'Aktion fehlgeschlagen.', 'err');
    }
    setBusyKey(null);
    await refresh();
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
  }

  async function handleSelectExe(app: AppStatus) {
    const res = await api.selectExe(app.id);
    if (res.cancelled) return;
    if (res.ok) toast(`Programmdatei für ${app.name} gesetzt.`);
    else toast(res.error || 'Pfad konnte nicht gesetzt werden.', 'err');
    await refresh();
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

  async function handleExtraPatch(id: string, patch: api.ExtraPatch) {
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

  function askRemoveExtra(ex: ExtraItem) {
    setConfirm({
      title: 'Eintrag entfernen',
      text: `„${ex.name}“ wird aus dem Spiele- & Programm-Launcher entfernt. Die Datei selbst bleibt auf dem Computer erhalten.`,
      label: 'Entfernen',
      danger: true,
      action: async () => {
        const res = await api.removeExtra(ex.id);
        toast(res.ok ? res.message || 'Eintrag entfernt.' : res.error || 'Entfernen fehlgeschlagen.', res.ok ? 'ok' : 'err');
        await refresh();
      },
    });
  }

  async function handleReveal(app: AppStatus) {
    const res = await api.revealApp(app.id);
    if (!res.ok) toast(res.error || 'Pfad nicht gefunden.', 'warn');
  }

  function persistSettings(patch: Partial<NeroSettings>) {
    const next = { ...settingsRef.current, ...patch };
    setSettings(next);
    applyTheme(next);
    void updateSettings(patch).then((saved) => setSettings(saved));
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
      text: projectFilter === 'all' ? 'Alle zuletzt verwendeten Projekte werden aus dem Verlauf entfernt. Die Dateien selbst bleiben erhalten.' : 'Alle Einträge dieser Anwendung werden aus dem Verlauf entfernt. Die Dateien selbst bleiben erhalten.',
      label: 'Verlauf löschen',
      danger: true,
      action: async () => {
        await clearRecents(projectFilter === 'all' ? undefined : (projectFilter as RecentEntry['app']));
        setRecents(await getRecents());
        toast('Verlauf gelöscht.');
      },
    });
  }

  function askUninstall(app: AppStatus) {
    setConfirm({
      title: `${app.name} deinstallieren`,
      text: `Das Programm ${app.name} (Version ${shortVersion(app.installedVersion) || app.version}) wird von diesem Computer entfernt. Dokumente und Einstellungen bleiben erhalten.`,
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
      text: `Die Einstellungen, der Verlauf und Autosaves werden aus „${name}“ wiederhergestellt. Bitte schließe vorher alle Nero-Anwendungen.`,
      label: 'Wiederherstellen',
      action: async () => {
        const res = await api.restoreBackup(name);
        toast(res.ok ? res.message || 'Backup wiederhergestellt.' : res.error || 'Wiederherstellung fehlgeschlagen.', res.ok ? 'ok' : 'err');
        await refresh();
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

  const themeMode = settings.theme;
  const effectiveDark = document.documentElement.dataset.theme !== 'light';

  function toggleQuickTheme() {
    persistSettings({ theme: effectiveDark ? 'light' : 'dark' });
  }

  /* ------------------------- Rendering ------------------------- */

  const tabItems: { id: TabId; label: string; icon: JSX.Element; badge?: number }[] = [
    { id: 'home', label: 'Übersicht', icon: <LayoutDashboard size={16} /> },
    { id: 'projects', label: 'Projekte', icon: <FolderKanban size={16} />, badge: recents.length },
    { id: 'apps', label: 'Programme', icon: <Boxes size={16} /> },
    { id: 'extras', label: 'Spiele & Programme', icon: <Gamepad2 size={16} />, badge: extras.length },
    { id: 'backup', label: 'Backup', icon: <Archive size={16} /> },
    { id: 'settings', label: 'Einstellungen', icon: <SettingsIcon size={16} /> },
  ];

  return (
    <div className="n-app launcher">
      <header className="n-titlebar">
        <div className="n-brand">
          <span className="n-logo">N</span>
          <span>Nero Launcher</span>
          <span className="n-brand-sub brand-eco">NERO ECOSYSTEM</span>
        </div>
        <div className="launcher-search">
          <Search size={15} />
          <input
            className="n-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Programme, Projekte, Dateien suchen …"
            aria-label="Suche"
          />
          {query && (
            <button type="button" className="search-clear" onClick={() => setQuery('')} title="Suche leeren">
              <X size={14} />
            </button>
          )}
        </div>
        <div className="n-titlebar-right">
          <button type="button" className="n-btn icon ghost" title="Theme wechseln" onClick={toggleQuickTheme}>
            {effectiveDark ? <Sun size={16} /> : <Moon size={16} />}
          </button>
          <button type="button" className="n-btn icon ghost" title="Einstellungen" onClick={() => setTab('settings')}>
            <SettingsIcon size={16} />
          </button>
        </div>
      </header>

      <nav className="n-tabs launcher-tabs">
        {tabItems.map((t) => (
          <button key={t.id} type="button" className={`n-tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
            {t.icon}
            {t.label}
            {typeof t.badge === 'number' && t.badge > 0 && <span className="tab-badge">{t.badge}</span>}
          </button>
        ))}
      </nav>

      <main className="n-content launcher-content">
        {/* ============================ ÜBERSICHT ============================ */}
        {tab === 'home' && (
          <div className="page">
            <section className="hero">
              <div>
                <div className="hero-kicker">
                  <Sparkles size={14} /> NERO ECOSYSTEM
                </div>
                <h1>
                  Willkommen{settings.userName ? `, ${settings.userName}` : ''}.
                </h1>
                <p className="n-muted">
                  Eine Suite für Dokumente, Tabellen, Notizen, Präsentationen, Videoschnitt und 3D-Druck – lokal, offline und
                  miteinander verbunden.
                </p>
              </div>
              <div className="hero-stats">
                <div className="stat-card">
                  <div className="stat-value">
                    {installedCount}
                    <span className="stat-total">/ {apps.length}</span>
                  </div>
                  <div className="stat-label">Programme verfügbar</div>
                </div>
                <div className="stat-card">
                  <div className="stat-value">{recents.length}</div>
                  <div className="stat-label">Projekte im Verlauf</div>
                </div>
                <div className="stat-card">
                  <div className="stat-value">{favoriteIds.length}</div>
                  <div className="stat-label">Favoriten</div>
                </div>
                <div className="stat-card">
                  <div className="stat-value">{extras.length}</div>
                  <div className="stat-label">Spiele & Programme</div>
                </div>
              </div>
            </section>

            {query.trim() ? (
              <>
                <section>
                  <div className="section-head">
                    <h2>Programme ({filteredApps.length})</h2>
                  </div>
                  {filteredApps.length === 0 ? (
                    <div className="n-empty">
                      <div className="n-empty-icon">
                        <Search size={22} />
                      </div>
                      Keine Programme für „{query}“ gefunden.
                    </div>
                  ) : (
                    <div className="tile-grid">
                      {filteredApps.map((a) => (
                        <Tile
                          key={a.id}
                          app={a}
                          favorite={favoriteIds.includes(a.id as NeroSettings['favorites'][number])}
                          busy={busyKey === `launch:${a.id}`}
                          onFavorite={() => void handleFavoriteApp(a.id)}
                          onLaunch={() => void handleLaunch(a)}
                          onManage={() => setTab('apps')}
                          onInstall={() => void handleOperate(a, 'install')}
                        />
                      ))}
                    </div>
                  )}
                </section>
                <section>
                  <div className="section-head">
                    <h2>Projekte ({filteredRecents.length})</h2>
                    <button type="button" className="n-btn ghost sm" onClick={() => setTab('projects')}>
                      Alle anzeigen <ArrowRight size={14} />
                    </button>
                  </div>
                  {filteredRecents.length === 0 ? (
                    <div className="n-empty">Keine passenden Projekte im Verlauf.</div>
                  ) : (
                    <div className="recent-list n-panel">
                      {filteredRecents.slice(0, 6).map((r) => (
                        <RecentRow
                          key={r.id}
                          entry={r}
                          busy={busyKey === `recent:${r.id}`}
                          onOpen={() => void handleOpenRecent(r)}
                          onFavorite={() => void handleToggleRecentFavorite(r)}
                          onRemove={() => void handleRemoveRecent(r)}
                        />
                      ))}
                    </div>
                  )}
                </section>
                {host.isDesktop && (
                  <section>
                    <div className="section-head">
                      <h2>
                        Dateien im Nero-Ordner {filesLoading ? '…' : `(${files.length})`}
                      </h2>
                    </div>
                    <FileResults files={files} loading={filesLoading} query={query} onOpen={(f) => (f.app ? void handleOpenFile(f) : undefined)} onReveal={(f) => void openPathFolder(f.path)} />
                  </section>
                )}
              </>
            ) : (
              <>
                {favoriteApps.length > 0 && (
                  <section>
                    <div className="section-head">
                      <h2>
                        <Star size={17} /> Favoriten
                      </h2>
                    </div>
                    <div className="tile-grid">
                      {favoriteApps.map((a) => (
                        <Tile
                          key={a.id}
                          app={a}
                          favorite
                          busy={busyKey === `launch:${a.id}`}
                          onFavorite={() => void handleFavoriteApp(a.id)}
                          onLaunch={() => void handleLaunch(a)}
                          onManage={() => setTab('apps')}
                          onInstall={() => void handleOperate(a, 'install')}
                        />
                      ))}
                    </div>
                  </section>
                )}

                <section>
                  <div className="section-head">
                    <h2>Alle Programme</h2>
                    <span className="n-small n-muted">{apps.length} Anwendungen · Windows & Android</span>
                  </div>
                  <div className="tile-grid">
                    {apps.map((a) => (
                      <Tile
                        key={a.id}
                        app={a}
                        favorite={favoriteIds.includes(a.id as NeroSettings['favorites'][number])}
                        busy={busyKey === `launch:${a.id}`}
                        onFavorite={() => void handleFavoriteApp(a.id)}
                        onLaunch={() => void handleLaunch(a)}
                        onManage={() => setTab('apps')}
                        onInstall={() => void handleOperate(a, 'install')}
                      />
                    ))}
                  </div>
                </section>

                <div className="home-columns">
                  <section className="home-col-wide">
                    <div className="section-head">
                      <h2>
                        <History size={17} /> Zuletzt verwendete Projekte
                      </h2>
                      {recents.length > 0 && (
                        <button type="button" className="n-btn ghost sm" onClick={() => setTab('projects')}>
                          Alle anzeigen <ArrowRight size={14} />
                        </button>
                      )}
                    </div>
                    {recents.length === 0 ? (
                      <div className="n-empty n-panel">
                        <div className="n-empty-icon">
                          <FolderKanban size={22} />
                        </div>
                        <div>Noch keine Projekte. Starte eine Anwendung und speichere dein erstes Dokument.</div>
                      </div>
                    ) : (
                      <div className="recent-list n-panel">
                        {recents.slice(0, 6).map((r) => (
                          <RecentRow
                            key={r.id}
                            entry={r}
                            busy={busyKey === `recent:${r.id}`}
                            onOpen={() => void handleOpenRecent(r)}
                            onFavorite={() => void handleToggleRecentFavorite(r)}
                            onRemove={() => void handleRemoveRecent(r)}
                          />
                        ))}
                      </div>
                    )}
                  </section>
                  <section className="home-col">
                    <div className="section-head">
                      <h2>
                        <Sparkles size={17} /> Neuigkeiten
                      </h2>
                    </div>
                    <div className="news-list">
                      {NEWS.map((n) => (
                        <article key={n.title} className="news-item n-panel">
                          <div className="n-small n-accent news-date">{n.date}</div>
                          <h3>{n.title}</h3>
                          <p className="n-muted n-small">{n.text}</p>
                        </article>
                      ))}
                    </div>
                  </section>
                </div>
              </>
            )}
          </div>
        )}

        {/* ============================ PROJEKTE ============================ */}
        {tab === 'projects' && (
          <div className="page">
            <div className="page-head">
              <div>
                <h1>Projekte</h1>
                <p className="n-muted">
                  Alle zuletzt verwendeten Projekte aus NeroEdit, NeroText, NeroTabelle, NeroNotizen, NeroSlides, NeroCut und
                  NeroPrint an einem Ort. Klicke auf ein Projekt, um es in der passenden Anwendung zu öffnen.
                </p>
              </div>
              {recents.length > 0 && (
                <button type="button" className="n-btn danger" onClick={askClearRecents}>
                  <Trash2 size={15} /> Verlauf löschen
                </button>
              )}
            </div>

            <div className="filter-row">
              <button type="button" className={`filter-chip ${projectFilter === 'all' ? 'active' : ''}`} onClick={() => setProjectFilter('all')}>
                Alle <span>{recentCounts.all}</span>
              </button>
              {APPS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className={`filter-chip ${projectFilter === a.id ? 'active' : ''}`}
                  onClick={() => setProjectFilter(a.id)}
                >
                  {a.name} <span>{recentCounts[a.id] || 0}</span>
                </button>
              ))}
            </div>

            {filteredRecents.length === 0 ? (
              <div className="n-empty n-panel">
                <div className="n-empty-icon">
                  <FolderKanban size={24} />
                </div>
                <div>
                  {recents.length === 0
                    ? 'Noch keine Projekte im Verlauf. Gespeicherte Dokumente erscheinen automatisch hier.'
                    : 'Keine Projekte für diesen Filter.'}
                </div>
              </div>
            ) : (
              <div className="recent-list n-panel">
                {filteredRecents.map((r) => (
                  <RecentRow
                    key={r.id}
                    entry={r}
                    busy={busyKey === `recent:${r.id}`}
                    onOpen={() => void handleOpenRecent(r)}
                    onFavorite={() => void handleToggleRecentFavorite(r)}
                    onRemove={() => void handleRemoveRecent(r)}
                    showPath
                  />
                ))}
              </div>
            )}

            {host.isDesktop && (
              <section className="files-section">
                <div className="section-head">
                  <h2>
                    <FileSearch size={17} /> Dateien im Nero-Ordner durchsuchen
                  </h2>
                </div>
                {query.trim().length < 2 ? (
                  <div className="n-panel n-muted n-small">
                    Gib oben in der Suche mindestens zwei Zeichen ein, um Dateien in <span className="n-mono">{status?.docsDir || 'Dokumente/NeroEcosystem'}</span> zu
                    finden (z. B. „nerotext“, „Tabelle“, „Bericht“).
                  </div>
                ) : (
                  <FileResults
                    files={files}
                    loading={filesLoading}
                    query={query}
                    onOpen={(f) => (f.app ? void handleOpenFile(f) : undefined)}
                    onReveal={(f) => void openPathFolder(f.path)}
                  />
                )}
              </section>
            )}
          </div>
        )}

        {/* ============================ PROGRAMME ============================ */}
        {tab === 'apps' && (
          <div className="page">
            <div className="page-head">
              <div>
                <h1>Programmverwaltung</h1>
                <p className="n-muted">
                  Programme starten, schließen, installieren, aktualisieren, reparieren und deinstallieren. Pfade, Versionen und
                  Speicherplatz werden live von diesem Computer gelesen.
                </p>
              </div>
            </div>

            {host.isDesktop && (
              <div className="release-banner n-panel">
                <div className="release-info">
                  <div className="release-title">
                    <FolderOpen size={16} /> Release-Ordner (Windows-Installer)
                    <span className={`n-badge ${status?.releaseDirExists ? 'ok' : 'warn'}`}>
                      {status?.releaseDirExists ? 'Gefunden' : 'Nicht gefunden'}
                    </span>
                  </div>
                  <div className="n-mono n-small n-muted release-path">{status?.releaseDir || '–'}</div>
                  {!status?.releaseDirExists && (
                    <div className="n-small n-muted">
                      Wähle den Ordner <span className="n-mono">NeroEcosystem/Releases/Windows</span>, damit Installer, Updates und
                      Reparaturen funktionieren.
                    </div>
                  )}
                </div>
                <div className="release-actions">
                  <button type="button" className="n-btn" onClick={() => void handleSelectReleaseDir()}>
                    Ordner wählen
                  </button>
                  <button
                    type="button"
                    className="n-btn ghost"
                    disabled={!status?.releaseDirExists}
                    onClick={() => void api.openReleaseFolder().then((r) => !r.ok && toast(r.error || 'Ordner nicht gefunden.', 'warn'))}
                  >
                    Ordner öffnen
                  </button>
                </div>
              </div>
            )}

            {!host.isDesktop && (
              <div className="release-banner n-panel">
                <div className="release-info">
                  <div className="release-title">
                    <Info size={16} /> {host.isAndroid ? 'Android-Verwaltung' : 'Browser-Vorschau'}
                  </div>
                  <div className="n-small n-muted">
                    {host.isAndroid
                      ? 'Installierte Nero-Apps werden hier erkannt und können direkt geöffnet werden. Zum Installieren oder Aktualisieren öffne die APK-Dateien aus Releases/Android auf deinem Gerät.'
                      : 'Im Browser werden die Programme nur angezeigt. Echte Anwendungen laufen als Windows-Installer und Android-APK.'}
                  </div>
                </div>
              </div>
            )}

            <div className="manage-list">
              {apps.map((a) => {
                const st = statusLabel(a);
                const isBusy = (k: string) => busyKey === `${k}:${a.id}`;
                const anyBusy = busyKey !== null && busyKey.endsWith(`:${a.id}`);
                const updateAvailable = a.installed && versionsDiffer(a.installedVersion, a.version);
                const canInstall = a.installerAvailable || a.portableAvailable;
                return (
                  <div key={a.id} className={`manage-card n-panel ${a.running ? 'running' : ''}`}>
                    <div className="manage-head">
                      <AppGlyph app={a} size={24} />
                      <div className="manage-title">
                        <div className="manage-name">
                          {a.name}
                          <span className="n-badge">Ziel v{a.version}</span>
                          <span className={`n-badge ${st.cls}`}>
                            <span className="status-dot" /> {st.text}
                          </span>
                          {a.running && <span className="n-badge ok">Läuft</span>}
                          {updateAvailable && <span className="n-badge warn">Update verfügbar: v{shortVersion(a.installedVersion)}</span>}
                        </div>
                        <div className="n-small n-muted">{a.description}</div>
                      </div>
                      <button
                        type="button"
                        className={`n-btn icon ghost ${favoriteIds.includes(a.id as NeroSettings['favorites'][number]) ? 'fav' : ''}`}
                        title="Favorit"
                        onClick={() => void handleFavoriteApp(a.id)}
                      >
                        <Star size={16} fill={favoriteIds.includes(a.id as NeroSettings['favorites'][number]) ? 'currentColor' : 'none'} />
                      </button>
                    </div>

                    <div className="manage-meta">
                      <div>
                        <span className="meta-label">Programmdatei</span>
                        <span className="n-mono n-small">{a.exePath || '–'}</span>
                      </div>
                      <div>
                        <span className="meta-label">Installiert</span>
                        <span className="n-small">{a.installed ? `Version ${shortVersion(a.installedVersion) || a.version} (${a.source})` : a.runnable ? 'Portable Release-Datei (nicht installiert)' : 'Nein'}</span>
                      </div>
                      <div>
                        <span className="meta-label">Speicherplatz</span>
                        <span className="n-small">{a.sizeBytes > 0 ? formatBytes(a.sizeBytes) : '–'}</span>
                      </div>
                      <div>
                        <span className="meta-label">Android-APK</span>
                        <span className="n-small">
                          {a.apk}
                          {a.androidVersion ? ` · v${a.androidVersion}` : ''}
                          {host.isDesktop && status?.releaseDirExists ? (a.apkPath ? ' · vorhanden' : ' · fehlt im Release-Ordner') : ''}
                        </span>
                      </div>
                    </div>

                    <div className="manage-actions">
                      <button type="button" className="n-btn primary" disabled={!a.runnable || anyBusy} onClick={() => void handleLaunch(a)}>
                        {isBusy('launch') ? <RefreshCw size={15} className="n-spin" /> : <Play size={15} />} Starten
                      </button>
                      {host.isDesktop && (
                        <>
                          <button type="button" className="n-btn" disabled={!a.running || anyBusy} onClick={() => void handleClose(a)}>
                            {isBusy('close') ? <RefreshCw size={15} className="n-spin" /> : <Power size={15} />} Schließen
                          </button>
                          {forceCloseId === a.id && a.running && (
                            <button type="button" className="n-btn danger" disabled={anyBusy} onClick={() => void handleClose(a, true)}>
                              Beenden erzwingen
                            </button>
                          )}
                          {!a.installed && canInstall && (
                            <button type="button" className="n-btn" disabled={anyBusy} onClick={() => void handleOperate(a, 'install')}>
                              {isBusy('install') ? <RefreshCw size={15} className="n-spin" /> : <Download size={15} />} Installieren
                            </button>
                          )}
                          {a.installed && updateAvailable && canInstall && (
                            <button type="button" className="n-btn" disabled={anyBusy || a.running} title={a.running ? 'Bitte zuerst schließen' : ''} onClick={() => void handleOperate(a, 'update')}>
                              {isBusy('update') ? <RefreshCw size={15} className="n-spin" /> : <Download size={15} />} Aktualisieren
                            </button>
                          )}
                          {a.installed && canInstall && (
                            <button type="button" className="n-btn" disabled={anyBusy || a.running} title={a.running ? 'Bitte zuerst schließen' : ''} onClick={() => void handleOperate(a, 'repair')}>
                              {isBusy('repair') ? <RefreshCw size={15} className="n-spin" /> : <Wrench size={15} />} Reparieren
                            </button>
                          )}
                          {a.installed && (
                            <button type="button" className="n-btn danger" disabled={anyBusy || a.running} title={a.running ? 'Bitte zuerst schließen' : ''} onClick={() => askUninstall(a)}>
                              <Trash2 size={15} /> Deinstallieren
                            </button>
                          )}
                          <button type="button" className="n-btn ghost" onClick={() => void handleSelectExe(a)}>
                            Pfad wählen
                          </button>
                          {a.exePath && (
                            <button type="button" className="n-btn ghost" onClick={() => void handleReveal(a)}>
                              Im Ordner zeigen
                            </button>
                          )}
                        </>
                      )}
                      {host.isAndroid && !a.installed && (
                        <span className="n-small n-muted">APK installieren: <span className="n-mono">{a.apk}</span></span>
                      )}
                    </div>
                    {host.isDesktop && !canInstall && !a.installed && (
                      <div className="n-small n-muted manage-hint">
                        {a.installer ? `Installer ${a.installer} wurde im Release-Ordner nicht gefunden.` : 'Kein Installer im Release-Ordner gefunden.'}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ============================ SPIELE & PROGRAMME ============================ */}
        {tab === 'extras' && (
          <div className="page">
            <div className="page-head">
              <div>
                <h1>Spiele & Programme</h1>
                <p className="n-muted">
                  Eigene Spiele und Programme an einem Ort starten: Datei oder Verknüpfung hinzufügen, Argumente und Favoriten
                  verwalten, schließen und wieder entfernen. Die Einträge werden lokal in{' '}
                  <span className="n-mono">extras.json</span> gespeichert und sind im Backup enthalten.
                </p>
              </div>
              {host.isDesktop && (
                <div className="n-row">
                  <button type="button" className="n-btn primary" onClick={() => void handlePickExtra()}>
                    <Plus size={15} /> Spiel oder Programm hinzufügen
                  </button>
                  <button type="button" className="n-btn ghost" onClick={() => void refresh()}>
                    <RefreshCw size={14} /> Aktualisieren
                  </button>
                </div>
              )}
            </div>

            {!host.isDesktop ? (
              <div className="n-panel n-muted">
                Der Spiele- & Programm-Launcher steht in der Windows-Version bereit. Auf Android startest du Spiele und Apps direkt
                über den Startbildschirm.
              </div>
            ) : extras.length === 0 ? (
              <div className="n-empty n-panel">
                <div className="n-empty-icon">
                  <Gamepad2 size={24} />
                </div>
                <div>
                  Noch keine eigenen Spiele oder Programme. Wähle eine .exe-Datei oder Verknüpfung (.lnk) aus – der Launcher merkt
                  sich Name, Symbol, Startanzahl und Favoriten.
                </div>
              </div>
            ) : (
              <>
                <div className="filter-row">
                  {(
                    [
                      ['all', 'Alle'],
                      ['game', 'Spiele'],
                      ['program', 'Programme'],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      className={`filter-chip ${extraFilter === k ? 'active' : ''}`}
                      onClick={() => setExtraFilter(k)}
                    >
                      {label} <span>{k === 'all' ? extras.length : extras.filter((e) => e.kind === k).length}</span>
                    </button>
                  ))}
                </div>
                {filterExtra(extras).length === 0 ? (
                  <div className="n-panel n-small n-muted">Keine Einträge für diesen Filter.</div>
                ) : (
                  <div className="extra-grid">
                    {filterExtra(extras).map((ex) => (
                      <div key={ex.id} className={`extra-card n-panel ${ex.running ? 'running' : ''}`}>
                        <div className="extra-head">
                          <span className={`extra-icon ${ex.kind}`}>
                            {ex.icon ? (
                              <img src={ex.icon} alt="" />
                            ) : ex.kind === 'game' ? (
                              <Gamepad2 size={22} />
                            ) : (
                              <AppWindow size={22} />
                            )}
                          </span>
                          <div className="extra-title">
                            <div className="extra-name">{ex.name}</div>
                            <div className="extra-badges">
                              <span className={`n-badge ${ex.kind === 'game' ? 'ok' : ''}`}>{ex.kind === 'game' ? 'Spiel' : 'Programm'}</span>
                              {ex.running && <span className="n-badge ok">Läuft</span>}
                              {!ex.exists && <span className="n-badge warn">Datei fehlt</span>}
                              {ex.favorite && (
                                <span className="n-badge">
                                  <Star size={11} fill="currentColor" /> Favorit
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            className={`n-btn icon ghost ${ex.favorite ? 'fav' : ''}`}
                            title={ex.favorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen'}
                            onClick={() => void handleExtraPatch(ex.id, { favorite: !ex.favorite })}
                          >
                            <Star size={16} fill={ex.favorite ? 'currentColor' : 'none'} />
                          </button>
                        </div>
                        <div className="extra-path n-mono n-small n-muted" title={ex.path}>
                          {ex.path}
                        </div>
                        {ex.args && <div className="extra-args n-mono n-small n-muted">Argumente: {ex.args}</div>}
                        <div className="extra-meta n-small n-muted">
                          <span>{ex.launchCount ? `${ex.launchCount}× gestartet` : 'Noch nicht gestartet'}</span>
                          {ex.lastLaunchedAt && (
                            <>
                              <span>·</span>
                              <span>zuletzt {formatDate(ex.lastLaunchedAt)}</span>
                            </>
                          )}
                        </div>
                        <div className="extra-actions">
                          <button
                            type="button"
                            className="n-btn primary sm"
                            disabled={!ex.runnable || busyKey === `extra-launch:${ex.id}`}
                            onClick={() => void handleLaunchExtra(ex)}
                          >
                            {busyKey === `extra-launch:${ex.id}` ? <RefreshCw size={14} className="n-spin" /> : <Play size={14} />} Starten
                          </button>
                          {ex.running && (
                            <button
                              type="button"
                              className="n-btn sm"
                              disabled={busyKey === `extra-close:${ex.id}`}
                              onClick={() => void handleCloseExtra(ex)}
                            >
                              {busyKey === `extra-close:${ex.id}` ? <RefreshCw size={14} className="n-spin" /> : <Power size={14} />} Schließen
                            </button>
                          )}
                          <button
                            type="button"
                            className="n-btn sm ghost"
                            onClick={() =>
                              setExtraDialog({ mode: 'edit', id: ex.id, name: ex.name, path: ex.path, args: ex.args || '', kind: ex.kind })
                            }
                          >
                            <Pencil size={14} /> Bearbeiten
                          </button>
                          <button
                            type="button"
                            className="n-btn icon sm ghost"
                            title="Im Ordner zeigen"
                            onClick={() => void api.revealExtra(ex.id).then((r) => !r.ok && toast(r.error || 'Datei nicht gefunden.', 'warn'))}
                          >
                            <FolderOpen size={15} />
                          </button>
                          <button type="button" className="n-btn icon sm ghost" title="Entfernen" onClick={() => askRemoveExtra(ex)}>
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ============================ BACKUP ============================ */}
        {tab === 'backup' && (
          <div className="page">
            <div className="page-head">
              <div>
                <h1>Backup & Wiederherstellung</h1>
                <p className="n-muted">
                  Sichert Einstellungen, Favoriten, Verlauf und Autosaves aller Nero-Anwendungen als ZIP-Archiv. Die Projektdateien
                  selbst liegen in <span className="n-mono">Dokumente/NeroEcosystem</span> und werden zusätzlich von dir bzw. den
                  Anwendungen gespeichert.
                </p>
              </div>
              {host.isDesktop && (
                <div className="n-row">
                  <button type="button" className="n-btn primary" disabled={busyKey === 'backup'} onClick={() => void handleBackup()}>
                    {busyKey === 'backup' ? <RefreshCw size={15} className="n-spin" /> : <Archive size={15} />} Backup jetzt erstellen
                  </button>
                  <button
                    type="button"
                    className="n-btn ghost"
                    onClick={() => void api.openBackupFolder().then((r) => !r.ok && toast(r.error || 'Ordner nicht verfügbar.', 'warn'))}
                  >
                    Backup-Ordner öffnen
                  </button>
                </div>
              )}
            </div>

            {!host.isDesktop ? (
              <div className="n-panel n-muted">
                Backups und Wiederherstellung stehen in der Windows-Version des Launchers zur Verfügung. Auf Android speichern die
                Anwendungen ihre Daten lokal und bieten Export/Import über die jeweiligen Dateiformate.
              </div>
            ) : (
              <>
                <div className="backup-paths n-panel">
                  <div>
                    <span className="meta-label">Gesichert wird</span>
                    <span className="n-mono n-small">{status?.dataDir || '–'}</span>
                  </div>
                  <div>
                    <span className="meta-label">Backup-Ordner</span>
                    <span className="n-mono n-small">{status?.backupDir || '–'}</span>
                  </div>
                </div>

                {(status?.backups?.length ?? 0) === 0 ? (
                  <div className="n-empty n-panel">
                    <div className="n-empty-icon">
                      <Archive size={24} />
                    </div>
                    <div>Noch keine Backups vorhanden. Erstelle jetzt mit einem Klick dein erstes Backup.</div>
                  </div>
                ) : (
                  <div className="recent-list n-panel">
                    {status!.backups.map((b) => (
                      <div key={b.name} className="backup-row">
                        <span className="backup-icon">
                          <Archive size={18} />
                        </span>
                        <div className="backup-info">
                          <div className="backup-name">{b.name}</div>
                          <div className="n-small n-muted">
                            {formatDate(b.updatedAt)} · {formatBytes(b.size)}
                          </div>
                        </div>
                        <button type="button" className="n-btn sm" onClick={() => askRestore(b.name)}>
                          <RotateCcw size={14} /> Wiederherstellen
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* ============================ EINSTELLUNGEN ============================ */}
        {tab === 'settings' && (
          <div className="page settings-page">
            <div className="page-head">
              <div>
                <h1>Einstellungen</h1>
                <p className="n-muted">
                  Diese Einstellungen gelten für alle Nero-Anwendungen auf diesem Gerät (gemeinsames Profil).
                </p>
              </div>
            </div>

            <div className="settings-grid">
              <section className="n-panel settings-card">
                <h2>
                  <Info size={17} /> Profil
                </h2>
                <div className="n-field">
                  <label htmlFor="set-name">Anzeigename</label>
                  <input
                    id="set-name"
                    className="n-input"
                    value={settings.userName}
                    placeholder="Dein Name"
                    onChange={(e) => setSettings({ ...settings, userName: e.target.value })}
                    onBlur={(e) => persistSettings({ userName: e.target.value.trim() })}
                  />
                </div>
                <p className="n-small n-muted">Der Name erscheint in der Begrüßung und in Kommentaren (z. B. in NeroText).</p>
              </section>

              <section className="n-panel settings-card">
                <h2>
                  <Palette size={17} /> Design
                </h2>
                <div className="n-field">
                  <label>Theme</label>
                  <div className="segmented">
                    {(
                      [
                        ['dark', 'Dunkel', <Moon key="m" size={15} />],
                        ['light', 'Hell', <Sun key="s" size={15} />],
                        ['system', 'System', <LayoutDashboard key="l" size={15} />],
                      ] as [NeroSettings['theme'], string, JSX.Element][]
                    ).map(([value, label, icon]) => (
                      <button
                        key={value}
                        type="button"
                        className={`n-btn ${themeMode === value ? 'active' : ''}`}
                        onClick={() => persistSettings({ theme: value })}
                      >
                        {icon} {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="n-field">
                  <label>Akzentfarbe</label>
                  <div className="accent-row">
                    {['#00FF00', '#00E5FF', '#FFB020', '#FF5D5D', '#FF7AD9', '#B37BFF'].map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`accent-swatch ${settings.accent.toUpperCase() === c ? 'active' : ''}`}
                        style={{ background: c }}
                        title={c}
                        onClick={() => persistSettings({ accent: c })}
                      />
                    ))}
                    <input
                      type="color"
                      className="accent-picker"
                      value={settings.accent}
                      title="Eigene Akzentfarbe"
                      onChange={(e) => persistSettings({ accent: e.target.value })}
                    />
                    <span className="n-mono n-small n-muted">{settings.accent.toUpperCase()}</span>
                  </div>
                </div>
              </section>

              <section className="n-panel settings-card">
                <h2>
                  <Clock size={17} /> Speichern & Verlauf
                </h2>
                <div className="n-row">
                  <div className="n-field">
                    <label htmlFor="set-autosave">Auto-Speichern (Sekunden)</label>
                    <input
                      id="set-autosave"
                      type="number"
                      min={5}
                      max={600}
                      className="n-input"
                      defaultValue={settings.autosaveSeconds}
                      key={`autosave-${settings.autosaveSeconds}`}
                      onBlur={(e) => {
                        const v = Math.min(600, Math.max(5, Number(e.target.value) || 20));
                        persistSettings({ autosaveSeconds: v });
                      }}
                    />
                  </div>
                  <div className="n-field">
                    <label htmlFor="set-recents">Verlaufseinträge</label>
                    <input
                      id="set-recents"
                      type="number"
                      min={5}
                      max={200}
                      className="n-input"
                      defaultValue={settings.recentsLimit}
                      key={`recents-${settings.recentsLimit}`}
                      onBlur={(e) => {
                        const v = Math.min(200, Math.max(5, Number(e.target.value) || 60));
                        persistSettings({ recentsLimit: v });
                      }}
                    />
                  </div>
                </div>
                {host.isDesktop && (
                  <button type="button" className="n-btn ghost" onClick={() => void refresh()}>
                    <RefreshCw size={14} /> Status neu laden
                  </button>
                )}
              </section>

              <section className="n-panel settings-card">
                <h2>
                  <Star size={17} /> Favoriten
                </h2>
                <div className="fav-grid">
                  {APPS.map((a) => {
                    const active = favoriteIds.includes(a.id as NeroSettings['favorites'][number]);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        className={`fav-item ${active ? 'active' : ''}`}
                        onClick={() => void handleFavoriteApp(a.id)}
                      >
                        <AppGlyph app={a} size={18} />
                        <span>{a.name}</span>
                        <Star size={15} fill={active ? 'currentColor' : 'none'} />
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="n-panel settings-card settings-about">
                <h2>
                  <CheckCircle2 size={17} /> Über NERO ECOSYSTEM
                </h2>
                <p className="n-small n-muted">
                  NERO ECOSYSTEM 1.0.0 · Nero Launcher {host.isDesktop ? '(Windows)' : host.isAndroid ? '(Android)' : '(Web-Vorschau)'}.
                  Alle Anwendungen arbeiten lokal und offline. Es gibt keine Pflicht-Cloud, keine Abos und keine API-Schlüssel.
                </p>
                <div className="about-links">
                  <span className="n-small n-muted n-mono">{status?.docsDir || 'Dokumente/NeroEcosystem'}</span>
                  <span className="n-small n-muted">Programme: {apps.map((a) => `${a.name} ${a.version}`).join(' · ')}</span>
                </div>
              </section>
            </div>
          </div>
        )}
      </main>

      <footer className="n-statusbar">
        <span>
          <span className="status-dot ok" /> Nero Launcher 1.0.0
        </span>
        <span className="n-muted">
          {host.isDesktop ? 'Windows' : host.isAndroid ? 'Android' : 'Web-Vorschau'} · offline & lokal
        </span>
        <span className="grow" />
        <span className="n-muted">{installedCount} von {apps.length} Programmen verfügbar</span>
      </footer>

      {toasts.length > 0 && (
        <div className="n-toasts">
          {toasts.map((t) => (
            <div key={t.id} className={`n-toast ${t.kind === 'ok' ? '' : t.kind}`}>
              {t.message}
            </div>
          ))}
        </div>
      )}

      {confirm && (
        <div className="n-backdrop" onClick={() => setConfirm(null)}>
          <div className="n-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="n-dialog-head">
              <span>{confirm.title}</span>
              <button type="button" className="n-btn icon ghost sm" onClick={() => setConfirm(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="n-dialog-body">
              <p style={{ margin: 0 }}>{confirm.text}</p>
            </div>
            <div className="n-dialog-foot">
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
            </div>
          </div>
        </div>
      )}

      {extraDialog && (
        <div className="n-backdrop" onClick={() => setExtraDialog(null)}>
          <div className="n-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="n-dialog-head">
              <span>{extraDialog.mode === 'add' ? 'Spiel oder Programm hinzufügen' : 'Eintrag bearbeiten'}</span>
              <button type="button" className="n-btn icon ghost sm" onClick={() => setExtraDialog(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="n-dialog-body extra-form">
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
                    Datei wählen…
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
            <div className="n-dialog-foot">
              <button type="button" className="n-btn" onClick={() => setExtraDialog(null)}>
                Abbrechen
              </button>
              <button type="button" className="n-btn primary" onClick={() => void saveExtraDialog()}>
                {extraDialog.mode === 'add' ? 'Hinzufügen' : 'Speichern'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  async function handleOpenFile(f: FoundFile) {
    if (!f.app) return;
    setBusyKey(`file:${f.path}`);
    const res = await api.launchApp(f.app, { openPath: f.path });
    if (!res.ok) {
      if (res.error && res.error.startsWith('app_not_installed')) {
        toast(`${APP_BY_ID[f.app]?.name || f.app} ist nicht installiert.`, 'warn');
        setTab('apps');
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
    if (!res.ok) toast(res.error || 'Datei nicht gefunden.', 'warn');
  }
}

function RecentRow({
  entry,
  busy,
  onOpen,
  onFavorite,
  onRemove,
  showPath,
}: {
  entry: RecentEntry;
  busy: boolean;
  onOpen: () => void;
  onFavorite: () => void;
  onRemove: () => void;
  showPath?: boolean;
}) {
  const app = APP_BY_ID[entry.app];
  return (
    <div className={`recent-row ${busy ? 'busy' : ''}`} onDoubleClick={onOpen}>
      <div className="recent-icon">{app ? <AppGlyph app={app} size={19} /> : <FolderKanban size={19} />}</div>
      <div className="recent-info" onClick={onOpen} title={entry.path || entry.name}>
        <div className="recent-name">
          {entry.name}
          {entry.favorite && (
            <span className="n-badge ok fav-badge">
              <Star size={11} fill="currentColor" /> Favorit
            </span>
          )}
        </div>
        <div className="recent-meta n-small n-muted">
          <span>{app ? app.name : entry.app}</span>
          <span>·</span>
          <span>{formatDate(entry.updatedAt)}</span>
          {entry.size ? (
            <>
              <span>·</span>
              <span>{formatBytes(entry.size)}</span>
            </>
          ) : null}
          {showPath && entry.path && (
            <>
              <span>·</span>
              <span className="n-mono recent-path">{entry.path}</span>
            </>
          )}
        </div>
      </div>
      <div className="recent-actions">
        <button
          type="button"
          className={`n-btn icon sm ghost ${entry.favorite ? 'fav' : ''}`}
          title={entry.favorite ? 'Favorit entfernen' : 'Als Favorit markieren'}
          onClick={(e) => {
            e.stopPropagation();
            onFavorite();
          }}
        >
          <Star size={15} fill={entry.favorite ? 'currentColor' : 'none'} />
        </button>
        <button
          type="button"
          className="n-btn sm primary"
          disabled={busy}
          title="In der passenden Anwendung öffnen"
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
        >
          {busy ? <RefreshCw size={14} className="n-spin" /> : <Play size={14} />} Öffnen
        </button>
        <button
          type="button"
          className="n-btn icon sm ghost"
          title="Aus Verlauf entfernen"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <Trash2 size={15} />
        </button>
      </div>
    </div>
  );
}

function FileResults({
  files,
  loading,
  query,
  onOpen,
  onReveal,
}: {
  files: FoundFile[];
  loading: boolean;
  query: string;
  onOpen: (f: FoundFile) => void;
  onReveal: (f: FoundFile) => void;
}) {
  if (loading) {
    return (
      <div className="n-panel n-small n-muted">
        <RefreshCw size={14} className="n-spin" /> Suche läuft …
      </div>
    );
  }
  if (!files.length) {
    return <div className="n-panel n-small n-muted">Keine Dateien für „{query}“ im Nero-Ordner gefunden.</div>;
  }
  return (
    <div className="recent-list n-panel">
      {files.map((f) => {
        const app = f.app ? APP_BY_ID[f.app] : undefined;
        return (
          <div key={f.path} className="recent-row">
            <div className="recent-icon">{app ? <AppGlyph app={app} size={19} /> : <FileText size={19} />}</div>
            <div className="recent-info">
              <div className="recent-name">{f.name}</div>
              <div className="recent-meta n-small n-muted">
                <span>{app ? app.name : 'Datei'}</span>
                <span>·</span>
                <span>{formatDate(f.updatedAt)}</span>
                <span>·</span>
                <span>{formatBytes(f.size)}</span>
                <span>·</span>
                <span className="n-mono recent-path">{f.path}</span>
              </div>
            </div>
            <div className="recent-actions">
              <button
                type="button"
                className="n-btn sm primary"
                onClick={() => onOpen(f)}
                title={app ? `Mit ${app.name} öffnen` : 'Keine passende App'}
              >
                <Play size={14} /> Öffnen
              </button>
              <button type="button" className="n-btn icon sm ghost" title="Pfad anzeigen" onClick={() => onReveal(f)}>
                <FolderOpen size={15} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
