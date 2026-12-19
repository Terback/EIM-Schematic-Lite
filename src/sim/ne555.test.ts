// NE555 model recognition: the Standard Library 555, an embedded copy of its definition (as a
// project file can carry), a custom IC made from it ("Edit pins…"), and the Generic DIP-8.
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import type { SchematicDoc, SymbolDef } from '../types';
import { portableSymbol } from '../persistence/serialize';
import { BUILTIN_BY_ID } from '../library/builtin/symbols';
import { resolveSymbol } from '../library/registry';
import { simBindingOf } from './models/compile';
import { simulateDc } from './analyze';
import { circuit } from './testkit';

const ne555 = BUILTIN_BY_ID.ne555;

/** A 555 astable built from labels: VCC = 9 V, R1 1k, R2 10k, C1 10 µF. */
function astable(symbolId = 'ne555', value = 'NE555') {
  const b = circuit()
    .part('vsource_dc', 'V1', '9V')
    .part(symbolId, 'U1', value)
    .part('resistor_us', 'R1', '1k')
    .part('resistor_us', 'R2', '10k')
    .part('capacitor', 'C1', '10u');
  b.net('VCC', 'V1.+', 'U1.8', 'U1.4', 'R1.1').net('DIS', 'U1.7', 'R1.2', 'R2.1').net('TH', 'U1.6', 'U1.2', 'R2.2', 'C1.1').net('GND', 'V1.-', 'U1.1', 'C1.2');
  return b.doc;
}
const run = (doc: SchematicDoc) => simulateDc(doc, (sid) => doc.symbols[sid] ?? resolveSymbol(sid));
/** The 555 is simulated: a result for U1 and no unsupported-part diagnostic. */
const modelled = (doc: SchematicDoc) => {
  const res = run(doc);
  const u1 = doc.components.find((c) => c.ref === 'U1')!;
  return !!res.parts.get(u1.id) && res.compiled.parts.get(u1.id)?.model === 'timer' && !res.diagnostics.some((d) => d.code === 'sim-unsupported');
};

describe('NE555 model recognition', () => {
  it('the Standard Library NE555 is bound to the timer model', () => {
    expect(simBindingOf(ne555)?.model).toBe('timer');
    expect(modelled(astable())).toBe(true);
  });

  it('an embedded copy of the definition (sim stripped, as in files) still binds', () => {
    const copy = portableSymbol(ne555);
    expect(copy.sim).toBeUndefined();
    expect(simBindingOf(copy)?.model).toBe('timer');
    const doc = astable();
    expect(modelled({ ...doc, symbols: { ...doc.symbols, ne555: copy } })).toBe(true);
  });

  it('a custom IC made from it is reported as a custom IC with the NE555 hint', () => {
    const doc = astable();
    const custom: SymbolDef = { ...portableSymbol(ne555), id: 'ic_custom', kind: 'ic', category: 'Custom' };
    const d2: SchematicDoc = { ...doc, symbols: { ...doc.symbols, ic_custom: custom }, components: doc.components.map((c) => (c.ref === 'U1' ? { ...c, symbolId: 'ic_custom' } : c)) };
    const un = run(d2).diagnostics.find((d) => d.code === 'sim-unsupported')!;
    expect(un.message).toMatch(/U1 \(NE555 Timer, custom IC\) has no simulation model/);
    expect(un.hint).toMatch(/NE555 Timer/);
  });

  it('the Generic DIP-8 needs a 555 part number, and says so', () => {
    const doc = astable('bb-dip-8', 'IC');
    const un = run(doc).diagnostics.find((d) => d.code === 'sim-unsupported')!;
    expect(un.message).toMatch(/DIP-8 “IC” has no model/);
    expect(un.hint).toMatch(/NE555/);
    expect(modelled(astable('bb-dip-8', 'NE555'))).toBe(true);
  });
});
