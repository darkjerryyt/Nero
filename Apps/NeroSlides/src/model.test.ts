import { describe, expect, it } from 'vitest';
import {
  TEMPLATES,
  THEMES,
  addElementToSlide,
  applyLayoutToSlide,
  changeZOrder,
  createPresentation,
  createSlide,
  defaultChartSpec,
  deserializePresentation,
  duplicateElementInSlide,
  duplicateSlideAt,
  insertSlide,
  moveSlide,
  newChartElement,
  newImageElement,
  newShapeElement,
  newTableElement,
  newTextElement,
  normalizePresentation,
  parseChartJson,
  presentationFromOutline,
  removeElementFromSlide,
  removeSlide,
  serializePresentation,
  slidesFromOutline,
  updateElementInSlide,
  updateSlideAt,
} from './model';
import type { AssetMap, ChartElement, ImageElement, Presentation, ShapeElement, TableElement, TextElement } from './types';

const theme = THEMES[0];

function deck(): Presentation {
  return createPresentation('neon', 'Testdeck');
}

describe('Vorlagen und Präsentationserstellung', () => {
  it('bietet mindestens vier Vorlagen mit eigenen Folien', () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(4);
    for (const tpl of TEMPLATES) {
      const slides = tpl.make();
      expect(slides.length).toBeGreaterThanOrEqual(1);
      const ids = new Set(slides.map((s) => s.id));
      expect(ids.size).toBe(slides.length);
      for (const s of slides) {
        expect(Array.isArray(s.elements)).toBe(true);
        const elIds = new Set(s.elements.map((e) => e.id));
        expect(elIds.size).toBe(s.elements.length);
      }
    }
  });

  it('erstellt eine Präsentation mit Titel und angepasster Titelfolie', () => {
    const pres = createPresentation('neon', 'Quartalsbericht');
    expect(pres.title).toBe('Quartalsbericht');
    const firstTexts = pres.slides[0].elements.filter((e): e is TextElement => e.kind === 'text');
    expect(firstTexts.some((t) => t.text === 'Quartalsbericht')).toBe(true);
    expect(pres.slides.length).toBeGreaterThanOrEqual(3);
  });

  it('erstellt alle Layouts mit Inhalt', () => {
    const layouts = ['title', 'titleContent', 'twoCols', 'imageText', 'section', 'blank'] as const;
    for (const layout of layouts) {
      const slide = createSlide(layout, theme);
      expect(slide.layout).toBe(layout);
      if (layout === 'blank') expect(slide.elements.length).toBe(0);
      else expect(slide.elements.length).toBeGreaterThan(0);
    }
  });
});

describe('Folien-Operationen', () => {
  it('fügt Folien ein, dupliziert, verschiebt und löscht sie', () => {
    let pres = deck();
    const count = pres.slides.length;
    const added = insertSlide(pres, createSlide('section', theme), 1);
    expect(added.slides.length).toBe(count + 1);
    expect(added.slides[1].layout).toBe('section');

    pres = added;
    const sourceId = pres.slides[0].id;
    const dup = duplicateSlideAt(pres, 0);
    expect(dup.slides.length).toBe(count + 2);
    expect(dup.slides[1].id).not.toBe(sourceId);
    // Element-IDs der Kopie sind neu
    const origElementIds = new Set(pres.slides[0].elements.map((e) => e.id));
    for (const el of dup.slides[1].elements) expect(origElementIds.has(el.id)).toBe(false);

    const moved = moveSlide(dup, 0, count + 1);
    expect(moved.slides[moved.slides.length - 1].id).toBe(sourceId);

    const removed = removeSlide(moved, 0);
    expect(removed.slides.length).toBe(count + 1);
    expect(removed.slides.some((s) => s.id === sourceId)).toBe(true);
  });

  it('behält immer mindestens eine Folie', () => {
    let pres: Presentation = createPresentation('blank', 'Einzeln');
    pres = { ...pres, slides: [pres.slides[0]] };
    const result = removeSlide(pres, 0);
    expect(result.slides.length).toBe(1);
  });

  it('ändert Folieneigenschaften unveränderlich', () => {
    const pres = deck();
    const next = updateSlideAt(pres, 0, (s) => ({ ...s, notes: 'Hinweis' }));
    expect(next.slides[0].notes).toBe('Hinweis');
    expect(pres.slides[0].notes).not.toBe('Hinweis');
    expect(updateSlideAt(pres, 99, (s) => s)).toBe(pres);
  });
});

describe('Element-Operationen', () => {
  it('fügt Elemente hinzu, aktualisiert und entfernt sie', () => {
    const slide0 = createSlide('blank', theme);
    const text = newTextElement(theme, { text: 'Hallo' });
    let slide = addElementToSlide(slide0, text);
    expect(slide.elements.length).toBe(1);
    slide = updateElementInSlide(slide, text.id, { text: 'Welt', fontWeight: 700 });
    const updated = slide.elements[0] as TextElement;
    expect(updated.text).toBe('Welt');
    slide = removeElementFromSlide(slide, text.id);
    expect(slide.elements.length).toBe(0);
  });

  it('dupliziert Elemente mit Versatz und neuer ID', () => {
    const slide = addElementToSlide(createSlide('blank', theme), newShapeElement(theme, 'rect', { x: 100, y: 100 }));
    const original = slide.elements[0];
    const { slide: next, element } = duplicateElementInSlide(slide, original.id);
    expect(next.elements.length).toBe(2);
    expect(element).not.toBeNull();
    expect(element!.id).not.toBe(original.id);
    expect(element!.x).toBe(original.x + 28);
    expect(element!.y).toBe(original.y + 28);
    expect(duplicateElementInSlide(slide, 'fehlt').element).toBeNull();
  });

  it('ändert die Ebenenreihenfolge', () => {
    let slide = createSlide('blank', theme);
    const a = newShapeElement(theme, 'rect', { x: 0 });
    const b = newShapeElement(theme, 'ellipse', { x: 10 });
    const c = newShapeElement(theme, 'triangle', { x: 20 });
    slide = addElementToSlide(addElementToSlide(addElementToSlide(slide, a), b), c);
    const ids = (s: typeof slide) => s.elements.map((e) => e.id);

    expect(ids(changeZOrder(slide, a.id, 'front'))).toEqual([b.id, c.id, a.id]);
    expect(ids(changeZOrder(slide, c.id, 'back'))).toEqual([c.id, a.id, b.id]);
    expect(ids(changeZOrder(slide, a.id, 'forward'))).toEqual([b.id, a.id, c.id]);
    expect(ids(changeZOrder(slide, c.id, 'backward'))).toEqual([a.id, c.id, b.id]);
    expect(changeZOrder(slide, 'fehlt', 'front')).toBe(slide);
  });

  it('wendet Layouts an, ohne eigene Formen zu verlieren und ohne Deko zu stapeln', () => {
    let slide = createSlide('title', theme);
    const custom = newShapeElement(theme, 'ellipse', { x: 900, y: 500, w: 120, h: 120 });
    slide = addElementToSlide(slide, custom);
    const once = applyLayoutToSlide(slide, 'twoCols', theme);
    const twice = applyLayoutToSlide(once, 'twoCols', theme);
    const shapesOnce = once.elements.filter((e) => e.kind === 'shape').length;
    const shapesTwice = twice.elements.filter((e) => e.kind === 'shape').length;
    expect(shapesTwice).toBe(shapesOnce);
    expect(once.elements.some((e) => e.id === custom.id)).toBe(true);
    // Alle Texte der Titelfolie bleiben erhalten
    const texts = once.elements.filter((e): e is TextElement => e.kind === 'text').map((t) => t.text);
    expect(texts.some((t) => t.includes('Titel der Präsentation'))).toBe(true);
    expect(once.layout).toBe('twoCols');
  });

  it('wendet ein leeres Layout auf eine leere Folie vollständig an', () => {
    const slide = createSlide('blank', theme);
    const applied = applyLayoutToSlide(slide, 'title', theme);
    expect(applied.id).toBe(slide.id);
    expect(applied.elements.length).toBeGreaterThan(0);
    expect(applied.layout).toBe('title');
  });
});

describe('Dateiformat .neroslides', () => {
  function sampleDeck(): { pres: Presentation; assets: AssetMap } {
    const pres = createPresentation('business', 'Dateitest');
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4, 5]);
    const assets: AssetMap = { 'img-test.png': { bytes: png, mime: 'image/png' } };
    let slide = pres.slides[0];
    slide = addElementToSlide(slide, newImageElement('img-test.png', pres.theme));
    slide = addElementToSlide(slide, newChartElement(defaultChartSpec(), pres.theme));
    slide = addElementToSlide(
      slide,
      newTableElement(pres.theme, [
        ['A', 'B'],
        ['1', '2'],
      ]),
    );
    const nextPres: Presentation = { ...pres, slides: [slide, ...pres.slides.slice(1)] };
    return { pres: nextPres, assets };
  }

  it('serialisiert und liest Präsentation samt Assets verlustfrei', () => {
    const { pres, assets } = sampleDeck();
    const bytes = serializePresentation(pres, assets);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);

    const loaded = deserializePresentation(bytes);
    expect(loaded.presentation.title).toBe('Dateitest');
    expect(loaded.presentation.slides.length).toBe(pres.slides.length);
    expect(Object.keys(loaded.assets)).toEqual(['img-test.png']);
    expect(Array.from(loaded.assets['img-test.png'].bytes)).toEqual(Array.from(assets['img-test.png'].bytes));
    expect(loaded.assets['img-test.png'].mime).toBe('image/png');

    const kinds = loaded.presentation.slides[0].elements.map((e) => e.kind);
    expect(kinds).toContain('text');
    expect(kinds).toContain('image');
    expect(kinds).toContain('chart');
    expect(kinds).toContain('table');
    const loadedText = loaded.presentation.slides[0].elements.find((e): e is TextElement => e.kind === 'text')!;
    const origText = pres.slides[0].elements.find((e): e is TextElement => e.kind === 'text')!;
    expect(loadedText.text).toBe(origText.text);
    const loadedTable = loaded.presentation.slides[0].elements.find((e): e is TableElement => e.kind === 'table')!;
    expect(loadedTable.rows).toEqual([
      ['A', 'B'],
      ['1', '2'],
    ]);
    const loadedChart = loaded.presentation.slides[0].elements.find((e): e is ChartElement => e.kind === 'chart')!;
    expect(loadedChart.spec.series[0].values).toEqual([12, 18, 9]);
  });

  it('ist idempotent bei erneutem Speichern und Laden', () => {
    const { pres, assets } = sampleDeck();
    const first = deserializePresentation(serializePresentation(pres, assets));
    const second = deserializePresentation(serializePresentation(first.presentation, first.assets));
    expect(second.presentation).toEqual(first.presentation);
  });

  it('weist ungültige Dateien klar zurück', () => {
    expect(() => deserializePresentation(new Uint8Array([1, 2, 3, 4]))).toThrow(/Nero-Datei|ZIP/i);
    expect(() => deserializePresentation(new Uint8Array(0))).toThrow();
    expect(() => normalizePresentation(null)).toThrow();
    expect(() => normalizePresentation({ slides: 'kaputt' })).toThrow();
  });

  it('normalisiert beschädigte Präsentationsdaten und verwirft ungültige Elemente', () => {
    const raw = {
      title: 42,
      theme: { accent: '#00ff00' },
      slides: [
        {
          layout: 'unbekannt',
          elements: [
            { kind: 'text', text: 'Bleibt' },
            { kind: 'unbekannt' },
            { kind: 'chart', spec: { type: 'bar', labels: [], series: [] } },
            { kind: 'chart', spec: 'kaputt' },
            { kind: 'table', rows: [] },
            { kind: 'image' },
            { kind: 'text', text: 7, fontSize: -50, x: 'NaN' },
          ],
          transition: { type: 'fade' },
        },
      ],
    };
    const pres = normalizePresentation(raw);
    expect(pres.title).toBe('Präsentation');
    expect(pres.slides.length).toBe(1);
    const kinds = pres.slides[0].elements.map((e) => e.kind);
    expect(kinds).toEqual(['text', 'chart', 'text']);
    const first = pres.slides[0].elements[0] as TextElement;
    expect(first.text).toBe('Bleibt');
    expect(first.fontSize).toBeGreaterThanOrEqual(6);
  });

  it('liefert bei leerer Folienliste eine leere Folie', () => {
    const pres = normalizePresentation({ title: 'Leer', slides: [] });
    expect(pres.slides.length).toBe(1);
  });
});

describe('Interop: NeroText-Gliederung und Diagramm-JSON', () => {
  const outline = {
    title: 'Bericht',
    sections: [
      { heading: 'Einleitung', level: 1, bullets: ['Punkt A', 'Punkt B'] },
      { heading: 'Zahlen', level: 2, bullets: [] },
    ],
  };

  it('erzeugt Titel- und Inhaltsfolien aus einer Gliederung', () => {
    const slides = slidesFromOutline(outline, theme);
    expect(slides.length).toBe(3);
    const allText = slides.flatMap((s) => s.elements.filter((e): e is TextElement => e.kind === 'text').map((e) => e.text));
    expect(allText).toContain('Bericht');
    expect(allText).toContain('Einleitung');
    expect(allText.some((t) => t.includes('Punkt A') && t.includes('Punkt B'))).toBe(true);
    expect(allText).toContain('Zahlen');
    // Keine Folie ist leer
    for (const s of slides) expect(s.elements.length).toBeGreaterThan(0);
  });

  it('baut eine vollständige Präsentation aus der Gliederung', () => {
    const pres = presentationFromOutline(outline, theme);
    expect(pres.title).toBe('Bericht');
    expect(pres.slides.length).toBe(3);
    expect(pres.theme.name).toBe(theme.name);
  });

  it('liest gültige Diagramm-JSON und lehnt ungültige ab', () => {
    const spec = parseChartJson(
      JSON.stringify({ neroChart: 1, title: 'Umsatz', type: 'bar', labels: ['A', 'B'], series: [{ name: 'S', values: [1, 2] }] }),
    );
    expect(spec.type).toBe('bar');
    expect(spec.series[0].values).toEqual([1, 2]);
    expect(() => parseChartJson('kein json')).toThrow();
    expect(() => parseChartJson(JSON.stringify({ foo: 'bar' }))).toThrow();
  });
});

describe('Elementtypen', () => {
  it('erstellt Bild-, Form- und Tabellenelemente mit sinnvollen Standardwerten', () => {
    const img: ImageElement = newImageElement('a.png', theme);
    expect(img.kind).toBe('image');
    expect(img.w).toBeGreaterThan(50);
    const shape: ShapeElement = newShapeElement(theme, 'line');
    expect(shape.strokeWidth).toBeGreaterThan(0);
    expect(shape.fill).toBe('transparent');
    const table = newTableElement(theme);
    expect(table.rows.length).toBe(3);
    expect(table.rows[0].length).toBe(3);
  });
});

