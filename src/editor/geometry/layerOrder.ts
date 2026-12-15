// Layer order of the circuit (v0.9.2): components, wires and texts share one drawing band
// between the breadboards (always the base) and the front annotation shapes.
//
// Every object has an optional `z`. Without it the default order applies: components (z 0),
// then wires (z 1), then texts (z 2), so wires are drawn over part artwork and texts over both.
// Ties are broken by that type rank and then by array order. `z` is graphics only: it never
// affects placement, anchors, snapping, junctions, connectivity or breadboard assemblies.
//
// The layer commands act on whole objects: a component, a text, or a drawn wire path (every
// segment joined end to end, so a jumper wire and its end connectors move as one).

import type { GetSym } from '../tools/docOps';
import type { ComponentInstance, Rect, SchematicDoc, TextItem, Wire } from '../../types';
import { componentFullRect, inflate, rectsIntersect, textItemLayout } from './bounds';
import { pointKey } from './snap';
import { isFlexible, wireRect } from './jumperPath';
import type { StackOp } from './shapes';

export type LayerKind = 'component' | 'wire' | 'text';

/** Default `z` per kind (also the tie-break rank). */
export const DEFAULT_Z: Record<LayerKind, number> = { component: 0, wire: 1, text: 2 };

/** Sort key of one drawable: effective z, kind rank, array index. */
export interface LayerKey {
  z: number;
  rank: number;
  idx: number;
}

export function compareKeys(a: LayerKey, b: LayerKey): number {
  return a.z - b.z || a.rank - b.rank || a.idx - b.idx;
}

/**
 * v0.9.4: layer of a junction dot = the highest layer of its wires: drawn right after that wire
 * (and after anything else sharing its z and rank), so a wire sent behind a part takes its dot
 * with it, and with default keys every dot is still above every wire. A dot with no wire (a
 * lone explicit junction) stays on top of the band.
 */
export function dotLayerKey(wires: Wire[], indexOf: (w: Wire) => number): LayerKey {
  if (!wires.length) return { z: Number.POSITIVE_INFINITY, rank: 0, idx: 0 };
  const top = wires.map((w) => wireKey(w, indexOf(w))).reduce((a, b) => (compareKeys(a, b) >= 0 ? a : b));
  return { z: top.z, rank: top.rank, idx: Number.MAX_SAFE_INTEGER };
}

const effZ = (v: number | undefined, kind: LayerKind) => (typeof v === 'number' && Number.isFinite(v) ? v : DEFAULT_Z[kind]);

export const componentKey = (c: ComponentInstance, idx: number): LayerKey => ({ z: effZ(c.z, 'component'), rank: 0, idx });
export const wireKey = (w: Wire, idx: number): LayerKey => ({ z: effZ(w.z, 'wire'), rank: 1, idx });
export const textKey = (t: TextItem, idx: number): LayerKey => ({ z: effZ(t.z, 'text'), rank: 2, idx });

/** Breadboards are the base of an assembly: never part of the layer band. */
export function isBoardComponent(c: ComponentInstance, getSym: GetSym): boolean {
  return getSym(c.symbolId).physical?.kind === 'breadboard';
}

/** One object the layer commands move: its ids (a wire path has several), key and bounds. */
export interface LayerUnit {
  kind: LayerKind;
  ids: string[];
  key: LayerKey;
  bounds: Rect;
}

/**
 * Wire paths: wires joined end to end through points where exactly two wire ends meet (the same
 * rule as a jumper wire's style unit). A flexible jumper (angled / curve) is always a path of its
 * own, as it is drawn. Returns groups of wire indices.
 */
export function wirePaths(wires: Wire[]): number[][] {
  const parent = wires.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const at = new Map<string, number[]>();
  wires.forEach((w, i) => {
    for (const p of [w.a, w.b]) {
      const k = pointKey(p);
      const l = at.get(k);
      if (l) l.push(i);
      else at.set(k, [i]);
    }
  });
  for (const l of at.values()) {
    if (l.length === 2 && !isFlexible(wires[l[0]]) && !isFlexible(wires[l[1]])) parent[find(l[0])] = find(l[1]);
  }
  const groups = new Map<number, number[]>();
  wires.forEach((_, i) => {
    const r = find(i);
    const g = groups.get(r);
    if (g) g.push(i);
    else groups.set(r, [i]);
  });
  return [...groups.values()];
}

const union = (r: Rect, s: Rect): Rect => {
  const x = Math.min(r.x, s.x);
  const y = Math.min(r.y, s.y);
  return { x, y, w: Math.max(r.x + r.w, s.x + s.w) - x, h: Math.max(r.y + r.h, s.y + s.h) - y };
};

/** All layer units, bottom to top. */
export function layerUnits(doc: SchematicDoc, getSym: GetSym): LayerUnit[] {
  const units: LayerUnit[] = [];
  doc.components.forEach((c, i) => {
    if (isBoardComponent(c, getSym)) return;
    units.push({ kind: 'component', ids: [c.id], key: componentKey(c, i), bounds: componentFullRect(c, getSym(c.symbolId)) });
  });
  for (const g of wirePaths(doc.wires)) {
    const ws = g.map((i) => doc.wires[i]);
    // A path is drawn at its topmost segment's key (jumper runs are drawn whole).
    const key = g.map((i) => wireKey(doc.wires[i], i)).reduce((a, b) => (compareKeys(a, b) >= 0 ? a : b));
    // Inflated for the stroke and end connectors (a clip reaches ~12 units past the end).
    // A connector turned by a manual angle can reach its full length (24) in any direction.
    const turned = ws.some((w) => w.angleA !== undefined || w.angleB !== undefined);
    const bounds = inflate(ws.map((w) => wireRect(w)).reduce(union), turned ? 26 : ws.some((w) => w.style === 'jumper') ? 14 : 3);
    units.push({ kind: 'wire', ids: ws.map((w) => w.id), key, bounds });
  }
  doc.texts.forEach((t, i) => units.push({ kind: 'text', ids: [t.id], key: textKey(t, i), bounds: textItemLayout(t).rect }));
  return units.sort((a, b) => compareKeys(a.key, b.key));
}

/** Ids among `ids` that the layer commands act on (breadboards excluded). */
export function layerTargetIds(doc: SchematicDoc, ids: Iterable<string>, getSym: GetSym): string[] {
  const set = new Set(ids);
  return [
    ...doc.components.filter((c) => set.has(c.id) && !isBoardComponent(c, getSym)).map((c) => c.id),
    ...doc.wires.filter((w) => set.has(w.id)).map((w) => w.id),
    ...doc.texts.filter((t) => set.has(t.id)).map((t) => t.id),
  ];
}

/**
 * Bring to front / forward, send backward / to back for components, wire paths and texts.
 * Forward / backward step past the next object that overlaps (PowerPoint style); front / back go
 * to the top / bottom of the band (never below the breadboards). The new order is written as `z`
 * on every object of the band: z = position − count, so all are negative and objects created
 * later (default z 0 / 1 / 2) still appear on top in the default order. Returns `doc` unchanged
 * when the order does not change.
 */
export function reorderLayers(doc: SchematicDoc, ids: Iterable<string>, op: StackOp, getSym: GetSym): SchematicDoc {
  const set = new Set(ids);
  const units = layerUnits(doc, getSym);
  const isSel = (u: LayerUnit) => u.ids.some((id) => set.has(id));
  if (!units.some(isSel)) return doc;
  let order = [...units];
  const overlaps = (a: LayerUnit, b: LayerUnit) => rectsIntersect(a.bounds, b.bounds);
  if (op === 'front') order = [...order.filter((u) => !isSel(u)), ...order.filter(isSel)];
  else if (op === 'back') order = [...order.filter(isSel), ...order.filter((u) => !isSel(u))];
  else if (op === 'forward') {
    for (const u of order.filter(isSel).reverse()) {
      const i = order.indexOf(u);
      const j = order.findIndex((o, k) => k > i && !isSel(o) && overlaps(u, o));
      if (j < 0) continue;
      order.splice(i, 1);
      order.splice(j, 0, u); // j shifted down by one: lands just above the overlapped unit
    }
  } else {
    for (const u of order.filter(isSel)) {
      const i = order.indexOf(u);
      let j = -1;
      for (let k = i - 1; k >= 0; k--) {
        if (!isSel(order[k]) && overlaps(u, order[k])) {
          j = k;
          break;
        }
      }
      if (j < 0) continue;
      order.splice(i, 1);
      order.splice(j, 0, u); // just below the overlapped unit
    }
  }
  if (order.every((u, i) => u === units[i])) return doc;

  const z = new Map<string, number>();
  order.forEach((u, i) => {
    for (const id of u.ids) z.set(id, i - order.length);
  });
  const setZ = <T extends { id: string; z?: number }>(o: T): T => (z.has(o.id) && o.z !== z.get(o.id) ? { ...o, z: z.get(o.id) } : o);
  return { ...doc, components: doc.components.map(setZ), wires: doc.wires.map(setZ), texts: doc.texts.map(setZ) };
}
