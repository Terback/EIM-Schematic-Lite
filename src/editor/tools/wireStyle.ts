// Wire style editing (schematic ↔ jumper, jumper thickness / corner radius / end connectors,
// routing and connector angles). Pure document operations; graphics only (never affects
// connectivity or junction rules).
//
// Routing conversion keeps both ends where they are:
//  - orthogonal → angled / curve: the drawn run becomes ONE wire whose corners are its bend points;
//  - angled / curve → orthogonal (or schematic): the bend points become orthogonal corners
//    (an elbow is added between points that are not aligned), split into ordinary segments;
//  - angled ↔ curve: only the route changes.

import type { Point, SchematicDoc, Wire, WireEnd } from '../../types';
import { pointKey, samePoint } from '../geometry/snap';
import { JUMPER_RADIUS, JUMPER_WIDTH, jumperRadius, jumperRuns, jumperWidth } from '../renderer/jumperRender';
import { MAX_BEND_POINTS, isFlexible, orthogonalize, wirePoints, type JumperRoute } from '../geometry/jumperPath';
import { inWireInterior } from '../geometry/junctions';
import { newId } from '../../utils/id';

export interface WireStyleEdit {
  jumper: boolean;
  width: number;
  radius: number;
  start: WireEnd;
  end: WireEnd;
  /** Jumper routing (default orthogonal). */
  route?: JumperRoute;
  /** Manual connector angles in degrees (undefined = Auto, along the wire). */
  startAngle?: number;
  endAngle?: number;
}

/**
 * The wires in `ids` plus every wire joined to them end-to-end through points where exactly two
 * wire ends meet (a drawn path with its corners): the unit a jumper wire's style applies to.
 */
export function wireChainIds(doc: SchematicDoc, ids: Iterable<string>): string[] {
  const at = new Map<string, Wire[]>();
  for (const w of doc.wires) {
    for (const p of [w.a, w.b]) {
      const k = pointKey(p);
      const l = at.get(k);
      if (l) l.push(w);
      else at.set(k, [w]);
    }
  }
  const out = new Set(ids);
  const queue = doc.wires.filter((w) => out.has(w.id));
  while (queue.length) {
    const w = queue.pop()!;
    // A flexible jumper is a whole wire on its own: chains never pass through it.
    if (isFlexible(w)) continue;
    for (const p of [w.a, w.b]) {
      const l = at.get(pointKey(p))!;
      if (l.length !== 2 || l.some(isFlexible)) continue;
      for (const o of l) {
        if (!out.has(o.id)) {
          out.add(o.id);
          queue.push(o);
        }
      }
    }
  }
  return doc.wires.filter((w) => out.has(w.id)).map((w) => w.id);
}

/** Current style of the wires (from the first jumper run among them, else schematic defaults). */
export function currentWireStyle(doc: SchematicDoc, ids: string[]): WireStyleEdit {
  const s = new Set(ids);
  const run = jumperRuns(doc.wires).find((r) => r.wires.some((w) => s.has(w.id)));
  if (!run) return { jumper: false, width: JUMPER_WIDTH, radius: JUMPER_RADIUS, start: 'none', end: 'none' };
  return {
    jumper: true,
    width: jumperWidth(run.wires[0]),
    radius: jumperRadius(run.wires[0]),
    start: run.start ?? 'none',
    end: run.end ?? 'none',
    ...(run.route ? { route: run.route } : {}),
    ...(run.startAngle !== undefined ? { startAngle: run.startAngle } : {}),
    ...(run.endAngle !== undefined ? { endAngle: run.endAngle } : {}),
  };
}

/** Wires the style applies to: whole chains for jumpers, the selected segments otherwise. */
export function styleTargets(doc: SchematicDoc, ids: string[], jumper: boolean): string[] {
  const s = new Set(ids);
  const any = jumper || doc.wires.some((w) => s.has(w.id) && w.style === 'jumper');
  return any ? wireChainIds(doc, ids) : doc.wires.filter((w) => s.has(w.id)).map((w) => w.id);
}

function strip(w: Wire): Wire {
  const { style: _s, width: _w, radius: _r, capA: _a, capB: _b, angleA: _x, angleB: _y, autoEnds: _e, ...rest } = w;
  return rest;
}

/** `w` as plain orthogonal data (no route, no bend points). */
function noRoute(w: Wire): Wire {
  const { route: _r, via: _v, ...rest } = w;
  return rest;
}

/**
 * Re-route the runs touching `targets` to `route`. Returns the new wire list and the ids that
 * now make up the edited wires (conversions create and remove segments).
 */
function convertRoutes(wires: Wire[], targets: Set<string>, route: JumperRoute): { wires: Wire[]; ids: Set<string> } {
  const ids = new Set(targets);
  const remove = new Set<string>();
  const add: Wire[] = [];
  const replace = new Map<string, Wire>();
  for (const run of jumperRuns(wires)) {
    if (!run.wires.some((w) => targets.has(w.id))) continue;
    const first = run.wires[0];
    const current: JumperRoute = run.route ?? 'orthogonal';
    if (current === route) continue;
    if (current !== 'orthogonal' && route !== 'orthogonal') {
      replace.set(first.id, { ...first, route });
      continue;
    }
    if (route === 'orthogonal') {
      // Flexible → orthogonal segments through the bend points.
      const pts = orthogonalize(wirePoints(first));
      const base = noRoute(first);
      const { capA, capB, angleA, angleB, ...plain } = base;
      const segs: Wire[] = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const seg: Wire = { ...plain, id: i === 0 ? first.id : newId('w'), a: { ...pts[i] }, b: { ...pts[i + 1] } };
        if (i === 0 && capA) seg.capA = capA;
        if (i === 0 && angleA !== undefined) seg.angleA = angleA;
        if (i === pts.length - 2 && capB) seg.capB = capB;
        if (i === pts.length - 2 && angleB !== undefined) seg.angleB = angleB;
        segs.push(seg);
      }
      replace.set(first.id, segs[0]);
      for (const sg of segs.slice(1)) {
        add.push(sg);
        ids.add(sg.id);
      }
      continue;
    }
    // Orthogonal run → one flexible wire. Closed loops, and runs whose corners connect to
    // something else (a wire passing through a corner), stay as they are.
    const P = run.points;
    if (samePoint(P[0], P[P.length - 1])) continue;
    const corners = P.slice(1, -1);
    if (corners.some((p) => wires.some((o) => !run.wires.includes(o) && (inWireInterior(o, p) || samePoint(o.a, p) || samePoint(o.b, p))))) continue;
    if (corners.length > MAX_BEND_POINTS) continue;
    const startW = first;
    const endW = run.wires[run.wires.length - 1];
    const capAt = (w: Wire, p: Point) => (samePoint(w.a, p) ? { cap: w.capA, angle: w.angleA } : { cap: w.capB, angle: w.angleB });
    const s0 = capAt(startW, P[0]);
    const e0 = capAt(endW, P[P.length - 1]);
    const { capA: _ca, capB: _cb, angleA: _aa, angleB: _ab, ...plain } = first;
    const merged: Wire = { ...plain, a: { ...P[0] }, b: { ...P[P.length - 1] }, route };
    if (corners.length) merged.via = corners.map((p) => ({ ...p }));
    else delete merged.via;
    if (s0.cap) merged.capA = s0.cap;
    if (s0.angle !== undefined) merged.angleA = s0.angle;
    if (e0.cap) merged.capB = e0.cap;
    if (e0.angle !== undefined) merged.angleB = e0.angle;
    replace.set(first.id, merged);
    for (const w of run.wires.slice(1)) {
      remove.add(w.id);
      ids.delete(w.id);
    }
    ids.add(first.id);
  }
  const out = wires.filter((w) => !remove.has(w.id)).map((w) => replace.get(w.id) ?? w);
  return { wires: [...out, ...add], ids };
}

/** Apply a style to `targets` (see styleTargets); connectors go on the free ends of each run. */
export function applyWireStyle(doc: SchematicDoc, targets: string[], e: WireStyleEdit): SchematicDoc {
  return applyWireStyleIds(doc, targets, e).doc;
}

/** applyWireStyle, also returning the ids of the edited wires afterwards (for the selection). */
export function applyWireStyleIds(doc: SchematicDoc, targets: string[], e: WireStyleEdit): { doc: SchematicDoc; ids: string[] } {
  let s = new Set(targets);
  // V2.1.10: Auto connector ends stay Auto only while the connector choices are left as they were
  // (thickness, radius or routing edited); choosing a connector makes the run manual.
  const was = currentWireStyle(doc, targets);
  const targetWires = doc.wires.filter((w) => s.has(w.id));
  const keepAuto = e.jumper && was.jumper && e.start === was.start && e.end === was.end && targetWires.length > 0 && targetWires.every((w) => w.autoEnds);
  const route: JumperRoute = e.jumper ? (e.route ?? 'orthogonal') : 'orthogonal';
  // Schematic wires and orthogonal jumpers are segments: flatten flexible wires first.
  let wires = doc.wires;
  if (route === 'orthogonal') ({ wires, ids: s } = convertRoutes(wires, s, 'orthogonal'));
  wires = wires.map((w) => {
    if (!s.has(w.id)) return w;
    const base = strip(w);
    if (!e.jumper) return noRoute(base);
    const out: Wire = { ...base, style: 'jumper' };
    if (e.width !== JUMPER_WIDTH) out.width = e.width;
    if (e.radius !== JUMPER_RADIUS) out.radius = e.radius;
    return out;
  });
  if (e.jumper && route !== 'orthogonal') ({ wires, ids: s } = convertRoutes(wires, s, route));
  const manual = e.startAngle !== undefined || e.endAngle !== undefined;
  if (e.jumper && (e.start !== 'none' || e.end !== 'none' || manual)) {
    const caps = new Map<string, Partial<Wire>>();
    for (const run of jumperRuns(wires)) {
      if (!run.wires.some((w) => s.has(w.id))) continue;
      const set = (w: Wire, endPoint: 'first' | 'last', kind: WireEnd, angle: number | undefined) => {
        const p = endPoint === 'first' ? run.points[0] : run.points[run.points.length - 1];
        const a = pointKey(w.a) === pointKey(p);
        const patch: Partial<Wire> = {};
        if (kind !== 'none') patch[a ? 'capA' : 'capB'] = kind;
        if (angle !== undefined) patch[a ? 'angleA' : 'angleB'] = angle;
        caps.set(w.id, { ...(caps.get(w.id) ?? {}), ...patch });
      };
      if (run.start !== undefined) set(run.wires[0], 'first', e.start, e.startAngle);
      if (run.end !== undefined) set(run.wires[run.wires.length - 1], 'last', e.end, e.endAngle);
    }
    wires = wires.map((w) => (caps.has(w.id) ? { ...w, ...caps.get(w.id) } : w));
  }
  if (keepAuto) wires = wires.map((w) => (s.has(w.id) && w.style === 'jumper' ? { ...w, autoEnds: true as const } : w));
  return { doc: { ...doc, wires }, ids: wires.filter((w) => s.has(w.id)).map((w) => w.id) };
}
