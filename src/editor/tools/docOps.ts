import type {
  Clipboard,
  ComponentInstance,
  Junction,
  Point,
  Rect,
  Rotation,
  SchematicDoc,
  SymbolDef,
  Shape,
  TextItem,
  TextKind,
  Wire,
} from '../../types';
import { newId } from '../../utils/id';
import { noConnectsOf } from './noConnect';
import { componentFullRect, pinWorldPositions, textItemLayout, unionRect } from '../geometry/bounds';
import {
  inverseOrientPoint,
  mirrorAroundX,
  mirrorAroundY,
  mirrorX,
  mirrorY,
  rotateAround,
  rotateCCW,
} from '../geometry/orientation';
import { pointKey, samePoint, snapPoint } from '../geometry/snap';
import { inWireInterior, onAnyWire } from '../geometry/junctions';
import { MAX_BEND_POINTS, isFlexible, mapWire, wireRect } from '../geometry/jumperPath';
import { imagesFor } from '../images/images';
import { mirrorShape, restack, rotateShape, shapeBounds, shapeCenter, translateShape, type StackOp } from '../geometry/shapes';

export type GetSym = (id: string) => SymbolDef;

export function emptyDoc(): SchematicDoc {
  return { components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} };
}

export function isEmptyDoc(d: SchematicDoc): boolean {
  return !d.components.length && !d.wires.length && !d.junctions.length && !d.texts.length && !(d.shapes ?? []).length;
}

export function allIds(doc: SchematicDoc): string[] {
  return [
    ...doc.components.map((c) => c.id),
    ...doc.wires.map((w) => w.id),
    ...doc.junctions.map((j) => j.id),
    ...doc.texts.map((t) => t.id),
    ...(doc.shapes ?? []).map((s) => s.id),
    ...noConnectsOf(doc).map((m) => m.id),
  ];
}

// ───────────────────────── Annotation shapes ─────────────────────────

export function addShape(doc: SchematicDoc, shape: Shape): SchematicDoc {
  return { ...doc, shapes: [...(doc.shapes ?? []), shape] };
}

export function updateShape(doc: SchematicDoc, id: string, patch: Partial<Shape>): SchematicDoc {
  return { ...doc, shapes: (doc.shapes ?? []).map((s) => (s.id === id ? { ...s, ...patch } : s)) };
}

/** Bring to front / forward, send backward / to back (shapes only; the circuit is one block). */
export function stackShapes(doc: SchematicDoc, ids: Iterable<string>, op: StackOp): SchematicDoc {
  return restack(doc, new Set(ids), op);
}

export function findComponent(doc: SchematicDoc, id: string) {
  return doc.components.find((c) => c.id === id);
}

// ───────────────────────── References ─────────────────────────

export function refNumber(ref: string, prefix: string): number | null {
  if (!ref.startsWith(prefix)) return null;
  const rest = ref.slice(prefix.length);
  return /^\d+$/.test(rest) ? parseInt(rest, 10) : null;
}

/** Next free reference designator for a prefix, e.g. R1, R2 … */
export function nextRef(doc: SchematicDoc, prefix: string, extraUsed: string[] = []): string {
  const used = new Set([...doc.components.map((c) => c.ref), ...extraUsed]);
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

// ───────────────────────── Creation ─────────────────────────

export function createComponent(
  doc: SchematicDoc,
  sym: SymbolDef,
  pos: Point,
  rotation: Rotation = 0,
  mirror = false,
): ComponentInstance {
  return {
    id: newId('c'),
    symbolId: sym.id,
    name: sym.name,
    ref: nextRef(doc, sym.refPrefix),
    value: sym.defaultValue,
    x: pos.x,
    y: pos.y,
    rotation,
    mirror,
    showRef: !sym.hideRef && !sym.isPower,
    showValue: !sym.hideValue,
    ...(sym.showProduct ? { showProduct: true } : {}),
  };
}

export function addComponent(doc: SchematicDoc, c: ComponentInstance, sym: SymbolDef): SchematicDoc {
  if (sym.kind === 'builtin') return { ...doc, components: [...doc.components, c] };
  const d = sym.official ? adoptLibrarySymbol(doc, sym) : doc;
  return { ...d, symbols: { ...d.symbols, [sym.id]: sym }, components: [...d.components, c] };
}

/** Comparable form of a definition: no id or runtime-only fields, keys sorted, no undefined. */
function symbolKey(sym: SymbolDef): string {
  const { id: _id, official: _o, library: _l, sim: _s, ...rest } = sym;
  return JSON.stringify(rest, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, v[k]])) : v));
}

/** Do two definitions describe the same symbol (ignoring their ids and runtime-only fields: official, library, V2 sim)? */
export function sameSymbolDef(a: SymbolDef, b: SymbolDef): boolean {
  return a === b || symbolKey(a) === symbolKey(b);
}

/** Suffix of the ids given to earlier embedded copies of a symbol ("eim-vego--earlier", "-2" …). */
export const EARLIER_SUFFIX = '--earlier';

/**
 * Id under which `sym` can sit in `symbols` without replacing a different definition: its own id
 * when free or identical, an existing identical earlier copy, or the next free earlier-copy id.
 */
function freeSymbolId(symbols: Record<string, SymbolDef>, sym: SymbolDef, base: string): string {
  if (!symbols[base] || sameSymbolDef(symbols[base], sym)) return base;
  for (let n = 1; ; n++) {
    const id = `${base}${EARLIER_SUFFIX}${n > 1 ? `-${n}` : ''}`;
    if (!symbols[id] || sameSymbolDef(symbols[id], sym)) return id;
  }
}

/**
 * Make the library definition `sym` the document's definition of its id. Placing a part from the
 * library must show the current library version, but a document can hold an older copy of the
 * same id (projects embed the definitions they use). Components using that older copy keep it,
 * renamed to an earlier-copy id, so their artwork and anchors (and the wires on them) never change.
 */
export function adoptLibrarySymbol(doc: SchematicDoc, sym: SymbolDef): SchematicDoc {
  const old = doc.symbols[sym.id];
  if (!old || sameSymbolDef(old, sym)) return old ? { ...doc, symbols: { ...doc.symbols, [sym.id]: sym } } : doc;
  const rest = { ...doc.symbols };
  delete rest[sym.id];
  const users = doc.components.some((c) => c.symbolId === sym.id);
  if (!users) return { ...doc, symbols: { ...rest, [sym.id]: sym } };
  const id = freeSymbolId(rest, { ...old, id: `${sym.id}${EARLIER_SUFFIX}` }, `${sym.id}${EARLIER_SUFFIX}`);
  const earlier = { ...old, id };
  return {
    ...doc,
    symbols: { ...rest, [id]: earlier, [sym.id]: sym },
    components: doc.components.map((c) => (c.symbolId === sym.id ? { ...c, symbolId: id } : c)),
  };
}

/**
 * A new segment carrying `src`'s colour and jumper style (split pieces and inserted elbows inherit
 * them). End connectors are not copied: they belong to the end they were set on.
 */
export function wireLike(src: Wire | undefined, a: Point, b: Point, id = newId('w')): Wire {
  const w: Wire = { id, a: { ...a }, b: { ...b } };
  if (src?.color) w.color = src.color;
  if (src?.style) w.style = src.style;
  if (src?.width !== undefined) w.width = src.width;
  if (src?.radius !== undefined) w.radius = src.radius;
  return w;
}

/** Colours are compatible when both are default or both are the same explicit colour. */
export function sameWireColor(a: Wire, b: Wire): boolean {
  return (a.color?.toLowerCase() ?? '') === (b.color?.toLowerCase() ?? '');
}

/** Same colour and the same wire style (schematic / jumper with equal thickness and radius). */
export function sameWireStyle(a: Wire, b: Wire): boolean {
  return sameWireColor(a, b) && (a.style ?? '') === (b.style ?? '') && a.width === b.width && a.radius === b.radius && (a.route ?? '') === (b.route ?? '');
}

/** `w` without its end connectors and their angles (for pieces whose ends are new points). */
function noCaps(w: Wire): Wire {
  if (!w.capA && !w.capB && w.angleA === undefined && w.angleB === undefined) return w;
  const { capA: _a, capB: _b, angleA: _x, angleB: _y, ...rest } = w;
  return rest;
}

/** Set (or, with `undefined`, reset to the theme default) the colour of the given wires. */
export function setWireColor(doc: SchematicDoc, ids: Iterable<string>, color: string | undefined): SchematicDoc {
  const s = new Set(ids);
  let changed = false;
  const wires = doc.wires.map((w) => {
    if (!s.has(w.id) || w.color === color) return w;
    changed = true;
    const { color: _c, ...rest } = w;
    return color ? { ...rest, color } : rest;
  });
  return changed ? { ...doc, wires } : doc;
}

/** Add an orthogonal polyline as independent segments; zero-length segments are dropped. */
export function addWirePath(doc: SchematicDoc, pts: Point[], color?: string, jumper = false): { doc: SchematicDoc; ids: string[] } {
  const wires: Wire[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (samePoint(a, b)) continue;
    const w: Wire = color ? { id: newId('w'), a: { ...a }, b: { ...b }, color } : { id: newId('w'), a: { ...a }, b: { ...b } };
    if (jumper) w.style = 'jumper';
    wires.push(w);
  }
  return { doc: { ...doc, wires: [...doc.wires, ...wires] }, ids: wires.map((w) => w.id) };
}

/**
 * Add a drawn wire path and connect it: an end landing inside another segment splits that
 * segment (T-junction), and existing wire ends lying inside the new path split the new path.
 */
export function commitWirePath(doc: SchematicDoc, pts: Point[], color?: string, jumper = false): { doc: SchematicDoc; ids: string[] } {
  const r = addWirePath(doc, pts, color, jumper);
  return { doc: connectWires(r.doc, r.ids), ids: r.ids };
}

/**
 * Add a drawn angled / curve jumper wire: ONE wire from the first to the last point with the
 * clicked corners as bend points. Its ends connect like any wire end (splitting a segment they
 * land inside); nothing ever connects to its legs.
 */
export function commitFlexibleWire(
  doc: SchematicDoc,
  pts: Point[],
  route: 'angled' | 'curve',
  color?: string,
): { doc: SchematicDoc; ids: string[] } {
  const clean = pts.filter((p, i) => i === 0 || !samePoint(p, pts[i - 1]));
  if (clean.length < 2 || samePoint(clean[0], clean[clean.length - 1])) return { doc, ids: [] };
  const via = clean.slice(1, -1).slice(0, MAX_BEND_POINTS).map((p) => ({ ...p }));
  const w: Wire = { id: newId('w'), a: { ...clean[0] }, b: { ...clean[clean.length - 1] }, style: 'jumper', route };
  if (via.length) w.via = via;
  if (color) w.color = color;
  return { doc: connectWires({ ...doc, wires: [...doc.wires, w] }, [w.id]), ids: [w.id] };
}

export function addJunction(doc: SchematicDoc, p: Point): SchematicDoc {
  if (doc.junctions.some((j) => samePoint(j, p))) return doc;
  return { ...doc, junctions: [...doc.junctions, { id: newId('j'), x: p.x, y: p.y }] };
}

// ───────────────────────── Wire topology (geometric) ─────────────────────────

/**
 * Split wires at the given points wherever a point lies strictly inside a segment.
 * The first piece keeps the original id. `only` restricts which wires may be split.
 */
export function splitWiresAt(doc: SchematicDoc, points: Point[], only?: Set<string>): SchematicDoc {
  if (!points.length) return doc;
  let changed = false;
  const wires: Wire[] = [];
  for (const w of doc.wires) {
    if (only && !only.has(w.id)) {
      wires.push(w);
      continue;
    }
    const cuts = points.filter((p) => inWireInterior(w, p));
    if (!cuts.length) {
      wires.push(w);
      continue;
    }
    changed = true;
    const t = (p: Point) => Math.abs(p.x - w.a.x) + Math.abs(p.y - w.a.y);
    const seq = [w.a, ...dedupePoints(cuts).sort((p, q) => t(p) - t(q)), w.b];
    for (let i = 0; i < seq.length - 1; i++) {
      // Connectors stay on the original ends: capA on the first piece, capB on the last.
      const piece: Wire = { ...noCaps(w), id: i === 0 ? w.id : newId('w'), a: { ...seq[i] }, b: { ...seq[i + 1] } };
      if (i === 0 && w.capA) piece.capA = w.capA;
      if (i === 0 && w.angleA !== undefined) piece.angleA = w.angleA;
      if (i === seq.length - 2 && w.capB) piece.capB = w.capB;
      if (i === seq.length - 2 && w.angleB !== undefined) piece.angleB = w.angleB;
      wires.push(piece);
    }
  }
  return changed ? { ...doc, wires } : doc;
}

function dedupePoints(pts: Point[]): Point[] {
  const seen = new Set<string>();
  return pts.filter((p) => {
    const k = pointKey(p);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Remove zero-length segments and exact duplicates (same two ends, either direction). */
export function cleanWires(doc: SchematicDoc): SchematicDoc {
  const seen = new Set<string>();
  const wires = doc.wires.filter((w) => {
    if (samePoint(w.a, w.b)) return false;
    const ka = pointKey(w.a);
    const kb = pointKey(w.b);
    // Flexible jumpers with different bend points are different wires.
    const kv = isFlexible(w) ? `|${w.route}|${(w.via ?? []).map(pointKey).join(';')}` : '';
    const k = (ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`) + kv;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return wires.length === doc.wires.length ? doc : { ...doc, wires };
}

/**
 * Make the given (new or changed) wires geometrically connected to the rest:
 *  - their ends split any segment they land inside;
 *  - other wires' ends lying inside them split them.
 * Plain crossings (no end involved) are left alone: they are not connections.
 */
export function connectWires(doc: SchematicDoc, ids: Iterable<string>): SchematicDoc {
  const set = new Set(ids);
  if (!set.size) return cleanWires(doc);
  const mine = doc.wires.filter((w) => set.has(w.id));
  let d = splitWiresAt(doc, mine.flatMap((w) => [w.a, w.b]));
  // Pieces created by the first split keep connecting; recompute membership by geometry.
  const orig = new Set(doc.wires.map((w) => w.id));
  const others = d.wires.filter((w) => !set.has(w.id)).flatMap((w) => [w.a, w.b]);
  const targets = new Set(d.wires.filter((w) => set.has(w.id) || !orig.has(w.id)).map((w) => w.id));
  d = splitWiresAt(d, others, targets);
  return cleanWires(d);
}

/** J at a point: split every wire passing through it so the crossing becomes a real connection. */
export function connectAt(doc: SchematicDoc, p: Point): SchematicDoc {
  return addJunction(cleanWires(splitWiresAt(doc, [p])), p);
}

/**
 * Re-join two collinear segments that meet at a point where nothing else connects any more
 * (e.g. after deleting the stem of a T). Explicit junctions and pins keep the split.
 */
export function mergeCollinearAt(doc: SchematicDoc, points: Point[], getSym: GetSym): SchematicDoc {
  let d = doc;
  for (const p of dedupePoints(points)) {
    if (d.junctions.some((j) => samePoint(j, p))) continue;
    const ends = d.wires.filter((w) => samePoint(w.a, p) || samePoint(w.b, p));
    if (ends.length !== 2) continue;
    if (d.wires.some((w) => inWireInterior(w, p))) continue;
    if (d.components.some((c) => pinWorldPositions(c, getSym(c.symbolId)).some((q) => samePoint(q, p)))) continue;
    const [w1, w2] = ends;
    // Differently coloured (or styled) segments stay separate so neither style is lost; flexible
    // jumpers are whole objects and never merge.
    if (!sameWireStyle(w1, w2) || isFlexible(w1) || isFlexible(w2)) continue;
    const f1 = samePoint(w1.a, p) ? w1.b : w1.a;
    const f2 = samePoint(w2.a, p) ? w2.b : w2.a;
    const c1 = samePoint(w1.a, p) ? w1.capB : w1.capA;
    const c2 = samePoint(w2.a, p) ? w2.capB : w2.capA;
    const g1 = samePoint(w1.a, p) ? w1.angleB : w1.angleA;
    const g2 = samePoint(w2.a, p) ? w2.angleB : w2.angleA;
    const horiz = Math.abs(f1.y - p.y) < 0.01 && Math.abs(f2.y - p.y) < 0.01;
    const vert = Math.abs(f1.x - p.x) < 0.01 && Math.abs(f2.x - p.x) < 0.01;
    // Opposite sides only (same side would mean overlapping wires).
    const opposite = horiz ? (f1.x - p.x) * (f2.x - p.x) < 0 : vert ? (f1.y - p.y) * (f2.y - p.y) < 0 : false;
    if (!opposite) continue;
    d = {
      ...d,
      wires: d.wires
        .filter((w) => w.id !== w2.id)
        .map((w) => (w.id === w1.id ? { ...noCaps(w), a: { ...f1 }, b: { ...f2 }, ...(c1 ? { capA: c1 } : {}), ...(c2 ? { capB: c2 } : {}), ...(g1 !== undefined ? { angleA: g1 } : {}), ...(g2 !== undefined ? { angleB: g2 } : {}) } : w)),
    };
  }
  return d;
}

/** Explicit junctions that sat on a wire or pin before an edit but no longer touch anything. */
function orphanedJunctions(before: SchematicDoc, after: SchematicDoc, getSym?: GetSym): Set<string> {
  const touches = (doc: SchematicDoc, p: Point) =>
    onAnyWire(doc, p) ||
    (!!getSym && doc.components.some((c) => pinWorldPositions(c, getSym(c.symbolId)).some((q) => samePoint(q, p))));
  const out = new Set<string>();
  for (const j of after.junctions) {
    if (touches(before, j) && !touches(after, j)) out.add(j.id);
  }
  return out;
}

/**
 * After a move/drag: connect wires whose geometry changed, drop zero-length and duplicate
 * segments. Junction dots are derived from geometry, so nothing else needs fixing up.
 */
export function normalizeAfterEdit(base: SchematicDoc, doc: SchematicDoc): SchematicDoc {
  const before = new Map(base.wires.map((w) => [w.id, w]));
  const changed = doc.wires
    .filter((w) => {
      const o = before.get(w.id);
      return !o || !samePoint(o.a, w.a) || !samePoint(o.b, w.b);
    })
    .map((w) => w.id);
  return changed.length ? connectWires(doc, changed) : cleanWires(doc);
}

export function addText(doc: SchematicDoc, p: Point, text: string, kind: TextKind): { doc: SchematicDoc; id: string } {
  const t: TextItem = { id: newId('t'), kind, x: p.x, y: p.y, text, size: kind === 'label' ? 10 : 10, rotation: 0 };
  return { doc: { ...doc, texts: [...doc.texts, t] }, id: t.id };
}

// ───────────────────────── Update / delete ─────────────────────────

export function updateComponent(doc: SchematicDoc, id: string, patch: Partial<ComponentInstance>): SchematicDoc {
  return { ...doc, components: doc.components.map((c) => (c.id === id ? { ...c, ...patch } : c)) };
}

export function updateText(doc: SchematicDoc, id: string, patch: Partial<TextItem>): SchematicDoc {
  return { ...doc, texts: doc.texts.map((t) => (t.id === id ? { ...t, ...patch } : t)) };
}

/**
 * Delete items. With `getSym`, wire topology is tidied up too: segments that were split only
 * for a removed branch are re-joined, and explicit junctions left touching nothing are removed.
 */
export function deleteItems(doc: SchematicDoc, ids: Iterable<string>, getSym?: GetSym): SchematicDoc {
  const s = new Set(ids);
  let d: SchematicDoc = {
    ...doc,
    components: doc.components.filter((c) => !s.has(c.id)),
    wires: doc.wires.filter((w) => !s.has(w.id)),
    junctions: doc.junctions.filter((j) => !s.has(j.id)),
    texts: doc.texts.filter((t) => !s.has(t.id)),
    shapes: (doc.shapes ?? []).filter((x) => !s.has(x.id)),
  };
  // Markers go with their component (and can be deleted on their own).
  if (doc.noConnects?.length) {
    const comps = new Set(d.components.map((c) => c.id));
    d = { ...d, noConnects: doc.noConnects.filter((m) => !s.has(m.id) && comps.has(m.component)) };
  }
  if (getSym) {
    const freed: Point[] = [];
    for (const w of doc.wires) if (s.has(w.id)) freed.push(w.a, w.b);
    for (const c of doc.components) if (s.has(c.id)) freed.push(...pinWorldPositions(c, getSym(c.symbolId)));
    for (const j of doc.junctions) if (s.has(j.id)) freed.push(j);
    const orphans = orphanedJunctions(doc, d, getSym);
    if (orphans.size) d = { ...d, junctions: d.junctions.filter((j) => !orphans.has(j.id)) };
    d = mergeCollinearAt(d, freed, getSym);
  }
  return pruneSymbols(d);
}

/** Drop embedded custom symbol definitions no longer used by any component. */
export function pruneSymbols(doc: SchematicDoc): SchematicDoc {
  const used = new Set(doc.components.map((c) => c.symbolId));
  const keys = Object.keys(doc.symbols);
  if (keys.every((k) => used.has(k))) return doc;
  return { ...doc, symbols: Object.fromEntries(keys.filter((k) => used.has(k)).map((k) => [k, doc.symbols[k]])) };
}

// ───────────────────────── Moving ─────────────────────────

const add = (p: Point, d: Point): Point => ({ x: p.x + d.x, y: p.y + d.y });

/** Plain translation: wires not in the selection stay where they are (M). */
export function translateItems(doc: SchematicDoc, ids: Set<string>, d: Point): SchematicDoc {
  return {
    ...doc,
    components: doc.components.map((c) => (ids.has(c.id) ? { ...c, x: c.x + d.x, y: c.y + d.y } : c)),
    wires: doc.wires.map((w) => (ids.has(w.id) ? mapWire(w, (p) => add(p, d)) : w)),
    junctions: doc.junctions.map((j) => (ids.has(j.id) ? { ...j, x: j.x + d.x, y: j.y + d.y } : j)),
    texts: doc.texts.map((t) => (ids.has(t.id) ? { ...t, x: t.x + d.x, y: t.y + d.y } : t)),
    shapes: (doc.shapes ?? []).map((s) => (ids.has(s.id) ? translateShape(s, d) : s)),
  };
}

const isH = (w: { a: Point; b: Point }) => Math.abs(w.a.y - w.b.y) < 0.01;
const isV = (w: { a: Point; b: Point }) => Math.abs(w.a.x - w.b.x) < 0.01;

/**
 * Move items by `d` while keeping wires attached (G / mouse drag).
 * Always computed from the original document so elbows never accumulate during a drag.
 *
 * For each unselected wire with exactly one endpoint on a moving point (pin of a moved component,
 * endpoint of a moved wire, moved junction):
 *  - if it stays orthogonal, only that endpoint moves;
 *  - else, if its far end joins exactly one perpendicular wire, that corner slides along it;
 *  - else an elbow is inserted so routing stays orthogonal.
 */
export function dragItems(orig: SchematicDoc, ids: Set<string>, d: Point, getSym: GetSym): SchematicDoc {
  if (d.x === 0 && d.y === 0) return orig;
  const deltas = new Map<string, Point>();
  for (const c of orig.components) {
    if (ids.has(c.id)) for (const p of pinWorldPositions(c, getSym(c.symbolId))) deltas.set(pointKey(p), d);
  }
  for (const w of orig.wires) if (ids.has(w.id)) (deltas.set(pointKey(w.a), d), deltas.set(pointKey(w.b), d));
  for (const j of orig.junctions) if (ids.has(j.id)) deltas.set(pointKey(j), d);

  // Pins of components that stay put: a corner sitting on one must not slide.
  const fixedPins = new Set<string>();
  for (const c of orig.components) {
    if (!ids.has(c.id)) for (const p of pinWorldPositions(c, getSym(c.symbolId))) fixedPins.add(pointKey(p));
  }

  const { wires: stretched, pointMoves } = stretchWires(orig, ids, deltas, fixedPins);
  const wires = stretched.map((w) => (ids.has(w.id) ? mapWire(w, (p) => add(p, d)) : w));

  const junctions: Junction[] = orig.junctions.map((j) => {
    const k = pointKey(j);
    if (ids.has(j.id) || deltas.has(k)) return { ...j, x: j.x + d.x, y: j.y + d.y };
    const m = pointMoves.get(k);
    return m ? { ...j, x: m.x, y: m.y } : j;
  });

  const moved = translateItems({ ...orig, wires: [], junctions: [] }, ids, d);
  return { ...moved, wires, junctions };
}

/**
 * Core of rubber-banding: move wire ends that sit on moving points (`deltas`: point key → offset)
 * while keeping unmoved wires (`rigid` ids are skipped; the caller moves them) attached and
 * orthogonal. Returns the new wire list and where shared corners / T-points slid to.
 *
 * For each wire with exactly one moving end:
 *  - if it stays orthogonal, only that end moves;
 *  - else, if its far end joins only wires perpendicular to it (a corner, or the bar of a T),
 *    that point slides along them so the junction is preserved;
 *  - else an elbow is inserted, routed so it never overlaps a wire at the far end.
 */
export function stretchWires(
  orig: SchematicDoc,
  rigid: Set<string>,
  deltas: Map<string, Point>,
  fixedPins: Set<string>,
): { wires: Wire[]; pointMoves: Map<string, Point> } {
  const free = orig.wires.filter((w) => !rigid.has(w.id));
  const byPoint = new Map<string, Wire[]>();
  for (const w of free) {
    for (const p of [w.a, w.b]) {
      const k = pointKey(p);
      byPoint.set(k, [...(byPoint.get(k) ?? []), w]);
    }
  }
  const moving = (p: Point) => deltas.get(pointKey(p));

  const result = new Map<string, Wire>(); // updated free wires
  const extra: Wire[] = []; // inserted elbow legs
  const pointMoves = new Map<string, Point>(); // old point key → new location (for junctions)
  const touched = new Set<string>();

  for (const w of free) {
    if (touched.has(w.id)) continue;
    const da = moving(w.a);
    const db = moving(w.b);
    if (!da && !db) continue;
    touched.add(w.id);
    if (isFlexible(w)) {
      // Flexible jumpers keep their routing: the moving ends follow; bend points move along only
      // when both ends move together (the whole wire travels with an assembly).
      const a2 = da ? add(w.a, da) : w.a;
      const b2 = db ? add(w.b, db) : w.b;
      const together = da && db && da.x === db.x && da.y === db.y;
      result.set(w.id, together ? mapWire(w, (p) => add(p, da)) : { ...w, a: a2, b: b2 });
      continue;
    }
    const horizontal = isH(w) && !isV(w);
    const vertical = isV(w) && !isH(w);
    if (da && db) {
      const a2 = add(w.a, da);
      const b2 = add(w.b, db);
      if ((!horizontal && !vertical) || a2.x === b2.x || a2.y === b2.y) {
        result.set(w.id, { ...w, a: a2, b: b2 });
      } else {
        // Ends moved differently (e.g. pins of an edited IC): keep it orthogonal with an elbow.
        const C = horizontal ? { x: b2.x, y: a2.y } : { x: a2.x, y: b2.y };
        result.set(w.id, { ...w, a: a2, b: C });
        extra.push(wireLike(w, C, b2));
      }
      continue;
    }
    const d = (da ?? db)!;
    const aM = !!da;
    const P = aM ? w.a : w.b;
    const Q = aM ? w.b : w.a;
    const P2 = add(P, d);
    const set = (p: Point, q: Point): Wire => (aM ? { ...w, a: p, b: q } : { ...w, a: q, b: p });

    if ((!horizontal && !vertical) || (horizontal && d.y === 0) || (vertical && d.x === 0)) {
      result.set(w.id, set(P2, Q));
      continue;
    }
    const qKey = pointKey(Q);
    const neighbours = (byPoint.get(qKey) ?? []).filter((n) => n.id !== w.id);
    const Q2 = horizontal ? { x: Q.x, y: P2.y } : { x: P2.x, y: Q.y };
    if (!fixedPins.has(qKey) && canSlide(w, Q, Q2, neighbours, horizontal, touched, moving)) {
      result.set(w.id, set(P2, Q2));
      for (const T of neighbours) {
        result.set(T.id, samePoint(T.a, Q) ? { ...T, a: Q2 } : { ...T, b: Q2 });
        touched.add(T.id);
      }
      pointMoves.set(qKey, Q2);
    } else {
      // Default elbow turns at Q's side; if that leg would lie on top of a wire at Q, turn at P's side.
      let C = horizontal ? { x: Q.x, y: P2.y } : { x: P2.x, y: Q.y };
      const legH = Math.abs(C.y - Q.y) < 0.01;
      const overlaps = neighbours.some((n) => (legH ? isH(n) && !isV(n) : isV(n) && !isH(n)));
      if (overlaps) C = horizontal ? { x: P2.x, y: Q.y } : { x: Q.x, y: P2.y };
      result.set(w.id, set(P2, C));
      extra.push(wireLike(w, C, Q));
    }
  }

  const wires = [...orig.wires.map((w) => result.get(w.id) ?? w), ...extra].filter(
    (w) => rigid.has(w.id) || !samePoint(w.a, w.b),
  );
  return { wires, pointMoves };
}

/**
 * Can the far end Q of `w` slide to Q2 along its neighbours? True for a simple corner (one
 * perpendicular neighbour) and for the bar of a T (two perpendicular neighbours on opposite
 * sides, with Q2 staying strictly between their far ends).
 */
function canSlide(
  w: Wire,
  Q: Point,
  Q2: Point,
  ns: Wire[],
  horizontal: boolean,
  touched: Set<string>,
  moving: (p: Point) => Point | undefined,
): boolean {
  if (ns.length < 1 || ns.length > 2) return false;
  const far = ns.map((n) => (samePoint(n.a, Q) ? n.b : n.a));
  for (let i = 0; i < ns.length; i++) {
    const n = ns[i];
    if (n.id === w.id || touched.has(n.id) || moving(far[i]) || isFlexible(n)) return false;
    if (horizontal ? !(isV(n) && !isH(n)) : !(isH(n) && !isV(n))) return false;
  }
  if (ns.length === 1) return true;
  const axis = (p: Point) => (horizontal ? p.y : p.x);
  const lo = Math.min(axis(far[0]), axis(far[1]));
  const hi = Math.max(axis(far[0]), axis(far[1]));
  const opposite = (axis(far[0]) - axis(Q)) * (axis(far[1]) - axis(Q)) < 0;
  return opposite && axis(Q2) > lo && axis(Q2) < hi;
}

// ───────────────────────── Symbol replacement (IC pin edits) ─────────────────────────

/**
 * Give components `compIds` the symbol `newSym` (position and orientation unchanged).
 * Pins are matched by id: wires on a pin that still exists follow it to its new position
 * (staying orthogonal); wires on a removed pin are left where they are as open ends.
 */
export function swapSymbol(
  doc: SchematicDoc,
  compIds: Iterable<string>,
  newSym: SymbolDef,
  getSym: GetSym,
): SchematicDoc {
  const ids = new Set(compIds);
  const deltas = new Map<string, Point>();
  const fixedPins = new Set<string>();
  for (const c of doc.components) {
    const old = getSym(c.symbolId);
    const oldPos = pinWorldPositions(c, old);
    if (!ids.has(c.id)) {
      for (const p of oldPos) fixedPins.add(pointKey(p));
      continue;
    }
    const placed = pinWorldPositions(c, newSym);
    const newPos = new Map(newSym.pins.map((p, i) => [p.id, placed[i]]));
    old.pins.forEach((pin, i) => {
      const to = newPos.get(pin.id);
      const from = oldPos[i];
      if (to && !samePoint(to, from)) deltas.set(pointKey(from), { x: to.x - from.x, y: to.y - from.y });
    });
  }
  const { wires, pointMoves } = stretchWires(doc, new Set(), deltas, fixedPins);
  const junctions = doc.junctions.map((j) => {
    const k = pointKey(j);
    const d = deltas.get(k);
    if (d) return { ...j, x: j.x + d.x, y: j.y + d.y };
    const m = pointMoves.get(k);
    return m ? { ...j, x: m.x, y: m.y } : j;
  });
  const symbols = newSym.kind === 'builtin' ? doc.symbols : { ...doc.symbols, [newSym.id]: newSym };
  return pruneSymbols({
    ...doc,
    symbols,
    wires,
    junctions,
    components: doc.components.map((c) => (ids.has(c.id) ? { ...c, symbolId: newSym.id } : c)),
  });
}

// ───────────────────────── Resize ─────────────────────────

export const MIN_SCALE = 0.25;
export const MAX_SCALE = 8;

/** Clamp and round a size factor; 1 (or invalid) means "as defined". */
export function normScale(s: number): number {
  if (!Number.isFinite(s) || s <= 0) return 1;
  return Math.round(Math.min(MAX_SCALE, Math.max(MIN_SCALE, s)) * 1000) / 1000;
}

/**
 * Resize components uniformly (aspect ratio kept) around their origin. Pins move with the body
 * and wires attached to them follow, staying orthogonal (same rubber-banding as a drag).
 * One document in, one out: the caller commits it as a single undo step.
 */
export function scaleComponents(doc: SchematicDoc, compIds: Iterable<string>, scale: number, getSym: GetSym): SchematicDoc {
  const ids = new Set(compIds);
  const s = normScale(scale);
  const deltas = new Map<string, Point>();
  const fixedPins = new Set<string>();
  const next = doc.components.map((c) => {
    if (!ids.has(c.id)) return c;
    const { scale: _old, ...rest } = c;
    return s === 1 ? rest : { ...rest, scale: s };
  });
  doc.components.forEach((c, i) => {
    const sym = getSym(c.symbolId);
    const from = pinWorldPositions(c, sym);
    if (!ids.has(c.id)) {
      for (const p of from) fixedPins.add(pointKey(p));
      return;
    }
    const to = pinWorldPositions(next[i], sym);
    from.forEach((p, k) => {
      if (!samePoint(p, to[k])) deltas.set(pointKey(p), { x: to[k].x - p.x, y: to[k].y - p.y });
    });
  });
  if (!deltas.size) return next.every((c, i) => c === doc.components[i]) ? doc : { ...doc, components: next };
  const { wires, pointMoves } = stretchWires(doc, new Set(), deltas, fixedPins);
  const junctions = doc.junctions.map((j) => {
    const k = pointKey(j);
    const d = deltas.get(k);
    if (d) return { ...j, x: j.x + d.x, y: j.y + d.y };
    const m = pointMoves.get(k);
    return m ? { ...j, x: m.x, y: m.y } : j;
  });
  return { ...doc, components: next, wires, junctions };
}

// ───────────────────────── Rubber-banded transforms ─────────────────────────

/**
 * `after` = `doc` with the items in `ids` transformed (same item order). Wires outside `ids` with
 * an end on a moved pin or moved wire end follow it, staying orthogonal (as in a drag). Used for
 * rotating / mirroring breadboard assemblies so wires to external parts stay attached.
 */
export function rubberBand(doc: SchematicDoc, ids: Set<string>, after: SchematicDoc, getSym: GetSym): SchematicDoc {
  const deltas = new Map<string, Point>();
  const fixedPins = new Set<string>();
  const put = (from: Point, to: Point) => {
    const k = pointKey(from);
    if (!deltas.has(k) && !samePoint(from, to)) deltas.set(k, { x: to.x - from.x, y: to.y - from.y });
  };
  doc.components.forEach((c, i) => {
    const sym = getSym(c.symbolId);
    const from = pinWorldPositions(c, sym);
    if (!ids.has(c.id)) {
      for (const p of from) fixedPins.add(pointKey(p));
      return;
    }
    const to = pinWorldPositions(after.components[i], sym);
    from.forEach((p, k) => put(p, to[k]));
  });
  doc.wires.forEach((w, i) => {
    if (!ids.has(w.id)) return;
    put(w.a, after.wires[i].a);
    put(w.b, after.wires[i].b);
  });
  const { wires, pointMoves } = stretchWires(doc, ids, deltas, fixedPins);
  const moved = new Map(after.wires.map((w) => [w.id, w]));
  const junctions = after.junctions.map((j, i) => {
    if (ids.has(j.id)) return j;
    const o = doc.junctions[i];
    const k = pointKey(o);
    const d = deltas.get(k);
    if (d) return { ...o, x: o.x + d.x, y: o.y + d.y };
    const m = pointMoves.get(k);
    return m ? { ...o, x: m.x, y: m.y } : o;
  });
  return { ...after, wires: wires.map((w) => (ids.has(w.id) ? moved.get(w.id) ?? w : w)), junctions };
}

// ───────────────────────── Rotate / mirror ─────────────────────────

export function selectionRect(doc: SchematicDoc, ids: Set<string>, getSym: GetSym): Rect | null {
  let r: Rect | null = null;
  for (const c of doc.components) if (ids.has(c.id)) r = unionRect(r, componentFullRect(c, getSym(c.symbolId)));
  for (const w of doc.wires) {
    if (ids.has(w.id)) r = unionRect(r, wireRect(w));
  }
  for (const j of doc.junctions) if (ids.has(j.id)) r = unionRect(r, { x: j.x, y: j.y, w: 0, h: 0 });
  for (const t of doc.texts) if (ids.has(t.id)) r = unionRect(r, textItemLayout(t).rect);
  for (const s of doc.shapes ?? []) if (ids.has(s.id)) r = unionRect(r, shapeBounds(s));
  return r;
}

/** Pivot for group transforms: single component → its origin, otherwise snapped centre. */
export function transformPivot(doc: SchematicDoc, ids: Set<string>, getSym: GetSym, grid: number): Point | null {
  const comps = doc.components.filter((c) => ids.has(c.id));
  if (ids.size === 1 && comps.length === 1) return { x: comps[0].x, y: comps[0].y };
  // A single shape turns about its own centre (no grid snap, so it stays where it is).
  const shape = (doc.shapes ?? []).find((s) => ids.has(s.id));
  if (ids.size === 1 && shape) return shapeCenter(shape);
  const r = selectionRect(doc, ids, getSym);
  if (!r) return null;
  return snapPoint({ x: r.x + r.w / 2, y: r.y + r.h / 2 }, grid);
}

type PointFn = (p: Point) => Point;

function transformItems(
  doc: SchematicDoc,
  ids: Set<string>,
  pf: PointFn,
  of: (o: { rotation: Rotation; mirror: boolean }) => { rotation: Rotation; mirror: boolean },
  tf: (t: TextItem) => Partial<TextItem>,
  sf: (s: Shape) => Shape,
): SchematicDoc {
  return {
    ...doc,
    components: doc.components.map((c) => {
      if (!ids.has(c.id)) return c;
      const p = pf(c);
      return { ...c, ...p, ...of(c) };
    }),
    wires: doc.wires.map((w) => (ids.has(w.id) ? mapWire(w, pf) : w)),
    junctions: doc.junctions.map((j) => (ids.has(j.id) ? { ...j, ...pf(j) } : j)),
    texts: doc.texts.map((t) => (ids.has(t.id) ? { ...t, ...pf(t), ...tf(t) } : t)),
    shapes: (doc.shapes ?? []).map((s) => (ids.has(s.id) ? sf(s) : s)),
  };
}

export function rotateItems(doc: SchematicDoc, ids: Set<string>, pivot: Point): SchematicDoc {
  return transformItems(
    doc,
    ids,
    (p) => rotateAround(p, pivot),
    rotateCCW,
    (t) => ({ rotation: t.rotation === 0 ? 90 : 0 }),
    (s) => rotateShape(s, (p) => rotateAround(p, pivot)),
  );
}

export function mirrorItems(doc: SchematicDoc, ids: Set<string>, pivot: Point, axis: 'x' | 'y'): SchematicDoc {
  return transformItems(
    doc,
    ids,
    (p) => (axis === 'x' ? mirrorAroundX(p, pivot) : mirrorAroundY(p, pivot)),
    axis === 'x' ? mirrorX : mirrorY,
    () => ({}),
    (s) => mirrorShape(s, (p) => (axis === 'x' ? mirrorAroundX(p, pivot) : mirrorAroundY(p, pivot))),
  );
}

// ───────────────────────── Clipboard ─────────────────────────

export function extractClipboard(doc: SchematicDoc, ids: Set<string>): Clipboard {
  const components = doc.components.filter((c) => ids.has(c.id));
  const used = new Set(components.map((c) => c.symbolId));
  return {
    components,
    wires: doc.wires.filter((w) => ids.has(w.id)),
    junctions: doc.junctions.filter((j) => ids.has(j.id)),
    texts: doc.texts.filter((t) => ids.has(t.id)),
    shapes: (doc.shapes ?? []).filter((s) => ids.has(s.id)),
    // Markers travel with their component, whether or not they were selected themselves.
    noConnects: noConnectsOf(doc).filter((m) => components.some((c) => c.id === m.component)),
    symbols: Object.fromEntries(Object.entries(doc.symbols).filter(([k]) => used.has(k))),
    ...(() => {
      const images = imagesFor(doc, (doc.shapes ?? []).filter((s) => ids.has(s.id)));
      return images ? { images } : {};
    })(),
  };
}

/** Paste a clipboard with an offset; references are renumbered to avoid duplicates. */
export function pasteClipboard(
  doc: SchematicDoc,
  clip: Clipboard,
  offset: Point,
  getSym: GetSym,
): { doc: SchematicDoc; ids: string[] } {
  const newRefs: string[] = [];
  const newIds = new Map<string, string>();
  for (const c of clip.components) newIds.set(c.id, newId('c'));
  // A pasted definition never replaces a different one already in the document (an older copy
  // of an official symbol, say): the pasted parts keep theirs under a free earlier-copy id.
  const symbols = { ...doc.symbols };
  const symbolIds = new Map<string, string>();
  for (const [k, def] of Object.entries(clip.symbols ?? {})) {
    const id = freeSymbolId(symbols, { ...def, id: k }, k);
    symbols[id] = id === k ? def : { ...def, id };
    symbolIds.set(k, id);
  }
  const components = clip.components.map((c) => {
    const sym = getSym(c.symbolId);
    const taken = doc.components.some((o) => o.ref === c.ref) || newRefs.includes(c.ref);
    const ref = taken && !sym.isPower ? nextRef(doc, sym.refPrefix, newRefs) : c.ref;
    newRefs.push(ref);
    const id = newIds.get(c.id)!;
    // Attachments follow a copied board; a part copied without its board is not attached.
    const { mount, ...rest } = c;
    const board = mount && newIds.get(mount.board);
    const symbolId = symbolIds.get(c.symbolId) ?? c.symbolId;
    return { ...rest, id, symbolId, ref, x: c.x + offset.x, y: c.y + offset.y, ...(mount && board ? { mount: { ...mount, board } } : {}) };
  });
  const remount = <T extends { mount?: string }>(o: T): T => {
    if (!o.mount) return o;
    const { mount, ...rest } = o;
    const board = newIds.get(mount);
    return (board ? { ...rest, mount: board } : rest) as T;
  };
  const noConnects = (clip.noConnects ?? [])
    .filter((m) => newIds.has(m.component))
    .map((m) => ({ id: newId('n'), component: newIds.get(m.component)!, pin: m.pin }));
  const wires = clip.wires.map((w) => {
    const id = newId('w');
    newIds.set(w.id, id);
    return { ...mapWire(w, (p) => add(p, offset)), id };
  });
  const junctions = clip.junctions.map((j) => ({ ...j, id: newId('j'), x: j.x + offset.x, y: j.y + offset.y }));
  const texts = clip.texts.map((t) => remount({ ...t, id: newId('t'), x: t.x + offset.x, y: t.y + offset.y }));
  // v0.9.6: a BOM table pasted with its source parts refers to the pasted copies (others stay).
  const reSource = (s: Shape): Shape => {
    const b = s.table?.bom;
    if (!b) return s;
    const map = (i: string) => newIds.get(i) ?? i;
    return { ...s, table: { ...s.table!, bom: { ...b, ids: b.ids.map(map) }, rows: s.table!.rows.map((r) => (r.src ? { ...r, src: r.src.map(map) } : r)) } };
  };
  const shapes = (clip.shapes ?? []).map((s) => remount(reSource({ ...translateShape(s, offset), id: newId('s') })));
  return {
    doc: {
      components: [...doc.components, ...components],
      wires: [...doc.wires, ...wires],
      junctions: [...doc.junctions, ...junctions],
      texts: [...doc.texts, ...texts],
      shapes: [...(doc.shapes ?? []), ...shapes],
      ...(doc.noConnects?.length || noConnects.length ? { noConnects: [...noConnectsOf(doc), ...noConnects] } : {}),
      // Image data travels with the copied images (stored once: equal content, equal key).
      ...(doc.images || clip.images ? { images: { ...(clip.images ?? {}), ...(doc.images ?? {}) } } : {}),
      symbols,
    },
    ids: [...components, ...wires, ...junctions, ...texts, ...shapes].map((i) => i.id),
  };
}

// ───────────────────────── Labels ─────────────────────────

/** Store a dragged label's world centre as a symbol-local position. */
export function labelLocalFromWorld(c: ComponentInstance, world: Point): Point {
  const p = inverseOrientPoint({ x: world.x - c.x, y: world.y - c.y }, c);
  return { x: Math.round(p.x), y: Math.round(p.y) };
}
