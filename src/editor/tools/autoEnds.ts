// V2.1.10 Automatic jumper connector ends. A jumper drawn while the "Connectors" preference is
// Auto carries `Wire.autoEnds`; every commit sets the connector at EACH free end from what that
// end touches (and, for a breadboard hole, what the other end touches), never from whether it is
// the start or the end of the wire:
//   VEGO contact    → female Dupont, always
//   Zoolark contact → female Dupont, always
//   breadboard hole → alligator clip when the other end is on VEGO; male Dupont when the other
//                     end is on Zoolark or on another breadboard hole
//   anything else (MEGO, MEGO Dual, parts off a board, modules, open ends …) → no connector.
// Instruments are recognised by their symbol metadata (`instrument.type`), never by name or
// reference, so rotation, mirroring, scale and the VEGO / Zoolark mode make no difference, and
// the rules are symmetric (drawing direction does not matter). A user's choice in the wire
// dialog clears the flag, so manual connectors are never overwritten. Graphics only: connector
// ends never affect connectivity, junctions or simulation. Pure, DOM-free.

import type { Point, SchematicDoc, SymbolDef, Wire, WireEnd } from '../../types';
import { pinWorldPositions } from '../geometry/bounds';
import { pointKey } from '../geometry/snap';
import { jumperRuns } from '../renderer/jumperRender';

/** What a jumper end touches, for the connector rules. */
export type EndKind = 'hole' | 'vego' | 'zoolark' | 'other';

/** Connector at an end touching `own` whose other end touches `other` (endpoint-aware). */
export function autoEndFor(own: EndKind, other: EndKind): WireEnd {
  if (own === 'vego' || own === 'zoolark') return 'female';
  if (own === 'hole') return other === 'vego' ? 'clip' : other === 'zoolark' || other === 'hole' ? 'male' : 'none';
  return 'none';
}

/** Connectors at both ends of a jumper whose ends touch `a` and `b`: symmetric by construction. */
export function autoEndPair(a: EndKind, b: EndKind): [WireEnd, WireEnd] {
  return [autoEndFor(a, b), autoEndFor(b, a)];
}

/**
 * Index of the points the circuit offers to a jumper end: instrument contacts first (VEGO /
 * Zoolark by `instrument.type`; any other instrument, e.g. MEGO or MEGO Dual seated on a rail,
 * makes its point 'other' so its own behaviour is kept), then breadboard holes.
 */
export function endKindIndex(doc: SchematicDoc, getSym: (id: string) => SymbolDef | undefined): Map<string, EndKind> {
  const holes = new Set<string>();
  const inst = new Map<string, EndKind>();
  for (const c of doc.components) {
    const sym = getSym(c.symbolId);
    if (!sym) continue;
    const type = sym.instrument?.type;
    const board = sym.physical?.kind === 'breadboard';
    if (!type && !board) continue;
    for (const p of pinWorldPositions(c, sym)) {
      const k = pointKey(p);
      if (board) holes.add(k);
      else if (!inst.has(k) || inst.get(k) === 'other') inst.set(k, type === 'vego' ? 'vego' : type === 'zoolark' ? 'zoolark' : 'other');
    }
  }
  const out = new Map<string, EndKind>();
  for (const k of holes) out.set(k, 'hole');
  for (const [k, v] of inst) out.set(k, v);
  return out;
}

const kindAt = (idx: Map<string, EndKind>, p: Point): EndKind => idx.get(pointKey(p)) ?? 'other';

/**
 * Set the connector ends of every jumper run whose wires all carry `autoEnds`. Returns `doc`
 * itself when nothing changes (so a commit stays a no-op). Only `capA` / `capB` change; colour,
 * routing, angles and everything else are kept.
 */
export function applyAutoEnds(doc: SchematicDoc, getSym: (id: string) => SymbolDef | undefined): SchematicDoc {
  if (!doc.wires.some((w) => w.autoEnds)) return doc;
  const runs = jumperRuns(doc.wires).filter((r) => r.wires.every((w) => w.autoEnds));
  if (!runs.length) return doc;
  const idx = endKindIndex(doc, getSym);
  const patch = new Map<string, Wire>();
  const cur = (w: Wire) => patch.get(w.id) ?? w;
  const setCap = (w0: Wire, p: Point, cap: WireEnd) => {
    const w = cur(w0);
    // The end of the wire at the run's free end (a closed one-wire loop has both there: use a).
    const key = pointKey(w.a) === pointKey(p) ? 'capA' : 'capB';
    const want = cap === 'none' ? undefined : cap;
    if (w[key] === want) return;
    const next: Wire = { ...w };
    if (want) next[key] = want;
    else delete next[key];
    patch.set(w.id, next);
  };
  for (const run of runs) {
    const p0 = run.points[0];
    const p1 = run.points[run.points.length - 1];
    const [c0, c1] = autoEndPair(kindAt(idx, p0), kindAt(idx, p1));
    // Only free ends carry connectors (a run end joined to another jumper has none).
    if (run.start !== undefined) setCap(run.wires[0], p0, c0);
    if (run.end !== undefined) setCap(run.wires[run.wires.length - 1], p1, c1);
  }
  if (!patch.size) return doc;
  return { ...doc, wires: doc.wires.map((w) => patch.get(w.id) ?? w) };
}

/** Mark the wires `ids` (jumpers only) as following the Auto connector rules. */
export function markAutoEnds(doc: SchematicDoc, ids: Iterable<string>): SchematicDoc {
  const s = new Set(ids);
  if (!doc.wires.some((w) => s.has(w.id) && w.style === 'jumper' && !w.autoEnds)) return doc;
  return { ...doc, wires: doc.wires.map((w) => (s.has(w.id) && w.style === 'jumper' && !w.autoEnds ? { ...w, autoEnds: true as const } : w)) };
}

/**
 * A connector set on an Auto wire by any edit (the wire dialog, a script, a future command) is a
 * manual choice: a wire whose ends stayed where they were but whose capA / capB changed loses
 * `autoEnds`, so applyAutoEnds never overwrites it. Wires whose ends moved (reconnection,
 * dragging, splits, merges) keep the flag and are re-evaluated. Returns `next` when unchanged.
 */
export function keepManualEnds(next: SchematicDoc, prev: SchematicDoc): SchematicDoc {
  if (next === prev || !next.wires.some((w) => w.autoEnds)) return next;
  const before = new Map(prev.wires.map((w) => [w.id, w]));
  const same = (p: Point, q: Point) => p.x === q.x && p.y === q.y;
  let changed = false;
  const wires = next.wires.map((w) => {
    const o = before.get(w.id);
    if (!w.autoEnds || !o || !same(w.a, o.a) || !same(w.b, o.b) || (w.capA === o.capA && w.capB === o.capB)) return w;
    changed = true;
    const { autoEnds: _e, ...rest } = w;
    return rest;
  });
  return changed ? { ...next, wires } : next;
}
