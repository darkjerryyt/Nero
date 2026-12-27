import { beforeEach, describe, expect, it } from 'vitest';
import { textToBytes } from '@nero/platform';
import { distancePointToSegment, eraseStrokesNear, strokeDistance } from './eraser';
import { buildNotebookDocument, buildPageDocument, type ExportTheme } from './exportHtml';
import {
  extractQaPairsFromPage,
  flashcardStats,
  generateFlashcardsFromNotebook,
  generateFlashcardsFromPage,
  reviewFlashcard,
  sortStudyQueue,
} from './flashcards';
import {
  extractWikiLinks,
  findBacklinks,
  findRelatedPages,
  linkifyHtmlForExport,
  outgoingLinks,
  resolveWikiTitle,
} from './links';
import { markdownToPage, notebookToMarkdown, pageToMarkdown } from './markdown';
import {
  allPages,
  clonePageWithNewIds,
  collectAssetIds,
  createNotebook,
  createPage,
  createSection,
  findPage,
  findTrashedPage,
  firstPageOfNotebook,
  makeChecklistBlock,
  makeTextBlock,
  orderedPages,
  restorePageInNotebook,
  trashPageInNotebook,
} from './notebook';
import {
  createLockVerifier,
  decryptNotebookBytes,
  encryptNotebookBytes,
  isEncryptedNotebook,
  verifyLockPassword,
} from './security';
import { searchNotebooks } from './search';
import { normalizeCustomTemplates, parseNotebookBytes, serializeNotebook } from './serialization';
import { __setNotebooksForTests, currentPage, useApp } from './store';
import {
  collectTasks,
  dueReminders,
  filterTasks,
  formatDueLabel,
  fromDateInputValue,
  fromDateTimeLocalValue,
  isDueToday,
  isOverdue,
  sortTasks,
  taskCounts,
  toDateInputValue,
  toDateTimeLocalValue,
  updateChecklistItemInDraft,
} from './tasks';
import {
  applyCustomTemplateToPage,
  createPageFromCustomTemplate,
  createPageFromTemplate,
  customTemplateFromPage,
  PAGE_TEMPLATES,
} from './templates';
import type { ChecklistItem, Notebook, Page } from './types';
import {
  applyPageVersion,
  deletePageVersion,
  MAX_PAGE_VERSIONS,
  pushPageVersion,
  snapshotPage,
} from './versions';

function freshStore() {
  const nb = createNotebook('Buch');
  __setNotebooksForTests([nb]);
  useApp.setState({ customTemplates: [], sessionUnlocked: [], pendingUnlock: null });
  return nb;
}

function pageWith(unlucky: (page: Page) => void): Page {
  const p = createPage('Seite', 'blank');
  unlucky(p);
  return p;
}

/* ================================================================== */
/* Aufgaben                                                            */
/* ================================================================== */

describe('Aufgaben & Erinnerungen', () => {
  it('wandelt Datums- und Datum-Zeit-Eingaben korrekt um', () => {
    const due = fromDateInputValue('2026-12-27')!;
    expect(toDateInputValue(due)).toBe('2026-12-27');
    expect(new Date(due).getHours()).toBe(23);
    expect(fromDateInputValue('quatsch')).toBeNull();
    const dt = fromDateTimeLocalValue('2026-12-27T09:30')!;
    expect(toDateTimeLocalValue(dt)).toBe('2026-12-27T09:30');
    expect(fromDateTimeLocalValue('')).toBeNull();
    expect(formatDueLabel(due)).toMatch(/27\.12\.2026/);
  });

  it('erkennt überfällige und heute fällige Aufgaben', () => {
    const now = new Date(2026, 11, 27, 12, 0, 0).getTime();
    const today = fromDateInputValue('2026-12-27')!;
    const yesterday = fromDateInputValue('2026-12-26')!;
    const base: ChecklistItem = { id: 'i', text: 'Test', done: false };
    expect(isDueToday({ ...base, dueAt: today }, now)).toBe(true);
    expect(isOverdue({ ...base, dueAt: today }, now)).toBe(false);
    expect(isOverdue({ ...base, dueAt: yesterday }, now)).toBe(true);
    expect(isOverdue({ ...base, dueAt: yesterday, done: true }, now)).toBe(false);
    expect(isOverdue(base, now)).toBe(false);
  });

  it('sammelt, filtert und sortiert Aufgaben aus allen Notizbüchern', () => {
    const now = new Date(2026, 11, 27, 12, 0, 0).getTime();
    const nb = createNotebook('Aufgabenbuch');
    const p = nb.sections[0].pages[0];
    p.title = 'Projekt';
    p.blocks.push(
      makeChecklistBlock(10, 10, 'Aufgaben', [], 400, 200),
    );
    const block = p.blocks[0];
    if (block.type !== 'checklist') throw new Error('checklist erwartet');
    block.items = [
      { id: 'a', text: 'Wichtig morgen', done: false, priority: 'high', dueAt: fromDateInputValue('2026-12-28') },
      { id: 'b', text: 'Überfällig', done: false, priority: 'low', dueAt: fromDateInputValue('2026-12-20') },
      { id: 'c', text: 'Erledigt', done: true, priority: 'high' },
      { id: 'd', text: 'Ohne Datum', done: false },
      { id: 'e', text: '   ', done: false },
    ];
    const nb2 = createNotebook('Zweites');
    const p2 = nb2.sections[0].pages[0];
    p2.blocks.push(makeChecklistBlock(10, 10, 'Mehr', ['Andere Aufgabe'], 300, 150));
    const tasks = collectTasks([nb, nb2]);
    expect(tasks).toHaveLength(5);
    expect(tasks.some((t) => t.notebookTitle === 'Zweites' && t.item.text === 'Andere Aufgabe')).toBe(true);

    expect(filterTasks(tasks, { status: 'open' }, now)).toHaveLength(4);
    expect(filterTasks(tasks, { status: 'done' }, now)).toHaveLength(1);
    expect(filterTasks(tasks, { priority: 'high' }, now)).toHaveLength(2);
    expect(filterTasks(tasks, { due: 'overdue', status: 'open' }, now).map((t) => t.item.id)).toEqual(['b']);
    expect(filterTasks(tasks, { due: 'today', status: 'open' }, now)).toHaveLength(0);
    expect(filterTasks(tasks, { query: 'ANDERE' }, now)).toHaveLength(1);

    const sorted = sortTasks(tasks, now);
    expect(sorted[0].item.id).toBe('b'); // überfällig zuerst
    expect(sorted.filter((t) => !t.item.done).map((t) => t.item.id).slice(0, 3)).toEqual(['b', 'a', 'd']);
    expect(sorted[sorted.length - 1].item.done).toBe(true);

    const counts = taskCounts([nb, nb2], now);
    expect(counts).toMatchObject({ open: 4, done: 1, overdue: 1, today: 0 });
  });

  it('liefert fällige Erinnerungen genau einmal und ignoriert erledigte', () => {
    const nb = createNotebook('Erinnerungen');
    const p = nb.sections[0].pages[0];
    p.blocks.push(makeChecklistBlock(10, 10, 'Aufgaben', [], 300, 150));
    const block = p.blocks[0];
    if (block.type !== 'checklist') throw new Error('checklist erwartet');
    block.items = [
      { id: 'r1', text: 'Fällig', done: false, reminderAt: 1000 },
      { id: 'r2', text: 'Zukunft', done: false, reminderAt: 5000 },
      { id: 'r3', text: 'Erledigt', done: true, reminderAt: 1000 },
      { id: 'r4', text: 'Schon gemeldet', done: false, reminderAt: 1000, reminderNotifiedAt: 1000 },
    ];
    const due = dueReminders([nb], 2000);
    expect(due.map((d) => d.item.id)).toEqual(['r1']);

    const draft = JSON.parse(JSON.stringify([nb])) as Notebook[];
    expect(
      updateChecklistItemInDraft(
        draft,
        { notebookId: nb.id, pageId: p.id, blockId: block.id, itemId: 'r1' },
        { reminderAt: 3000 },
      ),
    ).toBe(true);
    expect(draft[0].sections[0].pages[0].blocks[0].type).toBe('checklist');
    const updated = draft[0].sections[0].pages[0].blocks[0];
    if (updated.type === 'checklist') {
      expect(updated.items[0].reminderAt).toBe(3000);
      expect(updated.items[0].reminderNotifiedAt).toBeNull();
      expect(dueReminders(draft, 3500).map((d) => d.item.id)).toEqual(['r1']);
    }
  });

  it('aktualisiert Aufgaben im Store und merkt sich gemeldete Erinnerungen', () => {
    const nb = freshStore();
    const s = useApp.getState();
    const pageId = s.activePageId!;
    s.addBlock(makeChecklistBlock(10, 10, 'Aufgaben', ['Test'], 300, 150));
    const page = currentPage(useApp.getState())!;
    const block = page.blocks[0];
    if (block.type !== 'checklist') throw new Error('checklist erwartet');
    const itemId = block.items[0].id;
    s.updateChecklistItem(pageId, block.id, itemId, { priority: 'high', reminderAt: 1234, done: true });
    let item = currentPage(useApp.getState())!.blocks[0];
    if (item.type === 'checklist') {
      expect(item.items[0]).toMatchObject({ priority: 'high', reminderAt: 1234, done: true, reminderNotifiedAt: 1234 });
    }
    // Erinnerung zurücksetzen durch Änderung der Zeit
    s.updateChecklistItem(pageId, block.id, itemId, { done: false, reminderAt: 2222 });
    item = currentPage(useApp.getState())!.blocks[0];
    if (item.type === 'checklist') {
      expect(item.items[0].reminderNotifiedAt).toBeNull();
    }
    s.markReminderNotified(nb.id, pageId, block.id, itemId);
    item = currentPage(useApp.getState())!.blocks[0];
    if (item.type === 'checklist') expect(item.items[0].reminderNotifiedAt).toBe(2222);
  });
});

/* ================================================================== */
/* Papierkorb, Favoriten, Unterseiten                                  */
/* ================================================================== */

describe('Papierkorb, Favoriten und Unterseiten', () => {
  it('verschiebt Seiten in den Papierkorb und stellt sie wieder her', () => {
    const nb = createNotebook('Buch');
    const sec = nb.sections[0];
    const keep = sec.pages[0];
    const gone = createPage('Weg', 'grid');
    sec.pages.push(gone);

    const trashed = trashPageInNotebook(nb, gone.id, 5000);
    expect(trashed?.page.id).toBe(gone.id);
    expect(sec.pages.map((p) => p.id)).toEqual([keep.id]);
    expect(nb.trash).toHaveLength(1);
    expect(gone.deletedAt).toBe(5000);
    expect(allPages(nb).map((p) => p.page.id)).toEqual([keep.id]);
    expect(findPage([nb], gone.id)).toBeNull();
    expect(findTrashedPage([nb], gone.id)?.notebook.id).toBe(nb.id);

    const restored = restorePageInNotebook(nb, gone.id);
    expect(restored?.id).toBe(gone.id);
    expect(gone.deletedAt).toBeNull();
    expect(nb.trash).toHaveLength(0);
    expect(sec.pages.map((p) => p.id)).toContain(gone.id);
  });

  it('verschiebt Unterseiten mit und löst verwaiste Elternbezüge', () => {
    const nb = createNotebook('Buch');
    const sec = nb.sections[0];
    const parent = sec.pages[0];
    const child = createPage('Kind');
    child.parentId = parent.id;
    const grandchild = createPage('Enkel');
    grandchild.parentId = child.id;
    sec.pages.push(child, grandchild);
    expect(orderedPages(sec).map((p) => [p.page.title, p.depth])).toEqual([
      ['Willkommen', 0],
      ['Kind', 1],
      ['Enkel', 2],
    ]);
    // Elternseite in den Papierkorb: Kind wird Wurzel, Enkel bleibt darunter.
    trashPageInNotebook(nb, parent.id);
    expect(child.parentId).toBeNull();
    expect(orderedPages(sec).map((p) => [p.page.title, p.depth])).toEqual([
      ['Kind', 0],
      ['Enkel', 1],
    ]);
    // Seite mit Verlauf/Favorit duplizieren: Kopie startet frisch.
    child.favorite = true;
    child.blocks.push(makeTextBlock(10, 10, '<p>Kindinhalt</p>', 200, 60));
    pushPageVersion(child, 'Alt');
    const copy = clonePageWithNewIds(child);
    expect(copy.favorite).toBe(false);
    expect(copy.versions).toEqual([]);
    expect(copy.deletedAt).toBeNull();
    expect(copy.blocks[0]?.id).not.toBe(child.blocks[0]?.id);
  });

  it('behält Assets von Papierkorb-Seiten, solange sie nicht endgültig gelöscht sind', () => {
    const nb = createNotebook('Buch');
    const sec = nb.sections[0];
    const p = sec.pages[0];
    p.blocks.push({ id: 'img', type: 'image', x: 0, y: 0, w: 100, h: 100, assetId: 'asset-x' });
    trashPageInNotebook(nb, p.id);
    expect(collectAssetIds(nb).has('asset-x')).toBe(true);
  });

  it('Papierkorb-Aktionen im Store: löschen, wiederherstellen, endgültig löschen', () => {
    const nb = freshStore();
    const s = useApp.getState();
    const first = s.activePageId!;
    s.renamePage(first, 'Bleibt');
    s.duplicateCurrentPage();
    const second = currentPage(useApp.getState())!.id;
    s.deletePage(second);
    let st = useApp.getState();
    expect(st.notebooks[0].sections[0].pages).toHaveLength(1);
    expect(st.notebooks[0].trash).toHaveLength(1);
    expect(st.notebooks[0].trash![0].page.title).toContain('(Kopie)');
    st.restorePage(second);
    st = useApp.getState();
    expect(st.notebooks[0].sections[0].pages).toHaveLength(2);
    expect(st.activePageId).toBe(second);
    st.deletePage(second);
    st.purgePage(second);
    st = useApp.getState();
    expect(st.notebooks[0].trash).toHaveLength(0);
    // Letzte Seite in den Papierkorb → Ersatzseite bleibt bestehen
    st.deletePage(first);
    st = useApp.getState();
    expect(st.notebooks[0].sections[0].pages).toHaveLength(1);
    expect(st.notebooks[0].sections[0].pages[0].title).not.toBe('Bleibt');
    st.emptyTrash(nb.id);
    expect(useApp.getState().notebooks[0].trash).toEqual([]);
  });

  it('legt Unterseiten an, verhindert Zyklen und verwaltet Favoriten', () => {
    freshStore();
    const s0 = useApp.getState();
    const root = s0.activePageId!;
    s0.renamePage(root, 'Wurzel');
    s0.toggleFavoritePage(root);
    expect(currentPage(useApp.getState())?.favorite).toBe(true);
    s0.toggleFavoriteNotebook(s0.activeNotebookId!);
    expect(useApp.getState().notebooks[0].favorite).toBe(true);

    const childId = useApp.getState().createSubpage(root, 'blank', 'Kind')!;
    expect(childId).toBeTruthy();
    const st = useApp.getState();
    const child = currentPage(st);
    expect(child?.parentId).toBe(root);
    expect(st.activePageId).toBe(childId);
    // Kreis verhindern
    st.setPageParent(root, childId);
    expect(findPage(useApp.getState().notebooks, root)?.page.parentId ?? null).toBeNull();
    // Kind an die Wurzel heben
    st.setPageParent(childId, null);
    expect(currentPage(useApp.getState())?.parentId).toBeNull();
  });

  it('verschiebt Notizbücher in den Papierkorb und stellt sie wieder her', () => {
    freshStore();
    const s = useApp.getState();
    s.newNotebook('Zweites');
    const secondId = useApp.getState().activeNotebookId!;
    s.switchNotebook(useApp.getState().notebooks[0].id);
    s.deleteNotebook(secondId);
    let st = useApp.getState();
    expect(st.notebooks.find((n) => n.id === secondId)?.deletedAt).toBeTruthy();
    st.restoreNotebook(secondId);
    st = useApp.getState();
    expect(st.notebooks.find((n) => n.id === secondId)?.deletedAt).toBeNull();
    expect(st.activeNotebookId).toBe(secondId);
    // Einziges verbleibendes Notizbuch kann nicht gelöscht werden
    st.switchNotebook(st.notebooks[0].id);
    const activeId = useApp.getState().activeNotebookId!;
    useApp.getState().deleteNotebook(activeId);
    expect(liveCount(useApp.getState().notebooks)).toBeGreaterThanOrEqual(1);
  });
});

function liveCount(nbs: Notebook[]): number {
  return nbs.filter((n) => !n.deletedAt).length;
}

/* ================================================================== */
/* Lernkarten                                                          */
/* ================================================================== */

describe('Lernkarten', () => {
  const page = pageWith((p) => {
    p.blocks.push(
      makeTextBlock(
        10,
        10,
        '<h2>Photosynthese</h2><p>Pflanzen wandeln Licht in Energie um.</p><p>Mitochondrien: Kraftwerk der Zelle</p><p>Was ist Osmose? Wasser wandert durch eine Membran.</p><p>https://example.com</p><p>Dichte = Masse durch Volumen</p>',
        700,
        300,
      ),
    );
  });

  it('erkennt Karten aus Überschriften, Doppelpunkt, Frage und Gleichung', () => {
    const pairs = extractQaPairsFromPage(page);
    const fronts = pairs.map((p) => p.front);
    expect(fronts).toContain('Photosynthese');
    expect(fronts).toContain('Mitochondrien');
    expect(fronts).toContain('Was ist Osmose?');
    expect(fronts).toContain('Dichte');
    expect(fronts).not.toContain('Hinweis');
    expect(pairs.find((p) => p.front === 'Photosynthese')?.back).toContain('Licht in Energie');
    expect(pairs.find((p) => p.front === 'Was ist Osmose?')?.back).toContain('Wasser wandert');
  });

  it('erzeugt Karten ohne Dubletten für Seite und Notizbuch', () => {
    const cards = generateFlashcardsFromPage(page, ['photosynthese']);
    expect(cards.some((c) => c.front === 'Photosynthese')).toBe(false);
    expect(cards.every((c) => c.box === 1 && c.front && c.back)).toBe(true);
    // gleiche Front ein zweites Mal → keine neue Karte
    expect(generateFlashcardsFromPage(page, ['Mitochondrien']).some((c) => c.front === 'Mitochondrien')).toBe(false);

    const nb = createNotebook('Lernen');
    nb.sections[0].pages = [page];
    const all = generateFlashcardsFromNotebook(nb);
    expect(all.length).toBeGreaterThanOrEqual(4);
    nb.flashcards = [all[0]];
    const again = generateFlashcardsFromNotebook(nb);
    expect(again.some((c) => c.front.toLowerCase() === all[0].front.toLowerCase())).toBe(false);
  });

  it('Leitner-Regel: richtig steigt bis Fach 5, falsch fällt auf Fach 1', () => {
    let card = generateFlashcardsFromPage(page)[0];
    for (let i = 0; i < 10; i++) card = reviewFlashcard(card, true, 1000 + i);
    expect(card.box).toBe(5);
    expect(card.correctCount).toBe(10);
    card = reviewFlashcard(card, false, 2000);
    expect(card.box).toBe(1);
    expect(card.wrongCount).toBe(1);
    expect(card.lastReviewedAt).toBe(2000);
    const stats = flashcardStats([card, { ...card, id: 'x', box: 5 }]);
    expect(stats.total).toBe(2);
    expect(stats.mastered).toBe(1);
    expect(stats.boxes[1]).toBe(1);
    const queue = sortStudyQueue([{ ...card, id: 'b', box: 3, lastReviewedAt: 10 }, { ...card, id: 'a', box: 1 }, { ...card, id: 'c', box: 3, lastReviewedAt: 5 }]);
    expect(queue.map((c) => c.id)).toEqual(['a', 'c', 'b']);
  });

  it('Lernkarten im Store erzeugen, bewerten, löschen und zurücksetzen', () => {
    const nb = freshStore();
    const s = useApp.getState();
    s.addBlock(makeTextBlock(10, 10, '<p>Zelle: kleinste Einheit des Lebens</p><p>Atom? Kleinster Baustein.</p>', 500, 140));
    expect(useApp.getState().generateFlashcardsFromCurrentPage()).toBe(2);
    let cards = useApp.getState().notebooks[0].flashcards ?? [];
    expect(cards).toHaveLength(2);
    const id = cards[0].id;
    useApp.getState().reviewFlashcard(id, true);
    cards = useApp.getState().notebooks[0].flashcards ?? [];
    expect(cards.find((c) => c.id === id)?.box).toBe(2);
    useApp.getState().reviewFlashcard(id, false);
    expect((useApp.getState().notebooks[0].flashcards ?? []).find((c) => c.id === id)?.box).toBe(1);
    useApp.getState().removeFlashcard(id);
    expect((useApp.getState().notebooks[0].flashcards ?? []).length).toBe(1);
    const second = (useApp.getState().notebooks[0].flashcards ?? [])[0];
    useApp.getState().reviewFlashcard(second.id, true);
    useApp.getState().resetFlashcardProgress();
    expect((useApp.getState().notebooks[0].flashcards ?? [])[0].box).toBe(1);
    // Keine erkennbaren Karten → 0 und keine Änderung
    useApp.getState().addPage(useApp.getState().activeSectionId, 'blank', 'Leer');
    expect(useApp.getState().generateFlashcardsFromCurrentPage()).toBe(0);
    void nb;
  });
});

/* ================================================================== */
/* Interne Links & Backlinks                                           */
/* ================================================================== */

describe('Wiki-Links, Backlinks und verwandte Notizen', () => {
  function linkNotebook(): Notebook {
    const nb = createNotebook('Wissen');
    const sec = nb.sections[0];
    sec.pages = [];
    const ziel = createPage('Zielseite', 'lined');
    ziel.tags = ['biologie', 'zelle'];
    ziel.blocks.push(makeTextBlock(10, 10, '<p>Mitochondrien sind Kraftwerke der Zelle.</p>', 400, 100));
    const quelle = createPage('Quelle', 'lined');
    quelle.tags = ['biologie'];
    quelle.blocks.push(
      makeTextBlock(10, 10, '<p>Siehe [[Zielseite]] und [[Zielseite|das Ziel]] sowie [[Fehlt]].</p><p>Zellkern: Steuerzentrale der Zelle.</p>', 400, 120),
    );
    const andere = createPage('Andere', 'lined');
    andere.blocks.push(makeTextBlock(10, 10, '<p>Kraftwerke der Zelle produzieren Energie.</p>', 400, 100));
    sec.pages.push(ziel, quelle, andere);
    return nb;
  }

  it('extrahiert Links mit Alias und ignoriert kaputte Klammern', () => {
    expect(extractWikiLinks('<p>A [[B]] b [[C|siehe C]] [[ zu ]] [[D]]</p>')).toEqual([
      { title: 'B', label: 'B' },
      { title: 'C', label: 'siehe C' },
      { title: 'D', label: 'D' },
    ]);
    expect(extractWikiLinks('<p>ohne links</p>')).toEqual([]);
  });

  it('löst Titel auf und findet Backlinks, ausgehende Links und verwandte Seiten', () => {
    const nb = linkNotebook();
    const ziel = nb.sections[0].pages[0];
    const quelle = nb.sections[0].pages[1];
    expect(resolveWikiTitle([nb], 'zielseite')?.page.id).toBe(ziel.id);
    expect(resolveWikiTitle([nb], 'gibtsnicht')).toBeNull();

    const out = outgoingLinks(quelle, [nb], nb.id);
    expect(out.map((o) => o.link.title)).toEqual(['Zielseite', 'Fehlt']);
    expect(out[0].target?.page.id).toBe(ziel.id);
    expect(out[1].target).toBeNull();

    const back = findBacklinks([nb], { id: ziel.id, title: ziel.title });
    expect(back.map((b) => b.page.id)).toEqual([quelle.id]);
    expect(back[0].links.length).toBe(2);

    const related = findRelatedPages([nb], ziel);
    expect(related.some((r) => r.page.id === quelle.id && r.reasons.some((x) => x.includes('#biologie')))).toBe(true);
    expect(related.some((r) => r.page.id === nb.sections[0].pages[2].id && r.reasons.some((x) => x.includes('zelle')))).toBe(true);
    expect(related.some((r) => r.page.id === ziel.id)).toBe(false);
  });

  it('ersetzt Wiki-Links im Export und markiert unbekannte Ziele', () => {
    const html = linkifyHtmlForExport('<p>[[Ziel]] und [[Fehlt|weg]]</p>', new Set(['ziel']));
    expect(html).toContain('<span class="wiki-link">Ziel</span>');
    expect(html).toContain('<span class="wiki-link unresolved">weg</span>');
    expect(linkifyHtmlForExport('<p>[[X]]</p>')).toContain('class="wiki-link"');

    const nb = linkNotebook();
    const theme: ExportTheme = { paper: '#111', ink: '#eee', muted: '#888', line: '#333', accent: '#0f0', pageBg: '#000' };
    const doc = buildNotebookDocument(nb, allPages(nb).map((p) => p.page), theme, () => null);
    expect(doc).toContain('class="wiki-link"');
    expect(doc).toContain('class="wiki-link unresolved"');
  });

  it('Server-freie Suche überspringt gelöschte Notizbücher', () => {
    const nb = linkNotebook();
    nb.deletedAt = Date.now();
    const hits = searchNotebooks([nb], 'Zelle');
    expect(hits).toEqual([]);
  });
});

/* ================================================================== */
/* Sicherheit: Verschlüsselung und Sitzungssperre                      */
/* ================================================================== */

describe('Passwortschutz', () => {
  it('verschlüsselt und entschlüsselt Notizbuchbytes (AES-GCM)', async () => {
    const plain = textToBytes('Geheime Notiz – äöüß 🔒');
    const enc = await encryptNotebookBytes(plain, 'streng-geheim-42');
    expect(isEncryptedNotebook(enc)).toBe(true);
    expect(isEncryptedNotebook(plain)).toBe(false);
    expect(Array.from(enc.slice(0, 8))).toEqual(Array.from(textToBytes('NEROSEC1')));
    // Zufälliger Salt/IV: zwei Durchläufe unterscheiden sich
    const enc2 = await encryptNotebookBytes(plain, 'streng-geheim-42');
    expect(Buffer.from(enc).equals(Buffer.from(enc2))).toBe(false);
    const dec = await decryptNotebookBytes(enc, 'streng-geheim-42');
    expect(Buffer.from(dec).equals(Buffer.from(plain))).toBe(true);
    await expect(decryptNotebookBytes(enc, 'falsch')).rejects.toThrow(/Falsches Passwort/);
    await expect(encryptNotebookBytes(plain, '')).rejects.toThrow();
  });

  it('prüft Sitzungssperren über ein verschlüsseltes Prüfzeichen', async () => {
    const verifier = await createLockVerifier('mein-passwort');
    expect(verifier).not.toContain('mein-passwort');
    expect(await verifyLockPassword(verifier, 'mein-passwort')).toBe(true);
    expect(await verifyLockPassword(verifier, 'falsch')).toBe(false);
    expect(await verifyLockPassword('kaputt', 'mein-passwort')).toBe(false);
  });

  it('Sperre im Store: setzen, entsperren, Sitzung sperren, entfernen', async () => {
    freshStore();
    const nbId = useApp.getState().activeNotebookId!;
    expect(await useApp.getState().lockNotebook(nbId, 'ab12')).toBeNull();
    expect(useApp.getState().notebooks[0].lock).toBeTruthy();
    expect(useApp.getState().sessionUnlocked).not.toContain(nbId);
    expect(await useApp.getState().unlockNotebook(nbId, 'falsch')).toBe(false);
    expect(useApp.getState().sessionUnlocked).not.toContain(nbId);
    expect(await useApp.getState().unlockNotebook(nbId, 'ab12')).toBe(true);
    expect(useApp.getState().sessionUnlocked).toContain(nbId);
    useApp.getState().lockSession(nbId);
    expect(useApp.getState().sessionUnlocked).not.toContain(nbId);
    expect(await useApp.getState().removeNotebookLock(nbId, 'falsch')).toMatch(/Falsches Passwort/);
    expect(await useApp.getState().removeNotebookLock(nbId, 'ab12')).toBeNull();
    expect(useApp.getState().notebooks[0].lock).toBeNull();
  });

  it('verschlüsselter Export lässt sich nur mit Passwort wieder importieren (Kernfluss)', async () => {
    const nb = createNotebook('Geheim');
    nb.sections[0].pages[0].blocks.push(makeTextBlock(10, 10, '<p>Streng vertraulich</p>', 300, 80));
    const bytes = serializeNotebook(nb);
    const enc = await encryptNotebookBytes(bytes, 'pw-1234');
    await expect(decryptNotebookBytes(enc, 'nope')).rejects.toThrow();
    const dec = await decryptNotebookBytes(enc, 'pw-1234');
    const parsed = parseNotebookBytes(dec);
    expect(parsed.notebook.title).toBe('Geheim');
    expect(dec[0]).toBe(0x50);
  });
});

/* ================================================================== */
/* Vorlagen (integriert + eigene)                                      */
/* ================================================================== */

describe('Vorlagen 2.0', () => {
  it('enthält neue Vorlagen und behält die bestehenden', () => {
    const ids = PAGE_TEMPLATES.map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining(['blank', 'lined', 'grid', 'dots', 'daily', 'tasks', 'meeting', 'cornell', 'weekly', 'project', 'recipe']));
    const weekly = createPageFromTemplate('weekly');
    expect(weekly.blocks.some((b) => b.type === 'table')).toBe(true);
    expect(weekly.blocks.some((b) => b.type === 'checklist')).toBe(true);
    const cornell = createPageFromTemplate('cornell');
    expect(cornell.blocks.length).toBeGreaterThanOrEqual(4);
  });

  it('erstellt eigene Vorlagen aus Seiten mit frischen IDs', () => {
    const src = createPageFromTemplate('daily', 'Meine Vorlage');
    const tpl = customTemplateFromPage(src, 'Tagesplan');
    expect(tpl.name).toBe('Tagesplan');
    expect(tpl.blocks.length).toBe(src.blocks.length);
    const page1 = createPageFromCustomTemplate(tpl, 'Tag 1');
    const page2 = createPageFromCustomTemplate(tpl, 'Tag 2');
    expect(page1.title).toBe('Tag 1');
    expect(page1.blocks.length).toBe(tpl.blocks.length);
    for (let i = 0; i < tpl.blocks.length; i++) {
      expect(page1.blocks[i].id).not.toBe(tpl.blocks[i].id);
      expect(page2.blocks[i].id).not.toBe(page1.blocks[i].id);
    }
    // Original bleibt unverändert
    const applied = applyCustomTemplateToPage(createPage('Ziel'), tpl);
    expect(applied.blocks.length).toBe(tpl.blocks.length);
    expect(tpl.blocks[0].id).toBe(src.blocks[0].id);
  });

  it('speichert eigene Vorlagen im Notizbuch-Export und lädt sie normalisiert', () => {
    const nb = createNotebook('Buch');
    const tpl = customTemplateFromPage(createPageFromTemplate('tasks'), 'Aufgaben-Vorlage');
    const bytes = serializeNotebook(nb, [tpl]);
    const parsed = parseNotebookBytes(bytes);
    expect(parsed.customTemplates).toHaveLength(1);
    expect(parsed.customTemplates?.[0].name).toBe('Aufgaben-Vorlage');
    expect(parsed.customTemplates?.[0].blocks.length).toBe(tpl.blocks.length);
    const normalized = normalizeCustomTemplates([{ name: 'X', background: 'grid', blocks: [{ type: 'text', html: '<p>Hi</p>' }] }, null, { name: '' }]);
    expect(normalized).toHaveLength(1);
    expect(normalized[0].background).toBe('grid');
    expect(normalized[0].blocks).toHaveLength(1);
  });

  it('nutzt eigene Vorlagen im Store für neue Seiten', () => {
    freshStore();
    const s = useApp.getState();
    s.addBlock(makeTextBlock(10, 10, '<p>Vorlageninhalt</p>', 300, 80));
    const id = useApp.getState().saveCurrentPageAsTemplate('Eigene')!;
    expect(id).toBeTruthy();
    expect(useApp.getState().customTemplates).toHaveLength(1);
    const newPageId = useApp.getState().addPage(useApp.getState().activeSectionId, `custom:${id}`, 'Neu aus Vorlage')!;
    const page = currentPage(useApp.getState())!;
    expect(page.id).toBe(newPageId);
    expect(page.title).toBe('Neu aus Vorlage');
    const textBlock = page.blocks.find((b) => b.type === 'text');
    expect(textBlock && textBlock.type === 'text' && textBlock.html).toContain('Vorlageninhalt');
    useApp.getState().deleteCustomTemplate(id);
    expect(useApp.getState().customTemplates).toHaveLength(0);
  });
});

/* ================================================================== */
/* Formen, Raster, Export                                              */
/* ================================================================== */

describe('Formen und erweiterter Export', () => {
  it('Radierer erkennt Formränder (Rechteck, Ellipse, Linie)', () => {
    const rect = { id: 'r', tool: 'shape' as const, shape: 'rect' as const, color: '#0f0', width: 4, points: [{ x: 100, y: 100 }, { x: 300, y: 200 }] };
    expect(strokeDistance(rect, { x: 100, y: 150 })).toBeLessThan(4);
    expect(strokeDistance(rect, { x: 200, y: 150 })).toBeGreaterThan(40);
    expect(eraseStrokesNear([rect], { x: 100, y: 150 }, 5)).toEqual([]);
    expect(eraseStrokesNear([rect], { x: 200, y: 150 }, 5)).toHaveLength(1);
    const ellipse = { id: 'e', tool: 'shape' as const, shape: 'ellipse' as const, color: '#0f0', width: 4, points: [{ x: 100, y: 300 }, { x: 300, y: 400 }] };
    expect(ellipse).toBeTruthy();
    expect(strokeDistance(ellipse, { x: 300, y: 350 })).toBeLessThan(4); // rechter Rand
    expect(strokeDistance(ellipse, { x: 200, y: 350 })).toBeGreaterThan(20); // Mitte
    expect(distancePointToSegment({ x: 5, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBeCloseTo(5);
  });

  it('exportiert Formen, Aufgaben-Metadaten und liefert konsistente Dokumente', () => {
    const page = createPage('Formen');
    page.strokes.push(
      { id: 's1', tool: 'shape', shape: 'rect', color: '#00FF00', width: 3, points: [{ x: 10, y: 10 }, { x: 110, y: 60 }] },
      { id: 's2', tool: 'shape', shape: 'ellipse', color: '#FF0000', width: 2, points: [{ x: 20, y: 20 }, { x: 80, y: 80 }] },
      { id: 's3', tool: 'shape', shape: 'arrow', color: '#00C8FF', width: 2, points: [{ x: 10, y: 100 }, { x: 90, y: 100 }] },
      { id: 's4', tool: 'shape', shape: 'line', color: '#FFFFFF', width: 2, points: [{ x: 0, y: 0 }, { x: 50, y: 50 }] },
    );
    page.blocks.push(makeChecklistBlock(10, 200, 'Aufgaben', [], 400, 150));
    const block = page.blocks[0];
    if (block.type !== 'checklist') throw new Error('checklist erwartet');
    block.items = [
      { id: 'a', text: 'Wichtig', done: false, priority: 'high', dueAt: fromDateInputValue('2026-12-31'), reminderAt: fromDateTimeLocalValue('2026-12-30T08:00') },
      { id: 'b', text: 'Offen', done: false },
    ];
    const theme: ExportTheme = { paper: '#111', ink: '#eee', muted: '#888', line: '#333', accent: '#0f0', pageBg: '#000' };
    const html = buildPageDocument(page, theme, () => null);
    expect(html).toContain('<rect x="10.0" y="10.0"');
    expect(html).toContain('<ellipse');
    expect(html).toContain('<path d="M10.0 100.0 L90.0 100.0"');
    expect(html).toContain('Priorität: Hoch');
    expect(html).toContain('Fällig:');
    expect(html).toContain('Erinnerung:');
  });

  it('Normalisiert neue Felder beim Laden und speichert sie verlustfrei', () => {
    const nb = createNotebook('V2');
    const sec = nb.sections[0];
    const p0 = sec.pages[0];
    p0.favorite = true;
    p0.parentId = null;
    p0.blocks.push(makeChecklistBlock(10, 10, 'Aufgaben', [], 300, 150));
    const cb = p0.blocks[0];
    if (cb.type !== 'checklist') throw new Error('checklist erwartet');
    cb.items = [{ id: 'it', text: 'Aufgabe', done: false, priority: 'high', dueAt: 123456, reminderAt: 234567, reminderNotifiedAt: 234567 }];
    p0.strokes.push({ id: 'sh', tool: 'shape', shape: 'ellipse', color: '#0f0', width: 3, points: [{ x: 1, y: 1 }, { x: 9, y: 9 }] });
    p0.versions = [snapshotPage(p0, 'Start')];
    const child = createPage('Kind');
    child.parentId = p0.id;
    sec.pages.push(child);
    const trashed = createPage('Müll');
    sec.pages.push(trashed);
    trashPageInNotebook(nb, trashed.id);
    nb.favorite = true;
    nb.lock = { verifier: 'A'.repeat(40) };
    nb.flashcards = [{ id: 'c1', front: 'F', back: 'B', box: 3, createdAt: 5 }];

    const parsed = parseNotebookBytes(serializeNotebook(nb));
    const rp = parsed.notebook.sections[0].pages[0];
    expect(rp.favorite).toBe(true);
    expect(rp.versions).toHaveLength(1);
    expect(rp.versions?.[0].blocks.length).toBeGreaterThan(0);
    const rcb = rp.blocks[0];
    if (rcb.type === 'checklist') {
      expect(rcb.items[0]).toMatchObject({ priority: 'high', dueAt: 123456, reminderAt: 234567, reminderNotifiedAt: 234567 });
    }
    expect(rp.strokes[0]).toMatchObject({ tool: 'shape', shape: 'ellipse' });
    expect(rp.strokes[0].points).toHaveLength(2);
    expect(parsed.notebook.sections[0].pages[1].parentId).toBe(p0.id);
    expect(parsed.notebook.trash).toHaveLength(1);
    expect(parsed.notebook.trash?.[0].page.title).toBe('Müll');
    expect(parsed.notebook.favorite).toBe(true);
    expect(parsed.notebook.lock?.verifier).toBe('A'.repeat(40));
    expect(parsed.notebook.flashcards?.[0]).toMatchObject({ front: 'F', back: 'B', box: 3 });
    // Alte Dateien ohne neue Felder bleiben gültig
    const legacy = parseNotebookBytes(serializeNotebook(createNotebook('Alt')));
    expect(legacy.notebook.sections[0].pages[0].favorite).toBe(false);
    expect(legacy.notebook.flashcards).toEqual([]);
    expect(legacy.notebook.trash).toEqual([]);
  });
});

/* ================================================================== */
/* Versionsverlauf und Markdown                                        */
/* ================================================================== */

describe('Seiten-Versionen', () => {
  it('schnappschusst, begrenzt, wendet an und löscht Versionen', () => {
    const page = createPage('Verlauf');
    page.blocks.push(makeTextBlock(10, 10, '<p>Version 1</p>', 300, 80));
    const snap = snapshotPage(page, 'Erste');
    expect(snap.label).toBe('Erste');
    expect(snap.blocks).toHaveLength(1);
    page.versions = [snap];
    pushPageVersion(page, 'Zweite');
    expect(page.versions[0].label).toBe('Zweite');
    expect(page.versions).toHaveLength(2);
    // Block-Änderung + Anwenden
    page.blocks = [makeTextBlock(10, 10, '<p>Geändert</p>', 300, 80)];
    const restored = applyPageVersion(page, snap.id)!;
    expect(restored.blocks[0].type === 'text' && restored.blocks[0].html).toBe('<p>Version 1</p>');
    expect(page.blocks[0].type === 'text' && page.blocks[0].html).toBe('<p>Geändert</p>'); // Original bleibt
    // Limit
    for (let i = 0; i < 20; i++) pushPageVersion(page, `V${i}`);
    expect(page.versions).toHaveLength(MAX_PAGE_VERSIONS);
    expect(deletePageVersion(page, page.versions[0].id)).toBe(true);
    expect(deletePageVersion(page, 'fehlt')).toBe(false);
    expect(applyPageVersion(page, 'fehlt')).toBeNull();
  });

  it('Store: sichern, ändern, wiederherstellen, löschen', () => {
    freshStore();
    const s = useApp.getState();
    const pageId = s.activePageId!;
    s.addBlock(makeTextBlock(10, 10, '<p>Alt</p>', 300, 80));
    expect(useApp.getState().savePageVersion(pageId, 'Alt')).toBe(true);
    useApp.getState().updateBlock(pageId, currentPage(useApp.getState())!.blocks[0].id, { html: '<p>Neu</p>' });
    const ver = (currentPage(useApp.getState())?.versions ?? [])[0];
    expect(ver).toBeTruthy();
    expect(useApp.getState().restorePageVersion(pageId, ver.id)).toBe(true);
    let page = currentPage(useApp.getState())!;
    expect(page.blocks[0].type === 'text' && page.blocks[0].html).toBe('<p>Alt</p>');
    expect(page.versions?.[0].label).toBe('Vor Wiederherstellung');
    expect(page.versions?.some((v) => v.id === ver.id)).toBe(true);
    const toDelete = page.versions![0].id;
    expect(useApp.getState().removePageVersion(pageId, toDelete)).toBe(true);
    page = currentPage(useApp.getState())!;
    expect(page.versions?.some((v) => v.id === toDelete)).toBe(false);
  });
});

describe('Markdown-Export und -Import', () => {
  it('exportiert Seite und Notizbuch mit Überschriften, Aufgaben, Tabellen und Tags', () => {
    const page = createPageFromTemplate('project', 'Projektplan');
    page.tags = ['arbeit'];
    page.blocks.push(makeChecklistBlock(10, 800, 'Aufgaben', [], 400, 120));
    const cb = page.blocks[page.blocks.length - 1];
    if (cb.type === 'checklist') {
      cb.items = [
        { id: '1', text: 'Fertig', done: true },
        { id: '2', text: 'Offen', done: false, priority: 'high', dueAt: fromDateInputValue('2026-12-31') },
      ];
    }
    const md = pageToMarkdown(page);
    expect(md).toContain('# Projektplan');
    expect(md).toContain('#arbeit');
    expect(md).toContain('- [x] Fertig');
    expect(md).toContain('- [ ] Offen (');
    expect(md).toContain('fällig 31.12.2026');
    expect(md).toContain('| Meilenstein |');
    const nb = createNotebook('Buch');
    nb.sections[0].pages = [page];
    nb.title = 'Buch';
    const doc = notebookToMarkdown(nb);
    expect(doc).toContain('# Buch');
    expect(doc).toContain('Projektplan');
  });

  it('importiert Markdown als Seite mit Text, Checkliste und Tabelle', () => {
    const md = [
      '# Reiseplan',
      '',
      '## Packliste',
      '- [ ] Pass',
      '- [x] Tickets',
      '',
      'Ein Absatz mit **fett**.',
      '',
      '| Tag | Ort |',
      '| --- | --- |',
      '| 1 | Berlin |',
      '| 2 | Hamburg |',
    ].join('\n');
    const page = markdownToPage(md);
    expect(page.title).toBe('Reiseplan');
    expect(page.blocks.some((b) => b.type === 'checklist')).toBe(true);
    const check = page.blocks.find((b) => b.type === 'checklist');
    if (check && check.type === 'checklist') {
      expect(check.items.map((i) => [i.text, i.done])).toEqual([
        ['Pass', false],
        ['Tickets', true],
      ]);
    }
    const table = page.blocks.find((b) => b.type === 'table');
    if (table && table.type === 'table') {
      expect(table.rows[0]).toEqual(['Tag', 'Ort']);
      expect(table.rows[2]).toEqual(['2', 'Hamburg']);
    }
    const text = page.blocks.filter((b) => b.type === 'text').map((b) => (b.type === 'text' ? b.html : '')).join('\n');
    expect(text).toContain('<h2>Packliste</h2>');
    expect(text).toContain('<strong>fett</strong>');
    // Titel kann überschrieben werden
    expect(markdownToPage('# Anders', 'Eigener Titel').title).toBe('Eigener Titel');
    // Leeres Markdown erzeugt trotzdem eine gültige Seite
    expect(markdownToPage('').blocks.length).toBeGreaterThan(0);
  });
});
