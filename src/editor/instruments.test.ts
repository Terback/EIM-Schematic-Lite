// v0.5.0: configurable EIM instruments (MEGO, VEGO, Zoolark) and the EIM Library.
import { describe, expect, it } from 'vitest';
import type { ComponentInstance, SchematicDoc, SymbolDef } from '../types';
import { checkManifest, checkSymbol, checkSymbolFile } from '../library/symbolCheck';
import { parseSymbolFile } from '../library/symbolFiles';
import { libraryOfPath, loadOfficialLibrary } from '../library/official';
import { CATEGORIES, EIM_CATEGORIES } from '../library/builtin/symbols';
import { parseProject, parseSymbolDef, portableSymbol, serializeProject } from '../persistence/serialize';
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
import { pinWorldPositions } from './geometry/bounds';
import { renderScene } from './renderer/scene';
import { THEMES } from './renderer/themes';
import { buildExportSvg } from '../export/exporters';
import { instrumentDisplay, segmentCells } from './renderer/instrumentRender';
import { configErrors, formatVoltage, instrumentLayer, parseInstrumentConfig, resolveConfig, storedConfig, validNumberText } from './instruments';
import { junctionDots } from './geometry/junctions';
import { hitTest } from './geometry/hitTest';

const RAW = Object.fromEntries(
  Object.entries(import.meta.glob('/public/library/**/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(
    ([k, v]) => [k.replace(/^\/public\//, ''), v],
  ),
);
const load = (name: string): SymbolDef => parseSymbolFile(RAW[`library/eim/instruments/${name}.symbol.json`]);
const MEGO = load('mego');
const VEGO = load('vego');
const ZOOLARK = load('zoolark');
const SYMS: Record<string, SymbolDef> = { [MEGO.id]: MEGO, [VEGO.id]: VEGO, [ZOOLARK.id]: ZOOLARK };
const getSym = (id: string) => SYMS[id];

function place(doc: SchematicDoc, sym: SymbolDef, x: number, y: number, o: Partial<ComponentInstance> = {}): { doc: SchematicDoc; c: ComponentInstance } {
  const c = { ...createComponent(doc, sym, { x, y }), ...o };
  return { doc: addComponent(doc, c, sym), c };
}
/**
 * One wire per pin out to the right, with staggered lengths so the elbows a resize inserts never
 * land on another stub: pins on the right edge get longer stubs the further they are from the
 * centre (their elbows nest), other pins get longer stubs left to right.
 */
function wireAll(doc: SchematicDoc, c: ComponentInstance, sym: SymbolDef): SchematicDoc {
  const wires = pinWorldPositions(c, sym).map((p, i) => {
    const len = 40 + (p.x > c.x ? Math.abs(p.y - c.y) : 20 * i);
    return { id: `w-${c.id}-${i}`, a: { ...p }, b: { x: p.x + len, y: p.y } };
  });
  return { ...doc, wires: [...doc.wires, ...wires] };
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const scene = (doc: SchematicDoc, theme = THEMES.monochrome) => renderScene(doc, { theme, getSym });

describe('EIM Library files', () => {
  it('instrument symbols validate and are listed in the manifest under eim/', () => {
    for (const name of ['mego', 'vego', 'zoolark', 'mego-dual']) {
      const raw = JSON.parse(RAW[`library/eim/instruments/${name}.symbol.json`]);
      expect(checkSymbolFile(raw).errors, name).toEqual([]);
    }
    const { errors, entries } = checkManifest(JSON.parse(RAW['library/manifest.json']));
    expect(errors).toEqual([]);
    const eim = entries.filter((e) => libraryOfPath(e.path) === 'eim').map((e) => e.id).sort();
    expect(eim).toEqual(['eim-mego', 'eim-mego-dual', 'eim-stepfpga-block', 'eim-stepfpga-board', 'eim-stepico-block', 'eim-stepico-board', 'eim-vego', 'eim-zoolark']);
    for (const e of entries.filter((x) => libraryOfPath(x.path) === 'eim')) {
      expect(e.category, e.id).toBe(e.path.startsWith('eim/development-boards/') ? 'Development Boards' : 'Instruments');
    }
  });

  it('symbol data: illustrations with stable anchors on the 10-unit grid', () => {
    expect(MEGO.pins.map((p) => p.id)).toEqual(['terminal-1', 'terminal-2', 'terminal-3', 'terminal-4']);
    expect(VEGO.pins.map((p) => p.id)).toEqual(['left-terminal', 'center-terminal', 'right-terminal']);
    expect(ZOOLARK.pins.map((p) => [p.id, p.name])).toEqual([
      ['wav', 'WAV'],
      ['ch1', 'CH1'],
      ['ch2', 'CH2'],
      ['gnd', 'GND'],
    ]);
    for (const s of [MEGO, VEGO, ZOOLARK]) {
      expect(s.representation).toBe('illustration');
      expect(s.manufacturer).toBe('EIM Technology');
      for (const p of s.pins) expect([p.x % 10, p.y % 10].map(Math.abs), `${s.id} ${p.id}`).toEqual([0, 0]);
    }
    // MEGO: four terminals in one column on the right edge, top to bottom.
    expect(new Set(MEGO.pins.map((p) => p.x)).size).toBe(1);
    expect(MEGO.pins.map((p) => p.y)).toEqual([...MEGO.pins.map((p) => p.y)].sort((a, b) => a - b));
    expect(MEGO.pins[0].x).toBeCloseTo(MEGO.bounds.x + MEGO.bounds.w - 3.5, 0);
    // Zoolark: four dots in one column on the right, top to bottom WAV, CH1, CH2, GND.
    expect(new Set(ZOOLARK.pins.map((p) => p.x)).size).toBe(1);
    expect(ZOOLARK.pins.map((p) => p.y)).toEqual([-30, -10, 10, 30]);
    // MEGO dots are the instrument's terminals (not in the faded body), red / black / red / black.
    const dots = [...MEGO.instrument!.terminals!.matchAll(/<circle cx="50" cy="(-?\d+)" r="3.5" fill="(#[0-9a-f]+)"/g)].map((m) => [Number(m[1]), m[2]]);
    expect(dots).toEqual([
      [-90, '#de2c2c'],
      [-80, '#1a1a1a'],
      [90, '#de2c2c'],
      [100, '#1a1a1a'],
    ]);
    // Two close pairs, a larger gap between them: the spacing of a breadboard's power rails.
    const y = MEGO.pins.map((p) => p.y);
    expect([y[1] - y[0], y[3] - y[2]]).toEqual([10, 10]);
    expect(y[2] - y[0]).toBe(180);
    // Zoolark dots, top to bottom: WAV brown, CH1 yellow, CH2 cyan, GND black (fixed colours).
    const zDots = [...ZOOLARK.instrument!.terminals!.matchAll(/<circle cx="60" cy="(-?\d+)" r="3.5" fill="(#[0-9a-f]{6})"/g)].map((m) => [Number(m[1]), m[2]]);
    expect(zDots).toEqual([
      [-30, '#8b5a2b'],
      [-10, '#f2c94c'],
      [10, '#27c7d9'],
      [30, '#222222'],
    ]);
    expect(ZOOLARK.pins.map((p) => [p.id, p.y])).toEqual([['wav', -30], ['ch1', -10], ['ch2', 10], ['gnd', 30]]);
    for (const sym of [MEGO, ZOOLARK]) expect(sym.body, sym.id).not.toMatch(/<circle cx="(50|60)"/);
  });

  it('VEGO terminals: red, black (GND, light outline), red at the original rings; ids and positions unchanged', () => {
    expect(VEGO.pins.map((p) => [p.id, p.x, p.y, p.name])).toEqual([
      ['left-terminal', -30, 50, 'Left terminal (red)'],
      ['center-terminal', 0, 60, 'GND'],
      ['right-terminal', 30, 50, 'Right terminal (red)'],
    ]);
    const rings = [...VEGO.instrument!.terminals!.matchAll(/<path d="M(-?[\d.]+) (-?[\d.]+)a([\d.]+) [^"]*" fill-rule="evenodd" fill="(#[0-9a-f]{6})"( stroke="(#[0-9a-f]{6})")?/g)];
    expect(rings.map((m) => m[4])).toEqual(['#dc2626', '#111111', '#dc2626']);
    expect(rings.map((m) => m[6] ?? null)).toEqual([null, '#9ca3af', null]);
    // Ring centres (start x + radius) sit on the anchors (centre ring: the artwork's own spot, < 0.5 off).
    rings.forEach((m, i) => {
      const [x, y] = [Number(m[1]) + Number(m[3]), Number(m[2])];
      expect(Math.hypot(x - VEGO.pins[i].x, y - VEGO.pins[i].y)).toBeLessThan(0.5);
    });
    // The original rings (red / white / red) are no longer part of the body.
    expect(VEGO.body).not.toMatch(/fill:#de2c2c|fill:#ffffff/);
  });

  it('Zoolark has both screens as layers; no external references anywhere', () => {
    expect(Object.keys(ZOOLARK.instrument!.layers!)).toEqual(['function-generator', 'oscilloscope']);
    for (const m of Object.values(ZOOLARK.instrument!.layers!)) expect(m).toMatch(/<image [^>]*href="data:image\/png;base64,/);
    for (const s of [MEGO, VEGO, ZOOLARK]) expect(s.body + JSON.stringify(s.instrument)).not.toMatch(/https?:|inkscape:|sodipodi:/);
  });

  it('library categories: EIM categories are separate from the Standard Library', () => {
    expect(EIM_CATEGORIES).toEqual(['Instruments', 'Development Boards', 'Circuit Modules']);
    expect(CATEGORIES.some((c) => c.startsWith('EIM'))).toBe(false);
  });

  it('the loader marks EIM Library symbols (runtime only) and files never carry the flag', async () => {
    const fetchFn = async (url: string) => {
      const text = RAW[url.slice(1)];
      return text === undefined ? { ok: false, status: 404, text: async () => '' } : { ok: true, status: 200, text: async () => text };
    };
    const r = await loadOfficialLibrary('/', fetchFn);
    expect(r.warnings).toEqual([]);
    expect(r.symbols['eim-mego'].library).toBe('eim');
    expect(r.symbols['eim-zoolark'].official).toBe(true);
    expect(r.symbols['std-generic-i2c-module'].library).toBeUndefined();
    expect('library' in portableSymbol(r.symbols['eim-vego'])).toBe(false);
    // A file claiming to be official / EIM is not trusted.
    const forged = parseSymbolDef({ ...JSON.parse(RAW['library/eim/instruments/mego.symbol.json']).symbol, official: true, library: 'eim' })!;
    expect(forged.official).toBeUndefined();
    expect(forged.library).toBeUndefined();
  });

  it('unsafe instrument data is rejected', () => {
    const base = JSON.parse(RAW['library/eim/instruments/vego.symbol.json']).symbol;
    expect(checkSymbol({ ...base, instrument: { type: 'scope3000', display: base.instrument.display } }).join()).toMatch(/instrument type/);
    expect(checkSymbol({ ...base, instrument: { ...base.instrument, layers: { x: '<script>alert(1)</script>' } } }).join()).toMatch(/script/);
    expect(checkSymbol({ ...base, instrument: { ...base.instrument, layers: { x: '<image href="https://evil.example/a.png"/>' } } }).join()).toMatch(/external/);
    expect(checkSymbol({ ...base, instrument: { type: 'vego', display: { x: 0, y: 0, w: -1, h: 2 } } }).join()).toMatch(/display/);
    expect(checkSymbol({ ...base, instrument: { ...base.instrument, terminals: '<script>alert(1)</script>' } }).join()).toMatch(/terminals.*script/);
    expect(checkSymbol({ ...base, instrument: { ...base.instrument, terminals: 7 } }).join()).toMatch(/terminals must be SVG markup/);
    // The parser sanitises terminal markup like any other artwork.
    const parsed = parseSymbolDef({ ...base, instrument: { ...base.instrument, terminals: '<circle r="3" onclick="x()"/><script>y()</script>' } });
    expect(parsed?.instrument?.terminals).toBe('<circle r="3"/>');
  });
});

describe('MEGO voltage display', () => {
  it('formats three digits with the decimal point in the right place', () => {
    const table: [number, string][] = [
      [0, '0.00'],
      [1.8, '1.80'],
      [3.3, '3.30'],
      [5, '5.00'],
      [9, '9.00'],
      [10, '10.0'],
      [12, '12.0'],
      [9.996, '10.0'], // rounding crosses the 10 V boundary
      [9.994, '9.99'],
      [99.96, '100'],
      [123.4, '123'],
    ];
    for (const [v, s] of table) expect(formatVoltage(v), String(v)).toBe(s);
    for (const bad of [-0.01, -5, NaN, Infinity, 999.5, 1000]) expect(formatVoltage(bad), String(bad)).toBeNull();
  });

  it('seven-segment cells: three digits, point attached to the right digit', () => {
    expect(segmentCells('3.30')).toEqual([
      { ch: '3', dp: true },
      { ch: '3', dp: false },
      { ch: '0', dp: false },
    ]);
    expect(segmentCells('12.0').map((c) => c.dp)).toEqual([false, true, false]);
  });

  it('instances are independent: 3.30 V and 12.0 V side by side; the definition is unchanged', () => {
    let { doc, c: a } = place(emptyDoc(), MEGO, 0, 0, { config: { outputVoltage: 3.3 } });
    const r = place(doc, MEGO, 200, 0, { config: { outputVoltage: 12 } });
    doc = r.doc;
    const da = instrumentDisplay(a, MEGO);
    const db = instrumentDisplay(r.c, MEGO);
    expect(da).not.toBe(db);
    // Lit red segments: 3.30 = 5+5+6 segments + 1 point; 12.0 = 2+5+6 segments + 1 point.
    const lit = (m: string) => (/<g fill="#ff3131">(.*?)<\/g><\/g>$/.exec(m)?.[1].match(/<(polygon|circle)/g) ?? []).length;
    expect(lit(da)).toBe(17);
    expect(lit(db)).toBe(14);
    expect(doc.symbols[MEGO.id]).toBe(MEGO);
    expect(MEGO.instrument).toEqual(load('mego').instrument);
  });

  it('the number reads along the screen: turned 90° counter-clockwise about the screen centre', () => {
    const d = MEGO.instrument!.display;
    const { c } = place(emptyDoc(), MEGO, 0, 0, { config: { outputVoltage: 12 } });
    const out = instrumentDisplay(c, MEGO);
    const m = /^<g transform="rotate\(-90 ([-\d.]+) ([-\d.]+)\)">/.exec(out);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeCloseTo(d.x + d.w / 2, 1);
    expect(Number(m![2])).toBeCloseTo(d.y + d.h / 2, 1);
    // Mirrored instance: flipped back about the screen centre line, still turned the same way.
    expect(instrumentDisplay({ ...c, mirror: true }, MEGO)).toMatch(/^<g transform="matrix\(-1 0 0 1 [-\d.]+ 0\)"><g transform="rotate\(-90 /);
  });

  it('invalid voltages are rejected by the editor checks and by the file parser', () => {
    const errs = (v: number) => configErrors('mego', resolveConfig({ outputVoltage: v }));
    expect(errs(5)).toEqual([]);
    expect(errs(-1).length).toBe(1);
    expect(errs(NaN).length).toBe(1);
    expect(errs(1000).length).toBe(1);
    expect(parseInstrumentConfig({ outputVoltage: -3 })).toBeUndefined();
    expect(parseInstrumentConfig({ outputVoltage: 'five' })).toBeUndefined();
  });
});

describe('Zoolark', () => {
  it('mode switching changes only the screen: same pins, wires stay attached', () => {
    let { doc, c } = place(emptyDoc(), ZOOLARK, 100, 50);
    doc = wireAll(doc, c, ZOOLARK);
    const before = pinWorldPositions(c, ZOOLARK);
    expect(instrumentLayer(c, ZOOLARK)).toBe('function-generator');
    doc = updateComponent(doc, c.id, { config: { ...c.config, instrumentMode: 'oscilloscope' } });
    const osc = doc.components[0];
    expect(instrumentLayer(osc, ZOOLARK)).toBe('oscilloscope');
    expect(pinWorldPositions(osc, ZOOLARK)).toEqual(before);
    for (const w of doc.wires) expect(before.some((p) => near(p.x, w.a.x) && near(p.y, w.a.y))).toBe(true);
    const svg = scene(doc);
    expect(svg).toContain('__oscilloscope');
    expect(svg).not.toContain('__function-generator"'); // unused screens are not written
  });

  it('Function Generator values: shown on request, hidden values stay stored, settings survive Oscilloscope mode', () => {
    const cfg = { amplitude: '2.5', frequency: '440', frequencyUnit: 'Hz' as const, dcOffset: '-0.5', showValues: true };
    const { c } = place(emptyDoc(), ZOOLARK, 0, 0, { config: cfg });
    const shown = instrumentDisplay(c, ZOOLARK);
    for (const s of ['>2.5<', '>440<', '>-0.5<', '>Hz<']) expect(shown).toContain(s);

    const hidden = instrumentDisplay({ ...c, config: { ...cfg, showValues: false } }, ZOOLARK);
    for (const s of ['>2.5<', '>440<', '>-0.5<']) expect(hidden).not.toContain(s);
    expect(hidden).toContain('>Hz<'); // unit is part of the page layout
    // The printed numbers of the original screenshot are covered in this mode (no stale 1.0 / 10.00).
    expect((ZOOLARK.instrument!.layers!['function-generator'].match(/fill="#262626"/g) ?? []).length).toBe(4);

    const osc = storedConfig('zoolark', resolveConfig({ ...cfg, instrumentMode: 'oscilloscope' }));
    expect(instrumentDisplay({ ...c, config: osc }, ZOOLARK)).toBe('');
    const back = { ...c, config: { ...osc, instrumentMode: 'function-generator' as const } };
    expect(instrumentDisplay(back, ZOOLARK)).toBe(shown);
  });

  it('defaults and validation of the illustrative values', () => {
    const d = resolveConfig(undefined);
    expect([d.instrumentMode, d.amplitude, d.frequency, d.frequencyUnit, d.dcOffset]).toEqual(['function-generator', '1.0', '10.00', 'kHz', '0']);
    expect(configErrors('zoolark', resolveConfig({ amplitude: '-1' })).length).toBe(1);
    expect(configErrors('zoolark', resolveConfig({ frequency: 'fast' })).length).toBe(1);
    expect(configErrors('zoolark', resolveConfig({ dcOffset: '-2.5' }))).toEqual([]);
    expect(validNumberText('1234567')).toBe(false);
  });
});

describe('VEGO', () => {
  it('shows the selected mode; the reading is hidden by default', () => {
    const { c } = place(emptyDoc(), VEGO, 0, 0);
    const d = resolveConfig(c.config);
    expect(d.measurementMode).toBe('V');
    expect(d.showReading).toBe(false);
    const m = instrumentDisplay(c, VEGO);
    expect(m).toContain('>V<');
    expect(m).not.toContain('<polygon');
    for (const mode of ['A', 'mA', 'V', 'Ω'] as const) {
      const out = instrumentDisplay({ ...c, config: { measurementMode: mode } }, VEGO);
      expect(out).toContain(`>${mode}<`);
    }
  });

  it('an optional reading is drawn with the unit; the mode stays visible', () => {
    const { c } = place(emptyDoc(), VEGO, 0, 0, { config: { measurementMode: 'mA', showReading: true, displayReading: '35.2' } });
    const out = instrumentDisplay(c, VEGO);
    expect(out).toContain('<polygon');
    expect(out).toContain('>mA<');
    // Turned off again: no number, the stored value is kept.
    const off = { ...c, config: { ...c.config, showReading: false } };
    expect(instrumentDisplay(off, VEGO)).not.toContain('<polygon');
    expect(off.config.displayReading).toBe('35.2');
    expect(configErrors('vego', resolveConfig({ showReading: true, displayReading: '12a' })).length).toBe(1);
  });

  it('changing the mode never moves the terminals', () => {
    const { c } = place(emptyDoc(), VEGO, 30, 40);
    const p = pinWorldPositions(c, VEGO);
    for (const mode of ['A', 'mA', 'Ω'] as const) expect(pinWorldPositions({ ...c, config: { measurementMode: mode } }, VEGO)).toEqual(p);
  });
});

describe('Instruments in documents', () => {
  function threeInstruments() {
    let doc = emptyDoc();
    const out: ComponentInstance[] = [];
    for (const [sym, x] of [
      [MEGO, 0],
      [VEGO, 300],
      [ZOOLARK, 600],
    ] as const) {
      const r = place(doc, sym, x, 0);
      doc = wireAll(r.doc, r.c, sym);
      out.push(r.c);
    }
    return { doc, comps: out };
  }

  it('rotate, mirror and resize keep wires on the terminals and no junctions between terminals', () => {
    const { doc: d0, comps } = threeInstruments();
    let doc = d0;
    for (const c of comps) {
      const ids = new Set([c.id, ...doc.wires.filter((w) => w.id.startsWith(`w-${c.id}-`)).map((w) => w.id)]);
      doc = scaleComponents(doc, [c.id], 1.5, getSym);
      doc = rotateItems(doc, ids, { x: c.x, y: c.y });
      doc = mirrorItems(doc, ids, { x: c.x, y: c.y }, 'y');
    }
    for (const c of doc.components) {
      const pins = pinWorldPositions(c, getSym(c.symbolId));
      const wires = doc.wires.filter((w) => w.id.startsWith(`w-${c.id}-`));
      expect(wires.length).toBe(pins.length);
      wires.forEach((w, i) => expect(near(w.a.x, pins[i].x) && near(w.a.y, pins[i].y), `${c.id} pin ${i}`).toBe(true));
    }
    expect(junctionDots(doc, getSym)).toEqual([]);
  });

  it('display content follows the product: inside the orientation transform, un-mirrored text', () => {
    const r = place(emptyDoc(), VEGO, 10, 20, { rotation: 90, mirror: true, scale: 2 });
    const svg = scene(r.doc);
    expect(svg).toMatch(/<g transform="[^"]*rotate\([^"]*"><text[^>]*>V<\/text>|<g transform="[^"]*"><g transform="matrix\(-1 0 0 1 /);
    expect(instrumentDisplay(r.c, VEGO)).toMatch(/^<g transform="matrix\(-1 0 0 1 /);
  });

  it('settings survive save/load, copy/paste and duplication; bad settings are dropped', () => {
    let { doc } = threeInstruments();
    doc = updateComponent(doc, doc.components[0].id, { config: { outputVoltage: 3.3 } });
    doc = updateComponent(doc, doc.components[1].id, { config: { measurementMode: 'Ω', showReading: true, displayReading: '220' } });
    doc = updateComponent(doc, doc.components[2].id, { config: { instrumentMode: 'oscilloscope', amplitude: '2.0', frequency: '1.5', frequencyUnit: 'MHz', dcOffset: '0', showValues: false } });
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(back.components.map((c) => c.config)).toEqual(doc.components.map((c) => c.config));
    // The project embeds the instrument definitions: it does not depend on a later library.
    expect(back.symbols['eim-zoolark'].instrument?.layers?.oscilloscope).toBeTruthy();

    const clip = extractClipboard(doc, new Set(doc.components.map((c) => c.id)));
    const pasted = pasteClipboard(doc, clip, { x: 0, y: 400 }, getSym).doc;
    expect(pasted.components.slice(3).map((c) => c.config)).toEqual(doc.components.map((c) => c.config));

    const raw = JSON.parse(serializeProject(doc, DEFAULT_SETTINGS, null));
    raw.components[0].config = { outputVoltage: -5, evil: '<script>' };
    raw.components[1].config = { measurementMode: 'kV', displayReading: 'NaN' };
    const bad = parseProject(JSON.stringify(raw)).doc;
    expect(bad.components[0].config).toBeUndefined();
    expect(bad.components[1].config).toBeUndefined();
  });

  it('opacity: default 100 %, stored per instance only when changed, invalid values rejected', () => {
    expect(resolveConfig(undefined).opacity).toBe(100);
    expect(storedConfig('mego', resolveConfig({ outputVoltage: 5 }))).toEqual({ outputVoltage: 5 });
    expect(storedConfig('vego', resolveConfig({ opacity: 0 }))).toEqual({ measurementMode: 'V', showReading: false, opacity: 0 });
    expect(storedConfig('zoolark', resolveConfig({ opacity: 35 })).opacity).toBe(35);
    for (const bad of [NaN, -1, 100.5, 250]) expect(configErrors('mego', resolveConfig({ opacity: bad }))).toContain('Opacity must be a number from 0 to 100 %.');
    expect(configErrors('mego', resolveConfig({ opacity: 0 }))).toEqual([]);
    expect(parseInstrumentConfig({ opacity: 40 })).toEqual({ opacity: 40 });
    for (const bad of [-5, 101, '50', null, Infinity]) expect(parseInstrumentConfig({ opacity: bad })).toBeUndefined();
  });

  it('opacity fades the illustration and display only: terminals, labels and other instances stay opaque', () => {
    let { doc } = threeInstruments();
    const [m, v, z] = doc.components;
    doc = updateComponent(doc, m.id, { config: { outputVoltage: 12, opacity: 40 } });
    doc = updateComponent(doc, z.id, { config: { instrumentMode: 'oscilloscope', opacity: 0 } });
    const svg = scene(doc);
    const part = (id: string) => {
      const c = doc.components.find((x) => x.id === id)!;
      const s = renderScene({ ...doc, components: [c], wires: [] }, { theme: THEMES.monochrome, getSym });
      return s.slice(s.indexOf('<g data-id') >= 0 ? s.indexOf('<g data-id') : s.lastIndexOf('</defs>'));
    };
    const mego = part(m.id);
    // Body, display and screen inside the opacity group; terminals and labels after it.
    const g = /<g opacity="0.4">(.*?)<\/g><use href="#([^"]+--terminals)" transform="[^"]+" color="[^"]+"\/>/.exec(mego);
    expect(g).not.toBeNull();
    expect(g![1]).toContain('<use href="#sym-eim-mego"');
    expect(g![1]).toContain('#ff3131'); // digits faded with the product
    expect(mego.slice(mego.indexOf('--terminals'))).toMatch(/<text[^>]*>U\d<\/text>/); // label outside the group
    expect(part(z.id)).toMatch(/<g opacity="0"><use href="#sym-eim-zoolark".*__oscilloscope.*<\/g><use href="#sym-eim-zoolark--terminals"/);
    // VEGO at the default: no opacity group at all; still has its terminals.
    expect(part(v.id)).not.toContain('opacity=');
    expect(part(v.id)).toContain('sym-eim-vego--terminals');
    // The terminals definitions are emitted once each.
    for (const id of ['mego', 'vego', 'zoolark']) expect(svg.split(`id="sym-eim-${id}--terminals"`).length).toBe(2);
    // Wires are never inside an opacity group.
    expect(svg).not.toMatch(/<g opacity="[^"]*">[^]*?<line/);
  });

  it('at 0 % an instrument is still hit, moved, rotated, resized and keeps its terminals and opacity', () => {
    let { doc } = threeInstruments();
    const m = doc.components[0];
    doc = updateComponent(doc, m.id, { config: { outputVoltage: 5, opacity: 0 } });
    expect(hitTest(doc, { x: m.x - 20, y: m.y }, 2, getSym)).toEqual({ type: 'component', id: m.id });
    const ids = new Set([m.id, ...doc.wires.filter((w) => w.id.startsWith(`w-${m.id}-`)).map((w) => w.id)]);
    doc = scaleComponents(doc, [m.id], 1.5, getSym);
    doc = rotateItems(doc, ids, { x: m.x, y: m.y });
    doc = mirrorItems(doc, ids, { x: m.x, y: m.y }, 'y');
    const after = doc.components.find((c) => c.id === m.id)!;
    expect(after.config?.opacity).toBe(0);
    const pins = pinWorldPositions(after, MEGO);
    doc.wires.filter((w) => w.id.startsWith(`w-${m.id}-`)).forEach((w, i) => expect(near(w.a.x, pins[i].x) && near(w.a.y, pins[i].y)).toBe(true));
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(back.components[0].config).toEqual({ outputVoltage: 5, opacity: 0 });
    expect(back.symbols['eim-mego'].instrument?.terminals).toBe(MEGO.instrument!.terminals);
    const clip = extractClipboard(doc, new Set([m.id]));
    expect(pasteClipboard(doc, clip, { x: 0, y: 400 }, getSym).doc.components.at(-1)!.config?.opacity).toBe(0);
  });

  it('older projects without instrument settings load with the defaults', () => {
    const { doc } = threeInstruments();
    const raw = JSON.parse(serializeProject(doc, DEFAULT_SETTINGS, null));
    for (const c of raw.components) delete c.config;
    const back = parseProject(JSON.stringify(raw)).doc;
    expect(back.components.every((c) => c.config === undefined)).toBe(true);
    expect(instrumentDisplay(back.components[0], MEGO)).toContain('#ff3131');
  });

  it('themes never recolour the instruments; export holds the rendered content', () => {
    const { doc } = threeInstruments();
    const strip = (s: string) => s.replace(/<g stroke="[^"]*" stroke-width="1.5" stroke-linecap="round" fill="none">.*?<\/g>/, '');
    const inst = (svg: string) => [...svg.matchAll(/<g transform="[^"]*">(<use href="#sym-eim[^"]*"\/>)?(.*?)<\/g><\/g>/g)].map((m) => m[2]).join('|');
    const a = inst(strip(scene(doc, THEMES.monochrome)));
    const b = inst(strip(scene(doc, THEMES.kicad)));
    expect(a.length).toBeGreaterThan(100);
    expect(a).toBe(b);

    const exp = buildExportSvg(doc, { theme: THEMES.kicad, getSym, background: 'white', padding: 10, includeRefImage: false, refImage: null })!;
    expect(exp.svg).toContain('#ff3131'); // MEGO digits
    expect(exp.svg).toContain('>V<'); // VEGO mode
    expect(exp.svg).toContain('data:image/png;base64'); // Zoolark screen
    expect(exp.svg).toContain('fill="#27c7d9"'); // Zoolark dots (CH2)
    expect(exp.svg).toContain('fill="#de2c2c"'); // MEGO red terminals
    expect(exp.svg).not.toMatch(/data-id|<script|https?:\/\/(?!www\.w3\.org)/);
  });
});
