import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, Presentation as PresentationIcon, RotateCcw, Timer, X } from 'lucide-react';
import type { AnimationSpec, AssetMap, Presentation, Slide } from '../types';
import { AutoSlide, type RevealInfo } from './SlideView';

function animatedIds(slide: Slide): string[] {
  return slide.elements
    .filter((el) => el.animation && el.animation.type !== 'none')
    .map((el) => el.id);
}

function animClassFor(anim: AnimationSpec): string | undefined {
  if (anim.type === 'fade') return 'anim-fade';
  if (anim.type === 'fly') return `anim-fly-${anim.direction || 'left'}`;
  return undefined; // appear: sofort sichtbar
}

function buildReveal(slide: Slide, revealed: number): Record<string, RevealInfo> {
  const map: Record<string, RevealInfo> = {};
  let ai = 0;
  for (const el of slide.elements) {
    const anim = el.animation;
    if (anim && anim.type !== 'none') {
      const visible = ai < revealed;
      map[el.id] = {
        visible,
        animClass: visible ? animClassFor(anim) : undefined,
        durationMs: anim.durationMs ?? 500,
        delayMs: anim.delayMs ?? 0,
      };
      ai++;
    }
  }
  return map;
}

function clampIndex(i: number, count: number): number {
  return Math.max(0, Math.min(count - 1, i));
}

/* ------------------------------------------------------------------ */
/* Vollbild-Präsentation                                               */
/* ------------------------------------------------------------------ */

interface PresentModeProps {
  pres: Presentation;
  assets: AssetMap;
  startIndex: number;
  onClose: () => void;
  onSpeaker: (index: number) => void;
}

export function PresentMode({ pres, assets, startIndex, onClose, onSpeaker }: PresentModeProps) {
  const total = pres.slides.length;
  const [index, setIndex] = useState(() => clampIndex(startIndex, total));
  const [revealed, setRevealed] = useState(0);
  const [showChrome, setShowChrome] = useState(true);
  const rootRef = useRef<HTMLDivElement>(null);
  const slide = pres.slides[index] ?? pres.slides[0];
  const animated = useMemo(() => (slide ? animatedIds(slide) : []), [slide]);

  const goTo = useCallback(
    (i: number, revealAll = false) => {
      const next = clampIndex(i, total);
      setIndex(next);
      setRevealed(revealAll ? animatedIds(pres.slides[next]).length : 0);
    },
    [pres, total],
  );

  const next = useCallback(() => {
    if (revealed < animated.length) {
      setRevealed(revealed + 1);
      return;
    }
    if (index < total - 1) goTo(index + 1);
  }, [animated.length, goTo, index, revealed, total]);

  const prev = useCallback(() => {
    if (revealed > 0) {
      setRevealed(0);
      return;
    }
    if (index > 0) {
      const pi = index - 1;
      setIndex(pi);
      setRevealed(animatedIds(pres.slides[pi]).length);
    }
  }, [index, revealed]);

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
      if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(key)) {
        e.preventDefault();
        next();
      } else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(key)) {
        e.preventDefault();
        prev();
      } else if (key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (key === 'Home') {
        e.preventDefault();
        goTo(0);
      } else if (key === 'End') {
        e.preventDefault();
        goTo(total - 1, true);
      } else if (key === 's' || key === 'S' || key === 'n' || key === 'N') {
        e.preventDefault();
        onSpeaker(index);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goTo, index, next, onClose, onSpeaker, prev, total]);

  const reveal = buildReveal(slide, revealed);
  const transition = slide.transition || { type: 'none', durationMs: 400 };
  const transitionClass = transition.type !== 'none' ? `trans-${transition.type}` : '';
  const progress = total > 0 ? ((index + 1) / total) * 100 : 100;

  return (
    <div
      ref={rootRef}
      className="present-root"
      onClick={() => {
        setShowChrome((v) => v);
        next();
      }}
      onMouseMove={() => setShowChrome(true)}
    >
      <div className="present-stage">
        <AutoSlide
          key={`${slide.id}-${index}`}
          slide={slide}
          theme={pres.theme}
          assets={assets}
          reveal={reveal}
          className={`present-slide ${transitionClass}`}
        />
        <style>{`.present-slide.${transitionClass} { animation-duration: ${transition.durationMs || 400}ms; }`}</style>
      </div>

      <div className="present-progress" style={{ width: `${progress}%` }} />

      <div
        className={`present-chrome${showChrome ? ' visible' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        <span className="present-counter">
          {index + 1} / {total}
        </span>
        <button className="n-btn sm ghost" onClick={prev} title="Zurück (Pfeil links)">
          <ChevronLeft size={16} />
        </button>
        <button className="n-btn sm ghost" onClick={next} title="Weiter (Leertaste)">
          <ChevronRight size={16} />
        </button>
        <button className="n-btn sm ghost" onClick={() => onSpeaker(index)} title="Referentenansicht (S)">
          <PresentationIcon size={15} /> Referent
        </button>
        <button className="n-btn sm ghost" onClick={onClose} title="Beenden (Esc)">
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
}

function formatTime(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function SpeakerMode({ pres, assets, startIndex, onClose, onPresent }: SpeakerModeProps) {
  const total = pres.slides.length;
  const [index, setIndex] = useState(() => clampIndex(startIndex, total));
  const [seconds, setSeconds] = useState(0);
  const [running, setRunning] = useState(true);
  const slide = pres.slides[index] ?? pres.slides[0];
  const nextSlide = pres.slides[index + 1] ?? null;

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [running]);

  const next = useCallback(() => setIndex((i) => clampIndex(i + 1, total)), [total]);
  const prev = useCallback(() => setIndex((i) => clampIndex(i - 1, total)), [total]);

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
          </div>
          <div className="speaker-slide-frame">
            <AutoSlide slide={slide} theme={pres.theme} assets={assets} />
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
                <AutoSlide slide={nextSlide} theme={pres.theme} assets={assets} />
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
