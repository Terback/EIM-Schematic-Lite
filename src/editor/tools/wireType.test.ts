import { describe, expect, it } from 'vitest';
import { resolveSymbol } from '../../library/registry';
import { symbolWireKind } from './wireType';

describe('symbolWireKind', () => {
  it('classifies boards, parts, schematic symbols', () => {
    expect(symbolWireKind(resolveSymbol('bb-half-400'))).toBe('hole');
    expect(symbolWireKind(resolveSymbol('bb-led'))).toBe('physical');
    expect(symbolWireKind(resolveSymbol('resistor_us'))).toBe('symbol');
    expect(symbolWireKind({ ...resolveSymbol('resistor_us'), representation: 'block', instrument: { type: 'board' } as never })).toBe('block');
    expect(symbolWireKind({ ...resolveSymbol('resistor_us'), instrument: { type: 'module' } as never })).toBe('product');
  });
});
