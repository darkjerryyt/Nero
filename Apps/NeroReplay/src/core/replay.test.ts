import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  bufferMaxBytes,
  buildClipFileName,
  effectiveVideoBitrate,
  estimateClipBytes,
  formatBytesShort,
  formatClock,
  mimeCandidates,
  normalizeSettings,
  pickMimeType,
  resolutionConstraints,
  safeClipName,
  selectBufferSlice,
  validateClipInput,
  validateTrimRange,
} from './replay';

describe('NeroReplay Einstellungen', () => {
  it('übernimmt gültige Werte und korrigiert ungültige', () => {
    const s = normalizeSettings({
      bufferSeconds: 999,
      resolution: '4k',
      fps: 144,
      bitrateMbps: 100,
      encoderPreference: 'av1',
      quality: 'ultra',
      hotkeys: { toggle: '', replay: 'Alt+F10' },
      autoRecordGames: ['Game.exe', 'game', '', '  ', 'Anderes.exe'],
    });
    expect(s.bufferSeconds).toBe(600);
    expect(s.resolution).toBe('1080p');
    expect(s.fps).toBe(30);
    expect(s.bitrateMbps).toBe(50);
    expect(s.encoderPreference).toBe('auto');
    expect(s.quality).toBe('balanced');
    expect(s.hotkeys.toggle).toBe(DEFAULT_SETTINGS.hotkeys.toggle);
    expect(s.hotkeys.replay).toBe('Alt+F10');
    expect(s.autoRecordGames).toEqual(['Game', 'Anderes']);
  });

  it('behält Standardwerte für leere Eingaben', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('rechnet die Qualitätsstufe in die effektive Video-Bitrate ein', () => {
    expect(effectiveVideoBitrate(8, 'balanced')).toBe(8);
    expect(effectiveVideoBitrate(8, 'low')).toBe(4.8);
    expect(effectiveVideoBitrate(8, 'high')).toBe(12);
    expect(effectiveVideoBitrate(50, 'high')).toBe(50);
    expect(effectiveVideoBitrate(2, 'low')).toBe(1.2);
    expect(effectiveVideoBitrate(0, 'balanced')).toBe(2);
  });

  it('erlaubt eigene Pufferzeiten von 5 bis 600 Sekunden', () => {
    expect(normalizeSettings({ bufferSeconds: 5 }).bufferSeconds).toBe(5);
    expect(normalizeSettings({ bufferSeconds: 42.6 }).bufferSeconds).toBe(43);
    expect(normalizeSettings({ bufferSeconds: 1 }).bufferSeconds).toBe(5);
  });
});

describe('Rolling Buffer', () => {
  const chunks = [
    { at: 1000, bytes: 100 },
    { at: 2000, bytes: 100 },
    { at: 3000, bytes: 150 },
    { at: 4000, bytes: 150 },
  ];

  it('wählt nur Chunks im Zeitfenster', () => {
    const slice = selectBufferSlice(chunks, 5000, 3000);
    expect(slice.chunks.map((c) => c.at)).toEqual([2000, 3000, 4000]);
    expect(slice.droppedChunks).toBe(1);
    expect(slice.totalBytes).toBe(400);
    expect(slice.durationMs).toBe(3000);
  });

  it('liefert den letzten Chunk, wenn das Fenster kürzer als das Intervall ist', () => {
    const slice = selectBufferSlice(chunks, 10000, 500);
    expect(slice.chunks.map((c) => c.at)).toEqual([4000]);
    expect(slice.droppedChunks).toBe(3);
  });

  it('verwirft älteste Chunks bei Bytegrenze', () => {
    const slice = selectBufferSlice(chunks, 5000, 10000, 300);
    expect(slice.chunks.map((c) => c.at)).toEqual([3000, 4000]);
    expect(slice.totalBytes).toBe(300);
  });

  it('behandelt leeren Puffer ohne Fehler', () => {
    const slice = selectBufferSlice([], 5000, 3000);
    expect(slice.chunks).toEqual([]);
    expect(slice.totalBytes).toBe(0);
    expect(slice.durationMs).toBe(0);
  });
});

describe('Clip-Metadaten und Dateinamen', () => {
  it('validiert Metadaten', () => {
    expect(validateClipInput({ name: 'Bosskampf', durationMs: 15000, tags: ['fps'], source: 'instant' }).ok).toBe(true);
    expect(validateClipInput(null).ok).toBe(false);
    expect(validateClipInput({ name: '' }).ok).toBe(false);
    expect(validateClipInput({ durationMs: -1 }).ok).toBe(false);
    expect(validateClipInput({ tags: ['x'.repeat(50)] }).ok).toBe(false);
    expect(validateClipInput({ source: 'unbekannt' }).ok).toBe(false);
  });

  it('bereinigt Dateinamen', () => {
    expect(safeClipName('  Boss: Kampf / Runde?  ')).toBe('Boss_ Kampf _ Runde_');
    expect(safeClipName('   ')).toBe('Clip');
    expect(safeClipName('...')).toBe('Clip');
  });

  it('erzeugt sichere Dateinamen mit Endung', () => {
    const name = buildClipFileName('instant', new Date(2026, 11, 28, 14, 5, 9));
    expect(name).toMatch(/^replay_2026-12-28_14-05-09_[a-z0-9]+\.webm$/);
    expect(buildClipFileName('screenshot', new Date(), 'png')).toMatch(/^screenshot_.*\.png$/);
  });
});

describe('Trimmen, Schätzung und Codecs', () => {
  it('prüft Trim-Bereiche', () => {
    expect(validateTrimRange(60, 5, 15)).toEqual({ ok: true, start: 5, end: 15, length: 10 });
    expect(validateTrimRange(60, 15, 5).ok).toBe(false);
    expect(validateTrimRange(60, 59.8, 60).ok).toBe(false);
    expect(validateTrimRange(0, 0, 1).ok).toBe(false);
    expect(validateTrimRange(30, 0, 99).end).toBe(30);
  });

  it('schätzt Größe und Puffergrenze realistisch', () => {
    expect(estimateClipBytes(8, 60, 192)).toBe(61_440_000);
    expect(bufferMaxBytes(8, 30)).toBeGreaterThan(64 * 1024 * 1024);
    expect(formatBytesShort(1024 * 1024)).toContain('MB');
  });

  it('formatiert Zeit', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(75)).toBe('1:15');
    expect(formatClock(3661)).toBe('1:01:01');
  });

  it('wählt MIME-Typen in der gewünschten Reihenfolge', () => {
    expect(mimeCandidates('vp8')[0]).toBe('video/webm;codecs=vp8,opus');
    expect(pickMimeType('auto', (m) => m === 'video/webm;codecs=vp8,opus')).toBe('video/webm;codecs=vp8,opus');
    expect(pickMimeType('vp9', () => false)).toBe('');
    expect(pickMimeType('h264', (m) => m === 'video/webm')).toBe('video/webm');
  });

  it('setzt Auflösungsgrenzen', () => {
    expect(resolutionConstraints('1080p', 60)).toMatchObject({
      width: { ideal: 1920 },
      height: { ideal: 1080, max: 1080 },
      frameRate: { ideal: 60, max: 60 },
    });
    expect(resolutionConstraints('native', 30)).toEqual({ frameRate: { ideal: 30, max: 30 } });
  });
});
