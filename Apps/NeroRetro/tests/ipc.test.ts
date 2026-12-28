import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { zipSync, strToU8 } from 'fflate';

const require = createRequire(import.meta.url);

let tmp: string;
let call: (name: string, payload?: unknown) => Promise<any>;
let handlers: Map<string, (ev: unknown, payload: unknown) => unknown>;

function buildDosMZ(extra: string[] = []): Buffer {
  const buf = Buffer.alloc(0x200);
  buf.write('MZ', 0, 'latin1');
  buf.writeUInt32LE(0, 0x3c);
  let off = 0x80;
  for (const s of extra) {
    buf.write(s, off, 'latin1');
    off += s.length + 2;
  }
  return buf;
}

function workDirOf(gameId: string): string {
  return path.join(tmp, 'appdata', 'NeroRetro', 'games', gameId, 'files');
}

function sha(file: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function makeGameFolder(name: string, exe: string, exeBuf: Buffer, extraFiles: Record<string, string> = {}): string {
  const dir = path.join(tmp, 'sources', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, exe), exeBuf);
  for (const [rel, content] of Object.entries(extraFiles)) {
    const p = path.join(dir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  }
  return dir;
}

async function importGame(sourcePath: string, overrides: Record<string, unknown> = {}): Promise<any> {
  const analysis = await call('analyze-import', { paths: [sourcePath] });
  expect(analysis.ok).toBe(true);
  expect(analysis.drafts).toHaveLength(1);
  const det = analysis.drafts[0].detection;
  const platform = overrides.platform || (det.platform !== 'unknown' ? det.platform : 'dos');
  return call('confirm-import', {
    draft: {
      sourcePath,
      platform,
      name: overrides.name || analysis.drafts[0].suggestedName,
      ...overrides,
    },
  });
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'neroretro-ipc-'));
  // Eigene Datenwurzel für jeden Test: keine Berührung echter Nutzerdaten.
  const dataDir = path.join(tmp, 'appdata');
  fs.mkdirSync(dataDir, { recursive: true });
  handlers = new Map();
  delete require.cache[require.resolve('../electron/ipc.cjs')];
  const ipc = require('../electron/ipc.cjs');
  ipc.register({
    ipcMain: { handle: (ch: string, fn: (ev: unknown, payload: unknown) => unknown) => handlers.set(ch, fn) },
    app: { getVersion: () => '1.0.0', getPath: () => dataDir },
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    shell: { openPath: async () => '', showItemInFolder: () => undefined },
    dataDir: () => dataDir,
    mainWindowRef: () => null,
  });
  call = async (name: string, payload?: unknown) => {
    const fn = handlers.get(`nero:retro:${name}`);
    if (!fn) throw new Error(`Handler fehlt: ${name}`);
    return fn(null, payload);
  };
});

afterEach(() => {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
});

describe('Import, Analyse und Bibliothek (IPC)', () => {
  it('analysiert und importiert einen Spielordner als Arbeitskopie, Original bleibt unverändert', async () => {
    const src = makeGameFolder('MyOldGame', 'GAME.EXE', buildDosMZ(['MS-DOS', 'Sound Blaster 16']), {
      'SAVES/slot1.sav': 'ORIGINAL STATE',
      'README.TXT': 'MS-DOS game. Please insert the CD-ROM if asked.',
    });
    const before = sha(path.join(src, 'GAME.EXE'));
    const analysis = await call('analyze-import', { paths: [src] });
    const draft = analysis.drafts[0];
    expect(draft.sourceType).toBe('folder');
    expect(draft.detection.platform).toBe('dos');
    expect(draft.detection.needsConfirmation).toBe(false);
    expect(draft.detection.executable).toBe('GAME.EXE');
    expect(draft.suggestedProfile.emulator).toBe('dosbox-staging');
    expect(draft.duplicateGameId).toBeNull();

    const res = await call('confirm-import', {
      draft: { sourcePath: src, name: 'Mein altes Spiel', platform: 'dos', year: '1993', categories: 'Klassiker, Adventure', description: 'Ein Testspiel.' },
    });
    expect(res.ok).toBe(true);
    const game = res.game;
    expect(game.name).toBe('Mein altes Spiel');
    expect(game.platform).toBe('dos');
    expect(game.year).toBe(1993);
    expect(game.categories).toEqual(['Klassiker', 'Adventure']);
    expect(game.executable).toBe('GAME.EXE');
    expect(game.profiles).toHaveLength(1);
    expect(game.profiles[0].platform).toBe('dos');
    expect(game.profiles[0].emulator).toBe('dosbox-staging');
    expect(game.workDir).toBe(`games/${game.id}/files`);
    const actualWorkDir = workDirOf(game.id);
    expect(fs.existsSync(path.join(actualWorkDir, 'GAME.EXE'))).toBe(true);
    expect(fs.readFileSync(path.join(actualWorkDir, 'GAME.EXE')).equals(fs.readFileSync(path.join(src, 'GAME.EXE')))).toBe(true);
    expect(fs.existsSync(path.join(src, 'GAME.EXE'))).toBe(true);
    expect(sha(path.join(src, 'GAME.EXE'))).toBe(before);
    expect(game.detection.copyProtection.length).toBeGreaterThan(0);

    // Doppelter Import wird abgelehnt
    const dup = await call('confirm-import', { draft: { sourcePath: src, platform: 'dos', name: 'Nochmal' } });
    expect(dup.ok).toBe(false);
    expect(dup.code).toBe('DUPLICATE');

    const lib = await call('library-get');
    expect(lib.ok).toBe(true);
    expect(lib.library.games).toHaveLength(1);
    expect(lib.root).toBe(path.join(tmp, 'appdata', 'NeroRetro'));
    // Zustandsdatei für den Launcher wurde geschrieben
    const stateFile = path.join(tmp, 'appdata', 'gaming', 'state', 'neroretro.json');
    expect(fs.existsSync(stateFile)).toBe(true);
    expect(JSON.parse(fs.readFileSync(stateFile, 'utf8')).libraryCount).toBe(1);
  });

  it('verlangt bei unklarer Datei eine ausdrückliche Plattformbestätigung', async () => {
    const file = path.join(tmp, 'sources', 'unbekannt.dat');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'Irgendeine Datei ohne erkennbare Plattform');
    const analysis = await call('analyze-import', { paths: [file] });
    expect(analysis.drafts[0].detection.platform).toBe('unknown');
    expect(analysis.drafts[0].detection.needsConfirmation).toBe(true);

    const rejected = await call('confirm-import', { draft: { sourcePath: file, name: 'Rätsel' } });
    expect(rejected.ok).toBe(false);
    expect(rejected.code).toBe('CONFIRMATION_REQUIRED');

    const accepted = await call('confirm-import', { draft: { sourcePath: file, name: 'Rätsel', platform: 'win98' } });
    expect(accepted.ok).toBe(true);
    expect(accepted.game.platform).toBe('win98');
    expect(accepted.game.profiles[0].emulator).toBe('86box');
    expect(fs.existsSync(path.join(workDirOf(accepted.game.id), 'unbekannt.dat'))).toBe(true);
  });

  it('importiert ZIP-Archive, APK-Dateien und ISO-Abbilder', async () => {
    const zipPath = path.join(tmp, 'sources', 'dosgame.zip');
    fs.mkdirSync(path.dirname(zipPath), { recursive: true });
    const zipBuf = zipSync({
      'GAME/GAME.EXE': [buildDosMZ(['MS-DOS']), { level: 6 }],
      'GAME/README.TXT': strToU8('MS-DOS'),
    });
    fs.writeFileSync(zipPath, zipBuf);
    const zipRes = await importGame(zipPath, { name: 'ZIP-Spiel', platform: 'dos' });
    expect(zipRes.ok).toBe(true);
    expect(zipRes.game.sourceType).toBe('archive');
    expect(zipRes.game.executable).toBe('GAME/GAME.EXE');
    expect(fs.existsSync(path.join(workDirOf(zipRes.game.id), 'GAME', 'GAME.EXE'))).toBe(true);
    expect(fs.existsSync(zipPath)).toBe(true);

    const apkPath = path.join(tmp, 'sources', 'mobile.apk');
    fs.writeFileSync(apkPath, zipSync({
      'AndroidManifest.xml': strToU8('kein binaeres manifest'),
      'lib/x86_64/libgame.so': strToU8('ELF'),
      'classes.dex': strToU8('dex\n035\0'),
    }));
    const apkRes = await importGame(apkPath, { name: 'Handyspiel', platform: 'android' });
    expect(apkRes.ok).toBe(true);
    expect(apkRes.game.platform).toBe('android');
    expect(apkRes.game.apkPath).toBeTruthy();
    expect(fs.existsSync(apkRes.game.apkPath)).toBe(true);
    expect(apkRes.game.profiles[0].emulator).toBe('android-emulator');
    expect(apkRes.game.profiles[0].inputMode).toBe('touch');

    // ISO mit DOS-Inhalt
    const iso = Buffer.alloc(32 * 2048);
    const pvd = 16 * 2048;
    iso[pvd] = 1;
    iso.write('CD001', pvd + 1, 'latin1');
    iso.write('MSDOS GAME', pvd + 40, 'latin1');
    const rootRec = pvd + 156;
    iso[rootRec] = 34;
    iso.writeUInt32LE(20, rootRec + 2);
    iso.writeUInt32LE(2048, rootRec + 10);
    iso[rootRec + 25] = 2;
    iso[rootRec + 32] = 1;
    const put = (offset: number, name: string, lba: number, size: number) => {
      const base = 20 * 2048 + offset;
      const rec = 34 + name.length;
      const len = rec % 2 ? rec + 1 : rec;
      iso[base] = len;
      iso.writeUInt32LE(lba, base + 2);
      iso.writeUInt32LE(size, base + 10);
      iso[base + 25] = 0;
      iso[base + 32] = name.length;
      iso.write(name, base + 33, 'latin1');
      return offset + len;
    };
    let off = 0;
    off = put(off, '\u0000', 20, 2048);
    off = put(off, '\u0001', 20, 2048);
    put(off, 'DOS4GW.EXE;1', 21, 100);
    const isoPath = path.join(tmp, 'sources', 'disc.iso');
    fs.writeFileSync(isoPath, iso);
    const isoRes = await importGame(isoPath, { name: 'CD-Spiel', platform: 'dos' });
    expect(isoRes.ok).toBe(true);
    expect(isoRes.game.sourceType).toBe('image');
    const managedIso = path.join(workDirOf(isoRes.game.id), 'cd', 'disc.iso');
    expect(isoRes.game.profiles[0].cdImage).toBe(managedIso);
    expect(fs.existsSync(managedIso)).toBe(true);
    expect(fs.existsSync(isoPath)).toBe(true);
    expect(isoRes.game.executable).toBe('');
    expect(isoRes.game.warnings.join(' ')).toMatch(/Kopie/);
    // Reines Abbild ohne Startdatei darf nicht als startbar gelten
    expect(isoRes.game.profiles[0].cdImage).not.toBe(isoPath);
  });

  it('lehnt nicht unterstützte Konsolen-ROMs ehrlich ab', async () => {
    const rom = path.join(tmp, 'sources', 'console.nes');
    fs.mkdirSync(path.dirname(rom), { recursive: true });
    fs.writeFileSync(rom, Buffer.from('NES\x1a'));
    const analysis = await call('analyze-import', { paths: [rom] });
    expect(analysis.ok).toBe(true);
    expect(analysis.drafts[0].detection.unsupported).toBe(true);
    expect(analysis.drafts[0].detection.unsupportedLabel).toMatch(/Nintendo/);
    const res = await call('confirm-import', { draft: { sourcePath: rom, platform: 'dos', name: 'Konsole' } });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('UNSUPPORTED_PLATFORM');
    const lib = await call('library-get');
    expect(lib.library.games.some((g: any) => g.name === 'Konsole')).toBe(false);
  });

  it('lehnt Startdatei-Ausbrüche beim Import ab und übernimmt nur Dateien im Arbeitsordner', async () => {
    const src = makeGameFolder('SafeGame', 'GAME.EXE', buildDosMZ(['MS-DOS']));
    const analysis = await call('analyze-import', { paths: [src] });
    const res = await call('confirm-import', {
      draft: { sourcePath: src, platform: 'dos', name: 'SafeGame', executable: '../../Windows/System32/cmd.exe' },
    });
    expect(res.ok).toBe(true);
    expect(res.game.executable).toBe('GAME.EXE');
  });
});

describe('Systemprofile (IPC)', () => {
  it('speichert, sichert, dupliziert, setzt zurück, stellt wieder her, erstellt Alternativen und löscht', async () => {
    const src = makeGameFolder('ProfileGame', 'GAME.EXE', buildDosMZ(['MS-DOS']));
    const imported = await importGame(src, { name: 'Profilspiel', platform: 'dos' });
    const gameId = imported.game.id;
    const baseId = imported.game.profiles[0].id;

    // Ändern + automatische Sicherung
    const upd = await call('profile-update', { gameId, profileId: baseId, patch: { name: 'Mein DOS-Profil', cpu: 'Pentium 100', memoryMb: 64 } });
    expect(upd.ok).toBe(true);
    expect(upd.changed).toBe(true);
    expect(upd.profile.cpu).toBe('Pentium 100');
    expect(upd.profile.memoryMb).toBe(64);
    expect(upd.game.profileBackups.length).toBe(1);
    expect(upd.game.profileBackups[0].profile.cpu).toBe('486DX2 / Pentium (emuliert)');

    // Unerlaubter Emulator für Plattform wird abgelehnt
    const badEmu = await call('profile-update', { gameId, profileId: baseId, patch: { emulator: 'android-emulator' } });
    expect(badEmu.ok).toBe(false);

    // Plattformwechsel korrigiert Emulator auf Standard
    const plat = await call('profile-update', { gameId, profileId: baseId, patch: { platform: 'win98' } });
    expect(plat.ok).toBe(true);
    expect(plat.profile.platform).toBe('win98');
    expect(plat.profile.emulator).toBe('86box');
    // Zurück auf DOS
    const back = await call('profile-update', { gameId, profileId: baseId, patch: { platform: 'dos', emulator: 'dosbox-staging', name: 'Mein DOS-Profil', cpu: 'Pentium 100', memoryMb: 64 } });
    expect(back.ok).toBe(true);

    // Duplizieren
    const dup = await call('profile-duplicate', { gameId, profileId: baseId });
    expect(dup.ok).toBe(true);
    expect(dup.game.profiles).toHaveLength(2);
    expect(dup.profile.id).not.toBe(baseId);
    const dupId = dup.profile.id;

    // Alternative (DOSBox-X)
    const alt = await call('profile-alternative', { gameId, profileId: baseId, emulator: 'dosbox-x' });
    expect(alt.ok).toBe(true);
    expect(alt.profile.emulator).toBe('dosbox-x');
    expect(alt.game.activeProfileId).toBe(alt.profile.id);
    const altId = alt.profile.id;

    // Zurücksetzen
    const reset = await call('profile-reset', { gameId, profileId: baseId });
    expect(reset.ok).toBe(true);
    expect(reset.profile.id).toBe(baseId);
    expect(reset.profile.cpu).toBe('486DX2 / Pentium (emuliert)');
    expect(reset.game.profileBackups.length).toBeGreaterThan(back.game.profileBackups.length);

    // Sicherung wiederherstellen (Stand mit Pentium 100 aus der Sicherung vor dem Zurücksetzen)
    const pentiumBackup = reset.game.profileBackups.find((b: any) => b.profile.cpu === 'Pentium 100' && b.profile.platform === 'dos');
    expect(pentiumBackup).toBeTruthy();
    const restored = await call('profile-restore', { gameId, backupId: pentiumBackup.id });
    expect(restored.ok).toBe(true);
    expect(restored.game.profiles.find((p: any) => p.id === baseId).cpu).toBe('Pentium 100');

    // Aktives Profil wechseln
    const active = await call('profile-set-active', { gameId, profileId: dupId });
    expect(active.ok).toBe(true);
    expect(active.game.activeProfileId).toBe(dupId);

    // Löschen
    const del = await call('profile-delete', { gameId, profileId: altId });
    expect(del.ok).toBe(true);
    expect(del.game.profiles).toHaveLength(2);

    // Letztes Profil kann nicht gelöscht werden
    await call('profile-delete', { gameId, profileId: dupId });
    const last = await call('profile-delete', { gameId, profileId: baseId });
    expect(last.ok).toBe(false);
    expect(last.error).toMatch(/letzte Systemprofil/);
  });

  it('legt ein neues Profil für eine andere Plattform an', async () => {
    const src = makeGameFolder('MultiPlat', 'GAME.EXE', buildDosMZ(['MS-DOS']));
    const imported = await importGame(src, { name: 'Multi', platform: 'dos' });
    const created = await call('profile-create', { gameId: imported.game.id, platform: 'win98' });
    expect(created.ok).toBe(true);
    expect(created.profile.platform).toBe('win98');
    expect(created.profile.emulator).toBe('86box');
    expect(created.game.profiles).toHaveLength(2);
  });
});

describe('Spielstände und Wiederherstellung (IPC)', () => {
  it('erstellt Dateisicherung, sichert vor Wiederherstellung und schreibt den Spielstand zurück', async () => {
    const src = makeGameFolder('SaveGame', 'GAME.EXE', buildDosMZ(['MS-DOS']), {
      'SAVES/slot1.sav': 'ORIGINAL STATE',
      'SAVES/slot2.sav': 'ZWEITER STAND',
    });
    const imported = await importGame(src, { name: 'SaveGame', platform: 'dos' });
    const gameId = imported.game.id;
    const profileId = imported.game.profiles[0].id;
    const workDir = workDirOf(gameId);

    const upd = await call('profile-update', { gameId, profileId, patch: { savePath: 'SAVES' } });
    expect(upd.ok).toBe(true);

    // Sicherung aus dem Profil-Spielstandordner
    const created = await call('saves-create', { gameId, name: 'Vor Endgegner', sourcePath: '', explicitPath: false });
    expect(created.ok).toBe(true);
    expect(created.entry.kind).toBe('files');
    expect(created.entry.name).toBe('Vor Endgegner');
    expect(created.entry.sizeBytes).toBeGreaterThan(0);
    expect(created.library.games[0].saves).toHaveLength(1);
    const saveId = created.entry.id;

    // Spielstand im Arbeitsordner verändern
    fs.writeFileSync(path.join(workDir, 'SAVES', 'slot1.sav'), 'CHANGED STATE');
    fs.writeFileSync(path.join(workDir, 'SAVES', 'slot2.sav'), 'GELÖSCHT');

    // Wiederherstellen → aktueller Stand wird zuerst gesichert, dann Original zurückgeschrieben
    const restored = await call('saves-restore', { gameId, saveId });
    expect(restored.ok).toBe(true);
    expect(restored.copied).toBeGreaterThanOrEqual(1);
    expect(restored.safetyCreated).toBe(true);
    expect(fs.readFileSync(path.join(workDir, 'SAVES', 'slot1.sav'), 'utf8')).toBe('ORIGINAL STATE');
    expect(fs.readFileSync(path.join(workDir, 'SAVES', 'slot2.sav'), 'utf8')).toBe('ZWEITER STAND');
    const g = restored.library.games[0];
    expect(g.saves).toHaveLength(2);
    const safety = g.saves.find((s: any) => s.id !== saveId);
    expect(safety.auto).toBe(true);
    expect(safety.name).toMatch(/Sicherung vor Wiederherstellung/);

    // Sicherung löschen entfernt den Sicherungsordner
    const backupRoot = path.join(tmp, 'appdata', 'NeroRetro', 'saves', gameId, saveId);
    expect(fs.existsSync(backupRoot)).toBe(true);
    const del = await call('saves-delete', { gameId, saveId });
    expect(del.ok).toBe(true);
    expect(del.library.games[0].saves).toHaveLength(1);
    expect(fs.existsSync(backupRoot)).toBe(false);

    // Quelle außerhalb des Arbeitsordners braucht ausdrückliche Bestätigung
    const outside = path.join(tmp, 'outside-saves');
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, 'ext.sav'), 'EXT');
    const denied = await call('saves-create', { gameId, name: 'Extern', sourcePath: outside, explicitPath: false });
    expect(denied.ok).toBe(false);
    expect(denied.error).toMatch(/außerhalb/);
    const allowed = await call('saves-create', { gameId, name: 'Extern', sourcePath: outside, explicitPath: true });
    expect(allowed.ok).toBe(true);
    expect(allowed.entry.note).toMatch(/ausdrücklich|gewählter/);
    // Ursprüngliche Testordner-Quelle bleibt erhalten
    expect(fs.existsSync(path.join(outside, 'ext.sav'))).toBe(true);

    // VM-Snapshot für Nicht-QEMU-Profil wird abgelehnt
    const vm = await call('vm-snapshot-create', { gameId, profileId, name: 'test' });
    expect(vm.ok).toBe(false);
    expect(vm.error).toMatch(/QEMU/);
  });
});

describe('Startfehler, Kompatibilitätsdatenbank und Entfernen (IPC)', () => {
  it('meldet fehlenden Emulator/VM-Setup als Fehlschlag, keinen Erfolg, und protokolliert Empfehlungen', async () => {
    const src = makeGameFolder('Win98Game', 'GAME.EXE', buildDosMZ(['Windows 98']));
    const imported = await importGame(src, { name: 'Win98 Test', platform: 'win98' });
    expect(imported.ok).toBe(true);
    const gameId = imported.game.id;
    for (const p of imported.game.profiles) {
      // Sicherstellen, dass der Startplan nicht versehentlich einen echten Emulator startet:
      // 86Box ohne eingerichtete 86box.cfg → VM_SETUP_REQUIRED; ohne 86Box → EMULATOR_MISSING.
      expect(p.emulator).toBe('86box');
    }
    const started = await call('session-start', { gameId, profileId: imported.game.activeProfileId });
    expect(started.ok).toBe(false);
    expect(['EMULATOR_MISSING', 'VM_SETUP_REQUIRED']).toContain(started.code);
    expect(started.error).toBeTruthy();
    expect(Array.isArray(started.suggestions)).toBe(true);
    expect(started.suggestions.length).toBeGreaterThan(0);
    const lib = started.library;
    expect(lib.compat.length).toBeGreaterThanOrEqual(1);
    const entry = lib.compat[0];
    expect(entry.result).toBe('failed');
    expect(entry.gameId).toBe(gameId);
    expect(entry.emulator).toBe('86box');
    expect(entry.suggestions.length).toBeGreaterThan(0);
    // Keine aktive Sitzung, kein bestätigter Start
    const st = await call('session-get');
    expect(st.active).toBe(false);
    expect(lib.games.find((g: any) => g.id === gameId).launchCount).toBe(0);
    expect(lib.games.find((g: any) => g.id === gameId).playtimeMs).toBe(0);

    const list = await call('compat-list', { gameId });
    expect(list.items).toHaveLength(entry.suggestions ? 1 : 1);
    const cleared = await call('compat-clear', { gameId });
    expect(cleared.ok).toBe(true);
    expect(cleared.library.compat.filter((c: any) => c.gameId === gameId)).toHaveLength(0);

    const diag = await call('diagnostics');
    expect(diag.ok).toBe(true);
    expect(diag.diagnostics.schema).toBe('nero-retro-diagnostics-1');
    expect(diag.diagnostics.games.some((g: any) => g.id === gameId)).toBe(true);
    expect(Array.isArray(diag.diagnostics.emulators)).toBe(true);
  });

  it('entfernt Spiele ohne Originale zu löschen; optionale Kopien nur auf Wunsch', async () => {
    const srcA = makeGameFolder('RemoveA', 'GAME.EXE', buildDosMZ(['MS-DOS']));
    const srcB = makeGameFolder('RemoveB', 'GAME.EXE', buildDosMZ(['MS-DOS']));
    const a = await importGame(srcA, { name: 'Entfernen A', platform: 'dos' });
    const b = await importGame(srcB, { name: 'Entfernen B', platform: 'dos' });

    // Favorit und Cover-Clear
    const fav = await call('game-update', { gameId: a.game.id, patch: { favorite: true, description: 'Beschreibung', year: 1995, originalPlatform: 'MS-DOS 6.22' } });
    expect(fav.ok).toBe(true);
    expect(fav.game.favorite).toBe(true);
    expect(fav.game.year).toBe(1995);
    expect(fav.library.games.find((g: any) => g.id === a.game.id).favorite).toBe(true);

    // Ohne Kopien löschen: Original und Arbeitsordner bleiben
    const remA = await call('game-remove', { gameId: a.game.id, deleteManaged: false });
    expect(remA.ok).toBe(true);
    expect(remA.originalsUntouched).toBe(true);
    expect(fs.existsSync(path.join(srcA, 'GAME.EXE'))).toBe(true);
    expect(fs.existsSync(workDirOf(a.game.id))).toBe(true);
    expect(remA.library.games.some((g: any) => g.id === a.game.id)).toBe(false);

    // Mit Kopien löschen: Arbeitsordner weg, Original bleibt
    const remB = await call('game-remove', { gameId: b.game.id, deleteManaged: true });
    expect(remB.ok).toBe(true);
    expect(fs.existsSync(path.join(srcB, 'GAME.EXE'))).toBe(true);
    expect(fs.existsSync(path.join(tmp, 'appdata', 'NeroRetro', 'games', b.game.id))).toBe(false);
    expect(remB.library.games).toHaveLength(0);
  });
});
