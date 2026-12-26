import { useEffect, useRef, useState } from 'react';
import type { Editor } from '../editor';

interface Props {
  editor: Editor;
  version: number;
  zoomMode: 'auto' | 'manual';
  zoom: number;
  onFitZoom: (z: number) => void;
  panMode: boolean;
  onZoomDelta: (dir: number) => void;
  onHover: (p: { x: number; y: number } | null) => void;
}

export default function CanvasStage({ editor, version, zoomMode, zoom, onFitZoom, panMode, onZoomDelta, onHover }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 900, h: 600 });
  const [panning, setPanning] = useState(false);
  const panState = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const zoomDeltaRef = useRef(onZoomDelta);
  zoomDeltaRef.current = onZoomDelta;

  const docW = Math.max(1, editor.width);
  const docH = Math.max(1, editor.height);
  const fitZoom = Math.max(0.05, Math.min(8, Math.min((box.w - 64) / docW, (box.h - 64) / docH)));
  const effZoom = zoomMode === 'auto' ? fitZoom : zoom;

  useEffect(() => {
    onFitZoom(fitZoom);
  }, [fitZoom, onFitZoom]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setBox({ w: el.clientWidth || 900, h: el.clientHeight || 600 });
    update();
    let ro: ResizeObserver | null = null;
    try {
      ro = new ResizeObserver(update);
      ro.observe(el);
    } catch {
      /* ignore */
    }
    window.addEventListener('resize', update);
    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  // Strg + Mausrad zoomt (nicht-passiver Listener, damit der Browser nicht selbst zoomt).
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomDeltaRef.current(e.deltaY < 0 ? 1 : -1);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const vw = Math.max(1, Math.round(docW * effZoom));
    const vh = Math.max(1, Math.round(docH * effZoom));
    canvas.width = vw;
    canvas.height = vh;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 1) Komposition in Dokumentgröße rendern und skaliert zeichnen
    const comp = document.createElement('canvas');
    comp.width = docW;
    comp.height = docH;
    const cctx = comp.getContext('2d');
    if (!cctx) return;
    const data = editor.composite();
    cctx.putImageData(new ImageData(new Uint8ClampedArray(data), docW, docH), 0, 0);
    ctx.clearRect(0, 0, vw, vh);
    ctx.imageSmoothingEnabled = effZoom < 1;
    ctx.drawImage(comp, 0, 0, vw, vh);

    // 2) Auswahl als grünliche Transparenzschicht
    if (editor.selection) {
      const m = editor.selection;
      const sel = new Uint8ClampedArray(docW * docH * 4);
      for (let p = 0; p < docW * docH; p++) {
        const mv = m[p];
        if (mv) {
          sel[p * 4] = 0;
          sel[p * 4 + 1] = 255;
          sel[p * 4 + 2] = 120;
          sel[p * 4 + 3] = Math.round(mv * 0.22);
        }
      }
      const sc = document.createElement('canvas');
      sc.width = docW;
      sc.height = docH;
      const sctx = sc.getContext('2d');
      if (sctx) {
        sctx.putImageData(new ImageData(sel, docW, docH), 0, 0);
        ctx.drawImage(sc, 0, 0, vw, vh);
      }
    }

    // 3) Vorschau: Auswahlrahmen, Formen, Verlauf, Zuschneiden
    const pv = editor.preview;
    if (pv) {
      ctx.save();
      ctx.scale(effZoom, effZoom);
      ctx.lineWidth = 1.6 / effZoom;
      ctx.setLineDash([6 / effZoom, 4 / effZoom]);
      ctx.strokeStyle = '#00FF00';
      if (pv.kind === 'lasso' && pv.points && pv.points.length > 1) {
        ctx.beginPath();
        ctx.moveTo(pv.points[0][0], pv.points[0][1]);
        for (const pt of pv.points.slice(1)) ctx.lineTo(pt[0], pt[1]);
        ctx.closePath();
        ctx.stroke();
      } else if (pv.kind === 'ellipse-select') {
        const cx = (pv.x0 + pv.x1) / 2;
        const cy = (pv.y0 + pv.y1) / 2;
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.max(0.1, Math.abs(pv.x1 - pv.x0) / 2), Math.max(0.1, Math.abs(pv.y1 - pv.y0) / 2), 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (pv.kind === 'shape' && pv.tool === 'ellipse') {
        const x = Math.min(pv.x0, pv.x1);
        const y = Math.min(pv.y0, pv.y1);
        ctx.beginPath();
        ctx.ellipse(x + Math.abs(pv.x1 - pv.x0) / 2, y + Math.abs(pv.y1 - pv.y0) / 2, Math.max(0.1, Math.abs(pv.x1 - pv.x0) / 2), Math.max(0.1, Math.abs(pv.y1 - pv.y0) / 2), 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (pv.kind === 'shape' && pv.tool === 'line') {
        ctx.beginPath();
        ctx.moveTo(pv.x0, pv.y0);
        ctx.lineTo(pv.x1, pv.y1);
        ctx.stroke();
      } else {
        const x = Math.min(pv.x0, pv.x1);
        const y = Math.min(pv.y0, pv.y1);
        const w = Math.abs(pv.x1 - pv.x0);
        const h = Math.abs(pv.y1 - pv.y0);
        ctx.strokeRect(x, y, w, h);
        if (pv.kind === 'gradient') {
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(pv.x0, pv.y0);
          ctx.lineTo(pv.x1, pv.y1);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
  }, [version, effZoom, docW, docH, editor]);

  const isPan = editor.tool.tool === 'hand' || panMode;

  const toDoc = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * docW;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * docH;
    return { x, y };
  };

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (isPan) {
      const sc = wrapRef.current;
      if (!sc) return;
      panState.current = { x: e.clientX, y: e.clientY, left: sc.scrollLeft, top: sc.scrollTop };
      setPanning(true);
      return;
    }
    const p = toDoc(e);
    editor.pointerDown(p.x, p.y);
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const p = toDoc(e);
    onHover({ x: Math.floor(p.x), y: Math.floor(p.y) });
    if (panState.current) {
      const sc = wrapRef.current;
      if (!sc) return;
      const st = panState.current;
      sc.scrollLeft = st.left - (e.clientX - st.x);
      sc.scrollTop = st.top - (e.clientY - st.y);
      return;
    }
    if (editor.pending) editor.pointerMove(p.x, p.y);
  }

  function onPointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    if (panState.current) {
      panState.current = null;
      setPanning(false);
      return;
    }
    if (editor.pending) {
      const p = toDoc(e);
      editor.pointerUp(p.x, p.y);
    }
  }

  function onPointerCancel() {
    if (panState.current) {
      panState.current = null;
      setPanning(false);
    }
    if (editor.pending) editor.cancelPointer();
  }

  const tool = editor.tool.tool;
  const cursor = isPan ? (panning ? 'grabbing' : 'grab') : tool === 'move' ? 'move' : tool === 'text' ? 'text' : 'crosshair';

  return (
    <div
      className={`stage-scroll ${panning ? 'panning' : ''}`}
      ref={wrapRef}
      onPointerLeave={() => onHover(null)}
    >
      <div className="stage-inner">
        <div
          className="canvas-frame"
          style={{ width: Math.max(1, Math.round(docW * effZoom)), height: Math.max(1, Math.round(docH * effZoom)) }}
        >
          <canvas
            ref={canvasRef}
            data-testid="neroedit-canvas"
            style={{ width: '100%', height: '100%', display: 'block', cursor, touchAction: 'none' }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
          />
        </div>
      </div>
    </div>
  );
}
