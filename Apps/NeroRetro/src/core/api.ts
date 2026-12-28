import type {
  AvdInfo,
  CompatEntry,
  EmulatorsResponse,
  ImportDraft,
  RetroGame,
  RetroLibrary,
  RetroProfile,
  RetroSave,
  RetroScreenshot,
  SessionInfo,
  SessionState,
} from './types';

interface DesktopBridge {
  invoke<T = unknown>(channel: string, payload?: unknown): Promise<T>;
  on?(channel: string, cb: (data: unknown) => void): () => void;
  pathForFile?(file: File): string;
}

function bridge(): DesktopBridge {
  const b = (window as unknown as { neroDesktop?: DesktopBridge }).neroDesktop;
  if (!b) throw new Error('NeroRetro läuft nur in der Desktop-App.');
  return b;
}

export async function invoke<T = unknown>(channel: string, payload?: unknown): Promise<T> {
  return bridge().invoke<T>(channel, payload);
}

export function pathForDroppedFile(file: File): string {
  try {
    return bridge().pathForFile?.(file) || '';
  } catch {
    return '';
  }
}

export function onRetroEvent(cb: (event: Record<string, unknown>) => void): () => void {
  const b = (window as unknown as { neroDesktop?: DesktopBridge }).neroDesktop;
  if (!b || typeof b.on !== 'function') return () => undefined;
  return b.on('nero:retro:event', (data) => {
    if (data && typeof data === 'object') cb(data as Record<string, unknown>);
  });
}

export const api = {
  library: () => invoke<{ ok: boolean; library: RetroLibrary; root: string; error?: string }>('nero:retro:library-get'),
  pickImport: (mode: 'files' | 'folder' | 'archive' | 'image' | 'apk') =>
    invoke<{ ok: boolean; paths: string[] }>('nero:retro:pick-import', { mode }),
  analyzeImport: (paths: string[]) =>
    invoke<{ ok: boolean; drafts: ImportDraft[]; errors: Array<{ path: string; error: string }>; error?: string }>('nero:retro:analyze-import', { paths }),
  confirmImport: (draft: Record<string, unknown>) =>
    invoke<{ ok: boolean; game?: RetroGame; library?: RetroLibrary; code?: string; error?: string; existingGameId?: string }>('nero:retro:confirm-import', { draft }),
  gameUpdate: (gameId: string, patch: Record<string, unknown>) =>
    invoke<{ ok: boolean; game?: RetroGame; library?: RetroLibrary; error?: string }>('nero:retro:game-update', { gameId, patch }),
  gameCoverPick: (gameId: string) => invoke<{ ok: boolean; library?: RetroLibrary; cancelled?: boolean; error?: string }>('nero:retro:game-cover-pick', { gameId }),
  gameCoverClear: (gameId: string) => invoke<{ ok: boolean; library?: RetroLibrary; error?: string }>('nero:retro:game-cover-clear', { gameId }),
  gameRemove: (gameId: string, deleteManaged: boolean) =>
    invoke<{ ok: boolean; library?: RetroLibrary; error?: string; code?: string }>('nero:retro:game-remove', { gameId, deleteManaged }),
  gameOpenFolder: (gameId: string, kind: 'work' | 'managed' | 'vm' | 'saves' | 'source') =>
    invoke<{ ok: boolean; error?: string }>('nero:retro:game-open-folder', { gameId, kind }),
  profileCreate: (gameId: string, baseProfileId?: string, platform?: string) =>
    invoke<{ ok: boolean; profile?: RetroProfile; game?: RetroGame; library?: RetroLibrary; error?: string }>('nero:retro:profile-create', { gameId, baseProfileId, platform }),
  profileUpdate: (gameId: string, profileId: string, patch: Partial<RetroProfile>) =>
    invoke<{ ok: boolean; profile?: RetroProfile; game?: RetroGame; library?: RetroLibrary; error?: string; code?: string; changed?: boolean }>('nero:retro:profile-update', { gameId, profileId, patch }),
  profileDuplicate: (gameId: string, profileId: string) =>
    invoke<{ ok: boolean; profile?: RetroProfile; game?: RetroGame; library?: RetroLibrary; error?: string }>('nero:retro:profile-duplicate', { gameId, profileId }),
  profileReset: (gameId: string, profileId: string) =>
    invoke<{ ok: boolean; profile?: RetroProfile; game?: RetroGame; library?: RetroLibrary; error?: string }>('nero:retro:profile-reset', { gameId, profileId }),
  profileDelete: (gameId: string, profileId: string) =>
    invoke<{ ok: boolean; game?: RetroGame; library?: RetroLibrary; error?: string }>('nero:retro:profile-delete', { gameId, profileId }),
  profileSetActive: (gameId: string, profileId: string) =>
    invoke<{ ok: boolean; game?: RetroGame; library?: RetroLibrary; error?: string }>('nero:retro:profile-set-active', { gameId, profileId }),
  profileRestore: (gameId: string, backupId: string) =>
    invoke<{ ok: boolean; game?: RetroGame; library?: RetroLibrary; error?: string }>('nero:retro:profile-restore', { gameId, backupId }),
  profileAlternative: (gameId: string, profileId: string, emulator?: string) =>
    invoke<{ ok: boolean; profile?: RetroProfile; game?: RetroGame; library?: RetroLibrary; error?: string }>('nero:retro:profile-alternative', { gameId, profileId, emulator }),
  emulators: () => invoke<EmulatorsResponse>('nero:retro:emulators-list'),
  emulatorSetPath: (id: string, path: string) => invoke<EmulatorsResponse & { error?: string }>('nero:retro:emulator-set-path', { id, path }),
  emulatorInstall: (id: string) =>
    invoke<EmulatorsResponse & { ok: boolean; result?: { ok: boolean; output: string; error: string }; error?: string }>('nero:retro:emulator-install', { id }),
  avdCreate: (name: string, imageId: string) =>
    invoke<EmulatorsResponse & { ok?: boolean; error?: string; output?: string }>('nero:retro:avd-create', { name, imageId }),
  pickPath: (kind: 'file' | 'folder' | 'iso' | 'emulator' | 'image' | 'saveFolder' | 'androidSdk') =>
    invoke<{ ok: boolean; path: string }>('nero:retro:pick-path', { kind }),
  sessionGet: () => invoke<{ ok: boolean } & SessionState>('nero:retro:session-get'),
  sessionStart: (gameId: string, profileId?: string) =>
    invoke<{
      ok: boolean;
      code?: string;
      error?: string;
      setup?: Record<string, unknown> | null;
      suggestions?: string[];
      library?: RetroLibrary;
      session?: SessionInfo;
    }>('nero:retro:session-start', { gameId, profileId }),
  sessionStop: (force = false) =>
    invoke<{ ok: boolean; alreadyStopped?: boolean; library?: RetroLibrary }>('nero:retro:session-stop', { force }),
  sessionFocusEmulator: () => invoke<{ ok: boolean; error?: string }>('nero:retro:session-focus-emulator'),
  sessionBack: () => invoke<{ ok: boolean }>('nero:retro:session-back'),
  sessionFullscreen: (enabled: boolean) => invoke<{ ok: boolean; error?: string } & SessionState>('nero:retro:session-fullscreen', { enabled }),
  sessionWindowSize: (width: number, height: number) =>
    invoke<{ ok: boolean; error?: string } & SessionState>('nero:retro:session-window-size', { width, height }),
  sessionScreenshot: () =>
    invoke<{ ok: boolean; screenshot?: RetroScreenshot; library?: RetroLibrary; error?: string; method?: string }>('nero:retro:session-screenshot'),
  screenshotData: (gameId: string, screenshotId: string) =>
    invoke<{ ok: boolean; dataUrl?: string; error?: string }>('nero:retro:screenshot-data', { gameId, screenshotId }),
  screenshotDelete: (gameId: string, screenshotId: string) =>
    invoke<{ ok: boolean; library?: RetroLibrary; error?: string }>('nero:retro:screenshot-delete', { gameId, screenshotId }),
  androidSnapshot: (action: 'save' | 'load' | 'delete' | 'list', name?: string) =>
    invoke<{ ok: boolean; output?: string; library?: RetroLibrary; error?: string }>('nero:retro:session-android-snapshot', { action, name }),
  savesCreate: (gameId: string, name: string, sourcePath: string, explicitPath: boolean) =>
    invoke<{ ok: boolean; entry?: RetroSave; library?: RetroLibrary; error?: string; code?: string }>('nero:retro:saves-create', { gameId, name, sourcePath, explicitPath }),
  savesRestore: (gameId: string, saveId: string) =>
    invoke<{ ok: boolean; copied?: number; safetyCreated?: boolean; library?: RetroLibrary; error?: string; code?: string }>('nero:retro:saves-restore', { gameId, saveId }),
  savesDelete: (gameId: string, saveId: string) =>
    invoke<{ ok: boolean; library?: RetroLibrary; error?: string; warning?: string }>('nero:retro:saves-delete', { gameId, saveId }),
  vmSnapshotCreate: (gameId: string, profileId: string, name: string) =>
    invoke<{ ok: boolean; entry?: RetroSave; library?: RetroLibrary; error?: string; code?: string }>('nero:retro:vm-snapshot-create', { gameId, profileId, name }),
  compatList: (gameId?: string) => invoke<{ ok: boolean; items: CompatEntry[] }>('nero:retro:compat-list', { gameId }),
  compatClear: (gameId?: string) => invoke<{ ok: boolean; library?: RetroLibrary }>('nero:retro:compat-clear', { gameId }),
  diagnostics: () => invoke<{ ok: boolean; diagnostics: Record<string, unknown> }>('nero:retro:diagnostics'),
  avdList: () => invoke<{ ok: boolean; android: EmulatorsResponse['android'] }>('nero:retro:avd-list'),
};

export type { AvdInfo };
