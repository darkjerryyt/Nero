import { describe, expect, it } from 'vitest';
import type { ExtraItem, ScanApp } from './launcher-api';
import { filterScanApps, knownKeys, preselect, scanKey } from './scan-extras-state';

const app = (over: Partial<ScanApp>): ScanApp => ({
  name: 'App',
  target: 'C:\\Games\\App\\app.exe',
  args: '',
  kind: 'program',
  source: 'Startmenü',
  folder: '',
  publisher: '',
  already: false,
  ...over,
});

const extra = (path: string, args = ''): ExtraItem => ({
  id: 'x',
  name: 'X',
  path,
  args,
  kind: 'program',
  favorite: false,
  addedAt: 0,
  lastLaunchedAt: null,
  launchCount: 0,
  icon: null,
  exists: true,
  runnable: true,
  running: false,
});

describe('Scan-Dialog-Logik', () => {
  it('bildet Schlüssel unabhängig von Schreibweise, Schrägstrichrichtung und Argument-Leerraum', () => {
    expect(scanKey({ target: 'C:/Games/Foo/Foo.exe', args: '  --x ' })).toBe('c:\\games\\foo\\foo.exe|--x');
    expect(scanKey({ target: 'c:\\games\\foo\\FOO.EXE' })).toBe('c:\\games\\foo\\foo.exe|');
  });

  it('wählt nur neue Einträge vor und überspringt vorhandene (auch mit gleicher EXE ohne Argumente)', () => {
    const known = knownKeys([extra('c:\\games\\foo\\FOO.EXE'), extra('C:\\Games\\Bar\\bar.exe', '--a')]);
    const apps = [
      app({ name: 'Foo', target: 'C:\\Games\\Foo\\foo.exe' }),
      app({ name: 'Bar', target: 'C:\\Games\\Bar\\bar.exe', args: '--a' }),
      app({ name: 'Bar 2', target: 'C:\\Games\\Bar\\bar.exe', args: '--b' }),
      app({ name: 'Neu', target: 'C:\\Games\\Neu\\neu.exe' }),
      app({ name: 'Schon', target: 'C:\\Games\\Alt\\alt.exe', already: true }),
    ];
    const sel = preselect(apps, known);
    expect(sel).toEqual({ 'c:\\games\\bar\\bar.exe|--b': true, 'c:\\games\\neu\\neu.exe|': true });
  });

  it('filtert nach mehreren Wörtern über Name, Pfad, Quelle, Ordner und Hersteller', () => {
    const apps = [
      app({ name: 'Steam', target: 'C:\\Program Files (x86)\\Steam\\steam.exe', source: 'Startmenü', folder: 'Steam', kind: 'game' }),
      app({ name: 'Discord', target: 'C:\\Users\\x\\Discord\\Discord.exe', source: 'Desktop-Verknüpfung' }),
      app({ name: 'OBS Studio', target: 'C:\\Program Files\\obs-studio\\obs64.exe', publisher: 'OBS Project' }),
    ];
    expect(filterScanApps(apps, '').length).toBe(3);
    expect(filterScanApps(apps, '  ').length).toBe(3);
    expect(filterScanApps(apps, 'steam').map((a) => a.name)).toEqual(['Steam']);
    expect(filterScanApps(apps, 'desktop discord').map((a) => a.name)).toEqual(['Discord']);
    expect(filterScanApps(apps, 'obs project').map((a) => a.name)).toEqual(['OBS Studio']);
    expect(filterScanApps(apps, 'gibt-es-nicht')).toEqual([]);
  });
});
