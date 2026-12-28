// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  THEMES,
  addElementToSlide,
  createSlide,
  defaultChartSpec,
  newChartElement,
  newImageElement,
  newShapeElement,
  newTableElement,
  newTextElement,
} from './model';
import { exportPptx, importPptx, isPptx } from './pptx';
import type { AssetMap, ChartElement, ImageElement, Presentation, ShapeElement, Slide, TableElement, TextElement } from './types';

function buildDeck(): { pres: Presentation; assets: AssetMap } {
  const theme = THEMES[0];
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
  const assets: AssetMap = { 'img-test.png': { bytes: png, mime: 'image/png' } };

  let s1: Slide = createSlide('blank', theme);
  s1 = { ...s1, background: '#123456', notes: 'Notiz eins\nNotiz zwei' };
  s1 = addElementToSlide(
    s1,
    newTextElement(theme, {
      x: 100,
      y: 60,
      w: 900,
      h: 120,
      text: 'Hallo <Welt> & "Freunde"\nZweite Zeile',
      fontSize: 40,
      bold: true,
      italic: false,
      color: '#ffffff',
      align: 'center',
    }),
  );
  s1 = addElementToSlide(
    s1,
    newTextElement(theme, { x: 100, y: 200, w: 800, h: 200, text: 'Punkt 1\nPunkt 2', fontSize: 24, bullets: true, color: '#eafff2', fontFamily: 'Georgia' }),
  );
  s1 = addElementToSlide(s1, newShapeElement(theme, 'rect', { x: 40, y: 40, w: 120, h: 80, fill: '#00ff00' }));
  s1 = addElementToSlide(s1, newShapeElement(theme, 'ellipse', { x: 200, y: 40, w: 120, h: 80, fill: '#ff0000', stroke: '#0000ff', strokeWidth: 3 }));
  s1 = addElementToSlide(s1, newShapeElement(theme, 'arrow', { x: 400, y: 40, w: 160, h: 40, stroke: '#ffff00', strokeWidth: 5 }));
  s1 = addElementToSlide(s1, newShapeElement(theme, 'line', { x: 600, y: 60, w: 200, h: 20, stroke: '#00ffff', strokeWidth: 4 }));
  s1 = addElementToSlide(s1, newImageElement('img-test.png', theme, { x: 700, y: 300, w: 300, h: 200 }));
  s1 = addElementToSlide(
    s1,
    newTableElement(theme, [
      ['Name', 'Wert'],
      ['Alpha', '10'],
      ['Beta', '20'],
    ], { x: 100, y: 430, w: 500, h: 180 }),
  );
  const chartEl = newChartElement(defaultChartSpec(), theme, { x: 640, y: 430, w: 400, h: 220 });
  s1 = addElementToSlide(s1, chartEl);

  let s2: Slide = createSlide('title', theme);
  s2 = addElementToSlide(s2, newTextElement(theme, { x: 200, y: 200, w: 700, h: 100, text: 'Zweite Folie', fontSize: 44, bold: true, color: '#ffffff', rotation: 5 }));

  const pres: Presentation = {
    title: 'PPTX Test',
    theme,
    slides: [s1, s2],
  };
  return { pres, assets };
}

describe('PPTX-Export', () => {
  it('erzeugt ein gültiges OOXML-Paket mit Folien, Medien und Notizen', () => {
    const { pres, assets } = buildDeck();
    const bytes = exportPptx(pres, assets);
    expect(isPptx(bytes)).toBe(true);
    const files = unzipSync(bytes);
    for (const required of [
      '[Content_Types].xml',
      '_rels/.rels',
      'ppt/presentation.xml',
      'ppt/_rels/presentation.xml.rels',
      'ppt/slides/slide1.xml',
      'ppt/slides/slide2.xml',
      'ppt/slides/_rels/slide1.xml.rels',
      'ppt/slideMasters/slideMaster1.xml',
      'ppt/slideLayouts/slideLayout1.xml',
      'ppt/notesMasters/notesMaster1.xml',
      'ppt/notesSlides/notesSlide1.xml',
      'docProps/core.xml',
      'docProps/app.xml',
    ]) {
      expect(files[required], required).toBeDefined();
    }
    // Bild liegt als Medium im Paket
    const media = Object.keys(files).filter((n) => n.startsWith('ppt/media/'));
    expect(media.length).toBeGreaterThanOrEqual(1);

    const slide1 = strFromU8(files['ppt/slides/slide1.xml']);
    expect(slide1).toContain('Hallo &lt;Welt&gt; &amp; &quot;Freunde&quot;');
    expect(slide1).toContain('a:tbl');
    expect(slide1).toContain('prst="ellipse"');
    expect(slide1).toContain('prst="rightArrow"');
    expect(slide1).toContain('<p:pic>');
    expect(slide1).toContain('val="123456"');
    // Echte Aufzählung und Schriftart statt Text-Präfix
    expect(slide1).toContain('<a:buChar char="•"/>');
    expect(slide1).toContain('<a:latin typeface="Georgia"/>');
    expect(slide1).toContain('Punkt 1');
    expect(slide1).not.toContain('>• Punkt 1<');
    // Diagramm ohne Vorrender-Bild → als Tabelle exportiert
    expect(slide1).toContain('Kategorie 1');

    const notes = strFromU8(files['ppt/notesSlides/notesSlide1.xml']);
    expect(notes).toContain('Notiz eins');
    expect(notes).toContain('Notiz zwei');

    const presXml = strFromU8(files['ppt/presentation.xml']);
    expect(presXml).toContain('cx="12192000"');
    // Notizenfolie hängt an der Folie, nicht direkt an der Präsentation (OOXML-Schema)
    const presRels = strFromU8(files['ppt/_rels/presentation.xml.rels']);
    expect(presRels).not.toContain('notesSlide');
    expect(presRels).toContain('notesMaster');
    const slide1Rels = strFromU8(files['ppt/slides/_rels/slide1.xml.rels']);
    expect(slide1Rels).toContain('notesSlide');
    // Keine NotizenFolie für Folie 2
    expect(files['ppt/notesSlides/notesSlide2.xml']).toBeUndefined();
  });

  it('exportiert Diagramme als Bild, wenn ein gerendertes Bild vorliegt', () => {
    const { pres, assets } = buildDeck();
    const chartEl = pres.slides[0].elements.find((e): e is ChartElement => e.kind === 'chart')!;
    const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
    const bytes = exportPptx(pres, assets, { chartImages: { [chartEl.id]: { bytes: png, ext: 'png' } } });
    const files = unzipSync(bytes);
    const slide1 = strFromU8(files['ppt/slides/slide1.xml']);
    expect(slide1).toContain('name="Diagramm');
    const media = Object.keys(files).filter((n) => n.startsWith('ppt/media/'));
    expect(media.length).toBe(2);
  });

  it('kommt mit einer Präsentation ohne Notizen und ohne Bilder aus', () => {
    const pres: Presentation = {
      title: 'Schlicht',
      theme: THEMES[1],
      slides: [
        {
          id: 's1',
          layout: 'blank',
          elements: [newTextElement(THEMES[1], { text: 'Nur Text' })],
          notes: '',
          transition: { type: 'none', durationMs: 400 },
        },
      ],
    };
    const bytes = exportPptx(pres, {});
    const files = unzipSync(bytes);
    expect(files['ppt/presentation.xml']).toBeDefined();
    expect(Object.keys(files).some((n) => n.includes('notesSlides'))).toBe(false);
    const imported = importPptx(bytes);
    expect(imported.presentation.slides.length).toBe(1);
    const text = imported.presentation.slides[0].elements.find((e): e is TextElement => e.kind === 'text');
    expect(text?.text).toBe('Nur Text');
  });
});

describe('PPTX-Import', () => {
  it('liest eigene Exporte mit Text, Formen, Tabelle, Bild, Diagramm und Notizen', () => {
    const { pres, assets } = buildDeck();
    const bytes = exportPptx(pres, assets);
    const loaded = importPptx(bytes);

    expect(loaded.presentation.title).toBe('PPTX Test');
    expect(loaded.presentation.slides.length).toBe(2);

    const s1 = loaded.presentation.slides[0];
    expect(s1.background).toBe('#123456');
    expect(s1.notes).toContain('Notiz eins');
    expect(s1.notes).toContain('Notiz zwei');

    const texts = s1.elements.filter((e): e is TextElement => e.kind === 'text');
    expect(texts.length).toBeGreaterThanOrEqual(2);
    expect(texts[0].text).toBe('Hallo <Welt> & "Freunde"\nZweite Zeile');
    expect(texts[0].bold).toBe(true);
    expect(texts[0].align).toBe('center');
    expect(texts[0].fontSize).toBeGreaterThan(30);
    // Aufzählung und Schriftart bleiben beim Import erhalten
    const bulletText = texts.find((t) => t.text.includes('Punkt 1'));
    expect(bulletText?.text).toBe('Punkt 1\nPunkt 2');
    expect(bulletText?.bullets).toBe(true);
    expect(bulletText?.fontFamily).toBe('Georgia');

    const shapes = s1.elements.filter((e): e is ShapeElement => e.kind === 'shape');
    const shapeKinds = shapes.map((s) => s.shape);
    expect(shapeKinds).toContain('rect');
    expect(shapeKinds).toContain('ellipse');
    expect(shapeKinds).toContain('arrow');
    expect(shapeKinds).toContain('line');
    const ellipse = shapes.find((s) => s.shape === 'ellipse')!;
    expect(ellipse.fill.toLowerCase()).toBe('#ff0000');
    expect(ellipse.stroke.toLowerCase()).toBe('#0000ff');
    expect(ellipse.strokeWidth).toBeGreaterThanOrEqual(2);

    const images = s1.elements.filter((e): e is ImageElement => e.kind === 'image');
    expect(images.length).toBe(1);
    const asset = loaded.assets[images[0].assetId];
    expect(asset).toBeDefined();
    expect(Array.from(asset.bytes)).toEqual(Array.from(assets['img-test.png'].bytes));

    const tables = s1.elements.filter((e): e is TableElement => e.kind === 'table');
    expect(tables.length).toBeGreaterThanOrEqual(1);
    // Erste Tabelle ist die echte Tabelle; das Diagramm wurde ohne Vorrenderbild als Tabelle exportiert
    expect(tables[0].rows).toEqual([
      ['Name', 'Wert'],
      ['Alpha', '10'],
      ['Beta', '20'],
    ]);
    const chartTable = tables.find((t) => t.rows[0].includes('Kategorie 1'));
    expect(chartTable).toBeDefined();

    // Zweite Folie mit Drehung
    const s2 = loaded.presentation.slides[1];
    const s2texts = s2.elements.filter((e): e is TextElement => e.kind === 'text');
    const rotated = s2texts.find((t) => t.text === 'Zweite Folie');
    expect(rotated).toBeDefined();
    expect(Math.abs(rotated!.rotation ?? 0)).toBeGreaterThan(1);
    // Auch die übrigen Texte der Titelfolie bleiben erhalten
    expect(s2texts.some((t) => t.text === 'Titel der Präsentation')).toBe(true);
  });

  it('erzeugt aus erneutem Export→Import→Export weiterhin gültige Dateien', () => {
    const { pres, assets } = buildDeck();
    const first = importPptx(exportPptx(pres, assets));
    const secondBytes = exportPptx(first.presentation, first.assets);
    expect(isPptx(secondBytes)).toBe(true);
    const second = importPptx(secondBytes);
    expect(second.presentation.slides.length).toBe(2);
    const texts = second.presentation.slides[0].elements.filter((e): e is TextElement => e.kind === 'text');
    expect(texts[0].text).toBe('Hallo <Welt> & "Freunde"\nZweite Zeile');
  });

  it('weist beschädigte und fremde Dateien klar zurück', () => {
    expect(() => importPptx(new Uint8Array([1, 2, 3, 4]))).toThrow(/PowerPoint|ZIP/i);
    const noPresentation = zipSync({ 'foo.txt': strToU8('bar') });
    expect(() => importPptx(noPresentation)).toThrow(/presentation\.xml/i);
    const noSlides = zipSync({
      'ppt/presentation.xml': strToU8(
        '<?xml version="1.0"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldIdLst/></p:presentation>',
      ),
    });
    expect(() => importPptx(noSlides)).toThrow(/Folien/i);
  });

  it('löscht die temporären Bildzuordnungen nicht und bleibt für isPptx stabil', () => {
    const { pres, assets } = buildDeck();
    const bytes = exportPptx(pres, assets);
    expect(isPptx(bytes)).toBe(true);
    expect(isPptx(new Uint8Array([1, 2, 3]))).toBe(false);
  });
});
