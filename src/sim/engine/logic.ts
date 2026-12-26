// Digital CMOS ICs (V2.2.0): functional logic models with electrical outputs. Pure, DOM-free,
// worker-safe.
//
// A logic IC is ONE element `G` with terminals [vdd, vss, ...inputs, ...outputs]. As with the 555
// latch (devices.ts `T`), its digital state is held fixed during each Newton solve and advanced
// between solves (`logicNext`), so sequential behaviour (edges, counters, registers) never enters
// the Newton iteration. The state is one 32-bit integer per element:
//
//   bit 0          initialised (the input levels below have been sampled once)
//   bits 1 … 8     the last input levels (one bit per input, with hysteresis)
//   bits 9 …       the part's own state (count, flip-flop outputs, shift / storage register)
//
// Inputs draw no current (CMOS: ±0.1 µA max, neglected). A level is decided against a threshold
// relative to VSS: VDD/2 ± 1 % (the midpoint of the datasheets' guaranteed VIL / VIH, with a small
// hysteresis only so that a slowly moving input switches once), or, for the CD4093B Schmitt
// inputs, the datasheet's typical VP / VN interpolated in the supply voltage.
//
// Outputs: driven high = a source from VDD, low = a sink to VSS, each I = Isat·tanh(V/(Ron·Isat))
// with Ron / Isat interpolated in the supply voltage from the family table (catalog.ts, datasheet
// typical values); 'Z' (74HC595 with OE high) = open (GMIN). Propagation delays are not modelled
// (zero-delay logic; a cascade settles within the transient event tolerance).
//
// Power-on (documented assumption): counters, flip-flops and registers start at 0; the input
// levels at switch-on are sampled without being treated as edges (`init`).

import { GMIN } from './constants';

export type LogicPart = 'cd4017' | 'cd4026' | 'cd4013' | 'cd4093' | 'hc595';

/** Output drive at one supply voltage: on-resistance (Ω) and saturation current (A, Infinity = linear). */
export interface DrivePoint {
  v: number;
  ron: number;
  isat: number;
}

/** Schmitt thresholds (CD4093B) at one supply voltage, relative to VSS (V). */
export interface SchmittPoint {
  v: number;
  /** One input switching, the other at VDD. */
  vp: number;
  vn: number;
  /** Both inputs tied together. */
  vpTied: number;
  vnTied: number;
}

export interface LogicParams {
  part: LogicPart;
  src: DrivePoint[];
  snk: DrivePoint[];
  /** Input threshold as a fraction of the supply, and its hysteresis half-width (fraction). */
  vth: number;
  hys: number;
  schmitt?: SchmittPoint[];
  /** CD4093B: gates whose two inputs are on one net (the tied-input thresholds apply). */
  tied?: boolean[];
}

/** Logic IC: terminals vdd, vss, inputs (part order, `LOGIC_PINS`), outputs (part order). */
export interface ElG { kind: 'G'; vdd: number; vss: number; ins: number[]; outs: number[]; p: LogicParams }

/** Model terminal names of each part, in element order (inputs, then outputs). */
export const LOGIC_PINS: Record<LogicPart, { ins: string[]; outs: string[] }> = {
  cd4017: { ins: ['clk', 'inh', 'rst'], outs: ['q0', 'q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8', 'q9', 'co'] },
  cd4026: { ins: ['clk', 'inh', 'rst', 'dei'], outs: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'deo', 'co', 'cu'] },
  cd4013: { ins: ['clk1', 'd1', 'r1', 's1', 'clk2', 'd2', 'r2', 's2'], outs: ['q1', 'nq1', 'q2', 'nq2'] },
  cd4093: { ins: ['a1', 'b1', 'a2', 'b2', 'a3', 'b3', 'a4', 'b4'], outs: ['y1', 'y2', 'y3', 'y4'] },
  hc595: { ins: ['ser', 'srclk', 'rclk', 'srclr', 'oe'], outs: ['qa', 'qb', 'qc', 'qd', 'qe', 'qf', 'qg', 'qh', 'qh2'] },
};

/**
 * CD4026B segment outputs (a … g) per digit, from the datasheet's display figure (TI / Harris
 * CD4026B, Fig. "Segment display"): 6 with segment a, 9 with segment d (the tailed forms).
 */
export const SEGMENTS: readonly string[] = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
const SEG_BITS = SEGMENTS.map((s) => [...'abcdefg'].reduce((m, ch, k) => (s.includes(ch) ? m | (1 << k) : m), 0));

const INIT = 1;
const inBit = (k: number) => 1 << (1 + k);
const STATE = 9;
/** Part state stored above the input bits. */
export const logicState = (s: number) => s >>> STATE;
const withState = (s: number, st: number) => (s & ((1 << STATE) - 1)) | (st << STATE);

/** Input level k (0 / 1) recorded in state s. */
export const inputLevel = (s: number, k: number) => ((s & inBit(k)) !== 0 ? 1 : 0);

function interp<T extends { v: number }>(table: T[], v: number, key: keyof T): number {
  if (v <= table[0].v) return table[0][key] as number;
  for (let k = 1; k < table.length; k++) {
    if (v <= table[k].v) {
      const a = table[k - 1];
      const b = table[k];
      const f = (v - a.v) / (b.v - a.v);
      return (a[key] as number) + ((b[key] as number) - (a[key] as number)) * f;
    }
  }
  return table[table.length - 1][key] as number;
}

/** Threshold of input k (V above VSS) given its present level, at supply span vs. */
export function inputThreshold(p: LogicParams, k: number, level: number, vs: number): number {
  if (p.schmitt) {
    const tied = p.tied?.[k >> 1] ?? false;
    return level ? interp(p.schmitt, vs, tied ? 'vnTied' : 'vn') : interp(p.schmitt, vs, tied ? 'vpTied' : 'vp');
  }
  return vs * (p.vth + (level ? -p.hys : p.hys));
}

/** Signal of every input (V) against the threshold for its present level; its sign gives the level. */
export function logicSignals(e: ElG, nv: (k: number) => number, s: number): number[] {
  const vss = nv(e.vss);
  const vs = nv(e.vdd) - vss;
  return e.ins.map((n, k) => {
    return nv(n) - vss - inputThreshold(e.p, k, inputLevel(s, k), vs);
  });
}

/**
 * Next state from the input voltages. `init`: sample the levels without edges (power-on and an
 * element seen for the first time); asynchronous inputs (reset, set, clear) act in every case.
 */
export function logicNext(e: ElG, nv: (k: number) => number, s: number, init = false): number {
  const sig = logicSignals(e, nv, s);
  const first = init || (s & INIT) === 0;
  // High strictly above the rising threshold; stays high down to (and at) the falling one.
  const lv = sig.map((x, k) => ((s & INIT) !== 0 && inputLevel(s, k) ? (x >= 0 ? 1 : 0) : x > 0 ? 1 : 0));
  const prev = (k: number) => (first ? lv[k] : inputLevel(s, k));
  const rise = (k: number) => !first && prev(k) === 0 && lv[k] === 1;
  let st = (s & INIT) === 0 ? 0 : logicState(s);
  switch (e.p.part) {
    case 'cd4017':
    case 'cd4026': {
      // Clock and inhibit: the counter advances when (CLOCK AND NOT INHIBIT) goes high, i.e. on a
      // rising clock with inhibit low, or inhibit falling while the clock is high. RESET high clears.
      const [clk, inh, rst] = [0, 1, 2];
      const gate = (c: number, i: number) => c === 1 && i === 0;
      if (lv[rst]) st = 0;
      else if (!first && !gate(prev(clk), prev(inh)) && gate(lv[clk], lv[inh])) st = (st + 1) % 10;
      break;
    }
    case 'cd4013': {
      // Per flip-flop: SET / RESET asynchronous (both high: Q = Q̄ = 1, the stored bit is kept);
      // else D is copied on the rising clock edge.
      for (let f = 0; f < 2; f++) {
        const [clk, d, r, sset] = [4 * f, 4 * f + 1, 4 * f + 2, 4 * f + 3];
        const bit = 1 << f;
        if (lv[sset] && !lv[r]) st |= bit;
        else if (lv[r] && !lv[sset]) st &= ~bit;
        else if (!lv[r] && !lv[sset] && rise(clk)) st = lv[d] ? st | bit : st & ~bit;
      }
      break;
    }
    case 'cd4093':
      st = 0; // combinational: the outputs follow the input levels
      break;
    case 'hc595': {
      // SRCLR low clears the shift register; a rising SRCLK shifts (QA ← SER); a rising RCLK copies
      // the shift register into the storage register (with both clocks rising together the storage
      // register gets the value before the shift: datasheet, "one clock pulse ahead").
      const [ser, srclk, rclk, srclr] = [0, 1, 2, 3];
      let sh = st & 0xff;
      let sto = (st >>> 8) & 0xff;
      if (!lv[srclr]) sh = 0;
      if (rise(rclk)) sto = sh;
      if (lv[srclr] && rise(srclk)) sh = ((sh << 1) | lv[ser]) & 0xff;
      st = sh | (sto << 8);
      break;
    }
  }
  let out = INIT;
  lv.forEach((l, k) => {
    if (l) out |= inBit(k);
  });
  return withState(out, st);
}

/** Output drive per output in state s: 1 = high, 0 = low, 2 = off (high impedance). */
export function logicOutputs(p: LogicParams, s: number): number[] {
  const st = logicState(s);
  const lv = (k: number) => inputLevel(s, k);
  switch (p.part) {
    case 'cd4017': {
      const n = st % 10;
      return [...Array.from({ length: 10 }, (_, k) => (k === n ? 1 : 0)), n < 5 ? 1 : 0];
    }
    case 'cd4026': {
      const n = st % 10;
      const seg = SEG_BITS[n];
      const en = lv(3);
      return [...Array.from({ length: 7 }, (_, k) => (en && seg & (1 << k) ? 1 : 0)), en, n < 5 ? 1 : 0, seg & 4 ? 1 : 0];
    }
    case 'cd4013': {
      const out: number[] = [];
      for (let f = 0; f < 2; f++) {
        const both = lv(4 * f + 2) && lv(4 * f + 3);
        const q = (st >> f) & 1;
        out.push(both ? 1 : q, both ? 1 : 1 - q);
      }
      return out;
    }
    case 'cd4093':
      return [0, 1, 2, 3].map((g) => (lv(2 * g) && lv(2 * g + 1) ? 0 : 1));
    case 'hc595': {
      const sto = (st >>> 8) & 0xff;
      const oe = lv(4);
      return [...Array.from({ length: 8 }, (_, k) => (oe ? 2 : (sto >> k) & 1)), (st >> 7) & 1];
    }
  }
}

/** Output source / sink current (A) at a voltage drop dv across the driver, at supply span vs. */
export function driveCurrent(table: DrivePoint[], vs: number, dv: number): number {
  const ron = interp(table, vs, 'ron');
  const isat = interp(table, vs, 'isat');
  return Number.isFinite(isat) ? isat * Math.tanh(dv / (ron * isat)) : dv / ron;
}

/** Terminal currents (into each terminal, `logicTerms` order) at terminal voltages v in state s. */
export function logicCurrents(e: ElG, v: number[], s: number): number[] {
  const p = e.p;
  const vdd = v[0];
  const vss = v[1];
  const vs = vdd - vss;
  const ni = e.ins.length;
  const out = new Array<number>(v.length).fill(0);
  const drive = logicOutputs(p, s);
  drive.forEach((d, k) => {
    const t = 2 + ni + k;
    const vo = v[t];
    if (d === 1) {
      const i = driveCurrent(p.src, vs, vdd - vo); // flows out of the output pin, drawn from VDD
      out[t] -= i;
      out[0] += i;
    } else if (d === 0) {
      const i = driveCurrent(p.snk, vs, vo - vss); // flows into the output pin, returned to VSS
      out[t] += i;
      out[1] -= i;
    } else {
      const i = GMIN * (vo - vss);
      out[t] += i;
      out[1] -= i;
    }
  });
  return out;
}

export const logicTerms = (e: ElG) => [e.vdd, e.vss, ...e.ins, ...e.outs];

/**
 * Newton limiting of the output drivers (as the 555's): for each output driven high / low with a
 * saturating driver, the rail it drives towards and the width of the driver's linear window
 * (Ron·Isat, V); null for an output that is off or linear (74HC). dc.ts moves the voltage drop at
 * which each driver is linearised by at most twice this window per iteration.
 */
export function logicDriveWindows(p: LogicParams, s: number, vdd: number, vss: number): ([number, number] | null)[] {
  const vs = vdd - vss;
  return logicOutputs(p, s).map((d) => {
    if (d === 2) return null;
    const t = d === 1 ? p.src : p.snk;
    const isat = interp(t, vs, 'isat');
    if (!Number.isFinite(isat)) return null;
    return [d === 1 ? vdd : vss, interp(t, vs, 'ron') * isat];
  });
}
