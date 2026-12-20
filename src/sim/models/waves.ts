// Ideal waveform voltage sources (V2 Milestone 3). Pure.
//
// Parameters are document data (`ComponentInstance.config.wave`, undoable); absent fields take the
// documented defaults of a newly placed source (like a resistor's default 10k). Values outside the
// valid range are ERRORS, never clamped.
//
//   sine      offset + amplitude · sin(2π f (t − delay) + phase)      (offset before the delay)
//   square    offset ± amplitude: rises at the start of each period, high for duty % of it
//             (edges last 10⁻⁶ of a period, so the solver steps onto them exactly); low before delay
//   triangle  offset ± amplitude, rising for duty % of each period (50 = symmetric); starts at the
//             offset going up, like a sine
//   pulse     low → high after `delay`, rise / fall times, high for duty % of the period

import type { WaveConfig } from '../../types';
import { formatSi } from './values';

export type WaveShape = 'sine' | 'square' | 'triangle' | 'pulse';

/** A fully resolved, validated waveform (crosses the worker boundary). */
export interface Wave {
  shape: WaveShape;
  amplitude: number;
  offset: number;
  frequency: number;
  /** % of the period high (square, pulse) or rising (triangle). */
  duty: number;
  /** Degrees (sine). */
  phase: number;
  delay: number;
  /** Pulse levels and edge times (pulse only). */
  low: number;
  high: number;
  rise: number;
  fall: number;
}

export const WAVE_MODELS: Record<string, WaveShape> = { vsine: 'sine', vsquare: 'square', vtriangle: 'triangle', vpulse: 'pulse' };

export const WAVE_DEFAULTS: Record<WaveShape, Required<WaveConfig>> = {
  sine: { amplitude: 1, offset: 0, frequency: 1000, duty: 50, phase: 0, delay: 0, low: 0, high: 5, rise: 0, fall: 0 },
  square: { amplitude: 1, offset: 0, frequency: 1000, duty: 50, phase: 0, delay: 0, low: 0, high: 5, rise: 0, fall: 0 },
  triangle: { amplitude: 1, offset: 0, frequency: 1000, duty: 50, phase: 0, delay: 0, low: 0, high: 5, rise: 0, fall: 0 },
  pulse: { amplitude: 1, offset: 0, frequency: 1000, duty: 50, phase: 0, delay: 0, low: 0, high: 5, rise: 0, fall: 0 },
};

/** Which parameters each shape uses (dialog fields, summary, validation). */
export const WAVE_FIELDS: Record<WaveShape, (keyof WaveConfig)[]> = {
  sine: ['amplitude', 'offset', 'frequency', 'phase', 'delay'],
  square: ['amplitude', 'offset', 'frequency', 'duty', 'delay'],
  triangle: ['amplitude', 'offset', 'frequency', 'duty', 'delay'],
  pulse: ['low', 'high', 'frequency', 'duty', 'delay', 'rise', 'fall'],
};

export const WAVE_FIELD_INFO: Record<keyof WaveConfig, { label: string; unit: string }> = {
  amplitude: { label: 'Amplitude (peak)', unit: 'V' },
  offset: { label: 'DC offset', unit: 'V' },
  frequency: { label: 'Frequency', unit: 'Hz' },
  duty: { label: 'Duty cycle', unit: '%' },
  phase: { label: 'Phase', unit: '°' },
  delay: { label: 'Delay', unit: 's' },
  low: { label: 'Low level', unit: 'V' },
  high: { label: 'High level', unit: 'V' },
  rise: { label: 'Rise time', unit: 's' },
  fall: { label: 'Fall time', unit: 's' },
};

export const MAX_FREQUENCY = 1e9;
export const MAX_LEVEL = 1e4;

/** Resolve and validate; errors are plain-language, one per bad field. */
export function resolveWave(shape: WaveShape, cfg: WaveConfig | undefined): { ok: true; wave: Wave } | { ok: false; errors: string[] } {
  const w = { ...WAVE_DEFAULTS[shape], ...(cfg ?? {}) };
  const errors: string[] = [];
  const used = new Set(WAVE_FIELDS[shape]);
  const num = (k: keyof WaveConfig) => (Number.isFinite(w[k]) ? null : errors.push(`${WAVE_FIELD_INFO[k].label} is not a number`));
  for (const k of used) num(k);
  if (used.has('amplitude') && !(w.amplitude >= 0 && w.amplitude <= MAX_LEVEL)) errors.push(`Amplitude must be 0 … ${MAX_LEVEL} V`);
  for (const k of ['offset', 'low', 'high'] as const) if (used.has(k) && !(Math.abs(w[k]) <= MAX_LEVEL)) errors.push(`${WAVE_FIELD_INFO[k].label} must be within ±${MAX_LEVEL} V`);
  if (!(w.frequency > 0 && w.frequency <= MAX_FREQUENCY)) errors.push('Frequency must be greater than 0 Hz (at most 1 GHz)');
  if (used.has('duty') && !(w.duty >= 1 && w.duty <= 99)) errors.push('Duty cycle must be between 1 % and 99 %');
  if (used.has('delay') && !(w.delay >= 0)) errors.push('Delay must be 0 s or more');
  if (shape === 'pulse') {
    if (!(w.rise >= 0) || !(w.fall >= 0)) errors.push('Rise and fall times must be 0 s or more');
    const period = 1 / w.frequency;
    if (w.rise + w.fall >= period) errors.push('Rise + fall time must be shorter than the period');
    else if ((w.duty / 100) * period <= w.rise) errors.push('The high time (duty × period) must be longer than the rise time');
    else if ((w.duty / 100) * period + w.fall >= period) errors.push('The low time must be longer than the fall time');
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, wave: { shape, ...w } };
}

/** Edge time used for "instant" edges: one millionth of a period (keeps the solver well defined). */
export const edgeTime = (w: Wave) => 1e-6 / w.frequency;

/** Source value at time t. */
export function waveValue(w: Wave, t: number): number {
  const T = 1 / w.frequency;
  const td = t - w.delay;
  switch (w.shape) {
    case 'sine':
      return w.offset + (td < 0 ? w.amplitude * Math.sin((w.phase * Math.PI) / 180) : w.amplitude * Math.sin(2 * Math.PI * w.frequency * td + (w.phase * Math.PI) / 180));
    case 'square': {
      const e = edgeTime(w);
      const hi = (w.duty / 100) * T;
      const lo = w.offset - w.amplitude;
      const up = w.offset + w.amplitude;
      if (td < 0) return lo;
      const p = td % T;
      if (p < e) return lo + ((up - lo) * p) / e;
      if (p < hi) return up;
      if (p < hi + e) return up + ((lo - up) * (p - hi)) / e;
      return lo;
    }
    case 'triangle': {
      const lo = w.offset - w.amplitude;
      const up = w.offset + w.amplitude;
      if (td < 0) return w.offset;
      const r = (w.duty / 100) * T;
      const p = (td + r / 2) % T;
      return p < r ? lo + ((up - lo) * p) / r : up - ((up - lo) * (p - r)) / (T - r);
    }
    case 'pulse': {
      if (td < 0) return w.low;
      const e = edgeTime(w);
      const rise = w.rise || e;
      const fall = w.fall || e;
      const width = (w.duty / 100) * T - rise;
      const p = td % T;
      if (p < rise) return w.low + ((w.high - w.low) * p) / rise;
      if (p < rise + width) return w.high;
      if (p < rise + width + fall) return w.high + ((w.low - w.high) * (p - rise - width)) / fall;
      return w.low;
    }
  }
}

/** Corner times in [0, stop] where the waveform's slope jumps (the solver steps exactly onto them). */
export function waveBreakpoints(w: Wave, stop: number, limit = 200000): number[] {
  if (w.shape === 'sine') return w.delay > 0 && w.delay < stop ? [w.delay] : [];
  const T = 1 / w.frequency;
  let corners: number[];
  if (w.shape === 'square') {
    const e = edgeTime(w);
    const hi = (w.duty / 100) * T;
    corners = [e, hi, hi + e, T];
  } else if (w.shape === 'triangle') {
    const r = (w.duty / 100) * T;
    corners = [r / 2, T - r / 2];
  } else {
    const e = edgeTime(w);
    const rise = w.rise || e;
    const fall = w.fall || e;
    const width = (w.duty / 100) * T - rise;
    corners = [rise, rise + width, rise + width + fall, T];
  }
  const out: number[] = [];
  if (w.delay > 0 && w.delay < stop) out.push(w.delay);
  for (let k = 0; w.delay + k * T < stop && out.length < limit; k++) {
    for (const c of corners) {
      const t = w.delay + k * T + c;
      if (t > 0 && t < stop) out.push(t);
    }
  }
  return out;
}

/** Short value text for the schematic, e.g. "SINE 1 V 1 kHz", "PULSE 0–5 V 1 kHz 50 %". */
export function waveSummary(shape: WaveShape, cfg: WaveConfig | undefined): string {
  const w = { ...WAVE_DEFAULTS[shape], ...(cfg ?? {}) };
  // Drop trailing zeros after a decimal point only ("2.500 V" → "2.5 V", "100 Hz" stays).
  const trim = (t: string) => t.replace(/^(-?\d+\.\d*?)0+(?= )/, '$1').replace(/\.(?= )/, '');
  const v = (x: number) => trim(formatSi(x, 'V', 3));
  const f = trim(formatSi(w.frequency, 'Hz', 3));
  const off = w.offset ? ` ${w.offset > 0 ? '+' : ''}${v(w.offset)}` : '';
  switch (shape) {
    case 'sine':
      return `SINE ${v(w.amplitude)}${off} ${f}`;
    case 'square':
      return `SQUARE ${v(w.amplitude)}${off} ${f}${w.duty !== 50 ? ` ${w.duty} %` : ''}`;
    case 'triangle':
      return `TRIANGLE ${v(w.amplitude)}${off} ${f}`;
    case 'pulse':
      return `PULSE ${v(w.low).replace(' V', '')}–${v(w.high)} ${f} ${w.duty} %`;
  }
}

// ───────────── Editing (Properties dialog, waveform viewer settings) ─────────────

const PREFIX: Record<string, number> = { f: 1e-15, p: 1e-12, n: 1e-9, u: 1e-6, µ: 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9 };

/**
 * Read a number typed with an optional SI prefix and unit: "1k", "1 kHz", "2.5", "10 ms", "50 %",
 * "1e-3". `unit` (e.g. "Hz", "s", "V", "%", "°") may be omitted by the user. Null = not a number.
 */
export function parseQuantity(text: string, unit: string): number | null {
  let s = text.trim().replace(/\s+/g, '').replace(',', '.');
  if (!s) return null;
  if (unit && s.toLowerCase().endsWith(unit.toLowerCase())) s = s.slice(0, -unit.length);
  if (/meg$/i.test(s)) s = s.slice(0, -3) + 'M';
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([fpnuµmkKMG]?)$/i.exec(s);
  if (!m) return null;
  // "m" is milli, "M" mega (case matters for those two only).
  const pre = m[2] ? (PREFIX[m[2]] ?? PREFIX[m[2].toLowerCase()]) : 1;
  if (pre === undefined) return null;
  const v = Number(m[1]) * pre;
  return Number.isFinite(v) ? v : null;
}

/** Text for an editable field: SI prefix for Hz / s / V, plain numbers for % and °. */
export function formatQuantity(v: number, unit: string): string {
  if (unit === '%' || unit === '°') return `${+v.toPrecision(6)}`;
  if (v === 0) return '0';
  const steps: [number, string][] = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'u'], [1e-9, 'n'], [1e-12, 'p']];
  const a = Math.abs(v);
  const st = steps.find(([sc]) => a >= sc * 0.9999999) ?? steps[steps.length - 1];
  return `${+(v / st[0]).toPrecision(6)}${st[1]}`;
}

/** The waveform settings to store: only the shape's fields that differ from the defaults (absent = default). */
export function storedWave(shape: WaveShape, w: WaveConfig): WaveConfig | undefined {
  const out: WaveConfig = {};
  for (const k of WAVE_FIELDS[shape]) if (w[k] !== undefined && w[k] !== WAVE_DEFAULTS[shape][k]) out[k] = w[k];
  return Object.keys(out).length ? out : undefined;
}
