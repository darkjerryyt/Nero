export type RetroPlatform =
  | 'dos'
  | 'win31'
  | 'win95'
  | 'win98'
  | 'winme'
  | 'winxp'
  | 'winvista'
  | 'win7'
  | 'win8'
  | 'win10'
  | 'android'
  | 'unknown';

export type RetroEmulatorId = 'dosbox-staging' | 'dosbox-x' | '86box' | 'qemu' | 'android-emulator' | 'native';

export type RetroArch = 'x86' | 'x64' | 'x86_16' | 'arm' | 'arm64' | 'unknown';

export interface DetectionCandidate {
  platform: RetroPlatform;
  label: string;
  score: number;
  reason: string;
}

export interface Recommendation {
  primary: RetroEmulatorId;
  alternatives: RetroEmulatorId[];
  kind: string;
  reason: string;
}

export interface ApkInfo {
  packageName: string;
  versionName: string;
  versionCode?: number | null;
  minSdk: number | null;
  targetSdk: number | null;
  abis: string[];
  googleServices: boolean;
  hasNativeLibs: boolean;
  manifestParsed: boolean;
  permissions?: string[];
}

export interface RetroDetection {
  platform: RetroPlatform;
  candidates: DetectionCandidate[];
  architecture: RetroArch;
  fileType: string;
  executable: string;
  entryCandidates: string[];
  confidence: 'high' | 'medium' | 'low';
  needsConfirmation: boolean;
  unsupported?: boolean;
  unsupportedLabel?: string;
  warnings: string[];
  runtime: string[];
  directX: string[];
  dependencies: string[];
  copyProtection: string[];
  cdRequired: boolean;
  additionalMedia: string[];
  hints: string[];
  recommendation: Recommendation | null;
  apk?: ApkInfo | null;
  iso?: { format: string; volumeId: string; bootable: boolean; entries: number } | null;
  cue?: { files: string[]; resolved: string } | null;
  archive?: { format?: string; entries?: number; error?: string; needsExternalTool?: boolean } | null;
  mediaFiles?: Array<{ path: string; rel: string; name: string; size: number }>;
}

export interface HotkeyMap {
  fullscreen: string;
  screenshot: string;
  back: string;
  quit: string;
}

export interface GameInput {
  mode: 'keyboard-mouse' | 'gamepad' | 'touch';
  controllerIndex: number;
  hotkeys: HotkeyMap;
}

export interface RetroProfile {
  id: string;
  name: string;
  platform: RetroPlatform;
  emulator: RetroEmulatorId;
  guestArch: 'x86' | 'x64';
  cpu: string;
  memoryMb: number;
  vga: string;
  sound: string;
  resolution: string;
  aspect: string;
  dpi: number;
  apiLevel: number;
  abi: string;
  androidVariant: string;
  avdName: string;
  inputMode: 'keyboard-mouse' | 'gamepad' | 'touch';
  executable: string;
  args: string;
  cdImage: string;
  osIso: string;
  osInstalled: boolean;
  vmDiskGb: number;
  savePath: string;
  autoBackup: boolean;
  network: boolean;
  sharedFolder: string;
  fullscreenMode: 'window' | 'borderless';
  volume: number;
  notes: string;
  createdAt: number;
  updatedAt: number;
}

export interface ProfileBackup {
  id: string;
  createdAt: number;
  reason: string;
  profile: RetroProfile;
}

export interface RetroSave {
  id: string;
  kind: 'files' | 'qemu-snapshot' | 'android-snapshot';
  name: string;
  createdAt: number;
  sizeBytes: number;
  profileId: string;
  emulator: string;
  auto: boolean;
  note: string;
  restorable: boolean;
  tag?: string;
  androidName?: string;
  sourceKind?: 'dir' | 'file';
  targetPath?: string;
  backupRel?: string;
  fileName?: string;
}

export interface RetroScreenshot {
  id: string;
  file: string;
  name: string;
  createdAt: number;
  method: string;
  sizeBytes: number;
}

export interface MediaFile {
  path: string;
  rel?: string;
  name: string;
  role?: string;
}

export interface RetroGame {
  id: string;
  name: string;
  description: string;
  year: number;
  originalPlatform: string;
  platform: RetroPlatform;
  sourcePath: string;
  sourceType: 'file' | 'folder' | 'archive' | 'image' | 'apk';
  managedDir: string;
  workDir: string;
  executable: string;
  entryCandidates: string[];
  mediaFiles: MediaFile[];
  apkPath?: string;
  sizeBytes: number;
  detection: RetroDetection | null;
  profiles: RetroProfile[];
  activeProfileId: string;
  profileBackups: ProfileBackup[];
  input: GameInput;
  favorite: boolean;
  categories: string[];
  coverDataUrl: string;
  addedAt: number;
  lastPlayedAt: number;
  playtimeMs: number;
  launchCount: number;
  screenshots: RetroScreenshot[];
  saves: RetroSave[];
  warnings: string[];
  lastSuccessfulProfileId?: string;
  lastSession?: {
    id: string;
    profileId: string;
    emulator: string;
    startedAt: number;
    endedAt: number;
    verified: boolean;
    result: string;
    code: string;
    detail: string;
    exitCode: number | null;
  };
}

export interface CompatEntry {
  id: string;
  gameId: string;
  gameName: string;
  profileId: string;
  profileName: string;
  platform: RetroPlatform;
  emulator: string;
  emulatorVersion: string;
  kind: string;
  result: 'verified' | 'failed' | 'unverified';
  code: string;
  detail: string;
  exitCode?: number | null;
  suggestions: string[];
  changes: string[];
  createdAt: number;
}

export interface RetroLibrary {
  schema: string;
  games: RetroGame[];
  compat: CompatEntry[];
  settings: Record<string, unknown>;
  updatedAt?: number;
}

export interface EmulatorInfo {
  id: string;
  name: string;
  kind: string;
  kindLabel: string;
  license: string;
  homepage: string;
  wingetId: string;
  description: string;
  setupNote: string;
  installable: boolean;
  platforms: RetroPlatform[];
  configured: boolean;
  exePath: string;
  detected: boolean;
  version: string;
  source: 'configured' | 'auto' | 'none';
  missingReason: string;
  extra?: Record<string, string>;
}

export interface AvdInfo {
  name: string;
  apiLevel: number | null;
  abi: string;
  variant: string;
  resolution: string;
  dpi: number | null;
  dir: string;
}

export interface SystemImageInfo {
  id: string;
  apiLevel: number | null;
  variant: string;
  abi: string;
  path: string;
}

export interface EmulatorsResponse {
  ok: boolean;
  detectedAt?: number;
  emulators: EmulatorInfo[];
  android?: {
    sdkPath: string;
    emulatorPath: string;
    adbPath: string;
    avdmanagerPath: string;
    avds: AvdInfo[];
    systemImages: SystemImageInfo[];
  };
  winget?: { available: boolean; path: string };
  config?: { paths: Record<string, string>; androidSdk: string };
  error?: string;
}

export interface SessionInfo {
  id: string;
  gameId: string;
  gameName: string;
  profileId: string;
  profileName: string;
  platform: RetroPlatform;
  emulator: string;
  emulatorLabel: string;
  kind: string;
  sessionType: string;
  status: string;
  verified: boolean;
  verifyDetail: string;
  resultCode: string;
  resultReported: boolean;
  startedAt: number;
  endedAt: number;
  uptimeMs: number;
  pid: number;
  window: { hwnd: string; title: string; x: number; y: number; w: number; h: number } | null;
  fullscreen: boolean;
  logs: string[];
  android: { serial: string; packageName: string; avdName: string } | null;
  notes: string[];
  qmpPort: number;
}

export interface SessionState {
  active: boolean;
  session: SessionInfo | null;
}

export interface ImportDraft {
  draftId: string;
  sourcePath: string;
  sourceName: string;
  sourceType: 'file' | 'folder' | 'archive' | 'image' | 'apk';
  suggestedName: string;
  sizeBytes: number;
  detection: RetroDetection;
  suggestedProfile: RetroProfile | null;
  duplicateGameId: string | null;
}
