import { describe, expect, it } from 'vitest';
import { buildPrintHtml } from '../print';
import { createEmptyDocument } from '../model';

describe('Druck- und PDF-Vorlage', () => {
  it('erzeugt eigenständiges HTML mit Seiten, Kopf-/Fußzeile und Seitenzahlen', () => {
    const doc = createEmptyDocument();
    doc.title = 'Test <Dokument>';
    doc.header = 'Kopfzeile';
    doc.footer = 'Fußzeile';
    doc.showPageNumbers = true;

    const html = buildPrintHtml(doc, [['<h1>Seite 1</h1>'], ['<p>Seite 2</p>']]);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('@page { size: 210mm 297mm; margin: 0; }');
    expect(html).toContain('Test &lt;Dokument&gt;');
    expect(html).toContain('Kopfzeile');
    expect(html).toContain('Fußzeile');
    expect(html).toContain('Seite 1 von 2');
    expect(html).toContain('Seite 2 von 2');
    expect(html).toContain('<h1>Seite 1</h1>');
    expect(html).not.toContain('<script');
  });

  it('beachtet Querformat und Seitenränder', () => {
    const doc = createEmptyDocument();
    doc.page.orientation = 'landscape';
    doc.page.format = 'Letter';
    doc.page.marginMm = { top: 10, right: 12, bottom: 14, left: 16 };
    const html = buildPrintHtml(doc, [['<p>x</p>']]);
    expect(html).toContain('@page { size: 279.4mm 215.9mm; margin: 0; }');
    expect(html).toContain('padding:10mm 12mm 14mm 16mm;');
    expect(html).not.toContain('Seite 1 von 1');
  });

  it('maskiert Kopf- und Fußzeilen vor HTML-Einschleusung', () => {
    const doc = createEmptyDocument();
    doc.header = '<img src=x onerror=alert(1)>';
    const html = buildPrintHtml(doc, [['<p>x</p>']]);
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});
