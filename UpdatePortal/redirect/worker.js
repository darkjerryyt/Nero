/**
 * Nero Update Portal – Weiterleitung zur GitHub-Update-Quelle.
 *
 * Die frühere Freebuff-Adresse bleibt damit gültig: Manifest, Dateien und Seiten werden
 * per 302 auf das GitHub-Release "updates" umgeleitet. Für die Weiterleitung ist kein
 * R2-Speicher nötig. Der frühere R2-Bucket (Bindung FILES) und das Secret PORTAL_TOKEN
 * bleiben nutzbar, um den alten Speicher über POST /api/admin/purge zu leeren.
 *
 *   GET  /updates.json          → https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json
 *   GET  /files/<datei>         → https://github.com/darkjerryyt/Nero/releases/download/updates/<datei>
 *   GET  /, /admin              → https://github.com/darkjerryyt/Nero/releases/tag/updates
 *   POST /api/admin/purge       → alle Objekte in env.FILES löschen (Authorization: Bearer <PORTAL_TOKEN>)
 */

const RELEASE_PAGE = 'https://github.com/darkjerryyt/Nero/releases/tag/updates';
const DOWNLOAD_BASE = 'https://github.com/darkjerryyt/Nero/releases/download/updates/';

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

/** Löscht alle Objekte des alten R2-Buckets (Pakete, Teile, portal.json), damit das Konto unter dem Limit bleibt. */
async function handlePurge(request, env) {
  if (request.method !== 'POST') {
    return json({ ok: false, error: 'Methode nicht erlaubt.' }, 405, { Allow: 'POST' });
  }
  if (!authorized(request, env)) {
    return json({ ok: false, error: 'Nicht autorisiert.' }, 401, { 'WWW-Authenticate': 'Bearer' });
  }
  if (!env || !env.FILES) return json({ ok: false, error: 'Kein R2-Bucket (FILES) gebunden.' }, 503);
  let deleted = 0;
  let cursor;
  do {
    const page = await env.FILES.list(cursor ? { cursor } : {});
    const keys = (Array.isArray(page.objects) ? page.objects : []).map((o) => o.key).filter(Boolean);
    if (keys.length) {
      await env.FILES.delete(keys);
      deleted += keys.length;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return json({ ok: true, deleted }, 200);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/api/admin/purge' || path === '/api/admin/purge/') return handlePurge(request, env);

    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Methode nicht erlaubt.\n', {
        status: 405,
        headers: { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
      });
    }

    let target = null;
    if (path === '/updates.json' || path === '/updates.json/') {
      target = DOWNLOAD_BASE + 'updates.json';
    } else if (path.startsWith('/files/')) {
      let file = '';
      try {
        file = decodeURIComponent(path.slice('/files/'.length));
      } catch {
        return new Response('Ungültiger Dateiname.\n', { status: 400, headers: { 'content-type': 'text/plain; charset=utf-8' } });
      }
      if (/^[A-Za-z0-9._ ()+-]{1,200}\.exe$/i.test(file)) target = DOWNLOAD_BASE + encodeURIComponent(file);
    } else if (path === '/' || path === '/admin' || path === '/admin/') {
      target = RELEASE_PAGE;
    }

    if (!target) {
      return new Response(`Nicht gefunden. Update-Quelle: ${RELEASE_PAGE}\n`, {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
      });
    }
    return new Response(null, {
      status: 302,
      headers: { location: target, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    });
  },
};
