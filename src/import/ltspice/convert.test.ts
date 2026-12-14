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
import { COMPACTION, keptGap, solveShifts, type LayoutMode } from './compact';
import { componentFullRect, textItemLayout } from '../../editor/geometry/bounds';
import { shapeBounds } from '../../editor/geometry/shapes';

// Fixtures are read as bytes: real LTspice files use UTF-16LE and Windows-1252.
const fs: { readFileSync(u: URL): Uint8Array } = await import('node:' + 'fs');
const here = import.meta.url;
const load = (rel: string) => parseAsc(new Uint8Array(fs.readFileSync(new URL(`fixtures/${rel}`, here))));
const getSym = (id: string) => BUILTIN_BY_ID[id];

function imp(rel: string, includeDirectives = false, layout?: LayoutMode): ImportResult & { file: ReturnType<typeof load> } {
  const file = load(rel);
  return { file, ...convertAsc(file, rel.split('/').pop()!, { includeDirectives, layout }) };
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

  it('places components in the original arrangement (scaled 1.25×) with "Preserve original layout"', () => {
    const r = imp('real/ce-amplifier.asc', false, 'original');
    expect(r.report.layout).toMatchObject({ mode: 'original' });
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

/** Every net of a document as sorted token lists (pins "R1.2", labels "@x", grounds "GND"). */
function netList(doc: SchematicDoc): string {
  const net = nets(doc);
  const tokens = new Set<string>(['GND']);
  for (const c of doc.components) {
    const sym = getSym(c.symbolId);
    if (!sym.isPower) for (const p of sym.pins) tokens.add(`${c.ref}.${p.id}`);
  }
  for (const t of doc.texts) if (t.kind === 'label') tokens.add(`@${t.text}`);
  const groups = new Map<string, string[]>();
  for (const t of tokens) {
    const n = net(t);
    groups.set(n, [...(groups.get(n) ?? []), t]);
  }
  return JSON.stringify([...groups.values()].map((g) => g.sort()).sort());
}

const rects = (doc: SchematicDoc) => [
  ...doc.components.map((c) => componentFullRect(c, getSym(c.symbolId))),
  ...doc.texts.map((t) => textItemLayout(t).rect),
  ...doc.shapes.map(shapeBounds),
];
const overlappingPairs = (doc: SchematicDoc) => {
  const r = rects(doc);
  const hit = (a: (typeof r)[number], b: (typeof r)[number]) =>
    a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;
  const out = new Set<string>();
  for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) if (hit(r[i], r[j])) out.add(`${i}-${j}`);
  return out;
};
const wlen = (w: SchematicDoc['wires'][number]) => Math.abs(w.a.x - w.b.x) + Math.abs(w.a.y - w.b.y);

describe('layout compaction', () => {
  const fixtures = [
    'real/ce-amplifier.asc', 'real/push-pull-driver.asc', 'real/led-indicator.asc', 'real/rlc-circuits.asc',
    'real/mosfet-amplifier.asc', 'real/opamp2-filters.asc', 'real/rectifiers.asc', 'real/timer-555.asc',
    'synthetic/01-voltage-divider.asc', 'synthetic/02-rc-lowpass.asc', 'synthetic/03-rlc-and-current-source.asc',
    'synthetic/04-led.asc', 'synthetic/05-diode-rectifier.asc', 'synthetic/06-bjt-amplifier.asc',
    'synthetic/07-mosfet-switch.asc', 'synthetic/08-opamp-inverting.asc', 'synthetic/08b-opamp-supplies.asc',
    'synthetic/09-orientations.asc', 'synthetic/10-junctions-crossings.asc', 'synthetic/11-ground-and-labels.asc',
    'synthetic/12-unsupported.asc', 'synthetic/14-directives-comments.asc',
  ];

  it('is on by default ("Compact layout slightly")', () => {
    expect(imp('real/ce-amplifier.asc').report.layout.mode).toBe('compact');
  });

  for (const rel of fixtures) {
    for (const mode of ['compact', 'strong'] as const) {
      it(`${rel} (${mode}): same connections, nothing longer, overlapping or off the grid`, () => {
        const o = imp(rel, true, 'original');
        const r = imp(rel, true, mode);
        expect(r.report.layout.mode).toBe(mode);
        // Connectivity: the importer's check and the independent net list both unchanged.
        expect(verifyImport(r.file, r.doc, r.owners)).toEqual(verifyImport(o.file, o.doc, o.owners));
        expect(netList(r.doc)).toBe(netList(o.doc));
        expect(r.report.unresolved).toEqual(o.report.unresolved);
        expect(r.report.status).toBe(o.report.status);
        expectTidyWires(r.doc);
        // Same objects, same orientations and values; only positions change, by whole grid steps.
        expect(r.doc.components.map((c) => [c.ref, c.symbolId, c.rotation, c.mirror, c.value, c.showRef, c.showValue]))
          .toEqual(o.doc.components.map((c) => [c.ref, c.symbolId, c.rotation, c.mirror, c.value, c.showRef, c.showValue]));
        r.doc.components.forEach((c, i) => {
          expect(Math.abs(c.x - o.doc.components[i].x) % 10).toBe(0);
          expect(Math.abs(c.y - o.doc.components[i].y) % 10).toBe(0);
        });
        expect(r.doc.wires.length).toBe(o.doc.wires.length);
        expect(r.doc.texts.map((t) => t.text)).toEqual(o.doc.texts.map((t) => t.text));
        r.doc.wires.forEach((w, i) => {
          const ow = o.doc.wires[i];
          // Orthogonal wires keep their direction (no diagonals introduced) and never get longer.
          expect(w.a.x === w.b.x).toBe(ow.a.x === ow.b.x);
          expect(w.a.y === w.b.y).toBe(ow.a.y === ow.b.y);
          expect(wlen(w)).toBeLessThanOrEqual(wlen(ow) + 1e-9);
        });
        // No new overlaps between parts, labels, texts and shapes.
        const before = overlappingPairs(o.doc);
        for (const p of overlappingPairs(r.doc)) expect(before.has(p), `new overlap ${p}`).toBe(true);
        // Never larger; rows and columns of parts stay aligned.
        expect(r.report.layout.after.w).toBeLessThanOrEqual(r.report.layout.before.w);
        expect(r.report.layout.after.h).toBeLessThanOrEqual(r.report.layout.before.h);
        const cs = r.doc.components;
        const os = o.doc.components;
        for (let i = 0; i < cs.length; i++) {
          for (let j = i + 1; j < cs.length; j++) {
            if (os[i].y === os[j].y) expect(cs[i].y).toBe(cs[j].y);
            if (os[i].x === os[j].x) expect(cs[i].x).toBe(cs[j].x);
          }
        }
      });
    }
  }

  it('makes typical circuits noticeably smaller (RC, transistor, op-amp)', () => {
    const area = (rel: string, mode: LayoutMode) => {
      const s = imp(rel, false, mode).report.layout.after;
      return s.w * s.h;
    };
    for (const rel of ['real/ce-amplifier.asc', 'real/mosfet-amplifier.asc', 'real/opamp2-filters.asc', 'synthetic/06-bjt-amplifier.asc', 'synthetic/10-junctions-crossings.asc']) {
      const a0 = area(rel, 'original');
      const a1 = area(rel, 'compact');
      const a2 = area(rel, 'strong');
      expect(a1, rel).toBeLessThan(a0 * 0.9);
      expect(a2, rel).toBeLessThan(a1);
    }
    expect(area('synthetic/02-rc-lowpass.asc', 'compact')).toBeLessThan(area('synthetic/02-rc-lowpass.asc', 'original'));
  });

  it('keeps short gaps, shrinks long ones, in whole grid steps', () => {
    const p = COMPACTION.compact;
    expect(keptGap(30, p)).toBe(30);
    expect(keptGap(200, p)).toBe(120);
    // A vertical wire's two ends, 200 apart: the lower end moves up by 80 (gap 200 → 120).
    const pt = (y: number) => ({ lo: y, hi: y, clo: 0, chi: 0 });
    expect(solveShifts([pt(0), pt(200)], p)).toEqual([0, 80]);
    // A 40-unit gap is left alone.
    expect(solveShifts([pt(0), pt(40)], p)).toEqual([0, 0]);
    // Objects side by side (not facing each other) do not constrain each other.
    const far = { lo: 100, hi: 100, clo: 500, chi: 500 };
    expect(solveShifts([pt(0), pt(200), far], p)).toEqual([0, 80, 0]);
    // A chain: each gap shrinks on its own and the shifts add up.
    expect(solveShifts([pt(0), pt(200), pt(400)], p)).toEqual([0, 80, 160]);
  });

  it('compacted drawings save, reopen and stay editable', () => {
    const r = imp('real/ce-amplifier.asc', true, 'strong');
    const again = parseProject(serializeProject(r.doc, DEFAULT_SETTINGS, null)).doc;
    expect(again.components).toEqual(r.doc.components);
    expect(again.wires).toEqual(r.doc.wires);
    expect(again.texts).toEqual(r.doc.texts);
    const q1 = comp(again, 'Q1');
    const moved = dragItems(again, new Set([q1.id]), { x: 40, y: 0 }, getSym);
    expect(verifyImport(r.file, moved, r.owners)).toEqual({ lost: [], merged: [], ambiguous: [] });
  });
});
