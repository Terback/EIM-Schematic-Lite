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

export type ExampleCategory = 'Basics' | 'RC circuits' | 'Diodes' | 'Transistors' | 'Op-amps' | 'Timers';
export const EXAMPLE_CATEGORIES: ExampleCategory[] = ['Basics', 'RC circuits', 'Diodes', 'Transistors', 'Op-amps', 'Timers'];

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
    limitation: 'Schematic only: on the breadboard only 555 timers are simulated in DIP form, so an op-amp build has no model yet.',
    flagship: true,
  },
  { id: 'ne555-astable', title: 'NE555 Astable', summary: 'An NE555 blinks a red LED at about 6.8 Hz from MEGO 9 V.', category: 'Timers', analysis: 'tran', views: { schematic: true, breadboard: true }, flagship: true },
  { id: 'battery-led', title: 'Battery and LED', summary: 'A 9 V battery pack, 470 Ω and a red LED: about 15 mA.', category: 'Basics', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'led-switch', title: 'LED and Switch', summary: 'MEGO 5 V, a switch, 330 Ω and a red LED: click the switch while running.', category: 'Basics', analysis: 'dc', views: { schematic: true, breadboard: true } },
  { id: 'rc-charging', title: 'RC Charging', summary: 'MEGO 5 V charges 100 µF through 10 kΩ from empty: τ = 1 s.', category: 'RC circuits', analysis: 'tran', views: { schematic: true, breadboard: true } },
  { id: 'loaded-potentiometer', title: 'Loaded Potentiometer', summary: 'A 10 kΩ potentiometer divider loaded by 10 kΩ, measured with VEGO.', category: 'Basics', analysis: 'dc', views: { schematic: true, breadboard: true } },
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
