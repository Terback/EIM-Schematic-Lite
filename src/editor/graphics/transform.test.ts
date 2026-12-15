// v0.9.5: graphic rotation handle and resize geometry (arrowheads on their paths, artwork = box).
import { beforeEach, describe, expect, it } from 'vitest';
import { arcSegs, arrowAlong, bezPoint, fitArrow, lineSeg, quadSeg, type Cubic, type SpineBox } from './arrowPath';
import { GRAPHIC_BY_ID, GRAPHIC_TEMPLATES, drawTemplate } from './templates';
import { createGraphic } from './create';
import {
  hasRotateHandle,
  hitShape,
  resizeShape,
  rotateHandlePos,
  rotationToward,
  shapeBounds,
  shapeBox,
  shapeCenter,
  toWorld,
  type ShapeHandle,
} from '../geometry/shapes';
import { renderShape } from '../renderer/shapeRender';
import { useEditor } from '../../store/editorStore';
import { emptyDoc, rotateItems } from '../tools/docOps';
import * as A from '../actions';

const curved = (b: SpineBox): Cubic[] => [quadSeg([b.x0, b.y1], [b.x0 + (b.x1 - b.x0) * 0.45, 2 * b.y0 - b.y1], [b.x1, b.y1])];
const uturn = (b: SpineBox): Cubic[] => {
  const rx = (b.x1 - b.x0) / 2;
  const ry = Math.min(rx, (b.y1 - b.y0) * 0.75);
  return [lineSeg([b.x0, b.y1], [b.x0, b.y0 + ry]), ...arcSegs(b.x0 + rx, b.y0 + ry, rx, ry, 180, 360), lineSeg([b.x1, b.y0 + ry], [b.x1, b.y1])];
};

/** Distance from p to the line through a along unit u, and the position along it. */
function axis(p: [number, number], a: [number, number], u: [number, number]) {
  const dx = p[0] - a[0];
  const dy = p[1] - a[1];
  return { along: dx * u[0] + dy * u[1], off: Math.abs(dx * u[1] - dy * u[0]) };
}

describe('arrow geometry (v0.9.5)', () => {
  const SIZES: [number, number][] = [[90, 50], [270, 50], [90, 150], [180, 30], [54, 100], [40, 40], [400, 400]];

  it('the painted arrow fills the box exactly, at any stretch', () => {
    for (const sp of [curved, uturn]) {
      for (const [w, h] of SIZES) {
        const g = fitArrow(w, h, sp, 5, 16, 17.6);
        expect(g.bounds.x0, `${w}x${h}`).toBeCloseTo(0, 1);
        expect(g.bounds.y0, `${w}x${h}`).toBeCloseTo(0, 1);
        expect(g.bounds.x1, `${w}x${h}`).toBeCloseTo(w, 1);
        expect(g.bounds.y1, `${w}x${h}`).toBeCloseTo(h, 1);
      }
    }
  });

  it('the head tip is the path end and the shaft ends on the head axis, under the head', () => {
    for (const sp of [curved, uturn]) {
      for (const [w, h] of SIZES) {
        const g = fitArrow(w, h, sp, 5, 16, 17.6);
        const [tip, b1, b2] = g.head;
        const base: [number, number] = [(b1[0] + b2[0]) / 2, (b1[1] + b2[1]) / 2];
        const len = Math.hypot(tip[0] - base[0], tip[1] - base[1]);
        const u: [number, number] = [(tip[0] - base[0]) / len, (tip[1] - base[1]) / len];
        const last = g.shaft[g.shaft.length - 1];
        const end = last[3];
        const a = axis(end, base, u);
        // The shaft stops inside the head (between base and tip), close to its axis.
        expect(a.along, `${w}x${h}`).toBeGreaterThan(0);
        expect(a.along, `${w}x${h}`).toBeLessThan(len);
        const halfWidthThere = (Math.hypot(b1[0] - b2[0], b1[1] - b2[1]) / 2) * (1 - a.along / len);
        expect(a.off + 2.5, `${w}x${h} shaft edge inside head`).toBeLessThanOrEqual(halfWidthThere + 0.01);
        // The head points along the path's own last stretch (not a fixed direction).
        const seg = g.shaft[g.shaft.length - 1];
        const t = bezPoint(seg, 0.5);
        expect(axis(t, base, u).along).toBeLessThan(a.along);
      }
    }
  });

  it('a short path keeps a proportionate head (never longer than the path)', () => {
    const g = arrowAlong([lineSeg([0, 0], [10, 0])], 2, 16, 18);
    expect(g.head[0]).toEqual([10, 0]);
    expect(g.head[1][0]).toBeGreaterThanOrEqual(0);
  });
});

describe('graphic artwork stays inside its box (v0.9.5)', () => {
  // Painted extent of simple markup: every coordinate pair in points / path data, plus half the
  // largest stroke width; a rough but conservative check of what the browser audit measures.
  function extent(svg: string) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const m of svg.matchAll(/points="([^"]+)"/g)) {
      for (const p of m[1].trim().split(/\s+/)) {
        const [x, y] = p.split(',').map(Number);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
    }
    return { x0, y0, x1, y1 };
  }
  it('every stroke arrow fills its box, also stretched and with other shaft / head sizes', () => {
    const ids = ['arrow-curved', 'arrow-s-curve', 'arrow-elbow', 'arrow-u-turn', 'arrow-rotate-cw', 'arrow-rotate-ccw'];
    for (const id of ids) {
      const t = GRAPHIC_BY_ID[id];
      for (const [kx, ky] of [[1, 1], [3, 1], [1, 3], [2, 0.6]]) {
        if (t.lockAspect && kx !== ky) continue;
        for (const [shaft, head] of [[t.arrow!.shaft, t.arrow!.head], [12, 30]]) {
          const w = t.w * kx;
          const h = t.h * ky;
          const svg = drawTemplate(t, { w, h, F: ' fill="#e53935"', S: ' stroke="none"', ink: '#e53935', sw: 1.5, dash: null, shaft, head });
          const e = extent(svg);
          // The head polygon never leaves the box.
          expect(e.x0, id).toBeGreaterThanOrEqual(-0.05);
          expect(e.y0, id).toBeGreaterThanOrEqual(-0.05);
          expect(e.x1, id).toBeLessThanOrEqual(w + 0.05);
          expect(e.y1, id).toBeLessThanOrEqual(h + 0.05);
        }
      }
    }
  });
  it('outlined templates draw inset by half their outline', () => {
    const t = GRAPHIC_BY_ID['arrow-block'];
    const svg = drawTemplate(t, { w: 90, h: 36, F: ' fill="#e53935"', S: ' stroke="#000000" stroke-width="6"', ink: '#e53935', sw: 6, dash: null, shaft: 14, head: 26 });
    expect(svg.startsWith('<g transform="translate(3 3)">')).toBe(true);
    const e = extent(svg);
    expect(e.x0).toBeCloseTo(0);
    expect(e.x1).toBeCloseTo(84);
    expect(e.y1).toBeCloseTo(30);
    // Without an outline nothing changes.
    expect(drawTemplate(t, { w: 90, h: 36, F: ' fill="#e53935"', S: ' stroke="none"', ink: '#e53935', sw: 6, dash: null, shaft: 14, head: 26 })).toBe(
      t.draw({ w: 90, h: 36, F: ' fill="#e53935"', S: ' stroke="none"', ink: '#e53935', sw: 6, dash: null, shaft: 14, head: 26 }),
    );
  });
  it('selection, export bounds, layout box and hit area of a graphic are its box', () => {
    for (const t of GRAPHIC_TEMPLATES) {
      const s = { ...createGraphic(t, { x: 100, y: 100 }, 'g', 1), stroke: '#000000', strokeWidth: 6 };
      expect(shapeBounds(s), t.id).toEqual(shapeBox(s));
      expect(hitShape(s, { x: s.x + 1, y: s.y + 1 }, 0)).toBe(true);
      expect(hitShape(s, { x: s.x - 2, y: s.y - 2 }, 0)).toBe(false);
    }
  });
});

describe('resizing and rotating together (v0.9.5)', () => {
  const tpl = GRAPHIC_BY_ID['arrow-curved'];
  it('resizing a rotated graphic keeps the opposite edge fixed in its own frame', () => {
    const s = { ...createGraphic(tpl, { x: 0, y: 0 }, 'g', 1), rotation: 90 };
    const h: ShapeHandle = { kind: 'box', hx: 1, hy: 0 };
    // Local right edge points down on screen at 90°: drag it 60 units further down.
    const r = resizeShape(s, h, { x: 0, y: s.w / 2 + 60 });
    expect(r.w).toBeCloseTo(s.w + 60);
    expect(r.h).toBeCloseTo(s.h);
    expect(r.rotation).toBe(90);
    // The left (fixed) edge midpoint stays at the same world point.
    const fixed = (x: typeof s) => toWorld(x, { x: -x.w / 2, y: 0 });
    expect(fixed(r).x).toBeCloseTo(fixed(s).x);
    expect(fixed(r).y).toBeCloseTo(fixed(s).y);
  });
  it('locked aspect templates keep their proportions on side and corner handles', () => {
    const s = createGraphic(GRAPHIC_BY_ID['arrow-rotate-cw'], { x: 0, y: 0 }, 'g', 1);
    for (const [hx, hy] of [[1, 0], [0, 1], [1, 1]] as const) {
      const r = resizeShape(s, { kind: 'box', hx, hy }, { x: 100, y: 100 });
      expect(r.w).toBeCloseTo(r.h);
    }
  });
});

describe('rotation handle (v0.9.5)', () => {
  const tpl = GRAPHIC_BY_ID['arrow-curved'];
  it('only library graphics have one; it sits above the top edge in the shape frame', () => {
    const s = createGraphic(tpl, { x: 100, y: 100 }, 'g', 1);
    expect(hasRotateHandle(s)).toBe(true);
    expect(hasRotateHandle({ ...s, type: 'rect' })).toBe(false);
    expect(rotateHandlePos(s, 20)).toEqual({ x: 100, y: 100 - s.h / 2 - 20 });
    const r = rotateHandlePos({ ...s, rotation: 90 }, 20);
    expect(r.x).toBeCloseTo(100 + s.h / 2 + 20);
    expect(r.y).toBeCloseTo(100);
  });
  it('angle from the centre to the pointer, whole degrees, right angles caught, Shift = 15° steps', () => {
    const s = createGraphic(tpl, { x: 0, y: 0 }, 'g', 1);
    expect(rotationToward(s, { x: 0, y: -50 })).toBe(0);
    expect(rotationToward(s, { x: 50, y: 0 })).toBe(90);
    expect(rotationToward(s, { x: 0, y: 50 })).toBe(180);
    expect(rotationToward(s, { x: -50, y: 0 })).toBe(270);
    expect(rotationToward(s, { x: 50, y: -50 })).toBe(45);
    expect(rotationToward(s, { x: 50, y: -2 })).toBe(90);
    const a = (deg: number) => ({ x: Math.sin((deg * Math.PI) / 180) * 50, y: -Math.cos((deg * Math.PI) / 180) * 50 });
    expect(rotationToward(s, a(37.4))).toBe(37);
    expect(rotationToward(s, a(37.4), 15)).toBe(30);
    expect(rotationToward(s, a(-20), 15)).toBe(345);
  });

  beforeEach(() => {
    useEditor.setState({ doc: emptyDoc(), selection: [], tool: { kind: 'select' }, past: [], future: [] });
  });
  it('drag: turns about the centre, one undo step, Esc restores; Properties read the same value', () => {
    const s0 = createGraphic(tpl, { x: 200, y: 200 }, 'g1', 1);
    useEditor.getState().commit({ ...emptyDoc(), shapes: [s0] });
    useEditor.getState().setSelection(['g1']);
    const st = () => useEditor.getState();
    const hp = rotateHandlePos(s0, 22 / st().view.zoom);
    expect(A.rotateHandleAt(hp, 3)).toBe('g1');
    A.startRotate('g1');
    A.updateRotate({ x: 300, y: 200 });
    A.updateRotate({ x: 200, y: 300 });
    A.finishRotate();
    const s1 = st().doc.shapes[0];
    expect(s1.rotation).toBe(180);
    expect(shapeCenter(s1)).toEqual(shapeCenter(s0));
    expect({ w: s1.w, h: s1.h }).toEqual({ w: s0.w, h: s0.h });
    st().undo();
    expect(st().doc.shapes[0].rotation).toBe(0);
    // Esc cancels a drag in progress.
    A.startRotate('g1');
    A.updateRotate({ x: 300, y: 200 });
    expect(st().doc.shapes[0].rotation).toBe(90);
    A.escape();
    expect(st().doc.shapes[0].rotation).toBe(0);
    expect(st().tool.kind).toBe('select');
  });
  it('R still turns a graphic 90° about its own centre', () => {
    const s0 = createGraphic(tpl, { x: 205, y: 203 }, 'g1', 1);
    const doc = rotateItems({ ...emptyDoc(), shapes: [{ ...s0, rotation: 30 }] }, new Set(['g1']), shapeCenter(s0));
    expect(doc.shapes[0].rotation).toBe(300);
    expect(shapeCenter(doc.shapes[0])).toEqual(shapeCenter(s0));
  });
  it('rendering rotates the artwork about the box centre (canvas and export share it)', () => {
    const s = { ...createGraphic(tpl, { x: 100, y: 100 }, 'g1', 1), rotation: 33 };
    expect(renderShape(s, 'Arial', false)).toContain('transform="rotate(33 100 100)"');
  });
});
