import type { AssetMap } from './types';

const cache = new Map<string, string>();

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
};

const EXT_BY_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/bmp': 'bmp',
  'image/svg+xml': 'svg',
};

export function mimeFromName(name: string): string {
  const ext = (name.split('.').pop() || '').toLowerCase();
  return MIME_BY_EXT[ext] || 'application/octet-stream';
}

export function extFromMime(mime: string): string {
  return EXT_BY_MIME[mime.toLowerCase()] || 'png';
}

export function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunk, bytes.length)));
  }
  return btoa(binary);
}

/** Data-URL eines Assets (mit Cache). */
export function assetUrl(assets: AssetMap, key: string): string | undefined {
  const asset = assets[key];
  if (!asset) return undefined;
  const hit = cache.get(key);
  if (hit) return hit;
  const b64 = encodeBase64(asset.bytes);
  const url = `data:${asset.mime};base64,${b64}`;
  cache.set(key, url);
  return url;
}

export function clearAssetUrlCache(): void {
  cache.clear();
}
