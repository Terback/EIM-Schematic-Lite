import { describe, expect, it } from 'vitest';
import type { SchematicDoc, Shape } from '../../types';
import { resolveSymbol } from '../../library/registry';
import { addComponent, createComponent, emptyDoc, commitWirePath } from './docOps';
import { alignDoc, alignUnits } from './align';
import { pinWorldPositions } from '../geometry/bounds';

const getSym = (id: string) => resolveSymbol(id);
const box = (id: string, x: number, y: number, w: number, h: number, o: Partial<Shape> = {}): Shape => ({
  id, type: 'rect', x, y, w, h, rotation: 0, stroke: '#000000', strokeWidth: 0, dash: 'solid', fill: '#ffcc00', fillOpacity: 1, layer: 'front', ...o,
});
const withShapes = (...s: Shape[]): SchematicDoc => ({ ...emptyDoc(), shapes: s });
const sh = (d: SchematicDoc, id: string) => d.shapes.find((s) => s.id === id)!;

describe('Align & Distribute', () => {
  const d0 = withShapes(box('a', 0, 0, 40, 20), box('b', 100, 50, 60, 30), box('c', 30, 120, 20, 40));
  it('align left / right / center / top / bottom / middle to the selection bounds', () => {
    const ids = ['a', 'b', 'c'];
    expect(['a', 'b', 'c'].map((i) => sh(alignDoc(d0, ids, 'left', getSym), i).x)).toEqual([0, 0, 0]);
    expect(['a', 'b', 'c'].map((i) => { const s = sh(alignDoc(d0, ids, 'right', getSym), i); return s.x + s.w; })).toEqual([160, 160, 160]);
    expect(['a', 'b', 'c'].map((i) => { const s = sh(alignDoc(d0, ids, 'center', getSym), i); return s.x + s.w / 2; })).toEqual([80, 80, 80]);
    expect(['a', 'b', 'c'].map((i) => sh(alignDoc(d0, ids, 'top', getSym), i).y)).toEqual([0, 0, 0]);
    expect(['a', 'b', 'c'].map((i) => { const s = sh(alignDoc(d0, ids, 'bottom', getSym), i); return s.y + s.h; })).toEqual([160, 160, 160]);
    expect(['a', 'b', 'c'].map((i) => { const s = sh(alignDoc(d0, ids, 'middle', getSym), i); return s.y + s.h / 2; })).toEqual([80, 80, 80]);
  });
  it('distribute uses equal gaps (not equal centre distances); first and last stay', () => {
    const d = withShapes(box('a', 0, 0, 10, 10), box('b', 20, 0, 50, 10), box('c', 200, 0, 30, 10));
    const r = alignDoc(d, ['c', 'a', 'b'], 'dist-h', getSym);
    // span 0..230, widths 90 → gap 70: b at 80.
    expect(sh(r, 'a').x).toBe(0);
    expect(sh(r, 'c').x).toBe(200);
    expect(sh(r, 'b').x).toBe(80);
    const v = alignDoc(withShapes(box('a', 0, 0, 10, 10), box('b', 0, 15, 10, 40), box('c', 0, 100, 10, 20)), ['a', 'b', 'c'], 'dist-v', getSym);
    expect(sh(v, 'b').y).toBe(35);
    expect(alignDoc(withShapes(box('a', 0, 0, 1, 1), box('b', 5, 0, 1, 1)), ['a', 'b'], 'dist-h', getSym).shapes[1].x).toBe(5);
  });
  it('match width / height / size to the first selected shape; aspect-locked shapes keep their ratio', () => {
    const d = withShapes(box('a', 0, 0, 40, 20), box('b', 100, 50, 60, 30), box('e', 0, 200, 10, 10, { type: 'ellipse', lockAspect: true }));
    const w = alignDoc(d, ['a', 'b', 'e'], 'match-w', getSym);
    expect([sh(w, 'b').w, sh(w, 'b').h, sh(w, 'b').x]).toEqual([40, 30, 100]);
    expect([sh(w, 'e').w, sh(w, 'e').h]).toEqual([40, 40]);
    const z = alignDoc(d, ['b', 'a'], 'match-size', getSym);
    expect([sh(z, 'a').w, sh(z, 'a').h]).toEqual([60, 30]);
  });
  it('components move with their wires, keep the grid, are never resized; mounted parts and labels stay', () => {
    let doc = withShapes(box('s', 3, 7, 40, 20));
    const r = createComponent(doc, getSym('resistor_us'), { x: 200, y: 100 });
    doc = addComponent(doc, r, getSym('resistor_us'));
    const [p] = pinWorldPositions(r, getSym('resistor_us'));
    doc = commitWirePath(doc, [p, { x: p.x - 50, y: p.y }]).doc;
    doc = { ...doc, texts: [{ id: 'L', kind: 'label', x: 0, y: 300, text: 'NET' } as never] };
    const out = alignDoc(doc, ['s', r.id, 'L'], 'left', getSym, 10);
    const c = out.components[0];
    expect(c.x % 10).toBe(0);
    expect(c.x).toBeLessThan(200);
    const [q] = pinWorldPositions(c, getSym('resistor_us'));
    expect(out.wires.some((w) => (w.a.x === q.x && w.a.y === q.y) || (w.b.x === q.x && w.b.y === q.y))).toBe(true);
    expect(out.texts[0]).toEqual(doc.texts[0]);
    expect(alignUnits(doc, ['s', r.id, 'L'], getSym).skipped).toBe(1);
    const mounted = { ...doc, components: doc.components.map((k) => ({ ...k, mount: { board: 'x', hole: 'A1' } })) };
    expect(alignUnits(mounted, ['s', r.id], getSym)).toMatchObject({ skipped: 1 });
  });
});
