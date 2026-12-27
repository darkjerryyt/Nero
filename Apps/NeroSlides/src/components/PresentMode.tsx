import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  Eye,
  Grid3X3,
  Pause,
  Play,
  Presentation as PresentationIcon,
  RotateCcw,
  Subtitles,
  Timer,
  X,
  ZoomIn,
} from 'lucide-react';
import type { AssetMap, Presentation, Slide } from '../types';
import { effectiveSlideBackground, masterElementsForSlide } from '../model';
import {
  buildAnimationTimeline,
  initialTriggeredSteps,
  revealForTriggered,
  type RevealState,
} from '../animations';
import { AutoSlide } from './SlideView';

function clampIndex(i: number, count: number): number {
  return Math.max(0, Math.min(count - 1, i));
}

function toRevealInfo(map: Record<string, RevealState>): Record<string, { visible: boolean; animClass?: string; durationMs?: number; delayMs?: number; key?: string }> {
  const out: Record<string, { visible: boolean; animClass?: string; durationMs?: number; delayMs?: number; key?: string }> = {};
  for (const [id, v] of Object.entries(map)) out[id] = { ...v };
  return out;
}

function transitionClassFor(type: Slide['transition']['type']): string {
  return type !== 'none' ? `trans-${type}` : '';
}

/* ------------------------------------------------------------------ */
/* Vollbild-Präsentation                                               */
/* ------------------------------------------------------------------ */

type OverlayTool = 'none' | 'laser' | 'pen';

interface PresentModeProps {
  pres: Presentation;
  assets: AssetMap;
  startIndex: number;
  onClose: () => void;
  onSpeaker: (index: number) => void;
  /** Wird beim Beenden mit den gemessenen Probenzeiten (ms je Folie) aufgerufen. */
  onTimings?: (timings: Record<number, number>) => void;
}

export function PresentMode({ pres, assets, startIndex, onClose, onSpeaker, onTimings }: PresentModeProps) {
  const total = pres.slides.length;
  const [index, setIndex] = useState(() => clampIndex(startIndex, total));
  const slide = pres.slides[index] ?? pres.slides[0];
  const timeline = useMemo(() => (slide ? buildAnimationTimeline(slide) : { steps: [], autoStart: false, totalAnimations: 0 }), [slide]);
  const [triggered, setTriggered] = useState(() => (slide ? initialTriggeredSteps(buildAnimationTimeline(slide)) : 0));
  const [showChrome, setShowChrome] = useState(true);
  const [blank, setBlank] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [overview, setOverview] = useState(false);
  const [tool, setTool] = useState<OverlayTool>('none');
  const [laser, setLaser] = useState<{ x: number; y: number } | null>(null);
  const [penStrokes, setPenStrokes] = useState<Record<number, { x: number; y: number }[][]>>({});
  const [activeStroke, setActiveStroke] = useState<{ x: number; y: number }[] | null>(null);
  const [subtitles, setSubtitles] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const startAtRef = useRef(Date.now());
  const timingsRef = useRef<Record<number, number>>({});
  const indexRef = useRef(index);
  indexRef.current = index;
  const closedRef = useRef(false);

  const commitTime = useCallback((forIndex: number) => {
    const ms = Date.now() - startAtRef.current;
    if (ms > 0) timingsRef.current[forIndex] = (timingsRef.current[forIndex] || 0) + ms;
    startAtRef.current = Date.now();
  }, []);

  const finish = useCallback(() => {
    if (closedRef.current) return;
    closedRef.current = true;
    commitTime(indexRef.current);
    try {
      if (document.fullscreenElement && document.exitFullscreen) void document.exitFullscreen().catch(() => undefined);
    } catch {
      /* ignore */
    }
    onTimings?.({ ...timingsRef.current });
    onClose();
  }, [commitTime, onClose, onTimings]);

  const goTo = useCallback(
    (i: number, revealAll = false) => {
      commitTime(indexRef.current);
      const next = clampIndex(i, total);
      const nextSlide = pres.slides[next];
      const tl = nextSlide ? buildAnimationTimeline(nextSlide) : { steps: [], autoStart: false, totalAnimations: 0 };
      setIndex(next);
      setTriggered(revealAll ? tl.steps.length : initialTriggeredSteps(tl));
      setActiveStroke(null);
      setOverview(false);
    },
    [commitTime, pres, total],
  );

  const switchSpeaker = useCallback(() => {
    commitTime(indexRef.current);
    onTimings?.({ ...timingsRef.current });
    onSpeaker(indexRef.current);
  }, [commitTime, onSpeaker, onTimings]);

  const next = useCallback(() => {
    if (blank) return;
    if (triggered < timeline.steps.length) {
      setTriggered(triggered + 1);
      return;
    }
    if (index < total - 1) goTo(index + 1);
  }, [blank, goTo, index, timeline.steps.length, total, triggered]);

  const prev = useCallback(() => {
    const initial = initialTriggeredSteps(timeline);
    if (triggered > initial) {
      setTriggered(initial);
      return;
    }
    if (index > 0) {
      const pi = index - 1;
      const prevSlide = pres.slides[pi];
      const tl = prevSlide ? buildAnimationTimeline(prevSlide) : { steps: [], autoStart: false, totalAnimations: 0 };
      commitTime(indexRef.current);
      setIndex(pi);
      setTriggered(tl.steps.length);
    }
  }, [commitTime, index, pres, timeline, triggered]);

  // Vollbild anfordern
  useEffect(() => {
    const node = rootRef.current;
    try {
      if (node && node.requestFullscreen && !document.fullscreenElement) {
        node.requestFullscreen().catch(() => undefined);
      }
    } catch {
      /* Vollbild ist optional */
    }
    return () => {
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => undefined);
        }
      } catch {
        /* ignore */
      }
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key;
      const k = key.toLowerCase();
      if (k === 'escape') {
        e.preventDefault();
        if (overview) setOverview(false);
        else if (tool !== 'none') setTool('none');
        else if (blank) setBlank(false);
        else finish();
        return;
      }
      if (overview) {
        if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(key)) {
          e.preventDefault();
          next();
        } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(key)) {
          e.preventDefault();
          prev();
        }
        return;
      }
      if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(key)) {
        e.preventDefault();
        next();
      } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(key)) {
        e.preventDefault();
        prev();
      } else if (key === 'Home') {
        e.preventDefault();
        goTo(0);
      } else if (key === 'End') {
        e.preventDefault();
        goTo(total - 1, true);
      } else if (k === 's') {
        e.preventDefault();
        switchSpeaker();
      } else if (k === 'b') {
        e.preventDefault();
        setBlank((v) => !v);
      } else if (k === 'z') {
        e.preventDefault();
        setZoomed((v) => !v);
      } else if (k === 'o') {
        e.preventDefault();
        setOverview((v) => !v);
      } else if (k === 'c') {
        e.preventDefault();
        setSubtitles((v) => !v);
      } else if (k === 'l') {
        e.preventDefault();
        setTool((t) => (t === 'laser' ? 'none' : 'laser'));
      } else if (k === 'p') {
        e.preventDefault();
        setTool((t) => (t === 'pen' ? 'none' : 'pen'));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [blank, finish, goTo, index, next, overview, prev, switchSpeaker, tool, total]);

  const reveal = useMemo(() => toRevealInfo(revealForTriggered(slide, timeline, triggered)), [slide, timeline, triggered]);
  const transition = slide.transition || { type: 'none', durationMs: 400 };
  const transitionClass = transitionClassFor(transition.type);
  const progress = total > 0 ? ((index + 1) / total) * 100 : 100;
  const masterElements = useMemo(() => masterElementsForSlide(pres, index), [pres, index]);
  const bg = effectiveSlideBackground(pres, slide);
  const strokes = penStrokes[index] || [];

  const stagePoint = (clientX: number, clientY: number) => {
    const stage = stageRef.current;
    if (!stage) return { x: 0, y: 0 };
    const rect = stage.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / Math.max(1, rect.width)) * 1280,
      y: ((clientY - rect.top) / Math.max(1, rect.height)) * 720,
    };
  };

  const startPen = (e: React.PointerEvent) => {
    if (tool !== 'pen') return;
    e.stopPropagation();
    e.preventDefault();
    const p = stagePoint(e.clientX, e.clientY);
    const stroke: { x: number; y: number }[] = [p];
    setActiveStroke(stroke.slice());
    const onMove = (ev: PointerEvent) => {
      stroke.push(stagePoint(ev.clientX, ev.clientY));
      setActiveStroke(stroke.slice());
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setActiveStroke(null);
      if (stroke.length) {
        setPenStrokes((prev) => ({ ...prev, [index]: [...(prev[index] || []), stroke] }));
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const subtitleText = (slide.notes || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(' · ');

  return (
    <div
      ref={rootRef}
      className="present-root"
      onMouseMove={(e) => {
        setShowChrome(true);
        if (tool === 'laser') setLaser(stagePoint(e.clientX, e.clientY));
      }}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('.present-overlay, .present-overview')) return;
        if (tool === 'pen') return;
        next();
      }}
    >
      <div className="present-stage" ref={stageRef}>
        <div className={`present-zoom${zoomed ? ' zoomed' : ''}`}>
          <AutoSlide
            key={`${slide.id}-${index}`}
            slide={slide}
            theme={pres.theme}
            assets={assets}
            reveal={reveal}
            masterElements={masterElements}
            background={bg}
            interactive
            className={`present-slide ${transitionClass}`}
          />
        </div>
        <style>{`.present-slide.${transitionClass} { animation-duration: ${transition.durationMs || 400}ms; }`}</style>

        {/* Virtueller Stift */}
        {strokes.length > 0 && (
          <svg className="present-pen-layer" viewBox="0 0 1280 720" preserveAspectRatio="none" aria-hidden="true">
            {strokes.map((s, i) => (
              <polyline
                key={i}
                points={s.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                fill="none"
                stroke="#ff3b6b"
                strokeWidth={5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
            {activeStroke && activeStroke.length > 0 && (
              <polyline
                points={activeStroke.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                fill="none"
                stroke="#ff3b6b"
                strokeWidth={5}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </svg>
        )}

        {/* Laserpointer */}
        {tool === 'laser' && laser && (
          <div className="present-laser" style={{ left: `${(laser.x / 1280) * 100}%`, top: `${(laser.y / 720) * 100}%` }} aria-hidden="true" />
        )}

        {/* Eingabeschicht für Stift und Laser */}
        {tool !== 'none' && !overview && (
          <div
            className={`present-overlay${tool === 'pen' ? ' pen' : ' laser'}`}
            onPointerDown={startPen}
            onClick={(e) => e.stopPropagation()}
          >
            {tool === 'laser' && <div className="present-laser-hint">Laserpointer aktiv · Maus bewegen · Esc beendet</div>}
            {tool === 'pen' && <div className="present-laser-hint">Virtueller Stift aktiv · zeichnen · Esc beendet</div>}
          </div>
        )}

        {blank && (
          <div className="present-blank" onClick={() => setBlank(false)}>
            <span>Bildschirm geschwärzt · Klick oder B zum Fortsetzen</span>
          </div>
        )}
      </div>

      {subtitles && subtitleText && !overview && (
        <div className="present-subtitles" aria-live="polite">
          {subtitleText}
        </div>
      )}

      {overview && (
        <div className="present-overview" onClick={(e) => e.stopPropagation()}>
          <div className="present-overview-head">
            <strong>Folienübersicht</strong>
            <button className="n-btn sm ghost" onClick={() => setOverview(false)}>
              <X size={14} /> Schließen (Esc)
            </button>
          </div>
          <div className="present-overview-grid">
            {pres.slides.map((s, i) => (
              <button
                key={s.id}
                className={`present-overview-item${i === index ? ' active' : ''}`}
                onClick={() => goTo(i)}
                title={`Folie ${i + 1}`}
              >
                <span className="present-overview-no">{i + 1}</span>
                <AutoSlide
                  slide={s}
                  theme={pres.theme}
                  assets={assets}
                  masterElements={masterElementsForSlide(pres, i)}
                  background={effectiveSlideBackground(pres, s)}
                />
                {s.section && <span className="present-overview-section">{s.section}</span>}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="present-progress" style={{ width: `${progress}%` }} />

      <div className={`present-chrome${showChrome ? ' visible' : ''}`} onClick={(e) => e.stopPropagation()}>
        <span className="present-counter">
          {index + 1} / {total}
        </span>
        <button className="n-btn sm ghost" onClick={prev} title="Zurück (Pfeil links)">
          <ChevronLeft size={16} />
        </button>
        <button className="n-btn sm ghost" onClick={next} title="Weiter (Leertaste)">
          <ChevronRight size={16} />
        </button>
        <button
          className={`n-btn sm ghost${tool === 'laser' ? ' active' : ''}`}
          onClick={() => setTool((t) => (t === 'laser' ? 'none' : 'laser'))}
          title="Laserpointer (L)"
        >
          <Eye size={15} /> Laser
        </button>
        <button
          className={`n-btn sm ghost${tool === 'pen' ? ' active' : ''}`}
          onClick={() => setTool((t) => (t === 'pen' ? 'none' : 'pen'))}
          title="Virtueller Stift (P)"
        >
          <PresentationIcon size={15} /> Stift
        </button>
        {strokes.length > 0 && (
          <button
            className="n-btn sm ghost"
            onClick={() => setPenStrokes((prev) => ({ ...prev, [index]: [] }))}
            title="Stiftmarkierungen dieser Folie löschen"
          >
            <Eraser size={15} /> Löschen
          </button>
        )}
        <button
          className={`n-btn sm ghost${blank ? ' active' : ''}`}
          onClick={() => setBlank((v) => !v)}
          title="Bildschirm schwärzen (B)"
        >
          Bildschirm
        </button>
        <button
          className={`n-btn sm ghost${zoomed ? ' active' : ''}`}
          onClick={() => setZoomed((v) => !v)}
          title="Zoom (Z)"
        >
          <ZoomIn size={15} /> Zoom
        </button>
        <button
          className={`n-btn sm ghost${overview ? ' active' : ''}`}
          onClick={() => setOverview((v) => !v)}
          title="Folienübersicht (O)"
        >
          <Grid3X3 size={15} /> Übersicht
        </button>
        <button
          className={`n-btn sm ghost${subtitles ? ' active' : ''}`}
          onClick={() => setSubtitles((v) => !v)}
          title="Untertitel aus Notizen (C)"
        >
          <Subtitles size={15} /> Untertitel
        </button>
        <button className="n-btn sm ghost" onClick={switchSpeaker} title="Referentenansicht (S)">
          <PresentationIcon size={15} /> Referent
        </button>
        <button className="n-btn sm ghost" onClick={finish} title="Beenden (Esc)">
          <X size={15} /> Beenden
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Referentenansicht (im selben Fenster, funktioniert auch auf Android) */
/* ------------------------------------------------------------------ */

interface SpeakerModeProps {
  pres: Presentation;
  assets: AssetMap;
  startIndex: number;
  onClose: () => void;
  onPresent: (index: number) => void;
  onRehearsal?: (index: number, ms: number) => void;
}

function formatTime(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function SpeakerMode({ pres, assets, startIndex, onClose, onPresent, onRehearsal }: SpeakerModeProps) {
  const total = pres.slides.length;
  const [index, setIndex] = useState(() => clampIndex(startIndex, total));
  const [seconds, setSeconds] = useState(0);
  const [running, setRunning] = useState(true);
  const slide = pres.slides[index] ?? pres.slides[0];
  const nextSlide = pres.slides[index + 1] ?? null;
  const masterElements = useMemo(() => masterElementsForSlide(pres, index), [pres, index]);
  const nextMaster = useMemo(() => (index + 1 < total ? masterElementsForSlide(pres, index + 1) : []), [pres, index, total]);
  const bg = effectiveSlideBackground(pres, slide);

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [running]);

  const next = useCallback(() => {
    setIndex((i) => clampIndex(i + 1, total));
    setSeconds(0);
  }, [total]);
  const prev = useCallback(() => {
    setIndex((i) => clampIndex(i - 1, total));
    setSeconds(0);
  }, [total]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key;
      if (['ArrowRight', 'Space', 'PageDown', ' '].includes(key)) {
        e.preventDefault();
        next();
      } else if (['ArrowLeft', 'PageUp'].includes(key)) {
        e.preventDefault();
        prev();
      } else if (key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, onClose, prev]);

  const savedMs = slide.rehearsalMs;
  const totalMs = pres.slides.reduce((sum, s) => sum + (s.rehearsalMs || 0), 0);

  return (
    <div className="speaker-root">
      <header className="speaker-head">
        <div className="n-brand">
          <span className="n-logo">N</span>
          <span>Referentenansicht</span>
        </div>
        <div className="speaker-timer" title="Vortragsdauer">
          <Timer size={16} />
          <span className="n-mono">{formatTime(seconds)}</span>
          <button className="n-btn sm ghost" onClick={() => setRunning((r) => !r)} title={running ? 'Pause' : 'Weiter'}>
            {running ? <Pause size={14} /> : <Play size={14} />}
          </button>
          <button
            className="n-btn sm ghost"
            onClick={() => {
              setSeconds(0);
              setRunning(true);
            }}
            title="Timer zurücksetzen"
          >
            <RotateCcw size={14} />
          </button>
        </div>
        <div className="speaker-rehearsal n-small">
          {savedMs ? (
            <span>
              Probenzeit Folie {index + 1}: <strong className="n-mono">{formatTime(Math.round(savedMs / 1000))}</strong>
            </span>
          ) : (
            <span className="n-muted">Keine Probenzeit gespeichert</span>
          )}
          {totalMs > 0 && (
            <span className="n-muted">
              {' '}
              · gesamt <strong className="n-mono">{formatTime(Math.round(totalMs / 1000))}</strong>
            </span>
          )}
          <button
            className="n-btn sm"
            disabled={!onRehearsal || seconds <= 0}
            title="Aktuelle Timerzeit als Probenzeit für diese Folie speichern"
            onClick={() => {
              if (onRehearsal && seconds > 0) {
                onRehearsal(index, seconds * 1000);
                setSeconds(0);
                setRunning(true);
              }
            }}
          >
            Probenzeit speichern
          </button>
        </div>
        <div className="n-row">
          <button className="n-btn sm primary" onClick={() => onPresent(index)}>
            <Play size={14} /> Präsentation starten
          </button>
          <button className="n-btn sm ghost" onClick={onClose}>
            <X size={15} /> Beenden
          </button>
        </div>
      </header>

      <div className="speaker-body">
        <div className="speaker-current">
          <div className="speaker-label">
            Aktuelle Folie · {index + 1} von {total}
            {slide.section ? ` · Abschnitt: ${slide.section}` : ''}
          </div>
          <div className="speaker-slide-frame">
            <AutoSlide slide={slide} theme={pres.theme} assets={assets} masterElements={masterElements} background={bg} />
          </div>
          <div className="speaker-nav">
            <button className="n-btn" onClick={prev} disabled={index === 0}>
              <ChevronLeft size={15} /> Zurück
            </button>
            <button className="n-btn primary" onClick={next} disabled={index >= total - 1}>
              Weiter <ChevronRight size={15} />
            </button>
          </div>
        </div>
        <div className="speaker-side">
          <div className="speaker-next">
            <div className="speaker-label">Nächste Folie</div>
            <div className="speaker-next-frame">
              {nextSlide ? (
                <AutoSlide
                  slide={nextSlide}
                  theme={pres.theme}
                  assets={assets}
                  masterElements={nextMaster}
                  background={effectiveSlideBackground(pres, nextSlide)}
                />
              ) : (
                <div className="n-empty" style={{ padding: 18 }}>
                  Ende der Präsentation
                </div>
              )}
            </div>
          </div>
          <div className="speaker-notes">
            <div className="speaker-label">Notizen</div>
            <div className="speaker-notes-text">{slide.notes?.trim() ? slide.notes : 'Keine Notizen für diese Folie.'}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
