import { packNeroFile, unpackNeroFile, uid } from '@nero/platform';
import type {
  Cell,
  CellStyle,
  ConditionalRule,
  FilterState,
  MergeRange,
  NamedRange,
  Scenario,
  SheetData,
  ValidationRule,
  Workbook,
} from '../types';
import { cellRef, colRowFromRef, colToLetters, lettersToCol, parseRangeBounds, type RangeBounds } from './address';
import { createContext, evalCell, matchesCriteria, spillOriginAt } from './engine';
import { parseFormula, FormulaParseError, type Node } from './parser';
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
    freezeRows: 0,
    freezeCols: 0,
    protected: false,
    sparklines: [],
  };
}

export function createWorkbook(title = 'Unbenannt'): Workbook {
  return { title, activeSheet: 0, sheets: [createSheet('Blatt1')], names: [], scenarios: [] };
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
      const clampFreeze = (v: unknown, max: number) => Math.min(max, Math.max(0, Math.trunc(Number(v) || 0)));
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
        freezeRows: clampFreeze(s.freezeRows, 50),
        freezeCols: clampFreeze(s.freezeCols, 20),
        protected: !!s.protected,
        tabColor: typeof s.tabColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(s.tabColor) ? s.tabColor : undefined,
        group: typeof s.group === 'string' && s.group.trim() ? s.group.trim().slice(0, 40) : undefined,
        sparklines: Array.isArray(s.sparklines) ? s.sparklines.filter((sp) => sp && typeof sp.cell === 'string' && typeof sp.range === 'string') : [],
      };
    });
  if (!sheets.length) sheets.push(createSheet('Blatt1'));
  const names: NamedRange[] = Array.isArray(src.names)
    ? src.names
        .filter((n): n is NamedRange => !!n && typeof n === 'object' && typeof n.name === 'string' && typeof n.ref === 'string')
        .map((n) => ({ id: typeof n.id === 'string' && n.id ? n.id : uid('name'), name: n.name, ref: n.ref, note: typeof n.note === 'string' ? n.note : undefined }))
    : [];
  const scenarios: Scenario[] = Array.isArray(src.scenarios)
    ? src.scenarios
        .filter((sc): sc is Scenario => !!sc && typeof sc === 'object' && typeof sc.name === 'string' && Array.isArray(sc.cells))
        .map((sc) => ({
          id: typeof sc.id === 'string' && sc.id ? sc.id : uid('scenario'),
          name: sc.name,
          note: typeof sc.note === 'string' ? sc.note : undefined,
          cells: sc.cells.filter((c) => c && typeof c.ref === 'string').map((c) => ({ ref: c.ref, value: typeof c.value === 'string' ? c.value : String(c.value ?? '') })),
          createdAt: typeof sc.createdAt === 'number' ? sc.createdAt : Date.now(),
        }))
    : [];
  return {
    title: typeof src.title === 'string' && src.title ? src.title : 'Unbenannt',
    activeSheet: Math.min(Math.max(0, Number(src.activeSheet) || 0), sheets.length - 1),
    sheets,
    names,
    scenarios,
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
/** Prüft, ob eine Zelle bei aktivem Blattschutz geändert werden darf. */
export function isCellLocked(sheet: SheetData, col: number, row: number): boolean {
  if (!sheet.protected) return false;
  const cell = sheet.cells[cellRef(col, row)];
  return cell?.style?.locked !== false;
}

export const PROTECTED_SHEET_ERROR = 'Das Blatt ist geschützt. Gesperrte Zellen können nicht geändert werden.';

export function setCellInput(wb: Workbook, sheetIndex: number, col: number, row: number, input: string): SetCellResult {
  const sheet = wb.sheets[sheetIndex];
  if (!sheet) return { ok: false, error: 'Blatt nicht gefunden' };
  const addr = cellRef(col, row);
  const existing = sheet.cells[addr];
  const trimmed = input ?? '';
  if (sheet.protected && existing?.style?.locked !== false) {
    return { ok: false, error: PROTECTED_SHEET_ERROR };
  }
  const spillOrigin = spillOriginAt(wb, sheetIndex, col, row);
  if (spillOrigin) {
    return {
      ok: false,
      error: `Die Zelle ist Teil eines dynamischen Arrays (Ursprung ${cellRef(spillOrigin.col, spillOrigin.row)}).`,
    };
  }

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

/* ---------------- Benannte Bereiche (Namensmanager) ---------------- */

const NAME_RE = /^[\p{L}_][\p{L}\p{N}_.]*$/u;

export function quoteSheetName(name: string): string {
  return `'${name.replace(/'/g, "''")}'`;
}

/** Qualifiziert einen Bezug mit dem angegebenen Blatt, falls kein Blattname enthalten ist. */
export function qualifySheetRef(wb: Workbook, ref: string, sheetIndex: number): string {
  const clean = ref.trim().replace(/^=/, '');
  try {
    const ast = parseFormula(clean);
    if ((ast.k === 'ref' || ast.k === 'range') && !ast.sheetName) {
      const sheet = wb.sheets[sheetIndex];
      if (!sheet) return clean;
      return `${quoteSheetName(sheet.name)}!${clean}`;
    }
  } catch {
    /* unverändert zurückgeben; Validierung meldet den Fehler */
  }
  return clean;
}

function validateRefAst(wb: Workbook, ast: Node): string | null {
  if (ast.k === 'ref' || ast.k === 'range') {
    if (ast.sheetName) {
      const idx = wb.sheets.findIndex((s) => s.name.toLowerCase() === ast.sheetName!.toLowerCase());
      if (idx < 0) return `Blatt „${ast.sheetName}“ existiert nicht.`;
    }
    return null;
  }
  return 'Der Bezug muss eine Zelle oder ein Bereich sein (z. B. A1:B10 oder Blatt2!A1).';
}

/** Prüft einen Namen und seinen Bezug; liefert eine Fehlermeldung oder null. */
export function validateNamedRange(
  wb: Workbook,
  name: string,
  ref: string,
  exceptId?: string,
): string | null {
  const clean = name.trim();
  if (!clean) return 'Bitte einen Namen eingeben.';
  if (clean.length > 64) return 'Der Name darf höchstens 64 Zeichen lang sein.';
  if (!NAME_RE.test(clean)) return 'Der Name muss mit einem Buchstaben oder Unterstrich beginnen und darf nur Buchstaben, Ziffern, Punkt und Unterstrich enthalten.';
  if (/^[A-Za-z]{1,3}\d+$/.test(clean)) return 'Der Name darf nicht wie eine Zelladresse aussehen (z. B. A1).';
  if (/^(WAHR|FALSCH|TRUE|FALSE)$/i.test(clean)) return 'Der Name ist reserviert.';
  if ((wb.names || []).some((n) => n.id !== exceptId && n.name.toLowerCase() === clean.toLowerCase())) {
    return 'Dieser Name ist bereits vergeben.';
  }
  const cleanRef = ref.trim().replace(/^=/, '');
  if (!cleanRef) return 'Bitte einen Bezug eingeben.';
  try {
    const ast = parseFormula(cleanRef);
    const err = validateRefAst(wb, ast);
    if (err) return err;
  } catch (e) {
    return `Ungültiger Bezug: ${e instanceof FormulaParseError ? e.message : 'Syntaxfehler'}`;
  }
  return null;
}

export function upsertNamedRange(
  wb: Workbook,
  input: { id?: string; name: string; ref: string; note?: string },
): { ok: true; item: NamedRange } | { ok: false; error: string } {
  const existing = input.id ? (wb.names || []).find((n) => n.id === input.id) : undefined;
  const err = validateNamedRange(wb, input.name, input.ref, existing?.id);
  if (err) return { ok: false, error: err };
  wb.names = wb.names || [];
  const cleanRef = qualifySheetRef(wb, input.ref, wb.activeSheet);
  if (existing) {
    existing.name = input.name.trim();
    existing.ref = cleanRef;
    existing.note = input.note?.trim() || undefined;
    return { ok: true, item: existing };
  }
  const item: NamedRange = {
    id: uid('name'),
    name: input.name.trim(),
    ref: cleanRef,
    note: input.note?.trim() || undefined,
  };
  wb.names.push(item);
  return { ok: true, item };
}

export function removeNamedRange(wb: Workbook, id: string): boolean {
  const before = (wb.names || []).length;
  wb.names = (wb.names || []).filter((n) => n.id !== id);
  return (wb.names || []).length !== before;
}

/** Erzeugt einen qualifizierten Bezugstext für einen Bereich (z. B. `'Blatt1'!A1:B5`). */
export function qualifiedRangeRef(wb: Workbook, sheetIndex: number, bounds: RangeBounds): string {
  const sheet = wb.sheets[sheetIndex];
  const sheetName = sheet ? quoteSheetName(sheet.name) + '!' : '';
  if (bounds.c1 === bounds.c2 && bounds.r1 === bounds.r2) return `${sheetName}${cellRef(bounds.c1, bounds.r1)}`;
  return `${sheetName}${cellRef(bounds.c1, bounds.r1)}:${cellRef(bounds.c2, bounds.r2)}`;
}

/* ---------------- Szenarien ---------------- */

export function saveScenario(
  wb: Workbook,
  input: { id?: string; name: string; note?: string; cells: { ref: string; value: string }[] },
): { ok: true; item: Scenario } | { ok: false; error: string } {
  const name = input.name.trim();
  if (!name) return { ok: false, error: 'Bitte einen Szenarionamen eingeben.' };
  if (wb.scenarios?.some((s) => s.id !== input.id && s.name.toLowerCase() === name.toLowerCase())) {
    return { ok: false, error: 'Ein Szenario mit diesem Namen existiert bereits.' };
  }
  if (!input.cells.length) return { ok: false, error: 'Bitte mindestens eine Eingabezelle angeben.' };
  wb.scenarios = wb.scenarios || [];
  const existing = input.id ? wb.scenarios.find((s) => s.id === input.id) : undefined;
  if (existing) {
    existing.name = name;
    existing.note = input.note?.trim() || undefined;
    existing.cells = input.cells.map((c) => ({ ref: c.ref.toUpperCase(), value: c.value }));
    return { ok: true, item: existing };
  }
  const item: Scenario = {
    id: uid('scenario'),
    name,
    note: input.note?.trim() || undefined,
    cells: input.cells.map((c) => ({ ref: c.ref.toUpperCase(), value: c.value })),
    createdAt: Date.now(),
  };
  wb.scenarios.push(item);
  return { ok: true, item };
}

export function applyScenario(wb: Workbook, scenarioId: string): { ok: true } | { ok: false; error: string } {
  const sc = (wb.scenarios || []).find((s) => s.id === scenarioId);
  if (!sc) return { ok: false, error: 'Szenario nicht gefunden.' };
  for (const c of sc.cells) {
    const ref = c.ref.replace(/^[^!]+!/, '').replace(/\$/g, '');
    const pos = colRowFromRef(ref);
    if (!pos) return { ok: false, error: `Ungültige Zelladresse im Szenario: ${c.ref}` };
    const res = setCellInput(wb, wb.activeSheet, pos.col, pos.row, c.value);
    if (!res.ok) return { ok: false, error: res.error };
  }
  return { ok: true };
}

export function deleteScenario(wb: Workbook, id: string): boolean {
  const before = (wb.scenarios || []).length;
  wb.scenarios = (wb.scenarios || []).filter((s) => s.id !== id);
  return (wb.scenarios || []).length !== before;
}

/* ---------------- Blätter verschieben/duplizieren ---------------- */

export function moveSheet(wb: Workbook, from: number, to: number): boolean {
  if (from < 0 || from >= wb.sheets.length) return false;
  const target = Math.min(wb.sheets.length - 1, Math.max(0, to));
  if (target === from) return false;
  const active = wb.sheets[wb.activeSheet];
  const [sheet] = wb.sheets.splice(from, 1);
  wb.sheets.splice(target, 0, sheet);
  const idx = wb.sheets.indexOf(active);
  if (idx >= 0) wb.activeSheet = idx;
  return true;
}

export function duplicateSheet(wb: Workbook, index: number): number {
  const src = wb.sheets[index];
  if (!src) return -1;
  const copy = structuredClone(src);
  copy.id = uid('sheet');
  const base = `${src.name} (Kopie)`;
  let candidate = base.slice(0, 31);
  let n = 2;
  while (wb.sheets.some((s) => s.name.toLowerCase() === candidate.toLowerCase())) {
    const suffix = ` (${n++})`;
    candidate = base.slice(0, 31 - suffix.length) + suffix;
  }
  copy.name = candidate;
  copy.charts = (copy.charts || []).map((c) => ({ ...c, id: uid('chart') }));
  copy.sparklines = (copy.sparklines || []).map((sp) => ({ ...sp, id: uid('spark') }));
  wb.sheets.splice(index + 1, 0, copy);
  return index + 1;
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
