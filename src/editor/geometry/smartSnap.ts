// v0.9.4: smart snap for ordinary schematic wires (pure, unit-tested).
//
// Target priority: 1 pins / connection anchors, 2 wire ends / junctions (and a point on a wire,
// for T-connections), 3 horizontal / vertical alignment, 4 the grid (when Grid Snap is on),
// 5 the free cursor. Alignment is visual only: it moves the cursor onto the X or Y of a target
// and shows a dashed guide, but never connects anything.
import type { Point } from '../../types';
import { dist, distToSegment, nearestPoint, samePoint, snapValue } from './snap';

export type SnapKind = 'pin' | 'end' | 'wire' | 'align' | 'grid' | 'free';

/** A temporary editor guide: the cursor shares `axis` = value with `from` (drawn from → to). */
export interface SnapGuide {
  axis: 'x' | 'y';
  value: number;
  from: Point;
  to: Point;
  /** v0.9.4 object guides: 'gap' = equal spacing, 'size' = equal size (absent = alignment line). */
  kind?: 'gap' | 'size';
}

/** Alignment kept from the previous pointer position (hysteresis). */
export interface AlignLock {
  x?: number;
  y?: number;
}

export interface SmartSnapInput {
  raw: Point;
  /** Connection radius (world units): pins, wire ends, wires. */
  connectR: number;
  /** Alignment acquisition radius (world units); released beyond ALIGN_RELEASE × this. */
  alignR: number;
  pins: Point[];
  ends: Point[];
  /** Segments that accept T-connections (ordinary wires only). */
  wires: { a: Point; b: Point }[];
  /** Points the cursor may align with (pins, wire ends, junctions, the wire being drawn). */
  alignPoints: Point[];
  /** Horizontal / vertical wire segments the cursor may align with. */
  alignSegments?: { a: Point; b: Point }[];
  grid: number;
  gridOn: boolean;
  lock?: AlignLock;
}

export interface SmartSnapResult {
  p: Point;
  kind: SnapKind;
  guides: SnapGuide[];
  lock: AlignLock;
}

/** Release factor: an alignment holds until the cursor is this many times the radius away. */
export const ALIGN_RELEASE = 1.6;
/** Screen pixels: connection snap, alignment acquisition. */
export const CONNECT_PX = 10;
export const ALIGN_PX = 6;

const round2 = (v: number) => Math.round(v * 100) / 100;

function projectOnSegment(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return { ...a };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/**
 * Best alignment on one axis: the target coordinate nearest the cursor within the radius (a
 * previously locked value gets the larger release radius, so the guide does not flicker), ties
 * broken by the nearest target along the other axis. Returns the guide's source point too.
 */
function alignAxis(
  axis: 'x' | 'y',
  raw: Point,
  points: Point[],
  segments: { a: Point; b: Point }[],
  r: number,
  locked: number | undefined,
): { value: number; from: Point } | null {
  const other = axis === 'x' ? 'y' : 'x';
  let best: { value: number; from: Point; d: number; along: number } | null = null;
  const consider = (value: number, from: Point) => {
    const d = Math.abs(raw[axis] - value);
    const limit = locked !== undefined && Math.abs(value - locked) < 1e-6 ? r * ALIGN_RELEASE : r;
    if (d > limit) return;
    const along = Math.abs(raw[other] - from[other]);
    // A tiny along-distance means the cursor is on the target itself: no guide is useful.
    if (!best || d < best.d - 1e-6 || (Math.abs(d - best.d) <= 1e-6 && along < best.along)) best = { value, from, d, along };
  };
  for (const p of points) consider(p[axis], p);
  for (const s of segments) {
    // A horizontal segment gives a Y target (axis 'y'), a vertical one an X target.
    const fixed = axis === 'y' ? s.a.y === s.b.y : s.a.x === s.b.x;
    if (!fixed) continue;
    consider(s.a[axis], projectOnSegment(raw, s.a, s.b));
  }
  const b = best as { value: number; from: Point } | null;
  return b ? { value: b.value, from: b.from } : null;
}

export function smartSnap(i: SmartSnapInput): SmartSnapResult {
  const { raw } = i;
  // 1. Pins and connection anchors (true coordinates, never put on the grid).
  const pin = nearestPoint(raw, i.pins, i.connectR);
  if (pin) return { p: pin, kind: 'pin', guides: [], lock: {} };
  // 2. Wire ends and junctions.
  const end = nearestPoint(raw, i.ends, i.connectR);
  if (end) return { p: end, kind: 'end', guides: [], lock: {} };
  const grid = i.gridOn ? { x: snapValue(raw.x, i.grid), y: snapValue(raw.y, i.grid) } : raw;
  // 2b. A point on a nearby wire (T-connection): grid coordinate along it when it lies on it.
  let wire: { a: Point; b: Point } | null = null;
  let wd = i.connectR;
  for (const w of i.wires) {
    const d = distToSegment(raw, w.a, w.b);
    if (d <= wd) {
      wd = d;
      wire = w;
    }
  }
  if (wire) {
    const onGrid = projectOnSegment(grid, wire.a, wire.b);
    const p = distToSegment(onGrid, wire.a, wire.b) < 0.01 && dist(onGrid, raw) <= i.connectR * 1.5 ? onGrid : projectOnSegment(raw, wire.a, wire.b);
    return { p: { x: round2(p.x), y: round2(p.y) }, kind: 'wire', guides: [], lock: {} };
  }
  // 3. Horizontal / vertical alignment (at most one guide per axis).
  const segs = i.alignSegments ?? [];
  const ax = alignAxis('x', raw, i.alignPoints, segs, i.alignR, i.lock?.x);
  const ay = alignAxis('y', raw, i.alignPoints, segs, i.alignR, i.lock?.y);
  if (ax || ay) {
    // 4. The axis without alignment still uses the grid (or stays free).
    const p = { x: ax ? ax.value : grid.x, y: ay ? ay.value : grid.y };
    const guides: SnapGuide[] = [];
    if (ax && !samePoint(ax.from, p)) guides.push({ axis: 'x', value: ax.value, from: ax.from, to: p });
    if (ay && !samePoint(ay.from, p)) guides.push({ axis: 'y', value: ay.value, from: ay.from, to: p });
    return { p, kind: 'align', guides, lock: { ...(ax ? { x: ax.value } : {}), ...(ay ? { y: ay.value } : {}) } };
  }
  // 4 / 5. Grid, else free.
  return { p: i.gridOn ? grid : { ...raw }, kind: i.gridOn ? 'grid' : 'free', guides: [], lock: {} };
}

// ───────────────────────── Routing posture (direction hysteresis) ─────────────────────────

/**
 * Elbow posture of the leg being drawn from `last` towards the pointer: horizontal first or
 * vertical first. Nothing is decided until the pointer has moved `threshold` (world units) from
 * the corner; once decided it holds while the pointer stays on that side, and flips only when
 * the movement is clearly along the other axis (the first axis back within `threshold`, the
 * other beyond 2 × `threshold`). Returning near the corner releases it.
 */
export function routePosture(last: Point, pointer: Point, current: boolean | null, threshold: number): boolean | null {
  const dx = Math.abs(pointer.x - last.x);
  const dy = Math.abs(pointer.y - last.y);
  if (Math.max(dx, dy) < threshold) return dx < threshold / 2 && dy < threshold / 2 ? null : current;
  if (current === null) return dx >= dy;
  if (current && dx < threshold && dy > 2 * threshold) return false;
  if (!current && dy < threshold && dx > 2 * threshold) return true;
  return current;
}

// ───────────────────────── Finalised path cleanup ─────────────────────────

const collinear = (a: Point, b: Point, c: Point) => (a.x === b.x && b.x === c.x) || (a.y === b.y && b.y === c.y);

/** Duplicate points and redundant collinear (also back-tracking) intermediate points. */
function simplify(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of pts) if (!out.length || !samePoint(out[out.length - 1], p)) out.push({ ...p });
  let changed = true;
  while (changed && out.length > 2) {
    changed = false;
    for (let i = 1; i < out.length - 1; i++) {
      if (collinear(out[i - 1], out[i], out[i + 1])) {
        out.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return out;
}

/**
 * Clean a freshly drawn orthogonal path before it is committed: duplicate points, zero-length
 * segments, collinear and back-tracking intermediate points, and tiny accidental jogs (shorter
 * than `tiny`) between two parallel legs when a later or earlier leg can absorb the offset.
 * The two ends never move, so jogs that an off-grid end needs are kept. Pure; only for a new
 * path (saved drawings are never cleaned).
 */
export function cleanWirePath(points: Point[], tiny: number): Point[] {
  let pts = simplify(points);
  for (let guard = 0; guard < 20; guard++) {
    let done = true;
    const n = pts.length;
    for (let i = 1; i + 1 <= n - 2; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = dist(a, b);
      if (len === 0 || len >= tiny) continue;
      const vertical = a.x === b.x;
      const d = vertical ? { x: 0, y: a.y - b.y } : { x: a.x - b.x, y: 0 };
      // Forward: shift b and the point after it (that point's next leg is parallel to the jog,
      // so it absorbs the offset). Needs that point to be interior.
      if (i + 2 <= n - 2) {
        const c = pts[i + 2];
        const next = pts[i + 3];
        const absorbs = vertical ? c.x === next.x : c.y === next.y;
        if (absorbs) {
          pts = pts.map((p, k) => (k === i + 1 || k === i + 2 ? { x: round2(p.x + d.x), y: round2(p.y + d.y) } : p));
          pts = simplify(pts);
          done = false;
          break;
        }
      }
      // Backward: shift a and the point before it.
      if (i - 1 >= 1) {
        const c = pts[i - 1];
        const prev = pts[i - 2];
        const absorbs = vertical ? c.x === prev.x : c.y === prev.y;
        if (absorbs) {
          pts = pts.map((p, k) => (k === i || k === i - 1 ? { x: round2(p.x - d.x), y: round2(p.y - d.y) } : p));
          pts = simplify(pts);
          done = false;
          break;
        }
      }
    }
    if (done) break;
  }
  return pts;
}
