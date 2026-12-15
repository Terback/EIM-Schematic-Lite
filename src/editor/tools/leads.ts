// Stretchable lead edits (v0.9.4): move or reset the lead tips of one physical part. Pure document
// operations: wires ending on a moved tip follow it (rubber-banded like a resize), the body never
// moves, other pins never move, and the part's breadboard seat is re-evaluated.

import type { ComponentInstance, Point, SchematicDoc } from '../../types';
import { pinWorldPositions } from '../geometry/bounds';
import { pointKey, samePoint } from '../geometry/snap';
import { clampTip, hasLeads, leadOf } from '../geometry/leads';
import { stretchWires, type GetSym } from './docOps';
import { settleMounts } from './breadboard';

const r2 = (v: number) => Math.round(v * 100) / 100;

/**
 * `doc` with the stretched tips of component `id` replaced by `tips` (pin id → symbol-local tip;
 * undefined or {} = every lead as designed). Tips equal to the default are not stored.
 */
export function setLeadTips(doc: SchematicDoc, id: string, tips: Record<string, Point> | undefined, getSym: GetSym): SchematicDoc {
  const i = doc.components.findIndex((c) => c.id === id);
  if (i < 0) return doc;
  const c = doc.components[i];
  const sym = getSym(c.symbolId);
  if (!hasLeads(sym)) return doc;
  const clean: Record<string, Point> = {};
  for (const [pin, p] of Object.entries(tips ?? {})) {
    const lead = leadOf(sym, pin);
    if (!lead) continue;
    const q = clampTip(lead, { x: r2(p.x), y: r2(p.y) });
    if (!samePoint(q, lead.path[lead.path.length - 1])) clean[pin] = q;
  }
  const { leads: _old, ...rest } = c;
  const next: ComponentInstance = Object.keys(clean).length ? { ...rest, leads: clean } : rest;
  if (JSON.stringify(next.leads ?? null) === JSON.stringify(c.leads ?? null)) return doc;

  // Wires on a moved tip follow it; pins of every other component (and breadboard holes) stay.
  const from = pinWorldPositions(c, sym);
  const to = pinWorldPositions(next, sym);
  const deltas = new Map<string, Point>();
  from.forEach((p, k) => {
    if (!samePoint(p, to[k])) deltas.set(pointKey(p), { x: to[k].x - p.x, y: to[k].y - p.y });
  });
  const fixedPins = new Set<string>();
  for (const o of doc.components) if (o.id !== id) for (const p of pinWorldPositions(o, getSym(o.symbolId))) fixedPins.add(pointKey(p));
  // A tip leaving a breadboard hole leaves the wires plugged into that hole where they are.
  for (const k of [...deltas.keys()]) if (fixedPins.has(k)) deltas.delete(k);
  const components = doc.components.map((x, k) => (k === i ? next : x));
  let out: SchematicDoc = { ...doc, components };
  if (deltas.size) {
    const { wires, pointMoves } = stretchWires(doc, new Set(), deltas, fixedPins);
    const junctions = doc.junctions.map((j) => {
      const k = pointKey(j);
      const d = deltas.get(k);
      if (d) return { ...j, x: j.x + d.x, y: j.y + d.y };
      const m = pointMoves.get(k);
      return m ? { ...j, x: m.x, y: m.y } : j;
    });
    out = { ...out, wires, junctions };
  }
  return settleMounts(out, [id], getSym);
}

/** Move one lead tip of component `id` to symbol-local `p`. */
export function setLeadTip(doc: SchematicDoc, id: string, pin: string, p: Point, getSym: GetSym): SchematicDoc {
  const c = doc.components.find((x) => x.id === id);
  if (!c) return doc;
  return setLeadTips(doc, id, { ...(c.leads ?? {}), [pin]: p }, getSym);
}

/** Every lead of the components in `ids` back to its designed shape (wires follow). */
export function resetLeads(doc: SchematicDoc, ids: Iterable<string>, getSym: GetSym): SchematicDoc {
  let out = doc;
  for (const id of ids) out = setLeadTips(out, id, undefined, getSym);
  return out;
}
