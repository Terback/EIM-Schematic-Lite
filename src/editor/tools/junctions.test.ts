import { describe, expect, it } from 'vitest';
import type { Point, SchematicDoc } from '../../types';
import { resolveSymbol } from '../../library/registry';
import { autoJunctionPoints, junctionDots } from '../geometry/junctions';
import { pinWorldPositions } from '../geometry/bounds';
import { pointKey, samePoint } from '../geometry/snap';
import { renderScene } from '../renderer/scene';
import { THEMES } from '../renderer/themes';
import { parseProject, serializeProject } from '../../persistence/serialize';
import { DEFAULT_SETTINGS } from '../../store/editorStore';
import {
  addComponent,
  commitWirePath,
  connectAt,
  createComponent,
  deleteItems,
  dragItems,
  emptyDoc,
  normalizeAfterEdit,
} from './docOps';

const getSym = (id: string) => resolveSymbol(id);
const P = (x: number, y: number): Point => ({ x, y });
const draw = (doc: SchematicDoc, ...pts: Point[]) => commitWirePath(doc, pts).doc;
const dots = (doc: SchematicDoc) => autoJunctionPoints(doc, getSym).map(pointKey).sort();
const isOrtho = (doc: SchematicDoc) => doc.wires.every((w) => w.a.x === w.b.x || w.a.y === w.b.y);
const wireCount = (doc: SchematicDoc) => doc.wires.length;
/** Is p covered by some wire (end or interior)? */
const covered = (doc: SchematicDoc, p: Point) =>
  doc.wires.some((w) => (w.a.x === w.b.x ? w.a.x === p.x && p.y >= Math.min(w.a.y, w.b.y) && p.y <= Math.max(w.a.y, w.b.y) : w.a.y === p.y && p.x >= Math.min(w.a.x, w.b.x) && p.x <= Math.max(w.a.x, w.b.x)));

describe('automatic junction dots', () => {
  it('T: horizontal wire first, then a vertical branch ending on it', () => {
    let doc = draw(emptyDoc(), P(0, 0), P(100, 0));
    doc = draw(doc, P(50, -50), P(50, 0));
    expect(dots(doc)).toEqual(['50,0']);
    expect(wireCount(doc)).toBe(3); // the bar was split at the T
  });

  it('T: vertical wire first, then a horizontal branch ending on it', () => {
    let doc = draw(emptyDoc(), P(0, 0), P(0, 100));
    doc = draw(doc, P(-50, 40), P(0, 40));
    expect(dots(doc)).toEqual(['0,40']);
    expect(wireCount(doc)).toBe(3);
  });

  it('T: a wire started from the middle of an existing segment', () => {
    let doc = draw(emptyDoc(), P(0, 0), P(100, 0));
    doc = draw(doc, P(30, 0), P(30, 60), P(80, 60));
    expect(dots(doc)).toEqual(['30,0']);
  });

  it('T: the main wire drawn through the end of an existing branch', () => {
    let doc = draw(emptyDoc(), P(50, -50), P(50, 0));
    doc = draw(doc, P(0, 0), P(100, 0));
    expect(dots(doc)).toEqual(['50,0']);
    expect(wireCount(doc)).toBe(3);
  });

  it('is independent of drawing order', () => {
    const segs: [Point, Point][] = [
      [P(0, 0), P(100, 0)],
      [P(50, -50), P(50, 0)],
      [P(100, 0), P(100, 80)],
      [P(20, 80), P(100, 80)],
      [P(60, 40), P(60, 120)], // crosses y=80 without an end there: no dot
    ];
    const orders = [
      [0, 1, 2, 3, 4],
      [4, 3, 2, 1, 0],
      [1, 0, 3, 4, 2],
      [2, 4, 0, 3, 1],
    ];
    const results = orders.map((o) => dots(o.reduce((d, i) => draw(d, ...segs[i]), emptyDoc())));
    for (const r of results) expect(r).toEqual(['50,0']);
  });

  it('a two-segment corner has no dot', () => {
    const doc = draw(emptyDoc(), P(0, 0), P(100, 0), P(100, 100));
    expect(dots(doc)).toEqual([]);
  });

  it('two independent wires crossing do not connect', () => {
    let doc = draw(emptyDoc(), P(0, 50), P(100, 50));
    doc = draw(doc, P(50, 0), P(50, 100));
    expect(dots(doc)).toEqual([]);
    expect(wireCount(doc)).toBe(2); // nothing was split
  });

  it('J at a crossing connects all four branches and shows one dot', () => {
    let doc = draw(emptyDoc(), P(0, 50), P(100, 50));
    doc = draw(doc, P(50, 0), P(50, 100));
    doc = connectAt(doc, P(50, 50));
    expect(wireCount(doc)).toBe(4);
    expect(dots(doc)).toEqual(['50,50']);
    expect(doc.junctions).toHaveLength(1);
    // Explicit + automatic at the same place render as a single dot.
    expect(junctionDots(doc, getSym)).toHaveLength(1);
    const svg = renderScene(doc, { theme: THEMES.monochrome, getSym });
    expect(svg.match(/<circle/g)).toHaveLength(1);
  });

  it('a four-way meeting of wire ends shows a dot', () => {
    let doc = draw(emptyDoc(), P(0, 50), P(50, 50));
    doc = draw(doc, P(100, 50), P(50, 50));
    doc = draw(doc, P(50, 0), P(50, 50));
    doc = draw(doc, P(50, 100), P(50, 50));
    expect(dots(doc)).toEqual(['50,50']);
  });

  it('two wires on one pin show a dot; one wire does not', () => {
    const sym = getSym('resistor_us');
    const c = createComponent(emptyDoc(), sym, P(0, 0));
    let doc = addComponent(emptyDoc(), c, sym);
    doc = draw(doc, P(30, 0), P(80, 0));
    expect(dots(doc)).toEqual([]);
    doc = draw(doc, P(30, 0), P(30, 50));
    expect(dots(doc)).toEqual(['30,0']);
  });

  it('never creates zero-length or duplicate segments', () => {
    let doc = draw(emptyDoc(), P(0, 0), P(0, 0), P(50, 0), P(50, 0));
    expect(wireCount(doc)).toBe(1);
    doc = draw(doc, P(0, 0), P(50, 0));
    expect(wireCount(doc)).toBe(1);
  });

  it('dots survive save / load (and so undo/redo, which restore whole docs)', () => {
    let doc = draw(emptyDoc(), P(0, 0), P(100, 0));
    doc = draw(doc, P(50, -50), P(50, 0));
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(dots(back)).toEqual(dots(doc));
  });

  it('legacy files with an unsplit T still show the dot', () => {
    // Older versions never split: a branch simply ends on the middle of another wire.
    const doc: SchematicDoc = {
      ...emptyDoc(),
      wires: [
        { id: 'w1', a: P(0, 0), b: P(100, 0) },
        { id: 'w2', a: P(50, -50), b: P(50, 0) },
      ],
    };
    expect(dots(doc)).toEqual(['50,0']);
  });
});

describe('deleting branches', () => {
  it('removing the stem of a T removes the dot and re-joins the bar', () => {
    let doc = draw(emptyDoc(), P(0, 0), P(100, 0));
    doc = draw(doc, P(50, -50), P(50, 0));
    const stem = doc.wires.find((w) => w.a.x === 50 && w.b.x === 50)!;
    doc = deleteItems(doc, [stem.id], getSym);
    expect(dots(doc)).toEqual([]);
    expect(wireCount(doc)).toBe(1);
    expect(doc.wires[0]).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 100, y: 0 } });
  });

  it('an explicit 4-way junction keeps its dot down to three branches, and goes with its geometry', () => {
    let doc = draw(emptyDoc(), P(0, 50), P(100, 50));
    doc = draw(doc, P(50, 0), P(50, 100));
    doc = connectAt(doc, P(50, 50));
    const arm = (x: number, y: number) => doc.wires.find((w) => samePoint(w.a, P(x, y)) || samePoint(w.b, P(x, y)))!.id;
    doc = deleteItems(doc, [arm(50, 0)], getSym);
    expect(dots(doc)).toEqual(['50,50']);
    expect(doc.junctions).toHaveLength(1);
    // Explicit junction is preserved even at two branches (user placed it).
    doc = deleteItems(doc, [arm(50, 100)], getSym);
    expect(doc.junctions).toHaveLength(1);
    expect(wireCount(doc)).toBe(2); // not merged across an explicit junction
    // Once nothing touches it any more, it is removed.
    doc = deleteItems(doc, doc.wires.map((w) => w.id), getSym);
    expect(doc.junctions).toHaveLength(0);
  });
});

describe('dragging keeps junctions', () => {
  /** Bar (0,0)–(100,0), stem up from (50,0) to a resistor pin at (50,-50). */
  function tee() {
    const sym = getSym('resistor_us');
    const c = createComponent(emptyDoc(), sym, P(80, -50));
    let doc = addComponent(emptyDoc(), c, sym);
    doc = draw(doc, P(0, 0), P(100, 0));
    doc = draw(doc, P(50, -50), P(50, 0));
    return { doc, c };
  }
  const pinOn = (doc: SchematicDoc, id: string, p: Point) => {
    const c = doc.components.find((x) => x.id === id)!;
    return pinWorldPositions(c, getSym(c.symbolId)).some((q) => samePoint(q, p));
  };

  it('sideways drag slides the T along the bar', () => {
    const { doc, c } = tee();
    const moved = normalizeAfterEdit(doc, dragItems(doc, new Set([c.id]), P(20, 0), getSym));
    expect(dots(moved)).toEqual(['70,0']);
    expect(isOrtho(moved)).toBe(true);
    expect(covered(moved, P(0, 0)) && covered(moved, P(100, 0))).toBe(true);
    expect(pinOn(moved, c.id, P(70, -50))).toBe(true);
  });

  it('vertical drag stretches the stem; the T stays put', () => {
    const { doc, c } = tee();
    const moved = normalizeAfterEdit(doc, dragItems(doc, new Set([c.id]), P(0, -30), getSym));
    expect(dots(moved)).toEqual(['50,0']);
    expect(isOrtho(moved)).toBe(true);
  });

  it('dragging past the end of the bar keeps the T and routes an elbow without overlap', () => {
    const { doc, c } = tee();
    const moved = normalizeAfterEdit(doc, dragItems(doc, new Set([c.id]), P(80, 0), getSym));
    expect(dots(moved)).toEqual(['50,0']);
    expect(isOrtho(moved)).toBe(true);
    // The bar still has exactly its two halves on y = 0.
    expect(moved.wires.filter((w) => w.a.y === 0 && w.b.y === 0)).toHaveLength(2);
  });

  it('an explicit junction on a dragged corner follows it', () => {
    let doc = draw(emptyDoc(), P(0, 0), P(100, 0), P(100, 100));
    doc = connectAt(doc, P(100, 0));
    const first = doc.wires.find((w) => w.a.y === 0 && w.b.y === 0)!;
    const moved = dragItems(doc, new Set([first.id]), P(0, 20), getSym);
    expect(moved.junctions[0]).toMatchObject({ x: 100, y: 20 });
  });
});
