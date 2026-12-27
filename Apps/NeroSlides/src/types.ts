import type { ChartSpec } from '@nero/platform';

/** Folien-Koordinatensystem: 1280 × 720 (16:9). */
export const SLIDE_W = 1280;
export const SLIDE_H = 720;

export type LayoutId = 'title' | 'titleContent' | 'twoCols' | 'blank' | 'imageText' | 'section' | 'quote' | 'chartFocus';
export type TransitionType = 'none' | 'fade' | 'slide' | 'zoom' | 'push' | 'wipe' | 'morph' | 'cover' | 'dissolve';
export type AnimationType =
  | 'none'
  | 'appear'
  | 'fade'
  | 'fly'
  | 'wipe'
  | 'zoom'
  | 'disappear'
  | 'fadeOut'
  | 'pulse';
export type FlyDirection = 'left' | 'right' | 'top' | 'bottom';
/** Startverhalten einer Animation: bei Klick, mit vorheriger oder nach vorheriger. */
export type AnimationTrigger = 'click' | 'withPrevious' | 'afterPrevious';

export interface TransitionSpec {
  type: TransitionType;
  durationMs: number;
}

export interface AnimationSpec {
  type: AnimationType;
  direction?: FlyDirection;
  durationMs?: number;
  delayMs?: number;
  trigger?: AnimationTrigger;
}

interface BaseElement {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
  opacity?: number;
  /** Erste/primäre Animation (Kompatibilität zu Dateien der Version 1.x). */
  animation?: AnimationSpec;
  /** Mehrere Animationen pro Objekt in Reihenfolge. */
  animations?: AnimationSpec[];
}

export type TextAlign = 'left' | 'center' | 'right';
export type VAlign = 'top' | 'middle' | 'bottom';

export interface TextElement extends BaseElement {
  kind: 'text';
  text: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color: string;
  align: TextAlign;
  valign: VAlign;
  bullets: boolean;
  fontFamily?: string;
}

export interface ImageElement extends BaseElement {
  kind: 'image';
  assetId: string;
  fit: 'contain' | 'cover';
}

export type ShapeKind =
  | 'rect'
  | 'roundRect'
  | 'ellipse'
  | 'triangle'
  | 'line'
  | 'arrow'
  | 'diamond'
  | 'star'
  | 'callout';

export interface ShapeElement extends BaseElement {
  kind: 'shape';
  shape: ShapeKind;
  fill: string;
  stroke: string;
  strokeWidth: number;
}

export interface ChartElement extends BaseElement {
  kind: 'chart';
  spec: ChartSpec;
}

export interface TableElement extends BaseElement {
  kind: 'table';
  rows: string[][];
  headerRow: boolean;
  fontSize: number;
  color: string;
  borderColor: string;
  headerBg: string;
}

/** Freihandzeichnung: Punkte sind auf 0..1 relativ zur Elementfläche normiert. */
export interface InkElement extends BaseElement {
  kind: 'ink';
  points: { x: number; y: number }[];
  color: string;
  strokeWidth: number;
}

/** Lokale Video- oder Audiodatei als Asset. */
export interface MediaElement extends BaseElement {
  kind: 'media';
  assetId: string;
  mediaType: 'video' | 'audio';
}

export type SlideElement =
  | TextElement
  | ImageElement
  | ShapeElement
  | ChartElement
  | TableElement
  | InkElement
  | MediaElement;
export type ElementKind = SlideElement['kind'];

export interface SlideTheme {
  name: string;
  bg: string;
  panel: string;
  text: string;
  muted: string;
  accent: string;
  headingFont: string;
  bodyFont: string;
}

/** Folienfelder: pro Folie überschreibbar, Standard kommt vom Master. */
export interface SlideFields {
  showSlideNumber?: boolean;
  showFooter?: boolean;
  showDate?: boolean;
  /** Eigener Fußzeilentext für diese Folie (überschreibt master.footerText). */
  footerText?: string;
}

/** Folienmaster: gilt für alle Folien und liegt hinter den Folienelementen. */
export interface SlideMaster {
  /** Hintergrundfarbe des Masters (leer = Design-Hintergrund). */
  background?: string;
  /** Zusätzliche Master-Elemente (z. B. Logo, Rahmen, Markenstreifen). */
  elements: SlideElement[];
  /** Markentext oben links (optional). */
  brandText?: string;
  showSlideNumber: boolean;
  showFooter: boolean;
  showDate: boolean;
  footerText?: string;
  /** Platzhalter der Felder als Text: {{nr}}, {{datum}}, {{fuss}}, {{titel}} werden ersetzt. */
  dateFormat?: 'short' | 'long';
}

export interface Slide {
  id: string;
  layout: LayoutId;
  background?: string;
  elements: SlideElement[];
  notes: string;
  transition: TransitionSpec;
  /** Name des Abschnitts (optional). */
  section?: string;
  /** Folienfelder (überschreiben die Master-Standardwerte). */
  fields?: SlideFields;
  /** Gemessene Probenzeit in Millisekunden. */
  rehearsalMs?: number;
}

export interface Presentation {
  title: string;
  theme: SlideTheme;
  slides: Slide[];
  /** Folienmaster (ab Version 2.0). */
  master?: SlideMaster;
}

export interface AssetInfo {
  bytes: Uint8Array;
  mime: string;
}

export type AssetMap = Record<string, AssetInfo>;

export interface DocData {
  presentation: Presentation;
  assets: AssetMap;
}

export type TemplateCategory = 'business' | 'schule' | 'wissenschaft' | 'technik' | 'kreativ' | 'minimal' | 'standard';

export interface TemplateDef {
  id: string;
  name: string;
  description: string;
  category: TemplateCategory;
  theme: SlideTheme;
  make: () => Slide[];
}

export interface FileInfo {
  name: string;
  path?: string;
}
