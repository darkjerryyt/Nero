import React, { useEffect, useMemo, useRef, useState } from 'react';
import { chartToSvg } from '@nero/platform';
import type { SheetChart, Workbook } from '../types';
import { cellRef, colToLetters, rangeText } from '../core/address';
import { evalCell, type EvalContext } from '../core/engine';
import { formatValueWithStyle } from '../core/values';
import { hexToRgba } from '../core/workbook';
import { buildSparklineSvg, sparklineValues } from '../core/analysis';

export const ROW_HEADER_W = 48;
export const COL_HEADER_H = 30;
export const DEFAULT_COL_W = 112;
export const DEFAULT_ROW_H = 26;

export interface EditingState {
  col: number;
  row: number;
  value: string;
  selectAll?: boolean;
  source?: 'cell' | 'bar';
}

interface GridProps {
  wb: Workbook;
  ctx: EvalContext;
  sheetIndex: number;
  anchor: { col: number; row: number };
  focus: { col: number; row: number };
  onSelect: (col: number, row: number, extend: boolean) => void;
  editing: EditingState | null;
  onEditingValue: (value: string) => void;
  onCommitEdit: (moveDx?: number, moveDy?: number) => void;
  onCancelEdit: () => void;
  onStartEdit: (col: number, row: number, initial?: string) => void;
  onColWidth: (col: number, width: number) => void;
  onRowHeight: (row: number, height: number) => void;
  conditional: Map<string, { bg?: string; color?: string }>;
  onChartMove: (id: string, x: number, y: number) => void;
  onChartResize: (id: string, w: number, h: number) => void;
  onChartDelete: (id: string) => void;
  onChartExport: (chart: SheetChart, format: 'json' | 'svg' | 'png') => void;
  onChartEdit: (chart: SheetChart) => void;
}

interface MergedInfo {
  c1: number;
  r1: number;
  c2: number;
  r2: number;
  owner: boolean;
}

function ChartBox(props: {
  chart: SheetChart;
  onMove: (x: number, y: number) => void;
  onResize: (w: number, h: number) => void;
  onDelete: () => void;
  onExport: (format: 'json' | 'svg' | 'png') => void;
  onEdit: () => void;
}) {
  const { chart } = props;
  const [live, setLive] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const dragRef = useRef<{ mode: 'move' | 'resize'; startX: number; startY: number; base: { x: number; y: number; w: number; h: number } } | null>(null);

  const startDrag = (mode: 'move' | 'resize') => (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.stopPropagation();
    e.preventDefault();
    const base = { x: chart.x, y: chart.y, w: chart.w, h: chart.h };
    dragRef.current = { mode, startX: e.clientX, startY: e.clientY, base };
    setLive(base);
    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = ev.clientX - d.startX;
      const dy = ev.clientY - d.startY;
      if (d.mode === 'move') {
        setLive({ ...d.base, x: Math.max(0, Math.round(d.base.x + dx)), y: Math.max(0, Math.round(d.base.y + dy)) });
      } else {
        setLive({
          ...d.base,
          w: Math.max(220, Math.round(d.base.w + dx)),
          h: Math.max(160, Math.round(d.base.h + dy)),
        });
      }
    };
    const onUp = () => {
      const d = dragRef.current;
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setLive((cur) => {
        if (d && cur) {
          if (d.mode === 'move') props.onMove(cur.x, cur.y);
          else props.onResize(cur.w, cur.h);
        }
        return null;
      });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const pos = live ?? { x: chart.x, y: chart.y, w: chart.w, h: chart.h };
  const svg = useMemo(
    () => chartToSvg(chart.spec, { width: Math.max(160, pos.w - 16), height: Math.max(120, pos.h - 46) }),
    [chart.spec, pos.w, pos.h],
  );

  return (
    <div
      className="chart-box"
      style={{ left: pos.x, top: pos.y, width: pos.w, height: pos.h }}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div className="chart-box-head" onPointerDown={startDrag('move')}>
        <span className="chart-box-title">{chart.spec.title || 'Diagramm'}</span>
        <div className="chart-box-actions">
          <button className="chart-mini" title="Diagramm bearbeiten" onClick={props.onEdit}>
            ✎
          </button>
          <button className="chart-mini" title="Als .nerochart.json exportieren" onClick={() => props.onExport('json')}>
            JSON
          </button>
          <button className="chart-mini" title="Als SVG exportieren" onClick={() => props.onExport('svg')}>
            SVG
          </button>
          <button className="chart-mini" title="Als PNG exportieren" onClick={() => props.onExport('png')}>
            PNG
          </button>
          <button className="chart-mini danger" title="Diagramm löschen" onClick={props.onDelete}>
            ✕
          </button>
        </div>
      </div>
      <div className="chart-box-body" style={{ color: 'var(--text)' }} dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="chart-resize" title="Größe ändern" onPointerDown={startDrag('resize')} />
    </div>
  );
}

export default function Grid(props: GridProps) {
  const { wb, ctx, sheetIndex, anchor, focus, editing } = props;
  const sheet = wb.sheets[sheetIndex];
  const scrollRef = useRef<HTMLDivElement>(null);
  const editingRef = useRef<HTMLInputElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [scrollLeft, setScrollLeft] = useState(0);
  const draggingRef = useRef<{ col: number; row: number } | null>(null);
  const [resize, setResize] = useState<{ type: 'col' | 'row'; index: number; size: number } | null>(null);
  const skipBlurRef = useRef(false);

  useEffect(() => {
    if (editing && editingRef.current && editing.source !== 'bar') {
      const el = editingRef.current;
      el.focus();
      if (editing.selectAll) el.select();
      else {
        const len = el.value.length;
        try {
          el.setSelectionRange(len, len);
        } catch {
          /* ignore */
        }
      }
    }
  }, [editing?.col, editing?.row, editing?.selectAll, editing?.source]);

  useEffect(() => {
    const onUp = () => {
      draggingRef.current = null;
    };
    window.addEventListener('pointerup', onUp);
    return () => window.removeEventListener('pointerup', onUp);
  }, []);

  const { xPos, colW, yPos, rowH, visibleRows, totalW, totalH } = useMemo(() => {
    let maxRow = -1;
    let maxCol = -1;
    for (const addr of Object.keys(sheet.cells)) {
      const m = /^([A-Z]+)(\d+)$/.exec(addr);
      if (!m) continue;
      let col = 0;
      for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
      col -= 1;
      const row = Number(m[2]) - 1;
      if (row > maxRow) maxRow = row;
      if (col > maxCol) maxCol = col;
    }
    for (const mg of sheet.merges) {
      maxRow = Math.max(maxRow, mg.r2);
      maxCol = Math.max(maxCol, mg.c2);
    }
    const renderRows = Math.min(400, Math.max(80, maxRow + 31));
    const renderCols = Math.min(60, Math.max(26, maxCol + 8));
    const hidden = new Set(sheet.hiddenRows);
    const cw: number[] = [];
    const xp: number[] = [0];
    for (let c = 0; c < renderCols; c++) {
      const w = sheet.colWidths[String(c)] ?? DEFAULT_COL_W;
      cw.push(w);
      xp.push(xp[c] + w);
    }
    const rh: number[] = [];
    const yp: number[] = new Array(renderRows + 1).fill(0);
    const vis: number[] = [];
    let y = 0;
    for (let r = 0; r < renderRows; r++) {
      const h = hidden.has(r) ? 0 : sheet.rowHeights[String(r)] ?? DEFAULT_ROW_H;
      rh.push(h);
      yp[r] = y;
      if (h > 0) vis.push(r);
      y += h;
    }
    yp[renderRows] = y;
    return {
      xPos: xp,
      colW: cw,
      yPos: yp,
      rowH: rh,
      visibleRows: vis,
      totalW: xp[renderCols],
      totalH: y,
    };
  }, [sheet]);

  const mergedMap = useMemo(() => {
    const map = new Map<string, MergedInfo>();
    for (const m of sheet.merges) {
      for (let r = m.r1; r <= m.r2; r++) {
        for (let c = m.c1; c <= m.c2; c++) {
          map.set(cellRef(c, r), { c1: m.c1, r1: m.r1, c2: m.c2, r2: m.r2, owner: c === m.c1 && r === m.r1 });
        }
      }
    }
    return map;
  }, [sheet.merges]);

  const selC1 = Math.min(anchor.col, focus.col);
  const selC2 = Math.max(anchor.col, focus.col);
  const selR1 = Math.min(anchor.row, focus.row);
  const selR2 = Math.max(anchor.row, focus.row);

  const startResize = (type: 'col' | 'row', index: number) => (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const start = type === 'col' ? e.clientX : e.clientY;
    const baseSize = type === 'col' ? colW[index] ?? DEFAULT_COL_W : rowH[index] ?? DEFAULT_ROW_H;
    setResize({ type, index, size: baseSize });
    const onMove = (ev: PointerEvent) => {
      const delta = (type === 'col' ? ev.clientX : ev.clientY) - start;
      const size = Math.max(type === 'col' ? 36 : 16, Math.round(baseSize + delta));
      setResize({ type, index, size });
    };
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const delta = (type === 'col' ? ev.clientX : ev.clientY) - start;
      const size = Math.max(type === 'col' ? 36 : 16, Math.round(baseSize + delta));
      setResize(null);
      if (type === 'col') props.onColWidth(index, size);
      else props.onRowHeight(index, size);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleCellPointerDown = (c: number, r: number) => (e: React.PointerEvent) => {
    if (e.button === 2) return;
    e.preventDefault();
    let cc = c;
    let rr = r;
    const m = mergedMap.get(cellRef(c, r));
    if (m && !m.owner) {
      cc = m.c1;
      rr = m.r1;
    }
    draggingRef.current = { col: cc, row: rr };
    props.onSelect(cc, rr, e.shiftKey);
  };

  const handleCellPointerEnter = (c: number, r: number) => () => {
    if (!draggingRef.current) return;
    if (c === anchor.col && r === anchor.row) return;
    props.onSelect(c, r, true);
  };

  const freezeR = Math.max(0, Math.min(sheet.freezeRows || 0, visibleRows.length));
  const freezeC = Math.max(0, Math.min(sheet.freezeCols || 0, colW.length));
  const frozenHeight = freezeR > 0 ? yPos[freezeR] ?? 0 : 0;
  const frozenWidth = freezeC > 0 ? xPos[freezeC] ?? 0 : 0;

  const sparkSvgs = useMemo(() => {
    const map = new Map<string, string>();
    for (const sp of sheet.sparklines || []) {
      const values = sparklineValues(wb, sheetIndex, sp.range);
      map.set(sp.cell.toUpperCase(), buildSparklineSvg(values, sp.kind === 'bar' ? 'bar' : 'line', 84, 20));
    }
    return map;
  }, [wb, sheetIndex, sheet.sparklines]);

  const renderCell = (c: number, r: number, keyPrefix = ''): React.ReactNode => {
    const w = colW[c] ?? DEFAULT_COL_W;
    const addr = cellRef(c, r);
    const merge = mergedMap.get(addr);
    if (merge && !merge.owner) return null;
    const cell = sheet.cells[addr];
    const style = cell?.style;
    const v = evalCell(ctx, sheetIndex, c, r);
    const isMergedOwner = !!merge && merge.owner;
    const width = isMergedOwner ? (xPos[merge.c2 + 1] ?? xPos[c] + w) - xPos[c] : w;
    const height = isMergedOwner ? (yPos[merge.r2 + 1] ?? yPos[r] + (rowH[r] ?? DEFAULT_ROW_H)) - yPos[r] : rowH[r] ?? DEFAULT_ROW_H;
    const selectedRow = r >= selR1 && r <= selR2;
    const inSel = mergedMap.has(addr)
      ? isMergedOwner && selectedRow && c >= selC1 && c <= selC2
      : c >= selC1 && c <= selC2 && selectedRow;
    const active = c === anchor.col && r === anchor.row;
    const cond = props.conditional.get(addr);
    const isEditingCell = !!editing && editing.col === c && editing.row === r;

    const text = formatValueWithStyle(v, style);
    const align = style?.align ?? (v.t === 'number' ? 'right' : v.t === 'boolean' || v.t === 'error' ? 'center' : 'left');
    const locked = !!sheet.protected && style?.locked !== false;

    const css: React.CSSProperties = {
      left: xPos[c],
      top: yPos[r],
      width: Math.max(0, width - 1),
      height: Math.max(0, height - 1),
      textAlign: align,
      fontWeight: style?.bold ? 700 : undefined,
      fontStyle: style?.italic ? 'italic' : undefined,
      textDecoration: style?.underline ? 'underline' : undefined,
      color: cond?.color ?? style?.color,
      background: cond?.bg ?? style?.bg ?? undefined,
      whiteSpace: style?.wrap ? 'pre-wrap' : 'nowrap',
      justifyContent: align === 'right' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start',
      alignItems: style?.valign === 'top' ? 'flex-start' : style?.valign === 'middle' ? 'center' : 'flex-end',
    };
    if (style?.border && style.border !== 'none') {
      if (style.border === 'bottom') css.borderBottom = '1px solid var(--border-strong)';
      else if (style.border === 'top') css.borderTop = '1px solid var(--border-strong)';
      else if (style.border === 'left') css.borderLeft = '1px solid var(--border-strong)';
      else if (style.border === 'right') css.borderRight = '1px solid var(--border-strong)';
      else css.boxShadow = 'inset 0 0 0 1px var(--border-strong)';
    }
    const cls = [
      'grid-cell',
      inSel ? 'in-sel' : '',
      active ? 'active-cell' : '',
      v.t === 'error' ? 'cell-error' : '',
      v.t === 'number' ? 'cell-num' : '',
      isMergedOwner ? 'merged' : '',
      locked ? 'cell-locked' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const sparkSvg = sparkSvgs.get(addr.toUpperCase());

    return (
      <div
        key={`${keyPrefix}${addr}`}
        className={cls}
        style={css}
        data-ref={addr}
        title={locked ? 'Zelle ist geschützt' : undefined}
        onPointerDown={handleCellPointerDown(c, r)}
        onPointerEnter={handleCellPointerEnter(c, r)}
        onDoubleClick={(e) => {
          e.preventDefault();
          props.onStartEdit(c, r);
        }}
      >
        {sparkSvg ? (
          <span
            className="cell-spark"
            aria-label={sparkSvg ? 'Sparkline' : undefined}
            dangerouslySetInnerHTML={{ __html: sparkSvg }}
          />
        ) : null}
        {text}
        {isEditingCell && editing ? (
          <input
            ref={editingRef}
            className="cell-input"
            style={{ textAlign: align as React.CSSProperties['textAlign'] }}
            value={editing.value}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => props.onEditingValue(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                props.onCommitEdit(0, e.shiftKey ? -1 : 1);
              } else if (e.key === 'Tab') {
                e.preventDefault();
                props.onCommitEdit(e.shiftKey ? -1 : 1, 0);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                skipBlurRef.current = true;
                props.onCancelEdit();
              }
            }}
            onBlur={() => {
              if (skipBlurRef.current) {
                skipBlurRef.current = false;
                return;
              }
              props.onCommitEdit();
            }}
          />
        ) : null}
      </div>
    );
  };

  const colStart = Math.max(0, 0);
  const editPos = editing ? { x: xPos[editing.col] ?? 0, y: yPos[editing.row] ?? 0, w: colW[editing.col] ?? DEFAULT_COL_W } : null;

  return (
    <div className="grid-wrap">
      <div
        className="grid-scroll"
        ref={scrollRef}
        onScroll={(e) => {
          setScrollTop((e.target as HTMLDivElement).scrollTop);
          setScrollLeft((e.target as HTMLDivElement).scrollLeft);
        }}
      >
        <div className="grid-canvas" style={{ width: totalW + ROW_HEADER_W, height: totalH + COL_HEADER_H }}>
          <div className="grid-col-headers" style={{ paddingLeft: ROW_HEADER_W, height: COL_HEADER_H }}>
            {colW.map((w, c) => (
              <div
                key={c}
                className={`grid-col-header${c >= selC1 && c <= selC2 ? ' hl' : ''}`}
                style={{ width: w, height: COL_HEADER_H }}
                onPointerDown={(e) => {
                  e.preventDefault();
                  draggingRef.current = null;
                  props.onSelect(c, 0, false);
                }}
              >
                {colToLetters(c)}
                <span className="col-resize" onPointerDown={startResize('col', c)} />
              </div>
            ))}
          </div>
          <div className="grid-cells" style={{ marginLeft: ROW_HEADER_W, width: totalW, height: totalH }}>
            {visibleRows.flatMap((r) =>
              colW.map((_w, c) => {
                if (r < freezeR || c < freezeC) return null;
                return renderCell(c, r);
              }),
            )}
            {/* Diagramme als Overlay */}
            {sheet.charts.map((chart) => (
              <ChartBox
                key={chart.id}
                chart={chart}
                onMove={(x, y) => props.onChartMove(chart.id, x, y)}
                onResize={(w, h) => props.onChartResize(chart.id, w, h)}
                onDelete={() => props.onChartDelete(chart.id)}
                onExport={(f) => props.onChartExport(chart, f)}
                onEdit={() => props.onChartEdit(chart)}
              />
            ))}
          </div>
        </div>
      </div>
      {/* Zeilenköpfe (fixiert links) */}
      <div className="grid-row-headers" style={{ top: COL_HEADER_H, width: ROW_HEADER_W }}>
        <div style={{ position: 'absolute', left: 0, top: 0, right: 0, height: totalH, transform: `translateY(${-scrollTop}px)` }}>
          {visibleRows.map((r) => (
            <div
              key={r}
              className={`grid-row-header${r >= selR1 && r <= selR2 ? ' hl' : ''}`}
              style={{ top: yPos[r], height: rowH[r] ?? DEFAULT_ROW_H, width: ROW_HEADER_W }}
              onPointerDown={(e) => {
                e.preventDefault();
                draggingRef.current = null;
                props.onSelect(0, r, false);
              }}
            >
              {r + 1}
              <span className="row-resize" onPointerDown={startResize('row', r)} />
            </div>
          ))}
        </div>
      </div>
      <div className="grid-corner" style={{ width: ROW_HEADER_W, height: COL_HEADER_H }} />
      {/* Fixierte Zeilen (oben) */}
      {freezeR > 0 ? (
        <div
          className="grid-freeze grid-freeze-rows"
          style={{ left: ROW_HEADER_W, top: COL_HEADER_H, height: frozenHeight, right: 0 }}
        >
          <div style={{ position: 'absolute', left: 0, top: 0, width: totalW, height: frozenHeight, transform: `translateX(${-scrollLeft}px)` }}>
            {visibleRows
              .filter((r) => r < freezeR)
              .flatMap((r) => colW.map((_w, c) => renderCell(c, r, 'fr-')).filter(Boolean))}
          </div>
        </div>
      ) : null}
      {/* Fixierte Spalten (links) */}
      {freezeC > 0 ? (
        <div
          className="grid-freeze grid-freeze-cols"
          style={{ left: ROW_HEADER_W, top: COL_HEADER_H, width: frozenWidth, bottom: 0 }}
        >
          <div style={{ position: 'absolute', left: 0, top: 0, width: frozenWidth, height: totalH, transform: `translateY(${-scrollTop}px)` }}>
            {visibleRows
              .filter((r) => r >= freezeR)
              .flatMap((r) => colW.slice(0, freezeC).map((_w, c) => renderCell(c, r, 'fc-')).filter(Boolean))}
          </div>
        </div>
      ) : null}
      {/* Fixierte Ecke (oben links) */}
      {freezeR > 0 && freezeC > 0 ? (
        <div
          className="grid-freeze grid-freeze-corner"
          style={{ left: ROW_HEADER_W, top: COL_HEADER_H, width: frozenWidth, height: frozenHeight }}
        >
          <div style={{ position: 'absolute', left: 0, top: 0, width: frozenWidth, height: frozenHeight }}>
            {visibleRows
              .filter((r) => r < freezeR)
              .flatMap((r) => colW.slice(0, freezeC).map((_w, c) => renderCell(c, r, 'fx-')).filter(Boolean))}
          </div>
        </div>
      ) : null}
      {resize ? (
        <div className="grid-resize-hint">
          {resize.type === 'col' ? `Spalte ${colToLetters(resize.index)}: ${resize.size} px` : `Zeile ${resize.index + 1}: ${resize.size} px`}
        </div>
      ) : null}
      {/* unsichtbarer Anker für Komponententests/Debug */}
      <div style={{ display: 'none' }} data-selection={rangeText(selC1, selR1, selC2, selR2)} data-edit-pos={editPos ? '1' : '0'} data-start-col={colStart} data-px={hexToRgba('#00FF00', 0.1)} />
    </div>
  );
}
