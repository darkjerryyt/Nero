import { clamp, clampByte } from './color';

export function flipHorizontal(data: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      const d = (y * w + (w - 1 - x)) * 4;
      out[d] = data[s];
      out[d + 1] = data[s + 1];
      out[d + 2] = data[s + 2];
      out[d + 3] = data[s + 3];
    }
  }
  return out;
}

export function flipVertical(data: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  const row = w * 4;
  for (let y = 0; y < h; y++) {
    const s = y * row;
    const d = (h - 1 - y) * row;
    out.set(data.subarray(s, s + row), d);
  }
  return out;
}

/** Dreht einen Puffer um 90° (im Uhrzeigersinn oder dagegen). */
export function rotate90(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  dir: 'cw' | 'ccw' = 'cw',
): { data: Uint8ClampedArray; width: number; height: number } {
  const out = new Uint8ClampedArray(w * h * 4);
  const nw = h;
  const nh = w;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      const nx = dir === 'cw' ? h - 1 - y : y;
      const ny = dir === 'cw' ? x : w - 1 - x;
      const d = (ny * nw + nx) * 4;
      out[d] = data[s];
      out[d + 1] = data[s + 1];
      out[d + 2] = data[s + 2];
      out[d + 3] = data[s + 3];
    }
  }
  return { data: out, width: nw, height: nh };
}

export function rotate180(data: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  const total = w * h;
  for (let p = 0; p < total; p++) {
    const s = p * 4;
    const d = (total - 1 - p) * 4;
    out[d] = data[s];
    out[d + 1] = data[s + 1];
    out[d + 2] = data[s + 2];
    out[d + 3] = data[s + 3];
  }
  return out;
}

/** Skaliert einen Puffer bilinear. */
export function resizeBilinear(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  nw: number,
  nh: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(nw * nh * 4);
  const sx = w / nw;
  const sy = h / nh;
  for (let y = 0; y < nh; y++) {
    const fy = (y + 0.5) * sy - 0.5;
    const y0 = Math.max(0, Math.min(h - 1, Math.floor(fy)));
    const y1 = Math.max(0, Math.min(h - 1, y0 + 1));
    const ty = clamp(fy - y0, 0, 1);
    for (let x = 0; x < nw; x++) {
      const fx = (x + 0.5) * sx - 0.5;
      const x0 = Math.max(0, Math.min(w - 1, Math.floor(fx)));
      const x1 = Math.max(0, Math.min(w - 1, x0 + 1));
      const tx = clamp(fx - x0, 0, 1);
      // Alpha-gewichtet interpolieren, damit transparente Ränder keine dunklen Säume erzeugen
      const p00 = (y0 * w + x0) * 4;
      const p10 = (y0 * w + x1) * 4;
      const p01 = (y1 * w + x0) * 4;
      const p11 = (y1 * w + x1) * 4;
      const a00 = data[p00 + 3] / 255;
      const a10 = data[p10 + 3] / 255;
      const a01 = data[p01 + 3] / 255;
      const a11 = data[p11 + 3] / 255;
      const w00 = (1 - tx) * (1 - ty);
      const w10 = tx * (1 - ty);
      const w01 = (1 - tx) * ty;
      const w11 = tx * ty;
      const aSum = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
      const d = (y * nw + x) * 4;
      if (aSum <= 0) continue;
      for (let c = 0; c < 3; c++) {
        const v =
          data[p00 + c] * a00 * w00 + data[p10 + c] * a10 * w10 + data[p01 + c] * a01 * w01 + data[p11 + c] * a11 * w11;
        out[d + c] = clampByte(v / aSum);
      }
      out[d + 3] = clampByte(aSum * 255);
    }
  }
  return out;
}

/** Schneidet einen rechteckigen Bereich aus einem Puffer aus. */
export function cropData(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number,
  cw: number,
  ch: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(Math.max(1, cw) * Math.max(1, ch) * 4);
  for (let yy = 0; yy < ch; yy++) {
    for (let xx = 0; xx < cw; xx++) {
      const sxp = x + xx;
      const syp = y + yy;
      if (sxp < 0 || syp < 0 || sxp >= w || syp >= h) continue;
      const s = (syp * w + sxp) * 4;
      const d = (yy * cw + xx) * 4;
      out[d] = data[s];
      out[d + 1] = data[s + 1];
      out[d + 2] = data[s + 2];
      out[d + 3] = data[s + 3];
    }
  }
  return out;
}

/**
 * Verschiebt Ebenenpixel um (dx, dy). Ohne Maske wird die ganze Ebene versetzt.
 * Mit Auswahlmaske werden nur die markierten Pixel verschoben: die Quelle wird transparent,
 * das Ziel darf überall im Bild liegen (Pixel außerhalb der Auswahl bleiben unverändert).
 */
export function translateData(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  dx: number,
  dy: number,
  mask?: Uint8Array | null,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4);
  if (!mask) {
    for (let y = 0; y < h; y++) {
      const ny = y + dy;
      if (ny < 0 || ny >= h) continue;
      for (let x = 0; x < w; x++) {
        const nx = x + dx;
        if (nx < 0 || nx >= w) continue;
        const s = (y * w + x) * 4;
        const d = (ny * w + nx) * 4;
        out[d] = data[s];
        out[d + 1] = data[s + 1];
        out[d + 2] = data[s + 2];
        out[d + 3] = data[s + 3];
      }
    }
    return out;
  }
  out.set(data);
  // 1) Quelle leeren
  for (let p = 0; p < w * h; p++) {
    if (!mask[p]) continue;
    const i = p * 4;
    out[i] = 0;
    out[i + 1] = 0;
    out[i + 2] = 0;
    out[i + 3] = 0;
  }
  // 2) Markierte Pixel an die neue Position schreiben (aus dem Original gelesen)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (!mask[p]) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const s = p * 4;
      const d = (ny * w + nx) * 4;
      out[d] = data[s];
      out[d + 1] = data[s + 1];
      out[d + 2] = data[s + 2];
      out[d + 3] = data[s + 3];
    }
  }
  return out;
}

/** Löscht Pixel innerhalb einer Maske (Alpha → 0). */
export function clearMasked(data: Uint8ClampedArray, mask: Uint8Array): void {
  for (let p = 0; p < mask.length; p++) {
    if (!mask[p]) continue;
    const i = p * 4;
    data[i] = 0;
    data[i + 1] = 0;
    data[i + 2] = 0;
    data[i + 3] = 0;
  }
}

/** Kopiert die Pixel innerhalb der Maske in einen eigenen Puffer (Bounding-Box). */
export function extractMasked(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  mask: Uint8Array,
  bounds: { x0: number; y0: number; x1: number; y1: number },
): { width: number; height: number; data: Uint8ClampedArray } {
  const cw = Math.max(1, bounds.x1 - bounds.x0);
  const ch = Math.max(1, bounds.y1 - bounds.y0);
  const out = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const sx = bounds.x0 + x;
      const sy = bounds.y0 + y;
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      const sp = sy * w + sx;
      if (mask[sp]) {
        const s = sp * 4;
        const d = (y * cw + x) * 4;
        out[d] = data[s];
        out[d + 1] = data[s + 1];
        out[d + 2] = data[s + 2];
        out[d + 3] = data[s + 3];
      }
    }
  }
  return { width: cw, height: ch, data: out };
}
