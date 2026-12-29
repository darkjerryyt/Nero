/**
 * Nero Update Portal – Weiterleitung zur GitHub-Update-Quelle.
 *
 * Die frühere Freebuff-Adresse bleibt damit gültig: Manifest, Dateien und Seiten werden
 * per 302 auf das GitHub-Release "updates" umgeleitet. Der Worker braucht keinen
 * R2-Speicher und keine Secrets.
 *
 *   GET /updates.json      → https://github.com/darkjerryyt/Nero/releases/download/updates/updates.json
 *   GET /files/<datei>     → https://github.com/darkjerryyt/Nero/releases/download/updates/<datei>
 *   GET /, /admin          → https://github.com/darkjerryyt/Nero/releases/tag/updates
 */

const RELEASE_PAGE = 'https://github.com/darkjerryyt/Nero/releases/tag/updates';
const DOWNLOAD_BASE = 'https://github.com/darkjerryyt/Nero/releases/download/updates/';

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    let target = null;

    if (path === '/updates.json' || path === '/updates.json/') {
      target = DOWNLOAD_BASE + 'updates.json';
    } else if (path.startsWith('/files/')) {
      let file = '';
      try {
        file = decodeURIComponent(path.slice('/files/'.length));
      } catch {
        return new Response('Ungültiger Dateiname.', { status: 400, headers: { 'content-type': 'text/plain; charset=utf-8' } });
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
      headers: {
        location: target,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  },
};
