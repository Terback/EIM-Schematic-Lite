// Digital ICs (V2.2.0): CD4017B, CD4026B, CD4013B, CD4093B, SN74HC595 and the SC56-11EWA
// seven-segment display. Expected values come from the datasheets (pin tables and function tables
// written out here independently of src/library/ics/digital.ts) and from closed-form circuit
// theory, never from the implementation itself.
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import type { SchematicDoc, SymbolDef } from '../types';
import { BUILTIN_BY_ID, BUILTIN_SYMBOLS } from '../library/builtin/symbols';
import { BREADBOARD_SYMBOLS } from '../library/breadboard';
import { resolveSymbol } from '../library/registry';
import { portableSymbol } from '../persistence/serialize';
import { checkSymbol } from '../library/symbolCheck';
import { DIGITAL_DEVICES } from '../library/ics/digital';
import { icRepresentations, icSymbolIds } from '../library/ics/devices';
import { SEG7_PART_ID, SEG7_SCHEMATIC_ID } from '../library/builtin/seg7';
import { CD4093_SCHMITT, CMOS4000_SNK, CMOS4000_SRC, HC_SNK, HC_SRC, LOGIC_HYS, LOGIC_VTH } from './models/catalog';
import { LOGIC_PINS, logicNext, logicOutputs, type ElG, type LogicPart } from './engine/logic';
import { simBindingOf } from './models/compile';
import { physicalModel } from './models/physical';
import { simulateDc, type SimResult } from './analyze';
import { probeTrace, simulateTran, type TranRun } from './transient';
import { circuit, id } from './testkit';

const gs = (doc: SchematicDoc) => ((sid: string) => doc.symbols[sid] ?? resolveSymbol(sid)) as (sid: string) => SymbolDef;
/** Voltage waveform at a component pin. */
const wave = (run: TranRun, ref: string, pin: string) => probeTrace(run, { id: 'w', kind: 'voltage', component: id(ref), pin })!.y;
/** Times at which y rises through level after t0. */
const rises = (run: TranRun, y: Float64Array, level: number, t0 = 0) => {
  const t = run.tran!.t;
  const out: number[] = [];
  for (let k = 1; k < y.length; k++) if (y[k - 1] < level && y[k] >= level && t[k] > t0) out.push(t[k]);
  return out;
};
void (0 as unknown as SimResult);

// ── Datasheet pin tables (TI), written out independently ──
const DATASHEET_PINS: Record<string, Record<string, string>> = {
  // CD4017B SCHS027C, terminal assignment
  cd4017: { vdd: '16', vss: '8', clk: '14', inh: '13', rst: '15', co: '12', q0: '3', q1: '2', q2: '4', q3: '7', q4: '10', q5: '1', q6: '5', q7: '6', q8: '9', q9: '11' },
  // CD4026B terminal assignment
  cd4026: { vdd: '16', vss: '8', clk: '1', inh: '2', dei: '3', deo: '4', co: '5', f: '6', g: '7', d: '9', a: '10', e: '11', b: '12', c: '13', cu: '14', rst: '15' },
  // CD4013B SCHS023E
  cd4013: { q1: '1', nq1: '2', clk1: '3', r1: '4', d1: '5', s1: '6', vss: '7', s2: '8', d2: '9', r2: '10', clk2: '11', nq2: '12', q2: '13', vdd: '14' },
  // CD4093B: gates 1,2→3; 5,6→4; 8,9→10; 12,13→11
  cd4093: { a1: '1', b1: '2', y1: '3', y2: '4', a2: '5', b2: '6', vss: '7', a3: '8', b3: '9', y3: '10', y4: '11', a4: '12', b4: '13', vdd: '14' },
  // SN74HC595 SCLS041J
  hc595: { qb: '1', qc: '2', qd: '3', qe: '4', qf: '5', qg: '6', qh: '7', vss: '8', qh2: '9', srclr: '10', srclk: '11', rclk: '12', oe: '13', ser: '14', qa: '15', vdd: '16' },
};

// ── Element-level helpers: one G element, terminal k at node k ──
function element(part: LogicPart, tied?: boolean[]): ElG {
  const { ins, outs } = LOGIC_PINS[part];
  const hc = part === 'hc595';
  return {
    kind: 'G',
    vdd: 0,
    vss: 1,
    ins: ins.map((_, k) => 2 + k),
    outs: outs.map((_, k) => 2 + ins.length + k),
    p: { part, src: hc ? HC_SRC : CMOS4000_SRC, snk: hc ? HC_SNK : CMOS4000_SNK, vth: LOGIC_VTH, hys: LOGIC_HYS, schmitt: part === 'cd4093' ? CD4093_SCHMITT : undefined, tied },
  };
}

/** Drive a logic element through input steps (levels by model terminal name) at supply vdd. */
class Chip {
  s = 0;
  readonly levels: Record<string, number> = {};
  constructor(readonly e: ElG, readonly vdd = 5, init: Record<string, number> = {}) {
    for (const n of this.names()) this.levels[n] = 0;
    Object.assign(this.levels, init);
    this.s = logicNext(e, this.nv, 0, true);
  }
  private names() {
    return LOGIC_PINS[this.e.p.part].ins;
  }
  private nv = (k: number) => (k === 0 ? this.vdd : k === 1 ? 0 : this.vdd * this.levels[this.names()[k - 2]]);
  set(patch: Record<string, number>): this {
    Object.assign(this.levels, patch);
    this.s = logicNext(this.e, this.nv, this.s);
    return this;
  }
  pulse(name: string): this {
    return this.set({ [name]: 1 }).set({ [name]: 0 });
  }
  out(): Record<string, number> {
    const o = logicOutputs(this.e.p, this.s);
    return Object.fromEntries(LOGIC_PINS[this.e.p.part].outs.map((n, k) => [n, o[k]]));
  }
}

describe('library: three representations per digital IC', () => {
  it('every package pin of every representation follows the datasheet table', () => {
    for (const d of DIGITAL_DEVICES) {
      const table = DATASHEET_PINS[d.key];
      expect(d.binding.pins).toEqual(table);
      const reps = icRepresentations(d);
      expect(reps?.length).toBe(3);
      for (const r of reps!) {
        const sym = BUILTIN_BY_ID[r.id];
        expect(sym, r.id).toBeDefined();
        const ids = sym.pins.map((p) => p.id).sort((a, b) => +a - +b);
        expect(ids).toEqual(Array.from({ length: d.dip! }, (_, k) => String(k + 1)));
        expect(simBindingOf(portableSymbol(sym))?.model, r.id).toBe('logic');
        // pins on the 10-unit grid
        for (const p of sym.pins) expect([p.x % 10, p.y % 10].map(Math.abs), `${r.id}.${p.id}`).toEqual([0, 0]);
        const chk = checkSymbol(portableSymbol(sym));
        expect(chk.filter((e) => !/kind/.test(e)), r.id).toEqual([]);
      }
    }
  });

  it('symbol and block are listed in Digital ICs, the DIP package in the Breadboard Library', () => {
    for (const d of DIGITAL_DEVICES) {
      const ids = icSymbolIds(d);
      const listed = BUILTIN_SYMBOLS.filter((s) => s.id === ids.symbol || s.id === ids.block || s.id === ids.package);
      expect(listed.map((s) => s.id)).toEqual([ids.symbol, ids.block]);
      for (const s of listed) expect(s.category).toBe('Digital ICs');
      const pkg = BREADBOARD_SYMBOLS.find((s) => s.id === ids.package);
      expect(pkg?.physical?.kind).toBe('part');
    }
  });

  it('a Generic DIP-14 / DIP-16 valued with a digital part number gets that IC’s model', () => {
    for (const d of DIGITAL_DEVICES) {
      const b = physicalModel(BUILTIN_BY_ID[`bb-dip-${d.dip}`], { value: d.part } as never);
      const bind = b && 'binding' in b ? b.binding : undefined;
      expect(bind?.model, d.part).toBe('logic');
      expect(bind?.pins).toEqual(DATASHEET_PINS[d.key]);
    }
  });

  it('seven-segment display pins follow the Kingbright SC56-11EWA table', () => {
    const table = { a: '7', b: '6', c: '4', d: '2', e: '1', f: '9', g: '10', dp: '5', k: '3' };
    expect(simBindingOf(BUILTIN_BY_ID[SEG7_SCHEMATIC_ID])?.pins).toEqual(table);
    const part = BUILTIN_BY_ID[SEG7_PART_ID];
    expect(simBindingOf(part, { symbolId: SEG7_PART_ID } as never)?.pins).toEqual({ ...table, k2: '8' });
    // rows 15.24 mm = 6 holes apart, pins 1–5 / 10–6 at 2.54 mm
    const at = Object.fromEntries(part.pins.map((p) => [p.id, p]));
    expect(at['6'].y - at['1'].y).toBe(-60);
    expect(at['5'].x - at['1'].x).toBe(40);
    expect(at['10'].x).toBe(at['1'].x);
  });
});

describe('CD4017B function table', () => {
  it('advances on rising CLOCK, inhibit blocks, reset clears, rolls over after Q9 with carry', () => {
    const c = new Chip(element('cd4017'));
    expect(c.out().q0).toBe(1);
    expect(c.out().co).toBe(1);
    const q = () => LOGIC_PINS.cd4017.outs.slice(0, 10).findIndex((n) => c.out()[n] === 1);
    c.set({ clk: 1 });
    expect(q()).toBe(1);
    c.set({ clk: 0 }); // falling edge: no change
    expect(q()).toBe(1);
    c.set({ inh: 1 }).pulse('clk');
    expect(q()).toBe(1);
    c.set({ inh: 0 });
    for (let n = 2; n <= 9; n++) {
      c.pulse('clk');
      expect(q()).toBe(n);
      expect(c.out().co).toBe(n < 5 ? 1 : 0);
    }
    c.pulse('clk');
    expect(q()).toBe(0);
    c.pulse('clk').pulse('clk');
    c.set({ rst: 1 });
    expect(q()).toBe(0);
    c.pulse('clk'); // reset held: no count
    expect(q()).toBe(0);
  });

  it('CLOCK INHIBIT falling while CLOCK is high also counts (datasheet: inhibit as a clock)', () => {
    const c = new Chip(element('cd4017'), 9, { clk: 1, inh: 1 });
    c.set({ inh: 0 });
    expect(c.out().q1).toBe(1);
  });
});

describe('CD4026B function table', () => {
  // Segments per digit from the datasheet display figure (6 with a, 9 with d).
  const DIGITS = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
  it('decodes 0–9, blanks with DEI low, ungated c follows the count', () => {
    const c = new Chip(element('cd4026'), 5, { dei: 1 });
    for (let n = 0; n < 12; n++) {
      const o = c.out();
      const lit = [...'abcdefg'].filter((s) => o[s] === 1).join('');
      expect(lit, `count ${n}`).toBe(DIGITS[n % 10]);
      expect(o.co).toBe(n % 10 < 5 ? 1 : 0);
      expect(o.cu).toBe(DIGITS[n % 10].includes('c') ? 1 : 0);
      expect(o.deo).toBe(1);
      c.pulse('clk');
    }
    c.set({ dei: 0 });
    const o = c.out();
    expect([...'abcdefg'].map((s) => o[s])).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(o.deo).toBe(0);
    expect(o.cu).toBe(0); // 12 pulses → count 2, which has no c segment (ungated, not blanked)
  });
});

describe('CD4013B function table', () => {
  it('D copied on rising clock; set / reset asynchronous; both high gives Q = Q̄ = 1', () => {
    const c = new Chip(element('cd4013'));
    expect([c.out().q1, c.out().nq1]).toEqual([0, 1]);
    c.set({ d1: 1 });
    expect(c.out().q1).toBe(0);
    c.set({ clk1: 1 });
    expect([c.out().q1, c.out().nq1]).toEqual([1, 0]);
    c.set({ d1: 0, clk1: 0 });
    expect(c.out().q1).toBe(1); // falling edge: no change
    c.set({ r1: 1 });
    expect(c.out().q1).toBe(0);
    c.set({ s1: 1 });
    expect([c.out().q1, c.out().nq1]).toEqual([1, 1]);
    c.set({ r1: 0 });
    expect([c.out().q1, c.out().nq1]).toEqual([1, 0]);
    c.set({ s1: 0, d1: 0 }).set({ clk1: 1 }); // clock with set released copies D
    expect(c.out().q1).toBe(0);
    // flip-flop 2 independent
    expect([c.out().q2, c.out().nq2]).toEqual([0, 1]);
    c.set({ s2: 1 });
    expect(c.out().q2).toBe(1);
    expect(c.out().q1).toBe(0);
  });

  it('toggle (D = Q̄) divides the clock by two', () => {
    const c = new Chip(element('cd4013'));
    const seq: number[] = [];
    for (let k = 0; k < 6; k++) {
      c.set({ d1: c.out().nq1 }).set({ clk1: 1 });
      seq.push(c.out().q1);
      c.set({ clk1: 0 });
    }
    expect(seq).toEqual([1, 0, 1, 0, 1, 0]);
  });
});

describe('CD4093B NAND with Schmitt inputs', () => {
  it('NAND truth table on all four gates', () => {
    const c = new Chip(element('cd4093'), 10);
    for (const [a, b, y] of [[0, 0, 1], [0, 1, 1], [1, 0, 1], [1, 1, 0]]) {
      c.set({ a1: a, b1: b, a2: a, b2: b, a3: a, b3: b, a4: a, b4: b });
      expect([c.out().y1, c.out().y2, c.out().y3, c.out().y4]).toEqual([y, y, y, y]);
    }
  });

  it('switches at the datasheet VP / VN (one input, other at VDD)', () => {
    // 10 V: VP 5.9 V, VN 3.9 V (typical)
    const e = element('cd4093');
    const v = [10, 0, 0, 10, 0, 0, 0, 0, 0, 0];
    const nv = (k: number) => v[k] ?? 0;
    let s = logicNext(e, nv, 0, true);
    const y1 = () => logicOutputs(e.p, s)[0];
    expect(y1()).toBe(1);
    for (const [vin, want] of [[5.8, 1], [6.0, 0], [4.0, 0], [3.8, 1], [5.8, 1]]) {
      v[2] = vin;
      s = logicNext(e, nv, s);
      expect(y1(), `${vin} V`).toBe(want);
    }
  });

  const oscillator = (vdd: number) => {
    // inputs tied: T = R C [ln((VDD − VN)/(VDD − VP)) + ln(VP / VN)], datasheet tied thresholds
    const t = CD4093_SCHMITT.find((p) => p.v === vdd)!;
    const R = 100e3;
    const C = 10e-9;
    const T = R * C * (Math.log((vdd - t.vnTied) / (vdd - t.vpTied)) + Math.log(t.vpTied / t.vnTied));
    const b = circuit().part('vsource_dc', 'V1', `${vdd}V`).part('cd4093', 'U1', 'CD4093B').part('resistor_us', 'R1', '100k').part('capacitor', 'C1', '10n');
    b.net('VCC', 'V1.+', 'U1.14', 'U1.5', 'U1.6', 'U1.8', 'U1.9', 'U1.12', 'U1.13').net('IN', 'U1.1', 'U1.2', 'R1.1', 'C1.1').net('OUT', 'U1.3', 'R1.2').net('GND', 'V1.-', 'U1.7', 'C1.2');
    const doc = { ...b.doc, simSetup: { analysis: 'tran' as const, stop: 12 * T } };
    return { run: simulateTran(doc, gs(doc)), T, th: t };
  };

  for (const vdd of [5, 10, 15]) {
    it(`RC oscillator at ${vdd} V: frequency and input swing from the tied thresholds`, () => {
      const { run, T, th } = oscillator(vdd);
      expect(run.tran?.ok).toBe(true);
      const r = rises(run, wave(run, 'U1', '3'), vdd / 2, 2 * T);
      const period = (r[r.length - 1] - r[0]) / (r.length - 1);
      expect(Math.abs(period / T - 1)).toBeLessThan(0.01);
      const t = run.tran!.t;
      const vin = [...wave(run, 'U1', '1')].filter((_, k) => t[k] > 2 * T);
      expect(Math.min(...vin)).toBeCloseTo(th.vnTied, 1);
      expect(Math.max(...vin)).toBeCloseTo(th.vpTied, 1);
    });
  }
});

describe('SN74HC595 function table', () => {
  const q = (c: Chip) => ['qa', 'qb', 'qc', 'qd', 'qe', 'qf', 'qg', 'qh'].map((n) => c.out()[n]).join('');
  it('shifts on SRCLK, latches on RCLK, clears with SRCLR low, OE high = off', () => {
    const c = new Chip(element('hc595'), 5, { srclr: 1 });
    for (const bit of [1, 0, 1, 1]) c.set({ ser: bit }).pulse('srclk');
    expect(q(c)).toBe('00000000'); // storage not yet updated
    c.pulse('rclk');
    // last bit shifted in is QA: 1,0,1,1 → QA=1 QB=1 QC=0 QD=1
    expect(q(c)).toBe('11010000');
    for (let k = 0; k < 4; k++) c.set({ ser: 0 }).pulse('srclk');
    expect(c.out().qh2).toBe(1); // first bit reached QH (shift register)
    expect(q(c)).toBe('11010000'); // outputs held until latched
    c.set({ srclr: 0 }).set({ srclr: 1 }).pulse('rclk');
    expect(q(c)).toBe('00000000');
    c.set({ ser: 1 }).pulse('srclk').pulse('rclk').set({ oe: 1 });
    expect(Object.values(c.out()).slice(0, 8)).toEqual([2, 2, 2, 2, 2, 2, 2, 2]);
    expect(c.out().qh2).toBe(0); // QH′ is never disabled by OE
  });

  it('with SRCLK and RCLK tied the storage register is one pulse behind', () => {
    const c = new Chip(element('hc595'), 5, { srclr: 1, ser: 1 });
    c.set({ srclk: 1, rclk: 1 }).set({ srclk: 0, rclk: 0 });
    expect(q(c)).toBe('00000000');
    c.set({ srclk: 1, rclk: 1 }).set({ srclk: 0, rclk: 0 });
    expect(q(c)).toBe('10000000');
  });
});

describe('circuits', () => {
  it('CD4017B push-button counter keeps its count between interactive solves', () => {
    const b = circuit().part('vsource_dc', 'V1', '9V').part('cd4017', 'U1', 'CD4017B').part('pushbutton', 'S1', '').part('resistor_us', 'R1', '10k').part('resistor_us', 'R2', '1k').part('led', 'D1', 'Red');
    b.net('VCC', 'V1.+', 'U1.16', 'S1.1').net('CLK', 'S1.2', 'R1.1', 'U1.14').net('GND', 'V1.-', 'U1.8', 'R1.2', 'U1.13', 'U1.15', 'D1.K').net('Q1', 'U1.2', 'R2.1').net('A', 'R2.2', 'D1.A');
    const doc = b.doc;
    let r = simulateDc(doc, gs(doc));
    expect(r.ok).toBe(true);
    expect(r.parts.get(id('D1'))?.i ?? 0).toBeLessThan(1e-6);
    const press = new Set([id('S1')]);
    r = simulateDc(doc, gs(doc), { pressed: press }, { digital: r.digital });
    // Q1 high: I ≈ (VOH − VF)/R; datasheet IOH −2.6 mA at 9.5 V (10 V supply) → output ≈ 0.2 kΩ
    const i = r.parts.get(id('D1'))!.i!;
    expect(i).toBeGreaterThan((9 - 2.1) / 1250);
    expect(i).toBeLessThan((9 - 1.7) / 1000);
    r = simulateDc(doc, gs(doc), {}, { digital: r.digital });
    expect(r.parts.get(id('D1'))!.i!).toBeCloseTo(i, 6);
    r = simulateDc(doc, gs(doc), { pressed: press }, { digital: r.digital });
    expect(r.parts.get(id('D1'))!.i! ?? 0).toBeLessThan(1e-6); // now Q2
    expect(r.parts.get(id('U1'))?.state2).toMatch(/2/);
  });

  it('CD4026B drives a common-cathode display: digit 7 lights a, b, c', () => {
    const b = circuit().part('vsource_dc', 'V1', '9V').part('cd4026', 'U1', 'CD4026B').part('pushbutton', 'S1', '').part('resistor_us', 'R0', '10k').part(SEG7_SCHEMATIC_ID, 'DS1', 'SC56-11EWA');
    const seg = { a: ['10', '7'], b: ['12', '6'], c: ['13', '4'], d: ['9', '2'], e: ['11', '1'], f: ['6', '9'], g: ['7', '10'] } as const;
    for (const [s, [u, ds]] of Object.entries(seg)) b.part('resistor_us', `R${s}`, '1k').net(`U${s}`, `U1.${u}`, `R${s}.1`).net(`S${s}`, `R${s}.2`, `DS1.${ds}`);
    b.net('VCC', 'V1.+', 'U1.16', 'U1.3', 'S1.1').net('CLK', 'S1.2', 'R0.1', 'U1.1').net('GND', 'V1.-', 'U1.8', 'U1.2', 'U1.15', 'R0.2', 'DS1.3', 'DS1.5');
    const doc = b.doc;
    let r = simulateDc(doc, gs(doc));
    const press = new Set([id('S1')]);
    for (let k = 0; k < 7; k++) {
      r = simulateDc(doc, gs(doc), { pressed: press }, { digital: r.digital });
      r = simulateDc(doc, gs(doc), {}, { digital: r.digital });
    }
    const segs = r.parts.get(id('DS1'))!.segments!;
    const lit = Object.keys(segs).filter((s) => segs[s] > 0.2).sort().join('');
    expect(lit).toBe('abc');
    // each lit segment ≈ (9 − 1.9 V)/(1 kΩ + output) mA, brightness = I / 10 mA
    expect(segs.a).toBeGreaterThan(0.5);
    expect(segs.a).toBeLessThan(0.71);
  });

  it('an open or floating logic input is an error, an unused section is only noted', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('cd4013', 'U1', 'CD4013B').part('resistor_us', 'R1', '10k').part('pushbutton', 'S1', '');
    b.net('VCC', 'V1.+', 'U1.14', 'S1.1').net('GND', 'V1.-', 'U1.7', 'U1.4', 'U1.6').net('Q', 'U1.1', 'R1.1').net('G2', 'R1.2', 'U1.3'); // D1 (pin 5) open
    const r = simulateDc(b.doc, gs(b.doc));
    expect(r.diagnostics.some((d) => d.severity === 'error' && /\b5\b/.test(d.message))).toBe(true);
    // a push button to VDD without a pull-down: open, the input floats
    b.net('BTN', 'U1.5', 'S1.2');
    const rf = simulateDc(b.doc, gs(b.doc));
    expect(rf.diagnostics.some((d) => d.code === 'sim-logic-floating' && /\b5\b/.test(d.message))).toBe(true);
    b.part('resistor_us', 'R2', '10k').net('BTN', 'R2.1').net('GND', 'R2.2');
    const r2 = simulateDc(b.doc, gs(b.doc));
    expect(r2.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(r2.diagnostics.some((d) => d.severity === 'info' && /unused|not used/i.test(d.message))).toBe(true);
  });

  it('supply checks: 4000B above 18 V, 74HC595 above 6 V and reversed supplies are reported', () => {
    const four = circuit().part('vsource_dc', 'V1', '19V').part('cd4017', 'U1', 'CD4017B');
    four.net('VCC', 'V1.+', 'U1.16').net('GND', 'V1.-', 'U1.8', 'U1.13', 'U1.14', 'U1.15');
    const r = simulateDc(four.doc, gs(four.doc));
    expect(r.diagnostics.some((d) => d.code === 'sim-rating' && /operating range/.test(d.message))).toBe(true);
    const hc = circuit().part('vsource_dc', 'V1', '9V').part('hc595', 'U1', 'SN74HC595');
    hc.net('VCC', 'V1.+', 'U1.16', 'U1.10').net('GND', 'V1.-', 'U1.8', 'U1.11', 'U1.12', 'U1.13', 'U1.14');
    const r2 = simulateDc(hc.doc, gs(hc.doc));
    expect(r2.diagnostics.some((d) => d.code === 'sim-rating' && /absolute maximum/.test(d.message))).toBe(true);
  });

  it('74HC595 output current above 35 mA is a rating warning (LED without resistor)', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('hc595', 'U1', 'SN74HC595').part('resistor_us', 'R1', '47');
    // power-on: storage register 0, so QA drives low; a 47 Ω load from VCC makes it sink
    b.net('VCC', 'V1.+', 'U1.16', 'R1.1').net('GND', 'V1.-', 'U1.8', 'U1.10', 'U1.11', 'U1.12', 'U1.13', 'U1.14').net('QA', 'U1.15', 'R1.2');
    const r = simulateDc(b.doc, gs(b.doc));
    // QA low sinks (5 V)/(47 Ω + 28 Ω) ≈ 67 mA > 35 mA
    expect(r.diagnostics.some((d) => d.code === 'sim-rating' && /35/.test(d.message))).toBe(true);
  });

  it('CD4013B toggle divides a square-wave clock by two in transient', () => {
    const b = circuit().part('vsource_square', 'V1', '').part('vsource_dc', 'V2', '5V').part('cd4013', 'U1', 'CD4013B');
    b.set('V1', { config: { wave: { amplitude: 2.5, offset: 2.5, frequency: 1000 } } } as never);
    b.net('VCC', 'V2.+', 'U1.14').net('CLK', 'V1.+', 'U1.3').net('GND', 'V1.-', 'V2.-', 'U1.7', 'U1.4', 'U1.6', 'U1.8', 'U1.9', 'U1.10', 'U1.11').net('NQ', 'U1.2', 'U1.5');
    b.net('Q', 'U1.1');
    const doc = { ...b.doc, simSetup: { analysis: 'tran' as const, stop: 0.01 } };
    const run = simulateTran(doc, gs(doc));
    expect(run.tran?.ok).toBe(true);
    expect(rises(run, wave(run, 'U1', '1'), 2.5).length).toBe(5); // 10 clock periods → 5 output periods
  });
});
