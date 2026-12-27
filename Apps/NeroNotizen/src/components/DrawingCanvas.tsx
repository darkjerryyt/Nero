import { useCallback, useEffect, useRef, useState } from 'react';
import { uid } from '@nero/platform';
import { eraseStrokesNearPath } from '../model/eraser';
import type { ShapeKind, Stroke, StrokePoint } from '../model/types';
import { PAGE_H, PAGE_W } from '../model/types';

interface Props {
  strokes: Stroke[];
  tool: 'select' | 'pen' | 'highlighter' | 'shape' | 'eraser';
  shapeKind: ShapeKind;
  color: string;
  width: number;
  onAddStroke: (stroke: Stroke) => void;
  onEraseStart: () => void;
  onEraseMove: (strokes: Stroke[]) => void;
}

const ERASER_RADIUS = 12;

function arrowHeadPath(a: StrokePoint, b: StrokePoint, width: number): string {
  const angle = Math.atan2(b.y - a.y, b.x - a.x);
  const len = Math.max(12, width * 3.2);
  const spread = Math.PI / 7;
  const p1 = { x: b.x - len * Math.cos(angle - spread), y: b.y - len * Math.sin(angle - spread) };
  const p2 = { x: b.x - len * Math.cos(angle + spread), y: b.y - len * Math.sin(angle + spread) };
  return `M${p1.x.toFixed(1)} ${p1.y.toFixed(1)} L${b.x.toFixed(1)} ${b.y.toFixed(1)} L${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
}

function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke): void {
  const pts = s.points;
  if (!pts.length) return;
  ctx.save();
  if (s.tool === 'shape') {
    if (pts.length < 2) {
      ctx.restore();
      return;
    }
    const a = pts[0];
    const b = pts[pts.length - 1];
    ctx.globalAlpha = 1;
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    switch (s.shape) {
      case 'rect': {
        const x = Math.min(a.x, b.x);
        const y = Math.min(a.y, b.y);
        const w = Math.max(1, Math.abs(b.x - a.x));
        const h = Math.max(1, Math.abs(b.y - a.y));
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.stroke();
        break;
      }
      case 'ellipse': {
        const cx = (a.x + b.x) / 2;
        const cy = (a.y + b.y) / 2;
        const rx = Math.max(0.5, Math.abs(b.x - a.x) / 2);
        const ry = Math.max(0.5, Math.abs(b.y - a.y) / 2);
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        break;
      }
      case 'arrow': {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        const head = new Path2D(arrowHeadPath(a, b, s.width));
        ctx.stroke(head);
        break;
      }
      case 'line':
      default: {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        break;
      }
    }
    ctx.restore();
    return;
  }
  ctx.globalAlpha = s.tool === 'highlighter' ? 0.35 : 1;
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  ctx.lineWidth = s.tool === 'highlighter' ? s.width * 2.2 : s.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (pts.length === 1) {
    ctx.beginPath();
    ctx.arc(pts[0].x, pts[0].y, Math.max(0.8, ctx.lineWidth / 2), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length - 1; i++) {
    const midX = (pts[i].x + pts[i + 1].x) / 2;
    const midY = (pts[i].y + pts[i + 1].y) / 2;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
  ctx.restore();
}

/**
 * Zeichenebene der Seite: deckt die gesamte Seite ab und zeichnet alle Striche/Formen.
 * Im Zeichenmodus fängt sie Pointer-Events (Maus, Finger, Stift) ab.
 */
export default function DrawingCanvas({ strokes, tool, shapeKind, color, width, onAddStroke, onEraseStart, onEraseMove }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [draft, setDraft] = useState<Stroke | null>(null);
  const draftRef = useRef<Stroke | null>(null);
  const erasingRef = useRef(false);
  const eraseStrokesRef = useRef<Stroke[]>([]);
  const eraseLastRef = useRef<StrokePoint | null>(null);
  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;

  const active = tool !== 'select';

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, PAGE_W, PAGE_H);
    for (const s of strokes) drawStroke(ctx, s);
    if (draftRef.current) drawStroke(ctx, draftRef.current);
  }, [strokes]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    const targetW = Math.round(PAGE_W * dpr);
    const targetH = Math.round(PAGE_H * dpr);
    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;
    redraw();
  }, [redraw, draft]);

  const toLogical = (e: React.PointerEvent<HTMLCanvasElement>): StrokePoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * PAGE_W;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * PAGE_H;
    return {
      x: Math.max(0, Math.min(PAGE_W, x)),
      y: Math.max(0, Math.min(PAGE_H, y)),
    };
  };

  const handleDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!active) return;
    if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const p = toLogical(e);
    if (tool === 'eraser') {
      erasingRef.current = true;
      eraseStrokesRef.current = strokesRef.current;
      eraseLastRef.current = p;
      onEraseStart();
      const next = eraseStrokesNearPath(strokesRef.current, p, p, ERASER_RADIUS);
      eraseStrokesRef.current = next;
      onEraseMove(next);
      return;
    }
    if (tool === 'shape') {
      const stroke: Stroke = {
        id: uid('stroke'),
        tool: 'shape',
        shape: shapeKind,
        color,
        width,
        points: [p, p],
      };
      draftRef.current = stroke;
      setDraft({ ...stroke, points: [p, p] });
      return;
    }
    const stroke: Stroke = {
      id: uid('stroke'),
      tool: tool === 'highlighter' ? 'highlighter' : 'pen',
      color,
      width,
      points: [p],
    };
    draftRef.current = stroke;
    setDraft({ ...stroke, points: [...stroke.points] });
  };

  const handleMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!active) return;
    const p = toLogical(e);
    if (erasingRef.current) {
      const last = eraseLastRef.current ?? p;
      if (Math.hypot(p.x - last.x, p.y - last.y) < 2) return;
      const next = eraseStrokesNearPath(eraseStrokesRef.current, last, p, ERASER_RADIUS);
      eraseStrokesRef.current = next;
      eraseLastRef.current = p;
      if (next.length !== strokesRef.current.length) onEraseMove(next);
      return;
    }
    const cur = draftRef.current;
    if (!cur) return;
    if (cur.tool === 'shape') {
      cur.points = [cur.points[0], p];
      setDraft({ ...cur, points: [cur.points[0], p] });
      return;
    }
    const last = cur.points[cur.points.length - 1];
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < 0.6) return;
    cur.points.push(p);
    setDraft({ ...cur, points: [...cur.points] });
  };

  const finish = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (erasingRef.current) {
      erasingRef.current = false;
      eraseLastRef.current = null;
      return;
    }
    const cur = draftRef.current;
    if (cur) {
      draftRef.current = null;
      setDraft(null);
      if (cur.tool === 'shape') {
        const a = cur.points[0];
        const b = cur.points[cur.points.length - 1];
        if (Math.hypot(b.x - a.x, b.y - a.y) < 4) return; // Klick ohne Ziehen erzeugt keine Form
      }
      onAddStroke({ ...cur, points: cur.points.map((p) => ({ ...p })) });
    }
  };

  return (
    <canvas
      ref={canvasRef}
      className={`nn-draw-canvas tool-${tool}`}
      onPointerDown={handleDown}
      onPointerMove={handleMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      style={{
        pointerEvents: active ? 'auto' : 'none',
        touchAction: active ? 'none' : 'auto',
      }}
    />
  );
}
