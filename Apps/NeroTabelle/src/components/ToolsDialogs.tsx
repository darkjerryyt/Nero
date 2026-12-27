import { useMemo, useState } from 'react';
import { host, passwordStrength } from '@nero/platform';
import { Modal } from './Modal';
import type { SheetData, Workbook } from '../types';
import { cellRef, colRowFromRef, colToLetters, parseRangeBounds, type RangeBounds } from '../core/address';
import { createContext, evalCell } from '../core/engine';
import {
  analyzeRange,
  analysisReportToHtml,
  autofillPreview,
  detectFlashFill,
  forecastSeries,
  forecastValue,
  formulaFromText,
  FUNCTION_CATEGORIES,
  linearRegression,
  searchFunctions,
  type AnalysisReport,
  type ChartRecommendation,
  type CleanOp,
  type FunctionInfo,
  type GoalSeekResult,
} from '../core/analysis';
import { formatValueWithStyle, type Value } from '../core/values';
import { qualifiedRangeRef } from '../core/workbook';

/* ================================================================== */
/* Hilfsfunktionen                                                     */
/* ================================================================== */

function refPos(ref: string): { col: number; row: number } | null {
  return colRowFromRef(ref.trim().replace(/^[^!]+!/, '').replace(/\$/g, '').toUpperCase());
}

function valueLabel(v: Value): string {
  if (v.t === 'empty') return '';
  if (v.t === 'number') return String(Math.round(v.v * 1e10) / 1e10);
  if (v.t === 'boolean') return v.v ? 'WAHR' : 'FALSCH';
  return v.v;
}

function readRangeValues(wb: Workbook, sheetIndex: number, range: string): { values: Value[]; bounds: RangeBounds | null } {
  const bounds = parseRangeBounds(range);
  if (!bounds) return { values: [], bounds: null };
  const ctx = createContext(wb);
  const values: Value[] = [];
  for (let r = bounds.r1; r <= bounds.r2; r++) {
    for (let c = bounds.c1; c <= bounds.c2; c++) values.push(evalCell(ctx, sheetIndex, c, r));
  }
  return { values, bounds };
}

function rangeNumbers(wb: Workbook, sheetIndex: number, range: string): number[] {
  const { values } = readRangeValues(wb, sheetIndex, range);
  return values.filter((v): v is { t: 'number'; v: number } => v.t === 'number').map((v) => v.v);
}

/* ================================================================== */
/* Namensmanager                                                       */
/* ================================================================== */

export function NamesDialog(props: {
  wb: Workbook;
  sheetIndex: number;
  selection: RangeBounds;
  onUpsert: (input: { id?: string; name: string; ref: string; note?: string }) => string | null;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const selectionRef = qualifiedRangeRef(props.wb, props.sheetIndex, props.selection);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [ref, setRef] = useState(selectionRef);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const names = props.wb.names || [];

  const save = () => {
    const err = props.onUpsert({ id: editingId, name, ref, note });
    if (err) {
      setError(err);
      return;
    }
    setError('');
    setEditingId(undefined);
    setName('');
    setNote('');
    setRef(selectionRef);
  };

  return (
    <Modal
      title="Namensmanager"
      onClose={props.onClose}
      wide
      footer={
        <>
          <span className="n-small n-muted" style={{ marginRight: 'auto' }}>
            Namen gelten für die ganze Arbeitsmappe und funktionieren auch in anderen Blättern.
          </span>
          <button className="n-btn" onClick={props.onClose}>
            Schließen
          </button>
          <button className="n-btn primary" disabled={!name.trim() || !ref.trim()} onClick={save}>
            {editingId ? 'Änderung speichern' : 'Namen anlegen'}
          </button>
        </>
      }
    >
      <div className="tool-form-grid">
        <div className="n-field">
          <label>Name</label>
          <input className="n-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Umsatz" />
        </div>
        <div className="n-field">
          <label>Bezug (Zelle oder Bereich)</label>
          <input
            className="n-input"
            value={ref}
            onChange={(e) => setRef(e.target.value)}
            placeholder="z. B. 'Daten'!B1:B10"
          />
        </div>
        <div className="n-field">
          <label>Notiz (optional)</label>
          <input className="n-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Beschreibung" />
        </div>
      </div>
      <div className="n-row">
        <button className="n-btn sm" onClick={() => setRef(selectionRef)} title="Aktuelle Auswahl als Bezug übernehmen">
          Auswahl übernehmen
        </button>
        <span className="n-small n-muted n-mono">
          Auswahl: {selectionRef}
        </span>
      </div>
      {error ? <div className="hint-box err">{error}</div> : null}
      <div className="n-label">Definierte Namen ({names.length})</div>
      {names.length === 0 ? (
        <div className="n-small n-muted">Noch keine Namen definiert.</div>
      ) : (
        <div className="rule-list">
          {names.map((n) => (
            <div key={n.id} className="rule-item">
              <div className="n-grow">
                <strong>{n.name}</strong> <span className="n-mono n-small">= {n.ref}</span>
                {n.note ? <div className="n-small n-muted">{n.note}</div> : null}
              </div>
              <button
                className="n-btn sm"
                onClick={() => {
                  setEditingId(n.id);
                  setName(n.name);
                  setRef(n.ref);
                  setNote(n.note ?? '');
                  setError('');
                }}
              >
                Bearbeiten
              </button>
              <button
                className="n-btn sm danger"
                onClick={() => {
                  props.onDelete(n.id);
                  if (editingId === n.id) {
                    setEditingId(undefined);
                    setName('');
                    setNote('');
                    setRef(selectionRef);
                  }
                }}
              >
                Löschen
              </button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

/* ================================================================== */
/* Fixierung                                                           */
/* ================================================================== */

export function FreezeDialog(props: {
  sheet: SheetData;
  onApply: (rows: number, cols: number) => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState(props.sheet.freezeRows ?? 0);
  const [cols, setCols] = useState(props.sheet.freezeCols ?? 0);
  const apply = (r: number, c: number) => {
    props.onApply(Math.min(20, Math.max(0, Math.trunc(r) || 0)), Math.min(8, Math.max(0, Math.trunc(c) || 0)));
    props.onClose();
  };
  return (
    <Modal
      title="Fenster fixieren"
      onClose={props.onClose}
      footer={
        <>
          <button className="n-btn" onClick={() => apply(0, 0)}>
            Fixierung aufheben
          </button>
          <span className="n-grow" />
          <button className="n-btn" onClick={props.onClose}>
            Abbrechen
          </button>
          <button className="n-btn primary" onClick={() => apply(rows, cols)}>
            Fixieren
          </button>
        </>
      }
    >
      <div className="n-row">
        <div className="n-field n-grow">
          <label>Fixierte Zeilen oben (0–20)</label>
          <input className="n-input" type="number" min={0} max={20} value={rows} onChange={(e) => setRows(Number(e.target.value))} />
        </div>
        <div className="n-field n-grow">
          <label>Fixierte Spalten links (0–8)</label>
          <input className="n-input" type="number" min={0} max={8} value={cols} onChange={(e) => setCols(Number(e.target.value))} />
        </div>
      </div>
      <div className="n-row">
        <button className="n-btn sm" onClick={() => setRows(1)}>
          Erste Zeile
        </button>
        <button className="n-btn sm" onClick={() => setCols(1)}>
          Erste Spalte
        </button>
        <button className="n-btn sm" onClick={() => { setRows(1); setCols(1); }}>
          Erste Zeile + Spalte
        </button>
      </div>
      <div className="n-small n-muted">
        Fixierte Zeilen und Spalten bleiben beim Scrollen sichtbar. Die übrigen Zellen scrollen normal weiter.
      </div>
    </Modal>
  );
}

/* ================================================================== */
/* Zielwertsuche                                                       */
/* ================================================================== */

export function GoalSeekDialog(props: {
  initialInput: string;
  initialTarget: string;
  onSolve: (inputRef: string, targetRef: string, targetValue: number, guess?: number) => GoalSeekResult;
  onApplyValue: (inputRef: string, value: number) => void;
  onClose: () => void;
}) {
  const [inputRef, setInputRef] = useState(props.initialInput);
  const [targetRef, setTargetRef] = useState(props.initialTarget);
  const [targetValue, setTargetValue] = useState('');
  const [guess, setGuess] = useState('');
  const [result, setResult] = useState<GoalSeekResult | null>(null);

  const solve = () => {
    const tv = Number(targetValue.replace(',', '.'));
    if (targetValue.trim() === '' || !Number.isFinite(tv)) {
      setResult({ ok: false, iterations: 0, error: 'Bitte einen numerischen Zielwert eingeben.' });
      return;
    }
    const g = guess.trim() === '' ? undefined : Number(guess.replace(',', '.'));
    setResult(props.onSolve(inputRef, targetRef, tv, Number.isFinite(g as number) ? (g as number) : undefined));
  };

  return (
    <Modal
      title="Zielwertsuche"
      onClose={props.onClose}
      footer={
        <>
          <button className="n-btn" onClick={props.onClose}>
            Schließen
          </button>
          <button className="n-btn primary" disabled={!result?.ok} onClick={() => result?.ok && result.value != null && props.onApplyValue(inputRef, result.value)}>
            Wert übernehmen
          </button>
        </>
      }
    >
      <div className="tool-form-grid">
        <div className="n-field">
          <label>Eingabezelle (ändert sich)</label>
          <input className="n-input" value={inputRef} onChange={(e) => setInputRef(e.target.value.toUpperCase())} placeholder="z. B. A1" />
        </div>
        <div className="n-field">
          <label>Zielzelle (enthält Formel)</label>
          <input className="n-input" value={targetRef} onChange={(e) => setTargetRef(e.target.value.toUpperCase())} placeholder="z. B. B1" />
        </div>
        <div className="n-field">
          <label>Gewünschter Zielwert</label>
          <input className="n-input" value={targetValue} onChange={(e) => setTargetValue(e.target.value)} placeholder="z. B. 100" />
        </div>
        <div className="n-field">
          <label>Startwert (optional)</label>
          <input className="n-input" value={guess} onChange={(e) => setGuess(e.target.value)} placeholder="z. B. 10" />
        </div>
      </div>
      <button className="n-btn" onClick={solve}>
        Berechnen
      </button>
      {result ? (
        result.ok ? (
          <div className="hint-box ok">
            Lösung gefunden: <strong>{inputRef.toUpperCase()} = {String(Math.round((result.value ?? 0) * 1e8) / 1e8).replace('.', ',')}</strong>{' '}
            <span className="n-muted">({result.iterations} Schritte)</span>. „Wert übernehmen“ trägt die Zahl in die Eingabezelle ein.
          </div>
        ) : (
          <div className="hint-box err">{result.error}</div>
        )
      ) : (
        <div className="n-small n-muted">
          Die Zielwertsuche variiert die Eingabezelle, bis die Formel in der Zielzelle den gewünschten Wert liefert (Newton-Verfahren mit Bisektions-Fallback).
        </div>
      )}
    </Modal>
  );
}

/* ================================================================== */
/* Szenariomanager                                                     */
/* ================================================================== */

export function ScenarioDialog(props: {
  wb: Workbook;
  sheetIndex: number;
  selection: RangeBounds;
  onSave: (input: { name: string; note?: string; cells: { ref: string; value: string }[] }) => string | null;
  onApply: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const initialCells = useMemo(() => {
    const ctx = createContext(props.wb);
    const lines: string[] = [];
    let count = 0;
    for (let r = props.selection.r1; r <= props.selection.r2 && count < 20; r++) {
      for (let c = props.selection.c1; c <= props.selection.c2 && count < 20; c++) {
        const v = evalCell(ctx, props.sheetIndex, c, r);
        lines.push(`${cellRef(c, r)}=${valueLabel(v)}`);
        count++;
      }
    }
    return lines.join('\n');
  }, [props.wb, props.sheetIndex, props.selection.r1, props.selection.r2, props.selection.c1, props.selection.c2]);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [cellsText, setCellsText] = useState(initialCells);
  const [error, setError] = useState('');
  const scenarios = props.wb.scenarios || [];

  const save = () => {
    const cells: { ref: string; value: string }[] = [];
    for (const line of cellsText.split(/\r?\n/)) {
      const t = line.trim();
      if (!t) continue;
      const idx = t.indexOf('=');
      if (idx <= 0) {
        setError(`Zeile „${t}“ ist ungültig. Format: A1=100`);
        return;
      }
      const ref = t.slice(0, idx).trim().toUpperCase().replace(/^[^!]+!/, '');
      if (!refPos(ref)) {
        setError(`Ungültige Zelladresse: ${ref}`);
        return;
      }
      cells.push({ ref, value: t.slice(idx + 1).trim() });
    }
    if (!cells.length) {
      setError('Bitte mindestens eine Eingabezelle angeben (z. B. A1=100).');
      return;
    }
    const err = props.onSave({ name, note, cells });
    if (err) {
      setError(err);
      return;
    }
    setError('');
    setName('');
    setNote('');
  };

  return (
    <Modal
      title="Szenariomanager"
      onClose={props.onClose}
      wide
      footer={
        <>
          <button className="n-btn" onClick={props.onClose}>
            Schließen
          </button>
          <button className="n-btn primary" disabled={!name.trim()} onClick={save}>
            Szenario speichern
          </button>
        </>
      }
    >
      <div className="tool-form-grid">
        <div className="n-field">
          <label>Name des Szenarios</label>
          <input className="n-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Best Case" />
        </div>
        <div className="n-field">
          <label>Notiz (optional)</label>
          <input className="n-input" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </div>
      <div className="n-field">
        <label>Eingabezellen (eine pro Zeile: Adresse=Wert)</label>
        <textarea className="n-input tool-textarea" rows={4} value={cellsText} onChange={(e) => setCellsText(e.target.value)} spellCheck={false} />
      </div>
      {error ? <div className="hint-box err">{error}</div> : null}
      <div className="n-label">Gespeicherte Szenarien ({scenarios.length})</div>
      {scenarios.length === 0 ? (
        <div className="n-small n-muted">Noch keine Szenarien. Die aktuelle Auswahl ist oben als Eingabezellen vorbefüllt.</div>
      ) : (
        <div className="rule-list">
          {scenarios.map((sc) => (
            <div key={sc.id} className="rule-item">
              <div className="n-grow">
                <strong>{sc.name}</strong>{' '}
                <span className="n-small n-muted">
                  {sc.cells.map((c) => `${c.ref}=${c.value}`).join(', ')}
                </span>
                {sc.note ? <div className="n-small n-muted">{sc.note}</div> : null}
              </div>
              <button
                className="n-btn sm"
                onClick={() => {
                  props.onApply(sc.id);
                  props.onClose();
                }}
              >
                Anwenden
              </button>
              <button className="n-btn sm danger" onClick={() => props.onDelete(sc.id)}>
                Löschen
              </button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

/* ================================================================== */
/* Prognose                                                            */
/* ================================================================== */

export function ForecastDialog(props: {
  wb: Workbook;
  sheetIndex: number;
  initialYRange: string;
  activeRef: string;
  onInsertFormula: (formula: string, targetRef: string) => void;
  onInsertSeries: (values: number[], startRef: string) => void;
  onClose: () => void;
}) {
  const [yRange, setYRange] = useState(props.initialYRange);
  const [xRange, setXRange] = useState('');
  const [xValue, setXValue] = useState('');
  const [periods, setPeriods] = useState('3');
  const [targetRef, setTargetRef] = useState(props.activeRef);
  const [error, setError] = useState('');

  const ys = useMemo(() => rangeNumbers(props.wb, props.sheetIndex, yRange), [props.wb, props.sheetIndex, yRange]);
  const xs = useMemo(() => (xRange.trim() ? rangeNumbers(props.wb, props.sheetIndex, xRange) : undefined), [props.wb, props.sheetIndex, xRange]);
  const reg = useMemo(() => linearRegression(ys, xs && xs.length === ys.length ? xs : undefined), [ys, xs]);
  const xv = Number(xValue.replace(',', '.'));
  const previewValue = reg && Number.isFinite(xv) && xValue.trim() !== '' ? forecastValue(ys, xv, xs && xs.length === ys.length ? xs : undefined) : null;
  const series = reg ? forecastSeries(ys, Math.max(0, Math.min(100, Math.trunc(Number(periods) || 0))), xs && xs.length === ys.length ? xs : undefined) : [];

  const insertFormula = () => {
    if (!reg) {
      setError('Bitte gültige Y-Werte (mindestens zwei Zahlen) angeben.');
      return;
    }
    if (xValue.trim() === '' || !Number.isFinite(xv)) {
      setError('Bitte einen numerischen X-Wert angeben.');
      return;
    }
    if (!refPos(targetRef)) {
      setError('Ungültige Zielzelle.');
      return;
    }
    const xsPart = xRange.trim() ? `;${xRange.trim()}` : '';
    props.onInsertFormula(`=PROGNOSE(${String(xv).replace('.', '.')};${yRange.trim()}${xsPart})`, targetRef.trim().toUpperCase());
    props.onClose();
  };

  const insertSeries = () => {
    if (!reg || !series.length) {
      setError('Bitte gültige Y-Werte und mindestens eine Periode angeben.');
      return;
    }
    if (!refPos(targetRef)) {
      setError('Ungültige Startzelle.');
      return;
    }
    props.onInsertSeries(series, targetRef.trim().toUpperCase());
    props.onClose();
  };

  return (
    <Modal
      title="Prognose (lineare Regression)"
      onClose={props.onClose}
      wide
      footer={
        <>
          <button className="n-btn" onClick={props.onClose}>
            Schließen
          </button>
          <button className="n-btn" onClick={insertSeries} disabled={!reg || !series.length}>
            Prognosewerte einfügen
          </button>
          <button className="n-btn primary" onClick={insertFormula} disabled={!reg}>
            PROGNOSE-Formel einfügen
          </button>
        </>
      }
    >
      <div className="tool-form-grid">
        <div className="n-field">
          <label>Y-Werte (Bereich)</label>
          <input className="n-input" value={yRange} onChange={(e) => setYRange(e.target.value.toUpperCase())} placeholder="z. B. B2:B13" />
        </div>
        <div className="n-field">
          <label>X-Werte (optional, z. B. A2:A13)</label>
          <input className="n-input" value={xRange} onChange={(e) => setXRange(e.target.value.toUpperCase())} placeholder="leer = 1, 2, 3 …" />
        </div>
        <div className="n-field">
          <label>X-Wert für Prognose</label>
          <input className="n-input" value={xValue} onChange={(e) => setXValue(e.target.value)} placeholder="z. B. 13" />
        </div>
        <div className="n-field">
          <label>Perioden für Prognosereihe</label>
          <input className="n-input" type="number" min={0} max={100} value={periods} onChange={(e) => setPeriods(e.target.value)} />
        </div>
        <div className="n-field">
          <label>Ziel- bzw. Startzelle</label>
          <input className="n-input" value={targetRef} onChange={(e) => setTargetRef(e.target.value.toUpperCase())} placeholder="z. B. C2" />
        </div>
      </div>
      {reg ? (
        <div className="hint-box ok">
          <div>
            <strong>{ys.length} Werte</strong> · Steigung {reg.slope.toLocaleString('de-DE', { maximumFractionDigits: 4 })} · Achsenabschnitt{' '}
            {reg.intercept.toLocaleString('de-DE', { maximumFractionDigits: 4 })} · Bestimmtheit R²{' '}
            {(reg.r2 * 100).toFixed(1)} %
          </div>
          {previewValue != null ? (
            <div>
              Prognose für X = {String(xv).replace('.', ',')}: <strong>{previewValue.toLocaleString('de-DE', { maximumFractionDigits: 4 })}</strong>
            </div>
          ) : null}
          {series.length ? (
            <div className="n-small">
              Nächste Werte: {series.map((v) => v.toLocaleString('de-DE', { maximumFractionDigits: 2 })).join(' · ')}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="hint-box">Bitte mindestens zwei Zahlen im Y-Bereich angeben (X-Bereich mit gleicher Anzahl Werte, falls verwendet).</div>
      )}
      {error ? <div className="hint-box err">{error}</div> : null}
      {xs && xs.length !== ys.length && xRange.trim() ? (
        <div className="hint-box err">X-Bereich und Y-Bereich müssen gleich viele Zahlen enthalten.</div>
      ) : null}
    </Modal>
  );
}

/* ================================================================== */
/* Automatische Datenanalyse                                           */
/* ================================================================== */

export function AnalysisDialog(props: {
  wb: Workbook;
  sheetIndex: number;
  initialRange: string;
  onInsertChart: (rec: ChartRecommendation) => void;
  onAddSparkline: (range: string, cell: string, kind: 'line' | 'bar') => void;
  onRemoveSparkline: (cell: string) => void;
  onClose: () => void;
}) {
  const [range, setRange] = useState(props.initialRange);
  const [sparkRange, setSparkRange] = useState(props.initialRange);
  const [sparkCell, setSparkCell] = useState('');
  const [sparkKind, setSparkKind] = useState<'line' | 'bar'>('line');
  const [pdfBusy, setPdfBusy] = useState(false);
  const report: AnalysisReport | null = useMemo(() => {
    const b = parseRangeBounds(range);
    if (!b) return null;
    try {
      return analyzeRange(props.wb, props.sheetIndex, b);
    } catch {
      return null;
    }
  }, [props.wb, props.sheetIndex, range]);

  const exportPdf = async () => {
    if (!report) return;
    setPdfBusy(true);
    try {
      const html = analysisReportToHtml(props.wb, report, props.wb.sheets[props.sheetIndex]?.name ?? '');
      await host.savePdf({ html, name: `${props.wb.title || 'Arbeitsmappe'}-Analyse.pdf` });
    } catch {
      /* Fehler wird vom Speichern-Dialog gemeldet */
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <Modal
      title="Automatische Datenanalyse"
      onClose={props.onClose}
      wide
      footer={
        <>
          <button className="n-btn" onClick={props.onClose}>
            Schließen
          </button>
          <button className="n-btn" disabled={!report || pdfBusy} onClick={() => void exportPdf()}>
            Bericht als PDF
          </button>
        </>
      }
    >
      <div className="n-row">
        <div className="n-field n-grow">
          <label>Datenbereich (erste Zeile = Überschriften)</label>
          <input className="n-input" value={range} onChange={(e) => setRange(e.target.value.toUpperCase())} placeholder="z. B. A1:D50" />
        </div>
      </div>
      {!report ? (
        <div className="hint-box err">Ungültiger Bereich. Beispiel: A1:D50</div>
      ) : (
        <>
          <div className="hint-box">
            {report.summary.map((s, i) => (
              <div key={i} className="n-small">
                {s}
              </div>
            ))}
          </div>
          <div className="tool-table-wrap">
            <table className="stat-table">
              <thead>
                <tr>
                  <th>Spalte</th>
                  <th>Zahlen</th>
                  <th>Text</th>
                  <th>Leer</th>
                  <th>Summe</th>
                  <th>Mittelwert</th>
                  <th>Median</th>
                  <th>Min</th>
                  <th>Max</th>
                  <th>Dupl.</th>
                </tr>
              </thead>
              <tbody>
                {report.columns.map((c) => (
                  <tr key={c.letter}>
                    <td>
                      <strong>{c.header}</strong> <span className="n-muted">({c.letter})</span>
                    </td>
                    <td>{c.numericCount}</td>
                    <td>{c.textCount}</td>
                    <td>{c.emptyCount}</td>
                    <td>{c.sum == null ? '–' : c.sum.toLocaleString('de-DE', { maximumFractionDigits: 3 })}</td>
                    <td>{c.avg == null ? '–' : c.avg.toLocaleString('de-DE', { maximumFractionDigits: 3 })}</td>
                    <td>{c.median == null ? '–' : c.median.toLocaleString('de-DE', { maximumFractionDigits: 3 })}</td>
                    <td>{c.min == null ? '–' : c.min.toLocaleString('de-DE', { maximumFractionDigits: 3 })}</td>
                    <td>{c.max == null ? '–' : c.max.toLocaleString('de-DE', { maximumFractionDigits: 3 })}</td>
                    <td>{c.duplicates}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {report.anomalies.length ? (
            <div>
              <div className="n-label">Auffällige Werte (Ausreißer, |z| ≥ 2)</div>
              <div className="rule-list">
                {report.anomalies.slice(0, 12).map((a) => (
                  <div key={a.ref} className="rule-item">
                    <span className="n-small n-grow">
                      <strong>{a.ref}</strong> ({a.column}): {a.value.toLocaleString('de-DE', { maximumFractionDigits: 3 })} · z = {a.z.toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="n-small n-muted">Keine statistischen Ausreißer gefunden (|z| ≥ 2).</div>
          )}
          {report.recommendation ? (
            <div className="hint-box ok">
              <div>
                <strong>Diagrammempfehlung:</strong> {report.recommendation.reason}
              </div>
              <button className="n-btn sm primary" onClick={() => props.onInsertChart(report.recommendation as ChartRecommendation)}>
                Empfohlenes Diagramm einfügen
              </button>
            </div>
          ) : null}
          <div className="n-label">Sparkline in Zelle</div>
          <div className="n-row">
            <input
              className="n-input n-grow"
              value={sparkRange}
              onChange={(e) => setSparkRange(e.target.value.toUpperCase())}
              placeholder="Datenbereich z. B. B2:E2"
              aria-label="Sparkline-Datenbereich"
            />
            <input
              className="n-input"
              style={{ width: 90 }}
              value={sparkCell}
              onChange={(e) => setSparkCell(e.target.value.toUpperCase())}
              placeholder="Zielzelle"
              aria-label="Sparkline-Zielzelle"
            />
            <select className="n-select" value={sparkKind} onChange={(e) => setSparkKind(e.target.value as 'line' | 'bar')} aria-label="Sparkline-Typ">
              <option value="line">Linie</option>
              <option value="bar">Balken</option>
            </select>
            <button
              className="n-btn sm"
              disabled={!refPos(sparkCell) || !parseRangeBounds(sparkRange)}
              onClick={() => {
                props.onAddSparkline(sparkRange, sparkCell, sparkKind);
                props.onClose();
              }}
            >
              Einfügen
            </button>
            <button
              className="n-btn sm ghost"
              disabled={!refPos(sparkCell)}
              onClick={() => {
                props.onRemoveSparkline(sparkCell);
                props.onClose();
              }}
            >
              Entfernen
            </button>
          </div>
          <div className="n-small n-muted">
            Eine Sparkline zeigt die Werte des Datenbereichs als kleines Diagramm direkt in der Zielzelle.
          </div>
        </>
      )}
    </Modal>
  );
}

/* ================================================================== */
/* Datenbereinigung                                                    */
/* ================================================================== */

export function CleanDialog(props: {
  initialRange: string;
  onApply: (range: string, ops: CleanOp[], hasHeader: boolean) => void;
  onClose: () => void;
}) {
  const [range, setRange] = useState(props.initialRange);
  const [hasHeader, setHasHeader] = useState(true);
  const [ops, setOps] = useState<CleanOp[]>(['trim', 'removeEmptyRows']);
  const toggle = (op: CleanOp) => setOps((cur) => (cur.includes(op) ? cur.filter((o) => o !== op) : [...cur, op]));
  return (
    <Modal
      title="Daten bereinigen"
      onClose={props.onClose}
      footer={
        <>
          <button className="n-btn" onClick={props.onClose}>
            Abbrechen
          </button>
          <button
            className="n-btn primary"
            disabled={!parseRangeBounds(range) || ops.length === 0}
            onClick={() => {
              props.onApply(range, ops, hasHeader);
              props.onClose();
            }}
          >
            Bereinigen
          </button>
        </>
      }
    >
      <div className="n-field">
        <label>Bereich</label>
        <input className="n-input" value={range} onChange={(e) => setRange(e.target.value.toUpperCase())} placeholder="z. B. A1:C100" />
      </div>
      <label className="check-row">
        <input type="checkbox" checked={hasHeader} onChange={(e) => setHasHeader(e.target.checked)} />
        Erste Zeile ist Kopfzeile (nicht bereinigen, nicht als Duplikat werten)
      </label>
      <div className="n-col">
        <label className="check-row">
          <input type="checkbox" checked={ops.includes('trim')} onChange={() => toggle('trim')} />
          Leerzeichen am Anfang und Ende entfernen
        </label>
        <label className="check-row">
          <input type="checkbox" checked={ops.includes('collapseSpaces')} onChange={() => toggle('collapseSpaces')} />
          Mehrfache Leerzeichen im Text zusammenfassen
        </label>
        <label className="check-row">
          <input type="checkbox" checked={ops.includes('removeDuplicates')} onChange={() => toggle('removeDuplicates')} />
          Doppelte Zeilen entfernen (erste behalten)
        </label>
        <label className="check-row">
          <input type="checkbox" checked={ops.includes('removeEmptyRows')} onChange={() => toggle('removeEmptyRows')} />
          Leere Zeilen entfernen und folgende Zeilen nachrücken
        </label>
      </div>
      <div className="n-small n-muted">Formeln werden nicht verändert. Die Bereinigung lässt sich mit „Rückgängig“ zurücknehmen.</div>
    </Modal>
  );
}

/* ================================================================== */
/* Blitzvorschau (Flash Fill)                                          */
/* ================================================================== */

export function FlashFillDialog(props: {
  wb: Workbook;
  sheetIndex: number;
  initialSourceRange: string;
  activeRef: string;
  onApply: (sourceRange: string, example: string, targetStart: string) => void;
  onClose: () => void;
}) {
  const [sourceRange, setSourceRange] = useState(props.initialSourceRange);
  const [example, setExample] = useState('');
  const [targetStart, setTargetStart] = useState(props.activeRef);
  const bounds = parseRangeBounds(sourceRange);
  const sources = useMemo(() => {
    if (!bounds) return [];
    const ctx = createContext(props.wb);
    const out: string[] = [];
    if (bounds.c1 === bounds.c2) {
      for (let r = bounds.r1; r <= Math.min(bounds.r2, bounds.r1 + 199); r++) {
        const v = evalCell(ctx, props.sheetIndex, bounds.c1, r);
        out.push(v.t === 'string' ? v.v : v.t === 'number' ? String(v.v) : '');
      }
    } else if (bounds.r1 === bounds.r2) {
      for (let c = bounds.c1; c <= Math.min(bounds.c2, bounds.c1 + 199); c++) {
        const v = evalCell(ctx, props.sheetIndex, c, bounds.r1);
        out.push(v.t === 'string' ? v.v : v.t === 'number' ? String(v.v) : '');
      }
    } else {
      for (let r = bounds.r1; r <= Math.min(bounds.r2, bounds.r1 + 49); r++) {
        const v = evalCell(ctx, props.sheetIndex, bounds.c1, r);
        out.push(v.t === 'string' ? v.v : v.t === 'number' ? String(v.v) : '');
      }
    }
    return out;
  }, [props.wb, props.sheetIndex, bounds?.c1, bounds?.c2, bounds?.r1, bounds?.r2]);
  const detected = useMemo(() => detectFlashFill(sources, example), [sources, example]);
  const preview = useMemo(() => {
    if (!detected) return [];
    return sources
      .filter((s) => s.trim() !== '')
      .slice(0, 6)
      .map((s) => detected.fill(s));
  }, [detected, sources]);

  return (
    <Modal
      title="Blitzvorschau (Flash Fill)"
      onClose={props.onClose}
      footer={
        <>
          <button className="n-btn" onClick={props.onClose}>
            Abbrechen
          </button>
          <button
            className="n-btn primary"
            disabled={!detected || !bounds || !refPos(targetStart)}
            onClick={() => {
              props.onApply(sourceRange, example, targetStart);
              props.onClose();
            }}
          >
            Vorschau anwenden
          </button>
        </>
      }
    >
      <div className="tool-form-grid">
        <div className="n-field">
          <label>Quellbereich (eine Spalte oder Zeile)</label>
          <input className="n-input" value={sourceRange} onChange={(e) => setSourceRange(e.target.value.toUpperCase())} placeholder="z. B. A2:A20" />
        </div>
        <div className="n-field">
          <label>Beispielwert (gewünschtes Ergebnis für den ersten Eintrag)</label>
          <input className="n-input" value={example} onChange={(e) => setExample(e.target.value)} placeholder="z. B. M. Mustermann" />
        </div>
        <div className="n-field">
          <label>Zielzelle (erste Ergebniszelle)</label>
          <input className="n-input" value={targetStart} onChange={(e) => setTargetStart(e.target.value.toUpperCase())} placeholder="z. B. B2" />
        </div>
      </div>
      {example.trim() === '' ? (
        <div className="n-small n-muted">
          Gib einen Quellbereich und ein Beispiel ein. NeroTabelle erkennt Muster wie Initialen, Groß-/Kleinschreibung, E-Mail-Adressen oder Datumsformate und füllt die Zielspalte.
        </div>
      ) : detected ? (
        <div className="hint-box ok">
          <div>
            Erkanntes Muster: <strong>{detected.pattern}</strong>
          </div>
          <div className="n-small n-mono">
            {preview.map((p, i) => (
              <div key={i}>{p}</div>
            ))}
          </div>
          <div className="n-small n-muted">Die Werte werden unterhalb der Zielzelle eingetragen (so viele Zeilen wie der Quellbereich hat).</div>
        </div>
      ) : (
        <div className="hint-box">Kein Muster erkannt. Prüfe, ob der Beispielwert aus dem ersten Quellwert ableitbar ist.</div>
      )}
    </Modal>
  );
}

/* ================================================================== */
/* AutoAusfüllen                                                       */
/* ================================================================== */

export function AutofillDialog(props: {
  initialRange: string;
  onApply: (range: string, direction: 'down' | 'right') => void;
  onClose: () => void;
}) {
  const [range, setRange] = useState(props.initialRange);
  const [direction, setDirection] = useState<'down' | 'right'>('down');
  return (
    <Modal
      title="AutoAusfüllen"
      onClose={props.onClose}
      footer={
        <>
          <button className="n-btn" onClick={props.onClose}>
            Abbrechen
          </button>
          <button
            className="n-btn primary"
            disabled={!parseRangeBounds(range)}
            onClick={() => {
              props.onApply(range, direction);
              props.onClose();
            }}
          >
            Ausfüllen
          </button>
        </>
      }
    >
      <div className="n-field">
        <label>Bereich inklusive der ersten beiden Startwerte</label>
        <input className="n-input" value={range} onChange={(e) => setRange(e.target.value.toUpperCase())} placeholder="z. B. A1:A10" />
      </div>
      <div className="n-row">
        <button className={`n-btn sm${direction === 'down' ? ' active' : ''}`} onClick={() => setDirection('down')}>
          Nach unten
        </button>
        <button className={`n-btn sm${direction === 'right' ? ' active' : ''}`} onClick={() => setDirection('right')}>
          Nach rechts
        </button>
      </div>
      <div className="n-small n-muted">
        Die ersten beiden Zellen jeder Spalte (bzw. Zeile) bilden das Muster: Zahlenreihen (1, 2 → 3, 4), Datumsreihen, Wochentage/Monate, Texte mit Nummer („Artikel 1“, „Artikel 2“) oder konstante Werte.
      </div>
    </Modal>
  );
}

/* ================================================================== */
/* Funktionsassistent                                                  */
/* ================================================================== */

export function FunctionAssistantDialog(props: {
  activeRef: string;
  onInsert: (formula: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'assistant' | 'catalog'>('assistant');
  const [description, setDescription] = useState('');
  const [result, setResult] = useState(formulaFromText(''));
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('Alle');
  const [selected, setSelected] = useState<FunctionInfo | null>(null);
  const list = useMemo(() => searchFunctions(search, category), [search, category]);

  return (
    <Modal
      title="Funktionsassistent"
      onClose={props.onClose}
      wide
      footer={
        <>
          <span className="n-small n-muted" style={{ marginRight: 'auto' }}>
            Ziel: Zelle {props.activeRef}
          </span>
          <button className="n-btn" onClick={props.onClose}>
            Schließen
          </button>
        </>
      }
    >
      <div className="n-row" style={{ marginBottom: 10 }}>
        <button className={`n-btn sm${tab === 'assistant' ? ' active' : ''}`} onClick={() => setTab('assistant')}>
          Beschreibung → Formel
        </button>
        <button className={`n-btn sm${tab === 'catalog' ? ' active' : ''}`} onClick={() => setTab('catalog')}>
          Funktionskatalog ({list.length})
        </button>
      </div>
      {tab === 'assistant' ? (
        <>
          <div className="n-field">
            <label>Beschreibe, was du berechnen möchtest</label>
            <input
              className="n-input"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="z. B. Summe von A1 bis A10"
              onKeyDown={(e) => {
                if (e.key === 'Enter') setResult(formulaFromText(description));
              }}
            />
          </div>
          <div className="n-row">
            <button className="n-btn" onClick={() => setResult(formulaFromText(description))}>
              Vorschlag erzeugen
            </button>
          </div>
          {result.ok ? (
            <div className="hint-box ok">
              <div>
                Vorschlag: <strong className="n-mono">{result.formula}</strong>
              </div>
              {result.explanation ? <div className="n-small n-muted">{result.explanation}</div> : null}
              <button
                className="n-btn sm primary"
                onClick={() => {
                  if (result.formula) props.onInsert(result.formula);
                  props.onClose();
                }}
              >
                In Zelle {props.activeRef} einfügen
              </button>
            </div>
          ) : (
            <div className="hint-box">
              <div className="n-small">{result.error}</div>
            </div>
          )}
          <div className="n-label">Beispiele</div>
          <div className="rule-list">
            {[
              'Summe von A1 bis A10',
              'Mittelwert B2:B20',
              'Wenn A1 größer 5 dann Ja sonst Nein',
              'Summe wenn A1:A10 größer 5',
              'Runden von A1 auf 2',
            ].map((ex) => (
              <div key={ex} className="rule-item">
                <span className="n-small n-grow">{ex}</span>
                <button
                  className="n-btn sm ghost"
                  onClick={() => {
                    setDescription(ex);
                    setResult(formulaFromText(ex));
                  }}
                >
                  Übernehmen
                </button>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="n-row">
            <input
              className="n-input n-grow"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Funktion suchen (deutsch oder englisch) …"
              aria-label="Funktion suchen"
            />
            <select className="n-select" value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Kategorie">
              {FUNCTION_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="fn-layout">
            <div className="fn-list">
              {list.map((f) => (
                <button
                  key={f.name}
                  className={`fn-item${selected?.name === f.name ? ' active' : ''}`}
                  onClick={() => setSelected(f)}
                >
                  <strong>{f.name}</strong>
                  <span className="n-small n-muted">{f.english}</span>
                </button>
              ))}
              {list.length === 0 ? <div className="n-small n-muted">Keine Funktion gefunden.</div> : null}
            </div>
            <div className="fn-detail">
              {selected ? (
                <>
                  <div className="fn-title">
                    {selected.name} <span className="n-small n-muted">({selected.english})</span>
                  </div>
                  <div className="n-small n-accent">{selected.category}</div>
                  <div className="n-mono n-small fn-syntax">{selected.syntax}</div>
                  <div>{selected.description}</div>
                  <button
                    className="n-btn sm primary"
                    onClick={() => {
                      props.onInsert(`=${selected.name}()`);
                      props.onClose();
                    }}
                  >
                    In Zelle {props.activeRef} einfügen
                  </button>
                </>
              ) : (
                <div className="n-small n-muted">Wähle links eine Funktion aus, um Syntax und Beschreibung zu sehen.</div>
              )}
            </div>
          </div>
        </>
      )}
    </Modal>
  );
}

/* ================================================================== */
/* Passwortschutz                                                      */
/* ================================================================== */

export function PasswordDialog(props: {
  mode: 'open' | 'save';
  fileName?: string;
  error?: string | null;
  busy?: boolean;
  onConfirm: (password: string) => void;
  onCancel: () => void;
}) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [localError, setLocalError] = useState('');
  const strength = passwordStrength(pw);
  const isSave = props.mode === 'save';

  const submit = () => {
    if (!pw) {
      setLocalError('Bitte ein Passwort eingeben.');
      return;
    }
    if (isSave && pw !== pw2) {
      setLocalError('Die Passwörter stimmen nicht überein.');
      return;
    }
    if (isSave && pw.length < 6) {
      setLocalError('Das Passwort muss mindestens 6 Zeichen lang sein.');
      return;
    }
    setLocalError('');
    props.onConfirm(pw);
  };

  return (
    <Modal
      title={isSave ? 'Arbeitsmappe mit Passwort speichern' : 'Geschützte Arbeitsmappe öffnen'}
      onClose={props.onCancel}
      footer={
        <>
          <button className="n-btn" onClick={props.onCancel}>
            Abbrechen
          </button>
          <button className="n-btn primary" disabled={!!props.busy} onClick={submit}>
            {props.busy ? 'Bitte warten …' : isSave ? 'Verschlüsselt speichern' : 'Entsperren'}
          </button>
        </>
      }
    >
      {props.fileName ? <div className="n-small n-muted n-mono">{props.fileName}</div> : null}
      <div className="n-field">
        <label>{isSave ? 'Passwort (mindestens 6 Zeichen)' : 'Passwort'}</label>
        <input
          className="n-input"
          type="password"
          autoFocus
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit();
          }}
          placeholder="Passwort"
        />
      </div>
      {isSave ? (
        <>
          <div className="n-field">
            <label>Passwort wiederholen</label>
            <input
              className="n-input"
              type="password"
              value={pw2}
              onChange={(e) => setPw2(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submit();
              }}
              placeholder="Passwort wiederholen"
            />
          </div>
          {pw ? (
            <div className="n-row">
              <span className="n-badge">{strength.label}</span>
              <span className="n-small n-muted">{strength.issues[0] ?? 'Starkes Passwort.'}</span>
            </div>
          ) : null}
          <div className="n-small n-muted">
            Die Datei wird lokal mit AES-256-GCM und PBKDF2 (150.000 Runden) verschlüsselt. Ohne Passwort kann sie nicht wiederhergestellt werden – es wird nirgendwo gespeichert.
          </div>
        </>
      ) : (
        <div className="n-small n-muted">
          Diese Arbeitsmappe ist verschlüsselt. Gib das Passwort ein, um sie lokal zu entsperren.
        </div>
      )}
      {localError || props.error ? <div className="hint-box err">{localError || props.error}</div> : null}
    </Modal>
  );
}

/* ================================================================== */
/* Blattoptionen                                                       */
/* ================================================================== */

export function SheetOptionsDialog(props: {
  sheet: SheetData;
  canMoveLeft: boolean;
  canMoveRight: boolean;
  onSave: (opts: { name: string; tabColor?: string; group?: string }) => void;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(props.sheet.name);
  const [colorOn, setColorOn] = useState(!!props.sheet.tabColor);
  const [tabColor, setTabColor] = useState(props.sheet.tabColor ?? '#00FF00');
  const [group, setGroup] = useState(props.sheet.group ?? '');
  return (
    <Modal
      title="Blattoptionen"
      onClose={props.onClose}
      footer={
        <>
          <button className="n-btn" onClick={props.onClose}>
            Abbrechen
          </button>
          <button
            className="n-btn primary"
            disabled={!name.trim()}
            onClick={() => {
              props.onSave({ name, tabColor: colorOn ? tabColor : undefined, group });
              props.onClose();
            }}
          >
            Speichern
          </button>
        </>
      }
    >
      <div className="tool-form-grid">
        <div className="n-field">
          <label>Blattname (max. 31 Zeichen)</label>
          <input className="n-input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="n-field">
          <label>Blattgruppe (optional, z. B. „Planung“)</label>
          <input className="n-input" value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Gruppenname" />
        </div>
      </div>
      <div className="n-row">
        <label className="check-row">
          <input type="checkbox" checked={colorOn} onChange={(e) => setColorOn(e.target.checked)} />
          Registerfarbe verwenden
        </label>
        <input
          type="color"
          className="color-input"
          value={tabColor}
          disabled={!colorOn}
          onChange={(e) => setTabColor(e.target.value)}
          aria-label="Registerfarbe"
        />
      </div>
      <div className="n-label">Blatt verwalten</div>
      <div className="n-row">
        <button className="n-btn sm" disabled={!props.canMoveLeft} onClick={() => props.onMove(-1)}>
          ◀ Nach links
        </button>
        <button className="n-btn sm" disabled={!props.canMoveRight} onClick={() => props.onMove(1)}>
          Nach rechts ▶
        </button>
        <button className="n-btn sm" onClick={props.onDuplicate}>
          Duplizieren
        </button>
        <button className="n-btn sm danger" onClick={props.onDelete}>
          Löschen
        </button>
      </div>
      <div className="n-small n-muted">
        Blattgruppen und Registerfarben dienen der Übersicht; zusammengehörige Blätter lassen sich so im Register schneller erkennen.
      </div>
    </Modal>
  );
}

export { colToLetters, formatValueWithStyle, autofillPreview };
