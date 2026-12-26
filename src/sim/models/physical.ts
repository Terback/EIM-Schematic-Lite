// Breadboard Library parts → the existing electrical models (V2 Milestone 6). Pure.
//
// A physical part uses the same model as its schematic symbol. Where the pin order depends on the
// device (TO-92, TO-220, DIP), the part number in the value selects a pinout from the
// manufacturer's datasheet; an unknown part number is reported, never guessed. Parts without an
// electrical model (buzzer, microphone) are reported as unsupported.
//
// Sources:
//  - Tactile button (4 legs): the legs 7.62 mm apart (across the channel: pins 1–3 and 2–4) are
//    always connected; pressing joins the two sides (Fritzing core/pushbutton_4_horizontal.fzp
//    buses + breadboard/basic_pbutton.svg leg positions, fritzing-parts 27535f2; data only).
//  - Slide switch: the middle pin (2) connects to the pin on the knob side (the part's own
//    description; knob left → pin 1, right → pin 3).
//  - TO-92 pinouts, flat face to the front, pin 1 left (as the part is drawn): 2N3904 / 2N3906
//    E-B-C (onsemi 2N3904/D, 2N3906/D); BC547B / BC557B C-B-E (onsemi BC546/D, BC556/D);
//    2N7000 S-G-D (onsemi 2N7000/D). The 2N2222 comes in TO-92 with either E-B-C (PN2222A) or
//    C-B-E, so it is not mapped.
//  - TO-220 MOSFETs IRF510 / IRF530 / IRFZ44N: G-D-S (International Rectifier datasheets, TO-220AB),
//    the order the part's optional G / D / S letters show.
//  - DIP-8 555 timers (NE555, LM555, SA555, NA555): the standard 555 pinout (TI NE555 datasheet),
//    the same pin numbers as the schematic 555 symbol.
//  - DIP-8 dual op-amps LM358 (TI LM358 datasheet, D / P package), MCP6002 (Microchip
//    DS20001733L, PDIP) and TL072 (TI SLOS080W, P package): 1 OUT A, 2 IN− A, 3 IN+ A, 4 V−,
//    5 IN+ B, 6 IN− B, 7 OUT B, 8 V+; the amplifiers share the supply pins.
//  - DIP-8 comparator LM311 (TI SLCS007K, P package): 1 emitter output, 2 IN+, 3 IN−, 4 VCC−,
//    5 balance, 6 balance / strobe, 7 collector output, 8 VCC+.
//  The dedicated packages (bb-lm358, bb-mcp6002, bb-tl072, bb-lm311, bb-ne555) always use their
//  device's binding (src/library/ics/devices.ts); a Generic DIP-8 with one of these part numbers
//  as its value is the same.

import type { ComponentInstance, SimBinding, SymbolDef } from '../../types';
import { DIGITAL_DEVICES, DUAL_OPAMP_PINS, IC_DEVICES, icRefOf, packageBinding } from '../../library/ics/devices';
import { SEG7_PART_BINDING } from '../../library/builtin/seg7';
import { BJT_MODELS, logicModel, MOS_MODELS, TIMER_MODELS } from './catalog';

/** Dual op-amps in DIP-8 with the standard pinout (datasheets above). */
export const DUAL_OPAMP_DIP8 = new Set(IC_DEVICES.filter((d) => d.family === 'dual-opamp').map((d) => d.part));
/** Comparators in DIP-8 with the LM311 pinout. */
export const COMPARATOR_DIP8 = new Set(IC_DEVICES.filter((d) => d.family === 'comparator').map((d) => d.part));
/** The dual op-amp DIP-8 pinout: amplifier A (1), amplifier B (2), shared supply. */
export const DUAL_OPAMP_BINDING: SimBinding = { model: 'opamp2', pins: DUAL_OPAMP_PINS };
/** The Breadboard Library's LM358 part (a DIP-8 package). */
export const LM358_PART_ID = 'bb-lm358';

export interface PhysicalModel {
  binding?: SimBinding;
  /** Pin pairs that are always connected inside the part (R_ON). */
  ties?: [string, string][];
  /** No model for this part (or this part number): what to tell the user. */
  unsupported?: { message: string; hint?: string };
  /** LED colour when the instance has none: the colour the default artwork shows. */
  ledDefault?: string;
}

const two = (model: string, a: string, b: string, pa = '1', pb = '2'): SimBinding => ({ model, pins: { [a]: pa, [b]: pb } });

const STATIC: Record<string, PhysicalModel> = {
  'bb-resistor': { binding: two('resistor', 'p', 'n') },
  'bb-cap-ceramic': { binding: two('capacitor', 'p', 'n') },
  'bb-cap-electrolytic': { binding: two('capacitor', 'p', 'n') },
  'bb-inductor-axial': { binding: two('inductor', 'p', 'n') },
  'bb-inductor-radial': { binding: two('inductor', 'p', 'n') },
  'bb-led': { binding: two('led', 'a', 'k'), ledDefault: 'Red' },
  'bb-diode': { binding: two('diode', 'a', 'k') },
  // V2.1.5: the schematic Zener model (voltage from the value, e.g. 5V1).
  'bb-zener': { binding: two('zener', 'a', 'k') },
  'bb-button': { binding: two('pushbutton', 'p', 'n'), ties: [['1', '3'], ['2', '4']] },
  'bb-slide-switch': { binding: { model: 'slide', pins: { c: '2', t2: '1', t3: '3' } } },
  'bb-potentiometer': { binding: { model: 'potentiometer', pins: { a: '1', b: '3', w: '2' } } },
  // Battery packs: the ideal DC voltage source; the voltage comes from the configuration (compile.ts).
  'bb-battery-1aa': { binding: two('vdc', 'p', 'n') },
  'bb-battery-2aa': { binding: two('vdc', 'p', 'n') },
  'bb-battery-3aa': { binding: two('vdc', 'p', 'n') },
  'bb-battery-4aa': { binding: two('vdc', 'p', 'n') },
  'bb-battery-9v': { binding: two('vdc', 'p', 'n') },
  // V2.2.0: seven-segment display (both cathode pins are one node inside the display).
  'bb-seg7-cc': { binding: SEG7_PART_BINDING },
  'bb-buzzer': { unsupported: { message: 'a passive buzzer has no electrical model yet', hint: 'Simulate the circuit without it (or with a resistor of the coil’s resistance).' } },
  'bb-microphone': { unsupported: { message: 'an electret microphone has no electrical model yet' } },
};

/** TO-92 pin order (pin 1, 2, 3) per part number. */
const TO92: Record<string, string> = { '2N3904': 'EBC', '2N3906': 'EBC', BC547B: 'CBE', BC557B: 'CBE', '2N7000': 'SGD' };
/** TO-220 pin order per part number. */
const TO220: Record<string, string> = { IRF510: 'GDS', IRF530: 'GDS', IRFZ44N: 'GDS' };

const key = (v: string) => v.trim().toUpperCase().replace(/\s+/g, '');

function byOrder(order: string, value: string): SimBinding | null {
  const bjt = BJT_MODELS[value];
  const mos = MOS_MODELS[value];
  const pins = Object.fromEntries([...order].map((ch, i) => [ch.toLowerCase(), String(i + 1)]));
  if (bjt) return { model: bjt.type, pins: { c: pins.c, b: pins.b, e: pins.e } };
  if (mos) return { model: mos.type, pins: { d: pins.d, g: pins.g, s: pins.s } };
  return null;
}

/** Is this a Breadboard Library part (with or without a model)? */
export const isPhysicalSym = (sym: SymbolDef): boolean => sym.physical?.kind === 'part' && /^bb-/.test(sym.id.replace(/--earlier(-\d+)?$/, ''));

/**
 * The electrical model of a Breadboard Library part, or null for any other symbol. `c` gives the
 * part number for packages whose pinout depends on it (without it those have no binding).
 */
export function physicalModel(sym: SymbolDef, c?: ComponentInstance): PhysicalModel | null {
  if (!isPhysicalSym(sym)) return null;
  const id = sym.id.replace(/--earlier(-\d+)?$/, '');
  const fixed = STATIC[id];
  const ids = new Set(sym.pins.map((p) => p.id));
  if (fixed) {
    const pins = [...Object.values(fixed.binding?.pins ?? {}), ...(fixed.ties ?? []).flat()];
    return pins.every((p) => ids.has(p)) ? fixed : { unsupported: { message: 'its pins differ from the Breadboard Library part' } };
  }
  const value = key(c?.value ?? '');
  // A dedicated IC package is always its device (the value is only printed on it).
  const ic = icRefOf(id);
  if (ic?.rep === 'package') return { binding: packageBinding(ic.device) };
  if (id === 'bb-to92' || id === 'bb-mosfet-to220') {
    const table = id === 'bb-to92' ? TO92 : TO220;
    const order = table[value];
    const b = order ? byOrder(order, value) : null;
    if (b) return { binding: b };
    return {
      unsupported: {
        message: value ? `no verified ${id === 'bb-to92' ? 'TO-92' : 'TO-220'} pinout for “${c!.value.trim()}”` : 'the part number is not set',
        hint: `Set the value to a part with a known pinout: ${Object.keys(table).join(', ')}.${value === '2N2222' ? ' The 2N2222 in TO-92 exists with E-B-C and C-B-E pinouts.' : ''}`,
      },
    };
  }
  const dip = /^bb-dip-(\d+)$/.exec(id);
  if (dip) {
    if (dip[1] === '8' && TIMER_MODELS[value]) return { binding: { model: 'timer', pins: { vcc: '8', gnd: '1', trig: '2', thr: '6', cv: '5', rst: '4', out: '3', dis: '7' } } };
    if (dip[1] === '8' && DUAL_OPAMP_DIP8.has(value)) return { binding: DUAL_OPAMP_BINDING };
    if (dip[1] === '8' && COMPARATOR_DIP8.has(value)) return { binding: IC_DEVICES.find((d) => d.part === value)!.binding };
    // V2.2.0: a generic DIP-14 / DIP-16 whose value names a digital IC with that package.
    const lm = logicModel(value);
    const dev = lm.ok ? DIGITAL_DEVICES.find((d) => d.part === lm.value.name) : undefined;
    if (dev && String(dev.dip) === dip[1]) return { binding: packageBinding(dev) };
    return {
      unsupported: {
        message: value ? `the generic DIP-${dip[1]} “${c!.value.trim()}” has no model` : `the generic DIP-${dip[1]} has no part number`,
        hint: `In DIP form only these are simulated: a DIP-8 with the value ${[...Object.keys(TIMER_MODELS), ...DUAL_OPAMP_DIP8, ...COMPARATOR_DIP8].join(', ')}, a DIP-14 with CD4013B or CD4093B, a DIP-16 with CD4017B, CD4026B or SN74HC595 (or the dedicated packages in the Breadboard Library).`,
      },
    };
  }
  return { unsupported: { message: 'it has no electrical model' } };
}
