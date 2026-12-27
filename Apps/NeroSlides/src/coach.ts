import { uid } from '@nero/platform';
import { clone, createSlide, newTextElement } from './model';
import type { Presentation, Slide, SlideElement, SlideTheme, TextElement } from './types';

/* ------------------------------------------------------------------ */
/* Farben und Kontrast                                                 */
/* ------------------------------------------------------------------ */

export interface RGB {
  r: number;
  g: number;
  b: number;
}

export function parseColor(input: string | undefined | null): RGB | null {
  if (!input) return null;
  const c = String(input).trim().toLowerCase();
  const named: Record<string, RGB> = {
    white: { r: 255, g: 255, b: 255 },
    black: { r: 0, g: 0, b: 0 },
    red: { r: 255, g: 0, b: 0 },
    green: { r: 0, g: 128, b: 0 },
    blue: { r: 0, g: 0, b: 255 },
  };
  if (named[c]) return named[c];
  const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(c);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split('').map((x) => x + x).join('');
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(c);
  if (rgb) {
    return {
      r: Math.max(0, Math.min(255, Number(rgb[1]))),
      g: Math.max(0, Math.min(255, Number(rgb[2]))),
      b: Math.max(0, Math.min(255, Number(rgb[3]))),
    };
  }
  return null;
}

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(color: string): number | null {
  const rgb = parseColor(color);
  if (!rgb) return null;
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

/** WCAG-Kontrastverhältnis (1 bis 21) oder null bei nicht lesbaren Farben. */
export function contrastRatio(foreground: string, background: string): number | null {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  if (a == null || b == null) return null;
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

/* ------------------------------------------------------------------ */
/* Textstatistik                                                       */
/* ------------------------------------------------------------------ */

export function wordCount(text: string): number {
  const t = String(text || '').trim();
  return t ? t.split(/\s+/).filter(Boolean).length : 0;
}

export function slideTextElements(slide: Slide): TextElement[] {
  return slide.elements.filter((e): e is TextElement => e.kind === 'text' && !!e.text.trim());
}

export function slideTitle(slide: Slide): string {
  const texts = slideTextElements(slide);
  const heading = texts
    .slice()
    .sort((a, b) => b.fontSize - a.fontSize || a.y - b.y)[0];
  return (heading?.text || '').split('\n')[0].trim().slice(0, 80);
}

export function slideBullets(slide: Slide): string[] {
  const texts = slideTextElements(slide);
  const title = slideTitle(slide);
  const out: string[] = [];
  for (const t of texts) {
    const lines = t.text.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 1 && lines[0] === title) continue;
    if (!t.bullets && lines.length === 1) {
      if (lines[0] !== title) out.push(lines[0]);
      continue;
    }
    for (const l of lines) {
      if (l !== title) out.push(l.replace(/^[•\-–]\s*/, ''));
    }
  }
  return out;
}

function slideBackground(pres: Presentation, slide: Slide): string {
  return slide.background || pres.master?.background || pres.theme.bg;
}

/* ------------------------------------------------------------------ */
/* Analyse / Präsentationscoach                                        */
/* ------------------------------------------------------------------ */

export type FindingSeverity = 'info' | 'warn' | 'error';
export type FindingCategory = 'text' | 'font' | 'contrast' | 'title' | 'consistency' | 'time';
export type CoachFix = 'split' | 'fonts' | 'title';

export interface CoachFinding {
  id: string;
  severity: FindingSeverity;
  category: FindingCategory;
  slideIndex: number;
  message: string;
  hint?: string;
  fix?: CoachFix;
}

export interface PresentationStats {
  slideCount: number;
  wordCount: number;
  estimatedMinutes: number;
  maxWordsOnSlide: number;
  minFontSize: number | null;
  sections: number;
  slidesWithoutNotes: number;
  animations: number;
}

export interface PresentationAnalysis {
  findings: CoachFinding[];
  stats: PresentationStats;
  /** 0 (sehr verbesserungswürdig) bis 100 (sehr gut). */
  score: number;
}

const MAX_LINES = 7;
const MAX_WORDS = 70;

export function analyzePresentation(pres: Presentation): PresentationAnalysis {
  const findings: CoachFinding[] = [];
  const allFonts = new Set<string>();
  const allColors = new Set<string>();
  let totalWords = 0;
  let minFont: number | null = null;
  let maxWordsOnSlide = 0;
  let slidesWithoutNotes = 0;
  let animations = 0;

  pres.slides.forEach((slide, index) => {
    const texts = slideTextElements(slide);
    const bg = slideBackground(pres, slide);
    const words = texts.reduce((sum, t) => sum + wordCount(t.text), 0);
    const lineCount = texts.reduce(
      (sum, t) => sum + t.text.split('\n').filter((l) => l.trim()).length,
      0,
    );
    const bulletLines = texts.reduce(
      (sum, t) => sum + (t.bullets ? t.text.split('\n').filter((l) => l.trim()).length : 0),
      0,
    );
    totalWords += words;
    maxWordsOnSlide = Math.max(maxWordsOnSlide, words);
    if (!slide.notes.trim()) slidesWithoutNotes += 1;
    animations += slide.elements.reduce((n, el) => n + (el.animations?.length || (el.animation && el.animation.type !== 'none' ? 1 : 0)), 0);

    // Zu viel Text
    if (words > 110 || bulletLines > 10) {
      findings.push({
        id: `text-${index}`,
        severity: 'error',
        category: 'text',
        slideIndex: index,
        message: `Folie ${index + 1} ist zu voll: ${words} Wörter, ${lineCount} Zeilen.`,
        hint: 'Teile den Inhalt auf zwei Folien auf oder kürze auf die Kernaussagen.',
        fix: 'split',
      });
    } else if (words > MAX_WORDS || bulletLines > MAX_LINES || lineCount > 9) {
      findings.push({
        id: `text-${index}`,
        severity: 'warn',
        category: 'text',
        slideIndex: index,
        message: `Folie ${index + 1} enthält viel Text (${words} Wörter, ${lineCount} Zeilen).`,
        hint: `Empfehlung: höchstens ${MAX_LINES} Zeilen bzw. ${MAX_WORDS} Wörter pro Folie.`,
        fix: 'split',
      });
    }

    // Kleine Schrift
    const smallest = texts.reduce<TextElement | null>((min, t) => (!min || t.fontSize < min.fontSize ? t : min), null);
    if (smallest && smallest.fontSize < 14) {
      minFont = minFont == null ? smallest.fontSize : Math.min(minFont, smallest.fontSize);
      findings.push({
        id: `font-${index}`,
        severity: 'warn',
        category: 'font',
        slideIndex: index,
        message: `Folie ${index + 1} verwendet sehr kleine Schrift (${Math.round(smallest.fontSize)} px).`,
        hint: 'Für Vorträge sind mindestens 18 px für Fließtext und 28 px für Überschriften empfehlenswert.',
        fix: 'fonts',
      });
    } else if (smallest) {
      minFont = minFont == null ? smallest.fontSize : Math.min(minFont, smallest.fontSize);
    }

    // Kontrast
    let worst: { ratio: number; color: string; size: number } | null = null;
    for (const t of texts) {
      const ratio = contrastRatio(t.color, bg);
      if (ratio == null) continue;
      const threshold = t.fontSize >= 24 || (t.bold && t.fontSize >= 18.66) ? 3 : 4.5;
      if (ratio < threshold && (!worst || ratio < worst.ratio)) {
        worst = { ratio, color: t.color, size: t.fontSize };
      }
    }
    if (worst) {
      findings.push({
        id: `contrast-${index}`,
        severity: worst.ratio < 3 ? 'warn' : 'info',
        category: 'contrast',
        slideIndex: index,
        message: `Folie ${index + 1}: schwacher Textkontrast (${worst.ratio.toFixed(1)}:1, Schrift ${worst.color}).`,
        hint: 'Dunkleren bzw. helleren Text oder eine kontrastreichere Hintergrundfarbe wählen (Ziel ≥ 4,5:1).',
      });
    }

    // Titel
    const hasTitle = texts.some((t) => t.y < 190 && t.fontSize >= 28);
    if (!hasTitle && slide.layout !== 'blank' && texts.length > 0) {
      findings.push({
        id: `title-${index}`,
        severity: 'info',
        category: 'title',
        slideIndex: index,
        message: `Folie ${index + 1} hat keine erkennbare Überschrift.`,
        hint: 'Eine klare Überschrift hilft dem Publikum, die Aussage einzuordnen.',
        fix: 'title',
      });
    }

    // Geschätzte Lesedauer dieser Folie
    const readingSeconds = words / 2.2 + (words > 0 ? 2 : 0);
    if (readingSeconds > 60) {
      findings.push({
        id: `time-${index}`,
        severity: 'warn',
        category: 'time',
        slideIndex: index,
        message: `Folie ${index + 1} braucht ca. ${Math.round(readingSeconds)} s Lesezeit.`,
        hint: 'Kürze den Text, damit das Publikum zuhören statt lesen muss.',
      });
    }

    for (const t of texts) {
      allFonts.add((t.fontFamily || pres.theme.bodyFont || 'Standard').split(',')[0].replace(/['"]/g, '').trim());
      allColors.add(t.color.toLowerCase());
    }

    // Inkonsistente Schriftgrößen bei Aufzählungen auf derselben Folie
    const bulletSizes = new Set(
      texts.filter((t) => t.bullets).map((t) => Math.round(t.fontSize)),
    );
    if (bulletSizes.size > 1) {
      const sizes = Array.from(bulletSizes).sort((a, b) => a - b);
      if (sizes[sizes.length - 1] - sizes[0] >= 6) {
        findings.push({
          id: `consistency-${index}`,
          severity: 'info',
          category: 'consistency',
          slideIndex: index,
          message: `Folie ${index + 1}: unterschiedliche Schriftgrößen für Aufzählungen (${sizes.join(' / ')} px).`,
          hint: 'Einheitliche Textgrößen wirken ruhiger und professioneller.',
        });
      }
    }
  });

  if (allFonts.size > 2) {
    findings.push({
      id: 'fonts-deck',
      severity: 'info',
      category: 'consistency',
      slideIndex: -1,
      message: `Die Präsentation nutzt ${allFonts.size} verschiedene Schriftarten.`,
      hint: 'Zwei Schriftarten (Überschrift + Fließtext) genügen meist.',
    });
  }
  if (allColors.size > 5) {
    findings.push({
      id: 'colors-deck',
      severity: 'info',
      category: 'consistency',
      slideIndex: -1,
      message: `Die Präsentation nutzt ${allColors.size} verschiedene Textfarben.`,
      hint: 'Eine kleine, konsistente Farbpalette stärkt den Wiedererkennungswert.',
    });
  }
  if (slidesWithoutNotes > 0) {
    findings.push({
      id: 'notes-deck',
      severity: 'info',
      category: 'consistency',
      slideIndex: -1,
      message: `${slidesWithoutNotes} Folie(n) haben noch keine Sprechernotizen.`,
      hint: 'Mit „Sprechernotizen generieren“ entstehen erste Stichpunkte für den Vortrag.',
    });
  }
  if (pres.slides.length > 0 && animations === 0) {
    findings.push({
      id: 'anim-deck',
      severity: 'info',
      category: 'consistency',
      slideIndex: -1,
      message: 'Es sind noch keine Animationen gesetzt.',
      hint: 'Dezente Einblendungen lenken den Blick, ohne abzulenken.',
    });
  }

  let score = 100;
  for (const f of findings) score -= f.severity === 'error' ? 12 : f.severity === 'warn' ? 5 : 2;
  score = Math.max(0, Math.min(100, score));

  return {
    findings,
    score,
    stats: {
      slideCount: pres.slides.length,
      wordCount: totalWords,
      estimatedMinutes: Math.round((totalWords / 130) * 10) / 10,
      maxWordsOnSlide,
      minFontSize: minFont,
      sections: new Set(pres.slides.map((s) => s.section || '').filter(Boolean)).size,
      slidesWithoutNotes,
      animations,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Automatische Verbesserungen                                         */
/* ------------------------------------------------------------------ */

/** Erzeugt regelbasierte Sprechernotizen je Folie (ohne Cloud/KI-Dienst). */
export function suggestSpeakerNotes(pres: Presentation): string[] {
  return pres.slides.map((slide, index) => {
    const title = slideTitle(slide);
    const bullets = slideBullets(slide).slice(0, 4);
    const lines: string[] = [];
    if (index === 0) {
      lines.push(`Begrüßung: Publikum willkommen heißen und das Thema „${title || pres.title}“ vorstellen.`);
    } else if (title) {
      lines.push(`Übergang zu „${title}“: kurz den Zusammenhang zur vorherigen Folie herstellen.`);
    } else {
      lines.push('Kernaussage dieser Folie in einem Satz nennen.');
    }
    for (const b of bullets) {
      const clean = b.replace(/\s+/g, ' ').trim();
      if (clean) lines.push(`• ${clean} – kurz erläutern und ein Beispiel nennen.`);
    }
    if (!bullets.length) {
      lines.push('Die wichtigste Aussage der Folie betonen und Zeit für Rückfragen lassen.');
    }
    if (index === pres.slides.length - 1) {
      lines.push('Abschluss: Kernbotschaft zusammenfassen und zum nächsten Schritt überleiten.');
    }
    return lines.join('\n');
  });
}

/** Füllt fehlende Sprechernotizen; mit overwrite=true werden alle Notizen ersetzt. */
export function fillSpeakerNotes(pres: Presentation, overwrite = false): Presentation {
  const suggestions = suggestSpeakerNotes(pres);
  let changed = false;
  const slides = pres.slides.map((slide, i) => {
    if (slide.notes.trim() && !overwrite) return slide;
    if (slide.notes === suggestions[i]) return slide;
    changed = true;
    return { ...slide, notes: suggestions[i] };
  });
  return changed ? { ...pres, slides } : pres;
}

/** Erstellt eine Folie mit den Kernaussagen (Abschnitte bzw. Folientitel). */
export function buildSummarySlide(pres: Presentation): Slide {
  const theme = clone(pres.theme);
  const sectionNames = Array.from(new Set(pres.slides.map((s) => (s.section || '').trim()).filter(Boolean)));
  let points: string[];
  if (sectionNames.length >= 2) {
    points = sectionNames.slice(0, 6).map((name) => {
      const count = pres.slides.filter((s) => (s.section || '').trim() === name).length;
      return `${name} (${count} ${count === 1 ? 'Folie' : 'Folien'})`;
    });
  } else {
    points = pres.slides
      .map((s) => slideTitle(s))
      .filter(Boolean)
      .filter((t, i, arr) => arr.indexOf(t) === i)
      .slice(0, 6);
  }
  if (!points.length) points = ['Kernaussagen der Präsentation'];
  if (points.length < 3) {
    for (let i = 0; i < pres.slides.length && points.length < 3; i++) {
      const b = slideBullets(pres.slides[i])[0];
      if (b && !points.includes(b)) points.push(b);
    }
  }
  const base = createSlide('titleContent', theme);
  const heading = base.elements.find((e): e is TextElement => e.kind === 'text' && e.fontSize >= 40);
  const bodyText = base.elements.filter((e): e is TextElement => e.kind === 'text').find((e) => e.id !== heading?.id);
  const elements: SlideElement[] = base.elements.map((el) => {
    if (el.kind !== 'text') return el;
    if (heading && el.id === heading.id) return { ...el, text: 'Zusammenfassung' };
    if (bodyText && el.id === bodyText.id) return { ...el, text: points.join('\n'), bullets: true, fontSize: points.length > 4 ? 24 : 28 };
    return el;
  });
  return {
    ...base,
    section: 'Zusammenfassung',
    notes: 'Die Kernaussagen der Präsentation bündeln und einen Ausblick auf die nächsten Schritte geben.',
    transition: { type: 'fade', durationMs: 450 },
    elements,
  };
}

/** Teilt übervolle Aufzählungstexte auf fortgesetzte Folien auf (max. `maxLines` Zeilen je Folie). */
export function distributeText(pres: Presentation, slideIndex: number, maxLines = 6): Presentation {
  const slide = pres.slides[slideIndex];
  if (!slide) return pres;
  const limit = Math.max(2, Math.min(12, Math.round(maxLines) || 6));
  const candidates = slide.elements.filter(
    (e): e is TextElement => e.kind === 'text' && e.text.includes('\n') && e.text.split('\n').filter((l) => l.trim()).length > limit,
  );
  if (!candidates.length) return pres;
  const target = candidates.sort((a, b) => b.text.length - a.text.length)[0];
  const lines = target.text.split('\n');
  const chunks: string[][] = [];
  for (let i = 0; i < lines.length; i += limit) chunks.push(lines.slice(i, i + limit));
  if (chunks.length <= 1) return pres;

  const sectionName = slide.section;
  const title = slideTitle(slide);
  const continuationSlides: Slide[] = [];
  for (let c = 1; c < chunks.length; c++) {
    const copy = clone(slide);
    copy.id = uid('sl');
    copy.section = sectionName;
    copy.notes = '';
    copy.elements = copy.elements.map((el) => {
      let next: SlideElement = { ...el, id: uid('el') };
      if (next.kind === 'text' && next.id !== undefined && el.id === target.id) {
        next = { ...next, text: chunks[c].join('\n') };
      } else if (next.kind === 'text' && title && next.text.trim() === title) {
        next = { ...next, text: `${title} (Fortsetzung ${c + 1})` };
      }
      return next;
    });
    continuationSlides.push(copy);
  }
  const firstSlide: Slide = {
    ...slide,
    elements: slide.elements.map((el) =>
      el.id === target.id ? ({ ...el, text: chunks[0].join('\n') } as SlideElement) : el,
    ),
  };
  const slides = pres.slides.slice();
  slides.splice(slideIndex, 1, firstSlide, ...continuationSlides);
  return { ...pres, slides };
}

/** Hebt zu kleine Schriftgrößen auf einer Folie an (Fließtext mindestens 18 px, Titel 28 px). */
export function fixSmallFonts(pres: Presentation, slideIndex: number): Presentation {
  const slide = pres.slides[slideIndex];
  if (!slide) return pres;
  let changed = false;
  const elements = slide.elements.map((el) => {
    if (el.kind !== 'text') return el;
    const min = el.fontSize >= 24 ? 28 : 18;
    if (el.fontSize >= min) return el;
    changed = true;
    return { ...el, fontSize: Math.min(min, el.fontSize >= 24 ? 28 : 18) };
  });
  if (!changed) return pres;
  const slides = pres.slides.slice();
  slides[slideIndex] = { ...slide, elements };
  return { ...pres, slides };
}

/** Ergänzt auf einer Folie eine Überschrift, falls keine erkennbare vorhanden ist. */
export function addSlideTitle(pres: Presentation, slideIndex: number): Presentation {
  const slide = pres.slides[slideIndex];
  if (!slide) return pres;
  if (slideTextElements(slide).some((t) => t.y < 190 && t.fontSize >= 28)) return pres;
  const titleEl = newTextElement(pres.theme, {
    x: 70,
    y: 42,
    w: 1140,
    h: 82,
    text: 'Folientitel',
    fontSize: 42,
    bold: true,
    color: pres.theme.text,
    fontFamily: pres.theme.headingFont,
    valign: 'middle',
  });
  const slides = pres.slides.slice();
  slides[slideIndex] = { ...slide, elements: [titleEl, ...slide.elements] };
  return { ...pres, slides };
}

/** Kurze textliche Zusammenfassung der Präsentation für Dialog, Zwischenablage oder Export. */
export function summarizePresentation(pres: Presentation): string {
  const stats = analyzePresentation(pres).stats;
  const lines: string[] = [`${pres.title} – ${stats.slideCount} Folien, ca. ${stats.wordCount} Wörter`];
  let currentSection = '';
  pres.slides.forEach((slide, i) => {
    const sec = (slide.section || '').trim();
    if (sec && sec !== currentSection) {
      currentSection = sec;
      lines.push(`\nAbschnitt: ${sec}`);
    }
    const title = slideTitle(slide) || `Folie ${i + 1}`;
    const bullets = slideBullets(slide).slice(0, 3);
    lines.push(`${i + 1}. ${title}${bullets.length ? ` – ${bullets.join('; ')}` : ''}`);
  });
  return lines.join('\n');
}

export type { SlideTheme };
