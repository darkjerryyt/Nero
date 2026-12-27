import { orderedSections } from './notebook';
import type { Notebook, Page } from './types';

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
  '&auml;': 'ä',
  '&ouml;': 'ö',
  '&uuml;': 'ü',
  '&Auml;': 'Ä',
  '&Ouml;': 'Ö',
  '&Uuml;': 'Ü',
  '&szlig;': 'ß',
};

export function htmlToText(html: string): string {
  return (html || '')
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote)>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-zA-Z#0-9]+;/g, (m) => ENTITIES[m] ?? (m.startsWith('&#') ? decodeNumeric(m) : m))
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeNumeric(entity: string): string {
  const m = /^&#(x[0-9a-f]+|\d+);$/i.exec(entity);
  if (!m) return entity;
  const code = m[1].startsWith('x') || m[1].startsWith('X') ? parseInt(m[1].slice(1), 16) : parseInt(m[1], 10);
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return entity;
  try {
    return String.fromCodePoint(code);
  } catch {
    return entity;
  }
}

/** Gesamter sichtbarer Text einer Seite (für Volltextsuche). */
export function pagePlainText(page: Page): string {
  const parts: string[] = [page.title];
  for (const block of page.blocks) {
    switch (block.type) {
      case 'text':
        parts.push(htmlToText(block.html));
        break;
      case 'checklist':
        parts.push(block.title ?? '');
        for (const item of block.items) {
          parts.push(`${item.done ? '[x]' : '[ ]'} ${item.text}`);
        }
        break;
      case 'table':
        for (const row of block.rows) parts.push(row.join(' '));
        break;
      case 'image':
        parts.push(block.alt ?? '');
        break;
      case 'attachment':
        parts.push(block.name);
        break;
      case 'link':
        parts.push(block.label, block.url ?? '');
        break;
    }
  }
  parts.push(page.tags.join(' '));
  return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

export function pageMatchesTag(page: Page, tag: string): boolean {
  return page.tags.some((t) => t.toLowerCase() === tag.toLowerCase());
}

export function notebookTags(notebook: Notebook): string[] {
  const set = new Set<string>();
  for (const section of notebook.sections) {
    for (const page of section.pages) {
      for (const tag of page.tags) set.add(tag);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'de'));
}

export type SearchField = 'title' | 'text' | 'checklist' | 'table' | 'tag' | 'attachment';

export interface SearchHit {
  notebookId: string;
  notebookTitle: string;
  sectionId: string;
  sectionName: string;
  pageId: string;
  pageTitle: string;
  field: SearchField;
  snippet: string;
}

function makeSnippet(text: string, queryLower: string): string {
  const lower = text.toLowerCase();
  const idx = lower.indexOf(queryLower);
  if (idx < 0) return text.slice(0, 120);
  const start = Math.max(0, idx - 44);
  const end = Math.min(text.length, idx + queryLower.length + 70);
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`;
}

/** Durchsucht alle Notizbücher (Titel, Text, Checklisten, Tabellen, Anhänge, Tags). */
export function searchNotebooks(notebooks: Notebook[], query: string): SearchHit[] {
  const q = (query || '').trim().toLowerCase();
  if (!q) return [];
  const hits: SearchHit[] = [];
  const push = (
    nb: Notebook,
    sectionId: string,
    sectionName: string,
    page: Page,
    field: SearchField,
    text: string,
  ) => {
    if (hits.length >= 250) return;
    const lower = text.toLowerCase();
    if (!lower.includes(q)) return;
    hits.push({
      notebookId: nb.id,
      notebookTitle: nb.title,
      sectionId,
      sectionName,
      pageId: page.id,
      pageTitle: page.title,
      field,
      snippet: makeSnippet(text, q),
    });
  };

  for (const nb of notebooks) {
    if (nb.deletedAt) continue;
    for (const { section } of orderedSections(nb.sections)) {
      for (const page of section.pages) {
        if (page.deletedAt) continue;
        push(nb, section.id, section.name, page, 'title', page.title);
        for (const tag of page.tags) push(nb, section.id, section.name, page, 'tag', `#${tag}`);
        for (const block of page.blocks) {
          if (block.type === 'text') {
            push(nb, section.id, section.name, page, 'text', htmlToText(block.html));
          } else if (block.type === 'checklist') {
            if (block.title) push(nb, section.id, section.name, page, 'checklist', block.title);
            for (const it of block.items) {
              push(nb, section.id, section.name, page, 'checklist', it.text);
            }
          } else if (block.type === 'table') {
            for (const row of block.rows) {
              const line = row.filter(Boolean).join(' | ');
              if (line) push(nb, section.id, section.name, page, 'table', line);
            }
          } else if (block.type === 'attachment') {
            push(nb, section.id, section.name, page, 'attachment', block.name);
          } else if (block.type === 'link') {
            push(nb, section.id, section.name, page, 'text', block.label);
            if (block.url) push(nb, section.id, section.name, page, 'text', block.url);
          } else if (block.type === 'image' && block.alt) {
            push(nb, section.id, section.name, page, 'text', block.alt);
          }
        }
      }
    }
  }
  return hits;
}
