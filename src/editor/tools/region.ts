import type { Point, Rect } from '../../types';

/**
 * Export region editing (pure geometry, world coordinates). A region is a normalised rectangle
 * (w, h ≥ 0) with whole-unit corners; it is never part of the document.
 */

export type RegionHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
export type RegionGrip = RegionHandle | 'inside';

/** Smallest region accepted (world units). */
export const MIN_REGION = 4;

const round = (v: number) => Math.round(v) + 0;

/** Rectangle spanned by two corners, dragged in any direction. */
export function regionFromPoints(a: Point, b: Point): Rect {
  const x0 = round(Math.min(a.x, b.x));
  const y0 = round(Math.min(a.y, b.y));
  return { x: x0, y: y0, w: round(Math.max(a.x, b.x)) - x0, h: round(Math.max(a.y, b.y)) - y0 };
}

export function regionHandles(r: Rect): { id: RegionHandle; p: Point }[] {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const x1 = r.x + r.w;
  const y1 = r.y + r.h;
  return [
    { id: 'nw', p: { x: r.x, y: r.y } },
    { id: 'n', p: { x: cx, y: r.y } },
    { id: 'ne', p: { x: x1, y: r.y } },
    { id: 'e', p: { x: x1, y: cy } },
    { id: 'se', p: { x: x1, y: y1 } },
    { id: 's', p: { x: cx, y: y1 } },
    { id: 'sw', p: { x: r.x, y: y1 } },
    { id: 'w', p: { x: r.x, y: cy } },
  ];
}

/** What is under the pointer: a handle (within `tol`), the inside, or nothing. */
export function regionGripAt(r: Rect | null, p: Point, tol: number): RegionGrip | null {
  if (!r) return null;
  for (const h of regionHandles(r)) if (Math.abs(p.x - h.p.x) <= tol && Math.abs(p.y - h.p.y) <= tol) return h.id;
  if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return 'inside';
  return null;
}

/** Region after dragging `grip` by `d` from `orig`. Edges may cross over: the result is normalised. */
export function dragRegion(orig: Rect, grip: RegionGrip, d: Point): Rect {
  if (grip === 'inside') return { ...orig, x: round(orig.x + d.x), y: round(orig.y + d.y) };
  let x0 = orig.x;
  let y0 = orig.y;
  let x1 = orig.x + orig.w;
  let y1 = orig.y + orig.h;
  if (grip.includes('w')) x0 += d.x;
  if (grip.includes('e')) x1 += d.x;
  if (grip.includes('n')) y0 += d.y;
  if (grip.includes('s')) y1 += d.y;
  return regionFromPoints({ x: x0, y: y0 }, { x: x1, y: y1 });
}

export const validRegion = (r: Rect | null): r is Rect => !!r && r.w >= MIN_REGION && r.h >= MIN_REGION;
