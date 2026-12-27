import { describe, expect, it } from 'vitest';
import {
  LAYOUTS,
  SHAPES,
  SMARTART_KINDS,
  TEMPLATES,
  TEMPLATE_CATEGORIES,
  THEMES,
  TRANSITIONS,
  addElementToSlide,
  animationsOf,
  assignSectionToRange,
  clone,
  collectAssetIds,
  createPresentation,
  createSlide,
  createSmartArtElements,
  defaultMaster,
  deserializePresentation,
  effectiveFields,
  effectiveSlideBackground,
  formatFieldDate,
  insertSlidesFrom,
  listSections,
  masterElementsForSlide,
  mergeAssets,
  mergePresentations,
  newInkElement,
  newMediaElement,
  newShapeElement,
  normalizePresentation,
  parseChartJson,
  renameSection,
  sectionGroups,
  serializePresentation,
  setElementAnimations,
  setSlideSection,
  updateSlideAt,
} from './model';
import type { AssetMap, InkElement, MediaElement, Presentation, ShapeElement, Slide, TextElement } from './types';

const theme = THEMES[0];

function sampleSlide(): Slide {
  return createSlide('blank', theme);
}

describe('Version 2.0: Layouts, Formen, Übergänge und Vorlagen', () => {
  it('bietet neue Layouts, Formen und Übergänge', () => {
    expect(LAYOUTS.map((l) => l.id)).toEqual(expect.arrayContaining(['quote', 'chartFocus']));
    expect(SHAPES.map((s) => s.id)).toEqual(expect.arrayContaining(['diamond', 'star', 'callout']));
    expect(TRANSITIONS.map((t) => t.id)).toEqual(expect.arrayContaining(['push', 'wipe', 'morph', 'cover', 'dissolve']));
    for (const layout of ['quote', 'chartFocus'] as const) {
      const slide = createSlide(layout, theme);
      expect(slide.layout).toBe(layout);
      expect(slide.elements.length).toBeGreaterThan(0);
    }
  });

  it('deckt alle Vorlagen-Kategorien mit echten Folien ab', () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(8);
    const cats = new Set(TEMPLATES.map((t) => t.category));
    for (const c of TEMPLATE_CATEGORIES) {
      if (['standard', 'business', 'schule', 'wissenschaft', 'technik', 'kreativ', 'minimal'].includes(c.id)) {
        expect(cats.has(c.id), `Kategorie ${c.id}`).toBe(true);
      }
    }
    for (const tpl of TEMPLATES) {
      const slides = tpl.make();
      expect(slides.length).toBeGreaterThanOrEqual(1);
      expect(new Set(slides.map((s) => s.id)).size).toBe(slides.length);
    }
    // Beispielvorlage nutzt Abschnitte, Zitat- und Diagrammfolie
    const wissenschaft = TEMPLATES.find((t) => t.id === 'wissenschaft')!;
    const slides = wissenschaft.make();
    expect(slides.some((s) => s.layout === 'quote')).toBe(true);
    expect(slides.some((s) => s.layout === 'chartFocus')).toBe(true);
    expect(slides.some((s) => s.section === 'Ergebnisse')).toBe(true);
    expect(wissenschaft.theme.headingFont).not.toBe(theme.headingFont);
  });

  it('behält beim Erstellen einer Präsentation einen Standardmaster', () => {
    const pres = createPresentation('technik', 'Architektur');
    expect(pres.master).toBeDefined();
    expect(pres.master!.showSlideNumber).toBe(false);
    expect(pres.theme.name).toBe('Technik');
  });
});

describe('Abschnitte', () => {
  it('setzt, gruppiert und benennt Abschnitte um', () => {
    let pres: Presentation = createPresentation('blank', 'Abschnitte');
    pres = { ...pres, slides: [sampleSlide(), sampleSlide(), sampleSlide(), sampleSlide()] };
    pres = setSlideSection(pres, 0, 'Einleitung');
    pres = setSlideSection(pres, 1, 'Einleitung');
    pres = setSlideSection(pres, 2, 'Hauptteil');
    expect(listSections(pres)).toEqual(['Einleitung', 'Hauptteil']);
    const groups = sectionGroups(pres);
    expect(groups.map((g) => g.name)).toEqual(['Einleitung', 'Hauptteil', null]);
    expect(groups[0].items.map((x) => x.index)).toEqual([0, 1]);
    expect(groups[1].items.map((x) => x.index)).toEqual([2]);
    expect(groups[2].items.map((x) => x.index)).toEqual([3]);

    const renamed = renameSection(pres, 'Einleitung', 'Start');
    expect(listSections(renamed)).toEqual(['Start', 'Hauptteil']);
    expect(renamed.slides[0].section).toBe('Start');

    const cleared = setSlideSection(pres, 0, '');
    expect(cleared.slides[0].section).toBeUndefined();

    const assigned = assignSectionToRange(pres, 0, 2, 'Block');
    expect(assigned.slides.slice(0, 3).every((s) => s.section === 'Block')).toBe(true);
    expect(assigned.slides[3].section).toBeUndefined();
    // Unveränderlichkeit
    expect(pres.slides[0].section).toBe('Einleitung');
  });
});

describe('Folienmaster und Felder', () => {
  it('löst Markentext, Platzhalter und Felder je Folie auf', () => {
    const pres = createPresentation('neon', 'Jahresbericht');
    const master = {
      ...defaultMaster(),
      brandText: 'NERO · {{titel}}',
      footerText: 'Vertraulich · {{nr}}',
      showSlideNumber: true,
      showFooter: true,
      showDate: true,
      elements: [newShapeElement(theme, 'rect', { x: 0, y: 0, w: 1280, h: 6, fill: '#00ff00' })],
    };
    const withMaster: Presentation = { ...pres, master };
    const els = masterElementsForSlide(withMaster, 0);
    const texts = els.filter((e): e is TextElement => e.kind === 'text').map((e) => e.text);
    expect(texts).toContain('NERO · Jahresbericht');
    expect(texts).toContain('Vertraulich · 1');
    expect(texts).toContain('Folie 1');
    expect(texts.some((t) => t === formatFieldDate(new Date(), 'short'))).toBe(true);
    expect(els.some((e) => e.kind === 'shape')).toBe(true);
    // IDs sind für Master-Elemente eindeutig mit Präfix
    expect(els.every((e) => e.id.startsWith('master-'))).toBe(true);
  });

  it('erlaubt folienspezifische Überschreibungen der Felder', () => {
    const pres: Presentation = {
      ...createPresentation('blank', 'Felder'),
      master: { ...defaultMaster(), showSlideNumber: true, showFooter: true, footerText: 'Standard', showDate: false },
    };
    const slide: Slide = { ...sampleSlide(), fields: { showSlideNumber: false, footerText: 'Eigene Fußzeile' } };
    const p2 = { ...pres, slides: [slide] };
    const eff = effectiveFields(p2, slide);
    expect(eff.showSlideNumber).toBe(false);
    expect(eff.showFooter).toBe(true);
    expect(eff.footerText).toBe('Eigene Fußzeile');
    const texts = masterElementsForSlide(p2, 0)
      .filter((e): e is TextElement => e.kind === 'text')
      .map((e) => e.text);
    expect(texts).toContain('Eigene Fußzeile');
    expect(texts.some((t) => t.startsWith('Folie '))).toBe(false);
  });

  it('nutzt Master-Hintergrund, wenn die Folie keinen eigenen hat', () => {
    const pres = createPresentation('blank', 'Hintergrund');
    pres.master = { ...defaultMaster(), background: '#123456' };
    const slide = pres.slides[0];
    expect(effectiveSlideBackground(pres, slide)).toBe('#123456');
    expect(effectiveSlideBackground(pres, { ...slide, background: '#abcdef' })).toBe('#abcdef');
  });

  it('formatiert Datum kurz und lang', () => {
    const d = new Date(2026, 11, 27);
    expect(formatFieldDate(d, 'short')).toMatch(/27\.12\.2026/);
    expect(formatFieldDate(d, 'long')).toContain('Dezember');
  });

  it('behält Master, Felder und Probenzeit beim Speichern und Laden', () => {
    let pres = createPresentation('blank', 'Masterdatei');
    pres = {
      ...pres,
      master: { ...defaultMaster(), brandText: 'Marke', showSlideNumber: true, footerText: 'Fuß', elements: [newShapeElement(theme, 'ellipse')] },
      slides: [{ ...pres.slides[0], section: 'Start', fields: { showDate: true }, rehearsalMs: 42000 }],
    };
    const loaded = deserializePresentation(serializePresentation(pres, {}));
    expect(loaded.presentation.master?.brandText).toBe('Marke');
    expect(loaded.presentation.master?.showSlideNumber).toBe(true);
    expect(loaded.presentation.master?.elements.length).toBe(1);
    expect(loaded.presentation.slides[0].section).toBe('Start');
    expect(loaded.presentation.slides[0].fields?.showDate).toBe(true);
    expect(loaded.presentation.slides[0].rehearsalMs).toBe(42000);
    const second = deserializePresentation(serializePresentation(loaded.presentation, loaded.assets));
    expect(second.presentation).toEqual(loaded.presentation);
  });

  it('normalisiert beschädigte Master- und Feldeinträge', () => {
    const pres = normalizePresentation({
      title: 'Kaputt',
      slides: [{ layout: 'gibt-es-nicht', fields: { showFooter: 'ja' }, rehearsalMs: -5 }],
      master: { showSlideNumber: 1, elements: [{ kind: 'unbekannt' }], dateFormat: 'riesig' },
    });
    expect(pres.master?.showSlideNumber).toBe(false);
    expect(pres.master?.dateFormat).toBe('short');
    expect(pres.master?.elements).toEqual([]);
    expect(pres.slides[0].fields).toBeUndefined();
    expect(pres.slides[0].rehearsalMs).toBeUndefined();
  });
});

describe('SmartArt-ähnliche Grafiken', () => {
  it('erzeugt Prozess-, Zyklus- und Listengrafiken aus echten Elementen', () => {
    expect(SMARTART_KINDS.map((k) => k.id)).toEqual(['process', 'cycle', 'list']);
    for (const kind of ['process', 'cycle', 'list'] as const) {
      const els = createSmartArtElements(kind, ['Planen', 'Bauen', 'Prüfen'], theme);
      expect(els.length).toBeGreaterThanOrEqual(6);
      const texts = els.filter((e): e is TextElement => e.kind === 'text').map((e) => e.text);
      expect(texts).toEqual(expect.arrayContaining(['Planen', 'Bauen', 'Prüfen']));
      expect(new Set(els.map((e) => e.id)).size).toBe(els.length);
      for (const el of els) {
        expect(el.w).toBeGreaterThan(0);
        expect(el.h).toBeGreaterThan(0);
      }
    }
    // Zyklus ergänzt bei zwei Punkten auf drei Knoten und zeichnet Pfeile
    const cycle = createSmartArtElements('cycle', ['A', 'B'], theme);
    expect(cycle.filter((e) => e.kind === 'shape' && e.shape === 'arrow').length).toBeGreaterThanOrEqual(3);
    // Leere Eingabe fällt auf Standardpunkte zurück
    const fallback = createSmartArtElements('process', ['', '  '], theme);
    expect(fallback.filter((e) => e.kind === 'text').length).toBe(3);
  });
});

describe('Neue Elementtypen: Freihand und Medien', () => {
  it('erstellt und normalisiert Freihandzeichnungen', () => {
    const ink = newInkElement(theme, {
      x: 100,
      y: 120,
      w: 300,
      h: 150,
      points: [
        { x: 0, y: 0 },
        { x: 0.5, y: 0.4 },
        { x: 1, y: 1 },
      ],
      color: '#ff00aa',
      strokeWidth: 8,
    });
    expect(ink.kind).toBe('ink');
    const pres = normalizePresentation({ title: 'Ink', slides: [{ layout: 'blank', elements: [ink] }] });
    const loaded = pres.slides[0].elements[0] as InkElement;
    expect(loaded.kind).toBe('ink');
    expect(loaded.points.length).toBe(3);
    expect(loaded.color).toBe('#ff00aa');
    expect(loaded.strokeWidth).toBe(8);
  });

  it('verwirft ungültige Freihand- und Medienelemente', () => {
    const pres = normalizePresentation({
      title: 'Ungültig',
      slides: [
        {
          layout: 'blank',
          elements: [
            { kind: 'ink', points: [] },
            { kind: 'ink', points: [{ x: 'a', y: 0 }] },
            { kind: 'media', mediaType: 'video' },
            { kind: 'media', assetId: 'media-x.mp4', mediaType: 'video', x: 'kaputt' },
          ],
        },
      ],
    });
    expect(pres.slides[0].elements.length).toBe(1);
    const media = pres.slides[0].elements[0] as MediaElement;
    expect(media.kind).toBe('media');
    expect(media.mediaType).toBe('video');
    expect(media.w).toBeGreaterThan(0);
  });

  it('speichert Medien-Assets im .neroslides-Container', () => {
    const pres = createPresentation('blank', 'Medien');
    const clip = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const assets: AssetMap = { 'media-a.mp4': { bytes: clip, mime: 'video/mp4' } };
    const el = newMediaElement('media-a.mp4', 'video', theme);
    let slide = addElementToSlide(pres.slides[0], el);
    const ink = newInkElement(theme, { points: [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.7 }] });
    slide = addElementToSlide(slide, ink);
    const next: Presentation = { ...pres, slides: [slide] };
    const loaded = deserializePresentation(serializePresentation(next, assets));
    expect(Object.keys(loaded.assets)).toEqual(['media-a.mp4']);
    expect(Array.from(loaded.assets['media-a.mp4'].bytes)).toEqual(Array.from(clip));
    expect(loaded.assets['media-a.mp4'].mime).toBe('video/mp4');
    expect(loaded.presentation.slides[0].elements.map((e) => e.kind)).toContain('ink');
    expect(loaded.presentation.slides[0].elements.map((e) => e.kind)).toContain('media');
  });
});

describe('Mehrere Animationen pro Element', () => {
  it('speichert mehrere Animationen und liefert sie in Reihenfolge', () => {
    const slide = sampleSlide();
    const shape: ShapeElement = newShapeElement(theme, 'star');
    let s = addElementToSlide(slide, shape);
    s = setElementAnimations(s, shape.id, [
      { type: 'fade', trigger: 'click', durationMs: 400 },
      { type: 'pulse', trigger: 'afterPrevious', durationMs: 300, delayMs: 100 },
      { type: 'fadeOut', trigger: 'click', durationMs: 500 },
      { type: 'none' },
    ]);
    const anims = animationsOf(s.elements[0]);
    expect(anims.map((a) => a.type)).toEqual(['fade', 'pulse', 'fadeOut']);
    expect(anims[1].trigger).toBe('afterPrevious');
    expect(s.elements[0].animation?.type).toBe('fade');
    // Zurücksetzen auf keine Animation
    const cleared = setElementAnimations(s, shape.id, []);
    expect(animationsOf(cleared.elements[0])).toEqual([]);
    expect(cleared.elements[0].animation).toEqual({ type: 'none' });
  });

  it('normalisiert Animationslisten und alte Einzelanimationen', () => {
    const pres = normalizePresentation({
      title: 'Animationen',
      slides: [
        {
          layout: 'blank',
          elements: [
            { kind: 'text', text: 'Alt', animation: { type: 'fly', direction: 'top', durationMs: 300 } },
            {
              kind: 'text',
              text: 'Neu',
              animations: [
                { type: 'zoom', trigger: 'withPrevious', durationMs: 250 },
                { type: 'unbekannt' },
                { type: 'pulse', trigger: 'quatsch' },
              ],
            },
          ],
        },
      ],
    });
    const a = animationsOf(pres.slides[0].elements[0]);
    expect(a[0].type).toBe('fly');
    expect(a[0].direction).toBe('top');
    const b = animationsOf(pres.slides[0].elements[1]);
    expect(b.map((x) => x.type)).toEqual(['zoom', 'pulse']);
    expect(b[0].trigger).toBe('withPrevious');
    expect(b[1].trigger).toBe('click');
  });
});

describe('Folien importieren und Präsentationen zusammenführen', () => {
  it('fügt Folien mit neuen IDs ein und führt Präsentationen zusammen', () => {
    const a = createPresentation('minimal', 'Deck A');
    const b = createPresentation('business', 'Deck B');
    const inserted = insertSlidesFrom(a, b, 0);
    expect(inserted.slides.length).toBe(a.slides.length + b.slides.length);
    expect(inserted.slides[1].id).not.toBe(b.slides[0].id);
    const oldElementIds = new Set(b.slides.flatMap((s) => s.elements.map((e) => e.id)));
    const newIds = inserted.slides.slice(1, 1 + b.slides.length).flatMap((s) => s.elements.map((e) => e.id));
    expect(newIds.some((id) => oldElementIds.has(id))).toBe(false);
    // Original bleibt unverändert
    expect(a.slides.length).toBe(3);
    expect(b.slides[0].id).toBeTruthy();

    const merged = mergePresentations(a, b);
    expect(merged.slides.length).toBe(a.slides.length + b.slides.length);
    expect(merged.title).toBe('Deck A');
  });

  it('übernimmt benötigte Assets der importierten Folien', () => {
    const a = createPresentation('blank', 'A');
    const b = createPresentation('blank', 'B');
    const img = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
    let slide = b.slides[0];
    slide = addElementToSlide(slide, {
      id: 'el-bild',
      kind: 'image',
      x: 10,
      y: 10,
      w: 100,
      h: 100,
      assetId: 'img-import.png',
      fit: 'contain',
      opacity: 1,
    });
    const incoming: Presentation = { ...b, slides: [slide] };
    const baseAssets: AssetMap = { 'img-lokal.png': { bytes: new Uint8Array([9]), mime: 'image/png' } };
    const incomingAssets: AssetMap = { 'img-import.png': { bytes: img, mime: 'image/png' } };
    expect(collectAssetIds(incoming.slides)).toEqual(['img-import.png']);
    const mergedAssets = mergeAssets(baseAssets, incomingAssets, incoming.slides);
    expect(mergedAssets['img-lokal.png']).toBeDefined();
    expect(mergedAssets['img-import.png']).toBeDefined();
    expect(Array.from(mergedAssets['img-import.png'].bytes)).toEqual(Array.from(img));
    // Nicht referenzierte Assets werden nicht übernommen
    const extra = mergeAssets({}, { 'img-unbenutzt.png': { bytes: img, mime: 'image/png' } }, a.slides);
    expect(extra['img-unbenutzt.png']).toBeUndefined();
  });
});

describe('Diagramme 2.0 und neue Formen in Dateien', () => {
  it('akzeptiert neue Diagrammtypen und Optionen', () => {
    for (const type of ['barh', 'area', 'doughnut', 'scatter'] as const) {
      const spec = parseChartJson(
        JSON.stringify({
          neroChart: 1,
          title: 'Test',
          type,
          labels: ['A', 'B'],
          series: [{ name: 'S', values: [1, 2], x: [10, 20] }],
          dataLabels: true,
          trendline: true,
        }),
      );
      expect(spec.type).toBe(type);
      expect(spec.dataLabels).toBe(true);
      expect(spec.trendline).toBe(true);
      expect(spec.series[0].x).toEqual([10, 20]);
    }
  });

  it('normalisiert neue Formen und Layouts', () => {
    const pres = normalizePresentation({
      title: 'Formen',
      slides: [
        {
          layout: 'quote',
          transition: { type: 'morph', durationMs: 700 },
          elements: [
            { kind: 'shape', shape: 'diamond' },
            { kind: 'shape', shape: 'star' },
            { kind: 'shape', shape: 'callout' },
            { kind: 'shape', shape: 'gibt-es-nicht' },
          ],
        },
      ],
    });
    const slide = pres.slides[0];
    expect(slide.layout).toBe('quote');
    expect(slide.transition).toEqual({ type: 'morph', durationMs: 700 });
    const shapes = slide.elements.filter((e): e is ShapeElement => e.kind === 'shape').map((e) => e.shape);
    expect(shapes).toEqual(['diamond', 'star', 'callout', 'rect']);
  });

  it('erhält unbekannte Layouts und Übergänge robust', () => {
    const pres = normalizePresentation({
      title: 'Alt',
      slides: [{ layout: 'alt', transition: { type: 'wirbel', durationMs: 99999 } }],
    });
    expect(pres.slides[0].layout).toBe('blank');
    expect(pres.slides[0].transition.type).toBe('none');
    expect(pres.slides[0].transition.durationMs).toBe(10000);
  });

  it('updateSlideAt bleibt unveränderlich und clone trennt Referenzen', () => {
    const pres = createPresentation('blank', 'X');
    const updated = updateSlideAt(pres, 0, (s) => ({ ...s, section: 'Neu' }));
    expect(updated.slides[0].section).toBe('Neu');
    expect(pres.slides[0].section).toBeUndefined();
    const c = clone(pres);
    c.slides[0].notes = 'geändert';
    expect(pres.slides[0].notes).not.toBe('geändert');
  });
});
