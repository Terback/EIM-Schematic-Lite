// v0.9.4 Align & Distribute (right-click → Align): pure document operations on whole units.
// A unit is an annotation shape, a plain text, a free-standing component (with its wires
// rubber-banded) or a breadboard with everything mounted on / attached to it. Mounted parts and
// attached annotations never move on their own; net labels never move (they make connections);
// components are never resized.

import type { Point, Rect, SchematicDoc, Shape, SymbolDef } from '../../types';
import { componentBodyRect, textItemLayout, unionRect } from '../geometry/bounds';
import { isLine, shapeBounds } from '../geometry/shapes';
import { dragItems, selectionRect } from './docOps';
import { withAssemblies } from './breadboard';
import { isBreadboard } from '../../library/breadboard';

type GetSym = (id: string) => SymbolDef;

export type AlignOp =
  | 'left'
  | 'center'
  | 'right'
  | 'top'
  | 'middle'
  | 'bottom'
  | 'dist-h'
  | 'dist-v'
  | 'match-w'
  | 'match-h'
  | 'match-size';

export interface AlignUnit {
  /** Ids moved together. */
  ids: Set<string>;
  rect: Rect;
  /** Contains components (their moves keep the grid when Grid Snap is on). */
  circuit: boolean;
  /** The unit is one annotation shape (resizable by Match). */
  shape?: Shape;
}

/** The units of a selection, in selection order; `skipped` = selected objects that stay put. */
export function alignUnits(doc: SchematicDoc, ids: string[], getSym: GetSym): { units: AlignUnit[]; skipped: number } {
  const sel = new Set(ids);
  const units: AlignUnit[] = [];
  const taken = new Set<string>();
  let skipped = 0;
  const boards = new Set(doc.components.filter((c) => sel.has(c.id) && isBreadboard(getSym(c.symbolId))).map((c) => c.id));
  // Everything that rides on a selected board belongs to that board's unit.
  const riders = new Map<string, string>();
  for (const b of boards) for (const id of withAssemblies(doc, new Set([b]), getSym)) if (id !== b) riders.set(id, b);
  for (const id of ids) {
    if (taken.has(id)) continue;
    if (riders.has(id) && !boards.has(id)) continue; // moves with its board
    const c = doc.components.find((k) => k.id === id);
    if (c) {
      if (boards.has(c.id)) {
        const set = withAssemblies(doc, new Set([c.id]), getSym);
        set.forEach((x) => taken.add(x));
        units.push({ ids: set, rect: selectionRect(doc, set, getSym) ?? componentBodyRect(c, getSym(c.symbolId)), circuit: true });
      } else if (c.mount) skipped++;
      else units.push({ ids: new Set([id]), rect: componentBodyRect(c, getSym(c.symbolId)), circuit: true });
      continue;
    }
    const sh = (doc.shapes ?? []).find((k) => k.id === id);
    if (sh) {
      if (sh.mount) skipped++;
      else units.push({ ids: new Set([id]), rect: shapeBounds(sh), circuit: false, shape: sh });
      continue;
    }
    const t = doc.texts.find((k) => k.id === id);
    if (t) {
      if (t.kind === 'label' || t.mount) skipped++;
      else units.push({ ids: new Set([id]), rect: textItemLayout(t).rect, circuit: false });
    }
    // Wires and junctions are not units: they follow the parts they are connected to.
  }
  return { units, skipped };
}

const snapTo = (v: number, g: number) => Math.round(v / g) * g;

/**
 * Apply one Align / Distribute / Match command. `grid` > 0: component moves are rounded to the
 * grid so pins stay on it. Returns the new document (unchanged when nothing applies).
 */
export function alignDoc(doc: SchematicDoc, ids: string[], op: AlignOp, getSym: GetSym, grid = 0): SchematicDoc {
  const { units } = alignUnits(doc, ids, getSym);
  if (op === 'match-w' || op === 'match-h' || op === 'match-size') return matchSize(doc, units, op);
  const moves = new Map<AlignUnit, Point>();
  if (op === 'dist-h' || op === 'dist-v') {
    if (units.length < 3) return doc;
    const h = op === 'dist-h';
    const lo = (r: Rect) => (h ? r.x : r.y);
    const len = (r: Rect) => (h ? r.w : r.h);
    const sorted = [...units].sort((a, b) => lo(a.rect) - lo(b.rect) || lo(a.rect) + len(a.rect) - (lo(b.rect) + len(b.rect)));
    const first = sorted[0].rect;
    const last = sorted[sorted.length - 1].rect;
    const total = sorted.reduce((a, u) => a + len(u.rect), 0);
    // Equal gaps between neighbours (not equal centre distances); first and last stay.
    const gap = (lo(last) + len(last) - lo(first) - total) / (sorted.length - 1);
    let at = lo(first) + len(first) + gap;
    for (const u of sorted.slice(1, -1)) {
      const d = at - lo(u.rect);
      moves.set(u, h ? { x: d, y: 0 } : { x: 0, y: d });
      at += len(u.rect) + gap;
    }
  } else {
    if (units.length < 2) return doc;
    let all: Rect | null = null;
    for (const u of units) all = unionRect(all, u.rect);
    const b = all!;
    for (const u of units) {
      const r = u.rect;
      let d: Point = { x: 0, y: 0 };
      if (op === 'left') d = { x: b.x - r.x, y: 0 };
      else if (op === 'right') d = { x: b.x + b.w - (r.x + r.w), y: 0 };
      else if (op === 'center') d = { x: b.x + b.w / 2 - (r.x + r.w / 2), y: 0 };
      else if (op === 'top') d = { x: 0, y: b.y - r.y };
      else if (op === 'bottom') d = { x: 0, y: b.y + b.h - (r.y + r.h) };
      else if (op === 'middle') d = { x: 0, y: b.y + b.h / 2 - (r.y + r.h / 2) };
      moves.set(u, d);
    }
  }
  let out = doc;
  for (const [u, d0] of moves) {
    const d = u.circuit && grid > 0 ? { x: snapTo(d0.x, grid), y: snapTo(d0.y, grid) } : d0;
    if (Math.abs(d.x) < 1e-9 && Math.abs(d.y) < 1e-9) continue;
    out = dragItems(out, u.ids, d, getSym);
  }
  return out;
}

/**
 * Match Width / Height / Size to the first selected resizable shape (the key object). Only
 * annotation box shapes are resized (never components, lines or texts); shapes with a locked
 * aspect ratio keep it. The top-left corner of each shape stays where it is.
 */
function matchSize(doc: SchematicDoc, units: AlignUnit[], op: AlignOp): SchematicDoc {
  const shapes = units.map((u) => u.shape).filter((s): s is Shape => !!s && !isLine(s));
  if (shapes.length < 2) return doc;
  const ref = shapes[0];
  const next = new Map<string, Shape>();
  for (const s of shapes.slice(1)) {
    let w = op === 'match-h' ? s.w : ref.w;
    let h = op === 'match-w' ? s.h : ref.h;
    if (s.lockAspect) {
      const k = s.h / s.w;
      if (op === 'match-h') w = h / k;
      else h = w * k;
    }
    if (w !== s.w || h !== s.h) next.set(s.id, { ...s, w, h });
  }
  if (!next.size) return doc;
  return { ...doc, shapes: doc.shapes.map((s) => next.get(s.id) ?? s) };
}
