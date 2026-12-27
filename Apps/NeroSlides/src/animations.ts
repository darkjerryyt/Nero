import { animationsOf } from './model';
import type { AnimationSpec, AnimationTrigger, Slide } from './types';

export type AnimationPhase = 'enter' | 'exit' | 'emphasis';

export interface TimelineItem {
  elementId: string;
  anim: AnimationSpec;
  /** Startzeit relativ zum Auslösen der Klickgruppe in Millisekunden. */
  startMs: number;
  durationMs: number;
  phase: AnimationPhase;
  /** Fortlaufende Nummer über alle Animationen der Folie. */
  order: number;
}

export interface AnimationTimeline {
  /** Eine Gruppe pro Klick; alle Einträge einer Gruppe starten gemeinsam (mit Versatz). */
  steps: TimelineItem[][];
  /** true, wenn die erste Gruppe beim Betreten der Folie automatisch startet. */
  autoStart: boolean;
  totalAnimations: number;
}

export interface RevealState {
  visible: boolean;
  animClass?: string;
  durationMs?: number;
  delayMs?: number;
  /** Ändert sich mit jeder ausgelösten Animation und startet so die CSS-Animation neu. */
  key?: string;
}

export function animationPhase(type: AnimationSpec['type']): AnimationPhase {
  if (type === 'disappear' || type === 'fadeOut') return 'exit';
  if (type === 'pulse') return 'emphasis';
  return 'enter';
}

export function animationClass(anim: AnimationSpec): string | undefined {
  const phase = animationPhase(anim.type);
  if (phase === 'exit') return anim.type === 'fadeOut' ? 'anim-exit-fade' : undefined;
  if (phase === 'emphasis') return 'anim-pulse';
  if (anim.type === 'fade') return 'anim-fade';
  if (anim.type === 'fly') return `anim-fly-${anim.direction || 'left'}`;
  if (anim.type === 'wipe') return `anim-wipe-${anim.direction || 'left'}`;
  if (anim.type === 'zoom') return 'anim-zoom';
  return undefined; // appear
}

function triggerOf(anim: AnimationSpec): AnimationTrigger {
  return anim.trigger || 'click';
}

/**
 * Baut die Animationszeitachse einer Folie.
 *
 * - `click`: beginnt eine neue Klickgruppe; die Animation wartet auf den nächsten Klick.
 * - `withPrevious`: startet zusammen mit der vorherigen Animation (plus Verzögerung) in derselben Gruppe.
 * - `afterPrevious`: startet nach Ende der vorherigen Animation (plus Verzögerung) in derselben Gruppe.
 * Beginnt eine Folie mit `withPrevious`/`afterPrevious`, wird Gruppe 0 automatisch beim Betreten ausgelöst.
 */
export function buildAnimationTimeline(slide: Slide): AnimationTimeline {
  const steps: TimelineItem[][] = [];
  let autoStart = false;
  let currentStep: TimelineItem[] | null = null;
  let prevStart = 0;
  let prevEnd = 0;
  let order = 0;

  for (const el of slide.elements) {
    for (const anim of animationsOf(el)) {
      const trigger = triggerOf(anim);
      const durationMs = Math.max(50, Math.min(10000, anim.durationMs ?? 500));
      const delayMs = Math.max(0, Math.min(10000, anim.delayMs ?? 0));
      let startMs: number;
      if (trigger === 'click') {
        startMs = delayMs;
        currentStep = [];
        steps.push(currentStep);
      } else if (!currentStep) {
        autoStart = true;
        currentStep = [];
        steps.push(currentStep);
        startMs = delayMs;
      } else if (trigger === 'withPrevious') {
        startMs = prevStart + delayMs;
      } else {
        startMs = prevEnd + delayMs;
      }
      const item: TimelineItem = {
        elementId: el.id,
        anim,
        startMs,
        durationMs,
        phase: animationPhase(anim.type),
        order: order++,
      };
      currentStep.push(item);
      if (trigger === 'click' || trigger === 'withPrevious' || trigger === 'afterPrevious') {
        if (trigger === 'withPrevious' && currentStep.length > 1) {
          // prevStart bleibt der Start der vorherigen Animation, prevEnd das späteste Ende.
          prevEnd = Math.max(prevEnd, startMs + durationMs);
        } else {
          prevStart = startMs;
          prevEnd = startMs + durationMs;
        }
      }
    }
  }
  return { steps, autoStart, totalAnimations: order };
}

/** Startwert für die Anzahl bereits ausgelöster Gruppen beim Betreten der Folie. */
export function initialTriggeredSteps(timeline: AnimationTimeline): number {
  return timeline.autoStart && timeline.steps.length ? 1 : 0;
}

/**
 * Erzeugt die Sichtbarkeits-/Animationsangaben für alle Elemente einer Folie
 * nach `triggeredSteps` ausgelösten Klickgruppen.
 */
export function revealForTriggered(slide: Slide, timeline: AnimationTimeline, triggeredSteps: number): Record<string, RevealState> {
  const map: Record<string, RevealState> = {};
  for (const el of slide.elements) {
    const anims = animationsOf(el);
    if (!anims.length) continue;
    const hasEnter = anims.some((a) => animationPhase(a.type) === 'enter');
    map[el.id] = { visible: !hasEnter };
  }
  const limit = Math.max(0, Math.min(timeline.steps.length, triggeredSteps));
  for (let s = 0; s < limit; s++) {
    for (const item of timeline.steps[s]) {
      const cur = map[item.elementId] ?? { visible: true };
      const cls = animationClass(item.anim);
      if (item.phase === 'exit') {
        if (item.anim.type === 'disappear') {
          map[item.elementId] = { visible: false, key: `${item.elementId}-${item.order}` };
          continue;
        }
        map[item.elementId] = {
          visible: true,
          animClass: cls,
          durationMs: item.durationMs,
          delayMs: item.startMs,
          key: `${item.elementId}-${item.order}`,
        };
        continue;
      }
      if (item.phase === 'emphasis') {
        map[item.elementId] = {
          visible: true,
          animClass: cls,
          durationMs: item.durationMs,
          delayMs: item.startMs,
          key: `${item.elementId}-${item.order}`,
        };
        continue;
      }
      map[item.elementId] = {
        visible: true,
        animClass: cls,
        durationMs: item.durationMs,
        delayMs: item.startMs,
        key: `${item.elementId}-${item.order}`,
      };
      void cur;
    }
  }
  return map;
}

export function slideAnimationCount(slide: Slide): number {
  return slide.elements.reduce((n, el) => n + animationsOf(el).length, 0);
}
