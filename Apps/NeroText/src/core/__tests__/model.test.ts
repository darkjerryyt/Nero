import { describe, expect, it } from 'vitest';
import {
  countWords,
  createEmptyDocument,
  deserializeNeroText,
  normalizeDocument,
  pageSizePx,
  plainTextFromHtml,
  sanitizeHtml,
  serializeNeroText,
} from '../model';

describe('NeroText-Dokumentmodell (.nerotext)', () => {
  it('speichert und lädt ein Dokument verlustfrei (Roundtrip)', () => {
    const doc = createEmptyDocument();
    doc.title = 'Quartalsbericht';
    doc.html = '<h1>Übersicht</h1><p>Umsatz <strong>stieg</strong> um 12 %.</p>';
    doc.header = 'Kopfzeile';
    doc.footer = 'Vertraulich';
    doc.showPageNumbers = true;
    doc.page = { format: 'Letter', orientation: 'landscape', marginMm: { top: 10, right: 15, bottom: 20, left: 25 } };
    doc.comments = [
      { id: 'k1', author: 'Alex', text: 'Bitte prüfen.', createdAt: 123456, resolved: false, quote: 'Umsatz' },
    ];

    const data = serializeNeroText(doc);
    expect(data[0]).toBe(0x50); // 'P'
    expect(data[1]).toBe(0x4b); // 'K'
    expect(data.length).toBeGreaterThan(50);

    const loaded = deserializeNeroText(data);
    expect(loaded.title).toBe('Quartalsbericht');
    expect(loaded.html).toBe(doc.html);
    expect(loaded.header).toBe('Kopfzeile');
    expect(loaded.footer).toBe('Vertraulich');
    expect(loaded.showPageNumbers).toBe(true);
    expect(loaded.page).toEqual(doc.page);
    expect(loaded.comments).toEqual(doc.comments);
  });

  it('wirft verständliche Fehler bei ungültigen Dateien', () => {
    expect(() => deserializeNeroText(new Uint8Array([1, 2, 3, 4]))).toThrow(/Keine gültige NeroText-Datei/);
    expect(() => deserializeNeroText(new TextEncoder().encode('kein zip'))).toThrow(/Keine gültige NeroText-Datei/);
  });

  it('ergänzt fehlende Felder mit sicheren Standardwerten', () => {
    const doc = normalizeDocument({ title: '   ', page: { marginMm: { top: -5, left: 999 } }, comments: 'kaputt' });
    expect(doc.title).toBe('Unbenannt');
    expect(doc.html).toBe('<p><br></p>');
    expect(doc.page.format).toBe('A4');
    expect(doc.page.marginMm.top).toBe(0);
    expect(doc.page.marginMm.left).toBe(80);
    expect(doc.comments).toEqual([]);
  });

  it('berechnet Seitengrößen für A4/Letter und Querformat', () => {
    const a4 = pageSizePx({ format: 'A4', orientation: 'portrait', marginMm: { top: 0, right: 0, bottom: 0, left: 0 } });
    expect(Math.round(a4.w)).toBe(Math.round((210 * 96) / 25.4));
    expect(Math.round(a4.h)).toBe(Math.round((297 * 96) / 25.4));
    const land = pageSizePx({ format: 'A4', orientation: 'landscape', marginMm: { top: 0, right: 0, bottom: 0, left: 0 } });
    expect(land.w).toBe(a4.h);
    expect(land.h).toBe(a4.w);
  });

  it('zählt Wörter und Zeichen', () => {
    expect(countWords('<p>Hallo Welt</p><p>Zweite Zeile</p>')).toEqual({ words: 4, chars: 20 });
    expect(countWords('')).toEqual({ words: 0, chars: 0 });
  });

  it('erzeugt Klartext mit Zeilenumbrüchen an Blockgrenzen', () => {
    const text = plainTextFromHtml('<h1>Titel</h1><p>Absatz eins</p><ul><li>A</li><li>B</li></ul>');
    expect(text).toContain('Titel');
    expect(text).toContain('Absatz eins');
    expect(text.split('\n').filter((l) => l.trim()).length).toBeGreaterThanOrEqual(4);
  });
});

describe('HTML-Bereinigung (Einfügen aus der Zwischenablage)', () => {
  it('entfernt Skripte, Ereignis-Attribute und gefährliche Links', () => {
    const dirty =
      '<p onclick="alert(1)">Text<script>alert(2)</script></p>' +
      '<img src="x" onerror="alert(3)">' +
      '<a href="javascript:alert(4)">Link</a>' +
      '<iframe src="https://example.com"></iframe>' +
      '<unknown>Bleibt als Text</unknown>';
    const clean = sanitizeHtml(dirty);
    expect(clean).not.toContain('script');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('onerror');
    expect(clean).not.toContain('javascript:');
    expect(clean).not.toContain('iframe');
    expect(clean).toContain('Text');
    expect(clean).toContain('Bleibt als Text');
  });

  it('behält erlaubte Formatierung und Bilder als Data-URL', () => {
    const clean = sanitizeHtml(
      '<p style="color: red; background-image: url(x)"><strong>Fett</strong> <em>Kursiv</em></p>' +
        '<img src="data:image/png;base64,AAAA" alt="Bild">' +
        '<table><tr><td colspan="2">Zelle</td></tr></table>',
    );
    expect(clean).toContain('color: red');
    expect(clean).not.toContain('background-image');
    expect(clean).toContain('<strong>Fett</strong>');
    expect(clean).toContain('<em>Kursiv</em>');
    expect(clean).toContain('<img src="data:image/png;base64,AAAA" alt="Bild">');
    expect(clean).toContain('colspan="2"');
  });
});
