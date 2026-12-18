// Model parameters for DC simulation (V2 Milestone 2). Data only.
//
// Every model here is fidelity 'ideal': a textbook model with stated parameters, not a measured
// product. A part number or colour not listed is an ERROR (never substituted by a look-alike).

import { VT } from '../engine/dc';
import { parseValue } from './values';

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
