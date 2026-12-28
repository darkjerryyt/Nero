import type { NeroSettings, RecentEntry } from '@nero/platform';
import type {
  AppStatus,
  DeviceInfo,
  ExtraItem,
  ExtraPatch,
  FoundFile,
  ScanApp,
  LauncherConfig,
  LauncherState,
  UpdateCenter,
} from './launcher-api';

export type PageId =
  | 'home'
  | 'apps'
  | 'app'
  | 'discovery'
  | 'updates'
  | 'switch'
  | 'projects'
  | 'extras'
  | 'gaming'
  | 'backup'
  | 'settings';

export type OpAction = 'install' | 'update' | 'repair' | 'uninstall';
export type ToastKind = 'ok' | 'err' | 'warn';

export interface LauncherCtx {
  page: PageId;
  selectedAppId: string | null;
  status: LauncherState | null;
  apps: AppStatus[];
  recents: RecentEntry[];
  extras: ExtraItem[];
  settings: NeroSettings;
  config: LauncherConfig | null;
  device: DeviceInfo | null;
  updates: UpdateCenter | null;
  busyKey: string | null;
  forceCloseId: string | null;
  query: string;
  files: FoundFile[];
  filesLoading: boolean;
  setQuery: (q: string) => void;
  navigate: (page: PageId, appId?: string | null) => void;
  refresh: () => Promise<void>;
  refreshUpdates: () => Promise<void>;
  toast: (message: string, kind?: ToastKind) => void;
  launchApp: (app: AppStatus) => void;
  closeApp: (app: AppStatus, force?: boolean) => void;
  operateApp: (app: AppStatus, action: OpAction) => Promise<void>;
  selectExe: (app: AppStatus) => void;
  revealApp: (app: AppStatus) => void;
  askUninstall: (app: AppStatus) => void;
  selectReleaseDir: () => void;
  toggleFavorite: (appId: string) => void;
  openRecent: (entry: RecentEntry) => void;
  toggleRecentFavorite: (entry: RecentEntry) => void;
  removeRecent: (entry: RecentEntry) => void;
  askClearRecents: () => void;
  openFile: (file: FoundFile) => void;
  revealPath: (filePath: string) => void;
  revealExtra: (ex: ExtraItem) => void;
  updateExtraItem: (id: string, patch: ExtraPatch) => void;
  launchExtra: (ex: ExtraItem) => void;
  closeExtra: (ex: ExtraItem) => void;
  askRemoveExtra: (ex: ExtraItem) => void;
  openAddExtra: () => void;
  openEditExtra: (ex: ExtraItem) => void;
  openScanExtras: () => void;
  scanExtras: { apps: ScanApp[]; durationMs: number; errors: string[] } | null;
  createBackup: () => void;
  askRestore: (name: string) => void;
  persistSettings: (patch: Partial<NeroSettings>) => void;
  persistConfig: (patch: Partial<LauncherConfig>) => Promise<boolean>;
}
