export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten';

export const BLEND_MODES: { id: BlendMode; label: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'multiply', label: 'Multiplizieren' },
  { id: 'screen', label: 'Negativ multiplizieren' },
  { id: 'overlay', label: 'Überlagern' },
  { id: 'darken', label: 'Abdunkeln' },
  { id: 'lighten', label: 'Aufhellen' },
];

/** Farbe [R, G, B, A], jeweils 0..255. */
export type RGBA = [number, number, number, number];

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  opacity: number; // 0..1
  blend: BlendMode;
  data: Uint8ClampedArray; // width * height * 4
}

export interface ClipboardData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface Bounds {
  x0: number;
  y0: number;
  x1: number; // exklusiv
  y1: number; // exklusiv
}

export interface ProjectLayerMeta {
  id: string;
  name: string;
  visible: boolean;
  opacity: number;
  blend: BlendMode;
  asset: string;
}

export interface ProjectContent {
  width: number;
  height: number;
  activeLayerId: string;
  layers: ProjectLayerMeta[];
}

export const PROJECT_EXT = 'neroedit';
export const MAX_DIMENSION = 8192;
export const MAX_PIXELS = 8192 * 8192;
