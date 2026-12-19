// Connectivity diagnostics (V2 Milestone 1): plain-language checks on the extracted nets.
// Pure. Messages are written for students; each diagnostic names what to highlight.

import type { Point, SchematicDoc, SymbolDef } from '../../types';
import type { GetSym } from '../../editor/tools/docOps';
import type { WireIndex } from '../../editor/geometry/junctions';
import { isFlexible } from '../../editor/geometry/jumperPath';
import { distToSegment, pointKey } from '../../editor/geometry/snap';
import { isBreadboard } from '../../library/breadboard';
import { isMissingSymbol } from '../../library/registry';
import { noConnectsOf } from '../../editor/tools/noConnect';
import type { PointEntry, TermInfo } from './extract';
import { naturalCompare, partName, terminalKey, terminalLabel } from './identity';
import type { Diagnostic, Netlist, Severity } from './types';
import type { Views } from './views';

/** A wire end or pin closer than this (world units) to another contact, without touching it. */
export const NEAR_MISS = 3;
const TOUCH = 0.01;
/** Parts with more pins than this get one summary instead of a line per unconnected pin. */
const PIN_LIST_LIMIT = 8;

export interface DiagnosticInput {
  doc: SchematicDoc;
  getSym: GetSym;
  netlist: Netlist;
  points: Map<string, PointEntry>;
  terms: TermInfo[];
  wireIndex: WireIndex;
  /** Schematic / breadboard views of the document (geometric connectivity), computed on demand. */
  views?: () => Views;
}

const ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

export function collectDiagnostics(input: DiagnosticInput): Diagnostic[] {
  const { doc, getSym, netlist, points, terms } = input;
  const out: Diagnostic[] = [];
  const netOf = (t: TermInfo) => netlist.nets[netlist.netOfTerminal.get(t.key)!];
  const label = (t: TermInfo) => terminalLabel(t.c, t.sym, t.ref.pin);
  const symCache = new Map<string, SymbolDef>();
  const symOf = (id: string) => {
    let s = symCache.get(id);
    if (!s) symCache.set(id, (s = getSym(id)));
    return s;
  };

  // ── Symbols that cannot be resolved: their pins (and connections) are unknown ──
  for (const c of doc.components) {
    const sym = symOf(c.symbolId);
    if (isMissingSymbol(sym)) {
      out.push({
        code: 'unresolved-symbol',
        severity: 'warning',
        message: `${c.ref || 'A part'} uses a symbol that isn't available ("${c.symbolId}"), so its connections are unknown.`,
        hint: 'Open the project with the library that contains this symbol, or replace the part.',
        at: { components: [c.id] },
      });
    }
  }

  // ── Duplicate pin ids inside a symbol (pin identity must be unique) ──
  const seenSym = new Set<string>();
  for (const c of doc.components) {
    const sym = symOf(c.symbolId);
    if (seenSym.has(sym.id)) continue;
    seenSym.add(sym.id);
    const ids = sym.pins.map((p) => p.id);
    const dup = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
    if (dup.length) {
      out.push({
        code: 'duplicate-pin-id',
        severity: 'warning',
        message: `Symbol "${sym.name}" has more than one pin with the id ${dup.map((d) => `"${d}"`).join(', ')}; those pins can't be told apart.`,
        hint: 'Give every pin of the symbol its own id (IC / module generator or the symbol file).',
        at: { components: doc.components.filter((x) => x.symbolId === c.symbolId).map((x) => x.id) },
      });
    }
  }

  // ── Duplicate references ──
  const byRef = new Map<string, string[]>();
  for (const c of doc.components) {
    const sym = symOf(c.symbolId);
    const ref = c.ref.trim();
    if (!ref || ref.includes('?') || sym.isPower) continue;
    byRef.set(ref, [...(byRef.get(ref) ?? []), c.id]);
  }
  // M7: the same part may appear once in the schematic and once on the breadboard (two views of
  // one circuit, compared by reference): that is not a duplicate.
  const views = [...byRef.values()].some((ids) => ids.length === 2) ? (input.views?.() ?? null) : null;
  const oneEach = (ids: string[]) => ids.length === 2 && !!views && views.schematic.has(ids[0]) !== views.schematic.has(ids[1]) && ids.every((id) => views.schematic.has(id) || views.breadboard.has(id));
  for (const [ref, ids] of [...byRef].sort((a, b) => naturalCompare(a[0], b[0]))) {
    if (ids.length > 1 && !oneEach(ids)) {
      out.push({
        code: 'duplicate-ref',
        severity: 'warning',
        message: `${ids.length} parts are called ${ref}. Readings and connection reports will be hard to match to the right part.`,
        hint: 'Give each part its own reference (E to edit).',
        at: { components: ids },
      });
    }
  }

  // ── Pins lying inside a wire without a wire end there (R5) ──
  for (const e of points.values()) {
    if (e.ends.length || e.junctions.length || e.labels.length) continue;
    const pins = e.terms.filter((t) => !t.hole);
    if (!pins.length) continue;
    const through = input.wireIndex.through(e.p);
    if (!through.length) continue;
    for (const t of pins) {
      out.push({
        code: 'pin-on-wire-interior',
        severity: 'warning',
        message: `${label(t)} touches the middle of a wire but is not connected to it.`,
        hint: 'End the wire on the pin, or press J on the pin to add a junction.',
        at: { terminals: [t.ref], wires: through.map((w) => w.id), points: [e.p] },
      });
    }
  }

  // ── Near misses: a wire end almost (but not quite) touching a pin, hole, wire end or wire ──
  const near = nearMisses(input);
  out.push(...near);

  // ── Wires that reach no part: one item per group, marked at its open ends ──
  const open = netlist.openEnds;
  const floating = new Set<number>();
  for (const n of netlist.nets) {
    if (!n.wires.length || n.terminals.length || n.names.length) continue;
    floating.add(n.index);
    const ends = open.filter((e) => netlist.netOfWire.get(e.wire) === n.index).map((e) => e.p);
    out.push({
      code: 'floating-wires',
      severity: 'warning',
      message: n.wires.length === 1 ? "This wire doesn't connect to any part." : `These ${n.wires.length} wires don't connect to any part.`,
      hint: 'Drag a wire end onto a pin, or delete the extra wire.',
      at: { net: n.index, wires: n.wires, points: ends },
    });
  }

  // ── Open wire ends on nets that do reach a part (the editor's open-end markers) ──
  const nearEnds = new Set(near.flatMap((d) => (d.at.points?.length ? [pointKey(d.at.points[0])] : [])));
  for (const e of open) {
    if (floating.has(netlist.netOfWire.get(e.wire)!) || nearEnds.has(pointKey(e.p))) continue;
    out.push({
      code: 'open-wire-end',
      severity: 'warning',
      message: 'This wire end is not connected to anything.',
      hint: 'Drag the end onto a pin or another wire, or delete the extra wire.',
      at: { wires: [e.wire], points: [e.p] },
    });
  }

  // ── Labels ──
  for (const t of doc.texts) {
    if (t.kind !== 'label') continue;
    const e = points.get(pointKey(t));
    const touches = !!e && (e.ends.length > 0 || e.terms.length > 0 || e.junctions.length > 0 || input.wireIndex.through(t).length > 0);
    if (!touches) {
      out.push({
        code: 'label-alone',
        severity: 'warning',
        message: `Label "${t.text.trim() || '(empty)'}" isn't attached to a wire or pin, so it connects nothing here.`,
        hint: "Move the label so its anchor sits on a wire or a pin.",
        at: { texts: [t.id], points: [{ x: t.x, y: t.y }] },
      });
    }
  }
  const spellings = new Map<string, Set<string>>();
  const addName = (n: string) => {
    const k = n.toLowerCase();
    spellings.set(k, (spellings.get(k) ?? new Set()).add(n));
  };
  for (const n of netlist.nets) n.names.forEach(addName);
  for (const set of spellings.values()) {
    if (set.size < 2) continue;
    const names = [...set].sort(naturalCompare);
    const nets = netlist.nets.filter((n) => n.names.some((x) => set.has(x)));
    out.push({
      code: 'label-case',
      severity: 'warning',
      message: `${names.join(' and ')} are different nets: names must match exactly, including capital letters.`,
      hint: 'Use one spelling for all of them if they should be connected.',
      at: { texts: nets.flatMap((n) => n.labels), wires: nets.flatMap((n) => n.wires) },
    });
  }
  for (const n of netlist.nets) {
    if (n.names.length < 2) continue;
    out.push({
      code: 'multi-name-net',
      severity: 'warning',
      message: `One net has ${n.names.length} names: ${n.names.join(', ')}. They are all connected together.`,
      hint: 'If they should be separate, remove the wire or contact that joins them.',
      at: { net: n.index, texts: n.labels, wires: n.wires },
    });
  }

  // ── Pin-to-pin contact without a wire (R6): valid, reported so it is never a surprise ──
  for (const e of points.values()) {
    const pins = e.terms.filter((t) => !t.hole);
    if (e.ends.length || pins.length < 2 || e.terms.some((t) => t.hole)) continue;
    const parts = new Set(pins.map((t) => t.c.id));
    if (parts.size < 2) continue;
    out.push({
      code: 'pin-pin-contact',
      severity: 'info',
      message: `${pins.map(label).join(' and ')} touch directly, so they are connected (no wire needed).`,
      at: { terminals: pins.map((t) => t.ref), points: [e.p] },
    });
  }

  // ── Unconnected pins and parts ──
  const nc = new Set(noConnectsOf(doc).map((m) => terminalKey({ component: m.component, pin: m.pin })));
  const byComp = new Map<string, TermInfo[]>();
  for (const t of terms) byComp.set(t.c.id, [...(byComp.get(t.c.id) ?? []), t]);
  for (const c of doc.components) {
    const ts = byComp.get(c.id);
    if (!ts?.length) continue;
    const sym = ts[0].sym;
    if (isBreadboard(sym)) continue;
    const connected = (t: TermInfo) => {
      const n = netOf(t);
      return n.terminals.length > 1 || n.names.length > 0;
    };
    // No Connect markers on pins that are connected anyway.
    for (const t of ts) {
      if (nc.has(t.key) && netOf(t).terminals.length > 1) {
        out.push({
          code: 'nc-pin-connected',
          severity: 'warning',
          message: `${label(t)} is marked No Connect but is connected.`,
          hint: 'Remove the No Connect marker (X on the pin) or the connection.',
          at: { terminals: [t.ref], points: [t.p] },
        });
      }
    }
    const open = ts.filter((t) => !nc.has(t.key) && !connected(t));
    if (!open.length) continue;
    const name = partName(c, sym);
    if (sym.isPower) {
      out.push({
        code: 'unconnected-pin',
        severity: 'warning',
        message: `The ${powerNameOf(c.value, sym)} symbol isn't connected to anything.`,
        hint: 'Draw a wire from the symbol to the circuit.',
        at: { components: [c.id], points: [ts[0].p] },
      });
      continue;
    }
    const counted = ts.filter((t) => !nc.has(t.key));
    if (open.length === counted.length) {
      out.push({
        code: 'unconnected-part',
        severity: 'info',
        message: `${name} isn't connected to anything.`,
        at: { components: [c.id] },
      });
      continue;
    }
    // Instruments, boards and modules have many optional contacts: unused ones are normal.
    if (sym.instrument) continue;
    if (ts.length > PIN_LIST_LIMIT) {
      out.push({
        code: 'unconnected-pin',
        severity: 'info',
        message: `${name}: ${open.length} of ${ts.length} pins are not connected.`,
        hint: 'Mark pins you leave unused on purpose with No Connect (X on the pin).',
        at: { components: [c.id], terminals: open.map((t) => t.ref), points: open.map((t) => t.p) },
      });
      continue;
    }
    for (const t of open) {
      const wired = netOf(t).wires.length > 0;
      out.push({
        code: 'unconnected-pin',
        severity: 'warning',
        message: wired ? `${label(t)} only connects to a wire that leads nowhere.` : `${label(t)} is not connected.`,
        hint: wired ? 'Finish the wire on another pin or wire.' : 'Draw a wire to it, or mark it No Connect (X on the pin) if it is unused on purpose.',
        at: { terminals: [t.ref], points: [t.p] },
      });
    }
  }

  return out
    .map((d, i) => ({ d, i }))
    .sort((a, b) => ORDER[a.d.severity] - ORDER[b.d.severity] || a.i - b.i)
    .map((x) => x.d);
}

const powerNameOf = (value: string, sym: SymbolDef) => (value.trim() || sym.defaultValue).trim();

/**
 * Wire ends that touch nothing: exactly the editor's open-end markers (`danglingEnds`): one wire
 * end, no wire passing through, no pin, hole, junction or net label there.
 */
export function openWireEnds(input: Pick<DiagnosticInput, 'points' | 'wireIndex'>): { p: Point; wire: string }[] {
  const out: { p: Point; wire: string }[] = [];
  for (const e of input.points.values()) {
    if (e.ends.length !== 1 || e.terms.length || e.labels.length || e.junctions.length) continue;
    if (input.wireIndex.through(e.p).length) continue;
    out.push({ p: e.p, wire: e.ends[0].id });
  }
  return out;
}

/** Grid hash of contact points for near-miss checks. */
function nearMisses(input: DiagnosticInput): Diagnostic[] {
  const { doc, netlist, points } = input;
  const out: Diagnostic[] = [];
  const cell = (v: number) => Math.floor(v / NEAR_MISS);
  type Contact = { p: Point; kind: 'end' | 'pin' | 'hole'; t?: TermInfo; wire?: string; net: number };
  const grid = new Map<string, Contact[]>();
  const put = (c: Contact) => {
    const k = `${cell(c.p.x)},${cell(c.p.y)}`;
    grid.set(k, [...(grid.get(k) ?? []), c]);
  };
  const ends: Contact[] = [];
  for (const e of points.values()) {
    for (const w of e.ends) {
      const c: Contact = { p: e.p, kind: 'end', wire: w.id, net: netlist.netOfWire.get(w.id)! };
      ends.push(c);
      put(c);
    }
    for (const t of e.terms) put({ p: e.p, kind: t.hole ? 'hole' : 'pin', t, net: netlist.netOfTerminal.get(t.key)! });
  }
  const reported = new Set<string>();
  const describe = (c: Contact) => (c.t ? terminalLabel(c.t.c, c.t.sym, c.t.ref.pin) : 'another wire end');
  for (const a of ends) {
    // Contacts already touching this end: nothing is "almost" there.
    const here = points.get(pointKey(a.p))!;
    let best: { c: Contact; d: number } | null = null;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const b of grid.get(`${cell(a.p.x) + dx},${cell(a.p.y) + dy}`) ?? []) {
          if (b === a || b.net === a.net) continue;
          const d = Math.hypot(b.p.x - a.p.x, b.p.y - a.p.y);
          if (d <= TOUCH || d > NEAR_MISS) continue;
          // A hole next to a jumper end that is already in another hole is just the board pitch.
          if (b.kind === 'hole' && here.terms.length) continue;
          if (!best || d < best.d) best = { c: b, d };
        }
      }
    }
    if (best) {
      const key = [a.wire, best.c.wire ?? best.c.t?.key].sort().join('|');
      if (reported.has(key)) continue;
      reported.add(key);
      out.push({
        code: 'near-miss',
        severity: 'warning',
        message: `A wire end almost touches ${describe(best.c)} but isn't connected (${best.d.toFixed(1)} units away).`,
        hint: 'Drag the wire end exactly onto it; connections need the points to coincide.',
        at: { wires: [a.wire!, ...(best.c.wire ? [best.c.wire] : [])], terminals: best.c.t ? [best.c.t.ref] : [], points: [a.p, best.c.p] },
      });
      continue;
    }
    // A wire end stopping just short of (or just past) another wire.
    if (here.ends.length > 1 || here.terms.length || here.junctions.length || here.labels.length) continue;
    for (const w of doc.wires) {
      if (w.id === a.wire || isFlexible(w) || netlist.netOfWire.get(w.id) === a.net) continue;
      const d = distToSegment(a.p, w.a, w.b);
      if (d <= TOUCH || d > NEAR_MISS) continue;
      const key = [a.wire, w.id].sort().join('|');
      if (reported.has(key)) continue;
      reported.add(key);
      out.push({
        code: 'near-miss',
        severity: 'warning',
        message: `A wire end almost touches another wire but isn't connected (${d.toFixed(1)} units away).`,
        hint: 'Drag the wire end onto the other wire; it will connect there.',
        at: { wires: [a.wire!, w.id], points: [a.p] },
      });
      break;
    }
  }
  return out;
}
