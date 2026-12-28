// @vitest-environment node
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const scan = require('../electron/scan.cjs') as {
  classifyCandidate: (info: { path: string; size?: number; mtimeMs?: number; oldDays?: number }) =>
    | { category: string; reason: string; safe: boolean }
    | null;
  isProtectedPath: (p: string) => boolean;
  isUnderRoot: (p: string, root: string) => boolean;
  matchesExclusion: (p: string, ex: string[]) => boolean;
  previewDelete: (
    paths: string[],
    allowed: Set<string> | string[],
    roots: string[],
  ) => { path: string; size: number; allowed: boolean; reason: string }[];
  normalizePath: (p: string) => string;
  scanTree: (
    root: string,
    opts?: Record<string, unknown>,
    onProgress?: (p: Record<string, unknown>) => void,
  ) => Promise<{
    root: string;
    scannedFiles: number;
    scannedBytes: number;
    topFolders: { name: string; bytes: number; files: number }[];
    largestFiles: { path: string; size: number }[];
    candidates: { path: string; size: number; category: string; reason: string; safe: boolean }[];
    categories: Record<string, { count: number; bytes: number }>;
    truncated: boolean;
    cancelled: boolean;
    durationMs: number;
    errors: string[];
  }>;
  candidatesToCsv: (candidates: unknown[], lang: string) => string;
  categoryLabel: (cat: string, lang: string) => string;
};

let tmpRoot = '';
let sampleFiles: Record<string, string> = {};

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nerostorage-test-'));
  const mk = (rel: string, content: string, mtime?: Date) => {
    const full = path.join(tmpRoot, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
    if (mtime) fs.utimesSync(full, mtime, mtime);
    sampleFiles[rel] = full;
  };
  const old = new Date(Date.now() - 120 * 86400000);
  const fresh = new Date();
  mk('Games/Alpha/level1.pak', 'a'.repeat(4096), fresh);
  mk('Games/Beta/data.bin', 'b'.repeat(2048), fresh);
  mk('Downloads/setup-old.exe', 'x'.repeat(1024), old);
  mk('Downloads/setup-new.exe', 'y'.repeat(1024), fresh);
  mk('Downloads/game.part', 'part', fresh);
  mk('Docs/report.tmp', 'tmp', fresh);
  mk('Docs/app.log', 'log', fresh);
  mk('Docs/important.docx', 'doc', fresh);
  mk('AppData/Local/D3DSCache/cache.bin', 'shader', fresh);
  mk('AppData/Local/Steam/appcache/cache.dat', 'cache', fresh);
  mk('empty/.keep', 'k', fresh);
});

afterAll(() => {
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
});

describe('NeroStorage Klassifizierung', () => {
  it('erkennt temporäre Dateien, Protokolle und Downloadreste', () => {
    expect(scan.classifyCandidate({ path: 'C:\\Temp\\x.tmp', size: 10 })).toMatchObject({ category: 'temp', safe: true });
    expect(scan.classifyCandidate({ path: 'C:\\Temp\\x.TEMP', size: 10 })).toMatchObject({ category: 'temp' });
    expect(scan.classifyCandidate({ path: 'C:\\Temp\\x.log', size: 10 })).toMatchObject({ category: 'logs' });
    expect(scan.classifyCandidate({ path: 'C:\\Users\\a\\Downloads\\x.crdownload', size: 10 })).toMatchObject({ category: 'downloads' });
    expect(scan.classifyCandidate({ path: 'C:\\Users\\a\\Downloads\\x.part', size: 10 })).toMatchObject({ category: 'downloads' });
  });

  it('stuft alte Installer nur in Download-/Setup-Kontexten als Kandidaten ein', () => {
    const old = Date.now() - 60 * 86400000;
    expect(scan.classifyCandidate({ path: 'C:\\Users\\a\\Downloads\\setup.exe', size: 10, mtimeMs: old, oldDays: 30 })).toMatchObject({
      category: 'installers',
    });
    expect(scan.classifyCandidate({ path: 'C:\\Users\\a\\Downloads\\setup.exe', size: 10, mtimeMs: Date.now(), oldDays: 30 })).toBeNull();
    expect(scan.classifyCandidate({ path: 'C:\\Program Files\\Game\\game.exe', size: 10, mtimeMs: old, oldDays: 30 })).toBeNull();
  });

  it('erkennt Shader-Caches und Cache-Ordner, aber keine Ausführungsdateien darin', () => {
    expect(scan.classifyCandidate({ path: 'C:\\Users\\a\\AppData\\Local\\D3DSCache\\abc.bin', size: 5 })).toMatchObject({
      category: 'shader-cache',
    });
    expect(scan.classifyCandidate({ path: 'C:\\Users\\a\\AppData\\Local\\Steam\\appcache\\data_0', size: 5 })).toMatchObject({
      category: 'cache',
    });
    expect(scan.classifyCandidate({ path: 'C:\\Users\\a\\AppData\\Local\\D3DSCache\\tool.exe', size: 5 })).toBeNull();
  });

  it('schützt Systempfade und lässt normale Dateien zu', () => {
    expect(scan.isProtectedPath('C:\\Windows\\System32\\ntdll.dll')).toBe(true);
    expect(scan.isProtectedPath('C:\\$Recycle.Bin\\S-1-5\\file')).toBe(true);
    expect(scan.isProtectedPath('C:\\System Volume Information\\x')).toBe(true);
    expect(scan.isProtectedPath('C:\\ProgramData\\Microsoft\\Windows\\x.log')).toBe(true);
    expect(scan.isProtectedPath('C:\\Users\\a\\Documents\\save.tmp')).toBe(false);
  });

  it('schützt Spielstände und typische Konfigurationsordner vor Bereinigung', () => {
    expect(scan.isProtectedPath('C:\\Users\\a\\Saved Games\\Game\\slot.tmp')).toBe(true);
    expect(scan.isProtectedPath('C:\\Users\\a\\Documents\\My Games\\Game\\Config\\x.bak')).toBe(true);
    expect(scan.isProtectedPath('C:\\Users\\a\\AppData\\Local\\Game\\Saved\\SaveGames\\slot.old')).toBe(true);
    expect(scan.isProtectedPath('C:\\Users\\a\\AppData\\Roaming\\Game\\config\\settings.tmp')).toBe(true);
    expect(scan.classifyCandidate({ path: 'C:\\Users\\a\\Saved Games\\Game\\slot.tmp', size: 10 })).toBeNull();
    expect(scan.classifyCandidate({ path: 'C:\\Users\\a\\Documents\\My Games\\Game\\Config\\x.bak', size: 10 })).toBeNull();
    expect(scan.classifyCandidate({ path: 'C:\\Users\\a\\AppData\\Local\\Game\\Saved\\Config\\x.tmp', size: 10 })).toBeNull();
  });

  it('erkennt Wurzelgrenzen und Ausschlüsse', () => {
    expect(scan.isUnderRoot('C:\\Users\\a\\Downloads\\x.part', 'C:\\Users\\a')).toBe(true);
    expect(scan.isUnderRoot('C:\\Users\\ab\\x.part', 'C:\\Users\\a')).toBe(false);
    expect(scan.matchesExclusion('C:\\Users\\a\\Steam\\appcache\\x', ['C:\\Users\\a\\Steam'])).toBe(true);
    expect(scan.matchesExclusion('C:\\Users\\a\\Steam\\x', ['steam'])).toBe(true);
    expect(scan.matchesExclusion('C:\\Users\\a\\Game\\x', ['steam'])).toBe(false);
  });

  it('liefert Kategorie-Labels und CSV mit Kopfzeile', () => {
    expect(scan.categoryLabel('temp', 'de')).toBe('Temporär');
    expect(scan.categoryLabel('temp', 'en')).toBe('Temporary');
    const csv = scan.candidatesToCsv([{ path: 'C:\\a;b\\x.tmp', size: 12, category: 'temp', reason: 'ext:.tmp', safe: true }], 'de');
    expect(csv).toContain('path;sizeBytes');
    expect(csv).toContain('"C:\\a;b\\x.tmp"');
  });
});

describe('NeroStorage Scan', () => {
  it('scannt einen Ordner, liefert echte Größen und verändert keine Dateien', async () => {
    const before = Object.fromEntries(Object.entries(sampleFiles).map(([k, p]) => [k, fs.statSync(p).size]));
    const progress: Record<string, unknown>[] = [];
    const res = await scan.scanTree(tmpRoot, { oldDays: 30, minLargeBytes: 1024, maxEntries: 10000 });
    expect(res.errors).toEqual([]);
    expect(res.scannedFiles).toBe(Object.keys(sampleFiles).length);
    expect(res.scannedBytes).toBe(Object.values(before).reduce((a, b) => a + b, 0));
    const games = res.topFolders.find((f) => f.name === 'Games');
    expect(games?.bytes).toBe(4096 + 2048);
    expect(res.largestFiles[0].size).toBe(4096);
    const cats = res.candidates.map((c) => c.category);
    expect(cats).toContain('temp');
    expect(cats).toContain('logs');
    expect(cats).toContain('downloads');
    expect(cats).toContain('installers');
    expect(cats).toContain('shader-cache');
    expect(cats).toContain('cache');
    expect(res.candidates.some((c) => c.path.endsWith('important.docx'))).toBe(false);
    expect(res.candidates.some((c) => c.path.endsWith('setup-new.exe'))).toBe(false);
    expect(res.categories.temp.count).toBeGreaterThanOrEqual(1);
    for (const [k, p] of Object.entries(sampleFiles)) {
      expect(fs.existsSync(p), k).toBe(true);
      expect(fs.statSync(p).size, k).toBe((before as Record<string, number>)[k]);
    }
    expect(progress.length).toBeGreaterThanOrEqual(0);
  });

  it('respektiert Ausschlüsse und Kappung', async () => {
    const res = await scan.scanTree(tmpRoot, { exclusions: ['Games', 'Docs'], minLargeBytes: 10, maxEntries: 10000 });
    expect(res.topFolders.some((f) => f.name === 'Games')).toBe(false);
    expect(res.topFolders.some((f) => f.name === 'Docs')).toBe(false);
    expect(res.candidates.some((c) => c.path.includes('report.tmp'))).toBe(false);
    const capped = await scan.scanTree(tmpRoot, { maxEntries: 3, minLargeBytes: 10, timeLimitMs: 5000 });
    expect(capped.truncated).toBe(true);
  });

  it('bricht bei Abbruch sauber ab', async () => {
    let calls = 0;
    const res = await scan.scanTree(tmpRoot, {
      maxEntries: 10000,
      timeLimitMs: 5000,
      shouldCancel: () => {
        calls++;
        return calls > 1;
      },
    });
    expect(res.cancelled).toBe(true);
    expect(res.truncated).toBe(true);
  });

  it('validiert Löschvorschau streng: nur Allowlist, Wurzel, keine Systempfade', () => {
    const candidate = sampleFiles['Docs/report.tmp'];
    const other = sampleFiles['Docs/important.docx'];
    const allowed = new Set([scan.normalizePath(candidate), 'c:\\windows\\system32\\evil.dll']);
    const items = scan.previewDelete([candidate, other, 'C:\\Windows\\System32\\evil.dll'], allowed, [tmpRoot]);
    expect(items[0]).toMatchObject({ allowed: true, reason: 'ok', size: 3 });
    expect(items[1]).toMatchObject({ allowed: false, reason: 'not-in-allowlist' });
    expect(items[2]).toMatchObject({ allowed: false, reason: 'protected' });
    const notAllowed = scan.previewDelete(['C:\\Users\\nope\\x.tmp'], allowed, [tmpRoot]);
    expect(notAllowed[0].allowed).toBe(false);
    const outside = scan.previewDelete([candidate], new Set([scan.normalizePath(candidate)]), ['C:\\Other']);
    expect(outside[0]).toMatchObject({ allowed: false, reason: 'outside-roots' });
    // Vorschau darf nichts verändern
    expect(fs.existsSync(candidate)).toBe(true);
    expect(fs.statSync(candidate).size).toBe(3);
  });

  it('behandelt fehlende Wurzeln und Dateien als Fehler', async () => {
    const missing = await scan.scanTree(path.join(tmpRoot, 'gibt-es-nicht'));
    expect(missing.errors.length).toBeGreaterThan(0);
    expect(missing.scannedFiles).toBe(0);
    const fileAsRoot = await scan.scanTree(sampleFiles['Docs/app.log']);
    expect(fileAsRoot.errors[0]).toContain('kein Ordner');
  });

  it('erkennt Symlinks nicht als Dateien (kein Folgen)', async () => {
    const linkDir = path.join(tmpRoot, 'linktest');
    fs.mkdirSync(linkDir, { recursive: true });
    const target = path.join(linkDir, 'target.tmp');
    fs.writeFileSync(target, 't');
    const link = path.join(linkDir, 'link.tmp');
    try {
      fs.symlinkSync(target, link);
    } catch {
      return;
    }
    const res = await scan.scanTree(linkDir, { minLargeBytes: 10 });
    expect(res.scannedFiles).toBe(1);
    expect(res.candidates.some((c) => c.path.endsWith('target.tmp'))).toBe(true);
    expect(res.candidates.some((c) => c.path.endsWith('link.tmp'))).toBe(false);
  });
});
