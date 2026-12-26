import { describe, expect, it } from 'vitest';
import { THEMES, addElementToSlide, createSlide, defaultChartSpec, newChartElement, newImageElement, newShapeElement, newTableElement, newTextElement } from './model';
import { presentationToPdfHtml } from './pdf';
import type { AssetMap, Presentation } from './types';

describe('PDF-Export (HTML für Druck/PDF)', () => {
  const theme = THEMES[0];
  const assets: AssetMap = {
    'img-a.png': { bytes: new Uint8Array([137, 80, 78, 71, 1, 2, 3]), mime: 'image/png' },
  };

  function build(): Presentation {
    let slide = createSlide('blank', theme);
    slide = { ...slide, background: '#102030' };
    slide = addElementToSlide(slide, newTextElement(theme, { text: 'Hallo <script> & Welt', fontSize: 30, color: '#ffffff' }));
    slide = addElementToSlide(slide, newShapeElement(theme, 'rect', { fill: '#00ff00' }));
    slide = addElementToSlide(slide, newShapeElement(theme, 'line', { stroke: '#ff0000', strokeWidth: 4 }));
    slide = addElementToSlide(slide, newShapeElement(theme, 'triangle', { fill: '#0000ff' }));
    slide = addElementToSlide(slide, newImageElement('img-a.png', theme));
    slide = addElementToSlide(slide, newChartElement(defaultChartSpec(), theme, { x: 200, y: 200, w: 500, h: 300 }));
    slide = addElementToSlide(
      slide,
      newTableElement(theme, [
        ['A', 'B'],
        ['1', '2'],
      ]),
    );
    let slide2 = createSlide('title', theme);
    slide2 = addElementToSlide(slide2, newImageElement('fehlt.png', theme));
    return {
      title: 'PDF <Test>',
      theme,
      slides: [slide, slide2],
    };
  }

  it('erzeugt eine Seite pro Folie mit korrekter Seitengröße', () => {
    const html = presentationToPdfHtml(build(), assets);
    expect(html).toContain('@page');
    expect(html).toContain('1280px 720px');
    const slideCount = (html.match(/class="slide"/g) || []).length;
    expect(slideCount).toBe(2);
    expect(html).toContain('background:#102030');
    expect(html).toContain('<title>PDF &lt;Test&gt;</title>');
  });

  it('escaped Texte und bettet Bilder, Diagramme und Tabellen ein', () => {
    const html = presentationToPdfHtml(build(), assets);
    expect(html).toContain('Hallo &lt;script&gt; &amp; Welt');
    expect(html).not.toContain('Hallo <script>');
    expect(html).toContain('data:image/png;base64,');
    expect(html).toContain('<svg');
    expect(html).toContain('<table');
    expect(html).toContain('Bild fehlt');
    expect(html).toContain('<polygon');
  });

  it('rendert auch eine Präsentation ohne Elemente', () => {
    const pres: Presentation = {
      title: 'Leer',
      theme,
      slides: [
        { id: 'a', layout: 'blank', elements: [], notes: 'nur Notizen', transition: { type: 'none', durationMs: 400 } },
      ],
    };
    const html = presentationToPdfHtml(pres, {});
    expect((html.match(/class="slide"/g) || []).length).toBe(1);
    expect(html).not.toContain('nur Notizen');
  });
});
