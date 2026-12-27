import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const scan = require('../electron/app-scan.cjs') as {
  stripShellIcon: (raw: string) => string;
  normalizeCandidate: (raw: Record<string, unknown>) => { name: string; target: string; args: string; kind: 'game' | 'program' } | null;
  describeKind: (c: Record<string, unknown>) => { kind: 'game' | 'program'; name: string; target: string } | null;
  filterCandidates: (raw: Record<string, unknown>[], limit?: number) => { kind: string; name: string; target: string; args: string }[];
  dedupeCandidates: (a: Record<string, unknown>[]) => unknown[];
  findExisting: (items: Record<string, unknown>[], c: { target: string; args?: string }) => unknown;
  isNoiseName: (n: string) => boolean;
};

describe('PC-Scan für Spiele & Programme', () => {
  it('entfernt Icon-Indizes und Anführungszeichen aus Registry-Pfaden', () => {
    expect(scan.stripShellIcon('"C:\\Program Files\\Steam\\steam.exe",0')).toBe('C:\\Program Files\\Steam\\steam.exe');
    expect(scan.stripShellIcon('C:\\Games\\App\\app.exe,12')).toBe('C:\\Games\\App\\app.exe');
    expect(scan.stripShellIcon('"C:\\Games\\My, App\\app.exe",-1')).toBe('C:\\Games\\My, App\\app.exe');
    expect(scan.stripShellIcon('C:\\Games\\My, App\\app.exe')).toBe('C:\\Games\\My, App\\app.exe');
  });

  it('akzeptiert nur echte EXE-Dateien auf Laufwerken', () => {
    expect(scan.normalizeCandidate({ target: 'C:\\Games\\Foo\\foo.exe' })).toMatchObject({ name: 'foo', target: 'C:\\Games\\Foo\\foo.exe' });
    expect(scan.normalizeCandidate({ target: 'C:\\Games\\Foo\\foo.lnk' })).toBeNull();
    expect(scan.normalizeCandidate({ target: 'C:\\Games\\Foo\\readme.txt' })).toBeNull();
    expect(scan.normalizeCandidate({ target: 'shell:AppsFolder\\123' })).toBeNull();
    expect(scan.normalizeCandidate({ target: 'C:\\Games\\Foo\\unins000.exe' })).toMatchObject({ name: 'unins000' });
  });

  it('filtert Deinstaller, Setup, Hilfsprogramme und Windows-Bordwerkzeuge', () => {
    for (const bad of [
      { name: 'Uninstall Steam', target: 'C:\\Steam\\uninstall.exe' },
      { name: 'Setup', target: 'C:\\Games\\Foo\\setup.exe' },
      { name: 'Steam – Update', target: 'C:\\Steam\\steam.exe' },
      { name: 'Firefox', target: 'C:\\Program Files\\Mozilla Firefox\\firefox.exe' },
      { name: 'Game Updater', target: 'C:\\Games\\Updater\\update.exe' },
      { name: 'Microsoft Edge', target: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' },
      { name: 'Steam Helper', target: 'C:\\Program Files (x86)\\Steam\\squirrel.exe' },
      { name: 'Rockstar Games Launcher', target: 'C:\\Program Files\\Rockstar Games\\Launcher\\LauncherPatcher.exe' },
      { name: 'Terminal', target: 'C:\\Windows\\System32\\cmd.exe' },
      { name: 'Task-Manager', target: 'C:\\Windows\\System32\\Taskmgr.exe' },
      { name: 'PowerShell', target: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' },
      { name: 'Razer Engine', target: 'C:\\Program Files\\Razer\\RzAppEngine\\rzappengine.exe' },
      { name: 'NVIDIA App', target: 'C:\\Program Files\\NVIDIA Corporation\\NVIDIA App\\CEF\\NVIDIA App.exe' },
    ]) {
      const norm = scan.normalizeCandidate({ ...bad, source: 'Startmenü', folder: '' });
      expect(norm, bad.name).not.toBeNull();
      expect(scan.describeKind(norm!), bad.name).toBeNull();
    }
    // Andere als die System-Hersteller werden nie pauschal ausgeblendet (Steam bleibt Spiel).
    const steamByValve = scan.normalizeCandidate({ name: 'Steam Beta', target: 'C:\\Program Files (x86)\\Steam\\steam.exe', publisher: 'Valve Corporation', source: 'Startmenü' });
    expect(scan.describeKind(steamByValve!)).toMatchObject({ kind: 'game' });
    const msTool = scan.normalizeCandidate({ name: 'Steam', target: 'C:\\Program Files (x86)\\Steam\\steam.exe', publisher: 'Microsoft Corporation', source: 'Startmenü' });
    expect(scan.describeKind(msTool!)).toBeNull();
  });

  it('erkennt Spiele an Launcher-Ordnern und Programme als Programm', () => {
    const steam = scan.describeKind(scan.normalizeCandidate({ name: 'Steam', target: 'C:\\Program Files (x86)\\Steam\\steam.exe', source: 'Startmenü' })!);
    expect(steam).toMatchObject({ kind: 'game', name: 'Steam' });
    const xbox = scan.describeKind(
      scan.normalizeCandidate({ name: 'Minecraft', target: 'C:\\XboxGames\\Minecraft\\minecraft.exe', source: 'Startmenü', folder: 'XboxGames\\Minecraft' })!,
    );
    expect(xbox).toMatchObject({ kind: 'game' });
    const obs = scan.describeKind(scan.normalizeCandidate({ name: 'OBS Studio', target: 'C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe', source: 'Startmenü' })!);
    expect(obs).toMatchObject({ kind: 'program', name: 'OBS Studio' });
    const office = scan.describeKind(scan.normalizeCandidate({ name: 'OpenOffice Writer', target: 'C:\\Program Files (x86)\\OpenOffice 4\\program\\swriter.exe', source: 'Startmenü' })!);
    expect(office).toMatchObject({ kind: 'program' });
  });

  it('entfernt Duplikate und behält Einträge mit anderen Argumenten', () => {
    const list = scan.dedupeCandidates([
      { target: 'C:\\Games\\Foo\\foo.exe', args: '' },
      { target: 'c:\\games\\foo\\FOO.EXE', args: '' },
      { target: 'C:\\Games\\Foo\\foo.exe', args: '--fullscreen' },
      { target: 'C:\\Games\\Bar\\bar.exe', args: '' },
    ]);
    expect(list).toHaveLength(3);
  });

  it('filtert rohe Kandidaten (wie von der Oberfläche erwartet)', () => {
    const out = scan.filterCandidates([
      { name: 'Steam', target: 'C:\\Program Files (x86)\\Steam\\steam.exe', source: 'Startmenü' },
      { name: 'Steam', target: 'C:\\Program Files (x86)\\Steam\\steam.exe', source: 'Desktop-Verknüpfung' },
      { name: 'Uninstall Steam', target: 'C:\\Program Files (x86)\\Steam\\uninstall.exe', source: 'Startmenü' },
      { name: 'Discord', target: 'C:\\Users\\x\\Discord\\Discord.exe', args: '', source: 'Startmenü' },
      { name: 'X', target: 'D:\\nicht\\vorhanden.lnk', source: 'Startmenü' },
      { name: 'Fehler', target: '', source: 'Startmenü' },
    ]);
    expect(out.map((a) => a.name)).toEqual(['Steam', 'Discord']);
    expect(out[0].target).toBe('C:\\Program Files (x86)\\Steam\\steam.exe');
  });

  it('erkennt bereits vorhandene Einträge unabhängig von Groß-/Kleinschreibung und Argumenten', () => {
    const items = [{ id: 'a', path: 'C:\\Games\\Foo\\foo.exe', args: '' }, { id: 'b', path: 'C:\\Games\\Bar\\bar.exe', args: '--x' }];
    expect(scan.findExisting(items, { target: 'c:\\games\\foo\\FOO.EXE', args: '' })).toMatchObject({ id: 'a' });
    expect(scan.findExisting(items, { target: 'C:\\Games\\Bar\\bar.exe', args: '' })).toBeNull();
    expect(scan.findExisting(items, { target: 'C:\\Games\\Bar\\bar.exe', args: '--x' })).toMatchObject({ id: 'b' });
    expect(scan.findExisting(items, { target: 'C:\\Games\\Neu\\neu.exe', args: '' })).toBeNull();
  });

  it('erkennt Rausch-Namen von Deinstallern', () => {
    expect(scan.isNoiseName('Uninstall Roblox')).toBe(true);
    expect(scan.isNoiseName('Steam – Update')).toBe(true);
    expect(scan.isNoiseName('Roblox (crash report)')).toBe(true);
    expect(scan.isNoiseName('OBS Studio')).toBe(false);
  });
});
