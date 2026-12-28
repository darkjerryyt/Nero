import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Blend,
  BoxSelect,
  Brush,
  Circle,
  CircleDashed,
  ClipboardPaste,
  Copy,
  Crop,
  Download,
  Eraser,
  FilePlus2,
  FileText,
  FlipHorizontal2,
  FlipVertical2,
  FolderOpen,
  Hand,
  Info,
  Lasso,
  Maximize,
  Minus,
  Move,
  PaintBucket,
  Palette,
  Pencil,
  Pipette,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  Scissors,
  Settings as SettingsIcon,
  SlidersHorizontal,
  Square,
  Trash2,
  Type,
  Undo2,
  Wand2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AppearanceDialog,
  applyTheme,
  bytesToBase64,
  clearAutosave,
  getSettings,
  host,
  listAutosaves,
  loadRecent,
  readAutosave,
  recordRecent,
  updateSettings,
  writeAutosave,
  type AutosaveInfo,
  type NeroSettings,
} from '@nero/platform';
import CanvasStage from './components/CanvasStage';
import LayersPanel from './components/LayersPanel';
import {
  FilterDialog,
  NewDocDialog,
  RecoveryDialog,
  ResizeDialog,
  SettingsDialog,
  ShortcutsDialog,
  type NewDocBackground,
} from './components/Dialogs';
import { Editor, rasterizeTextWithCanvas, type ToolId } from './editor';
import type { FilterId, FilterParams } from './core/filters';

const APP_ID = 'neroedit' as const;

interface ToastItem {
  id: number;
  message: string;
  kind: 'ok' | 'err' | 'warn';
}

type DialogState =
  | { type: 'new' }
  | { type: 'resize' }
  | { type: 'filter' }
  | { type: 'settings' }
  | { type: 'shortcuts' }
  | null;

const TOOLS: { id: ToolId; label: string; key: string; icon: JSX.Element }[] = [
  { id: 'move', label: 'Verschieben', key: 'V', icon: <Move size={17} /> },
  { id: 'marquee', label: 'Rechteckauswahl', key: 'M', icon: <BoxSelect size={17} /> },
  { id: 'ellipse-select', label: 'Ellipsenauswahl', key: '', icon: <CircleDashed size={17} /> },
  { id: 'lasso', label: 'Lasso', key: 'L', icon: <Lasso size={17} /> },
  { id: 'wand', label: 'Zauberstab', key: 'W', icon: <Wand2 size={17} /> },
  { id: 'brush', label: 'Pinsel', key: 'B', icon: <Brush size={17} /> },
  { id: 'pencil', label: 'Bleistift', key: 'P', icon: <Pencil size={17} /> },
  { id: 'eraser', label: 'Radierer', key: 'E', icon: <Eraser size={17} /> },
  { id: 'bucket', label: 'Farbeimer', key: 'G', icon: <PaintBucket size={17} /> },
  { id: 'gradient', label: 'Verlauf', key: 'S', icon: <Blend size={17} /> },
  { id: 'eyedropper', label: 'Pipette', key: 'I', icon: <Pipette size={17} /> },
  { id: 'text', label: 'Text', key: 'T', icon: <Type size={17} /> },
  { id: 'rect', label: 'Rechteck', key: 'U', icon: <Square size={17} /> },
  { id: 'ellipse', label: 'Ellipse', key: 'O', icon: <Circle size={17} /> },
  { id: 'line', label: 'Linie', key: 'N', icon: <Minus size={17} /> },
  { id: 'crop', label: 'Zuschneiden', key: 'C', icon: <Crop size={17} /> },
  { id: 'hand', label: 'Hand (Ansicht verschieben)', key: 'H', icon: <Hand size={17} /> },
];

const TOOL_HINTS: Record<ToolId, string> = {
  move: 'Ziehen verschiebt die aktive Ebene (mit Auswahl nur den ausgewählten Bereich).',
  marquee: 'Ziehen für eine Rechteckauswahl. Klick ohne Ziehen hebt die Auswahl auf.',
  'ellipse-select': 'Ziehen für eine Ellipsenauswahl.',
  lasso: 'Mit gedrückter Taste die Auswahl umfahren und loslassen.',
  wand: 'Klick wählt ähnliche Farben der aktiven Ebene aus (Toleranz einstellbar).',
  brush: 'Ziehen malt mit weicher oder harter Kante.',
  pencil: 'Ziehen malt mit harter, dünner Kante.',
  eraser: 'Ziehen macht Pixel transparent.',
  bucket: 'Klick füllt eine zusammenhängende Farbfläche.',
  gradient: 'Ziehen legt Richtung und Länge des Verlaufs fest.',
  eyedropper: 'Klick übernimmt die Farbe unter dem Zeiger als Vordergrundfarbe.',
  text: 'Text oben eingeben und auf die Zeichenfläche klicken.',
  rect: 'Ziehen zeichnet ein Rechteck (gefüllt oder als Umriss).',
  ellipse: 'Ziehen zeichnet eine Ellipse (gefüllt oder als Umriss).',
  line: 'Ziehen zeichnet eine Linie.',
  crop: 'Ziehen schneidet das Bild auf den Rahmen zu.',
  hand: 'Ziehen verschiebt die Ansicht.',
};

const SWATCHES = ['#000000', '#FFFFFF', '#7F7F7F', '#FF3B30', '#FF9500', '#FFCC00', '#00FF00', '#00C8FF', '#B37BFF'];

/* ---------------- Hilfsfunktionen für Bilddateien ---------------- */

async function decodeImageBytes(bytes: Uint8Array): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer]);
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Das Bild konnte nicht gelesen werden (Format nicht unterstützt?).'));
      img.src = url;
    });
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    if (!width || !height) throw new Error('Das Bild ist leer.');
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('Canvas ist nicht verfügbar.');
    ctx.drawImage(img, 0, 0);
    const id = ctx.getImageData(0, 0, width, height);
    return { width, height, data: new Uint8ClampedArray(id.data) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function encodeComposite(editor: Editor, mime: string, quality?: number, background?: string): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = editor.width;
  c.height = editor.height;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas ist nicht verfügbar.');
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, c.width, c.height);
  }
  ctx.putImageData(new ImageData(new Uint8ClampedArray(editor.composite()), editor.width, editor.height), 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => c.toBlob((b) => resolve(b), mime, quality));
  if (!blob) throw new Error('Export fehlgeschlagen.');
  return new Uint8Array(await blob.arrayBuffer());
}

export default function App() {
  const editorRef = useRef<Editor | null>(null);
  if (!editorRef.current) {
    editorRef.current = new Editor(1280, 720);
    editorRef.current.textRasterizer = rasterizeTextWithCanvas;
  }
  const editor = editorRef.current;
  const version = useSyncExternalStore(editor.subscribe, editor.getVersion);

  const [settings, setSettings] = useState<NeroSettings>(() => getSettings());
  const [dialog, setDialog] = useState<DialogState>(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [recovery, setRecovery] = useState<AutosaveInfo | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [zoomMode, setZoomMode] = useState<'auto' | 'manual'>('auto');
  const [zoom, setZoom] = useState(1);
  const [fitZoom, setFitZoom] = useState(1);
  const [spaceDown, setSpaceDown] = useState(false);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const toastSeq = useRef(1);
  const docKeyRef = useRef('unbenannt');
  const startupRef = useRef(false);

  const toast = useCallback((message: string, kind: ToastItem['kind'] = 'ok') => {
    const id = toastSeq.current++;
    setToasts((prev) => [...prev.slice(-3), { id, message, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4600);
  }, []);

  const handleFitZoom = useCallback((z: number) => {
    setFitZoom((prev) => (Math.abs(prev - z) < 0.001 ? prev : z));
  }, []);

  const effZoom = zoomMode === 'auto' ? fitZoom : zoom;

  function zoomStep(dir: number) {
    const base = zoomMode === 'auto' ? fitZoom : zoom;
    const next = Math.max(0.05, Math.min(8, base * (dir > 0 ? 1.25 : 0.8)));
    setZoom(next);
    setZoomMode('manual');
  }

  /* ---------------- Dateien laden/speichern ---------------- */

  async function loadBytes(bytes: Uint8Array, name: string, path: string | null): Promise<boolean> {
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (ext === 'neroedit') {
      const err = editor.loadProjectBytes(bytes, name, path);
      if (err) {
        toast(err, 'err');
        return false;
      }
    } else {
      try {
        const img = await decodeImageBytes(bytes);
        const err = editor.loadImageAsDocument(img.width, img.height, img.data, name, path);
        if (err) {
          toast(err, 'err');
          return false;
        }
      } catch (e) {
        toast(String((e as Error).message || e), 'err');
        return false;
      }
    }
    docKeyRef.current = path || `unbenannt-${Date.now()}`;
    setRecovery(null);
    try {
      await recordRecent({ app: APP_ID, name, path: path ?? undefined, data: bytes, meta: { kind: 'image' } });
    } catch {
      /* Verlauf ist optional */
    }
    return true;
  }

  async function handleOpen() {
    if (editor.dirty && !window.confirm('Ungespeicherte Änderungen gehen verloren. Datei trotzdem öffnen?')) return;
    try {
      const f = await host.openFile({
        extensions: ['neroedit', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'],
        mime: host.isAndroid ? 'image/*' : undefined,
      });
      if (!f) return;
      const ok = await loadBytes(f.data, f.name, f.path ?? null);
      if (ok) {
        setZoomMode('auto');
        toast(`Geöffnet: ${f.name}`);
      }
    } catch (e) {
      toast(`Öffnen fehlgeschlagen: ${String((e as Error).message || e)}`, 'err');
    }
  }

  async function handleSave() {
    try {
      const oldKey = docKeyRef.current;
      const bytes = editor.toProjectBytes();
      const res = await host.saveFile({
        name: editor.docName,
        extensions: ['neroedit'],
        mime: 'application/octet-stream',
        data: bytes,
        subdir: 'NeroEdit',
      });
      if (res.cancelled) return;
      editor.markSaved(res.name, res.path ?? null);
      docKeyRef.current = res.path || oldKey;
      if (oldKey && oldKey !== docKeyRef.current) await clearAutosave(APP_ID, oldKey).catch(() => undefined);
      await clearAutosave(APP_ID, docKeyRef.current).catch(() => undefined);
      await recordRecent({ app: APP_ID, name: res.name, path: res.path, data: bytes, meta: { kind: 'image' } }).catch(
        () => undefined,
      );
      toast(`Gespeichert: ${res.name}`);
    } catch (e) {
      toast(`Speichern fehlgeschlagen: ${String((e as Error).message || e)}`, 'err');
    }
  }

  function baseName(): string {
    return editor.docName.replace(/\.[a-z0-9]+$/i, '') || 'Bild';
  }

  async function handleExport(mime: 'image/png' | 'image/jpeg') {
    try {
      const jpg = mime === 'image/jpeg';
      const ext = jpg ? 'jpg' : 'png';
      const bytes = await encodeComposite(editor, mime, jpg ? 0.92 : undefined, jpg ? '#FFFFFF' : undefined);
      const res = await host.saveFile({
        name: `${baseName()}.${ext}`,
        extensions: [ext],
        mime,
        data: bytes,
        subdir: 'NeroEdit',
      });
      if (res.cancelled) return;
      toast(`Exportiert: ${res.name}`);
      if (host.isAndroid) void host.shareFile({ name: res.name, mime, data: bytes }).catch(() => undefined);
    } catch (e) {
      toast(`Export fehlgeschlagen: ${String((e as Error).message || e)}`, 'err');
    }
  }

  async function handleExportPdf() {
    try {
      const bytes = await encodeComposite(editor, 'image/png');
      const b64 = bytesToBase64(bytes);
      const html = `<!doctype html><html><head><meta charset="utf-8"><style>@page{margin:12mm}html,body{margin:0;padding:0;background:#fff}img{display:block;max-width:100%;max-height:100vh;margin:0 auto;object-fit:contain}</style></head><body><img src="data:image/png;base64,${b64}" width="${editor.width}" height="${editor.height}" alt=""></body></html>`;
      const res = await host.savePdf({ html, name: `${baseName()}.pdf` });
      if (res.cancelled) return;
      toast(`PDF gespeichert: ${res.name}`);
    } catch (e) {
      toast(`PDF-Export fehlgeschlagen: ${String((e as Error).message || e)}`, 'err');
    }
  }

  /* ---------------- Start, Autosave, Einstellungen ---------------- */

  useEffect(() => {
    applyTheme();
    setSettings(getSettings());
  }, []);

  useEffect(() => {
    if (startupRef.current) return;
    startupRef.current = true;
    (async () => {
      try {
        const args = await host.launchArgs();
        if (args.open) {
          const f = await host.readPath(args.open);
          if (f) {
            await loadBytes(f.data, f.name, f.path ?? args.open);
            return;
          }
        }
        if (args.recent) {
          const r = await loadRecent(args.recent);
          if (r) {
            await loadBytes(r.data, r.entry.name, r.entry.path ?? null);
            return;
          }
        }
        const saves = await listAutosaves(APP_ID);
        if (saves.length && saves[0].size > 0) setRecovery(saves[0]);
      } catch (e) {
        console.warn('[NeroEdit] Startdaten konnten nicht geladen werden', e);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const secs = Math.max(5, getSettings().autosaveSeconds || 20);
    const timer = setInterval(() => {
      if (!editor.dirty) return;
      try {
        const bytes = editor.toProjectBytes();
        void writeAutosave(APP_ID, docKeyRef.current, editor.docName, bytes).catch(() => undefined);
      } catch {
        /* ungültiger Zustand – Autosave überspringen */
      }
    }, secs * 1000);
    return () => clearInterval(timer);
  }, [editor]);

  async function restoreAutosave() {
    if (!recovery) return;
    const oldId = recovery.docId;
    const data = await readAutosave(APP_ID, oldId);
    setRecovery(null);
    // Die Sicherung ist verbraucht: Eintrag entfernen, damit der Dialog nicht bei jedem Start erscheint.
    await clearAutosave(APP_ID, oldId).catch(() => undefined);
    if (!data) {
      toast('Die Sicherung konnte nicht gelesen werden.', 'err');
      return;
    }
    const ok = await loadBytes(data.data, data.name, null);
    if (ok) {
      // Unter derselben Kennung weitersichern; Speichern räumt sie wieder auf.
      docKeyRef.current = oldId;
      editor.markDirty();
      toast(`„${data.name}“ wiederhergestellt. Bitte speichern.`);
    }
  }

  async function discardAutosave() {
    if (recovery) await clearAutosave(APP_ID, recovery.docId).catch(() => undefined);
    setRecovery(null);
  }

  async function handleSaveSettings(patch: Partial<NeroSettings>) {
    await updateSettings(patch);
    applyTheme();
    setSettings(getSettings());
    setDialog(null);
    toast('Einstellungen gespeichert.');
  }

  /* ---------------- Aktionen ---------------- */

  function handleNewClick() {
    if (editor.dirty && !window.confirm('Ungespeicherte Änderungen gehen verloren. Neues Bild erstellen?')) return;
    setDialog({ type: 'new' });
  }

  function handleNewCreate(w: number, h: number, bg: NewDocBackground) {
    const err = editor.newDocument(w, h, { background: bg });
    if (err) {
      toast(err, 'err');
      return;
    }
    docKeyRef.current = 'unbenannt';
    setDialog(null);
    setZoomMode('auto');
    toast(`Neues Bild: ${editor.width} × ${editor.height} Pixel`);
  }

  function handleResizeApply(w: number, h: number) {
    const err = editor.resizeImage(w, h);
    if (err) {
      toast(err, 'err');
      return;
    }
    setDialog(null);
    setZoomMode('auto');
    toast(`Bildgröße: ${editor.width} × ${editor.height} Pixel`);
  }

  function handleFilterApply(id: FilterId, params: FilterParams) {
    editor.applyFilterToActive(id, params);
    setDialog(null);
    toast('Filter angewendet (rückgängig mit Strg+Z).');
  }

  function handleCopy() {
    const err = editor.copySelection();
    if (err) toast(err, 'warn');
    else if (editor.selection) toast('Auswahl kopiert.');
  }

  function handleCut() {
    const err = editor.cutSelection();
    if (err) toast(err, 'warn');
    else toast('Auswahl ausgeschnitten.');
  }

  function handlePaste() {
    const err = editor.pasteClipboard();
    if (err) toast(err, 'warn');
    else toast('Als neue Ebene eingefügt.');
  }

  function handleDelete() {
    const err = editor.deleteSelection();
    if (err) toast(err, 'warn');
  }

  function handleCropSelection() {
    const err = editor.cropToSelection();
    if (err) toast(err, 'warn');
    else {
      setZoomMode('auto');
      toast(`Auf ${editor.width} × ${editor.height} Pixel zugeschnitten.`);
    }
  }

  /* ---------------- Tastatur ---------------- */

  useEffect(() => {
    function isTyping(target: EventTarget | null): boolean {
      const el = target as HTMLElement | null;
      if (!el || !el.tagName) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    }

    function onKeyDown(e: KeyboardEvent) {
      if (isTyping(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();

      if (mod) {
        if (k === 'z') {
          e.preventDefault();
          if (e.shiftKey) editor.redo();
          else editor.undo();
          return;
        }
        if (k === 'y') {
          e.preventDefault();
          editor.redo();
          return;
        }
        if (k === 's') {
          e.preventDefault();
          void handleSave();
          return;
        }
        if (k === 'o') {
          e.preventDefault();
          void handleOpen();
          return;
        }
        if (k === 'e') {
          e.preventDefault();
          void handleExport('image/png');
          return;
        }
        if (k === 'a') {
          e.preventDefault();
          editor.selectAll();
          return;
        }
        if (k === 'd') {
          e.preventDefault();
          editor.deselect();
          return;
        }
        if (k === 'i' && e.shiftKey) {
          e.preventDefault();
          editor.invertSelection();
          return;
        }
        if (k === 'c') {
          e.preventDefault();
          handleCopy();
          return;
        }
        if (k === 'x') {
          e.preventDefault();
          handleCut();
          return;
        }
        if (k === 'v') {
          e.preventDefault();
          handlePaste();
          return;
        }
        if (k === '0') {
          e.preventDefault();
          setZoomMode('auto');
          return;
        }
        if (k === '1') {
          e.preventDefault();
          setZoom(1);
          setZoomMode('manual');
          return;
        }
        if (k === '=' || k === '+') {
          e.preventDefault();
          zoomStep(1);
          return;
        }
        if (k === '-') {
          e.preventDefault();
          zoomStep(-1);
          return;
        }
        return;
      }

      if (k === 'delete' || k === 'backspace') {
        e.preventDefault();
        handleDelete();
        return;
      }
      if (k === 'escape') {
        if (editor.pending) editor.cancelPointer();
        else if (dialog) setDialog(null);
        else editor.deselect();
        return;
      }
      if (k === ' ') {
        e.preventDefault();
        setSpaceDown(true);
        return;
      }
      if (k === '[') {
        editor.setTool({ size: Math.max(1, Math.round(editor.tool.size * 0.8)) });
        return;
      }
      if (k === ']') {
        editor.setTool({ size: Math.min(200, Math.max(editor.tool.size + 1, Math.round(editor.tool.size * 1.25))) });
        return;
      }
      if (k === 'x') {
        editor.setTool({ fg: editor.tool.bg, bg: editor.tool.fg });
        return;
      }
      const map: Record<string, ToolId> = {
        v: 'move',
        m: 'marquee',
        l: 'lasso',
        w: 'wand',
        b: 'brush',
        p: 'pencil',
        e: 'eraser',
        g: 'bucket',
        s: 'gradient',
        i: 'eyedropper',
        t: 'text',
        u: 'rect',
        o: 'ellipse',
        n: 'line',
        c: 'crop',
        h: 'hand',
      };
      if (map[k]) editor.setTool({ tool: map[k] });
    }

    function onKeyUp(e: KeyboardEvent) {
      if (e.key === ' ') setSpaceDown(false);
    }

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  });

  /* ---------------- Darstellung ---------------- */

  const tool = editor.tool.tool;
  const selectionActive = !!editor.selection;

  return (
    <div className="n-app editor-app">
      <header className="n-titlebar ed-titlebar">
        <div className="n-brand">
          <span className="n-logo">N</span>
          <span>NeroEdit</span>
          <span className="n-brand-sub">NERO ECOSYSTEM</span>
        </div>
        <div className="ed-docname" title={editor.filePath || editor.docName}>
          {editor.docName}
          {editor.dirty ? ' •' : ''}
        </div>
        <div className="n-titlebar-right">
          <button type="button" className="n-btn icon ghost" title="Tastenkürzel & Hilfe" onClick={() => setDialog({ type: 'shortcuts' })}>
            <Info size={16} />
          </button>
          <button type="button" className="n-btn icon ghost" title="Design & Hintergrund" aria-label="Design & Hintergrund" onClick={() => setAppearanceOpen(true)}>
            <Palette size={16} />
          </button>
          <button type="button" className="n-btn icon ghost" title="Einstellungen" onClick={() => setDialog({ type: 'settings' })}>
            <SettingsIcon size={16} />
          </button>
        </div>
      </header>

      <div className="ed-menubar">
        <div className="ed-menugroup">
          <button type="button" className="n-btn sm" onClick={handleNewClick}>
            <FilePlus2 size={14} /> Neu
          </button>
          <button type="button" className="n-btn sm" onClick={() => void handleOpen()}>
            <FolderOpen size={14} /> Öffnen
          </button>
          <button type="button" className="n-btn sm primary" onClick={() => void handleSave()}>
            <Save size={14} /> Speichern
          </button>
          <button type="button" className="n-btn sm" title="Als PNG exportieren (Strg+E)" onClick={() => void handleExport('image/png')}>
            <Download size={14} /> PNG
          </button>
          <button type="button" className="n-btn sm" title="Als JPG exportieren" onClick={() => void handleExport('image/jpeg')}>
            <Download size={14} /> JPG
          </button>
          <button type="button" className="n-btn sm" title="Als PDF exportieren" onClick={() => void handleExportPdf()}>
            <FileText size={14} /> PDF
          </button>
        </div>
        <div className="ed-menugroup">
          <button type="button" className="n-btn sm icon" disabled={!editor.canUndo} onClick={() => editor.undo()} title="Rückgängig (Strg+Z)">
            <Undo2 size={15} />
          </button>
          <button type="button" className="n-btn sm icon" disabled={!editor.canRedo} onClick={() => editor.redo()} title="Wiederholen (Strg+Y)">
            <Redo2 size={15} />
          </button>
          <button type="button" className="n-btn sm" title="Ausschneiden (Strg+X)" onClick={handleCut}>
            <Scissors size={14} /> Ausschneiden
          </button>
          <button type="button" className="n-btn sm" title="Kopieren (Strg+C)" onClick={handleCopy}>
            <Copy size={14} /> Kopieren
          </button>
          <button type="button" className="n-btn sm" title="Einfügen (Strg+V)" onClick={handlePaste}>
            <ClipboardPaste size={14} /> Einfügen
          </button>
          <button type="button" className="n-btn sm" title="Auswahl löschen (Entf)" disabled={!selectionActive} onClick={handleDelete}>
            <Trash2 size={14} /> Löschen
          </button>
        </div>
        <div className="ed-menugroup">
          <button type="button" className="n-btn sm" onClick={() => editor.selectAll()} title="Alles auswählen (Strg+A)">
            Alles
          </button>
          <button type="button" className="n-btn sm" disabled={!selectionActive} onClick={() => editor.deselect()} title="Auswahl aufheben (Strg+D)">
            Aufheben
          </button>
          <button type="button" className="n-btn sm" onClick={() => editor.invertSelection()} title="Auswahl umkehren (Strg+Umschalt+I)">
            Umkehren
          </button>
          <button
            type="button"
            className="n-btn sm"
            disabled={!selectionActive}
            onClick={handleCropSelection}
            title="Bild auf die Auswahl zuschneiden"
          >
            <Crop size={14} /> Zuschneiden
          </button>
        </div>
        <div className="ed-menugroup">
          <button type="button" className="n-btn sm icon" onClick={() => editor.flipImage(true)} title="Horizontal spiegeln">
            <FlipHorizontal2 size={15} />
          </button>
          <button type="button" className="n-btn sm icon" onClick={() => editor.flipImage(false)} title="Vertikal spiegeln">
            <FlipVertical2 size={15} />
          </button>
          <button type="button" className="n-btn sm icon" onClick={() => editor.rotateImage('ccw')} title="90° nach links drehen">
            <RotateCcw size={15} />
          </button>
          <button type="button" className="n-btn sm icon" onClick={() => editor.rotateImage('cw')} title="90° nach rechts drehen">
            <RotateCw size={15} />
          </button>
          <button type="button" className="n-btn sm" onClick={() => setDialog({ type: 'resize' })} title="Bildgröße ändern">
            <Maximize size={14} /> Größe
          </button>
          <button type="button" className="n-btn sm" onClick={() => setDialog({ type: 'filter' })} title="Filter und Anpassungen">
            <SlidersHorizontal size={14} /> Filter
          </button>
        </div>
        <div className="ed-menugroup">
          <button type="button" className="n-btn sm" onClick={() => editor.applyFilterToActive('invert')} title="Farben der aktiven Ebene invertieren">
            Invertieren
          </button>
          <button type="button" className="n-btn sm" onClick={() => editor.applyFilterToActive('grayscale')} title="Aktive Ebene in Graustufen">
            Graustufen
          </button>
          <button type="button" className="n-btn sm" onClick={() => editor.applyFilterToActive('sepia')} title="Sepia-Filter auf aktive Ebene">
            Sepia
          </button>
        </div>
      </div>

      <div className="ed-optionsbar">
        <div className="ed-color-pair" title="Vordergrund / Hintergrund">
          <label className="ed-swatch fg" style={{ background: editor.tool.fg }}>
            <input type="color" value={editor.tool.fg} onChange={(e) => editor.setTool({ fg: e.target.value.toUpperCase() })} aria-label="Vordergrundfarbe" />
          </label>
          <label className="ed-swatch bg" style={{ background: editor.tool.bg }}>
            <input type="color" value={editor.tool.bg} onChange={(e) => editor.setTool({ bg: e.target.value.toUpperCase() })} aria-label="Hintergrundfarbe" />
          </label>
          <button
            type="button"
            className="n-btn icon sm ghost"
            title="Farben tauschen (X)"
            onClick={() => editor.setTool({ fg: editor.tool.bg, bg: editor.tool.fg })}
          >
            ⇄
          </button>
        </div>
        <div className="ed-swatches">
          {SWATCHES.map((c) => (
            <button
              key={c}
              type="button"
              className="ed-swatch-btn"
              style={{ background: c }}
              title={c}
              onClick={() => editor.setTool({ fg: c })}
            />
          ))}
        </div>

        {(tool === 'brush' || tool === 'pencil' || tool === 'eraser') && (
          <>
            <label className="ed-opt">
              Größe
              <input type="range" min={1} max={200} value={editor.tool.size} onChange={(e) => editor.setTool({ size: Number(e.target.value) })} />
              <span className="n-mono n-small">{editor.tool.size} px</span>
            </label>
            {tool !== 'pencil' && (
              <label className="ed-opt">
                Härte
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(editor.tool.hardness * 100)}
                  onChange={(e) => editor.setTool({ hardness: Number(e.target.value) / 100 })}
                />
                <span className="n-mono n-small">{Math.round(editor.tool.hardness * 100)}%</span>
              </label>
            )}
            {tool !== 'pencil' && (
              <label className="ed-opt">
                Deckkraft
                <input
                  type="range"
                  min={5}
                  max={100}
                  value={Math.round(editor.tool.opacity * 100)}
                  onChange={(e) => editor.setTool({ opacity: Number(e.target.value) / 100 })}
                />
                <span className="n-mono n-small">{Math.round(editor.tool.opacity * 100)}%</span>
              </label>
            )}
          </>
        )}

        {(tool === 'bucket' || tool === 'wand') && (
          <>
            <label className="ed-opt">
              Toleranz
              <input
                type="range"
                min={0}
                max={255}
                value={editor.tool.tolerance}
                onChange={(e) => editor.setTool({ tolerance: Number(e.target.value) })}
              />
              <span className="n-mono n-small">{editor.tool.tolerance}</span>
            </label>
            <label className="ed-check">
              <input type="checkbox" checked={editor.tool.contiguous} onChange={(e) => editor.setTool({ contiguous: e.target.checked })} /> Zusammenhängend
            </label>
          </>
        )}

        {tool === 'gradient' && (
          <label className="ed-opt">
            Verlauf
            <select
              className="n-select"
              value={editor.tool.gradientMode}
              onChange={(e) => editor.setTool({ gradientMode: e.target.value as 'fg-bg' | 'fg-transparent' })}
            >
              <option value="fg-bg">Vordergrund → Hintergrund</option>
              <option value="fg-transparent">Vordergrund → Transparent</option>
            </select>
          </label>
        )}

        {(tool === 'rect' || tool === 'ellipse' || tool === 'line') && (
          <>
            {tool !== 'line' && (
              <div className="segmented ed-seg">
                <button type="button" className={`n-btn sm ${editor.tool.shapeMode === 'fill' ? 'active' : ''}`} onClick={() => editor.setTool({ shapeMode: 'fill' })}>
                  Gefüllt
                </button>
                <button type="button" className={`n-btn sm ${editor.tool.shapeMode === 'outline' ? 'active' : ''}`} onClick={() => editor.setTool({ shapeMode: 'outline' })}>
                  Umriss
                </button>
              </div>
            )}
            <label className="ed-opt">
              Linienstärke
              <input
                type="range"
                min={1}
                max={40}
                value={editor.tool.shapeStroke}
                onChange={(e) => editor.setTool({ shapeStroke: Number(e.target.value) })}
              />
              <span className="n-mono n-small">{editor.tool.shapeStroke} px</span>
            </label>
          </>
        )}

        {tool === 'text' && (
          <>
            <label className="ed-opt">
              Text
              <input
                className="n-input ed-textinput"
                value={editor.tool.text}
                onChange={(e) => editor.setTool({ text: e.target.value })}
                placeholder="Text eingeben, dann auf die Fläche klicken"
              />
            </label>
            <label className="ed-opt">
              Größe
              <input
                className="n-input ed-num"
                type="number"
                min={6}
                max={400}
                value={editor.tool.fontSize}
                onChange={(e) => editor.setTool({ fontSize: Math.max(6, Math.min(400, Number(e.target.value) || 12)) })}
              />
            </label>
            <label className="ed-opt">
              Schrift
              <select className="n-select" value={editor.tool.fontFamily} onChange={(e) => editor.setTool({ fontFamily: e.target.value })}>
                <option value="Segoe UI, Arial, sans-serif">Sans (Segoe UI)</option>
                <option value="Georgia, 'Times New Roman', serif">Serif (Georgia)</option>
                <option value="Consolas, 'Courier New', monospace">Mono (Consolas)</option>
                <option value="Arial Black, Impact, sans-serif">Plakativ</option>
              </select>
            </label>
            <button type="button" className={`n-btn sm ${editor.tool.bold ? 'active' : ''}`} title="Fett" onClick={() => editor.setTool({ bold: !editor.tool.bold })}>
              <strong>F</strong>
            </button>
            <button type="button" className={`n-btn sm ${editor.tool.italic ? 'active' : ''}`} title="Kursiv" onClick={() => editor.setTool({ italic: !editor.tool.italic })}>
              <em>K</em>
            </button>
          </>
        )}

        <span className="grow" />
        <span className="n-small n-muted ed-toolhint">{TOOL_HINTS[tool]}</span>
      </div>

      <div className="ed-main">
        <nav className="ed-toolrail" aria-label="Werkzeuge">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`ed-tool ${tool === t.id ? 'active' : ''}`}
              title={`${t.label}${t.key ? ` (${t.key})` : ''}`}
              aria-label={t.label}
              onClick={() => editor.setTool({ tool: t.id })}
            >
              {t.icon}
              <span className="ed-tool-key">{t.key || '·'}</span>
            </button>
          ))}
        </nav>

        <CanvasStage
          editor={editor}
          version={version}
          zoomMode={zoomMode}
          zoom={zoom}
          onFitZoom={handleFitZoom}
          panMode={spaceDown}
          onZoomDelta={zoomStep}
          onHover={setHover}
        />

        <LayersPanel editor={editor} version={version} />
      </div>

      <footer className="n-statusbar ed-statusbar">
        <span>
          <span className="status-dot ok" /> {editor.width} × {editor.height} px
        </span>
        <span className="n-muted">
          {editor.layers.length} {editor.layers.length === 1 ? 'Ebene' : 'Ebenen'}
        </span>
        <span className="n-muted">{hover ? `X ${hover.x} · Y ${hover.y}` : 'X – · Y –'}</span>
        <span className="n-muted">
          {editor.tool.fg} / {editor.tool.bg}
        </span>
        <span className="grow" />
        <span className="ed-zoom">
          <button type="button" className="n-btn icon sm ghost" onClick={() => zoomStep(-1)} title="Verkleinern (Strg+-)">
            <ZoomOut size={14} />
          </button>
          <span className="n-mono n-small">{Math.round(effZoom * 100)}%</span>
          <button type="button" className="n-btn icon sm ghost" onClick={() => zoomStep(1)} title="Vergrößern (Strg+=)">
            <ZoomIn size={14} />
          </button>
          <button
            type="button"
            className="n-btn sm ghost"
            onClick={() => {
              setZoom(1);
              setZoomMode('manual');
            }}
            title="Originalgröße (Strg+1)"
          >
            1:1
          </button>
          <button type="button" className="n-btn sm ghost" onClick={() => setZoomMode('auto')} title="In Fenster einpassen (Strg+0)">
            Einpassen
          </button>
        </span>
      </footer>

      {toasts.length > 0 && (
        <div className="n-toasts">
          {toasts.map((t) => (
            <div key={t.id} className={`n-toast ${t.kind === 'ok' ? '' : t.kind}`}>
              {t.message}
            </div>
          ))}
        </div>
      )}

      {dialog?.type === 'new' && <NewDocDialog onCancel={() => setDialog(null)} onCreate={handleNewCreate} />}
      {dialog?.type === 'resize' && (
        <ResizeDialog width={editor.width} height={editor.height} onCancel={() => setDialog(null)} onApply={handleResizeApply} />
      )}
      {dialog?.type === 'filter' && <FilterDialog onCancel={() => setDialog(null)} onApply={handleFilterApply} />}
      {dialog?.type === 'settings' && (
        <SettingsDialog initial={settings} onCancel={() => setDialog(null)} onSave={(patch) => void handleSaveSettings(patch)} />
      )}
      {dialog?.type === 'shortcuts' && <ShortcutsDialog onClose={() => setDialog(null)} />}
      <AppearanceDialog open={appearanceOpen} onClose={() => setAppearanceOpen(false)} />
      {recovery && (
        <RecoveryDialog name={recovery.name} onRestore={() => void restoreAutosave()} onDiscard={() => void discardAutosave()} />
      )}
    </div>
  );
}
