import { beforeEach, describe, expect, it } from 'vitest';
import {
  addTableColumn,
  addTableRow,
  buildTocHtml,
  createComment,
  createTableHtml,
  deleteTableColumn,
  deleteTableRow,
  extractHeadings,
  getCommentMarks,
  headingPagesFromPages,
  insertTocBlock,
  unwrapCommentMarks,
  updateTocInHtml,
  wrapSelectionWithComment,
} from '../editOps';
import {
  acceptAllChanges,
  acceptChange,
  countTrackedChanges,
  listTrackedChanges,
  markDeletedRange,
  markInsertedText,
  rejectAllChanges,
  rejectChange,
} from '../trackChanges';

describe('Tabellen-Werkzeuge', () => {
  let root: HTMLElement;
  beforeEach(() => {
    document.body.innerHTML = `<div id="root">${createTableHtml(2, 2)}</div>`;
    root = document.getElementById('root')!;
  });

  it('erzeugt Tabellen mit gewünschter Größe', () => {
    const table = root.querySelector('table')!;
    expect(table.rows.length).toBe(2);
    expect(table.rows[0].cells.length).toBe(2);
  });

  it('fügt Zeilen und Spalten hinzu und löscht sie wieder', () => {
    const table = root.querySelector('table')!;
    const cell = table.rows[1].cells[1];
    addTableRow(table, cell, true);
    expect(table.rows.length).toBe(3);
    addTableRow(table, cell, false);
    expect(table.rows.length).toBe(4);
    addTableColumn(table, cell, true);
    expect(table.rows[0].cells.length).toBe(3);
    addTableColumn(table, cell, false);
    expect(table.rows[0].cells.length).toBe(4);
    deleteTableColumn(table, table.rows[0].cells[1]);
    expect(table.rows[0].cells.length).toBe(3);
    deleteTableRow(table, table.rows[0].cells[0]);
    expect(table.rows.length).toBe(3);
  });

  it('entfernt die Tabelle, wenn die letzte Zeile oder Spalte gelöscht wird', () => {
    root.innerHTML = createTableHtml(1, 1);
    const table = root.querySelector('table')!;
    deleteTableRow(table, table.rows[0].cells[0]);
    expect(root.querySelector('table')).toBeNull();
  });
});

describe('Inhaltsverzeichnis', () => {
  const html = '<h1>Einleitung</h1><p>Text</p><h2>Hintergrund</h2><h3>Details</h3><h1>Fazit</h1>';

  it('findet Überschriften der Ebenen 1–3', () => {
    const headings = extractHeadings(html);
    expect(headings.map((h) => [h.level, h.text])).toEqual([
      [1, 'Einleitung'],
      [2, 'Hintergrund'],
      [3, 'Details'],
      [1, 'Fazit'],
    ]);
  });

  it('ordnet Überschriften ihren Seiten zu', () => {
    const pages = [['<h1>Einleitung</h1><p>x</p>'], ['<h2>Hintergrund</h2>'], ['<h1>Fazit</h1>']];
    expect(headingPagesFromPages(pages)).toEqual([
      { level: 1, text: 'Einleitung', page: 1 },
      { level: 2, text: 'Hintergrund', page: 2 },
      { level: 1, text: 'Fazit', page: 3 },
    ]);
  });

  it('fügt ein Inhaltsverzeichnis ein und aktualisiert es', () => {
    let docHtml = insertTocBlock(html);
    expect(docHtml).toContain('data-nero-toc="1"');
    expect(insertTocBlock(docHtml)).toBe(docHtml); // nicht doppelt einfügen
    const tocHtml = buildTocHtml([
      { level: 1, text: 'Einleitung', page: 1 },
      { level: 2, text: 'Hintergrund', page: 2 },
    ]);
    const updated = updateTocInHtml(docHtml, [
      { level: 1, text: 'Einleitung', page: 1 },
      { level: 2, text: 'Hintergrund', page: 2 },
    ]);
    expect(updated.changed).toBe(true);
    expect(updated.html).toContain('Einleitung');
    expect(updated.html).toContain('toc-level-2');
    expect(tocHtml).toContain('toc-page');
    // Ohne vorhandenes Inhaltsverzeichnis bleibt das HTML unverändert
    expect(updateTocInHtml(html, []).changed).toBe(false);
  });
});

describe('Kommentare', () => {
  it('legt Kommentare mit Autor, Zeit und Status an', () => {
    const c = createComment('  Alex ', ' Bitte prüfen. ', 'Umsatz');
    expect(c.author).toBe('Alex');
    expect(c.text).toBe('Bitte prüfen.');
    expect(c.quote).toBe('Umsatz');
    expect(c.resolved).toBe(false);
    expect(c.id).toMatch(/^kommentar-/);
    expect(c.createdAt).toBeGreaterThan(0);
  });

  it('markiert eine Textauswahl und entfernt die Markierung wieder', () => {
    document.body.innerHTML = '<div id="root"><p>Hallo Welt</p></div>';
    const root = document.getElementById('root')!;
    const p = root.querySelector('p')!;
    const range = document.createRange();
    range.setStart(p.firstChild!, 6);
    range.setEnd(p.firstChild!, 10);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);

    expect(wrapSelectionWithComment(root as HTMLElement, 'k-1')).toBe(true);
    expect(getCommentMarks(root, 'k-1').length).toBe(1);
    expect(root.querySelector('span.nero-comment')!.textContent).toBe('Welt');
    expect(root.textContent).toBe('Hallo Welt');

    unwrapCommentMarks(root, 'k-1');
    expect(getCommentMarks(root, 'k-1').length).toBe(0);
    expect(root.textContent).toBe('Hallo Welt');
  });

  it('verweigert das Markieren ohne Auswahl', () => {
    document.body.innerHTML = '<div id="root"><p>Hallo</p></div>';
    const root = document.getElementById('root')!;
    const range = document.createRange();
    range.setStart(root.querySelector('p')!.firstChild!, 1);
    range.collapse(true);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    expect(wrapSelectionWithComment(root as HTMLElement, 'k-2')).toBe(false);
  });
});

describe('Änderungsverfolgung', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="root"><p>Text</p></div>';
  });

  it('markiert Einfügungen als <ins> und Löschungen als <del>', () => {
    const root = document.getElementById('root')!;
    const p = root.querySelector('p')!;
    const text = p.firstChild as Text;
    const range = document.createRange();
    range.setStart(text, 4);
    range.collapse(true);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);

    expect(markInsertedText(root as HTMLElement, ' neu')).toBe(true);
    expect(p.textContent).toBe('Text neu');
    expect(p.querySelector('ins.nero-ins')!.textContent).toBe(' neu');

    // Backspace-ähnliche Löschung innerhalb eines Textknotens
    const second = root.querySelector('p')!;
    const newRange = document.createRange();
    const firstText = second.querySelector('ins') ? second.firstChild as Text : second.firstChild as Text;
    newRange.setStart(firstText, 2);
    newRange.collapse(true);
    sel.removeAllRanges();
    sel.addRange(newRange);
    expect(markDeletedRange(root as HTMLElement, 'backward')).toBe(true);
    expect(root.querySelector('del.nero-del')!.textContent).toBe('e');
    expect(root.textContent).toBe('Text neu');
    expect(root.querySelector('ins.nero-ins')!.textContent).toBe(' neu');
  });

  it('nimmt Änderungen an und lehnt sie ab', () => {
    const root = document.getElementById('root')!;
    root.innerHTML = '<p>A <ins class="nero-ins">neu</ins> B <del class="nero-del">alt</del> C</p>';
    const changes = listTrackedChanges(root);
    expect(changes.length).toBe(2);
    expect(countTrackedChanges(root)).toEqual({ insertions: 1, deletions: 1 });

    rejectChange(root.querySelector('ins')!);
    acceptChange(root.querySelector('del')!);
    expect(root.textContent).toBe('A  B  C');
    expect(listTrackedChanges(root).length).toBe(0);
  });

  it('wendet alle Änderungen gesammelt an oder verwirft sie', () => {
    const root = document.getElementById('root')!;
    root.innerHTML = '<p><ins class="nero-ins">Eins</ins> <del class="nero-del">Zwei</del></p>';
    expect(acceptAllChanges(root)).toBe(2);
    expect(root.textContent).toBe('Eins ');
    expect(listTrackedChanges(root).length).toBe(0);

    root.innerHTML = '<p><ins class="nero-ins">Eins</ins> <del class="nero-del">Zwei</del></p>';
    expect(rejectAllChanges(root)).toBe(2);
    expect(root.textContent).toBe(' Zwei');
    expect(listTrackedChanges(root).length).toBe(0);
  });
});
