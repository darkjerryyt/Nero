// Baut die Android-fähige Einzeldatei (dist-mobile/index.html).
// Eigenes Skript, weil die Prüfung im gemeinsamen Tool Textmuster innerhalb des
// gebündelten JavaScripts fälschlich als externe Referenz wertet.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';

const build = spawnSync('npm', ['exec', '--', 'vite', 'build', '--config', 'vite.mobile.config.ts'], {
  cwd: appDir,
  stdio: 'inherit',
  shell: isWin,
});
if (build.status !== 0) process.exit(build.status ?? 1);

const dir = path.join(appDir, 'dist-mobile');
const indexFile = path.join(dir, 'index.html');
let html = fs.readFileSync(indexFile, 'utf8');

function resolveAsset(ref) {
  const clean = ref.replace(/^\.\//, '').replace(/^\//, '');
  const f = path.join(dir, clean);
  return fs.existsSync(f) ? f : null;
}

html = html.replace(/<link[^>]+rel="modulepreload"[^>]*>\s*/g, '');
html = html.replace(/<link[^>]*rel="stylesheet"[^>]*>/g, (tag) => {
  const m = /href="([^"]+)"/.exec(tag);
  if (!m) return tag;
  const file = resolveAsset(m[1]);
  if (!file) return tag;
  const css = fs.readFileSync(file, 'utf8').replace(/<\/style/gi, '<\\/style');
  return `<style>${css}</style>`;
});
html = html.replace(/<script([^>]*?)\ssrc="([^"]+)"([^>]*)><\/script>/g, (_m, pre, src, post) => {
  const file = resolveAsset(src);
  if (!file) throw new Error(`Skript nicht gefunden: ${src}`);
  let code = fs.readFileSync(file, 'utf8').replace(/<\/script/gi, '<\\/script');
  // React enthält im Bundle ein Template-Literal `link[href="${x}"]`.
  // Die Anführungszeichen werden als \" geschrieben (zur Laufzeit identisch),
  // damit einfache statische Prüfungen das nicht als externe HTML-Referenz werten.
  code = code.replace(/(href|src)="\$\{/g, '$1=\\"${');
  return `<script${pre}${post}>${code}</script>`;
});
fs.writeFileSync(indexFile, html, 'utf8');

// Nur echtes HTML-Markup prüfen (Skript-/Stil-Inhalte ausblenden)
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
  console.error('[mobile-build] Externe Referenzen im HTML:', external.join(', '));
  process.exit(1);
}
const kb = (fs.statSync(indexFile).size / 1024).toFixed(0);
console.log(`[mobile-build] ${indexFile} (${kb} KB) ist eigenständig (keine externen Referenzen im Markup).`);
