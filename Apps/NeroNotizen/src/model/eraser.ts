import type { Stroke, StrokePoint } from './types';

export function distancePointToSegment(p: StrokePoint, a: StrokePoint, b: StrokePoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function strokeDistance(stroke: Stroke, p: StrokePoint): number {
  const pts = stroke.points;
  if (!pts.length) return Infinity;
  if (pts.length === 1) return Math.hypot(p.x - pts[0].x, p.y - pts[0].y);
  let min = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const d = distancePointToSegment(p, pts[i - 1], pts[i]);
    if (d < min) min = d;
  }
  return min;
}

export function strokeHitByPoint(stroke: Stroke, p: StrokePoint, radius: number): boolean {
  const halfWidth = (stroke.tool === 'highlighter' ? stroke.width * 2.2 : stroke.width) / 2;
  return strokeDistance(stroke, p) <= radius + halfWidth;
}

/** Entfernt alle Striche, die dem Radierpunkt nahekommen. */
export function eraseStrokesNear(strokes: Stroke[], p: StrokePoint, radius: number): Stroke[] {
  return strokes.filter((s) => !strokeHitByPoint(s, p, radius));
}

/** Prüft, ob ein Stück des Radierpfads (a→b) einen Strich trifft. */
export function strokeHitByPath(stroke: Stroke, a: StrokePoint, b: StrokePoint, radius: number): boolean {
  const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / Math.max(2, radius / 2)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    if (strokeHitByPoint(stroke, p, radius)) return true;
  }
  return false;
}

export function eraseStrokesNearPath(strokes: Stroke[], a: StrokePoint, b: StrokePoint, radius: number): Stroke[] {
  return strokes.filter((s) => !strokeHitByPath(s, a, b, radius));
}
