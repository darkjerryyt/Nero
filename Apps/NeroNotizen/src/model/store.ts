import { create } from 'zustand';
import {
  bytesToText,
  getSettings,
  host,
  initPlatform,
  kv,
  loadRecent,
  readAutosave,
  recordRecent,
  sanitizeFileName,
  textToBytes,
  uid,
  writeAutosave,
} from '@nero/platform';
import { addAsset, getAssetBytes, getAssetDataUrl, loadAllAssets, persistAllAssets, putLoadedAsset, removeUnusedAssets } from './assets';
import { buildNotebookDocument, buildPageDocument, readExportTheme } from './exportHtml';
import { generateFlashcardsFromNotebook, generateFlashcardsFromPage, reviewFlashcard as reviewCard } from './flashcards';
import { notebookToMarkdown, pageToMarkdown, markdownToPage } from './markdown';
import {
  allPages,
  cloneBlockWithNewId,
  clonePageWithNewIds,
  collectNotebooksAssetIds,
  createNotebook,
  createPage,
  createSection,
  deleteSectionTree,
  findPage,
  findSection,
  findTrashedPage,
  firstPageOfNotebook,
  liveNotebooks,
  movePageInSection,
  moveSectionAmongSiblings,
  orderedSections,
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
import { normalizeCustomTemplates, parseNotebookBytes, serializeNotebook } from './serialization';
import {
  CUSTOM_TEMPLATE_PREFIX,
  createPageFromCustomTemplate,
  createPageFromTemplate,
  customTemplateFromPage,
} from './templates';
import { MAX_PAGE_VERSIONS, applyPageVersion, deletePageVersion, snapshotPage } from './versions';
import type {
  BackgroundType,
  Block,
  ChecklistItem,
  CustomTemplate,
  Flashcard,
  Notebook,
  Page,
  ShapeKind,
  Stroke,
  TaskPriority,
} from './types';

const LIB_KEY = 'nn:library';
const TEMPLATES_KEY = 'nn:custom-templates';
const AUTOSAVE_DOC_ID = 'library';

export type Tool = 'select' | 'pen' | 'highlighter' | 'shape' | 'eraser';

export interface ToastMsg {
  id: string;
  text: string;
  kind: 'info' | 'ok' | 'warn' | 'err';
}

export interface PendingUnlock {
  bytes: Uint8Array;
  fileName: string;
  path?: string;
  error?: string;
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

async function loadLibraryFromStorage(): Promise<Notebook[] | null> {
  try {
    const raw = await kv.get(LIB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { notebooks?: Notebook[] };
      if (Array.isArray(parsed.notebooks) && parsed.notebooks.length) return parsed.notebooks;
    }
  } catch (e) {
    console.warn('[NeroNotizen] Lokale Bibliothek nicht lesbar', e);
  }
  try {
    const backup = await readAutosave('neronotizen', AUTOSAVE_DOC_ID);
    if (backup) {
      const parsed = JSON.parse(bytesToText(backup.data)) as { notebooks?: Notebook[] };
      if (Array.isArray(parsed.notebooks) && parsed.notebooks.length) return parsed.notebooks;
    }
  } catch (e) {
    console.warn('[NeroNotizen] Autosave-Sicherung nicht lesbar', e);
  }
  return null;
}

async function loadCustomTemplatesFromStorage(): Promise<CustomTemplate[]> {
  try {
    const raw = await kv.get(TEMPLATES_KEY);
    if (!raw) return [];
    return normalizeCustomTemplates(JSON.parse(raw));
  } catch (e) {
    console.warn('[NeroNotizen] Eigene Vorlagen nicht lesbar', e);
    return [];
  }
}

async function persistCustomTemplates(templates: CustomTemplate[]): Promise<void> {
  try {
    await kv.set(TEMPLATES_KEY, JSON.stringify(templates));
  } catch (e) {
    console.warn('[NeroNotizen] Eigene Vorlagen konnten nicht gespeichert werden', e);
  }
}

export interface AppState {
  ready: boolean;
  notebooks: Notebook[];
  activeNotebookId: string | null;
  activeSectionId: string | null;
  activePageId: string | null;
  selectedBlockId: string | null;
  tool: Tool;
  shapeKind: ShapeKind;
  penColor: string;
  penWidth: number;
  tagFilter: string | null;
  showGridOverlay: boolean;
  dirty: boolean;
  saving: boolean;
  lastAutosaveAt: number | null;
  lastSavedAt: number | null;
  history: string[];
  future: string[];
  toasts: ToastMsg[];
  customTemplates: CustomTemplate[];
  /** Notizbücher, deren Sitzungssperre in dieser Sitzung entsperrt wurde. */
  sessionUnlocked: string[];
  /** Verschlüsselte Datei, die auf ein Passwort wartet. */
  pendingUnlock: PendingUnlock | null;

  init: () => Promise<void>;
  toast: (text: string, kind?: ToastMsg['kind']) => void;
  dismissToast: (id: string) => void;

  selectPage: (pageId: string) => void;
  selectSection: (sectionId: string) => void;
  selectBlock: (blockId: string | null) => void;
  setTool: (tool: Tool) => void;
  setShapeKind: (kind: ShapeKind) => void;
  setPen: (color: string, width?: number) => void;
  setTagFilter: (tag: string | null) => void;
  toggleGridOverlay: () => void;

  beginAction: () => void;
  undo: () => void;
  redo: () => void;
  mutate: (fn: (draft: Notebook[]) => void, opts?: { history?: boolean }) => void;

  newNotebook: (title: string) => void;
  renameNotebook: (id: string, title: string) => void;
  deleteNotebook: (id: string) => void;
  restoreNotebook: (id: string) => void;
  purgeNotebook: (id: string) => void;
  toggleFavoriteNotebook: (id: string) => void;
  switchNotebook: (id: string) => void;

  addSection: (parentId: string | null, name: string) => string | null;
  renameSection: (sectionId: string, name: string) => void;
  deleteSection: (sectionId: string) => void;
  moveSection: (sectionId: string, dir: -1 | 1) => void;

  addPage: (sectionId: string | null, templateId: string, title?: string, parentPageId?: string | null) => string | null;
  createSubpage: (parentPageId: string, templateId?: string, title?: string) => string | null;
  setPageParent: (pageId: string, parentId: string | null) => void;
  duplicateCurrentPage: () => void;
  deletePage: (pageId: string) => void;
  restorePage: (pageId: string) => void;
  purgePage: (pageId: string) => void;
  emptyTrash: (notebookId?: string) => void;
  renamePage: (pageId: string, title: string) => void;
  setPageBackground: (pageId: string, background: BackgroundType) => void;
  movePage: (pageId: string, dir: -1 | 1) => void;
  toggleFavoritePage: (pageId: string) => void;
  addTag: (pageId: string, tag: string) => void;
  removeTag: (pageId: string, tag: string) => void;

  addBlock: (block: Block) => void;
  updateBlock: (pageId: string, blockId: string, patch: Partial<Block>, opts?: { history?: boolean }) => void;
  removeBlock: (pageId: string, blockId: string) => void;
  duplicateBlock: (pageId: string, blockId: string) => void;
  bringToFront: (pageId: string, blockId: string) => void;
  updateChecklistItem: (
    pageId: string,
    blockId: string,
    itemId: string,
    patch: Partial<ChecklistItem>,
    opts?: { history?: boolean },
  ) => void;
  markReminderNotified: (notebookId: string, pageId: string, blockId: string, itemId: string) => void;
  insertImage: () => Promise<void>;
  insertAttachment: () => Promise<void>;

  addStroke: (pageId: string, stroke: Stroke) => void;
  setStrokes: (pageId: string, strokes: Stroke[]) => void;

  saveLibrary: () => Promise<void>;
  autosaveNow: () => Promise<void>;
  restartAutosave: () => void;

  /* Vorlagen */
  saveCurrentPageAsTemplate: (name: string) => string | null;
  deleteCustomTemplate: (id: string) => void;

  /* Lernkarten */
  generateFlashcardsFromCurrentPage: () => number;
  generateFlashcardsFromNotebook: () => number;
  reviewFlashcard: (cardId: string, correct: boolean) => void;
  removeFlashcard: (cardId: string) => void;
  resetFlashcardProgress: () => void;

  /* Versionen */
  savePageVersion: (pageId?: string, label?: string) => boolean;
  restorePageVersion: (pageId: string, versionId: string) => boolean;
  removePageVersion: (pageId: string, versionId: string) => boolean;

  /* Sitzungssperre */
  lockNotebook: (id: string, password: string) => Promise<string | null>;
  unlockNotebook: (id: string, password: string) => Promise<boolean>;
  removeNotebookLock: (id: string, password: string) => Promise<string | null>;
  lockSession: (notebookId?: string) => void;

  /* Dateien */
  saveNotebookAs: (password?: string) => Promise<void>;
  openNotebookFile: () => Promise<void>;
  requestOpenBytes: (bytes: Uint8Array, fileName: string, path?: string) => Promise<void>;
  importBytes: (bytes: Uint8Array, fileName: string, path?: string, opts?: { unlocked?: boolean }) => boolean;
  unlockPending: (password: string) => Promise<void>;
  cancelPendingUnlock: () => void;

  /* Export */
  exportPdfNotebook: () => Promise<void>;
  exportPdfPage: () => Promise<void>;
  exportPageHtml: () => Promise<void>;
  exportPageMarkdown: () => Promise<void>;
  exportNotebookMarkdown: () => Promise<void>;
  importMarkdownFile: () => Promise<void>;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let autosaveTimer: ReturnType<typeof setInterval> | null = null;

function scheduleLocalSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void useApp.getState().saveLibrary();
  }, 700);
}

function touchUpdated(nb: Notebook): void {
  nb.updatedAt = Date.now();
}

/** Hilfsfunktion für Komponenten: ist das Notizbuch in dieser Sitzung gesperrt? */
export function isNotebookLocked(
  state: Pick<AppState, 'sessionUnlocked'>,
  notebook: Pick<Notebook, 'id' | 'lock'> | null | undefined,
): boolean {
  if (!notebook || !notebook.lock) return false;
  return !state.sessionUnlocked.includes(notebook.id);
}

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  notebooks: [],
  activeNotebookId: null,
  activeSectionId: null,
  activePageId: null,
  selectedBlockId: null,
  tool: 'select',
  shapeKind: 'line',
  penColor: '#00FF00',
  penWidth: 4,
  tagFilter: null,
  showGridOverlay: false,
  dirty: false,
  saving: false,
  lastAutosaveAt: null,
  lastSavedAt: null,
  history: [],
  future: [],
  toasts: [],
  customTemplates: [],
  sessionUnlocked: [],
  pendingUnlock: null,

  /* ------------------------- Initialisierung ------------------------- */

  init: async () => {
    if (get().ready) return;
    try {
      await initPlatform();
    } catch (e) {
      console.warn('[NeroNotizen] Plattform-Initialisierung', e);
    }
    await loadAllAssets();
    const customTemplates = await loadCustomTemplatesFromStorage();
    let notebooks = await loadLibraryFromStorage();
    if (!notebooks || !notebooks.length) notebooks = [createNotebook('Mein Notizbuch')];
    const live = liveNotebooks(notebooks);
    const firstNotebook = live[0] ?? notebooks[0];
    const first = firstPageOfNotebook(firstNotebook);
    set({
      notebooks,
      customTemplates,
      activeNotebookId: firstNotebook.id,
      activeSectionId: first?.section.id ?? orderedSections(firstNotebook.sections)[0]?.section.id ?? null,
      activePageId: first?.page.id ?? null,
      ready: true,
    });
    void removeUnusedAssets(collectNotebooksAssetIds(notebooks));
    await get().saveLibrary();

    // Startargumente: zuletzt verwendetes Projekt oder Datei öffnen
    try {
      const args = await host.launchArgs();
      if (args.recent) {
        const loaded = await loadRecent(args.recent);
        if (loaded && loaded.entry.app === 'neronotizen') {
          await get().requestOpenBytes(loaded.data, loaded.entry.name, loaded.entry.path);
        }
      } else if (args.open) {
        const file = await host.readPath(args.open);
        if (file) await get().requestOpenBytes(file.data, file.name, file.path);
      }
    } catch (e) {
      console.warn('[NeroNotizen] Startargumente konnten nicht geladen werden', e);
    }

    get().restartAutosave();
    if (typeof window !== 'undefined') {
      window.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') void useApp.getState().autosaveNow();
      });
      window.addEventListener('beforeunload', () => {
        if (useApp.getState().ready) void useApp.getState().saveLibrary();
      });
    }
  },

  /* ------------------------- Toasts ------------------------- */

  toast: (text, kind = 'info') => {
    const id = uid('toast');
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, kind }] }));
    setTimeout(() => get().dismissToast(id), kind === 'err' ? 6500 : 3800);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  /* ------------------------- Auswahl & Werkzeuge ------------------------- */

  selectPage: (pageId) => {
    const loc = findPage(get().notebooks, pageId);
    if (!loc || loc.notebook.deletedAt || loc.page.deletedAt) return;
    set({
      activeNotebookId: loc.notebook.id,
      activeSectionId: loc.section.id,
      activePageId: loc.page.id,
      selectedBlockId: null,
    });
  },
  selectSection: (sectionId) => set({ activeSectionId: sectionId, selectedBlockId: null }),
  selectBlock: (blockId) => set({ selectedBlockId: blockId }),
  setTool: (tool) => set({ tool, selectedBlockId: tool === 'select' ? get().selectedBlockId : null }),
  setShapeKind: (kind) => set({ shapeKind: kind, tool: 'shape', selectedBlockId: null }),
  setPen: (color, width) =>
    set((s) => ({ penColor: color, penWidth: typeof width === 'number' ? Math.max(1, Math.min(30, width)) : s.penWidth })),
  setTagFilter: (tag) => set({ tagFilter: tag }),
  toggleGridOverlay: () => set((s) => ({ showGridOverlay: !s.showGridOverlay })),

  /* ------------------------- Historie & Mutation ------------------------- */

  beginAction: () => {
    const s = get();
    set({ history: [...s.history.slice(-39), JSON.stringify(s.notebooks)], future: [] });
  },

  undo: () => {
    const s = get();
    if (!s.history.length) return;
    const previous = s.history[s.history.length - 1];
    const current = JSON.stringify(s.notebooks);
    const notebooks = JSON.parse(previous) as Notebook[];
    set({
      notebooks,
      history: s.history.slice(0, -1),
      future: [current, ...s.future].slice(0, 40),
      dirty: true,
      selectedBlockId: null,
    });
    const loc = findPage(notebooks, get().activePageId);
    if (!loc) {
      const live = liveNotebooks(notebooks);
      const nb = live.find((n) => n.id === get().activeNotebookId) ?? live[0] ?? notebooks[0];
      const first = nb ? firstPageOfNotebook(nb) : null;
      set({
        activeNotebookId: nb?.id ?? null,
        activeSectionId: first?.section.id ?? null,
        activePageId: first?.page.id ?? null,
      });
    }
    scheduleLocalSave();
  },

  redo: () => {
    const s = get();
    if (!s.future.length) return;
    const next = s.future[0];
    const current = JSON.stringify(s.notebooks);
    const notebooks = JSON.parse(next) as Notebook[];
    set({
      notebooks,
      history: [...s.history.slice(-39), current],
      future: s.future.slice(1),
      dirty: true,
      selectedBlockId: null,
    });
    const loc = findPage(notebooks, get().activePageId);
    if (!loc) {
      const live = liveNotebooks(notebooks);
      const nb = live.find((n) => n.id === get().activeNotebookId) ?? live[0] ?? notebooks[0];
      const first = nb ? firstPageOfNotebook(nb) : null;
      set({
        activeNotebookId: nb?.id ?? null,
        activeSectionId: first?.section.id ?? null,
        activePageId: first?.page.id ?? null,
      });
    }
    scheduleLocalSave();
  },

  mutate: (fn, opts) => {
    const s = get();
    const before = JSON.stringify(s.notebooks);
    const draft = JSON.parse(before) as Notebook[];
    fn(draft);
    const keepHistory = opts?.history !== false;
    set({
      notebooks: draft,
      dirty: true,
      ...(keepHistory ? { history: [...s.history.slice(-39), before], future: [] } : {}),
    });
    scheduleLocalSave();
  },

  /* ------------------------- Notizbücher ------------------------- */

  newNotebook: (title) => {
    const nb = createNotebook(title.trim() || 'Neues Notizbuch');
    const first = firstPageOfNotebook(nb);
    get().mutate((draft) => {
      draft.push(nb);
    });
    set({
      activeNotebookId: nb.id,
      activeSectionId: first?.section.id ?? null,
      activePageId: first?.page.id ?? null,
      selectedBlockId: null,
      tagFilter: null,
    });
  },

  renameNotebook: (id, title) => {
    const t = title.trim();
    if (!t) return;
    get().mutate((draft) => {
      const nb = draft.find((n) => n.id === id);
      if (nb) {
        nb.title = t;
        touchUpdated(nb);
      }
    });
  },

  deleteNotebook: (id) => {
    const state = get();
    const live = liveNotebooks(state.notebooks);
    if (live.length <= 1) {
      get().toast('Mindestens ein Notizbuch muss bestehen bleiben.', 'warn');
      return;
    }
    const target = state.notebooks.find((n) => n.id === id);
    if (!target || target.deletedAt) return;
    get().mutate((draft) => {
      const nb = draft.find((n) => n.id === id);
      if (nb) {
        nb.deletedAt = Date.now();
        touchUpdated(nb);
      }
    });
    if (get().activeNotebookId === id) {
      const remaining = liveNotebooks(get().notebooks);
      const nb = remaining[0];
      const first = nb ? firstPageOfNotebook(nb) : null;
      set({
        activeNotebookId: nb?.id ?? null,
        activeSectionId: first?.section.id ?? orderedSections(nb?.sections ?? [])[0]?.section.id ?? null,
        activePageId: first?.page.id ?? null,
        selectedBlockId: null,
        tagFilter: null,
      });
    }
  },

  restoreNotebook: (id) => {
    get().mutate((draft) => {
      const nb = draft.find((n) => n.id === id);
      if (!nb || !nb.deletedAt) return;
      nb.deletedAt = null;
      touchUpdated(nb);
    });
    const nb = get().notebooks.find((n) => n.id === id);
    if (!nb) return;
    const first = firstPageOfNotebook(nb);
    set({
      activeNotebookId: nb.id,
      activeSectionId: first?.section.id ?? orderedSections(nb.sections)[0]?.section.id ?? null,
      activePageId: first?.page.id ?? null,
      selectedBlockId: null,
      tagFilter: null,
    });
    get().toast(`Notizbuch „${nb.title}“ wiederhergestellt.`, 'ok');
  },

  purgeNotebook: (id) => {
    const target = get().notebooks.find((n) => n.id === id);
    if (!target || !target.deletedAt) return;
    get().mutate((draft) => {
      const idx = draft.findIndex((n) => n.id === id && !!n.deletedAt);
      if (idx >= 0) draft.splice(idx, 1);
    });
    if (!liveNotebooks(get().notebooks).length) {
      const nb = createNotebook('Mein Notizbuch');
      const first = firstPageOfNotebook(nb);
      get().mutate((draft) => {
        draft.push(nb);
      }, { history: false });
      set({
        activeNotebookId: nb.id,
        activeSectionId: first?.section.id ?? null,
        activePageId: first?.page.id ?? null,
      });
    }
    void removeUnusedAssets(collectNotebooksAssetIds(get().notebooks));
    get().toast(`Notizbuch „${target.title}“ endgültig gelöscht.`, 'info');
  },

  toggleFavoriteNotebook: (id) => {
    get().mutate((draft) => {
      const nb = draft.find((n) => n.id === id);
      if (nb) nb.favorite = !nb.favorite;
    }, { history: false });
  },

  switchNotebook: (id) => {
    const nb = get().notebooks.find((n) => n.id === id && !n.deletedAt);
    if (!nb) return;
    const first = firstPageOfNotebook(nb);
    set({
      activeNotebookId: nb.id,
      activeSectionId: first?.section.id ?? orderedSections(nb.sections)[0]?.section.id ?? null,
      activePageId: first?.page.id ?? null,
      selectedBlockId: null,
      tagFilter: null,
    });
  },

  /* ------------------------- Abschnitte ------------------------- */

  addSection: (parentId, name) => {
    const state = get();
    const notebookId = state.activeNotebookId;
    if (!notebookId) return null;
    const section = createSection(name.trim() || 'Neuer Abschnitt', parentId);
    get().mutate((draft) => {
      const nb = draft.find((n) => n.id === notebookId);
      if (!nb) return;
      nb.sections.push(section);
      touchUpdated(nb);
    });
    set({ activeSectionId: section.id });
    return section.id;
  },

  renameSection: (sectionId, name) => {
    const t = name.trim();
    if (!t) return;
    get().mutate((draft) => {
      const loc = findSection(draft, sectionId);
      if (loc) {
        loc.section.name = t;
        touchUpdated(loc.notebook);
      }
    });
  },

  deleteSection: (sectionId) => {
    const state = get();
    const target = findSection(state.notebooks, sectionId);
    if (!target) return;
    const notebookId = target.notebook.id;
    get().mutate((draft) => {
      const nb = draft.find((n) => n.id === notebookId);
      if (!nb) return;
      deleteSectionTree(nb, sectionId);
      if (!nb.sections.length) {
        const sec = createSection('Allgemein');
        sec.pages.push(createPage('Neue Seite', 'lined'));
        nb.sections.push(sec);
      }
      touchUpdated(nb);
    });
    if (!findPage(get().notebooks, get().activePageId)) {
      const nb = get().notebooks.find((n) => n.id === notebookId);
      const first = nb ? firstPageOfNotebook(nb) : null;
      set({
        activeNotebookId: nb?.id ?? null,
        activeSectionId: first?.section.id ?? (nb ? orderedSections(nb.sections)[0]?.section.id ?? null : null),
        activePageId: first?.page.id ?? null,
        selectedBlockId: null,
      });
    }
  },

  moveSection: (sectionId, dir) => {
    const state = get();
    const target = findSection(state.notebooks, sectionId);
    if (!target) return;
    get().mutate((draft) => {
      const nb = draft.find((n) => n.id === target.notebook.id);
      if (nb) moveSectionAmongSiblings(nb, sectionId, dir);
    });
  },

  /* ------------------------- Seiten ------------------------- */

  addPage: (sectionId, templateId, title, parentPageId) => {
    const state = get();
    let page: Page;
    if (templateId.startsWith(CUSTOM_TEMPLATE_PREFIX)) {
      const tpl = state.customTemplates.find((t) => t.id === templateId.slice(CUSTOM_TEMPLATE_PREFIX.length));
      page = tpl ? createPageFromCustomTemplate(tpl, title) : createPageFromTemplate('blank', title ?? 'Neue Seite');
    } else {
      page = createPageFromTemplate(templateId, title);
    }
    if (parentPageId) {
      const parentLoc = findPage(state.notebooks, parentPageId);
      if (parentLoc) {
        page.parentId = parentPageId;
        // Unterseite landet im Abschnitt der Elternseite.
        sectionId = parentLoc.section.id;
      }
    }
    let sid = sectionId ?? state.activeSectionId;
    let notebookId = state.activeNotebookId;

    const sectionLoc = findSection(state.notebooks, sid);
    const nbForSection = sectionLoc?.notebook ?? state.notebooks.find((n) => n.id === notebookId) ?? state.notebooks[0];
    if (!nbForSection) return null;
    notebookId = nbForSection.id;

    let createSectionName: string | null = null;
    if (!sid || !findSection(state.notebooks, sid) || sectionLoc?.notebook.id !== notebookId) {
      const existing = orderedSections(nbForSection.sections)[0];
      if (existing) {
        sid = existing.section.id;
      } else {
        createSectionName = 'Allgemein';
      }
    }

    let newSectionId: string | null = null;
    let finalSid = sid ?? '';
    get().mutate((draft) => {
      const nb = draft.find((n) => n.id === notebookId);
      if (!nb) return;
      if (createSectionName) {
        const sec = createSection(createSectionName);
        nb.sections.push(sec);
        newSectionId = sec.id;
        finalSid = sec.id;
      }
      const loc = findSection(draft, finalSid);
      if (loc) loc.section.pages.push(page);
      touchUpdated(nb);
    }, { history: false });
    if (newSectionId) finalSid = newSectionId;
    set({
      activeNotebookId: notebookId,
      activeSectionId: finalSid || null,
      activePageId: page.id,
      selectedBlockId: null,
    });
    return page.id;
  },

  createSubpage: (parentPageId, templateId = 'blank', title) => {
    const loc = findPage(get().notebooks, parentPageId);
    if (!loc) return null;
    return get().addPage(loc.section.id, templateId, title ?? 'Neue Unterseite', parentPageId);
  },

  setPageParent: (pageId, parentId) => {
    const state = get();
    const loc = findPage(state.notebooks, pageId);
    if (!loc) return;
    if (parentId === pageId) {
      get().toast('Eine Seite kann nicht ihre eigene Unterseite sein.', 'warn');
      return;
    }
    if (parentId) {
      const parent = findPage(state.notebooks, parentId);
      if (!parent || parent.notebook.id !== loc.notebook.id) {
        get().toast('Übergeordnete Seite nicht gefunden.', 'warn');
        return;
      }
      // Zyklen verhindern: parentId darf keine Unterseite von pageId sein.
      let cur: Page | undefined = parent.page;
      const guard = new Set<string>();
      while (cur?.parentId && !guard.has(cur.id)) {
        guard.add(cur.id);
        if (cur.parentId === pageId) {
          get().toast('Diese Verschiebung würde einen Kreis erzeugen.', 'warn');
          return;
        }
        cur = loc.section.pages.find((p) => p.id === cur!.parentId);
        if (cur && parent.section.id !== loc.section.id) {
          const other = findPage(state.notebooks, cur.id);
          if (other) cur = other.page;
        }
      }
    }
    get().mutate((draft) => {
      const l = findPage(draft, pageId);
      if (l) {
        l.page.parentId = parentId;
        l.page.updatedAt = Date.now();
        touchUpdated(l.notebook);
      }
    });
  },

  duplicateCurrentPage: () => {
    const state = get();
    const loc = findPage(state.notebooks, state.activePageId);
    if (!loc) return;
    const copy = clonePageWithNewIds(loc.page);
    get().mutate((draft) => {
      const l = findPage(draft, loc.page.id);
      if (!l) return;
      const idx = l.section.pages.indexOf(l.page);
      l.section.pages.splice(idx + 1, 0, copy);
      touchUpdated(l.notebook);
    });
    set({ activePageId: copy.id, selectedBlockId: null });
  },

  deletePage: (pageId) => {
    const state = get();
    const loc = findPage(state.notebooks, pageId);
    if (!loc) return;
    const notebookId = loc.notebook.id;
    const sectionId = loc.section.id;
    get().mutate((draft) => {
      const nb = draft.find((n) => n.id === notebookId);
      if (!nb) return;
      trashPageInNotebook(nb, pageId);
      const anyPage = nb.sections.some((s) => s.pages.length > 0);
      if (!anyPage) {
        const sec = nb.sections.find((s) => s.id === sectionId) ?? nb.sections[0];
        if (sec) sec.pages.push(createPage('Neue Seite', 'lined'));
      }
      touchUpdated(nb);
    });
    if (get().activePageId === pageId) {
      const nb = get().notebooks.find((n) => n.id === notebookId);
      const first = nb ? firstPageOfNotebook(nb) : null;
      set({
        activeNotebookId: nb?.id ?? null,
        activeSectionId: first?.section.id ?? null,
        activePageId: first?.page.id ?? null,
        selectedBlockId: null,
      });
    }
  },

  restorePage: (pageId) => {
    const found = findTrashedPage(get().notebooks, pageId);
    if (!found) return;
    if (found.notebook.deletedAt) {
      get().toast('Bitte zuerst das Notizbuch wiederherstellen.', 'warn');
      return;
    }
    const notebookId = found.notebook.id;
    get().mutate((draft) => {
      const nb = draft.find((n) => n.id === notebookId);
      if (!nb) return;
      restorePageInNotebook(nb, pageId);
      touchUpdated(nb);
    });
    const loc = findPage(get().notebooks, pageId);
    if (loc) {
      set({
        activeNotebookId: loc.notebook.id,
        activeSectionId: loc.section.id,
        activePageId: loc.page.id,
        selectedBlockId: null,
      });
    }
    get().toast(`Seite „${found.entry.page.title}“ wiederhergestellt.`, 'ok');
  },

  purgePage: (pageId) => {
    const found = findTrashedPage(get().notebooks, pageId);
    if (!found) return;
    get().mutate((draft) => {
      for (const nb of draft) {
        if (!nb.trash) continue;
        nb.trash = nb.trash.filter((t) => t.page.id !== pageId);
      }
    });
    void removeUnusedAssets(collectNotebooksAssetIds(get().notebooks));
    get().toast('Seite endgültig gelöscht.', 'info');
  },

  emptyTrash: (notebookId) => {
    get().mutate((draft) => {
      for (const nb of draft) {
        if (notebookId && nb.id !== notebookId) continue;
        if (nb.trash && nb.trash.length) nb.trash = [];
      }
    });
    void removeUnusedAssets(collectNotebooksAssetIds(get().notebooks));
    get().toast('Papierkorb geleert.', 'info');
  },

  renamePage: (pageId, title) => {
    const t = title.trim();
    if (!t) return;
    get().mutate((draft) => {
      const loc = findPage(draft, pageId);
      if (loc) {
        loc.page.title = t;
        loc.page.updatedAt = Date.now();
        touchUpdated(loc.notebook);
      }
    }, { history: false });
  },

  setPageBackground: (pageId, background) => {
    get().mutate((draft) => {
      const loc = findPage(draft, pageId);
      if (loc) {
        loc.page.background = background;
        loc.page.updatedAt = Date.now();
        touchUpdated(loc.notebook);
      }
    });
  },

  movePage: (pageId, dir) => {
    const state = get();
    const loc = findPage(state.notebooks, pageId);
    if (!loc) return;
    get().mutate((draft) => {
      const l = findPage(draft, pageId);
      if (l) {
        movePageInSection(l.section, pageId, dir);
        touchUpdated(l.notebook);
      }
    });
  },

  toggleFavoritePage: (pageId) => {
    get().mutate((draft) => {
      const loc = findPage(draft, pageId);
      if (loc) loc.page.favorite = !loc.page.favorite;
    }, { history: false });
  },

  addTag: (pageId, tag) => {
    const t = tag.trim().replace(/^#/, '');
    if (!t) return;
    get().mutate((draft) => {
      const loc = findPage(draft, pageId);
      if (!loc) return;
      if (!loc.page.tags.some((x) => x.toLowerCase() === t.toLowerCase())) {
        loc.page.tags.push(t);
        loc.page.updatedAt = Date.now();
        touchUpdated(loc.notebook);
      }
    });
  },

  removeTag: (pageId, tag) => {
    get().mutate((draft) => {
      const loc = findPage(draft, pageId);
      if (!loc) return;
      loc.page.tags = loc.page.tags.filter((x) => x !== tag);
      loc.page.updatedAt = Date.now();
      touchUpdated(loc.notebook);
    });
  },

  /* ------------------------- Blöcke ------------------------- */

  addBlock: (block) => {
    const state = get();
    const loc = findPage(state.notebooks, state.activePageId);
    if (!loc) return;
    get().mutate((draft) => {
      const l = findPage(draft, loc.page.id);
      if (!l) return;
      l.page.blocks.push(block);
      l.page.updatedAt = Date.now();
      touchUpdated(l.notebook);
    });
    set({ selectedBlockId: block.id, tool: 'select' });
  },

  updateBlock: (pageId, blockId, patch, opts) => {
    get().mutate((draft) => {
      const loc = findPage(draft, pageId);
      if (!loc) return;
      const idx = loc.page.blocks.findIndex((b) => b.id === blockId);
      if (idx < 0) return;
      const merged = { ...loc.page.blocks[idx], ...patch } as Block;
      if (merged.id !== blockId || merged.type !== loc.page.blocks[idx].type) {
        merged.id = blockId;
      }
      loc.page.blocks[idx] = merged;
      loc.page.updatedAt = Date.now();
      touchUpdated(loc.notebook);
    }, opts);
  },

  removeBlock: (pageId, blockId) => {
    get().mutate((draft) => {
      const loc = findPage(draft, pageId);
      if (!loc) return;
      loc.page.blocks = loc.page.blocks.filter((b) => b.id !== blockId);
      loc.page.updatedAt = Date.now();
      touchUpdated(loc.notebook);
    });
    if (get().selectedBlockId === blockId) set({ selectedBlockId: null });
  },

  duplicateBlock: (pageId, blockId) => {
    const state = get();
    const loc = findPage(state.notebooks, pageId);
    const block = loc?.page.blocks.find((b) => b.id === blockId);
    if (!block) return;
    const copy = cloneBlockWithNewId(block);
    get().mutate((draft) => {
      const l = findPage(draft, pageId);
      if (!l) return;
      l.page.blocks.push(copy);
      l.page.updatedAt = Date.now();
      touchUpdated(l.notebook);
    });
    set({ selectedBlockId: copy.id });
  },

  bringToFront: (pageId, blockId) => {
    get().mutate((draft) => {
      const loc = findPage(draft, pageId);
      if (!loc) return;
      const idx = loc.page.blocks.findIndex((b) => b.id === blockId);
      if (idx < 0 || idx === loc.page.blocks.length - 1) return;
      const [b] = loc.page.blocks.splice(idx, 1);
      loc.page.blocks.push(b);
      loc.page.updatedAt = Date.now();
    });
  },

  updateChecklistItem: (pageId, blockId, itemId, patch, opts) => {
    get().mutate((draft) => {
      const loc = findPage(draft, pageId);
      if (!loc) return;
      const block = loc.page.blocks.find((b) => b.id === blockId);
      if (!block || block.type !== 'checklist') return;
      const item = block.items.find((it) => it.id === itemId);
      if (!item) return;
      const reminderChanged = 'reminderAt' in patch && patch.reminderAt !== item.reminderAt;
      Object.assign(item, patch);
      if (reminderChanged) item.reminderNotifiedAt = null;
      if (patch.done === true && item.reminderAt != null) item.reminderNotifiedAt = item.reminderAt;
      loc.page.updatedAt = Date.now();
      touchUpdated(loc.notebook);
    }, opts ?? { history: false });
  },

  markReminderNotified: (notebookId, pageId, blockId, itemId) => {
    get().mutate((draft) => {
      const nb = draft.find((n) => n.id === notebookId);
      if (!nb) return;
      for (const sec of nb.sections) {
        const page = sec.pages.find((p) => p.id === pageId);
        if (!page) continue;
        const block = page.blocks.find((b) => b.id === blockId);
        if (!block || block.type !== 'checklist') return;
        const item = block.items.find((it) => it.id === itemId);
        if (!item || item.reminderAt == null) return;
        item.reminderNotifiedAt = item.reminderAt;
        return;
      }
    }, { history: false });
  },

  insertImage: async () => {
    const state = get();
    if (!state.activePageId) return;
    try {
      const file = await host.openFile({ extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'], mime: 'image/*' });
      if (!file) return;
      const asset = addAsset(file.name, guessImageMime(file.name), file.data);
      let w = 320;
      let h = 240;
      const probe = await probeImageSize(file.data, guessImageMime(file.name));
      if (probe && probe.width > 0 && probe.height > 0) {
        w = Math.min(420, Math.max(160, probe.width));
        h = Math.max(80, Math.round((w * probe.height) / probe.width));
      }
      const offset = (state.notebooks.length + Date.now()) % 5 * 24;
      get().addBlock({
        id: uid('image'),
        type: 'image',
        x: 60 + offset,
        y: 80 + offset,
        w,
        h,
        assetId: asset.id,
        alt: file.name,
      });
    } catch (e) {
      get().toast('Bild konnte nicht eingefügt werden: ' + errText(e), 'err');
    }
  },

  insertAttachment: async () => {
    if (!get().activePageId) return;
    try {
      const file = await host.openFile({});
      if (!file) return;
      const asset = addAsset(file.name, guessAttachmentMime(file.name), file.data);
      const offset = (Date.now() % 5) * 24;
      const block: Block = {
        id: uid('attachment'),
        type: 'attachment',
        x: 60 + offset,
        y: 300 + offset,
        w: 380,
        h: 84,
        assetId: asset.id,
        name: asset.name,
        mime: asset.mime,
        size: asset.size,
      };
      get().addBlock(block);
    } catch (e) {
      get().toast('Anhang konnte nicht eingefügt werden: ' + errText(e), 'err');
    }
  },

  /* ------------------------- Zeichnungen ------------------------- */

  addStroke: (pageId, stroke) => {
    get().mutate((draft) => {
      const loc = findPage(draft, pageId);
      if (!loc) return;
      loc.page.strokes.push(stroke);
      loc.page.updatedAt = Date.now();
      touchUpdated(loc.notebook);
    });
  },

  setStrokes: (pageId, strokes) => {
    get().mutate((draft) => {
      const loc = findPage(draft, pageId);
      if (!loc) return;
      loc.page.strokes = strokes;
      loc.page.updatedAt = Date.now();
      touchUpdated(loc.notebook);
    }, { history: false });
  },

  /* ------------------------- Speichern / Autosave ------------------------- */

  saveLibrary: async () => {
    const state = get();
    if (!state.ready) return;
    try {
      await kv.set(LIB_KEY, JSON.stringify({ version: 2, notebooks: state.notebooks }));
    } catch (e) {
      console.warn('[NeroNotizen] Lokales Speichern fehlgeschlagen', e);
    }
  },

  autosaveNow: async () => {
    const state = get();
    if (!state.ready || state.saving) return;
    set({ saving: true });
    try {
      const payload = JSON.stringify({ version: 2, notebooks: state.notebooks });
      await kv.set(LIB_KEY, payload);
      await writeAutosave('neronotizen', AUTOSAVE_DOC_ID, 'NeroNotizen-Bibliothek', textToBytes(payload));
      set({ lastAutosaveAt: Date.now(), saving: false });
    } catch (e) {
      console.warn('[NeroNotizen] Autosave fehlgeschlagen', e);
      set({ saving: false });
    }
  },

  restartAutosave: () => {
    if (autosaveTimer) clearInterval(autosaveTimer);
    let seconds = 20;
    try {
      seconds = Math.max(5, getSettings().autosaveSeconds || 20);
    } catch {
      seconds = 20;
    }
    autosaveTimer = setInterval(() => {
      const s = useApp.getState();
      if (s.ready) void s.autosaveNow();
    }, seconds * 1000);
  },

  /* ------------------------- Eigene Vorlagen ------------------------- */

  saveCurrentPageAsTemplate: (name) => {
    const state = get();
    const loc = findPage(state.notebooks, state.activePageId);
    const clean = name.trim();
    if (!loc || !clean) return null;
    const tpl = customTemplateFromPage(loc.page, clean);
    const next = [...state.customTemplates, tpl];
    set({ customTemplates: next });
    void persistCustomTemplates(next);
    get().toast(`Vorlage „${tpl.name}“ gespeichert.`, 'ok');
    return tpl.id;
  },

  deleteCustomTemplate: (id) => {
    const next = get().customTemplates.filter((t) => t.id !== id);
    set({ customTemplates: next });
    void persistCustomTemplates(next);
    get().toast('Eigene Vorlage gelöscht.', 'info');
  },

  /* ------------------------- Lernkarten ------------------------- */

  generateFlashcardsFromCurrentPage: () => {
    const state = get();
    const loc = findPage(state.notebooks, state.activePageId);
    if (!loc) return 0;
    const existing = loc.notebook.flashcards ?? [];
    const cards = generateFlashcardsFromPage(loc.page, existing.map((c) => c.front));
    if (!cards.length) {
      get().toast('Keine Lernkarten erkannt. Nutze „Begriff: Definition“, „Frage? Antwort“ oder Überschrift + Abschnitt.', 'warn');
      return 0;
    }
    get().mutate((draft) => {
      const nb = draft.find((n) => n.id === loc.notebook.id);
      if (!nb) return;
      nb.flashcards = [...(nb.flashcards ?? []), ...cards];
      touchUpdated(nb);
    });
    get().toast(`${cards.length} Lernkarte(n) aus der Seite erzeugt.`, 'ok');
    return cards.length;
  },

  generateFlashcardsFromNotebook: () => {
    const state = get();
    const nb = state.notebooks.find((n) => n.id === state.activeNotebookId);
    if (!nb) return 0;
    const cards = generateFlashcardsFromNotebook(nb);
    if (!cards.length) {
      get().toast('Keine neuen Lernkarten im Notizbuch gefunden.', 'warn');
      return 0;
    }
    get().mutate((draft) => {
      const target = draft.find((n) => n.id === nb.id);
      if (!target) return;
      target.flashcards = [...(target.flashcards ?? []), ...cards];
      touchUpdated(target);
    });
    get().toast(`${cards.length} Lernkarte(n) im Notizbuch erzeugt.`, 'ok');
    return cards.length;
  },

  reviewFlashcard: (cardId, correct) => {
    const state = get();
    const nb = state.notebooks.find((n) => n.id === state.activeNotebookId);
    if (!nb) return;
    get().mutate((draft) => {
      const target = draft.find((n) => n.id === nb.id);
      if (!target?.flashcards) return;
      target.flashcards = target.flashcards.map((c) => (c.id === cardId ? reviewCard(c, correct) : c));
      touchUpdated(target);
    }, { history: false });
  },

  removeFlashcard: (cardId) => {
    const state = get();
    const nb = state.notebooks.find((n) => n.id === state.activeNotebookId);
    if (!nb) return;
    get().mutate((draft) => {
      const target = draft.find((n) => n.id === nb.id);
      if (!target?.flashcards) return;
      target.flashcards = target.flashcards.filter((c) => c.id !== cardId);
    }, { history: false });
  },

  resetFlashcardProgress: () => {
    const state = get();
    const nb = state.notebooks.find((n) => n.id === state.activeNotebookId);
    if (!nb) return;
    get().mutate((draft) => {
      const target = draft.find((n) => n.id === nb.id);
      if (!target?.flashcards) return;
      target.flashcards = target.flashcards.map((c) => ({ ...c, box: 1, lastReviewedAt: null, correctCount: 0, wrongCount: 0 }));
    }, { history: false });
    get().toast('Lernfortschritt zurückgesetzt.', 'info');
  },

  /* ------------------------- Versionen ------------------------- */

  savePageVersion: (pageId, label) => {
    const state = get();
    const id = pageId ?? state.activePageId;
    if (!id) return false;
    let ok = false;
    get().mutate((draft) => {
      const loc = findPage(draft, id);
      if (!loc) return;
      loc.page.versions = [snapshotPage(loc.page, label), ...(loc.page.versions ?? [])].slice(0, MAX_PAGE_VERSIONS);
      loc.page.updatedAt = Date.now();
      touchUpdated(loc.notebook);
      ok = true;
    }, { history: false });
    if (ok) get().toast('Version gesichert.', 'ok');
    return ok;
  },

  restorePageVersion: (pageId, versionId) => {
    let ok = false;
    get().mutate((draft) => {
      const loc = findPage(draft, pageId);
      if (!loc) return;
      const version = (loc.page.versions ?? []).find((v) => v.id === versionId);
      if (!version) return;
      const updated = applyPageVersion(loc.page, versionId);
      if (!updated) return;
      const backup = snapshotPage(loc.page, 'Vor Wiederherstellung');
      loc.page.title = updated.title;
      loc.page.background = updated.background;
      loc.page.blocks = updated.blocks;
      loc.page.strokes = updated.strokes;
      loc.page.updatedAt = Date.now();
      loc.page.versions = [backup, version, ...(loc.page.versions ?? []).filter((v) => v.id !== versionId)].slice(0, MAX_PAGE_VERSIONS);
      touchUpdated(loc.notebook);
      ok = true;
    });
    set({ selectedBlockId: null });
    if (ok) get().toast('Version wiederhergestellt. Der vorherige Stand wurde gesichert.', 'ok');
    else get().toast('Version nicht gefunden.', 'warn');
    return ok;
  },

  removePageVersion: (pageId, versionId) => {
    let ok = false;
    get().mutate((draft) => {
      const loc = findPage(draft, pageId);
      if (!loc) return;
      ok = deletePageVersion(loc.page, versionId);
    }, { history: false });
    return ok;
  },

  /* ------------------------- Sitzungssperre ------------------------- */

  lockNotebook: async (id, password) => {
    try {
      const verifier = await createLockVerifier(password);
      get().mutate((draft) => {
        const nb = draft.find((n) => n.id === id);
        if (nb) nb.lock = { verifier };
      }, { history: false });
      set((s) => ({ sessionUnlocked: s.sessionUnlocked.filter((x) => x !== id) }));
      get().toast('Notizbuch gesperrt. Zum Öffnen ist das Passwort nötig.', 'ok');
      return null;
    } catch (e) {
      return errText(e);
    }
  },

  unlockNotebook: async (id, password) => {
    const nb = get().notebooks.find((n) => n.id === id);
    if (!nb) return false;
    if (!nb.lock) {
      set((s) => ({ sessionUnlocked: s.sessionUnlocked.includes(id) ? s.sessionUnlocked : [...s.sessionUnlocked, id] }));
      return true;
    }
    const ok = await verifyLockPassword(nb.lock.verifier, password);
    if (ok) {
      set((s) => ({ sessionUnlocked: s.sessionUnlocked.includes(id) ? s.sessionUnlocked : [...s.sessionUnlocked, id] }));
    }
    return ok;
  },

  removeNotebookLock: async (id, password) => {
    const nb = get().notebooks.find((n) => n.id === id);
    if (!nb) return 'Notizbuch nicht gefunden.';
    if (nb.lock) {
      const ok = await verifyLockPassword(nb.lock.verifier, password);
      if (!ok) return 'Falsches Passwort.';
    }
    get().mutate((draft) => {
      const target = draft.find((n) => n.id === id);
      if (target) target.lock = null;
    }, { history: false });
    set((s) => ({ sessionUnlocked: [...new Set([...s.sessionUnlocked, id])] }));
    get().toast('Notizbuchsperre entfernt.', 'ok');
    return null;
  },

  lockSession: (notebookId) => {
    const id = notebookId ?? get().activeNotebookId;
    if (!id) return;
    const nb = get().notebooks.find((n) => n.id === id);
    if (!nb?.lock) return;
    set((s) => ({ sessionUnlocked: s.sessionUnlocked.filter((x) => x !== id), selectedBlockId: null }));
    get().toast('Notizbuch gesperrt.', 'info');
  },

  /* ------------------------- Dateien ------------------------- */

  saveNotebookAs: async (password) => {
    const state = get();
    const nb = state.notebooks.find((n) => n.id === state.activeNotebookId);
    if (!nb) return;
    set({ saving: true });
    try {
      let bytes = serializeNotebook(nb, state.customTemplates);
      const encrypted = !!(password && password.trim());
      if (encrypted) bytes = await encryptNotebookBytes(bytes, password!);
      const res = await host.saveFile({
        name: sanitizeFileName(nb.title, 'Notizbuch') + '.neronotizen',
        extensions: ['neronotizen'],
        data: bytes,
        mime: encrypted ? 'application/octet-stream' : 'application/zip',
        subdir: 'NeroNotizen',
      });
      if (res.cancelled) {
        set({ saving: false });
        return;
      }
      set({ saving: false, dirty: false, lastSavedAt: Date.now() });
      await recordRecent({ app: 'neronotizen', name: res.name, path: res.path, data: bytes, meta: { notebookId: nb.id, encrypted } });
      get().toast(encrypted ? `Verschlüsselt gespeichert: ${res.name}` : `Notizbuch gespeichert: ${res.name}`, 'ok');
    } catch (e) {
      set({ saving: false });
      get().toast('Speichern fehlgeschlagen: ' + errText(e), 'err');
    }
  },

  openNotebookFile: async () => {
    try {
      const file = await host.openFile({ extensions: ['neronotizen'] });
      if (!file) return;
      await get().requestOpenBytes(file.data, file.name, file.path);
    } catch (e) {
      get().toast('Öffnen fehlgeschlagen: ' + errText(e), 'err');
    }
  },

  requestOpenBytes: async (bytes, fileName, path) => {
    if (isEncryptedNotebook(bytes)) {
      set({ pendingUnlock: { bytes, fileName, path } });
      return;
    }
    get().importBytes(bytes, fileName, path);
  },

  importBytes: (bytes, fileName, path, opts) => {
    try {
      const parsed = parseNotebookBytes(bytes);
      for (const a of parsed.assets) putLoadedAsset({ id: a.id, name: a.name, mime: a.mime }, a.bytes);
      void persistAllAssets(parsed.assets.map((a) => a.id));
      const nb = parsed.notebook;
      const exists = get().notebooks.some((n) => n.id === nb.id);
      const first = firstPageOfNotebook(nb);
      if (parsed.customTemplates && parsed.customTemplates.length) {
        const state = get();
        const merged = [...state.customTemplates];
        for (const tpl of parsed.customTemplates) {
          if (!merged.some((t) => t.id === tpl.id)) merged.push(tpl);
        }
        set({ customTemplates: merged });
        void persistCustomTemplates(merged);
      }
      set((s) => ({
        notebooks: exists ? s.notebooks.map((n) => (n.id === nb.id ? nb : n)) : [...s.notebooks, nb],
        activeNotebookId: nb.id,
        activeSectionId: first?.section.id ?? orderedSections(nb.sections)[0]?.section.id ?? null,
        activePageId: first?.page.id ?? null,
        selectedBlockId: null,
        tagFilter: null,
        dirty: !path,
        history: [],
        future: [],
        sessionUnlocked: opts?.unlocked || !nb.lock ? [...new Set([...s.sessionUnlocked, nb.id])] : s.sessionUnlocked.filter((x) => x !== nb.id),
      }));
      scheduleLocalSave();
      void recordRecent({ app: 'neronotizen', name: fileName, path, data: bytes, meta: { notebookId: nb.id } });
      get().toast(`${path ? 'Geöffnet' : 'Importiert'}: ${nb.title}`, 'ok');
      return true;
    } catch (e) {
      get().toast('Datei konnte nicht geöffnet werden: ' + errText(e), 'err');
      return false;
    }
  },

  unlockPending: async (password) => {
    const pending = get().pendingUnlock;
    if (!pending) return;
    try {
      const decrypted = await decryptNotebookBytes(pending.bytes, password);
      set({ pendingUnlock: null });
      const ok = get().importBytes(decrypted, pending.fileName, pending.path, { unlocked: true });
      if (ok) {
        // Im Verlauf bleiben die verschlüsselten Bytes, damit ein erneutes Öffnen wieder nach dem Passwort fragt.
        await recordRecent({
          app: 'neronotizen',
          name: pending.fileName,
          path: pending.path,
          data: pending.bytes,
          meta: { encrypted: true },
        }).catch(() => undefined);
      }
    } catch (e) {
      set({ pendingUnlock: { ...pending, error: errText(e) } });
    }
  },

  cancelPendingUnlock: () => set({ pendingUnlock: null }),

  /* ------------------------- Export ------------------------- */

  exportPdfNotebook: async () => {
    const state = get();
    const nb = state.notebooks.find((n) => n.id === state.activeNotebookId);
    if (!nb) return;
    try {
      const html = buildNotebookDocument(nb, allPages(nb).map((p) => p.page), readExportTheme(), getAssetDataUrl);
      const res = await host.savePdf({ html, name: sanitizeFileName(nb.title, 'Notizbuch') + '.pdf' });
      if (!res.cancelled) get().toast(`PDF gespeichert: ${res.name}`, 'ok');
    } catch (e) {
      get().toast('PDF-Export fehlgeschlagen: ' + errText(e), 'err');
    }
  },

  exportPdfPage: async () => {
    const state = get();
    const loc = findPage(state.notebooks, state.activePageId);
    if (!loc) return;
    try {
      const html = buildPageDocument(loc.page, readExportTheme(), getAssetDataUrl);
      const res = await host.savePdf({ html, name: sanitizeFileName(loc.page.title, 'Notiz') + '.pdf' });
      if (!res.cancelled) get().toast(`PDF gespeichert: ${res.name}`, 'ok');
    } catch (e) {
      get().toast('PDF-Export fehlgeschlagen: ' + errText(e), 'err');
    }
  },

  exportPageHtml: async () => {
    const state = get();
    const loc = findPage(state.notebooks, state.activePageId);
    if (!loc) return;
    try {
      const html = buildPageDocument(loc.page, readExportTheme(), getAssetDataUrl);
      const res = await host.saveFile({
        name: sanitizeFileName(loc.page.title, 'Notiz') + '.html',
        extensions: ['html'],
        data: textToBytes(html),
        mime: 'text/html',
        subdir: 'NeroNotizen',
      });
      if (!res.cancelled) get().toast(`HTML exportiert: ${res.name}`, 'ok');
    } catch (e) {
      get().toast('HTML-Export fehlgeschlagen: ' + errText(e), 'err');
    }
  },

  exportPageMarkdown: async () => {
    const state = get();
    const loc = findPage(state.notebooks, state.activePageId);
    if (!loc) return;
    try {
      const md = pageToMarkdown(loc.page);
      const res = await host.saveFile({
        name: sanitizeFileName(loc.page.title, 'Notiz') + '.md',
        extensions: ['md'],
        data: textToBytes(md),
        mime: 'text/markdown',
        subdir: 'NeroNotizen',
      });
      if (!res.cancelled) get().toast(`Markdown exportiert: ${res.name}`, 'ok');
    } catch (e) {
      get().toast('Markdown-Export fehlgeschlagen: ' + errText(e), 'err');
    }
  },

  exportNotebookMarkdown: async () => {
    const state = get();
    const nb = state.notebooks.find((n) => n.id === state.activeNotebookId);
    if (!nb) return;
    try {
      const md = notebookToMarkdown(nb);
      const res = await host.saveFile({
        name: sanitizeFileName(nb.title, 'Notizbuch') + '.md',
        extensions: ['md'],
        data: textToBytes(md),
        mime: 'text/markdown',
        subdir: 'NeroNotizen',
      });
      if (!res.cancelled) get().toast(`Markdown exportiert: ${res.name}`, 'ok');
    } catch (e) {
      get().toast('Markdown-Export fehlgeschlagen: ' + errText(e), 'err');
    }
  },

  importMarkdownFile: async () => {
    try {
      const file = await host.openFile({ extensions: ['md', 'markdown', 'txt'] });
      if (!file) return;
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'Import';
      const page = markdownToPage(bytesToText(file.data), baseName);
      const state = get();
      const loc = findPage(state.notebooks, state.activePageId);
      const sid = loc?.section.id ?? state.activeSectionId;
      if (!sid) return;
      get().mutate((draft) => {
        const l = findSection(draft, sid);
        if (!l) return;
        l.section.pages.push(page);
        touchUpdated(l.notebook);
      });
      set({ activePageId: page.id, selectedBlockId: null });
      get().toast(`Markdown importiert: ${file.name}`, 'ok');
    } catch (e) {
      get().toast('Markdown-Import fehlgeschlagen: ' + errText(e), 'err');
    }
  },
}));

/* ------------------------------------------------------------------ */
/* Hilfsfunktionen für Komponenten                                     */
/* ------------------------------------------------------------------ */

export function currentNotebook(state: Pick<AppState, 'notebooks' | 'activeNotebookId'>): Notebook | null {
  return state.notebooks.find((n) => n.id === state.activeNotebookId) ?? null;
}

export function currentPage(state: Pick<AppState, 'notebooks' | 'activePageId'>): Page | null {
  return findPage(state.notebooks, state.activePageId)?.page ?? null;
}

/** Exportiert eine Asset-Datei (z. B. Anhang) über den Speichern-Dialog. */
export async function exportAttachmentBlock(assetId: string, name: string, mime: string): Promise<boolean> {
  const bytes = getAssetBytes(assetId);
  if (!bytes) {
    useApp.getState().toast('Anhang ist nicht verfügbar.', 'err');
    return false;
  }
  try {
    const res = await host.saveFile({ name, extensions: name.includes('.') ? [name.split('.').pop()!] : [], data: bytes, mime, subdir: 'NeroNotizen' });
    if (!res.cancelled) useApp.getState().toast(`Gespeichert: ${res.name}`, 'ok');
    return !res.cancelled;
  } catch (e) {
    useApp.getState().toast('Anhang konnte nicht gespeichert werden: ' + errText(e), 'err');
    return false;
  }
}

function guessImageMime(name: string): string {
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'svg') return 'image/svg+xml';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'bmp') return 'image/bmp';
  return 'image/png';
}

function guessAttachmentMime(name: string): string {
  const m = guessImageMime(name);
  if (m !== 'image/png') return m;
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  if (ext === 'png') return 'image/png';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'txt') return 'text/plain';
  if (ext === 'json') return 'application/json';
  if (ext === 'zip') return 'application/zip';
  return 'application/octet-stream';
}

function probeImageSize(bytes: Uint8Array, mime: string): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    if (typeof Image === 'undefined' || typeof URL === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: mime });
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
        URL.revokeObjectURL(url);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    } catch {
      resolve(null);
    }
  });
}

/** Nur für Tests: setzt die App in einen bekannten Zustand. */
export function __setNotebooksForTests(notebooks: Notebook[], pageId?: string): void {
  const nb = liveNotebooks(notebooks)[0] ?? notebooks[0];
  const loc = pageId ? findPage(notebooks, pageId) : nb ? firstPageOfNotebook(nb) : null;
  useApp.setState({
    ready: true,
    notebooks,
    activeNotebookId: nb?.id ?? null,
    activeSectionId: loc?.section.id ?? null,
    activePageId: loc?.page.id ?? null,
    selectedBlockId: null,
    history: [],
    future: [],
    dirty: false,
    sessionUnlocked: [],
    pendingUnlock: null,
  });
}

export type { ChecklistItem, Flashcard, ShapeKind, TaskPriority };
