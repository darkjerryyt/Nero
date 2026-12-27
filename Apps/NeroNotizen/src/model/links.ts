import { htmlToText } from './search';
import { allPages } from './notebook';
import type { Notebook, Page, Section } from './types';

/* ------------------------------------------------------------------ */
/* Interne Verlinkungen ([[Seitentitel]]), Backlinks, verwandte Seiten */
/* ------------------------------------------------------------------ */

export interface WikiLink {
  title: string;
  label: string;
}

const WIKI_LINK_RE = /\[\[([^[\]|\s](?:[^[\]|]*[^[\]|\s])?)(?:\|([^[\]|]+?))?\]\]/g;

/** Extrahiert alle Wiki-Links ([[Titel]] oder [[Titel|Anzeige]]) aus HTML-Text. */
export function extractWikiLinks(html: string): WikiLink[] {
  const out: WikiLink[] = [];
  const text = html || '';
  let m: RegExpExecArray | null;
  WIKI_LINK_RE.lastIndex = 0;
  while ((m = WIKI_LINK_RE.exec(text))) {
    const title = m[1].trim();
    if (!title) continue;
    const label = (m[2] ?? '').trim() || title;
    out.push({ title, label });
  }
  return out;
}

/** Ersetzt Wiki-Links im Export-HTML durch gestaltete Spans (Text bleibt lesbar). */
export function linkifyHtmlForExport(html: string, targetTitles?: Set<string>): string {
  return (html || '').replace(WIKI_LINK_RE, (_all, rawTitle: string, rawLabel?: string) => {
    const title = rawTitle.trim();
    const label = (rawLabel ?? '').trim() || title;
    const known = !targetTitles || targetTitles.has(title.toLowerCase());
    return `<span class="wiki-link${known ? '' : ' unresolved'}">${escapeWiki(label)}</span>`;
  });
}

function escapeWiki(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Lebende Seiten aller Notizbücher mit Metadaten. */
function livePages(notebooks: Notebook[]): { notebook: Notebook; section: Section; page: Page }[] {
  const out: { notebook: Notebook; section: Section; page: Page }[] = [];
  for (const nb of notebooks) {
    if (nb.deletedAt) continue;
    for (const { section, page } of allPages(nb)) out.push({ notebook: nb, section, page });
  }
  return out;
}

/** Findet eine Seite über ihren Titel (Groß/Kleinschreibung egal; bevorzugt das aktive Notizbuch). */
export function resolveWikiTitle(
  notebooks: Notebook[],
  title: string,
  preferredNotebookId?: string | null,
): { notebook: Notebook; section: Section; page: Page } | null {
  const needle = title.trim().toLowerCase();
  if (!needle) return null;
  const pages = livePages(notebooks);
  const inPreferred = pages.find((p) => p.notebook.id === preferredNotebookId && p.page.title.toLowerCase() === needle);
  if (inPreferred) return inPreferred;
  return pages.find((p) => p.page.title.toLowerCase() === needle) ?? null;
}

/** Alle Seiten, die per [[Titel]] auf die gegebene Seite verweisen. */
export function findBacklinks(
  notebooks: Notebook[],
  target: { title: string; id: string },
): { notebook: Notebook; section: Section; page: Page; links: WikiLink[] }[] {
  const needle = target.title.trim().toLowerCase();
  if (!needle) return [];
  const out: { notebook: Notebook; section: Section; page: Page; links: WikiLink[] }[] = [];
  for (const entry of livePages(notebooks)) {
    if (entry.page.id === target.id) continue;
    const links: WikiLink[] = [];
    for (const block of entry.page.blocks) {
      if (block.type !== 'text') continue;
      for (const link of extractWikiLinks(block.html)) {
        if (link.title.toLowerCase() === needle) links.push(link);
      }
    }
    if (links.length) out.push({ ...entry, links });
  }
  return out;
}

/** Ausgehende Wiki-Links einer Seite (aufgelöst oder nicht). */
export function outgoingLinks(
  page: Page,
  notebooks: Notebook[],
  preferredNotebookId?: string | null,
): { link: WikiLink; target: { notebook: Notebook; section: Section; page: Page } | null }[] {
  const out: { link: WikiLink; target: { notebook: Notebook; section: Section; page: Page } | null }[] = [];
  const seen = new Set<string>();
  for (const block of page.blocks) {
    if (block.type !== 'text') continue;
    for (const link of extractWikiLinks(block.html)) {
      const key = link.title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ link, target: resolveWikiTitle(notebooks, link.title, preferredNotebookId) });
    }
  }
  return out;
}

const STOP_WORDS = new Set([
  'aber', 'alle', 'alles', 'auch', 'beim', 'bereits', 'diese', 'dieser', 'dieses', 'durch', 'eine', 'einem', 'einen',
  'einer', 'eines', 'für', 'haben', 'hier', 'kann', 'können', 'mehr', 'nach', 'nicht', 'oder', 'ohne', 'sein', 'seine',
  'sich', 'sind', 'über', 'unter', 'vom', 'von', 'vor', 'wenn', 'werden', 'wieder', 'wird', 'wurde', 'zwischen',
  'the', 'and', 'that', 'this', 'with', 'from', 'have', 'were', 'will', 'your', 'about', 'into', 'when', 'what',
]);

function significantWords(page: Page): Set<string> {
  const raw = page.blocks
    .map((b) => {
      if (b.type === 'text') return htmlToText(b.html);
      if (b.type === 'checklist') return `${b.title ?? ''} ${b.items.map((i) => i.text).join(' ')}`;
      if (b.type === 'table') return b.rows.flat().join(' ');
      if (b.type === 'link') return b.label;
      if (b.type === 'attachment') return b.name;
      return '';
    })
    .join(' ')
    .toLowerCase();
  const set = new Set<string>();
  for (const word of raw.split(/[^a-zäöüß0-9]+/i)) {
    if (word.length >= 5 && !STOP_WORDS.has(word)) set.add(word);
  }
  return set;
}

export interface RelatedPage {
  notebook: Notebook;
  section: Section;
  page: Page;
  score: number;
  reasons: string[];
}

/**
 * Regelbasierte „verwandte Notizen“: gemeinsame Tags (3 Punkte) und gemeinsame
 * aussagekräftige Wörter (1 Punkt je Wort). Rein lokal, ohne Modell.
 */
export function findRelatedPages(notebooks: Notebook[], page: Page, limit = 6): RelatedPage[] {
  const myTags = new Set(page.tags.map((t) => t.toLowerCase()));
  const myWords = significantWords(page);
  const out: RelatedPage[] = [];
  for (const entry of livePages(notebooks)) {
    if (entry.page.id === page.id) continue;
    const reasons: string[] = [];
    let score = 0;
    const sharedTags = entry.page.tags.filter((t) => myTags.has(t.toLowerCase()));
    if (sharedTags.length) {
      score += sharedTags.length * 3;
      reasons.push(`Tags: ${sharedTags.map((t) => `#${t}`).join(' ')}`);
    }
    const otherWords = significantWords(entry.page);
    const sharedWords: string[] = [];
    for (const w of otherWords) {
      if (myWords.has(w)) {
        sharedWords.push(w);
        if (sharedWords.length >= 8) break;
      }
    }
    if (sharedWords.length) {
      score += sharedWords.length;
      reasons.push(`Begriffe: ${sharedWords.join(', ')}`);
    }
    if (score > 0) out.push({ ...entry, score, reasons });
  }
  return out
    .sort((a, b) => b.score - a.score || b.page.updatedAt - a.page.updatedAt || a.page.title.localeCompare(b.page.title, 'de'))
    .slice(0, limit);
}
