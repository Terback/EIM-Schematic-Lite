// v0.9.4: continuous Jumper Wire drawing (store-level, through the same actions the canvas uses).
import { beforeEach, describe, expect, it } from 'vitest';
import type { Point, SchematicDoc } from '../types';
import { resolveSymbol } from '../library/registry';
import { useEditor } from '../store/editorStore';
import { addComponent, commitWirePath, createComponent, emptyDoc } from './tools/docOps';
import { pinWorldPositions } from './geometry/bounds';
import { junctionDots } from './geometry/junctions';
import { MAX_BEND_POINTS } from './geometry/jumperPath';
import * as A from './actions';

const s = () => useEditor.getState();
const getSym = (id: string) => resolveSymbol(id);

/** A resistor (pins at y = 0), a half breadboard below it and a horizontal schematic wire at y = 100. */
function scene(): { doc: SchematicDoc; pin: Point; pin2: Point; hole: (id: string) => Point } {
  let doc = emptyDoc();
  const r = createComponent(doc, getSym('resistor_us'), { x: 0, y: 0 });
  doc = addComponent(doc, r, getSym('resistor_us'));
  const bbSym = getSym('bb-half-400');
  const bb = createComponent(doc, bbSym, { x: 0, y: 200 });
  doc = addComponent(doc, bb, bbSym);
  doc = commitWirePath(doc, [{ x: -200, y: 100 }, { x: 300, y: 100 }]).doc;
  const [pin, pin2] = pinWorldPositions(r, getSym('resistor_us'));
  const holes = pinWorldPositions(bb, bbSym);
  const hole = (id: string) => holes[bbSym.pins.findIndex((p) => p.id === id)];
  return { doc, pin, pin2, hole };
}

function begin(route: 'curve' | 'angled' | 'orthogonal', mode: 'quick' | 'continuous' = 'continuous') {
  const sc = scene();
  s().loadDocument(sc.doc);
  useEditor.setState({ wireType: 'jumper', jumperWires: true, jumperRoute: route, jumperMode: mode, angleSnap: false, wireColor: undefined });
  s().setTool({ kind: 'wire', points: [], horizontalFirst: null });
  return sc;
}

const drawing = () => {
  const t = s().tool;
  return t.kind === 'wire' ? t.points : [];
};
const jumpers = () => s().doc.wires.filter((w) => w.style === 'jumper');

beforeEach(() => {
  useEditor.setState({ officialLibrary: {}, customLibrary: {} });
});

describe('continuous jumper drawing', () => {
  it('defaults: Free Curve routing, Quick connect', async () => {
    // Fresh store module state (other tests change it).
    const mod = await import('../store/editorStore');
    const init = mod.useEditor.getInitialState();
    expect(init.jumperRoute).toBe('curve');
    expect(init.jumperMode).toBe('quick');
  });

  it('clicks on holes, pins and wires add bends; double-click finishes ONE curve wire, connected only at its ends', () => {
    const { pin, hole } = begin('curve');
    const before = s().doc.wires.length;
    const dotsBefore = junctionDots(s().doc, getSym).length;
    A.wireClick(pin, true); // start on a pin
    A.wireClick(hole('A5'), true); // bend over a hole: no finish
    A.wireClick({ x: 50, y: 100 }, false); // bend on an existing wire: no finish, no split
    A.wireClick({ x: 120, y: 60 }, false); // free bend
    expect(drawing()).toHaveLength(4);
    expect(s().doc.wires).toHaveLength(before);
    const end = hole('E12');
    A.wireClick(end, true); // double-click: first press adds the point …
    A.wireClick(end, true, true); // … second press (detail 2) finishes there, no duplicate
    expect(drawing()).toEqual([]);
    expect(s().doc.wires).toHaveLength(before + 1);
    const [w] = jumpers();
    expect(w.route).toBe('curve');
    expect(w.a).toEqual(pin);
    expect(w.b).toEqual(end);
    expect(w.via).toEqual([hole('A5'), { x: 50, y: 100 }, { x: 120, y: 60 }]);
    // The crossed schematic wire is untouched; no junction appeared.
    expect(s().doc.wires.find((x) => x.style !== 'jumper')).toMatchObject({ a: { x: -200, y: 100 }, b: { x: 300, y: 100 } });
    expect(junctionDots(s().doc, getSym)).toHaveLength(dotsBefore);
    // One undo step removes the whole wire.
    s().undo();
    expect(jumpers()).toHaveLength(0);
    s().redo();
    expect(jumpers()).toHaveLength(1);
  });

  it('a finishing press within a few screen pixels of the last point adds no extra bend', () => {
    begin('curve');
    A.wireClick({ x: -100, y: 40 }, false);
    A.wireClick({ x: -50, y: 40 }, false);
    A.wireClick({ x: -50.5, y: 40.5 }, false, true);
    expect(jumpers()[0]).toMatchObject({ a: { x: -100, y: 40 }, b: { x: -50, y: 40 } });
    expect(jumpers()[0].via).toBeUndefined();
  });

  it('Enter finishes at the cursor; Enter on the last point finishes there', () => {
    begin('angled');
    A.wireClick({ x: -100, y: 40 }, false);
    A.wireClick({ x: -60, y: 20 }, false);
    A.wireClick({ x: 0, y: 60 }, false, true); // Enter with the cursor elsewhere: it is the end
    expect(jumpers()[0]).toMatchObject({ route: 'angled', a: { x: -100, y: 40 }, b: { x: 0, y: 60 }, via: [{ x: -60, y: 20 }] });
    A.wireClick({ x: -100, y: -40 }, false);
    A.wireClick({ x: -60, y: -40 }, false);
    A.wireClick({ x: -60, y: -40 }, false, true); // Enter on the last point
    expect(jumpers()[1]).toMatchObject({ a: { x: -100, y: -40 }, b: { x: -60, y: -40 } });
    expect(jumpers()[1].via).toBeUndefined();
  });

  it('Backspace removes the most recent bend; with only the start it removes nothing', () => {
    begin('curve');
    A.wireClick({ x: -100, y: 40 }, false);
    expect(A.wireBackspace()).toBe(true);
    expect(drawing()).toEqual([{ x: -100, y: 40 }]);
    A.wireClick({ x: -80, y: 20 }, false);
    A.wireClick({ x: -60, y: 60 }, false);
    expect(A.wireBackspace()).toBe(true);
    expect(drawing()).toEqual([{ x: -100, y: 40 }, { x: -80, y: 20 }]);
    A.wireClick({ x: -40, y: 20 }, false, true);
    expect(jumpers()[0].via).toEqual([{ x: -80, y: 20 }]);
    // Not drawing (or Quick connect): Backspace keeps its usual meaning (delete).
    expect(A.wireBackspace()).toBe(false);
    useEditor.setState({ jumperMode: 'quick' });
    A.wireClick({ x: -100, y: -40 }, false);
    expect(A.wireBackspace()).toBe(false);
  });

  it('Backspace on an orthogonal jumper removes the whole last click (corner and its elbow)', () => {
    begin('orthogonal');
    A.wireClick({ x: -100, y: 40 }, false);
    A.wireClick({ x: -60, y: 20 }, false); // adds an elbow and the corner
    expect(drawing()).toHaveLength(3);
    A.wireBackspace();
    expect(drawing()).toEqual([{ x: -100, y: 40 }]);
  });

  it('Esc cancels the wire being drawn (nothing is added)', () => {
    begin('curve');
    const n = s().doc.wires.length;
    A.wireClick({ x: -100, y: 40 }, false);
    A.wireClick({ x: -80, y: 20 }, false);
    A.escape();
    expect(s().doc.wires).toHaveLength(n);
    expect(drawing()).toEqual([]);
    expect(s().tool.kind).toBe('wire');
    A.escape();
    expect(s().tool.kind).toBe('select');
  });

  it('orthogonal continuous: corners on other wires split nothing; the ends connect as usual', () => {
    begin('orthogonal');
    const n = s().doc.wires.length;
    A.wireClick({ x: 0, y: 60 }, false);
    A.wireClick({ x: 40, y: 100 }, false); // corner exactly on the schematic wire (elbow at (40,60))
    A.wireClick({ x: 80, y: 140 }, false); // corner below it (elbow at (80,100), on the wire too)
    A.wireClick({ x: 120, y: 100 }, false); // last click: the end, inside the schematic wire
    A.wireClick({ x: 120, y: 100 }, false, true);
    const schematic = s().doc.wires.filter((w) => w.style !== 'jumper');
    // Split once, at the end only (two pieces), never at the corners at x = 40 / 80.
    expect(schematic).toHaveLength(2);
    expect(schematic.map((w) => [w.a.x, w.b.x].sort((p, q) => p - q))).toEqual(expect.arrayContaining([[-200, 120], [120, 300]]));
    expect(jumpers().length).toBeGreaterThan(1);
    expect(s().doc.wires.length).toBe(n + 1 + jumpers().length);
  });

  it('Quick connect is unchanged: a pin, hole or wire click finishes', () => {
    const { pin, hole } = begin('curve', 'quick');
    A.wireClick({ x: -100, y: 40 }, false);
    A.wireClick(hole('A5'), true);
    expect(jumpers()).toHaveLength(1);
    expect(jumpers()[0].b).toEqual(hole('A5'));
    A.wireClick({ x: -100, y: -40 }, false);
    A.wireClick(pin, true);
    expect(jumpers()).toHaveLength(2);
    A.wireClick({ x: -100, y: 140 }, false);
    A.wireClick({ x: 10, y: 100 }, false); // on a wire
    expect(jumpers()).toHaveLength(3);
  });

  it('schematic wires ignore the jumper mode (Quick connect always)', () => {
    const { pin } = begin('curve', 'continuous');
    useEditor.setState({ wireType: 'schematic', jumperWires: false });
    expect(A.continuousJumper()).toBe(false);
    A.wireClick({ x: -100, y: 0 }, false);
    A.wireClick(pin, true);
    expect(s().doc.wires.filter((w) => w.style !== 'jumper').length).toBeGreaterThan(1);
    expect(drawing()).toEqual([]);
  });

  it(`the bend limit (${MAX_BEND_POINTS}) finishes the wire with a message`, () => {
    begin('curve');
    A.wireClick({ x: 0, y: -500 }, false);
    for (let i = 1; i <= MAX_BEND_POINTS; i++) A.wireClick({ x: i * 10, y: -500 + (i % 2) * 10 }, false);
    expect(jumpers()).toHaveLength(0);
    expect(A.drawnBendCount()).toBe(MAX_BEND_POINTS);
    A.wireClick({ x: 500, y: -500 }, false);
    expect(jumpers()).toHaveLength(1);
    expect(jumpers()[0].via).toHaveLength(MAX_BEND_POINTS);
    expect(jumpers()[0].b).toEqual({ x: 500, y: -500 });
    expect(s().toast?.text).toMatch(String(MAX_BEND_POINTS));
  });
});

describe('Automatic wire type (v0.9.4)', () => {
  const startAuto = () => {
    const sc = scene();
    s().loadDocument(sc.doc);
    useEditor.setState({ wireType: 'auto', jumperWires: false, jumperMode: 'quick', jumperRoute: 'curve', angleSnap: false });
    s().setTool({ kind: 'wire', points: [], horizontalFirst: null });
    return sc;
  };

  it('a breadboard hole starts a jumper wire; the type stays locked until the wire ends', () => {
    const { hole, pin } = startAuto();
    A.wireClick(hole('A5'), true);
    expect(s().jumperWires).toBe(true);
    A.wireClick(pin, true); // ends on a schematic symbol: still a jumper
    expect(jumpers()).toHaveLength(1);
  });

  it('a schematic symbol pin, a schematic wire or empty canvas starts a schematic wire', () => {
    const { pin } = startAuto();
    useEditor.setState({ jumperWires: true });
    A.wireClick(pin, true);
    expect(s().jumperWires).toBe(false);
    A.escape();
    A.wireClick({ x: 50, y: 100 }, false); // on the schematic wire
    expect(s().jumperWires).toBe(false);
    A.escape();
    A.wireClick({ x: -300, y: -300 }, false); // nothing there
    expect(s().jumperWires).toBe(false);
  });

  it('a physical part pin and a jumper wire start a jumper wire; Block Diagrams a schematic wire', () => {
    startAuto();
    let doc = s().doc;
    const part = createComponent(doc, getSym('bb-resistor'), { x: 400, y: 0 });
    doc = addComponent(doc, part, getSym('bb-resistor'));
    s().loadDocument(doc);
    s().setTool({ kind: 'wire', points: [], horizontalFirst: null });
    const [pp] = pinWorldPositions(part, getSym('bb-resistor'));
    A.wireClick(pp, true);
    expect(s().jumperWires).toBe(true);
    A.wireClick({ x: 500, y: 60 }, false);
    A.wireClick({ x: 500, y: 60 }, false, true);
    expect(jumpers().length).toBeGreaterThan(0);
    s().setTool({ kind: 'wire', points: [], horizontalFirst: null });
    useEditor.setState({ jumperWires: false });
    A.wireClick({ x: 500, y: 60 }, false); // end of the new jumper
    expect(s().jumperWires).toBe(true);
  });

  it('manual choices override Auto', () => {
    const { hole } = startAuto();
    s().setWireType('schematic');
    A.wireClick(hole('A5'), true);
    expect(s().jumperWires).toBe(false);
    A.escape();
    s().setWireType('jumper');
    A.wireClick({ x: -300, y: -300 }, false);
    expect(s().jumperWires).toBe(true);
  });
});
