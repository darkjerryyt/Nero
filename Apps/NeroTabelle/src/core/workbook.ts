import { packNeroFile, unpackNeroFile, uid } from '@nero/platform';
import type {
  Cell,
  CellStyle,
  ConditionalRule,
  FilterState,
  MergeRange,
  SheetData,
  ValidationRule,
  Workbook,
} from '../types';
import { cellRef, colRowFromRef, colToLetters, lettersToCol, parseRangeBounds, type RangeBounds } from './address';
import { createContext, evalCell, matchesCriteria } from './engine';
import { literalToValue, normalizeInput, compareValues, toText, numV, strV, isError, type Value } from './values';

export const APP_ID = 'nerotabelle' as const;

export function createSheet(name: string): SheetData {
  return {
    id: uid('sheet'),
    name,
    cells: {},
    colWidths: {},
    rowHeights: {},
    merges: [],
    validations: [],
    conditionals: [],
    hiddenRows: [],
    charts: [],
    filter: null,
  };
}

export function createWorkbook(title = 'Unbenannt'): Workbook {
  return { title, activeSheet: 0, sheets: [createSheet('Blatt1')] };
}

export function cloneWorkbook(wb: Workbook): Workbook {
  return structuredClone(wb);
}

export function activeSheet(wb: Workbook): SheetData {
  return wb.sheets[Math.min(Math.max(0, wb.activeSheet), wb.sheets.length - 1)] ?? wb.sheets[0];
}

/** Robustes Einlesen (fehlende Felder ergänzen, ungültige Einträge verwerfen). */
export function normalizeWorkbook(raw: unknown): Workbook {
  const src = (raw ?? {}) as Partial<Workbook>;
  const sheetsIn = Array.isArray(src.sheets) ? src.sheets : [];
  const sheets: SheetData[] = sheetsIn
    .filter((s) => s && typeof s === 'object')
    .map((s, i) => {
      const base = createSheet(typeof s.name === 'string' && s.name.trim() ? s.name.slice(0, 31) : `Blatt${i + 1}`);
      return {
        ...base,
        id: typeof s.id === 'string' && s.id ? s.id : base.id,
        cells: s.cells && typeof s.cells === 'object' ? s.cells : {},
        colWidths: s.colWidths && typeof s.colWidths === 'object' ? s.colWidths : {},
        rowHeights: s.rowHeights && typeof s.rowHeights === 'object' ? s.rowHeights : {},
        merges: Array.isArray(s.merges) ? s.merges : [],
        validations: Array.isArray(s.validations) ? s.validations : [],
        conditionals: Array.isArray(s.conditionals) ? s.conditionals : [],
        hiddenRows: Array.isArray(s.hiddenRows) ? s.hiddenRows : [],
        charts: Array.isArray(s.charts) ? s.charts : [],
        filter: s.filter ?? null,
      };
    });
  if (!sheets.length) sheets.push(createSheet('Blatt1'));
  return {
    title: typeof src.title === 'string' && src.title ? src.title : 'Unbenannt',
    activeSheet: Math.min(Math.max(0, Number(src.activeSheet) || 0), sheets.length - 1),
    sheets,
  };
}

export function serializeWorkbook(wb: Workbook): Uint8Array {
  return packNeroFile({ app: 'nerotabelle', kind: 'workbook', version: 1 }, wb);
}

export function deserializeNeroWorkbook(data: Uint8Array): Workbook {
  const unpacked = unpackNeroFile(data);
  if (unpacked.header.app !== 'nerotabelle') {
    throw new Error(`Keine NeroTabelle-Datei (gefunden: ${unpacked.header.app})`);
  }
  return normalizeWorkbook(unpacked.content);
}

export function boundsOfSelection(anchor: { col: number; row: number }, focus: { col: number; row: number }): RangeBounds {
  return {
    c1: Math.min(anchor.col, focus.col),
    r1: Math.min(anchor.row, focus.row),
    c2: Math.max(anchor.col, focus.col),
    r2: Math.max(anchor.row, focus.row),
  };
}

export function sheetBounds(sheet: SheetData): { maxRow: number; maxCol: number } {
  let maxRow = -1;
  let maxCol = -1;
  for (const addr of Object.keys(sheet.cells)) {
    const pos = colRowFromRef(addr);
    if (!pos) continue;
    if (pos.row > maxRow) maxRow = pos.row;
    if (pos.col > maxCol) maxCol = pos.col;
  }
  for (const m of sheet.merges) {
    maxRow = Math.max(maxRow, m.r2);
    maxCol = Math.max(maxCol, m.c2);
  }
  return { maxRow, maxCol };
}

export function getCell(sheet: SheetData, col: number, row: number): Cell | undefined {
  return sheet.cells[cellRef(col, row)];
}

export function isEmptyCell(cell: Cell | undefined): boolean {
  if (!cell) return true;
  const noContent = (cell.v == null || cell.v === '') && (cell.f == null || cell.f === '');
  const noStyle = !cell.style || Object.keys(cell.style).length === 0;
  return noContent && noStyle;
}

export type SetCellResult = { ok: true } | { ok: false; error: string };

/**
 * Setzt eine Zelle aus einer Benutzereingabe (Text, Zahl, Formel mit "=").
 * Prüft Datenvalidierungsregeln, sofern es sich nicht um eine Formel handelt.
 */
export function setCellInput(wb: Workbook, sheetIndex: number, col: number, row: number, input: string): SetCellResult {
  const sheet = wb.sheets[sheetIndex];
  if (!sheet) return { ok: false, error: 'Blatt nicht gefunden' };
  const addr = cellRef(col, row);
  const existing = sheet.cells[addr];
  const trimmed = input ?? '';

  if (trimmed.startsWith('=')) {
    const f = trimmed.slice(1).trim();
    if (!f) {
      delete sheet.cells[addr];
      return { ok: true };
    }
    const cell: Cell = { ...(existing ?? {}), f };
    delete cell.v;
    cell.style = existing?.style;
    if (!cell.style) delete cell.style;
    sheet.cells[addr] = cell;
    return { ok: true };
  }

  const norm = normalizeInput(trimmed);
  const literalValue = literalToValue(norm.raw);
  const rule = findValidationRule(sheet, col, row);
  if (rule) {
    const errMsg = checkValidation(rule, literalValue, norm.raw);
    if (errMsg) return { ok: false, error: errMsg };
  }

  if (norm.raw === '' && !existing?.style) {
    delete sheet.cells[addr];
    return { ok: true };
  }
  if (norm.raw === '' && existing) {
    delete existing.v;
    delete existing.f;
    if (!existing.style || Object.keys(existing.style).length === 0) delete sheet.cells[addr];
    return { ok: true };
  }
  const style: CellStyle | undefined = existing?.style ? { ...existing.style } : undefined;
  if (norm.numFmt && style && !style.numFmt) style.numFmt = norm.numFmt;
  else if (norm.numFmt && !style) {
    sheet.cells[addr] = { v: norm.raw, style: { numFmt: norm.numFmt } };
    return { ok: true };
  }
  const cell: Cell = { v: norm.raw };
  if (style && Object.keys(style).length) cell.style = style;
  sheet.cells[addr] = cell;
  return { ok: true };
}

/* ---------------- Datenvalidierung ---------------- */

export function findValidationRule(sheet: SheetData, col: number, row: number): ValidationRule | null {
  for (const rule of sheet.validations) {
    const b = parseRangeBounds(rule.range);
    if (b && col >= b.c1 && col <= b.c2 && row >= b.r1 && row <= b.r2) return rule;
  }
  return null;
}

export function checkValidation(rule: ValidationRule, value: Value, rawText: string): string | null {
  const isBlank = value.t === 'empty' || (value.t === 'string' && value.v.trim() === '') || rawText.trim() === '';
  if (isBlank) return rule.allowBlank === false ? rule.message || 'Leere Eingabe ist nicht erlaubt.' : null;
  const fail = () => rule.message || 'Ungültiger Wert für die Datenvalidierung.';
  const asNumber = (): number | null => {
    if (value.t === 'number') return value.v;
    if (value.t === 'string') {
      const n = Number(value.v.replace(',', '.'));
      return Number.isFinite(n) ? n : null;
    }
    return null;
  };
  switch (rule.kind) {
    case 'list': {
      const items = (rule.options || '')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s !== '');
      const text = toText(value).trim();
      const match = items.some((it) => it.toLowerCase() === text.toLowerCase());
      return match ? null : rule.message || `Wert muss aus der Liste stammen: ${items.join(', ')}`;
    }
    case 'whole': {
      const n = asNumber();
      if (n == null || !Number.isInteger(n)) return fail();
      if (rule.min != null && n < rule.min) return fail();
      if (rule.max != null && n > rule.max) return fail();
      return null;
    }
    case 'decimal': {
      const n = asNumber();
      if (n == null) return fail();
      if (rule.min != null && n < rule.min) return fail();
      if (rule.max != null && n > rule.max) return fail();
      return null;
    }
    case 'textLength': {
      const len = Array.from(toText(value)).length;
      if (rule.min != null && len < rule.min) return fail();
      if (rule.max != null && len > rule.max) return fail();
      return null;
    }
    default:
      return null;
  }
}

/* ---------------- Formatierung ---------------- */

export function setStyleInRange(
  wb: Workbook,
  sheetIndex: number,
  bounds: RangeBounds,
  patch: Partial<CellStyle>,
  mode: 'merge' | 'replace' = 'merge',
): void {
  const sheet = wb.sheets[sheetIndex];
  if (!sheet) return;
  for (let r = bounds.r1; r <= bounds.r2; r++) {
    for (let c = bounds.c1; c <= bounds.c2; c++) {
      const addr = cellRef(c, r);
      const cell = sheet.cells[addr];
      const nextStyle: CellStyle = mode === 'merge' ? { ...(cell?.style ?? {}), ...patch } : { ...patch };
      for (const k of Object.keys(nextStyle) as (keyof CellStyle)[]) {
        if (nextStyle[k] === undefined) delete nextStyle[k];
      }
      if (Object.keys(nextStyle).length === 0) {
        if (!cell) continue;
        if (cell.v == null && cell.f == null) delete sheet.cells[addr];
        else delete cell.style;
      } else {
        sheet.cells[addr] = { ...(cell ?? {}), style: nextStyle };
      }
    }
  }
}

/* ---------------- Struktur (Zeilen/Spalten) ---------------- */

function shiftRefs(sheet: SheetData, fn: (col: number, row: number) => { col: number; row: number } | null): void {
  const out: Record<string, Cell> = {};
  for (const [addr, cell] of Object.entries(sheet.cells)) {
    const pos = colRowFromRef(addr);
    if (!pos) continue;
    const mapped = fn(pos.col, pos.row);
    if (!mapped || mapped.col < 0 || mapped.row < 0) continue;
    out[cellRef(mapped.col, mapped.row)] = cell;
  }
  sheet.cells = out;
}

function shiftMerges(sheet: SheetData, fn: (col: number, row: number) => { col: number; row: number } | null): void {
  const out: MergeRange[] = [];
  for (const m of sheet.merges) {
    const a = fn(m.c1, m.r1);
    const b = fn(m.c2, m.r2);
    if (!a || !b) continue;
    if (a.col < 0 || a.row < 0 || b.col < 0 || b.row < 0) continue;
    out.push({ c1: a.col, r1: a.row, c2: b.col, r2: b.row });
  }
  sheet.merges = out;
}

export function insertRows(wb: Workbook, sheetIndex: number, atRow: number, count = 1): void {
  const sheet = wb.sheets[sheetIndex];
  if (!sheet || count < 1) return;
  shiftRefs(sheet, (c, r) => ({ col: c, row: r >= atRow ? r + count : r }));
  shiftMerges(sheet, (c, r) => ({ col: c, row: r >= atRow ? r + count : r }));
  sheet.hiddenRows = [];
  sheet.filter = null;
  const heights: Record<string, number> = {};
  for (const [k, v] of Object.entries(sheet.rowHeights)) {
    const r = Number(k);
    heights[String(r >= atRow ? r + count : r)] = v;
  }
  sheet.rowHeights = heights;
}

export function deleteRows(wb: Workbook, sheetIndex: number, atRow: number, count = 1): void {
  const sheet = wb.sheets[sheetIndex];
  if (!sheet || count < 1) return;
  const map = (c: number, r: number) => {
    if (r >= atRow && r < atRow + count) return null;
    return { col: c, row: r >= atRow + count ? r - count : r };
  };
  shiftRefs(sheet, map);
  shiftMerges(sheet, map);
  sheet.hiddenRows = [];
  sheet.filter = null;
  const heights: Record<string, number> = {};
  for (const [k, v] of Object.entries(sheet.rowHeights)) {
    const r = Number(k);
    if (r >= atRow && r < atRow + count) continue;
    heights[String(r >= atRow + count ? r - count : r)] = v;
  }
  sheet.rowHeights = heights;
}

export function insertCols(wb: Workbook, sheetIndex: number, atCol: number, count = 1): void {
  const sheet = wb.sheets[sheetIndex];
  if (!sheet || count < 1) return;
  shiftRefs(sheet, (c, r) => ({ col: c >= atCol ? c + count : c, row: r }));
  shiftMerges(sheet, (c, r) => ({ col: c >= atCol ? c + count : c, row: r }));
  const widths: Record<string, number> = {};
  for (const [k, v] of Object.entries(sheet.colWidths)) {
    const c = Number(k);
    widths[String(c >= atCol ? c + count : c)] = v;
  }
  sheet.colWidths = widths;
}

export function deleteCols(wb: Workbook, sheetIndex: number, atCol: number, count = 1): void {
  const sheet = wb.sheets[sheetIndex];
  if (!sheet || count < 1) return;
  const map = (c: number, r: number) => {
    if (c >= atCol && c < atCol + count) return null;
    return { col: c >= atCol + count ? c - count : c, row: r };
  };
  shiftRefs(sheet, map);
  shiftMerges(sheet, map);
  const widths: Record<string, number> = {};
  for (const [k, v] of Object.entries(sheet.colWidths)) {
    const c = Number(k);
    if (c >= atCol && c < atCol + count) continue;
    widths[String(c >= atCol + count ? c - count : c)] = v;
  }
  sheet.colWidths = widths;
}

/* ---------------- Verbinden ---------------- */

export function mergeSelection(wb: Workbook, sheetIndex: number, b: RangeBounds): void {
  const sheet = wb.sheets[sheetIndex];
  if (!sheet) return;
  if (b.c1 === b.c2 && b.r1 === b.r2) return;
  // Überlappende Verbindungen entfernen
  sheet.merges = sheet.merges.filter((m) => !(m.c1 <= b.c2 && m.c2 >= b.c1 && m.r1 <= b.r2 && m.r2 >= b.r1));
  // Inhalte außer der linken oberen Zelle leeren
  for (let r = b.r1; r <= b.r2; r++) {
    for (let c = b.c1; c <= b.c2; c++) {
      if (r === b.r1 && c === b.c1) continue;
      const cell = sheet.cells[cellRef(c, r)];
      if (cell) {
        delete cell.v;
        delete cell.f;
        if (!cell.style || Object.keys(cell.style).length === 0) delete sheet.cells[cellRef(c, r)];
      }
    }
  }
  sheet.merges.push({ c1: b.c1, r1: b.r1, c2: b.c2, r2: b.r2 });
}

export function unmergeSelection(wb: Workbook, sheetIndex: number, b: RangeBounds): void {
  const sheet = wb.sheets[sheetIndex];
  if (!sheet) return;
  sheet.merges = sheet.merges.filter((m) => !(m.c1 <= b.c2 && m.c2 >= b.c1 && m.r1 <= b.r2 && m.r2 >= b.r1));
}

export function findMergeAt(sheet: SheetData, col: number, row: number): MergeRange | null {
  for (const m of sheet.merges) {
    if (col >= m.c1 && col <= m.c2 && row >= m.r1 && row <= m.r2) return m;
  }
  return null;
}

/* ---------------- Sortieren ---------------- */

export function sortRangeValues(
  wb: Workbook,
  sheetIndex: number,
  b: RangeBounds,
  keyCol: number,
  ascending: boolean,
  hasHeader: boolean,
): Workbook {
  const next = cloneWorkbook(wb);
  const sheet = next.sheets[sheetIndex];
  if (!sheet) return next;
  const ctx = createContext(next);
  const startRow = hasHeader ? b.r1 + 1 : b.r1;
  if (startRow > b.r2) return next;
  const rows: { cells: (Cell | undefined)[]; key: Value }[] = [];
  for (let r = startRow; r <= b.r2; r++) {
    const cells: (Cell | undefined)[] = [];
    for (let c = b.c1; c <= b.c2; c++) {
      const cell = sheet.cells[cellRef(c, r)];
      cells.push(cell ? structuredClone(cell) : undefined);
    }
    rows.push({ cells, key: evalCell(ctx, sheetIndex, keyCol, r) });
  }
  rows.sort((a, b) => {
    // Leere Zellen immer ans Ende
    const ae = a.key.t === 'empty';
    const be = b.key.t === 'empty';
    if (ae && be) return 0;
    if (ae) return 1;
    if (be) return -1;
    const cmp = compareValues(a.key, b.key);
    return ascending ? cmp : -cmp;
  });
  rows.forEach((row, i) => {
    const r = startRow + i;
    for (let c = b.c1; c <= b.c2; c++) {
      const addr = cellRef(c, r);
      const cell = row.cells[c - b.c1];
      if (cell) sheet.cells[addr] = cell;
      else delete sheet.cells[addr];
    }
  });
  return next;
}

/* ---------------- Filtern ---------------- */

function filterMatches(value: Value, filter: FilterState): boolean {
  const text = toText(value).trim();
  const target = filter.value ?? '';
  const numA = value.t === 'number' ? value.v : Number(text.replace(',', '.'));
  const numB = Number(target.replace(',', '.'));
  switch (filter.op) {
    case 'empty':
      return value.t === 'empty' || text === '';
    case 'notEmpty':
      return value.t !== 'empty' && text !== '';
    case 'eq':
      return matchesCriteria(value, literalToValue(target));
    case 'neq':
      return !matchesCriteria(value, literalToValue(target));
    case 'contains':
      return text.toLowerCase().includes(target.toLowerCase());
    case 'gt':
      return Number.isFinite(numA) && Number.isFinite(numB) ? numA > numB : text.localeCompare(target, 'de') > 0;
    case 'lt':
      return Number.isFinite(numA) && Number.isFinite(numB) ? numA < numB : text.localeCompare(target, 'de') < 0;
    case 'gte':
      return Number.isFinite(numA) && Number.isFinite(numB) ? numA >= numB : text.localeCompare(target, 'de') >= 0;
    case 'lte':
      return Number.isFinite(numA) && Number.isFinite(numB) ? numA <= numB : text.localeCompare(target, 'de') <= 0;
    default:
      return true;
  }
}

export function computeFilterResult(wb: Workbook, sheetIndex: number, filter: FilterState): { hiddenRows: number[]; headerRow: number; firstDataRow: number } | null {
  const sheet = wb.sheets[sheetIndex];
  const b = parseRangeBounds(filter.range);
  if (!sheet || !b) return null;
  const ctx = createContext(wb);
  const firstDataRow = filter.headerRow ? b.r1 + 1 : b.r1;
  const keyCol = b.c1 + filter.column;
  if (keyCol > b.c2) return null;
  const hidden: number[] = [];
  for (let r = firstDataRow; r <= b.r2; r++) {
    const v = evalCell(ctx, sheetIndex, keyCol, r);
    if (!filterMatches(v, filter)) hidden.push(r);
  }
  return { hiddenRows: hidden, headerRow: b.r1, firstDataRow };
}

export function applyFilter(wb: Workbook, sheetIndex: number, filter: FilterState): Workbook {
  const next = cloneWorkbook(wb);
  const sheet = next.sheets[sheetIndex];
  const res = computeFilterResult(next, sheetIndex, filter);
  if (!sheet || !res) return next;
  sheet.hiddenRows = res.hiddenRows;
  sheet.filter = filter;
  return next;
}

export function clearFilter(wb: Workbook, sheetIndex: number): Workbook {
  const next = cloneWorkbook(wb);
  const sheet = next.sheets[sheetIndex];
  if (!sheet) return next;
  sheet.hiddenRows = [];
  sheet.filter = null;
  return next;
}

/* ---------------- Bedingte Formatierung ---------------- */

export function computeConditionalStyles(
  wb: Workbook,
  sheetIndex: number,
  resolved?: Map<string, Value>,
): Map<string, { bg?: string; color?: string }> {
  const out = new Map<string, { bg?: string; color?: string }>();
  const sheet = wb.sheets[sheetIndex];
  if (!sheet || !sheet.conditionals.length) return out;
  const ctx = createContext(wb);
  const getV = (c: number, r: number): Value => {
    const key = `${sheetIndex}!${c},${r}`;
    if (resolved) {
      const hit = resolved.get(key);
      if (hit) return hit;
    }
    const v = evalCell(ctx, sheetIndex, c, r);
    resolved?.set(key, v);
    return v;
  };
  for (const rule of sheet.conditionals) {
    const b = parseRangeBounds(rule.range);
    if (!b) continue;
    const cellsInRange: { addr: string; value: Value }[] = [];
    for (let r = b.r1; r <= b.r2; r++) {
      for (let c = b.c1; c <= b.c2; c++) {
        cellsInRange.push({ addr: cellRef(c, r), value: getV(c, r) });
      }
    }
    const dupCounts = new Map<string, number>();
    if (rule.kind === 'duplicate') {
      for (const { value } of cellsInRange) {
        if (value.t === 'empty') continue;
        const key = toText(value).toLowerCase();
        dupCounts.set(key, (dupCounts.get(key) ?? 0) + 1);
      }
    }
    for (const { addr, value } of cellsInRange) {
      if (value.t === 'empty' || isError(value)) continue;
      let hit = false;
      const numOf = (x: Value): number | null => (x.t === 'number' ? x.v : x.t === 'string' && x.v.trim() !== '' && Number.isFinite(Number(x.v.replace(',', '.'))) ? Number(x.v.replace(',', '.')) : null);
      switch (rule.kind) {
        case 'gt':
        case 'lt':
        case 'eq': {
          const target = literalToValue(rule.value ?? '');
          if (rule.kind === 'eq') hit = compareValues(value, target) === 0;
          else {
            const a = numOf(value);
            const tn = numOf(target);
            if (a != null && tn != null) hit = rule.kind === 'gt' ? a > tn : a < tn;
            else hit = rule.kind === 'gt' ? compareValues(value, target) > 0 : compareValues(value, target) < 0;
          }
          break;
        }
        case 'between': {
          const lo = numOf(literalToValue(rule.value ?? ''));
          const hi = numOf(literalToValue(rule.value2 ?? ''));
          const a = numOf(value);
          if (a != null && lo != null && hi != null) hit = a >= Math.min(lo, hi) && a <= Math.max(lo, hi);
          break;
        }
        case 'contains': {
          hit = toText(value).toLowerCase().includes((rule.value ?? '').toLowerCase());
          break;
        }
        case 'duplicate': {
          hit = (dupCounts.get(toText(value).toLowerCase()) ?? 0) > 1;
          break;
        }
      }
      if (hit) {
        const prev = out.get(addr) ?? {};
        out.set(addr, {
          bg: rule.bg ? hexToRgba(rule.bg, 0.28) : prev.bg,
          color: rule.color ?? prev.color,
        });
      }
    }
  }
  return out;
}

export function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return `rgba(255, 176, 32, ${alpha})`;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/* ---------------- Hilfsfunktionen ---------------- */

export function renameSheet(wb: Workbook, sheetIndex: number, name: string): string | null {
  const clean = name.trim().slice(0, 31);
  if (!clean) return 'Blattname darf nicht leer sein.';
  if (/[\\/?*[\]:]/.test(clean)) return 'Blattname enthält ungültige Zeichen (\\ / ? * [ ] :).';
  const lower = clean.toLowerCase();
  if (wb.sheets.some((s, i) => i !== sheetIndex && s.name.toLowerCase() === lower)) return 'Blattname ist bereits vergeben.';
  const sheet = wb.sheets[sheetIndex];
  if (!sheet) return 'Blatt nicht gefunden.';
  sheet.name = clean;
  return null;
}

export function addSheet(wb: Workbook, name?: string): number {
  let candidate = name?.trim() || '';
  if (!candidate) {
    let n = wb.sheets.length + 1;
    const names = new Set(wb.sheets.map((s) => s.name.toLowerCase()));
    while (names.has(`blatt${n}`)) n++;
    candidate = `Blatt${n}`;
  }
  if (wb.sheets.some((s) => s.name.toLowerCase() === candidate.toLowerCase())) {
    candidate = `${candidate} (${wb.sheets.length + 1})`;
  }
  wb.sheets.push(createSheet(candidate));
  return wb.sheets.length - 1;
}

export function deleteSheet(wb: Workbook, sheetIndex: number): void {
  if (wb.sheets.length <= 1) return;
  wb.sheets.splice(sheetIndex, 1);
  wb.activeSheet = Math.min(wb.activeSheet, wb.sheets.length - 1);
}

export function addConditionalRule(sheet: SheetData, rule: Omit<ConditionalRule, 'id'>): ConditionalRule {
  const full: ConditionalRule = { ...rule, id: uid('cond') };
  sheet.conditionals.push(full);
  return full;
}

export function addValidationRule(sheet: SheetData, rule: Omit<ValidationRule, 'id'>): ValidationRule {
  const full: ValidationRule = { ...rule, id: uid('val') };
  sheet.validations.push(full);
  return full;
}

export { colToLetters, lettersToCol, parseRangeBounds, cellRef };
export { numV, strV };
