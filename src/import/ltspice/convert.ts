import type { ComponentInstance, Point, SchematicDoc, Shape, SymbolDef, TextItem, Wire } from '../../types';
import { BUILTIN_BY_ID } from '../../library/builtin/symbols';
import { orientPoint, type Orientation } from '../../editor/geometry/orientation';
import { pointKey, samePoint } from '../../editor/geometry/snap';
import { inWireInterior, WireIndex } from '../../editor/geometry/junctions';
import { emptyDoc, type GetSym } from '../../editor/tools/docOps';
import { newId } from '../../utils/id';
import type { AscFile, AscSymbol, AscText } from './asc';
import { LT_BY_KEY, ltTransform, type LtMapping } from './symbols';
import { comparePartitions, nativePartition, netCount, sourcePartition, type Owners } from './connectivity';
import { compactLayout, type LayoutMode } from './compact';
import { docBounds } from '../../editor/geometry/bounds';

/**
 * LTspice → EIM document conversion.
 *
 * Scale: one LTspice grid step (16 units) becomes two EIM grid steps (20 units), i.e. × 1.25.
 * At this scale every EIM Standard Library symbol is no larger than the LTspice symbol it
 * replaces, so where the two differ, the gap between an EIM pin and the original pin position is
 * bridged by a short "lead" wire running outwards, never back across the symbol.
 *
 * Order of work: the source topology is computed first (connectivity.ts); then wires are copied
 * (split at every connection point so all connections are wire ends, duplicates and zero-length
 * pieces dropped), components placed and leads added; finally the imported document's
 * connectivity is computed with the editor's own rules and compared with the source. Placements
 * that cause a difference are retried with alternatives; what cannot be fixed is reported.
 */

export const LT_SCALE = 1.25;
const GRID = 10;
/** Search radius (EIM units) used to tie dangling wire ends to an unsupported symbol. */
const PLACEHOLDER_REACH = 200;

export interface ImportOptions {
  /** Import SPICE directives (TEXT records starting with '!') as text. Default off. */
  includeDirectives?: boolean;
  /** Layout spacing (default 'compact': a mild compaction of empty space; see compact.ts). */
  layout?: LayoutMode;
}

export interface UnsupportedItem {
  name: string;
  ref: string;
  value: string;
  /** Dangling wire ends near it (their pins are unknown). */
  openEnds: number;
}

export interface ImportReport {
  fileName: string;
  /** complete = every component mapped and the connectivity check found no difference. */
  status: 'complete' | 'partial';
  components: number;
  mapped: number;
  unsupported: UnsupportedItem[];
  wireSegments: number;
  grounds: number;
  netLabels: number;
  texts: number;
  directives: { found: number; imported: number };
  graphics: number;
  /** Source nets checked (nets containing at least one mapped pin or flag). */
  netsChecked: number;
  /** Connectivity differences and pins that could not be attached. */
  unresolved: string[];
  warnings: string[];
  /** Layout mode used and the drawing size (EIM units) before and after compaction. */
  layout: { mode: LayoutMode; before: Size; after: Size };
}

export interface Size {
  w: number;
  h: number;
}

export interface ImportResult {
  doc: SchematicDoc;
  report: ImportReport;
  /** Which LTspice pin / flag each imported object stands for (used by verifyImport). */
  owners: Owners;
}

const getBuiltin: GetSym = (id) => BUILTIN_BY_ID[id];

/**
 * Compare the connectivity of an imported document with its source file (the same check the
 * importer runs). Exposed so tests can also verify edited or deliberately damaged documents.
 */
export function verifyImport(file: AscFile, doc: SchematicDoc, owners: Owners) {
  const nat = nativePartition(doc, getBuiltin, owners);
  return { ...comparePartitions(sourcePartition(file), nat), ambiguous: nat.ambiguous };
}

const scale = (v: number) => Math.round(v * LT_SCALE * 1e6) / 1e6 + 0;
const sc = (p: Point): Point => ({ x: scale(p.x), y: scale(p.y) });
const snap = (v: number) => Math.round(v / GRID) * GRID + 0;

const ORIENTS: Orientation[] = [0, 90, 180, 270].flatMap((r) => [false, true].map((m) => ({ rotation: r as Orientation['rotation'], mirror: m })));

/** EIM orientation equal to "base, then the LTspice orientation". */
function nativeOrientation(m: LtMapping, s: AscSymbol): Orientation {
  const target = (v: Point) => ltTransform(s.orientation, orientPoint(v, m.base));
  const ex = target({ x: 1, y: 0 });
  const ey = target({ x: 0, y: 1 });
  const o = ORIENTS.find((c) => samePoint(orientPoint({ x: 1, y: 0 }, c), ex) && samePoint(orientPoint({ x: 0, y: 1 }, c), ey));
  return o ?? { rotation: 0, mirror: false };
}

interface Placement {
  at: Point;
  /** Alternate L-shaped lead routing (vertical first instead of along the pin's axis). */
  flip: boolean;
}

interface Part {
  index: number;
  sym: AscSymbol;
  map: LtMapping;
  def: SymbolDef;
  orient: Orientation;
  /** Original pin positions (EIM units), by LTspice pin name. */
  src: Map<string, Point>;
  candidates: Placement[];
  choice: number;
}

/** Native pin offsets from the component origin, by EIM pin id. */
function nativeOffsets(p: Part): Map<string, Point> {
  return new Map(p.def.pins.map((pin) => [pin.id, orientPoint(pin, p.orient)]));
}

function placementCandidates(p: Part): Placement[] {
  const off = nativeOffsets(p);
  const pairs = p.map.pins.filter((q) => q.native).map((q) => ({ s: p.src.get(q.name)!, n: off.get(q.native!)! }));
  const mean = (f: (v: { s: Point; n: Point }) => number) => pairs.reduce((a, v) => a + f(v), 0) / pairs.length;
  const cx = snap(mean((v) => v.s.x - v.n.x));
  const cy = snap(mean((v) => v.s.y - v.n.y));
  const scored: { at: Point; cost: number }[] = [];
  for (let dx = -3; dx <= 3; dx++) {
    for (let dy = -3; dy <= 3; dy++) {
      const at = { x: cx + dx * GRID, y: cy + dy * GRID };
      let cost = 0;
      for (const v of pairs) {
        const ex = at.x + v.n.x - v.s.x;
        const ey = at.y + v.n.y - v.s.y;
        cost += ex * ex + ey * ey;
        // An L-shaped lead looks worse than a longer straight one.
        if (Math.abs(ex) > 1e-6 && Math.abs(ey) > 1e-6) cost += 400;
      }
      scored.push({ at, cost });
    }
  }
  scored.sort((a, b) => a.cost - b.cost || a.at.x - b.at.x || a.at.y - b.at.y);
  const best = scored.slice(0, 5);
  return [...best.map((b) => ({ at: b.at, flip: false })), ...best.map((b) => ({ at: b.at, flip: true }))];
}

/** Lead from a native pin `n` to the original pin position `s` (orthogonal, 1 or 2 segments). */
function leadPath(n: Point, s: Point, outward: Point, flip: boolean): Point[] {
  if (samePoint(n, s)) return [];
  if (Math.abs(n.x - s.x) < 1e-6 || Math.abs(n.y - s.y) < 1e-6) return [n, s];
  const horizontalFirst = (Math.abs(outward.x) >= Math.abs(outward.y)) !== flip;
  const corner = horizontalFirst ? { x: s.x, y: n.y } : { x: n.x, y: s.y };
  return [n, corner, s];
}

/** Split wires at every given point lying strictly inside them; drop duplicates and zero-length pieces. */
function splitAndDedupe(wires: { a: Point; b: Point }[], points: Point[]): { a: Point; b: Point }[] {
  const out: { a: Point; b: Point }[] = [];
  const seen = new Set<string>();
  const idx = new WireIndex(wires.map((w, i) => ({ id: String(i), a: w.a, b: w.b })));
  const cuts = new Map<number, Point[]>();
  for (const p of points) {
    for (const w of idx.through(p)) {
      const i = Number(w.id);
      cuts.set(i, [...(cuts.get(i) ?? []), p]);
    }
  }
  wires.forEach((w, i) => {
    const ps = [w.a, ...(cuts.get(i) ?? []), w.b];
    const len = (p: Point) => Math.hypot(p.x - w.a.x, p.y - w.a.y);
    ps.sort((p, q) => len(p) - len(q));
    for (let k = 0; k < ps.length - 1; k++) {
      const a = ps[k];
      const b = ps[k + 1];
      if (samePoint(a, b)) continue;
      const ka = pointKey(a);
      const kb = pointKey(b);
      const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ a, b });
    }
  });
  return out;
}

/** Join collinear wires meeting end to end at points where nothing else connects. */
function mergeCollinear(wires: { a: Point; b: Point }[], keep: Set<string>): { a: Point; b: Point }[] {
  let list = wires.slice();
  let changed = true;
  while (changed) {
    changed = false;
    const ends = new Map<string, number[]>();
    list.forEach((w, i) => {
      for (const p of [w.a, w.b]) ends.set(pointKey(p), [...(ends.get(pointKey(p)) ?? []), i]);
    });
    const idx = new WireIndex(list.map((w, i) => ({ id: String(i), a: w.a, b: w.b })));
    for (const [k, ids] of ends) {
      if (ids.length !== 2 || keep.has(k)) continue;
      const [w1, w2] = ids.map((i) => list[i]);
      const p = samePoint(w1.a, w2.a) || samePoint(w1.a, w2.b) ? w1.a : w1.b;
      if (idx.through(p).length) continue;
      const o1 = samePoint(w1.a, p) ? w1.b : w1.a;
      const o2 = samePoint(w2.a, p) ? w2.b : w2.a;
      const cross = (o1.x - p.x) * (o2.y - p.y) - (o1.y - p.y) * (o2.x - p.x);
      const dot = (o1.x - p.x) * (o2.x - p.x) + (o1.y - p.y) * (o2.y - p.y);
      if (Math.abs(cross) > 1e-6 || dot >= 0) continue;
      list = list.filter((_, i) => !ids.includes(i));
      list.push({ a: o1, b: o2 });
      changed = true;
      break;
    }
  }
  return list;
}

const TEXT_SIZE: Record<number, number> = { 0: 8, 1: 8, 2: 10, 3: 12, 4: 14, 5: 18, 6: 24, 7: 24 };

function hidden(s: AscSymbol, attr: number): boolean {
  const w = s.windows.find((x) => x.attr === attr);
  return !!w && (w.justify.toLowerCase() === 'invisible' || w.size === 0);
}

/** Value text: Value plus the SPICE parameter fields LTspice writes after it, kept verbatim. */
function valueText(s: AscSymbol): string {
  return ['Value', 'Value2', 'SpiceLine', 'SpiceLine2']
    .map((k) => s.attrs[k])
    .filter((v): v is string => !!v && v.trim() !== '')
    .join(' ');
}

function textItem(t: AscText): TextItem {
  const p = sc(t);
  const size = TEXT_SIZE[t.size] ?? 10;
  const j = t.justify.toLowerCase();
  const vertical = j.startsWith('v');
  const base = vertical ? j.slice(1) : j;
  const lines = t.text.split('\n').length;
  const h = size * 1.2 * lines;
  const item: TextItem = { id: newId('t'), kind: 'text', x: p.x, y: p.y, text: t.text, size, rotation: vertical ? 90 : 0 };
  if (base === 'right') item.align = 'right';
  else if (base === 'center' || base === 'top' || base === 'bottom') item.align = 'center';
  // Top / Bottom anchor the text block's edge at the point (approximately).
  const shift = base === 'top' ? h / 2 : base === 'bottom' ? -h / 2 : 0;
  if (vertical) item.x += shift;
  else item.y += shift;
  return item;
}

const DASH: Record<number, Shape['dash']> = { 0: 'solid', 1: 'dashed', 2: 'dotted', 3: 'dashed', 4: 'dashed' };

function graphicShape(g: AscFile['graphics'][number]): Shape | null {
  if (g.type === 'ARC') return null;
  const a = sc(g.a);
  const b = sc(g.b);
  const base = { id: newId('s'), rotation: 0, stroke: '#4b5563', strokeWidth: 1.5, dash: DASH[g.style] ?? 'solid', fill: null, fillOpacity: 0.25, layer: 'back' as const };
  if (g.type === 'LINE') return { ...base, type: 'line', x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const w = Math.max(4, Math.abs(b.x - a.x));
  const h = Math.max(4, Math.abs(b.y - a.y));
  return { ...base, type: g.type === 'CIRCLE' ? 'ellipse' : 'rect', x, y, w, h };
}

/** Symbol name as LTspice shows it (one backslash between folders). */
const displayName = (name: string) => name.replace(/\\+/g, '\\');

/** Human-readable member name for messages. */
function memberName(file: AscFile, m: string): string {
  if (m.startsWith('f')) {
    const f = file.flags[Number(m.slice(1))];
    return f.name === '0' ? 'ground' : `net label "${f.name}"`;
  }
  const [s, pin] = m.slice(1).split(':');
  const sym = file.symbols[Number(s)];
  return `${sym.attrs.InstName || displayName(sym.name)} pin ${pin}`;
}

export function convertAsc(file: AscFile, fileName: string, options: ImportOptions = {}): ImportResult {
  const warnings = [...file.warnings];
  const unresolved: string[] = [];
  const src = sourcePartition(file);

  // ── Components: mapped parts and placement candidates ──
  const parts: Part[] = [];
  const unsupportedSyms: { index: number; sym: AscSymbol }[] = [];
  file.symbols.forEach((sym, index) => {
    const map = LT_BY_KEY[sym.key];
    if (!map) {
      unsupportedSyms.push({ index, sym });
      return;
    }
    const def = BUILTIN_BY_ID[map.symbolId];
    const srcPins = new Map(map.pins.map((p) => {
      const q = ltTransform(sym.orientation, p);
      return [p.name, sc({ x: sym.x + q.x, y: sym.y + q.y })] as const;
    }));
    const part: Part = { index, sym, map, def, orient: nativeOrientation(map, sym), src: srcPins, candidates: [], choice: 0 };
    part.candidates = placementCandidates(part);
    parts.push(part);
  });

  // ── Wires: scaled, split at every connection point ──
  const connectionPoints: Point[] = [];
  for (const w of file.wires) connectionPoints.push(sc(w.a), sc(w.b));
  for (const f of file.flags) connectionPoints.push(sc(f));
  for (const p of parts) connectionPoints.push(...p.src.values());
  const keep = new Set<string>([...file.flags.map((f) => pointKey(sc(f))), ...parts.flatMap((p) => [...p.src.values()].map(pointKey))]);
  const baseWires = mergeCollinear(splitAndDedupe(file.wires.map((w) => ({ a: sc(w.a), b: sc(w.b) })), connectionPoints), keep);
  const diagonal = baseWires.filter((w) => Math.abs(w.a.x - w.b.x) > 1e-6 && Math.abs(w.a.y - w.b.y) > 1e-6).length;
  if (diagonal) warnings.push(`${diagonal} diagonal wire segment(s) kept as drawn (the editor draws orthogonal wires).`);

  // Fixed (placement-independent) objects.
  const owners: Owners = { pins: new Map(), flags: new Map() };
  const fixedComponents: ComponentInstance[] = [];
  const texts: TextItem[] = [];
  const gndDef = BUILTIN_BY_ID.gnd;
  let grounds = 0;
  let netLabels = 0;
  let ioPins = 0;
  file.flags.forEach((f, i) => {
    const p = sc(f);
    if (f.name === '0') {
      const c: ComponentInstance = {
        id: newId('c'), symbolId: gndDef.id, name: gndDef.name, ref: `#PWR${++grounds}`, value: gndDef.defaultValue,
        x: p.x, y: p.y, rotation: 0, mirror: false, showRef: false, showValue: false,
      };
      fixedComponents.push(c);
      owners.flags.set(c.id, `f${i}`);
    } else {
      const t: TextItem = { id: newId('t'), kind: 'label', x: p.x, y: p.y, text: f.name, size: 10, rotation: 0 };
      texts.push(t);
      owners.flags.set(t.id, `f${i}`);
      netLabels++;
      if (f.io) ioPins++;
    }
  });
  if (ioPins) warnings.push(`${ioPins} port flag(s) (IOPIN) imported as net labels: the port direction is not drawn.`);

  let directivesImported = 0;
  const directivesFound = file.texts.filter((t) => t.kind === 'directive').length;
  for (const t of file.texts) {
    if (t.kind === 'directive' && !options.includeDirectives) continue;
    if (!t.text.trim()) continue;
    texts.push(textItem(t));
    if (t.kind === 'directive') directivesImported++;
  }

  const shapes: Shape[] = [];
  let arcs = 0;
  for (const g of file.graphics) {
    const s = graphicShape(g);
    if (s) shapes.push(s);
    else arcs++;
  }
  if (arcs) warnings.push(`${arcs} ARC drawing(s) not imported.`);
  for (const [k, n] of Object.entries(file.unsupported)) warnings.push(`${n} ${k} record(s) not supported and skipped.`);

  // ── Build with the current placement choices ──
  const compIds = new Map<number, string>();
  parts.forEach((p) => compIds.set(p.index, newId('c')));
  const usedRefs = new Set<string>(file.symbols.map((s) => s.attrs.InstName).filter(Boolean));
  const refFor = new Map<number, string>();
  for (const p of parts) {
    let ref = p.sym.attrs.InstName;
    if (!ref) {
      let n = 1;
      while (usedRefs.has(`${p.def.refPrefix}${n}`)) n++;
      ref = `${p.def.refPrefix}${n}`;
      usedRefs.add(ref);
    }
    refFor.set(p.index, ref);
  }

  const build = (): { doc: SchematicDoc; leads: number } => {
    const components: ComponentInstance[] = [];
    const leadPaths: Point[][] = [];
    for (const p of parts) {
      const pl = p.candidates[p.choice];
      const id = compIds.get(p.index)!;
      components.push({
        id, symbolId: p.def.id, name: p.def.name, ref: refFor.get(p.index)!, value: valueText(p.sym),
        x: pl.at.x, y: pl.at.y, rotation: p.orient.rotation, mirror: p.orient.mirror,
        showRef: !hidden(p.sym, 0), showValue: !hidden(p.sym, 3),
      });
      const pinMap = new Map<string, string>();
      const off = nativeOffsets(p);
      for (const q of p.map.pins) {
        if (!q.native) continue;
        const member = `s${p.index}:${q.name}`;
        pinMap.set(q.native, member);
        const o = off.get(q.native)!;
        const n = { x: pl.at.x + o.x, y: pl.at.y + o.y };
        // Intentionally unconnected pins stay unconnected: no lead.
        if (!src.touching.has(member)) continue;
        const path = leadPath(n, p.src.get(q.name)!, o, pl.flip);
        if (path.length) leadPaths.push(path);
      }
      owners.pins.set(id, pinMap);
    }
    const leadWires = leadPaths.flatMap((path) => path.slice(1).map((b, i) => ({ a: path[i], b })));
    // Lead ends land on wire ends (the original pin positions are split points); split again in
    // case a lead ends inside another lead.
    const all = splitAndDedupe([...baseWires, ...leadWires], [...baseWires, ...leadWires].flatMap((w) => [w.a, w.b]));
    const wires: Wire[] = all.map((w) => ({ id: newId('w'), a: { ...w.a }, b: { ...w.b } }));
    return {
      doc: { ...emptyDoc(), components: [...components, ...fixedComponents], wires, texts: [...texts], shapes: [...shapes] },
      leads: leadPaths.length,
    };
  };

  const check = (doc: SchematicDoc) => {
    const nat = nativePartition(doc, getBuiltin, owners);
    const cmp = comparePartitions(src, nat);
    const bad = new Set<string>([...cmp.lost.flat(), ...cmp.merged.flat(), ...nat.ambiguous]);
    return { nat, cmp, bad, score: bad.size };
  };

  let built = build();
  let result = check(built.doc);
  // Repair: move the parts involved in a difference to their next placement candidates.
  for (let round = 0; round < 40 && result.score > 0; round++) {
    const involved = parts.filter((p) => [...result.bad].some((m) => m.startsWith(`s${p.index}:`)));
    let improved = false;
    for (const p of involved) {
      const before = p.choice;
      for (let c = 0; c < p.candidates.length; c++) {
        if (c === before) continue;
        p.choice = c;
        const b = build();
        const r = check(b.doc);
        if (r.score < result.score) {
          built = b;
          result = r;
          improved = true;
          break;
        }
      }
      if (!improved) p.choice = before;
      else break;
    }
    if (!improved) break;
  }
  if (result.score > 0) built = build();

  const doc = built.doc;
  for (const g of result.cmp.lost) unresolved.push(`Connection not reproduced: ${g.map((m) => memberName(file, m)).join(', ')}.`);
  for (const g of result.cmp.merged) unresolved.push(`Unintended connection between ${g.map((m) => memberName(file, m)).join(', ')}.`);
  for (const m of result.nat.ambiguous) unresolved.push(`${memberName(file, m)} touches a wire without connecting to it.`);

  // Pins without an EIM equivalent (op-amp supplies) that were connected in the source.
  for (const p of parts) {
    for (const q of p.map.pins) {
      if (q.native) continue;
      const member = `s${p.index}:${q.name}`;
      if (src.touching.has(member)) {
        unresolved.push(`${refFor.get(p.index)} ${q.name}: the EIM ${p.def.name} symbol has no ${q.name} pin, so this connection is left open.`);
      }
    }
  }

  // ── Unsupported symbols: placeholders, never invented pins ──
  const unsupported: UnsupportedItem[] = [];
  const dangling = danglingEnds(doc);
  const claimed = new Set<string>();
  for (const { sym } of unsupportedSyms) {
    const o = sc(sym);
    const near = dangling.filter((d) => !claimed.has(pointKey(d)) && Math.abs(d.x - o.x) <= PLACEHOLDER_REACH && Math.abs(d.y - o.y) <= PLACEHOLDER_REACH);
    near.forEach((d) => claimed.add(pointKey(d)));
    const xs = [o.x, ...near.map((d) => d.x)];
    const ys = [o.y, ...near.map((d) => d.y)];
    let x0 = Math.min(...xs);
    let y0 = Math.min(...ys);
    let w = Math.max(...xs) - x0;
    let h = Math.max(...ys) - y0;
    const value = valueText(sym);
    const ref = sym.attrs.InstName ?? '';
    const text = `Unsupported: ${displayName(sym.name)}\n${[ref, value].filter(Boolean).join('  ')}`;
    // Wide enough for its text (9 px font, ~5.5 px per character) and never tiny.
    const minW = Math.max(80, Math.ceil(Math.max(...text.split('\n').map((l) => l.length)) * 5.5 + 16));
    if (w < minW) {
      x0 -= (minW - w) / 2;
      w = minW;
    }
    if (h < 60) {
      y0 -= (60 - h) / 2;
      h = 60;
    }
    doc.shapes.push({
      id: newId('s'), type: 'textbox', x: x0, y: y0, w, h, rotation: 0, stroke: '#d97706', strokeWidth: 1.5, dash: 'dashed',
      fill: '#fef3c7', fillOpacity: 0.35, radius: 4, layer: 'back',
      label: { text, size: 9, color: '#92400e', align: 'center' },
    });
    unsupported.push({ name: displayName(sym.name), ref, value, openEnds: near.length });
    unresolved.push(
      `${ref || displayName(sym.name)} (${displayName(sym.name)}) is not supported: shown as a placeholder` +
        (near.length ? `; ${near.length} wire end(s) nearby are left unconnected.` : '.'),
    );
  }

  // ── Layout compaction (connectivity-preserving by construction; checked again here) ──
  const mode: LayoutMode = options.layout ?? 'compact';
  let finalDoc = doc;
  if (mode !== 'original') {
    const compacted = compactLayout(doc, getBuiltin, mode);
    const again = check(compacted);
    const same = (a: string[][], b: string[][]) => JSON.stringify(a) === JSON.stringify(b);
    if (
      again.score === result.score &&
      same(again.cmp.lost, result.cmp.lost) &&
      same(again.cmp.merged, result.cmp.merged) &&
      JSON.stringify(again.nat.ambiguous) === JSON.stringify(result.nat.ambiguous)
    ) {
      finalDoc = compacted;
    } else {
      warnings.push('Layout compaction was skipped: it would have changed a connection. The original spacing is kept.');
    }
  }
  const size = (d: SchematicDoc): Size => {
    const r = docBounds(d, getBuiltin);
    return r ? { w: Math.round(r.w), h: Math.round(r.h) } : { w: 0, h: 0 };
  };

  const members = [...src.net.keys()];
  const report: ImportReport = {
    fileName,
    status: unresolved.length ? 'partial' : 'complete',
    components: file.symbols.length,
    mapped: parts.length,
    unsupported,
    wireSegments: doc.wires.length,
    grounds,
    netLabels,
    texts: texts.filter((t) => t.kind === 'text').length,
    directives: { found: directivesFound, imported: directivesImported },
    graphics: shapes.length,
    netsChecked: netCount(src, members),
    unresolved,
    warnings,
    layout: { mode: finalDoc === doc ? 'original' : mode, before: size(doc), after: size(finalDoc) },
  };
  return { doc: finalDoc, report, owners };
}

/** Wire ends connected to nothing (no other wire, pin or label there). */
function danglingEnds(doc: SchematicDoc): Point[] {
  const count = new Map<string, number>();
  const pts = new Map<string, Point>();
  for (const w of doc.wires) {
    for (const p of [w.a, w.b]) {
      const k = pointKey(p);
      count.set(k, (count.get(k) ?? 0) + 1);
      pts.set(k, p);
    }
  }
  const pinKeys = new Set<string>();
  for (const c of doc.components) {
    const sym = getBuiltin(c.symbolId);
    for (const pin of sym.pins) {
      const q = orientPoint(pin, c);
      pinKeys.add(pointKey({ x: q.x + c.x, y: q.y + c.y }));
    }
  }
  for (const t of doc.texts) if (t.kind === 'label') pinKeys.add(pointKey(t));
  const out: Point[] = [];
  for (const [k, n] of count) {
    if (n !== 1 || pinKeys.has(k)) continue;
    const p = pts.get(k)!;
    if (doc.wires.some((w) => inWireInterior(w, p))) continue;
    out.push(p);
  }
  return out;
}

