// V2 Milestone 2: numerical accuracy of the DC simulation, model parsing and diagnostics.
import { describe, expect, it } from 'vitest';
import { parseValue, formatSi } from './models/values';
import { solveDc, luSolve, diodeIV, VT, type DcCircuit, type Element } from './engine/dc';
import { ledParams, LED_VF, DIODE_MODELS, zenerParams } from './models/catalog';
import { simulateDc, terminalVoltage, type SimResult } from './analyze';
import { circuit, getSym, id, type CircuitBuilder } from './testkit';
import type { Netlist } from './netlist/types';

const run = (b: CircuitBuilder, pressed: string[] = []) => simulateDc(b.doc, getSym, { pressed: new Set(pressed.map(id)) });
const V = (r: SimResult & { nl: Netlist }, b: CircuitBuilder, term: string) => {
  const [ref, pin] = term.split('.');
  return terminalVoltage(r.nl, r, b.parts[ref].id, pin).v;
};
const I = (r: SimResult, ref: string) => r.parts.get(id(ref))!.i!;
const codes = (r: SimResult) => r.diagnostics.map((d) => d.code);
const errors = (r: SimResult) => r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);

describe('engineering values', () => {
  it.each([
    ['10k', 'Ω', 10e3], ['4.7k', 'Ω', 4700], ['4k7', 'Ω', 4700], ['2R2', 'Ω', 2.2], ['220R', 'Ω', 220], ['1M', 'Ω', 1e6],
    ['1meg', 'Ω', 1e6], ['10kΩ', 'Ω', 1e4], ['330 ohm', 'Ω', 330], ['1e3', 'Ω', 1000], ['0.5', 'Ω', 0.5],
    ['5V', 'V', 5], ['9 V', 'V', 9], ['3.3', 'V', 3.3], ['1V5', 'V', 1.5], ['5V1', 'V', 5.1], ['-12V', 'V', -12],
    ['1mA', 'A', 1e-3], ['20m', 'A', 0.02], ['100uA', 'A', 1e-4], ['100n', 'F', 1e-7], ['10uF', 'F', 1e-5], ['10f', 'F', 1e-14], ['1mH', 'H', 1e-3],
  ] as const)('%s (%s) = %d', (text, unit, v) => {
    const r = parseValue(text, unit);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value).toBeCloseTo(v, 12);
  });

  it.each([['', 'Ω'], ['abc', 'Ω'], ['10x', 'Ω'], ['NTC 10k', 'Ω'], ['5V', 'Ω'], ['DC Motor', 'V'], ['1..2', 'V']] as const)('“%s” (%s) is an error with a hint', (text, unit) => {
    const r = parseValue(text, unit);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.hint).toBeTruthy();
  });

  it('formats with SI prefixes', () => {
    expect(formatSi(2.5, 'V')).toBe('2.500 V');
    expect(formatSi(0.00125, 'A')).toBe('1.250 mA');
    expect(formatSi(-0.0005, 'A')).toBe('-500.0 µA');
    expect(formatSi(12.345, 'V')).toBe('12.35 V');
    expect(formatSi(0, 'V')).toBe('0 V');
  });
});

describe('MNA solver core', () => {
  it('LU solves a dense system and reports singular matrices', () => {
    const a = Float64Array.from([2, 1, 1, 1, 3, 2, 1, 0, 0]);
    const b = Float64Array.from([4, 5, 6]);
    expect(luSolve(a, b, 3)).toBe(true);
    expect(Array.from(b).map((x) => +x.toFixed(10))).toEqual([6, 15, -23]);
    expect(luSolve(Float64Array.from([1, 2, 2, 4]), Float64Array.from([1, 2]), 2)).toBe(false);
  });

  it('a diode with a resistor matches the bisection solution of the circuit equation', () => {
    const d = DIODE_MODELS['1N4148'];
    for (const vs of [0.3, 0.6, 1, 5, 12, -5]) {
      const c: DcCircuit = {
        nodeCount: 3,
        elements: [
          { kind: 'V', p: 0, n: -1, v: vs },
          { kind: 'R', a: 0, b: 1, r: 1000 },
          { kind: 'R', a: 1, b: 2, r: d.rs },
          { kind: 'D', a: 2, k: -1, is: d.is, n: d.n },
        ],
      };
      const s = solveDc(c);
      expect(s.ok).toBe(true);
      // f(i) = vs − i·(1000 + rs) − vd(i) = 0, solved by bisection on the junction voltage.
      const el = c.elements[3] as Extract<Element, { kind: 'D' }>;
      let lo = -20, hi = 2;
      for (let k = 0; k < 200; k++) {
        const m = (lo + hi) / 2;
        const i = diodeIV(el, m)[0];
        if (vs - i * (1000 + d.rs) - m > 0) lo = m;
        else hi = m;
      }
      const iRef = diodeIV(el, lo)[0];
      expect(s.i[1]).toBeCloseTo(iRef, 12);
      expect(Math.abs(s.i[1] - iRef)).toBeLessThan(Math.abs(iRef) * 1e-6 + 1e-12);
    }
  });

  it('converges from a bad warm start and through gmin / source stepping when needed', () => {
    const c: DcCircuit = {
      nodeCount: 2,
      elements: [{ kind: 'V', p: 0, n: -1, v: 50 }, { kind: 'R', a: 0, b: 1, r: 1 }, { kind: 'D', a: 1, k: -1, is: 1e-14, n: 1 }],
    };
    const s = solveDc(c, { x0: [1000, -1000] });
    expect(s.ok).toBe(true);
    const vd = s.v[1];
    expect(50 - vd - diodeIV(c.elements[2] as Extract<Element, { kind: 'D' }>, vd)[0]).toBeCloseTo(0, 6);
  });
});

describe('DC operating point: textbook circuits', () => {
  it('5 V source with a 10k / 10k divider reads 2.500 V (M2 acceptance)', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '10k').part('resistor_us', 'R2', '10k');
    b.net('VIN', 'V1.+', 'R1.1').net('OUT', 'R1.2', 'R2.1').net('GND', 'V1.-', 'R2.2');
    const r = run(b);
    expect(errors(r)).toEqual([]);
    expect(V(r, b, 'R1.2')).toBeCloseTo(2.5, 12);
    expect(formatSi(V(r, b, 'R1.2'), 'V')).toBe('2.500 V');
    expect(I(r, 'R1')).toBeCloseTo(0.25e-3, 15);
    expect(I(r, 'V1')).toBeCloseTo(0.25e-3, 15); // delivered out of +
    expect(r.parts.get(id('R2'))!.v).toBeCloseTo(2.5, 12);
  });

  it('series and parallel resistors combine exactly', () => {
    // 12 V → 1k → (2k ∥ 6k = 1.5k) → 500 Ω → GND: total 3k, I = 4 mA.
    const b = circuit().part('vsource_dc', 'V1', '12V').part('resistor_us', 'R1', '1k').part('resistor_us', 'R2', '2k').part('resistor_us', 'R3', '6k').part('resistor_iec', 'R4', '500');
    b.net('A', 'V1.+', 'R1.1').net('B', 'R1.2', 'R2.1', 'R3.1').net('C', 'R2.2', 'R3.2', 'R4.1').net('GND', 'V1.-', 'R4.2');
    const r = run(b);
    expect(I(r, 'V1')).toBeCloseTo(4e-3, 14);
    expect(V(r, b, 'R1.2')).toBeCloseTo(8, 11);
    expect(V(r, b, 'R4.1')).toBeCloseTo(2, 11);
    expect(I(r, 'R2')).toBeCloseTo(3e-3, 14);
    expect(I(r, 'R3')).toBeCloseTo(1e-3, 14);
  });

  it('Kirchhoff: random resistor networks satisfy KCL at every node, KVL and power balance', () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let trial = 0; trial < 25; trial++) {
      const nNets = 3 + Math.floor(rnd() * 5);
      const b = circuit().part('vsource_dc', 'V1', `${(1 + rnd() * 20).toFixed(2)}V`).part('vsource_dc', 'V2', `${(rnd() * 10 - 5).toFixed(2)}V`);
      const nets: string[][] = Array.from({ length: nNets }, () => []);
      nets[0].push('V1.+');
      nets[1 % nNets].push('V2.+');
      const gnd = ['V1.-', 'V2.-'];
      // A chain guarantees every net is connected; extra random resistors make meshes.
      const pick = () => Math.floor(rnd() * (nNets + 1)) - 1; // −1 = GND
      const resistors: [number, number][] = [];
      for (let k = 0; k < nNets; k++) resistors.push([k, k + 1 < nNets ? k + 1 : -1]);
      for (let k = 0; k < 4 + Math.floor(rnd() * 6); k++) {
        const a = pick();
        const c = pick();
        if (a !== c) resistors.push([a, c]);
      }
      resistors.forEach(([a, c], k) => {
        const ref = `R${k + 1}`;
        b.part('resistor_us', ref, `${Math.round(100 + rnd() * 99900)}`);
        (a < 0 ? gnd : nets[a]).push(`${ref}.1`);
        (c < 0 ? gnd : nets[c]).push(`${ref}.2`);
      });
      nets.forEach((t, k) => b.net(`N${k}`, ...t));
      b.net('GND', ...gnd);
      const r = run(b);
      expect(errors(r)).toEqual([]);
      // KCL: currents into every net from all part pins sum to zero.
      const sum = new Map<number, number>();
      for (const [cid, pr] of r.parts) {
        for (const [pin, i] of Object.entries(pr.pinI!)) {
          const net = r.nl.netOfTerminal.get(`${cid}\u0001${pin}`)!;
          sum.set(net, (sum.get(net) ?? 0) - i);
        }
      }
      for (const s of sum.values()) expect(Math.abs(s)).toBeLessThan(1e-12);
      // KVL / Ohm: each resistor's drop equals the difference of its net voltages and I·R.
      // Power: sources deliver what the resistors dissipate.
      let pSrc = 0;
      let pRes = 0;
      for (const [cid, pr] of r.parts) {
        const c = b.doc.components.find((x) => x.id === cid)!;
        if (c.symbolId === 'vsource_dc') pSrc += pr.v! * pr.i!;
        else {
          expect(pr.v!).toBeCloseTo(pr.i! * Number(c.value), 9);
          pRes += pr.v! * pr.i!;
        }
      }
      expect(pSrc).toBeCloseTo(pRes, 10);
    }
  });

  it('potentiometer: the wiper divides the voltage in proportion to its position', () => {
    for (const w of [0, 10, 25, 50, 73, 100]) {
      const b = circuit().part('vsource_dc', 'V1', '10V').part('potentiometer', 'RV1', '10k', { config: { wiper: w } }).part('resistor_us', 'RL', '1G');
      b.net('TOP', 'V1.+', 'RV1.1').net('W', 'RV1.3', 'RL.1').net('GND', 'V1.-', 'RV1.2', 'RL.2');
      const r = run(b);
      // Wiper position w % from pin 1: V(w) = 10 · (1 − w/100) (1 GΩ load: error < 1e-5).
      expect(V(r, b, 'RV1.3')).toBeCloseTo(10 * (1 - w / 100), 4);
      expect(r.parts.get(id('RV1'))!.state2).toBe(`wiper ${w} %`);
    }
  });

  it('default wiper position is 50 % and a missing config is valid', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('potentiometer', 'RV1', '10k');
    b.net('TOP', 'V1.+', 'RV1.1').net('GND', 'V1.-', 'RV1.2');
    const r = run(b);
    expect(V(r, b, 'RV1.3')).toBeCloseTo(2.5, 9);
  });

  it('current source: 1 mA into 4.7k gives 4.7 V, direction from the arrow', () => {
    const b = circuit().part('isource', 'I1', '1mA').part('resistor_us', 'R1', '4.7k');
    b.net('X', 'I1.1', 'R1.1').net('GND', 'I1.2', 'R1.2');
    const r = run(b);
    expect(V(r, b, 'R1.1')).toBeCloseTo(4.7, 10);
    expect(I(r, 'R1')).toBeCloseTo(1e-3, 14);
  });

  it('battery: 9 V across 1k', () => {
    const b = circuit().part('battery', 'BT1', '9V').part('resistor_us', 'R1', '1k');
    b.net('P', 'BT1.+', 'R1.1').net('GND', 'BT1.-', 'R1.2');
    const r = run(b);
    expect(I(r, 'BT1')).toBeCloseTo(9e-3, 14);
  });
});

describe('DC operating point: diodes, LEDs, Zeners', () => {
  it('1N4148 with 1k from 5 V: about 0.65 V forward, KVL holds', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '1k').part('diode', 'D1', '1N4148');
    b.net('A', 'V1.+', 'R1.1').net('B', 'R1.2', 'D1.A').net('GND', 'V1.-', 'D1.K');
    const r = run(b);
    expect(errors(r)).toEqual([]);
    const vd = r.parts.get(id('D1'))!.v!;
    expect(vd).toBeGreaterThan(0.6);
    expect(vd).toBeLessThan(0.75);
    expect(5 - I(r, 'R1') * 1000 - vd).toBeCloseTo(0, 9);
    expect(I(r, 'D1')).toBeCloseTo(I(r, 'R1'), 12);
  });

  it('a reversed diode blocks: only its saturation current (14 nA for 1N4001) flows', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '1k').part('diode', 'D1', '1N4001');
    b.net('A', 'V1.+', 'R1.1').net('B', 'R1.2', 'D1.K').net('GND', 'V1.-', 'D1.A');
    const r = run(b);
    expect(Math.abs(I(r, 'R1'))).toBeLessThan(2e-8);
    expect(I(r, 'R1')).toBeCloseTo(DIODE_MODELS['1N4001'].is, 10);
    expect(V(r, b, 'D1.K')).toBeCloseTo(5, 4);
  });

  it.each(Object.entries(LED_VF))('%s LED: forward voltage %d V at 20 mA (±20 mV)', (colour, vf) => {
    // Drive exactly 20 mA with a current source and read the voltage.
    const b = circuit().part('isource', 'I1', '20mA').part('led', 'D1', colour);
    b.net('A', 'I1.1', 'D1.A').net('GND', 'I1.2', 'D1.K');
    const r = run(b);
    expect(errors(r)).toEqual([]);
    expect(Math.abs(r.parts.get(id('D1'))!.v! - vf)).toBeLessThan(0.02);
    expect(r.parts.get(id('D1'))!.brightness).toBeCloseTo(1, 6);
  });

  it('LED circuit: 5 V, 150 Ω, red LED → about 20 mA, brightness from current (±1 %)', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '150').part('led', 'D1', 'Red');
    b.net('A', 'V1.+', 'R1.1').net('B', 'R1.2', 'D1.A').net('GND', 'V1.-', 'D1.K');
    const r = run(b);
    const led = r.parts.get(id('D1'))!;
    // Independent check: solve 5 − 150·i − vLED(i) = 0 by bisection on i.
    const p = ledParams(2.0);
    const vLed = (i: number) => p.n * VT * Math.log(i / p.is + 1) + i * p.rs;
    let lo = 0, hi = 0.05;
    for (let k = 0; k < 200; k++) {
      const m = (lo + hi) / 2;
      if (5 - 150 * m - vLed(m) > 0) lo = m;
      else hi = m;
    }
    expect(Math.abs(led.i! - lo) / lo).toBeLessThan(0.01);
    expect(Math.abs(led.i! - lo) / lo).toBeLessThan(1e-6);
    expect(led.brightness).toBeCloseTo(lo / 0.02, 5);
    expect(codes(r)).not.toContain('sim-led-overcurrent');
  });

  it('LED colour may come from the instance colour; an unknown colour is an error', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '150').part('led', 'D1', '', { color: '#43a047' });
    b.net('A', 'V1.+', 'R1.1').net('B', 'R1.2', 'D1.A').net('GND', 'V1.-', 'D1.K');
    expect(errors(run(b))).toEqual([]);
    b.set('D1', { value: 'Infrared', color: undefined });
    const r = run(b);
    expect(errors(r)).toEqual(['sim-value']);
    expect(r.parts.size).toBe(0); // nothing simulated, nothing invented
  });

  it('LED without a series resistor: over-current warning; reversed LED above 5 V: warning', () => {
    const b = circuit().part('vsource_dc', 'V1', '3V').part('led', 'D1', 'Red');
    b.net('A', 'V1.+', 'D1.A').net('GND', 'V1.-', 'D1.K');
    expect(codes(run(b))).toContain('sim-led-overcurrent');
    const c = circuit().part('vsource_dc', 'V1', '9V').part('resistor_us', 'R1', '1k').part('led', 'D1', 'Green');
    c.net('A', 'V1.+', 'R1.1').net('B', 'R1.2', 'D1.K').net('GND', 'V1.-', 'D1.A');
    const r = run(c);
    expect(codes(r)).toContain('sim-led-reverse');
    expect(r.parts.get(id('D1'))!.brightness).toBe(0);
  });

  it('Zener 5V1 regulates at 5.1 V (5 mA) from 12 V through 1.38k', () => {
    const b = circuit().part('vsource_dc', 'V1', '12V').part('resistor_us', 'R1', '1.38k').part('diode_zener', 'D1', '5V1');
    b.net('A', 'V1.+', 'R1.1').net('OUT', 'R1.2', 'D1.K').net('GND', 'V1.-', 'D1.A');
    const r = run(b);
    expect(errors(r)).toEqual([]);
    expect(V(r, b, 'R1.2')).toBeCloseTo(5.1, 1);
    expect(Math.abs(V(r, b, 'R1.2') - 5.1)).toBeLessThan(0.01);
    expect(zenerParams(5.1).bv).toBeLessThan(5.1);
  });

  it('unknown diode part number is an error, never a look-alike', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '1k').part('diode', 'D1', 'BAT54');
    b.net('A', 'V1.+', 'R1.1').net('B', 'R1.2', 'D1.A').net('GND', 'V1.-', 'D1.K');
    const r = run(b);
    expect(errors(r)).toEqual(['sim-value']);
    expect(r.diagnostics[0].hint).toMatch(/1N4148/);
  });
});

describe('switches and buttons', () => {
  const lamp = () => {
    const b = circuit().part('battery', 'BT1', '9V').part('switch_spst', 'SW1', '').part('resistor_us', 'R1', '470').part('led', 'D1', 'Red');
    b.net('P', 'BT1.+', 'SW1.1').net('S', 'SW1.2', 'R1.1').net('L', 'R1.2', 'D1.A').net('GND', 'BT1.-', 'D1.K');
    return b;
  };

  it('SPST: open = no current, closed = LED on; state is document data', () => {
    const b = lamp();
    let r = run(b);
    expect(errors(r)).toEqual([]);
    expect(I(r, 'D1')).toBeCloseTo(0, 9);
    expect(r.parts.get(id('D1'))!.brightness).toBeCloseTo(0, 6);
    expect(r.parts.get(id('SW1'))!.state2).toBe('open');
    b.set('SW1', { config: { switchClosed: true } });
    r = run(b);
    expect(I(r, 'D1')).toBeGreaterThan(0.014);
    expect(r.parts.get(id('D1'))!.brightness).toBeGreaterThan(0.7);
    expect(r.parts.get(id('SW1'))!.v).toBeLessThan(1e-4); // R_ON is invisible in readings
  });

  it('push button conducts only while pressed (runtime state)', () => {
    const b = circuit().part('battery', 'BT1', '9V').part('pushbutton', 'SW1', '').part('resistor_us', 'R1', '1k');
    b.net('P', 'BT1.+', 'SW1.1').net('S', 'SW1.2', 'R1.1').net('GND', 'BT1.-', 'R1.2');
    expect(I(run(b), 'R1')).toBeCloseTo(0, 12);
    expect(I(run(b, ['SW1']), 'R1')).toBeCloseTo(9e-3, 7);
  });

  it('SPDT selects throw 2 (default) or 3', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('switch_spdt', 'SW1', '').part('resistor_us', 'R2', '1k').part('resistor_us', 'R3', '2k');
    b.net('C', 'V1.+', 'SW1.1').net('T2', 'SW1.2', 'R2.1').net('T3', 'SW1.3', 'R3.1').net('GND', 'V1.-', 'R2.2', 'R3.2');
    let r = run(b);
    expect(I(r, 'R2')).toBeCloseTo(5e-3, 8);
    expect(I(r, 'R3')).toBeCloseTo(0, 12);
    b.set('SW1', { config: { switchThrow: '3' } });
    r = run(b);
    expect(I(r, 'R2')).toBeCloseTo(0, 12);
    expect(I(r, 'R3')).toBeCloseTo(2.5e-3, 8);
  });

  it('closing a switch across a source is reported as a short circuit', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('switch_spst', 'SW1', '', { config: { switchClosed: true } }).part('resistor_us', 'R1', '1k');
    b.net('P', 'V1.+', 'SW1.1', 'R1.1').net('GND', 'V1.-', 'SW1.2', 'R1.2');
    const r = run(b);
    expect(errors(r)).toContain('sim-short-circuit');
  });
});

describe('diagnostics: shorts, loops, floating nodes, unsupported parts', () => {
  it('a wire across a source is an error and nothing is solved', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '1k');
    b.net('GND', 'V1.+', 'V1.-', 'R1.1', 'R1.2');
    const r = run(b);
    expect(errors(r)).toEqual(['sim-source-shorted']);
    expect(r.parts.has(id('V1'))).toBe(false);
  });

  it('two voltage sources in parallel are a loop error', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('vsource_dc', 'V2', '3V').part('resistor_us', 'R1', '1k');
    b.net('P', 'V1.+', 'V2.+', 'R1.1').net('GND', 'V1.-', 'V2.-', 'R1.2');
    expect(errors(run(b))).toEqual(['sim-source-loop']);
  });

  it('nodes joined only through capacitors are solved by charge conservation (info, not floating)', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '1k').part('capacitor', 'C1', '100n').part('resistor_us', 'R2', '1k').part('capacitor', 'C2', '100n');
    // V1 → R1 → GND; C1 from V1+ to X; X → R2 → Y; C2 from Y to GND: a capacitive divider.
    b.net('P', 'V1.+', 'R1.1', 'C1.1').net('X', 'C1.2', 'R2.1').net('Y', 'R2.2', 'C2.1').net('GND', 'V1.-', 'R1.2', 'C2.2');
    const r = run(b);
    expect(errors(r)).toEqual([]);
    expect(codes(r)).toContain('sim-cap-coupled');
    expect(codes(r)).not.toContain('sim-floating');
    expect(r.diagnostics.find((d) => d.code === 'sim-cap-coupled')!.severity).toBe('info');
    expect(I(r, 'R1')).toBeCloseTo(5e-3, 12);
    // Uncharged at switch-on: C1·(Vx − 5) + C2·Vx = 0 → 2.5 V.
    expect(V(r, b, 'R2.1')).toBeCloseTo(2.5, 9);
    expect(V(r, b, 'R2.2')).toBeCloseTo(2.5, 9);
    expect(r.parts.get(id('R2'))!.state).not.toBe('floating');
  });

  it('unequal series capacitors divide in inverse proportion to their capacitance', () => {
    const b = circuit().part('vsource_dc', 'V1', '9V').part('capacitor', 'C1', '1u').part('capacitor', 'C2', '2u').part('capacitor', 'C3', '6u');
    b.net('P', 'V1.+', 'C1.1').net('X', 'C1.2', 'C2.1').net('Y', 'C2.2', 'C3.1').net('GND', 'V1.-', 'C3.2');
    const r = run(b);
    expect(errors(r)).toEqual([]);
    // Q = 9 V × (1/(1 + 1/2 + 1/6)) µF = 5.4 µC: V(C1) = 5.4, V(C2) = 2.7, V(C3) = 0.9.
    expect(V(r, b, 'C1.2')).toBeCloseTo(3.6, 9);
    expect(V(r, b, 'C2.2')).toBeCloseTo(0.9, 9);
  });

  it('a source behind a coupling capacitor is measured from GND (info, no warning)', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('vsource_dc', 'V2', '2V').part('resistor_us', 'R1', '1k').part('resistor_us', 'R2', '1k').part('capacitor', 'C1', '1u');
    // V1 + R1 on GND; a floating loop V2 + R2 joined to it only through C1.
    b.net('P', 'V1.+', 'R1.1').net('GND', 'V1.-', 'R1.2', 'C1.2').net('A', 'V2.+', 'R2.1', 'C1.1').net('B', 'V2.-', 'R2.2');
    const r = run(b);
    expect(errors(r)).toEqual([]);
    expect(r.diagnostics.filter((d) => d.severity !== 'info').map((d) => d.code)).toEqual([]);
    expect(V(r, b, 'V2.+')).toBeCloseTo(0, 9); // C1 uncharged: A at 0 V
    expect(V(r, b, 'V2.-')).toBeCloseTo(-2, 9);
  });

  it('a part left hanging behind an open switch is genuinely floating (warning, no value)', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '1k').part('switch_spst', 'SW1', '').part('resistor_us', 'R2', '1k').part('resistor_us', 'R3', '1k');
    b.net('P', 'V1.+', 'R1.1', 'SW1.1').net('GND', 'V1.-', 'R1.2').net('X', 'SW1.2', 'R2.1', 'R3.1').net('Y', 'R2.2', 'R3.2');
    const r = run(b);
    expect(errors(r)).toEqual([]);
    expect(codes(r)).toContain('sim-floating');
    expect(I(r, 'R1')).toBeCloseTo(5e-3, 12);
    expect(Number.isNaN(V(r, b, 'R2.1'))).toBe(true);
    expect(r.parts.get(id('R2'))!.state).toBe('floating');
  });

  it('a capacitor is open at DC; an inductor is a short at DC', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '1k').part('capacitor', 'C1', '10u').part('inductor', 'L1', '10m').part('resistor_us', 'R2', '1k');
    b.net('P', 'V1.+', 'R1.1', 'L1.1').net('X', 'R1.2', 'C1.1').net('Y', 'L1.2', 'R2.1').net('GND', 'V1.-', 'C1.2', 'R2.2');
    const r = run(b);
    expect(V(r, b, 'C1.1')).toBeCloseTo(5, 9);
    expect(I(r, 'R2')).toBeCloseTo(5e-3, 8);
  });

  it('a current source with no closed path is an error', () => {
    const b = circuit().part('isource', 'I1', '1mA').part('capacitor', 'C1', '1u').part('resistor_us', 'R1', '1k');
    b.net('X', 'I1.1', 'C1.1').net('GND', 'I1.2', 'C1.2', 'R1.1', 'R1.2');
    expect(errors(run(b))).toContain('sim-isource-open');
  });

  it('a connected part without a model stops its circuit with an error; elsewhere it is info', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '1k').part('thermistor', 'TH1', 'NTC 10k');
    b.net('P', 'V1.+', 'R1.1').net('B', 'R1.2', 'TH1.1').net('GND', 'V1.-', 'TH1.2');
    let r = run(b);
    expect(errors(r)).toEqual(['sim-unsupported']);
    expect(r.parts.size).toBe(0);
    // A separate, source-less sketch with an op-amp does not block the divider.
    const c = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '1k').part('opamp', 'U1', 'LM358').part('resistor_us', 'R9', '1k');
    c.net('P', 'V1.+', 'R1.1').net('GND', 'V1.-', 'R1.2').net('Z', 'U1.3', 'R9.1');
    r = run(c);
    expect(errors(r)).toEqual([]);
    expect(r.diagnostics.find((d) => d.code === 'sim-unsupported')!.severity).toBe('info');
    expect(I(r, 'R1')).toBeCloseTo(5e-3, 12);
  });

  it('a bad value is an error naming the part, never a default', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', 'ten k');
    b.net('P', 'V1.+', 'R1.1').net('GND', 'V1.-', 'R1.2');
    const r = run(b);
    expect(r.diagnostics[0].code).toBe('sim-value');
    expect(r.diagnostics[0].message).toMatch(/^R1:/);
    b.set('R1', { value: '0' });
    expect(run(b).diagnostics[0].message).toMatch(/greater than 0/);
  });

  it('without GND the − terminal of the first source is the reference (info)', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '10k').part('resistor_us', 'R2', '10k');
    b.net('VIN', 'V1.+', 'R1.1').net('OUT', 'R1.2', 'R2.1').net('LOW', 'V1.-', 'R2.2');
    const r = run(b);
    expect(codes(r)).toContain('sim-reference');
    expect(V(r, b, 'R1.2')).toBeCloseTo(2.5, 12);
    expect(V(r, b, 'V1.-')).toBe(0);
  });

  it('a power symbol only names its net (info), it supplies nothing', () => {
    const b = circuit().part('vcc', 'P1', '+5V').part('resistor_us', 'R1', '1k').part('vsource_dc', 'V1', '5V').part('resistor_us', 'R2', '1k');
    b.net('+5V', 'P1.1', 'R1.1').net('GND', 'R1.2', 'V1.-', 'R2.2').net('S', 'V1.+', 'R2.1');
    const r = run(b);
    expect(codes(r)).toContain('sim-power-symbol');
    // R1 has no source (the symbol supplies nothing): it reads 0 V / 0 A; the V1 circuit is solved.
    expect(V(r, b, 'R1.1')).toBeCloseTo(0, 12);
    expect(I(r, 'R1')).toBeCloseTo(0, 12);
    expect(I(r, 'R2')).toBeCloseTo(5e-3, 8);
  });

  it('no source but grounded: a well-defined passive network reads 0 V and 0 A (info)', () => {
    const b = circuit().part('resistor_us', 'R1', '1k').part('resistor_us', 'R2', '1k').part('capacitor', 'C1', '1u').part('led', 'D1', 'Red');
    b.net('A', 'R1.1', 'R2.1', 'C1.1').net('B', 'R2.2', 'D1.A').net('GND', 'R1.2', 'D1.K', 'C1.2');
    const r = run(b);
    expect(codes(r)).toEqual(['sim-no-source']);
    expect(r.diagnostics[0].severity).toBe('info');
    expect(r.diagnostics[0].message).toMatch(/every voltage and current there is 0/);
    expect(V(r, b, 'R1.1')).toBeCloseTo(0, 12);
    expect(V(r, b, 'D1.A')).toBeCloseTo(0, 12);
    expect(I(r, 'R2')).toBeCloseTo(0, 12);
    expect(I(r, 'D1')).toBeCloseTo(0, 12);
  });

  it('no source and no ground: nothing defines the voltages, still not simulated', () => {
    const b = circuit().part('resistor_us', 'R1', '1k').part('resistor_us', 'R2', '1k');
    b.net('A', 'R1.1', 'R2.1').net('B', 'R1.2', 'R2.2');
    const r = run(b);
    expect(codes(r)).toEqual(['sim-no-source']);
    expect(r.diagnostics[0].message).toMatch(/nothing to simulate/);
    expect(r.parts.has(id('R1'))).toBe(false);
  });

  it('a grounded network with a capacitor-coupled net is still solved (0 V)', () => {
    const b = circuit().part('resistor_us', 'R1', '1k').part('capacitor', 'C1', '1u').part('capacitor', 'C2', '1u').part('resistor_us', 'R2', '1k');
    b.net('A', 'R1.1', 'C1.1').net('GND', 'R1.2', 'C2.2').net('X', 'C1.2', 'R2.1', 'R2.2', 'C2.1');
    const r = run(b);
    expect(codes(r)).toContain('sim-no-source');
    expect(V(r, b, 'R1.1')).toBeCloseTo(0, 12);
  });

  it('a solver failure is reported and shows no numbers', () => {
    // A diode with an absurd saturation current overflows: the result must say so, not invent values.
    const c: DcCircuit = { nodeCount: 1, elements: [{ kind: 'V', p: 0, n: -1, v: 1e6 }, { kind: 'D', a: 0, k: -1, is: 1e300, n: 1e-9 }] };
    const s = solveDc(c, { maxIter: 5 });
    expect(s.ok).toBe(false);
    expect(s.error).toBeTruthy();
  });

  it('warm start: re-solving with the previous result converges in fewer iterations', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'R1', '220').part('led', 'D1', 'Blue').part('led', 'D2', 'Green').part('resistor_us', 'R2', '330');
    b.net('A', 'V1.+', 'R1.1', 'R2.1').net('B', 'R1.2', 'D1.A').net('C', 'R2.2', 'D2.A').net('GND', 'V1.-', 'D1.K', 'D2.K');
    const cold = run(b);
    b.set('R1', { value: '200' });
    const warm = simulateDc(b.doc, getSym, {}, { warm: cold.warm });
    expect(warm.ok).toBe(true);
    expect(warm.stats.iterations).toBeLessThan(cold.stats.iterations);
  });
});
