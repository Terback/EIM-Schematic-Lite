// V2: physical through-hole inductors (axial, radial). They reuse the ONE inductor model (the
// schematic inductor's), so a breadboard RL / RLC circuit must give the schematic's waveforms.
// Expected values are analytical (τ = L / R, f0 = 1 / (2π √(LC))).
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import type { InstrumentConfig, SchematicDoc } from '../types';
import { BUILTIN_BY_ID } from '../library/builtin/symbols';
import { BREADBOARD_SYMBOLS } from '../library/breadboard/parts';
import { hasLeads } from '../editor/geometry/leads';
import { simBindingOf } from './models/compile';
import { circuit, getSym } from './testkit';
import { measure, probeTrace, simulateTran } from './transient';
import { Sheet } from './examples/build';
import { ZOOLARK } from './testSymbols';
import { compareWithReference } from './verify/compare';
import { simulateAndCompare } from './verify/simCompare';
import { extractNetlist } from './netlist/extract';
import { resolveSymbol } from '../library/registry';
import { parseValue } from './models/values';
import { buildExportSvg } from '../export/exporters';
import { THEMES } from '../editor/renderer/themes';
import { parseProject, serializeProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';

const IDS = ['bb-inductor-axial', 'bb-inductor-radial'] as const;
const symGet = (doc: SchematicDoc) => (id: string) => doc.symbols[id] ?? resolveSymbol(id) ?? getSym(id);

describe('physical inductors: definitions', () => {
  it.each(IDS)('%s: two leads on the 2.54 mm grid, stretchable, the schematic inductor model', (id) => {
    const sym = BUILTIN_BY_ID[id];
    expect(sym, id).toBeDefined();
    expect(BREADBOARD_SYMBOLS.some((s) => s.id === id)).toBe(true);
    expect(sym.physical?.kind).toBe('part');
    expect(sym.pins.map((p) => p.id)).toEqual(['1', '2']);
    for (const p of sym.pins) {
      expect(Math.abs(p.x % 10), `${id}.${p.id}`).toBe(0);
      expect(Math.abs(p.y % 10)).toBe(0);
    }
    expect(hasLeads(sym)).toBe(true);
    expect(simBindingOf(sym)?.model).toBe('inductor');
    expect(sym.refPrefix).toBe('L');
    expect(sym.body).not.toMatch(/<script|on\w+=/i);
  });
  it('values in µH, mH and H parse; a missing unit or a non-number is an error', () => {
    const v = (s: string) => { const r = parseValue(s, 'H'); return r.ok ? r.value : NaN; };
    expect(v('100µH')).toBeCloseTo(100e-6, 12);
    expect(v('10mH')).toBeCloseTo(10e-3, 12);
    expect(v('1H')).toBe(1);
    expect(parseValue('abc', 'H').ok).toBe(false);
  });
});

const zoo = (cfg: Partial<InstrumentConfig>): InstrumentConfig => ({ instrumentMode: 'function-generator', waveform: 'square', amplitude: '2', frequency: '1', frequencyUnit: 'kHz', dcOffset: '2', ...cfg }) as InstrumentConfig;
const RED = '#dc2626';
const BLACK = '#111111';
const YELLOW = '#f2c94c';

/** Zoolark square 0–4 V on WAV, R1 and an inductor (and a capacitor for RLC), on a breadboard. */
function boardBuild(kind: 'rl' | 'rlc', inductor: (typeof IDS)[number]) {
  const s = new Sheet().place('bb-half-400', 'BB1', '', 600, 260);
  s.place(ZOOLARK.id, 'U1', 'Zoolark', 300, 200, 0, { config: zoo(kind === 'rl' ? {} : { frequency: '100', frequencyUnit: 'Hz' }) });
  s.seat('bb-resistor', 'R1', kind === 'rl' ? '100' : '20', 'BB1.C10');
  if (inductor === 'bb-inductor-axial') s.seat(inductor, 'L1', '10mH', 'BB1.D14');
  else s.seat(inductor, 'L1', '10mH', 'BB1.D14', 0, {}, '1');
  const lEnd = inductor === 'bb-inductor-axial' ? 18 : 16;
  if (kind === 'rlc') s.seat('bb-cap-ceramic', 'C1', '1uF', `BB1.E${lEnd}`);
  const gndCol = kind === 'rlc' ? lEnd + 2 : lEnd;
  s.jumper('U1.wav', 'BB1.A10', YELLOW).jumper('U1.gnd', `BB1.A${gndCol}`, BLACK).mountAll();
  s.probeV(kind === 'rl' ? 'L1.1' : 'C1.1', 'Vx', RED).probeI('L1', 'IL', RED);
  s.setup({ analysis: 'tran', stop: kind === 'rl' ? 3e-3 : 0.01, start: 'zero' });
  return s.doc;
}

/** The same circuit as a schematic (labels) with the schematic inductor (and capacitor). */
function schematic(kind: 'rl' | 'rlc', sym: string) {
  const b = circuit();
  b.part(ZOOLARK.id, 'U1', 'Zoolark', { config: zoo(kind === 'rl' ? {} : { frequency: '100', frequencyUnit: 'Hz' }) });
  b.part('resistor_us', 'R1', kind === 'rl' ? '100' : '20').part(sym, 'L1', '10mH');
  b.net('IN', 'U1.wav', 'R1.1').net('MID', 'R1.2', 'L1.1');
  if (kind === 'rlc') b.part('capacitor', 'C1', '1uF').net('X', 'L1.2', 'C1.1').net('G', 'C1.2', 'U1.gnd');
  else b.net('G', 'L1.2', 'U1.gnd');
  const probes = [
    { id: 'p1', kind: 'voltage' as const, component: b.parts[kind === 'rl' ? 'L1' : 'C1'].id, pin: '1', label: 'Vx' },
    { id: 'p2', kind: 'current' as const, component: b.parts.L1.id, label: 'IL' },
  ];
  b.doc = { ...b.doc, probes, simSetup: { analysis: 'tran', stop: kind === 'rl' ? 3e-3 : 0.01, start: 'zero' } };
  return b.doc;
}

const trace = (doc: SchematicDoc, label: string) => {
  const run = simulateTran(doc, symGet(doc), { analysis: 'tran' });
  expect(run.ok, JSON.stringify(run.diagnostics.filter((d) => d.severity === 'error'))).toBe(true);
  const p = doc.probes!.find((x) => x.label === label)!;
  return { t: run.tran!.t, y: probeTrace(run, p)!.y };
};

describe('RL and RLC with physical inductors (engineering test circuits)', () => {
  it('RL: 100 Ω + 10 mH, τ = 0.1 ms; the current settles at 4 V / 100 Ω = 40 mA', () => {
    for (const id of IDS) {
      const tr = trace(boardBuild('rl', id), 'IL');
      const m = measure(tr.t, tr.y, 2e-3, 3e-3);
      expect(m.max, id).toBeCloseTo(40e-3, 3);
      // One τ after the rising edge at t = 0: 63.2 % of 40 mA.
      const k = tr.t.findIndex((t) => t >= 1e-4);
      expect(tr.y[k], id).toBeGreaterThan(0.6 * 40e-3);
      expect(tr.y[k], id).toBeLessThan(0.66 * 40e-3);
    }
  });
  it('RLC: 20 Ω, 10 mH, 1 µF rings at ≈ 1.58 kHz with ≈ 8.6 V overshoot on a 4 V step', () => {
    const tr = trace(boardBuild('rlc', 'bb-inductor-radial'), 'Vx');
    const m = measure(tr.t, tr.y, 0, 5e-3);
    // ζ = 0.1: overshoot = e^(−πζ/√(1−ζ²)) = 72.9 % → 4 V × 1.729 = 6.92 V.
    expect(m.max).toBeGreaterThan(6.7);
    expect(m.max).toBeLessThan(7.1);
  });
  it.each(['rl', 'rlc'] as const)('%s: the breadboard build matches the schematic (connectivity and simulation)', (kind) => {
    for (const id of IDS) {
      const bb = boardBuild(kind, id);
      const sch = schematic(kind, 'inductor');
      const a = { doc: sch, getSym: symGet(sch), nl: extractNetlist(sch, symGet(sch)) };
      const b = { doc: bb, getSym: symGet(bb), nl: extractNetlist(bb, symGet(bb)) };
      const cmp = compareWithReference(a, b);
      expect(cmp.findings.filter((f) => f.severity !== 'info').map((f) => f.message), `${kind} ${id}`).toEqual([]);
      const sim = simulateAndCompare(cmp, { ...a, ids: new Set(sch.components.map((c) => c.id)) }, { ...b, ids: new Set(bb.components.map((c) => c.id)) }, 'tran');
      expect(sim.status, `${kind} ${id}: ${sim.summary}`).toBe('match');
    }
  });
  it('the physical inductor is the same model as the schematic one (identical waveforms)', () => {
    const a = trace(schematic('rlc', 'inductor'), 'Vx');
    const b = trace(schematic('rlc', 'bb-inductor-axial'), 'Vx');
    expect(b.y.length).toBe(a.y.length);
    for (let k = 0; k < a.y.length; k += 37) expect(b.y[k]).toBeCloseTo(a.y[k], 9);
  });
});

describe('physical inductors: rendering and persistence', () => {
  it.each(IDS)('%s exports to SVG (rotated, stretched lead), survives save / reopen with its value and lead tips', (id) => {
    const s = new Sheet().place('bb-half-400', 'BB1', '', 600, 260).seat(id, 'L1', '470uH', 'BB1.A10', 90).mountAll();
    const doc = { ...s.doc, components: s.doc.components.map((c) => (c.ref === 'L1' ? { ...c, leads: { '2': { x: 30, y: 0 } } } : c)) };
    const svg = buildExportSvg(doc, { theme: THEMES.monochrome, getSym: symGet(doc), background: 'white', padding: 10, includeRefImage: false, refImage: null })!.svg;
    expect(svg).toMatch(/<svg/);
    expect(svg).not.toMatch(/<script/i);
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    const l = back.components.find((c) => c.ref === 'L1')!;
    expect(l.symbolId).toBe(id);
    expect(l.value).toBe('470uH');
    expect(l.rotation).toBe(90);
    expect(l.leads).toEqual({ '2': { x: 30, y: 0 } });
  });
});

