'use strict';
/** Farb-Hilfsfunktionen für den Hauptprozess (unabhängig von Electron nutzbar). */

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function parseHex(input) {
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
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, hex: `#${raw.toUpperCase()}` };
}

function rgbToHex(r, g, b) {
  const c = (v) => clamp(Math.round(Number.isFinite(Number(v)) ? Number(v) : 0), 0, 255).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

/** RGB (0–255) nach CIE xy (D65, sRGB) für Philips Hue. */
function rgbToXy(r, g, b) {
  const srgb = [r, g, b].map((v) => clamp(Number(v) || 0, 0, 255) / 255);
  const lin = srgb.map((c) => (c > 0.04045 ? Math.pow((c + 0.055) / 1.055, 2.4) : c / 12.92));
  const X = lin[0] * 0.664511 + lin[1] * 0.154324 + lin[2] * 0.162028;
  const Y = lin[0] * 0.283881 + lin[1] * 0.668433 + lin[2] * 0.047685;
  const Z = lin[0] * 0.000088 + lin[1] * 0.07231 + lin[2] * 0.986039;
  const sum = X + Y + Z;
  if (!(sum > 0)) return [0.3127, 0.329];
  return [Number(clamp(X / sum, 0, 1).toFixed(4)), Number(clamp(Y / sum, 0, 1).toFixed(4))];
}

/** CIE-xy (Philips Hue) nach RGB (0–255), sRGB-Näherung. */
function xyToRgb(x, y) {
  const px = clamp(Number(x), 0, 1);
  const py = clamp(Number(y), 0.001, 1);
  if (!Number.isFinite(px) || !Number.isFinite(py)) return { r: 0, g: 0, b: 0 };
  const X = px / py;
  const Y = 1;
  const Z = (1 - px - py) / py;
  const lin = [
    X * 3.2406 - Y * 1.5372 - Z * 0.4986,
    -X * 0.9689 + Y * 1.8758 + Z * 0.0415,
    X * 0.0557 - Y * 0.204 + Z * 1.057,
  ];
  const gamma = (c) => {
    const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(Math.max(c, 0), 1 / 2.4) - 0.055;
    return clamp(Math.round(v * 255), 0, 255);
  };
  return { r: gamma(lin[0]), g: gamma(lin[1]), b: gamma(lin[2]) };
}

/** Farbtemperatur in Kelvin als RGB-Näherung (Tanner-Helland-Verfahren). */
function kelvinToRgb(kelvin) {
  const t = clamp(Number.isFinite(Number(kelvin)) ? Number(kelvin) : 2700, 1000, 40000) / 100;
  let r;
  let g;
  let b;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  return { r: clamp(Math.round(r), 0, 255), g: clamp(Math.round(g), 0, 255), b: clamp(Math.round(b), 0, 255) };
}

/**
 * Liest eine BGRA-Pixelpuffer (wie nativeImage.getBitmap() unter Windows) und berechnet
 * die Durchschnittsfarbe oder die häufigste Farbe. Portiert aus der früheren GoveeLicht-App.
 * @param {Buffer|Uint8Array} buffer
 * @param {number} width
 * @param {number} height
 * @param {'average'|'dominant'} mode
 */
function analyzeBgraColor(buffer, width, height, mode = 'average') {
  if (!buffer || !width || !height || width < 1 || height < 1) {
    return { ok: false, error: 'Keine Bilddaten vorhanden.' };
  }
  if (buffer.length < width * height * 4) {
    return { ok: false, error: 'Bilddaten sind unvollständig.' };
  }
  const w = Math.floor(width);
  const h = Math.floor(height);
  const step = Math.max(1, Math.floor(Math.min(w, h) / 120));
  const dominant = mode === 'dominant';

  // 8 Stufen je Kanal (3 Bit) ergeben 512 grobe Farbklassen.
  const LEVELS = 8;
  const BUCKETS = LEVELS * LEVELS * LEVELS;
  const counts = dominant ? new Float64Array(BUCKETS) : null;
  const sumsR = dominant ? new Float64Array(BUCKETS) : null;
  const sumsG = dominant ? new Float64Array(BUCKETS) : null;
  const sumsB = dominant ? new Float64Array(BUCKETS) : null;

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;

  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      const b = buffer[i];
      const g = buffer[i + 1];
      const r = buffer[i + 2];
      const a = buffer[i + 3];
      if (a === 0) continue;
      if (dominant) {
        const index = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
        counts[index] += 1;
        sumsR[index] += r;
        sumsG[index] += g;
        sumsB[index] += b;
      } else {
        sumR += r;
        sumG += g;
        sumB += b;
      }
      count += 1;
    }
  }

  if (!count) {
    return { ok: true, r: 0, g: 0, b: 0, hex: '#000000' };
  }
  if (dominant) {
    let best = 0;
    for (let i = 1; i < BUCKETS; i += 1) {
      if (counts[i] > counts[best]) best = i;
    }
    if (!counts[best]) return { ok: true, r: 0, g: 0, b: 0, hex: '#000000' };
    const r = Math.round(sumsR[best] / counts[best]);
    const g = Math.round(sumsG[best] / counts[best]);
    const b = Math.round(sumsB[best] / counts[best]);
    return { ok: true, r, g, b, hex: rgbToHex(r, g, b) };
  }
  const r = Math.round(sumR / count);
  const g = Math.round(sumG / count);
  const b = Math.round(sumB / count);
  return { ok: true, r, g, b, hex: rgbToHex(r, g, b) };
}

module.exports = { clamp, parseHex, rgbToHex, rgbToXy, xyToRgb, kelvinToRgb, analyzeBgraColor };
