// Owner decisions of 2026-12-19 (after M6): Zoolark amplitude is a peak value labelled Vpk; the
// breadboard topology is defined per board model (continuous rails as the provisional assumption,
// split rails possible by data); unknown board models are reported, never guessed.
import '../persistence/serialize';
import { describe, expect, it } from 'vitest';
import type { SchematicDoc, SymbolDef } from '../types';
import { BUILTIN_BY_ID } from '../library/builtin/symbols';
import { resolveSymbol } from '../library/registry';
import { extractNetlist } from './netlist/extract';
import { terminalKey } from './netlist/identity';
import { BOARD_TOPOLOGY, boardModelId, boardTopology, stripName, stripOfHole, type BoardTopology } from './netlist/boardTopology';
import { zoolarkWave } from './models/instruments';
import { ZOOLARK_AMPLITUDE_NOTE } from '../editor/instruments';
import { circuit, id } from './testkit';

describe('breadboard topology per board model', () => {
  it('both supported boards are defined, with continuous rails marked provisional', () => {
    for (const m of ['bb-half-400', 'bb-full-830']) {
      const t = boardTopology(BUILTIN_BY_ID[m]);
      expect(t?.rails, m).toBe('continuous');
      expect(t?.provisional).toBe(true);
      expect(t?.source).toMatch(/Fritzing/);
    }
    // An embedded older copy of a board is the same model.
    expect(boardModelId('bb-half-400--earlier-2')).toBe('bb-half-400');
    expect(boardTopology({ id: 'bb-full-830--earlier' })).toBe(BOARD_TOPOLOGY['bb-full-830']);
  });

  it('split rails are expressible as data: one node per column range', () => {
    const split: BoardTopology = { rails: { segments: [[1, 25], [26, 50]] }, source: 'test', provisional: false };
    expect(stripOfHole('TN3', split)).toBe('TN:1-25');
    expect(stripOfHole('TN25', split)).toBe('TN:1-25');
    expect(stripOfHole('TN26', split)).toBe('TN:26-50');
    expect(stripOfHole('BP61', split)).toBeNull();
    expect(stripOfHole('C12', split)).toBe('AE12');
    expect(stripOfHole('TN3')).toBe('TN');
    expect(stripName('TN:1-25')).toBe('rail TN (top), columns 1–25');
    expect(stripName('FJ7')).toBe('column 7, rows F–J');
    expect(stripName('BP')).toBe('rail BP (bottom)');
  });

  it('an unknown breadboard model joins nothing and is reported', () => {
    const mystery: SymbolDef = { ...BUILTIN_BY_ID['bb-half-400'], id: 'bb-mystery', name: 'Mystery board' };
    const b = circuit().part('bb-half-400', 'BB1', '');
    const doc: SchematicDoc = {
      ...b.doc,
      symbols: { ...b.doc.symbols, 'bb-mystery': mystery },
      components: b.doc.components.map((c) => ({ ...c, symbolId: 'bb-mystery' })),
    };
    const nl = extractNetlist(doc, (sid) => doc.symbols[sid] ?? resolveSymbol(sid));
    const net = (h: string) => nl.netOfTerminal.get(terminalKey({ component: id('BB1'), pin: h }));
    expect(net('A10')).not.toBe(net('B10'));
    expect(net('TN2')).not.toBe(net('TN3'));
    const d = nl.diagnostics.find((x) => x.code === 'board-topology-unknown')!;
    expect(d.severity).toBe('warning');
    expect(d.message).toMatch(/Mystery board/);
    // The supported board: no such warning.
    expect(extractNetlist(b.doc, resolveSymbol).diagnostics.some((x) => x.code === 'board-topology-unknown')).toBe(false);
  });
});

describe('Zoolark amplitude is a peak value (Vpk)', () => {
  const z = (amplitude: string) => ({ id: 'z', symbolId: 'eim-zoolark', ref: 'Z1', value: '', x: 0, y: 0, rotation: 0 as const, mirror: false, name: '', showRef: true, showValue: true, config: { instrumentMode: 'function-generator' as const, waveform: 'sine' as const, amplitude, frequency: '1', frequencyUnit: 'kHz' as const, dcOffset: '0' } });
  it('2 means offset ± 2 V (4 Vpp)', () => {
    const w = zoolarkWave(z('2'));
    expect(w.ok && w.wave.amplitude).toBe(2);
  });
  it('labels and errors say Vpk and distinguish it from Vpp, without claiming hardware equivalence', () => {
    const w = zoolarkWave(z('5'));
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.errors[0]).toMatch(/−4 to 4 Vpk \(set: 5 Vpk\)/);
    expect(ZOOLARK_AMPLITUDE_NOTE).toMatch(/Vpk/);
    expect(ZOOLARK_AMPLITUDE_NOTE).toMatch(/Vpp = 2 × Vpk/);
    expect(ZOOLARK_AMPLITUDE_NOTE).toMatch(/not yet verified against a physical Zoolark/);
  });
});
