#!/usr/bin/env node
/**
 * Veröffentlicht die aktuellen Nero-Installer als GitHub-Release (Tag "updates").
 *
 *   node Tools/publish-github-release.mjs --build                    Manifest Releases/github/updates.json neu erzeugen
 *   node Tools/publish-github-release.mjs --publish                  Manifest + Pakete nach GitHub hochladen
 *   node Tools/publish-github-release.mjs --publish --make-public    dito; stellt ein privates Repository vorher öffentlich
 *
 * Quelle der Paket-Metadaten: Apps/NeroLauncher/electron/apps.cjs, release-notes.cjs,
 * Releases/Windows/ und Releases/SHA256SUMS.txt. Token: Umgebungsvariable GH_TOKEN oder
 * Git-Credential-Manager (github.com). Die Update-Adresse bleibt:
 *   https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'darkjerryyt/Nero';
const TAG = 'updates';
const RELEASE_NAME = 'Nero Updates – Update-Quelle';
const RELEASE_BODY =
  'Aktuelle Windows-Installer für das Nero Ecosystem: 17 Pakete (Nero Launcher 2.7.0, NeroLight 1.0.0, NeroRetro 1.0.0, NeroControl 1.2.0, ' +
  'NeroMonitor 1.2.0, NeroText/NeroTabelle/NeroNotizen/NeroSlides 2.1.0, NeroEdit 1.1.0, ' +
  'NeroPing/NeroInput/NeroGameHub/NeroStorage/NeroReplay 1.1.0, NeroCut 0.3.1, NeroPrint 1.1.0) sowie 13 Vorgängerversionen ' +
  'für den Rollback. Der Nero Launcher liest `updates.json`; jede Datei wird vor der Installation per SHA-256 geprüft. ' +
  'Die frühere Freebuff-Adresse wird seit 29.12.2026 auf GitHub Releases umgeleitet; Launcher 2.2.0–2.5.0 holen ' +
  'ihre Updates deshalb automatisch hier. Eine gespeicherte alte Freebuff-Standardadresse ersetzt Launcher 2.6.0 ' +
  'automatisch. Die Installer sind unsigniert (SmartScreen kann nachfragen).';
const DOWNLOAD_BASE = `https://github.com/${REPO}/releases/download/${TAG}/`;
const MANIFEST_PATH = path.join(ROOT, 'Releases', 'github', 'updates.json');
const RELEASES_DIR = path.join(ROOT, 'Releases', 'Windows');
const MODE = process.argv.includes('--publish') ? 'publish' : process.argv.includes('--build') ? 'build' : '';
const MAKE_PUBLIC = process.argv.includes('--make-public');

const launcherPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'Apps/NeroLauncher/package.json'), 'utf8'));
const LAUNCHER_VERSION = String(launcherPkg.version);
const LAUNCHER_FILE = `NeroLauncher-Setup-${LAUNCHER_VERSION}.exe`;
const launcherApps = require(path.join(ROOT, 'Apps/NeroLauncher/electron/apps.cjs'));
const releaseNotes = require(path.join(ROOT, 'Apps/NeroLauncher/electron/release-notes.cjs'));
const EXPECTED_APPS = 1 + launcherApps.length;

/** Vorgängerversionen für den Cloud-Rollback (müssen in Releases/Windows/ liegen). */
const PREVIOUS = {
  nerolauncher: { version: '2.6.0', file: 'NeroLauncher-Setup-2.6.0.exe' },
  nerotext: { version: '2.0.3', file: 'NeroText-Setup-2.0.3.exe' },
  nerotabelle: { version: '2.0.3', file: 'NeroTabelle-Setup-2.0.3.exe' },
  neronotizen: { version: '2.0.0', file: 'NeroNotizen-Setup-2.0.0.exe' },
  neroslides: { version: '2.0.3', file: 'NeroSlides-Setup-2.0.3.exe' },
  neroedit: { version: '1.0.0', file: 'NeroEdit-Setup-1.0.0.exe' },
  nerocontrol: { version: '1.1.0', file: 'NeroControl-Setup-1.1.0.exe' },
  neromonitor: { version: '1.1.0', file: 'NeroMonitor-Setup-1.1.0.exe' },
  neroping: { version: '1.0.0', file: 'NeroPing-Setup-1.0.0.exe' },
  neroinput: { version: '1.0.0', file: 'NeroInput-Setup-1.0.0.exe' },
  nerogamehub: { version: '1.0.0', file: 'NeroGameHub-Setup-1.0.0.exe' },
  nerostorage: { version: '1.0.0', file: 'NeroStorage-Setup-1.0.0.exe' },
  neroreplay: { version: '1.0.0', file: 'NeroReplay-Setup-1.0.0.exe' },
};

function readChecksums() {
  const map = new Map();
  const text = fs.readFileSync(path.join(ROOT, 'Releases', 'SHA256SUMS.txt'), 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const m = /^([a-f0-9]{64}) \*?(.+)$/.exec(line.trim());
    if (m) map.set(m[2].replace(/^Windows\//, ''), m[1]);
  }
  return map;
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function notesFor(appId, version) {
  const history = releaseNotes[appId];
  const entry = Array.isArray(history) ? history.find((e) => e.version === version) : null;
  if (!entry) return '';
  return (entry.notes || []).join(' ').slice(0, 2000);
}

function packageInfo(appId, name, version, file) {
  const full = path.join(RELEASES_DIR, file);
  const st = fs.statSync(full);
  return { appId, name, version, file, size: st.size, full };
}

async function buildManifest() {
  const checksums = readChecksums();
  const entries = [];
  const items = [
    { appId: 'nerolauncher', name: 'Nero Launcher', version: LAUNCHER_VERSION, file: LAUNCHER_FILE },
    ...launcherApps.map((a) => ({
      appId: a.id,
      name: a.name,
      version: a.version,
      file: a.portable ? a.portableExe : a.installer,
    })),
  ];
  const now = Date.now();
  for (const item of items) {
    const info = packageInfo(item.appId, item.name, item.version, item.file);
    const sha256 = await sha256File(info.full);
    const listed = checksums.get(info.file);
    if (!listed) throw new Error(`Kein Eintrag in SHA256SUMS.txt: ${info.file}`);
    if (listed !== sha256) throw new Error(`SHA-256 weicht von SHA256SUMS.txt ab: ${info.file}`);
    const prevDef = PREVIOUS[item.appId];
    let previous = null;
    if (prevDef) {
      const prevInfo = packageInfo(item.appId, item.name, prevDef.version, prevDef.file);
      const prevSha = await sha256File(prevInfo.full);
      const prevListed = checksums.get(prevInfo.file);
      if (!prevListed) throw new Error(`Kein Eintrag in SHA256SUMS.txt: ${prevInfo.file}`);
      if (prevListed !== prevSha) throw new Error(`SHA-256 weicht von SHA256SUMS.txt ab: ${prevInfo.file}`);
      previous = {
        version: prevDef.version,
        file: prevDef.file,
        sha256: prevSha,
        size: prevInfo.size,
        uploadedAt: now,
        notes: notesFor(item.appId, prevDef.version),
        url: DOWNLOAD_BASE + encodeURIComponent(prevDef.file),
      };
    }
    entries.push({
      appId: item.appId,
      name: item.name,
      version: item.version,
      file: info.file,
      sha256,
      size: info.size,
      uploadedAt: now,
      notes: notesFor(item.appId, item.version),
      url: DOWNLOAD_BASE + encodeURIComponent(info.file),
      previous,
    });
  }
  const manifest = { schema: 1, generatedAt: now, apps: entries };
  fs.mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return manifest;
}

async function validateManifest(manifest) {
  if (!manifest || manifest.schema !== 1 || !Array.isArray(manifest.apps) || manifest.apps.length !== EXPECTED_APPS) {
    throw new Error(`Manifest ungültig (Schema 1 mit ${EXPECTED_APPS} Apps erwartet).`);
  }
  const checksums = readChecksums();
  const files = new Set();
  const seen = new Set();
  for (const entry of manifest.apps) {
    if (seen.has(entry.appId)) throw new Error(`Doppelte App: ${entry.appId}`);
    seen.add(entry.appId);
    for (const pkg of [entry, ...(Array.isArray(entry.previous) ? entry.previous : entry.previous ? [entry.previous] : [])]) {
      if (!pkg || !pkg.file || !/^[A-Za-z0-9._ ()+-]{1,200}\.exe$/i.test(pkg.file)) throw new Error(`Ungültige Datei in Manifest: ${pkg && pkg.file}`);
      if (pkg.url !== DOWNLOAD_BASE + encodeURIComponent(pkg.file)) throw new Error(`Unerwartete URL für ${pkg.file}`);
      const full = path.join(RELEASES_DIR, pkg.file);
      const st = fs.statSync(full);
      if (st.size !== pkg.size) throw new Error(`Größe weicht ab: ${pkg.file}`);
      const sha = await sha256File(full);
      if (sha !== pkg.sha256) throw new Error(`SHA-256 weicht ab: ${pkg.file}`);
      if (checksums.get(pkg.file) !== pkg.sha256) throw new Error(`SHA256SUMS.txt passt nicht zum Manifest: ${pkg.file}`);
      files.add(pkg.file);
    }
  }
  return [...files];
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function httpsJsonOnce(method, urlPath, token, body) {
  return new Promise((resolve, reject) => {
    const payload = body ? Buffer.from(JSON.stringify(body)) : null;
    const req = https.request(
      {
        method,
        hostname: 'api.github.com',
        path: urlPath,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'nero-updates-publisher',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}),
        },
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          let parsed = null;
          try {
            parsed = data ? JSON.parse(data) : null;
          } catch {
            parsed = data;
          }
          resolve({ status: res.statusCode, data: parsed });
        });
      },
    );
    req.setTimeout(30000, () => req.destroy(new Error('Zeitüberschreitung (30 s)')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

/** GET wird bei Netzwerkfehlern und 5xx bis zu dreimal wiederholt; andere Methoden einmal. */
async function httpsJson(method, urlPath, token, body) {
  const tries = method === 'GET' ? 3 : 1;
  for (let i = 1; ; i++) {
    try {
      const res = await httpsJsonOnce(method, urlPath, token, body);
      if (method === 'GET' && res.status >= 500 && i < tries) {
        await sleep(1500 * i);
        continue;
      }
      return res;
    } catch (e) {
      if (i >= tries) throw e;
      await sleep(1500 * i);
    }
  }
}

function getToken() {
  if (process.env.GH_TOKEN && process.env.GH_TOKEN.trim()) return process.env.GH_TOKEN.trim();
  const out = execFileSync('git', ['credential', 'fill'], {
    input: 'protocol=https\nhost=github.com\n\n',
    env: { ...process.env, GCM_INTERACTIVE: 'Never', GIT_TERMINAL_PROMPT: '0' },
    encoding: 'utf8',
  });
  const m = /^password=(.+)$/m.exec(out);
  if (!m) throw new Error('Kein GitHub-Token gefunden (GH_TOKEN setzen oder mit git credential login anmelden).');
  return m[1].trim();
}

function uploadAsset(uploadUrl, filePath, token, assetName) {
  const stat = fs.statSync(filePath);
  const name = assetName || path.basename(filePath);
  return new Promise((resolve, reject) => {
    const u = new URL(uploadUrl);
    u.searchParams.set('name', name);
    const req = https.request(
      {
        method: 'POST',
        hostname: u.hostname,
        path: u.pathname + u.search,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'nero-updates-publisher',
          'Content-Type': 'application/octet-stream',
          'Content-Length': stat.size,
        },
      },
      (res) => {
        let data = '';
        res.setEncoding('utf8');
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          let parsed = null;
          try {
            parsed = data ? JSON.parse(data) : null;
          } catch {
            parsed = data;
          }
          if (res.statusCode === 201 || res.statusCode === 200) resolve(parsed);
          else reject(new Error(`Upload ${name} fehlgeschlagen: HTTP ${res.statusCode} ${typeof parsed === 'string' ? parsed.slice(0, 200) : JSON.stringify(parsed)}`));
        });
      },
    );
    req.on('error', reject);
    const stream = fs.createReadStream(filePath);
    stream.on('error', (e) => req.destroy(e));
    stream.pipe(req);
  });
}

async function listAssets(token, releaseId) {
  const res = await httpsJson('GET', `/repos/${REPO}/releases/${releaseId}/assets?per_page=100`, token);
  if (res.status !== 200 || !Array.isArray(res.data)) throw new Error(`Asset-Liste fehlgeschlagen: HTTP ${res.status}`);
  return res.data;
}

async function publish() {
  const token = getToken();
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  const packageFiles = await validateManifest(manifest);
  const allNames = [...packageFiles, 'updates.json'];

  const repoRes = await httpsJson('GET', `/repos/${REPO}`, token);
  if (repoRes.status !== 200) throw new Error(`Repository ${REPO} nicht erreichbar: HTTP ${repoRes.status} ${JSON.stringify(repoRes.data)}`);
  if (repoRes.data.private) {
    if (!MAKE_PUBLIC) {
      throw new Error(`Repository ${REPO} ist privat. Für öffentliche Downloads öffentlich stellen: --publish --make-public (oder in GitHub: Settings → Danger Zone → Change visibility).`);
    }
    console.log(`Repository ${REPO} ist privat und wird mit --make-public auf öffentlich gestellt ...`);
    const pub = await httpsJson('PATCH', `/repos/${REPO}`, token, { private: false });
    if (pub.status !== 200 || pub.data.private) throw new Error(`Repository konnte nicht öffentlich gestellt werden: HTTP ${pub.status} ${JSON.stringify(pub.data)}`);
  }
  const branch = await httpsJson('GET', `/repos/${REPO}/branches/main`, token);
  if (branch.status !== 200) throw new Error(`Branch main nicht gefunden (HTTP ${branch.status}) – zuerst nach GitHub pushen.`);

  let rel = await httpsJson('GET', `/repos/${REPO}/releases/tags/${TAG}`, token);
  if (rel.status === 404) {
    rel = await httpsJson('POST', `/repos/${REPO}/releases`, token, {
      tag_name: TAG,
      target_commitish: 'main',
      name: RELEASE_NAME,
      body: RELEASE_BODY,
      draft: false,
      prerelease: false,
      make_latest: 'true',
    });
    if (rel.status !== 201) throw new Error(`Release konnte nicht angelegt werden: HTTP ${rel.status} ${JSON.stringify(rel.data)}`);
    console.log(`Release "${TAG}" angelegt.`);
  } else if (rel.status !== 200) {
    throw new Error(`Release-Abfrage fehlgeschlagen: HTTP ${rel.status} ${JSON.stringify(rel.data)}`);
  }
  let release = rel.data;
  if (release.name !== RELEASE_NAME || release.body !== RELEASE_BODY) {
    const upd = await httpsJson('PATCH', `/repos/${REPO}/releases/${release.id}`, token, { name: RELEASE_NAME, body: RELEASE_BODY });
    if (upd.status !== 200) throw new Error(`Release-Text konnte nicht aktualisiert werden: HTTP ${upd.status}`);
    release = upd.data;
    console.log(`Release-Text von "${TAG}" aktualisiert.`);
  }

  const totalBytes = packageFiles.reduce((sum, f) => sum + fs.statSync(path.join(RELEASES_DIR, f)).size, 0) + fs.statSync(MANIFEST_PATH).size;
  console.log(`Ziel: ${allNames.length} Assets (${(totalBytes / 1024 / 1024 / 1024).toFixed(2)} GiB) in Release "${TAG}" (ID ${release.id}).`);

  async function deleteAsset(id) {
    const del = await httpsJson('DELETE', `/repos/${REPO}/releases/assets/${id}`, token);
    if (del.status !== 204 && del.status !== 404) throw new Error(`Asset ${id} konnte nicht gelöscht werden: HTTP ${del.status}`);
    await sleep(700);
  }

  let uploaded = 0;
  async function uploadOne(name) {
    const filePath = name === 'updates.json' ? MANIFEST_PATH : path.join(RELEASES_DIR, name);
    const stat = fs.statSync(filePath);
    const sha = await sha256File(filePath);
    const uploadUrl = release.upload_url.replace('{?name,label}', '');
    const tempPrefix = `${name}.upload-`;
    for (let attempt = 1; attempt <= 8; attempt++) {
      try {
        // Vor jedem Versuch frisch prüfen: abgebrochene "starter"-Assets oder Reste eines
        // Verbindungsabbruchs bereinigen, sonst antwortet GitHub mit 422 already_exists.
        const assets = await listAssets(token, release.id);
        const old = assets.find((a) => a.name === name);
        const temps = assets.filter((a) => a.name.startsWith(tempPrefix)).sort((a, b) => b.id - a.id);
        const oldDigest = String((old && old.digest) || '').toLowerCase();
        const same = !!old && old.state === 'uploaded' && old.size === stat.size && oldDigest === `sha256:${sha}`;
        if (same) {
          for (const t of temps) await deleteAsset(t.id);
          console.log(`  = ${name} unverändert`);
          return;
        }
        const t0 = Date.now();
        // Ersatz für ein vorhandenes Asset: erst vollständig unter temporärem Namen hochladen,
        // dann altes Asset löschen und das neue umbenennen. So fehlt die Datei nie während des Uploads.
        if (!old) {
          const ready = temps.find((t) => t.state === 'uploaded');
          if (ready) {
            const rename = await httpsJson('PATCH', `/repos/${REPO}/releases/assets/${ready.id}`, token, { name });
            if (rename.status !== 200 || rename.data.name !== name) {
              throw new Error(`Umbenennen ${ready.name} → ${name} fehlgeschlagen: HTTP ${rename.status}`);
            }
            for (const t of temps.filter((x) => x.id !== ready.id)) await deleteAsset(t.id);
            console.log(`  ↻ ${name} ersetzt (${(stat.size / 1024 / 1024).toFixed(1)} MB, ID ${ready.id})`);
            uploaded++;
            return;
          }
        }
        for (const t of temps) await deleteAsset(t.id);
        if (old) {
          const tempName = `${tempPrefix}${Date.now()}`;
          const tmp = await uploadAsset(uploadUrl, filePath, token, tempName);
          await deleteAsset(old.id);
          const rename = await httpsJson('PATCH', `/repos/${REPO}/releases/assets/${tmp.id}`, token, { name });
          if (rename.status !== 200 || rename.data.name !== name) {
            throw new Error(`Umbenennen ${tempName} → ${name} fehlgeschlagen: HTTP ${rename.status}`);
          }
          const secs = ((Date.now() - t0) / 1000).toFixed(1);
          console.log(`  ↻ ${name} ersetzt (${(stat.size / 1024 / 1024).toFixed(1)} MB, ${secs}s, ID ${tmp.id})`);
          uploaded++;
          return;
        }
        const res = await uploadAsset(uploadUrl, filePath, token);
        const secs = ((Date.now() - t0) / 1000).toFixed(1);
        console.log(`  ↑ ${name} (${(stat.size / 1024 / 1024).toFixed(1)} MB, ${secs}s, ID ${res && res.id})`);
        uploaded++;
        return;
      } catch (e) {
        console.warn(`  Upload ${name} fehlgeschlagen (${e.message}); Versuch ${attempt + 1}/8 ...`);
        await sleep(Math.min(15000, 2500 * attempt));
      }
    }
    throw new Error(`Upload ${name} fehlgeschlagen nach 8 Versuchen.`);
  }

  // Pakete parallel hochladen (GitHub begrenzt pro Verbindung); das Manifest zuletzt.
  const queue = [...packageFiles];
  const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
    while (queue.length) await uploadOne(queue.shift());
  });
  await Promise.all(workers);
  await uploadOne('updates.json');

  const check = await httpsJson('GET', `/repos/${REPO}/releases/${release.id}`, token);
  if (check.status !== 200) throw new Error(`Abschlussprüfung fehlgeschlagen: HTTP ${check.status}`);
  const assets = new Map((check.data.assets || []).map((a) => [a.name, a]));
  for (const name of allNames) {
    const asset = assets.get(name);
    const expectedSize = fs.statSync(name === 'updates.json' ? MANIFEST_PATH : path.join(RELEASES_DIR, name)).size;
    if (!asset || asset.state !== 'uploaded' || asset.size !== expectedSize) throw new Error(`Abschlussprüfung: Asset ${name} fehlt, ist unvollständig oder hat falsche Größe.`);
  }
  const unexpected = [...assets.keys()].filter((n) => !allNames.includes(n));
  if (unexpected.length) throw new Error(`Unerwartete Assets im Release: ${unexpected.join(', ')}`);
  console.log(`Fertig: ${uploaded} Assets hochgeladen, ${allNames.length} Assets geprüft.`);
  console.log(`Release: ${check.data.html_url}`);
  console.log(`Manifest: ${DOWNLOAD_BASE}updates.json`);
}

if (!MODE) {
  console.error('Aufruf: node Tools/publish-github-release.mjs --build | --publish [--make-public]');
  process.exit(2);
}
try {
  if (MODE === 'build') {
    const manifest = await buildManifest();
    console.log(`Manifest geschrieben: ${MANIFEST_PATH}`);
    console.log(`${manifest.apps.length} Apps, ${manifest.apps.filter((a) => a.previous).length} mit Vorgängerversion.`);
  } else {
    await publish();
  }
} catch (e) {
  console.error(`Fehler: ${e && e.message ? e.message : e}`);
  process.exit(1);
}
