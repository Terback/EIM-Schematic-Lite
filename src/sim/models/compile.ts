// Document → DC circuit (V2 Milestone 2). Pure: no DOM, no store.
//
// Turns the electrical netlist (src/sim/netlist) and the component values into solver primitives
// (src/sim/engine/dc.ts). Every decision that would otherwise be a guess is a diagnostic instead.
//
// Scope of an error: a CLUSTER = parts joined through nets other than GND. Circuits that share only
// the ground net are independent at DC (GND is the fixed 0 V reference), so a problem in one of
// them never stops the others:
//  - a connected part without a model, or with a value that cannot be read, stops its cluster;
//  - a source shorted by a wire, a loop of voltage sources, or a current source with no path stop
//    their cluster (found before solving);
//  - each COUPLED group (nets joined through conducting parts or capacitors) needs a reference:
//    GND, else the − terminal of a voltage source (reported), else it is floating (reported, no
//    values shown). Inside it, a DC group joined to the reference only through capacitors (series
//    capacitors, a capacitive divider, a floating source behind a coupling capacitor) is solved
//    with charge conservation from uncharged capacitors (`DcCircuit.charge`, reported as info).
//
// Models (all fidelity 'ideal'):
//   resistor       R = value (> 0)
//   potentiometer  pin 1 – wiper – pin 2, wiper position config.wiper % from pin 1 (default 50)
//   switch / pushbutton / spdt  closed = R_ON, open = nothing
//   capacitor      C (open at DC)                          inductor  L (R_ON at DC)
//   diode / zener / led  Shockley junction + series resistance (catalog.ts)
//   vdc / idc      ideal sources
//   vsine / vsquare / vtriangle / vpulse  ideal waveform voltage sources (waves.ts; value at t = 0 at DC)
// Milestone 4 (engine/devices.ts, parameters in catalog.ts; all simplified educational models):
//   npn / pnp      Gummel–Poon DC core + RB / RC / RE
//   nmos / pmos    square law (Vto, Kp, λ, mtriode) + Rd / Rs + body diode where the model has one
//   opamp          behavioural op-amp with explicit supply pins (gain, GBW, slew, swing, current limits)
//   timer          555: CV divider 3 × 5 kΩ, comparators, latch (logic state), output stage, discharge
// V2.2.0 (engine/logic.ts, parameters in catalog.ts):
//   logic          CD4017B / CD4026B / CD4013B / CD4093B / SN74HC595: functional logic with a state
//                  held between solves, supply-dependent output drivers; every input must be
//                  connected and must not float (CMOS)
//   seg7           common-cathode seven-segment display: one LED junction per segment

import { batteryPackOf } from '../../library/breadboard/battery';
import type { ComponentInstance, MeasurementMode, SchematicDoc, SimBinding, SymbolDef } from '../../types';
import { MEGO_DUAL_MAX_V, resolveConfig } from '../../editor/instruments';
import { physicalModel } from './physical';
import { dualChannelKey, instrumentBinding, megoDualVoltages, megoVoltage, vegoJack, VEGO_JACK_NAME, VEGO_TEST_V, zoolarkWave, ZOOLARK_SCOPE_R, ZOOLARK_SUPPLIES } from './instruments';
import type { GetSym } from '../../editor/tools/docOps';
import { BUILTIN_BY_ID } from '../../library/builtin/symbols';
import { isBreadboard } from '../../library/breadboard';
import type { ChargeRow, DcCircuit, Element } from '../engine/dc';
import type { Diagnostic, Netlist } from '../netlist/types';
import { naturalCompare, partName } from '../netlist/identity';
import { isGroundSymbol, powerName } from '../netlist/extract';
import { parseValue, type Unit } from './values';
import { builtinTwin } from './recover';
import {
  bjtModel, comparatorModel, diodeModel, ledColour, ledHexColour, ledParams, LED_VF, mosModel, opampModel, OPAMP_CCOMP, OPAMP_ROUT, partKey, timerModel, TIMER_DIVIDER, zenerModel,
  logicModel, CMOS4000_SNK, CMOS4000_SRC, CD4093_SCHMITT, HC_SNK, HC_SRC, LOGIC_HYS, LOGIC_VTH, SEG7_SEGMENTS, seg7Params,
  type BjtModel, type ComparatorModel, type DiodeParams, type LogicModel, type MosModel, type OpAmpModel, type TimerModel,
} from './catalog';
import { LOGIC_PINS } from '../engine/logic';
import { deviceLinks, deviceTerms, isDevice, mapDevice } from '../engine/devices';
import { resolveWave, waveValue, WAVE_MODELS, type Wave } from './waves';

/** Disjoint sets over 0 … n − 1. */
class IntSets {
  private p: Int32Array;
  constructor(n: number) {
    this.p = Int32Array.from({ length: n }, (_, i) => i);
  }
  find(k: number): number {
    while (this.p[k] !== k) {
      this.p[k] = this.p[this.p[k]];
      k = this.p[k];
    }
    return k;
  }
  union(a: number, b: number) {
    this.p[this.find(a)] = this.find(b);
  }
}

/** Resistance of a closed switch / an inductor at DC. Small enough to be invisible in readings. */
export const R_ON = 1e-3;

/** Runtime inputs that are not document data (design §17 D8). */
export interface SimRuntime {
  /** Push buttons held down (component ids). */
  pressed?: ReadonlySet<string>;
  /** Instruments switched off (MEGO power button; component ids). Default: on. */
  off?: ReadonlySet<string>;
  /**
   * The analysis the circuit is compiled for (default 'dc'). Transient allows a current source
   * whose path closes through a capacitor (it charges it), which has no DC operating point.
   */
  analysis?: 'dc' | 'tran';
}

/** How a net is simulated. */
export const NET_OFF = -2; // not simulated (no source, unsupported part, error, or nothing on it)
export const NET_FLOATING = -3; // in a simulated circuit but no DC path to a reference

export type PartStatus = 'ok' | 'floating';

export interface PartModel {
  component: string;
  name: string;
  model: string;
  status: PartStatus;
  /** Pin id → net index. */
  pinNet: Record<string, number>;
  /** Current INTO the part through each pin = Σ sign × element current. */
  pinCurrent: Record<string, { el: number; sign: 1 | -1 }[]>;
  /** The two pins the part's voltage / current is read across (first = +, current flows in there). */
  main?: [string, string];
  /** Diode-like parts: the junction element. */
  junction?: number;
  /** Human-readable state, e.g. "closed", "common → 3", "wiper 30 %". */
  state?: string;
  led?: { colour: string };
  /** Milestone 4 devices: their model (state text, ratings) and, for timers, the element index. */
  bjt?: BjtModel;
  mos?: MosModel;
  opamp?: OpAmpModel;
  /** Comparators (LM311): the model (state text, ratings). */
  comparator?: ComparatorModel;
  /** Dual op-amp packages: the amplifiers in use (readings and ratings per amplifier). */
  units?: OpAmpUnit[];
  timer?: TimerModel;
  timerEl?: number;
  /** Logic ICs (V2.2.0): the model and the element index (its state is carried between solves). */
  logic?: LogicModel;
  logicEl?: number;
  /** Seven-segment display: the junction element of each segment (a … g, dp). */
  segments?: Record<string, number>;
  /** Model terminal → pin id (devices). */
  terms?: Record<string, string>;
  /** Sources: the set value (V or A; waveform sources: the value at t = 0). */
  source?: { kind: 'V' | 'I'; value: number };
  /** Waveform sources. */
  wave?: Wave;
  /** Pins whose nets decide whether the part has readings (instruments: the terminals in use). */
  used?: string[];
  /** Milestone 5: EIM instruments (idealized functional models). */
  inst?: InstModel;
}

/** An instrument's model state; `el` = its element indices by role (remapped with the circuit). */
export interface InstModel {
  kind: 'mego' | 'mego-dual' | 'vego' | 'zoolark';
  el: Record<string, number>;
  /** Model terminal → pin id. */
  pins: Record<string, string>;
  /** MEGO: power on and the set voltage. */
  on?: boolean;
  v?: number;
  /** MEGO Dual: each channel's power and set voltage (negative ≤ 0). */
  dual?: { pos: { on: boolean; v: number }; neg: { on: boolean; v: number } };
  /** VEGO: mode, the red jack it uses, and whether an Ω measurement found the circuit powered. */
  mode?: MeasurementMode;
  jack?: 'a10' | 'v';
  powered?: boolean;
  /** Zoolark: oscilloscope channels in use. */
  ch?: ('ch1' | 'ch2')[];
}

export interface Compiled {
  circuit: DcCircuit;
  /** Per net index: node ≥ 0, −1 = reference (0 V), NET_OFF or NET_FLOATING. */
  nodeOfNet: Int32Array;
  /** Stable key of every solver node (net key, or "<net key>#<part>" for inner nodes): warm start. */
  nodeKeys: string[];
  /** Simulated parts only. */
  parts: Map<string, PartModel>;
  /** Per element: the component it belongs to. */
  owner: string[];
  diagnostics: Diagnostic[];
  /** Anything to solve at all. */
  active: boolean;
}

/** An IC drawn with the IC Builder (or a Standard Library IC whose pins were edited): no model. */
const customIc = (sym: SymbolDef) => !!sym.ic && !BUILTIN_BY_ID[sym.id] && !sym.official;
/** The built-in IC a custom IC is an unchanged copy of (offered for restoring, never automatic). */
const twinOf = (sym: SymbolDef) => (customIc(sym) ? builtinTwin(sym) : null);

/** The electrical model of a symbol: its own `sim`, else the built-in definition with the same id and pins. */
export function simBindingOf(sym: SymbolDef, c?: ComponentInstance): SimBinding | undefined {
  if (sym.sim) return sym.sim;
  if (sym.instrument) return instrumentBinding(sym);
  const phys = physicalModel(sym, c);
  if (phys) return phys.binding;
  const b = BUILTIN_BY_ID[sym.id]?.sim;
  if (!b) return undefined;
  const pins = new Set(sym.pins.map((p) => p.id));
  return Object.values(b.pins).every((p) => pins.has(p)) ? b : undefined;
}

/** Voltage-source models (terminals p, n). */
const V_MODELS = new Set(['vdc', ...Object.keys(WAVE_MODELS)]);
const SOURCE_MODELS = new Set([...V_MODELS, 'idc']);
const KNOWN_MODELS = new Set(['resistor', 'potentiometer', 'capacitor', 'inductor', 'diode', 'zener', 'led', 'switch', 'pushbutton', 'spdt', 'slide', 'idc', ...V_MODELS, 'npn', 'pnp', 'nmos', 'pmos', 'opamp', 'opamp2', 'comparator', 'timer', 'mego', 'mego-dual', 'vego', 'zoolark', 'logic', 'seg7']);
/** Units of a dual op-amp package (model 'opamp2'): unit u uses terminals inp<u>, inn<u>, out<u> and the shared vp / vn. */
export const OPAMP_UNITS = ['A', 'B'] as const;
export type OpAmpUnit = (typeof OPAMP_UNITS)[number];
/** A dual package's terminal for a single op-amp's terminal in unit u (supplies are shared). */
export const unitTerm = (t: string, u: OpAmpUnit) => (t === 'vp' || t === 'vn' ? t : `${t}${u}`);
/** Model terminals that must be connected (high-impedance inputs and supplies). */
const MUST_CONNECT: Record<string, { term: string; name: string }[]> = {
  nmos: [{ term: 'g', name: 'gate (G)' }],
  pmos: [{ term: 'g', name: 'gate (G)' }],
  opamp: [{ term: 'inp', name: 'non-inverting input (+)' }, { term: 'inn', name: 'inverting input (−)' }, { term: 'vp', name: 'positive supply (V+)' }, { term: 'vn', name: 'negative supply (V−)' }],
  comparator: [
    { term: 'inp', name: 'non-inverting input (+, pin 2)' }, { term: 'inn', name: 'inverting input (−, pin 3)' },
    { term: 'vp', name: 'positive supply (pin 8)' }, { term: 'vn', name: 'negative supply (pin 4)' }, { term: 'e', name: 'emitter output (pin 1)' },
  ],
  timer: [{ term: 'vcc', name: 'VCC' }, { term: 'gnd', name: 'GND' }, { term: 'trig', name: 'TRIG' }, { term: 'thr', name: 'THR' }, { term: 'rst', name: 'RESET' }],
  seg7: [{ term: 'k', name: 'common cathode' }],
};
/** Datasheet names of the logic ICs' model terminals (messages). */
export const LOGIC_TERM_NAMES: Record<string, string> = {
  vdd: 'VDD', vss: 'VSS', clk: 'CLOCK', inh: 'CLOCK INHIBIT', rst: 'RESET', dei: 'DISPLAY ENABLE IN',
  clk1: 'CLOCK 1', d1: 'D1', r1: 'RESET 1', s1: 'SET 1', clk2: 'CLOCK 2', d2: 'D2', r2: 'RESET 2', s2: 'SET 2',
  a1: 'gate A input 1', b1: 'gate A input 2', a2: 'gate B input 1', b2: 'gate B input 2', a3: 'gate C input 1', b3: 'gate C input 2', a4: 'gate D input 1', b4: 'gate D input 2',
  ser: 'SER', srclk: 'SRCLK', rclk: 'RCLK', srclr: 'SRCLR (active low)', oe: 'OE (active low)',
};
/**
 * Independent sections of a logic package (CD4013B flip-flops, CD4093B gates): a section with none
 * of its pins connected is unused; its inputs are held at VSS in the model (a real board must tie
 * them: reported as info).
 */
export const LOGIC_SECTIONS: Partial<Record<string, { name: string; terms: string[] }[]>> = {
  cd4013: [1, 2].map((f) => ({ name: `flip-flop ${f}`, terms: [`clk${f}`, `d${f}`, `r${f}`, `s${f}`, `q${f}`, `nq${f}`] })),
  cd4093: [1, 2, 3, 4].map((g) => ({ name: `gate ${'ABCD'[g - 1]}`, terms: [`a${g}`, `b${g}`, `y${g}`] })),
};
/** Unused sections of a logic part (all their pins unconnected). */
const logicUnused = (d: Part) =>
  (LOGIC_SECTIONS[(d.value as LogicModel).part] ?? []).filter((s) => s.terms.every((t) => !d.conn!.has(d.binding!.pins[t])));
/** Supply and input terminals of a logic IC (all must be connected: CMOS inputs never float). */
const logicMustConnect = (d: Part) => {
  const skip = new Set(logicUnused(d).flatMap((s) => s.terms));
  return ['vdd', 'vss', ...LOGIC_PINS[(d.value as LogicModel).part].ins.filter((t) => !skip.has(t))].map((t) => ({ term: t, name: `${LOGIC_TERM_NAMES[t] ?? t} (pin ${d.binding!.pins[t]})` }));
};

interface Part {
  c: ComponentInstance;
  sym: SymbolDef;
  name: string;
  binding?: SimBinding;
  cluster: number;
  pinNet: Record<string, number>;
  value?: unknown;
  error?: { message: string; hint?: string };
  /** Pins wired to anything else (instruments use only their connected terminals). */
  conn?: Set<string>;
  /** VEGO Ω: a source in its circuit (no test source is applied). */
  powered?: boolean;
  /** Breadboard parts (M6): pin pairs always connected inside the part. */
  ties?: [string, string][];
  /** Breadboard parts without a model for this part number: the reason. */
  unsupported?: { message: string; hint?: string };
  /** Breadboard LED: colour of the default artwork when the instance has none. */
  ledDefault?: string;
  /** A warning about the part that does not stop the simulation (e.g. LED colour mismatch). */
  note?: { message: string; hint?: string; code?: 'sim-led-colour' | 'sim-ic-value' };
  /** Dual op-amp packages: the units with any of their own pins connected. */
  units?: OpAmpUnit[];
}

const endsOf = (e: Element): number[] =>
  e.kind === 'P' ? [] : isDevice(e) ? deviceTerms(e) : e.kind === 'V' ? [e.p, e.n] : e.kind === 'I' ? [e.from, e.to] : e.kind === 'D' ? [e.a, e.k] : [e.a, e.b];
/** Pairs of terminals an element joins at DC (capacitors and current sources join none). */
const linksOf = (e: Element): [number, number][] =>
  e.kind === 'C' || e.kind === 'I' || e.kind === 'P' ? [] : isDevice(e) ? deviceLinks(e) : e.kind === 'V' ? [[e.p, e.n]] : e.kind === 'D' ? [[e.a, e.k]] : [[e.a, e.b]];

/**
 * Comparator wiring notes (LM311): balance / strobe are not simulated, and an open-collector
 * output without anything on it (no pull-up resistor or load) can only pull low.
 */
function comparatorChecks(d: Part, others: (net: number) => number, connected: (net: number, self: string) => boolean, out: Diagnostic[]) {
  const pin = d.binding!.pins;
  const at = { components: [d.c.id] };
  const extra = (['bal', 'strb'] as const).filter((t) => connected(d.pinNet[pin[t]], d.c.id));
  if (extra.length) {
    out.push({
      code: 'sim-comparator-pins',
      severity: 'warning',
      message: `${d.name}: ${extra.map((t) => `pin ${pin[t]} (${t === 'bal' ? 'balance' : 'balance / strobe'})`).join(' and ')} ${extra.length > 1 ? 'are' : 'is'} connected, but balance and strobe are not simulated: the model leaves these pins open.`,
      hint: 'On a real LM311, a potentiometer between pins 5 and 6 nulls the offset, and pulling pin 6 low (about 3 mA) strobes the output off. The simulation ignores both.',
      at,
    });
  }
  const c = d.pinNet[pin.c];
  if (!connected(c, d.c.id) || others(c) === 0) {
    out.push({
      code: 'sim-comparator-pullup',
      severity: 'warning',
      message: `${d.name}: the open-collector output (pin ${pin.c}) has no pull-up resistor or load, so it can only pull low; its high level is undefined.`,
      hint: 'Connect a pull-up resistor (e.g. 1 kΩ … 10 kΩ) from pin 7 to the positive supply, or a load (e.g. an LED with its resistor) from the supply to pin 7.',
      at,
    });
  }
}

/** Parse a part's value for its model (sets `value` or `error`). */
function parsePart(d: Part) {
  const m = d.binding!.model;
  if (!KNOWN_MODELS.has(m)) {
    d.error = { message: `${d.name}: simulation model “${m}” is not available.` };
    return;
  }
  const need = (unit: Unit, positive: boolean) => {
    const r = parseValue(d.c.value, unit);
    if (!r.ok) d.error = { message: `${d.name}: ${r.error}.`, hint: r.hint };
    else if (positive && !(r.value > 0)) d.error = { message: `${d.name}: the value must be greater than 0 ${unit}.`, hint: unit === 'Ω' ? 'To connect two points directly, use a wire.' : undefined };
    else d.value = r.value;
  };
  if (m === 'resistor' || m === 'potentiometer') need('Ω', true);
  else if (m === 'capacitor') need('F', true);
  else if (m === 'inductor') need('H', true);
  else if (m === 'vdc') {
    // A battery pack's voltage is its configuration (1–4 × 1.5 V AA, 9 V), never the value text.
    const pack = batteryPackOf(d.sym.id);
    if (pack) d.value = pack.volts;
    else need('V', false);
  }
  else if (m === 'idc') need('A', false);
  else if (WAVE_MODELS[m]) {
    const r = resolveWave(WAVE_MODELS[m], d.c.config?.wave);
    if (r.ok) d.value = r.wave;
    else d.error = { message: `${d.name}: ${r.errors.join('; ')}.`, hint: 'Double-click the source to edit its waveform.' };
  }
  else if (m === 'npn' || m === 'pnp' || m === 'nmos' || m === 'pmos' || m === 'opamp' || m === 'opamp2' || m === 'timer' || m === 'comparator') {
    // A dedicated IC symbol is its device (binding.part); generic symbols take the value.
    const pn = d.binding!.part ?? d.c.value;
    const model = (v: string) =>
      m === 'npn' || m === 'pnp' ? bjtModel(v, m) : m === 'nmos' || m === 'pmos' ? mosModel(v, m) : m === 'opamp' || m === 'opamp2' ? opampModel(v) : m === 'comparator' ? comparatorModel(v) : timerModel(v);
    const r = model(pn);
    if (r.ok) d.value = r.value;
    else d.error = { message: `${d.name}: ${r.error}.`, hint: r.hint };
    const typed = d.c.value.trim();
    if (r.ok && d.binding!.part && typed && partKey(typed) !== d.binding!.part) {
      const other = model(typed);
      if (!(other.ok && other.value === r.value)) {
        d.note = {
          code: 'sim-ic-value',
          message: `${d.name} is a ${d.binding!.part} symbol but its value says “${typed}”: simulated as ${d.binding!.part}.`,
          hint: `The symbol decides the device. Set the value to ${d.binding!.part}, or use the symbol of the part you mean (or a generic symbol whose value names the part).`,
        };
      }
    }
  }
  else if (m === 'logic') {
    const pn = d.binding!.part ?? d.c.value;
    const r = logicModel(pn);
    if (r.ok) d.value = r.value;
    else d.error = { message: `${d.name}: ${r.error}.`, hint: r.hint };
    const typed = d.c.value.trim();
    if (r.ok && d.binding!.part && typed) {
      const other = logicModel(typed);
      if (!(other.ok && other.value === r.value)) {
        d.note = {
          code: 'sim-ic-value',
          message: `${d.name} is a ${r.value.name} symbol but its value says “${typed}”: simulated as ${r.value.name}.`,
          hint: `The symbol decides the device. Set the value to ${r.value.name}, or use the symbol of the part you mean.`,
        };
      }
    }
  }
  else if (m === 'seg7') d.value = seg7Params();
  else if (m === 'mego') {
    const r = megoVoltage(d.c);
    if (r.ok) d.value = r.v;
    else d.error = { message: `${d.name}: ${r.error}.`, hint: 'Double-click MEGO to set its output voltage.' };
  }
  else if (m === 'mego-dual') {
    const r = megoDualVoltages(d.c);
    if (r.ok) d.value = { pos: r.pos, neg: r.neg };
    else d.error = { message: `${d.name}: ${r.error}.`, hint: `Double-click MEGO Dual (or use the simulation panel) to set its outputs: 0 to +${MEGO_DUAL_MAX_V} V and −${MEGO_DUAL_MAX_V} to 0 V.` };
  }
  else if (m === 'vego') d.value = resolveConfig(d.c.config).measurementMode;
  else if (m === 'zoolark') {
    const r = zoolarkWave(d.c);
    if (r.ok) d.value = r.wave;
    else d.error = { message: `${d.name}: the function generator ${r.errors.join('; ')}.`, hint: 'Double-click Zoolark to change its settings (official ranges: 0.1 Hz–1 MHz, amplitude −4 to 4 Vpk (peak, i.e. up to 8 Vpp), DC offset −4 V to 4 V).' };
  }
  else if (m === 'led') {
    // The colour the LED is drawn in: its colour setting, else the default artwork's (a breadboard
    // LED is drawn red; a schematic LED without a colour is an outline and shows none).
    const drawn = d.c.color ? ledHexColour(d.c.color) : d.ledDefault;
    const word = ledColour(d.c.value, undefined);
    if (word.ok && drawn && drawn !== word.value) {
      // Value and drawing disagree: simulate what is shown (the glow matches the artwork) and say so.
      d.value = drawn;
      d.note = {
        message: `${d.name} is drawn ${drawn} but its value says ${word.value}: simulated as ${drawn} (the colour shown).`,
        hint: `Set the value to ${drawn}, or the LED colour to ${word.value}, so that both agree.`,
      };
      return;
    }
    const r = ledColour(d.c.value, d.c.color);
    if (!r.ok && drawn) {
      d.value = drawn;
      return;
    }
    if (r.ok) d.value = r.value;
    else d.error = { message: `${d.name}: ${r.error}.`, hint: r.hint };
  } else if (m === 'diode' || m === 'zener') {
    const r = m === 'diode' ? diodeModel(d.c.value) : zenerModel(d.c.value);
    if (r.ok) d.value = r.value;
    else d.error = { message: `${d.name}: ${r.error}.`, hint: r.hint };
  }
}

/**
 * Compile the document for a DC operating point. `nl` must be the netlist of `doc` (extracted
 * with the same `getSym`).
 */
export function compileDc(doc: SchematicDoc, getSym: GetSym, nl: Netlist, rt: SimRuntime = {}): Compiled {
  const diagnostics: Diagnostic[] = [];
  const byId = new Map(doc.components.map((c) => [c.id, c]));
  const nets = nl.nets;
  // Breadboard holes are terminals of the board: a pin alone in an otherwise empty strip is as
  // unconnected as a pin with nothing wired to it (Milestone 6).
  const boards = new Set(doc.components.filter((c) => isBreadboard(getSym(c.symbolId))).map((c) => c.id));
  const partTerms = (net: number) => nets[net].terminals.filter((t) => !boards.has(t.component));
  const connected = (net: number, self: string) => {
    const n = nets[net];
    return n.wires.length > 0 || n.labels.length > 0 || n.junctions.length > 0 || partTerms(net).some((t) => t.component !== self);
  };

  // 1. Parts that take part in a circuit (power symbols name nets; connectors and loose parts are skipped).
  const parts: Part[] = [];
  const powerNets: { net: number; name: string; c: ComponentInstance }[] = [];
  for (const ct of nl.components) {
    const c = byId.get(ct.component);
    if (!c || !ct.pins.length) continue;
    const sym = getSym(c.symbolId);
    if (isBreadboard(sym)) continue;
    if (sym.isPower) {
      if (!isGroundSymbol(c, sym)) powerNets.push({ net: ct.pins[0].net, name: powerName(c, sym), c });
      continue;
    }
    const phys = physicalModel(sym, c);
    const binding = phys ? phys.binding : simBindingOf(sym);
    if (binding?.model === 'connector') continue;
    if (!ct.pins.some((p) => connected(p.net, c.id))) continue; // a loose part (M1 reports it)
    const pinNet: Record<string, number> = {};
    for (const p of ct.pins) pinNet[p.pin] = p.net;
    parts.push({ c, sym, name: partName(c, sym), binding, cluster: -1, pinNet, ties: phys?.ties, unsupported: phys?.unsupported, ledDefault: phys?.ledDefault });
  }
  parts.sort((a, b) => naturalCompare(a.name, b.name));
  for (const d of parts) {
    d.conn = new Set(Object.entries(d.pinNet).filter(([, n]) => connected(n, d.c.id)).map(([p]) => p));
    if (d.binding) parsePart(d);
  }
  // Inputs and supplies of transistors / ICs must be wired (an open gate or input has no voltage).
  for (const d of parts) {
    if (d.binding?.model !== 'opamp2') continue;
    d.units = OPAMP_UNITS.filter((u) => ['inp', 'inn', 'out'].some((t) => d.conn!.has(d.binding!.pins[unitTerm(t, u)])));
  }
  const mustConnect = (d: Part) =>
    d.binding!.model === 'opamp2'
      ? [
          ...(d.units ?? []).flatMap((u) => MUST_CONNECT.opamp.filter((t) => t.term.startsWith('in')).map((t) => ({ term: unitTerm(t.term, u), name: `${t.name} of amplifier ${u}` }))),
          ...MUST_CONNECT.opamp.filter((t) => !t.term.startsWith('in')),
        ]
      : d.binding!.model === 'logic' && d.value ? logicMustConnect(d)
      : MUST_CONNECT[d.binding!.model];
  for (const d of parts) {
    const need = d.binding && !d.error ? mustConnect(d) : undefined;
    if (!need) continue;
    const open = need.filter((t) => !connected(d.pinNet[d.binding!.pins[t.term]], d.c.id));
    if (open.length) {
      d.error = {
        message: `${d.name}: the ${open.map((t) => t.name).join(', ')} ${open.length === 1 ? 'is' : 'are'} not connected.`,
        hint: d.binding!.model === 'opamp2'
          ? 'Pin 8 (V+) goes to the supply and pin 4 (V−) to GND or a negative supply; each amplifier in use needs both inputs connected (A: pins 3 + and 2 −, B: pins 5 + and 6 −).'
          : d.binding!.model === 'comparator' ? 'Pin 8 goes to the positive supply and pin 4 to GND or a negative supply; connect both inputs (pins 2 +, 3 −) and the emitter output (pin 1, usually to GND). The collector output (pin 7) needs a pull-up resistor to the supply.'
          : d.binding!.model === 'logic' ? 'CMOS inputs must never be left open: connect every unused input to VDD or VSS (directly or through a resistor), and VDD / VSS to the supply.'
          : d.binding!.model === 'seg7' ? 'Connect the common cathode to GND (or to the circuit that switches the digit).'
          : d.binding!.model === 'opamp' ? 'An op-amp needs both supply pins wired (e.g. V+ to +9 V and V− to GND or −9 V) and both inputs connected.' : d.binding!.model === 'timer' ? 'Connect VCC and GND to the supply and RESET to VCC; TRIG and THR set the timing.' : 'A floating gate has no defined voltage: connect it (e.g. through a resistor).',
      };
      continue;
    }
    if (((d.binding!.model === 'opamp' || d.binding!.model === 'opamp2' || d.binding!.model === 'comparator') && d.pinNet[d.binding!.pins.vp] === d.pinNet[d.binding!.pins.vn]) || (d.binding!.model === 'timer' && d.pinNet[d.binding!.pins.vcc] === d.pinNet[d.binding!.pins.gnd]) || (d.binding!.model === 'logic' && d.pinNet[d.binding!.pins.vdd] === d.pinNet[d.binding!.pins.vss])) {
      d.error = { message: `${d.name}: both supply pins are on the same net, so it has no supply.`, hint: 'Connect the positive supply pin to the supply voltage and the negative one to GND (or a negative supply).' };
    }
  }

  // 2. Clusters: parts joined through nets other than GND.
  const sets = new IntSets(nets.length);
  for (const d of parts) {
    const own = Object.values(d.pinNet).filter((n) => !nets[n].isGround);
    for (let i = 1; i < own.length; i++) sets.union(own[0], own[i]);
  }
  parts.forEach((d, i) => {
    const own = Object.values(d.pinNet).find((n) => !nets[n].isGround);
    d.cluster = own !== undefined ? sets.find(own) : nets.length + i; // every pin on GND: its own cluster
  });
  const clusters = new Map<number, Part[]>();
  for (const d of parts) clusters.set(d.cluster, [...(clusters.get(d.cluster) ?? []), d]);

  // 3. Per-cluster checks before building anything.
  const simulated = new Set<number>();
  for (const [cl, list] of clusters) {
    const modelled = list.filter((d) => d.binding);
    const drives = (d: Part) => {
      const m = d.binding!.model;
      if (SOURCE_MODELS.has(m)) return true;
      if (m === 'mego') return !rt.off?.has(d.c.id);
      if (m === 'mego-dual') return !rt.off?.has(dualChannelKey(d.c.id, 'pos')) || !rt.off?.has(dualChannelKey(d.c.id, 'neg'));
      if (m === 'zoolark') return ['wav', 'p5', 'n5', 'p33'].some((t) => d.conn!.has(d.binding!.pins[t]));
      return false;
    };
    const powered = modelled.some((d) => !d.error && drives(d));
    // An ohmmeter applies its own small test source, but only to an unpowered circuit.
    const ohms = modelled.filter((d) => d.binding!.model === 'vego' && d.value === 'Ω');
    for (const d of ohms) d.powered = powered;
    const hasSource = powered || ohms.some((d) => d.conn!.has(d.binding!.pins.v));
    let bad = false;
    for (const d of list) {
      if (d.binding) continue;
      bad = true;
      diagnostics.push({
        code: 'sim-unsupported',
        severity: hasSource ? 'error' : 'info',
        message: d.unsupported
          ? `${d.name} (${d.sym.name}): ${d.unsupported.message}${hasSource ? ', so the circuit it is part of is not simulated' : ''}.`
          : twinOf(d.sym)
          ? `${d.name} (${d.sym.name}) is an unchanged copy of the built-in ${twinOf(d.sym)!.name} made by “Edit pins…”, so it has no simulation model.`
          : `${d.name} (${d.sym.name}${customIc(d.sym) ? ', custom IC' : ''}) has no simulation model${hasSource ? ', so the circuit it is part of is not simulated' : ''}.`,
        ...(twinOf(d.sym) && !d.unsupported
          ? { fix: { kind: 'restore-builtin' as const, symbol: twinOf(d.sym)!.id, components: [d.c.id], label: `Restore ${twinOf(d.sym)!.name}` } }
          : {}),
        hint: d.unsupported ? d.unsupported.hint : twinOf(d.sym)
          ? `Its pins, names and drawing are still exactly the built-in ${twinOf(d.sym)!.name}'s: restore it to simulate it (wires stay as they are; one undoable step).`
          : customIc(d.sym)
          ? 'ICs made or edited in the IC Builder (“Edit pins…”) are drawings only. To simulate a 555 use “NE555 Timer” from Integrated Circuits (or a Generic DIP-8 with the value NE555); for an op-amp, “Op-Amp (with supply pins)”.'
          : d.sym.id === 'opamp' || d.sym.id === 'comparator'
          ? `This symbol has no supply pins, so it cannot be simulated${d.sym.id === 'opamp' ? ': use “Op-Amp (with supply pins)” from Integrated Circuits' : ''}.`
          : hasSource ? 'Remove it or replace it with a supported part (resistors, transistors, op-amps with supply pins, 555, diodes, LEDs, switches, sources …).' : undefined,
        at: { components: [d.c.id] },
      });
    }
    for (const d of modelled) {
      if (d.binding!.model !== 'opamp2' || d.error || d.units!.length === OPAMP_UNITS.length) continue;
      const idle = OPAMP_UNITS.filter((u) => !d.units!.includes(u));
      diagnostics.push({
        code: 'sim-opamp-unit-unused',
        severity: 'info',
        message: `${d.name}: amplifier ${idle.join(' and ')} ${idle.length > 1 ? 'are' : 'is'} not used (${idle.length > 1 ? 'their' : 'its'} pins are not connected), so ${idle.length > 1 ? 'they draw' : 'it draws'} only ${idle.length > 1 ? 'their' : 'its'} supply current.`,
        hint: 'On a real board, wire an unused amplifier as a voltage follower (output to its − input) with its + input at a fixed voltage inside the input range, e.g. half the supply.',
        at: { components: [d.c.id] },
      });
    }
    for (const d of modelled) {
      if (d.binding!.model !== 'logic' || d.error || !d.value) continue;
      const idle = logicUnused(d);
      if (!idle.length) continue;
      diagnostics.push({
        code: 'sim-opamp-unit-unused',
        severity: 'info',
        message: `${d.name}: ${idle.map((s) => s.name).join(', ')} ${idle.length > 1 ? 'are' : 'is'} not used (no pin connected); the simulation holds ${idle.length > 1 ? 'their' : 'its'} inputs low.`,
        hint: 'On a real board never leave CMOS inputs open: tie the inputs of unused gates / flip-flops to VSS (or VDD).',
        at: { components: [d.c.id] },
      });
    }
    for (const d of modelled) {
      if (d.note && !d.error) diagnostics.push({ code: d.note.code ?? 'sim-led-colour', severity: 'warning', message: d.note.message, hint: d.note.hint, at: { components: [d.c.id] } });
      if (d.binding!.model === 'comparator' && !d.error) comparatorChecks(d, (n) => partTerms(n).filter((t) => t.component !== d.c.id).length, connected, diagnostics);
      if (!d.error) continue;
      bad = true;
      diagnostics.push({ code: 'sim-value', severity: 'error', message: d.error.message, hint: d.error.hint, at: { components: [d.c.id] } });
    }
    for (const d of modelled) {
      if (!V_MODELS.has(d.binding!.model) || d.error) continue;
      const p = d.pinNet[d.binding!.pins.p];
      if (p !== d.pinNet[d.binding!.pins.n]) continue;
      bad = true;
      diagnostics.push({
        code: 'sim-source-shorted',
        severity: 'error',
        message: `${d.name} is short-circuited: its + and − terminals are connected directly.`,
        hint: 'A wire (or a label with the same name) joins both terminals. Remove that connection.',
        at: { components: [d.c.id], net: p },
      });
    }
    if (!hasSource) {
      if (!bad && modelled.length) {
        // A passive network tied to GND is well defined without a source: every voltage and current
        // is 0, so it is simulated (it reads 0 V / 0 A instead of nothing). Without GND nothing
        // defines its potential: it stays unsimulated.
        const grounded = list.some((d) => Object.values(d.pinNet).some((n) => nets[n].isGround));
        const offMego = modelled.filter((d) => (d.binding!.model === 'mego' && rt.off?.has(d.c.id)) || (d.binding!.model === 'mego-dual' && !drives(d)));
        const names = `${modelled.slice(0, 3).map((d) => d.name).join(', ')}${modelled.length > 3 ? ' …' : ''}`;
        diagnostics.push({
          code: 'sim-no-source',
          severity: 'info',
          message: grounded ? `No source in the circuit with ${names}: every voltage and current there is 0.` : `No source in the circuit with ${names}: nothing to simulate.`,
          hint: offMego.length
            ? `${offMego.map((d) => d.name).join(', ')} ${offMego.length > 1 ? 'are' : 'is'} switched off: ${offMego.some((d) => d.binding!.model === 'mego-dual') ? 'switch a channel on in the simulation panel' : 'press the ON/OFF button'}.`
            : 'Add a DC voltage source or a battery (and a GND symbol).',
          at: { components: modelled.map((d) => d.c.id) },
        });
        if (grounded) simulated.add(cl);
      }
      continue;
    }
    if (!bad) simulated.add(cl);
  }

  // 4. Build; a topology error removes its cluster and the build is repeated without it.
  let built = build(parts.filter((d) => simulated.has(d.cluster)), nets, rt, boards);
  while (built.bad.size) {
    diagnostics.push(...built.topology);
    for (const cl of built.bad) simulated.delete(cl);
    built = build(parts.filter((d) => simulated.has(d.cluster)), nets, rt, boards);
  }
  diagnostics.push(...built.topology, ...built.reference);

  // 5. Power symbols that name a net nothing drives.
  const seen = new Set<string>();
  for (const p of powerNets) {
    if (seen.has(p.name)) continue;
    seen.add(p.name);
    const driven = [...built.models.values()].some((pm) => (pm.source?.kind === 'V' || pm.inst?.kind === 'mego-dual') && Object.values(pm.pinNet).includes(p.net));
    if (!driven && built.nodeOfNet[p.net] !== -1) {
      diagnostics.push({
        code: 'sim-power-symbol',
        severity: 'info',
        message: `The power symbol ${p.name} only names its net; it does not supply a voltage.`,
        hint: `Connect a DC voltage source or battery between ${p.name} and GND.`,
        at: { components: [p.c.id], net: p.net },
      });
    }
  }

  // 6. Waveform sources in a DC analysis (transient analysis drops this note).
  const waves = [...built.models.values()].filter((pm) => pm.wave);
  if (waves.length) {
    diagnostics.push({
      code: 'sim-wave-dc',
      severity: 'info',
      message: `DC analysis uses each waveform source's value at t = 0 (${waves.map((pm) => pm.name).join(', ')}).`,
      hint: 'Switch the analysis to Transient to see how voltages and currents change over time.',
      at: { components: waves.map((pm) => pm.component) },
    });
  }

  return {
    circuit: { nodeCount: built.nodeKeys.length, elements: built.elements, ...(built.charge.length ? { charge: built.charge } : {}) },
    nodeOfNet: built.nodeOfNet,
    nodeKeys: built.nodeKeys,
    parts: built.models,
    owner: built.owner,
    diagnostics,
    active: built.elements.length > 0,
  };
}

interface Built {
  elements: Element[];
  owner: string[];
  models: Map<string, PartModel>;
  nodeOfNet: Int32Array;
  nodeKeys: string[];
  /** Charge-conservation rows for DC groups joined to the reference only through capacitors. */
  charge: ChargeRow[];
  /** Clusters with a topology error (loop of sources, current source without a path). */
  bad: Set<number>;
  topology: Diagnostic[];
  reference: Diagnostic[];
}

/** Physical power: their − terminal is the natural 0 V of a breadboard circuit (no GND symbol needed). */
const PHYSICAL_SUPPLIES = new Set(['mego', 'mego-dual', 'zoolark', 'battery-pack']);
const SUPPLY_LABEL: Record<string, string> = { mego: 'MEGO', 'mego-dual': 'MEGO Dual', zoolark: 'Zoolark', 'battery-pack': 'battery', vego: 'VEGO' };
/** "MEGO U1", "battery BT1", "V1". */
const supplyModel = (p: Part) => (batteryPackOf(p.sym.id) ? 'battery-pack' : p.binding?.model);
const referenceLabel = (p: Part) => {
  const label = SUPPLY_LABEL[supplyModel(p) ?? ''];
  return label ? `${label} ${p.name}` : p.name;
};

/** Elements of the given (valid) parts, reference choice and node numbering. */
function build(list: Part[], nets: Netlist['nets'], rt: SimRuntime, boards: Set<string>): Built {
  // Elements on "pseudo-nodes": net indices, then inner nodes after them.
  const raw: Element[] = [];
  const rawOwner: Part[] = [];
  const models = new Map<string, PartModel>();
  const innerKeys: string[] = [];
  const inner = (key: string) => nets.length + innerKeys.push(key) - 1;
  const reference: Diagnostic[] = [];
  let dualNote: { ids: string[]; names: string[]; diag: Diagnostic } | undefined;
  for (const d of list) {
    const pin = d.binding!.pins;
    const net = (t: string) => d.pinNet[pin[t]];
    const pm: PartModel = { component: d.c.id, name: d.name, model: d.binding!.model, status: 'ok', pinNet: d.pinNet, pinCurrent: {} };
    if (['npn', 'pnp', 'nmos', 'pmos', 'opamp', 'opamp2', 'comparator', 'timer', 'logic'].includes(pm.model)) pm.terms = d.binding!.pins;
    for (const p of Object.keys(d.pinNet)) pm.pinCurrent[p] = [];
    const add = (e: Element) => {
      raw.push(e);
      rawOwner.push(d);
      return raw.length - 1;
    };
    const into = (p: string, el: number, sign: 1 | -1) => pm.pinCurrent[p]?.push({ el, sign });
    const resistor = (t1: string, t2: string, r: number) => {
      const el = add({ kind: 'R', a: net(t1), b: net(t2), r });
      into(pin[t1], el, 1);
      into(pin[t2], el, -1);
    };
    const junction = (dp: DiodeParams) => {
      let ja = net('a');
      if (dp.rs > 0) {
        const mid = inner(`${nets[net('a')].key}#${d.name}`);
        into(pin.a, add({ kind: 'R', a: net('a'), b: mid, r: dp.rs }), 1);
        ja = mid;
      }
      const el = add({ kind: 'D', a: ja, k: net('k'), is: dp.is, n: dp.n, bv: dp.bv, ibv: dp.ibv, nbv: dp.nbv });
      if (!(dp.rs > 0)) into(pin.a, el, 1);
      into(pin.k, el, -1);
      pm.junction = el;
      pm.main = [pin.a, pin.k];
    };
    const cfg = d.c.config;
    switch (pm.model) {
      case 'resistor':
        resistor('p', 'n', d.value as number);
        pm.main = [pin.p, pin.n];
        break;
      case 'potentiometer': {
        const pos = Math.min(100, Math.max(0, cfg?.wiper ?? 50));
        const r = d.value as number;
        resistor('a', 'w', Math.max(R_ON, (r * pos) / 100));
        resistor('w', 'b', Math.max(R_ON, (r * (100 - pos)) / 100));
        pm.main = [pin.a, pin.b];
        pm.state = `wiper ${Math.round(pos)} %`;
        break;
      }
      case 'capacitor':
      case 'inductor': {
        const el = add(pm.model === 'capacitor' ? { kind: 'C', a: net('p'), b: net('n'), c: d.value as number } : { kind: 'L', a: net('p'), b: net('n'), l: d.value as number, rdc: R_ON });
        into(pin.p, el, 1);
        into(pin.n, el, -1);
        pm.main = [pin.p, pin.n];
        break;
      }
      case 'switch':
      case 'pushbutton': {
        const closed = pm.model === 'switch' ? cfg?.switchClosed === true : !!rt.pressed?.has(d.c.id);
        if (closed) resistor('p', 'n', R_ON);
        pm.main = [pin.p, pin.n];
        pm.state = pm.model === 'switch' ? (closed ? 'closed' : 'open') : closed ? 'pressed' : 'released';
        break;
      }
      case 'spdt':
      case 'slide': {
        // Slide switch (breadboard): the common pin connects to the pin on the knob side.
        const t = (pm.model === 'slide' ? cfg?.switchPosition === 'right' : cfg?.switchThrow === '3') ? 't3' : 't2';
        resistor('c', t, R_ON);
        pm.main = [pin.c, pin[t]];
        pm.state = `common → ${pin[t]}`;
        break;
      }
      case 'diode':
      case 'zener':
        junction(d.value as DiodeParams);
        break;
      case 'led':
        junction(ledParams(LED_VF[d.value as string]));
        pm.led = { colour: d.value as string };
        break;
      case 'vdc': {
        const el = add({ kind: 'V', p: net('p'), n: net('n'), v: d.value as number });
        into(pin.p, el, 1);
        into(pin.n, el, -1);
        pm.main = [pin.p, pin.n];
        pm.source = { kind: 'V', value: d.value as number };
        break;
      }
      case 'vsine':
      case 'vsquare':
      case 'vtriangle':
      case 'vpulse': {
        const wave = d.value as Wave;
        const v0 = waveValue(wave, 0);
        const el = add({ kind: 'V', p: net('p'), n: net('n'), v: v0, wave });
        into(pin.p, el, 1);
        into(pin.n, el, -1);
        pm.main = [pin.p, pin.n];
        pm.source = { kind: 'V', value: v0 };
        pm.wave = wave;
        break;
      }
      case 'idc': {
        const el = add({ kind: 'I', from: net('from'), to: net('to'), i: d.value as number });
        into(pin.from, el, 1);
        into(pin.to, el, -1);
        pm.main = [pin.to, pin.from];
        pm.source = { kind: 'I', value: d.value as number };
        break;
      }
      case 'npn':
      case 'pnp': {
        const m = d.value as BjtModel;
        const via = (t: string, r: number | undefined, tag: string) => {
          if (!(r && r > 0)) return net(t);
          const k = inner(`${d.name}#${tag}`);
          add({ kind: 'R', a: net(t), b: k, r });
          return k;
        };
        const el = add({
          kind: 'Q', c: via('c', m.rc, 'c'), b: via('b', m.rb, 'b'), e: via('e', m.re, 'e'), pol: m.type === 'npn' ? 1 : -1,
          p: { is: m.is, bf: m.bf, br: m.br, nf: m.nf ?? 1, nr: m.nr ?? 1, vaf: m.vaf, var: m.var, ikf: m.ikf, ikr: m.ikr, ise: m.ise ?? 0, ne: m.ne ?? 1.5, isc: m.isc ?? 0, nc: m.nc ?? 2 },
        });
        ['c', 'b', 'e'].forEach((t, k) => into(pin[t], add({ kind: 'P', el, term: k }), 1));
        pm.main = [pin.c, pin.e];
        pm.bjt = m;
        break;
      }
      case 'nmos':
      case 'pmos': {
        const m = d.value as MosModel;
        const pol = m.type === 'nmos' ? 1 : -1;
        const via = (t: string, r: number | undefined, tag: string) => {
          if (!(r && r > 0)) return net(t);
          const k = inner(`${d.name}#${tag}`);
          add({ kind: 'R', a: net(t), b: k, r });
          return k;
        };
        const el = add({ kind: 'M', d: via('d', m.rd, 'd'), g: net('g'), s: via('s', m.rs, 's'), pol, vth: Math.abs(m.vto), kp: m.kp, lambda: m.lambda ?? 0, mtriode: m.mtriode ?? 1 });
        ['d', 'g', 's'].forEach((t, k) => into(pin[t], add({ kind: 'P', el, term: k }), 1));
        if (m.body) {
          // Body diode: source → drain (N-channel), drain → source (P-channel), with its series resistance.
          const [an, ca] = pol === 1 ? ['s', 'd'] : ['d', 's'];
          let a = net(an);
          if (m.body.rb && m.body.rb > 0) {
            const k = inner(`${d.name}#body`);
            add({ kind: 'R', a, b: k, r: m.body.rb });
            a = k;
          }
          const bd = add({ kind: 'D', a, k: net(ca), is: m.body.is, n: m.body.n ?? 1 });
          into(pin[an], bd, 1);
          into(pin[ca], bd, -1);
        }
        pm.main = [pin.d, pin.s];
        pm.mos = m;
        break;
      }
      case 'opamp':
      case 'opamp2': {
        const m = d.value as OpAmpModel;
        const gm = 2 * Math.PI * m.gbw * OPAMP_CCOMP;
        const p = {
          gm, imax: m.sr * OPAMP_CCOMP, r0: m.a0 / gm, vol: m.vol, voh: m.voh, rout: OPAMP_ROUT, isrc: m.isrc, isnk: m.isnk, iq: m.iq,
          ...(m.cm ? { cmLo: m.cm.limitLo ?? m.cm.lo, cmHi: m.cm.limitHi ?? m.cm.hi } : {}),
          ...(m.isc ? { isc: m.isc } : {}),
        };
        const amp = (term: (t: string) => string, tag: string) => {
          const x = inner(`${d.name}${tag}#x`);
          const el = add({ kind: 'OA', inp: net(term('inp')), inn: net(term('inn')), out: net(term('out')), vp: net('vp'), vn: net('vn'), x, p });
          add({ kind: 'C', a: x, b: net('vn'), c: OPAMP_CCOMP });
          ['inp', 'inn', 'out', 'vp', 'vn'].forEach((t, k) => into(pin[term(t)], add({ kind: 'P', el, term: k }), 1));
        };
        if (pm.model === 'opamp') amp((t) => t, '');
        else {
          for (const u of OPAMP_UNITS) {
            if (d.units!.includes(u)) amp((t) => unitTerm(t, u), u);
            else {
              // An unused amplifier still draws its quiescent current from the shared supply.
              const el = add({ kind: 'I', from: net('vp'), to: net('vn'), i: m.iq });
              into(pin.vp, el, 1);
              into(pin.vn, el, -1);
            }
          }
          pm.units = d.units;
          // The pins of an unused amplifier may stay open: they do not make the package floating.
          pm.used = [pin.vp, pin.vn, ...d.units!.flatMap((u) => ['inp', 'inn', 'out'].map((t) => pin[unitTerm(t, u)]))];
        }
        pm.opamp = m;
        break;
      }
      case 'comparator': {
        // Input stage = the op-amp core with its inputs exchanged (output transistor ON when the
        // − input is above the + input), driving the base of the output NPN. Collector (through
        // RC) and emitter are the package pins; balance / strobe stay open (not modelled).
        const m = d.value as ComparatorModel;
        const gm = 2 * Math.PI * m.gbw * OPAMP_CCOMP;
        const x = inner(`${d.name}#x`);
        const base = inner(`${d.name}#b`);
        const el = add({
          kind: 'OA', inp: net('inn'), inn: net('inp'), out: base, vp: net('vp'), vn: net('vn'), x,
          p: { gm, imax: m.sr * OPAMP_CCOMP, r0: m.a0 / gm, vol: 0, voh: 0, rout: OPAMP_ROUT, isrc: m.idrive, isnk: m.idrive, iq: m.iq, cmLo: m.cm.lo, cmHi: m.cm.hi, kclamp: 1 },
        });
        add({ kind: 'C', a: x, b: net('vn'), c: OPAMP_CCOMP });
        into(pin.inn, add({ kind: 'P', el, term: 0 }), 1);
        into(pin.inp, add({ kind: 'P', el, term: 1 }), 1);
        into(pin.vp, add({ kind: 'P', el, term: 3 }), 1);
        into(pin.vn, add({ kind: 'P', el, term: 4 }), 1);
        const col = inner(`${d.name}#c`);
        into(pin.c, add({ kind: 'R', a: net('c'), b: col, r: m.out.rc }), 1);
        const q = add({ kind: 'Q', c: col, b: base, e: net('e'), pol: 1, p: { is: m.out.is, bf: m.out.bf, br: m.out.br, nf: 1, nr: 1, ise: 0, ne: 1.5, isc: 0, nc: 2 } });
        into(pin.e, add({ kind: 'P', el: q, term: 2 }), 1);
        pm.comparator = m;
        pm.main = [pin.c, pin.e];
        // Balance / strobe may stay open: they never make the part floating.
        pm.used = ['inp', 'inn', 'vp', 'vn', 'c', 'e'].map((t) => pin[t]);
        break;
      }
      case 'timer': {
        const m = d.value as TimerModel;
        resistor('vcc', 'cv', TIMER_DIVIDER);
        const mid = inner(`${d.name}#div`);
        into(pin.cv, add({ kind: 'R', a: net('cv'), b: mid, r: TIMER_DIVIDER }), 1);
        into(pin.gnd, add({ kind: 'R', a: mid, b: net('gnd'), r: TIMER_DIVIDER }), -1);
        resistor('vcc', 'gnd', m.rSupply);
        const el = add({
          kind: 'T', vcc: net('vcc'), gnd: net('gnd'), trig: net('trig'), thr: net('thr'), cv: net('cv'), rst: net('rst'), out: net('out'), dis: net('dis'),
          p: { dropHigh: m.dropHigh, rHigh: m.rHigh, vLow: m.vLow, rLow: m.rLow, ilim: 0.5, rDis: m.rDis, vReset: m.vReset },
        });
        ['vcc', 'gnd', 'trig', 'thr', 'cv', 'rst', 'out', 'dis'].forEach((t, k) => into(pin[t], add({ kind: 'P', el, term: k }), 1));
        pm.timer = m;
        pm.timerEl = el;
        break;
      }
      case 'logic': {
        const m = d.value as LogicModel;
        const names = LOGIC_PINS[m.part];
        const cmos = m.family === 'cd4000b';
        // Inputs of unused sections are held at VSS (their pins carry nothing).
        const idle = new Set(logicUnused(d).flatMap((s) => s.terms));
        const inNet = (t: string) => (idle.has(t) ? net('vss') : net(t));
        const el = add({
          kind: 'G', vdd: net('vdd'), vss: net('vss'), ins: names.ins.map(inNet), outs: names.outs.map(net),
          p: {
            part: m.part, src: cmos ? CMOS4000_SRC : HC_SRC, snk: cmos ? CMOS4000_SNK : HC_SNK, vth: LOGIC_VTH, hys: LOGIC_HYS,
            ...(m.part === 'cd4093' ? { schmitt: CD4093_SCHMITT, tied: [1, 2, 3, 4].map((g) => inNet(`a${g}`) === inNet(`b${g}`)) } : {}),
          },
        });
        ['vdd', 'vss', ...names.ins, ...names.outs].forEach((t, k) => {
          if (!idle.has(t)) into(pin[t], add({ kind: 'P', el, term: k }), 1);
        });
        pm.used = [pin.vdd, pin.vss, ...[...names.ins, ...names.outs].filter((t) => !idle.has(t)).map((t) => pin[t])];
        pm.logic = m;
        pm.logicEl = el;
        break;
      }
      case 'seg7': {
        // One LED junction per segment, anode = segment pin, cathode = the common pin(s).
        const dp = d.value as DiodeParams;
        pm.segments = {};
        pm.terms = pin;
        for (const sg of SEG7_SEGMENTS) {
          if (!pin[sg]) continue;
          const mid = inner(`${d.name}#${sg}`);
          into(pin[sg], add({ kind: 'R', a: net(sg), b: mid, r: dp.rs }), 1);
          const el = add({ kind: 'D', a: mid, k: net('k'), is: dp.is, n: dp.n });
          into(pin.k, el, -1);
          pm.segments[sg] = el;
        }
        if (pin.k2) resistor('k2', 'k', R_ON);
        pm.used = [pin.k, ...SEG7_SEGMENTS.filter((sg) => pin[sg] && d.conn!.has(pin[sg])).map((sg) => pin[sg])];
        break;
      }
      case 'mego': {
        // One output on both pin pairs (MEGO documentation): the pairs are tied, the source sits
        // between terminal 1 (+) and terminal 2 (GND). Switched off: no source (an open output).
        const on = !rt.off?.has(d.c.id);
        const el: Record<string, number> = {};
        resistor('p', 'p2', R_ON);
        resistor('n', 'n2', R_ON);
        if (on) {
          el.src = add({ kind: 'V', p: net('p'), n: net('n'), v: d.value as number });
          into(pin.p, el.src, 1);
          into(pin.n, el.src, -1);
          pm.source = { kind: 'V', value: d.value as number };
        }
        pm.main = [pin.p, pin.n];
        pm.state = on ? 'on' : 'off';
        pm.inst = { kind: 'mego', el, pins: pin, on, v: d.value as number };
        pm.used = [pin.p, pin.n, pin.p2, pin.n2];
        break;
      }
      case 'mego-dual': {
        // Two ideal outputs referred to one common COM (GND Left and GND Right are joined): +VCC
        // at +vPos and −VCC at vNeg (≤ 0) with respect to COM. A channel switched off is open.
        const set = d.value as { pos: number; neg: number };
        const onPos = !rt.off?.has(dualChannelKey(d.c.id, 'pos'));
        const onNeg = !rt.off?.has(dualChannelKey(d.c.id, 'neg'));
        const el: Record<string, number> = {};
        resistor('g', 'g2', R_ON);
        if (onPos) {
          el.pos = add({ kind: 'V', p: net('p'), n: net('g'), v: set.pos });
          into(pin.p, el.pos, 1);
          into(pin.g, el.pos, -1);
        }
        if (onNeg) {
          el.neg = add({ kind: 'V', p: net('n'), n: net('g'), v: set.neg });
          into(pin.n, el.neg, 1);
          into(pin.g, el.neg, -1);
        }
        pm.state = onPos && onNeg ? 'both channels on' : onPos ? 'negative channel off' : onNeg ? 'positive channel off' : 'off';
        pm.inst = { kind: 'mego-dual', el, pins: pin, dual: { pos: { on: onPos, v: set.pos }, neg: { on: onNeg, v: set.neg } } };
        pm.used = [pin.g, pin.g2, ...(onPos || d.conn!.has(pin.p) ? [pin.p] : []), ...(onNeg || d.conn!.has(pin.n) ? [pin.n] : [])];
        // One note for every MEGO Dual (the same in each view), naming each instrument once.
        if (!dualNote) {
          dualNote = {
            ids: [], names: [],
            diag: {
              code: 'sim-instrument', severity: 'info', at: { components: [] }, message: '',
              hint: 'Keep loads modest (a few tens of mA per rail for op-amp circuits); a real module may limit or switch off under overload.',
            },
          };
          reference.push(dualNote.diag);
        }
        dualNote.ids.push(d.c.id);
        if (!dualNote.names.includes(d.name)) dualNote.names.push(d.name);
        dualNote.diag.at = { components: [...dualNote.ids] };
        dualNote.diag.message = `${dualNote.names.join(', ')}: MEGO Dual's outputs are ideal; its documentation states no current or power limit, so none is simulated.`;
        break;
      }
      case 'vego': {
        // Ideal meter: V and °C draw nothing, mA / A are a (near) zero-resistance path from the
        // red jack to COM, Ω applies a small test voltage to an unpowered circuit.
        const mode = d.value as MeasurementMode;
        const jack = vegoJack(mode);
        const other = jack === 'v' ? 'a10' : 'v';
        const el: Record<string, number> = {};
        if (mode === 'mA' || mode === 'A') {
          el.meter = add({ kind: 'R', a: net(jack), b: net('com'), r: R_ON });
          into(pin[jack], el.meter, 1);
          into(pin.com, el.meter, -1);
        } else if (mode === 'Ω' && !d.powered && d.conn!.has(pin.v)) {
          const k = inner(`${d.name}#ohm`);
          into(pin.v, add({ kind: 'R', a: net('v'), b: k, r: R_ON }), 1);
          el.meter = add({ kind: 'V', p: k, n: net('com'), v: VEGO_TEST_V });
          into(pin.com, el.meter, -1);
        }
        pm.main = [pin[jack], pin.com];
        pm.state = mode === 'Ω' && d.powered ? 'Ω: circuit powered' : `${mode} mode`;
        pm.inst = { kind: 'vego', el, pins: pin, mode, jack, powered: !!d.powered };
        pm.used = mode === '°C' ? [] : [pin[jack], pin.com];
        const at = { components: [d.c.id] };
        if (!d.conn!.has(pin[jack]) && d.conn!.has(pin[other])) {
          reference.push({
            code: 'sim-instrument', severity: 'warning', at,
            message: `${d.name}: the red lead is in the ${VEGO_JACK_NAME[other]} jack, but ${mode} mode measures at the ${VEGO_JACK_NAME[jack]} jack.`,
            hint: mode === 'A' ? 'For currents up to 10 A use the 10A jack (left); for small currents choose mA mode.' : 'Move the red lead to the VΩ / mA jack (right); the 10A jack (left) is only for A mode.',
          });
        }
        if (mode === 'Ω' && d.powered) {
          reference.push({
            code: 'sim-instrument', severity: 'warning', at,
            message: `${d.name} measures resistance only in an unpowered circuit: this circuit has a source switched on, so no reading is shown.`,
            hint: 'Switch MEGO off (or disconnect the source) before measuring resistance. A real meter would show a wrong value and could be damaged.',
          });
        }
        if (mode === '°C') {
          reference.push({ code: 'sim-instrument', severity: 'info', at, message: `${d.name}: the °C mode needs VEGO's temperature probe; temperature is not simulated.`, hint: 'Choose V, mA, A or Ω.' });
        }
        break;
      }
      case 'zoolark': {
        // Common ground (artwork and documentation), the function generator on WAV, the fixed
        // supplies and 1 MΩ oscilloscope inputs; only terminals that are wired take part.
        const has = (t: string) => d.conn!.has(pin[t]);
        const el: Record<string, number> = {};
        for (const g of ['gdc', 'g1', 'g2']) resistor('gnd', g, R_ON);
        if (has('wav')) {
          const wave = d.value as Wave;
          el.wav = add({ kind: 'V', p: net('wav'), n: net('gnd'), v: waveValue(wave, 0), wave });
          into(pin.wav, el.wav, 1);
          into(pin.gnd, el.wav, -1);
          pm.wave = wave;
        }
        for (const sp of ZOOLARK_SUPPLIES) {
          if (!has(sp.term)) continue;
          el[sp.term] = add({ kind: 'V', p: net(sp.term), n: net('gnd'), v: sp.v });
          into(pin[sp.term], el[sp.term], 1);
          into(pin.gnd, el[sp.term], -1);
        }
        const ch = (['ch1', 'ch2'] as const).filter(has);
        for (const c of ch) resistor(c, c === 'ch1' ? 'g1' : 'g2', ZOOLARK_SCOPE_R);
        pm.inst = { kind: 'zoolark', el, pins: pin, ch };
        pm.used = [pin.gnd, ...['wav', 'ch1', 'ch2', 'p5', 'n5', 'p33'].filter(has).map((t) => pin[t])];
        pm.state = cfg?.instrumentMode === 'oscilloscope' ? 'oscilloscope' : 'function generator';
        const unused = (['dc', 'pwm'] as const).filter(has);
        if (unused.length) {
          reference.push({
            code: 'sim-instrument', severity: 'warning', at: { components: [d.c.id] },
            message: `${d.name}: the ${unused.map((t) => t.toUpperCase()).join(' and ')} output${unused.length > 1 ? 's are' : ' is'} not simulated (only the function generator on WAV, the oscilloscope and the fixed +5V / −5V / +3.3V outputs are); ${unused.length > 1 ? 'they are' : 'it is'} left open.`,
            hint: 'Use WAV for a test signal (a square wave for digital signals).',
          });
        }
        break;
      }
    }
    // Breadboard parts: legs that are always connected inside the part (tactile button).
    for (const [x, y] of d.ties ?? []) {
      const el = add({ kind: 'R', a: d.pinNet[x], b: d.pinNet[y], r: R_ON });
      into(x, el, 1);
      into(y, el, -1);
    }
    models.set(d.c.id, pm);
  }

  const total = nets.length + innerKeys.length;
  const bad = new Set<number>();
  const topology: Diagnostic[] = [];

  // Loops of ideal voltage sources (two in parallel, or a ring).
  const vsets = new IntSets(total);
  raw.forEach((e, j) => {
    if (e.kind !== 'V') return;
    if (vsets.find(e.p) !== vsets.find(e.n)) {
      vsets.union(e.p, e.n);
      return;
    }
    const root = vsets.find(e.p);
    const ids = [...new Set(raw.flatMap((x, k) => (x.kind === 'V' && vsets.find(x.p) === root ? [rawOwner[k]] : [])).concat(rawOwner[j]))];
    topology.push({
      code: 'sim-source-loop',
      severity: 'error',
      message: `Voltage sources ${ids.map((d) => d.name).join(', ')} are connected in parallel (a loop of ideal voltage sources has no solution).`,
      hint: 'Remove one of them, or put a resistor in series.',
      at: { components: ids.map((d) => d.c.id) },
    });
    for (const d of ids) bad.add(d.cluster);
  });

  // DC groups: nets joined through conducting elements (not current sources, capacitors or open
  // parts). Coupled groups: DC groups joined further through capacitors.
  const g = new IntSets(total);
  const cs = new IntSets(total);
  const touched = new Uint8Array(total);
  raw.forEach((e) => {
    for (const [a, b] of linksOf(e)) {
      g.union(a, b);
      cs.union(a, b);
    }
    if (e.kind === 'C') cs.union(e.a, e.b);
    for (const k of endsOf(e)) touched[k] = 1;
  });
  for (const pm of models.values()) for (const p of pm.used ?? Object.keys(pm.pinNet)) touched[pm.pinNet[p]] = 1;
  // Logic inputs draw no current: an input whose net reaches no GND and no source (an open push
  // button without a pull-down resistor, an unconnected chain) floats. A real CMOS input then
  // picks up any level (and may oscillate): never simulated as a defined level.
  {
    const anchored = new Set<number>();
    raw.forEach((e) => {
      if (e.kind === 'V') anchored.add(cs.find(e.p));
    });
    nets.forEach((n, k) => {
      if (n.isGround) anchored.add(cs.find(k));
    });
    raw.forEach((e, j) => {
      if (e.kind !== 'G') return;
      const own = rawOwner[j];
      const names = LOGIC_PINS[e.p.part].ins;
      const open = e.ins.flatMap((n, k) => (anchored.has(cs.find(n)) ? [] : [names[k]]));
      if (!open.length) return;
      const pins = own.binding!.pins;
      topology.push({
        code: 'sim-logic-floating',
        severity: 'error',
        message: `${own.name}: input${open.length > 1 ? 's' : ''} ${open.map((t) => `${LOGIC_TERM_NAMES[t] ?? t} (pin ${pins[t]})`).join(', ')} ${open.length > 1 ? 'are' : 'is'} floating (not connected to GND or a supply through anything), so ${open.length > 1 ? 'their levels are' : 'its level is'} undefined.`,
        hint: 'A CMOS input must always be driven: add a pull-down resistor (e.g. 10 kΩ to GND) or a pull-up (to VDD), e.g. for a push button that is open when released.',
        at: { components: [own.c.id], net: e.ins[e.ins.findIndex((n) => !anchored.has(cs.find(n)))] < nets.length ? e.ins[e.ins.findIndex((n) => !anchored.has(cs.find(n)))] : undefined },
      });
      bad.add(own.cluster);
    });
  }
  // A current source needs a closed path: through conducting parts at DC; in a transient
  // analysis a capacitor closes it too (the source charges it).
  const pathSets = rt.analysis === 'tran' ? cs : g;
  raw.forEach((e, j) => {
    if (e.kind !== 'I' || e.from === e.to || pathSets.find(e.from) === pathSets.find(e.to)) return;
    topology.push({
      code: 'sim-isource-open',
      severity: 'error',
      message: `${rawOwner[j].name} has no closed path: its current cannot flow${rt.analysis === 'tran' ? '' : ' at DC'}.`,
      hint: rt.analysis === 'tran' ? 'Connect a resistor (or another conducting path) between its terminals.' : 'Connect a resistor (or another conducting path) between its terminals. (A capacitor in the path only works in a transient analysis.)',
      at: { components: [rawOwner[j].c.id] },
    });
    bad.add(rawOwner[j].cluster);
  });
  const nodeOfPseudo = new Int32Array(total).fill(NET_OFF);
  const empty: Built = { elements: [], owner: [], models: new Map(), nodeOfNet: new Int32Array(nets.length).fill(NET_OFF), nodeKeys: [], charge: [], bad, topology, reference };
  if (bad.size) return empty;

  const groups = new Map<number, number[]>();
  for (let k = 0; k < total; k++) if (touched[k]) groups.set(g.find(k), [...(groups.get(g.find(k)) ?? []), k]);
  // Coupled group root → its DC groups (in order of first node).
  const coupled = new Map<number, number[][]>();
  for (const members of groups.values()) {
    const r = cs.find(members[0]);
    coupled.set(r, [...(coupled.get(r) ?? []), members]);
  }
  const groundUsed = [...groups.values()].some((m) => m.some((k) => k < nets.length && nets[k].isGround));
  const nodeKeys: string[] = [];
  const keyOf = (k: number) => (k < nets.length ? nets[k].key : innerKeys[k - nets.length]);
  const partsOn = (members: number[]) => {
    const set = new Set(members);
    return [...models.values()].filter((pm) => Object.values(pm.pinNet).some((n) => set.has(n)));
  };
  const names = (list: PartModel[]) => `${list.slice(0, 4).map((p) => p.name).join(', ')}${list.length > 4 ? ' …' : ''}`;
  const islands: { set: Set<number>; row: number }[] = [];
  const islandParts: PartModel[] = [];
  const islandNets: string[] = [];
  for (const [root, dcGroups] of coupled) {
    const all = dcGroups.flat();
    let ref = all.find((k) => k < nets.length && nets[k].isGround);
    if (ref === undefined) {
      // A voltage source in the coupled group sets 0 V at its − terminal: a supply first (MEGO, battery,
      // Zoolark, a schematic source …), a VEGO (ammeter / ohmmeter test source) only when nothing else.
      const vs = raw.map((e, k) => ({ e, k })).filter(({ e }) => e.kind === 'V' && cs.find(e.p) === root);
      const v = vs.find(({ k }) => rawOwner[k].binding?.model !== 'vego') ?? vs[0];
      const shown = partsOn(all);
      if (v && v.e.kind === 'V') {
        ref = v.e.n;
        const src = rawOwner[v.k];
        const model = supplyModel(src);
        // Joined to a grounded part of the drawing only through a current source: probably meant to be
        // one circuit, so say so (its voltages are still defined, relative to this source).
        const viaCurrent = groundUsed && raw.some((e) => e.kind === 'I' && (cs.find(e.from) === root) !== (cs.find(e.to) === root));
        // An ohmmeter on a part with no GND: its COM is the natural 0 V; nothing to report.
        if (model !== 'vego' || groundUsed) reference.push(
          viaCurrent
            ? {
                code: 'sim-floating',
                severity: 'warning',
                message: `Part of the circuit (${names(shown)}) is connected to the GND part only through a current source; its voltages are measured from the − terminal of ${src.name}.`,
                hint: 'Connect it to GND as well if it is meant to be one circuit.',
                at: { components: shown.map((p) => p.component), net: ref < nets.length ? ref : undefined },
              }
            : {
                code: 'sim-reference',
                severity: 'info',
                message: `Using the ${model === 'zoolark' ? 'GND terminal' : model === 'mego-dual' ? 'common GND (COM)' : 'negative (−) terminal'} of ${referenceLabel(src)} as the 0 V reference${groundUsed ? ' for this circuit (it has no GND connection)' : ''}.`,
                hint: PHYSICAL_SUPPLIES.has(model ?? '') ? undefined : 'Add a GND symbol to choose the 0 V reference yourself.',
                at: { components: [src.c.id], net: ref < nets.length ? ref : undefined },
              },
        );
      } else {
        const i = raw.find((e) => e.kind === 'I' && cs.find(e.from) === root);
        if (i && i.kind === 'I') {
          ref = Math.min(...groups.get(g.find(i.from))!);
          reference.push({
            code: 'sim-reference',
            severity: 'info',
            message: `No GND symbol: voltages are measured from net ${keyOf(ref)} (0 V).`,
            hint: 'Add a GND symbol to choose the 0 V reference yourself.',
            at: { net: ref < nets.length ? ref : undefined },
          });
        } else {
          // No reference and nothing driving it: genuinely floating (underdetermined).
          for (const k of all) nodeOfPseudo[k] = NET_FLOATING;
          const visible = all.filter((k) => k < nets.length && nets[k].terminals.filter((t) => !boards.has(t.component)).length + nets[k].wires.length + nets[k].labels.length >= 2);
          if (visible.length) {
            reference.push({
              code: 'sim-floating',
              severity: 'warning',
              message: `${visible.length === 1 ? `Net ${nets[visible[0]].key} is` : `Nets ${visible.slice(0, 4).map((k) => nets[k].key).join(', ')}${visible.length > 4 ? ' …' : ''} are`} floating: not connected to GND or a source, so the voltage is undefined.`,
              hint: 'Nothing connects it to the rest of the circuit (an open switch, or a loose wire?). Add a resistor to GND, or close the path.',
              at: { components: shown.map((p) => p.component), net: visible[0] },
            });
          }
          continue;
        }
      }
    }
    for (const members of dcGroups) {
      const hasRef = members.includes(ref);
      for (const k of members) {
        if (k === ref) nodeOfPseudo[k] = -1;
        else nodeOfPseudo[k] = nodeKeys.push(keyOf(k)) - 1;
      }
      if (!hasRef) {
        // Joined to the reference only through capacitors: one KCL row of the group (redundant
        // at DC, the group's currents sum to zero) is replaced by charge conservation.
        islands.push({ set: new Set(members), row: members[0] });
        islandParts.push(...partsOn(members).filter((p) => !islandParts.includes(p)));
        islandNets.push(...members.filter((k) => k < nets.length).map((k) => nets[k].key));
      }
    }
  }
  if (islands.length) {
    reference.push({
      code: 'sim-cap-coupled',
      severity: 'info',
      message: `${islandNets.length === 1 ? `Net ${islandNets[0]} is` : `Nets ${islandNets.slice(0, 4).join(', ')}${islandNets.length > 4 ? ' …' : ''} are`} joined to the rest of the circuit only through capacitors: the DC level there assumes every capacitor was uncharged at switch-on (charge is conserved).`,
      hint: 'In a real circuit leakage sets this level over time. Add a resistor to GND (a bias resistor) to fix it.',
      at: { components: islandParts.map((p) => p.component) },
    });
  }

  // Final elements (floating ones dropped) and part bookkeeping.
  const elements: Element[] = [];
  const owner: string[] = [];
  const remap = new Map<number, number>();
  raw.forEach((e, j) => {
    const ends = endsOf(e);
    if (ends.some((k) => nodeOfPseudo[k] < -1)) return;
    const m = (k: number) => nodeOfPseudo[k];
    if (e.kind === 'P' && !remap.has(e.el)) return; // its device was dropped
    remap.set(j, elements.length);
    elements.push(
      e.kind === 'P' ? { ...e, el: remap.get(e.el)! }
      : isDevice(e) ? mapDevice(e, m)
      : e.kind === 'V' ? { ...e, p: m(e.p), n: m(e.n) } : e.kind === 'I' ? { ...e, from: m(e.from), to: m(e.to) } : e.kind === 'D' ? { ...e, a: m(e.a), k: m(e.k) } : { ...e, a: m(e.a), b: m(e.b) },
    );
    owner.push(rawOwner[j].c.id);
  });
  for (const pm of models.values()) {
    if ((pm.used ?? Object.keys(pm.pinNet)).some((p) => nodeOfPseudo[pm.pinNet[p]] === NET_FLOATING)) pm.status = 'floating';
    for (const p of Object.keys(pm.pinCurrent)) pm.pinCurrent[p] = pm.pinCurrent[p].filter((x) => remap.has(x.el)).map((x) => ({ el: remap.get(x.el)!, sign: x.sign }));
    if (pm.junction !== undefined) pm.junction = remap.get(pm.junction);
    if (pm.timerEl !== undefined) pm.timerEl = remap.get(pm.timerEl);
    if (pm.logicEl !== undefined) pm.logicEl = remap.get(pm.logicEl);
    if (pm.segments) for (const sg of Object.keys(pm.segments)) pm.segments[sg] = remap.get(pm.segments[sg])!;
    if (pm.inst) {
      for (const [k, el] of Object.entries(pm.inst.el)) {
        const r = remap.get(el);
        if (r === undefined) delete pm.inst.el[k];
        else pm.inst.el[k] = r;
      }
    }
  }
  const charge: ChargeRow[] = [];
  for (const isl of islands) {
    const terms = new Map<number, number>();
    for (const e of raw) {
      if (e.kind !== 'C') continue;
      const ina = isl.set.has(e.a);
      if (ina === isl.set.has(e.b)) continue;
      // Charge on the plate inside the island: C·(v_inside − v_outside).
      const [pin, pout] = ina ? [e.a, e.b] : [e.b, e.a];
      for (const [k, s] of [[pin, 1], [pout, -1]] as const) {
        const node = nodeOfPseudo[k];
        if (node >= 0) terms.set(node, (terms.get(node) ?? 0) + s * e.c);
      }
    }
    const max = Math.max(...[...terms.values()].map(Math.abs));
    charge.push({ row: nodeOfPseudo[isl.row], terms: [...terms].map(([k, v]) => [k, v / max] as [number, number]) });
  }
  return { elements, owner, models, nodeOfNet: nodeOfPseudo.slice(0, nets.length), nodeKeys, charge, bad, topology, reference };
}
