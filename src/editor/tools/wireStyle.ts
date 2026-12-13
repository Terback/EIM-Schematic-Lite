// Wire style editing (schematic ↔ jumper, jumper thickness / corner radius / end connectors).
// Pure document operations; graphics only (never affects connectivity or junction rules).

import type { SchematicDoc, Wire, WireEnd } from '../../types';
import { pointKey } from '../geometry/snap';
import { JUMPER_RADIUS, JUMPER_WIDTH, jumperRadius, jumperRuns, jumperWidth } from '../renderer/jumperRender';

export interface WireStyleEdit {
  jumper: boolean;
  width: number;
  radius: number;
  start: WireEnd;
  end: WireEnd;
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
    for (const p of [w.a, w.b]) {
      const l = at.get(pointKey(p))!;
      if (l.length !== 2) continue;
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
  return { jumper: true, width: jumperWidth(run.wires[0]), radius: jumperRadius(run.wires[0]), start: run.start ?? 'none', end: run.end ?? 'none' };
}

/** Wires the style applies to: whole chains for jumpers, the selected segments otherwise. */
export function styleTargets(doc: SchematicDoc, ids: string[], jumper: boolean): string[] {
  const s = new Set(ids);
  const any = jumper || doc.wires.some((w) => s.has(w.id) && w.style === 'jumper');
  return any ? wireChainIds(doc, ids) : doc.wires.filter((w) => s.has(w.id)).map((w) => w.id);
}

function strip(w: Wire): Wire {
  const { style: _s, width: _w, radius: _r, capA: _a, capB: _b, ...rest } = w;
  return rest;
}

/** Apply a style to `targets` (see styleTargets); connectors go on the free ends of each run. */
export function applyWireStyle(doc: SchematicDoc, targets: string[], e: WireStyleEdit): SchematicDoc {
  const s = new Set(targets);
  let wires = doc.wires.map((w) => {
    if (!s.has(w.id)) return w;
    const base = strip(w);
    if (!e.jumper) return base;
    const out: Wire = { ...base, style: 'jumper' };
    if (e.width !== JUMPER_WIDTH) out.width = e.width;
    if (e.radius !== JUMPER_RADIUS) out.radius = e.radius;
    return out;
  });
  if (e.jumper && (e.start !== 'none' || e.end !== 'none')) {
    const caps = new Map<string, Partial<Wire>>();
    for (const run of jumperRuns(wires)) {
      if (!run.wires.some((w) => s.has(w.id))) continue;
      const set = (w: Wire, endPoint: 'first' | 'last', kind: WireEnd) => {
        if (kind === 'none') return;
        const p = endPoint === 'first' ? run.points[0] : run.points[run.points.length - 1];
        const key = pointKey(w.a) === pointKey(p) ? 'capA' : 'capB';
        caps.set(w.id, { ...(caps.get(w.id) ?? {}), [key]: kind });
      };
      if (run.start !== undefined) set(run.wires[0], 'first', e.start);
      if (run.end !== undefined) set(run.wires[run.wires.length - 1], 'last', e.end);
    }
    wires = wires.map((w) => (caps.has(w.id) ? { ...w, ...caps.get(w.id) } : w));
  }
  return { ...doc, wires };
}
