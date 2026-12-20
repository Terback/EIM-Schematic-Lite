// Automatic 0 V reference: a breadboard circuit powered by MEGO / Zoolark / a battery needs no GND
// symbol, also next to a schematic that has one; genuine problems are still reported.
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import { parseProject } from '../persistence/serialize';
import { resolveSymbol } from '../library/registry';
import type { SchematicDoc } from '../types';
import { simulateDc } from './analyze';

const fs: { readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');
const load = (f: string): SchematicDoc => parseProject(fs.readFileSync(`examples/v2/${f}.schematic.json`, 'utf8')).doc;

/** Two drawings side by side in one document (ids prefixed, the second moved down). */
function merge(a: SchematicDoc, b: SchematicDoc, dy = 3000): SchematicDoc {
  const p = (id: string) => `m-${id}`;
  return {
    ...a,
    symbols: { ...a.symbols, ...b.symbols },
    components: [...a.components, ...b.components.map((c) => ({ ...c, id: p(c.id), ref: `${c.ref}m`, y: c.y + dy }))],
    wires: [...a.wires, ...b.wires.map((w) => ({ ...w, id: p(w.id), a: { x: w.a.x, y: w.a.y + dy }, b: { x: w.b.x, y: w.b.y + dy } }))],
    texts: [...a.texts, ...b.texts.map((t) => ({ ...t, id: p(t.id), y: t.y + dy }))],
    junctions: [...a.junctions, ...b.junctions.map((j) => ({ ...j, id: p(j.id), y: j.y + dy }))],
    probes: [],
  };
}
const run = (doc: SchematicDoc) => simulateDc(doc, (id) => doc.symbols[id] ?? resolveSymbol(id));
const refDiags = (doc: SchematicDoc) => run(doc).diagnostics.filter((d) => d.code === 'sim-reference' || d.code === 'sim-floating');

describe('automatic 0 V reference', () => {
  it('a MEGO breadboard circuit: one short info message naming MEGO, no GND needed', () => {
    const d = refDiags(load('30-led-switch-breadboard'));
    expect(d.map((x) => [x.severity, x.message])).toEqual([['info', 'Using the negative (−) terminal of MEGO U1 as the 0 V reference.']]);
    expect(d[0].hint).toBeUndefined();
  });

  it('MEGO is the reference, not a VEGO test source in the same circuit', () => {
    const d = refDiags(load('31-potentiometer-breadboard'));
    expect(d.map((x) => x.message)).toEqual(['Using the negative (−) terminal of MEGO U1 as the 0 V reference.']);
  });

  it('a build next to a schematic with GND: no warning, the same readings as alone', () => {
    const bb = load('30-led-switch-breadboard');
    const both = merge(bb, load('30-led-switch-schematic'));
    const d = refDiags(both);
    expect(d.every((x) => x.severity === 'info')).toBe(true);
    expect(d.map((x) => x.message)).toEqual(['Using the negative (−) terminal of MEGO U1 as the 0 V reference for this circuit (it has no GND connection).']);
    const alone = run(bb);
    const merged = run(both);
    const led = bb.components.find((c) => c.ref === 'D1')!.id;
    const cur = (r: ReturnType<typeof run>) => r.parts.get(led)!.i!;
    expect(cur(merged)).toBeCloseTo(cur(alone), 9);
    expect(cur(alone)).toBeGreaterThan(1e-3);
  });

  it('several independent supplies: one message each, never a warning', () => {
    const d = refDiags(merge(load('29-divider-breadboard'), load('30-led-switch-breadboard')));
    expect(d.map((x) => x.severity)).toEqual(['info', 'info']);
    expect(d.map((x) => x.message).sort()).toEqual([
      'Using the negative (−) terminal of MEGO U1 as the 0 V reference.',
      'Using the negative (−) terminal of MEGO U1m as the 0 V reference.',
    ]);
  });

  it('a Zoolark circuit uses its GND terminal', () => {
    expect(refDiags(load('33-zoolark-low-pass-breadboard')).map((x) => x.message)).toEqual(['Using the GND terminal of Zoolark Z1 as the 0 V reference.']);
  });

  it('genuine problems are still reported: floating nets stay warnings', () => {
    const d = run(load('08-common-mistakes')).diagnostics;
    expect(d.some((x) => x.code === 'sim-floating' && x.severity === 'warning')).toBe(true);
    expect(d.some((x) => x.code === 'sim-source-shorted')).toBe(true);
  });
});
