import { describe, expect, it } from 'vitest';
import { Editor } from './editor';

function pixelAt(editor: Editor, x: number, y: number): number[] {
  const d = editor.composite();
  const i = (y * editor.width + x) * 4;
  return [d[i], d[i + 1], d[i + 2], d[i + 3]];
}

function makeEditor(w = 16, h = 16): Editor {
  const e = new Editor(w, h);
  return e;
}

describe('Editor: Dokument und Ebenen', () => {
  it('legt ein neues Dokument mit Hintergrundebene an', () => {
    const e = makeEditor(8, 6);
    expect(e.width).toBe(8);
    expect(e.layers).toHaveLength(1);
    expect(pixelAt(e, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(e.dirty).toBe(false);
  });

  it('lehnt ungültige und zu große Dokumente ab', () => {
    const e = makeEditor(4, 4);
    expect(e.newDocument(0, 10)).toMatch(/Ungültige/);
    expect(e.newDocument(9000, 10)).toMatch(/zu groß/);
    expect(e.width).toBe(4);
  });

  it('erstellt transparente Dokumente', () => {
    const e = makeEditor(4, 4);
    expect(e.newDocument(4, 4, { background: 'transparent' })).toBeNull();
    expect(pixelAt(e, 1, 1)[3]).toBe(0);
  });

  it('fügt Ebenen hinzu, dupliziert, sortiert und löscht sie', () => {
    const e = makeEditor(4, 4);
    e.addLayer('Ebene 2');
    expect(e.layers).toHaveLength(2);
    expect(e.activeLayer.name).toBe('Ebene 2');
    e.duplicateLayer();
    expect(e.layers).toHaveLength(3);
    expect(e.activeLayer.name).toBe('Ebene 2 Kopie');
    const id = e.activeLayerId;
    e.moveLayer(id, -1);
    expect(e.layers[1].id).toBe(id);
    e.moveLayer(id, 1);
    expect(e.layers[2].id).toBe(id);
    expect(e.removeLayer(e.layers[0].id)).toBeNull();
    expect(e.removeLayer(e.layers[0].id)).toBeNull();
    expect(e.removeLayer(e.layers[0].id)).toMatch(/letzte Ebene/);
    expect(e.layers).toHaveLength(1);
  });

  it('führt Ebenen zusammen (Merge Down) und reduziert auf ein Bild', () => {
    const e = makeEditor(4, 4);
    e.setTool({ fg: '#FF0000' });
    e.addLayer('Rot');
    e.tool.tool = 'bucket';
    e.pointerDown(1, 1);
    expect(pixelAt(e, 1, 1)).toEqual([255, 0, 0, 255]);
    expect(e.mergeDown()).toBeNull();
    expect(e.layers).toHaveLength(1);
    expect(pixelAt(e, 1, 1)).toEqual([255, 0, 0, 255]);
    expect(e.mergeDown()).toMatch(/Keine Ebene darunter/);
    e.addLayer('Blau');
    e.setTool({ tool: 'brush', fg: '#0000FF', size: 2, hardness: 1, opacity: 1 });
    e.pointerDown(2.5, 2.5);
    e.pointerUp(2.5, 2.5);
    e.flatten();
    expect(e.layers).toHaveLength(1);
    expect(e.layers[0].name).toBe('Zusammengeführt');
    expect(pixelAt(e, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(e, 2, 2)).toEqual([0, 0, 255, 255]);
  });

  it('ändert Sichtbarkeit, Deckkraft, Blend-Modus und Namen', () => {
    const e = makeEditor(4, 4);
    e.addLayer('Ebene');
    e.setTool({ fg: '#000000' });
    e.tool.tool = 'bucket';
    e.pointerDown(0, 0);
    const id = e.activeLayerId;
    e.updateLayer(id, { opacity: 0.5 });
    expect(pixelAt(e, 0, 0)[0]).toBeLessThan(255);
    expect(pixelAt(e, 0, 0)[0]).toBeGreaterThan(100);
    e.updateLayer(id, { visible: false }, false);
    expect(pixelAt(e, 0, 0)).toEqual([255, 255, 255, 255]);
    e.updateLayer(id, { visible: true, name: 'Neu', blend: 'multiply' }, false);
    expect(e.activeLayer.name).toBe('Neu');
    expect(e.activeLayer.blend).toBe('multiply');
  });
});

describe('Editor: Werkzeuge', () => {
  it('malt mit dem Pinsel und macht Undo/Redo', () => {
    const e = makeEditor(12, 12);
    e.setTool({ tool: 'brush', fg: '#FF0000', size: 2, hardness: 1, opacity: 1 });
    e.pointerDown(1, 1);
    e.pointerMove(8, 1);
    e.pointerUp(8, 1);
    expect(pixelAt(e, 1, 1)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(e, 5, 1)).toEqual([255, 0, 0, 255]);
    expect(e.dirty).toBe(true);
    expect(e.canUndo).toBe(true);
    expect(e.undo()).toBe(true);
    expect(pixelAt(e, 5, 1)).toEqual([255, 255, 255, 255]);
    expect(e.canRedo).toBe(true);
    expect(e.redo()).toBe(true);
    expect(pixelAt(e, 5, 1)).toEqual([255, 0, 0, 255]);
  });

  it('hält die Deckkraft eines Pinselstrichs konstant (kein Aufsummieren über Stempel)', () => {
    const e = makeEditor(16, 16);
    e.setTool({ tool: 'brush', fg: '#FF0000', size: 2, hardness: 1, opacity: 0.5 });
    e.pointerDown(1, 1);
    e.pointerMove(8, 1);
    e.pointerUp(8, 1);
    const start = pixelAt(e, 1, 1);
    const middle = pixelAt(e, 5, 1);
    expect(start[0]).toBe(255);
    expect(start[3]).toBe(255);
    // 50 % Rot über Weiß → etwa [255, 128, 128, 255], an jedem Punkt des Strichs gleich
    expect(start[1]).toBeGreaterThanOrEqual(120);
    expect(start[1]).toBeLessThanOrEqual(135);
    expect(middle).toEqual(start);
    expect(e.undo()).toBe(true);
    expect(pixelAt(e, 5, 1)).toEqual([255, 255, 255, 255]);
  });

  it('radiert mit der eingestellten Deckkraft (kein Aufsummieren)', () => {
    const e = makeEditor(16, 16);
    e.setTool({ tool: 'eraser', size: 2, hardness: 1, opacity: 0.2 });
    e.pointerDown(1, 1);
    e.pointerMove(8, 1);
    e.pointerUp(8, 1);
    const start = pixelAt(e, 1, 1);
    const middle = pixelAt(e, 5, 1);
    // 20 % Radieren auf Deckkraft 255 → Alpha ca. 204
    expect(Math.abs(start[3] - 204)).toBeLessThanOrEqual(1);
    expect(middle[3]).toBe(start[3]);
  });

  it('zeichnet Linien mit Deckkraft einmalig (kein Aufsummieren)', () => {
    const e = makeEditor(20, 3);
    e.setTool({ tool: 'line', fg: '#0000FF', shapeStroke: 4, opacity: 0.5 });
    e.pointerDown(1, 1.5);
    e.pointerMove(18, 1.5);
    e.pointerUp(18, 1.5);
    const p = pixelAt(e, 9, 1);
    expect(p[0]).toBeGreaterThanOrEqual(120);
    expect(p[0]).toBeLessThanOrEqual(135);
    expect(p[2]).toBeGreaterThanOrEqual(250);
  });

  it('zeugt mit dem Radierer transparente Stellen', () => {
    const e = makeEditor(8, 8);
    e.setTool({ tool: 'eraser', size: 3, hardness: 1, opacity: 1 });
    e.pointerDown(4, 4);
    e.pointerUp(4, 4);
    expect(pixelAt(e, 4, 4)[3]).toBe(0);
  });

  it('füllt mit dem Farbeimer eine Fläche', () => {
    const e = makeEditor(6, 6);
    e.setTool({ tool: 'bucket', fg: '#00FF00', tolerance: 0 });
    e.pointerDown(2, 2);
    expect(pixelAt(e, 0, 0)).toEqual([0, 255, 0, 255]);
    expect(e.canUndo).toBe(true);
  });

  it('malt einen Verlauf und bricht ohne Ziehen ab', () => {
    const e = makeEditor(6, 1);
    e.setTool({ tool: 'gradient', fg: '#000000', bg: '#FFFFFF', gradientMode: 'fg-bg' });
    e.pointerDown(0.5, 0.5);
    e.pointerMove(2.5, 0.5);
    e.pointerMove(5.5, 0.5);
    e.pointerUp(5.5, 0.5);
    expect(pixelAt(e, 0, 0)[0]).toBeLessThan(60);
    expect(pixelAt(e, 5, 0)[0]).toBeGreaterThan(200);
    expect(e.preview).toBeNull();
  });

  it('erstellt Rechteck- und Ellipsen-Auswahlen per Ziehen', () => {
    const e = makeEditor(10, 10);
    e.setTool({ tool: 'marquee' });
    e.pointerDown(2, 2);
    e.pointerMove(6, 6);
    expect(e.preview?.kind).toBe('marquee');
    e.pointerUp(6, 6);
    expect(e.selection).not.toBeNull();
    expect(e.selection![3 * 10 + 3]).toBe(255);
    expect(e.selection![0]).toBe(0);
    // Klick ohne Ziehen hebt die Auswahl auf
    e.pointerDown(1, 1);
    e.pointerUp(1, 1);
    expect(e.selection).toBeNull();
    e.setTool({ tool: 'ellipse-select' });
    e.pointerDown(1, 1);
    e.pointerMove(9, 9);
    e.pointerUp(9, 9);
    expect(e.selection![5 * 10 + 5]).toBe(255);
    expect(e.selection![0]).toBe(0);
  });

  it('erstellt Lasso- und Zauberstab-Auswahlen', () => {
    const e = makeEditor(12, 12);
    e.setTool({ tool: 'lasso' });
    e.pointerDown(2, 2);
    e.pointerMove(9, 2);
    e.pointerMove(9, 9);
    e.pointerMove(2, 9);
    e.pointerUp(2, 9);
    expect(e.selection![5 * 12 + 5]).toBe(255);
    expect(e.selection![0]).toBe(0);
    e.deselect();
    expect(e.selection).toBeNull();
    e.setTool({ tool: 'wand', tolerance: 0 });
    e.pointerDown(3, 3);
    expect(e.selection).not.toBeNull();
    expect(e.selection![0]).toBe(255);
  });

  it('löscht, kopiert, schneidet und fügt über die Auswahl ein', () => {
    const e = makeEditor(10, 10);
    e.setTool({ fg: '#FF0000' });
    e.tool.tool = 'bucket';
    e.pointerDown(1, 1);
    e.setTool({ tool: 'marquee' });
    e.pointerDown(0, 0);
    e.pointerMove(4, 4);
    e.pointerUp(4, 4);
    expect(e.copySelection()).toBeNull();
    expect(e.clipboard).not.toBeNull();
    expect(e.clipboard!.width).toBe(4);
    expect(e.clipboard!.height).toBe(4);
    expect(e.pasteClipboard()).toBeNull();
    expect(e.layers).toHaveLength(2);
    expect(e.layers[1].name).toBe('Eingefügt');
    e.setActiveLayer(e.layers[0].id);
    expect(e.cutSelection()).toBeNull();
    expect(pixelAt(e, 1, 1)).toEqual([0, 0, 0, 0]);
    expect(e.deleteSelection()).toBeNull();
    e.deselect();
    expect(e.deleteSelection()).toMatch(/Keine Auswahl/);
    expect(e.pasteClipboard()).toBeNull();
    e.clipboard = null;
    expect(e.pasteClipboard()).toMatch(/Zwischenablage/);
  });

  it('wählt alles aus und invertiert die Auswahl', () => {
    const e = makeEditor(4, 4);
    e.selectAll();
    expect(e.selection!.every((v) => v === 255)).toBe(true);
    e.invertSelection();
    expect(e.selection).toBeNull();
    e.deselect();
    e.invertSelection();
    expect(e.selection!.every((v) => v === 255)).toBe(true);
  });

  it('zieht mit dem Verschieben-Werkzeug die aktive Ebene', () => {
    const e = makeEditor(8, 8);
    e.setTool({ fg: '#FF0000' });
    e.tool.tool = 'bucket';
    e.pointerDown(1, 1);
    // nur einen 2x2-Bereich verschieben
    e.setTool({ tool: 'marquee' });
    e.pointerDown(0, 0);
    e.pointerMove(2, 2);
    e.pointerUp(2, 2);
    e.setTool({ tool: 'move' });
    e.pointerDown(1, 1);
    e.pointerMove(3, 1);
    e.pointerUp(3, 1);
    expect(pixelAt(e, 0, 0)).toEqual([0, 0, 0, 0]);
    expect(pixelAt(e, 2, 0)).toEqual([255, 0, 0, 255]);
    expect(e.undo()).toBe(true);
    // Nach dem Rückgängigmachen ist die ursprüngliche (rote) Ebene wiederhergestellt.
    expect(pixelAt(e, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(pixelAt(e, 2, 0)).toEqual([255, 0, 0, 255]);
  });

  it('zeichnet Formen und Linien erst beim Loslassen', () => {
    const e = makeEditor(14, 14);
    e.deselect();
    e.setTool({ tool: 'rect', fg: '#0000FF', shapeMode: 'fill' });
    e.pointerDown(2, 2);
    e.pointerMove(10, 10);
    // Während des Ziehens nur Vorschau, noch keine Pixel auf der Ebene
    expect(e.preview?.kind).toBe('shape');
    expect(pixelAt(e, 5, 5)).toEqual([255, 255, 255, 255]);
    e.pointerUp(10, 10);
    expect(e.preview).toBeNull();
    expect(pixelAt(e, 5, 5)).toEqual([0, 0, 255, 255]);
    e.setTool({ tool: 'line', fg: '#000000', shapeStroke: 2 });
    e.pointerDown(0, 0);
    e.pointerMove(5, 0);
    e.pointerUp(5, 0);
    expect(pixelAt(e, 2, 0)).toEqual([0, 0, 0, 255]);
    e.setTool({ tool: 'ellipse', fg: '#00FF00', shapeMode: 'outline', shapeStroke: 2 });
    e.pointerDown(1, 1);
    e.pointerMove(12, 12);
    e.pointerUp(12, 12);
    expect(pixelAt(e, 6, 1)).toEqual([0, 255, 0, 255]);
  });

  it('setzt Text mit dem eingesetzten Rasterizer', () => {
    const e = makeEditor(10, 10);
    e.textRasterizer = () => {
      const data = new Uint8ClampedArray(2 * 2 * 4);
      data.set([255, 255, 255, 255], 0);
      return { width: 2, height: 2, data };
    };
    e.setTool({ tool: 'text', fg: '#FFFFFF', text: 'Hi' });
    e.pointerDown(3, 3);
    expect(pixelAt(e, 3, 3)).toEqual([255, 255, 255, 255]);
    // Pixel des Textes unterscheiden sich nicht von Weiß – Ebene transparent machen und prüfen
    const e2 = makeEditor(6, 6);
    e2.newDocument(6, 6, { background: 'transparent' });
    e2.textRasterizer = () => ({ width: 2, height: 2, data: new Uint8ClampedArray([10, 20, 30, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) });
    e2.setTool({ tool: 'text', text: 'X' });
    e2.pointerDown(1, 1);
    expect(pixelAt(e2, 1, 1)).toEqual([10, 20, 30, 255]);
    expect(pixelAt(e2, 2, 1)[3]).toBe(0);
    e2.setTool({ text: '   ' });
    e2.pointerDown(0, 0);
    e2.textRasterizer = null;
    e2.setTool({ text: 'X' });
    e2.pointerDown(0, 0);
  });

  it('nimmt Farben mit der Pipette auf und sagt bei Klick außerhalb nichts', () => {
    const e = makeEditor(4, 4);
    e.setTool({ tool: 'eyedropper' });
    e.pointerDown(1, 1);
    expect(e.tool.fg).toBe('#FFFFFF');
    e.tool.fg = '#000000';
    e.pointerDown(99, 99);
    expect(e.tool.fg).toBe('#000000');
  });

  it('schneidet per Zuschneide-Werkzeug zu', () => {
    const e = makeEditor(10, 10);
    e.setTool({ fg: '#FF0000' });
    e.tool.tool = 'bucket';
    e.pointerDown(0, 0);
    e.setTool({ tool: 'crop' });
    e.pointerDown(2, 3);
    e.pointerMove(6, 8);
    e.pointerUp(6, 8);
    expect(e.width).toBe(4);
    expect(e.height).toBe(5);
    expect(pixelAt(e, 0, 0)).toEqual([255, 0, 0, 255]);
  });
});

describe('Editor: Bildoperationen und Dateien', () => {
  it('spiegelt, dreht, skaliert und schneidet das Bild zu', () => {
    const e = makeEditor(8, 4);
    e.setTool({ tool: 'brush', fg: '#000000', size: 2, hardness: 1 });
    e.pointerDown(0.5, 0.5);
    e.pointerUp(0.5, 0.5);
    e.flipImage(true);
    expect(pixelAt(e, 7, 0)).toEqual([0, 0, 0, 255]);
    e.rotateImage('cw');
    expect(e.width).toBe(4);
    expect(e.height).toBe(8);
    // Oben rechts (7,0) landet beim Drehen im Uhrzeigersinn unten rechts (3,7).
    expect(pixelAt(e, 3, 7)).toEqual([0, 0, 0, 255]);
    e.rotateImage('180');
    // 180° dreht (3,7) nach oben links (0,0).
    expect(pixelAt(e, 0, 0)).toEqual([0, 0, 0, 255]);
    expect(e.resizeImage(8, 16)).toBeNull();
    expect(e.width).toBe(8);
    expect(e.resizeImage(0, 5)).toMatch(/Ungültige/);
    expect(e.cropToRect(0, 0, 4, 4)).toBeNull();
    expect(e.width).toBe(4);
    expect(e.cropToRect(1, 1, 1, 1)).toMatch(/zu klein/);
    expect(e.cropToSelection()).toMatch(/Keine Auswahl/);
  });

  it('wendet Filter auf die aktive Ebene an (mit Auswahl begrenzt)', () => {
    const e = makeEditor(4, 4);
    e.applyFilterToActive('invert');
    expect(pixelAt(e, 0, 0)).toEqual([0, 0, 0, 255]);
    e.setTool({ tool: 'marquee' });
    e.pointerDown(0, 0);
    e.pointerMove(2, 2);
    e.pointerUp(2, 2);
    e.applyFilterToActive('invert');
    expect(pixelAt(e, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(pixelAt(e, 3, 3)).toEqual([0, 0, 0, 255]);
  });

  it('speichert und lädt ein Projekt mit Verlauf und Dateinamen', () => {
    const e = makeEditor(5, 4);
    e.setTool({ fg: '#0000FF' });
    e.tool.tool = 'bucket';
    e.pointerDown(2, 2);
    e.addLayer('Oben');
    const bytes = e.toProjectBytes();
    e.markSaved('test.neroedit', 'C:\\tmp\\test.neroedit');
    expect(e.dirty).toBe(false);
    expect(e.filePath).toBe('C:\\tmp\\test.neroedit');
    const e2 = makeEditor(2, 2);
    expect(e2.loadProjectBytes(bytes, 'test.neroedit', 'C:\\tmp\\test.neroedit')).toBeNull();
    expect(e2.width).toBe(5);
    expect(e2.height).toBe(4);
    expect(e2.layers).toHaveLength(2);
    expect(e2.docName).toBe('test.neroedit');
    expect(pixelAt(e2, 2, 2)).toEqual([0, 0, 255, 255]);
    expect(e2.loadProjectBytes(new Uint8Array([1, 2, 3, 4]), 'kaputt.neroedit')).toMatch(/ZIP-Signatur/);
    expect(e2.width).toBe(5);
  });

  it('importiert Bilder als Dokument und meldet Fehler bei kaputten Daten', () => {
    const e = makeEditor(2, 2);
    const rgba = new Uint8ClampedArray(3 * 2 * 4).fill(200);
    expect(e.loadImageAsDocument(3, 2, rgba, 'foto.png', 'C:\\foto.png')).toBeNull();
    expect(e.width).toBe(3);
    expect(e.docName).toBe('foto.neroedit');
    expect(e.dirty).toBe(true);
    expect(pixelAt(e, 1, 1)).toEqual([200, 200, 200, 200]);
    expect(e.loadImageAsDocument(3, 2, new Uint8ClampedArray(4), 'kaputt.png')).toMatch(/unvollständig/);
    expect(e.loadImageAsDocument(0, 2, rgba, 'x.png')).toMatch(/Ungültige/);
  });

  it('bricht Zeigeroperationen sauber ab', () => {
    const e = makeEditor(6, 6);
    e.setTool({ tool: 'marquee' });
    e.pointerDown(1, 1);
    e.pointerMove(4, 4);
    e.cancelPointer();
    expect(e.pending).toBeNull();
    expect(e.preview).toBeNull();
    e.pointerMove(5, 5);
    e.pointerUp(5, 5);
    expect(e.selection).toBeNull();
  });
});
