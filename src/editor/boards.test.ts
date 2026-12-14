// v0.7.0: EIM development boards (STEPico, STEPFPGA: Board View + Block Diagram) and MEGO Dual.
import { describe, expect, it } from 'vitest';
import type { ComponentInstance, SchematicDoc, SymbolDef } from '../types';
import { checkManifest, checkSymbolFile } from '../library/symbolCheck';
import { parseSymbolFile } from '../library/symbolFiles';
import { libraryOfPath } from '../library/official';
import { generateIcSymbol } from '../library/custom/icGenerator';
import {
  BOARD_PIN_COLORS,
  STEPFPGA,
  STEPICO,
  boardIcSpec,
  boardPinId,
  boardPinTitle,
  type BoardSpec,
} from '../library/eim/boards';
import { parseProject, serializeProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';
import {
  addComponent,
  createComponent,
  emptyDoc,
  extractClipboard,
  mirrorItems,
  pasteClipboard,
  rotateItems,
  scaleComponents,
  updateComponent,
} from './tools/docOps';
import { componentBodyTexts, pinWorldPositions } from './geometry/bounds';
import { renderScene } from './renderer/scene';
import { THEMES } from './renderer/themes';
import { buildExportSvg } from '../export/exporters';
import { instrumentDisplay, DUAL_NEGATIVE_COLOR, DUAL_POSITIVE_COLOR } from './renderer/instrumentRender';
import { configErrors, dualDisplayText, formatDualVoltage, parseInstrumentConfig, pinLabelsShown, resolveConfig, storedConfig } from './instruments';
import { junctionDots } from './geometry/junctions';
import { hitTest } from './geometry/hitTest';

/** Inner markup of every `<g opacity="…">` element (balanced on nested groups). */
function opacityGroups(svg: string): string[] {
  const out: string[] = [];
  for (let i = svg.indexOf('<g opacity="'); i >= 0; i = svg.indexOf('<g opacity="', i + 1)) {
    const tag = /<\/?g\b[^>]*>/g;
    tag.lastIndex = i;
    let depth = 0;
    for (let m = tag.exec(svg); m; m = tag.exec(svg)) {
      if (m[0].startsWith('</')) depth--;
      else if (!m[0].endsWith('/>')) depth++;
      if (depth === 0) {
        out.push(svg.slice(svg.indexOf('>', i) + 1, m.index));
        break;
      }
    }
  }
  return out;
}

const RAW = Object.fromEntries(
  Object.entries(import.meta.glob('/public/library/**/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(
    ([k, v]) => [k.replace(/^\/public\//, ''), v],
  ),
);
const file = (path: string) => RAW[`library/eim/${path}.symbol.json`];
const load = (path: string): SymbolDef => parseSymbolFile(file(path));
const PICO = load('development-boards/stepico-board');
const PICO_BLOCK = load('development-boards/stepico-block');
const FPGA = load('development-boards/stepfpga-board');
const FPGA_BLOCK = load('development-boards/stepfpga-block');
const DUAL = load('circuit-modules/mego-dual');
const BOARDS: [BoardSpec, SymbolDef, SymbolDef][] = [
  [STEPICO, PICO, PICO_BLOCK],
  [STEPFPGA, FPGA, FPGA_BLOCK],
];
const SYMS: Record<string, SymbolDef> = Object.fromEntries([PICO, PICO_BLOCK, FPGA, FPGA_BLOCK, DUAL].map((s) => [s.id, s]));
const getSym = (id: string) => SYMS[id];
const scene = (doc: SchematicDoc) => renderScene(doc, { theme: THEMES.monochrome, getSym });
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;

function place(doc: SchematicDoc, sym: SymbolDef, x: number, y: number, o: Partial<ComponentInstance> = {}) {
  const c = { ...createComponent(doc, sym, { x, y }), ...o };
  return { doc: addComponent(doc, c, sym), c };
}
/** One wire per pin, straight out to its side; nested lengths so resize elbows never meet. */
function wireAll(doc: SchematicDoc, c: ComponentInstance, sym: SymbolDef): SchematicDoc {
  const wires = pinWorldPositions(c, sym).map((p, i) => {
    const dir = p.x < c.x ? -1 : 1;
    const len = 30 + Math.abs(p.y - c.y);
    return { id: `w-${c.id}-${i}`, a: { ...p }, b: { x: p.x + dir * len, y: p.y } };
  });
  return { ...doc, wires: [...doc.wires, ...wires] };
}

describe('EIM development boards: files and pin mapping', () => {
  it('all five symbols validate and are in the manifest under the right categories', () => {
    for (const p of ['development-boards/stepico-board', 'development-boards/stepico-block', 'development-boards/stepfpga-board', 'development-boards/stepfpga-block', 'circuit-modules/mego-dual']) {
      expect(checkSymbolFile(JSON.parse(file(p))).errors, p).toEqual([]);
    }
    const { errors, entries } = checkManifest(JSON.parse(RAW['library/manifest.json']));
    expect(errors).toEqual([]);
    const cat = (id: string) => entries.find((e) => e.id === id && libraryOfPath(e.path) === 'eim')?.category;
    for (const id of ['eim-stepico-board', 'eim-stepico-block', 'eim-stepfpga-board', 'eim-stepfpga-block']) expect(cat(id), id).toBe('Development Boards');
    expect(cat('eim-mego-dual')).toBe('Circuit Modules');
    // Independently searchable names.
    expect([PICO, PICO_BLOCK, FPGA, FPGA_BLOCK, DUAL].map((s) => s.name)).toEqual([
      'STEPico — Board View',
      'STEPico — Block Diagram',
      'STEPFPGA — Board View',
      'STEPFPGA — Block Diagram',
      'MEGO Dual',
    ]);
  });

  it('the shared mappings have 40 pins numbered 1–40 with the specified names', () => {
    for (const b of [STEPICO, STEPFPGA]) expect(b.pins.map((p) => p.number)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
    const name = (b: BoardSpec, n: number) => b.pins[n - 1].name;
    expect(name(STEPICO, 35)).toBe('ADC_VREF');
    expect([1, 3, 20, 21, 30, 36, 37, 39, 40].map((n) => name(STEPICO, n))).toEqual(['GP0', 'GND', 'GP15', 'GP16', 'RUN', '3V3(OUT)', '3V3_EN', 'VSYS', 'VBUS']);
    expect(STEPICO.pins.filter((p) => p.name === 'GND').map((p) => p.number)).toEqual([3, 8, 13, 18, 23, 28, 33, 38]);
    expect([1, 2, 3, 4, 19, 20, 21, 22, 25, 26, 39, 40].map((n) => name(STEPFPGA, n))).toEqual([
      '3.3V', 'I2C SCL', 'I2C SDA', 'GPIO 0', 'GPIO 15', 'GND', 'GND', 'SPI SI', 'SPI CS', 'GPIO 16', 'GPIO 29', 'VBUS',
    ]);
    // Alternate GPIO capability is metadata on exactly pins 2, 3 and 22–25 (no invented GPIO numbers).
    expect(STEPFPGA.pins.filter((p) => p.alt).map((p) => p.number)).toEqual([2, 3, 22, 23, 24, 25]);
    expect(STEPICO.pins.some((p) => p.alt)).toBe(false);
  });

  it('each board symbol has exactly 40 anchors pin-1…pin-40 whose names and numbers match the mapping', () => {
    for (const [board, view, block] of BOARDS) {
      for (const sym of [view, block]) {
        expect(sym.pins.length, sym.id).toBe(40);
        expect(new Set(sym.pins.map((p) => p.id)).size).toBe(40);
        for (const bp of board.pins) {
          const p = sym.pins.find((q) => q.id === boardPinId(bp.number));
          expect(p, `${sym.id} pin ${bp.number}`).toBeDefined();
          expect([p!.name, p!.number, p!.alt]).toEqual([bp.name, String(bp.number), bp.alt]);
        }
      }
    }
  });

  it('Board View and Block Diagram share one mapping: identical names and numbers per anchor', () => {
    for (const [, view, block] of BOARDS) {
      const m = (s: SymbolDef) => Object.fromEntries(s.pins.map((p) => [p.id, [p.number, p.name, p.alt]]));
      expect(m(view)).toEqual(m(block));
    }
  });

  it('layout: 1–20 down the left (top → bottom), 40–21 down the right; y on the 10-grid, pitch 10', () => {
    for (const [, view, block] of BOARDS) {
      for (const sym of [view, block]) {
        const at = (n: number) => sym.pins.find((p) => p.id === boardPinId(n))!;
        for (let n = 1; n <= 20; n++) {
          expect(at(n).x, `${sym.id} ${n}`).toBeLessThan(0);
          expect(at(41 - n).x).toBeGreaterThan(0);
          expect(at(n).y).toBe(at(41 - n).y); // pins n and 41−n share a row
          if (n > 1) expect(at(n).y).toBeGreaterThan(at(n - 1).y);
          expect(Math.abs(at(n).y % 10)).toBe(0);
        }
        const pitch = at(2).y - at(1).y;
        expect(pitch).toBe(sym === view ? 10 : 20);
      }
      // Board View: one column per side, at the holes (symmetric), never on the grid by force.
      const xs = new Set(view.pins.map((p) => Math.abs(p.x)));
      expect(xs.size).toBe(1);
    }
    expect(Math.abs(PICO.pins[0].x)).toBeCloseTo(31, 0);
    expect(Math.abs(FPGA.pins[0].x)).toBeCloseTo(29.3, 1);
  });

  it('STEPico Board View: USB up, the three gold pads removed (no artwork, anchors or labels for them)', () => {
    for (const gold of ['#AA9266', '#B19A70', '#A38A5C']) expect(PICO.body).not.toContain(gold);
    expect(PICO.body).toContain('fill="#386B54"/>'); // board colour patched over the openings
    // Only header anchors: nothing below the last header row.
    const maxY = Math.max(...PICO.pins.map((p) => p.y));
    expect(maxY).toBe(90);
    expect(PICO.texts!.length).toBe(80); // 40 names + 40 numbers
    // Turned clockwise: the board is taller than wide.
    expect(PICO.bounds.h).toBeGreaterThan(2 * PICO.bounds.w);
    expect(FPGA.bounds.h).toBeGreaterThan(2 * FPGA.bounds.w);
    // The source SVGs are only referenced, never rewritten: the artwork is wrapped in one transform.
    expect(PICO.body).toMatch(/^<g stroke="none"><g transform="matrix\(0 [\d.]+ -[\d.]+ 0 /);
  });

  it('indicators: one coloured dot per hole at the anchor, colour by pin group (fixed, not themed)', () => {
    for (const [board, view] of BOARDS) {
      const dots = [...view.instrument!.terminals!.matchAll(/<circle cx="(-?[\d.]+)" cy="(-?[\d.]+)" r="[\d.]+" fill="(#[0-9a-f]{6})"/g)];
      expect(dots.length).toBe(40);
      for (const p of view.pins) {
        const d = dots.find((m) => near(Number(m[1]), p.x) && near(Number(m[2]), p.y));
        const group = board.pins[Number(p.number) - 1].group;
        expect(d?.[3], `${view.id} ${p.id}`).toBe(BOARD_PIN_COLORS[group]);
      }
    }
    const colour = (n: number) => BOARD_PIN_COLORS[STEPICO.pins[n - 1].group];
    expect([40, 39, 36, 38, 1, 30, 37, 35].map(colour)).toEqual(['#dc2626', '#dc2626', '#dc2626', '#111111', '#36a353', '#db7492', '#db7492', '#ea580c']);
    const fc = (n: number) => BOARD_PIN_COLORS[STEPFPGA.pins[n - 1].group];
    expect([1, 40, 20, 21, 4, 2, 3, 22, 25].map(fc)).toEqual(['#dc2626', '#dc2626', '#111111', '#111111', '#36a353', '#2878d0', '#2878d0', '#db2777', '#db2777']);
    // Themes never touch them.
    const r = place(emptyDoc(), FPGA, 0, 0);
    for (const t of Object.values(THEMES)) expect(renderScene(r.doc, { theme: t, getSym })).toContain('fill="#2878d0"');
  });

  it('Block Diagrams are the IC generator output for the shared mapping (up to date)', () => {
    for (const [board, , block] of BOARDS) {
      const gen = generateIcSymbol(boardIcSpec(board, block.id, block.name, 'Development Boards'));
      expect(block.pins.map((p) => [p.id, p.x, p.y, p.name])).toEqual(gen.pins.map((p) => [p.id, p.x, p.y, p.name]));
      expect(block.bounds).toEqual(gen.bounds);
      expect(block.texts!.slice(0, gen.texts!.length)).toEqual(gen.texts);
      expect(block.ic?.pins.map((p) => p.id)).toEqual(gen.ic!.pins.map((p) => p.id));
      expect(block.kind).toBe('ic');
      expect(block.representation).toBe('block');
      // The pin lines are terminals (themed, never faded); the body keeps the rectangle only.
      expect(block.body).not.toContain('<line');
      expect(block.instrument!.terminals!.match(/<line /g)!.length).toBe(40);
      expect(block.instrument!.terminals).toContain('stroke="currentColor"');
    }
    expect(PICO_BLOCK.texts!.some((t) => t.text === 'RP2040')).toBe(true);
  });

  it('tooltips name the pin, its number and alternate functions', () => {
    const p2 = FPGA.pins.find((p) => p.id === 'pin-2')!;
    expect(boardPinTitle(p2)).toBe('Pin 2 · I2C SCL (also GPIO-capable)');
    expect(boardPinTitle(PICO.pins.find((p) => p.id === 'pin-35')!)).toBe('Pin 35 · ADC_VREF');
  });
});

describe('Board instances: properties, labels, opacity, editing', () => {
  const texts = (c: ComponentInstance, sym: SymbolDef) => componentBodyTexts(c, sym);

  it('defaults: Board View hides pin names and numbers, Block Diagram shows both; product label on', () => {
    const v = place(emptyDoc(), PICO, 0, 0).c;
    const b = place(emptyDoc(), PICO_BLOCK, 0, 0).c;
    expect(pinLabelsShown(v, PICO)).toEqual({ names: false, numbers: false });
    expect(pinLabelsShown(b, PICO_BLOCK)).toEqual({ names: true, numbers: true });
    expect(texts(v, PICO)).toEqual([]);
    expect(texts(b, PICO_BLOCK).length).toBe(81); // 40 names + 40 numbers + RP2040
    for (const c of [v, b]) expect([c.showRef, c.showValue, c.showProduct]).toEqual([true, false, true]);
    expect(resolveConfig(undefined, PICO)).toMatchObject({ showPinNames: false, showPinNumbers: false, opacity: 100 });
  });

  it('pin names and numbers toggle independently; a lone name moves next to the board', () => {
    const base = place(emptyDoc(), PICO, 0, 0).c;
    const names = { ...base, config: { showPinNames: true, showPinNumbers: false } };
    const nums = { ...base, config: { showPinNames: false, showPinNumbers: true } };
    const both = { ...base, config: { showPinNames: true, showPinNumbers: true } };
    expect(texts(names, PICO).map((t) => t.text).sort()).toEqual(STEPICO.pins.map((p) => p.name).sort());
    expect(texts(nums, PICO).map((t) => t.text).sort()).toEqual(STEPICO.pins.map((p) => String(p.number)).sort());
    expect(texts(both, PICO).length).toBe(80);
    const gp0 = (c: ComponentInstance) => texts(c, PICO).find((t) => t.text === 'GP0')!;
    const one = texts(both, PICO).find((t) => t.text === '1')!;
    expect(gp0(names).x).toBe(one.x); // alone: where the number would be
    expect(gp0(both).x).toBeLessThan(one.x); // with numbers: further out
    // Every label is outside the board and on its pin's row.
    const left = PICO.bounds.x;
    const right = PICO.bounds.x + PICO.bounds.w;
    for (const t of texts(both, PICO)) {
      expect(t.x < left || t.x > right, t.text).toBe(true);
      // Names repeat (GND): some pin with this label sits on the text's row.
      expect(PICO.pins.some((p) => (p.name === t.text || p.number === t.text) && p.y === t.y), t.text).toBe(true);
    }
  });

  it('labels stay readable and attached after rotate, mirror and resize (text scales, never upside down)', () => {
    let { doc, c } = place(emptyDoc(), FPGA, 100, 100, { config: { showPinNames: true, showPinNumbers: true } });
    doc = scaleComponents(doc, [c.id], 2, getSym);
    doc = rotateItems(doc, new Set([c.id]), { x: 100, y: 100 });
    doc = mirrorItems(doc, new Set([c.id]), { x: 100, y: 100 }, 'y');
    c = doc.components[0];
    const ts = texts(c, FPGA);
    expect(ts.length).toBe(80);
    const pins = pinWorldPositions(c, FPGA);
    for (const t of ts) {
      expect([0, -90]).toContain(t.angle);
      expect([7 * 2, 6 * 2]).toContain(t.size);
      // On the pin's column (rotated: pins in rows along x, labels share their x).
      expect(FPGA.pins.some((q, i) => (q.name === t.text || q.number === t.text) && near(t.x, pins[i].x)), t.text).toBe(true);
    }
    // Exported SVG carries the labels as text.
    const ex = buildExportSvg(doc, { theme: THEMES.monochrome, getSym, background: 'white', padding: 10, includeRefImage: false, refImage: null })!;
    expect(ex.svg).toContain('>SPI CS</text>');
    expect(ex.svg).toContain('>40</text>');
  });

  it('opacity fades only the artwork: indicators, pin labels, ref/product labels and wires stay opaque', () => {
    let { doc, c } = place(emptyDoc(), PICO, 0, 0, { config: { showPinNames: true, showPinNumbers: true, opacity: 25 } });
    doc = wireAll(doc, c, PICO);
    const svg = scene(doc);
    const g = /<g opacity="0.25">(.*?)<\/g><use href="#([^"]+--terminals)"/.exec(svg);
    expect(g).not.toBeNull();
    expect(g![1]).toContain('<use href="#sym-eim-stepico-board"');
    expect(g![1]).not.toContain('<text');
    const after = svg.slice(svg.indexOf('--terminals"', svg.indexOf('<g opacity')));
    expect(after).toContain('>GP0</text>');
    expect(after).toContain('>STEPico</text>');
    // Wires are never inside an opacity group (they are drawn after the parts since v0.9.2).
    const groups = opacityGroups(svg);
    expect(groups.length).toBeGreaterThan(0);
    expect(svg).toContain('<line');
    for (const inner of groups) expect(inner).not.toContain('<line');
    // Block Diagram: the rectangle fades, pin lines (terminals) and pin texts do not.
    const b = place(emptyDoc(), FPGA_BLOCK, 0, 0, { config: { opacity: 10 } });
    const bs = renderScene(b.doc, { theme: THEMES.monochrome, getSym });
    expect(bs).toMatch(/<g opacity="0.1"><use href="#sym-eim-stepfpga-block"[^>]*\/><g transform="[^"]+"><\/g><\/g><use href="#sym-eim-stepfpga-block--terminals" transform="[^"]+" color="[^"]+"\/>/);
  });

  it('at 0 % a board is still selectable', () => {
    const { doc, c } = place(emptyDoc(), PICO, 0, 0, { config: { opacity: 0 } });
    expect(hitTest(doc, { x: c.x, y: c.y }, 2, getSym)).toEqual({ type: 'component', id: c.id });
  });

  it('move/rotate/mirror/resize keep all 40 wires on their anchors; neighbours never join', () => {
    let doc = emptyDoc();
    const comps: ComponentInstance[] = [];
    for (const [sym, x] of [[PICO, 0], [FPGA, 600], [PICO_BLOCK, 1200], [FPGA_BLOCK, 1900]] as const) {
      const r = place(doc, sym, x, 0);
      doc = wireAll(r.doc, r.c, sym);
      comps.push(r.c);
    }
    for (const c of comps) {
      const ids = new Set([c.id, ...doc.wires.filter((w) => w.id.startsWith(`w-${c.id}-`)).map((w) => w.id)]);
      doc = scaleComponents(doc, [c.id], 1.5, getSym);
      doc = rotateItems(doc, ids, { x: c.x, y: c.y });
      doc = mirrorItems(doc, ids, { x: c.x, y: c.y }, 'y');
    }
    for (const c of doc.components) {
      const pins = pinWorldPositions(c, getSym(c.symbolId));
      expect(pins.length).toBe(40);
      for (const [i, p] of pins.entries()) {
        const ends = doc.wires.filter((w) => w.id.startsWith(`w-${c.id}-`) && ((near(w.a.x, p.x) && near(w.a.y, p.y)) || (near(w.b.x, p.x) && near(w.b.y, p.y))));
        expect(ends.length, `${c.id} pin ${i}`).toBe(1);
      }
    }
    expect(junctionDots(doc, getSym)).toEqual([]);
  });

  it('settings persist through save/load, copy/paste and undo-style snapshots; bad values are dropped', () => {
    let { doc, c } = place(emptyDoc(), FPGA, 0, 0);
    doc = updateComponent(doc, c.id, { config: storedConfig('board', { ...resolveConfig(undefined, FPGA), showPinNames: true, opacity: 40 }), scale: 1.5 });
    const saved = doc.components[0].config;
    expect(saved).toEqual({ showPinNames: true, showPinNumbers: false, opacity: 40 });
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(back.components[0].config).toEqual(saved);
    expect(back.components[0].scale).toBe(1.5);
    // The project carries its own copy of the symbol: it reopens without the library.
    expect(back.symbols[FPGA.id].pins.length).toBe(40);
    const pasted = pasteClipboard(doc, extractClipboard(doc, new Set([c.id])), { x: 0, y: 400 }, getSym).doc;
    expect(pasted.components.at(-1)!.config).toEqual(saved);
    expect(parseInstrumentConfig({ showPinNames: 'yes', showPinNumbers: true })).toEqual({ showPinNumbers: true });
  });
});

describe('MEGO Dual', () => {
  it('four anchors in order with names, colours and positions on the grid', () => {
    expect(DUAL.pins.map((p) => [p.id, p.name, p.x, p.y])).toEqual([
      ['vcc-positive', 'VCC+', -100, 60],
      ['gnd-left', 'GND (Left)', -90, 60],
      ['gnd-right', 'GND (Right)', 80, 60],
      ['vcc-negative', 'VCC-', 90, 60],
    ]);
    const dots = [...DUAL.instrument!.terminals!.matchAll(/<circle cx="(-?\d+)" cy="60" r="3.5" fill="(#[0-9a-f]{6})" stroke="#f2f2f2"/g)].map((m) => [Number(m[1]), m[2]]);
    expect(dots).toEqual([
      [-100, '#dc2626'],
      [-90, '#111111'],
      [80, '#111111'],
      [90, '#2563eb'],
    ]);
    expect(DUAL.instrument!.type).toBe('mego-dual');
    expect(DUAL.keywords).toEqual(expect.arrayContaining(['MEGO Dual', 'EIM', 'Dual Power Supply', 'Bipolar Power Supply', 'Positive Negative Supply', 'DC Power Supply']));
    // The artwork has no static numbers to cover: no text, one bitmap.
    expect(DUAL.body).not.toContain('<text');
    expect(DUAL.body.match(/<image /g)!.length).toBe(1);
  });

  it('voltages: signed convention, one decimal, signs and colours never swapped', () => {
    expect(formatDualVoltage(4.5, 'positive')).toBe('4.5');
    expect(formatDualVoltage(-4.5, 'negative')).toBe('4.5');
    expect(formatDualVoltage(-4.5, 'positive')).toBeNull(); // negative value on the positive side
    expect(formatDualVoltage(4.5, 'negative')).toBeNull(); // positive value on the negative side
    expect(formatDualVoltage(12.25, 'positive')).toBe('12.3');
    expect(formatDualVoltage(99.96, 'positive')).toBeNull();
    expect(formatDualVoltage(NaN, 'positive')).toBeNull();
    expect(dualDisplayText(-4.5, 'negative')).toBe('− 4.5');
    expect(configErrors('mego-dual', resolveConfig({ positiveVoltage: -1 }))).toHaveLength(1);
    expect(configErrors('mego-dual', resolveConfig({ negativeVoltage: 3 }))).toHaveLength(1);
    expect(configErrors('mego-dual', resolveConfig({}))).toEqual([]);
    expect(parseInstrumentConfig({ positiveVoltage: -3, negativeVoltage: 3 })).toBeUndefined();
    expect(parseInstrumentConfig({ positiveVoltage: 9, negativeVoltage: -9 })).toEqual({ positiveVoltage: 9, negativeVoltage: -9 });
  });

  it('display: "+ 4.5" red on the left half, "− 4.5" blue on the right half, horizontal, inside the screen', () => {
    const { c } = place(emptyDoc(), DUAL, 0, 0);
    const d = DUAL.instrument!.display;
    const out = instrumentDisplay(c, DUAL);
    const parts = [...out.matchAll(/<text x="(-?[\d.]+)" y="(-?[\d.]+)" font-size="([\d.]+)"[^>]*text-anchor="middle" fill="(#[0-9a-f]{6})"[^>]*>([^<]*)<\/text>/g)];
    expect(parts.map((m) => [m[5], m[4]])).toEqual([
      ['+ 4.5', DUAL_POSITIVE_COLOR],
      ['− 4.5', DUAL_NEGATIVE_COLOR],
    ]);
    const [l, r] = parts.map((m) => ({ x: Number(m[1]), size: Number(m[3]), text: m[5] }));
    expect(l.x).toBeLessThan(d.x + d.w / 2);
    expect(r.x).toBeGreaterThan(d.x + d.w / 2);
    for (const t of [l, r]) {
      // Generous width estimate (0.6 em per glyph) stays inside its half: no overlap.
      const w = [...t.text].length * 0.6 * t.size;
      const x0 = t.x < d.x + d.w / 2 ? d.x : d.x + d.w / 2;
      expect(t.x - w / 2).toBeGreaterThan(x0 - 1);
      expect(t.x + w / 2).toBeLessThan(x0 + d.w / 2 + 1);
    }
    expect(out).not.toContain('rotate(');
  });

  it('independent per instance; opacity keeps terminals and labels opaque; persists', () => {
    let doc = emptyDoc();
    const a = place(doc, DUAL, 0, 0);
    doc = a.doc;
    const b = place(doc, DUAL, 300, 0, { config: { positiveVoltage: 12, negativeVoltage: -5, opacity: 30 } });
    doc = b.doc;
    const svg = scene(doc);
    expect(svg).toContain('>+ 4.5</text>');
    expect(svg).toContain('>− 4.5</text>');
    expect(svg).toContain('>+ 12.0</text>');
    expect(svg).toContain('>− 5.0</text>');
    expect(svg).toMatch(/<g opacity="0.3">.*?\+ 12\.0.*?<\/g><use href="#sym-eim-mego-dual--terminals"/);
    expect(svg.split('id="sym-eim-mego-dual--terminals"').length).toBe(2);
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(back.components.map((c) => c.config)).toEqual([undefined, { positiveVoltage: 12, negativeVoltage: -5, opacity: 30 }]);
    expect(storedConfig('mego-dual', resolveConfig(undefined))).toEqual({ positiveVoltage: 4.5, negativeVoltage: -4.5 });
    // Mirrored: text is flipped back so it stays readable.
    const m = place(emptyDoc(), DUAL, 0, 0, { mirror: true });
    expect(instrumentDisplay(m.c, DUAL)).toMatch(/^<g transform="matrix\(-1 0 0 1 /);
  });
});
