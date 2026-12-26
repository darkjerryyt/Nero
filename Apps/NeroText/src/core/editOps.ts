import { uid } from '@nero/platform';
import type { CommentItem } from './model';

/* ------------------------------------------------------------------ */
/* Kommentare                                                          */
/* ------------------------------------------------------------------ */

export function createComment(author: string, text: string, quote?: string): CommentItem {
  return {
    id: uid('kommentar'),
    author: author?.trim() || 'Unbekannt',
    text: text.trim(),
    createdAt: Date.now(),
    resolved: false,
    quote,
  };
}

/** Umschließt die aktuelle Auswahl mit einer Kommentarmarkierung. */
export function wrapSelectionWithComment(root: HTMLElement, commentId: string): boolean {
  const doc = root.ownerDocument;
  const sel = doc.defaultView?.getSelection();
  if (!sel || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  if (range.collapsed) return false;
  if (!root.contains(range.commonAncestorContainer)) return false;
  try {
    const span = doc.createElement('span');
    span.className = 'nero-comment';
    span.setAttribute('data-comment-id', commentId);
    span.appendChild(range.extractContents());
    range.insertNode(span);
    sel.removeAllRanges();
    const r2 = doc.createRange();
    r2.selectNodeContents(span);
    sel.addRange(r2);
    return true;
  } catch {
    return false;
  }
}

export function getCommentMarks(root: ParentNode, commentId: string): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(`span[data-comment-id="${cssEscape(commentId)}"]`));
}

/** Entfernt die Markierung, behält den Text. */
export function unwrapCommentMarks(root: ParentNode, commentId: string): void {
  for (const mark of getCommentMarks(root, commentId)) {
    const parent = mark.parentNode;
    if (!parent) continue;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    parent.removeChild(mark);
    parent.normalize();
  }
}

export function cssEscape(value: string): string {
  return String(value).replace(/["\\]/g, '\\$&');
}

/* ------------------------------------------------------------------ */
/* Formatierung: Blöcke und Inline-Stile                               */
/* ------------------------------------------------------------------ */

const BLOCK_SELECTOR = 'p,div,h1,h2,h3,h4,h5,h6,li,blockquote,pre';

/** Liefert die Blockelemente, die die aktuelle Auswahl berühren. */
export function selectedBlocks(root: HTMLElement): HTMLElement[] {
  const doc = root.ownerDocument;
  const sel = doc.defaultView?.getSelection();
  if (!sel || sel.rangeCount === 0) return [];
  const range = sel.getRangeAt(0);
  if (!root.contains(range.commonAncestorContainer)) return [];
  const all = Array.from(root.querySelectorAll<HTMLElement>(BLOCK_SELECTOR)).filter(
    (el) => !el.closest('.nero-toc'),
  );
  const hit = all.filter((el) => {
    try {
      return range.intersectsNode(el);
    } catch {
      return false;
    }
  });
  if (hit.length) return hit;
  // Fallback: nächster Block des Ankers
  let node: Node | null = range.startContainer;
  while (node && node !== root) {
    if (node.nodeType === 1 && (node as HTMLElement).matches(BLOCK_SELECTOR)) return [node as HTMLElement];
    node = node.parentNode;
  }
  return [];
}

export function applyBlockStyle(root: HTMLElement, prop: string, value: string): void {
  for (const block of selectedBlocks(root)) {
    (block.style as unknown as Record<string, string>)[prop] = value;
  }
}

/** Setzt einen Inline-Stil auf die Auswahl (fett/kursiv usw. via execCommand, Rest per span). */
export function applyInlineStyle(root: HTMLElement, prop: string, value: string): boolean {
  const doc = root.ownerDocument;
  const sel = doc.defaultView?.getSelection();
  if (!sel || sel.rangeCount === 0) return false;
  const range = sel.getRangeAt(0);
  if (range.collapsed) return false;
  if (!root.contains(range.commonAncestorContainer)) return false;
  try {
    // Bereits vorhandene Spans mit dieser Eigenschaft aktualisieren
    const existing = selectedBlocks(root).flatMap((b) =>
      Array.from(b.querySelectorAll<HTMLElement>('[style]')).filter((el) => (el as HTMLElement).style.getPropertyValue(prop)),
    );
    if (existing.length && range.collapsed) {
      for (const el of existing) el.style.setProperty(prop, value);
      return true;
    }
    const span = doc.createElement('span');
    span.style.setProperty(prop, value);
    span.appendChild(range.extractContents());
    range.insertNode(span);
    sel.removeAllRanges();
    const r2 = doc.createRange();
    r2.selectNodeContents(span);
    sel.addRange(r2);
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Tabellen                                                            */
/* ------------------------------------------------------------------ */

export function createTableHtml(rows: number, cols: number): string {
  const r = Math.max(1, Math.min(200, rows));
  const c = Math.max(1, Math.min(30, cols));
  let html = '<table class="nero-table"><tbody>';
  for (let i = 0; i < r; i++) {
    html += '<tr>';
    for (let j = 0; j < c; j++) {
      html += '<td><br></td>';
    }
    html += '</tr>';
  }
  html += '</tbody></table><p><br></p>';
  return html;
}

export function findTableInSelection(root: HTMLElement): HTMLTableElement | null {
  const doc = root.ownerDocument;
  const sel = doc.defaultView?.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  let node: Node | null = sel.getRangeAt(0).startContainer;
  while (node && node !== root) {
    if (node.nodeType === 1 && (node as HTMLElement).tagName === 'TABLE') return node as HTMLTableElement;
    node = node.parentNode;
  }
  return null;
}

export function currentTableCell(root: HTMLElement): HTMLTableCellElement | null {
  const doc = root.ownerDocument;
  const sel = doc.defaultView?.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  let node: Node | null = sel.getRangeAt(0).startContainer;
  while (node && node !== root) {
    if (node.nodeType === 1 && /^(TD|TH)$/.test((node as HTMLElement).tagName)) return node as HTMLTableCellElement;
    node = node.parentNode;
  }
  return null;
}

export function addTableRow(table: HTMLTableElement, cell: HTMLTableCellElement, after: boolean): void {
  const tr = cell.parentElement as HTMLTableRowElement | null;
  if (!tr) return;
  const doc = table.ownerDocument;
  const cols = Math.max(1, tr.cells.length);
  const newRow = doc.createElement('tr');
  for (let i = 0; i < cols; i++) {
    const td = doc.createElement('td');
    td.innerHTML = '<br>';
    newRow.appendChild(td);
  }
  if (after) tr.after(newRow);
  else tr.before(newRow);
}

export function addTableColumn(table: HTMLTableElement, cell: HTMLTableCellElement, after: boolean): void {
  const index = cell.cellIndex;
  for (const row of Array.from(table.rows)) {
    const ref = row.cells[Math.min(index, row.cells.length - 1)];
    if (!ref) continue;
    const td = table.ownerDocument.createElement(ref.tagName === 'TH' ? 'th' : 'td');
    td.innerHTML = '<br>';
    if (after) ref.after(td);
    else ref.before(td);
  }
}

export function deleteTableRow(table: HTMLTableElement, cell: HTMLTableCellElement): void {
  const tr = cell.parentElement as HTMLTableRowElement | null;
  if (!tr) return;
  if (table.rows.length <= 1) {
    table.remove();
    return;
  }
  tr.remove();
}

export function deleteTableColumn(table: HTMLTableElement, cell: HTMLTableCellElement): void {
  const index = cell.cellIndex;
  if (Math.max(0, ...Array.from(table.rows).map((r) => r.cells.length)) <= 1) {
    table.remove();
    return;
  }
  for (const row of Array.from(table.rows)) {
    if (row.cells[index]) row.cells[index].remove();
  }
}

/* ------------------------------------------------------------------ */
/* Inhaltsverzeichnis                                                  */
/* ------------------------------------------------------------------ */

export const TOC_ATTR = 'data-nero-toc';

export function insertTocBlock(html: string): string {
  const hasToc = /data-nero-toc="1"/.test(html);
  if (hasToc) return html;
  return `${html}<div class="nero-toc" ${TOC_ATTR}="1" contenteditable="false"><div class="nero-toc-title">Inhaltsverzeichnis</div><div class="nero-toc-entries"></div></div><p><br></p>`;
}

export interface TocEntry {
  level: number;
  text: string;
  page: number;
}

export function extractHeadings(html: string): { level: number; text: string; id: string }[] {
  const doc = new DOMParser().parseFromString(`<div id="toc-root">${html}</div>`, 'text/html');
  const root = doc.getElementById('toc-root');
  if (!root) return [];
  const out: { level: number; text: string; id: string }[] = [];
  let i = 0;
  for (const el of Array.from(root.querySelectorAll('h1,h2,h3'))) {
    if (el.closest(`[${TOC_ATTR}]`)) continue;
    const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    let id = el.getAttribute('data-heading-id');
    if (!id) {
      id = `nero-h-${++i}`;
      el.setAttribute('data-heading-id', id);
    }
    out.push({ level: Number(el.tagName[1]), text, id });
  }
  return out;
}

export function buildTocHtml(entries: TocEntry[]): string {
  const rows = entries
    .map(
      (e) =>
        `<div class="toc-item toc-level-${Math.min(3, Math.max(1, e.level))}"><span class="toc-text">${escapeToc(e.text)}</span><span class="toc-dots"></span><span class="toc-page">${e.page}</span></div>`,
    )
    .join('');
  return `<div class="nero-toc-title">Inhaltsverzeichnis</div><div class="nero-toc-entries">${
    rows || '<div class="toc-empty">Keine Überschriften gefunden. Fügen Sie Überschriften (H1–H3) ein.</div>'
  }</div>`;
}

function escapeToc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Aktualisiert ein vorhandenes Inhaltsverzeichnis im HTML. */
export function updateTocInHtml(html: string, entries: TocEntry[]): { html: string; changed: boolean } {
  const doc = new DOMParser().parseFromString(`<div id="toc-root">${html}</div>`, 'text/html');
  const root = doc.getElementById('toc-root');
  if (!root) return { html, changed: false };
  const toc = root.querySelector<HTMLElement>(`[${TOC_ATTR}]`);
  if (!toc) return { html, changed: false };
  toc.innerHTML = buildTocHtml(entries);
  // Überschriften-IDs für spätere Zuordnung setzen
  const headings = extractHeadings(root.innerHTML);
  void headings;
  return { html: root.innerHTML, changed: true };
}

/** Liefert Seitenzahlen je Überschrift anhand der paginierten Blöcke (grob, textbasiert). */
export function headingPagesFromPages(pages: string[][]): { level: number; text: string; page: number }[] {
  const out: { level: number; text: string; page: number }[] = [];
  pages.forEach((blocks, pageIndex) => {
    for (const block of blocks) {
      const m = /<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/i.exec(block);
      if (!m) continue;
      const text = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (text) out.push({ level: Number(m[1]), text, page: pageIndex + 1 });
    }
  });
  return out;
}
