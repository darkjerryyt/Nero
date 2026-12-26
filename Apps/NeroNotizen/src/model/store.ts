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
import {
  allPages,
  cloneBlockWithNewId,
  clonePageWithNewIds,
  collectAssetIds,
  collectNotebooksAssetIds,
  createNotebook,
  createPage,
  createSection,
  deleteSectionTree,
  findPage,
  findSection,
  firstPageOfNotebook,
  movePageInSection,
  moveSectionAmongSiblings,
  orderedSections,
} from './notebook';
import { parseNotebookBytes, serializeNotebook } from './serialization';
import { createPageFromTemplate } from './templates';
import type { BackgroundType, Block, Notebook, Page, Stroke } from './types';

const LIB_KEY = 'nn:library';
const AUTOSAVE_DOC_ID = 'library';

export type Tool = 'select' | 'pen' | 'highlighter' | 'eraser';

export interface ToastMsg {
  id: string;
  text: string;
  kind: 'info' | 'ok' | 'warn' | 'err';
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

export interface AppState {
  ready: boolean;
  notebooks: Notebook[];
  activeNotebookId: string | null;
  activeSectionId: string | null;
  activePageId: string | null;
  selectedBlockId: string | null;
  tool: Tool;
  penColor: string;
  penWidth: number;
  tagFilter: string | null;
  dirty: boolean;
  saving: boolean;
  lastAutosaveAt: number | null;
  lastSavedAt: number | null;
  history: string[];
  future: string[];
  toasts: ToastMsg[];

  init: () => Promise<void>;
  toast: (text: string, kind?: ToastMsg['kind']) => void;
  dismissToast: (id: string) => void;

  selectPage: (pageId: string) => void;
  selectSection: (sectionId: string) => void;
  selectBlock: (blockId: string | null) => void;
  setTool: (tool: Tool) => void;
  setPen: (color: string, width?: number) => void;
  setTagFilter: (tag: string | null) => void;

  beginAction: () => void;
  undo: () => void;
  redo: () => void;
  mutate: (fn: (draft: Notebook[]) => void, opts?: { history?: boolean }) => void;

  newNotebook: (title: string) => void;
  renameNotebook: (id: string, title: string) => void;
  deleteNotebook: (id: string) => void;
  switchNotebook: (id: string) => void;

  addSection: (parentId: string | null, name: string) => string | null;
  renameSection: (sectionId: string, name: string) => void;
  deleteSection: (sectionId: string) => void;
  moveSection: (sectionId: string, dir: -1 | 1) => void;

  addPage: (sectionId: string | null, templateId: string, title?: string) => string | null;
  duplicateCurrentPage: () => void;
  deletePage: (pageId: string) => void;
  renamePage: (pageId: string, title: string) => void;
  setPageBackground: (pageId: string, background: BackgroundType) => void;
  movePage: (pageId: string, dir: -1 | 1) => void;
  addTag: (pageId: string, tag: string) => void;
  removeTag: (pageId: string, tag: string) => void;

  addBlock: (block: Block) => void;
  updateBlock: (pageId: string, blockId: string, patch: Partial<Block>, opts?: { history?: boolean }) => void;
  removeBlock: (pageId: string, blockId: string) => void;
  duplicateBlock: (pageId: string, blockId: string) => void;
  bringToFront: (pageId: string, blockId: string) => void;
  insertImage: () => Promise<void>;
  insertAttachment: () => Promise<void>;

  addStroke: (pageId: string, stroke: Stroke) => void;
  setStrokes: (pageId: string, strokes: Stroke[]) => void;

  saveLibrary: () => Promise<void>;
  autosaveNow: () => Promise<void>;
  restartAutosave: () => void;
  saveNotebookAs: () => Promise<void>;
  openNotebookFile: () => Promise<void>;
  importBytes: (bytes: Uint8Array, fileName: string, path?: string) => boolean;
  exportPdfNotebook: () => Promise<void>;
  exportPdfPage: () => Promise<void>;
  exportPageHtml: () => Promise<void>;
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

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  notebooks: [],
  activeNotebookId: null,
  activeSectionId: null,
  activePageId: null,
  selectedBlockId: null,
  tool: 'select',
  penColor: '#00FF00',
  penWidth: 4,
  tagFilter: null,
  dirty: false,
  saving: false,
  lastAutosaveAt: null,
  lastSavedAt: null,
  history: [],
  future: [],
  toasts: [],

  /* ------------------------- Initialisierung ------------------------- */

  init: async () => {
    if (get().ready) return;
    try {
      await initPlatform();
    } catch (e) {
      console.warn('[NeroNotizen] Plattform-Initialisierung', e);
    }
    await loadAllAssets();
    let notebooks = await loadLibraryFromStorage();
    if (!notebooks || !notebooks.length) notebooks = [createNotebook('Mein Notizbuch')];
    const firstNotebook = notebooks[0];
    const first = firstPageOfNotebook(firstNotebook);
    set({
      notebooks,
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
          get().importBytes(loaded.data, loaded.entry.name, loaded.entry.path);
        }
      } else if (args.open) {
        const file = await host.readPath(args.open);
        if (file) get().importBytes(file.data, file.name, file.path);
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
    if (!loc) return;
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
  setPen: (color, width) =>
    set((s) => ({ penColor: color, penWidth: typeof width === 'number' ? Math.max(1, Math.min(30, width)) : s.penWidth })),
  setTagFilter: (tag) => set({ tagFilter: tag }),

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
      const nb = notebooks.find((n) => n.id === get().activeNotebookId) ?? notebooks[0];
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
      const nb = notebooks.find((n) => n.id === get().activeNotebookId) ?? notebooks[0];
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
    if (state.notebooks.length <= 1) {
      get().toast('Mindestens ein Notizbuch muss bestehen bleiben.', 'warn');
      return;
    }
    get().mutate((draft) => {
      const idx = draft.findIndex((n) => n.id === id);
      if (idx >= 0) draft.splice(idx, 1);
    });
    if (get().activeNotebookId === id) {
      const nb = get().notebooks[0];
      const first = firstPageOfNotebook(nb);
      set({
        activeNotebookId: nb.id,
        activeSectionId: first?.section.id ?? orderedSections(nb.sections)[0]?.section.id ?? null,
        activePageId: first?.page.id ?? null,
        selectedBlockId: null,
        tagFilter: null,
      });
    }
  },

  switchNotebook: (id) => {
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

  addPage: (sectionId, templateId, title) => {
    const state = get();
    const page = createPageFromTemplate(templateId, title);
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
      for (const sec of nb.sections) {
        const idx = sec.pages.findIndex((p) => p.id === pageId);
        if (idx >= 0) sec.pages.splice(idx, 1);
      }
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
      await kv.set(LIB_KEY, JSON.stringify({ version: 1, notebooks: state.notebooks }));
    } catch (e) {
      console.warn('[NeroNotizen] Lokales Speichern fehlgeschlagen', e);
    }
  },

  autosaveNow: async () => {
    const state = get();
    if (!state.ready || state.saving) return;
    set({ saving: true });
    try {
      const payload = JSON.stringify({ version: 1, notebooks: state.notebooks });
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

  /* ------------------------- Dateien ------------------------- */

  saveNotebookAs: async () => {
    const state = get();
    const nb = state.notebooks.find((n) => n.id === state.activeNotebookId);
    if (!nb) return;
    set({ saving: true });
    try {
      const bytes = serializeNotebook(nb);
      const res = await host.saveFile({
        name: sanitizeFileName(nb.title, 'Notizbuch') + '.neronotizen',
        extensions: ['neronotizen'],
        data: bytes,
        mime: 'application/zip',
        subdir: 'NeroNotizen',
      });
      if (res.cancelled) {
        set({ saving: false });
        return;
      }
      set({ saving: false, dirty: false, lastSavedAt: Date.now() });
      await recordRecent({ app: 'neronotizen', name: res.name, path: res.path, data: bytes, meta: { notebookId: nb.id } });
      get().toast(`Notizbuch gespeichert: ${res.name}`, 'ok');
    } catch (e) {
      set({ saving: false });
      get().toast('Speichern fehlgeschlagen: ' + errText(e), 'err');
    }
  },

  openNotebookFile: async () => {
    try {
      const file = await host.openFile({ extensions: ['neronotizen'] });
      if (!file) return;
      get().importBytes(file.data, file.name, file.path);
    } catch (e) {
      get().toast('Öffnen fehlgeschlagen: ' + errText(e), 'err');
    }
  },

  importBytes: (bytes, fileName, path) => {
    try {
      const parsed = parseNotebookBytes(bytes);
      for (const a of parsed.assets) putLoadedAsset({ id: a.id, name: a.name, mime: a.mime }, a.bytes);
      void persistAllAssets(parsed.assets.map((a) => a.id));
      const nb = parsed.notebook;
      const exists = get().notebooks.some((n) => n.id === nb.id);
      const first = firstPageOfNotebook(nb);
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
  const nb = notebooks[0];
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
  });
}
