import type { ChartType } from '@nero/platform';
import type { SheetData, Workbook } from '../types';
import { cellRef, colRowFromRef, colToLetters, parseRangeBounds, type RangeBounds } from './address';
import { createContext, evalCell } from './engine';
import { formatGeneral, literalToValue, parseDateInput, serialToDateString, type Value } from './values';
import { cloneWorkbook, setCellInput } from './workbook';

/* ================================================================== */
/* Zielwertsuche (Goal Seek)                                           */
/* ================================================================== */

export interface GoalSeekResult {
  ok: boolean;
  /** Gefundener Eingabewert. */
  value?: number;
  /** Erreichter Zielwert. */
  target?: number;
  iterations: number;
  error?: string;
}

function cellPos(ref: string): { col: number; row: number } | null {
  const clean = ref.trim().replace(/^[^!]+!/, '').replace(/\$/g, '').toUpperCase();
  return colRowFromRef(clean);
}

/**
 * Sucht den Wert einer Eingabezelle, sodass eine Zielzelle den gewünschten Wert erreicht.
 * Verwendet ein Newton-Verfahren mit numerischer Ableitung und einen Bisektions-Fallback.
 * Die Eingabezelle darf keine Formel enthalten.
 */
export function goalSeek(
  wb: Workbook,
  sheetIndex: number,
  inputRef: string,
  targetRef: string,
  targetValue: number,
  opts: { guess?: number; tolerance?: number; maxIterations?: number } = {},
): GoalSeekResult {
  const input = cellPos(inputRef);
  const target = cellPos(targetRef);
  if (!input || !target) return { ok: false, iterations: 0, error: 'Ungültige Zelladresse (Beispiel: A1).' };
  const sheet = wb.sheets[sheetIndex];
  if (!sheet) return { ok: false, iterations: 0, error: 'Blatt nicht gefunden.' };
  if (!Number.isFinite(targetValue)) return { ok: false, iterations: 0, error: 'Der Zielwert muss eine Zahl sein.' };
  const inputCell = sheet.cells[cellRef(input.col, input.row)];
  if (inputCell?.f) {
    return { ok: false, iterations: 0, error: 'Die Eingabezelle darf keine Formel enthalten.' };
  }
  if (input.col === target.col && input.row === target.row) {
    return { ok: false, iterations: 0, error: 'Eingabezelle und Zielzelle müssen verschieden sein.' };
  }
  if (sheet.protected && inputCell?.style?.locked !== false) {
    return { ok: false, iterations: 0, error: 'Das Blatt ist geschützt.' };
  }
  const targetCell = sheet.cells[cellRef(target.col, target.row)];
  if (!targetCell?.f) {
    return { ok: false, iterations: 0, error: 'Die Zielzelle muss eine Formel enthalten.' };
  }
  const test = cloneWorkbook(wb);
  const testSheet = test.sheets[sheetIndex];
  const addr = cellRef(input.col, input.row);
  const existingValue = inputCell?.v;
  const guess = opts.guess ?? (existingValue != null && Number.isFinite(Number(existingValue.replace(',', '.'))) ? Number(existingValue.replace(',', '.')) : 0);
  const tolerance = opts.tolerance ?? 1e-7;
  const maxIterations = Math.max(5, Math.min(500, opts.maxIterations ?? 100));
  let iterations = 0;

  const evalAt = (x: number): number => {
    const style = testSheet.cells[addr]?.style;
    testSheet.cells[addr] = style ? { v: String(x), style } : { v: String(x) };
    const v = evalCell(createContext(test), sheetIndex, target.col, target.row);
    if (v.t !== 'number') return NaN;
    return v.v - targetValue;
  };

  let x = guess;
  let y = evalAt(x);
  if (Number.isFinite(y) && Math.abs(y) <= tolerance) {
    return { ok: true, value: x, target: targetValue, iterations };
  }

  // Newton-Verfahren
  for (let i = 0; i < maxIterations; i++) {
    if (!Number.isFinite(y)) break;
    const h = Math.max(1e-7, Math.abs(x) * 1e-5);
    const yh = evalAt(x + h);
    if (!Number.isFinite(yh)) break;
    const slope = (yh - y) / h;
    if (!Number.isFinite(slope) || Math.abs(slope) < 1e-13) break;
    const next = x - y / slope;
    if (!Number.isFinite(next)) break;
    x = Math.abs(next) > 1e15 ? Math.sign(next) * 1e15 : next;
    y = evalAt(x);
    iterations = i + 1;
    if (Number.isFinite(y) && Math.abs(y) <= tolerance) {
      return { ok: true, value: x, target: targetValue, iterations };
    }
  }

  // Fallback: Vorzeichenwechsel in der Umgebung suchen und bisectionieren
  const brackets: [number, number][] = [
    [guess, guess + 1],
    [guess, guess - 1],
    [0, 1],
    [-1, 1],
    [1, 100],
    [-100, 100],
    [100, 10000],
    [-10000, 10000],
  ];
  for (const [a, b] of brackets) {
    const fa = evalAt(a);
    const fb = evalAt(b);
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) continue;
    if (fa === 0) return { ok: true, value: a, target: targetValue, iterations };
    if (fb === 0) return { ok: true, value: b, target: targetValue, iterations };
    if (Math.sign(fa) === Math.sign(fb)) continue;
    let lo = Math.min(a, b);
    let hi = Math.max(a, b);
    let flo = lo === a ? fa : fb;
    for (let i = 0; i < maxIterations; i++) {
      const mid = (lo + hi) / 2;
      const fm = evalAt(mid);
      iterations++;
      if (!Number.isFinite(fm)) break;
      if (Math.abs(fm) <= tolerance || Math.abs(hi - lo) < 1e-12) {
        return { ok: true, value: mid, target: targetValue, iterations };
      }
      if (Math.sign(fm) === Math.sign(flo)) {
        lo = mid;
        flo = fm;
      } else {
        hi = mid;
      }
    }
  }
  return {
    ok: false,
    iterations,
    error: 'Keine Lösung gefunden. Prüfe, ob der Zielwert erreichbar ist, und starte mit einem passenden Schätzwert.',
  };
}

/* ================================================================== */
/* Prognose (lineare Regression)                                       */
/* ================================================================== */

export interface RegressionResult {
  slope: number;
  intercept: number;
  /** Bestimmtheitsmaß R². */
  r2: number;
  n: number;
}

export function linearRegression(ys: number[], xs?: number[]): RegressionResult | null {
  const n = ys.length;
  if (n < 2) return null;
  const x = xs && xs.length === n ? xs : ys.map((_, i) => i + 1);
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sx += x[i];
    sy += ys[i];
    sxx += x[i] * x[i];
    sxy += x[i] * ys[i];
  }
  const den = n * sxx - sx * sx;
  if (den === 0) return null;
  const slope = (n * sxy - sx * sy) / den;
  const intercept = (sy - slope * sx) / n;
  let ssTot = 0;
  let ssRes = 0;
  const mean = sy / n;
  for (let i = 0; i < n; i++) {
    const pred = intercept + slope * x[i];
    ssTot += (ys[i] - mean) * (ys[i] - mean);
    ssRes += (ys[i] - pred) * (ys[i] - pred);
  }
  const r2 = ssTot === 0 ? 1 : Math.max(0, Math.min(1, 1 - ssRes / ssTot));
  return { slope, intercept, r2, n };
}

export function forecastValue(ys: number[], x: number, xs?: number[]): number | null {
  const reg = linearRegression(ys, xs);
  if (!reg) return null;
  return reg.intercept + reg.slope * x;
}

/** Erzeugt Prognosewerte für `steps` Perioden nach den vorhandenen Werten. */
export function forecastSeries(ys: number[], steps: number, xs?: number[]): number[] {
  const reg = linearRegression(ys, xs);
  if (!reg || steps <= 0) return [];
  const xEnd = xs && xs.length === ys.length ? xs[xs.length - 1] : ys.length;
  const stepSize = xs && xs.length === ys.length && xs.length >= 2 ? (xs[xs.length - 1] - xs[0]) / (xs.length - 1) : 1;
  const out: number[] = [];
  for (let i = 1; i <= steps; i++) out.push(reg.intercept + reg.slope * (xEnd + stepSize * i));
  return out;
}

/* ================================================================== */
/* Automatische Datenanalyse                                           */
/* ================================================================== */

export interface ColumnStats {
  col: number;
  letter: string;
  header: string;
  numericCount: number;
  textCount: number;
  emptyCount: number;
  sum: number | null;
  avg: number | null;
  median: number | null;
  min: number | null;
  max: number | null;
  stddev: number | null;
  distinct: number;
  duplicates: number;
}

export interface Anomaly {
  ref: string;
  value: number;
  column: string;
  z: number;
}

export interface ChartRecommendation {
  type: ChartType;
  title: string;
  reason: string;
  range: string;
}

export interface AnalysisReport {
  range: string;
  dataRows: number;
  columns: ColumnStats[];
  duplicateRows: number;
  emptyRows: number;
  filledCells: number;
  totalCells: number;
  anomalies: Anomaly[];
  recommendation: ChartRecommendation | null;
  summary: string[];
}

function mean(nums: number[]): number {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
}

function median(nums: number[]): number | null {
  if (!nums.length) return null;
  const s = nums.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function looksLikeDateLabel(s: string): boolean {
  const t = s.trim();
  if (/^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(t)) return true;
  if (/^\d{4}-\d{2}(-\d{2})?$/.test(t)) return true;
  return /^(jan|feb|mär|mrz|apr|mai|jun|jul|aug|sep|okt|nov|dez|january|february|march|april|may|june|july|august|september|october|november|december)/i.test(t);
}

export function analyzeRange(
  wb: Workbook,
  sheetIndex: number,
  bounds: RangeBounds,
  opts: { hasHeader?: boolean } = {},
): AnalysisReport {
  const sheet = wb.sheets[sheetIndex];
  const ctx = createContext(wb);
  const c1 = Math.max(0, bounds.c1);
  const r1 = Math.max(0, bounds.r1);
  const c2 = Math.min(bounds.c2, c1 + 199);
  const r2 = Math.min(bounds.r2, r1 + 4999);
  const rows: Value[][] = [];
  for (let r = r1; r <= r2; r++) {
    const row: Value[] = [];
    for (let c = c1; c <= c2; c++) row.push(evalCell(ctx, sheetIndex, c, r));
    rows.push(row);
  }
  const firstRowHasText = (rows[0] ?? []).some((v) => v.t === 'string' && v.v.trim() !== '');
  const firstRowHasNumber = (rows[0] ?? []).some((v) => v.t === 'number');
  const hasHeader = opts.hasHeader ?? (rows.length > 1 && firstRowHasText && !firstRowHasNumber);
  const headerRow = hasHeader ? rows[0] ?? [] : [];
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const cols = Math.max(1, (rows[0]?.length ?? 0));
  const labels = dataRows.map((row, i) => {
    const v = row[0];
    if (v && v.t !== 'empty' && hasHeader === false) return '';
    return `${i + 1}`;
  });
  void labels;

  const columns: ColumnStats[] = [];
  const numericByCol: { col: number; values: { row: number; value: number }[] }[] = [];
  for (let c = 0; c < cols; c++) {
    const headerText = hasHeader ? String(headerRow[c] && headerRow[c].t !== 'empty' ? valueText(headerRow[c]) : `Spalte ${colToLetters(c1 + c)}`) : `Spalte ${colToLetters(c1 + c)}`;
    const nums: { row: number; value: number }[] = [];
    let textCount = 0;
    let emptyCount = 0;
    const keys = new Map<string, number>();
    for (let ri = 0; ri < dataRows.length; ri++) {
      const v = dataRows[ri][c] ?? { t: 'empty' as const };
      if (v.t === 'number') nums.push({ row: ri, value: v.v });
      else if (v.t === 'empty' || (v.t === 'string' && v.v.trim() === '')) emptyCount++;
      else if (v.t === 'string') textCount++;
      if (v.t !== 'empty' && !(v.t === 'string' && v.v.trim() === '')) {
        const k = `${v.t}:${valueText(v).toLowerCase()}`;
        keys.set(k, (keys.get(k) ?? 0) + 1);
      }
    }
    const numsOnly = nums.map((n) => n.value);
    const avg = numsOnly.length ? mean(numsOnly) : null;
    let stddev: number | null = null;
    if (numsOnly.length > 1 && avg != null) {
      stddev = Math.sqrt(numsOnly.reduce((a, b) => a + (b - avg) * (b - avg), 0) / (numsOnly.length - 1));
    }
    let duplicates = 0;
    for (const count of keys.values()) if (count > 1) duplicates += count - 1;
    columns.push({
      col: c1 + c,
      letter: colToLetters(c1 + c),
      header: headerText,
      numericCount: numsOnly.length,
      textCount,
      emptyCount,
      sum: numsOnly.length ? numsOnly.reduce((a, b) => a + b, 0) : null,
      avg,
      median: median(numsOnly),
      min: numsOnly.length ? Math.min(...numsOnly) : null,
      max: numsOnly.length ? Math.max(...numsOnly) : null,
      stddev,
      distinct: keys.size,
      duplicates,
    });
    if (numsOnly.length) numericByCol.push({ col: c1 + c, values: nums });
  }

  // Ausreißer (|z| ≥ 2 bei mindestens 4 Werten)
  const anomalies: Anomaly[] = [];
  for (const { col, values: vals } of numericByCol) {
    if (vals.length < 4) continue;
    const numsOnly = vals.map((v) => v.value);
    const m = mean(numsOnly);
    const sd = Math.sqrt(numsOnly.reduce((a, b) => a + (b - m) * (b - m), 0) / (numsOnly.length - 1));
    if (!(sd > 0)) continue;
    for (const item of vals) {
      const z = (item.value - m) / sd;
      if (Math.abs(z) >= 2) {
        anomalies.push({
          ref: cellRef(col, r1 + (hasHeader ? 1 : 0) + item.row),
          value: item.value,
          column: columns.find((c) => c.col === col)?.header ?? colToLetters(col),
          z,
        });
      }
    }
  }

  // Duplikate und leere Zeilen
  const rowKeys = new Map<string, number>();
  let emptyRows = 0;
  for (const row of dataRows) {
    const filled = row.some((v) => v.t !== 'empty' && !(v.t === 'string' && v.v.trim() === ''));
    if (!filled) {
      emptyRows++;
      continue;
    }
    const key = row.map((v) => `${v.t}:${valueText(v).toLowerCase()}`).join('\u0001');
    rowKeys.set(key, (rowKeys.get(key) ?? 0) + 1);
  }
  let duplicateRows = 0;
  for (const count of rowKeys.values()) if (count > 1) duplicateRows += count - 1;
  const filledCells = dataRows.reduce((acc, row) => acc + row.filter((v) => v.t !== 'empty' && !(v.t === 'string' && v.v.trim() === '')).length, 0);
  const totalCells = dataRows.length * cols;

  // Diagrammempfehlung
  let recommendation: ChartRecommendation | null = null;
  const fullRange = `${cellRef(c1, r1)}:${cellRef(c2, r2)}`;
  const labelCol = columns[0];
  const numericCols = columns.filter((c) => c.numericCount >= 1);
  const firstIsLabel = labelCol.col === c1 && labelCol.numericCount === 0 && labelCol.textCount > 0;
  const valueCols = columns.filter((c) => c.col !== c1 && c.numericCount > 0);
  const dateLabels = firstIsLabel && dataRows.some((row) => row[0] && row[0].t === 'string' && looksLikeDateLabel(row[0].v));
  if (firstIsLabel && dateLabels && valueCols.length >= 1) {
    recommendation = { type: 'line', title: wb.title, reason: 'Die Beschriftungen sehen nach Datumswerten aus – Liniendiagramm für zeitliche Verläufe.', range: fullRange };
  } else if (firstIsLabel && cols === 2 && valueCols.length === 1 && dataRows.length <= 8 && valueCols[0].min != null && valueCols[0].min >= 0) {
    recommendation = { type: 'pie', title: wb.title, reason: 'Eine Zahlenreihe mit wenigen nicht-negativen Werten – Kreisdiagramm zeigt Anteile.', range: fullRange };
  } else if (firstIsLabel && valueCols.length >= 1) {
    recommendation = { type: 'bar', title: wb.title, reason: 'Kategorien mit Zahlenwerten – Säulendiagramm für den Vergleich.', range: fullRange };
  } else if (labelCol.col === c1 && labelCol.numericCount >= 2 && valueCols.length >= 1) {
    recommendation = { type: 'line', title: wb.title, reason: 'Erste Spalte enthält Zahlen (z. B. Zeitreihe) – Liniendiagramm eignet sich für Verläufe.', range: fullRange };
  } else if (numericCols.length >= 2) {
    recommendation = { type: 'scatter', title: wb.title, reason: 'Mehrere Zahlenreihen – Streudiagramm zeigt Zusammenhänge.', range: fullRange };
  } else if (numericCols.length >= 1) {
    recommendation = { type: 'bar', title: wb.title, reason: 'Zahlenwerte – Säulendiagramm für den Vergleich.', range: fullRange };
  }

  const summary: string[] = [];
  summary.push(`${dataRows.length} Datenzeile(n) × ${cols} Spalte(n)${hasHeader ? ' (mit Kopfzeile)' : ''}.`);
  summary.push(`${filledCells} von ${totalCells} Zellen gefüllt (${totalCells ? Math.round((filledCells / totalCells) * 100) : 0} %).`);
  const numericOverview = columns.filter((c) => c.numericCount > 0);
  for (const c of numericOverview.slice(0, 4)) {
    summary.push(
      `${c.header}: ${c.numericCount} Zahlen, Summe ${fmtNum(c.sum)}, Mittelwert ${fmtNum(c.avg)}, Median ${fmtNum(c.median)}, Spanne ${fmtNum(c.min)} bis ${fmtNum(c.max)}.`,
    );
  }
  if (duplicateRows > 0) summary.push(`${duplicateRows} doppelte Datenzeile(n) gefunden.`);
  if (emptyRows > 0) summary.push(`${emptyRows} leere Datenzeile(n) gefunden.`);
  if (anomalies.length > 0) summary.push(`${anomalies.length} mögliche Ausreißer (|z| ≥ 2): ${anomalies.slice(0, 3).map((a) => `${a.ref} = ${fmtNum(a.value)}`).join(', ')}${anomalies.length > 3 ? ' …' : ''}.`);
  if (columns.every((c) => c.numericCount === 0)) summary.push('Keine numerischen Spalten erkannt.');
  const totalDup = columns.reduce((a, c) => a + c.duplicates, 0);
  if (totalDup > 0) summary.push(`${totalDup} doppelte Einzelwerte in Spalten.`);

  return {
    range: fullRange,
    dataRows: dataRows.length,
    columns,
    duplicateRows,
    emptyRows,
    filledCells,
    totalCells,
    anomalies,
    recommendation,
    summary,
  };
}

function valueText(v: Value): string {
  if (v.t === 'empty') return '';
  if (v.t === 'string') return v.v;
  if (v.t === 'number') return formatGeneral(v.v);
  if (v.t === 'boolean') return v.v ? 'WAHR' : 'FALSCH';
  return v.v;
}

function fmtNum(n: number | null): string {
  if (n == null) return '–';
  return n.toLocaleString('de-DE', { maximumFractionDigits: 4 });
}

/** Erzeugt einen druckbaren HTML-Bericht aus der Analyse. */
export function analysisReportToHtml(wb: Workbook, report: AnalysisReport, sheetName = ''): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const rows = report.columns
    .map(
      (c) => `<tr>
        <td><strong>${esc(c.header)}</strong> <span class="muted">(${c.letter})</span></td>
        <td class="num">${c.numericCount}</td><td class="num">${c.textCount}</td><td class="num">${c.emptyCount}</td>
        <td class="num">${c.sum == null ? '–' : esc(fmtNum(c.sum))}</td>
        <td class="num">${c.avg == null ? '–' : esc(fmtNum(c.avg))}</td>
        <td class="num">${c.median == null ? '–' : esc(fmtNum(c.median))}</td>
        <td class="num">${c.min == null ? '–' : esc(fmtNum(c.min))}</td>
        <td class="num">${c.max == null ? '–' : esc(fmtNum(c.max))}</td>
        <td class="num">${c.duplicates}</td>
      </tr>`,
    )
    .join('');
  const anomalies = report.anomalies.length
    ? `<h2>Auffälligkeiten</h2><ul>${report.anomalies
        .slice(0, 50)
        .map((a) => `<li><strong>${esc(a.ref)}</strong> (${esc(a.column)}): ${esc(fmtNum(a.value))} · z = ${a.z.toFixed(2)}</li>`)
        .join('')}</ul>`
    : '<h2>Auffälligkeiten</h2><p>Keine statistischen Ausreißer gefunden.</p>';
  const rec = report.recommendation
    ? `<p><strong>Diagrammempfehlung:</strong> ${esc(report.recommendation.reason)}</p>`
    : '';
  return `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><title>Datenanalyse – ${esc(wb.title)}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #15211b; margin: 0; padding: 24px; font-size: 10.5pt; }
  h1 { font-size: 18pt; margin: 0 0 4px; }
  h2 { font-size: 13pt; margin: 22px 0 8px; border-bottom: 2px solid #00b000; padding-bottom: 3px; }
  .muted { color: #667; font-weight: 400; }
  table { border-collapse: collapse; width: 100%; margin: 8px 0 12px; }
  th, td { border: 1px solid #c3d0c8; padding: 4px 6px; text-align: left; vertical-align: top; }
  th { background: #eef5f0; }
  td.num, th.num { text-align: right; white-space: nowrap; }
  ul { margin: 4px 0 10px 18px; padding: 0; }
  @page { size: A4 landscape; margin: 12mm; }
</style></head><body>
<h1>Datenanalyse: ${esc(wb.title)}</h1>
<p class="muted">${sheetName ? `Blatt: ${esc(sheetName)} · ` : ''}Bereich: ${esc(report.range)}</p>
<h2>Zusammenfassung</h2><ul>${report.summary.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
${rec}
<h2>Spaltenstatistik</h2>
<table><thead><tr><th>Spalte</th><th class="num">Zahlen</th><th class="num">Text</th><th class="num">Leer</th><th class="num">Summe</th><th class="num">Mittelwert</th><th class="num">Median</th><th class="num">Min</th><th class="num">Max</th><th class="num">Duplikate</th></tr></thead><tbody>${rows}</tbody></table>
${anomalies}
</body></html>`;
}

/* ================================================================== */
/* Text zu Formel                                                      */
/* ================================================================== */

export interface FormulaFromTextResult {
  ok: boolean;
  formula?: string;
  explanation?: string;
  error?: string;
}

function normalizeRangeToken(text: string): string | null {
  const m = /(\$?[A-Za-z]{1,3}\$?\d+)\s*(?:bis|:|-|to)\s*(\$?[A-Za-z]{1,3}\$?\d+)/i.exec(text);
  if (m) return `${m[1].toUpperCase()}:${m[2].toUpperCase()}`;
  return null;
}

function normalizeRefToken(text: string): string | null {
  const m = /(\$?[A-Za-z]{1,3}\$?\d+)/.exec(text);
  return m ? m[1].toUpperCase() : null;
}

function formulaLiteral(raw: string): string | null {
  let t = raw.trim().replace(/[.!]+$/, '');
  if (!t) return null;
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    t = t.slice(1, -1).replace(/""/g, '"');
    return `"${t.replace(/"/g, '""')}"`;
  }
  if (/^-?\d+([.,]\d+)?$/.test(t)) return t.replace(',', '.');
  if (/^(wahr|true|falsch|false)$/i.test(t)) return /^(wahr|true)$/i.test(t) ? 'WAHR' : 'FALSCH';
  return `"${t.replace(/"/g, '""')}"`;
}

/**
 * Erzeugt aus einer deutschen Beschreibung einen Formelvorschlag.
 * Unterstützt Summe/Mittelwert/Min/Max/Anzahl/Median/Produkt/Stabw/Varianz über Bereiche,
 * WENN-Bedingungen, SUMMEWENN/ZÄHLENWENN, RUNDEN/AUFRUNDEN/ABRUNDEN, HEUTE/JETZT.
 */
export function formulaFromText(input: string): FormulaFromTextResult {
  const raw = (input || '').trim();
  if (!raw) return { ok: false, error: 'Bitte eine Beschreibung eingeben, z. B. „Summe von A1 bis A10“.' };
  const text = raw.replace(/^[=]/, '');
  const lower = text.toLowerCase();

  if (/^(heute|heutiges datum)\b/.test(lower)) return { ok: true, formula: '=HEUTE()', explanation: 'Aktuelles Datum als Serienzahl.' };
  if (/^(jetzt|aktuelle zeit)\b/.test(lower)) return { ok: true, formula: '=JETZT()', explanation: 'Aktuelles Datum mit Uhrzeit.' };

  const agg: { re: RegExp; fn: string; label: string }[] = [
    { re: /\b(summe|summiere|sum|addiere)\b/, fn: 'SUMME', label: 'Summe' },
    { re: /\b(mittelwert|durchschnitt|average)\b/, fn: 'MITTELWERT', label: 'Mittelwert' },
    { re: /\b(median)\b/, fn: 'MEDIAN', label: 'Median' },
    { re: /\b(minimum|min|kleinster wert)\b/, fn: 'MIN', label: 'Minimum' },
    { re: /\b(maximum|max|größter wert|groesster wert)\b/, fn: 'MAX', label: 'Maximum' },
    { re: /\b(anzahl|count|wie viele)\b/, fn: 'ANZAHL', label: 'Anzahl' },
    { re: /\b(produkt|multipliziere)\b/, fn: 'PRODUKT', label: 'Produkt' },
    { re: /\b(standardabweichung|stabw)\b/, fn: 'STABW', label: 'Standardabweichung' },
    { re: /\b(varianz)\b/, fn: 'VARIANZ', label: 'Varianz' },
  ];

  // SUMMEWENN / ZÄHLENWENN
  const condAgg = /^(summe wenn|summewenn|sumif|zähle wenn|zaehle wenn|zählen wenn|zaehlen wenn|countif|anzahl wenn)\b/i.exec(text);
  if (condAgg) {
    const isCount = /zähl|zaehl|count|anzahl/i.test(condAgg[1]);
    const rest = text.slice(condAgg[0].length).trim();
    const range = normalizeRangeToken(rest) ?? (() => {
      const r = normalizeRefToken(rest);
      return r ? `${r}:${r}` : null;
    })();
    if (!range) return { ok: false, error: 'Bitte einen Bereich angeben, z. B. „Summe wenn A1:A10 größer 5“.' };
    const afterRange = rest.replace(range.replace(':', '\\s*(?:bis|:|-|to)\\s*'), '').replace(/(\$?[A-Za-z]{1,3}\$?\d+)\s*(?:bis|:|-|to)\s*\$?[A-Za-z]{1,3}\$?\d+/i, '').trim();
    const cm = /^(größer oder gleich|groesser oder gleich|kleiner oder gleich|größer als|groesser als|größer|groesser|kleiner als|kleiner|gleich|ungleich|>=|<=|>|<|=|<>)?\s*(.+)$/i.exec(afterRange);
    if (!cm) return { ok: false, error: 'Bitte eine Bedingung angeben (z. B. „größer 5“).' };
    const opRaw = (cm[1] || 'gleich').toLowerCase();
    const op = /größer oder gleich|groesser oder gleich|>=/.test(opRaw)
      ? '>='
      : /kleiner oder gleich|<=/.test(opRaw)
        ? '<='
        : /größer|groesser|>/.test(opRaw)
          ? '>'
          : /kleiner|</.test(opRaw)
            ? '<'
            : /ungleich|<>/.test(opRaw)
              ? '<>'
              : '=';
    const val = cm[2].trim().replace(/[.!]+$/, '');
    const lit = /^-?\d+([.,]\d+)?$/.test(val) ? val.replace(',', '.') : `"${val.replace(/"/g, '""')}"`;
    const criteria = `"${op}${lit.replace(/^"|"$/g, '').replace(/"/g, '""')}"`;
    if (isCount) return { ok: true, formula: `=ZÄHLENWENN(${range};${criteria})`, explanation: 'Zählt Zellen im Bereich, die die Bedingung erfüllen.' };
    return { ok: true, formula: `=SUMMEWENN(${range};${criteria})`, explanation: 'Summiert Zellen im Bereich, die die Bedingung erfüllen.' };
  }

  // WENN ... dann ... sonst ...
  const wennM = /^(?:wenn|falls|if)\s+(.+?)\s+(größer oder gleich|groesser oder gleich|kleiner oder gleich|größer als|groesser als|größer|groesser|kleiner als|kleiner|gleich|ungleich|>=|<=|>|<|=|<>)\s+(-?[\w.,äöüßÄÖÜ]+)\s*,?\s*dann\s+(.+?)(?:\s*,?\s*(?:sonst|andernfalls|else)\s+(.+))?$/i.exec(text);
  if (wennM) {
    const ref = normalizeRefToken(wennM[1]);
    if (!ref) return { ok: false, error: 'Bitte eine Zelle als Bedingung angeben, z. B. „Wenn A1 größer 5 dann Ja sonst Nein“.' };
    const opRaw = wennM[2].toLowerCase();
    const op = /größer oder gleich|groesser oder gleich|>=/.test(opRaw)
      ? '>='
      : /kleiner oder gleich|<=/.test(opRaw)
        ? '<='
        : /größer|groesser|>/.test(opRaw)
          ? '>'
          : /kleiner|</.test(opRaw)
            ? '<'
            : /ungleich|<>/.test(opRaw)
              ? '<>'
              : '=';
    const cmpVal = /^-?\d+([.,]\d+)?$/.test(wennM[3])
      ? wennM[3].replace(',', '.')
      : /^(wahr|true|falsch|false)$/i.test(wennM[3])
        ? /^(wahr|true)$/i.test(wennM[3])
          ? 'WAHR'
          : 'FALSCH'
        : `"${wennM[3].replace(/"/g, '""')}"`;
    const thenV = formulaLiteral(wennM[4]);
    const elseV = wennM[5] ? formulaLiteral(wennM[5]) : null;
    if (!thenV) return { ok: false, error: 'Bitte einen Dann-Wert angeben.' };
    const formula = elseV
      ? `=WENN(${ref}${op}${cmpVal};${thenV};${elseV})`
      : `=WENN(${ref}${op}${cmpVal};${thenV})`;
    return { ok: true, formula, explanation: 'Bedingte Auswertung mit WENN.' };
  }

  // RUNDEN
  const roundM = /^(aufrunden|abrunden|runden)\s+(?:von\s+)?(\$?[A-Za-z]{1,3}\$?\d+)\s+auf\s+(\d+)\s*(?:stellen|nachkommastellen)?/i.exec(text);
  if (roundM) {
    const fn = roundM[1].toLowerCase() === 'aufrunden' ? 'AUFRUNDEN' : roundM[1].toLowerCase() === 'abrunden' ? 'ABRUNDEN' : 'RUNDEN';
    return { ok: true, formula: `=${fn}(${roundM[2].toUpperCase()};${roundM[3]})`, explanation: `Rundet die Zahl in ${roundM[2].toUpperCase()} auf ${roundM[3]} Nachkommastellen.` };
  }

  // Aggregationen über Bereich
  for (const a of agg) {
    if (!a.re.test(lower)) continue;
    const range = normalizeRangeToken(text);
    if (range) {
      return { ok: true, formula: `=${a.fn}(${range})`, explanation: `${a.label} über den Bereich ${range}.` };
    }
    const ref = normalizeRefToken(text);
    if (ref) {
      return { ok: true, formula: `=${a.fn}(${ref})`, explanation: `${a.label} über die Zelle ${ref}.` };
    }
    return { ok: false, error: 'Bitte einen Bereich angeben, z. B. „A1 bis A10“ oder „A1:A10“.' };
  }

  return {
    ok: false,
    error: 'Beschreibung nicht erkannt. Beispiele: „Summe von A1 bis A10“, „Mittelwert B2:B20“, „Wenn A1 größer 5 dann Ja sonst Nein“, „Runden von A1 auf 2“.',
  };
}

/* ================================================================== */
/* Funktionskatalog für den Funktionsassistenten                       */
/* ================================================================== */

export interface FunctionInfo {
  name: string;
  english: string;
  category: string;
  syntax: string;
  description: string;
}

function fn(name: string, english: string, category: string, syntax: string, description: string): FunctionInfo {
  return { name, english, category, syntax, description };
}

export const FUNCTION_CATALOG: FunctionInfo[] = [
  fn('SUMME', 'SUM', 'Mathematik', 'SUMME(Zahl1; Zahl2; …)', 'Addiert Zahlen oder Bereiche.'),
  fn('SUMMENPRODUKT', 'SUMPRODUCT', 'Mathematik', 'SUMMENPRODUKT(Bereich1; Bereich2; …)', 'Summiert die Produkte einander entsprechender Werte.'),
  fn('PRODUKT', 'PRODUCT', 'Mathematik', 'PRODUKT(Zahl1; Zahl2; …)', 'Multipliziert Zahlen oder Bereiche.'),
  fn('REST', 'MOD', 'Mathematik', 'REST(Zahl; Divisor)', 'Liefert den Rest einer Division.'),
  fn('RUNDEN', 'ROUND', 'Mathematik', 'RUNDEN(Zahl; Stellen)', 'Rundet auf die angegebene Anzahl Nachkommastellen.'),
  fn('AUFRUNDEN', 'ROUNDUP', 'Mathematik', 'AUFRUNDEN(Zahl; Stellen)', 'Rundet von Null weg auf.'),
  fn('ABRUNDEN', 'ROUNDDOWN', 'Mathematik', 'ABRUNDEN(Zahl; Stellen)', 'Rundet gegen Null ab.'),
  fn('GANZZAHL', 'INT', 'Mathematik', 'GANZZAHL(Zahl)', 'Rundet auf die nächste ganze Zahl ab.'),
  fn('ABS', 'ABS', 'Mathematik', 'ABS(Zahl)', 'Betrag einer Zahl.'),
  fn('POTENZ', 'POWER', 'Mathematik', 'POTENZ(Zahl; Exponent)', 'Potenziert eine Zahl.'),
  fn('WURZEL', 'SQRT', 'Mathematik', 'WURZEL(Zahl)', 'Quadratwurzel einer Zahl.'),
  fn('VORZEICHEN', 'SIGN', 'Mathematik', 'VORZEICHEN(Zahl)', 'Vorzeichen: -1, 0 oder 1.'),
  fn('MITTELWERT', 'AVERAGE', 'Statistik', 'MITTELWERT(Zahl1; …)', 'Arithmetisches Mittel.'),
  fn('MEDIAN', 'MEDIAN', 'Statistik', 'MEDIAN(Zahl1; …)', 'Median (Zentralwert).'),
  fn('MODUS', 'MODE', 'Statistik', 'MODUS(Zahl1; …)', 'Häufigster Wert.'),
  fn('MIN', 'MIN', 'Statistik', 'MIN(Zahl1; …)', 'Kleinster Wert.'),
  fn('MAX', 'MAX', 'Statistik', 'MAX(Zahl1; …)', 'Größter Wert.'),
  fn('ANZAHL', 'COUNT', 'Statistik', 'ANZAHL(Wert1; …)', 'Zählt Zahlen.'),
  fn('ANZAHL2', 'COUNTA', 'Statistik', 'ANZAHL2(Wert1; …)', 'Zählt nicht leere Zellen.'),
  fn('STABW', 'STDEV', 'Statistik', 'STABW(Zahl1; …)', 'Standardabweichung einer Stichprobe.'),
  fn('VARIANZ', 'VAR', 'Statistik', 'VARIANZ(Zahl1; …)', 'Varianz einer Stichprobe.'),
  fn('QUARTILE', 'QUARTILE', 'Statistik', 'QUARTILE(Bereich; Quartil 0–4)', 'Quartil eines Datensatzes.'),
  fn('PERZENTIL', 'PERCENTILE', 'Statistik', 'PERZENTIL(Bereich; k 0–1)', 'Perzentil eines Datensatzes.'),
  fn('RANG', 'RANK', 'Statistik', 'RANG(Zahl; Bereich; [Ordnung])', 'Rang einer Zahl in einer Liste.'),
  fn('WENN', 'IF', 'Logik', 'WENN(Bedingung; Dann; [Sonst])', 'Bedingte Auswertung.'),
  fn('WENNS', 'IFS', 'Logik', 'WENNS(Bed1; Wert1; Bed2; Wert2; …)', 'Mehrere Bedingungen der Reihe nach prüfen.'),
  fn('WENNFEHLER', 'IFERROR', 'Logik', 'WENNFEHLER(Ausdruck; Ersatzwert)', 'Ersatzwert bei beliebigem Fehler.'),
  fn('WENNNV', 'IFNA', 'Logik', 'WENNNV(Ausdruck; Ersatzwert)', 'Ersatzwert nur bei #NV!.'),
  fn('UND', 'AND', 'Logik', 'UND(Bed1; Bed2; …)', 'WAHR, wenn alle Bedingungen wahr sind.'),
  fn('ODER', 'OR', 'Logik', 'ODER(Bed1; Bed2; …)', 'WAHR, wenn eine Bedingung wahr ist.'),
  fn('NICHT', 'NOT', 'Logik', 'NICHT(Bedingung)', 'Kehrt einen Wahrheitswert um.'),
  fn('SVERWEIS', 'VLOOKUP', 'Suche', 'SVERWEIS(Suchwert; Tabelle; Spalte; [genau])', 'Vertikale Suche in einer Tabelle.'),
  fn('WVERWEIS', 'HLOOKUP', 'Suche', 'WVERWEIS(Suchwert; Tabelle; Zeile; [genau])', 'Horizontale Suche in einer Tabelle.'),
  fn('XVERWEIS', 'XLOOKUP', 'Suche', 'XVERWEIS(Suchwert; Suchbereich; Ergebnis; [Fallback])', 'Flexible Suche in eine oder zwei Richtungen.'),
  fn('INDEX', 'INDEX', 'Suche', 'INDEX(Bereich; Zeile; [Spalte])', 'Wert aus einem Bereich nach Zeile/Spalte.'),
  fn('VERGLEICH', 'MATCH', 'Suche', 'VERGLEICH(Suchwert; Bereich; [Vergleichstyp])', 'Position eines Werts in einer Liste.'),
  fn('VERWEIS', 'LOOKUP', 'Suche', 'VERWEIS(Suchwert; Suchvektor; [Ergebnisvektor])', 'Suche in einem sortierten Vektor.'),
  fn('LINKS', 'LEFT', 'Text', 'LINKS(Text; [Zeichen])', 'Erste Zeichen eines Textes.'),
  fn('RECHTS', 'RIGHT', 'Text', 'RECHTS(Text; [Zeichen])', 'Letzte Zeichen eines Textes.'),
  fn('TEIL', 'MID', 'Text', 'TEIL(Text; Start; Länge)', 'Teiltext ab einer Position.'),
  fn('LÄNGE', 'LEN', 'Text', 'LÄNGE(Text)', 'Anzahl der Zeichen.'),
  fn('SUCHEN', 'SEARCH', 'Text', 'SUCHEN(Suchtext; Text; [Start])', 'Sucht Text ohne Groß-/Kleinschreibung, erlaubt * und ?.'),
  fn('FINDEN', 'FIND', 'Text', 'FINDEN(Suchtext; Text; [Start])', 'Sucht Text exakt (Groß-/Kleinschreibung beachten).'),
  fn('ERSETZEN', 'REPLACE', 'Text', 'ERSETZEN(Text; Start; Anzahl; Neutext)', 'Ersetzt Zeichen ab einer Position.'),
  fn('WECHSELN', 'SUBSTITUTE', 'Text', 'WECHSELN(Text; Alt; Neu; [Vorkommen])', 'Ersetzt Textteile.'),
  fn('TEXT', 'TEXT', 'Text', 'TEXT(Wert; "Format")', 'Formatiert eine Zahl oder ein Datum als Text.'),
  fn('VERKETTEN', 'CONCATENATE', 'Text', 'VERKETTEN(Text1; Text2; …)', 'Verbindet Texte.'),
  fn('TEXTVERKETTEN', 'TEXTJOIN', 'Text', 'TEXTVERKETTEN(Trenner; Leere ignorieren; Text1; …)', 'Verbindet Texte mit Trennzeichen.'),
  fn('GROSS', 'UPPER', 'Text', 'GROSS(Text)', 'Wandelt in Großbuchstaben um.'),
  fn('KLEIN', 'LOWER', 'Text', 'KLEIN(Text)', 'Wandelt in Kleinbuchstaben um.'),
  fn('GLÄTTEN', 'TRIM', 'Text', 'GLÄTTEN(Text)', 'Entfernt überflüssige Leerzeichen.'),
  fn('HEUTE', 'TODAY', 'Datum', 'HEUTE()', 'Aktuelles Datum.'),
  fn('JETZT', 'NOW', 'Datum', 'JETZT()', 'Aktuelles Datum mit Uhrzeit.'),
  fn('DATUM', 'DATE', 'Datum', 'DATUM(Jahr; Monat; Tag)', 'Erzeugt einen Datumswert.'),
  fn('JAHR', 'YEAR', 'Datum', 'JAHR(Datum)', 'Jahr eines Datums.'),
  fn('MONAT', 'MONTH', 'Datum', 'MONAT(Datum)', 'Monat eines Datums.'),
  fn('TAG', 'DAY', 'Datum', 'TAG(Datum)', 'Tag eines Datums.'),
  fn('WOCHENTAG', 'WEEKDAY', 'Datum', 'WOCHENTAG(Datum; [Typ])', 'Wochentag als Zahl.'),
  fn('NETTOARBEITSTAGE', 'NETWORKDAYS', 'Datum', 'NETTOARBEITSTAGE(Start; Ende; [Feiertage])', 'Anzahl der Arbeitstage (Mo–Fr).'),
  fn('FILTER', 'FILTER', 'Dynamische Arrays', 'FILTER(Bereich; Bedingung; [Wenn leer])', 'Filtert Zeilen/Spalten nach einer Bedingung.'),
  fn('SORTIEREN', 'SORT', 'Dynamische Arrays', 'SORTIEREN(Bereich; [Spalte]; [Reihenfolge]; [Spaltenweise])', 'Sortiert einen Bereich.'),
  fn('EINDEUTIG', 'UNIQUE', 'Dynamische Arrays', 'EINDEUTIG(Bereich; [Spaltenweise]; [Nur einmal])', 'Liefert eindeutige Zeilen oder Spalten.'),
  fn('SEQUENZ', 'SEQUENCE', 'Dynamische Arrays', 'SEQUENZ(Zeilen; [Spalten]; [Start]; [Schritt])', 'Erzeugt eine Zahlenfolge.'),
  fn('BW', 'PV', 'Finanzen', 'BW(Zins; Perioden; Rate; [Restwert]; [Fälligkeit])', 'Barwert (Present Value).'),
  fn('ZW', 'FV', 'Finanzen', 'ZW(Zins; Perioden; Rate; [Barwert]; [Fälligkeit])', 'Endwert (Future Value).'),
  fn('RMZ', 'PMT', 'Finanzen', 'RMZ(Zins; Perioden; Barwert; [Restwert]; [Fälligkeit])', 'Regelmäßige Zahlung (Annuität).'),
  fn('NBW', 'NPV', 'Finanzen', 'NBW(Zins; Zahlungsstrom; …)', 'Kapitalwert einer Zahlungsreihe.'),
  fn('IKV', 'IRR', 'Finanzen', 'IKV(Zahlungen; [Schätzwert])', 'Interner Zinsfuß.'),
  fn('ZINS', 'RATE', 'Finanzen', 'ZINS(Perioden; Rate; Barwert; [Restwert]; [Fälligkeit]; [Schätzwert])', 'Zinssatz einer Finanzierung.'),
  fn('DBSUMME', 'DSUM', 'Datenbank', 'DBSUMME(Datenbank; Feld; Kriterien)', 'Summiert gefilterte Datensätze.'),
  fn('DBANZAHL', 'DCOUNT', 'Datenbank', 'DBANZAHL(Datenbank; Feld; Kriterien)', 'Zählt numerische Datensätze.'),
  fn('DBMITTELWERT', 'DAVERAGE', 'Datenbank', 'DBMITTELWERT(Datenbank; Feld; Kriterien)', 'Mittelwert gefilterter Datensätze.'),
  fn('DBMAX', 'DMAX', 'Datenbank', 'DBMAX(Datenbank; Feld; Kriterien)', 'Größter Wert gefilterter Datensätze.'),
  fn('DBMIN', 'DMIN', 'Datenbank', 'DBMIN(Datenbank; Feld; Kriterien)', 'Kleinster Wert gefilterter Datensätze.'),
  fn('ISTFEHLER', 'ISERROR', 'Information', 'ISTFEHLER(Wert)', 'WAHR, wenn der Wert ein Fehler ist.'),
  fn('ISTNV', 'ISNA', 'Information', 'ISTNV(Wert)', 'WAHR bei #NV!.'),
  fn('ISTZAHL', 'ISNUMBER', 'Information', 'ISTZAHL(Wert)', 'WAHR, wenn der Wert eine Zahl ist.'),
  fn('ISTTEXT', 'ISTEXT', 'Information', 'ISTTEXT(Wert)', 'WAHR, wenn der Wert Text ist.'),
  fn('ISTLEER', 'ISBLANK', 'Information', 'ISTLEER(Wert)', 'WAHR, wenn die Zelle leer ist.'),
  fn('ISTGERADE', 'ISEVEN', 'Information', 'ISTGERADE(Zahl)', 'WAHR bei gerader Zahl.'),
  fn('ISTUNGERADE', 'ISODD', 'Information', 'ISTUNGERADE(Zahl)', 'WAHR bei ungerader Zahl.'),
  fn('TYP', 'TYPE', 'Information', 'TYP(Wert)', 'Datentyp als Zahl (1 Zahl, 2 Text, 4 Wahrheitswert, 16 Fehler).'),
  fn('NV', 'NA', 'Information', 'NV()', 'Erzeugt den Fehler #NV!.'),
  fn('GRAD', 'DEGREES', 'Technik', 'GRAD(Winkel im Bogenmaß)', 'Rechnet Bogenmaß in Grad um.'),
  fn('BOGENMASS', 'RADIANS', 'Technik', 'BOGENMASS(Winkel in Grad)', 'Rechnet Grad in Bogenmaß um.'),
  fn('SIN', 'SIN', 'Technik', 'SIN(Zahl)', 'Sinus (Bogenmaß).'),
  fn('COS', 'COS', 'Technik', 'COS(Zahl)', 'Kosinus (Bogenmaß).'),
  fn('TAN', 'TAN', 'Technik', 'TAN(Zahl)', 'Tangens (Bogenmaß).'),
  fn('LOG', 'LOG', 'Technik', 'LOG(Zahl; [Basis])', 'Logarithmus (Standardbasis 10).'),
  fn('LN', 'LN', 'Technik', 'LN(Zahl)', 'Natürlicher Logarithmus.'),
  fn('EXP', 'EXP', 'Technik', 'EXP(Zahl)', 'e hoch Zahl.'),
  fn('PI', 'PI', 'Technik', 'PI()', 'Kreiszahl π.'),
  fn('PROGNOSE', 'FORECAST', 'Statistik', 'PROGNOSE(X; Y-Werte; [X-Werte])', 'Lineare Prognose für einen X-Wert.'),
];

export function searchFunctions(query: string, category?: string): FunctionInfo[] {
  const q = query.trim().toLowerCase();
  return FUNCTION_CATALOG.filter((f) => {
    if (category && category !== 'Alle' && f.category !== category) return false;
    if (!q) return true;
    return (
      f.name.toLowerCase().includes(q) ||
      f.english.toLowerCase().includes(q) ||
      f.description.toLowerCase().includes(q) ||
      f.category.toLowerCase().includes(q)
    );
  });
}

export const FUNCTION_CATEGORIES = ['Alle', ...Array.from(new Set(FUNCTION_CATALOG.map((f) => f.category)))];

/* ================================================================== */
/* Datenbereinigung und Blitzvorschau                                  */
/* ================================================================== */

export type CleanOp = 'trim' | 'collapseSpaces' | 'removeDuplicates' | 'removeEmptyRows';

export interface CleanResult {
  workbook: Workbook;
  changedCells: number;
  removedRows: number;
}

/** Bereinigt einen Bereich: Leerzeichen entfernen, Duplikate und leere Zeilen löschen. */
export function cleanRange(
  wb: Workbook,
  sheetIndex: number,
  bounds: RangeBounds,
  ops: CleanOp[],
  hasHeader = true,
): CleanResult {
  const next = cloneWorkbook(wb);
  const sheet = next.sheets[sheetIndex];
  if (!sheet) return { workbook: next, changedCells: 0, removedRows: 0 };
  let changedCells = 0;
  const startRow = hasHeader ? bounds.r1 + 1 : bounds.r1;
  if (hasHeader === false && bounds.r1 > 0) {
    // nothing special
  }
  if (ops.includes('trim') || ops.includes('collapseSpaces')) {
    for (let r = bounds.r1; r <= bounds.r2; r++) {
      for (let c = bounds.c1; c <= bounds.c2; c++) {
        const cell = sheet.cells[cellRef(c, r)];
        if (!cell || cell.f != null || cell.v == null) continue;
        if (cell.v.startsWith("'")) continue;
        let value = cell.v;
        if (ops.includes('trim')) value = value.trim();
        if (ops.includes('collapseSpaces')) value = value.replace(/\s+/g, ' ');
        if (value !== cell.v) {
          if (value === '') delete cell.v;
          else cell.v = value;
          if (cell.v == null && !cell.style) delete sheet.cells[cellRef(c, r)];
          changedCells++;
        }
      }
    }
  }
  const dataStart = hasHeader ? startRow : bounds.r1;
  // Duplikate: ganze Zeilen im Bereich (nur Werte, getrimmt)
  if (ops.includes('removeDuplicates')) {
    const seen = new Set<string>();
    for (let r = dataStart; r <= bounds.r2; r++) {
      const values: string[] = [];
      let any = false;
      for (let c = bounds.c1; c <= bounds.c2; c++) {
        const cell = sheet.cells[cellRef(c, r)];
        const t = (cell?.v ?? '').toString().trim();
        if (t !== '') any = true;
        values.push(t.toLowerCase());
      }
      if (!any) continue;
      const key = values.join('\u0001');
      if (seen.has(key)) {
        for (let c = bounds.c1; c <= bounds.c2; c++) {
          const addr = cellRef(c, r);
          const cell = sheet.cells[addr];
          if (!cell) continue;
          delete cell.v;
          delete cell.f;
          if (!cell.style || Object.keys(cell.style).length === 0) delete sheet.cells[addr];
        }
        changedCells++;
      } else {
        seen.add(key);
      }
    }
  }
  let removedRows = 0;
  if (ops.includes('removeDuplicates') || ops.includes('removeEmptyRows')) {
    // Leere Zeilen im Bereich entfernen (Inhalte nach oben schieben)
    let write = dataStart;
    for (let r = dataStart; r <= bounds.r2; r++) {
      let any = false;
      for (let c = bounds.c1; c <= bounds.c2; c++) {
        const cell = sheet.cells[cellRef(c, r)];
        if (cell && ((cell.v != null && cell.v !== '') || cell.f != null)) {
          any = true;
          break;
        }
      }
      if (!any) continue;
      if (write !== r) {
        for (let c = bounds.c1; c <= bounds.c2; c++) {
          const srcAddr = cellRef(c, r);
          const dstAddr = cellRef(c, write);
          const cell = sheet.cells[srcAddr];
          if (cell) sheet.cells[dstAddr] = cell;
          else delete sheet.cells[dstAddr];
          delete sheet.cells[srcAddr];
        }
      }
      write++;
    }
    for (let r = write; r <= bounds.r2; r++) {
      for (let c = bounds.c1; c <= bounds.c2; c++) {
        const addr = cellRef(c, r);
        const cell = sheet.cells[addr];
        if (cell) {
          delete cell.v;
          delete cell.f;
          if (!cell.style || Object.keys(cell.style).length === 0) delete sheet.cells[addr];
        }
      }
    }
    removedRows = bounds.r2 - write + 1;
  }
  return { workbook: next, changedCells, removedRows };
}

/* ---------------- AutoAusfüllen (Reihen) ---------------- */

export interface SeriesDetector {
  label: string;
  next: (index: number) => string;
}

const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const WEEKDAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

function parseGermanNumber(raw: string): { value: number; decimal: boolean } | null {
  const t = raw.trim();
  if (t === '') return null;
  if (/^-?\d+$/.test(t)) return { value: Number(t), decimal: false };
  if (/^-?\d+,\d+$/.test(t)) return { value: Number(t.replace(',', '.')), decimal: true };
  if (/^-?\d+\.\d+$/.test(t)) return { value: Number(t), decimal: false };
  return null;
}

/** Erkennt aus mindestens zwei Startwerten eine Reihe (Zahlen, Daten, Wochentage, Monate, „Text 1“). */
export function detectSeries(seed: string[]): SeriesDetector | null {
  const vals = seed.filter((s) => s !== '');
  if (vals.length < 2) return null;
  const a = vals[0];
  const b = vals[vals.length - 1];
  const gap = vals.length - 1;

  // Zahlen
  const na = parseGermanNumber(a);
  const nb = parseGermanNumber(b);
  if (na && nb) {
    const step = (nb.value - na.value) / gap;
    if (step === 0) return { label: 'Konstante Zahlenreihe', next: () => b.trim() };
    const decOf = (raw: string): number => {
      const t = raw.trim();
      const m = t.includes(',') ? /,(\d+)$/.exec(t) : /\.(\d+)$/.exec(t);
      return m ? m[1].length : 0;
    };
    const stepDigits = (String(Math.abs(Math.round(step * 1e8) / 1e8)).split('.')[1] ?? '').length;
    const decimals = Math.max(decOf(a), decOf(b), stepDigits);
    return {
      label: `Zahlenreihe (Schritt ${String(Math.round(step * 1e6) / 1e6).replace('.', ',')})`,
      next: (index: number) => {
        const v = nb.value + step * (index + 1);
        const rounded = Math.round(v * 1e10) / 1e10;
        const text = decimals > 0 ? rounded.toFixed(decimals) : String(rounded);
        return na.decimal || nb.decimal ? text.replace('.', ',') : text;
      },
    };
  }

  // Datum TT.MM.JJJJ
  const da = parseDateInput(a.trim());
  const db = parseDateInput(b.trim());
  if (da != null && db != null) {
    const stepDays = Math.round((db - da) / gap);
    return {
      label: 'Datumsreihe',
      next: (index: number) => serialToDateString(Math.round(db + stepDays * (index + 1))),
    };
  }

  // Wochentage / Monate (Lang- und Kurzform)
  const nameLists: { long: string[]; short: string[]; label: string }[] = [
    { long: WEEKDAYS, short: WEEKDAYS_SHORT, label: 'Wochentagsreihe' },
    { long: MONTHS, short: MONTHS_SHORT, label: 'Monatsreihe' },
  ];
  for (const { long, short, label } of nameLists) {
    const lookup = (raw: string): { idx: number; variant: 0 | 1 } | null => {
      const t = raw.trim().toLowerCase();
      const li = long.findIndex((x) => x.toLowerCase() === t);
      if (li >= 0) return { idx: li, variant: 0 };
      const si = short.findIndex((x) => x.toLowerCase() === t);
      return si >= 0 ? { idx: si, variant: 1 } : null;
    };
    const la = lookup(a);
    const lb = lookup(b);
    if (la && lb) {
      const step = ((lb.idx - la.idx + long.length) % long.length) / gap;
      if (Number.isInteger(step) && step !== 0) {
        const list = lb.variant === 1 || la.variant === 1 ? short : long;
        return {
          label,
          next: (index: number) => list[(lb.idx + step * (index + 1)) % long.length],
        };
      }
    }
  }

  // Text mit Endzahl: „Artikel 1“, „Item 01“
  const ma = /^(.*?)(\d+)$/.exec(a.trim());
  const mb = /^(.*?)(\d+)$/.exec(b.trim());
  if (ma && mb && ma[1] === mb[1]) {
    const numA = Number(ma[2]);
    const numB = Number(mb[2]);
    const step = (numB - numA) / gap;
    const pad = ma[2].startsWith('0') ? ma[2].length : 0;
    if (Number.isInteger(step)) {
      return {
        label: 'Text-mit-Zahl-Reihe',
        next: (index: number) => {
          const n = String(numB + step * (index + 1));
          return ma[1] + (pad ? n.padStart(pad, '0') : n);
        },
      };
    }
  }

  // Konstanter Text
  if (a.trim().toLowerCase() === b.trim().toLowerCase()) {
    return { label: 'Konstanter Wert', next: () => b };
  }
  return null;
}

export function autofillPreview(seed: string[], count: number): string[] | null {
  const det = detectSeries(seed);
  if (!det) return null;
  const out: string[] = [];
  for (let i = 0; i < count; i++) out.push(det.next(i));
  return out;
}

/** Füllt den Rest eines Bereichs (nach unten oder rechts) anhand der ersten beiden Werte. */
export function autofillRange(
  wb: Workbook,
  sheetIndex: number,
  bounds: RangeBounds,
  direction: 'down' | 'right' = 'down',
): { workbook: Workbook; filled: number; error?: string } {
  const next = cloneWorkbook(wb);
  const sheet = next.sheets[sheetIndex];
  if (!sheet) return { workbook: next, filled: 0, error: 'Blatt nicht gefunden.' };
  const ctx = createContext(next);
  const valueAt = (c: number, r: number) => {
    const cell = sheet.cells[cellRef(c, r)];
    if (!cell) return '';
    if (cell.f != null) {
      const v = evalCell(ctx, sheetIndex, c, r);
      return v.t === 'number' ? String(v.v) : v.t === 'string' ? v.v : '';
    }
    return cell.v ?? '';
  };
  if (direction === 'down') {
    const count = bounds.r2 - bounds.r1 + 1;
    if (count < 3) return { workbook: next, filled: 0, error: 'Bitte mindestens drei Zeilen markieren (zwei Startwerte + Zielzeilen).' };
    let filled = 0;
    for (let c = bounds.c1; c <= bounds.c2; c++) {
      const seed = [valueAt(c, bounds.r1), valueAt(c, bounds.r1 + 1)];
      if (seed[0] === '' || seed[1] === '') continue;
      const det = detectSeries(seed);
      if (!det) continue;
      for (let r = bounds.r1 + 2; r <= bounds.r2; r++) {
        const val = det.next(r - bounds.r1 - 2);
        const res = setCellInput(next, sheetIndex, c, r, val);
        if (!res.ok) return { workbook: next, filled, error: res.error };
        filled++;
      }
    }
    return filled ? { workbook: next, filled } : { workbook: next, filled: 0, error: 'Keine Reihe erkannt. Die ersten beiden Zellen müssen ein Muster bilden (z. B. 1, 2 oder 01.01.2026, 02.01.2026).' };
  }
  const count = bounds.c2 - bounds.c1 + 1;
  if (count < 3) return { workbook: next, filled: 0, error: 'Bitte mindestens drei Spalten markieren (zwei Startwerte + Zielspalten).' };
  let filled = 0;
  for (let r = bounds.r1; r <= bounds.r2; r++) {
    const seed = [valueAt(bounds.c1, r), valueAt(bounds.c1 + 1, r)];
    if (seed[0] === '' || seed[1] === '') continue;
    const det = detectSeries(seed);
    if (!det) continue;
    for (let c = bounds.c1 + 2; c <= bounds.c2; c++) {
      const val = det.next(c - bounds.c1 - 2);
      const res = setCellInput(next, sheetIndex, c, r, val);
      if (!res.ok) return { workbook: next, filled, error: res.error };
      filled++;
    }
  }
  return filled ? { workbook: next, filled } : { workbook: next, filled: 0, error: 'Keine Reihe erkannt. Die ersten beiden Zellen müssen ein Muster bilden.' };
}

/* ---------------- Blitzvorschau (Flash Fill) ---------------- */

export interface FlashFillResult {
  pattern: string;
  example: string;
  fill: (source: string) => string;
}

function words(s: string): string[] {
  return s.trim().split(/\s+/).filter(Boolean);
}

function capitalizeWord(w: string): string {
  return w ? w[0].toLocaleUpperCase('de-DE') + w.slice(1).toLocaleLowerCase('de-DE') : w;
}

/**
 * Erkennt aus einem Beispiel (Quelltext → Ergebnis) eine Umformungsregel und liefert eine
 * Funktion, die diese Regel auf weitere Quelltexte anwendet.
 */
export function detectFlashFill(sources: string[], example: string): FlashFillResult | null {
  const first = sources.find((s) => s.trim() !== '') ?? '';
  const target = example.trim();
  if (!first || !target) return null;
  const candidates: { pattern: string; transform: (s: string) => string }[] = [
    { pattern: 'Unverändert (Leerzeichen entfernt)', transform: (s) => s.trim() },
    { pattern: 'GROSSBUCHSTABEN', transform: (s) => s.toLocaleUpperCase('de-DE') },
    { pattern: 'kleinbuchstaben', transform: (s) => s.toLocaleLowerCase('de-DE') },
    { pattern: 'Wortanfänge groß', transform: (s) => words(s).map(capitalizeWord).join(' ') },
    { pattern: 'Vorname', transform: (s) => words(s)[0] ?? '' },
    { pattern: 'Nachname (letztes Wort)', transform: (s) => words(s).slice(-1)[0] ?? '' },
    {
      pattern: 'Initial Vorname + Nachname („M. Mustermann“)',
      transform: (s) => {
        const w = words(s);
        return w.length >= 2 ? `${w[0][0].toLocaleUpperCase('de-DE')}. ${w.slice(1).join(' ')}` : (w[0] ?? '');
      },
    },
    {
      pattern: 'Initialen („MM“)',
      transform: (s) => words(s).map((w) => w[0]?.toLocaleUpperCase('de-DE') ?? '').join(''),
    },
    { pattern: 'Wörter umdrehen', transform: (s) => words(s).reverse().join(' ') },
    {
      pattern: 'E-Mail vorname.nachname@domain',
      transform: (s) => {
        if (!target.includes('@')) return '';
        const domain = target.slice(target.indexOf('@') + 1);
        const w = words(s);
        return w.length >= 2 ? `${w[0].toLocaleLowerCase('de-DE')}.${w.slice(-1)[0].toLocaleLowerCase('de-DE')}@${domain}` : '';
      },
    },
    {
      pattern: 'E-Mail vorname.nachname@domain (erster Buchstabe + Nachname)',
      transform: (s) => {
        if (!target.includes('@')) return '';
        const domain = target.slice(target.indexOf('@') + 1);
        const w = words(s);
        return w.length >= 2 ? `${w[0][0].toLocaleLowerCase('de-DE')}.${w.slice(-1)[0].toLocaleLowerCase('de-DE')}@${domain}` : '';
      },
    },
    {
      pattern: 'Datum TT.MM.JJJJ',
      transform: (s) => {
        const serial = parseDateInput(s.trim());
        if (serial != null) return serialToDateString(serial);
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
        if (m) return `${m[3]}.${m[2]}.${m[1]}`;
        const m2 = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s.trim());
        if (m2) return `${m2[2].padStart(2, '0')}.${m2[1].padStart(2, '0')}.${m2[3]}`;
        return '';
      },
    },
    {
      pattern: 'Datum JJJJ-MM-TT',
      transform: (s) => {
        const serial = parseDateInput(s.trim());
        if (serial == null) return '';
        const d = serialToDateString(serial).split('.');
        return `${d[2]}-${d[1]}-${d[0]}`;
      },
    },
    {
      pattern: 'Jahr (vierstellig)',
      transform: (s) => {
        const serial = parseDateInput(s.trim());
        if (serial != null) return serialToDateString(serial).split('.')[2];
        const m = /^(\d{4})-/.exec(s.trim());
        return m ? m[1] : '';
      },
    },
    {
      pattern: 'Reihenfolge: Nachname, Vorname',
      transform: (s) => {
        const w = words(s);
        return w.length >= 2 ? `${w.slice(-1)[0]}, ${w.slice(0, -1).join(' ')}` : (w[0] ?? '');
      },
    },
  ];
  for (const c of candidates) {
    if (c.transform(first) === target) {
      return { pattern: c.pattern, example: target, fill: c.transform };
    }
  }
  // Fallback: Präfix/Suffix aus dem Beispiel ableiten (z. B. „Herr Max Mustermann“)
  const idx = first.indexOf(target);
  if (idx >= 0) {
    return { pattern: 'Ausschnitt aus dem Quelltext', example: target, fill: (s) => s.slice(idx, idx + target.length) };
  }
  return null;
}

/* ================================================================== */
/* Sparklines                                                          */
/* ================================================================== */

/** Erzeugt ein kleines SVG für eine Sparkline (Linie oder Balken). */
export function buildSparklineSvg(values: number[], kind: 'line' | 'bar' = 'line', width = 84, height = 24): string {
  const nums = values.filter((v) => Number.isFinite(v));
  const pad = 2;
  const w = Math.max(20, width);
  const h = Math.max(12, height);
  if (!nums.length) return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><line x1="${pad}" y1="${h - pad}" x2="${w - pad}" y2="${h - pad}" stroke="currentColor" stroke-opacity="0.4" stroke-width="1"/></svg>`;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const innerW = w - pad * 2;
  const innerH = h - pad * 2;
  const yOf = (v: number) => pad + innerH - ((v - min) / span) * innerH;
  let body = '';
  if (kind === 'bar') {
    const step = innerW / nums.length;
    const barW = Math.max(1, step * 0.72);
    nums.forEach((v, i) => {
      const y = yOf(v);
      const bh = Math.max(1, h - pad - y);
      body += `<rect x="${(pad + i * step + (step - barW) / 2).toFixed(2)}" y="${y.toFixed(2)}" width="${barW.toFixed(2)}" height="${bh.toFixed(2)}" fill="currentColor" fill-opacity="0.75"/>`;
    });
  } else {
    const step = nums.length > 1 ? innerW / (nums.length - 1) : 0;
    const pts = nums.map((v, i) => `${(pad + i * step).toFixed(2)},${yOf(v).toFixed(2)}`).join(' ');
    if (nums.length === 1) {
      body = `<circle cx="${(w / 2).toFixed(2)}" cy="${yOf(nums[0]).toFixed(2)}" r="2" fill="currentColor"/>`;
    } else {
      body = `<polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/>`;
      const last = nums[nums.length - 1];
      body += `<circle cx="${(w - pad).toFixed(2)}" cy="${yOf(last).toFixed(2)}" r="1.8" fill="currentColor"/>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Sparkline">${body}</svg>`;
}

/** Liest die Zahlenwerte für eine Sparkline aus einem Blatt. */
export function sparklineValues(wb: Workbook, sheetIndex: number, range: string): number[] {
  const b = parseRangeBounds(range);
  if (!b) return [];
  const ctx = createContext(wb);
  const out: number[] = [];
  for (let r = b.r1; r <= b.r2; r++) {
    for (let c = b.c1; c <= b.c2; c++) {
      const v = evalCell(ctx, sheetIndex, c, r);
      if (v.t === 'number') out.push(v.v);
    }
  }
  return out;
}

/** Entfernt alle Sparklines, die auf eine Zelle zeigen (z. B. vor dem Löschen/Bearbeiten). */
export function removeSparklineAt(sheet: SheetData, addr: string): boolean {
  const before = (sheet.sparklines || []).length;
  sheet.sparklines = (sheet.sparklines || []).filter((sp) => sp.cell.toUpperCase() !== addr.toUpperCase());
  return (sheet.sparklines || []).length !== before;
}

export { literalToValue };
