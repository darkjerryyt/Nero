import { clampByte } from './color';

export type FilterId =
  | 'brightness'
  | 'grayscale'
  | 'sepia'
  | 'invert'
  | 'threshold'
  | 'blur'
  | 'sharpen'
  | 'pixelate';

export interface FilterParams {
  brightness?: number; // -100..100
  contrast?: number; // -100..100
  radius?: number; // 1..30
  amount?: number; // 0..2
  level?: number; // 0..255
  size?: number; // 2..40
}

function applyPerPixel(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  mask: Uint8Array | null | undefined,
  fn: (r: number, g: number, b: number, a: number) => [number, number, number, number],
): void {
  for (let p = 0; p < w * h; p++) {
    if (mask && !mask[p]) continue;
    const i = p * 4;
    if (data[i + 3] === 0) continue;
    const [r, g, b, a] = fn(data[i], data[i + 1], data[i + 2], data[i + 3]);
    data[i] = clampByte(r);
    data[i + 1] = clampByte(g);
    data[i + 2] = clampByte(b);
    data[i + 3] = clampByte(a);
  }
}

export function brightnessContrast(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  brightness: number,
  contrast: number,
  mask?: Uint8Array | null,
): void {
  const b = Math.max(-100, Math.min(100, brightness)) * 2.55;
  const c = Math.max(-100, Math.min(100, contrast)) * 2.55;
  const factor = (259 * (c + 255)) / (255 * (259 - c));
  applyPerPixel(data, w, h, mask, (r, g, bl, a) => [
    factor * (r - 128) + 128 + b,
    factor * (g - 128) + 128 + b,
    factor * (bl - 128) + 128 + b,
    a,
  ]);
}

export function grayscale(data: Uint8ClampedArray, w: number, h: number, mask?: Uint8Array | null): void {
  applyPerPixel(data, w, h, mask, (r, g, b, a) => {
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    return [y, y, y, a];
  });
}

export function sepia(data: Uint8ClampedArray, w: number, h: number, mask?: Uint8Array | null): void {
  applyPerPixel(data, w, h, mask, (r, g, b, a) => [
    0.393 * r + 0.769 * g + 0.189 * b,
    0.349 * r + 0.686 * g + 0.168 * b,
    0.272 * r + 0.534 * g + 0.131 * b,
    a,
  ]);
}

export function invertColors(data: Uint8ClampedArray, w: number, h: number, mask?: Uint8Array | null): void {
  applyPerPixel(data, w, h, mask, (r, g, b, a) => [255 - r, 255 - g, 255 - b, a]);
}

export function threshold(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  level: number,
  mask?: Uint8Array | null,
): void {
  const lv = Math.max(0, Math.min(255, level));
  applyPerPixel(data, w, h, mask, (r, g, b, a) => {
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    const v = y >= lv ? 255 : 0;
    return [v, v, v, a];
  });
}

/** Box-Blur (separabel, alpha-gewichtet). Radius in Pixeln. */
export function boxBlur(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  radius: number,
  mask?: Uint8Array | null,
): void {
  const r = Math.max(1, Math.min(60, Math.round(radius)));
  const src = new Uint8ClampedArray(data);
  const tmp = new Float32Array(w * h * 4);
  const pass = (input: Float32Array, output: Float32Array, horizontal: boolean): void => {
    const outer = horizontal ? h : w;
    const inner = horizontal ? w : h;
    for (let o = 0; o < outer; o++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      const at = (k: number) => (horizontal ? (o * w + k) * 4 : (k * w + o) * 4);
      const add = (k: number, sign: number) => {
        if (k < 0 || k >= inner) return;
        const i = at(k);
        const a = input[i + 3] / 255;
        sr += input[i] * a * sign;
        sg += input[i + 1] * a * sign;
        sb += input[i + 2] * a * sign;
        sa += a * sign;
      };
      for (let k = -r; k <= r; k++) add(k, 1);
      for (let k = 0; k < inner; k++) {
        const i = at(k);
        if (sa > 0.0001) {
          output[i] = sr / sa;
          output[i + 1] = sg / sa;
          output[i + 2] = sb / sa;
        }
        output[i + 3] = Math.min(255, (sa / (2 * r + 1)) * 255);
        add(k - r, -1);
        add(k + r + 1, 1);
      }
    }
  };
  const first = new Float32Array(w * h * 4);
  for (let i = 0; i < src.length; i++) first[i] = src[i];
  const second = new Float32Array(w * h * 4);
  pass(first, tmp, true);
  pass(tmp, second, false);
  for (let p = 0; p < w * h; p++) {
    if (mask && !mask[p]) continue;
    const i = p * 4;
    data[i] = clampByte(second[i]);
    data[i + 1] = clampByte(second[i + 1]);
    data[i + 2] = clampByte(second[i + 2]);
    data[i + 3] = clampByte(second[i + 3]);
  }
}

/** Unscharf maskieren (einfache 3x3-Faltung). */
export function sharpen(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  amount: number,
  mask?: Uint8Array | null,
): void {
  const a = Math.max(0, Math.min(2, amount));
  const src = new Uint8ClampedArray(data);
  const idx = (x: number, y: number) => (Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))) * 4;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (mask && !mask[p]) continue;
      const i = p * 4;
      if (src[i + 3] === 0) continue;
      for (let c = 0; c < 3; c++) {
        const center = src[i + c];
        const neighbors =
          src[idx(x - 1, y) + c] +
          src[idx(x + 1, y) + c] +
          src[idx(x, y - 1) + c] +
          src[idx(x, y + 1) + c];
        // Unscharfmaskierung: Mittelpunkt verstärken, Nachbarn abziehen (Kanten werden betont).
        data[i + c] = clampByte(center + a * (4 * center - neighbors));
      }
    }
  }
}

/** Verpixeln: Blöcke der Größe size×size werden gemittelt. */
export function pixelate(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  size: number,
  mask?: Uint8Array | null,
): void {
  const s = Math.max(2, Math.min(80, Math.round(size)));
  const src = new Uint8ClampedArray(data);
  for (let by = 0; by < h; by += s) {
    for (let bx = 0; bx < w; bx += s) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      let n = 0;
      for (let y = by; y < Math.min(h, by + s); y++) {
        for (let x = bx; x < Math.min(w, bx + s); x++) {
          const i = (y * w + x) * 4;
          const al = src[i + 3] / 255;
          sr += src[i] * al;
          sg += src[i + 1] * al;
          sb += src[i + 2] * al;
          sa += al;
          n += 1;
        }
      }
      if (!n || sa <= 0) continue;
      const rr = sr / sa;
      const gg = sg / sa;
      const bb = sb / sa;
      const aa = (sa / n) * 255;
      for (let y = by; y < Math.min(h, by + s); y++) {
        for (let x = bx; x < Math.min(w, bx + s); x++) {
          const p = y * w + x;
          if (mask && !mask[p]) continue;
          const i = p * 4;
          data[i] = clampByte(rr);
          data[i + 1] = clampByte(gg);
          data[i + 2] = clampByte(bb);
          data[i + 3] = clampByte(aa);
        }
      }
    }
  }
}

/** Wendet einen Filter auf einen Puffer an (mit optionaler Auswahlmaske). */
export function applyFilter(
  id: FilterId,
  data: Uint8ClampedArray,
  w: number,
  h: number,
  params: FilterParams = {},
  mask?: Uint8Array | null,
): void {
  switch (id) {
    case 'brightness':
      brightnessContrast(data, w, h, params.brightness ?? 0, params.contrast ?? 0, mask);
      break;
    case 'grayscale':
      grayscale(data, w, h, mask);
      break;
    case 'sepia':
      sepia(data, w, h, mask);
      break;
    case 'invert':
      invertColors(data, w, h, mask);
      break;
    case 'threshold':
      threshold(data, w, h, params.level ?? 128, mask);
      break;
    case 'blur':
      boxBlur(data, w, h, params.radius ?? 4, mask);
      break;
    case 'sharpen':
      sharpen(data, w, h, params.amount ?? 0.8, mask);
      break;
    case 'pixelate':
      pixelate(data, w, h, params.size ?? 8, mask);
      break;
    default:
      break;
  }
}
