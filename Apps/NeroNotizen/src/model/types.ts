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

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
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

export interface Stroke {
  id: string;
  tool: 'pen' | 'highlighter';
  color: string;
  width: number;
  points: StrokePoint[];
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
}

export interface Section {
  id: string;
  name: string;
  parentId: string | null;
  pages: Page[];
}

export interface Notebook {
  id: string;
  title: string;
  sections: Section[];
  createdAt: number;
  updatedAt: number;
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
