import type { NeroAppId } from './types';

export function uid(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

const CHUNK = 0x8000;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const sub = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.includes(',') && b64.startsWith('data:') ? b64.slice(b64.indexOf(',') + 1) : b64;
  const binary = atob(clean);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function textToBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function bytesToText(bytes: Uint8Array): string {
  return new TextDecoder('utf-8').decode(bytes);
}

export function bytesToDataUrl(bytes: Uint8Array, mime = 'application/octet-stream'): string {
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

export function dataUrlToBytes(url: string): { mime: string; data: Uint8Array } {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(url);
  if (!m) return { mime: 'application/octet-stream', data: textToBytes(url) };
  const mime = m[1] || 'application/octet-stream';
  if (m[2]) return { mime, data: base64ToBytes(m[3]) };
  return { mime, data: textToBytes(decodeURIComponent(m[3])) };
}

export function formatBytes(n: number | undefined | null): string {
  if (n == null || !Number.isFinite(n)) return '–';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDate(ts: number | undefined | null): string {
  if (!ts) return '–';
  try {
    return new Date(ts).toLocaleString('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(ts).toISOString();
  }
}

export function sanitizeFileName(name: string, fallback = 'Unbenannt'): string {
  const base = (name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
  return base.length ? base.slice(0, 180) : fallback;
}

export function extensionOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name || '');
  return m ? m[1].toLowerCase() : '';
}

export function stripExtension(name: string): string {
  return (name || '').replace(/\.[a-z0-9]+$/i, '');
}

export function ensureExtension(name: string, extensions: string[]): string {
  if (!extensions.length) return name;
  const ext = extensionOf(name);
  if (ext && extensions.some((e) => e.toLowerCase() === ext)) return name;
  return `${name}.${extensions[0]}`;
}

export function escapeHtml(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeXml(s: string): string {
  return escapeHtml(s);
}

export const APP_NAMES: Record<NeroAppId, string> = {
  nerolauncher: 'Nero Launcher',
  nerotext: 'NeroText',
  nerotabelle: 'NeroTabelle',
  neronotizen: 'NeroNotizen',
  neroslides: 'NeroSlides',
  neroedit: 'NeroEdit',
  nerocut: 'NeroCut',
  neroprint: 'NeroPrint',
};
