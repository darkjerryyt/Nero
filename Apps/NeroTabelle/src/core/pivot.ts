import type { SheetData, Workbook } from '../types';
import { cellRef, parseRangeBounds } from './address';
import { createContext, evalCell } from './engine';
import { toText, type Value } from './values';
import { createSheet, createWorkbook } from './workbook';

export type PivotAgg = 'sum' | 'count' | 'avg' | 'min' | 'max';

export interface PivotConfig {
  rowField: number;
  colField: number | null;
  valueField: number;
  agg: PivotAgg;
}

export interface PivotResult {
  rowLabels: string[];
  colLabels: string[];
  matrix: (number | null)[][];
  rowTotals: (number | null)[];
  colTotals: (number | null)[];
  grandTotal: number | null;
}

interface Observation {
  row: string;
  col: string;
  present: boolean;
  num: number | null;
}

function aggregate(obs: Observation[], agg: PivotAgg): number | null {
  if (agg === 'count') return obs.filter((o) => o.present).length;
  const nums = obs.filter((o) => o.num != null).map((o) => o.num as number);
  if (!nums.length) return null;
  switch (agg) {
    case 'sum':
      return Math.round(nums.reduce((a, b) => a + b, 0) * 1e10) / 1e10;
    case 'avg':
      return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 1e10) / 1e10;
    case 'min':
      return Math.min(...nums);
    case 'max':
      return Math.max(...nums);
    default:
      return null;
  }
}

/**
 * Berechnet eine Pivot-Tabelle aus Datenzeilen (ohne Kopfzeile).
 * Spaltenindizes beziehen sich auf die Position in der jeweiligen Zeile.
 */
export function computePivot(rows: Value[][], config: PivotConfig): PivotResult {
  const observations: Observation[] = [];
  const rowSet = new Set<string>();
  const colSet = new Set<string>();
  for (const row of rows) {
    const rowKeyVal = row[config.rowField] ?? { t: 'empty' };
    const rowKey = toText(rowKeyVal).trim();
    const colKeyVal = config.colField != null ? row[config.colField] ?? { t: 'empty' } : null;
    const colKey = colKeyVal ? toText(colKeyVal).trim() : '';
    const val = row[config.valueField] ?? { t: 'empty' };
    const present = val.t !== 'empty' && !(val.t === 'string' && val.v.trim() === '');
    const num = val.t === 'number' ? val.v : present && typeof Number(toText(val).replace(',', '.')) === 'number' && toText(val).trim() !== '' && Number.isFinite(Number(toText(val).replace(',', '.'))) ? Number(toText(val).replace(',', '.')) : null;
    if (rowKey === '' && colKey === '' && !present) continue;
    observations.push({ row: rowKey, col: colKey, present, num });
    rowSet.add(rowKey);
    colSet.add(colKey);
  }
  const rowLabels = Array.from(rowSet).sort((a, b) => a.localeCompare(b, 'de'));
  const colLabels = config.colField != null ? Array.from(colSet).sort((a, b) => a.localeCompare(b, 'de')) : [''];
  const matrix: (number | null)[][] = [];
  const rowTotals: (number | null)[] = [];
  const colTotals: (number | null)[] = [];
  for (const rl of rowLabels) {
    const rowOut: (number | null)[] = [];
    for (const cl of colLabels) {
      const cellObs = observations.filter((o) => o.row === rl && (config.colField == null || o.col === cl));
      rowOut.push(cellObs.length ? aggregate(cellObs, config.agg) : config.agg === 'count' ? 0 : null);
    }
    matrix.push(rowOut);
    rowTotals.push(aggregate(observations.filter((o) => o.row === rl), config.agg));
  }
  for (const cl of colLabels) {
    const colObs = observations.filter((o) => o.col === cl);
    colTotals.push(colObs.length ? aggregate(colObs, config.agg) : config.agg === 'count' ? 0 : null);
  }
  const grandTotal = observations.length ? aggregate(observations, config.agg) : config.agg === 'count' ? 0 : null;
  return { rowLabels, colLabels, matrix, rowTotals, colTotals, grandTotal };
}

export interface PivotFieldInfo {
  headers: string[];
  rows: Value[][];
}

/** Liest einen Tabellenbereich (inkl. Kopfzeile) in Feldinformationen für die Pivot-Auswahl. */
export function pivotFieldsFromRange(wb: Workbook, sheetIndex: number, range: string): PivotFieldInfo {
  const sheet = wb.sheets[sheetIndex];
  if (!sheet) return { headers: [], rows: [] };
  const bounds = parseRangeBounds(range);
  if (!bounds) return { headers: [], rows: [] };
  const ectx = createContext(wb);
  const headers: string[] = [];
  for (let c = bounds.c1; c <= bounds.c2; c++) {
    const t = toText(evalCell(ectx, sheetIndex, c, bounds.r1)).trim();
    headers.push(t || cellRef(c, bounds.r1));
  }
  const rows: Value[][] = [];
  for (let r = bounds.r1 + 1; r <= bounds.r2; r++) {
    const row: Value[] = [];
    for (let c = bounds.c1; c <= bounds.c2; c++) row.push(evalCell(ectx, sheetIndex, c, r));
    if (row.some((v) => v.t !== 'empty' && !(v.t === 'string' && v.v === ''))) rows.push(row);
  }
  return { headers, rows };
}

/** Schreibt ein Pivot-Ergebnis als neues Blatt in die Arbeitsmappe. */
export function addPivotSheet(wb: Workbook, name: string, result: PivotResult, config: PivotConfig): number {
  const sheet = createSheet(uniqueSheetName(wb, name));
  const aggLabel: Record<PivotAgg, string> = {
    sum: 'Summe von',
    count: 'Anzahl von',
    avg: 'Mittelwert von',
    min: 'Minimum von',
    max: 'Maximum von',
  };
  let r = 0;
  sheet.cells[cellRef(0, 0)] = { v: `${aggLabel[config.agg]} Feld ${config.valueField + 1}`, style: { bold: true } };
  for (let ci = 0; ci < result.colLabels.length; ci++) {
    sheet.cells[cellRef(ci + 1, 0)] = {
      v: result.colLabels[ci] === '' ? 'Ergebnis' : result.colLabels[ci],
      style: { bold: true, bg: '#18231f', align: 'center' },
    };
  }
  if (result.colLabels.length > 1 || result.colLabels[0] !== '') {
    sheet.cells[cellRef(result.colLabels.length + 1, 0)] = { v: 'Gesamt', style: { bold: true, bg: '#18231f', align: 'center' } };
  }
  for (let ri = 0; ri < result.rowLabels.length; ri++) {
    sheet.cells[cellRef(0, ri + 1)] = { v: result.rowLabels[ri] || '(leer)', style: { bold: true, bg: '#18231f' } };
    for (let ci = 0; ci < result.colLabels.length; ci++) {
      const val = result.matrix[ri][ci];
      if (val != null) sheet.cells[cellRef(ci + 1, ri + 1)] = { v: String(val) };
    }
    if (result.colLabels.length > 1 || result.colLabels[0] !== '') {
      const t = result.rowTotals[ri];
      if (t != null) sheet.cells[cellRef(result.colLabels.length + 1, ri + 1)] = { v: String(t), style: { bold: true } };
    }
  }
  const lastRow = result.rowLabels.length + 1;
  const lastCol = result.colLabels.length + (result.colLabels.length > 1 || result.colLabels[0] !== '' ? 1 : 0);
  sheet.cells[cellRef(0, lastRow)] = { v: 'Gesamt', style: { bold: true, bg: '#18231f' } };
  for (let ci = 0; ci < result.colLabels.length; ci++) {
    const t = result.colTotals[ci];
    if (t != null) sheet.cells[cellRef(ci + 1, lastRow)] = { v: String(t), style: { bold: true } };
  }
  if (result.grandTotal != null) {
    sheet.cells[cellRef(lastCol, lastRow)] = { v: String(result.grandTotal), style: { bold: true, bg: '#18231f' } };
  }
  wb.sheets.push(sheet);
  return wb.sheets.length - 1;
}

function uniqueSheetName(wb: Workbook, base: string): string {
  let name = base.slice(0, 31) || 'Pivot';
  let n = 2;
  const lower = new Set(wb.sheets.map((s) => s.name.toLowerCase()));
  while (lower.has(name.toLowerCase())) {
    const suffix = ` (${n++})`;
    name = base.slice(0, 31 - suffix.length) + suffix;
  }
  return name;
}

export { createWorkbook };
