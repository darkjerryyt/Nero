import { uid } from '@nero/platform';
import type { Flashcard, Notebook, Page } from './types';

/* ------------------------------------------------------------------ */
/* Lernkarten: Erzeugung, Leitner-Fächer und Abfrage                   */
/* ------------------------------------------------------------------ */

const BOX_MAX = 5;
const BOX_MIN = 1;
const MAX_FRONT_LEN = 140;
const MAX_BACK_LEN = 600;

function decodeEntities(text: string): string {
  const map: Record<string, string> = {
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
  return text
    .replace(/&(?:amp|lt|gt|quot|#39|nbsp|auml|ouml|uuml|Auml|Ouml|Uuml|szlig);/g, (m) => map[m] ?? m)
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

/** Wandelt ein Textblock-HTML in Zeilen um (Absätze, Überschriften, Listenpunkte). */
export function htmlToLines(html: string): string[] {
  const withBreaks = (html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(withBreaks)
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

export interface QaPair {
  front: string;
  back: string;
}

function cleanFront(s: string): string {
  return s.replace(/^[-*•]\s*/, '').trim().slice(0, MAX_FRONT_LEN);
}

function cleanBack(s: string): string {
  return s.trim().slice(0, MAX_BACK_LEN);
}

/**
 * Erkennt Lernkarten aus einer Seite:
 *  - „Begriff: Definition“ (Doppelpunkt mit Leerzeichen, keine URL)
 *  - „Frage? Antwort“ (Fragezeichen mit folgendem Text)
 *  - Überschrift + folgender Abschnitt (bis zur nächsten Überschrift)
 */
export function extractQaPairsFromPage(page: Page): QaPair[] {
  const pairs: QaPair[] = [];
  for (const block of page.blocks) {
    if (block.type !== 'text') continue;
    const html = block.html || '';
    // 1) Überschrift + folgender Abschnitt
    const segments = html.split(/(?=<h[1-3][\s>])/i);
    for (const seg of segments) {
      const hm = /^<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/i.exec(seg);
      if (!hm) continue;
      const title = decodeEntities(hm[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
      if (!title) continue;
      const rest = decodeEntities(
        seg
          .slice(hm[0].length)
          .replace(/<br\s*\/?>/gi, ' ')
          .replace(/<\/(p|div|li|h[1-6]|tr|blockquote)>/gi, ' ')
          .replace(/<[^>]+>/g, ' '),
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (rest.length >= 4) pairs.push({ front: cleanFront(title), back: cleanBack(rest) });
    }
    // 2) Zeilenbasierte Muster
    for (const line of htmlToLines(html)) {
      if (/^https?:\/\//i.test(line)) continue;
      const colon = /^(.{2,120}?)\s*:\s+(\S.{1,})$/u.exec(line);
      if (colon && !/^https?$/i.test(colon[1].trim()) && !/^[a-zäöüß0-9.-]+\.[a-z]{2,}$/i.test(colon[1].trim())) {
        pairs.push({ front: cleanFront(colon[1]), back: cleanBack(colon[2]) });
        continue;
      }
      const q = /^(.{3,160}?\?)\s+(\S.{1,})$/u.exec(line);
      if (q) {
        pairs.push({ front: cleanFront(q[1]), back: cleanBack(q[2]) });
        continue;
      }
      const equals = /^(.{2,80}?)\s*=\s*(.{2,})$/u.exec(line);
      if (equals) pairs.push({ front: cleanFront(equals[1]), back: cleanBack(equals[2]) });
    }
  }
  const seen = new Set<string>();
  return pairs.filter((p) => {
    const key = p.front.toLowerCase();
    if (!p.front || !p.back || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function generateFlashcardsFromPage(
  page: Page,
  existingFronts: Iterable<string> = [],
  now = Date.now(),
): Flashcard[] {
  const seen = new Set<string>(Array.from(existingFronts, (f) => f.toLowerCase()));
  const out: Flashcard[] = [];
  for (const pair of extractQaPairsFromPage(page)) {
    const key = pair.front.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: uid('card'),
      front: pair.front,
      back: pair.back,
      box: 1,
      createdAt: now,
      lastReviewedAt: null,
      correctCount: 0,
      wrongCount: 0,
      sourcePageId: page.id,
    });
  }
  return out;
}

export function generateFlashcardsFromNotebook(notebook: Notebook, now = Date.now()): Flashcard[] {
  const seen = new Set<string>((notebook.flashcards ?? []).map((c) => c.front.toLowerCase()));
  const out: Flashcard[] = [];
  for (const sec of notebook.sections) {
    for (const page of sec.pages) {
      if (page.deletedAt) continue;
      for (const card of generateFlashcardsFromPage(page, seen, now)) {
        seen.add(card.front.toLowerCase());
        out.push(card);
      }
    }
  }
  return out;
}

export function normalizeFlashcard(raw: any): Flashcard | null {
  if (!raw || typeof raw !== 'object') return null;
  const front = typeof raw.front === 'string' ? raw.front.trim().slice(0, MAX_FRONT_LEN) : '';
  const back = typeof raw.back === 'string' ? raw.back.trim().slice(0, MAX_BACK_LEN) : '';
  if (!front || !back) return null;
  const boxNum = Number(raw.box);
  const box = (Number.isFinite(boxNum) ? Math.min(BOX_MAX, Math.max(BOX_MIN, Math.trunc(boxNum))) : 1) as Flashcard['box'];
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : uid('card'),
    front,
    back,
    box,
    createdAt: typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
    lastReviewedAt: typeof raw.lastReviewedAt === 'number' && Number.isFinite(raw.lastReviewedAt) ? raw.lastReviewedAt : null,
    correctCount: typeof raw.correctCount === 'number' && raw.correctCount >= 0 ? Math.trunc(raw.correctCount) : 0,
    wrongCount: typeof raw.wrongCount === 'number' && raw.wrongCount >= 0 ? Math.trunc(raw.wrongCount) : 0,
    sourcePageId: typeof raw.sourcePageId === 'string' ? raw.sourcePageId : undefined,
  };
}

/**
 * Leitner-Regel: richtige Antwort → ein Fach höher (max. 5); falsche → zurück in Fach 1.
 * Liefert eine neue Karte (unveränderliche Aktualisierung).
 */
export function reviewFlashcard(card: Flashcard, correct: boolean, now = Date.now()): Flashcard {
  const box = correct ? (Math.min(BOX_MAX, card.box + 1) as Flashcard['box']) : (BOX_MIN as Flashcard['box']);
  return {
    ...card,
    box,
    lastReviewedAt: now,
    correctCount: (card.correctCount ?? 0) + (correct ? 1 : 0),
    wrongCount: (card.wrongCount ?? 0) + (correct ? 0 : 1),
  };
}

/** Fällige Karten: Fach 1 zuerst, innerhalb des Fachs die am längsten nicht geübten. */
export function sortStudyQueue(cards: Flashcard[]): Flashcard[] {
  return cards.slice().sort((a, b) => {
    if (a.box !== b.box) return a.box - b.box;
    const ar = a.lastReviewedAt ?? 0;
    const br = b.lastReviewedAt ?? 0;
    if (ar !== br) return ar - br;
    return (a.createdAt ?? 0) - (b.createdAt ?? 0);
  });
}

export function flashcardStats(cards: Flashcard[]): { total: number; mastered: number; boxes: Record<1 | 2 | 3 | 4 | 5, number> } {
  const boxes: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const c of cards) boxes[c.box]++;
  return { total: cards.length, mastered: boxes[5], boxes };
}
