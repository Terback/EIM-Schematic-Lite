import { describe, expect, it } from 'vitest';
import type { Point, SchematicDoc } from '../../types';
import { resolveSymbol } from '../../library/registry';
import { componentBodyRect, componentLabels, pinWorldPositions } from '../geometry/bounds';
import { orientPoint, inverseOrientPoint, orientTransform } from '../geometry/orientation';
import { samePoint } from '../geometry/snap';
import { renderScene } from '../renderer/scene';
import { THEMES } from '../renderer/themes';
import { parseProject, serializeProject } from '../../persistence/serialize';
import { DEFAULT_SETTINGS } from '../../store/editorStore';
import {
  addComponent,
  commitWirePath,
  createComponent,
  emptyDoc,
  labelLocalFromWorld,
  normScale,
  rotateItems,
  scaleComponents,
} from './docOps';

const getSym = (id: string) => resolveSymbol(id);
const R = getSym('resistor_us');
const P = (x: number, y: number): Point => ({ x, y });

function resistorWithWires(): { doc: SchematicDoc; id: string } {
  const c = createComponent(emptyDoc(), R, P(0, 0));
  let doc = addComponent(emptyDoc(), c, R);
  const [p1, p2] = pinWorldPositions(c, R);
  doc = commitWirePath(doc, [p1, P(p1.x - 60, p1.y)]).doc;
  doc = commitWirePath(doc, [p2, P(p2.x + 60, p2.y), P(p2.x + 60, p2.y + 40)]).doc;
  return { doc, id: c.id };
}

describe('component resizing', () => {
  it('orientation math scales first and inverts exactly', () => {
    const o = { rotation: 90 as const, mirror: true, scale: 2 };
    const p = P(10, -5);
    expect(inverseOrientPoint(orientPoint(p, o), o)).toEqual(p);
    expect(orientTransform({ ...o, x: 5, y: 6 })).toBe('translate(5 6) rotate(-90) scale(-1 1) scale(2)');
    expect(orientTransform({ rotation: 0, mirror: false, x: 0, y: 0 })).toBe('translate(0 0)');
  });

  it('pins, body and label anchors scale around the origin; aspect ratio is kept', () => {
    const { doc, id } = resistorWithWires();
    const c = doc.components[0];
    const big = scaleComponents(doc, [id], 2, getSym).components[0];
    expect(big.scale).toBe(2);
    const before = pinWorldPositions(c, R);
    const after = pinWorldPositions(big, R);
    after.forEach((p, i) => expect(p).toEqual({ x: before[i].x * 2, y: before[i].y * 2 }));
    const r1 = componentBodyRect(c, R);
    const r2 = componentBodyRect(big, R);
    expect(r2.w / r1.w).toBeCloseTo(2);
    expect(r2.h / r1.h).toBeCloseTo(2);
    const l1 = componentLabels(c, R).find((l) => l.kind === 'ref')!;
    const l2 = componentLabels(big, R).find((l) => l.kind === 'ref')!;
    expect(l2.y).toBeCloseTo(l1.y * 2);
  });

  it('attached wires follow the pins and stay orthogonal', () => {
    const { doc, id } = resistorWithWires();
    for (const s of [2, 0.5, 1.5]) {
      const out = scaleComponents(doc, [id], s, getSym);
      const pins = pinWorldPositions(out.components[0], R);
      for (const p of pins) expect(out.wires.some((w) => samePoint(w.a, p) || samePoint(w.b, p)), `scale ${s}`).toBe(true);
      expect(out.wires.every((w) => w.a.x === w.b.x || w.a.y === w.b.y)).toBe(true);
    }
  });

  it('resetting to 100 % restores the original pins and removes the property', () => {
    const { doc, id } = resistorWithWires();
    const big = scaleComponents(doc, [id], 2, getSym);
    const back = scaleComponents(big, [id], 1, getSym);
    expect('scale' in back.components[0]).toBe(false);
    expect(pinWorldPositions(back.components[0], R)).toEqual(pinWorldPositions(doc.components[0], R));
  });

  it('clamps and normalises sizes', () => {
    expect(normScale(100)).toBe(8);
    expect(normScale(0.01)).toBe(0.25);
    expect(normScale(NaN)).toBe(1);
    expect(normScale(-2)).toBe(1);
  });

  it('rotation keeps the size; save/load round-trips it; bad values are clamped', () => {
    const { doc, id } = resistorWithWires();
    const big = scaleComponents(doc, [id], 1.5, getSym);
    expect(rotateItems(big, new Set([id]), P(0, 0)).components[0].scale).toBe(1.5);
    const back = parseProject(serializeProject(big, DEFAULT_SETTINGS, null)).doc;
    expect(back.components[0].scale).toBe(1.5);
    const raw = JSON.parse(serializeProject(big, DEFAULT_SETTINGS, null));
    raw.components[0].scale = 1e9;
    expect(parseProject(JSON.stringify(raw)).doc.components[0].scale).toBe(8);
    raw.components[0].scale = 'big';
    expect(parseProject(JSON.stringify(raw)).doc.components[0].scale).toBeUndefined();
  });

  it('renders with a scale transform; dragged label positions stay in symbol-local units', () => {
    const { doc, id } = resistorWithWires();
    const big = scaleComponents(doc, [id], 2, getSym);
    expect(renderScene(big, { theme: THEMES.monochrome, getSym })).toContain('scale(2)');
    const c = big.components[0];
    expect(labelLocalFromWorld(c, P(20, -40))).toEqual(P(10, -20));
  });

  it('optional product label is laid out and can be hidden', () => {
    const { doc } = resistorWithWires();
    const c = doc.components[0];
    expect(componentLabels(c, R).some((l) => l.kind === 'product')).toBe(false);
    const withProduct = { ...c, showProduct: true };
    const l = componentLabels(withProduct, R).find((x) => x.kind === 'product')!;
    expect(l.text).toBe(c.name);
    const back = parseProject(serializeProject({ ...doc, components: [withProduct] }, DEFAULT_SETTINGS, null)).doc;
    expect(back.components[0].showProduct).toBe(true);
  });
});
