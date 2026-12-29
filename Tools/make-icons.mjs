// Erzeugt App-Icons (PNG + ICO + Android-Mipmaps) ohne externe Abhängigkeiten.
// Aufruf: node Tools/make-icons.mjs [--force]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'Tools', 'apps.json'), 'utf8'));
const force = process.argv.includes('--force');

/* ---------------- PNG-Encoder ---------------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

/* ---------------- Zeichnen ---------------- */

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp01((pax * bax + pay * bay) / (bax * bax + bay * bay));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

/**
 * Zeichnet das Icon. Alle Koordinaten sind relativ (0..1).
 * motif: 'launcher' | 'text' | 'table' | 'notes' | 'slides' | 'light' | ...
 */
function renderIcon(size, motif) {
  const buf = Buffer.alloc(size * size * 4);
  // NeroLight erhält eine warme Lichtfarbe, alle anderen Motive bleiben im Nero-Neongrün.
  const accent = motif === 'light' ? [255, 196, 84] : [0, 255, 0];
  const glow = motif === 'light' ? [255, 170, 60] : [0, 255, 120];
  const px = 1 / size;

  const over = (x, y, r, g, b, a) => {
    if (a <= 0 || x < 0 || y < 0 || x >= size || y >= size) return;
    const i = (y * size + x) * 4;
    const dstA = buf[i + 3] / 255;
    const outA = a + dstA * (1 - a);
    if (outA <= 0) return;
    buf[i] = Math.round((r * a + buf[i] * dstA * (1 - a)) / outA);
    buf[i + 1] = Math.round((g * a + buf[i + 1] * dstA * (1 - a)) / outA);
    buf[i + 2] = Math.round((b * a + buf[i + 2] * dstA * (1 - a)) / outA);
    buf[i + 3] = Math.round(outA * 255);
  };

  const pxSize = size;
  for (let y = 0; y < pxSize; y++) {
    for (let x = 0; x < pxSize; x++) {
      const u = (x + 0.5) / pxSize;
      const v = (y + 0.5) / pxSize;

      // Äußerer Schatten/Glow
      const outer = sdRoundRect(u, v, 0.5, 0.5, 0.43, 0.43, 0.19);
      const aa = 1.5 / pxSize;
      const outerCov = clamp01(0.5 - outer / aa);
      if (outerCov > 0) {
        // Hintergrund: dunkler Verlauf
        const t = clamp01((v - 0.07) / 0.86);
        const bgR = 13 - t * 7;
        const bgG = 26 - t * 14;
        const bgB = 21 - t * 12;
        over(x, y, bgR, bgG, bgB, outerCov);
      }

      // Neon-Rahmen
      const border = Math.abs(sdRoundRect(u, v, 0.5, 0.5, 0.43, 0.43, 0.19)) - 0.016;
      const borderCov = clamp01(0.5 - border / aa) * 0.9;
      if (borderCov > 0) over(x, y, accent[0], accent[1], accent[2], borderCov);

      // Innerer Glow
      const inner = sdRoundRect(u, v, 0.5, 0.5, 0.41, 0.41, 0.18);
      if (inner < 0) {
        const g = Math.exp(inner * 11) * 0.16;
        if (g > 0.004) over(x, y, glow[0], glow[1], glow[2], g);
      }

      // Motiv
      const thick = 0.05;
      const covLine = (d) => clamp01(0.5 - (d - thick / 2) / aa);

      if (motif === 'launcher') {
        // 2x2 Raster aus abgerundeten Quadraten
        const cells = [
          [0.365, 0.365, 0.085],
          [0.635, 0.365, 0.085],
          [0.365, 0.635, 0.085],
          [0.635, 0.635, 0.085],
        ];
        for (const [cx, cy, hs] of cells) {
          const d = sdRoundRect(u, v, cx, cy, hs, hs, 0.035);
          const c = clamp01(0.5 - d / aa);
          if (c > 0) over(x, y, accent[0], accent[1], accent[2], c);
        }
      } else if (motif === 'text') {
        const c1 = covLine(sdSegment(u, v, 0.30, 0.31, 0.70, 0.31));
        const c2 = covLine(sdSegment(u, v, 0.50, 0.31, 0.50, 0.70));
        const c = Math.max(c1, c2);
        if (c > 0) over(x, y, accent[0], accent[1], accent[2], c);
      } else if (motif === 'table') {
        const outerD = sdRoundRect(u, v, 0.5, 0.5, 0.215, 0.2, 0.03);
        const c1 = clamp01(0.5 - (Math.abs(outerD) - thick * 0.55) / aa);
        const vline = clamp01(0.5 - (sdSegment(u, v, 0.5, 0.3, 0.5, 0.7) - thick * 0.32) / aa);
        const h1 = clamp01(0.5 - (sdSegment(u, v, 0.285, 0.43, 0.715, 0.43) - thick * 0.32) / aa);
        const h2 = clamp01(0.5 - (sdSegment(u, v, 0.285, 0.565, 0.715, 0.565) - thick * 0.32) / aa);
        const c = Math.max(c1, vline, h1, h2);
        if (c > 0) over(x, y, accent[0], accent[1], accent[2], c);
      } else if (motif === 'notes') {
        const lines = [
          [0.32, 0.36, 0.68, 0.36],
          [0.32, 0.50, 0.68, 0.50],
          [0.32, 0.64, 0.54, 0.64],
        ];
        let c = 0;
        for (const [ax, ay, bx, by] of lines) c = Math.max(c, covLine(sdSegment(u, v, ax, ay, bx, by)));
        if (c > 0) over(x, y, accent[0], accent[1], accent[2], c);
      } else if (motif === 'edit') {
        // Pinsel: Griff, Zwinge und runde Spitze
        const handle = covLine(sdSegment(u, v, 0.43, 0.57, 0.69, 0.31));
        const ferrule = covLine(sdSegment(u, v, 0.37, 0.63, 0.43, 0.57));
        const tip = clamp01(0.5 - (Math.hypot(u - 0.345, v - 0.655) - 0.06) / aa);
        const c = Math.max(handle, ferrule, tip);
        if (c > 0) over(x, y, accent[0], accent[1], accent[2], c);
      } else if (motif === 'slides') {
        const outerD = sdRoundRect(u, v, 0.5, 0.485, 0.215, 0.155, 0.03);
        const c1 = clamp01(0.5 - (Math.abs(outerD) - thick * 0.55) / aa);
        const stand = covLine(sdSegment(u, v, 0.5, 0.64, 0.5, 0.71));
        const base = covLine(sdSegment(u, v, 0.37, 0.72, 0.63, 0.72));
        const c = Math.max(c1, stand, base);
        if (c > 0) over(x, y, accent[0], accent[1], accent[2], c);
      } else if (motif === 'control') {
        // Analogstick: Ring, Mittelpunkt und Achsenkreuz
        const ring = clamp01(0.5 - (Math.abs(Math.hypot(u - 0.5, v - 0.5) - 0.19) - thick * 0.5) / aa);
        const dot = clamp01(0.5 - (Math.hypot(u - 0.5, v - 0.5) - 0.055) / aa);
        const ax = covLine(sdSegment(u, v, 0.31, 0.5, 0.69, 0.5)) * 0.35;
        const ay = covLine(sdSegment(u, v, 0.5, 0.31, 0.5, 0.69)) * 0.35;
        const c = Math.max(ring, dot, ax, ay);
        if (c > 0) over(x, y, accent[0], accent[1], accent[2], c);
      } else if (motif === 'monitor') {
        // Bildschirm mit Messkurve
        const outerD = sdRoundRect(u, v, 0.5, 0.5, 0.225, 0.17, 0.035);
        const frame = clamp01(0.5 - (Math.abs(outerD) - thick * 0.5) / aa);
        const wave = Math.max(
          covLine(sdSegment(u, v, 0.29, 0.52, 0.4, 0.52)),
          covLine(sdSegment(u, v, 0.4, 0.52, 0.45, 0.37)),
          covLine(sdSegment(u, v, 0.45, 0.37, 0.53, 0.64)),
          covLine(sdSegment(u, v, 0.53, 0.64, 0.59, 0.45)),
          covLine(sdSegment(u, v, 0.59, 0.45, 0.71, 0.45)),
        );
        const c = Math.max(frame, wave);
        if (c > 0) over(x, y, accent[0], accent[1], accent[2], c);
      } else if (motif === 'ping') {
        // Drei verbundene Netzknoten
        const l1 = covLine(sdSegment(u, v, 0.33, 0.35, 0.5, 0.52));
        const l2 = covLine(sdSegment(u, v, 0.5, 0.52, 0.67, 0.35));
        const l3 = covLine(sdSegment(u, v, 0.5, 0.52, 0.5, 0.68));
        const n1 = clamp01(0.5 - (Math.hypot(u - 0.33, v - 0.35) - 0.055) / aa);
        const n2 = clamp01(0.5 - (Math.hypot(u - 0.67, v - 0.35) - 0.055) / aa);
        const n3 = clamp01(0.5 - (Math.hypot(u - 0.5, v - 0.52) - 0.055) / aa);
        const n4 = clamp01(0.5 - (Math.hypot(u - 0.5, v - 0.68) - 0.055) / aa);
        const c = Math.max(l1, l2, l3, n1, n2, n3, n4);
        if (c > 0) over(x, y, accent[0], accent[1], accent[2], c);
      } else if (motif === 'input') {
        // Maus mit Tastenlinie
        const body = sdRoundRect(u, v, 0.5, 0.51, 0.135, 0.225, 0.11);
        const outline = clamp01(0.5 - (Math.abs(body) - thick * 0.5) / aa);
        const split = covLine(sdSegment(u, v, 0.5, 0.3, 0.5, 0.47));
        const wheel = clamp01(0.5 - (Math.hypot(u - 0.5, v - 0.4) - 0.035) / aa);
        const c = Math.max(outline, split, wheel);
        if (c > 0) over(x, y, accent[0], accent[1], accent[2], c);
      } else if (motif === 'gamehub') {
        // Gamepad
        const body = sdRoundRect(u, v, 0.5, 0.5, 0.225, 0.14, 0.11);
        const outline = clamp01(0.5 - (Math.abs(body) - thick * 0.5) / aa);
        const dpadH = covLine(sdSegment(u, v, 0.35, 0.5, 0.45, 0.5));
        const dpadV = covLine(sdSegment(u, v, 0.4, 0.44, 0.4, 0.56));
        const b1 = clamp01(0.5 - (Math.hypot(u - 0.6, v - 0.45) - 0.038) / aa);
        const b2 = clamp01(0.5 - (Math.hypot(u - 0.65, v - 0.54) - 0.038) / aa);
        const c = Math.max(outline, dpadH, dpadV, b1, b2);
        if (c > 0) over(x, y, accent[0], accent[1], accent[2], c);
      } else if (motif === 'storage') {
        // Laufwerk
        const outerD = sdRoundRect(u, v, 0.5, 0.5, 0.23, 0.155, 0.04);
        const outline = clamp01(0.5 - (Math.abs(outerD) - thick * 0.5) / aa);
        const line = covLine(sdSegment(u, v, 0.33, 0.57, 0.67, 0.57));
        const led = clamp01(0.5 - (Math.hypot(u - 0.61, v - 0.45) - 0.035) / aa);
        const c = Math.max(outline, line, led);
        if (c > 0) over(x, y, accent[0], accent[1], accent[2], c);
      } else if (motif === 'light') {
        // Glühbirne mit Sockel und Lichtstrahlen
        const bulb = clamp01(0.5 - (Math.abs(Math.hypot(u - 0.5, v - 0.43) - 0.145) - thick * 0.5) / aa);
        const neckL = covLine(sdSegment(u, v, 0.43, 0.585, 0.445, 0.66));
        const neckR = covLine(sdSegment(u, v, 0.57, 0.585, 0.555, 0.66));
        const base1 = covLine(sdSegment(u, v, 0.435, 0.68, 0.565, 0.68));
        const base2 = covLine(sdSegment(u, v, 0.46, 0.735, 0.54, 0.735));
        const rayTop = covLine(sdSegment(u, v, 0.5, 0.225, 0.5, 0.175));
        const rayL = covLine(sdSegment(u, v, 0.355, 0.285, 0.315, 0.245));
        const rayR = covLine(sdSegment(u, v, 0.645, 0.285, 0.685, 0.245));
        const c = Math.max(bulb, neckL, neckR, base1, base2, rayTop, rayL, rayR);
        if (c > 0) over(x, y, accent[0], accent[1], accent[2], c);
      } else if (motif === 'replay') {
        // Ring mit Play-Symbol
        const ring = clamp01(0.5 - (Math.abs(Math.hypot(u - 0.5, v - 0.5) - 0.2) - thick * 0.5) / aa);
        const p1 = covLine(sdSegment(u, v, 0.44, 0.39, 0.64, 0.5));
        const p2 = covLine(sdSegment(u, v, 0.64, 0.5, 0.44, 0.61));
        const p3 = covLine(sdSegment(u, v, 0.44, 0.61, 0.44, 0.39));
        const c = Math.max(ring, p1, p2, p3);
        if (c > 0) over(x, y, accent[0], accent[1], accent[2], c);
      }
    }
  }
  return buf;
}

function encodeIco(pngBuf, size) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(1, 4);
  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : size;
  entry[1] = size >= 256 ? 0 : size;
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(pngBuf.length, 8);
  entry.writeUInt32LE(6 + 16, 12);
  return Buffer.concat([header, entry, pngBuf]);
}

const MIPMAPS = [
  ['mdpi', 48],
  ['hdpi', 72],
  ['xhdpi', 96],
  ['xxhdpi', 144],
  ['xxxhdpi', 192],
];

for (const app of [...cfg.apps, ...(cfg.home || []), ...(cfg.gaming || [])]) {
  const png256 = encodePng(256, 256, renderIcon(256, app.icon));
  const ico = encodeIco(png256, 256);

  const buildDir = path.join(root, 'Apps', app.dir, 'build');
  const icoFile = path.join(buildDir, 'icon.ico');
  if (force || !fs.existsSync(icoFile)) {
    fs.mkdirSync(buildDir, { recursive: true });
    fs.writeFileSync(icoFile, ico);
    fs.writeFileSync(path.join(buildDir, 'icon.png'), png256);
  }

  const resRoot = path.join(root, 'Tools', 'android-res', app.id);
  for (const [density, size] of MIPMAPS) {
    const dir = path.join(resRoot, `mipmap-${density}`);
    const file = path.join(dir, 'ic_launcher.png');
    if (force || !fs.existsSync(file)) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, encodePng(size, size, renderIcon(size, app.icon)));
    }
  }
  console.log(`[icons] ${app.name}: ${path.relative(root, icoFile)} + Android-Mipmaps`);
}
