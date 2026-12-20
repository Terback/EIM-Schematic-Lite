// V2: MEGO Dual as an idealized dual supply (EIM MEGO Dual documentation: +VCC up to +12 V,
// −VCC down to −12 V, an ON/OFF per channel; one common COM by the owner's decision). Expected
// values are analytical (Ohm's law, the ideal inverting / non-inverting gains).
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import type { InstrumentConfig } from '../types';
import { MEGO_DUAL } from './testSymbols';
import { circuit, getSym, id, type CircuitBuilder } from './testkit';
import { simulateDc, terminalVoltage, type SimResult } from './analyze';
import { simulateTran, snapshotAt } from './transient';
import type { Netlist } from './netlist/types';
import { dualChannelKey, megoDualVoltages } from './models/instruments';
import { simBindingOf } from './models/compile';
import { compareViews, type Side } from './verify/compare';
import { instPanelText, instText } from './instrumentReadings';
import { configErrors, resolveConfig } from '../editor/instruments';
import { serializeProject, parseProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';
import { extractNetlist } from './netlist/extract';
import { searchSymbols } from '../library/search';

type Run = SimResult & { nl: Netlist };
const V = (r: Run, b: CircuitBuilder, term: string) => {
  const [ref, pin] = term.split('.');
  return terminalVoltage(r.nl, r, b.parts[ref].id, pin).v;
};
const codes = (r: { diagnostics: { code: string; severity: string }[] }, sev?: string) => r.diagnostics.filter((d) => !sev || d.severity === sev).map((d) => d.code);
const dual = (pos: number, neg: number) => ({ config: { positiveVoltage: pos, negativeVoltage: neg } as InstrumentConfig });
const run = (b: CircuitBuilder, off: string[] = []) => simulateDc(b.doc, getSym, { off: new Set(off) });
const d = (r: Run) => r.parts.get(id('U1'))!.inst!.megoDual!;

/** +VCC → R1 → COM and −VCC → R2 → COM, COM on the given GND terminal(s). */
function loads(pos: number, neg: number, com: string[] = ['gnd-left'], ground = true) {
  const b = circuit();
  b.part(MEGO_DUAL.id, 'U1', '', dual(pos, neg)).part('resistor_us', 'R1', '1k').part('resistor_us', 'R2', '2k');
  b.net('VP', 'U1.vcc-positive', 'R1.1').net('VN', 'U1.vcc-negative', 'R2.1');
  b.net(ground ? 'GND' : 'COM', ...com.map((g) => `U1.${g}`), 'R1.2', 'R2.2');
  return b;
}

describe('MEGO Dual binding and settings', () => {
  it('binds the official symbol by its four pins (an --earlier copy too)', () => {
    expect(simBindingOf(MEGO_DUAL)?.model).toBe('mego-dual');
    expect(simBindingOf(MEGO_DUAL)?.pins).toEqual({ p: 'vcc-positive', g: 'gnd-left', g2: 'gnd-right', n: 'vcc-negative' });
    expect(simBindingOf({ ...MEGO_DUAL, id: 'eim-mego-dual--earlier' })?.model).toBe('mego-dual');
    expect(simBindingOf({ ...MEGO_DUAL, pins: MEGO_DUAL.pins.slice(1) })).toBeUndefined();
  });
  it('range 0…+12 V and −12…0 V from the documentation: errors, never clamped', () => {
    const c = (pos: number, neg: number) => ({ id: 'x', symbolId: MEGO_DUAL.id, x: 0, y: 0, rotation: 0 as const, mirror: false, ref: 'U1', value: '', name: '', showRef: true, showValue: true, ...dual(pos, neg) });
    expect(megoDualVoltages(c(12, -12))).toEqual({ ok: true, pos: 12, neg: -12 });
    expect(megoDualVoltages(c(0, 0)).ok).toBe(true);
    expect(megoDualVoltages(c(12.1, -5)).ok).toBe(false);
    expect(megoDualVoltages(c(5, -12.5)).ok).toBe(false);
    expect(megoDualVoltages(c(5, 3)).ok).toBe(false); // a wrong sign is invalid, never flipped
    const rc = (positiveVoltage: number, negativeVoltage: number) => resolveConfig({ positiveVoltage, negativeVoltage });
    expect(configErrors('mego-dual', rc(13, -5)).length).toBeGreaterThan(0);
    expect(configErrors('mego-dual', rc(12, -12))).toEqual([]);
    // An old project's unchanged out-of-range value stays editable (the simulation still reports it).
    expect(configErrors('mego-dual', rc(15, -5), rc(15, -5))).toEqual([]);
  });
  it('is found by the documented aliases', () => {
    for (const q of ['Dual power supply', 'Dual DC supply', 'Bipolar power supply', 'Positive and negative supply', 'Split supply', 'Dual voltage source']) {
      expect(searchSymbols(q, [MEGO_DUAL]).map((s) => s.id), q).toContain('eim-mego-dual');
    }
  });
});

describe('MEGO Dual DC: two ideal outputs around one common COM', () => {
  it('+12 V and −12 V at the same time; currents and powers per channel', () => {
    const b = loads(12, -12);
    const r = run(b);
    expect(codes(r, 'error')).toEqual([]);
    expect(V(r, b, 'R1.1')).toBeCloseTo(12, 6);
    expect(V(r, b, 'R2.1')).toBeCloseTo(-12, 6);
    const m = d(r);
    expect(m.pos).toMatchObject({ on: true });
    expect(m.pos.v).toBeCloseTo(12, 6);
    expect(m.pos.i).toBeCloseTo(12e-3, 8);
    expect(m.pos.p).toBeCloseTo(0.144, 6);
    expect(m.neg.v).toBeCloseTo(-12, 6);
    expect(m.neg.i).toBeCloseTo(-6e-3, 8); // −VCC sinks the current of its load
    expect(m.neg.p).toBeCloseTo(0.072, 6);
    expect(instText(r.parts.get(id('U1'))!.inst)).toBe('12.00 V / -12.00 V');
    expect(instPanelText(r.parts.get(id('U1'))!.inst)).toMatch(/^\+: 12\.0 V · 12\.0 mA {2}−: -12\.0 V · 6\.00 mA$/);
    // No current limit is documented: an info note says the outputs are ideal.
    expect(r.diagnostics.some((x) => x.code === 'sim-instrument' && x.severity === 'info' && /no current or power limit/.test(x.message))).toBe(true);
  });
  it('one MEGO Dual: +12 V and −12 V around COM 0 V, 24 V between +VCC and −VCC', () => {
    const b = circuit();
    b.part(MEGO_DUAL.id, 'U1', '', dual(12, -12)).part('resistor_us', 'R1', '2.4k');
    // A load across the two outputs only (COM to GND): it sees the full 24 V.
    b.net('VP', 'U1.vcc-positive', 'R1.1').net('VN', 'U1.vcc-negative', 'R1.2').net('GND', 'U1.gnd-left');
    const r = run(b);
    expect(codes(r, 'error')).toEqual([]);
    expect(V(r, b, 'R1.1')).toBeCloseTo(12, 6);
    expect(V(r, b, 'R1.2')).toBeCloseTo(-12, 6);
    expect(V(r, b, 'R1.1') - V(r, b, 'R1.2')).toBeCloseTo(24, 6);
    expect(d(r).pos.i).toBeCloseTo(10e-3, 8); // 24 V / 2.4 kΩ, out of +VCC …
    expect(d(r).neg.i).toBeCloseTo(-10e-3, 8); // … and back into −VCC
  });
  it('asymmetric settings (+5 V / −9 V)', () => {
    const b = loads(5, -9);
    const r = run(b);
    expect(V(r, b, 'R1.1')).toBeCloseTo(5, 6);
    expect(V(r, b, 'R2.1')).toBeCloseTo(-9, 6);
  });
  it('either GND terminal is COM: left, right or both give the same circuit', () => {
    for (const com of [['gnd-left'], ['gnd-right'], ['gnd-left', 'gnd-right']]) {
      const b = loads(12, -12, com);
      const r = run(b);
      expect(codes(r, 'error'), com.join()).toEqual([]);
      // Through the 1 mΩ COM tie: a few µV.
      expect(V(r, b, 'R1.1'), com.join()).toBeCloseTo(12, 4);
      expect(V(r, b, 'R2.1'), com.join()).toBeCloseTo(-12, 4);
    }
  });
  it('the +VCC load on GND Left and the −VCC load on GND Right still share COM', () => {
    const b = circuit();
    b.part(MEGO_DUAL.id, 'U1', '', dual(12, -12)).part('resistor_us', 'R1', '1k').part('resistor_us', 'R2', '1k');
    b.net('VP', 'U1.vcc-positive', 'R1.1').net('VN', 'U1.vcc-negative', 'R2.1').net('CL', 'U1.gnd-left', 'R1.2').net('CR', 'U1.gnd-right', 'R2.2');
    const r = run(b);
    expect(codes(r, 'error')).toEqual([]);
    expect(d(r).pos.i).toBeCloseTo(12e-3, 6);
    expect(d(r).neg.i).toBeCloseTo(-12e-3, 6);
  });
  it('without a GND symbol, COM is the 0 V reference', () => {
    const b = loads(12, -12, ['gnd-right'], false);
    const r = run(b);
    expect(codes(r, 'error')).toEqual([]);
    expect(V(r, b, 'R1.1')).toBeCloseTo(12, 5);
    expect(V(r, b, 'R2.1')).toBeCloseTo(-12, 5);
    expect(r.diagnostics.find((x) => x.code === 'sim-reference')?.message).toMatch(/common GND \(COM\) of MEGO Dual U1/);
  });
  it('each channel switches off on its own; both off = no source', () => {
    const b = loads(12, -12);
    let r = run(b, [dualChannelKey(id('U1'), 'neg')]);
    expect(d(r).pos.on).toBe(true);
    expect(d(r).neg.on).toBe(false);
    expect(V(r, b, 'R1.1')).toBeCloseTo(12, 6);
    expect(V(r, b, 'R2.1')).toBeCloseTo(0, 9);
    expect(r.parts.get(id('U1'))!.state2).toBe('negative channel off');
    r = run(b, [dualChannelKey(id('U1'), 'pos'), dualChannelKey(id('U1'), 'neg')]);
    expect(r.diagnostics.find((x) => x.code === 'sim-no-source')?.hint).toMatch(/U1 is switched off/);
  });
  it('an out-of-range setting is an error, never clamped', () => {
    const r = run(loads(15, -12));
    expect(codes(r, 'error')).toContain('sim-value');
    expect(r.diagnostics.find((x) => x.code === 'sim-value')!.message).toMatch(/\+12 V range/);
  });
  it('a dead short on an output is reported (ideal model)', () => {
    const b = circuit();
    b.part(MEGO_DUAL.id, 'U1', '', dual(12, -12)).part('resistor_us', 'R1', '0.01');
    b.net('VP', 'U1.vcc-positive', 'R1.1').net('GND', 'U1.gnd-left', 'R1.2');
    const r = run(b);
    expect(r.diagnostics.some((x) => x.code === 'sim-rating' && /practically a short circuit/.test(x.message))).toBe(true);
  });
});

describe('MEGO Dual with a TL072 (±12 V, pin 8 = +VCC, pin 4 = −VCC)', () => {
  /** Inverting amplifier: Rin 10k, Rf 47k; Vin from a DC source. */
  const inverting = (vin: string) => {
    const b = circuit();
    b.part(MEGO_DUAL.id, 'U1', '', dual(12, -12)).part('bb-tl072', 'U2', 'TL072').part('vsource_dc', 'VI', vin).part('resistor_us', 'RIN', '10k').part('resistor_us', 'RF', '47k').part('resistor_us', 'RL', '10k');
    b.net('VCC', 'U1.vcc-positive', 'U2.8').net('VEE', 'U1.vcc-negative', 'U2.4').net('GND', 'U1.gnd-left', 'VI.-', 'U2.3', 'RL.2');
    b.net('IN', 'VI.+', 'RIN.1').net('INV', 'RIN.2', 'RF.1', 'U2.2').net('OUT', 'RF.2', 'U2.1', 'RL.1');
    return b;
  };
  it('gain −4.7 for ±1 V inputs (both output polarities inside ±12 V rails)', () => {
    for (const vin of [1, -1]) {
      const b = inverting(`${vin}V`);
      const r = run(b);
      expect(codes(r, 'error'), String(vin)).toEqual([]);
      expect(V(r, b, 'U2.1')).toBeCloseTo(-4.7 * vin, 2);
    }
  });
});

describe('MEGO Dual in a transient run', () => {
  it('outputs are constant over time; a snapshot reads both channels', () => {
    const b = loads(12, -12);
    b.doc = { ...b.doc, simSetup: { analysis: 'tran', stop: 1e-3 } };
    const tr = simulateTran(b.doc, getSym, { off: new Set(), analysis: 'tran' });
    expect(tr.ok).toBe(true);
    const snap = snapshotAt(tr, Math.floor(tr.tran!.points / 2));
    const m = snap.parts.get(id('U1'))!.inst!.megoDual!;
    expect(m.pos.v).toBeCloseTo(12, 6);
    expect(m.neg.v).toBeCloseTo(-12, 6);
  });
});

describe('MEGO Dual compare and persistence', () => {
  it('GND Left and GND Right are one COM in the comparison', () => {
    const a = loads(12, -12, ['gnd-left']);
    const b = loads(12, -12, ['gnd-right']);
    const side = (x: CircuitBuilder): Side => ({ doc: x.doc, getSym, nl: extractNetlist(x.doc, getSym), ids: new Set(x.doc.components.map((c) => c.id)) });
    expect(compareViews(side(a), side(b)).findings.filter((f) => f.severity !== 'info')).toEqual([]);
    // +VCC and −VCC exchanged on the other side: a wiring difference, not a match.
    const swapped = circuit();
    swapped.part(MEGO_DUAL.id, 'U1', '', dual(12, -12)).part('resistor_us', 'R1', '1k').part('resistor_us', 'R2', '2k');
    swapped.net('VP', 'U1.vcc-negative', 'R1.1').net('VN', 'U1.vcc-positive', 'R2.1').net('GND', 'U1.gnd-left', 'R1.2', 'R2.2');
    expect(compareViews(side(a), side(swapped)).findings.some((f) => f.severity === 'error')).toBe(true);
  });
  it('settings survive save / reopen', () => {
    const b = loads(9.5, -7.5);
    const back = parseProject(serializeProject(b.doc, DEFAULT_SETTINGS, null));
    const c = back.doc.components.find((x) => x.symbolId === MEGO_DUAL.id)!;
    const cfg = resolveConfig(c.config, MEGO_DUAL);
    expect(cfg.positiveVoltage).toBe(9.5);
    expect(cfg.negativeVoltage).toBe(-7.5);
  });
});
