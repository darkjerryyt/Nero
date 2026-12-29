/**
 * Nero Update Portal – Cloudflare Worker (Sites).
 *
 * Öffentlich:
 *  - GET /               Download- und Info-Seite
 *  - GET /admin          Seite zum Veröffentlichen von Updates (Token nötig)
 *  - GET /updates.json   Manifest für den Nero Launcher (Schema 1)
 *  - GET /files/<name>    Installer-Download (aus Teilen zusammengesetzt)
 *
 * Admin (Authorization: Bearer <PORTAL_TOKEN>):
 *  - PUT  /api/admin/chunk   Teil eines Uploads ablegen
 *  - POST /api/admin/commit  Upload prüfen und veröffentlichen (optional keepPrevious:false)
 *  - POST /api/admin/abort   Upload-Teile löschen
 *  - POST /api/admin/rollback Auf die vorherige Version zurücksetzen
 *  - POST /api/admin/remove  Veröffentlichtes Update entfernen (samt Vorgängerversion)
 *  - POST /api/admin/check   Token prüfen
 *
 * Pro Programm bleibt standardmäßig eine Vorgängerversion erhalten (Rollback). Erst ein
 * weiterer Upload ersetzt sie; das Manifest liefert sie als `previous` mit. Mit
 * keepPrevious:false im Commit wird die Version ohne Vorgängerversion ersetzt; die Teile
 * der bisherigen Version und ihrer Vorgängerversion werden dann gelöscht.
 *
 * Die Installer liegen in Teilen in R2 (env.FILES), damit auch große Dateien
 * hochgeladen werden können. Die SHA-256-Prüfsumme berechnet der Browser und
 * speichert sie im Manifest; geprüft wird sie beim Launcher vor der Installation.
 * Der Server prüft beim Veröffentlichen Vorhandensein, Größe und den MZ-Header.
 * Nicht mehr referenzierte Upload-Teile werden nach 24 Stunden aufgeräumt.
 */

const APPS = {
  nerolauncher: 'Nero Launcher',
  nerotext: 'NeroText',
  nerotabelle: 'NeroTabelle',
  neronotizen: 'NeroNotizen',
  neroslides: 'NeroSlides',
  neroedit: 'NeroEdit',
  nerocut: 'NeroCut',
  neroprint: 'NeroPrint',
  nerocontrol: 'NeroControl',
  neromonitor: 'NeroMonitor',
  neroping: 'NeroPing',
  neroinput: 'NeroInput',
  nerogamehub: 'NeroGameHub',
  nerostorage: 'NeroStorage',
  neroreplay: 'NeroReplay',
  neroretro: 'NeroRetro',
  nerolight: 'NeroLight',
};

const STATE_KEY = 'portal.json';
const MAX_CHUNK_BYTES = 40 * 1024 * 1024;
const MAX_FILE_BYTES = 400 * 1024 * 1024;
const MAX_PARTS = 16;

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function text(body, status = 200) {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  });
}

function safeEqual(a, b) {
  const ea = new TextEncoder().encode(String(a));
  const eb = new TextEncoder().encode(String(b));
  if (ea.length !== eb.length || ea.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < ea.length; i++) diff |= ea[i] ^ eb[i];
  return diff === 0;
}

function authorized(request, env) {
  const expected = env && typeof env.PORTAL_TOKEN === 'string' ? env.PORTAL_TOKEN.trim() : '';
  if (!expected) return false;
  const header = request.headers.get('authorization') || '';
  if (!header.toLowerCase().startsWith('bearer ')) return false;
  return safeEqual(header.slice(7).trim(), expected);
}

function validVersion(value) {
  const v = String(value || '').trim();
  if (!/^\d+(?:\.\d+){1,3}$/.test(v)) return null;
  return v;
}

function validFile(value) {
  const f = String(value || '').trim();
  if (!/^[A-Za-z0-9._ ()+-]{1,200}\.exe$/i.test(f)) return null;
  return f;
}

function validSha(value) {
  const s = String(value || '').trim().toLowerCase();
  return /^[a-f0-9]{64}$/.test(s) ? s : null;
}

function validUploadId(value) {
  const id = String(value || '').trim();
  return /^[a-f0-9-]{8,64}$/i.test(id) ? id : null;
}

function summaryOf(entry) {
  if (!entry) return null;
  return {
    version: entry.version,
    file: entry.file,
    sha256: entry.sha256,
    size: entry.size,
    uploadedAt: entry.uploadedAt || null,
    notes: entry.notes || '',
  };
}

function publicEntry(entry) {
  return {
    appId: entry.appId,
    name: entry.name,
    version: entry.version,
    file: entry.file,
    sha256: entry.sha256,
    size: entry.size,
    uploadedAt: entry.uploadedAt,
    notes: entry.notes || '',
    previous: summaryOf(entry.previous),
  };
}

function isStoredEntry(entry) {
  return !!(entry && typeof entry === 'object' && Array.isArray(entry.keys) && typeof entry.file === 'string' && typeof entry.version === 'string');
}

/** Alle gespeicherten Dateien: aktuelle Versionen und Vorgängerversionen. */
function fileEntries(state) {
  const list = [];
  for (const e of Object.values(state.entries || {})) {
    list.push(e);
    if (e.previous) list.push(e.previous);
  }
  return list;
}

async function readPortal(env) {
  if (!env || !env.FILES) return { entries: {} };
  try {
    const obj = await env.FILES.get(STATE_KEY);
    if (!obj) return { entries: {} };
    const parsed = JSON.parse(await obj.text());
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { entries: {} };
    const entries = {};
    if (parsed.entries && typeof parsed.entries === 'object') {
      for (const [appId, entry] of Object.entries(parsed.entries)) {
        if (!Object.hasOwn(APPS, appId) || !isStoredEntry(entry)) continue;
        const clean = { ...entry, appId };
        if (isStoredEntry(entry.previous)) {
          const prev = { ...entry.previous };
          delete prev.previous;
          clean.previous = prev;
        } else {
          delete clean.previous;
        }
        entries[appId] = clean;
      }
    }
    return { entries, updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : null };
  } catch {
    return { entries: {} };
  }
}

async function writePortal(env, state) {
  await env.FILES.put(STATE_KEY, JSON.stringify(state), {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
  });
}

function manifestFor(origin, state) {
  const apps = Object.values(state.entries || {}).map((e) => ({
    appId: e.appId,
    name: e.name || APPS[e.appId] || e.appId,
    version: e.version,
    file: e.file,
    sha256: e.sha256,
    size: e.size,
    uploadedAt: e.uploadedAt || null,
    notes: e.notes || '',
    url: `${origin}/files/${encodeURIComponent(e.file)}`,
    previous: e.previous
      ? { ...summaryOf(e.previous), url: `${origin}/files/${encodeURIComponent(e.previous.file)}` }
      : null,
  }));
  return {
    schema: 1,
    generatedAt: typeof state.updatedAt === 'number' ? state.updatedAt : Date.now(),
    apps,
  };
}

async function handleManifest(env, origin, head) {
  const state = await readPortal(env);
  const body = json(manifestFor(origin, state));
  if (!head) return body;
  return new Response(null, { status: 200, headers: body.headers });
}

async function handleFile(request, env, rawName) {
  if (!env || !env.FILES) return text('Speicher ist nicht eingerichtet.', 503);
  let name;
  try {
    name = decodeURIComponent(rawName);
  } catch {
    return text('Ungültiger Dateiname.', 400);
  }
  const state = await readPortal(env);
  const entry = fileEntries(state).find((e) => String(e.file).toLowerCase() === name.toLowerCase());
  if (!entry) return text('Datei nicht gefunden.', 404);

  const headers = new Headers({
    'content-type': 'application/octet-stream',
    'content-length': String(entry.size),
    'content-disposition': `attachment; filename="${entry.file.replace(/"/g, '')}"`,
    etag: `"${entry.sha256}"`,
    'cache-control': 'public, max-age=0, must-revalidate',
    'x-content-type-options': 'nosniff',
  });

  if (request.method === 'HEAD') return new Response(null, { status: 200, headers });

  const body = new ReadableStream({
    async start(controller) {
      try {
        for (const key of entry.keys) {
          const obj = await env.FILES.get(key);
          if (!obj || !obj.body) throw new Error('Teil fehlt: ' + key);
          const reader = obj.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            controller.enqueue(value);
          }
        }
        controller.close();
      } catch (e) {
        controller.error(e);
      }
    },
  });
  return new Response(body, { status: 200, headers });
}

async function handleChunk(request, env, url) {
  const uploadId = validUploadId(url.searchParams.get('upload'));
  const index = Number(url.searchParams.get('index'));
  const total = Number(url.searchParams.get('total'));
  if (!uploadId) return json({ ok: false, error: 'Ungültige Upload-ID.' }, 400);
  if (!Number.isInteger(total) || total < 1 || total > MAX_PARTS) return json({ ok: false, error: 'Ungültige Teilezahl.' }, 400);
  if (!Number.isInteger(index) || index < 0 || index >= total) return json({ ok: false, error: 'Ungültiger Teilindex.' }, 400);
  const len = Number(request.headers.get('content-length') || 0);
  if (len > MAX_CHUNK_BYTES) return json({ ok: false, error: 'Teil ist zu groß.' }, 413);
  let buf;
  try {
    buf = await request.arrayBuffer();
  } catch {
    return json({ ok: false, error: 'Teil konnte nicht gelesen werden.' }, 400);
  }
  if (!buf.byteLength || buf.byteLength > MAX_CHUNK_BYTES) {
    return json({ ok: false, error: 'Teil ist leer oder zu groß.' }, buf.byteLength ? 413 : 400);
  }
  await env.FILES.put(`u/${uploadId}/${index}`, buf, {
    httpMetadata: { contentType: 'application/octet-stream' },
  });
  if (index === 0) await sweepOrphans(env, uploadId);
  return json({ ok: true, index, bytes: buf.byteLength });
}

async function deleteUpload(env, uploadId) {
  const listed = await env.FILES.list({ prefix: `u/${uploadId}/` });
  for (const obj of listed.objects || []) await env.FILES.delete(obj.key);
}

/** Löscht Teile abgebrochener Uploads, die älter als 24 Stunden und nicht veröffentlicht sind. */
async function sweepOrphans(env, keepUploadId) {
  try {
    const state = await readPortal(env);
    const refs = new Set();
    for (const e of fileEntries(state)) {
      if (e.uploadId) refs.add(e.uploadId);
    }
    if (keepUploadId) refs.add(keepUploadId);
    const listed = await env.FILES.list({ prefix: 'u/' });
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    for (const obj of listed.objects || []) {
      const parts = String(obj.key || '').split('/');
      const id = parts[1];
      if (!id || refs.has(id)) continue;
      const uploaded = obj.uploaded instanceof Date ? obj.uploaded.getTime() : Number(obj.uploaded || 0);
      if (!uploaded || uploaded < cutoff) {
        try {
          await env.FILES.delete(obj.key);
        } catch {
          /* Aufräumen ist optional */
        }
      }
    }
  } catch {
    /* Aufräumen ist optional */
  }
}

async function handleCommit(request, env, origin) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'Ungültige Anfrage.' }, 400);
  }
  const p = body && typeof body === 'object' ? body : {};
  const uploadId = validUploadId(p.uploadId);
  const appId = typeof p.appId === 'string' && Object.hasOwn(APPS, p.appId) ? p.appId : null;
  const version = validVersion(p.version);
  const file = validFile(p.file);
  const sha256 = validSha(p.sha256);
  const size = Number(p.size);
  const total = Number(p.total);
  const notes = typeof p.notes === 'string' ? p.notes.trim().slice(0, 2000) : '';
  if (!uploadId) return json({ ok: false, error: 'Ungültige Upload-ID.' }, 400);
  if (!appId) return json({ ok: false, error: 'Unbekanntes Programm.' }, 400);
  if (!version) return json({ ok: false, error: 'Ungültige Version (z. B. 2.1.0).' }, 400);
  if (!file) return json({ ok: false, error: 'Ungültiger Dateiname (nur .exe, ohne Pfad).' }, 400);
  if (!sha256) return json({ ok: false, error: 'Ungültige SHA-256-Prüfsumme.' }, 400);
  if (!Number.isInteger(size) || size < 1 || size > MAX_FILE_BYTES) return json({ ok: false, error: 'Ungültige Dateigröße.' }, 400);
  if (!Number.isInteger(total) || total < 1 || total > MAX_PARTS) return json({ ok: false, error: 'Ungültige Teilezahl.' }, 400);

  // Alle Teile müssen vorhanden sein und zusammen genau die angegebene Größe ergeben.
  let sum = 0;
  for (let i = 0; i < total; i++) {
    const head = await env.FILES.head(`u/${uploadId}/${i}`);
    if (!head) return json({ ok: false, error: `Teil ${i + 1} von ${total} fehlt.` }, 400);
    sum += Number(head.size) || 0;
  }
  if (sum !== size) return json({ ok: false, error: 'Die Teile passen nicht zur Dateigröße.' }, 400);

  // Einfache Plausibilität: Windows-Programme beginnen mit dem MZ-Header („MZ“).
  try {
    const firstObj = await env.FILES.get(`u/${uploadId}/0`, { range: { offset: 0, length: 2 } });
    const first = firstObj ? new Uint8Array(await firstObj.arrayBuffer()) : new Uint8Array();
    if (first.length < 2 || first[0] !== 0x4d || first[1] !== 0x5a) {
      return json({ ok: false, error: 'Die Datei ist kein Windows-Programm (MZ-Header fehlt).' }, 400);
    }
  } catch {
    return json({ ok: false, error: 'Die Datei konnte nicht geprüft werden.' }, 400);
  }

  const state = await readPortal(env);
  // Bei abgelehntem Commit bleiben die frisch hochgeladenen Teile nicht liegen.
  const discard = async () => {
    try {
      if (!fileEntries(state).some((e) => e.uploadId === uploadId)) await deleteUpload(env, uploadId);
    } catch {
      /* Aufräumen ist bestmöglich */
    }
  };
  const clash = fileEntries(state).find(
    (e) => e.appId !== appId && String(e.file).toLowerCase() === file.toLowerCase(),
  );
  if (clash) {
    const clashName = state.entries[clash.appId] ? state.entries[clash.appId].name : APPS[clash.appId] || clash.appId;
    await discard();
    return json({ ok: false, error: `Der Dateiname wird bereits von ${clashName} verwendet.` }, 409);
  }

  // keepPrevious:false erlaubt das Ersetzen ohne Vorgängerversion (z. B. wenn der Speicherplatz begrenzt ist).
  const dropPrevious = p.keepPrevious === false;
  const previousRaw = state.entries[appId] || null;
  let keepPrevious = null;
  if (previousRaw && !dropPrevious) {
    if (previousRaw.version === version) {
      // Gleiche Version wird neu hochgeladen: die bisherige Vorgängerversion bleibt erhalten.
      keepPrevious = previousRaw.previous || null;
    } else {
      // Neue Version: die bisherige aktuelle Version wird zur Vorgängerversion (nur eine).
      const { previous: _dropped, ...slim } = previousRaw;
      keepPrevious = slim;
    }
  }
  if (keepPrevious && keepPrevious.file.toLowerCase() === file.toLowerCase() && keepPrevious.sha256 !== sha256) {
    await discard();
    return json({ ok: false, error: 'Der Dateiname wird bereits von der vorherigen Version verwendet.' }, 409);
  }

  const keys = Array.from({ length: total }, (_, i) => `u/${uploadId}/${i}`);
  const entry = {
    appId,
    name: APPS[appId],
    version,
    file,
    sha256,
    size,
    uploadedAt: Date.now(),
    notes,
    keys,
    uploadId,
  };
  if (keepPrevious) entry.previous = keepPrevious;
  const entries = { ...state.entries, [appId]: entry };
  await writePortal(env, { schema: 1, updatedAt: Date.now(), entries });

  // Nur Teile löschen, die weder zur aktuellen noch zur Vorgängerversion gehören.
  const refs = new Set();
  for (const e of fileEntries({ entries })) if (e.uploadId) refs.add(e.uploadId);
  const droppedIds = [previousRaw && previousRaw.uploadId, previousRaw && previousRaw.previous && previousRaw.previous.uploadId].filter(Boolean);
  for (const id of droppedIds) {
    if (id === uploadId || refs.has(id)) continue;
    try {
      await deleteUpload(env, id);
    } catch {
      /* alte Teile dürfen liegen bleiben */
    }
  }
  return json({ ok: true, entry: publicEntry(entry), manifestUrl: `${origin}/updates.json` });
}

async function handleRollback(request, env, origin) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'Ungültige Anfrage.' }, 400);
  }
  const appId = body && typeof body.appId === 'string' ? body.appId : '';
  const state = await readPortal(env);
  const entry = Object.hasOwn(state.entries, appId) ? state.entries[appId] : null;
  if (!entry) return json({ ok: false, error: 'Kein Update für dieses Programm vorhanden.' }, 404);
  if (!entry.previous) return json({ ok: false, error: 'Keine vorherige Version vorhanden.' }, 404);
  const current = { ...entry };
  delete current.previous;
  const rolled = { ...entry.previous, appId, name: entry.name || APPS[appId] || appId, previous: current };
  const entries = { ...state.entries, [appId]: rolled };
  await writePortal(env, { schema: 1, updatedAt: Date.now(), entries });
  return json({ ok: true, entry: publicEntry(rolled), manifestUrl: `${origin}/updates.json` });
}

async function handleAbort(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'Ungültige Anfrage.' }, 400);
  }
  const uploadId = validUploadId(body && body.uploadId);
  if (!uploadId) return json({ ok: false, error: 'Ungültige Upload-ID.' }, 400);
  await deleteUpload(env, uploadId);
  return json({ ok: true });
}

async function handleRemove(request, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'Ungültige Anfrage.' }, 400);
  }
  const appId = body && typeof body.appId === 'string' ? body.appId : '';
  const state = await readPortal(env);
  const entry = Object.hasOwn(state.entries, appId) ? state.entries[appId] : null;
  if (!entry) return json({ ok: false, error: 'Kein Update für dieses Programm vorhanden.' }, 404);
  const entries = { ...state.entries };
  delete entries[appId];
  await writePortal(env, { schema: 1, updatedAt: Date.now(), entries });
  for (const id of [entry.uploadId, entry.previous && entry.previous.uploadId].filter(Boolean)) {
    try {
      await deleteUpload(env, id);
    } catch {
      /* Teile dürfen liegen bleiben */
    }
  }
  return json({ ok: true });
}

function withSecurityHeaders(res, isHtml) {
  const headers = new Headers(res.headers);
  headers.set('x-content-type-options', 'nosniff');
  headers.set('referrer-policy', 'no-referrer');
  if (isHtml) {
    headers.set(
      'content-security-policy',
      "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    );
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

async function handleAsset(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  let target = path;
  if (path === '/' || path === '') target = '/index.html';
  else if (path === '/admin' || path === '/admin/') target = '/admin.html';
  const isHtml = target === '/index.html' || target === '/admin.html';
  if (!env || !env.ASSETS) return text('Seite nicht verfügbar.', 503);
  const assetUrl = new URL(target, url);
  const res = await env.ASSETS.fetch(new Request(assetUrl.toString(), { method: request.method, headers: request.headers }));
  return withSecurityHeaders(res, isHtml);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    const origin = url.origin;

    try {
      if (url.pathname === '/updates.json') {
        if (method !== 'GET' && method !== 'HEAD') return text('Methode nicht erlaubt.', 405);
        return handleManifest(env, origin, method === 'HEAD');
      }

      if (url.pathname.startsWith('/files/')) {
        if (method !== 'GET' && method !== 'HEAD') return text('Methode nicht erlaubt.', 405);
        return await handleFile(request, env, url.pathname.slice('/files/'.length));
      }

      if (url.pathname.startsWith('/api/admin/')) {
        if (method === 'OPTIONS') return new Response(null, { status: 204 });
        if (!env || !env.FILES) return json({ ok: false, error: 'Speicher ist nicht eingerichtet.' }, 503);
        if (!authorized(request, env)) return json({ ok: false, error: 'Token fehlt oder ist ungültig.' }, 401);
        const action = url.pathname.slice('/api/admin/'.length);
        if (action === 'check' && method === 'POST') return json({ ok: true });
        if (action === 'chunk' && method === 'PUT') return await handleChunk(request, env, url);
        if (action === 'commit' && method === 'POST') return await handleCommit(request, env, origin);
        if (action === 'abort' && method === 'POST') return await handleAbort(request, env);
        if (action === 'rollback' && method === 'POST') return await handleRollback(request, env, origin);
        if (action === 'remove' && method === 'POST') return await handleRemove(request, env);
        return json({ ok: false, error: 'Unbekannte Aktion.' }, 404);
      }

      if (url.pathname.startsWith('/api/')) return json({ ok: false, error: 'Nicht gefunden.' }, 404);

      if (method !== 'GET' && method !== 'HEAD') return text('Methode nicht erlaubt.', 405);
      return await handleAsset(request, env);
    } catch (e) {
      return json({ ok: false, error: 'Serverfehler: ' + String((e && e.message) || e) }, 500);
    }
  },
};

export const config = { APPS };
