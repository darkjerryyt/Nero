import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import zlib from 'node:zlib';
import { zipSync, strToU8 } from 'fflate';

const require = createRequire(import.meta.url);
const zipLib = require('../electron/lib/zip.cjs');
const detect = require('../electron/lib/detect.cjs');
const plan = require('../electron/lib/plan.cjs');
const emu = require('../electron/lib/emulators.cjs');
const sessionLib = require('../electron/lib/session.cjs');
const win = require('../electron/lib/winhelper.cjs');

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'neroretro-core-'));
});
afterEach(() => {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
});

/* ----------------------------- Fixtures ----------------------------- */

function buildPe(opts: { machine?: number; osMajor?: number; osMinor?: number; pe32plus?: boolean; extraStrings?: string[] } = {}): Buffer {
  const { machine = 0x14c, osMajor = 5, osMinor = 1, pe32plus = false, extraStrings = [] } = opts;
  const buf = Buffer.alloc(0x400);
  buf.write('MZ', 0, 'latin1');
  buf.writeUInt32LE(0x80, 0x3c);
  buf.write('PE\0\0', 0x80, 'latin1');
  buf.writeUInt16LE(machine, 0x84);
  buf.writeUInt16LE(0, 0x86);
  buf.writeUInt16LE(0xe0, 0x94);
  const opt = 0x98;
  buf.writeUInt16LE(pe32plus ? 0x20b : 0x10b, opt);
  buf[opt + 2] = 7;
  buf.writeUInt16LE(osMajor, opt + 40);
  buf.writeUInt16LE(osMinor, opt + 42);
  buf.writeUInt16LE(2, opt + 68);
  let off = 0x200;
  for (const s of extraStrings) {
    buf.write(s, off, 'latin1');
    off += s.length + 2;
  }
  return buf;
}

function buildDosMZ(extraStrings: string[] = []): Buffer {
  const buf = Buffer.alloc(0x200);
  buf.write('MZ', 0, 'latin1');
  buf.writeUInt32LE(0, 0x3c);
  let off = 0x80;
  for (const s of extraStrings) {
    buf.write(s, off, 'latin1');
    off += s.length + 2;
  }
  return buf;
}

function buildNe(): Buffer {
  const buf = Buffer.alloc(0x200);
  buf.write('MZ', 0, 'latin1');
  buf.writeUInt32LE(0x40, 0x3c);
  buf.write('NE', 0x40, 'latin1');
  return buf;
}

function buildIso(): Buffer {
  const buf = Buffer.alloc(32 * 2048);
  const pvd = 16 * 2048;
  buf[pvd] = 1;
  buf.write('CD001', pvd + 1, 'latin1');
  buf.write('RETRO TEST DISC', pvd + 40, 'latin1');
  const rootRec = pvd + 156;
  buf[rootRec] = 34;
  buf.writeUInt32LE(20, rootRec + 2);
  buf.writeUInt32LE(2048, rootRec + 10);
  buf[rootRec + 25] = 2;
  buf[rootRec + 32] = 1;
  buf[rootRec + 33] = 0;
  const br = 17 * 2048;
  buf[br] = 0;
  buf.write('CD001', br + 1, 'latin1');
  buf.write('EL TORITO SPECIFICATION', br + 7, 'latin1');
  const put = (sector: number, offset: number, name: string, lba: number, size: number, isDir: boolean) => {
    const rec = 34 + name.length;
    const len = rec % 2 ? rec + 1 : rec;
    const base = sector * 2048 + offset;
    buf[base] = len;
    buf.writeUInt32LE(lba, base + 2);
    buf.writeUInt32LE(size, base + 10);
    buf[base + 25] = isDir ? 2 : 0;
    buf[base + 32] = name.length;
    buf.write(name, base + 33, 'latin1');
    return offset + len;
  };
  let off = 0;
  off = put(20, off, '\u0000', 20, 2048, true);
  off = put(20, off, '\u0001', 20, 2048, true);
  off = put(20, off, 'DOS4GW.EXE;1', 21, 100, false);
  put(20, off, 'README.TXT;1', 22, 10, false);
  return buf;
}

function buildStoredZip(name: string, content: Buffer, opts: { encrypted?: boolean; method?: number } = {}): Buffer {
  const { encrypted = false, method = 0 } = opts;
  const nameBuf = Buffer.from(name, 'utf8');
  let data = content;
  let flags = 0;
  if (encrypted) flags |= 0x1;
  if (method === 8) {
    data = zlib.deflateRawSync(content);
    flags |= 0x8;
  }
  const crc = typeof (zlib as unknown as { crc32?: (b: Buffer) => number }).crc32 === 'function'
    ? (zlib as unknown as { crc32: (b: Buffer) => number }).crc32(content) >>> 0
    : crc32(content);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(flags, 6);
  local.writeUInt16LE(method, 8);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(content.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt16LE(0, 28);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(flags, 8);
  central.writeUInt16LE(method, 10);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(content.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE(0, 42);
  const centralOffset = local.length + nameBuf.length + data.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length + nameBuf.length, 12);
  eocd.writeUInt32LE(centralOffset, 16);
  return Buffer.concat([local, nameBuf, data, central, nameBuf, eocd]);
}

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

/* --------------------------------- ZIP --------------------------------- */

describe('ZIP-Modul', () => {
  it('liest und entpackt ein ZIP-Archiv mit Deflate', () => {
    const buf = Buffer.from(zipSync({ 'GAME/GAME.EXE': [strToU8('MZ dummy'), { level: 6 }], 'README.TXT': strToU8('Hallo') }));
    const entries = zipLib.parseZipBuffer(buf);
    expect(entries.map((e: { name: string }) => e.name)).toEqual(['GAME/GAME.EXE', 'README.TXT']);
    const exe = entries.find((e: { name: string }) => e.name === 'GAME/GAME.EXE');
    expect(zipLib.readZipEntry(buf, exe).toString()).toBe('MZ dummy');
    const out = path.join(tmp, 'extracted');
    const zipPath = path.join(tmp, 'game.zip');
    fs.writeFileSync(zipPath, buf);
    zipLib.extractZipFile(zipPath, out);
    expect(fs.readFileSync(path.join(out, 'GAME', 'GAME.EXE')).toString()).toBe('MZ dummy');
  });

  it('verhindert Zip-Slip (Pfade außerhalb des Zielordners)', () => {
    const evil = buildStoredZip('../evil.txt', Buffer.from('bad'));
    const entries = zipLib.parseZipBuffer(evil);
    expect(entries.length).toBe(1);
    const out = path.join(tmp, 'unpack');
    expect(() => zipLib.extractZipBuffer(evil, out)).toThrow(/Pfad|Zielordner/);
    expect(fs.existsSync(path.join(tmp, 'evil.txt'))).toBe(false);
    expect(fs.existsSync(path.join(path.dirname(tmp), 'evil.txt'))).toBe(false);
    expect(() => zipLib.safeJoin(out, '../../outside.txt')).toThrow();
    // Absolute Pfade werden in den Zielordner umgebogen (kein Ausbruch)
    expect(zipLib.safeJoin(out, '/abs.txt')).toBe(path.join(out, 'abs.txt'));
    expect(zipLib.safeJoin(out, 'C:/Windows/System32/x.dll')).toBe(path.join(out, 'Windows', 'System32', 'x.dll'));
  });

  it('lehnt verschlüsselte ZIP-Einträge ab', () => {
    const enc = buildStoredZip('secret.txt', Buffer.from('x'), { encrypted: true });
    const entries = zipLib.parseZipBuffer(enc);
    expect(() => zipLib.readZipEntry(enc, entries[0])).toThrow(/verschlüssel/i);
  });

  it('entpackt größere Deflate-Dateien korrekt (Roundtrip)', () => {
    const big = Buffer.from('NeroRetro Testdaten '.repeat(5000));
    const buf = Buffer.from(buildStoredZip('data.bin', big, { method: 8 }));
    const entries = zipLib.parseZipBuffer(buf);
    const out = zipLib.readZipEntry(buf, entries[0]);
    expect(out.length).toBe(big.length);
    expect(out.equals(big)).toBe(true);
  });
});

/* --------------------------- PE-/DOS-Erkennung --------------------------- */

describe('Plattformerkennung', () => {
  it('erkennt DOS-MZ-Programme', () => {
    const p = path.join(tmp, 'DOOM.EXE');
    fs.writeFileSync(p, buildDosMZ(['Sound Blaster 16', 'MS-DOS']));
    const d = detect.analyzePath(p).detection;
    expect(d.platform).toBe('dos');
    expect(d.architecture).toBe('x86_16');
    expect(d.fileType).toContain('DOS');
    expect(d.executable).toBe('DOOM.EXE');
    expect(d.needsConfirmation).toBe(false);
    expect(d.recommendation.primary).toBe('dosbox-staging');
  });

  it('erkennt Windows-XP-PE32 (32 Bit, GUI) mit Native-Empfehlung', () => {
    const p = path.join(tmp, 'OLDGAME.EXE');
    fs.writeFileSync(p, buildPe({ machine: 0x14c, osMajor: 5, osMinor: 1 }));
    const d = detect.analyzePath(p).detection;
    expect(d.platform).toBe('winxp');
    expect(d.architecture).toBe('x86');
    expect(d.fileType).toContain('PE32');
    expect(d.confidence).toBe('high');
    expect(d.needsConfirmation).toBe(false);
    expect(d.recommendation.primary).toBe('native');
    expect(d.recommendation.alternatives).toContain('qemu');
  });

  it('erkennt Windows-10-x64-PE32+', () => {
    const p = path.join(tmp, 'NEWGAME.EXE');
    fs.writeFileSync(p, buildPe({ machine: 0x8664, osMajor: 10, osMinor: 0, pe32plus: true }));
    const d = detect.analyzePath(p).detection;
    expect(d.platform).toBe('win10');
    expect(['x64', 'arm64']).toContain(d.architecture);
    expect(d.architecture).toBe('x64');
    expect(d.fileType).toContain('PE32+');
    expect(d.confidence).toBe('high');
  });

  it('erkennt Hinweise auf DirectX und Kopierschutz aus Programmdaten', () => {
    const p = path.join(tmp, 'SHIELD.EXE');
    fs.writeFileSync(p, buildPe({ machine: 0x14c, osMajor: 5, osMinor: 1, extraStrings: ['SafeDisc protected', 'DirectX 9', 'Please insert the CD-ROM'] }));
    const d = detect.analyzePath(p).detection;
    expect(d.copyProtection.join(' ')).toMatch(/SafeDisc/);
    expect(d.directX.join(' ')).toMatch(/Direct3D 9|DirectDraw|DirectX/);
    expect(d.cdRequired).toBe(true);
    // Kopierschutz-Hinweis: Empfehlung wechselt zu QEMU (Isolation)
    expect(d.recommendation.primary).toBe('qemu');
  });

  it('erkennt NE-Programme als Windows 3.x (16 Bit)', () => {
    const p = path.join(tmp, 'WIN16.EXE');
    fs.writeFileSync(p, buildNe());
    const d = detect.analyzePath(p).detection;
    expect(d.platform).toBe('win31');
    expect(d.architecture).toBe('x86_16');
    expect(d.fileType).toContain('NE');
    expect(d.recommendation.primary).toBe('86box');
  });

  it('erkennt Windows-98-PE anhand Version und Text', () => {
    const p = path.join(tmp, 'NINETY.EXE');
    fs.writeFileSync(p, buildPe({ machine: 0x14c, osMajor: 4, osMinor: 10, extraStrings: ['Windows 98'] }));
    const d = detect.analyzePath(p).detection;
    expect(d.platform).toBe('win98');
    expect(['86box', 'qemu']).toContain(d.recommendation.primary);
  });

  it('verlangt Bestätigung bei unbekannten Dateien (keine falsche Umgebung)', () => {
    const p = path.join(tmp, 'NOTES.TXT');
    fs.writeFileSync(p, 'Irgendein Text ohne Plattformhinweis');
    const d = detect.analyzePath(p).detection;
    expect(d.platform).toBe('unknown');
    expect(d.needsConfirmation).toBe(true);
    expect(d.recommendation).toBeNull();
  });

  it('erkennt COM-Programme als DOS', () => {
    const p = path.join(tmp, 'KEEN.COM');
    fs.writeFileSync(p, Buffer.from('DOS program data'));
    const d = detect.analyzePath(p).detection;
    expect(d.platform).toBe('dos');
    expect(d.fileType).toMatch(/COM/);
  });
});

/* ------------------------- ISO / CUE / APK / Ordner ------------------------- */

describe('Datenträgerabbilder', () => {
  it('liest ISO9660-Volumenkennung, Dateien und El-Torito-Startfähigkeit', () => {
    const p = path.join(tmp, 'disc.iso');
    fs.writeFileSync(p, buildIso());
    const iso = detect.analyzeIso(p);
    expect(iso.format).toBe('iso9660');
    expect(iso.volumeId).toBe('RETRO TEST DISC');
    expect(iso.bootable).toBe(true);
    expect(iso.files).toEqual(expect.arrayContaining(['DOS4GW.EXE', 'README.TXT']));
    const d = detect.analyzePath(p);
    expect(d.sourceType).toBe('image');
    expect(d.detection.iso.volumeId).toBe('RETRO TEST DISC');
    expect(d.detection.platform).toBe('dos');
  });

  it('parst CUE-Sheets und findet referenzierte BIN-Dateien', () => {
    const cuePath = path.join(tmp, 'GAME.CUE');
    fs.writeFileSync(path.join(tmp, 'GAME.BIN'), Buffer.concat([Buffer.from('MS-DOS game data '.repeat(500)), Buffer.alloc(4096)]));
    fs.writeFileSync(cuePath, 'FILE "GAME.BIN" BINARY\r\n  TRACK 01 MODE1/2352\r\n    INDEX 01 00:00:00\r\n');
    const cue = detect.parseCue(cuePath);
    expect(cue.files).toEqual(['GAME.BIN']);
    const d = detect.analyzePath(cuePath);
    expect(d.sourceType).toBe('image');
    expect(d.detection.fileType).toContain('CUE');
    expect(d.detection.cue.resolved).toBe(path.join(tmp, 'GAME.BIN'));
  });
});

describe('APK-Analyse', () => {
  it('erkennt APK-Struktur, ABIs, GMS-Hinweis und warnt bei fehlendem x86', () => {
    const apk = zipSync({
      'AndroidManifest.xml': strToU8('nicht-binär'),
      'classes.dex': strToU8('dex\n035\0Lcom/google/android/gms/common/GooglePlayServicesUtil;'),
      'lib/arm64-v8a/libgame.so': strToU8('ELF'),
      'assets/data.bin': strToU8('x'),
    });
    const p = path.join(tmp, 'game.apk');
    fs.writeFileSync(p, apk);
    const d = detect.analyzePath(p).detection;
    expect(d.platform).toBe('android');
    expect(d.fileType).toBe('Android-APK');
    expect(d.apk.abis).toEqual(['arm64-v8a']);
    expect(d.apk.googleServices).toBe(true);
    expect(d.architecture).toBe('arm64');
    expect(d.warnings.join(' ')).toMatch(/Google-Dienste/);
    expect(d.warnings.join(' ')).toMatch(/kein x86/);
    expect(d.recommendation.primary).toBe('android-emulator');
    expect(d.needsConfirmation).toBe(false);
  });

  it('behandelt APK-förmige ZIPs ohne lesbares Manifest ehrlich (medium, Warnung)', () => {
    const apk = zipSync({ 'AndroidManifest.xml': strToU8('kaputt'), 'lib/x86_64/liba.so': strToU8('x') });
    const res = detect.analyzeApkBuffer(Buffer.from(apk));
    expect(res.isApk).toBe(true);
    expect(res.abis).toEqual(['x86_64']);
    expect(res.googleServices).toBe(false);
    // Lesbares Manifest liefert keinen Paketnamen → Erkennung bleibt vorsichtig (medium) und warnt.
    expect(res.packageName).toBe('');
    const cls = detect.classify({ apk: res, fileType: 'Android-APK' });
    expect(cls.platform).toBe('android');
    expect(cls.confidence).toBe('medium');
    expect(cls.warnings.join(' ')).toMatch(/Paketname/);
  });
});

describe('Ordneranalyse und Auswahl der Startdatei', () => {
  it('wählt Spiel-EXE statt Setup/Uninstall und liest README-Hinweise', () => {
    const dir = path.join(tmp, 'oldgame');
    fs.mkdirSync(path.join(dir, 'SAVES'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'SETUP.EXE'), buildPe({ osMajor: 5, osMinor: 1 }));
    fs.writeFileSync(path.join(dir, 'GAME.EXE'), buildDosMZ(['Sound Blaster']));
    fs.writeFileSync(path.join(dir, 'UNINST.EXE'), buildPe({ osMajor: 5, osMinor: 1 }));
    fs.writeFileSync(path.join(dir, 'README.TXT'), 'Windows 98 required. DirectX 8 needed.');
    const det = detect.analyzeFolder(dir);
    expect(det.executable).toBe('GAME.EXE');
    expect(det.entryCandidates[0]).toBe('GAME.EXE');
    expect(det.platform).toBe('dos');
  });

  it('meldet fehlende Startdatei in einem leeren Spielordner', () => {
    const dir = path.join(tmp, 'emptygame');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'README.TXT'), 'Nur Text');
    const det = detect.analyzeFolder(dir);
    expect(det.executable).toBe('');
    expect(det.warnings.join(' ')).toMatch(/Keine Startdatei/);
  });
});

/* ------------------------------ Systemprofile ------------------------------ */

describe('Systemprofile', () => {
  it('normalisiert Profile, setzt Grenzen und entfernt Pfad-Ausbrüche', () => {
    const p = plan.normalizeProfile({
      platform: 'dos',
      emulator: 'qemu', // für DOS erlaubt
      memoryMb: 999999,
      resolution: '99999x1',
      savePath: '../../Windows/System32/..',
      args: 'x'.repeat(2000),
      sharedFolder: 'C:/',
    });
    expect(p.memoryMb).toBe(65536);
    expect(p.resolution).toBe('800x600'); // ungültige Auflösung → Standard
    expect(p.savePath).not.toContain('..');
    expect(p.sharedFolder).toBe('');
    expect(p.args.length).toBeLessThanOrEqual(1000);
    expect(p.id).toMatch(/^prof-/);
  });

  it('ersetzt nicht erlaubte Emulatoren durch den Plattform-Standard', () => {
    const p = plan.normalizeProfile({ platform: 'winxp', emulator: 'dosbox-staging' });
    expect(p.emulator).toBe('native');
    const p2 = plan.normalizeProfile({ platform: 'android', emulator: '86box' });
    expect(p2.emulator).toBe('android-emulator');
  });

  it('schlägt passende Profile je Plattform vor', () => {
    const win98 = plan.createSuggestedProfile({ platform: 'win98', detection: { architecture: 'x86' }, gameName: 'Test' });
    expect(win98.emulator).toBe('86box');
    expect(win98.memoryMb).toBe(128);
    expect(win98.cpu).toBe('Pentium II');
    const win7 = plan.createSuggestedProfile({ platform: 'win7', detection: { architecture: 'x86' }, gameName: 'Test' });
    expect(win7.emulator).toBe('native');
    expect(win7.guestArch).toBe('x86');
    const android = plan.createSuggestedProfile({
      platform: 'android',
      detection: { apk: { minSdk: 19, abis: ['arm64-v8a'] } },
      gameName: 'Test',
    });
    expect(android.emulator).toBe('android-emulator');
    expect(android.apiLevel).toBe(19);
    expect(android.abi).toBe('arm64-v8a');
    expect(android.inputMode).toBe('touch');
  });

  it('erzeugt alternative Profile mit anderer Technik', () => {
    const native = plan.normalizeProfile({ platform: 'winxp', emulator: 'native' });
    const alt = plan.alternativeProfile(native, 'winxp');
    expect(alt.emulator).toBe('qemu');
    expect(alt.guestArch).toBe('x86');
    expect(alt.id).not.toBe(native.id);
    const forced = plan.alternativeProfile(native, 'winxp', 'native');
    expect(forced.emulator).toBe('qemu'); // gleiche Technik ist keine Alternative
    const dosAlt = plan.alternativeProfile(plan.normalizeProfile({ platform: 'dos' }), 'dos', '86box');
    expect(dosAlt.emulator).toBe('86box');
  });

  it('akzeptiert Seitenverhältnis auto und Gast-Architektur', () => {
    const p = plan.normalizeProfile({ platform: 'win7', emulator: 'qemu', aspect: 'auto', guestArch: 'x86' });
    expect(p.aspect).toBe('auto');
    expect(p.guestArch).toBe('x86');
  });
});

/* -------------------------------- Startpläne -------------------------------- */

describe('Startpläne', () => {
  let work: string;
  let gameDir: string;
  let fakeExe: string;

  beforeEach(() => {
    work = path.join(tmp, 'work');
    gameDir = path.join(tmp, 'game');
    fs.mkdirSync(work, { recursive: true });
    fs.mkdirSync(gameDir, { recursive: true });
    fakeExe = path.join(tmp, 'fake-emu.exe');
    fs.writeFileSync(fakeExe, 'MZ');
  });

  it('erzeugt DOSBox-Staging-Konfiguration mit mount c, imgmount d und Startbefehl', () => {
    fs.writeFileSync(path.join(work, 'GAME.EXE'), buildDosMZ());
    const iso = path.join(tmp, 'disc.iso');
    fs.writeFileSync(iso, buildIso());
    const profile = plan.normalizeProfile({ platform: 'dos', emulator: 'dosbox-staging', cdImage: iso, args: '-fast' });
    const res = plan.buildLaunchPlan({
      game: { id: 'g', name: 'Test', executable: 'GAME.EXE', mediaFiles: [] },
      profile,
      tools: { 'dosbox-staging': fakeExe },
      paths: { workDir: work, gameDir, vmDir: path.join(gameDir, 'vm') },
    });
    expect(res.ok).toBe(true);
    expect(res.kind).toBe('hardware-emulation');
    expect(res.args).toEqual(['--conf', path.join(gameDir, `start-${profile.id}.conf`), '--noconsole']);
    expect(res.filesToWrite).toHaveLength(1);
    const conf = res.filesToWrite[0].content as string;
    expect(conf).toContain('[autoexec]');
    expect(conf).toContain(`mount c "${path.resolve(work)}"`);
    expect(conf).toMatch(/c:\r\n/);
    expect(conf).toContain(`imgmount d "${iso}" -t iso -fs iso`);
    expect(conf).toContain('"GAME.EXE" -fast');
    expect(res.verify.requireWindow).toBe(true);
  });

  it('erzeugt DOSBox-X-Aufruf mit -conf', () => {
    fs.writeFileSync(path.join(work, 'GAME.EXE'), buildDosMZ());
    const profile = plan.normalizeProfile({ platform: 'dos', emulator: 'dosbox-x' });
    const res = plan.buildLaunchPlan({
      game: { id: 'g', name: 'Test', executable: 'GAME.EXE' },
      profile,
      tools: { 'dosbox-x': fakeExe },
      paths: { workDir: work, gameDir },
    });
    expect(res.ok).toBe(true);
    expect(res.args[0]).toBe('-conf');
  });

  it('meldet fehlenden Emulator klar (EMULATOR_MISSING)', () => {
    fs.writeFileSync(path.join(work, 'GAME.EXE'), buildDosMZ());
    const profile = plan.normalizeProfile({ platform: 'dos', emulator: 'dosbox-staging' });
    const res = plan.buildLaunchPlan({ game: { id: 'g', name: 'T', executable: 'GAME.EXE' }, profile, tools: {}, paths: { workDir: work, gameDir } });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('EMULATOR_MISSING');
  });

  it('verlangt für 86Box eine eingerichtete VM (VM_SETUP_REQUIRED) und startet danach mit -P/-N', () => {
    fs.writeFileSync(path.join(work, 'GAME.EXE'), buildDosMZ());
    const vmDir = path.join(gameDir, 'vm');
    const profile = plan.normalizeProfile({ platform: 'win98', emulator: '86box' });
    const base = { game: { id: 'g', name: 'T', executable: 'GAME.EXE' }, profile, tools: { '86box': fakeExe }, paths: { workDir: work, gameDir, vmDir } };
    const first = plan.buildLaunchPlan(base);
    expect(first.ok).toBe(false);
    expect(first.code).toBe('VM_SETUP_REQUIRED');
    expect(first.setup.vmDir).toBe(vmDir);
    fs.mkdirSync(vmDir, { recursive: true });
    fs.writeFileSync(path.join(vmDir, '86box.cfg'), '[General]\n');
    const second = plan.buildLaunchPlan(base);
    expect(second.ok).toBe(true);
    expect(second.args).toEqual(['-P', vmDir, '-N']);
    expect(second.kind).toBe('hardware-emulation');
  });

  it('erstellt QEMU-Plan mit -nic none, qcow2-Datenträger und QMP nur auf 127.0.0.1', () => {
    const q = {
      system32: fakeExe,
      system64: fakeExe,
      img: fakeExe,
      dir: tmp,
    };
    const iso = path.join(tmp, 'winxp.iso');
    fs.writeFileSync(iso, buildIso());
    const vmDir = path.join(gameDir, 'vm');
    const profile = plan.normalizeProfile({ platform: 'winxp', emulator: 'qemu', osIso: iso, osInstalled: false, vmDiskGb: 8, network: false, memoryMb: 512 });
    const res = plan.buildLaunchPlan({
      game: { id: 'g', name: 'Test', executable: 'OLDGAME.EXE' },
      profile,
      tools: { qemu: q },
      paths: { workDir: work, gameDir, vmDir },
      qmpPort: 4444,
    });
    expect(res.ok).toBe(true);
    expect(res.emulator).toBe('qemu');
    expect(res.kind).toBe('os-virtualization');
    expect(res.args).toContain('-nic');
    expect(res.args[res.args.indexOf('-nic') + 1]).toBe('none');
    expect(res.args).toContain('-cdrom');
    expect(res.args[res.args.indexOf('-cdrom') + 1]).toBe(iso);
    expect(res.args.join(' ')).toContain('tcp:127.0.0.1:4444');
    expect(res.createDisk.args[0]).toBe('create');
    expect(res.createDisk.args[1]).toBe('-f');
    expect(res.createDisk.args).toContain('8G');
    expect(res.usesHostNetwork).toBe(false);
  });

  it('verlangt für QEMU ein eigenes OS-Medium (keine mitgelieferten Windows-Medien)', () => {
    const q = { system32: fakeExe, system64: fakeExe, img: fakeExe };
    const vmDir = path.join(gameDir, 'vm');
    const profile = plan.normalizeProfile({ platform: 'winxp', emulator: 'qemu', osIso: '', osInstalled: false });
    const res = plan.buildLaunchPlan({ game: { id: 'g', name: 'T' }, profile, tools: { qemu: q }, paths: { workDir: work, gameDir, vmDir } });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('OS_MEDIA_REQUIRED');
  });

  it('startet installierte QEMU-VM ohne ISO und hält Netzwerk standardmäßig aus', () => {
    const q = { system32: fakeExe, system64: fakeExe, img: fakeExe };
    const vmDir = path.join(gameDir, 'vm');
    fs.mkdirSync(vmDir, { recursive: true });
    fs.writeFileSync(path.join(vmDir, 'disk.qcow2'), 'qcow2');
    const profile = plan.normalizeProfile({ platform: 'win7', emulator: 'qemu', guestArch: 'x64', osInstalled: true, osIso: '', network: false });
    const res = plan.buildLaunchPlan({ game: { id: 'g', name: 'T' }, profile, tools: { qemu: q }, paths: { workDir: work, gameDir, vmDir } });
    expect(res.ok).toBe(true);
    expect(res.createDisk).toBeNull();
    expect(res.args).not.toContain('-cdrom');
    expect(res.args[res.args.indexOf('-nic') + 1]).toBe('none');
    expect(res.exePath).toBe(fakeExe);
  });

  it('erzeugt Native-Plan mit Kompatibilitätsebene und Arbeitsordner als cwd', () => {
    fs.writeFileSync(path.join(work, 'GAME.EXE'), buildPe({ osMajor: 5, osMinor: 1 }));
    const profile = plan.normalizeProfile({ platform: 'winxp', emulator: 'native', args: '"C:\\game dir" /windowed' });
    const res = plan.buildLaunchPlan({ game: { id: 'g', name: 'T', executable: 'GAME.EXE' }, profile, tools: {}, paths: { workDir: work, gameDir } });
    expect(res.ok).toBe(true);
    expect(res.kind).toBe('compatibility-layer');
    expect(res.exePath).toBe(path.join(work, 'GAME.EXE'));
    expect(res.cwd).toBe(work);
    expect(res.env.__COMPAT_LAYER).toBe('WINXPSP3');
    expect(res.args).toEqual(['C:\\game dir', '/windowed']);
    expect(res.verify.requireWindow).toBe(true);
    expect(res.warnings.join(' ')).toMatch(/Netzwerk/);
  });

  it('verweigert Native-Start für DOS und verhindert Pfadausbruch bei der Startdatei', () => {
    const profile = plan.normalizeProfile({ platform: 'winxp', emulator: 'native' });
    const res = plan.buildLaunchPlan({ game: { id: 'g', name: 'T', executable: '../../Windows/System32/cmd.exe' }, profile, tools: {}, paths: { workDir: work, gameDir } });
    expect(res.ok).toBe(false);
    expect(res.code).toBe('EXECUTABLE_MISSING');
    const dos = { ...plan.normalizeProfile({ platform: 'dos' }), emulator: 'native' };
    const res2 = plan.buildLaunchPlan({ game: { id: 'g', name: 'T' }, profile: dos, tools: {}, paths: { workDir: work, gameDir } });
    expect(res2.ok).toBe(false);
    expect(res2.code).toBe('EMULATOR_UNSUPPORTED');
  });

  it('akzeptiert weder leere noch Verzeichnis-Startdateien und lehnt .bat/.cmd nativ ab', () => {
    const nativeProfile = plan.normalizeProfile({ platform: 'winxp', emulator: 'native' });
    for (const executable of ['', '.', './']) {
      const res = plan.buildLaunchPlan({ game: { id: 'g', name: 'T', executable }, profile: nativeProfile, tools: {}, paths: { workDir: work, gameDir } });
      expect(res.ok, `native ${JSON.stringify(executable)}`).toBe(false);
      expect(res.code).toBe('EXECUTABLE_MISSING');
    }
    fs.writeFileSync(path.join(work, 'START.BAT'), '@echo off\r\n');
    const bat = plan.buildLaunchPlan({ game: { id: 'g', name: 'T', executable: 'START.BAT' }, profile: nativeProfile, tools: {}, paths: { workDir: work, gameDir } });
    expect(bat.ok).toBe(false);
    expect(bat.code).toBe('BATCH_UNSUPPORTED');

    const dosProfile = plan.normalizeProfile({ platform: 'dos', emulator: 'dosbox-staging' });
    const iso = path.join(tmp, 'disc.iso');
    fs.writeFileSync(iso, buildIso());
    const dosProfileWithIso = plan.normalizeProfile({ ...dosProfile, cdImage: iso });
    for (const executable of ['', '.', work]) {
      const res = plan.buildLaunchPlan({ game: { id: 'g', name: 'T', executable, mediaFiles: [] }, profile: dosProfileWithIso, tools: { 'dosbox-staging': fakeExe }, paths: { workDir: work, gameDir } });
      expect(res.ok, `dosbox ${JSON.stringify(executable)}`).toBe(false);
      expect(res.code).toBe('EXECUTABLE_MISSING');
    }
    // DOSBox darf DOS-Batchdateien innerhalb der Arbeitskopie starten
    const batRes = plan.buildLaunchPlan({ game: { id: 'g', name: 'T', executable: 'START.BAT', mediaFiles: [] }, profile: dosProfileWithIso, tools: { 'dosbox-staging': fakeExe }, paths: { workDir: work, gameDir } });
    expect(batRes.ok).toBe(true);
    expect(batRes.filesToWrite[0].content).toContain('"START.BAT"');
  });

  it('markiert Konsolen- und Heimcomputer-ROMs als nicht unterstützt', () => {
    const nes = path.join(tmp, 'mario.nes');
    fs.writeFileSync(nes, Buffer.from('NES\x1a'));
    const draft = detect.analyzePath(nes);
    expect(draft.detection.unsupported).toBe(true);
    expect(draft.detection.unsupportedLabel).toMatch(/Nintendo/);
    expect(draft.detection.platform).toBe('unknown');
    expect(draft.detection.needsConfirmation).toBe(false);
    const adf = path.join(tmp, 'disk.adf');
    fs.writeFileSync(adf, Buffer.from('DOS\x00'));
    expect(detect.analyzePath(adf).detection.unsupported).toBe(true);
  });

  it('erzeugt Android-Emulator-Plan mit ADB-Infos, Netzwerk-Aus und API-Prüfung', () => {
    const sdk = path.join(tmp, 'sdk');
    fs.mkdirSync(path.join(sdk, 'emulator'), { recursive: true });
    fs.mkdirSync(path.join(sdk, 'platform-tools'), { recursive: true });
    const emuExe = path.join(sdk, 'emulator', 'emulator.exe');
    const adbExe = path.join(sdk, 'platform-tools', 'adb.exe');
    fs.writeFileSync(emuExe, 'MZ');
    fs.writeFileSync(adbExe, 'MZ');
    const apkPath = path.join(tmp, 'game.apk');
    fs.writeFileSync(apkPath, 'PK');
    const avds = [{ name: 'retro_api30', apiLevel: 30, abi: 'x86_64', variant: 'default', resolution: '1080x1920', dpi: 420 }];
    const profile = plan.normalizeProfile({ platform: 'android', emulator: 'android-emulator', avdName: 'retro_api30', resolution: '1280x720', dpi: 320, network: false, volume: 40 });
    const tools = { android: { emulator: emuExe, adb: adbExe, sdkPath: sdk } };
    const paths = { workDir: work, gameDir, vmDir: path.join(gameDir, 'vm'), avds, androidSdk: sdk };
    const res = plan.buildLaunchPlan({
      game: { id: 'g', name: 'MobileGame', apkPath, sourcePath: apkPath, detection: { apk: { packageName: 'com.example.game', minSdk: 21, abis: ['x86_64'] } } },
      profile,
      tools,
      paths,
      androidPort: 5556,
    });
    expect(res.ok).toBe(true);
    expect(res.kind).toBe('android-emulator');
    expect(res.args).toEqual(['-avd', 'retro_api30', '-no-boot-anim', '-gpu', 'auto', '-port', '5556']);
    expect(res.android.serial).toBe('emulator-5556');
    expect(res.android.disableNetwork).toBe(true);
    expect(res.android.volume).toBe(40);
    expect(res.android.resolution).toBe('1280x720');
    expect(res.android.dpi).toBe(320);
    expect(res.verify.android).toBe(true);

    const tooOld = plan.buildLaunchPlan({
      game: { id: 'g', name: 'Old', apkPath, sourcePath: apkPath, detection: { apk: { packageName: 'x', minSdk: 33, abis: [] } } },
      profile,
      tools,
      paths,
    });
    expect(tooOld.ok).toBe(false);
    expect(tooOld.code).toBe('API_MISMATCH');

    const noAvd = plan.normalizeProfile({ platform: 'android', emulator: 'android-emulator', avdName: '' });
    const resNoAvd = plan.buildLaunchPlan({ game: { id: 'g', name: 'x', apkPath, sourcePath: apkPath }, profile: noAvd, tools, paths });
    expect(resNoAvd.ok).toBe(false);
    expect(resNoAvd.code).toBe('AVD_REQUIRED');
  });

  it('erzeugt hilfreiche Alternativen für Fehlercodes', () => {
    const tips = plan.buildCompatSuggestions({ result: 'failed', code: 'OS_MEDIA_REQUIRED', profile: { platform: 'winxp', emulator: 'qemu' } });
    expect(tips.join(' ')).toMatch(/ISO/);
    const tips2 = plan.buildCompatSuggestions({ result: 'failed', code: 'API_MISMATCH', profile: { platform: 'android', emulator: 'android-emulator' } });
    expect(tips2.join(' ')).toMatch(/Android-API/);
    const tips3 = plan.buildCompatSuggestions({ result: 'failed', code: 'PROCESS_EXITED', exitCode: 1, profile: { platform: 'dos', emulator: 'dosbox-staging' }, game: { detection: { copyProtection: ['SafeDisc'] } } });
    expect(tips3.join(' ')).toMatch(/Kopierschutz/);
    expect(tips3.join(' ')).toMatch(/Exit|Code 1/);
  });
});

/* ----------------------- Emulator- und Session-Helfer ----------------------- */

describe('Emulator-Helfer', () => {
  it('liest Versionen aus typischen Ausgaben', () => {
    expect(emu.parseVersionText('DOSBox Staging version 0.82.0')).toBe('0.82.0');
    expect(emu.parseVersionText('QEMU emulator version 9.2.0 (v9.2.0-1)')).toBe('9.2.0');
    expect(emu.parseVersionText('Android emulator version 35.1.4.0 (build_id 123)')).toBe('35.1.4.0');
    expect(emu.parseVersionText('')).toBe('');
  });

  it('baut das Werkzeug-Mapping aus Erkennungsergebnissen', () => {
    const map = emu.buildToolsMap([
      { id: 'dosbox-staging', exePath: 'C:/db/dosbox.exe' },
      { id: 'qemu', exePath: '', extra: { system32: 's32', system64: 's64', img: 'img', dir: 'd' } },
      { id: 'android-emulator', exePath: 'e', extra: { adbPath: 'adb', avdmanagerPath: 'avdm', sdkPath: 'sdk' } },
    ]);
    expect(map['dosbox-staging']).toBe('C:/db/dosbox.exe');
    expect(map.qemu.img).toBe('img');
    expect(map.android.adb).toBe('adb');
  });

  it('erkennt installierte Systemabbild-Cli', () => {
    const sdk = path.join(tmp, 'sdk');
    const imgDir = path.join(sdk, 'system-images', 'android-30', 'default', 'x86_64');
    fs.mkdirSync(imgDir, { recursive: true });
    fs.writeFileSync(path.join(imgDir, 'system.img'), 'x');
    const imgs = emu.listSystemImages(sdk);
    expect(imgs).toHaveLength(1);
    expect(imgs[0]).toMatchObject({ id: 'system-images;android-30;default;x86_64', apiLevel: 30, variant: 'default', abi: 'x86_64' });
    expect(emu.listSystemImages('')).toEqual([]);
  });
});

describe('Session-Helfer', () => {
  it('parst Auflösungen mit Grenzen', () => {
    expect(sessionLib.parseResolution('1280x720')).toEqual({ w: 1280, h: 720 });
    expect(sessionLib.parseResolution('800X600')).toBeNull();
    expect(sessionLib.parseResolution('100x100')).toBeNull();
    expect(sessionLib.parseResolution('9999x9999')).toBeNull();
    expect(sessionLib.parseResolution('abc')).toBeNull();
  });

  it('führt QMP-Befehle gegen einen lokalen Testserver aus', async () => {
    const server = net.createServer((socket) => {
      socket.write(JSON.stringify({ QMP: { version: { qemu: { major: 8, minor: 2, micro: 0 } } } }) + '\r\n');
      let buf = '';
      socket.on('data', (d) => {
        buf += d.toString();
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          const msg = JSON.parse(line);
          if (msg.execute === 'qmp_capabilities') socket.write('{"return":{}}\r\n');
          else socket.write('{"return":{}}\r\n');
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as net.AddressInfo).port;
    const res = await sessionLib.qmpCommand(port, [{ execute: 'qmp_capabilities' }, { execute: 'query-status' }], 3000);
    server.close();
    expect(res.ok).toBe(true);
    const bad = await sessionLib.qmpCommand(0, [{ execute: 'quit' }], 500);
    expect(bad.ok).toBe(false);
  });
});

describe.runIf(process.platform === 'win32')('Win32-Hilfsprozess', () => {
  it('beantwortet probe mit ok (PowerShell/C#-Helfer kompiliert und läuft)', async () => {
    const res = await win.probe();
    expect(res.ok).toBe(true);
    expect(res.probe).toBe(true);
  });
});
