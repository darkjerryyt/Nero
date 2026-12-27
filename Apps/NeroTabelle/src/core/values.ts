import type { CellStyle, NumFmt } from '../types';

export type ErrorCode = '#DIV/0!' | '#WERT!' | '#BEZUG!' | '#NAME?' | '#NV!' | '#ZAHL!' | '#ZYKLUS!';

export type Value =
  | { t: 'empty' }
  | { t: 'number'; v: number }
  | { t: 'string'; v: string }
  | { t: 'boolean'; v: boolean }
  | { t: 'error'; v: ErrorCode };

export const EMPTY: Value = { t: 'empty' };
export const ERROR_CODES: ErrorCode[] = ['#DIV/0!', '#WERT!', '#BEZUG!', '#NAME?', '#NV!', '#ZAHL!', '#ZYKLUS!'];

export const numV = (v: number): Value => (Number.isFinite(v) ? { t: 'number', v } : { t: 'error', v: '#ZAHL!' });
export const strV = (v: string): Value => ({ t: 'string', v });
export const boolV = (v: boolean): Value => ({ t: 'boolean', v });
export const errV = (code: ErrorCode): Value => ({ t: 'error', v: code });

export function isError(v: Value): v is { t: 'error'; v: ErrorCode } {
  return v.t === 'error';
}

/** Excel-ähnliche Zahlumwandlung. Gibt den Fehlercode als String zurück, wenn keine Zahl möglich ist. */
export function coerceNumber(v: Value): number | ErrorCode {
  switch (v.t) {
    case 'number':
      return v.v;
    case 'boolean':
      return v.v ? 1 : 0;
    case 'empty':
      return 0;
    case 'error':
      return v.v;
    case 'string': {
      const s = v.v.trim();
      if (s === '') return 0;
      const cleaned = /^-?\d+,\d+$/.test(s) ? s.replace(',', '.') : s;
      if (/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?%?$/.test(cleaned)) {
        const pct = cleaned.endsWith('%');
        const n = Number(pct ? cleaned.slice(0, -1) : cleaned);
        return Number.isFinite(n) ? (pct ? n / 100 : n) : '#WERT!';
      }
      return '#WERT!';
    }
  }
}

/** Textdarstellung eines Werts (für &, Textfunktionen und Anzeige). */
export function toText(v: Value): string {
  switch (v.t) {
    case 'empty':
      return '';
    case 'string':
      return v.v;
    case 'number':
      return formatGeneral(v.v);
    case 'boolean':
      return v.v ? 'WAHR' : 'FALSCH';
    case 'error':
      return v.v;
  }
}

export function coerceBool(v: Value): boolean | ErrorCode {
  switch (v.t) {
    case 'boolean':
      return v.v;
    case 'number':
      return v.v !== 0;
    case 'empty':
      return false;
    case 'error':
      return v.v;
    case 'string': {
      const s = v.v.trim().toUpperCase();
      if (s === 'WAHR' || s === 'TRUE') return true;
      if (s === 'FALSCH' || s === 'FALSE') return false;
      return '#WERT!';
    }
  }
}

/** Vergleichsordnung: Zahl < Text < Wahrheitswert; Text ohne Groß-/Kleinschreibung. Leere Zellen werden passend zum anderen Wert als 0, "" oder FALSCH behandelt. */
export function compareValues(a: Value, b: Value): number {
  const rank = (v: Value) => (v.t === 'number' ? 0 : v.t === 'string' ? 1 : v.t === 'boolean' ? 2 : 3);
  const fillEmpty = (v: Value, other: Value): Value => {
    if (v.t !== 'empty') return v;
    if (other.t === 'number') return numV(0);
    if (other.t === 'string') return strV('');
    if (other.t === 'boolean') return boolV(false);
    return EMPTY;
  };
  const x = fillEmpty(a, b);
  const y = fillEmpty(b, a);
  if (x.t === 'empty' && y.t === 'empty') return 0;
  const rx = rank(x);
  const ry = rank(y);
  if (rx !== ry) return rx - ry;
  if (x.t === 'number' && y.t === 'number') return x.v === y.v ? 0 : x.v < y.v ? -1 : 1;
  if (x.t === 'string' && y.t === 'string') {
    const l = x.v.toLowerCase();
    const r = y.v.toLowerCase();
    return l === r ? 0 : l < r ? -1 : 1;
  }
  if (x.t === 'boolean' && y.t === 'boolean') return x.v === y.v ? 0 : x.v ? 1 : -1;
  return 0;
}

export function valuesEqual(a: Value, b: Value): boolean {
  return compareValues(a, b) === 0;
}

/* ---------------- Datums-Serien (Excel: 1899-12-30 = 0) ---------------- */

const EPOCH = Date.UTC(1899, 11, 30);

export function dateToSerial(d: Date): number {
  const utc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
  return (utc - EPOCH) / 86400000;
}

export function serialToDate(serial: number): Date {
  return new Date(EPOCH + Math.round(serial * 86400000));
}

export function serialToDateString(serial: number): string {
  if (!Number.isFinite(serial)) return '';
  const d = serialToDate(serial);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yy = String(d.getUTCFullYear());
  return `${dd}.${mm}.${yy}`;
}

/** Erkennt TT.MM.JJJJ (optional mit Zeit) und liefert den Serienwert. */
export function parseDateInput(raw: string): number | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(raw.trim());
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const h = Number(m[4] ?? 0);
  const min = Number(m[5] ?? 0);
  const sec = Number(m[6] ?? 0);
  if (month < 1 || month > 12 || day < 1 || day > 31 || h > 23 || min > 59 || sec > 59) return null;
  const utc = Date.UTC(year, month - 1, day, h, min, sec);
  const check = new Date(utc);
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return (utc - EPOCH) / 86400000;
}

/* ---------------- Anzeige ---------------- */

export function formatGeneral(v: number): string {
  if (!Number.isFinite(v)) return '#ZAHL!';
  if (v === 0) return '0';
  const abs = Math.abs(v);
  if (abs >= 1e12 || abs < 1e-9) return v.toExponential(6).replace('.', ',');
  const rounded = Math.round(v * 1e10) / 1e10;
  return rounded.toLocaleString('de-DE', { maximumFractionDigits: 10, useGrouping: false });
}

export function formatValue(v: Value, numFmt: NumFmt = 'general', customNumFmt?: string): string {
  switch (v.t) {
    case 'empty':
      return '';
    case 'string':
      return v.v;
    case 'boolean':
      return v.v ? 'WAHR' : 'FALSCH';
    case 'error':
      return v.v;
    case 'number': {
      const n = v.v;
      if (customNumFmt && customNumFmt.trim()) return formatCustomNumber(n, customNumFmt);
      switch (numFmt) {
        case 'number':
          return n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
        case 'thousands':
          return n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true });
        case 'currency':
          return `${n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true })} €`;
        case 'percent':
          return `${(n * 100).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false })} %`;
        case 'date':
          return serialToDateString(n);
        default:
          return formatGeneral(n);
      }
    }
  }
}

/** Formatiert einen Wert mit dem vollständigen Zellstil (inkl. benutzerdefiniertem Muster). */
export function formatValueWithStyle(v: Value, style: CellStyle | undefined): string {
  return formatValue(v, style?.numFmt ?? 'general', style?.customNumFmt);
}

/* ---------------- Benutzerdefinierte Zahlen- und Datumsformate ---------------- */

function stripQuotedLiterals(pattern: string): string {
  return pattern.replace(/"[^"]*"/g, '').replace(/\\./g, '');
}

function isDatePattern(pattern: string): boolean {
  const bare = stripQuotedLiterals(pattern).replace(/\[[^\]]*\]/g, '');
  return /(JJJJ|YYYY|TT|DD)/.test(bare.toUpperCase());
}

function formatDatePattern(serial: number, pattern: string): string {
  if (!Number.isFinite(serial)) return '#ZAHL!';
  const d = serialToDate(serial);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = String(d.getUTCFullYear());
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  let out = '';
  let i = 0;
  const p = pattern;
  while (i < p.length) {
    const ch = p[i];
    if (ch === '"') {
      const end = p.indexOf('"', i + 1);
      if (end < 0) {
        out += p.slice(i + 1);
        break;
      }
      out += p.slice(i + 1, end);
      i = end + 1;
      continue;
    }
    if (ch === '\\' && i + 1 < p.length) {
      out += p[i + 1];
      i += 2;
      continue;
    }
    const rest = p.slice(i);
    const upper = rest.toUpperCase();
    const tokens: [RegExp, string][] = [
      [/^(JJJJ|YYYY)/, yyyy],
      [/^(JJ|YY)/, yyyy.slice(-2)],
      [/^(TT|DD)/, dd],
      [/^(MM)/, mm],
      [/^(HH)/, hh],
      [/^MIN/, mi],
      [/^(SS)/, ss],
      [/^(T|D)/, String(d.getUTCDate())],
      [/^M/, String(d.getUTCMonth() + 1)],
      [/^H/, String(d.getUTCHours())],
    ];
    let matched = false;
    for (const [re, value] of tokens) {
      if (re.test(upper)) {
        const m = re.exec(upper)!;
        out += value;
        i += m[0].length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      out += ch;
      i += 1;
    }
  }
  return out;
}

/** Zerlegt mehrere Formatabschnitte (positiv;negativ;null;text) unter Beachtung von Anführungszeichen. */
function splitFormatSections(pattern: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuote = false;
  let inBracket = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === '"') inQuote = !inQuote;
    else if (ch === '\\' && i + 1 < pattern.length) {
      cur += ch + pattern[i + 1];
      i++;
      continue;
    } else if (!inQuote && ch === '[') inBracket = true;
    else if (!inQuote && ch === ']') inBracket = false;
    else if (!inQuote && !inBracket && ch === ';') {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

interface FormatSection {
  prefix: string;
  suffix: string;
  integerPattern: string;
  fractionPattern: string;
  hasDecimal: boolean;
  grouping: boolean;
  percent: boolean;
  minIntegerDigits: number;
  minFractionDigits: number;
  maxFractionDigits: number;
}

function parseFormatSection(raw: string): FormatSection {
  // Farb-/Bedingungscodes in eckigen Klammern entfernen
  let section = raw.replace(/\[[^\]]*\]/g, '');
  let prefix = '';
  let suffix = '';
  let percent = false;
  // Tokenisieren: Platzhalter, Trennzeichen und Literale
  type Tok = { t: 'placeholder' | 'sep' | 'literal' | 'percent'; v: string };
  const toks: Tok[] = [];
  for (let i = 0; i < section.length; i++) {
    const ch = section[i];
    if (ch === '"') {
      const end = section.indexOf('"', i + 1);
      const lit = end < 0 ? section.slice(i + 1) : section.slice(i + 1, end);
      if (lit) toks.push({ t: 'literal', v: lit });
      i = end < 0 ? section.length : end;
      continue;
    }
    if (ch === '\\' && i + 1 < section.length) {
      toks.push({ t: 'literal', v: section[i + 1] });
      i++;
      continue;
    }
    if (ch === '0' || ch === '#' || ch === '?') toks.push({ t: 'placeholder', v: ch });
    else if (ch === '.' || ch === ',') toks.push({ t: 'sep', v: ch });
    else if (ch === '%') {
      toks.push({ t: 'percent', v: '%' });
      percent = true;
    } else if (ch === '_' || ch === '*') {
      i++; // Füllzeichen ignorieren
    } else toks.push({ t: 'literal', v: ch });
  }
  const firstPh = toks.findIndex((t) => t.t === 'placeholder' || (t.t === 'sep' && toks.some((x) => x.t === 'placeholder')));
  const lastPh = [...toks].reverse().findIndex((t) => t.t === 'placeholder');
  if (firstPh < 0 || lastPh < 0) {
    // Kein Platzhalter: statischer Text
    return {
      prefix: toks.map((t) => t.v).join(''),
      suffix: '',
      integerPattern: '',
      fractionPattern: '',
      hasDecimal: false,
      grouping: false,
      percent: false,
      minIntegerDigits: 1,
      minFractionDigits: 0,
      maxFractionDigits: 0,
    };
  }
  const lastIdx = toks.length - 1 - lastPh;
  // Literale vor dem ersten und nach dem letzten Platzhalter (Prozent zählt zum Literal)
  prefix = toks.slice(0, firstPh).map((t) => t.v).join('');
  suffix = toks.slice(lastIdx + 1).map((t) => t.v).join('');
  const core = toks.slice(firstPh, lastIdx + 1).filter((t) => t.t === 'placeholder' || t.t === 'sep');
  const sepIndices = core.map((t, i) => (t.t === 'sep' ? i : -1)).filter((i) => i >= 0);
  let decimalIdx = -1;
  let grouping = false;
  if (sepIndices.length) {
    const seps = sepIndices.map((i) => core[i].v);
    if (seps.includes('.') && seps.includes(',')) {
      // Der zuletzt stehende Trenner ist der Dezimaltrenner (deutsche wie englische Schreibweise)
      const lastSep = sepIndices[sepIndices.length - 1];
      decimalIdx = lastSep;
      grouping = core.slice(0, lastSep).some((t) => t.t === 'sep');
    } else {
      const only = seps[0];
      const lastSep = sepIndices[sepIndices.length - 1];
      const after = core.slice(lastSep + 1).filter((t) => t.t === 'placeholder').length;
      const total = core.filter((t) => t.t === 'placeholder').length;
      const integerPart = core.slice(0, sepIndices[0]).map((t) => t.v).join('');
      // Gruppierung nur bei typischem Muster mit optionalen Stellen (z. B. #.##0 / #,##0);
      // 0,000 oder 0.000 sind Dezimalstellen.
      if (after === 3 && total > 3 && integerPart.includes('#')) {
        grouping = true;
      } else {
        decimalIdx = lastSep;
      }
      void only;
    }
  }
  const intTokens = decimalIdx >= 0 ? core.slice(0, decimalIdx) : core;
  const fracTokens = decimalIdx >= 0 ? core.slice(decimalIdx + 1) : [];
  const integerPattern = intTokens.map((t) => t.v).join('');
  const fractionPattern = fracTokens.map((t) => t.v).join('');
  const minIntegerDigits = Math.max(1, intTokens.filter((t) => t.v === '0').length);
  const fracPlaceholders = fracTokens.filter((t) => t.t === 'placeholder');
  const minFractionDigits = fracPlaceholders.filter((t) => t.v === '0').length;
  const maxFractionDigits = fracPlaceholders.length;
  return {
    prefix,
    suffix,
    integerPattern,
    fractionPattern,
    hasDecimal: decimalIdx >= 0,
    grouping,
    percent,
    minIntegerDigits,
    minFractionDigits,
    maxFractionDigits,
  };
}

function roundHalfAway(n: number, digits: number): number {
  const factor = Math.pow(10, digits);
  const scaled = n * factor;
  const eps = Math.abs(scaled) * Number.EPSILON * 4;
  const r = Math.sign(scaled) * Math.round(Math.abs(scaled) + eps) / factor;
  return Object.is(r, -0) ? 0 : r;
}

/**
 * Formatiert eine Zahl mit einem benutzerdefinierten Muster.
 * Unterstützt deutsche und englische Schreibweise (`#.##0,00 "€"`, `#,##0.00 "€"`, `0.0%`),
 * mehrere Abschnitte (`positiv;negativ;null`), Gruppierung, Pflicht-/Optionalstellen und Datumsmuster
 * (`TT.MM.JJJJ`, `JJJJ-MM-TT`, `TT.MM.JJ`).
 */
export function formatCustomNumber(n: number, pattern: string): string {
  if (!Number.isFinite(n)) return '#ZAHL!';
  const pat = (pattern || '').trim();
  if (!pat) return formatGeneral(n);
  if (isDatePattern(pat)) return formatDatePattern(n, pat);
  const sections = splitFormatSections(pat);
  let sectionRaw: string;
  let negative = n < 0;
  if (n < 0 && sections.length >= 2) {
    sectionRaw = sections[1];
    negative = false;
  } else if (n === 0 && sections.length >= 3) {
    sectionRaw = sections[2];
  } else {
    sectionRaw = sections[0];
  }
  const sec = parseFormatSection(sectionRaw);
  const hasPlaceholders = /[0#?]/.test(
    stripQuotedLiterals(sectionRaw)
      .replace(/\\./g, '')
      .replace(/\[[^\]]*\]/g, ''),
  );
  if (!hasPlaceholders) return sec.prefix;
  const rawValue = sec.percent ? n * 100 : n;
  const abs = Math.abs(rawValue);
  const rounded = roundHalfAway(abs, sec.maxFractionDigits);
  const fixed = rounded.toFixed(sec.maxFractionDigits);
  const [intRaw, fracRaw = ''] = fixed.split('.');
  let intStr = intRaw;
  while (intStr.length < sec.minIntegerDigits) intStr = '0' + intStr;
  if (intStr === '0' && sec.minIntegerDigits === 0 && sec.integerPattern.includes('#')) intStr = '';
  if (sec.grouping) {
    intStr = intStr.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }
  let fracStr = fracRaw;
  if (sec.maxFractionDigits > sec.minFractionDigits) {
    // optionale Stellen (#) am Ende abschneiden
    let end = fracStr.length;
    while (end > sec.minFractionDigits && fracStr[end - 1] === '0') end--;
    fracStr = fracStr.slice(0, end);
  }
  const numberText = `${intStr}${sec.hasDecimal && fracStr !== '' ? ',' + fracStr : ''}`;
  const sign = negative ? '-' : '';
  return `${sign}${sec.prefix}${numberText}${sec.suffix}`;
}

/** Erkennt Dezimal- und Gruppierungstrenner im Zahlenabschnitt eines Musters. */
function detectFormatSeparators(pattern: string): { decimal: ',' | '.' | null; grouping: ',' | '.' | null } {
  const firstSection = splitFormatSections(pattern)[0] ?? pattern;
  const bare = firstSection.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, '');
  const seps: { ch: ',' | '.'; idx: number }[] = [];
  for (let i = 0; i < bare.length; i++) if (bare[i] === ',' || bare[i] === '.') seps.push({ ch: bare[i] as ',' | '.', idx: i });
  if (!seps.length) return { decimal: null, grouping: null };
  const hasComma = seps.some((s) => s.ch === ',');
  const hasDot = seps.some((s) => s.ch === '.');
  if (hasComma && hasDot) {
    const last = seps[seps.length - 1].ch;
    return { decimal: last, grouping: last === ',' ? '.' : ',' };
  }
  const ch = seps[0].ch;
  const firstIdx = seps[0].idx;
  const lastIdx = seps[seps.length - 1].idx;
  const after = bare.slice(lastIdx + 1).replace(/[^0#?]/g, '').length;
  const total = bare.replace(/[^0#?]/g, '').length;
  const integerPart = bare.slice(0, firstIdx);
  if (after === 3 && total > 3 && integerPart.includes('#')) {
    return { decimal: null, grouping: ch };
  }
  return { decimal: ch, grouping: null };
}

function convertFormatSeparators(pattern: string, target: 'excel' | 'german'): string {
  const sep = detectFormatSeparators(pattern);
  if (!sep.decimal && !sep.grouping) return pattern;
  const decTarget = target === 'excel' ? '.' : ',';
  const grpTarget = target === 'excel' ? ',' : '.';
  const sections = splitFormatSections(pattern);
  const out = sections.map((section) => {
    let res = '';
    let inQuote = false;
    let i = 0;
    while (i < section.length) {
      const ch = section[i];
      if (ch === '"') {
        inQuote = !inQuote;
        res += ch;
      } else if (!inQuote && ch === '\\' && i + 1 < section.length) {
        res += ch + section[i + 1];
        i += 2;
        continue;
      } else if (!inQuote && (ch === ',' || ch === '.')) {
        if (sep.decimal === ch) res += decTarget;
        else if (sep.grouping === ch) res += grpTarget;
        else res += ch;
      } else {
        res += ch;
      }
      i++;
    }
    return res;
  });
  return out.join(';');
}

/** Wandelt ein Formatmuster in Excel-Schreibweise um (für XLSX-Export). */
export function germanFormatToExcel(pattern: string): string {
  if (isDatePattern(pattern)) {
    return pattern.replace(/JJJJ/g, 'YYYY').replace(/JJ/g, 'YY').replace(/TT/g, 'DD');
  }
  return convertFormatSeparators(pattern, 'excel');
}

/** Wandelt eine Excel-Formatvorlage in ein deutsches Muster um (für XLSX-Import). */
export function excelFormatToGerman(code: string): string {
  if (isDatePattern(code)) {
    return code.replace(/YYYY/g, 'JJJJ').replace(/YY/g, 'JJ').replace(/DD/g, 'TT');
  }
  return convertFormatSeparators(code, 'german');
}

/* ---------------- Literale aus Zelleingaben ---------------- */

export function literalToValue(raw: string | undefined | null): Value {
  if (raw == null) return EMPTY;
  const s = raw;
  if (s === '') return EMPTY;
  if (s.startsWith("'")) return strV(s.slice(1));
  const trimmed = s.trim();
  if (trimmed === '') return strV(s);
  const upper = trimmed.toUpperCase();
  if (upper === 'WAHR' || upper === 'TRUE') return boolV(true);
  if (upper === 'FALSCH' || upper === 'FALSE') return boolV(false);
  if ((ERROR_CODES as string[]).includes(upper)) return errV(upper as ErrorCode);
  if (/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isFinite(n) ? numV(n) : strV(s);
  }
  if (/^[+-]?\d+,\d+$/.test(trimmed)) {
    const n = Number(trimmed.replace(',', '.'));
    return Number.isFinite(n) ? numV(n) : strV(s);
  }
  if (/^[+-]?\d+(,\d+)?%$/.test(trimmed)) {
    const n = Number(trimmed.replace('%', '').replace(',', '.'));
    return Number.isFinite(n) ? numV(n / 100) : strV(s);
  }
  return strV(s);
}

/** Normalisiert eine Benutzereingabe: Datum → Serienzahl, Komma-Dezimal → Punkt. */
export function normalizeInput(raw: string): { raw: string; numFmt?: NumFmt } {
  const trimmed = raw.trim();
  if (trimmed === '') return { raw: '' };
  if (trimmed.startsWith("'")) return { raw };
  const serial = parseDateInput(trimmed);
  if (serial != null) return { raw: String(serial), numFmt: 'date' };
  if (/^[+-]?\d+,\d+$/.test(trimmed)) return { raw: trimmed.replace(',', '.') };
  if (/^[+-]?\d+(,\d+)?%$/.test(trimmed)) {
    const n = Number(trimmed.replace('%', '').replace(',', '.'));
    return { raw: String(n / 100), numFmt: 'percent' };
  }
  return { raw };
}
