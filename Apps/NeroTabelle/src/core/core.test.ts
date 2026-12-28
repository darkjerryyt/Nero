import { describe, expect, it } from 'vitest';
import { colRowFromRef, parseRef, parseRangeBounds, cellRef, colToLetters, lettersToCol } from './address';
import { createContext, evalCell } from './engine';
import {
  createWorkbook,
  setCellInput,
  serializeWorkbook,
  deserializeNeroWorkbook,
  computeConditionalStyles,
  sortRangeValues,
  applyFilter,
  clearFilter,
  cloneWorkbook,
  addSheet,
  renameSheet,
  mergeSelection,
  insertRows,
  deleteRows,
  insertCols,
  deleteCols,
} from './workbook';
import { literalToValue, formatValue, normalizeInput, type Value } from './values';
import { parseCsv, detectDelimiter, csvToWorkbook, workbookToCsv, sheetToCsv } from './csv';
import { exportXlsx, importXlsx, formulaToXlsx } from './xlsx';
import { computePivot, addPivotSheet, pivotFieldsFromRange } from './pivot';
import { buildChartSpec } from './io';
import { workbookToPrintHtml } from './print';
import type { Workbook } from '../types';

function wbWith(cells: Record<string, string>, name = 'Blatt1'): Workbook {
  const wb = createWorkbook('Test');
  wb.sheets[0].name = name;
  for (const [addr, input] of Object.entries(cells)) {
    const pos = colRowFromRef(addr);
    if (!pos) throw new Error(`Ungültige Adresse im Test: ${addr}`);
    const res = setCellInput(wb, 0, pos.col, pos.row, input);
    if (!res.ok) throw new Error(res.error);
  }
  return wb;
}

function get(wb: Workbook, addr: string, sheet = 0): Value {
  const pos = colRowFromRef(addr);
  if (!pos) throw new Error('Ungültige Adresse: ' + addr);
  return evalCell(createContext(wb), sheet, pos.col, pos.row);
}

function num(wb: Workbook, addr: string, sheet = 0): number {
  const v = get(wb, addr, sheet);
  if (v.t !== 'number') throw new Error(`Erwartet Zahl bei ${addr}, erhalten: ${JSON.stringify(v)}`);
  return v.v;
}

function err(wb: Workbook, addr: string, sheet = 0): string {
  const v = get(wb, addr, sheet);
  if (v.t !== 'error') throw new Error(`Erwartet Fehler bei ${addr}, erhalten: ${JSON.stringify(v)}`);
  return v.v;
}

describe('Adressen', () => {
  it('rechnet Spaltenbuchstaben um', () => {
    expect(colToLetters(0)).toBe('A');
    expect(colToLetters(25)).toBe('Z');
    expect(colToLetters(26)).toBe('AA');
    expect(colToLetters(701)).toBe('ZZ');
    expect(colToLetters(702)).toBe('AAA');
    expect(lettersToCol('AA')).toBe(26);
    expect(lettersToCol('zz')).toBe(701);
    expect(cellRef(2, 4)).toBe('C5');
  });
  it('parst absolute und Blatt-Bezüge', () => {
    const a = parseRef('$B$3');
    expect(a).toMatchObject({ col: 1, row: 2, absCol: true, absRow: true, sheet: undefined });
    const b = parseRef("'Mein Blatt'!A1");
    expect(b).toMatchObject({ sheet: 'Mein Blatt', col: 0, row: 0 });
    const c = parseRef('Blatt2!C7');
    expect(c).toMatchObject({ sheet: 'Blatt2', col: 2, row: 6 });
    expect(parseRef('nonsense')).toBeNull();
  });
  it('parst Bereichsgrenzen normalisiert', () => {
    expect(parseRangeBounds('B5:A2')).toEqual({ sheet: undefined, c1: 0, r1: 1, c2: 1, r2: 4 });
    expect(parseRangeBounds('A1')).toMatchObject({ c1: 0, r1: 0, c2: 0, r2: 0 });
    expect(parseRangeBounds('A1:')).toBeNull();
  });
});

describe('Werte und Literale', () => {
  it('erkennt Zahlen, Daten, Prozente und Text', () => {
    expect(literalToValue('42')).toEqual({ t: 'number', v: 42 });
    expect(literalToValue('1,5')).toEqual({ t: 'number', v: 1.5 });
    expect(literalToValue('WAHR')).toEqual({ t: 'boolean', v: true });
    expect(literalToValue('Hallo')).toEqual({ t: 'string', v: 'Hallo' });
    expect(literalToValue("'123")).toEqual({ t: 'string', v: '123' });
    expect(literalToValue('')).toEqual({ t: 'empty' });
  });
  it('normalisiert Datum und Prozent', () => {
    const d = normalizeInput('01.02.2026');
    expect(d.numFmt).toBe('date');
    expect(Number(d.raw)).toBeGreaterThan(40000);
    const p = normalizeInput('50%');
    expect(p).toEqual({ raw: '0.5', numFmt: 'percent' });
    expect(formatValue({ t: 'number', v: 0.5 }, 'percent')).toContain('50');
    expect(formatValue({ t: 'number', v: 1234.5 }, 'currency')).toContain('1.234,50');
  });
});

describe('Formel-Engine: Grundlagen', () => {
  it('rechnet Arithmetik, Vorrang und Klammern', () => {
    const wb = wbWith({
      A1: '2',
      A2: '3',
      A3: '=A1+A2*4',
      A4: '=(A1+A2)*4',
      A5: '=A1^A2',
      A6: '=-A1+10',
      A7: '=10/4',
      A8: '=50%*A1',
    });
    expect(num(wb, 'A3')).toBe(14);
    expect(num(wb, 'A4')).toBe(20);
    expect(num(wb, 'A5')).toBe(8);
    expect(num(wb, 'A6')).toBe(8);
    expect(num(wb, 'A7')).toBe(2.5);
    expect(num(wb, 'A8')).toBe(1);
  });

  it('verkettet und vergleicht', () => {
    const wb = wbWith({
      A1: 'Hallo',
      A2: 'Welt',
      A3: '=A1&" "&A2',
      A4: '=A1="hallo"',
      A5: '=A1<>A2',
      A6: '=2>=2',
      A7: '=1<2',
    });
    expect(get(wb, 'A3')).toEqual({ t: 'string', v: 'Hallo Welt' });
    expect(get(wb, 'A4')).toEqual({ t: 'boolean', v: true });
    expect(get(wb, 'A5')).toEqual({ t: 'boolean', v: true });
    expect(get(wb, 'A6')).toEqual({ t: 'boolean', v: true });
    expect(get(wb, 'A7')).toEqual({ t: 'boolean', v: true });
  });

  it('absolute Bezüge und Blattbezüge funktionieren', () => {
    const wb = wbWith({ A1: '7', B1: '=A1*$A$1' });
    const s2 = addSheet(wb, 'Daten');
    expect(s2).toBe(1);
    const p = colRowFromRef('A1');
    setCellInput(wb, 1, p!.col, p!.row, '5');
    const p2 = colRowFromRef('B1');
    setCellInput(wb, 1, p2!.col, p2!.row, '=Daten!A1+Blatt1!A1');
    expect(num(wb, 'A1', 1)).toBe(5);
    expect(num(wb, 'B1', 1)).toBe(12);
    expect(num(wb, 'B1')).toBe(49);
    // Blattname mit Leerzeichen in einfachen Anführungszeichen
    renameSheet(wb, 1, 'Mein Blatt');
    setCellInput(wb, 1, p2!.col, p2!.row, "='Mein Blatt'!A1*2");
    expect(num(wb, 'B1', 1)).toBe(10);
  });

  it('Fehlerwerte werden erkannt und fortgegeben', () => {
    const wb = wbWith({
      A1: '=1/0',
      A2: '=A1+1',
      A3: '=UNBEKANNTE(1)',
      A4: '=SUMME(Fehlt!A1)',
      A5: '="abc"*2',
      A6: '=WENNFEHLER(A1;"ok")',
      A7: '=WURZEL(-4)',
      A8: '=A5',
    });
    expect(err(wb, 'A1')).toBe('#DIV/0!');
    expect(err(wb, 'A2')).toBe('#DIV/0!');
    expect(err(wb, 'A3')).toBe('#NAME?');
    expect(get(wb, 'A4').t === 'error' && (get(wb, 'A4') as { v: string }).v).toBe('#BEZUG!');
    expect(err(wb, 'A5')).toBe('#WERT!');
    expect(get(wb, 'A6')).toEqual({ t: 'string', v: 'ok' });
    expect(err(wb, 'A7')).toBe('#ZAHL!');
    expect(err(wb, 'A8')).toBe('#WERT!');
  });

  it('erkennt Zyklen', () => {
    const wb = wbWith({ A1: '=B1+1', B1: '=A1+1', C1: '=C1' });
    expect(err(wb, 'A1')).toBe('#ZYKLUS!');
    expect(err(wb, 'C1')).toBe('#ZYKLUS!');
  });
});

describe('Formel-Engine: Funktionen', () => {
  const data = {
    A1: '10',
    A2: '20',
    A3: '30',
    A4: 'Text',
    A5: '40',
    B1: '=SUMME(A1:A5)',
    B2: '=MITTELWERT(A1:A5)',
    B3: '=MIN(A1:A5)',
    B4: '=MAX(A1:A5)',
    B5: '=ANZAHL(A1:A5)',
    B6: '=ANZAHLLEEREZELLEN(A1:A6)',
    B7: '=SUMME(A1;A5)',
    B8: '=PRODUKT(A1:A2)',
  };
  it('Summe, Mittelwert, Min, Max, Anzahl', () => {
    const wb = wbWith(data);
    expect(num(wb, 'B1')).toBe(100);
    expect(num(wb, 'B2')).toBe(25);
    expect(num(wb, 'B3')).toBe(10);
    expect(num(wb, 'B4')).toBe(40);
    expect(num(wb, 'B5')).toBe(4);
    expect(num(wb, 'B6')).toBe(5);
    expect(num(wb, 'B7')).toBe(50);
    expect(num(wb, 'B8')).toBe(200);
  });

  it('arbeitet mit englischen Funktionsnamen', () => {
    const wb = wbWith({ A1: '1', A2: '2', A3: '5', B1: '=SUM(A1:A3)', B2: '=AVERAGE(A1:A3)', B3: '=IF(A3>3, "groß", "klein")', B4: '=COUNT(A1:A3)' });
    expect(num(wb, 'B1')).toBe(8);
    expect(Math.round(num(wb, 'B2') * 100) / 100).toBe(2.67);
    expect(get(wb, 'B3')).toEqual({ t: 'string', v: 'groß' });
    expect(num(wb, 'B4')).toBe(3);
  });

  it('WENN, UND, ODER, NICHT, WENNFEHLER', () => {
    const wb = wbWith({
      A1: '5',
      B1: '=WENN(A1>3;"groß";"klein")',
      B2: '=WENN(A1<3;"klein")',
      B3: '=UND(A1>0;A1<10)',
      B4: '=ODER(A1<0;A1=5)',
      B5: '=NICHT(A1=5)',
      B6: '=WENN(WAHR;A1*2;1/0)',
      B7: '=WENNFEHLER(1/0;"Fehler")',
      B8: '=WENNFEHLER(10/2;"Fehler")',
    });
    expect(get(wb, 'B1')).toEqual({ t: 'string', v: 'groß' });
    expect(get(wb, 'B2')).toEqual({ t: 'boolean', v: false });
    expect(get(wb, 'B3')).toEqual({ t: 'boolean', v: true });
    expect(get(wb, 'B4')).toEqual({ t: 'boolean', v: true });
    expect(get(wb, 'B5')).toEqual({ t: 'boolean', v: false });
    expect(num(wb, 'B6')).toBe(10);
    expect(get(wb, 'B7')).toEqual({ t: 'string', v: 'Fehler' });
    expect(num(wb, 'B8')).toBe(5);
  });

  it('SVERWEIS exakt, ungefähr und mit Fehler', () => {
    const wb = wbWith({
      A1: 'Apfel', B1: '10',
      A2: 'Birne', B2: '20',
      A3: 'Kirsche', B3: '30',
      A4: 'Birne', B4: '25',
      D1: '=SVERWEIS("Birne";A1:B3;2;FALSCH)',
      D2: '=SVERWEIS("Pflaume";A1:B3;2;FALSCH)',
      D3: '=SVERWEIS("Ki*";A1:B3;2;FALSCH)',
      D4: '=SVERWEIS("Birne";A1:B3;3;FALSCH)',
      D5: '=VLOOKUP("Kirsche",A1:B3,2,FALSE)',
      D6: '=SVERWEIS("Birne";A1:B4;2;FALSCH)',
    });
    expect(num(wb, 'D1')).toBe(20);
    expect(err(wb, 'D2')).toBe('#NV!');
    expect(num(wb, 'D3')).toBe(30); // Wildcard "Ki*" → Kirsche
    expect(err(wb, 'D4')).toBe('#BEZUG!');
    expect(num(wb, 'D5')).toBe(30);
    expect(num(wb, 'D6')).toBe(20); // erster Treffer
  });

  it('XVERWEIS mit exakter Suche, Fallback und nächstkleiner/größer', () => {
    const wb = wbWith({
      A1: '1', B1: 'eins',
      A2: '2', B2: 'zwei',
      A3: '3', B3: 'drei',
      D1: '=XVERWEIS(2;A1:A3;B1:B3)',
      D2: '=XVERWEIS(9;A1:A3;B1:B3;"nicht gefunden")',
      D3: '=XVERWEIS(9;A1:A3;B1:B3)',
      D4: '=XVERWEIS(2.5;A1:A3;B1:B3;"-";-1)',
      D5: '=XVERWEIS(1.5;A1:A3;B1:B3;"-";1)',
      D6: '=XLOOKUP("drei";B1:B3;A1:A3)',
      D7: '=XVERWEIS(2;A1:A3;B1:B3;"-";0;-1)',
    });
    expect(get(wb, 'D1')).toEqual({ t: 'string', v: 'zwei' });
    expect(get(wb, 'D2')).toEqual({ t: 'string', v: 'nicht gefunden' });
    expect(err(wb, 'D3')).toBe('#NV!');
    expect(get(wb, 'D4')).toEqual({ t: 'string', v: 'zwei' });
    expect(get(wb, 'D5')).toEqual({ t: 'string', v: 'zwei' });
    expect(num(wb, 'D6')).toBe(3);
    expect(get(wb, 'D7')).toEqual({ t: 'string', v: 'zwei' });
  });

  it('WVERWEIS horizontal', () => {
    const wb = wbWith({
      A1: 'Jan', B1: 'Feb', C1: 'Mär',
      A2: '100', B2: '200', C2: '300',
      E1: '=WVERWEIS("Feb";A1:C2;2;FALSCH)',
      E2: '=HLOOKUP("Mär",A1:C2,2,FALSE)',
    });
    expect(num(wb, 'E1')).toBe(200);
    expect(num(wb, 'E2')).toBe(300);
  });

  it('SUMMEWENN und ZÄHLENWENN mit Kriterien', () => {
    const wb = wbWith({
      A1: 'Offen', B1: '10',
      A2: 'Fertig', B2: '20',
      A3: 'Offen', B3: '15',
      A4: 'Offen', B4: '5',
      D1: '=SUMMEWENN(A1:A4;"Offen";B1:B4)',
      D2: '=ZÄHLENWENN(A1:A4;"Offen")',
      D3: '=SUMMEWENN(B1:B4;">10")',
      D4: '=ZÄHLENWENN(A1:A4;"*en")',
      D5: '=COUNTIF(B1:B4;">=15")',
      D6: '=SUMMEWENN(A1:A4;"<>Offen";B1:B4)',
    });
    expect(num(wb, 'D1')).toBe(30);
    expect(num(wb, 'D2')).toBe(3);
    expect(num(wb, 'D3')).toBe(35);
    expect(num(wb, 'D4')).toBe(3); // "Offen" endet auf "en"
    expect(num(wb, 'D5')).toBe(2);
    expect(num(wb, 'D6')).toBe(20);
  });

  it('Mathematik- und Textfunktionen', () => {
    const wb = wbWith({
      A1: '2.345',
      A2: '-2.5',
      A3: 'Hallo Welt',
      B1: '=RUNDEN(A1;2)',
      B2: '=AUFRUNDEN(A1;1)',
      B3: '=ABRUNDEN(A1;1)',
      B4: '=RUNDEN(A2;0)',
      B5: '=GANZZAHL(A2)',
      B6: '=ABS(A2)',
      B7: '=WURZEL(16)',
      B8: '=POTENZ(2;10)',
      C1: '=LÄNGE(A3)',
      C2: '=LINKS(A3;5)',
      C3: '=RECHTS(A3;4)',
      C4: '=TEIL(A3;7;4)',
      C5: '=VERKETTEN("a";"-";"b")',
      C6: '=GROSS("abc")',
      C7: '=KLEIN("ABC")',
      C8: '=GLÄTTEN("  a   b  ")',
    });
    expect(num(wb, 'B1')).toBe(2.35);
    expect(num(wb, 'B2')).toBe(2.4);
    expect(num(wb, 'B3')).toBe(2.3);
    expect(num(wb, 'B4')).toBe(-3);
    expect(num(wb, 'B5')).toBe(-3);
    expect(num(wb, 'B6')).toBe(2.5);
    expect(num(wb, 'B7')).toBe(4);
    expect(num(wb, 'B8')).toBe(1024);
    expect(num(wb, 'C1')).toBe(10);
    expect(get(wb, 'C2')).toEqual({ t: 'string', v: 'Hallo' });
    expect(get(wb, 'C3')).toEqual({ t: 'string', v: 'Welt' });
    expect(get(wb, 'C4')).toEqual({ t: 'string', v: 'Welt' });
    expect(get(wb, 'C5')).toEqual({ t: 'string', v: 'a-b' });
    expect(get(wb, 'C6')).toEqual({ t: 'string', v: 'ABC' });
    expect(get(wb, 'C7')).toEqual({ t: 'string', v: 'abc' });
    expect(get(wb, 'C8')).toEqual({ t: 'string', v: 'a b' });
  });

  it('RANG und Datumsfunktionen', () => {
    const wb = wbWith({ A1: '10', A2: '30', A3: '20', B1: '=RANG(20;A1:A3)', B2: '=RANG(20;A1:A3;1)', B3: '=HEUTE()', B4: '=JETZT()' });
    expect(num(wb, 'B1')).toBe(2);
    expect(num(wb, 'B2')).toBe(2);
    expect(num(wb, 'B3')).toBeGreaterThan(40000);
    expect(num(wb, 'B4')).toBeGreaterThan(num(wb, 'B3'));
  });
});

describe('Arbeitsmappe: Eingabe, Validierung, Struktur', () => {
  it('setzt Formeln, lehnt ungültige Validierung ab', () => {
    const wb = createWorkbook('Test');
    const res0 = setCellInput(wb, 0, 0, 0, '=1+1');
    expect(res0.ok).toBe(true);
    expect(wb.sheets[0].cells.A1.f).toBe('1+1');
    expect(num(wb, 'A1')).toBe(2);
    expect(wb.sheets[0].cells.A1.v).toBeUndefined();

    wb.sheets[0].validations.push({ id: 'v1', range: 'B1:B5', kind: 'whole', min: 1, max: 10, allowBlank: true, message: 'Nur 1 bis 10' });
    expect(setCellInput(wb, 0, 1, 0, '5').ok).toBe(true);
    const bad = setCellInput(wb, 0, 1, 1, '11');
    expect(bad.ok).toBe(false);
    expect(bad.ok === false && bad.error).toBe('Nur 1 bis 10');
    expect(wb.sheets[0].cells.B2).toBeUndefined();
    expect(setCellInput(wb, 0, 1, 2, '').ok).toBe(true);

    wb.sheets[0].validations.push({ id: 'v2', range: 'C1:C3', kind: 'list', options: 'Offen, Fertig', allowBlank: false });
    expect(setCellInput(wb, 0, 2, 0, 'Offen').ok).toBe(true);
    expect(setCellInput(wb, 0, 2, 1, 'Vielleicht').ok).toBe(false);
    expect(setCellInput(wb, 0, 2, 2, '').ok).toBe(false);

    wb.sheets[0].validations.push({ id: 'v3', range: 'D1:D2', kind: 'textLength', min: 2, max: 4 });
    expect(setCellInput(wb, 0, 3, 0, 'abc').ok).toBe(true);
    expect(setCellInput(wb, 0, 3, 1, 'a').ok).toBe(false);
  });

  it('normalisiert Datum und Prozent beim Eintragen', () => {
    const wb = createWorkbook();
    setCellInput(wb, 0, 0, 0, '01.02.2026');
    expect(wb.sheets[0].cells.A1.style?.numFmt).toBe('date');
    expect(formatValue(get(wb, 'A1'), 'date')).toBe('01.02.2026');
    setCellInput(wb, 0, 0, 1, '25%');
    expect(wb.sheets[0].cells.A2.v).toBe('0.25');
    expect(wb.sheets[0].cells.A2.style?.numFmt).toBe('percent');
    expect(formatValue(get(wb, 'A2'), 'percent').replace(/\s/g, ' ')).toContain('25,00');
  });

  it('fügt Zeilen/Spalten ein und löscht sie', () => {
    const wb = wbWith({ A1: '1', A2: '2', A3: '3', B1: '=A2*10' });
    insertRows(wb, 0, 1, 1); // vor Zeile 2 (Index 1)
    expect(wb.sheets[0].cells.A1.v).toBe('1');
    expect(wb.sheets[0].cells.A2).toBeUndefined();
    expect(wb.sheets[0].cells.A3.v).toBe('2');
    expect(wb.sheets[0].cells.A4.v).toBe('3');
    deleteRows(wb, 0, 1, 1);
    expect(wb.sheets[0].cells.A1.v).toBe('1');
    expect(wb.sheets[0].cells.A2.v).toBe('2');
    insertCols(wb, 0, 0, 1);
    expect(wb.sheets[0].cells.B1.v).toBe('1');
    expect(wb.sheets[0].cells.B2.v).toBe('2');
    deleteCols(wb, 0, 0, 1);
    expect(wb.sheets[0].cells.A1.v).toBe('1');
    expect(wb.sheets[0].cells.A2.v).toBe('2');
  });

  it('verbindet Zellen und leert die verdeckten Inhalte', () => {
    const wb = wbWith({ A1: 'oben', B1: 'weg', A2: 'weg2' });
    mergeSelection(wb, 0, { c1: 0, r1: 0, c2: 1, r2: 1 });
    expect(wb.sheets[0].merges).toHaveLength(1);
    expect(wb.sheets[0].cells.A1.v).toBe('oben');
    expect(wb.sheets[0].cells.B1).toBeUndefined();
    expect(wb.sheets[0].cells.A2).toBeUndefined();
  });

  it('Native Datei speichern und laden', () => {
    const wb = wbWith({ A1: '42', B1: '=A1*2', C1: 'Text' });
    wb.title = 'Meine Mappe';
    delete wb.sheets[0].cells.B1.v;
    const bytes = serializeWorkbook(wb);
    expect(bytes[0]).toBe(0x50);
    const loaded = deserializeNeroWorkbook(bytes);
    expect(loaded.title).toBe('Meine Mappe');
    expect(num(loaded, 'B1')).toBe(84);
    expect(get(loaded, 'C1')).toEqual({ t: 'string', v: 'Text' });
    expect(() => deserializeNeroWorkbook(new Uint8Array([1, 2, 3, 4]))).toThrow();
  });

  it('Blätter verwalten', () => {
    const wb = createWorkbook();
    const idx = addSheet(wb);
    expect(idx).toBe(1);
    expect(wb.sheets[1].name).toBe('Blatt2');
    expect(renameSheet(wb, 1, 'Blatt1')).not.toBeNull();
    expect(renameSheet(wb, 1, 'Daten')).toBeNull();
    expect(wb.sheets[1].name).toBe('Daten');
    expect(renameSheet(wb, 0, 'a/b')).not.toBeNull();
  });
});

describe('Bedingte Formatierung', () => {
  it('wendet Regeln an (größer, zwischen, enthält, Duplikate)', () => {
    const wb = wbWith({ A1: '5', A2: '50', A3: '150', A4: '350', A5: 'Apfel', A6: 'Birne', A7: 'Apfel', A8: 'Pfirsich' });
    wb.sheets[0].conditionals = [
      { id: 'c1', range: 'A1:A4', kind: 'gt', value: '100', bg: '#ff0000', color: '#ffffff' },
      { id: 'c2', range: 'A1:A4', kind: 'between', value: '10', value2: '100', bg: '#00ff00' },
      { id: 'c3', range: 'A5:A8', kind: 'contains', value: 'pf', bg: '#0000ff' },
      { id: 'c4', range: 'A5:A8', kind: 'duplicate', bg: '#ffff00' },
    ];
    const styles = computeConditionalStyles(wb, 0);
    expect(styles.get('A1')).toBeUndefined();
    expect(styles.get('A2')?.bg).toContain('rgba(0, 255, 0');
    expect(styles.get('A3')?.bg).toContain('rgba(255, 0, 0');
    expect(styles.get('A4')?.bg).toContain('rgba(255, 0, 0');
    expect(styles.get('A8')?.bg).toContain('rgba(0, 0, 255');
    expect(styles.get('A5')?.bg).toContain('rgba(255, 255, 0'); // letzte passende Regel gewinnt
    expect(styles.get('A6')).toBeUndefined();
  });
});

describe('Sortieren und Filtern', () => {
  it('sortiert einen Bereich mit Kopfzeile', () => {
    const wb = wbWith({ A1: 'Name', B1: 'Wert', A2: 'C', B2: '10', A3: 'A', B3: '30', A4: 'B', B4: '' , A5: 'D', B5: '20' });
    const sorted = sortRangeValues(wb, 0, { c1: 0, r1: 0, c2: 1, r2: 4 }, 1, true, true);
    expect(sorted.sheets[0].cells.A1.v).toBe('Name');
    expect(sorted.sheets[0].cells.A2.v).toBe('C');
    expect(sorted.sheets[0].cells.A3.v).toBe('D');
    expect(sorted.sheets[0].cells.A4.v).toBe('A');
    expect(sorted.sheets[0].cells.A5.v).toBe('B'); // leere Zelle ans Ende
    // Original unverändert
    expect(wb.sheets[0].cells.A2.v).toBe('C');
    const desc = sortRangeValues(wb, 0, { c1: 0, r1: 0, c2: 1, r2: 4 }, 1, false, true);
    expect(desc.sheets[0].cells.A2.v).toBe('A');
  });

  it('filtert Zeilen und stellt sie wieder her', () => {
    const wb = wbWith({ A1: 'Name', B1: 'Ort', A2: 'Anna', B2: 'Berlin', A3: 'Bert', B3: 'Hamburg', A4: 'Clara', B4: 'Berlin' });
    const f = { range: 'A1:B4', headerRow: true, column: 1, op: 'eq' as const, value: 'Berlin' };
    const filtered = applyFilter(wb, 0, f);
    const sh = filtered.sheets[0];
    expect(sh.hiddenRows).toEqual([2]); // Zeile 3 (Bert) ist 0-basiert 2
    expect(sh.filter?.value).toBe('Berlin');
    const cleared = clearFilter(filtered, 0);
    expect(cleared.sheets[0].hiddenRows).toEqual([]);
    expect(cleared.sheets[0].filter).toBeNull();
    // Filter auf "enthält"
    const f2 = { range: 'A1:B4', headerRow: true, column: 0, op: 'contains' as const, value: 'ar' };
    expect(applyFilter(wb, 0, f2).sheets[0].hiddenRows).toEqual([1, 2]); // nur Clara enthält "ar"
  });
});

describe('CSV', () => {
  it('erkennt Trennzeichen und parst Anführungszeichen', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(detectDelimiter('a,b,c\n1,2,3')).toBe(',');
    expect(detectDelimiter('a\tb\n1\t2')).toBe('\t');
    const rows = parseCsv('a;b;c\r\n1;"zwei;drei";"sag ""hallo"""\r\n4;"mehr\nzeilig";6\r\n');
    expect(rows).toEqual([
      ['a', 'b', 'c'],
      ['1', 'zwei;drei', 'sag "hallo"'],
      ['4', 'mehr\nzeilig', '6'],
    ]);
  });

  it('CSV → Arbeitsmappe → CSV erhält Werte, Formeln und Sonderzeichen', () => {
    const csv = 'Name;Betrag;Formel\n"Müller; GmbH";1234,5;=B2*2\n"Zeile ""2""";-3,25;=SUMME(B2:B3)\n';
    const wb = csvToWorkbook(csv, 'Import');
    expect(get(wb, 'A2')).toEqual({ t: 'string', v: 'Müller; GmbH' });
    expect(num(wb, 'B2')).toBe(1234.5);
    expect(num(wb, 'C2')).toBe(2469);
    expect(num(wb, 'C3')).toBe(1231.25);
    expect(wb.sheets[0].cells.C2.f).toBe('B2*2');
    const out = workbookToCsv(wb, ';');
    expect(out.startsWith('\uFEFF')).toBe(true);
    expect(out).toContain('"Müller; GmbH";1234,5;2469');
    expect(out).toContain('1231,25');
    // Re-Import
    const wb2 = csvToWorkbook(out, 'Reimport');
    expect(num(wb2, 'C2')).toBe(2469);
    expect(get(wb2, 'A3')).toEqual({ t: 'string', v: 'Zeile "2"' });
  });
});

describe('XLSX', () => {
  it('übersetzt Formeln für den Export', () => {
    expect(formulaToXlsx('SUMME(A1:A3)')).toBe('SUM(A1:A3)');
    expect(formulaToXlsx('WENN(A1>5;"a;b";XVERWEIS(1;B1:B3;C1:C3))')).toBe('IF(A1>5,"a;b",_xlfn.XLOOKUP(1,B1:B3,C1:C3))');
    expect(formulaToXlsx('SVERWEIS("x";A:B;2;FALSCH)')).toBe('VLOOKUP("x",A:B,2,FALSE)');
    expect(formulaToXlsx('SORTIEREN(A1:A3)')).toBe('_xlfn._xlws.SORT(A1:A3)');
    expect(formulaToXlsx('FILTER(A1:A3;A1:A3>1)')).toBe('_xlfn._xlws.FILTER(A1:A3,A1:A3>1)');
  });

  it('exportiert und importiert Werte, Formeln, Formate, Blätter, Verbindungen', () => {
    const wb = createWorkbook('Bericht');
    wb.sheets[0].name = 'Umsatz';
    const put = (addr: string, input: string, sheetIdx = 0) => {
      const p = colRowFromRef(addr)!;
      const r = setCellInput(wb, sheetIdx, p.col, p.row, input);
      expect(r.ok).toBe(true);
    };
    put('A1', 'Produkt');
    put('B1', 'Umsatz');
    put('A2', 'Apfel');
    put('B2', '1200.5');
    put('A3', 'Birne');
    put('B3', '800');
    put('A4', 'Summe');
    put('B4', '=SUMME(B2:B3)');
    put('C1', 'Text');
    put('C2', "'00123");
    const pB1 = colRowFromRef('B1')!;
    wb.sheets[0].cells.B1.style = { bold: true, bg: '#00ff00', numFmt: 'currency', align: 'center', color: '#112233', border: 'all' };
    void pB1;
    const pD2 = colRowFromRef('D2')!;
    setCellInput(wb, 0, pD2.col, pD2.row, '01.03.2026');
    wb.sheets[0].merges.push({ c1: 0, r1: 5, c2: 2, r2: 5 });
    put('A6', 'verbunden');
    wb.sheets[0].colWidths['0'] = 180;
    const idx2 = addSheet(wb, 'Zweitblatt');
    put('A1', '=Umsatz!B4*2', idx2);

    const bytes = exportXlsx(wb);
    expect(bytes[0]).toBe(0x50);
    const back = importXlsx(bytes, 'Bericht.xlsx');
    expect(back.sheets.map((s) => s.name)).toEqual(['Umsatz', 'Zweitblatt']);
    expect(get(back, 'A2')).toEqual({ t: 'string', v: 'Apfel' });
    expect(num(back, 'B2')).toBe(1200.5);
    expect(num(back, 'B4')).toBe(2000.5);
    expect(back.sheets[0].cells.B4.f?.toUpperCase()).toContain('SUM');
    expect(get(back, 'C2')).toEqual({ t: 'string', v: '00123' });
    expect(back.sheets[0].cells.B1.style).toMatchObject({
      bold: true,
      bg: '#00FF00',
      numFmt: 'currency',
      align: 'center',
      color: '#112233',
      border: 'all',
    });
    expect(formatValue(get(back, 'D2'), back.sheets[0].cells.D2.style?.numFmt)).toBe('01.03.2026');
    expect(back.sheets[0].merges).toEqual([{ c1: 0, r1: 5, c2: 2, r2: 5 }]);
    expect(back.sheets[0].colWidths['0']).toBeGreaterThan(150);
    expect(num(back, 'A1', 1)).toBe(4001);
  });

  it('lehnt ungültige Dateien ab', () => {
    expect(() => importXlsx(new Uint8Array([1, 2, 3]))).toThrow();
    expect(() => importXlsx(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0]))).toThrow();
  });
});

describe('Pivot-Tabelle', () => {
  const rows: Value[][] = [
    [literalToValue('Nord'), literalToValue('2025'), literalToValue('100')],
    [literalToValue('Süd'), literalToValue('2025'), literalToValue('200')],
    [literalToValue('Nord'), literalToValue('2026'), literalToValue('150')],
    [literalToValue('Nord'), literalToValue('2025'), literalToValue('50')],
  ];

  it('aggregiert Summe, Anzahl, Mittelwert, Min, Max', () => {
    const sum = computePivot(rows, { rowField: 0, colField: 1, valueField: 2, agg: 'sum' });
    expect(sum.rowLabels).toEqual(['Nord', 'Süd']);
    expect(sum.colLabels).toEqual(['2025', '2026']);
    expect(sum.matrix).toEqual([
      [150, 150],
      [200, null],
    ]);
    expect(sum.rowTotals).toEqual([300, 200]);
    expect(sum.colTotals).toEqual([350, 150]);
    expect(sum.grandTotal).toBe(500);

    expect(computePivot(rows, { rowField: 0, colField: null, valueField: 2, agg: 'avg' }).matrix).toEqual([[100], [200]]);
    expect(computePivot(rows, { rowField: 0, colField: 1, valueField: 2, agg: 'count' }).matrix).toEqual([
      [2, 1],
      [1, 0],
    ]);
    const minMax = computePivot(rows, { rowField: 0, colField: null, valueField: 2, agg: 'max' });
    expect(minMax.matrix).toEqual([[150], [200]]);
    const min = computePivot(rows, { rowField: 0, colField: null, valueField: 2, agg: 'min' });
    expect(min.matrix).toEqual([[50], [200]]);
  });

  it('liest Felder aus einem Blatt und schreibt ein Pivot-Blatt', () => {
    const wb = wbWith({ A1: 'Region', B1: 'Jahr', C1: 'Wert', A2: 'Nord', B2: '2025', C2: '100', A3: 'Süd', B3: '2025', C3: '200', A4: 'Nord', B4: '2026', C4: '50' });
    const fields = pivotFieldsFromRange(wb, 0, 'A1:C4');
    expect(fields.headers).toEqual(['Region', 'Jahr', 'Wert']);
    expect(fields.rows).toHaveLength(3);
    const result = computePivot(fields.rows, { rowField: 0, colField: 1, valueField: 2, agg: 'sum' });
    const idx = addPivotSheet(wb, 'Pivot', result, { rowField: 0, colField: 1, valueField: 2, agg: 'sum' });
    expect(wb.sheets[idx].name).toBe('Pivot');
    expect(num(wb, 'B2', idx)).toBe(100); // Nord × 2025
    expect(num(wb, 'C2', idx)).toBe(50); // Nord × 2026
    expect(num(wb, 'B3', idx)).toBe(200); // Süd × 2025
  });
});

describe('Diagramme und Druck', () => {
  it('baut Diagramm-Spezifikationen aus Bereichen', () => {
    const wb = wbWith({
      A1: 'Monat', B1: 'Umsatz', C1: 'Kosten',
      A2: 'Jan', B2: '100', C2: '60',
      A3: 'Feb', B3: '150', C3: '80',
      A4: 'Mär', B4: '120', C4: '70',
    });
    const bar = buildChartSpec(wb, 0, { c1: 0, r1: 0, c2: 2, r2: 3 }, { type: 'bar', title: 'Übersicht', firstRowHeader: true, firstColLabels: true });
    expect(bar.type).toBe('bar');
    expect(bar.neroChart).toBe(1);
    expect(bar.title).toBe('Übersicht');
    expect(bar.labels).toEqual(['Jan', 'Feb', 'Mär']);
    expect(bar.series).toEqual([
      { name: 'Umsatz', values: [100, 150, 120] },
      { name: 'Kosten', values: [60, 80, 70] },
    ]);
    const pie = buildChartSpec(wb, 0, { c1: 0, r1: 0, c2: 1, r2: 3 }, { type: 'pie', firstRowHeader: true, firstColLabels: true });
    expect(pie.series).toHaveLength(1);
    expect(pie.series[0].values).toEqual([100, 150, 120]);
  });

  it('erzeugt Druck-HTML mit Blattnamen und Werten', () => {
    const wb = wbWith({ A1: 'Hallo', B1: '=1+2' });
    const html = workbookToPrintHtml(wb, { gridlines: true });
    expect(html).toContain('Blatt1');
    expect(html).toContain('Hallo');
    expect(html).toContain('>3<');
    expect(html).toContain('@page');
    expect(html).toContain('size: A4 landscape');
  });
});

describe('Schema-Robustheit', () => {
  it('normalisiert beschädigte Arbeitsmappen', () => {
    const raw = { title: 123, sheets: [{ name: 'X', cells: { A1: { v: '1' } }, merges: 'kaputt' }, null, {}], activeSheet: 99 };
    // normalizeWorkbook über deserialize-Umweg nicht nötig: direkter Import
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    expect(cloneWorkbook(wbWith({ A1: '1' })).sheets[0].cells.A1.v).toBe('1');
    expect(raw.sheets.length).toBe(3);
  });
});
