// Transient analysis (V2 Milestone 3). Pure, DOM-free, worker-safe.
//
// Integration: trapezoidal rule (2nd order) with backward-Euler steps at t = 0 and right after
// every breakpoint (waveform corners), where the solution's derivative jumps; this prevents the
// trapezoidal "ringing" that follows discontinuities.
//
// Time step: chosen automatically from the local truncation error (LTE) of every capacitor
// voltage and inductor current, estimated with third divided differences (as SPICE does), and
// never larger than `maxStep`. A step whose LTE exceeds the tolerance is rejected and redone
// smaller; a step whose Newton iteration fails is redone 8× smaller. If the step would have to
// drop below `minStep`, the analysis stops and reports where and why (the points up to there are
// kept). Every waveform corner is stepped onto exactly.
//
// Initial state: the DC operating point at t = 0 (capacitors open, inductors shorted), or
// 'zero' (every capacitor discharged, every inductor current zero). V2.2.0: in the 'zero' start a
// capacitor whose two nodes are joined through ideal voltage sources alone (a supply decoupling
// capacitor straight across MEGO) cannot be held at 0 V: an ideal source would deliver an infinite
// current. It starts charged to the voltage the sources give it, every other capacitor discharged.
//
// 555 timers (Milestone 4): the latch state is held fixed during each Newton solve. After a
// step, if a comparator changed the state, the crossing time is found by linear interpolation
// and the step is retaken to end just after it (within `eventTol`); the state then flips and
// integration restarts with backward Euler, as after a waveform corner.
//
// Logic ICs (V2.2.0, logic.ts) use the same events: every input threshold crossing is located
// the same way. After a flip the circuit is re-solved at the same instant with every capacitor
// voltage and inductor current held, and the logic advanced again until it settles, so a
// zero-delay cascade (a flip-flop clocking the next one) completes at that instant. This settle
// runs only in circuits with a logic IC (555-only circuits step exactly as before).

import { elementCurrents, newton, nextLogic, solveDc, timerIndices, type DcCircuit, type ElC, type ElL, type ElT } from './dc';
import { timerSignals } from './devices';
import { logicSignals, type ElG } from './logic';
import { waveBreakpoints } from '../models/waves';

/**
 * Capacitors whose two nodes are joined through ideal voltage sources alone (union of the
 * sources' terminals, ground = −1): at a 'zero' start they take the sources' voltage.
 */
export function sourceLoopCaps(c: DcCircuit): Set<number> {
  const parent = new Map<number, number>();
  const find = (a: number): number => {
    let r = a;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    return r;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  for (const e of c.elements) if (e.kind === 'V') union(e.p, e.n);
  const out = new Set<number>();
  c.elements.forEach((e, j) => {
    if (e.kind === 'C' && e.a !== e.b && find(e.a) === find(e.b)) out.add(j);
  });
  return out;
}

export interface TranOptions {
  /** Stop time (s). */
  stop: number;
  /** Largest step (s). */
  maxStep: number;
  start: 'op' | 'zero';
  /** DC warm start (node voltages). */
  x0?: ArrayLike<number>;
  /** Relative LTE tolerance (default 1e-4). */
  reltol?: number;
  /** At most this many accepted points (default 200 000). */
  maxPoints?: number;
  /** Called now and then with the fraction done (0–1). */
  onProgress?: (fraction: number) => void;
}

export interface TranResult {
  /** True when the analysis reached `stop`. */
  ok: boolean;
  /** Time points (s), increasing. */
  t: Float64Array;
  /** Node voltages: point k, node m at v[k · nodeCount + m]. */
  v: Float64Array;
  /** Element currents (see dc.ts for directions): point k, element j at i[k · elementCount + j]. */
  i: Float64Array;
  nodeCount: number;
  elementCount: number;
  points: number;
  /** Plain-language reason when !ok. */
  error?: string;
  /** Time at which it stopped (when !ok). */
  failedAt?: number;
  stats: { accepted: number; rejected: number; newton: number; minStepUsed: number };
}

const GBIG = 1e9; // a discharged capacitor at t = 0 ('zero' start): a 0 V source as 1 nΩ
const GOPEN = 1e-12; // an inductor with zero current at t = 0 ('zero' start): open

/** Waveform corners of the circuit's sources in (0, stop), sorted, without near-duplicates. */
export function circuitBreakpoints(c: DcCircuit, stop: number): number[] {
  const all: number[] = [];
  for (const e of c.elements) if (e.kind === 'V' && e.wave) all.push(...waveBreakpoints(e.wave, stop));
  all.sort((a, b) => a - b);
  const out: number[] = [];
  const eps = stop * 1e-14;
  for (const t of all) if (!out.length || t - out[out.length - 1] > eps) out.push(t);
  return out;
}

export function solveTran(c: DcCircuit, o: TranOptions): TranResult {
  const nn = c.nodeCount;
  const ne = c.elements.length;
  const nv = c.elements.filter((e) => e.kind === 'V').length;
  const n = nn + nv;
  const stop = o.stop;
  const hmax = Math.min(o.maxStep, stop);
  const hmin = Math.max(stop * 1e-15, hmax * 1e-9);
  const reltol = o.reltol ?? 1e-4;
  const maxPoints = o.maxPoints ?? 200000;
  const reactive = c.elements.map((e, j) => ({ e, j })).filter((x): x is { e: ElC | ElL; j: number } => x.e.kind === 'C' || x.e.kind === 'L');

  // Output buffers (grown by doubling).
  let cap = Math.min(maxPoints, Math.ceil(stop / hmax) + 64);
  let T = new Float64Array(cap);
  let Vb = new Float64Array(cap * nn);
  let Ib = new Float64Array(cap * ne);
  let points = 0;
  const stats = { accepted: 0, rejected: 0, newton: 0, minStepUsed: Infinity };
  const nodeV = (x: Float64Array, k: number) => (k < 0 ? 0 : x[k]);
  const record = (t: number, x: Float64Array, cur: Float64Array) => {
    if (points === cap) {
      cap = Math.min(maxPoints, cap * 2);
      const t2 = new Float64Array(cap);
      t2.set(T);
      T = t2;
      const v2 = new Float64Array(cap * nn);
      v2.set(Vb);
      Vb = v2;
      const i2 = new Float64Array(cap * ne);
      i2.set(Ib);
      Ib = i2;
    }
    T[points] = t;
    for (let m = 0; m < nn; m++) Vb[points * nn + m] = x[m];
    Ib.set(cur, points * ne);
    points++;
  };
  const result = (ok: boolean, error?: string, failedAt?: number): TranResult => ({
    ok,
    t: T.slice(0, points),
    v: Vb.slice(0, points * nn),
    i: Ib.slice(0, points * ne),
    nodeCount: nn,
    elementCount: ne,
    points,
    ...(error ? { error, failedAt } : {}),
    stats: { ...stats, minStepUsed: Number.isFinite(stats.minStepUsed) ? stats.minStepUsed : 0 },
  });

  const timers = timerIndices(c);
  let logic: Int32Array = new Int32Array(ne);
  const hasLogic = c.elements.some((e) => e.kind === 'G');
  const eventTol = Math.max(stop * 1e-7, hmin * 4);
  /** Element currents at x with companion values (state currents for C / L). */
  const currents = (x: Float64Array, comp: Map<number, [number, number]> | null): Float64Array => elementCurrents(c, x, logic, comp);

  // State of every reactive element: capacitor (v, i) / inductor (i, v), plus LTE history.
  const sv = new Float64Array(ne); // C: voltage; L: voltage
  const si = new Float64Array(ne); // C: current; L: current
  const peak = new Float64Array(ne); // running max |state| (LTE tolerance scale)
  type Hist = { t: number[]; x: number[] };
  const hist: Hist[] = c.elements.map(() => ({ t: [], x: [] }));
  const stateOf = (j: number) => (c.elements[j].kind === 'C' ? sv[j] : si[j]);
  const pushHist = (t: number) => {
    for (const { j } of reactive) {
      const h = hist[j];
      h.t.push(t);
      h.x.push(stateOf(j));
      if (h.t.length > 4) {
        h.t.shift();
        h.x.shift();
      }
      peak[j] = Math.max(peak[j], Math.abs(stateOf(j)));
    }
  };
  const resetHist = () => {
    for (const { j } of reactive) {
      hist[j].t.length = 0;
      hist[j].x.length = 0;
    }
  };

  // ── t = 0 ──
  let x: Float64Array = new Float64Array(n);
  if (o.start === 'op') {
    const dc = solveDc(c, { x0: o.x0 });
    if (dc.logic) logic = Int32Array.from(dc.logic);
    stats.newton += dc.iterations;
    if (!dc.ok) return result(false, `the initial DC operating point was not found (${dc.error ?? 'no convergence'})`, 0);
    x.set(dc.v);
    let vi = 0;
    c.elements.forEach((e, j) => {
      if (e.kind === 'V') x[nn + vi++] = dc.i[j];
    });
    for (const { e, j } of reactive) {
      sv[j] = nodeV(x, e.a) - nodeV(x, e.b);
      si[j] = e.kind === 'C' ? 0 : dc.i[j];
    }
    record(0, x, currents(x, null));
  } else {
    // Discharged capacitors act as 0 V sources, inductors as open circuits; a capacitor in a loop
    // of ideal voltage sources (sourceLoopCaps) is left open so that it takes the sources' voltage.
    const loopCaps = sourceLoopCaps(c);
    const comp = new Map<number, [number, number]>();
    for (const { e, j } of reactive) comp.set(j, e.kind === 'C' && !loopCaps.has(j) ? [GBIG, 0] : [GOPEN, 0]);
    let a = newton(c, x, { maxIter: 100, t: 0, reactive: comp, logic });
    stats.newton += a.iterations;
    // Timers: settle the latch at t = 0 (a discharged timing capacitor triggers it).
    // Logic ICs sample their power-on input levels (no edges).
    for (let round = 0; a.ok && timers.length && round < (hasLogic ? 24 : 8); round++) {
      const next = nextLogic(c, a.x, logic, true);
      if (timers.every((j) => next[j] === logic[j])) break;
      logic = next;
      a = newton(c, a.x, { maxIter: 100, t: 0, reactive: comp, logic });
      stats.newton += a.iterations;
    }
    if (!a.ok) return result(false, 'the initial state (capacitors discharged) has no solution', 0);
    x = a.x;
    for (const { e, j } of reactive) {
      const v = nodeV(x, e.a) - nodeV(x, e.b);
      sv[j] = v;
      si[j] = e.kind === 'C' && !loopCaps.has(j) ? GBIG * v : 0;
    }
    record(0, x, currents(x, comp));
  }
  pushHist(0);

  // ── time stepping ──
  const bps = [...circuitBreakpoints(c, stop), stop];
  const eps = stop * 1e-12;
  let bi = 0;
  let t = 0;
  let afterBreak = true; // next step is backward Euler from a fresh history
  let h = Math.min(hmax, (bps[0] ?? stop) / 100, hmax / 100);
  let lastReport = 0;
  while (t < stop - eps) {
    while (bi < bps.length && bps[bi] <= t + eps) bi++;
    const next = bi < bps.length ? bps[bi] : stop;
    let hh = Math.min(h, hmax, next - t);
    if (next - (t + hh) < hh * 1e-3) hh = next - t; // do not leave a sliver before a corner
    const be = afterBreak;
    const comp = new Map<number, [number, number]>();
    for (const { e, j } of reactive) {
      if (e.kind === 'C') {
        const g = (be ? 1 : 2) * (e.c / hh);
        comp.set(j, [g, be ? -g * sv[j] : -g * sv[j] - si[j]]);
      } else {
        const g = hh / ((be ? 1 : 2) * e.l);
        comp.set(j, [g, be ? si[j] : si[j] + g * sv[j]]);
      }
    }
    const att = newton(c, x, { maxIter: 60, t: t + hh, reactive: comp, logic });
    stats.newton += att.iterations;
    let finite = att.ok;
    if (finite) for (let k = 0; k < n; k++) if (!Number.isFinite(att.x[k])) finite = false;
    if (!finite) {
      stats.rejected++;
      h = hh / 8;
      afterBreak = true;
      resetHist();
      pushHist(t);
      if (h < hmin) return result(false, `no convergence at t = ${fmtTime(t)} (the time step became too small)`, t);
      continue;
    }
    // New states.
    const nsv = new Float64Array(ne);
    const nsi = new Float64Array(ne);
    for (const { e, j } of reactive) {
      const [g, ieq] = comp.get(j)!;
      const v = nodeV(att.x, e.a) - nodeV(att.x, e.b);
      nsv[j] = v;
      nsi[j] = g * v + ieq;
    }
    // LTE check (trapezoidal steps with three earlier points since the last corner).
    let ratio = 0; // max LTE / tolerance
    if (!be) {
      for (const { e, j } of reactive) {
        const hs = hist[j];
        if (hs.t.length < 3) continue;
        const ts = [...hs.t.slice(-3), t + hh];
        const xs = [...hs.x.slice(-3), e.kind === 'C' ? nsv[j] : nsi[j]];
        const d1 = [0, 1, 2].map((k) => (xs[k + 1] - xs[k]) / (ts[k + 1] - ts[k]));
        const d2 = [0, 1].map((k) => (d1[k + 1] - d1[k]) / (ts[k + 2] - ts[k]));
        const d3 = (d2[1] - d2[0]) / (ts[3] - ts[0]);
        const lte = (hh ** 3 / 2) * Math.abs(d3);
        const xnew = Math.abs(xs[3]);
        const tol = reltol * Math.max(xnew, peak[j], e.kind === 'C' ? 1e-3 : 1e-6) + (e.kind === 'C' ? 1e-7 : 1e-10);
        ratio = Math.max(ratio, lte / tol);
      }
    }
    if (ratio > 1 && hh > hmin * 4) {
      stats.rejected++;
      h = hh * Math.max(0.2, 0.9 * Math.cbrt(1 / ratio));
      continue;
    }
    // Timer events: land on the comparator crossing (within eventTol) before switching.
    let flip: Int32Array | null = null;
    if (timers.length) {
      const next = nextLogic(c, att.x, logic);
      if (timers.some((j) => next[j] !== logic[j])) {
        let frac = 1;
        const nv0 = (k: number) => (k < 0 ? 0 : x[k]);
        const nv1 = (k: number) => (k < 0 ? 0 : att.x[k]);
        for (const j of timers) {
          if (next[j] === logic[j]) continue;
          const el = c.elements[j];
          const s0 = el.kind === 'G' ? logicSignals(el as ElG, nv0, logic[j]) : timerSignals(el as ElT, nv0);
          const s1 = el.kind === 'G' ? logicSignals(el as ElG, nv1, logic[j]) : timerSignals(el as ElT, nv1);
          for (let k = 0; k < s0.length; k++) if (s0[k] >= 0 !== s1[k] >= 0 && s0[k] !== s1[k]) frac = Math.min(frac, Math.max(0, s0[k] / (s0[k] - s1[k])));
        }
        const late = (1 - frac) * hh;
        if (late > eventTol && hh > hmin * 4) {
          stats.rejected++;
          h = Math.max(hmin, frac * hh + eventTol / 2);
          continue;
        }
        flip = next;
      }
    }
    // Accept.
    t += hh;
    x = att.x;
    for (const { j } of reactive) {
      sv[j] = nsv[j];
      si[j] = nsi[j];
    }
    stats.accepted++;
    stats.minStepUsed = Math.min(stats.minStepUsed, hh);
    record(t, x, currents(x, comp));
    if (points >= maxPoints && t < stop - eps) {
      return result(false, `more than ${maxPoints.toLocaleString('en')} time points were needed by t = ${fmtTime(t)}: shorten the duration or increase the maximum time step`, t);
    }
    const hitCorner = Math.abs(t - next) <= eps && next < stop;
    if (flip) {
      logic = flip;
      if (hasLogic) {
        // Zero-delay cascade: settle the logic at this instant with the reactive states held.
        const hold = new Map<number, [number, number]>();
        for (const { e, j } of reactive) hold.set(j, e.kind === 'C' ? [GBIG, -GBIG * sv[j]] : [GOPEN, si[j]]);
        for (let round = 0; round < 24; round++) {
          const a = newton(c, x, { maxIter: 60, t, reactive: hold, logic });
          stats.newton += a.iterations;
          if (!a.ok) break;
          x = a.x;
          const again = nextLogic(c, x, logic);
          if (timers.every((j) => again[j] === logic[j])) break;
          logic = again;
        }
      }
      afterBreak = true;
      resetHist();
      pushHist(t);
      h = Math.min(hmax / 100, Math.max(eventTol * 10, hmin));
    } else if (hitCorner) {
      afterBreak = true;
      resetHist();
      pushHist(t);
      // Restart small after a corner: the solution may change fast right after it.
      const following = bi + 1 < bps.length ? bps[bi + 1] - t : stop - t;
      h = Math.min(hmax / 50, following / 10);
    } else {
      afterBreak = false;
      pushHist(t);
      const grow = ratio > 0 ? Math.min(2, 0.9 * Math.cbrt(1 / ratio)) : 2;
      h = Math.min(hmax, hh * Math.max(0.5, grow));
    }
    if (o.onProgress && t - lastReport > stop / 50) {
      lastReport = t;
      o.onProgress(t / stop);
    }
  }
  return result(true);
}

export function fmtTime(t: number): string {
  const a = Math.abs(t);
  if (a === 0) return '0 s';
  if (a < 1e-6) return `${+(t * 1e9).toPrecision(4)} ns`;
  if (a < 1e-3) return `${+(t * 1e6).toPrecision(4)} µs`;
  if (a < 1) return `${+(t * 1e3).toPrecision(4)} ms`;
  return `${+t.toPrecision(4)} s`;
}
