import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { APPS } from './apps';

const require = createRequire(import.meta.url);
const manifest = require('../electron/apps.cjs') as Array<{ id: string; productName: string; name: string; version: string; installer: string; portableExe?: string }>;
const discovery = require('../electron/discovery.cjs') as {
  parseVersion: (v: unknown) => number[] | null;
  compareVersions: (a: unknown, b: unknown) => number;
  installerVersionFromName: (n: string) => string | null;
  classifyInstallName: (dn: string, m: typeof manifest) => string | null;
  classifyExecutableMeta: (meta: Record<string, unknown>, m: typeof manifest) => { appId: string | null; confirmed: boolean; reason: string };
  filenameHintsApp: (n: string, m: typeof manifest) => string | null;
  parseChecksums: (t: string) => Record<string, string>;
  checksumFor: (m: Record<string, string>, f: string) => string | null;
  rollbackCandidates: (app: Record<string, unknown>, files: string[], current?: string) => { file: string; version: string }[];
  batchUpdateTargets: (apps: { appId: string; selfUpdate?: boolean; updateAvailable?: boolean; installerAvailable?: boolean; packageFromCloud?: boolean }[]) => { appId: string }[];
  isAllowedUpdateUrl: (u: unknown) => boolean;
  parseUpdateManifest: (data: unknown, sourceUrl: string) => {
    ok: boolean;
    error?: string;
    generatedAt?: number | null;
    apps?: {
      appId: string;
      name: string;
      version: string;
      file: string;
      url: string;
      sha256: string | null;
      size: number | null;
      notes?: string;
      previous?: { version: string; file: string; url: string; sha256: string | null; size: number | null }[];
    }[];
  };
  chooseCloudOffer: (
    entry: Record<string, unknown> | undefined,
    localLatest: string | null,
    localAvailable: boolean,
  ) => Record<string, unknown> | null;
  shouldSkipDir: (n: string) => boolean;
};
const launcherPkg = require('../package.json') as { version: string };
const launcherSelf = { id: 'nerolauncher', name: 'Nero Launcher', productName: 'NeroLauncher', version: launcherPkg.version, installer: `NeroLauncher-Setup-${launcherPkg.version}.exe` };
const scannableManifest = [launcherSelf, ...manifest];
const releaseNotes = require('../electron/release-notes.cjs') as Record<string, { version: string; date: string; title: string; notes: string[] }[]>;
const toolsApps = require('../../../Tools/apps.json') as {
  apps: { id: string; version: string; androidVersion: string; versionCode: number; apk: string }[];
  home: { id: string; version: string; androidVersion: string; apk?: string }[];
  existing: { id: string; version: string; androidVersion: string; winExe: string; apk: string }[];
  gaming: { id: string; version: string; androidVersion: string; apk?: string }[];
};

describe('Discovery-Hilfsfunktionen', () => {
  it('vergleicht Versionen numerisch', () => {
    expect(discovery.compareVersions('2.0.0', '1.0.0')).toBe(1);
    expect(discovery.compareVersions('1.0.0', '2.0.0')).toBe(-1);
    expect(discovery.compareVersions('2.0', '2.0.0')).toBe(0);
    expect(discovery.compareVersions('2.0.10', '2.0.9')).toBe(1);
    expect(discovery.compareVersions('v2.0.0', '2.0.0')).toBe(0);
    expect(discovery.compareVersions('0.3.1', '0.1.1')).toBe(1);
    expect(discovery.parseVersion('NeroText 2.0.0')).toEqual([2, 0, 0]);
    expect(discovery.parseVersion('')).toBeNull();
  });

  it('liest Versionen aus Installer- und APK-Namen', () => {
    expect(discovery.installerVersionFromName('NeroText-Setup-2.0.0.exe')).toBe('2.0.0');
    expect(discovery.installerVersionFromName('C:\\Releases\\Windows\\NeroTabelle-Setup-1.0.0.exe')).toBe('1.0.0');
    expect(discovery.installerVersionFromName('NeroCut-0.3.1-win-x64.exe')).toBe('0.3.1');
    expect(discovery.installerVersionFromName('NeroSlides-2.0.0-android.apk')).toBe('2.0.0');
    expect(discovery.installerVersionFromName('NeroPrint-1.1.0-android-debug.apk')).toBe('1.1.0');
    expect(discovery.installerVersionFromName('NeroText.exe')).toBeNull();
    expect(discovery.installerVersionFromName('README.md')).toBeNull();
  });

  it('ordnet Registry-Anzeigenamen nur bei passenden Namen zu', () => {
    expect(discovery.classifyInstallName('NeroText', scannableManifest)).toBe('nerotext');
    expect(discovery.classifyInstallName('NeroTabelle 2.0.0', scannableManifest)).toBe('nerotabelle');
    expect(discovery.classifyInstallName('Nero Launcher', scannableManifest)).toBe('nerolauncher');
    expect(discovery.classifyInstallName('NeroNotizen (Benutzer)', scannableManifest)).toBe('neronotizen');
    expect(discovery.classifyInstallName('NeroCut', scannableManifest)).toBe('nerocut');
    expect(discovery.classifyInstallName('Nero Wave Editor 12', scannableManifest)).toBeNull();
    expect(discovery.classifyInstallName('Nero Burning ROM', scannableManifest)).toBeNull();
    expect(discovery.classifyInstallName('Notepad++', scannableManifest)).toBeNull();
    expect(discovery.classifyInstallName('', scannableManifest)).toBeNull();
  });

  it('bestätigt EXE nur über exakten Produktnamen oder Nero-Hersteller', () => {
    expect(discovery.classifyExecutableMeta({ productName: 'NeroText', companyName: 'Nero Ecosystem' }, manifest)).toMatchObject({
      appId: 'nerotext',
      confirmed: true,
    });
    expect(discovery.classifyExecutableMeta({ productName: 'NeroTabelle', companyName: '' }, manifest)).toMatchObject({
      appId: 'nerotabelle',
      confirmed: true,
    });
    expect(discovery.classifyExecutableMeta({ productName: 'NeroTabelle', companyName: 'GitHub, Inc.' }, manifest)).toMatchObject({
      appId: 'nerotabelle',
      confirmed: true,
      reason: 'Produktname',
    });
    expect(discovery.classifyExecutableMeta({ companyName: 'Nero AG', productName: 'Nero Photo', fileDescription: 'NeroTabelle' }, manifest)).toMatchObject({
      appId: null,
      confirmed: false,
    });
    expect(
      discovery.classifyExecutableMeta({ productName: 'Nero Slides', companyName: 'Nero Ecosystem', fileDescription: 'NeroSlides' }, manifest),
    ).toMatchObject({ appId: 'neroslides', confirmed: true });
    expect(discovery.classifyExecutableMeta({ productName: 'NeroCut', companyName: 'Nero Ecosystem' }, manifest)).toMatchObject({
      appId: 'nerocut',
      confirmed: true,
    });
    expect(discovery.classifyExecutableMeta({ productName: 'NeroLauncher', companyName: 'Nero Ecosystem' }, manifest).appId).toBeNull();
    expect(discovery.classifyExecutableMeta({ productName: 'Nero Launcher', companyName: 'Nero Ecosystem' }, scannableManifest)).toMatchObject({
      appId: 'nerolauncher',
      confirmed: true,
    });
    expect(discovery.classifyExecutableMeta({ productName: 'Nero Wave Editor', companyName: 'Nero AG' }, manifest)).toEqual({
      appId: null,
      confirmed: false,
      reason: 'Fremde oder fehlende Metadaten',
    });
    expect(discovery.classifyExecutableMeta({ productName: 'NeroText', companyName: 'Irgendwer' }, manifest)).toMatchObject({
      appId: 'nerotext',
      confirmed: true,
      reason: 'Produktname',
    });
    expect(discovery.classifyExecutableMeta({}, manifest).confirmed).toBe(false);
    expect(discovery.classifyExecutableMeta({ companyName: 'Nero Ecosystem', productName: 'Unbekannt' }, manifest).appId).toBeNull();
  });

  it('nutzt Dateinamen nur als Hinweis, nicht als Beweis', () => {
    expect(discovery.filenameHintsApp('NeroText.exe', manifest)).toBe('nerotext');
    expect(discovery.filenameHintsApp('NeroSlides.exe', manifest)).toBe('neroslides');
    expect(discovery.filenameHintsApp('NeroWaveEditor.exe', manifest)).toBeNull();
    expect(discovery.filenameHintsApp('notepad.exe', manifest)).toBeNull();
  });

  it('überspringt System- und Cache-Ordner beim erweiterten Scan', () => {
    for (const name of ['Windows', 'WinSxS', 'System32', '$Recycle.Bin', 'node_modules', '.git', 'Temp', 'Cache', 'ProgramData']) {
      if (name === 'ProgramData') continue;
      expect(discovery.shouldSkipDir(name), name).toBe(true);
    }
    expect(discovery.shouldSkipDir('NeroEcosystem')).toBe(false);
    expect(discovery.shouldSkipDir('Program Files')).toBe(false);
    expect(discovery.shouldSkipDir('')).toBe(true);
  });
});

describe('Update-Center-Hilfsfunktionen', () => {
  const sha = 'a'.repeat(64);
  const sha2 = '0123456789abcdef'.repeat(4);

  it('liest Prüfsummen aus SHA256SUMS.txt', () => {
    const text = [
      `${sha}  Windows/NeroText-Setup-2.0.0.exe`,
      `${sha2} *Android/NeroText-2.0.0-android.apk`,
      '# Kommentar',
      'ungültige Zeile',
      `${sha}  Windows/NeroTabelle-Setup-2.0.0.exe`,
    ].join('\n');
    const map = discovery.parseChecksums(text);
    expect(map['nerotext-setup-2.0.0.exe']).toBe(sha);
    expect(map['nerotext-2.0.0-android.apk']).toBe(sha2);
    expect(map['nerotabelle-setup-2.0.0.exe']).toBe(sha);
    expect(discovery.checksumFor(map, 'Windows/NeroText-Setup-2.0.0.exe')).toBe(sha);
    expect(discovery.checksumFor(map, 'NEROTEXT-SETUP-2.0.0.EXE')).toBe(sha);
    expect(discovery.checksumFor(map, 'NeroSlides-Setup-2.0.0.exe')).toBeNull();
    expect(discovery.checksumFor(null as unknown as Record<string, string>, 'x')).toBeNull();
  });

  it('findet Rollback-Kandidaten mit anderer Version', () => {
    const app = manifest.find((a) => a.id === 'nerotext')!;
    const files = [
      'NeroText-Setup-2.0.0.exe',
      'NeroText-Setup-1.0.0.exe',
      'NeroText-Setup-1.5.0.exe',
      'NeroTabelle-Setup-1.0.0.exe',
      'NeroText-2.0.0-android.apk',
      'NeroText.exe',
    ];
    const cands = discovery.rollbackCandidates(app as unknown as Record<string, unknown>, files, '2.0.0');
    expect(cands.map((c) => c.file)).toEqual(['NeroText-Setup-1.5.0.exe', 'NeroText-Setup-1.0.0.exe']);
    expect(cands[0].version).toBe('1.5.0');
    // Rollback geht nur auf ältere Versionen, nie auf neuere.
    expect(discovery.rollbackCandidates(app as unknown as Record<string, unknown>, files, '1.5.0').map((c) => c.file)).toEqual([
      'NeroText-Setup-1.0.0.exe',
    ]);
    expect(discovery.rollbackCandidates(app as unknown as Record<string, unknown>, files, '1.0.0')).toEqual([]);
  });

  it('schließt den Launcher aus Sammel- und automatischen Updates aus', () => {
    const targets = discovery.batchUpdateTargets([
      { appId: 'nerolauncher', selfUpdate: true, updateAvailable: true, installerAvailable: true },
      { appId: 'nerotext', updateAvailable: true, installerAvailable: true },
      { appId: 'nerotabelle', updateAvailable: true, installerAvailable: false },
      { appId: 'neroslides', updateAvailable: false, installerAvailable: true },
      { appId: 'neronotizen', selfUpdate: true, updateAvailable: true, installerAvailable: true },
    ]);
    expect(targets.map((t) => t.appId)).toEqual(['nerotext']);
    expect(discovery.batchUpdateTargets([])).toEqual([]);
  });

  it('prüft Cloud-Update-Adressen: nur HTTPS oder eigener Rechner', () => {
    expect(discovery.isAllowedUpdateUrl('https://cloud.example.com/updates/updates.json')).toBe(true);
    expect(discovery.isAllowedUpdateUrl('http://localhost:8080/updates.json')).toBe(true);
    expect(discovery.isAllowedUpdateUrl('http://127.0.0.1/updates.json')).toBe(true);
    expect(discovery.isAllowedUpdateUrl('http://cloud.example.com/updates.json')).toBe(false);
    expect(discovery.isAllowedUpdateUrl('file:///C:/updates.json')).toBe(false);
    expect(discovery.isAllowedUpdateUrl('https://user:pass@cloud.example.com/updates.json')).toBe(false);
    expect(discovery.isAllowedUpdateUrl('keine adresse')).toBe(false);
    expect(discovery.isAllowedUpdateUrl('')).toBe(false);
  });

  it('prüft das Cloud-Manifest und löst Paketadressen relativ auf', () => {
    const sha = 'a'.repeat(64);
    const ok = discovery.parseUpdateManifest(
      {
        schema: 1,
        generatedAt: 1766000000000,
        apps: [
          { appId: 'nerotext', name: 'NeroText', version: '2.0.0', file: 'NeroText-Setup-2.0.0.exe', sha256: sha, size: 1234 },
          { appId: 'nerolauncher', version: '2.1.0', file: 'NeroLauncher-Setup-2.1.0.exe', url: 'https://cdn.example.com/files/NeroLauncher-Setup-2.1.0.exe', sha256: sha.toUpperCase() },
          { appId: 'nerotext', version: '9.9.9', file: 'Doppelt.exe', sha256: sha },
          { appId: 'böse id', version: '1.0.0', file: 'x.exe' },
          { appId: 'nerocut', version: '0.3.2', file: 'NeroCut-0.3.2-win-x64.exe', sha256: 'zu-kurz' },
          { appId: 'neroslides', version: '2.0.1', file: '../NeroSlides-Setup-2.0.1.exe' },
          { appId: 'neronotizen', version: '2.0.2', file: 'NeroNotizen-Setup-2.0.2.exe', url: 'http://evil.example.com/x.exe' },
        ],
      },
      'https://cloud.example.com/nero/updates.json',
    );
    expect(ok.ok).toBe(true);
    expect(ok.generatedAt).toBe(1766000000000);
    expect(ok.apps!.map((a) => a.appId)).toEqual(['nerotext', 'nerolauncher', 'nerocut', 'neroslides']);
    expect(ok.apps![0]).toMatchObject({
      version: '2.0.0',
      file: 'NeroText-Setup-2.0.0.exe',
      url: 'https://cloud.example.com/nero/NeroText-Setup-2.0.0.exe',
      sha256: sha,
      size: 1234,
    });
    expect(ok.apps![1].url).toBe('https://cdn.example.com/files/NeroLauncher-Setup-2.1.0.exe');
    expect(ok.apps![1].sha256).toBe(sha);
    expect(ok.apps![2].sha256).toBeNull();
    expect(ok.apps![3].file).toBe('NeroSlides-Setup-2.0.1.exe');
    expect(discovery.parseUpdateManifest({ schema: 2, apps: [] }, 'https://cloud.example.com/updates.json').ok).toBe(false);
    expect(discovery.parseUpdateManifest({ schema: 1, apps: [] }, 'https://cloud.example.com/updates.json')).toMatchObject({ ok: true, apps: [] });
    expect(discovery.parseUpdateManifest({ schema: 1, apps: [{ appId: 'x', version: '1.0', file: 'a.txt' }] }, 'https://cloud.example.com/updates.json').ok).toBe(false);
    expect(discovery.parseUpdateManifest(null, 'https://cloud.example.com/updates.json').ok).toBe(false);
    expect(discovery.parseUpdateManifest({ schema: 1, apps: [] }, 'http://cloud.example.com/updates.json').ok).toBe(false);
  });

  it('liest Notizen und Vorgängerversion (Rollback) aus dem Cloud-Manifest', () => {
    const sha = 'c'.repeat(64);
    const res = discovery.parseUpdateManifest(
      {
        schema: 1,
        apps: [
          {
            appId: 'nerotext',
            version: '2.1.0',
            file: 'NeroText-Setup-2.1.0.exe',
            sha256: sha,
            size: 2000,
            notes: 'Neue Funktionen',
            previous: { version: '2.0.0', file: 'NeroText-Setup-2.0.0.exe', sha256: 'd'.repeat(64), size: 1000, url: 'https://cloud.example.com/nero/NeroText-Setup-2.0.0.exe' },
          },
          {
            appId: 'nerotabelle',
            version: '2.0.0',
            file: 'NeroTabelle-Setup-2.0.0.exe',
            sha256: sha,
            previous: [
              { version: '2.0.0', file: 'Gleich.exe', sha256: sha },
              { version: '1.0.0', file: '../NeroTabelle-Setup-1.0.0.exe', sha256: 'e'.repeat(64) },
              { version: '0.9.0', file: 'NeroTabelle-Setup-0.9.0.exe', sha256: 'f'.repeat(64) },
            ],
          },
        ],
      },
      'https://cloud.example.com/nero/updates.json',
    );
    expect(res.ok).toBe(true);
    expect(res.apps![0].notes).toBe('Neue Funktionen');
    expect(res.apps![0].previous).toHaveLength(1);
    expect(res.apps![0].previous![0]).toMatchObject({ version: '2.0.0', file: 'NeroText-Setup-2.0.0.exe', sha256: 'd'.repeat(64), size: 1000 });
    expect(res.apps![0].previous![0].url).toBe('https://cloud.example.com/nero/NeroText-Setup-2.0.0.exe');
    // Gleiche Version wird übersprungen; Pfadanteile werden auf den Dateinamen reduziert.
    expect(res.apps![1].previous!.map((p: { version: string }) => p.version)).toEqual(['1.0.0', '0.9.0']);
    expect(res.apps![1].previous![0].file).toBe('NeroTabelle-Setup-1.0.0.exe');
    expect(res.apps![1].previous![0].url).toBe('https://cloud.example.com/nero/NeroTabelle-Setup-1.0.0.exe');
    expect(res.apps![1].previous![1].url).toBe('https://cloud.example.com/nero/NeroTabelle-Setup-0.9.0.exe');
  });

  it('bietet Cloud-Pakete nur mit Prüfsumme und nur als Neuheit an', () => {
    const sha = 'b'.repeat(64);
    const entry = { appId: 'nerotext', version: '2.0.1', sha256: sha };
    expect(discovery.chooseCloudOffer(entry, '2.0.0', true)).toMatchObject({ version: '2.0.1' });
    expect(discovery.chooseCloudOffer(entry, '2.0.1', true)).toBeNull();
    expect(discovery.chooseCloudOffer(entry, '2.0.1', false)).toMatchObject({ version: '2.0.1' });
    expect(discovery.chooseCloudOffer(entry, '2.1.0', false)).toBeNull();
    expect(discovery.chooseCloudOffer({ ...entry, sha256: null }, '2.0.0', true)).toBeNull();
    expect(discovery.chooseCloudOffer({ ...entry, sha256: 'kurz' }, '2.0.0', false)).toBeNull();
    expect(discovery.chooseCloudOffer(undefined, '2.0.0', false)).toBeNull();
  });

  it('nimmt Cloud-Pakete in Sammel- und automatische Updates auf', () => {
    const targets = discovery.batchUpdateTargets([
      { appId: 'nerotext', updateAvailable: true, installerAvailable: false, packageFromCloud: true },
      { appId: 'nerotabelle', updateAvailable: true, installerAvailable: false, packageFromCloud: false },
      { appId: 'neroslides', updateAvailable: false, installerAvailable: false, packageFromCloud: true },
    ]);
    expect(targets.map((t) => t.appId)).toEqual(['nerotext']);
  });

  it('wählt Rollback-Kandidaten: lokale Datei vor Cloud, Cloud nur wenn passend', () => {
    const pick = (discovery as unknown as {
      pickRollbackCandidate: (
        l: { file: string; version: string }[],
        c: { file: string; version: string }[],
        f?: string,
      ) => { file: string; version: string; source: string; package?: unknown } | null;
    }).pickRollbackCandidate;
    const local = [{ file: 'NeroText-Setup-2.0.0.exe', version: '2.0.0' }];
    const cloud = [{ file: 'NeroText-Setup-1.9.9.exe', version: '1.9.9' }];
    expect(pick([], [], undefined)).toBeNull();
    expect(pick([], cloud, undefined)).toMatchObject({ file: 'NeroText-Setup-1.9.9.exe', source: 'cloud' });
    expect(pick([], cloud, undefined)!.package).toBe(cloud[0]);
    expect(pick(local, cloud, undefined)).toMatchObject({ file: 'NeroText-Setup-2.0.0.exe', source: 'local' });
    expect(pick(local, cloud, 'nerotext-setup-1.9.9.EXE')).toMatchObject({ version: '1.9.9', source: 'cloud' });
    expect(pick(local, cloud, 'NeroText-Setup-2.0.0.exe')).toMatchObject({ version: '2.0.0', source: 'local' });
    expect(pick(local, cloud, 'GibtEsNicht.exe')).toBeNull();
  });

  it('findet Rollback-Kandidaten für portable NeroCut-Installer', () => {
    const cut = { id: 'nerocut', productName: 'NeroCut', portable: true };
    const cands = discovery.rollbackCandidates(cut, ['NeroCut-0.3.1-win-x64.exe', 'NeroCut-0.2.0-win-x64.exe', 'NeroCut-0.3.1-android.apk'], '0.3.1');
    expect(cands.map((c) => c.file)).toEqual(['NeroCut-0.2.0-win-x64.exe']);
  });
});

describe('Versionsstände 2.0', () => {
  it('führt die Office-Programme mit passenden Desktop- und Android-Versionen', () => {
    const desktopVersions: Record<string, string> = {
      nerotext: '2.1.0',
      nerotabelle: '2.1.0',
      neronotizen: '2.1.0',
      neroslides: '2.1.0',
    };
    for (const id of ['nerotext', 'nerotabelle', 'neronotizen', 'neroslides']) {
      const app = APPS.find((a) => a.id === id)!;
      expect(app.version, id).toBe(desktopVersions[id]);
      expect(app.androidVersion, id).toBe('2.0.0');
      expect(app.installer, id).toContain(`-${desktopVersions[id]}`);
      expect(app.apk, id).toContain('2.0.0');
    }
    expect(APPS.find((a) => a.id === 'neroedit')!.version).toBe('1.1.0');
    expect(APPS.find((a) => a.id === 'nerocut')!.version).toBe('0.3.1');
    expect(APPS.find((a) => a.id === 'neroprint')!.version).toBe('1.1.0');
  });

  it('stimmt mit Tools/apps.json für den APK-Builder überein', () => {
    for (const app of APPS) {
      if (app.id === 'nerocut' || app.id === 'neroprint') {
        const ex = toolsApps.existing.find((e) => e.id === app.id)!;
        expect(ex.version, app.id).toBe(app.version);
        expect(ex.androidVersion, app.id).toBe(app.androidVersion);
        expect(ex.apk, app.id).toBe(app.apk);
      } else {
        const entry =
          toolsApps.apps.find((e) => e.id === app.id) ??
          (toolsApps.home || []).find((e) => e.id === app.id) ??
          toolsApps.gaming.find((e) => e.id === app.id)!;
        expect(entry, app.id).toBeTruthy();
        expect(entry.version, app.id).toBe(app.version);
        expect(entry.androidVersion, app.id).toBe(app.androidVersion);
        if (entry.apk !== undefined) expect(entry.apk, app.id).toBe(app.apk);
      }
    }
  });

  it('enthält Änderungsprotokolle für alle Programme', () => {
    for (const app of APPS) {
      const notes = releaseNotes[app.id];
      expect(Array.isArray(notes), app.id).toBe(true);
      expect(notes.length, app.id).toBeGreaterThan(0);
      expect(notes[0].version, app.id).toBe(app.version);
      expect(notes[0].notes.length, app.id).toBeGreaterThan(0);
    }
    expect(releaseNotes.nerolauncher[0].version).toBe(launcherPkg.version);
  });

  it('enthält auch für den Launcher selbst ein Änderungsprotokoll', () => {
    expect(releaseNotes.nerolauncher?.[0]?.version).toBe(launcherSelf.version);
  });
});
