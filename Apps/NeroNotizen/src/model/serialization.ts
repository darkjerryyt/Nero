import { packNeroFile, unpackNeroFile, uid } from '@nero/platform';
import { getAsset, getAssetBytes } from './assets';
import { normalizeFlashcard } from './flashcards';
import { collectAssetIds } from './notebook';
import {
  PAGE_H,
  PAGE_W,
  type BackgroundType,
  type Block,
  type ChecklistBlock,
  type ChecklistItem,
  type CustomTemplate,
  type Flashcard,
  type LinkBlock,
  type Notebook,
  type NotebookLock,
  type Page,
  type PageVersion,
  type Section,
  type ShapeKind,
  type Stroke,
  type TaskPriority,
  type TrashedPage,
} from './types';

export interface ParsedNotebook {
  notebook: Notebook;
  assets: { id: string; name: string; mime: string; bytes: Uint8Array }[];
  customTemplates?: CustomTemplate[];
}

interface StoredAssetMeta {
  name: string;
  mime: string;
}

interface StoredContent {
  notebook: Notebook;
  assetMeta?: Record<string, StoredAssetMeta>;
  customTemplates?: CustomTemplate[];
}

const BACKGROUNDS: BackgroundType[] = ['blank', 'lined', 'grid', 'dots'];
const SHAPES: ShapeKind[] = ['line', 'arrow', 'rect', 'ellipse'];
const PRIORITIES: TaskPriority[] = ['low', 'medium', 'high'];

/* ------------------------------------------------------------------ */
/* Speichern                                                           */
/* ------------------------------------------------------------------ */
export function serializeNotebook(notebook: Notebook, customTemplates?: CustomTemplate[]): Uint8Array {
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
  if (customTemplates && customTemplates.length) content.customTemplates = customTemplates;
  return packNeroFile({ app: 'neronotizen', kind: 'notebook', version: 2 }, content, files);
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

function asOptionalTimestamp(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

function normalizeStroke(raw: any): Stroke | null {
  if (!raw || typeof raw !== 'object') return null;
  const points = Array.isArray(raw.points)
    ? raw.points
        .filter((p: any) => p && Number.isFinite(p.x) && Number.isFinite(p.y))
        .map((p: any) => ({ x: p.x, y: p.y }))
    : [];
  const tool: Stroke['tool'] = raw.tool === 'highlighter' ? 'highlighter' : raw.tool === 'shape' ? 'shape' : 'pen';
  if (tool === 'shape') {
    if (points.length < 2) return null;
    const shape: ShapeKind = SHAPES.includes(raw.shape) ? raw.shape : 'line';
    const a = points[0];
    const b = points[points.length - 1];
    return {
      id: asString(raw.id, uid('stroke')),
      tool,
      shape,
      color: asString(raw.color, '#00FF00'),
      width: Math.max(1, asNumber(raw.width, 3)),
      points: [a, b],
    };
  }
  if (!points.length) return null;
  return {
    id: asString(raw.id, uid('stroke')),
    tool,
    color: asString(raw.color, '#00FF00'),
    width: Math.max(1, asNumber(raw.width, 3)),
    points,
  };
}

function normalizeStrokes(raw: unknown): Stroke[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeStroke).filter(Boolean) as Stroke[];
}

function normalizeChecklistItem(raw: any): ChecklistItem {
  const item: ChecklistItem = {
    id: asString(raw?.id, uid('item')),
    text: asString(raw?.text, ''),
    done: !!raw?.done,
  };
  if (PRIORITIES.includes(raw?.priority)) item.priority = raw.priority;
  const due = asOptionalTimestamp(raw?.dueAt);
  if (due) item.dueAt = due;
  const reminder = asOptionalTimestamp(raw?.reminderAt);
  if (reminder) item.reminderAt = reminder;
  const notified = asOptionalTimestamp(raw?.reminderNotifiedAt);
  if (notified) item.reminderNotifiedAt = notified;
  return item;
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
      const items: ChecklistItem[] = Array.isArray(raw.items) ? raw.items.map(normalizeChecklistItem) : [];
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

function normalizeBlocks(raw: unknown): Block[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(normalizeBlock).filter(Boolean) as Block[];
}

function normalizePageVersion(raw: any): PageVersion | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    id: asString(raw.id, uid('ver')),
    savedAt: asNumber(raw.savedAt, Date.now()),
    label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim().slice(0, 80) : undefined,
    title: asString(raw.title, 'Seite'),
    background: BACKGROUNDS.includes(raw.background) ? raw.background : 'blank',
    blocks: normalizeBlocks(raw.blocks),
    strokes: normalizeStrokes(raw.strokes),
  };
}

function normalizePage(raw: any): Page | null {
  if (!raw || typeof raw !== 'object') return null;
  const now = Date.now();
  const versions = Array.isArray(raw.versions)
    ? (raw.versions.map(normalizePageVersion).filter(Boolean) as PageVersion[]).slice(0, 20)
    : [];
  return {
    id: asString(raw.id, uid('page')),
    title: asString(raw.title, 'Seite'),
    background: BACKGROUNDS.includes(raw.background) ? raw.background : 'blank',
    width: PAGE_W,
    height: PAGE_H,
    blocks: normalizeBlocks(raw.blocks),
    strokes: normalizeStrokes(raw.strokes),
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t: any) => typeof t === 'string' && t.trim()).map((t: string) => t.trim()) : [],
    createdAt: asNumber(raw.createdAt, now),
    updatedAt: asNumber(raw.updatedAt, now),
    parentId: typeof raw.parentId === 'string' && raw.parentId ? raw.parentId : null,
    favorite: !!raw.favorite,
    deletedAt: asOptionalTimestamp(raw.deletedAt),
    versions,
  };
}

function normalizeSection(raw: any): Section | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    id: asString(raw.id, uid('sec')),
    name: asString(raw.name, 'Abschnitt'),
    parentId: raw.parentId ? asString(raw.parentId) : null,
    pages: Array.isArray(raw.pages) ? (raw.pages.map(normalizePage).filter(Boolean) as Page[]) : [],
  };
}

function normalizeLock(raw: any): NotebookLock | null {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.verifier !== 'string' || raw.verifier.length < 16) return null;
  return { verifier: raw.verifier };
}

function normalizeTrash(raw: any): TrashedPage[] {
  if (!Array.isArray(raw)) return [];
  const out: TrashedPage[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const page = normalizePage(entry.page);
    if (!page) continue;
    const deletedAt = asNumber(entry.deletedAt, page.deletedAt ?? Date.now());
    page.deletedAt = deletedAt;
    out.push({ page, sectionId: asString(entry.sectionId, ''), deletedAt });
  }
  return out;
}

function normalizeNotebook(raw: any): Notebook {
  if (!raw || typeof raw !== 'object') throw new Error('Notizbuchdaten fehlen');
  if (!Array.isArray(raw.sections)) throw new Error('Abschnitte fehlen');
  const sections = raw.sections.map(normalizeSection).filter(Boolean) as Section[];
  if (!sections.length) {
    sections.push({ id: uid('sec'), name: 'Allgemein', parentId: null, pages: [] });
  }
  // Verwaiste parentIds auf null setzen
  const ids = new Set(sections.map((s) => s.id));
  for (const s of sections) {
    if (s.parentId && !ids.has(s.parentId)) s.parentId = null;
    if (s.parentId === s.id) s.parentId = null;
    // Verwaiste Seiten-Elternbezüge korrigieren
    const pageIds = new Set(s.pages.map((p) => p.id));
    for (const p of s.pages) {
      if (p.parentId && (p.parentId === p.id || !pageIds.has(p.parentId))) p.parentId = null;
    }
  }
  const now = Date.now();
  const flashcards = Array.isArray(raw.flashcards)
    ? (raw.flashcards.map(normalizeFlashcard).filter(Boolean) as Flashcard[])
    : [];
  return {
    id: asString(raw.id, uid('nb')),
    title: asString(raw.title, 'Notizbuch'),
    sections,
    createdAt: asNumber(raw.createdAt, now),
    updatedAt: asNumber(raw.updatedAt, now),
    favorite: !!raw.favorite,
    deletedAt: asOptionalTimestamp(raw.deletedAt),
    trash: normalizeTrash(raw.trash),
    lock: normalizeLock(raw.lock),
    flashcards,
  };
}

export function normalizeCustomTemplates(raw: unknown): CustomTemplate[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomTemplate[] = [];
  for (const tpl of raw) {
    if (!tpl || typeof tpl !== 'object') continue;
    const name = asString((tpl as any).name, '').trim().slice(0, 60);
    if (!name) continue;
    out.push({
      id: asString((tpl as any).id, uid('tpl')),
      name,
      description: asString((tpl as any).description, '').trim().slice(0, 120) || undefined,
      background: BACKGROUNDS.includes((tpl as any).background) ? (tpl as any).background : 'blank',
      blocks: normalizeBlocks((tpl as any).blocks),
      strokes: normalizeStrokes((tpl as any).strokes),
      createdAt: asNumber((tpl as any).createdAt, Date.now()),
    });
  }
  return out;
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
  const parsed: ParsedNotebook = { notebook, assets };
  const templates = normalizeCustomTemplates(content.customTemplates);
  if (templates.length) parsed.customTemplates = templates;
  return parsed;
}
