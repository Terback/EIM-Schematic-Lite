// V2.1.10 Auto connector ends: endpoint-aware rules (VEGO / Zoolark end = female Dupont; a
// breadboard end = clip to VEGO, male to Zoolark or another hole), identical in both drawing
// directions, orthogonal and flexible routing, after reconnection, with instruments rotated /
// mirrored / in any mode; manual choices kept; MEGO / MEGO Dual untouched; graphics only.
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ComponentInstance, Point, SchematicDoc, SymbolDef, Wire, WireEnd } from '../../types';
import { BUILTIN_BY_ID } from '../../library/builtin/symbols';
import { MEGO, MEGO_DUAL, VEGO, ZOOLARK } from '../../sim/testSymbols';
import { pinWorldPositions } from '../geometry/bounds';
import { pointKey } from '../geometry/snap';
import { jumperRuns } from '../renderer/jumperRender';
import { addComponent, createComponent, emptyDoc } from './docOps';
import { applyAutoEnds, autoEndFor, autoEndPair, endKindIndex, markAutoEnds, type EndKind } from './autoEnds';
import { applyWireStyleIds, currentWireStyle } from './wireStyle';
import { extractNetlist } from '../../sim/netlist';
import { parseProject, serializeProject } from '../../persistence/serialize';
import { DEFAULT_SETTINGS } from '../../store/editorStore';
import { useEditor } from '../../store/editorStore';
import { decodeShare, encodeShare } from '../../share/shareLink';

// These checks sweep every example file (V2.2.0 added 30 large ones): allow more than the
// 5 s default on slower CI runners. The assertions are unchanged.
vi.setConfig({ testTimeout: 30_000 });

const fs: { readdirSync(p: string): string[]; readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');

const BOARD = BUILTIN_BY_ID['bb-half-400'];
const OFFICIAL: Record<string, SymbolDef> = { [MEGO.id]: MEGO, [MEGO_DUAL.id]: MEGO_DUAL, [VEGO.id]: VEGO, [ZOOLARK.id]: ZOOLARK };

/** A breadboard at the origin, VEGO above it, Zoolark to the left and MEGO (not seated) to the right. */
function bench(opts: { vegoRot?: 0 | 90 | 180 | 270; vegoMirror?: boolean; vegoMode?: string; zoolarkMode?: string } = {}) {
  let doc: SchematicDoc = emptyDoc();
  const put = (sym: SymbolDef, pos: Point, rot: 0 | 90 | 180 | 270 = 0, mirror = false, config?: Record<string, unknown>) => {
    const c: ComponentInstance = { ...createComponent(doc, sym, pos, rot, mirror), ...(config ? { config } : {}) } as ComponentInstance;
    doc = addComponent(doc, c, sym);
    return c;
  };
  const board = put(BOARD, { x: 0, y: 0 });
  const vego = put(VEGO, { x: 200, y: -400 }, opts.vegoRot ?? 0, opts.vegoMirror ?? false, opts.vegoMode ? { measurementMode: opts.vegoMode } : undefined);
  const zoolark = put(ZOOLARK, { x: -700, y: -100 }, 0, false, opts.zoolarkMode ? { instrumentMode: opts.zoolarkMode } : undefined);
  const mego = put(MEGO, { x: 1200, y: -400 });
  const sym = (id: string): SymbolDef | undefined => BUILTIN_BY_ID[id] ?? OFFICIAL[id] ?? doc.symbols[id];
  const pin = (c: ComponentInstance, id: string): Point => {
    const s = sym(c.symbolId)!;
    return pinWorldPositions(c, s)[s.pins.findIndex((p) => p.id === id)];
  };
  return { doc, sym, pin, board, vego, zoolark, mego };
}

let n = 0;
/** A jumper from p to q: two orthogonal segments through a corner, or one curve wire. */
function jumper(p: Point, q: Point, route: 'orthogonal' | 'curve', extra: Partial<Wire> = {}): Wire[] {
  if (route === 'curve') return [{ id: `w${++n}`, a: { ...p }, b: { ...q }, style: 'jumper', route: 'curve', via: [{ x: (p.x + q.x) / 2 + 13, y: (p.y + q.y) / 2 - 17 }], ...extra }];
  const c = { x: q.x, y: p.y };
  return [
    { id: `w${++n}`, a: { ...p }, b: c, style: 'jumper', ...extra },
    { id: `w${++n}`, a: c, b: { ...q }, style: 'jumper', ...extra },
  ];
}

/** The connector drawn at the free run end at `p` ('none' when absent). */
function capAt(doc: SchematicDoc, p: Point): WireEnd {
  const k = pointKey(p);
  for (const r of jumperRuns(doc.wires)) {
    if (pointKey(r.points[0]) === k && r.start !== undefined) return r.start;
    if (pointKey(r.points[r.points.length - 1]) === k && r.end !== undefined) return r.end;
  }
  throw new Error(`no free jumper end at ${k}`);
}

function draw(doc: SchematicDoc, sym: (id: string) => SymbolDef | undefined, p: Point, q: Point, route: 'orthogonal' | 'curve', extra: Partial<Wire> = {}) {
  const ws = jumper(p, q, route, extra);
  return applyAutoEnds(markAutoEnds({ ...doc, wires: [...doc.wires, ...ws] }, ws.map((w) => w.id)), sym);
}

describe('rules', () => {
  const kinds: EndKind[] = ['hole', 'vego', 'zoolark', 'other'];
  it('are endpoint-aware and symmetric for every pair of end kinds', () => {
    for (const a of kinds) for (const b of kinds) expect(autoEndPair(a, b)).toEqual([autoEndPair(b, a)[1], autoEndPair(b, a)[0]]);
  });
  it('VEGO / Zoolark end = female always; hole end = clip to VEGO, male to Zoolark / hole; else none', () => {
    for (const other of kinds) {
      expect(autoEndFor('vego', other)).toBe('female');
      expect(autoEndFor('zoolark', other)).toBe('female');
      expect(autoEndFor('other', other)).toBe('none');
    }
    expect(autoEndFor('hole', 'vego')).toBe('clip');
    expect(autoEndFor('hole', 'zoolark')).toBe('male');
    expect(autoEndFor('hole', 'hole')).toBe('male');
    expect(autoEndFor('hole', 'other')).toBe('none');
  });
});

describe('connection types, both drawing directions, orthogonal and curve', () => {
  const b = bench();
  const h1 = b.pin(b.board, 'A5');
  const h2 = b.pin(b.board, 'J20');
  const cases: { name: string; x: Point; y: Point; cx: WireEnd; cy: WireEnd }[] = [
    { name: 'breadboard ↔ breadboard', x: h1, y: h2, cx: 'male', cy: 'male' },
    { name: 'VEGO (V/Ω jack) ↔ breadboard', x: b.pin(b.vego, 'right-terminal'), y: h1, cx: 'female', cy: 'clip' },
    { name: 'VEGO (COM) ↔ breadboard', x: b.pin(b.vego, 'center-terminal'), y: h2, cx: 'female', cy: 'clip' },
    { name: 'Zoolark (CH1) ↔ breadboard', x: b.pin(b.zoolark, 'ch1'), y: h1, cx: 'female', cy: 'male' },
    { name: 'Zoolark (WAV) ↔ breadboard', x: b.pin(b.zoolark, 'wav'), y: h2, cx: 'female', cy: 'male' },
  ];
  for (const c of cases) {
    for (const route of ['orthogonal', 'curve'] as const) {
      it(`${c.name} (${route}): same connectors drawn either way`, () => {
        const fwd = draw(b.doc, b.sym, c.x, c.y, route);
        const back = draw(b.doc, b.sym, c.y, c.x, route);
        expect([capAt(fwd, c.x), capAt(fwd, c.y)]).toEqual([c.cx, c.cy]);
        expect([capAt(back, c.x), capAt(back, c.y)]).toEqual([c.cx, c.cy]);
      });
    }
  }
});

describe('independent of orientation and mode', () => {
  for (const [rot, mirror, mode] of [
    [90, false, 'V'],
    [180, true, 'Ω'],
    [270, false, 'mA'],
    [0, true, '°C'],
  ] as const) {
    it(`VEGO rotated ${rot}°${mirror ? ' mirrored' : ''}, mode ${mode}; Zoolark oscilloscope`, () => {
      const b = bench({ vegoRot: rot, vegoMirror: mirror, vegoMode: mode, zoolarkMode: 'oscilloscope' });
      const h = b.pin(b.board, 'C12');
      const v = b.pin(b.vego, 'left-terminal');
      const z = b.pin(b.zoolark, 'ch2');
      const d1 = draw(b.doc, b.sym, h, v, 'curve');
      expect([capAt(d1, v), capAt(d1, h)]).toEqual(['female', 'clip']);
      const d2 = draw(b.doc, b.sym, h, z, 'orthogonal');
      expect([capAt(d2, z), capAt(d2, h)]).toEqual(['female', 'male']);
    });
  }
  it('instruments are recognised by metadata, not by name, reference or symbol id', () => {
    const b = bench();
    const renamed: SymbolDef = { ...VEGO, id: 'my-meter', name: 'Bench meter' };
    let doc = { ...b.doc, symbols: { ...b.doc.symbols, 'my-meter': renamed } };
    doc = { ...doc, components: doc.components.map((c) => (c.id === b.vego.id ? { ...c, symbolId: 'my-meter', ref: 'X9' } : c)) };
    const sym = (id: string) => (id === 'my-meter' ? renamed : b.sym(id));
    expect(endKindIndex(doc, sym).get(pointKey(b.pin(b.vego, 'right-terminal')))).toBe('vego');
  });
});

describe('reconnection, manual choices, MEGO, data', () => {
  it('moving an end re-sets both connectors; an open end has none', () => {
    const b = bench();
    const h = b.pin(b.board, 'E8');
    const v = b.pin(b.vego, 'right-terminal');
    const z = b.pin(b.zoolark, 'ch1');
    let doc = draw(b.doc, b.sym, h, v, 'curve');
    expect([capAt(doc, h), capAt(doc, v)]).toEqual(['clip', 'female']);
    const id = doc.wires[doc.wires.length - 1].id;
    const move = (to: Point) => (doc = applyAutoEnds({ ...doc, wires: doc.wires.map((w) => (w.id === id ? { ...w, b: { ...to } } : w)) }, b.sym));
    move(z);
    expect([capAt(doc, h), capAt(doc, z)]).toEqual(['male', 'female']);
    const h2 = b.pin(b.board, 'F30');
    move(h2);
    expect([capAt(doc, h), capAt(doc, h2)]).toEqual(['male', 'male']);
    move({ x: 3000, y: 3000 });
    expect([capAt(doc, h), capAt(doc, { x: 3000, y: 3000 })]).toEqual(['none', 'none']);
  });

  it('MEGO and MEGO Dual ends get no automatic connector (and leave the hole end alone)', () => {
    const b = bench();
    const h = b.pin(b.board, 'A1');
    const m = b.pin(b.mego, 'terminal-1');
    const doc = draw(b.doc, b.sym, h, m, 'curve');
    expect([capAt(doc, h), capAt(doc, m)]).toEqual(['none', 'none']);
  });

  it('wires without the flag (examples, older files, Connectors None) are never changed', () => {
    const b = bench();
    const ws = jumper(b.pin(b.board, 'A3'), b.pin(b.vego, 'right-terminal'), 'curve', { capA: 'bare' });
    const doc = { ...b.doc, wires: ws };
    expect(applyAutoEnds(doc, b.sym)).toBe(doc);
  });

  it('a connector chosen in the wire dialog makes the run manual; other edits keep Auto', () => {
    const b = bench();
    const h = b.pin(b.board, 'B9');
    const v = b.pin(b.vego, 'center-terminal');
    const doc = draw(b.doc, b.sym, h, v, 'orthogonal');
    const ids = doc.wires.map((w) => w.id);
    const st = currentWireStyle(doc, ids);
    const thicker = applyWireStyleIds(doc, ids, { ...st, width: 5 }).doc;
    expect(thicker.wires.every((w) => w.autoEnds)).toBe(true);
    const manual = applyWireStyleIds(doc, ids, { ...st, start: 'bare' }).doc;
    expect(manual.wires.some((w) => w.autoEnds)).toBe(false);
    // Moving the end afterwards never overwrites the manual choice.
    const moved = applyAutoEnds({ ...manual, wires: manual.wires.map((w) => (pointKey(w.b) === pointKey(v) ? { ...w, b: b.pin(b.zoolark, 'wav') } : w)) }, b.sym);
    expect(capAt(moved, h)).toBe(capAt(manual, h));
  });

  it('colour, routing and bend points are kept; connectivity is unchanged', () => {
    const b = bench();
    const h = b.pin(b.board, 'D15');
    const z = b.pin(b.zoolark, 'ch1');
    const ws = jumper(z, h, 'curve', { color: '#27c7d9' });
    const plain = { ...b.doc, wires: ws };
    const auto = applyAutoEnds(markAutoEnds(plain, ws.map((w) => w.id)), b.sym);
    const w = auto.wires[0];
    expect([w.color, w.route, w.via, w.a, w.b]).toEqual([ws[0].color, ws[0].route, ws[0].via, ws[0].a, ws[0].b]);
    const nets = (d: SchematicDoc) => extractNetlist(d, b.sym as (id: string) => SymbolDef).nets.map((x) => x.terminals.map((t) => `${t.component}.${t.pin}`).sort().join(' ')).sort();
    expect(nets(auto)).toEqual(nets(plain));
  });

  it('the flag survives save / load and share links; older files read without it', async () => {
    const b = bench();
    const doc = draw(b.doc, b.sym, b.pin(b.board, 'A7'), b.pin(b.vego, 'right-terminal'), 'curve');
    const loaded = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(loaded.wires).toEqual(doc.wires);
    // As the app does: official definitions identical to the library travel by hash.
    const shared = (await decodeShare(await encodeShare(doc, 't', OFFICIAL), OFFICIAL)).doc;
    expect(shared.wires).toEqual(doc.wires);
    const old = JSON.parse(serializeProject(doc, DEFAULT_SETTINGS, null));
    for (const w of old.wires) delete w.autoEnds;
    expect(parseProject(JSON.stringify(old)).doc.wires.some((w) => w.autoEnds)).toBe(false);
  });
});

describe('editor store', () => {
  const s0 = useEditor.getState();
  afterEach(() => useEditor.setState({ doc: s0.doc, past: [], future: [] }));
  it('commit applies the rules in the same undo step; undo / redo restore exactly', () => {
    const b = bench();
    useEditor.setState({ doc: { ...b.doc, symbols: { ...b.doc.symbols, [BOARD.id]: BOARD } }, past: [], future: [] });
    const before = useEditor.getState().doc;
    const h = b.pin(b.board, 'G4');
    const z = b.pin(b.zoolark, 'wav');
    const ws = jumper(h, z, 'orthogonal');
    useEditor.getState().commit(markAutoEnds({ ...before, wires: ws }, ws.map((w) => w.id)));
    const after = useEditor.getState().doc;
    expect([capAt(after, z), capAt(after, h)]).toEqual(['female', 'male']);
    expect(useEditor.getState().past.length).toBe(1);
    useEditor.getState().undo();
    expect(useEditor.getState().doc).toBe(before);
    useEditor.getState().redo();
    expect(useEditor.getState().doc).toBe(after);
  });
});

describe('manual connectors set by any edit', () => {
  const s0 = useEditor.getState();
  afterEach(() => useEditor.setState({ doc: s0.doc, past: [], future: [] }));
  it('a connector written onto an Auto wire through commit stays, and the wire leaves Auto', () => {
    const b = bench();
    const h = b.pin(b.board, 'H6');
    const v = b.pin(b.vego, 'right-terminal');
    useEditor.setState({ doc: b.doc, past: [], future: [] });
    const ws = jumper(h, v, 'curve');
    useEditor.getState().commit(markAutoEnds({ ...b.doc, wires: ws }, ws.map((w) => w.id)));
    const d = useEditor.getState().doc;
    const w = d.wires[0];
    const atH = pointKey(w.a) === pointKey(h) ? 'capA' : 'capB';
    useEditor.getState().commit({ ...d, wires: d.wires.map((x) => ({ ...x, [atH]: 'bare' })) });
    const after = useEditor.getState().doc;
    expect(capAt(after, h)).toBe('bare');
    expect(after.wires[0].autoEnds).toBeUndefined();
  });
  it('moving an end of an Auto wire is not a manual choice', () => {
    const b = bench();
    const h = b.pin(b.board, 'H6');
    const ws = jumper(h, b.pin(b.vego, 'right-terminal'), 'curve');
    useEditor.setState({ doc: b.doc, past: [], future: [] });
    useEditor.getState().commit(markAutoEnds({ ...b.doc, wires: ws }, ws.map((w) => w.id)));
    const d = useEditor.getState().doc;
    const z = b.pin(b.zoolark, 'ch1');
    useEditor.getState().commit({ ...d, wires: d.wires.map((x) => (pointKey(x.b) === pointKey(h) ? x : { ...x, b: z })) });
    const after = useEditor.getState().doc;
    expect(after.wires[0].autoEnds).toBe(true);
    expect([capAt(after, h), capAt(after, z)]).toEqual(['male', 'female']);
  });
});

describe('agrees with the bundled examples', () => {
  // Every example lead from VEGO / Zoolark to a breadboard hole must already carry exactly the
  // connectors the Auto rules give (the built-in examples are the visual reference).
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of fs.readdirSync(dir)) {
      if (name.endsWith('.schematic.json')) files.push(`${dir}/${name}`);
      else if (!name.includes('.')) walk(`${dir}/${name}`);
    }
  };
  walk('examples/v2');
  it('instrument leads in every example file', () => {
    let leads = 0;
    for (const f of files) {
      const doc = parseProject(fs.readFileSync(f, 'utf8')).doc;
      const sym = (id: string) => doc.symbols[id] ?? BUILTIN_BY_ID[id] ?? OFFICIAL[id.replace(/--earlier(-\d+)?$/, '')];
      const idx = endKindIndex(doc, sym);
      for (const r of jumperRuns(doc.wires)) {
        if (r.start === undefined || r.end === undefined) continue;
        const ka = idx.get(pointKey(r.points[0])) ?? 'other';
        const kb = idx.get(pointKey(r.points[r.points.length - 1])) ?? 'other';
        const inst = (k: EndKind) => k === 'vego' || k === 'zoolark';
        if (!((inst(ka) && kb === 'hole') || (ka === 'hole' && inst(kb)))) continue;
        leads++;
        expect([r.start, r.end], `${f}`).toEqual(autoEndPair(ka, kb));
      }
    }
    expect(leads).toBeGreaterThan(10);
  });
});
