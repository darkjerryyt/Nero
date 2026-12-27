import type { SheetData, Workbook } from '../types';
import { cellRef, colToLetters, colRowFromRef, parseRangeBounds } from './address';
import { createContext, evalCell } from './engine';
import { normalizeInput, formatValueWithStyle } from './values';
import { createSheet, createWorkbook, sheetBounds } from './workbook';

/** Erkennt das Trennzeichen an der ersten Zeile (außerhalb von Anführungszeichen). */
export function detectDelimiter(text: string): string {
  const firstLine = text.replace(/^\uFEFF/, '').split(/\r?\n/)[0] ?? '';
  const counts: Record<string, number> = { ';': 0, ',': 0, '\t': 0 };
  let inQuotes = false;
  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch in counts) counts[ch]++;
  }
  let best = ';';
  let bestCount = 0;
  for (const d of [';', ',', '\t']) {
    if (counts[d] > bestCount) {
      best = d;
      bestCount = counts[d];
    }
  }
  return best;
}

/** RFC-4180-kompatibler CSV-Parser (Anführungszeichen, doppelte Anführungszeichen, Zeilenumbrüche in Feldern). */
export function parseCsv(input: string, delimiter?: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const delim = delimiter ?? detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === '') {
      inQuotes = true;
      i++;
      continue;
    }
    if (ch === delim) {
      row.push(field);
      field = '';
      i++;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
      i++;
      continue;
    }
    field += ch;
    i++;
  }
  // Letzte Zeile
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Komplett leere Zeilen am Ende entfernen
  while (rows.length && rows[rows.length - 1].every((c) => c === '')) rows.pop();
  return rows;
}

function csvCellValue(raw: string, delimiter: string): { v?: string; f?: string } | null {
  if (raw === '') return null;
  if (raw.startsWith('=')) return { f: raw.slice(1) };
  if (delimiter === ';' && /^[+-]?\d+,\d+$/.test(raw.trim())) {
    return { v: raw.trim().replace(',', '.') };
  }
  const norm = normalizeInput(raw);
  if (norm.raw !== raw && norm.numFmt) return { v: norm.raw };
  return { v: raw === '' ? undefined : raw };
}

export function csvToSheet(text: string, name = 'CSV'): SheetData {
  const delimiter = detectDelimiter(text);
  const rows = parseCsv(text, delimiter);
  const sheet = createSheet(name.slice(0, 31) || 'CSV');
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      const cell = csvCellValue(row[c] ?? '', delimiter);
      if (cell) sheet.cells[cellRef(c, r)] = cell;
    }
  }
  return sheet;
}

export function csvToWorkbook(text: string, title = 'Import'): Workbook {
  const wb = createWorkbook(title);
  wb.sheets = [csvToSheet(text, 'CSV')];
  return wb;
}

function csvEscape(text: string, delimiter: string): string {
  if (text.includes(delimiter) || text.includes('"') || text.includes('\n') || text.includes('\r')) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/** Exportiert ein Blatt als CSV (Werte, keine Formeln; sichtbare Zeilen). */
export function sheetToCsv(wb: Workbook, sheetIndex: number, delimiter = ';'): string {
  const sheet = wb.sheets[sheetIndex];
  if (!sheet) return '';
  const ctx = createContext(wb);
  const { maxRow, maxCol } = sheetBounds(sheet);
  if (maxRow < 0 || maxCol < 0) return '';
  const hidden = new Set(sheet.hiddenRows);
  const lines: string[] = [];
  for (let r = 0; r <= maxRow; r++) {
    if (hidden.has(r)) continue;
    const fields: string[] = [];
    for (let c = 0; c <= maxCol; c++) {
      const cell = sheet.cells[cellRef(c, r)];
      const v = evalCell(ctx, sheetIndex, c, r);
      let text: string;
      if (v.t === 'number') {
        if ((cell?.style?.numFmt && cell.style.numFmt !== 'general') || cell?.style?.customNumFmt) {
          text = formatValueWithStyle(v, cell.style).replace(/\u00a0/g, ' ');
          if (delimiter === ',') text = text.replace(/\./g, '').replace(',', '.');
        } else {
          text = String(Math.round(v.v * 1e10) / 1e10);
          if (delimiter === ';') text = text.replace('.', ',');
        }
      } else if (v.t === 'boolean') text = v.v ? 'WAHR' : 'FALSCH';
      else if (v.t === 'empty') text = '';
      else text = v.v;
      fields.push(csvEscape(text, delimiter));
    }
    lines.push(fields.join(delimiter));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function workbookToCsv(wb: Workbook, delimiter = ';'): string {
  return sheetToCsv(wb, wb.activeSheet, delimiter);
}

export { parseRangeBounds, colToLetters, colRowFromRef };
