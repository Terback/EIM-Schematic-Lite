// v0.9.3: general breadboard attachment for product illustrations (EIM circuit modules, MEGO Dual,
// development Board Views) and seating on a verified insertion footprint (instrument.mountPins).
import { describe, expect, it } from 'vitest';
import type { ComponentInstance, SchematicDoc, SymbolDef } from '../types';
import { checkSymbol } from '../library/symbolCheck';
import { parseSymbolFile } from '../library/symbolFiles';
import { resolveSymbol } from '../library/registry';
import { isAttachable, isMountable, mountPinIndices } from '../library/breadboard';
import { holeAtLocal } from '../library/breadboard/geometry';
import { addComponent, createComponent, emptyDoc, translateItems } from './tools/docOps';
import { attachParts, boardFit, detachParts, mountPinPositions, pruneMounts, seatedOn, settleMounts, withAssemblies } from './tools/breadboard';
import { pinWorldPositions } from './geometry/bounds';
import { worldToLocal } from './geometry/orientation';

const RAW = Object.fromEntries(
  Object.entries(import.meta.glob('/public/library/**/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(
    ([k, v]) => [k.replace(/^\/public\//, ''), v],
  ),
);
const load = (path: string): SymbolDef => parseSymbolFile(RAW[`library/eim/${path}.symbol.json`]);
const DAC = load('circuit-modules/r2r-dac');
const ENC = load('circuit-modules/rotary-encoder');
const SPK = load('circuit-modules/speaker-module');
const DUAL = load('circuit-modules/mego-dual');
const PICO = load('development-boards/stepico-board');
const PICO_BLOCK = load('development-boards/stepico-block');
const MEGO = load('instruments/mego');
const VEGO = load('instruments/vego');
const ZOO = load('instruments/zoolark');
const SYMS: Record<string, SymbolDef> = Object.fromEntries([DAC, ENC, SPK, DUAL, PICO, PICO_BLOCK, MEGO, VEGO, ZOO].map((s) => [s.id, s]));
const getSym = (id: string) => SYMS[id] ?? resolveSymbol(id);
const BB = resolveSymbol('bb-half-400');

function place(doc: SchematicDoc, sym: SymbolDef, x: number, y: number): { doc: SchematicDoc; c: ComponentInstance } {
  const c = createComponent(doc, sym, { x, y });
  return { doc: addComponent(doc, c, sym), c };
}
const comp = (doc: SchematicDoc, id: string) => doc.components.find((c) => c.id === id)!;

/** A board at the origin plus a part placed so its first footprint pin sits in hole `hole`. */
function onHole(sym: SymbolDef, hole: string) {
  let { doc, c: board } = place(emptyDoc(), BB, 0, 0);
  const h = BB.pins.find((p) => p.id === hole)!;
  const first = sym.pins[mountPinIndices(sym)[0]];
  const r = place(doc, sym, board.x + h.x - first.x, board.y + h.y - first.y);
  doc = r.doc;
  return { doc, board, part: r.c };
}

describe('insertion footprint', () => {
  it('declares the footprints of the EIM circuit modules (on-pitch rows only)', () => {
    expect(DAC.instrument?.mountPins).toEqual(['d9', 'd8', 'd7', 'd6', 'd5', 'd4', 'd3', 'd2', 'd1', 'd0', 'gnd']);
    expect(ENC.instrument?.mountPins).toEqual(['a', 'b', 's1', 'k1', 'k2']);
    expect(SPK.instrument?.mountPins).toEqual(['gnd-1', 'gnd-2', 'vcc', 'ain']);
    for (const s of [DAC, ENC, SPK]) expect(isMountable(s)).toBe(true);
  });

  it('seats the R2R DAC on its bottom row although the GND / GND / AOUT header is off-pitch', () => {
    const { doc, board, part } = onHole(DAC, 'A5');
    const all = pinWorldPositions(part, DAC);
    const header = ['gnd-header-1', 'gnd-header-2', 'aout'].map((id) => all[DAC.pins.findIndex((p) => p.id === id)]);
    // The header contacts are not on holes (or not on the lattice at all) ...
    expect(header.some((p) => !holeAtLocal('half', worldToLocal(p, board)))).toBe(true);
    // ... yet the part seats: pin d9 in A5, all eleven footprint pins in holes.
    expect(seatedOn(doc, part, getSym)).toEqual({ board: board.id, hole: 'A5' });
    expect(mountPinPositions(part, DAC)).toHaveLength(11);
    expect(settleMounts(doc, [part.id], getSym).components.find((c) => c.id === part.id)!.mount).toEqual({ board: board.id, hole: 'A5' });
  });

  it('snaps a nearby DAC onto the holes without distorting it', () => {
    const { doc, part } = onHole(DAC, 'A5');
    const off = { ...part, x: part.x + 3, y: part.y - 2 };
    const fit = boardFit({ ...doc, components: doc.components.map((c) => (c.id === part.id ? off : c)) }, off, DAC, getSym, 8);
    expect(fit?.d).toEqual({ x: -3, y: 2 });
    expect(fit?.hole).toBe('A5');
    expect(fit?.holes).toHaveLength(11);
  });

  it('seats the Rotary Encoder on its five-pin row and the Speaker on its header', () => {
    for (const [sym, n] of [[ENC, 5], [SPK, 4]] as const) {
      const { doc, board, part } = onHole(sym, 'C10');
      expect(seatedOn(doc, part, getSym)).toEqual({ board: board.id, hole: 'C10' });
      expect(mountPinPositions(part, sym)).toHaveLength(n);
    }
  });

  it('an older DAC definition without a footprint does not seat (no guessing)', () => {
    const old: SymbolDef = { ...DAC, instrument: { ...DAC.instrument!, mountPins: undefined } };
    expect(isMountable(old)).toBe(false);
  });

  it('rejects footprints off the 2.54 mm lattice or naming unknown pins', () => {
    const raw = JSON.parse(RAW['library/eim/circuit-modules/r2r-dac.symbol.json']).symbol;
    expect(checkSymbol(raw)).toEqual([]);
    const bad = (mountPins: unknown) => checkSymbol({ ...raw, instrument: { ...raw.instrument, mountPins } });
    expect(bad(['d9', 'gnd-header-1']).join()).toMatch(/lattice/);
    expect(bad(['d9', 'nope']).join()).toMatch(/unknown/);
    expect(bad([]).join()).toMatch(/non-empty/);
    expect(bad(['d9', 'd9']).join()).toMatch(/duplicate/);
  });
});

describe('manual attachment', () => {
  it('product illustrations are attachable; block diagrams and standalone instruments are not', () => {
    for (const s of [DAC, ENC, SPK, DUAL, PICO]) expect(isAttachable(s)).toBe(true);
    for (const s of [PICO_BLOCK, MEGO, VEGO, ZOO]) expect(isAttachable(s)).toBe(false);
  });

  it('attaches a module without moving it, keeps it through commits, carries it with the board', () => {
    let { doc, c: board } = place(emptyDoc(), BB, 0, 0);
    const r = place(doc, ENC, 400, 300); // far from the board: never seated
    doc = attachParts(r.doc, new Set([r.c.id]), board.id, getSym);
    expect(comp(doc, r.c.id).mount).toEqual({ board: board.id });
    expect(comp(doc, r.c.id).x).toBe(r.c.x);
    expect(pruneMounts(doc, getSym)).toBe(doc);
    expect(settleMounts(doc, [r.c.id], getSym)).toBe(doc);
    expect(withAssemblies(doc, new Set([board.id]), getSym).has(r.c.id)).toBe(true);
    const moved = translateItems(doc, withAssemblies(doc, new Set([board.id]), getSym), { x: 20, y: 10 });
    expect(comp(moved, r.c.id).x).toBe(r.c.x + 20);
    // Detach: stays where it is, no longer part of the assembly.
    const det = detachParts(doc, new Set([r.c.id]));
    expect(comp(det, r.c.id).mount).toBeUndefined();
    expect(withAssemblies(det, new Set([board.id]), getSym).has(r.c.id)).toBe(false);
  });

  it('changes the board of an explicit attachment', () => {
    let { doc, c: b1 } = place(emptyDoc(), BB, 0, 0);
    const r2 = place(doc, BB, 0, 400);
    const m = place(r2.doc, DUAL, 600, 0);
    doc = attachParts(m.doc, new Set([m.c.id]), b1.id, getSym);
    doc = attachParts(doc, new Set([m.c.id]), r2.c.id, getSym);
    expect(comp(doc, m.c.id).mount).toEqual({ board: r2.c.id });
  });

  it('never attaches block diagrams or standalone instruments, and never from overlap', () => {
    let { doc, c: board } = place(emptyDoc(), BB, 0, 0);
    const blk = place(doc, PICO_BLOCK, 50, 50);
    const vego = place(blk.doc, VEGO, 60, 60);
    doc = attachParts(vego.doc, new Set([blk.c.id, vego.c.id]), board.id, getSym);
    expect(comp(doc, blk.c.id).mount).toBeUndefined();
    expect(comp(doc, vego.c.id).mount).toBeUndefined();
    // A module merely overlapping the board (footprint not on holes) is not attached by settling.
    const enc = place(doc, ENC, 103, 47);
    expect(comp(settleMounts(enc.doc, [enc.c.id], getSym), enc.c.id).mount).toBeUndefined();
  });

  it('a seated module unseats when its footprint leaves the holes (no explicit attachment)', () => {
    const { doc, board, part } = onHole(SPK, 'C10');
    const seated = settleMounts(doc, [part.id], getSym);
    expect(comp(seated, part.id).mount?.board).toBe(board.id);
    const off = translateItems(seated, new Set([part.id]), { x: 5, y: 0 });
    expect(comp(settleMounts(off, [part.id], getSym), part.id).mount).toBeUndefined();
  });
});
