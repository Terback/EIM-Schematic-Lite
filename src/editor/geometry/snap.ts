import type { Point } from '../../types';

export const GRID = 10;

export function snapValue(v: number, grid: number): number {
  return Math.round(v / grid) * grid + 0;
}

export function snapPoint(p: Point, grid: number, enabled = true): Point {
  if (!enabled) return { x: p.x, y: p.y };
  return { x: snapValue(p.x, grid), y: snapValue(p.y, grid) };
}

export function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function samePoint(a: Point, b: Point, eps = 0.01): boolean {
  return Math.abs(a.x - b.x) < eps && Math.abs(a.y - b.y) < eps;
}

export function pointKey(p: Point): string {
  return `${Math.round(p.x * 100) / 100},${Math.round(p.y * 100) / 100}`;
}

/** Nearest candidate within `radius` (world units), or null. */
export function nearestPoint(p: Point, candidates: Point[], radius: number): Point | null {
  let best: Point | null = null;
  let bestD = radius;
  for (const c of candidates) {
    const d = dist(p, c);
    if (d <= bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/**
 * Orthogonal route from `a` to `b` with a single elbow.
 * `horizontalFirst` chooses which leg comes first.
 */
export function orthoRoute(a: Point, b: Point, horizontalFirst: boolean): Point[] {
  if (a.x === b.x || a.y === b.y) return [a, b];
  const corner = horizontalFirst ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
  return [a, corner, b];
}

export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return dist(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/** Is p on segment a–b (within eps)? */
export function onSegment(p: Point, a: Point, b: Point, eps = 0.5): boolean {
  return distToSegment(p, a, b) <= eps;
}
