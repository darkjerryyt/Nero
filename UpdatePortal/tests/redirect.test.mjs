import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../redirect/worker.js';
import discovery from '../../Apps/NeroLauncher/electron/discovery.cjs';

const ORIGIN = 'https://nero-update-portal-64gh6w.freebuff.site';
const DOWNLOAD = 'https://github.com/darkjerryyt/Nero/releases/download/updates/';
const RELEASE = 'https://github.com/darkjerryyt/Nero/releases/tag/updates';

test('Weiterleitung: Manifest, Dateien, Seiten und Fehlerfälle', async () => {
  const manifest = await worker.fetch(new Request(`${ORIGIN}/updates.json`));
  assert.equal(manifest.status, 302);
  assert.equal(manifest.headers.get('location'), `${DOWNLOAD}updates.json`);

  const head = await worker.fetch(new Request(`${ORIGIN}/updates.json`, { method: 'HEAD' }));
  assert.equal(head.status, 302);
  assert.equal(head.headers.get('location'), `${DOWNLOAD}updates.json`);

  const setup = await worker.fetch(new Request(`${ORIGIN}/files/NeroLauncher-Setup-2.6.0.exe`));
  assert.equal(setup.status, 302);
  assert.equal(setup.headers.get('location'), `${DOWNLOAD}NeroLauncher-Setup-2.6.0.exe`);

  const spaced = 'Nero Test (1).exe';
  const encoded = await worker.fetch(new Request(`${ORIGIN}/files/${encodeURIComponent(spaced)}`));
  assert.equal(encoded.status, 302);
  assert.equal(encoded.headers.get('location'), DOWNLOAD + encodeURIComponent(spaced));

  const cut = await worker.fetch(new Request(`${ORIGIN}/files/NeroCut-0.3.1-win-x64.exe`));
  assert.equal(cut.headers.get('location'), `${DOWNLOAD}NeroCut-0.3.1-win-x64.exe`);

  for (const path of ['/', '/admin', '/admin/']) {
    const res = await worker.fetch(new Request(`${ORIGIN}${path}`));
    assert.equal(res.status, 302, path);
    assert.equal(res.headers.get('location'), RELEASE, path);
  }

  assert.equal((await worker.fetch(new Request(`${ORIGIN}/files/schlecht.txt`))).status, 404);
  assert.equal((await worker.fetch(new Request(`${ORIGIN}/files/%E0%A4%A`))).status, 400);
  assert.equal((await worker.fetch(new Request(`${ORIGIN}/unbekannt`))).status, 404);

  const post = await worker.fetch(new Request(`${ORIGIN}/updates.json`, { method: 'POST' }));
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
});

test('Weiterleitung: Launcher akzeptiert die HTTPS-Umleitung auf GitHub', () => {
  const manifestUrl = `${DOWNLOAD}updates.json`;
  assert.equal(discovery.isAllowedUpdateUrl(manifestUrl), true);
  assert.equal(discovery.isAllowedUpdateUrl(manifestUrl.replace('https:', 'http:')), false);
  const parsed = discovery.parseUpdateManifest(
    { schema: 1, apps: [{ appId: 'nerolauncher', version: '2.6.0', file: 'NeroLauncher-Setup-2.6.0.exe', sha256: 'a'.repeat(64), url: `${DOWNLOAD}NeroLauncher-Setup-2.6.0.exe` }] },
    manifestUrl,
  );
  assert.equal(parsed.ok, true);
  assert.equal(parsed.apps[0].url, `${DOWNLOAD}NeroLauncher-Setup-2.6.0.exe`);
});

test('Aufräumen: POST /api/admin/purge löscht den alten R2-Bucket nur mit Token', async () => {
  const store = new Map([
    ['portal.json', '{}'],
    ['u/alt/0', 'x'],
    ['files/alt', 'y'],
  ]);
  const env = {
    PORTAL_TOKEN: 'geheim-123',
    FILES: {
      async list() {
        return { objects: [...store.keys()].map((key) => ({ key })), truncated: false };
      },
      async delete(keys) {
        for (const key of keys) store.delete(key);
      },
    },
  };
  const url = `${ORIGIN}/api/admin/purge`;

  assert.equal((await worker.fetch(new Request(url, { method: 'GET' }), env)).status, 405);
  assert.equal((await worker.fetch(new Request(url, { method: 'POST' }), env)).status, 401);
  assert.equal(
    (await worker.fetch(new Request(url, { method: 'POST', headers: { authorization: 'Bearer falsch' } }), env)).status,
    401,
  );
  assert.equal(
    (await worker.fetch(new Request(url, { method: 'POST', headers: { authorization: 'Bearer geheim-123' } }), { PORTAL_TOKEN: 'geheim-123' })).status,
    503,
  );

  const res = await worker.fetch(new Request(url, { method: 'POST', headers: { authorization: 'Bearer geheim-123' } }), env);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, deleted: 3 });
  assert.equal(store.size, 0);
});
