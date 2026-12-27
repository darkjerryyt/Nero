import {
  CHART_TYPES,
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
  type AnimationTrigger,
  type AssetMap,
  type ChartElement,
  type DocData,
  type ElementKind,
  type FlyDirection,
  type ImageElement,
  type InkElement,
  type LayoutId,
  type MediaElement,
  type Presentation,
  type ShapeElement,
  type ShapeKind,
  type Slide,
  type SlideElement,
  type SlideFields,
  type SlideMaster,
  type SlideTheme,
  type TableElement,
  type TemplateCategory,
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
  { id: 'quote', name: 'Zitat' },
  { id: 'chartFocus', name: 'Diagramm im Fokus' },
  { id: 'blank', name: 'Leer' },
];

export const TRANSITIONS: { id: TransitionSpec['type']; name: string }[] = [
  { id: 'none', name: 'Kein Übergang' },
  { id: 'fade', name: 'Überblenden' },
  { id: 'slide', name: 'Schieben' },
  { id: 'push', name: 'Drücken' },
  { id: 'wipe', name: 'Wischen' },
  { id: 'zoom', name: 'Zoomen' },
  { id: 'morph', name: 'Morph-ähnlich' },
  { id: 'cover', name: 'Aufdecken' },
  { id: 'dissolve', name: 'Auflösen' },
];

export const ANIMATIONS: { id: AnimationSpec['type']; name: string; phase: 'enter' | 'exit' | 'emphasis' }[] = [
  { id: 'none', name: 'Keine Animation', phase: 'enter' },
  { id: 'appear', name: 'Erscheinen', phase: 'enter' },
  { id: 'fade', name: 'Einblenden', phase: 'enter' },
  { id: 'fly', name: 'Hereinfliegen', phase: 'enter' },
  { id: 'wipe', name: 'Wischen', phase: 'enter' },
  { id: 'zoom', name: 'Zoomen', phase: 'enter' },
  { id: 'disappear', name: 'Verschwinden (Ausgang)', phase: 'exit' },
  { id: 'fadeOut', name: 'Ausblenden (Ausgang)', phase: 'exit' },
  { id: 'pulse', name: 'Puls (Hervorhebung)', phase: 'emphasis' },
];

export const ANIMATION_TRIGGERS: { id: AnimationTrigger; name: string }[] = [
  { id: 'click', name: 'Bei Klick' },
  { id: 'withPrevious', name: 'Mit vorheriger' },
  { id: 'afterPrevious', name: 'Nach vorheriger' },
];

export const SHAPES: { id: ShapeKind; name: string }[] = [
  { id: 'rect', name: 'Rechteck' },
  { id: 'roundRect', name: 'Abgerundetes Rechteck' },
  { id: 'ellipse', name: 'Ellipse' },
  { id: 'triangle', name: 'Dreieck' },
  { id: 'diamond', name: 'Raute' },
  { id: 'star', name: 'Stern' },
  { id: 'callout', name: 'Sprechblase' },
  { id: 'line', name: 'Linie' },
  { id: 'arrow', name: 'Pfeil' },
];

export const TEMPLATE_CATEGORIES: { id: TemplateCategory; name: string }[] = [
  { id: 'standard', name: 'Standard' },
  { id: 'business', name: 'Business' },
  { id: 'schule', name: 'Schule' },
  { id: 'wissenschaft', name: 'Wissenschaft' },
  { id: 'technik', name: 'Technik' },
  { id: 'kreativ', name: 'Kreativ' },
  { id: 'minimal', name: 'Minimal' },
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
  {
    name: 'Wissenschaft',
    bg: '#ffffff',
    panel: '#eef7f5',
    text: '#10231f',
    muted: '#55706a',
    accent: '#0f8f7f',
    headingFont: "Georgia, 'Times New Roman', serif",
    bodyFont: FONT_BODY,
  },
  {
    name: 'Technik',
    bg: '#0a0f14',
    panel: '#121c24',
    text: '#e6f4ff',
    muted: '#8ba7bb',
    accent: '#00c8ff',
    headingFont: FONT_HEADING,
    bodyFont: FONT_BODY,
  },
  {
    name: 'Kreativ',
    bg: '#fff8f0',
    panel: '#ffe9d9',
    text: '#2a1a22',
    muted: '#7a5f68',
    accent: '#e0457b',
    headingFont: "'Trebuchet MS', 'Segoe UI', sans-serif",
    bodyFont: FONT_BODY,
  },
  {
    name: 'Natur',
    bg: '#0c1a12',
    panel: '#152a1d',
    text: '#f0ffe8',
    muted: '#a9c9ad',
    accent: '#9bff4d',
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

export function newInkElement(theme: SlideTheme, partial: Partial<InkElement> = {}): InkElement {
  return {
    id: uid('el'),
    kind: 'ink',
    x: 120,
    y: 120,
    w: 400,
    h: 240,
    points: [],
    color: theme.accent,
    strokeWidth: 6,
    opacity: 1,
    animation: { type: 'none' },
    ...partial,
  };
}

export function newMediaElement(
  assetId: string,
  mediaType: MediaElement['mediaType'],
  theme: SlideTheme,
  partial: Partial<MediaElement> = {},
): MediaElement {
  return {
    id: uid('el'),
    kind: 'media',
    assetId,
    mediaType,
    x: 340,
    y: 190,
    w: mediaType === 'video' ? 600 : 520,
    h: mediaType === 'video' ? 338 : 96,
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
    case 'quote':
      return {
        ...base,
        elements: [
          newTextElement(theme, {
            x: 170,
            y: 190,
            w: 940,
            h: 250,
            text: '„Ein inspirierendes Zitat, das die Kernaussage auf den Punkt bringt.“',
            fontSize: 42,
            italic: true,
            color: theme.text,
            align: 'center',
            valign: 'middle',
            fontFamily: theme.headingFont,
          }),
          accentBar(theme, 590, 470, 100, 6),
          newTextElement(theme, {
            x: 250,
            y: 500,
            w: 780,
            h: 56,
            text: 'Name der Person',
            fontSize: 24,
            color: theme.muted,
            align: 'center',
          }),
        ],
      };
    case 'chartFocus':
      return {
        ...base,
        elements: [
          heading('Diagramm'),
          accentBar(theme, 70, 128, 90, 6),
          newChartElement(
            { neroChart: 1, title: 'Daten im Überblick', type: 'bar', labels: ['A', 'B', 'C'], series: [{ name: 'Reihe 1', values: [12, 18, 9] }] },
            theme,
            { x: 150, y: 170, w: 980, h: 480 },
          ),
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

function showcaseDeck(
  theme: SlideTheme,
  title: string,
  subtitle: string,
  bullets: string[],
  sectionName: string,
  quoteText: string,
): Slide[] {
  const slides = sampleDeck(theme, title, subtitle, bullets);
  slides[1] = { ...slides[1], section: sectionName };
  slides[2] = { ...slides[2], section: sectionName };
  const quote = createSlide('quote', theme, slides.length);
  const quoteTextEl = quote.elements.find((e): e is TextElement => e.kind === 'text');
  const updatedQuote: Slide = {
    ...quote,
    section: sectionName,
    transition: { type: 'fade', durationMs: 500 },
    elements: quoteTextEl
      ? quote.elements.map((e) => (e.id === quoteTextEl.id ? { ...quoteTextEl, text: quoteText } : e))
      : quote.elements,
  };
  const chart = createSlide('chartFocus', theme, slides.length + 1);
  chart.section = 'Ausblick';
  chart.transition = { type: 'morph', durationMs: 500 };
  return [...slides, updatedQuote, chart];
}

export const TEMPLATES: TemplateDef[] = [
  {
    id: 'neon',
    name: 'Neon Dunkel',
    description: 'Dunkles Design mit Neon-Grün – die Nero-Standardvorlage.',
    category: 'standard',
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
    category: 'business',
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
    category: 'minimal',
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
    category: 'schule',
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
    id: 'wissenschaft',
    name: 'Wissenschaft',
    description: 'Ruhiges Weiß mit Petrol und Serif-Überschriften für Forschung und Studium.',
    category: 'wissenschaft',
    theme: THEMES[5],
    make: () =>
      showcaseDeck(
        clone(THEMES[5]),
        'Forschungsergebnisse',
        'Methodik, Daten und Schlussfolgerungen',
        ['Fragestellung und Hypothese', 'Methodik und Stichprobe', 'Ergebnisse und Interpretation', 'Grenzen und Ausblick'],
        'Ergebnisse',
        '„Wissenschaft heißt, Fragen so zu stellen, dass die Antwort überprüfbar ist.“',
      ),
  },
  {
    id: 'technik',
    name: 'Technik',
    description: 'Dunkles Schiefergrau mit Cyan für technische Vorträge und Produktvorstellungen.',
    category: 'technik',
    theme: THEMES[6],
    make: () =>
      showcaseDeck(
        clone(THEMES[6]),
        'Systemarchitektur',
        'Komponenten, Schnittstellen und Betrieb',
        ['Anforderungen und Ziele', 'Architektur und Datenfluss', 'Sicherheit und Tests', 'Rollout und Betrieb'],
        'Architektur',
        '„Gute Technik ist unsichtbar – bis sie ausfällt.“',
      ),
  },
  {
    id: 'kreativ',
    name: 'Kreativ',
    description: 'Warme Töne mit Magenta-Akzent für Ideen, Kampagnen und Portfolios.',
    category: 'kreativ',
    theme: THEMES[7],
    make: () =>
      showcaseDeck(
        clone(THEMES[7]),
        'Kreativkonzept',
        'Idee, Story und Umsetzung',
        ['Ausgangsidee und Zielgruppe', 'Leitmotiv und Tonalität', 'Kanäle und Formate', 'Zeitplan und Nächste Schritte'],
        'Konzept',
        '„Kreativität ist Intelligenz, die Spaß hat.“',
      ),
  },
  {
    id: 'natur',
    name: 'Natur',
    description: 'Tiefes Waldgrün mit hellem Limettenakzent für Umwelt und Nachhaltigkeit.',
    category: 'kreativ',
    theme: THEMES[8],
    make: () =>
      showcaseDeck(
        clone(THEMES[8]),
        'Nachhaltigkeit',
        'Maßnahmen, Wirkung und Ziele',
        ['Ausgangslage', 'Unsere Maßnahmen', 'Messbare Wirkung', 'Nächste Schritte'],
        'Maßnahmen',
        '„Was wir heute tun, entscheidet über das Morgen.“',
      ),
  },
  {
    id: 'blank',
    name: 'Leer',
    description: 'Ein leeres Dokument mit einer Folie im Neon-Design.',
    category: 'standard',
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
    master: defaultMaster(),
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
  if (!isChartSpec(raw)) return null;
  const r = raw;
  const labels = r.labels.map((l) => String(l ?? ''));
  const series = r.series
    .filter((s) => s && typeof s === 'object')
    .map((s) => ({
      name: String(s.name ?? ''),
      values: Array.isArray(s.values) ? s.values.map((v) => (Number.isFinite(Number(v)) ? Number(v) : 0)) : [],
      color: typeof s.color === 'string' ? s.color : undefined,
      x: Array.isArray(s.x) ? s.x.map((v) => (Number.isFinite(Number(v)) ? Number(v) : 0)) : undefined,
    }));
  const type = CHART_TYPES.some((t) => t.id === r.type) ? r.type : 'bar';
  return {
    neroChart: 1,
    title: typeof r.title === 'string' ? r.title : '',
    type,
    labels,
    series,
    dataLabels: !!r.dataLabels,
    trendline: !!r.trendline,
  };
}

const ANIM_TYPES: AnimationSpec['type'][] = ['none', 'appear', 'fade', 'fly', 'wipe', 'zoom', 'disappear', 'fadeOut', 'pulse'];
const ANIM_TRIGGERS: AnimationTrigger[] = ['click', 'withPrevious', 'afterPrevious'];
const DIRECTIONS: FlyDirection[] = ['left', 'right', 'top', 'bottom'];

export function cleanAnimation(raw: unknown): AnimationSpec {
  if (!raw || typeof raw !== 'object') return { type: 'none' };
  const a = raw as Partial<AnimationSpec>;
  const type: AnimationSpec['type'] = a.type && ANIM_TYPES.includes(a.type) ? a.type : 'none';
  if (type === 'none') return { type: 'none' };
  const dir: FlyDirection = a.direction && DIRECTIONS.includes(a.direction) ? a.direction : 'left';
  const trigger: AnimationTrigger = a.trigger && ANIM_TRIGGERS.includes(a.trigger) ? a.trigger : 'click';
  return {
    type,
    direction: type === 'fly' || type === 'wipe' ? dir : undefined,
    durationMs: clamp(num(a.durationMs, 500), 50, 10000),
    delayMs: clamp(num(a.delayMs, 0), 0, 10000),
    trigger,
  };
}

/** Liefert alle wirksamen Animationen eines Elements (neue Liste oder Legacy-Einzelanimation). */
export function animationsOf(el: { animation?: AnimationSpec; animations?: AnimationSpec[] }): AnimationSpec[] {
  const list = Array.isArray(el.animations) && el.animations.length ? el.animations : el.animation ? [el.animation] : [];
  return list.map(cleanAnimation).filter((a) => a.type !== 'none');
}

function cleanAnimationList(raw: unknown, legacy: unknown): AnimationSpec[] {
  const src = Array.isArray(raw) ? raw : legacy ? [legacy] : [];
  return src.map(cleanAnimation).filter((a) => a.type !== 'none');
}

function normalizeElement(raw: unknown): SlideElement | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const kind = r.kind as ElementKind;
  if (!['text', 'image', 'shape', 'chart', 'table', 'ink', 'media'].includes(kind)) return null;
  const animList = cleanAnimationList(r.animations, r.animation);
  const base = {
    id: str(r.id, uid('el')),
    x: num(r.x, 100),
    y: num(r.y, 100),
    w: Math.max(8, num(r.w, 300)),
    h: Math.max(8, num(r.h, 120)),
    rotation: clamp(num(r.rotation, 0), -360, 360),
    opacity: clamp(num(r.opacity, 1), 0, 1),
    animation: animList[0] ? { ...animList[0] } : { type: 'none' as const },
    ...(animList.length ? { animations: animList } : {}),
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
    const shapes: ShapeKind[] = ['rect', 'roundRect', 'ellipse', 'triangle', 'diamond', 'star', 'callout', 'line', 'arrow'];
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
  if (kind === 'ink') {
    const rawPoints = Array.isArray(r.points) ? r.points : [];
    const points = rawPoints
      .filter((p): p is { x: number; y: number } => !!p && typeof p === 'object' && Number.isFinite(Number((p as { x?: unknown }).x)) && Number.isFinite(Number((p as { y?: unknown }).y)))
      .slice(0, 4000)
      .map((p) => ({ x: clamp(Number(p.x), 0, 1), y: clamp(Number(p.y), 0, 1) }));
    if (points.length < 1) return null;
    return {
      ...base,
      kind: 'ink',
      points,
      color: str(r.color, '#00ff00'),
      strokeWidth: clamp(num(r.strokeWidth, 6), 1, 80),
    } as InkElement;
  }
  if (kind === 'media') {
    if (typeof r.assetId !== 'string' || !r.assetId) return null;
    const mediaType: MediaElement['mediaType'] = r.mediaType === 'audio' ? 'audio' : 'video';
    return {
      ...base,
      kind: 'media',
      assetId: r.assetId,
      mediaType,
    } as MediaElement;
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

const LAYOUT_IDS_ALL: LayoutId[] = ['title', 'titleContent', 'twoCols', 'blank', 'imageText', 'section', 'quote', 'chartFocus'];
const TRANSITION_TYPES: TransitionSpec['type'][] = ['none', 'fade', 'slide', 'zoom', 'push', 'wipe', 'morph', 'cover', 'dissolve'];

function normalizeFields(raw: unknown): SlideFields | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const f = raw as Record<string, unknown>;
  const out: SlideFields = {};
  if (typeof f.showSlideNumber === 'boolean') out.showSlideNumber = f.showSlideNumber;
  if (typeof f.showFooter === 'boolean') out.showFooter = f.showFooter;
  if (typeof f.showDate === 'boolean') out.showDate = f.showDate;
  if (typeof f.footerText === 'string') out.footerText = f.footerText.slice(0, 300);
  return Object.keys(out).length ? out : undefined;
}

function normalizeMaster(raw: unknown): SlideMaster {
  const base = defaultMaster();
  if (!raw || typeof raw !== 'object') return base;
  const m = raw as Record<string, unknown>;
  const elements = (Array.isArray(m.elements) ? m.elements : [])
    .map(normalizeElement)
    .filter((e): e is SlideElement => e !== null);
  return {
    background: typeof m.background === 'string' && m.background ? m.background : undefined,
    elements,
    brandText: typeof m.brandText === 'string' ? m.brandText.slice(0, 200) : undefined,
    showSlideNumber: bool(m.showSlideNumber, false),
    showFooter: bool(m.showFooter, false),
    showDate: bool(m.showDate, false),
    footerText: typeof m.footerText === 'string' ? m.footerText.slice(0, 300) : undefined,
    dateFormat: m.dateFormat === 'long' ? 'long' : 'short',
  };
}

export function defaultMaster(): SlideMaster {
  return {
    elements: [],
    showSlideNumber: false,
    showFooter: false,
    showDate: false,
    dateFormat: 'short',
  };
}

function normalizeSlide(raw: unknown): Slide | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const layout = LAYOUT_IDS_ALL.includes(r.layout as LayoutId) ? (r.layout as LayoutId) : 'blank';
  const tr = (r.transition && typeof r.transition === 'object' ? r.transition : {}) as Partial<TransitionSpec>;
  const transition: TransitionSpec = {
    type: tr.type && TRANSITION_TYPES.includes(tr.type) ? tr.type : 'none',
    durationMs: clamp(num(tr.durationMs, 400), 0, 10000),
  };
  const elements = (Array.isArray(r.elements) ? r.elements : [])
    .map(normalizeElement)
    .filter((e): e is SlideElement => e !== null);
  const section = typeof r.section === 'string' && r.section.trim() ? r.section.trim().slice(0, 80) : undefined;
  const rehearsalMs = typeof r.rehearsalMs === 'number' && Number.isFinite(r.rehearsalMs) && r.rehearsalMs > 0 ? Math.round(r.rehearsalMs) : undefined;
  return {
    id: str(r.id, uid('sl')),
    layout,
    background: typeof r.background === 'string' && r.background ? r.background : undefined,
    elements,
    notes: str(r.notes, ''),
    transition,
    ...(section ? { section } : {}),
    ...(normalizeFields(r.fields) ? { fields: normalizeFields(r.fields) } : {}),
    ...(rehearsalMs ? { rehearsalMs } : {}),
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
    master: normalizeMaster(r.master),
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
  return packNeroFile({ app: APP_ID, kind: 'presentation', version: 2 }, pres, assetBytes);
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

/* ------------------------------------------------------------------ */
/* Abschnitte                                                          */
/* ------------------------------------------------------------------ */

/** Alle Abschnittsnamen in Reihenfolge des ersten Auftretens. */
export function listSections(pres: Presentation): string[] {
  const out: string[] = [];
  for (const s of pres.slides) {
    const sec = (s.section || '').trim();
    if (sec && !out.includes(sec)) out.push(sec);
  }
  return out;
}

export interface SectionGroup {
  /** null = Folien ohne Abschnitt. */
  name: string | null;
  items: { slide: Slide; index: number }[];
}

/** Gruppiert Folien nach Abschnitten; die Gruppen folgen dem ersten Auftreten. */
export function sectionGroups(pres: Presentation): SectionGroup[] {
  const groups = new Map<string | null, SectionGroup>();
  pres.slides.forEach((slide, index) => {
    const key = (slide.section || '').trim() || null;
    let g = groups.get(key);
    if (!g) {
      g = { name: key, items: [] };
      groups.set(key, g);
    }
    g.items.push({ slide, index });
  });
  return Array.from(groups.values()).sort((a, b) => a.items[0].index - b.items[0].index);
}

export function setSlideSection(pres: Presentation, index: number, section: string): Presentation {
  const clean = section.trim().slice(0, 80);
  return updateSlideAt(pres, index, (s) => {
    if (clean) return { ...s, section: clean };
    const { section: _removed, ...rest } = s;
    return rest;
  });
}

/** Benennt einen Abschnitt um; ein leerer neuer Name löst die Zuordnung auf. */
export function renameSection(pres: Presentation, oldName: string, newName: string): Presentation {
  const from = oldName.trim();
  const to = newName.trim().slice(0, 80);
  if (!from) return pres;
  let changed = false;
  const slides = pres.slides.map((s) => {
    if ((s.section || '').trim() !== from) return s;
    changed = true;
    if (to) return { ...s, section: to };
    const { section: _removed, ...rest } = s;
    return rest;
  });
  return changed ? { ...pres, slides } : pres;
}

/** Fügt Folien in einen Abschnitt ein (name leer = ohne Abschnitt). */
export function assignSectionToRange(pres: Presentation, from: number, to: number, name: string): Presentation {
  const clean = name.trim().slice(0, 80);
  const lo = Math.min(from, to);
  const hi = Math.max(from, to);
  return {
    ...pres,
    slides: pres.slides.map((s, i) => {
      if (i < lo || i > hi) return s;
      if (clean) return { ...s, section: clean };
      const { section: _removed, ...rest } = s;
      return rest;
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Folienmaster, Felder und Platzhalter                                */
/* ------------------------------------------------------------------ */

export interface EffectiveFields {
  showSlideNumber: boolean;
  showFooter: boolean;
  showDate: boolean;
  footerText: string;
  dateFormat: 'short' | 'long';
}

export function effectiveFields(pres: Presentation, slide: Slide): EffectiveFields {
  const m = pres.master ?? defaultMaster();
  const f = slide.fields ?? {};
  return {
    showSlideNumber: f.showSlideNumber ?? m.showSlideNumber,
    showFooter: f.showFooter ?? m.showFooter,
    showDate: f.showDate ?? m.showDate,
    footerText: (f.footerText ?? m.footerText ?? '').trim(),
    dateFormat: m.dateFormat === 'long' ? 'long' : 'short',
  };
}

export function effectiveSlideBackground(pres: Presentation, slide: Slide): string {
  return slide.background || pres.master?.background || pres.theme.bg;
}

export function formatFieldDate(date: Date = new Date(), format: 'short' | 'long' = 'short'): string {
  try {
    if (format === 'long') {
      return date.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
    }
    return date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
  } catch {
    return `${date.getDate()}.${date.getMonth() + 1}.${date.getFullYear()}`;
  }
}

export interface MasterVars {
  nr: string;
  datum: string;
  fuss: string;
  titel: string;
}

export function applyMasterTokens(text: string, vars: MasterVars): string {
  return String(text ?? '')
    .replace(/\{\{\s*nr\s*\}\}/gi, vars.nr)
    .replace(/\{\{\s*datum\s*\}\}/gi, vars.datum)
    .replace(/\{\{\s*fuss\s*\}\}/gi, vars.fuss)
    .replace(/\{\{\s*titel\s*\}\}/gi, vars.titel);
}

function withTokens(el: SlideElement, vars: MasterVars, prefix: string): SlideElement {
  const copy = clone(el) as SlideElement;
  copy.id = `${prefix}${el.id}`;
  if (copy.kind === 'text') copy.text = applyMasterTokens(copy.text, vars);
  return copy;
}

/**
 * Liefert alle Master- und Feldelemente für eine Folie (Markentext, Master-Elemente,
 * Fußzeile, Datum, Foliennummer) in der Reihenfolge, in der sie gezeichnet werden.
 * Die Elemente liegen hinter den Folienelementen und haben eigene IDs mit Präfix `master-`.
 */
export function masterElementsForSlide(pres: Presentation, slideIndex: number): SlideElement[] {
  const slide = pres.slides[slideIndex];
  const master = pres.master ?? defaultMaster();
  if (!slide || !master) return [];
  const theme = pres.theme;
  const f = effectiveFields(pres, slide);
  const vars: MasterVars = {
    nr: String(slideIndex + 1),
    datum: formatFieldDate(new Date(), f.dateFormat),
    fuss: f.footerText,
    titel: pres.title,
  };
  const out: SlideElement[] = [];
  for (const el of master.elements) out.push(withTokens(el, vars, 'master-'));
  const label = (partial: Partial<TextElement>): TextElement =>
    newTextElement(theme, {
      bold: false,
      italic: false,
      underline: false,
      bullets: false,
      fontFamily: theme.bodyFont,
      fontSize: 15,
      color: theme.muted,
      valign: 'middle',
      ...partial,
    });
  if ((master.brandText || '').trim()) {
    const el = label({
      text: applyMasterTokens(master.brandText || '', vars),
      x: 56,
      y: 22,
      w: 760,
      h: 34,
      fontSize: 15,
      bold: true,
      fontFamily: theme.headingFont,
      color: theme.muted,
    });
    el.id = 'master-brand';
    out.push(el);
  }
  if (f.showFooter && f.footerText) {
    const el = label({ text: applyMasterTokens(f.footerText, vars), x: 56, y: 678, w: 760, h: 28 });
    el.id = 'master-footer';
    out.push(el);
  }
  if (f.showDate) {
    const el = label({ text: vars.datum, x: 820, y: 678, w: 210, h: 28, align: 'right' });
    el.id = 'master-date';
    out.push(el);
  }
  if (f.showSlideNumber) {
    const el = label({ text: `Folie ${vars.nr}`, x: 1040, y: 678, w: 184, h: 28, align: 'right' });
    el.id = 'master-number';
    out.push(el);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Mehrere Animationen pro Element                                     */
/* ------------------------------------------------------------------ */

export function setElementAnimations(slide: Slide, elementId: string, anims: AnimationSpec[]): Slide {
  const cleaned = anims.map(cleanAnimation).filter((a) => a.type !== 'none');
  const patch: Record<string, unknown> = {
    animation: cleaned[0] ? { ...cleaned[0] } : { type: 'none' },
  };
  if (cleaned.length) patch.animations = cleaned.map((a) => ({ ...a }));
  else patch.animations = undefined;
  return updateElementInSlide(slide, elementId, patch);
}

/* ------------------------------------------------------------------ */
/* SmartArt-ähnliche Grafiken                                          */
/* ------------------------------------------------------------------ */

export type SmartArtKind = 'process' | 'cycle' | 'list';

export const SMARTART_KINDS: { id: SmartArtKind; name: string }[] = [
  { id: 'process', name: 'Prozess (Schritte hintereinander)' },
  { id: 'cycle', name: 'Zyklus (Kreislauf)' },
  { id: 'list', name: 'Liste (nummerierte Punkte)' },
];

export function createSmartArtElements(kind: SmartArtKind, rawItems: string[], theme: SlideTheme): SlideElement[] {
  const items = rawItems.map((s) => String(s ?? '').trim()).filter(Boolean).slice(0, 8);
  const list = items.length ? items : ['Schritt 1', 'Schritt 2', 'Schritt 3'];
  const out: SlideElement[] = [];
  if (kind === 'process') {
    const n = list.length;
    const gap = 30;
    const totalW = 1140;
    const boxW = Math.max(90, (totalW - gap * (n - 1)) / n);
    const y = 292;
    const h = 136;
    list.forEach((text, i) => {
      const x = Math.round(70 + i * (boxW + gap));
      out.push(
        newShapeElement(theme, 'roundRect', {
          x,
          y,
          w: Math.round(boxW),
          h,
          fill: theme.panel,
          stroke: theme.accent,
          strokeWidth: 2,
        }),
      );
      out.push(
        newShapeElement(theme, 'rect', {
          x: x + 14,
          y: y + 12,
          w: 46,
          h: 6,
          fill: theme.accent,
          stroke: 'transparent',
          strokeWidth: 0,
        }),
      );
      out.push(
        newTextElement(theme, {
          x: x + 10,
          y: y + 26,
          w: Math.round(boxW) - 20,
          h: h - 34,
          text,
          fontSize: n > 4 ? 18 : 22,
          bold: true,
          color: theme.text,
          align: 'center',
          valign: 'middle',
          fontFamily: theme.bodyFont,
        }),
      );
      if (i < n - 1) {
        out.push(
          newShapeElement(theme, 'arrow', {
            x: x + Math.round(boxW) + 3,
            y: y + h / 2 - 10,
            w: gap - 6,
            h: 20,
            fill: 'transparent',
            stroke: theme.accent,
            strokeWidth: 3,
          }),
        );
      }
    });
    return out;
  }
  if (kind === 'cycle') {
    const n = Math.max(3, list.length);
    const itemsN = list.length >= 3 ? list : [...list, ...Array.from({ length: 3 - list.length }, (_, i) => `Schritt ${list.length + i + 1}`)];
    const cx = 640;
    const cy = 366;
    const rx = 380;
    const ry = 205;
    const nodeW = 210;
    const nodeH = 92;
    const centers = itemsN.map((_, i) => {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / n;
      return { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
    });
    itemsN.forEach((text, i) => {
      const c = centers[i];
      const x = Math.round(c.x - nodeW / 2);
      const y = Math.round(c.y - nodeH / 2);
      out.push(
        newShapeElement(theme, 'roundRect', {
          x,
          y,
          w: nodeW,
          h: nodeH,
          fill: theme.panel,
          stroke: theme.accent,
          strokeWidth: 2,
        }),
      );
      out.push(
        newTextElement(theme, {
          x: x + 8,
          y: y + 6,
          w: nodeW - 16,
          h: nodeH - 12,
          text,
          fontSize: 19,
          bold: true,
          color: theme.text,
          align: 'center',
          valign: 'middle',
        }),
      );
    });
    for (let i = 0; i < n; i++) {
      const a = centers[i];
      const b = centers[(i + 1) % n];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const pad = 120;
      const sx = a.x + ux * pad;
      const sy = a.y + uy * pad;
      const ex = b.x - ux * pad;
      const ey = b.y - uy * pad;
      const exLen = Math.max(24, Math.hypot(ex - sx, ey - sy));
      const midX = (sx + ex) / 2;
      const midY = (sy + ey) / 2;
      out.push(
        newShapeElement(theme, 'arrow', {
          x: Math.round(midX - exLen / 2),
          y: Math.round(midY - 9),
          w: Math.round(exLen),
          h: 18,
          rotation: Math.round((Math.atan2(dy, dx) * 180) / Math.PI),
          fill: 'transparent',
          stroke: theme.accent,
          strokeWidth: 3,
        }),
      );
    }
    return out;
  }
  // list
  list.forEach((text, i) => {
    const y = 196 + i * 84;
    out.push(
      newShapeElement(theme, 'roundRect', {
        x: 110,
        y,
        w: 1060,
        h: 66,
        fill: theme.panel,
        stroke: 'transparent',
        strokeWidth: 0,
      }),
    );
    out.push(
      newShapeElement(theme, 'rect', {
        x: 110,
        y,
        w: 8,
        h: 66,
        fill: theme.accent,
        stroke: 'transparent',
        strokeWidth: 0,
      }),
    );
    out.push(
      newTextElement(theme, {
        x: 134,
        y,
        w: 60,
        h: 66,
        text: String(i + 1),
        fontSize: 30,
        bold: true,
        color: theme.accent,
        valign: 'middle',
        align: 'center',
      }),
    );
    out.push(
      newTextElement(theme, {
        x: 206,
        y,
        w: 940,
        h: 66,
        text,
        fontSize: 24,
        color: theme.text,
        valign: 'middle',
      }),
    );
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Folien aus anderen Präsentationen übernehmen / zusammenführen       */
/* ------------------------------------------------------------------ */

export function reIdSlides(slides: Slide[]): Slide[] {
  return slides.map((slide) => {
    const copy = clone(slide);
    copy.id = uid('sl');
    copy.elements = copy.elements.map((el) => ({ ...el, id: uid('el') }));
    return copy;
  });
}

/** Fügt die Folien einer anderen Präsentation nach `afterIndex` ein (Standard: am Ende). */
export function insertSlidesFrom(current: Presentation, incoming: Presentation, afterIndex?: number): Presentation {
  const added = reIdSlides(incoming.slides);
  const slides = current.slides.slice();
  const at = afterIndex == null ? slides.length : clamp(afterIndex + 1, 0, slides.length);
  slides.splice(at, 0, ...added);
  return { ...current, slides };
}

/** Führt zwei Präsentationen zusammen (Folien der zweiten werden angehängt). */
export function mergePresentations(current: Presentation, incoming: Presentation): Presentation {
  const added = reIdSlides(incoming.slides);
  return { ...current, slides: [...current.slides, ...added] };
}

/** Sammelt alle Asset-IDs, die von den Folien und dem Master referenziert werden. */
export function collectAssetIds(slides: Slide[], master?: SlideMaster): string[] {
  const ids = new Set<string>();
  const visit = (el: SlideElement) => {
    if (el.kind === 'image' || el.kind === 'media') ids.add(el.assetId);
  };
  slides.forEach((s) => s.elements.forEach(visit));
  master?.elements.forEach(visit);
  return Array.from(ids);
}

/** Übernimmt benötigte Assets aus einer zweiten AssetMap (vorhandene Schlüssel bleiben). */
export function mergeAssets(base: AssetMap, incoming: AssetMap, slides: Slide[], master?: SlideMaster): AssetMap {
  const out: AssetMap = { ...base };
  for (const id of collectAssetIds(slides, master)) {
    if (!out[id] && incoming[id]) out[id] = incoming[id];
  }
  return out;
}

export { clone };
