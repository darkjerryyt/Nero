import {
  isChartSpec,
  packNeroFile,
  uid,
  unpackNeroFile,
  type ChartSpec,
  type Outline,
} from '@nero/platform';
import { extFromMime, mimeFromName } from './assets';
import {
  SLIDE_H,
  SLIDE_W,
  type AnimationSpec,
  type AssetMap,
  type ChartElement,
  type DocData,
  type ElementKind,
  type ImageElement,
  type LayoutId,
  type Presentation,
  type ShapeElement,
  type ShapeKind,
  type Slide,
  type SlideElement,
  type SlideTheme,
  type TableElement,
  type TemplateDef,
  type TextElement,
  type TransitionSpec,
} from './types';

export const SLIDE_EXT = 'neroslides';
export const PPTX_EXT = 'pptx';
export const CHART_EXT = 'nerochart.json';
export const APP_ID = 'neroslides' as const;

export const LAYOUTS: { id: LayoutId; name: string }[] = [
  { id: 'title', name: 'Titelfolie' },
  { id: 'titleContent', name: 'Titel und Inhalt' },
  { id: 'twoCols', name: 'Zwei Spalten' },
  { id: 'imageText', name: 'Bild und Text' },
  { id: 'section', name: 'Abschnitt' },
  { id: 'blank', name: 'Leer' },
];

export const TRANSITIONS: { id: TransitionSpec['type']; name: string }[] = [
  { id: 'none', name: 'Kein Übergang' },
  { id: 'fade', name: 'Überblenden' },
  { id: 'slide', name: 'Schieben' },
  { id: 'zoom', name: 'Zoomen' },
];

export const ANIMATIONS: { id: AnimationSpec['type']; name: string }[] = [
  { id: 'none', name: 'Keine Animation' },
  { id: 'appear', name: 'Erscheinen' },
  { id: 'fade', name: 'Einblenden' },
  { id: 'fly', name: 'Hereinfliegen' },
];

export const SHAPES: { id: ShapeKind; name: string }[] = [
  { id: 'rect', name: 'Rechteck' },
  { id: 'roundRect', name: 'Abgerundetes Rechteck' },
  { id: 'ellipse', name: 'Ellipse' },
  { id: 'triangle', name: 'Dreieck' },
  { id: 'line', name: 'Linie' },
  { id: 'arrow', name: 'Pfeil' },
];

const FONT_HEADING = "'Segoe UI', system-ui, -apple-system, Arial, sans-serif";
const FONT_BODY = "'Segoe UI', system-ui, -apple-system, Arial, sans-serif";

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

/* ------------------------------------------------------------------ */
/* Designs und Paletten                                                */
/* ------------------------------------------------------------------ */

export const THEMES: SlideTheme[] = [
  {
    name: 'Neon Dunkel',
    bg: '#07100b',
    panel: '#0f1d15',
    text: '#eafff2',
    muted: '#9fc4ad',
    accent: '#00ff00',
    headingFont: FONT_HEADING,
    bodyFont: FONT_BODY,
  },
  {
    name: 'Business Hell',
    bg: '#ffffff',
    panel: '#eef3f1',
    text: '#16231c',
    muted: '#5b6f64',
    accent: '#0b8f4d',
    headingFont: FONT_HEADING,
    bodyFont: FONT_BODY,
  },
  {
    name: 'Minimal',
    bg: '#faf9f6',
    panel: '#f0eee8',
    text: '#1d1c1a',
    muted: '#6d6a63',
    accent: '#e05a2b',
    headingFont: FONT_HEADING,
    bodyFont: FONT_BODY,
  },
  {
    name: 'Bildung',
    bg: '#f2f6ff',
    panel: '#e3ecff',
    text: '#12224a',
    muted: '#5a6b91',
    accent: '#2563eb',
    headingFont: FONT_HEADING,
    bodyFont: FONT_BODY,
  },
  {
    name: 'Nachtblau',
    bg: '#0b1220',
    panel: '#152036',
    text: '#e8f0ff',
    muted: '#93a4c4',
    accent: '#4d8dff',
    headingFont: FONT_HEADING,
    bodyFont: FONT_BODY,
  },
];

/* ------------------------------------------------------------------ */
/* Element-Fabriken                                                    */
/* ------------------------------------------------------------------ */

export function defaultChartSpec(): ChartSpec {
  return {
    neroChart: 1,
    title: 'Diagramm',
    type: 'bar',
    labels: ['Kategorie 1', 'Kategorie 2', 'Kategorie 3'],
    series: [{ name: 'Reihe 1', values: [12, 18, 9] }],
  };
}

export function newTextElement(theme: SlideTheme, partial: Partial<TextElement> = {}): TextElement {
  return {
    id: uid('el'),
    kind: 'text',
    x: 160,
    y: 270,
    w: 720,
    h: 110,
    text: 'Neuer Text',
    fontSize: 36,
    bold: false,
    italic: false,
    underline: false,
    color: theme.text,
    align: 'left',
    valign: 'top',
    bullets: false,
    fontFamily: theme.bodyFont,
    animation: { type: 'none' },
    opacity: 1,
    ...partial,
  };
}

export function newShapeElement(theme: SlideTheme, shape: ShapeKind, partial: Partial<ShapeElement> = {}): ShapeElement {
  const isLine = shape === 'line' || shape === 'arrow';
  const w = isLine ? 320 : 280;
  const h = isLine ? 28 : 170;
  return {
    id: uid('el'),
    kind: 'shape',
    x: Math.round((SLIDE_W - w) / 2),
    y: Math.round((SLIDE_H - h) / 2),
    w,
    h,
    shape,
    fill: isLine ? 'transparent' : theme.accent,
    stroke: isLine ? theme.accent : 'transparent',
    strokeWidth: isLine ? 6 : 0,
    opacity: 1,
    animation: { type: 'none' },
    ...partial,
  };
}

export function newImageElement(assetId: string, theme: SlideTheme, partial: Partial<ImageElement> = {}): ImageElement {
  return {
    id: uid('el'),
    kind: 'image',
    x: 340,
    y: 180,
    w: 600,
    h: 380,
    assetId,
    fit: 'contain',
    opacity: 1,
    animation: { type: 'none' },
    ...partial,
  };
}

export function newChartElement(spec: ChartSpec, theme: SlideTheme, partial: Partial<ChartElement> = {}): ChartElement {
  return {
    id: uid('el'),
    kind: 'chart',
    x: 330,
    y: 150,
    w: 620,
    h: 420,
    spec,
    opacity: 1,
    animation: { type: 'none' },
    ...partial,
  };
}

export function newTableElement(theme: SlideTheme, rows?: string[][], partial: Partial<TableElement> = {}): TableElement {
  const data: string[][] =
    rows && rows.length
      ? rows.map((r) => r.map((c) => String(c ?? '')))
      : [
          ['Spalte 1', 'Spalte 2', 'Spalte 3'],
          ['', '', ''],
          ['', '', ''],
        ];
  return {
    id: uid('el'),
    kind: 'table',
    x: 330,
    y: 230,
    w: 620,
    h: 60 + data.length * 48,
    rows: data,
    headerRow: true,
    fontSize: 20,
    color: theme.text,
    borderColor: theme.muted,
    headerBg: theme.panel,
    opacity: 1,
    animation: { type: 'none' },
    ...partial,
  };
}

/* ------------------------------------------------------------------ */
/* Folien-Layouts                                                      */
/* ------------------------------------------------------------------ */

function accentBar(theme: SlideTheme, x: number, y: number, w = 100, h = 8): ShapeElement {
  return {
    id: uid('el'),
    kind: 'shape',
    x,
    y,
    w,
    h,
    shape: 'rect',
    fill: theme.accent,
    stroke: 'transparent',
    strokeWidth: 0,
    animation: { type: 'none' },
    opacity: 1,
  };
}

export function createSlide(layout: LayoutId, theme: SlideTheme, _index = 0): Slide {
  const base: Slide = {
    id: uid('sl'),
    layout,
    elements: [],
    notes: '',
    transition: { type: 'none', durationMs: 400 },
  };
  const heading = (text: string) =>
    newTextElement(theme, {
      x: 70,
      y: 42,
      w: 1140,
      h: 82,
      text,
      fontSize: 42,
      bold: true,
      color: theme.text,
      fontFamily: theme.headingFont,
      valign: 'middle',
    });
  const body = (text: string, partial: Partial<TextElement> = {}) =>
    newTextElement(theme, {
      x: 84,
      y: 184,
      w: 1112,
      h: 470,
      text,
      fontSize: 28,
      bullets: true,
      color: theme.text,
      ...partial,
    });

  switch (layout) {
    case 'title':
      return {
        ...base,
        elements: [
          accentBar(theme, 90, 205, 110, 8),
          newTextElement(theme, {
            x: 90,
            y: 228,
            w: 1100,
            h: 140,
            text: 'Titel der Präsentation',
            fontSize: 60,
            bold: true,
            color: theme.text,
            fontFamily: theme.headingFont,
            valign: 'middle',
          }),
          newTextElement(theme, {
            x: 92,
            y: 388,
            w: 1000,
            h: 78,
            text: 'Untertitel der Präsentation',
            fontSize: 26,
            color: theme.muted,
          }),
        ],
      };
    case 'titleContent':
      return {
        ...base,
        elements: [heading('Folientitel'), accentBar(theme, 70, 128, 90, 6), body('Stichpunkt 1\nStichpunkt 2\nStichpunkt 3')],
      };
    case 'twoCols':
      return {
        ...base,
        elements: [
          heading('Folientitel'),
          accentBar(theme, 70, 128, 90, 6),
          newShapeElement(theme, 'roundRect', {
            x: 70,
            y: 180,
            w: 550,
            h: 460,
            fill: theme.panel,
            stroke: 'transparent',
            strokeWidth: 0,
          }),
          newShapeElement(theme, 'roundRect', {
            x: 660,
            y: 180,
            w: 550,
            h: 460,
            fill: theme.panel,
            stroke: 'transparent',
            strokeWidth: 0,
          }),
          body('Spalte 1\nInhalt links', { x: 104, y: 214, w: 486, h: 396, fontSize: 26 }),
          body('Spalte 2\nInhalt rechts', { x: 694, y: 214, w: 486, h: 396, fontSize: 26 }),
        ],
      };
    case 'imageText':
      return {
        ...base,
        elements: [
          heading('Folientitel'),
          accentBar(theme, 70, 128, 90, 6),
          newShapeElement(theme, 'roundRect', {
            x: 70,
            y: 180,
            w: 540,
            h: 450,
            fill: theme.panel,
            stroke: 'transparent',
            strokeWidth: 0,
          }),
          newTextElement(theme, {
            x: 90,
            y: 370,
            w: 500,
            h: 70,
            text: 'Bildbereich',
            fontSize: 24,
            color: theme.muted,
            align: 'center',
            valign: 'middle',
            opacity: 0.9,
          }),
          body('Stichpunkt 1\nStichpunkt 2\nStichpunkt 3', { x: 660, y: 184, w: 550, h: 446, fontSize: 26 }),
        ],
      };
    case 'section':
      return {
        ...base,
        elements: [
          newShapeElement(theme, 'ellipse', {
            x: 90,
            y: 280,
            w: 96,
            h: 96,
            fill: theme.accent,
            stroke: 'transparent',
            strokeWidth: 0,
          }),
          newTextElement(theme, {
            x: 214,
            y: 270,
            w: 960,
            h: 120,
            text: 'Abschnitt',
            fontSize: 56,
            bold: true,
            color: theme.text,
            fontFamily: theme.headingFont,
            valign: 'middle',
          }),
          newTextElement(theme, {
            x: 218,
            y: 396,
            w: 900,
            h: 60,
            text: 'Kurze Beschreibung des Abschnitts',
            fontSize: 24,
            color: theme.muted,
          }),
        ],
      };
    case 'blank':
    default:
      return { ...base, layout: 'blank' };
  }
}

/* ------------------------------------------------------------------ */
/* Vorlagen                                                             */
/* ------------------------------------------------------------------ */

function sampleDeck(theme: SlideTheme, title: string, subtitle: string, bullets: string[]): Slide[] {
  const titleSlide: Slide = {
    id: uid('sl'),
    layout: 'title',
    notes: 'Begrüßung und Vorstellung des Themas.',
    transition: { type: 'fade', durationMs: 500 },
    elements: [
      accentBar(theme, 90, 205, 110, 8),
      newTextElement(theme, {
        x: 90,
        y: 228,
        w: 1100,
        h: 140,
        text: title,
        fontSize: 60,
        bold: true,
        color: theme.text,
        fontFamily: theme.headingFont,
        valign: 'middle',
        animation: { type: 'fade', durationMs: 500 },
      }),
      newTextElement(theme, {
        x: 92,
        y: 388,
        w: 1000,
        h: 78,
        text: subtitle,
        fontSize: 26,
        color: theme.muted,
        animation: { type: 'fade', durationMs: 500, delayMs: 200 },
      }),
    ],
  };

  const contentSlide: Slide = {
    id: uid('sl'),
    layout: 'titleContent',
    notes: 'Die wichtigsten Punkte kurz erklären.',
    transition: { type: 'slide', durationMs: 450 },
    elements: [
      newTextElement(theme, {
        x: 70,
        y: 42,
        w: 1140,
        h: 82,
        text: 'Überblick',
        fontSize: 42,
        bold: true,
        color: theme.text,
        fontFamily: theme.headingFont,
        valign: 'middle',
      }),
      accentBar(theme, 70, 128, 90, 6),
      newTextElement(theme, {
        x: 84,
        y: 184,
        w: 1112,
        h: 470,
        text: bullets.join('\n'),
        fontSize: 30,
        bullets: true,
        color: theme.text,
        animation: { type: 'fly', direction: 'left', durationMs: 450 },
      }),
    ],
  };

  const twoColsSlide: Slide = {
    id: uid('sl'),
    layout: 'twoCols',
    notes: '',
    transition: { type: 'fade', durationMs: 400 },
    elements: [
      newTextElement(theme, {
        x: 70,
        y: 42,
        w: 1140,
        h: 82,
        text: 'Zwei Spalten',
        fontSize: 42,
        bold: true,
        color: theme.text,
        fontFamily: theme.headingFont,
        valign: 'middle',
      }),
      accentBar(theme, 70, 128, 90, 6),
      newShapeElement(theme, 'roundRect', { x: 70, y: 180, w: 550, h: 460, fill: theme.panel, stroke: 'transparent', strokeWidth: 0 }),
      newShapeElement(theme, 'roundRect', { x: 660, y: 180, w: 550, h: 460, fill: theme.panel, stroke: 'transparent', strokeWidth: 0 }),
      newTextElement(theme, {
        x: 104,
        y: 214,
        w: 486,
        h: 396,
        text: 'Planung\nZiel definieren\nAufgaben verteilen',
        fontSize: 26,
        bullets: true,
        color: theme.text,
      }),
      newTextElement(theme, {
        x: 694,
        y: 214,
        w: 486,
        h: 396,
        text: 'Umsetzung\nSchritte ausführen\nErgebnis prüfen',
        fontSize: 26,
        bullets: true,
        color: theme.text,
      }),
    ],
  };

  return [titleSlide, contentSlide, twoColsSlide];
}

export const TEMPLATES: TemplateDef[] = [
  {
    id: 'neon',
    name: 'Neon Dunkel',
    description: 'Dunkles Design mit Neon-Grün – die Nero-Standardvorlage.',
    theme: THEMES[0],
    make: () => {
      const theme = clone(THEMES[0]);
      const slides = sampleDeck(theme, 'NeroSlides', 'Präsentationen. Lokal. Schnell. Offline.', [
        'Folien mit Layouts und Design-Vorlagen',
        'Texte, Bilder, Formen und Tabellen',
        'Diagramme mit Live-Daten',
        'Animationen, Übergänge und Präsentationsmodus',
      ]);
      slides.push({
        id: uid('sl'),
        layout: 'titleContent',
        notes: 'Beispiel für ein aus Daten erzeugtes Diagramm.',
        transition: { type: 'fade', durationMs: 400 },
        elements: [
          newTextElement(theme, {
            x: 70,
            y: 42,
            w: 1140,
            h: 82,
            text: 'Beispiel-Diagramm',
            fontSize: 42,
            bold: true,
            color: theme.text,
            fontFamily: theme.headingFont,
            valign: 'middle',
          }),
          accentBar(theme, 70, 128, 90, 6),
          newChartElement(
            {
              neroChart: 1,
              title: 'Monatsumsatz',
              type: 'bar',
              labels: ['Jan', 'Feb', 'Mär', 'Apr'],
              series: [
                { name: '2026', values: [12, 18, 15, 22] },
                { name: '2025', values: [9, 12, 13, 16] },
              ],
            },
            theme,
            { x: 300, y: 188, w: 680, h: 450 },
          ),
        ],
      });
      return slides;
    },
  },
  {
    id: 'business',
    name: 'Business Hell',
    description: 'Helles, sachliches Design für Berichte und Angebote.',
    theme: THEMES[1],
    make: () =>
      sampleDeck(
        clone(THEMES[1]),
        'Geschäftsbericht',
        'Ergebnisse, Zahlen und nächste Schritte',
        ['Umsatz und Wachstum', 'Kunden und Projekte', 'Ausblick und Ziele'],
      ),
  },
  {
    id: 'minimal',
    name: 'Minimal',
    description: 'Reduziertes Design mit warmem Akzent.',
    theme: THEMES[2],
    make: () =>
      sampleDeck(
        clone(THEMES[2]),
        'Minimal',
        'Weniger ist mehr.',
        ['Klare Struktur', 'Große Typografie', 'Viel Weißraum'],
      ),
  },
  {
    id: 'bildung',
    name: 'Bildung',
    description: 'Freundliches Blau für Unterricht und Schulungen.',
    theme: THEMES[3],
    make: () =>
      sampleDeck(
        clone(THEMES[3]),
        'Unterrichtseinheit',
        'Lernen – Üben – Anwenden',
        ['Lernziele', 'Ablauf der Stunde', 'Aufgaben und Hausaufgaben'],
      ),
  },
  {
    id: 'blank',
    name: 'Leer',
    description: 'Ein leeres Dokument mit einer Folie im Neon-Design.',
    theme: THEMES[0],
    make: () => [createSlide('titleContent', clone(THEMES[0]))],
  },
];

export function getTemplate(id: string): TemplateDef {
  return TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[0];
}

export function createPresentation(templateId = 'neon', title = ''): Presentation {
  const tpl = getTemplate(templateId);
  const presentation: Presentation = {
    title: title.trim() || 'Präsentation',
    theme: clone(tpl.theme),
    slides: tpl.make(),
  };
  return title.trim() ? applyTitleToFirstSlide(presentation, title.trim()) : presentation;
}

/** Setzt den Titel der ersten Folie (großes Text-Element) auf den Dokumenttitel. */
export function applyTitleToFirstSlide(pres: Presentation, title: string): Presentation {
  const first = pres.slides[0];
  if (!first) return pres;
  let done = false;
  const elements = first.elements.map((el) => {
    if (!done && el.kind === 'text' && el.fontSize >= 48) {
      done = true;
      return { ...el, text: title };
    }
    return el;
  });
  return { ...pres, title, slides: [{ ...first, elements }, ...pres.slides.slice(1)] };
}

/* ------------------------------------------------------------------ */
/* Folien-Operationen (unveränderlich)                                 */
/* ------------------------------------------------------------------ */

export function insertSlide(pres: Presentation, slide: Slide, index?: number): Presentation {
  const slides = pres.slides.slice();
  const at = index == null ? slides.length : clamp(index, 0, slides.length);
  slides.splice(at, 0, slide);
  return { ...pres, slides };
}

export function removeSlide(pres: Presentation, index: number): Presentation {
  if (index < 0 || index >= pres.slides.length) return pres;
  if (pres.slides.length <= 1) {
    // Mindestens eine Folie bleibt bestehen.
    return { ...pres, slides: [createSlide('blank', pres.theme, 0)] };
  }
  return { ...pres, slides: pres.slides.filter((_, i) => i !== index) };
}

export function moveSlide(pres: Presentation, from: number, to: number): Presentation {
  const n = pres.slides.length;
  if (from < 0 || from >= n) return pres;
  const target = clamp(to, 0, n - 1);
  if (from === target) return pres;
  const slides = pres.slides.slice();
  const [moved] = slides.splice(from, 1);
  slides.splice(target, 0, moved);
  return { ...pres, slides };
}

export function duplicateSlide(slide: Slide): Slide {
  return {
    ...clone(slide),
    id: uid('sl'),
    elements: slide.elements.map((el) => ({ ...clone(el), id: uid('el') })),
  };
}

export function duplicateSlideAt(pres: Presentation, index: number): Presentation {
  const slide = pres.slides[index];
  if (!slide) return pres;
  return insertSlide(pres, duplicateSlide(slide), index + 1);
}

export function updateSlideAt(pres: Presentation, index: number, fn: (slide: Slide) => Slide): Presentation {
  const slide = pres.slides[index];
  if (!slide) return pres;
  const next = fn(slide);
  if (next === slide) return pres;
  const slides = pres.slides.slice();
  slides[index] = next;
  return { ...pres, slides };
}

/* Layoutwechsel: Layout-Dekorationen ersetzen, vorhandene Texte auf die neuen Textplätze verteilen. */
const LAYOUT_IDS: LayoutId[] = ['title', 'titleContent', 'twoCols', 'imageText', 'section']; 

function decorationKey(el: SlideElement): string {
  return el.kind === 'shape' ? `shape:${el.shape}:${Math.round(el.x)}:${Math.round(el.y)}:${Math.round(el.w)}:${Math.round(el.h)}` : '';
}

function templateDecorationKeys(theme: SlideTheme): Set<string> {
  const keys = new Set<string>();
  for (const layout of LAYOUT_IDS) {
    for (const el of createSlide(layout, theme).elements) {
      if (el.kind === 'shape') keys.add(decorationKey(el));
    }
  }
  return keys;
}

export function applyLayoutToSlide(slide: Slide, layout: LayoutId, theme: SlideTheme): Slide {
  if (slide.elements.length === 0) {
    return { ...createSlide(layout, theme), id: slide.id, notes: slide.notes, transition: slide.transition };
  }
  const template = createSlide(layout, theme);
  const slots = template.elements.filter((e): e is TextElement => e.kind === 'text');
  const deco = template.elements.filter((e) => e.kind !== 'text');
  const oldDeco = templateDecorationKeys(theme);
  const userElements = slide.elements.filter((el) => !(el.kind === 'shape' && oldDeco.has(decorationKey(el))));

  let slotIndex = 0;
  const mapped = userElements.map((el) => {
    if (el.kind !== 'text') return el;
    const slot = slots[slotIndex];
    slotIndex += 1;
    if (!slot) return el;
    const isHeading = slot.fontSize >= 40;
    return {
      ...el,
      x: slot.x,
      y: slot.y,
      w: slot.w,
      h: slot.h,
      color: slot.color,
      fontFamily: isHeading ? slot.fontFamily : el.fontFamily,
      fontSize: isHeading ? Math.max(el.fontSize, slot.fontSize) : el.fontSize,
      bold: isHeading ? slot.bold : el.bold,
    } as TextElement;
  });

  return { ...slide, layout, elements: [...deco, ...mapped] };
}

export function setSlideLayout(slide: Slide, layout: LayoutId, theme: SlideTheme): Slide {
  // Layout wechselt: neues Layout nur übernehmen, wenn es Titel/Inhalt-Felder erzeugt;
  // vorhandene Elemente bleiben erhalten, neue Layout-Elemente werden nur bei leerer Folie ergänzt.
  if (slide.elements.length === 0) {
    return { ...createSlide(layout, theme), id: slide.id, notes: slide.notes, transition: slide.transition };
  }
  return { ...slide, layout };
}

/* ------------------------------------------------------------------ */
/* Element-Operationen (unveränderlich)                                */
/* ------------------------------------------------------------------ */

export function addElementToSlide(slide: Slide, element: SlideElement): Slide {
  return { ...slide, elements: [...slide.elements, element] };
}

export function updateElementInSlide(
  slide: Slide,
  id: string,
  patch: Partial<SlideElement> | Record<string, unknown>,
): Slide {
  let changed = false;
  const elements = slide.elements.map((el) => {
    if (el.id !== id) return el;
    changed = true;
    return { ...el, ...patch } as SlideElement;
  });
  return changed ? { ...slide, elements } : slide;
}

export function removeElementFromSlide(slide: Slide, id: string): Slide {
  if (!slide.elements.some((el) => el.id === id)) return slide;
  return { ...slide, elements: slide.elements.filter((el) => el.id !== id) };
}

export function duplicateElementInSlide(slide: Slide, id: string): { slide: Slide; element: SlideElement | null } {
  const source = slide.elements.find((el) => el.id === id);
  if (!source) return { slide, element: null };
  const copy = { ...clone(source), id: uid('el'), x: source.x + 28, y: source.y + 28 } as SlideElement;
  return { slide: { ...slide, elements: [...slide.elements, copy] }, element: copy };
}

export type ZOrderDirection = 'front' | 'back' | 'forward' | 'backward';

export function changeZOrder(slide: Slide, id: string, dir: ZOrderDirection): Slide {
  const i = slide.elements.findIndex((el) => el.id === id);
  if (i < 0) return slide;
  const arr = slide.elements.slice();
  const [el] = arr.splice(i, 1);
  let j = i;
  if (dir === 'front') j = arr.length;
  else if (dir === 'back') j = 0;
  else if (dir === 'forward') j = Math.min(arr.length, i + 1);
  else if (dir === 'backward') j = Math.max(0, i - 1);
  arr.splice(j, 0, el);
  return { ...slide, elements: arr };
}

/** Nächste freie Position (leicht versetzt), z. B. für neu eingefügte Elemente. */
export function nextElementOffset(count: number): { dx: number; dy: number } {
  const step = (count % 6) * 16;
  return { dx: step, dy: step };
}

/* ------------------------------------------------------------------ */
/* Normalisierung (Dateien von außen)                                  */
/* ------------------------------------------------------------------ */

const num = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;
const str = (v: unknown, fallback: string): string => (typeof v === 'string' ? v : fallback);
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);

function cleanSpec(raw: unknown): ChartSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<ChartSpec>;
  if (r.type !== 'bar' && r.type !== 'line' && r.type !== 'pie') {
    if (!Array.isArray(r.labels) || !Array.isArray(r.series)) return null;
  }
  if (!Array.isArray(r.labels) || !Array.isArray(r.series)) return null;
  const labels = r.labels.map((l) => String(l ?? ''));
  const series = r.series
    .filter((s) => s && typeof s === 'object')
    .map((s) => ({
      name: String(s.name ?? ''),
      values: Array.isArray(s.values) ? s.values.map((v) => (Number.isFinite(Number(v)) ? Number(v) : 0)) : [],
      color: typeof s.color === 'string' ? s.color : undefined,
    }));
  return {
    neroChart: 1,
    title: typeof r.title === 'string' ? r.title : '',
    type: r.type === 'bar' || r.type === 'line' || r.type === 'pie' ? r.type : 'bar',
    labels,
    series,
  };
}

function cleanAnimation(raw: unknown): AnimationSpec {
  if (!raw || typeof raw !== 'object') return { type: 'none' };
  const a = raw as Partial<AnimationSpec>;
  const type: AnimationSpec['type'] =
    a.type === 'appear' || a.type === 'fade' || a.type === 'fly' ? a.type : 'none';
  const dir: AnimationSpec['direction'] =
    a.direction === 'left' || a.direction === 'right' || a.direction === 'top' || a.direction === 'bottom'
      ? a.direction
      : 'left';
  return {
    type,
    direction: type === 'fly' ? dir : undefined,
    durationMs: clamp(num(a.durationMs, 500), 50, 10000),
    delayMs: clamp(num(a.delayMs, 0), 0, 10000),
  };
}

function normalizeElement(raw: unknown): SlideElement | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const kind = r.kind as ElementKind;
  if (!['text', 'image', 'shape', 'chart', 'table'].includes(kind)) return null;
  const base = {
    id: str(r.id, uid('el')),
    x: num(r.x, 100),
    y: num(r.y, 100),
    w: Math.max(8, num(r.w, 300)),
    h: Math.max(8, num(r.h, 120)),
    rotation: clamp(num(r.rotation, 0), -360, 360),
    opacity: clamp(num(r.opacity, 1), 0, 1),
    animation: cleanAnimation(r.animation),
  };
  if (kind === 'text') {
    return {
      ...base,
      kind: 'text',
      text: str(r.text, ''),
      fontSize: clamp(num(r.fontSize, 32), 6, 400),
      bold: bool(r.bold, false),
      italic: bool(r.italic, false),
      underline: bool(r.underline, false),
      color: str(r.color, '#ffffff'),
      align: r.align === 'center' || r.align === 'right' ? r.align : 'left',
      valign: r.valign === 'middle' || r.valign === 'bottom' ? r.valign : 'top',
      bullets: bool(r.bullets, false),
      fontFamily: typeof r.fontFamily === 'string' ? r.fontFamily : undefined,
    } as TextElement;
  }
  if (kind === 'image') {
    if (typeof r.assetId !== 'string' || !r.assetId) return null;
    return {
      ...base,
      kind: 'image',
      assetId: r.assetId,
      fit: r.fit === 'cover' ? 'cover' : 'contain',
    } as ImageElement;
  }
  if (kind === 'shape') {
    const shapes: ShapeKind[] = ['rect', 'roundRect', 'ellipse', 'triangle', 'line', 'arrow'];
    return {
      ...base,
      kind: 'shape',
      shape: shapes.includes(r.shape as ShapeKind) ? (r.shape as ShapeKind) : 'rect',
      fill: str(r.fill, '#00ff00'),
      stroke: str(r.stroke, 'transparent'),
      strokeWidth: clamp(num(r.strokeWidth, 0), 0, 80),
    } as ShapeElement;
  }
  if (kind === 'chart') {
    const spec = cleanSpec(r.spec);
    if (!spec) return null;
    return { ...base, kind: 'chart', spec } as ChartElement;
  }
  // table
  const rowsRaw = Array.isArray(r.rows) ? r.rows : [];
  const rows = rowsRaw
    .filter((row) => Array.isArray(row))
    .map((row) => (row as unknown[]).map((c) => String(c ?? '')));
  const cols = rows.reduce((m, row) => Math.max(m, row.length), 0);
  if (rows.length === 0 || cols === 0) return null;
  const rectified = rows.map((row) => {
    const out = row.slice();
    while (out.length < cols) out.push('');
    return out;
  });
  return {
    ...base,
    kind: 'table',
    rows: rectified,
    headerRow: bool(r.headerRow, true),
    fontSize: clamp(num(r.fontSize, 20), 8, 72),
    color: str(r.color, '#ffffff'),
    borderColor: str(r.borderColor, '#888888'),
    headerBg: str(r.headerBg, '#1a2a22'),
  } as TableElement;
}

function normalizeTheme(raw: unknown): SlideTheme {
  const fallback = THEMES[0];
  if (!raw || typeof raw !== 'object') return clone(fallback);
  const r = raw as Partial<SlideTheme>;
  return {
    name: str(r.name, fallback.name),
    bg: str(r.bg, fallback.bg),
    panel: str(r.panel, fallback.panel),
    text: str(r.text, fallback.text),
    muted: str(r.muted, fallback.muted),
    accent: str(r.accent, fallback.accent),
    headingFont: str(r.headingFont, fallback.headingFont),
    bodyFont: str(r.bodyFont, fallback.bodyFont),
  };
}

function normalizeSlide(raw: unknown): Slide | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const layouts: LayoutId[] = ['title', 'titleContent', 'twoCols', 'blank', 'imageText', 'section'];
  const layout = layouts.includes(r.layout as LayoutId) ? (r.layout as LayoutId) : 'blank';
  const tr = (r.transition && typeof r.transition === 'object' ? r.transition : {}) as Partial<TransitionSpec>;
  const transition: TransitionSpec = {
    type: tr.type === 'fade' || tr.type === 'slide' || tr.type === 'zoom' ? tr.type : 'none',
    durationMs: clamp(num(tr.durationMs, 400), 0, 10000),
  };
  const elements = (Array.isArray(r.elements) ? r.elements : [])
    .map(normalizeElement)
    .filter((e): e is SlideElement => e !== null);
  return {
    id: str(r.id, uid('sl')),
    layout,
    background: typeof r.background === 'string' && r.background ? r.background : undefined,
    elements,
    notes: str(r.notes, ''),
    transition,
  };
}

export function normalizePresentation(raw: unknown): Presentation {
  if (!raw || typeof raw !== 'object') throw new Error('Ungültige Präsentationsdaten');
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.slides)) throw new Error('Ungültige Präsentationsdaten (Folien fehlen)');
  const theme = normalizeTheme(r.theme);
  let slides = r.slides.map(normalizeSlide).filter((s): s is Slide => s !== null);
  if (slides.length === 0) slides = [createSlide('blank', theme)];
  return {
    title: str(r.title, 'Präsentation'),
    theme,
    slides,
  };
}

/* ------------------------------------------------------------------ */
/* Eigenes Dateiformat (.neroslides)                                   */
/* ------------------------------------------------------------------ */

export function serializePresentation(pres: Presentation, assets: AssetMap): Uint8Array {
  const assetBytes: Record<string, Uint8Array> = {};
  for (const [name, asset] of Object.entries(assets)) {
    const clean = name.replace(/[\\/]/g, '_');
    if (clean) assetBytes[clean] = asset.bytes;
  }
  return packNeroFile({ app: APP_ID, kind: 'presentation', version: 1 }, pres, assetBytes);
}

export function deserializePresentation(data: Uint8Array): DocData {
  const { header, content, assets } = unpackNeroFile(data);
  if (!header || header.app !== APP_ID) {
    throw new Error('Keine NeroSlides-Datei (anderer Anwendungstyp)');
  }
  const presentation = normalizePresentation(content);
  const assetMap: AssetMap = {};
  for (const [name, bytes] of Object.entries(assets)) {
    const clean = name.replace(/[\\/]/g, '_');
    assetMap[clean] = { bytes, mime: mimeFromName(clean) };
  }
  return { presentation, assets: assetMap };
}

export function assetExtension(mime: string): string {
  return extFromMime(mime);
}

/** Prüft, ob es sich um eine NeroSlides-Datei handelt (ohne zu werfen). */
export function isNeroSlidesBytes(data: Uint8Array): boolean {
  try {
    const { header } = unpackNeroFile(data);
    return !!header && header.app === APP_ID;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Interop: NeroText → Folien, NeroTabelle-Diagramm                    */
/* ------------------------------------------------------------------ */

export function slidesFromOutline(outline: Outline, theme: SlideTheme): Slide[] {
  const slides: Slide[] = [];
  const titleText = (outline.title || 'Präsentation').trim() || 'Präsentation';
  const sections = Array.isArray(outline.sections) ? outline.sections : [];

  slides.push({
    id: uid('sl'),
    layout: 'title',
    notes: '',
    transition: { type: 'fade', durationMs: 400 },
    elements: [
      accentBar(theme, 90, 205, 110, 8),
      newTextElement(theme, {
        x: 90,
        y: 228,
        w: 1100,
        h: 150,
        text: titleText,
        fontSize: 56,
        bold: true,
        color: theme.text,
        fontFamily: theme.headingFont,
        valign: 'middle',
      }),
      newTextElement(theme, {
        x: 92,
        y: 396,
        w: 1000,
        h: 70,
        text: 'Aus NeroText importiert',
        fontSize: 24,
        color: theme.muted,
      }),
    ],
  });

  for (const sec of sections) {
    const headingText = (sec.heading || '').trim();
    const bullets = (sec.bullets || []).map((b) => String(b ?? '').trim()).filter(Boolean);
    if (!bullets.length && (!headingText || headingText === titleText)) continue;
    const fontSize = bullets.length > 10 ? 18 : bullets.length > 7 ? 22 : bullets.length > 4 ? 26 : 30;
    const elements: SlideElement[] = [
      newTextElement(theme, {
        x: 70,
        y: 42,
        w: 1140,
        h: 96,
        text: headingText || titleText,
        fontSize: headingText.length > 42 ? 32 : 40,
        bold: true,
        color: theme.text,
        fontFamily: theme.headingFont,
        valign: 'middle',
      }),
      accentBar(theme, 70, 140, 90, 6),
    ];
    if (bullets.length) {
      elements.push(
        newTextElement(theme, {
          x: 84,
          y: 184,
          w: 1112,
          h: 478,
          text: bullets.join('\n'),
          fontSize,
          bullets: true,
          color: theme.text,
        }),
      );
    }
    slides.push({
      id: uid('sl'),
      layout: 'titleContent',
      notes: '',
      transition: { type: 'none', durationMs: 400 },
      elements,
    });
  }
  return slides;
}

export function presentationFromOutline(outline: Outline, theme?: SlideTheme): Presentation {
  const t = theme ? clone(theme) : clone(THEMES[0]);
  return {
    title: (outline.title || 'Präsentation').trim() || 'Präsentation',
    theme: t,
    slides: slidesFromOutline(outline, t),
  };
}

export function parseChartJson(text: string): ChartSpec {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Diagrammdatei ist kein gültiges JSON');
  }
  if (isChartSpec(raw)) {
    const clean = cleanSpec(raw);
    if (clean) return clean;
  }
  const clean = cleanSpec(raw);
  if (!clean) throw new Error('Keine gültige Nero-Diagrammdatei');
  return clean;
}

export const MAX_SLIDES = 500;
export function guardSlideCount(pres: Presentation): Presentation {
  return pres.slides.length > MAX_SLIDES ? { ...pres, slides: pres.slides.slice(0, MAX_SLIDES) } : pres;
}

export { SLIDE_W, SLIDE_H };

/** Kompackte Textzusammenfassung für Suche/Export. */
export function presentationToText(pres: Presentation): string {
  const lines: string[] = [pres.title];
  pres.slides.forEach((slide, i) => {
    lines.push(`--- Folie ${i + 1} ---`);
    for (const el of slide.elements) {
      if (el.kind === 'text') lines.push(el.text);
      else if (el.kind === 'table') lines.push(el.rows.map((r) => r.join('\t')).join('\n'));
      else if (el.kind === 'chart') lines.push(el.spec.title || 'Diagramm');
    }
    if (slide.notes) lines.push(`Notizen: ${slide.notes}`);
  });
  return lines.join('\n');
}

export { clone };
