import type { CellStyle, SheetData, Workbook } from '../types';
import { cellRef, colToLetters, parseRangeBounds } from './address';
import { createContext, evalCell } from './engine';
import { formatValueWithStyle, type Value } from './values';
import { sheetBounds } from './workbook';

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cssColor(hex: string | undefined): string | null {
  if (!hex) return null;
  const t = hex.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(t)) return t;
  return null;
}

function cellCss(style: CellStyle | undefined): string {
  if (!style) return '';
  const parts: string[] = [];
  if (style.bold) parts.push('font-weight:700');
  if (style.italic) parts.push('font-style:italic');
  if (style.underline) parts.push('text-decoration:underline');
  const color = cssColor(style.color);
  if (color) parts.push(`color:${color}`);
  const bg = cssColor(style.bg);
  if (bg) parts.push(`background:${bg}`);
  if (style.align) parts.push(`text-align:${style.align}`);
  if (style.valign) parts.push(`vertical-align:${style.valign === 'middle' ? 'middle' : style.valign}`);
  if (style.wrap) parts.push('white-space:pre-wrap');
  if (style.border && style.border !== 'none') {
    parts.push('border:1px solid var(--print-line)');
  }
  return parts.join(';');
}

function renderSheetHtml(wb: Workbook, sheetIndex: number, opts: { gridlines: boolean }): string {
  const sheet = wb.sheets[sheetIndex];
  if (!sheet) return '';
  const ctx = createContext(wb);
  const { maxRow, maxCol } = sheetBounds(sheet);
  const hidden = new Set(sheet.hiddenRows);
  if (maxRow < 0 || maxCol < 0) {
    return `<section class="sheet"><h2>${esc(sheet.name)}</h2><p class="empty">Leeres Blatt</p></section>`;
  }
  const cols: string[] = [];
  for (let c = 0; c <= maxCol; c++) {
    const w = sheet.colWidths[String(c)] ?? 110;
    cols.push(`<col style="width:${Math.round(w * 0.75)}px"/>`);
  }
  const merges = new Map<string, { rowspan: number; colspan: number }>();
  const covered = new Set<string>();
  for (const m of sheet.merges) {
    merges.set(cellRef(m.c1, m.r1), { rowspan: m.r2 - m.r1 + 1, colspan: m.c2 - m.c1 + 1 });
    for (let r = m.r1; r <= m.r2; r++) {
      for (let c = m.c1; c <= m.c2; c++) {
        if (!(r === m.r1 && c === m.c1)) covered.add(cellRef(c, r));
      }
    }
  }
  const rowsHtml: string[] = [];
  for (let r = 0; r <= maxRow; r++) {
    if (hidden.has(r)) continue;
    const cellsHtml: string[] = [];
    for (let c = 0; c <= maxCol; c++) {
      const addr = cellRef(c, r);
      if (covered.has(addr)) continue;
      const cell = sheet.cells[addr];
      const v: Value = evalCell(ctx, sheetIndex, c, r);
      const text = esc(formatValueWithStyle(v, cell?.style));
      const css = cellCss(cell?.style);
      const errClass = v.t === 'error' ? ' class="err"' : '';
      const merge = merges.get(addr);
      const attrs = merge ? ` rowspan="${merge.rowspan}" colspan="${merge.colspan}"` : '';
      const styleAttr = css ? ` style="${css}"` : '';
      cellsHtml.push(`<td${errClass}${attrs}${styleAttr}>${text.replace(/\n/g, '<br/>')}</td>`);
    }
    rowsHtml.push(`<tr>${cellsHtml.join('')}</tr>`);
  }
  return `
  <section class="sheet">
    <h2>${esc(sheet.name)}</h2>
    <table class="${opts.gridlines ? 'grid' : ''}">
      <colgroup>${cols.join('')}</colgroup>
      <tbody>${rowsHtml.join('')}</tbody>
    </table>
  </section>`;
}

/** Erzeugt eigenständiges HTML für die Druckansicht / den PDF-Export (alle sichtbaren Blätter). */
export function workbookToPrintHtml(wb: Workbook, opts: { sheetIndex?: number; gridlines?: boolean } = {}): string {
  const gridlines = opts.gridlines !== false;
  const indices = opts.sheetIndex != null ? [opts.sheetIndex] : wb.sheets.map((_, i) => i);
  const sections = indices.map((i) => renderSheetHtml(wb, i, { gridlines })).join('\n');
  return `<!doctype html>
<html lang="de">
<head>
<meta charset="utf-8"/>
<title>${esc(wb.title)}</title>
<style>
  :root { --print-line: #b9c6bf; }
  @page { size: A4 landscape; margin: 10mm; }
  * { box-sizing: border-box; }
  body { margin: 0; color: #15211b; font-family: 'Segoe UI', Arial, sans-serif; font-size: 9.5pt; background: #fff; }
  .sheet { margin-bottom: 14mm; }
  .sheet h2 { font-size: 11pt; margin: 0 0 6px; padding-bottom: 4px; border-bottom: 2px solid #00b000; color: #0b3b1c; }
  table { border-collapse: collapse; width: auto; max-width: 100%; table-layout: fixed; }
  td { padding: 3px 6px; vertical-align: bottom; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border: 1px solid transparent; }
  table.grid td { border: 1px solid var(--print-line); }
  td.err { color: #c22; font-weight: 600; }
  .empty { color: #777; font-style: italic; }
  @media screen {
    body { background: #eef3f0; padding: 18px; }
    .sheet { background: #fff; padding: 16px; border-radius: 8px; box-shadow: 0 4px 18px rgba(0,0,0,.12); page-break-after: always; overflow: auto; }
  }
  @media print {
    .sheet { page-break-after: always; }
    .sheet:last-child { page-break-after: auto; }
  }
</style>
</head>
<body>
${sections}
</body>
</html>`;
}

export function usedRangeForSheet(sheet: SheetData): string {
  const { maxRow, maxCol } = sheetBounds(sheet);
  if (maxRow < 0 || maxCol < 0) return 'A1';
  return `A1:${cellRef(maxCol, maxRow)}`;
}

export { parseRangeBounds, colToLetters };
