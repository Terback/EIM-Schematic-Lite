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
import { breadboardPairs } from '../examples/build';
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

  it('a duplicate reference within one view is still reported', () => {
    const bb = load('29-divider-breadboard');
    const dup = edit(bb, 'R2', () => ({ ref: 'R1' }));
    const r = compare(load('29-divider-schematic'), dup);
    expect(kinds(r)).toContain('duplicate-ref');
    expect(side(dup).nl.diagnostics.some((d) => d.code === 'duplicate-ref')).toBe(true);
  });
});

describe('mistakes on the breadboard are found', () => {
  it('a resistor moved one column: missing connections, with the strips named', () => {
    const r = compare(load('29-divider-schematic'), shift(load('29-divider-breadboard'), 'R2', 10));
    expect(r.ok).toBe(false);
    expect(kinds(r)).toContain('missing-connection');
    expect(text(r)).toMatch(/R1 pin 2.*R2 pin 1|R2 pin 1.*R1 pin 2/s);
    expect(text(r)).toMatch(/column 14, rows A–E/);
    expect(text(r)).toMatch(/column 15, rows A–E/);
    const f = r.findings.find((x) => x.kind === 'missing-connection')!;
    expect(f.schematic.length).toBeGreaterThan(0);
    expect(f.breadboard.length).toBeGreaterThan(0);
    expect(f.holes?.length).toBeGreaterThan(0);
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
    const extra = edit(bb, 'R2', () => ({ ref: 'R9' }));
    const r = compare(load('29-divider-schematic'), extra);
    expect(kinds(r)).toEqual(expect.arrayContaining(['missing-part', 'extra-part']));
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
    expect(text(compare(load('30-led-switch-schematic'), reverse(bb, 'SW1')))).toBe('');
  });

  it('parts without a reference are reported, not guessed', () => {
    const r = compare(load('29-divider-schematic'), edit(load('29-divider-breadboard'), 'R2', () => ({ ref: 'R?' })));
    expect(kinds(r)).toEqual(expect.arrayContaining(['unnamed', 'missing-part']));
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
