// Configurable EIM instruments: per-instance settings, defaults, formatting and validation.
// Pure (no DOM). The values are illustrative display content only: nothing here simulates,
// measures or limits real hardware.

import type {
  ComponentInstance,
  FrequencyUnit,
  InstrumentConfig,
  InstrumentType,
  MeasurementMode,
  SwitchPosition,
  SymbolDef,
  ZoolarkMode,
} from '../types';

export const ZOOLARK_MODES: { id: ZoolarkMode; label: string }[] = [
  { id: 'function-generator', label: 'Function Generator' },
  { id: 'oscilloscope', label: 'Oscilloscope' },
];
export const MEASUREMENT_MODES: MeasurementMode[] = ['A', 'mA', 'V', 'Ω', '°C'];
/** VEGO artwork layer (selector position, DC indicator) of each measurement mode. */
export const VEGO_LAYERS: Record<MeasurementMode, string> = { A: 'a', mA: 'ma', V: 'v', 'Ω': 'ohm', '°C': 'temp' };
export const FREQUENCY_UNITS: FrequencyUnit[] = ['Hz', 'kHz', 'MHz'];
/** Illustrative quick presets for MEGO (not hardware limits). */
export const VOLTAGE_PRESETS = [1.8, 3.3, 5, 6, 9, 12];

/** Settings with every default filled in. */
export interface ResolvedConfig {
  outputVoltage: number;
  instrumentMode: ZoolarkMode;
  amplitude: string;
  frequency: string;
  frequencyUnit: FrequencyUnit;
  dcOffset: string;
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

/** Problems with a draft configuration for this instrument (empty = valid). */
export function configErrors(type: InstrumentType, cfg: ResolvedConfig): string[] {
  const e: string[] = [];
  if (!validOpacity(cfg.opacity)) e.push('Opacity must be a number from 0 to 100 %.');
  if (type === 'mego' && formatVoltage(cfg.outputVoltage) === null) {
    e.push('Output voltage must be a number from 0 to 999 V.');
  }
  if (type === 'mego-dual') {
    if (formatDualVoltage(cfg.positiveVoltage, 'positive') === null) e.push(`Positive voltage must be a number from 0 to ${DUAL_MAX} V.`);
    if (formatDualVoltage(cfg.negativeVoltage, 'negative') === null) e.push(`Negative voltage must be a number from −${DUAL_MAX} to 0 V (enter it with its minus sign).`);
  }
  if (type === 'zoolark') {
    if (!validNumberText(cfg.amplitude)) e.push('Amplitude must be a positive number (up to 6 digits).');
    if (!validNumberText(cfg.frequency)) e.push('Frequency must be a positive number (up to 6 digits).');
    if (!validNumberText(cfg.dcOffset, { negative: true })) e.push('DC offset must be a number (up to 6 digits).');
  }
  if (type === 'vego' && cfg.showReading && !validNumberText(cfg.displayReading, { negative: true })) {
    e.push('Reading must be a number (up to 6 digits).');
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
        showValues: cfg.showValues,
      };
    case 'vego':
      return {
        measurementMode: cfg.measurementMode,
        showReading: cfg.showReading,
        ...(t(cfg.displayReading) ? { displayReading: t(cfg.displayReading) } : {}),
      };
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
  if ((MEASUREMENT_MODES as unknown[]).includes(v.measurementMode)) out.measurementMode = v.measurementMode as MeasurementMode;
  if (typeof v.showReading === 'boolean') out.showReading = v.showReading;
  if (typeof v.displayReading === 'string' && validNumberText(v.displayReading, { negative: true })) out.displayReading = v.displayReading.trim();
  if (typeof v.positiveVoltage === 'number' && formatDualVoltage(v.positiveVoltage, 'positive') !== null) out.positiveVoltage = v.positiveVoltage;
  if (typeof v.negativeVoltage === 'number' && formatDualVoltage(v.negativeVoltage, 'negative') !== null) out.negativeVoltage = v.negativeVoltage;
  if (typeof v.showPinNames === 'boolean') out.showPinNames = v.showPinNames;
  if (typeof v.showPinNumbers === 'boolean') out.showPinNumbers = v.showPinNumbers;
  if (validOpacity(v.opacity)) out.opacity = v.opacity;
  if (v.switchPosition === 'left' || v.switchPosition === 'right') out.switchPosition = v.switchPosition;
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
