import type { ChartSpec } from '@nero/platform';

/** Folien-Koordinatensystem: 1280 × 720 (16:9). */
export const SLIDE_W = 1280;
export const SLIDE_H = 720;

export type LayoutId = 'title' | 'titleContent' | 'twoCols' | 'blank' | 'imageText' | 'section';
export type TransitionType = 'none' | 'fade' | 'slide' | 'zoom';
export type AnimationType = 'none' | 'appear' | 'fade' | 'fly';
export type FlyDirection = 'left' | 'right' | 'top' | 'bottom';

export interface TransitionSpec {
  type: TransitionType;
  durationMs: number;
}

export interface AnimationSpec {
  type: AnimationType;
  direction?: FlyDirection;
  durationMs?: number;
  delayMs?: number;
}

interface BaseElement {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
  opacity?: number;
  animation?: AnimationSpec;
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

export type ShapeKind = 'rect' | 'roundRect' | 'ellipse' | 'triangle' | 'line' | 'arrow';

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

export type SlideElement = TextElement | ImageElement | ShapeElement | ChartElement | TableElement;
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

export interface Slide {
  id: string;
  layout: LayoutId;
  background?: string;
  elements: SlideElement[];
  notes: string;
  transition: TransitionSpec;
}

export interface Presentation {
  title: string;
  theme: SlideTheme;
  slides: Slide[];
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

export interface TemplateDef {
  id: string;
  name: string;
  description: string;
  theme: SlideTheme;
  make: () => Slide[];
}

export interface FileInfo {
  name: string;
  path?: string;
}
