// LM358 dual op-amp (V2): schematic units A / B, the physical DIP-8 package, both amplifiers
// simulated at the same time (DC and transient), single and dual supply, the LM358's limits
// (output swing, input common-mode range, supply dependence; not rail-to-rail) and the M7
// comparison of units A / B against one package.
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import type { Point, SchematicDoc, SymbolDef } from '../types';
import { pinWorldPositions } from '../editor/geometry/bounds';
import { BUILTIN_BY_ID, BUILTIN_SYMBOLS } from '../library/builtin/symbols';
import { resolveSymbol } from '../library/registry';
import { portableSymbol, parseProject } from '../persistence/serialize';
import { simBindingOf } from './models/compile';
import { DUAL_OPAMP_BINDING, physicalModel } from './models/physical';
import { simulateDc } from './analyze';
import { probeTrace, simulateTran } from './transient';
import { valueAt } from './ui/plot';
import { extractNetlist } from './netlist/extract';
import { compareWithReference, type Comparison } from './verify/compare';
import { simulateAndCompare } from './verify/simCompare';
import { circuit, id } from './testkit';

const fs: { readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');
const getSymOf = (doc: SchematicDoc) => ((sid: string) => doc.symbols[sid] ?? resolveSymbol(sid)) as (sid: string) => SymbolDef;
const run = (doc: SchematicDoc) => simulateDc(doc, getSymOf(doc));
const volts = (doc: SchematicDoc, net: string) => {
  const res = run(doc);
  const n = res.nl.nets.find((x) => x.key === net);
  if (!n) throw new Error(`no net ${net}`);
  return res.netV[n.index];
};
const errors = (doc: SchematicDoc) => {
  const res = run(doc);
  return [...res.diagnostics, ...res.nl.diagnostics].filter((d) => d.severity === 'error').map((d) => d.message);
};
const codes = (doc: SchematicDoc, severity: string) => run(doc).diagnostics.filter((d) => d.severity === severity).map((d) => d.code);
const load = (file: string): SchematicDoc => parseProject(fs.readFileSync(`examples/v2/${file}.schematic.json`, 'utf8')).doc;

describe('LM358 symbols and pinout (TI datasheet, D / P package)', () => {
  it('amplifier A is listed; amplifier B is a unit variant reached through Properties', () => {
    expect(BUILTIN_SYMBOLS.some((s) => s.id === 'lm358_a')).toBe(true);
    expect(BUILTIN_SYMBOLS.some((s) => s.id === 'lm358_b')).toBe(false);
    expect(BUILTIN_BY_ID.lm358_b).toBeTruthy();
    expect(BUILTIN_BY_ID['bb-lm358']).toBeTruthy();
  });

  it('each unit binds one op-amp to its own pins and the shared supply pins 8 / 4', () => {
    // `part`: a dedicated IC symbol is its device (the model does not follow the value text).
    expect(simBindingOf(BUILTIN_BY_ID.lm358_a)).toEqual({ model: 'opamp', pins: { inp: '3', inn: '2', out: '1', vp: '8', vn: '4' }, part: 'LM358' });
    expect(simBindingOf(BUILTIN_BY_ID.lm358_b)).toEqual({ model: 'opamp', pins: { inp: '5', inn: '6', out: '7', vp: '8', vn: '4' }, part: 'LM358' });
    // An embedded copy (files strip `sim`) still binds through the built-in definition.
    expect(simBindingOf(portableSymbol(BUILTIN_BY_ID.lm358_b))?.model).toBe('opamp');
  });

  it('the DIP-8 package: 1 1OUT, 2 1IN−, 3 1IN+, 4 GND, 5 2IN+, 6 2IN−, 7 2OUT, 8 VCC', () => {
    expect(DUAL_OPAMP_BINDING).toEqual({ model: 'opamp2', pins: { outA: '1', innA: '2', inpA: '3', vn: '4', inpB: '5', innB: '6', outB: '7', vp: '8' } });
    const bb = BUILTIN_BY_ID['bb-lm358'];
    expect(bb.pins.map((p) => p.id)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
    expect(physicalModel(bb, { value: 'LM358' } as never)?.binding).toEqual({ ...DUAL_OPAMP_BINDING, part: 'LM358' });
    // Same footprint as the Generic DIP-8: seats the same way.
    expect(bb.pins.map((p) => [p.x, p.y])).toEqual(BUILTIN_BY_ID['bb-dip-8'].pins.map((p) => [p.x, p.y]));
  });
});

/** Both amplifiers of one package: A follows IN1, B is non-inverting with gain 2 on IN2. */
function dual(part: 'units' | 'bb-lm358' | 'bb-dip-8', vcc = '9V', in1 = '3V', in2 = '2V') {
  const b = circuit().part('vsource_dc', 'VS', vcc).part('vsource_dc', 'V1', in1).part('vsource_dc', 'V2', in2);
  b.part('resistor_us', 'RL1', '1k').part('resistor_us', 'RF', '10k').part('resistor_us', 'RG', '10k').part('resistor_us', 'RL2', '2k');
  if (part === 'units') {
    b.part('lm358_a', 'U1A', 'LM358').part('lm358_b', 'U1B', 'LM358');
    b.net('VCC', 'VS.+', 'U1A.8', 'U1B.8').net('GND', 'VS.-', 'V1.-', 'V2.-', 'U1A.4', 'U1B.4', 'RL1.2', 'RG.2', 'RL2.2');
    b.net('IN1', 'V1.+', 'U1A.3').net('OUT1', 'U1A.1', 'U1A.2', 'RL1.1');
    b.net('IN2', 'V2.+', 'U1B.5').net('FB2', 'U1B.6', 'RF.2', 'RG.1').net('OUT2', 'U1B.7', 'RF.1', 'RL2.1');
  } else {
    b.part(part, 'U1', 'LM358');
    b.net('VCC', 'VS.+', 'U1.8').net('GND', 'VS.-', 'V1.-', 'V2.-', 'U1.4', 'RL1.2', 'RG.2', 'RL2.2');
    b.net('IN1', 'V1.+', 'U1.3').net('OUT1', 'U1.1', 'U1.2', 'RL1.1');
    b.net('IN2', 'V2.+', 'U1.5').net('FB2', 'U1.6', 'RF.2', 'RG.1').net('OUT2', 'U1.7', 'RF.1', 'RL2.1');
  }
  return b.doc;
}

describe('LM358 DC: both amplifiers at once', () => {
  for (const part of ['units', 'bb-lm358', 'bb-dip-8'] as const) {
    it(`${part}: A follows 3 V, B amplifies 2 V by 2, independently`, () => {
      const doc = dual(part);
      expect(errors(doc)).toEqual([]);
      expect(volts(doc, 'OUT1')).toBeCloseTo(3, 3);
      expect(volts(doc, 'OUT2')).toBeCloseTo(4, 3);
      expect(volts(doc, 'FB2')).toBeCloseTo(2, 3);
    });
  }

  it('the supply current is the same for two units and one package: loads + 2 × 0.35 mA', () => {
    const current = (doc: SchematicDoc) => {
      const res = run(doc);
      return Math.abs(res.parts.get(id('VS'))!.i!);
    };
    const expected = 3 / 1000 + 4 / 2000 + 4 / 20000 + 0.7e-3;
    expect(current(dual('units'))).toBeCloseTo(expected, 6);
    expect(current(dual('bb-lm358'))).toBeCloseTo(expected, 6);
  });

  it('dual supply (±5 V): inverting amplifier on A and a follower of a negative input on B', () => {
    const b = circuit().part('vsource_dc', 'VP', '5V').part('vsource_dc', 'VN', '5V').part('vsource_dc', 'V1', '1V').part('vsource_dc', 'V2', '-1V');
    b.part('resistor_us', 'RIN', '10k').part('resistor_us', 'RF', '20k').part('bb-lm358', 'U1', 'LM358');
    b.net('V+', 'VP.+', 'U1.8').net('V-', 'VN.-', 'U1.4').net('GND', 'VP.-', 'VN.+', 'V1.-', 'V2.-', 'U1.3');
    b.net('IN1', 'V1.+', 'RIN.1').net('SUM', 'RIN.2', 'RF.1', 'U1.2').net('OUT1', 'U1.1', 'RF.2');
    b.net('IN2', 'V2.+', 'U1.5').net('OUT2', 'U1.7', 'U1.6');
    expect(errors(b.doc)).toEqual([]);
    expect(volts(b.doc, 'OUT1')).toBeCloseTo(-2, 3);
    expect(volts(b.doc, 'SUM')).toBeCloseTo(0, 3);
    expect(volts(b.doc, 'OUT2')).toBeCloseTo(-1, 3);
  });

  it('one amplifier unused: information, its quiescent current still flows, no error', () => {
    const b = circuit().part('vsource_dc', 'VS', '9V').part('vsource_dc', 'V1', '3V').part('resistor_us', 'RL1', '1k').part('bb-lm358', 'U1', 'LM358');
    b.net('VCC', 'VS.+', 'U1.8').net('GND', 'VS.-', 'V1.-', 'U1.4', 'RL1.2').net('IN1', 'V1.+', 'U1.3').net('OUT1', 'U1.1', 'U1.2', 'RL1.1');
    const res = run(b.doc);
    expect(errors(b.doc)).toEqual([]);
    expect(res.diagnostics.find((d) => d.code === 'sim-opamp-unit-unused')?.severity).toBe('info');
    expect(Math.abs(res.parts.get(id('VS'))!.i!)).toBeCloseTo(3e-3 + 0.7e-3, 6);
    expect(res.parts.get(id('U1'))!.state2).toMatch(/B: not used/);
  });
});

describe('LM358 limits: not rail-to-rail', () => {
  const follower = (vcc: string, vin: string) => {
    const b = circuit().part('vsource_dc', 'VS', vcc).part('vsource_dc', 'V1', vin).part('resistor_us', 'RL', '10k').part('lm358_a', 'U1A', 'LM358');
    b.net('VCC', 'VS.+', 'U1A.8').net('GND', 'VS.-', 'V1.-', 'U1A.4', 'RL.2').net('IN', 'V1.+', 'U1A.3').net('OUT', 'U1A.1', 'U1A.2', 'RL.1');
    return b.doc;
  };

  it('the output reaches at most V+ − 1.5 V, and that limit follows the supply', () => {
    expect(volts(follower('9V', '7V'), 'OUT')).toBeCloseTo(7, 3);
    expect(volts(follower('9V', '8.5V'), 'OUT')).toBeLessThan(7.51);
    expect(volts(follower('5V', '4.5V'), 'OUT')).toBeLessThan(3.51);
    expect(volts(follower('12V', '4.5V'), 'OUT')).toBeCloseTo(4.5, 3);
  });

  it('the output goes down to about 5 mV above V−, never below it on a single supply', () => {
    const b = circuit().part('vsource_dc', 'VS', '9V').part('vsource_dc', 'V1', '1V').part('resistor_us', 'RIN', '10k').part('resistor_us', 'RF', '47k').part('lm358_a', 'U1A', 'LM358');
    b.net('VCC', 'VS.+', 'U1A.8').net('GND', 'VS.-', 'V1.-', 'U1A.4', 'U1A.3').net('IN', 'V1.+', 'RIN.1').net('SUM', 'RIN.2', 'RF.1', 'U1A.2').net('OUT', 'U1A.1', 'RF.2');
    const v = volts(b.doc, 'OUT');
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThan(0.01);
  });

  it('an input above V+ − 1.5 V is outside the common-mode range: a warning', () => {
    const doc = follower('9V', '8.5V');
    const res = run(doc);
    const w = res.diagnostics.filter((d) => d.severity === 'warning' && /common-mode/.test(d.message));
    expect(w.length).toBe(1);
    expect(w[0].message).toMatch(/U1A/);
    expect(w[0].hint ?? '').toMatch(/not rail-to-rail/);
    // Inside the range: no warning.
    expect(run(follower('9V', '7V')).diagnostics.filter((d) => /common-mode/.test(d.message))).toEqual([]);
  });

  it('a supply above 32 V is reported', () => {
    expect(codes(follower('36V', '3V'), 'warning').length + codes(follower('36V', '3V'), 'error').length).toBeGreaterThan(0);
  });
});

describe('LM358 wiring errors', () => {
  it('a used amplifier without its supply pin: an error naming the pin', () => {
    const b = circuit().part('vsource_dc', 'VS', '9V').part('vsource_dc', 'V1', '3V').part('resistor_us', 'RL1', '1k').part('bb-lm358', 'U1', 'LM358');
    b.net('GND', 'VS.-', 'V1.-', 'U1.4', 'RL1.2').net('IN1', 'V1.+', 'U1.3').net('OUT1', 'U1.1', 'U1.2', 'RL1.1');
    const e = errors(b.doc).join('\n');
    expect(e).toMatch(/U1/);
    expect(e).toMatch(/V\+|supply/);
  });

  it('a used amplifier with an open input: an error naming the amplifier', () => {
    const b = circuit().part('vsource_dc', 'VS', '9V').part('resistor_us', 'RL1', '1k').part('bb-lm358', 'U1', 'LM358');
    b.net('VCC', 'VS.+', 'U1.8').net('GND', 'VS.-', 'U1.4', 'RL1.2').net('OUT2', 'U1.7', 'U1.6', 'RL1.1');
    expect(errors(b.doc).join('\n')).toMatch(/amplifier B/);
  });
});

describe('LM358 transient: both amplifiers at once', () => {
  it('the comparator example: A and B switch in opposite directions around 4.5 V', () => {
    for (const file of ['42-lm358-comparator-schematic', '42-lm358-comparator-breadboard']) {
      const doc = load(file);
      const res = simulateTran(doc, getSymOf(doc));
      expect(res.ok).toBe(true);
      const trace = (label: string) => probeTrace(res, doc.probes!.find((p) => p.label === label)!)!.y;
      const [tri, a, b] = [trace('Vtri'), trace('Vout A'), trace('Vout B')];
      const t = res.tran!.t;
      // Triangle 2 → 6 V over 5 ms: 5.6 V at 14 ms (above 4.5 V), 2.4 V at 19 ms (below).
      for (const [at, high] of [[0.014, true], [0.019, false]] as const) {
        expect(valueAt(t, tri, at) > 4.5).toBe(high);
        expect(valueAt(t, a, at) > 7).toBe(high);
        expect(valueAt(t, b, at) > 7).toBe(!high);
      }
    }
  });

  it('the inverting example: amplifier B holds 4.5 V while amplifier A amplifies', () => {
    const doc = load('40-lm358-inverting-amplifier-breadboard');
    const res = simulateTran(doc, getSymOf(doc));
    const trace = (label: string) => probeTrace(res, doc.probes!.find((p) => p.label === label)!)!.y;
    const t = res.tran!.t;
    // Input peak at 4.25 ms (sine 1 kHz): output at its minimum, reference unchanged.
    expect(valueAt(t, trace('Vin'), 0.00425)).toBeCloseTo(0.5, 2);
    expect(valueAt(t, trace('Vout'), 0.00425)).toBeCloseTo(4.5 - 2.35, 1);
    expect(valueAt(t, trace('Vref'), 0.00425)).toBeCloseTo(4.5, 4);
  });
});

describe('LM358 comparison: schematic units A / B against one DIP-8 package', () => {
  const side = (doc: SchematicDoc) => ({ doc, getSym: getSymOf(doc), nl: extractNetlist(doc, getSymOf(doc)) });
  const compare = (sch: SchematicDoc, bb: SchematicDoc): Comparison => compareWithReference(side(sch), side(bb));
  const problems = (r: Comparison) => r.findings.filter((f) => f.severity !== 'info');
  const SCH = '39-lm358-voltage-follower-schematic';
  const BB = '39-lm358-voltage-follower-breadboard';

  /** World position of a breadboard hole ("J17") of BB1. */
  const hole = (doc: SchematicDoc, id: string): Point => {
    const bb = doc.components.find((c) => c.ref === 'BB1')!;
    const sym = getSymOf(doc)(bb.symbolId);
    return pinWorldPositions(bb, sym)[sym.pins.findIndex((p) => p.id === id)];
  };
  const at = (p: Point, q: Point) => p.x === q.x && p.y === q.y;
  /** The jumper from hole `a` to hole `b`. */
  const jumperIndex = (doc: SchematicDoc, a: string, b: string) => doc.wires.findIndex((w) => at(w.a, hole(doc, a)) && at(w.b, hole(doc, b)));
  const withoutJumper = (doc: SchematicDoc, a: string, b: string): SchematicDoc => {
    const k = jumperIndex(doc, a, b);
    expect(k).toBeGreaterThanOrEqual(0);
    return { ...doc, wires: doc.wires.filter((_, i) => i !== k) };
  };
  const shiftJumper = (doc: SchematicDoc, a: string, b: string, dx: number): SchematicDoc => {
    const k = jumperIndex(doc, a, b);
    expect(k).toBeGreaterThanOrEqual(0);
    const mv = (p: Point) => ({ x: p.x + dx, y: p.y });
    return { ...doc, wires: doc.wires.map((w, i) => (i === k ? { ...w, a: mv(w.a), b: mv(w.b), via: w.via?.map(mv) } : w)) };
  };
  const moveJumperEnd = (doc: SchematicDoc, a: string, b: string, to: string): SchematicDoc => {
    const k = jumperIndex(doc, a, b);
    expect(k).toBeGreaterThanOrEqual(0);
    return { ...doc, wires: doc.wires.map((w, i) => (i === k ? { ...w, b: hole(doc, to) } : w)) };
  };
  const shiftPart = (doc: SchematicDoc, ref: string, dx: number): SchematicDoc => ({
    ...doc,
    components: doc.components.map((c) => (c.ref === ref ? { ...c, x: c.x + dx } : c)),
  });

  it('units A and B match the package, each to its own amplifier', () => {
    const r = compare(load(SCH), load(BB));
    expect(problems(r).map((f) => f.message)).toEqual([]);
    expect(r.ok).toBe(true);
    const pair = (ref: string) => r.pairs.find((p) => p.aRef === ref);
    expect(pair('U1A')?.bUnit).toBe('A');
    expect(pair('U1B')?.bUnit).toBe('B');
  });

  it('schematic unit A built on package amplifier B (and B on A) is equivalent', () => {
    // The schematic draws its amplifiers the other way round: the unit symbols have their pins in
    // the same places, so exchanging them keeps every wire.
    const sch = load(SCH);
    const exchanged = {
      ...sch,
      components: sch.components.map((c) =>
        c.symbolId === 'lm358_a' ? { ...c, symbolId: 'lm358_b', ref: 'U1B' } : c.symbolId === 'lm358_b' ? { ...c, symbolId: 'lm358_a', ref: 'U1A' } : c,
      ),
    };
    const r = compare(exchanged, load(BB));
    expect(problems(r).map((f) => f.message)).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.pairs.find((p) => p.aRef === 'U1A')?.bUnit).toBe('B');
    expect(r.pairs.find((p) => p.aRef === 'U1B')?.bUnit).toBe('A');
  });

  /** Amplifier B with its inputs exchanged: the divider on 2IN− (column 12), feedback to 2IN+ (column 13). */
  const swappedB = () => {
    let bb = load(BB);
    bb = shiftPart(shiftPart(bb, 'R3', -10), 'R4', -10);
    bb = shiftJumper(shiftJumper(bb, 'J17', 'TN17', -10), 'J9', 'TP9', -10);
    return moveJumperEnd(bb, 'H11', 'H12', 'H13');
  };

  it('swapped inputs are found and named', () => {
    const r = compare(load(SCH), swappedB());
    expect(r.ok).toBe(false);
    const f = problems(r);
    expect(f.map((x) => x.kind)).toEqual(['reversed']);
    expect(f[0].severity).toBe('error');
    expect(f[0].message).toMatch(/U1B's \+ and − inputs are swapped on the breadboard/);
  });

  it('a missing supply connection is reported once for the package, not once per unit', () => {
    const r = compare(load(SCH), withoutJumper(load(BB), 'J10', 'TN10'));
    expect(r.ok).toBe(false);
    const about8 = problems(r).filter((f) => /pin 8/.test(f.message));
    expect(about8.length).toBe(1);
    expect(problems(r).length).toBe(1);
    // The shared pin is named once, though both amplifiers use it.
    expect(about8[0].message.match(/U1 pin 8 \(VCC\)/g)?.length).toBe(1);
  });

  it('a missing feedback jumper (amplifier A output not on its − input) is found', () => {
    const r = compare(load(SCH), withoutJumper(load(BB), 'C10', 'C11'));
    expect(r.ok).toBe(false);
    expect(problems(r).length).toBeGreaterThan(0);
    expect(problems(r).every((f) => /U1A/.test(f.message))).toBe(true);
  });

  for (const [s, b, analysis] of [
    [SCH, BB, 'dc'],
    ['40-lm358-inverting-amplifier-schematic', '40-lm358-inverting-amplifier-breadboard', 'tran'],
    ['41-lm358-non-inverting-amplifier-schematic', '41-lm358-non-inverting-amplifier-breadboard', 'tran'],
    ['42-lm358-comparator-schematic', '42-lm358-comparator-breadboard', 'tran'],
  ] as const) {
    it(`${s.replace(/-schematic$/, '')}: connectivity and simulation comparison match`, () => {
      const a = side(load(s));
      const bb = side(load(b));
      const cmp = compareWithReference(a, bb);
      expect(problems(cmp).map((f) => f.message)).toEqual([]);
      const sim = simulateAndCompare(cmp, { ...a, ids: cmp.referenceIds }, { ...bb, ids: cmp.targetIds }, analysis);
      expect(sim.problems).toEqual([]);
      expect(sim.status).toBe('match');
      expect(sim.analysis).toBe(analysis);
    });
  }

  it('the simulation comparison explains a wiring mistake (R2 one column off) as a wiring difference', () => {
    const a = side(load(SCH));
    const bb = side(shiftPart(load(BB), 'R2', -10));
    const cmp = compareWithReference(a, bb);
    const sim = simulateAndCompare(cmp, { ...a, ids: cmp.referenceIds }, { ...bb, ids: cmp.targetIds }, 'dc');
    expect(sim.status).toBe('mismatch');
    expect(sim.summary).toMatch(/wiring differs/i);
  });
});
