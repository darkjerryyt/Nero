import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  FolderSearch,
  Gamepad2,
  HardDrive,
  Image as ImageIcon,
  Info,
  Library as LibraryIcon,
  Link2,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings as SettingsIcon,
  Shield,
  Star,
  Tag,
  Trash2,
  Upload,
  Video,
  Wifi,
  X,
} from 'lucide-react';
import { createLogger, formatBytes, formatDate, host } from '@nero/platform';
import {
  GamingShell,
  Modal,
  Notice,
  PageHead,
  Panel,
  Pill,
  EmptyState,
  collectGamingDiagnostics,
  exportGamingJson,
  gamingInvoke,
  getGamingInfo,
  importGamingJson,
  loadJsonSetting,
  nowStamp,
  publishGamingState,
  saveJsonSetting,
  useGamingPrefs,
  type GamingInfo,
} from '@nero/gaming';
import {
  PLATFORM_LABELS,
  allTags,
  countInstalled,
  createManualGame,
  emptyLauncherList,
  exportLibraryPayload,
  filterAndSortGames,
  formatPlaytime,
  gameInitial,
  mergeGameLibrary,
  normalizeGame,
  normalizeLibrary,
  normalizePathKey,
  processNameFromExe,
  validateLibraryImport,
  type GameEntry,
  type GameFilter,
  type GamePlatform,
  type LauncherInfo,
  type ScanResult,
} from './core/library';

const log = createLogger('nerogamehub');

const LIB_KEY = 'gaming:gamehub:library';
const SCAN_KEY = 'gaming:gamehub:lastScan';
const SET_KEY = 'gaming:gamehub:settings';
const LAST_KEY = 'gaming:gamehub:lastPlayed';

interface HubSettings {
  trackPlaytime: boolean;
}

interface ScanMeta {
  launchers: LauncherInfo[];
  scannedAt: number;
  durationMs: number;
  errors: string[];
}

interface SuiteApp {
  appId: string;
  productName: string;
  exePath: string | null;
  installed: boolean;
}

interface Draft extends GameEntry {
  tagsText: string;
}

type Section = 'library' | 'sources' | 'settings';

const PLATFORM_ACCENTS: Record<GamePlatform, string> = {
  steam: '#66c0f4',
  epic: '#c7c7c7',
  gog: '#b06cff',
  ubisoft: '#3d7bff',
  ea: '#ff5a5a',
  xbox: '#3ddc84',
  battlenet: '#2f9bff',
  riot: '#ff4655',
  manual: '#00ff00',
};

const SUITE_ICONS: Record<string, React.ReactNode> = {
  neromonitor: <Activity size={14} />,
  neroping: <Wifi size={14} />,
  neroreplay: <Video size={14} />,
  nerocontrol: <Gamepad2 size={14} />,
};

function toDraft(g: GameEntry): Draft {
  return { ...g, tagsText: g.tags.join(', ') };
}

function fromDraft(d: Draft): GameEntry | null {
  return normalizeGame({
    ...d,
    tags: d.tagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  });
}

function PlatformPill({ platform }: { platform: GamePlatform }) {
  const color = PLATFORM_ACCENTS[platform] || '#00ff00';
  return (
    <span className="gh-platform" style={{ ['--platform-color' as string]: color }}>
      <span className="gh-platform-dot" />
      {PLATFORM_LABELS[platform]}
    </span>
  );
}

function GameCover({ game, large = false }: { game: Pick<GameEntry, 'name' | 'platform' | 'coverDataUrl'>; large?: boolean }) {
  const color = PLATFORM_ACCENTS[game.platform] || '#00ff00';
  if (game.coverDataUrl) {
    return (
      <div className={`gh-cover ${large ? 'large' : ''}`}>
        <img src={game.coverDataUrl} alt={game.name} />
      </div>
    );
  }
  return (
    <div className={`gh-cover generated ${large ? 'large' : ''}`} style={{ ['--cover-accent' as string]: color }} aria-hidden="true">
      <span className="gh-cover-grid" />
      <span className="gh-cover-initials">{gameInitial(game.name)}</span>
      <span className="gh-cover-platform">{PLATFORM_LABELS[game.platform].toUpperCase()}</span>
    </div>
  );
}

export default function App() {
  const { lang, t, prefs, setLang, setTheme } = useGamingPrefs();
  const [section, setSection] = useState<Section>('library');
  const [games, setGames] = useState<GameEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [settings, setSettings] = useState<HubSettings>({ trackPlaytime: true });
  const [lastScan, setLastScan] = useState<ScanMeta | null>(null);
  const [lastPlayed, setLastPlayed] = useState<{ name: string; at: number } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [runningNames, setRunningNames] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [platform, setPlatform] = useState('all');
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [tagFilter, setTagFilter] = useState('all');
  const [sortBy, setSortBy] = useState<NonNullable<GameFilter['sort']>>('name');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [suiteApps, setSuiteApps] = useState<SuiteApp[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; kind: 'ok' | 'err' | 'warn' } | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addName, setAddName] = useState('');
  const [addPath, setAddPath] = useState('');
  const [appInfo, setAppInfo] = useState<GamingInfo | null>(null);

  const gamesRef = useRef<GameEntry[]>([]);
  gamesRef.current = games;
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string, kind: 'ok' | 'err' | 'warn' = 'ok') => {
    setToast({ msg, kind });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4600);
  }, []);

  /* ------------------------------ Laden ------------------------------ */

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [libRaw, setRaw, lastRaw, scanRaw] = await Promise.all([
          loadJsonSetting<unknown>(LIB_KEY, []),
          loadJsonSetting<Partial<HubSettings>>(SET_KEY, { trackPlaytime: true }),
          loadJsonSetting<{ name: string; at: number } | null>(LAST_KEY, null),
          loadJsonSetting<ScanMeta | null>(SCAN_KEY, null),
        ]);
        if (!alive) return;
        setGames(normalizeLibrary(libRaw));
        setSettings({ trackPlaytime: setRaw?.trackPlaytime !== false });
        if (lastRaw && typeof lastRaw.name === 'string' && typeof lastRaw.at === 'number') setLastPlayed(lastRaw);
        if (scanRaw && Array.isArray(scanRaw.launchers)) setLastScan(scanRaw);
        setLoaded(true);
      } catch (e) {
        log.error('Bibliothek konnte nicht geladen werden', e);
        if (alive) setLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!host.isDesktop || !loaded) return;
    void getGamingInfo().then(setAppInfo).catch(() => undefined);
  }, [loaded]);

  // Persistenz (kurz entprellt)
  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => {
      void saveJsonSetting(LIB_KEY, games).catch((e) => log.error('Bibliothek speichern fehlgeschlagen', e));
    }, 250);
    return () => clearTimeout(timer);
  }, [games, loaded]);

  useEffect(() => {
    if (!loaded) return;
    void saveJsonSetting(SET_KEY, settings).catch(() => undefined);
  }, [settings, loaded]);

  useEffect(() => {
    if (!loaded) return;
    void saveJsonSetting(LAST_KEY, lastPlayed).catch(() => undefined);
  }, [lastPlayed, loaded]);

  const platformsPresent = useMemo(() => Array.from(new Set(games.map((g) => g.platform))), [games]);
  useEffect(() => {
    if (!loaded) return;
    void publishGamingState({
      gameCount: games.length,
      installedCount: countInstalled(games),
      lastGame: lastPlayed?.name ?? null,
      lastLaunchedAt: lastPlayed?.at ?? null,
      platforms: platformsPresent,
    });
  }, [games, loaded, lastPlayed, platformsPresent]);

  /* ------------------------ Spielzeit-Erfassung ------------------------ */

  useEffect(() => {
    if (!host.isDesktop || !settings.trackPlaytime || !loaded) {
      setRunningNames([]);
      return;
    }
    let alive = true;
    const sessions = new Map<string, { start: number; gameId: string; name: string }>();
    const tick = async () => {
      try {
        const list = await gamingInvoke<Array<{ name: string; pid: number }>>('nero:gaming:processes');
        if (!alive || !Array.isArray(list)) return;
        const running = new Set(list.map((p) => String(p?.name || '').toLowerCase()));
        const byProc = new Map<string, GameEntry>();
        for (const g of gamesRef.current) {
          const proc = processNameFromExe(g.exePath);
          if (proc && !byProc.has(proc)) byProc.set(proc, g);
        }
        setRunningNames(Array.from(running).filter((n) => byProc.has(n)));
        const now = Date.now();
        for (const [proc, g] of byProc) {
          const isRunning = running.has(proc);
          const session = sessions.get(proc);
          if (isRunning && !session) {
            sessions.set(proc, { start: now, gameId: g.id, name: g.name });
            setLastPlayed({ name: g.name, at: now });
          } else if (!isRunning && session) {
            sessions.delete(proc);
            const elapsed = Math.round((now - session.start) / 1000);
            if (elapsed > 0) {
              setGames((prev) =>
                prev.map((x) => (x.id === session.gameId ? { ...x, playSeconds: x.playSeconds + elapsed, lastPlayedAt: now } : x)),
              );
              setLastPlayed({ name: session.name, at: now });
            }
          }
        }
      } catch {
        /* Prozessabfrage ist optional; Fehler nicht als Absturz behandeln */
      }
    };
    void tick();
    const timer = setInterval(() => void tick(), 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [loaded, settings.trackPlaytime]);

  /* ------------------------------ Aktionen ------------------------------ */

  const refreshSuiteApps = useCallback(async () => {
    if (!host.isDesktop) return;
    try {
      const res = await gamingInvoke<{ ok: boolean; apps: SuiteApp[] }>('nero:gaming:gamehub-suite-apps');
      if (res?.ok && Array.isArray(res.apps)) setSuiteApps(res.apps);
    } catch {
      /* Integration ist optional */
    }
  }, []);

  useEffect(() => {
    if (loaded) void refreshSuiteApps();
  }, [loaded, refreshSuiteApps]);

  const scan = useCallback(async () => {
    if (!host.isDesktop) {
      showToast(t('Die Spieleerkennung ist nur in der Windows-App verfügbar.', 'Game detection is only available in the Windows app.'), 'warn');
      return;
    }
    if (scanning) return;
    setScanning(true);
    try {
      const res = await gamingInvoke<ScanResult>('nero:gaming:gamehub-scan');
      if (!res || res.ok === false) throw new Error(res?.error || t('Scan fehlgeschlagen.', 'Scan failed.'));
      const now = res.scannedAt || Date.now();
      const merged = mergeGameLibrary(gamesRef.current, res.games || [], now);
      setGames(merged.games);
      const meta: ScanMeta = {
        launchers: Array.isArray(res.launchers) ? res.launchers : emptyLauncherList(),
        scannedAt: now,
        durationMs: res.durationMs || 0,
        errors: res.errors || [],
      };
      setLastScan(meta);
      void saveJsonSetting(SCAN_KEY, meta).catch(() => undefined);
      showToast(
        t(
          `Scan abgeschlossen: ${merged.added} neu, ${merged.updated} aktualisiert, ${merged.games.length} insgesamt.`,
          `Scan complete: ${merged.added} new, ${merged.updated} updated, ${merged.games.length} total.`,
        ),
        'ok',
      );
      log.info('Spiele-Scan abgeschlossen', { added: merged.added, updated: merged.updated, total: merged.games.length });
    } catch (e) {
      log.error('Spiele-Scan fehlgeschlagen', e);
      showToast(String((e as Error).message || e), 'err');
    } finally {
      setScanning(false);
    }
  }, [scanning, showToast, t]);

  const updateGame = useCallback((id: string, patch: Partial<GameEntry>) => {
    setGames((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  }, []);

  const launchGame = useCallback(
    async (game: GameEntry) => {
      if (!game.exePath) {
        showToast(t('Für dieses Spiel ist keine Startdatei bekannt.', 'No executable is known for this game.'), 'warn');
        return;
      }
      if (!host.isDesktop) {
        showToast(t('Spiele starten ist nur in der Windows-App möglich.', 'Launching games is only available in the Windows app.'), 'warn');
        return;
      }
      setBusy(`launch:${game.id}`);
      try {
        const res = await gamingInvoke<{ ok: boolean; error?: string }>('nero:gaming:gamehub-launch', {
          exePath: game.exePath,
          args: game.launchArgs,
        });
        if (!res?.ok) throw new Error(res?.error || t('Start fehlgeschlagen.', 'Launch failed.'));
        const now = Date.now();
        updateGame(game.id, { lastPlayedAt: now });
        setLastPlayed({ name: game.name, at: now });
        showToast(t(`${game.name} wird gestartet.`, `${game.name} is starting.`), 'ok');
        log.info('Spiel gestartet', game.name);
      } catch (e) {
        log.error('Spielstart fehlgeschlagen', e);
        showToast(String((e as Error).message || e), 'err');
      } finally {
        setBusy(null);
      }
    },
    [showToast, t, updateGame],
  );

  const openDetail = useCallback(
    (id: string) => {
      const g = gamesRef.current.find((x) => x.id === id);
      if (!g) return;
      setSelectedId(id);
      setDraft(toDraft(g));
      setDeleteConfirm(false);
      void refreshSuiteApps();
    },
    [refreshSuiteApps],
  );

  const closeDetail = useCallback(() => {
    setSelectedId(null);
    setDraft(null);
    setDeleteConfirm(false);
  }, []);

  const saveDraft = useCallback(() => {
    if (!draft) return;
    const normalized = fromDraft(draft);
    if (!normalized) {
      showToast(t('Name und Startdatei dürfen nicht leer sein.', 'Name and executable must not be empty.'), 'warn');
      return;
    }
    setGames((prev) => prev.map((g) => (g.id === draft.id ? normalized : g)));
    setDraft(toDraft(normalized));
    showToast(t('Änderungen gespeichert.', 'Changes saved.'), 'ok');
  }, [draft, showToast, t]);

  const toggleFavorite = useCallback(
    (id: string, event?: React.MouseEvent) => {
      event?.stopPropagation();
      const g = gamesRef.current.find((x) => x.id === id);
      if (!g) return;
      const next = !g.favorite;
      updateGame(id, { favorite: next });
      if (draft && draft.id === id) setDraft({ ...draft, favorite: next });
    },
    [draft, updateGame],
  );

  const openFolder = useCallback(
    async (dirPath: string) => {
      if (!dirPath) {
        showToast(t('Kein Installationsordner bekannt.', 'No install folder known.'), 'warn');
        return;
      }
      if (!host.isDesktop) {
        showToast(t('Ordner öffnen ist nur in der Windows-App möglich.', 'Opening folders is only available in the Windows app.'), 'warn');
        return;
      }
      try {
        const res = await gamingInvoke<{ ok: boolean; error?: string }>('nero:gaming:gamehub-open-folder', { path: dirPath });
        if (!res?.ok) throw new Error(res?.error || t('Ordner konnte nicht geöffnet werden.', 'Could not open folder.'));
      } catch (e) {
        showToast(String((e as Error).message || e), 'err');
      }
    },
    [showToast, t],
  );

  const createShortcut = useCallback(
    async (game: GameEntry) => {
      if (!host.isDesktop) {
        showToast(t('Verknüpfungen sind nur in der Windows-App verfügbar.', 'Shortcuts are only available in the Windows app.'), 'warn');
        return;
      }
      if (!game.exePath) {
        showToast(t('Keine Startdatei vorhanden.', 'No executable available.'), 'warn');
        return;
      }
      setBusy(`shortcut:${game.id}`);
      try {
        const res = await gamingInvoke<{ ok: boolean; path?: string; error?: string }>('nero:gaming:gamehub-shortcut', {
          name: game.name,
          exePath: game.exePath,
          args: game.launchArgs,
        });
        if (!res?.ok) throw new Error(res?.error || t('Verknüpfung fehlgeschlagen.', 'Shortcut failed.'));
        showToast(t(`Desktop-Verknüpfung erstellt: ${res.path}`, `Desktop shortcut created: ${res.path}`), 'ok');
      } catch (e) {
        showToast(String((e as Error).message || e), 'err');
      } finally {
        setBusy(null);
      }
    },
    [showToast, t],
  );

  const importCover = useCallback(async () => {
    if (!draft) return;
    if (!host.isDesktop) {
      showToast(t('Cover-Import ist nur in der Windows-App verfügbar.', 'Cover import is only available in the Windows app.'), 'warn');
      return;
    }
    try {
      const picked = await gamingInvoke<{ path: string; name: string } | null>('nero:gaming:pick-file', {
        extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'],
        title: t('Lokales Cover-Bild wählen', 'Choose local cover image'),
      });
      if (!picked?.path) return;
      const res = await gamingInvoke<{ ok: boolean; dataUrl?: string; error?: string }>('nero:gaming:gamehub-import-cover', { path: picked.path });
      if (!res?.ok || !res.dataUrl) throw new Error(res?.error || t('Bild konnte nicht gelesen werden.', 'Could not read image.'));
      const coverDataUrl = res.dataUrl;
      setDraft((prev) => (prev ? { ...prev, coverDataUrl } : prev));
      setGames((prev) => prev.map((g) => (g.id === draft.id ? { ...g, coverDataUrl } : g)));
      showToast(t('Cover übernommen.', 'Cover imported.'), 'ok');
    } catch (e) {
      showToast(String((e as Error).message || e), 'err');
    }
  }, [draft, showToast, t]);

  const removeCover = useCallback(() => {
    if (!draft) return;
    setDraft({ ...draft, coverDataUrl: '' });
    setGames((prev) => prev.map((g) => (g.id === draft.id ? { ...g, coverDataUrl: '' } : g)));
  }, [draft]);

  const removeFromLibrary = useCallback(() => {
    if (!draft) return;
    setGames((prev) => prev.filter((g) => g.id !== draft.id));
    closeDetail();
    showToast(t('Eintrag aus der Bibliothek entfernt – Dateien auf dem Datenträger bleiben unverändert.', 'Removed from library – files on disk are untouched.'), 'ok');
  }, [closeDetail, draft, showToast, t]);

  const startSuiteApp = useCallback(
    async (app: SuiteApp) => {
      if (!app.installed || !app.exePath) {
        showToast(t(`${app.productName} ist nicht installiert.`, `${app.productName} is not installed.`), 'warn');
        return;
      }
      try {
        const res = await gamingInvoke<{ ok: boolean; error?: string }>('nero:gaming:launch-exe', { exePath: app.exePath });
        if (!res?.ok) throw new Error(res?.error || 'Start fehlgeschlagen.');
        showToast(t(`${app.productName} wird gestartet.`, `${app.productName} is starting.`), 'ok');
      } catch (e) {
        showToast(String((e as Error).message || e), 'err');
      }
    },
    [showToast, t],
  );

  const pickManualExe = useCallback(async () => {
    if (!host.isDesktop) {
      showToast(t('Dateiauswahl ist nur in der Windows-App verfügbar.', 'File picker is only available in the Windows app.'), 'warn');
      return;
    }
    try {
      const picked = await gamingInvoke<{ path: string; name: string } | null>('nero:gaming:pick-file', {
        extensions: ['exe', 'lnk', 'bat', 'cmd'],
        title: t('Startdatei des Spiels wählen', 'Choose game executable'),
      });
      if (!picked?.path) return;
      setAddPath(picked.path);
      if (!addName.trim()) setAddName(picked.name.replace(/\.(exe|lnk|bat|cmd)$/i, ''));
    } catch (e) {
      showToast(String((e as Error).message || e), 'err');
    }
  }, [addName, showToast, t]);

  const submitManual = useCallback(() => {
    const game = createManualGame({ name: addName, exePath: addPath });
    if (!game) {
      showToast(t('Bitte Name und Startdatei angeben.', 'Please enter a name and executable.'), 'warn');
      return;
    }
    const key = normalizePathKey(game.exePath);
    if (gamesRef.current.some((g) => g.exePath && normalizePathKey(g.exePath) === key)) {
      showToast(t('Diese Startdatei ist bereits in der Bibliothek.', 'This executable is already in the library.'), 'warn');
      return;
    }
    setGames((prev) => [...prev, game]);
    setAddOpen(false);
    setAddName('');
    setAddPath('');
    setSelectedId(game.id);
    setDraft(toDraft(game));
    setDeleteConfirm(false);
    void refreshSuiteApps();
    showToast(t('Spiel zur Bibliothek hinzugefügt.', 'Game added to library.'), 'ok');
  }, [addName, addPath, refreshSuiteApps, showToast, t]);

  const exportLibrary = useCallback(async () => {
    try {
      const res = await exportGamingJson(`NeroGameHub-Bibliothek-${nowStamp()}.json`, exportLibraryPayload(gamesRef.current), 'NeroGameHub');
      if (!res.cancelled) showToast(t(`Bibliothek exportiert: ${res.name}`, `Library exported: ${res.name}`), 'ok');
    } catch (e) {
      showToast(String((e as Error).message || e), 'err');
    }
  }, [showToast, t]);

  const importLibrary = useCallback(async () => {
    try {
      const file = await importGamingJson<unknown>(['json']);
      if (!file) return;
      const imported = validateLibraryImport(file.data);
      if (!imported.length) {
        showToast(t('Die Datei enthält keine Spiele.', 'The file contains no games.'), 'warn');
        return;
      }
      let added = 0;
      let existing = 0;
      setGames((prev) => {
        const next = [...prev];
        const keys = new Set(prev.map((g) => (g.exePath ? `exe:${normalizePathKey(g.exePath)}` : `id:${g.id}`)));
        for (const g of imported) {
          const key = g.exePath ? `exe:${normalizePathKey(g.exePath)}` : `id:${g.id}`;
          if (keys.has(key)) {
            existing++;
            continue;
          }
          keys.add(key);
          next.push(g);
          added++;
        }
        return next;
      });
      showToast(
        t(`${added} Spiel(e) importiert, ${existing} bereits vorhanden.`, `${added} game(s) imported, ${existing} already present.`),
        'ok',
      );
    } catch (e) {
      showToast(String((e as Error).message || e), 'err');
    }
  }, [showToast, t]);

  const exportDiagnostics = useCallback(async () => {
    try {
      const diag = await collectGamingDiagnostics('nerogamehub', 'NeroGameHub', '1.1.0', lang, {
        games: gamesRef.current.length,
        launchers: lastScan?.launchers ?? [],
        lastScanAt: lastScan?.scannedAt ?? null,
      });
      const res = await exportGamingJson(`NeroGameHub-Diagnose-${nowStamp()}.json`, diag, 'NeroGameHub');
      if (!res.cancelled) showToast(t(`Diagnose exportiert: ${res.name}`, `Diagnostics exported: ${res.name}`), 'ok');
    } catch (e) {
      showToast(String((e as Error).message || e), 'err');
    }
  }, [lang, lastScan, showToast, t]);

  /* ------------------------------ Ableitungen ------------------------------ */

  const tags = useMemo(() => allTags(games), [games]);
  const filtered = useMemo(
    () =>
      filterAndSortGames(games, {
        query,
        platform,
        favoriteOnly,
        tag: tagFilter === 'all' ? '' : tagFilter,
        sort: sortBy,
      }),
    [games, query, platform, favoriteOnly, tagFilter, sortBy],
  );
  const installedCount = countInstalled(games);
  const favoriteCount = games.filter((g) => g.favorite).length;
  const totalSize = games.reduce((sum, g) => sum + (g.sizeBytes ?? 0), 0);
  const runningCount = games.filter((g) => g.exePath && runningNames.includes(processNameFromExe(g.exePath))).length;
  const launchers = lastScan?.launchers ?? emptyLauncherList();

  const sections = [
    { id: 'library', label: t('Bibliothek', 'Library'), icon: <LibraryIcon size={15} />, badge: games.length || undefined },
    { id: 'sources', label: t('Quellen & Scan', 'Sources & scan'), icon: <FolderSearch size={15} />, badge: launchers.filter((l) => l.found).length || undefined },
    { id: 'settings', label: t('Einstellungen', 'Settings'), icon: <SettingsIcon size={15} /> },
  ];

  return (
    <GamingShell
      appId="nerogamehub"
      name="NeroGameHub"
      subtitle={t('Spielebibliothek', 'Game library')}
      sections={sections}
      active={section}
      onSection={(id) => setSection(id as Section)}
      version="1.1.0"
      lang={lang}
      theme={prefs.theme}
      onLang={setLang}
      onTheme={setTheme}
      headerRight={
        <button type="button" className="g-btn primary sm" onClick={() => void scan()} disabled={scanning || !host.isDesktop}>
          {scanning ? <RefreshCw size={13} className="gh-spin" /> : <RefreshCw size={13} />}
          {scanning ? t('Scan läuft…', 'Scanning…') : t('Spiele scannen', 'Scan games')}
        </button>
      }
    >
      {!host.isDesktop && (
        <Notice tone="info">
          {t(
            'Vorschau/Web: Spieleerkennung, Spielstart, Verknüpfungen und Suite-Integration sind nur in der Windows-App verfügbar. Bibliothek importieren bleibt möglich.',
            'Preview/web: game detection, launching, shortcuts and suite integration are only available in the Windows app. Importing a library still works.',
          )}
        </Notice>
      )}

      {section === 'library' && (
        <>
          <PageHead
            kicker="NERO GAMING · LIBRARY"
            title={t('Spielebibliothek', 'Game library')}
            description={t(
              'Erkennt installierte Spiele aus lokalen Launcher-Daten, verwaltet Favoriten, Tags, Notizen, Spielzeit und Startparameter – ohne Spiele zu verändern.',
              'Detects installed games from local launcher data and manages favorites, tags, notes, playtime and launch options – without modifying games.',
            )}
            actions={
              <>
                <button type="button" className="g-btn" onClick={() => setAddOpen(true)}>
                  <Plus size={14} /> {t('Spiel hinzufügen', 'Add game')}
                </button>
                <button type="button" className="g-btn primary" onClick={() => void scan()} disabled={scanning || !host.isDesktop}>
                  {scanning ? <RefreshCw size={14} className="gh-spin" /> : <RefreshCw size={14} />}
                  {t('Scannen', 'Scan')}
                </button>
              </>
            }
          />

          <div className="g-grid g-grid-4">
            <div className="g-metric tone-accent">
              <div className="g-metric-label">{t('Spiele in Bibliothek', 'Games in library')}</div>
              <div className="g-metric-value">{games.length}</div>
              <div className="g-metric-sub">{t(`${installedCount} mit Startdatei`, `${installedCount} with executable`)}</div>
            </div>
            <div className="g-metric">
              <div className="g-metric-label">{t('Favoriten', 'Favorites')}</div>
              <div className="g-metric-value">{favoriteCount}</div>
              <div className="g-metric-sub">{t(`${tags.length} Tags vergeben`, `${tags.length} tags in use`)}</div>
            </div>
            <div className="g-metric">
              <div className="g-metric-label">{t('Erfasste Spielzeit', 'Tracked playtime')}</div>
              <div className="g-metric-value">
                {Math.round(games.reduce((s, g) => s + g.playSeconds, 0) / 360) / 10}
                <small>Std.</small>
              </div>
              <div className="g-metric-sub">{settings.trackPlaytime ? t('Erfassung aktiv', 'Tracking active') : t('Erfassung aus', 'Tracking off')}</div>
            </div>
            <div className="g-metric">
              <div className="g-metric-label">{t('Bekannte Größe', 'Known size')}</div>
              <div className="g-metric-value">{totalSize > 0 ? formatBytes(totalSize) : '—'}</div>
              <div className="g-metric-sub">{runningCount > 0 ? t(`${runningCount} Spiel(e) laufen`, `${runningCount} game(s) running`) : t('Kein Spiel erkannt', 'No game detected')}</div>
            </div>
          </div>

          <Panel>
            <div className="gh-filters">
              <label className="gh-search">
                <Search size={14} />
                <input
                  className="g-input"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('Spiel, Pfad, Tag oder Notiz suchen …', 'Search game, path, tag or note …')}
                  aria-label={t('Suche', 'Search')}
                />
              </label>
              <label className="g-label gh-filter-field">
                {t('Plattform', 'Platform')}
                <select className="g-select" value={platform} onChange={(e) => setPlatform(e.target.value)}>
                  <option value="all">{t('Alle Plattformen', 'All platforms')}</option>
                  {platformsPresent.map((p) => (
                    <option key={p} value={p}>
                      {PLATFORM_LABELS[p]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="g-label gh-filter-field">
                {t('Tag', 'Tag')}
                <select className="g-select" value={tagFilter} onChange={(e) => setTagFilter(e.target.value)}>
                  <option value="all">{t('Alle Tags', 'All tags')}</option>
                  {tags.map((tag) => (
                    <option key={tag} value={tag}>
                      {tag}
                    </option>
                  ))}
                </select>
              </label>
              <label className="g-label gh-filter-field">
                {t('Sortierung', 'Sort')}
                <select className="g-select" value={sortBy} onChange={(e) => setSortBy(e.target.value as NonNullable<GameFilter['sort']>)}>
                  <option value="name">{t('Name', 'Name')}</option>
                  <option value="platform">{t('Plattform', 'Platform')}</option>
                  <option value="recent">{t('Zuletzt gespielt', 'Recently played')}</option>
                  <option value="size">{t('Größe', 'Size')}</option>
                  <option value="playtime">{t('Spielzeit', 'Playtime')}</option>
                  <option value="added">{t('Hinzugefügt', 'Added')}</option>
                </select>
              </label>
              <button
                type="button"
                className={`g-btn ${favoriteOnly ? 'active' : 'ghost'}`}
                onClick={() => setFavoriteOnly((v) => !v)}
                aria-pressed={favoriteOnly}
              >
                <Star size={14} /> {t('Nur Favoriten', 'Favorites only')}
              </button>
            </div>
            <div className="gh-filter-summary g-small g-muted">
              {t(`${filtered.length} von ${games.length} Spielen angezeigt`, `${filtered.length} of ${games.length} games shown`)}
              {lastScan && (
                <span>
                  {' '}
                  · {t('Letzter Scan', 'Last scan')}: {formatDate(lastScan.scannedAt)} ({Math.round(lastScan.durationMs)} ms)
                </span>
              )}
            </div>
          </Panel>

          {games.length === 0 ? (
            <EmptyState
              title={t('Noch keine Spiele in der Bibliothek', 'No games in the library yet')}
              text={t(
                'Starte einen Scan, um Steam, Epic, GOG, Ubisoft, EA, Xbox, Battle.net und Riot zu prüfen, oder füge ein Spiel manuell hinzu.',
                'Run a scan to check Steam, Epic, GOG, Ubisoft, EA, Xbox, Battle.net and Riot, or add a game manually.',
              )}
            />
          ) : filtered.length === 0 ? (
            <EmptyState
              title={t('Keine Treffer für diese Filter', 'No matches for these filters')}
              text={t('Setze Suche oder Filter zurück.', 'Reset the search or filters.')}
            />
          ) : (
            <div className="gh-grid">
              {filtered.map((game) => {
                const proc = processNameFromExe(game.exePath);
                const isRunning = !!proc && runningNames.includes(proc);
                return (
                  <article key={game.id} className={`gh-card ${isRunning ? 'running' : ''}`}>
                    <button type="button" className="gh-card-open" onClick={() => openDetail(game.id)} aria-label={`${game.name} öffnen`}>
                      <GameCover game={game} />
                      <div className="gh-card-body">
                        <div className="gh-card-top">
                          <PlatformPill platform={game.platform} />
                          {isRunning && <Pill tone="ok">{t('Läuft', 'Running')}</Pill>}
                        </div>
                        <h3>{game.name}</h3>
                        <div className="gh-card-meta">
                          <span>
                            <HardDrive size={12} /> {game.sizeBytes ? formatBytes(game.sizeBytes) : t('Größe unbekannt', 'Size unknown')}
                          </span>
                          <span>
                            <Clock size={12} /> {formatPlaytime(game.playSeconds, lang)}
                          </span>
                        </div>
                        <div className="gh-card-status">
                          {game.exePath ? (
                            <span className="gh-status-ready">
                              <CheckCircle2 size={12} /> {t('Startbereit', 'Ready to launch')}
                            </span>
                          ) : (
                            <span className="gh-status-missing">
                              <AlertTriangle size={12} /> {t('Keine Startdatei', 'No executable')}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                    <div className="gh-card-actions">
                      <button
                        type="button"
                        className="g-btn primary sm"
                        disabled={!game.exePath || busy === `launch:${game.id}`}
                        onClick={() => void launchGame(game)}
                        title={t('Spiel starten', 'Launch game')}
                      >
                        {busy === `launch:${game.id}` ? <RefreshCw size={13} className="gh-spin" /> : <Play size={13} />}
                        {t('Starten', 'Play')}
                      </button>
                      <button
                        type="button"
                        className={`g-btn ghost sm gh-star ${game.favorite ? 'is-fav' : ''}`}
                        onClick={(e) => toggleFavorite(game.id, e)}
                        title={game.favorite ? t('Favorit entfernen', 'Remove favorite') : t('Als Favorit markieren', 'Mark favorite')}
                        aria-pressed={game.favorite}
                      >
                        <Star size={14} fill={game.favorite ? 'currentColor' : 'none'} />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {section === 'sources' && (
        <>
          <PageHead
            kicker="NERO GAMING · DISCOVERY"
            title={t('Quellen & Scan', 'Sources & scan')}
            description={t(
              'NeroGameHub liest ausschließlich lokale Bibliotheks- und Manifest-Dateien sowie Registry-Einträge. Spiele werden nicht verändert, verschoben oder gelöscht.',
              'NeroGameHub only reads local library/manifest files and registry entries. Games are never modified, moved or deleted.',
            )}
            actions={
              <button type="button" className="g-btn primary" onClick={() => void scan()} disabled={scanning || !host.isDesktop}>
                {scanning ? <RefreshCw size={14} className="gh-spin" /> : <RefreshCw size={14} />}
                {scanning ? t('Scan läuft…', 'Scanning…') : t('Jetzt scannen', 'Scan now')}
              </button>
            }
          />
          {lastScan ? (
            <Panel
              title={t('Ergebnis des letzten Scans', 'Last scan result')}
              hint={t(`Dauer ${Math.round(lastScan.durationMs)} ms`, `Duration ${Math.round(lastScan.durationMs)} ms`)}
            >
              {lastScan.errors.length > 0 && (
                <Notice tone="warn">
                  <AlertTriangle size={14} /> {lastScan.errors.join(' · ')}
                </Notice>
              )}
              <div className="gh-source-list">
                {lastScan.launchers.map((l) => (
                  <div key={l.id} className={`gh-source-row ${l.found ? 'found' : ''}`}>
                    <span className={`gh-source-dot ${l.found ? 'on' : ''}`} />
                    <strong>{l.label}</strong>
                    <Pill tone={l.found ? 'ok' : 'default'}>{l.found ? t('gefunden', 'found') : t('nicht gefunden', 'not found')}</Pill>
                    <span className="gh-source-count">{l.count} {t('Spiele', 'games')}</span>
                    <span className="g-small g-muted gh-source-note">{l.note}</span>
                  </div>
                ))}
              </div>
            </Panel>
          ) : (
            <Notice tone="info">
              <Info size={14} /> {t('Noch kein Scan durchgeführt. Die Bibliothek kann auch manuell gefüllt werden.', 'No scan has been run yet. The library can also be filled manually.')}
            </Notice>
          )}
          <Panel title={t('Unterstützte Quellen', 'Supported sources')}>
            <div className="gh-info-grid">
              <div><strong>Steam</strong><span>{t('libraryfolders.vdf + appmanifest_*.acf', 'libraryfolders.vdf + appmanifest_*.acf')}</span></div>
              <div><strong>Epic Games</strong><span>{t('Launcher-Manifeste (*.item JSON)', 'Launcher manifests (*.item JSON)')}</span></div>
              <div><strong>GOG</strong><span>{t('Registry-Einträge (GOG.com\\Games)', 'Registry entries (GOG.com\\Games)')}</span></div>
              <div><strong>Ubisoft Connect</strong><span>{t('Registry/Installationsordner', 'Registry/install folders')}</span></div>
              <div><strong>EA App</strong><span>{t('Registry/Installationsordner', 'Registry/install folders')}</span></div>
              <div><strong>Xbox</strong><span>{t('Laufwerksordner XboxGames (keine Xbox-App-Metadaten)', 'XboxGames drive folders (no Xbox app metadata)')}</span></div>
              <div><strong>Battle.net</strong><span>{t('Best-Effort über Deinstallations-Einträge', 'Best effort via uninstall entries')}</span></div>
              <div><strong>Riot Games</strong><span>{t('Ordnererkennung unter Riot Games', 'Folder detection under Riot Games')}</span></div>
              <div><strong>{t('Manuell', 'Manual')}</strong><span>{t('Startdatei frei wählen', 'Choose executable manually')}</span></div>
            </div>
          </Panel>
        </>
      )}

      {section === 'settings' && (
        <>
          <PageHead
            kicker="NERO GAMING · SETTINGS"
            title={t('Einstellungen', 'Settings')}
            description={t('Lokale Bibliotheksverwaltung, Export und Diagnose.', 'Local library management, export and diagnostics.')}
          />
          <Panel title={t('Bibliothek & Spielzeit', 'Library & playtime')}>
            <div className="g-col">
              <label className="gh-toggle-row">
                <input
                  type="checkbox"
                  checked={settings.trackPlaytime}
                  onChange={(e) => setSettings((s) => ({ ...s, trackPlaytime: e.target.checked }))}
                />
                <span>
                  <strong>{t('Spielzeit automatisch erfassen', 'Track playtime automatically')}</strong>
                  <small className="g-muted">
                    {t(
                      'Prüft alle 3 Sekunden die Prozessliste. Läuft die Startdatei eines Bibliothek-Spiels, wird die Zeit bis zum Beenden addiert. Keine Eingriffe in das Spiel.',
                      'Checks the process list every 3 seconds. When a library game executable runs, elapsed time is added until it exits. No interaction with the game.',
                    )}
                  </small>
                </span>
              </label>
              <div className="g-row">
                <button type="button" className="g-btn" onClick={() => void exportLibrary()}>
                  <Download size={14} /> {t('Bibliothek exportieren', 'Export library')}
                </button>
                <button type="button" className="g-btn" onClick={() => void importLibrary()}>
                  <Upload size={14} /> {t('Bibliothek importieren', 'Import library')}
                </button>
                <button type="button" className="g-btn" onClick={() => void exportDiagnostics()}>
                  <FileText size={14} /> {t('Diagnose exportieren', 'Export diagnostics')}
                </button>
              </div>
              <Notice tone="info">
                <Shield size={14} />
                {t(
                  'Exportierte Bibliotheken enthalten keine Cover-Bilder. Importierte Einträge werden zusammengeführt und überschreiben vorhandene Einträge nicht.',
                  'Exported libraries do not include cover images. Imported entries are merged and do not overwrite existing entries.',
                )}
              </Notice>
            </div>
          </Panel>
          <Panel title={t('Daten & Datenschutz', 'Data & privacy')}>
            <dl className="g-kv">
              <dt>{t('Bibliothek', 'Library')}</dt>
              <dd className="g-mono">{t('Lokaler AppData-Speicher (kv)', 'Local app storage (kv)')}</dd>
              <dt>{t('Spiele', 'Games')}</dt>
              <dd>{t('Start, Ordner öffnen und Verknüpfung nur nach ausdrücklicher Aktion.', 'Launch, open folder and shortcut only on explicit action.')}</dd>
              <dt>{t('Datenordner', 'Data folder')}</dt>
              <dd className="g-mono">{appInfo?.appDataDir || '—'}</dd>
              <dt>{t('Version', 'Version')}</dt>
              <dd>NeroGameHub 1.1.0</dd>
            </dl>
          </Panel>
        </>
      )}

      {/* Detail-Modal */}
      {draft && (
        <Modal title={draft.name} onClose={closeDetail} wide>
          <div className="gh-detail">
            <div className="gh-detail-cover">
              <GameCover game={draft} large />
              <div className="g-row">
                <button type="button" className="g-btn sm" onClick={() => void importCover()}>
                  <ImageIcon size={13} /> {t('Cover wählen', 'Choose cover')}
                </button>
                {draft.coverDataUrl && (
                  <button type="button" className="g-btn ghost sm" onClick={removeCover}>
                    <X size={13} /> {t('Entfernen', 'Remove')}
                  </button>
                )}
              </div>
              <span className="g-small g-muted">{t('Lokales Bild (PNG/JPG/WebP/GIF, max. 1,5 MB). Kein Online-Abruf.', 'Local image (PNG/JPG/WebP/GIF, max 1.5 MB). No online fetch.')}</span>
            </div>
            <div className="gh-detail-main">
              <div className="g-row g-between">
                <PlatformPill platform={draft.platform} />
                <button
                  type="button"
                  className={`g-btn ghost sm ${draft.favorite ? 'is-fav' : ''}`}
                  onClick={() => toggleFavorite(draft.id)}
                >
                  <Star size={14} fill={draft.favorite ? 'currentColor' : 'none'} />
                  {draft.favorite ? t('Favorit', 'Favorite') : t('Als Favorit', 'Set favorite')}
                </button>
              </div>
              <div className="g-grid g-grid-2">
                <label className="g-label">
                  {t('Name', 'Name')}
                  <input className="g-input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                </label>
                <label className="g-label">
                  {t('Plattform', 'Platform')}
                  <select
                    className="g-select"
                    value={draft.platform}
                    onChange={(e) => setDraft({ ...draft, platform: e.target.value as GamePlatform })}
                  >
                    {(Object.keys(PLATFORM_LABELS) as GamePlatform[]).map((p) => (
                      <option key={p} value={p}>
                        {PLATFORM_LABELS[p]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="g-label">
                {t('Startdatei', 'Executable')}
                <input className="g-input g-mono" value={draft.exePath} onChange={(e) => setDraft({ ...draft, exePath: e.target.value })} />
              </label>
              <label className="g-label">
                {t('Installationsordner', 'Install folder')}
                <input className="g-input g-mono" value={draft.installPath} onChange={(e) => setDraft({ ...draft, installPath: e.target.value })} />
              </label>
              <div className="g-grid g-grid-2">
                <label className="g-label">
                  {t('Startparameter', 'Launch arguments')}
                  <input
                    className="g-input g-mono"
                    value={draft.launchArgs}
                    onChange={(e) => setDraft({ ...draft, launchArgs: e.target.value })}
                    placeholder="-windowed"
                  />
                </label>
                <label className="g-label">
                  {t('Spielprofil (Notiz)', 'Game profile (note)')}
                  <input
                    className="g-input"
                    value={draft.profileName}
                    onChange={(e) => setDraft({ ...draft, profileName: e.target.value })}
                    placeholder={t('z. B. Wettkampf-Profil', 'e.g. competitive profile')}
                  />
                </label>
              </div>
              <label className="g-label">
                <span className="g-row">
                  <Tag size={13} /> {t('Tags (kommagetrennt)', 'Tags (comma separated)')}
                </span>
                <input className="g-input" value={draft.tagsText} onChange={(e) => setDraft({ ...draft, tagsText: e.target.value })} placeholder="FPS, Koop" />
              </label>
              <label className="g-label">
                {t('Eigene Notizen', 'Personal notes')}
                <textarea className="g-textarea" value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
              </label>
              <dl className="g-kv g-small">
                <dt>{t('Quelle', 'Source')}</dt>
                <dd>{draft.source}</dd>
                <dt>{t('Größe', 'Size')}</dt>
                <dd>{draft.sizeBytes ? formatBytes(draft.sizeBytes) : t('unbekannt', 'unknown')}</dd>
                <dt>{t('Spielzeit', 'Playtime')}</dt>
                <dd>{formatPlaytime(draft.playSeconds, lang)}</dd>
                <dt>{t('Zuletzt gespielt', 'Last played')}</dt>
                <dd>{draft.lastPlayedAt ? formatDate(draft.lastPlayedAt) : '—'}</dd>
              </dl>
              <div className="g-row">
                <button type="button" className="g-btn primary" onClick={saveDraft}>
                  <Save size={14} /> {t('Änderungen speichern', 'Save changes')}
                </button>
                <button
                  type="button"
                  className="g-btn"
                  disabled={!draft.exePath || busy === `launch:${draft.id}`}
                  onClick={() => {
                    const normalized = fromDraft(draft);
                    if (normalized) void launchGame(normalized);
                  }}
                >
                  <Play size={14} /> {t('Spiel starten', 'Launch game')}
                </button>
                <button type="button" className="g-btn" onClick={() => void openFolder(draft.installPath)} disabled={!draft.installPath}>
                  <FolderOpen size={14} /> {t('Ordner öffnen', 'Open folder')}
                </button>
                <button type="button" className="g-btn" disabled={!draft.exePath || busy === `shortcut:${draft.id}`} onClick={() => void createShortcut(draft)}>
                  <Link2 size={14} /> {t('Desktop-Verknüpfung', 'Desktop shortcut')}
                </button>
                <button type="button" className="g-btn danger" onClick={() => setDeleteConfirm(true)}>
                  <Trash2 size={14} /> {t('Aus Bibliothek entfernen', 'Remove from library')}
                </button>
              </div>
              {deleteConfirm && (
                <Notice tone="warn">
                  <div className="g-col">
                    <span>
                      {t(
                        `Eintrag „${draft.name}“ nur aus der Bibliothek entfernen? Die Dateien auf dem Datenträger bleiben unverändert.`,
                        `Remove “${draft.name}” from the library only? Files on disk stay untouched.`,
                      )}
                    </span>
                    <div className="g-row">
                      <button type="button" className="g-btn danger sm" onClick={removeFromLibrary}>
                        {t('Nur Eintrag entfernen', 'Remove entry only')}
                      </button>
                      <button type="button" className="g-btn ghost sm" onClick={() => setDeleteConfirm(false)}>
                        {t('Abbrechen', 'Cancel')}
                      </button>
                    </div>
                  </div>
                </Notice>
              )}
            </div>
          </div>
          <div className="gh-suite">
            <div className="g-section-title">
              <Monitor size={13} /> {t('NERO GAMING Integration', 'NERO GAMING integration')}
            </div>
            <div className="gh-suite-buttons">
              {suiteApps.length === 0 && <span className="g-small g-muted">{t('Suite-Programme werden gesucht …', 'Looking for suite apps …')}</span>}
              {suiteApps.map((app) => (
                <button
                  key={app.appId}
                  type="button"
                  className="g-btn"
                  disabled={!app.installed || !app.exePath}
                  onClick={() => void startSuiteApp(app)}
                  title={app.exePath || t('nicht installiert', 'not installed')}
                >
                  {SUITE_ICONS[app.appId] || <Activity size={14} />}
                  {app.productName}
                  {!app.installed && <span className="g-small g-muted"> · {t('nicht installiert', 'not installed')}</span>}
                  {app.installed && <ExternalLink size={12} />}
                </button>
              ))}
            </div>
            <span className="g-small g-muted">
              {t(
                'Startet nur die installierte Suite-Anwendung. Es werden keine Spielprozesse verändert oder Profile injiziert.',
                'Only launches the installed suite application. No game processes are modified and no profiles are injected.',
              )}
            </span>
          </div>
        </Modal>
      )}

      {/* Manuell hinzufügen */}
      {addOpen && (
        <Modal title={t('Spiel manuell hinzufügen', 'Add game manually')} onClose={() => setAddOpen(false)}>
          <label className="g-label">
            {t('Startdatei (.exe, .lnk, .bat, .cmd)', 'Executable (.exe, .lnk, .bat, .cmd)')}
            <div className="g-row">
              <input className="g-input g-mono" value={addPath} onChange={(e) => setAddPath(e.target.value)} placeholder="D:\\Spiele\\MeinSpiel\\spiel.exe" />
              <button type="button" className="g-btn" onClick={() => void pickManualExe()}>
                <FolderOpen size={14} /> {t('Wählen', 'Browse')}
              </button>
            </div>
          </label>
          <label className="g-label">
            {t('Anzeigename', 'Display name')}
            <input className="g-input" value={addName} onChange={(e) => setAddName(e.target.value)} placeholder={t('Mein Spiel', 'My game')} />
          </label>
          <div className="g-row">
            <button type="button" className="g-btn primary" onClick={submitManual}>
              <Plus size={14} /> {t('Hinzufügen', 'Add')}
            </button>
            <button type="button" className="g-btn ghost" onClick={() => setAddOpen(false)}>
              {t('Abbrechen', 'Cancel')}
            </button>
          </div>
          <span className="g-small g-muted">
            {t('Es wird nur ein Bibliothekseintrag angelegt; am Spielordner wird nichts geändert.', 'Only a library entry is created; nothing in the game folder is modified.')}
          </span>
        </Modal>
      )}

      {toast && (
        <div className={`gh-toast ${toast.kind}`} role="status">
          {toast.kind === 'ok' ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
          <span>{toast.msg}</span>
        </div>
      )}
    </GamingShell>
  );
}
