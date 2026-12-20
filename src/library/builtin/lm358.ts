// LM358 dual operational amplifier, schematic units (V2). Kept for compatibility: the LM358 is
// now one of the dedicated ICs defined once in src/library/ics (devices.ts: pinout, names,
// binding; symbols.ts: units and block; breadboard/parts.ts: the DIP-8 package). Pin ids are the
// package pin numbers (TI LM358 datasheet, D / P package):
//   amplifier A: 1 OUT, 2 IN−, 3 IN+     amplifier B: 7 OUT, 6 IN−, 5 IN+     8 VCC (V+), 4 GND (V−)

import type { SimBinding, SymbolDef } from '../../types';
import { DUAL_UNIT_PINS, IC_BY_KEY, IC_UNITS, icRefOf, unitBinding, type IcUnit } from '../ics/devices';
import { IC_UNIT_SYMBOLS } from '../ics/symbols';

export type Lm358Unit = IcUnit;
export const LM358_UNITS: Lm358Unit[] = IC_UNITS;
export const lm358UnitId = (u: Lm358Unit) => `lm358_${u.toLowerCase()}`;

/** Package pins of each unit: + input, − input, output. */
export const LM358_UNIT_PINS = DUAL_UNIT_PINS;
export const LM358_VP = '8';
export const LM358_VN = '4';

/** The unit of an LM358 unit symbol (an `--earlier` copy too), else null. */
export function lm358UnitOf(symbolId: string): Lm358Unit | null {
  const r = icRefOf(symbolId);
  return r && r.device.key === 'lm358' && r.rep === 'unit' ? r.unit! : null;
}

/** Simulation binding of a unit: the single op-amp model on that unit's pins. */
export const lm358UnitBinding = (u: Lm358Unit): SimBinding => unitBinding(IC_BY_KEY.lm358, u);

/** Amplifier A (listed in the Standard Library) and amplifier B (chosen in Properties). */
export const LM358_SYMBOLS: SymbolDef[] = LM358_UNITS.map((u) => IC_UNIT_SYMBOLS[u].find((s) => s.id === lm358UnitId(u))!);
