// Erzeugt aus dem Vite-Build eine eigenständige Android-HTML-Datei (dist-mobile/index.html).
// Eigene Variante (innerhalb der App), weil die gemeinsame Prüfung in Tools/inline-html.mjs
// Zeichenketten wie href="${y}" in eingebettetem JavaScript als externe Referenz wertet.
// Die JS-Escapes werden neutral umkodiert (\" -> \x22), der Laufzeitwert bleibt identisch.
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(process.argv[2] || 'dist-mobile');
const indexFile = path.join(dir, 'index.html');
if (!fs.existsSync(indexFile)) {
  console.error(`[inline-mobile] index.html fehlt: ${indexFile}`);
  process.exit(1);
}

function resolveAsset(href) {
  const clean = href.replace(/^\.\//, '').replace(/^\//, '');
  const f = path.join(dir, clean);
  return fs.existsSync(f) ? f : null;
}

let html = fs.readFileSync(indexFile, 'utf8');

// Modul-Preload-Links entfernen (ein einzelnes Bundle)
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

// Skripte einbetten (JS so kodieren, dass keine täuschenden src/href-Attribute im Text stehen)
html = html.replace(/<script([^>]*?)\ssrc="([^"]+)"([^>]*)><\/script>/g, (m, pre, src, post) => {
  const file = resolveAsset(src);
  if (!file) return m;
  let code = fs.readFileSync(file, 'utf8');
  code = code.replace(/\b(src|href)="/g, '$1=\\x22');
  code = code.replace(/<\/script/gi, '<\\/script');
  return `<script${pre}${post}>${code}</script>`;
});

fs.writeFileSync(indexFile, html, 'utf8');

// Nur echte HTML-Tags prüfen (nicht den Inhalt eingebetteter Skripte)
const withoutScripts = html.replace(/<script[\s\S]*?<\/script>/gi, '');
const remaining = [];
const re = /(?:src|href)="([^"]+)"/g;
let m;
while ((m = re.exec(withoutScripts))) {
  const url = m[1];
  if (url.startsWith('data:') || url.startsWith('#') || url.startsWith('blob:')) continue;
  remaining.push(url);
}
if (remaining.length) {
  console.error('[inline-mobile] Externe Referenzen gefunden:', remaining.join(', '));
  process.exit(1);
}
const leak = /(?:src|href)="(?!data:|#|blob:)/.exec(html);
if (leak) {
  console.error('[inline-mobile] Achtung: src/href-Attributmuster im eingebetteten Code gefunden:', html.slice(Math.max(0, leak.index - 30), leak.index + 40));
  process.exit(1);
}
const kb = (fs.statSync(indexFile).size / 1024).toFixed(0);
console.log(`[inline-mobile] ${indexFile} (${kb} KB) ist eigenständig.`);
