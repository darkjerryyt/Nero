import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCheck,
  Eye,
  FileDown,
  FileText,
  GitCompare,
  MessageSquare,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  applyTheme,
  bytesToDataUrl,
  clearAutosave,
  escapeHtml,
  extensionOf,
  formatDate,
  getSettings,
  host,
  listAutosaves,
  loadRecent,
  readAutosave,
  recordRecent,
  sanitizeFileName,
  stripExtension,
  updateSettings,
  writeAutosave,
  type AutosaveInfo,
  type NeroSettings,
} from '@nero/platform';
import Toolbar, { type ToolbarState } from './components/Toolbar';
import Editor, { type EditorHandle } from './components/Editor';
import { CommentDialog, FindDialog, RestoreDialog, SettingsDialog, TableDialog } from './components/Dialogs';
import {
  countWords,
  createEmptyDocument,
  deserializeNeroText,
  formatParagraphText,
  mmToPx,
  normalizeDocument,
  pageSizePx,
  serializeNeroText,
  type CommentItem,
  type DocumentContent,
} from './core/model';
import { findNext, replaceAll as replaceAllInRoot, type FindResult } from './core/search';
import {
  addTableColumn,
  addTableRow,
  applyBlockStyle,
  applyInlineStyle,
  buildTocHtml,
  createComment,
  createTableHtml,
  currentTableCell,
  deleteTableColumn,
  deleteTableRow,
  getCommentMarks,
  headingPagesFromPages,
  insertTocBlock,
  unwrapCommentMarks,
  wrapSelectionWithComment,
} from './core/editOps';
import {
  acceptAllChanges,
  acceptChange,
  listTrackedChanges,
  rejectAllChanges,
  rejectChange,
} from './core/trackChanges';
import { buildDocx, importDocx } from './core/docx';
import { paginateDocument } from './core/paginate';
import { buildPrintHtml } from './core/print';

type DocMeta = Pick<DocumentContent, 'title' | 'page' | 'header' | 'footer' | 'showPageNumbers'>;
type DialogKind = 'settings' | 'find' | 'table' | 'comment' | 'restore' | null;

interface ToastItem {
  id: number;
  text: string;
  kind?: 'err' | 'warn';
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function mimeForImageExt(ext: string): string {
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'bmp') return 'image/bmp';
  if (ext === 'svg') return 'image/svg+xml';
  return 'image/png';
}

export default function App() {
  const empty = createEmptyDocument();
  const initialSettings = getSettings();

  const [settings, setSettings] = useState<NeroSettings>(initialSettings);
  const [meta, setMeta] = useState<DocMeta>({
    title: empty.title,
    page: empty.page,
    header: empty.header,
    footer: empty.footer,
    showPageNumbers: empty.showPageNumbers,
  });
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [filePath, setFilePath] = useState<string | undefined>(undefined);
  const [fileName, setFileName] = useState('Unbenannt.nerotext');
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [autosaveAt, setAutosaveAt] = useState<number | null>(null);
  const [stats, setStats] = useState({ words: 0, chars: 0 });
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [pages, setPages] = useState<string[][]>([['<p><br></p>']]);
  const [zoom, setZoom] = useState(100);
  const [sidePanel, setSidePanel] = useState<'comments' | 'changes' | null>(null);
  const [trackChanges, setTrackChanges] = useState(false);
  const [changes, setChanges] = useState<{ type: 'insert' | 'delete'; text: string }[]>([]);
  const [inTable, setInTable] = useState(false);
  const [toolbarState, setToolbarState] = useState<ToolbarState>({
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    ul: false,
    ol: false,
    align: '',
    block: 'p',
  });
  const [fontFamily, setFontFamily] = useState('');
  const [fontSize, setFontSize] = useState('');
  const [lineHeight, setLineHeight] = useState('');
  const [color, setColor] = useState('#000000');
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [findStatus, setFindStatus] = useState('');
  const [commentQuote, setCommentQuote] = useState('');
  const [restoreItems, setRestoreItems] = useState<AutosaveInfo[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const editorRef = useRef<EditorHandle>(null);
  const docIdRef = useRef(`doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`);
  const metaRef = useRef(meta);
  const commentsRef = useRef(comments);
  const fileNameRef = useRef(fileName);
  const dirtyRef = useRef(dirty);
  const trackRef = useRef(trackChanges);
  const findHitRef = useRef<FindResult | null>(null);
  const savedRangeRef = useRef<Range | null>(null);
  const statsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  metaRef.current = meta;
  commentsRef.current = comments;
  fileNameRef.current = fileName;
  dirtyRef.current = dirty;
  trackRef.current = trackChanges;

  const toast = useCallback((text: string, kind?: 'err' | 'warn') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const buildContent = useCallback((): DocumentContent => {
    const m = metaRef.current;
    return {
      title: m.title,
      html: editorRef.current?.getHtml() ?? '<p><br></p>',
      page: m.page,
      header: m.header,
      footer: m.footer,
      showPageNumbers: m.showPageNumbers,
      comments: commentsRef.current,
    };
  }, []);

  const updateStats = useCallback(() => {
    const html = editorRef.current?.getHtml() ?? '';
    setStats(countWords(html));
  }, []);

  const refreshChanges = useCallback(() => {
    const el = editorRef.current?.getEl();
    if (!el) {
      setChanges([]);
      return;
    }
    setChanges(listTrackedChanges(el).map((c) => ({ type: c.type, text: c.text })));
  }, []);

  const refreshToolbar = useCallback(() => {
    const el = editorRef.current?.getEl();
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      setInTable(false);
      return;
    }
    const state = (cmd: string) => {
      try {
        return document.queryCommandState(cmd);
      } catch {
        return false;
      }
    };
    let block = 'p';
    try {
      block = String(document.queryCommandValue('formatBlock') || 'p').toLowerCase().replace(/[<>]/g, '');
    } catch {
      block = 'p';
    }
    let align: ToolbarState['align'] = '';
    if (state('justifyCenter')) align = 'center';
    else if (state('justifyRight')) align = 'right';
    else if (state('justifyFull')) align = 'justify';
    else if (state('justifyLeft')) align = 'left';
    setToolbarState({
      bold: state('bold'),
      italic: state('italic'),
      underline: state('underline'),
      strike: state('strikeThrough'),
      ul: state('insertUnorderedList'),
      ol: state('insertOrderedList'),
      align,
      block,
    });
    setInTable(!!currentTableCell(el));
  }, []);

  const handleSelection = useCallback(() => {
    refreshToolbar();
  }, [refreshToolbar]);

  const handleChange = useCallback(() => {
    setDirty(true);
    refreshChanges();
    if (statsTimer.current) clearTimeout(statsTimer.current);
    statsTimer.current = setTimeout(updateStats, 140);
  }, [refreshChanges, updateStats]);

  const loadContent = useCallback(
    (content: DocumentContent, opts: { name?: string; path?: string; keepDocId?: boolean } = {}) => {
      const c = normalizeDocument(content);
      const nextMeta: DocMeta = {
        title: c.title,
        page: c.page,
        header: c.header,
        footer: c.footer,
        showPageNumbers: c.showPageNumbers,
      };
      metaRef.current = nextMeta;
      commentsRef.current = c.comments;
      setMeta(nextMeta);
      setComments(c.comments);
      editorRef.current?.setHtml(c.html);
      setFilePath(opts.path);
      if (opts.name) {
        fileNameRef.current = opts.name;
        setFileName(opts.name);
      }
      if (!opts.keepDocId) {
        docIdRef.current = `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      }
      setDirty(false);
      setSavedAt(null);
      setAutosaveAt(null);
      setView('edit');
      setStats(countWords(c.html));
      setChanges([]);
      refreshChanges();
    },
    [refreshChanges],
  );

  const openFromBytes = useCallback(
    async (name: string, data: Uint8Array, path?: string) => {
      const ext = extensionOf(name);
      if (ext === 'docx') {
        const c = importDocx(data);
        c.title = stripExtension(name) || c.title;
        loadContent(c, { name: `${sanitizeFileName(c.title)}.nerotext` });
        toast('DOCX-Dokument importiert. Speichern Sie es als NeroText-Dokument.');
        return;
      }
      if (ext !== 'nerotext') {
        toast('Nicht unterstütztes Dateiformat. Bitte .nerotext oder .docx öffnen.', 'err');
        return;
      }
      const c = deserializeNeroText(data);
      loadContent(c, { name, path });
      try {
        await recordRecent({ app: 'nerotext', name, path, data, meta: { title: c.title } });
      } catch {
        /* Verlauf ist optional */
      }
    },
    [loadContent, toast],
  );

  const newDocument = useCallback(() => {
    if (dirtyRef.current && !window.confirm('Ungespeicherte Änderungen verwerfen und ein neues Dokument beginnen?')) return;
    loadContent(createEmptyDocument(), { name: 'Unbenannt.nerotext' });
  }, [loadContent]);

  const openDocument = useCallback(async () => {
    if (dirtyRef.current && !window.confirm('Ungespeicherte Änderungen verwerfen und eine andere Datei öffnen?')) return;
    try {
      const file = await host.openFile({ extensions: ['nerotext', 'docx'] });
      if (!file) return;
      await openFromBytes(file.name, file.data, file.path);
    } catch (e) {
      toast(`Öffnen fehlgeschlagen: ${errMsg(e)}`, 'err');
    }
  }, [openFromBytes, toast]);

  const saveDocument = useCallback(
    async (forceDialog = false): Promise<boolean> => {
      try {
        const content = buildContent();
        const data = serializeNeroText(content);
        const suggested = forceDialog
          ? `${sanitizeFileName(content.title, 'Dokument')}.nerotext`
          : fileNameRef.current || `${sanitizeFileName(content.title, 'Dokument')}.nerotext`;
        const saved = await host.saveFile({
          name: suggested,
          extensions: ['nerotext'],
          mime: 'application/x-nerotext',
          data,
          subdir: 'NeroText',
        });
        if (saved.cancelled) return false;
        setFilePath(saved.path);
        fileNameRef.current = saved.name;
        setFileName(saved.name);
        setDirty(false);
        setSavedAt(Date.now());
        try {
          await recordRecent({ app: 'nerotext', name: saved.name, path: saved.path, data, meta: { title: content.title } });
        } catch {
          /* Verlauf ist optional */
        }
        toast(`Gespeichert: ${saved.name}${saved.path ? ` (${saved.path})` : ''}`);
        return true;
      } catch (e) {
        toast(`Speichern fehlgeschlagen: ${errMsg(e)}`, 'err');
        return false;
      }
    },
    [buildContent, toast],
  );

  const refreshToc = useCallback((): boolean => {
    const el = editorRef.current?.getEl();
    if (!el) return false;
    const toc = el.querySelector<HTMLElement>('[data-nero-toc]');
    if (!toc) return false;
    const content = buildContent();
    const p = paginateDocument({ ...content, html: el.innerHTML });
    const entries = headingPagesFromPages(p);
    toc.innerHTML = buildTocHtml(entries);
    toc.setAttribute('contenteditable', 'false');
    return true;
  }, [buildContent]);

  const insertOrUpdateToc = useCallback(() => {
    const el = editorRef.current?.getEl();
    if (!el) return;
    const hasToc = !!el.querySelector('[data-nero-toc]');
    if (!hasToc) {
      const content = buildContent();
      const htmlWithToc = insertTocBlock(content.html);
      // Inhaltsverzeichnis an der aktuellen Stelle einfügen, falls der Editor leer ist, ans Ende
      const tocBlock =
        '<div class="nero-toc" data-nero-toc="1" contenteditable="false"><div class="nero-toc-title">Inhaltsverzeichnis</div><div class="nero-toc-entries"></div></div><p><br></p>';
      const textEmpty = !(el.textContent || '').trim() && !el.querySelector('img,table');
      if (textEmpty) {
        editorRef.current?.setHtml(htmlWithToc);
      } else {
        editorRef.current?.insertHtml(tocBlock);
      }
      setDirty(true);
    }
    const ok = refreshToc();
    updateStats();
    toast(ok ? 'Inhaltsverzeichnis aktualisiert' : 'Kein Inhaltsverzeichnis gefunden', ok ? undefined : 'warn');
  }, [buildContent, refreshToc, toast, updateStats]);

  const exportDocx = useCallback(async () => {
    try {
      const content = buildContent();
      refreshToc();
      const fresh = buildContent();
      const data = buildDocx(fresh);
      const saved = await host.saveFile({
        name: `${sanitizeFileName(content.title, 'Dokument')}.docx`,
        extensions: ['docx'],
        mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        data,
        subdir: 'NeroText',
      });
      if (saved.cancelled) return;
      void content;
      toast(`DOCX exportiert: ${saved.name}${saved.path ? ` (${saved.path})` : ''}`);
    } catch (e) {
      toast(`DOCX-Export fehlgeschlagen: ${errMsg(e)}`, 'err');
    }
  }, [buildContent, refreshToc, toast]);

  const exportPdf = useCallback(async () => {
    try {
      refreshToc();
      const content = buildContent();
      const p = paginateDocument(content);
      setPages(p);
      const html = buildPrintHtml(content, p);
      const saved = await host.savePdf({ html, name: `${sanitizeFileName(content.title, 'Dokument')}.pdf` });
      if (saved.cancelled) return;
      toast(`PDF gespeichert: ${saved.name}${saved.path ? ` (${saved.path})` : ''}`);
    } catch (e) {
      toast(`PDF-Export fehlgeschlagen: ${errMsg(e)}`, 'err');
    }
  }, [buildContent, refreshToc, toast]);

  const switchToPreview = useCallback(() => {
    refreshToc();
    const content = buildContent();
    setPages(paginateDocument(content));
    setView('preview');
  }, [buildContent, refreshToc]);

  /* ----------------------------- Start & Autosave ----------------------------- */

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const args = await host.launchArgs();
        let opened = false;
        if (args.open) {
          const file = await host.readPath(args.open);
          if (file && !cancelled) {
            await openFromBytes(file.name, file.data, file.path);
            opened = true;
          } else if (!cancelled) {
            toast('Die übergebene Datei konnte nicht gelesen werden.', 'err');
          }
        } else if (args.recent) {
          const rec = await loadRecent(args.recent);
          if (rec && !cancelled) {
            await openFromBytes(rec.entry.name, rec.data, rec.entry.path);
            opened = true;
          }
        }
        if (!opened && !cancelled) {
          const items = await listAutosaves('nerotext');
          if (items.length && !cancelled) {
            setRestoreItems(items);
            setDialog('restore');
          }
        }
      } catch (e) {
        if (!cancelled) toast(`Start fehlgeschlagen: ${errMsg(e)}`, 'err');
      }
    })();
    return () => {
      cancelled = true;
      if (statsTimer.current) clearTimeout(statsTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const intervalMs = Math.max(5, settings.autosaveSeconds || 20) * 1000;
    const timer = setInterval(async () => {
      if (!dirtyRef.current) return;
      try {
        const content = buildContent();
        const data = serializeNeroText(content);
        await writeAutosave('nerotext', docIdRef.current, fileNameRef.current, data);
        setAutosaveAt(Date.now());
      } catch (e) {
        console.warn('[NeroText] Autosave fehlgeschlagen', e);
      }
    }, intervalMs);
    return () => clearInterval(timer);
  }, [settings.autosaveSeconds, buildContent]);

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  /* ----------------------------- Tastenkürzel ----------------------------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 's') {
        e.preventDefault();
        void (e.shiftKey ? saveDocument(true) : saveDocument(false));
      } else if (k === 'o') {
        e.preventDefault();
        void openDocument();
      } else if (k === 'n') {
        e.preventDefault();
        newDocument();
      } else if (k === 'f') {
        e.preventDefault();
        setFindStatus('');
        setDialog('find');
      } else if (k === 'p') {
        e.preventDefault();
        void exportPdf();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saveDocument, openDocument, newDocument, exportPdf]);

  /* ----------------------------- Formatierung ----------------------------- */

  const onCommand = useCallback(
    (cmd: string) => {
      editorRef.current?.exec(cmd);
      if (cmd === 'undo' || cmd === 'redo') {
        setDirty(true);
        updateStats();
        refreshChanges();
      }
    },
    [refreshChanges, updateStats],
  );

  const onBlockStyle = useCallback((value: string) => {
    editorRef.current?.exec('formatBlock', value);
    setToolbarState((s) => ({ ...s, block: value }));
  }, []);

  const onFontFamily = useCallback((value: string) => {
    if (!value) return;
    setFontFamily(value);
    editorRef.current?.exec('fontName', value);
  }, []);

  const onFontSize = useCallback(
    (value: string) => {
      if (!value) return;
      setFontSize(value);
      const el = editorRef.current?.getEl();
      if (!el) return;
      editorRef.current?.restoreSelection();
      const ok = applyInlineStyle(el, 'font-size', `${value}px`);
      if (ok) handleChange();
      else toast('Markieren Sie zuerst Text, um die Schriftgröße zu ändern.', 'warn');
    },
    [handleChange, toast],
  );

  const onLineHeight = useCallback(
    (value: string) => {
      if (!value) return;
      setLineHeight(value);
      const el = editorRef.current?.getEl();
      if (!el) return;
      editorRef.current?.restoreSelection();
      try {
        applyBlockStyle(el, 'lineHeight', value);
      } catch {
        /* ignore */
      }
      handleChange();
    },
    [handleChange],
  );

  const onColor = useCallback(
    (value: string) => {
      setColor(value);
      editorRef.current?.exec('foreColor', value);
    },
    [],
  );

  const insertTable = useCallback(
    (rows: number, cols: number) => {
      editorRef.current?.insertHtml(createTableHtml(rows, cols));
      setDialog(null);
      editorRef.current?.focus();
    },
    [],
  );

  const insertImage = useCallback(async () => {
    try {
      const file = await host.openFile({ extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'] });
      if (!file) return;
      const ext = extensionOf(file.name);
      const mime = mimeForImageExt(ext);
      const dataUrl = bytesToDataUrl(file.data, mime);
      editorRef.current?.insertHtml(
        `<img src="${dataUrl}" alt="${escapeHtml(file.name)}" style="max-width:100%;height:auto;">`,
      );
      handleChange();
    } catch (e) {
      toast(`Bild konnte nicht eingefügt werden: ${errMsg(e)}`, 'err');
    }
  }, [handleChange, toast]);

  /* ----------------------------- Kommentare ----------------------------- */

  const openCommentDialog = useCallback(() => {
    const el = editorRef.current?.getEl();
    const sel = window.getSelection();
    if (!el || !sel || sel.rangeCount === 0) {
      toast('Markieren Sie zuerst Text, um einen Kommentar hinzuzufügen.', 'warn');
      return;
    }
    const range = sel.getRangeAt(0);
    if (range.collapsed || !el.contains(range.commonAncestorContainer) || !(sel.toString() || '').trim()) {
      toast('Markieren Sie zuerst Text, um einen Kommentar hinzuzufügen.', 'warn');
      return;
    }
    savedRangeRef.current = range.cloneRange();
    setCommentQuote(sel.toString().replace(/\s+/g, ' ').trim().slice(0, 400));
    setDialog('comment');
  }, [toast]);

  const saveComment = useCallback(
    (author: string, text: string) => {
      const el = editorRef.current?.getEl();
      if (!el) return;
      const id = `kommentar-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      let wrapped = false;
      const saved = savedRangeRef.current;
      if (saved) {
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(saved);
        wrapped = wrapSelectionWithComment(el, id);
      }
      if (!wrapped) {
        toast('Der Kommentar konnte nicht am markierten Text verankert werden.', 'err');
        setDialog(null);
        return;
      }
      const comment = createComment(author || settings.userName, text, commentQuote.slice(0, 200));
      comment.id = id;
      const next = [...commentsRef.current, comment];
      commentsRef.current = next;
      setComments(next);
      setDirty(true);
      setCommentQuote('');
      setDialog(null);
      setSidePanel('comments');
      refreshChanges();
      toast('Kommentar hinzugefügt');
    },
    [commentQuote, refreshChanges, settings.userName, toast],
  );

  const goToComment = useCallback(
    (comment: CommentItem) => {
      const el = editorRef.current?.getEl();
      if (!el) return;
      const marks = getCommentMarks(el, comment.id);
      if (!marks.length) {
        toast('Die markierte Textstelle wurde nicht gefunden (Text evtl. gelöscht).', 'warn');
        return;
      }
      const mark = marks[0];
      mark.scrollIntoView({ block: 'center', behavior: 'smooth' });
      mark.classList.add('nero-comment-flash');
      setTimeout(() => mark.classList.remove('nero-comment-flash'), 1200);
    },
    [toast],
  );

  const toggleCommentResolved = useCallback((id: string) => {
    const next = commentsRef.current.map((c) => (c.id === id ? { ...c, resolved: !c.resolved } : c));
    commentsRef.current = next;
    setComments(next);
    setDirty(true);
  }, []);

  const deleteComment = useCallback(
    (id: string) => {
      const el = editorRef.current?.getEl();
      if (el) unwrapCommentMarks(el, id);
      const next = commentsRef.current.filter((c) => c.id !== id);
      commentsRef.current = next;
      setComments(next);
      setDirty(true);
      updateStats();
      toast('Kommentar gelöscht');
    },
    [toast, updateStats],
  );

  /* ----------------------------- Änderungsverfolgung ----------------------------- */

  const toggleTrackChanges = useCallback(() => {
    setTrackChanges((prev) => {
      const next = !prev;
      toast(next ? 'Änderungsverfolgung eingeschaltet: Einfügungen und Löschungen werden markiert.' : 'Änderungsverfolgung ausgeschaltet.');
      if (next) setSidePanel('changes');
      return next;
    });
  }, [toast]);

  const acceptTrackedAt = useCallback(
    (index: number) => {
      const el = editorRef.current?.getEl();
      if (!el) return;
      const change = listTrackedChanges(el)[index];
      if (change) acceptChange(change.element);
      handleChange();
    },
    [handleChange],
  );

  const rejectTrackedAt = useCallback(
    (index: number) => {
      const el = editorRef.current?.getEl();
      if (!el) return;
      const change = listTrackedChanges(el)[index];
      if (change) rejectChange(change.element);
      handleChange();
    },
    [handleChange],
  );

  const acceptAll = useCallback(() => {
    const el = editorRef.current?.getEl();
    if (!el) return;
    const n = acceptAllChanges(el);
    handleChange();
    toast(n ? `${n} Änderung(en) angenommen` : 'Keine Änderungen vorhanden');
  }, [handleChange, toast]);

  const rejectAll = useCallback(() => {
    const el = editorRef.current?.getEl();
    if (!el) return;
    const n = rejectAllChanges(el);
    handleChange();
    toast(n ? `${n} Änderung(en) abgelehnt` : 'Keine Änderungen vorhanden');
  }, [handleChange, toast]);

  /* ----------------------------- Suchen & Ersetzen ----------------------------- */

  const selectHit = useCallback((hit: FindResult) => {
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.setStart(hit.node, hit.index);
    range.setEnd(hit.node, Math.min(hit.node.data.length, hit.index + hit.length));
    sel.removeAllRanges();
    sel.addRange(range);
    const parent = hit.node.parentElement;
    parent?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, []);

  const doFind = useCallback(
    (query: string) => {
      const el = editorRef.current?.getEl();
      if (!el) return;
      if (!query) return;
      const sel = window.getSelection();
      let fromNode: Node | null = null;
      let fromOffset = 0;
      if (findHitRef.current && el.contains(findHitRef.current.node)) {
        fromNode = findHitRef.current.node;
        fromOffset = findHitRef.current.index + findHitRef.current.length;
      } else if (sel && sel.rangeCount && el.contains(sel.getRangeAt(0).startContainer)) {
        fromNode = sel.getRangeAt(0).startContainer;
        fromOffset = sel.getRangeAt(0).startOffset;
        if (fromNode.nodeType !== 3) {
          fromNode = null;
          fromOffset = 0;
        }
      }
      const hit = findNext(el, query, fromNode, fromOffset, true);
      if (!hit) {
        findHitRef.current = null;
        setFindStatus(`„${query}“ wurde nicht gefunden.`);
        return;
      }
      findHitRef.current = hit;
      selectHit(hit);
      setFindStatus(`Gefunden auf Position ${hit.index + 1} in einem Textabschnitt.`);
    },
    [selectHit],
  );

  const doReplace = useCallback(
    (query: string, replacement: string) => {
      const el = editorRef.current?.getEl();
      if (!el || !query) return;
      let hit = findHitRef.current;
      if (!hit || !el.contains(hit.node)) {
        doFind(query);
        hit = findHitRef.current;
        if (!hit) return;
        setFindStatus('Erstes Vorkommen markiert. Erneut „Ersetzen“ klicken, um es zu ersetzen.');
        return;
      }
      const text = hit.node.data;
      const actual = text.slice(hit.index, hit.index + hit.length);
      if (actual.toLowerCase() !== query.toLowerCase()) {
        // Inhalt hat sich geändert: neu suchen
        findHitRef.current = null;
        doFind(query);
        return;
      }
      hit.node.data = text.slice(0, hit.index) + replacement + text.slice(hit.index + hit.length);
      const newIndex = hit.index + replacement.length;
      findHitRef.current = { node: hit.node, index: newIndex, length: 0 };
      const sel = window.getSelection();
      if (sel) {
        const r = document.createRange();
        r.setStart(hit.node, Math.min(newIndex, hit.node.data.length));
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      }
      setFindStatus(`Ersetzt. ${query} → ${replacement || '(leer)'}`);
      handleChange();
      // Nächstes Vorkommen suchen
      const next = findNext(el, query, hit.node, newIndex, true);
      if (next) {
        findHitRef.current = next;
        selectHit(next);
        setFindStatus('Ersetzt. Nächstes Vorkommen markiert.');
      } else {
        findHitRef.current = null;
        setFindStatus('Ersetzt. Keine weiteren Vorkommen gefunden.');
      }
    },
    [doFind, handleChange, selectHit],
  );

  const doReplaceAll = useCallback(
    (query: string, replacement: string) => {
      const el = editorRef.current?.getEl();
      if (!el || !query) return;
      const count = replaceAllInRoot(el, query, replacement);
      findHitRef.current = null;
      if (count > 0) handleChange();
      setFindStatus(count > 0 ? `${count} Vorkommen ersetzt.` : `„${query}“ wurde nicht gefunden.`);
    },
    [handleChange],
  );

  /* ----------------------------- Einstellungen ----------------------------- */

  const saveSettings = useCallback(
    async (
      globalPatch: Pick<NeroSettings, 'userName' | 'theme' | 'accent' | 'autosaveSeconds'>,
      docPatch: DocMeta,
    ) => {
      try {
        const nextSettings = await updateSettings(globalPatch);
        applyTheme(nextSettings);
        setSettings(nextSettings);
        const nextMeta: DocMeta = { ...metaRef.current, ...docPatch };
        metaRef.current = nextMeta;
        setMeta(nextMeta);
        setDirty(true);
        setDialog(null);
        toast('Einstellungen übernommen');
      } catch (e) {
        toast(`Einstellungen konnten nicht gespeichert werden: ${errMsg(e)}`, 'err');
      }
    },
    [toast],
  );

  /* ----------------------------- Autosave-Wiederherstellung ----------------------------- */

  const restoreAutosave = useCallback(
    async (docId: string) => {
      try {
        const aut = await readAutosave('nerotext', docId);
        if (!aut) {
          toast('Autosave nicht gefunden.', 'err');
          return;
        }
        const c = deserializeNeroText(aut.data);
        docIdRef.current = docId;
        loadContent(c, {
          name: /\.nerotext$/i.test(aut.name) ? aut.name : `${sanitizeFileName(aut.name)}.nerotext`,
          keepDocId: true,
        });
        setDirty(true);
        setDialog(null);
        toast(`Wiederhergestellt: ${aut.name}`);
      } catch (e) {
        toast(`Wiederherstellung fehlgeschlagen: ${errMsg(e)}`, 'err');
      }
    },
    [loadContent, toast],
  );

  const deleteAutosave = useCallback(
    async (docId: string) => {
      await clearAutosave('nerotext', docId);
      const items = await listAutosaves('nerotext');
      setRestoreItems(items);
    },
    [],
  );

  /* ----------------------------- Tabellenwerkzeuge ----------------------------- */

  const tableOp = useCallback(
    (op: 'addRowAfter' | 'addRowBefore' | 'addColAfter' | 'addColBefore' | 'delRow' | 'delCol') => {
      const el = editorRef.current?.getEl();
      if (!el) return;
      const cell = currentTableCell(el);
      if (!cell) return;
      const table = cell.closest('table');
      if (!table) return;
      if (op === 'addRowAfter') addTableRow(table, cell, true);
      else if (op === 'addRowBefore') addTableRow(table, cell, false);
      else if (op === 'addColAfter') addTableColumn(table, cell, true);
      else if (op === 'addColBefore') addTableColumn(table, cell, false);
      else if (op === 'delRow') deleteTableRow(table, cell);
      else if (op === 'delCol') deleteTableColumn(table, cell);
      handleChange();
      refreshToolbar();
    },
    [handleChange, refreshToolbar],
  );

  /* ----------------------------- Darstellung ----------------------------- */

  const paperMetrics = useMemo(() => {
    const size = pageSizePx(meta.page);
    const m = meta.page.marginMm;
    return {
      w: size.w,
      h: size.h,
      top: mmToPx(m.top),
      right: mmToPx(m.right),
      bottom: mmToPx(m.bottom),
      left: mmToPx(m.left),
      header: !!meta.header.trim(),
      footer: !!meta.footer.trim() || meta.showPageNumbers,
    };
  }, [meta.page, meta.header, meta.footer, meta.showPageNumbers]);

  const renderedPages = useMemo(() => {
    if (view !== 'preview') return pages;
    return pages;
  }, [view, pages]);

  const unsavedComments = comments.filter((c) => !c.resolved).length;
  const openIssueCount = unsavedComments + changes.length;

  return (
    <div className="n-app nero-app">
      <Toolbar
        state={toolbarState}
        trackChanges={trackChanges}
        commentCount={unsavedComments}
        fontFamily={fontFamily}
        fontSize={fontSize}
        lineHeight={lineHeight}
        color={color}
        onCommand={onCommand}
        onBlockStyle={onBlockStyle}
        onFontFamily={onFontFamily}
        onFontSize={onFontSize}
        onLineHeight={onLineHeight}
        onColor={onColor}
        onInsertTable={() => setDialog('table')}
        onInsertImage={() => void insertImage()}
        onInsertHr={() => editorRef.current?.insertHtml('<hr>')}
        onInsertPageBreak={() =>
          editorRef.current?.insertHtml('<div class="nero-page-break" contenteditable="false"></div><p><br></p>')
        }
        onInsertToc={insertOrUpdateToc}
        onFind={() => {
          setFindStatus('');
          setDialog('find');
        }}
        onAddComment={openCommentDialog}
        onToggleTrackChanges={toggleTrackChanges}
        onNew={newDocument}
        onOpen={() => void openDocument()}
        onOpenSettings={() => setDialog('settings')}
      />

      {/* Zweite Leiste: Datei, Ansicht, Export */}
      <div className="nero-viewbar">
        <div className="nero-title-edit">
          <FileText size={14} className="n-muted" />
          <input
            className="nero-title-input"
            value={meta.title}
            aria-label="Dokumenttitel"
            onChange={(e) => {
              const title = e.target.value;
              const next = { ...metaRef.current, title };
              metaRef.current = next;
              setMeta(next);
              setDirty(true);
            }}
          />
        </div>

        <div className="n-row" style={{ gap: 4 }}>
          <button
            type="button"
            className={`n-btn sm${view === 'edit' ? ' active' : ''}`}
            onClick={() => setView('edit')}
            title="Bearbeiten"
          >
            <Pencil size={13} /> Bearbeiten
          </button>
          <button
            type="button"
            className={`n-btn sm${view === 'preview' ? ' active' : ''}`}
            onClick={switchToPreview}
            title="Dokumentenvorschau (Drucklayout)"
          >
            <Eye size={13} /> Vorschau
          </button>
          <span className="n-sep" />
          <button type="button" className="n-btn sm icon" title="Verkleinern" onClick={() => setZoom((z) => Math.max(50, z - 10))}>
            <ZoomOut size={13} />
          </button>
          <span className="n-mono n-small nero-zoom-label">{zoom}%</span>
          <button type="button" className="n-btn sm icon" title="Vergrößern" onClick={() => setZoom((z) => Math.min(200, z + 10))}>
            <ZoomIn size={13} />
          </button>
        </div>

        <div className="n-grow" />

        <div className="n-row" style={{ gap: 6 }}>
          <button type="button" className="n-btn sm" onClick={() => void exportDocx()} title="Als Word-Dokument (.docx) exportieren">
            <FileDown size={13} /> <span className="hide-narrow">DOCX</span>
          </button>
          <button type="button" className="n-btn sm" onClick={() => void exportPdf()} title="Als PDF exportieren (Strg+P)">
            <Printer size={13} /> <span className="hide-narrow">PDF</span>
          </button>
          <button
            type="button"
            className={`n-btn sm${sidePanel === 'comments' ? ' active' : ''}`}
            onClick={() => setSidePanel((p) => (p === 'comments' ? null : 'comments'))}
            title="Kommentare ein-/ausblenden"
          >
            <MessageSquare size={13} /> <span className="hide-narrow">Kommentare</span>
            {unsavedComments > 0 && <span className="nero-btn-count">{unsavedComments}</span>}
          </button>
          <button
            type="button"
            className={`n-btn sm${sidePanel === 'changes' ? ' active' : ''}`}
            onClick={() => setSidePanel((p) => (p === 'changes' ? null : 'changes'))}
            title="Änderungen ein-/ausblenden"
          >
            <GitCompare size={13} /> <span className="hide-narrow">Änderungen</span>
            {changes.length > 0 && <span className="nero-btn-count">{changes.length}</span>}
          </button>
          <button
            type="button"
            className="n-btn sm primary"
            onClick={() => void (dirty ? saveDocument(false) : saveDocument(true))}
            title="Speichern (Strg+S)"
          >
            <Check size={14} /> Speichern
          </button>
        </div>
      </div>

      <div className="n-main">
        <div className="n-content nero-content">
          {view === 'edit' ? (
            <div className="nero-editor-scroll">
              <div
                className="nero-paper"
                style={{
                  width: paperMetrics.w,
                  minHeight: paperMetrics.h,
                  padding: `${paperMetrics.top}px ${paperMetrics.right}px ${paperMetrics.bottom}px ${paperMetrics.left}px`,
                  zoom: `${zoom}%`,
                }}
              >
                <Editor ref={editorRef} trackChanges={trackChanges} onChange={handleChange} onSelection={handleSelection} />
              </div>
              <div className="nero-paper-hint n-small n-muted">
                A4 · {meta.page.orientation === 'landscape' ? 'Querformat' : 'Hochformat'} · automatische Speicherung nach{' '}
                {settings.autosaveSeconds} s
              </div>
            </div>
          ) : (
            <div className="nero-preview-scroll">
              <div className="nero-preview-inner" style={{ zoom: `${zoom}%` }}>
                {renderedPages.map((blocks, i) => (
                  <div
                    key={i}
                    className="nero-page"
                    style={{
                      width: paperMetrics.w,
                      height: paperMetrics.h,
                      padding: `${paperMetrics.top}px ${paperMetrics.right}px ${paperMetrics.bottom}px ${paperMetrics.left}px`,
                    }}
                  >
                    {paperMetrics.header && <div className="nero-page-header">{formatParagraphText(meta.header)}</div>}
                    <div
                      className="nero-page-body nero-paper-content"
                      // Inhalt stammt aus dem eigenen Editor und wurde dort erzeugt/bearbeitet.
                      dangerouslySetInnerHTML={{ __html: blocks.join('') || '<p><br></p>' }}
                    />
                    {paperMetrics.footer && (
                      <div className="nero-page-footer">
                        {meta.footer.trim() && <span className="ftr-text">{formatParagraphText(meta.footer)}</span>}
                        {meta.showPageNumbers && (
                          <span className="ftr-pages">
                            Seite {i + 1} von {renderedPages.length}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {sidePanel && (
          <aside className="n-sidebar right nero-sidepanel" aria-label={sidePanel === 'comments' ? 'Kommentare' : 'Änderungen'}>
            <div className="n-sidebar-head">
              <div className="n-row" style={{ gap: 4 }}>
                <button
                  type="button"
                  className={`n-btn sm${sidePanel === 'comments' ? ' active' : ''}`}
                  onClick={() => setSidePanel('comments')}
                >
                  Kommentare ({comments.length})
                </button>
                <button
                  type="button"
                  className={`n-btn sm${sidePanel === 'changes' ? ' active' : ''}`}
                  onClick={() => setSidePanel('changes')}
                >
                  Änderungen ({changes.length})
                </button>
              </div>
              <button type="button" className="n-btn ghost icon sm" onClick={() => setSidePanel(null)} aria-label="Seitenleiste schließen">
                <X size={14} />
              </button>
            </div>
            <div className="n-sidebar-body">
              {sidePanel === 'comments' ? (
                comments.length === 0 ? (
                  <div className="n-empty">
                    <MessageSquare size={26} />
                    <div className="n-small">
                      Noch keine Kommentare. Markieren Sie Text im Dokument und klicken Sie in der Werkzeugleiste auf das Kommentar-Symbol.
                    </div>
                  </div>
                ) : (
                  <div className="n-col">
                    {comments.map((c) => (
                      <div key={c.id} className={`nero-comment-card${c.resolved ? ' resolved' : ''}`}>
                        <div className="n-row" style={{ justifyContent: 'space-between' }}>
                          <strong>{c.author}</strong>
                          <span className="n-small n-muted">{formatDate(c.createdAt)}</span>
                        </div>
                        {c.quote && <div className="nero-quote-box n-small">„{c.quote}“</div>}
                        <div style={{ whiteSpace: 'pre-wrap' }}>{c.text}</div>
                        <div className="n-row" style={{ gap: 4 }}>
                          {c.resolved && <span className="n-badge ok">Erledigt</span>}
                          <span className="n-grow" />
                          <button type="button" className="n-btn sm" onClick={() => goToComment(c)}>
                            Gehe zu
                          </button>
                          <button type="button" className="n-btn sm" onClick={() => toggleCommentResolved(c.id)}>
                            {c.resolved ? 'Wieder öffnen' : 'Erledigt'}
                          </button>
                          <button type="button" className="n-btn sm danger icon" title="Kommentar löschen" onClick={() => deleteComment(c.id)}>
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                <div className="n-col">
                  <div className="n-row">
                    <button type="button" className="n-btn sm" disabled={!changes.length} onClick={acceptAll}>
                      <CheckCheck size={13} /> Alle annehmen
                    </button>
                    <button type="button" className="n-btn sm" disabled={!changes.length} onClick={rejectAll}>
                      <RotateCcw size={13} /> Alle ablehnen
                    </button>
                  </div>
                  {!trackChanges && (
                    <div className="n-small n-muted">
                      Die Änderungsverfolgung ist aus. Schalten Sie sie in der Werkzeugleiste ein, um neue Einfügungen und Löschungen zu markieren.
                    </div>
                  )}
                  {changes.length === 0 ? (
                    <div className="n-empty">
                      <GitCompare size={26} />
                      <div className="n-small">Keine markierten Änderungen vorhanden.</div>
                    </div>
                  ) : (
                    changes.map((ch, i) => (
                      <div key={i} className={`nero-change-card ${ch.type}`}>
                        <div className="n-row" style={{ justifyContent: 'space-between' }}>
                          <span className={`n-badge ${ch.type === 'insert' ? 'ok' : 'err'}`}>
                            {ch.type === 'insert' ? 'Einfügung' : 'Löschung'}
                          </span>
                          <div className="n-row" style={{ gap: 4 }}>
                            <button type="button" className="n-btn sm icon" title="Annehmen" onClick={() => acceptTrackedAt(i)}>
                              <Check size={13} />
                            </button>
                            <button type="button" className="n-btn sm icon" title="Ablehnen" onClick={() => rejectTrackedAt(i)}>
                              <X size={13} />
                            </button>
                          </div>
                        </div>
                        <div className="n-small" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                          {ch.text || '(kein Text)'}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {inTable && view === 'edit' && (
        <div className="nero-tablebar">
          <span className="n-small n-muted">Tabelle:</span>
          <button type="button" className="n-btn sm" onMouseDown={(e) => e.preventDefault()} onClick={() => tableOp('addRowBefore')}>
            Zeile darüber
          </button>
          <button type="button" className="n-btn sm" onMouseDown={(e) => e.preventDefault()} onClick={() => tableOp('addRowAfter')}>
            <Plus size={12} /> Zeile darunter
          </button>
          <button type="button" className="n-btn sm" onMouseDown={(e) => e.preventDefault()} onClick={() => tableOp('addColBefore')}>
            Spalte links
          </button>
          <button type="button" className="n-btn sm" onMouseDown={(e) => e.preventDefault()} onClick={() => tableOp('addColAfter')}>
            <Plus size={12} /> Spalte rechts
          </button>
          <button type="button" className="n-btn sm danger" onMouseDown={(e) => e.preventDefault()} onClick={() => tableOp('delRow')}>
            Zeile löschen
          </button>
          <button type="button" className="n-btn sm danger" onMouseDown={(e) => e.preventDefault()} onClick={() => tableOp('delCol')}>
            Spalte löschen
          </button>
        </div>
      )}

      <footer className="n-statusbar">
        <span>
          Wörter: <strong>{stats.words}</strong>
        </span>
        <span>
          Zeichen: <strong>{stats.chars}</strong>
        </span>
        <span className="hide-narrow">
          Datei: <strong>{fileName}</strong>
        </span>
        <span className="grow" />
        {trackChanges && <span className="n-badge warn">Änderungsverfolgung aktiv</span>}
        {openIssueCount > 0 && <span className="n-badge">{openIssueCount} offene Hinweise</span>}
        {autosaveAt && <span className="hide-narrow">Autosave: {formatDate(autosaveAt)}</span>}
        <span className={`n-badge ${dirty ? 'warn' : savedAt ? 'ok' : ''}`}>
          {dirty ? 'Ungespeichert' : savedAt ? `Gespeichert ${formatDate(savedAt)}` : 'Gespeichert'}
        </span>
        <span className="n-badge" title="Die Rechtschreibprüfung nutzt die Systemprüfung des Geräts (Electron/Chromium).">
          Rechtschreibung: Systemprüfung
        </span>
      </footer>

      {/* Dialoge */}
      {dialog === 'settings' && (
        <SettingsDialog
          settings={settings}
          doc={{ title: meta.title, page: meta.page, header: meta.header, footer: meta.footer, showPageNumbers: meta.showPageNumbers }}
          onSave={(g, d) => void saveSettings(g, d)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'find' && (
        <FindDialog
          status={findStatus}
          onFind={doFind}
          onReplace={doReplace}
          onReplaceAll={doReplaceAll}
          onClose={() => {
            setDialog(null);
            findHitRef.current = null;
          }}
        />
      )}
      {dialog === 'table' && <TableDialog onInsert={insertTable} onClose={() => setDialog(null)} />}
      {dialog === 'comment' && (
        <CommentDialog
          quote={commentQuote}
          defaultAuthor={settings.userName}
          onSave={saveComment}
          onClose={() => {
            setCommentQuote('');
            setDialog(null);
          }}
        />
      )}
      {dialog === 'restore' && (
        <RestoreDialog
          items={restoreItems}
          onRestore={(id) => void restoreAutosave(id)}
          onDelete={(id) => void deleteAutosave(id)}
          onClose={() => setDialog(null)}
        />
      )}

      <div className="n-toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`n-toast${t.kind ? ` ${t.kind}` : ''}`}>
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
