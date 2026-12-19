// Configurable EIM instruments: per-instance settings, defaults, formatting and validation.
// Pure (no DOM). The values are illustrative display content only: nothing here simulates,
// measures or limits real hardware.

import { parsePinNames } from '../library/builtin/pinHeader';
import type {
  ComponentInstance,
  FrequencyUnit,
  InstrumentConfig,
  InstrumentType,
  MeasurementMode,
  SwitchPosition,
  SymbolDef,
  ZoolarkMode,
  ZoolarkWave,
} from '../types';

export const ZOOLARK_MODES: { id: ZoolarkMode; label: string }[] = [
  { id: 'function-generator', label: 'Function Generator' },
  { id: 'oscilloscope', label: 'Oscilloscope' },
];
/** Zoolark waveforms in the order of the artwork's selector (absent = triangle). */
export const ZOOLARK_WAVES: { id: ZoolarkWave; label: string }[] = [
  { id: 'triangle', label: 'Triangle' },
  { id: 'square', label: 'Square' },
  { id: 'sine', label: 'Sine' },
];
export const MEASUREMENT_MODES: MeasurementMode[] = ['A', 'mA', 'V', 'Ω', '°C'];
/** VEGO artwork layer (selector position, DC indicator) of each measurement mode. */
export const VEGO_LAYERS: Record<MeasurementMode, string> = { A: 'a', mA: 'ma', V: 'v', 'Ω': 'ohm', '°C': 'temp' };
export const FREQUENCY_UNITS: FrequencyUnit[] = ['Hz', 'kHz', 'MHz'];
/** MEGO's output voltage range (v0.9.4): 3 V to 24 V, both ends included. */
export const MEGO_MIN_V = 3;
export const MEGO_MAX_V = 24;
export const MEGO_RANGE_ERROR = 'MEGO output voltage range is 3–24 V.';
/** Quick presets for MEGO, all inside its output range. */
export const VOLTAGE_PRESETS = [3.3, 5, 6, 9, 12, 24];
/** Is `v` a MEGO output voltage (3–24 V, decimals allowed)? */
export const megoVoltageInRange = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= MEGO_MIN_V && v <= MEGO_MAX_V;

/** Settings with every default filled in. */
/**
 * Zoolark's amplitude is a PEAK value (Vpk): the waveform swings offset ± amplitude, so
 * Vpp = 2 × Vpk. This is the simulation's convention, read from the TG491 documentation (a signed
 * range labelled in V); it has not been verified against a physical Zoolark yet.
 */
export const ZOOLARK_AMPLITUDE_NOTE = 'Peak amplitude in Vpk (not peak-to-peak): the output swings offset ± amplitude, so Vpp = 2 × Vpk. Simulation convention, not yet verified against a physical Zoolark.';
export interface ResolvedConfig {
  outputVoltage: number;
  instrumentMode: ZoolarkMode;
  amplitude: string;
  frequency: string;
  frequencyUnit: FrequencyUnit;
  dcOffset: string;
  waveform: ZoolarkWave;
  showValues: boolean;
  measurementMode: MeasurementMode;
  showReading: boolean;
  displayReading: string;
  /** MEGO Dual, signed: positive ≥ 0, negative ≤ 0. */
  positiveVoltage: number;
  negativeVoltage: number;
  /** Boards: pin name / number labels (resolved with the symbol's defaults, see resolveConfig). */
  showPinNames: boolean;
  showPinNumbers: boolean;
  /** Illustration opacity in percent (0–100). */
  opacity: number;
  /** Breadboard slide switch knob. */
  switchPosition: SwitchPosition;
}

export const DEFAULT_CONFIG: ResolvedConfig = {
  outputVoltage: 5,
  instrumentMode: 'function-generator',
  amplitude: '1.0',
  frequency: '10.00',
  frequencyUnit: 'kHz',
  dcOffset: '0',
  waveform: 'triangle',
  showValues: true,
  measurementMode: 'V',
  showReading: false,
  displayReading: '',
  positiveVoltage: 4.5,
  negativeVoltage: -4.5,
  showPinNames: true,
  showPinNumbers: true,
  opacity: 100,
  switchPosition: 'left',
};

export function instrumentType(sym: SymbolDef | undefined): InstrumentType | null {
  return sym?.instrument?.type ?? null;
}

/** Settings with defaults filled in; with `sym`, its pin label defaults (boards) apply. */
export function resolveConfig(cfg: InstrumentConfig | undefined, sym?: SymbolDef): ResolvedConfig {
  const pl = sym?.instrument?.pinLabels;
  // Physical parts with optional pin letters (MOSFET G / D / S) start with them hidden.
  const base = pl ? { ...DEFAULT_CONFIG, showPinNames: pl.names, showPinNumbers: pl.numbers } : sym?.physical?.pinLabels ? { ...DEFAULT_CONFIG, showPinNames: false } : DEFAULT_CONFIG;
  return { ...base, ...(cfg ?? {}) } as ResolvedConfig;
}

export function componentConfig(c: ComponentInstance, sym?: SymbolDef): ResolvedConfig {
  return resolveConfig(c.config, sym);
}

/**
 * Which pin labels an instance shows. Only boards have the toggles; every other symbol shows
 * all of its body texts as before.
 */
export function pinLabelsShown(c: ComponentInstance, sym: SymbolDef): { names: boolean; numbers: boolean } {
  if (sym.header) return { names: true, numbers: c.config?.showPinNumbers ?? true };
  if (sym.instrument?.type !== 'board') return { names: true, numbers: true };
  const cfg = componentConfig(c, sym);
  return { names: cfg.showPinNames, numbers: cfg.showPinNumbers };
}

const EPS = 1e-9;

/**
 * MEGO's three-digit display: below 10 two decimals (5.00), from 10 one decimal (12.0), from
 * 100 none (120). Rounding is applied before choosing, so 9.996 shows 10.0. Returns null for
 * negative, non-finite or unrepresentable (≥ 999.5) values.
 */
export function formatVoltage(v: number): string | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
  const two = Math.round(v * 100 + EPS) / 100;
  if (two < 10) return two.toFixed(2);
  const one = Math.round(v * 10 + EPS) / 10;
  if (one < 100) return one.toFixed(1);
  const zero = Math.round(v + EPS);
  return zero < 1000 ? String(zero) : null;
}

/** Largest magnitude MEGO Dual's display shows (three digits, one decimal); not a hardware limit. */
export const DUAL_MAX = 99.9;

/**
 * MEGO Dual: the magnitude shown for one side, one decimal ("4.5"). The positive side accepts
 * values ≥ 0, the negative side values ≤ 0 (the sign is never flipped). Null when invalid.
 */
export function formatDualVoltage(v: number, side: 'positive' | 'negative'): string | null {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  if (side === 'positive' ? v < 0 : v > 0) return null;
  const one = Math.round(Math.abs(v) * 10 + EPS) / 10;
  return one <= DUAL_MAX ? one.toFixed(1) : null;
}

/**
 * MEGO Dual's adjustable range per side, from EIM's MEGO Dual documentation
 * (support.eimtechnology.com/documentation/mego-dual-module, specification image: "Positive Rail
 * (up to +12V)", "Negative Rail (up to -12V)"; the display starts at 0.0, one decimal).
 */
export const MEGO_DUAL_MAX_V = 12;

/** One side within MEGO Dual's documented range (0 … +12 V, −12 … 0 V). */
export function dualVoltageInRange(v: number, side: 'positive' | 'negative'): boolean {
  return formatDualVoltage(v, side) !== null && Math.abs(v) <= MEGO_DUAL_MAX_V + 1e-9;
}

/** Display text of one side: "+ 4.5" / "− 4.5" (U+2212 minus). */
export function dualDisplayText(v: number, side: 'positive' | 'negative'): string {
  const m = formatDualVoltage(v, side);
  return m === null ? '---' : `${side === 'positive' ? '+' : '\u2212'} ${m}`;
}

const NUMBER = /^-?(\d+(\.\d*)?|\.\d+)$/;

/** Digits in a numeric string (what a seven-segment display needs cells for). */
const digitCount = (s: string) => s.replace(/[^0-9]/g, '').length;

/** A typed display number: digits with at most one point, optional minus, short. */
export function validNumberText(s: string, opts: { negative?: boolean; maxDigits?: number } = {}): boolean {
  const t = s.trim();
  if (!NUMBER.test(t) || t.length > 9) return false;
  if (!opts.negative && t.startsWith('-')) return false;
  const d = digitCount(t);
  return d >= 1 && d <= (opts.maxDigits ?? 6);
}

/** Illustration opacity in percent: a number from 0 to 100. */
export const validOpacity = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100;

/**
 * Problems with a draft configuration for this instrument (empty = valid). `original` = the
 * instance's current settings: a MEGO voltage saved before v0.9.4 outside 3–24 V stays valid as
 * long as it is not edited (old projects open and keep their display).
 */
export function configErrors(type: InstrumentType, cfg: ResolvedConfig, original?: ResolvedConfig): string[] {
  const e: string[] = [];
  if (!validOpacity(cfg.opacity)) e.push('Opacity must be a number from 0 to 100 %.');
  if (type === 'mego') {
    const kept = original !== undefined && cfg.outputVoltage === original.outputVoltage && formatVoltage(cfg.outputVoltage) !== null;
    if (!kept && !megoVoltageInRange(cfg.outputVoltage)) e.push(MEGO_RANGE_ERROR);
  }
  if (type === 'mego-dual') {
    // Documented range 0 … ±12 V. A value saved before the range was enforced stays valid while
    // it is not edited (old projects open unchanged), as for MEGO.
    const keptP = original !== undefined && cfg.positiveVoltage === original.positiveVoltage && formatDualVoltage(cfg.positiveVoltage, 'positive') !== null;
    const keptN = original !== undefined && cfg.negativeVoltage === original.negativeVoltage && formatDualVoltage(cfg.negativeVoltage, 'negative') !== null;
    if (!keptP && !dualVoltageInRange(cfg.positiveVoltage, 'positive')) e.push(`Positive voltage must be a number from 0 to ${MEGO_DUAL_MAX_V} V.`);
    if (!keptN && !dualVoltageInRange(cfg.negativeVoltage, 'negative')) e.push(`Negative voltage must be a number from −${MEGO_DUAL_MAX_V} to 0 V (enter it with its minus sign).`);
  }
  if (type === 'zoolark') {
    if (!validNumberText(cfg.amplitude)) e.push('Amplitude must be a positive number (up to 6 digits).');
    if (!validNumberText(cfg.frequency)) e.push('Frequency must be a positive number (up to 6 digits).');
    if (!validNumberText(cfg.dcOffset, { negative: true })) e.push('DC offset must be a number (up to 6 digits).');
  }
  if (type === 'vego' && cfg.showReading) {
    const v = parseVegoReading(cfg.displayReading, cfg.measurementMode);
    if (v === null) {
      e.push(
        cfg.measurementMode === 'Ω'
          ? 'Resistance must be a number in ohms, optionally with k or M (e.g. 470, 4.7k, 2.2M).'
          : 'Reading must be a number.',
      );
    } else if (vegoReading(v, cfg.measurementMode) === 'over') {
      e.push(`The reading does not fit VEGO's four-digit display (largest: 9999${cfg.measurementMode === 'Ω' ? ' MΩ' : ''}).`);
    }
  }
  return e;
}

/**
 * The settings stored on an instance: only fields that belong to this instrument type, so
 * instances stay small. Zoolark keeps its Function Generator values in Oscilloscope mode.
 */
export function storedConfig(type: InstrumentType, cfg: ResolvedConfig): InstrumentConfig {
  // Opacity is stored only when it differs from the default (100 %).
  const op = validOpacity(cfg.opacity) && cfg.opacity !== 100 ? { opacity: cfg.opacity } : {};
  return { ...typeConfig(type, cfg), ...op };
}

function typeConfig(type: InstrumentType, cfg: ResolvedConfig): InstrumentConfig {
  const t = (s: string) => s.trim();
  switch (type) {
    case 'mego':
      return { outputVoltage: cfg.outputVoltage };
    case 'mego-dual':
      return { positiveVoltage: cfg.positiveVoltage, negativeVoltage: cfg.negativeVoltage };
    case 'board':
      return { showPinNames: cfg.showPinNames, showPinNumbers: cfg.showPinNumbers };
    case 'module':
      return {};
    case 'zoolark':
      return {
        instrumentMode: cfg.instrumentMode,
        amplitude: t(cfg.amplitude),
        frequency: t(cfg.frequency),
        frequencyUnit: cfg.frequencyUnit,
        dcOffset: t(cfg.dcOffset),
        ...(cfg.waveform !== 'triangle' ? { waveform: cfg.waveform } : {}),
        showValues: cfg.showValues,
      };
    case 'vego': {
      // Readings are stored in the mode's base unit (ohms in Ω mode: "2.2k" → "2200").
      const r = parseVegoReading(cfg.displayReading, cfg.measurementMode) ?? t(cfg.displayReading);
      return {
        measurementMode: cfg.measurementMode,
        showReading: cfg.showReading,
        ...(r ? { displayReading: r } : {}),
      };
    }
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Untrusted instance settings from files: known fields with valid values only. */
export function parseInstrumentConfig(v: unknown): InstrumentConfig | undefined {
  if (!isObj(v)) return undefined;
  const out: InstrumentConfig = {};
  if (typeof v.outputVoltage === 'number' && formatVoltage(v.outputVoltage) !== null) out.outputVoltage = v.outputVoltage;
  if (ZOOLARK_MODES.some((m) => m.id === v.instrumentMode)) out.instrumentMode = v.instrumentMode as ZoolarkMode;
  for (const k of ['amplitude', 'frequency'] as const) if (typeof v[k] === 'string' && validNumberText(v[k] as string)) out[k] = (v[k] as string).trim();
  if (typeof v.dcOffset === 'string' && validNumberText(v.dcOffset, { negative: true })) out.dcOffset = v.dcOffset.trim();
  if ((FREQUENCY_UNITS as unknown[]).includes(v.frequencyUnit)) out.frequencyUnit = v.frequencyUnit as FrequencyUnit;
  if (typeof v.showValues === 'boolean') out.showValues = v.showValues;
  if (v.waveform === 'square' || v.waveform === 'sine' || v.waveform === 'triangle') out.waveform = v.waveform;
  if ((MEASUREMENT_MODES as unknown[]).includes(v.measurementMode)) out.measurementMode = v.measurementMode as MeasurementMode;
  if (typeof v.showReading === 'boolean') out.showReading = v.showReading;
  if (typeof v.displayReading === 'string' && validReadingText(v.displayReading)) out.displayReading = v.displayReading.trim();
  if (typeof v.positiveVoltage === 'number' && formatDualVoltage(v.positiveVoltage, 'positive') !== null) out.positiveVoltage = v.positiveVoltage;
  if (typeof v.negativeVoltage === 'number' && formatDualVoltage(v.negativeVoltage, 'negative') !== null) out.negativeVoltage = v.negativeVoltage;
  if (typeof v.showPinNames === 'boolean') out.showPinNames = v.showPinNames;
  if (typeof v.showPinNumbers === 'boolean') out.showPinNumbers = v.showPinNumbers;
  const names = parsePinNames(v.pinNames);
  if (names) out.pinNames = names;
  if (validOpacity(v.opacity)) out.opacity = v.opacity;
  if (v.switchPosition === 'left' || v.switchPosition === 'right') out.switchPosition = v.switchPosition;
  // V2 switch / potentiometer settings (simulation inputs, normal document data).
  if (v.switchClosed === true) out.switchClosed = true;
  if (v.switchThrow === '2' || v.switchThrow === '3') out.switchThrow = v.switchThrow;
  if (typeof v.wiper === 'number' && Number.isFinite(v.wiper) && v.wiper >= 0 && v.wiper <= 100) out.wiper = v.wiper;
  // V2 waveform source parameters: finite numbers only (ranges are checked by the simulator).
  if (v.wave && typeof v.wave === 'object' && !Array.isArray(v.wave)) {
    const src = v.wave as Record<string, unknown>;
    const wave: Record<string, number> = {};
    for (const k of ['amplitude', 'offset', 'frequency', 'duty', 'phase', 'delay', 'low', 'high', 'rise', 'fall']) {
      if (typeof src[k] === 'number' && Number.isFinite(src[k])) wave[k] = src[k] as number;
    }
    if (Object.keys(wave).length) out.wave = wave;
  }
  return Object.keys(out).length ? out : undefined;
}

/** Does this Breadboard Library part have per-instance settings (slide switch, pin letters)? */
export const hasPhysicalConfig = (sym: SymbolDef): boolean => !!(sym.physical?.slider || sym.physical?.pinLabels);

/**
 * The settings stored on a physical part: the knob position (switch) and / or the pin letter
 * toggle (only when shown, so a default instance stores nothing).
 */
export function physicalConfig(sym: SymbolDef, cfg: ResolvedConfig): InstrumentConfig | undefined {
  const out: InstrumentConfig = {};
  if (sym.physical?.slider) out.switchPosition = cfg.switchPosition;
  if (sym.physical?.pinLabels && cfg.showPinNames) out.showPinNames = true;
  return Object.keys(out).length ? out : undefined;
}

/**
 * Mode artwork for this instance: Zoolark's screen, VEGO's selector position (falls back to the
 * first layer the symbol has).
 */
export function instrumentLayer(c: ComponentInstance, sym: SymbolDef): string | null {
  const layers = sym.instrument?.layers;
  if (!layers) return null;
  const cfg = componentConfig(c);
  const mode = sym.instrument?.type === 'vego' ? VEGO_LAYERS[cfg.measurementMode] : cfg.instrumentMode;
  if (mode !== undefined && layers[mode] !== undefined) return mode;
  return Object.keys(layers)[0] ?? null;
}

// ── VEGO reading (v0.9.4): four digit cells, Ω / kΩ / MΩ ──
// Illustrative display content only: the rounding below fits a number into the four digit cells
// of the drawing; it does not model the meter's resolution or accuracy.

/** Numeric digit cells on VEGO's LCD (the decimal point and the minus sign take no cell). */
export const VEGO_DIGITS = 4;
/** Unit prefix shown beside Ω. */
export type VegoPrefix = '' | 'k' | 'M';
/** What the LCD shows: unsigned digits (with an optional point), sign and prefix; or over range. */
export type VegoShown = { digits: string; negative: boolean; prefix: VegoPrefix } | 'over';

/** A stored reading: a plain decimal number in the base unit, sign allowed, 1–15 digits. */
export function validReadingText(s: string): boolean {
  const t = s.trim();
  return NUMBER.test(t) && digitCount(t) >= 1 && digitCount(t) <= 15;
}

/** Canonical decimal text: no leading zeros (one before the point), no trailing fraction zeros. */
function canonical(neg: boolean, int: string, frac: string, keepFrac = false): string {
  const i = int.replace(/^0+(?=\d)/, '') || '0';
  // Typed precision is kept (5.00 V stays 5.00); only a k / M conversion drops trailing zeros.
  const f = keepFrac ? frac : frac.replace(/0+$/, '');
  const body = f ? `${i}.${f}` : i;
  return neg && /[1-9]/.test(body) ? `-${body}` : body;
}

/** Move the decimal point of int.frac by `n` places (n > 0: to the right), exactly. */
function shiftPoint(int: string, frac: string, n: number): [string, string] {
  const digits = int + frac;
  const at = int.length + n;
  if (at <= 0) return ['0', '0'.repeat(-at) + digits];
  if (at >= digits.length) return [digits + '0'.repeat(at - digits.length), ''];
  return [digits.slice(0, at), digits.slice(at)];
}

const READING = /^(-?)(\d+(?:\.\d*)?|\.\d+)$/;
const OHMS = /^(-?)(\d+(?:\.\d*)?|\.\d+)\s*([kKM]?)\s*(?:Ω|ohms?)?$/;

/**
 * A typed VEGO reading as a canonical decimal string in the mode's base unit, or null.
 * Ω mode also takes k / K (kilo) or M (mega) and an optional trailing Ω: "4.7k" → "4700",
 * "2.2M" → "2200000". Lower-case m is refused there (milli or mega would be a guess).
 */
export function parseVegoReading(s: string, mode: MeasurementMode): string | null {
  const m = (mode === 'Ω' ? OHMS : READING).exec(s.trim());
  if (!m) return null;
  const prefix = m[3] ?? '';
  const [int, frac = ''] = m[2].split('.');
  const [i, f] = shiftPoint(int, frac, prefix === 'M' ? 6 : prefix ? 3 : 0);
  const out = canonical(m[1] === '-', i, f, !prefix);
  return validReadingText(out) ? out : null;
}

/** Round int.frac half up to `decimals` places (exact decimal arithmetic). */
function roundDecimal(int: string, frac: string, decimals: number): [string, string] {
  if (frac.length <= decimals) return [int, frac];
  const keep = (int + frac.slice(0, decimals)).split('').map(Number);
  if (Number(frac[decimals]) >= 5) {
    let k = keep.length - 1;
    while (k >= 0 && keep[k] === 9) keep[k--] = 0;
    if (k < 0) keep.unshift(1);
    else keep[k]++;
  }
  const all = keep.join('');
  const intLen = all.length - decimals;
  return [all.slice(0, intLen), all.slice(intLen)];
}

/**
 * Fit an unsigned decimal into the digit cells: the integer part keeps all its digits (more than
 * the cells cannot be shown: null), the fraction is rounded to the cells that remain. `trim`
 * drops trailing fraction zeros (Ω readings: "2.2", not "2.200"); otherwise typed decimals that
 * fit are kept ("5.00").
 */
export function fitDigits(abs: string, trim: boolean, cells = VEGO_DIGITS): string | null {
  let [int, frac = ''] = abs.split('.');
  int = int.replace(/^0+(?=\d)/, '') || '0';
  for (;;) {
    if (int.length > cells) return null;
    const [i, f] = roundDecimal(int, frac, cells - int.length);
    if (i.length !== int.length) {
      // Rounding carried into a new integer digit (99.996 → 100.00): fit again.
      [int, frac] = [i, f];
      continue;
    }
    const ff = trim ? f.replace(/0+$/, '') : f;
    return ff ? `${i}.${ff}` : i;
  }
}

/**
 * What VEGO's LCD shows for a stored reading (base unit) in a mode, or null when the text is not
 * a number. Ω picks Ω / kΩ / MΩ after rounding, so 999.96 Ω shows 1 kΩ and 999 999.9 Ω 1 MΩ.
 * More than four integer digits (in MΩ for Ω) is 'over' (drawn as the LCD's OL).
 */
export function vegoReading(text: string, mode: MeasurementMode): VegoShown | null {
  const t = text.trim();
  if (!READING.test(t)) return null;
  const sign = t.startsWith('-');
  const [int, frac = ''] = t.replace(/^-/, '').split('.');
  const shown = (digits: string, prefix: VegoPrefix): VegoShown => ({ digits, negative: sign && /[1-9]/.test(digits), prefix });
  if (mode !== 'Ω') {
    const digits = fitDigits(frac ? `${int}.${frac}` : int, false);
    return digits === null ? 'over' : shown(digits, '');
  }
  const prefixes: [VegoPrefix, number][] = [['', 0], ['k', 3], ['M', 6]];
  const intDigits = (int.replace(/^0+/, '') || '0').length;
  for (let p = intDigits > 6 ? 2 : intDigits > 3 ? 1 : 0; p < prefixes.length; p++) {
    const [i, f] = shiftPoint(int, frac, -prefixes[p][1]);
    const digits = fitDigits(f ? `${i}.${f}` : i, true);
    const last = p === prefixes.length - 1;
    if (digits === null) {
      if (last) return 'over';
      continue;
    }
    // A rounded value of 1000 or more belongs to the next prefix (999.96 Ω → 1 kΩ).
    if (!last && digits.split('.')[0].length > 3) continue;
    return shown(digits, prefixes[p][0]);
  }
  return 'over';
}

/** Short text of what the LCD shows, for the Properties dialog ("2.2 kΩ", "OL"). */
export function vegoReadingLabel(text: string, mode: MeasurementMode): string {
  const v = parseVegoReading(text, mode);
  const r = v === null ? null : vegoReading(v, mode);
  if (r === null) return '—';
  if (r === 'over') return 'OL';
  return `${r.negative ? '−' : ''}${r.digits} ${r.prefix}${mode}`;
}
