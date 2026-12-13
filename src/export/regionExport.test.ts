// v0.8.2: Selected Region export (exact geometric clip, vector SVG).
import { describe, expect, it } from 'vitest';
import type { Rect, SchematicDoc, SymbolDef } from '../types';
import { resolveSymbol } from '../library/registry';
import { parseSymbolFile } from '../library/symbolFiles';
import { THEMES } from '../editor/renderer/themes';
import { addComponent, addText, commitWirePath, createComponent, emptyDoc, addShape } from '../editor/tools/docOps';
import { createShape } from '../editor/geometry/shapes';
import { localToWorld } from '../editor/geometry/orientation';
import { toggleNoConnect } from '../editor/tools/noConnect';
import { dragRegion, regionFromPoints, regionGripAt, validRegion } from '../editor/tools/region';
import { REGION_CLIP_ID, buildExportSvg, docInRegion, type ExportOptions } from './exporters';

const RAW = Object.fromEntries(
  Object.entries(import.meta.glob('/public/library/**/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(
    ([k, v]) => [k.replace(/^\/public\/library\//, ''), v],
  ),
);
const PICO = parseSymbolFile(RAW['eim/development-boards/stepico-board.symbol.json']);
const MEGO = parseSymbolFile(RAW['eim/instruments/mego.symbol.json']);
const EXTRA: Record<string, SymbolDef> = { [PICO.id]: PICO, [MEGO.id]: MEGO };
const getSym = (id: string) => resolveSymbol(id, EXTRA);
const opts = (o: Partial<ExportOptions> = {}): ExportOptions => ({
  theme: THEMES.monochrome,
  getSym,
  background: 'white',
  padding: 0,
  includeRefImage: false,
  refImage: null,
  ...o,
});

/** Left circuit around x 0…200, right circuit (board + instrument) around x 600…900. */
function drawing(): SchematicDoc {
  let doc = emptyDoc();
  const put = (id: string, x: number, y: number) => {
    const sym = getSym(id);
    const c = createComponent(doc, sym, { x, y });
    doc = addComponent(doc, c, sym);
    return c;
  };
  const r1 = put('resistor_us', 100, 100);
  const pin = localToWorld(getSym('resistor_us').pins[0], r1);
  // A long wire running from the left circuit far to the right (crosses any middle region).
  doc = commitWirePath(doc, [pin, { x: pin.x - 60, y: pin.y }, { x: pin.x - 60, y: 400 }, { x: 900, y: 400 }], '#dc2626').doc;
  const board = put(PICO.id, 700, 150);
  doc = toggleNoConnect(doc, localToWorld(PICO.pins.find((p) => p.id === 'pin-3')!, board), 3, getSym).doc!;
  put(MEGO.id, 850, 120);
  doc = addText(doc, { x: 20, y: 30 }, 'LEFT TITLE', 'text').doc;
  doc = addText(doc, { x: 650, y: 30 }, 'RIGHT TITLE', 'text').doc;
  const arrow = createShape('arrow', { x: 120, y: 200 }, { x: 360, y: 200 }, 'arrow1');
  doc = addShape(doc, arrow);
  doc = addShape(doc, {
    ...createShape('rect', { x: 0, y: 0 }, { x: 10, y: 10 }, 'eq1'),
    type: 'equation',
    x: 40,
    y: 250,
    w: 120,
    h: 30,
    lockAspect: true,
    equation: { latex: 'V=IR', color: '#000000', svg: '<path d="M0 0L100 0L100 100Z" fill="currentColor"/>', vb: { x: 0, y: -800, w: 3000, h: 1000 } },
  } as never);
  return doc;
}

describe('region geometry', () => {
  it('drags in any direction, moves, resizes (edges may cross) and stays whole-unit', () => {
    const r = regionFromPoints({ x: 100.4, y: 80.6 }, { x: 10.2, y: 20.7 });
    expect(r).toEqual({ x: 10, y: 21, w: 90, h: 60 });
    expect(regionFromPoints({ x: 10, y: 80 }, { x: 100, y: 20 })).toEqual({ x: 10, y: 20, w: 90, h: 60 });
    expect(dragRegion(r, 'inside', { x: 15.2, y: -5 })).toEqual({ x: 25, y: 16, w: 90, h: 60 });
    expect(dragRegion(r, 'se', { x: 10, y: 10 })).toEqual({ x: 10, y: 21, w: 100, h: 70 });
    expect(dragRegion(r, 'w', { x: 120, y: 0 })).toEqual({ x: 100, y: 21, w: 30, h: 60 });
    expect(regionGripAt(r, { x: 10, y: 21 }, 3)).toBe('nw');
    expect(regionGripAt(r, { x: 50, y: 50 }, 3)).toBe('inside');
    expect(regionGripAt(r, { x: 500, y: 50 }, 3)).toBeNull();
    expect(validRegion({ x: 0, y: 0, w: 2, h: 50 })).toBe(false);
  });
});

describe('Selected Region export', () => {
  const left: Rect = { x: 0, y: 0, w: 300, h: 300 };

  it('Entire Drawing is unchanged (no clip path, cropped to the content)', () => {
    const doc = drawing();
    const a = buildExportSvg(doc, opts({ padding: 20 }))!;
    const b = buildExportSvg(doc, opts({ padding: 20, region: null }))!;
    expect(b.svg).toBe(a.svg);
    expect(a.svg).not.toContain('clipPath');
    expect(a.svg).toContain('RIGHT TITLE');
  });

  it('viewBox and size = region + padding; one clip path of exactly the region around everything', () => {
    const doc = drawing();
    const res = buildExportSvg(doc, opts({ region: left, padding: 20 }))!;
    expect([res.width, res.height]).toEqual([340, 340]);
    expect(res.svg).toContain('width="340" height="340" viewBox="-20 -20 340 340"');
    expect(res.svg).toContain(`<clipPath id="${REGION_CLIP_ID}" clipPathUnits="userSpaceOnUse"><rect x="0" y="0" width="300" height="300"/></clipPath>`);
    // Background covers the padding; the drawing is inside the clipped group.
    expect(res.svg).toMatch(/<rect x="-20" y="-20" width="340" height="340" fill="#ffffff"\/><defs><clipPath/);
    const body = res.svg.split(`<g clip-path="url(#${REGION_CLIP_ID})">`);
    expect(body).toHaveLength(2);
    expect(body[1]).toContain('LEFT TITLE');
    expect(body[1].trimEnd().endsWith('</g>\n</svg>') || body[1].includes('</g>\n</svg>')).toBe(true);
    expect(res.svg.match(new RegExp(`id="${REGION_CLIP_ID}"`, 'g'))).toHaveLength(1);
  });

  it('objects completely outside are left out; partly visible wires, shapes and equations are kept (and clipped)', () => {
    const doc = drawing();
    const svg = buildExportSvg(doc, opts({ region: left }))!.svg;
    expect(svg).not.toContain('RIGHT TITLE');
    expect(svg).not.toContain(PICO.id.replace(/[^\w-]/g, ''));
    expect(svg).not.toContain('#2f5bd3');
    // The long red wire leaves the region: it is in the file with its real coordinates and the clip cuts it.
    expect(svg).toContain('stroke="#dc2626"');
    expect(svg).toContain('x1="10" y1="100" x2="10" y2="400"');
    // Its continuation along y = 400 lies wholly outside (below) the region: not in the file.
    expect(svg).not.toContain('x2="900"');
    // Arrow annotation (crosses the right edge) and the equation (inside) are vector paths.
    expect(svg).toContain('x1="120" y1="200"');
    expect(svg).toContain('M0 0L100 0L100 100Z');
    expect(svg).not.toMatch(/<image\b/);
  });

  it('a region on the board and instrument keeps their artwork, markers and ids; transparent = no background', () => {
    const doc = drawing();
    const right: Rect = { x: 600, y: 0, w: 320, h: 320 };
    const res = buildExportSvg(doc, opts({ region: right, background: 'transparent', padding: 8 }))!;
    expect(res.svg).toContain('RIGHT TITLE');
    expect(res.svg).not.toContain('LEFT TITLE');
    expect(res.svg).toContain('#2f5bd3');
    expect(res.svg).not.toContain('fill="#ffffff"/><defs><clipPath');
    // Every id is unique (symbol ids scoped per definition, one clip path).
    const ids = [...res.svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    // Self-contained: no external references, no scripts.
    expect(res.svg).not.toMatch(/<script|href="https?:/);
  });

  it('keeps junction dots and markers that sit in the region', () => {
    const doc = drawing();
    const all = buildExportSvg(doc, opts())!.svg;
    const dots = (s: string) => (s.match(/<circle [^>]*r="3"/g) ?? []).length;
    const region = buildExportSvg(doc, opts({ region: { x: -100, y: -100, w: 1200, h: 700 } }))!.svg;
    expect(dots(region)).toBe(dots(all));
  });

  it('never changes the document', () => {
    const doc = drawing();
    const snapshot = JSON.stringify(doc);
    const reduced = docInRegion(doc, left, getSym);
    buildExportSvg(doc, opts({ region: left }));
    buildExportSvg(doc, opts({ region: { x: 650, y: 100, w: 50, h: 50 } }));
    expect(JSON.stringify(doc)).toBe(snapshot);
    expect(reduced).not.toBe(doc);
    expect(reduced.components.length).toBeLessThan(doc.components.length);
  });

  it('an empty area still exports (background only) instead of failing', () => {
    const res = buildExportSvg(drawing(), opts({ region: { x: 3000, y: 3000, w: 100, h: 50 } }))!;
    expect([res.width, res.height]).toEqual([100, 50]);
  });
});
