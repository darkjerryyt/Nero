import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Check,
  Circle,
  Copy,
  Eye,
  FileDown,
  FilePlus,
  FileText,
  Film,
  FolderOpen,
  GraduationCap,
  Image as ImageIcon,
  LayoutGrid,
  LayoutTemplate,
  Minus,
  MonitorPlay,
  Palette,
  PenTool,
  Play,
  Plus,
  Presentation as PresentationIcon,
  Redo2,
  Save,
  Settings,
  Shapes,
  SlidersHorizontal,
  Square,
  StickyNote,
  Table2 as TableIcon,
  Trash2,
  Triangle,
  Type,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  AppearanceDialog,
  applyTheme,
  bytesToText,
  chartToSvg,
  clearAutosave,
  getSettings,
  host,
  initPlatform,
  listAutosaves,
  loadRecent,
  outlineFromHtml,
  readAutosave,
  recordRecent,
  svgToDataUrl,
  uid,
  unpackNeroFile,
  updateSettings,
  writeAutosave,
  ensureExtension,
  extensionOf,
  formatDate,
  formatBytes,
  sanitizeFileName,
  stripExtension,
  type AutosaveInfo,
  type ChartSpec,
  type NeroSettings,
} from '@nero/platform';
import {
  APP_ID,
  SLIDE_EXT,
  addElementToSlide,
  applyLayoutToSlide,
  applyTitleToFirstSlide,
  changeZOrder,
  clone,
  createPresentation,
  createSlide,
  defaultChartSpec,
  deserializePresentation,
  duplicateElementInSlide,
  duplicateSlideAt,
  insertSlide,
  insertSlidesFrom,
  mergeAssets,
  mergePresentations,
  moveSlide,
  newChartElement,
  newImageElement,
  newMediaElement,
  newShapeElement,
  newTableElement,
  newTextElement,
  nextElementOffset,
  parseChartJson as parseChartJsonLocal,
  presentationFromOutline,
  removeElementFromSlide,
  removeSlide,
  renameSection,
  serializePresentation,
  setSlideLayout,
  createSmartArtElements,
  effectiveSlideBackground,
  masterElementsForSlide,
  updateElementInSlide,
  updateSlideAt,
  THEMES,
  type SmartArtKind,
  type ZOrderDirection,
} from './model';
import {
  addSlideTitle,
  analyzePresentation,
  buildSummarySlide,
  distributeText,
  fillSpeakerNotes,
  fixSmallFonts,
  summarizePresentation,
  type CoachFix,
} from './coach';
import { AUDIO_EXTENSIONS, VIDEO_EXTENSIONS, isVideoFile } from './assets';
import {
  exportPptx,
  importPptx,
  type PptxChartImage,
} from './pptx';
import { presentationToPdfHtml } from './pdf';
import { mimeFromName } from './assets';
import type {
  AssetMap,
  ChartElement,
  DocData,
  LayoutId,
  Presentation,
  Slide,
  SlideElement,
  SlideTheme,
} from './types';
import { Canvas } from './components/Canvas';
import { SlideList, SorterView, NotesView } from './components/Views';
import { PropertiesPanel } from './components/PropertiesPanel';
import { PresentMode, SpeakerMode } from './components/PresentMode';
import {
  ChartDialog,
  CoachDialog,
  ConfirmDialog,
  ImportDialog,
  MasterDialog,
  NewPresentationDialog,
  RestoreDialog,
  SettingsDialog,
  SmartArtDialog,
} from './components/Dialogs';

type DialogState =
  | { type: 'new' }
  | { type: 'settings' }
  | { type: 'import' }
  | { type: 'restore'; autosaves: AutosaveInfo[] }
  | { type: 'chart'; elementId: string | null }
  | { type: 'coach' }
  | { type: 'smartart' }
  | { type: 'master' }
  | { type: 'confirm'; title: string; message: string; confirmLabel: string; danger?: boolean; onConfirm: () => void }
  | null;

interface ToastItem {
  id: string;
  text: string;
  kind?: 'ok' | 'err' | 'warn';
}

type ViewMode = 'edit' | 'sorter' | 'notes';

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function timeStr(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

/* ------------------------------------------------------------------ */
/* Browser-Hilfsfunktionen (Bild-/Diagrammwandlung)                    */
/* ------------------------------------------------------------------ */

async function prepareImage(fileName: string, bytes: Uint8Array, mime: string): Promise<{ bytes: Uint8Array; ext: string }> {
  const extByName = (fileName.split('.').pop() || '').toLowerCase();
  if (['png', 'jpg', 'jpeg', 'gif'].includes(extByName)) {
    return { bytes, ext: extByName === 'jpeg' ? 'jpg' : extByName };
  }
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: mime || mimeFromName(fileName) || 'image/png' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Bild konnte nicht gelesen werden'));
      i.src = url;
    });
    const maxSide = 2400;
    const nw = img.naturalWidth || 1;
    const nh = img.naturalHeight || 1;
    const k = Math.min(1, maxSide / Math.max(nw, nh));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(nw * k));
    canvas.height = Math.max(1, Math.round(nh * k));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Bildwandlung nicht verfügbar');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/png');
    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return { bytes: out, ext: 'png' };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function renderChartToPng(el: ChartElement, theme: SlideTheme): Promise<PptxChartImage> {
  const svg = chartToSvg(el.spec, {
    width: Math.max(320, Math.round(el.w * 1.5)),
    height: Math.max(200, Math.round(el.h * 1.5)),
    textColor: theme.text,
    background: theme.bg,
  });
  const url = svgToDataUrl(svg);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = () => reject(new Error('Diagramm konnte nicht gerendert werden'));
    i.src = url;
  });
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || 640;
  canvas.height = img.naturalHeight || 400;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Zeichenfläche nicht verfügbar');
  ctx.drawImage(img, 0, 0);
  const b64 = canvas.toDataURL('image/png').split(',')[1];
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return { bytes: out, ext: 'png' };
}

/* ------------------------------------------------------------------ */
/* App                                                                 */
/* ------------------------------------------------------------------ */

export default function App() {
  const initialDoc = useMemo<DocData>(() => {
    const p = createPresentation('blank', 'Präsentation');
    return { presentation: applyTitleToFirstSlide(p, 'Präsentation'), assets: {} };
  }, []);

  const [doc, setDoc] = useState<DocData>(initialDoc);
  const docRef = useRef(doc);
  docRef.current = doc;

  const [docKey, setDocKey] = useState('unbenannt');
  const docKeyRef = useRef('unbenannt');
  const [fileName, setFileName] = useState('Praesentation.neroslides');
  const fileNameRef = useRef('Praesentation.neroslides');
  const [filePath, setFilePath] = useState<string | undefined>(undefined);
  const filePathRef = useRef<string | undefined>(undefined);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const [lastSaved, setLastSaved] = useState<number | null>(null);
  const [autosavedAt, setAutosavedAt] = useState<number | null>(null);

  const [currentSlide, setCurrentSlide] = useState(0);
  const currentSlideRef = useRef(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [view, setView] = useState<ViewMode>('edit');
  const [presenting, setPresenting] = useState<{ mode: 'present' | 'speaker'; index: number } | null>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [propsOpen, setPropsOpen] = useState<boolean>(() => (typeof window === 'undefined' ? true : window.innerWidth >= 980));
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [settingsVersion, setSettingsVersion] = useState(0);
  const [histVersion, setHistVersion] = useState(0);
  const [drawMode, setDrawMode] = useState(false);

  const historyRef = useRef<{ past: Presentation[]; future: Presentation[] }>({ past: [], future: [] });
  const lastCommitRef = useRef<{ key: string; ts: number } | null>(null);

  const toast = useCallback((text: string, kind?: ToastItem['kind']) => {
    const id = uid('t');
    setToasts((ts) => [...ts.slice(-3), { id, text, kind }]);
    setTimeout(() => setToasts((ts) => ts.filter((t) => t.id !== id)), 3400);
  }, []);

  const selectSlide = useCallback((i: number) => {
    const max = Math.max(0, docRef.current.presentation.slides.length - 1);
    const idx = Math.max(0, Math.min(max, i));
    currentSlideRef.current = idx;
    setCurrentSlide(idx);
  }, []);

  /* -------------------------- Verlauf / Undo -------------------------- */

  const applyDoc = useCallback(
    (updater: (d: DocData) => DocData, opts?: { coalesceKey?: string; markDirty?: boolean }) => {
      const prev = docRef.current;
      const next = updater(prev);
      if (next === prev) return;
      if (next.presentation !== prev.presentation) {
        const now = Date.now();
        const last = lastCommitRef.current;
        const coalesce =
          !!opts?.coalesceKey && !!last && last.key === opts.coalesceKey && now - last.ts < 900;
        if (!coalesce) {
          historyRef.current.past.push(prev.presentation);
          if (historyRef.current.past.length > 100) historyRef.current.past.shift();
        }
        lastCommitRef.current = opts?.coalesceKey ? { key: opts.coalesceKey, ts: now } : null;
        historyRef.current.future = [];
        setHistVersion((v) => v + 1);
      }
      docRef.current = next;
      setDoc(next);
      if (opts?.markDirty !== false) {
        dirtyRef.current = true;
        setDirty(true);
      }
    },
    [],
  );

  const commitPres = useCallback(
    (updater: (p: Presentation) => Presentation, coalesceKey?: string) => {
      applyDoc(
        (d) => {
          const p = updater(d.presentation);
          return p === d.presentation ? d : { ...d, presentation: p };
        },
        { coalesceKey },
      );
    },
    [applyDoc],
  );

  const liveUpdate = useCallback((updater: (p: Presentation) => Presentation) => {
    const prev = docRef.current;
    const p = updater(prev.presentation);
    if (p === prev.presentation) return;
    const next: DocData = { ...prev, presentation: p };
    docRef.current = next;
    setDoc(next);
    dirtyRef.current = true;
    setDirty(true);
  }, []);

  const beginTransaction = useCallback(() => {
    historyRef.current.past.push(docRef.current.presentation);
    if (historyRef.current.past.length > 100) historyRef.current.past.shift();
    historyRef.current.future = [];
    lastCommitRef.current = null;
    setHistVersion((v) => v + 1);
  }, []);

  const undo = useCallback(() => {
    const h = historyRef.current;
    if (!h.past.length) return;
    const cur = docRef.current;
    const prevPres = h.past.pop() as Presentation;
    h.future.push(cur.presentation);
    lastCommitRef.current = null;
    const next: DocData = { ...cur, presentation: prevPres };
    docRef.current = next;
    setDoc(next);
    dirtyRef.current = true;
    setDirty(true);
    setHistVersion((v) => v + 1);
    setEditingId(null);
    const max = prevPres.slides.length - 1;
    if (currentSlideRef.current > max) selectSlide(max);
    setSelectedId((id) => (id && prevPres.slides.some((s) => s.elements.some((e) => e.id === id)) ? id : null));
  }, [selectSlide]);

  const redo = useCallback(() => {
    const h = historyRef.current;
    if (!h.future.length) return;
    const cur = docRef.current;
    const nextPres = h.future.pop() as Presentation;
    h.past.push(cur.presentation);
    lastCommitRef.current = null;
    const next: DocData = { ...cur, presentation: nextPres };
    docRef.current = next;
    setDoc(next);
    dirtyRef.current = true;
    setDirty(true);
    setHistVersion((v) => v + 1);
    setEditingId(null);
    const max = nextPres.slides.length - 1;
    if (currentSlideRef.current > max) selectSlide(max);
  }, [selectSlide]);

  /* -------------------------- Laden / Speichern -------------------------- */

  const applyLoadedDoc = useCallback(
    (d: DocData, name: string, path?: string, key?: string, markDirty = false) => {
      docRef.current = d;
      setDoc(d);
      historyRef.current = { past: [], future: [] };
      lastCommitRef.current = null;
      setHistVersion((v) => v + 1);
      currentSlideRef.current = 0;
      setCurrentSlide(0);
      setSelectedId(null);
      setEditingId(null);
      const n = name || 'Praesentation.neroslides';
      fileNameRef.current = n;
      setFileName(n);
      filePathRef.current = path;
      setFilePath(path);
      const k = key || path || n;
      docKeyRef.current = k;
      setDocKey(k);
      dirtyRef.current = markDirty;
      setDirty(markDirty);
      setLastSaved(null);
      setAutosavedAt(null);
      setView('edit');
      setDrawMode(false);
    },
    [],
  );

  const loadFromBytes = useCallback(
    async (bytes: Uint8Array, name: string, path?: string, key?: string) => {
      const ext = extensionOf(name);
      try {
        if (ext === 'pptx') {
          const loaded = importPptx(bytes, docRef.current.presentation.theme);
          applyLoadedDoc(loaded, stripExtension(name) + '.' + SLIDE_EXT, undefined, path || name, true);
          toast(`PowerPoint-Datei importiert (${loaded.presentation.slides.length} Folien)`);
          return;
        }
        if (ext === 'nerotext') {
          const { header, content } = unpackNeroFile(bytes);
          if (!header || header.app !== 'nerotext') throw new Error('Keine NeroText-Datei');
          const outline = outlineFromHtml(typeof content?.html === 'string' ? content.html : '');
          const pres = presentationFromOutline(outline, docRef.current.presentation.theme);
          applyLoadedDoc({ presentation: pres, assets: {} }, stripExtension(name) + '.' + SLIDE_EXT, undefined, path || name, true);
          toast(`Aus NeroText importiert (${pres.slides.length} Folien)`);
          return;
        }
        if (ext !== 'neroslides') {
          throw new Error('Nicht unterstütztes Dateiformat');
        }
        const loaded = deserializePresentation(bytes);
        applyLoadedDoc(loaded, name, path, key || path || name, false);
        toast(`Geöffnet: ${name}`);
      } catch (e) {
        toast(`Datei konnte nicht geöffnet werden: ${errorMessage(e)}`, 'err');
      }
    },
    [applyLoadedDoc, toast],
  );

  /* -------------------------- Autosave -------------------------- */

  useEffect(() => {
    if (!dirty) return;
    const secs = Math.max(5, getSettings().autosaveSeconds || 20);
    const timer = setTimeout(async () => {
      try {
        const d = docRef.current;
        const bytes = serializePresentation(d.presentation, d.assets);
        await writeAutosave(APP_ID, docKeyRef.current, fileNameRef.current, bytes);
        setAutosavedAt(Date.now());
      } catch (e) {
        console.warn('[NeroSlides] Autosave fehlgeschlagen', e);
      }
    }, secs * 1000);
    return () => clearTimeout(timer);
  }, [doc, dirty, settingsVersion]);

  /* -------------------------- Startprüfung -------------------------- */

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const args = await host.launchArgs();
        if (cancelled) return;
        if (args.recent) {
          const r = await loadRecent(args.recent);
          if (r && !cancelled) {
            await loadFromBytes(r.data, r.entry.name, r.entry.path, r.entry.path || r.entry.id);
            return;
          }
        }
        if (args.open) {
          const f = await host.readPath(args.open);
          if (f && !cancelled) {
            await loadFromBytes(f.data, f.name, f.path, f.path);
            return;
          }
        }
        const autos = await listAutosaves(APP_ID);
        if (autos.length && !cancelled) setDialog({ type: 'restore', autosaves: autos });
      } catch (e) {
        console.warn('[NeroSlides] Startprüfung fehlgeschlagen', e);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadFromBytes]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  /* -------------------------- Dateiaktionen -------------------------- */

  const baseName = () => stripExtension(fileNameRef.current || 'Praesentation') || 'Praesentation';

  const saveDocument = useCallback(async (): Promise<boolean> => {
    try {
      const d = docRef.current;
      const name = ensureExtension(fileNameRef.current || 'Praesentation.neroslides', [SLIDE_EXT]);
      const bytes = serializePresentation(d.presentation, d.assets);
      const res = await host.saveFile({
        name,
        extensions: [SLIDE_EXT],
        data: bytes,
        mime: 'application/zip',
        subdir: 'NeroSlides',
      });
      if (res.cancelled) return false;
      const finalName = res.name || name;
      const finalPath = res.path ?? filePathRef.current;
      fileNameRef.current = finalName;
      setFileName(finalName);
      filePathRef.current = finalPath;
      setFilePath(finalPath);
      const k = finalPath || finalName;
      docKeyRef.current = k;
      setDocKey(k);
      dirtyRef.current = false;
      setDirty(false);
      setLastSaved(Date.now());
      await recordRecent({
        app: APP_ID,
        name: finalName,
        path: finalPath,
        data: host.isDesktop && finalPath ? undefined : bytes,
        meta: { slides: d.presentation.slides.length },
      }).catch(() => undefined);
      toast(`Gespeichert: ${finalName}`);
      return true;
    } catch (e) {
      toast(`Speichern fehlgeschlagen: ${errorMessage(e)}`, 'err');
      return false;
    }
  }, [toast]);

  const confirmIfDirty = useCallback((action: () => void) => {
    if (!dirtyRef.current) {
      action();
      return;
    }
    setDialog({
      type: 'confirm',
      title: 'Ungespeicherte Änderungen',
      message:
        'Es gibt ungespeicherte Änderungen. Möchtest du fortfahren? Nicht gespeicherte Änderungen können verloren gehen (eine automatische Sicherung bleibt erhalten).',
      confirmLabel: 'Fortfahren',
      onConfirm: () => {
        setDialog(null);
        action();
      },
    });
  }, []);

  const handleOpen = useCallback(() => {
    confirmIfDirty(async () => {
      const f = await host.openFile({ extensions: [SLIDE_EXT, 'pptx'] });
      if (f) await loadFromBytes(f.data, f.name, f.path, f.path);
    });
  }, [confirmIfDirty, loadFromBytes]);

  const doImportPptx = useCallback(async () => {
    setDialog(null);
    const f = await host.openFile({ extensions: ['pptx'] });
    if (f) await loadFromBytes(f.data, f.name, f.path, f.path);
  }, [loadFromBytes]);

  const doImportNeroText = useCallback(async () => {
    setDialog(null);
    const f = await host.openFile({ extensions: ['nerotext'] });
    if (f) await loadFromBytes(f.data, f.name, f.path, f.path);
  }, [loadFromBytes]);

  const insertChart = useCallback(
    (spec: ChartSpec) => {
      const idx = currentSlideRef.current;
      const d = docRef.current;
      const slide = d.presentation.slides[idx];
      const off = nextElementOffset(slide?.elements.length ?? 0);
      const el = newChartElement(spec, d.presentation.theme, { x: 330 + off.dx, y: 150 + off.dy });
      commitPres((p) => updateSlideAt(p, idx, (s) => addElementToSlide(s, el)));
      setSelectedId(el.id);
      setEditingId(null);
      setView('edit');
      toast('Diagramm eingefügt');
    },
    [commitPres, toast],
  );

  const doInsertChartFile = useCallback(async () => {
    setDialog(null);
    const f = await host.openFile({ extensions: ['json'], mime: 'application/json' });
    if (!f) return;
    try {
      const spec = parseChartJsonLocal(bytesToText(f.data));
      insertChart(spec);
    } catch (e) {
      toast(errorMessage(e), 'err');
    }
  }, [insertChart, toast]);

  const exportAsPdf = useCallback(async () => {
    try {
      const d = docRef.current;
      const html = presentationToPdfHtml(d.presentation, d.assets);
      const res = await host.savePdf({ html, name: baseName() + '.pdf' });
      if (!res.cancelled) toast(`PDF exportiert: ${res.name} (${d.presentation.slides.length} Seiten)`);
    } catch (e) {
      toast(`PDF-Export fehlgeschlagen: ${errorMessage(e)}`, 'err');
    }
  }, [toast]);

  const exportAsPptx = useCallback(async () => {
    try {
      const d = docRef.current;
      const chartImages: Record<string, PptxChartImage> = {};
      for (const slide of d.presentation.slides) {
        for (const el of slide.elements) {
          if (el.kind === 'chart') {
            try {
              chartImages[el.id] = await renderChartToPng(el, d.presentation.theme);
            } catch {
              /* Diagramm wird als Tabelle exportiert */
            }
          }
        }
      }
      const bytes = exportPptx(d.presentation, d.assets, { chartImages });
      const name = baseName() + '.pptx';
      const res = await host.saveFile({
        name,
        extensions: ['pptx'],
        data: bytes,
        mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        subdir: 'NeroSlides',
      });
      if (!res.cancelled) toast(`PPTX exportiert: ${res.name}`);
    } catch (e) {
      toast(`PPTX-Export fehlgeschlagen: ${errorMessage(e)}`, 'err');
    }
  }, [toast]);

  const saveSettings = useCallback(
    async (patch: Partial<NeroSettings>) => {
      try {
        await updateSettings(patch);
        applyTheme();
        setSettingsVersion((v) => v + 1);
        setDialog(null);
        toast('Einstellungen gespeichert');
      } catch (e) {
        toast(`Einstellungen konnten nicht gespeichert werden: ${errorMessage(e)}`, 'err');
      }
    },
    [toast],
  );

  const createNew = useCallback(
    (templateId: string, title: string) => {
      const pres = createPresentation(templateId, title);
      const t = title.trim() || 'Präsentation';
      applyLoadedDoc(
        { presentation: pres, assets: {} },
        sanitizeFileName(t, 'Praesentation') + '.' + SLIDE_EXT,
        undefined,
        'new-' + Date.now(),
        true,
      );
      setDialog(null);
      toast(`Neue Präsentation erstellt (${pres.slides.length} Folien)`);
    },
    [applyLoadedDoc, toast],
  );

  const restoreAutosave = useCallback(
    async (docId: string) => {
      setDialog(null);
      try {
        const a = await readAutosave(APP_ID, docId);
        if (!a) {
          toast('Sicherung nicht gefunden', 'err');
          return;
        }
        await loadFromBytes(a.data, a.name, undefined, docId);
        dirtyRef.current = true;
        setDirty(true);
        setLastSaved(null);
        toast('Sicherung wiederhergestellt');
      } catch (e) {
        toast(`Wiederherstellung fehlgeschlagen: ${errorMessage(e)}`, 'err');
      }
    },
    [loadFromBytes, toast],
  );

  const discardAutosaves = useCallback(async () => {
    if (dialog?.type !== 'restore') return;
    const list = dialog.autosaves;
    setDialog(null);
    for (const a of list) await clearAutosave(APP_ID, a.docId).catch(() => undefined);
    toast('Automatische Sicherungen verworfen');
  }, [dialog, toast]);

  /* -------------------------- Folien- und Elementaktionen -------------------------- */

  const addSlide = useCallback(() => {
    const idx = currentSlideRef.current;
    const theme = docRef.current.presentation.theme;
    const slide = createSlide('titleContent', theme, idx + 1);
    commitPres((p) => insertSlide(p, slide, idx + 1));
    currentSlideRef.current = idx + 1;
    setCurrentSlide(idx + 1);
    setSelectedId(null);
    setEditingId(null);
    setView('edit');
  }, [commitPres]);

  const duplicateSlideAtIdx = useCallback(
    (i: number) => {
      commitPres((p) => duplicateSlideAt(p, i));
      currentSlideRef.current = i + 1;
      setCurrentSlide(i + 1);
      setSelectedId(null);
      setEditingId(null);
      setView('edit');
    },
    [commitPres],
  );

  const deleteSlideAt = useCallback(
    (i: number) => {
      const count = docRef.current.presentation.slides.length;
      if (count <= 1) {
        toast('Mindestens eine Folie muss bestehen bleiben.', 'warn');
        return;
      }
      commitPres((p) => removeSlide(p, i));
      const next = Math.min(i, count - 2);
      if (currentSlideRef.current === i) selectSlide(next);
      else if (currentSlideRef.current > i) selectSlide(currentSlideRef.current - 1);
      setSelectedId(null);
      setEditingId(null);
    },
    [commitPres, selectSlide, toast],
  );

  const moveSlideFromTo = useCallback(
    (from: number, to: number) => {
      commitPres((p) => moveSlide(p, from, to));
      const cur = currentSlideRef.current;
      if (cur === from) selectSlide(to);
      else if (from < cur && to >= cur) selectSlide(cur - 1);
      else if (from > cur && to <= cur) selectSlide(cur + 1);
    },
    [commitPres, selectSlide],
  );

  const updateElement = useCallback(
    (id: string, patchObj: Partial<SlideElement> | Record<string, unknown>, coalesceKey?: string) => {
      const idx = currentSlideRef.current;
      commitPres((p) => updateSlideAt(p, idx, (s) => updateElementInSlide(s, id, patchObj)), coalesceKey);
    },
    [commitPres],
  );

  const updateCurrentSlide = useCallback(
    (patchObj: Partial<Slide>) => {
      const idx = currentSlideRef.current;
      commitPres((p) => updateSlideAt(p, idx, (s) => ({ ...s, ...patchObj })));
    },
    [commitPres],
  );

  const updateNotes = useCallback(
    (text: string) => {
      const idx = currentSlideRef.current;
      commitPres((p) => updateSlideAt(p, idx, (s) => ({ ...s, notes: text })), `notes-${idx}`);
    },
    [commitPres],
  );

  const updateTheme = useCallback(
    (patchObj: Partial<SlideTheme>, coalesceKey?: string) => {
      commitPres((p) => ({ ...p, theme: { ...p.theme, ...patchObj } }), coalesceKey);
    },
    [commitPres],
  );

  const applyTemplateTheme = useCallback(
    (name: string) => {
      const found = THEMES.find((t) => t.name === name);
      if (!found) return;
      commitPres((p) => ({ ...p, theme: clone(found) }));
    },
    [commitPres],
  );

  const setLayout = useCallback(
    (layout: LayoutId) => {
      const idx = currentSlideRef.current;
      commitPres((p) => updateSlideAt(p, idx, (s) => applyLayoutToSlide(s, layout, p.theme)));
    },
    [commitPres],
  );

  const zOrder = useCallback(
    (dir: ZOrderDirection) => {
      if (!selectedId) return;
      const idx = currentSlideRef.current;
      commitPres((p) => updateSlideAt(p, idx, (s) => changeZOrder(s, selectedId, dir)));
    },
    [commitPres, selectedId],
  );

  const deleteSelected = useCallback(() => {
    if (!selectedId) return;
    const idx = currentSlideRef.current;
    const id = selectedId;
    commitPres((p) => updateSlideAt(p, idx, (s) => removeElementFromSlide(s, id)));
    setSelectedId(null);
    setEditingId(null);
  }, [commitPres, selectedId]);

  const duplicateSelected = useCallback(() => {
    if (!selectedId) return;
    const idx = currentSlideRef.current;
    const id = selectedId;
    let newId: string | null = null;
    commitPres((p) =>
      updateSlideAt(p, idx, (s) => {
        const r = duplicateElementInSlide(s, id);
        newId = r.element?.id ?? null;
        return r.slide;
      }),
    );
    if (newId) {
      setSelectedId(newId);
      setEditingId(null);
    }
  }, [commitPres, selectedId]);

  /* -------------------------- Elemente einfügen -------------------------- */

  const insertElement = useCallback(
    (el: SlideElement, startEditing = false) => {
      const idx = currentSlideRef.current;
      commitPres((p) => updateSlideAt(p, idx, (s) => addElementToSlide(s, el)));
      setSelectedId(el.id);
      setEditingId(startEditing && el.kind === 'text' ? el.id : null);
      setView('edit');
      return el;
    },
    [commitPres],
  );

  const addText = useCallback(() => {
    const theme = docRef.current.presentation.theme;
    insertElement(newTextElement(theme), true);
  }, [insertElement]);

  const addShape = useCallback(
    (shape: 'rect' | 'roundRect' | 'ellipse' | 'triangle' | 'line' | 'arrow') => {
      const theme = docRef.current.presentation.theme;
      insertElement(newShapeElement(theme, shape));
    },
    [insertElement],
  );

  const addTable = useCallback(() => {
    const theme = docRef.current.presentation.theme;
    insertElement(newTableElement(theme));
  }, [insertElement]);

  const addImage = useCallback(async () => {
    const f = await host.openFile({
      extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'],
      mime: 'image/*',
    });
    if (!f) return;
    try {
      const prepared = await prepareImage(f.name, f.data, mimeFromName(f.name));
      const key = `img-${uid('a')}.${prepared.ext}`;
      const d = docRef.current;
      const idx = currentSlideRef.current;
      const slide = d.presentation.slides[idx];
      const off = nextElementOffset(slide?.elements.length ?? 0);
      const el = newImageElement(key, d.presentation.theme, { x: 340 + off.dx, y: 180 + off.dy });
      const mime = prepared.ext === 'jpg' ? 'image/jpeg' : `image/${prepared.ext}`;
      applyDoc((prev) => ({
        presentation: updateSlideAt(prev.presentation, idx, (s) => addElementToSlide(s, el)),
        assets: { ...prev.assets, [key]: { bytes: prepared.bytes, mime } },
      }));
      setSelectedId(el.id);
      setEditingId(null);
      setView('edit');
      toast('Bild eingefügt');
    } catch (e) {
      toast(`Bild konnte nicht eingefügt werden: ${errorMessage(e)}`, 'err');
    }
  }, [applyDoc, toast]);

  const openChartDialog = useCallback(() => {
    setDialog({ type: 'chart', elementId: null });
  }, []);

  const addInk = useCallback(
    (el: SlideElement) => {
      insertElement(el);
      toast('Freihandzeichnung eingefügt');
    },
    [insertElement, toast],
  );

  const addSmartArt = useCallback(
    (kind: SmartArtKind, items: string[]) => {
      const theme = docRef.current.presentation.theme;
      const elements = createSmartArtElements(kind, items, theme);
      if (!elements.length) return;
      const idx = currentSlideRef.current;
      commitPres((p) => updateSlideAt(p, idx, (s) => ({ ...s, elements: [...s.elements, ...elements] })));
      setSelectedId(elements[0].id);
      setEditingId(null);
      setDialog(null);
      setView('edit');
      toast(`Grafik mit ${elements.length} Elementen eingefügt`);
    },
    [commitPres, toast],
  );

  const addMedia = useCallback(async () => {
    const f = await host.openFile({
      extensions: [...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS],
      mime: 'video/*,audio/*',
    });
    if (!f) return;
    try {
      const ext = extensionOf(f.name) || (isVideoFile(f.name) ? 'mp4' : 'mp3');
      const key = `media-${uid('a')}.${ext}`;
      const mediaType = isVideoFile(f.name) ? 'video' : 'audio';
      const d = docRef.current;
      const idx = currentSlideRef.current;
      const slide = d.presentation.slides[idx];
      const off = nextElementOffset(slide?.elements.length ?? 0);
      const el = newMediaElement(key, mediaType, d.presentation.theme, {
        x: (mediaType === 'video' ? 340 : 380) + off.dx,
        y: (mediaType === 'video' ? 190 : 310) + off.dy,
      });
      const mime = mimeFromName(f.name);
      applyDoc((prev) => ({
        presentation: updateSlideAt(prev.presentation, idx, (s) => addElementToSlide(s, el)),
        assets: { ...prev.assets, [key]: { bytes: f.data, mime } },
      }));
      setSelectedId(el.id);
      setEditingId(null);
      setView('edit');
      toast(mediaType === 'video' ? 'Video eingefügt' : 'Audio eingefügt');
    } catch (e) {
      toast(`Medien konnten nicht eingefügt werden: ${errorMessage(e)}`, 'err');
    }
  }, [applyDoc, toast]);

  const importDeck = useCallback(
    async (mode: 'insert' | 'merge') => {
      setDialog(null);
      const f = await host.openFile({ extensions: [SLIDE_EXT] });
      if (!f) return;
      try {
        const incoming = deserializePresentation(f.data);
        const d = docRef.current;
        const currentIdx = currentSlideRef.current;
        const preset =
          mode === 'insert'
            ? insertSlidesFrom(d.presentation, incoming.presentation, currentIdx)
            : mergePresentations(d.presentation, incoming.presentation);
        const assets = mergeAssets(d.assets, incoming.assets, preset.slides, preset.master);
        applyDoc(() => ({ presentation: preset, assets }));
        setSelectedId(null);
        setEditingId(null);
        setView('edit');
        toast(
          mode === 'insert'
            ? `${incoming.presentation.slides.length} Folie(n) aus „${incoming.presentation.title}“ eingefügt`
            : `Präsentation „${incoming.presentation.title}“ zusammengeführt (${incoming.presentation.slides.length} Folien)`,
        );
      } catch (e) {
        toast(`Import fehlgeschlagen: ${errorMessage(e)}`, 'err');
      }
    },
    [applyDoc, toast],
  );

  const updateMaster = useCallback(
    (master: NonNullable<Presentation['master']>) => {
      commitPres((p) => ({ ...p, master }));
      setDialog(null);
      toast('Folienmaster aktualisiert');
    },
    [commitPres, toast],
  );

  const renameSectionHandler = useCallback(
    (oldName: string, newName: string) => {
      commitPres((p) => renameSection(p, oldName, newName));
      toast(`Abschnitt „${oldName}“ in „${newName}“ umbenannt`);
    },
    [commitPres, toast],
  );

  const generateNotes = useCallback(
    (overwrite: boolean) => {
      const before = docRef.current.presentation;
      const next = fillSpeakerNotes(before, overwrite);
      if (next === before) {
        toast('Alle Folien haben bereits Sprechernotizen.', 'warn');
        return;
      }
      commitPres(() => next);
      toast(overwrite ? 'Sprechernotizen neu generiert' : 'Fehlende Sprechernotizen ergänzt');
    },
    [commitPres, toast],
  );

  const summarySlide = useCallback(() => {
    let addedIndex = 0;
    commitPres((p) => {
      const slideToAdd = buildSummarySlide(p);
      addedIndex = p.slides.length;
      return { ...p, slides: [...p.slides, slideToAdd] };
    });
    setDialog(null);
    selectSlide(addedIndex);
    setSelectedId(null);
    setEditingId(null);
    setView('edit');
    toast('Zusammenfassungsfolie am Ende eingefügt');
  }, [commitPres, selectSlide, toast]);

  const coachFix = useCallback(
    (fix: CoachFix, slideIndex: number) => {
      if (fix === 'split') {
        const before = docRef.current.presentation;
        const next = distributeText(before, slideIndex);
        if (next === before) {
          toast('Kein langer Aufzählungstext zum Aufteilen gefunden.', 'warn');
          return;
        }
        commitPres(() => next);
        toast('Text auf fortgesetzte Folien aufgeteilt');
      } else if (fix === 'fonts') {
        commitPres((p) => fixSmallFonts(p, slideIndex));
        toast('Schriftgrößen vergrößert');
      } else if (fix === 'title') {
        commitPres((p) => addSlideTitle(p, slideIndex));
        toast('Überschrift ergänzt');
      }
    },
    [commitPres, toast],
  );

  const copySummary = useCallback(() => {
    const text = summarizePresentation(docRef.current.presentation);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        void navigator.clipboard.writeText(text).catch(() => undefined);
        toast('Zusammenfassung in die Zwischenablage kopiert');
      } else {
        toast('Zwischenablage nicht verfügbar – Text im Dialog markieren und kopieren.', 'warn');
      }
    } catch {
      toast('Zwischenablage nicht verfügbar – Text im Dialog markieren und kopieren.', 'warn');
    }
  }, [toast]);

  const applyRehearsalTimings = useCallback(
    (timings: Record<number, number>) => {
      const entries = Object.entries(timings);
      if (!entries.length) return;
      commitPres((p) => ({
        ...p,
        slides: p.slides.map((s, i) =>
          timings[i] != null && timings[i] > 0 ? { ...s, rehearsalMs: Math.round(timings[i]) } : s,
        ),
      }));
    },
    [commitPres],
  );

  const saveSlideRehearsal = useCallback(
    (slideIndex: number, ms: number) => {
      commitPres((p) => updateSlideAt(p, slideIndex, (s) => ({ ...s, rehearsalMs: Math.round(ms) })));
      toast(`Probenzeit für Folie ${slideIndex + 1}: ${Math.round(ms / 1000)} s`);
    },
    [commitPres, toast],
  );

  /* -------------------------- Präsentation -------------------------- */

  const startPresentation = useCallback((fromIndex: number, speaker: boolean) => {
    setEditingId(null);
    const total = docRef.current.presentation.slides.length;
    const idx = Math.max(0, Math.min(total - 1, fromIndex));
    setPresenting({ mode: speaker ? 'speaker' : 'present', index: idx });
  }, []);

  /* -------------------------- Tastatur -------------------------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (presenting || dialog) return;
      const target = e.target as HTMLElement | null;
      const tag = (target?.tagName || '').toLowerCase();
      const editable = tag === 'input' || tag === 'textarea' || tag === 'select' || !!target?.isContentEditable;
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (ctrl && key === 's') {
        e.preventDefault();
        void saveDocument();
        return;
      }
      if (ctrl && key === 'o') {
        e.preventDefault();
        handleOpen();
        return;
      }
      if (ctrl && key === 'n') {
        e.preventDefault();
        confirmIfDirty(() => setDialog({ type: 'new' }));
        return;
      }
      if (editable) return;

      if (ctrl && key === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }
      if ((ctrl && key === 'y') || (ctrl && key === 'z' && e.shiftKey)) {
        e.preventDefault();
        redo();
        return;
      }
      if (ctrl && key === 'd') {
        e.preventDefault();
        if (selectedId) duplicateSelected();
        else duplicateSlideAtIdx(currentSlideRef.current);
        return;
      }
      if (e.key === 'F5') {
        e.preventDefault();
        startPresentation(e.shiftKey ? currentSlideRef.current : 0, false);
        return;
      }
      if (e.key === 'Escape') {
        if (drawMode) {
          setDrawMode(false);
          return;
        }
        setSelectedId(null);
        setEditingId(null);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        deleteSelected();
        return;
      }
      if (e.key.startsWith('Arrow') && selectedId) {
        const cur = docRef.current.presentation.slides[currentSlideRef.current];
        const el = cur?.elements.find((x) => x.id === selectedId);
        if (!el) return;
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        updateElement(selectedId, { x: el.x + dx, y: el.y + dy }, `arrow-${selectedId}`);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    confirmIfDirty,
    deleteSelected,
    dialog,
    drawMode,
    duplicateSelected,
    duplicateSlideAtIdx,
    handleOpen,
    presenting,
    redo,
    saveDocument,
    selectedId,
    startPresentation,
    undo,
    updateElement,
  ]);

  /* -------------------------- Abgeleitete Werte -------------------------- */

  const pres = doc.presentation;
  const total = pres.slides.length;
  const safeIndex = Math.max(0, Math.min(total - 1, currentSlide));
  const slide = pres.slides[safeIndex];
  const selected: SlideElement | null = selectedId ? slide?.elements.find((el) => el.id === selectedId) ?? null : null;
  const canUndo = historyRef.current.past.length > 0;
  const canRedo = historyRef.current.future.length > 0;
  void histVersion;

  useEffect(() => {
    if (currentSlide > total - 1) selectSlide(total - 1);
  }, [currentSlide, selectSlide, total]);

  const initialChart: ChartSpec | undefined =
    dialog?.type === 'chart' && dialog.elementId ? (selected && selected.kind === 'chart' ? selected.spec : undefined) : undefined;

  /* -------------------------- Darstellung -------------------------- */

  if (presenting) {
    return presenting.mode === 'present' ? (
      <PresentMode
        pres={pres}
        assets={doc.assets}
        startIndex={presenting.index}
        onClose={() => setPresenting(null)}
        onSpeaker={(i) => setPresenting({ mode: 'speaker', index: i })}
        onTimings={applyRehearsalTimings}
      />
    ) : (
      <SpeakerMode
        pres={pres}
        assets={doc.assets}
        startIndex={presenting.index}
        onClose={() => setPresenting(null)}
        onPresent={(i) => setPresenting({ mode: 'present', index: i })}
        onRehearsal={saveSlideRehearsal}
      />
    );
  }

  const saveStatus = autosavedAt && dirty
    ? `Automatisch gespeichert ${timeStr(autosavedAt)}`
    : lastSaved
      ? `Gespeichert ${timeStr(lastSaved)}`
      : dirty
        ? 'Ungespeichert'
        : 'Bereit';

  return (
    <div className="n-app slide-app">
      <header className="n-titlebar">
        <div className="n-brand">
          <span className="n-logo">N</span>
          <span>NeroSlides</span>
          <span className="n-brand-sub">Präsentationen</span>
        </div>
        <div className="n-doc-title" title={filePath || fileName}>
          {fileName}
          {dirty ? ' •' : ''}
        </div>
        <div className="n-titlebar-right">
          <span className="save-status n-small n-muted">{saveStatus}</span>
          <button
            className="n-btn icon sm ghost"
            onClick={() => setPropsOpen((v) => !v)}
            title="Eigenschaften ein-/ausblenden"
            aria-label="Eigenschaften ein-/ausblenden"
          >
            <SlidersHorizontal size={15} />
          </button>
          <button
            className="n-btn icon sm ghost"
            onClick={() => setAppearanceOpen(true)}
            title="Design & Hintergrund"
            aria-label="Design & Hintergrund"
          >
            <Palette size={15} />
          </button>
          <button
            className="n-btn icon sm ghost"
            onClick={() => setDialog({ type: 'settings' })}
            title="Einstellungen"
            aria-label="Einstellungen"
          >
            <Settings size={15} />
          </button>
        </div>
      </header>

      <div className="n-toolbar slide-toolbar">
        <button className="n-btn sm" onClick={() => confirmIfDirty(() => setDialog({ type: 'new' }))} title="Neue Präsentation (Strg+N)">
          <FilePlus size={15} /> <span className="tb-label">Neu</span>
        </button>
        <button className="n-btn sm" onClick={handleOpen} title="Öffnen (Strg+O)">
          <FolderOpen size={15} /> <span className="tb-label">Öffnen</span>
        </button>
        <button className="n-btn sm primary" onClick={() => void saveDocument()} title="Speichern (Strg+S)">
          <Save size={15} /> <span className="tb-label">Speichern</span>
        </button>
        <button className="n-btn sm" onClick={() => setDialog({ type: 'import' })} title="Importieren (PPTX, NeroText, Diagramm)">
          <Upload size={15} /> <span className="tb-label">Import</span>
        </button>
        <span className="n-sep" />
        <button className="n-btn sm" onClick={() => void exportAsPdf()} title="Als PDF exportieren">
          <FileDown size={15} /> <span className="tb-label">PDF</span>
        </button>
        <button className="n-btn sm" onClick={() => void exportAsPptx()} title="Als PowerPoint (.pptx) exportieren">
          <FileText size={15} /> <span className="tb-label">PPTX</span>
        </button>

        <span className="n-sep" />
        <button className="n-btn icon sm" onClick={undo} disabled={!canUndo} title="Rückgängig (Strg+Z)" aria-label="Rückgängig">
          <Undo2 size={15} />
        </button>
        <button className="n-btn icon sm" onClick={redo} disabled={!canRedo} title="Wiederholen (Strg+Y)" aria-label="Wiederholen">
          <Redo2 size={15} />
        </button>

        <span className="n-sep" />
        <button className="n-btn sm" onClick={addText} title="Textfeld einfügen">
          <Type size={15} />
        </button>
        <button className="n-btn sm" onClick={() => void addImage()} title="Bild einfügen">
          <ImageIcon size={15} />
        </button>
        <button className="n-btn sm" onClick={() => addShape('rect')} title="Rechteck einfügen">
          <Square size={15} />
        </button>
        <button className="n-btn sm" onClick={() => addShape('ellipse')} title="Ellipse einfügen">
          <Circle size={15} />
        </button>
        <button className="n-btn sm" onClick={() => addShape('line')} title="Linie einfügen">
          <Minus size={15} />
        </button>
        <button className="n-btn sm" onClick={() => addShape('arrow')} title="Pfeil einfügen">
          <ArrowRight size={15} />
        </button>
        <button className="n-btn sm" onClick={() => addShape('triangle')} title="Dreieck einfügen">
          <Triangle size={15} />
        </button>
        <button className="n-btn sm" onClick={addTable} title="Tabelle einfügen">
          <TableIcon size={15} />
        </button>
        <button className="n-btn sm" onClick={openChartDialog} title="Diagramm einfügen">
          <BarChart3 size={15} />
        </button>
        <button
          className={`n-btn sm${drawMode ? ' active' : ''}`}
          onClick={() => {
            setDrawMode((v) => !v);
            setSelectedId(null);
            setEditingId(null);
          }}
          title="Freihandstift: auf der Folie zeichnen (Esc beendet)"
          aria-pressed={drawMode}
        >
          <PenTool size={15} /> <span className="tb-label">Stift</span>
        </button>
        <button className="n-btn sm" onClick={() => void addMedia()} title="Video oder Audio einfügen">
          <Film size={15} /> <span className="tb-label">Medien</span>
        </button>
        <button className="n-btn sm" onClick={() => setDialog({ type: 'smartart' })} title="SmartArt-ähnliche Grafik einfügen">
          <Shapes size={15} /> <span className="tb-label">Grafik</span>
        </button>
        <button className="n-btn sm" onClick={() => setDialog({ type: 'coach' })} title="Präsentationscoach: Textmenge, Schrift, Kontrast und Konsistenz prüfen">
          <GraduationCap size={15} /> <span className="tb-label">Coach</span>
        </button>
        <button className="n-btn sm" onClick={() => setDialog({ type: 'master' })} title="Folienmaster bearbeiten">
          <LayoutTemplate size={15} /> <span className="tb-label">Master</span>
        </button>

        <span className="n-sep" />
        <button className="n-btn icon sm" onClick={addSlide} title="Neue Folie" aria-label="Neue Folie">
          <Plus size={15} />
        </button>
        <button
          className="n-btn icon sm"
          onClick={() => duplicateSlideAtIdx(safeIndex)}
          title="Folie duplizieren"
          aria-label="Folie duplizieren"
        >
          <Copy size={15} />
        </button>
        <button
          className="n-btn icon sm danger"
          onClick={() => deleteSlideAt(safeIndex)}
          title="Folie löschen"
          aria-label="Folie löschen"
        >
          <Trash2 size={15} />
        </button>

        <span className="n-sep" />
        <button
          className={`n-btn sm${view === 'edit' ? ' active' : ''}`}
          onClick={() => setView('edit')}
          title="Bearbeiten"
        >
          <Eye size={15} /> <span className="tb-label">Bearbeiten</span>
        </button>
        <button
          className={`n-btn sm${view === 'sorter' ? ' active' : ''}`}
          onClick={() => setView('sorter')}
          title="Folienübersicht"
        >
          <LayoutGrid size={15} /> <span className="tb-label">Übersicht</span>
        </button>
        <button
          className={`n-btn sm${view === 'notes' ? ' active' : ''}`}
          onClick={() => setView('notes')}
          title="Notizen"
        >
          <StickyNote size={15} /> <span className="tb-label">Notizen</span>
        </button>

        <span className="n-sep" />
        <button className="n-btn sm" onClick={() => startPresentation(safeIndex, false)} title="Ab aktueller Folie präsentieren (Umschalt+F5)">
          <Play size={15} /> <span className="tb-label">Präsentieren</span>
        </button>
        <button className="n-btn sm" onClick={() => startPresentation(0, false)} title="Von Anfang präsentieren (F5)">
          <MonitorPlay size={15} />
        </button>
        <button className="n-btn sm" onClick={() => startPresentation(safeIndex, true)} title="Referentenansicht öffnen">
          <PresentationIcon size={15} />
        </button>
      </div>

      <div className="n-main">
        {view !== 'notes' && (
          <SlideList
            pres={pres}
            assets={doc.assets}
            currentSlide={safeIndex}
            onSelect={(i) => {
              selectSlide(i);
              setSelectedId(null);
              setEditingId(null);
              if (view === 'sorter') setView('edit');
            }}
            onAdd={addSlide}
          />
        )}

        <div className="editor-area">
          {view === 'edit' && slide && (
            <Canvas
              slide={slide}
              theme={pres.theme}
              assets={doc.assets}
              selectedId={selectedId}
              editingId={editingId}
              onSelect={(id) => {
                setSelectedId(id);
                if (!id) setEditingId(null);
              }}
              onEditingChange={setEditingId}
              beginTransaction={beginTransaction}
              liveUpdate={liveUpdate}
              masterElements={masterElementsForSlide(pres, safeIndex)}
              background={effectiveSlideBackground(pres, slide)}
              drawMode={drawMode}
              drawColor={pres.theme.accent}
              drawWidth={6}
              onAddInk={addInk}
            />
          )}
          {view === 'sorter' && (
            <SorterView
              pres={pres}
              assets={doc.assets}
              currentSlide={safeIndex}
              onSelect={(i) => {
                selectSlide(i);
                setSelectedId(null);
                setEditingId(null);
                setView('edit');
              }}
              onMove={moveSlideFromTo}
              onDuplicate={duplicateSlideAtIdx}
              onDelete={deleteSlideAt}
              onAdd={addSlide}
              onRenameSection={renameSectionHandler}
            />
          )}
          {view === 'notes' && slide && (
            <NotesView
              pres={pres}
              assets={doc.assets}
              slideIndex={safeIndex}
              onSelectSlide={(i) => {
                selectSlide(i);
                setSelectedId(null);
                setEditingId(null);
              }}
              onNotesChange={updateNotes}
            />
          )}
        </div>

        {view === 'edit' && (
          <PropertiesPanel
            open={propsOpen}
            presentation={pres}
            slide={slide}
            slideIndex={safeIndex}
            selected={selected}
            onUpdateElement={updateElement}
            onUpdateSlide={updateCurrentSlide}
            onUpdateTheme={updateTheme}
            onApplyTemplateTheme={applyTemplateTheme}
            onSetLayout={setLayout}
            onZOrder={zOrder}
            onDuplicate={duplicateSelected}
            onDelete={deleteSelected}
            onEditChart={() => setDialog({ type: 'chart', elementId: selectedId })}
            onEditMaster={() => setDialog({ type: 'master' })}
            onClose={() => setPropsOpen(false)}
          />
        )}
      </div>

      <footer className="n-statusbar">
        <span>
          Folie {safeIndex + 1} / {total}
        </span>
        <span>{slide?.elements.length ?? 0} Element(e)</span>
        {slide?.section && <span>Abschnitt: {slide.section}</span>}
        {slide?.rehearsalMs != null && <span>Probenzeit: {Math.round(slide.rehearsalMs / 1000)} s</span>}
        {selected && (
          <span className="n-accent">
            Ausgewählt:{' '}
            {selected.kind === 'text'
              ? 'Text'
              : selected.kind === 'shape'
                ? 'Form'
                : selected.kind === 'image'
                  ? 'Bild'
                  : selected.kind === 'chart'
                    ? 'Diagramm'
                    : selected.kind === 'ink'
                      ? 'Freihandzeichnung'
                      : selected.kind === 'media'
                        ? selected.mediaType === 'video'
                          ? 'Video'
                          : 'Audio'
                        : 'Tabelle'}
          </span>
        )}
        {drawMode && <span className="n-badge warn">Freihandstift aktiv</span>}
        <span className="grow" />
        <span>Design: {pres.theme.name}</span>
        <span>NeroSlides 2.0.0</span>
      </footer>

      {dialog?.type === 'new' && <NewPresentationDialog onCancel={() => setDialog(null)} onCreate={createNew} />}

      {dialog?.type === 'settings' && (
        <SettingsDialog initial={getSettings()} onCancel={() => setDialog(null)} onSave={saveSettings} />
      )}

      <AppearanceDialog open={appearanceOpen} onClose={() => setAppearanceOpen(false)} />

      {dialog?.type === 'import' && (
        <ImportDialog
          onClose={() => setDialog(null)}
          onImportPptx={() => confirmIfDirty(doImportPptx)}
          onImportNeroText={() => confirmIfDirty(doImportNeroText)}
          onInsertChart={() => void doInsertChartFile()}
          onInsertSlides={() => void importDeck('insert')}
          onMergeSlides={() => void importDeck('merge')}
        />
      )}

      {dialog?.type === 'coach' && (
        <CoachDialog
          analysis={analyzePresentation(pres)}
          summary={summarizePresentation(pres)}
          onClose={() => setDialog(null)}
          onGotoSlide={(i) => {
            selectSlide(i);
            setSelectedId(null);
            setEditingId(null);
            setView('edit');
            setDialog(null);
          }}
          onFix={coachFix}
          onGenerateNotes={generateNotes}
          onSummarySlide={summarySlide}
          onCopySummary={copySummary}
        />
      )}

      {dialog?.type === 'smartart' && <SmartArtDialog onInsert={addSmartArt} onClose={() => setDialog(null)} />}

      {dialog?.type === 'master' && slide && (
        <MasterDialog
          presentation={pres}
          slide={slide}
          slideIndex={safeIndex}
          selected={selected}
          onSave={updateMaster}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog?.type === 'restore' && (
        <RestoreDialog
          autosaves={dialog.autosaves}
          onRestore={(id) => void restoreAutosave(id)}
          onDiscardAll={() => void discardAutosaves()}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog?.type === 'chart' && (
        <ChartDialog
          initial={initialChart}
          onCancel={() => setDialog(null)}
          onSave={(spec) => {
            const d = dialog;
            setDialog(null);
            if (d.elementId) {
              updateElement(d.elementId, { spec }, `chart-${d.elementId}`);
              toast('Diagramm aktualisiert');
            } else {
              insertChart(spec);
            }
          }}
        />
      )}

      {dialog?.type === 'confirm' && (
        <ConfirmDialog
          title={dialog.title}
          message={dialog.message}
          confirmLabel={dialog.confirmLabel}
          danger={dialog.danger}
          onConfirm={dialog.onConfirm}
          onCancel={() => setDialog(null)}
        />
      )}

      {toasts.length > 0 && (
        <div className="n-toasts" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`n-toast${t.kind === 'err' ? ' err' : t.kind === 'warn' ? ' warn' : ''}`}>
              {t.kind === 'ok' && <Check size={14} style={{ marginRight: 6, verticalAlign: -2 }} />}
              {t.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

