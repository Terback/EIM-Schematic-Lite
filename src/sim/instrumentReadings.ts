// What the EIM instruments show and the educational warnings they raise (V2 Milestone 5). Pure.
// Shared by DC results, transient snapshots (values at cursor A or the end) and the worst case
// over a transient run. Readings are runtime state only: never stored.

import type { MeasurementMode } from '../types';
import { vegoReadingLabel } from '../editor/instruments';
import type { PartModel } from './models/compile';
import { R_ON } from './models/compile';
import { formatSi } from './models/values';
import type { RatingHit } from './deviceReadings';
import { MEGO_RATED_W, VEGO_MAX_A, VEGO_MAX_MA, VEGO_MAX_OHM, VEGO_MAX_V, VEGO_TEST_V, ZOOLARK_SCOPE_MAX, ZOOLARK_SUPPLIES } from './models/instruments';

/** A MEGO Dual output current above this is reported as practically a short circuit (as SHORT_CIRCUIT_A). */
const DUAL_SHORT_A = 10;

export interface InstReading {
  /** MEGO: on, output voltage, delivered current and power. */
  mego?: { on: boolean; v: number; i: number; p: number };
  /** MEGO Dual: each channel's output voltage to COM, delivered current (out of its terminal) and power. */
  megoDual?: { pos: DualChannel; neg: DualChannel };
  /**
   * VEGO: the value in the mode's display unit (V, mA, A or Ω), 'OL' beyond the range, or null for
   * no reading (idle dashes: °C, an ohmmeter on a powered circuit). `raw` = the measured value in
   * SI units (V, A, Ω) even when OL.
   */
  vego?: { mode: MeasurementMode; value: number | 'OL' | null; raw: number };
  /** Zoolark: oscilloscope channel voltages (to its ground) and the supply currents (A, delivered). */
  zoolark?: { ch1?: number; ch2?: number; supply: Record<string, number>; wav?: number };
}

export interface DualChannel { on: boolean; v: number; i: number; p: number }

/** Node voltage of a net and current of an element (in the circuit the model was compiled for). */
export type NetV = (net: number) => number;
export type ElI = (el: number) => number;

/** The instrument reading of `pm` at one operating point (null for other parts). */
export function instReading(pm: PartModel, nv: NetV, ei: ElI): InstReading | null {
  const m = pm.inst;
  if (!m) return null;
  const v = (t: string) => {
    const x = nv(pm.pinNet[m.pins[t]]);
    return Number.isFinite(x) ? x : 0;
  };
  const el = (k: string) => (m.el[k] === undefined ? 0 : ei(m.el[k]));
  if (m.kind === 'mego') {
    const on = !!m.on;
    const vo = v('p') - v('n');
    // Solver residue (≲ pA) is not a load current: show 0.
    const raw = on ? -el('src') : 0;
    const i = Math.abs(raw) < 1e-9 ? 0 : raw;
    return { mego: { on, v: vo, i, p: vo * i } };
  }
  if (m.kind === 'mego-dual') {
    const ch = (t: 'p' | 'n', k: 'pos' | 'neg'): DualChannel => {
      const on = !!m.dual?.[k].on;
      const vo = v(t) - v('g');
      const raw = on ? -el(k) : 0;
      // Current out of the terminal: positive when the channel sources (+VCC) or sinks (−VCC) load current.
      const i = Math.abs(raw) < 1e-9 ? 0 : raw;
      return { on, v: vo, i, p: vo * i };
    };
    return { megoDual: { pos: ch('p', 'pos'), neg: ch('n', 'neg') } };
  }
  if (m.kind === 'vego') {
    const mode = m.mode!;
    if (mode === '°C') return { vego: { mode, value: null, raw: NaN } };
    if (mode === 'V') {
      const raw = v(m.jack!) - v('com');
      return { vego: { mode, value: Math.abs(raw) > VEGO_MAX_V ? 'OL' : raw, raw } };
    }
    if (mode === 'mA' || mode === 'A') {
      const raw = el('meter');
      const max = mode === 'mA' ? VEGO_MAX_MA : VEGO_MAX_A;
      return { vego: { mode, value: Math.abs(raw) > max ? 'OL' : mode === 'mA' ? raw * 1e3 : raw, raw } };
    }
    // Ω: test voltage / current delivered into the unknown (minus the meter's own lead path).
    if (m.powered) return { vego: { mode, value: null, raw: NaN } };
    if (m.el.meter === undefined) return { vego: { mode, value: 'OL', raw: Infinity } };
    const iOut = -el('meter');
    if (!(iOut > VEGO_TEST_V / VEGO_MAX_OHM)) return { vego: { mode, value: 'OL', raw: Infinity } };
    const r = Math.max(0, VEGO_TEST_V / iOut - R_ON);
    return { vego: { mode, value: r < 1e-6 ? 0 : r, raw: r } };
  }
  const supply: Record<string, number> = {};
  for (const s of ZOOLARK_SUPPLIES) if (m.el[s.term] !== undefined) supply[s.term] = -el(s.term);
  const out: NonNullable<InstReading['zoolark']> = { supply };
  if (m.ch?.includes('ch1')) out.ch1 = v('ch1') - v('g1');
  if (m.ch?.includes('ch2')) out.ch2 = v('ch2') - v('g2');
  if (m.el.wav !== undefined) out.wav = v('wav') - v('gnd');
  return { zoolark: out };
}

/** Educational warnings of an instrument at one operating point. */
export function instRatings(pm: PartModel, r: InstReading): RatingHit[] {
  const hits: RatingHit[] = [];
  const n = pm.name;
  if (r.mego && r.mego.p > MEGO_RATED_W) {
    hits.push({
      key: 'mego-power',
      excess: r.mego.p / MEGO_RATED_W,
      message: (w) => `${n} delivers ${formatSi(r.mego!.p, 'W', 3)}${w}, more than its rated ${MEGO_RATED_W} W (${formatSi(r.mego!.i, 'A', 3)} at ${formatSi(r.mego!.v, 'V', 3)}).`,
      hint: 'Increase the load resistance or lower the voltage. A real MEGO would switch off (overload protection).',
    });
  }
  if (r.megoDual) {
    for (const [k, name] of [['pos', 'positive'], ['neg', 'negative']] as const) {
      const c = r.megoDual[k];
      if (!c.on || Math.abs(c.i) <= DUAL_SHORT_A) continue;
      hits.push({
        key: `mego-dual-${k}`,
        excess: Math.abs(c.i) / DUAL_SHORT_A,
        message: (w) => `${n}'s ${name} output delivers ${formatSi(Math.abs(c.i), 'A', 3)}${w}: practically a short circuit.`,
        hint: 'Check the wiring between that output and COM. (The model is ideal: MEGO Dual has no documented current limit.)',
      });
    }
  }
  const g = r.vego;
  if (g && g.value === 'OL' && Number.isFinite(g.raw)) {
    if (g.mode === 'mA' || g.mode === 'A') {
      const max = g.mode === 'mA' ? VEGO_MAX_MA : VEGO_MAX_A;
      hits.push({
        key: `vego-${g.mode}`,
        excess: Math.abs(g.raw) / max,
        message: (w) => `${n} (${g.mode} mode) carries ${formatSi(Math.abs(g.raw), 'A', 3)}${w}: above its ${g.mode === 'mA' ? '500 mA fused mA input' : '10 A input'}. A real meter's fuse would blow.`,
        hint: 'An ammeter goes IN SERIES with the part it measures. Connected across a source or a part, it is almost a short circuit. Use V mode to measure a voltage.',
      });
    } else if (g.mode === 'V') {
      hits.push({ key: 'vego-V', excess: Math.abs(g.raw) / VEGO_MAX_V, message: (w) => `${n} measures ${formatSi(g.raw, 'V', 3)}${w}: above its 600 V range (OL).`, hint: 'Do not measure voltages above the meter’s rating.' });
    }
  }
  const z = r.zoolark;
  if (z) {
    for (const ch of ['ch1', 'ch2'] as const) {
      const x = z[ch];
      if (x === undefined || Math.abs(x) <= ZOOLARK_SCOPE_MAX) continue;
      hits.push({
        key: `zoolark-${ch}`,
        excess: Math.abs(x) / ZOOLARK_SCOPE_MAX,
        message: (w) => `${n} ${ch.toUpperCase()} sees ${formatSi(x, 'V', 3)}${w}: beyond its 30 V pk-pk input range; the trace is clipped and a real Zoolark may be damaged.`,
        hint: 'Measure only signals within ±15 V (use a voltage divider for larger ones).',
      });
    }
    for (const s of ZOOLARK_SUPPLIES) {
      const i = z.supply[s.term];
      if (i === undefined || s.imax === null || Math.abs(i) <= s.imax) continue;
      const lim = s.imax;
      hits.push({
        key: `zoolark-${s.term}`,
        excess: Math.abs(i) / lim,
        message: (w) => `${n}'s ${s.name} output delivers ${formatSi(Math.abs(i), 'A', 3)}${w}, more than its ${formatSi(lim, 'A')} limit.`,
        hint: 'The fixed outputs are for small loads (sensors, logic). Use MEGO for more current.',
      });
    }
  }
  return hits;
}

/** VEGO's display as text ("6.900 kΩ", "OL", "----" without a reading). */
export function vegoText(v: InstReading['vego']): string {
  if (!v || v.value === null) return '----';
  if (v.value === 'OL') return 'OL';
  return vegoReadingLabel(readingText(v.value), v.mode);
}

/** What an instrument shows, as text (examples, tests): MEGO voltage and current, VEGO's display. */
export function instText(r: InstReading | undefined): string {
  if (r?.megoDual) return [r.megoDual.pos, r.megoDual.neg].map((c) => (c.on ? formatSi(c.v, 'V') : 'off')).join(' / ');
  if (r?.mego) return r.mego.on ? `${formatSi(r.mego.v, 'V')} ${formatSi(r.mego.i, 'A')}` : 'off';
  if (r?.vego) return vegoText(r.vego);
  if (r?.zoolark) return [r.zoolark.ch1, r.zoolark.ch2].map((v) => (v === undefined ? '--' : formatSi(v, 'V'))).join(' / ');
  return '';
}

/**
 * What the simulation panel shows for an instrument (and the results export repeats): MEGO
 * "9.00 V · 3.00 mA · 27.0 mW" (Off when switched off), VEGO's display, Zoolark's CH1 / CH2.
 */
export function instPanelText(r: InstReading | undefined, off = false): string {
  if (r?.megoDual) return (['pos', 'neg'] as const).map((k) => { const c = r.megoDual![k]; return `${k === 'pos' ? '+' : '−'}: ${c.on ? `${formatSi(c.v, 'V', 3)} · ${formatSi(Math.abs(c.i), 'A', 3)}` : 'Off'}`; }).join('  ');
  if (r?.mego) return off || !r.mego.on ? 'Off' : `${formatSi(r.mego.v, 'V', 3)} · ${formatSi(r.mego.i, 'A', 3)} · ${formatSi(r.mego.p, 'W', 3)}`;
  return instText(r);
}

/**
 * Plain decimal text of a reading for VEGO's display (no exponent), in the mode's display unit,
 * with four significant digits like the meter's LCD ("9" → "9.000", "0.0025" → "0.002500"). The LCD
 * fits it to its four cells (`vegoReading`): Ω drops trailing zeros and picks k / M.
 */
export function readingText(v: number): string {
  if (!Number.isFinite(v)) return '';
  if (Math.abs(v) < 1e-9) return '0.000';
  const decimals = Math.min(12, Math.max(0, 3 - Math.floor(Math.log10(Math.abs(v)))));
  const t = v.toFixed(decimals);
  return /^-0(\.0*)?$/.test(t) ? t.slice(1) : t;
}
