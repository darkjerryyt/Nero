import { uid } from '@nero/platform';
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
  type TableBlock,
  type TextBlock,
  type TrashedPage,
} from './types';

/* ------------------------------------------------------------------ */
/* Fabriken                                                            */
/* ------------------------------------------------------------------ */

export function createSection(name: string, parentId: string | null = null): Section {
  return { id: uid('sec'), name, parentId, pages: [] };
}

export function createPage(title = 'Neue Seite', background: BackgroundType = 'blank'): Page {
  const now = Date.now();
  return {
    id: uid('page'),
    title,
    background,
    width: PAGE_W,
    height: PAGE_H,
    blocks: [],
    strokes: [],
    tags: [],
    createdAt: now,
    updatedAt: now,
    parentId: null,
    favorite: false,
    deletedAt: null,
    versions: [],
  };
}

export function createNotebook(title: string): Notebook {
  const now = Date.now();
  const section = createSection('Allgemein');
  section.pages.push(createPage('Willkommen', 'lined'));
  return {
    id: uid('nb'),
    title,
    sections: [section],
    createdAt: now,
    updatedAt: now,
    favorite: false,
    deletedAt: null,
    trash: [],
    lock: null,
    flashcards: [],
  };
}

/* ------------------------------------------------------------------ */
/* Lebende Notizbücher und Papierkorb                                  */
/* ------------------------------------------------------------------ */

export function isNotebookLive(nb: Notebook): boolean {
  return !nb.deletedAt;
}

export function liveNotebooks(notebooks: Notebook[]): Notebook[] {
  return notebooks.filter((n) => !n.deletedAt);
}

export interface OrderedPage {
  page: Page;
  depth: number;
}

/** Seiten eines Abschnitts als Baum (Unterseiten über parentId, neueste Reihenfolge bleibt). */
export function orderedPages(section: Section): OrderedPage[] {
  const visible = section.pages.filter((p) => !p.deletedAt);
  const ids = new Set(visible.map((p) => p.id));
  const out: OrderedPage[] = [];
  const visit = (parentId: string | null, depth: number) => {
    for (const page of visible) {
      const p = page.parentId && ids.has(page.parentId) ? page.parentId : null;
      if (p !== parentId) continue;
      out.push({ page, depth });
      visit(page.id, depth + 1);
    }
  };
  visit(null, 0);
  return out;
}

/** Trägt eine Seite in den Papierkorb des Notizbuchs ein (entfernt sie aus dem Abschnitt). */
export function trashPageInNotebook(notebook: Notebook, pageId: string, now = Date.now()): TrashedPage | null {
  for (const section of notebook.sections) {
    const idx = section.pages.findIndex((p) => p.id === pageId);
    if (idx < 0) continue;
    const [page] = section.pages.splice(idx, 1);
    page.deletedAt = now;
    // Unterseiten verlieren ihren Elternbezug, damit sie nicht verwaist sind.
    for (const other of section.pages) {
      if (other.parentId === pageId) other.parentId = null;
    }
    const entry: TrashedPage = { page, sectionId: section.id, deletedAt: now };
    notebook.trash = [entry, ...(notebook.trash ?? [])];
    notebook.updatedAt = now;
    return entry;
  }
  return null;
}

/** Holt eine Seite aus dem Papierkorb zurück in ihren Abschnitt. */
export function restorePageInNotebook(notebook: Notebook, pageId: string, now = Date.now()): Page | null {
  const trash = notebook.trash ?? [];
  const idx = trash.findIndex((t) => t.page.id === pageId);
  if (idx < 0) return null;
  const [entry] = trash.splice(idx, 1);
  notebook.trash = trash;
  const page = entry.page;
  page.deletedAt = null;
  page.updatedAt = now;
  // Elternseite muss noch leben, sonst Seite an die Wurzel hängen.
  if (page.parentId && !notebook.sections.some((s) => s.pages.some((p) => p.id === page.parentId))) {
    page.parentId = null;
  }
  let section = notebook.sections.find((s) => s.id === entry.sectionId);
  if (!section) {
    section = notebook.sections[0] ?? createSection('Allgemein');
    if (!notebook.sections.length) notebook.sections.push(section);
  }
  section.pages.push(page);
  notebook.updatedAt = now;
  return page;
}

/* ------------------------------------------------------------------ */
/* Suchen / Navigieren                                                 */
/* ------------------------------------------------------------------ */

export interface PageLocation {
  notebook: Notebook;
  section: Section;
  page: Page;
}

export interface SectionLocation {
  notebook: Notebook;
  section: Section;
}

export function findPage(notebooks: Notebook[], pageId: string | null | undefined): PageLocation | null {
  if (!pageId) return null;
  for (const notebook of notebooks) {
    for (const section of notebook.sections) {
      for (const page of section.pages) {
        if (page.id === pageId) return { notebook, section, page };
      }
    }
  }
  return null;
}

export function findTrashedPage(
  notebooks: Notebook[],
  pageId: string | null | undefined,
): { notebook: Notebook; entry: TrashedPage } | null {
  if (!pageId) return null;
  for (const notebook of notebooks) {
    for (const entry of notebook.trash ?? []) {
      if (entry.page.id === pageId) return { notebook, entry };
    }
  }
  return null;
}

export function findSection(notebooks: Notebook[], sectionId: string | null | undefined): SectionLocation | null {
  if (!sectionId) return null;
  for (const notebook of notebooks) {
    for (const section of notebook.sections) {
      if (section.id === sectionId) return { notebook, section };
    }
  }
  return null;
}

export interface FlatSection {
  section: Section;
  depth: number;
}

/** Verschachtelte Abschnitte in Baumreihenfolge (Eltern vor Kindern). */
export function orderedSections(sections: Section[]): FlatSection[] {
  const ids = new Set(sections.map((s) => s.id));
  const out: FlatSection[] = [];
  const visit = (parentId: string | null, depth: number) => {
    for (const section of sections) {
      const p = section.parentId && ids.has(section.parentId) ? section.parentId : null;
      if (p !== parentId) continue;
      out.push({ section, depth });
      visit(section.id, depth + 1);
    }
  };
  visit(null, 0);
  return out;
}

export function descendantSectionIds(sections: Section[], sectionId: string): Set<string> {
  const result = new Set<string>([sectionId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const s of sections) {
      if (s.parentId && result.has(s.parentId) && !result.has(s.id)) {
        result.add(s.id);
        changed = true;
      }
    }
  }
  return result;
}

export function deleteSectionTree(notebook: Notebook, sectionId: string): void {
  const ids = descendantSectionIds(notebook.sections, sectionId);
  for (const id of ids) {
    const sec = notebook.sections.find((s) => s.id === id);
    for (const page of sec?.pages ?? []) {
      // Assets werden beim Aufräumen entfernt.
    }
  }
  notebook.sections = notebook.sections.filter((s) => !ids.has(s.id));
}

/** Verschiebt einen Abschnitt innerhalb seiner Geschwister. */
export function moveSectionAmongSiblings(notebook: Notebook, sectionId: string, dir: -1 | 1): boolean {
  const target = notebook.sections.find((s) => s.id === sectionId);
  if (!target) return false;
  const parent = target.parentId && notebook.sections.some((s) => s.id === target.parentId) ? target.parentId : null;
  const siblings = notebook.sections.filter(
    (s) => (s.parentId && notebook.sections.some((x) => x.id === s.parentId) ? s.parentId : null) === parent,
  );
  const idx = siblings.findIndex((s) => s.id === sectionId);
  const swapWith = siblings[idx + dir];
  if (!swapWith) return false;
  // In der ursprünglichen Reihenfolge die Positionen tauschen.
  const a = notebook.sections.indexOf(target);
  const b = notebook.sections.indexOf(swapWith);
  [notebook.sections[a], notebook.sections[b]] = [notebook.sections[b], notebook.sections[a]];
  return true;
}

export function movePageInSection(section: Section, pageId: string, dir: -1 | 1): boolean {
  const idx = section.pages.findIndex((p) => p.id === pageId);
  const swap = section.pages[idx + dir];
  if (idx < 0 || !swap) return false;
  [section.pages[idx], section.pages[idx + dir]] = [section.pages[idx + dir], section.pages[idx]];
  return true;
}

export function allPages(notebook: Notebook, includeDeleted = false): { section: Section; page: Page }[] {
  const out: { section: Section; page: Page }[] = [];
  for (const { section } of orderedSections(notebook.sections)) {
    for (const page of section.pages) {
      if (!includeDeleted && page.deletedAt) continue;
      out.push({ section, page });
    }
  }
  return out;
}

export function firstPageOfNotebook(notebook: Notebook): { section: Section; page: Page } | null {
  if (notebook.deletedAt) return null;
  const list = allPages(notebook);
  return list.length ? list[0] : null;
}

/* ------------------------------------------------------------------ */
/* Seiten kopieren / IDs erneuern                                      */
/* ------------------------------------------------------------------ */

export function newBlockId(type: Block['type']): string {
  return uid(type);
}

export function clonePageWithNewIds(page: Page, titleSuffix = ' (Kopie)'): Page {
  const now = Date.now();
  const clone: Page = JSON.parse(JSON.stringify(page));
  clone.id = uid('page');
  clone.title = `${page.title}${titleSuffix}`;
  clone.createdAt = now;
  clone.updatedAt = now;
  clone.deletedAt = null;
  clone.favorite = false;
  clone.versions = [];
  clone.blocks = clone.blocks.map((b) => {
    const nb = { ...b, id: uid(b.type) };
    if (nb.type === 'checklist') {
      nb.items = nb.items.map((it) => ({ ...it, id: uid('item') }));
    }
    return nb;
  });
  clone.strokes = clone.strokes.map((s) => ({ ...s, id: uid('stroke'), points: s.points.map((p) => ({ ...p })) }));
  return clone;
}

export function cloneBlockWithNewId(block: Block): Block {
  const clone: Block = JSON.parse(JSON.stringify(block));
  clone.id = uid(block.type);
  clone.x = Math.min(PAGE_W - 60, clone.x + 24);
  clone.y = Math.min(PAGE_H - 40, clone.y + 24);
  if (clone.type === 'checklist') {
    clone.items = clone.items.map((it) => ({ ...it, id: uid('item') }));
  }
  return clone;
}

/* ------------------------------------------------------------------ */
/* Assets sammeln                                                      */
/* ------------------------------------------------------------------ */

export function collectAssetIds(notebook: Notebook): Set<string> {
  const ids = new Set<string>();
  const addPage = (page: Page) => {
    for (const block of page.blocks) {
      if (block.type === 'image' || block.type === 'attachment') ids.add(block.assetId);
    }
    for (const version of page.versions ?? []) {
      for (const block of version.blocks) {
        if (block.type === 'image' || block.type === 'attachment') ids.add(block.assetId);
      }
    }
  };
  // Auch Papierkorb-Seiten und ältere Versionen behalten ihre Anhänge, bis sie endgültig gelöscht sind.
  for (const { page } of allPages(notebook, true)) addPage(page);
  for (const entry of notebook.trash ?? []) addPage(entry.page);
  return ids;
}

export function collectNotebooksAssetIds(notebooks: Notebook[]): Set<string> {
  const ids = new Set<string>();
  for (const nb of notebooks) {
    for (const id of collectAssetIds(nb)) ids.add(id);
  }
  return ids;
}

/* ------------------------------------------------------------------ */
/* Block-Fabriken                                                      */
/* ------------------------------------------------------------------ */

export function makeTextBlock(x: number, y: number, html = '', w = 420, h = 140): TextBlock {
  return { id: newBlockId('text'), type: 'text', x, y, w, h, html };
}

export function makeChecklistBlock(
  x: number,
  y: number,
  title = 'Aufgaben',
  items: string[] = ['', '', ''],
  w = 360,
  h = 200,
): ChecklistBlock {
  return {
    id: newBlockId('checklist'),
    type: 'checklist',
    x,
    y,
    w,
    h,
    title,
    items: items.map((text) => ({ id: uid('item'), text, done: false })),
  };
}

export function makeTableBlock(
  x: number,
  y: number,
  rows = 3,
  cols = 3,
  header: string[] = [],
  w = 460,
  h = 180,
): TableBlock {
  const grid: string[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: string[] = [];
    for (let c = 0; c < cols; c++) row.push(r === 0 ? header[c] ?? '' : '');
    grid.push(row);
  }
  return { id: newBlockId('table'), type: 'table', x, y, w, h, rows: grid };
}

export function makeLinkBlock(x: number, y: number, targetPageId?: string): LinkBlock {
  return {
    id: newBlockId('link'),
    type: 'link',
    x,
    y,
    w: 320,
    h: 112,
    label: 'Link',
    targetPageId,
    url: '',
  };
}

export function makeAttachmentBlock(
  x: number,
  y: number,
  asset: { id: string; name: string; mime: string; size: number },
): Block {
  return {
    id: newBlockId('attachment'),
    type: 'attachment',
    x,
    y,
    w: 360,
    h: 84,
    assetId: asset.id,
    name: asset.name,
    mime: asset.mime,
    size: asset.size,
  };
}

export function newChecklistItem(text = ''): ChecklistItem {
  return { id: uid('item'), text, done: false };
}

export function pageStats(page: Page): { blocks: number; strokes: number; words: number } {
  let words = 0;
  for (const b of page.blocks) {
    let text = '';
    if (b.type === 'text') text = b.html.replace(/<[^>]*>/g, ' ');
    else if (b.type === 'checklist') text = [b.title ?? '', ...b.items.map((i) => i.text)].join(' ');
    else if (b.type === 'table') text = b.rows.flat().join(' ');
    else if (b.type === 'link') text = b.label;
    else if (b.type === 'attachment') text = b.name;
    words += text.split(/\s+/).filter(Boolean).length;
  }
  return { blocks: page.blocks.length, strokes: page.strokes.length, words };
}

export type { Stroke };
