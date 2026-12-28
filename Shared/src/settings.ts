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

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const BG_IMAGE_RE = /^background\.(png|jpg|jpeg|webp|bmp|gif)$/i;

function hexOrEmpty(value: unknown): string {
  return typeof value === 'string' && HEX_RE.test(value.trim()) ? value.trim().toUpperCase() : '';
}

function normalizeSettings(raw: Partial<NeroSettings> | undefined | null): NeroSettings {
  const s = raw ?? {};
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    accent: typeof s.accent === 'string' && HEX_RE.test(s.accent) ? s.accent : DEFAULT_SETTINGS.accent,
    bgColor: hexOrEmpty(s.bgColor),
    panelColor: hexOrEmpty(s.panelColor),
    bgDim:
      typeof s.bgDim === 'number' && Number.isFinite(s.bgDim)
        ? Math.min(90, Math.max(0, Math.round(s.bgDim)))
        : DEFAULT_SETTINGS.bgDim,
    bgImage: typeof s.bgImage === 'string' && BG_IMAGE_RE.test(s.bgImage) ? s.bgImage : '',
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
  try {
    if (getPlatform() === 'windows') {
      // Andere Schlüssel in platform.json (z. B. Migrationshinweise) erhalten.
      let extra: Record<string, unknown> = {};
      try {
        const existing = await desktopInvoke<Record<string, unknown> | null>('nero:platform-get');
        if (existing && typeof existing === 'object') extra = existing;
      } catch {
        extra = {};
      }
      const payload: PlatformState & Record<string, unknown> = { ...extra, settings: state.settings, recents: state.recents };
      await desktopInvoke('nero:platform-set', payload);
    } else if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LS_KEY, JSON.stringify({ settings: state.settings, recents: state.recents }));
    }
  } catch (e) {
    console.error('[Nero] Einstellungen konnten nicht gespeichert werden', e);
  }
}

/** Liest die Einstellungen erneut aus platform.json (z. B. nach einer Änderung im Launcher). */
export async function refreshPlatformSettings(): Promise<NeroSettings> {
  try {
    if (getPlatform() === 'windows') {
      const res = await desktopInvoke<Partial<PlatformState> | null>('nero:platform-get');
      if (res) {
        state.settings = normalizeSettings(res.settings);
        state.recents = normalizeRecents(res.recents);
      }
    }
  } catch {
    /* bisherige Einstellungen behalten */
  }
  applyTheme(state.settings);
  return state.settings;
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

function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixHex(hex: string, target: string, amount: number): string {
  const a = hexToRgb(hex);
  const b = hexToRgb(target);
  if (!a || !b) return hex;
  const mix = (i: number) => Math.round(a[i] + (b[i] - a[i]) * amount);
  return `#${[0, 1, 2].map((i) => mix(i).toString(16).padStart(2, '0')).join('')}`;
}

let bgImageCache: { name: string; url: string | null } = { name: '', url: null };
let bgImageSeq = 0;

function clearBgImageCache(): void {
  if (bgImageCache.url && bgImageCache.url.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(bgImageCache.url);
    } catch {
      /* ignore */
    }
  }
  bgImageCache = { name: '', url: null };
}

/** Data-URL in eine Blob-URL umwandeln: kurze CSS-Werte, auch bei großen Bildern (bis 10 MB). */
async function dataUrlToObjectUrl(dataUrl: string): Promise<string | null> {
  try {
    const res = await fetch(dataUrl);
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

async function applyBackgroundImage(settings: NeroSettings): Promise<void> {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const name = BG_IMAGE_RE.test(settings.bgImage || '') ? settings.bgImage : '';
  const dim = Math.min(0.9, Math.max(0, (Number(settings.bgDim) || 0) / 100));
  const paint = (url: string | null) => {
    if (!url) {
      root.style.removeProperty('--nero-bg-image');
      root.style.removeProperty('--nero-bg-dim');
      delete root.dataset.neroBg;
      return;
    }
    root.style.setProperty('--nero-bg-image', `url("${url}")`);
    root.style.setProperty('--nero-bg-dim', String(dim));
    root.dataset.neroBg = '1';
  };
  const seq = ++bgImageSeq;
  if (!name || getPlatform() !== 'windows') {
    paint(null);
    return;
  }
  if (bgImageCache.name === name && bgImageCache.url) {
    paint(bgImageCache.url);
    return;
  }
  try {
    const res = await desktopInvoke<{ ok?: boolean; bgImage?: string; dataUrl?: string | null }>('nero:appearance-image-get');
    if (seq !== bgImageSeq) return;
    const dataUrl = res && res.ok && res.bgImage === name && res.dataUrl ? res.dataUrl : null;
    const objectUrl = dataUrl ? await dataUrlToObjectUrl(dataUrl) : null;
    if (seq !== bgImageSeq) {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      return;
    }
    clearBgImageCache();
    bgImageCache = { name: objectUrl ? name : '', url: objectUrl };
    paint(objectUrl);
  } catch {
    if (seq === bgImageSeq) paint(null);
  }
}

export function applyTheme(settings: NeroSettings = state.settings): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.dataset.theme = resolveTheme(settings.theme);
  root.style.colorScheme = root.dataset.theme === 'light' ? 'light' : 'dark';
  const light = root.dataset.theme === 'light';

  /* Akzentfarbe */
  const accent = HEX_RE.test(settings.accent || '') ? settings.accent : DEFAULT_SETTINGS.accent;
  const rgb = hexToRgb(accent);
  if (rgb) {
    const strong = light ? mixHex(accent, '#000000', 0.3) : accent;
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--accent-strong', strong);
    root.style.setProperty('--accent-2', mixHex(accent, '#000000', 0.18));
    const a = rgb.join(', ');
    root.style.setProperty('--accent-dim', `rgba(${a}, ${light ? 0.13 : 0.1})`);
    root.style.setProperty('--accent-dim-2', `rgba(${a}, ${light ? 0.22 : 0.18})`);
    root.style.setProperty('--accent-glow', `0 0 0 1px rgba(${a}, 0.35), 0 0 24px rgba(${a}, 0.16)`);
    root.style.setProperty('--accent-line', `rgba(${a}, ${light ? 0.35 : 0.32})`);
    root.style.setProperty('--accent-soft', `rgba(${a}, 0.08)`);
    /* Gaming-Suite: eigene Akzentvariable nur bei abweichender Wunschfarbe setzen. */
    if (accent.toUpperCase() !== '#00FF00') {
      root.style.setProperty('--nero-g-accent', accent);
      root.style.setProperty('--nero-g-accent-soft', `rgba(${a}, ${light ? 0.12 : 0.1})`);
      root.style.setProperty('--nero-g-accent-line', `rgba(${a}, ${light ? 0.4 : 0.35})`);
    } else {
      root.style.removeProperty('--nero-g-accent');
      root.style.removeProperty('--nero-g-accent-soft');
      root.style.removeProperty('--nero-g-accent-line');
    }
  }

  /* Hintergrund- und Flächenfarbe */
  const bg = hexOrEmpty(settings.bgColor);
  const panel = hexOrEmpty(settings.panelColor);
  if (bg || panel) {
    const bgVal = bg || (light ? '#EEF3F0' : '#070A09');
    const panelVal = panel || (light ? '#FFFFFF' : '#0F1513');
    const white = light ? 0.06 : 0.045;
    root.style.setProperty('--bg', bgVal);
    root.style.setProperty('--bg2', mixHex(bgVal, '#ffffff', white));
    root.style.setProperty('--panel', panelVal);
    root.style.setProperty('--panel2', mixHex(panelVal, '#ffffff', light ? 0.03 : 0.04));
    root.style.setProperty('--panel3', mixHex(panelVal, light ? '#000000' : '#ffffff', light ? 0.05 : 0.08));
    root.style.setProperty('--line', mixHex(panelVal, light ? '#000000' : '#ffffff', light ? 0.12 : 0.11));
    root.style.setProperty('--line2', mixHex(panelVal, light ? '#000000' : '#ffffff', light ? 0.2 : 0.18));
    /* Gaming-Suite: Flächen aus derselben Palette ableiten. */
    root.style.setProperty('--nero-g-bg', bgVal);
    root.style.setProperty('--nero-g-bg-2', mixHex(bgVal, '#ffffff', white));
    root.style.setProperty('--nero-g-surface', panelVal);
    root.style.setProperty('--nero-g-surface-2', mixHex(panelVal, '#ffffff', light ? 0.03 : 0.04));
    root.style.setProperty('--nero-g-surface-3', mixHex(panelVal, light ? '#000000' : '#ffffff', light ? 0.05 : 0.08));
  } else {
    for (const v of ['--bg', '--bg2', '--panel', '--panel2', '--panel3', '--line', '--line2']) root.style.removeProperty(v);
    for (const v of ['--nero-g-bg', '--nero-g-bg-2', '--nero-g-surface', '--nero-g-surface-2', '--nero-g-surface-3']) {
      root.style.removeProperty(v);
    }
  }

  void applyBackgroundImage(settings);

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

export interface BackgroundImageResult {
  ok: boolean;
  cancelled?: boolean;
  bgImage?: string;
  fileName?: string;
  dataUrl?: string | null;
  error?: string;
}

/** Öffnet den Bilddialog, kopiert das Bild in den Nero-Datenordner und speichert es dauerhaft. */
export async function chooseBackgroundImage(): Promise<BackgroundImageResult> {
  if (getPlatform() !== 'windows') return { ok: false, error: 'Nur unter Windows verfügbar.' };
  await loadPlatformState();
  try {
    const res = await desktopInvoke<BackgroundImageResult>('nero:appearance-image-pick');
    if (res && res.ok && res.bgImage) {
      clearBgImageCache();
      state.settings = normalizeSettings({ ...state.settings, bgImage: res.bgImage });
      applyTheme(state.settings);
      await persistPlatformState();
    }
    return res || { ok: false, error: 'Keine Antwort vom Bilddialog.' };
  } catch (e) {
    return { ok: false, error: String((e && (e as Error).message) || e) };
  }
}

/** Entfernt das Hintergrundbild (Datei und Einstellung). */
export async function removeBackgroundImage(): Promise<BackgroundImageResult> {
  if (getPlatform() !== 'windows') return { ok: false, error: 'Nur unter Windows verfügbar.' };
  await loadPlatformState();
  try {
    const res = await desktopInvoke<BackgroundImageResult>('nero:appearance-image-clear');
    if (res && res.ok) {
      clearBgImageCache();
      state.settings = normalizeSettings({ ...state.settings, bgImage: '' });
      applyTheme(state.settings);
      await persistPlatformState();
    }
    return res || { ok: true };
  } catch (e) {
    return { ok: false, error: String((e && (e as Error).message) || e) };
  }
}

export async function toggleFavoriteApp(app: NeroSettings['favorites'][number]): Promise<NeroSettings> {
  await loadPlatformState();
  const favs = new Set(state.settings.favorites);
  if (favs.has(app)) favs.delete(app);
  else favs.add(app);
  return updateSettings({ favorites: Array.from(favs) });
}
