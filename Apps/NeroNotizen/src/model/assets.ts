import { base64ToBytes, bytesToBase64, bytesToDataUrl, kv, uid } from '@nero/platform';
import type { AssetMeta } from './types';

export interface Asset extends AssetMeta {
  bytes: Uint8Array;
}

const assets = new Map<string, Asset>();
const objectUrls = new Map<string, string>();
const listeners = new Set<() => void>();

const ASSET_PREFIX = 'nn:asset:';

function notify(): void {
  for (const l of listeners) {
    try {
      l();
    } catch {
      /* ignore */
    }
  }
}

export function subscribeAssets(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAsset(id: string): Asset | undefined {
  return assets.get(id);
}

export function getAssetBytes(id: string): Uint8Array | null {
  return assets.get(id)?.bytes ?? null;
}

export function getAssetMeta(id: string): AssetMeta | null {
  const a = assets.get(id);
  return a ? { id: a.id, name: a.name, mime: a.mime, size: a.size } : null;
}

export function getAssetDataUrl(id: string): string | null {
  const a = assets.get(id);
  if (!a) return null;
  return bytesToDataUrl(a.bytes, a.mime || 'application/octet-stream');
}

export function getAssetUrl(id: string): string | null {
  const cached = objectUrls.get(id);
  if (cached) return cached;
  const a = assets.get(id);
  if (!a) return null;
  const mime = a.mime || 'application/octet-stream';
  const blob = new Blob([a.bytes.slice().buffer as ArrayBuffer], { type: mime });
  const url = URL.createObjectURL(blob);
  objectUrls.set(id, url);
  return url;
}

export function guessMime(name: string): string {
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  const map: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    svg: 'image/svg+xml',
    bmp: 'image/bmp',
    pdf: 'application/pdf',
    txt: 'text/plain',
    md: 'text/markdown',
    csv: 'text/csv',
    json: 'application/json',
    zip: 'application/zip',
    neronotizen: 'application/zip',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    nerotext: 'application/zip',
    nerotabelle: 'application/zip',
    neroslides: 'application/zip',
    mp3: 'audio/mpeg',
    mp4: 'video/mp4',
  };
  return map[ext] ?? 'application/octet-stream';
}

/** Fügt eine Datei als Asset hinzu (im Speicher + lokale Ablage). */
export function addAsset(name: string, mime: string, bytes: Uint8Array): AssetMeta {
  const id = uid('asset');
  const asset: Asset = { id, name, mime: mime || guessMime(name), size: bytes.length, bytes };
  assets.set(id, asset);
  void persistAsset(id);
  notify();
  return { id, name: asset.name, mime: asset.mime, size: asset.size };
}

/** Registriert ein Asset aus einer geöffneten Datei (bekannte ID). */
export function putLoadedAsset(meta: { id: string; name: string; mime: string }, bytes: Uint8Array): void {
  assets.set(meta.id, {
    id: meta.id,
    name: meta.name || meta.id,
    mime: meta.mime || guessMime(meta.name || ''),
    size: bytes.length,
    bytes,
  });
  notify();
}

export async function persistAsset(id: string): Promise<void> {
  const a = assets.get(id);
  if (!a) return;
  try {
    await kv.set(ASSET_PREFIX + id, JSON.stringify({ name: a.name, mime: a.mime, data: bytesToBase64(a.bytes) }));
  } catch (e) {
    console.warn('[NeroNotizen] Asset konnte nicht gespeichert werden', e);
  }
}

export async function persistAllAssets(ids: Iterable<string>): Promise<void> {
  for (const id of ids) await persistAsset(id);
}

export async function loadAllAssets(): Promise<void> {
  try {
    const keys = await kv.keys(ASSET_PREFIX);
    for (const key of keys) {
      const raw = await kv.get(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as { name?: string; mime?: string; data?: string };
        if (!parsed.data) continue;
        const id = key.slice(ASSET_PREFIX.length);
        const bytes = base64ToBytes(parsed.data);
        assets.set(id, {
          id,
          name: parsed.name || id,
          mime: parsed.mime || guessMime(parsed.name || ''),
          size: bytes.length,
          bytes,
        });
      } catch {
        /* beschädigtes Asset überspringen */
      }
    }
  } catch (e) {
    console.warn('[NeroNotizen] Assets konnten nicht geladen werden', e);
  }
  notify();
}

/** Entfernt gespeicherte Assets, die von keinem Notizbuch mehr verwendet werden. */
export async function removeUnusedAssets(usedIds: Set<string>): Promise<void> {
  try {
    const keys = await kv.keys(ASSET_PREFIX);
    for (const key of keys) {
      const id = key.slice(ASSET_PREFIX.length);
      if (!usedIds.has(id)) {
        await kv.del(key);
        assets.delete(id);
        const url = objectUrls.get(id);
        if (url) {
          URL.revokeObjectURL(url);
          objectUrls.delete(id);
        }
      }
    }
  } catch {
    /* Aufräumen ist optional */
  }
}
