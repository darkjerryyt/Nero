import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SLIDE_H, SLIDE_W, type AssetMap, type Presentation, type Slide, type SlideElement, type SlideTheme } from '../types';
import { updateElementInSlide } from '../model';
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
}: CanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);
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
            background: slide.background || theme.bg,
            fontFamily: theme.bodyFont,
          }}
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) {
              if (editingId) onEditingChange(null);
              onSelect(null);
            }
          }}
        >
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
    </div>
  );
}

export { TextContent };
