// EIM Virtual Lab instruments (V2 Milestone 5): idealized functional models (fidelity
// 'eim-instrument', design §20). Pure. Ranges, terminals and interaction come ONLY from the
// official EIM documentation and the official artwork; no internal circuitry, ripple, ADC error,
// battery, fuse or other hardware behaviour is modelled.
//
// Sources:
//  - MEGO [PPS-1024] user documentation (EVO-IN-MOTION Technology): one output voltage display and
//    one adjusting knob; the breadboard power-rail pins fit a "standard dual buses breadboard"
//    (the two pin pairs carry the one output); power push button; rated output power 6 W.
//    The adjustable range used here is the app's MEGO setting, 3–24 V (MEGO_MIN_V / MEGO_MAX_V).
//  - VEGO artwork (printed jack labels): left "10A" (10A MAX FUSED), centre "COM", right
//    "VΩ|Hz … mA" (FUSED 500mA, 600V CAT II).
//  - Zoolark (TG491) Technical Documentation Rev 1.0: function generator Tri/Sqr/Sin,
//    0.1 Hz–1 MHz, amplitude [−4.0 V, 4.0 V], DC bias [−4.0 V, 4.0 V] on WAV; oscilloscope CH1 /
//    CH2 1 MΩ input impedance, DC coupling, max input 30 V pk-pk ("higher … will be clipped");
//    fixed DC outputs +5 V, −5 V (50 mA), +3.3 V (200 mA); the header's ground pins are common.
//    The screen labels the amplitude "Amplitude … V": modelled as the (signed) PEAK value, Vpk
//    (offset ± amplitude, Vpp = 2 × Vpk). Convention only: not verified on a physical Zoolark.
//  - MEGO Dual module documentation (support.eimtechnology.com/documentation/mego-dual-module):
//    "Positive Rail (up to +12V)", "Negative Rail (up to -12V)" (MEGO_DUAL_MAX_V), a display per
//    side starting at 0.0 with one decimal, and an ON/OFF per channel ("If you require both positive
//    and negative voltages, ensure that both channels are turned ON"). Left header +VCC / GND,
//    right header GND / −VCC. The two GND terminals are one common COM (owner's decision). No
//    current or power rating is documented: both outputs are ideal (an info note says so).

import type { ComponentInstance, MeasurementMode, SimBinding, SymbolDef, ZoolarkWave } from '../../types';
import { dualVoltageInRange, megoVoltageInRange, MEGO_DUAL_MAX_V, MEGO_MAX_V, MEGO_MIN_V, resolveConfig } from '../../editor/instruments';
import type { Wave } from './waves';

/** Electrical models of the official instrument symbols (by symbol id). */
export const INSTRUMENT_BINDINGS: Record<string, SimBinding> = {
  'eim-mego': { model: 'mego', pins: { p: 'terminal-1', n: 'terminal-2', p2: 'terminal-3', n2: 'terminal-4' } },
  'eim-vego': { model: 'vego', pins: { a10: 'left-terminal', com: 'center-terminal', v: 'right-terminal' } },
  'eim-mego-dual': { model: 'mego-dual', pins: { p: 'vcc-positive', g: 'gnd-left', g2: 'gnd-right', n: 'vcc-negative' } },
  'eim-zoolark': {
    model: 'zoolark',
    pins: { wav: 'wav', gnd: 'gnd', dc: 'dc', gdc: 'gnd-dc', ch1: 'ch1', g1: 'gnd-ch1', ch2: 'ch2', g2: 'gnd-ch2', p5: 'pos-5v', n5: 'neg-5v', p33: '3v3', pwm: 'pwm' },
  },
};

/** Instrument binding of a symbol: official id (an embedded `--earlier` copy too) with every pin present. */
export function instrumentBinding(sym: SymbolDef): SimBinding | undefined {
  if (!sym.instrument) return undefined;
  const b = INSTRUMENT_BINDINGS[sym.id.replace(/--earlier(-\d+)?$/, '')];
  if (!b) return undefined;
  const ids = new Set(sym.pins.map((p) => p.id));
  return Object.values(b.pins).every((p) => ids.has(p)) ? b : undefined;
}

export const INSTRUMENT_MODELS = new Set(['mego', 'mego-dual', 'vego', 'zoolark']);

// ── MEGO ──
/** Rated output power (MEGO user documentation). */
export const MEGO_RATED_W = 6;

export function megoVoltage(c: ComponentInstance): { ok: true; v: number } | { ok: false; error: string } {
  const v = resolveConfig(c.config).outputVoltage;
  return megoVoltageInRange(v) ? { ok: true, v } : { ok: false, error: `MEGO's output is set to ${v} V, outside its ${MEGO_MIN_V}–${MEGO_MAX_V} V range` };
}

// ── MEGO Dual ──
/** Runtime power keys of MEGO Dual's two channels (in `SimRuntime.off` / `useSim.off`). */
export const dualChannelKey = (id: string, side: 'pos' | 'neg') => `${id}#${side}`;

/** MEGO Dual's two set voltages (positive ≥ 0, negative ≤ 0); out of range = error, never clamped. */
export function megoDualVoltages(c: ComponentInstance): { ok: true; pos: number; neg: number } | { ok: false; error: string } {
  const cfg = resolveConfig(c.config);
  const errors: string[] = [];
  if (!dualVoltageInRange(cfg.positiveVoltage, 'positive')) errors.push(`the positive output is set to ${cfg.positiveVoltage} V, outside its 0 to +${MEGO_DUAL_MAX_V} V range`);
  if (!dualVoltageInRange(cfg.negativeVoltage, 'negative')) errors.push(`the negative output is set to ${cfg.negativeVoltage} V, outside its −${MEGO_DUAL_MAX_V} to 0 V range`);
  return errors.length ? { ok: false, error: errors.join('; ') } : { ok: true, pos: cfg.positiveVoltage, neg: cfg.negativeVoltage };
}

// ── VEGO ──
/** Ranges printed at VEGO's jacks: 10 A (10A jack), 500 mA (mA jack fuse), 600 V (V jack). */
export const VEGO_MAX_A = 10;
export const VEGO_MAX_MA = 0.5;
export const VEGO_MAX_V = 600;
/** Ideal ohmmeter: test voltage across the unknown (resistance = test voltage / current). */
export const VEGO_TEST_V = 0.2;
/** Largest resistance shown before OL (4 digits in MΩ). */
export const VEGO_MAX_OHM = 9999e6;

/** Which red jack a mode uses (the other one is open). */
export const vegoJack = (mode: MeasurementMode): 'a10' | 'v' => (mode === 'A' ? 'a10' : 'v');
export const VEGO_JACK_NAME = { a10: '10A', v: 'VΩ / mA' } as const;

// ── Zoolark ──
/** Zoolark's header GND pins: one common ground inside (any one of them is the reference). */
export const ZOOLARK_GROUND_PINS = ['gnd', 'gnd-dc', 'gnd-ch1', 'gnd-ch2'] as const;
export const ZOOLARK_MIN_F = 0.1;
export const ZOOLARK_MAX_F = 1e6;
export const ZOOLARK_MAX_AMPLITUDE = 4;
export const ZOOLARK_MAX_OFFSET = 4;
/** Oscilloscope input impedance (both channels, to the common ground). */
export const ZOOLARK_SCOPE_R = 1e6;
/** Oscilloscope input range: 30 V pk-pk, i.e. ±15 V about ground. */
export const ZOOLARK_SCOPE_MAX = 15;
/** Fixed DC outputs and their documented current limits (null = "USB limit", not stated). */
export const ZOOLARK_SUPPLIES = [
  { term: 'p5', name: '+5V', v: 5, imax: null },
  { term: 'n5', name: '−5V', v: -5, imax: 0.05 },
  { term: 'p33', name: '+3.3V', v: 3.3, imax: 0.2 },
] as const;
const UNIT_SCALE = { Hz: 1, kHz: 1e3, MHz: 1e6 } as const;

/** Zoolark's WAV output as a waveform (the generator runs in both screen modes). */
export function zoolarkWave(c: ComponentInstance): { ok: true; wave: Wave } | { ok: false; errors: string[] } {
  const cfg = resolveConfig(c.config);
  const errors: string[] = [];
  const num = (s: string) => (/^\s*-?(\d+(\.\d*)?|\.\d+)\s*$/.test(s) ? Number(s) : NaN);
  const amp = num(cfg.amplitude);
  const f = num(cfg.frequency) * (UNIT_SCALE[cfg.frequencyUnit] ?? NaN);
  const off = num(cfg.dcOffset);
  if (!Number.isFinite(amp) || Math.abs(amp) > ZOOLARK_MAX_AMPLITUDE) errors.push(`amplitude must be from −${ZOOLARK_MAX_AMPLITUDE} to ${ZOOLARK_MAX_AMPLITUDE} Vpk (set: ${cfg.amplitude} Vpk)`);
  if (!Number.isFinite(f) || f < ZOOLARK_MIN_F || f > ZOOLARK_MAX_F) errors.push(`frequency must be from 0.1 Hz to 1 MHz (set: ${cfg.frequency} ${cfg.frequencyUnit})`);
  if (!Number.isFinite(off) || Math.abs(off) > ZOOLARK_MAX_OFFSET) errors.push(`DC offset must be from −${ZOOLARK_MAX_OFFSET} V to ${ZOOLARK_MAX_OFFSET} V (set: ${cfg.dcOffset} V)`);
  if (errors.length) return { ok: false, errors };
  const shape: Record<ZoolarkWave, Wave['shape']> = { triangle: 'triangle', square: 'square', sine: 'sine' };
  return { ok: true, wave: { shape: shape[cfg.waveform], amplitude: amp, offset: off, frequency: f, duty: 50, phase: 0, delay: 0, low: 0, high: 0, rise: 0, fall: 0 } };
}
