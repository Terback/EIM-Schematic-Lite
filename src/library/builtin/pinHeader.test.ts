import { describe, expect, it } from 'vitest';
import { BUILTIN_BY_ID, BUILTIN_SYMBOLS } from './symbols';
import { HEADER_VARIANTS, headerShape, headerSymbol, parsePinNames, removedHeaderPins } from './pinHeader';
import { swapSymbol } from '../../editor/tools/docOps';
import { componentBodyTexts } from '../../editor/geometry/bounds';
import { parseInstrumentConfig } from '../../editor/instruments';
import type { ComponentInstance, SchematicDoc } from '../../types';

const comp = (symbolId: string, config?: ComponentInstance['config']): ComponentInstance => ({
  id: 'j1', symbolId, name: '', ref: 'J1', value: '', x: 100, y: 100, rotation: 0, mirror: false, showRef: true, showValue: true, config,
});

describe('Pin Header / Connector', () => {
  it('lists one configurable header; old entries stay resolvable but hidden', () => {
    const ids = BUILTIN_SYMBOLS.map((s) => s.id);
    expect(ids).toContain('pin_header_1x4');
    expect(ids).not.toContain('conn_2');
    expect(ids).not.toContain('pin_header');
    expect(BUILTIN_BY_ID.conn_2.pins).toHaveLength(2);
    expect(BUILTIN_BY_ID.pin_header.pins).toHaveLength(4);
    expect(BUILTIN_BY_ID.pin_header_2x20.pins).toHaveLength(40);
    expect(HEADER_VARIANTS).toHaveLength(40);
    expect(headerShape(BUILTIN_BY_ID.conn_2)).toEqual({ rows: 1, perRow: 2 });
  });
  it('1x4 and 1x2 keep the old pin positions and bounds', () => {
    const h = headerSymbol(1, 4);
    expect(h.pins.map((p) => [p.id, p.x, p.y])).toEqual(BUILTIN_BY_ID.pin_header.pins.map((p) => [p.id, p.x, p.y]));
    expect(h.bounds).toEqual(BUILTIN_BY_ID.pin_header.bounds);
    expect(headerSymbol(1, 2).pins.map((p) => [p.id, p.x, p.y])).toEqual(BUILTIN_BY_ID.conn_2.pins.map((p) => [p.id, p.x, p.y]));
    expect(h.defaultValue).toBe('Conn_01x04');
    expect(headerSymbol(2, 6).defaultValue).toBe('Conn_02x06');
  });
  it('all pins on the grid; double row numbers odd left, even right', () => {
    for (const s of HEADER_VARIANTS) for (const p of s.pins) expect([p.x % 10, p.y % 10].map(Math.abs)).toEqual([0, 0]);
    const d = headerSymbol(2, 3);
    expect(d.pins.filter((p) => p.x < 0).map((p) => p.id)).toEqual(['1', '3', '5']);
    expect(d.pins.filter((p) => p.x > 0).map((p) => p.id)).toEqual(['2', '4', '6']);
  });
  it('resizing keeps retained pin ids and their wires', () => {
    const doc: SchematicDoc = {
      components: [comp('pin_header_1x4')],
      wires: [{ id: 'w1', a: { x: 70, y: 110 }, b: { x: 20, y: 110 } }],
      junctions: [], texts: [], symbols: {},
    } as unknown as SchematicDoc;
    expect(removedHeaderPins(headerSymbol(1, 4), headerSymbol(1, 2))).toEqual(['3', '4']);
    const next = swapSymbol(doc, ['j1'], headerSymbol(1, 6), (id) => BUILTIN_BY_ID[id]);
    // Pin 3 moves from local y = 10 to y = −10 (the header stays centred): the wire end follows it.
    expect(next.wires.some((w) => (w.a.x === 70 && w.a.y === 90) || (w.b.x === 70 && w.b.y === 90))).toBe(true);
  });
  it('per-instance pin names and number visibility', () => {
    const sym = BUILTIN_BY_ID.pin_header_1x4;
    expect(componentBodyTexts(comp(sym.id), sym).map((t) => t.text)).toEqual(['1', '2', '3', '4']);
    const named = componentBodyTexts(comp(sym.id, { pinNames: ['VCC', '', 'SDA'], showPinNumbers: false }), sym).map((t) => t.text);
    expect(named).toEqual(['VCC', 'SDA']);
  });
  it('sanitises pin names from files', () => {
    expect(parsePinNames(['A', 5, 'x'.repeat(40), '', ' '])).toEqual(['A', '', 'x'.repeat(24)]);
    expect(parsePinNames('nope')).toBeUndefined();
    expect(parseInstrumentConfig({ pinNames: ['GND'] })).toEqual({ pinNames: ['GND'] });
  });
});
