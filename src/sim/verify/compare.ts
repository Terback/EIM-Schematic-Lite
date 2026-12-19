// Schematic ↔ breadboard comparison (V2 Milestone 7, design §15.3 "Verification"). Pure.
//
// Parts are matched by reference designator. Each pin is reduced to the part's MODEL terminal
// (resistor p / n, LED a / k, BJT c / b / e, 555 vcc … dis, instrument terminals), so a schematic
// symbol and its breadboard part compare although their pin ids differ. Terminals that are joined
// inside the part count as one (MEGO's two + and two − terminals, Zoolark's common grounds, the
// tactile button's leg pairs). The connections of the two views are then compared as partitions
// of those terminals:
//  - terminals together in the schematic but apart on the breadboard: a missing connection;
//  - terminals together on the breadboard but apart in the schematic: an extra connection (short);
//  - a part only in one view, a different value or setting, a different kind of part.
// Two-terminal parts without polarity may sit either way round; a polarised part (LED, diode,
// electrolytic capacitor) that matches only when turned round is reported as reversed. A slide
// switch may stand for an SPST switch (its common and one throw). Nothing is guessed: a part whose
// terminals cannot be mapped is reported and left out of the connection check.

import type { ComponentInstance, SchematicDoc, SymbolDef } from '../../types';
import type { GetSym } from '../../editor/tools/docOps';
import type { Netlist, TerminalRef } from '../netlist/types';
import { naturalCompare, terminalKey, terminalLabel } from '../netlist/identity';
import { simBindingOf } from '../models/compile';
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

export type FindingKind =
  | 'missing-connection'
  | 'extra-connection'
  | 'missing-part'
  | 'extra-part'
  | 'value'
  | 'setting'
  | 'type'
  | 'reversed'
  | 'duplicate-ref'
  | 'unnamed'
  | 'not-compared';

export interface Finding {
  kind: FindingKind;
  severity: 'error' | 'warning' | 'info';
  message: string;
  hint?: string;
  /** Components to show in each view. */
  schematic: string[];
  breadboard: string[];
  /** Board holes involved (board component id + hole id), to highlight on the breadboard. */
  holes?: TerminalRef[];
}

export interface Comparison {
  /** No error or warning: the breadboard is wired as the schematic. */
  ok: boolean;
  /** References compared (present in both views). */
  matched: string[];
  /** Connections (nets of two or more compared terminals) in the schematic. */
  connections: number;
  findings: Finding[];
}

// ───────────── Terminal classes ─────────────

/** Terminals joined inside a part (idealized instrument models: official documentation). */
const MODEL_TIES: Record<string, Record<string, string>> = {
  mego: { p2: 'p', n2: 'n' },
  zoolark: { gdc: 'gnd', g1: 'gnd', g2: 'gnd' },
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
};

interface Part {
  c: ComponentInstance;
  sym: SymbolDef;
  ref: string;
  /** Model id, or `sym:<id>` for a part without a model (compared by pin id when both views use it). */
  model: string;
  /** Pin id → class (model terminal after internal ties). */
  cls: Record<string, string>;
}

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
  return { c, sym, ref: c.ref.trim(), model: binding?.model ?? `sym:${sym.id.replace(/--earlier(-\d+)?$/, '')}`, cls };
}

/** Class maps the breadboard part may use (canonical class per its own class), best first. */
interface Candidate {
  map: Record<string, string>;
  note?: 'reversed-polar' | 'reversed-pot';
}

function candidates(a: Part, b: Part): Candidate[] | null {
  const id: Candidate = { map: {} };
  const swap = ([x, y]: [string, string], note?: Candidate['note']): Candidate => ({ map: { [x]: y, [y]: x }, note });
  if (a.model === b.model || (['spdt', 'slide'].includes(a.model) && ['spdt', 'slide'].includes(b.model))) {
    const sym = SYMMETRIC[a.model];
    if (sym && !(a.model === 'capacitor' && (polarCap(a.sym) || polarCap(b.sym)))) return [id, swap(sym, a.model === 'potentiometer' ? 'reversed-pot' : undefined)];
    const pol = POLAR[a.model];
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

// ───────────── Comparison ─────────────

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

/** Settings that change an instrument's behaviour (document data), as text. */
function settingsText(c: ComponentInstance, sym: SymbolDef): string | null {
  const type = instrumentType(sym);
  if (!type) return null;
  const k = componentConfig(c, sym);
  if (type === 'mego') return `${k.outputVoltage} V`;
  if (type === 'vego') return k.measurementMode;
  if (type === 'zoolark') return `${k.instrumentMode === 'oscilloscope' ? 'oscilloscope' : 'function generator'}, ${k.waveform} ${k.amplitude} Vpk ${k.frequency} ${k.frequencyUnit}, offset ${k.dcOffset} V`;
  return null;
}

function partsOf(side: Side, findings: Finding[], view: 'schematic' | 'breadboard'): Map<string, Part> {
  const byRef = new Map<string, Part[]>();
  const unnamed: string[] = [];
  for (const c of side.doc.components) {
    if (!side.ids.has(c.id)) continue;
    const sym = side.getSym(c.symbolId);
    if (sym.isPower || !sym.pins.length || sym.physical?.kind === 'breadboard') continue;
    const p = partOf(c, sym);
    if (!p.ref || p.ref.includes('?')) {
      unnamed.push(c.id);
      continue;
    }
    byRef.set(p.ref, [...(byRef.get(p.ref) ?? []), p]);
  }
  const out = new Map<string, Part>();
  for (const [ref, list] of byRef) {
    if (list.length > 1) {
      findings.push({
        kind: 'duplicate-ref',
        severity: 'warning',
        message: `${list.length} parts are called ${ref} in the ${view}: they cannot be compared.`,
        hint: 'Give each part its own reference (E to edit).',
        schematic: view === 'schematic' ? list.map((p) => p.c.id) : [],
        breadboard: view === 'breadboard' ? list.map((p) => p.c.id) : [],
      });
    } else out.set(ref, list[0]);
  }
  if (unnamed.length) {
    findings.push({
      kind: 'unnamed',
      severity: 'warning',
      message: `${unnamed.length} part${unnamed.length > 1 ? 's' : ''} in the ${view} ${unnamed.length > 1 ? 'have' : 'has'} no reference (like R1), so ${unnamed.length > 1 ? 'they are' : 'it is'} not compared.`,
      hint: 'Annotate the parts (give each a reference) so both views can be matched.',
      schematic: view === 'schematic' ? unnamed : [],
      breadboard: view === 'breadboard' ? unnamed : [],
    });
  }
  return out;
}

/** Compare a schematic view with a breadboard view (of one document, or of two). */
export function compareViews(sch: Side, bb: Side): Comparison {
  const findings: Finding[] = [];
  const A = partsOf(sch, findings, 'schematic');
  const B = partsOf(bb, findings, 'breadboard');

  // Parts in one view only.
  for (const [ref, a] of A) {
    if (!B.has(ref)) findings.push({ kind: 'missing-part', severity: 'error', message: `${ref} (${a.sym.name}) is in the schematic but not on the breadboard.`, hint: `Place ${ref} on the breadboard and give it the reference ${ref}.`, schematic: [a.c.id], breadboard: [] });
  }
  for (const [ref, b] of B) {
    if (!A.has(ref)) findings.push({ kind: 'extra-part', severity: 'warning', message: `${ref} (${b.sym.name}) is on the breadboard but not in the schematic.`, hint: 'Check its reference, or add it to the schematic.', schematic: [], breadboard: [b.c.id] });
  }

  // Matched parts: kind, value, settings, possible terminal maps.
  const matched: string[] = [];
  const cands = new Map<string, Candidate[]>();
  for (const [ref, a] of [...A].sort((x, y) => naturalCompare(x[0], y[0]))) {
    const b = B.get(ref);
    if (!b) continue;
    const list = candidates(a, b) ?? (a.model.startsWith('sym:') && a.model === b.model ? [{ map: {} }] : null);
    if (!list) {
      findings.push({
        kind: 'type',
        severity: 'error',
        message: `${ref} is a ${a.sym.name} in the schematic but a ${b.sym.name} on the breadboard.`,
        hint: 'Use the same kind of part in both views. Its connections are not compared.',
        schematic: [a.c.id],
        breadboard: [b.c.id],
      });
      continue;
    }
    matched.push(ref);
    cands.set(ref, list);
    const av = a.c.value.trim();
    const bv = b.c.value.trim();
    if (av && bv && a.model === b.model && !instrumentType(a.sym) && !sameValue(a.model, av, bv)) {
      findings.push({ kind: 'value', severity: 'warning', message: `${ref} is ${av} in the schematic but ${bv} on the breadboard.`, schematic: [a.c.id], breadboard: [b.c.id] });
    }
    const as = settingsText(a.c, a.sym);
    const bs = settingsText(b.c, b.sym);
    if (as !== null && bs !== null && as !== bs) {
      findings.push({ kind: 'setting', severity: 'warning', message: `${ref} is set to ${as} in the schematic but ${bs} on the breadboard.`, schematic: [a.c.id], breadboard: [b.c.id] });
    }
  }

  // Partitions of the compared terminals.
  const keyOf = (ref: string, cls: string) => `${ref}.${cls}`;
  const groupsOf = (side: Side, parts: Map<string, Part>, map: (ref: string, cls: string) => string | null) => {
    const uf = new UnionFind();
    const all = new Set<string>();
    const byNet = new Map<number, string>();
    const nets = new Map<string, Set<number>>();
    for (const ref of matched) {
      const p = parts.get(ref)!;
      for (const pin of p.sym.pins) {
        const cls = map(ref, p.cls[pin.id]);
        if (!cls) continue;
        const k = keyOf(ref, cls);
        uf.add(k);
        all.add(k);
        const net = side.nl.netOfTerminal.get(terminalKey({ component: p.c.id, pin: pin.id }));
        if (net === undefined) continue;
        if (!nets.has(k)) nets.set(k, new Set());
        nets.get(k)!.add(net);
        const first = byNet.get(net);
        if (first) uf.union(first, k);
        else byNet.set(net, k);
      }
    }
    const group = new Map<string, string>();
    for (const k of nets.keys()) group.set(k, uf.find(k));
    for (const k of all) if (!group.has(k)) group.set(k, uf.find(k));
    return { group, nets };
  };
  const choice = new Map<string, Candidate>();
  for (const ref of matched) choice.set(ref, cands.get(ref)![0]);
  const bMap = (ref: string, cls: string) => {
    const m = choice.get(ref)?.map[cls];
    return m === '~unused' ? `~${cls}` : (m ?? cls);
  };
  const ga = groupsOf(sch, A, (_r, cls) => cls);
  const mismatch = () => {
    const gb = groupsOf(bb, B, bMap);
    let n = 0;
    const pairs = new Set<string>();
    for (const [k, g] of ga.group) {
      const h = gb.group.get(k);
      if (h !== undefined) pairs.add(`${g}\u0001${h}`);
    }
    const aCount = new Map<string, number>();
    const bCount = new Map<string, number>();
    for (const p of pairs) {
      const [g, h] = p.split('\u0001');
      aCount.set(g, (aCount.get(g) ?? 0) + 1);
      bCount.set(h, (bCount.get(h) ?? 0) + 1);
    }
    for (const v of aCount.values()) n += v - 1;
    for (const v of bCount.values()) n += v - 1;
    return n;
  };
  // Choose each part's orientation / mapping (greedy, a few passes; parts are few).
  let best = mismatch();
  for (let pass = 0; pass < 4 && best > 0; pass++) {
    let improved = false;
    for (const ref of matched) {
      const list = cands.get(ref)!;
      if (list.length < 2) continue;
      const keep = choice.get(ref)!;
      for (const c of list) {
        if (c === keep) continue;
        choice.set(ref, c);
        const m = mismatch();
        if (m < best) {
          best = m;
          improved = true;
          break;
        }
        choice.set(ref, keep);
      }
    }
    if (!improved) break;
  }
  for (const ref of matched) {
    const c = choice.get(ref)!;
    const a = A.get(ref)!;
    const b = B.get(ref)!;
    if (c.note === 'reversed-polar') {
      const [x, y] = POLAR[a.model];
      const names = TERM_NAMES[a.model] ?? {};
      findings.push({
        kind: 'reversed',
        severity: 'error',
        message: `${ref} is the wrong way round on the breadboard: its ${names[x] ?? x} and ${names[y] ?? y} are swapped.`,
        hint: a.model === 'capacitor' ? 'Turn the capacitor round: + to the higher voltage.' : 'Turn it round (the cathode is the side with the bar / the shorter leg).',
        schematic: [a.c.id],
        breadboard: [b.c.id],
      });
    } else if (c.note === 'reversed-pot') {
      findings.push({ kind: 'reversed', severity: 'info', message: `${ref}'s two ends are swapped on the breadboard: it works, but the knob turns the other way than in the schematic.`, schematic: [a.c.id], breadboard: [b.c.id] });
    }
  }

  // Report the differences.
  const gb = groupsOf(bb, B, bMap);
  const label = (parts: Map<string, Part>, k: string, viaMap: boolean) => {
    const dot = k.indexOf('.');
    const ref = k.slice(0, dot);
    const cls = k.slice(dot + 1);
    const p = parts.get(ref);
    if (!p) return k;
    // The pin of this class in this view (on the breadboard through the chosen mapping).
    const pin = p.sym.pins.find((x) => (viaMap ? bMap(ref, p.cls[x.id]) : p.cls[x.id]) === cls);
    const term = TERM_NAMES[p.model]?.[cls.replace(/^~/, '')];
    if (!pin) return `${ref} ${cls}`;
    const base = terminalLabel(p.c, p.sym, pin.id);
    return term && !base.includes('(') ? `${base} (${term})` : base;
  };
  const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
  const compsOf = (parts: Map<string, Part>, keys: string[]) => [...new Set(keys.map((k) => parts.get(k.slice(0, k.indexOf('.')))?.c.id).filter((x): x is string => !!x))];
  const netName = (side: Side, nets: Set<number> | undefined) => {
    const named = [...(nets ?? [])].map((n) => side.nl.nets[n]).find((n) => n.names.length);
    return named ? ` (net ${named.names[0]})` : '';
  };
  const boardsIn = (side: Side) => new Map(side.doc.components.filter((c) => side.getSym(c.symbolId).physical?.kind === 'breadboard').map((c) => [c.id, side.getSym(c.symbolId)]));
  const bbBoards = boardsIn(bb);

  /** Where a breadboard group sits: its strips (rails / columns), else "wired directly". */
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
  const invert = (m: Map<string, string>) => {
    const out = new Map<string, string[]>();
    for (const [k, g] of m) out.set(g, [...(out.get(g) ?? []), k]);
    return out;
  };
  const aGroups = invert(ga.group);
  const bGroups = invert(gb.group);
  let connections = 0;
  for (const keys of aGroups.values()) {
    const inBoth = keys.filter((k) => gb.group.has(k));
    if (keys.length >= 2) connections++;
    const parts = new Map<string, string[]>();
    for (const k of inBoth) {
      const h = gb.group.get(k)!;
      parts.set(h, [...(parts.get(h) ?? []), k]);
    }
    if (parts.size < 2) continue;
    const pieces = [...parts.values()].map((ks) => `${list(ks.map((k) => label(B, k, true)))} (${where(ks).text})`);
    findings.push({
      kind: 'missing-connection',
      severity: 'error',
      message: `In the schematic, ${list(inBoth.map((k) => label(A, k, false)))} are connected${netName(sch, new Set(inBoth.flatMap((k) => [...(ga.nets.get(k) ?? [])])))}. On the breadboard they are not: ${pieces.join('; ')}.`,
      hint: 'Put them in the same strip (five holes A–E or F–J of one column, or one rail), or join the strips with a jumper wire.',
      schematic: compsOf(A, inBoth),
      breadboard: compsOf(B, inBoth),
      holes: [...parts.values()].flatMap((ks) => where(ks).holes),
    });
  }
  for (const keys of bGroups.values()) {
    const aOf = new Map<string, string[]>();
    const extra: string[] = [];
    for (const k of keys) {
      const g = ga.group.get(k);
      if (g === undefined) {
        if (k.includes('.~')) extra.push(k);
        continue;
      }
      aOf.set(g, [...(aOf.get(g) ?? []), k]);
    }
    const w = where(keys);
    if (aOf.size >= 2) {
      const sets = [...aOf.values()];
      findings.push({
        kind: 'extra-connection',
        severity: 'error',
        message: `On the breadboard, ${w.text} joins ${list(sets.flat().map((k) => label(B, k, true)))}, but in the schematic ${sets.length === 2 ? `${list(sets[1].map((k) => label(A, k, false)))} ${sets[1].length > 1 ? 'are' : 'is'} not connected to ${list(sets[0].map((k) => label(A, k, false)))}` : `they are on ${sets.length} different nets`}.`,
        hint: 'Move the leg / wire to its own strip: the five holes of a column half (and each rail) are connected inside the breadboard.',
        schematic: compsOf(A, sets.flat()),
        breadboard: compsOf(B, keys),
        holes: w.holes,
      });
    } else if (extra.length && aOf.size >= 1) {
      findings.push({
        kind: 'extra-connection',
        severity: 'warning',
        message: `On the breadboard, ${list(extra.map((k) => label(B, k, true)))} is connected (${w.text}), but the schematic's ${extra.map((k) => k.slice(0, k.indexOf('.'))).join(', ')} has no such terminal.`,
        hint: 'Leave the unused throw of the slide switch unconnected.',
        schematic: [],
        breadboard: compsOf(B, keys),
        holes: w.holes,
      });
    }
  }

  const order: Record<Finding['severity'], number> = { error: 0, warning: 1, info: 2 };
  findings.sort((x, y) => order[x.severity] - order[y.severity]);
  return { ok: !findings.some((f) => f.severity !== 'info'), matched, connections, findings };
}

/** Both views of one document: its schematic part against its breadboard build. */
/** Views of a document from its geometric connectivity (names never merge the two views). */
export const viewsOf = (doc: SchematicDoc, getSym: GetSym): Views => splitViews(doc, getSym, extractNetlist(doc, getSym, { names: false }));

export function compareDocument(doc: SchematicDoc, getSym: GetSym, nl: Netlist): Comparison & { views: Views } {
  const views = viewsOf(doc, getSym);
  return { ...compareViews({ doc, getSym, nl, ids: views.schematic }, { doc, getSym, nl, ids: views.breadboard }), views };
}

/**
 * A reference file against the current document: the reference's schematic view (its whole
 * circuit when it has no breadboard) against the current document's breadboard build.
 */
export function compareWithReference(
  ref: { doc: SchematicDoc; getSym: GetSym; nl: Netlist },
  cur: { doc: SchematicDoc; getSym: GetSym; nl: Netlist },
): Comparison & { current: 'schematic' | 'breadboard' } {
  const rv = viewsOf(ref.doc, ref.getSym);
  const cv = viewsOf(cur.doc, cur.getSym);
  // The current document's breadboard; if it has none, the reference is the breadboard.
  if (cv.boards.size || !rv.boards.size) {
    const built = cv.breadboard.size > cv.boards.size;
    const r = compareViews({ ...ref, ids: rv.schematic.size ? rv.schematic : rv.breadboard }, { ...cur, ids: built ? cv.breadboard : cv.schematic });
    // Nothing built yet: the current drawing's schematic is what was compared.
    return { ...r, current: built ? 'breadboard' : 'schematic' };
  }
  return { ...compareViews({ ...cur, ids: cv.schematic }, { ...ref, ids: rv.breadboard }), current: 'schematic' };
}

