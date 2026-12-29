// Kopiert die gemeinsame Electron-Fabrik in eine App (oder in alle Apps).
// Aufruf: node Tools/sync-shared.mjs [Apps/NeroText]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(root, 'Shared', 'electron');

const cfg = JSON.parse(fs.readFileSync(path.join(root, 'Tools', 'apps.json'), 'utf8'));
const gamingDirs = new Set((cfg.gaming || []).map((a) => path.resolve(root, 'Apps', a.dir)));

let targets = [];
if (process.argv[2]) {
  const arg = path.resolve(process.cwd(), process.argv[2]);
  targets = [arg];
} else {
  targets = [...cfg.apps, ...(cfg.home || []), ...(cfg.gaming || [])].map((a) => path.join(root, 'Apps', a.dir));
}

for (const appDir of targets) {
  const electronDir = path.join(appDir, 'electron');
  if (!fs.existsSync(path.join(appDir, 'package.json'))) {
    console.warn(`[sync-shared] übersprungen (keine App): ${appDir}`);
    continue;
  }
  fs.mkdirSync(electronDir, { recursive: true });
  const files = ['nero-main.cjs', 'preload.cjs'];
  if (gamingDirs.has(path.resolve(appDir))) files.push('gaming-core.cjs');
  for (const file of files) {
    fs.copyFileSync(path.join(srcDir, file), path.join(electronDir, file));
  }
  console.log(`[sync-shared] aktualisiert: ${path.relative(root, appDir)}/electron`);
}
