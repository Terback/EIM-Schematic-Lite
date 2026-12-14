import type { Point, SchematicDoc } from '../../types';
import type { GetSym } from '../../editor/tools/docOps';
import { pinWorldPositions } from '../../editor/geometry/bounds';
import { WireIndex } from '../../editor/geometry/junctions';
import { pointKey } from '../../editor/geometry/snap';
import type { AscFile } from './asc';
import { LT_BY_KEY, ltTransform } from './symbols';

/**
 * Connectivity of a source .asc file and of an imported document, as partitions of the same
 * "members" so the two can be compared:
 *   `s<i>:<pin>`  pin <pin> (LTspice PinName) of SYMBOL record i (mapped symbols only);
 *   `f<i>`        FLAG record i (ground or net label).
 *
 * LTspice rules: a wire joins its two ends; any wire end, pin or flag lying anywhere on a wire
 * (end or interior) joins that wire; coincident pins join; flags with the same name are one net
 * ("0" = ground). Two wires that merely cross do not connect.
 *
 * EIM rules (the editor's own geometric rules, see editor/geometry/junctions.ts): at a point
 * where at least one wire ends, everything there joins (wire ends, wires passing through, pins);
 * coincident pins join; labels join what is at their anchor point and labels with the same text
 * are one net; power symbols with the same value (GND) are one net. A pin lying on a wire's
 * interior with no wire ending there does NOT connect in the editor: reported as ambiguous.
 */

class UnionFind {
  private p = new Map<string, string>();
  add(k: string) {
    if (!this.p.has(k)) this.p.set(k, k);
    return k;
  }
  find(k: string): string {
    this.add(k);
    let r = k;
    while (this.p.get(r) !== r) r = this.p.get(r)!;
    let c = k;
    while (c !== r) {
      const n = this.p.get(c)!;
      this.p.set(c, r);
      c = n;
    }
    return r;
  }
  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.p.set(ra, rb);
  }
}

/** Closed-segment test with exact integer / rational arithmetic (diagonal wires included). */
function onClosedSegment(p: Point, a: Point, b: Point): boolean {
  const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
  if (Math.abs(cross) > 1e-6) return false;
  return p.x >= Math.min(a.x, b.x) - 1e-6 && p.x <= Math.max(a.x, b.x) + 1e-6 && p.y >= Math.min(a.y, b.y) - 1e-6 && p.y <= Math.max(a.y, b.y) + 1e-6;
}

export const netNameKey = (name: string) => (name === '0' ? 'gnd:' : `net:${name.toLowerCase()}`);

export interface Partition {
  /** member → net id */
  net: Map<string, string>;
  /** Members whose position touches something (a wire, flag or other pin) in the source. */
  touching: Set<string>;
}

/** World position (LTspice units) of each mapped pin: member key → point. */
export function sourcePinPoints(file: AscFile): Map<string, Point> {
  const out = new Map<string, Point>();
  file.symbols.forEach((s, i) => {
    const m = LT_BY_KEY[s.key];
    if (!m) return;
    for (const p of m.pins) {
      const q = ltTransform(s.orientation, p);
      out.set(`s${i}:${p.name}`, { x: s.x + q.x, y: s.y + q.y });
    }
  });
  return out;
}

export function sourcePartition(file: AscFile): Partition {
  const uf = new UnionFind();
  const pins = sourcePinPoints(file);
  const at = new Map<string, string[]>(); // point → members/wire nodes there
  const put = (p: Point, k: string) => {
    const pk = pointKey(p);
    const l = at.get(pk);
    if (l) l.push(k);
    else at.set(pk, [k]);
  };
  file.wires.forEach((w, i) => {
    uf.add(`w${i}`);
    put(w.a, `w${i}`);
    put(w.b, `w${i}`);
  });
  for (const [k, p] of pins) {
    uf.add(k);
    put(p, k);
  }
  file.flags.forEach((f, i) => {
    uf.add(`f${i}`);
    put(f, `f${i}`);
    uf.union(`f${i}`, netNameKey(f.name));
  });
  const touching = new Set<string>();
  for (const [pk, ks] of at) {
    const [x, y] = pk.split(',').map(Number);
    const p = { x, y };
    for (let i = 1; i < ks.length; i++) uf.union(ks[0], ks[i]);
    const onWires = file.wires.flatMap((w, i) => (onClosedSegment(p, w.a, w.b) ? [`w${i}`] : []));
    for (const w of onWires) uf.union(ks[0], w);
    if (ks.length > 1 || onWires.some((w) => !ks.includes(w))) for (const k of ks) touching.add(k);
  }
  const net = new Map<string, string>();
  for (const k of [...pins.keys(), ...file.flags.map((_, i) => `f${i}`)]) net.set(k, uf.find(k));
  // Flags always "touch" their own named net.
  file.flags.forEach((_, i) => touching.add(`f${i}`));
  return { net, touching };
}

/** Which source member each native object stands for. */
export interface Owners {
  /** component id → (EIM anchor id → member key) */
  pins: Map<string, Map<string, string>>;
  /** text id (net label) or component id (ground symbol) → member key */
  flags: Map<string, string>;
}

export interface NativeResult extends Partition {
  /** Pins lying on a wire's interior where no wire ends (look connected, are not). */
  ambiguous: string[];
}

export function nativePartition(doc: SchematicDoc, getSym: GetSym, owners: Owners): NativeResult {
  const uf = new UnionFind();
  const idx = new WireIndex(doc.wires);
  const ends = new Map<string, { p: Point; wires: string[] }>();
  for (const w of doc.wires) {
    uf.union(`w:${w.id}`, `w:${w.id}`);
    for (const p of [w.a, w.b]) {
      const k = pointKey(p);
      const e = ends.get(k);
      if (e) e.wires.push(w.id);
      else ends.set(k, { p, wires: [w.id] });
    }
  }
  for (const e of ends.values()) {
    const all = [...e.wires, ...idx.through(e.p).map((w) => w.id)];
    for (const id of all) uf.union(`w:${e.wires[0]}`, `w:${id}`);
  }

  const pinAt = new Map<string, string[]>();
  const ambiguous: string[] = [];
  const members: string[] = [];
  for (const c of doc.components) {
    const sym = getSym(c.symbolId);
    const map = owners.pins.get(c.id);
    const flag = owners.flags.get(c.id);
    const world = pinWorldPositions(c, sym);
    sym.pins.forEach((pin, i) => {
      const p = world[i];
      const node = map?.get(pin.id) ?? (flag && i === 0 ? flag : `c:${c.id}:${pin.id}`);
      uf.add(node);
      if (map?.has(pin.id) || flag) members.push(node);
      const k = pointKey(p);
      const e = ends.get(k);
      if (e) uf.union(node, `w:${e.wires[0]}`);
      else if (idx.through(p).length) ambiguous.push(node);
      const l = pinAt.get(k);
      if (l) l.push(node);
      else pinAt.set(k, [node]);
    });
    if (flag && sym.isPower) uf.union(flag, `gnd:`);
  }
  for (const l of pinAt.values()) for (let i = 1; i < l.length; i++) uf.union(l[0], l[i]);

  for (const t of doc.texts) {
    const m = owners.flags.get(t.id);
    if (!m || t.kind !== 'label') continue;
    uf.add(m);
    members.push(m);
    uf.union(m, netNameKey(t.text));
    const p = { x: t.x, y: t.y };
    const k = pointKey(p);
    const e = ends.get(k);
    if (e) uf.union(m, `w:${e.wires[0]}`);
    for (const w of idx.through(p)) uf.union(m, `w:${w.id}`);
    for (const n of pinAt.get(k) ?? []) uf.union(m, n);
  }

  const net = new Map<string, string>();
  for (const k of members) net.set(k, uf.find(k));
  return { net, touching: new Set(), ambiguous };
}

export interface Comparison {
  /** Source nets whose members ended up in different native nets. */
  lost: string[][];
  /** Native nets that join members of different source nets. */
  merged: string[][];
}

/** Compare two partitions on the members present in both. */
export function comparePartitions(src: Partition, nat: Partition): Comparison {
  const bySrc = new Map<string, Map<string, string[]>>();
  const byNat = new Map<string, Map<string, string[]>>();
  for (const [m, n] of nat.net) {
    const s = src.net.get(m);
    if (s === undefined) continue;
    const a = bySrc.get(s) ?? new Map<string, string[]>();
    bySrc.set(s, a);
    a.set(n, [...(a.get(n) ?? []), m]);
    const b = byNat.get(n) ?? new Map<string, string[]>();
    byNat.set(n, b);
    b.set(s, [...(b.get(s) ?? []), m]);
  }
  const lost = [...bySrc.values()].filter((g) => g.size > 1).map((g) => [...g.values()].flat());
  const merged = [...byNat.values()].filter((g) => g.size > 1).map((g) => [...g.values()].flat());
  return { lost, merged };
}

/** Number of distinct source nets among the given members (for the summary). */
export function netCount(p: Partition, members: Iterable<string>): number {
  const s = new Set<string>();
  for (const m of members) {
    const n = p.net.get(m);
    if (n !== undefined) s.add(n);
  }
  return s.size;
}
