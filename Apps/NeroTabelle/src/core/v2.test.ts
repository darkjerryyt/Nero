import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { chartToSvg } from '@nero/platform';
import { cellRef, colRowFromRef } from './address';
import { createContext, evalCell, SUPPORTED_FUNCTIONS } from './engine';
import {
  addSheet,
  applyScenario,
  cloneWorkbook,
  createWorkbook,
  deleteScenario,
  duplicateSheet,
  isCellLocked,
  moveSheet,
  normalizeWorkbook,
  qualifiedRangeRef,
  removeNamedRange,
  saveScenario,
  serializeWorkbook,
  deserializeNeroWorkbook,
  setCellInput,
  setStyleInRange,
  sortRangeValues,
  upsertNamedRange,
  validateNamedRange,
  PROTECTED_SHEET_ERROR,
} from './workbook';
import {
  formatCustomNumber,
  formatValue,
  formatValueWithStyle,
  germanFormatToExcel,
  excelFormatToGerman,
  dateToSerial,
  literalToValue,
  type Value,
} from './values';
import {
  analyzeRange,
  analysisReportToHtml,
  autofillPreview,
  autofillRange,
  buildSparklineSvg,
  cleanRange,
  detectFlashFill,
  detectSeries,
  forecastSeries,
  forecastValue,
  formulaFromText,
  FUNCTION_CATALOG,
  goalSeek,
  linearRegression,
  searchFunctions,
  sparklineValues,
} from './analysis';
import { exportOds, formulaToOdf, importOds, jsonToWorkbook, odfFormulaToLocal, tsvToWorkbook, xmlToWorkbook } from './importers';
import { buildChartSpec, exportXlsx, importXlsx, loadWorkbookFromBytes } from './io';
import { exportXlsx as exportXlsxDirect } from './xlsx';
import type { Workbook } from '../types';

function wbWith(cells: Record<string, string>, name = 'Blatt1'): Workbook {
  const wb = createWorkbook('Test');
  wb.sheets[0].name = name;
  for (const [addr, input] of Object.entries(cells)) {
    const pos = colRowFromRef(addr);
    if (!pos) throw new Error(`Ungültige Adresse: ${addr}`);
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

function close(actual: number, expected: number, tol = 1e-6): void {
  expect(Math.abs(actual - expected)).toBeLessThan(tol);
}

describe('Formel-Engine 2.0: Mathematik und Statistik', () => {
  it('rechnet SUMMENPRODUKT, REST, VORZEICHEN und Statistikfunktionen', () => {
    const wb = wbWith({
      A1: '1', B1: '4',
      A2: '2', B2: '5',
      A3: '3', B3: '6',
      A4: '1', A5: '2', A6: '2', A7: '3', A8: '4',
      C1: '=SUMMENPRODUKT(A1:A3;B1:B3)',
      C2: '=REST(7;3)',
      C3: '=REST(-7;3)',
      C4: '=VORZEICHEN(-5)',
      C5: '=MEDIAN(A8:A1)',
      C6: '=MODUS(A4:A8)',
      C7: '=STABW(2;4;4;4;5;5;7;9)',
      C8: '=VARIANZ(2;4;4;4;5;5;7;9)',
      C9: '=QUARTILE(A4:A8;1)',
      C10: '=PERZENTIL(A4:A8;0.25)',
      C11: '=ANZAHL2(A1:B3)',
      C12: '=SUMPRODUCT(A1:A3,B1:B3)',
      C13: '=MOD(10,4)',
    });
    expect(num(wb, 'C1')).toBe(32);
    expect(num(wb, 'C2')).toBe(1);
    expect(num(wb, 'C3')).toBe(2);
    expect(num(wb, 'C4')).toBe(-1);
    expect(num(wb, 'C5')).toBe(2); // 1,2,2,3,4 → Median 2
    expect(num(wb, 'C6')).toBe(2);
    close(num(wb, 'C7'), Math.sqrt(32 / 7));
    close(num(wb, 'C8'), 32 / 7);
    expect(num(wb, 'C9')).toBe(2);
    expect(num(wb, 'C10')).toBe(2);
    expect(num(wb, 'C11')).toBe(6);
    expect(num(wb, 'C12')).toBe(32);
    expect(num(wb, 'C13')).toBe(2);
  });

  it('rechnet Logik, Nachschlagen und bedingte Funktionen', () => {
    const wb = wbWith({
      A1: '1', B1: 'eins',
      A2: '2', B2: 'zwei',
      A3: '3', B3: 'drei',
      D1: '=WENNS(A1>2;"groß";A2=2;"mittel";"klein")',
      D2: '=WENNS(A1>5;"x")',
      D3: '=WENNNV(NV();"leer")',
      D4: '=WENNNV(1/0;"leer")',
      D5: '=INDEX(A1:B3;2;2)',
      D6: '=VERGLEICH(2;A1:A3;0)',
      D7: '=VERGLEICH(2.5;A1:A3;1)',
      D8: '=VERWEIS(2.5;A1:A3;B1:B3)',
      D9: '=INDEX(B1:B3;VERGLEICH("drei";B1:B3;0))',
      D10: '=IFS(A1>2,"gross",A2=2,"mittel")',
      D11: '=IFNA(NV(),"ersatz")',
      D12: '=MATCH("zwei";B1:B3,0)',
      D13: '=LOOKUP(2;A1:A3;B1:B3)',
      D14: '=INDEX(A1:B3;9;1)',
    });
    expect(get(wb, 'D1')).toEqual({ t: 'string', v: 'mittel' });
    expect(err(wb, 'D2')).toBe('#NV!');
    expect(get(wb, 'D3')).toEqual({ t: 'string', v: 'leer' });
    expect(err(wb, 'D4')).toBe('#DIV/0!');
    expect(get(wb, 'D5')).toEqual({ t: 'string', v: 'zwei' });
    expect(num(wb, 'D6')).toBe(2);
    expect(num(wb, 'D7')).toBe(2);
    expect(get(wb, 'D8')).toEqual({ t: 'string', v: 'zwei' });
    expect(get(wb, 'D9')).toEqual({ t: 'string', v: 'drei' });
    expect(get(wb, 'D10')).toEqual({ t: 'string', v: 'mittel' });
    expect(get(wb, 'D11')).toEqual({ t: 'string', v: 'ersatz' });
    expect(num(wb, 'D12')).toBe(2);
    expect(get(wb, 'D13')).toEqual({ t: 'string', v: 'zwei' });
    expect(err(wb, 'D14')).toBe('#BEZUG!');
  });

  it('rechnet Text-, Datums- und Technikfunktionen', () => {
    const wb = wbWith({
      A1: 'Hallo Welt',
      B1: '=SUCHEN("welt";A1)',
      B2: '=SUCHEN("w?lt";A1)',
      B3: '=FINDEN("Welt";A1)',
      B4: '=FINDEN("welt";A1)',
      B5: '=ERSETZEN(A1;7;4;"Nero")',
      B6: '=WECHSELN("a-b-a";"a";"x")',
      B7: '=WECHSELN("a-b-a";"a";"x";2)',
      B8: '=TEXT(1234.5;"#.##0,00")',
      B9: '=TEXT(0.125;"0.0%")',
      B10: '=TEXTVERKETTEN("-";WAHR;"a";"";"b")',
      B11: '=TEXTJOIN("/",FALSE,"x","","y")',
      B12: '=DATUM(2026;3;1)',
      B13: '=JAHR(B12)',
      B14: '=MONAT(B12)',
      B15: '=TAG(B12)',
      B16: '=WOCHENTAG(B12;2)',
      B17: '=TEXT(B12;"TT.MM.JJJJ")',
      B18: '=NETTOARBEITSTAGE(DATUM(2026;3;2);DATUM(2026;3;6))',
      B19: '=NETTOARBEITSTAGE(DATUM(2026;3;2);DATUM(2026;3;6);DATUM(2026;3;4))',
      B20: '=SEARCH("WELT","Hallo Welt")',
      B21: '=FIND("Welt","Hallo Welt",1)',
      B22: '=REPLACE("Hallo Welt",7,4,"Nero")',
      B23: '=SUBSTITUTE("a-b-a","a","x",2)',
      B24: '=DATE(2026,12,31)',
      B25: '=YEAR(B24)',
      B26: '=WEEKDAY(B24,2)',
      B27: '=NETWORKDAYS(DATE(2026,3,2),DATE(2026,3,6))',
      C1: '=GRAD(BOGENMASS(180))',
      C2: '=SIN(BOGENMASS(30))',
      C3: '=COS(BOGENMASS(60))',
      C4: '=TAN(BOGENMASS(45))',
      C5: '=LOG(100)',
      C6: '=LOG(8;2)',
      C7: '=LN(EXP(1))',
      C8: '=EXP(1)',
      C9: '=PI()',
      D1: '=ISTNV(NV())',
      D2: '=ISTNV(1/0)',
      D3: '=ISTGERADE(4)',
      D4: '=ISTUNGERADE(3)',
      D5: '=TYP("a")',
      D6: '=TYP(1)',
      D7: '=TYP(WAHR)',
      D8: '=ISNA(NA())',
      D9: '=ISEVEN(3)',
      D10: '=ISODD(3)',
      D11: '=TYPE("x")',
    });
    expect(num(wb, 'B1')).toBe(7);
    expect(num(wb, 'B2')).toBe(7);
    expect(num(wb, 'B3')).toBe(7);
    expect(err(wb, 'B4')).toBe('#WERT!');
    expect(get(wb, 'B5')).toEqual({ t: 'string', v: 'Hallo Nero' });
    expect(get(wb, 'B6')).toEqual({ t: 'string', v: 'x-b-x' });
    expect(get(wb, 'B7')).toEqual({ t: 'string', v: 'a-b-x' });
    expect(get(wb, 'B8')).toEqual({ t: 'string', v: '1.234,50' });
    expect(get(wb, 'B9')).toEqual({ t: 'string', v: '12,5%' });
    expect(get(wb, 'B10')).toEqual({ t: 'string', v: 'a-b' });
    expect(get(wb, 'B11')).toEqual({ t: 'string', v: 'x//y' });
    expect(num(wb, 'B12')).toBeGreaterThan(46000);
    expect(num(wb, 'B13')).toBe(2026);
    expect(num(wb, 'B14')).toBe(3);
    expect(num(wb, 'B15')).toBe(1);
    expect(num(wb, 'B16')).toBe(7); // 01.03.2026 ist ein Sonntag
    expect(get(wb, 'B17')).toEqual({ t: 'string', v: '01.03.2026' });
    expect(num(wb, 'B18')).toBe(5);
    expect(num(wb, 'B19')).toBe(4);
    expect(num(wb, 'B20')).toBe(7);
    expect(num(wb, 'B21')).toBe(7);
    expect(get(wb, 'B22')).toEqual({ t: 'string', v: 'Hallo Nero' });
    expect(get(wb, 'B23')).toEqual({ t: 'string', v: 'a-b-x' });
    expect(num(wb, 'B25')).toBe(2026);
    expect(num(wb, 'B26')).toBe(4); // 31.12.2026 ist ein Donnerstag
    expect(num(wb, 'B27')).toBe(5);
    close(num(wb, 'C1'), 180);
    close(num(wb, 'C2'), 0.5);
    close(num(wb, 'C3'), 0.5);
    close(num(wb, 'C4'), 1);
    close(num(wb, 'C5'), 2);
    close(num(wb, 'C6'), 3);
    close(num(wb, 'C7'), 1);
    close(num(wb, 'C8'), Math.E);
    close(num(wb, 'C9'), Math.PI);
    expect(get(wb, 'D1')).toEqual({ t: 'boolean', v: true });
    expect(get(wb, 'D2')).toEqual({ t: 'boolean', v: false });
    expect(get(wb, 'D3')).toEqual({ t: 'boolean', v: true });
    expect(get(wb, 'D4')).toEqual({ t: 'boolean', v: true });
    expect(num(wb, 'D5')).toBe(2);
    expect(num(wb, 'D6')).toBe(1);
    expect(num(wb, 'D7')).toBe(4);
    expect(get(wb, 'D8')).toEqual({ t: 'boolean', v: true });
    expect(get(wb, 'D9')).toEqual({ t: 'boolean', v: false });
    expect(get(wb, 'D10')).toEqual({ t: 'boolean', v: true });
    expect(num(wb, 'D11')).toBe(2);
  });

  it('rechnet Finanz- und Datenbankfunktionen', () => {
    const wb = wbWith({
      A1: 'Name', B1: 'Ort', C1: 'Wert',
      A2: 'Anna', B2: 'Berlin', C2: '10',
      A3: 'Bert', B3: 'Hamburg', C3: '20',
      A4: 'Clara', B4: 'Berlin', C4: '30',
      E1: 'Ort', F1: 'Wert',
      E2: 'Berlin', F2: '>15',
      H1: '=RMZ(0.05/12;360;100000)',
      H2: '=BW(0.05;10;-100)',
      H3: '=ZW(0.05;10;-100;0)',
      H4: '=NBW(0.1;100;100)',
      A14: '-1000', B14: '300', C14: '400', D14: '500', E14: '600',
      H5: '=IKV(A14:E14)',
      H6: '=ZINS(360;H1;100000)',
      H7: '=DBSUMME(A1:C4;"Wert";E1:F2)',
      H8: '=DBANZAHL(A1:C4;"Wert";E1:F2)',
      H9: '=DBMITTELWERT(A1:C4;"Wert";E1:F2)',
      H10: '=DBMAX(A1:C4;"Wert";E1:F2)',
      H11: '=DBMIN(A1:C4;"Wert";E1:F2)',
      H12: '=PMT(0.05/12,360,100000)',
      H13: '=NPV(0.1,100,100)',
      H15: '=IKV(1;2)',
    });
    close(num(wb, 'H1'), -536.82, 0.01);
    close(num(wb, 'H2'), 772.17, 0.01);
    close(num(wb, 'H3'), 1257.79, 0.01);
    close(num(wb, 'H4'), 100 / 1.1 + 100 / 1.21, 1e-6);
    const irr = num(wb, 'H5');
    expect(irr).toBeGreaterThan(0.24);
    expect(irr).toBeLessThan(0.26);
    // Einsatz: Rückfluss mit IRR abzinsen → Kapitalwert nahe 0
    const npvAtIrr = -1000 + 300 / (1 + irr) + 400 / Math.pow(1 + irr, 2) + 500 / Math.pow(1 + irr, 3) + 600 / Math.pow(1 + irr, 4);
    close(npvAtIrr, 0, 1e-4);
    close(num(wb, 'H6'), 0.05 / 12, 1e-4);
    expect(num(wb, 'H7')).toBe(30);
    expect(num(wb, 'H8')).toBe(1);
    expect(num(wb, 'H9')).toBe(30);
    expect(num(wb, 'H10')).toBe(30);
    expect(num(wb, 'H11')).toBe(30);
    close(num(wb, 'H12'), -536.82, 0.01);
    close(num(wb, 'H13'), 100 / 1.1 + 100 / 1.21, 1e-6);
    expect(err(wb, 'H15')).toBe('#ZAHL!');
  });

  it('kennt die erweiterten Funktionen unter deutschem und englischem Namen', () => {
    for (const name of [
      'SUMMENPRODUKT', 'SUMPRODUCT', 'REST', 'MOD', 'MEDIAN', 'MODUS', 'MODE', 'STABW', 'STDEV', 'VARIANZ', 'VAR',
      'QUARTILE', 'PERZENTIL', 'PERCENTILE', 'ANZAHL2', 'WENNS', 'IFS', 'WENNNV', 'IFNA', 'INDEX', 'VERGLEICH', 'MATCH',
      'VERWEIS', 'LOOKUP', 'SUCHEN', 'SEARCH', 'FINDEN', 'FIND', 'ERSETZEN', 'REPLACE', 'WECHSELN', 'SUBSTITUTE',
      'TEXT', 'TEXTVERKETTEN', 'TEXTJOIN', 'DATUM', 'DATE', 'JAHR', 'YEAR', 'MONAT', 'MONTH', 'TAG', 'DAY',
      'WOCHENTAG', 'WEEKDAY', 'NETTOARBEITSTAGE', 'NETWORKDAYS', 'FILTER', 'SORTIEREN', 'SORT', 'EINDEUTIG', 'UNIQUE',
      'SEQUENZ', 'SEQUENCE', 'BW', 'PV', 'ZW', 'FV', 'RMZ', 'PMT', 'NBW', 'NPV', 'IKV', 'IRR', 'ZINS', 'RATE',
      'DBSUMME', 'DSUM', 'DBANZAHL', 'DCOUNT', 'DBMITTELWERT', 'DAVERAGE', 'DBMAX', 'DBMIN', 'ISTNV', 'ISNA',
      'ISTGERADE', 'ISEVEN', 'ISTUNGERADE', 'ISODD', 'TYP', 'TYPE', 'NV', 'NA', 'GRAD', 'DEGREES', 'BOGENMASS',
      'RADIANS', 'SIN', 'COS', 'TAN', 'LOG', 'LN', 'EXP', 'PI', 'PROGNOSE', 'FORECAST',
    ]) {
      expect(SUPPORTED_FUNCTIONS).toContain(name);
    }
    // Funktionskatalog deckt zentrale Namen ab
    expect(FUNCTION_CATALOG.length).toBeGreaterThan(60);
    expect(searchFunctions('filter').some((f) => f.name === 'FILTER')).toBe(true);
    expect(searchFunctions('', 'Finanzen').some((f) => f.name === 'RMZ')).toBe(true);
  });

  it('wertet PROGNOSE linear aus', () => {
    const wb = wbWith({ A1: '1', A2: '2', A3: '3', B1: '10', B2: '20', B3: '30', C1: '=PROGNOSE(4;B1:B3;A1:A3)', C2: '=FORECAST(2.5,B1:B3,A1:A3)' });
    close(num(wb, 'C1'), 40);
    close(num(wb, 'C2'), 25);
  });
});

describe('Dynamische Arrays (Spill)', () => {
  it('FILTER springt in Nachbarzellen und blockiert Bearbeitung der Ziele', () => {
    const wb = wbWith({
      A1: '5', B1: 'a',
      A2: '3', B2: 'b',
      A3: '8', B3: 'c',
      A4: '1', B4: 'd',
      A5: '9', B5: 'e',
      D1: '=FILTER(B1:B5;A1:A5>4)',
    });
    expect(get(wb, 'D1')).toEqual({ t: 'string', v: 'a' });
    expect(get(wb, 'D2')).toEqual({ t: 'string', v: 'c' });
    expect(get(wb, 'D3')).toEqual({ t: 'string', v: 'e' });
    expect(get(wb, 'D4')).toEqual({ t: 'empty' });
    // Spill-Ziel ist schreibgeschützt
    const res = setCellInput(wb, 0, 3, 1, 'überschreiben');
    expect(res.ok).toBe(false);
    expect(res.ok === false && res.error).toContain('dynamischen Arrays');
  });

  it('FILTER mit Ersatzwert, SORTIEREN, EINDEUTIG und SEQUENZ', () => {
    const wb = wbWith({
      A1: '5',
      A2: '3',
      A3: '8',
      A4: '3',
      A5: '1',
      C1: '=FILTER(A1:A5;A1:A5>100;"keine")',
      D1: '=SORTIEREN(A1:A5)',
      F1: '=SORTIEREN(A1:A5;1;-1)',
      H1: '=EINDEUTIG(A1:A5)',
      J1: '=SEQUENZ(2;3;1;2)',
      P1: '=FILTER(A1:A5;A1:A5>3)',
      R1: '=FILTER(A1:A5;A1:A5>100)',
    });
    expect(get(wb, 'C1')).toEqual({ t: 'string', v: 'keine' });
    expect([num(wb, 'D1'), num(wb, 'D2'), num(wb, 'D3'), num(wb, 'D4'), num(wb, 'D5')]).toEqual([1, 3, 3, 5, 8]);
    expect([num(wb, 'F1'), num(wb, 'F2'), num(wb, 'F3'), num(wb, 'F4'), num(wb, 'F5')]).toEqual([8, 5, 3, 3, 1]);
    expect([num(wb, 'H1'), num(wb, 'H2'), num(wb, 'H3'), num(wb, 'H4')]).toEqual([5, 3, 8, 1]);
    expect(get(wb, 'H5')).toEqual({ t: 'empty' });
    expect([num(wb, 'J1'), num(wb, 'K1'), num(wb, 'L1'), num(wb, 'J2'), num(wb, 'K2'), num(wb, 'L2')]).toEqual([1, 3, 5, 7, 9, 11]);
    // Kollision: SEQUENZ belegt L1, deshalb liegt der zweite FILTER bewusst auf P1/R1
    expect([num(wb, 'P1'), num(wb, 'P2')]).toEqual([5, 8]);
    expect(get(wb, 'P3')).toEqual({ t: 'empty' });
    expect(err(wb, 'R1')).toBe('#NV!');
  });

  it('verhindert blockierte Spills mit #BEZUG!', () => {
    const wb = wbWith({ A1: '5', A2: '8', B2: 'blockiert' });
    const set = setCellInput(wb, 0, 1, 0, '=SORTIEREN(A1:A2)');
    expect(set.ok).toBe(true);
    expect(err(wb, 'B1')).toBe('#BEZUG!');
    // Nach Entfernen des Blocks funktioniert der Spill
    const ok = setCellInput(wb, 0, 1, 1, '');
    expect(ok.ok).toBe(true);
    expect(num(wb, 'B1')).toBe(5);
    expect(num(wb, 'B2')).toBe(8);
  });

  it('INDEX liefert Zeile/Spalte als Array und UNIQUE arbeitet spaltenweise', () => {
    const wb = wbWith({
      A1: '1', B1: 'x', C1: '1',
      A2: '2', B2: 'y', C2: '2',
      A3: '3', B3: 'x', C3: '3',
      E1: '=INDEX(A1:C3;0;2)',
      H1: '=EINDEUTIG(A1:C3;WAHR)',
    });
    expect([get(wb, 'E1'), get(wb, 'E2'), get(wb, 'E3')].map((v) => (v.t === 'string' ? v.v : ''))).toEqual(['x', 'y', 'x']);
    // Spaltenweise eindeutig: Spalte A und C sind identisch (1,2,3) → nur einmal, dazu Spalte B (x,y,x)
    expect(num(wb, 'H1')).toBe(1);
    expect(get(wb, 'I1')).toEqual({ t: 'string', v: 'x' });
    expect(num(wb, 'H2')).toBe(2);
    expect(get(wb, 'I2')).toEqual({ t: 'string', v: 'y' });
    expect(num(wb, 'H3')).toBe(3);
    expect(get(wb, 'I3')).toEqual({ t: 'string', v: 'x' });
    expect(get(wb, 'J1')).toEqual({ t: 'empty' });
  });

  it('Spill bleibt bei kopierten/verschobenen Formeln konsistent (neuer Kontext)', () => {
    const wb = wbWith({ A1: '2', A2: '4', A3: '6', C1: '=SEQUENZ(3)', D1: '=A1*10' });
    expect([num(wb, 'C1'), num(wb, 'C2'), num(wb, 'C3')]).toEqual([1, 2, 3]);
    // Formel in A1 ändern → Spill in C bleibt, abhängige Formel aktualisiert
    setCellInput(wb, 0, 0, 0, '9');
    expect(num(wb, 'D1')).toBe(90);
    expect(num(wb, 'C3')).toBe(3);
  });
});

describe('Namensmanager', () => {
  it('legt benannte Bereiche an und nutzt sie in Formeln über Blätter hinweg', () => {
    const wb = createWorkbook('Namen');
    addSheet(wb, 'Daten');
    const p1 = colRowFromRef('B1')!;
    const p2 = colRowFromRef('B2')!;
    setCellInput(wb, 1, p1.col, p1.row, '10');
    setCellInput(wb, 1, p2.col, p2.row, '25');
    const bounds = { c1: 1, r1: 0, c2: 1, r2: 1 };
    expect(qualifiedRangeRef(wb, 1, bounds)).toBe("'Daten'!B1:B2");
    const r = upsertNamedRange(wb, { name: 'Umsatz', ref: "'Daten'!B1:B2", note: 'Umsatzwerte' });
    expect(r.ok).toBe(true);
    setCellInput(wb, 0, 0, 0, '=SUMME(Umsatz)');
    setCellInput(wb, 0, 0, 1, '=MITTELWERT(umsatz)*2');
    setCellInput(wb, 0, 0, 2, '=Umsatz');
    expect(num(wb, 'A1')).toBe(35);
    expect(num(wb, 'A2')).toBe(35);
    // Ein benannter Bereich als Formel-Ergebnis springt in die Folgezelle
    expect(num(wb, 'A3')).toBe(10);
    expect(num(wb, 'A4')).toBe(25);
    // Unqualifizierter Bezug wird mit dem Blatt qualifiziert
    const q = upsertNamedRange(wb, { name: 'Lokal', ref: 'C1:C2' });
    expect(q.ok).toBe(true);
    expect(q.ok && q.item.ref).toBe("'Blatt1'!C1:C2");
    expect(removeNamedRange(wb, q.ok ? q.item.id : '')).toBe(true);
    // Persistenz im nativen Format
    const back = deserializeNeroWorkbook(serializeWorkbook(wb));
    expect(back.names?.map((n) => n.name)).toEqual(['Umsatz']);
    expect(num(back, 'A1')).toBe(35);
  });

  it('lehnt ungültige Namen und Bezüge ab', () => {
    const wb = wbWith({ A1: '1' });
    expect(validateNamedRange(wb, 'A1', 'A1:A2')).not.toBeNull();
    expect(validateNamedRange(wb, '1abc', 'A1:A2')).not.toBeNull();
    expect(validateNamedRange(wb, 'mit leer', 'A1:A2')).not.toBeNull();
    expect(validateNamedRange(wb, 'WAHR', 'A1:A2')).not.toBeNull();
    expect(validateNamedRange(wb, 'Test', 'SUMME(A1:A2)')).not.toBeNull();
    expect(validateNamedRange(wb, 'Test', 'Fehlt!A1')).not.toBeNull();
    expect(validateNamedRange(wb, 'Test', 'A1:A2')).toBeNull();
    const a = upsertNamedRange(wb, { name: 'Test', ref: 'A1:A2' });
    expect(a.ok).toBe(true);
    expect(upsertNamedRange(wb, { name: 'test', ref: 'A1' }).ok).toBe(false);
  });

  it('erkennt Zyklen über Namen', () => {
    const wb = wbWith({ A1: '=X+1' });
    upsertNamedRange(wb, { name: 'X', ref: "Blatt1!A1" });
    expect(err(wb, 'A1')).toBe('#ZYKLUS!');
  });
});

describe('Blattschutz, Fixierung, Szenarien und Blattverwaltung', () => {
  it('sperrt Zellen bei Blattschutz und erlaubt entsperrte Zellen', () => {
    const wb = wbWith({ A1: '1', A2: '2', B1: '=A1*2' });
    wb.sheets[0].protected = true;
    expect(isCellLocked(wb.sheets[0], 0, 0)).toBe(true);
    expect(setCellInput(wb, 0, 0, 0, '5')).toEqual({ ok: false, error: PROTECTED_SHEET_ERROR });
    // Entsperren von A1
    setStyleInRange(wb, 0, { c1: 0, r1: 0, c2: 0, r2: 0 }, { locked: false });
    expect(isCellLocked(wb.sheets[0], 0, 0)).toBe(false);
    expect(setCellInput(wb, 0, 0, 0, '5').ok).toBe(true);
    expect(num(wb, 'B1')).toBe(10);
    // A2 bleibt gesperrt
    expect(setCellInput(wb, 0, 0, 1, '9').ok).toBe(false);
    // Persistenz
    const back = deserializeNeroWorkbook(serializeWorkbook(wb));
    expect(back.sheets[0].protected).toBe(true);
    expect(back.sheets[0].cells.A1.style?.locked).toBe(false);
  });

  it('normalisiert Fixierung und verschiebt/dupliziert Blätter', () => {
    const wb = createWorkbook('Blätter');
    addSheet(wb, 'Zwei');
    addSheet(wb, 'Drei');
    wb.sheets[1].freezeRows = 2;
    wb.sheets[1].freezeCols = 1;
    wb.sheets[1].tabColor = '#00FF00';
    wb.sheets[1].group = 'Planung';
    const norm = normalizeWorkbook(JSON.parse(JSON.stringify(wb)));
    expect(norm.sheets[1].freezeRows).toBe(2);
    expect(norm.sheets[1].freezeCols).toBe(1);
    expect(norm.sheets[1].tabColor).toBe('#00FF00');
    expect(norm.sheets[1].group).toBe('Planung');
    expect(moveSheet(wb, 2, 0)).toBe(true);
    expect(wb.sheets.map((s) => s.name)).toEqual(['Drei', 'Blatt1', 'Zwei']);
    // Das aktive Blatt (zuvor Blatt1 an Index 0) bleibt aktiv und liegt jetzt an Index 1
    expect(wb.activeSheet).toBe(1);
    setCellInput(wb, 0, 0, 0, 'x');
    const idx = duplicateSheet(wb, 0);
    expect(idx).toBe(1);
    expect(wb.sheets[1].name).toBe('Drei (Kopie)');
    expect(wb.sheets[1].id).not.toBe(wb.sheets[0].id);
    expect(get(wb, 'A1', 1)).toEqual({ t: 'string', v: 'x' });
    expect(wb.sheets[0].freezeRows).toBe(0);
    // Duplizieren setzt Blattschutz nicht außer Kraft
    wb.sheets[0].protected = true;
  });

  it('speichert und wendet Szenarien an', () => {
    const wb = wbWith({ A1: '100', A2: '0.05', B1: '=A1*A2' });
    const s1 = saveScenario(wb, { name: 'Best', cells: [{ ref: 'A1', value: '200' }, { ref: 'A2', value: '0.1' }] });
    const s2 = saveScenario(wb, { name: 'Basis', cells: [{ ref: 'A1', value: '100' }, { ref: 'A2', value: '0.05' }] });
    expect(s1.ok && s2.ok).toBe(true);
    expect(saveScenario(wb, { name: 'best', cells: [{ ref: 'A1', value: '1' }] }).ok).toBe(false);
    expect(saveScenario(wb, { name: '', cells: [] }).ok).toBe(false);
    const r = applyScenario(wb, s1.ok ? s1.item.id : '');
    expect(r.ok).toBe(true);
    expect(num(wb, 'B1')).toBe(20);
    applyScenario(wb, s2.ok ? s2.item.id : '');
    expect(num(wb, 'B1')).toBe(5);
    const back = deserializeNeroWorkbook(serializeWorkbook(wb));
    expect(back.scenarios?.map((s) => s.name)).toEqual(['Best', 'Basis']);
    expect(deleteScenario(wb, s2.ok ? s2.item.id : '')).toBe(true);
    expect(wb.scenarios).toHaveLength(1);
    expect(applyScenario(wb, 'fehlt').ok).toBe(false);
  });
});

describe('Benutzerdefinierte Zahlenformate', () => {
  it('formatiert deutsche und englische Muster', () => {
    expect(formatCustomNumber(1234567.891, '#.##0,00 "€"')).toBe('1.234.567,89 €');
    expect(formatCustomNumber(-1234.5, '#.##0,00 "€"')).toBe('-1.234,50 €');
    expect(formatCustomNumber(1234.5, '#,##0.00 "€"')).toBe('1.234,50 €');
    expect(formatCustomNumber(0.125, '0.0%')).toBe('12,5%');
    expect(formatCustomNumber(1234.5, '#.##0,00')).toBe('1.234,50');
    expect(formatCustomNumber(12.3, '0.000 "kg"')).toBe('12,300 kg');
    expect(formatCustomNumber(5, '0.00')).toBe('5,00');
    expect(formatCustomNumber(-5, '0;[Rot]-0;"null"')).toBe('-5');
    expect(formatCustomNumber(0, '0;[Rot]-0;"null"')).toBe('null');
    expect(formatCustomNumber(42, '"Nr. "0')).toBe('Nr. 42');
  });

  it('formatiert Datumsmuster', () => {
    const serial = dateToSerial(new Date(2026, 2, 1));
    expect(formatCustomNumber(serial, 'TT.MM.JJJJ')).toBe('01.03.2026');
    expect(formatCustomNumber(serial, 'JJJJ-MM-TT')).toBe('2026-03-01');
    expect(formatCustomNumber(serial, 'TT.MM.JJ')).toBe('01.03.26');
  });

  it('wandelt Muster zwischen deutscher und Excel-Schreibweise um', () => {
    expect(germanFormatToExcel('#.##0,00 "€"')).toBe('#,##0.00 "€"');
    expect(excelFormatToGerman('#,##0.00 "€"')).toBe('#.##0,00 "€"');
    expect(germanFormatToExcel('0.0%')).toBe('0.0%');
    expect(germanFormatToExcel('0,000')).toBe('0.000');
    expect(germanFormatToExcel('TT.MM.JJJJ')).toBe('DD.MM.YYYY');
    expect(excelFormatToGerman('DD.MM.YYYY')).toBe('TT.MM.JJJJ');
    expect(excelFormatToGerman(germanFormatToExcel('#.##0,000'))).toBe('#.##0,000');
  });

  it('nutzt das Muster in Anzeige, CSV, Druck und XLSX-Roundtrip', () => {
    const wb = wbWith({ A1: '1234.5', A2: '0.125' });
    setStyleInRange(wb, 0, { c1: 0, r1: 0, c2: 0, r2: 0 }, { customNumFmt: '#.##0,00 "EUR"' });
    setStyleInRange(wb, 0, { c1: 0, r1: 1, c2: 0, r2: 1 }, { customNumFmt: '0.0%' });
    expect(formatValueWithStyle(get(wb, 'A1'), wb.sheets[0].cells.A1.style)).toBe('1.234,50 EUR');
    expect(formatValueWithStyle(get(wb, 'A2'), wb.sheets[0].cells.A2.style)).toBe('12,5%');
    // XLSX-Roundtrip
    const bytes = exportXlsxDirect(wb);
    const back = importXlsx(bytes, 'Formate.xlsx');
    const styleBack = back.sheets[0].cells.A1.style;
    expect(formatValueWithStyle(get(back, 'A1'), styleBack)).toBe('1.234,50 EUR');
    expect(formatValueWithStyle(get(back, 'A2'), back.sheets[0].cells.A2.style)).toBe('12,5%');
  });
});

describe('Analysewerkzeuge', () => {
  it('Zielwertsuche: linear, quadratisch und nicht lösbar', () => {
    const wb = wbWith({ A1: '10', B1: '=A1*A1', C1: '=2*A1+3', D1: '=A1^2+1' });
    const r1 = goalSeek(wb, 0, 'A1', 'B1', 144);
    expect(r1.ok).toBe(true);
    close(r1.value ?? NaN, 12, 1e-5);
    const r2 = goalSeek(wb, 0, 'A1', 'C1', 11, { guess: 1 });
    expect(r2.ok).toBe(true);
    close(r2.value ?? NaN, 4, 1e-5);
    const r3 = goalSeek(wb, 0, 'A1', 'D1', 0);
    expect(r3.ok).toBe(false);
    expect(r3.error).toBeTruthy();
    expect(goalSeek(wb, 0, 'B1', 'C1', 5).ok).toBe(false);
    expect(goalSeek(wb, 0, 'A1', 'A1', 5).ok).toBe(false);
    // Ausgangsarbeitsmappe bleibt unverändert
    expect(num(wb, 'B1')).toBe(100);
  });

  it('Prognose: Regression, Reihe und R²', () => {
    const reg = linearRegression([10, 20, 30, 40]);
    expect(reg?.slope).toBe(10);
    expect(reg?.intercept).toBe(0);
    expect(reg?.r2).toBe(1);
    close(forecastValue([10, 20, 30], 5) ?? NaN, 50);
    const series = forecastSeries([10, 20, 30], 3);
    expect(series.map((v) => Math.round(v * 1e6) / 1e6)).toEqual([40, 50, 60]);
    expect(linearRegression([1])).toBeNull();
    // Nichtlineare Daten: R² zwischen 0 und 1
    const noisy = linearRegression([10, 25, 28, 50]);
    expect(noisy!.r2).toBeGreaterThan(0.8);
    expect(noisy!.r2).toBeLessThan(1);
    expect(forecastSeries([1, 2], 0)).toEqual([]);
  });

  it('automatische Datenanalyse erkennt Statistik, Duplikate und Ausreißer', () => {
    const wb = wbWith({
      A1: 'Name', B1: 'Wert', C1: 'Kategorie',
      A2: 'Anna', B2: '10', C2: 'X',
      A3: 'Bert', B3: '12', C3: 'Y',
      A4: 'Clara', B4: '11', C4: 'X',
      A5: 'Dora', B5: '13', C5: 'Y',
      A6: 'Emil', B6: '100', C6: 'X',
      A7: 'Anna', B7: '10', C7: 'X',
    });
    const rep = analyzeRange(wb, 0, { c1: 0, r1: 0, c2: 2, r2: 6 });
    expect(rep.dataRows).toBe(6);
    expect(rep.columns[0].header).toBe('Name');
    expect(rep.columns[0].duplicates).toBe(1);
    expect(rep.columns[1].sum).toBe(156);
    expect(rep.columns[1].max).toBe(100);
    expect(rep.duplicateRows).toBe(1);
    expect(rep.anomalies.some((a) => a.ref === 'B6' && a.value === 100)).toBe(true);
    expect(rep.recommendation?.type).toBe('bar');
    expect(rep.summary.length).toBeGreaterThan(2);
    expect(analysisReportToHtml(wb, rep, 'Blatt1')).toContain('Datenanalyse');

    // Kreisempfehlung bei einer Reihe und wenigen Werten
    const pieWb = wbWith({ A1: 'Kat', B1: 'Wert', A2: 'A', B2: '10', A3: 'B', B3: '20', A4: 'C', B4: '30' });
    const pieRep = analyzeRange(pieWb, 0, { c1: 0, r1: 0, c2: 1, r2: 3 });
    expect(pieRep.recommendation?.type).toBe('pie');

    // Linienempfehlung bei Datumswerten
    const lineWb = wbWith({ A1: 'Monat', B1: 'Umsatz', A2: 'Jan', B2: '10', A3: 'Feb', B3: '20', A4: 'Mär', B4: '35' });
    const lineRep = analyzeRange(lineWb, 0, { c1: 0, r1: 0, c2: 1, r2: 3 });
    expect(lineRep.recommendation?.type).toBe('line');
  });

  it('Text zu Formel erkennt deutsche Beschreibungen', () => {
    expect(formulaFromText('Summe von A1 bis A10')).toMatchObject({ ok: true, formula: '=SUMME(A1:A10)' });
    expect(formulaFromText('Mittelwert B2:B20')).toMatchObject({ ok: true, formula: '=MITTELWERT(B2:B20)' });
    expect(formulaFromText('Maximum von C1 bis C5')).toMatchObject({ ok: true, formula: '=MAX(C1:C5)' });
    expect(formulaFromText('Wenn A1 größer 5 dann Ja sonst Nein')).toMatchObject({ ok: true, formula: '=WENN(A1>5;"Ja";"Nein")' });
    expect(formulaFromText('Wenn A1 kleiner oder gleich 10 dann "klein" sonst "groß"')).toMatchObject({
      ok: true,
      formula: '=WENN(A1<=10;"klein";"groß")',
    });
    expect(formulaFromText('Summe wenn A1:A10 größer 5')).toMatchObject({ ok: true, formula: '=SUMMEWENN(A1:A10;">5")' });
    expect(formulaFromText('Zähle wenn B1:B20 gleich Offen')).toMatchObject({ ok: true, formula: '=ZÄHLENWENN(B1:B20;"=Offen")' });
    expect(formulaFromText('Runden von A1 auf 2')).toMatchObject({ ok: true, formula: '=RUNDEN(A1;2)' });
    expect(formulaFromText('Aufrunden A1 auf 1')).toMatchObject({ ok: true, formula: '=AUFRUNDEN(A1;1)' });
    expect(formulaFromText('Heute')).toMatchObject({ ok: true, formula: '=HEUTE()' });
    expect(formulaFromText('Summe von A1')).toMatchObject({ ok: true, formula: '=SUMME(A1)' });
    expect(formulaFromText('Summe').ok).toBe(false);
    expect(formulaFromText('').ok).toBe(false);
    // Erzeugte Formeln sind auswertbar
    const wb = wbWith({ A1: '2', A2: '3', A3: '4', B1: '=SUMME(A1:A3)', C1: '=WENN(A1>1;"Ja";"Nein")' });
    expect(num(wb, 'B1')).toBe(9);
    expect(get(wb, 'C1')).toEqual({ t: 'string', v: 'Ja' });
  });

  it('Bereinigung entfernt Leerzeichen, Duplikate und leere Zeilen', () => {
    const wb = wbWith({
      A1: 'Name', B1: 'Ort',
      A2: '  Anna  ', B2: 'Berlin',
      A3: 'Anna', B3: 'Berlin',
      A4: '', B4: '',
      A5: 'Bert', B5: '  Hamburg  ',
    });
    const cleaned = cleanRange(wb, 0, { c1: 0, r1: 0, c2: 1, r2: 4 }, ['trim', 'removeDuplicates', 'removeEmptyRows'], true);
    expect(cleaned.changedCells).toBeGreaterThan(1);
    expect(cleaned.removedRows).toBe(2);
    expect(get(cleaned.workbook, 'A1')).toEqual({ t: 'string', v: 'Name' });
    expect(get(cleaned.workbook, 'A2')).toEqual({ t: 'string', v: 'Anna' });
    expect(get(cleaned.workbook, 'B2')).toEqual({ t: 'string', v: 'Berlin' });
    expect(get(cleaned.workbook, 'A3')).toEqual({ t: 'string', v: 'Bert' });
    expect(get(cleaned.workbook, 'B3')).toEqual({ t: 'string', v: 'Hamburg' });
    expect(get(cleaned.workbook, 'A4')).toEqual({ t: 'empty' });
    // Original unverändert
    expect(wb.sheets[0].cells.A2.v).toBe('  Anna  ');
  });

  it('AutoAusfüllen erkennt Zahlen, Daten, Wochentage und Text mit Nummer', () => {
    expect(detectSeries(['1', '2'])).not.toBeNull();
    expect(autofillPreview(['1', '2'], 3)).toEqual(['3', '4', '5']);
    expect(autofillPreview(['1,5', '2,0'], 2)).toEqual(['2,5', '3,0']);
    expect(autofillPreview(['01.01.2026', '02.01.2026'], 2)).toEqual(['03.01.2026', '04.01.2026']);
    expect(autofillPreview(['Montag', 'Dienstag'], 2)).toEqual(['Mittwoch', 'Donnerstag']);
    expect(autofillPreview(['Artikel 1', 'Artikel 2'], 2)).toEqual(['Artikel 3', 'Artikel 4']);
    expect(autofillPreview(['Item 08', 'Item 09'], 2)).toEqual(['Item 10', 'Item 11']);
    expect(detectSeries(['abc', 'xyz'])).toBeNull();
    const wb = wbWith({ A1: '1', A2: '3', A3: '', A4: '', B1: 'Mo', B2: 'Di', B3: '', B4: '' });
    const res = autofillRange(wb, 0, { c1: 0, r1: 0, c2: 1, r2: 3 }, 'down');
    expect(res.error).toBeUndefined();
    expect(res.filled).toBe(4);
    expect(num(res.workbook, 'A3')).toBe(5);
    expect(num(res.workbook, 'A4')).toBe(7);
    expect(get(res.workbook, 'B3').t).toBe('string');
    const short = autofillRange(wb, 0, { c1: 0, r1: 0, c2: 0, r2: 1 }, 'down');
    expect(short.filled).toBe(0);
    expect(short.error).toBeTruthy();
  });

  it('Blitzvorschau leitet Umformungsregeln aus einem Beispiel ab', () => {
    const f1 = detectFlashFill(['Max Mustermann'], 'M. Mustermann');
    expect(f1?.pattern).toContain('Initial');
    expect(f1?.fill('Erika Musterfrau')).toBe('E. Musterfrau');
    const f2 = detectFlashFill(['anna schmidt'], 'Anna Schmidt');
    expect(f2?.fill('bernd klein')).toBe('Bernd Klein');
    const f3 = detectFlashFill(['Max Mustermann'], 'max.mustermann@firma.de');
    expect(f3?.fill('Erika Musterfrau')).toBe('erika.musterfrau@firma.de');
    const f4 = detectFlashFill(['2026-03-01'], '01.03.2026');
    expect(f4?.fill('2026-12-31')).toBe('31.12.2026');
    expect(detectFlashFill(['Max Mustermann'], 'voellig anderes')).toBeNull();
  });

  it('erzeugt Sparklines und liest Werte', () => {
    const svg = buildSparklineSvg([1, 3, 2, 5], 'line');
    expect(svg).toContain('<svg');
    expect(svg).toContain('polyline');
    expect(buildSparklineSvg([1, 3, 2, 5], 'bar')).toContain('<rect');
    expect(buildSparklineSvg([], 'line')).toContain('<svg');
    const wb = wbWith({ A1: '1', B1: '3', C1: '2', D1: '=SUMME(A1:C1)' });
    expect(sparklineValues(wb, 0, 'A1:C1')).toEqual([1, 3, 2]);
  });
});

describe('Importeure und Exporteure', () => {
  it('JSON: Objektliste, 2D-Array und Spaltenobjekt', () => {
    const wb = jsonToWorkbook(JSON.stringify([{ Name: 'Anna', Alter: 30, Aktiv: true }, { Name: 'Bert', Alter: 42, Zusatz: 'x' }]), 'Liste');
    expect(get(wb, 'A1')).toEqual({ t: 'string', v: 'Name' });
    expect(get(wb, 'B1')).toEqual({ t: 'string', v: 'Alter' });
    expect(get(wb, 'C1')).toEqual({ t: 'string', v: 'Aktiv' });
    expect(get(wb, 'D1')).toEqual({ t: 'string', v: 'Zusatz' });
    expect(get(wb, 'A2')).toEqual({ t: 'string', v: 'Anna' });
    expect(num(wb, 'B2')).toBe(30);
    expect(get(wb, 'C2')).toEqual({ t: 'boolean', v: true });
    expect(get(wb, 'D3')).toEqual({ t: 'string', v: 'x' });

    const arr = jsonToWorkbook('[[1,"a"],[2,"b"]]');
    expect(num(arr, 'A2')).toBe(2);
    expect(get(arr, 'B1')).toEqual({ t: 'string', v: 'a' });
    // Zahlenähnliche Texte bleiben Text
    const textWb = jsonToWorkbook('[{"Code":"00123","Formel":"=1+1"}]');
    expect(get(textWb, 'A2')).toEqual({ t: 'string', v: '00123' });
    expect(get(textWb, 'B2')).toEqual({ t: 'string', v: '=1+1' });

    const cols = jsonToWorkbook('{"Monat":["Jan","Feb"],"Wert":[10,20]}');
    expect(get(cols, 'A1')).toEqual({ t: 'string', v: 'Monat' });
    expect(num(cols, 'B2')).toBe(10);
    expect(num(cols, 'B3')).toBe(20);
    expect(() => jsonToWorkbook('{kaputt')).toThrow();
  });

  it('TSV und XML importieren', () => {
    const tsv = tsvToWorkbook('Name\tWert\nAnna\t10\nBert\t20\n', 'Tsv');
    expect(get(tsv, 'A1')).toEqual({ t: 'string', v: 'Name' });
    expect(num(tsv, 'B3')).toBe(20);

    const xml = xmlToWorkbook(
      '<?xml version="1.0"?><kunden><kunde><name>Anna</name><ort>Berlin</ort></kunde><kunde><name>Bert</name><ort>Hamburg</ort></kunde></kunden>',
      'Xml',
    );
    expect(get(xml, 'A1')).toEqual({ t: 'string', v: 'Anna' });
    expect(get(xml, 'B2')).toEqual({ t: 'string', v: 'Hamburg' });
    const attrXml = xmlToWorkbook('<liste><eintrag name="A" wert="1"/><eintrag name="B" wert="2"/></liste>');
    expect(get(attrXml, 'A2')).toEqual({ t: 'string', v: 'B' });
    expect(get(attrXml, 'B1')).toEqual({ t: 'string', v: '1' });
    expect(() => xmlToWorkbook('<root></root>')).toThrow();
  });

  it('ODS exportieren und wieder importieren (Werte, Formeln, Typen)', () => {
    const wb = wbWith({ A1: '10', A2: '20', A3: '=SUMME(A1:A2)', B1: 'Text', B2: 'WAHR', C1: '01.03.2026', D1: '50%' });
    wb.sheets[0].cells.A1.style = { bold: true };
    wb.sheets[0].name = 'Daten';
    const bytes = exportOds(wb);
    expect(bytes[0]).toBe(0x50);
    const back = importOds(bytes, 'Ods');
    expect(back.sheets[0].name).toBe('Daten');
    expect(num(back, 'A1')).toBe(10);
    expect(num(back, 'A2')).toBe(20);
    expect(num(back, 'A3')).toBe(30);
    expect(get(back, 'B1')).toEqual({ t: 'string', v: 'Text' });
    expect(get(back, 'B2')).toEqual({ t: 'boolean', v: true });
    expect(formatValue(get(back, 'C1'), back.sheets[0].cells.C1.style?.numFmt)).toBe('01.03.2026');
    expect(back.sheets[0].cells.D1.style?.numFmt).toBe('percent');
    expect(back.sheets[0].cells.A1.style?.bold).toBe(true);
    expect(() => importOds(new Uint8Array([1, 2, 3]))).toThrow();
    // Formelübersetzung ODF hin und zurück
    expect(formulaToOdf('SUMME(A1:A3)')).toBe('SUM([.A1:.A3])');
    expect(formulaToOdf('WENN(A1>5;"a;b";B1)')).toBe('IF([.A1]>5;"a;b";[.B1])');
    expect(odfFormulaToLocal('of:=SUM([.A1:.A3])')).toBe('SUM(A1:A3)');
    expect(odfFormulaToLocal('of:=SUM([.A1:.A3])+[.$B$2]')).toBe('SUM(A1:A3)+B2');
  });

  it('loadWorkbookFromBytes erkennt alle Formate an der Endung', () => {
    const wb = wbWith({ A1: '1', A2: '2', A3: '=A1+A2' });
    expect(loadWorkbookFromBytes('test.nerotabelle', serializeWorkbook(wb)).title).toBe('Test');
    expect(get(loadWorkbookFromBytes('t.ods', exportOds(wb)), 'A3')).toEqual({ t: 'number', v: 3 });
    expect(get(loadWorkbookFromBytes('t.json', new TextEncoder().encode('[{"a":1}]')), 'A2')).toEqual({ t: 'number', v: 1 });
    expect(get(loadWorkbookFromBytes('t.tsv', new TextEncoder().encode('a\tb\n1\t2\n')), 'B2')).toEqual({ t: 'number', v: 2 });
    expect(get(loadWorkbookFromBytes('t.xml', new TextEncoder().encode('<r><row><c>x</c></row><row><c>y</c></row></r>')), 'A2')).toEqual({ t: 'string', v: 'y' });
    expect(() => loadWorkbookFromBytes('t.xls', new Uint8Array([1, 2, 3]))).toThrow();
  });
});

describe('Diagramme 2.0', () => {
  const data = {
    A1: 'X', B1: 'Umsatz', C1: 'Kosten',
    A2: '1', B2: '100', C2: '60',
    A3: '2', B3: '150', C3: '80',
    A4: '3', B4: '120', C4: '70',
  };
  it('baut Ring-, Flächen-, Balken- und Streudiagramme mit Optionen', () => {
    const wb = wbWith(data);
    const ring = buildChartSpec(wb, 0, { c1: 0, r1: 0, c2: 1, r2: 3 }, { type: 'doughnut', firstRowHeader: true, firstColLabels: true, dataLabels: true });
    expect(ring.type).toBe('doughnut');
    expect(ring.series).toHaveLength(1);
    expect(ring.dataLabels).toBe(true);
    const area = buildChartSpec(wb, 0, { c1: 0, r1: 0, c2: 2, r2: 3 }, { type: 'area', title: 'Fläche', firstRowHeader: true, firstColLabels: true, trendline: true });
    expect(area.type).toBe('area');
    expect(area.trendline).toBe(true);
    expect(area.series[0].values).toEqual([100, 150, 120]);
    const barh = buildChartSpec(wb, 0, { c1: 0, r1: 0, c2: 1, r2: 3 }, { type: 'barh', firstRowHeader: true, firstColLabels: true });
    expect(barh.type).toBe('barh');
    const scatter = buildChartSpec(wb, 0, { c1: 0, r1: 0, c2: 2, r2: 3 }, { type: 'scatter', firstRowHeader: true, firstColLabels: true, trendline: true });
    expect(scatter.type).toBe('scatter');
    expect(scatter.series[0].x).toEqual([1, 2, 3]);
    expect(scatter.series[0].values).toEqual([100, 150, 120]);
    // Alle Typen lassen sich als SVG rendern
    for (const spec of [ring, area, barh, scatter]) {
      const svg = chartToSvg(spec, { width: 600, height: 360 });
      expect(svg).toContain('<svg');
      expect(svg).toContain('</svg>');
    }
    expect(chartToSvg(ring)).toContain('nero-donut-hole');
    expect(chartToSvg(scatter)).toContain('<circle');
    expect(chartToSvg(area)).toContain('<polygon');
  });

  it('exportiert neue Funktionen in XLSX-Schreibweise', () => {
    const wb = wbWith({ A1: '=SUMMENPRODUKT(B1:B2;C1:C2)', A2: '=WENNS(1>2;"a";3>2;"b")', A3: '=TEXTVERKETTEN("-";WAHR;"a";"b")', A4: '=REST(7;3)' });
    const bytes = exportXlsx(wb);
    const back = importXlsx(bytes, 'Formeln.xlsx');
    expect(back.sheets[0].cells.A1.f?.toUpperCase()).toContain('SUMPRODUCT');
    expect(back.sheets[0].cells.A2.f?.toUpperCase()).toContain('IFS');
    expect(back.sheets[0].cells.A3.f?.toUpperCase()).toContain('TEXTJOIN');
    expect(num(back, 'A4')).toBe(1);
  });
});

describe('XLSX – dynamische Arrays, Namen, Fixierung, Filter, Validierung und Formatierung', () => {
  it('exportiert dynamische Formeln mit _xlws-Präfix, Metadaten und Spill-Werten', () => {
    const wb = wbWith({ A1: '3', A2: '1', A3: '2', C1: '=SORTIEREN(A1:A3)', D1: '=SEQUENZ(3)' });
    const bytes = exportXlsxDirect(wb);
    const files = unzipSync(bytes);
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('_xlfn._xlws.SORT(A1:A3)');
    expect(sheet).toContain('t="array" ref="C1:C3"');
    expect(sheet).toContain('t="array" ref="D1:D3"');
    expect(sheet).toContain('<c r="C1" cm="1"><f');
    expect(files['xl/metadata.xml']).toBeDefined();
    expect(strFromU8(files['xl/metadata.xml'])).toContain('XLDAPR');
    expect(strFromU8(files['[Content_Types].xml'])).toContain('/xl/metadata.xml');
    expect(strFromU8(files['xl/_rels/workbook.xml.rels'])).toContain('metadata.xml');
    // Import: Formel und Spill bleiben erhalten; gecachte Spill-Zellen blockieren nicht
    const back = importXlsx(bytes, 'Dyn.xlsx');
    expect(back.sheets[0].cells.C1.f?.toUpperCase()).toContain('SORT');
    expect(back.sheets[0].cells.C1.f).not.toContain('_xlfn');
    expect(get(back, 'C1')).toEqual({ t: 'number', v: 1 });
    expect(get(back, 'C2')).toEqual({ t: 'number', v: 2 });
    expect(get(back, 'C3')).toEqual({ t: 'number', v: 3 });
    expect(get(back, 'D2')).toEqual({ t: 'number', v: 2 });
    expect(get(back, 'D3')).toEqual({ t: 'number', v: 3 });
  });

  it('exportiert und importiert Namen, Fixierung, Filter, Blattfarbe, Validierung und bedingte Formatierung', () => {
    const wb = createWorkbook('Formate');
    const s = wb.sheets[0];
    s.name = 'Daten';
    s.freezeRows = 1;
    s.freezeCols = 1;
    s.tabColor = '#00AA55';
    const put = (addr: string, input: string) => {
      const p = colRowFromRef(addr)!;
      expect(setCellInput(wb, 0, p.col, p.row, input).ok).toBe(true);
    };
    put('A1', 'Name');
    put('B1', 'Wert');
    put('C1', 'Status');
    put('A2', 'Apfel');
    put('B2', '10');
    put('C2', 'Offen');
    put('A3', 'Birne');
    put('B3', '20');
    put('C3', 'Fertig');
    s.filter = { range: 'A1:C3', headerRow: true, column: 2, op: 'contains', value: 'ff' };
    s.validations.push({ id: 'v1', range: 'B2:B3', kind: 'whole', min: 1, max: 100, allowBlank: true, message: '1 bis 100' });
    s.validations.push({ id: 'v2', range: 'C2:C3', kind: 'list', options: 'Offen, Fertig', allowBlank: false });
    s.validations.push({ id: 'v3', range: 'D2:D3', kind: 'whole', min: 5 });
    s.validations.push({ id: 'v4', range: 'E2:E3', kind: 'decimal', max: 12.5 });
    s.conditionals.push({ id: 'c1', range: 'B2:B3', kind: 'gt', value: '15', bg: '#FFFF00', color: '#000000' });
    s.conditionals.push({ id: 'c2', range: 'C2:C3', kind: 'contains', value: 'ff', bg: '#00FF00' });
    s.conditionals.push({ id: 'c3', range: 'A2:A3', kind: 'duplicate', bg: '#FF0000' });
    upsertNamedRange(wb, { name: 'Werte', ref: "'Daten'!B2:B3" });
    const bytes = exportXlsxDirect(wb);
    const files = unzipSync(bytes);
    const sheetXml = strFromU8(files['xl/worksheets/sheet1.xml']);
    const wbXml = strFromU8(files['xl/workbook.xml']);
    const stylesXml = strFromU8(files['xl/styles.xml']);
    expect(sheetXml).toContain('<sheetPr><tabColor rgb="FF00AA55"/></sheetPr>');
    expect(sheetXml).toContain('<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>');
    expect(sheetXml).toContain(
      '<autoFilter ref="A1:C3"><filterColumn colId="2"><customFilters><customFilter operator="equal" val="*ff*"/></customFilters></filterColumn></autoFilter>',
    );
    expect(sheetXml).toContain('<dataValidations count="4">');
    expect(sheetXml).toContain('type="whole" operator="greaterThanOrEqual" showErrorMessage="1" sqref="D2:D3"><formula1>5</formula1></dataValidation>');
    expect(sheetXml).toContain('type="decimal" operator="lessThanOrEqual" showErrorMessage="1" sqref="E2:E3"><formula1>12.5</formula1></dataValidation>');
    expect(sheetXml).toContain('type="whole" operator="between" allowBlank="1" showErrorMessage="1" error="1 bis 100" sqref="B2:B3"');
    expect(sheetXml).toContain('type="list"');
    expect(sheetXml).toContain('type="containsText"');
    expect(sheetXml).toContain('type="duplicateValues"');
    expect(wbXml).toContain('<definedName name="Werte">&apos;Daten&apos;!B2:B3</definedName>');
    expect(wbXml).toContain('_xlnm._FilterDatabase');
    expect(stylesXml).toContain('<dxfs count="3">');
    // Schema-Reihenfolge im Arbeitsblatt
    expect(sheetXml.indexOf('<autoFilter')).toBeLessThan(sheetXml.indexOf('<conditionalFormatting'));
    expect(sheetXml.indexOf('<conditionalFormatting')).toBeLessThan(sheetXml.indexOf('<dataValidations'));
    const back = importXlsx(bytes, 'Formate.xlsx');
    const bs = back.sheets[0];
    expect(bs.tabColor).toBe('#00AA55');
    expect(bs.freezeRows).toBe(1);
    expect(bs.freezeCols).toBe(1);
    expect(bs.filter).toMatchObject({ range: 'A1:C3', column: 2, op: 'contains', value: 'ff' });
    expect(bs.validations).toHaveLength(4);
    expect(bs.validations[0]).toMatchObject({ kind: 'whole', min: 1, max: 100, allowBlank: true, message: '1 bis 100' });
    expect(bs.validations[1]).toMatchObject({ kind: 'list', options: 'Offen,Fertig' });
    expect(bs.validations[2]).toMatchObject({ kind: 'whole', min: 5 });
    expect(bs.validations[2].max).toBeUndefined();
    expect(bs.validations[3]).toMatchObject({ kind: 'decimal', max: 12.5 });
    expect(bs.validations[3].min).toBeUndefined();
    expect(bs.conditionals).toHaveLength(3);
    expect(bs.conditionals[0]).toMatchObject({ kind: 'gt', value: '15', bg: '#FFFF00', color: '#000000' });
    expect(bs.conditionals[1]).toMatchObject({ kind: 'contains', value: 'ff', bg: '#00FF00' });
    expect(bs.conditionals[2]).toMatchObject({ kind: 'duplicate', bg: '#FF0000' });
    expect(back.names?.map((n) => n.name)).toEqual(['Werte']);
  });
});

describe('Robustheit der Erweiterungen', () => {
  it('behandelt fehlerhafte Argumente der neuen Funktionen', () => {
    const wb = wbWith({
      A1: '=STABW(1)',
      A2: '=VARIANZ(1)',
      A3: '=QUARTILE(1;5)',
      A4: '=PERZENTIL(1;2;3;2)',
      A5: '=SEQUENZ(0)',
      A6: '=SEQUENZ(1000;1000)',
      A7: '=TEXTVERKETTEN()',
      A8: '=SORTIEREN(A1:A2;5)',
      A9: '=FILTER(A1:B2;C1:C2)',
      A10: '=WOCHENTAG(1;9)',
      A11: '=DBSUMME(A1:B2;"fehlt";D1:D2)',
      A12: '=RMZ(0;0;100)',
    });
    expect(err(wb, 'A1')).toBe('#DIV/0!');
    expect(err(wb, 'A2')).toBe('#DIV/0!');
    expect(err(wb, 'A3')).toBe('#ZAHL!');
    expect(err(wb, 'A4')).toBe('#ZAHL!');
    expect(err(wb, 'A5')).toBe('#WERT!');
    expect(err(wb, 'A6')).toBe('#ZAHL!');
    expect(err(wb, 'A7')).toBe('#WERT!');
    expect(err(wb, 'A8')).toBe('#WERT!');
    expect(err(wb, 'A9')).toBe('#NV!');
    expect(err(wb, 'A10')).toBe('#ZAHL!');
    expect(err(wb, 'A11')).toBe('#WERT!');
    expect(err(wb, 'A12')).toBe('#ZAHL!');
  });

  it('sortRangeValues und bestehende Strukturfunktionen bleiben kompatibel', () => {
    const wb = wbWith({ A1: 'Name', B1: 'Wert', A2: 'B', B2: '2', A3: 'A', B3: '1' });
    const sorted = sortRangeValues(wb, 0, { c1: 0, r1: 0, c2: 1, r2: 2 }, 0, true, true);
    expect(sorted.sheets[0].cells.A2.v).toBe('A');
    const clone = cloneWorkbook(wb);
    clone.title = 'Anders';
    expect(wb.title).toBe('Test');
    expect(cellRef(0, 0)).toBe('A1');
    expect(literalToValue('5')).toEqual({ t: 'number', v: 5 });
  });

  it('serialisiert und normalisiert neue Felder verlustfrei', () => {
    const wb = createWorkbook('V2');
    wb.sheets[0].freezeRows = 1;
    wb.sheets[0].sparklines = [{ id: 'sp1', cell: 'D2', range: 'A2:C2', kind: 'line' }];
    upsertNamedRange(wb, { name: 'Werte', ref: "'Blatt1'!A1:A3" });
    saveScenario(wb, { name: 'S1', cells: [{ ref: 'A1', value: '5' }] });
    const raw = JSON.parse(JSON.stringify(wb));
    raw.sheets[0].freezeRows = 999;
    raw.sheets[0].freezeCols = -5;
    raw.sheets[0].sparklines.push({ id: 'kaputt' });
    const norm = normalizeWorkbook(raw);
    expect(norm.sheets[0].freezeRows).toBe(50);
    expect(norm.sheets[0].freezeCols).toBe(0);
    expect(norm.sheets[0].sparklines).toHaveLength(1);
    expect(norm.names?.length).toBe(1);
    expect(norm.scenarios?.length).toBe(1);
  });
});
