export type ResolutionKey = '720p' | '1080p' | 'native';
export type EncoderPreference = 'auto' | 'vp9' | 'vp8' | 'h264';
export type QualityKey = 'low' | 'balanced' | 'high';

export interface ReplayHotkeys {
  toggle: string;
  replay: string;
  screenshot: string;
}

export interface ReplaySettings {
  bufferSeconds: number;
  resolution: ResolutionKey;
  fps: 15 | 30 | 60;
  bitrateMbps: number;
  encoderPreference: EncoderPreference;
  quality: QualityKey;
  mic: boolean;
  systemAudio: boolean;
  hotkeys: ReplayHotkeys;
  autoRecordGames: string[];
  saveDir: string;
}

export const DEFAULT_SETTINGS: ReplaySettings = {
  bufferSeconds: 30,
  resolution: '1080p',
  fps: 30,
  bitrateMbps: 8,
  encoderPreference: 'auto',
  quality: 'balanced',
  mic: false,
  systemAudio: true,
  hotkeys: {
    toggle: 'CommandOrControl+Shift+F9',
    replay: 'CommandOrControl+Shift+F10',
    screenshot: 'CommandOrControl+Shift+F11',
  },
  autoRecordGames: [],
  saveDir: '',
};

export const BUFFER_PRESETS = [15, 30, 60, 120, 300];

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizeHotkey(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim().slice(0, 80);
  return trimmed || fallback;
}

export function normalizeSettings(raw: unknown): ReplaySettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<ReplaySettings>;
  const buffer = Math.round(clampNumber(r.bufferSeconds, 5, 600, DEFAULT_SETTINGS.bufferSeconds));
  const resolution: ResolutionKey = r.resolution === '720p' || r.resolution === 'native' ? r.resolution : r.resolution === '1080p' ? '1080p' : DEFAULT_SETTINGS.resolution;
  const fps: 15 | 30 | 60 = r.fps === 15 || r.fps === 60 ? r.fps : 30;
  const bitrateMbps = Math.round(clampNumber(r.bitrateMbps, 2, 50, DEFAULT_SETTINGS.bitrateMbps) * 10) / 10;
  const encoderPreference: EncoderPreference =
    r.encoderPreference === 'vp9' || r.encoderPreference === 'vp8' || r.encoderPreference === 'h264' ? r.encoderPreference : 'auto';
  const quality: QualityKey = r.quality === 'low' || r.quality === 'high' ? r.quality : 'balanced';
  const hk = (r.hotkeys && typeof r.hotkeys === 'object' ? r.hotkeys : {}) as Partial<ReplayHotkeys>;
  const games = Array.isArray(r.autoRecordGames)
    ? (() => {
        const seen = new Set<string>();
        const out: string[] = [];
        for (const raw of r.autoRecordGames) {
          const g = String(raw).trim().replace(/\.exe$/i, '');
          if (!g || g.length > 80) continue;
          const key = g.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          out.push(g);
          if (out.length >= 30) break;
        }
        return out;
      })()
    : [];
  return {
    bufferSeconds: buffer,
    resolution,
    fps,
    bitrateMbps,
    encoderPreference,
    quality,
    mic: !!r.mic,
    systemAudio: r.systemAudio !== false,
    hotkeys: {
      toggle: normalizeHotkey(hk.toggle, DEFAULT_SETTINGS.hotkeys.toggle),
      replay: normalizeHotkey(hk.replay, DEFAULT_SETTINGS.hotkeys.replay),
      screenshot: normalizeHotkey(hk.screenshot, DEFAULT_SETTINGS.hotkeys.screenshot),
    },
    autoRecordGames: games,
    saveDir: typeof r.saveDir === 'string' ? r.saveDir.trim().slice(0, 500) : '',
  };
}

/** Rechnet die Qualitätsstufe in die tatsächlich verwendete Video-Bitrate ein (auf 1–50 Mbit/s begrenzt). */
export function effectiveVideoBitrate(bitrateMbps: number, quality: QualityKey): number {
  const base = clampNumber(bitrateMbps, 2, 50, DEFAULT_SETTINGS.bitrateMbps);
  const factor = quality === 'low' ? 0.6 : quality === 'high' ? 1.5 : 1;
  return Math.round(Math.min(50, Math.max(1, base * factor)) * 10) / 10;
}

export interface TimedChunk {
  at: number;
  bytes: number;
}

export interface BufferSlice<T extends TimedChunk> {
  chunks: T[];
  startAt: number;
  endAt: number;
  durationMs: number;
  totalBytes: number;
  droppedChunks: number;
}

/**
 * Wählt die Chunks, die für das Speichern der letzten `windowMs` Millisekunden
 * benötigt werden. Zusätzlich wird eine optionale Bytegrenze eingehalten
 * (älteste Chunks werden verworfen, damit der Puffer Speicher begrenzt bleibt).
 */
export function selectBufferSlice<T extends TimedChunk>(
  chunks: T[],
  now: number,
  windowMs: number,
  maxBytes = Number.POSITIVE_INFINITY,
): BufferSlice<T> {
  const win = Math.max(1000, windowMs);
  const cutoff = now - win;
  let selected = chunks.filter((c) => c.at >= cutoff);
  let dropped = chunks.length - selected.length;
  if (selected.length === 0 && chunks.length > 0) {
    selected = [chunks[chunks.length - 1]];
    dropped = chunks.length - 1;
  }
  if (Number.isFinite(maxBytes) && maxBytes > 0) {
    let total = selected.reduce((sum, c) => sum + c.bytes, 0);
    let start = 0;
    while (start < selected.length - 1 && total > maxBytes) {
      total -= selected[start].bytes;
      start++;
      dropped++;
    }
    selected = selected.slice(start);
  }
  const totalBytes = selected.reduce((sum, c) => sum + c.bytes, 0);
  const startAt = selected.length ? selected[0].at : now;
  const endAt = selected.length ? selected[selected.length - 1].at : now;
  return {
    chunks: selected,
    startAt,
    endAt,
    durationMs: Math.max(0, Math.min(win, now - startAt)),
    totalBytes,
    droppedChunks: dropped,
  };
}

export type ClipKind = 'video' | 'screenshot';
export type ClipSource = 'manual' | 'instant' | 'trim' | 'screenshot';

export interface ClipMeta {
  id: string;
  type: ClipKind;
  name: string;
  fileName: string;
  folder: 'Clips' | 'Screenshots';
  size: number;
  durationMs: number;
  createdAt: number;
  width?: number;
  height?: number;
  fps?: number;
  mimeType?: string;
  hasAudio?: boolean;
  microphone?: boolean;
  systemAudio?: boolean;
  tags: string[];
  favorite: boolean;
  game?: string;
  note?: string;
  source?: ClipSource;
  derivedFrom?: string;
}

export interface ClipInput {
  name?: string;
  durationMs?: number;
  width?: number;
  height?: number;
  fps?: number;
  mimeType?: string;
  hasAudio?: boolean;
  microphone?: boolean;
  systemAudio?: boolean;
  tags?: string[];
  favorite?: boolean;
  game?: string;
  note?: string;
  source?: ClipSource;
  derivedFrom?: string;
}

export function validateClipInput(input: unknown): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') return { ok: false, errors: ['Metadaten fehlen.'] };
  const i = input as ClipInput;
  if (i.name !== undefined && (typeof i.name !== 'string' || i.name.trim().length === 0 || i.name.length > 160)) {
    errors.push('Name muss 1 bis 160 Zeichen lang sein.');
  }
  if (i.durationMs !== undefined && (typeof i.durationMs !== 'number' || !Number.isFinite(i.durationMs) || i.durationMs < 0 || i.durationMs > 24 * 3600 * 1000)) {
    errors.push('Ungültige Dauer.');
  }
  if (i.tags !== undefined && (!Array.isArray(i.tags) || i.tags.some((t) => typeof t !== 'string' || t.length > 40) || i.tags.length > 30)) {
    errors.push('Ungültige Tags.');
  }
  if (i.mimeType !== undefined && typeof i.mimeType !== 'string') errors.push('Ungültiger MIME-Typ.');
  if (i.source !== undefined && !['manual', 'instant', 'trim', 'screenshot'].includes(String(i.source))) {
    errors.push('Unbekannte Quelle.');
  }
  return { ok: errors.length === 0, errors };
}

export function safeClipName(name: string): string {
  const cleaned = String(name || '')
    .replace(/[\r\n\t]/g, ' ')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
  return cleaned.slice(0, 120) || 'Clip';
}

export function pad2(n: number): string {
  return String(Math.floor(n)).padStart(2, '0');
}

export function stampForFileName(date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}_${pad2(date.getHours())}-${pad2(date.getMinutes())}-${pad2(date.getSeconds())}`;
}

export function buildClipFileName(source: ClipSource, now = new Date(), ext = 'webm'): string {
  const safeExt = String(ext || 'webm').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'webm';
  const prefix = source === 'instant' ? 'replay' : source === 'trim' ? 'trim' : source === 'screenshot' ? 'screenshot' : 'recording';
  const rand = Math.random().toString(36).slice(2, 6);
  return `${prefix}_${stampForFileName(now)}_${rand}.${safeExt}`;
}

export function validateTrimRange(
  durationSec: number,
  startSec: number,
  endSec: number,
): { ok: boolean; error?: string; start: number; end: number; length: number } {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return { ok: false, error: 'Die Dauer des Clips ist unbekannt.', start: 0, end: 0, length: 0 };
  }
  const start = Number.isFinite(startSec) ? Math.max(0, startSec) : 0;
  const end = Number.isFinite(endSec) ? Math.min(durationSec, endSec) : durationSec;
  if (end - start < 0.5) {
    return { ok: false, error: 'Der gewählte Bereich muss mindestens 0,5 Sekunden lang sein.', start, end, length: Math.max(0, end - start) };
  }
  if (start >= durationSec) {
    return { ok: false, error: 'Start liegt außerhalb des Clips.', start, end, length: 0 };
  }
  return { ok: true, start, end, length: end - start };
}

export function estimateClipBytes(bitrateMbps: number, seconds: number, audioKbps = 192): number {
  const mbps = Math.max(0, bitrateMbps);
  const sec = Math.max(0, seconds);
  return Math.round(((mbps * 1_000_000 + audioKbps * 1000) * sec) / 8);
}

export function bufferMaxBytes(bitrateMbps: number, bufferSeconds: number): number {
  const expected = estimateClipBytes(bitrateMbps, bufferSeconds, 0);
  return Math.max(64 * 1024 * 1024, Math.round(expected * 1.6 + 32 * 1024 * 1024));
}

export function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}

export function formatBytesShort(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toLocaleString('de-DE', { maximumFractionDigits: i === 0 ? 0 : 1 })} ${units[i]}`;
}

export function mimeCandidates(pref: EncoderPreference): string[] {
  const vp9 = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp9'];
  const vp8 = ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8'];
  const h264 = ['video/webm;codecs=h264,opus', 'video/webm;codecs=h264'];
  const base = ['video/webm'];
  if (pref === 'vp9') return [...vp9, ...vp8, ...base];
  if (pref === 'vp8') return [...vp8, ...vp9, ...base];
  if (pref === 'h264') return [...h264, ...vp9, ...vp8, ...base];
  return [...vp9, ...vp8, ...h264, ...base];
}

export function pickMimeType(pref: EncoderPreference, isSupported?: (mime: string) => boolean): string {
  const support =
    isSupported ||
    ((mime: string) => typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime));
  const found = mimeCandidates(pref).find((m) => support(m));
  return found || '';
}

export function resolutionConstraints(res: ResolutionKey, fps: number): MediaTrackConstraints {
  const height = res === '720p' ? 720 : res === '1080p' ? 1080 : undefined;
  const c: MediaTrackConstraints = { frameRate: { ideal: fps, max: fps } };
  if (height) {
    c.height = { ideal: height, max: height };
    c.width = { ideal: Math.round((height * 16) / 9) };
  }
  return c;
}
