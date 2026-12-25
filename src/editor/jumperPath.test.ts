// v0.9.3: flexible jumper wires (angled / free curve routing, bend points, connector angles).
import { describe, expect, it } from 'vitest';
import type { ComponentInstance, SchematicDoc, Wire } from '../types';
import { resolveSymbol } from '../library/registry';
import {
  CONNECTOR_BACK,
  MAX_BEND_POINTS,
  TRIM,
  angleVector,
  distToPolyline,
  isFlexible,
  jumperShape,
  mapWire,
  normAngle,
  orthogonalize,
  roundedPath,
  snapAngle,
  vectorAngle,
  wireCenterline,
} from './geometry/jumperPath';
import { inWireInterior, junctionDots } from './geometry/junctions';
import { boxSelect, hitTest } from './geometry/hitTest';
import { docBounds, pinWorldPositions } from './geometry/bounds';
import { rotateAround } from './geometry/orientation';
import { jumperRuns } from './renderer/jumperRender';
import { renderScene } from './renderer/scene';
import { THEMES } from './renderer/themes';
import { buildExportSvg } from '../export/exporters';
import { parseProject, serializeProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';
import {
  cleanWires,
  commitFlexibleWire,
  commitWirePath,
  createComponent,
  dragItems,
  emptyDoc,
  extractClipboard,
  mergeCollinearAt,
  pasteClipboard,
  rotateItems,
  splitWiresAt,
  translateItems,
} from './tools/docOps';
import { applyWireStyleIds, currentWireStyle, wireChainIds } from './tools/wireStyle';
import { layerUnits } from './geometry/layerOrder';

const getSym = (id: string) => resolveSymbol(id);
const P = (x: number, y: number) => ({ x, y });
const J = (id: string, a: [number, number], b: [number, number], extra: Partial<Wire> = {}): Wire => ({
  id,
  a: P(a[0], a[1]),
  b: P(b[0], b[1]),
  style: 'jumper',
  ...extra,
});
const docOf = (wires: Wire[], components: ComponentInstance[] = []): SchematicDoc => ({ ...emptyDoc(), wires, components });
/** A curve from (0,0) to (200,0) bending up through (100,-80). */
const curve = (extra: Partial<Wire> = {}) => J('f', [0, 0], [200, 0], { route: 'curve', via: [P(100, -80)], ...extra });

describe('angles', () => {
  it('measures counter-clockwise from +x on a y-down screen', () => {
    expect(angleVector(0).x).toBeCloseTo(1);
    expect(angleVector(90).y).toBeCloseTo(-1);
    expect(vectorAngle(P(0, -1))).toBe(90);
    expect(vectorAngle(P(-1, 0))).toBe(180);
    expect(normAngle(-30)).toBe(330);
    expect(normAngle(720)).toBe(0);
    expect(normAngle('45')).toBeUndefined();
    expect(normAngle(Number.NaN)).toBeUndefined();
  });

  it('snaps a leg to 15° steps keeping its length', () => {
    const q = snapAngle(P(0, 0), P(100, -52)); // ~27.5° → 30°
    expect(vectorAngle(q)).toBe(30);
    expect(Math.hypot(q.x, q.y)).toBeCloseTo(Math.hypot(100, 52));
  });
});

describe('jumper shape', () => {
  it('draws orthogonal runs without manual angles exactly as before', () => {
    const pts = [P(0, 0), P(50, 0), P(50, 50)];
    const s = jumperShape({ points: pts, route: 'orthogonal', radius: 6, start: 'male', end: 'clip' });
    expect(s.d).toBe(roundedPath(pts, 6, TRIM.male, TRIM.clip));
    expect(s.startDir).toEqual({ x: -1, y: 0 });
  });

  it('turns a manual connector about its contact and runs the wire out of its back', () => {
    const s = jumperShape({ points: [P(0, 0), P(100, 0)], route: 'angled', radius: 6, start: 'male', end: 'none', startAngle: 90 });
    // The connector points up into its contact (0,0); the wire leaves it downwards.
    expect(s.startDir.x).toBeCloseTo(0);
    expect(s.startDir.y).toBeCloseTo(-1);
    expect(s.d.startsWith(`M0 ${TRIM.male}`)).toBe(true);
    // V2.1.11: straight along the axis to the connector's back, the rounded turn only behind it.
    expect(s.d).toContain(`L0 ${CONNECTOR_BACK.male}Q0 ${CONNECTOR_BACK.male + 6}`);
  });

  it('draws a free curve as cubic Béziers passing through its bend points', () => {
    const s = jumperShape({ points: [P(0, 0), P(100, -80), P(200, 0)], route: 'curve', radius: 6, start: 'none', end: 'none' });
    expect(s.d).toMatch(/^M0 0C/);
    expect((s.d.match(/C/g) ?? []).length).toBe(2);
    expect(distToPolyline(P(100, -80), s.samples)).toBeLessThan(0.01);
    expect(s.samples[s.samples.length - 1]).toEqual(P(200, 0));
  });

  it('keeps a manual end tangent-continuous with its connector', () => {
    const s = jumperShape({ points: [P(0, 0), P(200, 0)], route: 'curve', radius: 6, start: 'none', end: 'female', endAngle: 270 });
    // The end connector points down into (200,0): its back is above, the wire arrives from above.
    const back = CONNECTOR_BACK.female;
    expect(s.d).toContain(`200 ${-back}L200 ${-TRIM.female}`);
  });

  it('orthogonalizes bend points for the conversion back to segments', () => {
    expect(orthogonalize([P(0, 0), P(50, -30), P(100, 0)])).toEqual([P(0, 0), P(50, 0), P(50, -30), P(100, -30), P(100, 0)]);
    expect(orthogonalize([P(0, 0), P(50, 0), P(100, 0)])).toEqual([P(0, 0), P(100, 0)]);
  });
});

describe('connectivity', () => {
  it('connects a flexible wire only at its ends', () => {
    const f = J('f', [0, 0], [100, 0], { route: 'angled' });
    expect(isFlexible(f)).toBe(true);
    expect(inWireInterior(f, P(50, 0))).toBe(false);
    expect(splitWiresAt(docOf([f]), [P(50, 0)]).wires).toHaveLength(1);
    // A schematic wire ending on its leg does not split it; one ending at its end attaches.
    const leg = commitWirePath(docOf([f]), [P(50, 50), P(50, 0)]).doc;
    expect(leg.wires.find((w) => w.id === 'f')).toEqual(f);
    expect(junctionDots(leg, getSym)).toHaveLength(0);
  });

  it('commits a drawn flexible wire as one object whose ends split the wires they land in', () => {
    const base = docOf([{ id: 's', a: P(0, 100), b: P(200, 100) }]);
    const r = commitFlexibleWire(base, [P(0, 0), P(60, 40), P(100, 100)], 'curve', '#e53935');
    expect(r.ids).toHaveLength(1);
    const w = r.doc.wires.find((x) => x.id === r.ids[0])!;
    expect(w).toMatchObject({ style: 'jumper', route: 'curve', via: [P(60, 40)], color: '#e53935', a: P(0, 0), b: P(100, 100) });
    expect(r.doc.wires.filter((x) => !x.style)).toHaveLength(2); // the schematic wire was split at (100,100)
    expect(commitFlexibleWire(base, [P(0, 0), P(0, 0)], 'angled').ids).toEqual([]);
  });

  it('never merges or de-duplicates flexible wires away', () => {
    const a = J('a', [0, 0], [50, 0], { route: 'angled' });
    const b = J('b', [50, 0], [100, 0], { route: 'angled' });
    expect(mergeCollinearAt(docOf([a, b]), [P(50, 0)], getSym).wires).toHaveLength(2);
    const c1 = J('c1', [0, 0], [100, 0], { route: 'curve', via: [P(50, -40)] });
    const c2 = J('c2', [0, 0], [100, 0], { route: 'curve', via: [P(50, 40)] });
    expect(cleanWires(docOf([c1, c2])).wires).toHaveLength(2);
  });
});

describe('runs and rendering', () => {
  it('draws each flexible wire as its own run with its own connectors and angles', () => {
    const f = curve({ capA: 'male', capB: 'clip', angleA: 180 });
    const o = J('o', [200, 0], [200, 60]);
    const runs = jumperRuns([f, o]);
    expect(runs).toHaveLength(2);
    const fr = runs.find((r) => r.wires[0].id === 'f')!;
    expect(fr.route).toBe('curve');
    expect(fr.points).toEqual([P(0, 0), P(100, -80), P(200, 0)]);
    expect(fr.start).toBe('male');
    expect(fr.startAngle).toBe(180);
    expect(fr.end).toBeUndefined(); // (200,0) continues into another jumper: no connector there
  });

  it('renders curves and turned connectors in the scene and in exports', () => {
    const doc = docOf([curve({ capA: 'male', angleA: 90 })]);
    const svg = renderScene(doc, { getSym, theme: THEMES.modern, editor: true });
    expect(svg).toMatch(/d="M[^"]*C/);
    expect(svg).toContain('translate(0 0) rotate(-90)'); // contact on the wire end, pointing up
    const out = buildExportSvg(doc, { theme: THEMES.modern, getSym, background: 'white', padding: 20, includeRefImage: false, refImage: null })!.svg;
    expect(out).toMatch(/d="M[^"]*C/);
    expect(out).not.toContain('data-id');
  });

  it('hit-tests along the drawn curve, not the straight chord', () => {
    const doc = docOf([curve()]);
    const top = wireCenterline(doc.wires[0]).reduce((a, b) => (b.y < a.y ? b : a));
    expect(hitTest(doc, top, 3, getSym)).toEqual({ type: 'wire', id: 'f' });
    expect(hitTest(doc, P(100, 0), 3, getSym)).toBeNull();
  });

  it('includes the curve in bounds, box selection and layer units', () => {
    const doc = docOf([curve()]);
    const b = docBounds(doc, getSym)!;
    expect(b.y).toBeLessThan(-40);
    expect(boxSelect(doc, { x: -5, y: -100, w: 210, h: 110 }, false, getSym)).toEqual(['f']);
    expect(boxSelect(doc, { x: -5, y: -5, w: 210, h: 10 }, false, getSym)).toEqual([]);
    expect(layerUnits(doc, getSym)[0].bounds.y).toBeLessThan(-40);
  });
});

describe('transforms', () => {
  it('moves bend points with the wire and turns manual angles with rotations', () => {
    const f = curve({ angleA: 0 });
    const moved = translateItems(docOf([f]), new Set(['f']), P(10, 20)).wires[0];
    expect(moved.via).toEqual([P(110, -60)]);
    expect(moved.angleA).toBe(0);
    const pivot = P(0, 0);
    const rot = rotateItems(docOf([f]), new Set(['f']), pivot).wires[0];
    expect(rot.via).toEqual([rotateAround(P(100, -80), pivot)]);
    expect(rot.angleA).toBe(90);
    expect(mapWire(f, (p) => ({ x: -p.x, y: p.y })).angleA).toBe(180);
  });

  it('keeps routing when an attached part moves (no elbows; only the attached end follows)', () => {
    const r = createComponent(emptyDoc(), getSym('resistor_us'), P(300, 0));
    const doc0 = docOf([], [r]);
    const pin = pinWorldPositions(r, getSym(r.symbolId))[0];
    const f = J('f', [0, 0], [pin.x, pin.y], { route: 'curve', via: [P(100, -80)] });
    const doc = { ...doc0, wires: [f] };
    const out = dragItems(doc, new Set([r.id]), P(0, 40), getSym);
    expect(out.wires).toHaveLength(1);
    expect(out.wires[0].via).toEqual([P(100, -80)]);
    expect(out.wires[0].a).toEqual(P(0, 0));
    expect(out.wires[0].b).toEqual({ x: pin.x, y: pin.y + 40 });
  });

  it('pastes copies with their bend points offset', () => {
    const doc = docOf([curve({ capA: 'male', angleA: 45 })]);
    const r = pasteClipboard(doc, extractClipboard(doc, new Set(['f'])), P(0, 100), getSym);
    const copy = r.doc.wires.find((w) => w.id === r.ids[0])!;
    expect(copy.id).not.toBe('f');
    expect(copy.via).toEqual([P(100, 20)]);
    expect(copy).toMatchObject({ route: 'curve', capA: 'male', angleA: 45 });
  });
});

describe('style conversion', () => {
  const chain = () =>
    docOf([J('a', [0, 0], [50, 0], { capA: 'male' }), J('b', [50, 0], [50, 50]), J('c', [50, 50], [100, 50], { capB: 'clip', angleB: 0 })]);
  const style = (route: 'orthogonal' | 'angled' | 'curve', extra = {}) => ({ jumper: true, width: 3.5, radius: 6, start: 'male' as const, end: 'clip' as const, route, ...extra });

  it('turns an orthogonal run into one flexible wire through its corners, keeping both ends', () => {
    const r = applyWireStyleIds(chain(), ['a', 'b', 'c'], style('curve', { endAngle: 0 }));
    expect(r.doc.wires).toHaveLength(1);
    expect(r.doc.wires[0]).toMatchObject({ id: 'a', a: P(0, 0), b: P(100, 50), via: [P(50, 0), P(50, 50)], route: 'curve', capA: 'male', capB: 'clip', angleB: 0 });
    expect(r.ids).toEqual(['a']);
    expect(currentWireStyle(r.doc, ['a'])).toMatchObject({ route: 'curve', start: 'male', end: 'clip', endAngle: 0 });
  });

  it('switches between angled and curve without touching the points, and back to segments', () => {
    const curved = applyWireStyleIds(chain(), ['a'], style('curve')).doc;
    const angled = applyWireStyleIds(curved, ['a'], style('angled')).doc;
    expect(angled.wires[0]).toMatchObject({ route: 'angled', via: [P(50, 0), P(50, 50)] });
    const back = applyWireStyleIds(angled, ['a'], style('orthogonal'));
    expect(back.doc.wires.map((w) => [w.a, w.b])).toEqual([
      [P(0, 0), P(50, 0)],
      [P(50, 0), P(50, 50)],
      [P(50, 50), P(100, 50)],
    ]);
    expect(back.doc.wires.every((w) => !w.route && !w.via)).toBe(true);
    expect(back.doc.wires[0].capA).toBe('male');
    expect(back.doc.wires[2].capB).toBe('clip');
    expect(back.ids).toHaveLength(3);
    // Schematic: plain segments again.
    const plain = applyWireStyleIds(angled, ['a'], { ...style('orthogonal'), jumper: false }).doc;
    expect(plain.wires.every((w) => !w.style && !w.route && !w.via && !w.capA && !w.capB)).toBe(true);
  });

  it('treats a flexible wire as a style unit of its own', () => {
    const doc = docOf([curve(), J('o', [200, 0], [200, 60])]);
    expect(wireChainIds(doc, ['f'])).toEqual(['f']);
    expect(wireChainIds(doc, ['o'])).toEqual(['o']);
  });
});

describe('persistence', () => {
  it('saves and loads routing, bend points and connector angles', () => {
    const doc = docOf([curve({ capA: 'male', capB: 'clip', angleA: 30, angleB: 300 })]);
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(back.wires[0]).toMatchObject({ route: 'curve', via: [P(100, -80)], angleA: 30, angleB: 300, capA: 'male', capB: 'clip' });
  });

  it('drops invalid routing data instead of guessing', () => {
    const raw = JSON.stringify({
      format: 'schematic-lite',
      version: 1,
      components: [],
      wires: [
        { id: 'w1', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, style: 'jumper', route: 'spline', via: [{ x: 5, y: 5 }], angleA: 'up' },
        { id: 'w2', a: { x: 0, y: 0 }, b: { x: 10, y: 0 }, style: 'jumper', route: 'angled', via: [{ x: 1, y: 'a' }, ...Array.from({ length: 40 }, (_, i) => ({ x: i, y: 1 }))], angleB: -90 },
      ],
      junctions: [],
      texts: [],
      symbols: {},
    });
    const [w1, w2] = parseProject(raw).doc.wires;
    expect(w1.route).toBeUndefined();
    expect(w1.via).toBeUndefined();
    expect(w1.angleA).toBeUndefined();
    expect(w2.route).toBe('angled');
    expect(w2.via).toHaveLength(MAX_BEND_POINTS);
    expect(w2.angleB).toBe(270);
  });

  it('reads files without routing exactly as before (orthogonal, Auto angles)', () => {
    const doc = docOf([J('a', [0, 0], [50, 0], { capA: 'male' })]);
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc.wires[0];
    expect(back).toEqual(doc.wires[0]);
  });
});
