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

/** Layout-Einstellungen eines Abschnitts. Abschnitt 0 wird aus den Top-Level-Feldern gebildet. */
export interface SectionSpec {
  page: PageLayout;
  header: string;
  footer: string;
  showPageNumbers: boolean;
  /** Spaltenanzahl 1–3. */
  columns: number;
  /** Eigene Kopfzeile für die erste Seite des Abschnitts. */
  firstPageHeader: string;
  differentFirstPage: boolean;
}

export interface Watermark {
  text: string;
  opacity: number;
  color: string;
}

export type PageBorderStyle = 'none' | 'line' | 'double' | 'dashed' | 'dotted';

export interface PageBorder {
  style: PageBorderStyle;
  color: string;
  width: number;
}

export interface Footnote {
  id: string;
  kind: 'foot' | 'end';
  text: string;
}

export type SourceType = 'book' | 'article' | 'web' | 'chapter';

export interface StorySource {
  id: string;
  type: SourceType;
  authors: string[];
  year: string;
  title: string;
  container?: string;
  publisher?: string;
  place?: string;
  edition?: string;
  pages?: string;
  url?: string;
  accessed?: string;
}

export type CitationStyle = 'apa' | 'mla' | 'chicago';

export interface StyleProps {
  fontFamily?: string;
  fontSize?: string;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  color?: string;
  backgroundColor?: string;
  textAlign?: 'left' | 'center' | 'right' | 'justify';
  lineHeight?: string;
  marginTop?: string;
  marginBottom?: string;
  marginLeft?: string;
  textDecoration?: 'none' | 'underline';
  textTransform?: 'none' | 'uppercase';
}

export interface CustomStyle {
  id: string;
  name: string;
  basedOn?: string;
  props: StyleProps;
}

export interface DocProtection {
  /** Schreibschutz: Bearbeitung gesperrt, bis entsperrt. */
  readOnly: boolean;
  /** SHA-256-Hash eines optionalen Entsperr-Passworts (nur für den Schreibschutz, nicht für Verschlüsselung). */
  unlockHash?: string;
}

export interface DocumentContent {
  title: string;
  html: string;
  page: PageLayout;
  header: string;
  footer: string;
  showPageNumbers: boolean;
  comments: CommentItem[];
  /** Zusätzliche Abschnitte nach Abschnitt 0 (durch Abschnittswechsel im Text getrennt). */
  sections: SectionSpec[];
  /** Spalten im ersten Abschnitt (1–3). */
  columns: number;
  firstPageHeader: string;
  differentFirstPage: boolean;
  watermark: Watermark;
  background: string;
  pageBorder: PageBorder;
  customStyles: CustomStyle[];
  footnotes: Footnote[];
  sources: StorySource[];
  citationStyle: CitationStyle;
  protection: DocProtection;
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

export function defaultWatermark(): Watermark {
  return { text: '', opacity: 0.12, color: '#808080' };
}

export function defaultPageBorder(): PageBorder {
  return { style: 'none', color: '#7a8a80', width: 1 };
}

export function defaultProtection(): DocProtection {
  return { readOnly: false };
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
    sections: [],
    columns: 1,
    firstPageHeader: '',
    differentFirstPage: false,
    watermark: defaultWatermark(),
    background: '',
    pageBorder: defaultPageBorder(),
    customStyles: [],
    footnotes: [],
    sources: [],
    citationStyle: 'apa',
    protection: defaultProtection(),
  };
}

function clampNumber(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function clampColumns(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(3, Math.max(1, n)) : 1;
}

function safeHex(v: unknown, fallback: string): string {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim()) ? v.trim() : fallback;
}

function str(v: unknown, max = 500): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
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

export function normalizeSectionSpec(raw: unknown): SectionSpec {
  const r = (raw ?? {}) as Partial<SectionSpec>;
  return {
    page: normalizePageLayout(r.page),
    header: typeof r.header === 'string' ? r.header.slice(0, 2000) : '',
    footer: typeof r.footer === 'string' ? r.footer.slice(0, 2000) : '',
    showPageNumbers: !!r.showPageNumbers,
    columns: clampColumns(r.columns),
    firstPageHeader: typeof r.firstPageHeader === 'string' ? r.firstPageHeader.slice(0, 2000) : '',
    differentFirstPage: !!r.differentFirstPage,
  };
}

const WATERMARK_OPACITY_DEFAULT = 0.12;
const BORDER_STYLES: PageBorderStyle[] = ['none', 'line', 'double', 'dashed', 'dotted'];
const CITATION_STYLES: CitationStyle[] = ['apa', 'mla', 'chicago'];
const SOURCE_TYPES: SourceType[] = ['book', 'article', 'web', 'chapter'];

function normalizeWatermark(raw: unknown): Watermark {
  const r = (raw ?? {}) as Partial<Watermark>;
  return {
    text: str(r.text, 120),
    opacity: clampNumber(r.opacity, 0.02, 0.6, WATERMARK_OPACITY_DEFAULT),
    color: safeHex(r.color, '#808080'),
  };
}

function normalizePageBorder(raw: unknown): PageBorder {
  const r = (raw ?? {}) as Partial<PageBorder>;
  return {
    style: BORDER_STYLES.includes(r.style as PageBorderStyle) ? (r.style as PageBorderStyle) : 'none',
    color: safeHex(r.color, '#7a8a80'),
    width: clampNumber(r.width, 1, 8, 1),
  };
}

const STYLE_PROP_KEYS: (keyof StyleProps)[] = [
  'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'color', 'backgroundColor', 'textAlign',
  'lineHeight', 'marginTop', 'marginBottom', 'marginLeft', 'textDecoration', 'textTransform',
];

function normalizeStyleProps(raw: unknown): StyleProps {
  const src = (raw ?? {}) as Record<string, unknown>;
  const out: StyleProps = {};
  for (const key of STYLE_PROP_KEYS) {
    const v = src[key];
    if (typeof v !== 'string' || !v.trim() || v.length > 120) continue;
    if (/[;{}<>]|expression|url\s*\(|javascript:/i.test(v)) continue;
    (out as Record<string, string>)[key] = v.trim();
  }
  return out;
}

function normalizeCustomStyles(raw: unknown): CustomStyle[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((s): s is CustomStyle => !!s && typeof s === 'object' && typeof (s as CustomStyle).id === 'string')
    .map((s) => ({
      id: s.id.slice(0, 80),
      name: str(s.name, 60).trim() || 'Eigene Formatvorlage',
      basedOn: typeof s.basedOn === 'string' ? s.basedOn.slice(0, 40) : undefined,
      props: normalizeStyleProps(s.props),
    }))
    .slice(0, 60);
}

function normalizeFootnotes(raw: unknown): Footnote[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: Footnote[] = [];
  for (const f of raw) {
    if (!f || typeof f !== 'object') continue;
    const src = f as Partial<Footnote>;
    if (typeof src.id !== 'string' || !src.id || seen.has(src.id)) continue;
    seen.add(src.id);
    out.push({ id: src.id.slice(0, 80), kind: src.kind === 'end' ? 'end' : 'foot', text: str(src.text, 4000) });
  }
  return out;
}

function normalizeSources(raw: unknown): StorySource[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: StorySource[] = [];
  for (const s of raw) {
    if (!s || typeof s !== 'object') continue;
    const src = s as Partial<StorySource>;
    if (typeof src.id !== 'string' || !src.id || seen.has(src.id)) continue;
    seen.add(src.id);
    const authors = Array.isArray(src.authors)
      ? src.authors.filter((a): a is string => typeof a === 'string').map((a) => a.trim().slice(0, 120)).filter(Boolean)
      : typeof src.authors === 'string'
        ? String(src.authors).split(/;|\bund\b/i).map((a) => a.trim()).filter(Boolean)
        : [];
    out.push({
      id: src.id.slice(0, 80),
      type: SOURCE_TYPES.includes(src.type as SourceType) ? (src.type as SourceType) : 'book',
      authors: authors.slice(0, 20),
      year: str(src.year, 12).trim(),
      title: str(src.title, 300).trim(),
      container: str(src.container, 300).trim() || undefined,
      publisher: str(src.publisher, 200).trim() || undefined,
      place: str(src.place, 120).trim() || undefined,
      edition: str(src.edition, 40).trim() || undefined,
      pages: str(src.pages, 40).trim() || undefined,
      url: str(src.url, 500).trim() || undefined,
      accessed: str(src.accessed, 40).trim() || undefined,
    });
  }
  return out;
}

function normalizeProtection(raw: unknown): DocProtection {
  const r = (raw ?? {}) as Partial<DocProtection>;
  const hash = typeof r.unlockHash === 'string' && /^[0-9a-f]{64}$/i.test(r.unlockHash) ? r.unlockHash.toLowerCase() : undefined;
  return { readOnly: !!r.readOnly, ...(hash ? { unlockHash: hash } : {}) };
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
  const sections = Array.isArray(r.sections)
    ? r.sections.slice(0, 20).map((s) => normalizeSectionSpec(s))
    : [];
  return {
    title: typeof r.title === 'string' && r.title.trim() ? r.title.slice(0, 240) : 'Unbenannt',
    html: typeof r.html === 'string' ? r.html : '<p><br></p>',
    page: normalizePageLayout(r.page),
    header: typeof r.header === 'string' ? r.header.slice(0, 2000) : '',
    footer: typeof r.footer === 'string' ? r.footer.slice(0, 2000) : '',
    showPageNumbers: !!r.showPageNumbers,
    comments,
    sections,
    columns: clampColumns(r.columns),
    firstPageHeader: typeof r.firstPageHeader === 'string' ? r.firstPageHeader.slice(0, 2000) : '',
    differentFirstPage: !!r.differentFirstPage,
    watermark: normalizeWatermark(r.watermark),
    background: safeHex(r.background, ''),
    pageBorder: normalizePageBorder(r.pageBorder),
    customStyles: normalizeCustomStyles(r.customStyles),
    footnotes: normalizeFootnotes(r.footnotes),
    sources: normalizeSources(r.sources),
    citationStyle: CITATION_STYLES.includes(r.citationStyle as CitationStyle) ? (r.citationStyle as CitationStyle) : 'apa',
    protection: normalizeProtection(r.protection),
  };
}

/** Abschnitt 0 aus den Top-Level-Feldern bilden. */
export function sectionZero(doc: Pick<DocumentContent, 'page' | 'header' | 'footer' | 'showPageNumbers'> & Partial<Pick<DocumentContent, 'columns' | 'firstPageHeader' | 'differentFirstPage'>>): SectionSpec {
  return {
    page: doc.page,
    header: doc.header,
    footer: doc.footer,
    showPageNumbers: doc.showPageNumbers,
    columns: clampColumns(doc.columns ?? 1),
    firstPageHeader: doc.firstPageHeader ?? '',
    differentFirstPage: !!doc.differentFirstPage,
  };
}

/** Alle Abschnitte eines Dokuments (Abschnitt 0 zuerst). */
export function documentSections(doc: DocumentContent): SectionSpec[] {
  return [sectionZero(doc), ...(doc.sections || [])];
}

/** Zählt die Abschnittswechsel im HTML. */
export function countSectionBreaks(html: string): number {
  const matches = (html || '').match(/data-section-break=/g);
  return matches ? matches.length : 0;
}

/** Ergänzt fehlende Abschnittseinstellungen, wenn das HTML mehr Abschnittswechsel enthält. */
export function ensureSectionSpecs(doc: DocumentContent): DocumentContent {
  const needed = countSectionBreaks(doc.html);
  if (doc.sections.length >= needed) return doc;
  const sections = doc.sections.slice();
  let last = sections.length ? sections[sections.length - 1] : sectionZero(doc);
  while (sections.length < needed) {
    last = normalizeSectionSpec({ ...last, page: structuredClone(last.page) });
    sections.push(last);
  }
  return { ...doc, sections };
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
  const keep = ['color', 'background-color', 'font-size', 'font-family', 'font-weight', 'font-style', 'text-decoration', 'text-align', 'line-height', 'margin-left', 'margin-right', 'margin-top', 'margin-bottom', 'padding-left', 'text-indent', 'text-transform', 'border'];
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
            .filter((c) => /^nero-[a-z0-9-]+$/i.test(c) || c === 'toc-item' || c === 'toc-title' || /^toc-(level|text|dots|page|empty)/.test(c))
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

/* Hilfsfunktion für eindeutige IDs (ohne Plattformabhängigkeit). */
export function localId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
