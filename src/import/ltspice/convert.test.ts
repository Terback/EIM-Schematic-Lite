import { describe, expect, it } from 'vitest';
import type { Point, SchematicDoc } from '../../types';
import { BUILTIN_BY_ID } from '../../library/builtin/symbols';
import { localToWorld, orientPoint } from '../../editor/geometry/orientation';
import { dragItems, rotateItems } from '../../editor/tools/docOps';
import { parseProject, serializeProject } from '../../persistence/serialize';
import { DEFAULT_SETTINGS } from '../../store/editorStore';
import { parseAsc } from './asc';
import { convertAsc, verifyImport, type ImportResult } from './convert';
import { sourcePartition } from './connectivity';
import { LT_MAPPINGS, ltTransform } from './symbols';

// Fixtures are read as bytes: real LTspice files use UTF-16LE and Windows-1252.
const fs: { readFileSync(u: URL): Uint8Array } = await import('node:' + 'fs');
const here = import.meta.url;
const load = (rel: string) => parseAsc(new Uint8Array(fs.readFileSync(new URL(`fixtures/${rel}`, here))));
const getSym = (id: string) => BUILTIN_BY_ID[id];

function imp(rel: string, includeDirectives = false): ImportResult & { file: ReturnType<typeof load> } {
  const file = load(rel);
  return { file, ...convertAsc(file, rel.split('/').pop()!, { includeDirectives }) };
}

/**
 * Independent connectivity of an imported document, written from the editor's documented rules
 * (CLAUDE.md "Interaction rules") and not sharing code with the importer's own check:
 * wires join their ends; a wire end inside another wire joins it (T); a pin joins what ENDS at
 * its position (or coincident pins); labels join what is at their anchor, same text = same net;
 * GND symbols are one net. Tokens: "R1.2" (ref.pin id), "@Vout" (label text), "GND".
 */
function nets(doc: SchematicDoc): (token: string) => string {
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    if (!parent.has(k)) parent.set(k, k);
    const p = parent.get(k)!;
    if (p === k) return k;
    const r = find(p);
    parent.set(k, r);
    return r;
  };
  const union = (a: string, b: string) => parent.set(find(a), find(b));
  const key = (p: Point) => `${Math.round(p.x * 100) / 100},${Math.round(p.y * 100) / 100}`;
  const inside = (p: Point, a: Point, b: Point) =>
    (a.x === b.x && p.x === a.x && p.y > Math.min(a.y, b.y) && p.y < Math.max(a.y, b.y)) ||
    (a.y === b.y && p.y === a.y && p.x > Math.min(a.x, b.x) && p.x < Math.max(a.x, b.x));
  const ends = new Set<string>();
  for (const w of doc.wires) {
    union(`p:${key(w.a)}`, `p:${key(w.b)}`);
    ends.add(key(w.a));
    ends.add(key(w.b));
  }
  for (const w of doc.wires) for (const e of doc.wires) for (const p of [e.a, e.b]) if (inside(p, w.a, w.b)) union(`p:${key(p)}`, `p:${key(w.a)}`);
  const pinsAt = new Map<string, string[]>();
  for (const c of doc.components) {
    const sym = getSym(c.symbolId);
    for (const pin of sym.pins) {
      const k = key(localToWorld(pin, c));
      const tok = sym.isPower ? `GND:${c.id}` : `${c.ref}.${pin.id}`;
      if (sym.isPower) union(tok, 'GND');
      if (ends.has(k)) union(tok, `p:${k}`);
      pinsAt.set(k, [...(pinsAt.get(k) ?? []), tok]);
    }
  }
  for (const l of pinsAt.values()) for (const t of l) union(t, l[0]);
  for (const t of doc.texts) {
    if (t.kind !== 'label') continue;
    const k = key(t);
    const tok = `@${t.text}`;
    if (ends.has(k)) union(tok, `p:${k}`);
    for (const w of doc.wires) if (inside(t, w.a, w.b)) union(tok, `p:${key(w.a)}`);
    for (const p of pinsAt.get(k) ?? []) union(tok, p);
  }
  return (tok: string) => {
    if (!parent.has(tok) && tok !== 'GND') throw new Error(`unknown token ${tok}`);
    return find(tok);
  };
}

/** Every group is one net, and different groups are different nets. */
function expectNets(doc: SchematicDoc, groups: string[][]) {
  const net = nets(doc);
  const ids = groups.map((g) => {
    const s = new Set(g.map(net));
    expect(s.size, `not connected: ${g.join(', ')}`).toBe(1);
    return [...s][0];
  });
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      expect(ids[i] === ids[j], `shorted: ${groups[i][0]} and ${groups[j][0]}`).toBe(false);
    }
  }
}

function expectClean(r: ImportResult & { file: ReturnType<typeof load> }) {
  const v = verifyImport(r.file, r.doc, r.owners);
  expect(v.lost).toEqual([]);
  expect(v.merged).toEqual([]);
  expect(v.ambiguous).toEqual([]);
}

function expectTidyWires(doc: SchematicDoc) {
  const seen = new Set<string>();
  for (const w of doc.wires) {
    expect(w.a.x === w.b.x && w.a.y === w.b.y, 'zero-length wire').toBe(false);
    const k = [`${w.a.x},${w.a.y}`, `${w.b.x},${w.b.y}`].sort().join('|');
    expect(seen.has(k), `duplicate wire ${k}`).toBe(false);
    seen.add(k);
  }
}

const comp = (doc: SchematicDoc, ref: string) => doc.components.find((c) => c.ref === ref)!;

describe('symbol mapping table', () => {
  it('uses existing Standard Library symbols and anchors only', () => {
    for (const m of LT_MAPPINGS) {
      const sym = BUILTIN_BY_ID[m.symbolId];
      expect(sym, m.key).toBeDefined();
      for (const p of m.pins) if (p.native) expect(sym.pins.some((q) => q.id === p.native), `${m.key}.${p.name}`).toBe(true);
      // Each EIM anchor is used once.
      const natives = m.pins.flatMap((p) => (p.native ? [p.native] : []));
      expect(new Set(natives).size).toBe(natives.length);
    }
  });

  it('always uses the zigzag resistor, never the IEC rectangle', () => {
    expect(LT_MAPPINGS.filter((m) => m.key.startsWith('res')).map((m) => m.symbolId)).toEqual(['resistor_us', 'resistor_us']);
    expect(LT_MAPPINGS.some((m) => m.symbolId === 'resistor_iec')).toBe(false);
  });

  it('turns each EIM symbol so its pins point the same way as the LTspice pins (pin identity kept)', () => {
    for (const m of LT_MAPPINGS) {
      const sym = BUILTIN_BY_ID[m.symbolId];
      const lt = m.pins.filter((p) => p.native);
      const cl = { x: lt.reduce((a, p) => a + p.x, 0) / lt.length, y: lt.reduce((a, p) => a + p.y, 0) / lt.length };
      const nat = lt.map((p) => orientPoint(sym.pins.find((q) => q.id === p.native)!, m.base));
      const cn = { x: nat.reduce((a, p) => a + p.x, 0) / nat.length, y: nat.reduce((a, p) => a + p.y, 0) / nat.length };
      lt.forEach((p, i) => {
        const a = { x: p.x - cl.x, y: p.y - cl.y };
        const b = { x: nat[i].x - cn.x, y: nat[i].y - cn.y };
        // Same quadrant / direction (positive dot product) for every pin.
        expect(a.x * b.x + a.y * b.y, `${m.key}.${p.name}`).toBeGreaterThan(0);
      });
    }
  });
});

describe('synthetic fixtures: components, values, connectivity', () => {
  it('1. voltage divider', () => {
    const r = imp('synthetic/01-voltage-divider.asc');
    expect(r.report).toMatchObject({ status: 'complete', components: 3, mapped: 3, grounds: 1, netLabels: 1, texts: 1, directives: { found: 1, imported: 0 } });
    expect(comp(r.doc, 'R1')).toMatchObject({ symbolId: 'resistor_us', value: '10k' });
    expect(comp(r.doc, 'V1')).toMatchObject({ symbolId: 'vsource_dc', value: '5' });
    expectNets(r.doc, [['V1.+', 'R1.1'], ['R1.2', 'R2.1', '@Vout'], ['R2.2', 'V1.-', 'GND']]);
    expectClean(r);
    expectTidyWires(r.doc);
  });

  it('2. RC low-pass: values with spaces, a rotated resistor, ground on a wire middle', () => {
    const r = imp('synthetic/02-rc-lowpass.asc');
    expect(r.report.status).toBe('complete');
    expect(comp(r.doc, 'V1').value).toBe('SINE(0 1 1k) AC 1');
    expect(comp(r.doc, 'C1')).toMatchObject({ symbolId: 'capacitor', value: '100n' });
    // LTspice R90: pin A on the right → EIM pin 1 on the right (rotation 180).
    expect(comp(r.doc, 'R1')).toMatchObject({ rotation: 180, mirror: false });
    expectNets(r.doc, [['V1.+', 'R1.2', '@in'], ['R1.1', 'C1.1', '@out'], ['C1.2', 'V1.-', 'GND']]);
    expectClean(r);
  });

  it('3. RLC and a current source: SpiceLine kept, current direction kept', () => {
    const r = imp('synthetic/03-rlc-and-current-source.asc');
    expect(r.report.status).toBe('complete');
    expect(comp(r.doc, 'R1').value).toBe('47 tol=1 pwr=0.25');
    expect(comp(r.doc, 'L1')).toMatchObject({ symbolId: 'inductor', value: '10m' });
    expect(comp(r.doc, 'C1').value).toBe('1µ');
    expect(comp(r.doc, 'I1')).toMatchObject({ symbolId: 'isource', value: '1m' });
    // LTspice + (top) ↔ EIM pin 2; the EIM arrow (towards pin 1) points down like LTspice's.
    const i1 = comp(r.doc, 'I1');
    const [p1, p2] = BUILTIN_BY_ID.isource.pins.map((p) => localToWorld(p, i1));
    expect(p1.y).toBeGreaterThan(p2.y);
    expectNets(r.doc, [['V1.+', 'R1.2'], ['R1.1', 'L1.2'], ['L1.1', 'C1.1'], ['C1.2', 'V1.-', 'GND', 'I1.1', 'R2.2'], ['I1.2', 'R2.1']]);
    expectClean(r);
  });

  it('4. LED: anode and cathode', () => {
    const r = imp('synthetic/04-led.asc');
    expect(comp(r.doc, 'D1')).toMatchObject({ symbolId: 'led', value: 'NSPW500BS' });
    expectNets(r.doc, [['V1.+', 'R1.2'], ['R1.1', 'D1.A'], ['D1.K', 'V1.-', 'GND']]);
    expectClean(r);
  });

  it('5. rectifier: diode direction and capacitor polarity', () => {
    const r = imp('synthetic/05-diode-rectifier.asc');
    expect(comp(r.doc, 'C1').symbolId).toBe('capacitor_pol');
    expectNets(r.doc, [['V1.+', 'D1.A'], ['D1.K', 'C1.1', 'R1.1', '@out'], ['C1.2', 'R1.2', 'V1.-', 'GND']]);
    expectClean(r);
  });

  it('6. BJT amplifier (CRLF file): base, collector, emitter', () => {
    const r = imp('synthetic/06-bjt-amplifier.asc');
    expect(r.report.status).toBe('complete');
    expect(comp(r.doc, 'Q1')).toMatchObject({ symbolId: 'npn', value: '2N3904', rotation: 0, mirror: false });
    expectNets(r.doc, [
      ['RC.2', 'Q1.C', 'C2.2'],
      ['Q1.B', 'R1.2', 'R2.1', 'C1.1'],
      ['Q1.E', 'RE.1'],
      ['RE.2', 'R2.2', 'GND', 'V1.-'],
      ['R1.1', 'RC.1', '@VCC', 'V1.+'],
      ['C1.2', '@in'],
      ['C2.1', '@out'],
    ]);
    expectClean(r);
  });

  it('7. MOSFET switch: gate, drain, source; mirrored PMOS', () => {
    const r = imp('synthetic/07-mosfet-switch.asc');
    expect(comp(r.doc, 'M2')).toMatchObject({ symbolId: 'pmos', mirror: true });
    expectNets(r.doc, [
      ['R1.2', 'M1.D'],
      ['M1.G', 'RG.1'],
      ['RG.2', 'V1.+'],
      ['M1.S', 'GND', 'V1.-', 'V2.-', 'R3.2'],
      ['R1.1', 'V2.+', 'M2.D'],
      ['M2.S', 'R3.1'],
      ['M2.G', '@ctl'],
    ]);
    expectClean(r);
  });

  it('8. op-amp: inverting and non-inverting inputs, output', () => {
    const r = imp('synthetic/08-opamp-inverting.asc');
    expect(r.report.status).toBe('complete');
    expect(comp(r.doc, 'U1')).toMatchObject({ symbolId: 'opamp' });
    // EIM op-amp: '2' = −, '3' = +, '1' = OUT.
    expectNets(r.doc, [['U1.2', 'Rin.1', 'Rf.2'], ['U1.3', 'GND', 'V1.-'], ['U1.1', 'Rf.1', '@out'], ['Rin.2', 'V1.+']]);
    expectClean(r);
  });

  it('8b. op-amp supply pins have no EIM equivalent: reported, never guessed', () => {
    const r = imp('synthetic/08b-opamp-supplies.asc');
    expect(r.report.status).toBe('partial');
    expect(r.report.unresolved.filter((u) => u.includes('has no'))).toHaveLength(2);
    expect(r.report.unresolved.join(' ')).toMatch(/U1 V\+.*U1 V−/);
    expectNets(r.doc, [['U1.2', 'Rf.2', 'Rg.1'], ['U1.3', '@in'], ['U1.1', 'Rf.1', '@out'], ['Rg.2', 'GND'], ['@VCC'], ['@VEE']]);
    expectClean(r);
  });

  it('9. all eight orientations keep every pin identity', () => {
    const r = imp('synthetic/09-orientations.asc');
    expect(r.report).toMatchObject({ status: 'complete', components: 64, mapped: 64 });
    const groups: string[][] = [];
    const rows: [string, [string, string][]][] = [
      ['D', [['A', 'A'], ['K', 'K']]],
      ['Q', [['C', 'C'], ['B', 'B'], ['E', 'E']]],
      ['QP', [['C', 'C'], ['B', 'B'], ['E', 'E']]],
      ['C', [['1', 'P'], ['2', 'N']]],
      ['LED', [['A', 'A'], ['K', 'K']]],
      ['M', [['D', 'D'], ['G', 'G'], ['S', 'S']]],
      ['I', [['2', 'P'], ['1', 'N']]],
      ['DZ', [['A', 'A'], ['K', 'K']]],
    ];
    for (const [ref, pins] of rows) for (let k = 1; k <= 8; k++) for (const [pin, flag] of pins) groups.push([`${ref}${k}.${pin}`, `@${ref}${k}_${flag}`]);
    expectNets(r.doc, groups);
    // Mirrored LTspice orientations give mirrored EIM parts, plain ones don't.
    for (let k = 1; k <= 8; k++) expect(comp(r.doc, `Q${k}`).mirror, `Q${k}`).toBe(k > 4);
    expectClean(r);
  });

  it('10. junctions connect, plain crossings and wires over bodies do not', () => {
    const r = imp('synthetic/10-junctions-crossings.asc');
    expectNets(r.doc, [
      ['@H1', '@H2'],
      ['@V1', '@V2'],
      ['@J1', '@J2', '@J3', '@J4'],
      ['@T1', '@T2', '@T3'],
      ['R1.1', '@P1', '@P2'],
      ['R1.2', '@P3'],
      ['@X1', '@X2'],
      ['R2.1', '@RA'],
      ['R2.2', '@RB'],
    ]);
    expectClean(r);
    expectTidyWires(r.doc);
  });

  it('11. grounds and repeated net labels', () => {
    const r = imp('synthetic/11-ground-and-labels.asc');
    expect(r.report).toMatchObject({ grounds: 3, netLabels: 3 });
    expect(r.report.warnings.join(' ')).toMatch(/IOPIN/);
    expectNets(r.doc, [['R1.1', 'R2.1', '@SIG'], ['R1.2', 'R2.2', 'R3.2', 'GND'], ['R3.1', '@OUT']]);
    // Repeated labels stay separate labels (no wire is drawn between them).
    expect(r.doc.texts.filter((t) => t.kind === 'label' && t.text === 'SIG')).toHaveLength(2);
    expectClean(r);
  });

  it('12. unsupported components become placeholders and make the import partial', () => {
    const r = imp('synthetic/12-unsupported.asc');
    expect(r.report.status).toBe('partial');
    expect(r.report.unsupported.map((u) => [u.name, u.ref, u.value])).toEqual([
      ['sw', 'S1', 'MYSW'],
      ['e', 'E1', '10'],
      ['nmos4', 'M1', 'BSS123'],
    ]);
    // No component (and so no pin) is invented for them.
    expect(r.doc.components.map((c) => c.ref).sort()).toEqual(['#PWR1', 'R1']);
    const boxes = r.doc.shapes.filter((s) => s.type === 'textbox');
    expect(boxes).toHaveLength(3);
    expect(boxes[0].label?.text).toBe('Unsupported: sw\nS1  MYSW');
    // The wires that ran to S1 are kept, and reported as open.
    expect(r.report.unsupported[0].openEnds).toBe(2);
    expectNets(r.doc, [['R1.2', '@IN']]);
    expectClean(r);
  });

  it('14. SPICE directives are skipped by default and imported as text on request', () => {
    const off = imp('synthetic/14-directives-comments.asc');
    expect(off.report.directives).toEqual({ found: 8, imported: 0 });
    const offTexts = off.doc.texts.filter((t) => t.kind === 'text').map((t) => t.text);
    expect(offTexts).toEqual(['A comment with  two spaces\nand a second line', 'Big centred title', 'Vertical note']);

    const on = imp('synthetic/14-directives-comments.asc', true);
    expect(on.report.directives).toEqual({ found: 8, imported: 8 });
    const texts = on.doc.texts.filter((t) => t.kind === 'text');
    expect(texts.map((t) => t.text)).toEqual(
      expect.arrayContaining([
        '.tran 0 10m 0 1u',
        '.ac dec 10 1 1Meg',
        '.dc V1 0 5 0.1',
        '.op',
        '.param R=1k C=100n',
        '.model D1N4148 D(Is=2.52n Rs=.568 N=1.752)',
        '.include models\\\\my.lib',
        '.step param R list 1k 2k\n.meas tran vmax MAX V(a)',
      ]),
    );
    expect(texts.find((t) => t.text === 'Big centred title')).toMatchObject({ align: 'center', size: 14 });
    expect(texts.find((t) => t.text === 'Vertical note')).toMatchObject({ rotation: 90 });
    expect(comp(on.doc, 'R1').value).toBe('{R}');
  });
});

describe('real LTspice files', () => {
  const real: [string, 'complete' | 'partial'][] = [
    ['ce-amplifier.asc', 'complete'],
    ['push-pull-driver.asc', 'complete'],
    ['led-indicator.asc', 'complete'],
    ['rlc-circuits.asc', 'complete'],
    ['mosfet-amplifier.asc', 'complete'],
    ['opamp2-filters.asc', 'complete'],
    ['rectifiers.asc', 'partial'],
    ['timer-555.asc', 'partial'],
  ];
  for (const [name, status] of real) {
    it(`${name}: ${status}, connectivity identical to the source`, () => {
      const r = imp(`real/${name}`);
      expect(r.report.status).toBe(status);
      expectClean(r);
      expectTidyWires(r.doc);
      // Every component lands on the editor grid.
      for (const c of r.doc.components) expect([c.x % 10, c.y % 10].map(Math.abs)).toEqual([0, 0]);
    });
  }

  it('rectifiers.asc is partial only because of the op-amp supply pins', () => {
    const r = imp('real/rectifiers.asc');
    expect(r.report.unsupported).toEqual([]);
    expect(r.report.unresolved).toHaveLength(2);
    expect(r.report.unresolved.every((u) => u.startsWith('U1 V'))).toBe(true);
  });

  it('timer-555.asc is partial only because of the NE555 (placeholder)', () => {
    const r = imp('real/timer-555.asc');
    expect(r.report.unsupported.map((u) => u.name)).toEqual(['Misc\\NE555']);
    expect(r.report.unresolved).toHaveLength(1);
    expect(r.report.unsupported[0].openEnds).toBe(8);
  });

  it('decodes Windows-1252 (µ) and UTF-16LE files', () => {
    const ce = imp('real/ce-amplifier.asc');
    expect(ce.doc.components.filter((c) => c.value === '10µ')).toHaveLength(3);
    const op = imp('real/opamp2-filters.asc');
    expect(op.doc.components.filter((c) => c.symbolId === 'opamp')).toHaveLength(2);
  });

  it('keeps label visibility (an Invisible value window hides the value)', () => {
    const r = imp('real/opamp2-filters.asc');
    const vg = r.doc.components.find((c) => c.symbolId === 'vsource_dc')!;
    expect(vg.showValue).toBe(false);
    expect(vg.showRef).toBe(true);
  });

  it('places components in the original arrangement (scaled 1.25×)', () => {
    const r = imp('real/ce-amplifier.asc');
    for (const s of r.file.symbols) {
      const m = LT_MAPPINGS.find((x) => x.key === s.key)!;
      const pins = m.pins.map((p) => ltTransform(s.orientation, p));
      const cx = (s.x + pins.reduce((a, p) => a + p.x, 0) / pins.length) * 1.25;
      const cy = (s.y + pins.reduce((a, p) => a + p.y, 0) / pins.length) * 1.25;
      const c = comp(r.doc, s.attrs.InstName);
      expect(Math.hypot(c.x - cx, c.y - cy), s.attrs.InstName).toBeLessThanOrEqual(20);
    }
  });
});

describe('the connectivity check detects damage (it is not trivially satisfied)', () => {
  const base = () => imp('real/ce-amplifier.asc');

  it('a removed wire is a lost connection', () => {
    const r = base();
    const q1 = comp(r.doc, 'Q1');
    const b = localToWorld(BUILTIN_BY_ID.npn.pins.find((p) => p.id === 'B')!, q1);
    const doc = { ...r.doc, wires: r.doc.wires.filter((w) => !(w.a.x === b.x && w.a.y === b.y) && !(w.b.x === b.x && w.b.y === b.y)) };
    const v = verifyImport(r.file, doc, r.owners);
    expect(v.lost.length + v.ambiguous.length).toBeGreaterThan(0);
  });

  it('a moved component is detected', () => {
    const r = base();
    const doc = { ...r.doc, components: r.doc.components.map((c) => (c.ref === 'RC' ? { ...c, x: c.x + 10 } : c)) };
    const v = verifyImport(r.file, doc, r.owners);
    expect(v.lost.length).toBeGreaterThan(0);
  });

  it('a wire between two nets is an unintended connection', () => {
    const r = base();
    const p = (ref: string, pin: string) => localToWorld(BUILTIN_BY_ID[comp(r.doc, ref).symbolId].pins.find((q) => q.id === pin)!, comp(r.doc, ref));
    const doc = { ...r.doc, wires: [...r.doc.wires, { id: 'w_x', a: p('Q1', 'C'), b: p('Q1', 'E') }] };
    const v = verifyImport(r.file, doc, r.owners);
    expect(v.merged.length).toBeGreaterThan(0);
  });

  it('the source partition sees LTspice semantics: a wire across a pin connects, a crossing does not', () => {
    const f = parseAsc('Version 4\nWIRE 0 32 64 32\nWIRE 32 0 32 64\nSYMBOL res 0 16 R0\nFLAG 0 32 a\nFLAG 32 0 b\nWIRE 16 -16 16 64\nFLAG 16 -16 c');
    const p = sourcePartition(f);
    // Crossing at (32,32): a and b stay apart. The res pin A (16,32) lies inside "WIRE 0 32 64 32"
    // and inside "WIRE 16 -16 16 64": both connect to it.
    expect(p.net.get('f0')).not.toBe(p.net.get('f1'));
    expect(p.net.get('s0:A')).toBe(p.net.get('f0'));
    expect(p.net.get('s0:A')).toBe(p.net.get('f2'));
  });
});

describe('imported drawings are ordinary editable documents', () => {
  it('survive save and reopen unchanged', () => {
    const r = imp('real/push-pull-driver.asc', true);
    const again = parseProject(serializeProject(r.doc, DEFAULT_SETTINGS, null)).doc;
    expect(again.components).toEqual(r.doc.components);
    expect(again.wires).toEqual(r.doc.wires);
    expect(again.texts).toEqual(r.doc.texts);
    expect(again.shapes).toEqual(r.doc.shapes);
    expect(verifyImport(r.file, again, r.owners)).toEqual({ lost: [], merged: [], ambiguous: [] });
  });

  it('dragging a part with rubber-banded wires keeps every connection', () => {
    const r = imp('synthetic/06-bjt-amplifier.asc');
    const q1 = comp(r.doc, 'Q1');
    const moved = dragItems(r.doc, new Set([q1.id]), { x: 40, y: 0 }, getSym);
    expect(verifyImport(r.file, moved, r.owners)).toEqual({ lost: [], merged: [], ambiguous: [] });
  });

  it('rotating the whole drawing keeps every connection', () => {
    const r = imp('synthetic/05-diode-rectifier.asc');
    const ids = new Set([...r.doc.components, ...r.doc.wires, ...r.doc.texts].map((x) => x.id));
    const turned = rotateItems(r.doc, ids, { x: 0, y: 0 });
    expect(verifyImport(r.file, turned, r.owners)).toEqual({ lost: [], merged: [], ambiguous: [] });
  });

  it('uses only built-in symbols (nothing is added to the document or My Library)', () => {
    const r = imp('real/rectifiers.asc');
    expect(r.doc.symbols).toEqual({});
    expect(new Set(r.doc.components.map((c) => c.id)).size).toBe(r.doc.components.length);
  });
});
