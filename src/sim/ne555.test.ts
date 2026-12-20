// NE555 model recognition: the Standard Library 555, an embedded copy of its definition (as a
// project file can carry), a custom IC made from it ("Edit pins…"), and the Generic DIP-8.
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import type { SchematicDoc, SymbolDef } from '../types';
import { portableSymbol } from '../persistence/serialize';
import { BUILTIN_BY_ID } from '../library/builtin/symbols';
import { resolveSymbol } from '../library/registry';
import { simBindingOf } from './models/compile';
import { builtinTwin } from './models/recover';
import { generateIcSymbol, icSpecFromSymbol } from '../library/custom/icGenerator';
import { swapSymbol } from '../editor/tools/docOps';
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

  /** What "Edit pins…" → Apply produced before the fix: the dialog's spec (no default value), new id. */
  const oldApply = (id: string, edit: (s: ReturnType<typeof icSpecFromSymbol>) => ReturnType<typeof icSpecFromSymbol> = (s) => s): SymbolDef => {
    const sp = edit(icSpecFromSymbol(ne555));
    return generateIcSymbol({ id, name: sp.name, refPrefix: sp.refPrefix, pins: sp.pins, category: 'Custom' });
  };
  const useSymbol = (doc: SchematicDoc, sym: SymbolDef): SchematicDoc => ({
    ...doc,
    symbols: { ...doc.symbols, [sym.id]: sym },
    components: doc.components.map((c) => (c.ref === 'U1' ? { ...c, symbolId: sym.id } : c)),
  });

  it('an unchanged copy from the old "Edit pins…" Apply is recognised and can be restored (never automatically)', () => {
    for (const copy of [oldApply('ic-abc123'), { ...portableSymbol(ne555), id: 'ic_custom', kind: 'ic' as const, category: 'Custom' }]) {
      expect(builtinTwin(copy)?.id).toBe('ne555');
      const doc = useSymbol(astable(), copy);
      // Not simulated as it is: no model is assigned on its own.
      expect(modelled(doc)).toBe(false);
      const un = run(doc).diagnostics.find((d) => d.code === 'sim-unsupported')!;
      expect(un.message).toMatch(/U1 \(NE555 Timer\) is an unchanged copy of the built-in NE555 Timer/);
      const u1 = doc.components.find((c) => c.ref === 'U1')!;
      expect(un.fix).toEqual({ kind: 'restore-builtin', symbol: 'ne555', components: [u1.id], label: 'Restore NE555 Timer' });
      // Restoring (what the button does): same wires, the copy is pruned, the 555 simulates again.
      const fixed = swapSymbol(doc, un.fix!.components, ne555, (sid) => doc.symbols[sid] ?? resolveSymbol(sid));
      expect(fixed.wires).toEqual(doc.wires);
      expect(fixed.components.find((c) => c.ref === 'U1')).toEqual({ ...u1, symbolId: 'ne555' });
      expect(fixed.symbols[copy.id]).toBeUndefined();
      expect(modelled(fixed)).toBe(true);
    }
  });

  it('a genuinely customised IC stays a drawing: no model, no restore offered', () => {
    const variants: SymbolDef[] = [
      oldApply('ic-renamed', (s) => ({ ...s, pins: s.pins.map((p) => (p.name === 'CV' ? { ...p, name: 'CTRL' } : p)) })),
      oldApply('ic-moved', (s) => ({ ...s, pins: s.pins.map((p) => (p.name === 'CV' ? { ...p, side: 'right' as const } : p)) })),
      oldApply('ic-extra', (s) => ({ ...s, pins: [...s.pins, { ...s.pins[0], id: '9', number: '9', name: 'NC' }] })),
      oldApply('ic-name', (s) => ({ ...s, name: 'My 555' })),
      { ...oldApply('ic-body'), body: oldApply('ic-body').body + '<circle cx="0" cy="0" r="2"/>' },
    ];
    for (const v of variants) {
      expect(builtinTwin(v), v.id).toBeNull();
      const doc = useSymbol(astable(), v);
      expect(modelled(doc)).toBe(false);
      const un = run(doc).diagnostics.find((d) => d.code === 'sim-unsupported')!;
      expect(un.message, v.id).toMatch(/custom IC\) has no simulation model/);
      expect(un.hint).toMatch(/NE555 Timer/);
      expect(un.fix).toBeUndefined();
    }
    // The built-in itself and official symbols are never "twins".
    expect(builtinTwin(ne555)).toBeNull();
  });

  it('the Generic DIP-8 needs a 555 part number, and says so', () => {
    const doc = astable('bb-dip-8', 'IC');
    const un = run(doc).diagnostics.find((d) => d.code === 'sim-unsupported')!;
    expect(un.message).toMatch(/DIP-8 “IC” has no model/);
    expect(un.hint).toMatch(/NE555/);
    expect(modelled(astable('bb-dip-8', 'NE555'))).toBe(true);
  });
});
