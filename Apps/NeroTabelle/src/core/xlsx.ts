import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Cell, CellStyle, MergeRange, NumFmt, SheetData, Workbook } from '../types';
import { cellRef, colRowFromRef, parseRangeBounds } from './address';
import { createContext, evalCell, type EvalContext } from './engine';
import { excelFormatToGerman, germanFormatToExcel, isError } from './values';
import { createSheet, sheetBounds } from './workbook';

/* ================================================================== */
/* XML-Hilfen                                                          */
/* ================================================================== */

function xmlEsc(s: string): string {
  return String(s)
    // Steuerzeichen entfernen, die in XML nicht erlaubt sind
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function decodeXml(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h: string) => {
      try {
        return String.fromCodePoint(parseInt(h, 16));
      } catch {
        return '';
      }
    })
    .replace(/&#(\d+);/g, (_m, d: string) => {
      try {
        return String.fromCodePoint(Number(d));
      } catch {
        return '';
      }
    })
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Liest ein Attribut aus einem Tag-Text (z. B. `<c r="A1" t="s">`). */
function getAttr(tag: string, name: string): string | null {
  const re = new RegExp(`(?:^|\\s)${name}="([^"]*)"`);
  const m = re.exec(tag);
  return m ? decodeXml(m[1]) : null;
}

/* ================================================================== */
/* Formelübersetzung (Deutsch → Excel-Englisch)                        */
/* ================================================================== */

const DE_TO_EN: Record<string, string> = {
  SUMME: 'SUM',
  MITTELWERT: 'AVERAGE',
  WENN: 'IF',
  UND: 'AND',
  ODER: 'OR',
  NICHT: 'NOT',
  ANZAHL: 'COUNT',
  ANZAHLLEEREZELLEN: 'COUNTA',
  SVERWEIS: 'VLOOKUP',
  XVERWEIS: '_xlfn.XLOOKUP',
  WVERWEIS: 'HLOOKUP',
  RUNDEN: 'ROUND',
  AUFRUNDEN: 'ROUNDUP',
  ABRUNDEN: 'ROUNDDOWN',
  GANZZAHL: 'INT',
  WURZEL: 'SQRT',
  POTENZ: 'POWER',
  LÄNGE: 'LEN',
  LAENGE: 'LEN',
  LINKS: 'LEFT',
  RECHTS: 'RIGHT',
  TEIL: 'MID',
  VERKETTEN: 'CONCATENATE',
  SUMMEWENN: 'SUMIF',
  ZÄHLENWENN: 'COUNTIF',
  WENNFEHLER: 'IFERROR',
  RANG: 'RANK',
  ISTFEHLER: 'ISERROR',
  ISTZAHL: 'ISNUMBER',
  ISTTEXT: 'ISTEXT',
  ISTLEER: 'ISBLANK',
  HEUTE: 'TODAY',
  JETZT: 'NOW',
  GROSS: 'UPPER',
  KLEIN: 'LOWER',
  GLÄTTEN: 'TRIM',
  PRODUKT: 'PRODUCT',
  SUMMENPRODUKT: 'SUMPRODUCT',
  REST: 'MOD',
  VORZEICHEN: 'SIGN',
  MEDIAN: 'MEDIAN',
  MODUS: 'MODE',
  ANZAHL2: 'COUNTA',
  STABW: 'STDEV',
  STABWN: 'STDEVP',
  VARIANZ: 'VAR',
  VARIANZEN: 'VARP',
  QUARTILE: 'QUARTILE',
  PERZENTIL: 'PERCENTILE',
  WENNS: '_xlfn.IFS',
  WENNNV: '_xlfn.IFNA',
  INDEX: 'INDEX',
  VERGLEICH: 'MATCH',
  VERWEIS: 'LOOKUP',
  SUCHEN: 'SEARCH',
  FINDEN: 'FIND',
  ERSETZEN: 'REPLACE',
  WECHSELN: 'SUBSTITUTE',
  TEXT: 'TEXT',
  TEXTVERKETTEN: '_xlfn.TEXTJOIN',
  DATUM: 'DATE',
  JAHR: 'YEAR',
  MONAT: 'MONTH',
  TAG: 'DAY',
  WOCHENTAG: 'WEEKDAY',
  NETTOARBEITSTAGE: 'NETWORKDAYS',
  FILTER: '_xlfn.FILTER',
  SORTIEREN: '_xlfn.SORT',
  EINDEUTIG: '_xlfn.UNIQUE',
  SEQUENZ: '_xlfn.SEQUENCE',
  BW: 'PV',
  ZW: 'FV',
  RMZ: 'PMT',
  NBW: 'NPV',
  IKV: 'IRR',
  ZINS: 'RATE',
  DBSUMME: 'DSUM',
  DBANZAHL: 'DCOUNT',
  DBMITTELWERT: 'DAVERAGE',
  DBMAX: 'DMAX',
  DBMIN: 'DMIN',
  ISTNV: 'ISNA',
  ISTGERADE: 'ISEVEN',
  ISTUNGERADE: 'ISODD',
  TYP: 'TYPE',
  NV: 'NA',
  GRAD: 'DEGREES',
  BOGENMASS: 'RADIANS',
  PROGNOSE: 'FORECAST',
  WAHR: 'TRUE',
  FALSCH: 'FALSE',
};

function isFormulaNameChar(ch: string): boolean {
  return /[\p{L}\p{N}_$.\p{M}]/u.test(ch);
}

/** Übersetzt eine Formel in die Excel-Schreibweise (englische Funktionsnamen, Komma als Trennzeichen). */
export function formulaToXlsx(f: string): string {
  let out = '';
  let i = 0;
  while (i < f.length) {
    const ch = f[i];
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < f.length) {
        if (f[j] === ch) {
          if (f[j + 1] === ch) {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      out += f.slice(i, j);
      i = j;
      continue;
    }
    if (/[\p{L}_]/u.test(ch)) {
      let j = i + 1;
      while (j < f.length && isFormulaNameChar(f[j])) j++;
      const word = f.slice(i, j);
      let k = j;
      while (k < f.length && /\s/.test(f[k])) k++;
      const mapped = DE_TO_EN[word.toUpperCase()];
      out += mapped && (f[k] === '(' || mapped === 'TRUE' || mapped === 'FALSE') ? mapped : word;
      i = j;
      continue;
    }
    if (ch === ';') {
      out += ',';
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/* ================================================================== */
/* Formatvorlagen für den Export                                       */
/* ================================================================== */

const BASE_CUSTOM_FMTS: { id: number; code: string }[] = [
  { id: 164, code: '#,##0.00\\ "€"' },
  { id: 165, code: 'DD.MM.YYYY' },
];

const NUMFMT_IDS: Record<NumFmt, number> = {
  general: 0,
  number: 2,
  thousands: 4,
  currency: 164,
  percent: 10,
  date: 165,
};

function argb(hex: string | undefined): string | null {
  if (!hex) return null;
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  return m ? `FF${m[1].toUpperCase()}` : null;
}

class StyleTables {
  fonts: string[] = ['<font><sz val="11"/><name val="Calibri"/></font>'];
  fontMap = new Map<string, number>([['default', 0]]);
  fills: string[] = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  fillMap = new Map<string, number>();
  borders: string[] = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  borderMap = new Map<string, number>([['none', 0]]);
  xfs: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  xfMap = new Map<string, number>([['default', 0]]);
  customFmts: { id: number; code: string }[] = BASE_CUSTOM_FMTS.map((f) => ({ ...f }));
  customFmtMap = new Map<string, number>();

  customFmtId(pattern: string): number {
    const code = germanFormatToExcel(pattern);
    const hit = this.customFmtMap.get(code);
    if (hit != null) return hit;
    const id = 166 + this.customFmts.filter((f) => f.id >= 166).length;
    this.customFmts.push({ id, code });
    this.customFmtMap.set(code, id);
    return id;
  }

  fontId(style: CellStyle): number {
    if (!style.bold && !style.italic && !style.underline && !style.color) return 0;
    const rgb = argb(style.color);
    const key = `${style.bold ? 1 : 0}|${style.italic ? 1 : 0}|${style.underline ? 1 : 0}|${rgb ?? ''}`;
    const hit = this.fontMap.get(key);
    if (hit != null) return hit;
    let inner = '';
    if (style.bold) inner += '<b/>';
    if (style.italic) inner += '<i/>';
    if (style.underline) inner += '<u/>';
    inner += '<sz val="11"/>';
    if (rgb) inner += `<color rgb="${rgb}"/>`;
    inner += '<name val="Calibri"/>';
    this.fonts.push(`<font>${inner}</font>`);
    const id = this.fonts.length - 1;
    this.fontMap.set(key, id);
    return id;
  }

  fillId(style: CellStyle): number {
    const rgb = argb(style.bg);
    if (!rgb) return 0;
    const key = `solid|${rgb}`;
    const hit = this.fillMap.get(key);
    if (hit != null) return hit;
    this.fills.push(
      `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`,
    );
    const id = this.fills.length - 1;
    this.fillMap.set(key, id);
    return id;
  }

  borderId(style: CellStyle): number {
    if (!style.border || style.border === 'none') return 0;
    const sides = { left: false, right: false, top: false, bottom: false };
    switch (style.border) {
      case 'all':
      case 'outer':
        sides.left = sides.right = sides.top = sides.bottom = true;
        break;
      case 'bottom':
        sides.bottom = true;
        break;
      case 'top':
        sides.top = true;
        break;
      case 'left':
        sides.left = true;
        break;
      case 'right':
        sides.right = true;
        break;
    }
    const key = `${+sides.left}${+sides.right}${+sides.top}${+sides.bottom}`;
    const hit = this.borderMap.get(key);
    if (hit != null) return hit;
    this.borders.push(
      `<border><left${sides.left ? ' style="thin"/>' : '/>'}<right${sides.right ? ' style="thin"/>' : '/>'}<top${sides.top ? ' style="thin"/>' : '/>'}<bottom${sides.bottom ? ' style="thin"/>' : '/>'}<diagonal/></border>`,
    );
    const id = this.borders.length - 1;
    this.borderMap.set(key, id);
    return id;
  }

  styleIndex(style: CellStyle | undefined): number {
    if (!style) return 0;
    const numFmtId = style.customNumFmt && style.customNumFmt.trim()
      ? this.customFmtId(style.customNumFmt)
      : NUMFMT_IDS[style.numFmt ?? 'general'] ?? 0;
    const fontId = this.fontId(style);
    const fillId = this.fillId(style);
    const borderId = this.borderId(style);
    const hasAlign = !!(style.align || style.valign || style.wrap);
    const key = `${numFmtId}|${fontId}|${fillId}|${borderId}|${style.align ?? ''}|${style.valign ?? ''}|${style.wrap ? 1 : 0}`;
    const hit = this.xfMap.get(key);
    if (hit != null) return hit;
    let attrs = `numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"`;
    if (numFmtId !== 0) attrs += ' applyNumberFormat="1"';
    if (fontId !== 0) attrs += ' applyFont="1"';
    if (fillId !== 0) attrs += ' applyFill="1"';
    if (borderId !== 0) attrs += ' applyBorder="1"';
    let inner = '';
    if (hasAlign) {
      attrs += ' applyAlignment="1"';
      let a = '';
      if (style.align) a += ` horizontal="${style.align}"`;
      if (style.valign) a += ` vertical="${style.valign === 'middle' ? 'center' : style.valign}"`;
      if (style.wrap) a += ' wrapText="1"';
      inner = `<alignment${a}/>`;
    }
    this.xfs.push(inner ? `<xf ${attrs}>${inner}</xf>` : `<xf ${attrs}/>`);
    const id = this.xfs.length - 1;
    this.xfMap.set(key, id);
    return id;
  }

  toXml(): string {
    const numFmts = this.customFmts.map((f) => `<numFmt numFmtId="${f.id}" formatCode="${xmlEsc(f.code)}"/>`).join('');
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      `<numFmts count="${this.customFmts.length}">${numFmts}</numFmts>` +
      `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts>` +
      `<fills count="${this.fills.length}">${this.fills.join('')}</fills>` +
      `<borders count="${this.borders.length}">${this.borders.join('')}</borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
      `</styleSheet>`
    );
  }
}

interface SharedStrings {
  list: string[];
  map: Map<string, number>;
}

function sharedIndex(shared: SharedStrings, text: string): number {
  const hit = shared.map.get(text);
  if (hit != null) return hit;
  const idx = shared.list.length;
  shared.list.push(text);
  shared.map.set(text, idx);
  return idx;
}

/* ================================================================== */
/* Export                                                              */
/* ================================================================== */

function sanitizeSheetName(name: string, used: Set<string>, index: number): string {
  let base = (name || `Blatt${index + 1}`).replace(/[\\/?*[\]:]/g, '_').trim().slice(0, 31) || `Blatt${index + 1}`;
  let candidate = base;
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` (${n++})`;
    candidate = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function exportSheetXml(
  wb: Workbook,
  sheetIndex: number,
  ctx: EvalContext,
  tables: StyleTables,
  shared: SharedStrings,
): string {
  const sheet = wb.sheets[sheetIndex];
  const { maxRow, maxCol } = sheetBounds(sheet);
  const usedNames = new Set<string>();
  void usedNames;
  const cellsByRow = new Map<number, { col: number; xml: string }[]>();
  const hidden = new Set(sheet.hiddenRows);

  const putCell = (row: number, col: number, xml: string) => {
    const list = cellsByRow.get(row) ?? [];
    list.push({ col, xml });
    cellsByRow.set(row, list);
  };

  for (const [addr, cell] of Object.entries(sheet.cells)) {
    const pos = colRowFromRef(addr);
    if (!pos) continue;
    const sIdx = tables.styleIndex(cell.style);
    const sAttr = sIdx ? ` s="${sIdx}"` : '';
    const ref = cellRef(pos.col, pos.row);

    if (cell.f != null && cell.f !== '') {
      const formula = formulaToXlsx(cell.f);
      const v = evalCell(ctx, sheetIndex, pos.col, pos.row);
      let tAttr = '';
      let vXml = '';
      if (isError(v)) {
        tAttr = ' t="e"';
        vXml = `<v>${xmlEsc(v.v)}</v>`;
      } else if (v.t === 'number') {
        vXml = `<v>${Number.isFinite(v.v) ? String(v.v) : '0'}</v>`;
      } else if (v.t === 'boolean') {
        tAttr = ' t="b"';
        vXml = `<v>${v.v ? 1 : 0}</v>`;
      } else if (v.t === 'string') {
        tAttr = ' t="str"';
        vXml = `<v>${xmlEsc(v.v)}</v>`;
      }
      putCell(pos.row, pos.col, `<c r="${ref}"${sAttr}${tAttr}><f>${xmlEsc(formula)}</f>${vXml}</c>`);
      continue;
    }

    const v = evalCell(ctx, sheetIndex, pos.col, pos.row);
    if (v.t === 'empty') {
      if (sIdx) putCell(pos.row, pos.col, `<c r="${ref}"${sAttr}/>`);
    } else if (v.t === 'number') {
      putCell(pos.row, pos.col, `<c r="${ref}"${sAttr}><v>${String(v.v)}</v></c>`);
    } else if (v.t === 'boolean') {
      putCell(pos.row, pos.col, `<c r="${ref}"${sAttr} t="b"><v>${v.v ? 1 : 0}</v></c>`);
    } else if (v.t === 'error') {
      putCell(pos.row, pos.col, `<c r="${ref}"${sAttr} t="e"><v>${xmlEsc(v.v)}</v></c>`);
    } else {
      const idx = sharedIndex(shared, v.v);
      putCell(pos.row, pos.col, `<c r="${ref}"${sAttr} t="s"><v>${idx}</v></c>`);
    }
  }

  // Versteckte Zeilen ohne Zellen als leere Zeilen ausgeben
  for (const r of hidden) {
    if (!cellsByRow.has(r)) cellsByRow.set(r, []);
  }

  const rowNums = Array.from(cellsByRow.keys()).sort((a, b) => a - b);
  const rowsXml: string[] = [];
  for (const r of rowNums) {
    const cells = (cellsByRow.get(r) ?? []).sort((a, b) => a.col - b.col).map((c) => c.xml).join('');
    const height = sheet.rowHeights[String(r)];
    let attrs = `r="${r + 1}"`;
    if (height) attrs += ` ht="${Math.max(1, Math.round((height * 15) / 26 * 100) / 100)}" customHeight="1"`;
    if (hidden.has(r)) attrs += ' hidden="1"';
    rowsXml.push(cells ? `<row ${attrs}>${cells}</row>` : `<row ${attrs}/>`);
  }

  const colEntries = Object.entries(sheet.colWidths)
    .map(([k, v]) => ({ c: Number(k), w: Number(v) }))
    .filter((e) => Number.isFinite(e.c) && e.c >= 0 && e.c < 16384 && Number.isFinite(e.w) && e.w > 0)
    .sort((a, b) => a.c - b.c);
  let colsXml = '';
  if (colEntries.length) {
    const items = colEntries.map((e) => {
      const chars = Math.max(1, Math.round(((e.w || 110) / 7) * 100) / 100);
      return `<col min="${e.c + 1}" max="${e.c + 1}" width="${chars}" customWidth="1"/>`;
    });
    colsXml = `<cols>${items.join('')}</cols>`;
  }

  const merges = sheet.merges
    .map((m) => `<mergeCell ref="${cellRef(Math.min(m.c1, m.c2), Math.min(m.r1, m.r2))}:${cellRef(Math.max(m.c1, m.c2), Math.max(m.r1, m.r2))}"/>`)
    .join('');
  const mergesXml = sheet.merges.length ? `<mergeCells count="${sheet.merges.length}">${merges}</mergeCells>` : '';

  const dimension = maxRow >= 0 && maxCol >= 0 ? `A1:${cellRef(maxCol, maxRow)}` : 'A1';

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<dimension ref="${dimension}"/>` +
    `<sheetViews><sheetView workbookViewId="0"/></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"/>` +
    colsXml +
    `<sheetData>${rowsXml.join('')}</sheetData>` +
    mergesXml +
    `</worksheet>`
  );
}

/** Exportiert eine Arbeitsmappe als echte XLSX-Datei (OOXML). */
export function exportXlsx(wb: Workbook): Uint8Array {
  const tables = new StyleTables();
  const shared: SharedStrings = { list: [], map: new Map() };
  const ctx = createContext(wb);
  const usedNames = new Set<string>();
  const sheetNames = wb.sheets.map((s, i) => sanitizeSheetName(s.name, usedNames, i));
  const sheetXmls = wb.sheets.map((_, i) => exportSheetXml(wb, i, ctx, tables, shared));

  const files: Record<string, Uint8Array> = {};
  const sheetOverrides = sheetXmls
    .map(
      (_x, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('');
  files['[Content_Types].xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
      `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
      `<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>` +
      sheetOverrides +
      `</Types>`,
  );
  files['_rels/.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `</Relationships>`,
  );
  files['xl/workbook.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>${sheetNames.map((n, i) => `<sheet name="${xmlEsc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>` +
      `</workbook>`,
  );
  const n = wb.sheets.length;
  files['xl/_rels/workbook.xml.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      sheetNames
        .map(
          (_x, i) =>
            `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
        )
        .join('') +
      `<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      `<Relationship Id="rId${n + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>` +
      `</Relationships>`,
  );
  files['xl/styles.xml'] = strToU8(tables.toXml());
  files['xl/sharedStrings.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${shared.list.length}" uniqueCount="${shared.list.length}">` +
      shared.list.map((s) => `<si><t xml:space="preserve">${xmlEsc(s)}</t></si>`).join('') +
      `</sst>`,
  );
  sheetXmls.forEach((xml, i) => {
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(xml);
  });

  return zipSync(files, { level: 6 });
}

/* ================================================================== */
/* Import                                                              */
/* ================================================================== */

function parseNumFmtCode(code: string): NumFmt {
  const c = code.toLowerCase();
  if (c.includes('%')) return 'percent';
  if (c.includes('€') || c.includes('$') || c.includes('[$')) return 'currency';
  if (/(dd|mm|yy|hh|\[h\])/.test(c) && !c.includes('0.0')) return 'date';
  if (c.includes('#,##0')) return 'thousands';
  if (/0\.0/.test(c)) return 'number';
  return 'general';
}

function parseStyles(xml: string | undefined): CellStyle[] {
  if (!xml) return [];
  const numFmtCodes = new Map<number, string>();
  const nfBlock = /<numFmts\b[^>]*>([\s\S]*?)<\/numFmts>/.exec(xml)?.[1] ?? '';
  for (const m of nfBlock.matchAll(/<numFmt\b([^>]*)\/>/g)) {
    const id = Number(getAttr(m[1], 'numFmtId'));
    const code = getAttr(m[1], 'formatCode') ?? '';
    if (Number.isFinite(id)) numFmtCodes.set(id, code);
  }

  const fontsBlock = /<fonts\b[^>]*>([\s\S]*?)<\/fonts>/.exec(xml)?.[1] ?? '';
  const fonts: { bold?: boolean; italic?: boolean; underline?: boolean; color?: string }[] = [];
  for (const m of fontsBlock.matchAll(/<font>([\s\S]*?)<\/font>/g)) {
    const f = m[1];
    const colorMatch = /<color\b([^>]*)\/>/.exec(f);
    let color: string | undefined;
    if (colorMatch) {
      const rgb = getAttr(colorMatch[1], 'rgb');
      if (rgb && /^[0-9a-fA-F]{8}$/.test(rgb)) color = `#${rgb.slice(2)}`;
      else {
        const theme = getAttr(colorMatch[1], 'theme');
        if (theme != null) {
          // Einfache Theme-Farbnäherung (dunkel)
          color = '#1a1f1c';
        }
      }
    }
    fonts.push({
      bold: /<b\b(?![^>]*val="0")/.test(f) || undefined,
      italic: /<i\b(?![^>]*val="0")/.test(f) || undefined,
      underline: /<u\b(?![^>]*val="none")/.test(f) || undefined,
      color,
    });
  }

  const fillsBlock = /<fills\b[^>]*>([\s\S]*?)<\/fills>/.exec(xml)?.[1] ?? '';
  const fills: (string | undefined)[] = [];
  for (const m of fillsBlock.matchAll(/<fill>([\s\S]*?)<\/fill>/g)) {
    const f = m[1];
    const pattern = /<patternFill\b([^>]*)>/.exec(f);
    const pType = pattern ? getAttr(pattern[1], 'patternType') : null;
    let bg: string | undefined;
    if (pType === 'solid') {
      const fg = /<fgColor\b([^>]*)\/?>/.exec(f);
      const rgb = fg ? getAttr(fg[1], 'rgb') : null;
      if (rgb && /^[0-9a-fA-F]{8}$/.test(rgb)) bg = `#${rgb.slice(2)}`;
      else {
        const indexed = fg ? getAttr(fg[1], 'indexed') : null;
        if (indexed === '64' || indexed == null) bg = undefined;
      }
    }
    fills.push(bg);
  }

  const bordersBlock = /<borders\b[^>]*>([\s\S]*?)<\/borders>/.exec(xml)?.[1] ?? '';
  const borders: ('none' | 'all')[] = [];
  for (const m of bordersBlock.matchAll(/<border\b[^>]*>([\s\S]*?)<\/border>/g)) {
    const b = m[1];
    borders.push(/style="(thin|medium|thick|dashed|dotted|double|hair)"/.test(b) ? 'all' : 'none');
  }

  const xfBlock = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml)?.[1] ?? '';
  const styles: CellStyle[] = [];
  for (const m of xfBlock.matchAll(/<xf\b([^>]*?)(?:\/>|>([\s\S]*?)<\/xf>)/g)) {
    const attrs = m[1];
    const inner = m[2] ?? '';
    const style: CellStyle = {};
    const numFmtId = Number(getAttr(attrs, 'numFmtId') ?? '0');
    if (numFmtId && numFmtId !== 0) {
      let nf: NumFmt = 'general';
      const code = numFmtCodes.get(numFmtId);
      if (code != null) {
        nf = parseNumFmtCode(code);
        // Eigene Formate (IDs ab 164) und unbekannte Muster als benutzerdefiniertes Muster erhalten
        const standardCodes = /^(general|@|0(?:\.0+)?|#,##0(?:\.0+)?|0+%|DD\.MM\.YYYY|#,##0\.00\\ "€")$/i;
        if (code.trim() !== '' && (numFmtId >= 164 || !standardCodes.test(code.trim()))) {
          style.customNumFmt = excelFormatToGerman(code.trim());
        }
      } else if (numFmtId === 2) nf = 'number';
      else if (numFmtId === 3 || numFmtId === 4) nf = 'thousands';
      else if (numFmtId === 9 || numFmtId === 10) nf = 'percent';
      else if (numFmtId >= 14 && numFmtId <= 22) nf = 'date';
      if (nf !== 'general') style.numFmt = nf;
    }
    const fontId = Number(getAttr(attrs, 'fontId') ?? '0');
    const font = fonts[fontId];
    if (font) {
      if (font.bold) style.bold = true;
      if (font.italic) style.italic = true;
      if (font.underline) style.underline = true;
      if (font.color) style.color = font.color;
    }
    const fillId = Number(getAttr(attrs, 'fillId') ?? '0');
    const bg = fills[fillId];
    if (bg) style.bg = bg;
    const borderId = Number(getAttr(attrs, 'borderId') ?? '0');
    if (borders[borderId] === 'all') style.border = 'all';
    const align = /<alignment\b([^>]*)\/?>/.exec(inner);
    if (align) {
      const h = getAttr(align[1], 'horizontal');
      if (h === 'left' || h === 'center' || h === 'right') style.align = h;
      const v = getAttr(align[1], 'vertical');
      if (v === 'top') style.valign = 'top';
      else if (v === 'center') style.valign = 'middle';
      else if (v === 'bottom') style.valign = 'bottom';
      if (getAttr(align[1], 'wrapText') === '1') style.wrap = true;
    }
    styles.push(style);
  }
  return styles;
}

function parseSharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const out: string[] = [];
  const block = /<sst\b[^>]*>([\s\S]*?)<\/sst>/.exec(xml)?.[1] ?? '';
  for (const m of block.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    const inner = m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
    let text = '';
    for (const t of inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) text += decodeXml(t[1]);
    out.push(text);
  }
  return out;
}

function looksLikeSpecial(text: string): boolean {
  return (
    text === '' ||
    text.startsWith("'") ||
    /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(text.trim()) ||
    /^[+-]?\d+,\d+$/.test(text.trim()) ||
    /^(wahr|falsch|true|false)$/i.test(text.trim()) ||
    /^#(DIV\/0!|WERT!|BEZUG!|NAME\?|NV!|ZAHL!|ZYKLUS!)$/i.test(text.trim())
  );
}

function stringCellRaw(text: string): string {
  // Zahlenähnliche Texte mit Apostroph schützen, damit sie als Text erhalten bleiben
  return looksLikeSpecial(text) ? `'${text}` : text;
}

function parseWorksheetXml(xml: string, name: string, shared: string[], styles: CellStyle[]): SheetData {
  const sheet = createSheet(name);
  const colsBlock = /<cols\b[^>]*>([\s\S]*?)<\/cols>/.exec(xml)?.[1] ?? '';
  for (const m of colsBlock.matchAll(/<col\b([^>]*)\/>/g)) {
    const min = Number(getAttr(m[1], 'min') ?? '0');
    const max = Number(getAttr(m[1], 'max') ?? '0');
    const width = Number(getAttr(m[1], 'width') ?? '0');
    if (!Number.isFinite(min) || !Number.isFinite(max) || !(width > 0)) continue;
    const start = Math.max(0, min - 1);
    const end = Math.min(199, max - 1);
    for (let c = start; c <= end; c++) sheet.colWidths[String(c)] = Math.round(width * 7);
  }

  const sheetData = /<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/.exec(xml)?.[1] ?? '';
  for (const rm of sheetData.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rAttrs = rm[1];
    const rNum = Number(getAttr(rAttrs, 'r') ?? '0');
    if (!Number.isFinite(rNum) || rNum < 1) continue;
    const rowIdx = rNum - 1;
    if (getAttr(rAttrs, 'hidden') === '1') sheet.hiddenRows.push(rowIdx);
    const inner = rm[2] ?? '';
    for (const cm of inner.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const cAttrs = cm[1];
      const cInner = cm[2] ?? '';
      const ref = getAttr(cAttrs, 'r');
      const pos = ref ? colRowFromRef(ref.replace(/\$/g, '')) : null;
      if (!pos) continue;
      const t = getAttr(cAttrs, 't') ?? 'n';
      const s = getAttr(cAttrs, 's');
      const style = s != null ? styles[Number(s)] : undefined;
      const fMatch = /<f\b[^>]*>([\s\S]*?)<\/f>/.exec(cInner);
      const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cInner);
      const vText = vMatch ? decodeXml(vMatch[1]) : '';
      const cell: Cell = {};
      if (fMatch) {
        let formula = decodeXml(fMatch[1]).replace(/^_xlfn\./gi, '');
        formula = formula.replace(/^=/, '');
        if (formula) cell.f = formula;
      }
      if (!cell.f) {
        if (t === 's') {
          const idx = Number(vText);
          const text = shared[idx] ?? '';
          if (text !== '') cell.v = stringCellRaw(text);
          else if (vMatch) cell.v = "''";
        } else if (t === 'inlineStr') {
          const isMatch = /<is\b[^>]*>([\s\S]*?)<\/is>/.exec(cInner);
          let text = '';
          if (isMatch) for (const tt of isMatch[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) text += decodeXml(tt[1]);
          if (text !== '') cell.v = stringCellRaw(text);
        } else if (t === 'str') {
          if (vText !== '') cell.v = stringCellRaw(vText);
        } else if (t === 'b') {
          cell.v = vText === '1' || vText.toLowerCase() === 'true' ? 'WAHR' : 'FALSCH';
        } else if (t === 'e') {
          if (vText) cell.v = vText;
        } else if (t === 'd') {
          if (vText) cell.v = stringCellRaw(vText);
        } else {
          if (vText !== '') cell.v = vText;
        }
      }
      if (style && Object.keys(style).length) cell.style = style;
      if (cell.f || cell.v != null || cell.style) {
        sheet.cells[cellRef(pos.col, pos.row)] = cell;
      }
    }
  }

  const mergeBlock = /<mergeCells\b[^>]*>([\s\S]*?)<\/mergeCells>/.exec(xml)?.[1] ?? '';
  for (const m of mergeBlock.matchAll(/<mergeCell\b[^>]*ref="([^"]+)"[^>]*\/>/g)) {
    const b = parseRangeBounds(decodeXml(m[1]));
    if (b) {
      const merge: MergeRange = { c1: b.c1, r1: b.r1, c2: b.c2, r2: b.r2 };
      sheet.merges.push(merge);
    }
  }
  return sheet;
}

function resolveTarget(target: string): string {
  let t = target.replace(/\\/g, '/');
  if (t.startsWith('/')) return t.slice(1);
  if (t.startsWith('xl/')) return t;
  // relativ zu xl/
  const parts = ('xl/' + t).split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p !== '') out.push(p);
  }
  return out.join('/');
}

/** Importiert eine XLSX-Datei (Zellen, Formeln, grundlegende Formate, verbundene Zellen, Spaltenbreiten). */
export function importXlsx(data: Uint8Array, title = 'Import'): Workbook {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data);
  } catch {
    throw new Error('Ungültige XLSX-Datei (kein gültiger ZIP-Container).');
  }
  const text = (path: string): string | undefined => (files[path] ? strFromU8(files[path]) : undefined);
  const workbookXml = text('xl/workbook.xml');
  if (!workbookXml) throw new Error('Keine XLSX-Arbeitsmappe (xl/workbook.xml fehlt).');

  const shared = parseSharedStrings(text('xl/sharedStrings.xml'));
  const styles = parseStyles(text('xl/styles.xml'));

  const relsXml = text('xl/_rels/workbook.xml.rels') ?? '';
  const rels = new Map<string, string>();
  for (const m of relsXml.matchAll(/<Relationship\b([^>]*)\/>/g)) {
    const id = getAttr(m[1], 'Id');
    const target = getAttr(m[1], 'Target');
    if (id && target) rels.set(id, resolveTarget(target));
  }

  const sheetDefs: { name: string; target?: string }[] = [];
  for (const m of workbookXml.matchAll(/<sheet\b([^>]*)\/>/g)) {
    const name = getAttr(m[1], 'name') ?? `Blatt${sheetDefs.length + 1}`;
    const rid = getAttr(m[1], 'r:id');
    sheetDefs.push({ name, target: rid ? rels.get(rid) : undefined });
  }
  if (!sheetDefs.length) throw new Error('Die XLSX-Datei enthält keine Tabellenblätter.');

  const sheets: SheetData[] = [];
  const usedNames = new Set<string>();
  sheetDefs.forEach((def, i) => {
    const path = def.target && files[def.target] ? def.target : `xl/worksheets/sheet${i + 1}.xml`;
    const xml = text(path);
    const name = sanitizeSheetName(def.name, usedNames, i);
    if (!xml) {
      sheets.push(createSheet(name));
      return;
    }
    try {
      sheets.push(parseWorksheetXml(xml, name, shared, styles));
    } catch {
      sheets.push(createSheet(name));
    }
  });

  return {
    title: title.replace(/\.xlsx$/i, '') || 'Import',
    activeSheet: 0,
    sheets,
  };
}
