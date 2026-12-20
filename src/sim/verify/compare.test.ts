// V2 Milestone 7: schematic ↔ breadboard comparison (`compare.ts`) and the two views of one
// document (`views.ts`). Every pair of examples/v2/29–35 must match without a finding; each
// mutation of a breadboard build must give exactly the finding a student would need.
import '../../persistence/serialize';
import { describe, expect, it } from 'vitest';
import { parseProject } from '../../persistence/serialize';
import type { SchematicDoc, SymbolDef } from '../../types';
import { resolveSymbol } from '../../library/registry';
import { pinWorldPositions } from '../../editor/geometry/bounds';
import { extractNetlist } from '../netlist/extract';
import { breadboardPairs, verifyBuilds } from '../examples/build';
import { simulateAndCompare, simValue } from './simCompare';
import { compareDocument, compareWithReference, viewsOf, type Comparison } from './compare';

const fs: { readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');

interface Loaded {
  doc: SchematicDoc;
  getSym: (id: string) => SymbolDef;
}
const getSymOf = (doc: SchematicDoc) => (id: string) => doc.symbols[id] ?? resolveSymbol(id);
const load = (file: string): SchematicDoc => parseProject(fs.readFileSync(`examples/v2/${file}.schematic.json`, 'utf8')).doc;
const side = (doc: SchematicDoc) => {
  const getSym = getSymOf(doc);
  return { doc, getSym, nl: extractNetlist(doc, getSym) };
};
const compare = (sch: SchematicDoc, bb: SchematicDoc): Comparison => compareWithReference(side(sch), side(bb));
const kinds = (r: Comparison) => r.findings.map((f) => f.kind);
const text = (r: Comparison) => r.findings.map((f) => f.message).join('\n');

/** Edit one component of a document (by reference). */
function edit(doc: SchematicDoc, ref: string, f: (c: SchematicDoc['components'][number], l: Loaded) => Partial<SchematicDoc['components'][number]>): SchematicDoc {
  const l = { doc, getSym: getSymOf(doc) };
  return { ...doc, components: doc.components.map((c) => (c.ref === ref ? { ...c, ...f(c, l) } : c)) };
}
/** Turn a part round so its first and last pins swap places (same holes, other way round). */
const reverse = (doc: SchematicDoc, ref: string) =>
  edit(doc, ref, (c, l) => {
    const sym = l.getSym(c.symbolId);
    const before = pinWorldPositions(c, sym);
    const turned = { ...c, rotation: ((c.rotation + 180) % 360) as 0 | 90 | 180 | 270 };
    const after = pinWorldPositions(turned, sym);
    const last = before[before.length - 1];
    return { rotation: turned.rotation, x: c.x + last.x - after[0].x, y: c.y + last.y - after[0].y };
  });
const shift = (doc: SchematicDoc, ref: string, dx: number, dy = 0) => edit(doc, ref, (c) => ({ x: c.x + dx, y: c.y + dy }));
const remove = (doc: SchematicDoc, ref: string) => ({ ...doc, components: doc.components.filter((c) => c.ref !== ref) });

/** Both files in ONE document: the schematic moved well below the breadboard build. */
function merge(sch: SchematicDoc, bb: SchematicDoc): SchematicDoc {
  const p = (id: string) => `s-${id}`;
  const dy = 2000;
  return {
    ...bb,
    symbols: { ...sch.symbols, ...bb.symbols },
    components: [...bb.components, ...sch.components.map((c) => ({ ...c, id: p(c.id), y: c.y + dy }))],
    wires: [...bb.wires, ...sch.wires.map((w) => ({ ...w, id: p(w.id), a: { x: w.a.x, y: w.a.y + dy }, b: { x: w.b.x, y: w.b.y + dy } }))],
    texts: [...bb.texts, ...sch.texts.map((t) => ({ ...t, id: p(t.id), y: t.y + dy }))],
    junctions: [...bb.junctions, ...sch.junctions.map((j) => ({ ...j, id: p(j.id), y: j.y + dy }))],
    probes: [],
  };
}

const pairs = breadboardPairs().map(([s, b]) => [s.file.replace(/-schematic$/, ''), s.file, b.file] as const);

describe('the example pairs match', () => {
  it.each(pairs)('%s (two files)', (_n, s, b) => {
    const r = compare(load(s), load(b));
    expect(text(r)).toBe('');
    expect(r.ok).toBe(true);
    expect(r.matched.length).toBeGreaterThanOrEqual(3);
    expect(r.connections).toBeGreaterThanOrEqual(3);
  });

  it.each(pairs)('%s (one document holding both views)', (_n, s, b) => {
    const doc = merge(load(s), load(b));
    const { doc: d, getSym, nl } = side(doc);
    const r = compareDocument(d, getSym, nl);
    expect(text(r)).toBe('');
    // Each reference appears once in each view, so it is not reported as a duplicate.
    expect(nl.diagnostics.filter((x) => x.code === 'duplicate-ref')).toEqual([]);
    for (const c of d.components) {
      if (getSym(c.symbolId).isPower) continue;
      expect(c.id.startsWith('s-') ? r.views.schematic.has(c.id) : r.views.breadboard.has(c.id)).toBe(true);
    }
  });

  it('views come from geometry only: a GND symbol in each view does not merge them', () => {
    const doc = merge(load('29-divider-schematic'), load('29-divider-breadboard'));
    const getSym = getSymOf(doc);
    // Add a GND symbol on the breadboard's − rail jumper end and check the schematic stays apart.
    const bbGndPin = doc.components.find((c) => c.ref === 'U1' && !c.id.startsWith('s-'))!;
    const at = pinWorldPositions(bbGndPin, getSym(bbGndPin.symbolId))[1];
    const schGnd = doc.components.find((c) => c.id.startsWith('s-') && c.symbolId === 'gnd')!;
    const pin0 = pinWorldPositions({ ...schGnd, x: 0, y: 0, rotation: 0, mirror: false }, getSym('gnd'))[0];
    const gnd = { ...schGnd, id: 'gnd-bb', ref: '#PWR99', x: at.x - pin0.x, y: at.y - pin0.y, rotation: 0 as const, mirror: false };
    const withGnd: SchematicDoc = { ...doc, components: [...doc.components, gnd] };
    // With names the two GND nets are one net (the GND symbols join them) …
    const nl = extractNetlist(withGnd, getSymOf(withGnd));
    const gndNet = nl.nets.find((n) => n.isGround)!;
    expect(gndNet.terminals.some((t) => t.component.startsWith('s-'))).toBe(true);
    expect(gndNet.terminals.some((t) => t.component === 'c-BB1-1')).toBe(true);
    // … but the views come from geometry, so the schematic parts stay in the schematic view.
    const v = viewsOf(withGnd, getSymOf(withGnd));
    const schParts = withGnd.components.filter((c) => c.id.startsWith('s-') && !getSym(c.symbolId).isPower).map((c) => c.id);
    expect(schParts.length).toBe(3);
    expect([...v.schematic].sort()).toEqual(schParts.sort());
    expect(text(compareDocument(withGnd, getSymOf(withGnd), nl))).toBe('');
  });

  it('a duplicate reference within one view: still a connection warning, and the parts are matched by kind and value', () => {
    const bb = load('29-divider-breadboard');
    const dup = edit(bb, 'R2', () => ({ ref: 'R1' }));
    expect(side(dup).nl.diagnostics.some((d) => d.code === 'duplicate-ref')).toBe(true);
    const r = compare(load('29-divider-schematic'), dup);
    expect(r.ok).toBe(true);
    expect(r.pairs.map((p) => `${p.aRef}=${dup.components.find((c) => c.id === p.b)!.value}`).sort()).toEqual(['R1=1k', 'R2=2k', 'U1=MEGO']);
  });
});

describe('mistakes on the breadboard are found', () => {
  it('a resistor moved one column: missing connections, with the strips named', () => {
    const r = compare(load('29-divider-schematic'), shift(load('29-divider-breadboard'), 'R2', 10));
    expect(r.ok).toBe(false);
    expect(kinds(r)).toEqual(['missing-connection', 'missing-connection']);
    expect(text(r)).toMatch(/In the schematic, R1 pin 2 and R2 pin 1 are connected\. On the breadboard they are not: R1 pin 2 \(column 14, rows A–E\); R2 pin 1 \(column 15, rows A–E\)\./);
    expect(text(r)).toMatch(/R2 pin 2 \(column 19, rows A–E\)/);
    const f = r.findings[0];
    expect(f.schematic.length).toBe(2);
    expect(f.breadboard.length).toBe(2);
    expect(f.holes?.map((h) => h.pin)).toEqual(expect.arrayContaining(['A14', 'A15']));
    expect(f.pins).toEqual(expect.arrayContaining([{ component: 'c-R2-4', pin: '1' }, { component: 'c-R1-3', pin: '2' }]));
    expect(r.status['c-R2-4']).toBe('problem');
    expect(r.status['c-R1-3']).toBe('problem');
  });

  it('a part not plugged into the board: its pins are connected to nothing', () => {
    const r = compare(load('29-divider-schematic'), shift(load('29-divider-breadboard'), 'R2', 0, 400));
    expect(kinds(r)).toEqual(['unconnected-pin', 'unconnected-pin']);
    expect(text(r)).toMatch(/On the breadboard, R2 pin 1 is not connected to anything\. In the schematic it connects to R1 pin 2\./);
    expect(r.findings[0].hint).toMatch(/Push the leg into the breadboard/);
    expect(r.findings.every((f) => f.breadboard.join() === 'c-R2-4')).toBe(true);
  });

  it('two groups in different strips: a missing connection naming both strips', () => {
    // The jumper from the + rail to R1 is gone: R1 pin 1 alone in column 10 is "connected to nothing";
    // MEGO is still on its rails, so it is a missing connection between the rail and column 10.
    const bb = load('29-divider-breadboard');
    const noJumper = { ...bb, wires: bb.wires.filter((w) => !(w.style === 'jumper' && (w.color ?? '').toLowerCase() === '#dc2626')) };
    expect(noJumper.wires.length).toBe(bb.wires.length - 1);
    const r = compare(load('29-divider-schematic'), noJumper);
    expect(kinds(r)).toEqual(['missing-connection']);
    expect(text(r)).toMatch(/In the schematic, R1 pin 1 and U1 Terminal 1 \(\+, red\) are connected \(net \+9V\)\. On the breadboard they are not: R1 pin 1 \(column 10, rows A–E\); U1 Terminal 1 \(\+, red\) \(rail TN \(top\) \+ rail BN \(bottom\)\)\./);
  });

  it('two parts in one strip that the schematic keeps apart: an extra connection (short)', () => {
    // R2 moved left by four columns: its pin 1 joins R1's pin 1 strip (column 10).
    const r = compare(load('29-divider-schematic'), shift(load('29-divider-breadboard'), 'R2', -40));
    expect(kinds(r)).toContain('extra-connection');
    expect(text(r)).toMatch(/On the breadboard, .*column 10, rows A–E.* joins R1 pin 1/);
    expect(text(r)).toMatch(/but in the schematic R2 pin \d is not connected to R1 pin 1/);
  });

  it('an LED the wrong way round', () => {
    const r = compare(load('30-led-switch-schematic'), reverse(load('30-led-switch-breadboard'), 'D1'));
    expect(kinds(r)).toEqual(['reversed']);
    expect(r.findings[0].severity).toBe('error');
    expect(text(r)).toMatch(/D1 is the wrong way round.*anode and cathode are swapped/);
  });

  it('a resistor turned round is fine', () => {
    const r = compare(load('29-divider-schematic'), reverse(load('29-divider-breadboard'), 'R1'));
    expect(text(r)).toBe('');
    expect(r.ok).toBe(true);
  });

  it('a potentiometer turned round works but turns the other way (information only)', () => {
    const r = compare(load('31-potentiometer-schematic'), reverse(load('31-potentiometer-breadboard'), 'RV1'));
    expect(kinds(r)).toEqual(['reversed']);
    expect(r.findings[0].severity).toBe('info');
    expect(r.ok).toBe(true);
  });

  it('an electrolytic capacitor the wrong way round', () => {
    const sch = load('32-rc-charging-schematic');
    const bb = load('32-rc-charging-breadboard');
    const c1 = bb.components.find((c) => c.ref === 'C1')!;
    const polar = /pol|electrolytic/i.test(c1.symbolId);
    const r = compare(sch, reverse(bb, 'C1'));
    if (polar) expect(text(r)).toMatch(/C1 is the wrong way round/);
    else expect(text(r)).toBe('');
  });

  it('a missing part, an extra part and a different value', () => {
    const bb = load('29-divider-breadboard');
    expect(text(compare(load('29-divider-schematic'), remove(bb, 'R2')))).toMatch(/R2 \(.*\) is in the schematic but not on the breadboard/);
    const r1 = bb.components.find((c) => c.ref === 'R1')!;
    const extra = { ...bb, components: [...bb.components, { ...r1, id: 'extra-r5', ref: 'R5', value: '47k', y: r1.y + 400, mount: undefined }] };
    const r = compare(load('29-divider-schematic'), extra);
    expect(kinds(r)).toEqual(['extra-part']);
    expect(text(r)).toBe('R5 (Axial Resistor (physical), 47k) is on the breadboard but has no matching part in the schematic.');
    expect(r.status['extra-r5']).toBe('extra');
    const missing = compare(load('29-divider-schematic'), remove(bb, 'R2'));
    expect(missing.status[load('29-divider-schematic').components.find((c) => c.ref === 'R2')!.id]).toBe('missing');
    const v = compare(load('29-divider-schematic'), edit(bb, 'R2', () => ({ value: '2.2k' })));
    expect(kinds(v)).toEqual(['value']);
    expect(text(v)).toBe('R2 is 2k in the schematic but 2.2k on the breadboard.');
    // The same value written differently is the same value.
    expect(text(compare(load('29-divider-schematic'), edit(bb, 'R2', () => ({ value: '2000' }))))).toBe('');
    expect(text(compare(load('29-divider-schematic'), edit(bb, 'R2', () => ({ value: '2 kΩ' }))))).toBe('');
  });

  it('a different instrument setting', () => {
    const r = compare(load('29-divider-schematic'), edit(load('29-divider-breadboard'), 'U1', () => ({ config: { outputVoltage: 12 } })));
    expect(kinds(r)).toEqual(['setting']);
    expect(text(r)).toBe('U1 is set to 9 V in the schematic but 12 V on the breadboard.');
  });

  it('a different kind of part', () => {
    const r = compare(load('29-divider-schematic'), edit(load('29-divider-breadboard'), 'R2', () => ({ symbolId: 'bb-cap-ceramic', value: '100n' })));
    expect(kinds(r)).toContain('type');
  });

  it('the slide switch stands for the SPST switch; using its other throw also matches', () => {
    const bb = load('30-led-switch-breadboard');
    expect(text(compare(load('30-led-switch-schematic'), bb))).toBe('');
    // Turned round, the wiring still matches; the knob (still "right") now leaves the circuit open.
    const turned = compare(load('30-led-switch-schematic'), reverse(bb, 'SW1'));
    expect(turned.ok).toBe(true);
    expect(kinds(turned)).toEqual(['switch-position']);
  });

  it('a switch set differently is a non-blocking notice, not a wiring mistake', () => {
    const sch = load('30-led-switch-schematic');
    const bb = load('30-led-switch-breadboard');
    const knob = (pos: 'left' | 'right') => edit(bb, 'SW1', (c) => ({ config: { ...c.config, switchPosition: pos } }));
    const r = compare(sch, knob('left'));
    expect(r.ok).toBe(true);
    expect(r.findings.map((f) => [f.kind, f.severity])).toEqual([['switch-position', 'info']]);
    expect(text(r)).toBe('SW1 is closed in the schematic but open (knob left) on the breadboard. This is not a wiring mistake, but the two circuits behave differently until the switches match.');
    expect(Object.values(r.status).every((s) => s === 'ok')).toBe(true);
    // Open SPST against the open knob: the same.
    const open = edit(sch, 'SW1', (c) => ({ config: { ...c.config, switchClosed: false } }));
    expect(text(compare(open, knob('left')))).toBe('');
    expect(kinds(compare(open, knob('right')))).toEqual(['switch-position']);
    // Two schematic switches (one document compared with itself through a copy): SPST open vs closed.
    expect(text(compare(sch, open))).toMatch(/^SW1 is closed in the schematic but open on the breadboard\./);
  });

  it('a different switch position explains a simulation mismatch', () => {
    const sch = load('30-led-switch-schematic');
    const bb = edit(load('30-led-switch-breadboard'), 'SW1', (c) => ({ config: { ...c.config, switchPosition: 'left' } }));
    const [x, y] = [side(sch), side(bb)];
    const cmp = compareWithReference(x, y);
    const r = simulateAndCompare(cmp, { ...x, ids: cmp.referenceIds }, { ...y, ids: cmp.targetIds }, 'dc');
    expect(r.status).toBe('mismatch');
    expect(r.summary).toMatch(/A switch is set differently \(see above\), so different readings are expected\./);
  });

  it('a capacitor with both legs in one strip is shorted out', () => {
    const bb = load('33-zoolark-low-pass-breadboard');
    // C1 turned upright in column 14: both legs in the same five-hole strip.
    const upright = edit(bb, 'C1', (c, l) => {
      const sym = l.getSym(c.symbolId);
      const p0 = pinWorldPositions(c, sym)[0];
      const turned = { ...c, rotation: 270 as const };
      const q0 = pinWorldPositions(turned, sym)[0];
      return { rotation: 270, x: c.x + p0.x - q0.x, y: c.y + p0.y - q0.y };
    });
    const r = compare(load('33-zoolark-low-pass-schematic'), upright);
    expect(kinds(r)).toContain('extra-connection');
    expect(text(r)).toMatch(/That shorts out C1: current goes round it\./);
    expect(r.findings.find((f) => f.kind === 'extra-connection')!.hint).toMatch(/two legs of a part must sit in different strips/);
  });
});

describe('matching without identical references', () => {
  const rename = (doc: SchematicDoc, map: Record<string, string>) => ({ ...doc, components: doc.components.map((c) => (map[c.ref] ? { ...c, ref: map[c.ref] } : c)) });

  it('parts without a reference, or with other references, are matched by kind and value', () => {
    const r = compare(load('29-divider-schematic'), edit(load('29-divider-breadboard'), 'R2', () => ({ ref: 'R?' })));
    expect(r.ok).toBe(true);
    expect(kinds(r)).toEqual(['matched-by-type']);
    const all = compare(load('35-555-astable-schematic'), rename(load('35-555-astable-breadboard'), { R1: 'R7', R2: 'R8', RLED: 'R9', C1: 'C5', C2: 'C6', D1: 'LED1', U1: 'IC1', U2: 'PS1' }));
    expect(all.ok).toBe(true);
    expect(text(all)).toMatch(/R8 on the breadboard = R2 in the schematic/);
    expect(all.pairs.map((p) => `${p.aRef}=${p.bRef}`).sort()).toEqual(['C1=C5', 'C2=C6', 'D1=LED1', 'R1=R7', 'R2=R8', 'RLED=R9', 'U1=IC1', 'U2=PS1']);
  });

  it('interchangeable parts are told apart by their connections', () => {
    // Both resistors 1k: only the wiring says which is which.
    const sch = edit(load('29-divider-schematic'), 'R2', () => ({ value: '1k' }));
    const bb = rename(edit(load('29-divider-breadboard'), 'R2', () => ({ value: '1k' })), { R1: 'RB', R2: 'RA' });
    const r = compare(sch, bb);
    expect(r.ok).toBe(true);
    expect(r.pairs.map((p) => `${p.aRef}=${p.bRef}`).sort()).toEqual(['R1=RB', 'R2=RA', 'U1=U1']);
    expect(kinds(r)).toEqual(['matched-by-type']);
  });

  it('an undecidable pairing is reported with choices, and the user can confirm one', () => {
    // Both 1k resistors lifted off the board: either pairing is equally wrong.
    const sch = edit(load('29-divider-schematic'), 'R2', () => ({ value: '1k' }));
    const bb = shift(shift(rename(edit(load('29-divider-breadboard'), 'R2', () => ({ value: '1k' })), { R1: 'RB', R2: 'RA' }), 'RB', 0, 400), 'RA', 0, 500);
    const r = compare(sch, bb);
    const amb = r.findings.find((f) => f.kind === 'ambiguous')!;
    expect(amb.severity).toBe('warning');
    expect(amb.choices!.length).toBe(2);
    expect(amb.choices![0].options.map((o) => o.label).sort()).toEqual(['R1', 'R2']);
    // The user says RA is R1.
    const ra = bb.components.find((c) => c.ref === 'RA')!.id;
    const r1 = sch.components.find((c) => c.ref === 'R1')!.id;
    const confirmed = compareWithReference(side(sch), side(bb), { pairs: [[r1, ra]] });
    expect(confirmed.findings.some((f) => f.kind === 'ambiguous')).toBe(false);
    expect(confirmed.pairs.find((p) => p.b === ra)).toMatchObject({ aRef: 'R1', how: 'user' });
  });

  it('parts wired identically (in parallel) are an equivalent choice: information only', () => {
    // Two equal resistors in parallel: swapping them changes nothing.
    const sch = load('29-divider-schematic');
    const r2 = sch.components.find((c) => c.ref === 'R2')!;
    const parallel = (doc: SchematicDoc, dx: number, ref: string, id: string) => {
      const src = doc.components.find((c) => c.ref === 'R2')!;
      return { ...doc, components: [...doc.components, { ...src, id, ref, x: src.x + dx, mount: undefined }] };
    };
    void r2;
    // Schematic: R3 drawn exactly on top of R2 (same pins = in parallel). Breadboard: R4 likewise.
    const s2 = parallel(sch, 0, 'R3', 'r3');
    const b2 = rename(parallel(load('29-divider-breadboard'), 0, 'R4', 'r4'), { R2: 'R5' });
    const r = compare(s2, b2);
    expect(r.ok).toBe(true);
    const amb = r.findings.find((f) => f.kind === 'ambiguous');
    expect(amb?.severity).toBe('info');
  });

  it('a user-confirmed pairing is respected even when it makes the wiring disagree', () => {
    const sch = edit(load('29-divider-schematic'), 'R2', () => ({ value: '1k' }));
    const bb = edit(load('29-divider-breadboard'), 'R2', () => ({ value: '1k' }));
    const id = (d: SchematicDoc, ref: string) => d.components.find((c) => c.ref === ref)!.id;
    const r = compareWithReference(side(sch), side(bb), { pairs: [[id(sch, 'R1'), id(bb, 'R2')], [id(sch, 'R2'), id(bb, 'R1')]] });
    expect(r.ok).toBe(false);
    expect(r.pairs.filter((p) => p.how === 'user').length).toBe(2);
  });

  it('regions: two schematics in one drawing, compared without changing it', () => {
    const a = load('29-divider-schematic');
    const b = rename(load('29-divider-schematic'), { R1: 'RX', R2: 'RY', U1: 'PS' });
    const doc = merge(a, b);
    const { getSym, nl } = side(doc);
    const reference = doc.components.filter((c) => c.id.startsWith('s-')).map((c) => c.id);
    const r = compareDocument(doc, getSym, nl, { reference });
    expect(r.ok).toBe(true);
    expect([...r.targetIds].some((x) => x.startsWith('s-'))).toBe(false);
    expect(r.pairs.map((p) => `${p.aRef}=${p.bRef}`).sort()).toEqual(['R1=RX', 'R2=RY', 'U1=PS']);
    // A mistake in the target region only.
    const broken = { ...doc, wires: doc.wires.filter((w) => w.id !== doc.wires.find((x) => !x.id.startsWith('s-'))!.id) };
    const r2 = compareDocument(broken, getSymOf(broken), extractNetlist(broken, getSymOf(broken)), { reference, target: [...r.targetIds] });
    expect(r2.ok).toBe(false);
  });

  it('nodes and branches for the simulation comparison', () => {
    const r = compare(load('29-divider-schematic'), reverse(load('29-divider-breadboard'), 'R1'));
    expect(r.nodes.length).toBe(3);
    expect(r.nodes[0].ground).toBe(true);
    expect(r.nodes.filter((n) => n.ground).length).toBe(1);
    expect(r.branches.map((b) => `${b.label}:${b.flip}`).sort()).toEqual(['R1:true', 'R2:false']);
  });
});

describe('experiment templates', () => {
  it('every template is a practice pair from examples/v2, never labelled official', async () => {
    const { EXPERIMENTS, templateText, TEMPLATE_NOTE } = await import('./experiments');
    expect(EXPERIMENTS.map((t) => [t.schematic, t.breadboard])).toEqual(pairs.map(([, s, b]) => [s, b]));
    expect(EXPERIMENTS.every((t) => !t.official)).toBe(true);
    expect(TEMPLATE_NOTE).toMatch(/not official EIM experiments/);
    for (const t of EXPERIMENTS) {
      const sch = parseProject(await templateText(t.schematic)).doc;
      const bb = parseProject(await templateText(t.breadboard)).doc;
      // The bundled text is the file itself.
      expect(await templateText(t.schematic)).toBe(fs.readFileSync(`examples/v2/${t.schematic}.schematic.json`, 'utf8'));
      const done = compareWithReference(side(sch), side(bb));
      expect(done.current).toBe('breadboard');
      expect(text(done)).toBe('');
      // A fresh copy with nothing built yet: the schematics are compared, not a breadboard.
      const fresh = compareWithReference(side(sch), side(sch));
      expect(fresh.current).toBe('schematic');
      expect(fresh.ok).toBe(true);
    }
    await expect(templateText('nope')).rejects.toThrow(/missing/);
  });

  it('a build in progress lists what is still missing', () => {
    const sch = load('29-divider-schematic');
    const bb = remove(remove(load('29-divider-breadboard'), 'R1'), 'R2');
    const r = compareWithReference(side(sch), side(bb));
    expect(r.current).toBe('breadboard');
    expect(r.findings.filter((f) => f.kind === 'missing-part').map((f) => f.schematic.length)).toEqual([1, 1]);
    expect(r.ok).toBe(false);
  });
});

describe('verification builds (examples/v2/verify): equivalent layouts pass, each mistake is found', () => {
  const builds = verifyBuilds();
  it('the templates list exactly these builds', async () => {
    const { EXPERIMENTS, templateText } = await import('./experiments');
    const listed = EXPERIMENTS.flatMap((t) => t.builds.map((b) => ({ template: t.id, file: b.file, correct: b.correct })));
    expect(listed).toEqual(builds.map((b) => ({ template: b.template, file: `verify/${b.file}`, correct: b.expect.ok })));
    for (const b of listed) expect(await templateText(b.file)).toBe(fs.readFileSync(`examples/v2/${b.file}.schematic.json`, 'utf8'));
  });

  it.each(builds.map((b) => [b.file, b] as const))('%s', (_f, b) => {
    const bb = parseProject(fs.readFileSync(`examples/v2/verify/${b.file}.schematic.json`, 'utf8')).doc;
    // Drawn cleanly: no open wire ends or pins on wires; parts seated as intended.
    expect(side(bb).nl.diagnostics.filter((d) => d.severity !== 'info' && d.code !== 'unconnected-pin' && d.code !== 'unconnected-part').map((d) => d.code)).toEqual([]);
    const r = compare(load(b.schematic), bb);
    if (b.expect.ok) {
      expect(text(r)).toBe('');
      expect(r.ok).toBe(true);
    } else {
      expect(r.findings.filter((f) => f.severity !== 'info').map((f) => f.kind)).toEqual(b.expect.kinds);
      // Every problem points at something to show.
      for (const f of r.findings) expect(f.breadboard.length + f.schematic.length).toBeGreaterThan(0);
    }
  });
});

describe('simulation comparison', () => {
  const run = (sch: SchematicDoc, bb: SchematicDoc, analysis?: 'dc' | 'tran') => {
    const a = side(sch);
    const b = side(bb);
    const cmp = compareWithReference(a, b);
    return { cmp, sim: simulateAndCompare(cmp, { ...a, ids: cmp.referenceIds }, { ...b, ids: cmp.targetIds }, analysis) };
  };

  it.each(pairs)('%s: both views give the same results', (_n, s, b) => {
    const { sim } = run(load(s), load(b));
    expect(sim.problems).toEqual([]);
    expect(sim.rows.filter((r) => !r.ok).map((r) => `${r.label} ${r.measure}: ${simValue(r.a, r.unit)} vs ${simValue(r.b, r.unit)}`)).toEqual([]);
    expect(sim.status).toBe('match');
    expect(sim.analysis).toBe(load(s).simSetup?.analysis === 'tran' ? 'tran' : 'dc');
    expect(sim.rows.some((r) => r.kind === 'voltage') && sim.rows.some((r) => r.kind === 'current')).toBe(true);
  });

  it('one document holding both views: one simulation, the same results', () => {
    const doc = merge(load('29-divider-schematic'), load('29-divider-breadboard'));
    const { getSym, nl } = side(doc);
    const r = compareDocument(doc, getSym, nl);
    const sim = simulateAndCompare(r, { doc, getSym, nl, ids: r.schematicIds }, { doc, getSym, nl, ids: r.targetIds });
    expect(sim.status).toBe('match');
    expect(sim.rows.find((x) => /R1 pin 2/.test(x.label))?.a).toBeCloseTo(6, 6);
  });

  it('a wiring mistake: different readings, explained by the wiring', () => {
    const bb = parseProject(fs.readFileSync('examples/v2/verify/29-divider-wrong-column.schematic.json', 'utf8')).doc;
    const { sim } = run(load('29-divider-schematic'), bb);
    expect(sim.status).toBe('mismatch');
    expect(sim.summary).toMatch(/The wiring differs/);
    const vout = sim.rows.find((x) => /R1 pin 2 and R2 pin 1/.test(x.label))!;
    expect(simValue(vout.a, 'V')).toBe('6.000 V');
    expect(vout.ok).toBe(false);
  });

  it('a wrong value: the wiring matches, the readings do not', () => {
    const { cmp, sim } = run(load('29-divider-schematic'), edit(load('29-divider-breadboard'), 'R2', () => ({ value: '2.2k' })));
    expect(kinds(cmp)).toEqual(['value']);
    expect(sim.status).toBe('mismatch');
    const vout = sim.rows.find((x) => /R1 pin 2/.test(x.label))!;
    expect(vout.b).toBeCloseTo((9 * 2.2) / 3.2, 3);
    expect(sim.rows.find((x) => x.label === 'I(R1)')!.ok).toBe(false);
  });

  it('transient: a 555 without its TRIG–THR jumper does not oscillate', () => {
    const bb = parseProject(fs.readFileSync('examples/v2/verify/35-555-missing-jumper.schematic.json', 'utf8')).doc;
    const { sim } = run(load('35-555-astable-schematic'), bb);
    expect(sim.status).toBe('mismatch');
    // The timing capacitor never charges: its maximum differs (6 V against 0 V) …
    const vc = sim.rows.find((r) => /TRIG/.test(r.label) && r.measure === 'max')!;
    expect([simValue(vc.a, 'V'), simValue(vc.b, 'V'), vc.ok]).toEqual(['6.000 V', '0 V', false]);
    // … and a flat signal has no frequency to compare.
    expect(sim.rows.some((r) => r.measure === 'frequency' && /TRIG/.test(r.label))).toBe(false);
  });

  it('a reversed resistor: its current is compared with the right sign', () => {
    const { sim } = run(load('29-divider-schematic'), reverse(load('29-divider-breadboard'), 'R1'));
    expect(sim.status).toBe('match');
  });

  it('an unsupported part: not compared, and not blamed on the wiring', () => {
    const { sim } = run(load('35-555-astable-schematic'), edit(load('35-555-astable-breadboard'), 'U1', () => ({ value: 'XYZ555' })), 'dc');
    expect(sim.status).toBe('unsupported');
    expect(sim.problems.map((p) => p.view)).toEqual(['breadboard']);
    expect(sim.summary).toMatch(/no simulation model.*says nothing about your wiring/);
  });

  it('a simulation that cannot be solved: reported as failed, with the reason', () => {
    // A jumper straight from + to − on the breadboard shorts MEGO.
    const bb = load('29-divider-breadboard');
    const board = bb.components.find((c) => c.symbolId === 'bb-half-400')!;
    const sym = resolveSymbol('bb-half-400');
    const at = (hole: string) => pinWorldPositions(board, sym)[sym.pins.findIndex((p) => p.id === hole)];
    const jumper = { ...bb.wires.find((w) => w.style === 'jumper')!, id: 'short', a: at('TN26'), b: at('TP26'), via: undefined, route: undefined };
    const { cmp, sim } = run(load('29-divider-schematic'), { ...bb, wires: [...bb.wires, jumper] });
    expect(cmp.ok).toBe(false);
    expect(sim.status).toBe('failed');
    expect(sim.problems.some((p) => p.view === 'breadboard')).toBe(true);
  });

  it('DC on an oscillator is not a mismatch: it says why it could not be compared', () => {
    const { sim } = run(load('35-555-astable-schematic'), load('35-555-astable-breadboard'), 'dc');
    expect(sim.status).toBe('failed');
    expect(sim.problems.length).toBeGreaterThan(0);
  });
});

describe('Compare panel: one side absent (no reference, no regions)', () => {
  it('reports what is missing and lists no misleading "only in one view" findings', async () => {
    const { compareNow } = await import('../ui/compareUi');
    const { emptyDoc } = await import('../../editor/tools/docOps');
    const sch = load('23-555-astable');
    const gs = (id: string) => sch.symbols[id] ?? resolveSymbol(id);
    const a = compareNow(sch, gs, {}, {}, null);
    expect(a.absent).toBe('build');
    expect(a.findings).toEqual([]);
    expect(Object.keys(a.status)).toEqual([]);
    const bb = load('35-555-astable-breadboard');
    const gb = (id: string) => bb.symbols[id] ?? resolveSymbol(id);
    expect(compareNow(bb, gb, {}, {}, null).absent).toBe('schematic');
    expect(compareNow(emptyDoc(), resolveSymbol as (id: string) => SymbolDef, {}, {}, null).absent).toBe('both');
    // Both views present: compared as before.
    const both = load('35-555-astable-schematic');
    const merged = { ...both, components: [...both.components, ...bb.components.map((c) => ({ ...c, id: `b:${c.id}` }))], wires: [...both.wires, ...bb.wires.map((w) => ({ ...w, id: `b:${w.id}` }))], symbols: { ...both.symbols, ...bb.symbols } };
    const gm = (id: string) => merged.symbols[id] ?? resolveSymbol(id);
    expect(compareNow(merged, gm, {}, {}, null).absent).toBeUndefined();
  });
});
