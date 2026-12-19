// Dedicated ICs (V2, src/library/ics): one device definition, three representations (schematic
// symbol / units, functional block, DIP-8 package) that share pins and the simulation model.
// LM358, MCP6002, TL072 (dual op-amps), LM311 (open-collector comparator), NE555 (timer).
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import type { Point, SchematicDoc, SymbolDef } from '../types';
import { BUILTIN_BY_ID, BUILTIN_SYMBOLS } from '../library/builtin/symbols';
import { BREADBOARD_SYMBOLS } from '../library/breadboard';
import { resolveSymbol } from '../library/registry';
import { parseProject, portableSymbol } from '../persistence/serialize';
import { pinWorldPositions } from '../editor/geometry/bounds';
import { addComponent, createComponent, swapSymbol } from '../editor/tools/docOps';
import { DUAL_UNIT_PINS, IC_DEVICES, IC_BY_KEY, icRefOf, icRepresentations, icSymbolIds, type IcDevice } from '../library/ics/devices';
import { simBindingOf } from './models/compile';
import { physicalModel } from './models/physical';
import { simulateDc } from './analyze';
import { probeTrace, simulateTran } from './transient';
import { extractNetlist } from './netlist/extract';
import { compareWithReference } from './verify/compare';
import { simulateAndCompare } from './verify/simCompare';
import { circuit, id } from './testkit';

const fs: { readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');
const getSymOf = (doc: SchematicDoc) => ((sid: string) => doc.symbols[sid] ?? resolveSymbol(sid)) as (sid: string) => SymbolDef;
const run = (doc: SchematicDoc) => simulateDc(doc, getSymOf(doc));
const netV = (res: ReturnType<typeof run>, net: string) => {
  const n = res.nl.nets.find((x) => x.key === net);
  if (!n) throw new Error(`no net ${net}`);
  return res.netV[n.index];
};
const volts = (doc: SchematicDoc, net: string) => netV(run(doc), net);
const errors = (doc: SchematicDoc) => {
  const res = run(doc);
  return [...res.diagnostics, ...res.nl.diagnostics].filter((d) => d.severity === 'error').map((d) => d.message);
};
const diag = (doc: SchematicDoc, code: string) => run(doc).diagnostics.filter((d) => d.code === code);
const load = (file: string): SchematicDoc => parseProject(fs.readFileSync(`examples/v2/${file}.schematic.json`, 'utf8')).doc;
const DUALS = IC_DEVICES.filter((d) => d.family === 'dual-opamp');

describe('one device definition, three representations', () => {
  it('every device has its schematic symbol, block and DIP-8 package, all resolvable with the same pin ids', () => {
    for (const d of IC_DEVICES) {
      const reps = icRepresentations(d);
      expect(reps.map((r) => r.rep)).toEqual(d.family === 'dual-opamp' ? ['unit', 'block', 'package'] : d.family === 'comparator' ? ['symbol', 'block', 'package'] : ['block', 'package']);
      for (const r of reps) {
        const sym = BUILTIN_BY_ID[r.id];
        expect(sym, r.id).toBeTruthy();
        expect(icRefOf(r.id)?.device.key).toBe(d.key);
        const ids = sym.pins.map((p) => p.id).sort();
        if (r.rep === 'unit') expect(ids).toEqual([DUAL_UNIT_PINS.A.inp, DUAL_UNIT_PINS.A.inn, DUAL_UNIT_PINS.A.out, d.vp, d.vn].sort());
        else expect(ids).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
        // Names come from the one datasheet pin map.
        // (The 555's block is the existing NE555 symbol: its short names, as before.)
        for (const p of sym.pins) expect(p.name, `${r.id} pin ${p.id}`).toBe(d.family === 'timer' && r.rep === 'block' ? d.blockNames[p.id] : d.pins[p.id]);
        // Schematic pins on the 10-unit grid (the package keeps the DIP pitch, also on the grid).
        for (const p of sym.pins) expect([p.x % 10, p.y % 10].map(Math.abs)).toEqual([0, 0]);
      }
    }
  });

  it('amplifier B units resolve but are not listed; symbols and blocks are in the Standard Library, packages in the Breadboard Library', () => {
    for (const d of DUALS) {
      const ids = icSymbolIds(d);
      expect(BUILTIN_SYMBOLS.some((s) => s.id === ids.units!.A)).toBe(true);
      expect(BUILTIN_SYMBOLS.some((s) => s.id === ids.units!.B)).toBe(false);
      expect(BUILTIN_BY_ID[ids.units!.B]).toBeTruthy();
    }
    for (const d of IC_DEVICES) {
      expect(BUILTIN_SYMBOLS.some((s) => s.id === icSymbolIds(d).block)).toBe(true);
      expect(BREADBOARD_SYMBOLS.some((s) => s.id === icSymbolIds(d).package)).toBe(true);
    }
  });

  it('every representation binds the same model, fixed to the device (part number), also as an embedded copy', () => {
    for (const d of IC_DEVICES) {
      for (const r of icRepresentations(d)) {
        const sym = BUILTIN_BY_ID[r.id];
        const b = simBindingOf(sym, { value: d.part } as never)!;
        // The NE555 symbol keeps its value-based binding (NE555 / LM555 / SA555 / NA555, as before).
        const fixed = !(d.family === 'timer' && r.rep === 'block');
        expect(b.part, r.id).toBe(fixed ? d.part : undefined);
        if (r.rep === 'unit') expect(b.model).toBe('opamp');
        else expect(b).toEqual(fixed ? { ...d.binding, part: d.part } : d.binding);
        if (r.rep !== 'package') expect(simBindingOf(portableSymbol(sym))?.model).toBe(b.model);
      }
    }
  });

  it('the package keeps the Generic DIP-8 footprint (seats the same way), with the part number printed', () => {
    for (const d of IC_DEVICES) {
      const pkg = BUILTIN_BY_ID[icSymbolIds(d).package];
      expect(pkg.pins.map((p) => [p.id, p.x, p.y])).toEqual(BUILTIN_BY_ID['bb-dip-8'].pins.map((p) => [p.id, p.x, p.y]));
      expect(pkg.defaultValue).toBe(d.part);
      expect(pkg.physical?.label).toBeTruthy();
      expect(physicalModel(pkg, { value: d.part } as never)?.binding).toEqual({ ...d.binding, part: d.part });
    }
  });

  it('the schematic labels sit clear of the supply pins and their numbers (no overlap)', () => {
    for (const d of DUALS) {
      const s = BUILTIN_BY_ID[icSymbolIds(d).units!.A];
      // Labels start right of x = 20 (pin-number texts end at x ≈ 12; the triangle tip is at y = 0).
      expect(s.refPos.x).toBeGreaterThan(Math.abs(s.refPos.y));
      expect(s.valuePos.x).toBeGreaterThan(Math.abs(s.valuePos.y));
      expect(s.refPos.x).toBeGreaterThanOrEqual(20);
    }
  });
});

type Rep = 'units' | 'block' | 'package' | 'dip';

/** Both amplifiers of one dual op-amp: A non-inverting gain 2 on IN1, B follows IN2. */
function dual(d: IcDevice, rep: Rep, vp: string, vn: string | null, in1: string, in2: string) {
  const ids = icSymbolIds(d);
  const b = circuit().part('vsource_dc', 'VP', vp).part('vsource_dc', 'V1', in1).part('vsource_dc', 'V2', in2);
  if (vn) b.part('vsource_dc', 'VN', vn);
  b.part('resistor_us', 'RF', '10k').part('resistor_us', 'RG', '10k').part('resistor_us', 'RL1', '10k').part('resistor_us', 'RL2', '10k');
  let A = 'U1';
  let B = 'U1';
  if (rep === 'units') {
    b.part(ids.units!.A, 'U1', d.part).part(ids.units!.B, 'U1B', d.part);
    B = 'U1B';
  } else b.part(rep === 'block' ? ids.block : rep === 'package' ? ids.package : 'bb-dip-8', 'U1', d.part);
  const sup = (pin: string) => (rep === 'units' ? [`${A}.${pin}`, `${B}.${pin}`] : [`${A}.${pin}`]);
  b.net('VCC', 'VP.+', ...sup(d.vp));
  if (vn) b.net('VEE', 'VN.-', ...sup(d.vn)).net('GND', 'VP.-', 'VN.+', 'V1.-', 'V2.-', 'RG.2', 'RL1.2', 'RL2.2');
  else b.net('GND', 'VP.-', 'V1.-', 'V2.-', 'RG.2', 'RL1.2', 'RL2.2', ...sup(d.vn));
  b.net('IN1', 'V1.+', `${A}.3`).net('FB1', `${A}.2`, 'RF.2', 'RG.1').net('OUT1', `${A}.1`, 'RF.1', 'RL1.1');
  b.net('IN2', 'V2.+', `${B}.5`).net('OUT2', `${B}.7`, `${B}.6`, 'RL2.1');
  return b.doc;
}

describe('dual op-amps: the same results in every representation', () => {
  const cases: [string, string, string | null, string, string, number, number][] = [
    ['lm358', '9V', null, '2V', '3V', 4, 3],
    ['mcp6002', '3.3V', null, '1.2V', '1.65V', 2.4, 1.65],
    ['tl072', '12V', '12V', '2V', '-3V', 4, -3],
  ];
  for (const [key, vp, vn, in1, in2, o1, o2] of cases) {
    it(`${key}: units, block, package and a Generic DIP-8 give identical voltages`, () => {
      const d = IC_BY_KEY[key];
      const out: number[][] = [];
      for (const rep of ['units', 'block', 'package', 'dip'] as const) {
        const doc = dual(d, rep, vp, vn, in1, in2);
        expect(errors(doc), rep).toEqual([]);
        const res = run(doc);
        out.push([netV(res, 'OUT1'), netV(res, 'OUT2'), Math.abs(res.parts.get(id('VP'))!.i!)]);
      }
      expect(out[0][0]).toBeCloseTo(o1, 3);
      expect(out[0][1]).toBeCloseTo(o2, 3);
      for (const row of out.slice(1)) for (let k = 0; k < 3; k++) expect(row[k]).toBeCloseTo(out[0][k], 9);
    });
  }

  it('the value text does not change a dedicated symbol\'s model: a mismatch is a warning, simulated as the device', () => {
    const d = IC_BY_KEY.mcp6002;
    const doc = dual(d, 'block', '3.3V', null, '1.2V', '1.65V');
    const other = { ...doc, components: doc.components.map((c) => (c.ref === 'U1' ? { ...c, value: 'TL072' } : c)) };
    const w = diag(other, 'sim-ic-value');
    expect(w.length).toBe(1);
    expect(w[0].severity).toBe('warning');
    expect(w[0].message).toMatch(/MCP6002 symbol but its value says “TL072”: simulated as MCP6002/);
    expect(volts(other, 'OUT1')).toBeCloseTo(volts(doc, 'OUT1'), 9);
    // The NE555 family shares one model: LM555 on the NE555 package is no mismatch.
    const t = circuit().part('vsource_dc', 'V1', '9V').part('bb-ne555', 'U1', 'LM555').net('VCC', 'V1.+', 'U1.8', 'U1.4').net('GND', 'V1.-', 'U1.1', 'U1.2', 'U1.6').doc;
    expect(diag(t, 'sim-ic-value')).toEqual([]);
  });

  it('exchanging representations keeps the pins (and so the wires): unit A → block → package', () => {
    const doc = dual(IC_BY_KEY.lm358, 'block', '9V', null, '2V', '3V');
    const u1 = doc.components.find((c) => c.ref === 'U1')!;
    const gs = getSymOf(doc);
    const toPkg = swapSymbol(doc, [u1.id], gs('bb-lm358'), gs);
    expect(toPkg.components.find((c) => c.id === u1.id)!.symbolId).toBe('bb-lm358');
    const back = swapSymbol(toPkg, [u1.id], gs('lm358_block'), gs);
    expect(volts(back, 'OUT1')).toBeCloseTo(4, 3);
  });
});

describe('MCP6002: low voltage, rail-to-rail, supply-dependent output current', () => {
  const follower = (vdd: string, vin: string, rl: string) =>
    circuit().part('vsource_dc', 'VS', vdd).part('vsource_dc', 'VI', vin).part('resistor_us', 'RL', rl).part('bb-mcp6002', 'U1', 'MCP6002')
      .net('VDD', 'VS.+', 'U1.8').net('GND', 'VS.-', 'VI.-', 'U1.4', 'RL.2').net('IN', 'VI.+', 'U1.3').net('OUT', 'U1.1', 'U1.2', 'RL.1').doc;

  it('works at 1.8 V and swings within 25 mV of the rails (10 kΩ load)', () => {
    expect(errors(follower('1.8V', '0.9V', '10k'))).toEqual([]);
    expect(volts(follower('1.8V', '0.9V', '10k'), 'OUT')).toBeCloseTo(0.9, 3);
    expect(volts(follower('3.3V', '3.3V', '10k'), 'OUT')).toBeGreaterThan(3.3 - 0.03);
    expect(volts(follower('3.3V', '0V', '10k'), 'OUT')).toBeLessThan(0.03);
    expect(run(follower('3.3V', '3.3V', '10k')).parts.get(id('U1'))!.state2).toMatch(/A: output at \+ limit/);
  });

  it('accepts inputs up to 0.3 V beyond the rails (rail-to-rail input); further out it warns', () => {
    expect(diag(follower('3.3V', '3.5V', '100k'), 'sim-rating').filter((x) => /common-mode/.test(x.message))).toEqual([]);
    const w = diag(follower('3.3V', '3.8V', '100k'), 'sim-rating').filter((x) => /common-mode/.test(x.message));
    expect(w.length).toBe(1);
    expect(w[0].message).toMatch(/V− − 300 mV … V\+ \+ 300 mV/);
    expect(w[0].hint).toMatch(/within the supply rails/);
  });

  it('short-circuit current: about 6 mA at 1.8 V, 23 mA at 5.5 V (datasheet), linear between', () => {
    const at18 = run(follower('1.8V', '1.5V', '50'));
    expect(netV(at18, 'OUT') / 50).toBeCloseTo(6e-3, 4);
    expect(at18.parts.get(id('U1'))!.state2).toMatch(/A: output current limit/);
    expect(at18.diagnostics.some((x) => x.code === 'sim-rating' && /current limit \(6\.0+ mA\)/.test(x.message))).toBe(true);
    const at55 = run(follower('5.5V', '3V', '50'));
    expect(netV(at55, 'OUT') / 50).toBeCloseTo(23e-3, 4);
  });

  it('above 6 V it warns (VDD 1.8 … 6.0 V); below 1.8 V too', () => {
    expect(diag(follower('7V', '1V', '10k'), 'sim-rating').some((x) => /6\.0+ V maximum/.test(x.message))).toBe(true);
    expect(diag(follower('1.5V', '0.5V', '10k'), 'sim-rating').some((x) => /below its 1\.80+ V minimum/.test(x.message))).toBe(true);
  });
});

describe('TL072 (TL07xC, TI SLOS080W): JFET inputs, not rail-to-rail', () => {
  const follower = (vp: string, vn: string | null, vin: string) => {
    const b = circuit().part('vsource_dc', 'VP', vp).part('vsource_dc', 'VI', vin).part('resistor_us', 'RL', '10k').part('bb-tl072', 'U1', 'TL072');
    if (vn) b.part('vsource_dc', 'VN', vn).net('VEE', 'VN.-', 'U1.4').net('GND', 'VP.-', 'VN.+', 'VI.-', 'RL.2');
    else b.net('GND', 'VP.-', 'VI.-', 'RL.2', 'U1.4');
    return b.net('VCC', 'VP.+', 'U1.8').net('IN', 'VI.+', 'U1.3').net('OUT', 'U1.1', 'U1.2', 'RL.1').doc;
  };

  it('dual supply ±12 V: a follower of −5 V and +5 V without warnings', () => {
    for (const v of ['-5V', '5V']) {
      const doc = follower('12V', '12V', v);
      expect(errors(doc)).toEqual([]);
      expect(volts(doc, 'OUT')).toBeCloseTo(parseFloat(v), 3);
      expect(diag(doc, 'sim-rating')).toEqual([]);
    }
  });

  it('output stays 1.5 V from each rail (±10.5 V at ±12 V)', () => {
    // Open loop (no feedback), inputs inside the common-mode range: the output goes to its limit.
    const open = (vin: string) =>
      circuit().part('vsource_dc', 'VP', '12V').part('vsource_dc', 'VN', '12V').part('vsource_dc', 'VI', vin).part('resistor_us', 'RL', '10k').part('bb-tl072', 'U1', 'TL072')
        .net('VCC', 'VP.+', 'U1.8').net('VEE', 'VN.-', 'U1.4').net('GND', 'VP.-', 'VN.+', 'VI.-', 'RL.2', 'U1.2').net('IN', 'VI.+', 'U1.3').net('OUT', 'U1.1', 'RL.1').doc;
    expect(volts(open('1V'), 'OUT')).toBeCloseTo(10.5, 1);
    expect(volts(open('-1V'), 'OUT')).toBeCloseTo(-10.5, 1);
    // A follower cannot follow below V− + 3 V: the input stage stops there (input limited).
    expect(volts(follower('12V', '12V', '-11V'), 'OUT')).toBeGreaterThan(-9.1);
  });

  it('single supply: an input within 3 V of V− (here 1 V on 9 V) is outside its common-mode range', () => {
    const w = diag(follower('9V', null, '1V'), 'sim-rating').filter((x) => /common-mode/.test(x.message));
    expect(w.length).toBe(2); // + input at 1 V and − input (= output) near it
    expect(w[0].message).toMatch(/V− \+ 3 V … V\+/);
    expect(w[0].hint).toMatch(/must stay above V−/);
    // Biased at half the supply it works on a single supply.
    expect(diag(follower('9V', null, '4.5V'), 'sim-rating')).toEqual([]);
  });

  it('supply range 4.5 … 40 V', () => {
    expect(diag(follower('22V', '22V', '0V'), 'sim-rating').some((x) => /40\.0+ V maximum/.test(x.message))).toBe(true);
    expect(diag(follower('4V', null, '2V'), 'sim-rating').some((x) => /4\.50+ V minimum/.test(x.message))).toBe(true);
  });
});

/** LM311: IN+ = VA, IN− = VB, pull-up RL from VCC to pin 7, emitter (1) to GND. */
function lm311(rep: 'symbol' | 'block' | 'package' | 'dip', opts: { vcc?: string; va?: string; vb?: string; rl?: string | null; vee?: string } = {}) {
  const { vcc = '5V', va = '2V', vb = '1V', rl = '1k', vee } = opts;
  const sid = rep === 'symbol' ? 'lm311' : rep === 'block' ? 'lm311_block' : rep === 'package' ? 'bb-lm311' : 'bb-dip-8';
  const b = circuit().part('vsource_dc', 'V1', vcc).part('vsource_dc', 'VA', va).part('vsource_dc', 'VB', vb).part(sid, 'U1', 'LM311');
  if (rl) b.part('resistor_us', 'RL', rl).net('VCC', 'V1.+', 'U1.8', 'RL.1').net('OUT', 'RL.2', 'U1.7');
  else b.net('VCC', 'V1.+', 'U1.8');
  if (vee) b.part('vsource_dc', 'V2', vee).net('VEE', 'V2.-', 'U1.4').net('GND', 'V1.-', 'V2.+', 'VA.-', 'VB.-', 'U1.1');
  else b.net('GND', 'V1.-', 'VA.-', 'VB.-', 'U1.4', 'U1.1');
  return b.net('A', 'VA.+', 'U1.2').net('B', 'VB.+', 'U1.3').doc;
}

describe('LM311 comparator: open-collector output with a separate emitter (TI SLCS007K)', () => {
  it('IN+ above IN−: output transistor off, the pull-up sets the high level', () => {
    const doc = lm311('symbol');
    expect(errors(doc)).toEqual([]);
    const res = run(doc);
    expect(netV(res, 'OUT')).toBeCloseTo(5, 3);
    expect(res.parts.get(id('U1'))!.state2).toBe('output off (open collector)');
    // Supply current with the output off: ICC 4.1 mA (datasheet, output high).
    expect(Math.abs(res.parts.get(id('V1'))!.i!)).toBeCloseTo(4.1e-3, 5);
  });

  it('IN+ below IN−: the transistor sinks the pull-up current; VOL as in the datasheet', () => {
    const res = run(lm311('symbol', { va: '1V', vb: '2V' }));
    expect(netV(res, 'OUT')).toBeLessThan(0.2);
    expect(res.parts.get(id('U1'))!.state2).toMatch(/^output on \(sinking 4\.8\d mA\)$/);
    // VOL 0.23 V typ at 8 mA (VCC 4.5 V) and 0.75 V typ at 50 mA: the model within 10 %.
    const vol = (vcc: string, rl: string) => volts(lm311('symbol', { vcc, rl, va: '1V', vb: '2V' }), 'OUT');
    expect(vol('4.5V', '540')).toBeGreaterThan(0.23 * 0.9);
    expect(vol('4.5V', '540')).toBeLessThan(0.23 * 1.1);
    expect(vol('15V', '290')).toBeGreaterThan(0.75 * 0.95);
    expect(vol('15V', '290')).toBeLessThan(0.75 * 1.1);
  });

  it('collector and emitter are separate pins: with the emitter on V− (±12 V) the output swings to −12 V', () => {
    const b = circuit().part('vsource_dc', 'V1', '12V').part('vsource_dc', 'V2', '12V').part('vsource_dc', 'VA', '1V').part('vsource_dc', 'VB', '2V')
      .part('resistor_us', 'RL', '10k').part('lm311', 'U1', 'LM311')
      .net('VCC', 'V1.+', 'U1.8', 'RL.1').net('VEE', 'V2.-', 'U1.4', 'U1.1').net('GND', 'V1.-', 'V2.+', 'VA.-', 'VB.-')
      .net('A', 'VA.+', 'U1.2').net('B', 'VB.+', 'U1.3').net('OUT', 'RL.2', 'U1.7');
    expect(errors(b.doc)).toEqual([]);
    expect(volts(b.doc, 'OUT')).toBeLessThan(-11.8);
  });

  it('all four representations give identical results', () => {
    for (const [va, vb] of [['2V', '1V'], ['1V', '2V']]) {
      const ref = run(lm311('symbol', { va, vb }));
      for (const rep of ['block', 'package', 'dip'] as const) {
        const r = run(lm311(rep, { va, vb }));
        expect(netV(r, 'OUT')).toBeCloseTo(netV(ref, 'OUT'), 9);
      }
    }
  });

  it('no pull-up: a warning (the high level is undefined); balance / strobe connected: a warning', () => {
    const open = diag(lm311('symbol', { rl: null }), 'sim-comparator-pullup');
    expect(open.length).toBe(1);
    expect(open[0].message).toMatch(/open-collector output \(pin 7\) has no pull-up/);
    expect(diag(lm311('symbol'), 'sim-comparator-pullup')).toEqual([]);
    const b = circuit().part('vsource_dc', 'V1', '5V').part('vsource_dc', 'VA', '2V').part('vsource_dc', 'VB', '1V').part('resistor_us', 'RL', '1k').part('lm311_block', 'U1', 'LM311')
      .net('VCC', 'V1.+', 'U1.8', 'RL.1', 'U1.6').net('OUT', 'RL.2', 'U1.7').net('GND', 'V1.-', 'VA.-', 'VB.-', 'U1.4', 'U1.1').net('A', 'VA.+', 'U1.2').net('B', 'VB.+', 'U1.3');
    const w = diag(b.doc, 'sim-comparator-pins');
    expect(w.length).toBe(1);
    expect(w[0].message).toMatch(/pin 6 \(balance \/ strobe\) is connected, but balance and strobe are not simulated/);
  });

  it('missing emitter connection is an error; ratings: sink current above 50 mA warns', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('vsource_dc', 'VA', '2V').part('vsource_dc', 'VB', '1V').part('resistor_us', 'RL', '1k').part('lm311', 'U1', 'LM311')
      .net('VCC', 'V1.+', 'U1.8', 'RL.1').net('OUT', 'RL.2', 'U1.7').net('GND', 'V1.-', 'VA.-', 'VB.-', 'U1.4').net('A', 'VA.+', 'U1.2').net('B', 'VB.+', 'U1.3');
    expect(errors(b.doc).join(' ')).toMatch(/emitter output \(pin 1\) is not connected/);
    const heavy = diag(lm311('symbol', { vcc: '12V', rl: '100', va: '1V', vb: '2V' }), 'sim-rating');
    expect(heavy.some((x) => /sinks .* more than the 50\.0+ mA/.test(x.message))).toBe(true);
  });

  it('transient: a 1 kHz sine against 2.5 V switches the output once per half period, edges well under 5 µs', () => {
    const b = circuit().part('vsource_dc', 'V1', '5V').part('vsource_sine', 'VS', '', { config: { wave: { amplitude: 1, offset: 2.5, frequency: 1000 } } })
      .part('vsource_dc', 'VB', '2.5V').part('resistor_us', 'RL', '1k').part('lm311', 'U1', 'LM311')
      .net('VCC', 'V1.+', 'U1.8', 'RL.1').net('A', 'VS.+', 'U1.2').net('B', 'VB.+', 'U1.3').net('OUT', 'RL.2', 'U1.7').net('GND', 'V1.-', 'VS.-', 'VB.-', 'U1.4', 'U1.1');
    const doc = { ...b.doc, simSetup: { analysis: 'tran' as const, stop: 3e-3 }, probes: [{ id: 'p1', kind: 'voltage' as const, component: id('U1'), pin: '7', label: 'OUT' }] };
    const res = simulateTran(doc, getSymOf(doc));
    expect(res.ok).toBe(true);
    const tr = { t: res.tran!.t, y: probeTrace(res, doc.probes[0])!.y };
    // High (off) while the sine is above 2.5 V: 0 … 0.5 ms, 1 … 1.5 ms …; low in between.
    const at = (t: number) => tr.y[tr.t.findIndex((x) => x >= t)];
    expect(at(0.25e-3)).toBeGreaterThan(4.9);
    expect(at(0.75e-3)).toBeLessThan(0.2);
    expect(at(1.25e-3)).toBeGreaterThan(4.9);
    expect(at(2.75e-3)).toBeLessThan(0.2);
    // Edge time from 10 % to 90 % of the swing.
    const k = tr.t.findIndex((x) => x > 0.45e-3);
    const t10 = tr.t[tr.y.findIndex((y, i) => i > k && y < 4.5)];
    const t90 = tr.t[tr.y.findIndex((y, i) => i > k && y < 0.5)];
    expect(t90 - t10).toBeLessThan(5e-6);
  });
});

describe('NE555: the dedicated DIP-8 package (Breadboard Library)', () => {
  const astable = (symbolId: string) => {
    const b = circuit().part('vsource_dc', 'V1', '9V').part(symbolId, 'U1', 'NE555').part('resistor_us', 'R1', '1k').part('resistor_us', 'R2', '10k').part('capacitor', 'C1', '100n');
    b.net('VCC', 'V1.+', 'U1.8', 'U1.4', 'R1.1').net('DIS', 'U1.7', 'R1.2', 'R2.1').net('TH', 'U1.6', 'U1.2', 'R2.2', 'C1.1').net('GND', 'V1.-', 'U1.1', 'C1.2');
    return { ...b.doc, simSetup: { analysis: 'tran' as const, stop: 10e-3 }, probes: [{ id: 'p', kind: 'voltage' as const, component: id('U1'), pin: '3', label: 'OUT' }] };
  };
  const rising = (doc: SchematicDoc) => {
    const res = simulateTran(doc, getSymOf(doc));
    expect(res.ok).toBe(true);
    const tr = { t: res.tran!.t, y: probeTrace(res, doc.probes![0])!.y };
    const ts: number[] = [];
    for (let i = 1; i < tr.y.length; i++) if (tr.y[i - 1] < 4.5 && tr.y[i] >= 4.5) ts.push(tr.t[i]);
    return ts;
  };

  it('bb-ne555 oscillates exactly like the NE555 symbol and a Generic DIP-8 valued NE555', () => {
    const a = rising(astable('ne555'));
    const b = rising(astable('bb-ne555'));
    const c = rising(astable('bb-dip-8'));
    expect(a.length).toBeGreaterThan(5);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
    // f = 1.44 / ((R1 + 2 R2) C) = 685.7 Hz (datasheet formula), within 10 %.
    const period = (a[a.length - 1] - a[1]) / (a.length - 2);
    expect(1 / period).toBeGreaterThan(685.7 * 0.9);
    expect(1 / period).toBeLessThan(685.7 * 1.1);
  });

  it('is found by searching "555" next to the schematic symbol', () => {
    expect(BREADBOARD_SYMBOLS.find((s) => s.id === 'bb-ne555')!.keywords).toContain('555');
  });
});

describe('Compare: ICs match as units, blocks or packages', () => {
  const side = (doc: SchematicDoc) => ({ doc, getSym: getSymOf(doc), nl: extractNetlist(doc, getSymOf(doc)) });
  const problems = (doc: SchematicDoc, cur: SchematicDoc) => compareWithReference(side(doc), side(cur)).findings.filter((f) => f.severity !== 'info');

  /** The example-39 schematic with its two LM358 units replaced by one functional block (labels join the pins). */
  const asBlock = (doc: SchematicDoc): SchematicDoc => {
    const gs = getSymOf(doc);
    let out: SchematicDoc = { ...doc };
    const texts = [...doc.texts];
    for (const u of doc.components.filter((c) => c.symbolId === 'lm358_a' || c.symbolId === 'lm358_b')) {
      const sym = gs(u.symbolId);
      pinWorldPositions(u, sym).forEach((p: Point, i) => texts.push({ id: `L${u.id}${i}`, kind: 'label', x: p.x, y: p.y, text: `P${sym.pins[i].id}`, size: 10, rotation: 0 }));
    }
    out = { ...out, texts, components: out.components.filter((c) => c.symbolId !== 'lm358_a' && c.symbolId !== 'lm358_b') };
    const block = gs('lm358_block');
    const c = { ...createComponent(out, block, { x: 2000, y: 2000 }), ref: 'U1', value: 'LM358', id: 'blk' };
    out = addComponent(out, c, block);
    pinWorldPositions(c, block).forEach((p: Point, i) => out.texts.push({ id: `B${i}`, kind: 'label', x: p.x, y: p.y, text: `P${block.pins[i].id}`, size: 10, rotation: 0 }));
    return out;
  };

  it('a functional block in the schematic matches the DIP-8 package on the breadboard (connectivity and simulation)', () => {
    const sch = side(asBlock(load('39-lm358-voltage-follower-schematic')));
    const bb = side(load('39-lm358-voltage-follower-breadboard'));
    const cmp = compareWithReference(sch, bb);
    expect(cmp.findings.filter((f) => f.severity !== 'info').map((f) => f.message)).toEqual([]);
    expect(cmp.pairs.filter((p) => p.aRef.startsWith('U1')).map((p) => [p.aRef, p.bUnit]).sort()).toEqual([['U1A', 'A'], ['U1B', 'B']]);
    const sim = simulateAndCompare(cmp, { ...sch, ids: cmp.referenceIds }, { ...bb, ids: cmp.targetIds }, 'dc');
    expect(sim.status).toBe('match');
  });

  it('units against a block (both schematics) match; a comparator with swapped inputs is named', () => {
    const d = IC_BY_KEY.lm358;
    expect(problems(dual(d, 'units', '9V', null, '2V', '3V'), dual(d, 'block', '9V', null, '2V', '3V'))).toEqual([]);
    const ok = problems(lm311('symbol'), lm311('block'));
    expect(ok).toEqual([]);
    const swapped = problems(lm311('symbol'), lm311('block', { va: '1V', vb: '2V' }));
    // Same parts, inputs driven by the other source: the comparison sees VA / VB exchanged on 2 / 3.
    expect(swapped.length).toBeGreaterThan(0);
  });
});
