export type GamePlatform =
  | 'steam'
  | 'epic'
  | 'gog'
  | 'ubisoft'
  | 'ea'
  | 'xbox'
  | 'battlenet'
  | 'riot'
  | 'manual';

export interface GameEntry {
  id: string;
  name: string;
  platform: GamePlatform;
  appId: string | null;
  installPath: string;
  exePath: string;
  launchArgs: string;
  sizeBytes: number | null;
  source: string;
  favorite: boolean;
  tags: string[];
  notes: string;
  coverDataUrl: string;
  profileName: string;
  lastPlayedAt: number | null;
  playSeconds: number;
  addedAt: number;
  scannedAt: number | null;
}

export interface ScannedGame {
  id?: string;
  name: string;
  platform: string;
  platformLabel?: string;
  appId?: string | null;
  installPath?: string;
  exePath?: string | null;
  sizeBytes?: number | null;
  source?: string;
}

export interface LauncherInfo {
  id: string;
  label: string;
  found: boolean;
  count: number;
  note: string;
}

export interface ScanResult {
  ok?: boolean;
  games: ScannedGame[];
  launchers: LauncherInfo[];
  scannedAt?: number;
  durationMs?: number;
  errors?: string[];
  error?: string;
}

export interface GameFilter {
  query?: string;
  platform?: string;
  favoriteOnly?: boolean;
  tag?: string;
  sort?: 'name' | 'platform' | 'recent' | 'size' | 'playtime' | 'added';
}

export const PLATFORM_LABELS: Record<GamePlatform, string> = {
  steam: 'Steam',
  epic: 'Epic Games',
  gog: 'GOG',
  ubisoft: 'Ubisoft Connect',
  ea: 'EA App',
  xbox: 'Xbox',
  battlenet: 'Battle.net',
  riot: 'Riot Games',
  manual: 'Manuell',
};

export const LIBRARY_PLATFORMS: GamePlatform[] = ['steam', 'epic', 'gog', 'ubisoft', 'ea', 'xbox', 'battlenet', 'riot', 'manual'];

function str(value: unknown, max = 2000): string {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

function normPath(p: string): string {
  return p.replace(/\//g, '\\').replace(/\\+/g, '\\').replace(/\\$/, '');
}

export function normalizePathKey(p: string): string {
  return normPath(p).toLowerCase();
}

export function processNameFromExe(exePath: string): string {
  const base = exePath.split(/[\\/]/).pop() || '';
  return base.replace(/\.exe$/i, '').trim().toLowerCase();
}

export function gameInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  const words = trimmed.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (words.length >= 2 && /^[A-Za-z]/.test(words[0]) && /^[A-Za-z]/.test(words[1])) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return trimmed.replace(/^[^A-Za-z0-9]+/, '').slice(0, 2).toUpperCase() || '?';
}

export function normalizeGame(raw: unknown): GameEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = str(r.name, 160).trim();
  const platformRaw = str(r.platform, 40).toLowerCase();
  const platform = (LIBRARY_PLATFORMS as string[]).includes(platformRaw) ? (platformRaw as GamePlatform) : 'manual';
  const exePath = normPath(str(r.exePath, 1000).trim());
  const installPath = normPath(str(r.installPath, 1000).trim());
  if (!name || (!exePath && !installPath)) return null;
  const id = str(r.id, 120).trim() || `manual-${normalizePathKey(exePath || installPath || name)}`;
  const size = Number(r.sizeBytes);
  const playSeconds = Number(r.playSeconds);
  const lastPlayedAt = Number(r.lastPlayedAt);
  const addedAt = Number(r.addedAt);
  const scannedAt = Number(r.scannedAt);
  const rawTags = Array.isArray(r.tags) ? r.tags.map((t) => str(t, 40).trim()).filter(Boolean) : [];
  const seenTags = new Set<string>();
  const tags: string[] = [];
  for (const tag of rawTags) {
    const key = tag.toLowerCase();
    if (seenTags.has(key)) continue;
    seenTags.add(key);
    tags.push(tag);
    if (tags.length >= 12) break;
  }
  const cover = str(r.coverDataUrl, 2_200_000);
  return {
    id,
    name,
    platform,
    appId: str(r.appId, 120).trim() || null,
    installPath,
    exePath,
    launchArgs: str(r.launchArgs, 500).trim(),
    sizeBytes: Number.isFinite(size) && size > 0 ? size : null,
    source: str(r.source, 80).trim() || platform,
    favorite: r.favorite === true,
    tags,
    notes: str(r.notes, 4000),
    coverDataUrl: /^data:image\/(png|jpeg|webp|gif);base64,/i.test(cover) ? cover : '',
    profileName: str(r.profileName, 100).trim(),
    lastPlayedAt: Number.isFinite(lastPlayedAt) && lastPlayedAt > 0 ? lastPlayedAt : null,
    playSeconds: Number.isFinite(playSeconds) && playSeconds > 0 ? Math.floor(playSeconds) : 0,
    addedAt: Number.isFinite(addedAt) && addedAt > 0 ? addedAt : Date.now(),
    scannedAt: Number.isFinite(scannedAt) && scannedAt > 0 ? scannedAt : null,
  };
}

export function normalizeLibrary(raw: unknown): GameEntry[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: GameEntry[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const g = normalizeGame(item);
    if (!g) continue;
    const key = g.exePath ? normalizePathKey(g.exePath) : `${g.platform}:${g.appId || normalizePathKey(g.installPath || g.name)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(g);
  }
  return out;
}

function mergeKey(g: { exePath?: string | null; installPath?: string; platform?: string; appId?: string | null; name?: string }): string {
  if (g.exePath) return `exe:${normalizePathKey(g.exePath)}`;
  if (g.installPath) return `path:${normalizePathKey(g.installPath)}`;
  return `${g.platform || 'manual'}:${g.appId || g.name || ''}`.toLowerCase();
}

export function mergeGameLibrary(
  existing: GameEntry[],
  scanned: ScannedGame[],
  scannedAt = Date.now(),
): { games: GameEntry[]; added: number; updated: number } {
  const games = normalizeLibrary(existing);
  const byKey = new Map<string, GameEntry>();
  const byInstall = new Map<string, GameEntry>();
  for (const g of games) {
    byKey.set(mergeKey(g), g);
    if (g.installPath) byInstall.set(normalizePathKey(g.installPath), g);
  }
  let added = 0;
  let updated = 0;
  for (const raw of scanned) {
    const platformRaw = str(raw.platform, 40).toLowerCase();
    const platform = (LIBRARY_PLATFORMS as string[]).includes(platformRaw) ? (platformRaw as GamePlatform) : 'manual';
    const candidate = normalizeGame({
      ...raw,
      platform,
      id: raw.id || `${platform}-${raw.appId || normalizePathKey(raw.installPath || raw.exePath || raw.name)}`,
      scannedAt,
    });
    if (!candidate) continue;
    const key = mergeKey(candidate);
    const installKey = candidate.installPath ? normalizePathKey(candidate.installPath) : '';
    const hit = byKey.get(key) || (installKey ? byInstall.get(installKey) : undefined);
    if (hit) {
      hit.name = candidate.name;
      hit.platform = candidate.platform;
      hit.appId = candidate.appId || hit.appId;
      hit.installPath = candidate.installPath || hit.installPath;
      hit.exePath = candidate.exePath || hit.exePath;
      hit.sizeBytes = candidate.sizeBytes ?? hit.sizeBytes;
      hit.source = candidate.source;
      hit.scannedAt = scannedAt;
      byKey.set(mergeKey(hit), hit);
      if (hit.installPath) byInstall.set(normalizePathKey(hit.installPath), hit);
      updated++;
    } else {
      games.push(candidate);
      byKey.set(key, candidate);
      if (installKey) byInstall.set(installKey, candidate);
      added++;
    }
  }
  return { games, added, updated };
}

export function filterAndSortGames(games: GameEntry[], filter: GameFilter): GameEntry[] {
  const q = (filter.query || '').trim().toLowerCase();
  const platform = filter.platform || 'all';
  const tag = (filter.tag || '').trim().toLowerCase();
  const out = games.filter((g) => {
    if (platform !== 'all' && g.platform !== platform) return false;
    if (filter.favoriteOnly && !g.favorite) return false;
    if (tag && !g.tags.some((t) => t.toLowerCase() === tag)) return false;
    if (q) {
      const hay = `${g.name} ${g.platform} ${g.installPath} ${g.tags.join(' ')} ${g.notes}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const collator = new Intl.Collator('de', { sensitivity: 'base', numeric: true });
  const sort = filter.sort || 'name';
  out.sort((a, b) => {
    if (sort === 'recent') return (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0) || collator.compare(a.name, b.name);
    if (sort === 'size') return (b.sizeBytes ?? 0) - (a.sizeBytes ?? 0) || collator.compare(a.name, b.name);
    if (sort === 'playtime') return b.playSeconds - a.playSeconds || collator.compare(a.name, b.name);
    if (sort === 'added') return b.addedAt - a.addedAt || collator.compare(a.name, b.name);
    if (sort === 'platform') return collator.compare(PLATFORM_LABELS[a.platform], PLATFORM_LABELS[b.platform]) || collator.compare(a.name, b.name);
    return collator.compare(a.name, b.name);
  });
  return out;
}

export function allTags(games: GameEntry[]): string[] {
  const set = new Set<string>();
  for (const g of games) for (const t of g.tags) set.add(t);
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'de', { sensitivity: 'base' }));
}

export function formatPlaytime(seconds: number, lang: 'de' | 'en'): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return lang === 'de' ? 'noch nicht gespielt' : 'not played yet';
  const totalMinutes = Math.floor(seconds / 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (lang === 'de') {
    if (h > 0) return `${h} Std. ${m} Min.`;
    if (totalMinutes > 0) return `${totalMinutes} Min.`;
    return '< 1 Min.';
  }
  if (h > 0) return `${h} h ${m} min`;
  if (totalMinutes > 0) return `${totalMinutes} min`;
  return '< 1 min';
}

export function exportLibraryPayload(games: GameEntry[]): { schema: string; exportedAt: string; games: GameEntry[] } {
  return {
    schema: 'nero-gamehub-library-1',
    exportedAt: new Date().toISOString(),
    games: normalizeLibrary(games).map((g) => ({ ...g, coverDataUrl: '' })),
  };
}

export function validateLibraryImport(raw: unknown): GameEntry[] {
  const data = raw as { schema?: string; games?: unknown };
  if (data && typeof data === 'object' && Array.isArray(data.games)) return normalizeLibrary(data.games);
  if (Array.isArray(raw)) return normalizeLibrary(raw);
  throw new Error('Ungültiges Bibliotheksformat (erwartet wird eine NeroGameHub-Bibliothek).');
}

export function createManualGame(input: { name: string; exePath: string; installPath?: string; tags?: string[] }): GameEntry | null {
  const name = input.name.trim();
  const exePath = normPath(input.exePath.trim());
  if (!name || !exePath) return null;
  const installPath = input.installPath?.trim() ? normPath(input.installPath.trim()) : exePath.replace(/\\[^\\]+$/, '');
  return normalizeGame({
    id: `manual-${normalizePathKey(exePath)}`,
    name,
    platform: 'manual',
    exePath,
    installPath,
    tags: input.tags || [],
    addedAt: Date.now(),
  });
}

export function countInstalled(games: GameEntry[]): number {
  return games.filter((g) => !!g.exePath).length;
}

export function emptyLauncherList(): LauncherInfo[] {
  return [
    { id: 'steam', label: 'Steam', found: false, count: 0, note: 'Noch nicht geprüft.' },
    { id: 'epic', label: 'Epic Games', found: false, count: 0, note: 'Noch nicht geprüft.' },
    { id: 'gog', label: 'GOG', found: false, count: 0, note: 'Noch nicht geprüft.' },
    { id: 'ubisoft', label: 'Ubisoft Connect', found: false, count: 0, note: 'Noch nicht geprüft.' },
    { id: 'ea', label: 'EA App', found: false, count: 0, note: 'Noch nicht geprüft.' },
    { id: 'xbox', label: 'Xbox', found: false, count: 0, note: 'Noch nicht geprüft.' },
    { id: 'battlenet', label: 'Battle.net', found: false, count: 0, note: 'Noch nicht geprüft.' },
    { id: 'riot', label: 'Riot Games', found: false, count: 0, note: 'Noch nicht geprüft.' },
  ];
}
