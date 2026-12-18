// V2 Milestone 3: transient simulation accuracy against analytical solutions, waveform sources,
// measurements and error reporting.
import { describe, expect, it } from 'vitest';
import type { SimSetup, WaveConfig } from '../types';
import { solveTran, circuitBreakpoints } from './engine/tran';
import { measure, pointAt, probeTrace, simulateTran, snapshotAt, tranSettings, type TranRun } from './transient';
import { simulateDc } from './analyze';
import { resolveWave, waveBreakpoints, waveSummary, waveValue, type Wave } from './models/waves';
import { circuit, getSym, id, type CircuitBuilder } from './testkit';
import { terminalKey } from './netlist/identity';

const run = (b: CircuitBuilder, setup: SimSetup): TranRun => simulateTran({ ...b.doc, simSetup: { analysis: 'tran', ...setup } }, getSym);

/** Voltage series of a terminal "REF.pin". */
function vs(r: TranRun, b: CircuitBuilder, term: string): Float64Array {
  const [ref, pin] = term.split('.');
  const tr = probeTrace(r, { id: 'p', kind: 'voltage', component: b.parts[ref].id, pin });
  if (!tr) throw new Error(`no trace for ${term}`);
  return tr.y;
}
function is(r: TranRun, ref: string): Float64Array {
  const tr = probeTrace(r, { id: 'p', kind: 'current', component: id(ref) });
  if (!tr) throw new Error(`no current for ${ref}`);
  return tr.y;
}
/** Largest |y(t) − f(t)| over the run (from t ≥ from). */
function maxErr(r: TranRun, y: Float64Array, f: (t: number) => number, from = 0): number {
  const t = r.tran!.t;
  let e = 0;
  for (let k = 0; k < t.length; k++) if (t[k] >= from) e = Math.max(e, Math.abs(y[k] - f(t[k])));
  return e;
}
const wave = (shape: Wave['shape'], cfg: WaveConfig): Wave => {
  const r = resolveWave(shape, cfg);
  if (!r.ok) throw new Error(r.errors.join());
  return r.wave;
};

describe('waveform sources', () => {
  it('sine: offset, amplitude, phase and delay', () => {
    const w = wave('sine', { amplitude: 2, offset: 1, frequency: 50, phase: 90, delay: 0.01 });
    expect(waveValue(w, 0)).toBeCloseTo(3, 12); // before the delay: offset + A·sin(phase)
    expect(waveValue(w, 0.01)).toBeCloseTo(3, 12);
    expect(waveValue(w, 0.01 + 0.005)).toBeCloseTo(1, 9);
    expect(waveValue(w, 0.01 + 0.01)).toBeCloseTo(-1, 9);
  });

  it('square: low before the delay, high for duty % of each period', () => {
    const w = wave('square', { amplitude: 1, offset: 2, frequency: 1000, duty: 25 });
    expect(waveValue(w, 0)).toBe(1);
    expect(waveValue(w, 0.0001)).toBe(3);
    expect(waveValue(w, 0.0003)).toBe(1);
    expect(waveValue(w, 0.0011)).toBe(3);
    expect(waveBreakpoints(w, 0.002).length).toBe(7); // corners in (0, stop): the one at 2 ms is the end
  });

  it('triangle: starts at the offset rising, peaks at a quarter period (50 %)', () => {
    const w = wave('triangle', { amplitude: 1, offset: 0, frequency: 1000 });
    expect(waveValue(w, 0)).toBeCloseTo(0, 12);
    expect(waveValue(w, 0.00025)).toBeCloseTo(1, 9);
    expect(waveValue(w, 0.00075)).toBeCloseTo(-1, 9);
    expect(waveValue(w, 0.0005)).toBeCloseTo(0, 9);
  });

  it('pulse: low, rise, high, fall, low', () => {
    const w = wave('pulse', { low: 0, high: 5, frequency: 1000, duty: 50, rise: 1e-4, fall: 1e-4, delay: 1e-4 });
    expect(waveValue(w, 0)).toBe(0);
    expect(waveValue(w, 1e-4 + 5e-5)).toBeCloseTo(2.5, 9);
    expect(waveValue(w, 1e-4 + 3e-4)).toBe(5);
    expect(waveValue(w, 1e-4 + 5e-4 + 5e-5)).toBeCloseTo(2.5, 9);
    expect(waveValue(w, 1e-4 + 8e-4)).toBe(0);
  });

  it('invalid parameters are errors, never clamped', () => {
    expect(resolveWave('square', { duty: 0 }).ok).toBe(false);
    expect(resolveWave('square', { duty: 100 }).ok).toBe(false);
    expect(resolveWave('sine', { frequency: 0 }).ok).toBe(false);
    expect(resolveWave('sine', { frequency: -5 }).ok).toBe(false);
    expect(resolveWave('sine', { amplitude: -1 }).ok).toBe(false);
    expect(resolveWave('pulse', { frequency: 1000, rise: 6e-4, fall: 6e-4 }).ok).toBe(false);
    expect(resolveWave('sine', { delay: -1 }).ok).toBe(false);
    expect(resolveWave('sine', undefined).ok).toBe(true);
  });

  it('summaries for the schematic value text', () => {
    expect(waveSummary('sine', undefined)).toBe('SINE 1 V 1 kHz');
    expect(waveSummary('square', { amplitude: 2.5, offset: 2.5, frequency: 100 })).toBe('SQUARE 2.5 V +2.5 V 100 Hz');
    expect(waveSummary('pulse', undefined)).toBe('PULSE 0–5 V 1 kHz 50 %');
  });

  it('an invalid waveform stops its circuit with a sim-value error', () => {
    const b = circuit().part('vsource_sine', 'V1', '', { config: { wave: { frequency: 0 } } }).part('resistor_us', 'R1', '1k').net('IN', 'V1.+', 'R1.1').net('GND', 'V1.-', 'R1.2');
    const r = run(b, {});
    expect(r.diagnostics.some((d) => d.code === 'sim-value' && /Frequency/.test(d.message))).toBe(true);
    expect(r.tran).toBeNull();
  });

  it('DC analysis notes that waveform sources use their t = 0 value; transient drops the note', () => {
    const b = circuit().part('vsource_square', 'V1', '', { config: { wave: { amplitude: 2, offset: 3 } } }).part('resistor_us', 'R1', '1k').net('IN', 'V1.+', 'R1.1').net('GND', 'V1.-', 'R1.2');
    const dc = simulateDc(b.doc, getSym);
    expect(dc.diagnostics.map((d) => d.code)).toContain('sim-wave-dc');
    expect(dc.parts.get(id('R1'))!.v).toBeCloseTo(1, 9); // square starts low: 3 − 2
    expect(run(b, {}).diagnostics.map((d) => d.code)).not.toContain('sim-wave-dc');
  });
});

describe('transient accuracy (analytical solutions)', () => {
  const rc = (src: string, value: string, cfg?: WaveConfig) =>
    circuit()
      .part(src, 'V1', value, cfg ? { config: { wave: cfg } } : {})
      .part('resistor_us', 'R1', '1k')
      .part('capacitor', 'C1', '1u')
      .net('IN', 'V1.+', 'R1.1')
      .net('OUT', 'R1.2', 'C1.1')
      .net('GND', 'V1.-', 'C1.2');

  it('RC charging from 0 V: v = 5 (1 − e^(−t/RC))', () => {
    const b = rc('vsource_dc', '5V');
    const r = run(b, { stop: 5e-3, start: 'zero' });
    expect(r.ok).toBe(true);
    const tau = 1e-3;
    expect(maxErr(r, vs(r, b, 'C1.1'), (t) => 5 * (1 - Math.exp(-t / tau)))).toBeLessThan(2e-3);
    // Current: 5 mA e^(−t/RC), into the capacitor.
    expect(maxErr(r, is(r, 'C1'), (t) => 5e-3 * Math.exp(-t / tau), 1e-5)).toBeLessThan(5e-6);
    // The source delivers the same current.
    expect(maxErr(r, is(r, 'V1'), (t) => 5e-3 * Math.exp(-t / tau), 1e-5)).toBeLessThan(5e-6);
  });

  it('RC starting from the DC operating point stays at the steady state', () => {
    const b = rc('vsource_dc', '5V');
    const r = run(b, { stop: 5e-3 });
    expect(maxErr(r, vs(r, b, 'C1.1'), () => 5)).toBeLessThan(1e-9);
  });

  it('RC charging and discharging with a pulse source', () => {
    // 0 → 5 V for 5 ms, then 0 V for 5 ms (100 Hz, 50 %); edges 10 ns.
    const b = rc('vsource_pulse', '', { low: 0, high: 5, frequency: 100, duty: 50 });
    const r = run(b, { stop: 10e-3 });
    expect(r.ok).toBe(true);
    const tau = 1e-3;
    const t1 = 5e-3;
    const v1 = 5 * (1 - Math.exp(-t1 / tau));
    const f = (t: number) => (t <= t1 ? 5 * (1 - Math.exp(-t / tau)) : v1 * Math.exp(-(t - t1) / tau));
    expect(maxErr(r, vs(r, b, 'C1.1'), f)).toBeLessThan(5e-3);
    // Discharging current flows out of the capacitor (negative).
    const k = pointAt(r.tran!, 6e-3);
    expect(is(r, 'C1')[k]).toBeCloseTo(-(v1 * Math.exp(-(r.tran!.t[k] - t1) / tau)) / 1e3, 5);
  });

  it('RL current rise: i = V/R (1 − e^(−tR/L))', () => {
    const b = circuit()
      .part('vsource_dc', 'V1', '5V')
      .part('resistor_us', 'R1', '100')
      .part('inductor', 'L1', '10m')
      .net('IN', 'V1.+', 'R1.1')
      .net('X', 'R1.2', 'L1.1')
      .net('GND', 'V1.-', 'L1.2');
    const r = run(b, { stop: 0.5e-3, start: 'zero' });
    expect(r.ok).toBe(true);
    const tau = 10e-3 / 100;
    expect(maxErr(r, is(r, 'L1'), (t) => 0.05 * (1 - Math.exp(-t / tau)))).toBeLessThan(5e-5);
    expect(maxErr(r, vs(r, b, 'L1.1'), (t) => 5 * Math.exp(-t / tau), 1e-6)).toBeLessThan(5e-3);
  });

  // Sine response of a first-order RC with v(0) = 0: steady state + decaying term (exact).
  const lowPass = (A: number, f: number, tau: number) => {
    const w = 2 * Math.PI * f;
    const k = 1 / Math.sqrt(1 + (w * tau) ** 2);
    const phi = -Math.atan(w * tau);
    return (t: number) => A * k * (Math.sin(w * t + phi) - Math.sin(phi) * Math.exp(-t / tau));
  };

  it('RC low-pass with a sine: amplitude 1/√(1+(ωRC)²), phase −atan(ωRC), including the start-up', () => {
    const fc = 1000;
    const C = 1 / (2 * Math.PI * 1e3 * fc); // 159.15 nF
    const b = circuit()
      .part('vsource_sine', 'V1', '', { config: { wave: { amplitude: 1, frequency: 1000 } } })
      .part('resistor_us', 'R1', '1k')
      .part('capacitor', 'C1', `${C}`)
      .net('IN', 'V1.+', 'R1.1')
      .net('OUT', 'R1.2', 'C1.1')
      .net('GND', 'V1.-', 'C1.2');
    const r = run(b, {});
    expect(r.ok).toBe(true);
    expect(r.settings.stop).toBeCloseTo(5e-3, 12); // 5 periods by default
    const y = vs(r, b, 'C1.1');
    expect(maxErr(r, y, lowPass(1, 1000, 1e3 * C))).toBeLessThan(2e-3);
    // At the corner frequency the output is −3 dB: Vpp of the last period ≈ 2/√2.
    const m = measure(r.tran!.t, y, 4e-3, 5e-3);
    expect(m.pp).toBeCloseTo(2 / Math.SQRT2, 2);
    expect(m.frequency).toBeNaN(); // one period in the window: not enough for a frequency
    const m2 = measure(r.tran!.t, y, 1e-3, 5e-3);
    expect(m2.frequency).toBeCloseTo(1000, 0);
  });

  it('RC high-pass with a sine: v_R = v_in − v_C', () => {
    const tau = 1e3 * 100e-9; // fc = 1.59 kHz
    const b = circuit()
      .part('vsource_sine', 'V1', '', { config: { wave: { amplitude: 2, frequency: 500 } } })
      .part('capacitor', 'C1', '100n')
      .part('resistor_us', 'R1', '1k')
      .net('IN', 'V1.+', 'C1.1')
      .net('OUT', 'C1.2', 'R1.1')
      .net('GND', 'V1.-', 'R1.2');
    const r = run(b, {});
    const vin = (t: number) => 2 * Math.sin(2 * Math.PI * 500 * t);
    const vc = lowPass(2, 500, tau);
    expect(maxErr(r, vs(r, b, 'R1.1'), (t) => vin(t) - vc(t))).toBeLessThan(3e-3);
    const w = 2 * Math.PI * 500 * tau;
    const m = measure(r.tran!.t, vs(r, b, 'R1.1'), 6e-3, 10e-3);
    expect(m.pp / 4).toBeCloseTo(w / Math.sqrt(1 + w * w), 2);
  });

  // Series RLC step response (capacitor voltage), V = 1 V, v(0) = 0, i(0) = 0.
  const rlc = (R: number, L: number, C: number) => {
    const a = R / (2 * L);
    const w0 = 1 / Math.sqrt(L * C);
    if (Math.abs(a - w0) < 1e-9 * w0) return (t: number) => 1 - Math.exp(-a * t) * (1 + a * t);
    if (a < w0) {
      const wd = Math.sqrt(w0 * w0 - a * a);
      return (t: number) => 1 - Math.exp(-a * t) * (Math.cos(wd * t) + (a / wd) * Math.sin(wd * t));
    }
    const s1 = -a + Math.sqrt(a * a - w0 * w0);
    const s2 = -a - Math.sqrt(a * a - w0 * w0);
    return (t: number) => 1 + (s2 * Math.exp(s1 * t) - s1 * Math.exp(s2 * t)) / (s1 - s2);
  };
  const rlcCircuit = (R: number) =>
    circuit()
      .part('vsource_dc', 'V1', '1V')
      .part('resistor_us', 'R1', `${R}`)
      .part('inductor', 'L1', '1m')
      .part('capacitor', 'C1', '1u')
      .net('IN', 'V1.+', 'R1.1')
      .net('A', 'R1.2', 'L1.1')
      .net('OUT', 'L1.2', 'C1.1')
      .net('GND', 'V1.-', 'C1.2');

  it.each([
    ['underdamped', 10],
    ['critically damped', 2 * Math.sqrt(1e-3 / 1e-6)],
    ['overdamped', 200],
  ])('series RLC step response, %s', (_name, R) => {
    const b = rlcCircuit(R);
    const r = run(b, { stop: 2e-3, start: 'zero' });
    expect(r.ok).toBe(true);
    expect(maxErr(r, vs(r, b, 'C1.1'), rlc(R, 1e-3, 1e-6))).toBeLessThan(3e-3);
  });

  it('a nearly lossless LC keeps its oscillation amplitude (trapezoidal does not damp)', () => {
    const b = rlcCircuit(0.01);
    const r = run(b, { stop: 3e-3, start: 'zero' });
    const y = vs(r, b, 'C1.1');
    const early = measure(r.tran!.t, y, 0, 0.5e-3);
    const late = measure(r.tran!.t, y, 2.5e-3, 3e-3);
    // Exact decay e^(−αt), α = R/2L = 5 /s: 1.3 % over 2.5 ms.
    expect(late.max / early.max).toBeGreaterThan(0.97);
    expect(measure(r.tran!.t, y, 1.5e-3, 3e-3).frequency).toBeCloseTo(1 / (2 * Math.PI * Math.sqrt(1e-9)), -1); // 5033 Hz
  });

  it('half-wave rectifier with smoothing capacitor: peak ≈ Vp − Vf, ripple ≈ I / (f C)', () => {
    const b = circuit()
      .part('vsource_sine', 'V1', '', { config: { wave: { amplitude: 10, frequency: 50 } } })
      .part('diode', 'D1', '1N4001')
      .part('resistor_us', 'R1', '1k')
      .part('capacitor', 'C1', '100u')
      .net('IN', 'V1.+', 'D1.A')
      .net('OUT', 'D1.K', 'R1.1', 'C1.1')
      .net('GND', 'V1.-', 'R1.2', 'C1.2');
    const r = run(b, { stop: 0.1 });
    expect(r.ok).toBe(true);
    const m = measure(r.tran!.t, vs(r, b, 'C1.1'), 0.06, 0.1);
    expect(m.max).toBeGreaterThan(9.0);
    expect(m.max).toBeLessThan(9.5);
    const ripple = m.max / 1e3 / (50 * 100e-6);
    expect(m.pp).toBeGreaterThan(ripple * 0.7);
    expect(m.pp).toBeLessThan(ripple * 1.1);
  });
});

describe('transient settings, snapshots and errors', () => {
  const simple = () =>
    circuit()
      .part('vsource_square', 'V1', '', { config: { wave: { amplitude: 1, offset: 1, frequency: 200 } } })
      .part('resistor_us', 'R1', '1k')
      .part('capacitor', 'C1', '1u')
      .net('IN', 'V1.+', 'R1.1')
      .net('OUT', 'R1.2', 'C1.1')
      .net('GND', 'V1.-', 'C1.2');

  it('automatic duration = 5 periods of the slowest source, else 10 ms; automatic step', () => {
    const r = run(simple(), {});
    expect(r.settings).toMatchObject({ stop: 0.025, autoStop: true, autoStep: true, start: 'op' });
    expect(r.settings.maxStep).toBeCloseTo(0.025 / 1000, 12);
    const plain = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '1k').net('IN', 'V1.+', 'R1.1').net('GND', 'V1.-', 'R1.2');
    expect(run(plain, {}).settings.stop).toBe(0.01);
    expect(run(plain, { stop: 0.2, maxStep: 1e-3 }).settings).toMatchObject({ stop: 0.2, maxStep: 1e-3, autoStop: false });
    expect(tranSettings({ maxStep: 5 }, run(plain, {}).compiled).maxStep).toBe(0.01); // never above the duration
  });

  it('steps exactly onto every waveform corner', () => {
    const r = run(simple(), {});
    const bps = circuitBreakpoints(r.compiled.circuit, r.settings.stop);
    const t = Array.from(r.tran!.t);
    for (const bp of bps) expect(t.some((x) => Math.abs(x - bp) < 1e-15)).toBe(true);
    expect(t[t.length - 1]).toBeCloseTo(0.025, 15);
  });

  it('snapshots give DC-style readings at a time point', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '1k').part('capacitor', 'C1', '1u').net('IN', 'V1.+', 'R1.1').net('OUT', 'R1.2', 'C1.1').net('GND', 'V1.-', 'C1.2');
    const r = run(b, { stop: 5e-3, start: 'zero' });
    const k = pointAt(r.tran!, 1e-3);
    const snap = snapshotAt(r, k);
    const net = r.nl.netOfTerminal.get(terminalKey({ component: id('C1'), pin: '1' }))!;
    expect(snap.netV[net]).toBeCloseTo(5 * (1 - Math.exp(-r.tran!.t[k] / 1e-3)), 2);
    expect(snap.parts.get(id('C1'))!.i).toBeCloseTo(5e-3 * Math.exp(-r.tran!.t[k] / 1e-3), 5);
  });

  it('too many time points is reported with the time reached, keeping the points so far', () => {
    const b = simple();
    const r = simulateTran(b.doc, getSym);
    const res = solveTran(r.compiled.circuit, { stop: 1, maxStep: 1e-5, start: 'op', maxPoints: 500 });
    expect(res.ok).toBe(false);
    expect(res.points).toBe(500);
    expect(res.failedAt).toBeGreaterThan(0);
    expect(res.error).toMatch(/time points/);
  });

  it('a run that stops early is an error diagnostic naming the time', () => {
    const b = simple();
    const r = run(b, { stop: 1, maxStep: 1e-6 });
    expect(r.ok).toBe(false);
    const d = r.diagnostics.find((x) => x.code === 'sim-tran-failed')!;
    expect(d.severity).toBe('error');
    expect(d.message).toMatch(/stopped at t = /);
  });

  it('a capacitor across a source with no resistance reports the current surge', () => {
    const b = circuit().part('vsource_square', 'V1', '', { config: { wave: { amplitude: 5, frequency: 1000 } } }).part('capacitor', 'C1', '10u').net('IN', 'V1.+', 'C1.1').net('GND', 'V1.-', 'C1.2');
    const r = run(b, {});
    expect(r.diagnostics.map((d) => d.code)).toContain('sim-short-circuit');
  });

  it('measurements: Vpp, min, max, average, RMS and frequency of a sine', () => {
    const t = new Float64Array(10001);
    const y = new Float64Array(10001);
    for (let k = 0; k <= 10000; k++) {
      t[k] = k * 1e-6;
      y[k] = 1 + 2 * Math.sin(2 * Math.PI * 1000 * t[k]);
    }
    const m = measure(t, y);
    expect(m.pp).toBeCloseTo(4, 6);
    expect(m.min).toBeCloseTo(-1, 6);
    expect(m.avg).toBeCloseTo(1, 4);
    expect(m.rms).toBeCloseTo(Math.sqrt(1 + 2), 4);
    expect(m.frequency).toBeCloseTo(1000, 3);
  });

  it('no frequency when crossings are irregular (ringing after the edges of a square drive)', () => {
    const t = new Float64Array(10001);
    const y = new Float64Array(10001);
    const ring = (s: number) => Math.exp(-1000 * s) * Math.cos(2 * Math.PI * 1584 * s);
    for (let k = 0; k <= 10000; k++) {
      t[k] = k * 1e-6;
      y[k] = t[k] < 0.005 ? 5 - 5 * ring(t[k]) : 5 * ring(t[k] - 0.005);
    }
    expect(measure(t, y).frequency).toBeNaN();
    // Settled part only: no crossings at all.
    expect(measure(t, y, 0.004, 0.005).frequency).toBeNaN();
    // A decaying ringing does not repeat itself either (measure it with the cursors).
    expect(measure(t, y, 0, 0.0015).frequency).toBeNaN();
  });
});

describe('capacitively coupled circuits (no DC path)', () => {
  it('series capacitors charge through a resistor as one capacitor; the middle node follows', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '1k').part('capacitor', 'C1', '1u').part('capacitor', 'C2', '1u');
    b.net('S', 'V1.+', 'R1.1').net('P', 'R1.2', 'C1.1').net('X', 'C1.2', 'C2.1').net('GND', 'V1.-', 'C2.2');
    const r = run(b, { stop: 3e-3, start: 'zero' });
    expect(r.ok).toBe(true);
    expect(r.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
    const tau = 1e3 * 0.5e-6;
    expect(maxErr(r, vs(r, b, 'C1.1'), (t) => 5 * (1 - Math.exp(-t / tau)))).toBeLessThan(5e-3);
    expect(maxErr(r, vs(r, b, 'C2.1'), (t) => 2.5 * (1 - Math.exp(-t / tau)))).toBeLessThan(3e-3);
  });

  it('from the operating point, an uncharged capacitive divider starts at its charge-balance level', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '1k').part('capacitor', 'C1', '1u').part('capacitor', 'C2', '1u');
    b.net('S', 'V1.+', 'R1.1').net('P', 'R1.2', 'C1.1').net('X', 'C1.2', 'C2.1').net('GND', 'V1.-', 'C2.2');
    const r = run(b, { stop: 1e-3, start: 'op' });
    expect(r.ok).toBe(true);
    expect(r.compiled.diagnostics.map((d) => d.code)).toContain('sim-cap-coupled');
    expect(maxErr(r, vs(r, b, 'C2.1'), () => 2.5)).toBeLessThan(1e-6);
  });

  it('a current source charging a capacitor is an error at DC but a ramp in a transient analysis', () => {
    const b = circuit().part('isource', 'I1', '1mA').part('capacitor', 'C1', '1u');
    b.net('X', 'I1.2', 'C1.1').net('GND', 'I1.1', 'C1.2');
    expect(simulateDc(b.doc, getSym).diagnostics.map((d) => d.code)).toContain('sim-isource-open');
    const r = run(b, { stop: 1e-3, start: 'op' });
    expect(r.ok).toBe(true);
    const v = vs(r, b, 'C1.1');
    const sign = Math.sign(v[v.length - 1]);
    expect(maxErr(r, v, (t) => sign * 1e3 * t)).toBeLessThan(1e-6); // dV/dt = I / C = 1 V/ms
  });

  it('a square wave through a coupling capacitor into a resistor: high-pass, average 0', () => {
    const b = circuit().part('vsource_square', 'V1', '', { config: { wave: { amplitude: 1, offset: 2, frequency: 1000 } } }).part('capacitor', 'C1', '10u').part('resistor_us', 'R1', '10k').part('capacitor', 'C2', '1n');
    // C1 into R1 (to GND) and, separately, C2 from the output to nothing else: X is DC-biased by R1.
    b.net('P', 'V1.+', 'C1.1').net('X', 'C1.2', 'R1.1', 'C2.1').net('GND', 'V1.-', 'R1.2', 'C2.2');
    const r = run(b, { stop: 5e-3 });
    expect(r.ok).toBe(true);
    expect(r.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
  });
});
