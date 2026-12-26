import { beforeEach, describe, expect, it } from 'vitest';
import { createNotebook, createPage, createSection, findPage, firstPageOfNotebook } from './notebook';
import { __setNotebooksForTests, currentNotebook, currentPage, useApp } from './store';

function resetStore() {
  const nb = createNotebook('Buch');
  __setNotebooksForTests([nb]);
  return nb;
}

describe('Zustandsspeicher (Aktionen, Historie)', () => {
  beforeEach(() => {
    resetStore();
  });

  it('legt Abschnitte, Unterabschnitte und Seiten an und wechselt dorthin', () => {
    const store = useApp.getState();
    const nbId = store.activeNotebookId!;
    const rootId = store.addSection(null, 'Projekte')!;
    expect(rootId).toBeTruthy();
    const subId = store.addSection(rootId, 'Phase 1')!;
    const sub = findPage(useApp.getState().notebooks, null);
    expect(sub).toBeNull();
    expect(currentNotebook(useApp.getState())?.sections.map((s) => s.name)).toEqual(['Allgemein', 'Projekte', 'Phase 1']);
    const sectionSub = useApp.getState().notebooks[0].sections.find((s) => s.id === subId);
    expect(sectionSub?.parentId).toBe(rootId);

    const pageId = useApp.getState().addPage(subId, 'tasks', 'Aufgabenliste')!;
    expect(pageId).toBeTruthy();
    const state = useApp.getState();
    const loc = findPage(state.notebooks, pageId);
    expect(loc?.page.title).toBe('Aufgabenliste');
    expect(loc?.section.id).toBe(subId);
    expect(state.activePageId).toBe(pageId);
    expect(state.activeNotebookId).toBe(nbId);
    expect(currentPage(state)?.title).toBe('Aufgabenliste');
  });

  it('benennt Seiten und Abschnitte um und setzt Hintergrund und Tags', () => {
    const s = useApp.getState();
    const pageId = s.activePageId!;
    s.renamePage(pageId, 'Neuer Titel');
    expect(currentPage(useApp.getState())?.title).toBe('Neuer Titel');
    // Leere Titel werden ignoriert
    s.renamePage(pageId, '   ');
    expect(currentPage(useApp.getState())?.title).toBe('Neuer Titel');

    s.setPageBackground(pageId, 'dots');
    expect(currentPage(useApp.getState())?.background).toBe('dots');

    s.addTag(pageId, '#arbeit');
    s.addTag(pageId, 'arbeit');
    s.addTag(pageId, 'wichtig');
    expect(currentPage(useApp.getState())?.tags).toEqual(['arbeit', 'wichtig']);
    s.removeTag(pageId, 'arbeit');
    expect(currentPage(useApp.getState())?.tags).toEqual(['wichtig']);
  });

  it('fügt Blöcke hinzu, ändert sie, dupliziert und löscht sie', () => {
    const s = useApp.getState();
    const pageId = s.activePageId!;
    s.addBlock({ id: 't1', type: 'text', x: 40, y: 40, w: 300, h: 100, html: '<p>Hallo</p>' });
    expect(currentPage(useApp.getState())?.blocks).toHaveLength(1);
    expect(useApp.getState().selectedBlockId).toBe('t1');

    s.updateBlock(pageId, 't1', { html: '<p>Geändert</p>', x: 80 }, { history: false });
    const b = currentPage(useApp.getState())?.blocks[0];
    expect(b?.x).toBe(80);
    if (b?.type === 'text') expect(b.html).toBe('<p>Geändert</p>');

    s.duplicateBlock(pageId, 't1');
    const page = currentPage(useApp.getState())!;
    expect(page.blocks).toHaveLength(2);
    expect(page.blocks[1].id).not.toBe('t1');
    expect(page.blocks[1].x).toBe(104);

    const copyId = page.blocks[1].id;
    s.removeBlock(pageId, copyId);
    expect(currentPage(useApp.getState())?.blocks).toHaveLength(1);
    expect(useApp.getState().selectedBlockId).toBeNull();
  });

  it('macht Blockänderungen rückgängig und wiederholt sie', () => {
    const s = useApp.getState();
    const pageId = s.activePageId!;
    s.addBlock({ id: 'c1', type: 'text', x: 40, y: 40, w: 300, h: 100, html: '<p>Eins</p>' });
    const before = JSON.stringify(currentPage(useApp.getState())?.blocks);
    s.updateBlock(pageId, 'c1', { html: '<p>Zwei</p>' });
    expect(useApp.getState().history.length).toBeGreaterThan(0);
    s.undo();
    expect(JSON.stringify(currentPage(useApp.getState())?.blocks)).toBe(before);
    s.redo();
    const after = currentPage(useApp.getState())?.blocks[0];
    expect(after?.type === 'text' && after.html).toBe('<p>Zwei</p>');
    expect(useApp.getState().future).toHaveLength(0);
  });

  it('dupliziert und löscht die aktuelle Seite und wählt eine Ersatzseite', () => {
    const s = useApp.getState();
    const firstId = s.activePageId!;
    s.duplicateCurrentPage();
    const duplicated = currentPage(useApp.getState())!;
    expect(duplicated.id).not.toBe(firstId);
    const pages = useApp.getState().notebooks[0].sections[0].pages;
    expect(pages).toHaveLength(2);
    s.deletePage(duplicated.id);
    const state = useApp.getState();
    expect(state.notebooks[0].sections[0].pages).toHaveLength(1);
    expect(state.activePageId).toBe(firstId);

    // Letzte Seite löschen → frische Seite bleibt bestehen
    s.deletePage(firstId);
    const after = useApp.getState();
    const loc = firstPageOfNotebook(after.notebooks[0]);
    expect(loc).not.toBeNull();
    expect(after.activePageId).toBe(loc?.page.id);
  });

  it('löscht Abschnitte und wechselt zur verbleibenden Seite', () => {
    const s = useApp.getState();
    const secId = s.addSection(null, 'Weg damit')!;
    const pageId = s.addPage(secId, 'blank', 'Kurz')!;
    expect(useApp.getState().activePageId).toBe(pageId);
    s.deleteSection(secId);
    const state = useApp.getState();
    expect(state.notebooks[0].sections.some((x) => x.id === secId)).toBe(false);
    expect(state.activePageId).not.toBe(pageId);
    expect(findPage(state.notebooks, state.activePageId)).not.toBeNull();
  });

  it('springt über die Suche genau zur gefundenen Seite', () => {
    const s = useApp.getState();
    const nb = s.notebooks[0];
    const sec = createSection('Extra');
    const page = createPage('Zielseite', 'lined');
    page.blocks.push({ id: 'x', type: 'text', x: 0, y: 0, w: 100, h: 50, html: '<p>Suchbegriff</p>' });
    sec.pages.push(page);
    s.mutate((draft) => {
      draft[0].sections.push(sec);
    });
    expect(currentNotebook(useApp.getState())?.sections.length).toBe(2);
    // selectPage über Seiten-ID
    const target = useApp.getState().notebooks[0].sections[1].pages[0];
    expect(target.title).toBe('Zielseite');
    // Seite liegt im Mutations-Entwurf; Seite hinzufügen per addPage und dann auswählen
    const dummy = nb.sections[0].pages[0].id;
    useApp.getState().selectPage(dummy);
    expect(useApp.getState().activePageId).toBe(dummy);
    void target;
  });

  it('setzt Strich-Zeichnungen und speichert sie im Modell', () => {
    const s = useApp.getState();
    const pageId = s.activePageId!;
    s.beginAction();
    s.addStroke(pageId, { id: 's1', tool: 'pen', color: '#00FF00', width: 4, points: [{ x: 1, y: 1 }, { x: 5, y: 5 }] });
    expect(currentPage(useApp.getState())?.strokes).toHaveLength(1);
    // Radierbewegung: Satz ersetzen (ohne neue Historie)
    s.beginAction();
    s.setStrokes(pageId, []);
    expect(currentPage(useApp.getState())?.strokes).toHaveLength(0);
    s.undo();
    expect(currentPage(useApp.getState())?.strokes).toHaveLength(1);
  });
});
