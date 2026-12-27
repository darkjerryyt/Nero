import type { CitationStyle, Footnote, StorySource } from './model';
import { localId } from './model';

/* ================================================================== */
/* Zitierstile und Literaturverzeichnis                                */
/* ================================================================== */

export function escapeHtmlLocal(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface ParsedAuthor {
  family: string;
  given: string;
}

/** Zerlegt einen Autorennamen in Nachname und Vorname („Müller, Anna“ oder „Anna Müller“). */
export function parseAuthor(raw: string): ParsedAuthor {
  const name = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!name) return { family: '', given: '' };
  if (name.includes(',')) {
    const [family, ...rest] = name.split(',');
    return { family: family.trim(), given: rest.join(',').trim() };
  }
  const parts = name.split(' ');
  if (parts.length === 1) return { family: parts[0], given: '' };
  return { family: parts[parts.length - 1], given: parts.slice(0, -1).join(' ') };
}

function initials(given: string): string {
  return given
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => {
      // „Anna-Marie“ → „A.-M.“
      return p
        .split('-')
        .map((t) => `${t.charAt(0).toUpperCase()}.`)
        .join('-');
    })
    .join(' ');
}

function apaAuthors(authors: string[]): string {
  const parsed = authors.map(parseAuthor).filter((a) => a.family);
  const fmt = (a: ParsedAuthor) => `${a.family}${a.given ? `, ${initials(a.given)}` : ''}`;
  if (parsed.length === 0) return '';
  if (parsed.length === 1) return fmt(parsed[0]);
  if (parsed.length === 2) return `${fmt(parsed[0])}, & ${fmt(parsed[1])}`;
  return `${parsed.slice(0, -1).map(fmt).join(', ')}, & ${fmt(parsed[parsed.length - 1])}`;
}

function mlaAuthors(authors: string[], forBibliography: boolean): string {
  const parsed = authors.map(parseAuthor).filter((a) => a.family);
  if (parsed.length === 0) return '';
  const first = forBibliography
    ? `${parsed[0].family}${parsed[0].given ? `, ${parsed[0].given}` : ''}`
    : `${parsed[0].given ? `${parsed[0].given} ` : ''}${parsed[0].family}`;
  if (parsed.length === 1) return first;
  if (parsed.length === 2) {
    const second = `${parsed[1].given ? `${parsed[1].given} ` : ''}${parsed[1].family}`;
    return `${first}, and ${second}`;
  }
  return `${first}, et al.`;
}

function chicagoAuthors(authors: string[], forBibliography: boolean): string {
  const parsed = authors.map(parseAuthor).filter((a) => a.family);
  if (parsed.length === 0) return '';
  const fmt = (a: ParsedAuthor, invert: boolean) =>
    invert ? `${a.family}${a.given ? `, ${a.given}` : ''}` : `${a.given ? `${a.given} ` : ''}${a.family}`;
  if (parsed.length === 1) return fmt(parsed[0], forBibliography);
  if (parsed.length === 2) {
    return `${fmt(parsed[0], forBibliography)} and ${fmt(parsed[1], false)}`;
  }
  return `${parsed.slice(0, -1).map((a) => fmt(a, false)).join(', ')}, and ${fmt(parsed[parsed.length - 1], false)}`;
}

function inTextAuthors(source: StorySource, style: CitationStyle): string {
  const parsed = source.authors.map(parseAuthor).filter((a) => a.family);
  if (!parsed.length) return source.title || 'o. A.';
  const families = parsed.map((a) => a.family);
  if (style === 'apa') {
    if (families.length === 1) return families[0];
    if (families.length === 2) return `${families[0]} & ${families[1]}`;
    return `${families[0]} et al.`;
  }
  if (style === 'mla') {
    if (families.length === 1) return families[0];
    if (families.length === 2) return `${families[0]} and ${families[1]}`;
    return `${families[0]} et al.`;
  }
  if (families.length === 1) return families[0];
  if (families.length === 2) return `${families[0]} and ${families[1]}`;
  return `${families[0]} et al.`;
}

function firstPageNumber(pages?: string): string {
  if (!pages) return '';
  const m = /\d+/.exec(pages);
  return m ? m[0] : '';
}

/** Kurzbeleg (In-Text-Zitat) nach APA, MLA oder Chicago. */
export function formatCitation(source: StorySource, style: CitationStyle, locator?: string): string {
  const author = inTextAuthors(source, style);
  const year = source.year || 'o. J.';
  const loc = (locator || '').trim();
  if (style === 'mla') {
    const page = loc || firstPageNumber(source.pages);
    return `(${author}${page ? ` ${page}` : ''})`;
  }
  if (style === 'chicago') {
    return `(${author} ${year}${loc ? `, ${loc}` : ''})`;
  }
  return `(${author}, ${year}${loc ? `, S. ${loc}` : ''})`;
}

/** Vollständiger Literaturnachweis für das Literaturverzeichnis. */
export function formatBibliographyEntry(source: StorySource, style: CitationStyle): string {
  const authors = source.authors.filter((a) => a.trim());
  const year = source.year || 'o. J.';
  const title = source.title || 'Ohne Titel';
  const container = source.container || '';
  const publisher = source.publisher || '';
  const place = source.place || '';
  const pages = source.pages || '';
  const edition = source.edition || '';
  const url = source.url || '';
  const accessed = source.accessed || '';

  if (style === 'apa') {
    const a = apaAuthors(authors);
    const head = a ? `${a} (${year}). ` : `${title} (${year}). `;
    let rest = '';
    if (source.type === 'article') {
      rest = `${a ? title : ''}. ${container}${source.edition ? `, ${source.edition}` : ''}${pages ? `, ${pages}` : ''}.`;
      if (source.type === 'article' && source.edition) {
        rest = `${a ? title : ''}. ${container}, ${source.edition}${pages ? `, ${pages}` : ''}.`;
      }
    } else if (source.type === 'chapter') {
      rest = `${a ? title : ''}. In ${container}${edition ? ` (${edition})` : ''}${pages ? ` (S. ${pages})` : ''}. ${place ? `${place}: ` : ''}${publisher}.`;
    } else if (source.type === 'web') {
      rest = `${a ? title : ''}. ${container ? `${container}. ` : ''}${url}`;
    } else {
      rest = `${a ? `${title}${edition ? ` (${edition})` : ''}. ` : ''}${place ? `${place}: ` : ''}${publisher}.`;
    }
    let entry = `${head}${rest}`.replace(/\s+/g, ' ').replace(/\s\./g, '.').trim();
    if (source.type === 'web' && accessed) entry += ` Abgerufen am ${accessed}.`;
    if (url && source.type !== 'web') entry += ` ${url}`;
    return entry;
  }

  if (style === 'mla') {
    const a = mlaAuthors(authors, true);
    const head = a ? `${a}. ` : '';
    let rest = '';
    if (source.type === 'article') {
      rest = `"${title}." ${container}${edition ? `, ${edition}` : ''}${pages ? `, ${pages}` : ''}, ${year}${publisher ? `, ${publisher}` : ''}.`;
    } else if (source.type === 'chapter') {
      rest = `"${title}." ${container}, ${publisher ? `${publisher}, ` : ''}${year}${pages ? `, S. ${pages}` : ''}.`;
    } else if (source.type === 'web') {
      rest = `"${title}." ${container ? `${container}, ` : ''}${publisher ? `${publisher}, ` : ''}${year}, ${url}${accessed ? `. Zugegriffen am ${accessed}` : ''}.`;
    } else {
      rest = `${title}${edition ? `. ${edition}` : ''}. ${publisher ? `${publisher}, ` : ''}${year}.`;
    }
    return `${head}${rest}`.replace(/\s+/g, ' ').trim();
  }

  // Chicago (Author-Date)
  const a = chicagoAuthors(authors, true);
  const head = a ? `${a}. ` : '';
  let rest = '';
  if (source.type === 'article') {
    rest = `"${title}." ${container}${edition ? ` ${edition}` : ''}${pages ? `: ${pages}` : ''}.`;
  } else if (source.type === 'chapter') {
    rest = `"${title}." In ${container}${edition ? `, ${edition}` : ''}${pages ? `, ${pages}` : ''}${place ? ` (${place})` : ''}${publisher ? `: ${publisher}` : ''}.`;
  } else if (source.type === 'web') {
    rest = `"${title}." ${container ? `${container}. ` : ''}${url}${accessed ? ` (Zugriff: ${accessed})` : ''}.`;
  } else {
    rest = `${title}${edition ? `. ${edition}` : ''}. ${place ? `${place}: ` : ''}${publisher}.`;
  }
  const yearPart = head ? `${year}. ` : '';
  return `${head}${yearPart}${rest}`.replace(/\s+/g, ' ').replace(/\s\./g, '.').trim();
}

/** Alphabetisch sortierte Literaturliste. */
export function formatBibliography(sources: StorySource[], style: CitationStyle): string[] {
  const key = (s: StorySource) => {
    const a = s.authors.map(parseAuthor).find((x) => x.family);
    return `${(a?.family || s.title || 'zzz').toLowerCase()}\u0000${(s.year || '').padStart(4, '0')}`;
  };
  return sources
    .slice()
    .sort((a, b) => key(a).localeCompare(key(b), 'de'))
    .map((s) => formatBibliographyEntry(s, style));
}

export function buildCitationHtml(source: StorySource, style: CitationStyle, locator?: string): string {
  const text = formatCitation(source, style, locator);
  return `<span class="nero-citation" data-source-id="${escapeHtmlLocal(source.id)}" title="${escapeHtmlLocal(source.title)}" contenteditable="false">${escapeHtmlLocal(text)}</span>`;
}

export function buildBibliographyHtml(sources: StorySource[], style: CitationStyle): string {
  const heading = style === 'mla' ? 'Works Cited' : 'Literaturverzeichnis';
  const entries = formatBibliography(sources, style);
  const rows = entries.length
    ? entries.map((e, i) => `<p class="bib-entry"${i === 0 ? ' style="margin-left:0.5cm;text-indent:-0.5cm;"' : ' style="margin-left:0.5cm;text-indent:-0.5cm;"'}>${escapeHtmlLocal(e)}</p>`).join('')
    : '<p class="bib-empty">Keine Quellen vorhanden. Bitte zuerst Quellen im Quellenmanager anlegen.</p>';
  return `<div class="nero-bibliography" data-bibliography="1" contenteditable="false"><div class="nero-toc-title">${heading}</div>${rows}</div><p><br></p>`;
}

/* ================================================================== */
/* Fuß- und Endnoten                                                   */
/* ================================================================== */

export function createFootnote(kind: 'foot' | 'end', text: string): Footnote {
  return { id: localId(kind === 'end' ? 'endnote' : 'footnote'), kind, text: text.trim() };
}

export function buildFootnoteMarker(id: string, kind: 'foot' | 'end'): string {
  return `<sup class="nero-footnote-ref" data-footnote-id="${escapeHtmlLocal(id)}" data-footnote-kind="${kind}" contenteditable="false">?</sup>`;
}

export interface FootnoteMarkerInfo {
  id: string;
  kind: 'foot' | 'end';
}

export interface ResolvedFootnote {
  id: string;
  num: number;
  kind: 'foot' | 'end';
  text: string;
}

const MARKER_RE = /<sup\b([^>]*class="[^"]*nero-footnote-ref[^"]*"[^>]*)>([\s\S]*?)<\/sup>/gi;

function markerInfoFromAttrs(attrs: string): FootnoteMarkerInfo | null {
  const idMatch = /data-footnote-id="([^"]+)"/i.exec(attrs);
  if (!idMatch) return null;
  const kind = /data-footnote-kind="end"/i.test(attrs) ? 'end' : 'foot';
  return { id: idMatch[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'), kind };
}

/** Findet alle Notenmarkierungen im HTML in Lesereihenfolge. */
export function findFootnoteMarkers(html: string): FootnoteMarkerInfo[] {
  const out: FootnoteMarkerInfo[] = [];
  const re = new RegExp(MARKER_RE.source, 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(html || ''))) {
    const info = markerInfoFromAttrs(m[1]);
    if (info) out.push(info);
  }
  return out;
}

export interface FootnoteAnalysis {
  /** Zuordnung Noten-ID → Nummer und Art. */
  markers: Record<string, { num: number; kind: 'foot' | 'end' }>;
  /** Fußnoten je Seite (Index entspricht der Seitenliste). */
  pageFootnotes: ResolvedFootnote[][];
  /** Endnoten gesammelt am Dokumentende. */
  endnotes: ResolvedFootnote[];
}

/**
 * Nummeriert Fuß- und Endnoten über das gesamte Dokument und ordnet Fußnoten den Seiten zu.
 * `pageBlocks` enthält pro Seite die HTML-Blöcke in Lesereihenfolge.
 */
export function analyzeFootnotes(pageBlocks: string[][], footnotes: Footnote[]): FootnoteAnalysis {
  const byId = new Map(footnotes.map((f) => [f.id, f]));
  const markers: Record<string, { num: number; kind: 'foot' | 'end' }> = {};
  const pageFootnotes: ResolvedFootnote[][] = [];
  const endnotes: ResolvedFootnote[] = [];
  let counter = 0;
  const seen = new Set<string>();
  for (const blocks of pageBlocks) {
    const list: ResolvedFootnote[] = [];
    for (const block of blocks) {
      for (const info of findFootnoteMarkers(block)) {
        const known = byId.get(info.id);
        if (!known) continue;
        if (seen.has(info.id)) continue;
        seen.add(info.id);
        counter += 1;
        markers[info.id] = { num: counter, kind: info.kind };
        const resolved: ResolvedFootnote = { id: info.id, num: counter, kind: info.kind, text: known.text };
        if (info.kind === 'end') endnotes.push(resolved);
        else list.push(resolved);
      }
    }
    pageFootnotes.push(list);
  }
  return { markers, pageFootnotes, endnotes };
}

/** Ersetzt den Inhalt aller Notenmarkierungen durch die berechnete Nummer. */
export function applyFootnoteNumbers(html: string, markers: Record<string, { num: number; kind: 'foot' | 'end' }>): string {
  return String(html || '').replace(new RegExp(MARKER_RE.source, 'gi'), (full, attrs: string) => {
    const info = markerInfoFromAttrs(attrs);
    if (!info) return full;
    const hit = markers[info.id];
    return hit ? `<sup${attrs}>${hit.num}</sup>` : full;
  });
}

/* ================================================================== */
/* Beschriftungen und Verzeichnisse                                    */
/* ================================================================== */

export type CaptionKind = 'figure' | 'table';

export function captionLabel(kind: CaptionKind, num: number): string {
  return kind === 'figure' ? `Abbildung ${num}` : `Tabelle ${num}`;
}

export function buildCaptionHtml(kind: CaptionKind, text: string, num = 1): string {
  const clean = String(text || '').trim().slice(0, 500);
  return `<div class="nero-caption" data-caption="${kind}" data-caption-text="${escapeHtmlLocal(clean)}" contenteditable="false">${captionLabel(kind, num)}: ${escapeHtmlLocal(clean)}</div>`;
}

export interface CaptionEntry {
  kind: CaptionKind;
  num: number;
  text: string;
}

/** Nummeriert Beschriftungen im HTML neu (Abbildung 1, Tabelle 1, …) und liefert die Einträge. */
export function renumberCaptionsInHtml(html: string): { html: string; entries: CaptionEntry[] } {
  if (typeof DOMParser === 'undefined') {
    return { html, entries: listCaptions(html) };
  }
  const doc = new DOMParser().parseFromString(`<div id="cap-root">${html || ''}</div>`, 'text/html');
  const root = doc.getElementById('cap-root');
  if (!root) return { html, entries: [] };
  const counters: Record<CaptionKind, number> = { figure: 0, table: 0 };
  const entries: CaptionEntry[] = [];
  root.querySelectorAll<HTMLElement>('.nero-caption[data-caption]').forEach((el) => {
    const kind: CaptionKind = el.getAttribute('data-caption') === 'table' ? 'table' : 'figure';
    const text = (el.getAttribute('data-caption-text') || el.textContent || '').replace(/^[^:]+:\s*/, '').trim();
    counters[kind] += 1;
    el.setAttribute('data-caption', kind);
    el.setAttribute('data-caption-text', text);
    el.textContent = `${captionLabel(kind, counters[kind])}: ${text}`;
    entries.push({ kind, num: counters[kind], text });
  });
  return { html: root.innerHTML, entries };
}

export function listCaptions(html: string): CaptionEntry[] {
  const entries: CaptionEntry[] = [];
  const counters: Record<CaptionKind, number> = { figure: 0, table: 0 };
  const re = /<div\b([^>]*class="[^"]*nero-caption[^"]*"[^>]*)>([\s\S]*?)<\/div>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html || ''))) {
    const attrs = m[1];
    const kind: CaptionKind = /data-caption="table"/i.test(attrs) ? 'table' : 'figure';
    const textAttr = /data-caption-text="([^"]*)"/i.exec(attrs);
    const text = textAttr
      ? textAttr[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
      : m[2].replace(/<[^>]+>/g, '').replace(/^[^:]+:\s*/, '').trim();
    counters[kind] += 1;
    entries.push({ kind, num: counters[kind], text });
  }
  return entries;
}

/** Liefert Beschriftungen mit Seitenzahlen aus den paginierten Blöcken. */
export function captionPagesFromPages(pages: string[][]): (CaptionEntry & { page: number })[] {
  const out: (CaptionEntry & { page: number })[] = [];
  const counters: Record<CaptionKind, number> = { figure: 0, table: 0 };
  pages.forEach((blocks, pageIndex) => {
    for (const block of blocks) {
      const re = /<div\b([^>]*class="[^"]*nero-caption[^"]*"[^>]*)>/gi;
      let m: RegExpExecArray | null;
      while ((m = re.exec(block))) {
        const kind: CaptionKind = /data-caption="table"/i.test(m[1]) ? 'table' : 'figure';
        const textAttr = /data-caption-text="([^"]*)"/i.exec(m[1]);
        counters[kind] += 1;
        out.push({
          kind,
          num: counters[kind],
          text: textAttr ? textAttr[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&') : '',
          page: pageIndex + 1,
        });
      }
    }
  });
  return out;
}

export function buildCaptionIndexInner(kind: CaptionKind, entries: (CaptionEntry & { page: number })[]): string {
  const title = kind === 'figure' ? 'Abbildungsverzeichnis' : 'Tabellenverzeichnis';
  const relevant = entries.filter((e) => e.kind === kind);
  const rows = relevant.length
    ? relevant
        .map(
          (e) =>
            `<div class="toc-item"><span class="toc-text">${captionLabel(kind, e.num)}: ${escapeHtmlLocal(e.text)}</span><span class="toc-dots"></span><span class="toc-page">${e.page}</span></div>`,
        )
        .join('')
    : `<div class="toc-empty">Keine ${kind === 'figure' ? 'Abbildungen' : 'Tabellen'} mit Beschriftung gefunden.</div>`;
  return `<div class="nero-toc-title">${title}</div><div class="nero-toc-entries">${rows}</div>`;
}

export function buildCaptionIndexHtml(kind: CaptionKind, entries: (CaptionEntry & { page: number })[]): string {
  return `<div class="nero-toc nero-caption-index" data-caption-index="${kind}" contenteditable="false">${buildCaptionIndexInner(kind, entries)}</div>`;
}

/** Nummeriert Fußnoten-Markierungen im Editor-DOM fortlaufend (nur Anzeige). */
export function renumberFootnotesInDom(root: ParentNode): void {
  if (!root) return;
  let n = 0;
  root.querySelectorAll<HTMLElement>('sup.nero-footnote-ref').forEach((el) => {
    n += 1;
    el.textContent = String(n);
  });
}

/** Nummeriert Beschriftungen im Editor-DOM neu und liefert die Einträge. */
export function renumberCaptionsInDom(root: HTMLElement): CaptionEntry[] {
  const counters: Record<CaptionKind, number> = { figure: 0, table: 0 };
  const entries: CaptionEntry[] = [];
  root.querySelectorAll<HTMLElement>('.nero-caption[data-caption]').forEach((el) => {
    const kind: CaptionKind = el.getAttribute('data-caption') === 'table' ? 'table' : 'figure';
    const text = (el.getAttribute('data-caption-text') || el.textContent || '').replace(/^[^:]+:\s*/, '').trim();
    counters[kind] += 1;
    el.setAttribute('data-caption', kind);
    el.setAttribute('data-caption-text', text);
    el.textContent = `${captionLabel(kind, counters[kind])}: ${text}`;
    entries.push({ kind, num: counters[kind], text });
  });
  return entries;
}

/* ================================================================== */
/* Hyperlinks                                                          */
/* ================================================================== */

export function safeLinkHref(raw: string): string | null {
  const value = String(raw || '').trim();
  if (!value) return null;
  if (/^(https?:|mailto:)/i.test(value)) return value;
  if (/^#/.test(value)) return value;
  if (/^[\w.-]+\.[a-z]{2,}(\/.*)?$/i.test(value)) return `https://${value}`;
  return null;
}

export function buildHyperlinkHtml(text: string, url: string): string | null {
  const href = safeLinkHref(url);
  if (!href) return null;
  const label = (text || '').trim() || href;
  return `<a href="${escapeHtmlLocal(href)}" target="_blank" rel="noopener noreferrer" class="nero-link">${escapeHtmlLocal(label)}</a>`;
}
