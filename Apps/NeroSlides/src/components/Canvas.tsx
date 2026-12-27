import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SLIDE_H, SLIDE_W, type AssetMap, type InkElement, type Presentation, type Slide, type SlideElement, type SlideTheme } from '../types';
import { newInkElement, updateElementInSlide } from '../model';
import { ElementContent, TextContent } from './ElementContent';

interface CanvasProps {
  slide: Slide;
  theme: SlideTheme;
  assets: AssetMap;
  selectedId: string | null;
  editingId: string | null;
  onSelect: (id: string | null) => void;
  onEditingChange: (id: string | null) => void;
  beginTransaction: () => void;
  liveUpdate: (updater: (pres: Presentation) => Presentation) => void;
  masterElements?: SlideElement[];
  background?: string;
  drawMode?: boolean;
  drawColor?: string;
  drawWidth?: number;
  onAddInk?: (el: InkElement) => void;
}

type Corner = 'nw' | 'ne' | 'sw' | 'se';

function patchSlide(pres: Presentation, slideId: string, fn: (slide: Slide) => Slide): Presentation {
  let changed = false;
  const slides = pres.slides.map((s) => {
    if (s.id !== slideId) return s;
    const next = fn(s);
    if (next !== s) changed = true;
    return next;
  });
  return changed ? { ...pres, slides } : pres;
}

export function Canvas({
  slide,
  theme,
  assets,
  selectedId,
  editingId,
  onSelect,
  onEditingChange,
  beginTransaction,
  liveUpdate,
  masterElements,
  background,
  drawMode = false,
  drawColor,
  drawWidth = 6,
  onAddInk,
}: CanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);
  const [liveStroke, setLiveStroke] = useState<{ x: number; y: number }[] | null>(null);
  const drawRef = useRef<{ x: number; y: number }[] | null>(null);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const measure = () => {
      const rect = wrap.getBoundingClientRect();
      const pad = 28;
      const k = Math.min((rect.width - pad) / SLIDE_W, (rect.height - pad) / SLIDE_H);
      if (k > 0) setScale(Math.max(0.08, k));
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(wrap);
    }
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const toSlideCoords = useCallback((clientX: number, clientY: number) => {
    const surface = surfaceRef.current;
    if (!surface) return { x: 0, y: 0 };
    const rect = surface.getBoundingClientRect();
    return {
      x: (clientX - rect.left) / scaleRef.current,
      y: (clientY - rect.top) / scaleRef.current,
    };
  }, []);

  const startMove = useCallback(
    (e: React.PointerEvent, el: SlideElement) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.stopPropagation();
      onSelect(el.id);
      if (editingId === el.id) return;
      if (editingId) onEditingChange(null);
      beginTransaction();
      const start = toSlideCoords(e.clientX, e.clientY);
      const orig = { x: el.x, y: el.y };
      let moved = false;

      const onMove = (ev: PointerEvent) => {
        const cur = toSlideCoords(ev.clientX, ev.clientY);
        const dx = cur.x - start.x;
        const dy = cur.y - start.y;
        if (Math.abs(dx) + Math.abs(dy) > 1) moved = true;
        const nx = Math.round(orig.x + dx);
        const ny = Math.round(orig.y + dy);
        liveUpdate((pres) =>
          patchSlide(pres, slide.id, (s) =>
            updateElementInSlide(s, el.id, {
              x: Math.max(-el.w + 60, Math.min(SLIDE_W - 60, nx)),
              y: Math.max(-el.h + 30, Math.min(SLIDE_H - 30, ny)),
            }),
          ),
        );
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        void moved;
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [beginTransaction, editingId, liveUpdate, onEditingChange, onSelect, slide.id, toSlideCoords],
  );

  const startResize = useCallback(
    (e: React.PointerEvent, el: SlideElement, corner: Corner) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.stopPropagation();
      e.preventDefault();
      onSelect(el.id);
      beginTransaction();
      const start = toSlideCoords(e.clientX, e.clientY);
      const orig = { x: el.x, y: el.y, w: el.w, h: el.h };
      const MIN = 24;

      const onMove = (ev: PointerEvent) => {
        const cur = toSlideCoords(ev.clientX, ev.clientY);
        const dx = cur.x - start.x;
        const dy = cur.y - start.y;
        let { x, y, w, h } = orig;
        if (corner === 'nw' || corner === 'sw') {
          const nw = Math.max(MIN, orig.w - dx);
          x = orig.x + (orig.w - nw);
          w = nw;
        } else {
          w = Math.max(MIN, orig.w + dx);
        }
        if (corner === 'nw' || corner === 'ne') {
          const nh = Math.max(MIN, orig.h - dy);
          y = orig.y + (orig.h - nh);
          h = nh;
        } else {
          h = Math.max(MIN, orig.h + dy);
        }
        liveUpdate((pres) =>
          patchSlide(pres, slide.id, (s) =>
            updateElementInSlide(s, el.id, {
              x: Math.round(x),
              y: Math.round(y),
              w: Math.round(w),
              h: Math.round(h),
            }),
          ),
        );
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [beginTransaction, liveUpdate, onSelect, slide.id, toSlideCoords],
  );

  const selected = selectedId ? slide.elements.find((el) => el.id === selectedId) ?? null : null;
  const handleSize = 14 / scale;
  const borderW = 2 / scale;

  const startDraw = useCallback(
    (e: React.PointerEvent) => {
      if (!drawMode || !onAddInk) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.stopPropagation();
      e.preventDefault();
      const first = toSlideCoords(e.clientX, e.clientY);
      const pts: { x: number; y: number }[] = [first];
      drawRef.current = pts;
      setLiveStroke(pts.slice());
      const color = drawColor || theme.accent;
      const width = Math.max(1, drawWidth || 6);
      const onMove = (ev: PointerEvent) => {
        const p = toSlideCoords(ev.clientX, ev.clientY);
        const last = pts[pts.length - 1];
        if (last && Math.hypot(p.x - last.x, p.y - last.y) < 1.2) return;
        pts.push(p);
        setLiveStroke(pts.slice());
      };
      const finish = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        drawRef.current = null;
        setLiveStroke(null);
        const all = pts.slice(0, 4000);
        if (!all.length) return;
        const pad = Math.ceil(width / 2);
        let minX = Math.min(...all.map((p) => p.x));
        let maxX = Math.max(...all.map((p) => p.x));
        let minY = Math.min(...all.map((p) => p.y));
        let maxY = Math.max(...all.map((p) => p.y));
        minX -= pad;
        minY -= pad;
        maxX += pad;
        maxY += pad;
        if (maxX - minX < 16) maxX = minX + 16;
        if (maxY - minY < 16) maxY = minY + 16;
        const w = Math.max(8, Math.round(maxX - minX));
        const h = Math.max(8, Math.round(maxY - minY));
        const points = all.map((p) => ({
          x: Math.max(0, Math.min(1, (p.x - minX) / w)),
          y: Math.max(0, Math.min(1, (p.y - minY) / h)),
        }));
        const el = newInkElement(theme, {
          x: Math.round(minX),
          y: Math.round(minY),
          w,
          h,
          points,
          color,
          strokeWidth: width,
        });
        onAddInk(el);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
    },
    [drawColor, drawMode, drawWidth, onAddInk, theme, toSlideCoords],
  );

  const liveMinX = liveStroke && liveStroke.length ? Math.min(...liveStroke.map((p) => p.x)) : 0;
  const liveMinY = liveStroke && liveStroke.length ? Math.min(...liveStroke.map((p) => p.y)) : 0;
  const liveMaxX = liveStroke && liveStroke.length ? Math.max(...liveStroke.map((p) => p.x)) : 0;
  const liveMaxY = liveStroke && liveStroke.length ? Math.max(...liveStroke.map((p) => p.y)) : 0;

  return (
    <div ref={wrapRef} className="canvas-wrap">
      <div
        ref={surfaceRef}
        className="slide-surface"
        style={{ width: SLIDE_W * scale, height: SLIDE_H * scale }}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) {
            if (editingId) onEditingChange(null);
            onSelect(null);
          }
        }}
      >
        <div
          className="slide-inner"
          style={{
            width: SLIDE_W,
            height: SLIDE_H,
            transform: `scale(${scale})`,
            background: background || slide.background || theme.bg,
            fontFamily: theme.bodyFont,
          }}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              if (editingId) onEditingChange(null);
              onSelect(null);
            }
          }}
        >
          {masterElements && masterElements.length > 0 && (
            <div className="canvas-master-layer" aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 0 }}>
              {masterElements.map((el) => (
                <div
                  key={el.id}
                  style={{
                    position: 'absolute',
                    left: el.x,
                    top: el.y,
                    width: el.w,
                    height: el.h,
                    opacity: el.opacity ?? 1,
                    transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
                    transformOrigin: 'center center',
                  }}
                >
                  <ElementContent el={el} theme={theme} assets={assets} />
                </div>
              ))}
            </div>
          )}
          {slide.elements.map((el) => {
            const isEditing = editingId === el.id && el.kind === 'text';
            return (
              <div
                key={el.id}
                className={`el-box${selectedId === el.id ? ' selected' : ''}`}
                data-el-id={el.id}
                style={{
                  position: 'absolute',
                  left: el.x,
                  top: el.y,
                  width: el.w,
                  height: el.h,
                  opacity: el.opacity ?? 1,
                  transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
                  transformOrigin: 'center center',
                }}
                onPointerDown={(e) => {
                  if (isEditing) {
                    e.stopPropagation();
                    return;
                  }
                  startMove(e, el);
                }}
                onDoubleClick={(e) => {
                  if (el.kind === 'text') {
                    e.stopPropagation();
                    onSelect(el.id);
                    beginTransaction();
                    onEditingChange(el.id);
                  }
                }}
              >
                {isEditing && el.kind === 'text' ? (
                  <textarea
                    className="el-text-editor"
                    autoFocus
                    spellCheck
                    value={el.text}
                    onPointerDown={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      const value = e.target.value;
                      liveUpdate((pres) =>
                        patchSlide(pres, slide.id, (s) => updateElementInSlide(s, el.id, { text: value })),
                      );
                    }}
                    onBlur={() => onEditingChange(null)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        (e.target as HTMLTextAreaElement).blur();
                      }
                    }}
                    style={{
                      width: '100%',
                      height: '100%',
                      resize: 'none',
                      border: 'none',
                      outline: 'none',
                      background: 'rgba(0,0,0,0.12)',
                      margin: 0,
                      padding: '6px 8px',
                      boxSizing: 'border-box',
                      color: el.color,
                      fontFamily: el.fontFamily || theme.bodyFont,
                      fontSize: el.fontSize,
                      fontWeight: el.bold ? 700 : 400,
                      fontStyle: el.italic ? 'italic' : 'normal',
                      textDecoration: el.underline ? 'underline' : 'none',
                      textAlign: el.align,
                      lineHeight: 1.25,
                      overflow: 'hidden',
                    }}
                  />
                ) : (
                  <div style={{ width: '100%', height: '100%' }}>
                    <ElementContent el={el} theme={theme} assets={assets} />
                  </div>
                )}
              </div>
            );
          })}

          {drawMode && (
            <div
              className="canvas-draw-layer"
              style={{ position: 'absolute', inset: 0, zIndex: 80, cursor: 'crosshair' }}
              onPointerDown={startDraw}
            >
              {liveStroke && liveStroke.length > 0 && (
                <svg
                  style={{ position: 'absolute', left: liveMinX, top: liveMinY, width: Math.max(1, liveMaxX - liveMinX), height: Math.max(1, liveMaxY - liveMinY), overflow: 'visible', pointerEvents: 'none' }}
                  width={Math.max(1, liveMaxX - liveMinX)}
                  height={Math.max(1, liveMaxY - liveMinY)}
                >
                  {liveStroke.length === 1 ? (
                    <circle cx={liveStroke[0].x - liveMinX} cy={liveStroke[0].y - liveMinY} r={Math.max(1, drawWidth / 2)} fill={drawColor || theme.accent} />
                  ) : (
                    <polyline
                      points={liveStroke.map((p) => `${(p.x - liveMinX).toFixed(2)},${(p.y - liveMinY).toFixed(2)}`).join(' ')}
                      fill="none"
                      stroke={drawColor || theme.accent}
                      strokeWidth={Math.max(1, drawWidth)}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                </svg>
              )}
            </div>
          )}

          {selected && selectedId !== editingId && (
            <div
              className="selection-frame"
              style={{
                position: 'absolute',
                left: selected.x,
                top: selected.y,
                width: selected.w,
                height: selected.h,
                border: `${borderW}px solid var(--accent)`,
                boxShadow: '0 0 0 1px rgba(0,0,0,0.35)',
                pointerEvents: 'none',
                transform: selected.rotation ? `rotate(${selected.rotation}deg)` : undefined,
                transformOrigin: 'center center',
                zIndex: 50,
              }}
            >
              {(['nw', 'ne', 'sw', 'se'] as Corner[]).map((corner) => (
                <div
                  key={corner}
                  className={`resize-handle handle-${corner}`}
                  style={{
                    position: 'absolute',
                    width: handleSize,
                    height: handleSize,
                    background: 'var(--accent)',
                    border: `${Math.max(1, 1.5 / scale)}px solid #04130b`,
                    borderRadius: 3 / scale,
                    pointerEvents: 'auto',
                    left: corner.includes('w') ? -handleSize / 2 - borderW / 2 : undefined,
                    right: corner.includes('e') ? -handleSize / 2 - borderW / 2 : undefined,
                    top: corner.includes('n') ? -handleSize / 2 - borderW / 2 : undefined,
                    bottom: corner.includes('s') ? -handleSize / 2 - borderW / 2 : undefined,
                    cursor: corner === 'nw' || corner === 'se' ? 'nwse-resize' : 'nesw-resize',
                  }}
                  onPointerDown={(e) => startResize(e, selected, corner)}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      {slide.elements.length === 0 && (
        <div className="canvas-hint">Leere Folie – Elemente über die Werkzeugleiste hinzufügen.</div>
      )}
      {editingId && slide.elements.some((e) => e.id === editingId && e.kind === 'text') && (
        <div className="canvas-edit-hint">Text bearbeiten · Esc beendet die Eingabe</div>
      )}
      {drawMode && (
        <div className="canvas-edit-hint">Freihandstift aktiv · auf der Folie zeichnen · Esc beendet den Stift</div>
      )}
    </div>
  );
}

export { TextContent };
