import type { Bounds } from './types';

export function makeRectMask(
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Uint8Array {
  const mask = new Uint8Array(w * h);
  const l = Math.max(0, Math.min(w, Math.round(Math.min(x0, x1))));
  const r = Math.max(0, Math.min(w, Math.round(Math.max(x0, x1))));
  const t = Math.max(0, Math.min(h, Math.round(Math.min(y0, y1))));
  const b = Math.max(0, Math.min(h, Math.round(Math.max(y0, y1))));
  for (let y = t; y < b; y++) {
    for (let x = l; x < r; x++) mask[y * w + x] = 255;
  }
  return mask;
}

export function makeEllipseMask(
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Uint8Array {
  const mask = new Uint8Array(w * h);
  const l = Math.min(x0, x1);
  const r = Math.max(x0, x1);
  const t = Math.min(y0, y1);
  const b = Math.max(y0, y1);
  const cx = (l + r) / 2;
  const cy = (t + b) / 2;
  const rx = Math.max(0.5, (r - l) / 2);
  const ry = Math.max(0.5, (b - t) / 2);
  for (let y = Math.max(0, Math.floor(t)); y < Math.min(h, Math.ceil(b)); y++) {
    for (let x = Math.max(0, Math.floor(l)); x < Math.min(w, Math.ceil(r)); x++) {
      const nx = (x + 0.5 - cx) / rx;
      const ny = (y + 0.5 - cy) / ry;
      if (nx * nx + ny * ny <= 1) mask[y * w + x] = 255;
    }
  }
  return mask;
}

/** Polygon-Auswahl (Lasso) über Even-Odd-Regel. */
export function makePolygonMask(w: number, h: number, points: Array<[number, number]>): Uint8Array {
  const mask = new Uint8Array(w * h);
  if (points.length < 3) return mask;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }
  const yStart = Math.max(0, Math.floor(minY));
  const yEnd = Math.min(h - 1, Math.ceil(maxY));
  for (let y = yStart; y <= yEnd; y++) {
    const py = y + 0.5;
    const xs: number[] = [];
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i];
      const [xj, yj] = points[j];
      if (yi > py !== yj > py) {
        xs.push(xi + ((py - yi) / (yj - yi)) * (xj - xi));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const xa = Math.max(0, Math.ceil(xs[k] - 0.5));
      const xb = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5));
      for (let x = xa; x <= xb; x++) mask[y * w + x] = 255;
    }
  }
  return mask;
}

/** Zauberstab: Maske aller Pixel, deren Farbe der Startfarbe ähnelt. */
export function makeMagicWandMask(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  startX: number,
  startY: number,
  tolerance: number,
  contiguous = true,
): Uint8Array {
  const mask = new Uint8Array(w * h);
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return mask;
  const si = (sy * w + sx) * 4;
  const target = [data[si], data[si + 1], data[si + 2], data[si + 3]];
  const tol = Math.max(0, tolerance);
  const matches = (p: number): boolean => {
    const i = p * 4;
    return (
      Math.abs(data[i] - target[0]) <= tol &&
      Math.abs(data[i + 1] - target[1]) <= tol &&
      Math.abs(data[i + 2] - target[2]) <= tol &&
      Math.abs(data[i + 3] - target[3]) <= tol
    );
  };
  if (!contiguous) {
    for (let p = 0; p < w * h; p++) if (matches(p)) mask[p] = 255;
    return mask;
  }
  const start = sy * w + sx;
  const stack = [start];
  mask[start] = 255;
  while (stack.length) {
    const p = stack.pop() as number;
    const px = p % w;
    const py = Math.floor(p / w);
    const tryPush = (n: number) => {
      if (!mask[n] && matches(n)) {
        mask[n] = 255;
        stack.push(n);
      }
    };
    if (px > 0) tryPush(p - 1);
    if (px < w - 1) tryPush(p + 1);
    if (py > 0) tryPush(p - w);
    if (py < h - 1) tryPush(p + w);
  }
  return mask;
}

export function invertMask(mask: Uint8Array): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) out[i] = 255 - mask[i];
  return out;
}

/** Verschiebt eine Auswahlmaske um (dx, dy); Pixel außerhalb des Bildes fallen weg. */
export function shiftMask(w: number, h: number, mask: Uint8Array, dx: number, dy: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const ny = y + dy;
    if (ny < 0 || ny >= h) continue;
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      const nx = x + dx;
      if (nx < 0 || nx >= w) continue;
      out[ny * w + nx] = 255;
    }
  }
  return out;
}

export function isMaskEmpty(mask: Uint8Array | null | undefined): boolean {
  if (!mask) return true;
  for (let i = 0; i < mask.length; i++) if (mask[i]) return false;
  return true;
}

export function maskBounds(w: number, h: number, mask: Uint8Array): Bounds | null {
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  return { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}
