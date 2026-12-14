// v0.9.0: Breadboard Library geometry, footprint fitting, attachment and assemblies.
import { describe, expect, it } from 'vitest';
import type { ComponentInstance, SchematicDoc, SymbolDef } from '../../types';
import { resolveSymbol } from '../../library/registry';
import { parseSymbolFile } from '../../library/symbolFiles';
import { BUILTIN_SYMBOLS } from '../../library/builtin/symbols';
import { BREADBOARD_ALL, BREADBOARD_SYMBOLS, DIP_PIN_COUNTS, dipSymbolId, isAttachable, isBreadboard, isMountable } from '../../library/breadboard';
import { BREADBOARD_PITCH_MM, breadboardArtwork, breadboardLayout, holeAtLocal, PITCH, UNITS_PER_MM } from '../../library/breadboard/geometry';
import { BAND_COLORS, parseResistance, resistorBands } from '../../library/breadboard/resistorCode';
import { pinWorldPositions } from '../geometry/bounds';
import { pointKey } from '../geometry/snap';
import { reorderLayers } from '../geometry/layerOrder';
import { danglingEnds, junctionDots } from '../geometry/junctions';
import { renderScene } from '../renderer/scene';
import { THEMES } from '../renderer/themes';
import { parseProject, serializeProject } from '../../persistence/serialize';
import { DEFAULT_SETTINGS } from '../../store/editorStore';
import { pruneNoConnects } from './noConnect';
import {
  addComponent,
  createComponent,
  deleteItems,
  emptyDoc,
  extractClipboard,
  pasteClipboard,
  rotateItems,
  rubberBand,
  scaleComponents,
  swapSymbol,
  translateItems,
} from './docOps';
import { attachAnnotations, attachParts, boardFit, detachParts, holeUnder, pruneMounts, seatedOn, settleMounts, withAssemblies } from './breadboard';

const RAW = Object.fromEntries(
  Object.entries(import.meta.glob('/public/library/**/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(
    ([k, v]) => [k.replace(/^\/public\/library\//, ''), v],
  ),
);
const MEGO = parseSymbolFile(RAW['eim/instruments/mego.symbol.json']);
const VEGO = parseSymbolFile(RAW['eim/instruments/vego.symbol.json']);
const DUAL = parseSymbolFile(RAW['eim/circuit-modules/mego-dual.symbol.json']);
const PICO = parseSymbolFile(RAW['eim/development-boards/stepico-board.symbol.json']);
const FPGA = parseSymbolFile(RAW['eim/development-boards/stepfpga-board.symbol.json']);
const PICO_BLOCK = parseSymbolFile(RAW['eim/development-boards/stepico-block.symbol.json']);
const EXTRA: Record<string, SymbolDef> = { [MEGO.id]: MEGO, [VEGO.id]: VEGO, [DUAL.id]: DUAL, [PICO.id]: PICO, [FPGA.id]: FPGA, [PICO_BLOCK.id]: PICO_BLOCK };
const getSym = (id: string) => resolveSymbol(id, EXTRA);
const TOL = PITCH * 0.6;

function place(doc: SchematicDoc, symbolId: string, at = { x: 0, y: 0 }, o: Partial<ComponentInstance> = {}) {
  const sym = getSym(symbolId);
  const c = { ...createComponent(doc, sym, at), ...o };
  return { doc: addComponent(doc, c, sym), c };
}
const comp = (doc: SchematicDoc, id: string) => doc.components.find((c) => c.id === id)!;
const pins = (doc: SchematicDoc, id: string) => {
  const c = comp(doc, id);
  return pinWorldPositions(c, getSym(c.symbolId));
};
/** Every world hole position of a board. */
const holeKeys = (doc: SchematicDoc, id: string) => new Set(pins(doc, id).map(pointKey));

describe('breadboard geometry', () => {
  it('uses one 2.54 mm pitch equal to the schematic grid', () => {
    expect(BREADBOARD_PITCH_MM).toBe(2.54);
    expect(PITCH).toBe(10);
    expect(UNITS_PER_MM * 2.54).toBeCloseTo(10, 9);
  });

  it('has 400 holes on the half board and 830 on the full board', () => {
    const half = breadboardLayout('half');
    const full = breadboardLayout('full');
    expect(half.holes).toHaveLength(400);
    expect(full.holes).toHaveLength(830);
    expect(half.holes.filter((h) => /^[A-J]\d+$/.test(h.id))).toHaveLength(300);
    expect(half.holes.filter((h) => /^(TN|TP|BN|BP)\d+$/.test(h.id))).toHaveLength(100);
    expect(full.holes.filter((h) => /^[A-J]\d+$/.test(h.id))).toHaveLength(630);
    expect(full.holes.filter((h) => /^(TN|TP|BN|BP)\d+$/.test(h.id))).toHaveLength(200);
  });

  it('gives every hole a unique, stable id and a unique position on the pitch lattice', () => {
    for (const kind of ['half', 'full'] as const) {
      const L = breadboardLayout(kind);
      expect(new Set(L.holes.map((h) => h.id)).size).toBe(L.holes.length);
      expect(new Set(L.holes.map((h) => `${h.x},${h.y}`)).size).toBe(L.holes.length);
      for (const h of L.holes) {
        expect(Math.abs(h.x % PITCH)).toBe(0);
        expect(Math.abs(h.y % PITCH)).toBe(0);
        expect(holeAtLocal(kind, h)?.id).toBe(h.id);
      }
      // Stable: the same call returns identical ids in the same order.
      expect(breadboardLayout(kind).holes.map((h) => h.id)).toEqual(L.holes.map((h) => h.id));
    }
  });

  it('places rows J–F and E–A one pitch apart with a 3-pitch channel and rails in groups of five', () => {
    const L = breadboardLayout('half');
    const at = (id: string) => L.holes.find((h) => h.id === id)!;
    expect(at('A1').x).toBe(at('J1').x);
    expect(at('A2').x - at('A1').x).toBe(10);
    expect(at('F1').y - at('J1').y).toBe(40);
    expect(at('E1').y - at('F1').y).toBe(30);
    expect(at('A1').y - at('E1').y).toBe(40);
    // Rails: 25 holes per rail on the half board, 5 groups of 5 with one empty position between groups.
    const tp = L.holes.filter((h) => h.id.startsWith('TP')).map((h) => h.x).sort((a, b) => a - b);
    expect(tp).toHaveLength(25);
    const gaps = tp.slice(1).map((x, i) => x - tp[i]);
    expect(gaps.filter((g) => g === 20)).toHaveLength(4);
    expect(gaps.filter((g) => g === 10)).toHaveLength(20);
    const full = breadboardLayout('full');
    expect(full.holes.filter((h) => h.id.startsWith('BN'))).toHaveLength(50);
  });

  it('draws one artwork hole per anchor (no hole without an anchor)', () => {
    for (const kind of ['half', 'full'] as const) {
      const art = breadboardArtwork(kind);
      const L = breadboardLayout(kind);
      const holePaths = [...art.matchAll(/<path d="([^"]+)" fill="#4a4a46"/g)];
      expect(holePaths).toHaveLength(1);
      expect(holePaths[0][1].match(/M/g)!.length).toBe(L.holes.length);
      // Each square is centred on its hole: starting point = (x − 1.7 + 0.8, y − 1.7).
      const starts = [...holePaths[0][1].matchAll(/M(-?[\d.]+) (-?[\d.]+)/g)].map((m) => `${Math.round((+m[1] + 0.9) * 100) / 100},${Math.round((+m[2] + 1.7) * 100) / 100}`);
      expect(new Set(starts)).toEqual(new Set(L.holes.map((h) => `${h.x},${h.y}`)));
    }
  });

  it('exposes holes as symbol anchors and keeps them out of the Standard Library list', () => {
    const half = getSym('bb-half-400');
    const full = getSym('bb-full-830');
    expect(half.pins).toHaveLength(400);
    expect(full.pins).toHaveLength(830);
    expect(isBreadboard(half) && isBreadboard(full)).toBe(true);
    expect(BUILTIN_SYMBOLS.some((s) => s.physical)).toBe(false);
    expect(BREADBOARD_SYMBOLS.map((s) => s.id)).toContain('bb-dip-8');
    expect(BREADBOARD_SYMBOLS.filter((s) => s.id.startsWith('bb-dip-'))).toHaveLength(1);
  });
});

describe('physical part footprints', () => {
  it('puts every pin of every physical part on the 2.54 mm lattice', () => {
    for (const s of BREADBOARD_ALL) {
      expect(s.pins.length).toBeGreaterThan(0);
      for (const p of s.pins) {
        expect(Math.abs(p.x % PITCH)).toBe(0);
        expect(Math.abs(p.y % PITCH)).toBe(0);
      }
      if (!isBreadboard(s)) expect(isMountable(s)).toBe(true);
    }
  });

  it('uses the documented spans', () => {
    const span = (id: string) => {
      const p = getSym(id).pins;
      return Math.max(...p.map((q) => q.x)) - Math.min(...p.map((q) => q.x));
    };
    expect(span('bb-resistor')).toBe(40);
    expect(span('bb-diode')).toBe(40);
    expect(span('bb-cap-ceramic')).toBe(20);
    expect(span('bb-cap-electrolytic')).toBe(10);
    expect(span('bb-led')).toBe(10);
    expect(span('bb-to92')).toBe(20);
    expect(getSym('bb-button').pins).toHaveLength(4);
  });

  it('builds generic DIP packages for every pin count with rows 7.62 mm apart and counter-clockwise numbering', () => {
    for (const n of DIP_PIN_COUNTS) {
      const s = getSym(dipSymbolId(n));
      expect(s.id).toBe(`bb-dip-${n}`);
      expect(s.pins).toHaveLength(n);
      expect(s.physical?.dipPins).toBe(n);
      const half = n / 2;
      expect(s.pins[0]).toMatchObject({ id: '1', x: 0, y: 0 });
      expect(s.pins[half - 1]).toMatchObject({ x: (half - 1) * 10, y: 0 });
      expect(s.pins[half]).toMatchObject({ id: String(half + 1), x: (half - 1) * 10, y: -30 });
      expect(s.pins[n - 1]).toMatchObject({ id: String(n), x: 0, y: -30 });
      // No chip-specific pin semantics.
      expect(s.pins.every((p) => p.name === `Pin ${p.id}`)).toBe(true);
    }
  });
});

describe('resistor colour code', () => {
  it('parses common notations', () => {
    expect(parseResistance('4.7k')).toBe(4700);
    expect(parseResistance('4k7')).toBe(4700);
    expect(parseResistance('220Ω')).toBe(220);
    expect(parseResistance('1M')).toBe(1e6);
    expect(parseResistance('10 ohm')).toBe(10);
    expect(parseResistance('abc')).toBeNull();
  });
  it('shows four bands only when they can represent the value exactly', () => {
    expect(resistorBands('4.7k')).toEqual(['yellow', 'violet', 'red', 'gold']);
    expect(resistorBands('220')).toEqual(['red', 'red', 'brown', 'gold']);
    expect(resistorBands('10k')).toEqual(['brown', 'black', 'orange', 'gold']);
    expect(resistorBands('1M')).toEqual(['brown', 'black', 'green', 'gold']);
    expect(resistorBands('4.75k')).toBeNull();
    expect(resistorBands('')).toBeNull();
    expect(resistorBands('hello')).toBeNull();
  });
  it('renders no bands for values four bands cannot show', () => {
    let doc = emptyDoc();
    doc = place(doc, 'bb-resistor', { x: 0, y: 0 }, { value: '4.75k' }).doc;
    const svg = renderScene(doc, { getSym, theme: THEMES.modern });
    expect(svg).not.toContain(BAND_COLORS.violet);
    const doc2 = place(emptyDoc(), 'bb-resistor', { x: 0, y: 0 }, { value: '4.7k' }).doc;
    expect(renderScene(doc2, { getSym, theme: THEMES.modern })).toContain(BAND_COLORS.violet);
  });
});

/** Half board at the origin + a part placed `at`, then settled. */
function onBoard(symbolId: string, at: { x: number; y: number }, o: Partial<ComponentInstance> = {}) {
  let doc = emptyDoc();
  const b = place(doc, 'bb-half-400', { x: 0, y: 0 });
  doc = b.doc;
  const p = place(doc, symbolId, at, o);
  doc = settleMounts(p.doc, [p.c.id], getSym);
  return { doc, board: b.c.id, part: p.c.id };
}

describe('fitting and attachment', () => {
  it('seats a DIP across the centre channel (pin 1 in row E, the top row in F)', () => {
    // Column 10 of the half board is x = −50; row E is y = 20.
    const { doc, board, part } = onBoard('bb-dip-8', { x: -50, y: 20 });
    expect(comp(doc, part).mount).toEqual({ board, hole: 'E10' });
    const holes = holeKeys(doc, board);
    const ps = pins(doc, part);
    expect(ps.every((p) => holes.has(pointKey(p)))).toBe(true);
    expect(seatedOn(doc, comp(doc, part), getSym)).toEqual({ board, hole: 'E10' });
    // Pin 8 sits in F10, pin 5 in F13.
    const L = breadboardLayout('half');
    expect(pointKey(ps[7])).toBe(pointKey(L.holes.find((h) => h.id === 'F10')!));
    expect(pointKey(ps[4])).toBe(pointKey(L.holes.find((h) => h.id === 'F13')!));
  });

  it('snaps only when every pin fits, by the smallest translation within tolerance', () => {
    let doc = place(emptyDoc(), 'bb-half-400').doc;
    const sym = getSym('bb-resistor');
    const near = { ...createComponent(doc, sym, { x: -47, y: 33 }), id: 'r' };
    const fit = boardFit(doc, near, sym, getSym, TOL)!;
    expect(fit).not.toBeNull();
    expect(fit.d).toEqual({ x: -3, y: -3 });
    expect(fit.holes).toHaveLength(2);
    // A DIP placed so that its top row would land in the channel cannot fit.
    const dip = getSym('bb-dip-8');
    const bad = { ...createComponent(doc, dip, { x: -50, y: 30 }), id: 'u' };
    expect(boardFit(doc, bad, dip, getSym, TOL)).toBeNull();
    // Far from any hole: no fit.
    const far = { ...createComponent(doc, sym, { x: 1000, y: 1000 }), id: 'f' };
    expect(boardFit(doc, far, sym, getSym, TOL)).toBeNull();
    doc = addComponent(doc, far, sym);
    expect(settleMounts(doc, ['f'], getSym)).toBe(doc);
  });

  it('seats rotated parts', () => {
    const { doc, board, part } = onBoard('bb-resistor', { x: -50, y: -30 }, { rotation: 90 });
    expect(comp(doc, part).mount?.board).toBe(board);
    const rot = rotateItems(doc, new Set([part]), { x: -50, y: -30 });
    expect(settleMounts(rot, [part], getSym).components.find((c) => c.id === part)!.mount?.board).toBe(board);
  });

  it('never seats a resized part or on a resized board, and drops the mount when resized', () => {
    const { doc, part } = onBoard('bb-resistor', { x: -50, y: 30 });
    expect(comp(doc, part).mount).toBeDefined();
    const big = scaleComponents(doc, [part], 1.5, getSym);
    expect(pruneMounts(big, getSym).components.find((c) => c.id === part)!.mount).toBeUndefined();
    const scaledPart = onBoard('bb-resistor', { x: -50, y: 30 }, { scale: 2 });
    expect(comp(scaledPart.doc, scaledPart.part).mount).toBeUndefined();
  });

  it('keeps boards independent: a part mounts on the board it sits on', () => {
    let doc = emptyDoc();
    const a = place(doc, 'bb-half-400', { x: 0, y: 0 });
    doc = a.doc;
    const b = place(doc, 'bb-full-830', { x: 0, y: 400 });
    doc = b.doc;
    const r1 = place(doc, 'bb-resistor', { x: -50, y: 30 });
    doc = r1.doc;
    const r2 = place(doc, 'bb-resistor', { x: -50, y: 430 });
    doc = settleMounts(r2.doc, [r1.c.id, r2.c.id], getSym);
    expect(comp(doc, r1.c.id).mount?.board).toBe(a.c.id);
    expect(comp(doc, r2.c.id).mount?.board).toBe(b.c.id);
    // Hole ids are local to each board: column 8 of the half board, column 25 of the full one.
    expect(comp(doc, r1.c.id).mount?.hole).toBe('D8');
    expect(comp(doc, r2.c.id).mount?.hole).toBe('D25');
    // Moving board A does not touch board B's part.
    const ids = withAssemblies(doc, new Set([a.c.id]), getSym);
    expect(ids.has(r1.c.id)).toBe(true);
    expect(ids.has(r2.c.id)).toBe(false);
  });

  it('moves a part between boards and detaches it', () => {
    let doc = emptyDoc();
    const a = place(doc, 'bb-half-400', { x: 0, y: 0 });
    const b = place(a.doc, 'bb-half-400', { x: 0, y: 300 });
    const r = place(b.doc, 'bb-resistor', { x: -50, y: 30 });
    doc = settleMounts(r.doc, [r.c.id], getSym);
    expect(comp(doc, r.c.id).mount?.board).toBe(a.c.id);
    doc = settleMounts(translateItems(doc, new Set([r.c.id]), { x: 0, y: 300 }), [r.c.id], getSym);
    expect(comp(doc, r.c.id).mount?.board).toBe(b.c.id);
    doc = detachParts(doc, new Set([r.c.id]));
    expect(comp(doc, r.c.id).mount).toBeUndefined();
    // Moved off the board: settling removes the mount.
    const re = settleMounts(doc, [r.c.id], getSym);
    const off = settleMounts(translateItems(re, new Set([r.c.id]), { x: 1000, y: 0 }), [r.c.id], getSym);
    expect(comp(off, r.c.id).mount).toBeUndefined();
  });

  it('prunes mounts whose pins left the holes, whose board is gone and annotation mounts of deleted boards', () => {
    const { doc, board, part } = onBoard('bb-led', { x: 0, y: 30 });
    let d: SchematicDoc = attachAnnotations(
      { ...doc, texts: [{ id: 't1', kind: 'text', x: 0, y: -120, text: 'note' }], shapes: [{ id: 's1', type: 'rect', x: -10, y: -10, w: 20, h: 20, rotation: 0, layer: 'front' }] } as SchematicDoc,
      new Set(['t1', 's1']),
      board,
    );
    expect(d.texts[0].mount).toBe(board);
    expect(d.shapes![0].mount).toBe(board);
    expect(pruneMounts(d, getSym)).toBe(d);
    // Moving the part off-lattice prunes it.
    const nudged = translateItems(d, new Set([part]), { x: 3, y: 0 });
    expect(comp(pruneMounts(nudged, getSym), part).mount).toBeUndefined();
    // Deleting the board leaves the part standalone and no dangling references.
    d = pruneMounts(deleteItems(d, [board], getSym), getSym);
    expect(comp(d, part).mount).toBeUndefined();
    expect(d.texts[0].mount).toBeUndefined();
    expect(d.shapes![0].mount).toBeUndefined();
    expect(JSON.stringify(d)).not.toContain(board);
  });

  it('attaches annotations explicitly only, and detaches them', () => {
    const { doc, board } = onBoard('bb-led', { x: 0, y: 30 });
    const withShape = { ...doc, shapes: [{ id: 's1', type: 'rect', x: -10, y: -10, w: 20, h: 20, rotation: 0, layer: 'front' }] } as SchematicDoc;
    // Overlapping the board is not enough.
    expect(withAssemblies(withShape, new Set([board]), getSym).has('s1')).toBe(false);
    const on = attachAnnotations(withShape, new Set(['s1']), board);
    expect(withAssemblies(on, new Set([board]), getSym).has('s1')).toBe(true);
    const off = attachAnnotations(on, new Set(['s1']), null);
    expect(off.shapes![0].mount).toBeUndefined();
  });

  it('updates the hole id when a mounted part moves along the board', () => {
    const { doc, part } = onBoard('bb-resistor', { x: -50, y: 30 });
    const hole = comp(doc, part).mount!.hole;
    const moved = pruneMounts(translateItems(doc, new Set([part]), { x: 20, y: 0 }), getSym);
    expect(comp(moved, part).mount!.hole).not.toBe(hole);
  });

  it('reports the hole under a point', () => {
    const { doc } = onBoard('bb-led', { x: 0, y: 30 });
    expect(holeUnder(doc, { x: 1, y: 21 }, getSym, 3)?.name).toMatch(/E/);
    expect(holeUnder(doc, { x: 1, y: 5 }, getSym, 3)).toBeNull();
  });
});

describe('assemblies', () => {
  function assembly() {
    let doc = emptyDoc();
    const b = place(doc, 'bb-half-400', { x: 0, y: 0 });
    doc = b.doc;
    const u = place(doc, 'bb-dip-8', { x: -50, y: 20 }, { value: 'NE555' });
    const r = place(u.doc, 'bb-resistor', { x: 50, y: 40 });
    const ext = place(r.doc, 'resistor_us', { x: 400, y: 0 });
    doc = settleMounts(ext.doc, [u.c.id, r.c.id], getSym);
    // Internal jumper (hole → hole), external wire (hole → outside part's pin).
    const extPin = pins(doc, ext.c.id)[0];
    doc = {
      ...doc,
      wires: [
        { id: 'jin', a: { x: -50, y: -50 }, b: { x: -50, y: -80 }, style: 'jumper' },
        { id: 'wout', a: { x: 100, y: 0 }, b: { x: 100, y: 60 } },
        { id: 'wout2', a: { x: 100, y: 0 }, b: extPin },
      ],
    };
    return { doc, board: b.c.id, dip: u.c.id, res: r.c.id, ext: ext.c.id };
  }

  it('expands a board to its mounted parts, annotations and internal wires only', () => {
    const { doc, board, dip, res, ext } = assembly();
    const ids = withAssemblies(doc, new Set([board]), getSym);
    expect([...ids].sort()).toEqual([board, dip, 'jin', res].sort());
    expect(ids.has(ext)).toBe(false);
    // A set without a board is returned unchanged.
    const s = new Set([dip]);
    expect(withAssemblies(doc, s, getSym)).toBe(s);
  });

  it('rotates an assembly as one unit, keeps mounts and rubber-bands outside wires', () => {
    const { doc, board, dip, res, ext } = assembly();
    const ids = withAssemblies(doc, new Set([board]), getSym);
    const after = rotateItems(doc, ids, { x: 0, y: 0 });
    const out = pruneMounts(rubberBand(doc, ids, after, getSym), getSym);
    expect(comp(out, dip).mount).toEqual(comp(doc, dip).mount);
    expect(comp(out, res).mount).toEqual(comp(doc, res).mount);
    // Every part pin is still on a hole of the rotated board.
    const holes = holeKeys(out, board);
    for (const id of [dip, res]) expect(pins(out, id).every((p) => holes.has(pointKey(p)))).toBe(true);
    // The internal jumper rotated with the board.
    const jin = out.wires.find((w) => w.id === 'jin')!;
    expect(holes.has(pointKey(jin.a)) && holes.has(pointKey(jin.b))).toBe(true);
    // The external wire's end on the board followed; its other end stays on the outside part.
    const extPin = pins(out, ext)[0];
    const touches = out.wires.filter((w) => [w.a, w.b].some((p) => pointKey(p) === pointKey(extPin)));
    expect(touches.length).toBeGreaterThan(0);
    expect(comp(out, ext)).toEqual(comp(doc, ext));
  });

  it('copies an assembly with its mounts remapped; a part copied alone loses its mount', () => {
    const { doc, board, dip } = assembly();
    const ids = withAssemblies(doc, new Set([board]), getSym);
    const pasted = pasteClipboard(doc, extractClipboard(doc, ids), { x: 0, y: 500 }, getSym);
    const newBoard = pasted.doc.components.find((c) => c.symbolId === 'bb-half-400' && c.id !== board)!;
    const newParts = pasted.doc.components.filter((c) => c.mount?.board === newBoard.id);
    expect(newParts).toHaveLength(2);
    expect(pruneMounts(pasted.doc, getSym)).toBe(pasted.doc);
    const alone = pasteClipboard(doc, extractClipboard(doc, new Set([dip])), { x: 0, y: 500 }, getSym);
    const copy = alone.doc.components.find((c) => c.symbolId === 'bb-dip-8' && c.id !== dip)!;
    expect(copy.mount).toBeUndefined();
  });

  it('swaps the DIP pin count and keeps it seated when it still fits', () => {
    const { doc, dip } = assembly();
    const swapped = swapSymbol(doc, [dip], getSym('bb-dip-14'), getSym);
    const c = comp(swapped, dip);
    expect(c.symbolId).toBe('bb-dip-14');
    expect(c.value).toBe('NE555');
    expect(seatedOn(swapped, c, getSym)?.hole).toBe('E10');
  });

  it('seats MEGO directly on the pitch lattice (terminals are on the grid)', () => {
    let doc = place(emptyDoc(), 'bb-half-400').doc;
    expect(isMountable(MEGO)).toBe(true);
    expect(isMountable(VEGO)).toBe(false);
    // Installed turned 90° counter-clockwise: the bottom-edge terminals (local y 100) face the
    // board, on the first rail column (x −130).
    const m = { ...createComponent(doc, MEGO, { x: 0, y: 0 }), rotation: 90 as const };
    const fit = boardFit(doc, { ...m, x: -227, y: 3 }, MEGO, getSym, TOL);
    expect(fit?.d).toEqual({ x: -3, y: -3 });
    doc = addComponent(doc, { ...m, x: -230, y: 0 }, MEGO);
    doc = settleMounts(doc, [m.id], getSym);
    expect(comp(doc, m.id).mount).toEqual({ board: doc.components[0].id, hole: 'TN2' });
    // Upright (rotation 0) the terminals are in one horizontal row: never seated on the rails.
    const up = createComponent(doc, MEGO, { x: 0, y: 0 });
    expect(boardFit(doc, { ...up, x: -230, y: 0 }, MEGO, getSym, TOL)).toBeNull();
  });

  it('MEGO terminal order and dot colours hold in all four rotations', () => {
    // Each dot is drawn on its own anchor in the symbol's local frame, so it moves with the anchor;
    // read along the terminal edge (from terminal-1 towards terminal-4) the colours are always
    // red, black, red, black.
    const dots = [...MEGO.instrument!.terminals!.matchAll(/<circle cx="(-?[\d.]+)" cy="(-?[\d.]+)"[^>]*fill="(#[0-9a-f]{6})"/g)].map((m) => ({ x: +m[1], y: +m[2], fill: m[3] }));
    expect(dots.map((d) => [d.x, d.y])).toEqual(MEGO.pins.map((p) => [p.x, p.y]));
    const expected: Record<number, (p: { x: number; y: number }[]) => boolean> = {
      0: (p) => p.every((q, i) => i === 0 || q.x < p[i - 1].x), // bottom edge, right to left
      90: (p) => p.every((q, i) => i === 0 || q.y > p[i - 1].y), // right edge, top to bottom
      180: (p) => p.every((q, i) => i === 0 || q.x > p[i - 1].x), // top edge, left to right
      270: (p) => p.every((q, i) => i === 0 || q.y < p[i - 1].y), // left edge, bottom to top
    };
    for (const rotation of [0, 90, 180, 270] as const) {
      const c = { ...createComponent(emptyDoc(), MEGO, { x: 0, y: 0 }), rotation };
      const world = pinWorldPositions(c, MEGO);
      expect(expected[rotation](world), String(rotation)).toBe(true);
      expect(dots.map((d) => d.fill)).toEqual(['#dc2626', '#111111', '#dc2626', '#111111']);
    }
  });

  // Calibration: installed beside a board (turned 90°), the top terminal pair lands on the first
  // top rail pair (TN/TP) and the bottom pair on the first bottom rail pair (BN/BP), at once.
  const railHoles = (doc: SchematicDoc, board: string, id: string) => {
    const b = comp(doc, board);
    const kind = b.symbolId === 'bb-half-400' ? 'half' : 'full';
    return pins(doc, id).map((p) => holeAtLocal(kind, { x: p.x - b.x, y: p.y - b.y })?.id ?? null);
  };
  for (const [symbolId, col] of [['bb-half-400', 2], ['bb-full-830', 3]] as const) {
    it(`MEGO terminals align with the first rail pairs of the ${symbolId} board`, () => {
      const { doc: d0, c: board } = place(emptyDoc(), symbolId);
      const x = (symbolId === 'bb-half-400' ? col - 15 : col - 32) * PITCH; // first rail column
      // Turned 90° counter-clockwise the bottom-edge row (local y 100) becomes the right edge.
      const { doc, c } = place(d0, MEGO.id, { x: x - 100, y: 0 }, { rotation: 90 });
      // Top to bottom: terminal-1 red, terminal-2 black, terminal-3 red, terminal-4 black (the
      // product's order), on TN, TP, BN, BP.
      expect(MEGO.pins.map((p) => p.id)).toEqual(['terminal-1', 'terminal-2', 'terminal-3', 'terminal-4']);
      expect(railHoles(doc, board.id, c.id)).toEqual([`TN${col}`, `TP${col}`, `BN${col}`, `BP${col}`]);
      const ys = pins(doc, c.id).map((p) => p.y);
      expect([...ys].sort((a, b) => a - b)).toEqual(ys);
      const colours = [...MEGO.instrument!.terminals!.matchAll(/fill="(#[0-9a-f]{6})"/g)].map((m) => m[1]);
      expect(colours).toEqual(['#dc2626', '#111111', '#dc2626', '#111111']);
      expect(seatedOn(doc, comp(doc, c.id), getSym)).toEqual({ board: board.id, hole: `TN${col}` });
    });

    it(`MEGO Dual terminals align with the first rail pairs of the ${symbolId} board (turned 90°)`, () => {
      const { doc: d0, c: board } = place(emptyDoc(), symbolId);
      const x = (symbolId === 'bb-half-400' ? col - 15 : col - 32) * PITCH;
      // Turned 90° counter-clockwise the bottom-edge row (local y 60) becomes the right edge.
      const { doc, c } = place(d0, DUAL.id, { x: x - 60, y: 0 }, { rotation: 90 });
      // vcc-positive (red), gnd-left, gnd-right, vcc-negative (blue): blue/black on top, black/red below.
      expect(railHoles(doc, board.id, c.id)).toEqual([`BP${col}`, `BN${col}`, `TP${col}`, `TN${col}`]);
      // MEGO Dual seats like MEGO (v0.9.2) and then moves with the board.
      expect(isMountable(DUAL)).toBe(true);
      const seated = settleMounts(doc, [c.id], getSym);
      expect(comp(seated, c.id).mount).toEqual({ board: board.id, hole: `BP${col}` });
      const group = withAssemblies(seated, new Set([board.id]), getSym);
      expect(group.has(c.id)).toBe(true);
      const moved = pruneMounts(translateItems(seated, group, { x: 50, y: 20 }), getSym);
      expect(comp(moved, c.id)).toMatchObject({ x: x - 60 + 50, y: 20, mount: { board: board.id, hole: `BP${col}` } });
    });
  }
});

describe('breadboards in the junction rules and the scene', () => {
  it('never puts dots on board holes, and a wire end in a hole is not dangling', () => {
    let doc = place(emptyDoc(), 'bb-half-400').doc;
    doc = { ...doc, wires: [{ id: 'w1', a: { x: 0, y: 20 }, b: { x: 0, y: 200 } }, { id: 'w2', a: { x: 0, y: 200 }, b: { x: 100, y: 200 } }] };
    expect(junctionDots(doc, getSym)).toHaveLength(0);
    expect(danglingEnds(doc, getSym).map(pointKey)).toEqual([pointKey({ x: 100, y: 200 })]);
  });

  it('draws boards first, then parts, then wires (v0.9.2 default layer order)', () => {
    const { doc } = onBoard('bb-led', { x: 0, y: 30 });
    const d = { ...doc, wires: [{ id: 'j', a: { x: -50, y: 20 }, b: { x: -50, y: -50 }, style: 'jumper' as const }] };
    const svg = renderScene(d, { getSym, theme: THEMES.modern, editor: true });
    const iBoard = svg.indexOf('data-id="' + d.components[0].id + '"');
    const iWire = svg.indexOf('data-id="j"');
    const iPart = svg.indexOf('data-id="' + d.components[1].id + '"');
    expect(iBoard).toBeGreaterThan(-1);
    expect(iBoard).toBeLessThan(iPart);
    expect(iPart).toBeLessThan(iWire);
    // Sending the wire to the back keeps it above the board (boards are never in the band).
    const back = reorderLayers(d, ['j'], 'back', getSym);
    const s2 = renderScene(back, { getSym, theme: THEMES.modern, editor: true });
    expect(s2.indexOf('data-id="' + d.components[0].id + '"')).toBeLessThan(s2.indexOf('data-id="j"'));
    expect(s2.indexOf('data-id="j"')).toBeLessThan(s2.indexOf('data-id="' + d.components[1].id + '"'));
  });

  it('keeps No Connect markers off board holes', () => {
    const { doc, part } = onBoard('bb-led', { x: 0, y: 30 });
    const d = { ...doc, noConnects: [{ id: 'nc', component: part, pin: '1' }] };
    // The LED pin sits in a hole: a hole is not an attachment, so the marker is kept.
    expect(pruneNoConnects(d, getSym).noConnects).toHaveLength(1);
  });
});

describe('persistence', () => {
  it('round-trips mounts, annotation mounts and DIP labels', () => {
    const { doc, board, part } = onBoard('bb-dip-8', { x: -50, y: 20 }, { value: 'CD4017' });
    const d = attachAnnotations({ ...doc, texts: [{ id: 't1', kind: 'text', x: 0, y: -120, text: 'note' }] } as SchematicDoc, new Set(['t1']), board);
    const back = parseProject(serializeProject(d, DEFAULT_SETTINGS, null)).doc;
    expect(comp(back, part).mount).toEqual({ board, hole: 'E10' });
    expect(comp(back, part).value).toBe('CD4017');
    expect(back.texts[0].mount).toBe(board);
    expect(back.symbols).toEqual({});
  });

  it('rejects malformed mounts', () => {
    const { doc, part } = onBoard('bb-led', { x: 0, y: 30 });
    const text = serializeProject(doc, DEFAULT_SETTINGS, null).replace(/"hole":\s*"[A-Z0-9]+"/, '"hole": "<script>"');
    const back = parseProject(text).doc;
    expect(comp(back, part).mount).toBeUndefined();
  });

  it('loads v0.8 files without the new fields unchanged', () => {
    let doc = place(emptyDoc(), 'resistor_us').doc;
    doc = { ...doc, wires: [{ id: 'w', a: { x: 0, y: 0 }, b: { x: 50, y: 0 }, color: '#ff0000' }] };
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(back.wires[0]).toEqual({ id: 'w', a: { x: 0, y: 0 }, b: { x: 50, y: 0 }, color: '#ff0000' });
    expect(back.components[0].mount).toBeUndefined();
  });
});


describe('development boards attached to a breadboard (v0.9.2)', () => {
  const setup = (symbolId = PICO.id) => {
    const { doc: d0, c: board } = place(emptyDoc(), 'bb-full-830');
    const { doc, c } = place(d0, symbolId, { x: 0, y: 300 });
    return { doc, board, dev: c };
  };

  it('only the Board Views are attachable; they never seat', () => {
    expect(isAttachable(PICO)).toBe(true);
    expect(isAttachable(FPGA)).toBe(true);
    expect(isAttachable(PICO_BLOCK)).toBe(false);
    expect(isAttachable(MEGO)).toBe(false);
    expect(isMountable(PICO)).toBe(false);
    const { doc, dev } = setup();
    expect(settleMounts(doc, [dev.id], getSym)).toBe(doc);
  });

  it('attach, move with the board, detach; independent placement stays possible', () => {
    const { doc: d0, board, dev } = setup();
    // Placed independently: not attached, a board move leaves it.
    expect(comp(d0, dev.id).mount).toBeUndefined();
    expect(withAssemblies(d0, new Set([board.id]), getSym).has(dev.id)).toBe(false);
    // Attached explicitly: an explicit mount without a hole, kept by commits and settling.
    let doc = attachParts(d0, new Set([dev.id, board.id]), board.id, getSym);
    expect(comp(doc, dev.id).mount).toEqual({ board: board.id });
    expect(pruneMounts(doc, getSym)).toBe(doc);
    expect(settleMounts(doc, [dev.id], getSym)).toBe(doc);
    // Moving the board moves the attached development board (and a wire between them).
    doc = { ...doc, wires: [{ id: 'w', a: pins(doc, dev.id)[0], b: pins(doc, board.id)[0] }] };
    const group = withAssemblies(doc, new Set([board.id]), getSym);
    expect(group.has(dev.id)).toBe(true);
    expect(group.has('w')).toBe(true);
    const moved = pruneMounts(translateItems(doc, group, { x: 100, y: -40 }), getSym);
    expect(comp(moved, dev.id)).toMatchObject({ x: 100, y: 260, mount: { board: board.id } });
    // Moving the development board alone keeps it attached.
    const alone = settleMounts(translateItems(moved, new Set([dev.id]), { x: 300, y: 0 }), [dev.id], getSym);
    expect(comp(alone, dev.id).mount).toEqual({ board: board.id });
    // Detach: nothing moves, the board no longer takes it along.
    const free = detachParts(alone, new Set([dev.id]));
    expect(comp(free, dev.id).mount).toBeUndefined();
    expect(comp(free, dev.id).x).toBe(400);
    expect(withAssemblies(free, new Set([board.id]), getSym).has(dev.id)).toBe(false);
  });

  it('the attachment survives save / open and is dropped with the board or on parts that cannot attach', () => {
    const { doc: d0, board, dev } = setup(FPGA.id);
    const doc = attachParts(d0, new Set([dev.id]), board.id, getSym);
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(comp(back, dev.id).mount).toEqual({ board: board.id });
    const gone = pruneMounts(deleteItems(doc, new Set([board.id]), getSym), getSym);
    expect(comp(gone, dev.id).mount).toBeUndefined();
    // A hole-less mount on anything else (e.g. from a hand-edited file) is not kept.
    const { doc: d1, c: block } = place(doc, PICO_BLOCK.id, { x: 0, y: -300 });
    const forced = { ...d1, components: d1.components.map((k) => (k.id === block.id ? { ...k, mount: { board: board.id } } : k)) };
    expect(comp(pruneMounts(forced, getSym), block.id).mount).toBeUndefined();
    expect(comp(attachParts(d1, new Set([block.id]), board.id, getSym), block.id).mount).toBeUndefined();
  });
});
