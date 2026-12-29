import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { APPS, APP_BY_ID, appForExtension } from './apps';

const require = createRequire(import.meta.url);
const electronManifest = require('../electron/apps.cjs') as Array<Record<string, unknown>>;

describe('Launcher-Manifest', () => {
  it('enthält die sieben Office-/Bestandsprogramme, NeroLight und die acht Gaming-Programme', () => {
    expect(APPS.map((a) => a.id)).toEqual([
      'nerotext',
      'nerotabelle',
      'neronotizen',
      'neroslides',
      'neroedit',
      'nerocut',
      'neroprint',
      'nerocontrol',
      'neromonitor',
      'neroping',
      'neroinput',
      'nerogamehub',
      'nerostorage',
      'neroreplay',
      'neroretro',
      'nerolight',
    ]);
  });

  it('führt NeroLight als eigenes Windows-Programm (nicht als Gaming-App)', () => {
    const app = APP_BY_ID.nerolight;
    expect(app).toBeTruthy();
    expect(app.version).toBe('1.0.0');
    expect(app.packageName).toBe('app.nero.light');
    expect(app.installer).toBe('NeroLight-Setup-1.0.0.exe');
    expect(app.apk).toBe('');
    expect(app.extensions).toEqual([]);
  });

  it('führt die Gaming-Programme mit passenden Versionen und Installern', () => {
    const id = ['nerocontrol', 'neromonitor', 'neroping', 'neroinput', 'nerogamehub', 'nerostorage', 'neroreplay', 'neroretro'];
    for (const appId of id) {
      const app = APP_BY_ID[appId];
      expect(app, appId).toBeTruthy();
      const expectedVersion = appId === 'nerocontrol' || appId === 'neromonitor' ? '1.2.0' : appId === 'neroretro' ? '1.0.0' : '1.1.0';
      expect(app.version, appId).toBe(expectedVersion);
      expect(app.packageName, appId).toMatch(/^app\.nero\./);
      expect(app.installer, appId).toBe(`Nero${appId === 'nerocontrol' ? 'Control' : app.name.replace(/^Nero/, '')}-Setup-${expectedVersion}.exe`);
      expect(app.extensions, appId).toEqual([]);
    }
  });

  it('Renderer- und Main-Manifest stimmen überein', () => {
    expect(electronManifest.length).toBe(APPS.length);
    for (const app of APPS) {
      const main = electronManifest.find((m) => m.id === app.id);
      expect(main, `Eintrag für ${app.id}`).toBeTruthy();
      expect(main!.name).toBe(app.name);
      expect(main!.productName).toBe(app.productName);
      expect(main!.packageName).toBe(app.packageName);
      expect(main!.version).toBe(app.version);
      expect(main!.androidVersion).toBe(app.androidVersion);
      expect(main!.installer).toBe(app.installer);
      expect(main!.apk).toBe(app.apk);
      expect(main!.extensions).toEqual(app.extensions);
      expect(main!.portable).toBe(app.portable);
      expect(main!.description).toBe(app.description);
    }
  });

  it('hat eindeutige IDs, Paketnamen und APK-Dateien', () => {
    expect(new Set(APPS.map((a) => a.id)).size).toBe(APPS.length);
    expect(new Set(APPS.map((a) => a.packageName)).size).toBe(APPS.length);
    const apks = APPS.map((a) => a.apk).filter(Boolean);
    expect(new Set(apks).size).toBe(apks.length);
  });

  it('ordnet Dateiendungen der richtigen App zu', () => {
    expect(appForExtension('nerotext')?.id).toBe('nerotext');
    expect(appForExtension('XLSX')?.id).toBe('nerotabelle');
    expect(appForExtension('csv')?.id).toBe('nerotabelle');
    expect(appForExtension('neronotizen')?.id).toBe('neronotizen');
    expect(appForExtension('pptx')?.id).toBe('neroslides');
    expect(appForExtension('neroedit')?.id).toBe('neroedit');
    expect(appForExtension('nerocut')?.id).toBe('nerocut');
    expect(appForExtension('3mf')?.id).toBe('neroprint');
    expect(appForExtension('unbekannt')).toBeUndefined();
  });

  it('findet jede App über die ID', () => {
    for (const app of APPS) expect(APP_BY_ID[app.id]).toBe(app);
  });
});
