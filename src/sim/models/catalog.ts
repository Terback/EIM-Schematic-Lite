// Model parameters for DC simulation (V2 Milestone 2). Data only.
//
// Every model here is fidelity 'ideal': a textbook model with stated parameters, not a measured
// product. A part number or colour not listed is an ERROR (never substituted by a look-alike).

import { VT } from '../engine/dc';
import { parseValue } from './values';
import type { DrivePoint, LogicPart, SchmittPoint } from '../engine/logic';

export interface DiodeParams {
  is: number;
  n: number;
  rs: number;
  bv?: number;
  ibv?: number;
  nbv?: number;
}

/**
 * Silicon / Schottky diodes by part number: the Shockley parameters of the widely used
 * SPICE models (LTspice standard.dio values for Is, N, Rs). Breakdown is not modelled for these.
 */
export const DIODE_MODELS: Record<string, DiodeParams> = {
  '1N4148': { is: 2.52e-9, n: 1.752, rs: 0.568 },
  '1N914': { is: 2.52e-9, n: 1.752, rs: 0.568 },
  ...Object.fromEntries(['1N4001', '1N4002', '1N4003', '1N4004', '1N4005', '1N4006', '1N4007'].map((p) => [p, { is: 14.11e-9, n: 1.984, rs: 0.03389 }])),
  '1N5819': { is: 31.7e-6, n: 1.373, rs: 0.051 },
};

/** Zener: breakdown at the stated voltage (current 5 mA), sharp knee, 5 Ω slope; forward like a silicon diode. */
export const ZENER_IBV = 5e-3;
export function zenerParams(bv: number): DiodeParams {
  return { is: 1e-14, n: 1, rs: 5, bv: bv - ZENER_IBV * 5, ibv: ZENER_IBV, nbv: 1 };
}

/** LED: typical forward voltage at 20 mA per colour (educational values), N = 2, Rs = 10 Ω. */
export const LED_IF = 0.02;
export const LED_MAX = 0.03;
export const LED_MAX_REVERSE = 5;
export const LED_VF: Record<string, number> = {
  Red: 2.0,
  Orange: 2.0,
  Yellow: 2.1,
  Green: 2.2,
  Blue: 3.1,
  White: 3.1,
  Purple: 3.2,
};
const LED_N = 2;
const LED_RS = 10;
export function ledParams(vf: number): DiodeParams {
  const vj = vf - LED_IF * LED_RS;
  return { is: LED_IF / (Math.exp(vj / (LED_N * VT)) - 1), n: LED_N, rs: LED_RS };
}

/** Preset LED colours (#rrggbb, from the colour picker) → colour name. */
const LED_HEX: Record<string, string> = {
  '#e53935': 'Red',
  '#43a047': 'Green',
  '#1e88e5': 'Blue',
  '#fdd835': 'Yellow',
  '#fb8c00': 'Orange',
  '#ffffff': 'White',
  '#8e24aa': 'Purple',
};

/** The LED colour name of a colour-picker colour (#rrggbb), if it is one of the LED colours. */
export const ledHexColour = (hex: string): string | undefined => LED_HEX[hex.toLowerCase()];

export type ModelParse<T> = { ok: true; value: T } | { ok: false; error: string; hint?: string };

const titleCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/**
 * LED colour: the value text when it names a colour ("Red", "green", "Blue LED"), else the
 * instance colour when it is a preset colour. Anything else is an error.
 */
export function ledColour(value: string, color: string | undefined): ModelParse<string> {
  const word = value.trim().split(/[\s_-]+/).map(titleCase).find((w) => w in LED_VF);
  if (word) return { ok: true, value: word };
  const fromHex = color ? LED_HEX[color.toLowerCase()] : undefined;
  if (fromHex) return { ok: true, value: fromHex };
  return {
    ok: false,
    error: value.trim() ? `LED colour “${value.trim()}” has no model` : 'The LED has no colour',
    hint: `Set the value (or the colour) to ${Object.keys(LED_VF).join(', ')}.`,
  };
}

export function diodeModel(value: string): ModelParse<DiodeParams> {
  const key = value.trim().toUpperCase().replace(/\s+/g, '');
  const m = DIODE_MODELS[key];
  if (m) return { ok: true, value: m };
  return {
    ok: false,
    error: value.trim() ? `No model for diode “${value.trim()}”` : 'The diode has no part number',
    hint: `Supported part numbers: 1N4148, 1N914, 1N4001 … 1N4007, 1N5819.`,
  };
}

export function zenerModel(value: string): ModelParse<DiodeParams> {
  const v = parseValue(value, 'V');
  if (!v.ok || v.value < 1 || v.value > 200) {
    return { ok: false, error: value.trim() ? `“${value.trim()}” is not a Zener voltage` : 'The Zener diode has no voltage', hint: 'Write the Zener voltage, e.g. 5V1, 3.3V or 12V (1 V … 200 V).' };
  }
  return { ok: true, value: zenerParams(v.value) };
}

// ───────────── Milestone 4: transistors, op-amps, 555 ─────────────
//
// Sources. Bipolar transistors and most MOSFETs use the DC parameters of the manufacturers'
// published SPICE models (NXP, Fairchild, International Rectifier, Infineon), as also shipped in
// LTspice's standard libraries; only the parameters the educational model uses are kept
// (devices.ts: no capacitances, no subthreshold conduction). The 2N7000 has no such model here:
// its parameters are derived from the onsemi datasheet typical values, as stated. Op-amps and
// the 555 are behavioural models built from datasheet typical values (TI LM358 / TL072 / LM741,
// Microchip MCP6002, TI NE555). Unknown part numbers are errors: never substituted.

export interface BjtModel {
  type: 'npn' | 'pnp';
  is: number;
  bf: number;
  br: number;
  nf?: number;
  nr?: number;
  vaf?: number;
  var?: number;
  ikf?: number;
  ikr?: number;
  ise?: number;
  ne?: number;
  isc?: number;
  nc?: number;
  rb?: number;
  rc?: number;
  re?: number;
  /** Ratings: collector–emitter voltage (V), collector current (A). */
  vceo: number;
  icMax: number;
  source: string;
}

export const BJT_MODELS: Record<string, BjtModel> = {
  '2N3904': { type: 'npn', is: 1e-14, bf: 300, br: 4, vaf: 100, ikf: 0.4, rb: 20, rc: 0.1, re: 0.1, vceo: 40, icMax: 0.2, source: 'NXP SPICE model' },
  '2N3906': { type: 'pnp', is: 1e-14, bf: 200, br: 4, vaf: 100, ikf: 0.4, rb: 20, rc: 0.1, re: 0.1, vceo: 40, icMax: 0.2, source: 'NXP SPICE model' },
  '2N2222': { type: 'npn', is: 1e-14, bf: 200, br: 3, vaf: 100, ikf: 0.3, rb: 10, rc: 0.3, re: 0.2, vceo: 30, icMax: 0.8, source: 'NXP SPICE model' },
  BC547B: {
    type: 'npn', is: 2.39e-14, nf: 1.008, ise: 3.545e-15, ne: 1.541, bf: 294.3, ikf: 0.1357, vaf: 63.2, nr: 1.004, isc: 6.272e-14, nc: 1.243, br: 7.946, ikr: 0.1144, var: 25.9,
    rb: 1, re: 0.4683, rc: 0.85, vceo: 45, icMax: 0.1, source: 'NXP SPICE model',
  },
  BC557B: {
    type: 'pnp', is: 3.83e-14, nf: 1.008, ise: 1.22e-14, ne: 1.528, bf: 344.4, ikf: 0.08039, vaf: 21.11, nr: 1.005, isc: 2.85e-13, nc: 1.28, br: 14.84, ikr: 0.047, var: 32.02,
    rb: 1, re: 0.6202, rc: 0.5713, vceo: 45, icMax: 0.1, source: 'NXP SPICE model',
  },
};

export interface MosModel {
  type: 'nmos' | 'pmos';
  /** Threshold voltage (V, signed as in the model: negative for P-channel). */
  vto: number;
  kp: number;
  lambda?: number;
  mtriode?: number;
  rd?: number;
  rs?: number;
  /** Body diode (absent = not modelled). */
  body?: { is: number; n?: number; rb?: number };
  /** Ratings: drain–source voltage (V), drain current (A, when stated). */
  vds: number;
  idMax?: number;
  source: string;
}

export const MOS_MODELS: Record<string, MosModel> = {
  // onsemi 2N7000 datasheet: VGS(th) 2.1 V typ; RDS(on) 1.2 Ω typ at VGS = 10 V, ID = 0.5 A →
  // Kp = 1 / (RDS(on) · (10 V − 2.1 V)) = 0.105 A/V². Fits the 10 V gate drive; at 4.5 V the
  // square law gives about 4 Ω (datasheet 1.8 Ω typ). No body diode modelled.
  '2N7000': { type: 'nmos', vto: 2.1, kp: 0.105, vds: 60, idMax: 0.2, source: 'derived from onsemi datasheet typical values' },
  '2N7002': { type: 'nmos', vto: 1.6, kp: 0.17, mtriode: 1.25, rs: 0.75, body: { is: 0.04e-12, rb: 0.14 }, vds: 60, source: 'Fairchild SPICE model (VDMOS)' },
  BSS123: { type: 'nmos', vto: 1.6, kp: 1, rd: 2.4, rs: 1.8, body: { is: 2.8e-12, rb: 3 }, vds: 100, source: 'Fairchild SPICE model (VDMOS)' },
  IRF510: { type: 'nmos', vto: 3.8, kp: 1.3, lambda: 0.01, rd: 0.2, rs: 0.054, body: { is: 17e-12, rb: 0.25 }, vds: 100, source: 'International Rectifier SPICE model (VDMOS)' },
  IRF530: { type: 'nmos', vto: 4, kp: 5, lambda: 0.01, rd: 0.05, rs: 0.012, body: { is: 52e-12, rb: 0.06 }, vds: 100, source: 'International Rectifier SPICE model (VDMOS)' },
  IRFZ44N: { type: 'nmos', vto: 4, kp: 19, rd: 0.005, body: { is: 1.5e-12, rb: 0.0068 }, vds: 55, source: 'International Rectifier SPICE model (VDMOS)' },
  IRLML6344: { type: 'nmos', vto: 0.95, kp: 28, rd: 0.012, body: { is: 22e-12, rb: 0.016 }, vds: 30, source: 'International Rectifier SPICE model (VDMOS)' },
  BSS84: { type: 'pmos', vto: -2.1, kp: 0.2, rd: 2.4, rs: 1.8, body: { is: 2e-12, rb: 3 }, vds: 50, source: 'NXP SPICE model (VDMOS)' },
  IRF7204: { type: 'pmos', vto: -1, kp: 15, rd: 0.024, rs: 0.018, body: { is: 50e-12, rb: 0.03 }, vds: 20, source: 'International Rectifier SPICE model (VDMOS)' },
  IRLML6402: { type: 'pmos', vto: -0.55, kp: 12.79, lambda: 0.01114, rd: 0.0001, rs: 0.02467, body: { is: 20.3e-9, n: 1.5 }, vds: 20, source: 'Infineon SPICE model (VDMOS)' },
};

export interface OpAmpModel {
  /** Open-loop DC gain (V/V), gain-bandwidth product (Hz), slew rate (V/s). */
  a0: number;
  gbw: number;
  sr: number;
  /** Output swing: V− + vol … V+ − voh (V, typical at light load). */
  vol: number;
  voh: number;
  /** Output current limits (A). */
  isrc: number;
  isnk: number;
  /** Quiescent current per amplifier (A). */
  iq: number;
  /** Supply (V+ − V−) range for normal operation (V). */
  vsMin?: number;
  vsMax: number;
  railToRail?: boolean;
  /**
   * Input common-mode range, where the datasheet states it: V− + lo … V+ + hi (signed offsets, V;
   * e.g. LM358 lo 0, hi −1.5). Outside it the readings warn. The model limits the inputs at
   * V− + (limitLo ?? lo) … V+ + (limitHi ?? hi) (e.g. LM358: 0.3 V below V−, its absolute maximum).
   */
  cm?: { lo: number; hi: number; limitLo?: number; limitHi?: number };
  /**
   * Short-circuit current that depends on the supply (V+ − V−), where the datasheet states it at
   * two supply voltages (e.g. MCP6002 ±6 mA at 1.8 V, ±23 mA at 5.5 V): linear between, held outside.
   */
  isc?: { v1: number; i1: number; v2: number; i2: number };
  source: string;
}

/** The output current limits of an op-amp model at supply span vs (V+ − V−). */
export function opampCurrentLimits(m: Pick<OpAmpModel, 'isrc' | 'isnk' | 'isc'>, vs: number): [number, number] {
  if (!m.isc) return [m.isrc, m.isnk];
  const { v1, i1, v2, i2 } = m.isc;
  const i = i1 + (i2 - i1) * Math.min(1, Math.max(0, (vs - v1) / (v2 - v1)));
  return [Math.min(m.isrc, i), Math.min(m.isnk, i)];
}

/** Output resistance of every op-amp model (not part-specific; within the current limit the output is stiff). */
export const OPAMP_ROUT = 10;
/** Internal compensation capacitance of the op-amp model (sets gm and the slew current). */
export const OPAMP_CCOMP = 1e-9;

export const OPAMP_MODELS: Record<string, OpAmpModel> = {
  // TI LM358: AVD 100 V/mV, GBW 0.7 MHz, SR 0.3 V/µs, output 0 … VCC − 1.5 V, VOL 5 mV,
  // source 40 mA / sink 20 mA typ, supply current 0.7 mA for two amplifiers, 3 … 32 V.
  // Input common-mode range 0 … VCC − 1.5 V (25 °C); inputs may go 0.3 V below GND (absolute
  // maximum −0.3 V): the model's input limit sits there, the warning at the stated range.
  LM358: { a0: 1e5, gbw: 0.7e6, sr: 0.3e6, vol: 0.005, voh: 1.5, isrc: 0.04, isnk: 0.02, iq: 0.35e-3, vsMin: 3, vsMax: 32, cm: { lo: 0, hi: -1.5, limitLo: -0.3 }, source: 'TI LM358 datasheet (typical)' },
  // TI TL072, the standard device (TL07xC; TI SLOS080W, sections 5.3, 5.8, 5.9, values for the
  // P package = "all other devices"; never the TL07xH die): AOL 200 V/mV, GBW 5.25 MHz, SR 20 V/µs,
  // VOM ±13.5 V at ±15 V (10 kΩ) = 1.5 V from each rail, IQ 1.4 mA per amplifier, VS 4.5 … 40 V
  // (recommended), VCM −12 … 15 V typical at ±15 V = V− + 3 V … V+ (JFET inputs: not down to V−).
  // The TL07xC short-circuit current is not stated in SLOS080W (its ±26 mA is the TL07xH): about
  // 40 mA as in the older TI TL072 datasheet.
  TL072: { a0: 2e5, gbw: 5.25e6, sr: 20e6, vol: 1.5, voh: 1.5, isrc: 0.04, isnk: 0.04, iq: 1.4e-3, vsMin: 4.5, vsMax: 40, cm: { lo: 3, hi: 0 }, source: 'TI TL072 datasheet SLOS080W, TL07xC (typical)' },
  // TI LM741: AVD 200 V/mV, GBW about 1 MHz, SR 0.5 V/µs, ±14 V swing at ±15 V (10 kΩ),
  // short-circuit current 25 mA, supply current 1.7 mA, ±18 V maximum.
  LM741: { a0: 2e5, gbw: 1e6, sr: 0.5e6, vol: 1, voh: 1, isrc: 0.025, isnk: 0.025, iq: 1.7e-3, vsMax: 36, source: 'TI LM741 datasheet (typical)' },
  // Microchip MCP6002 (DS20001733L): AOL 112 dB, GBWP 1 MHz, SR 0.6 V/µs, rail-to-rail output
  // within 25 mV (RL 10 kΩ), ISC ±6 mA at 1.8 V and ±23 mA at 5.5 V, IQ 100 µA per amplifier,
  // VDD 1.8 … 6.0 V, VCMR VSS − 0.3 V … VDD + 0.3 V (rail-to-rail input).
  MCP6002: {
    a0: 4e5, gbw: 1e6, sr: 0.6e6, vol: 0.025, voh: 0.025, isrc: 0.023, isnk: 0.023, iq: 100e-6, vsMin: 1.8, vsMax: 6, railToRail: true,
    cm: { lo: -0.3, hi: 0.3 }, isc: { v1: 1.8, i1: 6e-3, v2: 5.5, i2: 23e-3 }, source: 'Microchip MCP6002 datasheet DS20001733L (typical)',
  },
};

/**
 * Comparator with an open-collector output (LM311): an input stage (the op-amp core: gain, speed,
 * common-mode range) drives the base of an output NPN transistor whose collector and emitter are
 * separate pins. The output only sinks current: a pull-up resistor (or load to a supply) makes the
 * high level. Balance and strobe are not modelled (pins left open in the model).
 */
export interface ComparatorModel {
  /** Input stage: DC gain (V/V), gain-bandwidth (Hz) and slew of its internal node (V/s). */
  a0: number;
  gbw: number;
  sr: number;
  /** Base drive of the output transistor when the output is on (A). */
  idrive: number;
  /** Supply current V+ → V− with the output off (A); the base drive adds to it when on. */
  iq: number;
  /** Output transistor (Gummel–Poon DC subset): saturation current, betas, collector resistance. */
  out: { is: number; bf: number; br: number; rc: number };
  vsMin: number;
  vsMax: number;
  /** Input common-mode range V− + lo … V+ + hi (V, typical). */
  cm: { lo: number; hi: number };
  /** Ratings: output sink current (A), collector-to-V− and emitter-to-V− voltage (V). */
  icMax: number;
  vcMax: number;
  veMax: number;
  source: string;
}

/**
 * TI LM311 (SLCS007K, typical at 25 °C): AVD 200 V/mV; VICR −14.7 … 13.8 V at ±15 V (V− + 0.3 V …
 * V+ − 1.2 V); VOL 0.75 V at 50 mA and 0.23 V at 8 mA (fitted: the output transistor's RC = 12 Ω and reverse beta 0.1 give
 * about 0.21 V and 0.77 V with the base drive below); ICC+ 5.1 mA with the output low, ICC− 4.1 mA with it high
 * (iq 4.1 mA + 1 mA base drive); supply VCC+ − VCC− 3.5 … 30 V (recommended); output 50 mA (the
 * VOL test current), collector-to-VCC− 40 V, emitter-to-VCC− 30 V (absolute maximum). Response
 * time 115 / 165 ns (5 mV overdrive): the input stage's speed (gbw, sr) is chosen so the output
 * switches within a few hundred nanoseconds; the datasheet response curves are not reproduced.
 */
export const COMPARATOR_MODELS: Record<string, ComparatorModel> = {
  LM311: {
    a0: 2e5, gbw: 2e8, sr: 5e7, idrive: 1e-3, iq: 4.1e-3, out: { is: 1e-14, bf: 150, br: 0.1, rc: 12 },
    vsMin: 3.5, vsMax: 30, cm: { lo: 0.3, hi: -1.2 }, icMax: 0.05, vcMax: 40, veMax: 30, source: 'TI LM311 datasheet SLCS007K (typical)',
  },
};

export interface TimerModel {
  dropHigh: number;
  rHigh: number;
  vLow: number;
  rLow: number;
  rDis: number;
  vReset: number;
  /** Supply current path (Ω, in parallel with the 3 × 5 kΩ divider). */
  rSupply: number;
  vsMin: number;
  vsMax: number;
  /** Output current rating (A). */
  ioMax: number;
  source: string;
}

/**
 * TI NE555 datasheet (typical): thresholds 2/3 and 1/3 VCC from a 3 × 5 kΩ divider (CV);
 * reset 0.7 V; output high VCC − 1.7 V at 100 mA (VCC − 1.4 V and 3 Ω here), low 0.1 V at
 * 10 mA and 0.4 V at 50 mA (0.05 V and 7 Ω); supply current 3 mA at 5 V, 10 mA at 15 V (output
 * low); 4.5 … 16 V; output current ±200 mA. Discharge switch about 15 Ω (0.15 V at 10 mA).
 */
export const NE555: TimerModel = { dropHigh: 1.4, rHigh: 3, vLow: 0.05, rLow: 7, rDis: 15, vReset: 0.7, rSupply: 1670, vsMin: 4.5, vsMax: 16, ioMax: 0.2, source: 'TI NE555 datasheet (typical)' };
export const TIMER_MODELS: Record<string, TimerModel> = { NE555, LM555: NE555, SA555: NE555, NA555: NE555 };
export const TIMER_DIVIDER = 5000;

export const partKey = (value: string) => value.trim().toUpperCase().replace(/[\s_]+/g, '');

function lookup<T>(table: Record<string, T>, value: string, what: string, filter?: (m: T) => boolean): ModelParse<T> {
  const m = table[partKey(value)];
  const names = Object.keys(table).filter((k) => !filter || filter(table[k]));
  if (m && (!filter || filter(m))) return { ok: true, value: m };
  return {
    ok: false,
    error: value.trim() ? (m ? `“${value.trim()}” is not ${/^[AEIOUN]/i.test(what) ? 'an' : 'a'} ${what}` : `No model for ${what} “${value.trim()}”`) : `The ${what} has no part number`,
    hint: `Supported part numbers: ${names.join(', ')}.`,
  };
}

export const bjtModel = (value: string, type: 'npn' | 'pnp') => lookup(BJT_MODELS, value, `${type.toUpperCase()} transistor`, (m) => m.type === type);
export const mosModel = (value: string, type: 'nmos' | 'pmos') => lookup(MOS_MODELS, value, `${type === 'nmos' ? 'N' : 'P'}-channel MOSFET`, (m) => m.type === type);
export const opampModel = (value: string) => lookup(OPAMP_MODELS, value, 'op-amp');
export const comparatorModel = (value: string) => lookup(COMPARATOR_MODELS, value, 'comparator');
export const timerModel = (value: string) => lookup(TIMER_MODELS, value, '555 timer', (m) => m === NE555);

// ── Digital CMOS ICs (V2.2.0, engine/logic.ts) ──
//
// Output drivers: I = Isat·tanh(ΔV/(Ron·Isat)) fitted to the datasheet's typical static values at
// 25 °C. CD4000B family (TI SCHS027C / SCHS023E / CD4026B / CD4093B, identical tables): sink
// IOL typ 1 mA @ 0.4 V (5 V), 2.6 mA @ 0.5 V (10 V), 6.8 mA @ 1.5 V (15 V); source IOH typ
// −1 mA @ 4.6 V (5 V), −2.6 mA @ 9.5 V (10 V), −6.8 mA @ 13.5 V (15 V); saturation from the typical
// output characteristics (sink ≈ 4.5 / 14 / 27 mA, source ≈ 4.5 / 19.5 / 30 mA at 5 / 10 / 15 V).
// The fit gives ≈ 4.0 mA at VOH = 2.5 V (5 V) against 3.2 mA typical: an approximation.
// SN74HC595 (TI SCLS041J): VOH typ 4.3 V @ −6 mA and VOL typ 0.17 V @ 6 mA at 4.5 V; 5.8 V @
// −7.8 mA and 0.15 V @ 7.8 mA at 6 V; no short-circuit current is specified, so the driver is a
// plain resistance (below 4.5 V the 4.5 V values are used: an approximation).
// Inputs: threshold VDD/2 (the midpoint of VIL / VIH: 4000B 1.5 / 3.5 V at 5 V, 3 / 7 V at 10 V,
// 4 / 11 V at 15 V; 74HC 1.35 / 3.15 V at 4.5 V), ±1 % hysteresis (numerical only). CD4093B:
// typical Schmitt thresholds VP / VN at 5 / 10 / 15 V, one input switching (2.9 / 5.9 / 8.8 V,
// 1.9 / 3.9 / 5.8 V) and both inputs tied (3.3 / 7.0 / 9.4 V, 2.3 / 5.1 / 7.3 V).


export const CMOS4000_SRC: DrivePoint[] = [{ v: 5, ron: 400, isat: 4.5e-3 }, { v: 10, ron: 192, isat: 19.5e-3 }, { v: 15, ron: 217, isat: 30e-3 }];
export const CMOS4000_SNK: DrivePoint[] = [{ v: 5, ron: 400, isat: 4.5e-3 }, { v: 10, ron: 190, isat: 14e-3 }, { v: 15, ron: 216, isat: 27e-3 }];
export const HC_SRC: DrivePoint[] = [{ v: 4.5, ron: 33.3, isat: Infinity }, { v: 6, ron: 25.6, isat: Infinity }];
export const HC_SNK: DrivePoint[] = [{ v: 4.5, ron: 28.3, isat: Infinity }, { v: 6, ron: 19.2, isat: Infinity }];
export const CD4093_SCHMITT: SchmittPoint[] = [
  { v: 5, vp: 2.9, vn: 1.9, vpTied: 3.3, vnTied: 2.3 },
  { v: 10, vp: 5.9, vn: 3.9, vpTied: 7.0, vnTied: 5.1 },
  { v: 15, vp: 8.8, vn: 5.8, vpTied: 9.4, vnTied: 7.3 },
];
/** Input threshold (fraction of the supply) and its numerical hysteresis half-width. */
export const LOGIC_VTH = 0.5;
export const LOGIC_HYS = 0.01;

export interface LogicModel {
  part: LogicPart;
  /** Display name (datasheet part number). */
  name: string;
  family: 'cd4000b' | 'hc';
  /** Recommended supply range (V) and absolute maximum (V). */
  vsMin: number;
  vsMax: number;
  vsAbs: number;
  /** 4000B: 100 mW per output transistor; 74HC: ±35 mA per output, ±70 mA through VCC / GND. */
  pOutMax?: number;
  ioMax?: number;
  iSupplyMax?: number;
  source: string;
}

const CD4000 = { family: 'cd4000b' as const, vsMin: 3, vsMax: 18, vsAbs: 20, pOutMax: 0.1 };
export const LOGIC_MODELS: Record<string, LogicModel> = {
  CD4017B: { part: 'cd4017', name: 'CD4017B', ...CD4000, source: 'TI CD4017B datasheet SCHS027C (typical, 25 °C)' },
  CD4026B: { part: 'cd4026', name: 'CD4026B', ...CD4000, source: 'TI CD4026B datasheet (typical, 25 °C)' },
  CD4013B: { part: 'cd4013', name: 'CD4013B', ...CD4000, source: 'TI CD4013B datasheet SCHS023E (typical, 25 °C)' },
  CD4093B: { part: 'cd4093', name: 'CD4093B', ...CD4000, source: 'TI CD4093B datasheet (typical, 25 °C)' },
  SN74HC595: { part: 'hc595', name: 'SN74HC595', family: 'hc', vsMin: 2, vsMax: 6, vsAbs: 7, ioMax: 0.035, iSupplyMax: 0.07, source: 'TI SN74HC595 datasheet SCLS041J (typical, 25 °C)' },
};
/** Common spellings of the same parts (the B suffix and the SN prefix are optional). */
const LOGIC_ALIASES: Record<string, string> = { CD4017: 'CD4017B', CD4026: 'CD4026B', CD4013: 'CD4013B', CD4093: 'CD4093B', '74HC595': 'SN74HC595', HC595: 'SN74HC595', SN74HC595N: 'SN74HC595' };
export function logicModel(value: string): ModelParse<LogicModel> {
  const k = partKey(value);
  return lookup(LOGIC_MODELS, LOGIC_ALIASES[k] ?? k, 'logic IC');
}

/**
 * Seven-segment display, common cathode (Kingbright SC56-11EWA, 0.56", high-efficiency red,
 * datasheet: VF typ 1.9 V / max 2.3 V at IF = 10 mA, IF max 30 mA DC per segment). Each segment is
 * one LED junction with N = 2 and Rs = 10 Ω (as the LED model) fitted to 1.9 V at 10 mA.
 */
export const SEG7_SEGMENTS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'] as const;
export const SEG7_IF = 0.01;
export const SEG7_MAX = 0.03;
export const SEG7_VF = 1.9;
export function seg7Params(): DiodeParams {
  const vj = SEG7_VF - SEG7_IF * LED_RS;
  return { is: SEG7_IF / (Math.exp(vj / (LED_N * VT)) - 1), n: LED_N, rs: LED_RS };
}
