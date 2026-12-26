import { describe, expect, it } from 'vitest';
import { packNeroFile, textToBytes } from '@nero/platform';
import { addAsset } from './assets';
import { distancePointToSegment, eraseStrokesNear, eraseStrokesNearPath, strokeHitByPoint } from './eraser';
import { buildNotebookDocument, buildPageDocument, type ExportTheme } from './exportHtml';
import {
  allPages,
  clonePageWithNewIds,
  collectAssetIds,
  createNotebook,
  createPage,
  createSection,
  deleteSectionTree,
  findPage,
  firstPageOfNotebook,
  makeChecklistBlock,
  makeTableBlock,
  makeTextBlock,
  movePageInSection,
  moveSectionAmongSiblings,
  orderedSections,
  pageStats,
} from './notebook';
import { htmlToText, notebookTags, pagePlainText, searchNotebooks } from './search';
import { parseNotebookBytes, serializeNotebook } from './serialization';
import { PAGE_TEMPLATES, applyTemplateToPage, createPageFromTemplate } from './templates';
import type { Notebook, Page, Section, Stroke } from './types';

function makeTestNotebook(): Notebook {
  const nb = createNotebook('Testbuch');
  const sec = nb.sections[0];
  sec.pages = [];
  const p1 = createPage('Startseite', 'lined');
  p1.blocks.push(makeTextBlock(40, 40, '<h1>Projekt Alpha</h1><p>Wichtige <strong>Notiz</strong></p>'));
  p1.blocks.push(makeChecklistBlock(40, 200, 'Aufgaben', ['Einkaufen', 'Anrufen']));
  p1.blocks.push(makeTableBlock(40, 420, 2, 2, ['Name', 'Wert']));
  const tbl = p1.blocks[2];
  if (tbl.type === 'table') tbl.rows[1] = ['Umsatz', '1234'];
  p1.tags = ['arbeit', 'alpha'];
  sec.pages.push(p1);
  const p2 = createPage('Ideen', 'grid');
  p2.blocks.push(makeTextBlock(40, 40, '<p>Neue Idee für das Meeting</p>'));
  sec.pages.push(p2);
  const sub = createSection('Unterabschnitt', sec.id);
  const p3 = createPage('Tiefe Seite', 'dots');
  p3.tags = ['privat'];
  sub.pages.push(p3);
  nb.sections.push(sub);
  return nb;
}

describe('Notizbuch-Struktur', () => {
  it('legt ein neues Notizbuch mit Abschnitt und Seite an', () => {
    const nb = createNotebook('Mein Buch');
    expect(nb.title).toBe('Mein Buch');
    expect(nb.sections).toHaveLength(1);
    expect(nb.sections[0].pages).toHaveLength(1);
    expect(nb.sections[0].parentId).toBeNull();
  });

  it('liefert Abschnitte in Baumreihenfolge mit Tiefe', () => {
    const nb = makeTestNotebook();
    const flat = orderedSections(nb.sections);
    expect(flat.map((f) => f.section.name)).toEqual(['Allgemein', 'Unterabschnitt']);
    expect(flat.map((f) => f.depth)).toEqual([0, 1]);
  });

  it('findet Seiten über die ID', () => {
    const nb = makeTestNotebook();
    const page = nb.sections[0].pages[0];
    const loc = findPage([nb], page.id);
    expect(loc?.notebook.id).toBe(nb.id);
    expect(loc?.section.name).toBe('Allgemein');
    expect(loc?.page.title).toBe('Startseite');
    expect(findPage([nb], 'gibt-es-nicht')).toBeNull();
  });

  it('löscht Abschnitte samt Unterabschnitten', () => {
    const nb = makeTestNotebook();
    const root = nb.sections[0];
    deleteSectionTree(nb, root.id);
    expect(nb.sections).toHaveLength(0);
  });

  it('verschiebt Abschnitte innerhalb der Geschwister', () => {
    const nb = makeTestNotebook();
    const a = createSection('A');
    const b = createSection('B');
    nb.sections.push(a, b);
    const orderBefore = orderedSections(nb.sections).map((f) => f.section.id);
    expect(moveSectionAmongSiblings(nb, b.id, -1)).toBe(true);
    const orderAfter = orderedSections(nb.sections).map((f) => f.section.id);
    expect(orderAfter.indexOf(b.id)).toBe(orderBefore.indexOf(b.id) - 1);
    // Verschieben über den Rand hinaus ändert nichts
    expect(moveSectionAmongSiblings(nb, nb.sections[0].id, -1)).toBe(false);
  });

  it('verschiebt Seiten innerhalb eines Abschnitts', () => {
    const nb = makeTestNotebook();
    const sec = nb.sections[0];
    const [p1, p2] = sec.pages;
    expect(movePageInSection(sec, p2.id, -1)).toBe(true);
    expect(sec.pages.map((p) => p.id)).toEqual([p2.id, p1.id]);
    expect(movePageInSection(sec, p2.id, -1)).toBe(false);
  });

  it('dupliziert Seiten mit neuen IDs für Seite, Blöcke, Checklistenpunkte und Striche', () => {
    const page = createPageFromTemplate('daily', 'Tag');
    page.strokes.push({
      id: 'st1',
      tool: 'pen',
      color: '#00FF00',
      width: 4,
      points: [
        { x: 10, y: 10 },
        { x: 20, y: 20 },
      ],
    });
    const copy = clonePageWithNewIds(page);
    expect(copy.id).not.toBe(page.id);
    expect(copy.title).toContain('(Kopie)');
    expect(copy.blocks).toHaveLength(page.blocks.length);
    for (let i = 0; i < page.blocks.length; i++) {
      expect(copy.blocks[i].id).not.toBe(page.blocks[i].id);
    }
    const origCheck = page.blocks.find((b) => b.type === 'checklist');
    const copyCheck = copy.blocks.find((b) => b.type === 'checklist');
    if (origCheck && origCheck.type === 'checklist' && copyCheck && copyCheck.type === 'checklist') {
      for (const it of copyCheck.items) {
        expect(origCheck.items.some((o) => o.id === it.id)).toBe(false);
      }
    }
    expect(copy.strokes[0].id).not.toBe('st1');
    // Original bleibt unverändert
    expect(page.strokes[0].id).toBe('st1');
  });

  it('zählt Seiten, Blöcke und Wörter einer Seite', () => {
    const page = createPageFromTemplate('tasks', 'Aufgaben');
    const stats = pageStats(page);
    expect(stats.blocks).toBe(2);
    expect(stats.words).toBeGreaterThan(0);
  });
});

describe('Vorlagen', () => {
  it('stellt alle Vorlagen bereit', () => {
    const ids = PAGE_TEMPLATES.map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining(['blank', 'lined', 'grid', 'dots', 'daily', 'tasks', 'meeting']));
  });

  it('erzeugt Seiten mit passendem Hintergrund und Inhalt', () => {
    const blank = createPageFromTemplate('blank');
    expect(blank.background).toBe('blank');
    expect(blank.blocks).toHaveLength(0);
    const daily = createPageFromTemplate('daily');
    expect(daily.background).toBe('lined');
    expect(daily.blocks.length).toBeGreaterThanOrEqual(4);
    expect(daily.blocks.some((b) => b.type === 'checklist')).toBe(true);
    expect(daily.title).toBe('Tagesnotiz');
    const tasks = createPageFromTemplate('tasks', 'Meine Aufgaben');
    expect(tasks.title).toBe('Meine Aufgaben');
    expect(tasks.blocks.some((b) => b.type === 'checklist')).toBe(true);
    const meeting = createPageFromTemplate('meeting');
    expect(meeting.blocks.some((b) => b.type === 'table')).toBe(true);
    expect(meeting.blocks.some((b) => b.type === 'checklist')).toBe(true);
  });

  it('wendet eine Vorlage auf eine bestehende Seite an und behält die ID', () => {
    const page = createPage('Alt', 'blank');
    page.blocks.push(makeTextBlock(10, 10, '<p>alt</p>'));
    page.strokes.push({ id: 's', tool: 'pen', color: '#fff', width: 2, points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] });
    const applied = applyTemplateToPage(page, 'grid');
    expect(applied.id).toBe(page.id);
    expect(applied.background).toBe('grid');
    expect(applied.blocks).toHaveLength(0);
    expect(applied.strokes).toHaveLength(0);
  });
});

describe('Volltextsuche und Tags', () => {
  it('wandelt HTML in Text um', () => {
    expect(htmlToText('<h1>Hallo <strong>Welt</strong></h1><p>Zeile&nbsp;2 &amp; mehr</p>')).toBe('Hallo Welt Zeile 2 & mehr');
    expect(htmlToText('<p>A</p><p>B</p>')).toBe('A B');
  });

  it('durchsucht Titel, Text, Checkliste, Tabelle und Tags über alle Notizbücher', () => {
    const nb1 = makeTestNotebook();
    const nb2 = createNotebook('Zweites Buch');
    nb2.sections[0].pages[0].blocks.push(makeTextBlock(40, 40, '<p>Geheimer Fund im zweiten Buch</p>'));
    const hits = searchNotebooks([nb1, nb2], 'geheimer');
    expect(hits).toHaveLength(1);
    expect(hits[0].notebookTitle).toBe('Zweites Buch');
    expect(hits[0].field).toBe('text');

    expect(searchNotebooks([nb1], 'einkaufen').some((h) => h.field === 'checklist')).toBe(true);
    expect(searchNotebooks([nb1], 'umsatz').some((h) => h.field === 'table')).toBe(true);
    expect(searchNotebooks([nb1], 'alpha').some((h) => h.field === 'tag')).toBe(true);
    expect(searchNotebooks([nb1], 'ideen').some((h) => h.field === 'title')).toBe(true);
    expect(searchNotebooks([nb1], '   ')).toEqual([]);
    expect(searchNotebooks([nb1], 'nichtvorhanden')).toEqual([]);
  });

  it('findet Text auch in Unterabschnitten', () => {
    const nb = makeTestNotebook();
    nb.sections[1].pages[0].blocks.push(makeTextBlock(10, 10, '<p>Tief versteckt</p>'));
    const hits = searchNotebooks([nb], 'tief');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].sectionName).toBe('Unterabschnitt');
  });

  it('listet Tags eines Notizbuchs sortiert und ohne Dubletten', () => {
    const nb = makeTestNotebook();
    nb.sections[0].pages[1].tags = ['arbeit'];
    expect(notebookTags(nb)).toEqual(['alpha', 'arbeit', 'privat']);
  });

  it('erzeugt Klartext einer Seite inklusive Checklistenstatus', () => {
    const nb = makeTestNotebook();
    const page = nb.sections[0].pages[0];
    page.blocks[1].type === 'checklist';
    if (page.blocks[1].type === 'checklist') page.blocks[1].items[0].done = true;
    const text = pagePlainText(page);
    expect(text).toContain('[x] Einkaufen');
    expect(text).toContain('[ ] Anrufen');
    expect(text).toContain('Startseite');
  });
});

describe('Radierer', () => {
  const line: Stroke = {
    id: 'line',
    tool: 'pen',
    color: '#00FF00',
    width: 4,
    points: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ],
  };
  const highlighter: Stroke = {
    id: 'hl',
    tool: 'highlighter',
    color: '#00FF00',
    width: 6,
    points: [
      { x: 0, y: 200 },
      { x: 100, y: 200 },
    ],
  };

  it('berechnet den Abstand Punkt–Strecke', () => {
    expect(distancePointToSegment({ x: 50, y: 10 }, { x: 0, y: 0 }, { x: 100, y: 0 })).toBeCloseTo(10);
    expect(distancePointToSegment({ x: -10, y: 0 }, { x: 0, y: 0 }, { x: 100, y: 0 })).toBeCloseTo(10);
  });

  it('trifft Striche in Radiernähe und ignoriert weit entfernte', () => {
    expect(strokeHitByPoint(line, { x: 50, y: 3 }, 5)).toBe(true);
    expect(strokeHitByPoint(line, { x: 50, y: 20 }, 5)).toBe(false);
    // Textmarker ist breiter (halbe Breite 6,6 plus Radierradius 2 → bis ~8,6)
    expect(strokeHitByPoint(highlighter, { x: 50, y: 207 }, 2)).toBe(true);
    expect(strokeHitByPoint(highlighter, { x: 50, y: 210 }, 2)).toBe(false);
    expect(strokeHitByPoint(line, { x: 50, y: 207 }, 2)).toBe(false);
  });

  it('entfernt nur getroffene Striche', () => {
    const rest = eraseStrokesNear([line, highlighter], { x: 50, y: 1 }, 5);
    expect(rest.map((s) => s.id)).toEqual(['hl']);
  });

  it('radiert entlang eines Pfads', () => {
    const rest = eraseStrokesNearPath([line, highlighter], { x: -20, y: 200 }, { x: 120, y: 200 }, 6);
    expect(rest.map((s) => s.id)).toEqual(['line']);
    // Pfad, der keinen Strich kreuzt, lässt alles unverändert
    const none = eraseStrokesNearPath([line, highlighter], { x: 0, y: 400 }, { x: 100, y: 400 }, 6);
    expect(none).toHaveLength(2);
  });
});

describe('Dateiformat .neronotizen', () => {
  it('speichert und lädt ein Notizbuch verlustfrei (inkl. Assets)', () => {
    const nb = makeTestNotebook();
    const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4, 5]);
    const asset = addAsset('foto.png', 'image/png', png);
    const page = nb.sections[0].pages[0];
    page.blocks.push({
      id: 'img1',
      type: 'image',
      x: 20,
      y: 20,
      w: 200,
      h: 150,
      assetId: asset.id,
      alt: 'Foto',
    });
    page.blocks.push({
      id: 'att1',
      type: 'attachment',
      x: 20,
      y: 600,
      w: 300,
      h: 84,
      assetId: asset.id,
      name: 'foto.png',
      mime: 'image/png',
      size: png.length,
    });
    page.strokes.push({
      id: 's1',
      tool: 'pen',
      color: '#00FF00',
      width: 3,
      points: [{ x: 5, y: 5 }, { x: 15, y: 25 }],
    });

    const bytes = serializeNotebook(nb);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);

    const parsed = parseNotebookBytes(bytes);
    expect(parsed.notebook.id).toBe(nb.id);
    expect(parsed.notebook.title).toBe('Testbuch');
    expect(parsed.notebook.sections).toHaveLength(2);
    expect(parsed.notebook.sections[1].parentId).toBe(nb.sections[0].id);
    const rp = parsed.notebook.sections[0].pages[0];
    expect(rp.blocks).toHaveLength(page.blocks.length);
    expect(rp.strokes[0].points[1]).toEqual({ x: 15, y: 25 });
    expect(rp.tags).toEqual(['arbeit', 'alpha']);
    expect(parsed.assets).toHaveLength(1);
    expect(parsed.assets[0].id).toBe(asset.id);
    expect(parsed.assets[0].name).toBe('foto.png');
    expect(Array.from(parsed.assets[0].bytes)).toEqual(Array.from(png));
  });

  it('weist beschädigte und falsche Dateien ab', () => {
    expect(() => parseNotebookBytes(new Uint8Array([]))).toThrow();
    expect(() => parseNotebookBytes(new Uint8Array([1, 2, 3, 4, 5]))).toThrow();
    expect(() => parseNotebookBytes(textToBytes('kein zip'))).toThrow();
    const wrongApp = packNeroFile({ app: 'nerotext', kind: 'document' }, { html: '<p>x</p>' });
    expect(() => parseNotebookBytes(wrongApp)).toThrow(/Falsche Dateiart/);
    const wrongKind = packNeroFile({ app: 'neronotizen', kind: 'etwas-anderes' }, { notebook: {} });
    expect(() => parseNotebookBytes(wrongKind)).toThrow(/kein Notizbuch/);
    const noNotebook = packNeroFile({ app: 'neronotizen', kind: 'notebook' }, {});
    expect(() => parseNotebookBytes(noNotebook)).toThrow();
  });

  it('repariert fehlerhafte Felder beim Laden (kaputte Blöcke werden verworfen)', () => {
    const raw = {
      notebook: {
        title: 'Kaputt',
        sections: [
          {
            name: 'S',
            pages: [
              {
                title: 'P',
                background: 'unbekannt',
                blocks: [
                  null,
                  { type: 'unbekannt' },
                  { type: 'text', x: 'foo', y: -50, w: 0, h: 0, html: 123 },
                  { type: 'image' },
                  { type: 'table', rows: 'keine-liste' },
                ],
                strokes: [{ tool: 'pen', points: [{ x: 1, y: 1 }, { x: 'bad', y: 2 }] }, { points: [] }],
                tags: ['ok', 42, ''],
              },
            ],
          },
        ],
      },
    };
    const bytes = packNeroFile({ app: 'neronotizen', kind: 'notebook' }, raw);
    const parsed = parseNotebookBytes(bytes);
    const page = parsed.notebook.sections[0].pages[0];
    expect(page.background).toBe('blank');
    expect(page.blocks).toHaveLength(2);
    expect(page.blocks[0].type).toBe('text');
    expect(Number.isFinite(page.blocks[0].x)).toBe(true);
    expect(page.blocks[0].x).toBeGreaterThanOrEqual(0);
    expect(page.blocks[0].y).toBeGreaterThanOrEqual(0);
    expect(page.strokes).toHaveLength(1);
    expect(page.strokes[0].points).toEqual([{ x: 1, y: 1 }]);
    expect(page.tags).toEqual(['ok']);
    expect(page.blocks.some((b) => b.type === 'image')).toBe(false);
  });

  it('sammelt verwendete Asset-IDs über alle Seiten', () => {
    const nb = makeTestNotebook();
    expect(collectAssetIds(nb).size).toBe(0);
    nb.sections[0].pages[0].blocks.push({
      id: 'a',
      type: 'image',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      assetId: 'asset-1',
    });
    nb.sections[1].pages[0].blocks.push({
      id: 'b',
      type: 'attachment',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      assetId: 'asset-2',
      name: 'x',
      mime: 'text/plain',
      size: 1,
    });
    expect(Array.from(collectAssetIds(nb)).sort()).toEqual(['asset-1', 'asset-2']);
  });
});

describe('Export (PDF/HTML)', () => {
  const theme: ExportTheme = {
    paper: '#101815',
    ink: '#e7f0ea',
    muted: '#8ba295',
    line: '#27392f',
    accent: '#00FF00',
    pageBg: '#070a09',
  };

  it('erzeugt ein vollständiges HTML-Dokument mit Text, Tabelle, Checkliste und Zeichnungen', () => {
    const nb = makeTestNotebook();
    const page = nb.sections[0].pages[0];
    page.strokes.push({
      id: 'st',
      tool: 'highlighter',
      color: '#00FF00',
      width: 6,
      points: [{ x: 10, y: 10 }, { x: 100, y: 100 }],
    });
    const html = buildPageDocument(page, theme, () => null);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('Projekt Alpha');
    expect(html).toContain('Einkaufen');
    expect(html).toContain('Umsatz');
    expect(html).toContain('<svg class="strokes"');
    expect(html).toContain('opacity="0.35"');
    expect(html).toContain('bg-lined');
  });

  it('entfernt Skripte aus Textblöcken nicht (lokal gespeicherter Inhalt) und escaped Nutzereingaben', () => {
    const page = createPage('Sonderzeichen');
    page.blocks.push({
      id: 't',
      type: 'text',
      x: 0,
      y: 0,
      w: 100,
      h: 50,
      html: '<p>Text</p>',
    });
    page.blocks.push({
      id: 'c',
      type: 'checklist',
      x: 0,
      y: 60,
      w: 200,
      h: 100,
      title: '<Titel>',
      items: [{ id: 'i', text: 'a & b < c', done: false }],
    });
    const html = buildPageDocument(page, theme, () => null);
    expect(html).toContain('&lt;Titel&gt;');
    expect(html).toContain('a &amp; b &lt; c');
  });

  it('exportiert alle Seiten eines Notizbuchs mit Seitenumbrüchen', () => {
    const nb = makeTestNotebook();
    const pages = allPages(nb).map((p) => p.page);
    const html = buildNotebookDocument(nb, pages, theme, () => null);
    const count = (html.match(/<section class="page">/g) ?? []).length;
    expect(count).toBe(3);
    expect(html).toContain('Tiefe Seite');
    expect(html).toContain('Ideen');
    expect(html).toContain('page-break-after: always');
  });

  it('verwendet Bilddaten als Data-URL und markiert fehlende Bilder', () => {
    const page: Page = createPage('Bild');
    page.blocks.push({ id: 'i1', type: 'image', x: 0, y: 0, w: 100, h: 100, assetId: 'vorhanden' });
    page.blocks.push({ id: 'i2', type: 'image', x: 0, y: 120, w: 100, h: 100, assetId: 'fehlt' });
    const html = buildPageDocument(page, theme, (id) => (id === 'vorhanden' ? 'data:image/png;base64,AAAA' : null));
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).toContain('Bild nicht verfügbar');
  });
});

describe('Hilfsfunktionen', () => {
  it('findet die erste Seite eines Notizbuchs', () => {
    const nb = makeTestNotebook();
    const first = firstPageOfNotebook(nb);
    expect(first?.page.title).toBe('Startseite');
    expect(first?.section.name).toBe('Allgemein');
  });

  it('Abschnitts-Fabrik setzt Eltern-ID', () => {
    const parent: Section = createSection('Eltern');
    const child = createSection('Kind', parent.id);
    expect(child.parentId).toBe(parent.id);
  });
});
