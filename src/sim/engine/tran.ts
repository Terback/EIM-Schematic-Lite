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
// 'zero' (every capacitor discharged, every inductor current zero).

import { diodeIV, newton, solveDc, type DcCircuit, type ElC, type ElL } from './dc';
import { waveBreakpoints } from '../models/waves';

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

  /** Element currents at x with companion values (state currents for C / L). */
  const currents = (x: Float64Array, comp: Map<number, [number, number]> | null): Float64Array => {
    const out = new Float64Array(ne);
    let vi = 0;
    c.elements.forEach((e, j) => {
      if (e.kind === 'R') out[j] = (nodeV(x, e.a) - nodeV(x, e.b)) / e.r;
      else if (e.kind === 'V') out[j] = x[nn + vi++];
      else if (e.kind === 'I') out[j] = e.i;
      else if (e.kind === 'D') out[j] = diodeIV(e, nodeV(x, e.a) - nodeV(x, e.k))[0];
      else {
        const g = comp?.get(j);
        const v = nodeV(x, e.a) - nodeV(x, e.b);
        out[j] = g ? g[0] * v + g[1] : e.kind === 'L' ? v / e.rdc : 0;
      }
    });
    return out;
  };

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
    // Discharged capacitors act as 0 V sources, inductors as open circuits.
    const comp = new Map<number, [number, number]>();
    for (const { e, j } of reactive) comp.set(j, e.kind === 'C' ? [GBIG, 0] : [GOPEN, 0]);
    const a = newton(c, x, { maxIter: 100, t: 0, reactive: comp });
    stats.newton += a.iterations;
    if (!a.ok) return result(false, 'the initial state (capacitors discharged) has no solution', 0);
    x = a.x;
    for (const { e, j } of reactive) {
      const v = nodeV(x, e.a) - nodeV(x, e.b);
      sv[j] = v;
      si[j] = e.kind === 'C' ? GBIG * v : 0;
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
    const att = newton(c, x, { maxIter: 60, t: t + hh, reactive: comp });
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
    if (hitCorner) {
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
