import type { Workbook } from '../types';
import { cellRef, colRowFromRef } from './address';
import { FormulaParseError, parseFormula, type Node } from './parser';
import {
  EMPTY,
  boolV,
  coerceBool,
  coerceNumber,
  compareValues,
  dateToSerial,
  errV,
  formatCustomNumber,
  isError,
  literalToValue,
  numV,
  serialToDate,
  strV,
  toText,
  type ErrorCode,
  type Value,
} from './values';

/* ================================================================== */
/* Formel-Auswertung                                                   */
/* ================================================================== */

export interface RangeResult {
  t: 'range';
  values: Value[][];
}

export type EvalResult = Value | RangeResult;

export interface EvalContext {
  wb: Workbook;
  cache: Map<string, Value>;
  visiting: Set<string>;
  /** Werte, die von dynamischen Array-Formeln in Nachbarzellen „überspringen“ (Spill). */
  spills: Map<string, { value: Value; origin: string }>;
  /** Kandidaten für dynamische Array-Formeln je Blatt (nur einmal je Kontext gescannt). */
  origins: Map<number, { col: number; row: number; key: string }[]>;
  /** Bereits ausgewertete Array-Ursprünge. */
  resolvedOrigins: Set<string>;
  /** Schutz gegen rekursive Namensauflösung. */
  nameStack: string[];
}

export function createContext(wb: Workbook): EvalContext {
  return {
    wb,
    cache: new Map(),
    visiting: new Set(),
    spills: new Map(),
    origins: new Map(),
    resolvedOrigins: new Set(),
    nameStack: [],
  };
}

export function isRangeResult(r: EvalResult): r is RangeResult {
  return r.t === 'range';
}

export function cellKey(sheetIndex: number, col: number, row: number): string {
  return `${sheetIndex}!${col},${row}`;
}

export function findSheetIndex(wb: Workbook, name: string | undefined): number {
  if (!name) return -1;
  const lower = name.toLowerCase();
  return wb.sheets.findIndex((s) => s.name.toLowerCase() === lower);
}

function sheetForRef(ctx: EvalContext, currentSheet: number, sheetName: string | undefined): number {
  if (!sheetName) return currentSheet;
  const idx = findSheetIndex(ctx.wb, sheetName);
  if (idx < 0) throw new FormulaParseError('#BEZUG!', `Blatt nicht gefunden: ${sheetName}`);
  return idx;
}

function getRange(ctx: EvalContext, sheetIndex: number, c1: number, r1: number, c2: number, r2: number): Value[][] {
  const count = (c2 - c1 + 1) * (r2 - r1 + 1);
  if (count > 250000) throw new FormulaParseError('#ZAHL!', 'Bereich zu groß');
  const out: Value[][] = [];
  for (let r = r1; r <= r2; r++) {
    const row: Value[] = [];
    for (let c = c1; c <= c2; c++) row.push(evalCell(ctx, sheetIndex, c, r));
    out.push(row);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Dynamische Arrays (Spill)                                           */
/* ------------------------------------------------------------------ */

/**
 * Kandidaten für dynamische Arrays: alle Formelzellen. Beim ersten Zugriff auf eine leere Zelle
 * werden die Ursprünge einmal ausgewertet, damit Spill-Ziele unabhängig von der Reihenfolge
 * gefunden werden (auch bei `=Name` oder `=A1:A5`).
 */
function arrayOrigins(ctx: EvalContext, sheetIndex: number): { col: number; row: number; key: string }[] {
  const hit = ctx.origins.get(sheetIndex);
  if (hit) return hit;
  const list: { col: number; row: number; key: string }[] = [];
  const sheet = ctx.wb.sheets[sheetIndex];
  if (sheet) {
    for (const [addr, cell] of Object.entries(sheet.cells)) {
      if (!cell.f) continue;
      const pos = colRowFromRef(addr);
      if (pos) list.push({ col: pos.col, row: pos.row, key: cellKey(sheetIndex, pos.col, pos.row) });
    }
  }
  ctx.origins.set(sheetIndex, list);
  return list;
}

/** Wertet alle Array-Ursprünge eines Blatts einmal aus, damit Spill-Ziele bekannt sind. */
function ensureSpillsResolved(ctx: EvalContext, sheetIndex: number): void {
  for (const o of arrayOrigins(ctx, sheetIndex)) {
    if (ctx.resolvedOrigins.has(o.key)) continue;
    ctx.resolvedOrigins.add(o.key);
    evalCell(ctx, sheetIndex, o.col, o.row);
  }
}

/**
 * Schreibt das Ergebnis einer Array-Formel in die Nachbarzellen. Ist eine Zielzelle belegt
 * oder überlappt ein anderes Array, liefert die Ursprungszelle `#BEZUG!` (#Überlauf).
 */
function spillMatrix(
  ctx: EvalContext,
  sheetIndex: number,
  col: number,
  row: number,
  values: Value[][],
  originKey: string,
): Value {
  const rows = values.length;
  const cols = values[0]?.length ?? 0;
  if (!rows || !cols) return errV('#NV!');
  if (rows * cols > 250000) return errV('#ZAHL!');
  const sheet = ctx.wb.sheets[sheetIndex];
  if (!sheet) return errV('#BEZUG!');
  // Kollisionen vorab prüfen
  for (let dr = 0; dr < rows; dr++) {
    for (let dc = 0; dc < cols; dc++) {
      if (dr === 0 && dc === 0) continue;
      const tc = col + dc;
      const tr = row + dr;
      const tkey = cellKey(sheetIndex, tc, tr);
      const existing = sheet.cells[cellRef(tc, tr)];
      const occupied =
        !!existing &&
        ((existing.v != null && existing.v !== '') || (existing.f != null && existing.f !== ''));
      const otherSpill = ctx.spills.get(tkey);
      if (occupied || (otherSpill && otherSpill.origin !== originKey)) {
        return errV('#BEZUG!');
      }
    }
  }
  for (let dr = 0; dr < rows; dr++) {
    for (let dc = 0; dc < cols; dc++) {
      if (dr === 0 && dc === 0) continue;
      const tkey = cellKey(sheetIndex, col + dc, row + dr);
      const v = values[dr][dc] ?? EMPTY;
      ctx.spills.set(tkey, { value: v, origin: originKey });
      ctx.cache.set(tkey, v);
    }
  }
  return values[0][0] ?? EMPTY;
}

export function evalCell(ctx: EvalContext, sheetIndex: number, col: number, row: number): Value {
  const sheet = ctx.wb.sheets[sheetIndex];
  if (!sheet || col < 0 || row < 0) return errV('#BEZUG!');
  const key = cellKey(sheetIndex, col, row);
  const cached = ctx.cache.get(key);
  if (cached) return cached;
  if (ctx.visiting.has(key)) return errV('#ZYKLUS!');
  const cell = sheet.cells[cellRef(col, row)];
  let result: Value;
  if (cell && cell.f != null && cell.f !== '') {
    ctx.visiting.add(key);
    try {
      const ast = parseFormula(cell.f);
      const raw = evalNode(ctx, sheetIndex, ast);
      if (isRangeResult(raw)) {
        if (raw.values.length === 1 && raw.values[0].length === 1) result = raw.values[0][0];
        else result = spillMatrix(ctx, sheetIndex, col, row, raw.values, key);
      } else {
        result = raw;
      }
    } catch (e) {
      result = errV(e instanceof FormulaParseError ? e.code : '#WERT!');
    } finally {
      ctx.visiting.delete(key);
    }
  } else if (cell && cell.v != null) {
    result = literalToValue(cell.v);
  } else {
    // Leere oder nur formatierte Zelle: ggf. Ziel eines dynamischen Arrays
    ensureSpillsResolved(ctx, sheetIndex);
    const sp = ctx.spills.get(key);
    result = sp ? sp.value : EMPTY;
  }
  ctx.cache.set(key, result);
  return result;
}

/** Liefert die Ursprungszelle, falls (col,row) von einem dynamischen Array belegt wird. */
export function spillOriginAt(
  wb: Workbook,
  sheetIndex: number,
  col: number,
  row: number,
): { col: number; row: number } | null {
  const ctx = createContext(wb);
  ensureSpillsResolved(ctx, sheetIndex);
  const sp = ctx.spills.get(cellKey(sheetIndex, col, row));
  if (!sp) return null;
  const m = /^(\d+)!(\d+),(\d+)$/.exec(sp.origin);
  return m ? { col: Number(m[2]), row: Number(m[3]) } : null;
}

export function evalNode(ctx: EvalContext, sheet: number, node: Node): EvalResult {
  switch (node.k) {
    case 'num':
      return numV(node.v);
    case 'str':
      return strV(node.v);
    case 'bool':
      return boolV(node.v);
    case 'ref': {
      const s = sheetForRef(ctx, sheet, node.sheetName);
      return evalCell(ctx, s, node.col, node.row);
    }
    case 'range': {
      const s = sheetForRef(ctx, sheet, node.sheetName);
      return { t: 'range', values: getRange(ctx, s, node.c1, node.r1, node.c2, node.r2) };
    }
    case 'name': {
      if (!node.name) return errV('#WERT!');
      const def = (ctx.wb.names || []).find((n) => n.name.toLowerCase() === node.name.toLowerCase());
      if (!def) return errV('#NAME?');
      if (ctx.nameStack.includes(def.id)) return errV('#ZYKLUS!');
      ctx.nameStack.push(def.id);
      try {
        const ast = parseFormula(def.ref.replace(/^=/, ''));
        return evalNode(ctx, sheet, ast);
      } catch (e) {
        return errV(e instanceof FormulaParseError ? e.code : '#WERT!');
      } finally {
        ctx.nameStack.pop();
      }
    }
    case 'unary': {
      const a = scalarArg(ctx, sheet, node.arg);
      if (isError(a)) return a;
      const n = coerceNumber(a);
      if (typeof n === 'string') return errV(n);
      return numV(node.op === '-' ? -n : n);
    }
    case 'percent': {
      const a = scalarArg(ctx, sheet, node.arg);
      if (isError(a)) return a;
      const n = coerceNumber(a);
      if (typeof n === 'string') return errV(n);
      return numV(n / 100);
    }
    case 'bin':
      return binary(ctx, sheet, node.op, node.l, node.r);
    case 'call':
      return callFunction(ctx, sheet, node.name, node.args);
  }
}

function scalarArg(ctx: EvalContext, sheet: number, node: Node): Value {
  const r = evalNode(ctx, sheet, node);
  if (isRangeResult(r)) {
    if (r.values.length === 1 && r.values[0].length === 1) return r.values[0][0];
    return errV('#WERT!');
  }
  return r;
}

/** Wandelt ein Argument in eine Wertematrix (Skalar → 1x1). */
function matrixArg(ctx: EvalContext, sheet: number, node: Node): Value[][] {
  const r = evalNode(ctx, sheet, node);
  if (isRangeResult(r)) return r.values;
  if (r.t === 'empty') return [[EMPTY]];
  return [[r]];
}

function applyBinary(op: string, l: Value, r: Value): Value {
  if (isError(l)) return l;
  if (isError(r)) return r;
  if (op === '&') return strV(toText(l) + toText(r));
  if (['=', '<>', '<', '>', '<=', '>='].includes(op)) {
    const cmp = compareValues(l, r);
    switch (op) {
      case '=':
        return boolV(cmp === 0);
      case '<>':
        return boolV(cmp !== 0);
      case '<':
        return boolV(cmp < 0);
      case '>':
        return boolV(cmp > 0);
      case '<=':
        return boolV(cmp <= 0);
      default:
        return boolV(cmp >= 0);
    }
  }
  const a = coerceNumber(l);
  if (typeof a === 'string') return errV(a);
  const b = coerceNumber(r);
  if (typeof b === 'string') return errV(b);
  switch (op) {
    case '+':
      return numV(a + b);
    case '-':
      return numV(a - b);
    case '*':
      return numV(a * b);
    case '/':
      return b === 0 ? errV('#DIV/0!') : numV(a / b);
    case '^': {
      const res = Math.pow(a, b);
      return numV(res);
    }
    default:
      return errV('#WERT!');
  }
}

/**
 * Rechnet Operatoren aus. Sind Bereiche beteiligt, wird elementweise gerechnet (Array-Formeln),
 * z. B. `A1:A5>10` oder `A1:A5*B1:B5`. Skalare und 1×N/N×1-Vektoren werden übertragen.
 */
function binary(ctx: EvalContext, sheet: number, op: string, lNode: Node, rNode: Node): EvalResult {
  const lRaw = evalNode(ctx, sheet, lNode);
  const rRaw = evalNode(ctx, sheet, rNode);
  if (!isRangeResult(lRaw) && !isRangeResult(rRaw)) {
    return applyBinary(op, lRaw, rRaw);
  }
  const lM = isRangeResult(lRaw) ? lRaw.values : [[lRaw]];
  const rM = isRangeResult(rRaw) ? rRaw.values : [[rRaw]];
  const lRows = lM.length;
  const lCols = lM[0]?.length ?? 0;
  const rRows = rM.length;
  const rCols = rM[0]?.length ?? 0;
  const rows = Math.max(lRows, rRows);
  const cols = Math.max(lCols, rCols);
  const compatible =
    (lRows === rRows || lRows === 1 || rRows === 1) && (lCols === rCols || lCols === 1 || rCols === 1);
  if (!compatible) return errV('#WERT!');
  const pick = (m: Value[][], r: number, c: number): Value => {
    const mr = m.length;
    const mc = m[0]?.length ?? 0;
    if (mr === 1 && mc === 1) return m[0][0];
    const rr = mr === 1 ? 0 : r;
    const cc = mc === 1 ? 0 : c;
    return m[rr]?.[cc] ?? EMPTY;
  };
  const out: Value[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: Value[] = [];
    for (let c = 0; c < cols; c++) row.push(applyBinary(op, pick(lM, r, c), pick(rM, r, c)));
    out.push(row);
  }
  if (rows === 1 && cols === 1) return out[0][0];
  return { t: 'range', values: out };
}

/* ================================================================== */
/* Kriterien (SUMMEWENN, ZÄHLENWENN, Filter)                           */
/* ================================================================== */

export function wildcardToRegExp(pattern: string): RegExp {
  let out = '^';
  for (const ch of pattern) {
    if (ch === '*') out += '.*';
    else if (ch === '?') out += '.';
    else out += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  out += '$';
  return new RegExp(out, 'i');
}

export function matchesCriteria(value: Value, criteria: Value): boolean {
  if (isError(criteria)) return isError(value) && value.v === criteria.v;
  let op: '=' | '<>' | '>' | '<' | '>=' | '<=' = '=';
  let operand: Value = criteria;
  if (criteria.t === 'string') {
    const s = criteria.v;
    const m = /^(>=|<=|<>|>|<|=)(.*)$/s.exec(s);
    if (m) {
      op = m[1] as typeof op;
      const rest = m[2];
      if (rest === '') operand = EMPTY;
      else operand = literalCoerce(rest);
    } else if (s === '') {
      op = '=';
      operand = EMPTY;
    }
  }
  if (op === '=' || op === '<>') {
    let eq: boolean;
    if (operand.t === 'string' && /[*?]/.test(operand.v)) {
      if (value.t === 'string') eq = wildcardToRegExp(operand.v).test(value.v);
      else eq = false;
    } else if (operand.t === 'empty') {
      eq = value.t === 'empty' || (value.t === 'string' && value.v === '');
    } else {
      eq = compareValues(value, operand) === 0;
    }
    return op === '=' ? eq : !eq;
  }
  if (isError(value)) return false;
  const cmp = compareValues(value, operand);
  switch (op) {
    case '>':
      return cmp > 0;
    case '<':
      return cmp < 0;
    case '>=':
      return cmp >= 0;
    default:
      return cmp <= 0;
  }
}

function literalCoerce(text: string): Value {
  const lit = literalToValue(text);
  if (lit.t !== 'string' && lit.t !== 'empty') return lit;
  return strV(text);
}

/* ================================================================== */
/* Hilfsfunktionen für Argumente                                       */
/* ================================================================== */

/** Sammelt Zahlen aus Argumenten (Bereiche: nur Zahlen; Skalare: umgewandelt; Fehler werden weitergegeben). */
function collectNumbers(
  ctx: EvalContext,
  sheet: number,
  args: Node[],
): { nums: number[]; error: Value | null } {
  const nums: number[] = [];
  for (const arg of args) {
    const r = evalNode(ctx, sheet, arg);
    if (isRangeResult(r)) {
      for (const row of r.values) {
        for (const v of row) {
          if (isError(v)) return { nums, error: v };
          if (v.t === 'number') nums.push(v.v);
        }
      }
    } else {
      if (isError(r)) return { nums, error: r };
      const n = coerceNumber(r);
      if (typeof n === 'string') return { nums, error: errV(n) };
      nums.push(n);
    }
  }
  return { nums, error: null };
}

function flatCells(ctx: EvalContext, sheet: number, args: Node[]): { cells: Value[]; error: Value | null } {
  const cells: Value[] = [];
  for (const arg of args) {
    const r = evalNode(ctx, sheet, arg);
    if (isRangeResult(r)) {
      for (const row of r.values) for (const v of row) cells.push(v);
    } else {
      cells.push(r);
    }
  }
  return { cells, error: null };
}

function argNumber(ctx: EvalContext, sheet: number, node: Node, fallback?: number): number | Value {
  if (!node) {
    if (fallback !== undefined) return fallback;
    return errV('#WERT!');
  }
  const v = scalarArg(ctx, sheet, node);
  if (isError(v)) return v;
  const n = coerceNumber(v);
  if (typeof n === 'string') return errV(n);
  return n;
}

function argText(ctx: EvalContext, sheet: number, node: Node): string | Value {
  const v = scalarArg(ctx, sheet, node);
  if (isError(v)) return v;
  return toText(v);
}

function roundTo(value: number, digits: number): number {
  if (!Number.isFinite(value)) return value;
  const factor = Math.pow(10, digits);
  if (!Number.isFinite(factor) || factor === 0) return value;
  const scaled = value * factor;
  // Kompensation typischer Gleitkommafehler (z. B. 1.005 * 100)
  const eps = Math.abs(scaled) * Number.EPSILON * 4;
  const rounded = Math.round(scaled + Math.sign(scaled) * eps) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/* ================================================================== */
/* Funktionsbibliothek                                                 */
/* ================================================================== */

type FnImpl = (ctx: EvalContext, sheet: number, args: Node[]) => EvalResult;

const FUNCS: Record<string, FnImpl> = {};

function def(names: string | string[], fn: FnImpl): void {
  for (const n of Array.isArray(names) ? names : [names]) FUNCS[n] = fn;
}

/* --- Summen und Statistik --- */

def(['SUMME', 'SUM'], (ctx, s, args) => {
  const { nums, error } = collectNumbers(ctx, s, args);
  if (error) return error;
  return numV(nums.reduce((a, b) => a + b, 0));
});

def(['MITTELWERT', 'AVERAGE'], (ctx, s, args) => {
  const { nums, error } = collectNumbers(ctx, s, args);
  if (error) return error;
  if (!nums.length) return errV('#DIV/0!');
  return numV(nums.reduce((a, b) => a + b, 0) / nums.length);
});

def(['MIN'], (ctx, s, args) => {
  const { nums, error } = collectNumbers(ctx, s, args);
  if (error) return error;
  return numV(nums.length ? Math.min(...nums) : 0);
});

def(['MAX'], (ctx, s, args) => {
  const { nums, error } = collectNumbers(ctx, s, args);
  if (error) return error;
  return numV(nums.length ? Math.max(...nums) : 0);
});

def(['PRODUKT', 'PRODUCT'], (ctx, s, args) => {
  const { nums, error } = collectNumbers(ctx, s, args);
  if (error) return error;
  if (!nums.length) return numV(0);
  return numV(nums.reduce((a, b) => a * b, 1));
});

def(['ANZAHL', 'COUNT'], (ctx, s, args) => {
  let count = 0;
  for (const arg of args) {
    const r = evalNode(ctx, s, arg);
    if (isRangeResult(r)) {
      for (const row of r.values) for (const v of row) if (v.t === 'number') count++;
    } else {
      if (r.t === 'number') count++;
      else if (r.t === 'boolean') count++;
      else if (r.t === 'string') {
        const n = coerceNumber(r);
        if (typeof n === 'number') count++;
      }
    }
  }
  return numV(count);
});

def(['ANZAHLLEEREZELLEN', 'COUNTA', 'ANZAHL2'], (ctx, s, args) => {
  const { cells } = flatCells(ctx, s, args);
  let count = 0;
  for (const v of cells) if (v.t !== 'empty' && !(v.t === 'string' && v.v === '')) count++;
  return numV(count);
});

/* --- Logik --- */

def(['WENN', 'IF'], (ctx, s, args) => {
  if (args.length < 2) return errV('#WERT!');
  const condV = scalarArg(ctx, s, args[0]);
  if (isError(condV)) return condV;
  const cond = coerceBool(condV);
  if (typeof cond === 'string') return errV(cond);
  if (cond) return scalarArg(ctx, s, args[1]);
  if (args.length >= 3) return scalarArg(ctx, s, args[2]);
  return boolV(false);
});

def(['WENNFEHLER', 'IFERROR'], (ctx, s, args) => {
  if (args.length < 2) return errV('#WERT!');
  const v = scalarArg(ctx, s, args[0]);
  if (isError(v)) return scalarArg(ctx, s, args[1]);
  return v;
});

def(['UND', 'AND'], (ctx, s, args) => {
  const { cells } = flatCells(ctx, s, args);
  let seen = 0;
  for (const v of cells) {
    if (isError(v)) return v;
    if (v.t === 'boolean') {
      seen++;
      if (!v.v) return boolV(false);
    } else if (v.t === 'number') {
      seen++;
      if (v.v === 0) return boolV(false);
    } else if (v.t === 'string') {
      const b = coerceBool(v);
      if (typeof b === 'string') return errV(b);
      seen++;
      if (!b) return boolV(false);
    }
  }
  return seen === 0 ? errV('#WERT!') : boolV(true);
});

def(['ODER', 'OR'], (ctx, s, args) => {
  const { cells } = flatCells(ctx, s, args);
  let seen = 0;
  for (const v of cells) {
    if (isError(v)) return v;
    if (v.t === 'boolean') {
      seen++;
      if (v.v) return boolV(true);
    } else if (v.t === 'number') {
      seen++;
      if (v.v !== 0) return boolV(true);
    } else if (v.t === 'string') {
      const b = coerceBool(v);
      if (typeof b === 'string') return errV(b);
      seen++;
      if (b) return boolV(true);
    }
  }
  return seen === 0 ? errV('#WERT!') : boolV(false);
});

def(['NICHT', 'NOT'], (ctx, s, args) => {
  if (!args.length) return errV('#WERT!');
  const v = scalarArg(ctx, s, args[0]);
  if (isError(v)) return v;
  const b = coerceBool(v);
  if (typeof b === 'string') return errV(b);
  return boolV(!b);
});

def(['ISTFEHLER', 'ISERROR'], (ctx, s, args) => {
  const v = scalarArg(ctx, s, args[0] ?? { k: 'name', name: '' });
  return boolV(isError(v));
});

def(['ISTZAHL', 'ISNUMBER'], (ctx, s, args) => {
  const v = scalarArg(ctx, s, args[0] ?? { k: 'name', name: '' });
  return boolV(v.t === 'number');
});

def(['ISTTEXT', 'ISTEXT'], (ctx, s, args) => {
  const v = scalarArg(ctx, s, args[0] ?? { k: 'name', name: '' });
  return boolV(v.t === 'string');
});

def(['ISTLEER', 'ISBLANK'], (ctx, s, args) => {
  const v = scalarArg(ctx, s, args[0] ?? { k: 'name', name: '' });
  return boolV(v.t === 'empty');
});

/* --- Nachschlagen und Verweisen --- */

def(['SVERWEIS', 'VLOOKUP'], (ctx, s, args) => {
  if (args.length < 3) return errV('#WERT!');
  const lookup = scalarArg(ctx, s, args[0]);
  if (isError(lookup)) return lookup;
  const table = matrixArg(ctx, s, args[1]);
  const colIdxV = argNumber(ctx, s, args[2]);
  if (typeof colIdxV !== 'number') return colIdxV;
  const colIdx = Math.trunc(colIdxV);
  if (colIdx < 1) return errV('#WERT!');
  if (colIdx > (table[0]?.length ?? 0)) return errV('#BEZUG!');
  let approx = true;
  if (args.length >= 4) {
    const v = scalarArg(ctx, s, args[3]);
    if (isError(v)) return v;
    const b = coerceBool(v);
    if (typeof b === 'string') return errV(b);
    approx = b;
  }
  const isWild = lookup.t === 'string' && /[*?]/.test(lookup.v);
  let foundRow = -1;
  if (!approx) {
    for (let r = 0; r < table.length; r++) {
      const key = table[r][0] ?? EMPTY;
      if (isWild) {
        if (key.t === 'string' && wildcardToRegExp(lookup.v).test(key.v)) {
          foundRow = r;
          break;
        }
      } else if (compareValues(key, lookup) === 0) {
        foundRow = r;
        break;
      }
    }
  } else {
    for (let r = 0; r < table.length; r++) {
      const key = table[r][0] ?? EMPTY;
      if (isError(key)) return key;
      if (compareValues(key, lookup) <= 0) foundRow = r;
      else break;
    }
  }
  if (foundRow < 0) return errV('#NV!');
  const result = table[foundRow][colIdx - 1] ?? EMPTY;
  return result;
});

def(['WVERWEIS', 'HLOOKUP'], (ctx, s, args) => {
  if (args.length < 3) return errV('#WERT!');
  const lookup = scalarArg(ctx, s, args[0]);
  if (isError(lookup)) return lookup;
  const table = matrixArg(ctx, s, args[1]);
  const rowIdxV = argNumber(ctx, s, args[2]);
  if (typeof rowIdxV !== 'number') return rowIdxV;
  const rowIdx = Math.trunc(rowIdxV);
  if (rowIdx < 1) return errV('#WERT!');
  if (rowIdx > table.length) return errV('#BEZUG!');
  let approx = true;
  if (args.length >= 4) {
    const v = scalarArg(ctx, s, args[3]);
    if (isError(v)) return v;
    const b = coerceBool(v);
    if (typeof b === 'string') return errV(b);
    approx = b;
  }
  const firstRow = table[0] ?? [];
  let foundCol = -1;
  if (!approx) {
    for (let c = 0; c < firstRow.length; c++) {
      if (compareValues(firstRow[c], lookup) === 0) {
        foundCol = c;
        break;
      }
    }
  } else {
    for (let c = 0; c < firstRow.length; c++) {
      if (isError(firstRow[c])) return firstRow[c];
      if (compareValues(firstRow[c], lookup) <= 0) foundCol = c;
      else break;
    }
  }
  if (foundCol < 0) return errV('#NV!');
  return table[rowIdx - 1]?.[foundCol] ?? EMPTY;
});

def(['XVERWEIS', 'XLOOKUP'], (ctx, s, args) => {
  if (args.length < 3) return errV('#WERT!');
  const lookup = scalarArg(ctx, s, args[0]);
  if (isError(lookup)) return lookup;
  const lookupM = matrixArg(ctx, s, args[1]);
  const returnM = matrixArg(ctx, s, args[2]);
  let matchMode = 0;
  if (args.length >= 5) {
    const m = argNumber(ctx, s, args[4]);
    if (typeof m !== 'number') return m;
    matchMode = Math.trunc(m);
  }
  let searchMode = 1;
  if (args.length >= 6) {
    const m = argNumber(ctx, s, args[5]);
    if (typeof m !== 'number') return m;
    searchMode = Math.trunc(m);
  }
  // Suchvektor bestimmen (Spalte oder Zeile)
  const rows = lookupM.length;
  const cols = lookupM[0]?.length ?? 0;
  const isColumn = cols === 1 || rows >= cols;
  const len = isColumn ? rows : cols;
  const keyAt = (i: number): Value => (isColumn ? lookupM[i][0] : lookupM[0][i]);
  const indices: number[] = [];
  for (let i = 0; i < len; i++) indices.push(i);
  if (searchMode < 0) indices.reverse();

  const isWild = lookup.t === 'string' && /[*?]/.test(lookup.v);
  let found = -1;
  if (matchMode === 0) {
    for (const i of indices) {
      const k = keyAt(i);
      if (isError(k)) continue;
      if (matchMode === 0 && isWild && k.t === 'string') {
        if (wildcardToRegExp(lookup.v).test(k.v)) {
          found = i;
          break;
        }
      } else if (compareValues(k, lookup) === 0) {
        found = i;
        break;
      }
    }
  } else if (matchMode === -1) {
    // nächstkleinerer Wert (oder exakt)
    let best = -1;
    for (const i of indices) {
      const k = keyAt(i);
      if (isError(k)) continue;
      const cmp = compareValues(k, lookup);
      if (cmp === 0) {
        best = i;
        break;
      }
      if (cmp < 0) {
        if (best < 0 || compareValues(k, keyAt(best)) > 0) best = i;
      }
    }
    found = best;
  } else if (matchMode === 1) {
    // nächstgrößerer Wert (oder exakt)
    let best = -1;
    for (const i of indices) {
      const k = keyAt(i);
      if (isError(k)) continue;
      const cmp = compareValues(k, lookup);
      if (cmp === 0) {
        best = i;
        break;
      }
      if (cmp > 0) {
        if (best < 0 || compareValues(k, keyAt(best)) < 0) best = i;
      }
    }
    found = best;
  } else if (matchMode === 2) {
    for (const i of indices) {
      const k = keyAt(i);
      if (k.t === 'string' && wildcardToRegExp(toText(lookup)).test(k.v)) {
        found = i;
        break;
      }
    }
  } else {
    return errV('#WERT!');
  }

  if (found < 0) {
    if (args.length >= 4) return scalarArg(ctx, s, args[3]);
    return errV('#NV!');
  }
  if (isColumn) {
    const row = returnM[found];
    if (!row) return errV('#BEZUG!');
    return row[0] ?? EMPTY;
  }
  const col = found;
  const firstRow = returnM[0];
  if (!firstRow || col >= firstRow.length) return errV('#BEZUG!');
  return firstRow[col] ?? EMPTY;
});

def(['RANG', 'RANK'], (ctx, s, args) => {
  if (args.length < 2) return errV('#WERT!');
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  const { cells } = flatCells(ctx, s, [args[1]]);
  const nums = cells.filter((c): c is { t: 'number'; v: number } => c.t === 'number').map((c) => c.v);
  if (!nums.some((x) => x === n)) return errV('#NV!');
  let order = 0;
  if (args.length >= 3) {
    const o = argNumber(ctx, s, args[2]);
    if (typeof o !== 'number') return o;
    order = o;
  }
  const sorted = [...nums].sort((a, b) => (order === 0 ? b - a : a - b));
  return numV(sorted.indexOf(n) + 1);
});

/* --- Bedingte Summen --- */

def(['SUMMEWENN', 'SUMIF'], (ctx, s, args) => {
  if (args.length < 2) return errV('#WERT!');
  const rangeM = matrixArg(ctx, s, args[0]);
  const criteria = scalarArg(ctx, s, args[1]);
  if (isError(criteria)) return criteria;
  const sumM = args.length >= 3 ? matrixArg(ctx, s, args[2]) : rangeM;
  let sum = 0;
  for (let r = 0; r < rangeM.length; r++) {
    for (let c = 0; c < rangeM[r].length; c++) {
      if (matchesCriteria(rangeM[r][c], criteria)) {
        const sv = sumM[r]?.[c] ?? EMPTY;
        if (isError(sv)) return sv;
        if (sv.t === 'number') sum += sv.v;
        else if (sv.t === 'boolean') sum += sv.v ? 1 : 0;
      }
    }
  }
  return numV(sum);
});

def(['ZÄHLENWENN', 'COUNTIF'], (ctx, s, args) => {
  if (args.length < 2) return errV('#WERT!');
  const rangeM = matrixArg(ctx, s, args[0]);
  const criteria = scalarArg(ctx, s, args[1]);
  if (isError(criteria)) return criteria;
  let count = 0;
  for (const row of rangeM) for (const v of row) if (matchesCriteria(v, criteria)) count++;
  return numV(count);
});

/* --- Mathematik --- */

def(['RUNDEN', 'ROUND'], (ctx, s, args) => {
  if (!args.length) return errV('#WERT!');
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  const d = args.length >= 2 ? argNumber(ctx, s, args[1]) : 0;
  if (typeof d !== 'number') return d;
  // Excel rundet halbe Werte von Null weg
  const digits = Math.trunc(d);
  const factor = Math.pow(10, digits);
  const scaled = n * factor;
  const eps = Math.abs(scaled) * Number.EPSILON * 4;
  const rounded = Math.sign(scaled) * Math.round(Math.abs(scaled) + eps) / factor;
  return numV(Object.is(rounded, -0) ? 0 : rounded);
});

def(['AUFRUNDEN', 'ROUNDUP'], (ctx, s, args) => {
  if (!args.length) return errV('#WERT!');
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  const d = args.length >= 2 ? argNumber(ctx, s, args[1]) : 0;
  if (typeof d !== 'number') return d;
  const factor = Math.pow(10, Math.trunc(d));
  const scaled = n * factor;
  const eps = Math.abs(scaled) * Number.EPSILON * 4;
  const rounded = Math.sign(scaled) * Math.ceil(Math.abs(scaled) - eps) / factor;
  return numV(Object.is(rounded, -0) ? 0 : rounded);
});

def(['ABRUNDEN', 'ROUNDDOWN'], (ctx, s, args) => {
  if (!args.length) return errV('#WERT!');
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  const d = args.length >= 2 ? argNumber(ctx, s, args[1]) : 0;
  if (typeof d !== 'number') return d;
  const factor = Math.pow(10, Math.trunc(d));
  const scaled = n * factor;
  const eps = Math.abs(scaled) * Number.EPSILON * 4;
  const rounded = Math.sign(scaled) * Math.floor(Math.abs(scaled) + eps) / factor;
  return numV(Object.is(rounded, -0) ? 0 : rounded);
});

def(['ABS'], (ctx, s, args) => {
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  return numV(Math.abs(n));
});

def(['GANZZAHL', 'INT'], (ctx, s, args) => {
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  return numV(Math.floor(n));
});

def(['WURZEL', 'SQRT'], (ctx, s, args) => {
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  if (n < 0) return errV('#ZAHL!');
  return numV(Math.sqrt(n));
});

def(['POTENZ', 'POWER'], (ctx, s, args) => {
  const a = argNumber(ctx, s, args[0]);
  if (typeof a !== 'number') return a;
  const b = argNumber(ctx, s, args[1]);
  if (typeof b !== 'number') return b;
  return numV(Math.pow(a, b));
});

/* --- Datum und Zeit --- */

function todaySerial(): number {
  const now = new Date();
  return dateToSerial(new Date(now.getFullYear(), now.getMonth(), now.getDate()));
}

function nowSerial(): number {
  return dateToSerial(new Date());
}

def(['HEUTE', 'TODAY'], () => numV(todaySerial()));
def(['JETZT', 'NOW'], () => {
  const now = new Date();
  const serial = dateToSerial(now);
  return numV(Math.floor(serial) + (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()) / 86400);
});

/* --- Text --- */

def(['LÄNGE', 'LEN', 'LAENGE'], (ctx, s, args) => {
  const t = argText(ctx, s, args[0] ?? { k: 'name', name: '' });
  if (typeof t !== 'string') return t;
  return numV(Array.from(t).length);
});

def(['LINKS', 'LEFT'], (ctx, s, args) => {
  const t = argText(ctx, s, args[0]);
  if (typeof t !== 'string') return t;
  const n = args.length >= 2 ? argNumber(ctx, s, args[1]) : 1;
  if (typeof n !== 'number') return n;
  if (n < 0) return errV('#WERT!');
  return strV(Array.from(t).slice(0, Math.trunc(n)).join(''));
});

def(['RECHTS', 'RIGHT'], (ctx, s, args) => {
  const t = argText(ctx, s, args[0]);
  if (typeof t !== 'string') return t;
  const n = args.length >= 2 ? argNumber(ctx, s, args[1]) : 1;
  if (typeof n !== 'number') return n;
  if (n < 0) return errV('#WERT!');
  const chars = Array.from(t);
  return strV(chars.slice(Math.max(0, chars.length - Math.trunc(n))).join(''));
});

def(['TEIL', 'MID'], (ctx, s, args) => {
  const t = argText(ctx, s, args[0]);
  if (typeof t !== 'string') return t;
  const start = argNumber(ctx, s, args[1]);
  if (typeof start !== 'number') return start;
  const len = argNumber(ctx, s, args[2]);
  if (typeof len !== 'number') return len;
  if (start < 1 || len < 0) return errV('#WERT!');
  return strV(Array.from(t).slice(Math.trunc(start) - 1, Math.trunc(start) - 1 + Math.trunc(len)).join(''));
});

function concatText(ctx: EvalContext, s: number, args: Node[]): string | Value {
  const { cells } = flatCells(ctx, s, args);
  let out = '';
  for (const v of cells) {
    if (isError(v)) return v;
    out += toText(v);
  }
  return out;
}

def(['VERKETTEN', 'CONCATENATE', 'CONCAT'], (ctx, s, args) => {
  const t = concatText(ctx, s, args);
  return typeof t === 'string' ? strV(t) : t;
});

def(['GROSS', 'UPPER'], (ctx, s, args) => {
  const t = argText(ctx, s, args[0]);
  if (typeof t !== 'string') return t;
  return strV(t.toUpperCase());
});

def(['KLEIN', 'LOWER'], (ctx, s, args) => {
  const t = argText(ctx, s, args[0]);
  if (typeof t !== 'string') return t;
  return strV(t.toLowerCase());
});

def(['GLÄTTEN', 'TRIM'], (ctx, s, args) => {
  const t = argText(ctx, s, args[0]);
  if (typeof t !== 'string') return t;
  return strV(t.replace(/\s+/g, ' ').trim());
});

/* --- Erweiterte Statistik und Mathematik --- */

function sortedNumbers(ctx: EvalContext, s: number, args: Node[]): { nums: number[]; error: Value | null } {
  const { nums, error } = collectNumbers(ctx, s, args);
  if (error) return { nums: [], error };
  return { nums: nums.slice().sort((a, b) => a - b), error: null };
}

function percentileInc(sorted: number[], k: number): number | Value {
  if (!sorted.length) return errV('#ZAHL!');
  if (k < 0 || k > 1) return errV('#ZAHL!');
  if (sorted.length === 1) return sorted[0];
  const rank = (sorted.length - 1) * k;
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  const frac = rank - lo;
  return sorted[lo] + (sorted[hi] - sorted[lo]) * frac;
}

def(['SUMMENPRODUKT', 'SUMPRODUCT'], (ctx, s, args) => {
  if (!args.length) return errV('#WERT!');
  const mats = args.map((a) => matrixArg(ctx, s, a));
  const rows = Math.max(...mats.map((m) => m.length));
  const cols = Math.max(...mats.map((m) => m[0]?.length ?? 0));
  let sum = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let prod = 1;
      for (const m of mats) {
        const mr = m.length;
        const mc = m[0]?.length ?? 0;
        if ((mr !== 1 && mr !== rows) || (mc !== 1 && mc !== cols)) return errV('#WERT!');
        const v = m[mr === 1 ? 0 : r]?.[mc === 1 ? 0 : c] ?? EMPTY;
        if (isError(v)) return v;
        const n = v.t === 'number' ? v.v : typeof coerceNumber(v) === 'number' ? (coerceNumber(v) as number) : 0;
        prod *= n;
      }
      sum += prod;
    }
  }
  return numV(sum);
});

def(['REST', 'MOD'], (ctx, s, args) => {
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  const d = argNumber(ctx, s, args[1]);
  if (typeof d !== 'number') return d;
  if (d === 0) return errV('#DIV/0!');
  return numV(n - d * Math.floor(n / d));
});

def(['VORZEICHEN', 'SIGN'], (ctx, s, args) => {
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  return numV(Math.sign(n));
});

def(['MEDIAN'], (ctx, s, args) => {
  const { nums, error } = sortedNumbers(ctx, s, args);
  if (error) return error;
  if (!nums.length) return errV('#ZAHL!');
  const mid = Math.floor(nums.length / 2);
  return numV(nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2);
});

def(['MODUS', 'MODE', 'MODE.SNGL'], (ctx, s, args) => {
  const { nums, error } = collectNumbers(ctx, s, args);
  if (error) return error;
  if (!nums.length) return errV('#NV!');
  const counts = new Map<number, number>();
  for (const n of nums) counts.set(n, (counts.get(n) ?? 0) + 1);
  let best = nums[0];
  let bestCount = 1;
  for (const n of nums) {
    const c = counts.get(n) ?? 0;
    if (c > bestCount) {
      best = n;
      bestCount = c;
    }
  }
  return bestCount < 2 ? errV('#NV!') : numV(best);
});

function varianceOf(nums: number[], sample: boolean): number | Value {
  if (sample && nums.length < 2) return errV('#DIV/0!');
  if (!nums.length) return errV('#DIV/0!');
  const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
  const sumSq = nums.reduce((a, b) => a + (b - mean) * (b - mean), 0);
  return sumSq / (sample ? nums.length - 1 : nums.length);
}

def(['STABW', 'STDEV', 'STABW.S', 'STDEV.S'], (ctx, s, args) => {
  const { nums, error } = collectNumbers(ctx, s, args);
  if (error) return error;
  const v = varianceOf(nums, true);
  return typeof v === 'number' ? numV(Math.sqrt(v)) : v;
});

def(['STABWN', 'STDEVP', 'STABW.N', 'STDEV.P'], (ctx, s, args) => {
  const { nums, error } = collectNumbers(ctx, s, args);
  if (error) return error;
  const v = varianceOf(nums, false);
  return typeof v === 'number' ? numV(Math.sqrt(v)) : v;
});

def(['VARIANZ', 'VAR', 'VAR.S'], (ctx, s, args) => {
  const { nums, error } = collectNumbers(ctx, s, args);
  if (error) return error;
  const v = varianceOf(nums, true);
  return typeof v === 'number' ? numV(v) : v;
});

def(['VARIANZEN', 'VARP', 'VAR.P'], (ctx, s, args) => {
  const { nums, error } = collectNumbers(ctx, s, args);
  if (error) return error;
  const v = varianceOf(nums, false);
  return typeof v === 'number' ? numV(v) : v;
});

def(['QUARTILE', 'QUARTILE.INC'], (ctx, s, args) => {
  const { nums, error } = sortedNumbers(ctx, s, [args[0]].filter(Boolean));
  if (error) return error;
  const q = argNumber(ctx, s, args[1]);
  if (typeof q !== 'number') return q;
  const qi = Math.trunc(q);
  if (qi < 0 || qi > 4) return errV('#ZAHL!');
  const value = percentileInc(nums, qi / 4);
  return typeof value === 'number' ? numV(value) : value;
});

def(['PERZENTIL', 'PERCENTILE', 'PERCENTILE.INC'], (ctx, s, args) => {
  const { nums, error } = sortedNumbers(ctx, s, [args[0]].filter(Boolean));
  if (error) return error;
  const k = argNumber(ctx, s, args[1]);
  if (typeof k !== 'number') return k;
  const value = percentileInc(nums, k);
  return typeof value === 'number' ? numV(value) : value;
});

/* --- Erweiterte Logik und Nachschlagen --- */

def(['WENNS', 'IFS'], (ctx, s, args) => {
  if (args.length < 2) return errV('#WERT!');
  for (let i = 0; i + 1 < args.length; i += 2) {
    const condV = scalarArg(ctx, s, args[i]);
    if (isError(condV)) return condV;
    const cond = coerceBool(condV);
    if (typeof cond === 'string') return errV(cond);
    if (cond) return evalNode(ctx, s, args[i + 1]);
  }
  if (args.length % 2 === 1) return evalNode(ctx, s, args[args.length - 1]);
  return errV('#NV!');
});

def(['WENNNV', 'IFNA'], (ctx, s, args) => {
  if (args.length < 2) return errV('#WERT!');
  const v = scalarArg(ctx, s, args[0]);
  if (v.t === 'error' && v.v === '#NV!') return evalNode(ctx, s, args[1]);
  return v;
});

def(['INDEX'], (ctx, s, args) => {
  if (args.length < 2) return errV('#WERT!');
  const m = matrixArg(ctx, s, args[0]);
  const rows = m.length;
  const cols = m[0]?.length ?? 0;
  if (!rows || !cols) return errV('#BEZUG!');
  const rv = argNumber(ctx, s, args[1]);
  if (typeof rv !== 'number') return rv;
  let rowNum = Math.trunc(rv);
  let colNum: number;
  if (args.length >= 3) {
    const cv = argNumber(ctx, s, args[2]);
    if (typeof cv !== 'number') return cv;
    colNum = Math.trunc(cv);
  } else {
    colNum = rows === 1 ? rowNum : 1;
    if (rows === 1) rowNum = 1;
  }
  if (rowNum < 0 || colNum < 0 || rowNum > rows || colNum > cols) return errV('#BEZUG!');
  if (rowNum === 0 && colNum === 0) return { t: 'range', values: m };
  if (rowNum === 0) {
    if (cols === 1) return { t: 'range', values: m };
    return { t: 'range', values: m.map((row) => [row[colNum - 1] ?? EMPTY]) };
  }
  if (colNum === 0) {
    if (rows === 1) return { t: 'range', values: m };
    return { t: 'range', values: [m[rowNum - 1] ?? []] };
  }
  return m[rowNum - 1]?.[colNum - 1] ?? EMPTY;
});

function vectorArg(ctx: EvalContext, s: number, node: Node | undefined): Value[] | Value {
  if (!node) return errV('#WERT!');
  const m = matrixArg(ctx, s, node);
  const rows = m.length;
  const cols = m[0]?.length ?? 0;
  if (rows > 1 && cols > 1) return errV('#WERT!');
  if (rows === 1) return m[0];
  return m.map((r) => r[0] ?? EMPTY);
}

function wildcardSearchRegExp(pattern: string): RegExp {
  let out = '';
  for (const ch of pattern) {
    if (ch === '*') out += '.*';
    else if (ch === '?') out += '.';
    else out += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(out, 'i');
}

def(['VERGLEICH', 'MATCH'], (ctx, s, args) => {
  if (args.length < 2) return errV('#WERT!');
  const lookup = scalarArg(ctx, s, args[0]);
  if (isError(lookup)) return lookup;
  const vec = vectorArg(ctx, s, args[1]);
  if (!Array.isArray(vec)) return vec;
  let matchType = 1;
  if (args.length >= 3) {
    const mt = argNumber(ctx, s, args[2]);
    if (typeof mt !== 'number') return mt;
    matchType = Math.trunc(mt);
  }
  const isWild = lookup.t === 'string' && /[*?]/.test(lookup.v);
  if (matchType === 0) {
    for (let i = 0; i < vec.length; i++) {
      const v = vec[i];
      if (isWild) {
        if (v.t === 'string' && wildcardToRegExp(lookup.v).test(v.v)) return numV(i + 1);
      } else if (compareValues(v, lookup) === 0) return numV(i + 1);
    }
    return errV('#NV!');
  }
  if (matchType > 0) {
    let best = -1;
    for (let i = 0; i < vec.length; i++) {
      const v = vec[i];
      if (isError(v)) return v;
      if (compareValues(v, lookup) <= 0) best = i;
      else break;
    }
    return best < 0 ? errV('#NV!') : numV(best + 1);
  }
  // matchType < 0: absteigend sortierte Liste, kleinster Wert >= Suchwert
  let best = -1;
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i];
    if (isError(v)) return v;
    if (compareValues(v, lookup) >= 0) best = i;
    else break;
  }
  return best < 0 ? errV('#NV!') : numV(best + 1);
});

def(['VERWEIS', 'LOOKUP'], (ctx, s, args) => {
  if (args.length < 2) return errV('#WERT!');
  const lookup = scalarArg(ctx, s, args[0]);
  if (isError(lookup)) return lookup;
  const lookupVec = vectorArg(ctx, s, args[1]);
  if (!Array.isArray(lookupVec)) return lookupVec;
  const resultVec = args.length >= 3 ? vectorArg(ctx, s, args[2]) : lookupVec;
  if (!Array.isArray(resultVec)) return resultVec;
  let best = -1;
  for (let i = 0; i < lookupVec.length; i++) {
    const v = lookupVec[i];
    if (isError(v)) continue;
    const cmp = compareValues(v, lookup);
    if (cmp === 0) {
      best = i;
      break;
    }
    if (cmp < 0 && (best < 0 || compareValues(v, lookupVec[best]) >= 0)) best = i;
  }
  if (best < 0) return errV('#NV!');
  return resultVec[best] ?? EMPTY;
});

/* --- Erweiterte Textfunktionen --- */

def(['SUCHEN', 'SEARCH'], (ctx, s, args) => {
  if (args.length < 2) return errV('#WERT!');
  const needle = argText(ctx, s, args[0]);
  if (typeof needle !== 'string') return needle;
  const hay = argText(ctx, s, args[1]);
  if (typeof hay !== 'string') return hay;
  let start = 1;
  if (args.length >= 3) {
    const st = argNumber(ctx, s, args[2]);
    if (typeof st !== 'number') return st;
    start = Math.trunc(st);
  }
  if (start < 1 || start > hay.length + 1) return errV('#WERT!');
  const re = wildcardSearchRegExp(needle);
  const m = re.exec(hay.slice(start - 1));
  return m ? numV(start + m.index) : errV('#WERT!');
});

def(['FINDEN', 'FIND'], (ctx, s, args) => {
  if (args.length < 2) return errV('#WERT!');
  const needle = argText(ctx, s, args[0]);
  if (typeof needle !== 'string') return needle;
  const hay = argText(ctx, s, args[1]);
  if (typeof hay !== 'string') return hay;
  let start = 1;
  if (args.length >= 3) {
    const st = argNumber(ctx, s, args[2]);
    if (typeof st !== 'number') return st;
    start = Math.trunc(st);
  }
  if (start < 1 || start > hay.length + 1) return errV('#WERT!');
  const idx = hay.indexOf(needle, start - 1);
  return idx < 0 ? errV('#WERT!') : numV(idx + 1);
});

def(['ERSETZEN', 'REPLACE'], (ctx, s, args) => {
  if (args.length < 4) return errV('#WERT!');
  const old = argText(ctx, s, args[0]);
  if (typeof old !== 'string') return old;
  const start = argNumber(ctx, s, args[1]);
  if (typeof start !== 'number') return start;
  const count = argNumber(ctx, s, args[2]);
  if (typeof count !== 'number') return count;
  const repl = argText(ctx, s, args[3]);
  if (typeof repl !== 'string') return repl;
  const st = Math.trunc(start);
  if (st < 1 || count < 0) return errV('#WERT!');
  const chars = Array.from(old);
  return strV(chars.slice(0, st - 1).join('') + repl + chars.slice(st - 1 + Math.trunc(count)).join(''));
});

def(['WECHSELN', 'SUBSTITUTE'], (ctx, s, args) => {
  if (args.length < 3) return errV('#WERT!');
  const text = argText(ctx, s, args[0]);
  if (typeof text !== 'string') return text;
  const old = argText(ctx, s, args[1]);
  if (typeof old !== 'string') return old;
  const repl = argText(ctx, s, args[2]);
  if (typeof repl !== 'string') return repl;
  if (old === '') return strV(text);
  if (args.length >= 4) {
    const inst = argNumber(ctx, s, args[3]);
    if (typeof inst !== 'number') return inst;
    const n = Math.trunc(inst);
    if (n < 1) return errV('#WERT!');
    let idx = -1;
    for (let k = 0; k < n; k++) {
      idx = text.indexOf(old, idx + 1);
      if (idx < 0) return strV(text);
    }
    return strV(text.slice(0, idx) + repl + text.slice(idx + old.length));
  }
  return strV(text.split(old).join(repl));
});

def(['TEXT'], (ctx, s, args) => {
  if (args.length < 2) return errV('#WERT!');
  const v = scalarArg(ctx, s, args[0]);
  if (isError(v)) return v;
  const fmt = argText(ctx, s, args[1]);
  if (typeof fmt !== 'string') return fmt;
  if (v.t === 'number') return strV(formatCustomNumber(v.v, fmt));
  if (v.t === 'string') {
    const n = coerceNumber(v);
    if (typeof n === 'number' && /[0#]/.test(fmt)) return strV(formatCustomNumber(n, fmt));
  }
  return strV(toText(v));
});

def(['TEXTVERKETTEN', 'TEXTJOIN'], (ctx, s, args) => {
  if (args.length < 3) return errV('#WERT!');
  const delim = argText(ctx, s, args[0]);
  if (typeof delim !== 'string') return delim;
  const ignoreV = scalarArg(ctx, s, args[1]);
  if (isError(ignoreV)) return ignoreV;
  const ignore = coerceBool(ignoreV);
  if (typeof ignore === 'string') return errV(ignore);
  const { cells } = flatCells(ctx, s, args.slice(2));
  const parts: string[] = [];
  for (const v of cells) {
    if (isError(v)) return v;
    const t = toText(v);
    if (ignore && t === '') continue;
    parts.push(t);
  }
  return strV(parts.join(delim));
});

/* --- Erweiterte Datums- und Zeitfunktionen --- */

function ymdToSerial(y: number, m: number, d: number): number {
  const year = y >= 0 && y < 1900 ? y + 1900 : y;
  return dateToSerial(new Date(year, m - 1, d));
}

def(['DATUM', 'DATE'], (ctx, s, args) => {
  if (args.length < 3) return errV('#WERT!');
  const y = argNumber(ctx, s, args[0]);
  if (typeof y !== 'number') return y;
  const m = argNumber(ctx, s, args[1]);
  if (typeof m !== 'number') return m;
  const d = argNumber(ctx, s, args[2]);
  if (typeof d !== 'number') return d;
  return numV(Math.floor(ymdToSerial(Math.trunc(y), Math.trunc(m), Math.trunc(d))));
});

function serialArg(ctx: EvalContext, s: number, args: Node[]): number | Value {
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  return n;
}

def(['JAHR', 'YEAR'], (ctx, s, args) => {
  const n = serialArg(ctx, s, args);
  if (typeof n !== 'number') return n;
  return numV(serialToDate(n).getUTCFullYear());
});

def(['MONAT', 'MONTH'], (ctx, s, args) => {
  const n = serialArg(ctx, s, args);
  if (typeof n !== 'number') return n;
  return numV(serialToDate(n).getUTCMonth() + 1);
});

def(['TAG', 'DAY'], (ctx, s, args) => {
  const n = serialArg(ctx, s, args);
  if (typeof n !== 'number') return n;
  return numV(serialToDate(n).getUTCDate());
});

def(['WOCHENTAG', 'WEEKDAY'], (ctx, s, args) => {
  const n = serialArg(ctx, s, args);
  if (typeof n !== 'number') return n;
  let type = 1;
  if (args.length >= 2) {
    const t = argNumber(ctx, s, args[1]);
    if (typeof t !== 'number') return t;
    type = Math.trunc(t);
  }
  const day = serialToDate(n).getUTCDay(); // 0 = Sonntag
  if (type === 1) return numV(day + 1);
  if (type === 2) return numV(((day + 6) % 7) + 1);
  if (type === 3) return numV((day + 6) % 7);
  return errV('#ZAHL!');
});

def(['NETTOARBEITSTAGE', 'NETWORKDAYS'], (ctx, s, args) => {
  if (args.length < 2) return errV('#WERT!');
  const a = serialArg(ctx, s, [args[0]]);
  if (typeof a !== 'number') return a;
  const b = serialArg(ctx, s, [args[1]]);
  if (typeof b !== 'number') return b;
  let start = Math.floor(Math.min(a, b));
  const end = Math.floor(Math.max(a, b));
  const sign = a <= b ? 1 : -1;
  if (end - start > 3652500) return errV('#ZAHL!');
  const holidays = new Set<number>();
  if (args.length >= 3) {
    const { cells } = flatCells(ctx, s, [args[2]]);
    for (const v of cells) {
      if (v.t === 'number') holidays.add(Math.floor(v.v));
    }
  }
  let count = 0;
  for (let d = start; d <= end; d++) {
    const wd = serialToDate(d).getUTCDay();
    if (wd !== 0 && wd !== 6 && !holidays.has(d)) count++;
  }
  start = 0;
  return numV(sign * count);
});

/* --- Dynamische Array-Funktionen --- */

def(['FILTER'], (ctx, s, args) => {
  if (args.length < 2) return errV('#WERT!');
  const m = matrixArg(ctx, s, args[0]);
  const inc = matrixArg(ctx, s, args[1]);
  const rows = m.length;
  const cols = m[0]?.length ?? 0;
  if (!rows || !cols) return errV('#NV!');
  const truthy = (v: Value): boolean | Value => {
    if (isError(v)) return v;
    const b = coerceBool(v);
    return typeof b === 'string' ? errV(b) : b;
  };
  let out: Value[][];
  const incRows = inc.length;
  const incCols = inc[0]?.length ?? 0;
  if (incRows === rows && (incCols === 1 || incCols === cols)) {
    out = [];
    for (let r = 0; r < rows; r++) {
      let keep = true;
      for (let c = 0; c < incCols; c++) {
        const t = truthy(inc[r]?.[c] ?? EMPTY);
        if (isError(t as Value)) return t as Value;
        if (!t) {
          keep = false;
          if (incCols === 1) break;
        }
      }
      if (keep) out.push(m[r]);
    }
  } else if (incRows === 1 && incCols === cols) {
    const keepCols: number[] = [];
    for (let c = 0; c < cols; c++) {
      const t = truthy(inc[0]?.[c] ?? EMPTY);
      if (isError(t as Value)) return t as Value;
      if (t) keepCols.push(c);
    }
    out = m.map((row) => keepCols.map((c) => row[c] ?? EMPTY));
  } else {
    return errV('#WERT!');
  }
  if (!out.length || !(out[0]?.length ?? 0)) {
    if (args.length >= 3) return scalarArg(ctx, s, args[2]);
    return errV('#NV!');
  }
  return { t: 'range', values: out };
});

function compareForSort(a: Value, b: Value): number {
  const ae = a.t === 'empty';
  const be = b.t === 'empty';
  if (ae && be) return 0;
  if (ae) return 1;
  if (be) return -1;
  const ax = isError(a);
  const bx = isError(b);
  if (ax && bx) return 0;
  if (ax) return 1;
  if (bx) return -1;
  return compareValues(a, b);
}

def(['SORTIEREN', 'SORT'], (ctx, s, args) => {
  if (!args.length) return errV('#WERT!');
  const m = matrixArg(ctx, s, args[0]).map((row) => row.slice());
  const rows = m.length;
  const cols = m[0]?.length ?? 0;
  if (!rows || !cols) return errV('#NV!');
  let sortIndex = 1;
  if (args.length >= 2) {
    const si = argNumber(ctx, s, args[1]);
    if (typeof si !== 'number') return si;
    sortIndex = Math.trunc(si);
  }
  let order = 1;
  if (args.length >= 3) {
    const so = argNumber(ctx, s, args[2]);
    if (typeof so !== 'number') return so;
    order = Math.trunc(so);
  }
  let byCol = false;
  if (args.length >= 4) {
    const bc = scalarArg(ctx, s, args[3]);
    if (isError(bc)) return bc;
    const b = coerceBool(bc);
    if (typeof b === 'string') return errV(b);
    byCol = b;
  }
  const dir = order < 0 ? -1 : 1;
  if (!byCol) {
    if (sortIndex < 1 || sortIndex > cols) return errV('#WERT!');
    m.sort((a, b) => dir * compareForSort(a[sortIndex - 1] ?? EMPTY, b[sortIndex - 1] ?? EMPTY));
    return { t: 'range', values: m };
  }
  if (sortIndex < 1 || sortIndex > rows) return errV('#WERT!');
  const colIdx = Array.from({ length: cols }, (_, c) => c);
  colIdx.sort((a, b) => dir * compareForSort(m[sortIndex - 1]?.[a] ?? EMPTY, m[sortIndex - 1]?.[b] ?? EMPTY));
  return { t: 'range', values: m.map((row) => colIdx.map((c) => row[c] ?? EMPTY)) };
});

function valueKey(v: Value): string {
  if (v.t === 'empty') return 'e:';
  if (v.t === 'number') return `n:${v.v}`;
  if (v.t === 'boolean') return `b:${v.v ? 1 : 0}`;
  if (v.t === 'string') return `s:${v.v.toLowerCase()}`;
  return `x:${v.v}`;
}

def(['EINDEUTIG', 'UNIQUE'], (ctx, s, args) => {
  if (!args.length) return errV('#WERT!');
  const m = matrixArg(ctx, s, args[0]);
  const rows = m.length;
  const cols = m[0]?.length ?? 0;
  if (!rows || !cols) return errV('#NV!');
  let byCol = false;
  let exactlyOnce = false;
  if (args.length >= 2) {
    const bc = scalarArg(ctx, s, args[1]);
    if (isError(bc)) return bc;
    const b = coerceBool(bc);
    if (typeof b === 'string') return errV(b);
    byCol = b;
  }
  if (args.length >= 3) {
    const eo = scalarArg(ctx, s, args[2]);
    if (isError(eo)) return eo;
    const b = coerceBool(eo);
    if (typeof b === 'string') return errV(b);
    exactlyOnce = b;
  }
  if (!byCol) {
    const counts = new Map<string, number>();
    const keys = m.map((row) => row.map(valueKey).join('\u0001'));
    for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
    const seen = new Set<string>();
    const out: Value[][] = [];
    for (let r = 0; r < rows; r++) {
      const k = keys[r];
      const c = counts.get(k) ?? 0;
      if (exactlyOnce ? c !== 1 : seen.has(k)) continue;
      seen.add(k);
      out.push(m[r]);
    }
    return out.length ? { t: 'range', values: out } : errV('#NV!');
  }
  const keys: string[] = [];
  for (let c = 0; c < cols; c++) keys.push(m.map((row) => valueKey(row[c] ?? EMPTY)).join('\u0001'));
  const counts = new Map<string, number>();
  for (const k of keys) counts.set(k, (counts.get(k) ?? 0) + 1);
  const seen = new Set<string>();
  const keep: number[] = [];
  for (let c = 0; c < cols; c++) {
    const k = keys[c];
    const cnt = counts.get(k) ?? 0;
    if (exactlyOnce ? cnt !== 1 : seen.has(k)) continue;
    seen.add(k);
    keep.push(c);
  }
  if (!keep.length) return errV('#NV!');
  return { t: 'range', values: m.map((row) => keep.map((c) => row[c] ?? EMPTY)) };
});

def(['SEQUENZ', 'SEQUENCE'], (ctx, s, args) => {
  if (!args.length) return errV('#WERT!');
  const rv = argNumber(ctx, s, args[0]);
  if (typeof rv !== 'number') return rv;
  const rows = Math.trunc(rv);
  let cols = 1;
  if (args.length >= 2) {
    const cv = argNumber(ctx, s, args[1]);
    if (typeof cv !== 'number') return cv;
    cols = Math.trunc(cv);
  }
  let start = 1;
  if (args.length >= 3) {
    const sv = argNumber(ctx, s, args[2]);
    if (typeof sv !== 'number') return sv;
    start = sv;
  }
  let step = 1;
  if (args.length >= 4) {
    const stv = argNumber(ctx, s, args[3]);
    if (typeof stv !== 'number') return stv;
    step = stv;
  }
  if (rows < 1 || cols < 1) return errV('#WERT!');
  if (rows * cols > 100000) return errV('#ZAHL!');
  const out: Value[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: Value[] = [];
    for (let c = 0; c < cols; c++) row.push(numV(start + (r * cols + c) * step));
    out.push(row);
  }
  return { t: 'range', values: out };
});

/* --- Finanzfunktionen --- */

function roundMoney(n: number): number {
  return Math.round(n * 1e10) / 1e10;
}

function payArgs(ctx: EvalContext, s: number, args: Node[]): { rate: number; nper: number; pmt: number; pv: number; fv: number; type: number } | Value {
  const rate = argNumber(ctx, s, args[0], 0);
  if (typeof rate !== 'number') return rate;
  const nper = argNumber(ctx, s, args[1], 0);
  if (typeof nper !== 'number') return nper;
  const pmt = argNumber(ctx, s, args[2], 0);
  if (typeof pmt !== 'number') return pmt;
  let pv = 0;
  let fv = 0;
  let type = 0;
  if (args.length >= 4) {
    const p = argNumber(ctx, s, args[3], 0);
    if (typeof p !== 'number') return p;
    pv = p;
  }
  return { rate, nper, pmt, pv, fv, type };
}

function finPV(rate: number, nper: number, pmt: number, fv: number, type: number): number {
  if (rate === 0) return -(fv + pmt * nper);
  const f = Math.pow(1 + rate, nper);
  return -(fv + pmt * (1 + rate * type) * ((f - 1) / rate)) / f;
}

function finFV(rate: number, nper: number, pmt: number, pv: number, type: number): number {
  if (rate === 0) return -(pv + pmt * nper);
  const f = Math.pow(1 + rate, nper);
  return -(pv * f + pmt * (1 + rate * type) * ((f - 1) / rate));
}

function finPMT(rate: number, nper: number, pv: number, fv: number, type: number): number {
  if (nper === 0) return NaN;
  if (rate === 0) return -(pv + fv) / nper;
  const f = Math.pow(1 + rate, nper);
  const den = (1 + rate * type) * (f - 1);
  if (den === 0) return NaN;
  return (-(pv * f + fv) * rate) / den;
}

def(['BW', 'PV'], (ctx, s, args) => {
  if (args.length < 3) return errV('#WERT!');
  const rate = argNumber(ctx, s, args[0]);
  if (typeof rate !== 'number') return rate;
  const nper = argNumber(ctx, s, args[1]);
  if (typeof nper !== 'number') return nper;
  const pmt = argNumber(ctx, s, args[2]);
  if (typeof pmt !== 'number') return pmt;
  let fv = 0;
  if (args.length >= 4) {
    const v = argNumber(ctx, s, args[3], 0);
    if (typeof v !== 'number') return v;
    fv = v;
  }
  let type = 0;
  if (args.length >= 5) {
    const v = argNumber(ctx, s, args[4], 0);
    if (typeof v !== 'number') return v;
    type = Math.trunc(v);
  }
  const res = finPV(rate, nper, pmt, fv, type);
  return Number.isFinite(res) ? numV(roundMoney(res)) : errV('#ZAHL!');
});

def(['ZW', 'FV'], (ctx, s, args) => {
  if (args.length < 3) return errV('#WERT!');
  const rate = argNumber(ctx, s, args[0]);
  if (typeof rate !== 'number') return rate;
  const nper = argNumber(ctx, s, args[1]);
  if (typeof nper !== 'number') return nper;
  const pmt = argNumber(ctx, s, args[2]);
  if (typeof pmt !== 'number') return pmt;
  let pv = 0;
  if (args.length >= 4) {
    const v = argNumber(ctx, s, args[3], 0);
    if (typeof v !== 'number') return v;
    pv = v;
  }
  let type = 0;
  if (args.length >= 5) {
    const v = argNumber(ctx, s, args[4], 0);
    if (typeof v !== 'number') return v;
    type = Math.trunc(v);
  }
  const res = finFV(rate, nper, pmt, pv, type);
  return Number.isFinite(res) ? numV(roundMoney(res)) : errV('#ZAHL!');
});

def(['RMZ', 'PMT'], (ctx, s, args) => {
  if (args.length < 3) return errV('#WERT!');
  const rate = argNumber(ctx, s, args[0]);
  if (typeof rate !== 'number') return rate;
  const nper = argNumber(ctx, s, args[1]);
  if (typeof nper !== 'number') return nper;
  const pv = argNumber(ctx, s, args[2]);
  if (typeof pv !== 'number') return pv;
  let fv = 0;
  if (args.length >= 4) {
    const v = argNumber(ctx, s, args[3], 0);
    if (typeof v !== 'number') return v;
    fv = v;
  }
  let type = 0;
  if (args.length >= 5) {
    const v = argNumber(ctx, s, args[4], 0);
    if (typeof v !== 'number') return v;
    type = Math.trunc(v);
  }
  const res = finPMT(rate, nper, pv, fv, type);
  return Number.isFinite(res) ? numV(roundMoney(res)) : errV('#ZAHL!');
});

def(['NBW', 'NPV'], (ctx, s, args) => {
  if (args.length < 2) return errV('#WERT!');
  const rate = argNumber(ctx, s, args[0]);
  if (typeof rate !== 'number') return rate;
  const { nums, error } = collectNumbers(ctx, s, args.slice(1));
  if (error) return error;
  let sum = 0;
  for (let i = 0; i < nums.length; i++) sum += nums[i] / Math.pow(1 + rate, i + 1);
  return numV(roundMoney(sum));
});

function solveRate(f: (r: number) => number, guess: number): number | null {
  let r = guess;
  for (let i = 0; i < 100; i++) {
    if (r <= -1) r = -0.999999;
    const y = f(r);
    if (!Number.isFinite(y)) return null;
    if (Math.abs(y) < 1e-9) return r;
    const h = 1e-6;
    const dy = (f(r + h) - f(r - h)) / (2 * h);
    if (!Number.isFinite(dy) || Math.abs(dy) < 1e-14) return null;
    const next = r - y / dy;
    if (!Number.isFinite(next)) return null;
    if (Math.abs(next - r) < 1e-12) return next;
    r = next;
  }
  return Math.abs(f(r)) < 1e-6 ? r : null;
}

def(['IKV', 'IRR'], (ctx, s, args) => {
  if (!args.length) return errV('#WERT!');
  const { nums, error } = collectNumbers(ctx, s, [args[0]]);
  if (error) return error;
  if (nums.length < 2) return errV('#ZAHL!');
  let guess = 0.1;
  if (args.length >= 2) {
    const g = argNumber(ctx, s, args[1], 0.1);
    if (typeof g !== 'number') return g;
    guess = g;
  }
  const npv = (r: number) => nums.reduce((acc, cf, i) => acc + cf / Math.pow(1 + r, i), 0);
  const root = solveRate(npv, guess);
  return root == null ? errV('#ZAHL!') : numV(Math.round(root * 1e8) / 1e8);
});

def(['ZINS', 'RATE'], (ctx, s, args) => {
  if (args.length < 3) return errV('#WERT!');
  const nper = argNumber(ctx, s, args[0]);
  if (typeof nper !== 'number') return nper;
  const pmt = argNumber(ctx, s, args[1]);
  if (typeof pmt !== 'number') return pmt;
  const pv = argNumber(ctx, s, args[2]);
  if (typeof pv !== 'number') return pv;
  let fv = 0;
  let type = 0;
  let guess = 0.1;
  if (args.length >= 4) {
    const v = argNumber(ctx, s, args[3], 0);
    if (typeof v !== 'number') return v;
    fv = v;
  }
  if (args.length >= 5) {
    const v = argNumber(ctx, s, args[4], 0);
    if (typeof v !== 'number') return v;
    type = Math.trunc(v);
  }
  if (args.length >= 6) {
    const v = argNumber(ctx, s, args[5], 0.1);
    if (typeof v !== 'number') return v;
    guess = v;
  }
  if (nper <= 0) return errV('#ZAHL!');
  const f = (r: number) => {
    if (r === 0) return pv + pmt * nper + fv;
    const p = Math.pow(1 + r, nper);
    return pv * p + pmt * (1 + r * type) * ((p - 1) / r) + fv;
  };
  const root = solveRate(f, guess);
  return root == null ? errV('#ZAHL!') : numV(Math.round(root * 1e8) / 1e8);
});

/* --- Datenbankfunktionen (D...): Datenbank, Feld, Kriterien --- */

function dbFilter(args: Node[], ctx: EvalContext, s: number): { values: Value[]; fieldName: string } | Value {
  if (args.length < 3) return errV('#WERT!');
  const db = matrixArg(ctx, s, args[0]);
  const header = db[0] ?? [];
  const rows = db.slice(1);
  if (!rows.length || !header.length) return errV('#WERT!');
  const fieldV = scalarArg(ctx, s, args[1]);
  if (isError(fieldV)) return fieldV;
  let colIdx = -1;
  let fieldName = '';
  if (fieldV.t === 'number') {
    colIdx = Math.trunc(fieldV.v) - 1;
  } else {
    const name = toText(fieldV).trim().toLowerCase();
    colIdx = header.findIndex((h) => toText(h).trim().toLowerCase() === name);
    fieldName = toText(fieldV);
  }
  if (colIdx < 0 || colIdx >= header.length) return errV('#WERT!');
  if (!fieldName) fieldName = toText(header[colIdx]);
  const crit = matrixArg(ctx, s, args[2]);
  const critHeader = crit[0] ?? [];
  const critRows = crit.slice(1).filter((r) => r.some((v) => !(v.t === 'empty' || (v.t === 'string' && v.v.trim() === ''))));
  if (!critRows.length) return errV('#WERT!');
  const critCols = critHeader.map((h) => {
    const name = toText(h).trim().toLowerCase();
    return header.findIndex((hh) => toText(hh).trim().toLowerCase() === name);
  });
  if (critCols.some((c) => c < 0)) return errV('#BEZUG!');
  const out: Value[] = [];
  for (const row of rows) {
    const hit = critRows.some((cr) =>
      cr.every((cv, i) => {
        if (cv.t === 'empty' || (cv.t === 'string' && cv.v.trim() === '')) return true;
        return matchesCriteria(row[critCols[i]] ?? EMPTY, cv);
      }),
    );
    if (hit) out.push(row[colIdx] ?? EMPTY);
  }
  return { values: out, fieldName };
}

function dbNumbers(ctx: EvalContext, s: number, args: Node[]): number[] | Value {
  const res = dbFilter(args, ctx, s);
  if (!('values' in res)) return res;
  const nums: number[] = [];
  for (const v of res.values) if (v.t === 'number') nums.push(v.v);
  return nums;
}

def(['DBSUMME', 'DSUM'], (ctx, s, args) => {
  const nums = dbNumbers(ctx, s, args);
  if (!Array.isArray(nums)) return nums;
  return numV(nums.reduce((a, b) => a + b, 0));
});

def(['DBANZAHL', 'DCOUNT'], (ctx, s, args) => {
  const nums = dbNumbers(ctx, s, args);
  if (!Array.isArray(nums)) return nums;
  return numV(nums.length);
});

def(['DBMITTELWERT', 'DAVERAGE'], (ctx, s, args) => {
  const nums = dbNumbers(ctx, s, args);
  if (!Array.isArray(nums)) return nums;
  if (!nums.length) return errV('#DIV/0!');
  return numV(nums.reduce((a, b) => a + b, 0) / nums.length);
});

def(['DBMAX', 'DMAX'], (ctx, s, args) => {
  const nums = dbNumbers(ctx, s, args);
  if (!Array.isArray(nums)) return nums;
  return nums.length ? numV(Math.max(...nums)) : numV(0);
});

def(['DBMIN', 'DMIN'], (ctx, s, args) => {
  const nums = dbNumbers(ctx, s, args);
  if (!Array.isArray(nums)) return nums;
  return nums.length ? numV(Math.min(...nums)) : numV(0);
});

/* --- Prognose --- */

def(['PROGNOSE', 'FORECAST', 'FORECAST.LINEAR'], (ctx, s, args) => {
  if (args.length < 3) return errV('#WERT!');
  const x = argNumber(ctx, s, args[0]);
  if (typeof x !== 'number') return x;
  const yM = matrixArg(ctx, s, args[1]).flat();
  const xM = matrixArg(ctx, s, args[2]).flat();
  const ys = yM.filter((v): v is { t: 'number'; v: number } => v.t === 'number').map((v) => v.v);
  const xs = xM.filter((v): v is { t: 'number'; v: number } => v.t === 'number').map((v) => v.v);
  if (ys.length !== xs.length) return errV('#NV!');
  if (ys.length < 2) return errV('#DIV/0!');
  const n = ys.length;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sx += xs[i];
    sy += ys[i];
    sxx += xs[i] * xs[i];
    sxy += xs[i] * ys[i];
  }
  const den = n * sxx - sx * sx;
  if (den === 0) return errV('#DIV/0!');
  const slope = (n * sxy - sx * sy) / den;
  const intercept = (sy - slope * sx) / n;
  return numV(intercept + slope * x);
});

/* --- Information und Technik --- */

def(['ISTNV', 'ISNA'], (ctx, s, args) => {
  const v = args.length ? scalarArg(ctx, s, args[0]) : errV('#NV!');
  return boolV(v.t === 'error' && v.v === '#NV!');
});

def(['ISTGERADE', 'ISEVEN'], (ctx, s, args) => {
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  return boolV(Math.trunc(n) % 2 === 0);
});

def(['ISTUNGERADE', 'ISODD'], (ctx, s, args) => {
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  return boolV(Math.abs(Math.trunc(n) % 2) === 1);
});

def(['TYP', 'TYPE'], (ctx, s, args) => {
  if (!args.length) return errV('#WERT!');
  const v = scalarArg(ctx, s, args[0]);
  if (v.t === 'number' || v.t === 'empty') return numV(1);
  if (v.t === 'string') return numV(2);
  if (v.t === 'boolean') return numV(4);
  if (v.t === 'error') return numV(16);
  return numV(1);
});

def(['NV', 'NA'], () => errV('#NV!'));

def(['GRAD', 'DEGREES'], (ctx, s, args) => {
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  return numV((n * 180) / Math.PI);
});

def(['BOGENMASS', 'RADIANS'], (ctx, s, args) => {
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  return numV((n * Math.PI) / 180);
});

def(['SIN'], (ctx, s, args) => {
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  return numV(Math.sin(n));
});

def(['COS'], (ctx, s, args) => {
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  return numV(Math.cos(n));
});

def(['TAN'], (ctx, s, args) => {
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  return numV(Math.tan(n));
});

def(['LOG'], (ctx, s, args) => {
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  let base = 10;
  if (args.length >= 2) {
    const b = argNumber(ctx, s, args[1]);
    if (typeof b !== 'number') return b;
    base = b;
  }
  if (n <= 0 || base <= 0 || base === 1) return errV('#ZAHL!');
  return numV(Math.log(n) / Math.log(base));
});

def(['LN'], (ctx, s, args) => {
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  if (n <= 0) return errV('#ZAHL!');
  return numV(Math.log(n));
});

def(['EXP'], (ctx, s, args) => {
  const n = argNumber(ctx, s, args[0]);
  if (typeof n !== 'number') return n;
  return numV(Math.exp(n));
});

def(['PI'], () => numV(Math.PI));

/* --- Dispatcher --- */

export function callFunction(ctx: EvalContext, sheet: number, name: string, args: Node[]): EvalResult {
  const key = name.toUpperCase();
  const impl = FUNCS[key] ?? translateFunctionName(key);
  if (!impl) return errV('#NAME?');
  try {
    return impl(ctx, sheet, args);
  } catch (e) {
    if (e instanceof FormulaParseError) return errV(e.code);
    return errV('#WERT!');
  }
}

const EN_TO_DE: Record<string, string> = {
  SUM: 'SUMME',
  AVERAGE: 'MITTELWERT',
  IF: 'WENN',
  AND: 'UND',
  OR: 'ODER',
  NOT: 'NICHT',
  COUNT: 'ANZAHL',
  COUNTA: 'ANZAHLLEEREZELLEN',
  VLOOKUP: 'SVERWEIS',
  XLOOKUP: 'XVERWEIS',
  HLOOKUP: 'WVERWEIS',
  ROUND: 'RUNDEN',
  ROUNDUP: 'AUFRUNDEN',
  ROUNDDOWN: 'ABRUNDEN',
  INT: 'GANZZAHL',
  SQRT: 'WURZEL',
  POWER: 'POTENZ',
  PRODUCT: 'PRODUKT',
  TODAY: 'HEUTE',
  NOW: 'JETZT',
  LEN: 'LÄNGE',
  LEFT: 'LINKS',
  RIGHT: 'RECHTS',
  MID: 'TEIL',
  CONCATENATE: 'VERKETTEN',
  SUMIF: 'SUMMEWENN',
  COUNTIF: 'ZÄHLENWENN',
  IFERROR: 'WENNFEHLER',
  RANK: 'RANG',
  ISERROR: 'ISTFEHLER',
  ISNUMBER: 'ISTZAHL',
  ISTEXT: 'ISTTEXT',
  ISBLANK: 'ISTLEER',
  UPPER: 'GROSS',
  LOWER: 'KLEIN',
  TRIM: 'GLÄTTEN',
};

function translateFunctionName(name: string): FnImpl | undefined {
  const de = EN_TO_DE[name];
  return de ? FUNCS[de] : undefined;
}

export const SUPPORTED_FUNCTIONS = Object.keys(FUNCS).sort();
