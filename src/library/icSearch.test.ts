// V2 IC library: searching a part number finds the schematic symbol first, the package next.
import { describe, expect, it } from 'vitest';
import { searchSymbols } from './search';
import { BUILTIN_SYMBOLS } from './builtin/symbols';
import { BREADBOARD_SYMBOLS } from './breadboard/parts';
import { IC_DEVICES, icSymbolIds } from './ics/devices';

describe('IC search order', () => {
  it('part number: schematic representation before the DIP-8 package; the package is still found', () => {
    const list = [...BUILTIN_SYMBOLS, ...BREADBOARD_SYMBOLS];
    for (const d of IC_DEVICES) {
      const ids = searchSymbols(d.part, list).map((s) => s.id);
      const pkg = icSymbolIds(d).package;
      expect(ids).toContain(pkg);
      const first = ids[0];
      expect(first, d.part).not.toBe(pkg);
      expect(ids.indexOf(first)).toBeLessThan(ids.indexOf(pkg));
    }
  });
});
