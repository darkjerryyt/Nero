import { packNeroFile, unpackNeroFile, escapeHtml } from '@nero/platform';

export type PageFormat = 'A4' | 'Letter';
export type Orientation = 'portrait' | 'landscape';

export interface PageLayout {
  format: PageFormat;
  orientation: Orientation;
  marginMm: { top: number; right: number; bottom: number; left: number };
}

export interface CommentItem {
  id: string;
  author: string;
  text: string;
  createdAt: number;
  resolved: boolean;
  quote?: string;
}

export interface DocumentContent {
  title: string;
  html: string;
  page: PageLayout;
  header: string;
  footer: string;
  showPageNumbers: boolean;
  comments: CommentItem[];
}

export const PAGE_DIMENSIONS_MM: Record<PageFormat, { w: number; h: number }> = {
  A4: { w: 210, h: 297 },
  Letter: { w: 215.9, h: 279.4 },
};

export const PX_PER_MM = 96 / 25.4;

export function mmToPx(mm: number): number {
  return mm * PX_PER_MM;
}

export function pageSizePx(layout: PageLayout): { w: number; h: number } {
  const dim = PAGE_DIMENSIONS_MM[layout.format] ?? PAGE_DIMENSIONS_MM.A4;
  const w = mmToPx(dim.w);
  const h = mmToPx(dim.h);
  return layout.orientation === 'landscape' ? { w: h, h: w } : { w, h };
}

export function defaultPageLayout(): PageLayout {
  return {
    format: 'A4',
    orientation: 'portrait',
    marginMm: { top: 20, right: 20, bottom: 20, left: 20 },
  };
}

export function createEmptyDocument(): DocumentContent {
  return {
    title: 'Unbenannt',
    html: '<p><br></p>',
    page: defaultPageLayout(),
    header: '',
    footer: '',
    showPageNumbers: false,
    comments: [],
  };
}

function clampNumber(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizePageLayout(raw: unknown): PageLayout {
  const r = (raw ?? {}) as Partial<PageLayout>;
  const m = (r.marginMm ?? {}) as Partial<PageLayout['marginMm']>;
  const defaults = defaultPageLayout();
  return {
    format: r.format === 'Letter' ? 'Letter' : 'A4',
    orientation: r.orientation === 'landscape' ? 'landscape' : 'portrait',
    marginMm: {
      top: clampNumber(m.top, 0, 80, defaults.marginMm.top),
      right: clampNumber(m.right, 0, 80, defaults.marginMm.right),
      bottom: clampNumber(m.bottom, 0, 80, defaults.marginMm.bottom),
      left: clampNumber(m.left, 0, 80, defaults.marginMm.left),
    },
  };
}

export function normalizeDocument(raw: unknown): DocumentContent {
  const r = (raw ?? {}) as Partial<DocumentContent>;
  const comments = Array.isArray(r.comments)
    ? r.comments
        .filter((c): c is CommentItem => !!c && typeof c.id === 'string')
        .map((c) => ({
          id: c.id,
          author: typeof c.author === 'string' ? c.author : 'Unbekannt',
          text: typeof c.text === 'string' ? c.text : '',
          createdAt: typeof c.createdAt === 'number' ? c.createdAt : Date.now(),
          resolved: !!c.resolved,
          quote: typeof c.quote === 'string' ? c.quote : undefined,
        }))
    : [];
  return {
    title: typeof r.title === 'string' && r.title.trim() ? r.title : 'Unbenannt',
    html: typeof r.html === 'string' ? r.html : '<p><br></p>',
    page: normalizePageLayout(r.page),
    header: typeof r.header === 'string' ? r.header : '',
    footer: typeof r.footer === 'string' ? r.footer : '',
    showPageNumbers: !!r.showPageNumbers,
    comments,
  };
}

/** Packt ein Dokument in das eigenständige NeroText-Format (.nerotext). */
export function serializeNeroText(doc: DocumentContent): Uint8Array {
  const normalized = normalizeDocument(doc);
  return packNeroFile({ app: 'nerotext', kind: 'document', version: 1 }, normalized);
}

/** Liest eine .nerotext-Datei. Wirft bei ungültigen Dateien eine verständliche Meldung. */
export function deserializeNeroText(data: Uint8Array): DocumentContent {
  let unpacked: ReturnType<typeof unpackNeroFile>;
  try {
    unpacked = unpackNeroFile(data);
  } catch (e) {
    throw new Error(`Keine gültige NeroText-Datei: ${(e as Error).message}`);
  }
  if (unpacked.header?.app !== 'nerotext') {
    throw new Error('Die Datei stammt nicht von NeroText.');
  }
  if (!unpacked.content || typeof unpacked.content !== 'object') {
    throw new Error('Die NeroText-Datei enthält kein Dokument.');
  }
  return normalizeDocument(unpacked.content);
}

/* ------------------------------------------------------------------ */
/* HTML-Hilfsfunktionen                                                */
/* ------------------------------------------------------------------ */

const ALLOWED_TAGS = new Set([
  'p', 'div', 'span', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'colgroup', 'col',
  'img', 'blockquote', 'pre', 'code', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'ins',
  'sub', 'sup', 'a', 'font', 'section', 'article',
]);

const DROP_WITH_CONTENT = new Set(['script', 'style', 'iframe', 'object', 'embed', 'noscript', 'template', 'head']);

function cleanStyle(style: string): string {
  const keep = ['color', 'background-color', 'font-size', 'font-family', 'font-weight', 'font-style', 'text-decoration', 'text-align', 'line-height', 'margin-left', 'padding-left'];
  const out: string[] = [];
  for (const part of style.split(';')) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const value = part.slice(idx + 1).trim();
    if (!keep.includes(prop) || !value) continue;
    if (/expression|javascript:|url\s*\(/i.test(value)) continue;
    out.push(`${prop}: ${value}`);
  }
  return out.join('; ');
}

/**
 * Bereinigt HTML (z. B. beim Einfügen aus der Zwischenablage):
 * entfernt Skripte, Ereignis-Attribute und unbekannte Tags.
 */
export function sanitizeHtml(html: string, doc: Document = document): string {
  const parser = new DOMParser();
  const parsed = parser.parseFromString(`<div id="nero-sanitize-root">${html || ''}</div>`, 'text/html');
  const root = parsed.getElementById('nero-sanitize-root');
  if (!root) return '';

  const cleanNode = (node: Node, parent: Node) => {
    const children = Array.from(node.childNodes);
    for (const child of children) {
      if (child.nodeType === 3) {
        parent.appendChild(parsed.createTextNode(child.textContent ?? ''));
        continue;
      }
      if (child.nodeType !== 1) continue;
      const el = child as Element;
      const tag = el.tagName.toLowerCase();
      if (DROP_WITH_CONTENT.has(tag)) continue;
      if (!ALLOWED_TAGS.has(tag)) {
        cleanNode(el, parent);
        continue;
      }
      const next = parsed.createElement(tag);
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on')) continue;
        if (name === 'style') {
          const cleaned = cleanStyle(attr.value);
          if (cleaned) next.setAttribute('style', cleaned);
        } else if (name === 'href' || name === 'src') {
          const value = attr.value.trim();
          if (name === 'src') {
            if (/^data:image\//i.test(value) || /^https?:\/\//i.test(value)) next.setAttribute('src', value);
          } else if (/^(https?:|mailto:|#)/i.test(value)) {
            next.setAttribute('href', value);
          }
        } else if (name === 'class') {
          const cls = attr.value
            .trim()
            .split(/\s+/)
            .filter((c) => /^nero-[a-z0-9-]+$/i.test(c) || c === 'toc-item' || c === 'toc-title')
            .join(' ');
          if (cls) next.setAttribute('class', cls);
        } else if (name.startsWith('data-') || ['colspan', 'rowspan', 'alt', 'title', 'width', 'height', 'target'].includes(name)) {
          next.setAttribute(name, attr.value);
        }
      }
      cleanNode(el, next);
      parent.appendChild(next);
    }
  };

  const out = parsed.createElement('div');
  cleanNode(root, out);
  void doc;
  return out.innerHTML;
}

export function plainTextFromHtml(html: string): string {
  if (typeof DOMParser === 'undefined') {
    return (html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n').replace(/<[^>]+>/g, '');
  }
  const doc = new DOMParser().parseFromString(`<div id="pt">${html || ''}</div>`, 'text/html');
  const root = doc.getElementById('pt');
  if (!root) return '';
  // Zeilenumbrüche an Blockgrenzen erhalten
  root.querySelectorAll('br').forEach((br) => br.replaceWith(doc.createTextNode('\n')));
  root.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6,tr,blockquote,pre').forEach((el) => {
    el.appendChild(doc.createTextNode('\n'));
  });
  return (root.textContent || '').replace(/\u00a0/g, ' ');
}

export function countWords(html: string): { words: number; chars: number } {
  const text = plainTextFromHtml(html).trim();
  const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
  const chars = text.replace(/\s/g, '').length;
  return { words, chars };
}

export function formatParagraphText(text: string): string {
  return escapeHtml(text).replace(/\n/g, '<br>');
}
