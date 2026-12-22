// V2.1.5: the physical (DO-35 glass) Zener diode. It reuses the ONE Zener model of the schematic
// `diode_zener` symbol (voltage from the value text), so a breadboard shunt regulator must give the
// schematic's readings, and a part seated the wrong way round must be reported as reversed.
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import type { SchematicDoc } from '../types';
import { BUILTIN_BY_ID } from '../library/builtin/symbols';
import { BREADBOARD_SYMBOLS } from '../library/breadboard/parts';
import { hasLeads } from '../editor/geometry/leads';
import { simBindingOf } from './models/compile';
import { circuit, getSym } from './testkit';
import { Sheet } from './examples/build';
import { MEGO } from './testSymbols';
import { compareWithReference } from './verify/compare';
import { simulateAndCompare } from './verify/simCompare';
import { extractNetlist } from './netlist/extract';
import { resolveSymbol } from '../library/registry';
import { simulateDc } from './analyze';
import { probeReading } from './probes';
import { buildExportSvg } from '../export/exporters';
import { THEMES } from '../editor/renderer/themes';
import { parseProject, serializeProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';

const symGet = (doc: SchematicDoc) => (id: string) => doc.symbols[id] ?? resolveSymbol(id) ?? getSym(id);
const RED = '#dc2626';
const BLACK = '#111111';
const BLUE = '#2563eb';
const GREEN = '#16a34a';

describe('physical Zener diode: definition and polarity', () => {
  const sym = BUILTIN_BY_ID['bb-zener'];
  it('two leads on the 2.54 mm grid, stretchable, listed in the Breadboard Library', () => {
    expect(sym).toBeDefined();
    expect(BREADBOARD_SYMBOLS.some((s) => s.id === 'bb-zener')).toBe(true);
    expect(sym.physical?.kind).toBe('part');
    expect(sym.refPrefix).toBe('D');
    expect(sym.pins.map((p) => [p.id, p.name])).toEqual([['1', 'Anode'], ['2', 'Cathode (band)']]);
    for (const p of sym.pins) {
      expect(Math.abs(p.x % 10)).toBe(0);
      expect(Math.abs(p.y % 10)).toBe(0);
    }
    expect(hasLeads(sym)).toBe(true);
    expect(sym.body).not.toMatch(/<script|on\w+=/i);
  });
  it('the black cathode band is drawn on the pin 2 (cathode) side of the body', () => {
    const band = /<rect x="([-\d.]+)"[^>]*fill="#1d1d1f"/.exec(sym.body);
    expect(band, 'cathode band').not.toBeNull();
    const pin2 = sym.pins.find((p) => p.id === '2')!;
    expect(Math.sign(Number(band![1]))).toBe(Math.sign(pin2.x));
  });
  it('binds the schematic Zener model: pin 1 = anode, pin 2 = cathode', () => {
    const b = simBindingOf(sym)!;
    const sch = simBindingOf(BUILTIN_BY_ID.diode_zener)!;
    expect(b.model).toBe('zener');
    expect(b.model).toBe(sch.model);
    expect(b.pins).toEqual({ a: '1', k: '2' });
  });
});

/** MEGO 9 V → R1 470 Ω → Zener (cathode) → GND, on a half breadboard. */
function boardBuild(value = '5V1', reversed = false) {
  const s = new Sheet().place('bb-half-400', 'BB1', '', 600, 260);
  s.seat(MEGO.id, 'U1', 'MEGO', 'BB1.TN2', 90, { config: { outputVoltage: 9 } }, 'terminal-1');
  s.seat('bb-resistor', 'R1', '470', 'BB1.C10');
  // Normal: cathode (band, pin 2) on column 14 with R1, anode on column 18 (GND).
  s.seat('bb-zener', 'D1', value, 'BB1.D14', reversed ? 0 : 180, {}, reversed ? '1' : '2');
  s.jumper('BB1.BN9', 'BB1.A10', RED).jumper('BB1.BP17', 'BB1.A18', BLACK).mountAll();
  s.probeV('R1.2', 'Vz', BLUE).probeI('R1', 'I(R1)', GREEN);
  return s.doc;
}

/** The same regulator as a schematic. */
function schematic(value = '5V1', sym = 'diode_zener') {
  const b = circuit();
  b.part(MEGO.id, 'U1', 'MEGO', { config: { outputVoltage: 9 } }).part('resistor_us', 'R1', '470').part(sym, 'D1', value);
  const [a, k] = sym === 'diode_zener' ? ['D1.A', 'D1.K'] : ['D1.1', 'D1.2'];
  b.net('IN', 'U1.terminal-1', 'R1.1').net('Z', 'R1.2', k).net('G', a, 'U1.terminal-2');
  b.doc = { ...b.doc, probes: [
    { id: 'p1', kind: 'voltage', component: b.parts.R1.id, pin: '2', label: 'Vz' },
    { id: 'p2', kind: 'current', component: b.parts.R1.id, label: 'I(R1)' },
  ] };
  return b.doc;
}

const readings = (doc: SchematicDoc) => {
  const res = simulateDc(doc, symGet(doc));
  expect(res.ok, JSON.stringify(res.diagnostics.filter((d) => d.severity === 'error'))).toBe(true);
  return Object.fromEntries((doc.probes ?? []).map((p) => [p.label!, probeReading(p, res.nl, res).value as number]));
};

describe('physical Zener diode: simulation', () => {
  it('shunt regulator: 9 V through 470 Ω holds the cathode near 5.1 V; I = (9 − Vz) / 470', () => {
    const r = readings(boardBuild());
    expect(r.Vz).toBeGreaterThan(5.0);
    expect(r.Vz).toBeLessThan(5.2);
    expect(r['I(R1)']).toBeCloseTo((9 - r.Vz) / 470, 6);
  });
  it('the value sets the Zener voltage (3V3 → about 3.3 V)', () => {
    const r = readings(boardBuild('3V3'));
    expect(r.Vz).toBeGreaterThan(3.2);
    expect(r.Vz).toBeLessThan(3.4);
  });
  it('the physical part is the same model as the schematic symbol (identical readings)', () => {
    const a = readings(schematic());
    const b = readings(schematic('5V1', 'bb-zener'));
    expect(b.Vz).toBeCloseTo(a.Vz, 9);
    expect(b['I(R1)']).toBeCloseTo(a['I(R1)'], 12);
  });
  it('seated the wrong way round it conducts forward: the cathode node sits at one diode drop', () => {
    const r = readings(boardBuild('5V1', true));
    expect(r.Vz).toBeGreaterThan(0.5);
    expect(r.Vz).toBeLessThan(1.0);
  });
  it('an invalid value is an error, never a default voltage', () => {
    const doc = boardBuild('zener');
    const res = simulateDc(doc, symGet(doc));
    const err = res.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message).join(' ');
    expect(err).toMatch(/not a Zener voltage/);
    expect(res.parts.get(doc.components.find((c) => c.ref === 'D1')!.id)?.state).not.toBe('ok');
  });
});

describe('physical Zener diode: schematic ↔ breadboard verification', () => {
  const pair = (bb: SchematicDoc) => {
    const sch = schematic();
    const a = { doc: sch, getSym: symGet(sch), nl: extractNetlist(sch, symGet(sch)) };
    const b = { doc: bb, getSym: symGet(bb), nl: extractNetlist(bb, symGet(bb)) };
    return { a, b, sch, cmp: compareWithReference(a, b) };
  };
  it('the breadboard build matches the schematic (connectivity and DC simulation)', () => {
    const bb = boardBuild();
    const { a, b, sch, cmp } = pair(bb);
    expect(cmp.findings.filter((f) => f.severity !== 'info').map((f) => f.message)).toEqual([]);
    const sim = simulateAndCompare(cmp, { ...a, ids: new Set(sch.components.map((c) => c.id)) }, { ...b, ids: new Set(bb.components.map((c) => c.id)) }, 'dc');
    expect(sim.status, sim.summary).toBe('match');
  });
  it('a reversed Zener on the board is reported as reversed', () => {
    const { cmp } = pair(boardBuild('5V1', true));
    const errors = cmp.findings.filter((f) => f.severity === 'error');
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.map((f) => f.message).join(' ')).toMatch(/wrong way round/);
  });
});

describe('physical Zener diode: rendering and persistence', () => {
  it('exports to SVG and survives save / reopen with its value, rotation and lead tips', () => {
    const s = new Sheet().place('bb-half-400', 'BB1', '', 600, 260).seat('bb-zener', 'D1', '12V', 'BB1.A10', 90).mountAll();
    const doc = { ...s.doc, components: s.doc.components.map((c) => (c.ref === 'D1' ? { ...c, leads: { '2': { x: 30, y: 0 } } } : c)) };
    const svg = buildExportSvg(doc, { theme: THEMES.monochrome, getSym: symGet(doc), background: 'white', padding: 10, includeRefImage: false, refImage: null })!.svg;
    expect(svg).toMatch(/<svg/);
    expect(svg).not.toMatch(/<script/i);
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    const d = back.components.find((c) => c.ref === 'D1')!;
    expect(d.symbolId).toBe('bb-zener');
    expect(d.value).toBe('12V');
    expect(d.rotation).toBe(90);
    expect(d.leads).toEqual({ '2': { x: 30, y: 0 } });
  });
});
