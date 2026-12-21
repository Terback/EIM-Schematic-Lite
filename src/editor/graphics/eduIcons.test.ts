// V2.1.1 Educational Illustration Library: 40 icons in five categories, graphics only.
import '../../persistence/serialize';
import { describe, expect, it } from 'vitest';
import { GRAPHIC_BY_ID, GRAPHIC_CATEGORIES, GRAPHIC_TEMPLATES, searchGraphics } from './templates';
import { EDU_ICONS, TABLER_DERIVED } from './eduIcons';
import { createGraphic } from './create';
import { renderShape } from '../renderer/shapeRender';
import { applyShapeStyle } from '../geometry/shapes';
import { allAnchors } from '../geometry/hitTest';
import { parseProject, parseShape, serializeProject } from '../../persistence/serialize';
import { resolveSymbol } from '../../library/registry';
import { buildExportSvg, REGION_CLIP_ID } from '../../export/exporters';
import { THEMES } from '../renderer/themes';
import { extractNetlist } from '../../sim/netlist/extract';
import { simulateDc } from '../../sim/analyze';
import { compareWithReference } from '../../sim/verify/compare';
import { buildResultsSvg, PRESETS } from '../../sim/export/results';
import type { SchematicDoc, Shape } from '../../types';

const NEW_CATEGORIES = ['Hand Gestures', 'Operation & Motion', 'Assembly & Tools', 'Physical Stimuli', 'Human & Biomedical'];

/** The stable ids (saved in projects: never rename). */
const IDS = [
  'hand-press', 'hand-point-down', 'hand-point', 'hand-pinch', 'hand-grab', 'hand-touch', 'hand-clap', 'hand-wave',
  'op-power', 'op-start', 'op-pause', 'op-rotate-cw', 'op-rotate-ccw', 'op-slide', 'op-adjust', 'op-repeat',
  'tool-insert', 'tool-remove', 'tool-connect', 'tool-disconnect', 'tool-screwdriver', 'tool-wire-cutter', 'tool-alligator-clip', 'tool-test-probe',
  'stim-flashlight', 'stim-sound', 'stim-microphone', 'stim-water', 'stim-airflow', 'stim-heat', 'stim-vibration', 'stim-signal',
  'bio-standing', 'bio-walking', 'bio-running', 'bio-ear', 'bio-speaking', 'bio-heart', 'bio-muscle', 'bio-brain',
];

/** FNV-1a over the default rendering of every template that existed before V2.1.1 (computed on v2.1.0). */
const OLD_IDS_HASH = '31c0c85c';
const fnv = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16);
};

const fs: { readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');
const load = (f: string): SchematicDoc => parseProject(fs.readFileSync(`examples/v2/${f}.schematic.json`, 'utf8')).doc;
const getSymOf = (doc: SchematicDoc) => (id: string) => doc.symbols[id] ?? resolveSymbol(id);
const icons = (x0: number, y0: number): Shape[] => IDS.map((id, i) => createGraphic(GRAPHIC_BY_ID[id], { x: x0 + (i % 8) * 50, y: y0 + Math.floor(i / 8) * 50 }, `edu-${id}`));
const withIcons = (doc: SchematicDoc, x: number, y: number): SchematicDoc => ({ ...doc, shapes: [...(doc.shapes ?? []), ...icons(x, y)] });

describe('Educational Illustration Library (V2.1.1)', () => {
  it('40 icons, 8 per new category, in the requested order after Science & Technology', () => {
    expect(EDU_ICONS.map((e) => e.id)).toEqual(IDS);
    expect(GRAPHIC_CATEGORIES).toEqual(['Step Markers', 'Arrows', 'Highlights', 'Callouts', 'Instruction Icons', 'Science & Technology', ...NEW_CATEGORIES, 'EIM Logos']);
    for (const c of NEW_CATEGORIES) expect(GRAPHIC_TEMPLATES.filter((t) => t.category === c)).toHaveLength(8);
    for (const id of IDS) expect(GRAPHIC_BY_ID[id], id).toBeDefined();
    expect(new Set(EDU_ICONS.map((e) => e.name)).size).toBe(40);
    expect(TABLER_DERIVED.filter((id) => IDS.includes(id))).toEqual(TABLER_DERIVED);
    expect(TABLER_DERIVED).toHaveLength(16);
  });

  it('earlier templates are unchanged (ids, order and rendering)', () => {
    const old = GRAPHIC_TEMPLATES.filter((t) => !IDS.includes(t.id));
    expect(old).toHaveLength(70);
    const markup = old.map((t) => t.id + renderShape(createGraphic(t, { x: 10, y: 20 }, 'g', 1), 'Arial', false)).join('\n');
    expect(fnv(markup)).toBe(OLD_IDS_HASH);
  });

  it('icons are vector, safe markup: no script, events, links, embedded images or text', () => {
    for (const e of EDU_ICONS) {
      expect(e.body, e.id).not.toMatch(/<script|<foreignObject|<image|<text|<use|href|\bon[a-z]+=|javascript:|url\(/i);
      expect(e.body, e.id).not.toMatch(/NaN|undefined|Infinity/);
      expect(e.body, e.id).toContain('/>');
    }
  });

  it('render at small and large sizes, rotated, and the artwork stays inside the 24 grid', () => {
    for (const id of IDS) {
      const t = GRAPHIC_BY_ID[id];
      for (const [w, r] of [[20, 0], [40, 0], [160, 90], [400, 33]] as const) {
        const svg = renderShape({ ...createGraphic(t, { x: 0, y: 0 }, 'g'), w, h: w, rotation: r }, 'Arial', false);
        expect(svg, id).not.toMatch(/NaN|undefined|Infinity/);
        expect(svg, id).toMatch(/<(path|rect|circle)\b/);
      }
      // Every absolute coordinate written by the helpers stays within the grid margin.
      for (const m of EDU_ICONS.find((e) => e.id === id)!.body.matchAll(/\b(?:cx|cy|x|y)="(-?[\d.]+)"/g)) {
        expect(+m[1], id).toBeGreaterThanOrEqual(0.9);
        expect(+m[1], id).toBeLessThanOrEqual(23.1);
      }
    }
  });

  it('search finds them by name, category and tags', () => {
    const find = (q: string) => searchGraphics(q).map((t) => t.id);
    expect(find('press')).toContain('hand-press');
    expect(find('hand gestures')).toHaveLength(8);
    expect(find('breadboard')).toEqual(expect.arrayContaining(['tool-insert', 'tool-remove']));
    expect(find('multimeter')).toContain('tool-test-probe');
    expect(find('pir')).toContain('bio-walking');
    expect(find('emg')).toContain('bio-muscle');
    expect(find('counterclockwise')).toContain('op-rotate-ccw');
  });

  it('editable like other icons: colours, opacity, size, rotation; file round trip', () => {
    for (const id of IDS) {
      const s = applyShapeStyle(createGraphic(GRAPHIC_BY_ID[id], { x: 0, y: 0 }, 'a'), { stroke: '#123456', fill: '#abcdef', graphic: { opacity: 0.4 }, w: 120, rotation: 45 });
      const svg = renderShape(s, 'Arial', false);
      expect(svg, id).toContain('#123456');
      expect(svg, id).toContain('opacity="0.4"');
      expect(parseShape(JSON.parse(JSON.stringify(s))), id).toEqual(s);
    }
    const doc = withIcons(load('01-voltage-divider'), 600, 0);
    const again = parseProject(serializeProject(doc, { gridVisible: true, snap: true } as never, null, false)).doc;
    expect(again.shapes).toEqual(doc.shapes);
    const opts = { theme: THEMES.monochrome, getSym: getSymOf(again), background: 'white' as const, padding: 10, includeRefImage: false, refImage: null };
    const full = buildExportSvg(again, opts)!.svg;
    for (const s of again.shapes) expect(full).toContain(renderShape(s, 'Arial', false).slice(0, 60));
    // Region export: only the icons inside the region, clipped.
    const first = again.shapes.find((s) => s.id === 'edu-hand-press')!;
    const region = buildExportSvg(again, { ...opts, region: { x: first.x - 5, y: first.y - 5, w: 50, h: 50 } })!.svg;
    expect(region).toContain(REGION_CLIP_ID);
    expect(region).toContain(renderShape(first, 'Arial', false).slice(0, 60));
    expect(region).not.toContain(renderShape(again.shapes.find((s) => s.id === 'edu-bio-brain')!, 'Arial', false).slice(0, 60));
  });

  it('simulation results export draws the icons with the results', () => {
    const doc = withIcons(load('01-voltage-divider'), 400, 0);
    const getSym = getSymOf(doc);
    const result = simulateDc(doc, getSym);
    const ri = { status: 'ok' as const, analysis: 'dc' as const, result, tran: null, pressed: new Set<string>(), off: new Set<string>(), cursorA: null, cursorB: null, view: null };
    const o = { theme: THEMES.monochrome, getSym, background: 'white' as const, padding: 20, includeRefImage: false, refImage: null };
    const svg = buildResultsSvg(doc, o, ri, { ...PRESETS.report, layout: 'below' })!.svg;
    for (const sh of doc.shapes) expect(svg, sh.id).toContain(renderShape(sh, 'Arial', false).slice(0, 60));
  });

  it('never electrical: no anchors, nets, simulation change or Compare entries', () => {
    const empty: SchematicDoc = { ...load('01-voltage-divider'), components: [], wires: [], junctions: [], texts: [], shapes: icons(0, 0) };
    expect(allAnchors(empty, getSymOf(empty))).toEqual([]);
    expect(extractNetlist(empty, getSymOf(empty)).nets).toHaveLength(0);

    for (const f of ['37-battery-led-schematic', '37-battery-led-breadboard']) {
      const doc = load(f);
      // Icons right on top of the parts and wires.
      const box = doc.components[0];
      const more = withIcons(doc, box.x - 100, box.y - 100);
      const a = simulateDc(doc, getSymOf(doc));
      const b = simulateDc(more, getSymOf(more));
      expect(b.nl.nets.map((n) => n.key)).toEqual(a.nl.nets.map((n) => n.key));
      expect(b.diagnostics.map((d) => d.code)).toEqual(a.diagnostics.map((d) => d.code));
      expect([...b.parts.entries()].map(([k, v]) => [k, v.i])).toEqual([...a.parts.entries()].map(([k, v]) => [k, v.i]));
    }
    const side = (doc: SchematicDoc) => ({ doc, getSym: getSymOf(doc), nl: extractNetlist(doc, getSymOf(doc)) });
    const sch = withIcons(load('37-battery-led-schematic'), 0, 0);
    const bb = withIcons(load('37-battery-led-breadboard'), 0, 0);
    const r = compareWithReference(side(sch), side(bb));
    expect(r.ok).toBe(true);
    expect(r.findings).toEqual(compareWithReference(side(load('37-battery-led-schematic')), side(load('37-battery-led-breadboard'))).findings);
  });
});
