// Transient simulation results (V2 Milestone 3). Pure: compile → solveTran → traces + snapshots.
//
// Waveforms and readings are runtime state only: never written to the document, history,
// autosave or exports (design §17 D8 / D17). The analysis settings (`doc.simSetup`) are document
// data and undoable.

import type { Probe, SchematicDoc, SimSetup } from '../types';
import type { GetSym } from '../editor/tools/docOps';
import type { DcSolution } from './engine/dc';
import { fmtTime, solveTran, type TranResult } from './engine/tran';
import { compileDc, type Compiled, type PartModel, type SimRuntime } from './models/compile';
import { LED_IF, LED_MAX, LED_MAX_REVERSE, SEG7_IF } from './models/catalog';
import { formatSi } from './models/values';
import { extractNetlist } from './netlist/extract';
import { terminalKey } from './netlist/identity';
import type { Diagnostic, Netlist } from './netlist/types';
import { finishDc, SHORT_CIRCUIT_A, warmStart, type SimResult } from './analyze';
import { deviceRatings, type RatingHit } from './deviceReadings';
import { instRatings, instReading } from './instrumentReadings';

/** Default duration without waveform sources. */
export const DEFAULT_STOP = 10e-3;
/** Periods of the slowest source shown by default. */
export const AUTO_PERIODS = 5;
/** Most points kept for one run (memory and responsiveness). */
export const MAX_POINTS = 200000;

export interface TranSettings {
  stop: number;
  maxStep: number;
  start: 'op' | 'zero';
  /** True when `stop` was chosen automatically. */
  autoStop: boolean;
  autoStep: boolean;
}

/** Shortest and longest period of the waveform sources in a compiled circuit (s). */
export function sourcePeriods(compiled: Compiled): { min: number; max: number; maxDelay: number } | null {
  let min = Infinity;
  let max = 0;
  let maxDelay = 0;
  for (const pm of compiled.parts.values()) {
    if (!pm.wave) continue;
    const T = 1 / pm.wave.frequency;
    min = Math.min(min, T);
    max = Math.max(max, T);
    maxDelay = Math.max(maxDelay, pm.wave.delay);
  }
  return max > 0 ? { min, max, maxDelay } : null;
}

/** Analysis settings from the document (absent values = automatic). */
export function tranSettings(setup: SimSetup | undefined, compiled: Compiled): TranSettings {
  const per = sourcePeriods(compiled);
  const autoStop = !(setup?.stop && setup.stop > 0);
  const stop = autoStop ? (per ? per.maxDelay + AUTO_PERIODS * per.max : DEFAULT_STOP) : setup!.stop!;
  const autoStep = !(setup?.maxStep && setup.maxStep > 0);
  let maxStep = autoStep ? stop / 1000 : Math.min(setup!.maxStep!, stop);
  if (autoStep && per) maxStep = Math.min(maxStep, per.min / 200);
  // A 555 has no DC steady state worth starting from: power it up from discharged capacitors.
  // Logic ICs too (V2.2.0): counters and flip-flops start at 0 at switch-on.
  const hasTimer = [...compiled.parts.values()].some((pm) => pm.timer || pm.logic);
  const start = setup?.start ?? (hasTimer ? 'zero' : 'op');
  return { stop, maxStep, start, autoStop, autoStep };
}

export interface TranRun {
  ok: boolean;
  nl: Netlist;
  compiled: Compiled;
  settings: TranSettings;
  /** Null when nothing was simulated (no active circuit) or the solve was cancelled. */
  tran: TranResult | null;
  diagnostics: Diagnostic[];
}

/** Diagnostics of a finished transient run (solver errors + ratings over the whole run). */
export function tranDiagnostics(compiled: Compiled, s: TranSettings, tran: TranResult | null): Diagnostic[] {
  const out: Diagnostic[] = compiled.diagnostics.filter((d) => d.code !== 'sim-wave-dc');
  if (!tran) return out;
  if (!tran.ok) {
    out.push({
      code: 'sim-tran-failed',
      severity: 'error',
      message: `The transient simulation stopped at t = ${fmtTime(tran.failedAt ?? 0)} of ${fmtTime(s.stop)}: ${tran.error}.${tran.points > 1 ? ' The waveforms up to that time are shown.' : ''}`,
      hint: /time points/.test(tran.error ?? '')
        ? 'Shorten the duration, or set a larger maximum time step in the waveform viewer.'
        : 'Check for very large or very small values, a switch shorting a capacitor, or an inductor whose current is interrupted abruptly.',
      at: {},
    });
  }
  if (tran.points < 1) return out;
  for (const pm of compiled.parts.values()) ratingsOverRun(compiled, pm, tran, out);
  return out;
}

/** Part current in DC-reading convention at point k (see PartReading.i). */
function partI(pm: PartModel, tran: TranResult, k: number): number | undefined {
  if (!pm.main) return undefined;
  // MEGO: the current its source delivers (both pin pairs together).
  if (pm.inst?.kind === 'mego') return pm.inst.el.src === undefined ? 0 : -tran.i[k * tran.elementCount + pm.inst.el.src];
  const list = pm.pinCurrent[pm.main[0]];
  if (!list) return undefined;
  const i = list.reduce((s, x) => s + x.sign * tran.i[k * tran.elementCount + x.el], 0);
  if (pm.source?.kind === 'V') return -i;
  if (pm.source?.kind === 'I') return pm.source.value;
  return i;
}

/** Device ratings over the run: the worst point of each kind of violation. */
function deviceRatingsOverRun(compiled: Compiled, pm: PartModel, tran: TranResult, out: Diagnostic[]) {
  const terms = pm.terms!;
  const worst = new Map<string, { hit: RatingHit; t: number }>();
  for (let k = 0; k < tran.points; k++) {
    const v = (t: string) => nodeVoltage(compiled, tran, pm.pinNet[terms[t]], k);
    const i = (t: string) => (pm.pinCurrent[terms[t]] ?? []).reduce((s, x) => s + x.sign * tran.i[k * tran.elementCount + x.el], 0);
    for (const hit of deviceRatings(pm, v, i)) {
      const w = worst.get(hit.key);
      if (!w || hit.excess > w.hit.excess) worst.set(hit.key, { hit, t: tran.t[k] });
    }
  }
  for (const { hit, t } of worst.values()) {
    out.push({ code: 'sim-rating', severity: 'warning', message: hit.message(` (at t = ${fmtTime(t)})`), hint: hit.hint, at: { components: [pm.component] } });
  }
}

/** Instrument warnings over the run: the worst point of each kind. */
function instRatingsOverRun(compiled: Compiled, pm: PartModel, tran: TranResult, out: Diagnostic[]) {
  const worst = new Map<string, { hit: RatingHit; t: number }>();
  for (let k = 0; k < tran.points; k++) {
    const r = instReading(pm, (n) => nodeVoltage(compiled, tran, n, k), (el) => tran.i[k * tran.elementCount + el]);
    if (!r) return;
    for (const hit of instRatings(pm, r)) {
      const w = worst.get(hit.key);
      if (!w || hit.excess > w.hit.excess) worst.set(hit.key, { hit, t: tran.t[k] });
    }
  }
  for (const { hit, t } of worst.values()) {
    out.push({ code: 'sim-rating', severity: 'warning', message: hit.message(` (at t = ${fmtTime(t)})`), hint: hit.hint, at: { components: [pm.component] } });
  }
}

function ratingsOverRun(compiled: Compiled, pm: PartModel, tran: TranResult, out: Diagnostic[]) {
  if (pm.inst) {
    instRatingsOverRun(compiled, pm, tran, out);
    if (pm.inst.kind !== 'mego') return;
  }
  if (pm.terms) {
    deviceRatingsOverRun(compiled, pm, tran, out);
    return;
  }
  const isV = pm.source?.kind === 'V';
  if (!isV && !pm.led) return;
  let maxI = 0;
  let maxIAt = 0;
  for (let k = 0; k < tran.points; k++) {
    const i = partI(pm, tran, k);
    if (i === undefined) return;
    const a = isV ? Math.abs(i) : i;
    if (a > maxI) {
      maxI = a;
      maxIAt = tran.t[k];
    }
  }
  if (isV && maxI > SHORT_CIRCUIT_A) {
    out.push({
      code: 'sim-short-circuit',
      severity: 'error',
      message: `${pm.name} is short-circuited: it delivers up to ${formatSi(maxI, 'A')} (at t = ${fmtTime(maxIAt)}).`,
      hint: 'A closed switch, an inductor, a discharged capacitor or a very small resistance connects its terminals almost directly. Add a resistor in series.',
      at: { components: [pm.component] },
    });
  }
  if (pm.led && maxI > LED_MAX) {
    out.push({
      code: 'sim-led-overcurrent',
      severity: 'warning',
      message: `${pm.name} carries up to ${formatSi(maxI, 'A', 3)} (at t = ${fmtTime(maxIAt)}), more than a typical LED's 30 mA maximum: a real LED would be damaged.`,
      hint: 'Add a series resistor, or increase it: R = (supply − LED voltage) / 20 mA.',
      at: { components: [pm.component] },
    });
  }
  if (pm.led) {
    // Reverse voltage across the LED (main[0] = anode).
    const [a, b] = pm.main!;
    const na = pm.pinNet[a];
    const nb = pm.pinNet[b];
    let worst = 0;
    for (let k = 0; k < tran.points; k++) worst = Math.max(worst, -(nodeVoltage(compiled, tran, na, k) - nodeVoltage(compiled, tran, nb, k)));
    if (worst > LED_MAX_REVERSE) {
      out.push({
        code: 'sim-led-reverse',
        severity: 'warning',
        message: `${pm.name} has up to ${formatSi(worst, 'V', 3)} in reverse, more than a typical LED's 5 V limit.`,
        hint: 'Check the LED direction: current flows from the anode (A) to the cathode (K).',
        at: { components: [pm.component] },
      });
    }
  }
}

function nodeVoltage(compiled: Compiled, tran: TranResult, net: number, k: number): number {
  const node = compiled.nodeOfNet[net];
  if (node === -1) return 0;
  if (node < 0) return NaN;
  return tran.v[k * tran.nodeCount + node];
}

/** Assemble a run from a compiled circuit and its transient result (null = not solved). */
export function finishTran(nl: Netlist, compiled: Compiled, settings: TranSettings, tran: TranResult | null): TranRun {
  const diagnostics = tranDiagnostics(compiled, settings, tran);
  const ok = !!tran && tran.ok && !diagnostics.some((d) => d.severity === 'error' && d.code === 'sim-tran-failed');
  return { ok, nl, compiled, settings, tran, diagnostics };
}

/** Run the whole transient simulation synchronously (tests, and the in-process fallback). */
export function simulateTran(doc: SchematicDoc, getSym: GetSym, rt: SimRuntime = {}, opts: { nl?: Netlist } = {}): TranRun {
  const nl = opts.nl ?? extractNetlist(doc, getSym);
  const compiled = compileDc(doc, getSym, nl, { ...rt, analysis: 'tran' });
  const settings = tranSettings(doc.simSetup, compiled);
  const tran = compiled.active ? solveTran(compiled.circuit, { ...settings, maxPoints: MAX_POINTS, x0: warmStart(compiled) }) : null;
  return finishTran(nl, compiled, settings, tran);
}

/** Index of the last point with t ≤ time (0 if none). */
export function pointAt(tran: TranResult, time: number): number {
  let lo = 0;
  let hi = tran.points - 1;
  if (hi < 0) return 0;
  if (time >= tran.t[hi]) return hi;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (tran.t[mid] <= time) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * The simulation state at point k as a DC-style result, so the overlays, probe tags and the
 * results panel show values at the viewer's cursor (or the end time).
 */
export function snapshotAt(run: TranRun, k: number): SimResult {
  const tr = run.tran;
  if (!tr || tr.points === 0) return { ...finishDc(run.nl, run.compiled, null), diagnostics: run.diagnostics };
  const kk = Math.max(0, Math.min(tr.points - 1, k));
  const sol: DcSolution = {
    ok: true,
    v: tr.v.subarray(kk * tr.nodeCount, (kk + 1) * tr.nodeCount),
    i: tr.i.subarray(kk * tr.elementCount, (kk + 1) * tr.elementCount),
    iterations: tr.stats.newton,
    strategy: 'newton',
  };
  const res = finishDc(run.nl, run.compiled, sol);
  // Rating diagnostics of one instant are replaced by those of the whole run.
  return { ...res, diagnostics: run.diagnostics };
}

/**
 * Simulation Playback (V2): the state at time t of a finished run, with every LED's brightness
 * averaged over the simulated window [t − window, t] (time-weighted, trapezoidal over the computed
 * points), so a fast on / off pattern shows its visible average instead of an aliased flicker.
 * All other values are the computed values at the last point with time ≤ t (never interpolated).
 */
export function playbackSnapshot(run: TranRun, t: number, window: number): SimResult {
  const tr = run.tran;
  if (!tr || tr.points === 0) return snapshotAt(run, 0);
  const k = pointAt(tr, t);
  const res = snapshotAt(run, k);
  const j0 = window > 0 ? pointAt(tr, t - window) : k;
  if (k - j0 < 1) return res;
  const ec = tr.elementCount;
  for (const pm of run.compiled.parts.values()) {
    if (!pm.led || !pm.main) continue;
    const r = res.parts.get(pm.component);
    if (!r || r.state !== 'ok' || r.brightness === undefined) continue;
    const terms = pm.pinCurrent[pm.main[0]] ?? [];
    const cur = (j: number) => terms.reduce((s, x) => s + x.sign * tr.i[j * ec + x.el], 0);
    let area = 0;
    let prev = cur(j0);
    for (let j = j0 + 1; j <= k; j++) {
      const c = cur(j);
      area += 0.5 * (prev + c) * (tr.t[j] - tr.t[j - 1]);
      prev = c;
    }
    const span = tr.t[k] - tr.t[j0];
    if (span > 0) r.brightness = Math.max(0, Math.min(1, area / span / LED_IF));
  }
  // Seven-segment displays (V2.2.0): each segment averaged the same way.
  for (const pm of run.compiled.parts.values()) {
    const r = res.parts.get(pm.component);
    if (!pm.segments || !r?.segments || r.state !== 'ok') continue;
    const span = tr.t[k] - tr.t[j0];
    if (!(span > 0)) continue;
    for (const [sg, el] of Object.entries(pm.segments)) {
      let area = 0;
      for (let j = j0 + 1; j <= k; j++) area += 0.5 * (tr.i[(j - 1) * ec + el] + tr.i[j * ec + el]) * (tr.t[j] - tr.t[j - 1]);
      r.segments[sg] = Math.max(0, Math.min(1, area / span / SEG7_IF));
    }
  }
  return res;
}

// ───────────── Traces ─────────────

export interface Trace {
  /** Probe id. */
  id: string;
  kind: 'voltage' | 'current';
  unit: 'V' | 'A';
  /** One value per time point; NaN where there is no value. */
  y: Float64Array;
}

/** Waveform of a probe, or null when it measures nothing simulated. */
export function probeTrace(run: TranRun, p: Probe): Trace | null {
  const tr = run.tran;
  if (!tr) return null;
  const { nl, compiled } = run;
  if (p.kind === 'voltage') {
    if (!p.pin) return null;
    const net = nl.netOfTerminal.get(terminalKey({ component: p.component, pin: p.pin }));
    if (net === undefined || compiled.nodeOfNet[net] < -1) return null;
    let ref: number | undefined;
    if (p.ref) {
      ref = nl.netOfTerminal.get(terminalKey(p.ref));
      if (ref === undefined || compiled.nodeOfNet[ref] < -1) return null;
    }
    const y = new Float64Array(tr.points);
    for (let k = 0; k < tr.points; k++) y[k] = nodeVoltage(compiled, tr, net, k) - (ref === undefined ? 0 : nodeVoltage(compiled, tr, ref, k));
    return { id: p.id, kind: 'voltage', unit: 'V', y };
  }
  const pm = compiled.parts.get(p.component);
  if (!pm?.main) return null;
  const y = new Float64Array(tr.points);
  for (let k = 0; k < tr.points; k++) y[k] = partI(pm, tr, k) ?? NaN;
  return { id: p.id, kind: 'current', unit: 'A', y };
}

// ───────────── Measurements ─────────────

export interface Measure {
  min: number;
  max: number;
  pp: number;
  /** Time-weighted average over the window. */
  avg: number;
  /** Root mean square over the window. */
  rms: number;
  /**
   * From rising mid-level crossings (10 % hysteresis); NaN with fewer than two crossings or when
   * they are not evenly spaced (within 20 %), i.e. the signal is not periodic in the window.
   */
  frequency: number;
}

/**
 * True when y(t + T) ≈ y(t) over the window (RMS difference ≤ 5 % of peak-peak): the signal really
 * repeats with period T (two crossings alone cannot tell a ringing step from a period).
 */
function repeats(t: Float64Array, y: Float64Array, first: number, last: number, T: number, pp: number): boolean {
  let j = first;
  let sum = 0;
  let n = 0;
  for (let k = first; k <= last && t[k] + T <= t[last]; k++) {
    const at = t[k] + T;
    while (j < last && t[j + 1] < at) j++;
    const y2 = t[j + 1] === t[j] ? y[j + 1] : y[j] + ((y[j + 1] - y[j]) * (at - t[j])) / (t[j + 1] - t[j]);
    const d = y2 - y[k];
    if (Number.isFinite(d)) {
      sum += d * d;
      n++;
    }
  }
  return n > 0 && Math.sqrt(sum / n) <= 0.05 * pp;
}

/** Measurements of y over the time window [t0, t1]. */
export function measure(t: Float64Array, y: Float64Array, t0 = -Infinity, t1 = Infinity): Measure {
  let min = Infinity;
  let max = -Infinity;
  let area = 0;
  let sq = 0;
  let span = 0;
  let first = -1;
  let last = -1;
  for (let k = 0; k < t.length; k++) {
    if (t[k] < t0 || t[k] > t1 || !Number.isFinite(y[k])) continue;
    if (first < 0) first = k;
    last = k;
    if (y[k] < min) min = y[k];
    if (y[k] > max) max = y[k];
    if (k > first) {
      const dt = t[k] - t[k - 1];
      area += ((y[k] + y[k - 1]) / 2) * dt;
      sq += ((y[k] * y[k] + y[k - 1] * y[k - 1]) / 2) * dt;
      span += dt;
    }
  }
  if (first < 0) return { min: NaN, max: NaN, pp: NaN, avg: NaN, rms: NaN, frequency: NaN };
  const avg = span > 0 ? area / span : y[first];
  const rms = span > 0 ? Math.sqrt(sq / span) : Math.abs(y[first]);
  // Rising crossings of the mid level, armed again only after falling below mid − 10 % of pp.
  const pp = max - min;
  let frequency = NaN;
  if (pp > 1e-12 * Math.max(1, Math.abs(max))) {
    const mid = (max + min) / 2;
    const hyst = pp * 0.1;
    let armed = false;
    const cross: number[] = [];
    for (let k = first; k <= last; k++) {
      if (y[k] < mid - hyst) armed = true;
      if (armed && k > first && y[k - 1] < mid && y[k] >= mid) {
        cross.push(t[k - 1] + ((mid - y[k - 1]) / (y[k] - y[k - 1])) * (t[k] - t[k - 1]));
        armed = false;
      }
    }
    // Only a periodic signal has a frequency: crossings at irregular intervals (a decaying ringing,
    // a step response) give none rather than a misleading number.
    const gaps = cross.slice(1).map((c, i) => c - cross[i]);
    const mean = gaps.reduce((a, b) => a + b, 0) / (gaps.length || 1);
    if (gaps.length && gaps.every((g) => Math.abs(g - mean) <= 0.2 * mean) && repeats(t, y, first, last, mean, pp)) frequency = 1 / mean;
  }
  return { min, max, pp, avg, rms, frequency };
}
