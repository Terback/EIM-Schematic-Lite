/**
 * Mild layout compaction for imported LTspice schematics (one-dimensional constraint compaction,
 * applied vertically and then horizontally).
 *
 * For the vertical pass, every object becomes one or more nodes with a vertical extent and a
 * horizontal extent: a component (body, pins and labels), a text, a shape, a horizontal wire, a
 * diagonal wire (rigid), and each end of a vertical wire. Nodes that overlap on both axes are tied
 * into one rigid group (a pin and its component, a label and the wire it sits on, a T-joint and the
 * wire it lands on), and so are nodes on the same row (parts, rails and labels at the same height),
 * so aligned rows stay aligned. Between any two groups that overlap horizontally (with a margin),
 * the vertical order is kept and their gap may shrink but never grow: a gap up to `threshold` is
 * kept, a wider one keeps `threshold` plus `keep` × the rest. Vertical wires shorten with their
 * ends; no wire gets longer. Each group then moves up by the largest whole number of grid steps
 * that satisfies every constraint (shortest paths over the difference constraints). A group with
 * nothing above it stays where it is, so separate parts of the drawing keep their placement.
 *
 * Why connectivity cannot change: whether a point lies on an axis-aligned wire, whether two wires
 * cross, and whether two objects overlap only depend on the order of coordinates of objects that
 * overlap on the other axis. All of those orders are kept strictly (or the objects move as one), and
 * coordinates on the other axis do not change in the same pass. The importer still re-checks the
 * result against the LTspice netlist and falls back to the original spacing on any difference.
 */
import type { Point, Rect, SchematicDoc, SymbolDef } from '../../types';
import { componentFullRect, pinWorldPositions, textItemLayout } from '../../editor/geometry/bounds';
import { shapeBounds } from '../../editor/geometry/shapes';

export type LayoutMode = 'original' | 'compact' | 'strong';

export const LAYOUT_MODES: { id: LayoutMode; label: string }[] = [
  { id: 'original', label: 'Preserve original layout' },
  { id: 'compact', label: 'Compact layout slightly' },
  { id: 'strong', label: 'Compact layout strongly' },
];

export interface CompactionParams {
  /** Gaps up to this size (EIM units) are kept as they are. */
  threshold: number;
  /** Fraction of the remaining gap kept above the threshold. */
  keep: number;
}

export const COMPACTION: Record<Exclude<LayoutMode, 'original'>, CompactionParams> = {
  compact: { threshold: 40, keep: 0.5 },
  strong: { threshold: 30, keep: 0.25 },
};

const GRID = 10;
const EPS = 1e-6;
/** Objects closer than this across the pass direction are treated as facing each other. */
const CROSS_MARGIN = 10;
/** Breathing room around rigid objects (labels, bodies) when measuring gaps. */
const PAD = 2;

interface Node {
  lo: number;
  hi: number;
  clo: number;
  chi: number;
  /** Row coordinate (parts, horizontal wires, labels): equal rows move together. */
  row?: number;
}

class UF {
  p: number[];
  constructor(n: number) {
    this.p = Array.from({ length: n }, (_, i) => i);
  }
  find(i: number): number {
    while (this.p[i] !== i) i = this.p[i] = this.p[this.p[i]];
    return i;
  }
  union(a: number, b: number) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.p[ra] = rb;
  }
}

const isDiagonal = (a: Point, b: Point) => Math.abs(a.x - b.x) > EPS && Math.abs(a.y - b.y) > EPS;

/** Kept gap for an original gap. */
export function keptGap(gap: number, params: CompactionParams): number {
  return gap <= params.threshold ? gap : params.threshold + (gap - params.threshold) * params.keep;
}

/**
 * Shift (towards lower coordinates, whole grid steps, ≥ 0) of every node. Exported for tests.
 */
export function solveShifts(nodes: Node[], params: CompactionParams): number[] {
  const n = nodes.length;
  const uf = new UF(n);
  const crossOverlap = (a: Node, b: Node) => a.clo - CROSS_MARGIN <= b.chi && b.clo - CROSS_MARGIN <= a.chi;
  const overlap = (a: Node, b: Node) => a.lo <= b.hi + EPS && b.lo <= a.hi + EPS;
  // Rows: equal row coordinates are one rigid group.
  const rows = new Map<number, number>();
  nodes.forEach((nd, i) => {
    if (nd.row === undefined) return;
    const k = Math.round(nd.row * 1000);
    const first = rows.get(k);
    if (first === undefined) rows.set(k, i);
    else uf.union(first, i);
  });
  // Facing pairs (sorted by cross position so far-apart pairs are skipped).
  const order = nodes.map((_, i) => i).sort((a, b) => nodes[a].clo - nodes[b].clo);
  const facing: [number, number][] = [];
  for (let x = 0; x < n; x++) {
    const a = nodes[order[x]];
    for (let y = x + 1; y < n; y++) {
      const b = nodes[order[y]];
      // Sorted by start: once a node starts beyond `a` (plus the margin), all later ones do too.
      if (b.clo - CROSS_MARGIN > a.chi) break;
      if (!crossOverlap(a, b)) continue;
      if (overlap(a, b)) uf.union(order[x], order[y]);
      else facing.push([order[x], order[y]]);
    }
  }
  // Group extents and difference constraints  s[below] ≤ s[above] + slack.
  const groupOf = nodes.map((_, i) => uf.find(i));
  const lo = new Map<number, number>();
  for (let i = 0; i < n; i++) lo.set(groupOf[i], Math.min(lo.get(groupOf[i]) ?? Infinity, nodes[i].lo));
  const edges = new Map<number, Map<number, number>>();
  const addEdge = (from: number, to: number, w: number) => {
    const m = edges.get(from) ?? new Map<number, number>();
    m.set(to, Math.min(m.get(to) ?? Infinity, w));
    edges.set(from, m);
  };
  const hasAbove = new Set<number>();
  for (const [i, j] of facing) {
    const gi = groupOf[i];
    const gj = groupOf[j];
    if (gi === gj) continue;
    const [up, down] = nodes[i].hi < nodes[j].lo ? [i, j] : [j, i];
    const gap = nodes[down].lo - nodes[up].hi;
    const slack = Math.max(0, Math.floor((gap - keptGap(gap, params)) / GRID + EPS) * GRID);
    const gu = groupOf[up];
    const gd = groupOf[down];
    hasAbove.add(gd);
    addEdge(gu, gd, slack);
    // And never wider than before (s[above] ≤ s[below]): no wire gets longer, nothing spreads.
    addEdge(gd, gu, 0);
  }
  // Shortest paths from a virtual source: a group with nothing above it stays (bound 0); others
  // are bounded by the top of the drawing. Non-negative weights: Dijkstra.
  const top = Math.min(...nodes.map((nd) => nd.lo));
  const dist = new Map<number, number>();
  for (const g of lo.keys()) dist.set(g, hasAbove.has(g) ? Math.floor((lo.get(g)! - top) / GRID + EPS) * GRID : 0);
  const done = new Set<number>();
  const groups = [...lo.keys()];
  for (;;) {
    let best = -1;
    let bd = Infinity;
    for (const g of groups) {
      if (done.has(g)) continue;
      const d = dist.get(g)!;
      if (d < bd) {
        bd = d;
        best = g;
      }
    }
    if (best < 0) break;
    done.add(best);
    for (const [g, w] of edges.get(best) ?? []) {
      if (bd + w < dist.get(g)!) dist.set(g, bd + w);
    }
  }
  return groupOf.map((g) => dist.get(g)!);
}

type Axis = 'x' | 'y';

function nodesFor(doc: SchematicDoc, getSym: (id: string) => SymbolDef, axis: Axis, rows: boolean) {
  const u = (p: Point) => (axis === 'y' ? p.y : p.x);
  const v = (p: Point) => (axis === 'y' ? p.x : p.y);
  const span = (r: Rect, extra: Point[] = []): Pick<Node, 'lo' | 'hi' | 'clo' | 'chi'> => {
    const us = [(axis === 'y' ? r.y : r.x) - PAD, (axis === 'y' ? r.y + r.h : r.x + r.w) + PAD, ...extra.map(u)];
    const vs = [(axis === 'y' ? r.x : r.y) - PAD, (axis === 'y' ? r.x + r.w : r.y + r.h) + PAD, ...extra.map(v)];
    return { lo: Math.min(...us), hi: Math.max(...us), clo: Math.min(...vs), chi: Math.max(...vs) };
  };
  const nodes: Node[] = [];
  const comp = doc.components.map((c) => {
    const sym = getSym(c.symbolId);
    nodes.push({ ...span(componentFullRect(c, sym), [c, ...pinWorldPositions(c, sym)]), row: rows ? u(c) : undefined });
    return nodes.length - 1;
  });
  const text = doc.texts.map((t) => {
    nodes.push({ ...span(textItemLayout(t).rect, [t]), row: rows ? u(t) : undefined });
    return nodes.length - 1;
  });
  const shape = (doc.shapes ?? []).map((s) => {
    nodes.push(span(shapeBounds(s)));
    return nodes.length - 1;
  });
  const wire = doc.wires.map((w) => {
    if (isDiagonal(w.a, w.b)) {
      nodes.push({ lo: Math.min(u(w.a), u(w.b)), hi: Math.max(u(w.a), u(w.b)), clo: Math.min(v(w.a), v(w.b)), chi: Math.max(v(w.a), v(w.b)) });
      const k = nodes.length - 1;
      return [k, k];
    }
    if (Math.abs(u(w.a) - u(w.b)) <= EPS) {
      // Across the pass direction: one rigid node (a row).
      nodes.push({ lo: u(w.a), hi: u(w.a), clo: Math.min(v(w.a), v(w.b)), chi: Math.max(v(w.a), v(w.b)), row: rows ? u(w.a) : undefined });
      const k = nodes.length - 1;
      return [k, k];
    }
    // Along the pass direction: each end moves on its own; the wire stretches.
    nodes.push({ lo: u(w.a), hi: u(w.a), clo: v(w.a), chi: v(w.a) });
    nodes.push({ lo: u(w.b), hi: u(w.b), clo: v(w.b), chi: v(w.b) });
    return [nodes.length - 2, nodes.length - 1];
  });
  const junction = doc.junctions.map((j) => {
    nodes.push({ lo: u(j), hi: u(j), clo: v(j), chi: v(j) });
    return nodes.length - 1;
  });
  return { nodes, comp, text, shape, wire, junction };
}

function compactAxis(doc: SchematicDoc, getSym: (id: string) => SymbolDef, axis: Axis, params: CompactionParams, rows: boolean): SchematicDoc {
  const idx = nodesFor(doc, getSym, axis, rows);
  if (!idx.nodes.length) return doc;
  const s = solveShifts(idx.nodes, params);
  const move = <T extends { x: number; y: number }>(o: T, d: number): T => (d === 0 ? o : axis === 'y' ? { ...o, y: o.y - d } : { ...o, x: o.x - d });
  return {
    ...doc,
    components: doc.components.map((c, i) => move(c, s[idx.comp[i]])),
    texts: doc.texts.map((t, i) => move(t, s[idx.text[i]])),
    shapes: (doc.shapes ?? []).map((sh, i) => move(sh, s[idx.shape[i]])),
    wires: doc.wires.map((w, i) => ({ ...w, a: move(w.a, s[idx.wire[i][0]]), b: move(w.b, s[idx.wire[i][1]]) })),
    junctions: doc.junctions.map((j, i) => move(j, s[idx.junction[i]])),
  };
}

/**
 * Compacts the layout: vertical gaps first, then horizontal. 'original' returns the document
 * unchanged. `keepRows` (default true) keeps parts, rails and labels that share a row (or column)
 * aligned.
 */
export function compactLayout(doc: SchematicDoc, getSym: (id: string) => SymbolDef, mode: LayoutMode, keepRows = true): SchematicDoc {
  if (mode === 'original') return doc;
  const params = COMPACTION[mode];
  return compactAxis(compactAxis(doc, getSym, 'y', params, keepRows), getSym, 'x', params, keepRows);
}
