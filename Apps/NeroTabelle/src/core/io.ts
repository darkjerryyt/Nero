import { isChartSpec, makeChartSpec, svgToDataUrl, type ChartSpec, type ChartType } from '@nero/platform';
import { bytesToText } from '@nero/platform';
import type { Workbook } from '../types';
import { cellRef, colToLetters, parseRangeBounds, type RangeBounds } from './address';
import { csvToWorkbook, workbookToCsv } from './csv';
import { createContext, evalCell } from './engine';
import { workbookToPrintHtml } from './print';
import { toText, type Value } from './values';
import { deserializeNeroWorkbook, serializeWorkbook } from './workbook';
import { exportXlsx, importXlsx } from './xlsx';
import { exportOds, importOds, jsonToWorkbook, tsvToWorkbook, xmlToWorkbook } from './importers';

export interface LoadedWorkbook {
  workbook: Workbook;
  name: string;
  path?: string;
}

/** Lädt eine Arbeitsmappe abhängig von der Dateiendung. */
export function loadWorkbookFromBytes(name: string, data: Uint8Array): Workbook {
  const lower = name.toLowerCase();
  const title = name.replace(/\.[^.]+$/, '') || 'Import';
  if (lower.endsWith('.nerotabelle')) return deserializeNeroWorkbook(data);
  if (lower.endsWith('.xlsx')) return importXlsx(data, name);
  if (lower.endsWith('.ods')) return importOds(data, title);
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) return csvToWorkbook(bytesToText(data), title);
  if (lower.endsWith('.tsv')) return tsvToWorkbook(bytesToText(data), title);
  if (lower.endsWith('.json')) return jsonToWorkbook(bytesToText(data), title);
  if (lower.endsWith('.xml')) return xmlToWorkbook(bytesToText(data), title);
  throw new Error('Unbekanntes Dateiformat. Unterstützt: .nerotabelle, .xlsx, .ods, .csv, .tsv, .json, .xml');
}

export { serializeWorkbook, exportXlsx, exportOds, workbookToCsv, workbookToPrintHtml };
export { importOds, jsonToWorkbook, tsvToWorkbook, xmlToWorkbook, importXlsx };

export interface ChartBuildOptions {
  type: ChartType;
  title?: string;
  firstRowHeader: boolean;
  firstColLabels: boolean;
  dataLabels?: boolean;
  trendline?: boolean;
}

function numericValue(v: Value): number {
  if (v.t === 'number') return v.v;
  if (v.t === 'boolean') return v.v ? 1 : 0;
  if (v.t === 'string') {
    const n = Number(v.v.trim().replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

/** Erzeugt aus einem Tabellenbereich eine eigenständige Diagramm-Spezifikation. */
export function buildChartSpec(wb: Workbook, sheetIndex: number, bounds: RangeBounds, opts: ChartBuildOptions): ChartSpec {
  const ctx = createContext(wb);
  const rows: Value[][] = [];
  const r1 = Math.max(0, bounds.r1);
  const c1 = Math.max(0, bounds.c1);
  const r2 = Math.min(bounds.r2, r1 + 199);
  const c2 = Math.min(bounds.c2, c1 + 39);
  for (let r = r1; r <= r2; r++) {
    const row: Value[] = [];
    for (let c = c1; c <= c2; c++) row.push(evalCell(ctx, sheetIndex, c, r));
    rows.push(row);
  }
  const cols = Math.max(1, (rows[0]?.length ?? 0));
  let startRow = opts.firstRowHeader ? 1 : 0;
  let startCol = opts.firstColLabels ? 1 : 0;
  if (startCol >= cols) startCol = 0;

  const dataRows = rows.slice(startRow);
  const labelFor = (ri: number): string => {
    if (opts.firstColLabels) return toText(rows[ri + startRow]?.[0] ?? { t: 'empty' }) || `Zeile ${ri + startRow + 1}`;
    return `Zeile ${ri + startRow + 1}`;
  };

  if (opts.type === 'pie' || opts.type === 'doughnut') {
    let valueCol = -1;
    for (let c = startCol; c < cols; c++) {
      if (dataRows.some((row) => row[c]?.t === 'number')) {
        valueCol = c;
        break;
      }
    }
    if (valueCol < 0) valueCol = Math.min(startCol, cols - 1);
    const labels: string[] = [];
    const values: number[] = [];
    for (let i = 0; i < dataRows.length; i++) {
      const num = numericValue(dataRows[i][valueCol] ?? { t: 'empty' });
      labels.push(labelFor(i));
      values.push(num);
    }
    const seriesName = opts.firstRowHeader ? toText(rows[0]?.[valueCol] ?? { t: 'empty' }) || 'Werte' : 'Werte';
    return makeChartSpec({
      title: opts.title ?? '',
      type: opts.type,
      labels,
      series: [{ name: seriesName, values, color: undefined }],
      dataLabels: opts.dataLabels,
      trendline: opts.trendline,
    });
  }

  // Streudiagramm: erste Spalte (falls Beschriftungsspalte) oder Index als X-Werte
  const scatterX: number[] = [];
  if (opts.type === 'scatter') {
    for (let i = 0; i < dataRows.length; i++) {
      const raw = opts.firstColLabels ? toText(dataRows[i][0] ?? { t: 'empty' }) : '';
      const num = Number(raw.replace(',', '.'));
      scatterX.push(opts.firstColLabels && raw.trim() !== '' && Number.isFinite(num) ? num : i + 1);
    }
  }

  const series: { name: string; values: number[]; x?: number[] }[] = [];
  for (let c = startCol; c < cols; c++) {
    const name = opts.firstRowHeader
      ? toText(rows[0]?.[c] ?? { t: 'empty' }) || `Reihe ${c - startCol + 1}`
      : `Reihe ${c - startCol + 1}`;
    const values = dataRows.map((row) => numericValue(row[c] ?? { t: 'empty' }));
    if (opts.type === 'scatter') {
      series.push({ name, values, x: scatterX.slice() });
    } else {
      series.push({ name, values });
    }
  }
  if (!series.length) {
    series.push({
      name: 'Werte',
      values: dataRows.map((row) => numericValue(row[0] ?? { t: 'empty' })),
    });
  }
  const labels = dataRows.map((_row, i) => labelFor(i));
  return makeChartSpec({
    title: opts.title ?? '',
    type: opts.type,
    labels,
    series,
    dataLabels: opts.dataLabels,
    trendline: opts.trendline,
  });
}

/** Lädt eine .nerochart.json-Datei (Diagramm-Spezifikation). */
export function parseChartSpecFile(data: Uint8Array): ChartSpec | null {
  try {
    const parsed = JSON.parse(bytesToText(data));
    if (isChartSpec(parsed)) return parsed;
  } catch {
    /* ignore */
  }
  return null;
}

/** Wandelt ein SVG in PNG-Bytes um (Browser/Electron/Android-WebView). */
export function svgToPngBytes(svg: string, width = 900, height = 525, background = '#ffffff'): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    try {
      const img = new Image();
      img.onload = () => {
        try {
          const scale = 2;
          const canvas = document.createElement('canvas');
          canvas.width = width * scale;
          canvas.height = height * scale;
          const g = canvas.getContext('2d');
          if (!g) {
            reject(new Error('Canvas nicht verfügbar'));
            return;
          }
          g.fillStyle = background;
          g.fillRect(0, 0, canvas.width, canvas.height);
          g.drawImage(img, 0, 0, canvas.width, canvas.height);
          canvas.toBlob((blob) => {
            if (!blob) {
              reject(new Error('PNG-Erzeugung fehlgeschlagen'));
              return;
            }
            blob
              .arrayBuffer()
              .then((buf) => resolve(new Uint8Array(buf)))
              .catch(reject);
          }, 'image/png');
        } catch (e) {
          reject(e instanceof Error ? e : new Error('PNG-Erzeugung fehlgeschlagen'));
        }
      };
      img.onerror = () => reject(new Error('SVG konnte nicht geladen werden'));
      img.src = svgToDataUrl(svg);
    } catch (e) {
      reject(e instanceof Error ? e : new Error('PNG-Erzeugung fehlgeschlagen'));
    }
  });
}

export function rangeLabel(b: RangeBounds): string {
  if (b.c1 === b.c2 && b.r1 === b.r2) return cellRef(b.c1, b.r1);
  return `${cellRef(b.c1, b.r1)}:${cellRef(b.c2, b.r2)}`;
}

export function rangeBoundsLabel(range: string): string {
  const b = parseRangeBounds(range);
  return b ? rangeLabel(b) : range;
}

export { colToLetters };
