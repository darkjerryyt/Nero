import { plainTextFromHtml } from './model';

/* ================================================================== */
/* Lesbarkeitsanalyse                                                  */
/* ================================================================== */

export interface ReadabilityStats {
  words: number;
  chars: number;
  charsNoSpaces: number;
  sentences: number;
  paragraphs: number;
  syllables: number;
  uniqueWords: number;
  avgWordsPerSentence: number;
  avgSyllablesPerWord: number;
  /** Flesch-Reading-Ease (deutsch oder englisch). */
  flesch: number;
  fleschLabel: string;
  /** Geschätzte Lesezeit in Minuten (200 Wörter/Minute). */
  readingMinutes: number;
  /** Geschätzte Sprechdauer in Minuten (130 Wörter/Minute). */
  speakingMinutes: number;
}

/** Grobe Silbenzählung über Vokalgruppen (deutsch/englisch). */
export function countSyllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-zäöüßéèêáàâóòôíìîúùû]/g, '');
  if (!w) return 0;
  const groups = w.match(/[aeiouyäöüéèêáàâóòôíìîúùû]+/g);
  const n = groups ? groups.length : 1;
  return Math.max(1, n);
}

export function analyzeText(text: string, lang: 'de' | 'en' = 'de'): ReadabilityStats {
  const clean = String(text || '').replace(/\u00a0/g, ' ').trim();
  const paragraphs = clean ? clean.split(/\n+/).map((p) => p.trim()).filter(Boolean).length : 0;
  const words = clean ? (clean.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) ?? []) : [];
  const wordCount = words.length;
  const sentences = clean
    ? clean
        .split(/[.!?…]+(?:\s|$)/)
        .map((s) => s.trim())
        .filter((s) => /[\p{L}\p{N}]/u.test(s)).length || (wordCount ? 1 : 0)
    : 0;
  const charsNoSpaces = clean.replace(/\s/g, '').length;
  const syllables = words.reduce((sum, w) => sum + countSyllables(w), 0);
  const uniqueWords = new Set(words.map((w) => w.toLowerCase())).size;
  const avgWordsPerSentence = sentences ? wordCount / sentences : 0;
  const avgSyllablesPerWord = wordCount ? syllables / wordCount : 0;
  const raw = lang === 'en'
    ? 206.835 - 1.015 * avgWordsPerSentence - 84.6 * avgSyllablesPerWord
    : 180 - avgWordsPerSentence - 58.5 * avgSyllablesPerWord;
  const flesch = Math.round(Math.max(0, Math.min(100, raw)) * 10) / 10;
  let label = 'Kein Text';
  if (wordCount > 0) {
    if (lang === 'en') {
      label = flesch >= 90 ? 'Sehr leicht' : flesch >= 80 ? 'Leicht' : flesch >= 70 ? 'Einfach' : flesch >= 60 ? 'Standard' : flesch >= 50 ? 'Etwas schwer' : flesch >= 30 ? 'Schwer' : 'Sehr schwer';
    } else {
      label = flesch >= 80 ? 'Sehr leicht' : flesch >= 70 ? 'Leicht' : flesch >= 60 ? 'Mittel' : flesch >= 50 ? 'Etwas schwer' : flesch >= 30 ? 'Schwer' : 'Sehr schwer';
    }
  }
  return {
    words: wordCount,
    chars: clean.length,
    charsNoSpaces,
    sentences,
    paragraphs,
    syllables,
    uniqueWords,
    avgWordsPerSentence: Math.round(avgWordsPerSentence * 10) / 10,
    avgSyllablesPerWord: Math.round(avgSyllablesPerWord * 100) / 100,
    flesch,
    fleschLabel: label,
    readingMinutes: Math.ceil(wordCount / 200),
    speakingMinutes: Math.ceil(wordCount / 130),
  };
}

export function analyzeHtml(html: string, lang: 'de' | 'en' = 'de'): ReadabilityStats {
  return analyzeText(plainTextFromHtml(html), lang);
}

/* ================================================================== */
/* Barrierefreiheitsprüfung                                            */
/* ================================================================== */

export type AccessibilitySeverity = 'error' | 'warning' | 'info';

export interface AccessibilityIssue {
  severity: AccessibilitySeverity;
  rule: string;
  message: string;
  detail?: string;
}

/**
 * Prüft das Dokument-HTML auf häufige Barrierefreiheitsprobleme:
 * fehlende Bild-Alternativen, leere/übersprungene Überschriften, Tabellen ohne Kopfzeile,
 * nichtssagende Linktexte, leere Links.
 */
export function checkAccessibility(html: string): AccessibilityIssue[] {
  const issues: AccessibilityIssue[] = [];
  if (typeof DOMParser === 'undefined') return issues;
  const doc = new DOMParser().parseFromString(`<div id="a11y-root">${html || ''}</div>`, 'text/html');
  const root = doc.getElementById('a11y-root');
  if (!root) return issues;

  root.querySelectorAll('img').forEach((img) => {
    if (!img.hasAttribute('alt')) {
      issues.push({
        severity: 'error',
        rule: 'bild-alt',
        message: 'Bild ohne Alternativtext',
        detail: (img.getAttribute('src') || '').slice(0, 60),
      });
    } else if ((img.getAttribute('alt') || '').trim() === '' && !img.hasAttribute('data-decorative')) {
      issues.push({ severity: 'info', rule: 'bild-alt-leer', message: 'Bild mit leerem Alternativtext (nur für rein dekorative Bilder richtig)' });
    }
  });

  let previousLevel = 0;
  root.querySelectorAll('h1,h2,h3,h4,h5,h6').forEach((h) => {
    if (h.closest('.nero-toc,.nero-caption-index')) return;
    const level = Number(h.tagName[1]);
    const text = (h.textContent || '').trim();
    if (!text) {
      issues.push({ severity: 'warning', rule: 'ueberschrift-leer', message: `Leere Überschrift (${h.tagName})` });
    }
    if (previousLevel > 0 && level > previousLevel + 1) {
      issues.push({
        severity: 'warning',
        rule: 'ueberschrift-ebene',
        message: `Übersprungenene Überschriftsebene: von H${previousLevel} auf H${level}`,
        detail: text.slice(0, 60),
      });
    }
    if (text) previousLevel = level;
  });

  root.querySelectorAll('table').forEach((table, idx) => {
    if (!table.querySelector('th')) {
      issues.push({
        severity: 'warning',
        rule: 'tabelle-kopfzeile',
        message: `Tabelle ${idx + 1} hat keine Kopfzeilen-Zellen (th)`,
      });
    }
  });

  const vague = /^(hier|klick hier|click here|mehr|more|link|hier klicken)$/i;
  root.querySelectorAll('a').forEach((a) => {
    const text = (a.textContent || '').trim();
    if (!text && !a.querySelector('img')) {
      issues.push({ severity: 'warning', rule: 'link-leer', message: 'Link ohne Linktext' });
    } else if (vague.test(text)) {
      issues.push({ severity: 'warning', rule: 'link-text', message: `Nichtssagender Linktext: „${text}“`, detail: a.getAttribute('href') || '' });
    }
  });

  root.querySelectorAll('[style]').forEach((el) => {
    const style = el.getAttribute('style') || '';
    const m = /font-size:\s*([\d.]+)px/i.exec(style);
    if (m && Number(m[1]) > 0 && Number(m[1]) < 9) {
      issues.push({ severity: 'info', rule: 'schriftgroesse', message: `Sehr kleine Schrift (${m[1]} px)`, detail: (el.textContent || '').slice(0, 40) });
    }
  });

  return issues;
}
