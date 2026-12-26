import type { NumFmt } from '../types';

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

export function formatValue(v: Value, numFmt: NumFmt = 'general'): string {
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
