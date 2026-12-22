// Zoolark has a shared internal ground (its header GND pins are common). Generated circuits with a
// common circuit ground use ONE external black GND wire per Zoolark instrument; separate GND wires
// for the generator, CH1 and CH2 are unnecessary. This file checks:
//  - every bundled example / experiment build has at most one wire on a Zoolark's GND pins;
//  - the example builder refuses a second one;
//  - any single GND pin establishes the reference (the model ties them);
//  - projects that still have several GND wires (older examples, user projects) give the same
//    results as with one (before / after equivalence and backward compatibility).
import '../../persistence/serialize';
import { describe, expect, it } from 'vitest';
import { parseProject } from '../../persistence/serialize';
import type { InstrumentConfig, Point, SchematicDoc, SymbolDef, Wire } from '../../types';
import { resolveSymbol } from '../../library/registry';
import { instancePins } from '../../editor/geometry/leads';
import { localToWorld } from '../../editor/geometry/orientation';
import { componentOrientation } from '../../editor/geometry/bounds';
import { ZOOLARK_GROUND_PINS } from '../models/instruments';
import { ZOOLARK } from '../testSymbols';
import { Sheet } from './build';
import { simulateTran, probeTrace, snapshotAt } from '../transient';
import { circuit, getSym as kitSym } from '../testkit';
import { extractNetlist } from '../netlist/extract';

const fs: { readFileSync(p: string, enc: 'utf8'): string; readdirSync(p: string): string[] } = await import('node:' + 'fs');

const FILES = ['', 'library/', 'verify/'].flatMap((dir) =>
  fs.readdirSync(`examples/v2/${dir}`).filter((f) => f.endsWith('.schematic.json')).map((f) => `examples/v2/${dir}${f}`),
);
const load = (file: string) => parseProject(fs.readFileSync(file, 'utf8')).doc;
const symsOf = (doc: SchematicDoc) => (id: string): SymbolDef => doc.symbols[id] ?? resolveSymbol(id) ?? kitSym(id);
const isZoolark = (id: string) => id.replace(/--earlier(-\d+)?$/, '') === ZOOLARK.id;
const same = (a: Point, b: Point) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;

/** Per Zoolark: its GND pin positions and the wire ends on them. */
function groundWires(doc: SchematicDoc) {
  const getSym = symsOf(doc);
  return doc.components.filter((c) => isZoolark(c.symbolId)).map((c) => {
    const pins = instancePins(c, getSym(c.symbolId)).filter((p) => (ZOOLARK_GROUND_PINS as readonly string[]).includes(p.id));
    const at = pins.map((p) => ({ pin: p.id, pos: localToWorld(p, componentOrientation(c)) }));
    const ends: { wire: Wire; end: 'a' | 'b'; pin: string }[] = [];
    for (const w of doc.wires) for (const end of ['a', 'b'] as const) for (const g of at) if (same(w[end], g.pos)) ends.push({ wire: w, end, pin: g.pin });
    return { c, at, ends };
  });
}

const withZoolark = FILES.filter((f) => load(f).components.some((c) => isZoolark(c.symbolId)));

describe('Zoolark: one external GND wire per instrument in every bundled file', () => {
  it('there are Zoolark examples to check', () => expect(withZoolark.length).toBeGreaterThanOrEqual(10));
  it.each(withZoolark)('%s', (file) => {
    for (const z of groundWires(load(file))) {
      expect(z.ends.length, `${file} ${z.c.ref}: ${z.ends.map((e) => e.pin).join(', ')}`).toBe(1);
      // The one ground wire is black (wiring standard) when it is a jumper.
      for (const e of z.ends) if (e.wire.style === 'jumper') expect(e.wire.color).toBe('#111111');
    }
  });
});

describe('the example builder refuses a second Zoolark GND wire', () => {
  const sheet = () => new Sheet().place('bb-half-400', 'BB1', '', 600, 260).place(ZOOLARK.id, 'Z1', 'Zoolark', 420, 470);
  it('two jumpers from different GND pins', () => {
    const s = sheet().jumper('Z1.gnd', 'BB1.BP3', '#111111');
    expect(() => s.jumper('Z1.gnd-ch1', 'BB1.BP4', '#111111')).toThrow(/second external GND wire/);
  });
  it('two wires from the same GND pin', () => {
    const s = sheet().jumper('Z1.gnd-ch2', 'BB1.BP3', '#111111');
    expect(() => s.jumper('BB1.BP5', 'Z1.gnd-ch2', '#111111')).toThrow(/one GND wire per instrument/);
  });
  it('one ground plus signal leads is fine', () => {
    expect(() => sheet().jumper('Z1.wav', 'BB1.A10', '#f2c94c').jumper('Z1.ch1', 'BB1.B10', '#f2c94c').jumper('Z1.ch2', 'BB1.A14', '#27c7d9').jumper('Z1.gnd', 'BB1.BP3', '#111111')).not.toThrow();
  });
});

const LP: InstrumentConfig = { instrumentMode: 'oscilloscope', waveform: 'sine', amplitude: '2', frequency: '1', frequencyUnit: 'kHz', dcOffset: '0' } as InstrumentConfig;

describe('any single Zoolark GND pin is the reference', () => {
  const divider = (g: string) => {
    const b = circuit();
    b.part(ZOOLARK.id, 'Z1', 'Zoolark', { config: LP }).part('resistor_us', 'R1', '1k').part('resistor_us', 'R2', '1k');
    b.net('IN', 'Z1.wav', 'Z1.ch1', 'R1.1').net('MID', 'R1.2', 'R2.1', 'Z1.ch2').net('G', 'R2.2', `Z1.${g}`);
    b.doc = { ...b.doc, simSetup: { analysis: 'tran', stop: 2e-3 } };
    const run = simulateTran(b.doc, kitSym, { analysis: 'tran' });
    expect(run.ok).toBe(true);
    expect(run.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    // CH1 / CH2 at 0.25 ms (the sine's first peak): 2 V and 1 V through the 1k / 1k divider.
    const k = run.tran!.t.findIndex((t) => t >= 0.25e-3);
    return snapshotAt(run, k).parts.get(b.parts.Z1.id)!.inst!.zoolark!;
  };
  const ref = divider('gnd');
  it.each(ZOOLARK_GROUND_PINS)('ground on %s only: the same CH1 / CH2 readings', (g) => {
    const z = divider(g);
    expect(z.ch1!).toBeCloseTo(ref.ch1!, 5);
    expect(z.ch2!).toBeCloseTo(ref.ch2!, 5);
    expect(z.ch2! / z.ch1!).toBeCloseTo(0.5, 3);
  });
  it('a Zoolark with no GND wire is never joined to the circuit ground automatically', () => {
    const b = circuit();
    b.part(ZOOLARK.id, 'Z1', 'Zoolark', { config: LP }).part('resistor_us', 'R1', '1k').part('resistor_us', 'R2', '1k');
    b.net('IN', 'Z1.wav', 'R1.1').net('X', 'R1.2', 'R2.1', 'Z1.ch1').net('GND', 'R2.2');
    const nl = extractNetlist(b.doc, kitSym);
    for (const g of ZOOLARK_GROUND_PINS) {
      const net = nl.nets.find((n) => n.terminals.some((t) => t.component === b.parts.Z1.id && t.pin === g));
      expect(net?.isGround ?? false, g).toBe(false);
    }
  });
});

/** Add the wires an older file had: every other GND pin wired to the far end of the one ground wire. */
function addRedundantGrounds(doc: SchematicDoc): SchematicDoc {
  let wires = doc.wires;
  for (const z of groundWires(doc)) {
    const [one] = z.ends;
    const far = one.end === 'a' ? one.wire.b : one.wire.a;
    for (const g of z.at) {
      if (g.pin === one.pin) continue;
      wires = [...wires, { id: `extra-${z.c.id}-${g.pin}`, a: g.pos, b: far, style: 'jumper', route: 'angled', color: '#111111' } as Wire];
    }
  }
  return { ...doc, wires };
}

describe('before / after equivalence and backward compatibility (several GND wires)', () => {
  const tranFiles = withZoolark.filter((f) => load(f).simSetup?.analysis === 'tran' && load(f).probes?.length);
  it.each(tranFiles)('%s: identical probe waveforms with the redundant GND wires restored', (file) => {
    const after = load(file);
    const before = addRedundantGrounds(after);
    expect(before.wires.length).toBe(after.wires.length + groundWires(after).length * 3);
    const ra = simulateTran(after, symsOf(after), { analysis: 'tran' });
    const rb = simulateTran(before, symsOf(before), { analysis: 'tran' });
    expect(ra.ok).toBe(rb.ok);
    if (!ra.ok) return;
    for (const p of after.probes ?? []) {
      const ya = probeTrace(ra, p)?.y;
      const yb = probeTrace(rb, p)?.y;
      if (!ya || !yb) {
        expect(!!ya).toBe(!!yb);
        continue;
      }
      // Same circuit: the extra wires join pins that are already one node (through 1 mΩ ties).
      const span = Math.max(1e-3, ...Array.from(ya, Math.abs));
      const n = Math.min(ya.length, yb.length);
      for (let k = 0; k < n; k += Math.max(1, Math.floor(n / 200))) {
        const t = ra.tran!.t[k];
        // The nearest sample of the other run: the step grids are the same up to rounding (a 555
        // comparator crossing is located to ~1e-11 s), so the first sample after t - 1e-12 can be
        // the NEXT step, a millisecond later on a steep ramp.
        const tb = rb.tran!.t;
        let kb = tb.findIndex((x) => x >= t);
        if (kb < 0) kb = tb.length - 1;
        if (kb > 0 && t - tb[kb - 1] < tb[kb] - t) kb--;
        expect(Math.abs(tb[kb] - t), `${file} step grid t=${t}`).toBeLessThan(1e-9);
        expect(Math.abs(ya[k] - yb[kb]) / span, `${file} ${p.label} t=${t}`).toBeLessThan(1e-4);
      }
    }
  });
});

describe('TL072 examples: one MEGO Dual per view, Zoolark GND on its COM', () => {
  const files = ['43-tl072-inverting-amplifier', '44-tl072-non-inverting-amplifier'].flatMap((f) => [`${f}-schematic`, `${f}-breadboard`]);
  it.each(files)('%s', (f) => {
    const doc = load(`examples/v2/${f}.schematic.json`);
    const getSym = symsOf(doc);
    const duals = doc.components.filter((c) => c.symbolId.replace(/--earlier(-\d+)?$/, '') === 'eim-mego-dual');
    expect(duals.length).toBe(1);
    expect(doc.components.some((c) => /^vsource_/.test(c.symbolId) || c.symbolId === 'eim-mego')).toBe(false);
    const nl = extractNetlist(doc, getSym);
    const netOf = (comp: string, pin: string) => nl.nets.findIndex((n) => n.terminals.some((t) => t.component === comp && t.pin === pin));
    const z = doc.components.find((c) => isZoolark(c.symbolId))!;
    const [wired] = groundWires(doc)[0].ends;
    // COM = GND Left or GND Right (one common COM, tied inside MEGO Dual): the lead lands on one of them.
    const com = [netOf(duals[0].id, 'gnd-left'), netOf(duals[0].id, 'gnd-right')];
    expect(com).toContain(netOf(z.id, wired.pin));
    expect(netOf(z.id, wired.pin)).toBeGreaterThanOrEqual(0);
    // TL072 supplies: pin 8 on +VCC, pin 4 on −VCC.
    const u = doc.components.find((c) => c.symbolId === 'tl072_a' || c.symbolId === 'bb-tl072')!;
    expect(netOf(u.id, '8')).toBe(netOf(duals[0].id, 'vcc-positive'));
    expect(netOf(u.id, '4')).toBe(netOf(duals[0].id, 'vcc-negative'));
  });
});

describe('MEGO Dual note: one per run, not one per view', () => {
  it('the combined TL072 example (U2 in each view) lists the ideal-output note once', () => {
    const doc = load('examples/v2/library/op-amp-inverting-amplifier.schematic.json');
    const duals = doc.components.filter((c) => c.symbolId.replace(/--earlier(-\d+)?$/, '') === 'eim-mego-dual');
    expect(duals.length).toBe(2);
    const r = snapshotAt(simulateTran(doc, symsOf(doc), { analysis: 'tran' }), 0.001);
    const notes = r.diagnostics.filter((d) => /MEGO Dual's outputs are ideal/.test(d.message));
    expect(notes.length).toBe(1);
    expect(notes[0].message.startsWith('U2: ')).toBe(true);
    expect([...(notes[0].at?.components ?? [])].sort()).toEqual(duals.map((c) => c.id).sort());
  });
});
