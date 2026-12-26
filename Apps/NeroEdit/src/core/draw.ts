import { clamp, clampByte } from './color';
import { putPixel } from './blend';
import type { RGBA } from './types';

export interface BrushOptions {
  size: number;
  hardness: number; // 0 = weich, 1 = hart
  opacity: number; // 0..1
  color: RGBA;
  erase?: boolean;
  mask?: Uint8Array | null;
}

function stamp(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  opts: BrushOptions,
): void {
  if (radius <= 0) return;
  const x0 = Math.max(0, Math.floor(cx - radius - 1));
  const x1 = Math.min(w - 1, Math.ceil(cx + radius + 1));
  const y0 = Math.max(0, Math.floor(cy - radius - 1));
  const y1 = Math.min(h - 1, Math.ceil(cy + radius + 1));
  const hard = clamp(opts.hardness, 0, 1);
  // Härte 1 = knallharte Kante (kein weicher Rand); sonst weicher Übergang über softEdge Pixel.
  const softEdge = radius * (1 - hard);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (dist > radius) continue;
      let cov = 1;
      if (softEdge > 0 && dist > radius - softEdge) {
        cov = clamp((radius - dist) / softEdge, 0, 1);
        cov = cov * cov * (3 - 2 * cov);
      }
      let a = opts.opacity * cov * (opts.color[3] / 255);
      if (a <= 0) continue;
      if (opts.mask) {
        const mv = opts.mask[y * w + x];
        if (!mv) continue;
        a *= mv / 255;
      }
      const i = (y * w + x) * 4;
      if (opts.erase) {
        data[i + 3] = clampByte(data[i + 3] * (1 - Math.min(1, a)));
        continue;
      }
      const src: RGBA = [opts.color[0], opts.color[1], opts.color[2], clampByte(a * 255)];
      putPixel(data, w, x, y, src, 'normal', 1, null);
    }
  }
}

/** Ein einzelner Pinselabdruck an Dokumentkoordinaten (Pixelmitten bei +0.5). */
export function stampBrush(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  cx: number,
  cy: number,
  opts: BrushOptions,
): void {
  stamp(data, w, h, cx, cy, Math.max(0.5, opts.size / 2), opts);
}

/** Zieht einen Pinselstrich entlang einer Linie (Stempel in festem Abstand). */
export function strokeLine(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts: BrushOptions,
): void {
  const radius = Math.max(0.5, opts.size / 2);
  const spacing = Math.max(0.4, Math.min(radius, Math.max(1, opts.size * 0.2)));
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(len / spacing));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    stamp(data, w, h, x0 + dx * t, y0 + dy * t, radius, opts);
  }
}

/** Schreibt die Deckung (0–255) eines Pinselabdrucks in einen Deckungs-Puffer; Overlaps addieren sich nicht. */
function stampIntoCoverage(
  coverage: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  hardness: number,
): void {
  if (radius <= 0) return;
  const x0 = Math.max(0, Math.floor(cx - radius - 1));
  const x1 = Math.min(w - 1, Math.ceil(cx + radius + 1));
  const y0 = Math.max(0, Math.floor(cy - radius - 1));
  const y1 = Math.min(h - 1, Math.ceil(cy + radius + 1));
  const hard = clamp(hardness, 0, 1);
  const softEdge = radius * (1 - hard);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (dist > radius) continue;
      let cov = 1;
      if (softEdge > 0 && dist > radius - softEdge) {
        cov = clamp((radius - dist) / softEdge, 0, 1);
        cov = cov * cov * (3 - 2 * cov);
      }
      const v = clampByte(cov * 255);
      const idx = y * w + x;
      if (v > coverage[idx]) coverage[idx] = v;
    }
  }
}

/** Deckung eines einzelnen Pinselabdrucks (Pixelmitten bei +0.5). */
export function stampCoverage(
  coverage: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  size: number,
  hardness: number,
): void {
  stampIntoCoverage(coverage, w, h, cx, cy, Math.max(0.5, size / 2), hardness);
}

/** Deckung eines Pinselstrichs entlang einer Linie (Stempel in festem Abstand, maximale Deckung je Pixel). */
export function strokeLineCoverage(
  coverage: Uint8Array,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  size: number,
  hardness: number,
): void {
  const radius = Math.max(0.5, size / 2);
  const spacing = Math.max(0.4, Math.min(radius, Math.max(1, size * 0.2)));
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(len / spacing));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    stampIntoCoverage(coverage, w, h, x0 + dx * t, y0 + dy * t, radius, hardness);
  }
}

/**
 * Überträgt einen Deckungs-Puffer einmalig auf die Ebene: `out` wird aus `base` erzeugt und
 * jedes Pixel mit Deckung genau einmal mit `opacity` überblendet (bzw. radiert). So summiert
 * sich die Deckkraft eines Strichs nicht über die vielen Einzelstempel auf.
 */
export function applyCoverage(
  out: Uint8ClampedArray,
  base: Uint8ClampedArray,
  w: number,
  h: number,
  coverage: Uint8Array,
  color: RGBA,
  opacity: number,
  erase = false,
  mask?: Uint8Array | null,
): void {
  out.set(base);
  const op = Math.max(0, Math.min(1, opacity));
  for (let p = 0; p < w * h; p++) {
    const c = coverage[p];
    if (c <= 0) continue;
    if (mask && !mask[p]) continue;
    const a = Math.min(1, (c / 255) * op * (color[3] / 255));
    if (a <= 0) continue;
    if (erase) {
      out[p * 4 + 3] = clampByte(base[p * 4 + 3] * (1 - a));
    } else {
      putPixel(out, w, p % w, Math.floor(p / w), [color[0], color[1], color[2], clampByte(a * 255)], 'normal', 1, null);
    }
  }
}

export interface FloodFillOptions {
  color: RGBA;
  tolerance: number; // 0..255
  mask?: Uint8Array | null;
  contiguous?: boolean;
}

/** Füllt zusammenhängende (oder alle passenden) Pixel der aktiven Ebene mit einer Farbe. */
export function floodFill(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  startX: number,
  startY: number,
  opts: FloodFillOptions,
): number {
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return 0;
  if (opts.mask && !opts.mask[sy * w + sx]) return 0;
  const si = (sy * w + sx) * 4;
  const target: RGBA = [data[si], data[si + 1], data[si + 2], data[si + 3]];
  const tol = Math.max(0, opts.tolerance);
  const matches = (p: number): boolean => {
    const i = p * 4;
    return (
      Math.abs(data[i] - target[0]) <= tol &&
      Math.abs(data[i + 1] - target[1]) <= tol &&
      Math.abs(data[i + 2] - target[2]) <= tol &&
      Math.abs(data[i + 3] - target[3]) <= tol
    );
  };
  let changed = 0;
  const apply = (p: number): void => {
    if (putPixel(data, w, p % w, Math.floor(p / w), opts.color, 'normal', 1, opts.mask)) changed += 1;
  };

  if (opts.contiguous === false) {
    for (let p = 0; p < w * h; p++) {
      if (opts.mask && !opts.mask[p]) continue;
      if (matches(p)) apply(p);
    }
    return changed;
  }

  const visited = new Uint8Array(w * h);
  const stack: number[] = [sy * w + sx];
  visited[sy * w + sx] = 1;
  while (stack.length) {
    const p = stack.pop() as number;
    apply(p);
    const px = p % w;
    const py = Math.floor(p / w);
    if (px > 0) {
      const n = p - 1;
      if (!visited[n] && (!opts.mask || opts.mask[n]) && matches(n)) {
        visited[n] = 1;
        stack.push(n);
      }
    }
    if (px < w - 1) {
      const n = p + 1;
      if (!visited[n] && (!opts.mask || opts.mask[n]) && matches(n)) {
        visited[n] = 1;
        stack.push(n);
      }
    }
    if (py > 0) {
      const n = p - w;
      if (!visited[n] && (!opts.mask || opts.mask[n]) && matches(n)) {
        visited[n] = 1;
        stack.push(n);
      }
    }
    if (py < h - 1) {
      const n = p + w;
      if (!visited[n] && (!opts.mask || opts.mask[n]) && matches(n)) {
        visited[n] = 1;
        stack.push(n);
      }
    }
  }
  return changed;
}

/** Linearer Verlauf von from nach to zwischen zwei Punkten (Dokumentkoordinaten). */
export function linearGradient(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  from: RGBA,
  to: RGBA,
  mask?: Uint8Array | null,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy || 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask && !mask[y * w + x]) continue;
      const t = clamp(((x + 0.5 - x0) * dx + (y + 0.5 - y0) * dy) / len2, 0, 1);
      const col: RGBA = [
        clampByte(from[0] + (to[0] - from[0]) * t),
        clampByte(from[1] + (to[1] - from[1]) * t),
        clampByte(from[2] + (to[2] - from[2]) * t),
        clampByte(from[3] + (to[3] - from[3]) * t),
      ];
      putPixel(data, w, x, y, col, 'normal', 1, mask ?? null);
    }
  }
}

export interface ShapeOptions {
  fill?: RGBA | null;
  stroke?: RGBA | null;
  strokeWidth?: number;
  opacity?: number;
  mask?: Uint8Array | null;
}

function normRect(x0: number, y0: number, x1: number, y1: number): { l: number; t: number; r: number; b: number } {
  const l = Math.round(Math.min(x0, x1));
  const t = Math.round(Math.min(y0, y1));
  const r = Math.round(Math.max(x0, x1));
  const b = Math.round(Math.max(y0, y1));
  return { l, t, r, b };
}

/** Rechteck (gefüllt und/oder Umriss) auf eine Ebene zeichnen. */
export function drawRectShape(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts: ShapeOptions,
): void {
  const { l, t, r, b } = normRect(x0, y0, x1, y1);
  const sw = Math.max(1, Math.round(opts.strokeWidth ?? 2));
  const op = opts.opacity ?? 1;
  for (let y = Math.max(0, t); y < Math.min(h, b); y++) {
    for (let x = Math.max(0, l); x < Math.min(w, r); x++) {
      const edge = Math.min(x - l, r - 1 - x, y - t, b - 1 - y);
      if (opts.stroke && edge < sw) putPixel(data, w, x, y, opts.stroke, 'normal', op, opts.mask);
      else if (opts.fill) putPixel(data, w, x, y, opts.fill, 'normal', op, opts.mask);
    }
  }
}

/** Ellipse (gefüllt und/oder Umriss) auf eine Ebene zeichnen. */
export function drawEllipseShape(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts: ShapeOptions,
): void {
  const { l, t, r, b } = normRect(x0, y0, x1, y1);
  const cx = (l + r) / 2;
  const cy = (t + b) / 2;
  const rx = Math.max(0.5, (r - l) / 2);
  const ry = Math.max(0.5, (b - t) / 2);
  const sw = Math.max(1, Math.round(opts.strokeWidth ?? 2));
  const op = opts.opacity ?? 1;
  const irx = rx - sw;
  const iry = ry - sw;
  for (let y = Math.max(0, t); y < Math.min(h, b); y++) {
    for (let x = Math.max(0, l); x < Math.min(w, r); x++) {
      const nx = (x + 0.5 - cx) / rx;
      const ny = (y + 0.5 - cy) / ry;
      const v = nx * nx + ny * ny;
      if (v > 1) continue;
      let inner = false;
      if (irx > 0 && iry > 0) {
        const ix = (x + 0.5 - cx) / irx;
        const iy = (y + 0.5 - cy) / iry;
        inner = ix * ix + iy * iy <= 1;
      }
      if (opts.stroke && !inner) putPixel(data, w, x, y, opts.stroke, 'normal', op, opts.mask);
      else if (opts.fill) putPixel(data, w, x, y, opts.fill, 'normal', op, opts.mask);
    }
  }
}

/** Gerade Linie mit runder Kappe (Deckkraft wird einmalig angewendet, kein Aufsummieren). */
export function drawLineShape(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  opts: { color: RGBA; width: number; opacity?: number; mask?: Uint8Array | null },
): void {
  const cov = new Uint8Array(w * h);
  strokeLineCoverage(cov, w, h, x0, y0, x1, y1, opts.width, 1);
  applyCoverage(data, data, w, h, cov, opts.color, opts.opacity ?? 1, false, opts.mask ?? null);
}
