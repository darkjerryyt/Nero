export interface Rgb {
  r: number;
  g: number;
  b: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Liest #RRGGBB, RRGGBB oder #RGB. Liefert null bei ungültiger Eingabe. */
export function hexToRgb(input: string): Rgb | null {
  if (typeof input !== 'string') return null;
  let raw = input.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(raw)) {
    raw = raw
      .split('')
      .map((c) => c + c)
      .join('');
  }
  if (!/^[0-9a-f]{6}$/i.test(raw)) return null;
  const n = parseInt(raw, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => clamp(Math.round(Number.isFinite(v) ? v : 0), 0, 255).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

export function normalizeHex(input: string): string | null {
  const rgb = hexToRgb(input);
  return rgb ? rgbToHex(rgb.r, rgb.g, rgb.b) : null;
}

/** Farbtemperatur in Kelvin als RGB-Näherung (Tanner-Helland-Verfahren). */
export function kelvinToRgb(kelvin: number): Rgb {
  const t = clamp(Number.isFinite(kelvin) ? kelvin : 2700, 1000, 40000) / 100;
  let r: number;
  let g: number;
  let b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  return {
    r: clamp(Math.round(r), 0, 255),
    g: clamp(Math.round(g), 0, 255),
    b: clamp(Math.round(b), 0, 255),
  };
}

export function kelvinToHex(kelvin: number): string {
  const rgb = kelvinToRgb(kelvin);
  return rgbToHex(rgb.r, rgb.g, rgb.b);
}

/** Größter Unterschied eines Farbkanals (0–255). Ungültige Farben ergeben Infinity. */
export function colorDistance(a: string, b: string): number {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  if (!ca || !cb) return Infinity;
  return Math.max(Math.abs(ca.r - cb.r), Math.abs(ca.g - cb.g), Math.abs(ca.b - cb.b));
}

export { clamp };
