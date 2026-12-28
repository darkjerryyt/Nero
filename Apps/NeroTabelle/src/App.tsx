import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  BarChart3,
  Bold,
  Check,
  ChevronDown,
  Download,
  FilePlus,
  FileSpreadsheet,
  FileText,
  Filter,
  FolderOpen,
  Italic,
  Moon,
  Palette,
  Plus,
  Printer,
  Redo2,
  Save,
  Settings,
  Sun,
  Table,
  Trash2,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import {
  AppearanceDialog,
  applyTheme,
  CHART_TYPES,
  chartToSvg,
  clearAutosave,
  decryptBytes,
  encryptBytes,
  getSettings,
  host,
  isEncryptedBytes,
  initPlatform,
  listAutosaves,
  loadRecent,
  makeChartSpec,
  readAutosave,
  recordRecent,
  sanitizeFileName,
  svgToDataUrl,
  textToBytes,
  uid,
  updateSettings,
  writeAutosave,
  type ChartSpec,
  type ChartType,
  type NeroSettings,
} from '@nero/platform';
import Grid, { type EditingState } from './components/Grid';
import { Modal } from './components/Modal';
import { cellRef, colRowFromRef, colToLetters, parseRangeBounds, rangeText } from './core/address';
import { createContext, evalCell, spillOriginAt } from './core/engine';
import {
  buildChartSpec,
  exportOds,
  exportXlsx,
  loadWorkbookFromBytes,
  serializeWorkbook,
  svgToPngBytes,
  workbookToCsv,
  workbookToPrintHtml,
} from './core/io';
import { autofillRange, cleanRange, detectFlashFill, goalSeek, type CleanOp } from './core/analysis';
import {
  NamesDialog,
  FreezeDialog,
  GoalSeekDialog,
  ScenarioDialog,
  ForecastDialog,
  AnalysisDialog,
  CleanDialog,
  FlashFillDialog,
  AutofillDialog,
  FunctionAssistantDialog,
  PasswordDialog,
  SheetOptionsDialog,
} from './components/ToolsDialogs';
import { addPivotSheet, computePivot, pivotFieldsFromRange, type PivotAgg } from './core/pivot';
import type { Cell, CellStyle, FilterState, NumFmt, SheetChart, Workbook } from './types';
import { formatValueWithStyle } from './core/values';
import {
  activeSheet,
  addConditionalRule,
  addSheet,
  addValidationRule,
  applyFilter,
  applyScenario,
  boundsOfSelection,
  clearFilter,
  cloneWorkbook,
  computeConditionalStyles,
  createWorkbook,
  deleteCols,
  deleteRows,
  deleteScenario,
  deleteSheet,
  duplicateSheet,
  findMergeAt,
  insertCols,
  insertRows,
  isCellLocked,
  mergeSelection,
  moveSheet,
  removeNamedRange,
  renameSheet,
  saveScenario,
  setCellInput,
  setStyleInRange,
  sheetBounds,
  sortRangeValues,
  unmergeSelection,
  upsertNamedRange,
  PROTECTED_SHEET_ERROR,
  type SetCellResult,
} from './core/workbook';
import './styles.css';

type DialogState =
  | {
      type: 'chart';
      chartId?: string;
      range: string;
      chartType: ChartType;
      title: string;
      firstRowHeader: boolean;
      firstColLabels: boolean;
      dataLabels?: boolean;
      trendline?: boolean;
    }
  | { type: 'conditional' }
  | { type: 'validation' }
  | { type: 'pivot' }
  | { type: 'sort' }
  | { type: 'filter' }
  | { type: 'settings' }
  | { type: 'print' }
  | { type: 'about' }
  | { type: 'autosave'; name: string; updatedAt: number }
  | { type: 'sheet'; mode: 'rename' | 'delete' }
  | { type: 'sheetopts' }
  | { type: 'names' }
  | { type: 'freeze' }
  | { type: 'goal' }
  | { type: 'scenarios' }
  | { type: 'forecast' }
  | { type: 'analysis' }
  | { type: 'clean' }
  | { type: 'flashfill' }
  | { type: 'autofill' }
  | { type: 'functions' }
  | { type: 'password'; mode: 'open' | 'save'; fileName?: string; error?: string };

interface ToastItem {
  id: string;
  text: string;
  kind: 'ok' | 'err' | 'info';
}

const NUMFMT_LABELS: { value: NumFmt; label: string }[] = [
  { value: 'general', label: 'Allgemein' },
  { value: 'number', label: 'Zahl (0,00)' },
  { value: 'thousands', label: 'Tausender (#.##0,00)' },
  { value: 'currency', label: 'Währung (€)' },
  { value: 'percent', label: 'Prozent' },
  { value: 'date', label: 'Datum' },
];

const APP_VERSION = '2.1.0';

export default function App() {
  const [wb, setWb] = useState<Workbook>(() => createWorkbook());
  const wbRef = useRef(wb);
  const [docId, setDocId] = useState<string>(() => uid('wb'));
  const docIdRef = useRef(docId);
  const [filePath, setFilePath] = useState<string | undefined>(undefined);
  const filePathRef = useRef<string | undefined>(undefined);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const [lastAutosave, setLastAutosave] = useState<number | null>(null);
  const lastAutosaveRef = useRef(0);

  const pastRef = useRef<Workbook[]>([]);
  const futureRef = useRef<Workbook[]>([]);
  const [, setHistTick] = useState(0);

  const [selection, setSelection] = useState<{ anchor: { col: number; row: number }; focus: { col: number; row: number } }>({
    anchor: { col: 0, row: 0 },
    focus: { col: 0, row: 0 },
  });
  const selRef = useRef(selection);

  const [editing, setEditing] = useState<EditingState | null>(null);
  const editingRef = useRef<EditingState | null>(null);

  const [dialog, setDialog] = useState<DialogState | null>(null);
  const dialogRef = useRef<DialogState | null>(null);
  const [pendingOpen, setPendingOpen] = useState<{
    name: string;
    data: Uint8Array;
    path?: string;
    opts: { record?: boolean; keepDirty?: boolean; docId?: string };
  } | null>(null);
  const filePasswordRef = useRef<string | null>(null);
  const [passwordProtected, setPasswordProtected] = useState(false);
  const [settings, setSettings] = useState<NeroSettings>(() => getSettings());
  const [menuOpen, setMenuOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const gridRef = useRef<HTMLDivElement>(null);
  const gridFocusedRef = useRef(false);
  const internalClipRef = useRef<{ text: string; cells: (Cell | undefined)[][]; cut: boolean; sheetIndex: number; c1: number; r1: number } | null>(null);

  useEffect(() => {
    dialogRef.current = dialog;
  }, [dialog]);

  const sheetIndex = Math.min(Math.max(0, wb.activeSheet), wb.sheets.length - 1);
  const sheet = wb.sheets[sheetIndex] ?? wb.sheets[0];
  const ctx = useMemo(() => createContext(wb), [wb]);
  const conditional = useMemo(() => computeConditionalStyles(wb, sheetIndex), [wb, sheetIndex]);

  const toast = useCallback((text: string, kind: ToastItem['kind'] = 'ok') => {
    const id = uid('toast');
    setToasts((t) => [...t.slice(-3), { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'err' ? 5000 : 2600);
  }, []);

  const setEditingBoth = (value: EditingState | null) => {
    editingRef.current = value;
    setEditing(value);
  };

  const setSel = (anchor: { col: number; row: number }, focus: { col: number; row: number }) => {
    const s = { anchor, focus };
    selRef.current = s;
    setSelection(s);
  };

  const focusGrid = () => {
    // nach einem Render fokussieren
    setTimeout(() => gridRef.current?.focus(), 0);
  };

  const markDirty = (v: boolean) => {
    dirtyRef.current = v;
    setDirty(v);
  };

  const pushHistory = (prev: Workbook) => {
    pastRef.current = [...pastRef.current.slice(-49), prev];
    futureRef.current = [];
    setHistTick((t) => t + 1);
  };

  const applyWorkbook = (
    mutator: (draft: Workbook) => Workbook | void,
    opts: { history?: boolean } = {},
  ) => {
    const prev = wbRef.current;
    const draft = cloneWorkbook(prev);
    const res = mutator(draft);
    const next = res ?? draft;
    if (opts.history !== false) pushHistory(prev);
    wbRef.current = next;
    setWb(next);
    markDirty(true);
  };

  const undo = () => {
    if (!pastRef.current.length) return;
    setEditingBoth(null);
    const prev = pastRef.current.pop() as Workbook;
    futureRef.current.push(wbRef.current);
    wbRef.current = prev;
    setWb(prev);
    setHistTick((t) => t + 1);
    markDirty(true);
    toast('Rückgängig', 'info');
    focusGrid();
  };

  const redo = () => {
    if (!futureRef.current.length) return;
    setEditingBoth(null);
    const next = futureRef.current.pop() as Workbook;
    pastRef.current.push(wbRef.current);
    wbRef.current = next;
    setWb(next);
    setHistTick((t) => t + 1);
    markDirty(true);
    toast('Wiederholt', 'info');
    focusGrid();
  };

  /* ------------------------- Dateioperationen ------------------------- */

  const openBytes = useCallback(
    async (
      name: string,
      data: Uint8Array,
      path?: string,
      opts: { record?: boolean; keepDirty?: boolean; docId?: string; password?: string | null } = {},
    ) => {
      if (isEncryptedBytes(data)) {
        setPendingOpen({ name, data, path, opts });
        setDialog({ type: 'password', mode: 'open', fileName: name });
        return;
      }
      try {
        const loaded = loadWorkbookFromBytes(name, data);
        filePasswordRef.current = opts.password ?? null;
        setPasswordProtected(!!filePasswordRef.current);
        setEditingBoth(null);
        wbRef.current = loaded;
        setWb(loaded);
        pastRef.current = [];
        futureRef.current = [];
        setHistTick((t) => t + 1);
        setFilePath(path);
        filePathRef.current = path;
        const newDocId = opts.docId ?? uid('wb');
        setDocId(newDocId);
        docIdRef.current = newDocId;
        markDirty(!!opts.keepDirty);
        setSel({ col: 0, row: 0 }, { col: 0, row: 0 });
        if (opts.record !== false) {
          await recordRecent({
            app: 'nerotabelle',
            name,
            path,
            data: path ? undefined : data,
            meta: { title: loaded.title },
          });
        }
        toast(`Geöffnet: ${name}`);
        focusGrid();
      } catch (e) {
        toast(`Datei konnte nicht geöffnet werden: ${e instanceof Error ? e.message : String(e)}`, 'err');
      }
    },
    [toast],
  );

  const openFile = useCallback(async () => {
    if (editingRef.current) commitEditRef.current();
    try {
      const file = await host.openFile({ extensions: ['nerotabelle', 'xlsx', 'ods', 'csv', 'tsv', 'txt', 'json', 'xml'] });
      if (!file) return;
      await openBytes(file.name, file.data, file.path);
    } catch (e) {
      toast(`Öffnen fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`, 'err');
    }
  }, [openBytes, toast]);

  const saveNero = useCallback(async () => {
          const w = wbRef.current;
      try {
        const plain = serializeWorkbook(w);
        const pw = filePasswordRef.current;
        const data = pw ? await encryptBytes(plain, pw) : plain;
        const res = await host.saveFile({
          name: `${sanitizeFileName(w.title, 'Arbeitsmappe')}.nerotabelle`,
          extensions: ['nerotabelle'],
          data,
          mime: 'application/x-nerotabelle',
          subdir: 'NeroTabelle',
        });
      if (res.cancelled) return;
      setFilePath(res.path);
      filePathRef.current = res.path;
      markDirty(false);
      await recordRecent({
        app: 'nerotabelle',
        name: res.name,
        path: res.path,
        data: res.path ? undefined : data,
        meta: { title: w.title },
      });
      await clearAutosave('nerotabelle', docIdRef.current).catch(() => undefined);
      setLastAutosave(null);
      toast(`Gespeichert: ${res.name}`);
      focusGrid();
    } catch (e) {
      toast(`Speichern fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`, 'err');
    }
  }, [toast]);

  const exportXlsxFile = useCallback(async () => {
    try {
      const w = wbRef.current;
      const data = exportXlsx(w);
      const res = await host.saveFile({
        name: `${sanitizeFileName(w.title, 'Arbeitsmappe')}.xlsx`,
        extensions: ['xlsx'],
        data,
        mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        subdir: 'NeroTabelle',
      });
      if (!res.cancelled) toast(`XLSX exportiert: ${res.name}`);
    } catch (e) {
      toast(`XLSX-Export fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`, 'err');
    }
  }, [toast]);

  const exportCsvFile = useCallback(async () => {
    try {
      const w = wbRef.current;
      const csv = workbookToCsv(w, ';');
      const res = await host.saveFile({
        name: `${sanitizeFileName(w.title, 'Tabelle')}.csv`,
        extensions: ['csv'],
        data: textToBytes(csv),
        mime: 'text/csv',
        subdir: 'NeroTabelle',
      });
      if (!res.cancelled) toast(`CSV exportiert: ${res.name}`);
    } catch (e) {
      toast(`CSV-Export fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`, 'err');
    }
  }, [toast]);

  const exportOdsFile = useCallback(async () => {
    try {
      const w = wbRef.current;
      const data = exportOds(w);
      const res = await host.saveFile({
        name: `${sanitizeFileName(w.title, 'Arbeitsmappe')}.ods`,
        extensions: ['ods'],
        data,
        mime: 'application/vnd.oasis.opendocument.spreadsheet',
        subdir: 'NeroTabelle',
      });
      if (!res.cancelled) toast(`ODS exportiert: ${res.name}`);
    } catch (e) {
      toast(`ODS-Export fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`, 'err');
    }
  }, [toast]);

  const saveWithPassword = useCallback(
    async (pw: string) => {
      try {
        const w = wbRef.current;
        const plain = serializeWorkbook(w);
        const data = await encryptBytes(plain, pw);
        const res = await host.saveFile({
          name: `${sanitizeFileName(w.title, 'Arbeitsmappe')}.nerotabelle`,
          extensions: ['nerotabelle'],
          data,
          mime: 'application/x-nerotabelle',
          subdir: 'NeroTabelle',
        });
        if (res.cancelled) {
          setDialog(null);
          return;
        }
        setFilePath(res.path);
        filePathRef.current = res.path;
        filePasswordRef.current = pw;
        setPasswordProtected(true);
        markDirty(false);
        await recordRecent({
          app: 'nerotabelle',
          name: res.name,
          path: res.path,
          data: res.path ? undefined : data,
          meta: { title: w.title },
        });
        await clearAutosave('nerotabelle', docIdRef.current).catch(() => undefined);
        setLastAutosave(null);
        setDialog(null);
        setPendingOpen(null);
        toast(`Verschlüsselt gespeichert: ${res.name}`);
        focusGrid();
      } catch (e) {
        setDialog({
          type: 'password',
          mode: 'save',
          error: `Verschlüsseln fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`,
        });
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    },
    [toast],
  );

  const exportPdf = useCallback(
    async (gridlines: boolean) => {
      try {
        const w = wbRef.current;
        const html = workbookToPrintHtml(w, { gridlines });
        const res = await host.savePdf({ html, name: `${sanitizeFileName(w.title, 'Arbeitsmappe')}.pdf` });
        if (!res.cancelled) toast(`PDF exportiert: ${res.name}`);
      } catch (e) {
        toast(`PDF-Export fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`, 'err');
      }
    },
    [toast],
  );

  const newWorkbook = useCallback(() => {
    if (dirtyRef.current && typeof window !== 'undefined' && !window.confirm('Nicht gespeicherte Änderungen verwerfen und eine neue Arbeitsmappe anlegen?')) {
      return;
    }
    const fresh = createWorkbook();
    setEditingBoth(null);
    wbRef.current = fresh;
    setWb(fresh);
    pastRef.current = [];
    futureRef.current = [];
    setHistTick((t) => t + 1);
    const id = uid('wb');
    setDocId(id);
    docIdRef.current = id;
    setFilePath(undefined);
    filePathRef.current = undefined;
    filePasswordRef.current = null;
    setPasswordProtected(false);
    markDirty(false);
    setLastAutosave(null);
    setSel({ col: 0, row: 0 }, { col: 0, row: 0 });
    toast('Neue Arbeitsmappe', 'info');
    focusGrid();
  }, [toast]);

  /* ------------------------- Zelle bearbeiten ------------------------- */

  const rawCellText = (cell: Cell | undefined): string => {
    if (!cell) return '';
    if (cell.f != null) return `=${cell.f}`;
    return cell.v ?? '';
  };

  const startEdit = (col: number, row: number, initial?: string, source: 'cell' | 'bar' = 'cell') => {
    const curSheet = activeSheet(wbRef.current);
    if (isCellLocked(curSheet, col, row)) {
      toast(PROTECTED_SHEET_ERROR, 'err');
      return;
    }
    const sp = spillOriginAt(wbRef.current, wbRef.current.activeSheet, col, row);
    if (sp) {
      toast(`Die Zelle ist Teil eines dynamischen Arrays (Ursprung ${cellRef(sp.col, sp.row)}).`, 'err');
      return;
    }
    const cell = curSheet.cells[cellRef(col, row)];
    const existing = rawCellText(cell);
    setEditingBoth({
      col,
      row,
      value: initial !== undefined ? initial : existing,
      selectAll: initial === undefined,
      source,
    });
  };

  const onEditingValue = (value: string) => {
    if (editingRef.current) setEditingBoth({ ...editingRef.current, value });
  };

  const moveActive = (fromCol: number, fromRow: number, dx: number, dy: number, extend: boolean) => {
    const cur = activeSheet(wbRef.current);
    let c = fromCol;
    let r = fromRow;
    const m = findMergeAt(cur, c, r);
    if (m) {
      if (dx > 0) c = m.c2 + dx;
      else if (dx < 0) c = m.c1 + dx;
      else c = m.c1;
      if (dy > 0) r = m.r2 + dy;
      else if (dy < 0) r = m.r1 + dy;
      else r = m.r1;
    } else {
      c += dx;
      r += dy;
    }
    c = Math.max(0, Math.min(16383, c));
    r = Math.max(0, Math.min(1048575, r));
    const snap = findMergeAt(cur, c, r);
    if (snap) {
      c = snap.c1;
      r = snap.r1;
    }
    if (extend) {
      const a = selRef.current.anchor;
      setSel(a, { col: c, row: r });
    } else {
      setSel({ col: c, row: r }, { col: c, row: r });
    }
    requestAnimationFrame(() => {
      const wrap = gridRef.current?.querySelector('.grid-scroll');
      const el = gridRef.current?.querySelector(`[data-ref="${cellRef(c, r)}"]`) as HTMLElement | null;
      if (el && wrap && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
  };

  const finishEditMove = (ed: EditingState, dx: number, dy: number) => {
    setEditingBoth(null);
    if (dx || dy) {
      moveActive(ed.col, ed.row, dx, dy, false);
    }
    focusGrid();
  };

  const commitEdit = (moveDx = 0, moveDy = 0): boolean => {
    const ed = editingRef.current;
    if (!ed) return true;
    const cur = wbRef.current;
    const si = cur.activeSheet;
    const existing = activeSheet(cur).cells[cellRef(ed.col, ed.row)];
    const existingRaw = rawCellText(existing);
    if (ed.value === existingRaw) {
      finishEditMove(ed, moveDx, moveDy);
      return true;
    }
    const draft = cloneWorkbook(cur);
    const res = setCellInput(draft, si, ed.col, ed.row, ed.value);
    if (!res.ok) {
      toast(res.error, 'err');
      return false;
    }
    pushHistory(cur);
    wbRef.current = draft;
    setWb(draft);
    markDirty(true);
    finishEditMove(ed, moveDx, moveDy);
    return true;
  };

  const commitEditRef = useRef(commitEdit);
  useEffect(() => {
    commitEditRef.current = commitEdit;
  });

  const cancelEdit = () => {
    setEditingBoth(null);
    focusGrid();
  };

  /* ------------------------- Auswahl und Tastatur ------------------------- */

  const handleSelect = (col: number, row: number, extend: boolean) => {
    if (editingRef.current) commitEditRef.current();
    if (extend) {
      const a = selRef.current.anchor;
      setSel(a, { col, row });
    } else {
      setSel({ col, row }, { col, row });
    }
    focusGrid();
  };

  const selectionBounds = () => boundsOfSelection(selRef.current.anchor, selRef.current.focus);
  const selectionRangeText = () => {
    const s = selRef.current;
    return rangeText(s.anchor.col, s.anchor.row, s.focus.col, s.focus.row);
  };

  const clearSelectionContent = () => {
    const b = selectionBounds();
    const area = (b.c2 - b.c1 + 1) * (b.r2 - b.r1 + 1);
    let skipped = 0;
    applyWorkbook((draft) => {
      const s = draft.sheets[draft.activeSheet];
      if (!s) return;
      for (let r = b.r1; r <= b.r2; r++) {
        for (let c = b.c1; c <= b.c2; c++) {
          const addr = cellRef(c, r);
          const cell = s.cells[addr];
          if (!cell) continue;
          if (isCellLocked(s, c, r) || (area <= 2000 && spillOriginAt(draft, draft.activeSheet, c, r))) {
            skipped++;
            continue;
          }
          delete cell.v;
          delete cell.f;
          if (!cell.style || Object.keys(cell.style).length === 0) delete s.cells[addr];
        }
      }
    });
    if (skipped > 0) toast(`${skipped} geschützte oder von dynamischen Arrays belegte Zelle(n) wurden nicht geändert.`, 'info');
  };

  const selectAllUsed = () => {
    const s = activeSheet(wbRef.current);
    const { maxRow, maxCol } = sheetBounds(s);
    if (maxRow < 0 || maxCol < 0) return;
    setSel({ col: 0, row: 0 }, { col: maxCol, row: maxRow });
  };

  const copyDisplayText = (): string => {
    const cur = wbRef.current;
    const si = cur.activeSheet;
    const s = cur.sheets[si];
    const b = selectionBounds();
    const c = createContext(cur);
    const lines: string[] = [];
    for (let r = b.r1; r <= b.r2; r++) {
      const fields: string[] = [];
      for (let col = b.c1; col <= b.c2; col++) {
        const cell = s.cells[cellRef(col, r)];
        const v = evalCell(c, si, col, r);
        void v;
        fields.push(cell ? rawCellText(cell) : '');
      }
      // Für externe Apps: Werte statt Formeln, wenn keine Formel vorhanden
      lines.push(fields.join('\t'));
    }
    // Anzeigeformate verwenden: neu aufbauen mit Anzeige
    const display: string[] = [];
    for (let r = b.r1; r <= b.r2; r++) {
      const fields: string[] = [];
      for (let col = b.c1; col <= b.c2; col++) {
        fields.push(cellDisplayText(cur, si, c, col, r));
      }
      display.push(fields.join('\t'));
    }
    return display.join('\n');
  };

  const cellDisplayText = (w: Workbook, si: number, c: ReturnType<typeof createContext>, col: number, row: number): string => {
    const cell = w.sheets[si].cells[cellRef(col, row)];
    const v = evalCell(c, si, col, row);
    if (v.t === 'number') {
      const st = cell?.style;
      if (st?.customNumFmt && st.customNumFmt.trim()) return formatValueWithStyle(v, st);
      const nf = st?.numFmt;
      if (nf && nf !== 'general' && nf !== 'date') {
        const t = formatDisplay(v, nf);
        return t;
      }
    }
    if (v.t === 'empty') return '';
    if (v.t === 'error') return cell?.f ? '=' + cell.f : v.v;
    if (v.t === 'string') return cell?.f ? '=' + cell.f : v.v;
    if (v.t === 'boolean') return v.v ? 'WAHR' : 'FALSCH';
    return String(Math.round((v as { v: number }).v * 1e10) / 1e10);
  };

  const formatDisplay = (v: Extract<ReturnType<typeof evalCell>, { t: 'number' }>, nf: NumFmt): string => {
    switch (nf) {
      case 'currency':
        return `${v.v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
      case 'percent':
        return `${(v.v * 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;
      case 'number':
        return v.v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
      case 'thousands':
        return v.v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true });
      default:
        return String(Math.round(v.v * 1e10) / 1e10);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (editingRef.current || dialogRef.current) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key;
    if (mod) {
      const k = key.toLowerCase();
      if (k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (k === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (k === 's') {
        e.preventDefault();
        void saveNero();
        return;
      }
      if (k === 'o') {
        e.preventDefault();
        void openFile();
        return;
      }
      if (k === 'n') {
        e.preventDefault();
        newWorkbook();
        return;
      }
      if (k === 'b') {
        e.preventDefault();
        toggleStyleProp('bold');
        return;
      }
      if (k === 'i') {
        e.preventDefault();
        toggleStyleProp('italic');
        return;
      }
      if (k === 'u') {
        e.preventDefault();
        toggleStyleProp('underline');
        return;
      }
      if (k === 'a') {
        e.preventDefault();
        selectAllUsed();
        return;
      }
      if (k === 'p') {
        e.preventDefault();
        setDialog({ type: 'print' });
        return;
      }
      return;
    }
    const a = selRef.current.anchor;
    switch (key) {
      case 'ArrowUp':
        e.preventDefault();
        moveActive(a.col, a.row, 0, -1, e.shiftKey);
        break;
      case 'ArrowDown':
        e.preventDefault();
        moveActive(a.col, a.row, 0, 1, e.shiftKey);
        break;
      case 'ArrowLeft':
        e.preventDefault();
        moveActive(a.col, a.row, -1, 0, e.shiftKey);
        break;
      case 'ArrowRight':
        e.preventDefault();
        moveActive(a.col, a.row, 1, 0, e.shiftKey);
        break;
      case 'Tab':
        e.preventDefault();
        moveActive(a.col, a.row, e.shiftKey ? -1 : 1, 0, false);
        break;
      case 'Enter':
        e.preventDefault();
        moveActive(a.col, a.row, 0, e.shiftKey ? -1 : 1, false);
        break;
      case 'F2':
        e.preventDefault();
        startEdit(a.col, a.row, undefined, 'cell');
        break;
      case 'Delete':
      case 'Backspace':
        e.preventDefault();
        clearSelectionContent();
        break;
      case 'Home':
        e.preventDefault();
        setSel({ col: 0, row: a.row }, { col: 0, row: a.row });
        break;
      default:
        if (key.length === 1 && !e.altKey) {
          e.preventDefault();
          startEdit(a.col, a.row, key, 'cell');
        }
    }
  };

  /* ------------------------- Zwischenablage ------------------------- */

  const isEditableTarget = (t: EventTarget | null): boolean => {
    const el = t as HTMLElement | null;
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
  };

  useEffect(() => {
    const onCopy = (e: ClipboardEvent) => {
      if (dialogRef.current || editingRef.current || isEditableTarget(e.target) || !gridFocusedRef.current) return;
      const text = copyDisplayText();
      const cur = wbRef.current;
      const s = cur.sheets[cur.activeSheet];
      const b = selectionBounds();
      const cells: (Cell | undefined)[][] = [];
      for (let r = b.r1; r <= b.r2; r++) {
        const row: (Cell | undefined)[] = [];
        for (let c = b.c1; c <= b.c2; c++) {
          const cell = s.cells[cellRef(c, r)];
          row.push(cell ? structuredClone(cell) : undefined);
        }
        cells.push(row);
      }
      internalClipRef.current = { text, cells, cut: e.type === 'cut', sheetIndex: cur.activeSheet, c1: b.c1, r1: b.r1 };
      try {
        e.clipboardData?.setData('text/plain', text);
        e.preventDefault();
      } catch {
        /* ignore */
      }
    };
    const onPaste = (e: ClipboardEvent) => {
      if (dialogRef.current || editingRef.current || !gridFocusedRef.current) return;
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
      const text = e.clipboardData?.getData('text/plain') ?? '';
      const internal = internalClipRef.current;
      const cur = wbRef.current;
      const si = cur.activeSheet;
      const a = selRef.current.anchor;
      const draft = cloneWorkbook(cur);
      if (internal && internal.text === text && internal.sheetIndex === si && !cur.sheets[si].protected && !spillOriginAt(cur, si, a.col, a.row)) {
        const s = draft.sheets[si];
        internal.cells.forEach((row, ri) => {
          row.forEach((cellSrc, ci) => {
            const addr = cellRef(a.col + ci, a.row + ri);
            if (cellSrc) s.cells[addr] = structuredClone(cellSrc);
            else delete s.cells[addr];
          });
        });
        if (internal.cut) {
          const src = draft.sheets[si];
          for (let r = internal.r1; r < internal.r1 + internal.cells.length; r++) {
            for (let c = internal.c1; c < internal.c1 + (internal.cells[0]?.length ?? 0); c++) {
              // Quellbereich leeren, außer er überlappt das Ziel
              const inTarget =
                c >= a.col && c < a.col + (internal.cells[0]?.length ?? 0) && r >= a.row && r < a.row + internal.cells.length;
              if (inTarget) continue;
              const addr = cellRef(c, r);
              const cell = src.cells[addr];
              if (!cell) continue;
              delete cell.v;
              delete cell.f;
              if (!cell.style || Object.keys(cell.style).length === 0) delete src.cells[addr];
            }
          }
          internalClipRef.current = null;
        }
        pushHistory(cur);
        wbRef.current = draft;
        setWb(draft);
        markDirty(true);
        toast('Eingefügt');
        return;
      }
      // Externer Text (TSV/CSV)
      if (text === '') return;
      const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
      if (lines.length && lines[lines.length - 1] === '') lines.pop();
      let rejected = 0;
      let firstError = '';
      lines.forEach((line, ri) => {
        line.split('\t').forEach((val, ci) => {
          const res = setCellInput(draft, si, a.col + ci, a.row + ri, val);
          if (!res.ok) {
            rejected++;
            if (!firstError) firstError = res.error;
          }
        });
      });
      pushHistory(cur);
      wbRef.current = draft;
      setWb(draft);
      markDirty(true);
      if (rejected) toast(`${rejected} Eingabe(n) von der Datenvalidierung abgelehnt: ${firstError}`, 'err');
      else toast('Eingefügt');
    };
    document.addEventListener('copy', onCopy);
    document.addEventListener('cut', onCopy);
    document.addEventListener('paste', onPaste);
    return () => {
      document.removeEventListener('copy', onCopy);
      document.removeEventListener('cut', onCopy);
      document.removeEventListener('paste', onPaste);
    };
  }, [toast]);

  /* ------------------------- Formatierung ------------------------- */

  const activeCellObj = sheet.cells[cellRef(selection.anchor.col, selection.anchor.row)];
  const curStyle: CellStyle = activeCellObj?.style ?? {};

  const toggleStyleProp = (prop: 'bold' | 'italic' | 'underline' | 'wrap') => {
    const current = !!curStyle[prop];
    const b = selectionBounds();
    applyWorkbook((draft) => setStyleInRange(draft, draft.activeSheet, b, { [prop]: current ? undefined : true }));
    focusGrid();
  };

  const setStyleProp = (patch: Partial<CellStyle>) => {
    const b = selectionBounds();
    applyWorkbook((draft) => setStyleInRange(draft, draft.activeSheet, b, patch));
    focusGrid();
  };

  /* ------------------------- Blätter ------------------------- */

  const switchSheet = (index: number) => {
    if (index === sheetIndex) return;
    setEditingBoth(null);
    applyWorkbook(
      (draft) => {
        draft.activeSheet = index;
      },
      { history: false },
    );
    setSel({ col: 0, row: 0 }, { col: 0, row: 0 });
    focusGrid();
  };

  const onAddSheet = () => {
    let newIndex = -1;
    applyWorkbook((draft) => {
      newIndex = addSheet(draft);
      draft.activeSheet = newIndex;
    });
    setSel({ col: 0, row: 0 }, { col: 0, row: 0 });
    toast(`Blatt hinzugefügt: ${wbRef.current.sheets[newIndex]?.name ?? ''}`);
  };

  /* ------------------------- Diagramme ------------------------- */

  const openChartDialog = () => {
    setDialog({
      type: 'chart',
      range: selectionRangeText(),
      chartType: 'bar',
      title: '',
      firstRowHeader: true,
      firstColLabels: true,
      dataLabels: false,
      trendline: false,
    });
  };

  const applyChart = (d: Extract<DialogState, { type: 'chart' }>) => {
    const bounds = parseRangeBounds(d.range);
    if (!bounds) {
      toast('Ungültiger Bereich (Beispiel: A1:C6).', 'err');
      return;
    }
    const spec = buildChartSpec(wbRef.current, sheetIndex, bounds, {
      type: d.chartType,
      title: d.title,
      firstRowHeader: d.firstRowHeader,
      firstColLabels: d.firstColLabels,
      dataLabels: d.dataLabels,
      trendline: d.trendline,
    });
    if (!spec.labels.length) {
      toast('Der gewählte Bereich enthält keine Daten.', 'err');
      return;
    }
    applyWorkbook((draft) => {
      const s = draft.sheets[draft.activeSheet];
      if (d.chartId) {
        const chart = s.charts.find((ch) => ch.id === d.chartId);
        if (chart) {
          chart.spec = spec;
          chart.range = rangeText(bounds.c1, bounds.r1, bounds.c2, bounds.r2);
          chart.options = { firstRowHeader: d.firstRowHeader, firstColLabels: d.firstColLabels };
        }
      } else {
        const offset = s.charts.length * 24;
        s.charts.push({
          id: uid('chart'),
          spec,
          range: rangeText(bounds.c1, bounds.r1, bounds.c2, bounds.r2),
          options: { firstRowHeader: d.firstRowHeader, firstColLabels: d.firstColLabels },
          x: 90 + offset,
          y: 60 + offset,
          w: 540,
          h: 340,
        });
      }
    });
    setDialog(null);
    toast(d.chartId ? 'Diagramm aktualisiert' : 'Diagramm eingefügt');
  };

  const exportChart = (chart: SheetChart, format: 'json' | 'svg' | 'png') => {
    void (async () => {
      const base = sanitizeFileName(chart.spec.title || 'Diagramm');
      try {
        if (format === 'json') {
          const spec: ChartSpec = { ...chart.spec, neroChart: 1 };
          const res = await host.saveFile({
            name: `${base}.nerochart.json`,
            extensions: ['json'],
            data: textToBytes(JSON.stringify(spec, null, 2)),
            mime: 'application/json',
            subdir: 'NeroTabelle',
          });
          if (!res.cancelled) toast(`Diagramm exportiert: ${res.name}`);
        } else if (format === 'svg') {
          const svg = chartToSvg(chart.spec, { width: 900, height: 525, background: '#ffffff', textColor: '#15211b' });
          const res = await host.saveFile({
            name: `${base}.svg`,
            extensions: ['svg'],
            data: textToBytes(svg),
            mime: 'image/svg+xml',
            subdir: 'NeroTabelle',
          });
          if (!res.cancelled) toast(`Diagramm exportiert: ${res.name}`);
        } else {
          const svg = chartToSvg(chart.spec, { width: 900, height: 525, background: '#ffffff', textColor: '#15211b' });
          const png = await svgToPngBytes(svg, 900, 525, '#ffffff');
          const res = await host.saveFile({
            name: `${base}.png`,
            extensions: ['png'],
            data: png,
            mime: 'image/png',
            subdir: 'NeroTabelle',
          });
          if (!res.cancelled) toast(`Diagramm exportiert: ${res.name}`);
        }
      } catch (e) {
        toast(`Export fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`, 'err');
      }
    })();
  };

  /* ------------------------- Start und Autosave ------------------------- */

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await initPlatform();
      if (cancelled) return;
      setSettings(getSettings());
      applyTheme(getSettings());
      const args = await host.launchArgs();
      if (args.recent) {
        const rec = await loadRecent(args.recent);
        if (rec && !cancelled) {
          await openBytes(rec.entry.name, rec.data, rec.entry.path);
          return;
        }
      }
      if (args.open) {
        const file = await host.readPath(args.open);
        if (file && !cancelled) {
          await openBytes(file.name, file.data, file.path);
          return;
        }
      }
      const autosaves = await listAutosaves('nerotabelle');
      if (autosaves.length && !cancelled) {
        setDialog({ type: 'autosave', name: autosaves[0].name, updatedAt: autosaves[0].updatedAt });
      }
    })().catch((e) => console.error('[NeroTabelle] Start fehlgeschlagen', e));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const t = setInterval(() => {
      if (!dirtyRef.current) return;
      const now = Date.now();
      if (now - lastAutosaveRef.current < Math.max(5, settings.autosaveSeconds) * 1000) return;
      lastAutosaveRef.current = now;
      void (async () => {
        try {
          const plain = serializeWorkbook(wbRef.current);
          const pw = filePasswordRef.current;
          const bytes = pw ? await encryptBytes(plain, pw) : plain;
          await writeAutosave('nerotabelle', docIdRef.current, wbRef.current.title, bytes);
          setLastAutosave(now);
        } catch (e) {
          console.warn('[NeroTabelle] Autosave fehlgeschlagen', e);
        }
      })();
    }, 1000);
    return () => clearInterval(t);
  }, [settings.autosaveSeconds]);

  useEffect(() => {
    if (!menuOpen) return;
    const close = () => setMenuOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('blur', close);
    };
  }, [menuOpen]);

  /* ------------------------- Werkzeuge 2.0 ------------------------- */

  const moveSelToRef = (ref: string): { col: number; row: number } | null => {
    const pos = colRowFromRef(ref.replace(/^[^!]+!/, '').replace(/\$/g, '').toUpperCase());
    return pos;
  };

  function toggleProtection() {
    const next = !sheet.protected;
    applyWorkbook((draft) => {
      draft.sheets[draft.activeSheet].protected = next;
    });
    toast(
      next
        ? 'Blattschutz aktiviert: gesperrte Zellen sind schreibgeschützt. Einzelne Zellen lassen sich über den Zellschutz (locked) entsperren.'
        : 'Blattschutz aufgehoben.',
    );
    focusGrid();
  }

  function handleNamedUpsert(input: { id?: string; name: string; ref: string; note?: string }): string | null {
    const test = cloneWorkbook(wbRef.current);
    const res = upsertNamedRange(test, input);
    if (!res.ok) return res.error;
    applyWorkbook(() => test);
    toast(input.id ? 'Name aktualisiert' : `Name „${res.item.name}“ angelegt`);
    return null;
  }

  function handleNamedDelete(id: string) {
    applyWorkbook((draft) => {
      removeNamedRange(draft, id);
    });
    toast('Name gelöscht');
  }

  function handleGoalSolve(inputRef: string, targetRef: string, targetValue: number, guess?: number) {
    return goalSeek(wbRef.current, sheetIndex, inputRef, targetRef, targetValue, { guess });
  }

  function handleGoalApply(inputRef: string, value: number) {
    const pos = moveSelToRef(inputRef);
    if (!pos) {
      toast('Ungültige Eingabezelle.', 'err');
      return;
    }
    const test = cloneWorkbook(wbRef.current);
    const res = setCellInput(test, test.activeSheet, pos.col, pos.row, String(Math.round(value * 1e10) / 1e10));
    if (!res.ok) {
      toast(res.error, 'err');
      return;
    }
    applyWorkbook(() => test);
    setSel({ col: pos.col, row: pos.row }, { col: pos.col, row: pos.row });
    setDialog(null);
    toast(`Zielwertsuche: ${inputRef.toUpperCase()} = ${String(Math.round(value * 1e10) / 1e10).replace('.', ',')}`);
    focusGrid();
  }

  function handleScenarioSave(input: { name: string; note?: string; cells: { ref: string; value: string }[] }): string | null {
    const test = cloneWorkbook(wbRef.current);
    const res = saveScenario(test, input);
    if (!res.ok) return res.error;
    applyWorkbook(() => test);
    toast(`Szenario „${res.item.name}“ gespeichert`);
    return null;
  }

  function handleScenarioApply(id: string) {
    const test = cloneWorkbook(wbRef.current);
    const res = applyScenario(test, id);
    if (!res.ok) {
      toast(res.error, 'err');
      return;
    }
    applyWorkbook(() => test);
    toast('Szenario angewendet');
    focusGrid();
  }

  function handleScenarioDelete(id: string) {
    applyWorkbook((draft) => {
      deleteScenario(draft, id);
    });
    toast('Szenario gelöscht');
  }

  function handleForecastFormula(formula: string, targetRef: string) {
    const pos = moveSelToRef(targetRef);
    if (!pos) {
      toast('Ungültige Zielzelle.', 'err');
      return;
    }
    const test = cloneWorkbook(wbRef.current);
    const res = setCellInput(test, test.activeSheet, pos.col, pos.row, formula);
    if (!res.ok) {
      toast(res.error, 'err');
      return;
    }
    applyWorkbook(() => test);
    setSel({ col: pos.col, row: pos.row }, { col: pos.col, row: pos.row });
    toast('Prognoseformel eingefügt');
    focusGrid();
  }

  function handleForecastSeries(values: number[], startRef: string) {
    const pos = moveSelToRef(startRef);
    if (!pos) {
      toast('Ungültige Startzelle.', 'err');
      return;
    }
    const test = cloneWorkbook(wbRef.current);
    let firstErr = '';
    values.forEach((v, i) => {
      const res = setCellInput(test, test.activeSheet, pos.col, pos.row + i, String(Math.round(v * 1e10) / 1e10));
      if (!res.ok && !firstErr) firstErr = res.error;
    });
    if (firstErr) {
      toast(firstErr, 'err');
      return;
    }
    applyWorkbook(() => test);
    toast(`${values.length} Prognosewert(e) eingefügt`);
    focusGrid();
  }

  function handleInsertRecommendedChart(rec: { type: ChartType; title: string; range: string }) {
    const bounds = parseRangeBounds(rec.range);
    if (!bounds) {
      toast('Ungültiger Diagrammbereich.', 'err');
      return;
    }
    const spec = buildChartSpec(wbRef.current, sheetIndex, bounds, {
      type: rec.type,
      title: rec.title,
      firstRowHeader: true,
      firstColLabels: true,
    });
    if (!spec.labels.length) {
      toast('Keine Daten für das Diagramm gefunden.', 'err');
      return;
    }
    applyWorkbook((draft) => {
      const s = draft.sheets[draft.activeSheet];
      const offset = s.charts.length * 24;
      s.charts.push({
        id: uid('chart'),
        spec,
        range: rec.range,
        options: { firstRowHeader: true, firstColLabels: true },
        x: 90 + offset,
        y: 60 + offset,
        w: 560,
        h: 350,
      });
    });
    setDialog(null);
    toast('Diagramm eingefügt');
  }

  function handleAddSparkline(range: string, cell: string, kind: 'line' | 'bar') {
    const b = parseRangeBounds(range);
    const pos = moveSelToRef(cell);
    if (!b || !pos) {
      toast('Ungültiger Datenbereich oder Zielzelle.', 'err');
      return;
    }
    if (b.c1 !== b.c2 && b.r1 !== b.r2) {
      toast('Eine Sparkline benötigt einen Bereich in einer Zeile oder Spalte.', 'err');
      return;
    }
    const target = cellRef(pos.col, pos.row);
    applyWorkbook((draft) => {
      const s = draft.sheets[draft.activeSheet];
      s.sparklines = (s.sparklines || []).filter((sp) => sp.cell.toUpperCase() !== target);
      s.sparklines.push({ id: uid('spark'), cell: target, range: range.toUpperCase(), kind });
    });
    toast('Sparkline eingefügt');
    focusGrid();
  }

  function handleRemoveSparkline(cell: string) {
    const pos = moveSelToRef(cell);
    if (!pos) return;
    const target = cellRef(pos.col, pos.row);
    applyWorkbook((draft) => {
      const s = draft.sheets[draft.activeSheet];
      s.sparklines = (s.sparklines || []).filter((sp) => sp.cell.toUpperCase() !== target);
    });
    toast('Sparkline entfernt');
  }

  function handleClean(range: string, ops: CleanOp[], hasHeader: boolean) {
    const b = parseRangeBounds(range);
    if (!b) {
      toast('Ungültiger Bereich.', 'err');
      return;
    }
    const res = cleanRange(wbRef.current, sheetIndex, b, ops, hasHeader);
    applyWorkbook(() => res.workbook);
    toast(`Bereinigt: ${res.changedCells} Zelle(n) geändert, ${Math.max(0, res.removedRows)} Zeile(n) entfernt`);
    focusGrid();
  }

  function handleFlashFill(sourceRange: string, example: string, targetStart: string) {
    const b = parseRangeBounds(sourceRange);
    const pos = moveSelToRef(targetStart);
    if (!b || !pos) {
      toast('Ungültiger Quellbereich oder Zielzelle.', 'err');
      return;
    }
    if (b.c1 !== b.c2 && b.r1 !== b.r2) {
      toast('Bitte eine Spalte oder Zeile als Quellbereich wählen.', 'err');
      return;
    }
    const horizontal = b.r1 === b.r2 && b.c1 !== b.c2;
    const maxN = horizontal ? b.c2 - b.c1 + 1 : b.r2 - b.r1 + 1;
    if (maxN > 500) {
      toast('Der Quellbereich ist zu groß (maximal 500 Zellen).', 'err');
      return;
    }
    const src = wbRef.current;
    const c = createContext(src);
    const sources: string[] = [];
    for (let i = 0; i < maxN; i++) {
      const v = horizontal ? evalCell(c, sheetIndex, b.c1 + i, b.r1) : evalCell(c, sheetIndex, b.c1, b.r1 + i);
      sources.push(v.t === 'string' ? v.v : v.t === 'number' ? String(v.v) : '');
    }
    const rule = detectFlashFill(sources, example);
    if (!rule) {
      toast('Kein Muster erkannt. Bitte das Beispiel prüfen.', 'err');
      return;
    }
    const test = cloneWorkbook(src);
    let filled = 0;
    let skipped = 0;
    for (let i = 0; i < sources.length; i++) {
      if (sources[i].trim() === '') continue;
      const tc = horizontal ? pos.col + i : pos.col;
      const tr = horizontal ? pos.row : pos.row + i;
      const res = setCellInput(test, test.activeSheet, tc, tr, rule.fill(sources[i]));
      if (res.ok) filled++;
      else skipped++;
    }
    if (!filled) {
      toast('Es wurde keine Zelle ausgefüllt (Zielbereich geschützt oder blockiert).', 'err');
      return;
    }
    applyWorkbook(() => test);
    toast(`Blitzvorschau: ${filled} Zelle(n) gefüllt (${rule.pattern})${skipped ? `, ${skipped} übersprungen` : ''}`);
    focusGrid();
  }

  function handleAutofill(range: string, direction: 'down' | 'right') {
    const b = parseRangeBounds(range);
    if (!b) {
      toast('Ungültiger Bereich.', 'err');
      return;
    }
    const res = autofillRange(wbRef.current, sheetIndex, b, direction);
    if (res.error) {
      toast(res.error, 'err');
      return;
    }
    applyWorkbook(() => res.workbook);
    toast(`AutoAusfüllen: ${res.filled} Zelle(n) gefüllt`);
    focusGrid();
  }

  function handleFunctionInsert(formula: string) {
    const a = selRef.current.anchor;
    const test = cloneWorkbook(wbRef.current);
    const res = setCellInput(test, test.activeSheet, a.col, a.row, formula);
    if (!res.ok) {
      toast(res.error, 'err');
      return;
    }
    applyWorkbook(() => test);
    toast(`Formel eingefügt: ${formula}`);
    focusGrid();
  }

  function handleSheetOptionsSave(opts: { name: string; tabColor?: string; group?: string }) {
    const test = cloneWorkbook(wbRef.current);
    const si = test.activeSheet;
    const err = renameSheet(test, si, opts.name);
    if (err) {
      toast(err, 'err');
      return;
    }
    const sh = test.sheets[si];
    sh.tabColor = opts.tabColor;
    sh.group = opts.group?.trim() || undefined;
    applyWorkbook(() => test);
    toast('Blattoptionen gespeichert');
  }

  function handleSheetMove(dir: -1 | 1) {
    const from = wbRef.current.activeSheet;
    const to = from + dir;
    if (to < 0 || to >= wbRef.current.sheets.length) return;
    applyWorkbook((draft) => {
      moveSheet(draft, draft.activeSheet, to);
      draft.activeSheet = to;
    });
    toast('Blatt verschoben');
  }

  function handleSheetDuplicate() {
    let idx = -1;
    applyWorkbook((draft) => {
      idx = duplicateSheet(draft, draft.activeSheet);
      if (idx >= 0) draft.activeSheet = idx;
    });
    setSel({ col: 0, row: 0 }, { col: 0, row: 0 });
    toast(wbRef.current.sheets[idx]?.name ? `Blatt dupliziert: ${wbRef.current.sheets[idx].name}` : 'Blatt dupliziert');
  }

  function handleSheetOptionsDelete() {
    if (wbRef.current.sheets.length <= 1) {
      toast('Das letzte Blatt kann nicht gelöscht werden.', 'err');
      return;
    }
    applyWorkbook((draft) => {
      deleteSheet(draft, draft.activeSheet);
    });
    setSel({ col: 0, row: 0 }, { col: 0, row: 0 });
    setDialog(null);
    toast('Blatt gelöscht');
    focusGrid();
  }

  async function handlePasswordConfirm(pw: string) {
    const d = dialogRef.current;
    if (!d || d.type !== 'password') return;
    if (d.mode === 'save') {
      await saveWithPassword(pw);
      return;
    }
    const pending = pendingOpen;
    if (!pending) {
      setDialog(null);
      return;
    }
    try {
      const plain = await decryptBytes(pending.data, pw);
      setPendingOpen(null);
      setDialog(null);
      await openBytes(pending.name, plain, pending.path, { ...pending.opts, password: pw });
    } catch (e) {
      setDialog({
        type: 'password',
        mode: 'open',
        fileName: pending.name,
        error: e instanceof Error ? e.message : 'Entsperren fehlgeschlagen.',
      });
    }
  }

  /* ------------------------- Statusberechnung ------------------------- */

  const stats = useMemo(() => {
    const b = boundsOfSelection(selection.anchor, selection.focus);
    let sum = 0;
    let count = 0;
    let min = Infinity;
    let max = -Infinity;
    const cellsCount = (b.c2 - b.c1 + 1) * (b.r2 - b.r1 + 1);
    if (cellsCount <= 50000) {
      for (let r = b.r1; r <= b.r2; r++) {
        for (let c = b.c1; c <= b.c2; c++) {
          const v = evalCell(ctx, sheetIndex, c, r);
          if (v.t === 'number') {
            sum += v.v;
            count++;
            if (v.v < min) min = v.v;
            if (v.v > max) max = v.v;
          }
        }
      }
    }
    return { sum, count, avg: count ? sum / count : null, min: count ? min : null, max: count ? max : null };
  }, [wb, ctx, selection, sheetIndex]);

  const activeValue = evalCell(ctx, sheetIndex, selection.anchor.col, selection.anchor.row);
  const formulaBarValue = editing ? editing.value : rawCellText(activeCellObj);

  const usedRange = (() => {
    const { maxRow, maxCol } = sheetBounds(sheet);
    return maxRow < 0 || maxCol < 0 ? 'A1:D10' : `A1:${cellRef(maxCol, maxRow)}`;
  })();

  /* ------------------------- Render ------------------------- */

  return (
    <div className="n-app">
      <header className="n-titlebar">
        <div className="n-brand">
          <span className="n-logo">N</span>
          <span>NeroTabelle</span>
          <span className="n-brand-sub">NERO ECOSYSTEM</span>
        </div>
        <input
          className="doc-title-input"
          value={wb.title}
          title="Dokumenttitel"
          onChange={(e) => {
            const v = e.target.value;
            applyWorkbook(
              (draft) => {
                draft.title = v;
              },
              { history: false },
            );
          }}
        />
        <div className="n-titlebar-right">
          <span className={`n-badge ${dirty ? 'warn' : 'ok'}`} title={filePath ? `Datei: ${filePath}` : 'Noch nicht als Datei gespeichert'}>
            {dirty ? 'Geändert' : filePath ? 'Gespeichert' : 'Neu'}
          </span>
          {lastAutosave ? (
            <span className="n-small n-muted" title="Automatische Sicherung">
              Autosave {new Date(lastAutosave).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}
            </span>
          ) : null}
          <button
            className="n-btn sm"
            title="Theme wechseln"
            onClick={() => {
              const next: NeroSettings = { ...settings, theme: settings.theme === 'light' ? 'dark' : 'light' };
              void updateSettings({ theme: next.theme }).then((s) => setSettings(s));
            }}
          >
            {settings.theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
          </button>
          <button
            className="n-btn sm"
            title="Design & Hintergrund"
            aria-label="Design & Hintergrund"
            onClick={() => setAppearanceOpen(true)}
          >
            <Palette size={14} />
          </button>
          <div className="file-menu-wrap" onMouseDown={(e) => e.stopPropagation()}>
            <button className="n-btn primary" onClick={() => setMenuOpen((v) => !v)}>
              Datei <ChevronDown size={14} />
            </button>
            {menuOpen ? (
              <div className="n-menu file-menu" onMouseDown={(e) => e.stopPropagation()}>
                <button
                  className="n-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    newWorkbook();
                  }}
                >
                  <FilePlus size={15} /> Neue Arbeitsmappe
                </button>
                <button
                  className="n-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    void openFile();
                  }}
                >
                  <FolderOpen size={15} /> Öffnen… <span className="menu-key">Strg+O</span>
                </button>
                <button
                  className="n-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    void saveNero();
                  }}
                >
                  <Save size={15} /> Speichern <span className="menu-key">Strg+S</span>
                </button>
                <div className="n-menu-sep" />
                <button
                  className="n-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    void exportXlsxFile();
                  }}
                >
                  <FileSpreadsheet size={15} /> Als XLSX exportieren
                </button>
                <button
                  className="n-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    void exportCsvFile();
                  }}
                >
                  <FileText size={15} /> Als CSV exportieren (aktives Blatt)
                </button>
                <button
                  className="n-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    void exportOdsFile();
                  }}
                >
                  <FileSpreadsheet size={15} /> Als ODS exportieren (OpenDocument)
                </button>
                <button
                  className="n-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    setDialog({ type: 'print' });
                  }}
                >
                  <Printer size={15} /> Druckansicht / PDF-Export
                </button>
                <div className="n-menu-sep" />
                <button
                  className="n-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    setDialog({ type: 'password', mode: 'save' });
                  }}
                >
                  <Save size={15} /> Mit Passwort speichern …
                </button>
                {passwordProtected ? (
                  <button
                    className="n-menu-item"
                    onClick={() => {
                      setMenuOpen(false);
                      filePasswordRef.current = null;
                      setPasswordProtected(false);
                      void saveNero();
                    }}
                  >
                    <Save size={15} /> Schutz entfernen und ohne Passwort speichern
                  </button>
                ) : null}
                <div className="n-menu-sep" />
                <button
                  className="n-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    setAppearanceOpen(true);
                  }}
                >
                  <Palette size={15} /> Design & Hintergrund
                </button>
                <button
                  className="n-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    setDialog({ type: 'settings' });
                  }}
                >
                  <Settings size={15} /> Einstellungen
                </button>
                <button
                  className="n-menu-item"
                  onClick={() => {
                    setMenuOpen(false);
                    setDialog({ type: 'about' });
                  }}
                >
                  <Check size={15} /> Über NeroTabelle
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <div
        className="n-toolbar table-toolbar"
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) e.preventDefault();
        }}
      >
        <button className="n-btn sm" title="Neu (Strg+N)" onClick={newWorkbook}>
          <FilePlus size={15} />
        </button>
        <button className="n-btn sm" title="Öffnen (Strg+O)" onClick={() => void openFile()}>
          <FolderOpen size={15} />
        </button>
        <button className="n-btn sm" title="Speichern (Strg+S)" onClick={() => void saveNero()}>
          <Save size={15} />
        </button>
        <span className="n-sep" />
        <button className="n-btn sm icon" title="Rückgängig (Strg+Z)" disabled={!pastRef.current.length} onClick={undo}>
          <Undo2 size={15} />
        </button>
        <button className="n-btn sm icon" title="Wiederholen (Strg+Y)" disabled={!futureRef.current.length} onClick={redo}>
          <Redo2 size={15} />
        </button>
        <span className="n-sep" />
        <button className={`n-btn sm icon${curStyle.bold ? ' active' : ''}`} title="Fett (Strg+B)" onClick={() => toggleStyleProp('bold')}>
          <Bold size={15} />
        </button>
        <button className={`n-btn sm icon${curStyle.italic ? ' active' : ''}`} title="Kursiv (Strg+I)" onClick={() => toggleStyleProp('italic')}>
          <Italic size={15} />
        </button>
        <button className={`n-btn sm icon${curStyle.underline ? ' active' : ''}`} title="Unterstrichen (Strg+U)" onClick={() => toggleStyleProp('underline')}>
          <Underline size={15} />
        </button>
        <label className="color-btn" title="Schriftfarbe">
          <span className="color-btn-a">A</span>
          <input
            type="color"
            value={curStyle.color ?? '#e7f0ea'}
            onChange={(e) => setStyleProp({ color: e.target.value })}
          />
        </label>
        <label className="color-btn fill-color-btn" title="Füllfarbe">
          <span className="color-btn-a">▣</span>
          <input
            type="color"
            value={curStyle.bg ?? '#18231f'}
            onChange={(e) => setStyleProp({ bg: e.target.value })}
          />
        </label>
        <button className="n-btn sm" title="Füllfarbe entfernen" onClick={() => setStyleProp({ bg: undefined })}>
          Ohne Füllung
        </button>
        <span className="n-sep" />
        <button className={`n-btn sm icon${curStyle.align === 'left' ? ' active' : ''}`} title="Linksbündig" onClick={() => setStyleProp({ align: 'left' })}>
          <AlignLeft size={15} />
        </button>
        <button className={`n-btn sm icon${curStyle.align === 'center' ? ' active' : ''}`} title="Zentriert" onClick={() => setStyleProp({ align: 'center' })}>
          <AlignCenter size={15} />
        </button>
        <button className={`n-btn sm icon${curStyle.align === 'right' ? ' active' : ''}`} title="Rechtsbündig" onClick={() => setStyleProp({ align: 'right' })}>
          <AlignRight size={15} />
        </button>
        <button className={`n-btn sm icon${curStyle.wrap ? ' active' : ''}`} title="Textumbruch" onClick={() => toggleStyleProp('wrap')}>
          ↵
        </button>
        <select
          className="n-select sm"
          title="Zahlenformat"
          value={curStyle.numFmt ?? 'general'}
          onChange={(e) => setStyleProp({ numFmt: e.target.value === 'general' ? undefined : (e.target.value as NumFmt) })}
        >
          {NUMFMT_LABELS.map((n) => (
            <option key={n.value} value={n.value}>
              {n.label}
            </option>
          ))}
        </select>
        <select
          className="n-select sm"
          title="Rahmen"
          value={curStyle.border ?? 'none'}
          onChange={(e) => setStyleProp({ border: e.target.value === 'none' ? undefined : (e.target.value as CellStyle['border']) })}
        >
          <option value="none">Kein Rahmen</option>
          <option value="all">Alle Rahmen</option>
          <option value="outer">Außenrahmen</option>
          <option value="bottom">Untere Linie</option>
          <option value="top">Obere Linie</option>
          <option value="left">Linke Linie</option>
          <option value="right">Rechte Linie</option>
        </select>
        <span className="n-sep" />
        <button
          className="n-btn sm"
          title="Zeile oberhalb einfügen"
          onClick={() => {
            const b = selectionBounds();
            applyWorkbook((draft) => insertRows(draft, draft.activeSheet, b.r1, 1));
            toast('Zeile eingefügt');
            focusGrid();
          }}
        >
          <Plus size={13} /> Zeile
        </button>
        <button
          className="n-btn sm"
          title="Markierte Zeilen löschen"
          onClick={() => {
            const b = selectionBounds();
            applyWorkbook((draft) => deleteRows(draft, draft.activeSheet, b.r1, b.r2 - b.r1 + 1));
            toast('Zeile(n) gelöscht');
            setSel({ col: 0, row: 0 }, { col: 0, row: 0 });
            focusGrid();
          }}
        >
          <Trash2 size={13} /> Zeile
        </button>
        <button
          className="n-btn sm"
          title="Spalte links einfügen"
          onClick={() => {
            const b = selectionBounds();
            applyWorkbook((draft) => insertCols(draft, draft.activeSheet, b.c1, 1));
            toast('Spalte eingefügt');
            focusGrid();
          }}
        >
          <Plus size={13} /> Spalte
        </button>
        <button
          className="n-btn sm"
          title="Markierte Spalten löschen"
          onClick={() => {
            const b = selectionBounds();
            applyWorkbook((draft) => deleteCols(draft, draft.activeSheet, b.c1, b.c2 - b.c1 + 1));
            toast('Spalte(n) gelöscht');
            setSel({ col: 0, row: 0 }, { col: 0, row: 0 });
            focusGrid();
          }}
        >
          <Trash2 size={13} /> Spalte
        </button>
        <button
          className="n-btn sm"
          title="Markierte Zellen verbinden"
          onClick={() => {
            const b = selectionBounds();
            if (b.c1 === b.c2 && b.r1 === b.r2) {
              toast('Bitte mehrere Zellen markieren.', 'info');
              return;
            }
            applyWorkbook((draft) => mergeSelection(draft, draft.activeSheet, b));
            toast('Zellen verbunden');
            focusGrid();
          }}
        >
          Verbinden
        </button>
        <button
          className="n-btn sm"
          title="Verbindung trennen"
          onClick={() => {
            const b = selectionBounds();
            applyWorkbook((draft) => unmergeSelection(draft, draft.activeSheet, b));
            focusGrid();
          }}
        >
          Trennen
        </button>
        <span className="n-sep" />
        <button className="n-btn sm" title="Sortieren" onClick={() => setDialog({ type: 'sort' })}>
          <Table size={13} /> Sortieren
        </button>
        <button className={`n-btn sm${sheet.filter ? ' active' : ''}`} title="Automatisch filtern" onClick={() => setDialog({ type: 'filter' })}>
          <Filter size={13} /> Filtern
        </button>
        <button className="n-btn sm" title="Bedingte Formatierung" onClick={() => setDialog({ type: 'conditional' })}>
          Bedingte Format.
        </button>
        <button className="n-btn sm" title="Datenvalidierung" onClick={() => setDialog({ type: 'validation' })}>
          Validierung
        </button>
        <button className="n-btn sm" title="Pivot-Tabelle erstellen" onClick={() => setDialog({ type: 'pivot' })}>
          Pivot
        </button>
        <button className="n-btn sm" title="Diagramm einfügen" onClick={openChartDialog}>
          <BarChart3 size={13} /> Diagramm
        </button>
        <button className="n-btn sm" title="Diagramm aus .nerochart.json einfügen" onClick={() => void importChartFile()}>
          <Download size={13} /> Diagramm laden
        </button>
        <span className="n-sep" />
        <input
          key={`${selection.anchor.col}:${selection.anchor.row}:${curStyle.customNumFmt ?? ''}`}
          className="n-input custom-fmt-input"
          title="Benutzerdefiniertes Zahlenformat (z. B. #.##0,00 &quot;€&quot; oder 0.0%)"
          placeholder="Eigenes Format …"
          defaultValue={curStyle.customNumFmt ?? ''}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v !== (curStyle.customNumFmt ?? '')) setStyleProp({ customNumFmt: v || undefined });
          }}
        />
        <span className="n-sep" />
        <button className="n-btn sm" title="Namensmanager für benannte Bereiche" onClick={() => setDialog({ type: 'names' })}>
          Namen
        </button>
        <button className="n-btn sm" title="Zeilen/Spalten fixieren" onClick={() => setDialog({ type: 'freeze' })}>
          Fixieren
        </button>
        <button
          className={`n-btn sm${sheet.protected ? ' active' : ''}`}
          title="Blattschutz ein-/ausschalten"
          onClick={toggleProtection}
        >
          Schutz
        </button>
        <button className="n-btn sm" title="Zielwertsuche" onClick={() => setDialog({ type: 'goal' })}>
          Zielwert
        </button>
        <button className="n-btn sm" title="Szenariomanager" onClick={() => setDialog({ type: 'scenarios' })}>
          Szenarien
        </button>
        <button className="n-btn sm" title="Prognose (lineare Regression)" onClick={() => setDialog({ type: 'forecast' })}>
          Prognose
        </button>
        <button className="n-btn sm" title="Automatische Datenanalyse und Sparklines" onClick={() => setDialog({ type: 'analysis' })}>
          Analyse
        </button>
        <button className="n-btn sm" title="Daten bereinigen" onClick={() => setDialog({ type: 'clean' })}>
          Bereinigen
        </button>
        <button className="n-btn sm" title="Blitzvorschau (Flash Fill)" onClick={() => setDialog({ type: 'flashfill' })}>
          Blitzvorschau
        </button>
        <button className="n-btn sm" title="AutoAusfüllen (Reihen)" onClick={() => setDialog({ type: 'autofill' })}>
          AutoAusfüllen
        </button>
        <button className="n-btn sm" title="Funktionsassistent und Text zu Formel" onClick={() => setDialog({ type: 'functions' })}>
          fx Assistent
        </button>
      </div>

      <div className="formula-bar">
        <span className="formula-ref">{cellRef(selection.anchor.col, selection.anchor.row)}</span>
        <button type="button" className="formula-fx" title="Funktionsassistent öffnen" onClick={() => setDialog({ type: 'functions' })}>
          fx
        </button>
        <input
          className="formula-input"
          value={formulaBarValue}
          placeholder="Wert oder Formel eingeben (z. B. =SUMME(A1:A10))"
          spellCheck={false}
          onChange={(e) => {
            const val = e.target.value;
            if (!editingRef.current) {
              const a = selRef.current.anchor;
              setEditingBoth({ col: a.col, row: a.row, value: val, source: 'bar' });
            } else {
              setEditingBoth({ ...editingRef.current, value: val, source: 'bar' });
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (editingRef.current) {
                const ok = commitEdit(0, 1);
                if (ok) focusGrid();
              } else {
                moveActive(selRef.current.anchor.col, selRef.current.anchor.row, 0, 1, false);
                focusGrid();
              }
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancelEdit();
            } else if (e.key === 'Tab') {
              e.preventDefault();
              if (editingRef.current) commitEdit(e.shiftKey ? -1 : 1, 0);
            }
          }}
        />
        <span className="formula-result n-muted n-small" title="Berechnetes Ergebnis">
          {activeValue.t === 'error' ? activeValue.v : activeValue.t === 'empty' ? '' : ''}
        </span>
      </div>

      <div
        className="table-area"
        ref={gridRef}
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onFocus={() => {
          gridFocusedRef.current = true;
        }}
        onBlur={() => {
          gridFocusedRef.current = false;
        }}
        onMouseDown={(e) => {
          // Klicks auf leere Fläche sollen den Fokus im Grid halten
          if ((e.target as HTMLElement).closest('.chart-box')) return;
        }}
      >
        <Grid
          wb={wb}
          ctx={ctx}
          sheetIndex={sheetIndex}
          anchor={selection.anchor}
          focus={selection.focus}
          onSelect={handleSelect}
          editing={editing}
          onEditingValue={onEditingValue}
          onCommitEdit={(dx, dy) => {
            const ok = commitEdit(dx ?? 0, dy ?? 0);
            if (!ok) {
              // Fehler: Bearbeitung fortführen
              focusGrid();
            }
          }}
          onCancelEdit={cancelEdit}
          onStartEdit={(c, r, initial) => startEdit(c, r, initial, 'cell')}
          onColWidth={(c, width) =>
            applyWorkbook((draft) => {
              draft.sheets[draft.activeSheet].colWidths[String(c)] = width;
            })
          }
          onRowHeight={(r, height) =>
            applyWorkbook((draft) => {
              draft.sheets[draft.activeSheet].rowHeights[String(r)] = height;
            })
          }
          conditional={conditional}
          onChartMove={(id, x, y) =>
            applyWorkbook(
              (draft) => {
                const ch = draft.sheets[draft.activeSheet].charts.find((c) => c.id === id);
                if (ch) {
                  ch.x = x;
                  ch.y = y;
                }
              },
              { history: false },
            )
          }
          onChartResize={(id, w, h) =>
            applyWorkbook(
              (draft) => {
                const ch = draft.sheets[draft.activeSheet].charts.find((c) => c.id === id);
                if (ch) {
                  ch.w = w;
                  ch.h = h;
                }
              },
              { history: false },
            )
          }
          onChartDelete={(id) =>
            applyWorkbook((draft) => {
              const s = draft.sheets[draft.activeSheet];
              s.charts = s.charts.filter((c) => c.id !== id);
            })
          }
          onChartExport={exportChart}
          onChartEdit={(chart) =>
            setDialog({
              type: 'chart',
              chartId: chart.id,
              range: chart.range ?? usedRange,
              chartType: chart.spec.type,
              title: chart.spec.title ?? '',
              firstRowHeader: chart.options?.firstRowHeader ?? true,
              firstColLabels: chart.options?.firstColLabels ?? true,
              dataLabels: !!chart.spec.dataLabels,
              trendline: !!chart.spec.trendline,
            })
          }
        />
      </div>

      <div className="sheet-tabs">
        <button className="sheet-add" title="Neues Tabellenblatt" onClick={onAddSheet}>
          <Plus size={14} />
        </button>
        {wb.sheets.map((s, i) => (
          <button
            key={s.id}
            className={`sheet-tab${i === sheetIndex ? ' active' : ''}${s.protected ? ' protected' : ''}`}
            style={s.tabColor ? { boxShadow: `inset 0 2px 0 ${s.tabColor}` } : undefined}
            onClick={() => switchSheet(i)}
            onDoubleClick={() => setDialog({ type: 'sheet', mode: 'rename' })}
            title={`${s.name}${s.group ? ` · Gruppe: ${s.group}` : ''}${s.protected ? ' · geschützt' : ''}${s.freezeRows || s.freezeCols ? ' · fixiert' : ''} – Doppelklick zum Umbenennen`}
          >
            {s.name}
          </button>
        ))}
        <div className="sheet-tabs-right">
          <button className="n-btn sm ghost" title="Blatt umbenennen" onClick={() => setDialog({ type: 'sheet', mode: 'rename' })}>
            Umbenennen
          </button>
          <button className="n-btn sm ghost" title="Blattoptionen (Farbe, Gruppe, verschieben, duplizieren)" onClick={() => setDialog({ type: 'sheetopts' })}>
            Optionen
          </button>
          <button
            className="n-btn sm ghost"
            title="Aktives Blatt löschen"
            disabled={wb.sheets.length <= 1}
            onClick={() => setDialog({ type: 'sheet', mode: 'delete' })}
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      <footer className="n-statusbar">
        <span className="mono-cell">{cellRef(selection.anchor.col, selection.anchor.row)}</span>
        <span>
          {selectionRangeText() !== cellRef(selection.anchor.col, selection.anchor.row)
            ? `Bereich: ${selectionRangeText()}`
            : `Blatt: ${sheet.name}`}
        </span>
        <span className="grow" />
        {stats.count > 0 ? (
          <>
            <span>Summe: {stats.sum.toLocaleString('de-DE', { maximumFractionDigits: 6 })}</span>
            <span>Mittelwert: {stats.avg != null ? stats.avg.toLocaleString('de-DE', { maximumFractionDigits: 6 }) : '–'}</span>
            <span>Anzahl: {stats.count}</span>
            <span>Min: {stats.min != null ? stats.min.toLocaleString('de-DE', { maximumFractionDigits: 6 }) : '–'}</span>
            <span>Max: {stats.max != null ? stats.max.toLocaleString('de-DE', { maximumFractionDigits: 6 }) : '–'}</span>
          </>
        ) : (
          <span>{sheet.hiddenRows.length ? `${sheet.hiddenRows.length} gefilterte Zeile(n)` : 'Bereit'}</span>
        )}
        {sheet.protected ? <span className="n-badge warn">Blattschutz</span> : null}
        {(sheet.freezeRows || sheet.freezeCols) ? (
          <span className="n-badge">Fixiert: {sheet.freezeRows || 0} Z / {sheet.freezeCols || 0} S</span>
        ) : null}
        {sheet.group ? <span className="n-badge">Gruppe: {sheet.group}</span> : null}
        {passwordProtected ? <span className="n-badge warn">Passwortschutz</span> : null}
        {!host.isDesktop ? <span className="n-badge">{host.platform === 'android' ? 'Android' : 'Web'}</span> : null}
        <span>v{APP_VERSION}</span>
      </footer>

      {/* ------------------------- Dialoge ------------------------- */}
      {dialog?.type === 'chart' ? (
        <ChartDialog
          wb={wb}
          sheetIndex={sheetIndex}
          initial={dialog}
          onChange={setDialog}
          onCancel={() => setDialog(null)}
          onApply={() => applyChart(dialog)}
        />
      ) : null}
      {dialog?.type === 'sort' ? (
        <SortDialog
          wb={wb}
          sheetIndex={sheetIndex}
          initialRange={selectionRangeText() !== cellRef(selection.anchor.col, selection.anchor.row) ? selectionRangeText() : usedRange}
          onCancel={() => setDialog(null)}
          onApply={(opts) => {
            const bounds = parseRangeBounds(opts.range);
            if (!bounds) {
              toast('Ungültiger Bereich (Beispiel: A1:D20).', 'err');
              return;
            }
            if (opts.columnOffset < 0 || bounds.c1 + opts.columnOffset > bounds.c2) {
              toast('Spalte liegt außerhalb des Bereichs.', 'err');
              return;
            }
            applyWorkbook((draft) =>
              sortRangeValues(draft, draft.activeSheet, bounds, bounds.c1 + opts.columnOffset, opts.ascending, opts.header),
            );
            setDialog(null);
            toast('Bereich sortiert');
            focusGrid();
          }}
        />
      ) : null}
      {dialog?.type === 'filter' ? (
        <FilterDialog
          wb={wb}
          sheetIndex={sheetIndex}
          initialRange={sheet.filter?.range ?? (selectionRangeText() !== cellRef(selection.anchor.col, selection.anchor.row) ? selectionRangeText() : usedRange)}
          currentFilter={sheet.filter ?? null}
          onCancel={() => setDialog(null)}
          onApply={(f) => {
            const res = applyFilter(wbRef.current, sheetIndex, f);
            applyWorkbook(() => res);
            setDialog(null);
            const hidden = wbRef.current.sheets[sheetIndex]?.hiddenRows.length ?? 0;
            toast(hidden ? `${hidden} Zeile(n) ausgeblendet` : 'Filter aktiv – alle Zeilen sichtbar');
            focusGrid();
          }}
          onClear={() => {
            applyWorkbook((draft) => clearFilter(draft, draft.activeSheet));
            setDialog(null);
            toast('Filter entfernt');
            focusGrid();
          }}
        />
      ) : null}
      {dialog?.type === 'conditional' ? (
        <ConditionalDialog
          sheet={sheet}
          initialRange={selectionRangeText() !== cellRef(selection.anchor.col, selection.anchor.row) ? selectionRangeText() : usedRange}
          onAdd={(rule) => {
            const bounds = parseRangeBounds(rule.range);
            if (!bounds) {
              toast('Ungültiger Bereich (Beispiel: A1:A20).', 'err');
              return;
            }
            applyWorkbook((draft) => {
              addConditionalRule(draft.sheets[draft.activeSheet], rule);
            });
            toast('Regel hinzugefügt');
          }}
          onDelete={(id) => {
            applyWorkbook((draft) => {
              const s = draft.sheets[draft.activeSheet];
              s.conditionals = s.conditionals.filter((r) => r.id !== id);
            });
            toast('Regel gelöscht');
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.type === 'validation' ? (
        <ValidationDialog
          sheet={sheet}
          initialRange={selectionRangeText() !== cellRef(selection.anchor.col, selection.anchor.row) ? selectionRangeText() : cellRef(selection.anchor.col, selection.anchor.row)}
          onAdd={(rule) => {
            const bounds = parseRangeBounds(rule.range);
            if (!bounds) {
              toast('Ungültiger Bereich (Beispiel: A2:A100).', 'err');
              return;
            }
            applyWorkbook((draft) => {
              addValidationRule(draft.sheets[draft.activeSheet], rule);
            });
            toast('Validierungsregel hinzugefügt');
          }}
          onDelete={(id) => {
            applyWorkbook((draft) => {
              const s = draft.sheets[draft.activeSheet];
              s.validations = s.validations.filter((r) => r.id !== id);
            });
            toast('Regel gelöscht');
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.type === 'pivot' ? (
        <PivotDialog
          wb={wb}
          sheetIndex={sheetIndex}
          initialRange={usedRange}
          onCancel={() => setDialog(null)}
          onApply={(cfg) => {
            const bounds = parseRangeBounds(cfg.range);
            if (!bounds) {
              toast('Ungültiger Bereich (Beispiel: A1:D50).', 'err');
              return;
            }
            const fields = pivotFieldsFromRange(wbRef.current, sheetIndex, cfg.range);
            if (!fields.rows.length) {
              toast('Der Bereich enthält keine Datenzeilen.', 'err');
              return;
            }
            const result = computePivot(fields.rows, {
              rowField: cfg.rowField,
              colField: cfg.colField,
              valueField: cfg.valueField,
              agg: cfg.agg,
            });
            let newIndex = -1;
            applyWorkbook((draft) => {
              newIndex = addPivotSheet(draft, 'Pivot', result, {
                rowField: cfg.rowField,
                colField: cfg.colField,
                valueField: cfg.valueField,
                agg: cfg.agg,
              });
              draft.activeSheet = newIndex;
            });
            setDialog(null);
            setSel({ col: 0, row: 0 }, { col: 0, row: 0 });
            toast('Pivot-Tabelle auf neuem Blatt erstellt');
          }}
        />
      ) : null}
      {dialog?.type === 'print' ? (
        <PrintDialog
          initialHtml={workbookToPrintHtml(wb, { gridlines: true })}
          onCancel={() => setDialog(null)}
          onPdf={(gridlines) => {
            void exportPdf(gridlines);
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.type === 'settings' ? (
        <SettingsDialog
          settings={settings}
          onCancel={() => setDialog(null)}
          onSave={async (patch) => {
            const next = await updateSettings(patch);
            setSettings(next);
            applyTheme(next);
            setDialog(null);
            toast('Einstellungen gespeichert');
          }}
        />
      ) : null}
      {dialog?.type === 'about' ? (
        <Modal
          title="Über NeroTabelle"
          onClose={() => setDialog(null)}
          footer={
            <button className="n-btn primary" onClick={() => setDialog(null)}>
              Schließen
            </button>
          }
        >
          <div className="n-row">
            <span className="n-logo">N</span>
            <div>
              <div style={{ fontWeight: 700, fontSize: 16 }}>NeroTabelle {APP_VERSION}</div>
              <div className="n-muted n-small">Teil des NERO ECOSYSTEM – lokal, offline, ohne Cloud.</div>
            </div>
          </div>
          <p className="n-small n-muted" style={{ margin: 0 }}>
            Tabellenkalkulation 2.0 mit erweiterter Formel-Engine (deutsche und englische Funktionsnamen, dynamische Arrays mit
            Spill, Finanz-, Statistik-, Datenbank- und Textfunktionen), Namensmanager, Blattschutz und Fixierung, benutzerdefinierten
            Zahlenformaten, Zielwertsuche, Szenarien, Prognose, automatischer Datenanalyse, Sparklines, Diagrammen, Pivot-Tabellen,
            Datenvalidierung und bedingter Formatierung. Dateiformate: .nerotabelle (nativ, optional verschlüsselt), .xlsx, .ods
            (Import/Export), .csv, .tsv, .json, .xml, PDF. Das alte binäre .xls-Format wird nicht unterstützt.
          </p>
        </Modal>
      ) : null}
      {dialog?.type === 'autosave' ? (
        <Modal
          title="Automatische Sicherung gefunden"
          onClose={() => setDialog(null)}
          footer={
            <>
              <button
                className="n-btn danger"
                onClick={() => {
                  void (async () => {
                    const list = await listAutosaves('nerotabelle');
                    if (list.length) await clearAutosave('nerotabelle', list[0].docId).catch(() => undefined);
                    setDialog(null);
                    toast('Sicherung verworfen', 'info');
                  })();
                }}
              >
                Verwerfen
              </button>
              <button
                className="n-btn primary"
                onClick={() => {
                  void (async () => {
                    const list = await listAutosaves('nerotabelle');
                    const info = list[0];
                    if (!info) {
                      setDialog(null);
                      return;
                    }
                    const data = await readAutosave('nerotabelle', info.docId);
                    setDialog(null);
                    if (!data) {
                      toast('Sicherung konnte nicht gelesen werden.', 'err');
                      return;
                    }
                    await openBytes(data.name, data.data, undefined, { keepDirty: true, docId: info.docId });
                    toast('Sicherung wiederhergestellt – bitte speichern.');
                  })();
                }}
              >
                Wiederherstellen
              </button>
            </>
          }
        >
          <p style={{ margin: 0 }}>
            Es gibt eine nicht gespeicherte Sicherung <strong>{dialog.name}</strong> vom{' '}
            {new Date(dialog.updatedAt).toLocaleString('de-DE')}.
          </p>
          <p className="n-small n-muted" style={{ margin: 0 }}>
            Beim Wiederherstellen wird der letzte automatisch gesicherte Stand geladen. Sie können ihn anschließend als
            Datei speichern.
          </p>
        </Modal>
      ) : null}
      {dialog?.type === 'sheet' ? (
        <SheetDialog
          mode={dialog.mode}
          sheetName={sheet.name}
          canDelete={wb.sheets.length > 1}
          onCancel={() => setDialog(null)}
          onConfirm={(newName) => {
            if (dialog.mode === 'rename' && newName != null) {
              let err: string | null = null;
              applyWorkbook((draft) => {
                err = renameSheet(draft, draft.activeSheet, newName);
              });
              if (err) {
                toast(err as string, 'err');
                return;
              }
              toast('Blatt umbenannt');
            } else if (dialog.mode === 'delete') {
              applyWorkbook((draft) => deleteSheet(draft, draft.activeSheet));
              setSel({ col: 0, row: 0 }, { col: 0, row: 0 });
              toast('Blatt gelöscht');
            }
            setDialog(null);
            focusGrid();
          }}
        />
      ) : null}

      {dialog?.type === 'names' ? (
        <NamesDialog
          wb={wb}
          sheetIndex={sheetIndex}
          selection={boundsOfSelection(selection.anchor, selection.focus)}
          onUpsert={handleNamedUpsert}
          onDelete={handleNamedDelete}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.type === 'freeze' ? (
        <FreezeDialog
          sheet={sheet}
          onApply={(rows, cols) => {
            applyWorkbook((draft) => {
              const sh = draft.sheets[draft.activeSheet];
              sh.freezeRows = rows;
              sh.freezeCols = cols;
            });
            toast(rows || cols ? `Fixiert: ${rows} Zeile(n), ${cols} Spalte(n)` : 'Fixierung aufgehoben');
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.type === 'goal' ? (
        <GoalSeekDialog
          initialInput={cellRef(selection.anchor.col, selection.anchor.row)}
          initialTarget={
            selection.anchor.col !== selection.focus.col || selection.anchor.row !== selection.focus.row
              ? cellRef(selection.focus.col, selection.focus.row)
              : cellRef(selection.anchor.col, selection.anchor.row)
          }
          onSolve={handleGoalSolve}
          onApplyValue={handleGoalApply}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.type === 'scenarios' ? (
        <ScenarioDialog
          wb={wb}
          sheetIndex={sheetIndex}
          selection={boundsOfSelection(selection.anchor, selection.focus)}
          onSave={handleScenarioSave}
          onApply={handleScenarioApply}
          onDelete={handleScenarioDelete}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.type === 'forecast' ? (
        <ForecastDialog
          wb={wb}
          sheetIndex={sheetIndex}
          initialYRange={usedRange}
          activeRef={cellRef(selection.anchor.col, selection.anchor.row)}
          onInsertFormula={handleForecastFormula}
          onInsertSeries={handleForecastSeries}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.type === 'analysis' ? (
        <AnalysisDialog
          wb={wb}
          sheetIndex={sheetIndex}
          initialRange={
            selectionRangeText() !== cellRef(selection.anchor.col, selection.anchor.row) ? selectionRangeText() : usedRange
          }
          onInsertChart={handleInsertRecommendedChart}
          onAddSparkline={handleAddSparkline}
          onRemoveSparkline={handleRemoveSparkline}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.type === 'clean' ? (
        <CleanDialog
          initialRange={
            selectionRangeText() !== cellRef(selection.anchor.col, selection.anchor.row) ? selectionRangeText() : usedRange
          }
          onApply={handleClean}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.type === 'flashfill' ? (
        <FlashFillDialog
          wb={wb}
          sheetIndex={sheetIndex}
          initialSourceRange={
            selectionRangeText() !== cellRef(selection.anchor.col, selection.anchor.row) ? selectionRangeText() : usedRange
          }
          activeRef={cellRef(selection.anchor.col, selection.anchor.row)}
          onApply={handleFlashFill}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.type === 'autofill' ? (
        <AutofillDialog
          initialRange={
            selectionRangeText() !== cellRef(selection.anchor.col, selection.anchor.row) ? selectionRangeText() : usedRange
          }
          onApply={handleAutofill}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.type === 'functions' ? (
        <FunctionAssistantDialog
          activeRef={cellRef(selection.anchor.col, selection.anchor.row)}
          onInsert={handleFunctionInsert}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.type === 'sheetopts' ? (
        <SheetOptionsDialog
          sheet={sheet}
          canMoveLeft={sheetIndex > 0}
          canMoveRight={sheetIndex < wb.sheets.length - 1}
          onSave={handleSheetOptionsSave}
          onMove={handleSheetMove}
          onDuplicate={handleSheetDuplicate}
          onDelete={handleSheetOptionsDelete}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.type === 'password' ? (
        <PasswordDialog
          mode={dialog.mode}
          fileName={dialog.fileName}
          error={dialog.error}
          onConfirm={(pw) => void handlePasswordConfirm(pw)}
          onCancel={() => {
            if (dialog.mode === 'open') setPendingOpen(null);
            setDialog(null);
          }}
        />
      ) : null}

      <AppearanceDialog open={appearanceOpen} onClose={() => setAppearanceOpen(false)} />

      <div className="n-toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`n-toast${t.kind === 'err' ? ' err' : t.kind === 'info' ? '' : ''}`}>
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );

  /* ------------------------- Diagrammdatei laden ------------------------- */

  async function importChartFile() {
    try {
      const file = await host.openFile({ extensions: ['json'] });
      if (!file) return;
      let spec: ChartSpec | null = null;
      try {
        const parsed = JSON.parse(new TextDecoder().decode(file.data));
        if (parsed && typeof parsed === 'object' && Array.isArray(parsed.labels) && Array.isArray(parsed.series)) {
          spec = makeChartSpec(parsed as Partial<ChartSpec>);
        }
      } catch {
        spec = null;
      }
      if (!spec) {
        toast('Keine gültige .nerochart.json-Diagrammdatei.', 'err');
        return;
      }
      applyWorkbook((draft) => {
        const s = draft.sheets[draft.activeSheet];
        const offset = s.charts.length * 24;
        s.charts.push({ id: uid('chart'), spec: spec as ChartSpec, x: 90 + offset, y: 60 + offset, w: 540, h: 340 });
      });
      toast('Diagramm geladen');
    } catch (e) {
      toast(`Diagramm konnte nicht geladen werden: ${e instanceof Error ? e.message : String(e)}`, 'err');
    }
  }
}

/* ================================================================== */
/* Dialoge                                                             */
/* ================================================================== */

function ChartDialog(props: {
  wb: Workbook;
  sheetIndex: number;
  initial: Extract<DialogState, { type: 'chart' }>;
  onChange: (d: DialogState) => void;
  onCancel: () => void;
  onApply: () => void;
}) {
  const { wb, sheetIndex, initial, onChange } = props;
  const bounds = parseRangeBounds(initial.range);
  let preview: string | null = null;
  if (bounds) {
    try {
      const spec = buildChartSpec(wb, sheetIndex, bounds, {
        type: initial.chartType,
        title: initial.title,
        firstRowHeader: initial.firstRowHeader,
        firstColLabels: initial.firstColLabels,
        dataLabels: initial.dataLabels,
        trendline: initial.trendline,
      });
      if (spec.labels.length) preview = chartToSvg(spec, { width: 520, height: 270 });
    } catch {
      preview = null;
    }
  }
  return (
    <Modal
      title={initial.chartId ? 'Diagramm bearbeiten' : 'Diagramm einfügen'}
      onClose={props.onCancel}
      wide
      footer={
        <>
          <button className="n-btn" onClick={props.onCancel}>
            Abbrechen
          </button>
          <button className="n-btn primary" onClick={props.onApply} disabled={!preview}>
            {initial.chartId ? 'Übernehmen' : 'Einfügen'}
          </button>
        </>
      }
    >
      <div className="chart-dialog-grid">
        <div className="n-col">
          <div className="n-field">
            <label>Datenbereich</label>
            <input
              className="n-input"
              value={initial.range}
              placeholder="z. B. A1:C6"
              onChange={(e) => onChange({ ...initial, range: e.target.value.toUpperCase() })}
            />
          </div>
          <div className="n-field">
            <label>Titel</label>
            <input
              className="n-input"
              value={initial.title}
              placeholder="Diagrammtitel (optional)"
              onChange={(e) => onChange({ ...initial, title: e.target.value })}
            />
          </div>
          <div className="n-field">
            <label>Diagrammtyp</label>
            <div className="n-row chart-type-row">
              {CHART_TYPES.map((ct) => (
                <button
                  key={ct.id}
                  className={`n-btn sm${initial.chartType === ct.id ? ' active' : ''}`}
                  onClick={() => onChange({ ...initial, chartType: ct.id })}
                >
                  {ct.name}
                </button>
              ))}
            </div>
          </div>
          <label className="check-row">
            <input
              type="checkbox"
              checked={initial.firstRowHeader}
              onChange={(e) => onChange({ ...initial, firstRowHeader: e.target.checked })}
            />
            Erste Zeile als Kopfzeile (Reihennamen)
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={initial.firstColLabels}
              onChange={(e) => onChange({ ...initial, firstColLabels: e.target.checked })}
            />
            Erste Spalte als Beschriftung
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={!!initial.dataLabels}
              onChange={(e) => onChange({ ...initial, dataLabels: e.target.checked })}
            />
            Datenbeschriftungen anzeigen
          </label>
          <label className="check-row">
            <input
              type="checkbox"
              checked={!!initial.trendline}
              onChange={(e) => onChange({ ...initial, trendline: e.target.checked })}
            />
            Lineare Trendlinie anzeigen
          </label>
          {initial.chartType === 'scatter' ? (
            <div className="n-small n-muted">
              Streudiagramm: Die erste Spalte (Zahlen) wird als X-Achse verwendet, die übrigen Zahlen spalten als Punkte.
            </div>
          ) : null}
          {!preview ? <div className="n-small n-muted">Der gewählte Bereich enthält keine darstellbaren Daten.</div> : null}
        </div>
        <div className="chart-preview" style={{ color: 'var(--text)' }}>
          {preview ? <div dangerouslySetInnerHTML={{ __html: preview }} /> : <div className="n-empty">Keine Vorschau</div>}
        </div>
      </div>
    </Modal>
  );
}

function SortDialog(props: {
  wb: Workbook;
  sheetIndex: number;
  initialRange: string;
  onCancel: () => void;
  onApply: (opts: { range: string; columnOffset: number; ascending: boolean; header: boolean }) => void;
}) {
  const [range, setRange] = useState(props.initialRange);
  const [header, setHeader] = useState(true);
  const [columnOffset, setColumnOffset] = useState(0);
  const [ascending, setAscending] = useState(true);
  const bounds = parseRangeBounds(range);
  const cols: { value: number; label: string }[] = [];
  if (bounds) {
    for (let c = bounds.c1; c <= Math.min(bounds.c2, bounds.c1 + 39); c++) {
      let label = colToLetters(c);
      if (header) {
        const ctx = createContext(props.wb);
        const v = evalCell(ctx, props.sheetIndex, c, bounds.r1);
        const t = v.t === 'empty' ? '' : v.t === 'string' ? v.v : String(v.t === 'number' ? v.v : '');
        if (t) label = `${colToLetters(c)} – ${t}`;
      }
      cols.push({ value: c - bounds.c1, label });
    }
  }
  return (
    <Modal
      title="Sortieren"
      onClose={props.onCancel}
      footer={
        <>
          <button className="n-btn" onClick={props.onCancel}>
            Abbrechen
          </button>
          <button
            className="n-btn primary"
            disabled={!bounds || cols.length === 0}
            onClick={() => props.onApply({ range, columnOffset, ascending, header })}
          >
            Sortieren
          </button>
        </>
      }
    >
      <div className="n-field">
        <label>Bereich</label>
        <input className="n-input" value={range} onChange={(e) => setRange(e.target.value.toUpperCase())} placeholder="z. B. A1:D20" />
      </div>
      <label className="check-row">
        <input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} />
        Erste Zeile ist Kopfzeile (nicht mitsortieren)
      </label>
      <div className="n-field">
        <label>Sortieren nach Spalte</label>
        <select className="n-select" value={columnOffset} onChange={(e) => setColumnOffset(Number(e.target.value))}>
          {cols.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <div className="n-row">
        <button className={`n-btn sm${ascending ? ' active' : ''}`} onClick={() => setAscending(true)}>
          Aufsteigend (A → Z, 0 → 9)
        </button>
        <button className={`n-btn sm${!ascending ? ' active' : ''}`} onClick={() => setAscending(false)}>
          Absteigend (Z → A, 9 → 0)
        </button>
      </div>
    </Modal>
  );
}

function FilterDialog(props: {
  wb: Workbook;
  sheetIndex: number;
  initialRange: string;
  currentFilter: FilterState | null;
  onCancel: () => void;
  onApply: (f: FilterState) => void;
  onClear: () => void;
}) {
  const cur = props.currentFilter;
  const [range, setRange] = useState(cur?.range ?? props.initialRange);
  const [headerRow, setHeaderRow] = useState(cur?.headerRow ?? true);
  const [column, setColumn] = useState(cur?.column ?? 0);
  const [op, setOp] = useState<FilterState['op']>(cur?.op ?? 'contains');
  const [value, setValue] = useState(cur?.value ?? '');
  const bounds = parseRangeBounds(range);
  const cols: { value: number; label: string }[] = [];
  if (bounds) {
    const ctx = createContext(props.wb);
    for (let c = bounds.c1; c <= Math.min(bounds.c2, bounds.c1 + 39); c++) {
      let label = colToLetters(c);
      if (headerRow) {
        const v = evalCell(ctx, props.sheetIndex, c, bounds.r1);
        const t = v.t === 'empty' ? '' : v.t === 'string' ? v.v : v.t === 'number' ? String(Math.round(v.v * 1e10) / 1e10) : '';
        if (t) label = `${colToLetters(c)} – ${t}`;
      }
      cols.push({ value: c - bounds.c1, label });
    }
  }
  const needValue = op !== 'empty' && op !== 'notEmpty';
  return (
    <Modal
      title="Automatisch filtern"
      onClose={props.onCancel}
      footer={
        <>
          {cur ? (
            <button className="n-btn danger" onClick={props.onClear}>
              Filter entfernen
            </button>
          ) : null}
          <span className="n-grow" />
          <button className="n-btn" onClick={props.onCancel}>
            Abbrechen
          </button>
          <button
            className="n-btn primary"
            disabled={!bounds || cols.length === 0}
            onClick={() => props.onApply({ range, headerRow, column, op, value: needValue ? value : '' })}
          >
            Anwenden
          </button>
        </>
      }
    >
      <div className="n-field">
        <label>Bereich</label>
        <input className="n-input" value={range} onChange={(e) => setRange(e.target.value.toUpperCase())} placeholder="z. B. A1:D20" />
      </div>
      <label className="check-row">
        <input type="checkbox" checked={headerRow} onChange={(e) => setHeaderRow(e.target.checked)} />
        Erste Zeile ist Kopfzeile
      </label>
      <div className="n-row">
        <div className="n-field n-grow">
          <label>Spalte</label>
          <select className="n-select" value={column} onChange={(e) => setColumn(Number(e.target.value))}>
            {cols.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div className="n-field n-grow">
          <label>Bedingung</label>
          <select className="n-select" value={op} onChange={(e) => setOp(e.target.value as FilterState['op'])}>
            <option value="contains">enthält</option>
            <option value="eq">ist gleich</option>
            <option value="neq">ist ungleich</option>
            <option value="gt">größer als</option>
            <option value="gte">größer oder gleich</option>
            <option value="lt">kleiner als</option>
            <option value="lte">kleiner oder gleich</option>
            <option value="empty">ist leer</option>
            <option value="notEmpty">ist nicht leer</option>
          </select>
        </div>
      </div>
      {needValue ? (
        <div className="n-field">
          <label>Wert</label>
          <input className="n-input" value={value} onChange={(e) => setValue(e.target.value)} placeholder="Filterwert" />
        </div>
      ) : null}
      <div className="n-small n-muted">Passende Zeilen bleiben sichtbar, alle anderen werden vorübergehend ausgeblendet. Mit „Filter entfernen“ erscheinen wieder alle Zeilen.</div>
    </Modal>
  );
}

function ConditionalDialog(props: {
  sheet: Workbook['sheets'][number];
  initialRange: string;
  onAdd: (rule: Omit<import('./types').ConditionalRule, 'id'>) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [range, setRange] = useState(props.initialRange);
  const [kind, setKind] = useState<import('./types').ConditionalRule['kind']>('gt');
  const [value, setValue] = useState('');
  const [value2, setValue2] = useState('');
  const [bg, setBg] = useState('#ffb020');
  const [color, setColor] = useState('#ffffff');
  const needSecond = kind === 'between';
  const needValue = kind !== 'duplicate';
  const add = () => {
    if (needValue && value.trim() === '') return;
    props.onAdd({
      range,
      kind,
      value: needValue ? value : undefined,
      value2: needSecond ? value2 : undefined,
      bg,
      color,
    });
  };
  const kindLabel: Record<string, string> = {
    gt: 'größer als',
    lt: 'kleiner als',
    eq: 'gleich',
    between: 'zwischen',
    contains: 'enthält Text',
    duplicate: 'Duplikate',
  };
  return (
    <Modal
      title="Bedingte Formatierung"
      onClose={props.onClose}
      wide
      footer={
        <>
          <button className="n-btn" onClick={props.onClose}>
            Schließen
          </button>
          <button className="n-btn primary" onClick={add}>
            Regel hinzufügen
          </button>
        </>
      }
    >
      <div className="n-row">
        <div className="n-field n-grow">
          <label>Bereich</label>
          <input className="n-input" value={range} onChange={(e) => setRange(e.target.value.toUpperCase())} placeholder="z. B. A2:A20" />
        </div>
        <div className="n-field n-grow">
          <label>Regel</label>
          <select className="n-select" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="gt">größer als</option>
            <option value="lt">kleiner als</option>
            <option value="eq">gleich</option>
            <option value="between">zwischen</option>
            <option value="contains">enthält Text</option>
            <option value="duplicate">Duplikate</option>
          </select>
        </div>
      </div>
      {needValue ? (
        <div className="n-row">
          <div className="n-field n-grow">
            <label>Wert</label>
            <input className="n-input" value={value} onChange={(e) => setValue(e.target.value)} placeholder="z. B. 100" />
          </div>
          {needSecond ? (
            <div className="n-field n-grow">
              <label>Bis Wert</label>
              <input className="n-input" value={value2} onChange={(e) => setValue2(e.target.value)} placeholder="z. B. 500" />
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="n-row">
        <div className="n-field">
          <label>Hintergrundfarbe</label>
          <input type="color" className="color-input" value={bg} onChange={(e) => setBg(e.target.value)} />
        </div>
        <div className="n-field">
          <label>Textfarbe</label>
          <input type="color" className="color-input" value={color} onChange={(e) => setColor(e.target.value)} />
        </div>
      </div>
      <div className="n-label">Vorhandene Regeln ({props.sheet.conditionals.length})</div>
      {props.sheet.conditionals.length === 0 ? (
        <div className="n-small n-muted">Noch keine Regeln.</div>
      ) : (
        <div className="rule-list">
          {props.sheet.conditionals.map((r) => (
            <div key={r.id} className="rule-item">
              <span className="color-dot" style={{ background: r.bg, borderColor: r.color }} />
              <span className="n-grow n-small">
                <strong>{r.range}</strong>: {kindLabel[r.kind]} {r.kind !== 'duplicate' ? `„${r.value}“${r.kind === 'between' ? ` – „${r.value2}“` : ''}` : ''}
              </span>
              <button className="n-btn sm danger icon" title="Regel löschen" onClick={() => props.onDelete(r.id)}>
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

function ValidationDialog(props: {
  sheet: Workbook['sheets'][number];
  initialRange: string;
  onAdd: (rule: Omit<import('./types').ValidationRule, 'id'>) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const [range, setRange] = useState(props.initialRange);
  const [kind, setKind] = useState<import('./types').ValidationRule['kind']>('list');
  const [options, setOptions] = useState('');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [allowBlank, setAllowBlank] = useState(true);
  const [message, setMessage] = useState('');
  const add = () => {
    if (kind === 'list' && options.trim() === '') return;
    props.onAdd({
      range,
      kind,
      options: kind === 'list' ? options : undefined,
      min: kind === 'textLength' || kind === 'whole' || kind === 'decimal' ? (min === '' ? undefined : Number(min)) : undefined,
      max: kind === 'textLength' || kind === 'whole' || kind === 'decimal' ? (max === '' ? undefined : Number(max)) : undefined,
      allowBlank,
      message: message.trim() || undefined,
    });
  };
  const kindLabel: Record<string, string> = {
    list: 'Liste',
    whole: 'Ganze Zahl',
    decimal: 'Dezimalzahl',
    textLength: 'Textlänge',
  };
  return (
    <Modal
      title="Datenvalidierung"
      onClose={props.onClose}
      wide
      footer={
        <>
          <button className="n-btn" onClick={props.onClose}>
            Schließen
          </button>
          <button className="n-btn primary" onClick={add}>
            Regel hinzufügen
          </button>
        </>
      }
    >
      <div className="n-row">
        <div className="n-field n-grow">
          <label>Bereich</label>
          <input className="n-input" value={range} onChange={(e) => setRange(e.target.value.toUpperCase())} placeholder="z. B. A2:A100" />
        </div>
        <div className="n-field n-grow">
          <label>Typ</label>
          <select className="n-select" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
            <option value="list">Liste (Auswahl)</option>
            <option value="whole">Ganze Zahl</option>
            <option value="decimal">Dezimalzahl</option>
            <option value="textLength">Textlänge</option>
          </select>
        </div>
      </div>
      {kind === 'list' ? (
        <div className="n-field">
          <label>Erlaubte Werte (durch Komma getrennt)</label>
          <input className="n-input" value={options} onChange={(e) => setOptions(e.target.value)} placeholder="z. B. Offen, In Arbeit, Erledigt" />
        </div>
      ) : (
        <div className="n-row">
          <div className="n-field n-grow">
            <label>Minimum</label>
            <input className="n-input" type="number" value={min} onChange={(e) => setMin(e.target.value)} placeholder="optional" />
          </div>
          <div className="n-field n-grow">
            <label>Maximum</label>
            <input className="n-input" type="number" value={max} onChange={(e) => setMax(e.target.value)} placeholder="optional" />
          </div>
        </div>
      )}
      <div className="n-field">
        <label>Fehlermeldung (optional)</label>
        <input className="n-input" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Eigene Fehlermeldung" />
      </div>
      <label className="check-row">
        <input type="checkbox" checked={allowBlank} onChange={(e) => setAllowBlank(e.target.checked)} />
        Leere Zellen erlauben
      </label>
      <div className="n-label">Vorhandene Regeln ({props.sheet.validations.length})</div>
      {props.sheet.validations.length === 0 ? (
        <div className="n-small n-muted">Noch keine Regeln.</div>
      ) : (
        <div className="rule-list">
          {props.sheet.validations.map((r) => (
            <div key={r.id} className="rule-item">
              <span className="n-grow n-small">
                <strong>{r.range}</strong>: {kindLabel[r.kind]}
                {r.kind === 'list' ? ` (${r.options})` : r.kind === 'textLength' ? ` (${r.min ?? '–'} bis ${r.max ?? '–'} Zeichen)` : ` (${r.min ?? '–'} bis ${r.max ?? '–'})`}
              </span>
              <button className="n-btn sm danger icon" title="Regel löschen" onClick={() => props.onDelete(r.id)}>
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

function PivotDialog(props: {
  wb: Workbook;
  sheetIndex: number;
  initialRange: string;
  onCancel: () => void;
  onApply: (cfg: { range: string; rowField: number; colField: number | null; valueField: number; agg: PivotAgg }) => void;
}) {
  const [range, setRange] = useState(props.initialRange);
  const [rowField, setRowField] = useState(0);
  const [colField, setColField] = useState<number | ''>('');
  const [valueField, setValueField] = useState(1);
  const [agg, setAgg] = useState<PivotAgg>('sum');
  const info = useMemo(() => pivotFieldsFromRange(props.wb, props.sheetIndex, range), [props.wb, props.sheetIndex, range]);
  useEffect(() => {
    if (rowField >= info.headers.length) setRowField(0);
    if (valueField >= info.headers.length) setValueField(Math.max(0, info.headers.length - 1));
    if (colField !== '' && Number(colField) >= info.headers.length) setColField('');
  }, [info.headers.length]);
  const ok = info.headers.length >= 2 && info.rows.length > 0;
  return (
    <Modal
      title="Pivot-Tabelle erstellen"
      onClose={props.onCancel}
      footer={
        <>
          <button className="n-btn" onClick={props.onCancel}>
            Abbrechen
          </button>
          <button
            className="n-btn primary"
            disabled={!ok}
            onClick={() =>
              props.onApply({
                range,
                rowField,
                colField: colField === '' ? null : Number(colField),
                valueField,
                agg,
              })
            }
          >
            Erstellen
          </button>
        </>
      }
    >
      <div className="n-field">
        <label>Quellbereich (erste Zeile = Überschriften)</label>
        <input className="n-input" value={range} onChange={(e) => setRange(e.target.value.toUpperCase())} placeholder="z. B. A1:D50" />
      </div>
      {!ok ? (
        <div className="n-small n-muted">Der Bereich enthält keine Daten oder keine Überschriftenzeile.</div>
      ) : (
        <>
          <div className="n-row">
            <div className="n-field n-grow">
              <label>Zeilenfeld</label>
              <select className="n-select" value={rowField} onChange={(e) => setRowField(Number(e.target.value))}>
                {info.headers.map((h, i) => (
                  <option key={i} value={i}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
            <div className="n-field n-grow">
              <label>Spaltenfeld (optional)</label>
              <select className="n-select" value={colField} onChange={(e) => setColField(e.target.value === '' ? '' : Number(e.target.value))}>
                <option value="">(keins)</option>
                {info.headers.map((h, i) => (
                  <option key={i} value={i}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="n-row">
            <div className="n-field n-grow">
              <label>Wertfeld</label>
              <select className="n-select" value={valueField} onChange={(e) => setValueField(Number(e.target.value))}>
                {info.headers.map((h, i) => (
                  <option key={i} value={i}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
            <div className="n-field n-grow">
              <label>Berechnung</label>
              <select className="n-select" value={agg} onChange={(e) => setAgg(e.target.value as PivotAgg)}>
                <option value="sum">Summe</option>
                <option value="count">Anzahl</option>
                <option value="avg">Mittelwert</option>
                <option value="min">Minimum</option>
                <option value="max">Maximum</option>
              </select>
            </div>
          </div>
          <div className="n-small n-muted">
            Die Pivot-Tabelle wird als neues Blatt „Pivot“ angelegt ({info.rows.length} Datenzeilen).
          </div>
        </>
      )}
    </Modal>
  );
}

function PrintDialog(props: {
  initialHtml: string;
  onCancel: () => void;
  onPdf: (gridlines: boolean) => void;
}) {
  const [gridlines, setGridlines] = useState(true);
  const [html, setHtml] = useState(props.initialHtml);
  return (
    <Modal
      title="Druckansicht / PDF-Export"
      onClose={props.onCancel}
      wide
      footer={
        <>
          <label className="check-row" style={{ marginRight: 'auto' }}>
            <input type="checkbox" checked={gridlines} onChange={(e) => setGridlines(e.target.checked)} />
            Gitterlinien drucken
          </label>
          <button className="n-btn" onClick={props.onCancel}>
            Schließen
          </button>
          <button className="n-btn primary" onClick={() => props.onPdf(gridlines)}>
            <Download size={14} /> Als PDF speichern
          </button>
        </>
      }
    >
      <div className="print-preview">
        <iframe title="Druckvorschau" srcDoc={html} />
      </div>
      {!host.isDesktop && host.isAndroid ? (
        <div className="n-small n-muted">Auf Android öffnet „Als PDF speichern“ den System-Druckdialog („Als PDF speichern“ auswählen).</div>
      ) : null}
    </Modal>
  );
}

function SettingsDialog(props: {
  settings: NeroSettings;
  onCancel: () => void;
  onSave: (patch: Partial<NeroSettings>) => void | Promise<void>;
}) {
  const [theme, setTheme] = useState<NeroSettings['theme']>(props.settings.theme);
  const [accent, setAccent] = useState(props.settings.accent);
  const [userName, setUserName] = useState(props.settings.userName);
  const [autosaveSeconds, setAutosaveSeconds] = useState(props.settings.autosaveSeconds);
  return (
    <Modal
      title="Einstellungen"
      onClose={props.onCancel}
      footer={
        <>
          <button className="n-btn" onClick={props.onCancel}>
            Abbrechen
          </button>
          <button
            className="n-btn primary"
            onClick={() =>
              props.onSave({
                theme,
                accent,
                userName,
                autosaveSeconds: Math.min(600, Math.max(5, Number(autosaveSeconds) || 20)),
              })
            }
          >
            Speichern
          </button>
        </>
      }
    >
      <div className="n-row">
        <div className="n-field n-grow">
          <label>Design</label>
          <select className="n-select" value={theme} onChange={(e) => setTheme(e.target.value as NeroSettings['theme'])}>
            <option value="dark">Dunkel (Standard)</option>
            <option value="light">Hell</option>
            <option value="system">System</option>
          </select>
        </div>
        <div className="n-field">
          <label>Akzentfarbe</label>
          <input type="color" className="color-input" value={accent} onChange={(e) => setAccent(e.target.value)} />
        </div>
      </div>
      <div className="n-field">
        <label>Benutzername (für das Nero-Profil)</label>
        <input className="n-input" value={userName} onChange={(e) => setUserName(e.target.value)} placeholder="Dein Name" />
      </div>
      <div className="n-field">
        <label>Automatisch speichern alle (Sekunden, 5–600)</label>
        <input
          className="n-input"
          type="number"
          min={5}
          max={600}
          value={autosaveSeconds}
          onChange={(e) => setAutosaveSeconds(Number(e.target.value))}
        />
      </div>
      <div className="n-small n-muted">
        Die Einstellungen gelten für alle Nero-Anwendungen auf diesem Gerät. Nichts wird an einen Server gesendet.
      </div>
    </Modal>
  );
}

function SheetDialog(props: {
  mode: 'rename' | 'delete';
  sheetName: string;
  canDelete: boolean;
  onCancel: () => void;
  onConfirm: (newName?: string) => void;
}) {
  const [name, setName] = useState(props.sheetName);
  if (props.mode === 'delete') {
    return (
      <Modal
        title="Blatt löschen"
        onClose={props.onCancel}
        footer={
          <>
            <button className="n-btn" onClick={props.onCancel}>
              Abbrechen
            </button>
            <button className="n-btn danger" disabled={!props.canDelete} onClick={() => props.onConfirm()}>
              Löschen
            </button>
          </>
        }
      >
        <p style={{ margin: 0 }}>
          Soll das Blatt <strong>{props.sheetName}</strong> mit allen Inhalten gelöscht werden?
        </p>
      </Modal>
    );
  }
  return (
    <Modal
      title="Blatt umbenennen"
      onClose={props.onCancel}
      footer={
        <>
          <button className="n-btn" onClick={props.onCancel}>
            Abbrechen
          </button>
          <button
            className="n-btn primary"
            disabled={!name.trim()}
            onClick={() => props.onConfirm(name)}
          >
            Umbenennen
          </button>
        </>
      }
    >
      <div className="n-field">
        <label>Blattname (max. 31 Zeichen)</label>
        <input
          className="n-input"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && name.trim()) props.onConfirm(name);
          }}
        />
      </div>
    </Modal>
  );
}
