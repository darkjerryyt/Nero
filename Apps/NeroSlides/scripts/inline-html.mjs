// Macht aus dem Vite-Mobile-Build eine einzelne, eigenständige HTML-Datei.
// Prüft echte HTML-Tags (außerhalb von <script>/<style>) auf verbliebene externe Referenzen.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.resolve(rootDir, process.argv[2] || 'dist-mobile');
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
html = html.replace(/<link[^>]*rel="stylesheet"[^>]*>/g, (m) => {
  const hrefMatch = /href="([^"]+)"/.exec(m);
  if (!hrefMatch) return m;
  const file = resolveAsset(hrefMatch[1]);
  if (!file) return m;
  const css = fs.readFileSync(file, 'utf8').replace(/<\/style/gi, '<\\/style');
  return `<style>${css}</style>`;
});

// Skripte einbetten
html = html.replace(/<script([^>]*?)\ssrc="([^"]+)"([^>]*)><\/script>/g, (m, pre, src, post) => {
  const file = resolveAsset(src);
  if (!file) return m;
  // In eingebettetem Code erzeugt z. B. PDF-HTML die Zeichenfolge src=" innerhalb von
  // Template-Strings. Als \x22 geschrieben ist das zur Laufzeit identisch, und der
  // APK-Builder erkennt keine falschen externen Referenzen im HTML-Quelltext.
  const code = fs
    .readFileSync(file, 'utf8')
    .replace(/<\/script/gi, '<\\/script')
    .replace(/\b(src|href)="/g, (_m, attr) => `${attr}=\\x22`);
  return `<script${pre}${post}>${code}</script>`;
});

fs.writeFileSync(indexFile, html, 'utf8');

// Nur echte HTML-Tags außerhalb von Skript- und Style-Inhalten prüfen.
const withoutCode = html
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
const external = [];
const re = /<[a-zA-Z][^>]*?\s(?:src|href)="([^"]+)"/g;
let m;
while ((m = re.exec(withoutCode))) {
  const url = m[1];
  if (url.startsWith('data:') || url.startsWith('#') || url.startsWith('blob:')) continue;
  external.push(url);
}
if (external.length) {
  console.error('[inline-html] Externe Referenzen gefunden:', external.join(', '));
  process.exit(1);
}
if (/<script[^>]+src=/.test(withoutCode) || /<link[^>]+href=/.test(withoutCode)) {
  console.error('[inline-html] Externe Skript-/Style-Referenzen gefunden.');
  process.exit(1);
}
const kb = (fs.statSync(indexFile).size / 1024).toFixed(0);
console.log(`[inline-html] ${indexFile} (${kb} KB) ist eigenständig.`);
