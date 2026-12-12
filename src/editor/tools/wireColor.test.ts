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
  extractClipboard,
  mirrorItems,
  normalizeAfterEdit,
  pasteClipboard,
  rotateItems,
  setWireColor,
  splitWiresAt,
  translateItems,
} from './docOps';

const getSym = (id: string) => resolveSymbol(id);
const P = (x: number, y: number): Point => ({ x, y });
const RED = '#e53935';
const BLUE = '#1e88e5';
const draw = (doc: SchematicDoc, color: string | undefined, ...pts: Point[]) => commitWirePath(doc, pts, color).doc;
const colors = (doc: SchematicDoc) => doc.wires.map((w) => w.color ?? 'default');
const dots = (doc: SchematicDoc) => autoJunctionPoints(doc, getSym).map(pointKey).sort();
const theme = THEMES.monochrome;

describe('wire colours: data', () => {
  it('new wires take the active drawing colour; default draws stay uncoloured', () => {
    const doc = draw(emptyDoc(), RED, P(0, 0), P(50, 0), P(50, 50));
    expect(colors(doc)).toEqual([RED, RED]);
    const plain = draw(emptyDoc(), undefined, P(0, 0), P(50, 0));
    expect('color' in plain.wires[0]).toBe(false);
  });

  it('setWireColor changes only the given wires and reset removes the property', () => {
    let doc = draw(emptyDoc(), undefined, P(0, 0), P(50, 0), P(50, 50));
    const [a, b] = doc.wires;
    doc = setWireColor(doc, [a.id], BLUE);
    expect(colors(doc)).toEqual([BLUE, 'default']);
    doc = setWireColor(doc, [a.id, b.id], RED);
    expect(colors(doc)).toEqual([RED, RED]);
    doc = setWireColor(doc, [a.id], undefined);
    expect('color' in doc.wires[0]).toBe(false);
    expect(setWireColor(doc, [b.id], RED)).toBe(doc); // no-op returns the same doc
  });

  it('split pieces inherit the colour (T-junction and J)', () => {
    let doc = draw(emptyDoc(), RED, P(0, 0), P(100, 0));
    doc = draw(doc, BLUE, P(50, -50), P(50, 0));
    expect(doc.wires).toHaveLength(3);
    expect(doc.wires.filter((w) => w.a.y === 0 && w.b.y === 0).every((w) => w.color === RED)).toBe(true);
    let cross = draw(emptyDoc(), RED, P(0, 0), P(100, 0));
    cross = draw(cross, BLUE, P(50, -50), P(50, 50));
    cross = connectAt(cross, P(50, 0));
    expect(cross.wires).toHaveLength(4);
    expect(cross.wires.filter((w) => w.a.y === w.b.y).map((w) => w.color)).toEqual([RED, RED]);
    expect(cross.wires.filter((w) => w.a.x === w.b.x).map((w) => w.color)).toEqual([BLUE, BLUE]);
    expect(splitWiresAt(cross, [P(25, 0)]).wires.filter((w) => w.a.y === 0 && w.b.y === 0).every((w) => w.color === RED)).toBe(true);
  });

  it('deleting a branch only re-joins collinear halves of the same colour', () => {
    let doc = draw(emptyDoc(), RED, P(0, 0), P(100, 0));
    doc = draw(doc, undefined, P(50, -50), P(50, 0));
    const stem = doc.wires.find((w) => w.a.x === 50 && w.b.x === 50)!;
    const merged = deleteItems(doc, [stem.id], getSym);
    expect(merged.wires).toHaveLength(1);
    expect(merged.wires[0].color).toBe(RED);

    // Bar halves with different colours stay separate.
    const half = doc.wires.find((w) => w.a.y === 0 && w.b.y === 0 && Math.max(w.a.x, w.b.x) === 100)!;
    const mixed = setWireColor(doc, [half.id], BLUE);
    const kept = deleteItems(mixed, [stem.id], getSym);
    expect(kept.wires).toHaveLength(2);
    expect(kept.wires.map((w) => w.color).sort()).toEqual([BLUE, RED].sort());
    expect(dots(kept)).toEqual([]); // two ends only: no junction dot from colour
  });

  it('rubber-band elbows inserted while dragging inherit the source wire colour', () => {
    const r = createComponent(emptyDoc(), getSym('resistor_us'), P(0, 0));
    let doc = addComponent(emptyDoc(), r, getSym('resistor_us'));
    const [pin] = pinWorldPositions(r, getSym('resistor_us'));
    doc = draw(doc, RED, pin, P(pin.x - 60, pin.y));
    const moved = normalizeAfterEdit(doc, dragItems(doc, new Set([r.id]), P(0, 30), getSym));
    expect(moved.wires.length).toBeGreaterThan(1);
    expect(moved.wires.every((w) => w.color === RED)).toBe(true);
  });

  it('move, rotate, mirror and copy/paste keep colours', () => {
    let doc = draw(emptyDoc(), RED, P(0, 0), P(50, 0));
    doc = draw(doc, BLUE, P(0, 20), P(50, 20));
    const ids = new Set(doc.wires.map((w) => w.id));
    expect(colors(translateItems(doc, ids, P(10, 10)))).toEqual([RED, BLUE]);
    expect(colors(rotateItems(doc, ids, P(0, 0)))).toEqual([RED, BLUE]);
    expect(colors(mirrorItems(doc, ids, P(0, 0), 'x'))).toEqual([RED, BLUE]);
    const pasted = pasteClipboard(doc, extractClipboard(doc, ids), P(0, 100), getSym).doc;
    expect(colors(pasted)).toEqual([RED, BLUE, RED, BLUE]);
  });

  it('colour never changes connectivity or junction detection', () => {
    let plain = draw(emptyDoc(), undefined, P(0, 0), P(100, 0));
    plain = draw(plain, undefined, P(50, -50), P(50, 0));
    let col = draw(emptyDoc(), RED, P(0, 0), P(100, 0));
    col = draw(col, BLUE, P(50, -50), P(50, 0));
    expect(dots(col)).toEqual(dots(plain));
    expect(col.wires).toHaveLength(plain.wires.length);
    // Plain crossing in two colours: still no connection.
    let x = draw(emptyDoc(), RED, P(0, 0), P(100, 0));
    x = draw(x, BLUE, P(50, -50), P(50, 50));
    expect(dots(x)).toEqual([]);
    expect(x.wires).toHaveLength(2);
  });

  it('save/load round-trips colours and rejects invalid values; old files load unchanged', () => {
    let doc = draw(emptyDoc(), RED, P(0, 0), P(50, 0));
    doc = draw(doc, undefined, P(0, 20), P(50, 20));
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(colors(back)).toEqual([RED, 'default']);

    const raw = JSON.parse(serializeProject(doc, DEFAULT_SETTINGS, null));
    raw.wires[0].color = 'url(javascript:alert(1))';
    raw.wires[1].color = '#ABCDEF';
    const parsed = parseProject(JSON.stringify(raw)).doc;
    expect(colors(parsed)).toEqual(['default', '#abcdef']);

    delete raw.wires[1].color;
    const legacy = parseProject(JSON.stringify(raw)).doc;
    expect(legacy.wires.every((w) => !('color' in w))).toBe(true);
  });
});

describe('wire colours: rendering', () => {
  const render = (doc: SchematicDoc) => renderScene(doc, { theme, getSym });
  const circles = (svg: string) => [...svg.matchAll(/<circle [^>]*>/g)].map((m) => m[0]);

  it('coloured wires get their own stroke; default wires inherit the theme', () => {
    let doc = draw(emptyDoc(), RED, P(0, 0), P(50, 0));
    doc = draw(doc, undefined, P(0, 20), P(50, 20));
    const svg = render(doc);
    expect(svg).toContain(`stroke="${RED}"`);
    expect(svg.match(/<line [^>]*>/g)!.filter((l) => l.includes('stroke=')).length).toBe(1);
  });

  it('junction dot: shared custom colour, mixed → theme, none → theme', () => {
    let same = draw(emptyDoc(), RED, P(0, 0), P(100, 0));
    same = draw(same, RED, P(50, -50), P(50, 0));
    expect(circles(render(same))).toEqual([expect.stringContaining(`fill="${RED}"`)]);

    let mixed = draw(emptyDoc(), RED, P(0, 0), P(100, 0));
    mixed = draw(mixed, BLUE, P(50, -50), P(50, 0));
    const m = circles(render(mixed));
    expect(m).toHaveLength(1);
    expect(m[0]).not.toContain('fill=');

    let partial = draw(emptyDoc(), RED, P(0, 0), P(100, 0));
    partial = draw(partial, undefined, P(50, -50), P(50, 0));
    expect(circles(render(partial))[0]).not.toContain('fill=');

    let none = draw(emptyDoc(), undefined, P(0, 0), P(100, 0));
    none = draw(none, undefined, P(50, -50), P(50, 0));
    expect(circles(render(none))[0]).not.toContain('fill=');
  });

  it('explicit J junction takes the shared colour too', () => {
    let doc = draw(emptyDoc(), BLUE, P(0, 0), P(100, 0));
    doc = draw(doc, BLUE, P(50, -50), P(50, 50));
    doc = connectAt(doc, P(50, 0));
    const dotsOut = junctionDots(doc, getSym);
    expect(dotsOut).toHaveLength(1);
    expect(dotsOut[0].color).toBe(BLUE);
    expect(samePoint(dotsOut[0].p, P(50, 0))).toBe(true);
  });
});
