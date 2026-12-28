import type { RetroGame, RetroPlatform } from './types';

export const PLATFORM_LABELS: Record<RetroPlatform, string> = {
  dos: 'MS-DOS',
  win31: 'Windows 3.x',
  win95: 'Windows 95',
  win98: 'Windows 98',
  winme: 'Windows ME',
  winxp: 'Windows XP',
  winvista: 'Windows Vista',
  win7: 'Windows 7',
  win8: 'Windows 8 / 8.1',
  win10: 'Windows 10 / 11',
  android: 'Android',
  unknown: 'Unbekannt',
};

export const PLATFORM_COLORS: Record<RetroPlatform, string> = {
  dos: '#ffb020',
  win31: '#c8a2ff',
  win95: '#8ecbff',
  win98: '#68b8ff',
  winme: '#5aa9f5',
  winxp: '#ff9d3c',
  winvista: '#7fe0c2',
  win7: '#6fd0ff',
  win8: '#5bc8ff',
  win10: '#00e5ff',
  android: '#3ddc84',
  unknown: '#8b9a96',
};

export const EMULATOR_LABELS: Record<string, string> = {
  'dosbox-staging': 'DOSBox Staging',
  'dosbox-x': 'DOSBox-X',
  '86box': '86Box',
  qemu: 'QEMU',
  'android-emulator': 'Android-Emulator',
  native: 'Windows-Kompatibilität',
};

export const ARCH_LABELS: Record<string, string> = {
  x86: 'x86 (32 Bit)',
  x64: 'x64 (64 Bit)',
  x86_16: 'x86 (16 Bit)',
  arm: 'ARM',
  arm64: 'ARM64',
  unknown: 'Unbekannt',
};

export const KIND_LABELS: Record<string, string> = {
  'hardware-emulation': 'Echte Hardware-Emulation',
  'os-virtualization': 'Vollständige Betriebssystem-Virtualisierung',
  'compatibility-layer': 'Kompatibilitätsschicht',
  'runtime-graphics': 'Laufzeit-/Grafikkompatibilität',
  'android-emulator': 'Android-Emulator',
};

export const PLATFORMS: RetroPlatform[] = ['dos', 'win31', 'win95', 'win98', 'winme', 'winxp', 'winvista', 'win7', 'win8', 'win10', 'android'];

export interface EmulatorOption {
  id: string;
  name: string;
  platforms: RetroPlatform[];
}

export const EMULATOR_OPTIONS: EmulatorOption[] = [
  { id: 'dosbox-staging', name: 'DOSBox Staging', platforms: ['dos'] },
  { id: 'dosbox-x', name: 'DOSBox-X', platforms: ['dos', 'win31', 'win95'] },
  { id: '86box', name: '86Box', platforms: ['dos', 'win31', 'win95', 'win98', 'winme'] },
  { id: 'qemu', name: 'QEMU', platforms: ['win95', 'win98', 'winme', 'winxp', 'winvista', 'win7', 'win8', 'win10', 'dos'] },
  { id: 'android-emulator', name: 'Android-Emulator', platforms: ['android'] },
  { id: 'native', name: 'Windows-Kompatibilität (Host)', platforms: ['winxp', 'winvista', 'win7', 'win8', 'win10'] },
];

export function emulatorsForPlatform(platform: RetroPlatform): EmulatorOption[] {
  return EMULATOR_OPTIONS.filter((e) => e.platforms.includes(platform));
}

export const RESOLUTION_PRESETS = ['640x480', '800x600', '1024x768', '1280x720', '1280x960', '1366x768', '1920x1080'];

export function formatBytes(bytes: number): string {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDate(ts: number | undefined | null, withTime = true): string {
  if (!ts) return '–';
  try {
    return new Date(ts).toLocaleString('de-DE', withTime ? { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch {
    return '–';
  }
}

export function formatDuration(ms: number | undefined | null): string {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return `${m} min ${s} s`;
  return `${s} s`;
}

export function formatUptime(ms: number): string {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export interface LibraryFilter {
  query: string;
  platform: RetroPlatform | 'all';
  onlyFavorites: boolean;
  category: string;
  status: 'all' | 'ready' | 'needs-setup' | 'unconfirmed';
  sort: 'name' | 'added' | 'lastPlayed' | 'playtime' | 'year';
}

export type GameReadiness = 'ready' | 'needs-setup' | 'unconfirmed';

export function gameReadiness(game: RetroGame): GameReadiness {
  if (game.platform === 'unknown' || game.detection?.needsConfirmation) return 'unconfirmed';
  const profile = game.profiles.find((p) => p.id === game.activeProfileId) || game.profiles[0];
  if (!profile) return 'needs-setup';
  if (profile.platform === 'unknown') return 'unconfirmed';
  if (profile.emulator === 'native') {
    if (!game.executable) return 'needs-setup';
  } else if (profile.emulator === 'android-emulator') {
    if (!profile.avdName) return 'needs-setup';
  } else if (profile.emulator === 'qemu') {
    if (!profile.osInstalled && !profile.osIso) return 'needs-setup';
  } else if (profile.emulator === '86box') {
    // VM-Einrichtung wird beim Start geprüft; ohne Startdatei/Medien gilt es als vorbereitet.
  } else if (!game.executable) {
    return 'needs-setup';
  }
  return 'ready';
}

export const READINESS_LABELS: Record<GameReadiness, string> = {
  ready: 'Startbereit',
  'needs-setup': 'Einrichtung nötig',
  unconfirmed: 'Bestätigung nötig',
};

export function filterGames(games: RetroGame[], f: LibraryFilter): RetroGame[] {
  const q = f.query.trim().toLowerCase();
  const list = games.filter((g) => {
    if (q) {
      const hay = [g.name, g.originalPlatform, g.description, g.categories.join(' '), g.platform, ...(g.detection?.hints || [])].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (f.platform !== 'all' && g.platform !== f.platform) return false;
    if (f.onlyFavorites && !g.favorite) return false;
    if (f.category && !g.categories.includes(f.category)) return false;
    if (f.status !== 'all' && gameReadiness(g) !== f.status) return false;
    return true;
  });
  const sorted = [...list];
  switch (f.sort) {
    case 'added':
      sorted.sort((a, b) => b.addedAt - a.addedAt);
      break;
    case 'lastPlayed':
      sorted.sort((a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0));
      break;
    case 'playtime':
      sorted.sort((a, b) => (b.playtimeMs || 0) - (a.playtimeMs || 0));
      break;
    case 'year':
      sorted.sort((a, b) => (a.year || 9999) - (b.year || 9999));
      break;
    default:
      sorted.sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }
  return sorted;
}

export function allCategories(games: RetroGame[]): string[] {
  const set = new Set<string>();
  for (const g of games) for (const c of g.categories || []) set.add(c);
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'de'));
}

export function gameInitial(name: string): string {
  return (name || '?').trim().charAt(0).toUpperCase() || '?';
}

export function resultLabel(result: string): string {
  if (result === 'verified') return 'Start bestätigt';
  if (result === 'unverified') return 'Nicht bestätigt';
  return 'Fehlgeschlagen';
}
