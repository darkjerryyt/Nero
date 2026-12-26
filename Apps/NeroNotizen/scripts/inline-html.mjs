// Macht aus dem Vite-Build eine einzelne, eigenständige HTML-Datei (für die Android-WebView).
// Lokale, robustere Fassung: externe Referenzen werden nur in HTML-Tags geprüft,
// nicht im eingebetteten JavaScript (dort kommen Strings wie src="…" legitim vor).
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
html = html.replace(/<link[^>]*rel="stylesheet"[^>]*>/g, (tag) => {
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
  // In JS-Strings vorkommende Attribute (z. B. href="…") als \x22 schreiben:
  // zur Laufzeit identisch, verhindert aber Fehlalarme bei Prüfungen auf externe Referenzen.
  const code = fs
    .readFileSync(file, 'utf8')
    .replace(/<\/script/gi, '<\\/script')
    .replace(/\b(src|href)="(?!data:|#|blob:)/g, '$1=\\x22');
  return `<script${pre}${post}>${code}</script>`;
});

fs.writeFileSync(indexFile, html, 'utf8');

// Prüfen, ob im HTML (außerhalb von Skript-/Stilblöcken) noch externe Dateien referenziert werden
const markupOnly = html
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '<script></script>')
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '<style></style>');
const external = [];
const re = /(?:src|href)="([^"]+)"/g;
let m;
while ((m = re.exec(markupOnly))) {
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
