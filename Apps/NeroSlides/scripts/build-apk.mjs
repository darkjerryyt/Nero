// Baut eine signierte Android-APK für eine Nero-App ohne Gradle:
//   1. Mobile-Web-Build der App (eigenständige index.html)
//   2. aapt2: Ressourcen kompilieren + APK-Shell verknüpfen
//   3. javac + d8: gemeinsame Java-Brücke (Tools/android/MainActivity.java) → classes.dex
//   4. classes.dex + Web-App in die APK einfügen
//   5. zipalign + apksigner (Debug-Schlüssel) → Releases/Android/<name>.apk
//
// Aufruf: node Tools/build-apk.mjs --app nerotext [--skip-web]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Lokale Kopie des APK-Builders für NeroSlides (nutzt die korrigierte Java-Brücke
// in Apps/NeroSlides/android/MainActivity.java).
const scriptDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const appDirLocal = path.resolve(scriptDir, '..');
const root = path.resolve(appDirLocal, '../..');
const toolsDir = path.join(root, 'Tools');
const localJava = path.join(appDirLocal, 'android', 'MainActivity.java');
const cfg = JSON.parse(fs.readFileSync(path.join(toolsDir, 'apps.json'), 'utf8'));

const args = process.argv.slice(2);
const appIdx = args.indexOf('--app');
const appId = appIdx >= 0 ? args[appIdx + 1] : null;
if (!appId) {
  console.error('Aufruf: node Tools/build-apk.mjs --app <appId> [--skip-web]');
  process.exit(1);
}
const app = cfg.apps.find((a) => a.id === appId);
if (!app) {
  console.error(`Unbekannte App: ${appId}. Bekannt: ${cfg.apps.map((a) => a.id).join(', ')}`);
  process.exit(1);
}
const skipWeb = args.includes('--skip-web');
const isWin = process.platform === 'win32';
if (app.id !== 'neroslides') {
  console.error('Dieses Skript ist auf die App neroslides zugeschnitten.');
  process.exit(1);
}
const appDir = appDirLocal;

const sdkCandidates = [
  process.env.ANDROID_SDK_ROOT,
  process.env.ANDROID_HOME,
  path.join(toolsDir, '.android-sdk'),
].filter(Boolean);
const sdk = sdkCandidates.find((p) => fs.existsSync(path.join(p, 'build-tools')));
if (!sdk) {
  console.error('[build-apk] FEHLER: Android-SDK nicht gefunden (ANDROID_SDK_ROOT setzen oder Tools/.android-sdk anlegen).');
  process.exit(1);
}
const buildToolsRoot = path.join(sdk, 'build-tools');
const buildToolsVersion = fs.readdirSync(buildToolsRoot).sort().pop();
const buildTools = path.join(buildToolsRoot, buildToolsVersion);
const platformsRoot = path.join(sdk, 'platforms');
const platform = fs.readdirSync(platformsRoot).filter((p) => p.startsWith('android-')).sort().pop();
const androidJar = path.join(platformsRoot, platform, 'android.jar');
const tool = (name) => path.join(buildTools, isWin ? `${name}.exe` : name);
const bat = (name) => path.join(buildTools, isWin ? `${name}.bat` : name);

function fail(msg) {
  console.error(`\n[build-apk] FEHLER: ${msg}`);
  process.exit(1);
}

function run(label, cmd, cmdArgs, opts = {}) {
  console.log(`[build-apk] ${label}`);
  const res = spawnSync(cmd, cmdArgs, {
    stdio: 'inherit',
    shell: opts.shell ?? false,
    cwd: opts.cwd ?? root,
    env: process.env,
  });
  if (res.error) fail(`${label}: ${res.error.message}`);
  if (res.status !== 0) fail(`${label} fehlgeschlagen (Exit ${res.status})`);
}

for (const f of [androidJar, tool('aapt2'), tool('zipalign'), bat('apksigner'), bat('d8')]) {
  if (!fs.existsSync(f)) fail(`Android-SDK unvollständig: ${f} fehlt.`);
}

let javaHome = process.env.JAVA_HOME;
if (!javaHome) {
  const probe = spawnSync('java', ['-XshowSettings:properties', '-version'], { encoding: 'utf8' });
  const m = /java\.home = (.+)/.exec((probe.stderr || '') + (probe.stdout || ''));
  if (m) javaHome = m[1].trim();
}
const jdkBin = javaHome ? path.join(javaHome, 'bin') : '';
const jdkTool = (name) => {
  const exe = path.join(jdkBin, isWin ? `${name}.exe` : name);
  return fs.existsSync(exe) ? exe : name;
};
const keytool = jdkTool('keytool');
const jarTool = jdkTool('jar');

/* 1) Web-App bauen */
if (!skipWeb) {
  run('Mobile Web-App bauen (npm run build:mobile)', 'npm', ['run', 'build:mobile'], {
    shell: isWin,
    cwd: appDir,
  });
}
const webIndex = path.join(appDir, 'dist-mobile', 'index.html');
if (!fs.existsSync(webIndex)) fail(`Mobile Web-App fehlt: ${webIndex}`);
const webHtml = fs.readFileSync(webIndex, 'utf8');
if (/(?:src|href)="(?!data:|#|blob:)/.test(webHtml)) {
  fail('dist-mobile/index.html enthält externe Referenzen. Bitte build:mobile mit Inline-Schritt prüfen.');
}

/* 2) Icons und Android-Ressourcen */
const resSrc = path.join(toolsDir, 'android-res', app.id);
if (!fs.existsSync(path.join(resSrc, 'mipmap-xxxhdpi', 'ic_launcher.png'))) {
  run('Icons erzeugen', 'node', [path.join(toolsDir, 'make-icons.mjs')]);
}

const work = path.join(toolsDir, '.apk-build', app.id);
fs.rmSync(work, { recursive: true, force: true });
const resDir = path.join(work, 'res');
fs.mkdirSync(path.join(resDir, 'values'), { recursive: true });
fs.writeFileSync(
  path.join(resDir, 'values', 'strings.xml'),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n  <string name="app_name">${app.name.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</string>\n</resources>\n`,
  'utf8',
);
for (const density of fs.readdirSync(resSrc)) {
  const target = path.join(resDir, density);
  fs.mkdirSync(target, { recursive: true });
  fs.copyFileSync(path.join(resSrc, density, 'ic_launcher.png'), path.join(target, 'ic_launcher.png'));
}

/* 3) Manifest */
const allPackages = [...cfg.apps.map((a) => a.package), ...cfg.existing.map((a) => a.package)];
const queries = allPackages.map((p) => `    <package android:name="${p}" />`).join('\n');
const manifest = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="${app.package}"
    android:versionCode="${app.versionCode}"
    android:versionName="${app.androidVersion ?? app.version}">
  <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="34" />
  <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />
  <queries>
${queries}
  </queries>
  <application
      android:label="@string/app_name"
      android:icon="@mipmap/ic_launcher"
      android:theme="@android:style/Theme.Material.NoActionBar"
      android:allowBackup="false"
      android:hardwareAccelerated="true"
      android:supportsRtl="true"
      android:usesCleartextTraffic="false">
    <activity
        android:name="app.nero.runtime.MainActivity"
        android:exported="true"
        android:configChanges="orientation|screenSize|keyboardHidden|uiMode|screenLayout|smallestScreenSize"
        android:windowSoftInputMode="adjustResize">
      <intent-filter>
        <action android:name="android.intent.action.MAIN" />
        <category android:name="android.intent.category.LAUNCHER" />
      </intent-filter>
    </activity>
  </application>
</manifest>
`;
const manifestFile = path.join(work, 'AndroidManifest.xml');
fs.writeFileSync(manifestFile, manifest, 'utf8');

/* 4) aapt2 */
const resZip = path.join(work, 'res.zip');
run('Ressourcen kompilieren (aapt2)', tool('aapt2'), ['compile', '--dir', resDir, '-o', resZip]);
const unsignedApk = path.join(work, 'unsigned.apk');
run('APK-Shell verknüpfen (aapt2)', tool('aapt2'), [
  'link',
  '-o', unsignedApk,
  '-I', androidJar,
  '--manifest', manifestFile,
  '--min-sdk-version', '26',
  '--target-sdk-version', '34',
  '--version-code', String(app.versionCode),
  '--version-name', app.androidVersion ?? app.version,
  '--auto-add-overlay',
  resZip,
]);

/* 5) Java → dex */
const classesDir = path.join(work, 'classes');
const dexDir = path.join(work, 'dex');
fs.mkdirSync(classesDir, { recursive: true });
fs.mkdirSync(dexDir, { recursive: true });
run('Java kompilieren (javac)', 'javac', [
  '--release', '11',
  '-encoding', 'UTF-8',
  '-classpath', androidJar,
  '-d', classesDir,
  localJava,
]);
const classesJar = path.join(work, 'classes.jar');
run('Klassen archivieren (jar)', jarTool, ['--create', '--file', classesJar, '-C', classesDir, '.']);
run('Bytecode nach Dalvik (d8)', bat('d8'), ['--lib', androidJar, '--min-api', '26', '--output', dexDir, classesJar], {
  shell: isWin,
});

/* 6) Assets + dex in die APK */
const apkContent = path.join(work, 'apk-content');
const assetApp = path.join(apkContent, 'assets', 'app');
fs.mkdirSync(assetApp, { recursive: true });
fs.copyFileSync(webIndex, path.join(assetApp, 'index.html'));
fs.copyFileSync(path.join(dexDir, 'classes.dex'), path.join(apkContent, 'classes.dex'));
run('classes.dex und Web-App einfügen (jar)', jarTool, ['--update', '--file', unsignedApk, '-C', apkContent, '.']);

/* 7) Ausrichten + signieren */
const alignedApk = path.join(work, 'aligned.apk');
run('APK ausrichten (zipalign)', tool('zipalign'), ['-f', '-p', '4', unsignedApk, alignedApk]);

const keysDir = path.join(toolsDir, 'keys');
fs.mkdirSync(keysDir, { recursive: true });
const keystore = path.join(keysDir, 'nero-debug.keystore');
if (!fs.existsSync(keystore)) {
  run('Debug-Schlüssel erzeugen', keytool, [
    '-genkeypair', '-keystore', keystore, '-storepass', 'android', '-keypass', 'android',
    '-alias', 'androiddebugkey', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
    '-dname', 'CN=Nero Ecosystem Debug,O=Nero Ecosystem,C=DE',
  ]);
}

const outDir = path.join(root, 'Releases', 'Android');
fs.mkdirSync(outDir, { recursive: true });
const apkOut = path.join(outDir, app.apk);
run('APK signieren (apksigner)', bat('apksigner'), [
  'sign',
  '--ks', keystore,
  '--ks-pass', 'pass:android',
  '--key-pass', 'pass:android',
  '--ks-key-alias', 'androiddebugkey',
  '--min-sdk-version', '26',
  '--v1-signing-enabled', 'true',
  '--v2-signing-enabled', 'true',
  '--v3-signing-enabled', 'true',
  '--out', apkOut,
  alignedApk,
], { shell: isWin });
run('APK-Signatur prüfen (apksigner)', bat('apksigner'), ['verify', '--verbose', '--print-certs', apkOut], {
  shell: isWin,
});

const badging = spawnSync(tool('aapt2'), ['dump', 'badging', apkOut], { encoding: 'utf8' });
const pkgLine = (badging.stdout || '').split(/\r?\n/).slice(0, 3).join(' | ');
const size = fs.statSync(apkOut).size;
console.log(`\n[build-apk] Fertig: ${apkOut}`);
console.log(`[build-apk] ${(size / 1024).toFixed(0)} KB | ${pkgLine}`);
