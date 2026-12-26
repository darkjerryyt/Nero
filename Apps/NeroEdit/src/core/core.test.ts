import { describe, expect, it } from 'vitest';
import { blendChannel, compositeLayers, compositePixel, getPixel, putPixel } from './blend';
import { hexToRgb, hexToRgba, hsvToRgb, rgbToHex, rgbToHsv, rgbaToHex } from './color';
import { drawEllipseShape, drawLineShape, drawRectShape, floodFill, linearGradient, stampBrush, strokeLine } from './draw';
import { applyFilter, boxBlur, brightnessContrast, grayscale, invertColors, pixelate, sepia, sharpen, threshold } from './filters';
import { canRedo, canUndo, createHistory, popRedo, popUndo, pushHistory } from './history';
import {
  invertMask,
  isMaskEmpty,
  makeEllipseMask,
  makeMagicWandMask,
  makePolygonMask,
  makeRectMask,
  maskBounds,
} from './selection';
import {
  clearMasked,
  cropData,
  extractMasked,
  flipHorizontal,
  flipVertical,
  resizeBilinear,
  rotate180,
  rotate90,
  translateData,
} from './transform';

function solid(w: number, h: number, rgba: [number, number, number, number]): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = rgba[0];
    d[i + 1] = rgba[1];
    d[i + 2] = rgba[2];
    d[i + 3] = rgba[3];
  }
  return d;
}

function px(d: Uint8ClampedArray, w: number, x: number, y: number): number[] {
  const i = (y * w + x) * 4;
  return [d[i], d[i + 1], d[i + 2], d[i + 3]];
}

describe('Farben', () => {
  it('wandelt Hex ↔ RGB in beide Richtungen', () => {
    expect(hexToRgb('#00FF00')).toEqual({ r: 0, g: 255, b: 0 });
    expect(hexToRgb('#0f0')).toEqual({ r: 0, g: 255, b: 0 });
    expect(hexToRgb('ff8800')).toEqual({ r: 255, g: 136, b: 0 });
    expect(rgbToHex(255, 136, 0)).toBe('#FF8800');
    expect(hexToRgb('nope')).toBeNull();
  });

  it('wandelt RGB ↔ HSV verlustarm', () => {
    const hsv = rgbToHsv(255, 0, 0);
    expect(Math.round(hsv.h)).toBe(0);
    expect(hsv.s).toBe(1);
    expect(hsv.v).toBe(1);
    const back = hsvToRgb(hsv.h, hsv.s, hsv.v);
    expect([back.r, back.g, back.b]).toEqual([255, 0, 0]);
    const blue = hsvToRgb(240, 1, 1);
    expect([blue.r, blue.g, blue.b]).toEqual([0, 0, 255]);
    const h2 = rgbToHsv(0, 128, 255);
    expect(Math.round(h2.h)).toBe(210);
  });

  it('liefert RGBA und Hex mit Alpha', () => {
    expect(hexToRgba('#112233', 128)).toEqual([17, 34, 51, 128]);
    expect(rgbaToHex([10, 20, 30, 255])).toBe('#0A141E');
  });
});

describe('Blend-Modi und Komposition', () => {
  it('berechnet die Blend-Kanäle korrekt', () => {
    expect(blendChannel('normal', 0.2, 0.7)).toBeCloseTo(0.7);
    expect(blendChannel('multiply', 0.5, 0.5)).toBeCloseTo(0.25);
    expect(blendChannel('screen', 0.5, 0.5)).toBeCloseTo(0.75);
    expect(blendChannel('overlay', 0.25, 0.5)).toBeCloseTo(0.25);
    expect(blendChannel('overlay', 0.75, 0.5)).toBeCloseTo(0.75);
    expect(blendChannel('darken', 0.3, 0.6)).toBeCloseTo(0.3);
    expect(blendChannel('lighten', 0.3, 0.6)).toBeCloseTo(0.6);
  });

  it('kopiert deckende Quellpixel über transparenten Hintergrund', () => {
    const o = compositePixel([0, 0, 0, 0], [255, 0, 0, 255]);
    expect(o).toEqual([255, 0, 0, 255]);
  });

  it('mischt halbtransparente Pixel mit Deckkraft', () => {
    const o = compositePixel([0, 0, 0, 255], [255, 255, 255, 255], 'normal', 0.5);
    expect(o[0]).toBe(128);
    expect(o[3]).toBe(255);
    const t = compositePixel([0, 0, 0, 0], [255, 255, 255, 255], 'normal', 0.5);
    expect(t[3]).toBe(128);
  });

  it('wendet multiply auf ein deckendes Ziel an', () => {
    const o = compositePixel([128, 128, 128, 255], [128, 128, 128, 255], 'multiply', 1);
    expect(o[0]).toBe(64);
    expect(o[3]).toBe(255);
  });

  it('komponiert Ebenen von unten nach oben und überspringt unsichtbare', () => {
    const w = 2;
    const h = 1;
    const bottom = { data: solid(w, h, [255, 0, 0, 255]), visible: true, opacity: 1, blend: 'normal' as const };
    const top = { data: solid(w, h, [0, 0, 255, 255]), visible: true, opacity: 1, blend: 'normal' as const };
    const hidden = { data: solid(w, h, [0, 255, 0, 255]), visible: false, opacity: 1, blend: 'normal' as const };
    const out = compositeLayers([bottom, top, hidden], w, h);
    expect(px(out, w, 0, 0)).toEqual([0, 0, 255, 255]);
    const half = compositeLayers([bottom, { ...top, opacity: 0.5 }], w, h);
    expect(px(half, w, 0, 0)).toEqual([128, 0, 128, 255]);
  });

  it('respektiert Masken und Blend-Modi in putPixel', () => {
    const d = solid(2, 1, [200, 200, 200, 255]);
    const mask = new Uint8Array([0, 255]);
    expect(putPixel(d, 2, 0, 0, [255, 0, 0, 255], 'normal', 1, mask)).toBe(false);
    expect(putPixel(d, 2, 1, 0, [128, 128, 128, 255], 'multiply', 1, mask)).toBe(true);
    expect(px(d, 2, 0, 0)).toEqual([200, 200, 200, 255]);
    expect(px(d, 2, 1, 0)).toEqual([100, 100, 100, 255]);
    expect(getPixel(d, 2, 1, 0)).toEqual([100, 100, 100, 255]);
  });
});

describe('Zeichenwerkzeuge', () => {
  it('setzt einen harten Pinselpunkt und lässt Nachbarpixel unberührt', () => {
    const d = solid(9, 9, [0, 0, 0, 255]);
    stampBrush(d, 9, 9, 4.5, 4.5, { size: 3, hardness: 1, opacity: 1, color: [255, 0, 0, 255] });
    expect(px(d, 9, 4, 4)).toEqual([255, 0, 0, 255]);
    expect(px(d, 9, 0, 0)).toEqual([0, 0, 0, 255]);
  });

  it('erzeugt weiche Kanten bei geringer Härte', () => {
    const d = solid(21, 21, [0, 0, 0, 255]);
    stampBrush(d, 21, 21, 10.5, 10.5, { size: 16, hardness: 0, opacity: 1, color: [255, 255, 255, 255] });
    const center = px(d, 21, 10, 10)[0];
    const edge = px(d, 21, 10 + 7, 10)[0];
    expect(center).toBe(255);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(center);
  });

  it('radiert Pixel (Alpha sinkt)', () => {
    const d = solid(5, 5, [10, 20, 30, 255]);
    stampBrush(d, 5, 5, 2.5, 2.5, { size: 2, hardness: 1, opacity: 1, color: [0, 0, 0, 255], erase: true });
    expect(px(d, 5, 2, 2)[3]).toBe(0);
    expect(px(d, 5, 0, 0)[3]).toBe(255);
  });

  it('beschränkt Striche auf eine Auswahlmaske', () => {
    const d = solid(10, 2, [0, 0, 0, 255]);
    const mask = new Uint8Array(20);
    for (let x = 0; x < 5; x++) {
      mask[x] = 255;
      mask[10 + x] = 255;
    }
    strokeLine(d, 10, 2, 1, 1, 9, 1, { size: 2, hardness: 1, opacity: 1, color: [255, 255, 255, 255], mask });
    expect(px(d, 10, 2, 0)[0]).toBe(255);
    expect(px(d, 10, 8, 0)[0]).toBe(0);
  });

  it('zieht eine durchgehende Linie ohne Lücken', () => {
    const d = solid(20, 3, [0, 0, 0, 255]);
    strokeLine(d, 20, 3, 1, 1.5, 18, 1.5, { size: 1, hardness: 1, opacity: 1, color: [255, 255, 255, 255] });
    for (let x = 1; x <= 17; x++) expect(px(d, 20, x, 1)[0]).toBe(255);
  });

  it('färbt eine zusammenhängende Fläche und respektiert Toleranz', () => {
    const d = solid(6, 6, [255, 255, 255, 255]);
    // Trennlinie aus schwarzen Pixeln
    for (let y = 0; y < 6; y++) {
      d[(y * 6 + 3) * 4] = 0;
      d[(y * 6 + 3) * 4 + 1] = 0;
      d[(y * 6 + 3) * 4 + 2] = 0;
    }
    const n = floodFill(d, 6, 6, 0, 0, { color: [255, 0, 0, 255], tolerance: 0 });
    expect(n).toBe(18);
    expect(px(d, 6, 1, 1)).toEqual([255, 0, 0, 255]);
    expect(px(d, 6, 3, 1)).toEqual([0, 0, 0, 255]);
    expect(px(d, 6, 5, 1)).toEqual([255, 255, 255, 255]);
  });

  it('füllt mit Toleranz und optional nicht zusammenhängend', () => {
    const d = solid(4, 1, [100, 100, 100, 255]);
    const i = (2) * 4;
    d[i] = 130;
    d[i + 1] = 100;
    d[i + 2] = 100;
    floodFill(d, 4, 1, 0, 0, { color: [0, 0, 255, 255], tolerance: 40, contiguous: false });
    expect(px(d, 4, 0, 0)).toEqual([0, 0, 255, 255]);
    expect(px(d, 4, 2, 0)).toEqual([0, 0, 255, 255]);
  });

  it('füllt nur innerhalb einer Auswahl', () => {
    const d = solid(4, 4, [255, 255, 255, 255]);
    const mask = makeRectMask(4, 4, 0, 0, 2, 4);
    const n = floodFill(d, 4, 4, 1, 1, { color: [0, 0, 0, 255], tolerance: 0, mask });
    expect(n).toBe(8);
    expect(px(d, 4, 3, 0)).toEqual([255, 255, 255, 255]);
  });

  it('erzeugt einen linearen Verlauf mit Endfarben', () => {
    const d = solid(3, 1, [0, 0, 0, 255]);
    linearGradient(d, 3, 1, 0.5, 0, 2.5, 0, [0, 0, 0, 255], [255, 255, 255, 255]);
    expect(px(d, 3, 0, 0)[0]).toBe(0);
    expect(px(d, 3, 1, 0)[0]).toBe(128);
    expect(px(d, 3, 2, 0)[0]).toBe(255);
  });

  it('zeichnet Rechtecke gefüllt und als Umriss', () => {
    const d = solid(10, 10, [0, 0, 0, 0]);
    drawRectShape(d, 10, 10, 2, 2, 8, 8, { fill: [255, 0, 0, 255], stroke: null });
    expect(px(d, 10, 4, 4)).toEqual([255, 0, 0, 255]);
    expect(px(d, 10, 0, 0)[3]).toBe(0);
    const e = solid(10, 10, [0, 0, 0, 0]);
    drawRectShape(e, 10, 10, 2, 2, 8, 8, { fill: null, stroke: [0, 255, 0, 255], strokeWidth: 1 });
    expect(px(e, 10, 2, 2)).toEqual([0, 255, 0, 255]);
    expect(px(e, 10, 4, 4)[3]).toBe(0);
  });

  it('zeichnet Ellipsen mit leeren Ecken', () => {
    const d = solid(12, 12, [0, 0, 0, 0]);
    drawEllipseShape(d, 12, 12, 1, 1, 11, 11, { fill: [0, 0, 255, 255], stroke: null });
    expect(px(d, 12, 6, 6)).toEqual([0, 0, 255, 255]);
    expect(px(d, 12, 1, 1)[3]).toBe(0);
    const ring = solid(12, 12, [0, 0, 0, 0]);
    drawEllipseShape(ring, 12, 12, 1, 1, 11, 11, { fill: null, stroke: [255, 255, 255, 255], strokeWidth: 2 });
    expect(px(ring, 12, 6, 1)[3]).toBe(255);
    expect(px(ring, 12, 6, 6)[3]).toBe(0);
  });

  it('zeichnet Linien mit Dicke', () => {
    const d = solid(12, 12, [0, 0, 0, 0]);
    drawLineShape(d, 12, 12, 1, 1, 10, 10, { color: [255, 255, 255, 255], width: 3 });
    expect(px(d, 12, 5, 5)[3]).toBe(255);
    expect(px(d, 12, 0, 11)[3]).toBe(0);
  });
});

describe('Auswahlwerkzeuge', () => {
  it('erzeugt Rechteck- und Ellipsenmasken', () => {
    const r = makeRectMask(10, 10, 2, 3, 6, 7);
    expect(maskBounds(10, 10, r)).toEqual({ x0: 2, y0: 3, x1: 6, y1: 7 });
    expect(r[3 * 10 + 2]).toBe(255);
    expect(r[2 * 10 + 2]).toBe(0);
    const e = makeEllipseMask(10, 10, 0, 0, 10, 10);
    expect(e[5 * 10 + 5]).toBe(255);
    expect(e[0]).toBe(0);
    expect(maskBounds(10, 10, e)).not.toBeNull();
  });

  it('erzeugt eine Polygonmaske (Lasso)', () => {
    const m = makePolygonMask(10, 10, [
      [2, 2],
      [8, 2],
      [8, 8],
      [2, 8],
    ]);
    expect(m[5 * 10 + 5]).toBe(255);
    expect(m[0]).toBe(0);
    expect(m[9 * 10 + 9]).toBe(0);
  });

  it('Zauberstab: zusammenhängend und global', () => {
    const w = 5;
    const h = 1;
    const d = solid(w, h, [255, 255, 255, 255]);
    d.set([0, 0, 0, 255], 4);
    const cont = makeMagicWandMask(d, w, h, 0, 0, 0, true);
    expect(cont[0]).toBe(255);
    expect(cont[4]).toBe(0);
    const glob = makeMagicWandMask(d, w, h, 0, 0, 0, false);
    expect(glob[4]).toBe(255);
    const empty = makeMagicWandMask(d, w, h, 99, 99, 0, true);
    expect(isMaskEmpty(empty)).toBe(true);
  });

  it('invertiert Masken und erkennt leere Masken', () => {
    const m = makeRectMask(4, 1, 0, 0, 1, 1);
    const inv = invertMask(m);
    expect(inv[0]).toBe(0);
    expect(inv[1]).toBe(255);
    expect(isMaskEmpty(new Uint8Array(8))).toBe(true);
    expect(maskBounds(4, 1, new Uint8Array(4))).toBeNull();
  });
});

describe('Filter', () => {
  it('Helligkeit und Kontrast verändern die Pixel', () => {
    const d = solid(2, 1, [100, 100, 100, 255]);
    brightnessContrast(d, 2, 1, 20, 0);
    expect(px(d, 2, 0, 0)[0]).toBeGreaterThan(140);
    const c = solid(2, 1, [100, 100, 100, 255]);
    brightnessContrast(c, 2, 1, 0, 50);
    expect(px(c, 2, 0, 0)[0]).toBeLessThan(100);
  });

  it('Graustufen, Sepia, Invertieren und Schwellenwert', () => {
    const g = solid(1, 1, [255, 0, 0, 255]);
    grayscale(g, 1, 1);
    expect(px(g, 1, 0, 0)[0]).toBe(px(g, 1, 0, 0)[1]);
    const s = solid(1, 1, [100, 100, 100, 255]);
    sepia(s, 1, 1);
    expect(px(s, 1, 0, 0)[0]).toBeGreaterThan(px(s, 1, 0, 0)[2]);
    const i = solid(1, 1, [10, 20, 30, 255]);
    invertColors(i, 1, 1);
    expect(px(i, 1, 0, 0)).toEqual([245, 235, 225, 255]);
    const t = solid(2, 1, [200, 200, 200, 255]);
    t.set([250, 250, 250, 255], 4);
    threshold(t, 2, 1, 128);
    expect(px(t, 2, 0, 0)).toEqual([255, 255, 255, 255]);
    t[4] = 50;
    t[5] = 50;
    t[6] = 50;
    threshold(t, 2, 1, 128);
    expect(px(t, 2, 1, 0)).toEqual([0, 0, 0, 255]);
  });

  it('Box-Blur glättet harte Kanten', () => {
    const d = solid(5, 1, [0, 0, 0, 255]);
    d.set([255, 255, 255, 255], 2 * 4);
    boxBlur(d, 5, 1, 1);
    const v = px(d, 5, 2, 0)[0];
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThan(255);
  });

  it('Schärfen verstärkt Kanten, Verpixeln vereinheitlicht Blöcke', () => {
    const d = solid(3, 3, [0, 0, 0, 255]);
    const i = (1 * 3 + 1) * 4;
    d[i] = 200;
    d[i + 1] = 200;
    d[i + 2] = 200;
    sharpen(d, 3, 3, 1);
    expect(px(d, 3, 1, 1)[0]).toBe(255);
    const p = solid(4, 4, [0, 0, 0, 255]);
    p.set([255, 255, 255, 255], 0);
    pixelate(p, 4, 4, 2);
    expect(px(p, 4, 0, 0)).toEqual(px(p, 4, 1, 1));
  });

  it('Filter mit Maske ändern nur ausgewählte Pixel', () => {
    const d = solid(2, 1, [100, 100, 100, 255]);
    const mask = new Uint8Array([255, 0]);
    applyFilter('invert', d, 2, 1, {}, mask);
    expect(px(d, 2, 0, 0)).toEqual([155, 155, 155, 255]);
    expect(px(d, 2, 1, 0)).toEqual([100, 100, 100, 255]);
  });
});

describe('Transformationen', () => {
  it('spiegelt horizontal und vertikal', () => {
    const d = solid(3, 2, [0, 0, 0, 255]);
    d.set([255, 0, 0, 255], 0);
    const h = flipHorizontal(d, 3, 2);
    expect(px(h, 3, 2, 0)).toEqual([255, 0, 0, 255]);
    d.set([0, 255, 0, 255], (1 * 3 + 0) * 4);
    const v = flipVertical(d, 3, 2);
    expect(px(v, 3, 0, 0)).toEqual([0, 255, 0, 255]);
  });

  it('dreht um 90°, 180° mit korrekten Maßen', () => {
    const d = solid(3, 2, [0, 0, 0, 255]);
    d.set([255, 0, 0, 255], 0); // oben links
    const cw = rotate90(d, 3, 2, 'cw');
    expect(cw.width).toBe(2);
    expect(cw.height).toBe(3);
    expect(px(cw.data, 2, 1, 0)).toEqual([255, 0, 0, 255]);
    const ccw = rotate90(d, 3, 2, 'ccw');
    expect(px(ccw.data, 2, 0, 2)).toEqual([255, 0, 0, 255]);
    const r180 = rotate180(d, 3, 2);
    expect(px(r180, 3, 2, 1)).toEqual([255, 0, 0, 255]);
  });

  it('skaliert bilinear auf neue Maße', () => {
    const d = solid(2, 2, [10, 20, 30, 255]);
    const r = resizeBilinear(d, 2, 2, 4, 4);
    expect(r.length).toBe(4 * 4 * 4);
    expect(px(r, 4, 1, 1)).toEqual([10, 20, 30, 255]);
  });

  it('schneidet Bereiche aus und verschiebt Pixel', () => {
    const d = solid(4, 4, [0, 0, 0, 255]);
    d.set([255, 0, 0, 255], (1 * 4 + 1) * 4);
    const c = cropData(d, 4, 4, 1, 1, 2, 2);
    expect(px(c, 2, 0, 0)).toEqual([255, 0, 0, 255]);
    const t = translateData(d, 4, 4, 1, 0);
    expect(px(t, 4, 2, 1)).toEqual([255, 0, 0, 255]);
    expect(px(t, 4, 1, 1)).toEqual([0, 0, 0, 255]);
  });

  it('verschiebt nur die Auswahl und löscht maskierte Pixel', () => {
    const d = solid(4, 1, [0, 0, 0, 255]);
    d.set([255, 0, 0, 255], 0);
    const mask = new Uint8Array([255, 255, 0, 0]);
    const t = translateData(d, 4, 1, 1, 0, mask);
    expect(px(t, 4, 1, 0)).toEqual([255, 0, 0, 255]);
    expect(px(t, 4, 2, 0)).toEqual([0, 0, 0, 255]);
    clearMasked(d, mask);
    expect(px(d, 4, 0, 0)[3]).toBe(0);
    const part = extractMasked(d, 4, 1, mask, { x0: 0, y0: 0, x1: 4, y1: 1 });
    expect(part.width).toBe(4);
    expect(px(part.data, 4, 0, 0)[3]).toBe(0);
    expect(px(part.data, 4, 2, 0)[3]).toBe(0);
  });
});

describe('Verlauf', () => {
  it('legt Undo-/Redo-Stapel an und begrenzt die Größe', () => {
    const h = createHistory<number>(2);
    expect(canUndo(h)).toBe(false);
    pushHistory(h, 1);
    pushHistory(h, 2);
    pushHistory(h, 3);
    expect(h.undoStack).toEqual([2, 3]);
    expect(popUndo(h, 4)).toBe(3);
    expect(canRedo(h)).toBe(true);
    expect(popRedo(h, 3)).toBe(4);
    expect(popRedo(h, 4)).toBeNull();
    expect(popUndo(h, 2)).toBe(3);
    expect(popUndo(h, 3)).toBe(2);
    expect(popUndo(h, 2)).toBeNull();
  });
});
