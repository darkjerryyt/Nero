import { useCallback, useEffect, useState } from 'react';
import { kv, host } from '../host';
import { desktopInvoke, getPlatform } from '../native';
import { applyTheme, getSettings } from '../settings';
import { readLogs } from '../log';

/* ------------------------------------------------------------------ */
/* Sprache und gemeinsame Einstellungen                                */
/* ------------------------------------------------------------------ */

export type GamingLang = 'de' | 'en';
export type GamingTheme = 'dark' | 'light' | 'system';

export interface GamingPrefs {
  lang: GamingLang;
  theme: GamingTheme;
}

const PREFS_KEY = 'gaming:prefs';
const DEFAULT_PREFS: GamingPrefs = { lang: 'de', theme: 'dark' };

function normalizePrefs(raw: unknown): GamingPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<GamingPrefs>;
  return {
    lang: r.lang === 'en' ? 'en' : 'de',
    theme: r.theme === 'light' || r.theme === 'system' ? r.theme : 'dark',
  };
}

export async function loadGamingPrefs(): Promise<GamingPrefs> {
  try {
    const raw = await kv.get(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    return normalizePrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export async function saveGamingPrefs(patch: Partial<GamingPrefs>): Promise<GamingPrefs> {
  const current = await loadGamingPrefs();
  const next = normalizePrefs({ ...current, ...patch });
  try {
    await kv.set(PREFS_KEY, JSON.stringify(next));
  } catch {
    /* Speichern darf die Bedienung nicht blockieren */
  }
  return next;
}

export function applyGamingTheme(theme: GamingTheme): void {
  try {
    const base = getSettings();
    applyTheme({ ...base, theme, accent: '#00FF00' });
  } catch {
    if (typeof document !== 'undefined') document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark';
  }
}

export function useGamingPrefs(): {
  prefs: GamingPrefs;
  lang: GamingLang;
  t: (de: string, en: string) => string;
  setLang: (lang: GamingLang) => void;
  setTheme: (theme: GamingTheme) => void;
  ready: boolean;
} {
  const [prefs, setPrefs] = useState<GamingPrefs>({ ...DEFAULT_PREFS });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    loadGamingPrefs().then((p) => {
      if (!alive) return;
      setPrefs(p);
      applyGamingTheme(p.theme);
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const setLang = useCallback((lang: GamingLang) => {
    setPrefs((prev) => ({ ...prev, lang }));
    void saveGamingPrefs({ lang });
  }, []);

  const setTheme = useCallback((theme: GamingTheme) => {
    setPrefs((prev) => ({ ...prev, theme }));
    applyGamingTheme(theme);
    void saveGamingPrefs({ theme });
  }, []);

  const t = useCallback((de: string, en: string) => (prefs.lang === 'de' ? de : en), [prefs.lang]);

  return { prefs, lang: prefs.lang, t, setLang, setTheme, ready };
}

/* ------------------------------------------------------------------ */
/* JSON-Speicher, Profile, Export und Import                           */
/* ------------------------------------------------------------------ */

export async function loadJsonSetting<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await kv.get(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

export async function saveJsonSetting(key: string, value: unknown): Promise<void> {
  await kv.set(key, JSON.stringify(value));
}

export async function exportGamingJson(
  suggestedName: string,
  data: unknown,
  subdir = '',
): Promise<{ name: string; path?: string; cancelled?: boolean }> {
  const name = /\.json$/i.test(suggestedName) ? suggestedName : `${suggestedName}.json`;
  const bytes = new TextEncoder().encode(JSON.stringify(data, null, 2));
  return host.saveFile({ name, extensions: ['json'], data: bytes, mime: 'application/json', subdir });
}

export async function importGamingJson<T = unknown>(
  extensions: string[] = ['json'],
): Promise<{ name: string; data: T } | null> {
  const file = await host.openFile({ extensions });
  if (!file) return null;
  const text = new TextDecoder().decode(file.data);
  const parsed = JSON.parse(text) as T;
  return { name: file.name, data: parsed };
}

export function downloadTextFile(name: string, text: string, mime = 'text/plain'): Promise<{ name: string; path?: string; cancelled?: boolean }> {
  return host.saveFile({ name, extensions: [name.split('.').pop() || 'txt'], data: new TextEncoder().encode(text), mime });
}

/* ------------------------------------------------------------------ */
/* Desktop-Brücke (nur Windows)                                        */
/* ------------------------------------------------------------------ */

export async function gamingInvoke<T = unknown>(channel: string, payload?: unknown): Promise<T> {
  if (getPlatform() !== 'windows') throw new Error('Diese Funktion ist nur unter Windows verfügbar.');
  return desktopInvoke<T>(channel, payload);
}

export interface GamingInfo {
  appId: string;
  version: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  arch: string;
  os: string;
  hostname: string;
  appDataDir: string;
  docsDir: string;
  gamingRoot: string;
}

export async function getGamingInfo(): Promise<GamingInfo | null> {
  try {
    return await gamingInvoke<GamingInfo>('nero:gaming:info');
  } catch {
    return null;
  }
}

export async function publishGamingState(state: Record<string, unknown>): Promise<void> {
  try {
    if (getPlatform() !== 'windows') return;
    await desktopInvoke('nero:gaming:state-set', { state });
  } catch {
    /* Statusmeldung ist optional */
  }
}

export async function readGamingStates(): Promise<Record<string, Record<string, unknown>>> {
  try {
    if (getPlatform() !== 'windows') return {};
    const res = await desktopInvoke<{ states?: Record<string, Record<string, unknown>> }>('nero:gaming:states');
    return res?.states ?? {};
  } catch {
    return {};
  }
}

export async function collectGamingDiagnostics(
  appId: string,
  appName: string,
  version: string,
  lang: GamingLang,
  extra?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const [info, system, logs] = await Promise.all([
    getGamingInfo(),
    gamingInvoke<Record<string, unknown>>('nero:gaming:system-info').catch(() => null),
    readLogs().catch(() => []),
  ]);
  const relevant = logs.filter((l) => l.scope.includes(appId) || l.scope.includes('gaming')).slice(-120);
  return {
    schema: 'nero-gaming-diagnostics-1',
    generatedAt: new Date().toISOString(),
    language: lang,
    app: { appId, name: appName, version },
    environment: { info, system },
    log: relevant,
    extra: extra ?? null,
  };
}

/* ------------------------------------------------------------------ */
/* Statistik (gemeinsam für Ping, Monitor, Controller)                 */
/* ------------------------------------------------------------------ */

export interface StatSummary {
  count: number;
  min: number;
  max: number;
  mean: number;
  median: number;
  stdDev: number;
  p95: number;
  p99: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function roundTo(value: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

export function percentile(values: number[], p: number): number {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const pos = clamp(p, 0, 1) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function computeStats(values: number[]): StatSummary {
  const nums = values.filter((v) => Number.isFinite(v));
  if (!nums.length) return { count: 0, min: 0, max: 0, mean: 0, median: 0, stdDev: 0, p95: 0, p99: 0 };
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  const variance = nums.length > 1 ? nums.reduce((a, b) => a + (b - mean) ** 2, 0) / (nums.length - 1) : 0;
  return {
    count: nums.length,
    min: Math.min(...nums),
    max: Math.max(...nums),
    mean,
    median: percentile(nums, 0.5),
    stdDev: Math.sqrt(variance),
    p95: percentile(nums, 0.95),
    p99: percentile(nums, 0.99),
  };
}

export function formatNumber(value: number, digits = 1): string {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function formatMs(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${formatNumber(value, digits)} ms`;
}

export function formatDuration(seconds: number, lang: GamingLang): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const s = Math.round(seconds);
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (lang === 'de') return m > 0 ? `${m} Min. ${rest} Sek.` : `${rest} Sek.`;
  return m > 0 ? `${m} min ${rest} s` : `${rest} s`;
}

export function formatLocalTime(ts: number | string | null | undefined): string {
  if (ts === null || ts === undefined || ts === '') return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function nowStamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}
