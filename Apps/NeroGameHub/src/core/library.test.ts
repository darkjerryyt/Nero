import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  allTags,
  createManualGame,
  exportLibraryPayload,
  filterAndSortGames,
  formatPlaytime,
  gameInitial,
  mergeGameLibrary,
  normalizeGame,
  normalizeLibrary,
  processNameFromExe,
  validateLibraryImport,
  type GameEntry,
} from './library';

const require = createRequire(import.meta.url);
const scanners = require('../../electron/scanners.cjs') as {
  parseSteamLibraryFolders: (text: string) => string[];
  parseSteamAppManifest: (text: string) => { appId: string | null; name: string; installDir: string; sizeBytes: number | null } | null;
  parseEpicManifest: (text: string | object) => { appId: string | null; name: string; installLocation: string; exePath: string | null; sizeBytes: number | null } | null;
  findGameExe: (dir: string, name: string) => string | null;
  mergeScannedGames: (games: Array<{ id: string; name: string; exePath?: string | null }>) => Array<{ id: string }>;
  scanGames: (deps?: { env?: Record<string, string>; runPowerShellJson?: () => Promise<{ ok: boolean; value?: unknown }> }) => Promise<{
    games: Array<{ id: string; name: string; platform: string; exePath: string | null; installPath: string }>;
    launchers: Array<{ id: string; found: boolean; count: number; note: string }>;
    errors: string[];
  }>;
  pathKey: (p: string) => string;
};

const tmpDirs: string[] = [];
function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(dir);
  return dir;
}
function fakeExe(file: string, bytes = 20 * 1024): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.alloc(bytes, 77));
}

afterAll(() => {
  for (const dir of tmpDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
});

describe('Steam-/Epic-Parser', () => {
  it('liest Bibliothekspfade im neuen und alten VDF-Format', () => {
    const vdf = `"libraryfolders"\n{\n  "0"\n  {\n    "path" "C:\\\\Program Files (x86)\\\\Steam"\n  }\n  "1"\n  {\n    "path" "D:\\\\SteamLibrary"\n  }\n}`;
    expect(scanners.parseSteamLibraryFolders(vdf)).toEqual(['C:\\Program Files (x86)\\Steam', 'D:\\SteamLibrary']);
    expect(scanners.parseSteamLibraryFolders('"libraryfolders"\n{\n "1" "E:\\\\Games"\n "2" "F:\\\\Steam"\n}')).toEqual(['E:\\Games', 'F:\\Steam']);
    expect(scanners.parseSteamLibraryFolders('')).toEqual([]);
  });

  it('liest appmanifest_*.acf vollständig', () => {
    const acf = `"AppState"\n{\n\t"appid"\t\t"440"\n\t"name"\t\t"Team Fortress 2"\n\t"installdir"\t\t"Team Fortress 2"\n\t"SizeOnDisk"\t\t"12345678"\n\t"LastUpdated"\t\t"1700000000"\n}`;
    expect(scanners.parseSteamAppManifest(acf)).toMatchObject({
      appId: '440',
      name: 'Team Fortress 2',
      installDir: 'Team Fortress 2',
      sizeBytes: 12345678,
    });
    expect(scanners.parseSteamAppManifest('"name" "Ohne Ordner"')).toBeNull();
  });

  it('liest Epic-Manifeste und lehnt ungültiges JSON ab', () => {
    const item = JSON.stringify({
      DisplayName: 'Test Spiel',
      InstallLocation: 'D:\\Epic\\TestSpiel',
      LaunchExecutable: 'Binaries\\Win64\\TestSpiel.exe',
      AppName: 'test-app',
      InstallSize: 4096,
    });
    expect(scanners.parseEpicManifest(item)).toEqual({
      appId: 'test-app',
      name: 'Test Spiel',
      installLocation: 'D:\\Epic\\TestSpiel',
      launchExecutable: 'Binaries\\Win64\\TestSpiel.exe',
      exePath: path.join('D:\\Epic\\TestSpiel', 'Binaries\\Win64\\TestSpiel.exe'),
      sizeBytes: 4096,
    });
    expect(scanners.parseEpicManifest('kein json')).toBeNull();
    expect(scanners.parseEpicManifest({ DisplayName: 'Ohne Pfad' })).toBeNull();
  });
});

describe('EXE-Heuristik', () => {
  it('bevorzugt die Spiel-EXE und ignoriert Deinstaller/Redist', () => {
    const dir = tempDir('nero-gh-exe-');
    fakeExe(path.join(dir, 'SpaceGame.exe'), 30 * 1024);
    fakeExe(path.join(dir, 'unins000.exe'), 60 * 1024);
    fakeExe(path.join(dir, '_CommonRedist', 'vcredist_x64.exe'), 60 * 1024);
    fakeExe(path.join(dir, 'CrashReporter.exe'), 40 * 1024);
    expect(scanners.findGameExe(dir, 'Space Game')).toBe(path.join(dir, 'SpaceGame.exe'));
  });

  it('findet die Shipping-EXE in einem Unterordner', () => {
    const dir = tempDir('nero-gh-exe2-');
    fakeExe(path.join(dir, 'Binaries', 'Win64', 'MyGame-Win64-Shipping.exe'), 50 * 1024);
    fakeExe(path.join(dir, 'Launcher.exe'), 20 * 1024);
    expect(scanners.findGameExe(dir, 'MyGame')).toBe(path.join(dir, 'Binaries', 'Win64', 'MyGame-Win64-Shipping.exe'));
  });

  it('gibt null zurück, wenn nur Hilfsprogramme vorhanden sind', () => {
    const dir = tempDir('nero-gh-exe3-');
    fakeExe(path.join(dir, 'unins000.exe'), 50 * 1024);
    fakeExe(path.join(dir, 'setup.exe'), 50 * 1024);
    expect(scanners.findGameExe(dir, 'Test')).toBeNull();
    expect(scanners.findGameExe(path.join(dir, 'gibt-es-nicht'), 'Test')).toBeNull();
  });

  it('entfernt doppelte EXE-Pfade in der Scan-Liste', () => {
    const merged = scanners.mergeScannedGames([
      { id: 'a', name: 'B', exePath: 'C:\\Games\\B\\b.exe' },
      { id: 'b', name: 'B2', exePath: 'c:/games/b/B.EXE' },
      { id: 'c', name: 'A', exePath: 'C:\\Games\\A\\a.exe' },
    ]);
    expect(merged.map((g) => g.id)).toEqual(['c', 'a']);
  });
});

describe('Gesamtscan mit Testdaten', () => {
  it('erkennt Steam- und Epic-Spiele aus lokalen Manifesten', async () => {
    const root = tempDir('nero-gh-scan-');
    const steam = path.join(root, 'Steam');
    const lib = path.join(root, 'SteamLibrary');
    fakeExe(path.join(lib, 'steamapps', 'common', 'Test Game', 'TestGame.exe'));
    fs.mkdirSync(path.join(lib, 'steamapps'), { recursive: true });
    fs.writeFileSync(
      path.join(lib, 'steamapps', 'appmanifest_999.acf'),
      `"AppState"\n{\n "appid" "999"\n "name" "Test Game"\n "installdir" "Test Game"\n "SizeOnDisk" "20480"\n}`,
    );
    fs.mkdirSync(path.join(steam, 'steamapps'), { recursive: true });
    fs.writeFileSync(path.join(steam, 'steamapps', 'libraryfolders.vdf'), `"libraryfolders" { "0" { "path" "${lib.replace(/\\/g, '\\\\')}" } }`);
    fs.writeFileSync(path.join(steam, 'steamapps', 'appmanifest_1.acf'), `"AppState"\n{\n "appid" "1"\n "name" "Manifest Ohne Ordner"\n "installdir" "Fehlt"\n}`);

    const programData = path.join(root, 'ProgramData');
    const epicDir = path.join(programData, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
    const epicGame = path.join(root, 'EpicGames', 'EpicSample');
    fakeExe(path.join(epicGame, 'EpicSample.exe'));
    fs.mkdirSync(epicDir, { recursive: true });
    fs.writeFileSync(
      path.join(epicDir, 'sample.item'),
      JSON.stringify({ DisplayName: 'Epic Sample', InstallLocation: epicGame, LaunchExecutable: 'EpicSample.exe', AppName: 'epic-sample', InstallSize: 20480 }),
    );

    const res = await scanners.scanGames({
      env: {
        ProgramData: programData,
        'ProgramFiles(x86)': path.join(root, 'none'),
        ProgramFiles: path.join(root, 'none'),
        SystemDrive: 'C:',
      },
      runPowerShellJson: async () => ({ ok: true, value: { steam: [{ path: steam }], gog: [], ubisoft: [], ea: [], bnet: [] } }),
    });
    expect(res.games.some((g) => g.platform === 'steam' && g.name === 'Test Game' && g.exePath?.endsWith('TestGame.exe'))).toBe(true);
    expect(res.games.some((g) => g.platform === 'epic' && g.name === 'Epic Sample' && g.exePath?.endsWith('EpicSample.exe'))).toBe(true);
    const steamInfo = res.launchers.find((l) => l.id === 'steam');
    expect(steamInfo?.found).toBe(true);
    expect(steamInfo?.count ?? 0).toBeGreaterThanOrEqual(2);
    expect(res.launchers.find((l) => l.id === 'epic')?.count ?? 0).toBeGreaterThanOrEqual(1);
    // Der Scan verändert keine Dateien.
    expect(fs.existsSync(path.join(lib, 'steamapps', 'common', 'Test Game', 'TestGame.exe'))).toBe(true);
    expect(fs.existsSync(path.join(epicDir, 'sample.item'))).toBe(true);
  });
});

describe('Bibliothekslogik', () => {
  const baseGame = (): GameEntry => ({
    id: 'steam-10',
    name: 'Alpha Spiel',
    platform: 'steam',
    appId: '10',
    installPath: 'C:\\Games\\Alpha',
    exePath: 'C:\\Games\\Alpha\\Alpha.exe',
    launchArgs: '',
    sizeBytes: 1000,
    source: 'steam',
    favorite: false,
    tags: [],
    notes: '',
    coverDataUrl: '',
    profileName: '',
    lastPlayedAt: null,
    playSeconds: 0,
    addedAt: 100,
    scannedAt: null,
  });

  it('normalisiert Einträge und verwirft leere/ungültige', () => {
    expect(normalizeGame({ name: '', exePath: 'C:\\x.exe' })).toBeNull();
    expect(normalizeGame({ name: 'X' })).toBeNull();
    const g = normalizeGame({ name: ' X ', platform: 'unbekannt', exePath: 'C:/Games/X/x.exe', tags: [' Action ', 'action', ''], playSeconds: -5 });
    expect(g).toMatchObject({ name: 'X', platform: 'manual', exePath: 'C:\\Games\\X\\x.exe', tags: ['Action'], playSeconds: 0 });
    expect(normalizeLibrary([null, { name: 'A', exePath: 'C:\\a.exe' }, { name: 'A2', exePath: 'c:/A.EXE' }])).toHaveLength(1);
  });

  it('führt Scan-Ergebnisse zusammen und erhält eigene Metadaten', () => {
    const existing: GameEntry[] = [
      { ...baseGame(), favorite: true, tags: ['Favorit'], notes: 'Meine Notiz', playSeconds: 3600, lastPlayedAt: 555, launchArgs: '-windowed', coverDataUrl: 'data:image/png;base64,AAAA' },
    ];
    const res = mergeGameLibrary(existing, [
      { name: 'Alpha Spiel', platform: 'steam', appId: '10', installPath: 'C:\\Games\\Alpha', exePath: 'C:\\Games\\Alpha\\Alpha.exe', sizeBytes: 2000 },
      { name: 'Beta', platform: 'gog', installPath: 'D:\\Games\\Beta', exePath: 'D:\\Games\\Beta\\Beta.exe', sizeBytes: 5000 },
      { name: 'Gamma', platform: 'manual', exePath: 'E:\\Gamma\\gamma.exe' },
    ], 999);
    expect(res.added).toBe(2);
    expect(res.updated).toBe(1);
    const alpha = res.games.find((g) => g.name === 'Alpha Spiel')!;
    expect(alpha).toMatchObject({ favorite: true, tags: ['Favorit'], notes: 'Meine Notiz', playSeconds: 3600, lastPlayedAt: 555, launchArgs: '-windowed', sizeBytes: 2000, scannedAt: 999 });
    expect(alpha.coverDataUrl).toBe('data:image/png;base64,AAAA');
  });

  it('führt doppelte Scan-Ergebnisse über Installationspfad zusammen', () => {
    const res = mergeGameLibrary([], [
      { name: 'Spiel', platform: 'steam', installPath: 'C:\\Games\\Spiel', exePath: 'C:\\Games\\Spiel\\a.exe' },
      { name: 'Spiel', platform: 'steam', appId: '2', installPath: 'C:\\Games\\Spiel', exePath: 'C:\\Games\\Spiel\\b.exe' },
    ]);
    expect(res.games).toHaveLength(1);
    expect(res.added).toBe(1);
    expect(res.games[0].exePath).toBe('C:\\Games\\Spiel\\b.exe');
  });

  it('filtert nach Suche, Plattform, Favorit, Tag und sortiert', () => {
    const games: GameEntry[] = [
      { ...baseGame(), id: 'a', name: 'Zelda', platform: 'manual', favorite: true, tags: ['Action'], sizeBytes: 50, playSeconds: 60, lastPlayedAt: 10, installPath: 'C:\\Games\\Zelda', exePath: 'C:\\Games\\Zelda\\z.exe' },
      { ...baseGame(), id: 'b', name: 'Alpha', platform: 'steam', sizeBytes: 500, playSeconds: 600, lastPlayedAt: 30, installPath: 'C:\\Games\\Alpha', exePath: 'C:\\Games\\Alpha\\a.exe' },
      { ...baseGame(), id: 'c', name: 'Mario', platform: 'gog', tags: ['Jump'], sizeBytes: 100, playSeconds: 0, lastPlayedAt: null, installPath: 'C:\\Games\\Mario', exePath: 'C:\\Games\\Mario\\m.exe' },
    ];
    expect(filterAndSortGames(games, { query: 'alp' }).map((g) => g.id)).toEqual(['b']);
    expect(filterAndSortGames(games, { platform: 'gog' }).map((g) => g.id)).toEqual(['c']);
    expect(filterAndSortGames(games, { favoriteOnly: true }).map((g) => g.id)).toEqual(['a']);
    expect(filterAndSortGames(games, { tag: 'action' }).map((g) => g.id)).toEqual(['a']);
    expect(filterAndSortGames(games, { sort: 'name' }).map((g) => g.id)).toEqual(['b', 'c', 'a']);
    expect(filterAndSortGames(games, { sort: 'size' }).map((g) => g.id)).toEqual(['b', 'c', 'a']);
    expect(filterAndSortGames(games, { sort: 'playtime' }).map((g) => g.id)).toEqual(['b', 'a', 'c']);
    expect(filterAndSortGames(games, { sort: 'recent' }).map((g) => g.id)).toEqual(['b', 'a', 'c']);
    expect(allTags(games)).toEqual(['Action', 'Jump']);
  });

  it('validiert Export/Import und erstellt manuelle Einträge', () => {
    const exe = 'D:\\Spiele\\Mein Spiel\\mein-spiel.exe';
    const manual = createManualGame({ name: 'Mein Spiel', exePath: exe, tags: ['Indie'] })!;
    expect(manual).toMatchObject({ name: 'Mein Spiel', platform: 'manual', installPath: 'D:\\Spiele\\Mein Spiel', exePath: exe, tags: ['Indie'] });
    expect(createManualGame({ name: '', exePath: exe })).toBeNull();
    expect(createManualGame({ name: 'X', exePath: '' })).toBeNull();
    const payload = exportLibraryPayload([{ ...baseGame(), coverDataUrl: 'data:image/png;base64,AAAA' }]);
    expect(payload.schema).toBe('nero-gamehub-library-1');
    expect(payload.games[0].coverDataUrl).toBe('');
    expect(validateLibraryImport(payload)).toHaveLength(1);
    expect(validateLibraryImport([{ name: 'A', exePath: 'C:\\a.exe' }])).toHaveLength(1);
    expect(() => validateLibraryImport({ foo: 1 })).toThrow();
  });

  it('liefert Hilfsfunktionen für Namen, Prozesse und Spielzeit', () => {
    expect(processNameFromExe('C:\\Games\\Test Game\\TestGame.EXE')).toBe('testgame');
    expect(processNameFromExe('')).toBe('');
    expect(gameInitial('Half-Life 2')).toBe('HL');
    expect(gameInitial('Portal')).toBe('PO');
    expect(gameInitial('   ')).toBe('?');
    expect(formatPlaytime(0, 'de')).toContain('nicht');
    expect(formatPlaytime(45, 'de')).toBe('< 1 Min.');
    expect(formatPlaytime(125, 'de')).toBe('2 Min.');
    expect(formatPlaytime(3720, 'de')).toBe('1 Std. 2 Min.');
    expect(formatPlaytime(3720, 'en')).toBe('1 h 2 min');
  });
});
