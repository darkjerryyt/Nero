import { bytesToBase64, host } from '@nero/platform';
import { APPS, type AppDefinition } from './apps';

export interface AppStatus extends AppDefinition {
  installed: boolean;
  runnable: boolean;
  running: boolean;
  /** true, sobald ein Prozess des Programms ein sichtbares Hauptfenster hat. */
  windowOpen?: boolean;
  exePath: string | null;
  installDir: string | null;
  installedVersion: string | null;
  sizeBytes: number;
  source: string;
  uninstaller: string | null;
  installerPath: string | null;
  installerAvailable: boolean;
  portableAvailable: boolean;
  apkPath: string | null;
  /** Paket aus der Cloud-Update-Quelle, wenn lokal kein Installer vorhanden ist oder die Cloud neuer ist. */
  cloudOffer?: { version: string; file: string; size: number | null; notes: string } | null;
}

export interface BackupInfo {
  name: string;
  size: number;
  updatedAt: number;
}

export type ExtraKind = 'game' | 'program';

export interface ExtraItem {
  id: string;
  name: string;
  path: string;
  args: string;
  kind: ExtraKind;
  favorite: boolean;
  addedAt: number;
  lastLaunchedAt: number | null;
  launchCount: number;
  icon: string | null;
  exists: boolean;
  runnable: boolean;
  running: boolean;
  /** Bei Steam-Spielen: Steam-App-ID und Spielordner (Prozesserkennung). */
  steamAppId?: string;
  installDir?: string;
}

export interface ExtraInput {
  path: string;
  name?: string;
  args?: string;
  kind?: ExtraKind;
  favorite?: boolean;
  steamAppId?: string;
  installDir?: string;
}

export interface ExtraPatch {
  name?: string;
  args?: string;
  kind?: ExtraKind;
  favorite?: boolean;
  path?: string;
}

export interface ExtraPickResult {
  ok?: boolean;
  cancelled?: boolean;
  path?: string;
  name?: string;
  kind?: ExtraKind;
  error?: string;
}

export interface LauncherState {
  apps: AppStatus[];
  releaseDir: string;
  releaseDirExists: boolean;
  dataDir: string;
  docsDir: string;
  backupDir: string;
  backups: BackupInfo[];
  extras: ExtraItem[];
  launcherSettings?: LauncherConfig;
  checksumsAvailable?: boolean;
}

export interface LauncherConfig {
  notifications: boolean;
  splash: boolean;
  startPage: 'home' | 'apps' | 'updates' | 'discovery' | 'projects' | 'extras' | 'gaming' | 'backup';
  updateCheck: 'manual' | 'daily' | 'weekly';
  /** HTTPS-Adresse einer updates.json in einer Cloud (leer = nur lokaler Release-Ordner). */
  updateSource: string;
  autoInstall: boolean;
  lastCheckedAt: number | null;
  autoBackup: boolean;
  backupDays: number;
  scanExtended: boolean;
  discoveryFolders: string[];
  /** Leer = Standardfarbe des Themes; sonst Hex-Wert wie #00FF00. */
  accentColor: string;
  bgColor: string;
  panelColor: string;
  /** Abdunklung des Hintergrundbilds in Prozent (0–90). */
  bgDim: number;
  /** Dateiname des kopierten Hintergrundbilds im Launcher-Datenordner (leer = keins). */
  bgImage: string;
}

export interface DeviceInfo {
  ok: boolean;
  hostname: string;
  platformLabel: string;
  osVersion: string;
  arch: string;
  cpuModel: string;
  cpuCount: number;
  totalMem: number;
  freeMem: number;
  uptime: number;
  systemDrive: string;
  disk: { free: number; total: number } | null;
  dataDir: string;
  docsDir: string;
}

export interface DiscoveryPackage {
  file: string;
  path: string;
  appId: string;
  version: string | null;
  size: number;
  source: string;
}

export interface DiscoveryApp {
  appId: string;
  name: string;
  productName: string;
  found: boolean;
  installed: boolean;
  exePath: string | null;
  exePaths: string[];
  installDir: string | null;
  version: string | null;
  versions: string[];
  sources: string[];
  registry: { displayName: string; version: string; installLocation: string }[];
  shortcuts: { shortcut: string; target: string }[];
  packages: DiscoveryPackage[];
  duplicates: string[];
  damaged: boolean;
  missing: { appId: string; name: string; reason: string; path: string }[];
  notes: string[];
  meta: { productName: string; companyName: string; productVersion: string } | null;
}

export interface DiscoveryResult {
  startedAt: number;
  finishedAt: number;
  durationMs: number;
  cancelled: boolean;
  options: { extended: boolean; includeExternal: boolean; folders: string[] };
  scanned: { dirs: number; files: number; roots: string[] };
  apps: DiscoveryApp[];
  projects: { root: string; count: number; totalSize: number; byApp: Record<string, { count: number; size: number; lastModified: number }> };
  config: { dir: string; exists: boolean; kvFiles: number; hasPlatform: boolean; hasLauncher: boolean; hasExtras: boolean };
  backups: { dir: string; count: number; totalSize: number; latest: { name: string; updatedAt: number; size: number } | null };
  packages: DiscoveryPackage[];
  registry: { displayName: string; version: string; installLocation: string; appId: string | null }[];
  shortcuts: { shortcut: string; target: string }[];
  unconfirmed: { path: string; name: string; hint: string; reason: string }[];
  unknown: { kind: string; name: string; path?: string; appId?: string | null; detail: string }[];
  drives: string[];
  summary: {
    foundApps: number;
    installedApps: number;
    missingApps: number;
    duplicates: number;
    damaged: number;
    projects: number;
    packages: number;
    unconfirmed: number;
    unknown: number;
  };
}

export interface DiscoveryStatus {
  ok?: boolean;
  id: number;
  running: boolean;
  phase: string;
  currentPath: string;
  scannedDirs: number;
  scannedFiles: number;
  percent: number;
  startedAt: number | null;
  finishedAt: number | null;
  durationMs: number | null;
  options: { extended: boolean; includeExternal: boolean } | null;
  error: string | null;
  result: DiscoveryResult | null;
  folders: string[];
}

export interface ReleaseNote {
  version: string;
  date: string;
  title: string;
  notes: string[];
}

export interface UpdateApp {
  appId: string;
  name: string;
  description: string;
  accent: string;
  iconKey: AppDefinition['iconKey'] | 'launcher';
  installed: boolean;
  runnable: boolean;
  running: boolean;
  source: string;
  installedVersion: string | null;
  latestVersion: string;
  installerFile: string | null;
  installerVersion: string | null;
  portable: boolean;
  installerAvailable: boolean;
  /** Das Paket kommt aus der Cloud-Quelle und wird vor der Installation geladen. */
  packageFromCloud?: boolean;
  cloud?: CloudUpdatePackage | null;
  state: 'update' | 'current' | 'install' | 'not-installed' | 'no-package' | 'portable';
  updateAvailable: boolean;
  installAvailable: boolean;
  checksumExpected: string | null;
  checksumAvailable: boolean;
  rollback: { file: string; version: string; source?: 'local' | 'cloud' }[];
  history: ReleaseNote[];
  exePath: string | null;
  selfUpdate?: boolean;
}

export interface UpdateLogEntry {
  ts: number;
  appId: string;
  name: string;
  action: string;
  fromVersion: string | null;
  toVersion: string | null;
  ok: boolean;
  message: string;
}

export interface CloudUpdatePackage {
  version: string;
  file: string;
  url: string;
  sha256: string | null;
  size: number | null;
  notes?: string;
}

export interface UpdateProgress {
  appId: string;
  phase: 'download' | 'install';
  received: number;
  total: number | null;
}

export interface CloudSourceState {
  configured: boolean;
  url: string;
  fetchedAt: number | null;
  generatedAt: number | null;
  error: string | null;
  appCount: number;
}

export interface UpdateCenter {
  ok: boolean;
  generatedAt: number;
  releaseDir: string;
  releaseDirExists: boolean;
  checksumsAvailable: boolean;
  apps: UpdateApp[];
  history: UpdateLogEntry[];
  schedule: { check: 'manual' | 'daily' | 'weekly'; autoInstall: boolean; lastCheckedAt: number | null };
  cloud: CloudSourceState;
  pendingUpdates: number;
  installableCount: number;
}

export interface VerifyResult {
  ok: boolean;
  verified?: boolean;
  hasExpected?: boolean;
  expected?: string | null;
  actual?: string;
  file?: string;
  path?: string;
  message?: string;
  error?: string;
}

export interface FoundFile {
  name: string;
  path: string;
  app: string | null;
  size: number;
  updatedAt: number;
}

export interface ActionResult {
  ok: boolean;
  error?: string;
  message?: string;
  stillRunning?: boolean;
  cancelled?: boolean;
  cleared?: boolean;
  releaseDir?: string;
  exePath?: string;
  name?: string;
}

function androidApi(): Record<string, (...args: unknown[]) => unknown> | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { NeroAndroid?: Record<string, (...args: unknown[]) => unknown> }).NeroAndroid ?? null;
}

function androidInstalled(pkg: string): boolean {
  const api = androidApi();
  if (!api || typeof api.isAppInstalled !== 'function') return false;
  try {
    return !!api.isAppInstalled(pkg);
  } catch {
    return false;
  }
}

const WEB_MOCK_KEY = 'nero:launcher:installed';

function webInstalled(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(WEB_MOCK_KEY) || '{}') as Record<string, boolean>;
  } catch {
    return {};
  }
}

function saveWebInstalled(v: Record<string, boolean>): void {
  try {
    localStorage.setItem(WEB_MOCK_KEY, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

function baseStatus(app: AppDefinition, installed: boolean): AppStatus {
  return {
    ...app,
    installed,
    runnable: installed,
    running: false,
    exePath: null,
    installDir: null,
    installedVersion: installed ? app.version : null,
    sizeBytes: 0,
    source: installed ? 'android' : 'none',
    uninstaller: null,
    installerPath: null,
    installerAvailable: false,
    portableAvailable: false,
    apkPath: null,
  };
}

export async function loadStatus(): Promise<LauncherState> {
  if (host.isDesktop) {
    return host.admin('nero:launcher:list') as Promise<LauncherState>;
  }
  if (host.isAndroid) {
    const apps = APPS.map((a) => baseStatus(a, androidInstalled(a.packageName)));
    return { apps, releaseDir: '', releaseDirExists: false, dataDir: '', docsDir: 'Downloads', backupDir: '', backups: [], extras: [] };
  }
  const flags = webInstalled();
  return {
    apps: APPS.map((a) => baseStatus(a, !!flags[a.id])),
    releaseDir: '',
    releaseDirExists: false,
    dataDir: 'Browser-Speicher',
    docsDir: 'Downloads',
    backupDir: '',
    backups: [],
    extras: [],
  };
}

export async function launchApp(appId: string, opts: { recentId?: string; openPath?: string } = {}): Promise<ActionResult> {
  if (host.isDesktop) {
    return host.admin('nero:launcher:launch', { appId, ...opts }) as Promise<ActionResult>;
  }
  const app = APPS.find((a) => a.id === appId);
  if (!app) return { ok: false, error: 'Unbekannte App' };
  if (host.isAndroid) {
    const api = androidApi();
    if (!api || typeof api.openApp !== 'function') return { ok: false, error: 'Android-Schnittstelle nicht verfügbar' };
    if (!androidInstalled(app.packageName)) {
      return { ok: false, error: `not_installed:${app.name} ist nicht installiert. Bitte die APK (${app.apk}) installieren.` };
    }
    api.openApp(app.packageName);
    return { ok: true };
  }
  // Web-Vorschau: markiert die App als "gestartet"
  const flags = webInstalled();
  flags[appId] = true;
  saveWebInstalled(flags);
  return { ok: true, message: `${app.name} ist im Browser nur als Vorschau verfügbar. Die echte App läuft unter Windows und Android.` };
}

export async function closeApp(appId: string, force = false): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:close', { appId, force }) as Promise<ActionResult>;
}

export async function operateApp(
  appId: string,
  action: 'install' | 'update' | 'repair' | 'uninstall',
): Promise<ActionResult> {
  if (host.isDesktop) {
    return host.admin('nero:launcher:operate', { appId, action }) as Promise<ActionResult>;
  }
  if (host.isAndroid) {
    const app = APPS.find((a) => a.id === appId);
    if (action === 'install' || action === 'update') {
      return {
        ok: false,
        error: `Installation auf Android erfolgt über die APK-Datei (${app ? app.apk : ''}). Diese liegt im Ordner Releases/Android und wird auf dem Gerät installiert.`,
      };
    }
    return { ok: false, error: 'Diese Aktion ist auf Android nicht verfügbar.' };
  }
  if (action === 'install') {
    const flags = webInstalled();
    flags[appId] = true;
    saveWebInstalled(flags);
    return { ok: true, message: 'App in der Browser-Vorschau als installiert markiert.' };
  }
  if (action === 'uninstall') {
    const flags = webInstalled();
    delete flags[appId];
    saveWebInstalled(flags);
    return { ok: true, message: 'App aus der Browser-Vorschau entfernt.' };
  }
  return { ok: false, error: 'Aktion im Browser nicht verfügbar.' };
}

export async function selectReleaseDir(current: string, path?: string): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  const payload = path === undefined ? { current } : { current, path };
  return host.admin('nero:launcher:select-release-dir', payload) as Promise<ActionResult>;
}

/** Ohne path öffnet sich der Dateidialog; mit path wird der Pfad direkt gesetzt, mit '' entfernt. */
export async function selectExe(appId: string, path?: string): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  const payload = path === undefined ? { appId } : { appId, path };
  return host.admin('nero:launcher:select-exe', payload) as Promise<ActionResult>;
}

/* ---------------- Spiele & Programme ---------------- */

export async function listExtras(): Promise<ExtraItem[]> {
  if (!host.isDesktop) return [];
  try {
    const res = (await host.admin('nero:launcher:extras-list')) as { items: ExtraItem[] };
    return res.items || [];
  } catch {
    return [];
  }
}

export async function pickExtra(): Promise<ExtraPickResult> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:extras-pick') as Promise<ExtraPickResult>;
}

/** Ergebnis-Eintrag des PC-Scans für „Spiele & Programme“. */
export interface ScanApp {
  name: string;
  target: string;
  args: string;
  kind: ExtraKind;
  source: string;
  folder: string;
  publisher: string;
  already: boolean;
  steamAppId?: string;
  installDir?: string;
}

export interface ScanAppsResult {
  ok: boolean;
  count?: number;
  apps?: ScanApp[];
  durationMs?: number;
  errors?: string[];
  error?: string;
}

/** Sucht installierte Spiele und Programme (Startmenü, Desktop-Verknüpfungen, Registry). */
export async function scanApps(): Promise<ScanAppsResult> {
  if (!host.isDesktop) return { ok: false, error: 'Der PC-Scan ist nur unter Windows verfügbar.', apps: [] };
  try {
    const res = (await host.admin('nero:launcher:extras-scan')) as ScanAppsResult;
    return res && typeof res === 'object' ? res : { ok: false, error: 'Keine Antwort vom Scan.', apps: [] };
  } catch (e) {
    return { ok: false, error: `Scan fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`, apps: [] };
  }
}

/** Fügt mehrere gefundene Einträge auf einmal hinzu (überspringt bereits vorhandene). */
export async function addExtras(items: ExtraInput[]): Promise<ActionResult & { added?: number }> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:extras-add-many', { items }) as Promise<ActionResult & { added?: number }>;
}

export async function addExtra(input: ExtraInput): Promise<ActionResult & { item?: ExtraItem; existing?: boolean; message?: string }> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:extras-add', input) as Promise<ActionResult & { item?: ExtraItem; existing?: boolean; message?: string }>;
}

export async function updateExtra(id: string, patch: ExtraPatch): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:extras-update', { id, ...patch }) as Promise<ActionResult>;
}

export async function removeExtra(id: string): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:extras-remove', { id }) as Promise<ActionResult>;
}

export async function launchExtra(id: string): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:extras-launch', { id }) as Promise<ActionResult>;
}

export async function closeExtra(id: string, force = false): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:extras-close', { id, force }) as Promise<ActionResult>;
}

export async function revealExtra(id: string): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:extras-reveal', { id }) as Promise<ActionResult>;
}

export async function revealApp(appId: string): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:reveal', { appId }) as Promise<ActionResult>;
}

export async function revealPath(filePath: string): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:reveal-path', { path: filePath }) as Promise<ActionResult>;
}

export async function openReleaseFolder(): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:open-release-folder') as Promise<ActionResult>;
}

export async function openBackupFolder(): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:open-backup-folder') as Promise<ActionResult>;
}

export async function createBackup(): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Backups sind nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:backup') as Promise<ActionResult>;
}

export async function restoreBackup(name: string): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Backups sind nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:restore-backup', { name }) as Promise<ActionResult>;
}

export async function searchFiles(query: string): Promise<FoundFile[]> {
  if (!host.isDesktop || query.trim().length < 2) return [];
  try {
    const res = (await host.admin('nero:launcher:search-files', { query: query.trim() })) as { results: FoundFile[] };
    return res.results || [];
  } catch {
    return [];
  }
}

/* ---------------- Launcher-Einstellungen ---------------- */

export async function loadLauncherSettings(): Promise<LauncherConfig | null> {
  if (!host.isDesktop) return null;
  try {
    const res = (await host.admin('nero:launcher:settings-get')) as { settings: LauncherConfig };
    return res.settings;
  } catch {
    return null;
  }
}

export async function saveLauncherSettings(patch: Partial<LauncherConfig>): Promise<LauncherConfig | null> {
  if (!host.isDesktop) return null;
  try {
    const res = (await host.admin('nero:launcher:settings-set', patch)) as { ok: boolean; settings?: LauncherConfig; error?: string };
    if (!res.ok) throw new Error(res.error || 'Speichern fehlgeschlagen.');
    return res.settings || null;
  } catch (e) {
    throw e instanceof Error ? e : new Error(String(e));
  }
}

export async function loadDeviceInfo(): Promise<DeviceInfo | null> {
  if (!host.isDesktop) return null;
  try {
    return (await host.admin('nero:launcher:device-info')) as DeviceInfo;
  } catch {
    return null;
  }
}

export async function getAutostart(): Promise<{ supported: boolean; enabled: boolean }> {
  if (!host.isDesktop) return { supported: false, enabled: false };
  try {
    const res = (await host.admin('nero:launcher:autostart-get')) as { supported: boolean; enabled: boolean };
    return { supported: !!res.supported, enabled: !!res.enabled };
  } catch {
    return { supported: false, enabled: false };
  }
}

export async function setAutostart(enabled: boolean): Promise<ActionResult & { enabled?: boolean; supported?: boolean }> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:autostart-set', { enabled }) as Promise<ActionResult & { enabled?: boolean; supported?: boolean }>;
}

/* ---------------- PC-Erkennung ---------------- */

const EMPTY_DISCOVERY: DiscoveryStatus = {
  id: 0,
  running: false,
  phase: 'idle',
  currentPath: '',
  scannedDirs: 0,
  scannedFiles: 0,
  percent: 0,
  startedAt: null,
  finishedAt: null,
  durationMs: null,
  options: null,
  error: null,
  result: null,
  folders: [],
};

export async function loadDiscoveryStatus(): Promise<DiscoveryStatus> {
  if (!host.isDesktop) return EMPTY_DISCOVERY;
  try {
    return (await host.admin('nero:launcher:discovery-status')) as DiscoveryStatus;
  } catch {
    return EMPTY_DISCOVERY;
  }
}

export async function startDiscovery(options: { extended?: boolean; includeExternal?: boolean }): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Der PC-Scan ist nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:discovery-start', options) as Promise<ActionResult>;
}

export async function cancelDiscovery(): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:discovery-cancel') as Promise<ActionResult>;
}

export async function pickDiscoveryFolder(): Promise<ActionResult & { folders?: string[]; settings?: LauncherConfig; path?: string; name?: string }> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:discovery-folders-pick') as Promise<ActionResult & { folders?: string[]; settings?: LauncherConfig; path?: string; name?: string }>;
}

export async function removeDiscoveryFolder(path: string): Promise<ActionResult & { folders?: string[]; settings?: LauncherConfig }> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:discovery-folders-remove', { path }) as Promise<ActionResult & { folders?: string[]; settings?: LauncherConfig }>;
}

export async function registerDiscovery(appId: string, exePath?: string): Promise<ActionResult & { alreadyIntegrated?: boolean }> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:discovery-register', { appId, exePath }) as Promise<ActionResult & { alreadyIntegrated?: boolean }>;
}

/* ---------------- Update-Center ---------------- */

export async function loadUpdateCenter(): Promise<UpdateCenter | null> {
  if (!host.isDesktop) return null;
  try {
    return (await host.admin('nero:launcher:update-center')) as UpdateCenter;
  } catch {
    return null;
  }
}

export async function checkUpdates(force = true, auto = false): Promise<{ ok: boolean; due?: boolean; pendingUpdates?: number; updated?: { appId: string; ok: boolean; message: string }[]; cloud?: { ok: boolean; error: string | null; apps: number } | null; message?: string; error?: string }> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:update-check', { force, auto }) as Promise<{ ok: boolean; due?: boolean; pendingUpdates?: number; updated?: { appId: string; ok: boolean; message: string }[]; cloud?: { ok: boolean; error: string | null; apps: number } | null; message?: string; error?: string }>;
}

/** Erstellt den Ordner Cloud-Updates mit neuesten Installern und updates.json. */
export async function exportUpdateCloud(): Promise<ActionResult & { dir?: string; count?: number }> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:update-export') as Promise<ActionResult & { dir?: string; count?: number }>;
}

export async function updateAll(): Promise<{ ok: boolean; results: { appId: string; name?: string; ok: boolean; message: string }[]; message?: string; error?: string }> {
  if (!host.isDesktop) return { ok: false, results: [], error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:update-all') as Promise<{ ok: boolean; results: { appId: string; name?: string; ok: boolean; message: string }[]; message?: string; error?: string }>;
}

export async function rollbackApp(appId: string, file: string, version?: string): Promise<ActionResult & { version?: string; file?: string }> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:rollback', { appId, file, version }) as Promise<ActionResult & { version?: string; file?: string }>;
}

export async function verifyPackage(appId: string, kind: 'installer' | 'apk' = 'installer'): Promise<VerifyResult> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:verify-package', { appId, kind }) as Promise<VerifyResult>;
}

export async function runSelfUpdate(): Promise<ActionResult & { upToDate?: boolean; installer?: string }> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:run-self-update') as Promise<ActionResult & { upToDate?: boolean; installer?: string }>;
}

/** Meldet Download-/Installationsfortschritt aus dem Hauptprozess (nur Desktop). */
/* ---------------- NeroSwitch (Datei-Konverter) ---------------- */

export interface SwitchSaveResult extends ActionResult {
  path?: string;
  name?: string;
  size?: number;
}

export interface SwitchSaveManyResult extends ActionResult {
  dir?: string;
  saved?: { name: string; path: string; size: number }[];
}

/** Speichert eine konvertierte Datei über den nativen Speichern-Dialog (Browser: Download). */
export async function saveConvertedFile(name: string, data: Uint8Array): Promise<SwitchSaveResult> {
  if (host.isDesktop) {
    return host.admin('nero:launcher:switch-save', { name, dataBase64: bytesToBase64(data) }) as Promise<SwitchSaveResult>;
  }
  try {
    const url = URL.createObjectURL(new Blob([data as unknown as BlobPart]));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return { ok: true, name, size: data.length };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Speichert mehrere konvertierte Dateien in einen gewählten Ordner (nur Desktop). */
export async function saveConvertedFiles(files: { name: string; data: Uint8Array }[]): Promise<SwitchSaveManyResult> {
  if (!host.isDesktop) {
    for (const f of files) await saveConvertedFile(f.name, f.data);
    return { ok: true, saved: files.map((f) => ({ name: f.name, path: f.name, size: f.data.length })) };
  }
  return host.admin('nero:launcher:switch-save-many', {
    files: files.map((f) => ({ name: f.name, dataBase64: bytesToBase64(f.data) })),
  }) as Promise<SwitchSaveManyResult>;
}

export async function openConvertedFile(path: string): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Öffnen ist nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:switch-open', { path }) as Promise<ActionResult>;
}

export async function revealConvertedFile(path: string): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:switch-reveal', { path }) as Promise<ActionResult>;
}

export interface AppearanceImageResult extends ActionResult {
  cancelled?: boolean;
  bgImage?: string;
  dataUrl?: string | null;
  fileName?: string;
}

/** Öffnet den Bilddialog und kopiert das gewählte Bild in den Launcher-Datenordner. */
export async function pickAppearanceImage(): Promise<AppearanceImageResult> {
  if (!host.isDesktop) return { ok: false, error: 'Hintergrundbilder sind nur in der Windows-App verfügbar.' };
  return host.admin('nero:launcher:appearance-image-pick') as Promise<AppearanceImageResult>;
}

export async function clearAppearanceImage(): Promise<ActionResult> {
  if (!host.isDesktop) return { ok: true };
  return host.admin('nero:launcher:appearance-image-clear') as Promise<ActionResult>;
}

export async function getAppearanceImage(): Promise<AppearanceImageResult> {
  if (!host.isDesktop) return { ok: true, bgImage: '', dataUrl: null };
  return host.admin('nero:launcher:appearance-image-get') as Promise<AppearanceImageResult>;
}

export function onUpdateProgress(callback: (progress: UpdateProgress) => void): () => void {
  if (!host.isDesktop) return () => undefined;
  const bridge = window.neroDesktop as unknown as { on?: (channel: string, cb: (data: unknown) => void) => () => void } | undefined;
  if (!bridge || typeof bridge.on !== 'function') return () => undefined;
  return bridge.on('nero:launcher:update-progress', (data) => {
    const d = (data || {}) as Partial<UpdateProgress>;
    if (!d || typeof d.appId !== 'string') return;
    callback({
      appId: d.appId,
      phase: d.phase === 'install' ? 'install' : 'download',
      received: Number(d.received) || 0,
      total: d.total == null ? null : Number(d.total) || null,
    });
  });
}
