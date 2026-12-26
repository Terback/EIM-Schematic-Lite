// Schematic ↔ breadboard comparison (V2 Milestone 7, design §28). Pure.
//
// Each pin is reduced to the part's MODEL terminal (resistor p / n, LED a / k, BJT c / b / e, 555
// vcc … dis, instrument terminals), so a schematic symbol and its breadboard part compare although
// their pin ids differ. Terminals joined inside a part count as one (MEGO's two + and two −
// terminals, Zoolark's common grounds, the tactile button's leg pairs).
//
// Parts are paired in three steps: pairs the user confirmed; the same reference designator (when
// the kinds are compatible); then by kind, model and value, trying every assignment of
// interchangeable parts and keeping the one whose connections agree best. When several
// assignments are equally good the pairing is reported as ambiguous so the user can choose.
//
// The connections of the two views are then compared as partitions of the paired terminals:
//  - terminals together in the schematic but apart on the breadboard: a missing connection (or a
//    pin connected to nothing at all);
//  - terminals together on the breadboard but apart in the schematic: a wrong connection / short;
//  - a part only in one view, a different value or setting, a different kind of part.
// Two-terminal parts without polarity may sit either way round; a polarised part (LED, diode,
// electrolytic capacitor) that matches only when turned round is reported as reversed. A slide
// switch may stand for an SPST switch (its common and one throw). Nothing is guessed: a part whose
// terminals cannot be mapped is reported and left out of the connection check.
//
// A dual op-amp package (model 'opamp2', the LM358 DIP-8) is compared as its two amplifiers: each
// is an ordinary op-amp part with its own + / − / output pins and the shared V+ / V− pins, so the
// schematic's amplifier symbols (LM358 A and B, or any op-amp with supply pins) pair with them by
// kind and wiring; amplifier A may be built on amplifier B. An amplifier with none of its own pins
// connected is left out. An op-amp whose + and − inputs are swapped is reported as such.

import { batteryPackOf } from '../../library/breadboard/battery';
import type { ComponentInstance, PinDef, SchematicDoc, SymbolDef } from '../../types';
import type { GetSym } from '../../editor/tools/docOps';
import type { Netlist, TerminalRef } from '../netlist/types';
import { naturalCompare, terminalKey, terminalLabel } from '../netlist/identity';
import { OPAMP_UNITS, simBindingOf, unitTerm } from '../models/compile';
import { physicalModel } from '../models/physical';
import { parseValue, type Unit } from '../models/values';
import { componentConfig, instrumentType } from '../../editor/instruments';
import { boardTopology, stripName, stripOfHole } from '../netlist/boardTopology';
import { splitViews, type Views } from '../netlist/views';
import { extractNetlist } from '../netlist/extract';
import { UnionFind } from '../netlist/unionFind';

export interface Side {
  doc: SchematicDoc;
  getSym: GetSym;
  nl: Netlist;
  /** Components of this view (the other view's components in the same document are ignored). */
  ids: Set<string>;
}

export interface MatchOptions {
  /** Pairs the user confirmed: [schematic component id, breadboard component id]. */
  pairs?: [string, string][];
}

export type FindingKind =
  | 'missing-connection'
  | 'unconnected-pin'
  | 'extra-connection'
  | 'missing-part'
  | 'extra-part'
  | 'value'
  | 'setting'
  | 'type'
  | 'reversed'
  | 'matched-by-type'
  | 'ambiguous'
  | 'switch-position';

/** A pairing the user may change: breadboard part `b` could be any of `options`. */
export interface Choice {
  b: string;
  bLabel: string;
  options: { a: string; label: string }[];
  chosen: string;
}

export interface Finding {
  kind: FindingKind;
  severity: 'error' | 'warning' | 'info';
  message: string;
  hint?: string;
  /** Components to show in each view. */
  schematic: string[];
  breadboard: string[];
  /** Pins involved (both views). */
  pins?: TerminalRef[];
  /** Board holes involved (board component id + hole id), to highlight on the breadboard. */
  holes?: TerminalRef[];
  /** Ambiguous pairings the user can confirm. */
  choices?: Choice[];
}

export interface Pair {
  /** Component ids: schematic (a) and breadboard (b). */
  a: string;
  b: string;
  aRef: string;
  bRef: string;
  how: 'user' | 'ref' | 'type';
  /** Breadboard terminal class → schematic terminal class, where they differ (orientation). */
  map: Record<string, string>;
  note?: 'reversed-polar' | 'reversed-pot' | 'swapped-inputs';
  /** Breadboard dual op-amp package: the amplifier (A / B) this pair uses. */
  bUnit?: string;
}

/** A schematic node and the corresponding breadboard node (for comparing simulations). */
export interface NodePair {
  label: string;
  a: TerminalRef;
  b: TerminalRef;
  /** The reference node voltages are measured from. */
  ground: boolean;
}

/** A two-terminal part in both views (for comparing branch currents). */
export interface BranchPair {
  label: string;
  a: string;
  b: string;
  /** The breadboard part sits the other way round: its current has the opposite sign. */
  flip: boolean;
}

export type PartStatus = 'ok' | 'problem' | 'missing' | 'extra';

export interface Comparison {
  /** No error or warning: the breadboard is wired as the schematic. */
  ok: boolean;
  pairs: Pair[];
  /** Schematic references of the paired parts. */
  matched: string[];
  /** Connections (groups of two or more paired terminals) in the schematic. */
  connections: number;
  findings: Finding[];
  nodes: NodePair[];
  branches: BranchPair[];
  /** Per component id (both views): matched without problems, involved in a problem, or unpaired. */
  status: Record<string, PartStatus>;
}

// ───────────── Terminal classes ─────────────

/** Terminals joined inside a part (idealized instrument models: official documentation). */
const MODEL_TIES: Record<string, Record<string, string>> = {
  mego: { p2: 'p', n2: 'n' },
  zoolark: { gdc: 'gnd', g1: 'gnd', g2: 'gnd' },
  // MEGO Dual: one common COM (GND Left and GND Right joined; owner's decision, design §33).
  'mego-dual': { g2: 'g' },
  // Seven-segment display (V2.2.0): the physical display's two cathode pins are one node.
  seg7: { k2: 'k' },
};

/** Models whose two ends are interchangeable. */
const SYMMETRIC: Record<string, [string, string]> = {
  resistor: ['p', 'n'],
  capacitor: ['p', 'n'],
  inductor: ['p', 'n'],
  switch: ['p', 'n'],
  pushbutton: ['p', 'n'],
  potentiometer: ['a', 'b'],
};
/** Polarised two-terminal models (turning them round is a mistake). */
const POLAR: Record<string, [string, string]> = { led: ['a', 'k'], diode: ['a', 'k'], zener: ['a', 'k'], capacitor: ['p', 'n'] };
/** Transistors turned round: the two outer legs swapped (a mistake, reported as such). */
const TURNED: Record<string, [string, string]> = { npn: ['c', 'e'], pnp: ['c', 'e'], nmos: ['d', 's'], pmos: ['d', 's'] };
/** Two-terminal models whose current is compared. */
const BRANCH: Record<string, [string, string]> = { ...SYMMETRIC, ...POLAR };
/** Capacitor symbols / parts with a polarity. */
const polarCap = (sym: SymbolDef) => /pol|electrolytic/i.test(sym.id);

const TERM_NAMES: Record<string, Record<string, string>> = {
  led: { a: 'anode', k: 'cathode' },
  diode: { a: 'anode', k: 'cathode' },
  zener: { a: 'anode', k: 'cathode' },
  npn: { c: 'collector', b: 'base', e: 'emitter' },
  pnp: { c: 'collector', b: 'base', e: 'emitter' },
  nmos: { d: 'drain', g: 'gate', s: 'source' },
  pmos: { d: 'drain', g: 'gate', s: 'source' },
  potentiometer: { a: 'end', b: 'end', w: 'wiper' },
  spdt: { c: 'common', t2: 'throw', t3: 'throw' },
  slide: { c: 'common', t2: 'throw', t3: 'throw' },
  mego: { p: '+', n: '−' },
  zoolark: { gnd: 'GND' },
  'mego-dual': { p: '+VCC', n: '−VCC', g: 'COM (GND)' },
  opamp: { inp: '+ input', inn: '− input', out: 'output', vp: 'V+', vn: 'V−' },
  comparator: { inp: '+ input', inn: '− input', c: 'collector output', e: 'emitter output', vp: 'V+', vn: 'V−', bal: 'balance', strb: 'balance / strobe' },
};

interface Part {
  c: ComponentInstance;
  sym: SymbolDef;
  /** Reference as typed (may be empty or contain '?'). */
  ref: string;
  /** Model id, or `sym:<id>` for a part without a model (compared by pin id when both views use it). */
  model: string;
  /** Pin id → class (model terminal after internal ties). */
  cls: Record<string, string>;
  /** The pins this part compares (an amplifier of a dual package: its own pins and the supply). */
  pins: PinDef[];
  /** Unique key: the component id, or "<id>#<unit>" for an amplifier of a dual package. */
  key: string;
  /** Amplifier of a dual op-amp package. */
  unit?: string;
}

const validRef = (r: string) => !!r && !r.includes('?');
const nameOf = (p: Part) => (validRef(p.ref) ? p.ref : p.sym.name);

function partOf(c: ComponentInstance, sym: SymbolDef): Part {
  const binding = simBindingOf(sym, c);
  const cls: Record<string, string> = {};
  if (binding) {
    const ties = MODEL_TIES[binding.model] ?? {};
    for (const [term, pin] of Object.entries(binding.pins)) cls[pin] = ties[term] ?? term;
    // Breadboard parts whose legs are joined inside (tactile button): a leg takes its partner's class.
    for (const [x, y] of physicalModel(sym, c)?.ties ?? []) {
      if (cls[x] && !cls[y]) cls[y] = cls[x];
      else if (cls[y] && !cls[x]) cls[x] = cls[y];
    }
  }
  for (const p of sym.pins) cls[p.id] ??= `#${p.id}`;
  return { c, sym, ref: c.ref.trim(), model: binding?.model ?? `sym:${sym.id.replace(/--earlier(-\d+)?$/, '')}`, cls, pins: sym.pins, key: c.id };
}

/**
 * The amplifiers of a dual op-amp package as single op-amp parts. Amplifiers with none of their
 * own pins connected are left out (the whole package unused: amplifier A stands for it).
 */
function unitsOf(p: Part, side: Side): Part[] {
  const binding = simBindingOf(p.sym, p.c)!;
  const used = (pin: string) => {
    const net = side.nl.netOfTerminal.get(terminalKey({ component: p.c.id, pin }));
    if (net === undefined) return false;
    const n = side.nl.nets[net];
    return n.wires.length > 0 || n.labels.length > 0 || n.terminals.some((t) => t.component !== p.c.id && side.getSym(side.doc.components.find((c) => c.id === t.component)?.symbolId ?? '').physical?.kind !== 'breadboard');
  };
  const units = OPAMP_UNITS.map((u) => {
    const cls: Record<string, string> = {};
    for (const t of ['inp', 'inn', 'out', 'vp', 'vn']) cls[binding.pins[unitTerm(t, u)]] = t;
    const pins = p.sym.pins.filter((q) => cls[q.id]);
    const own = ['inp', 'inn', 'out'].map((t) => binding.pins[unitTerm(t, u)]);
    return { part: { ...p, model: 'opamp', cls, pins, key: `${p.c.id}#${u}`, unit: u, ref: p.ref ? `${p.ref}${u}` : '' } as Part, used: own.some(used) };
  });
  const live = units.filter((x) => x.used).map((x) => x.part);
  return live.length ? live : [units[0].part];
}

/** Class maps the breadboard part may use, best first. */
interface Candidate {
  map: Record<string, string>;
  note?: Pair['note'];
}

const SWITCHES = ['spdt', 'slide'];

function candidates(a: Part, b: Part): Candidate[] | null {
  const id: Candidate = { map: {} };
  const swap = ([x, y]: [string, string], note?: Candidate['note']): Candidate => ({ map: { [x]: y, [y]: x }, note });
  if (a.model === b.model || (SWITCHES.includes(a.model) && SWITCHES.includes(b.model))) {
    if (a.model.startsWith('sym:')) return [id];
    // An op-amp with its + and − inputs swapped (a wiring mistake, reported as such).
    if (a.model === 'opamp' || a.model === 'comparator') return [id, swap(['inp', 'inn'], 'swapped-inputs')];
    const sym = SYMMETRIC[a.model];
    if (sym && !(a.model === 'capacitor' && (polarCap(a.sym) || polarCap(b.sym)))) return [id, swap(sym, a.model === 'potentiometer' ? 'reversed-pot' : undefined)];
    const pol = POLAR[a.model] ?? TURNED[a.model];
    if (pol) return [id, swap(pol, 'reversed-polar')];
    return [id];
  }
  // A slide switch standing for an SPST switch: its common and one throw.
  if (a.model === 'switch' && b.model === 'slide') {
    const out: Candidate[] = [];
    for (const t of ['t2', 't3']) for (const [cTo, tTo] of [['p', 'n'], ['n', 'p']]) out.push({ map: { c: cTo, [t]: tTo, [t === 't2' ? 't3' : 't2']: '~unused' } });
    return out;
  }
  return null;
}

// ───────────── Switch positions ─────────────

/** Terminal pairs a switch joins in its saved position (push buttons: runtime only, none). */
function switchJoins(p: Part): [string, string][] | null {
  const k = p.c.config ?? {};
  if (p.model === 'switch') return k.switchClosed === true ? [['p', 'n']] : [];
  if (p.model === 'spdt') return [['c', k.switchThrow === '3' ? 't3' : 't2']];
  if (p.model === 'slide') return [['c', k.switchPosition === 'right' ? 't3' : 't2']];
  return null;
}

function switchWords(p: Part): string {
  const k = p.c.config ?? {};
  if (p.model === 'switch') return k.switchClosed === true ? 'closed' : 'open';
  if (p.model === 'spdt') return `set to throw ${k.switchThrow === '3' ? 3 : 2}`;
  return `knob ${k.switchPosition === 'right' ? 'right' : 'left'}`;
}

// ───────────── Values ─────────────

const unitOf: Record<string, Unit> = { resistor: 'Ω', potentiometer: 'Ω', capacitor: 'F', inductor: 'H' };

function sameValue(model: string, x: string, y: string): boolean {
  const a = x.trim();
  const b = y.trim();
  if (a.toLowerCase().replace(/\s+/g, '') === b.toLowerCase().replace(/\s+/g, '')) return true;
  const u = unitOf[model];
  if (u) {
    const p = parseValue(a, u);
    const q = parseValue(b, u);
    if (p.ok && q.ok) return Math.abs(p.value - q.value) <= 1e-9 * Math.max(Math.abs(p.value), Math.abs(q.value));
  }
  return false;
}
/** A DC voltage source's voltage: a battery pack's configuration, else its value text. */
const sourceVolts = (p: Part): number | null => {
  const pack = batteryPackOf(p.sym.id);
  if (pack) return pack.volts;
  const r = parseValue(p.c.value.trim(), 'V');
  return r.ok ? r.value : null;
};
const valueDiffers = (a: Part, b: Part) => {
  if (a.model === 'vdc' && b.model === 'vdc' && (batteryPackOf(a.sym.id) || batteryPackOf(b.sym.id))) {
    const x = sourceVolts(a);
    const y = sourceVolts(b);
    return x !== null && y !== null && Math.abs(x - y) > 1e-9;
  }
  const av = a.c.value.trim();
  const bv = b.c.value.trim();
  return !!av && !!bv && a.model === b.model && !instrumentType(a.sym) && !sameValue(a.model, av, bv);
};
/** Value as the comparison message shows it (a battery pack: its configuration). */
const valueText = (p: Part) => batteryPackOf(p.sym.id)?.label ?? p.c.value.trim();

/** Settings that change an instrument's behaviour (document data), as text. */
function settingsText(c: ComponentInstance, sym: SymbolDef): string | null {
  const type = instrumentType(sym);
  if (!type) return null;
  const k = componentConfig(c, sym);
  if (type === 'mego') return `${k.outputVoltage} V`;
  if (type === 'mego-dual') return `+${k.positiveVoltage} V / ${k.negativeVoltage} V`;
  if (type === 'vego') return k.measurementMode;
  if (type === 'zoolark') return `${k.instrumentMode === 'oscilloscope' ? 'oscilloscope' : 'function generator'}, ${k.waveform} ${k.amplitude} Vpk ${k.frequency} ${k.frequencyUnit}, offset ${k.dcOffset} V`;
  return null;
}

function partsOf(side: Side): Part[] {
  const out: Part[] = [];
  for (const c of side.doc.components) {
    if (!side.ids.has(c.id)) continue;
    const sym = side.getSym(c.symbolId);
    if (sym.isPower || !sym.pins.length || sym.physical?.kind === 'breadboard') continue;
    const p = partOf(c, sym);
    if (p.model === 'opamp2') out.push(...unitsOf(p, side));
    else out.push(p);
  }
  return out.sort((x, y) => naturalCompare(x.ref, y.ref) || naturalCompare(x.c.id, y.c.id));
}

// ───────────── Partitions ─────────────

interface Groups {
  /** key → group root. */
  group: Map<string, string>;
  /** key → nets of its pins. */
  nets: Map<string, Set<number>>;
}

const keyOf = (i: number, cls: string) => `${i}\u0002${cls}`;
const splitKey = (k: string) => {
  const at = k.indexOf('\u0002');
  return { i: Number(k.slice(0, at)), cls: k.slice(at + 1) };
};

interface Live {
  a: Part;
  b: Part;
  cand: Candidate[];
  pick: number;
}

const bClass = (l: Live, cls: string) => {
  const m = l.cand[l.pick].map[cls];
  return m === '~unused' ? `~${cls}` : (m ?? cls);
};

function groupsOf(side: Side, pairs: Live[], which: 'a' | 'b'): Groups {
  const uf = new UnionFind();
  const byNet = new Map<number, string>();
  const nets = new Map<string, Set<number>>();
  const keys = new Set<string>();
  pairs.forEach((l, i) => {
    const p = l[which];
    for (const pin of p.pins) {
      const k = keyOf(i, which === 'a' ? p.cls[pin.id] : bClass(l, p.cls[pin.id]));
      uf.add(k);
      keys.add(k);
      const net = side.nl.netOfTerminal.get(terminalKey({ component: p.c.id, pin: pin.id }));
      if (net === undefined) continue;
      if (!nets.has(k)) nets.set(k, new Set());
      nets.get(k)!.add(net);
      const first = byNet.get(net);
      if (first) uf.union(first, k);
      else byNet.set(net, k);
    }
  });
  const group = new Map<string, string>();
  for (const k of keys) group.set(k, uf.find(k));
  return { group, nets };
}

/** How differently the two views group the paired terminals (0 = same connections). */
function mismatch(sch: Side, bb: Side, pairs: Live[]): number {
  const ga = groupsOf(sch, pairs, 'a');
  const gb = groupsOf(bb, pairs, 'b');
  const seen = new Set<string>();
  const aCount = new Map<string, number>();
  const bCount = new Map<string, number>();
  for (const [k, g] of ga.group) {
    const h = gb.group.get(k);
    if (h === undefined) continue;
    const pk = `${g}\u0001${h}`;
    if (seen.has(pk)) continue;
    seen.add(pk);
    aCount.set(g, (aCount.get(g) ?? 0) + 1);
    bCount.set(h, (bCount.get(h) ?? 0) + 1);
  }
  let n = 0;
  for (const v of aCount.values()) n += v - 1;
  for (const v of bCount.values()) n += v - 1;
  return n;
}

/** Choose each part's orientation (greedy passes; parts are few). */
function orient(sch: Side, bb: Side, pairs: Live[], only?: Set<Live>): number {
  let best = mismatch(sch, bb, pairs);
  for (let pass = 0; pass < 4 && best > 0; pass++) {
    let improved = false;
    for (const l of pairs) {
      if ((only && !only.has(l)) || l.cand.length < 2) continue;
      const keep = l.pick;
      for (let j = 0; j < l.cand.length; j++) {
        if (j === keep) continue;
        l.pick = j;
        const m = mismatch(sch, bb, pairs);
        if (m < best) {
          best = m;
          improved = true;
          break;
        }
        l.pick = keep;
      }
    }
    if (!improved) break;
  }
  return best;
}

/** Most assignments tried for one group of interchangeable parts. */
const MAX_ASSIGNMENTS = 720;

// ───────────── Comparison ─────────────

/** Compare a schematic view with a breadboard view (of one document, or of two). */
export function compareViews(sch: Side, bb: Side, opts: MatchOptions = {}): Comparison {
  const findings: Finding[] = [];
  const A = partsOf(sch);
  const B = partsOf(bb);
  const pairs: Live[] = [];
  const how = new Map<Live, Pair['how']>();
  const usedA = new Set<Part>();
  const usedB = new Set<Part>();
  const add = (a: Part, b: Part, cand: Candidate[], h: Pair['how']) => {
    const l: Live = { a, b, cand, pick: 0 };
    pairs.push(l);
    how.set(l, h);
    usedA.add(a);
    usedB.add(b);
    return l;
  };

  // 1. Pairs the user confirmed.
  for (const [aId, bId] of opts.pairs ?? []) {
    const a = A.find((p) => p.c.id === aId);
    const b = B.find((p) => p.key === bId);
    const cand = a && b && candidates(a, b);
    if (a && b && cand && !usedA.has(a) && !usedB.has(b)) add(a, b, cand, 'user');
  }

  // 2. The same reference designator (unique in each view, compatible kinds).
  const unique = (list: Part[]) => {
    const m = new Map<string, Part[]>();
    for (const p of list) if (validRef(p.ref)) m.set(p.ref, [...(m.get(p.ref) ?? []), p]);
    return new Map([...m].filter(([, v]) => v.length === 1).map(([k, v]) => [k, v[0]]));
  };
  const uB = unique(B);
  const sameRefOtherKind: [Part, Part][] = [];
  for (const [ref, a] of unique(A)) {
    const b = uB.get(ref);
    // Amplifiers of a dual package pair by wiring (A may be built on B), not by their letter.
    if (b?.unit) continue;
    if (!b || usedA.has(a) || usedB.has(b)) continue;
    const cand = candidates(a, b);
    if (cand) add(a, b, cand, 'ref');
    else sameRefOtherKind.push([a, b]);
  }
  orient(sch, bb, pairs);

  // 3. The rest by kind, model and value; ties broken by connections.
  const restA = A.filter((p) => !usedA.has(p));
  const restB = B.filter((p) => !usedB.has(p));
  const cluster = new UnionFind();
  const compat = new Map<Part, Part[]>();
  for (const a of restA) {
    cluster.add(`a${a.key}`);
    for (const b of restB) {
      if (!candidates(a, b)) continue;
      compat.set(a, [...(compat.get(a) ?? []), b]);
      cluster.union(`a${a.key}`, `b${b.key}`);
    }
  }
  const clusters = new Map<string, Part[]>();
  for (const a of restA) if (compat.get(a)?.length) clusters.set(cluster.find(`a${a.key}`), [...(clusters.get(cluster.find(`a${a.key}`)) ?? []), a]);
  const ambiguous: { as: Part[]; options: Map<Part, Set<Part>>; chosen: Map<Part, Part>; equivalent: boolean }[] = [];
  for (const as of clusters.values()) {
    // Every assignment with as many pairs as possible (small groups), else in order.
    const assignments: Map<Part, Part>[] = [];
    let tooMany = false;
    const walk = (i: number, cur: Map<Part, Part>, used: Set<Part>) => {
      if (tooMany) return;
      if (i === as.length) {
        if (assignments.length >= MAX_ASSIGNMENTS) tooMany = true;
        else assignments.push(new Map(cur));
        return;
      }
      const a = as[i];
      let any = false;
      for (const b of compat.get(a)!) {
        if (used.has(b)) continue;
        any = true;
        cur.set(a, b);
        used.add(b);
        walk(i + 1, cur, used);
        cur.delete(a);
        used.delete(b);
      }
      if (!any) walk(i + 1, cur, used);
    };
    walk(0, new Map(), new Set());
    const most = Math.max(0, ...assignments.map((m) => m.size));
    const full = tooMany ? [] : assignments.filter((m) => m.size === most);
    if (!full.length) {
      // Too many interchangeable parts to try every assignment: pair them in reference order.
      const used = new Set<Part>();
      const chosen = new Map<Part, Part>();
      for (const a of as) {
        const b = compat.get(a)!.filter((x) => !used.has(x)).sort((x, y) => Number(valueDiffers(a, x)) - Number(valueDiffers(a, y)))[0];
        if (!b) continue;
        used.add(b);
        chosen.set(a, b);
        add(a, b, candidates(a, b)!, 'type');
      }
      ambiguous.push({ as, options: new Map(as.map((a) => [a, new Set(compat.get(a))])), chosen, equivalent: false });
      continue;
    }
    let best = Infinity;
    let ties: Map<Part, Part>[] = [];
    for (const m of full) {
      const trial = [...m].map(([a, b]) => ({ a, b, cand: candidates(a, b)!, pick: 0 }) as Live);
      const all = [...pairs, ...trial];
      const values = [...m].filter(([a, b]) => valueDiffers(a, b)).length;
      const score = values * 1000 + orient(sch, bb, all, new Set(trial));
      if (score < best) {
        best = score;
        ties = [m];
      } else if (score === best) ties.push(m);
    }
    const chosen = ties[0];
    for (const [a, b] of chosen) add(a, b, candidates(a, b)!, 'type');
    orient(sch, bb, pairs);
    const differs = ties.some((t) => [...t].some(([a, b]) => chosen.get(a) !== b));
    if (differs) {
      const options = new Map<Part, Set<Part>>();
      for (const t of ties) for (const [a, b] of t) options.set(a, new Set([...(options.get(a) ?? []), b]));
      ambiguous.push({ as: [...chosen.keys()], options, chosen, equivalent: best === 0 });
    }
  }
  orient(sch, bb, pairs);

  // ── Findings about parts ──
  const pairedA = new Set(pairs.map((l) => l.a));
  const pairedB = new Set(pairs.map((l) => l.b));
  const kindReported = new Set<Part>();
  for (const [a, b] of sameRefOtherKind) {
    if (pairedA.has(a) || pairedB.has(b)) continue;
    kindReported.add(a).add(b);
    findings.push({
      kind: 'type',
      severity: 'error',
      message: `${a.ref} is a ${a.sym.name} in the schematic but a ${b.sym.name} on the breadboard.`,
      hint: 'Use the same kind of part in both views.',
      schematic: [a.c.id],
      breadboard: [b.c.id],
    });
  }
  for (const a of A) {
    if (pairedA.has(a) || kindReported.has(a)) continue;
    findings.push({
      kind: 'missing-part',
      severity: 'error',
      message: `${nameOf(a)} (${a.sym.name}${a.c.value ? `, ${a.c.value}` : ''}) is in the schematic but not on the breadboard.`,
      hint: `Add ${a.sym.name.toLowerCase().startsWith('a ') ? '' : 'a '}${a.sym.name}${a.c.value ? ` (${a.c.value})` : ''} to the breadboard.`,
      schematic: [a.c.id],
      breadboard: [],
    });
  }
  for (const b of B) {
    if (pairedB.has(b) || kindReported.has(b)) continue;
    findings.push({
      kind: 'extra-part',
      severity: 'warning',
      message: `${nameOf(b)} (${b.sym.name}${b.c.value ? `, ${b.c.value}` : ''}) is on the breadboard but has no matching part in the schematic.`,
      hint: 'Remove it, or check its kind and value against the schematic.',
      schematic: [],
      breadboard: [b.c.id],
    });
  }
  const byType = pairs.filter((l) => how.get(l) !== 'ref' && l.a.ref !== l.b.ref);
  if (byType.length) {
    findings.push({
      kind: 'matched-by-type',
      severity: 'info',
      message: `Matched by kind and value: ${byType.map((l) => `${nameOf(l.b)} on the breadboard = ${nameOf(l.a)} in the schematic`).join('; ')}.`,
      hint: 'The references differ; that is fine. Giving parts the same references makes the two views easier to read.',
      schematic: byType.map((l) => l.a.c.id),
      breadboard: byType.map((l) => l.b.c.id),
    });
  }
  for (const amb of ambiguous) {
    const choices: Choice[] = [];
    for (const a of amb.as) {
      const b = amb.chosen.get(a);
      if (!b) continue;
      const opts = [...amb.options.entries()].filter(([, bs]) => bs.has(b)).map(([x]) => x);
      if (opts.length < 2) continue;
      choices.push({ b: b.key, bLabel: `${nameOf(b)} (${b.c.value || b.sym.name})`, options: opts.map((x) => ({ a: x.c.id, label: nameOf(x) })), chosen: a.c.id });
    }
    if (!choices.length) continue;
    findings.push({
      kind: 'ambiguous',
      severity: amb.equivalent ? 'info' : 'warning',
      message: amb.equivalent
        ? `${list(choices.map((c) => c.bLabel))} could each stand for more than one schematic part; every choice is wired the same way.`
        : `Not sure which schematic part ${list(choices.map((c) => c.bLabel))} ${choices.length > 1 ? 'are' : 'is'}: several choices fit equally well.`,
      hint: 'Choose the matching schematic part below, or give the parts the same references.',
      schematic: [...new Set(choices.flatMap((c) => c.options.map((o) => o.a)))],
      breadboard: choices.map((c) => c.b),
      choices,
    });
  }
  pairs.sort((x, y) => naturalCompare(x.a.ref, y.a.ref) || naturalCompare(x.a.c.id, y.a.c.id));
  for (const l of pairs) {
    const { a, b } = l;
    const ref = nameOf(a);
    if (valueDiffers(a, b)) {
      findings.push({ kind: 'value', severity: 'warning', message: `${ref} is ${valueText(a)} in the schematic but ${nameOf(b) !== ref ? `${nameOf(b)} is ` : ''}${valueText(b)} on the breadboard.`, hint: a.model === 'vdc' ? 'Choose the battery type (or source voltage) that the schematic uses.' : 'Check the colour bands or the printed value.', schematic: [a.c.id], breadboard: [b.c.id] });
    }
    const as = settingsText(a.c, a.sym);
    const bs = settingsText(b.c, b.sym);
    if (as !== null && bs !== null && as !== bs) {
      findings.push({ kind: 'setting', severity: 'warning', message: `${ref} is set to ${as} in the schematic but ${bs} on the breadboard.`, schematic: [a.c.id], breadboard: [b.c.id] });
    }
    // Switch positions are settings, not wiring: a non-blocking notice (the circuits behave differently).
    const ja = switchJoins(a);
    const jb = switchJoins(b);
    if (ja && jb) {
      const norm = (x: string, y: string) => [x, y].sort().join('|');
      // bClass: a breadboard terminal → the schematic terminal it stands for.
      const want = new Set(ja.map(([x, y]) => norm(x, y)));
      const have = new Set(jb.map(([x, y]) => norm(bClass(l, x), bClass(l, y))).filter((t) => !t.includes('~')));
      if (want.size !== have.size || [...want].some((t) => !have.has(t))) {
        const closedB = a.model === 'switch' ? (have.size ? 'closed' : 'open') : null;
        const bWords = closedB && b.model !== 'switch' ? `${closedB} (${switchWords(b)})` : switchWords(b);
        findings.push({
          kind: 'switch-position',
          severity: 'info',
          message: `${ref} is ${switchWords(a)} in the schematic but ${bWords} on the breadboard. This is not a wiring mistake, but the two circuits behave differently until the switches match.`,
          hint: 'Set both switches the same way before comparing simulations (click the switch while the simulation runs, or use Properties).',
          schematic: [a.c.id],
          breadboard: [b.c.id],
        });
      }
    }
    const note = l.cand[l.pick].note;
    if (note === 'reversed-polar') {
      const [x, y] = POLAR[a.model] ?? TURNED[a.model];
      const names = TERM_NAMES[a.model] ?? {};
      const pinsOf = (p: Part, cls: string[]) => p.pins.filter((q) => cls.includes(p.cls[q.id])).map((q) => ({ component: p.c.id, pin: q.id }));
      findings.push({
        kind: 'reversed',
        severity: 'error',
        message: `${nameOf(b)} is the wrong way round on the breadboard: its ${names[x] ?? '+'} and ${names[y] ?? '−'} are swapped.`,
        hint:
          a.model === 'capacitor'
            ? 'Turn the capacitor round: its + leg (the longer one) goes to the higher voltage.'
            : TURNED[a.model]
              ? 'Turn it round so each leg goes where the schematic connects it: check the pin order in the datasheet of the part.'
              : 'Turn it round: the cathode is the side with the bar (on an LED, the shorter leg and the flat edge).',
        schematic: [a.c.id],
        breadboard: [b.c.id],
        pins: [...pinsOf(a, [x, y]), ...pinsOf(b, [x, y])],
      });
    } else if (note === 'swapped-inputs') {
      const pinsOf = (p: Part) => p.pins.filter((q) => ['inp', 'inn'].includes(p.cls[q.id])).map((q) => ({ component: p.c.id, pin: q.id }));
      const pinNo = (p: Part, cls: string) => p.pins.find((q) => p.cls[q.id] === cls)?.id;
      findings.push({
        kind: 'reversed',
        severity: 'error',
        message: `${nameOf(b)}'s + and − inputs are swapped on the breadboard: what the schematic connects to the + input (pin ${pinNo(a, 'inp')}) goes to the − input (pin ${pinNo(b, 'inn')}) and the other way round.`,
        hint:
          a.model === 'comparator'
            ? 'Swap the two input connections. On the LM311, + is pin 2 and − is pin 3. Swapped inputs invert the output: it is on (low) where it should be off.'
            : 'Swap the two input connections. On a dual op-amp (LM358, MCP6002, TL072), amplifier A has + on pin 3 and − on pin 2; amplifier B has + on pin 5 and − on pin 6. Swapped inputs turn negative feedback into positive feedback: the output goes to a limit.',
        schematic: [a.c.id],
        breadboard: [b.c.id],
        pins: [...pinsOf(a), ...pinsOf(b)],
      });
    } else if (note === 'reversed-pot') {
      findings.push({ kind: 'reversed', severity: 'info', message: `${nameOf(b)}'s two ends are swapped on the breadboard: it works, but turning the knob changes the voltage the other way than in the schematic.`, schematic: [a.c.id], breadboard: [b.c.id] });
    }
  }

  // ── Connections ──
  const ga = groupsOf(sch, pairs, 'a');
  const gb = groupsOf(bb, pairs, 'b');
  /** The pin of a key in one view. */
  const pinOf = (k: string, which: 'a' | 'b'): TerminalRef | null => {
    const { i, cls } = splitKey(k);
    const l = pairs[i];
    const p = l[which];
    const pin = p.pins.find((x) => (which === 'a' ? p.cls[x.id] : bClass(l, p.cls[x.id])) === cls);
    return pin ? { component: p.c.id, pin: pin.id } : null;
  };
  const label = (k: string, which: 'a' | 'b') => {
    const { i, cls } = splitKey(k);
    const p = pairs[i][which];
    const t = pinOf(k, which);
    if (!t) return `${nameOf(p)} ${cls}`;
    const base = terminalLabel(p.c, p.sym, t.pin);
    const term = TERM_NAMES[p.model]?.[cls.replace(/^~/, '')];
    return term && !base.includes('(') ? `${base} (${term})` : base;
  };
  const pinsOf = (keys: string[], which: 'a' | 'b') => keys.map((k) => pinOf(k, which)).filter((t): t is TerminalRef => !!t);
  const compsOf = (keys: string[], which: 'a' | 'b') => [...new Set(keys.map((k) => pairs[splitKey(k).i][which].c.id))];
  const netName = (nets: Iterable<number>) => {
    const named = [...nets].map((n) => sch.nl.nets[n]).find((n) => n.names.length);
    return named ? ` (net ${named.names[0]})` : '';
  };
  const bbBoards = new Map(bb.doc.components.filter((c) => bb.getSym(c.symbolId).physical?.kind === 'breadboard').map((c) => [c.id, bb.getSym(c.symbolId)]));
  /** Where breadboard terminals sit: their strips (rails / columns), else "wired directly". */
  const where = (keys: string[]) => {
    const strips: string[] = [];
    const holes: TerminalRef[] = [];
    for (const k of keys) {
      for (const n of gb.nets.get(k) ?? []) {
        for (const t of bb.nl.nets[n].terminals) {
          const board = bbBoards.get(t.component);
          if (!board) continue;
          holes.push(t);
          const topo = boardTopology(board);
          const s = topo && stripOfHole(t.pin, topo);
          const name = s ? stripName(s) : null;
          if (name && !strips.includes(name)) strips.push(name);
        }
      }
    }
    return { text: strips.length ? strips.slice(0, 3).join(' + ') + (strips.length > 3 ? ' …' : '') : 'wired directly, not on the board', holes };
  };
  /** A breadboard terminal whose nets hold nothing but board holes and its own part. */
  const alone = (k: string) => {
    const own = pairs[splitKey(k).i].b.c.id;
    return [...(gb.nets.get(k) ?? [])].every((n) => bb.nl.nets[n].terminals.every((t) => t.component === own || bbBoards.has(t.component)));
  };
  const invert = (m: Map<string, string>) => {
    const out = new Map<string, string[]>();
    for (const [k, g] of m) out.set(g, [...(out.get(g) ?? []), k]);
    return out;
  };
  const aGroups = invert(ga.group);
  const bGroups = invert(gb.group);
  let connections = 0;
  for (const keys of aGroups.values()) {
    if (keys.length < 2) continue;
    connections++;
    const pieces = new Map<string, string[]>();
    for (const k of keys) {
      const h = gb.group.get(k);
      if (h !== undefined) pieces.set(h, [...(pieces.get(h) ?? []), k]);
    }
    if (pieces.size < 2) continue;
    const aNets = keys.flatMap((k) => [...(ga.nets.get(k) ?? [])]);
    const rest: string[][] = [];
    // A pin is "connected to nothing" when it is in no hole at all, or alone in its strip while the
    // rest of the connection reaches other parts; otherwise the pieces are simply not joined.
    const lone = (piece: string[]) => piece.length === 1 && alone(piece[0]);
    const anyAttached = [...pieces.values()].some((p) => !lone(p));
    for (const piece of pieces.values()) {
      if (lone(piece) && (anyAttached || !where(piece).holes.length)) {
        const k = piece[0];
        const others = keys.filter((x) => x !== k);
        const w = where([k]);
        findings.push({
          kind: 'unconnected-pin',
          severity: 'error',
          message: `On the breadboard, ${label(k, 'b')} ${w.holes.length ? `is not connected to any other part (only ${w.text})` : 'is not connected to anything'}. In the schematic it connects to ${list(others.map((x) => label(x, 'a')))}${netName(aNets)}.`,
          hint: w.holes.length ? 'Move the leg into a strip that holds the other connection, or add a jumper wire.' : 'Push the leg into the breadboard, or connect a wire to it.',
          schematic: compsOf(keys, 'a'),
          breadboard: compsOf([k], 'b'),
          pins: [...pinsOf(keys, 'a'), ...pinsOf([k], 'b')],
          holes: w.holes,
        });
      } else rest.push(piece);
    }
    if (rest.length < 2) continue;
    const inBoth = rest.flat();
    findings.push({
      kind: 'missing-connection',
      severity: 'error',
      message: `In the schematic, ${list(inBoth.map((k) => label(k, 'a')))} are connected${netName(aNets)}. On the breadboard they are not: ${rest.map((ks) => `${list(ks.map((k) => label(k, 'b')))} (${where(ks).text})`).join('; ')}.`,
      hint: 'Put them in the same strip (five holes A–E or F–J of one column, or one rail), or join the strips with a jumper wire.',
      schematic: compsOf(inBoth, 'a'),
      breadboard: compsOf(inBoth, 'b'),
      pins: [...pinsOf(inBoth, 'a'), ...pinsOf(inBoth, 'b')],
      holes: rest.flatMap((ks) => where(ks).holes),
    });
  }
  for (const keys of bGroups.values()) {
    const aOf = new Map<string, string[]>();
    const extra: string[] = [];
    for (const k of keys) {
      const g = ga.group.get(k);
      if (g === undefined) {
        if (k.includes('\u0002~')) extra.push(k);
        continue;
      }
      aOf.set(g, [...(aOf.get(g) ?? []), k]);
    }
    const w = where(keys);
    if (aOf.size >= 2) {
      const sets = [...aOf.values()];
      // A part whose own terminals are joined: shorted out.
      const shorted = [...new Set(sets.flat().map((k) => splitKey(k).i))].filter((i) => sets.filter((s) => s.some((k) => splitKey(k).i === i)).length >= 2);
      findings.push({
        kind: 'extra-connection',
        severity: 'error',
        message:
          `On the breadboard, ${w.text} joins ${list(sets.flat().map((k) => label(k, 'b')))}, but in the schematic ${
            sets.length === 2 ? `${list(sets[1].map((k) => label(k, 'a')))} ${sets[1].length > 1 ? 'are' : 'is'} not connected to ${list(sets[0].map((k) => label(k, 'a')))}` : `they are on ${sets.length} different nets`
          }.` + (shorted.length ? ` That shorts out ${list(shorted.map((i) => nameOf(pairs[i].b)))}: current goes round it.` : ''),
        hint: shorted.length
          ? 'The two legs of a part must sit in different strips, or the strip connects them together.'
          : 'Move the leg / wire to its own strip: the five holes of a column half (and each rail) are connected inside the breadboard.',
        schematic: compsOf(sets.flat(), 'a'),
        breadboard: compsOf(keys, 'b'),
        pins: [...pinsOf(sets.flat(), 'a'), ...pinsOf(keys, 'b')],
        holes: w.holes,
      });
    } else if (extra.length && aOf.size >= 1) {
      findings.push({
        kind: 'extra-connection',
        severity: 'warning',
        message: `On the breadboard, ${list(extra.map((k) => label(k, 'b')))} is connected (${w.text}), but the schematic's ${list(extra.map((k) => nameOf(pairs[splitKey(k).i].a)))} has no such terminal.`,
        hint: 'Leave the unused throw of the slide switch unconnected.',
        schematic: [],
        breadboard: compsOf(keys, 'b'),
        pins: pinsOf(extra, 'b'),
        holes: w.holes,
      });
    }
  }

  // ── Nodes and branches (simulation comparison) ──
  const nodes: NodePair[] = [];
  const groundNets = new Set(sch.nl.nets.filter((n) => n.isGround).map((n) => n.index));
  for (const keys of aGroups.values()) {
    const k = keys.find((x) => gb.group.has(x) && pinOf(x, 'a') && pinOf(x, 'b'));
    if (!k) continue;
    const nets = keys.flatMap((x) => [...(ga.nets.get(x) ?? [])]);
    nodes.push({ label: list(keys.slice(0, 3).map((x) => label(x, 'a'))) + (keys.length > 3 ? ' …' : '') + netName(nets), a: pinOf(k, 'a')!, b: pinOf(k, 'b')!, ground: nets.some((n) => groundNets.has(n)) });
  }
  if (!nodes.some((n) => n.ground)) {
    // No GND symbol: the negative terminal of the first supply is the reference.
    const sup = nodes.find((n) => {
      const l = pairs.find((p) => p.a.c.id === n.a.component);
      return l && (['mego', 'vdc', 'zoolark'].includes(l.a.model) && ['n', 'gnd'].includes(l.a.cls[n.a.pin]) || (l.a.model === 'mego-dual' && l.a.cls[n.a.pin] === 'g'));
    });
    if (sup) sup.ground = true;
  }
  nodes.sort((x, y) => Number(y.ground) - Number(x.ground) || naturalCompare(x.label, y.label));
  const branches: BranchPair[] = pairs
    .filter((l) => l.a.model === l.b.model && BRANCH[l.a.model])
    .map((l) => ({ label: nameOf(l.a) === nameOf(l.b) ? nameOf(l.a) : `${nameOf(l.a)} / ${nameOf(l.b)}`, a: l.a.c.id, b: l.b.c.id, flip: !!l.cand[l.pick].map[BRANCH[l.a.model][0]] }));

  // ── Status ──
  const order: Record<Finding['severity'], number> = { error: 0, warning: 1, info: 2 };
  const seenFinding = new Set<string>();
  const distinct = findings.filter((f) => {
    const k = `${f.kind}\u0001${f.message}`;
    if (seenFinding.has(k)) return false;
    seenFinding.add(k);
    return true;
  });
  findings.length = 0;
  findings.push(...distinct);
  findings.sort((x, y) => order[x.severity] - order[y.severity]);
  const status: Record<string, PartStatus> = {};
  for (const l of pairs) status[l.a.c.id] = status[l.b.c.id] = 'ok';
  for (const f of findings) {
    if (f.severity === 'info') continue;
    const s: PartStatus = f.kind === 'missing-part' ? 'missing' : f.kind === 'extra-part' ? 'extra' : 'problem';
    for (const id of [...f.schematic, ...f.breadboard]) status[id] = s === 'problem' || !status[id] ? s : status[id];
  }
  return {
    ok: !findings.some((f) => f.severity !== 'info'),
    pairs: pairs.map((l) => ({ a: l.a.c.id, b: l.b.c.id, aRef: nameOf(l.a), bRef: nameOf(l.b), how: how.get(l)!, map: l.cand[l.pick].map, note: l.cand[l.pick].note, ...(l.b.unit ? { bUnit: l.b.unit } : {}) })),
    matched: pairs.map((l) => nameOf(l.a)),
    connections,
    findings,
    nodes,
    branches,
    status,
  };
}

function list(all: string[]): string {
  // A pin shared by two amplifiers of one package (LM358 supply) is named once.
  const xs = [...new Set(all)];
  return xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

// ───────────── Views ─────────────

/** Views of a document from its geometric connectivity (names never merge the two views). */
export const viewsOf = (doc: SchematicDoc, getSym: GetSym): Views => splitViews(doc, getSym, extractNetlist(doc, getSym, { names: false }));

/** Components a region may hold (parts with pins; never boards or power symbols). */
const comparable = (doc: SchematicDoc, getSym: GetSym, ids: Iterable<string>) => {
  const want = new Set(ids);
  return new Set(
    doc.components
      .filter((c) => {
        const s = getSym(c.symbolId);
        return want.has(c.id) && !s.isPower && s.pins.length > 0;
      })
      .map((c) => c.id),
  );
};

export interface Regions {
  /** Component ids of the reference (schematic) region; absent = automatic. */
  reference?: string[];
  /** Component ids of the target (build) region; absent = automatic. */
  target?: string[];
}

/**
 * Both views of one document. Automatic: its schematic part against its breadboard build. With a
 * region, that region against the given other region, or against every other part when only one
 * is chosen (so two schematics, or two builds, can be compared too).
 */
export function compareDocument(doc: SchematicDoc, getSym: GetSym, nl: Netlist, opts: MatchOptions & Regions = {}): Comparison & { views: Views; schematicIds: Set<string>; targetIds: Set<string> } {
  const views = viewsOf(doc, getSym);
  let a = views.schematic;
  let b = new Set([...views.breadboard].filter((id) => !views.boards.has(id)));
  if (opts.reference || opts.target) {
    const all = comparable(doc, getSym, doc.components.map((c) => c.id));
    a = opts.reference ? comparable(doc, getSym, opts.reference) : new Set([...all].filter((id) => !opts.target!.includes(id)));
    b = opts.target ? comparable(doc, getSym, opts.target) : new Set([...all].filter((id) => !opts.reference!.includes(id)));
    // A part can only be in one of them.
    for (const id of a) b.delete(id);
  }
  return { ...compareViews({ doc, getSym, nl, ids: a }, { doc, getSym, nl, ids: b }, opts), views, schematicIds: a, targetIds: b };
}

/**
 * A reference file against the current document: the reference's schematic view (its whole
 * circuit when it has no breadboard) against the current document's breadboard build (or a chosen
 * target region).
 */
export function compareWithReference(
  ref: { doc: SchematicDoc; getSym: GetSym; nl: Netlist },
  cur: { doc: SchematicDoc; getSym: GetSym; nl: Netlist },
  opts: MatchOptions & { target?: string[] } = {},
): Comparison & { current: 'schematic' | 'breadboard'; targetIds: Set<string>; referenceIds: Set<string>; referenceSide: 'a' | 'b' } {
  const rv = viewsOf(ref.doc, ref.getSym);
  const refIds = rv.schematic.size ? rv.schematic : new Set([...rv.breadboard].filter((id) => !rv.boards.has(id)));
  if (opts.target) {
    const ids = comparable(cur.doc, cur.getSym, opts.target);
    return { ...compareViews({ ...ref, ids: refIds }, { ...cur, ids }, opts), current: 'breadboard', targetIds: ids, referenceIds: refIds, referenceSide: 'a' };
  }
  const cv = viewsOf(cur.doc, cur.getSym);
  const built = new Set([...cv.breadboard].filter((id) => !cv.boards.has(id)));
  if (cv.boards.size || !rv.boards.size) {
    // Nothing built yet: the current drawing's schematic is what is compared.
    const ids = built.size ? built : cv.schematic;
    return { ...compareViews({ ...ref, ids: refIds }, { ...cur, ids }, opts), current: built.size ? 'breadboard' : 'schematic', targetIds: ids, referenceIds: refIds, referenceSide: 'a' };
  }
  // The reference is the build and the current drawing the schematic (current = schematic side, a).
  const ids = new Set([...rv.breadboard].filter((id) => !rv.boards.has(id)));
  return { ...compareViews({ ...cur, ids: cv.schematic }, { ...ref, ids }, opts), current: 'schematic', targetIds: cv.schematic, referenceIds: ids, referenceSide: 'b' };
}
