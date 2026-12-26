// Dedicated ICs (V2): ONE device definition per IC, shared by all of its representations.
//
//   A. Standard schematic symbol: dual op-amps as two units (A / B, KiCad style), the comparator as
//      one triangle with all eight pins, the 555 as its conventional rectangle.
//   B. Functional block: an educational rectangle (white fill) with the part number, the physical
//      pin numbers, meaningful pin names and the internal function drawn inside.
//   C. Physical package: a DIP-8 in the Breadboard Library (notch, pin-1 dot, printed part number).
//
// Every representation uses the package pin numbers as pin ids, so exchanging representations
// (Properties → Representation) keeps wires on the same pins, and all of them simulate with the
// same model through the same binding (`binding` here; units use the single op-amp model on their
// own pins). Pinouts come only from the manufacturer's datasheet named in `source`; the model
// parameters live in src/sim/models/catalog.ts. Pure data: no imports from the editor or the
// simulator.

import type { SimBinding } from '../../types';
import { DIGITAL_DEVICES } from './digital';

export type IcFamily = 'dual-opamp' | 'comparator' | 'timer' | 'logic';
export type IcRepresentation = 'unit' | 'symbol' | 'block' | 'package';
export type IcUnit = 'A' | 'B';
export const IC_UNITS: IcUnit[] = ['A', 'B'];

export interface IcDevice {
  /** Id stem: symbols are `<key>_a` / `<key>_b` / `<key>` (schematic), `<key>_block`, `bb-<key>`. */
  key: string;
  /** Part number = the catalogue model key (OPAMP_MODELS, COMPARATOR_MODELS, TIMER_MODELS). */
  part: string;
  /** Library name stem, e.g. "LM358 Dual Op-Amp". */
  title: string;
  family: IcFamily;
  /** Package pin count (DIP-8 when absent; V2.2.0 digital ICs: 14 or 16). */
  dip?: number;
  /** Datasheet pin name by package pin number. */
  pins: Record<string, string>;
  /** Short block-diagram pin names (fit inside the block). */
  blockNames: Record<string, string>;
  /** Package binding (block and DIP-8 package; the 555 schematic symbol too). */
  binding: SimBinding;
  /** Positive / negative supply pin numbers and their names on the schematic symbol. */
  vp: string;
  vn: string;
  /** Datasheet the pinout comes from. */
  source: string;
  /** One-line electrical summary for descriptions (the model's limits in words). */
  summary: string;
  keywords: string[];
}

/** Dual op-amp DIP-8 pinout shared by LM358, MCP6002 and TL072 (each datasheet states it). */
export const DUAL_OPAMP_PINS = { outA: '1', innA: '2', inpA: '3', vn: '4', inpB: '5', innB: '6', outB: '7', vp: '8' };
/** Package pins of each amplifier of a dual op-amp. */
export const DUAL_UNIT_PINS: Record<IcUnit, { inp: string; inn: string; out: string }> = {
  A: { inp: '3', inn: '2', out: '1' },
  B: { inp: '5', inn: '6', out: '7' },
};
const DUAL_BINDING: SimBinding = { model: 'opamp2', pins: DUAL_OPAMP_PINS };

export const IC_DEVICES: IcDevice[] = [
  {
    key: 'lm358',
    part: 'LM358',
    title: 'LM358 Dual Op-Amp',
    family: 'dual-opamp',
    pins: { '1': '1OUT', '2': '1IN−', '3': '1IN+', '4': 'GND', '5': '2IN+', '6': '2IN−', '7': '2OUT', '8': 'VCC' },
    blockNames: { '1': '1OUT', '2': '1IN−', '3': '1IN+', '4': 'GND', '5': '2IN+', '6': '2IN−', '7': '2OUT', '8': 'VCC' },
    binding: DUAL_BINDING,
    vp: '8',
    vn: '4',
    source: 'TI LM358 datasheet (D / P package pinout)',
    summary: 'Single supply 3–32 V. Not rail-to-rail: output up to V+ − 1.5 V, inputs from V− to V+ − 1.5 V.',
    keywords: ['lm358', 'op-amp', 'opamp', 'operational amplifier', 'dual', 'amplifier', 'comparator'],
  },
  {
    key: 'mcp6002',
    part: 'MCP6002',
    title: 'MCP6002 Dual Op-Amp',
    family: 'dual-opamp',
    pins: { '1': 'VOUTA', '2': 'VINA−', '3': 'VINA+', '4': 'VSS', '5': 'VINB+', '6': 'VINB−', '7': 'VOUTB', '8': 'VDD' },
    blockNames: { '1': 'VOUTA', '2': 'VINA−', '3': 'VINA+', '4': 'VSS', '5': 'VINB+', '6': 'VINB−', '7': 'VOUTB', '8': 'VDD' },
    binding: DUAL_BINDING,
    vp: '8',
    vn: '4',
    source: 'Microchip MCP6001/1R/1U/2/4 datasheet DS20001733L (PDIP pinout)',
    summary: 'Low voltage 1.8–6 V, rail-to-rail input and output, 1 MHz, ±6 mA (1.8 V) to ±23 mA (5.5 V) output current.',
    keywords: ['mcp6002', 'op-amp', 'opamp', 'operational amplifier', 'dual', 'amplifier', 'rail-to-rail', 'low voltage', '3.3v'],
  },
  {
    key: 'tl072',
    part: 'TL072',
    title: 'TL072 Dual JFET Op-Amp',
    family: 'dual-opamp',
    pins: { '1': '1OUT', '2': '1IN−', '3': '1IN+', '4': 'VCC−', '5': '2IN+', '6': '2IN−', '7': '2OUT', '8': 'VCC+' },
    blockNames: { '1': '1OUT', '2': '1IN−', '3': '1IN+', '4': 'VCC−', '5': '2IN+', '6': '2IN−', '7': '2OUT', '8': 'VCC+' },
    binding: DUAL_BINDING,
    vp: '8',
    vn: '4',
    source: 'TI TL072 datasheet SLOS080W (TL07xC, P package pinout)',
    summary: 'JFET inputs, 4.5–40 V (dual supply typical), 5.25 MHz, 20 V/µs. Not rail-to-rail: output 1.5 V from each rail, inputs from V− + 3 V up to V+.',
    keywords: ['tl072', 'op-amp', 'opamp', 'operational amplifier', 'dual', 'amplifier', 'jfet', 'audio'],
  },
  {
    key: 'lm311',
    part: 'LM311',
    title: 'LM311 Comparator',
    family: 'comparator',
    pins: { '1': 'EMIT OUT', '2': 'IN+', '3': 'IN−', '4': 'VCC−', '5': 'BALANCE', '6': 'BAL/STRB', '7': 'COL OUT', '8': 'VCC+' },
    blockNames: { '1': 'EMIT', '2': 'IN+', '3': 'IN−', '4': 'VCC−', '5': 'BAL', '6': 'BAL/STRB', '7': 'COL', '8': 'VCC+' },
    binding: { model: 'comparator', pins: { e: '1', inp: '2', inn: '3', vn: '4', bal: '5', strb: '6', c: '7', vp: '8' } },
    vp: '8',
    vn: '4',
    source: 'TI LM311 datasheet SLCS007K (P package pinout)',
    summary: 'Open-collector output (pin 7) with a separate emitter (pin 1): needs a pull-up resistor. Supply 3.5–30 V. Balance / strobe (pins 5, 6) are not simulated.',
    keywords: ['lm311', 'comparator', 'open collector', 'open-collector', 'strobe', 'voltage comparator'],
  },
  {
    key: 'ne555',
    part: 'NE555',
    title: 'NE555 Timer',
    family: 'timer',
    pins: { '1': 'GND', '2': 'TRIG', '3': 'OUT', '4': 'RESET', '5': 'CONT', '6': 'THRES', '7': 'DISCH', '8': 'VCC' },
    blockNames: { '1': 'GND', '2': 'TRIG', '3': 'OUT', '4': 'RST', '5': 'CV', '6': 'THR', '7': 'DIS', '8': 'VCC' },
    binding: { model: 'timer', pins: { vcc: '8', gnd: '1', trig: '2', thr: '6', cv: '5', rst: '4', out: '3', dis: '7' } },
    vp: '8',
    vn: '1',
    source: 'TI NE555 datasheet (D / P package pinout)',
    summary: 'Supply 4.5–16 V; thresholds 1/3 and 2/3 VCC; output up to ±200 mA.',
    keywords: ['555', 'ne555', 'timer', 'oscillator', 'astable', 'monostable'],
  },
];

/** Every dedicated IC: the analog ICs above and the V2.2.0 digital ICs (digital.ts). */
export const ALL_IC_DEVICES: IcDevice[] = [...IC_DEVICES, ...DIGITAL_DEVICES];
export { DIGITAL_DEVICES };

export const IC_BY_KEY: Record<string, IcDevice> = Object.fromEntries(ALL_IC_DEVICES.map((d) => [d.key, d]));

/** Symbol ids of a device's representations. The 555's schematic symbol IS its block (`ne555`). */
export function icSymbolIds(d: IcDevice): { units?: Record<IcUnit, string>; symbol?: string; block: string; package: string } {
  const pkg = `bb-${d.key}`;
  if (d.family === 'dual-opamp') return { units: { A: `${d.key}_a`, B: `${d.key}_b` }, block: `${d.key}_block`, package: pkg };
  if (d.family === 'comparator' || d.family === 'logic') return { symbol: d.key, block: `${d.key}_block`, package: pkg };
  return { block: d.key, package: pkg };
}

export interface IcRef {
  device: IcDevice;
  rep: IcRepresentation;
  unit?: IcUnit;
}

const baseId = (id: string) => id.replace(/--earlier(-\d+)?$/, '');

const REF_BY_ID: Record<string, IcRef> = (() => {
  const out: Record<string, IcRef> = {};
  for (const d of ALL_IC_DEVICES) {
    const ids = icSymbolIds(d);
    if (ids.units) for (const u of IC_UNITS) out[ids.units[u]] = { device: d, rep: 'unit', unit: u };
    if (ids.symbol) out[ids.symbol] = { device: d, rep: 'symbol' };
    out[ids.block] = { device: d, rep: 'block' };
    out[ids.package] = { device: d, rep: 'package' };
  }
  return out;
})();

/** The dedicated IC and representation a symbol id belongs to (an `--earlier` copy too), else null. */
export function icRefOf(symbolId: string): IcRef | null {
  return REF_BY_ID[baseId(symbolId)] ?? null;
}

/** Simulation binding of a dual op-amp unit: the single op-amp model on that unit's pins. */
export function unitBinding(d: IcDevice, u: IcUnit): SimBinding {
  const p = DUAL_UNIT_PINS[u];
  return { model: 'opamp', pins: { inp: p.inp, inn: p.inn, out: p.out, vp: d.vp, vn: d.vn }, part: d.part };
}

/** Binding of the block / package / comparator symbol (the package model, fixed part number). */
export const packageBinding = (d: IcDevice): SimBinding => ({ ...d.binding, part: d.part });

/** Representations offered in Properties for a device, in order, with their symbol ids. */
export function icRepresentations(d: IcDevice): { rep: IcRepresentation; id: string; label: string }[] {
  const ids = icSymbolIds(d);
  const out: { rep: IcRepresentation; id: string; label: string }[] = [];
  if (ids.units) out.push({ rep: 'unit', id: ids.units.A, label: 'Schematic symbol (one amplifier)' });
  if (ids.symbol) out.push({ rep: 'symbol', id: ids.symbol, label: 'Schematic symbol' });
  out.push({ rep: 'block', id: ids.block, label: d.family === 'timer' ? 'Schematic symbol / functional block' : 'Functional block (whole package)' });
  out.push({ rep: 'package', id: ids.package, label: `DIP-${d.dip ?? 8} package (breadboard)` });
  return out;
}
