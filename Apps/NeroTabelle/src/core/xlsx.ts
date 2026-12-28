import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type {
  Cell,
  CellStyle,
  ConditionalRule,
  FilterState,
  MergeRange,
  NamedRange,
  NumFmt,
  SheetData,
  ValidationRule,
  Workbook,
} from '../types';
import { cellRef, colRowFromRef, colToLetters, parseRangeBounds } from './address';
import { createContext, evalCell, type EvalContext } from './engine';
import { excelFormatToGerman, germanFormatToExcel, isError } from './values';
import { createSheet } from './workbook';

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
  FILTER: '_xlfn._xlws.FILTER',
  SORTIEREN: '_xlfn._xlws.SORT',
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

/** Dynamische Array-Funktionen mit Excel-Präfix (inkl. `_xlws.` für FILTER/SORT). */
function isDynamicFormulaXlsx(formula: string): boolean {
  return /_xlfn\._xlws\.(?:FILTER|SORT|SORTBY)\(|_xlfn\.(?:UNIQUE|SEQUENCE|RANDARRAY)\(/i.test(formula);
}

function isNumericText(v: string): boolean {
  return /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(v.trim());
}

function formulaLiteral(v: string): string {
  const t = v.trim();
  return isNumericText(t) ? t.replace(',', '.') : `"${t.replace(/"/g, '""')}"`;
}

function escapeWildcard(v: string): string {
  return v.replace(/~/g, '~~').replace(/\*/g, '~*').replace(/\?/g, '~?');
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
  dxfs: string[] = [];
  dxfMap = new Map<string, number>();

  dxfId(bg: string | undefined, color: string | undefined): number {
    const rgbBg = argb(bg);
    const rgbFont = argb(color);
    if (!rgbBg && !rgbFont) return -1;
    const key = `${rgbBg ?? ''}|${rgbFont ?? ''}`;
    const hit = this.dxfMap.get(key);
    if (hit != null) return hit;
    let inner = '';
    if (rgbFont) inner += `<font><color rgb="${rgbFont}"/></font>`;
    if (rgbBg) inner += `<fill><patternFill><bgColor rgb="${rgbBg}"/></patternFill></fill>`;
    this.dxfs.push(`<dxf>${inner}</dxf>`);
    const id = this.dxfs.length - 1;
    this.dxfMap.set(key, id);
    return id;
  }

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
      `<dxfs count="${this.dxfs.length}">${this.dxfs.join('')}</dxfs>` +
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

function sheetAutoFilterXml(sheet: SheetData): string {
  const f = sheet.filter;
  if (!f) return '';
  const b = parseRangeBounds(f.range);
  if (!b) return '';
  const ref = `${cellRef(b.c1, b.r1)}:${cellRef(b.c2, b.r2)}`;
  const colId = Math.max(0, Math.floor(f.column));
  if (b.c1 + colId > b.c2) return `<autoFilter ref="${ref}"/>`;
  const custom = (op: string, v: string) =>
    `<customFilters><customFilter operator="${op}" val="${xmlEsc(v)}"/></customFilters>`;
  let inner = '';
  switch (f.op) {
    case 'eq':
      inner = custom('equal', f.value ?? '');
      break;
    case 'neq':
      inner = custom('notEqual', f.value ?? '');
      break;
    case 'gt':
      inner = custom('greaterThan', f.value ?? '');
      break;
    case 'lt':
      inner = custom('lessThan', f.value ?? '');
      break;
    case 'gte':
      inner = custom('greaterThanOrEqual', f.value ?? '');
      break;
    case 'lte':
      inner = custom('lessThanOrEqual', f.value ?? '');
      break;
    case 'contains':
      inner = custom('equal', `*${escapeWildcard(f.value ?? '')}*`);
      break;
    case 'empty':
      inner = '<filters blank="1"/>';
      break;
    case 'notEmpty':
      inner = custom('notEqual', '');
      break;
    default:
      break;
  }
  return `<autoFilter ref="${ref}"><filterColumn colId="${colId}">${inner}</filterColumn></autoFilter>`;
}

function sheetDataValidationsXml(sheet: SheetData): string {
  const items: string[] = [];
  for (const rule of sheet.validations) {
    const b = parseRangeBounds(rule.range);
    if (!b) continue;
    const sqref = `${cellRef(b.c1, b.r1)}:${cellRef(b.c2, b.r2)}`;
    const type =
      rule.kind === 'list'
        ? 'list'
        : rule.kind === 'decimal'
          ? 'decimal'
          : rule.kind === 'textLength'
            ? 'textLength'
            : 'whole';
    let attrs = `type="${type}"`;
    let formulas = '';
    if (type === 'list') {
      const options = (rule.options ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (!options.length) continue;
      formulas = `<formula1>${xmlEsc(`"${options.join(',').replace(/"/g, '""')}"`)}</formula1>`;
    } else {
      const hasMin = typeof rule.min === 'number' && Number.isFinite(rule.min);
      const hasMax = typeof rule.max === 'number' && Number.isFinite(rule.max);
      if (!hasMin && !hasMax) continue;
      const op = hasMin && hasMax ? 'between' : hasMin ? 'greaterThanOrEqual' : 'lessThanOrEqual';
      attrs += ` operator="${op}"`;
      formulas =
        `<formula1>${hasMin ? rule.min : rule.max}</formula1>` +
        (hasMin && hasMax ? `<formula2>${rule.max}</formula2>` : '');
    }
    if (rule.allowBlank) attrs += ' allowBlank="1"';
    attrs += ' showErrorMessage="1"';
    if (rule.message) attrs += ` error="${xmlEsc(rule.message)}"`;
    attrs += ` sqref="${sqref}"`;
    items.push(`<dataValidation ${attrs}>${formulas}</dataValidation>`);
  }
  if (!items.length) return '';
  return `<dataValidations count="${items.length}">${items.join('')}</dataValidations>`;
}

function sheetConditionalsXml(sheet: SheetData, tables: StyleTables): string {
  const out: string[] = [];
  let priority = 0;
  for (const rule of sheet.conditionals) {
    const b = parseRangeBounds(rule.range);
    if (!b) continue;
    const sqref = `${cellRef(b.c1, b.r1)}:${cellRef(b.c2, b.r2)}`;
    const val = (rule.value ?? '').trim();
    const v2 = (rule.value2 ?? '').trim();
    if (rule.kind === 'contains' && !val) continue;
    if (rule.kind === 'between' && (!val || !v2)) continue;
    if (rule.kind !== 'duplicate' && rule.kind !== 'contains' && rule.kind !== 'between' && !val) continue;
    const dxfId = tables.dxfId(rule.bg, rule.color);
    const dxfAttr = dxfId >= 0 ? ` dxfId="${dxfId}"` : '';
    const prio = ++priority;
    if (rule.kind === 'duplicate') {
      out.push(
        `<conditionalFormatting sqref="${sqref}"><cfRule type="duplicateValues"${dxfAttr} priority="${prio}"/></conditionalFormatting>`,
      );
      continue;
    }
    if (rule.kind === 'contains') {
      if (!val) continue;
      const topLeft = cellRef(b.c1, b.r1);
      const search = `"${(rule.value ?? '').replace(/"/g, '""').replace(/~/g, '~~')}"`;
      const formula = `NOT(ISERROR(SEARCH(${search},${topLeft})))`;
      out.push(
        `<conditionalFormatting sqref="${sqref}"><cfRule type="containsText"${dxfAttr} priority="${prio}" operator="containsText" text="${xmlEsc(rule.value ?? '')}"><formula>${xmlEsc(formula)}</formula></cfRule></conditionalFormatting>`,
      );
      continue;
    }
    const cellIs = (op: string, formulas: string[]) =>
      `<conditionalFormatting sqref="${sqref}"><cfRule type="cellIs"${dxfAttr} priority="${prio}" operator="${op}">${formulas.map((f) => `<formula>${xmlEsc(f)}</formula>`).join('')}</cfRule></conditionalFormatting>`;
    if (rule.kind === 'between') {
      if (!val || !v2) continue;
      out.push(cellIs('between', [formulaLiteral(val), formulaLiteral(v2)]));
    } else {
      if (!val) continue;
      const op = rule.kind === 'gt' ? 'greaterThan' : rule.kind === 'lt' ? 'lessThan' : 'equal';
      out.push(cellIs(op, [formulaLiteral(val)]));
    }
  }
  return out.join('');
}

const DYNAMIC_ARRAY_METADATA_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<metadata xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray">' +
  '<metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/></metadataTypes>' +
  '<futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata>' +
  '<cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata>' +
  '</metadata>';

function exportSheetXml(
  wb: Workbook,
  sheetIndex: number,
  ctx: EvalContext,
  tables: StyleTables,
  shared: SharedStrings,
): string {
  const sheet = wb.sheets[sheetIndex];
  const cellsByRow = new Map<number, { col: number; xml: string }[]>();
  const placed = new Set<string>();
  const hidden = new Set(sheet.hiddenRows);

  const putCell = (row: number, col: number, xml: string) => {
    placed.add(`${row}:${col}`);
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
      // Größe des Spill-Bereichs aus der Engine (wird beim Auswerten gefüllt)
      const originKey = `${sheetIndex}!${pos.col},${pos.row}`;
      let spillRows = 0;
      let spillCols = 0;
      for (const [key, sp] of ctx.spills) {
        if (sp.origin !== originKey) continue;
        const m = /^(\d+)!(\d+),(\d+)$/.exec(key);
        if (!m) continue;
        spillRows = Math.max(spillRows, Number(m[3]) - pos.row);
        spillCols = Math.max(spillCols, Number(m[2]) - pos.col);
      }
      const dynamic = isDynamicFormulaXlsx(formula) || spillRows > 0 || spillCols > 0;
      let fAttrs = '';
      let cmAttr = '';
      if (dynamic) {
        const range =
          spillRows > 0 || spillCols > 0
            ? `${cellRef(pos.col, pos.row)}:${cellRef(pos.col + spillCols, pos.row + spillRows)}`
            : cellRef(pos.col, pos.row);
        fAttrs = ` t="array" ref="${range}"`;
        cmAttr = ' cm="1"';
      }
      putCell(pos.row, pos.col, `<c r="${ref}"${sAttr}${cmAttr}${tAttr}><f${fAttrs}>${xmlEsc(formula)}</f>${vXml}</c>`);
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

  // Gecachte Werte der Spill-Ziele ausgeben (Excel zeigt sie vor der Neuberechnung)
  for (const [key, sp] of ctx.spills) {
    const m = /^(\d+)!(\d+),(\d+)$/.exec(key);
    if (!m || Number(m[1]) !== sheetIndex) continue;
    const c = Number(m[2]);
    const r = Number(m[3]);
    if (placed.has(`${r}:${c}`)) continue;
    const sv = sp.value;
    if (sv.t === 'empty') continue;
    let xml = '';
    if (sv.t === 'number') {
      xml = `<c r="${cellRef(c, r)}"><v>${Number.isFinite(sv.v) ? String(sv.v) : '0'}</v></c>`;
    } else if (sv.t === 'boolean') {
      xml = `<c r="${cellRef(c, r)}" t="b"><v>${sv.v ? 1 : 0}</v></c>`;
    } else if (sv.t === 'error') {
      xml = `<c r="${cellRef(c, r)}" t="e"><v>${xmlEsc(sv.v)}</v></c>`;
    } else {
      const idx = sharedIndex(shared, sv.v);
      xml = `<c r="${cellRef(c, r)}" t="s"><v>${idx}</v></c>`;
    }
    putCell(r, c, xml);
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

  const autoFilterXml = sheetAutoFilterXml(sheet);
  const conditionalsXml = sheetConditionalsXml(sheet, tables);
  const validationsXml = sheetDataValidationsXml(sheet);

  let lastRow = -1;
  let lastCol = -1;
  for (const [r, list] of cellsByRow) {
    if (!list.length) continue;
    lastRow = Math.max(lastRow, r);
    for (const c of list) lastCol = Math.max(lastCol, c.col);
  }
  const dimension = lastRow >= 0 && lastCol >= 0 ? `A1:${cellRef(lastCol, lastRow)}` : 'A1';

  const tabRgb = argb(sheet.tabColor);
  const sheetPrXml = tabRgb ? `<sheetPr><tabColor rgb="${tabRgb}"/></sheetPr>` : '';
  const fr = Math.max(0, Math.min(50, Math.floor(sheet.freezeRows || 0)));
  const fc = Math.max(0, Math.min(50, Math.floor(sheet.freezeCols || 0)));
  let sheetViewsXml = '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
  if (fr > 0 || fc > 0) {
    const topLeft = cellRef(fc, fr);
    const activePane = fr > 0 && fc > 0 ? 'bottomRight' : fr > 0 ? 'bottomLeft' : 'topRight';
    const pane = `<pane${fc ? ` xSplit="${fc}"` : ''}${fr ? ` ySplit="${fr}"` : ''} topLeftCell="${topLeft}" activePane="${activePane}" state="frozen"/>`;
    sheetViewsXml = `<sheetViews><sheetView workbookViewId="0">${pane}<selection pane="${activePane}" activeCell="${topLeft}" sqref="${topLeft}"/></sheetView></sheetViews>`;
  }

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    sheetPrXml +
    `<dimension ref="${dimension}"/>` +
    sheetViewsXml +
    `<sheetFormatPr defaultRowHeight="15"/>` +
    colsXml +
    `<sheetData>${rowsXml.join('')}</sheetData>` +
    autoFilterXml +
    mergesXml +
    conditionalsXml +
    validationsXml +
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
  const hasDynamic = sheetXmls.some((x) => x.includes(' cm="1"'));

  const definedNameItems: string[] = [];
  wb.sheets.forEach((sheet, i) => {
    if (!sheet.filter) return;
    const b = parseRangeBounds(sheet.filter.range);
    if (!b) return;
    const ref = `'${sheetNames[i].replace(/'/g, "''")}'!$${colToLetters(b.c1)}$${b.r1 + 1}:$${colToLetters(b.c2)}$${b.r2 + 1}`;
    definedNameItems.push(
      `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${xmlEsc(ref)}</definedName>`,
    );
  });
  for (const name of wb.names ?? []) {
    const nm = String(name.name || '').trim();
    const ref = String(name.ref || '').trim().replace(/^=/, '');
    if (!nm || !ref || /^_xlnm\./i.test(nm)) continue;
    definedNameItems.push(`<definedName name="${xmlEsc(nm)}">${xmlEsc(ref)}</definedName>`);
  }
  const definedNamesXml = definedNameItems.length ? `<definedNames>${definedNameItems.join('')}</definedNames>` : '';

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
      (hasDynamic
        ? '<Override PartName="/xl/metadata.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml"/>'
        : '') +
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
      definedNamesXml +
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
      (hasDynamic
        ? `<Relationship Id="rId${n + 3}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sheetMetadata" Target="metadata.xml"/>`
        : '') +
      `</Relationships>`,
  );
  files['xl/styles.xml'] = strToU8(tables.toXml());
  if (hasDynamic) files['xl/metadata.xml'] = strToU8(DYNAMIC_ARRAY_METADATA_XML);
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

function parseDxfs(xml: string | undefined): { bg?: string; color?: string }[] {
  if (!xml) return [];
  const out: { bg?: string; color?: string }[] = [];
  const block = /<dxfs\b[^>]*>([\s\S]*?)<\/dxfs>/.exec(xml)?.[1] ?? '';
  for (const m of block.matchAll(/<dxf\b[^>]*>([\s\S]*?)<\/dxf>/g)) {
    const inner = m[1];
    let bg: string | undefined;
    let color: string | undefined;
    const fill = /<fill\b[^>]*>([\s\S]*?)<\/fill>/.exec(inner)?.[1] ?? '';
    if (fill) {
      const bgc = /<bgColor\b([^>]*)\/?>/.exec(fill);
      const fgc = /<fgColor\b([^>]*)\/?>/.exec(fill);
      const rgb = bgc ? getAttr(bgc[1], 'rgb') : fgc ? getAttr(fgc[1], 'rgb') : null;
      if (rgb && /^[0-9a-fA-F]{8}$/.test(rgb)) bg = `#${rgb.slice(2).toUpperCase()}`;
    }
    const font = /<font\b[^>]*>([\s\S]*?)<\/font>/.exec(inner)?.[1] ?? '';
    if (font) {
      const c = /<color\b([^>]*)\/?>/.exec(font);
      const rgb = c ? getAttr(c[1], 'rgb') : null;
      if (rgb && /^[0-9a-fA-F]{8}$/.test(rgb)) color = `#${rgb.slice(2).toUpperCase()}`;
    }
    out.push({ bg, color });
  }
  return out;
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

function parseWorksheetXml(
  xml: string,
  name: string,
  shared: string[],
  styles: CellStyle[],
  dxfs: { bg?: string; color?: string }[] = [],
): SheetData {
  const sheet = createSheet(name);
  const sheetPrBlock = /<sheetPr\b[^>]*>([\s\S]*?)<\/sheetPr>/.exec(xml)?.[1] ?? '';
  if (sheetPrBlock) {
    const tc = /<tabColor\b([^>]*)\/?>/.exec(sheetPrBlock);
    const rgb = tc ? getAttr(tc[1], 'rgb') : null;
    if (rgb && /^[0-9a-fA-F]{8}$/.test(rgb)) sheet.tabColor = `#${rgb.slice(2).toUpperCase()}`;
  }
  const paneMatch = /<pane\b([^>]*)\/?>/.exec(xml);
  if (paneMatch) {
    const state = getAttr(paneMatch[1], 'state');
    if (state === 'frozen' || state === 'frozenSplit') {
      const xs = Number(getAttr(paneMatch[1], 'xSplit') ?? '0');
      const ys = Number(getAttr(paneMatch[1], 'ySplit') ?? '0');
      if (Number.isFinite(xs) && xs > 0) sheet.freezeCols = Math.min(50, Math.round(xs));
      if (Number.isFinite(ys) && ys > 0) sheet.freezeRows = Math.min(50, Math.round(ys));
    }
  }
  const spillRanges: { c1: number; r1: number; c2: number; r2: number }[] = [];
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
      const fOpen = /<f\b([^>]*)>([\s\S]*?)<\/f>/.exec(cInner);
      const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cInner);
      const vText = vMatch ? decodeXml(vMatch[1]) : '';
      let inSpill = false;
      const cell: Cell = {};
      if (fOpen) {
        let formula = decodeXml(fOpen[2]).replace(/_xlfn\._xlws\./gi, '').replace(/_xlfn\./gi, '');
        formula = formula.replace(/^=/, '');
        if (formula) cell.f = formula;
        const fType = getAttr(fOpen[1], 't');
        const fRef = getAttr(fOpen[1], 'ref');
        if (fType === 'array' || getAttr(fOpen[1], 'cm') != null) {
          const fb = fRef ? parseRangeBounds(fRef) : null;
          if (fb) spillRanges.push(fb);
        }
      }
      if (!cell.f) {
        inSpill = spillRanges.some(
          (s) =>
            (pos.col !== s.c1 || pos.row !== s.r1) &&
            pos.col >= s.c1 &&
            pos.col <= s.c2 &&
            pos.row >= s.r1 &&
            pos.row <= s.r2,
        );
      }
      if (!cell.f && !inSpill) {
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

  // AutoFilter samt Kriterium
  const afMatch = /<autoFilter\b([^>]*?)(?:\/>|>([\s\S]*?)<\/autoFilter>)/.exec(xml);
  if (afMatch) {
    const afRef = getAttr(afMatch[1], 'ref');
    const b = afRef ? parseRangeBounds(afRef) : null;
    if (b) {
      const range = `${cellRef(b.c1, b.r1)}:${cellRef(b.c2, b.r2)}`;
      const inner = afMatch[2] ?? '';
      const fcMatch = /<filterColumn\b([^>]*)>([\s\S]*?)<\/filterColumn>/.exec(inner);
      if (fcMatch) {
        const column = Math.max(0, Number(getAttr(fcMatch[1], 'colId') ?? '0'));
        const body = fcMatch[2];
        let op: FilterState['op'] | null = null;
        let value = '';
        const cf = /<customFilter\b([^>]*)\/?>/.exec(body);
        const filtersM = /<filters\b([^>]*?)(?:\/>|>([\s\S]*?)<\/filters>)/.exec(body);
        if (cf) {
          const cop = getAttr(cf[1], 'operator') ?? 'equal';
          const raw = getAttr(cf[1], 'val') ?? '';
          const wildcard = /^\*([\s\S]*)\*$/.exec(raw);
          if (cop === 'equal' && wildcard) {
            op = 'contains';
            value = wildcard[1].replace(/~([*?~])/g, '$1');
          } else if (cop === 'notEqual' && raw === '') op = 'notEmpty';
          else if (cop === 'equal') {
            op = 'eq';
            value = raw;
          } else if (cop === 'notEqual') {
            op = 'neq';
            value = raw;
          } else if (cop === 'greaterThan') {
            op = 'gt';
            value = raw;
          } else if (cop === 'greaterThanOrEqual') {
            op = 'gte';
            value = raw;
          } else if (cop === 'lessThan') {
            op = 'lt';
            value = raw;
          } else if (cop === 'lessThanOrEqual') {
            op = 'lte';
            value = raw;
          }
        } else if (filtersM) {
          const blank = getAttr(filtersM[1], 'blank');
          const first = /<filter\b([^>]*)\/?>/.exec(filtersM[2] ?? '');
          const raw = first ? getAttr(first[1], 'val') ?? '' : null;
          if (blank === '1' && raw == null) op = 'empty';
          else if (raw != null) {
            op = 'eq';
            value = raw;
          } else if (blank === '0') op = 'notEmpty';
        }
        if (op) sheet.filter = { range, headerRow: true, column, op, value };
      }
    }
  }

  // Bedingte Formatierung
  for (const cfm of xml.matchAll(/<conditionalFormatting\b([^>]*)>([\s\S]*?)<\/conditionalFormatting>/g)) {
    const sq = (getAttr(cfm[1], 'sqref') ?? '').split(/\s+/)[0];
    const b = sq ? parseRangeBounds(sq) : null;
    if (!b) continue;
    const range = `${cellRef(b.c1, b.r1)}:${cellRef(b.c2, b.r2)}`;
    for (const rm of cfm[2].matchAll(/<cfRule\b([^>]*?)(?:\/>|>([\s\S]*?)<\/cfRule>)/g)) {
      const attrs = rm[1];
      const type = getAttr(attrs, 'type');
      const dxfRaw = getAttr(attrs, 'dxfId');
      const dxf = dxfRaw != null ? dxfs[Number(dxfRaw)] : undefined;
      const formulas = Array.from((rm[2] ?? '').matchAll(/<formula\b[^>]*>([\s\S]*?)<\/formula>/g)).map((m) =>
        decodeXml(m[1]),
      );
      const parseFormula = (v: string | undefined): string | undefined => {
        if (v == null) return undefined;
        const t = v.trim();
        const q = /^"([\s\S]*)"$/.exec(t);
        return q ? q[1].replace(/""/g, '"') : t;
      };
      let kind: ConditionalRule['kind'] | null = null;
      let value: string | undefined;
      let value2: string | undefined;
      if (type === 'cellIs') {
        const op = getAttr(attrs, 'operator') ?? '';
        if (op === 'greaterThan') {
          kind = 'gt';
          value = parseFormula(formulas[0]);
        } else if (op === 'lessThan') {
          kind = 'lt';
          value = parseFormula(formulas[0]);
        } else if (op === 'equal') {
          kind = 'eq';
          value = parseFormula(formulas[0]);
        } else if (op === 'between') {
          kind = 'between';
          value = parseFormula(formulas[0]);
          value2 = parseFormula(formulas[1]);
        }
      } else if (type === 'containsText') {
        kind = 'contains';
        value = getAttr(attrs, 'text') ?? parseFormula(formulas[0]);
      } else if (type === 'duplicateValues') {
        kind = 'duplicate';
      }
      if (!kind) continue;
      sheet.conditionals.push({
        id: `import-cf-${sheet.conditionals.length + 1}`,
        range,
        kind,
        value,
        value2,
        bg: dxf?.bg,
        color: dxf?.color,
      });
    }
  }

  // Datenüberprüfung
  for (const dvm of xml.matchAll(/<dataValidation\b([^>]*?)(?:\/>|>([\s\S]*?)<\/dataValidation>)/g)) {
    const attrs = dvm[1];
    const typeRaw = getAttr(attrs, 'type') ?? '';
    if (!['list', 'whole', 'decimal', 'textLength'].includes(typeRaw)) continue;
    const sq = (getAttr(attrs, 'sqref') ?? '').split(/\s+/)[0];
    const b = sq ? parseRangeBounds(sq) : null;
    if (!b) continue;
    const range = `${cellRef(b.c1, b.r1)}:${cellRef(b.c2, b.r2)}`;
    const body = dvm[2] ?? '';
    const f1 = /<formula1\b[^>]*>([\s\S]*?)<\/formula1>/.exec(body);
    const f2 = /<formula2\b[^>]*>([\s\S]*?)<\/formula2>/.exec(body);
    const t1 = f1 ? decodeXml(f1[1]).trim() : '';
    const t2 = f2 ? decodeXml(f2[1]).trim() : '';
    const rule: ValidationRule = {
      id: `import-dv-${sheet.validations.length + 1}`,
      range,
      kind: typeRaw as ValidationRule['kind'],
      allowBlank: getAttr(attrs, 'allowBlank') === '1',
    };
    const msg = getAttr(attrs, 'error');
    if (msg) rule.message = msg;
    if (typeRaw === 'list') {
      const q = /^"([\s\S]*)"$/.exec(t1);
      rule.options = (q ? q[1].replace(/""/g, '"') : t1).replace(/"/g, '');
    } else {
      const op = getAttr(attrs, 'operator') ?? 'between';
      const n1 = t1 === '' ? NaN : Number(t1);
      const n2 = t2 === '' ? NaN : Number(t2);
      if (op === 'lessThanOrEqual' || op === 'lessThan') {
        if (Number.isFinite(n1)) rule.max = n1;
      } else if (op === 'greaterThanOrEqual' || op === 'greaterThan') {
        if (Number.isFinite(n1)) rule.min = n1;
      } else if (op === 'between' || op === 'notBetween') {
        if (Number.isFinite(n1)) rule.min = n1;
        if (Number.isFinite(n2)) rule.max = n2;
      } else {
        continue;
      }
      if (rule.min === undefined && rule.max === undefined) continue;
    }
    sheet.validations.push(rule);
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
  const stylesXmlText = text('xl/styles.xml');
  const styles = parseStyles(stylesXmlText);
  const dxfs = parseDxfs(stylesXmlText);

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
      sheets.push(parseWorksheetXml(xml, name, shared, styles, dxfs));
    } catch {
      sheets.push(createSheet(name));
    }
  });

  const names: NamedRange[] = [];
  for (const m of workbookXml.matchAll(/<definedName\b([^>]*)>([\s\S]*?)<\/definedName>/g)) {
    const nm = getAttr(m[1], 'name') ?? '';
    if (!nm || /^_xlnm\./i.test(nm)) continue;
    if (getAttr(m[1], 'localSheetId') != null) continue;
    const ref = decodeXml(m[2]).trim().replace(/^=/, '');
    if (ref) names.push({ id: `import-name-${names.length + 1}`, name: nm, ref });
  }

  return {
    title: title.replace(/\.xlsx$/i, '') || 'Import',
    activeSheet: 0,
    sheets,
    ...(names.length ? { names } : {}),
  };
}
