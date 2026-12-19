// Electrical netlist extraction (V2 Milestone 1): document → nets.
//
// ONE connectivity core (a union-find over coincident points) with separate rule modules:
// `schematicRules` and the physical breadboard rules (strips, rails; Milestone 6). The
// rules reproduce the editor's complete geometric connection rules, not only where a junction
// dot is drawn: a wire end meeting another wire end or a pin is connected with or without a dot.
//
//   R1  A wire joins its two ends. A flexible jumper (angled / curve) connects only at its ends.
//   R2  At a point where at least one wire ENDS: every wire ending there, every orthogonal wire
//       passing straight through, every pin, every net label and every junction there are joined
//       (this is editor/geometry/junctions.ts `endpointInfo`; a dot is drawn only for ≥ 3
//       branches, but two branches connect just the same).
//   R3  Wires that merely cross (no end at the crossing) are not joined.
//   R4  An explicit junction (J) joins everything at its point, including wires passing through.
//   R5  A pin lying inside a wire with no wire end there is NOT joined (diagnostic).
//   R6  Pins at the same point are joined (pin-to-pin contact, also a part pin in a breadboard hole).
//   R7  A net label joins what is at its anchor (wire ends, wires passing through, pins), and
//       labels with the same text (case-sensitive) are one net.
//   R8  A power symbol names its net with its value; the same name is one net (labels too).
//       It supplies nothing. Symbol `gnd` (or the name GND) marks the ground net.
//   R9  No Connect markers have no electrical effect (they only change diagnostics).
//   R10 Shapes, free texts, images, tables, graphics, wire colour / style / layer: never electrical.
//
// Breadboard holes are pins of the board component. A hole joins what touches it (R2 / R6); the
// physical rules (Milestone 6, `physicalRules`) join the holes of each strip and rail.

import type { ComponentInstance, Junction, Point, SchematicDoc, SymbolDef, TextItem, Wire } from '../../types';
import type { GetSym } from '../../editor/tools/docOps';
import { pinWorldPositions } from '../../editor/geometry/bounds';
import { WireIndex } from '../../editor/geometry/junctions';
import { pointKey, samePoint } from '../../editor/geometry/snap';
import { isBreadboard } from '../../library/breadboard';
import { UnionFind } from './unionFind';
import { naturalCompare, terminalKey, terminalToken } from './identity';
import type { ComponentTerminals, Net, Netlist, TerminalRef } from './types';
import { collectDiagnostics, openWireEnds } from './diagnostics';
import { boardTopology, stripOfHole, type BoardTopology } from './boardTopology';
import { splitViews } from './views';

/** A pin of a component placed in the world. */
export interface TermInfo {
  ref: TerminalRef;
  key: string;
  p: Point;
  c: ComponentInstance;
  sym: SymbolDef;
  /** A breadboard hole (pin of a board component). */
  hole: boolean;
}

/** Everything that sits at one point. */
export interface PointEntry {
  p: Point;
  /** Wires with an end here (zero-length wires excluded, like the editor). */
  ends: Wire[];
  terms: TermInfo[];
  labels: TextItem[];
  junctions: Junction[];
}

/** Shared state of one extraction, handed to every rule module. */
export interface RuleContext {
  doc: SchematicDoc;
  getSym: GetSym;
  uf: UnionFind;
  points: Map<string, PointEntry>;
  wireIndex: WireIndex;
  terms: TermInfo[];
  /** Point entry for p, created on demand. */
  at(p: Point): PointEntry;
  /** Join labels and power symbols by name (default). False = geometry only (views, M7). */
  names: boolean;
}

export interface ConnectivityRules {
  id: 'schematic' | 'physical';
  apply(ctx: RuleContext): void;
}

const N = {
  wire: (id: string) => `w\u0001${id}`,
  term: (k: string) => `t\u0001${k}`,
  label: (id: string) => `l\u0001${id}`,
  junction: (id: string) => `j\u0001${id}`,
  name: (name: string) => `n\u0001${name}`,
};

/** Net name of a power symbol instance (its value; the symbol default when empty). */
export function powerName(c: ComponentInstance, sym: SymbolDef): string {
  return (c.value.trim() || sym.defaultValue).trim();
}

/** Ground symbols: the built-in `gnd` symbol (any value), or any power symbol named GND. */
export const isGroundSymbol = (c: ComponentInstance, sym: SymbolDef) => !!sym.isPower && (sym.id === 'gnd' || powerName(c, sym) === 'GND');

const isZeroLength = (w: Wire) => samePoint(w.a, w.b);

/** The editor's schematic connection rules R1–R10. */
export const schematicRules: ConnectivityRules = {
  id: 'schematic',
  apply(ctx) {
    const { uf, wireIndex } = ctx;
    const joinAll = (keys: string[]) => {
      for (let i = 1; i < keys.length; i++) uf.union(keys[0], keys[i]);
    };
    for (const e of ctx.points.values()) {
      const termKeys = e.terms.map((t) => N.term(t.key));
      // R6: pin-to-pin contact.
      joinAll(termKeys);
      // R2: a wire end makes everything at the point one node (through wires included).
      if (e.ends.length) {
        joinAll([
          ...e.ends.map((w) => N.wire(w.id)),
          ...wireIndex.through(e.p).map((w) => N.wire(w.id)),
          ...termKeys,
          ...e.labels.map((l) => N.label(l.id)),
          ...e.junctions.map((j) => N.junction(j.id)),
        ]);
        continue;
      }
      // R4: an explicit junction joins wires passing through and everything else at its point.
      // R7: a label joins what is at its anchor, including a wire passing through it.
      if (e.junctions.length || e.labels.length) {
        joinAll([
          ...e.junctions.map((j) => N.junction(j.id)),
          ...e.labels.map((l) => N.label(l.id)),
          ...wireIndex.through(e.p).map((w) => N.wire(w.id)),
          ...termKeys,
        ]);
      }
      // R5: a lone pin inside a wire stays unconnected (reported by the diagnostics).
    }
    // R7 / R8: same name, same net.
    if (!ctx.names) return;
    for (const t of ctx.doc.texts) if (t.kind === 'label' && t.text.trim()) uf.union(N.label(t.id), N.name(t.text.trim()));
    for (const t of ctx.terms) if (t.sym.isPower && !t.hole) uf.union(N.term(t.key), N.name(powerName(t.c, t.sym)));
  },
};

/**
 * Breadboard strip of a hole id: the five holes A–E of a column, the five holes F–J of a column,
 * or a whole power rail row (TN / TP / BN / BP). Verified against the internal connections (buses)
 * of the boards our hole layout follows: Fritzing "Half breadboard" (core/Half_breadboard_v2.fzp:
 * 60 five-hole strips, 4 rail buses of 25 holes) and "RSR 03MB102" 830 points
 * (core/breadboard2.fzp: 126 five-hole strips, 4 rail buses of 50 holes), fritzing-parts commit
 * 27535f2 (data only, nothing copied). Rails run the whole length of both boards (no split).
 * The topology is per board model (`boardTopology.ts`); without one, the Half breadboard's.
 */
export function breadboardStrip(holeId: string, topo?: BoardTopology): string | null {
  return stripOfHole(holeId, topo);
}

/**
 * Physical rules (V2 Milestone 6): the holes of one breadboard that share a metal strip are one
 * node. What sits in a hole (a part pin, a stretched lead tip, a jumper end, an instrument
 * contact) already joins that hole by the schematic rules (R2 / R6). Boards never join each other
 * except through what is plugged in or wired.
 */
export const physicalRules: ConnectivityRules = {
  id: 'physical',
  apply(ctx) {
    const first = new Map<string, string>();
    const topos = new Map<string, BoardTopology | null>();
    for (const t of ctx.terms) {
      if (!t.hole) continue;
      // Topology is per board MODEL (`BOARD_TOPOLOGY`): an unknown model joins nothing (reported).
      let topo = topos.get(t.c.id);
      if (topo === undefined) topos.set(t.c.id, (topo = boardTopology(t.sym)));
      if (!topo) continue;
      const strip = breadboardStrip(t.ref.pin, topo);
      if (!strip) continue;
      const k = `${t.c.id}\u0001${strip}`;
      const head = first.get(k);
      if (head) ctx.uf.union(N.term(head), N.term(t.key));
      else first.set(k, t.key);
    }
  },
};

export interface ExtractOptions {
  /** Rule modules in order; default: the schematic rules, then the physical breadboard rules. */
  rules?: ConnectivityRules[];
  /**
   * Join net labels and power symbols by name (default true). False gives the purely geometric
   * connectivity, used to tell the schematic view from the breadboard view of one document.
   */
  names?: boolean;
}

/** Placed pins of every resolved component (unresolved symbols have no pins). */
function collectTerms(doc: SchematicDoc, getSym: GetSym): TermInfo[] {
  const out: TermInfo[] = [];
  for (const c of doc.components) {
    const sym = getSym(c.symbolId);
    const hole = isBreadboard(sym);
    const world = pinWorldPositions(c, sym);
    sym.pins.forEach((pin, i) => {
      const ref = { component: c.id, pin: pin.id };
      out.push({ ref, key: terminalKey(ref), p: world[i], c, sym, hole });
    });
  }
  return out;
}

export function extractNetlist(doc: SchematicDoc, getSym: GetSym, opts: ExtractOptions = {}): Netlist {
  const uf = new UnionFind();
  const points = new Map<string, PointEntry>();
  const at = (p: Point): PointEntry => {
    const k = pointKey(p);
    let e = points.get(k);
    if (!e) {
      e = { p: { x: p.x, y: p.y }, ends: [], terms: [], labels: [], junctions: [] };
      points.set(k, e);
    }
    return e;
  };
  const terms = collectTerms(doc, getSym);
  const labels = doc.texts.filter((t) => t.kind === 'label');
  for (const w of doc.wires) {
    uf.add(N.wire(w.id));
    if (isZeroLength(w)) continue;
    at(w.a).ends.push(w);
    at(w.b).ends.push(w);
  }
  for (const t of terms) {
    uf.add(N.term(t.key));
    at(t.p).terms.push(t);
  }
  for (const l of labels) {
    uf.add(N.label(l.id));
    at(l).labels.push(l);
  }
  for (const j of doc.junctions) {
    uf.add(N.junction(j.id));
    at(j).junctions.push(j);
  }
  const ctx: RuleContext = { doc, getSym, uf, points, wireIndex: new WireIndex(doc.wires.filter((w) => !isZeroLength(w))), terms, at, names: opts.names !== false };
  for (const r of opts.rules ?? [schematicRules, physicalRules]) r.apply(ctx);

  // ── Group into nets ──
  interface Group {
    terms: TermInfo[];
    wires: string[];
    labels: string[];
    junctions: string[];
    names: Set<string>;
    ground: boolean;
  }
  const groups = new Map<string, Group>();
  const group = (node: string): Group => {
    const r = uf.find(node);
    let g = groups.get(r);
    if (!g) {
      g = { terms: [], wires: [], labels: [], junctions: [], names: new Set(), ground: false };
      groups.set(r, g);
    }
    return g;
  };
  for (const t of terms) {
    const g = group(N.term(t.key));
    g.terms.push(t);
    if (t.sym.isPower && !t.hole) {
      g.names.add(powerName(t.c, t.sym));
      if (isGroundSymbol(t.c, t.sym)) g.ground = true;
    }
  }
  for (const w of doc.wires) group(N.wire(w.id)).wires.push(w.id);
  for (const l of labels) {
    const g = group(N.label(l.id));
    g.labels.push(l.id);
    if (l.text.trim()) g.names.add(l.text.trim());
  }
  for (const j of doc.junctions) group(N.junction(j.id)).junctions.push(j.id);
  // A group made only of a junction that touches nothing is not a net.
  const real = [...groups.values()].filter((g) => g.terms.length || g.wires.length || g.labels.length);

  // Deterministic keys and order.
  const used = new Map<string, number>();
  const keyed = real.map((g) => {
    const names = [...g.names].sort(naturalCompare);
    let key: string;
    if (names.length) key = names[0];
    else {
      // Named after a part pin rather than a breadboard hole when the net has one.
      const own = g.terms.filter((t) => !t.hole);
      const tokens = (own.length ? own : g.terms).map((t) => terminalToken(t.c, t.sym, t.ref.pin)).sort(naturalCompare);
      key = tokens.length ? `N(${tokens[0]})` : `N(wire ${[...g.wires].sort(naturalCompare)[0] ?? g.labels[0]})`;
    }
    return { g, names, key };
  });
  keyed.sort((a, b) => naturalCompare(a.key, b.key) || naturalCompare(a.g.terms[0]?.key ?? a.g.wires[0] ?? '', b.g.terms[0]?.key ?? b.g.wires[0] ?? ''));
  const nets: Net[] = keyed.map(({ g, names, key }, index) => {
    const n = (used.get(key) ?? 0) + 1;
    used.set(key, n);
    return {
      index,
      key: n > 1 ? `${key}~${n}` : key,
      names,
      terminals: g.terms.map((t) => t.ref),
      wires: g.wires,
      labels: g.labels,
      junctions: g.junctions,
      isGround: g.ground,
      island: -1,
    };
  });

  const netOfTerminal = new Map<string, number>();
  const netOfWire = new Map<string, number>();
  const netOfLabel = new Map<string, number>();
  const netOfJunction = new Map<string, number>();
  for (const n of nets) {
    for (const t of n.terminals) netOfTerminal.set(terminalKey(t), n.index);
    for (const w of n.wires) netOfWire.set(w, n.index);
    for (const l of n.labels) netOfLabel.set(l, n.index);
    for (const j of n.junctions) netOfJunction.set(j, n.index);
  }

  const components: ComponentTerminals[] = [];
  const byComp = new Map<string, TermInfo[]>();
  for (const t of terms) {
    const l = byComp.get(t.c.id);
    if (l) l.push(t);
    else byComp.set(t.c.id, [t]);
  }
  for (const c of doc.components) {
    const sym = getSym(c.symbolId);
    const ts = byComp.get(c.id) ?? [];
    components.push({
      component: c.id,
      ref: c.ref,
      symbolId: c.symbolId,
      pins: ts.map((t) => ({ pin: t.ref.pin, name: sym.pins.find((p) => p.id === t.ref.pin)?.name, net: netOfTerminal.get(t.key)!, at: t.p })),
    });
  }

  // Islands: nets joined through the pins of one component. A breadboard does not join its holes
  // as a part does (its strips are already nets, by the physical rules).
  const iu = new UnionFind();
  for (const n of nets) iu.add(String(n.index));
  for (const ct of components) {
    const sym = getSym(ct.symbolId);
    if (isBreadboard(sym)) continue;
    for (let i = 1; i < ct.pins.length; i++) iu.union(String(ct.pins[0].net), String(ct.pins[i].net));
  }
  const islandIds = new Map<string, number>();
  for (const n of nets) {
    const r = iu.find(String(n.index));
    if (!islandIds.has(r)) islandIds.set(r, islandIds.size);
    n.island = islandIds.get(r)!;
  }

  const netlist: Netlist = {
    nets,
    components,
    netOfTerminal,
    netOfWire,
    netOfLabel,
    netOfJunction,
    islandCount: islandIds.size,
    openEnds: openWireEnds({ points, wireIndex: ctx.wireIndex }),
    diagnostics: [],
  };
  netlist.diagnostics = collectDiagnostics({
    doc,
    getSym,
    netlist,
    points,
    terms,
    wireIndex: ctx.wireIndex,
    views: opts.names === false ? undefined : () => splitViews(doc, getSym, extractNetlist(doc, getSym, { ...opts, names: false })),
  });
  // A breadboard model without a defined topology: its strips are not joined (never guessed).
  if ((opts.rules ?? [schematicRules, physicalRules]).includes(physicalRules)) {
    for (const c of doc.components) {
      const sym = getSym(c.symbolId);
      if (!isBreadboard(sym) || boardTopology(sym)) continue;
      netlist.diagnostics.push({
        code: 'board-topology-unknown',
        severity: 'warning',
        message: `${sym.name}: the internal connections of this breadboard model are not defined, so its strips and rails are not connected in the simulation.`,
        hint: 'Use the Half or Full breadboard from the Breadboard Library.',
        at: { components: [c.id] },
      });
    }
  }
  return netlist;
}
