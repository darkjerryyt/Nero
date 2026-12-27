import { describe, expect, it } from 'vitest';
import {
  analyzeHtml,
  analyzeText,
  checkAccessibility,
  countSyllables,
} from '../analysis';
import {
  analyzeFootnotes,
  applyFootnoteNumbers,
  buildBibliographyHtml,
  buildCaptionHtml,
  buildCaptionIndexHtml,
  buildCitationHtml,
  buildFootnoteMarker,
  buildHyperlinkHtml,
  captionPagesFromPages,
  createFootnote,
  findFootnoteMarkers,
  formatBibliography,
  formatBibliographyEntry,
  formatCitation,
  renumberCaptionsInHtml,
  safeLinkHref,
} from '../academic';
import { compareHtml, diffWords, htmlToParagraphs, mergeDocuments } from '../compare';
import { applyMergeFields, extractMergeFields, mergeAllDocument, parseRecipients, recipientLabel } from '../mailmerge';
import {
  createEmptyDocument,
  deserializeNeroText,
  documentSections,
  ensureSectionSpecs,
  normalizeDocument,
  sectionZero,
  serializeNeroText,
  type DocumentContent,
  type StorySource,
} from '../model';
import { paginateDocument, paginateLayout } from '../paginate';
import { buildPrintHtml } from '../print';
import { BUILT_IN_STYLES, applyStylePropsToElement, createCustomStyle, stylePropsToCss } from '../styles';
import { exportHtml, exportMarkdown, exportOdt, exportRtf, exportTxt, importHtml, importMarkdown, importOdt, importRtf, importTxt } from '../formats';
import { DOCUMENT_TEMPLATES, newDocumentFromTemplate } from '../templates';
import { hashPassword, verifyPassword } from '../protect';
import { buildDocx, importDocx } from '../docx';

const source = (partial: Partial<StorySource>): StorySource => ({
  id: 's1',
  type: 'book',
  authors: ['Anna Müller'],
  year: '2024',
  title: 'Grundlagen der Textverarbeitung',
  publisher: 'Nero Verlag',
  place: 'Berlin',
  ...partial,
});

describe('Dokumentmodell 2.0', () => {
  it('speichert Abschnitte, Wasserzeichen, Quellen, Noten und Schutz verlustfrei', () => {
    const doc = createEmptyDocument();
    doc.title = 'Version 2';
    doc.sections = [
      {
        page: { format: 'Letter', orientation: 'landscape', marginMm: { top: 10, right: 12, bottom: 14, left: 16 } },
        header: 'Querformat-Kopf',
        footer: 'Querformat-Fuß',
        showPageNumbers: true,
        columns: 2,
        firstPageHeader: 'Erste Seite',
        differentFirstPage: true,
      },
    ];
    doc.columns = 1;
    doc.watermark = { text: 'VERTRAULICH', opacity: 0.2, color: '#ff0000' };
    doc.background = '#fffff0';
    doc.pageBorder = { style: 'double', color: '#000000', width: 2 };
    doc.footnotes = [{ id: 'fn-1', kind: 'foot', text: 'Erläuterung' }];
    doc.sources = [source({})];
    doc.citationStyle = 'mla';
    doc.protection = { readOnly: true, unlockHash: 'a'.repeat(64) };
    doc.customStyles = [createCustomStyle('Hinweis', { fontWeight: 'bold', color: '#aa0000' })];

    const data = serializeNeroText(doc);
    const loaded = deserializeNeroText(data);
    expect(loaded.sections).toEqual(doc.sections);
    expect(loaded.watermark).toEqual(doc.watermark);
    expect(loaded.background).toBe('#fffff0');
    expect(loaded.pageBorder.style).toBe('double');
    expect(loaded.footnotes).toEqual(doc.footnotes);
    expect(loaded.sources[0].authors).toEqual(['Anna Müller']);
    expect(loaded.citationStyle).toBe('mla');
    expect(loaded.protection).toEqual(doc.protection);
    expect(loaded.customStyles[0].name).toBe('Hinweis');
    expect(documentSections(loaded).length).toBe(2);
  });

  it('normalisiert ungültige Werte sicher', () => {
    const doc = normalizeDocument({
      columns: 99,
      background: 'javascript:alert(1)',
      pageBorder: { style: 'evil', width: 99, color: 'red' },
      watermark: { text: 'x'.repeat(500), opacity: 99, color: 'blue' },
      citationStyle: 'harvard',
      protection: { readOnly: 1, unlockHash: 'nicht-hex' },
    });
    expect(doc.columns).toBe(3);
    expect(doc.background).toBe('');
    expect(doc.pageBorder.style).toBe('none');
    expect(doc.watermark.opacity).toBeLessThanOrEqual(0.6);
    expect(doc.citationStyle).toBe('apa');
    expect(doc.protection).toEqual({ readOnly: true });
  });

  it('ergänzt fehlende Abschnitte passend zur Anzahl der Abschnittswechsel', () => {
    const doc = createEmptyDocument();
    doc.html = '<p>A</p><div class="nero-section-break" data-section-break="1"></div><p>B</p><div class="nero-section-break" data-section-break="2"></div><p>C</p>';
    const next = ensureSectionSpecs(doc);
    expect(next.sections.length).toBe(2);
    expect(next.sections[1].columns).toBe(1);
    expect(sectionZero(doc).page.format).toBe('A4');
  });
});

describe('Layout, Seitenumbrüche, Abschnitte und Spalten', () => {
  it('paginiert Abschnitte mit eigenem Format und Spalten', () => {
    const doc = createEmptyDocument();
    doc.html =
      '<p>Abschnitt eins</p>' +
      '<div class="nero-section-break" data-section-break="1" contenteditable="false"></div>' +
      '<p>Abschnitt zwei</p>' +
      '<div class="nero-section-break" data-section-break="2" contenteditable="false"></div>' +
      '<p>Abschnitt drei</p>';
    doc.sections = [
      {
        page: { format: 'A4', orientation: 'landscape', marginMm: { top: 15, right: 15, bottom: 15, left: 15 } },
        header: 'Kopf 2',
        footer: '',
        showPageNumbers: true,
        columns: 2,
        firstPageHeader: 'Erste Seite 2',
        differentFirstPage: true,
      },
      {
        page: { format: 'Letter', orientation: 'portrait', marginMm: { top: 20, right: 20, bottom: 20, left: 20 } },
        header: '',
        footer: 'Fuß 3',
        showPageNumbers: false,
        columns: 1,
        firstPageHeader: '',
        differentFirstPage: false,
      },
    ];
    const pages = paginateLayout(doc);
    expect(pages.length).toBe(3);
    expect(pages[0].sectionIndex).toBe(0);
    expect(pages[1].sectionIndex).toBe(1);
    expect(pages[1].section.page.orientation).toBe('landscape');
    expect(pages[1].columns.length).toBe(2);
    expect(pages[2].sectionIndex).toBe(2);
    expect(pages[2].section.page.format).toBe('Letter');
    expect(pages[2].section.footer).toBe('Fuß 3');
    expect(paginateDocument(doc).length).toBe(3);
  });

  it('legt mehrspaltige Seiten mit zwei Spalten an und trennt Seitenumbrüche', () => {
    const doc = createEmptyDocument();
    doc.columns = 2;
    doc.page.marginMm = { top: 20, right: 20, bottom: 20, left: 20 };
    doc.html = '<p>Erster Absatz</p><div class="nero-page-break" contenteditable="false"></div><p>Zweite Seite</p>';
    const pages = paginateLayout(doc);
    expect(pages.length).toBe(2);
    expect(pages[0].columns.length).toBe(2);
    expect(pages[0].columns[0].join('')).toContain('Erster Absatz');
    expect(pages[0].columns[1]).toEqual([]);
    expect(pages[1].columns[0].join('')).toContain('Zweite Seite');
  });

  it('druckt Wasserzeichen, Seitenrahmen, Hintergrund, Noten und Kopfzeilen je Abschnitt', () => {
    const doc = createEmptyDocument();
    doc.watermark = { text: 'ENTWURF', opacity: 0.15, color: '#ff0000' };
    doc.pageBorder = { style: 'double', color: '#00aa00', width: 3 };
    doc.background = '#f7fff7';
    doc.showPageNumbers = true;
    doc.html = '<p>Text mit Note<sup class="nero-footnote-ref" data-footnote-id="f1" data-footnote-kind="foot" contenteditable="false">?</sup> und Ende<sup class="nero-footnote-ref" data-footnote-id="e1" data-footnote-kind="end" contenteditable="false">?</sup>.</p>';
    doc.footnotes = [
      { id: 'f1', kind: 'foot', text: 'Fußnotentext' },
      { id: 'e1', kind: 'end', text: 'Endnotentext' },
    ];
    const html = buildPrintHtml(doc, [['<p>x</p>']]);
    expect(html).toContain('ENTWURF');
    expect(html).toContain('nero-page-border');
    expect(html).toContain('border:5px double #00aa00');
    expect(html).toContain('background:#f7fff7');
    expect(html).toContain('Seite 1 von 1');
    void html;
    const boxHtml = buildPrintHtml(doc, paginateLayout(doc));
    expect(boxHtml).toContain('Fußnotentext');
    expect(boxHtml).toContain('Endnoten');
    expect(boxHtml).toContain('Endnotentext');
    expect(boxHtml).toContain('>1</sup>');
    expect(boxHtml).toContain('>2</sup>');
  });

  it('unterstützt abweichende erste Seite je Abschnitt', () => {
    const doc = createEmptyDocument();
    doc.header = 'Standardkopf';
    doc.differentFirstPage = true;
    doc.firstPageHeader = 'Titelkopf';
    doc.html = '<p>Seite 1</p><div class="nero-page-break" contenteditable="false"></div><p>Seite 2</p>';
    const pages = paginateLayout(doc);
    const html = buildPrintHtml(doc, pages);
    expect(html).toContain('Titelkopf');
    expect(html).toContain('Standardkopf');
    expect((html.match(/Titelkopf/g) || []).length).toBe(1);
  });
});

describe('Formatvorlagen', () => {
  it('bietet eingebaute Vorlagen und erzeugt eigene Absatzvorlagen', () => {
    expect(BUILT_IN_STYLES.map((s) => s.id)).toContain('heading1');
    expect(BUILT_IN_STYLES.map((s) => s.id)).toContain('title');
    const style = createCustomStyle('  Warnung  ', { color: '#c00', fontWeight: 'bold', textAlign: 'center', fontSize: '14px' });
    expect(style.name).toBe('Warnung');
    expect(style.props.fontWeight).toBe('bold');
    const css = stylePropsToCss(style.props);
    expect(css.color).toBe('#c00');
    expect(css['text-align']).toBe('center');
    expect(stylePropsToCss({ color: 'red; background:url(x)' })).toEqual({});
    expect(() => createCustomStyle('   ', {})).toThrow();
  });

  it('wendet Eigenschaften auf ein Blockelement an', () => {
    const el = document.createElement('p');
    applyStylePropsToElement(el, { color: '#123456', marginTop: '4px', fontWeight: 'bold' });
    expect(el.style.color).toBe('rgb(18, 52, 86)');
    expect(el.style.marginTop).toBe('4px');
    expect(el.style.fontWeight).toBe('bold');
  });
});

describe('Zitierstile und Literaturverzeichnis', () => {
  it('formatiert Kurzbelege nach APA, MLA und Chicago', () => {
    const s = source({ authors: ['Anna Müller', 'Ben Schmidt'], pages: '45-60' });
    expect(formatCitation(s, 'apa')).toBe('(Müller & Schmidt, 2024)');
    expect(formatCitation(s, 'mla')).toBe('(Müller and Schmidt 45)');
    expect(formatCitation(s, 'chicago', '52')).toBe('(Müller and Schmidt 2024, 52)');
    const three = source({ authors: ['Anna Müller', 'Ben Schmidt', 'Clara Weber'], pages: '45-60' });
    expect(formatCitation(three, 'apa')).toBe('(Müller et al., 2024)');
    expect(formatCitation(three, 'mla')).toBe('(Müller et al. 45)');
  });

  it('erzeugt vollständige Literaturnachweise je Stil und sortiert sie', () => {
    const book = source({});
    const article = source({
      id: 's2',
      type: 'article',
      authors: ['Ben Schmidt'],
      year: '2022',
      title: 'Formatierung im Wandel',
      container: 'Zeitschrift für Dokumente',
      edition: '12',
      pages: '10-24',
    });
    const apa = formatBibliographyEntry(book, 'apa');
    expect(apa).toContain('Müller, A. (2024).');
    expect(apa).toContain('Grundlagen der Textverarbeitung');
    expect(apa).toContain('Berlin: Nero Verlag.');
    const mla = formatBibliographyEntry(article, 'mla');
    expect(mla).toContain('Schmidt, Ben.');
    expect(mla).toContain('"Formatierung im Wandel."');
    expect(mla).toContain('Zeitschrift für Dokumente');
    const chicago = formatBibliographyEntry(article, 'chicago');
    expect(chicago).toContain('Schmidt, Ben. 2022.');
    const list = formatBibliography([book, article], 'apa');
    expect(list.length).toBe(2);
    expect(list[0]).toContain('Müller');
    expect(list[1]).toContain('Schmidt');
    expect(buildBibliographyHtml([book], 'mla')).toContain('Works Cited');
    expect(buildBibliographyHtml([], 'apa')).toContain('Keine Quellen');
  });

  it('baut Zitat- und Literatur-HTML mit Maskierung', () => {
    const citation = buildCitationHtml(source({ title: 'A <b> & "B"' }), 'apa');
    expect(citation).toContain('(Müller, 2024)');
    expect(citation).toContain('data-source-id="s1"');
    const bib = buildBibliographyHtml([source({ title: 'A <B> & C' })], 'apa');
    expect(bib).toContain('&lt;B&gt;');
    expect(bib).not.toContain('<B>');
  });
});

describe('Fuß- und Endnoten, Beschriftungen, Hyperlinks', () => {
  it('nummeriert Fuß- und Endnoten dokumentsweit und ordnet sie Seiten zu', () => {
    const f1 = createFootnote('foot', 'Erste Fußnote');
    const f2 = createFootnote('end', 'Erste Endnote');
    const f3 = createFootnote('foot', 'Zweite Fußnote');
    const m1 = buildFootnoteMarker(f1.id, 'foot');
    const m2 = buildFootnoteMarker(f2.id, 'end');
    const m3 = buildFootnoteMarker(f3.id, 'foot');
    const pages = [[`<p>A${m1}</p>`], [`<p>B${m2} C${m3} D${m1}</p>`]];
    expect(findFootnoteMarkers(pages.flat().join('')).length).toBe(4);
    const analysis = analyzeFootnotes(pages, [f1, f2, f3]);
    expect(analysis.markers[f1.id]).toEqual({ num: 1, kind: 'foot' });
    expect(analysis.markers[f2.id]).toEqual({ num: 2, kind: 'end' });
    expect(analysis.markers[f3.id]).toEqual({ num: 3, kind: 'foot' });
    expect(analysis.pageFootnotes[0].map((f) => f.text)).toEqual(['Erste Fußnote']);
    expect(analysis.pageFootnotes[1].map((f) => f.text)).toEqual(['Zweite Fußnote']);
    expect(analysis.endnotes.map((f) => f.text)).toEqual(['Erste Endnote']);
    const updated = applyFootnoteNumbers(pages[1][0], analysis.markers);
    expect(updated).toContain('>2</sup>');
    expect(updated).toContain('>3</sup>');
    expect(updated).toContain('>1</sup>');
  });

  it('nummeriert Abbildungs- und Tabellenbeschriftungen neu', () => {
    const html = buildCaptionHtml('figure', 'Erstes Bild') + buildCaptionHtml('table', 'Erste Tabelle') + buildCaptionHtml('figure', 'Zweites Bild');
    const numbered = renumberCaptionsInHtml(html);
    expect(numbered.entries.map((e) => `${e.kind}:${e.num}:${e.text}`)).toEqual(['figure:1:Erstes Bild', 'table:1:Erste Tabelle', 'figure:2:Zweites Bild']);
    expect(numbered.html).toContain('Abbildung 2: Zweites Bild');
    expect(numbered.html).toContain('Tabelle 1: Erste Tabelle');
    const pages = [[numbered.html], ['']];
    const withPages = captionPagesFromPages(pages);
    expect(withPages[2]).toEqual({ kind: 'figure', num: 2, text: 'Zweites Bild', page: 1 });
    // Für Seitenzuordnung wird der Index der Seitenliste genutzt
    const idx = buildCaptionIndexHtml('figure', captionPagesFromPages([[''], [numbered.html]]));
    expect(idx).toContain('Abbildungsverzeichnis');
    expect(idx).toContain('Abbildung 1: Erstes Bild');
    expect(idx).toContain('toc-page">2');
  });

  it('prüft und erzeugt sichere Hyperlinks', () => {
    expect(safeLinkHref('https://example.com')).toBe('https://example.com');
    expect(safeLinkHref('example.com/pfad')).toBe('https://example.com/pfad');
    expect(safeLinkHref('javascript:alert(1)')).toBeNull();
    expect(safeLinkHref('mailto:test@example.com')).toBe('mailto:test@example.com');
    const html = buildHyperlinkHtml('Nero <Web>', 'https://example.com/?a=1&b=2');
    expect(html).toContain('href="https://example.com/?a=1&amp;b=2"');
    expect(html).toContain('Nero &lt;Web&gt;');
    expect(buildHyperlinkHtml('x', 'javascript:alert(1)')).toBeNull();
  });
});

describe('Lesbarkeit und Barrierefreiheit', () => {
  it('zählt Silben und berechnet Flesch-Werte', () => {
    expect(countSyllables('Tische')).toBe(2);
    expect(countSyllables('Haus')).toBe(1);
    expect(countSyllables('')).toBe(0);
    const stats = analyzeText('Das ist ein Satz. Das ist noch ein Satz! Und ein dritter Satz?', 'de');
    expect(stats.words).toBe(13);
    expect(stats.sentences).toBe(3);
    expect(stats.flesch).toBeGreaterThan(50);
    expect(stats.fleschLabel).toBeTruthy();
    expect(stats.readingMinutes).toBe(1);
    expect(analyzeHtml('<p>Hallo Welt.</p>', 'en').words).toBe(2);
    const empty = analyzeText('', 'de');
    expect(empty.words).toBe(0);
    expect(empty.fleschLabel).toBe('Kein Text');
  });

  it('findet Barrierefreiheitsprobleme', () => {
    const issues = checkAccessibility(
      '<h1>Titel</h1><h3>Ebene übersprungen</h3><img src="x"><table><tr><td>ohne Kopf</td></tr></table>' +
        '<a href="https://example.com">hier</a><a href="#"></a><h2></h2>',
    );
    const rules = issues.map((i) => i.rule);
    expect(rules).toContain('bild-alt');
    expect(rules).toContain('ueberschrift-ebene');
    expect(rules).toContain('tabelle-kopfzeile');
    expect(rules).toContain('link-text');
    expect(rules).toContain('link-leer');
    expect(rules).toContain('ueberschrift-leer');
    expect(checkAccessibility('<h1>Titel</h1><h2>Untertitel</h2><img src="x" alt="Beschreibung"><table><tr><th>Kopf</th></tr><tr><td>Wert</td></tr></table><a href="https://example.com">Zur Nero-Website</a>')).toEqual([]);
  });
});

describe('Dokumentenvergleich und Zusammenführung', () => {
  it('berechnet wortweise Unterschiede', () => {
    const parts = diffWords('Der schnelle Fuchs springt', 'Der rote Fuchs springt hoch');
    expect(parts.some((p) => p.op === 'insert' && p.text.includes('hoch'))).toBe(true);
    expect(parts.some((p) => p.op === 'delete')).toBe(true);
    expect(parts.filter((p) => p.op === 'equal').map((p) => p.text).join('')).toContain('Fuchs springt');
  });

  it('erzeugt Änderungsverfolgungs-Markup und führt Dokumente zusammen', () => {
    expect(htmlToParagraphs('<h1>Titel</h1><p>Absatz eins</p>')).toEqual(['Titel', 'Absatz eins']);
    const cmp = compareHtml('<h1>Bericht</h1><p>Der Umsatz stieg stark.</p><p>Alter Absatz.</p>', '<h1>Bericht</h1><p>Der Umsatz sank leicht.</p><p>Neuer Absatz.</p>');
    expect(cmp.html).toContain('<del class="nero-del">');
    expect(cmp.html).toContain('<ins class="nero-ins">');
    expect(cmp.html).not.toContain('<h1');
    expect(cmp.changedParagraphs).toBeGreaterThan(0);
    expect(cmp.inserted).toBeGreaterThan(0);
    expect(cmp.deleted).toBeGreaterThan(0);
    const merged = mergeDocuments('<p>A</p>', '<p>B</p>');
    expect(merged).toContain('nero-page-break');
    expect(merged.indexOf('A')).toBeLessThan(merged.indexOf('B'));
    expect(mergeDocuments('', '<p>B</p>')).toBe('<p>B</p>');
  });
});

describe('Serienbrief', () => {
  const csv = 'Name;Firma;Ort\nMüller;Nero GmbH;Berlin\n"Schmidt, Ben";"";Hamburg';
  it('liest CSV- und JSON-Empfängerlisten', () => {
    const csvList = parseRecipients(csv);
    expect(csvList.length).toBe(2);
    expect(csvList[0]).toEqual({ Name: 'Müller', Firma: 'Nero GmbH', Ort: 'Berlin' });
    expect(csvList[1].Name).toBe('Schmidt, Ben');
    expect(csvList[1].Firma).toBe('');
    const json = parseRecipients('[{"Name":"Ada","Ort":"Köln"},{"Name":"Bob"}]', 'json');
    expect(json[1]).toEqual({ Name: 'Bob' });
    expect(parseRecipients('Name,Stadt\nAda,Köln').length).toBe(1);
    expect(() => parseRecipients('')).toThrow();
    expect(() => parseRecipients('nur eine Zeile')).toThrow();
    expect(() => parseRecipients('[\n', 'json')).toThrow();
  });

  it('findet und ersetzt Platzhalter sicher', () => {
    const html = '<p>Hallo {{Name}}, willkommen in {{ Ort }}!</p><p>{{Firma}}</p><a href="{{Name}}">x</a>';
    expect(extractMergeFields(html)).toEqual(['Name', 'Ort', 'Firma']);
    const merged = applyMergeFields(html, { name: 'Ada <Lovelace>', ORT: 'Köln', firma: '' });
    expect(merged).toContain('Hallo Ada &lt;Lovelace&gt;, willkommen in Köln!');
    expect(merged.split('<a')[0]).not.toContain('{{');
    expect(merged).toContain('href="{{Name}}"');
    const all = mergeAllDocument('<p>{{Name}}</p>', [{ Name: 'A' }, { Name: 'B' }]);
    expect(all).toContain('<p>A</p>');
    expect(all).toContain('<p>B</p>');
    expect(all.match(/nero-page-break/g)?.length).toBe(1);
    expect(recipientLabel({ Name: 'Ada', Firma: 'Nero' })).toBe('Ada · Nero');
  });
});

describe('Dateiformate ODT, RTF, HTML, TXT, Markdown', () => {
  const sample = createEmptyDocument();
  sample.title = 'Formattest';
  sample.html =
    '<h1>Überschrift</h1><p>Ein <strong>fetter</strong> und <em>kursiver</em> Absatz mit Ümlauten: äöüß.</p>' +
    '<ul><li>Punkt eins</li><li>Punkt zwei</li></ul>' +
    '<table class="nero-table"><tbody><tr><th>Name</th><th>Wert</th></tr><tr><td>A</td><td>1</td></tr></tbody></table>';

  it('exportiert und importiert ODT mit Überschriften, Listen und Tabellen', () => {
    const data = exportOdt(sample);
    expect(data[0]).toBe(0x50); // ZIP
    const doc = importOdt(data);
    expect(doc.html).toContain('<h1>Überschrift</h1>');
    expect(doc.html).toContain('<strong>fetter</strong>');
    expect(doc.html).toContain('<em>kursiver</em>');
    expect(doc.html).toContain('<ul><li>Punkt eins</li><li>Punkt zwei</li></ul>');
    expect(doc.html).toContain('<table');
    expect(doc.html).toContain('<th>Name</th>');
    expect(doc.html).toContain('Ümlauten: äöüß');
    expect(() => importOdt(new Uint8Array([1, 2, 3]))).toThrow(/ODT/);
  });

  it('exportiert und importiert RTF', () => {
    const data = exportRtf(sample);
    const rtf = new TextDecoder().decode(data);
    expect(rtf).toMatch(/^\{\\rtf1/);
    expect(rtf).toContain('\\u');
    const doc = importRtf(data);
    expect(doc.html).toContain('Überschrift');
    expect(doc.html).toContain('<strong>fetter</strong>');
    expect(doc.html).toContain('<em>kursiver</em>');
    expect(doc.html).toContain('äöüß');
    expect(doc.html).toContain('Punkt eins');
    expect(doc.html).not.toContain('Segoe UI');
    expect(() => importRtf(new TextEncoder().encode('kein rtf'))).toThrow(/RTF/);
  });

  it('exportiert und importiert HTML, TXT und Markdown', () => {
    const htmlDoc = importHtml(exportHtml({ ...sample, html: '<h1>Titel</h1><p>Text</p>' }));
    expect(htmlDoc.title).toBe('Formattest');
    expect(htmlDoc.html).toContain('Titel');
    expect(importHtml(new TextEncoder().encode('<body><p onclick="x">Sicher</p><script>alert(1)</script></body>')).html).not.toContain('script');
    const txt = exportTxt(sample);
    expect(new TextDecoder().decode(txt)).toContain('Punkt eins');
    expect(importTxt(new TextEncoder().encode('Zeile 1\nZeile 2\n\nAbsatz 2')).html).toContain('<p>Zeile 1<br>Zeile 2</p>');
    const md = new TextDecoder().decode(exportMarkdown(sample));
    expect(md).toContain('# Überschrift');
    expect(md).toContain('**fetter**');
    expect(md).toContain('- Punkt eins');
    expect(md).toContain('| Name | Wert |');
    const importedMd = importMarkdown(new TextEncoder().encode('# Titel\n\nAbsatz mit **fett** und *kursiv*.\n\n- Eins\n- Zwei\n\n> Zitat'));
    expect(importedMd.html).toContain('<h1>Titel</h1>');
    expect(importedMd.html).toContain('<strong>fett</strong>');
    expect(importedMd.html).toContain('<ul><li>Eins</li><li>Zwei</li></ul>');
    expect(importedMd.html).toContain('<blockquote>Zitat</blockquote>');
  });
});

describe('Vorlagen, Schutz und DOCX-Fußnoten', () => {
  it('liefert valide Vorlagen für alle Einträge', () => {
    expect(DOCUMENT_TEMPLATES.length).toBeGreaterThanOrEqual(6);
    for (const t of DOCUMENT_TEMPLATES) {
      const d: DocumentContent = newDocumentFromTemplate(t.id);
      expect(d.title.length).toBeGreaterThan(0);
      expect(d.html.length).toBeGreaterThan(0);
      expect(d.page.format).toBe('A4');
    }
    const mm = newDocumentFromTemplate('mailmerge');
    expect(extractMergeFields(mm.html)).toEqual(expect.arrayContaining(['Anrede', 'Name', 'Firma', 'Ort']));
  });

  it('hasht und prüft Entsperr-Passwörter', async () => {
    const hash = await hashPassword('geheim123');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    await expect(verifyPassword('geheim123', hash)).resolves.toBe(true);
    await expect(verifyPassword('falsch', hash)).resolves.toBe(false);
    await expect(verifyPassword('beliebig', undefined)).resolves.toBe(true);
  });

  it('exportiert und importiert Fußnoten in DOCX', () => {
    const doc = createEmptyDocument();
    doc.title = 'Notentest';
    doc.html = '<p>Text mit Fußnote<sup class="nero-footnote-ref" data-footnote-id="f1" data-footnote-kind="foot" contenteditable="false">1</sup> und mehr.</p>';
    doc.footnotes = [{ id: 'f1', kind: 'foot', text: 'Erläuternder Fußnotentext' }];
    const data = buildDocx(doc);
    const loaded = importDocx(data);
    expect(loaded.footnotes?.some((f) => f.text === 'Erläuternder Fußnotentext')).toBe(true);
    expect(loaded.html).toContain('data-footnote-id="fn-docx-1"');
    expect(loaded.html).toContain('Text mit Fußnote');
  });
});
