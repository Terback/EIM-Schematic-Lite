// Simulation engine and component-model interfaces (V2). TYPES ONLY: Milestone 1 implements no
// solver and no models. These contracts are fixed now so Milestone 2 (DC, MNA in a Web Worker)
// and a future ngspice-WASM backend plug in without changing the editor.
// See docs/v2/SIMULATION_DESIGN.md §6–§10.

import type { Diagnostic } from '../netlist/types';

/**
 * How trustworthy a model is, shown to the user with every result that depends on it:
 *  - 'ideal':        an educational textbook model (ideal source, linear resistor, Shockley diode
 *                    with stated parameters). Correct physics, not a specific product.
 *  - 'eim-instrument': an idealized functional model of an EIM product (MEGO, VEGO, Zoolark). Its
 *                    ranges, terminals and interaction come from the official documentation; no
 *                    hardware non-idealities (internal circuitry, ripple, ADC error, fuses …).
 */
export type ModelFidelity = 'ideal' | 'eim-instrument';

/** Electrical model of a symbol (future `SymbolDef.sim`). Absent = not simulated (reported). */
export interface SimBinding {
  model: string;
  /** Model terminal → symbol pin id. */
  pins: Record<string, string>;
  params?: Record<string, number | string>;
  /** Pins joined inside the part (e.g. instrument GND contacts, breadboard strips). */
  internal?: string[][];
}

export type ParamValue = number | string | boolean;

export interface ParamSpec {
  key: string;
  unit: string;
  from: 'value' | 'config' | 'control' | 'fixed';
  min?: number;
  max?: number;
}

/** One element of a compiled circuit (serialisable; crosses the worker boundary). */
export interface ElementSpec {
  /** Component id (stable). */
  id: string;
  model: string;
  /** Model terminal → circuit node index. */
  nodes: Record<string, number>;
  params: Record<string, ParamValue>;
}

export interface CircuitSpec {
  nodeCount: number;
  /** Net keys, for messages. */
  nodeKeys: string[];
  islands: { nodes: number[]; reference: number; referenceReason: 'gnd' | 'source-negative' | 'lowest' }[];
  elements: ElementSpec[];
}

export interface ParamChange {
  element: string;
  key: string;
  value: ParamValue;
}

export interface OpResult {
  ok: boolean;
  nodeVoltages: Float64Array;
  /** Element id → named outputs (current, power, brightness, reading …). */
  outputs: Record<string, Record<string, number>>;
  diagnostics: Diagnostic[];
  stats: { iterations: number; strategy: 'newton' | 'gmin' | 'source'; ms: number };
}

/** Stamping target for the MNA backend (implemented in Milestone 2). */
export interface Stamp {
  conductance(a: number, b: number, g: number): void;
  current(a: number, b: number, i: number): void;
  /** Adds an MNA branch row / column; returns its index. */
  branch(): number;
  matrix(row: number, col: number, v: number): void;
  rhs(row: number, v: number): void;
}

export interface Device {
  stampStatic?(m: Stamp): void;
  stampNonlinear?(m: Stamp, x: Float64Array): void;
  limit?(xNew: Float64Array, xOld: Float64Array): boolean;
  updateMode?(x: Float64Array): boolean;
  outputs(x: Float64Array): Record<string, number>;
  set?(key: string, value: ParamValue): 'restamp' | 'reload';
  ratings?(out: Record<string, number>): Diagnostic[];
}

export interface ModelDef {
  id: string;
  fidelity: ModelFidelity;
  terminals: readonly string[];
  params: ParamSpec[];
  /** Parse and validate one instance; an error is reported, never replaced by a default. */
  parse(input: { value: string; config?: Record<string, unknown>; fixed?: Record<string, ParamValue> }):
    | { params: Record<string, ParamValue> }
    | { error: string; hint?: string };
  create(spec: ElementSpec): Device;
  /** Future ngspice backend: SPICE card(s) for this element. */
  toSpice?(spec: ElementSpec, node: (terminal: string) => string): string[];
}

/** Replaceable solver backend (ours: 'mna'; future: 'ngspice'). */
export interface SimBackend {
  readonly id: 'mna' | 'ngspice';
  load(c: CircuitSpec): { diagnostics: Diagnostic[] };
  update(changes: ParamChange[]): void;
  operatingPoint(): OpResult;
  dispose(): void;
}
