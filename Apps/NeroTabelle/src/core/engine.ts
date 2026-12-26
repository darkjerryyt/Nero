import type { Workbook } from '../types';
import { cellRef } from './address';
import { FormulaParseError, parseFormula, type Node } from './parser';
import {
  EMPTY,
  boolV,
  coerceBool,
  coerceNumber,
  compareValues,
  dateToSerial,
  errV,
  isError,
  literalToValue,
  numV,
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
}

export function createContext(wb: Workbook): EvalContext {
  return { wb, cache: new Map(), visiting: new Set() };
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

export function evalCell(ctx: EvalContext, sheetIndex: number, col: number, row: number): Value {
  const sheet = ctx.wb.sheets[sheetIndex];
  if (!sheet || col < 0 || row < 0) return errV('#BEZUG!');
  const key = cellKey(sheetIndex, col, row);
  const cached = ctx.cache.get(key);
  if (cached) return cached;
  if (ctx.visiting.has(key)) return errV('#ZYKLUS!');
  const cell = sheet.cells[cellRef(col, row)];
  if (!cell) {
    ctx.cache.set(key, EMPTY);
    return EMPTY;
  }
  let result: Value;
  if (cell.f != null && cell.f !== '') {
    ctx.visiting.add(key);
    try {
      const ast = parseFormula(cell.f);
      const raw = evalNode(ctx, sheetIndex, ast);
      if (isRangeResult(raw)) {
        if (raw.values.length === 1 && raw.values[0].length === 1) result = raw.values[0][0];
        else result = errV('#WERT!');
      } else {
        result = raw;
      }
    } catch (e) {
      result = errV(e instanceof FormulaParseError ? e.code : '#WERT!');
    } finally {
      ctx.visiting.delete(key);
    }
  } else {
    result = literalToValue(cell.v);
  }
  ctx.cache.set(key, result);
  return result;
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
    case 'name':
      return errV(node.name === '' ? '#WERT!' : '#NAME?');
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

function binary(ctx: EvalContext, sheet: number, op: string, lNode: Node, rNode: Node): Value {
  const l = scalarArg(ctx, sheet, lNode);
  if (isError(l)) return l;
  const r = scalarArg(ctx, sheet, rNode);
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

type FnImpl = (ctx: EvalContext, sheet: number, args: Node[]) => Value;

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

def(['ANZAHLLEEREZELLEN', 'COUNTA'], (ctx, s, args) => {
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

/* --- Dispatcher --- */

export function callFunction(ctx: EvalContext, sheet: number, name: string, args: Node[]): Value {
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
