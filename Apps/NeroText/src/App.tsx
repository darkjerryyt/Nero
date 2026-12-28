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
  AppearanceDialog,
  applyTheme,
  bytesToDataUrl,
  clearAutosave,
  decryptBytes,
  encryptBytes,
  escapeHtml,
  extensionOf,
  formatDate,
  getSettings,
  host,
  isEncryptedBytes,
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
  type OpenedFile,
} from '@nero/platform';
import Toolbar, { type ToolbarState } from './components/Toolbar';
import Editor, { type EditorHandle } from './components/Editor';
import { CommentDialog, FindDialog, RestoreDialog, TableDialog } from './components/Dialogs';
import { DocumentSettingsDialog } from './components/DocumentSettingsDialog';
import {
  AccessibilityDialog,
  CaptionDialog,
  CompareDialog,
  FootnoteDialog,
  LinkDialog,
  MailMergeDialog,
  ProtectDialog,
  ReadOnlyBanner,
  SourcesDialog,
  StatsDialog,
  StylesDialog,
  TemplatesDialog,
  UnlockDialog,
  type ProtectOptions,
} from './components/ExtraDialogs';
import {
  countSectionBreaks,
  countWords,
  createEmptyDocument,
  deserializeNeroText,
  documentSections,
  formatParagraphText,
  mmToPx,
  normalizeDocument,
  normalizeSectionSpec,
  pageSizePx,
  plainTextFromHtml,
  sectionZero,
  serializeNeroText,
  type CitationStyle,
  type CommentItem,
  type CustomStyle,
  type DocumentContent,
  type StorySource,
  type StyleProps,
} from './core/model';
import {
  analyzeFootnotes,
  applyFootnoteNumbers,
  buildBibliographyHtml,
  buildCaptionHtml,
  buildCaptionIndexHtml,
  buildCaptionIndexInner,
  buildCitationHtml,
  buildFootnoteMarker,
  buildHyperlinkHtml,
  captionPagesFromPages,
  createFootnote,
  renumberCaptionsInDom,
  renumberFootnotesInDom,
} from './core/academic';
import { analyzeHtml, checkAccessibility, type AccessibilityIssue, type ReadabilityStats } from './core/analysis';
import { compareHtml, mergeDocuments } from './core/compare';
import {
  exportHtml,
  exportMarkdown,
  exportOdt,
  exportRtf,
  exportTxt,
  importHtml,
  importMarkdown,
  importOdt,
  importRtf,
  importTxt,
} from './core/formats';
import { newDocumentFromTemplate } from './core/templates';
import { BUILT_IN_STYLES, applyStylePropsToElement, captureStyleFromElement, clearStylePropsFromElement, createCustomStyle } from './core/styles';
import { hashPassword, verifyPassword } from './core/protect';
import { effectiveHeader, paginateLayout, sectionPageMetrics, type PageBox } from './core/paginate';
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
  selectedBlocks,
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

type DocMeta = Pick<
  DocumentContent,
  | 'title'
  | 'page'
  | 'header'
  | 'footer'
  | 'showPageNumbers'
  | 'sections'
  | 'columns'
  | 'firstPageHeader'
  | 'differentFirstPage'
  | 'watermark'
  | 'background'
  | 'pageBorder'
  | 'customStyles'
  | 'footnotes'
  | 'sources'
  | 'citationStyle'
  | 'protection'
>;
type DialogKind =
  | 'settings'
  | 'find'
  | 'table'
  | 'comment'
  | 'restore'
  | 'footnote'
  | 'caption'
  | 'sources'
  | 'link'
  | 'compare'
  | 'stats'
  | 'accessibility'
  | 'mailmerge'
  | 'protect'
  | 'templates'
  | 'styles'
  | null;

interface UnlockState {
  title: string;
  hint: string;
  busy?: boolean;
  error?: string;
  action: (password: string) => Promise<void>;
}

function metaFromDoc(c: DocumentContent): DocMeta {
  return {
    title: c.title,
    page: c.page,
    header: c.header,
    footer: c.footer,
    showPageNumbers: c.showPageNumbers,
    sections: c.sections,
    columns: c.columns,
    firstPageHeader: c.firstPageHeader,
    differentFirstPage: c.differentFirstPage,
    watermark: c.watermark,
    background: c.background,
    pageBorder: c.pageBorder,
    customStyles: c.customStyles,
    footnotes: c.footnotes,
    sources: c.sources,
    citationStyle: c.citationStyle,
    protection: c.protection,
  };
}

/** Liest eine unterstützte Dokumentdatei (ohne verschlüsselte Hüllen) in ein Dokumentmodell. */
function decodeDocument(name: string, data: Uint8Array): DocumentContent {
  const ext = extensionOf(name);
  let c: DocumentContent;
  if (ext === 'docx') c = importDocx(data);
  else if (ext === 'odt') c = importOdt(data);
  else if (ext === 'rtf') c = importRtf(data);
  else if (ext === 'html' || ext === 'htm') c = importHtml(data);
  else if (ext === 'txt') c = importTxt(data);
  else if (ext === 'md' || ext === 'markdown') c = importMarkdown(data);
  else if (ext === 'nerotext') return deserializeNeroText(data);
  else if (ext === 'doc') {
    throw new Error('Das alte Word-Binärformat .doc wird nicht unterstützt. Bitte das Dokument als .docx speichern.');
  } else throw new Error(`Nicht unterstütztes Dateiformat (.${ext || '?'}). Unterstützt: .nerotext, .docx, .odt, .rtf, .html, .txt, .md.`);
  if (stripExtension(name)) c.title = stripExtension(name) || c.title;
  return c;
}

const MIME_BY_EXT: Record<string, string> = {
  nerotext: 'application/x-nerotext',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
  html: 'text/html',
  txt: 'text/plain',
  md: 'text/markdown',
  pdf: 'application/pdf',
};

function resolveStyleDef(
  id: string,
  custom: CustomStyle[],
  depth = 0,
): { tag: 'p' | 'h1' | 'h2' | 'h3' | 'blockquote' | 'pre'; props: StyleProps } | null {
  if (depth > 4) return null;
  const builtin = BUILT_IN_STYLES.find((s) => s.id === id);
  if (builtin) return { tag: builtin.tag, props: builtin.props };
  const c = custom.find((s) => s.id === id);
  if (!c) return null;
  const base = c.basedOn ? resolveStyleDef(c.basedOn, custom, depth + 1) : null;
  return { tag: base?.tag ?? 'p', props: { ...(base?.props ?? {}), ...c.props } };
}

function borderPreviewCss(border: DocMeta['pageBorder']): string {
  switch (border.style) {
    case 'line':
      return `1px solid ${border.color}`;
    case 'double':
      return `${Math.max(3, border.width + 2)}px double ${border.color}`;
    case 'dashed':
      return `${border.width}px dashed ${border.color}`;
    case 'dotted':
      return `${border.width}px dotted ${border.color}`;
    default:
      return 'none';
  }
}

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
  const initialSettings = getSettings();

  const [settings, setSettings] = useState<NeroSettings>(initialSettings);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [meta, setMeta] = useState<DocMeta>(() => metaFromDoc(createEmptyDocument()));
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [filePath, setFilePath] = useState<string | undefined>(undefined);
  const [fileName, setFileName] = useState('Unbenannt.nerotext');
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [autosaveAt, setAutosaveAt] = useState<number | null>(null);
  const [stats, setStats] = useState({ words: 0, chars: 0 });
  const [view, setView] = useState<'edit' | 'preview'>('edit');
  const [pages, setPages] = useState<PageBox[]>([]);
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
  const [encryptPassword, setEncryptPassword] = useState<string | null>(null);
  const encryptPasswordRef = useRef<string | null>(null);
  encryptPasswordRef.current = encryptPassword;
  const [unlock, setUnlock] = useState<UnlockState | null>(null);
  const [menu, setMenu] = useState<'insert' | 'extras' | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [selectedText, setSelectedText] = useState('');
  const [readability, setReadability] = useState<ReadabilityStats | null>(null);
  const [a11yIssues, setA11yIssues] = useState<AccessibilityIssue[]>([]);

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

  const patchMeta = useCallback((patch: Partial<DocMeta>) => {
    const next = { ...metaRef.current, ...patch };
    metaRef.current = next;
    setMeta(next);
  }, []);

  const guardEdit = useCallback((): boolean => {
    if (metaRef.current.protection.readOnly) {
      toast('Das Dokument ist schreibgeschützt. Entsperren Sie die Bearbeitung über den Knopf in der Leiste.', 'warn');
      return false;
    }
    return true;
  }, [toast]);

  const refreshDocumentDecor = useCallback(() => {
    const el = editorRef.current?.getEl();
    if (!el) return;
    renumberCaptionsInDom(el);
    renumberFootnotesInDom(el);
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
      sections: m.sections,
      columns: m.columns,
      firstPageHeader: m.firstPageHeader,
      differentFirstPage: m.differentFirstPage,
      watermark: m.watermark,
      background: m.background,
      pageBorder: m.pageBorder,
      customStyles: m.customStyles,
      footnotes: m.footnotes,
      sources: m.sources,
      citationStyle: m.citationStyle,
      protection: m.protection,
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
    (content: DocumentContent, opts: { name?: string; path?: string; keepDocId?: boolean; encryptPassword?: string | null } = {}) => {
      const c = normalizeDocument(content);
      const nextMeta: DocMeta = metaFromDoc(c);
      metaRef.current = nextMeta;
      commentsRef.current = c.comments;
      setMeta(nextMeta);
      setComments(c.comments);
      editorRef.current?.setHtml(c.html);
      const el = editorRef.current?.getEl();
      if (el) {
        renumberCaptionsInDom(el);
        renumberFootnotesInDom(el);
      }
      setFilePath(opts.path);
      if (opts.name) {
        fileNameRef.current = opts.name;
        setFileName(opts.name);
      }
      if (!opts.keepDocId) {
        docIdRef.current = `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
        const pw = opts.encryptPassword ?? null;
        encryptPasswordRef.current = pw;
        setEncryptPassword(pw);
      }
      setDirty(false);
      setSavedAt(null);
      setAutosaveAt(null);
      setView('edit');
      setPages([]);
      setStats(countWords(c.html));
      setChanges([]);
      refreshChanges();
    },
    [refreshChanges],
  );

  const openDecoded = useCallback(
    async (name: string, data: Uint8Array, path?: string, password: string | null = null) => {
      const ext = extensionOf(name);
      const c = decodeDocument(name, data);
      if (ext === 'nerotext') {
        loadContent(c, { name, path, encryptPassword: password });
        try {
          await recordRecent({ app: 'nerotext', name, path, data, meta: { title: c.title } });
        } catch {
          /* Verlauf ist optional */
        }
        return;
      }
      const nextDoc = normalizeDocument({ ...c, title: stripExtension(name) || c.title });
      loadContent(nextDoc, { name: `${sanitizeFileName(nextDoc.title)}.nerotext` });
      toast(`${ext.toUpperCase()}-Dokument importiert. Speichern Sie es als NeroText-Dokument.`);
    },
    [loadContent, toast],
  );

  const openFromBytes = useCallback(
    async (name: string, data: Uint8Array, path?: string) => {
      if (isEncryptedBytes(data)) {
        setUnlock({
          title: 'Geschütztes Dokument öffnen',
          hint: `„${name}“ ist mit einem Passwort verschlüsselt. Bitte geben Sie das Passwort ein.`,
          action: async (password) => {
            let plain: Uint8Array;
            try {
              plain = await decryptBytes(data, password);
            } catch (e) {
              throw new Error(errMsg(e));
            }
            await openDecoded(name, plain, path, password);
          },
        });
        return;
      }
      try {
        await openDecoded(name, data, path, null);
      } catch (e) {
        toast(`Öffnen fehlgeschlagen: ${errMsg(e)}`, 'err');
      }
    },
    [openDecoded, toast],
  );

  const newDocument = useCallback(() => {
    if (dirtyRef.current && !window.confirm('Ungespeicherte Änderungen verwerfen und ein neues Dokument beginnen?')) return;
    loadContent(createEmptyDocument(), { name: 'Unbenannt.nerotext' });
  }, [loadContent]);

  const newFromTemplate = useCallback(
    (id: string) => {
      if (dirtyRef.current && !window.confirm('Ungespeicherte Änderungen verwerfen und ein neues Dokument aus der Vorlage beginnen?')) return;
      const c = newDocumentFromTemplate(id);
      loadContent(c, { name: `${sanitizeFileName(c.title, 'Dokument')}.nerotext` });
      setDialog(null);
      toast(`Vorlage „${c.title}“ geladen.`);
    },
    [loadContent, toast],
  );

  const openDocument = useCallback(async () => {
    if (dirtyRef.current && !window.confirm('Ungespeicherte Änderungen verwerfen und eine andere Datei öffnen?')) return;
    try {
      const file = await host.openFile({ extensions: ['nerotext', 'docx', 'odt', 'rtf', 'html', 'htm', 'txt', 'md'] });
      if (!file) return;
      await openFromBytes(file.name, file.data, file.path);
    } catch (e) {
      toast(`Öffnen fehlgeschlagen: ${errMsg(e)}`, 'err');
    }
  }, [openFromBytes, toast]);

  const saveDocument = useCallback(
    async (forceDialog = false): Promise<boolean> => {
      try {
        refreshDocumentDecor();
        const content = buildContent();
        let data = serializeNeroText(content);
        const pw = encryptPasswordRef.current;
        if (pw) data = await encryptBytes(data, pw);
        const suggested = forceDialog
          ? `${sanitizeFileName(content.title, 'Dokument')}.nerotext`
          : fileNameRef.current || `${sanitizeFileName(content.title, 'Dokument')}.nerotext`;
        const saved = await host.saveFile({
          name: suggested,
          extensions: ['nerotext'],
          mime: MIME_BY_EXT.nerotext,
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
        toast(`Gespeichert: ${saved.name}${saved.path ? ` (${saved.path})` : ''}${pw ? ' – verschlüsselt' : ''}`);
        return true;
      } catch (e) {
        toast(`Speichern fehlgeschlagen: ${errMsg(e)}`, 'err');
        return false;
      }
    },
    [buildContent, refreshDocumentDecor, toast],
  );

  const refreshToc = useCallback((): boolean => {
    const el = editorRef.current?.getEl();
    if (!el) return false;
    const toc = el.querySelector<HTMLElement>('[data-nero-toc]');
    const indexes = Array.from(el.querySelectorAll<HTMLElement>('[data-caption-index]'));
    if (!toc && !indexes.length) return false;
    const content = buildContent();
    const p = paginateDocument({ ...content, html: el.innerHTML });
    if (toc) {
      toc.innerHTML = buildTocHtml(headingPagesFromPages(p));
      toc.setAttribute('contenteditable', 'false');
      toc.classList.add('nero-toc');
    }
    if (indexes.length) {
      const captions = captionPagesFromPages(p);
      for (const idx of indexes) {
        const kind = idx.getAttribute('data-caption-index') === 'table' ? 'table' : 'figure';
        idx.innerHTML = buildCaptionIndexInner(kind, captions);
      }
    }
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
      refreshDocumentDecor();
      refreshToc();
      const content = buildContent();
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
  }, [buildContent, refreshDocumentDecor, refreshToc, toast]);

  const exportPdf = useCallback(async () => {
    try {
      refreshDocumentDecor();
      refreshToc();
      const content = buildContent();
      const p = paginateLayout(content);
      setPages(p);
      const html = buildPrintHtml(content, p);
      const saved = await host.savePdf({ html, name: `${sanitizeFileName(content.title, 'Dokument')}.pdf` });
      if (saved.cancelled) return;
      toast(`PDF gespeichert: ${saved.name}${saved.path ? ` (${saved.path})` : ''}`);
    } catch (e) {
      toast(`PDF-Export fehlgeschlagen: ${errMsg(e)}`, 'err');
    }
  }, [buildContent, refreshDocumentDecor, refreshToc, toast]);

  const exportFormat = useCallback(
    async (fmt: 'odt' | 'rtf' | 'html' | 'txt' | 'md') => {
      try {
        refreshDocumentDecor();
        refreshToc();
        const content = buildContent();
        const base = sanitizeFileName(content.title, 'Dokument');
        const table: Record<string, { ext: string; data: Uint8Array; mime: string }> = {
          odt: { ext: 'odt', data: exportOdt(content), mime: MIME_BY_EXT.odt },
          rtf: { ext: 'rtf', data: exportRtf(content), mime: MIME_BY_EXT.rtf },
          html: { ext: 'html', data: exportHtml(content), mime: MIME_BY_EXT.html },
          txt: { ext: 'txt', data: exportTxt(content), mime: MIME_BY_EXT.txt },
          md: { ext: 'md', data: exportMarkdown(content), mime: MIME_BY_EXT.md },
        };
        const entry = table[fmt];
        const saved = await host.saveFile({
          name: `${base}.${entry.ext}`,
          extensions: [entry.ext],
          mime: entry.mime,
          data: entry.data,
          subdir: 'NeroText',
        });
        if (saved.cancelled) return;
        toast(`${entry.ext.toUpperCase()} exportiert: ${saved.name}${saved.path ? ` (${saved.path})` : ''}`);
      } catch (e) {
        toast(`Export fehlgeschlagen: ${errMsg(e)}`, 'err');
      }
    },
    [buildContent, refreshDocumentDecor, refreshToc, toast],
  );

  const switchToPreview = useCallback(() => {
    refreshDocumentDecor();
    refreshToc();
    const content = buildContent();
    setPages(paginateLayout(content));
    setView('preview');
  }, [buildContent, refreshDocumentDecor, refreshToc]);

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
      // Verschlüsselte Dokumente werden nicht automatisch gespeichert, damit kein ungeschützter Zwischenstand entsteht.
      if (encryptPasswordRef.current) return;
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
      if (!guardEdit()) return;
      editorRef.current?.exec(cmd);
      if (cmd === 'undo' || cmd === 'redo') {
        setDirty(true);
        updateStats();
        refreshChanges();
      }
    },
    [guardEdit, refreshChanges, updateStats],
  );

  const onBlockStyle = useCallback(
    (value: string) => {
      if (!guardEdit()) return;
      editorRef.current?.exec('formatBlock', value);
      setToolbarState((s) => ({ ...s, block: value }));
    },
    [guardEdit],
  );

  const onFontFamily = useCallback(
    (value: string) => {
      if (!value || !guardEdit()) return;
      setFontFamily(value);
      editorRef.current?.exec('fontName', value);
    },
    [guardEdit],
  );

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
      if (!guardEdit()) return;
      setColor(value);
      editorRef.current?.exec('foreColor', value);
    },
    [guardEdit],
  );

  const insertTable = useCallback(
    (rows: number, cols: number) => {
      if (!guardEdit()) return;
      editorRef.current?.insertHtml(createTableHtml(rows, cols));
      setDialog(null);
      editorRef.current?.focus();
      handleChange();
    },
    [guardEdit, handleChange],
  );

  const insertImage = useCallback(async () => {
    if (!guardEdit()) return;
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
  }, [guardEdit, handleChange, toast]);

  /* ----------------------------- Kommentare ----------------------------- */

  const openCommentDialog = useCallback(() => {
    if (!guardEdit()) return;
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
  }, [guardEdit, toast]);

  const saveComment = useCallback(
    (author: string, text: string) => {
      if (!guardEdit()) return;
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
    [commentQuote, guardEdit, refreshChanges, settings.userName, toast],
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
    if (!guardEdit()) return;
    setTrackChanges((prev) => {
      const next = !prev;
      toast(next ? 'Änderungsverfolgung eingeschaltet: Einfügungen und Löschungen werden markiert.' : 'Änderungsverfolgung ausgeschaltet.');
      if (next) setSidePanel('changes');
      return next;
    });
  }, [guardEdit, toast]);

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
      docPatch: Partial<DocumentContent>,
    ) => {
      try {
        if (!docPatch.sections && !docPatch.page && !docPatch.title && !docPatch.watermark && !docPatch.background && !docPatch.pageBorder) {
          // Nur globale Einstellungen geändert
        }
        const nextSettings = await updateSettings(globalPatch);
        applyTheme(nextSettings);
        setSettings(nextSettings);
        const merged = normalizeDocument({ ...buildContent(), ...docPatch });
        const nextMeta = metaFromDoc(merged);
        metaRef.current = nextMeta;
        setMeta(nextMeta);
        setDirty(true);
        setDialog(null);
        toast('Einstellungen übernommen');
      } catch (e) {
        toast(`Einstellungen konnten nicht gespeichert werden: ${errMsg(e)}`, 'err');
      }
    },
    [buildContent, toast],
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
        const restoreBytes = (bytes: Uint8Array, pw: string | null) => {
          const c = deserializeNeroText(bytes);
          docIdRef.current = docId;
          loadContent(c, {
            name: /\.nerotext$/i.test(aut.name) ? aut.name : `${sanitizeFileName(aut.name)}.nerotext`,
            keepDocId: true,
          });
          encryptPasswordRef.current = pw;
          setEncryptPassword(pw);
          setDirty(true);
          setDialog(null);
          toast(`Wiederhergestellt: ${aut.name}`);
        };
        if (isEncryptedBytes(aut.data)) {
          setUnlock({
            title: 'Autosave entsperren',
            hint: `Der automatisch gespeicherte Stand „${aut.name}“ ist verschlüsselt.`,
            action: async (password) => {
              const plain = await decryptBytes(aut.data, password);
              restoreBytes(plain, password);
            },
          });
          return;
        }
        restoreBytes(aut.data, null);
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

  /* ----------------------------- Funktionen 2.0 ----------------------------- */

  const updateSources = useCallback(
    (sources: StorySource[], style: CitationStyle) => {
      patchMeta({ sources, citationStyle: style });
      setDirty(true);
    },
    [patchMeta],
  );

  const insertSectionBreak = useCallback(() => {
    if (!guardEdit()) return;
    editorRef.current?.insertHtml('<div class="nero-section-break" data-section-break="1" contenteditable="false"></div><p><br></p>');
    const el = editorRef.current?.getEl();
    const breaks = countSectionBreaks(el?.innerHTML || '');
    const cur = metaRef.current;
    const specs = [sectionZero(cur), ...cur.sections];
    while (specs.length < breaks + 1) {
      const last = specs[specs.length - 1];
      specs.push(normalizeSectionSpec({ ...last, page: structuredClone(last.page) }));
    }
    patchMeta({ sections: specs.slice(1) });
    setMenu(null);
    handleChange();
    toast('Abschnittswechsel eingefügt. Layout unter Einstellungen → Seite, Abschnitte & Spalten anpassen.');
  }, [guardEdit, handleChange, patchMeta, toast]);

  const insertFootnoteAction = useCallback(
    (kind: 'foot' | 'end', text: string) => {
      if (!guardEdit()) return;
      const f = createFootnote(kind, text);
      patchMeta({ footnotes: [...metaRef.current.footnotes, f] });
      editorRef.current?.insertHtml(buildFootnoteMarker(f.id, kind));
      const el = editorRef.current?.getEl();
      if (el) renumberFootnotesInDom(el);
      setDialog(null);
      handleChange();
      toast(kind === 'foot' ? 'Fußnote eingefügt.' : 'Endnote eingefügt.');
    },
    [guardEdit, handleChange, patchMeta, toast],
  );

  const insertCaptionAction = useCallback(
    (kind: 'figure' | 'table', text: string) => {
      if (!guardEdit()) return;
      editorRef.current?.insertHtml(`${buildCaptionHtml(kind, text)}<p><br></p>`);
      const el = editorRef.current?.getEl();
      if (el) renumberCaptionsInDom(el);
      setDialog(null);
      handleChange();
      toast('Beschriftung eingefügt.');
    },
    [guardEdit, handleChange, toast],
  );

  const openLinkDialog = useCallback(() => {
    if (!guardEdit()) return;
    const sel = window.getSelection();
    const el = editorRef.current?.getEl();
    const text = sel && el && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).commonAncestorContainer) ? sel.toString().trim() : '';
    setSelectedText(text.slice(0, 200));
    setDialog('link');
  }, [guardEdit]);

  const insertLinkAction = useCallback(
    (text: string, url: string): string | null => {
      if (!guardEdit()) return null;
      const html = buildHyperlinkHtml(text, url);
      if (!html) return 'Bitte eine gültige Adresse angeben (https://…, mailto:… oder #).';
      editorRef.current?.insertHtml(html);
      setDialog(null);
      handleChange();
      return null;
    },
    [guardEdit, handleChange],
  );

  const insertCitationAction = useCallback(
    (source: StorySource, locator: string) => {
      if (!guardEdit()) return;
      editorRef.current?.insertHtml(`${buildCitationHtml(source, metaRef.current.citationStyle, locator || undefined)}&nbsp;`);
      handleChange();
      toast('Zitat eingefügt.');
    },
    [guardEdit, handleChange, toast],
  );

  const insertBibliographyAction = useCallback(() => {
    if (!guardEdit()) return;
    const cur = metaRef.current;
    if (!cur.sources.length) {
      toast('Bitte zuerst eine Quelle anlegen.', 'warn');
      return;
    }
    editorRef.current?.insertHtml(buildBibliographyHtml(cur.sources, cur.citationStyle));
    setDialog(null);
    handleChange();
    toast('Literaturverzeichnis eingefügt.');
  }, [guardEdit, handleChange, toast]);

  const insertCaptionIndexAction = useCallback(
    (kind: 'figure' | 'table') => {
      if (!guardEdit()) return;
      editorRef.current?.insertHtml(buildCaptionIndexHtml(kind, []));
      setMenu(null);
      refreshToc();
      handleChange();
      toast('Verzeichnis eingefügt. Seitenzahlen werden beim Öffnen der Vorschau bzw. beim Export aktualisiert.');
    },
    [guardEdit, handleChange, refreshToc, toast],
  );

  const openReadability = useCallback(() => {
    setReadability(analyzeHtml(editorRef.current?.getHtml() || '', 'de'));
    setMenu(null);
    setDialog('stats');
  }, []);

  const recheckReadability = useCallback(() => {
    setReadability(analyzeHtml(editorRef.current?.getHtml() || '', 'de'));
  }, []);

  const openAccessibility = useCallback(() => {
    setA11yIssues(checkAccessibility(editorRef.current?.getHtml() || ''));
    setMenu(null);
    setDialog('accessibility');
  }, []);

  const recheckAccessibility = useCallback(() => {
    setA11yIssues(checkAccessibility(editorRef.current?.getHtml() || ''));
  }, []);

  const speechSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const toggleSpeech = useCallback(() => {
    if (!speechSupported) {
      toast('Die Vorlesefunktion wird auf diesem Gerät nicht unterstützt.', 'warn');
      return;
    }
    const synth = window.speechSynthesis;
    if (speaking) {
      synth.cancel();
      setSpeaking(false);
      toast('Vorlesen beendet.');
      return;
    }
    const text = plainTextFromHtml(editorRef.current?.getHtml() || '').trim();
    if (!text) {
      toast('Kein Text zum Vorlesen vorhanden.', 'warn');
      return;
    }
    try {
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(text.slice(0, 60000));
      utterance.lang = 'de-DE';
      utterance.rate = 1;
      utterance.onend = () => setSpeaking(false);
      utterance.onerror = () => setSpeaking(false);
      synth.speak(utterance);
      setSpeaking(true);
      setMenu(null);
      toast('Vorlesen gestartet. Erneut klicken zum Stoppen.');
    } catch (e) {
      toast(`Vorlesen fehlgeschlagen: ${errMsg(e)}`, 'err');
    }
  }, [speaking, speechSupported, toast]);

  const readSecondDocument = useCallback(async (): Promise<{ name: string; doc: DocumentContent } | null> => {
    const file: OpenedFile | null = await host.openFile({ extensions: ['nerotext', 'docx', 'odt', 'rtf', 'html', 'htm', 'txt', 'md'] });
    if (!file) return null;
    if (isEncryptedBytes(file.data)) {
      throw new Error('Die gewählte Datei ist verschlüsselt. Bitte zuerst normal öffnen, entsperren und speichern.');
    }
    return { name: file.name, doc: decodeDocument(file.name, file.data) };
  }, []);

  const runCompare = useCallback(async (): Promise<string> => {
    const second = await readSecondDocument();
    if (!second) return 'Keine Datei gewählt.';
    if (!guardEdit()) return 'Das Dokument ist schreibgeschützt.';
    const current = buildContent();
    const cmp = compareHtml(current.html, second.doc.html);
    const known = new Set(current.footnotes.map((f) => f.id));
    const footnotes = [...current.footnotes, ...second.doc.footnotes.filter((f) => !known.has(f.id))];
    loadContent(
      { ...current, title: current.title, html: cmp.html, footnotes },
      { name: fileNameRef.current, path: filePath, keepDocId: true },
    );
    setDirty(true);
    refreshChanges();
    setSidePanel('changes');
    setDialog(null);
    toast('Vergleich erstellt: Änderungen können im Bereich „Änderungen“ angenommen oder abgelehnt werden.');
    return `Vergleich mit „${second.name}“ erstellt: ${cmp.inserted} eingefügte und ${cmp.deleted} gelöschte Wörter in ${cmp.changedParagraphs} geänderten Absätzen.`;
  }, [buildContent, filePath, guardEdit, loadContent, readSecondDocument, refreshChanges, toast]);

  const runMerge = useCallback(async (): Promise<string> => {
    const second = await readSecondDocument();
    if (!second) return 'Keine Datei gewählt.';
    if (!guardEdit()) return 'Das Dokument ist schreibgeschützt.';
    const current = buildContent();
    const known = new Set(current.footnotes.map((f) => f.id));
    const footnotes = [...current.footnotes, ...second.doc.footnotes.filter((f) => !known.has(f.id))];
    loadContent(
      { ...current, html: mergeDocuments(current.html, second.doc.html), footnotes },
      { name: fileNameRef.current, path: filePath, keepDocId: true },
    );
    setDirty(true);
    setDialog(null);
    toast(`„${second.name}“ wurde angehängt.`);
    return `„${second.name}“ wurde an das Dokument angehängt (${second.doc.title}).`;
  }, [buildContent, filePath, guardEdit, loadContent, readSecondDocument, toast]);

  const applyMergedThis = useCallback(
    (html: string) => {
      if (!guardEdit()) return;
      const current = buildContent();
      loadContent({ ...current, html }, { name: fileNameRef.current, path: filePath, keepDocId: true });
      setDirty(true);
      toast('Dokument für den gewählten Empfänger personalisiert.');
    },
    [buildContent, filePath, guardEdit, loadContent, toast],
  );

  const applyMergedAll = useCallback(
    (html: string) => {
      if (!guardEdit()) return;
      const current = buildContent();
      loadContent({ ...current, html }, { name: fileNameRef.current, path: filePath, keepDocId: true });
      setDirty(true);
      toast('Alle Empfänger in ein Gesamtdokument zusammengeführt.');
    },
    [buildContent, filePath, guardEdit, loadContent, toast],
  );

  const pickMergeList = useCallback(async () => {
    const file = await host.openFile({ extensions: ['csv', 'json', 'txt'] });
    if (!file) return null;
    return { name: file.name, data: file.data };
  }, []);

  const applyStyleById = useCallback(
    (id: string) => {
      if (!guardEdit()) return;
      const el = editorRef.current?.getEl();
      if (!el) return;
      const blocks = selectedBlocks(el);
      if (!blocks.length) {
        toast('Bitte zuerst einen Absatz markieren.', 'warn');
        return;
      }
      const resolved = resolveStyleDef(id, metaRef.current.customStyles);
      if (!resolved) {
        toast('Formatvorlage nicht gefunden.', 'err');
        return;
      }
      if (resolved.tag !== 'p') {
        editorRef.current?.exec('formatBlock', resolved.tag);
      } else if (/^(H[1-6]|BLOCKQUOTE|PRE)$/.test(blocks[0].tagName)) {
        editorRef.current?.exec('formatBlock', 'p');
      }
      const after = selectedBlocks(el);
      for (const b of after.length ? after : blocks) {
        clearStylePropsFromElement(b);
        applyStylePropsToElement(b, resolved.props);
      }
      handleChange();
      setDialog(null);
      toast('Formatvorlage angewendet.');
    },
    [guardEdit, handleChange, toast],
  );

  const createStyleAction = useCallback(
    (name: string, baseId: string, props: StyleProps) => {
      try {
        const base = resolveStyleDef(baseId, metaRef.current.customStyles);
        const merged: StyleProps = { ...(base?.props ?? {}), ...props };
        const style = createCustomStyle(name, merged, baseId === 'normal' ? undefined : baseId);
        patchMeta({ customStyles: [...metaRef.current.customStyles, style] });
        setDirty(true);
        toast(`Formatvorlage „${style.name}“ gespeichert.`);
      } catch (e) {
        toast(errMsg(e), 'err');
      }
    },
    [patchMeta, toast],
  );

  const deleteStyleAction = useCallback(
    (id: string) => {
      patchMeta({ customStyles: metaRef.current.customStyles.filter((s) => s.id !== id) });
      setDirty(true);
      toast('Formatvorlage gelöscht.');
    },
    [patchMeta, toast],
  );

  const getCurrentStyleProps = useCallback((): StyleProps => {
    const el = editorRef.current?.getEl();
    if (!el) return {};
    const block = selectedBlocks(el)[0];
    if (!block) {
      toast('Kein Absatz an der Schreibmarke gefunden – es werden leere Eigenschaften übernommen.', 'warn');
      return {};
    }
    return captureStyleFromElement(block);
  }, [toast]);

  const applyProtection = useCallback(
    async (opts: ProtectOptions) => {
      try {
        let protection = metaRef.current.protection;
        if (opts.readOnly) {
          let unlockHash = opts.removeUnlock ? undefined : protection.unlockHash;
          if (opts.unlockPassword) unlockHash = await hashPassword(opts.unlockPassword);
          protection = { readOnly: true, ...(unlockHash ? { unlockHash } : {}) };
        } else {
          protection = { readOnly: false };
        }
        let pw = encryptPasswordRef.current;
        if (opts.removeEncryption) pw = null;
        else if (opts.encrypt && opts.password) pw = opts.password;
        encryptPasswordRef.current = pw;
        setEncryptPassword(pw);
        patchMeta({ protection });
        setDirty(true);
        setDialog(null);
        toast(
          pw
            ? 'Schutz übernommen. Speichern Sie das Dokument, um es verschlüsselt abzulegen; Autosave ist für verschlüsselte Dokumente aus.'
            : 'Schutz übernommen. Speichern Sie das Dokument, um die Einstellung zu übernehmen.',
        );
      } catch (e) {
        toast(`Schutz konnte nicht gesetzt werden: ${errMsg(e)}`, 'err');
      }
    },
    [patchMeta, toast],
  );

  const requestUnlockReadOnly = useCallback(() => {
    const prot = metaRef.current.protection;
    if (!prot.readOnly) return;
    const unlockNow = () => {
      patchMeta({ protection: { readOnly: false } });
      setDirty(true);
      toast('Bearbeitung entsperrt.');
    };
    if (!prot.unlockHash) {
      unlockNow();
      return;
    }
    setUnlock({
      title: 'Schreibschutz entsperren',
      hint: 'Bitte das Entsperr-Passwort eingeben.',
      action: async (password) => {
        if (!(await verifyPassword(password, prot.unlockHash))) throw new Error('Falsches Passwort.');
        unlockNow();
      },
    });
  }, [patchMeta, toast]);

  const handleUnlock = useCallback(
    async (password: string) => {
      const state = unlock;
      if (!state) return;
      setUnlock({ ...state, busy: true, error: undefined });
      try {
        await state.action(password);
        setUnlock(null);
      } catch (e) {
        setUnlock({ ...state, busy: false, error: errMsg(e) });
      }
    },
    [unlock],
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

  const footnoteAnalysis = useMemo(
    () => analyzeFootnotes(pages.map((p) => p.blocks), meta.footnotes),
    [pages, meta.footnotes],
  );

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
        onInsertTable={() => {
          if (!guardEdit()) return;
          setDialog('table');
        }}
        onInsertImage={() => void insertImage()}
        onInsertHr={() => {
          if (!guardEdit()) return;
          editorRef.current?.insertHtml('<hr>');
          handleChange();
        }}
        onInsertPageBreak={() => {
          if (!guardEdit()) return;
          editorRef.current?.insertHtml('<div class="nero-page-break" contenteditable="false"></div><p><br></p>');
          handleChange();
        }}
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
        onOpenAppearance={() => setAppearanceOpen(true)}
      />

      {/* Zweite Leiste: Datei, Ansicht, Export */}
      <div className="nero-viewbar">
        <div className="nero-title-edit">
          <FileText size={14} className="n-muted" />
          <input
            className="nero-title-input"
            value={meta.title}
            aria-label="Dokumenttitel"
            disabled={meta.protection.readOnly}
            onChange={(e) => {
              if (!guardEdit()) return;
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

      {meta.protection.readOnly && <ReadOnlyBanner onUnlock={requestUnlockReadOnly} />}

      {/* Dritte Leiste: Einfügen, Extras, Schutz, weitere Exportformate */}
      <div className="nero-extrabar" role="toolbar" aria-label="Einfügen und Extras">
        <div className="nero-menu-wrap">
          <button
            type="button"
            className={`n-btn sm${menu === 'insert' ? ' active' : ''}`}
            onClick={() => setMenu((m) => (m === 'insert' ? null : 'insert'))}
            aria-haspopup="menu"
            aria-expanded={menu === 'insert'}
          >
            <Plus size={13} /> Einfügen ▾
          </button>
          {menu === 'insert' && (
            <div className="nero-menu" role="menu">
              <button type="button" role="menuitem" onClick={() => { setMenu(null); setDialog('footnote'); }}>Fuß- oder Endnote …</button>
              <button type="button" role="menuitem" onClick={() => { setMenu(null); setDialog('caption'); }}>Beschriftung (Abbildung/Tabelle) …</button>
              <button type="button" role="menuitem" onClick={() => { setMenu(null); openLinkDialog(); }}>Hyperlink …</button>
              <div className="nero-menu-sep" />
              <button type="button" role="menuitem" onClick={() => { setMenu(null); insertSectionBreak(); }}>Abschnittswechsel</button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  if (!guardEdit()) return;
                  editorRef.current?.insertHtml('<div class="nero-page-break" contenteditable="false"></div><p><br></p>');
                  handleChange();
                }}
              >
                Seitenumbruch
              </button>
              <div className="nero-menu-sep" />
              <button type="button" role="menuitem" onClick={() => insertCaptionIndexAction('figure')}>Abbildungsverzeichnis einfügen</button>
              <button type="button" role="menuitem" onClick={() => insertCaptionIndexAction('table')}>Tabellenverzeichnis einfügen</button>
              <button type="button" role="menuitem" onClick={() => { setMenu(null); insertOrUpdateToc(); }}>Inhaltsverzeichnis einfügen/aktualisieren</button>
            </div>
          )}
        </div>

        <div className="nero-menu-wrap">
          <button
            type="button"
            className={`n-btn sm${menu === 'extras' ? ' active' : ''}`}
            onClick={() => setMenu((m) => (m === 'extras' ? null : 'extras'))}
            aria-haspopup="menu"
            aria-expanded={menu === 'extras'}
          >
            Extras ▾
          </button>
          {menu === 'extras' && (
            <div className="nero-menu" role="menu">
              <button type="button" role="menuitem" onClick={() => { setMenu(null); setDialog('styles'); }}>Formatvorlagen …</button>
              <button type="button" role="menuitem" onClick={() => { setMenu(null); setDialog('templates'); }}>Neues Dokument aus Vorlage …</button>
              <div className="nero-menu-sep" />
              <button type="button" role="menuitem" onClick={() => { setMenu(null); setDialog('sources'); }}>Quellen &amp; Zitate …</button>
              <button type="button" role="menuitem" onClick={() => { setMenu(null); setDialog('mailmerge'); }}>Serienbrief …</button>
              <div className="nero-menu-sep" />
              <button type="button" role="menuitem" onClick={() => { setMenu(null); setDialog('compare'); }}>Dokumente vergleichen / zusammenführen …</button>
              <button type="button" role="menuitem" onClick={openReadability}>Statistik &amp; Lesbarkeit …</button>
              <button type="button" role="menuitem" onClick={openAccessibility}>Barrierefreiheit prüfen …</button>
              <button type="button" role="menuitem" onClick={toggleSpeech} disabled={!speechSupported}>
                {speaking ? 'Vorlesen stoppen' : speechSupported ? 'Vorlesen starten' : 'Vorlesen (auf diesem Gerät nicht verfügbar)'}
              </button>
              <div className="nero-menu-sep" />
              <button type="button" role="menuitem" onClick={() => { setMenu(null); setDialog('protect'); }}>Dokumentenschutz …</button>
              <button type="button" role="menuitem" onClick={() => { setMenu(null); setDialog('settings'); }}>Seite, Abschnitte &amp; Design …</button>
            </div>
          )}
        </div>

        <span className="n-sep" />
        <button type="button" className="n-btn sm ghost" onClick={() => setDialog('templates')} title="Neues Dokument aus Vorlage">
          Vorlage
        </button>
        <button type="button" className="n-btn sm ghost" onClick={() => setDialog('styles')} title="Formatvorlagen verwalten">
          Formatvorlagen
        </button>
        <button type="button" className="n-btn sm ghost" onClick={() => setDialog('protect')} title="Verschlüsselung und Schreibschutz">
          Schutz
        </button>
        {speechSupported && (
          <button type="button" className={`n-btn sm ghost${speaking ? ' active' : ''}`} onClick={toggleSpeech} title="Dokument vorlesen">
            {speaking ? 'Vorlesen stoppen' : 'Vorlesen'}
          </button>
        )}
        <span className="n-grow" />
        <select
          className="n-select sm nero-export-select"
          aria-label="Weiteres Exportformat"
          value=""
          onChange={(e) => {
            const v = e.target.value;
            e.currentTarget.value = '';
            if (v) void exportFormat(v as 'odt' | 'rtf' | 'html' | 'txt' | 'md');
          }}
        >
          <option value="">Weiterer Export …</option>
          <option value="odt">ODT (OpenDocument)</option>
          <option value="rtf">RTF (Rich Text)</option>
          <option value="html">HTML</option>
          <option value="txt">TXT (Nur Text)</option>
          <option value="md">Markdown</option>
        </select>
      </div>

      <div className="n-main" onClick={() => menu && setMenu(null)}>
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
                  background: meta.background || '#ffffff',
                  position: 'relative',
                  overflow: 'hidden',
                }}
              >
                {meta.watermark.text.trim() && (
                  <div
                    className="nero-watermark"
                    aria-hidden="true"
                    style={{ opacity: meta.watermark.opacity, color: meta.watermark.color }}
                  >
                    {meta.watermark.text}
                  </div>
                )}
                {meta.pageBorder.style !== 'none' && (
                  <div className="nero-page-border" aria-hidden="true" style={{ border: borderPreviewCss(meta.pageBorder) }} />
                )}
                <div style={{ position: 'relative', zIndex: 1 }}>
                  <Editor
                    ref={editorRef}
                    trackChanges={trackChanges}
                    readOnly={meta.protection.readOnly}
                    onChange={handleChange}
                    onSelection={handleSelection}
                  />
                </div>
              </div>
              <div className="nero-paper-hint n-small n-muted">
                {meta.page.format} · {meta.page.orientation === 'landscape' ? 'Querformat' : 'Hochformat'} ·{' '}
                {meta.columns > 1 ? `${meta.columns} Spalten (Vorschau/PDF)` : '1 Spalte'} · {meta.sections.length + 1} Abschnitt(e) ·{' '}
                automatische Speicherung nach {settings.autosaveSeconds} s
                {encryptPassword ? ' · verschlüsselt (kein Autosave)' : ''}
              </div>
            </div>
          ) : (
            <div className="nero-preview-scroll">
              <div className="nero-preview-inner" style={{ zoom: `${zoom}%` }}>
                {pages.map((page, i) => {
                  const sec = page.section;
                  const size = pageSizePx(sec.page);
                  const m = sec.page.marginMm;
                  const headerText = effectiveHeader(sec, page.indexInSection);
                  const pageFootnotes = footnoteAnalysis.pageFootnotes[i] ?? [];
                  const isLast = i === pages.length - 1;
                  return (
                    <div
                      key={i}
                      className="nero-page"
                      style={{
                        width: size.w,
                        height: size.h,
                        padding: `${mmToPx(m.top)}px ${mmToPx(m.right)}px ${mmToPx(m.bottom)}px ${mmToPx(m.left)}px`,
                        background: meta.background || '#ffffff',
                        position: 'relative',
                      }}
                    >
                      {meta.watermark.text.trim() && (
                        <div
                          className="nero-watermark"
                          aria-hidden="true"
                          style={{ opacity: meta.watermark.opacity, color: meta.watermark.color }}
                        >
                          {meta.watermark.text}
                        </div>
                      )}
                      {meta.pageBorder.style !== 'none' && (
                        <div className="nero-page-border" aria-hidden="true" style={{ border: borderPreviewCss(meta.pageBorder) }} />
                      )}
                      {headerText.trim() && <div className="nero-page-header">{formatParagraphText(headerText)}</div>}
                      <div className={`nero-page-body nero-paper-content nero-page-cols-${page.columns.length}`}>
                        {page.columns.map((col, ci) => (
                          <div
                            key={ci}
                            className="nero-page-col"
                            // Inhalt stammt aus dem eigenen Editor und wurde dort erzeugt/bearbeitet.
                            dangerouslySetInnerHTML={{
                              __html: col.map((b) => applyFootnoteNumbers(b, footnoteAnalysis.markers)).join(''),
                            }}
                          />
                        ))}
                      </div>
                      {pageFootnotes.length > 0 && (
                        <div className="nero-page-footnotes">
                          {pageFootnotes.map((f) => (
                            <div key={f.id} className="fn-item">
                              <span className="fn-num">{f.num}</span>
                              {f.text}
                            </div>
                          ))}
                        </div>
                      )}
                      {isLast && footnoteAnalysis.endnotes.length > 0 && (
                        <div className="nero-endnotes">
                          <div className="nero-toc-title">Endnoten</div>
                          {footnoteAnalysis.endnotes.map((f) => (
                            <div key={f.id} className="en-item">
                              <span className="fn-num">{f.num}</span> {f.text}
                            </div>
                          ))}
                        </div>
                      )}
                      {(sec.footer.trim() || sec.showPageNumbers) && (
                        <div className="nero-page-footer">
                          {sec.footer.trim() && <span className="ftr-text">{formatParagraphText(sec.footer)}</span>}
                          {sec.showPageNumbers && (
                            <span className="ftr-pages">
                              Seite {i + 1} von {pages.length}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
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
        <span className="hide-narrow">
          {meta.sections.length + 1} Abschnitt(e) · {meta.sources.length} Quelle(n) · {meta.footnotes.length} Note(n)
        </span>
        {meta.protection.readOnly && <span className="n-badge warn">Schreibgeschützt</span>}
        {encryptPassword && <span className="n-badge ok">Verschlüsselt</span>}
        {speaking && <span className="n-badge ok">Vorlesen aktiv</span>}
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
      <AppearanceDialog open={appearanceOpen} onClose={() => setAppearanceOpen(false)} />
      {dialog === 'settings' && (
        <DocumentSettingsDialog
          settings={settings}
          doc={normalizeDocument(buildContent())}
          onSave={(g, d) => void saveSettings(g, d)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'footnote' && <FootnoteDialog onInsert={insertFootnoteAction} onClose={() => setDialog(null)} />}
      {dialog === 'caption' && <CaptionDialog onInsert={insertCaptionAction} onClose={() => setDialog(null)} />}
      {dialog === 'link' && (
        <LinkDialog selectedText={selectedText} onInsert={insertLinkAction} onClose={() => setDialog(null)} />
      )}
      {dialog === 'sources' && (
        <SourcesDialog
          sources={meta.sources}
          style={meta.citationStyle}
          onChange={updateSources}
          onInsertCitation={insertCitationAction}
          onInsertBibliography={insertBibliographyAction}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'compare' && <CompareDialog onCompare={runCompare} onMerge={runMerge} onClose={() => setDialog(null)} />}
      {dialog === 'stats' && readability && (
        <StatsDialog stats={readability} onRecheck={recheckReadability} onClose={() => setDialog(null)} />
      )}
      {dialog === 'accessibility' && (
        <AccessibilityDialog issues={a11yIssues} onRecheck={recheckAccessibility} onClose={() => setDialog(null)} />
      )}
      {dialog === 'mailmerge' && (
        <MailMergeDialog
          currentHtml={normalizeDocument(buildContent()).html}
          onPickList={pickMergeList}
          onApplyThis={applyMergedThis}
          onApplyAll={applyMergedAll}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'protect' && (
        <ProtectDialog
          protection={meta.protection}
          encrypted={!!encryptPassword}
          onApply={(opts) => void applyProtection(opts)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'templates' && <TemplatesDialog onPick={newFromTemplate} onClose={() => setDialog(null)} />}
      {dialog === 'styles' && (
        <StylesDialog
          customStyles={meta.customStyles}
          onApplyStyle={applyStyleById}
          onCreateStyle={createStyleAction}
          onDeleteStyle={deleteStyleAction}
          getCurrentProps={getCurrentStyleProps}
          onClose={() => setDialog(null)}
        />
      )}
      {unlock && (
        <UnlockDialog
          title={unlock.title}
          hint={unlock.hint}
          error={unlock.error}
          busy={unlock.busy}
          onUnlock={(pw) => void handleUnlock(pw)}
          onCancel={() => setUnlock(null)}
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
