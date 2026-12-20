// V2 Milestone 6: breadboard electrical simulation.
//  - Equivalence: each circuit of examples/v2/29–35 exists as a schematic and as a breadboard build
//    with the same refs and probe labels; both are simulated and compared numerically.
//  - Strip / rail connectivity (`physicalRules`), part mapping (`physicalModel`), moving parts and
//    boards, several boards, unsupported parts.
//
// Documented tolerances (docs/v2/SIMULATION_DESIGN.md §25). The two versions are the same circuit
// except for 1 mΩ contacts the breadboard adds where it really has them: MEGO's tied terminal pairs
// (the rails use terminals 3 / 4 as well as 1 / 2) and a slide switch instead of an SPST.
//  - DC: every probe within 0.05 % of the schematic value, or 100 µV / 100 nA.
//  - Transient: min / max / mean / peak-to-peak of every probe within 0.5 % of the schematic
//    peak-to-peak (+ 1 mV / 1 µA); frequency within 0.1 %; for the non-oscillating circuits also
//    every value at 200 evenly spaced times within 0.5 % of peak-to-peak.
//  - Instrument displays (MEGO, VEGO): identical text.
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import { parseProject } from '../persistence/serialize';
import type { ComponentInstance, Point, SchematicDoc, SymbolDef } from '../types';
import { resolveSymbol } from '../library/registry';
import { BUILTIN_BY_ID } from '../library/builtin/symbols';
import { simulateDc, type SimResult } from './analyze';
import { probeReading } from './probes';
import { measure, probeTrace, simulateTran } from './transient';
import { valueAt } from './ui/plot';
import { instText } from './instrumentReadings';
import { breadboardStrip, extractNetlist } from './netlist/extract';
import { terminalKey } from './netlist/identity';
import type { Netlist } from './netlist/types';
import { physicalModel } from './models/physical';
import { breadboardPairs } from './examples/build';
import { circuit, id } from './testkit';

const fs: { readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');

let docSymbols: Record<string, SymbolDef> = {};
const getSym = (sid: string) => docSymbols[sid] ?? resolveSymbol(sid);
const load = (file: string): SchematicDoc => {
  const doc = parseProject(fs.readFileSync(`examples/v2/${file}.schematic.json`, 'utf8')).doc;
  docSymbols = doc.symbols;
  return doc;
};
const dc = (doc: SchematicDoc) => {
  docSymbols = doc.symbols;
  return simulateDc(doc, getSym);
};
type Diag = { severity: string; code: string; message: string };
const problems = (res: { diagnostics: Diag[]; nl: { diagnostics: Diag[] } }) =>
  [...res.diagnostics, ...res.nl.diagnostics].filter((d) => d.severity !== 'info').map((d) => `${d.code}: ${d.message}`);
const readings = (doc: SchematicDoc, res: SimResult & { nl: Netlist }) => Object.fromEntries((doc.probes ?? []).map((p) => [p.label!, probeReading(p, res.nl, res).value]));
const displays = (doc: SchematicDoc, res: SimResult) =>
  Object.fromEntries(doc.components.filter((c) => res.parts.get(c.id)?.inst).map((c) => [c.ref, instText(res.parts.get(c.id)!.inst)]));

describe('schematic and breadboard versions give the same results', () => {
  const pairs = breadboardPairs().map(([s, b]) => [s.file.replace(/-schematic$/, ''), s.file, b.file] as const);
  it.each(pairs)('%s', (_name, sFile, bFile) => {
    const sDoc = load(sFile);
    const sSyms = docSymbols;
    const bDoc = load(bFile);
    const bSyms = docSymbols;
    // The breadboard version really is built on the board: every part except instruments mounted.
    const parts = bDoc.components.filter((c) => getSym(c.symbolId).physical?.kind === 'part');
    expect(parts.length).toBeGreaterThan(0);
    for (const c of parts) expect(c.mount?.board, c.ref).toBeTruthy();
    expect(bDoc.components.some((c) => c.symbolId === 'gnd')).toBe(false);

    if (sDoc.simSetup?.analysis === 'tran') {
      docSymbols = sSyms;
      const a = simulateTran(sDoc, getSym);
      docSymbols = bSyms;
      const b = simulateTran(bDoc, getSym);
      expect(problems(a)).toEqual([]);
      expect(problems(b)).toEqual([]);
      const ta = a.tran!.t;
      const tb = b.tran!.t;
      const stop = ta[ta.length - 1];
      expect(tb[tb.length - 1]).toBeCloseTo(stop, 12);
      for (const p of sDoc.probes!) {
        const q = bDoc.probes!.find((x) => x.label === p.label)!;
        const ya = probeTrace(a, p)!.y;
        const yb = probeTrace(b, q)!.y;
        const ma = measure(ta, ya);
        const mb = measure(tb, yb);
        const tol = 0.005 * ma.pp + (probeTrace(a, p)!.unit === 'A' ? 1e-6 : 1e-3);
        for (const k of ['min', 'max', 'avg', 'pp'] as const) expect(Math.abs(mb[k] - ma[k]), `${p.label} ${k}`).toBeLessThanOrEqual(tol);
        const fa = measure(ta, ya, stop / 3).frequency;
        const fb = measure(tb, yb, stop / 3).frequency;
        expect(Number.isFinite(fb), `${p.label} periodic`).toBe(Number.isFinite(fa));
        if (Number.isFinite(fa)) {
          expect(Math.abs(fb - fa) / fa, `${p.label} frequency`).toBeLessThanOrEqual(1e-3);
        }
        if (!sDoc.components.some((c) => c.value === 'NE555')) {
          for (let i = 0; i <= 200; i++) {
            const t = (stop * i) / 200;
            expect(Math.abs(valueAt(tb, yb, t) - valueAt(ta, ya, t)), `${p.label} at ${t}`).toBeLessThanOrEqual(tol);
          }
        }
      }
      return;
    }
    docSymbols = sSyms;
    const a = simulateDc(sDoc, getSym);
    docSymbols = bSyms;
    const b = simulateDc(bDoc, getSym);
    expect(problems(a)).toEqual([]);
    expect(problems(b)).toEqual([]);
    const ra = readings(sDoc, a);
    const rb = readings(bDoc, b);
    expect(Object.keys(rb).sort()).toEqual(Object.keys(ra).sort());
    for (const [label, v] of Object.entries(ra)) {
      const unit = sDoc.probes!.find((p) => p.label === label)!.kind;
      expect(Number.isFinite(v), label).toBe(true);
      expect(Math.abs(rb[label] - v), label).toBeLessThanOrEqual(5e-4 * Math.abs(v) + (unit === 'current' ? 1e-7 : 1e-4));
    }
    expect(displays(bDoc, b)).toEqual(displays(sDoc, a));
  });
});

describe('breadboard strips and rails (physical rules)', () => {
  it('names the strip of every hole', () => {
    expect(['A1', 'E1', 'C63', 'F1', 'J7', 'TN3', 'TP61', 'BN9', 'BP2', 'X1', 'pin-1'].map((h) => breadboardStrip(h))).toEqual(['AE1', 'AE1', 'AE63', 'FJ1', 'FJ7', 'TN', 'TP', 'BN', 'BP', null, null]);
  });

  const holeNet = (doc: SchematicDoc, board: string, hole: string) => extractNetlist(doc, getSym).netOfTerminal.get(terminalKey({ component: id(board), pin: hole }));

  it('joins A–E and F–J of a column, never across the gap or between columns', () => {
    docSymbols = {};
    const b = circuit().part('bb-half-400', 'BB1', '');
    const net = (h: string) => holeNet(b.doc, 'BB1', h);
    expect(new Set(['A10', 'B10', 'C10', 'D10', 'E10'].map(net)).size).toBe(1);
    expect(new Set(['F10', 'G10', 'H10', 'I10', 'J10'].map(net)).size).toBe(1);
    expect(net('A10')).not.toBe(net('F10'));
    expect(net('A10')).not.toBe(net('A11'));
  });

  it('runs every rail the whole length of the board (both sizes)', () => {
    docSymbols = {};
    const half = circuit().part('bb-half-400', 'BB1', '');
    for (const r of ['TN', 'TP', 'BN', 'BP']) expect(holeNet(half.doc, 'BB1', `${r}2`)).toBe(holeNet(half.doc, 'BB1', `${r}30`));
    expect(holeNet(half.doc, 'BB1', 'TN2')).not.toBe(holeNet(half.doc, 'BB1', 'TP2'));
    const full = circuit().part('bb-full-830', 'BB1', '');
    for (const r of ['TN', 'TP', 'BN', 'BP']) expect(holeNet(full.doc, 'BB1', `${r}3`)).toBe(holeNet(full.doc, 'BB1', `${r}61`));
    expect(holeNet(full.doc, 'BB1', 'TN3')).not.toBe(holeNet(full.doc, 'BB1', 'BN3'));
  });

  it('keeps boards separate unless something is plugged or wired between them', () => {
    docSymbols = {};
    const b = circuit().part('bb-half-400', 'BB1', '').part('bb-half-400', 'BB2', '').set('BB2', { x: 0, y: 400 });
    const net = (board: string, h: string) => holeNet(b.doc, board, h);
    expect(net('BB1', 'A10')).not.toBe(net('BB2', 'A10'));
    const a = b.pinAt('BB1', 'A10');
    const c = b.pinAt('BB2', 'J12');
    b.doc = { ...b.doc, wires: [...b.doc.wires, { id: 'j1', a, b: c, style: 'jumper', route: 'curve', via: [{ x: a.x + 30, y: (a.y + c.y) / 2 }] }] };
    expect(net('BB1', 'C10')).toBe(net('BB2', 'F12'));
    expect(net('BB1', 'C10')).not.toBe(net('BB2', 'A12'));
  });

  it('a stretched lead connects where its tip is (C2 of the 555 build on the top − rail)', () => {
    const doc = load('35-555-astable-breadboard');
    const nl = extractNetlist(doc, getSym);
    const c2 = doc.components.find((c) => c.ref === 'C2')!;
    const mego = doc.components.find((c) => c.ref === 'U2')!;
    expect(c2.leads?.['2']).toBeTruthy();
    const pin2 = (d: SchematicDoc) => extractNetlist(d, getSym).netOfTerminal.get(terminalKey({ component: c2.id, pin: '2' }));
    const rail = nl.netOfTerminal.get(terminalKey({ component: mego.id, pin: 'terminal-2' }));
    expect(pin2(doc)).toBe(rail);
    // With the lead as designed the tip is in no hole: C2 hangs from CV only.
    const straight = { ...doc, components: doc.components.map((c) => (c.id === c2.id ? { ...c, leads: undefined } : c)) };
    const nl2 = extractNetlist(straight, getSym);
    expect(nl2.nets[pin2(straight)!].terminals).toEqual([{ component: c2.id, pin: '2' }]);
  });
});

describe('physical parts → electrical models', () => {
  const sym = (sid: string) => BUILTIN_BY_ID[sid];
  const withValue = (value: string) => ({ value }) as ComponentInstance;
  it('TO-92 pinouts follow the part number (datasheets)', () => {
    expect(physicalModel(sym('bb-to92'), withValue('2N3904'))!.binding).toEqual({ model: 'npn', pins: { e: '1', b: '2', c: '3' } });
    expect(physicalModel(sym('bb-to92'), withValue('2N3906'))!.binding).toEqual({ model: 'pnp', pins: { e: '1', b: '2', c: '3' } });
    expect(physicalModel(sym('bb-to92'), withValue('BC547B'))!.binding).toEqual({ model: 'npn', pins: { c: '1', b: '2', e: '3' } });
    expect(physicalModel(sym('bb-to92'), withValue('2N7000'))!.binding).toEqual({ model: 'nmos', pins: { s: '1', g: '2', d: '3' } });
    const pn = physicalModel(sym('bb-to92'), withValue('2N2222'))!;
    expect(pn.binding).toBeUndefined();
    expect(pn.unsupported!.hint).toMatch(/E-B-C and C-B-E/);
    expect(physicalModel(sym('bb-to92'), withValue(''))!.unsupported!.message).toMatch(/not set/);
    expect(physicalModel(sym('bb-mosfet-to220'), withValue('IRFZ44N'))!.binding).toEqual({ model: 'nmos', pins: { g: '1', d: '2', s: '3' } });
  });

  it('a DIP-8 is a 555 with a 555 part number, a dual op-amp with LM358 / MCP6002 / TL072, the LM311 comparator, else unsupported', () => {
    expect(physicalModel(sym('bb-dip-8'), withValue('NE555'))!.binding!.model).toBe('timer');
    expect(physicalModel(sym('bb-dip-8'), withValue('LM358'))!.binding).toEqual({ model: 'opamp2', pins: { outA: '1', innA: '2', inpA: '3', vn: '4', inpB: '5', innB: '6', outB: '7', vp: '8' } });
    // The same pinout for every supported dual op-amp (each datasheet states it).
    expect(physicalModel(sym('bb-dip-8'), withValue('TL072'))!.binding!.model).toBe('opamp2');
    expect(physicalModel(sym('bb-dip-8'), withValue('MCP6002'))!.binding!.model).toBe('opamp2');
    expect(physicalModel(sym('bb-dip-8'), withValue('LM311'))!.binding).toEqual({ model: 'comparator', pins: { e: '1', inp: '2', inn: '3', vn: '4', bal: '5', strb: '6', c: '7', vp: '8' } });
    // A part number without a verified pinout stays unsupported (never guessed).
    expect(physicalModel(sym('bb-dip-8'), withValue('LM393'))!.unsupported!.message).toMatch(/LM393/);
    expect(physicalModel(sym('bb-dip-8'), withValue('LM741'))!.unsupported!.message).toMatch(/LM741/);
    expect(physicalModel(BUILTIN_BY_ID['bb-dip-14'] ?? resolveSymbol('bb-dip-14'), withValue('NE555'))!.unsupported).toBeTruthy();
  });

  it('buttons, switches, LEDs, potentiometers', () => {
    expect(physicalModel(sym('bb-button'))).toMatchObject({ binding: { model: 'pushbutton' }, ties: [['1', '3'], ['2', '4']] });
    expect(physicalModel(sym('bb-slide-switch'))!.binding).toEqual({ model: 'slide', pins: { c: '2', t2: '1', t3: '3' } });
    expect(physicalModel(sym('bb-led'))!.ledDefault).toBe('Red');
    expect(physicalModel(sym('bb-potentiometer'))!.binding).toEqual({ model: 'potentiometer', pins: { a: '1', b: '3', w: '2' } });
    expect(physicalModel(sym('bb-buzzer'))!.unsupported).toBeTruthy();
    expect(physicalModel(sym('resistor_us'))).toBeNull();
    expect(physicalModel(sym('bb-half-400'))).toBeNull();
  });
});

/** Every component, wire and mount of `doc` moved by (dx, dy): what dragging the whole assembly does. */
function moved(doc: SchematicDoc, dx: number, dy: number, only?: (c: ComponentInstance) => boolean): SchematicDoc {
  const p = (q: Point) => ({ x: q.x + dx, y: q.y + dy });
  const all = !only;
  return {
    ...doc,
    components: doc.components.map((c) => (all || only!(c) ? { ...c, x: c.x + dx, y: c.y + dy } : c)),
    wires: all ? doc.wires.map((w) => ({ ...w, a: p(w.a), b: p(w.b), ...(w.via ? { via: w.via.map(p) } : {}) })) : doc.wires,
  };
}

describe('editing breadboard circuits', () => {
  it('moving the whole build changes nothing electrically', () => {
    const doc = load('29-divider-breadboard');
    const a = dc(doc);
    const b = dc(moved(doc, 370, -240));
    expect(readings(doc, b)).toEqual(readings(doc, a));
    expect(displays(doc, b)).toEqual({ U1: '9.000 V 3.000 mA' });
  });

  it('moving a part out of its strip breaks the circuit', () => {
    const doc = load('29-divider-breadboard');
    const r2 = doc.components.find((c) => c.ref === 'R2')!;
    const res = dc(moved(doc, 10, 0, (c) => c.id === r2.id));
    // R2 now sits in columns 15–19: nothing else in 15, so no current flows.
    expect(displays(doc, res).U1).toBe('9.000 V 0 A');
    expect(probeReading(doc.probes!.find((p) => p.label === 'I(R1)')!, res.nl, res).value).toBeCloseTo(0, 12);
  });

  it('switch and potentiometer settings on the board are document data', () => {
    const doc = load('30-led-switch-breadboard');
    const sw = doc.components.find((c) => c.ref === 'SW1')!;
    const off = dc({ ...doc, components: doc.components.map((c) => (c.id === sw.id ? { ...c, config: undefined } : c)) });
    expect(displays(doc, off).U1).toBe('5.000 V 0 A');
    expect(problems(off)).toEqual([]); // the open throw is not a "floating net" warning
    const pot = load('31-potentiometer-breadboard');
    const rv = pot.components.find((c) => c.ref === 'RV1')!;
    const res = dc({ ...pot, components: pot.components.map((c) => (c.id === rv.id ? { ...c, config: { wiper: 0 } } : c)) });
    expect(displays(pot, res).M1).toBe('5.000 V');
  });

  it('several boards and independent circuits', () => {
    const doc = load('29-divider-breadboard');
    const copy = moved(doc, 0, 700);
    const sfx = (s: string) => `${s}-b`;
    const second: SchematicDoc = {
      ...copy,
      components: copy.components.map((c) => ({ ...c, id: sfx(c.id), ref: `${c.ref}B`, ...(c.mount ? { mount: { ...c.mount, board: sfx(c.mount.board) } } : {}) })),
      wires: copy.wires.map((w) => ({ ...w, id: sfx(w.id) })),
    };
    const both: SchematicDoc = { ...doc, components: [...doc.components, ...second.components], wires: [...doc.wires, ...second.wires] };
    const res = dc(both);
    expect(problems(res)).toEqual([]);
    expect(displays(both, res)).toEqual({ U1: '9.000 V 3.000 mA', U1B: '9.000 V 3.000 mA' });
    // Switch the second MEGO off: only its circuit stops.
    docSymbols = both.symbols;
    const off = simulateDc(both, getSym, { off: new Set([both.components.find((c) => c.ref === 'U1B')!.id]) });
    expect(displays(both, off).U1).toBe('9.000 V 3.000 mA');
    expect(displays(both, off).U1B ?? 'off').toBe('off'); // an unpowered circuit is not solved at all
  });

  it('reports parts without a model and leaves the rest running', () => {
    docSymbols = {};
    const doc = load('29-divider-breadboard');
    const buzzer = { ...doc.components.find((c) => c.ref === 'R2')!, id: 'c-bz', ref: 'BZ1', symbolId: 'bb-buzzer', value: '', mount: undefined };
    const q = { ...doc.components.find((c) => c.ref === 'R2')!, id: 'c-q', ref: 'Q1', symbolId: 'bb-to92', value: '2N2222', y: doc.components.find((c) => c.ref === 'R2')!.y - 10, mount: undefined };
    const res = dc({ ...doc, components: [...doc.components, buzzer, q] });
    const un = res.diagnostics.filter((d) => d.code === 'sim-unsupported').map((d) => d.message);
    expect(un.some((m) => m.includes('BZ1'))).toBe(true);
    expect(un.some((m) => m.includes('Q1') && m.includes('2N2222'))).toBe(true);
  });
});
