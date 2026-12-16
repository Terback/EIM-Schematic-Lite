// v0.9.4: white Block Diagram bodies and junction dots on the layer of their wires.
import { describe, expect, it } from 'vitest';
import type { SchematicDoc, SymbolDef, Wire } from '../types';
import { parseSymbolFile } from '../library/symbolFiles';
import { resolveSymbol } from '../library/registry';
import { generateIcSymbol, BLOCK_FILL } from '../library/custom/icGenerator';
import { addComponent, createComponent, emptyDoc } from './tools/docOps';
import { reorderLayers } from './geometry/layerOrder';
import { renderScene } from './renderer/scene';
import { THEMES } from './renderer/themes';
import { buildExportSvg } from '../export/exporters';
import { parseProject, serializeProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';

const RAW = Object.fromEntries(
  Object.entries(import.meta.glob('/public/library/**/*.symbol.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(
    ([k, v]) => [k.replace(/^\/public\/library\//, ''), v],
  ),
);
const LIB: Record<string, SymbolDef> = {};
for (const [k, v] of Object.entries(RAW)) {
  const s = parseSymbolFile(v);
  LIB[s.id] = s;
  void k;
}
const getSym = (id: string) => LIB[id] ?? resolveSymbol(id);
const theme = THEMES.modern;

describe('Block Diagrams have a solid white body', () => {
  const blocks = Object.entries(RAW).filter(([, v]) => /"representation": "block"/.test(v));
  it('every Block Diagram in the libraries (generic, EIM, third-party, displays, new modules)', () => {
    const ids = blocks.map(([k]) => k.split('/').pop()).sort();
    expect(ids).toEqual(
      [
        'ad8221-module-block', 'ad8232-module-block', 'ad9833-module-block', 'arduino-uno-block', 'esp-01s-block', 'esp32-s3-devkitc-1-block',
        'generic-i2c-module', 'generic-sensor-module', 'hc-sr04-block', 'max30102-module-block', 'microsd-module-block', 'mpu6050-module-block', 'ssd1306-oled-block', 'st7789-lcd-block', 'stepfpga-block', 'stepico-block', 'xiao-esp32s3-block',
      ].map((n) => `${n}.symbol.json`),
    );
    for (const [k, v] of blocks) {
      const body = parseSymbolFile(v).body;
      // One filled box, outline unchanged (no stroke attribute: currentColor).
      expect(body.match(/<rect\b[^>]*>/g)?.filter((r) => r.includes(`fill="${BLOCK_FILL}"`)), k).toHaveLength(1);
      expect(body.match(/<rect\b[^>]*fill="#ffffff"[^>]*>/)![0], k).not.toMatch(/stroke=/);
    }
  });
  it('ordinary symbols and ICs are not filled (Board View artwork files are unchanged)', () => {
    for (const id of ['ne555', 'resistor_us', 'opamp']) expect(resolveSymbol(id).body, id).not.toContain(BLOCK_FILL);
    expect(generateIcSymbol({ id: 'x', name: 'X', refPrefix: 'U', pins: [{ number: '1', name: 'A', side: 'left' }] }).body).not.toContain('fill=');
  });
  it('the white fill is in real SVG output; a transparent export still has no background', () => {
    const sym = Object.values(LIB).find((s) => s.representation === 'block' && s.ic)!;
    let doc = emptyDoc();
    doc = addComponent(doc, createComponent(doc, sym, { x: 0, y: 0 }), sym);
    const r = buildExportSvg(doc, { theme, getSym, background: 'transparent', padding: 10, includeRefImage: false, refImage: null })!;
    expect(r.svg).toContain(`fill="${BLOCK_FILL}"`);
    expect(r.svg.match(/fill="#ffffff"/g)).toHaveLength(1);
    // The IC spec keeps the flag, so regenerating (IC generator / pin edits) keeps the fill.
    expect(sym.ic?.fill).toBe(true);
    const back = parseProject(serializeProject({ ...doc, symbols: { [sym.id]: sym } }, DEFAULT_SETTINGS, null)).doc;
    expect(back.symbols[sym.id].ic?.fill).toBe(true);
  });
});

describe('junction dots follow the layer of their wires', () => {
  // A T: w1 and w2 meet w3's end at (100, 0); a resistor body sits on top of the junction.
  const T = (): SchematicDoc => {
    let doc = emptyDoc();
    const sym = resolveSymbol('resistor_us');
    doc = addComponent(doc, { ...createComponent(doc, sym, { x: 100, y: 0 }), rotation: 90 }, sym);
    const wires: Wire[] = [
      { id: 'w1', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } },
      { id: 'w2', a: { x: 100, y: 0 }, b: { x: 200, y: 0 } },
      { id: 'w3', a: { x: 100, y: 0 }, b: { x: 100, y: 100 } },
    ];
    return { ...doc, wires };
  };
  const order = (svg: string) => {
    const dot = svg.indexOf('<circle cx="100" cy="0"');
    const part = svg.indexOf('<use href=');
    const lines = [...svg.matchAll(/<line [^>]*data-id="(w\d)"/g)].map((m) => ({ id: m[1], at: m.index! }));
    return { dot, part, lines };
  };
  const scene = (doc: SchematicDoc) => renderScene(doc, { theme, getSym, editor: true });

  it('by default (no layer edits) the dot is above every wire, as before', () => {
    const o = order(scene(T()));
    expect(o.dot).toBeGreaterThan(0);
    expect(o.dot).toBeGreaterThan(Math.max(...o.lines.map((l) => l.at)));
    expect(o.dot).toBeGreaterThan(o.part);
  });
  it('wires sent behind the part take the dot with them (occluded)', () => {
    const doc = reorderLayers(T(), ['w1', 'w2', 'w3'], 'back', getSym);
    const o = order(scene(doc));
    expect(o.dot).toBeLessThan(o.part);
    expect(o.dot).toBeGreaterThan(Math.max(...o.lines.map((l) => l.at)));
  });
  it('wires on different layers: the dot follows the highest one, deterministically', () => {
    // Only w3 stays in front of the part; w1 and w2 go behind it.
    const doc = reorderLayers(T(), ['w1', 'w2'], 'back', getSym);
    const svg = scene(doc);
    const o = order(svg);
    const w3 = o.lines.find((l) => l.id === 'w3')!.at;
    expect(o.dot).toBeGreaterThan(o.part);
    expect(o.dot).toBeGreaterThan(w3);
    expect(scene(doc)).toBe(svg);
  });
  it('the editor and every export draw the same order', () => {
    const doc = reorderLayers(T(), ['w1', 'w2', 'w3'], 'back', getSym);
    const base = { theme, getSym, background: 'white' as const, padding: 0, includeRefImage: false, refImage: null };
    for (const region of [null, { x: 50, y: -50, w: 100, h: 100 }]) {
      const svg = buildExportSvg(doc, { ...base, region })!.svg;
      const dot = svg.indexOf('<circle cx="100" cy="0"');
      expect(dot).toBeGreaterThan(0);
      expect(dot).toBeLessThan(svg.indexOf('<use href='));
    }
  });
});
