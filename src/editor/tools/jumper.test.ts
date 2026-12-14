// v0.9.0: jumper wires (graphics on the ordinary wire engine).
import { describe, expect, it } from 'vitest';
import type { SchematicDoc, Wire } from '../../types';
import { resolveSymbol } from '../../library/registry';
import { junctionDots } from '../geometry/junctions';
import { hitTest } from '../geometry/hitTest';
import { renderScene } from '../renderer/scene';
import { THEMES } from '../renderer/themes';
import { buildExportSvg } from '../../export/exporters';
import { parseProject, serializeProject } from '../../persistence/serialize';
import { DEFAULT_SETTINGS } from '../../store/editorStore';
import { JUMPER_COLOR, JUMPER_RADIUS, JUMPER_WIDTH, connectorMarkup, jumperRuns, jumperWidth, roundedPath } from '../renderer/jumperRender';
import { commitWirePath, deleteItems, emptyDoc, mergeCollinearAt, setWireColor, splitWiresAt } from './docOps';
import { applyWireStyle, currentWireStyle, styleTargets, wireChainIds } from './wireStyle';

const getSym = (id: string) => resolveSymbol(id);
const J = (id: string, a: [number, number], b: [number, number], extra: Partial<Wire> = {}): Wire => ({
  id,
  a: { x: a[0], y: a[1] },
  b: { x: b[0], y: b[1] },
  style: 'jumper',
  ...extra,
});
const docOf = (wires: Wire[]): SchematicDoc => ({ ...emptyDoc(), wires });

describe('jumper runs', () => {
  it('joins segments meeting end to end into one run with connectors on the free ends', () => {
    const runs = jumperRuns([J('a', [0, 0], [50, 0], { capA: 'male' }), J('b', [50, 0], [50, 40]), J('c', [50, 40], [90, 40], { capB: 'clip' })]);
    expect(runs).toHaveLength(1);
    expect(runs[0].wires.map((w) => w.id)).toEqual(['a', 'b', 'c']);
    expect(runs[0].points).toEqual([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 40 }, { x: 90, y: 40 }]);
    expect(runs[0].start).toBe('male');
    expect(runs[0].end).toBe('clip');
  });

  it('splits runs where styles differ or three ends meet, and ignores schematic wires', () => {
    const runs = jumperRuns([
      J('a', [0, 0], [50, 0]),
      J('b', [50, 0], [50, 40], { color: '#ff0000' }),
      J('c', [100, 0], [150, 0]),
      J('d', [150, 0], [150, 50]),
      J('e', [150, 0], [200, 0]),
      { id: 's', a: { x: 0, y: 100 }, b: { x: 50, y: 100 } },
    ]);
    expect(runs.flatMap((r) => r.wires.map((w) => w.id)).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(runs.every((r) => r.wires.length === 1)).toBe(true);
  });

  it('handles closed loops without hanging', () => {
    const runs = jumperRuns([J('a', [0, 0], [10, 0]), J('b', [10, 0], [10, 10]), J('c', [10, 10], [0, 10]), J('d', [0, 10], [0, 0])]);
    expect(runs).toHaveLength(1);
    expect(runs[0].wires).toHaveLength(4);
  });
});

describe('jumper geometry', () => {
  it('rounds corners with the radius and keeps the end points', () => {
    const d = roundedPath([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }], 6);
    expect(d).toBe('M0 0L44 0Q50 0 50 6L50 50');
    // Radius never exceeds half a segment.
    expect(roundedPath([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 40 }], 6)).toBe('M0 0L2 0Q4 0 4 2L4 40');
    // Radius 0 gives square corners.
    expect(roundedPath([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 50 }], 0)).toBe('M0 0L50 0L50 50');
  });

  it('trims the insulation for connectors without moving the contact point', () => {
    expect(roundedPath([{ x: 0, y: 0 }, { x: 50, y: 0 }], 6, 5, 10)).toBe('M5 0L40 0');
  });

  it('draws every connector with its contact at the origin and the body towards −x', () => {
    expect(connectorMarkup('none', 3.5, '#ff0000')).toBe('');
    for (const k of ['bare', 'male', 'female', 'clip'] as const) {
      const m = connectorMarkup(k, 3.5, '#ff0000');
      expect(m.length).toBeGreaterThan(0);
      const xs = [...m.matchAll(/\bx[12]?="(-?[\d.]+)"/g)].map((v) => +v[1]);
      const pathXs = [...m.matchAll(/[MLQ](-?[\d.]+) /g)].map((v) => +v[1]);
      const all = [...xs, ...pathXs];
      expect(Math.max(...all)).toBeLessThanOrEqual(0.0001);
      expect(Math.max(...all)).toBeGreaterThan(-1);
    }
  });

  it('clamps thickness and radius', () => {
    expect(jumperWidth(J('a', [0, 0], [1, 0], { width: 100 }))).toBe(8);
    expect(jumperWidth(J('a', [0, 0], [1, 0], { width: 0.1 }))).toBe(1.5);
    expect(jumperWidth(J('a', [0, 0], [1, 0]))).toBe(JUMPER_WIDTH);
  });
});

describe('jumpers in the wire engine', () => {
  it('draws jumper paths from the wire tool and keeps the style through splits and merges', () => {
    let { doc } = commitWirePath(emptyDoc(), [{ x: 0, y: 0 }, { x: 100, y: 0 }], '#16a34a', true);
    expect(doc.wires).toHaveLength(1);
    expect(doc.wires[0]).toMatchObject({ style: 'jumper', color: '#16a34a' });
    doc = { ...doc, wires: doc.wires.map((w) => ({ ...w, capA: 'male' as const, capB: 'female' as const, width: 5 })) };
    const split = splitWiresAt(doc, [{ x: 40, y: 0 }]);
    expect(split.wires).toHaveLength(2);
    expect(split.wires.every((w) => w.style === 'jumper' && w.width === 5 && w.color === '#16a34a')).toBe(true);
    const first = split.wires.find((w) => w.a.x === 0)!;
    const last = split.wires.find((w) => w.b.x === 100)!;
    expect(first.capA).toBe('male');
    expect(first.capB).toBeUndefined();
    expect(last.capB).toBe('female');
    expect(last.capA).toBeUndefined();
    const merged = mergeCollinearAt(split, [{ x: 40, y: 0 }], getSym);
    expect(merged.wires).toHaveLength(1);
    expect(merged.wires[0]).toMatchObject({ a: { x: 0, y: 0 }, b: { x: 100, y: 0 }, capA: 'male', capB: 'female', width: 5 });
  });

  it('never merges a jumper with a schematic wire', () => {
    const doc = docOf([J('a', [0, 0], [40, 0]), { id: 'b', a: { x: 40, y: 0 }, b: { x: 100, y: 0 } }]);
    expect(mergeCollinearAt(doc, [{ x: 40, y: 0 }], getSym).wires).toHaveLength(2);
  });

  it('keeps the jumper style when the colour changes', () => {
    const doc = setWireColor(docOf([J('a', [0, 0], [40, 0], { width: 5, capB: 'clip' })]), ['a'], '#ff0000');
    expect(doc.wires[0]).toMatchObject({ style: 'jumper', width: 5, capB: 'clip', color: '#ff0000' });
  });

  it('puts no junction dots where jumpers meet, but keeps them for schematic wires', () => {
    const T = [J('a', [0, 0], [50, 0]), J('b', [50, 0], [100, 0]), J('c', [50, 0], [50, 50])];
    expect(junctionDots(docOf(T), getSym)).toHaveLength(0);
    const S: Wire[] = T.map(({ style: _s, ...w }) => w);
    expect(junctionDots(docOf(S), getSym)).toHaveLength(1);
  });

  it('hits a thick jumper near its edge', () => {
    const doc = docOf([J('a', [0, 0], [100, 0], { width: 8 })]);
    expect(hitTest(doc, { x: 50, y: 6 }, 3, getSym)).toEqual({ type: 'wire', id: 'a' });
  });

  it('deletes cleanly', () => {
    const doc = deleteItems(docOf([J('a', [0, 0], [100, 0])]), ['a'], getSym);
    expect(doc.wires).toHaveLength(0);
  });
});

describe('wire style editing', () => {
  const path = () => docOf([{ id: 'a', a: { x: 0, y: 0 }, b: { x: 50, y: 0 } }, { id: 'b', a: { x: 50, y: 0 }, b: { x: 50, y: 50 } }, { id: 'x', a: { x: 300, y: 0 }, b: { x: 400, y: 0 } }]);

  it('applies a jumper style to the whole drawn path, connectors on the free ends', () => {
    const doc = path();
    expect(wireChainIds(doc, ['a'])).toEqual(['a', 'b']);
    const targets = styleTargets(doc, ['a'], true);
    const out = applyWireStyle(doc, targets, { jumper: true, width: 5, radius: 10, start: 'male', end: 'clip' });
    const a = out.wires.find((w) => w.id === 'a')!;
    const b = out.wires.find((w) => w.id === 'b')!;
    expect(a).toMatchObject({ style: 'jumper', width: 5, radius: 10, capA: 'male' });
    expect(b).toMatchObject({ style: 'jumper', width: 5, radius: 10, capB: 'clip' });
    expect(out.wires.find((w) => w.id === 'x')!.style).toBeUndefined();
    expect(currentWireStyle(out, ['b'])).toEqual({ jumper: true, width: 5, radius: 10, start: 'male', end: 'clip' });
  });

  it('stores defaults compactly and turns jumpers back into plain schematic wires', () => {
    const doc = path();
    const j = applyWireStyle(doc, ['a', 'b'], { jumper: true, width: JUMPER_WIDTH, radius: JUMPER_RADIUS, start: 'none', end: 'none' });
    expect(j.wires[0]).toEqual({ id: 'a', a: { x: 0, y: 0 }, b: { x: 50, y: 0 }, style: 'jumper' });
    const back = applyWireStyle(j, ['a', 'b'], { jumper: false, width: 5, radius: 3, start: 'male', end: 'male' });
    expect(back.wires).toEqual(doc.wires);
  });
});

describe('rendering, export and persistence', () => {
  const doc = docOf([J('a', [0, 0], [50, 0], { capA: 'male', color: '#d83a32' }), J('b', [50, 0], [50, 50], { capB: 'clip', color: '#d83a32' })]);

  it('renders a jumper as one rounded path with connectors, default colour when uncoloured', () => {
    const svg = renderScene(doc, { getSym, theme: THEMES.modern, editor: true });
    expect(svg).toContain('Q50 0');
    expect(svg).toContain('stroke="#d83a32"');
    expect(svg).toContain('rotate(180)'); // start connector faces back along the first segment
    const plain = renderScene(docOf([J('c', [0, 0], [50, 0])]), { getSym, theme: THEMES.modern });
    expect(plain).toContain(`stroke="${JUMPER_COLOR}"`);
  });

  it('exports jumpers as self-contained vector markup', () => {
    const svg = buildExportSvg(doc, { theme: THEMES.modern, getSym, background: 'white', padding: 20, includeRefImage: false, refImage: null })!.svg;
    expect(svg).toContain('Q50 0');
    expect(svg).not.toContain('data-id');
    expect(svg).not.toMatch(/href="(?!#)/);
  });

  it('leaves the rendering of ordinary schematic wires unchanged', () => {
    const plain = docOf([{ id: 's', a: { x: 0, y: 0 }, b: { x: 50, y: 0 } }]);
    const svg = renderScene(plain, { getSym, theme: THEMES.modern });
    expect(svg).toContain('<line');
    expect(svg).not.toContain('Q');
  });

  it('round-trips every jumper field and sanitises bad values', () => {
    const d = docOf([J('a', [0, 0], [50, 0], { width: 5, radius: 12, capA: 'female', capB: 'bare', color: '#123456' })]);
    const back = parseProject(serializeProject(d, DEFAULT_SETTINGS, null)).doc;
    expect(back.wires[0]).toMatchObject({ style: 'jumper', width: 5, radius: 12, capA: 'female', capB: 'bare', color: '#123456' });
    const bad = serializeProject(d, DEFAULT_SETTINGS, null).replace('"width": 5', '"width": 999').replace('"capA": "female"', '"capA": "<x>"').replace('"style": "jumper"', '"style": "jumper"');
    const b2 = parseProject(bad).doc.wires[0];
    expect(b2.width).toBe(8);
    expect(b2.capA).toBeUndefined();
    const unknown = serializeProject(d, DEFAULT_SETTINGS, null).replace('"style": "jumper"', '"style": "laser"');
    expect(parseProject(unknown).doc.wires[0].style).toBeUndefined();
  });
});
