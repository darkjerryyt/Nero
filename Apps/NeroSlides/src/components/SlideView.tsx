import React, { useEffect, useRef, useState } from 'react';
import { SLIDE_H, SLIDE_W, type AssetMap, type Slide, type SlideTheme } from '../types';
import { ElementContent } from './ElementContent';

export interface RevealInfo {
  visible: boolean;
  animClass?: string;
  durationMs?: number;
  delayMs?: number;
}

interface SlideViewProps {
  slide: Slide;
  theme: SlideTheme;
  assets: AssetMap;
  width?: number;
  height?: number;
  className?: string;
  reveal?: Record<string, RevealInfo>;
}

/** Statische Folienansicht (für Miniaturansichten, Präsentation, Vorschau). */
export function SlideView({
  slide,
  theme,
  assets,
  width = SLIDE_W,
  height = SLIDE_H,
  className,
  reveal,
}: SlideViewProps) {
  const k = width / SLIDE_W;
  return (
    <div
      className={`slide-view${className ? ` ${className}` : ''}`}
      style={{
        width,
        height,
        position: 'relative',
        overflow: 'hidden',
        background: slide.background || theme.bg,
        flex: 'none',
      }}
    >
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: SLIDE_W,
          height: SLIDE_H,
          transform: `scale(${k})`,
          transformOrigin: 'top left',
          overflow: 'hidden',
          fontFamily: theme.bodyFont,
        }}
      >
        {slide.elements.map((el) => {
          const rev = reveal?.[el.id];
          if (rev && !rev.visible) return null;
          const animClass = rev?.animClass;
          return (
            <div
              key={el.id}
              className={animClass ? `anim-outer ${animClass}` : undefined}
              style={{
                position: 'absolute',
                left: el.x,
                top: el.y,
                width: el.w,
                height: el.h,
                ...(animClass
                  ? {
                      animationDuration: `${rev?.durationMs ?? 500}ms`,
                      animationDelay: `${rev?.delayMs ?? 0}ms`,
                    }
                  : {}),
              }}
            >
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  opacity: el.opacity ?? 1,
                  transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
                  transformOrigin: 'center center',
                }}
              >
                <ElementContent el={el} theme={theme} assets={assets} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Folienansicht, die sich an die Breite ihres Containers anpasst (16:9). */
export function AutoSlide({
  slide,
  theme,
  assets,
  reveal,
  className,
}: {
  slide: Slide;
  theme: SlideTheme;
  assets: AssetMap;
  reveal?: Record<string, RevealInfo>;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => {
      const w = Math.floor(node.clientWidth);
      if (w > 0) setWidth(w);
    };
    measure();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(node);
    }
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  return (
    <div ref={ref} className={`auto-slide${className ? ` ${className}` : ''}`}>
      {width > 0 ? (
        <SlideView
          slide={slide}
          theme={theme}
          assets={assets}
          width={width}
          height={Math.round((width * SLIDE_H) / SLIDE_W)}
          reveal={reveal}
        />
      ) : (
        <div style={{ width: '100%', aspectRatio: '16 / 9' }} />
      )}
    </div>
  );
}
