import { describe, expect, it } from 'vitest';
import {
  THEMES,
  addElementToSlide,
  createPresentation,
  createSlide,
  newTextElement,
  sectionGroups,
} from './model';
import {
  addSlideTitle,
  analyzePresentation,
  buildSummarySlide,
  contrastRatio,
  distributeText,
  fillSpeakerNotes,
  fixSmallFonts,
  parseColor,
  slideBullets,
  slideTitle,
  suggestSpeakerNotes,
  summarizePresentation,
  wordCount,
} from './coach';
import type { Presentation, Slide, TextElement } from './types';

const dark = THEMES[0];
const light = THEMES[1];

function deckOf(slides: Slide[], theme = dark): Presentation {
  return { ...createPresentation('blank', 'Coach-Test'), theme, slides };
}

function textSlide(text: string, partial: Partial<TextElement> = {}, layout: Slide['layout'] = 'blank'): Slide {
  const base = createSlide(layout, dark);
  const el = newTextElement(dark, { x: 80, y: 200, w: 1000, h: 420, text, fontSize: 26, ...partial });
  return { ...base, elements: [el] };
}

describe('Farben und Textstatistik', () => {
  it('parst Hex-, Kurz-Hex-, RGB- und Namenfarben', () => {
    expect(parseColor('#ff0000')).toEqual({ r: 255, g: 0, b: 0 });
    expect(parseColor('#0f0')).toEqual({ r: 0, g: 255, b: 0 });
    expect(parseColor('rgb(10, 20, 30)')).toEqual({ r: 10, g: 20, b: 30 });
    expect(parseColor('white')).toEqual({ r: 255, g: 255, b: 255 });
    expect(parseColor('transparent')).toBeNull();
    expect(parseColor(undefined)).toBeNull();
  });

  it('berechnet WCAG-Kontraste', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(contrastRatio('#ffffff', '#ffffff')).toBe(1);
    const mid = contrastRatio('#777777', '#ffffff')!;
    expect(mid).toBeGreaterThan(4);
    expect(mid).toBeLessThan(4.6);
    expect(contrastRatio('nope', '#ffffff')).toBeNull();
  });

  it('zählt Wörter und liest Titel und Stichpunkte', () => {
    expect(wordCount('  Eins zwei   drei ')).toBe(3);
    expect(wordCount('')).toBe(0);
    const slide = createSlide('titleContent', dark);
    const title = slideTitle(slide);
    expect(title).toBe('Folientitel');
    const first = slide.elements.find((e): e is TextElement => e.kind === 'text' && e.text.includes('Stichpunkt'));
    expect(first).toBeDefined();
    expect(slideBullets(slide)).toEqual(expect.arrayContaining(['Stichpunkt 1', 'Stichpunkt 2', 'Stichpunkt 3']));
  });
});

describe('Präsentationsanalyse', () => {
  it('findet übervolle Folien, kleine Schrift und fehlende Titel', () => {
    const longText = Array.from({ length: 14 }, (_, i) => `Zeile ${i + 1} mit vielen zusätzlichen Wörtern für den Test`).join('\n');
    const s0: Slide = {
      ...createSlide('blank', dark),
      elements: [
        newTextElement(dark, { x: 70, y: 40, w: 1000, h: 80, text: 'Langfolie', fontSize: 40, bold: true, color: '#ffffff' }),
        newTextElement(dark, { x: 80, y: 160, w: 1050, h: 460, text: longText, fontSize: 11, bullets: true, color: '#ffffff' }),
      ],
      notes: 'Notiz vorhanden',
    };
    const s1: Slide = {
      ...createSlide('titleContent', dark),
      elements: [newTextElement(dark, { x: 100, y: 320, w: 800, h: 80, text: 'Ohne Überschrift', fontSize: 20, color: '#151515' })],
    };
    const pres = deckOf([s0, s1]);
    const analysis = analyzePresentation(pres);

    expect(analysis.stats.slideCount).toBe(2);
    expect(analysis.stats.slidesWithoutNotes).toBe(1);
    expect(analysis.stats.animations).toBe(0);
    expect(analysis.stats.maxWordsOnSlide).toBeGreaterThan(110);
    expect(analysis.score).toBeLessThan(100);

    const textFinding = analysis.findings.find((f) => f.id === 'text-0')!;
    expect(textFinding.severity).toBe('error');
    expect(textFinding.fix).toBe('split');
    const fontFinding = analysis.findings.find((f) => f.id === 'font-0')!;
    expect(fontFinding.severity).toBe('warn');
    expect(fontFinding.fix).toBe('fonts');

    const titleFinding = analysis.findings.find((f) => f.id === 'title-1')!;
    expect(titleFinding.fix).toBe('title');
    const contrastFinding = analysis.findings.find((f) => f.id === 'contrast-1');
    expect(contrastFinding).toBeDefined();
    expect(analysis.findings.some((f) => f.id === 'notes-deck')).toBe(true);
    expect(analysis.findings.some((f) => f.id === 'anim-deck')).toBe(true);
  });

  it('meldet keine Probleme bei einer sauberen Folie und zählt Animationen', () => {
    const clean: Slide = {
      ...createSlide('blank', light),
      elements: [
        newTextElement(light, {
          x: 70,
          y: 40,
          w: 1000,
          h: 80,
          text: 'Saubere Folie',
          fontSize: 40,
          bold: true,
          color: '#16231c',
          animation: { type: 'fade', trigger: 'click' },
        }),
        newTextElement(light, {
          x: 80,
          y: 180,
          w: 1000,
          h: 300,
          text: 'Kurz und klar\nZweiter Punkt\nDritter Punkt',
          fontSize: 26,
          bullets: true,
          color: '#16231c',
        }),
      ],
      notes: 'Fertig',
    };
    const pres = deckOf([clean], light);
    const analysis = analyzePresentation(pres);
    expect(analysis.findings.filter((f) => f.slideIndex === 0 && f.severity !== 'info')).toEqual([]);
    expect(analysis.findings.find((f) => f.id === 'text-0')).toBeUndefined();
    expect(analysis.findings.find((f) => f.id === 'title-0')).toBeUndefined();
    expect(analysis.findings.find((f) => f.id === 'notes-deck')).toBeUndefined();
    expect(analysis.findings.find((f) => f.id === 'anim-deck')).toBeUndefined();
    expect(analysis.stats.animations).toBe(1);
  });

  it('erkennt inkonsistente Schriftarten und Farben über die Präsentation', () => {
    const s0 = textSlide('A', { fontFamily: 'Georgia', color: '#ffffff', fontSize: 24 });
    const s1 = textSlide('B', { fontFamily: 'Arial', color: '#eeeeee', fontSize: 24 });
    const s2 = textSlide('C', { fontFamily: 'Verdana', color: '#dddddd', fontSize: 24 });
    const s3 = textSlide('D', { fontFamily: 'Tahoma', color: '#cccccc', fontSize: 24 });
    const s4 = textSlide('E', { fontFamily: 'Georgia', color: '#bbbbbb', fontSize: 24 });
    const s5 = textSlide('F', { fontFamily: 'Arial', color: '#aaaaaa', fontSize: 24 });
    const analysis = analyzePresentation(deckOf([s0, s1, s2, s3, s4, s5]));
    expect(analysis.findings.some((f) => f.id === 'fonts-deck')).toBe(true);
    expect(analysis.findings.some((f) => f.id === 'colors-deck')).toBe(true);
  });
});

describe('Sprechernotizen und Zusammenfassung', () => {
  it('generiert regelbasierte Notizen je Folie', () => {
    const s0 = createSlide('title', dark);
    const s1 = createSlide('titleContent', dark);
    const s1With = { ...s1, elements: s1.elements.map((e) => (e.kind === 'text' ? { ...e, text: e.fontSize >= 40 ? 'Marktlage' : 'Umsatz steigt\nKosten sinken' } : e)) };
    const pres = deckOf([s0, s1With]);
    const notes = suggestSpeakerNotes(pres);
    expect(notes.length).toBe(2);
    expect(notes[0]).toMatch(/Begrüßung/);
    expect(notes[1]).toContain('Marktlage');
    expect(notes[1]).toContain('Umsatz steigt');
    expect(notes[1]).toMatch(/Abschluss/);
  });

  it('ergänzt nur fehlende Notizen oder überschreibt alle', () => {
    const s0 = { ...createSlide('title', dark), notes: 'Bleibt so' };
    const s1 = createSlide('titleContent', dark);
    const pres = deckOf([s0, s1]);
    const filled = fillSpeakerNotes(pres, false);
    expect(filled.slides[0].notes).toBe('Bleibt so');
    expect(filled.slides[1].notes.length).toBeGreaterThan(10);
    // Zweiter Lauf ändert nichts mehr
    expect(fillSpeakerNotes(filled, false)).toBe(filled);
    const overwritten = fillSpeakerNotes(pres, true);
    expect(overwritten.slides[0].notes).not.toBe('Bleibt so');
    expect(overwritten.slides[0].notes).toMatch(/Begrüßung/);
  });

  it('erstellt eine Zusammenfassungsfolie aus Abschnitten', () => {
    const s0 = { ...createSlide('titleContent', dark), section: 'Einleitung' };
    const s1 = { ...createSlide('titleContent', dark), section: 'Analyse' };
    const s2 = { ...createSlide('titleContent', dark), section: 'Fazit' };
    const pres = deckOf([s0, s1, s2]);
    const summary = buildSummarySlide(pres);
    expect(summary.layout).toBe('titleContent');
    expect(summary.section).toBe('Zusammenfassung');
    const texts = summary.elements.filter((e): e is TextElement => e.kind === 'text');
    expect(texts.some((t) => t.text === 'Zusammenfassung')).toBe(true);
    const body = texts.find((t) => t.bullets)!;
    expect(body.text).toContain('Einleitung (1 Folie)');
    expect(body.text).toContain('Analyse (1 Folie)');
    expect(body.text).toContain('Fazit (1 Folie)');
    expect(summary.notes.length).toBeGreaterThan(10);
  });

  it('erstellt eine textliche Zusammenfassung mit Abschnitten', () => {
    const pres = deckOf([
      { ...createSlide('titleContent', dark), section: 'Start' },
      { ...createSlide('titleContent', dark), section: 'Ende' },
    ]);
    const text = summarizePresentation(pres);
    expect(text).toContain('Coach-Test – 2 Folien');
    expect(text).toContain('Abschnitt: Start');
    expect(text).toContain('Abschnitt: Ende');
    expect(text).toContain('1. Folientitel');
  });
});

describe('Automatische Korrekturen', () => {
  it('teilt langen Aufzählungstext auf fortgesetzte Folien auf', () => {
    const lines = Array.from({ length: 14 }, (_, i) => `Punkt ${i + 1}`);
    const slide: Slide = {
      ...createSlide('blank', dark),
      section: 'Hauptteil',
      notes: 'Alt',
      elements: [
        newTextElement(dark, { x: 70, y: 40, w: 1000, h: 80, text: 'Thema', fontSize: 42, bold: true }),
        newTextElement(dark, { x: 80, y: 160, w: 1050, h: 460, text: lines.join('\n'), fontSize: 24, bullets: true }),
      ],
    };
    const pres = deckOf([slide]);
    const next = distributeText(pres, 0, 6);
    expect(next.slides.length).toBe(3);
    const texts = (s: Slide) => s.elements.filter((e): e is TextElement => e.kind === 'text');
    const titleOf = (s: Slide) => texts(s).find((t) => t.fontSize >= 40)?.text;
    const bodyOf = (s: Slide) => texts(s).find((t) => t.bullets)?.text.split('\n') ?? [];
    expect(titleOf(next.slides[0])).toBe('Thema');
    expect(bodyOf(next.slides[0])).toEqual(lines.slice(0, 6));
    expect(titleOf(next.slides[1])).toBe('Thema (Fortsetzung 2)');
    expect(bodyOf(next.slides[1])).toEqual(lines.slice(6, 12));
    expect(titleOf(next.slides[2])).toBe('Thema (Fortsetzung 3)');
    expect(bodyOf(next.slides[2])).toEqual(lines.slice(12));
    expect(next.slides.every((s) => s.section === 'Hauptteil')).toBe(true);
    expect(next.slides[1].id).not.toBe(next.slides[0].id);
    expect(next.slides[1].notes).toBe('');
    // Gruppe bleibt ein Abschnitt
    expect(sectionGroups(next)[0].items.length).toBe(3);
    // Original unverändert
    expect(pres.slides.length).toBe(1);
    expect(bodyOf(pres.slides[0]).length).toBe(14);
  });

  it('lässt kurze Folien unverändert', () => {
    const slide = { ...createSlide('titleContent', dark) };
    const pres = deckOf([slide]);
    expect(distributeText(pres, 0)).toBe(pres);
    expect(distributeText(pres, 99)).toBe(pres);
  });

  it('vergrößert zu kleine Schrift und ergänzt fehlende Titel', () => {
    const slide: Slide = {
      ...createSlide('blank', dark),
      elements: [
        newTextElement(dark, { text: 'Winzig', fontSize: 10 }),
        newTextElement(dark, { x: 80, y: 300, w: 600, h: 100, text: 'Mittel', fontSize: 25 }),
        newTextElement(dark, { x: 80, y: 420, w: 600, h: 100, text: 'Groß genug', fontSize: 20 }),
      ],
    };
    const pres = deckOf([slide]);
    const fixed = fixSmallFonts(pres, 0);
    const sizes = fixed.slides[0].elements.filter((e): e is TextElement => e.kind === 'text').map((e) => e.fontSize);
    expect(sizes).toEqual([18, 28, 20]);
    expect(pres.slides[0].elements[0].kind === 'text' && (pres.slides[0].elements[0] as TextElement).fontSize).toBe(10);
    expect(fixSmallFonts(fixed, 99)).toBe(fixed);

    const titled = addSlideTitle(pres, 0);
    const texts = titled.slides[0].elements.filter((e): e is TextElement => e.kind === 'text');
    expect(texts.some((t) => t.text === 'Folientitel' && t.fontSize === 42)).toBe(true);
    expect(texts.length).toBe(4);
    expect(addSlideTitle(titled, 0)).toBe(titled);
    expect(addSlideTitle(pres, 99)).toBe(pres);
  });

  it('behält beim Aufteilen alle Elemente und Animationen der Fortsetzungsfolien', () => {
    const lines = Array.from({ length: 8 }, (_, i) => `Zeile ${i + 1}`);
    const shape = addElementToSlide(createSlide('blank', dark), newTextElement(dark, { text: 'Nebentext', fontSize: 18 }));
    const slide: Slide = {
      ...shape,
      elements: [
        ...shape.elements,
        newTextElement(dark, { text: lines.join('\n'), fontSize: 22, bullets: true, animation: { type: 'fade', trigger: 'click' } }),
      ],
    };
    const pres = deckOf([slide]);
    const next = distributeText(pres, 0, 6);
    expect(next.slides.length).toBe(2);
    expect(next.slides[1].elements.some((e) => e.kind === 'text' && e.text === 'Nebentext')).toBe(true);
    const anim = next.slides[1].elements.find((e) => e.kind === 'text' && (e as TextElement).bullets);
    expect(anim?.animation?.type).toBe('fade');
  });
});
