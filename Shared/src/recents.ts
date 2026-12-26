import { kv } from './host';
import { loadPlatformState, persistPlatformState, platformState } from './settings';
import type { NeroAppId, RecentEntry } from './types';
import { base64ToBytes, bytesToBase64, uid } from './util';

const DATA_PREFIX = 'recent:';

export interface RecordRecentInput {
  app: NeroAppId;
  name: string;
  path?: string;
  /** Dateiinhalt, damit der Eintrag auch ohne Pfad (Android/Web) wieder geöffnet werden kann. */
  data?: Uint8Array;
  meta?: Record<string, unknown>;
}

export async function getRecents(app?: NeroAppId): Promise<RecentEntry[]> {
  await loadPlatformState();
  const list = platformState().recents.filter((r) => (app ? r.app === app : true));
  return list.slice().sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

export async function recordRecent(input: RecordRecentInput): Promise<RecentEntry> {
  await loadPlatformState();
  const state = platformState();
  const existing = state.recents.find(
    (r) =>
      r.app === input.app &&
      ((input.path && r.path && r.path.toLowerCase() === input.path.toLowerCase()) ||
        (!input.path && r.name === input.name)),
  );
  const id = existing?.id ?? uid(input.app);
  const key = `recent:${id}`;
  if (input.data) {
    try {
      await kv.set(key, bytesToBase64(input.data));
    } catch (e) {
      console.warn('[Nero] Verlaufseintrag konnte nicht gespeichert werden', e);
    }
  }
  const entry: RecentEntry = {
    id,
    app: input.app,
    name: input.name,
    path: input.path,
    key: input.data || !input.path ? key : undefined,
    updatedAt: Date.now(),
    size: input.data?.length ?? existing?.size,
    favorite: existing?.favorite,
    meta: input.meta ?? existing?.meta,
  };
  const limit = Math.max(5, state.settings.recentsLimit || 60);
  const rest = state.recents.filter((r) => r.id !== id);
  // Zu alte Einträge und deren Daten aufräumen.
  const removed = rest.slice(Math.max(0, limit - 1));
  for (const r of removed) {
    if (r.key) await kv.del(r.key).catch(() => undefined);
  }
  state.recents = [entry, ...rest.slice(0, Math.max(0, limit - 1))];
  await persistPlatformState();
  return entry;
}

export async function loadRecent(id: string): Promise<{ entry: RecentEntry; data: Uint8Array } | null> {
  await loadPlatformState();
  const entry = platformState().recents.find((r) => r.id === id);
  if (!entry) return null;
  try {
    if (entry.key) {
      const b64 = await kv.get(entry.key);
      if (b64) return { entry, data: base64ToBytes(b64) };
    }
    if (entry.path) {
      const { host } = await import('./host');
      const file = await host.readPath(entry.path);
      if (file) return { entry, data: file.data };
    }
  } catch (e) {
    console.warn('[Nero] Verlaufseintrag konnte nicht geladen werden', e);
  }
  return null;
}

export async function touchRecent(id: string): Promise<void> {
  await loadPlatformState();
  const state = platformState();
  const entry = state.recents.find((r) => r.id === id);
  if (!entry) return;
  entry.updatedAt = Date.now();
  state.recents = [entry, ...state.recents.filter((r) => r.id !== id)];
  await persistPlatformState();
}

export async function toggleRecentFavorite(id: string): Promise<boolean> {
  await loadPlatformState();
  const state = platformState();
  const entry = state.recents.find((r) => r.id === id);
  if (!entry) return false;
  entry.favorite = !entry.favorite;
  await persistPlatformState();
  return entry.favorite;
}

export async function removeRecent(id: string): Promise<void> {
  await loadPlatformState();
  const state = platformState();
  const entry = state.recents.find((r) => r.id === id);
  if (entry?.key) await kv.del(entry.key).catch(() => undefined);
  state.recents = state.recents.filter((r) => r.id !== id);
  await persistPlatformState();
}

export async function clearRecents(app?: NeroAppId): Promise<void> {
  await loadPlatformState();
  const state = platformState();
  const removed = state.recents.filter((r) => (app ? r.app === app : true));
  for (const r of removed) {
    if (r.key) await kv.del(r.key).catch(() => undefined);
  }
  state.recents = state.recents.filter((r) => !(app ? r.app === app : true));
  await persistPlatformState();
}
