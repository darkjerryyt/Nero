// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { convertFile, defaultTargetForExt, extensionOf, familyForExt, flattenNeroEditRgba, lossNoteFor, targetsForExt } from './convert';
import { createEmptyDocument, deserializeNeroText, serializeNeroText } from '../../../NeroText/src/core/model';
import { createNotebook, createPage, createSection } from '../../../NeroNotizen/src/model/notebook';
import { serializeNotebook } from '../../../NeroNotizen/src/model/serialization';
import { createPresentation, serializePresentation } from '../../../NeroSlides/src/model';

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8');

describe('NeroSwitch – Formatmatrix', () => {
  it('erkennt Familien und Zielformate', () => {
    expect(familyForExt('NEROTEXT')).toBe('document');
    expect(familyForExt('xlsx')).toBe('table');
    expect(familyForExt('pptx')).toBe('slides');
    expect(familyForExt('neronotizen')).toBe('notes');
    expect(familyForExt('png')).toBe('image');
    expect(familyForExt('mp4')).toBeNull();
    expect(targetsForExt('mp4')).toEqual([]);
    expect(targetsForExt('nerotext')).toEqual(['docx', 'odt', 'rtf', 'html', 'md', 'txt']);
    expect(targetsForExt('csv')).toEqual(['xlsx', 'nerotabelle', 'ods', 'tsv', 'html']);
    expect(targetsForExt('neroslides')).toEqual(['pptx', 'html']);
    expect(targetsForExt('neronotizen')).toEqual(['docx', 'html', 'md', 'txt']);
    expect(targetsForExt('jpg')).toEqual(['png', 'webp']);
    expect(targetsForExt('neroedit')).toEqual(['png', 'jpg', 'webp']);
    expect(defaultTargetForExt('neroedit')).toBe('png');
    expect(targetsForExt('nfc')).toEqual([]);
  });

  it('wählt sinnvolle Standardziele', () => {
    expect(defaultTargetForExt('nerotext')).toBe('docx');
    expect(defaultTargetForExt('nerotabelle')).toBe('xlsx');
    expect(defaultTargetForExt('neroslides')).toBe('pptx');
    expect(defaultTargetForExt('neronotizen')).toBe('docx');
    expect(defaultTargetForExt('docx')).toBe('nerotext');
    expect(extensionOf('Bericht.Final.NEROTEXT')).toBe('nerotext');
    expect(extensionOf('ohne')).toBe('');
  });

  it('lehnt nicht unterstützte Formate ab', async () => {
    await expect(convertFile('video.mp4', new Uint8Array([1]), 'mp3')).rejects.toThrow(/nicht unterstützt/);
    await expect(convertFile('a.txt', enc.encode('x'), 'pdf')).rejects.toThrow(/nicht in \.pdf/);
  });

  it('kopiert gleiche Endung bytegenau', async () => {
    const data = enc.encode('Hallo Welt');
    const res = await convertFile('notiz.txt', data, 'txt');
    expect(res.copied).toBe(true);
    expect(Array.from(res.data)).toEqual(Array.from(data));
    const jpg = await convertFile('foto.jpeg', new Uint8Array([1, 2, 3]), 'jpg');
    expect(jpg.copied).toBe(true);
  });
});

describe('NeroSwitch – Hinweise und Ebenen', () => {
  it('meldet Datenverlust je Formatpaar ehrlich', () => {
    expect(lossNoteFor('nerotext', 'nerotext')).toBe('');
    expect(lossNoteFor('nerotext', 'txt')).toMatch(/Layout/);
    expect(lossNoteFor('nerotabelle', 'csv')).toMatch(/aktive Blatt/);
    expect(lossNoteFor('neroslides', 'pptx')).toMatch(/Animationen/);
    expect(lossNoteFor('neronotizen', 'docx')).toMatch(/Handschrift/);
    expect(lossNoteFor('gif', 'png')).toMatch(/Animation/);
    expect(lossNoteFor('png', 'jpg')).toMatch(/verlustbehaftet/);
    expect(lossNoteFor('neroedit', 'png')).toMatch(/Ebenen/);
    expect(lossNoteFor('csv', 'png')).toBe('');
  });

  it('NeroEdit-Projekt: sichtbare Ebenen werden zusammengeführt, versteckte ignoriert', async () => {
    const ser = await import('../../../NeroEdit/src/core/project');
    const bytes = ser.serializeProject({
      width: 2,
      height: 1,
      activeLayerId: 'a',
      layers: [
        { id: 'a', name: 'Unten', visible: true, opacity: 1, blend: 'normal', data: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]) },
        { id: 'b', name: 'Oben', visible: true, opacity: 1, blend: 'normal', data: new Uint8ClampedArray([0, 0, 255, 255, 0, 0, 0, 0]) },
        { id: 'c', name: 'Versteckt', visible: false, opacity: 1, blend: 'normal', data: new Uint8ClampedArray([255, 255, 0, 255, 255, 255, 0, 255]) },
      ],
    });
    const flat = await flattenNeroEditRgba(bytes);
    expect(flat.width).toBe(2);
    expect(flat.height).toBe(1);
    expect(Array.from(flat.rgba.slice(0, 4))).toEqual([0, 0, 255, 255]);
    expect(Array.from(flat.rgba.slice(4, 8))).toEqual([0, 255, 0, 255]);
  });
});

describe('NeroSwitch – Konvertierungen', () => {
  it('NeroText → DOCX → NeroText erhält den Text', async () => {
    const src = serializeNeroText({ ...createEmptyDocument(), title: 'Test', html: '<h1>Titel</h1><p>Hallo <b>Welt</b></p>' });
    const docx = await convertFile('bericht.nerotext', src, 'docx');
    expect(docx.name).toBe('bericht.docx');
    expect(docx.data[0]).toBe(0x50);
    expect(docx.data[1]).toBe(0x4b);
    const back = await convertFile('bericht.docx', docx.data, 'nerotext');
    const restored = deserializeNeroText(back.data);
    expect(restored.html).toContain('Hallo');
    expect(restored.html).toContain('Welt');
    const txt = await convertFile('bericht.nerotext', src, 'txt');
    expect(dec.decode(txt.data)).toContain('Hallo');
    const md = await convertFile('bericht.nerotext', src, 'md');
    expect(dec.decode(md.data)).toContain('Titel');
  });

  it('CSV → NeroTabelle/XLSX/TSV/HTML', async () => {
    const csv = enc.encode('Name;Wert\nAlpha;1\nBeta;2\n');
    const nero = await convertFile('zahlen.csv', csv, 'nerotabelle');
    expect(nero.data[0]).toBe(0x50);
    const xlsx = await convertFile('zahlen.csv', csv, 'xlsx');
    expect(xlsx.data[0]).toBe(0x50);
    const back = await convertFile('zahlen.xlsx', xlsx.data, 'csv');
    expect(dec.decode(back.data)).toContain('Alpha;1');
    const tsv = await convertFile('zahlen.nerotabelle', nero.data, 'tsv');
    expect(dec.decode(tsv.data)).toContain('Alpha\t1');
    const html = await convertFile('zahlen.csv', csv, 'html');
    expect(dec.decode(html.data)).toContain('Alpha');
  });

  it('mehrblättrige Arbeitsmappe → ein HTML-Dokument mit allen Blättern', async () => {
    const wbmod = await import('../../../NeroTabelle/src/core/workbook');
    const wb = wbmod.createWorkbook('Zwei Blätter');
    wb.sheets[0].cells = { A1: { v: 'ErstesBlatt' } };
    const s2 = wbmod.createSheet('Blatt2');
    s2.cells = { A1: { v: 'ZweitesBlatt' } };
    wb.sheets.push(s2);
    const src = await convertFile('zwei.nerotabelle', wbmod.serializeWorkbook(wb), 'html');
    const html = dec.decode(src.data);
    expect(html.match(/<!doctype html>/gi)?.length).toBe(1);
    expect(html).toContain('ErstesBlatt');
    expect(html).toContain('ZweitesBlatt');
  });

  it('NeroSlides → PPTX → NeroSlides und HTML', async () => {
    const pres = createPresentation('neon', 'Vortrag Test');
    const src = serializePresentation(pres, {});
    const pptx = await convertFile('vortrag.neroslides', src, 'pptx');
    expect(pptx.data[0]).toBe(0x50);
    const html = await convertFile('vortrag.neroslides', src, 'html');
    expect(dec.decode(html.data)).toContain('<html');
    const back = await convertFile('vortrag.pptx', pptx.data, 'neroslides');
    expect(back.data[0]).toBe(0x50);
    expect(back.name).toBe('vortrag.neroslides');
  });

  it('NeroNotizen → DOCX, HTML, Markdown, TXT', async () => {
    const nb = createNotebook('Testbuch');
    const sec = createSection('Abschnitt');
    const page = createPage('Seite 1');
    page.blocks.push({ id: 'b1', type: 'text', x: 0, y: 0, w: 500, h: 120, html: '<h1>Hallo Notiz</h1><p>Inhalt der Notiz</p>' });
    sec.pages.push(page);
    nb.sections = [sec];
    const src = serializeNotebook(nb);
    const html = await convertFile('buch.neronotizen', src, 'html');
    const htmlText = dec.decode(html.data);
    expect(htmlText).toContain('Hallo Notiz');
    expect(htmlText).toContain('Inhalt der Notiz');
    const md = await convertFile('buch.neronotizen', src, 'md');
    expect(dec.decode(md.data)).toContain('# Testbuch');
    const txt = await convertFile('buch.neronotizen', src, 'txt');
    expect(dec.decode(txt.data)).toContain('Hallo Notiz');
    const docx = await convertFile('buch.neronotizen', src, 'docx');
    expect(docx.data[0]).toBe(0x50);
    expect(docx.name).toBe('buch.docx');
  });
});
