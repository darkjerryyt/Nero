import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  AppWindow,
  Archive,
  ArrowRight,
  ArrowRightLeft,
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
import { APPS, APP_BY_ID, GAMING_IDS } from './apps';
import type { LauncherCtx, OpAction, PageId, ToastKind } from './ctx';
import ScanExtrasDialog from './components/ScanExtrasDialog';
import { knownKeys, preselect, scanKey, type ScanExtrasState } from './scan-extras-state';
import * as api from './launcher-api';
import type {
  AppStatus,
  ExtraItem,
  ExtraPatch,
  FoundFile,
  LauncherConfig,
  LauncherState,
  UpdateCenter,
} from './launcher-api';
import Dashboard from './pages/Dashboard';
import { AppDetailPage, AppsPage } from './pages/Apps';
import DiscoveryPage from './pages/Discovery';
import UpdatesPage from './pages/Updates';
import SwitchPage from './pages/Switch';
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
  { id: 'gaming', label: 'Gaming Suite', hint: 'GAMING: NeroControl, NeroMonitor, NeroPing, NeroInput, NeroGameHub, NeroStorage, NeroReplay' },
  { id: 'switch', label: 'NeroSwitch', hint: 'Dateien umwandeln: Nero-Dateien als DOCX/XLSX/PPTX, Dokumente, Tabellen, Bilder' },
  { id: 'projects', label: 'Projekte', hint: 'Zuletzt verwendete Projekte und Dateisuche' },
  { id: 'extras', label: 'Spiele & Programme', hint: 'Eigene Starts verwalten' },
  { id: 'backup', label: 'Backup', hint: 'Sicherungen erstellen und wiederherstellen' },
  { id: 'settings', label: 'Einstellungen', hint: 'Design, Start, Updates, Datenschutz, Gerät' },
];

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixHex(hex: string, target: string, amount: number): string {
  const a = hexToRgb(hex);
  const b = hexToRgb(target);
  if (!a || !b) return hex;
  const mix = (i: number) => Math.round(a[i] + (b[i] - a[i]) * amount);
  return `#${[0, 1, 2].map((i) => mix(i).toString(16).padStart(2, '0')).join('')}`;
}

function applyLauncherAppearance(settings: NeroSettings, config: LauncherConfig | null): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const light = root.dataset.theme === 'light';
  const accent = config?.accentColor || settings.accent || '#00FF00';
  const rgb = hexToRgb(accent);
  if (rgb) {
    const strong = light ? mixHex(accent, '#000000', 0.3) : accent;
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--accent-strong', strong);
    root.style.setProperty('--accent-2', mixHex(accent, '#000000', 0.18));
    root.style.setProperty('--accent-dim', `rgba(${rgb.join(', ')}, ${light ? 0.13 : 0.1})`);
    root.style.setProperty('--accent-dim-2', `rgba(${rgb.join(', ')}, ${light ? 0.22 : 0.18})`);
    root.style.setProperty('--accent-glow', `0 0 0 1px rgba(${rgb.join(', ')}, 0.35), 0 0 24px rgba(${rgb.join(', ')}, 0.16)`);
    root.style.setProperty('--accent-line', `rgba(${rgb.join(', ')}, ${light ? 0.35 : 0.32})`);
    root.style.setProperty('--accent-soft', `rgba(${rgb.join(', ')}, 0.08)`);
  }

  const setVars = (bg: string, panel: string) => {
    const white = light ? 0.06 : 0.045;
    root.style.setProperty('--bg', bg);
    root.style.setProperty('--bg2', mixHex(bg, '#ffffff', white));
    root.style.setProperty('--panel', panel);
    root.style.setProperty('--panel2', mixHex(panel, '#ffffff', light ? 0.03 : 0.04));
    root.style.setProperty('--panel3', mixHex(panel, light ? '#000000' : '#ffffff', light ? 0.05 : 0.08));
    root.style.setProperty('--line', mixHex(panel, light ? '#000000' : '#ffffff', light ? 0.12 : 0.11));
    root.style.setProperty('--line2', mixHex(panel, light ? '#000000' : '#ffffff', light ? 0.2 : 0.18));
  };
  const clearVars = () => {
    for (const v of ['--bg', '--bg2', '--panel', '--panel2', '--panel3', '--line', '--line2']) root.style.removeProperty(v);
  };
  if (config?.bgColor || config?.panelColor) {
    const bg = config.bgColor || (light ? '#EEF3F0' : '#070A09');
    const panel = config.panelColor || (light ? '#FFFFFF' : '#0F1513');
    setVars(bg, panel);
  } else {
    clearVars();
  }
}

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
        <div className="splash-version">Launcher 2.4.0 · lokal · Cloud-Updates voreingestellt</div>
      </div>
    </div>
  );
}

import { GamingPage } from './pages/GamingPage';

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
  const [bgImageUrl, setBgImageUrl] = useState<string | null>(null);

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
  const lastStatusSig = useRef('');
  const lastRecentsSig = useRef('');
  const lastConfigSig = useRef('');
  const lastDeviceSig = useRef('');
  const lastDeviceAt = useRef(0);

  const toast = useCallback((message: string, kind: ToastKind = 'ok') => {
    const id = toastSeq.current++;
    setToasts((prev) => [...prev.slice(-3), { id, message, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 5200);
  }, []);

  /* ------------------------- Daten laden ------------------------- */

  const refresh = useCallback(async () => {
    try {
      const [st, rc, dev] = await Promise.all([api.loadStatus(), getRecents(), api.loadDeviceInfo()]);
      // Nur neu zeichnen, wenn sich etwas geändert hat – sonst stockt die Oberfläche bei jedem Abruf.
      const statusSig = JSON.stringify(st);
      if (statusSig !== lastStatusSig.current) {
        lastStatusSig.current = statusSig;
        setStatus(st);
      }
      const recentsSig = JSON.stringify(rc);
      if (recentsSig !== lastRecentsSig.current) {
        lastRecentsSig.current = recentsSig;
        setRecents(rc);
      }
      if (st.launcherSettings) {
        const configSig = JSON.stringify(st.launcherSettings);
        if (configSig !== lastConfigSig.current) {
          lastConfigSig.current = configSig;
          setConfig(st.launcherSettings);
        }
      }
      if (dev) {
        // Freier RAM und Laufzeit ändern sich ständig; die übrigen Werte reichen alle 30 s.
        const deviceSig = JSON.stringify({ ...dev, freeMem: 0, uptime: 0 });
        if (deviceSig !== lastDeviceSig.current || Date.now() - lastDeviceAt.current > 30000) {
          lastDeviceSig.current = deviceSig;
          lastDeviceAt.current = Date.now();
          setDevice(dev);
        }
      }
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
      // Im Hintergrund (z. B. während eines Spiels) nicht ständig nachfragen.
      if (host.isDesktop && !document.hidden) void refresh();
    }, 5600);
    const onVisible = () => {
      if (host.isDesktop && !document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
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
      const duplicate = d.mode === 'add' && (res as { existing?: boolean }).existing;
      toast(duplicate ? res.message || 'Eintrag ist bereits vorhanden.' : d.mode === 'add' ? `„${d.name.trim() || d.path}“ hinzugefügt.` : 'Eintrag gespeichert.');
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

  async function handleScanExtras() {
    setScanExtras({ status: 'scanning', apps: [], durationMs: 0, errors: [], error: null, selected: {}, query: '', busy: false });
    const res = await api.scanApps();
    if (!res.ok) {
      setScanExtras((prev) => (prev ? { ...prev, status: 'error', error: res.error || 'Scan fehlgeschlagen.' } : prev));
      return;
    }
    const apps = res.apps || [];
    const known = knownKeys(status?.extras || []);
    setScanExtras((prev) =>
      prev
        ? {
            ...prev,
            status: 'done',
            apps,
            durationMs: res.durationMs || 0,
            errors: res.errors || [],
            error: null,
            selected: preselect(apps, known),
          }
        : prev,
    );
  }

  async function handleScanAdd() {
    if (!scanExtras || scanExtras.status !== 'done' || scanExtras.busy) return;
    const known = knownKeys(status?.extras || []);
    const chosen = scanExtras.apps.filter((a) => scanExtras.selected[scanKey(a)] && !a.already && !known.has(scanKey(a)));
    if (!chosen.length) {
      toast('Bitte mindestens ein Programm auswählen.', 'warn');
      return;
    }
    setScanExtras((prev) => (prev ? { ...prev, busy: true } : prev));
    const res = await api.addExtras(
      chosen.map((a) => ({
        path: a.target,
        name: a.name,
        args: a.args,
        kind: a.kind,
        ...(a.steamAppId ? { steamAppId: a.steamAppId } : {}),
        ...(a.installDir ? { installDir: a.installDir } : {}),
      })),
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

  /* ------------------------- Erscheinungsbild ------------------------- */

  useEffect(() => {
    if (!host.isDesktop) return;
    let alive = true;
    void api.getAppearanceImage().then((res) => {
      if (alive) setBgImageUrl(res.dataUrl || null);
    });
    return () => {
      alive = false;
    };
  }, [config?.bgImage]);

  useEffect(() => {
    applyLauncherAppearance(settings, config);
  }, [settings, config]);

  const bgDim = config?.bgDim ?? 55;
  const shellStyle = bgImageUrl
    ? {
        backgroundImage: `linear-gradient(rgba(0, 0, 0, ${bgDim / 100}), rgba(0, 0, 0, ${bgDim / 100})), url("${bgImageUrl}")`,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      }
    : undefined;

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
    revealExtra: (ex) => void (async () => {
      const res = await api.revealExtra(ex.id);
      if (!res.ok) toast(res.error || 'Pfad nicht gefunden.', 'warn');
    })(),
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
  const gamingInstalledCount = apps.filter((a) => GAMING_IDS.includes(a.id) && (a.installed || a.runnable)).length;
  const pendingUpdates = updates?.pendingUpdates ?? 0;
  const platformLabel = host.isDesktop ? 'Windows' : host.isAndroid ? 'Android' : 'Web-Vorschau';
  const initials = (settings.userName.trim().charAt(0) || 'N').toUpperCase();
  const launcherVersion = apps.find((a) => a.id === 'nerolauncher')?.version || '2.4.0';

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
        { id: 'switch', label: 'NeroSwitch', icon: NAV_META.switch.icon },
        { id: 'projects', label: 'Projekte', icon: NAV_META.projects.icon, badge: recents.length || undefined },
        { id: 'extras', label: 'Spiele & Programme', icon: NAV_META.extras.icon, badge: extras.length || undefined },
        { id: 'backup', label: 'Backup', icon: NAV_META.backup.icon },
      ],
    },
    {
      title: 'GAMING',
      items: [{ id: 'gaming', label: 'Gaming Suite', icon: NAV_META.gaming.icon, badge: gamingInstalledCount || undefined }],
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
      case 'switch':
        return <SwitchPage ctx={ctx} />;
      case 'projects':
        return <ProjectsPage ctx={ctx} />;
      case 'extras':
        return <ExtrasPage ctx={ctx} />;
      case 'gaming':
        return <GamingPage ctx={ctx} />;
      case 'backup':
        return <BackupPage ctx={ctx} />;
      case 'settings':
        return <SettingsPage ctx={ctx} />;
      default:
        return <Dashboard ctx={ctx} />;
    }
  }

  return (
    <div className={`n-app launcher-shell ${bgImageUrl ? 'has-custom-bg' : ''}`} style={shellStyle}>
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
                <span>Alle Einstellungen</span>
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
              {platformLabel} · lokal{config?.updateSource ? ' · Cloud-Quelle aktiv' : ''}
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
        <ScanExtrasDialog
          state={scanExtras}
          existing={status?.extras ?? []}
          onChange={setScanExtras}
          onAdd={() => void handleScanAdd()}
          onClose={() => setScanExtras(null)}
        />
      )}

      {/* Splashscreen */}
      {splashVisible && <Splash leaving={splashLeaving} onDismiss={hideSplash} />}
    </div>
  );
}
