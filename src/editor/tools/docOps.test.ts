import { describe, expect, it } from 'vitest';
import type { SchematicDoc } from '../../types';
import { resolveSymbol } from '../../library/registry';
import { BUILTIN_SYMBOLS } from '../../library/builtin/symbols';
import { componentLabels, pinWorldPositions } from '../geometry/bounds';
import { hitTest, boxSelect } from '../geometry/hitTest';
import { samePoint } from '../geometry/snap';
import {
  addComponent,
  addWirePath,
  createComponent,
  deleteItems,
  dragItems,
  emptyDoc,
  extractClipboard,
  mirrorItems,
  pasteClipboard,
  rotateItems,
  translateItems,
} from './docOps';

const getSym = (id: string) => resolveSymbol(id);

function withResistor(at = { x: 0, y: 0 }) {
  let doc = emptyDoc();
  const sym = getSym('resistor_us');
  const c = createComponent(doc, sym, at);
  doc = addComponent(doc, c, sym);
  return { doc, c };
}

/** All wire endpoints that coincide with a pin of the component. */
function attachedEnds(doc: SchematicDoc, compId: string) {
  const c = doc.components.find((x) => x.id === compId)!;
  const pins = pinWorldPositions(c, getSym(c.symbolId));
  return doc.wires.flatMap((w) => [w.a, w.b]).filter((p) => pins.some((q) => samePoint(p, q))).length;
}

const isOrtho = (doc: SchematicDoc) => doc.wires.every((w) => w.a.x === w.b.x || w.a.y === w.b.y);

describe('built-in library', () => {
  it('has 30+ symbols with unique ids and on-grid pins', () => {
    expect(BUILTIN_SYMBOLS.length).toBeGreaterThanOrEqual(30);
    expect(new Set(BUILTIN_SYMBOLS.map((s) => s.id)).size).toBe(BUILTIN_SYMBOLS.length);
    for (const s of BUILTIN_SYMBOLS) {
      for (const p of s.pins) {
        expect(Math.abs(p.x % 10), `${s.id} pin ${p.id} x`).toBe(0);
        expect(Math.abs(p.y % 10), `${s.id} pin ${p.id} y`).toBe(0);
      }
    }
  });
});

describe('labels', () => {
  it('ref and value never overlap at any rotation (default positions)', () => {
    for (const sym of BUILTIN_SYMBOLS) {
      for (const rotation of [0, 90, 180, 270] as const) {
        const c = { ...createComponent(emptyDoc(), sym, { x: 0, y: 0 }, rotation), showRef: true, showValue: true, ref: 'Q10', value: sym.defaultValue || 'VAL' };
        const [a, b] = componentLabels(c, sym);
        const overlap = a.rect.x < b.rect.x + b.rect.w && b.rect.x < a.rect.x + a.rect.w && a.rect.y < b.rect.y + b.rect.h && b.rect.y < a.rect.y + a.rect.h;
        expect(overlap, `${sym.id} @${rotation}`).toBe(false);
      }
    }
  });
});

describe('references', () => {
  it('auto-increments designators per prefix', () => {
    let { doc } = withResistor();
    const sym = getSym('resistor_us');
    const c2 = createComponent(doc, sym, { x: 100, y: 0 });
    doc = addComponent(doc, c2, sym);
    expect(doc.components.map((c) => c.ref)).toEqual(['R1', 'R2']);
    const cap = createComponent(doc, getSym('capacitor'), { x: 0, y: 100 });
    expect(cap.ref).toBe('C1');
  });
  it('hides references of power symbols', () => {
    const g = createComponent(emptyDoc(), getSym('gnd'), { x: 0, y: 0 });
    expect(g.showRef).toBe(false);
  });
});

describe('rotation & mirroring', () => {
  it('rotates a component in place and moves its pins', () => {
    const { doc, c } = withResistor();
    const r = rotateItems(doc, new Set([c.id]), { x: 0, y: 0 });
    const rc = r.components[0];
    expect(rc.rotation).toBe(90);
    expect(pinWorldPositions(rc, getSym(rc.symbolId))).toEqual([{ x: 0, y: 30 }, { x: 0, y: -30 }]);
  });
  it('mirroring twice is the identity', () => {
    const { doc, c } = withResistor({ x: 20, y: 10 });
    const ids = new Set([c.id]);
    const twice = mirrorItems(mirrorItems(doc, ids, { x: 20, y: 10 }, 'x'), ids, { x: 20, y: 10 }, 'x');
    expect(twice.components[0]).toMatchObject({ x: 20, y: 10, rotation: 0, mirror: false });
  });
});

describe('move (M) vs drag (G)', () => {
  it('M moves the component without its wires', () => {
    const { doc: d0, c } = withResistor();
    const { doc } = addWirePath(d0, [{ x: 30, y: 0 }, { x: 100, y: 0 }]);
    const moved = translateItems(doc, new Set([c.id]), { x: 0, y: 20 });
    expect(moved.wires[0]).toMatchObject({ a: { x: 30, y: 0 }, b: { x: 100, y: 0 } });
    expect(attachedEnds(moved, c.id)).toBe(0);
  });

  it('G keeps a collinear wire attached by stretching it', () => {
    const { doc: d0, c } = withResistor();
    const { doc } = addWirePath(d0, [{ x: 30, y: 0 }, { x: 100, y: 0 }]);
    const moved = dragItems(doc, new Set([c.id]), { x: -20, y: 0 }, getSym);
    expect(moved.wires[0]).toMatchObject({ a: { x: 10, y: 0 }, b: { x: 100, y: 0 } });
    expect(attachedEnds(moved, c.id)).toBe(1);
  });

  it('G inserts an elbow when a dangling wire would go diagonal', () => {
    const { doc: d0, c } = withResistor();
    const { doc } = addWirePath(d0, [{ x: 30, y: 0 }, { x: 100, y: 0 }]);
    const moved = dragItems(doc, new Set([c.id]), { x: 0, y: 20 }, getSym);
    expect(moved.wires).toHaveLength(2);
    expect(isOrtho(moved)).toBe(true);
    expect(attachedEnds(moved, c.id)).toBe(1);
    // The far end did not move.
    expect(moved.wires.some((w) => samePoint(w.a, { x: 100, y: 0 }) || samePoint(w.b, { x: 100, y: 0 }))).toBe(true);
  });

  it('G slides the corner along a perpendicular neighbour', () => {
    const { doc: d0, c } = withResistor();
    const { doc } = addWirePath(d0, [{ x: 30, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }]);
    const moved = dragItems(doc, new Set([c.id]), { x: 0, y: 20 }, getSym);
    expect(moved.wires).toHaveLength(2);
    expect(moved.wires[0]).toMatchObject({ a: { x: 30, y: 20 }, b: { x: 100, y: 20 } });
    expect(moved.wires[1]).toMatchObject({ a: { x: 100, y: 20 }, b: { x: 100, y: 100 } });
  });

  it('G translates wires between two moved components', () => {
    let { doc, c } = withResistor();
    const sym = getSym('resistor_us');
    const c2 = createComponent(doc, sym, { x: 100, y: 0 });
    doc = addComponent(doc, c2, sym);
    doc = addWirePath(doc, [{ x: 30, y: 0 }, { x: 70, y: 0 }]).doc;
    const moved = dragItems(doc, new Set([c.id, c2.id]), { x: 10, y: 10 }, getSym);
    expect(moved.wires[0]).toMatchObject({ a: { x: 40, y: 10 }, b: { x: 80, y: 10 } });
  });

  it('G is computed from the original doc (no accumulation)', () => {
    const { doc: d0, c } = withResistor();
    const { doc } = addWirePath(d0, [{ x: 30, y: 0 }, { x: 100, y: 0 }]);
    const ids = new Set([c.id]);
    const a = dragItems(doc, ids, { x: 0, y: 20 }, getSym);
    dragItems(doc, ids, { x: 0, y: 40 }, getSym);
    const b = dragItems(doc, ids, { x: 0, y: 20 }, getSym);
    expect(b.wires.length).toBe(a.wires.length);
  });
});

describe('clipboard & delete', () => {
  it('paste renumbers references and offsets geometry', () => {
    const { doc, c } = withResistor();
    const clip = extractClipboard(doc, new Set([c.id]));
    const res = pasteClipboard(doc, clip, { x: 50, y: 0 }, getSym);
    expect(res.doc.components.map((x) => x.ref)).toEqual(['R1', 'R2']);
    expect(res.doc.components[1]).toMatchObject({ x: 50, y: 0 });
    expect(res.ids).toHaveLength(1);
  });
  it('delete removes only the given items', () => {
    const { doc: d0, c } = withResistor();
    const { doc } = addWirePath(d0, [{ x: 30, y: 0 }, { x: 100, y: 0 }]);
    const after = deleteItems(doc, [c.id]);
    expect(after.components).toHaveLength(0);
    expect(after.wires).toHaveLength(1);
  });
});

describe('hit testing', () => {
  it('prefers wires near the cursor over component bodies', () => {
    const { doc: d0, c } = withResistor();
    const { doc, ids } = addWirePath(d0, [{ x: 30, y: 0 }, { x: 100, y: 0 }]);
    expect(hitTest(doc, { x: 60, y: 1 }, 3, getSym)).toEqual({ type: 'wire', id: ids[0] });
    expect(hitTest(doc, { x: 0, y: 2 }, 3, getSym)).toEqual({ type: 'component', id: c.id });
    expect(hitTest(doc, { x: 0, y: 200 }, 3, getSym)).toBeNull();
  });
  it('window vs crossing box selection', () => {
    const { doc, c } = withResistor();
    expect(boxSelect(doc, { x: -5, y: -5, w: 10, h: 10 }, false, getSym)).toEqual([]);
    expect(boxSelect(doc, { x: -5, y: -5, w: 10, h: 10 }, true, getSym)).toEqual([c.id]);
    expect(boxSelect(doc, { x: -100, y: -100, w: 200, h: 200 }, false, getSym)).toEqual([c.id]);
  });
});
