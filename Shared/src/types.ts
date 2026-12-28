export type NeroAppId =
  | 'nerolauncher'
  | 'nerotext'
  | 'nerotabelle'
  | 'neronotizen'
  | 'neroslides'
  | 'neroedit'
  | 'nerocut'
  | 'neroprint';

export type NeroTheme = 'dark' | 'light' | 'system';

export interface NeroSettings {
  userName: string;
  theme: NeroTheme;
  /** Akzentfarbe, Standard #00FF00 (Neon-Grün). */
  accent: string;
  /** Eigene Hintergrundfarbe (#RRGGBB) oder '' für Theme-Standard. */
  bgColor: string;
  /** Eigene Flächenfarbe (#RRGGBB) oder '' für Theme-Standard. */
  panelColor: string;
  /** Abdunklung des Hintergrundbilds (0–90 %). */
  bgDim: number;
  /** Hintergrundbild im Nero-Datenordner oder ''. */
  bgImage: string;
  autosaveSeconds: number;
  recentsLimit: number;
  favorites: NeroAppId[];
  language: 'de' | 'en';
}

export const DEFAULT_SETTINGS: NeroSettings = {
  userName: '',
  theme: 'dark',
  accent: '#00FF00',
  bgColor: '',
  panelColor: '',
  bgDim: 55,
  bgImage: '',
  autosaveSeconds: 20,
  recentsLimit: 60,
  favorites: [],
  language: 'de',
};

export interface RecentEntry {
  id: string;
  app: NeroAppId;
  name: string;
  /** Desktop: Pfad der zuletzt gespeicherten Datei. */
  path?: string;
  /** Mobiler/Web-Bereich: Schlüssel im lokalen Speicher für den Inhalt. */
  key?: string;
  updatedAt: number;
  size?: number;
  favorite?: boolean;
  meta?: Record<string, unknown>;
}

export interface PlatformState {
  settings: NeroSettings;
  recents: RecentEntry[];
}

export type HostPlatform = 'windows' | 'android' | 'web';

export interface HostInfo {
  platform: HostPlatform;
  appId: string;
  version: string;
  dataDir: string;
  docsDir: string;
}

export interface OpenedFile {
  name: string;
  path?: string;
  data: Uint8Array;
}

export interface SavedFile {
  name: string;
  path?: string;
  cancelled?: boolean;
}

export interface LaunchArgs {
  recent?: string;
  open?: string;
}

export interface NeroFileHeader {
  nero: 1;
  app: NeroAppId;
  kind: string;
  version: number;
  savedAt: string;
}
