// V2 Milestone 5: EIM instruments as idealized functional models. Expected values are analytical
// (Ohm's law, dividers, the first-order low-pass response) and the official ranges.
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import type { InstrumentConfig } from '../types';
import { MEGO, VEGO, ZOOLARK } from './testSymbols';
import { circuit, getSym, id, type CircuitBuilder } from './testkit';
import { simulateDc, terminalVoltage, type SimResult } from './analyze';
import { measure, probeTrace, simulateTran, type TranRun } from './transient';
import type { Netlist } from './netlist/types';
import { instrumentBinding } from './models/instruments';
import { simBindingOf } from './models/compile';

type Run = SimResult & { nl: Netlist };
const V = (r: Run, b: CircuitBuilder, term: string) => {
  const [ref, pin] = term.split('.');
  return terminalVoltage(r.nl, r, b.parts[ref].id, pin).v;
};
const run = (b: CircuitBuilder, off?: string[]) => simulateDc(b.doc, getSym, off ? { off: new Set(off.map(id)) } : {});
const codes = (r: { diagnostics: { code: string; severity: string }[] }, sev?: string) => r.diagnostics.filter((d) => !sev || d.severity === sev).map((d) => d.code);
const inst = (r: Run, ref: string) => r.parts.get(id(ref))?.inst;
const mego = (v: number) => ({ value: '', config: { outputVoltage: v } as InstrumentConfig });
const vego = (mode: InstrumentConfig['measurementMode']) => ({ value: '', config: { measurementMode: mode } as InstrumentConfig });
const zoo = (cfg: InstrumentConfig) => ({ value: '', config: cfg });
const place = (b: CircuitBuilder, sym: string, ref: string, p: { value: string; config: InstrumentConfig }) => b.part(sym, ref, p.value, { config: p.config });

describe('instrument bindings (official symbols, pins verified)', () => {
  it('MEGO, VEGO and Zoolark bind by id; a definition with other pins does not', () => {
    expect(simBindingOf(MEGO)?.model).toBe('mego');
    expect(simBindingOf(VEGO)?.model).toBe('vego');
    expect(simBindingOf(ZOOLARK)?.model).toBe('zoolark');
    expect(instrumentBinding({ ...MEGO, id: 'eim-mego--earlier' })?.model).toBe('mego');
    expect(instrumentBinding({ ...MEGO, pins: MEGO.pins.slice(1) })).toBeUndefined();
  });
});

describe('MEGO: ideal adjustable DC source, one output on both pin pairs', () => {
  const divider = (v: number, pair: 1 | 2 = 1) => {
    const b = circuit();
    place(b, MEGO.id, 'U1', mego(v)).part('resistor_us', 'R1', '1k').part('resistor_us', 'R2', '1k');
    const [p, n] = pair === 1 ? ['U1.terminal-1', 'U1.terminal-2'] : ['U1.terminal-3', 'U1.terminal-4'];
    b.net('A', p, 'R1.1').net('M', 'R1.2', 'R2.1').net('GND', n, 'R2.2');
    return b;
  };
  it('9 V into 1k + 1k: 4.5 V at the midpoint, 4.5 mA, 40.5 mW', () => {
    const b = divider(9);
    const r = run(b);
    expect(codes(r, 'error')).toEqual([]);
    expect(V(r, b, 'R1.2')).toBeCloseTo(4.5, 6);
    const m = inst(r, 'U1')!.mego!;
    expect(m.on).toBe(true);
    expect(m.v).toBeCloseTo(9, 6);
    expect(m.i).toBeCloseTo(4.5e-3, 8);
    expect(m.p).toBeCloseTo(40.5e-3, 8);
    expect(r.parts.get(id('U1'))!.i).toBeCloseTo(4.5e-3, 8);
  });
  it('the second pin pair carries the same output', () => {
    const b = divider(12, 2);
    const r = run(b);
    expect(V(r, b, 'R1.2')).toBeCloseTo(6, 4); // the pairs are tied through 1 mΩ
    expect(inst(r, 'U1')!.mego!.i).toBeCloseTo(6e-3, 7);
  });
  it('switched off: no output, the passive circuit reads 0 V', () => {
    const b = divider(9);
    const r = run(b, ['U1']);
    expect(inst(r, 'U1')!.mego!.on).toBe(false);
    expect(V(r, b, 'R1.2')).toBeCloseTo(0, 12);
    expect(r.parts.get(id('U1'))!.state2).toBe('off');
    expect(r.diagnostics.find((d) => d.code === 'sim-no-source')?.hint).toMatch(/U1 is switched off/);
  });
  it('a voltage outside 3–24 V is an error, never clamped', () => {
    const r = run(divider(2));
    expect(codes(r, 'error')).toContain('sim-value');
    expect(r.diagnostics.find((d) => d.code === 'sim-value')!.message).toMatch(/3–24 V/);
  });
  it('above the rated 6 W: an educational warning', () => {
    const b = circuit();
    place(b, MEGO.id, 'U1', mego(12)).part('resistor_us', 'R1', '10');
    b.net('A', 'U1.terminal-1', 'R1.1').net('GND', 'U1.terminal-2', 'R1.2');
    const r = run(b);
    expect(inst(r, 'U1')!.mego!.p).toBeCloseTo(14.4, 4);
    expect(r.diagnostics.find((d) => d.code === 'sim-rating')?.message).toMatch(/rated 6 W/);
  });
});

describe('VEGO: ideal meter (V: no load, mA / A: series, Ω: test source on an unpowered circuit)', () => {
  const bench = (mode: InstrumentConfig['measurementMode'], how: 'across' | 'series' | 'series-10a') => {
    const b = circuit();
    place(b, MEGO.id, 'U1', mego(5)).part('resistor_us', 'R1', '1k').part('resistor_us', 'R2', '1k');
    place(b, VEGO.id, 'M1', vego(mode));
    if (how === 'across') {
      b.net('A', 'U1.terminal-1', 'R1.1').net('M', 'R1.2', 'R2.1', 'M1.right-terminal').net('GND', 'U1.terminal-2', 'R2.2', 'M1.center-terminal');
    } else {
      const jack = how === 'series' ? 'M1.right-terminal' : 'M1.left-terminal';
      b.net('A', 'U1.terminal-1', jack).net('B', 'M1.center-terminal', 'R1.1').net('M', 'R1.2', 'R2.1').net('GND', 'U1.terminal-2', 'R2.2');
    }
    return b;
  };
  it('V mode across R2: 2.500 V, and the circuit is not loaded', () => {
    const b = bench('V', 'across');
    const r = run(b);
    expect(inst(r, 'M1')!.vego!.value).toBeCloseTo(2.5, 9);
    expect(V(r, b, 'R2.1')).toBeCloseTo(2.5, 9);
    expect(codes(r, 'warning')).toEqual([]);
  });
  it('mA mode in series: 2.500 mA (shown in mA); A mode in the 10A jack: 0.0025 A', () => {
    const r = run(bench('mA', 'series'));
    expect(inst(r, 'M1')!.vego!.value).toBeCloseTo(2.5, 4);
    const ra = run(bench('A', 'series-10a'));
    expect(ra.parts.get(id('M1'))!.inst!.vego!.value).toBeCloseTo(2.5e-3, 7);
  });
  it('mA mode across the supply: OL, fuse warning, and MEGO reports the short circuit', () => {
    const b = circuit();
    place(b, MEGO.id, 'U1', mego(5));
    place(b, VEGO.id, 'M1', vego('mA'));
    b.net('A', 'U1.terminal-1', 'M1.right-terminal').net('GND', 'U1.terminal-2', 'M1.center-terminal');
    const r = run(b);
    expect(inst(r, 'M1')!.vego!.value).toBe('OL');
    expect(r.diagnostics.find((d) => d.code === 'sim-rating')?.message).toMatch(/500 mA/);
    expect(codes(r, 'error')).toContain('sim-short-circuit');
  });
  it('the red lead in the wrong jack for the mode is a warning (and reads nothing there)', () => {
    const r = run(bench('V', 'series-10a'));
    expect(r.diagnostics.find((d) => d.code === 'sim-instrument')?.message).toMatch(/10A jack/);
  });
  it('Ω mode on an unpowered resistor: 4.7 kΩ; open leads: OL', () => {
    const b = circuit();
    b.part('resistor_us', 'R1', '4.7k');
    place(b, VEGO.id, 'M1', vego('Ω'));
    b.net('A', 'R1.1', 'M1.right-terminal').net('B', 'R1.2', 'M1.center-terminal');
    const r = run(b);
    expect(inst(r, 'M1')!.vego!.value as number).toBeCloseTo(4700, 3);
    expect(codes(r)).toEqual([]);
    // Two resistors in series to GND, measured from the top: 4.7k + 2.2k.
    const c = circuit();
    c.part('resistor_us', 'R1', '4.7k').part('resistor_us', 'R2', '2.2k');
    place(c, VEGO.id, 'M1', vego('Ω'));
    c.net('A', 'R1.1', 'M1.right-terminal').net('B', 'R1.2', 'R2.1').net('GND', 'R2.2', 'M1.center-terminal');
    expect(inst(run(c), 'M1')!.vego!.value as number).toBeCloseTo(6900, 3);
    const d = circuit();
    d.part('resistor_us', 'R1', '1k');
    place(d, VEGO.id, 'M1', vego('Ω'));
    d.net('A', 'R1.1', 'M1.right-terminal').net('GND', 'M1.center-terminal');
    expect(inst(run(d), 'M1')!.vego!.value).toBe('OL');
  });
  it('Ω mode in a powered circuit: no reading and a warning; switched off it measures', () => {
    const b = bench('Ω', 'across');
    const r = run(b);
    expect(inst(r, 'M1')!.vego!.value).toBeNull();
    expect(r.diagnostics.find((d) => d.code === 'sim-instrument')?.message).toMatch(/unpowered/);
    // MEGO off: R2 ‖ (R1 + open MEGO… MEGO is open when off) = R2 = 1k.
    const off = run(b, ['U1']);
    expect(off.parts.get(id('M1'))!.inst!.vego!.value as number).toBeCloseTo(1000, 3);
  });
  it('°C: no reading, an info', () => {
    const r = run(bench('°C', 'across'));
    expect(inst(r, 'M1')!.vego!.value).toBeNull();
    expect(r.diagnostics.find((d) => d.code === 'sim-instrument')?.severity).toBe('info');
  });
});

describe('Zoolark: ideal function generator, two 1 MΩ oscilloscope inputs, fixed supplies', () => {
  const lowpass = (cfg: InstrumentConfig) => {
    const b = circuit();
    place(b, ZOOLARK.id, 'Z1', zoo(cfg)).part('resistor_us', 'R1', '1k').part('capacitor', 'C1', '159.155n');
    b.net('W', 'Z1.wav', 'R1.1', 'Z1.ch1').net('OUT', 'R1.2', 'C1.1', 'Z1.ch2').net('GND', 'Z1.gnd', 'C1.2', 'Z1.gnd-ch1', 'Z1.gnd-ch2');
    b.doc = { ...b.doc, simSetup: { analysis: 'tran', stop: 10e-3 } };
    return b;
  };
  const ch = (r: TranRun, which: 'ch1' | 'ch2') => probeTrace(r, { id: which, kind: 'voltage', component: id('Z1'), pin: which, ref: { component: id('Z1'), pin: which === 'ch1' ? 'gnd-ch1' : 'gnd-ch2' } })!;
  it('a 1 kHz sine into an RC low-pass at fc: CH2 is 1/√2 of CH1 (within 1 %)', () => {
    const b = lowpass({ waveform: 'sine', amplitude: '2', frequency: '1', frequencyUnit: 'kHz', dcOffset: '0' });
    const r = simulateTran(b.doc, getSym);
    expect(r.ok).toBe(true);
    const t = r.tran!.t;
    const m1 = measure(t, ch(r, 'ch1').y, 6e-3, 10e-3);
    const m2 = measure(t, ch(r, 'ch2').y, 6e-3, 10e-3);
    expect(m1.pp).toBeCloseTo(4, 2);
    expect(m2.pp / m1.pp).toBeCloseTo(Math.SQRT1_2, 2);
    expect(m2.frequency).toBeCloseTo(1000, 0);
    // The 1 MΩ scope input loads the 1 kΩ source resistance negligibly (0.1 %).
  });
  it('triangle (the default) with an offset: WAV spans offset ± amplitude', () => {
    const b = lowpass({ amplitude: '1.5', frequency: '500', frequencyUnit: 'Hz', dcOffset: '1' });
    const r = simulateTran(b.doc, getSym);
    const m = measure(r.tran!.t, ch(r, 'ch1').y);
    expect(m.max).toBeCloseTo(2.5, 3);
    expect(m.min).toBeCloseTo(-0.5, 3);
    expect(r.compiled.parts.get(id('Z1'))!.wave!.shape).toBe('triangle');
  });
  it('settings outside the official ranges are errors, never clamped', () => {
    for (const cfg of [{ frequency: '2', frequencyUnit: 'MHz' }, { amplitude: '5' }, { dcOffset: '-4.5' }, { frequency: '0.05', frequencyUnit: 'Hz' }] as InstrumentConfig[]) {
      const r = simulateTran(lowpass(cfg).doc, getSym);
      expect(codes(r, 'error')).toContain('sim-value');
    }
  });
  it('the scope input is 1 MΩ: on a 1M / 1M divider from 10 V CH1 reads 3.333 V (loading)', () => {
    const b = circuit();
    place(b, ZOOLARK.id, 'Z1', zoo({})).part('vsource_dc', 'V1', '10V').part('resistor_us', 'R1', '1Meg').part('resistor_us', 'R2', '1Meg');
    b.net('A', 'V1.+', 'R1.1').net('M', 'R1.2', 'R2.1', 'Z1.ch1').net('GND', 'V1.-', 'R2.2', 'Z1.gnd-ch1');
    const r = run(b);
    expect(inst(r, 'Z1')!.zoolark!.ch1).toBeCloseTo(10 / 3, 6);
  });
  it('fixed outputs: +5 V into 1k = 5 mA; −5 V beyond 50 mA warns; inputs beyond ±15 V warn', () => {
    const b = circuit();
    place(b, ZOOLARK.id, 'Z1', zoo({})).part('resistor_us', 'R1', '1k').part('resistor_us', 'R2', '47');
    place(b, MEGO.id, 'U1', mego(24));
    b.net('P', 'Z1.pos-5v', 'R1.1').net('N', 'Z1.neg-5v', 'R2.1').net('H', 'U1.terminal-1', 'Z1.ch2').net('GND', 'Z1.gnd', 'R1.2', 'R2.2', 'U1.terminal-2');
    const r = run(b);
    const z = inst(r, 'Z1')!.zoolark!;
    expect(z.supply.p5).toBeCloseTo(5e-3, 8);
    expect(z.supply.n5).toBeCloseTo(-5 / 47, 6);
    const msgs = r.diagnostics.filter((d) => d.code === 'sim-rating').map((d) => d.message).join(' | ');
    expect(msgs).toMatch(/−5V output delivers .*50(\.0+)? mA limit/);
    expect(msgs).toMatch(/CH2 sees 24\.0+ V/);
  });
  it('DC and PWM pins are not simulated: a warning, the pin is left open', () => {
    const b = circuit();
    place(b, ZOOLARK.id, 'Z1', zoo({})).part('resistor_us', 'R1', '1k');
    b.net('D', 'Z1.dc', 'R1.1').net('GND', 'Z1.gnd', 'R1.2');
    const r = run(b);
    expect(r.diagnostics.find((d) => d.code === 'sim-instrument')?.message).toMatch(/DC output is not simulated/);
  });
  it('the generator runs in the oscilloscope screen mode too', () => {
    const b = lowpass({ instrumentMode: 'oscilloscope', waveform: 'square', amplitude: '1', frequency: '1', frequencyUnit: 'kHz', dcOffset: '0' });
    const r = simulateTran(b.doc, getSym);
    const m = measure(r.tran!.t, ch(r, 'ch1').y);
    expect(m.max).toBeCloseTo(1, 6);
    expect(m.min).toBeCloseTo(-1, 6);
  });
});
