import { describe, expect, it } from 'vitest';
import { THEMES, addElementToSlide, createSlide, newShapeElement, newTextElement, setElementAnimations } from './model';
import {
  animationClass,
  animationPhase,
  buildAnimationTimeline,
  initialTriggeredSteps,
  revealForTriggered,
  slideAnimationCount,
} from './animations';
import type { Slide } from './types';

const theme = THEMES[0];

function slideWith(elements: Slide['elements']): Slide {
  return { ...createSlide('blank', theme), elements };
}

describe('Animationszeitachse', () => {
  it('legt jede Klick-Animation in eine eigene Gruppe', () => {
    const a = newTextElement(theme, { animation: { type: 'fade', trigger: 'click', durationMs: 400 } });
    const b = newTextElement(theme, { animation: { type: 'appear', trigger: 'click', durationMs: 200 } });
    const slide = slideWith([a, b]);
    const tl = buildAnimationTimeline(slide);
    expect(tl.steps.length).toBe(2);
    expect(tl.autoStart).toBe(false);
    expect(tl.totalAnimations).toBe(2);
    expect(initialTriggeredSteps(tl)).toBe(0);
    expect(tl.steps[0][0].elementId).toBe(a.id);
    expect(tl.steps[1][0].elementId).toBe(b.id);
    expect(slideAnimationCount(slide)).toBe(2);
  });

  it('gruppiert „mit vorheriger“ und „nach vorheriger“ mit Versatz', () => {
    const a = newTextElement(theme, { animation: { type: 'fade', trigger: 'click', durationMs: 400, delayMs: 100 } });
    const b = newTextElement(theme, { animation: { type: 'zoom', trigger: 'withPrevious', durationMs: 250, delayMs: 30 } });
    const c = newTextElement(theme, { animation: { type: 'pulse', trigger: 'afterPrevious', durationMs: 300, delayMs: 50 } });
    const slide = slideWith([a, b, c]);
    const tl = buildAnimationTimeline(slide);
    expect(tl.steps.length).toBe(1);
    expect(tl.steps[0].map((i) => i.elementId)).toEqual([a.id, b.id, c.id]);
    const [ia, ib, ic] = tl.steps[0];
    expect(ia.startMs).toBe(100);
    expect(ia.phase).toBe('enter');
    expect(ib.startMs).toBe(130); // mit vorheriger: Start von a + Verzögerung
    expect(ic.phase).toBe('emphasis');
    expect(ic.startMs).toBe(550); // Ende von a (100+400) + Verzögerung 50
    expect(tl.steps[0][0].order).toBe(0);
    expect(tl.steps[0][2].order).toBe(2);
  });

  it('startet eine Gruppe automatisch, wenn die Folie mit „mit vorheriger“ beginnt', () => {
    const a = newTextElement(theme, { animation: { type: 'fade', trigger: 'withPrevious', durationMs: 300 } });
    const b = newTextElement(theme, { animation: { type: 'fly', trigger: 'afterPrevious', direction: 'right', durationMs: 300 } });
    const c = newTextElement(theme, { animation: { type: 'appear', trigger: 'click' } });
    const tl = buildAnimationTimeline(slideWith([a, b, c]));
    expect(tl.autoStart).toBe(true);
    expect(tl.steps.length).toBe(2);
    expect(initialTriggeredSteps(tl)).toBe(1);
    expect(tl.steps[0].length).toBe(2);
    expect(tl.steps[0][1].startMs).toBe(300);
    expect(tl.steps[1].length).toBe(1);
    expect(tl.steps[1][0].startMs).toBe(0);
  });

  it('unterstützt mehrere Animationen pro Element in Reihenfolge', () => {
    const shape = newShapeElement(theme, 'star');
    let slide = slideWith([]);
    slide = addElementToSlide(slide, shape);
    slide = setElementAnimations(slide, shape.id, [
      { type: 'fade', trigger: 'click', durationMs: 400 },
      { type: 'pulse', trigger: 'click', durationMs: 300 },
      { type: 'fadeOut', trigger: 'click', durationMs: 500 },
    ]);
    const tl = buildAnimationTimeline(slide);
    expect(tl.steps.length).toBe(3);
    expect(tl.steps.every((s) => s.length === 1 && s[0].elementId === shape.id)).toBe(true);
    expect(tl.steps.map((s) => s[0].phase)).toEqual(['enter', 'emphasis', 'exit']);
  });

  it('ignoriert Elemente ohne Animation', () => {
    const plain = newTextElement(theme);
    const tl = buildAnimationTimeline(slideWith([plain]));
    expect(tl.steps).toEqual([]);
    expect(tl.autoStart).toBe(false);
    expect(initialTriggeredSteps(tl)).toBe(0);
    expect(slideAnimationCount(slideWith([plain]))).toBe(0);
  });
});

describe('Sichtbarkeit und Animationsklassen', () => {
  it('blendet Eingangsanimationen bis zum Auslösen aus', () => {
    const a = newTextElement(theme, { animation: { type: 'fade', trigger: 'click', durationMs: 400 } });
    const plain = newTextElement(theme);
    const slide = slideWith([a, plain]);
    const tl = buildAnimationTimeline(slide);
    const before = revealForTriggered(slide, tl, 0);
    expect(before[a.id].visible).toBe(false);
    expect(before[plain.id]).toBeUndefined();
    const after = revealForTriggered(slide, tl, 1);
    expect(after[a.id].visible).toBe(true);
    expect(after[a.id].animClass).toBe('anim-fade');
    expect(after[a.id].durationMs).toBe(400);
    expect(after[a.id].key).toBe(`${a.id}-0`);
  });

  it('behandelt erscheinen, wischen, zoomen, fliegen und Richtungen', () => {
    const appear = newTextElement(theme, { animation: { type: 'appear', trigger: 'click' } });
    const wipe = newTextElement(theme, { animation: { type: 'wipe', direction: 'right', trigger: 'click', durationMs: 300 } });
    const zoom = newTextElement(theme, { animation: { type: 'zoom', trigger: 'click', durationMs: 300 } });
    const fly = newTextElement(theme, { animation: { type: 'fly', direction: 'bottom', trigger: 'click', durationMs: 300 } });
    const slide = slideWith([appear, wipe, zoom, fly]);
    const tl = buildAnimationTimeline(slide);
    const r = revealForTriggered(slide, tl, 4);
    expect(r[appear.id].visible).toBe(true);
    expect(r[appear.id].animClass).toBeUndefined();
    expect(r[wipe.id].animClass).toBe('anim-wipe-right');
    expect(r[zoom.id].animClass).toBe('anim-zoom');
    expect(r[fly.id].animClass).toBe('anim-fly-bottom');
  });

  it('löst Ausgangs- und Hervorhebungsanimationen korrekt aus', () => {
    const exit = newTextElement(theme, { animation: { type: 'fadeOut', trigger: 'click', durationMs: 600 } });
    const gone = newTextElement(theme, { animation: { type: 'disappear', trigger: 'click' } });
    const pulse = newTextElement(theme, { animation: { type: 'pulse', trigger: 'click', durationMs: 350 } });
    const slide = slideWith([exit, gone, pulse]);
    const tl = buildAnimationTimeline(slide);
    const before = revealForTriggered(slide, tl, 0);
    expect(before[exit.id].visible).toBe(true);
    expect(before[gone.id].visible).toBe(true);
    expect(before[pulse.id].visible).toBe(true);
    // Erste Gruppe: fadeOut
    const s1 = revealForTriggered(slide, tl, 1);
    expect(s1[exit.id].visible).toBe(true);
    expect(s1[exit.id].animClass).toBe('anim-exit-fade');
    expect(s1[gone.id].visible).toBe(true);
    // Zweite Gruppe: disappear
    const s2 = revealForTriggered(slide, tl, 2);
    expect(s2[gone.id].visible).toBe(false);
    // Dritte Gruppe: Puls
    const s3 = revealForTriggered(slide, tl, 3);
    expect(s3[pulse.id].animClass).toBe('anim-pulse');
    expect(s3[pulse.id].visible).toBe(true);
  });

  it('setzt bei mehreren Animationen desselben Elements den Schlüssel neu', () => {
    const el = newShapeElement(theme, 'rect');
    let slide = slideWith([]);
    slide = addElementToSlide(slide, el);
    slide = setElementAnimations(slide, el.id, [
      { type: 'fade', trigger: 'click', durationMs: 400 },
      { type: 'pulse', trigger: 'click', durationMs: 300 },
    ]);
    const tl = buildAnimationTimeline(slide);
    const step1 = revealForTriggered(slide, tl, 1)[el.id];
    const step2 = revealForTriggered(slide, tl, 2)[el.id];
    expect(step1.animClass).toBe('anim-fade');
    expect(step2.animClass).toBe('anim-pulse');
    expect(step1.key).not.toBe(step2.key);
  });

  it('liefert Phasen und Klassen auch für Einzelabfragen', () => {
    expect(animationPhase('fade')).toBe('enter');
    expect(animationPhase('pulse')).toBe('emphasis');
    expect(animationPhase('fadeOut')).toBe('exit');
    expect(animationPhase('disappear')).toBe('exit');
    expect(animationClass({ type: 'fade' })).toBe('anim-fade');
    expect(animationClass({ type: 'fly', direction: 'top' })).toBe('anim-fly-top');
    expect(animationClass({ type: 'fly' })).toBe('anim-fly-left');
    expect(animationClass({ type: 'wipe' })).toBe('anim-wipe-left');
    expect(animationClass({ type: 'appear' })).toBeUndefined();
    expect(animationClass({ type: 'disappear' })).toBeUndefined();
    expect(animationClass({ type: 'fadeOut' })).toBe('anim-exit-fade');
  });
});
