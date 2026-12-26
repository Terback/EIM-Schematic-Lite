// DC operating point by Modified Nodal Analysis (V2 Milestone 2). Pure, DOM-free, worker-safe.
//
// Unknowns: node voltages 0 … nodeCount − 1, then one branch current per voltage source. Node −1
// is the reference (0 V). Elements are primitives (R, V, I, D); component models are compiled
// into them by src/sim/models/compile.ts.
//
// Nonlinear elements (diodes) are solved by Newton–Raphson with SPICE-style junction limiting
// (pnjlim). If plain Newton fails, gmin stepping and then source stepping are tried; if all fail
// the result says so (`ok: false`) and no numbers are invented.
//
// Milestone 3: capacitors (C) and inductors (L) are elements too. At DC a capacitor is open and an
// inductor is its small DC resistance `rdc`; transient analysis (tran.ts) stamps their companion
// models through `newton(…, { reactive })`. Voltage sources may carry a waveform (value at t).

import { waveValue, type Wave } from '../models/waves';
import { GMIN, VT } from './constants';
import { deviceCurrents, deviceStamp, deviceTerms, isDevice, opampLimits, opampTarget, timerNext, timerTarget, type Device, type ElM, type ElOA, type ElP, type ElQ, type ElT } from './devices';
import { logicDriveWindows, logicNext, type ElG } from './logic';

export { GMIN, VT };
export type { ElG, ElM, ElOA, ElP, ElQ, ElT };

/** Resistor a–b. Current reported from a to b. */
export interface ElR { kind: 'R'; a: number; b: number; r: number }
/**
 * Ideal voltage source: V(p) − V(n) = v (or wave(t)). Current reported from p through the source
 * to n.
 */
export interface ElV { kind: 'V'; p: number; n: number; v: number; wave?: Wave }
/** Ideal current source: i flows from node `from` through the source into node `to`. */
export interface ElI { kind: 'I'; from: number; to: number; i: number }
/**
 * Junction diode a → k: i = is·(exp(v/(n·VT)) − 1) + GMIN·v, plus optional reverse breakdown
 * − ibv·exp(−(v + bv)/(nbv·VT)). Series resistance is a separate R (compile adds an inner node).
 */
export interface ElD { kind: 'D'; a: number; k: number; is: number; n: number; bv?: number; ibv?: number; nbv?: number }

/** Capacitor a–b (F). Open at DC. Current reported from a to b. */
export interface ElC { kind: 'C'; a: number; b: number; c: number }
/** Inductor a–b (H), with DC resistance rdc (> 0) used at DC. Current reported from a to b. */
export interface ElL { kind: 'L'; a: number; b: number; l: number; rdc: number }

export type Element = ElR | ElV | ElI | ElD | ElC | ElL | ElQ | ElM | ElOA | ElT | ElG | ElP;

/** Source value of a voltage source at time t. */
export const sourceValue = (e: ElV, t: number) => (e.wave ? waveValue(e.wave, t) : e.v);

/**
 * Charge conservation for a group of nodes joined to the rest only through capacitors (DC only):
 * the KCL row `row` (redundant at DC) is replaced by Σ coef·V(node) = 0 (coefficients
 * normalised capacitances; the reference node is left out).
 */
export interface ChargeRow { row: number; terms: [number, number][] }

export interface DcCircuit {
  nodeCount: number;
  elements: Element[];
  /** DC (and the transient operating point) only: rows replaced by charge conservation. */
  charge?: ChargeRow[];
}

export interface DcOptions {
  /**
   * Logic states per element index (555 timers, logic ICs) to start from, e.g. the state of the
   * previous interactive solve. Absent = power-on: logic ICs sample their inputs without edges.
   */
  logic?: ArrayLike<number>;
  /** Initial node voltages (warm start); length nodeCount. */
  x0?: ArrayLike<number>;
  maxIter?: number;
}

export type Strategy = 'linear' | 'newton' | 'gmin' | 'source';

export interface DcSolution {
  ok: boolean;
  /** Node voltages (length nodeCount). Meaningful only when ok. */
  v: Float64Array;
  /** Current of every element, same order as `elements` (see the element docs for direction). */
  i: Float64Array;
  iterations: number;
  strategy: Strategy;
  /** Why it failed, in plain language (only when !ok). */
  error?: string;
  /** Logic state per element (555 timers: 1 = output high; logic ICs: logic.ts), when the circuit has any. */
  logic?: Int32Array;
  /** The logic has no steady state at DC (an astable 555, a Schmitt oscillator): the values are one of its states. */
  oscillating?: boolean;
}

const VNTOL = 1e-6;
/** A junction / gate voltage must also have settled where the device was linearised (V). */
const CTL_TOL = 1e-6;
const RELTOL = 1e-6;
// Above this the exponential continues linearly. High enough for LEDs (blue: exponent ≈ 56 at
// 20 mA) yet finite for every model; pnjlim keeps Newton steps far below it in practice.
const EXP_MAX = 100;

/** exp with linear continuation above EXP_MAX (keeps Newton finite). */
function limexp(x: number): [number, number] {
  if (x <= EXP_MAX) {
    const e = Math.exp(x);
    return [e, e];
  }
  const e = Math.exp(EXP_MAX);
  return [e * (1 + x - EXP_MAX), e];
}

/** Diode current and conductance at junction voltage v. */
export function diodeIV(d: ElD, v: number): [number, number] {
  const nvt = d.n * VT;
  const [e, de] = limexp(v / nvt);
  let id = d.is * (e - 1) + GMIN * v;
  let gd = (d.is * de) / nvt + GMIN;
  if (d.bv !== undefined && d.ibv) {
    const nb = (d.nbv ?? 1) * VT;
    const [eb, deb] = limexp(-(v + d.bv) / nb);
    id -= d.ibv * eb;
    gd += (d.ibv * deb) / nb;
  }
  return [id, gd];
}

/** SPICE pnjlim: limit the change of a junction voltage across Newton steps. */
export function pnjlim(vnew: number, vold: number, vt: number, vcrit: number): [number, boolean] {
  if (vnew > vcrit && Math.abs(vnew - vold) > 2 * vt) {
    if (vold > 0) {
      const arg = 1 + (vnew - vold) / vt;
      return [arg > 0 ? vold + vt * Math.log(arg) : vcrit, true];
    }
    return [vt * Math.log(vnew / vt), true];
  }
  return [vnew, false];
}

const vcritOf = (is: number, nvt: number) => nvt * Math.log(nvt / (Math.SQRT2 * is));

/** Dense LU solve with partial pivoting, in place. Returns false if the matrix is singular. */
export function luSolve(a: Float64Array, b: Float64Array, n: number): boolean {
  for (let k = 0; k < n; k++) {
    let p = k;
    let max = Math.abs(a[k * n + k]);
    for (let r = k + 1; r < n; r++) {
      const v = Math.abs(a[r * n + k]);
      if (v > max) {
        max = v;
        p = r;
      }
    }
    if (!(max > 1e-300)) return false;
    if (p !== k) {
      for (let c = 0; c < n; c++) {
        const t = a[k * n + c];
        a[k * n + c] = a[p * n + c];
        a[p * n + c] = t;
      }
      const t = b[k];
      b[k] = b[p];
      b[p] = t;
    }
    const piv = a[k * n + k];
    for (let r = k + 1; r < n; r++) {
      const f = a[r * n + k] / piv;
      if (f === 0) continue;
      a[r * n + k] = 0;
      for (let c = k + 1; c < n; c++) a[r * n + c] -= f * a[k * n + c];
      b[r] -= f * b[k];
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let c = r + 1; c < n; c++) s -= a[r * n + c] * b[c];
    b[r] = s / a[r * n + r];
  }
  for (let r = 0; r < n; r++) if (!Number.isFinite(b[r])) return false;
  return true;
}

export interface Attempt {
  ok: boolean;
  x: Float64Array;
  iterations: number;
  singular?: boolean;
}

export interface NewtonOptions {
  /** Source scale (source stepping), default 1. */
  scale?: number;
  /** Extra conductance from every node to the reference (gmin stepping), default 0. */
  gshunt?: number;
  maxIter: number;
  /** Time at which waveform sources are evaluated (default 0). */
  t?: number;
  /**
   * Transient companion models: for element index j (C or L), [g, ieq] meaning a current
   * g·v(a,b) + ieq from a to b. Absent = DC (C open, L = rdc).
   */
  reactive?: Map<number, [number, number]>;
  /** Logic state per element index (555 timers, logic ICs), held fixed during the solve. */
  logic?: ArrayLike<number>;
}

const clampAbs = (v: number, m: number) => Math.max(-m, Math.min(m, v));

/** One Newton solve. */
export function newton(c: DcCircuit, x0: Float64Array, o: NewtonOptions): Attempt {
  const scale = o.scale ?? 1;
  const gshunt = o.gshunt ?? 0;
  const maxIter = o.maxIter;
  const t = o.t ?? 0;
  const nn = c.nodeCount;
  const vsrc = c.elements.filter((e): e is ElV => e.kind === 'V');
  const n = nn + vsrc.length;
  const diodes = c.elements.filter((e): e is ElD => e.kind === 'D');
  const vcrit = diodes.map((d) => vcritOf(d.is, d.n * VT));
  const vcritB = diodes.map((d) => (d.bv !== undefined && d.ibv ? vcritOf(d.ibv, (d.nbv ?? 1) * VT) : 0));
  const x = Float64Array.from(x0);
  const nodeV = (k: number, xs: Float64Array) => (k < 0 ? 0 : xs[k]);
  // Junction voltage used for stamping (limited); starts from the initial guess.
  const vd = diodes.map((d) => nodeV(d.a, x) - nodeV(d.k, x));
  const A = new Float64Array(n * n);
  const B = new Float64Array(n);
  // Devices: limited control voltages (BJT: [vbe, vbc]; MOSFET: [vgs]), as for diodes.
  const devs: { e: Device; j: number; terms: number[]; lim: number[]; vcrit: number[] }[] = [];
  c.elements.forEach((e, j) => {
    if (!isDevice(e)) return;
    const terms = deviceTerms(e);
    const v = terms.map((k) => nodeV(k, x));
    let lim: number[] = [];
    let vcrit: number[] = [];
    if (e.kind === 'Q') {
      lim = [e.pol * (v[1] - v[2]), e.pol * (v[1] - v[0])];
      vcrit = [vcritOf(e.p.is, e.p.nf * VT), vcritOf(e.p.is, e.p.nr * VT)];
    } else if (e.kind === 'M') lim = [e.pol * (v[1] - v[2])];
    // Op-amp: input difference and output drive; 555: output drive. Their tanh limits are flat far
    // from the linear region, so these move by bounded steps (Newton then starts where it has gain).
    // Both start inside their linear window, where the linearisation has gain.
    else if (e.kind === 'OA') lim = [clampAbs(v[0] - v[1], e.p.imax / e.p.gm), clampAbs(opampTarget(e.p, v) - v[2], Math.min(...opampLimits(e.p, v[3] - v[4])) * e.p.rout)];
    else if (e.kind === 'T') lim = [clampAbs(timerTarget(e.p, v, o.logic?.[j] ?? 0) - v[6], e.p.ilim * Math.min(e.p.rHigh, e.p.rLow))];
    // Logic IC outputs: the drop across each saturating driver, kept inside its linear window.
    else if (e.kind === 'G') {
      const ni = e.ins.length;
      lim = logicDriveWindows(e.p, o.logic?.[j] ?? 0, v[0], v[1]).map((w, k) => (w ? clampAbs(w[0] - v[2 + ni + k], w[1]) : NaN));
    }
    devs.push({ e, j, terms, lim, vcrit });
  });
  const linear = diodes.length === 0 && devs.length === 0;
  for (let it = 1; it <= maxIter; it++) {
    A.fill(0);
    B.fill(0);
    const g = (a: number, b: number, v: number) => {
      if (a >= 0) A[a * n + a] += v;
      if (b >= 0) A[b * n + b] += v;
      if (a >= 0 && b >= 0) {
        A[a * n + b] -= v;
        A[b * n + a] -= v;
      }
    };
    // Current `v` leaving node a and entering node b through the element.
    const cur = (a: number, b: number, v: number) => {
      if (a >= 0) B[a] -= v;
      if (b >= 0) B[b] += v;
    };
    if (gshunt > 0) for (let k = 0; k < nn; k++) A[k * n + k] += gshunt;
    let vi = 0;
    let di = 0;
    for (let j = 0; j < c.elements.length; j++) {
      const e = c.elements[j];
      if (e.kind === 'C' || e.kind === 'L') {
        const comp = o.reactive?.get(j);
        if (comp) {
          g(e.a, e.b, comp[0]);
          cur(e.a, e.b, comp[1]);
        } else if (e.kind === 'L') g(e.a, e.b, 1 / e.rdc);
        continue;
      }
      if (e.kind === 'R') g(e.a, e.b, 1 / e.r);
      else if (e.kind === 'I') cur(e.from, e.to, e.i * scale);
      else if (e.kind === 'V') {
        const row = nn + vi++;
        if (e.p >= 0) {
          A[e.p * n + row] += 1;
          A[row * n + e.p] += 1;
        }
        if (e.n >= 0) {
          A[e.n * n + row] -= 1;
          A[row * n + e.n] -= 1;
        }
        B[row] = sourceValue(e, t) * scale;
      } else if (e.kind === 'D') {
        const v = vd[di++];
        const [id, gd] = diodeIV(e, v);
        g(e.a, e.k, gd);
        cur(e.a, e.k, id - gd * v);
      }
    }
    for (const dv of devs) {
      const { e, terms, lim } = dv;
      const v = terms.map((k) => nodeV(k, x));
      if (e.kind === 'Q') {
        // Terminal voltages consistent with the limited junction voltages.
        v[1] = v[2] + e.pol * lim[0];
        v[0] = v[1] - e.pol * lim[1];
      } else if (e.kind === 'M') v[1] = v[2] + e.pol * lim[0];
      else if (e.kind === 'OA') {
        v[0] = v[1] + lim[0];
        v[2] = opampTarget(e.p, v) - lim[1];
      } else if (e.kind === 'T') v[6] = timerTarget(e.p, v, o.logic?.[dv.j] ?? 0) - lim[0];
      else if (e.kind === 'G') {
        const ni = e.ins.length;
        logicDriveWindows(e.p, o.logic?.[dv.j] ?? 0, v[0], v[1]).forEach((w, k) => {
          if (w && Number.isFinite(lim[k])) v[2 + ni + k] = w[0] - lim[k];
        });
      }
      const st = deviceStamp(e, v, o.logic?.[dv.j] ?? 0);
      const m = terms.length;
      for (let k = 0; k < m; k++) {
        const r = terms[k];
        if (r < 0) continue;
        let rhs = st.i[k];
        for (let q = 0; q < m; q++) {
          const gv = st.g[k * m + q];
          if (gv === 0) continue;
          rhs -= gv * v[q];
          if (terms[q] >= 0) A[r * n + terms[q]] += gv;
        }
        B[r] -= rhs;
      }
    }
    if (!o.reactive && c.charge) {
      for (const q of c.charge) {
        A.fill(0, q.row * n, q.row * n + n);
        for (const [k, coef] of q.terms) A[q.row * n + k] += coef;
        B[q.row] = 0;
      }
    }
    if (!luSolve(A, B, n)) return { ok: false, x, iterations: it, singular: true };
    if (linear) {
      x.set(B);
      return { ok: true, x, iterations: it };
    }
    // Convergence: node voltages settled and no junction was limited this step.
    let settled = true;
    for (let k = 0; k < n; k++) {
      const tol = k < nn ? RELTOL * Math.max(Math.abs(B[k]), Math.abs(x[k])) + VNTOL : RELTOL * Math.max(Math.abs(B[k]), Math.abs(x[k])) + 1e-12;
      if (Math.abs(B[k] - x[k]) > tol) settled = false;
    }
    x.set(B);
    let limited = false;
    diodes.forEach((d, j) => {
      const nvt = d.n * VT;
      let v = nodeV(d.a, x) - nodeV(d.k, x);
      let lim: boolean;
      [v, lim] = pnjlim(v, vd[j], nvt, vcrit[j]);
      if (lim) limited = true;
      if (vcritB[j]) {
        // Breakdown side: limit −(v + bv) the same way.
        const nb = (d.nbv ?? 1) * VT;
        const [w, limB] = pnjlim(-(v + d.bv!), -(vd[j] + d.bv!), nb, vcritB[j]);
        if (limB) {
          limited = true;
          v = -w - d.bv!;
        }
      }
      if (Math.abs(v - vd[j]) > CTL_TOL) settled = false; // linearised elsewhere: iterate once more
      vd[j] = v;
    });
    for (const dv of devs) {
      const { e, terms, lim } = dv;
      const v = terms.map((k) => nodeV(k, x));
      if (e.kind === 'Q') {
        const vbe = e.pol * (v[1] - v[2]);
        const vbc = e.pol * (v[1] - v[0]);
        const [a, la] = pnjlim(vbe, lim[0], e.p.nf * VT, dv.vcrit[0]);
        const [b, lb] = pnjlim(vbc, lim[1], e.p.nr * VT, dv.vcrit[1]);
        if (la || lb) limited = true;
        if (Math.abs(a - lim[0]) > CTL_TOL || Math.abs(b - lim[1]) > CTL_TOL) settled = false;
        lim[0] = a;
        lim[1] = b;
      } else if (e.kind === 'M') {
        const vgs = e.pol * (v[1] - v[2]);
        const step = Math.max(-2, Math.min(2, vgs - lim[0]));
        if (step !== vgs - lim[0]) limited = true;
        if (Math.abs(step) > CTL_TOL) settled = false;
        lim[0] += step;
      } else if (e.kind === 'G') {
        const ni = e.ins.length;
        logicDriveWindows(e.p, o.logic?.[dv.j] ?? 0, v[0], v[1]).forEach((w, k) => {
          if (!w) return;
          const want = w[0] - v[2 + ni + k];
          if (!Number.isFinite(lim[k])) lim[k] = clampAbs(want, w[1]);
          const max = Math.max(2 * w[1], Math.abs(lim[k]));
          const step = Math.max(-max, Math.min(max, want - lim[k]));
          if (step !== want - lim[k]) limited = true;
          if (Math.abs(step) > CTL_TOL) settled = false;
          lim[k] += step;
        });
      } else if (e.kind === 'OA' || e.kind === 'T') {
        const want = e.kind === 'OA' ? [v[0] - v[1], opampTarget(e.p, v) - v[2]] : [timerTarget(e.p, v, o.logic?.[dv.j] ?? 0) - v[6]];
        // Op-amp output drive: within its (supply-dependent) current limit, where tanh has gain.
        const span = e.kind === 'OA' ? [(2 * e.p.imax) / e.p.gm, 2 * Math.max(...opampLimits(e.p, v[3] - v[4])) * e.p.rout] : [2 * e.p.ilim * Math.min(e.p.rHigh, e.p.rLow)];
        want.forEach((w, k) => {
          const max = Math.max(span[k], Math.abs(lim[k]));
          const step = Math.max(-max, Math.min(max, w - lim[k]));
          if (step !== w - lim[k]) limited = true;
          if (Math.abs(step) > CTL_TOL) settled = false;
          lim[k] += step;
        });
      }
    }
    if (settled && !limited && it > 1) return { ok: true, x, iterations: it };
  }
  return { ok: false, x, iterations: maxIter };
}

/**
 * Element currents at solution x. Capacitors / inductors use their companion values `comp` when
 * given (transient), else DC (C open, L through rdc). Devices report 0; their probes (P) report
 * the current into one terminal.
 */
export function elementCurrents(c: DcCircuit, x: Float64Array, logic?: ArrayLike<number>, comp?: Map<number, [number, number]> | null): Float64Array {
  const nn = c.nodeCount;
  const out = new Float64Array(c.elements.length);
  const nv = (k: number) => (k < 0 ? 0 : x[k]);
  const devI = new Map<number, number[]>();
  let vi = 0;
  c.elements.forEach((e, j) => {
    if (e.kind === 'R') out[j] = (nv(e.a) - nv(e.b)) / e.r;
    else if (e.kind === 'I') out[j] = e.i;
    else if (e.kind === 'V') out[j] = x[nn + vi++];
    else if (e.kind === 'C' || e.kind === 'L') {
      const g = comp?.get(j);
      const v = nv(e.a) - nv(e.b);
      out[j] = g ? g[0] * v + g[1] : e.kind === 'L' ? v / e.rdc : 0;
    } else if (e.kind === 'D') out[j] = diodeIV(e, nv(e.a) - nv(e.k))[0];
    else if (e.kind === 'P') {
      let cur = devI.get(e.el);
      if (!cur) {
        const d = c.elements[e.el] as Device;
        cur = deviceCurrents(d, deviceTerms(d).map(nv), logic?.[e.el] ?? 0);
        devI.set(e.el, cur);
      }
      out[j] = cur[e.term];
    }
  });
  return out;
}
const currents = (c: DcCircuit, x: Float64Array, logic?: ArrayLike<number>) => elementCurrents(c, x, logic);

/**
 * Power-on settling tolerance of the 555 trigger comparator, as a fraction of its supply (0.9 mV at
 * 9 V): covers the µV offsets of 1 mΩ ties (MEGO terminals, breadboard parts) between two
 * discharged capacitors. See timerNext.
 */
const POWER_ON_TOL = 1e-4;

/** Element indices with a logic state (555 timers and logic ICs). */
export const timerIndices = (c: DcCircuit) => c.elements.flatMap((e, j) => (e.kind === 'T' || e.kind === 'G' ? [j] : []));

/**
 * Next logic state of every timer and logic IC at node voltages x. `init`: logic ICs sample their
 * inputs without edges, and a 555 trigger at its threshold (within POWER_ON_TOL) sets the latch.
 */
export function nextLogic(c: DcCircuit, x: ArrayLike<number>, logic: Int32Array, init = false): Int32Array {
  const out = Int32Array.from(logic);
  const nv = (k: number) => (k < 0 ? 0 : x[k]);
  c.elements.forEach((e, j) => {
    if (e.kind === 'T') out[j] = timerNext(e, nv, logic[j], init ? POWER_ON_TOL * Math.abs(nv(e.vcc) - nv(e.gnd)) : 0);
    else if (e.kind === 'G') out[j] = logicNext(e, nv, logic[j], init);
  });
  return out;
}

/**
 * DC operating point. Tries, in order: Newton from the warm start (if any), Newton from zero,
 * gmin stepping, source stepping. Returns ok: false with a reason when none converges.
 */
export function solveDc(c: DcCircuit, opts: DcOptions = {}): DcSolution {
  const timers = timerIndices(c);
  if (!timers.length) return solveCore(c, opts);
  // 555 latches and logic ICs: fixed point of the logic state, starting with every output low (or
  // from the given states). Without given states logic ICs only sample their inputs (power-on).
  let logic: Int32Array = new Int32Array(c.elements.length);
  if (opts.logic) logic.set(opts.logic);
  const init = !opts.logic;
  const seen = new Set<string>();
  let total = 0;
  let x0 = opts.x0;
  for (let round = 0; round < 24; round++) {
    const sol = solveCore(c, { ...opts, x0 }, logic);
    total += sol.iterations;
    if (!sol.ok) return { ...sol, iterations: total, logic };
    const next = nextLogic(c, sol.v, logic, init);
    const key = timers.map((j) => next[j]).join('');
    if (timers.every((j) => next[j] === logic[j])) return { ...sol, iterations: total, logic };
    if (seen.has(key)) return { ...sol, iterations: total, logic, oscillating: true };
    seen.add(timers.map((j) => logic[j]).join(''));
    logic = next;
    x0 = sol.v;
  }
  const sol = solveCore(c, { ...opts, x0 }, logic);
  return { ...sol, iterations: total + sol.iterations, logic, oscillating: true };
}

function solveCore(c: DcCircuit, opts: DcOptions, logic?: Int32Array): DcSolution {
  const nn = c.nodeCount;
  const nv = c.elements.filter((e) => e.kind === 'V').length;
  const n = nn + nv;
  const maxIter = opts.maxIter ?? 150;
  const zero: Float64Array = new Float64Array(n);
  const hasD = c.elements.some((e) => e.kind === 'D' || isDevice(e));
  let total = 0;
  const done = (a: Attempt, strategy: Strategy): DcSolution => ({
    ok: true,
    v: a.x.slice(0, nn),
    i: currents(c, a.x, logic),
    iterations: total,
    strategy: hasD ? strategy : 'linear',
  });
  const fail = (error: string): DcSolution => ({ ok: false, v: new Float64Array(nn), i: new Float64Array(c.elements.length), iterations: total, strategy: 'newton', error });
  if (n === 0) return { ok: true, v: new Float64Array(0), i: currents(c, zero), iterations: 0, strategy: 'linear' };

  const starts: Float64Array[] = [];
  if (opts.x0 && opts.x0.length === nn && Array.from(opts.x0).some((v) => v !== 0)) {
    const w = new Float64Array(n);
    for (let k = 0; k < nn; k++) w[k] = Number.isFinite(opts.x0[k]) ? opts.x0[k] : 0;
    starts.push(w);
  }
  starts.push(zero);
  for (const s of starts) {
    const a = newton(c, s, { maxIter, logic });
    total += a.iterations;
    if (a.ok) return done(a, 'newton');
    if (a.singular && !hasD) return fail('The circuit equations have no unique solution.');
  }

  // gmin stepping: a large shunt from every node to the reference, reduced step by step.
  let x: Float64Array = zero;
  let ok = true;
  for (let gs = 1e-2; gs >= 1e-13; gs /= 10) {
    const a = newton(c, x, { gshunt: gs, maxIter, logic });
    total += a.iterations;
    if (!a.ok) {
      ok = false;
      break;
    }
    x = a.x;
  }
  if (ok) {
    const a = newton(c, x, { maxIter, logic });
    total += a.iterations;
    if (a.ok) return done(a, 'gmin');
  }

  // Source stepping: ramp every source from 0 to full value, halving the step on failure.
  x = zero;
  let s = 0;
  let step = 0.1;
  while (s < 1 && step > 1e-4) {
    const next = Math.min(1, s + step);
    const a = newton(c, x, { scale: next, maxIter, logic });
    total += a.iterations;
    if (a.ok) {
      x = a.x;
      s = next;
      step = Math.min(step * 2, 0.5);
    } else step /= 2;
  }
  if (s >= 1) return done({ ok: true, x, iterations: 0 }, 'source');
  return fail('The solver did not converge.');
}
