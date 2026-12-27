import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { Cell, SheetData, Workbook } from '../types';
import { cellRef } from './address';
import { createContext, evalCell } from './engine';
import { parseCsv } from './csv';
import { dateToSerial, normalizeInput } from './values';
import { createSheet, createWorkbook, sheetBounds } from './workbook';

/* ================================================================== */
/* Gemeinsame Hilfen                                                   */
/* ================================================================== */

function xmlEscape(s: string): string {
  return String(s)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlDecode(s: string): string {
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

function looksSpecial(text: string): boolean {
  return (
    text === '' ||
    text.startsWith("'") ||
    text.startsWith('=') ||
    /^[+-]?(\d+([.,]\d+)?)([eE][+-]?\d+)?%?$/.test(text.trim()) ||
    /^(wahr|falsch|true|false)$/i.test(text.trim()) ||
    /^#(DIV\/0!|WERT!|BEZUG!|NAME\?|NV!|ZAHL!|ZYKLUS!)$/i.test(text.trim())
  );
}

function textCellRaw(text: string): string {
  if (text === '') return '';
  return looksSpecial(text) ? `'${text}` : text;
}

/** Wandelt einen beliebigen importierten Wert in eine Zelle um (Zahlen, Wahrheitswerte, Text). */
function makeImportCell(value: unknown): Cell | null {
  if (value == null) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return { v: String(value) };
  }
  if (typeof value === 'boolean') return { v: value ? 'WAHR' : 'FALSCH' };
  if (typeof value === 'object') {
    const text = JSON.stringify(value);
    return text ? { v: textCellRaw(text) } : null;
  }
  const text = String(value);
  if (text === '') return null;
  return { v: textCellRaw(text) };
}

/* ================================================================== */
/* TSV                                                                 */
/* ================================================================== */

export function tsvToWorkbook(text: string, title = 'Import'): Workbook {
  const wb = createWorkbook(title);
  const sheet = createSheet('TSV');
  const rows = parseCsv(text, '\t');
  rows.forEach((row, r) => {
    row.forEach((raw, c) => {
      if (raw === '') return;
      if (raw.startsWith('=')) {
        sheet.cells[cellRef(c, r)] = { f: raw.slice(1).trim() };
        return;
      }
      const norm = normalizeInput(raw);
      if (norm.numFmt) {
        sheet.cells[cellRef(c, r)] = { v: norm.raw, style: { numFmt: norm.numFmt } };
      } else if (/^[+-]?\d+([.,]\d+)?$/.test(raw.trim())) {
        sheet.cells[cellRef(c, r)] = { v: raw.trim().replace(',', '.') };
      } else if (/^(wahr|falsch|true|false)$/i.test(raw.trim())) {
        sheet.cells[cellRef(c, r)] = { v: /^(wahr|true)$/i.test(raw.trim()) ? 'WAHR' : 'FALSCH' };
      } else {
        const cell = makeImportCell(raw);
        if (cell) sheet.cells[cellRef(c, r)] = cell;
      }
    });
  });
  wb.sheets = [sheet];
  return wb;
}

/* ================================================================== */
/* JSON                                                                */
/* ================================================================== */

/**
 * Importiert JSON: Array von Objekten (Schlüssel = Spalten), 2D-Array (Zeilen) oder
 * Objekt mit Spaltenlisten (Schlüssel = Kopfzeile). Verschachtelte Werte werden als JSON-Text abgelegt.
 */
export function jsonToWorkbook(text: string, title = 'Import'): Workbook {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    throw new Error(`Ungültige JSON-Datei: ${e instanceof Error ? e.message : String(e)}`);
  }
  const sheet = createSheet('JSON');
  let rowCount = 0;
  let colCount = 0;
  const put = (c: number, r: number, value: unknown) => {
    const cell = makeImportCell(value);
    if (cell) sheet.cells[cellRef(c, r)] = cell;
    rowCount = Math.max(rowCount, r + 1);
    colCount = Math.max(colCount, c + 1);
  };

  if (Array.isArray(parsed)) {
    if (parsed.length === 0) {
      // leere Tabelle
    } else if (parsed.every((row) => Array.isArray(row))) {
      (parsed as unknown[][]).forEach((row, r) => row.forEach((v, c) => put(c, r, v)));
    } else if (parsed.every((row) => row && typeof row === 'object' && !Array.isArray(row))) {
      const keys: string[] = [];
      const seen = new Set<string>();
      for (const obj of parsed as Record<string, unknown>[]) {
        for (const k of Object.keys(obj)) {
          if (!seen.has(k)) {
            seen.add(k);
            keys.push(k);
          }
        }
      }
      keys.forEach((k, c) => put(c, 0, k));
      (parsed as Record<string, unknown>[]).forEach((obj, i) => {
        keys.forEach((k, c) => put(c, i + 1, obj[k]));
      });
    } else {
      parsed.forEach((v, r) => put(0, r, v));
    }
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const keys = Object.keys(obj);
    const allArrays = keys.length > 0 && keys.every((k) => Array.isArray(obj[k]));
    if (allArrays) {
      keys.forEach((k, c) => put(c, 0, k));
      const maxLen = Math.max(...keys.map((k) => (obj[k] as unknown[]).length));
      for (let r = 0; r < maxLen; r++) {
        keys.forEach((k, c) => put(c, r + 1, (obj[k] as unknown[])[r]));
      }
    } else {
      // Einzelobjekt: Schlüssel/Wert-Paare untereinander
      put(0, 0, 'Schlüssel');
      put(1, 0, 'Wert');
      keys.forEach((k, i) => {
        put(0, i + 1, k);
        put(1, i + 1, obj[k]);
      });
    }
  } else {
    put(0, 0, parsed);
  }

  const wb = createWorkbook(title);
  wb.sheets = [sheet];
  void rowCount;
  void colCount;
  return wb;
}

/* ================================================================== */
/* XML (einfache Tabellen)                                             */
/* ================================================================== */

export interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

function localName(tag: string): string {
  const i = tag.indexOf(':');
  return i >= 0 ? tag.slice(i + 1) : tag;
}

/** Kleiner, abhängigkeitsfreier XML-Parser (Elemente, Attribute, Text, Entities, CDATA). */
export function parseXmlTree(xml: string): XmlNode {
  const cleaned = xml
    .replace(/^\uFEFF/, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_m, c: string) => xmlEscape(c));
  const root: XmlNode = { tag: '#root', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  const re = /<\s*(\/?)\s*([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)\s*>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cleaned))) {
    if (m[5] !== undefined) {
      const t = xmlDecode(m[5]);
      if (t) stack[stack.length - 1].text += t;
      continue;
    }
    const closing = m[1] === '/';
    const tag = m[2];
    const selfClosing = m[4] === '/';
    if (closing) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    const attrRe = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let am: RegExpExecArray | null;
    while ((am = attrRe.exec(m[3] || ''))) attrs[am[1]] = xmlDecode(am[2] ?? am[3] ?? '');
    const node: XmlNode = { tag, attrs, children: [], text: '' };
    stack[stack.length - 1].children.push(node);
    if (!selfClosing) stack.push(node);
  }
  return root;
}

function nodeText(node: XmlNode): string {
  let out = node.text;
  for (const c of node.children) out += nodeText(c);
  return out;
}

function findTableRows(root: XmlNode): XmlNode[] | null {
  const rowNames = /^(row|tr|record|item|entry|zeile|datensatz|book|cd|lehrling)$/i;
  const direct: XmlNode[] = [];
  const walk = (n: XmlNode) => {
    if (rowNames.test(localName(n.tag)) && (n.children.length > 0 || Object.keys(n.attrs).length > 0)) {
      direct.push(n);
      return;
    }
    for (const c of n.children) walk(c);
  };
  walk(root);
  if (direct.length >= 2) return direct;

  // Generisch: Element mit den meisten gleichartigen Kindern suchen
  let best: XmlNode | null = null;
  let bestTag = '';
  let bestCount = 0;
  const visit = (n: XmlNode) => {
    const counts = new Map<string, number>();
    for (const c of n.children) counts.set(localName(c.tag), (counts.get(localName(c.tag)) ?? 0) + 1);
    for (const [tag, count] of counts) {
      if (count < 2 || count <= bestCount) continue;
      const kids = n.children.filter((c) => localName(c.tag) === tag);
      if (kids.some((k) => k.children.length > 0 || nodeText(k).trim() !== '' || Object.keys(k.attrs).length > 0)) {
        best = n;
        bestTag = tag;
        bestCount = count;
      }
    }
    for (const c of n.children) visit(c);
  };
  visit(root);
  if (best) {
    const parent: XmlNode = best;
    return parent.children.filter((c) => localName(c.tag) === bestTag);
  }
  return null;
}

/** Importiert eine einfache XML-Tabelle (Zeilen-Elemente mit Kind-Elementen oder Attributen). */
export function xmlToWorkbook(text: string, title = 'Import'): Workbook {
  if (!text || !text.trim()) throw new Error('Die XML-Datei ist leer.');
  const root = parseXmlTree(text);
  if (!root.children.length) throw new Error('Keine XML-Elemente gefunden.');
  const rows = findTableRows(root);
  if (!rows || !rows.length) throw new Error('Keine Tabellenzeilen in der XML-Datei gefunden.');
  const sheet = createSheet('XML');
  rows.forEach((row, r) => {
    let values: (string | number | boolean)[];
    if (row.children.length) {
      values = row.children.map((c) => {
        const t = nodeText(c).trim();
        return nodeText(c).includes('\n') ? nodeText(c) : t;
      });
    } else if (Object.keys(row.attrs).length) {
      values = Object.values(row.attrs);
    } else {
      values = [row.text.trim()];
    }
    values.forEach((v, c) => {
      const cell = makeImportCell(v);
      if (cell) sheet.cells[cellRef(c, r)] = cell;
    });
  });
  const wb = createWorkbook(title);
  wb.sheets = [sheet];
  return wb;
}

/* ================================================================== */
/* ODS (OpenDocument Spreadsheet)                                      */
/* ================================================================== */

const DE_TO_ODF: Record<string, string> = {
  SUMME: 'SUM',
  SUMMENPRODUKT: 'SUMPRODUCT',
  PRODUKT: 'PRODUCT',
  REST: 'MOD',
  RUNDEN: 'ROUND',
  AUFRUNDEN: 'ROUNDUP',
  ABRUNDEN: 'ROUNDDOWN',
  GANZZAHL: 'INT',
  VORZEICHEN: 'SIGN',
  POTENZ: 'POWER',
  WURZEL: 'SQRT',
  MITTELWERT: 'AVERAGE',
  MEDIAN: 'MEDIAN',
  MODUS: 'MODE',
  ANZAHL: 'COUNT',
  ANZAHL2: 'COUNTA',
  ANZAHLLEEREZELLEN: 'COUNTA',
  STABW: 'STDEV',
  VARIANZ: 'VAR',
  QUARTILE: 'QUARTILE',
  PERZENTIL: 'PERCENTILE',
  RANG: 'RANK',
  WENN: 'IF',
  WENNS: 'IFS',
  WENNFEHLER: 'IFERROR',
  WENNNV: 'IFNA',
  UND: 'AND',
  ODER: 'OR',
  NICHT: 'NOT',
  SVERWEIS: 'VLOOKUP',
  WVERWEIS: 'HLOOKUP',
  XVERWEIS: 'XLOOKUP',
  INDEX: 'INDEX',
  VERGLEICH: 'MATCH',
  VERWEIS: 'LOOKUP',
  LINKS: 'LEFT',
  RECHTS: 'RIGHT',
  TEIL: 'MID',
  LÄNGE: 'LEN',
  LAENGE: 'LEN',
  SUCHEN: 'SEARCH',
  FINDEN: 'FIND',
  ERSETZEN: 'REPLACE',
  WECHSELN: 'SUBSTITUTE',
  TEXT: 'TEXT',
  VERKETTEN: 'CONCATENATE',
  TEXTVERKETTEN: 'TEXTJOIN',
  GROSS: 'UPPER',
  KLEIN: 'LOWER',
  GLÄTTEN: 'TRIM',
  HEUTE: 'TODAY',
  JETZT: 'NOW',
  DATUM: 'DATE',
  JAHR: 'YEAR',
  MONAT: 'MONTH',
  TAG: 'DAY',
  WOCHENTAG: 'WEEKDAY',
  NETTOARBEITSTAGE: 'NETWORKDAYS',
  FILTER: 'FILTER',
  SORTIEREN: 'SORT',
  EINDEUTIG: 'UNIQUE',
  SEQUENZ: 'SEQUENCE',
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
  ISTFEHLER: 'ISERROR',
  ISTNV: 'ISNA',
  ISTZAHL: 'ISNUMBER',
  ISTTEXT: 'ISTEXT',
  ISTLEER: 'ISBLANK',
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

/** Wandelt eine Formel in ODF-/OpenFormula-Schreibweise um (Referenzen in eckigen Klammern). */
export function formulaToOdf(f: string): string {
  let out = '';
  let i = 0;
  const s = f;
  const isNameChar = (ch: string) => /[\p{L}\p{N}_$.]/u.test(ch);
  while (i < s.length) {
    const ch = s[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < s.length) {
        if (s[j] === '"') {
          if (s[j + 1] === '"') {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      out += s.slice(i, j);
      i = j;
      continue;
    }
    if (ch === "'") {
      // Blattname in Anführungszeichen, z. B. 'Mein Blatt'!A1:B2
      let j = i + 1;
      while (j < s.length) {
        if (s[j] === "'") {
          if (s[j + 1] === "'") {
            j += 2;
            continue;
          }
          j++;
          break;
        }
        j++;
      }
      const sheetRaw = s.slice(i + 1, j - 1).replace(/''/g, "'");
      if (s[j] === '!') {
        const refM = /^(\$?[A-Za-z]{1,3}\$?\d+)(?::(\$?[A-Za-z]{1,3}\$?\d+))?/.exec(s.slice(j + 1));
        if (refM) {
          const a = refM[1].replace(/\$/g, '');
          const b = refM[2]?.replace(/\$/g, '');
          out += `['${sheetRaw.replace(/'/g, "''")}'.${a}${b ? `:.${b}` : ''}]`;
          i = j + 1 + refM[0].length;
          continue;
        }
      }
      out += s.slice(i, j);
      i = j;
      continue;
    }
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < s.length && isNameChar(s[j])) j++;
      const word = s.slice(i, j);
      let k = j;
      while (k < s.length && /\s/.test(s[k])) k++;
      if (s[k] === '(') {
        const mapped = DE_TO_ODF[word.toUpperCase()];
        out += mapped ?? word;
        i = j;
        continue;
      }
      // Blattbezug: Blatt2!A1[:B2]
      if (s[j] === '!') {
        const refM = /^(\$?[A-Za-z]{1,3}\$?\d+)(?::(\$?[A-Za-z]{1,3}\$?\d+))?/.exec(s.slice(j + 1));
        if (refM) {
          const sheet = word.replace(/\$/g, '');
          const a = refM[1].replace(/\$/g, '');
          const b = refM[2]?.replace(/\$/g, '');
          out += `[${sheet}.${a}${b ? `:.${b}` : ''}]`;
          i = j + 1 + refM[0].length;
          continue;
        }
      }
      // Zellbezug oder Bereich (der Doppelpunkt folgt außerhalb des Namens)
      const refM = /^(\$?[A-Za-z]{1,3}\$?\d+)$/.exec(word);
      if (refM && /[0-9]/.test(word)) {
        const a = refM[1].replace(/\$/g, '');
        const rangeM = /^:\s*(\$?[A-Za-z]{1,3}\$?\d+)/.exec(s.slice(j));
        if (rangeM) {
          const b = rangeM[1].replace(/\$/g, '');
          out += `[.${a}:.${b}]`;
          i = j + rangeM[0].length;
        } else {
          out += `[.${a}]`;
          i = j;
        }
        continue;
      }
      const mapped = DE_TO_ODF[word.toUpperCase()];
      out += mapped ?? word;
      i = j;
      continue;
    }
    if (ch === ',') {
      out += ';';
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** Wandelt eine ODF-Formel (`of:=SUM([.A1:.A3])`) in die lokale Schreibweise um. */
export function odfFormulaToLocal(raw: string): string {
  let f = raw.trim().replace(/^of:=/i, '').replace(/^=/, '');
  f = f.replace(/\[([^\]]+)\]/g, (_m, inner: string) => {
    const parts = inner.split(':');
    const convertPart = (part: string): string => {
      const p = part.trim();
      if (p.startsWith('.')) return p.slice(1).replace(/\$/g, '');
      const idx = p.lastIndexOf('.');
      if (idx > 0) {
        let sheet = p.slice(0, idx).replace(/^\$/, '');
        if (sheet.startsWith("'") && sheet.endsWith("'")) sheet = sheet.slice(1, -1).replace(/''/g, "'");
        const cell = p.slice(idx + 1).replace(/\$/g, '');
        const needsQuote = /[^A-Za-z0-9_.]/.test(sheet);
        return `${needsQuote ? `'${sheet.replace(/'/g, "''")}'` : sheet}!${cell}`;
      }
      return p.replace(/\$/g, '');
    };
    return parts.map(convertPart).join(':');
  });
  // Zweifach gesetzte Blattnamen bei Bereichen zusammenziehen (X!A1:X!B2 → X!A1:B2)
  f = f.replace(/((?:'[^']+'|[A-Za-z0-9_.]+)!)([^:;,()]+):\1/g, '$1$2:');
  return f;
}

function odsCellParagraphs(cellNode: XmlNode): string {
  const paras: string[] = [];
  const collect = (n: XmlNode) => {
    if (localName(n.tag) === 'p') {
      paras.push(nodeText(n));
      return;
    }
    for (const c of n.children) collect(c);
  };
  collect(cellNode);
  if (paras.length) return paras.join('\n');
  return nodeText(cellNode);
}

/** Importiert eine ODS-Datei (Blätter, Werte, Formeln, grundlegende Zahleigenschaften). */
export function importOds(data: Uint8Array, title = 'Import'): Workbook {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data);
  } catch {
    throw new Error('Ungültige ODS-Datei (kein gültiger ZIP-Container).');
  }
  const content = files['content.xml'];
  if (!content) throw new Error('Keine ODS-Tabellen (content.xml fehlt).');
  const root = parseXmlTree(strFromU8(content));
  // Automatische Zellstile (Fett, Kursiv, Farbe, Hintergrund, Ausrichtung) einlesen
  const cellStyles = new Map<string, import('../types').CellStyle>();
  const findStyles = (n: XmlNode) => {
    if (localName(n.tag) === 'style' && n.attrs['style:family'] === 'table-cell' && n.attrs['style:name']) {
      const st: import('../types').CellStyle = {};
      const tp = n.children.find((c) => localName(c.tag) === 'text-properties');
      const cp = n.children.find((c) => localName(c.tag) === 'table-cell-properties');
      if (tp) {
        const fw = tp.attrs['fo:font-weight'];
        if (fw === 'bold' || fw === '700' || fw === '800' || fw === '900') st.bold = true;
        if (tp.attrs['fo:font-style'] === 'italic') st.italic = true;
        if (tp.attrs['style:text-underline-style'] && tp.attrs['style:text-underline-style'] !== 'none') st.underline = true;
        if (/^#[0-9a-fA-F]{6}$/.test(tp.attrs['fo:color'] ?? '')) st.color = tp.attrs['fo:color'];
      }
      if (cp) {
        if (/^#[0-9a-fA-F]{6}$/.test(cp.attrs['fo:background-color'] ?? '')) st.bg = cp.attrs['fo:background-color'];
        const al = cp.attrs['fo:text-align'];
        if (al === 'center') st.align = 'center';
        else if (al === 'end' || al === 'right') st.align = 'right';
        else if (al === 'start' || al === 'left') st.align = 'left';
      }
      cellStyles.set(n.attrs['style:name'], st);
    }
    for (const c of n.children) findStyles(c);
  };
  findStyles(root);
  const tableNodes: XmlNode[] = [];
  const findTables = (n: XmlNode) => {
    if (localName(n.tag) === 'table' && n.attrs['table:name'] !== undefined) {
      tableNodes.push(n);
      return;
    }
    for (const c of n.children) findTables(c);
  };
  findTables(root);
  if (!tableNodes.length) throw new Error('Die ODS-Datei enthält keine Tabellenblätter.');

  const sheets: SheetData[] = [];
  const used = new Set<string>();
  for (let ti = 0; ti < tableNodes.length; ti++) {
    const tn = tableNodes[ti];
    let name = (tn.attrs['table:name'] || `Blatt${ti + 1}`).slice(0, 31);
    while (used.has(name.toLowerCase())) name = `${name.slice(0, 28)}_${ti + 1}`;
    used.add(name.toLowerCase());
    const sheet = createSheet(name);
    let r = 0;
    for (const rowNode of tn.children.filter((c) => localName(c.tag) === 'table-row')) {
      const rowRepeat = Math.max(1, Math.min(2000 - r, Math.trunc(Number(rowNode.attrs['table:number-rows-repeated'] ?? 1) || 1)));
      let c = 0;
      for (const cellNode of rowNode.children) {
        const ln = localName(cellNode.tag);
        if (ln !== 'table-cell' && ln !== 'covered-table-cell') continue;
        const colRepeat = Math.max(1, Math.min(300 - c, Math.trunc(Number(cellNode.attrs['table:number-columns-repeated'] ?? 1) || 1)));
        const formula = cellNode.attrs['table:formula'];
        const valueType = cellNode.attrs['office:value-type'];
        const text = odsCellParagraphs(cellNode);
        for (let rep = 0; rep < colRepeat && c < 300; rep++, c++) {
          for (let rr = 0; rr < rowRepeat && r + rr < 2000; rr++) {
            const addr = cellRef(c, r + rr);
            if (formula) {
              const f = odfFormulaToLocal(formula);
              if (f) sheet.cells[addr] = { f };
              continue;
            }
            let cell: Cell | null = null;
            if (valueType === 'float' || valueType === 'currency' || valueType === 'percentage') {
              const raw = cellNode.attrs['office:value'];
              if (raw != null && raw !== '' && Number.isFinite(Number(raw))) {
                cell = { v: raw };
                if (valueType === 'percentage') cell.style = { numFmt: 'percent' };
                else if (valueType === 'currency') cell.style = { numFmt: 'currency' };
              } else if (text) cell = { v: textCellRaw(text) };
            } else if (valueType === 'boolean') {
              cell = { v: /^true$/i.test(cellNode.attrs['office:boolean-value'] ?? '') ? 'WAHR' : 'FALSCH' };
            } else if (valueType === 'date') {
              const dv = cellNode.attrs['office:date-value'] ?? '';
              const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dv);
              if (m) {
                const serial = dateToSerial(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
                cell = { v: String(serial), style: { numFmt: 'date' } };
              } else if (text) cell = { v: textCellRaw(text) };
            } else if (text !== '') {
              cell = { v: textCellRaw(text) };
            }
            if (cell) {
              const styleName = cellNode.attrs['table:style-name'];
              const importedStyle = styleName ? cellStyles.get(styleName) : undefined;
              if (importedStyle && Object.keys(importedStyle).length) {
                cell.style = { ...importedStyle, ...(cell.style ?? {}) };
              }
              sheet.cells[addr] = cell;
            }
          }
        }
      }
      r += rowRepeat;
      if (r >= 2000) break;
    }
    sheets.push(sheet);
  }
  const wb = createWorkbook(title);
  wb.sheets = sheets;
  return wb;
}

function buildOdsStyles(wb: Workbook): string {
  const styles: string[] = [];
  let id = 0;
  const keyMap = new Map<string, string>();
  // Je Zelle wird bei Bedarf ein Stil erzeugt; die Zuordnung nutzt die Zelladresse als Schlüssel.
  for (const sheet of wb.sheets) {
    for (const [addr, cell] of Object.entries(sheet.cells)) {
      const st = cell.style;
      if (!st) continue;
      const key = JSON.stringify({ b: st.bold, i: st.italic, u: st.underline, color: st.color, bg: st.bg, align: st.align });
      let name = keyMap.get(key);
      if (!name) {
        name = `ce${++id}`;
        keyMap.set(key, name);
        let props = '';
        if (st.bold) props += ' fo:font-weight="bold"';
        if (st.italic) props += ' fo:font-style="italic"';
        if (st.underline) props += ' style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"';
        if (st.color) props += ` fo:color="${xmlEscape(st.color)}"`;
        let cellProps = '';
        if (st.bg) cellProps += ` fo:background-color="${xmlEscape(st.bg)}"`;
        if (st.align) cellProps += ` style:text-align-source="fix" fo:text-align="${st.align === 'center' ? 'center' : st.align === 'right' ? 'end' : 'start'}"`;
        styles.push(
          `<style:style style:name="${name}" style:family="table-cell"><style:table-cell-properties${cellProps || ' fo:padding="0.05cm"'}/>${props ? `<style:text-properties${props}/>` : ''}</style:style>`,
        );
      }
      cellStyleNames.set(addrKey(sheet, addr), name);
    }
  }
  return styles.join('');
}

const cellStyleNames = new Map<string, string>();
function addrKey(sheet: SheetData, addr: string): string {
  return `${sheet.id}!${addr}`;
}

/** Exportiert eine Arbeitsmappe als ODS-Datei (Werte, Formeln, grundlegende Zellstile). */
export function exportOds(wb: Workbook): Uint8Array {
  cellStyleNames.clear();
  const styles = buildOdsStyles(wb);
  const ctx = createContext(wb);
  const sheetXmls: string[] = [];
  wb.sheets.forEach((sheet, si) => {
    const { maxRow, maxCol } = sheetBounds(sheet);
    const hidden = new Set(sheet.hiddenRows);
    const rowsXml: string[] = [];
    const lastRow = maxRow < 0 ? 0 : maxRow;
    const lastCol = maxCol < 0 ? 0 : maxCol;
    for (let r = 0; r <= lastRow; r++) {
      if (hidden.has(r)) continue;
      let cellsXml = '';
      for (let c = 0; c <= lastCol; c++) {
        const addr = cellRef(c, r);
        const cell = sheet.cells[addr];
        const styleName = cellStyleNames.get(addrKey(sheet, addr));
        const styleAttr = styleName ? ` table:style-name="${styleName}"` : '';
        if (!cell || ((cell.v == null || cell.v === '') && cell.f == null)) {
          cellsXml += `<table:table-cell${styleAttr}/>`;
          continue;
        }
        const v = evalCell(ctx, si, c, r);
        const formulaAttr = cell.f ? ` table:formula="of:=${xmlEscape(formulaToOdf(cell.f))}"` : '';
        const numFmt = cell.style?.numFmt;
        const custom = cell.style?.customNumFmt;
        if (cell.f) {
          if (v.t === 'number') {
            cellsXml += `<table:table-cell${styleAttr}${formulaAttr} office:value-type="float" office:value="${v.v}"><text:p>${xmlEscape(String(Math.round(v.v * 1e10) / 1e10).replace('.', ','))}</text:p></table:table-cell>`;
          } else if (v.t === 'boolean') {
            cellsXml += `<table:table-cell${styleAttr}${formulaAttr} office:value-type="boolean" office:boolean-value="${v.v ? 'true' : 'false'}"><text:p>${v.v ? 'WAHR' : 'FALSCH'}</text:p></table:table-cell>`;
          } else {
            const text = v.t === 'error' ? v.v : v.t === 'empty' ? '' : v.t === 'string' ? v.v : String((v as { v: unknown }).v ?? '');
            cellsXml += `<table:table-cell${styleAttr}${formulaAttr} office:value-type="string"><text:p>${xmlEscape(text)}</text:p></table:table-cell>`;
          }
          continue;
        }
        if (v.t === 'number') {
          if (numFmt === 'date' && !custom) {
            const d = new Date(Math.round(v.v * 86400000));
            void d;
            const serial = v.v;
            const days = Math.floor(serial);
            const date = new Date(Date.UTC(1899, 11, 30) + days * 86400000);
            const iso = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
            cellsXml += `<table:table-cell${styleAttr} office:value-type="date" office:date-value="${iso}"><text:p>${iso}</text:p></table:table-cell>`;
          } else if (numFmt === 'percent' && !custom) {
            cellsXml += `<table:table-cell${styleAttr} office:value-type="percentage" office:value="${v.v}"><text:p>${xmlEscape(String(Math.round(v.v * 10000) / 100) + '%')}</text:p></table:table-cell>`;
          } else if (numFmt === 'currency' && !custom) {
            cellsXml += `<table:table-cell${styleAttr} office:value-type="currency" office:currency="EUR" office:value="${v.v}"><text:p>${xmlEscape(v.v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €')}</text:p></table:table-cell>`;
          } else {
            cellsXml += `<table:table-cell${styleAttr} office:value-type="float" office:value="${v.v}"><text:p>${xmlEscape(String(Math.round(v.v * 1e10) / 1e10).replace('.', ','))}</text:p></table:table-cell>`;
          }
          continue;
        }
        if (v.t === 'boolean') {
          cellsXml += `<table:table-cell${styleAttr} office:value-type="boolean" office:boolean-value="${v.v ? 'true' : 'false'}"><text:p>${v.v ? 'WAHR' : 'FALSCH'}</text:p></table:table-cell>`;
          continue;
        }
        const text = v.t === 'string' ? v.v : v.t === 'error' ? v.v : '';
        if (text === '') {
          cellsXml += `<table:table-cell${styleAttr}/>`;
        } else if (text.includes('\n')) {
          const paras = text
            .split(/\r?\n/)
            .map((line) => `<text:p>${xmlEscape(line)}</text:p>`)
            .join('');
          cellsXml += `<table:table-cell${styleAttr} office:value-type="string">${paras}</table:table-cell>`;
        } else {
          cellsXml += `<table:table-cell${styleAttr} office:value-type="string"><text:p>${xmlEscape(text)}</text:p></table:table-cell>`;
        }
      }
      rowsXml.push(`<table:table-row>${cellsXml}</table:table-row>`);
    }
    sheetXmls.push(
      `<table:table table:name="${xmlEscape(sheet.name)}"><table:table-column table:number-columns-repeated="${Math.max(1, lastCol + 1)}"/>${rowsXml.join('')}</table:table>`,
    );
  });
  const contentXml =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.2">` +
    `<office:automatic-styles>${styles}</office:automatic-styles>` +
    `<office:body><office:spreadsheet>${sheetXmls.join('')}</office:spreadsheet></office:body>` +
    `</office:document-content>`;
  const metaXml =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" office:version="1.2">` +
    `<office:meta><meta:generator>NeroTabelle 2.0</meta:generator><dc:title xmlns:dc="http://purl.org/dc/elements/1.1/">${xmlEscape(wb.title)}</dc:title></office:meta>` +
    `</office:document-meta>`;
  const manifestXml =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">` +
    `<manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/>` +
    `<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>` +
    `<manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>` +
    `</manifest:manifest>`;
  return zipSync(
    {
      mimetype: [strToU8('application/vnd.oasis.opendocument.spreadsheet'), { level: 0 }],
      'content.xml': strToU8(contentXml),
      'meta.xml': strToU8(metaXml),
      'META-INF/manifest.xml': strToU8(manifestXml),
    },
    { level: 6 },
  );
}
