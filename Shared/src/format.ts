import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { NeroAppId, NeroFileHeader } from './types';

export interface UnpackedNeroFile {
  header: NeroFileHeader;
  content: any;
  assets: Record<string, Uint8Array>;
}

/**
 * Packt eine Nero-Datei als ZIP-Container:
 *   nero.json  -> { header, content }
 *   assets/*   -> beliebige Binärdateien (Bilder, Anhänge, ...)
 */
export function packNeroFile(
  meta: { app: NeroAppId; kind: string; version?: number },
  content: unknown,
  assets?: Record<string, Uint8Array>,
): Uint8Array {
  const header: NeroFileHeader = {
    nero: 1,
    app: meta.app,
    kind: meta.kind,
    version: meta.version ?? 1,
    savedAt: new Date().toISOString(),
  };
  const files: Record<string, Uint8Array> = {
    'nero.json': strToU8(JSON.stringify({ header, content })),
  };
  for (const [name, data] of Object.entries(assets ?? {})) {
    const clean = name.replace(/^\/+/, '');
    if (clean && clean !== 'nero.json') files[`assets/${clean}`] = data;
  }
  return zipSync(files, { level: 6 });
}

export function unpackNeroFile(data: Uint8Array): UnpackedNeroFile {
  if (!data || data.length < 4 || data[0] !== 0x50 || data[1] !== 0x4b) {
    throw new Error('Keine gültige Nero-Datei (ZIP-Signatur fehlt)');
  }
  const files = unzipSync(data);
  const manifest = files['nero.json'];
  if (!manifest) throw new Error('Keine gültige Nero-Datei (nero.json fehlt)');
  const parsed = JSON.parse(strFromU8(manifest)) as { header: NeroFileHeader; content: unknown };
  const assets: Record<string, Uint8Array> = {};
  for (const [name, bytes] of Object.entries(files)) {
    if (name.startsWith('assets/')) assets[name.slice('assets/'.length)] = bytes;
  }
  return { header: parsed.header, content: parsed.content, assets };
}

export function isNeroFile(data: Uint8Array): boolean {
  try {
    unpackNeroFile(data);
    return true;
  } catch {
    return false;
  }
}

export { unzipSync, zipSync, strFromU8, strToU8 };

/**
 * Einfache JSON-Datei als UTF-8-Bytes.
 */
export function jsonBytes(value: unknown): Uint8Array {
  return strToU8(JSON.stringify(value, null, 2));
}

export function parseJsonBytes<T = unknown>(data: Uint8Array): T {
  return JSON.parse(strFromU8(data)) as T;
}
