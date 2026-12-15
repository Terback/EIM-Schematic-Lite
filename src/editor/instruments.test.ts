// v0.5.0: configurable EIM instruments (MEGO, VEGO, Zoolark) and the EIM Library.
import { describe, expect, it } from 'vitest';
import type { ComponentInstance, MeasurementMode, SchematicDoc, SymbolDef } from '../types';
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
import { VEGO_GHOST, VEGO_IDLE_INK, VEGO_INK, instrumentDisplay, segmentCells } from './renderer/instrumentRender';
import {
  MEASUREMENT_MODES,
  MEGO_RANGE_ERROR,
  VEGO_DIGITS,
  VOLTAGE_PRESETS,
  megoVoltageInRange,
  parseVegoReading,
  vegoReading,
  VEGO_LAYERS,
  configErrors,
  formatVoltage,
  instrumentLayer,
  parseInstrumentConfig,
  resolveConfig,
  storedConfig,
  validNumberText,
} from './instruments';
import { resolveSymbol } from '../library/registry';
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
 * One wire per pin, straight out: to the right unless another pin of the part lies on that ray
 * (a header column or a row of terminals), then down, left or up, whichever is free. Lengths are
 * staggered so the elbows a resize inserts never land on another stub: the further a pin is from
 * the centre, the longer its stub (their elbows nest), plus a per-pin step.
 */
function wireAll(doc: SchematicDoc, c: ComponentInstance, sym: SymbolDef): SchematicDoc {
  const pins = pinWorldPositions(c, sym);
  const dirs = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
    { x: 0, y: -1 },
  ];
  const wires = pins.map((p, i) => {
    const blocked = (d: { x: number; y: number }) =>
      pins.some((q, j) => j !== i && (d.x ? near(q.y, p.y) && (q.x - p.x) * d.x > 0 : near(q.x, p.x) && (q.y - p.y) * d.y > 0));
    const d = dirs.find((v) => !blocked(v)) ?? dirs[0];
    const len = 40 + Math.abs(d.x ? p.y - c.y : p.x - c.x) + 7 * i;
    return { id: `w-${c.id}-${i}`, a: { ...p }, b: { x: p.x + d.x * len, y: p.y + d.y * len } };
  });
  return { ...doc, wires: [...doc.wires, ...wires] };
}
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const scene = (doc: SchematicDoc, theme = THEMES.monochrome) => renderScene(doc, { theme, getSym });
/** Lit segments drawn in `fill` (VEGO: digits in VEGO_INK, idle dashes in VEGO_IDLE_INK). */
const segmentsIn = (markup: string, fill: string) => [...markup.matchAll(new RegExp(`<g fill="${fill}">(.*?)</g>`, 'g'))].reduce((n, m) => n + (m[1].match(/<polygon/g) ?? []).length, 0);
/** A VEGO display without a reading: the four idle dashes and no digits. */
const idle = (markup: string) => segmentsIn(markup, VEGO_IDLE_INK) === 4 && segmentsIn(markup, VEGO_INK) === 0;

describe('EIM Library files', () => {
  it('instrument symbols validate and are listed in the manifest under eim/', () => {
    for (const path of ['instruments/mego', 'instruments/vego', 'instruments/zoolark', 'circuit-modules/mego-dual']) {
      const raw = JSON.parse(RAW[`library/eim/${path}.symbol.json`]);
      expect(checkSymbolFile(raw).errors, path).toEqual([]);
    }
    const { errors, entries } = checkManifest(JSON.parse(RAW['library/manifest.json']));
    expect(errors).toEqual([]);
    const eim = entries.filter((e) => libraryOfPath(e.path) === 'eim').map((e) => e.id).sort();
    expect(eim).toEqual([
      'eim-mego',
      'eim-mego-dual',
      'eim-r2r-dac',
      'eim-rotary-encoder',
      'eim-speaker-module',
      'eim-stepfpga-block',
      'eim-stepfpga-board',
      'eim-stepico-block',
      'eim-stepico-board',
      'eim-vego',
      'eim-zoolark',
    ]);
    // One folder per category: instruments/, development-boards/, circuit-modules/.
    const folder: Record<string, string> = { instruments: 'Instruments', 'development-boards': 'Development Boards', 'circuit-modules': 'Circuit Modules' };
    for (const e of entries.filter((x) => libraryOfPath(x.path) === 'eim')) {
      expect(e.category, e.id).toBe(folder[e.path.split('/')[1]]);
    }
    expect(entries.filter((e) => libraryOfPath(e.path) === 'eim' && e.category === 'Instruments').map((e) => e.id).sort()).toEqual(['eim-mego', 'eim-vego', 'eim-zoolark']);
  });

  it('symbol data: illustrations with stable anchors on the 10-unit grid', () => {
    expect(MEGO.pins.map((p) => p.id)).toEqual(['terminal-1', 'terminal-2', 'terminal-3', 'terminal-4']);
    expect(VEGO.pins.map((p) => p.id)).toEqual(['left-terminal', 'center-terminal', 'right-terminal']);
    // Zoolark: the 2 × 6 header, row by row (left, right); wav, ch1, ch2, gnd keep their meaning.
    expect(ZOOLARK.pins.map((p) => [p.id, p.name])).toEqual([
      ['pos-5v', '+5V'],
      ['neg-5v', '−5V'],
      ['pwm', 'PWM'],
      ['3v3', '3.3V'],
      ['wav', 'WAV'],
      ['gnd', 'GND (WAV row)'],
      ['dc', 'DC'],
      ['gnd-dc', 'GND (DC row)'],
      ['ch1', 'CH1'],
      ['gnd-ch1', 'GND (CH1 row)'],
      ['ch2', 'CH2'],
      ['gnd-ch2', 'GND (CH2 row)'],
    ]);
    for (const s of [MEGO, VEGO, ZOOLARK]) {
      expect(s.representation).toBe('illustration');
      expect(s.manufacturer).toBe('EIM Technology');
      for (const p of s.pins) expect([p.x % 10, p.y % 10].map(Math.abs), `${s.id} ${p.id}`).toEqual([0, 0]);
    }
    // MEGO: four terminals in one row on the bottom edge of the outline (dots straddle the edge line).
    expect(new Set(MEGO.pins.map((p) => p.y))).toEqual(new Set([100]));
    expect(MEGO.bounds.y + MEGO.bounds.h).toBeGreaterThanOrEqual(100);
    expect(MEGO.bounds.y + MEGO.bounds.h).toBeLessThan(100 + 5);
    for (const p of MEGO.pins) {
      expect(p.x).toBeGreaterThan(MEGO.bounds.x + 10); // on the straight part, clear of the corners
      expect(p.x).toBeLessThan(MEGO.bounds.x + MEGO.bounds.w - 10);
    }
    // Zoolark: two columns 10 apart, six rows 10 apart (header pitch = grid).
    expect([...new Set(ZOOLARK.pins.map((p) => p.x))]).toEqual([70, 80]);
    expect([...new Set(ZOOLARK.pins.map((p) => p.y))]).toEqual([-20, -10, 0, 10, 20, 30]);
    // MEGO dots are the instrument's terminals (not in the faded body), red / black / red / black,
    // each exactly on its anchor.
    const dots = [...MEGO.instrument!.terminals!.matchAll(/<circle cx="(-?\d+)" cy="(-?\d+)" r="3.5" fill="(#[0-9a-f]+)"/g)].map((m) => [Number(m[1]), Number(m[2]), m[3]]);
    expect(dots).toEqual([
      [90, 100, '#dc2626'],
      [80, 100, '#111111'],
      [-90, 100, '#dc2626'],
      [-100, 100, '#111111'],
    ]);
    expect(dots.map((d) => [d[0], d[1]])).toEqual(MEGO.pins.map((p) => [p.x, p.y]));
    // Two close pairs, a larger gap between them: the spacing of a breadboard's power rails.
    const x = MEGO.pins.map((p) => p.x);
    // Each + terminal one pitch to the right of its GND (turned 90°: above it), as the product orders them.
    expect([x[1] - x[0], x[3] - x[2]]).toEqual([-10, -10]);
    expect(x[0] - x[2]).toBe(180);
    // Zoolark dots on their anchors: power red, GND black, PWM / DC green, WAV brown, CH1 yellow, CH2 cyan.
    const zDots = [...ZOOLARK.instrument!.terminals!.matchAll(/<circle cx="(-?\d+)" cy="(-?\d+)" r="3.5" fill="(#[0-9a-f]{6})"/g)].map((m) => [Number(m[1]), Number(m[2]), m[3]]);
    expect(zDots.map((d) => [d[0], d[1]])).toEqual(ZOOLARK.pins.map((p) => [p.x, p.y]));
    expect(zDots.map((d) => d[2])).toEqual([
      '#dc2626', '#dc2626',
      '#16a34a', '#dc2626',
      '#8b5a2b', '#111111',
      '#16a34a', '#111111',
      '#f2c94c', '#111111',
      '#27c7d9', '#111111',
    ]);
    expect(new Set(ZOOLARK.pins.map((p) => `${p.x},${p.y}`)).size).toBe(12);
    for (const sym of [MEGO, ZOOLARK]) expect(sym.body, sym.id).not.toContain('r="3.5"');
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
    // Ring centres (start x + radius) sit on the anchors. (The red rings are exactly where the
    // artwork has them; the COM ring is redrawn on its anchor, see scripts/eim-instruments.mts.)
    rings.forEach((m, i) => {
      const [x, y] = [Number(m[1]) + Number(m[3]), Number(m[2])];
      expect(Math.hypot(x - VEGO.pins[i].x, y - VEGO.pins[i].y)).toBeLessThan(0.5);
    });
    // The original terminal circles are no longer part of the body.
    expect(VEGO.body).not.toMatch(/<circle cx="(851\.7|1073|960\.2)"/);
  });

  it('Zoolark has both screens as layers; no external references anywhere', () => {
    expect(Object.keys(ZOOLARK.instrument!.layers!)).toEqual(['function-generator', 'oscilloscope']);
    for (const m of Object.values(ZOOLARK.instrument!.layers!)) {
      expect(m).toMatch(/<image [^>]*href="data:image\/png;base64,/);
      // Only the screen image (no enclosure from the old files), clipped to the screen.
      expect(m.match(/<image /g)!.length).toBe(1);
      expect(m).toMatch(/<clipPath id="screen-clip">.*<g clip-path="url\(#screen-clip\)"><image /);
    }
    // One image per screen in the whole symbol: the enclosure itself has none.
    expect(ZOOLARK.body).not.toContain('<image');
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

  it('the number reads along the landscape screen, horizontally, inside the screen', () => {
    const d = MEGO.instrument!.display;
    expect(d.w).toBeGreaterThan(d.h);
    const { c } = place(emptyDoc(), MEGO, 0, 0, { config: { outputVoltage: 12 } });
    const out = instrumentDisplay(c, MEGO);
    expect(out).not.toContain('rotate(');
    const xs = [...out.matchAll(/points="([^"]+)"/g)].flatMap((m) => m[1].split(' ').map((q) => q.split(',').map(Number)));
    for (const [x, y] of xs) {
      expect(x).toBeGreaterThan(d.x);
      expect(x).toBeLessThan(d.x + d.w + 1); // slant
      expect(y).toBeGreaterThan(d.y);
      expect(y).toBeLessThan(d.y + d.h);
    }
  });

  it('a portrait screen (MEGO definitions embedded in older projects) still turns the number 90°', () => {
    const portrait = { ...MEGO, instrument: { ...MEGO.instrument!, display: { x: -95.474, y: 30.421, w: 45.066, h: 71.385 } } };
    const d = portrait.instrument.display;
    const { c } = place(emptyDoc(), portrait, 0, 0, { config: { outputVoltage: 12 } });
    const out = instrumentDisplay(c, portrait);
    const m = /^<g transform="rotate\(-90 ([-\d.]+) ([-\d.]+)\)">/.exec(out);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeCloseTo(d.x + d.w / 2, 1);
    expect(Number(m![2])).toBeCloseTo(d.y + d.h / 2, 1);
    // Mirrored instance: flipped back about the screen centre line, still turned the same way.
    expect(instrumentDisplay({ ...c, mirror: true }, portrait)).toMatch(/^<g transform="matrix\(-1 0 0 1 [-\d.]+ 0\)"><g transform="rotate\(-90 /);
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

describe('MEGO output range 3–24 V (v0.9.4)', () => {
  const errs = (v: number, original?: number) =>
    configErrors('mego', resolveConfig({ outputVoltage: v }), original === undefined ? undefined : resolveConfig({ outputVoltage: original }));
  it('accepts both limits and decimals inside the range', () => {
    for (const v of [3, 3.3, 5, 9.99, 12.5, 23.95, 24]) expect(errs(v), String(v)).toEqual([]);
  });
  it('rejects values outside the range with the one message', () => {
    for (const v of [2.99, 0, -2, 24.01, 30, 120, NaN]) expect(errs(v), String(v)).toEqual([MEGO_RANGE_ERROR]);
    expect(MEGO_RANGE_ERROR).toBe('MEGO output voltage range is 3–24 V.');
  });
  it('an invalid value is never stored: the instance keeps its previous voltage', () => {
    // The dialog stores settings only when configErrors is empty (configFor in PropertiesDialog).
    expect(errs(30, 12).length).toBe(1);
    expect(storedConfig('mego', resolveConfig({ outputVoltage: 12 }))).toEqual({ outputVoltage: 12 });
  });
  it('older projects: a saved voltage outside the range still loads and stays valid while unchanged', () => {
    expect(parseInstrumentConfig({ outputVoltage: 1.8 })).toEqual({ outputVoltage: 1.8 });
    expect(errs(1.8, 1.8)).toEqual([]);
    expect(errs(2, 1.8)).toEqual([MEGO_RANGE_ERROR]);
  });
  it('presets are all inside the range', () => {
    for (const v of VOLTAGE_PRESETS) expect(megoVoltageInRange(v), String(v)).toBe(true);
  });
});

describe('VEGO four-digit reading and Ω / kΩ / MΩ (v0.9.4)', () => {
  const ohms = (s: string) => {
    const v = parseVegoReading(s, 'Ω');
    const r = v === null ? null : vegoReading(v, 'Ω');
    return r === null || r === 'over' ? r : `${r.digits} ${r.prefix}Ω`;
  };
  it('the resistance table', () => {
    const table: [string, string][] = [
      ['220', '220 Ω'],
      ['470', '470 Ω'],
      ['1000', '1 kΩ'],
      ['2200', '2.2 kΩ'],
      ['4700', '4.7 kΩ'],
      ['10000', '10 kΩ'],
      ['47000', '47 kΩ'],
      ['999000', '999 kΩ'],
      ['1000000', '1 MΩ'],
      ['2200000', '2.2 MΩ'],
    ];
    for (const [i, o] of table) expect(ohms(i), i).toBe(o);
  });
  it('typed precision is kept when no k / M conversion is involved (5.00 V shows 5.00)', () => {
    expect(parseVegoReading('5.00', 'V')).toBe('5.00');
    expect(parseVegoReading('007.50', 'mA')).toBe('7.50');
    expect(vegoReading('5.00', 'V')).toMatchObject({ digits: '5.00' });
    expect(parseVegoReading('2.20k', 'Ω')).toBe('2200');
  });
  it('suffix input is stored in ohms', () => {
    const table: [string, string][] = [['2.2k', '2200'], ['4.7k', '4700'], ['100k', '100000'], ['1M', '1000000'], ['2.2M', '2200000'], ['4.7K', '4700'], ['470 Ω', '470'], ['0.5', '0.5'], ['1.50k', '1500']];
    for (const [i, o] of table) expect(parseVegoReading(i, 'Ω'), i).toBe(o);
    for (const bad of ['2.2m', 'k', '1MM', '1e3', 'abc', '']) expect(parseVegoReading(bad, 'Ω'), bad).toBeNull();
    // Suffixes are for resistance only.
    expect(parseVegoReading('2.2k', 'V')).toBeNull();
    const stored = storedConfig('vego', resolveConfig({ measurementMode: 'Ω', showReading: true, displayReading: '4.7k' }));
    expect(stored.displayReading).toBe('4700');
  });
  it('rounding at the unit transitions', () => {
    expect(ohms('999.4')).toBe('999.4 Ω');
    expect(ohms('999.96')).toBe('1 kΩ');
    expect(ohms('9999')).toBe('9.999 kΩ');
    expect(ohms('99999')).toBe('100 kΩ'); // 99.999 kΩ has five digits
    expect(ohms('99990')).toBe('99.99 kΩ');
    expect(ohms('999949')).toBe('999.9 kΩ');
    expect(ohms('999950')).toBe('1 MΩ');
    expect(ohms('1234567')).toBe('1.235 MΩ');
    expect(ohms('9999000000')).toBe('9999 MΩ');
    expect(ohms('9999500000')).toBe('over');
  });
  it('never more than four digit cells, in every mode', () => {
    const v = (s: string, mode: MeasurementMode = 'V') => {
      const r = vegoReading(s, mode);
      return r === null || r === 'over' ? r : `${r.negative ? '-' : ''}${r.digits}`;
    };
    expect(v('12.34')).toBe('12.34');
    expect(v('123.4')).toBe('123.4');
    expect(v('1234')).toBe('1234');
    expect(v('5.00')).toBe('5.00');
    expect(v('12.345')).toBe('12.35');
    expect(v('0.12345')).toBe('0.123');
    expect(v('99.996')).toBe('100.0');
    expect(v('9999.6')).toBe('over');
    expect(v('12345')).toBe('over');
    expect(v('-12.345')).toBe('-12.35');
    expect(v('-0.0001')).toBe('0.000'); // rounds to zero: no minus sign
    expect(v('15.43', 'mA')).toBe('15.43');
    expect(v('24.56', '°C')).toBe('24.56');
    for (const mode of MEASUREMENT_MODES) {
      for (const s of ['1', '12.3456', '0.000012', '-9.87654', '999.99', '1234567']) {
        const r = vegoReading(s, mode);
        if (r && r !== 'over') expect(r.digits.replace(/\D/g, '').length, `${mode} ${s}`).toBeLessThanOrEqual(VEGO_DIGITS);
      }
    }
  });
  it('validation: unreadable or over-range readings are reported, not drawn', () => {
    const e = (mode: MeasurementMode, s: string) => configErrors('vego', resolveConfig({ measurementMode: mode, showReading: true, displayReading: s }));
    expect(e('Ω', '2.2M')).toEqual([]);
    expect(e('Ω', '2.2m').length).toBe(1);
    expect(e('V', '12345').length).toBe(1);
    expect(e('V', '-12.34')).toEqual([]);
    // A hidden reading is not checked.
    expect(configErrors('vego', resolveConfig({ showReading: false, displayReading: 'x' }))).toEqual([]);
    // Large stored ohm values survive the file parser.
    expect(parseInstrumentConfig({ displayReading: '2200000' })).toEqual({ displayReading: '2200000' });
  });
  it('kΩ / MΩ: the prefix sits left of Ω at the unit position (lower right), same type', () => {
    const f = VEGO.instrument!.fields!;
    const { c } = place(emptyDoc(), VEGO, 0, 0);
    const show = (s: string) => instrumentDisplay({ ...c, config: { measurementMode: 'Ω', showReading: true, displayReading: s } }, VEGO);
    const texts = (m: string) => [...m.matchAll(/<text x="([-\d.]+)" y="([-\d.]+)" font-size="([\d.]+)"[^>]*text-anchor="(\w+)"[^>]*>([^<]*)<\/text>/g)].map((t) => ({ x: +t[1], y: +t[2], size: +t[3], anchor: t[4], s: t[5] }));
    const k = texts(show('4700'));
    const unit = k.find((t) => t.s === 'Ω')!;
    const pre = k.find((t) => t.s === 'k')!;
    expect(unit.x).toBeCloseTo(f.unit.x, 1);
    expect(pre.y).toBe(unit.y);
    expect(pre.size).toBe(unit.size);
    expect(pre.anchor).toBe('end');
    expect(pre.x).toBeLessThan(unit.x);
    // Lower right of the LCD: right half, below the reading.
    const d = VEGO.instrument!.display;
    expect(pre.x - unit.size).toBeGreaterThan(d.x + d.w / 2);
    expect(pre.y).toBeGreaterThan(f.reading.y);
    expect(texts(show('2200000')).some((t) => t.s === 'M')).toBe(true);
    expect(texts(show('470')).map((t) => t.s)).toEqual(['Ω']);
    // A hidden reading shows no prefix.
    expect(texts(instrumentDisplay({ ...c, config: { measurementMode: 'Ω', showReading: false, displayReading: '4700' } }, VEGO)).map((t) => t.s)).toEqual(['Ω']);
  });
  it('the LCD always has four digit cells plus the sign position; nothing leaves the reading box', () => {
    const f = VEGO.instrument!.fields!;
    const { c } = place(emptyDoc(), VEGO, 0, 0);
    const box = { x: f.reading.x - f.reading.maxWidth / 2, w: f.reading.maxWidth };
    const ghostCount = (m: string) => segmentsIn(m, VEGO_GHOST.replace(/[().]/g, '\\$&'));
    for (const s of ['1', '-1.234', '1234', '12345']) {
      const out = instrumentDisplay({ ...c, config: { measurementMode: 'V', showReading: true, displayReading: s } }, VEGO);
      // 4 cells × 7 segments + 1 minus, lit or unlit.
      expect(segmentsIn(out, VEGO_INK) + ghostCount(out), s).toBe(29);
      const xs = [...out.matchAll(/points="([^"]+)"/g)].flatMap((m) => m[1].split(' ').map((q) => Number(q.split(',')[0])));
      // Unslanted x inside the box (the slant shifts by at most 8 % of the baseline height).
      for (const x of xs) {
        expect(x, s).toBeGreaterThanOrEqual(box.x - 0.01);
        expect(x, s).toBeLessThanOrEqual(box.x + box.w + 0.01);
      }
    }
    // Over range: OL (O = 6, L = 3 segments) instead of digits.
    const over = instrumentDisplay({ ...c, config: { measurementMode: 'V', showReading: true, displayReading: '12345' } }, VEGO);
    expect(segmentsIn(over, VEGO_INK)).toBe(9);
    // Minus: its own position, lit only for a negative reading.
    const neg = instrumentDisplay({ ...c, config: { measurementMode: 'V', showReading: true, displayReading: '-1' } }, VEGO);
    const pos = instrumentDisplay({ ...c, config: { measurementMode: 'V', showReading: true, displayReading: '1' } }, VEGO);
    expect(segmentsIn(neg, VEGO_INK) - segmentsIn(pos, VEGO_INK)).toBe(1);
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
    expect(idle(m)).toBe(true);
    for (const mode of ['A', 'mA', 'V', 'Ω', '°C'] as const) {
      const out = instrumentDisplay({ ...c, config: { measurementMode: mode } }, VEGO);
      expect(out).toContain(`>${mode}<`);
    }
    expect(MEASUREMENT_MODES).toEqual(['A', 'mA', 'V', 'Ω', '°C']);
  });

  it('five modes: the selector turns to the printed marking; DC shows in V, mA and A only', () => {
    const layers = VEGO.instrument!.layers!;
    expect(Object.keys(layers).sort()).toEqual(['a', 'ma', 'ohm', 'temp', 'v']);
    // Pointer rotation per mode. v0.9.4 (requested recalibration): the pointer aims at the centre
    // of each printed marking (V 291°, Ω 345°, °C 19°, A 71°, mA 94° clockwise from up, rotation =
    // marking − 270°; V keeps the artwork's 24°), no longer at the evenly spaced ticks, which
    // drifted up to 20° away from the A and mA labels.
    const angle: Record<string, number> = { V: 24, 'Ω': 75, '°C': 109, A: 161, mA: 184 };
    const { c } = place(emptyDoc(), VEGO, 0, 0);
    for (const mode of MEASUREMENT_MODES) {
      const key = instrumentLayer({ ...c, config: { measurementMode: mode } }, VEGO)!;
      expect(key, mode).toBe(VEGO_LAYERS[mode]);
      const m = layers[key];
      expect(m.match(/url\(#bar\)/g)!.length, mode).toBe(1);
      expect(m, mode).toContain(`rotate(${angle[mode]} 962 615)`);
      // The DC indicator glyphs (printed at translate(821 347) in VEGO.svg).
      expect(m.includes('translate(821 347)'), mode).toBe(['V', 'mA', 'A'].includes(mode));
      // Each layer carries its own gradient (ids are scoped per layer when rendered).
      expect(m, mode).toContain('<linearGradient id="bar"');
    }
    // The body no longer has a pointer, a printed unit or the DC indicator; AUTO stays.
    expect(VEGO.body).not.toContain('url(#bar)');
    expect(VEGO.body).not.toMatch(/translate\(821 347\)|translate\(1083 430\)/);
    expect(VEGO.body).toContain('translate(933 432)'); // AUTO
    // Only the layer in use is written; size and terminals never change with the mode.
    let doc = place(emptyDoc(), VEGO, 0, 0, { config: { measurementMode: '°C' } }).doc;
    const svg = scene(doc);
    expect(svg).toContain('__temp"');
    expect(svg).not.toContain('__v"');
    doc = updateComponent(doc, doc.components[0].id, { config: { measurementMode: 'A' } });
    expect(scene(doc)).toContain('__a"');
  });

  it('example readings with their units; hiding the reading keeps the unit (and the selector)', () => {
    const f = VEGO.instrument!.fields!;
    const { c } = place(emptyDoc(), VEGO, 0, 0);
    const cases: [MeasurementMode, string][] = [
      ['V', '5.00'],
      ['mA', '35.2'],
      ['A', '1.25'],
      ['Ω', '470'],
      ['°C', '24.5'],
    ];
    for (const [mode, reading] of cases) {
      const out = instrumentDisplay({ ...c, config: { measurementMode: mode, showReading: true, displayReading: reading } }, VEGO);
      expect(out, mode).toContain(`>${mode}</text>`);
      expect(segmentsIn(out, VEGO_INK), mode).toBeGreaterThan(0);
      expect(segmentsIn(out, VEGO_IDLE_INK), mode).toBe(0);
      // Unit at the printed unit's place (baseline), reading digits inside the reading box.
      expect(out).toContain(`x="${Math.round(f.unit.x * 100) / 100}" y="${Math.round(f.unit.y * 100) / 100}"`);
      const pts = [...out.matchAll(/points="([^"]+)"/g)].flatMap((m) => m[1].split(' ').map((q) => q.split(',').map(Number)));
      for (const [, y] of pts) {
        expect(y).toBeGreaterThanOrEqual(f.reading.y - f.reading.size - 0.01);
        expect(y).toBeLessThanOrEqual(f.reading.y + 0.01);
      }
      const hidden = instrumentDisplay({ ...c, config: { measurementMode: mode, showReading: false, displayReading: reading } }, VEGO);
      expect(hidden, mode).toContain(`>${mode}</text>`);
      expect(idle(hidden), mode).toBe(true);
      expect(instrumentLayer({ ...c, config: { measurementMode: mode, showReading: false } }, VEGO)).toBe(VEGO_LAYERS[mode]);
    }
    // °C round-trips through files; unknown modes are dropped.
    expect(parseInstrumentConfig({ measurementMode: '°C' })).toEqual({ measurementMode: '°C' });
    expect(parseInstrumentConfig({ measurementMode: '℉' })).toBeUndefined();
  });

  it('VEGO definitions embedded in older projects (no fields, no layers) keep their earlier layout', () => {
    const { layers: _l, fields: _f, ...inst } = VEGO.instrument!;
    const older = { ...VEGO, instrument: inst };
    const { c } = place(emptyDoc(), older, 0, 0, { config: { measurementMode: 'Ω' } });
    const d = inst.display;
    const out = instrumentDisplay(c, older);
    // Mode alone, large and centred on the screen.
    expect(out).toContain(`x="${Math.round((d.x + d.w / 2) * 100) / 100}"`);
    expect(out).toContain('>Ω</text>');
    expect(instrumentLayer(c, older)).toBeNull();
  });

  it('an optional reading is drawn with the unit; the mode stays visible', () => {
    const { c } = place(emptyDoc(), VEGO, 0, 0, { config: { measurementMode: 'mA', showReading: true, displayReading: '35.2' } });
    const out = instrumentDisplay(c, VEGO);
    expect(segmentsIn(out, VEGO_INK)).toBeGreaterThan(0);
    expect(out).toContain('>mA<');
    // Turned off again: no number (the idle dashes), the stored value is kept.
    const off = { ...c, config: { ...c.config, showReading: false } };
    expect(idle(instrumentDisplay(off, VEGO))).toBe(true);
    expect(off.config.displayReading).toBe('35.2');
    expect(configErrors('vego', resolveConfig({ showReading: true, displayReading: '12a' })).length).toBe(1);
  });

  it('changing the mode never moves the terminals', () => {
    const { c } = place(emptyDoc(), VEGO, 30, 40);
    const p = pinWorldPositions(c, VEGO);
    for (const mode of ['A', 'mA', 'Ω', '°C'] as const) expect(pinWorldPositions({ ...c, config: { measurementMode: mode } }, VEGO)).toEqual(p);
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
    // (After the mode layer, if the symbol has one: VEGO's selector position.)
    expect(svg).toMatch(/<g transform="[^"]*rotate\([^"]*">(<use href="#[^"]+"\/>)?(<text[^>]*>V<\/text>|<g transform="matrix\(-1 0 0 1 )/);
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
    // Wires are never inside an opacity group (they are drawn after the parts since v0.9.2).
    const groups = opacityGroups(svg);
    expect(groups.length).toBeGreaterThan(0);
    expect(svg).toContain('<line');
    for (const inner of groups) expect(inner).not.toContain('<line');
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

  it('older projects keep the instrument definitions they embed: same pins, wires stay attached', () => {
    // A project saved before v0.9.2 embeds the Zoolark of its time (four pins on the right edge).
    const previous: SymbolDef = {
      ...ZOOLARK,
      pins: [
        { id: 'wav', x: 60, y: -30, name: 'WAV' },
        { id: 'ch1', x: 60, y: -10, name: 'CH1' },
        { id: 'ch2', x: 60, y: 10, name: 'CH2' },
        { id: 'gnd', x: 60, y: 30, name: 'GND' },
      ],
    };
    let { doc, c } = place(emptyDoc(), previous, 100, 0);
    doc = wireAll(doc, c, previous);
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    // The embedded definition wins over the current library (resolveSymbol order: document first).
    const sym = resolveSymbol('eim-zoolark', back.symbols, { 'eim-zoolark': ZOOLARK });
    expect(sym.pins.map((p) => [p.id, p.x, p.y])).toEqual(previous.pins.map((p) => [p.id, p.x, p.y]));
    const pins = pinWorldPositions(back.components[0], sym);
    back.wires.forEach((w, i) => expect([w.a.x, w.a.y]).toEqual([pins[i].x, pins[i].y]));
    // The ids of those four pins still exist on the new Zoolark (swapping keeps wires by id).
    for (const id of ['wav', 'ch1', 'ch2', 'gnd']) expect(ZOOLARK.pins.some((p) => p.id === id), id).toBe(true);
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
    expect(exp.svg).toContain('fill="#dc2626"'); // MEGO red terminals
    expect(exp.svg).not.toMatch(/data-id|<script|https?:\/\/(?!www\.w3\.org)/);
  });
});
