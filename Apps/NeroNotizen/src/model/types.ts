export const PAGE_W = 820;
export const PAGE_H = 1160;

export type BackgroundType = 'blank' | 'lined' | 'grid' | 'dots';

export type BlockType = 'text' | 'image' | 'table' | 'checklist' | 'attachment' | 'link';

export interface BlockBase {
  id: string;
  /** Logische Position innerhalb der Seite (0..PAGE_W, 0..PAGE_H). */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TextBlock extends BlockBase {
  type: 'text';
  html: string;
}

export interface ImageBlock extends BlockBase {
  type: 'image';
  assetId: string;
  alt?: string;
}

export interface TableBlock extends BlockBase {
  type: 'table';
  rows: string[][];
}

export type TaskPriority = 'low' | 'medium' | 'high';

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
  /** Priorität (Standard: mittel). */
  priority?: TaskPriority;
  /** Fälligkeit (Zeitstempel in ms, bei Datumswahl bis Tagesende). */
  dueAt?: number | null;
  /** Erinnerungszeitpunkt (Zeitstempel in ms). */
  reminderAt?: number | null;
  /** Zeitpunkt, zu dem die aktuelle Erinnerung bereits gemeldet wurde. */
  reminderNotifiedAt?: number | null;
}

export interface ChecklistBlock extends BlockBase {
  type: 'checklist';
  title?: string;
  items: ChecklistItem[];
}

export interface AttachmentBlock extends BlockBase {
  type: 'attachment';
  assetId: string;
  name: string;
  mime: string;
  size: number;
}

export interface LinkBlock extends BlockBase {
  type: 'link';
  label: string;
  targetPageId?: string;
  url?: string;
}

export type Block = TextBlock | ImageBlock | TableBlock | ChecklistBlock | AttachmentBlock | LinkBlock;

export interface StrokePoint {
  x: number;
  y: number;
}

export type ShapeKind = 'line' | 'arrow' | 'rect' | 'ellipse';

export interface Stroke {
  id: string;
  tool: 'pen' | 'highlighter' | 'shape';
  color: string;
  width: number;
  points: StrokePoint[];
  /** Nur bei tool === 'shape': Form der Zeichnung. */
  shape?: ShapeKind;
}

export interface PageVersion {
  id: string;
  savedAt: number;
  label?: string;
  title: string;
  background: BackgroundType;
  blocks: Block[];
  strokes: Stroke[];
}

export interface Page {
  id: string;
  title: string;
  background: BackgroundType;
  width: number;
  height: number;
  blocks: Block[];
  strokes: Stroke[];
  tags: string[];
  createdAt: number;
  updatedAt: number;
  /** Übergeordnete Seite (Unterseite), falls vorhanden. */
  parentId?: string | null;
  favorite?: boolean;
  /** Gesetzt, solange die Seite im Papierkorb liegt. */
  deletedAt?: number | null;
  /** Lokaler Versionsverlauf (neueste zuerst, begrenzt). */
  versions?: PageVersion[];
}

export interface Section {
  id: string;
  name: string;
  parentId: string | null;
  pages: Page[];
}

export interface Flashcard {
  id: string;
  front: string;
  back: string;
  /** Leitner-Fach 1 (neu/schwer) bis 5 (sicher). */
  box: 1 | 2 | 3 | 4 | 5;
  createdAt: number;
  lastReviewedAt?: number | null;
  correctCount?: number;
  wrongCount?: number;
  sourcePageId?: string;
}

export interface NotebookLock {
  /** Verschlüsselte Prüfzeichenkette zur Passwortprüfung (nie das Passwort selbst). */
  verifier: string;
}

export interface TrashedPage {
  page: Page;
  sectionId: string;
  deletedAt: number;
}

export interface Notebook {
  id: string;
  title: string;
  sections: Section[];
  createdAt: number;
  updatedAt: number;
  favorite?: boolean;
  /** Gesetzt, solange das Notizbuch im Papierkorb liegt. */
  deletedAt?: number | null;
  /** Seiten im Papierkorb (nicht mehr in den Abschnitten). */
  trash?: TrashedPage[];
  /** Optionale Sitzungssperre (Passwortprüfung). */
  lock?: NotebookLock | null;
  /** Lernkarten-Deck des Notizbuchs. */
  flashcards?: Flashcard[];
}

export interface CustomTemplate {
  id: string;
  name: string;
  description?: string;
  background: BackgroundType;
  blocks: Block[];
  strokes: Stroke[];
  createdAt: number;
}

export interface AssetMeta {
  id: string;
  name: string;
  mime: string;
  size: number;
}

export function isImageBlock(b: Block): b is ImageBlock {
  return b.type === 'image';
}

export function isTextBlock(b: Block): b is TextBlock {
  return b.type === 'text';
}
