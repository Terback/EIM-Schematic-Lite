// V2 Milestone 4: transistors, op-amps and the 555 against independent references.
//
// LTspice values (src/sim/fixtures/ltspice-reference.json, regenerate with
// `node scripts/ltspice-reference.mjs`): the same circuits solved by LTspice with the same model
// parameters (transistors) or LTspice's own NE555 macromodel; analytical results otherwise.
import { describe, expect, it } from 'vitest';
import type { SimSetup, WaveConfig } from '../types';
import { simulateDc, terminalVoltage } from './analyze';
import { measure, probeTrace, simulateTran, type TranRun } from './transient';
import { circuit, getSym, id, type CircuitBuilder } from './testkit';
import { bjtCore, deviceStamp, type ElM, type ElQ } from './engine/devices';
import { BJT_MODELS } from './models/catalog';
import ref from './fixtures/ltspice-reference.json';

const R = ref.results as Record<string, Record<string, number>>;
const dc = (b: CircuitBuilder) => simulateDc(b.doc, getSym);
const V = (r: ReturnType<typeof dc>, term: string) => {
  const [c, pin] = term.split('.');
  return terminalVoltage(r.nl, r, id(c), pin).v;
};
const pinI = (r: ReturnType<typeof dc>, term: string) => {
  const [c, pin] = term.split('.');
  return r.parts.get(id(c))!.pinI![pin];
};
const codes = (r: { diagnostics: { code: string }[] }) => r.diagnostics.map((d) => d.code);
const problems = (r: { diagnostics: { code: string; severity: string }[] }) => r.diagnostics.filter((d) => d.severity !== 'info').map((d) => d.code);
const tran = (b: CircuitBuilder, setup: SimSetup): TranRun => simulateTran({ ...b.doc, simSetup: { analysis: 'tran', ...setup } }, getSym);
const trace = (r: TranRun, term: string) => {
  const [c, pin] = term.split('.');
  const tr = probeTrace(r, { id: 'p', kind: 'voltage', component: id(c), pin });
  if (!tr) throw new Error(`no trace ${term}`);
  return { t: r.tran!.t, y: tr.y };
};
const wave = (w: WaveConfig) => ({ config: { wave: w } });
/** Times where y crosses `level` going up (dir 1) or down (dir −1), interpolated. */
function crossings(t: Float64Array, y: Float64Array, level: number, dir: 1 | -1): number[] {
  const out: number[] = [];
  for (let k = 1; k < t.length; k++) {
    const a = (y[k - 1] - level) * dir;
    const b = (y[k] - level) * dir;
    if (a < 0 && b >= 0) out.push(t[k - 1] + ((t[k] - t[k - 1]) * -a) / (b - a));
  }
  return out;
}
const close = (got: number, want: number, rel: number, abs = 0) => expect(Math.abs(got - want)).toBeLessThanOrEqual(Math.max(abs, rel * Math.abs(want)));

describe('device equations', () => {
  it('BJT Jacobian matches finite differences (NPN and PNP, every region)', () => {
    for (const pol of [1, -1] as const) {
      const q: ElQ = { kind: 'Q', c: 0, b: 1, e: 2, pol, p: { ...BJT_MODELS.BC547B, nf: 1.008, nr: 1.004, ise: 3.545e-15, ne: 1.541, isc: 6.272e-14, nc: 1.243 } };
      for (const v of [[5, 0.65, 0], [0.1, 0.75, 0], [0, 0.3, 0], [1, 0.2, 0.5]]) {
        const w = v.map((x) => pol * x);
        const st = deviceStamp(q, w);
        for (let j = 0; j < 3; j++) {
          const h = 1e-7;
          const a = deviceStamp(q, w.map((x, k) => (k === j ? x + h : x))).i;
          const b = deviceStamp(q, w.map((x, k) => (k === j ? x - h : x))).i;
          for (let k = 0; k < 3; k++) close(st.g[k * 3 + j], (a[k] - b[k]) / (2 * h), 1e-4, 1e-12);
        }
        expect(Math.abs(st.i[0] + st.i[1] + st.i[2])).toBeLessThan(1e-15);
      }
    }
  });

  it('MOSFET Jacobian matches finite differences, including reversed drain / source', () => {
    for (const pol of [1, -1] as const) {
      const m: ElM = { kind: 'M', d: 0, g: 1, s: 2, pol, vth: 2, kp: 0.5, lambda: 0.02, mtriode: 1.25 };
      for (const v of [[5, 4, 0], [0.5, 5, 0], [-0.5, 5, 0], [3, 1, 0]]) {
        const w = v.map((x) => pol * x);
        const st = deviceStamp(m, w);
        for (let j = 0; j < 3; j++) {
          const h = 1e-7;
          const a = deviceStamp(m, w.map((x, k) => (k === j ? x + h : x))).i;
          const b = deviceStamp(m, w.map((x, k) => (k === j ? x - h : x))).i;
          for (let k = 0; k < 3; k++) close(st.g[k * 3 + j], (a[k] - b[k]) / (2 * h), 1e-4, 1e-9);
        }
      }
    }
  });

  it('forward-active BJT: Ic / Ib = BF·(1 − Vbc / VAF) at low current (Early effect)', () => {
    const p = { is: 1e-14, bf: 300, br: 4, nf: 1, nr: 1, vaf: 100, ise: 0, ne: 1.5, isc: 0, nc: 2 };
    const [ic1, ib1] = bjtCore(p, 0.6, 0.6 - 1);
    expect(ic1 / ib1).toBeGreaterThan(300); // (1 + Vce/VAF) · BF
    close(ic1 / ib1, 300 * 1.004, 1e-4);
    const [ic2] = bjtCore(p, 0.6, 0.6 - 11);
    close(ic2 / ic1, 1.104 / 1.004, 1e-4);
  });
});

describe('transistors at DC, against LTspice with the same parameters', () => {
  const bias = (q: string, model: string) =>
    circuit().part('vsource_dc', 'V1', '12V').part('resistor_us', 'R1', '47k').part('resistor_us', 'R2', '10k').part('resistor_us', 'RC', '2.2k').part('resistor_us', 'RE', '1k').part(q, 'Q1', model)
      .net('VCC', 'V1.+', 'R1.1', 'RC.1').net('B', 'R1.2', 'R2.1', 'Q1.B').net('C', 'RC.2', 'Q1.C').net('E', 'Q1.E', 'RE.1').net('GND', 'V1.-', 'R2.2', 'RE.2');

  it('2N3904 voltage-divider bias', () => {
    const r = dc(bias('npn', '2N3904'));
    expect(problems(r)).toEqual([]);
    close(V(r, 'Q1.C'), R.bjt_ce_bias.vc, 1e-4);
    close(V(r, 'Q1.B'), R.bjt_ce_bias.vb, 1e-4);
    close(V(r, 'Q1.E'), R.bjt_ce_bias.ve, 1e-4);
    close(pinI(r, 'Q1.C'), R.bjt_ce_bias.ic, 1e-4);
    expect(r.parts.get(id('Q1'))!.state2).toBe('active');
  });

  it('BC547B (full Gummel–Poon subset) voltage-divider bias', () => {
    const r = dc(bias('npn', 'BC547B'));
    close(V(r, 'Q1.C'), R.bjt_bc547b.vc, 1e-4);
    close(V(r, 'Q1.E'), R.bjt_bc547b.ve, 1e-4);
  });

  it('2N3904 switch: saturated', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('vsource_dc', 'VIN', '5V').part('resistor_us', 'RB', '1k').part('resistor_us', 'RC', '470').part('npn', 'Q1', '2N3904')
      .net('VCC', 'V1.+', 'RC.1').net('IN', 'VIN.+', 'RB.1').net('B', 'RB.2', 'Q1.B').net('C', 'RC.2', 'Q1.C').net('GND', 'V1.-', 'VIN.-', 'Q1.E');
    const r = dc(b);
    close(V(r, 'Q1.C'), R.bjt_switch.vc, 1e-3, 2e-5);
    close(pinI(r, 'Q1.B'), R.bjt_switch.ib, 1e-4);
    close(pinI(r, 'Q1.C'), R.bjt_switch.ic, 1e-4);
    expect(r.parts.get(id('Q1'))!.state2).toBe('saturated');
  });

  it('2N3906 and BC557B PNP stages', () => {
    const pnp = (model: string, vcc: string, rb: string, rc: string) =>
      dc(circuit().part('vsource_dc', 'V1', vcc).part('resistor_us', 'RB', rb).part('resistor_us', 'RC', rc).part('pnp', 'Q1', model)
        .net('VCC', 'V1.+', 'Q1.E').net('B', 'Q1.B', 'RB.1').net('C', 'Q1.C', 'RC.1').net('GND', 'V1.-', 'RB.2', 'RC.2'));
    let r = pnp('2N3906', '5V', '47k', '1k');
    close(V(r, 'Q1.C'), R.bjt_pnp.vc, 1e-4);
    close(V(r, 'Q1.B'), R.bjt_pnp.vb, 1e-4);
    r = pnp('BC557B', '9V', '100k', '2.2k');
    close(V(r, 'Q1.C'), R.bjt_bc557b.vc, 1e-4);
    close(V(r, 'Q1.B'), R.bjt_bc557b.vb, 1e-4);
  });

  const nswitch = (model: string, vg: string, rd: string) =>
    dc(circuit().part('vsource_dc', 'V1', '12V').part('vsource_dc', 'VG', vg).part('resistor_us', 'RD', rd).part('nmos', 'M1', model)
      .net('VDD', 'V1.+', 'RD.1').net('D', 'RD.2', 'M1.D').net('G', 'VG.+', 'M1.G').net('GND', 'V1.-', 'VG.-', 'M1.S'));

  it('N-channel MOSFETs: 2N7000 (datasheet-derived), 2N7002 (mtriode, Rs), IRF530 (λ, Rd, Rs)', () => {
    let r = nswitch('2N7000', '3V', '1k');
    expect(problems(r)).toEqual([]);
    close(V(r, 'M1.D'), R.mos_2n7000.vd, 1e-4);
    r = nswitch('2N7002', '5V', '100');
    close(V(r, 'M1.D'), R.mos_2n7002.vd, 1e-4);
    expect(r.parts.get(id('M1'))!.state2).toBe('on (linear)');
    r = nswitch('IRF530', '5V', '10');
    close(V(r, 'M1.D'), R.mos_irf530.vd, 1e-4);
    r = nswitch('IRF530', '0V', '10');
    expect(r.parts.get(id('M1'))!.state2).toBe('off');
  });

  it('P-channel BSS84 high-side switch; body diode of IRF530 conducts in reverse', () => {
    let r = dc(circuit().part('vsource_dc', 'V1', '5V').part('resistor_us', 'RD', '100').part('pmos', 'M1', 'BSS84')
      .net('VCC', 'V1.+', 'M1.S').net('D', 'M1.D', 'RD.1').net('GND', 'V1.-', 'RD.2', 'M1.G'));
    close(V(r, 'M1.D'), R.mos_bss84.vd, 1e-4);
    r = dc(circuit().part('isource', 'I1', '100mA').part('nmos', 'M1', 'IRF530')
      .net('D', 'M1.D', 'I1.2').net('GND', 'I1.1', 'M1.S', 'M1.G'));
    close(V(r, 'M1.D'), R.mos_body.vd, 1e-4);
  });

  it('unknown or mismatched part numbers are errors, never substituted', () => {
    const r1 = nswitch('BS170', '5V', '100');
    expect(problems(r1)).toEqual(['sim-value']);
    expect(r1.diagnostics[0].hint).toMatch(/2N7000/);
    const r2 = dc(bias('npn', '2N3906'));
    expect(r2.diagnostics.find((d) => d.code === 'sim-value')!.message).toMatch(/not an NPN transistor/);
    const r3 = dc(circuit().part('vsource_dc', 'V1', '12V').part('resistor_us', 'RD', '1k').part('nmos', 'M1', '2N7000')
      .net('VDD', 'V1.+', 'RD.1').net('D', 'RD.2', 'M1.D').net('GND', 'V1.-', 'M1.S'));
    expect(r3.diagnostics.find((d) => d.code === 'sim-value')!.message).toMatch(/gate \(G\) is not connected/);
  });
});

describe('transistor amplifier in transient, against LTspice', () => {
  it('common-emitter stage: output swing matches; gain ≈ −RC / RE', () => {
    const b = circuit().part('vsource_dc', 'V1', '12V').part('vsource_sine', 'VS', '', wave({ amplitude: 0.1, frequency: 1000 })).part('capacitor', 'CIN', '10u')
      .part('resistor_us', 'R1', '47k').part('resistor_us', 'R2', '10k').part('resistor_us', 'RC', '2.2k').part('resistor_us', 'RE', '1k').part('npn', 'Q1', '2N3904')
      .net('VCC', 'V1.+', 'R1.1', 'RC.1').net('S', 'VS.+', 'CIN.1').net('B', 'CIN.2', 'R1.2', 'R2.1', 'Q1.B').net('C', 'RC.2', 'Q1.C').net('E', 'Q1.E', 'RE.1')
      .net('GND', 'V1.-', 'VS.-', 'R2.2', 'RE.2');
    const r = tran(b, { stop: 20e-3, maxStep: 2e-6 });
    expect(r.ok).toBe(true);
    const tr = trace(r, 'Q1.C');
    const max = measure(tr.t, tr.y, 15e-3, 20e-3).max;
    const min = measure(tr.t, tr.y, 15e-3, 20e-3).min;
    close(max, R.ce_amp_tran.vmax, 0, 2e-3);
    close(min, R.ce_amp_tran.vmin, 0, 2e-3);
    close((max - min) / 0.2, 2.2 * 0.98, 0.03); // −RC / RE, reduced by re' and RE's share of the base divider
  });
});

describe('op-amps (behavioural, explicit supplies)', () => {
  const inverting = (model: string, vin: string, rin: string, rf: string, vs = '12V') =>
    circuit().part('vsource_dc', 'VP', vs).part('vsource_dc', 'VN', vs).part('vsource_dc', 'VIN', vin).part('resistor_us', 'RIN', rin).part('resistor_us', 'RF', rf).part('opamp_supply', 'U1', model)
      .net('VCC', 'VP.+', 'U1.8').net('VEE', 'VN.-', 'U1.4').net('IN', 'VIN.+', 'RIN.1').net('M', 'RIN.2', 'RF.1', 'U1.2').net('OUT', 'RF.2', 'U1.1').net('GND', 'VP.-', 'VN.+', 'VIN.-', 'U1.3');

  it('inverting amplifier: −Rf / Rin within the open-loop gain error', () => {
    const r = dc(inverting('TL072', '0.5V', '10k', '100k'));
    expect(problems(r)).toEqual([]);
    close(V(r, 'U1.1'), -5 / (1 + 11 / 2e5), 1e-5);
    expect(Math.abs(V(r, 'U1.2'))).toBeLessThan(1e-4); // virtual ground
  });

  it('non-inverting amplifier and voltage follower', () => {
    const b = circuit().part('vsource_dc', 'VP', '12V').part('vsource_dc', 'VIN', '0.5V').part('resistor_us', 'R1', '10k').part('resistor_us', 'RF', '100k').part('opamp_supply', 'U1', 'LM741')
      .part('vsource_dc', 'VN', '12V')
      .net('VCC', 'VP.+', 'U1.8').net('VEE', 'VN.-', 'U1.4').net('IN', 'VIN.+', 'U1.3').net('M', 'R1.1', 'RF.1', 'U1.2').net('OUT', 'RF.2', 'U1.1').net('GND', 'VP.-', 'VN.+', 'VIN.-', 'R1.2');
    close(V(dc(b), 'U1.1'), 5.5 / (1 + 11 / 2e5), 1e-5);
    const f = circuit().part('vsource_dc', 'V1', '9V').part('vsource_dc', 'VIN', '2V').part('resistor_us', 'RL', '10k').part('opamp_supply', 'U1', 'LM358')
      .net('VCC', 'V1.+', 'U1.8').net('IN', 'VIN.+', 'U1.3').net('OUT', 'U1.1', 'U1.2', 'RL.1').net('GND', 'V1.-', 'VIN.-', 'U1.4', 'RL.2');
    const r = dc(f);
    close(V(r, 'U1.1'), 2, 1e-4);
    // Supply current = quiescent + load current, drawn from V+.
    close(-r.parts.get(id('V1'))!.i!, -(0.35e-3 + 2 / 10e3), 1e-3);
  });

  it('output limits: LM358 reaches V+ − 1.5 V; MCP6002 is rail-to-rail; LM741 limits its current to 25 mA', () => {
    const sat = (model: string, vs: string) =>
      dc(circuit().part('vsource_dc', 'V1', vs).part('vsource_dc', 'VIN', '1V').part('opamp_supply', 'U1', model).part('resistor_us', 'RL', '100k')
        .net('VCC', 'V1.+', 'U1.8').net('IN', 'VIN.+', 'U1.3').net('OUT', 'U1.1', 'RL.1').net('GND', 'V1.-', 'VIN.-', 'U1.4', 'U1.2', 'RL.2'));
    let r = sat('LM358', '5V');
    close(V(r, 'U1.1'), 3.5, 0, 0.01);
    expect(r.parts.get(id('U1'))!.state2).toBe('output at + limit');
    r = sat('MCP6002', '5V');
    close(V(r, 'U1.1'), 4.975, 0, 0.01);
    const load = dc(circuit().part('vsource_dc', 'VP', '15V').part('vsource_dc', 'VN', '15V').part('vsource_dc', 'VIN', '5V').part('resistor_us', 'RL', '10').part('opamp_supply', 'U1', 'LM741')
      .net('VCC', 'VP.+', 'U1.8').net('VEE', 'VN.-', 'U1.4').net('IN', 'VIN.+', 'U1.3').net('OUT', 'U1.1', 'U1.2', 'RL.1').net('GND', 'VP.-', 'VN.+', 'VIN.-', 'RL.2'));
    close(V(load, 'U1.1') / 10, 0.025, 0.01);
    expect(codes(load)).toContain('sim-rating');
  });

  it('slew rate and closed-loop bandwidth', () => {
    // LM741 follower, 0 → 5 V step: the output ramps at the slew rate (0.5 V/µs).
    const f = circuit().part('vsource_dc', 'VP', '15V').part('vsource_dc', 'VN', '15V').part('vsource_pulse', 'VIN', '', wave({ low: 0, high: 5, frequency: 10000, duty: 50, rise: 1e-9, fall: 1e-9, delay: 1e-6 }))
      .part('opamp_supply', 'U1', 'LM741').part('resistor_us', 'RL', '10k')
      .net('VCC', 'VP.+', 'U1.8').net('VEE', 'VN.-', 'U1.4').net('IN', 'VIN.+', 'U1.3').net('OUT', 'U1.1', 'U1.2', 'RL.1').net('GND', 'VP.-', 'VN.+', 'VIN.-', 'RL.2');
    let r = tran(f, { stop: 30e-6, maxStep: 50e-9 });
    expect(r.ok).toBe(true);
    let tr = trace(r, 'U1.1');
    const t10 = crossings(tr.t, tr.y, 0.5, 1)[0];
    const t90 = crossings(tr.t, tr.y, 4.5, 1)[0];
    close(4 / (t90 - t10), 0.5e6, 0.03);
    // TL072 inverting ×10, 10 mV step: first-order response with τ = (1 + 10) / (2π · 5.25 MHz)
    // (TL07xC GBW, TI SLOS080W).
    const b = inverting('TL072', '0V', '10k', '100k');
    b.set('VIN', { symbolId: 'vsource_pulse', value: '', config: { wave: { low: 0, high: 0.01, frequency: 1000, duty: 50, rise: 1e-10, fall: 1e-10, delay: 1e-6 } } });
    r = tran(b, { stop: 6e-6, maxStep: 10e-9 });
    expect(r.ok).toBe(true);
    tr = trace(r, 'U1.1');
    const tau = 11 / (2 * Math.PI * 5.25e6);
    const at = (time: number) => {
      let k = 0;
      while (tr.t[k + 1] < time) k++;
      return tr.y[k] + ((tr.y[k + 1] - tr.y[k]) * (time - tr.t[k])) / (tr.t[k + 1] - tr.t[k]);
    };
    close(at(1e-6 + tau), -0.1 * (1 - Math.exp(-1)), 0.02);
    close(at(1e-6 + 5 * tau), -0.1, 0.01);
  });

  it('Sallen–Key low-pass at f0: gain Q = 0.742, matching LTspice with the same op-amp core', () => {
    const b = circuit().part('vsource_sine', 'VS', '', wave({ amplitude: 1, frequency: 1073 })).part('resistor_us', 'R1', '10k').part('resistor_us', 'R2', '10k')
      .part('capacitor', 'C1', '22n').part('capacitor', 'C2', '10n').part('opamp_supply', 'U1', 'LM358').part('vsource_dc', 'VP', '12V').part('vsource_dc', 'VN', '12V')
      .net('S', 'VS.+', 'R1.1').net('A', 'R1.2', 'R2.1', 'C1.1').net('P', 'R2.2', 'C2.1', 'U1.3').net('OUT', 'C1.2', 'U1.1', 'U1.2')
      .net('VCC', 'VP.+', 'U1.8').net('VEE', 'VN.-', 'U1.4').net('GND', 'VS.-', 'C2.2', 'VP.-', 'VN.+');
    const r = tran(b, { stop: 20e-3 });
    expect(r.ok).toBe(true);
    const tr = trace(r, 'U1.1');
    close(measure(tr.t, tr.y, 15e-3, 20e-3).max, R.sallen_key_tran.vmax, 0.005);
    close(measure(tr.t, tr.y, 15e-3, 20e-3).min, R.sallen_key_tran.vmin, 0.005);
    close(R.sallen_key_tran.vmax, Math.sqrt(22e-9 * 10e-9) / (2 * 10e-9), 0.005);
  });

  it('missing supplies are an error; the 3-pin symbol points to the one with supply pins', () => {
    const r = dc(circuit().part('vsource_dc', 'VIN', '1V').part('opamp_supply', 'U1', 'LM358').part('resistor_us', 'RL', '10k')
      .net('IN', 'VIN.+', 'U1.3').net('OUT', 'U1.1', 'U1.2', 'RL.1').net('GND', 'VIN.-', 'RL.2'));
    expect(r.diagnostics.find((d) => d.code === 'sim-value')!.message).toMatch(/positive supply \(V\+\), negative supply \(V−\) are not connected/);
    const r3 = dc(circuit().part('vsource_dc', 'VIN', '1V').part('opamp', 'U1', 'LM358').part('resistor_us', 'RL', '10k')
      .net('IN', 'VIN.+', 'U1.3').net('OUT', 'U1.1', 'U1.2', 'RL.1').net('GND', 'VIN.-', 'RL.2'));
    expect(r3.diagnostics.find((d) => d.code === 'sim-unsupported')!.hint).toMatch(/with supply pins/);
  });
});

describe('555 timer (functional model)', () => {
  const astable = (c: string) =>
    circuit().part('vsource_dc', 'V1', '9V').part('resistor_us', 'R1', '1k').part('resistor_us', 'R2', '10k').part('capacitor', 'C1', c).part('capacitor', 'C2', '10n')
      .part('ne555', 'U1', 'NE555').part('resistor_us', 'RL', '10k')
      .net('VCC', 'V1.+', 'R1.1', 'U1.8', 'U1.4').net('DIS', 'R1.2', 'R2.1', 'U1.7').net('THR', 'R2.2', 'C1.1', 'U1.6', 'U1.2').net('CV', 'C2.1', 'U1.5')
      .net('OUT', 'U1.3', 'RL.1').net('GND', 'V1.-', 'C1.2', 'C2.2', 'U1.1', 'RL.2');

  it('astable: period and high time as 0.693·(R1 + 2 R2)·C and 0.693·(R1 + R2)·C; LTspice NE555 within 1.5 %', () => {
    const r = tran(astable('100n'), { stop: 20e-3 });
    expect(r.ok).toBe(true);
    expect(problems(r)).toEqual([]);
    const tr = trace(r, 'U1.3');
    const up = crossings(tr.t, tr.y, 4.5, 1);
    const down = crossings(tr.t, tr.y, 4.5, -1);
    expect(up.length).toBeGreaterThanOrEqual(10);
    const period = (up[9] - up[4]) / 5;
    const ln2 = Math.log(2);
    // Low time: C discharges through R2 and the 15 Ω switch towards the switch voltage (R1 feeds it too).
    const rsw = 15;
    const vth = (9 * rsw) / (1e3 + rsw);
    const tLow = (10e3 + (1e3 * rsw) / (1e3 + rsw)) * 100e-9 * Math.log((6 - vth) / (3 - vth));
    close(period, ln2 * 11e3 * 100e-9 + tLow, 0.002);
    const high = down.find((t) => t > up[4])! - up[4];
    close(high, ln2 * 11e3 * 100e-9, 0.003);
    const ltPeriod = (R.ne555_astable.tr2 - R.ne555_astable.tr1) / 5;
    close(period, ltPeriod, 0.015);
    // The capacitor swings between 1/3 and 2/3 of VCC.
    const vc = trace(r, 'C1.1');
    close(measure(vc.t, vc.y, 5e-3, 20e-3).max, 6, 0.003);
    close(measure(vc.t, vc.y, 5e-3, 20e-3).min, 3, 0.003);
    close(measure(tr.t, tr.y, 5e-3, 20e-3).frequency, 1 / period, 0.01);
  });

  it('monostable: pulse width 1.1·R·C from the trigger; matches LTspice NE555', () => {
    const b = circuit().part('vsource_dc', 'V1', '9V').part('vsource_pulse', 'VT', '', wave({ low: 9, high: 0, frequency: 100, duty: 1, rise: 1e-9, fall: 1e-9, delay: 1e-3 }))
      .part('resistor_us', 'RA', '10k').part('capacitor', 'C1', '100n').part('capacitor', 'C2', '10n').part('ne555', 'U1', 'NE555').part('resistor_us', 'RL', '10k')
      .net('VCC', 'V1.+', 'RA.1', 'U1.8', 'U1.4').net('TRIG', 'VT.+', 'U1.2').net('THR', 'RA.2', 'C1.1', 'U1.6', 'U1.7').net('CV', 'C2.1', 'U1.5')
      .net('OUT', 'U1.3', 'RL.1').net('GND', 'V1.-', 'VT.-', 'C1.2', 'C2.2', 'U1.1', 'RL.2');
    const r = tran(b, { stop: 4e-3 });
    expect(r.ok).toBe(true);
    const tr = trace(r, 'U1.3');
    const up = crossings(tr.t, tr.y, 4.5, 1);
    const down = crossings(tr.t, tr.y, 4.5, -1);
    expect(up).toHaveLength(1);
    expect(down).toHaveLength(1);
    const width = down[0] - up[0];
    close(width, Math.log(3) * 10e3 * 100e-9, 0.003);
    close(width, R.ne555_monostable.tf - R.ne555_monostable.tr, 0.01);
  });

  it('DC analysis of an astable reports that it oscillates (info) instead of inventing a steady state', () => {
    const r = dc(astable('100n'));
    expect(problems(r)).toEqual([]);
    expect(codes(r)).toContain('sim-timer-dc');
  });

  it('long timing (47 µF, 3 s) stays fast: few thousand points', () => {
    const b = astable('47u');
    const r = tran(b, { stop: 3 });
    expect(r.ok).toBe(true);
    expect(r.tran!.points).toBeLessThan(20000);
    const tr = trace(r, 'U1.3');
    const vth = (9 * 15) / 1015;
    const T = Math.log(2) * 11e3 * 47e-6 + (10e3 + 15e3 / 1015) * 47e-6 * Math.log((6 - vth) / (3 - vth));
    close(measure(tr.t, tr.y, 0.5, 3).frequency, 1 / T, 0.01);
  });
});
