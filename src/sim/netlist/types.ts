// Electrical netlist data model (V2 Milestone 1). Pure data: no DOM, no store.
//
// Identity: an electrical terminal is (component id, pin id). Both are persisted and stable
// (component ids survive undo / save / load; generators keep pin ids stable), so terminals are
// the stable handle for probes, highlighting and diagnostics. Net indices are NOT stable: they
// belong to one extraction. Net keys are deterministic for a given document.

import type { Point } from '../../types';

/** Stable electrical terminal identity. */
export interface TerminalRef {
  component: string;
  pin: string;
}

/** One electrical net: everything that is conductively the same node. */
export interface Net {
  /** Index in `Netlist.nets` (valid for this extraction only). */
  index: number;
  /**
   * Deterministic display key: the net name when it has one (label or power symbol, e.g. "VOUT",
   * "GND"), else "N(" + the first terminal by reference and pin + ")", e.g. "N(R1.2)".
   */
  key: string;
  /** Names given by net labels and power symbols, sorted (more than one = a diagnostic). */
  names: string[];
  terminals: TerminalRef[];
  /** Ids of the wires, net labels (text ids) and explicit junctions on this net. */
  wires: string[];
  labels: string[];
  junctions: string[];
  /** The net carries a ground symbol (GND). Choosing the simulation reference is Milestone 2. */
  isGround: boolean;
  /** Connected circuit this net belongs to (nets joined through components). */
  island: number;
}

/** Per-component view: every pin of the part and the net it is on. */
export interface ComponentTerminals {
  component: string;
  ref: string;
  symbolId: string;
  /** In `sym.pins` order. */
  pins: { pin: string; name?: string; net: number; at: Point }[];
}

export type Severity = 'error' | 'warning' | 'info';

export type DiagnosticCode =
  | 'pin-on-wire-interior'
  | 'near-miss'
  | 'unconnected-pin'
  | 'unconnected-part'
  | 'open-wire-end'
  | 'floating-wires'
  | 'label-alone'
  | 'label-case'
  | 'multi-name-net'
  | 'pin-pin-contact'
  | 'nc-pin-connected'
  | 'duplicate-ref'
  | 'duplicate-pin-id'
  | 'unresolved-symbol'
  | 'board-topology-unknown'
  // V2 Milestone 2: DC simulation (src/sim/models/compile.ts, src/sim/analyze.ts).
  | 'sim-unsupported'
  | 'sim-value'
  | 'sim-source-shorted'
  | 'sim-source-loop'
  | 'sim-isource-open'
  | 'sim-floating'
  | 'sim-reference'
  | 'sim-no-source'
  | 'sim-power-symbol'
  | 'sim-short-circuit'
  | 'sim-led-overcurrent'
  | 'sim-led-reverse'
  | 'sim-no-convergence'
  | 'sim-wave-dc'
  | 'sim-cap-coupled'
  | 'sim-rating'
  | 'sim-led-colour'
  | 'sim-opamp-unit-unused'
  | 'sim-ic-value'
  | 'sim-comparator-pullup'
  | 'sim-comparator-pins'
  | 'sim-instrument'
  | 'sim-timer-dc'
  | 'sim-logic-floating'
  | 'sim-logic-dc'
  | 'sim-tran-failed';

export interface DiagnosticTarget {
  components?: string[];
  terminals?: TerminalRef[];
  wires?: string[];
  texts?: string[];
  points?: Point[];
  net?: number;
}

export interface Diagnostic {
  code: DiagnosticCode;
  severity: Severity;
  /** Plain-language, student-facing message. */
  message: string;
  /** Suggested fix, when there is an obvious one. */
  hint?: string;
  /** What to highlight / select / zoom to. */
  at: DiagnosticTarget;
  /**
   * An offered repair the user can apply (never applied automatically): restore the built-in
   * symbol `symbol` for these components (an unchanged copy that lost its model).
   */
  fix?: { kind: 'restore-builtin'; symbol: string; components: string[]; label: string };
}

export interface Netlist {
  nets: Net[];
  components: ComponentTerminals[];
  /** terminalKey(t) → net index, for every pin of every resolved component. */
  netOfTerminal: Map<string, number>;
  /** wire id → net index; label (text) id → net index; junction id → net index. */
  netOfWire: Map<string, number>;
  netOfLabel: Map<string, number>;
  netOfJunction: Map<string, number>;
  islandCount: number;
  /** Wire ends that touch nothing (the editor's open-end markers). */
  openEnds: { p: Point; wire: string }[];
  diagnostics: Diagnostic[];
}
