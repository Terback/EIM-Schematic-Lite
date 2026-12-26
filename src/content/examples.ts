// Example Library (V2, More → Examples…). Separate from Experiments (More → Experiments…), which
// stay as they are. Each example is ONE generated document (examples/v2/library/<id>.schematic.json:
// schematic left, breadboard build right, explanation, probes and simulation setup), built by
// src/sim/examples/library.ts from the same validated drawings as examples/v2 and checked by its
// test (readings, no cross-connection, M7 equivalence). The user chooses which views to open;
// opening makes an untitled, editable copy and remembers the original for Reset. Bundled files are
// never written.
//
// Practice examples of the application, not official EIM curriculum.
import type { SchematicDoc } from '../types';
import { parseProject } from '../persistence/serialize';
import { selectViews, type ViewSelection } from './exampleViews';

export type ExampleCategory = 'Basics' | 'RC circuits' | 'RL and RLC' | 'Diodes' | 'Transistors' | 'Op-amps' | 'Timers' | 'Digital Circuits & Logic' | 'EIM instruments';
export const EXAMPLE_CATEGORIES: ExampleCategory[] = ['Basics', 'RC circuits', 'RL and RLC', 'Diodes', 'Transistors', 'Op-amps', 'Timers', 'Digital Circuits & Logic', 'EIM instruments'];


export interface ExampleEntry {
  id: string;
  title: string;
  summary: string;
  category: ExampleCategory;
  analysis: 'dc' | 'tran';
  /** Views the example has (an example without a build says why in `limitation`). */
  views: { schematic: boolean; breadboard: boolean };
  /** Shown in the list when there is no breadboard build. */
  limitation?: string;
  flagship?: boolean;
}

export const EXAMPLES: ExampleEntry[] = [
  { id: 'voltage-divider', title: 'Voltage Divider', summary: 'MEGO 9 V across 1 kΩ and 2 kΩ: Vout = 6 V.', category: 'Basics', analysis: 'dc', views: { schematic: true, breadboard: true }, flagship: true },
  { id: 'potentiometer-led-dimmer', title: 'Potentiometer LED Dimmer', summary: 'A 1 kΩ potentiometer as a variable resistor sets the LED current.', category: 'Basics', analysis: 'dc', views: { schematic: true, breadboard: true }, flagship: true },
  { id: 'rc-charge-discharge', title: 'RC Charging and Discharging', summary: 'A 0 V ↔ 2 V square wave charges and discharges 1 µF through 1 kΩ (τ = 1 ms).', category: 'RC circuits', analysis: 'tran', views: { schematic: true, breadboard: true }, flagship: true },
  { id: 'rc-low-pass', title: 'RC Low-Pass Filter', summary: 'Zoolark drives a 1 kHz sine into 1 kΩ / 159 nF: at the cut-off frequency the output is 1/√2 of the input.', category: 'RC circuits', analysis: 'tran', views: { schematic: true, breadboard: true }, flagship: true },
  {
    id: 'half-wave-rectifier',
    title: 'Half-Wave Rectifier',
    summary: 'A 1N4001 and a 100 µF smoothing capacitor turn a 10 V, 50 Hz sine into DC with ripple.',
    category: 'Diodes',
    analysis: 'tran',
    views: { schematic: true, breadboard: false },
    limitation: 'Schematic only: the 10 V peak input is beyond the ±4 V of the Zoolark generator, and EEDraw has no transformer or mains AC source, so there is no breadboard build.',
    flagship: true,
  },
  { id: 'bjt-led-switch', title: 'BJT LED Switch', summary: 'A 2N3904 in saturation switches a red LED from a 5 V supply.', category: 'Transistors', analysis: 'dc', views: { schematic: true, breadboard: true }, flagship: true },
  {
    id: 'op-amp-inverting-amplifier',
    title: 'Op-Amp Inverting Amplifier',
    summary: 'A TL072 on MEGO Dual ±12 V with 10 kΩ and 47 kΩ: gain −4.7 on a 1 kHz sine from Zoolark.',
    category: 'Op-amps',
    analysis: 'tran',
    views: { schematic: true, breadboard: true },
    flagship: true,
  },
  { id: 'ne555-astable', title: 'NE555 Astable', summary: 'An NE555 blinks a red LED at about 6.8 Hz from MEGO 9 V.', category: 'Timers', analysis: 'tran', views: { schematic: true, breadboard: true }, flagship: true },
  { id: 'battery-led', title: 'Battery and LED', summary: 'A 9 V battery pack, 470 Ω and a red LED: about 15 mA.', category: 'Basics', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'led-switch', title: 'LED and Switch', summary: 'MEGO 5 V, a switch, 330 Ω and a red LED: click the switch while running.', category: 'Basics', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'rc-charging', title: 'RC Charging', summary: 'MEGO 5 V charges 100 µF through 10 kΩ from empty: τ = 1 s.', category: 'RC circuits', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'series-parallel', title: 'Series and Parallel Resistors', summary: 'MEGO at 12 V across 1 kΩ, 2 kΩ ∥ 6 kΩ and 500 Ω: 4 mA total, split 3 : 1.', category: 'Basics', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'kirchhoff-laws', title: 'Kirchhoff’s Laws', summary: 'Two MEGOs (10 V and 5 V) feed one node through 1 kΩ, 2 kΩ and 2.2 kΩ: V(A) = 6.818 V, and the currents obey KCL.', category: 'Basics', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'rc-high-pass', title: 'RC High-Pass Filter', summary: 'Zoolark square wave (±1 V, 200 Hz) through 100 nF into 1 kΩ: each edge gives a ±2 V spike that decays with τ = 0.1 ms.', category: 'RC circuits', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'rl-circuit', title: 'RL Circuit', summary: 'A 0–4 V, 1 kHz square wave into 470 Ω and 47 mH: the current rises and falls with τ = L / R = 0.1 ms.', category: 'RL and RLC', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'rlc-step-response', title: 'RLC Step Response', summary: 'A 0–4 V step into 200 Ω, 100 mH and 100 nF (underdamped): the capacitor overshoots to 6.9 V and rings at about 1.6 kHz.', category: 'RL and RLC', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'ce-amplifier', title: 'Common-Emitter Amplifier', summary: 'A 2N3904 with divider bias on MEGO 12 V amplifies a 200 mVpp Zoolark sine to about 430 mVpp, inverted (gain ≈ −2.15).', category: 'Transistors', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'mosfet-switch', title: 'MOSFET LED Switch', summary: 'A Zoolark 0–4 V, 1 Hz square wave on the gate of a 2N7000 blinks a green LED from MEGO 12 V (about 20.6 mA).', category: 'Transistors', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'op-amp-non-inverting-amplifier', title: 'Op-Amp Non-Inverting Amplifier', summary: 'A TL072 on MEGO Dual ±12 V with gain 1 + 47k / 10k = 5.7, in phase.', category: 'Op-amps', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'voltage-follower', title: 'Voltage Follower', summary: 'MEGO 9 V: a divider loaded by 1 kΩ collapses to 0.75 V; through an LM358 follower it stays at 4.5 V.', category: 'Op-amps', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'active-low-pass-filter', title: 'Active Low-Pass Filter', summary: 'A Sallen–Key LM358 filter on MEGO Dual ±12 V: f0 ≈ 1.07 kHz; a 2 Vpp, 1 kHz Zoolark sine comes out at 1.58 Vpp.', category: 'Op-amps', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'ne555-monostable', title: 'NE555 Monostable', summary: 'Each falling edge of a Zoolark square wave triggers one 110 ms LED pulse: T = ln 3 · R C ≈ 1.1 R C.', category: 'Timers', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'mego-vego-ohms-law', title: 'MEGO and VEGO: Ohm’s Law', summary: 'MEGO 9 V on 1 kΩ + 2 kΩ, one VEGO as ammeter (3.000 mA) and one as voltmeter (6.000 V).', category: 'EIM instruments', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'vego-ohmmeter', title: 'VEGO as an Ohmmeter', summary: 'Two VEGOs in Ω mode read 4.7 kΩ + 2.2 kΩ = 6.9 kΩ and 1 MΩ on unpowered resistors.', category: 'EIM instruments', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'loaded-potentiometer', title: 'Loaded Potentiometer', summary: 'A 10 kΩ potentiometer divider loaded by 10 kΩ, measured with VEGO.', category: 'Basics', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'lm358-voltage-follower', title: 'LM358 Voltage Follower', summary: 'Both amplifiers of one LM358 buffer two dividers (4.5 V and 3.6 V) into 1 kΩ loads, from MEGO 9 V.', category: 'Op-amps', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'lm358-inverting-amplifier', title: 'LM358 Inverting Amplifier', summary: 'Single 9 V supply, buffered 4.5 V reference: a Zoolark sine amplified by −4.7 around mid-supply.', category: 'Op-amps', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'lm358-non-inverting-amplifier', title: 'LM358 Non-Inverting Amplifier', summary: 'Gain 3.2 on a 1.0–2.0 V sine, next to a follower on the second amplifier.', category: 'Op-amps', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'lm358-voltage-comparator', title: 'LM358 Voltage Comparator', summary: 'A triangle against 4.5 V: amplifier A lights a red LED above it, amplifier B a green LED below.', category: 'Op-amps', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'three-led-sequencer', title: 'Three LED Sequencer', summary: 'An NE555 clock (≈ 2.1 Hz) steps a CD4017B through red, yellow and green; Q3 resets the count, so the cycle has three steps.', category: 'Digital Circuits & Logic', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'ten-led-chaser', title: 'Ten LED Chaser', summary: 'An NE555 clock (≈ 4.5 Hz) runs a CD4017B decade counter: ten LEDs light one after another, CARRY OUT at f / 10.', category: 'Digital Circuits & Logic', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'traffic-light-controller', title: 'Traffic Light Controller', summary: 'A CD4017B counts NE555 clock pulses: red for 5 steps (CARRY OUT), green for 4 (Q5–Q8 through diodes), yellow for 1 (Q9).', category: 'Digital Circuits & Logic', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'push-button-digital-counter', title: 'Push Button Digital Counter', summary: 'A push button, debounced by an RC network and two CD4093B Schmitt gates, clocks a CD4026B that drives a seven-segment display.', category: 'Digital Circuits & Logic', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'automatic-digital-counter', title: 'Automatic Digital Counter', summary: 'An NE555 clock (≈ 4.5 Hz) drives a CD4026B and a seven-segment display through 0 … 9; CARRY OUT repeats at f / 10.', category: 'Digital Circuits & Logic', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'push-button-toggle', title: 'Push Button Toggle', summary: 'A debounced push button clocks a CD4013B flip-flop wired as a toggle (Q̄ → D): each press turns the LED on or off.', category: 'Digital Circuits & Logic', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'clock-frequency-divider', title: 'Clock Frequency Divider', summary: 'Two CD4013B toggle flip-flops divide a 1 kHz Zoolark square wave by 2 and by 4; the Zoolark scope shows 500 Hz and 250 Hz.', category: 'Digital Circuits & Logic', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'schmitt-trigger-oscillator', title: 'Schmitt Trigger Oscillator', summary: 'One CD4093B Schmitt NAND gate, 100 kΩ and 10 nF oscillate at about 1.15 kHz; the Zoolark scope shows the capacitor between the two thresholds.', category: 'Digital Circuits & Logic', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'shift-register-8-led', title: '8-bit LED Shift Register', summary: 'A 74HC595 with DATA, CLOCK and LATCH controls: clock bits in one by one, then latch them onto eight LEDs.', category: 'Digital Circuits & Logic', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'led-memory-register', title: 'LED Memory Register', summary: 'A 74HC595 keeps the LED pattern in its storage register while new bits shift in; LATCH updates it, OE blanks it, CLEAR empties the shift register.', category: 'Digital Circuits & Logic', analysis: 'dc', views: { schematic: true, breadboard: true } },
];

export const EXAMPLE_NOTE = 'Practice examples of the application, not official EIM curriculum.';

// The files are separate chunks, fetched only when an example is opened.
const FILES = import.meta.glob('../../examples/v2/library/*.schematic.json', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;

/** The example document with every view (throws a readable error when it cannot be read). */
export async function loadExampleDoc(id: string): Promise<SchematicDoc> {
  const load = FILES[`../../examples/v2/library/${id}.schematic.json`];
  if (!load) throw new Error(`The example “${id}” is missing from this build.`);
  return parseProject(await load()).doc;
}

/** What the user selected, restricted to the views the example has. */
export function effectiveSelection(e: ExampleEntry, sel: ViewSelection): ViewSelection {
  return { schematic: sel.schematic && e.views.schematic, breadboard: sel.breadboard && e.views.breadboard, explanation: sel.explanation };
}

export async function exampleDoc(e: ExampleEntry, sel: ViewSelection): Promise<SchematicDoc> {
  return selectViews(await loadExampleDoc(e.id), effectiveSelection(e, sel));
}

export function exampleFileName(e: ExampleEntry): string {
  return `${e.id}.schematic.json`;
}

/** Case-insensitive search over title, summary and category. */
export function filterExamples(list: ExampleEntry[], query: string, category: ExampleCategory | 'all'): ExampleEntry[] {
  const q = query.trim().toLowerCase();
  return list.filter((e) => (category === 'all' || e.category === category) && (!q || `${e.title} ${e.summary} ${e.category}`.toLowerCase().includes(q)));
}
