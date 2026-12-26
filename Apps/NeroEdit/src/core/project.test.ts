import { describe, expect, it } from 'vitest';
import { packNeroFile } from '@nero/platform';
import { parseProject, serializeProject } from './project';
import type { Layer } from './types';

function layer(id: string, name: string, w: number, h: number, color: [number, number, number, number], extra?: Partial<Layer>): Layer {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = color[0];
    data[i + 1] = color[1];
    data[i + 2] = color[2];
    data[i + 3] = color[3];
  }
  return { id, name, visible: true, opacity: 1, blend: 'normal', data, ...extra };
}

describe('NeroEdit-Projektformat (.neroedit)', () => {
  it('serialisiert und liest Ebenen, Sichtbarkeit, Deckkraft und Blend-Modus zurück', () => {
    const w = 4;
    const h = 3;
    const layers = [
      layer('a', 'Hintergrund', w, h, [255, 255, 255, 255]),
      layer('b', 'Farbe', w, h, [0, 128, 255, 200], { opacity: 0.6, blend: 'multiply', visible: false }),
    ];
    const bytes = serializeProject({ width: w, height: h, activeLayerId: 'b', layers });
    const parsed = parseProject(bytes);
    expect(parsed.width).toBe(w);
    expect(parsed.height).toBe(h);
    expect(parsed.activeLayerId).toBe('b');
    expect(parsed.layers).toHaveLength(2);
    expect(parsed.layers[1]).toMatchObject({ id: 'b', name: 'Farbe', visible: false, opacity: 0.6, blend: 'multiply' });
    expect(Array.from(parsed.layers[1].data.subarray(0, 4))).toEqual([0, 128, 255, 200]);
    expect(parsed.layers[0].data.length).toBe(w * h * 4);
  });

  it('lehnt Dateien ab, die keine NeroEdit-Projekte sind', () => {
    const foreign = packNeroFile({ app: 'nerotext', kind: 'doc' }, { html: '<p>x</p>' });
    expect(() => parseProject(foreign)).toThrow(/kein NeroEdit-Projekt/);
    expect(() => parseProject(new Uint8Array([1, 2, 3, 4, 5]))).toThrow(/ZIP-Signatur/);
  });

  it('lehnt unvollständige oder zu große Projekte ab', () => {
    const huge = packNeroFile({ app: 'neroedit', kind: 'image' }, { width: 9000, height: 10, activeLayerId: 'a', layers: [] });
    expect(() => parseProject(huge)).toThrow(/zu groß/);
    const noLayers = packNeroFile({ app: 'neroedit', kind: 'image' }, { width: 2, height: 2, activeLayerId: 'a', layers: [] });
    expect(() => parseProject(noLayers)).toThrow(/keine Ebenen/);
    const missingAsset = packNeroFile(
      { app: 'neroedit', kind: 'image' },
      {
        width: 2,
        height: 2,
        activeLayerId: 'a',
        layers: [{ id: 'a', name: 'A', visible: true, opacity: 1, blend: 'normal', asset: 'layers/a.rgba' }],
      },
      {},
    );
    expect(() => parseProject(missingAsset)).toThrow(/fehlen/);
    const wrongSize = packNeroFile(
      { app: 'neroedit', kind: 'image' },
      {
        width: 2,
        height: 2,
        activeLayerId: 'a',
        layers: [{ id: 'a', name: 'A', visible: true, opacity: 1, blend: 'normal', asset: 'layers/a.rgba' }],
      },
      { 'layers/a.rgba': new Uint8Array(10) },
    );
    expect(() => parseProject(wrongSize)).toThrow(/falsche Größe/);
  });

  it('normalisiert ungültige Werte statt abzustürzen', () => {
    const w = 2;
    const h = 2;
    const bytes = packNeroFile(
      { app: 'neroedit', kind: 'image' },
      {
        width: w,
        height: h,
        activeLayerId: 'fehlt',
        layers: [{ id: 'a', name: '', visible: 'ja', opacity: 5, blend: 'unbekannt', asset: 'layers/a.rgba' }],
      },
      { 'layers/a.rgba': new Uint8Array(w * h * 4) },
    );
    const parsed = parseProject(bytes);
    expect(parsed.layers[0].name).toBe('Ebene 1');
    expect(parsed.layers[0].visible).toBe(true);
    expect(parsed.layers[0].opacity).toBe(1);
    expect(parsed.layers[0].blend).toBe('normal');
    expect(parsed.activeLayerId).toBe('a');
  });
});
