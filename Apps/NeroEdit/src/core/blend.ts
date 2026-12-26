import { clampByte } from './color';
import type { BlendMode, RGBA } from './types';

export function blendChannel(mode: BlendMode, b: number, s: number): number {
  switch (mode) {
    case 'multiply':
      return b * s;
    case 'screen':
      return b + s - b * s;
    case 'overlay':
      return b < 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s);
    case 'darken':
      return Math.min(b, s);
    case 'lighten':
      return Math.max(b, s);
    default:
      return s;
  }
}

/** Source-over-Komposition eines Quellpixels über ein Zielpixel mit Blend-Modus. */
export function compositePixel(dst: RGBA, src: RGBA, mode: BlendMode = 'normal', opacity = 1): RGBA {
  const as = (src[3] / 255) * Math.max(0, Math.min(1, opacity));
  if (as <= 0) return dst;
  const ab = dst[3] / 255;
  const ao = as + ab * (1 - as);
  if (ao <= 0) return [0, 0, 0, 0];
  const out: RGBA = [0, 0, 0, clampByte(ao * 255)];
  for (let i = 0; i < 3; i++) {
    const cs = src[i] / 255;
    const cb = dst[i] / 255;
    const blended = blendChannel(mode, cb, cs);
    const cs2 = (1 - ab) * cs + ab * blended;
    const co = as * cs2 + ab * (1 - as) * cb;
    out[i] = clampByte((co / ao) * 255);
  }
  return out;
}

/** Schreibt ein Quellpixel mit Blend-Modus/Deckkraft/Maske in einen Puffer. */
export function putPixel(
  dst: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  src: RGBA,
  mode: BlendMode = 'normal',
  opacity = 1,
  mask?: Uint8Array | null,
): boolean {
  if (x < 0 || y < 0 || x >= width) return false;
  const i = (y * width + x) * 4;
  if (i + 3 >= dst.length) return false;
  let op = opacity;
  if (mask) {
    const mv = mask[y * width + x];
    if (!mv) return false;
    op *= mv / 255;
  }
  if (op <= 0 || src[3] <= 0) return false;
  const d: RGBA = [dst[i], dst[i + 1], dst[i + 2], dst[i + 3]];
  const o = compositePixel(d, src, mode, op);
  if (o[0] === d[0] && o[1] === d[1] && o[2] === d[2] && o[3] === d[3]) return false;
  dst[i] = o[0];
  dst[i + 1] = o[1];
  dst[i + 2] = o[2];
  dst[i + 3] = o[3];
  return true;
}

export interface CompositeLayerInput {
  data: Uint8ClampedArray;
  visible: boolean;
  opacity: number;
  blend: BlendMode;
}

/** Komponiert eine Ebenenfolge (unten → oben) zu einem RGBA-Puffer. */
export function compositeLayers(layers: CompositeLayerInput[], width: number, height: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (const layer of layers) {
    if (!layer.visible || layer.opacity <= 0) continue;
    const op = Math.max(0, Math.min(1, layer.opacity));
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        const sa = layer.data[i + 3];
        if (sa === 0) continue;
        const d: RGBA = [out[i], out[i + 1], out[i + 2], out[i + 3]];
        const o = compositePixel(d, [layer.data[i], layer.data[i + 1], layer.data[i + 2], sa], layer.blend, op);
        out[i] = o[0];
        out[i + 1] = o[1];
        out[i + 2] = o[2];
        out[i + 3] = o[3];
      }
    }
  }
  return out;
}

export function getPixel(data: Uint8ClampedArray, width: number, x: number, y: number): RGBA {
  const i = (y * width + x) * 4;
  return [data[i], data[i + 1], data[i + 2], data[i + 3]];
}
