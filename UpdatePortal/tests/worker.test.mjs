import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import worker, { config } from '../worker.js';
import { Sha256, sha256Hex } from '../public/sha256.js';
import { APPS } from '../public/apps-meta.js';

const require = createRequire(import.meta.url);
const discovery = require('../../Apps/NeroLauncher/electron/discovery.cjs');
const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(here, '..', 'public');
const TOKEN = 'test-token-123';
const ORIGIN = 'https://nero-update-portal.example.test';

function createR2() {
  const store = new Map();
  return {
    store,
    async get(key, options) {
      const item = store.get(key);
      if (!item) return null;
      let bytes = item.bytes;
      if (options && options.range) {
        const start = Number(options.range.offset) || 0;
        const end = start + Number(options.range.length) || bytes.byteLength;
        bytes = bytes.subarray(start, end);
      }
      return {
        size: bytes.byteLength,
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        }),
        async text() {
          return new TextDecoder().decode(bytes);
        },
        async arrayBuffer() {
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        },
      };
    },
    async put(key, value) {
      let bytes;
      if (typeof value === 'string') bytes = new TextEncoder().encode(value);
      else if (value instanceof Uint8Array) bytes = value;
      else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
      else throw new Error('Nicht unterstützter Wert im Test');
      store.set(key, { bytes, uploaded: new Date() });
    },
    async head(key) {
      const item = store.get(key);
      return item ? { size: item.bytes.byteLength } : null;
    },
    async list({ prefix = '' } = {}) {
      return {
        objects: [...store.keys()]
          .filter((k) => k.startsWith(prefix))
          .map((key) => ({ key, uploaded: store.get(key).uploaded })),
      };
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

function createAssets() {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
  return {
    async fetch(request) {
      const url = new URL(request.url);
      const name = url.pathname.replace(/^\/+/, '');
      const file = path.join(publicDir, name);
      try {
        const body = readFileSync(file);
        return new Response(body, { status: 200, headers: { 'content-type': types[path.extname(name)] || 'application/octet-stream' } });
      } catch {
        return new Response('not found', { status: 404 });
      }
    },
  };
}

function makeEnv() {
  return { FILES: createR2(), ASSETS: createAssets(), PORTAL_TOKEN: TOKEN };
}

const call = (env, pathname, init) => worker.fetch(new Request(ORIGIN + pathname, init), env);
const authHeaders = { authorization: `Bearer ${TOKEN}` };
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('SHA-256 im Browser-Code stimmt mit Node crypto überein (auch gestückelt)', () => {
  assert.equal(sha256Hex(new Uint8Array()), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Hex(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  const big = new Uint8Array(1_000_000).fill(0x61);
  const expected = 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0';
  assert.equal(sha256Hex(big), expected);
  const chunked = new Sha256();
  chunked.update(big.subarray(0, 12345));
  chunked.update(big.subarray(12345, 500000));
  chunked.update(big.subarray(500000));
  assert.equal(chunked.digestHex(), expected);
  const random = new Uint8Array(70000).map((_, i) => (i * 37) & 0xff);
  assert.equal(sha256Hex(random), sha(random));
});

test('App-Liste von Worker und Seiten stimmt überein', () => {
  assert.deepEqual(Object.keys(config.APPS).sort(), APPS.map((a) => a.id).sort());
  assert.deepEqual(Object.fromEntries(APPS.map((a) => [a.id, a.name])), config.APPS);
});

test('Startseite, Admin-Seite und leeres Manifest werden ausgeliefert', async () => {
  const env = makeEnv();
  const home = await call(env, '/');
  assert.equal(home.status, 200);
  assert.match(await home.text(), /Nero Update Portal/);
  assert.match(home.headers.get('content-security-policy') || '', /script-src 'self'/);
  const admin = await call(env, '/admin');
  assert.equal(admin.status, 200);
  assert.match(await admin.text(), /Update veröffentlichen/);

  const res = await call(env, '/updates.json');
  assert.equal(res.status, 200);
  const manifest = await res.json();
  assert.equal(manifest.schema, 1);
  assert.deepEqual(manifest.apps, []);
  assert.equal(discovery.parseUpdateManifest(manifest, ORIGIN + '/updates.json').ok, true);
  const head = await call(env, '/updates.json', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.match(head.headers.get('content-type') || '', /application\/json/);
});

test('Admin-API verlangt das richtige Token', async () => {
  const env = makeEnv();
  assert.equal((await call(env, '/api/admin/check', { method: 'POST', body: '{}' })).status, 401);
  assert.equal(
    (await call(env, '/api/admin/check', { method: 'POST', headers: { authorization: 'Bearer falsch' }, body: '{}' })).status,
    401,
  );
  assert.equal((await call(env, '/api/admin/check', { method: 'POST', headers: authHeaders, body: '{}' })).status, 200);
  assert.equal(
    (await call(env, '/api/admin/chunk?upload=aaaaaaaa-1111&index=0&total=1', { method: 'PUT', body: 'x' })).status,
    401,
  );
  const noTokenEnv = { ...env, PORTAL_TOKEN: '' };
  assert.equal((await call(noTokenEnv, '/api/admin/check', { method: 'POST', headers: authHeaders, body: '{}' })).status, 401);
});

test('Upload in Teilen, Veröffentlichung, Manifest, Download und Entfernen', async () => {
  const env = makeEnv();
  const bytes = new Uint8Array(1500).map((_, i) => (i * 11) & 0xff);
  bytes[0] = 0x4d;
  bytes[1] = 0x5a;
  const uploadId = '11111111-2222-3333-4444-555555555555';
  const meta = {
    uploadId,
    appId: 'nerotext',
    version: '2.0.1',
    file: 'NeroText-Setup-2.0.1.exe',
    size: bytes.byteLength,
    sha256: sha(bytes),
    total: 2,
    notes: 'Testnotiz',
  };
  const chunk0 = bytes.subarray(0, 500);
  const chunk1 = bytes.subarray(500);
  for (const [index, chunk] of [chunk0, chunk1].entries()) {
    const res = await call(env, `/api/admin/chunk?upload=${uploadId}&index=${index}&total=2`, {
      method: 'PUT',
      headers: { ...authHeaders, 'content-type': 'application/octet-stream' },
      body: chunk,
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.bytes, chunk.byteLength);
  }
  // Teilezahl-Prüfung: fehlender Teil bricht ab.
  const badCommit = await call(env, '/api/admin/commit', {
    method: 'POST',
    headers: { ...authHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ ...meta, total: 3 }),
  });
  assert.equal(badCommit.status, 400);

  const commit = await call(env, '/api/admin/commit', {
    method: 'POST',
    headers: { ...authHeaders, 'content-type': 'application/json' },
    body: JSON.stringify(meta),
  });
  assert.equal(commit.status, 200);
  const commitBody = await commit.json();
  assert.equal(commitBody.ok, true);
  assert.equal(commitBody.entry.version, '2.0.1');
  assert.equal(commitBody.entry.name, 'NeroText');

  const manifest = await (await call(env, '/updates.json')).json();
  assert.equal(manifest.apps.length, 1);
  const entry = manifest.apps[0];
  assert.equal(entry.appId, 'nerotext');
  assert.equal(entry.version, '2.0.1');
  assert.equal(entry.file, 'NeroText-Setup-2.0.1.exe');
  assert.equal(entry.sha256, sha(bytes));
  assert.equal(entry.size, bytes.byteLength);
  assert.equal(entry.notes, 'Testnotiz');
  assert.equal(entry.url, `${ORIGIN}/files/NeroText-Setup-2.0.1.exe`);

  // Manifest muss der Launcher-Prüfung entsprechen.
  const checked = discovery.parseUpdateManifest(manifest, ORIGIN + '/updates.json');
  assert.equal(checked.ok, true);
  assert.equal(checked.apps.length, 1);
  assert.equal(checked.apps[0].sha256, sha(bytes));

  const dl = await call(env, '/files/NeroText-Setup-2.0.1.exe');
  assert.equal(dl.status, 200);
  assert.equal(dl.headers.get('content-length'), String(bytes.byteLength));
  assert.equal(dl.headers.get('etag'), `"${sha(bytes)}"`);
  const got = new Uint8Array(await dl.arrayBuffer());
  assert.deepEqual(got, bytes);
  const head = await call(env, '/files/NeroText-Setup-2.0.1.exe', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal((await call(env, '/files/Unbekannt.exe')).status, 404);

  // Ersetzen löscht die alten Teile, Dateiname-Kollision scheitert.
  const upload2 = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const bytes2 = new TextEncoder().encode('MZneue Version 2.0.2');
  const put2 = await call(env, `/api/admin/chunk?upload=${upload2}&index=0&total=1`, {
    method: 'PUT',
    headers: { ...authHeaders, 'content-type': 'application/octet-stream' },
    body: bytes2,
  });
  assert.equal(put2.status, 200);
  const collision = await call(env, '/api/admin/commit', {
    method: 'POST',
    headers: { ...authHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      uploadId: upload2,
      appId: 'nerotabelle',
      version: '1.0',
      file: 'NeroText-Setup-2.0.1.exe',
      size: bytes2.byteLength,
      sha256: sha(bytes2),
      total: 1,
    }),
  });
  assert.equal(collision.status, 409);
  const commit2 = await call(env, '/api/admin/commit', {
    method: 'POST',
    headers: { ...authHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      uploadId: upload2,
      appId: 'nerotext',
      version: '2.0.2',
      file: 'NeroText-Setup-2.0.2.exe',
      size: bytes2.byteLength,
      sha256: sha(bytes2),
      total: 1,
    }),
  });
  assert.equal(commit2.status, 200);
  assert.equal(env.FILES.store.has(`u/${uploadId}/0`), false);
  assert.equal(env.FILES.store.has(`u/${uploadId}/1`), false);
  assert.equal(env.FILES.store.has(`u/${upload2}/0`), true);

  const removed = await call(env, '/api/admin/remove', {
    method: 'POST',
    headers: { ...authHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ appId: 'nerotext' }),
  });
  assert.equal(removed.status, 200);
  assert.equal(env.FILES.store.has(`u/${upload2}/0`), false);
  assert.deepEqual((await (await call(env, '/updates.json')).json()).apps, []);
  assert.equal((await call(env, '/files/NeroText-Setup-2.0.2.exe')).status, 404);
});

test('Abgebrochene Uploads werden gelöscht und ungültige Angaben abgelehnt', async () => {
  const env = makeEnv();
  const uploadId = '12345678-1234-1234-1234-123456789abc';
  const bytes = new Uint8Array([1, 2, 3]);
  await call(env, `/api/admin/chunk?upload=${uploadId}&index=0&total=1`, {
    method: 'PUT',
    headers: { ...authHeaders, 'content-type': 'application/octet-stream' },
    body: bytes,
  });
  assert.equal(env.FILES.store.has(`u/${uploadId}/0`), true);

  // Kein Windows-Programm (MZ-Header fehlt) wird nicht veröffentlicht.
  const notMz = await call(env, '/api/admin/commit', {
    method: 'POST',
    headers: { ...authHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      uploadId,
      appId: 'nerotext',
      version: '1.0.0',
      file: 'NeroText-Setup-1.0.0.exe',
      size: bytes.byteLength,
      sha256: sha(bytes),
      total: 1,
    }),
  });
  assert.equal(notMz.status, 400);
  assert.match((await notMz.json()).error, /MZ-Header/);

  // Prototype-Schlüssel werden nie als App-ID akzeptiert.
  const protoRemove = await call(env, '/api/admin/remove', {
    method: 'POST',
    headers: { ...authHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ appId: 'constructor' }),
  });
  assert.equal(protoRemove.status, 404);
  const protoCommit = await call(env, '/api/admin/commit', {
    method: 'POST',
    headers: { ...authHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({
      uploadId,
      appId: 'constructor',
      version: '1.0.0',
      file: 'NeroText-Setup-1.0.0.exe',
      size: bytes.byteLength,
      sha256: sha(bytes),
      total: 1,
    }),
  });
  assert.equal(protoCommit.status, 400);

  // Alte, nicht referenzierte Upload-Teile werden beim nächsten Upload aufgeräumt.
  const oldId = 'deadbeef-0000-4000-8000-000000000000';
  env.FILES.store.set(`u/${oldId}/0`, { bytes, uploaded: new Date(Date.now() - 48 * 60 * 60 * 1000) });
  const freshBytes = new Uint8Array([0x4d, 0x5a, 7]);
  const freshId = 'fedcba09-1111-4222-8333-444444444444';
  await call(env, `/api/admin/chunk?upload=${freshId}&index=0&total=1`, {
    method: 'PUT',
    headers: { ...authHeaders, 'content-type': 'application/octet-stream' },
    body: freshBytes,
  });
  assert.equal(env.FILES.store.has(`u/${oldId}/0`), false);
  assert.equal(env.FILES.store.has(`u/${freshId}/0`), true);
  await call(env, '/api/admin/abort', {
    method: 'POST',
    headers: { ...authHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ uploadId: freshId }),
  });

  const abort = await call(env, '/api/admin/abort', {
    method: 'POST',
    headers: { ...authHeaders, 'content-type': 'application/json' },
    body: JSON.stringify({ uploadId }),
  });
  assert.equal(abort.status, 200);
  assert.equal(env.FILES.store.has(`u/${uploadId}/0`), false);

  const badBodies = [
    { appId: 'unbekannt', version: '1.0.0', file: 'A.exe', size: 3, sha256: sha(bytes), total: 1, uploadId },
    { appId: 'nerotext', version: '1.0', file: '../evil.exe', size: 3, sha256: sha(bytes), total: 1, uploadId },
    { appId: 'nerotext', version: '1.0.0', file: 'A.txt', size: 3, sha256: sha(bytes), total: 1, uploadId },
    { appId: 'nerotext', version: '1.0.0', file: 'A.exe', size: 3, sha256: 'abc', total: 1, uploadId },
    { appId: 'nerotext', version: 'x.y', file: 'A.exe', size: 3, sha256: sha(bytes), total: 1, uploadId },
  ];
  for (const body of badBodies) {
    const res = await call(env, '/api/admin/commit', {
      method: 'POST',
      headers: { ...authHeaders, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  assert.equal(
    (
      await call(env, `/api/admin/chunk?upload=kurz&index=0&total=1`, {
        method: 'PUT',
        headers: authHeaders,
        body: bytes,
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await call(env, `/api/admin/chunk?upload=${uploadId}&index=5&total=2`, {
        method: 'PUT',
        headers: authHeaders,
        body: bytes,
      })
    ).status,
    400,
  );
});
