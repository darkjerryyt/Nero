import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync, zipSync, strToU8 } from '@nero/platform';
import { buildDocx, cssColorToHex, importDocx } from '../docx';
import { createEmptyDocument } from '../model';

const PNG_1X1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function sampleDocument() {
  const doc = createEmptyDocument();
  doc.title = 'Bericht';
  doc.html =
    '<h1>Bericht 2026</h1>' +
    '<h2>Einleitung</h2>' +
    '<p>Ein <strong>fetter</strong> und <em>kursiver</em> und <u>unterstrichener</u> und <s>gestrichener</s> Text mit ' +
    '<span style="color:#ff0000;font-size:20px;">roter Schrift</span>.</p>' +
    '<ul><li>Punkt eins</li><li>Punkt zwei</li></ul>' +
    '<table class="nero-table"><tbody><tr><td>A1</td><td>B1</td></tr><tr><td>A2</td><td>B2</td></tr></tbody></table>' +
    `<p>Bild: <img src="${PNG_1X1}" alt="Pixel" style="width:120px;height:80px;"></p>`;
  return doc;
}

describe('DOCX-Export', () => {
  it('erzeugt ein gültiges OOXML-ZIP mit allen Pflichtteilen', () => {
    const doc = sampleDocument();
    const bytes = buildDocx(doc);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);

    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining([
        '[Content_Types].xml',
        '_rels/.rels',
        'word/document.xml',
        'word/styles.xml',
        'word/_rels/document.xml.rels',
        'word/media/image1.png',
      ]),
    );

    const xml = strFromU8(files['word/document.xml']);
    expect(xml).toContain('<w:document');
    expect(xml).toContain('Heading1');
    expect(xml).toContain('Heading2');
    expect(xml).toContain('<w:b/>');
    expect(xml).toContain('<w:i/>');
    expect(xml).toContain('<w:u w:val="single"/>');
    expect(xml).toContain('<w:strike/>');
    expect(xml).toContain('w:val="FF0000"');
    expect(xml).toContain('<w:tbl>');
    expect(xml).toContain('<w:drawing>');
    expect(xml).toContain('<w:numPr>');
    expect(strFromU8(files['word/numbering.xml'])).toContain('w:numFmt w:val="bullet"');
    expect(strFromU8(files['word/numbering.xml'])).toContain('w:lvlText w:val="•"');
    expect(xml).toContain('Bericht 2026');

    // XML muss wohlgeformt sein
    const parsed = new DOMParser().parseFromString(xml, 'application/xml');
    expect(parsed.getElementsByTagName('parsererror').length).toBe(0);

    const docRels = strFromU8(files['word/_rels/document.xml.rels']);
    expect(docRels).toContain('Target="media/image1.png"');
    expect(docRels).toContain('styles.xml');
  });

  it('schreibt Kopf- und Fußzeile in eigene DOCX-Teile', () => {
    const doc = sampleDocument();
    doc.header = 'Kopfzeile Test';
    doc.footer = 'Fußzeile Test';
    doc.page.orientation = 'landscape';
    const files = unzipSync(buildDocx(doc));
    expect(files['word/header1.xml']).toBeDefined();
    expect(files['word/footer1.xml']).toBeDefined();
    expect(strFromU8(files['word/header1.xml'])).toContain('Kopfzeile Test');
    expect(strFromU8(files['word/footer1.xml'])).toContain('Fußzeile Test');
    const docXml = strFromU8(files['word/document.xml']);
    expect(docXml).toContain('headerReference');
    expect(docXml).toContain('footerReference');
    expect(docXml).toContain('w:orient="landscape"');
    expect(strFromU8(files['[Content_Types].xml'])).toContain('/word/header1.xml');
  });

  it('hält die OOXML-Reihenfolge in w:rPr ein (rFonts zuerst, u nach color/sz)', () => {
    const doc = createEmptyDocument();
    doc.html =
      '<p><b><span style="font-family:Georgia">fett Georgia</span></b></p>' +
      '<p><u><span style="color:#ff0000">unterstrichen rot</span></u></p>' +
      '<pre>code</pre>';
    const xml = strFromU8(unzipSync(buildDocx(doc))['word/document.xml']);
    const rprs = [...xml.matchAll(/<w:rPr>([\s\S]*?)<\/w:rPr>/g)].map((m) => m[1]);
    expect(rprs.length).toBeGreaterThanOrEqual(3);
    for (const rPr of rprs) {
      const pos = (tag: string) => rPr.indexOf(tag);
      const fonts = pos('<w:rFonts');
      if (fonts >= 0) {
        for (const later of ['<w:b/>', '<w:i/>', '<w:strike/>', '<w:color', '<w:sz', '<w:u ', '<w:vertAlign']) {
          expect(fonts < pos(later) || pos(later) < 0, later).toBe(true);
        }
      }
      const underline = pos('<w:u ');
      if (underline >= 0) {
        for (const earlier of ['<w:strike/>', '<w:color', '<w:sz']) {
          expect(pos(earlier) < underline || pos(earlier) < 0, earlier).toBe(true);
        }
        const vert = pos('<w:vertAlign');
        expect(underline < vert || vert < 0, 'vertAlign nach u').toBe(true);
      }
    }
    expect(xml).toMatch(/<w:rPr><w:rFonts[^>]*\/><w:b\/><w:bCs\/><\/w:rPr>/);
    expect(xml).toMatch(/<w:rPr><w:color w:val="FF0000"\/><w:u w:val="single"\/><\/w:rPr>/);
    expect(xml).toMatch(/<w:rPr><w:rFonts[^>]*\/><w:sz w:val="20"\/><w:szCs w:val="20"\/><\/w:rPr>/);
  });

  it('exportiert Hyperlinks, Seitenumbrüche und echte Listen und importiert sie wieder', () => {
    const doc = createEmptyDocument();
    doc.title = 'Struktur & Links';
    doc.html =
      '<p>Siehe <a href="https://example.com/a?x=1&amp;y=2">Beispiel</a>.</p>' +
      '<div class="nero-page-break" contenteditable="false"></div>' +
      '<ol><li>Erster</li><li>Zweiter</li></ol>' +
      '<table class="nero-table"><thead><tr><th>Kopf</th></tr></thead><tbody><tr><td>Wert</td></tr></tbody></table>';
    const files = unzipSync(buildDocx(doc));
    const xml = strFromU8(files['word/document.xml']);
    expect(xml).toMatch(/<w:hyperlink r:id="rId\d+" w:history="1">/);
    expect(xml).toContain('<w:br w:type="page"/>');
    expect(xml).toContain('<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>');
    expect(xml).toContain('<w:b/><w:bCs/>');
    const numbering = files['word/numbering.xml'];
    expect(numbering).toBeDefined();
    expect(strFromU8(numbering)).toContain('w:numFmt w:val="decimal"');
    expect(strFromU8(numbering)).toContain('<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>');
    expect(strFromU8(files['word/_rels/document.xml.rels'])).toContain(
      'Target="https://example.com/a?x=1&amp;y=2" TargetMode="External"',
    );
    expect(strFromU8(files['[Content_Types].xml'])).toContain('/word/numbering.xml');
    expect(strFromU8(files['docProps/core.xml'])).toContain('Struktur &amp; Links');
    const imported = importDocx(buildDocx(doc));
    expect(imported.html).toContain('<a href="https://example.com/a?x=1&amp;y=2">');
    expect(imported.html).toContain('Beispiel');
    expect(imported.html).toContain('class="nero-page-break"');
    expect(imported.html).toContain('<ol><li>Erster</li><li>Zweiter</li></ol>');
    expect(imported.html).toContain('Kopf');
    expect(imported.html).toContain('Wert');
  });

  it('normalisiert CSS-Farben für Word', () => {
    expect(cssColorToHex('#abc')).toBe('AABBCC');
    expect(cssColorToHex('rgb(255, 0, 128)')).toBe('FF0080');
    expect(cssColorToHex('red')).toBe('FF0000');
    expect(cssColorToHex('quatsch')).toBeNull();
  });
});

describe('DOCX-Import', () => {
  it('importiert Überschriften, Formatierung, Listen, Tabellen und Bilder aus eigenem Export', () => {
    const doc = sampleDocument();
    const imported = importDocx(buildDocx(doc));
    expect(imported.html).toContain('<h1>Bericht 2026</h1>');
    expect(imported.html).toContain('<h2>Einleitung</h2>');
    expect(imported.html).toContain('font-weight:bold');
    expect(imported.html).toContain('font-style:italic');
    expect(imported.html).toContain('text-decoration:underline');
    expect(imported.html).toContain('text-decoration:line-through');
    expect(imported.html).toContain('color:#FF0000');
    expect(imported.html).toContain('font-size:20px');
    expect(imported.html).toContain('fetter');
    expect(imported.html).toContain('<ul><li>Punkt eins</li><li>Punkt zwei</li></ul>');
    expect(imported.html).toContain('<table');
    expect(imported.html).toContain('A1');
    expect(imported.html).toContain('B2');
    expect(imported.html).toContain('<img src="data:image/png;base64,');

    // Ergebnis ist wieder als DOCX exportierbar (Stabilität)
    const second = importDocx(buildDocx(imported));
    expect(second.html).toContain('Bericht 2026');
    expect(second.html).toContain('A2');
  });

  it('erhält verschachtelte Listenebenen beim DOCX-Import', () => {
    const doc = createEmptyDocument();
    doc.html = '<ul><li>Ebene 0<ul><li>Ebene 1</li></ul></li><li>Ebene 0b</li></ul>';
    const files = unzipSync(buildDocx(doc));
    const xml = strFromU8(files['word/document.xml']);
    expect(xml).toContain('<w:numPr><w:ilvl w:val="1"/><w:numId w:val="2"/></w:numPr>');
    const imported = importDocx(buildDocx(doc));
    expect(imported.html).toContain('<ul><li>Ebene 0<ul><li>Ebene 1</li></ul></li><li>Ebene 0b</li></ul>');
  });

  it('weist ungültige und beschädigte Dateien klar zurück', () => {
    expect(() => importDocx(new Uint8Array([1, 2, 3, 4]))).toThrow(/Keine gültige DOCX-Datei/);
    const noDoc = zipSync({ 'foo.txt': strToU8('kein Dokument') });
    expect(() => importDocx(noDoc)).toThrow(/word\/document\.xml fehlt/);
    const broken = zipSync({ 'word/document.xml': strToU8('<w:document><w:body><w:p>') });
    expect(() => importDocx(broken)).toThrow(/DOCX-Datei/);
    const empty = zipSync({ 'word/document.xml': strToU8('<w:document xmlns:w="urn:w"><w:body></w:body></w:document>') });
    expect(importDocx(empty).html).toBe('<p><br></p>');
  });
});
