// Flexible jumper wires (v0.9.3): routing styles, bend points and connector angles.
// Pure geometry shared by the renderer, hit testing, bounds and region export.
//
// A jumper wire is orthogonal by default (`route` undefined): independent segments joined into
// runs, exactly as before. An 'angled' or 'curve' jumper is ONE wire object from `a` to `b`
// through its bend points `via`: straight legs at any angle (rounded corners) or a smooth
// Catmull-Rom curve (drawn as cubic Béziers) through them. Flexible wires connect only at their
// two ends: their legs never split other wires, never take part in pass-through junctions and
// are never split themselves.
//
// Connector angles `angleA` / `angleB` (degrees, counter-clockwise from +x, the direction the
// connector points into its contact; undefined = Auto, along the wire) turn the connector about
// its contact point, which stays exactly on the wire end. The wire then enters the connector's
// back along that direction.

import type { Point, Rect, Wire, WireEnd } from '../../types';

export type JumperRoute = 'orthogonal' | 'angled' | 'curve';
export const JUMPER_ROUTES: JumperRoute[] = ['orthogonal', 'angled', 'curve'];

/** Bend points allowed on one flexible wire (keeps files and editing sane). */
export const MAX_BEND_POINTS = 32;

/** A jumper wire drawn as one flexible object (angled legs or a curve). */
export function isFlexible(w: Pick<Wire, 'style' | 'route'>): boolean {
  return w.style === 'jumper' && (w.route === 'angled' || w.route === 'curve');
}

export function routeOf(w: Pick<Wire, 'style' | 'route'>): JumperRoute {
  return isFlexible(w) ? w.route! : 'orthogonal';
}

/** a, bend points, b. */
export function wirePoints(w: Pick<Wire, 'a' | 'b' | 'via'>): Point[] {
  return [w.a, ...(w.via ?? []), w.b];
}

/** How far the insulated wire stops short of the contact point for each connector. */
export const TRIM: Record<WireEnd, number> = { none: 0, bare: 5, male: 5, female: 0, clip: 10 };
/** Distance from the contact to the back of the connector body (where the wire enters it). */
export const CONNECTOR_BACK: Record<WireEnd, number> = { none: 8, bare: 5.5, male: 19, female: 16, clip: 24 };

const n = (v: number) => String(Math.round(v * 100) / 100);
const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });
const addP = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const mul = (a: Point, k: number): Point => ({ x: a.x * k, y: a.y * k });
const len = (a: Point) => Math.hypot(a.x, a.y);
const unitOf = (v: Point): Point => {
  const l = len(v) || 1;
  return { x: v.x / l, y: v.y / l };
};
const unit = (a: Point, b: Point) => {
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / l, y: (b.y - a.y) / l, l };
};

/** Unit vector of an angle in degrees, counter-clockwise from +x (screen y points down). */
export function angleVector(deg: number): Point {
  const r = (deg * Math.PI) / 180;
  return { x: Math.cos(r), y: -Math.sin(r) };
}

/** Angle in degrees (counter-clockwise from +x, 0…360) of a screen-space direction. */
export function vectorAngle(v: Point): number {
  const d = (Math.atan2(-v.y, v.x) * 180) / Math.PI;
  return Math.round(((d % 360) + 360) % 360 * 100) / 100;
}

/** Normalise a stored connector angle: finite, 0 ≤ a < 360, 2 decimals; else undefined (Auto). */
export function normAngle(v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  return Math.round((((v % 360) + 360) % 360) * 100) / 100;
}

/** SVG path of a polyline with rounded corners, trimmed at both ends. */
export function roundedPath(points: Point[], radius: number, trimStart = 0, trimEnd = 0): string {
  const pts = trimPolyline(points, trimStart, trimEnd);
  if (pts.length < 2) return '';
  let d = `M${n(pts[0].x)} ${n(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = unit(pts[i - 1], pts[i]);
    const b = unit(pts[i], pts[i + 1]);
    const straight = Math.abs(a.x * b.y - a.y * b.x) < 1e-6;
    const r = straight ? 0 : Math.min(radius, a.l / 2, b.l / 2);
    if (r <= 0.01) {
      d += `L${n(pts[i].x)} ${n(pts[i].y)}`;
      continue;
    }
    d += `L${n(pts[i].x - a.x * r)} ${n(pts[i].y - a.y * r)}Q${n(pts[i].x)} ${n(pts[i].y)} ${n(pts[i].x + b.x * r)} ${n(pts[i].y + b.y * r)}`;
  }
  const last = pts[pts.length - 1];
  return d + `L${n(last.x)} ${n(last.y)}`;
}

/** The polyline with its first / last point moved inwards (never past 45 % of that leg). */
function trimPolyline(points: Point[], trimStart: number, trimEnd: number): Point[] {
  const pts = points.map((p) => ({ ...p }));
  if (pts.length < 2) return pts;
  const cut = (i: number, j: number, t: number) => {
    const u = unit(pts[i], pts[j]);
    const d = Math.min(t, u.l * 0.45);
    pts[i] = { x: pts[i].x + u.x * d, y: pts[i].y + u.y * d };
  };
  if (trimStart) cut(0, 1, trimStart);
  if (trimEnd) cut(pts.length - 1, pts.length - 2, trimEnd);
  return pts;
}

export interface JumperShapeInput {
  /** Contact at the start, corners / bend points, contact at the end. */
  points: Point[];
  route: JumperRoute;
  radius: number;
  start: WireEnd;
  end: WireEnd;
  /** Manual connector angles (degrees); undefined = Auto. */
  startAngle?: number;
  endAngle?: number;
}

export interface JumperShape {
  /** SVG path of the insulated wire. */
  d: string;
  /** Polyline approximating the drawn wire (hit testing, bounds). */
  samples: Point[];
  /** Unit directions the start / end connectors point into their contacts. */
  startDir: Point;
  endDir: Point;
}

const CURVE_STEPS = 14;

/** Geometry of one jumper run: the wire path and the connector directions. */
export function jumperShape(o: JumperShapeInput): JumperShape {
  const P = o.points;
  const k = P.length - 1;
  const autoStart = unitOf(sub(P[0], P[1]));
  const autoEnd = unitOf(sub(P[k], P[k - 1]));
  const startDir = o.startAngle !== undefined ? angleVector(o.startAngle) : autoStart;
  const endDir = o.endAngle !== undefined ? angleVector(o.endAngle) : autoEnd;
  const manualS = o.startAngle !== undefined;
  const manualE = o.endAngle !== undefined;

  if (o.route !== 'curve') {
    if (!manualS && !manualE) {
      // Exactly the pre-0.9.3 drawing for orthogonal runs.
      return { d: roundedPath(P, o.radius, TRIM[o.start], TRIM[o.end]), samples: trimPolyline(P, TRIM[o.start], TRIM[o.end]), startDir, endDir };
    }
    // Manual angle: the wire runs straight out of the connector's back, then on to the path.
    const pts: Point[] = [];
    if (manualS) pts.push(sub(P[0], mul(startDir, TRIM[o.start])), sub(P[0], mul(startDir, CONNECTOR_BACK[o.start])));
    else pts.push(P[0]);
    pts.push(...P.slice(1, k));
    if (manualE) pts.push(sub(P[k], mul(endDir, CONNECTOR_BACK[o.end])), sub(P[k], mul(endDir, TRIM[o.end])));
    else pts.push(P[k]);
    const d = roundedPath(pts, o.radius, manualS ? 0 : TRIM[o.start], manualE ? 0 : TRIM[o.end]);
    return { d, samples: trimPolyline(pts, manualS ? 0 : TRIM[o.start], manualE ? 0 : TRIM[o.end]), startDir, endDir };
  }

  // Curve: Catmull-Rom through S, bend points, E (cubic Béziers), tangent-continuous with the
  // connectors at both ends.
  const S = manualS ? sub(P[0], mul(startDir, CONNECTOR_BACK[o.start])) : P[0];
  const E = manualE ? sub(P[k], mul(endDir, CONNECTOR_BACK[o.end])) : P[k];
  const Q = [S, ...P.slice(1, k), E];
  const m = Q.length - 1;
  const tStart = manualS ? mul(startDir, -1) : unitOf(sub(Q[1], Q[0]));
  const tEnd = manualE ? endDir : unitOf(sub(Q[m], Q[m - 1]));
  const tangents = Q.map((_, i) => {
    if (i === 0) return mul(tStart, len(sub(Q[1], Q[0])) * (manualS ? 0.75 : 1));
    if (i === m) return mul(tEnd, len(sub(Q[m], Q[m - 1])) * (manualE ? 0.75 : 1));
    return mul(sub(Q[i + 1], Q[i - 1]), 0.5);
  });
  // Auto ends: trim along the start of the curve (the connector covers the first few units).
  const curve: Point[] = [];
  const segs: [Point, Point, Point, Point][] = [];
  for (let i = 0; i < m; i++) {
    segs.push([Q[i], addP(Q[i], mul(tangents[i], 1 / 3)), sub(Q[i + 1], mul(tangents[i + 1], 1 / 3)), Q[i + 1]]);
  }
  const bez = (s: [Point, Point, Point, Point], t: number): Point => {
    const u = 1 - t;
    return {
      x: u * u * u * s[0].x + 3 * u * u * t * s[1].x + 3 * u * t * t * s[2].x + t * t * t * s[3].x,
      y: u * u * u * s[0].y + 3 * u * u * t * s[1].y + 3 * u * t * t * s[2].y + t * t * t * s[3].y,
    };
  };
  for (const [i, s] of segs.entries()) for (let j = i === 0 ? 0 : 1; j <= CURVE_STEPS; j++) curve.push(bez(s, j / CURVE_STEPS));
  // Start / end trims for Auto ends move the first / last Bézier point along its tangent.
  const trimS = manualS ? 0 : Math.min(TRIM[o.start], len(sub(Q[1], Q[0])) * 0.45);
  const trimE = manualE ? 0 : Math.min(TRIM[o.end], len(sub(Q[m], Q[m - 1])) * 0.45);
  if (trimS) {
    segs[0][0] = addP(segs[0][0], mul(tStart, trimS));
    curve[0] = segs[0][0];
  }
  if (trimE) {
    segs[m - 1][3] = sub(segs[m - 1][3], mul(tEnd, trimE));
    curve[curve.length - 1] = segs[m - 1][3];
  }
  let d = '';
  const samples: Point[] = [];
  if (manualS) {
    const c = sub(P[0], mul(startDir, TRIM[o.start]));
    d += `M${n(c.x)} ${n(c.y)}L${n(S.x)} ${n(S.y)}`;
    samples.push(c);
  } else d += `M${n(segs[0][0].x)} ${n(segs[0][0].y)}`;
  for (const s of segs) d += `C${n(s[1].x)} ${n(s[1].y)} ${n(s[2].x)} ${n(s[2].y)} ${n(s[3].x)} ${n(s[3].y)}`;
  samples.push(...curve);
  if (manualE) {
    const c = sub(P[k], mul(endDir, TRIM[o.end]));
    d += `L${n(c.x)} ${n(c.y)}`;
    samples.push(c);
  }
  return { d, samples, startDir, endDir };
}

/** Geometry of a single flexible wire (its own run). */
export function flexibleShape(w: Wire, radius: number, start: WireEnd = w.capA ?? 'none', end: WireEnd = w.capB ?? 'none'): JumperShape {
  return jumperShape({ points: wirePoints(w), route: routeOf(w), radius, start, end, startAngle: w.angleA, endAngle: w.angleB });
}

/** Distance from p to a polyline. */
export function distToPolyline(p: Point, pts: Point[]): number {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)));
  }
  return pts.length === 1 ? Math.hypot(p.x - pts[0].x, p.y - pts[0].y) : best;
}

export function polylineBounds(pts: Point[]): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

const centerCache = new WeakMap<Wire, Point[]>();

/** The drawn centre line of a wire: its segment, or the sampled flexible path (cached per object). */
export function wireCenterline(w: Wire): Point[] {
  if (!isFlexible(w)) return [w.a, w.b];
  let c = centerCache.get(w);
  if (!c) {
    c = flexibleShape(w, typeof w.radius === 'number' ? w.radius : 6, 'none', 'none').samples;
    centerCache.set(w, c);
  }
  return c;
}

/** Distance from p to the drawn centre line of a wire. */
export function wireDistance(w: Wire, p: Point): number {
  return distToPolyline(p, wireCenterline(w));
}

/**
 * Distance from p to where something may connect to the wire. Ordinary wires and orthogonal
 * jumpers: anywhere on the segment; flexible jumpers: only their two ends.
 */
export function connectableDistance(w: Pick<Wire, 'a' | 'b' | 'style' | 'route'>, p: Point): number {
  if (!isFlexible(w)) return distToPolyline(p, [w.a, w.b]);
  return Math.min(Math.hypot(p.x - w.a.x, p.y - w.a.y), Math.hypot(p.x - w.b.x, p.y - w.b.y));
}

/** Bounding box of a wire's centre line (flexible wires: the drawn path, ends included). */
export function wireRect(w: Wire): Rect {
  return isFlexible(w) ? polylineBounds([w.a, w.b, ...wireCenterline(w)]) : polylineBounds([w.a, w.b]);
}

/**
 * Index at which a new bend point at `p` belongs in `w.via` (after the leg of the drawn path
 * nearest to p).
 */
export function bendInsertIndex(w: Wire, p: Point): number {
  const pts = wirePoints(w);
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = distToPolyline(p, [pts[i], pts[i + 1]]);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/**
 * Orthogonal polyline through the given points (an elbow between points that are not aligned):
 * used when a flexible jumper is converted back to orthogonal segments.
 */
export function orthogonalize(pts: Point[]): Point[] {
  const out: Point[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = out[out.length - 1];
    const b = pts[i];
    if (Math.abs(a.x - b.x) > 0.01 && Math.abs(a.y - b.y) > 0.01) out.push({ x: b.x, y: a.y });
    out.push(b);
  }
  // Drop repeated and collinear middle points.
  const clean: Point[] = [];
  for (const p of out) {
    const l = clean[clean.length - 1];
    if (l && Math.abs(l.x - p.x) < 0.01 && Math.abs(l.y - p.y) < 0.01) continue;
    clean.push(p);
  }
  return clean.filter((p, i) => {
    if (i === 0 || i === clean.length - 1) return true;
    const a = clean[i - 1];
    const b = clean[i + 1];
    return !((Math.abs(a.x - p.x) < 0.01 && Math.abs(p.x - b.x) < 0.01) || (Math.abs(a.y - p.y) < 0.01 && Math.abs(p.y - b.y) < 0.01));
  });
}

/**
 * A wire with every point (ends and bend points) passed through `pf`, and its manual connector
 * angles turned the same way (works for translation, rotation and mirroring).
 */
export function mapWire(w: Wire, pf: (p: Point) => Point): Wire {
  const out: Wire = { ...w, a: pf(w.a), b: pf(w.b) };
  if (w.via) out.via = w.via.map(pf);
  const turn = (p: Point, deg: number | undefined) => {
    if (deg === undefined) return undefined;
    const q = pf(p);
    return normAngle(vectorAngle(sub(pf(addP(p, mul(angleVector(deg), 100))), q)));
  };
  if (w.angleA !== undefined) out.angleA = turn(w.a, w.angleA);
  if (w.angleB !== undefined) out.angleB = turn(w.b, w.angleB);
  return out;
}

/** Snap a direction from `from` to `to` to multiples of `step` degrees (keeps the length). */
export function snapAngle(from: Point, to: Point, step = 15): Point {
  const v = sub(to, from);
  const l = len(v);
  if (!l) return to;
  const a = Math.round(vectorAngle(v) / step) * step;
  return addP(from, mul(angleVector(a), l));
}
