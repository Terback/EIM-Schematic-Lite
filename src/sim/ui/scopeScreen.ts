// Zoolark's oscilloscope screen while a simulation runs (V2 Milestone 5). Pure.
//
// The official Oscilloscope screen artwork (Zoolark_Osc.svg, never edited) shows sample traces.
// While simulating, the editor covers its plot and readout areas and draws the simulated CH1 / CH2
// voltages instead, with automatic V/div and time/div (1-2-5 steps within the documented ranges:
// 50 mV–10 V / div, 5 µs–50 s / div), a rising-edge trigger on CH1 (only CH1 has a trigger) and
// Max / Min / Freq readouts. An idealized display: no sampling, bandwidth or noise. Editor only:
// exports never draw it.

import type { Rect } from '../../types';
import { text, unmirror } from '../../editor/renderer/instrumentRender';
import { measure, pointAt, probeTrace, type TranRun } from '../transient';
import type { SimResult } from '../analyze';

/** Channel colours: the EIM terminal colour standard (CH1 yellow, CH2 cyan). */
export const SCOPE_COLORS = { ch1: '#f2c94c', ch2: '#27c7d9' } as const;
export const SCOPE_VDIV = [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10];
export const SCOPE_TDIV_MIN = 5e-6;
export const SCOPE_TDIV_MAX = 50;
/** Divisions of the screen grid. */
export const SCOPE_HDIV = 6;
export const SCOPE_VDIVS = 4;

export interface ScopeChannel {
  /** Samples in the window (with `t`), or a constant (DC). */
  y: Float64Array | number;
  max: number;
  min: number;
  /** NaN when the signal does not repeat in the window. */
  frequency: number;
}

export interface ScopeView {
  /** Null = a DC operating point (flat lines). */
  t: Float64Array | null;
  t0: number;
  tdiv: number;
  vdiv: number;
  ch1?: ScopeChannel;
  ch2?: ScopeChannel;
}

/** Smallest 1-2-5 step ≥ x. */
export function niceUp(x: number): number {
  if (!(x > 0)) return 1;
  const e = Math.floor(Math.log10(x));
  for (const m of [1, 2, 5, 10]) if (m * 10 ** e >= x * (1 - 1e-9)) return m * 10 ** e;
  return 10 ** (e + 1);
}

function pickVdiv(peak: number): number {
  // 5 % headroom: a trace that exactly fills the screen would look clipped.
  for (const v of SCOPE_VDIV) if (peak <= (SCOPE_VDIVS / 2) * v * 0.95) return v;
  return SCOPE_VDIV[SCOPE_VDIV.length - 1];
}

const probe = (id: string, pin: string, ref: string) => ({ id: `scope-${pin}`, kind: 'voltage' as const, component: id, pin, ref: { component: id, pin: ref } });

/**
 * What Zoolark `id` shows: from the transient run, or flat lines at the DC operating point.
 * `period` = the generator's period when known (sets the time base to about three periods).
 */
export function scopeView(id: string, res: SimResult | null, run: TranRun | null, period?: number, until?: number): ScopeView | null {
  const z = res?.parts.get(id)?.inst?.zoolark;
  if (!z) return null;
  const tr = run?.tran;
  if (!run || !tr || tr.points < 2) {
    const chan = (v: number | undefined): ScopeChannel | undefined => (v === undefined ? undefined : { y: v, max: v, min: v, frequency: NaN });
    const ch1 = chan(z.ch1);
    const ch2 = chan(z.ch2);
    return { t: null, t0: 0, tdiv: 0, vdiv: pickVdiv(Math.max(Math.abs(z.ch1 ?? 0), Math.abs(z.ch2 ?? 0))), ch1, ch2 };
  }
  const y1 = z.ch1 !== undefined ? probeTrace(run, probe(id, 'ch1', 'gnd-ch1'))?.y : undefined;
  const y2 = z.ch2 !== undefined ? probeTrace(run, probe(id, 'ch2', 'gnd-ch2'))?.y : undefined;
  const t = tr.t.subarray(0, tr.points);
  const runEnd = t[t.length - 1];
  // Playback (`until`): the screen shows the run up to the playback time only. The time base is
  // chosen from the whole run, so a slow signal rolls across the screen as it is replayed and a
  // repetitive one stays triggered; nothing after `until` is drawn.
  const end = until === undefined ? runEnd : Math.min(runEnd, Math.max(t[1], until));
  let T = period && Number.isFinite(period) && period > 0 ? period : NaN;
  if (!Number.isFinite(T) && y1) T = 1 / measure(t, y1, runEnd / 2).frequency;
  const span = Number.isFinite(T) && T > 0 ? Math.min(3 * T, runEnd) : runEnd;
  const tdiv = Math.min(SCOPE_TDIV_MAX, Math.max(SCOPE_TDIV_MIN, niceUp(span / SCOPE_HDIV)));
  const width = tdiv * SCOPE_HDIV;
  let t0 = Math.max(0, end - width);
  // Trigger: CH1 rising through its mid level, in the period before the window (stable display).
  if (y1 && t0 > 0 && Number.isFinite(T)) {
    const m = measure(t, y1, Math.max(0, t0 - T), end);
    const mid = (m.max + m.min) / 2;
    const lo = pointAt(tr, Math.max(0, t0 - T));
    for (let k = pointAt(tr, t0); k > lo; k--) {
      if (y1[k - 1] < mid && y1[k] >= mid) {
        t0 = t[k - 1] + ((mid - y1[k - 1]) / (y1[k] - y1[k - 1])) * (t[k] - t[k - 1]);
        break;
      }
    }
  }
  const t1 = Math.min(end, t0 + width);
  const k0 = pointAt(tr, t0);
  const k1 = until === undefined ? Math.min(t.length - 1, pointAt(tr, t1) + 1) : Math.max(k0 + 1, pointAt(tr, t1));
  const ts = t.subarray(k0, k1 + 1);
  const chan = (y: Float64Array | undefined): ScopeChannel | undefined => {
    if (!y) return undefined;
    const m = measure(t, y, t0, t1);
    return { y: y.subarray(k0, k1 + 1), max: m.max, min: m.min, frequency: m.frequency };
  };
  const ch1 = chan(y1);
  const ch2 = chan(y2);
  const peak = Math.max(...[ch1, ch2].flatMap((c) => (c ? [Math.abs(c.max), Math.abs(c.min)] : [0])).filter(Number.isFinite));
  return { t: ts, t0, tdiv, vdiv: pickVdiv(peak), ch1, ch2 };
}

/** "500mV", "1V" (scope labels). */
export function voltsLabel(v: number): string {
  return v < 1 ? `${Math.round(v * 1000)}mV` : `${v}V`;
}

/** "200us", "5ms", "1s" (scope labels, ASCII u as on the artwork). */
export function timeLabel(s: number): string {
  if (s <= 0) return 'DC';
  const [d, u] = s >= 1 ? [1, 's'] : s >= 1e-3 ? [1e-3, 'ms'] : [1e-6, 'us'];
  return `${Number((s / d).toPrecision(3))}${u}`;
}

/** Readout values: "1.2V", "-0.45V", "5.0k" (frequency); '--' when there is none. */
export function readoutV(v: number): string {
  if (!Number.isFinite(v)) return '--';
  const a = Math.abs(v);
  const s = a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toFixed(3);
  return `${s.replace(/^-(0\.0+)$/, '$1')}V`;
}

export function readoutF(f: number): string {
  if (!Number.isFinite(f) || f <= 0) return '--';
  const [d, u] = f >= 1e6 ? [1e6, 'M'] : f >= 1e3 ? [1e3, 'k'] : [1, ''];
  return `${Number((f / d).toPrecision(3))}${u}`;
}

const f2 = (v: number) => String(Math.round(v * 100) / 100);
const SCREEN_BG = '#262626';
const GRID = '#9a9a9a';

/**
 * Screen markup over the official artwork, in the display's coordinates. Artwork pixels are read
 * from a 1000 px render of Zoolark_Osc.svg: screen 143…595 × 278…720, plot 157…580 × 317…667,
 * header boxes at y 286…308, readout rows at y 685 / 706.
 */
/**
 * The oscilloscope screen with no simulated data (no result, the run failed, Zoolark not part of
 * a simulated circuit): blank grid, dashes and the reason. The official artwork's illustrative
 * waveform is never shown as if it were measured.
 */
export function scopeNoData(d: Rect, reason: string, mirrored: boolean): string {
  const k = d.w / 452;
  const X = (px: number) => d.x + (px - 143) * k;
  const Y = (py: number) => d.y + (py - 278) * k;
  let s = '<g data-zoolark-scope="none">';
  s += `<rect x="${f2(X(150))}" y="${f2(Y(284))}" width="${f2(440 * k)}" height="${f2(434 * k)}" fill="${SCREEN_BG}"/>`;
  const box = (x0: number, x1: number) =>
    `<rect x="${f2(X(x0))}" y="${f2(Y(286))}" width="${f2((x1 - x0) * k)}" height="${f2(22 * k)}" fill="#9e9e9e"/>` + text(X((x0 + x1) / 2), Y(304), '--', 17 * k, '#ffffff', 'middle');
  s += box(158, 267) + box(471, 577);
  s += text(X(368), Y(480), 'NO DATA', 26 * k, '#f2f2f2', 'middle');
  s += text(X(368), Y(512), reason, 15 * k, '#bdbdbd', 'middle');
  const row = (color: string, y: number) =>
    text(X(159), Y(y), 'Max= --', 15 * k, color, 'start') + text(X(321), Y(y), 'Min= --', 15 * k, color, 'start') + text(X(474), Y(y), 'Freq= --', 15 * k, color, 'start');
  s += row(SCOPE_COLORS.ch1, 691) + row(SCOPE_COLORS.ch2, 712);
  s += '</g>';
  return unmirror(s, d.x + d.w / 2, mirrored);
}

export function scopeScreen(d: Rect, v: ScopeView, mirrored: boolean): string {
  const k = d.w / 452;
  const X = (px: number) => d.x + (px - 143) * k;
  const Y = (py: number) => d.y + (py - 278) * k;
  const px0 = 159;
  const px1 = 578;
  const py0 = 319;
  const py1 = 665;
  const pw = px1 - px0;
  const ph = py1 - py0;
  let s = `<g data-zoolark-scope="${v.t ? 'tran' : 'dc'}">`;
  s += `<rect x="${f2(X(px0))}" y="${f2(Y(py0))}" width="${f2(pw * k)}" height="${f2(ph * k)}" fill="${SCREEN_BG}"/>`;
  // Grid: dotted division lines, a solid centre line (0 V).
  let grid = '';
  for (let i = 1; i < SCOPE_HDIV; i++) grid += `M${f2(X(px0 + (pw * i) / SCOPE_HDIV))} ${f2(Y(py0))}V${f2(Y(py1))}`;
  for (let i = 1; i < SCOPE_VDIVS; i++) if (i !== SCOPE_VDIVS / 2) grid += `M${f2(X(px0))} ${f2(Y(py0 + (ph * i) / SCOPE_VDIVS))}H${f2(X(px1))}`;
  s += `<path d="${grid}" stroke="${GRID}" stroke-width="${f2(1.6 * k)}" stroke-dasharray="${f2(2 * k)} ${f2(3 * k)}" fill="none"/>`;
  const yc = py0 + ph / 2;
  s += `<path d="M${f2(X(px0))} ${f2(Y(yc))}H${f2(X(px1))}" stroke="#f2f2f2" stroke-width="${f2(2 * k)}" fill="none"/>`;
  const full = (SCOPE_VDIVS / 2) * v.vdiv;
  const yOf = (val: number) => Y(yc - (Math.max(-full * 1.04, Math.min(full * 1.04, val)) / full) * (ph / 2));
  const trace = (ch: ScopeChannel | undefined, color: string, name: string) => {
    if (!ch) return '';
    let d = '';
    if (typeof ch.y === 'number' || !v.t) {
      const val = typeof ch.y === 'number' ? ch.y : ch.y[0];
      d = `M${f2(X(px0))} ${f2(yOf(val))}H${f2(X(px1))}`;
    } else {
      // Min / max per pixel column keeps every peak of a dense run.
      const cols = Math.round(pw);
      const t = v.t;
      const y = ch.y;
      const width = v.tdiv * SCOPE_HDIV;
      let k0 = 0;
      while (k0 < t.length && t[k0] < v.t0) k0++;
      for (let c = 0; c < cols && k0 < t.length; c++) {
        const tEnd = v.t0 + (width * (c + 1)) / cols;
        let lo = Infinity;
        let hi = -Infinity;
        let first = NaN;
        let last = NaN;
        while (k0 < t.length && t[k0] <= tEnd) {
          const yy = y[k0++];
          if (!Number.isFinite(yy)) continue;
          if (Number.isNaN(first)) first = yy;
          last = yy;
          if (yy < lo) lo = yy;
          if (yy > hi) hi = yy;
        }
        if (Number.isNaN(first)) continue;
        const x = f2(X(px0 + c + 0.5));
        d += `${d ? 'L' : 'M'}${x} ${f2(yOf(first))}`;
        if (hi > lo) d += `L${x} ${f2(yOf(first <= last ? lo : hi))}L${x} ${f2(yOf(first <= last ? hi : lo))}`;
        if (last !== first) d += `L${x} ${f2(yOf(last))}`;
      }
    }
    return d ? `<path data-scope-trace="${name}" d="${d}" stroke="${color}" stroke-width="${f2(2.6 * k)}" stroke-linejoin="round" fill="none"/>` : '';
  };
  s += `<g>${trace(v.ch2, SCOPE_COLORS.ch2, 'ch2')}${trace(v.ch1, SCOPE_COLORS.ch1, 'ch1')}</g>`;
  // Header: V/div (left) and time/div (right) boxes.
  const box = (x0: number, x1: number, label: string) =>
    `<rect x="${f2(X(x0))}" y="${f2(Y(286))}" width="${f2((x1 - x0) * k)}" height="${f2(22 * k)}" fill="#9e9e9e"/>` +
    text(X((x0 + x1) / 2), Y(304), label, 17 * k, '#ffffff', 'middle');
  s += box(158, 267, voltsLabel(v.vdiv)) + box(471, 577, timeLabel(v.tdiv));
  // Readouts.
  s += `<rect x="${f2(X(150))}" y="${f2(Y(670))}" width="${f2(440 * k)}" height="${f2(48 * k)}" fill="${SCREEN_BG}"/>`;
  const row = (ch: ScopeChannel | undefined, color: string, y: number) => {
    const size = 15 * k;
    return (
      text(X(159), Y(y), `Max= ${ch ? readoutV(ch.max) : '--'}`, size, color, 'start') +
      text(X(321), Y(y), `Min= ${ch ? readoutV(ch.min) : '--'}`, size, color, 'start') +
      text(X(474), Y(y), `Freq= ${ch ? readoutF(ch.frequency) : '--'}`, size, color, 'start')
    );
  };
  s += row(v.ch1, SCOPE_COLORS.ch1, 691) + row(v.ch2, SCOPE_COLORS.ch2, 712);
  s += '</g>';
  return unmirror(s, d.x + d.w / 2, mirrored);
}
