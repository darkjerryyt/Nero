import { packNeroFile, unpackNeroFile, uid } from '@nero/platform';
import { getAsset, getAssetBytes } from './assets';
import { collectAssetIds } from './notebook';
import {
  PAGE_H,
  PAGE_W,
  type BackgroundType,
  type Block,
  type ChecklistBlock,
  type ChecklistItem,
  type LinkBlock,
  type Notebook,
  type Page,
  type Section,
  type Stroke,
} from './types';

export interface ParsedNotebook {
  notebook: Notebook;
  assets: { id: string; name: string; mime: string; bytes: Uint8Array }[];
}

interface StoredAssetMeta {
  name: string;
  mime: string;
}

interface StoredContent {
  notebook: Notebook;
  assetMeta?: Record<string, StoredAssetMeta>;
}

const BACKGROUNDS: BackgroundType[] = ['blank', 'lined', 'grid', 'dots'];

/* ------------------------------------------------------------------ */
/* Speichern                                                           */
/* ------------------------------------------------------------------ */

export function serializeNotebook(notebook: Notebook): Uint8Array {
  const used = collectAssetIds(notebook);
  const files: Record<string, Uint8Array> = {};
  const assetMeta: Record<string, StoredAssetMeta> = {};
  for (const id of used) {
    const bytes = getAssetBytes(id);
    const meta = getAsset(id);
    if (!bytes) continue;
    files[id] = bytes;
    assetMeta[id] = { name: meta?.name ?? id, mime: meta?.mime ?? 'application/octet-stream' };
  }
  const content: StoredContent = { notebook, assetMeta };
  return packNeroFile({ app: 'neronotizen', kind: 'notebook', version: 1 }, content, files);
}

/* ------------------------------------------------------------------ */
/* Laden (mit Normalisierung fehlerhafter/kaputter Dateien)            */
/* ------------------------------------------------------------------ */

function asString(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}

function asNumber(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function normalizeStroke(raw: any): Stroke | null {
  if (!raw || typeof raw !== 'object') return null;
  const points = Array.isArray(raw.points)
    ? raw.points
        .filter((p: any) => p && Number.isFinite(p.x) && Number.isFinite(p.y))
        .map((p: any) => ({ x: p.x, y: p.y }))
    : [];
  if (!points.length) return null;
  return {
    id: asString(raw.id, uid('stroke')),
    tool: raw.tool === 'highlighter' ? 'highlighter' : 'pen',
    color: asString(raw.color, '#00FF00'),
    width: Math.max(1, asNumber(raw.width, 3)),
    points,
  };
}

function normalizeBlock(raw: any): Block | null {
  if (!raw || typeof raw !== 'object') return null;
  const base = {
    id: asString(raw.id, uid(asString(raw.type, 'block'))),
    x: Math.max(0, Math.min(PAGE_W - 40, asNumber(raw.x, 40))),
    y: Math.max(0, Math.min(PAGE_H - 40, asNumber(raw.y, 40))),
    w: Math.max(40, asNumber(raw.w, 300)),
    h: Math.max(24, asNumber(raw.h, 120)),
  };
  switch (raw.type) {
    case 'text':
      return { ...base, type: 'text', html: asString(raw.html, '') };
    case 'image':
      if (!raw.assetId) return null;
      return { ...base, type: 'image', assetId: asString(raw.assetId), alt: asString(raw.alt, '') };
    case 'table': {
      const rows: string[][] = Array.isArray(raw.rows)
        ? raw.rows.map((r: any) => (Array.isArray(r) ? r.map((c: any) => String(c ?? '')) : []))
        : [];
      if (!rows.length) rows.push(['', '', ''], ['', '', ''], ['', '', '']);
      return { ...base, type: 'table', rows };
    }
    case 'checklist': {
      const items: ChecklistItem[] = Array.isArray(raw.items)
        ? raw.items.map((it: any) => ({
            id: asString(it?.id, uid('item')),
            text: asString(it?.text, ''),
            done: !!it?.done,
          }))
        : [];
      const block: ChecklistBlock = {
        ...base,
        type: 'checklist',
        title: asString(raw.title, ''),
        items,
      };
      return block;
    }
    case 'attachment':
      if (!raw.assetId) return null;
      return {
        ...base,
        type: 'attachment',
        assetId: asString(raw.assetId),
        name: asString(raw.name, 'Anhang'),
        mime: asString(raw.mime, 'application/octet-stream'),
        size: asNumber(raw.size, 0),
      };
    case 'link': {
      const block: LinkBlock = {
        ...base,
        type: 'link',
        label: asString(raw.label, 'Link'),
        targetPageId: raw.targetPageId ? asString(raw.targetPageId) : undefined,
        url: raw.url ? asString(raw.url) : undefined,
      };
      return block;
    }
    default:
      return null;
  }
}

function normalizePage(raw: any): Page | null {
  if (!raw || typeof raw !== 'object') return null;
  const now = Date.now();
  return {
    id: asString(raw.id, uid('page')),
    title: asString(raw.title, 'Seite'),
    background: BACKGROUNDS.includes(raw.background) ? raw.background : 'blank',
    width: PAGE_W,
    height: PAGE_H,
    blocks: Array.isArray(raw.blocks)
      ? (raw.blocks.map(normalizeBlock).filter(Boolean) as Block[])
      : [],
    strokes: Array.isArray(raw.strokes)
      ? (raw.strokes.map(normalizeStroke).filter(Boolean) as Stroke[])
      : [],
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t: any) => typeof t === 'string' && t.trim()).map((t: string) => t.trim()) : [],
    createdAt: asNumber(raw.createdAt, now),
    updatedAt: asNumber(raw.updatedAt, now),
  };
}

function normalizeSection(raw: any): Section | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    id: asString(raw.id, uid('sec')),
    name: asString(raw.name, 'Abschnitt'),
    parentId: raw.parentId ? asString(raw.parentId) : null,
    pages: Array.isArray(raw.pages)
      ? (raw.pages.map(normalizePage).filter(Boolean) as Page[])
      : [],
  };
}

function normalizeNotebook(raw: any): Notebook {
  if (!raw || typeof raw !== 'object') throw new Error('Notizbuchdaten fehlen');
  if (!Array.isArray(raw.sections)) throw new Error('Abschnitte fehlen');
  const sections = raw.sections.map(normalizeSection).filter(Boolean) as Section[];
  if (!sections.length) {
    const now = Date.now();
    sections.push({ id: uid('sec'), name: 'Allgemein', parentId: null, pages: [] });
    void now;
  }
  // Verwaiste parentIds auf null setzen
  const ids = new Set(sections.map((s) => s.id));
  for (const s of sections) {
    if (s.parentId && !ids.has(s.parentId)) s.parentId = null;
    if (s.parentId === s.id) s.parentId = null;
  }
  const now = Date.now();
  return {
    id: asString(raw.id, uid('nb')),
    title: asString(raw.title, 'Notizbuch'),
    sections,
    createdAt: asNumber(raw.createdAt, now),
    updatedAt: asNumber(raw.updatedAt, now),
  };
}

export function parseNotebookBytes(data: Uint8Array): ParsedNotebook {
  if (!data || data.length < 4) throw new Error('Datei ist leer oder beschädigt');
  let unpacked;
  try {
    unpacked = unpackNeroFile(data);
  } catch {
    throw new Error('Ungültige Notizbuchdatei (kein Nero-Container)');
  }
  if (unpacked.header.app !== 'neronotizen') {
    throw new Error(`Falsche Dateiart: erwartet NeroNotizen, gefunden ${unpacked.header.app}`);
  }
  if (unpacked.header.kind !== 'notebook') {
    throw new Error('Ungültiger Dateiinhalt: kein Notizbuch');
  }
  const content = unpacked.content as Partial<StoredContent> | null;
  if (!content || typeof content !== 'object' || !content.notebook) {
    throw new Error('Ungültiger Dateiinhalt: Notizbuch fehlt');
  }
  const notebook = normalizeNotebook(content.notebook);
  const meta = content.assetMeta ?? {};
  const assets: ParsedNotebook['assets'] = [];
  for (const [id, bytes] of Object.entries(unpacked.assets)) {
    const m = meta[id];
    assets.push({
      id,
      name: m?.name ?? id,
      mime: m?.mime ?? 'application/octet-stream',
      bytes,
    });
  }
  return { notebook, assets };
}
