// DC simulation results (V2 Milestone 2). Pure: compile → solve → readings + diagnostics.
//
// Readings are runtime state only: never written to the document, history, autosave or exports
// (design §17 D8 / D17). Probes and hover read them through `netVoltage` / `partReading`.

import type { SchematicDoc } from '../types';
import type { GetSym } from '../editor/tools/docOps';
import { solveDc, type DcSolution, type Strategy } from './engine/dc';
import { compileDc, NET_FLOATING, NET_OFF, type Compiled, type PartModel, type SimRuntime } from './models/compile';
import { LED_IF, LED_MAX, LED_MAX_REVERSE, SEG7_IF, SEG7_MAX } from './models/catalog';
import { formatSi } from './models/values';
import { extractNetlist } from './netlist/extract';
import type { Diagnostic, Netlist } from './netlist/types';
import { terminalKey } from './netlist/identity';
import { deviceRatings, deviceState } from './deviceReadings';
import { instRatings, instReading, type InstReading } from './instrumentReadings';

/** A source delivering more than this is reported as a short circuit. */
export const SHORT_CIRCUIT_A = 10;

export type ReadingState = 'ok' | 'floating' | 'off' | 'failed';

export interface PartReading {
  state: ReadingState;
  model: string;
  /** Voltage across main[0] → main[1] (V). */
  v?: number;
  /** Current into main[0] through the part (A). Sources: current delivered out of + (vdc) / out of the arrow end (idc). */
  i?: number;
  /** Current into each pin (A). */
  pinI?: Record<string, number>;
  /** LEDs: 0 … 1 (current / 20 mA, clamped). */
  brightness?: number;
  /** Seven-segment displays: brightness of each segment, 0 … 1 (current / 10 mA, clamped). */
  segments?: Record<string, number>;
  state2?: string;
  /** EIM instruments (Milestone 5): what they show. */
  inst?: InstReading;
}

export interface SimResult {
  ok: boolean;
  /** Per net index: voltage (V); NaN when there is no value (see netState). */
  netV: Float64Array;
  netState: ReadingState[];
  parts: Map<string, PartReading>;
  diagnostics: Diagnostic[];
  stats: { iterations: number; strategy: Strategy | 'none'; nodes: number; elements: number };
  /** Solver node voltages by node key (warm start for the next run). */
  warm: Map<string, number>;
  /**
   * Logic IC states by component id (V2.2.0): the next interactive DC solve starts from them, so a
   * counter keeps its count between button presses. Runtime only, never saved.
   */
  digital?: Map<string, number>;
}

const SEVERITY_RANK = { error: 0, warning: 1, info: 2 } as const;

/** Initial guess for `compiled` from a previous result (by stable node key). */
export function warmStart(compiled: Compiled, warm?: Map<string, number>): Float64Array | undefined {
  if (!warm?.size) return undefined;
  const x = new Float64Array(compiled.nodeKeys.length);
  compiled.nodeKeys.forEach((k, i) => (x[i] = warm.get(k) ?? 0));
  return x;
}

/**
 * Logic states for `compiled` from a previous result (by component id), or undefined for a
 * power-on start (no previous logic state: inputs are sampled without edges).
 */
export function logicStart(compiled: Compiled, digital?: Map<string, number>): Int32Array | undefined {
  if (!digital?.size) return undefined;
  const logic = new Int32Array(compiled.circuit.elements.length);
  for (const pm of compiled.parts.values()) {
    const s = digital.get(pm.component);
    if (pm.logicEl !== undefined && s !== undefined) logic[pm.logicEl] = s;
  }
  return logic;
}

/** Combine a compiled circuit with its solution. */
export function finishDc(nl: Netlist, compiled: Compiled, sol: DcSolution | null): SimResult {
  const diagnostics = [...compiled.diagnostics];
  const nets = nl.nets;
  const netV = new Float64Array(nets.length).fill(NaN);
  const netState: ReadingState[] = new Array(nets.length).fill('off');
  const failed = !!sol && !sol.ok;
  const v = (node: number) => (node === -1 ? 0 : node >= 0 && sol?.ok ? sol.v[node] : NaN);
  for (let k = 0; k < nets.length; k++) {
    const node = compiled.nodeOfNet[k];
    if (node === NET_OFF) continue;
    if (node === NET_FLOATING) netState[k] = 'floating';
    else if (failed) netState[k] = 'failed';
    else {
      netState[k] = 'ok';
      netV[k] = v(node);
    }
  }
  if (sol?.ok && sol.oscillating) {
    const timers = [...compiled.parts.values()].filter((pm) => pm.timer);
    const logic = [...compiled.parts.values()].filter((pm) => pm.logic);
    if (!timers.length && logic.length) {
      diagnostics.push({
        code: 'sim-logic-dc',
        severity: 'info',
        message: `The logic of ${logic.map((pm) => pm.name).join(', ')} has no steady state at DC (an oscillator): the values are one moment of the cycle.`,
        hint: 'Switch the analysis to Transient to see it run.',
        at: { components: logic.map((pm) => pm.component) },
      });
    }
  }
  if (sol?.ok && sol.oscillating && [...compiled.parts.values()].some((pm) => pm.timer)) {
    const timers = [...compiled.parts.values()].filter((pm) => pm.timer);
    diagnostics.push({
      code: 'sim-timer-dc',
      severity: 'info',
      message: `${timers.map((pm) => pm.name).join(', ')} ${timers.length === 1 ? 'oscillates' : 'oscillate'}: a DC analysis has no steady state to show (the values are one moment of the cycle).`,
      hint: 'Switch the analysis to Transient to see the oscillation.',
      at: { components: timers.map((pm) => pm.component) },
    });
  }
  if (failed) {
    diagnostics.push({
      code: 'sim-no-convergence',
      severity: 'error',
      message: `The simulation did not find a solution (${sol!.error ?? 'no convergence'}). No values are shown.`,
      hint: 'Check for unusual values (very large or very small), or simplify the circuit to find the cause.',
      at: {},
    });
  }

  const parts = new Map<string, PartReading>();
  for (const pm of compiled.parts.values()) {
    const r = reading(pm, netV, netState, sol);
    parts.set(pm.component, r);
    if (r.state !== 'ok') continue;
    checkRatings(pm, r, diagnostics, netV);
  }
  diagnostics.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);

  const warm = new Map<string, number>();
  if (sol?.ok) compiled.nodeKeys.forEach((k, i) => warm.set(k, sol.v[i]));
  const digital = new Map<string, number>();
  if (sol?.ok && sol.logic) for (const pm of compiled.parts.values()) if (pm.logicEl !== undefined) digital.set(pm.component, sol.logic[pm.logicEl]);
  return {
    ok: !failed,
    netV,
    netState,
    parts,
    diagnostics,
    stats: { iterations: sol?.iterations ?? 0, strategy: sol ? sol.strategy : 'none', nodes: compiled.circuit.nodeCount, elements: compiled.circuit.elements.length },
    warm,
    ...(digital.size ? { digital } : {}),
  };
}

function reading(pm: PartModel, netV: Float64Array, netState: ReadingState[], sol: DcSolution | null): PartReading {
  const pins = (pm.used ?? Object.keys(pm.pinNet)).map((p) => pm.pinNet[p]);
  const st = pins.map((n) => netState[n]);
  const state: ReadingState = pm.status === 'floating' || st.includes('floating') ? 'floating' : st.includes('failed') ? 'failed' : st.every((s) => s === 'ok') ? 'ok' : 'off';
  const r: PartReading = { state, model: pm.model, state2: pm.state };
  if (state !== 'ok' || !sol?.ok) return r;
  const pinI: Record<string, number> = {};
  for (const [pin, list] of Object.entries(pm.pinCurrent)) pinI[pin] = list.reduce((s, x) => s + x.sign * sol.i[x.el], 0);
  r.pinI = pinI;
  if (pm.main) {
    const [a, b] = pm.main;
    r.v = netV[pm.pinNet[a]] - netV[pm.pinNet[b]];
    r.i = pinI[a] ?? 0;
    // A voltage source delivers current out of its + terminal: report that (positive = delivering).
    if (pm.source?.kind === 'V') r.i = -(pinI[a] ?? 0);
    if (pm.source?.kind === 'I') r.i = pm.source.value;
  }
  if (pm.inst) {
    const ir = instReading(pm, (n) => netV[n], (el) => sol.i[el]);
    if (ir) {
      r.inst = ir;
      if (ir.mego) r.i = ir.mego.i;
    }
  }
  if (pm.led && r.i !== undefined) r.brightness = Math.max(0, Math.min(1, r.i / LED_IF));
  if (pm.segments) r.segments = Object.fromEntries(Object.entries(pm.segments).map(([sg, el]) => [sg, Math.max(0, Math.min(1, sol.i[el] / SEG7_IF))]));
  if (pm.terms) {
    const tv = termV(pm, netV);
    const ti = (t: string) => pinI[pm.terms![t]] ?? 0;
    r.state2 = deviceState(pm, tv, ti) ?? r.state2;
    if ((pm.timer || pm.logic) && sol.oscillating) r.state2 = 'oscillating (see Transient)';
  }
  return r;
}

/** Terminal voltage reader of a device from net voltages. */
export function termV(pm: PartModel, netV: ArrayLike<number>) {
  return (t: string) => netV[pm.pinNet[pm.terms![t]]];
}

function checkRatings(pm: PartModel, r: PartReading, out: Diagnostic[], netV?: Float64Array) {
  if (r.inst) {
    for (const h of instRatings(pm, r.inst)) out.push({ code: 'sim-rating', severity: 'warning', message: h.message(''), hint: h.hint, at: { components: [pm.component] } });
  }
  if (pm.terms && netV && r.pinI) {
    const pinI = r.pinI;
    for (const h of deviceRatings(pm, termV(pm, netV), (t) => pinI[pm.terms![t]] ?? 0)) {
      out.push({ code: 'sim-rating', severity: 'warning', message: h.message(''), hint: h.hint, at: { components: [pm.component] } });
    }
  }
  if (pm.segments && r.pinI) {
    for (const sg of Object.keys(pm.segments)) {
      const i = r.pinI[pm.terms![sg]] ?? 0;
      if (i > SEG7_MAX) {
        out.push({
          code: 'sim-led-overcurrent',
          severity: 'warning',
          message: `${pm.name} segment ${sg} carries ${formatSi(i, 'A', 3)}, more than the display's 30 mA per segment maximum: a real display would be damaged.`,
          hint: 'Each segment needs its own series resistor: R = (supply − 1.9 V) / 10 mA.',
          at: { components: [pm.component] },
        });
      }
    }
  }
  if (pm.source?.kind === 'V' && r.i !== undefined && Math.abs(r.i) > SHORT_CIRCUIT_A) {
    out.push({
      code: 'sim-short-circuit',
      severity: 'error',
      message: `${pm.name} is short-circuited: it would deliver ${formatSi(Math.abs(r.i), 'A')}.`,
      hint: 'A closed switch, an inductor or a very small resistance connects its terminals almost directly. Add a resistor in series.',
      at: { components: [pm.component] },
    });
  }
  if (pm.led && r.i !== undefined && r.v !== undefined) {
    if (r.i > LED_MAX) {
      out.push({
        code: 'sim-led-overcurrent',
        severity: 'warning',
        message: `${pm.name} carries ${formatSi(r.i, 'A', 3)}, more than a typical LED's 30 mA maximum: a real LED would be damaged.`,
        hint: 'Add a series resistor, or increase it: R = (supply − LED voltage) / 20 mA.',
        at: { components: [pm.component] },
      });
    }
    if (-r.v > LED_MAX_REVERSE) {
      out.push({
        code: 'sim-led-reverse',
        severity: 'warning',
        message: `${pm.name} has ${formatSi(-r.v, 'V', 3)} in reverse, more than a typical LED's 5 V limit.`,
        hint: 'Check the LED direction: current flows from the anode (A) to the cathode (K).',
        at: { components: [pm.component] },
      });
    }
  }
}

/** Run the whole DC simulation synchronously (tests, and the in-process fallback). */
export function simulateDc(doc: SchematicDoc, getSym: GetSym, rt: SimRuntime = {}, opts: { nl?: Netlist; warm?: Map<string, number>; digital?: Map<string, number> } = {}): SimResult & { nl: Netlist; compiled: Compiled } {
  const nl = opts.nl ?? extractNetlist(doc, getSym);
  const compiled = compileDc(doc, getSym, nl, rt);
  const sol = compiled.active ? solveDc(compiled.circuit, { x0: warmStart(compiled, opts.warm), logic: logicStart(compiled, opts.digital) }) : null;
  return { ...finishDc(nl, compiled, sol), nl, compiled };
}

/** Voltage of the net a terminal is on (NaN when it has no value). */
export function terminalVoltage(nl: Netlist, res: SimResult, component: string, pin: string): { v: number; state: ReadingState } {
  const net = nl.netOfTerminal.get(terminalKey({ component, pin }));
  if (net === undefined) return { v: NaN, state: 'off' };
  return { v: res.netV[net], state: res.netState[net] };
}
