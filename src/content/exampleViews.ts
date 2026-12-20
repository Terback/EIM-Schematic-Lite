// Example Library documents (V2): ONE document holds the schematic (left) and the breadboard build
// (right) of an example. Every object of a view carries the view's id prefix (`s:` / `bb:`, characters the project parser keeps), so the
// Examples dialog can open any combination of views by id alone: no geometry guess, nothing
// silently dropped. The two drawings never touch: `combineViews` places the build to the right of
// the schematic with a gap, and the example tests check that no net joins the two (and that M7
// finds them equivalent).
//
// Pure and DOM-free (used by the app when opening an example and by the example generator).
import type { Point, SchematicDoc, SymbolDef, Wire } from '../types';
import { docBounds } from '../editor/geometry/bounds';

export type ViewName = 'schematic' | 'breadboard';
export const VIEW_PREFIX: Record<ViewName, string> = { schematic: 's:', breadboard: 'bb:' };

export function viewOfId(id: string): ViewName | null {
  if (id.startsWith(VIEW_PREFIX.schematic)) return 'schematic';
  if (id.startsWith(VIEW_PREFIX.breadboard)) return 'breadboard';
  return null;
}

/** Gap between the schematic and the build (world units, a whole number of grid steps). */
export const VIEW_GAP = 160;

function prefixed(doc: SchematicDoc, pre: string, d: Point): SchematicDoc {
  const P = (id: string) => pre + id;
  const m = (p: Point) => ({ x: p.x + d.x, y: p.y + d.y });
  const wire = (w: Wire): Wire => ({ ...w, id: P(w.id), a: m(w.a), b: m(w.b), ...(w.via ? { via: w.via.map(m) } : {}) });
  return {
    ...doc,
    components: doc.components.map((c) => ({ ...c, id: P(c.id), x: c.x + d.x, y: c.y + d.y, ...(c.mount ? { mount: { ...c.mount, board: P(c.mount.board) } } : {}) })),
    wires: doc.wires.map(wire),
    junctions: doc.junctions.map((j) => ({ ...j, id: P(j.id), x: j.x + d.x, y: j.y + d.y })),
    texts: doc.texts.map((t) => ({ ...t, id: P(t.id), x: t.x + d.x, y: t.y + d.y, ...(t.mount ? { mount: P(t.mount) } : {}) })),
    shapes: doc.shapes.map((s) => ({ ...s, id: P(s.id), x: s.x + d.x, y: s.y + d.y, ...(s.mount ? { mount: P(s.mount) } : {}) })),
    ...(doc.noConnects ? { noConnects: doc.noConnects.map((n) => ({ ...n, id: P(n.id), component: P(n.component) })) } : {}),
    ...(doc.probes ? { probes: doc.probes.map((p) => ({ ...p, id: P(p.id), component: P(p.component), ...(p.ref ? { ref: { ...p.ref, component: P(p.ref.component) } } : {}) })) } : {}),
  };
}

/** Free text (developer notes of the source files) is not part of an example drawing. */
const withoutNotes = (doc: SchematicDoc): SchematicDoc => ({ ...doc, texts: doc.texts.filter((t) => t.kind !== 'text') });

/** One example document: the schematic as drawn, the build to its right, tops aligned. */
export function combineViews(schem: SchematicDoc | null, board: SchematicDoc | null, getSym: (id: string) => SymbolDef): SchematicDoc {
  const a = schem ? withoutNotes(schem) : null;
  const b = board ? withoutNotes(board) : null;
  const ra = a ? docBounds(a, getSym) : null;
  const rb = b ? docBounds(b, getSym) : null;
  const snap = (v: number) => Math.round(v / 10) * 10;
  const pa = a ? prefixed(a, VIEW_PREFIX.schematic, { x: 0, y: 0 }) : null;
  const pb = b ? prefixed(b, VIEW_PREFIX.breadboard, ra && rb ? { x: snap(ra.x + ra.w + VIEW_GAP - rb.x), y: snap(ra.y - rb.y) } : { x: 0, y: 0 }) : null;
  const parts = [pa, pb].filter((x): x is SchematicDoc => !!x);
  const probes = parts.flatMap((p) => p.probes ?? []);
  const noConnects = parts.flatMap((p) => p.noConnects ?? []);
  const simSetup = pa?.simSetup ?? pb?.simSetup;
  return {
    components: parts.flatMap((p) => p.components),
    wires: parts.flatMap((p) => p.wires),
    junctions: parts.flatMap((p) => p.junctions),
    texts: parts.flatMap((p) => p.texts),
    shapes: parts.flatMap((p) => p.shapes),
    ...(noConnects.length ? { noConnects } : {}),
    ...(probes.length ? { probes } : {}),
    ...(simSetup ? { simSetup } : {}),
    symbols: Object.assign({}, ...parts.map((p) => p.symbols)) as Record<string, SymbolDef>,
  };
}

export interface ViewSelection {
  schematic: boolean;
  breadboard: boolean;
  explanation: boolean;
}

export const selectionValid = (s: ViewSelection) => s.schematic || s.breadboard || s.explanation;

/**
 * The document to open for a selection of views. With both drawings, the probes of the schematic
 * are kept (the build's equivalent probes would only repeat them); with one drawing, its own.
 * Explanation only: an empty drawing with the explanation (and no simulation setup).
 */
export function selectViews(doc: SchematicDoc, sel: ViewSelection): SchematicDoc {
  const keep = (id: string) => {
    const v = viewOfId(id);
    return v === null || sel[v];
  };
  const both = sel.schematic && sel.breadboard;
  const probes = (doc.probes ?? []).filter((p) => keep(p.id) && keep(p.component) && !(both && viewOfId(p.id) === 'breadboard'));
  const noConnects = (doc.noConnects ?? []).filter((n) => keep(n.id) && keep(n.component));
  const components = doc.components.filter((c) => keep(c.id));
  const drawing = sel.schematic || sel.breadboard;
  const { probes: _p, noConnects: _n, explanation, simSetup, ...rest } = doc;
  return {
    ...rest,
    components,
    wires: doc.wires.filter((w) => keep(w.id)),
    junctions: doc.junctions.filter((j) => keep(j.id)),
    texts: doc.texts.filter((t) => keep(t.id)),
    shapes: doc.shapes.filter((s) => keep(s.id)),
    ...(noConnects.length ? { noConnects } : {}),
    ...(probes.length ? { probes } : {}),
    ...(drawing && simSetup ? { simSetup } : {}),
    ...(sel.explanation && explanation ? { explanation } : {}),
  };
}
