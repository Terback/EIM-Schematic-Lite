import type { Point, SchematicDoc, Wire } from '../../types';
import type { GetSym } from '../tools/docOps';
import { pinWorldPositions } from './bounds';
import { distToSegment, pointKey, samePoint } from './snap';
import { connectableDistance, isFlexible } from './jumperPath';

// Geometric junction rules (no netlist). At a point P:
//   E = wire endpoints at P, I = wires passing straight through P, N = component pins at P.
// Branches = E + 2·I + N, counted only where at least one wire ENDS (E ≥ 1), so two wires that
// merely cross (E = 0) never connect. A dot is drawn when branches ≥ 3.
// The rule only looks at geometry, so it is independent of drawing order, and recomputing it
// from the document after undo / redo / load / any edit always gives the same answer.

const EPS = 0.01;

/** Is p strictly inside segment w (on it, but not at either end)? */
export function inWireInterior(w: { a: Point; b: Point; style?: Wire['style']; route?: Wire['route'] }, p: Point, eps = EPS): boolean {
  // Flexible jumpers (angled / curve) connect only at their ends.
  if (isFlexible(w)) return false;
  if (samePoint(p, w.a, eps) || samePoint(p, w.b, eps)) return false;
  return distToSegment(p, w.a, w.b) <= eps;
}

const isHoriz = (w: Wire) => Math.abs(w.a.y - w.b.y) < EPS;
const isVert = (w: Wire) => Math.abs(w.a.x - w.b.x) < EPS;
const k1 = (v: number) => String(Math.round(v * 100) / 100);

/** Spatial index of wires by axis so interior lookups are not O(wires) for every point. */
export class WireIndex {
  private h = new Map<string, Wire[]>();
  private v = new Map<string, Wire[]>();
  private other: Wire[] = [];
  constructor(wires: Wire[]) {
    for (const w of wires) {
      if (isHoriz(w) && !isVert(w)) push(this.h, k1(w.a.y), w);
      else if (isVert(w) && !isHoriz(w)) push(this.v, k1(w.a.x), w);
      else if (!samePoint(w.a, w.b)) this.other.push(w);
    }
  }
  /** Wires that pass straight through p (p strictly interior). */
  through(p: Point): Wire[] {
    const out: Wire[] = [];
    for (const w of this.h.get(k1(p.y)) ?? []) if (inWireInterior(w, p)) out.push(w);
    for (const w of this.v.get(k1(p.x)) ?? []) if (inWireInterior(w, p)) out.push(w);
    for (const w of this.other) if (inWireInterior(w, p)) out.push(w);
    return out;
  }
}

function push<T>(m: Map<string, T[]>, k: string, v: T) {
  const a = m.get(k);
  if (a) a.push(v);
  else m.set(k, [v]);
}

export interface PointInfo {
  p: Point;
  ends: Wire[];
  through: Wire[];
  pins: number;
  /** Breadboard holes here: they attach a wire end but never count as a branch (no dots on boards). */
  holes: number;
}

/** Connection info for every point where at least one wire ends. */
export function endpointInfo(doc: SchematicDoc, getSym: GetSym): Map<string, PointInfo> {
  const info = new Map<string, PointInfo>();
  for (const w of doc.wires) {
    if (samePoint(w.a, w.b)) continue;
    for (const p of [w.a, w.b]) {
      const k = pointKey(p);
      const e = info.get(k);
      if (e) e.ends.push(w);
      else info.set(k, { p: { x: p.x, y: p.y }, ends: [w], through: [], pins: 0, holes: 0 });
    }
  }
  if (!info.size) return info;
  const idx = new WireIndex(doc.wires);
  for (const e of info.values()) e.through = idx.through(e.p);
  for (const c of doc.components) {
    const sym = getSym(c.symbolId);
    const board = sym.physical?.kind === 'breadboard';
    for (const p of pinWorldPositions(c, sym)) {
      const e = info.get(pointKey(p));
      if (e) {
        if (board) e.holes++;
        else e.pins++;
      }
    }
  }
  return info;
}

export const branchCount = (e: PointInfo) => e.ends.length + 2 * e.through.length + e.pins;

/** Points that need an automatic junction dot (≥ 3 branches). */
export function autoJunctionPoints(doc: SchematicDoc, getSym: GetSym): Point[] {
  const out: Point[] = [];
  for (const e of endpointInfo(doc, getSym).values()) if (branchCount(e) >= 3) out.push(e.p);
  return out;
}

/**
 * Colour of a junction dot from the wires meeting there: the shared custom colour when every
 * branch has the same one, otherwise undefined (theme junction colour — also used for mixed
 * colours). Colour never decides whether a dot exists.
 */
export function dotColor(wires: Wire[]): string | undefined {
  const colors = new Set(wires.map((w) => w.color?.toLowerCase() ?? ''));
  if (colors.size !== 1) return undefined;
  const [c] = colors;
  return c || undefined;
}

export interface JunctionDot {
  p: Point;
  /** Explicit (J) junction id. */
  id?: string;
  /** Shared custom wire colour, if any. */
  color?: string;
}

/** All dots to draw: automatic ones plus explicit (J) junctions, without duplicates. */
export function junctionDots(doc: SchematicDoc, getSym: GetSym): JunctionDot[] {
  return junctionDotsWithWires(doc, getSym).map((d) => d.dot);
}

/**
 * v0.9.4: every dot with the wires that meet there (ends and wires passing through). The
 * renderer draws a dot at the layer of the highest of those wires (`dotLayerKey`).
 */
export function junctionDotsWithWires(doc: SchematicDoc, getSym: GetSym): { dot: JunctionDot; wires: Wire[] }[] {
  const seen = new Set<string>();
  const out: { dot: JunctionDot; wires: Wire[] }[] = [];
  const info = endpointInfo(doc, getSym);
  let idx: WireIndex | null = null;
  const wiresAt = (p: Point): Wire[] => {
    const e = info.get(pointKey(p));
    if (e) return [...e.ends, ...e.through];
    idx ??= new WireIndex(doc.wires);
    return idx.through(p);
  };
  const dot = (p: Point, id?: string): { dot: JunctionDot; wires: Wire[] } => {
    const wires = wiresAt(p);
    const color = dotColor(wires);
    return { dot: { p, ...(id ? { id } : {}), ...(color ? { color } : {}) }, wires };
  };
  for (const j of doc.junctions) {
    const k = pointKey(j);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(dot({ x: j.x, y: j.y }, j.id));
  }
  for (const e of info.values()) {
    if (branchCount(e) < 3) continue;
    // Jumper wires are physical illustrations: no schematic junction dots on them.
    if (e.ends.some((w) => w.style === 'jumper') || e.through.some((w) => w.style === 'jumper')) continue;
    const k = pointKey(e.p);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(dot(e.p));
  }
  return out;
}

/** Wire endpoints that touch nothing else (no pin, wire or junction): shown as open ends in the editor. */
export function danglingEnds(doc: SchematicDoc, getSym: GetSym): Point[] {
  // Net labels sitting on a wire end count as a deliberate termination.
  const jk = new Set([...doc.junctions.map(pointKey), ...doc.texts.filter((t) => t.kind === 'label').map(pointKey)]);
  const out: Point[] = [];
  for (const [k, e] of endpointInfo(doc, getSym)) {
    if (e.ends.length === 1 && !e.through.length && !e.pins && !e.holes && !jk.has(k)) out.push(e.p);
  }
  return out;
}

/** Is p on any wire (end or interior; flexible jumpers: ends only)? */
export function onAnyWire(doc: SchematicDoc, p: Point, eps = EPS): boolean {
  return doc.wires.some((w) => connectableDistance(w, p) <= eps);
}

/** Points where two wires cross or touch (orthogonal segments only). */
export function wireIntersections(wires: Wire[]): Point[] {
  const hs = wires.filter((w) => isHoriz(w) && !isVert(w));
  const vs = wires.filter((w) => isVert(w) && !isHoriz(w));
  const out: Point[] = [];
  for (const h of hs) {
    const x0 = Math.min(h.a.x, h.b.x);
    const x1 = Math.max(h.a.x, h.b.x);
    for (const v of vs) {
      const y0 = Math.min(v.a.y, v.b.y);
      const y1 = Math.max(v.a.y, v.b.y);
      if (v.a.x >= x0 - EPS && v.a.x <= x1 + EPS && h.a.y >= y0 - EPS && h.a.y <= y1 + EPS) {
        out.push({ x: v.a.x, y: h.a.y });
      }
    }
  }
  return out;
}

/** Closest point on segment a–b to p. */
export function projectOnSegment(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return { x: a.x, y: a.y };
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return { x: a.x + t * dx, y: a.y + t * dy };
}
