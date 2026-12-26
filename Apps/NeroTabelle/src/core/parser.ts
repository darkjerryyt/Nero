import type { ErrorCode } from './values';

/* Formel-Parser: erzeugt einen AST aus einem Formeltext (ohne führendes "="). */

export type Node =
  | { k: 'num'; v: number }
  | { k: 'str'; v: string }
  | { k: 'bool'; v: boolean }
  | { k: 'ref'; sheet?: string; sheetName?: string; col: number; row: number; absCol: boolean; absRow: boolean }
  | { k: 'range'; sheetName?: string; sheet?: string; c1: number; r1: number; c2: number; r2: number }
  | { k: 'name'; name: string }
  | { k: 'unary'; op: '-' | '+'; arg: Node }
  | { k: 'percent'; arg: Node }
  | { k: 'bin'; op: string; l: Node; r: Node }
  | { k: 'call'; name: string; args: Node[] };

export class FormulaParseError extends Error {
  code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

const REF_RE = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/;

type Tok =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'id'; v: string; quoted?: boolean }
  | { t: 'op'; v: string }
  | { t: 'punc'; v: string }
  | { t: 'eof' };

function isIdentStart(ch: string): boolean {
  return /[\p{L}_$\\]/u.test(ch);
}

function isIdentPart(ch: string): boolean {
  return /[\p{L}\p{N}_$.\p{M}]/u.test(ch);
}

export function tokenize(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '"') {
      let s = '';
      i++;
      let closed = false;
      while (i < n) {
        if (src[i] === '"') {
          if (src[i + 1] === '"') {
            s += '"';
            i += 2;
            continue;
          }
          i++;
          closed = true;
          break;
        }
        s += src[i++];
      }
      if (!closed) throw new FormulaParseError('#WERT!', 'Nicht geschlossene Zeichenkette');
      toks.push({ t: 'str', v: s });
      continue;
    }
    if (ch === "'") {
      let s = '';
      i++;
      let closed = false;
      while (i < n) {
        if (src[i] === "'") {
          if (src[i + 1] === "'") {
            s += "'";
            i += 2;
            continue;
          }
          i++;
          closed = true;
          break;
        }
        s += src[i++];
      }
      if (!closed) throw new FormulaParseError('#WERT!', 'Nicht geschlossener Blattname');
      toks.push({ t: 'id', v: s, quoted: true });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      let j = i;
      while (j < n && /[0-9]/.test(src[j])) j++;
      if (src[j] === '.') {
        j++;
        while (j < n && /[0-9]/.test(src[j])) j++;
      }
      if (src[j] === 'e' || src[j] === 'E') {
        let k = j + 1;
        if (src[k] === '+' || src[k] === '-') k++;
        if (/[0-9]/.test(src[k] ?? '')) {
          while (k < n && /[0-9]/.test(src[k])) k++;
          j = k;
        }
      }
      const text = src.slice(i, j);
      toks.push({ t: 'num', v: Number(text) });
      i = j;
      continue;
    }
    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < n && isIdentPart(src[j])) j++;
      toks.push({ t: 'id', v: src.slice(i, j) });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>') {
      toks.push({ t: 'op', v: two });
      i += 2;
      continue;
    }
    if ('+-*/^&=<>%'.includes(ch)) {
      toks.push({ t: 'op', v: ch });
      i++;
      continue;
    }
    if ('(),;:!'.includes(ch)) {
      toks.push({ t: 'punc', v: ch });
      i++;
      continue;
    }
    throw new FormulaParseError('#WERT!', `Unerwartetes Zeichen: ${ch}`);
  }
  toks.push({ t: 'eof' });
  return toks;
}

class Parser {
  toks: Tok[];
  pos = 0;

  constructor(toks: Tok[]) {
    this.toks = toks;
  }

  peek(): Tok {
    return this.toks[this.pos];
  }

  next(): Tok {
    return this.toks[this.pos++];
  }

  isOp(v: string): boolean {
    const t = this.peek();
    return t.t === 'op' && t.v === v;
  }

  isPunc(v: string): boolean {
    const t = this.peek();
    return t.t === 'punc' && t.v === v;
  }

  expectPunc(v: string): void {
    const t = this.next();
    if (t.t !== 'punc' || t.v !== v) throw new FormulaParseError('#WERT!', `"${v}" erwartet`);
  }

  parse(): Node {
    if (this.peek().t === 'eof') throw new FormulaParseError('#WERT!', 'Leere Formel');
    const node = this.parseComparison();
    if (this.peek().t !== 'eof') throw new FormulaParseError('#WERT!', 'Unerwarteter Rest in der Formel');
    return node;
  }

  parseComparison(): Node {
    let left = this.parseConcat();
    while (this.peek().t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes((this.peek() as { v: string }).v)) {
      const op = this.next() as { v: string };
      const right = this.parseConcat();
      left = { k: 'bin', op: op.v, l: left, r: right };
    }
    return left;
  }

  parseConcat(): Node {
    let left = this.parseAdditive();
    while (this.isOp('&')) {
      this.next();
      const right = this.parseAdditive();
      left = { k: 'bin', op: '&', l: left, r: right };
    }
    return left;
  }

  parseAdditive(): Node {
    let left = this.parseMultiplicative();
    while (this.isOp('+') || this.isOp('-')) {
      const op = (this.next() as { v: string }).v;
      const right = this.parseMultiplicative();
      left = { k: 'bin', op, l: left, r: right };
    }
    return left;
  }

  parseMultiplicative(): Node {
    let left = this.parsePower();
    while (this.isOp('*') || this.isOp('/')) {
      const op = (this.next() as { v: string }).v;
      const right = this.parsePower();
      left = { k: 'bin', op, l: left, r: right };
    }
    return left;
  }

  parsePower(): Node {
    const left = this.parseUnary();
    if (this.isOp('^')) {
      this.next();
      const right = this.parsePower();
      return { k: 'bin', op: '^', l: left, r: right };
    }
    return left;
  }

  parseUnary(): Node {
    if (this.isOp('-') || this.isOp('+')) {
      const op = (this.next() as { v: string }).v as '-' | '+';
      const arg = this.parseUnary();
      return { k: 'unary', op, arg };
    }
    return this.parsePercent();
  }

  parsePercent(): Node {
    let node = this.parsePrimary();
    while (this.isOp('%')) {
      this.next();
      node = { k: 'percent', arg: node };
    }
    return node;
  }

  parseRefToken(): { absCol: boolean; absRow: boolean; col: number; row: number } {
    const t = this.peek();
    if (t.t !== 'id') throw new FormulaParseError('#WERT!', 'Zellbezug erwartet');
    const m = REF_RE.exec(t.v);
    if (!m) throw new FormulaParseError('#WERT!', `Ungültiger Zellbezug: ${t.v}`);
    this.next();
    // Spalte/Zeile umrechnen (ohne Import aus address.ts, um Zyklen zu vermeiden)
    let col = 0;
    for (const ch of m[2].toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
    col -= 1;
    const row = Number(m[4]) - 1;
    if (col < 0 || col >= 16384 || row < 0 || row >= 1048576) {
      throw new FormulaParseError('#BEZUG!', 'Zellbezug außerhalb des Blatts');
    }
    return { absCol: m[1] === '$', absRow: m[3] === '$', col, row };
  }

  parsePrimary(): Node {
    const t = this.peek();
    if (t.t === 'num') {
      this.next();
      return { k: 'num', v: t.v };
    }
    if (t.t === 'str') {
      this.next();
      // '"Name"!A1' ist kein gültiger Blattbezug (Blattnamen stehen in einfachen Anführungszeichen)
      return { k: 'str', v: t.v };
    }
    if (t.t === 'punc' && t.v === '(') {
      this.next();
      const node = this.parseComparison();
      this.expectPunc(')');
      return node;
    }
    if (t.t === 'id') {
      this.next();
      // Blattbezug: Blatt!A1 oder 'Blatt'!A1:B5
      if (this.isPunc('!')) {
        this.next();
        const sheetName = t.v;
        const a = this.parseRefToken();
        if (this.isPunc(':')) {
          this.next();
          const b = this.parseRefToken();
          return {
            k: 'range',
            sheetName,
            c1: Math.min(a.col, b.col),
            r1: Math.min(a.row, b.row),
            c2: Math.max(a.col, b.col),
            r2: Math.max(a.row, b.row),
          };
        }
        return { k: 'ref', sheetName, ...a };
      }
      // Funktionsaufruf
      if (this.isPunc('(')) {
        this.next();
        const args: Node[] = [];
        if (!this.isPunc(')')) {
          for (;;) {
            if (this.isPunc(',') || this.isPunc(';')) {
              // leeres Argument
              args.push({ k: 'name', name: '' });
            } else {
              args.push(this.parseComparison());
            }
            if (this.isPunc(',') || this.isPunc(';')) {
              this.next();
              if (this.isPunc(')')) break;
              continue;
            }
            break;
          }
        }
        this.expectPunc(')');
        return { k: 'call', name: t.v.toUpperCase(), args };
      }
      const upper = t.v.toUpperCase();
      if (!t.quoted && (upper === 'WAHR' || upper === 'TRUE')) return { k: 'bool', v: true };
      if (!t.quoted && (upper === 'FALSCH' || upper === 'FALSE')) return { k: 'bool', v: false };
      if (!t.quoted) {
        const m = REF_RE.exec(t.v);
        if (m) {
          // Zellbezug oder Bereich
          let col = 0;
          for (const ch of m[2].toUpperCase()) col = col * 26 + (ch.charCodeAt(0) - 64);
          col -= 1;
          const row = Number(m[4]) - 1;
          if (col < 0 || col >= 16384 || row < 0 || row >= 1048576) {
            throw new FormulaParseError('#BEZUG!', 'Zellbezug außerhalb des Blatts');
          }
          const a = { absCol: m[1] === '$', absRow: m[3] === '$', col, row };
          if (this.isPunc(':')) {
            this.next();
            const b = this.parseRefToken();
            return {
              k: 'range',
              c1: Math.min(a.col, b.col),
              r1: Math.min(a.row, b.row),
              c2: Math.max(a.col, b.col),
              r2: Math.max(a.row, b.row),
            };
          }
          return { k: 'ref', ...a };
        }
        // Doppelter Doppelpunkt oder einzelner Doppelpunkt ist ungültig
      }
      return { k: 'name', name: t.v };
    }
    throw new FormulaParseError('#WERT!', 'Unerwartetes Formelende');
  }
}

const parseCache = new Map<string, Node | FormulaParseError>();

export function parseFormula(src: string): Node {
  const cached = parseCache.get(src);
  if (cached) {
    if (cached instanceof FormulaParseError) throw cached;
    return cached;
  }
  try {
    const ast = new Parser(tokenize(src)).parse();
    if (parseCache.size > 5000) parseCache.clear();
    parseCache.set(src, ast);
    return ast;
  } catch (e) {
    const err =
      e instanceof FormulaParseError ? e : new FormulaParseError('#WERT!', e instanceof Error ? e.message : 'Formelfehler');
    if (parseCache.size > 5000) parseCache.clear();
    parseCache.set(src, err);
    throw err;
  }
}
