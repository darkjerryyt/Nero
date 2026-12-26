// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { outlineFromHtml } from '@nero/platform';
import { presentationFromOutline, slidesFromOutline, THEMES } from './model';
import type { TextElement } from './types';

const DOC_HTML = `
  <h1>Jahresbericht 2026</h1>
  <p>Ein kurzer Einstieg in das Dokument.</p>
  <h2>Umsatz</h2>
  <p>Der Umsatz ist gestiegen.</p>
  <ul><li>Punkt eins</li><li>Punkt zwei</li></ul>
  <h2>Zahlen</h2>
  <table><tr><th>Monat</th><th>Wert</th></tr><tr><td>Jan</td><td>10</td></tr></table>
`;

describe('Zusammenarbeit NeroText → NeroSlides', () => {
  it('wandelt ein NeroText-HTML in Gliederung und Folien um', () => {
    const outline = outlineFromHtml(DOC_HTML);
    expect(outline.title).toBe('Jahresbericht 2026');
    const headings = outline.sections.map((s) => s.heading);
    expect(headings).toContain('Umsatz');
    expect(headings).toContain('Zahlen');
    const umsatz = outline.sections.find((s) => s.heading === 'Umsatz')!;
    expect(umsatz.bullets).toContain('Der Umsatz ist gestiegen.');
    expect(umsatz.bullets).toContain('Punkt eins');
    expect(umsatz.bullets).toContain('Punkt zwei');
    const zahlen = outline.sections.find((s) => s.heading === 'Zahlen')!;
    expect(zahlen.bullets.some((b) => b.includes('Monat | Wert'))).toBe(true);

    const theme = THEMES[0];
    const slides = slidesFromOutline(outline, theme);
    expect(slides.length).toBeGreaterThanOrEqual(3);
    const texts = slides.flatMap((s) =>
      s.elements.filter((e): e is TextElement => e.kind === 'text').map((e) => e.text),
    );
    expect(texts.some((t) => t.includes('Jahresbericht 2026'))).toBe(true);
    expect(texts.some((t) => t.includes('Punkt eins'))).toBe(true);
    expect(texts.some((t) => t.includes('Monat | Wert'))).toBe(true);
    // Jede erzeugte Folie ist sichtbar gefüllt
    for (const s of slides) expect(s.elements.length).toBeGreaterThan(0);
  });

  it('behandelt leere Dokumente ohne Absturz', () => {
    const outline = outlineFromHtml('');
    const pres = presentationFromOutline(outline);
    expect(pres.slides.length).toBe(1);
    expect(pres.title).toBe('Präsentation');
  });
});
