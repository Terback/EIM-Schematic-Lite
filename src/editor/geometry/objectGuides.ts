// v0.9.4 Smart Guides for moving and resizing objects (PowerPoint style): edges, centres, equal
// spacing and equal size. Pure; the editor shows the guides in its overlay only (never saved
// or exported). Tolerances are world units (callers convert from screen pixels).

import type { Point, Rect } from '../../types';
import type { SnapGuide } from './smartSnap';

const EPS = 0.01;
type Axis = 'x' | 'y';

const lo = (r: Rect, a: Axis) => (a === 'x' ? r.x : r.y);
const len = (r: Rect, a: Axis) => (a === 'x' ? r.w : r.h);
const hi = (r: Rect, a: Axis) => lo(r, a) + len(r, a);
const other = (a: Axis): Axis => (a === 'x' ? 'y' : 'x');
const overlaps = (a: Rect, b: Rect, ax: Axis) => lo(a, ax) < hi(b, ax) && lo(b, ax) < hi(a, ax);
const shift = (r: Rect, a: Axis, d: number): Rect => (a === 'x' ? { ...r, x: r.x + d } : { ...r, y: r.y + d });
const pt = (a: Axis, along: number, across: number): Point => (a === 'x' ? { x: along, y: across } : { x: across, y: along });

/** Lines of a rectangle on one axis: start edge, centre, end edge. */
const lines = (r: Rect, a: Axis) => [lo(r, a), lo(r, a) + len(r, a) / 2, hi(r, a)];

/** Neighbours on axis `a` that share the cross-axis band with `m`, sorted by position. */
function band(m: Rect, others: Rect[], a: Axis): Rect[] {
  return others.filter((o) => overlaps(o, m, other(a))).sort((p, q) => lo(p, a) - lo(q, a));
}

/** Offsets on axis `a` that would make `m` equally spaced with its neighbours. */
function spacingOffsets(m: Rect, others: Rect[], a: Axis): number[] {
  const b = band(m, others, a);
  const before = b.filter((o) => hi(o, a) <= lo(m, a) + len(m, a) / 2).sort((p, q) => hi(q, a) - hi(p, a));
  const after = b.filter((o) => lo(o, a) >= lo(m, a) + len(m, a) / 2).sort((p, q) => lo(p, a) - lo(q, a));
  const out: number[] = [];
  const [l1, l2] = before;
  const [r1, r2] = after;
  if (l1 && l2 && hi(l2, a) <= lo(l1, a)) out.push(hi(l1, a) + (lo(l1, a) - hi(l2, a)) - lo(m, a));
  if (r1 && r2 && hi(r1, a) <= lo(r2, a)) out.push(lo(r1, a) - (lo(r2, a) - hi(r1, a)) - hi(m, a));
  if (l1 && r1) out.push((hi(l1, a) + lo(r1, a) - len(m, a)) / 2 - lo(m, a));
  return out;
}

/** Best offset on one axis within `tol` (alignment lines first, then equal spacing). */
function bestOffset(m: Rect, others: Rect[], a: Axis, tol: number): number | null {
  let best: number | null = null;
  const consider = (d: number) => {
    if (Math.abs(d) <= tol && (best === null || Math.abs(d) < Math.abs(best) - EPS)) best = d;
  };
  for (const o of others) for (const ml of lines(m, a)) for (const ol of lines(o, a)) consider(ol - ml);
  for (const d of spacingOffsets(m, others, a)) consider(d);
  return best;
}

/** The guides that hold for rectangle `m` exactly (after snapping). */
export function guidesFor(m: Rect, others: Rect[]): SnapGuide[] {
  const out: SnapGuide[] = [];
  for (const a of ['x', 'y'] as Axis[]) {
    const c = other(a);
    // Alignment lines: one guide per matched line, spanning every object on it.
    const seen = new Set<number>();
    for (const ml of lines(m, a)) {
      const hits = others.filter((o) => lines(o, a).some((ol) => Math.abs(ol - ml) < EPS));
      if (!hits.length || seen.has(Math.round(ml * 100))) continue;
      seen.add(Math.round(ml * 100));
      const from = Math.min(lo(m, c), ...hits.map((o) => lo(o, c)));
      const to = Math.max(hi(m, c), ...hits.map((o) => hi(o, c)));
      // axis 'x' guides are vertical lines at x = ml (SnapGuide: axis = coordinate held).
      out.push({ axis: a, value: ml, from: pt(a, ml, from), to: pt(a, ml, to) });
    }
    // Equal spacing: mark every gap of the run that matches one of m's gaps.
    const b = band(m, others, a);
    const before = b.filter((o) => hi(o, a) <= lo(m, a) + EPS).sort((p, q) => hi(q, a) - hi(p, a))[0];
    const after = b.filter((o) => lo(o, a) >= hi(m, a) - EPS).sort((p, q) => lo(p, a) - lo(q, a))[0];
    const gaps: [Rect, Rect][] = [];
    const seq = [...b, m].sort((p, q) => lo(p, a) - lo(q, a));
    for (let i = 1; i < seq.length; i++) if (hi(seq[i - 1], a) <= lo(seq[i], a) + EPS) gaps.push([seq[i - 1], seq[i]]);
    const mine = [before && ([before, m] as [Rect, Rect]), after && ([m, after] as [Rect, Rect])].filter((g): g is [Rect, Rect] => !!g);
    const size = (g: [Rect, Rect]) => lo(g[1], a) - hi(g[0], a);
    const equal = gaps.filter((g) => mine.some((q) => q !== g && Math.abs(size(q) - size(g)) < 0.5 && size(g) > EPS));
    if (equal.length >= 2 && equal.some((g) => g[0] === m || g[1] === m)) {
      for (const g of equal) {
        const across = (Math.max(lo(g[0], c), lo(g[1], c)) + Math.min(hi(g[0], c), hi(g[1], c))) / 2;
        out.push({ axis: other(a), value: across, from: pt(a, hi(g[0], a), across), to: pt(a, lo(g[1], a), across), kind: 'gap' });
      }
    }
  }
  return out;
}

/**
 * Snap a moving rectangle: returns the offset to add (0 where nothing is within `tol`) and the
 * guides that hold afterwards. `lock` (the previous result's absolute position) is kept while
 * the pointer stays within 1.5 × tol of it, so guides do not flicker between candidates.
 */
export function moveGuides(
  m: Rect,
  others: Rect[],
  tol: number,
  lock: { x?: number; y?: number } = {},
): { d: Point; guides: SnapGuide[]; lock: { x?: number; y?: number } } {
  const d = { x: 0, y: 0 };
  const next: { x?: number; y?: number } = {};
  for (const a of ['x', 'y'] as Axis[]) {
    const held = lock[a];
    let off: number | null = held !== undefined && Math.abs(held - lo(m, a)) <= tol * 1.5 ? held - lo(m, a) : null;
    if (off === null) off = bestOffset(m, others, a, tol);
    if (off !== null) {
      d[a] = off;
      next[a] = lo(m, a) + off;
    }
  }
  const snapped = shift(shift(m, 'x', d.x), 'y', d.y);
  return { d, guides: guidesFor(snapped, others), lock: next };
}

/**
 * Resizing: snap the moving edge coordinate `v` on axis `a` (the fixed edge at `fixed`) to other
 * objects' edges / centres or to another object's size. Returns the snapped value and size guides.
 */
export function resizeSnap(v: number, fixed: number, a: Axis, others: Rect[], tol: number): { v: number; size: Rect | null } {
  let best: number | null = null;
  let size: Rect | null = null;
  const consider = (t: number, s: Rect | null) => {
    if (Math.abs(t - v) <= tol && (best === null || Math.abs(t - v) < Math.abs(best - v) - EPS)) {
      best = t;
      size = s;
    }
  };
  const dir = v >= fixed ? 1 : -1;
  for (const o of others) {
    for (const l of lines(o, a)) consider(l, null);
    consider(fixed + dir * len(o, a), o);
  }
  return { v: best ?? v, size };
}

/** Guide pair for an equal size: a dimension line through the resized box and through `o`. */
export function sizeGuides(m: Rect, o: Rect, a: Axis): SnapGuide[] {
  const c = other(a);
  const mk = (r: Rect): SnapGuide => {
    const across = hi(r, c) + 6;
    return { axis: c, value: across, from: pt(a, lo(r, a), across), to: pt(a, hi(r, a), across), kind: 'size' };
  };
  return [mk(m), mk(o)];
}
