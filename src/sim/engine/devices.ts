// Multi-terminal semiconductor and IC models (V2 Milestone 4). Pure, DOM-free, worker-safe.
//
// Every device is plain data (it crosses the worker boundary) evaluated here: given its terminal
// voltages it returns the current INTO each terminal and the Jacobian dI/dV, which dc.ts stamps
// generically. The models are simplified educational models, documented below and in
// models/catalog.ts; none reproduces a commercial device at transistor level.
//
//  Q  bipolar transistor: DC Gummel–Poon subset (IS, BF, BR, NF, NR, VAF, VAR, IKF, IKR, ISE, NE,
//     ISC, NC; RB / RC / RE are separate resistors). No junction capacitances, transit times,
//     breakdown or temperature effects.
//  M  MOSFET: square law (SPICE level 1 / LTspice VDMOS DC core): Id = Kp·(Vov·u − u²/2)·(1 + λ·Vds)
//     with u = min(mtriode·Vds, Vov), saturation Kp/2·Vov²·(1 + λ·Vds). Symmetric (drain and
//     source swap for Vds < 0). Rd / Rs / the body diode are separate elements. No subthreshold
//     conduction, no capacitances.
//  OA operational amplifier (behavioural): a transconductance stage limited by tanh (sets the slew
//     rate) into an internal node X with R0 (open-loop gain) and a separate capacitor (gain-
//     bandwidth); X is held near the rails by a soft clamp; the output follows X, limited to the
//     part's output swing, through Rout with separate source / sink current limits. Output current
//     is drawn from V+ (sourcing) or returned to V− (sinking); a quiescent current flows V+ → V−.
//     Input common-mode range (optional, `cmLo` / `cmHi`; only models that state it, e.g. the
//     LM358): each input is limited smoothly to V− + cmLo … V+ + cmHi (signed offsets) before
//     the difference is taken, an educational approximation of an input stage that stops working
//     outside its range (it is not a model of what a real part then does). No input offset, bias
//     currents or phase reversal. Optional supply-dependent output current limit (`isc`: linear
//     between two stated supply voltages, e.g. MCP6002) and clamp strength (`kclamp`).
//  T  555 timer (functional): comparators against CV (threshold) and CV / 2 (trigger), an RS
//     latch held as a logic state outside Newton (`logic`), reset below 0.7 V; output stage and
//     discharge switch by state. The CV divider and the supply current are separate resistors.
//  G  digital CMOS IC (V2.2.0, logic.ts): logic state held outside Newton like the 555 latch,
//     outputs as supply-dependent source / sink drivers.
//  P  current probe of one terminal of a device (stamps nothing; gives the readings their pin
//     currents).

import { GMIN, VT } from './constants';
import { logicCurrents, logicTerms, type ElG } from './logic';

export type { ElG };

export interface BjtParams {
  is: number;
  bf: number;
  br: number;
  nf: number;
  nr: number;
  vaf?: number;
  var?: number;
  ikf?: number;
  ikr?: number;
  ise: number;
  ne: number;
  isc: number;
  nc: number;
}
/** Bipolar transistor (internal nodes after RB / RC / RE). pol 1 = NPN, −1 = PNP. */
export interface ElQ { kind: 'Q'; c: number; b: number; e: number; pol: 1 | -1; p: BjtParams }
/** MOSFET core d–g–s. pol 1 = N-channel, −1 = P-channel; vth > 0 (magnitude). */
export interface ElM { kind: 'M'; d: number; g: number; s: number; pol: 1 | -1; vth: number; kp: number; lambda: number; mtriode: number }

export interface OpAmpParams {
  /** Input transconductance (A/V) and its current limit (A): GBW = gm / (2π·Ccomp), SR = imax / Ccomp. */
  gm: number;
  imax: number;
  /** Internal resistance: open-loop gain = gm · r0. */
  r0: number;
  /** Output swing: V− + vol … V+ − voh (V). */
  vol: number;
  voh: number;
  rout: number;
  /** Output current limits (A). */
  isrc: number;
  isnk: number;
  /** Quiescent supply current (A). */
  iq: number;
  /** Input common-mode range V− + cmLo … V+ + cmHi (V, signed offsets); absent = unlimited. */
  cmLo?: number;
  cmHi?: number;
  /**
   * Short-circuit current that depends on the supply (V+ − V−): i1 at v1, i2 at v2, linear between
   * and held outside. Lowers isrc / isnk where it is smaller. Absent = isrc / isnk only.
   */
  isc?: { v1: number; i1: number; v2: number; i2: number };
  /** Strength of the soft clamp that keeps X near the rails (A/V); default 0.01. */
  kclamp?: number;
}
export interface ElOA { kind: 'OA'; inp: number; inn: number; out: number; vp: number; vn: number; x: number; p: OpAmpParams }

export interface TimerParams {
  /** Output high: V(VCC) − dropHigh through rHigh; low: V(GND) + vLow through rLow. */
  dropHigh: number;
  rHigh: number;
  vLow: number;
  rLow: number;
  /** Output current limit (keeps a shorted output finite; ratings warn far below it). */
  ilim: number;
  /** Discharge switch on-resistance (to GND while the output is low). */
  rDis: number;
  /** Reset threshold (V above GND). */
  vReset: number;
}
export interface ElT { kind: 'T'; vcc: number; gnd: number; trig: number; thr: number; cv: number; rst: number; out: number; dis: number; p: TimerParams }

/** Current into terminal `term` (index into `deviceTerms`) of the device element `el`. */
export interface ElP { kind: 'P'; el: number; term: number }

export type Device = ElQ | ElM | ElOA | ElT | ElG;

export function isDevice(e: { kind: string }): e is Device {
  return e.kind === 'Q' || e.kind === 'M' || e.kind === 'OA' || e.kind === 'T' || e.kind === 'G';
}

/** Terminal nodes of a device, in a fixed order. */
export function deviceTerms(e: Device): number[] {
  switch (e.kind) {
    case 'Q':
      return [e.c, e.b, e.e];
    case 'M':
      return [e.d, e.g, e.s];
    case 'OA':
      return [e.inp, e.inn, e.out, e.vp, e.vn, e.x];
    case 'T':
      return [e.vcc, e.gnd, e.trig, e.thr, e.cv, e.rst, e.out, e.dis];
    case 'G':
      return logicTerms(e);
  }
}

/** Same device with every node mapped. */
export function mapDevice<T extends Device>(e: T, f: (k: number) => number): T {
  switch (e.kind) {
    case 'Q':
      return { ...e, c: f(e.c), b: f(e.b), e: f(e.e) };
    case 'M':
      return { ...e, d: f(e.d), g: f(e.g), s: f(e.s) };
    case 'OA':
      return { ...e, inp: f(e.inp), inn: f(e.inn), out: f(e.out), vp: f(e.vp), vn: f(e.vn), x: f(e.x) };
    case 'T':
      return { ...e, vcc: f(e.vcc), gnd: f(e.gnd), trig: f(e.trig), thr: f(e.thr), cv: f(e.cv), rst: f(e.rst), out: f(e.out), dis: f(e.dis) };
    case 'G':
      return { ...e, vdd: f(e.vdd), vss: f(e.vss), ins: e.ins.map(f), outs: e.outs.map(f) };
  }
}

/** Pairs of terminals a device joins at DC (for reference / floating analysis). */
export function deviceLinks(e: Device): [number, number][] {
  switch (e.kind) {
    case 'Q':
      return [[e.b, e.e], [e.b, e.c]];
    case 'M':
      return [[e.d, e.s]];
    case 'OA':
      return [[e.out, e.vn], [e.vp, e.vn], [e.x, e.vn]];
    case 'T':
      return [[e.out, e.gnd], [e.vcc, e.gnd], [e.dis, e.gnd]];
    case 'G':
      return [[e.vdd, e.vss], ...e.outs.map((o): [number, number] => [o, e.vss])];
  }
}

export interface DevStamp {
  /** Current into each terminal (A). */
  i: number[];
  /** dI_k / dV_j, row-major (m × m). */
  g: number[];
}

const EXP_MAX = 100;
function limexp(x: number): [number, number] {
  if (x <= EXP_MAX) {
    const e = Math.exp(x);
    return [e, e];
  }
  const e = Math.exp(EXP_MAX);
  return [e * (1 + x - EXP_MAX), e];
}

/** Gummel–Poon (DC) for an NPN at junction voltages vbe, vbc: [ic, ib, dic/dvbe, dic/dvbc, dib/dvbe, dib/dvbc]. */
export function bjtCore(p: BjtParams, vbe: number, vbc: number): [number, number, number, number, number, number] {
  const nfvt = p.nf * VT;
  const nrvt = p.nr * VT;
  const [ef, def] = limexp(vbe / nfvt);
  const [er, der] = limexp(vbc / nrvt);
  const If = p.is * (ef - 1);
  const gif = (p.is * def) / nfvt;
  const Ir = p.is * (er - 1);
  const gir = (p.is * der) / nrvt;
  let ibe = If / p.bf + GMIN * vbe;
  let gbe = gif / p.bf + GMIN;
  if (p.ise > 0) {
    const [e2, de2] = limexp(vbe / (p.ne * VT));
    ibe += p.ise * (e2 - 1);
    gbe += (p.ise * de2) / (p.ne * VT);
  }
  let ibc = Ir / p.br + GMIN * vbc;
  let gbc = gir / p.br + GMIN;
  if (p.isc > 0) {
    const [e3, de3] = limexp(vbc / (p.nc * VT));
    ibc += p.isc * (e3 - 1);
    gbc += (p.isc * de3) / (p.nc * VT);
  }
  // Base charge: Early effect (q1) and high injection (q2).
  let den = 1 - (p.vaf ? vbc / p.vaf : 0) - (p.var ? vbe / p.var : 0);
  let dq1be = 0;
  let dq1bc = 0;
  let q1: number;
  if (den < 1e-4) {
    den = 1e-4;
    q1 = 1 / den;
  } else {
    q1 = 1 / den;
    dq1be = p.var ? (q1 * q1) / p.var : 0;
    dq1bc = p.vaf ? (q1 * q1) / p.vaf : 0;
  }
  const q2 = (p.ikf ? If / p.ikf : 0) + (p.ikr ? Ir / p.ikr : 0);
  const dq2be = p.ikf ? gif / p.ikf : 0;
  const dq2bc = p.ikr ? gir / p.ikr : 0;
  const s = Math.sqrt(Math.max(1 + 4 * q2, 1e-12));
  const qb = (q1 * (1 + s)) / 2;
  const dqbbe = (dq1be * (1 + s)) / 2 + (q1 * dq2be) / s;
  const dqbbc = (dq1bc * (1 + s)) / 2 + (q1 * dq2bc) / s;
  const ict = (If - Ir) / qb;
  const dictbe = (gif - ict * dqbbe) / qb;
  const dictbc = (-gir - ict * dqbbc) / qb;
  return [ict - ibc, ibe + ibc, dictbe, dictbc - gbc, gbe, gbc];
}

/** MOSFET drain current (N-normalised, vds ≥ 0): [id, gm, gds]. */
export function mosCore(e: ElM, vgs: number, vds: number): [number, number, number] {
  const vov = vgs - e.vth;
  if (vov <= 0) return [GMIN * vds, 0, GMIN];
  const cl = 1 + e.lambda * vds;
  const u = e.mtriode * vds;
  if (u < vov) {
    const f = vov * u - (u * u) / 2;
    return [e.kp * f * cl + GMIN * vds, e.kp * u * cl, e.kp * (vov - u) * e.mtriode * cl + e.kp * f * e.lambda + GMIN];
  }
  const f = (vov * vov) / 2;
  return [e.kp * f * cl + GMIN * vds, e.kp * vov * cl, e.kp * f * e.lambda + GMIN];
}

/** Smooth max / min (ε = rounding width, V). */
const smax = (a: number, b: number, eps: number) => (a + b + Math.sqrt((a - b) * (a - b) + eps * eps)) / 2;
const smin = (a: number, b: number, eps: number) => (a + b - Math.sqrt((a - b) * (a - b) + eps * eps)) / 2;
/** Smooth ramp: s·ln(1 + e^(z/s)). */
function softplus(z: number, s: number): number {
  const u = z / s;
  return u > 40 ? z : s * Math.log1p(Math.exp(u));
}
/** Positive part of a current, smooth (the share drawn from the positive supply). */
const posPart = (i: number) => (i + Math.sqrt(i * i + 1e-12)) / 2;

/** An input voltage limited (smoothly, 2 mV rounding) to the op-amp's common-mode range. */
export function cmLimit(p: OpAmpParams, vin: number, vp: number, vn: number): number {
  const lo = vn + (p.cmLo ?? 0);
  const hi = vp + (p.cmHi ?? 0);
  return hi > lo ? smin(smax(vin, lo, 0.002), hi, 0.002) : (lo + hi) / 2;
}

/** Voltage the op-amp output stage drives towards (before Rout), at terminal voltages v. */
export function opampTarget(p: OpAmpParams, v: number[]): number {
  const [, , , vp, vn, vx] = v;
  const lo = vn + p.vol;
  const hi = vp - p.voh;
  return hi > lo ? smin(smax(vx, lo, 0.01), hi, 0.01) : (lo + hi) / 2;
}

/** Voltage the 555 output stage drives towards in state q. */
export function timerTarget(p: TimerParams, v: number[], q: number): number {
  return q === 1 ? v[0] - p.dropHigh : v[1] + p.vLow;
}

/** Output source / sink current limits at supply span vs (V+ − V−). */
export function opampLimits(p: OpAmpParams, vs: number): [number, number] {
  if (!p.isc) return [p.isrc, p.isnk];
  const { v1, i1, v2, i2 } = p.isc;
  const t = Math.min(1, Math.max(0, (vs - v1) / (v2 - v1)));
  const i = i1 + (i2 - i1) * t;
  return [Math.min(p.isrc, i), Math.min(p.isnk, i)];
}

/** Op-amp output current (into the output node) and supply split, at terminal voltages v. */
function opampCurrents(p: OpAmpParams, v: number[]): number[] {
  const [vinp, vinn, vout, vp, vn, vx] = v;
  const vd = p.cmHi === undefined ? vinp - vinn : cmLimit(p, vinp, vp, vn) - cmLimit(p, vinn, vp, vn);
  const igm = p.imax * Math.tanh((p.gm * vd) / p.imax);
  const mid = (vp + vn) / 2;
  const ir = (vx - mid) / p.r0;
  // Keep X within half a volt of the rails (no wind-up far beyond them).
  const iclamp = (p.kclamp ?? 1e-2) * (softplus(vx - (vp + 0.5), 0.02) - softplus(vn - 0.5 - vx, 0.02));
  const ix = igm - ir - iclamp;
  const raw = (opampTarget(p, v) - vout) / p.rout;
  const [isrc, isnk] = opampLimits(p, vp - vn);
  const iout = raw >= 0 ? isrc * Math.tanh(raw / isrc) : isnk * Math.tanh(raw / isnk);
  const ipos = posPart(iout);
  return [0, 0, -iout, p.iq + ipos, -p.iq - ipos + iout + ix, -ix];
}

/** 555 currents at terminal voltages v (vcc, gnd, trig, thr, cv, rst, out, dis) in state q. */
function timerCurrents(p: TimerParams, v: number[], q: number): number[] {
  const [, gnd, , , , , vout, vdis] = v;
  const high = q === 1;
  const raw = (timerTarget(p, v, q) - vout) / (high ? p.rHigh : p.rLow);
  const iout = p.ilim * Math.tanh(raw / p.ilim);
  const ipos = posPart(iout);
  const idis = (vdis - gnd) * (high ? GMIN : 1 / p.rDis);
  return [ipos, -ipos + iout - idis, 0, 0, 0, 0, -iout, idis];
}

/** Central-difference Jacobian of a smooth current function. */
function numericStamp(f: (v: number[]) => number[], v: number[]): DevStamp {
  const m = v.length;
  const i = f(v);
  const g = new Array<number>(m * m).fill(0);
  const w = v.slice();
  for (let j = 0; j < m; j++) {
    const h = 1e-6 * Math.max(1, Math.abs(v[j]));
    w[j] = v[j] + h;
    const a = f(w);
    w[j] = v[j] - h;
    const b = f(w);
    w[j] = v[j];
    for (let k = 0; k < m; k++) g[k * m + j] = (a[k] - b[k]) / (2 * h);
  }
  return { i, g };
}

/**
 * Currents and Jacobian of a device at terminal voltages v (in `deviceTerms` order). `q` is the
 * logic state of a timer (0 = output low) or a logic IC (logic.ts).
 */
export function deviceStamp(e: Device, v: number[], q = 0): DevStamp {
  switch (e.kind) {
    case 'Q': {
      const [vc, vb, ve] = v;
      const s = e.pol;
      const [ic, ib, dcbe, dcbc, dbbe, dbbc] = bjtCore(e.p, s * (vb - ve), s * (vb - vc));
      const ie = -(ic + ib);
      const debe = -(dcbe + dbbe);
      const debc = -(dcbc + dbbc);
      // Columns vc, vb, ve: d/dvc = −d/dvbc, d/dvb = d/dvbe + d/dvbc, d/dve = −d/dvbe (polarity cancels).
      const row = (dbe: number, dbc: number) => [-dbc, dbe + dbc, -dbe];
      return { i: [s * ic, s * ib, s * ie], g: [...row(dcbe, dcbc), ...row(dbbe, dbbc), ...row(debe, debc)] };
    }
    case 'M': {
      const s = e.pol;
      const [vd, vg, vs] = v.map((x) => s * x);
      const fwd = vd >= vs;
      const [hi, lo] = fwd ? [vd, vs] : [vs, vd];
      const [id, gm, gds] = mosCore(e, vg - lo, hi - lo);
      // Into the higher terminal: id; its derivatives w.r.t. (hi, g, lo): gds, gm, −gm − gds.
      const dHi = [gds, gm, -gm - gds];
      const ih = s * id;
      if (fwd) return { i: [ih, 0, -ih], g: [dHi[0], dHi[1], dHi[2], 0, 0, 0, -dHi[0], -dHi[1], -dHi[2]] };
      // Reversed: drain is the low side. Column order is (d, g, s) = (lo, g, hi).
      return { i: [-ih, 0, ih], g: [-dHi[2], -dHi[1], -dHi[0], 0, 0, 0, dHi[2], dHi[1], dHi[0]] };
    }
    case 'OA':
      return numericStamp((w) => opampCurrents(e.p, w), v);
    case 'T':
      return numericStamp((w) => timerCurrents(e.p, w, q), v);
    case 'G':
      return numericStamp((w) => logicCurrents(e, w, q), v);
  }
}

/** Terminal currents only (readings). */
export function deviceCurrents(e: Device, v: number[], q = 0): number[] {
  if (e.kind === 'OA') return opampCurrents(e.p, v);
  if (e.kind === 'T') return timerCurrents(e.p, v, q);
  if (e.kind === 'G') return logicCurrents(e, v, q);
  return deviceStamp(e, v, q).i;
}

/** 555 comparator signals: [trigger − CV/2, threshold − CV, reset − vReset] (V). */
export function timerSignals(e: ElT, nv: (k: number) => number): [number, number, number] {
  const g = nv(e.gnd);
  const cv = nv(e.cv) - g;
  return [nv(e.trig) - g - cv / 2, nv(e.thr) - g - cv, nv(e.rst) - g - e.p.vReset];
}

/**
 * Next latch state: reset dominates, then trigger (sets), then threshold (clears). `tol` (V): the
 * power-on settling passes a small margin (dc.ts POWER_ON_TOL), so that TRIG = CV/2 = 0 V (both
 * capacitors discharged) sets the latch whatever the rounding and tie offsets (V2.2.0).
 */
export function timerNext(e: ElT, nv: (k: number) => number, q: number, tol = 0): number {
  const [trig, thr, rst] = timerSignals(e, nv);
  if (rst < 0) return 0;
  if (trig <= tol) return 1; // at power-up TRIG and CV are both 0 V: the latch sets
  if (thr > 0) return 0;
  return q;
}
