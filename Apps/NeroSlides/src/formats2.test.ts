// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import {
  THEMES,
  addElementToSlide,
  createPresentation,
  createSlide,
  defaultMaster,
  newInkElement,
  newMediaElement,
  newShapeElement,
  newTextElement,
} from './model';
import { presentationToPdfHtml } from './pdf';
import { exportPptx, importPptx, isPptx } from './pptx';
import type { AssetMap, Presentation, Slide, TextElement } from './types';

const theme = THEMES[0];

function masterDeck(): Presentation {
  let slide: Slide = createSlide('blank', theme);
  slide = addElementToSlide(
    slide,
    newTextElement(theme, { x: 100, y: 100, w: 900, h: 120, text: 'Inhalt der Folie', fontSize: 36, color: '#ffffff' }),
  );
  slide = addElementToSlide(slide, newShapeElement(theme, 'diamond', { x: 100, y: 300, w: 120, h: 120, fill: '#00c8ff' }));
  slide = addElementToSlide(slide, newShapeElement(theme, 'star', { x: 260, y: 300, w: 120, h: 120, fill: '#ffb020' }));
  slide = addElementToSlide(slide, newShapeElement(theme, 'callout', { x: 420, y: 300, w: 220, h: 120, fill: '#ff5d5d' }));
  slide = addElementToSlide(
    slide,
    newInkElement(theme, {
      x: 700,
      y: 300,
      w: 220,
      h: 120,
      points: [
        { x: 0, y: 0 },
        { x: 0.5, y: 0.8 },
        { x: 1, y: 0.1 },
      ],
      color: '#ff00aa',
      strokeWidth: 7,
    }),
  );
  slide = { ...slide, section: 'Test', transition: { type: 'wipe', durationMs: 600 } };
  return {
    title: 'Master-Deck',
    theme,
    slides: [slide],
    master: {
      ...defaultMaster(),
      brandText: 'NERO · {{titel}}',
      footerText: 'Vertraulich {{nr}}',
      showSlideNumber: true,
      showFooter: true,
      showDate: true,
      elements: [newShapeElement(theme, 'rect', { x: 0, y: 0, w: 1280, h: 8, fill: '#00ff00' })],
    },
  };
}

describe('PDF-Export 2.0', () => {
  it('rendert Master, Markentext, Fußzeile, Datum und Foliennummer', () => {
    const html = presentationToPdfHtml(masterDeck(), {});
    expect(html).toContain('NERO · Master-Deck');
    expect(html).toContain('Vertraulich 1');
    expect(html).toContain('Folie 1');
    expect((html.match(/class="slide"/g) || []).length).toBe(1);
    expect(html).toContain('<polygon'); // Raute/Stern
    expect(html).toContain('Inhalt der Folie');
  });

  it('rendert neue Formen, Freihandzeichnungen und Medien', () => {
    const pres = masterDeck();
    const assets: AssetMap = {
      'media-v.mp4': { bytes: new Uint8Array([1, 2, 3]), mime: 'video/mp4' },
    };
    const withMedia: Presentation = {
      ...pres,
      slides: [
        addElementToSlide(
          pres.slides[0],
          newMediaElement('media-v.mp4', 'video', theme, { x: 700, y: 450, w: 400, h: 220 }),
        ),
      ],
    };
    const html = presentationToPdfHtml(withMedia, assets);
    expect(html).toContain('<video');
    expect(html).toContain('data:video/mp4;base64,');
    expect(html).toContain('<polyline');
    expect(html).toContain('#ff00aa');
    expect(html).toContain('<path'); // Sprechblase
    // Fehlendes Video zeigt Platzhalter
    const missing = presentationToPdfHtml(
      { ...pres, slides: [addElementToSlide(createSlide('blank', theme), newMediaElement('fehlt.mp4', 'video', theme))] },
      {},
    );
    expect(missing).toContain('Video fehlt');
  });

  it('nutzt den Master-Hintergrund und überschreibt Felder je Folie', () => {
    const pres = masterDeck();
    pres.master = { ...pres.master!, background: '#102030' };
    pres.slides[0] = { ...pres.slides[0], fields: { showSlideNumber: false, footerText: 'Nur diese Folie' } };
    const html = presentationToPdfHtml(pres, {});
    expect(html).toContain('background:#102030');
    expect(html).toContain('Nur diese Folie');
    expect(html).not.toContain('Folie 1');
  });
});

describe('PPTX-Export/Import 2.0', () => {
  it('exportiert neue Formen, Master, Felder und Übergänge', () => {
    const bytes = exportPptx(masterDeck(), {});
    expect(isPptx(bytes)).toBe(true);
    const files = unzipSync(bytes);
    const slide = strFromU8(files['ppt/slides/slide1.xml']);
    expect(slide).toContain('prst="diamond"');
    expect(slide).toContain('prst="star5"');
    expect(slide).toContain('prst="wedgeRoundRectCallout"');
    expect(slide).toContain('<p:transition spd="med"><p:wipe/></p:transition>');
    expect(slide).toContain('NERO · Master-Deck');
    expect(slide).toContain('Vertraulich 1');
    expect(slide).toContain('NeroMaster');
  });

  it('importiert eigene Exporte ohne doppelte Master-Texte', () => {
    const loaded = importPptx(exportPptx(masterDeck(), {}));
    expect(loaded.presentation.slides.length).toBe(1);
    const texts = loaded.presentation.slides[0].elements.filter((e): e is TextElement => e.kind === 'text');
    expect(texts.some((t) => t.text === 'Inhalt der Folie')).toBe(true);
    expect(texts.some((t) => t.text === 'NERO · Master-Deck')).toBe(false);
    expect(texts.some((t) => t.text === 'Folie 1')).toBe(false);
    const shapes = loaded.presentation.slides[0].elements.filter((e) => e.kind === 'shape');
    const kinds = shapes.map((s) => (s.kind === 'shape' ? s.shape : ''));
    expect(kinds).toEqual(expect.arrayContaining(['diamond', 'star', 'callout']));
  });

  it('überspringt Foliennummer-, Fußzeilen- und Datumsplatzhalter beim Import', () => {
    // Eigenes Deck ohne Master exportieren und die Folie um Platzhalter ergänzen
    const base = createPresentation('blank', 'Platzhalter');
    const files = unzipSync(exportPptx(base, {}));
    const slidePath = 'ppt/slides/slide1.xml';
    let xml = strFromU8(files[slidePath]);
    const placeholder = (id: number, type: string, text: string) =>
      `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Platzhalter"/><p:cNvSpPr/><p:nvPr><p:ph type="${type}"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="457200"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="de-DE"/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
    xml = xml.replace('</p:spTree>', `${placeholder(90, 'sldNum', '7')}${placeholder(91, 'ftr', 'Fußzeile')}${placeholder(92, 'dt', '27.12.2026')}</p:spTree>`);
    files[slidePath] = new TextEncoder().encode(xml);
    const loaded = importPptx(zipSync(files));
    const allText = loaded.presentation.slides[0].elements
      .filter((e): e is TextElement => e.kind === 'text')
      .map((t) => t.text);
    expect(allText).not.toContain('7');
    expect(allText).not.toContain('Fußzeile');
    expect(allText).not.toContain('27.12.2026');
  });
});
