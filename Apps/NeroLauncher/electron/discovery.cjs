'use strict';
/**
 * Reine Hilfsfunktionen für PC-Erkennung (Discovery) und Update-Center.
 * Framework-frei und ohne Dateisystemzugriffe, damit sie unit-testbar sind.
 */

function parseVersion(value) {
  if (Array.isArray(value)) return value.map((n) => Math.max(0, Math.trunc(Number(n) || 0)));
  const m = String(value == null ? '' : value).trim().replace(/^v/i, '').match(/(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.(\d+))?/);
  if (!m) return null;
  const parts = [m[1], m[2], m[3], m[4]].filter((x) => x !== undefined).map((x) => parseInt(x, 10) || 0);
  while (parts.length < 3) parts.push(0);
  return parts;
}

/** Vergleicht zwei Versionsangaben. Liefert -1, 0 oder 1. */
function compareVersions(a, b) {
  const pa = parseVersion(a) || [0, 0, 0];
  const pb = parseVersion(b) || [0, 0, 0];
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

function normalizeText(value) {
  return String(value == null ? '' : value)
    .toLowerCase()
    .replace(/\.exe$/i, '')
    .replace(/[^a-z0-9äöüß]+/g, ' ')
    .trim();
}

/** Liest die Version aus einem Installer-Dateinamen (z. B. `NeroText-Setup-2.0.0.exe`). */
function installerVersionFromName(name) {
  const base = String(name || '').split(/[\\/]/).pop() || '';
  let m = /-Setup-(\d+(?:\.\d+){1,3})\.exe$/i.exec(base);
  if (m) return m[1];
  m = /^NeroCut-(\d+(?:\.\d+){1,3})-win-x64\.exe$/i.exec(base);
  if (m) return m[1];
  m = /-(\d+(?:\.\d+){1,3})(?:-android[^/\\]*)?\.apk$/i.exec(base);
  return m ? m[1] : null;
}

/** Ordnet einen Windows-Anzeigenamen (Registry) einer Nero-App zu. */
function classifyInstallName(displayName, manifest) {
  const dn = normalizeText(displayName);
  if (!dn) return null;
  for (const app of manifest) {
    for (const candidate of [app.productName, app.name]) {
      const n = normalizeText(candidate);
      if (!n) continue;
      if (dn === n || dn.startsWith(n + ' ')) return app.id;
    }
  }
  return null;
}

/** Prüft, ob ein Metadatenfeld den App-Namen enthält. */
function mentionsApp(text, app) {
  const t = normalizeText(text);
  if (!t) return false;
  for (const candidate of [app.productName, app.name]) {
    const n = normalizeText(candidate);
    if (n && (t === n || t.startsWith(n + ' ') || t.includes(' ' + n + ' ') || t.endsWith(' ' + n))) return true;
  }
  return false;
}

/**
 * Ordnet eine EXE anhand ihrer Windows-Versionsinformationen zu.
 * Es wird NICHT ausschließlich auf den Dateinamen vertraut:
 *  - Produktname muss exakt passen, ODER
 *  - Hersteller ist „Nero Ecosystem“ und Produkt/Beschreibung nennt die App.
 * Fremde Anwendungen werden nie als Nero-Programm eingestuft.
 */
function classifyExecutableMeta(meta, manifest) {
  const m = meta || {};
  const product = normalizeText(m.productName);
  const company = normalizeText(m.companyName);
  const isNeroCompany = company === 'nero ecosystem' || company.startsWith('nero ecosystem ');
  for (const app of manifest) {
    const names = [normalizeText(app.productName), normalizeText(app.name)].filter(Boolean);
    if (product && names.includes(product)) {
      // Exakter Produktname aus der Windows-Versionsinfo gilt als Bestätigung.
      // Ältere Builds tragen als Hersteller noch den Electron-Standard („GitHub, Inc.“).
      return { appId: app.id, confirmed: true, reason: 'Produktname' };
    }
  }
  if (isNeroCompany) {
    for (const app of manifest) {
      const fields = [m.productName, m.fileDescription, m.originalFilename, m.internalName];
      if (fields.some((f) => mentionsApp(f, app))) {
        return { appId: app.id, confirmed: true, reason: 'Hersteller + Metadaten' };
      }
    }
    return { appId: null, confirmed: false, reason: 'Nero-Hersteller, aber kein bekanntes Produkt' };
  }
  return { appId: null, confirmed: false, reason: 'Fremde oder fehlende Metadaten' };
}

/** Prüft, ob ein Dateiname auf ein Programm hindeutet (nur Vorauswahl, kein Beweis). */
function filenameHintsApp(fileName, manifest) {
  const base = normalizeText(String(fileName || '').replace(/^.*[\\/]/, ''));
  if (!base) return null;
  for (const app of manifest) {
    const names = [normalizeText(app.productName), normalizeText(app.name)].filter(Boolean);
    if (names.some((n) => base === n || base.startsWith(n + ' '))) return app.id;
  }
  return null;
}

/** Liest eine SHA256SUMS.txt (`<hash>  Windows/Datei.exe` oder `<hash> *Datei`). */
function parseChecksums(text) {
  const map = {};
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^([a-fA-F0-9]{64})\s+\*?(.+)$/.exec(line);
    if (!m) continue;
    const file = m[2].trim().split(/[\\/]/).pop();
    if (file) map[file.toLowerCase()] = m[1].toLowerCase();
  }
  return map;
}

function checksumFor(checksums, fileName) {
  if (!checksums) return null;
  const key = String(fileName || '').split(/[\\/]/).pop().toLowerCase();
  return checksums[key] || null;
}

/** Findet ältere Installer einer App im Release-Ordner (für Rollback). Neuere oder gleiche Versionen sind kein Rollback-Ziel. */
function rollbackCandidates(app, fileNames, currentVersion) {
  const out = [];
  for (const file of fileNames || []) {
    const version = installerVersionFromName(file);
    if (!version) continue;
    const lower = String(file).toLowerCase();
    let matches = false;
    if (app.portable) {
      matches = /^nerocut-.*-win-x64\.exe$/i.test(file);
    } else {
      const prefix = String(app.productName).toLowerCase() + '-setup-';
      matches = lower.startsWith(prefix) && lower.endsWith('.exe');
    }
    if (!matches) continue;
    if (currentVersion && compareVersions(version, currentVersion) >= 0) continue;
    out.push({ file, version });
  }
  const seen = new Set();
  return out
    .sort((a, b) => compareVersions(b.version, a.version))
    .filter((c) => {
      const k = c.version + '|' + c.file.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

/** Programme, die ein Sammel- oder automatisches Update still installieren darf. Der Launcher selbst wird nie still ersetzt. */
function batchUpdateTargets(apps) {
  return (Array.isArray(apps) ? apps : []).filter(
    (a) => a && !a.selfUpdate && a.appId !== 'nerolauncher' && a.updateAvailable && (a.installerAvailable || a.packageFromCloud),
  );
}

/** Erlaubte Adresse für die Cloud-Update-Quelle: HTTPS (HTTP nur auf dem eigenen Rechner). */
function isAllowedUpdateUrl(value) {
  let u;
  try {
    u = new URL(String(value == null ? '' : value).trim());
  } catch {
    return false;
  }
  if (u.username || u.password) return false;
  if (u.protocol === 'https:') return true;
  return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
}

function parseManifestPackage(raw, sourceUrl) {
  if (!raw || typeof raw !== 'object') return null;
  const version = String(raw.version || '').trim();
  if (!/^\d+(?:\.\d+){1,3}$/.test(version)) return null;
  const file = String(raw.file || '').split(/[\\/]/).pop().trim();
  if (!/^[A-Za-z0-9._ ()+-]{1,200}\.exe$/i.test(file)) return null;
  let pkgUrl;
  try {
    pkgUrl = raw.url ? new URL(String(raw.url)) : new URL(file, sourceUrl);
  } catch {
    return null;
  }
  if (!isAllowedUpdateUrl(pkgUrl.toString())) return null;
  const sha = String(raw.sha256 || '').toLowerCase();
  const sizeNum = Number(raw.size);
  return {
    version,
    file,
    url: pkgUrl.toString(),
    sha256: /^[a-f0-9]{64}$/.test(sha) ? sha : null,
    size: Number.isFinite(sizeNum) && sizeNum > 0 ? sizeNum : null,
    uploadedAt: Number.isFinite(Number(raw.uploadedAt)) ? Number(raw.uploadedAt) : null,
    notes: String(raw.notes || '').trim().slice(0, 2000),
  };
}

/**
 * Prüft ein Cloud-Update-Manifest (updates.json) und löst die Paketadressen relativ zur
 * Manifest-Adresse auf. Ungültige Einträge werden übersprungen; nichts wird heruntergeladen.
 * Vorgängerversionen (`previous`) werden für Rollbacks mitgelesen.
 */
function parseUpdateManifest(data, sourceUrl) {
  if (!isAllowedUpdateUrl(sourceUrl)) return { ok: false, error: 'Ungültige Update-Quelle (HTTPS erwartet).' };
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, error: 'Manifest ist kein JSON-Objekt.' };
  if (Number(data.schema) !== 1) return { ok: false, error: 'Unbekanntes Manifest-Format (schema 1 erwartet).' };
  if (!Array.isArray(data.apps)) return { ok: false, error: 'Manifest enthält keine App-Liste.' };
  const apps = [];
  const seen = new Set();
  for (const raw of data.apps) {
    if (!raw || typeof raw !== 'object') continue;
    const appId = String(raw.appId || '').trim();
    if (!/^[a-z0-9_-]{1,40}$/i.test(appId) || seen.has(appId)) continue;
    const version = String(raw.version || '').trim();
    if (!/^\d+(?:\.\d+){1,3}$/.test(version)) continue;
    const file = String(raw.file || '').split(/[\\/]/).pop().trim();
    if (!/^[A-Za-z0-9._ ()+-]{1,200}\.exe$/i.test(file)) continue;
    let pkgUrl;
    try {
      pkgUrl = raw.url ? new URL(String(raw.url)) : new URL(file, sourceUrl);
    } catch {
      continue;
    }
    if (!isAllowedUpdateUrl(pkgUrl.toString())) continue;
    const sha = String(raw.sha256 || '').toLowerCase();
    const sha256 = /^[a-f0-9]{64}$/.test(sha) ? sha : null;
    const sizeNum = Number(raw.size);
    const size = Number.isFinite(sizeNum) && sizeNum > 0 ? sizeNum : null;
    const previous = [];
    for (const prevRaw of Array.isArray(raw.previous) ? raw.previous : raw.previous ? [raw.previous] : []) {
      const prev = parseManifestPackage(prevRaw, sourceUrl);
      if (!prev || prev.version === version || previous.some((p) => p.version === prev.version)) continue;
      previous.push(prev);
    }
    seen.add(appId);
    apps.push({
      appId,
      name: String(raw.name || '').trim().slice(0, 80) || appId,
      version,
      file,
      url: pkgUrl.toString(),
      sha256,
      size,
      uploadedAt: Number.isFinite(Number(raw.uploadedAt)) ? Number(raw.uploadedAt) : null,
      notes: String(raw.notes || '').trim().slice(0, 2000),
      previous,
    });
  }
  if (!apps.length && data.apps.length > 0) return { ok: false, error: 'Keine gültigen Einträge im Manifest.' };
  const generatedAt = Number(data.generatedAt);
  return { ok: true, generatedAt: Number.isFinite(generatedAt) ? generatedAt : null, apps };
}

/**
 * Entscheidet, ob ein Cloud-Eintrag als Paket angeboten wird: nur mit SHA-256-Prüfsumme und nur,
 * wenn er neuer ist als das lokale Angebot (oder lokal gar kein Paket vorhanden ist).
 */
function chooseCloudOffer(entry, localLatestVersion, localAvailable) {
  if (!entry || typeof entry !== 'object') return null;
  if (!/^[a-f0-9]{64}$/.test(String(entry.sha256 || '').toLowerCase())) return null;
  const cmp = compareVersions(entry.version, localLatestVersion || '0.0.0');
  return cmp > 0 || (!localAvailable && cmp >= 0) ? entry : null;
}

/** Wählt den Rollback-Kandidaten: lokale Datei hat Vorrang vor der Cloud-Quelle. */
function pickRollbackCandidate(local, cloud, requestedFile) {
  const loc = Array.isArray(local) ? local : [];
  const cld = Array.isArray(cloud) ? cloud : [];
  const match = (list, wanted) => list.find((c) => c && String(c.file).toLowerCase() === wanted);
  if (requestedFile) {
    const wanted = String(requestedFile).toLowerCase();
    const l = match(loc, wanted);
    if (l) return { file: l.file, version: l.version, source: 'local' };
    const c = match(cld, wanted);
    if (c) return { file: c.file, version: c.version, source: 'cloud', package: c };
    return null;
  }
  if (loc.length) return { file: loc[0].file, version: loc[0].version, source: 'local' };
  if (cld.length) return { file: cld[0].file, version: cld[0].version, source: 'cloud', package: cld[0] };
  return null;
}

/** Verzeichnisse, die ein erweiterter Laufwerksscan nie betritt. */
const SKIP_DIR_NAMES = new Set([
  'windows',
  'winsxs',
  'system32',
  'syswow64',
  'system volume information',
  '$recycle.bin',
  'recovery',
  'perflogs',
  'msocache',
  'node_modules',
  '.git',
  'temp',
  'tmp',
  'cache',
  'cachestorage',
  'packages',
  'windowsapps',
  'onedrivetemp',
  'searchindexer',
]);

function shouldSkipDir(name) {
  const n = String(name || '').toLowerCase();
  if (!n) return true;
  if (n.startsWith('.')) return true;
  if (SKIP_DIR_NAMES.has(n)) return true;
  if (n.startsWith('$')) return true;
  return false;
}

module.exports = {
  parseVersion,
  compareVersions,
  installerVersionFromName,
  classifyInstallName,
  classifyExecutableMeta,
  filenameHintsApp,
  parseChecksums,
  checksumFor,
  rollbackCandidates,
  batchUpdateTargets,
  isAllowedUpdateUrl,
  parseUpdateManifest,
  chooseCloudOffer,
  pickRollbackCandidate,
  shouldSkipDir,
  SKIP_DIR_NAMES,
};
