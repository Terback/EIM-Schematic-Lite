// MEGO Dual as a direct-mount breadboard power supply (like MEGO): its four terminals are 2.54 mm
// apart in pairs, 170 units between the pairs, exactly the TN / TP … BN / BP rail spacing of the
// half board. Checks: seating and pin alignment, rail connectivity and polarity (the + and − rails
// are never interchangeable), moving off / reseating / rotating, equivalence with the external
// wiring (a valid setup too), save / reopen, and the example builder's direct-mount rule.
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import type { ComponentInstance, SchematicDoc, SymbolDef, Wire } from '../types';
import { parseProject, serializeProject } from '../persistence/serialize';
import { resolveSymbol } from '../library/registry';
import { holeAt } from '../library/breadboard';
import { pinWorldPositions } from '../editor/geometry/bounds';
import { settleMounts } from '../editor/tools/breadboard';
import { DEFAULT_SETTINGS } from '../store/editorStore';
import { extractNetlist } from './netlist/extract';
import { simulateTran, probeTrace, snapshotAt } from './transient';
import { getSym as kitSym } from './testkit';
import { MEGO, MEGO_DUAL } from './testSymbols';
import { Sheet } from './examples/build';

const fs: { readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');
const load = (file: string) => parseProject(fs.readFileSync(file, 'utf8')).doc;
const symsOf = (doc: SchematicDoc) => (id: string): SymbolDef => doc.symbols[id] ?? resolveSymbol(id) ?? kitSym(id);
const FILES = ['43-tl072-inverting-amplifier', '44-tl072-non-inverting-amplifier'].map((f) => `examples/v2/${f}-breadboard.schematic.json`);
const PINS = ['vcc-positive', 'gnd-left', 'gnd-right', 'vcc-negative'] as const;

const comp = (doc: SchematicDoc, ref: string) => doc.components.find((c) => c.ref === ref)!;
const dualOf = (doc: SchematicDoc) => comp(doc, 'U2');
const board = (doc: SchematicDoc) => doc.components.find((c) => c.symbolId === 'bb-half-400')!;
/** World positions of MEGO Dual's terminals, in PINS order. */
function terminals(doc: SchematicDoc, c: ComponentInstance = dualOf(doc)) {
  const sym = symsOf(doc)(c.symbolId);
  const all = pinWorldPositions(c, sym);
  return PINS.map((id) => all[sym.pins.findIndex((p) => p.id === id)]);
}
/** The rail hole under each terminal (null = not on a hole). */
function holesUnder(doc: SchematicDoc, c: ComponentInstance = dualOf(doc)) {
  const b = board(doc);
  const bs = symsOf(doc)(b.symbolId);
  return terminals(doc, c).map((p) => holeAt(b, bs, p)?.id ?? null);
}
function nets(doc: SchematicDoc) {
  const nl = extractNetlist(doc, symsOf(doc));
  return (comp: string, pin: string) => nl.nets.findIndex((n) => n.terminals.some((t) => t.component === comp && t.pin === pin));
}
const move = (doc: SchematicDoc, id: string, patch: Partial<ComponentInstance>): SchematicDoc =>
  settleMounts({ ...doc, components: doc.components.map((c) => (c.id === id ? { ...c, ...patch } : c)) }, [id], symsOf(doc));

function traces(doc: SchematicDoc) {
  const r = simulateTran(doc, symsOf(doc), { analysis: 'tran' });
  expect(r.ok).toBe(true);
  return { r, y: (doc.probes ?? []).map((p) => Array.from(probeTrace(r, p)!.y)) };
}

describe.each(FILES)('%s: MEGO Dual seated on the power rails', (file) => {
  const doc = load(file);
  const u2 = dualOf(doc);

  it('is mounted, every terminal exactly on a rail hole, no external power wires', () => {
    expect(u2.mount?.board).toBe(board(doc).id);
    expect(holesUnder(doc)).toEqual(['TN30', 'TP30', 'BN30', 'BP30']);
    const at = terminals(doc).map((p) => `${p.x},${p.y}`);
    const onTerminal = doc.wires.filter((w) => at.includes(`${w.a.x},${w.a.y}`) || at.includes(`${w.b.x},${w.b.y}`));
    expect(onTerminal).toEqual([]);
  });

  it('connects through the rails: + to TL072 pin 8, − to pin 4, both GNDs to COM; rails not interchangeable', () => {
    const n = nets(doc);
    const u1 = comp(doc, 'U1').id;
    expect(n(u1, '8')).toBe(n(u2.id, 'vcc-positive'));
    expect(n(u1, '4')).toBe(n(u2.id, 'vcc-negative'));
    const zGnd = doc.components.find((c) => c.ref === 'Z1')!;
    const comNets = [n(u2.id, 'gnd-left'), n(u2.id, 'gnd-right')];
    expect(comNets).toContain(n(zGnd.id, 'gnd'));
    const all = new Set([n(u2.id, 'vcc-positive'), n(u2.id, 'vcc-negative'), ...comNets]);
    expect(all.size).toBe(4); // TN, TP, BN, BP: four separate rails, joined only by the instrument
  });

  it('supplies +12 V and −12 V around COM (0 V)', () => {
    const { r } = traces(doc);
    const s = snapshotAt(r, 0.001);
    const d = s.parts.get(u2.id)!.inst!.megoDual!;
    expect(d.pos.v).toBeCloseTo(12, 6);
    expect(d.neg.v).toBeCloseTo(-12, 6);
  });

  it('external wiring (the same holes) gives identical waveforms', () => {
    const seated = traces(doc);
    // Move MEGO Dual away (it unmounts) and run four jumpers from its terminals to the same holes.
    const holes = terminals(doc);
    let ext = move(doc, u2.id, { y: u2.y - 260 });
    expect(dualOf(ext).mount).toBeUndefined();
    const from = terminals(ext);
    const jumpers: Wire[] = from.map((a, i) => ({ id: `ext-${i}`, a, b: holes[i], style: 'jumper', route: 'angled' }) as Wire);
    ext = { ...ext, wires: [...ext.wires, ...jumpers] };
    const wired = traces(ext);
    seated.y.forEach((y, k) => y.forEach((v, i) => expect(Math.abs(v - wired.y[k][i])).toBeLessThan(1e-9)));
  });

  it('moved off the board: unmounted and disconnected; moved back: reseated with the same results', () => {
    const off = move(doc, u2.id, { x: u2.x + 300 });
    expect(dualOf(off).mount).toBeUndefined();
    expect(holesUnder(off).every((h) => h === null)).toBe(true);
    const n = nets(off);
    expect(n(comp(off, 'U1').id, '8')).not.toBe(n(u2.id, 'vcc-positive'));
    const back = move(off, u2.id, { x: u2.x });
    expect(dualOf(back).mount).toEqual(u2.mount);
    const a = traces(doc).y;
    const b = traces(back).y;
    a.forEach((y, k) => y.forEach((v, i) => expect(v).toBe(b[k][i])));
  });

  it('rotated to MEGO\'s left-end orientation (rotation 90): seats too, with −VCC on TN and +VCC on BP', () => {
    // Rotation 90 puts the terminals in a column again (−VCC top, +VCC bottom); seat it on column 2.
    let left = move(doc, u2.id, { rotation: 90, x: 0, y: 0 });
    const t = terminals(left);
    const b = board(left);
    const bs = symsOf(left)(b.symbolId);
    const tn2 = bs.pins.find((p) => p.id === 'TN2')!;
    const hole = pinWorldPositions(b, bs)[bs.pins.indexOf(tn2)];
    left = move(left, u2.id, { x: hole.x - t[3].x, y: hole.y - t[3].y });
    expect(holesUnder(left)).toEqual(['BP2', 'BN2', 'TP2', 'TN2']);
    expect(dualOf(left).mount?.hole).toBeDefined();
    const n = nets(left);
    // The TL072 wiring is unchanged, so its pin 8 (on TN) now gets −VCC: the polarity follows the
    // terminals, never the rail names.
    expect(n(comp(left, 'U1').id, '8')).toBe(n(u2.id, 'vcc-negative'));
    expect(n(comp(left, 'U1').id, '4')).toBe(n(u2.id, 'vcc-positive'));
  });

  it('save / reopen keeps the mount and the readings', () => {
    const json = serializeProject(doc, DEFAULT_SETTINGS, null);
    const again = parseProject(json).doc;
    expect(dualOf(again).mount).toEqual(u2.mount);
    expect(dualOf(again).config).toEqual(u2.config);
    const a = traces(doc).y;
    const b = traces(again).y;
    a.forEach((y, k) => y.forEach((v, i) => expect(v).toBe(b[k][i])));
  });
});

describe('example builder: MEGO and MEGO Dual are direct-mount supplies', () => {
  const sheet = () => new Sheet().place('bb-half-400', 'BB1', '', 600, 260);
  it('refuses an external jumper from MEGO Dual or MEGO to a breadboard hole', () => {
    const s = sheet().place(MEGO_DUAL.id, 'U2', 'MEGO Dual', 660, 20);
    expect(() => s.jumper('U2.vcc-positive', 'BB1.TN6', '#dc2626')).toThrow(/direct-mount/);
    expect(() => s.jumper('BB1.TP8', 'U2.gnd-left', '#111111')).toThrow(/direct-mount/);
    const m = sheet().place(MEGO.id, 'U1', 'MEGO', 200, 0);
    expect(() => m.jumper('U1.terminal-1', 'BB1.TN6', '#dc2626')).toThrow(/direct-mount/);
  });
  it('allows it for a layout that deliberately shows external wiring', () => {
    const s = sheet().externalSupply().place(MEGO_DUAL.id, 'U2', 'MEGO Dual', 660, 20);
    expect(() => s.jumper('U2.vcc-positive', 'BB1.TN6', '#dc2626')).not.toThrow();
  });
  it('seats MEGO Dual on the rails', () => {
    const s = sheet().seat(MEGO_DUAL.id, 'U2', 'MEGO Dual', 'BB1.TN30', 270, {}, 'vcc-positive').mountAll();
    expect(holesUnder(s.doc, s.doc.components.find((c) => c.ref === 'U2'))).toEqual(['TN30', 'TP30', 'BN30', 'BP30']);
    expect(s.doc.components.find((c) => c.ref === 'U2')!.mount?.hole).toBe('TN30');
  });
});
