import { host } from '@nero/platform';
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
}

export interface ExtraInput {
  path: string;
  name?: string;
  args?: string;
  kind?: ExtraKind;
  favorite?: boolean;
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

export async function addExtra(input: ExtraInput): Promise<ActionResult & { item?: ExtraItem }> {
  if (!host.isDesktop) return { ok: false, error: 'Nur unter Windows verfügbar.' };
  return host.admin('nero:launcher:extras-add', input) as Promise<ActionResult & { item?: ExtraItem }>;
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
