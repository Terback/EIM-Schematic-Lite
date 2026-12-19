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

export type ExampleCategory = 'Basics' | 'RC circuits' | 'RL and RLC' | 'Diodes' | 'Transistors' | 'Op-amps' | 'Timers' | 'EIM instruments';
export const EXAMPLE_CATEGORIES: ExampleCategory[] = ['Basics', 'RC circuits', 'RL and RLC', 'Diodes', 'Transistors', 'Op-amps', 'Timers', 'EIM instruments'];

const NO_BUILD = 'Schematic only: no breadboard build has been made for this example yet.';
const NO_INDUCTOR = 'Schematic only: no breadboard build has been made for this example yet (the Breadboard Library has axial and radial inductors).';
const NO_DIP_TL072 = 'Schematic only: no breadboard build has been made for this TL072 example on ±12 V yet (the TL072 DIP-8 package is in the Breadboard Library; the LM358 examples have builds).';
const NO_BUILD_LM358 = 'Schematic only: no breadboard build has been made for this example yet (the LM358 examples have builds).';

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
    limitation: 'Schematic only: the 10 V peak input is beyond the ±4 V of the Zoolark generator, so there is no breadboard build.',
    flagship: true,
  },
  { id: 'bjt-led-switch', title: 'BJT LED Switch', summary: 'A 2N3904 in saturation switches a red LED from a 5 V supply.', category: 'Transistors', analysis: 'dc', views: { schematic: true, breadboard: true }, flagship: true },
  {
    id: 'op-amp-inverting-amplifier',
    title: 'Op-Amp Inverting Amplifier',
    summary: 'A TL072 with 10 kΩ and 47 kΩ: gain −4.7 on a 1 kHz sine.',
    category: 'Op-amps',
    analysis: 'tran',
    views: { schematic: true, breadboard: false },
    limitation: NO_DIP_TL072,
    flagship: true,
  },
  { id: 'ne555-astable', title: 'NE555 Astable', summary: 'An NE555 blinks a red LED at about 6.8 Hz from MEGO 9 V.', category: 'Timers', analysis: 'tran', views: { schematic: true, breadboard: true }, flagship: true },
  { id: 'battery-led', title: 'Battery and LED', summary: 'A 9 V battery pack, 470 Ω and a red LED: about 15 mA.', category: 'Basics', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'led-switch', title: 'LED and Switch', summary: 'MEGO 5 V, a switch, 330 Ω and a red LED: click the switch while running.', category: 'Basics', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'rc-charging', title: 'RC Charging', summary: 'MEGO 5 V charges 100 µF through 10 kΩ from empty: τ = 1 s.', category: 'RC circuits', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'series-parallel', title: 'Series and Parallel Resistors', summary: '12 V across 1 kΩ, 2 kΩ ∥ 6 kΩ and 500 Ω: 4 mA total, split 3 : 1.', category: 'Basics', analysis: 'dc', views: { schematic: true, breadboard: false }, limitation: NO_BUILD },
  { id: 'kirchhoff-laws', title: 'Kirchhoff’s Laws', summary: 'Two sources feed one node: node voltage and branch currents from KCL and KVL.', category: 'Basics', analysis: 'dc', views: { schematic: true, breadboard: false }, limitation: NO_BUILD },
  { id: 'rc-high-pass', title: 'RC High-Pass Filter', summary: 'A sine and a square wave through 100 nF and 1 kΩ: attenuation and edge spikes.', category: 'RC circuits', analysis: 'tran', views: { schematic: true, breadboard: false }, limitation: NO_BUILD },
  { id: 'rl-circuit', title: 'RL Circuit', summary: 'A 0–5 V pulse into 100 Ω and 10 mH: the current rises with τ = L / R = 0.1 ms.', category: 'RL and RLC', analysis: 'tran', views: { schematic: true, breadboard: false }, limitation: NO_INDUCTOR },
  { id: 'rlc-step-response', title: 'RLC Step Response', summary: 'Series RLC with 20 Ω (ringing) and 200 Ω (critically damped).', category: 'RL and RLC', analysis: 'tran', views: { schematic: true, breadboard: false }, limitation: NO_INDUCTOR },
  { id: 'ce-amplifier', title: 'Common-Emitter Amplifier', summary: 'A 2N3904 amplifier with divider bias: gain about −2.2.', category: 'Transistors', analysis: 'tran', views: { schematic: true, breadboard: false }, limitation: NO_BUILD },
  { id: 'mosfet-switch', title: 'MOSFET LED Switch', summary: 'A 2N7000 driven by a 0–5 V square wave switches a green LED.', category: 'Transistors', analysis: 'tran', views: { schematic: true, breadboard: false }, limitation: NO_BUILD },
  { id: 'op-amp-non-inverting-amplifier', title: 'Op-Amp Non-Inverting Amplifier', summary: 'A TL072 with gain 1 + 47k / 10k = 5.7, in phase.', category: 'Op-amps', analysis: 'tran', views: { schematic: true, breadboard: false }, limitation: NO_DIP_TL072 },
  { id: 'voltage-follower', title: 'Voltage Follower', summary: 'An LM358 buffer keeps a divider at 4.5 V under a 1 kΩ load.', category: 'Op-amps', analysis: 'dc', views: { schematic: true, breadboard: false }, limitation: NO_BUILD_LM358 },
  { id: 'active-low-pass-filter', title: 'Active Low-Pass Filter', summary: 'A Sallen–Key filter with an LM358: f0 ≈ 1.07 kHz, 40 dB per decade.', category: 'Op-amps', analysis: 'tran', views: { schematic: true, breadboard: false }, limitation: NO_BUILD_LM358 },
  { id: 'ne555-monostable', title: 'NE555 Monostable', summary: 'One 110 ms pulse per trigger: T = 1.1 R C.', category: 'Timers', analysis: 'tran', views: { schematic: true, breadboard: false }, limitation: NO_BUILD },
  { id: 'mego-vego-ohms-law', title: 'MEGO and VEGO: Ohm’s Law', summary: 'MEGO 9 V on 1 kΩ + 2 kΩ, VEGO as ammeter and voltmeter.', category: 'EIM instruments', analysis: 'dc', views: { schematic: true, breadboard: false }, limitation: NO_BUILD },
  { id: 'vego-ohmmeter', title: 'VEGO as an Ohmmeter', summary: 'VEGO in Ω mode reads 6.9 kΩ and 1 MΩ.', category: 'EIM instruments', analysis: 'dc', views: { schematic: true, breadboard: false }, limitation: NO_BUILD },
  { id: 'loaded-potentiometer', title: 'Loaded Potentiometer', summary: 'A 10 kΩ potentiometer divider loaded by 10 kΩ, measured with VEGO.', category: 'Basics', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'lm358-voltage-follower', title: 'LM358 Voltage Follower', summary: 'Both amplifiers of one LM358 buffer two dividers (4.5 V and 3.6 V) into 1 kΩ loads, from MEGO 9 V.', category: 'Op-amps', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'lm358-inverting-amplifier', title: 'LM358 Inverting Amplifier', summary: 'Single 9 V supply, buffered 4.5 V reference: a Zoolark sine amplified by −4.7 around mid-supply.', category: 'Op-amps', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'lm358-non-inverting-amplifier', title: 'LM358 Non-Inverting Amplifier', summary: 'Gain 3.2 on a 1.0–2.0 V sine, next to a follower on the second amplifier.', category: 'Op-amps', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'lm358-voltage-comparator', title: 'LM358 Voltage Comparator', summary: 'A triangle against 4.5 V: amplifier A lights a red LED above it, amplifier B a green LED below.', category: 'Op-amps', analysis: 'tran', views: { schematic: true, breadboard: true } },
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
