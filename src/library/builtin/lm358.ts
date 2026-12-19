// LM358 dual operational amplifier, schematic units (V2). The LM358 has two amplifiers in one
// 8-pin package that share the supply pins (TI LM358 datasheet, D / P package):
//   amplifier A: 1 OUT, 2 IN−, 3 IN+     amplifier B: 7 OUT, 6 IN−, 5 IN+     8 VCC (V+), 4 GND (V−)
// Each unit is its own schematic symbol (KiCad style: one package, two units). Pin ids are the
// package pin numbers, so the A / B choice in Properties swaps the symbol and keeps the wires, and
// a unit compares pin for pin with a physical LM358 DIP-8 (src/sim/verify/compare.ts). Both units
// show V+ and V−: in a drawing with both units the supply pins appear twice and are the same pins.

import type { PinDef, SimBinding, SymbolDef, SymbolText } from '../../types';
import { line, minus, plus, poly } from '../../symbols/draw';

export type Lm358Unit = 'A' | 'B';
export const LM358_UNITS: Lm358Unit[] = ['A', 'B'];
export const lm358UnitId = (u: Lm358Unit) => `lm358_${u.toLowerCase()}`;

/** Package pins of each unit: + input, − input, output. */
export const LM358_UNIT_PINS: Record<Lm358Unit, { inp: string; inn: string; out: string }> = {
  A: { inp: '3', inn: '2', out: '1' },
  B: { inp: '5', inn: '6', out: '7' },
};
export const LM358_VP = '8';
export const LM358_VN = '4';

/** The unit of an LM358 unit symbol (an `--earlier` copy too), else null. */
export function lm358UnitOf(symbolId: string): Lm358Unit | null {
  const base = symbolId.replace(/--earlier(-\d+)?$/, '');
  return LM358_UNITS.find((u) => lm358UnitId(u) === base) ?? null;
}

/** Simulation binding of a unit: the single op-amp model on that unit's pins. */
export const lm358UnitBinding = (u: Lm358Unit): SimBinding => ({
  model: 'opamp',
  pins: { inp: LM358_UNIT_PINS[u].inp, inn: LM358_UNIT_PINS[u].inn, out: LM358_UNIT_PINS[u].out, vp: LM358_VP, vn: LM358_VN },
});

const num = (x: number, y: number, text: string, anchor: SymbolText['anchor']): SymbolText => ({ x, y, text, size: 7, anchor, role: 'pin-number' });

function unit(u: Lm358Unit): SymbolDef {
  const p = LM358_UNIT_PINS[u];
  const n = u === 'A' ? 1 : 2;
  const pins: PinDef[] = [
    { id: p.inn, x: -40, y: -10, name: `${n}IN−` },
    { id: p.inp, x: -40, y: 10, name: `${n}IN+` },
    { id: p.out, x: 40, y: 0, name: `${n}OUT` },
    { id: LM358_VP, x: 0, y: -30, name: 'VCC' },
    { id: LM358_VN, x: 0, y: 30, name: 'GND' },
  ];
  const body =
    line(-40, -10, -20, -10) + line(-40, 10, -20, 10) + line(25, 0, 40, 0) +
    poly([[-20, -25], [-20, 25], [25, 0]], true) +
    minus(-14, -10) + plus(-14, 10) +
    line(0, -30, 0, -14) + line(0, 14, 0, 30);
  return {
    id: lm358UnitId(u),
    name: `LM358 Dual Op-Amp (amplifier ${u})`,
    category: 'Integrated Circuits',
    refPrefix: 'U',
    defaultValue: 'LM358',
    kind: 'builtin',
    description: `Amplifier ${u} of an LM358 dual op-amp (pins ${p.inp} +, ${p.inn} −, ${p.out} out; supply 8 V+, 4 V−). Choose amplifier A or B in Properties. Not rail-to-rail: output up to V+ − 1.5 V, inputs from V− to V+ − 1.5 V.`,
    body,
    pins,
    texts: [
      num(-34, -13, p.inn, 'middle'),
      num(-34, 7, p.inp, 'middle'),
      num(34, -3, p.out, 'middle'),
      num(4, -24, LM358_VP, 'start'),
      num(4, 26, LM358_VN, 'start'),
    ],
    bounds: { x: -40, y: -30, w: 80, h: 60 },
    refPos: { x: 16, y: -22 },
    valuePos: { x: 16, y: 22 },
    keywords: ['lm358', 'op-amp', 'opamp', 'operational amplifier', 'dual', 'amplifier', 'comparator', `amplifier ${u.toLowerCase()}`],
  };
}

/** Amplifier A (listed in the Standard Library) and amplifier B (chosen in Properties). */
export const LM358_SYMBOLS: SymbolDef[] = LM358_UNITS.map(unit);
