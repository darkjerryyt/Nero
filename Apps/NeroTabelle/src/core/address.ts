/* Zell- und Bereichsadressen (A1-Schreibweise). */

export const MAX_COLS = 16384;
export const MAX_ROWS = 1048576;

export function colToLetters(col: number): string {
  let n = col + 1;
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function lettersToCol(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    const code = ch.charCodeAt(0);
    if (code < 65 || code > 90) return -1;
    n = n * 26 + (code - 64);
  }
  return n - 1;
}

export function cellRef(col: number, row: number): string {
  return `${colToLetters(col)}${row + 1}`;
}

export function colRowFromRef(ref: string): { col: number; row: number } | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(ref.trim());
  if (!m) return null;
  const col = lettersToCol(m[1]);
  const row = Number(m[2]) - 1;
  if (col < 0 || col >= MAX_COLS || row < 0 || row >= MAX_ROWS) return null;
  return { col, row };
}

export interface RefParts {
  sheet?: string;
  col: number;
  row: number;
  absCol: boolean;
  absRow: boolean;
}

const REF_RE = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/;

export function parseRef(text: string): RefParts | null {
  const raw = text.trim();
  let sheet: string | undefined;
  let rest = raw;
  const bang = raw.lastIndexOf('!');
  if (bang >= 0) {
    sheet = raw.slice(0, bang).trim();
    if (sheet.startsWith("'") && sheet.endsWith("'") && sheet.length >= 2) {
      sheet = sheet.slice(1, -1).replace(/''/g, "'");
    }
    rest = raw.slice(bang + 1);
  }
  const m = REF_RE.exec(rest);
  if (!m) return null;
  const col = lettersToCol(m[2]);
  const row = Number(m[4]) - 1;
  if (col < 0 || col >= MAX_COLS || row < 0 || row >= MAX_ROWS) return null;
  return { sheet, col, row, absCol: m[1] === '$', absRow: m[3] === '$' };
}

export function refText(col: number, row: number, absCol = false, absRow = false): string {
  return `${absCol ? '$' : ''}${colToLetters(col)}${absRow ? '$' : ''}${row + 1}`;
}

export interface RangeBounds {
  sheet?: string;
  c1: number;
  r1: number;
  c2: number;
  r2: number;
}

export function parseRangeBounds(text: string): RangeBounds | null {
  const raw = (text || '').trim();
  if (!raw) return null;
  const parts = raw.split(':');
  const a = parseRef(parts[0]);
  if (!a) return null;
  let b = a;
  if (parts.length > 1) {
    const bText = parts[1];
    // Bereich wie A1:B5 oder Blatt!A1:B5 – Blattangabe nur links erlaubt
    if (bText.includes('!')) return null;
    const parsed = parseRef(bText);
    if (!parsed) return null;
    b = parsed;
  } else if (parts.length > 2) {
    return null;
  }
  return {
    sheet: a.sheet,
    c1: Math.min(a.col, b.col),
    r1: Math.min(a.row, b.row),
    c2: Math.max(a.col, b.col),
    r2: Math.max(a.row, b.row),
  };
}

export function boundsContains(b: { c1: number; r1: number; c2: number; r2: number }, col: number, row: number): boolean {
  return col >= b.c1 && col <= b.c2 && row >= b.r1 && row <= b.r2;
}

export function rangeText(c1: number, r1: number, c2: number, r2: number): string {
  const cc1 = Math.min(c1, c2);
  const cc2 = Math.max(c1, c2);
  const rr1 = Math.min(r1, r2);
  const rr2 = Math.max(r1, r2);
  if (cc1 === cc2 && rr1 === rr2) return cellRef(cc1, rr1);
  return `${cellRef(cc1, rr1)}:${cellRef(cc2, rr2)}`;
}
