// Macht aus einem Vite-Build eine einzelne HTML-Datei (für Android-WebView).
// Aufruf: node Tools/inline-html.mjs dist-mobile
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] || 'dist-mobile');
const indexFile = path.join(dir, 'index.html');
if (!fs.existsSync(indexFile)) {
  console.error(`[inline-html] index.html fehlt: ${indexFile}`);
  process.exit(1);
}

function resolveAsset(href) {
  const clean = href.replace(/^\.\//, '').replace(/^\//, '');
  const f = path.join(dir, clean);
  return fs.existsSync(f) ? f : null;
}

let html = fs.readFileSync(indexFile, 'utf8');

// Modul-Preload-Links entfernen (bei einem einzelnen Bundle unnötig)
html = html.replace(/<link[^>]+rel="modulepreload"[^>]*>\s*/g, '');

// Stylesheets einbetten
html = html.replace(/<link[^>]*rel="stylesheet"[^>]*>/g, (m, offset, all) => {
  const tag = m;
  const hrefMatch = /href="([^"]+)"/.exec(tag);
  if (!hrefMatch) return tag;
  const file = resolveAsset(hrefMatch[1]);
  if (!file) return tag;
  const css = fs.readFileSync(file, 'utf8').replace(/<\/style/gi, '<\\/style');
  return `<style>${css}</style>`;
});

// Skripte einbetten
html = html.replace(/<script([^>]*?)\ssrc="([^"]+)"([^>]*)><\/script>/g, (m, pre, src, post) => {
  const file = resolveAsset(src);
  if (!file) return m;
  const code = fs.readFileSync(file, 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<script${pre}${post}>${code}</script>`;
});

fs.writeFileSync(indexFile, html, 'utf8');

// Prüfen, ob noch externe Dateien referenziert werden.
// Skript- und Style-Inhalte werden ausgeblendet, weil eingebettetes JavaScript
// selbst Strings wie src="..." enthalten kann.
const checkHtml = html
  .replace(/<script[\s\S]*?<\/script>/gi, '')
  .replace(/<style[\s\S]*?<\/style>/gi, '');
const external = [];
const re = /(?:src|href)="([^"]+)"/g;
let m;
while ((m = re.exec(checkHtml))) {
  const url = m[1];
  if (url.startsWith('data:') || url.startsWith('#') || url.startsWith('blob:')) continue;
  external.push(url);
}
if (external.length) {
  console.error('[inline-html] Externe Referenzen gefunden:', external.join(', '));
  process.exit(1);
}
const kb = (fs.statSync(indexFile).size / 1024).toFixed(0);
console.log(`[inline-html] ${indexFile} (${kb} KB) ist eigenständig.`);
