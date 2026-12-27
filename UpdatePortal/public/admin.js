import { APPS } from '/apps-meta.js';
import { Sha256 } from '/sha256.js';

const TOKEN_KEY = 'nero-portal-token';
const CHUNK_BYTES = 40 * 1024 * 1024;
const HASH_SLICE = 4 * 1024 * 1024;

const tokenInput = document.getElementById('token');
const saveTokenBtn = document.getElementById('save-token');
const tokenAlert = document.getElementById('token-alert');
const form = document.getElementById('publish-form');
const appSelect = document.getElementById('app');
const versionInput = document.getElementById('version');
const fileInput = document.getElementById('file');
const notesInput = document.getElementById('notes');
const publishBtn = document.getElementById('publish-btn');
const fileSummary = document.getElementById('file-summary');
const progress = document.getElementById('progress');
const progressLabel = document.getElementById('progress-label');
const progressPct = document.getElementById('progress-pct');
const progressBar = document.getElementById('progress-bar');
const publishAlert = document.getElementById('publish-alert');
const releaseList = document.getElementById('release-list');
const adminSourceUrl = document.getElementById('admin-source-url');
const copyAdminUrl = document.getElementById('copy-admin-url');

const manifestUrl = `${location.origin}/updates.json`;
adminSourceUrl.textContent = manifestUrl;

copyAdminUrl.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(manifestUrl);
    copyAdminUrl.textContent = 'Kopiert ✓';
  } catch {
    copyAdminUrl.textContent = 'Kopieren nicht möglich';
  }
  setTimeout(() => (copyAdminUrl.textContent = 'Kopieren'), 1600);
});

for (const app of APPS) {
  const opt = document.createElement('option');
  opt.value = app.id;
  opt.textContent = app.name;
  appSelect.appendChild(opt);
}

tokenInput.value = localStorage.getItem(TOKEN_KEY) || '';

function getToken() {
  return tokenInput.value.trim();
}

function showAlert(node, message, kind) {
  if (!message) {
    node.hidden = true;
    node.textContent = '';
    node.className = 'alert';
    return;
  }
  node.hidden = false;
  node.textContent = message;
  node.className = `alert ${kind || ''}`.trim();
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(ts) {
  const n = Number(ts);
  if (!n) return '–';
  return new Date(n).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
}

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const token = getToken();
  if (token) headers.set('authorization', `Bearer ${token}`);
  const res = await fetch(path, { ...options, headers });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* keine JSON-Antwort */
  }
  if (res.status === 401) throw new Error('Token fehlt oder ist ungültig.');
  if (!res.ok) throw new Error((data && data.error) || `Server antwortet mit HTTP ${res.status}.`);
  return data || {};
}

async function checkToken() {
  const token = getToken();
  if (!token) {
    localStorage.removeItem(TOKEN_KEY);
    showAlert(tokenAlert, 'Bitte das Portal-Token eingeben.', 'warn');
    return false;
  }
  try {
    await api('/api/admin/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    localStorage.setItem(TOKEN_KEY, token);
    showAlert(tokenAlert, 'Token ist gültig und gespeichert.', 'ok');
    return true;
  } catch (e) {
    showAlert(tokenAlert, e instanceof Error ? e.message : String(e), 'err');
    return false;
  }
}

saveTokenBtn.addEventListener('click', () => void checkToken());

function updateFileSummary() {
  const f = fileInput.files && fileInput.files[0];
  if (!f) {
    fileSummary.textContent = '';
    return;
  }
  fileSummary.textContent = `${f.name} · ${formatBytes(f.size)}`;
}

fileInput.addEventListener('change', updateFileSummary);

function setProgress(show, label, fraction) {
  progress.classList.toggle('show', show);
  if (!show) return;
  const pct = Math.max(0, Math.min(100, Math.round(fraction * 100)));
  progressLabel.textContent = label;
  progressPct.textContent = `${pct} %`;
  progressBar.style.width = `${pct}%`;
}

function setBusy(busy) {
  publishBtn.disabled = busy;
  saveTokenBtn.disabled = busy;
  appSelect.disabled = busy;
  versionInput.disabled = busy;
  fileInput.disabled = busy;
  notesInput.disabled = busy;
}

async function hashFile(file, onProgress) {
  const sha = new Sha256();
  for (let offset = 0; offset < file.size; offset += HASH_SLICE) {
    const end = Math.min(file.size, offset + HASH_SLICE);
    const buf = await file.slice(offset, end).arrayBuffer();
    sha.update(new Uint8Array(buf));
    onProgress(end / file.size);
  }
  return sha.digestHex();
}

async function uploadFile(file, meta, onProgress) {
  const total = Math.max(1, Math.ceil(file.size / CHUNK_BYTES));
  const uploadId = crypto.randomUUID();
  try {
    for (let i = 0; i < total; i++) {
      const start = i * CHUNK_BYTES;
      const end = Math.min(file.size, start + CHUNK_BYTES);
      const chunk = file.slice(start, end);
      const qs = new URLSearchParams({
        upload: uploadId,
        index: String(i),
        total: String(total),
      });
      const res = await api(`/api/admin/chunk?${qs.toString()}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/octet-stream' },
        body: chunk,
      });
      if (!res.ok) throw new Error(res.error || 'Teil konnte nicht hochgeladen werden.');
      onProgress((i + 1) / total, `Teil ${i + 1} von ${total} hochgeladen`);
    }
    const commit = await api('/api/admin/commit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ uploadId, total, ...meta }),
    });
    return commit;
  } catch (e) {
    try {
      await api('/api/admin/abort', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ uploadId }),
      });
    } catch {
      /* Abbruch ist bestmöglich */
    }
    throw e;
  }
}

form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  showAlert(publishAlert, '', '');
  const token = getToken();
  if (!token) {
    showAlert(publishAlert, 'Bitte zuerst das Portal-Token eingeben und prüfen.', 'warn');
    return;
  }
  const appId = appSelect.value;
  const version = versionInput.value.trim();
  const file = fileInput.files && fileInput.files[0];
  const notes = notesInput.value.trim();
  if (!/^\d+(?:\.\d+){1,3}$/.test(version)) {
    showAlert(publishAlert, 'Bitte eine gültige Version angeben (z. B. 2.1.0).', 'warn');
    return;
  }
  if (!file) {
    showAlert(publishAlert, 'Bitte eine Installer-Datei (.exe) wählen.', 'warn');
    return;
  }
  if (!/\.exe$/i.test(file.name)) {
    showAlert(publishAlert, 'Nur Windows-Installer (.exe) werden unterstützt.', 'warn');
    return;
  }
  if (file.name.includes('/') || file.name.includes('\\')) {
    showAlert(publishAlert, 'Der Dateiname darf keinen Pfad enthalten.', 'warn');
    return;
  }
  setBusy(true);
  setProgress(true, 'SHA-256 wird berechnet …', 0);
  try {
    const sha256 = await hashFile(file, (f) => setProgress(true, 'SHA-256 wird berechnet …', f));
    const meta = { appId, version, file: file.name, size: file.size, sha256, notes };
    const result = await uploadFile(file, meta, (f, label) => setProgress(true, label, f));
    setProgress(true, 'Veröffentlicht', 1);
    const entry = result.entry || meta;
    const prevText = entry.previous ? ` Die vorherige Version v${entry.previous.version} bleibt für Rollback erhalten.` : '';
    showAlert(
      publishAlert,
      `${entry.name || appSelect.selectedOptions[0].textContent} ${entry.version || version} wurde veröffentlicht.${prevText} Launcher-Adresse: ${result.manifestUrl || manifestUrl}`,
      'ok',
    );
    form.reset();
    updateFileSummary();
    await loadReleases();
  } catch (e) {
    setProgress(false, '', 0);
    showAlert(publishAlert, e instanceof Error ? e.message : String(e), 'err');
  } finally {
    setBusy(false);
  }
});

async function loadReleases() {
  let data = null;
  try {
    const res = await fetch('/updates.json', { cache: 'no-store' });
    data = await res.json();
  } catch {
    data = { apps: [] };
  }
  const byId = new Map((data.apps || []).map((a) => [a.appId, a]));
  releaseList.textContent = '';
  for (const app of APPS) {
    const entry = byId.get(app.id);
    const row = document.createElement('div');
    row.className = `release-row${entry ? '' : ' empty'}`;
    if (!entry) {
      row.textContent = `${app.name}: noch kein Update veröffentlicht`;
      releaseList.appendChild(row);
      continue;
    }
    const main = document.createElement('div');
    main.className = 'release-main';
    const strong = document.createElement('strong');
    strong.textContent = `${app.name} ${entry.version}`;
    main.appendChild(strong);
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = `${entry.file} · ${formatBytes(entry.size)} · ${formatDate(entry.uploadedAt)} · SHA-256 ${String(entry.sha256 || '').slice(0, 16)}…`;
    main.appendChild(meta);
    if (entry.notes) {
      const notes = document.createElement('div');
      notes.className = 'notes';
      notes.textContent = entry.notes;
      main.appendChild(notes);
    }
    if (entry.previous) {
      const prev = document.createElement('div');
      prev.className = 'meta';
      prev.textContent = `Vorherige Version: v${entry.previous.version} (${entry.previous.file}) – für Rollback verfügbar`;
      main.appendChild(prev);
    }
    row.appendChild(main);
    if (entry.previous) {
      const rb = document.createElement('button');
      rb.type = 'button';
      rb.className = 'btn';
      rb.textContent = `Zurück auf v${entry.previous.version}`;
      rb.addEventListener('click', async () => {
        if (!confirm(`Rollback: ${app.name} wieder auf Version ${entry.previous.version} setzen? Version ${entry.version} bleibt als vorherige Version erhalten.`)) return;
        rb.disabled = true;
        try {
          const r = await api('/api/admin/rollback', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ appId: app.id }),
          });
          showAlert(
            publishAlert,
            `Rollback: ${app.name} ist wieder auf v${r.entry.version}. v${r.entry.previous ? r.entry.previous.version : entry.version} bleibt als vorherige Version erhalten.`,
            'ok',
          );
          await loadReleases();
        } catch (e) {
          rb.disabled = false;
          showAlert(publishAlert, e instanceof Error ? e.message : String(e), 'err');
        }
      });
      row.appendChild(rb);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn danger';
    remove.textContent = 'Entfernen';
    remove.addEventListener('click', async () => {
      if (!confirm(`Update ${app.name} ${entry.version} wirklich von der Seite entfernen?`)) return;
      remove.disabled = true;
      try {
        await api('/api/admin/remove', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ appId: app.id }),
        });
        showAlert(publishAlert, `Update ${app.name} wurde entfernt.`, 'ok');
        await loadReleases();
      } catch (e) {
        remove.disabled = false;
        showAlert(publishAlert, e instanceof Error ? e.message : String(e), 'err');
      }
    });
    row.appendChild(remove);
    releaseList.appendChild(row);
  }
}

void loadReleases();
