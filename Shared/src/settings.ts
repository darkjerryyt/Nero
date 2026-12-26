import { desktopInvoke, getPlatform } from './native';
import { DEFAULT_SETTINGS, type NeroSettings, type PlatformState, type RecentEntry } from './types';

const LS_KEY = 'nero:platform';

const state: PlatformState = {
  settings: { ...DEFAULT_SETTINGS },
  recents: [],
};

let loaded = false;
let loadPromise: Promise<void> | null = null;
let themeListenerInstalled = false;

function normalizeSettings(raw: Partial<NeroSettings> | undefined | null): NeroSettings {
  const s = raw ?? {};
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    accent: typeof s.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.accent) ? s.accent : DEFAULT_SETTINGS.accent,
    autosaveSeconds:
      typeof s.autosaveSeconds === 'number' && s.autosaveSeconds >= 5 && s.autosaveSeconds <= 600
        ? s.autosaveSeconds
        : DEFAULT_SETTINGS.autosaveSeconds,
    recentsLimit:
      typeof s.recentsLimit === 'number' && s.recentsLimit >= 5 && s.recentsLimit <= 200
        ? s.recentsLimit
        : DEFAULT_SETTINGS.recentsLimit,
    favorites: Array.isArray(s.favorites) ? s.favorites : [],
  };
}

function normalizeRecents(raw: unknown): RecentEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((r): r is RecentEntry => !!r && typeof r === 'object' && typeof (r as RecentEntry).id === 'string')
    .map((r) => ({ ...r }))
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

export async function loadPlatformState(): Promise<void> {
  if (loaded) return;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      if (getPlatform() === 'windows') {
        const res = await desktopInvoke<Partial<PlatformState> | null>('nero:platform-get');
        state.settings = normalizeSettings(res?.settings);
        state.recents = normalizeRecents(res?.recents);
      } else if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(LS_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<PlatformState>;
          state.settings = normalizeSettings(parsed.settings);
          state.recents = normalizeRecents(parsed.recents);
        }
      }
    } catch {
      state.settings = { ...DEFAULT_SETTINGS };
      state.recents = [];
    }
    loaded = true;
    applyTheme(state.settings);
  })();
  return loadPromise;
}

export async function persistPlatformState(): Promise<void> {
  const payload: PlatformState = { settings: state.settings, recents: state.recents };
  try {
    if (getPlatform() === 'windows') {
      await desktopInvoke('nero:platform-set', payload);
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LS_KEY, JSON.stringify(payload));
    }
  } catch (e) {
    console.error('[Nero] Einstellungen konnten nicht gespeichert werden', e);
  }
}

/** Interner Zugriff für andere Module der Plattform. */
export function platformState(): PlatformState {
  return state;
}

export function getSettings(): NeroSettings {
  return state.settings;
}

export async function initPlatform(): Promise<void> {
  await loadPlatformState();
}

export function resolveTheme(theme: NeroSettings['theme']): 'dark' | 'light' {
  if (theme === 'system' && typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return theme === 'light' ? 'light' : 'dark';
}

export function applyTheme(settings: NeroSettings = state.settings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = resolveTheme(settings.theme);
  root.style.setProperty('--accent', settings.accent || DEFAULT_SETTINGS.accent);
  root.style.colorScheme = root.dataset.theme === 'light' ? 'light' : 'dark';

  if (!themeListenerInstalled && typeof window !== 'undefined' && window.matchMedia) {
    themeListenerInstalled = true;
    try {
      window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
        if (state.settings.theme === 'system') applyTheme(state.settings);
      });
    } catch {
      /* ignore */
    }
  }
}

export async function updateSettings(patch: Partial<NeroSettings>): Promise<NeroSettings> {
  await loadPlatformState();
  state.settings = normalizeSettings({ ...state.settings, ...patch });
  applyTheme(state.settings);
  await persistPlatformState();
  return state.settings;
}

export async function toggleFavoriteApp(app: NeroSettings['favorites'][number]): Promise<NeroSettings> {
  await loadPlatformState();
  const favs = new Set(state.settings.favorites);
  if (favs.has(app)) favs.delete(app);
  else favs.add(app);
  return updateSettings({ favorites: Array.from(favs) });
}
