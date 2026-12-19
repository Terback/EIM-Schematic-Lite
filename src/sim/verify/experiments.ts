// Experiment templates (V2 Milestone 7). A template is a read-only pair of files: the circuit as a
// schematic and a finished breadboard build. Starting one opens an UNTITLED COPY of the schematic
// (the template itself is never changed or overwritten) and keeps the original as the reference
// of the comparison, so editing the copy never changes what the build is checked against.
//
// No official EIM experiment has been supplied yet: these templates are the V2 practice examples
// (examples/v2/29–36, the same files the breadboard equivalence test checks, with the builds of
// examples/v2/verify) and are labelled as
// such. Official experiments are added here, with `official: true`, only from EIM's own material.

export interface ExperimentTemplate {
  id: string;
  title: string;
  summary: string;
  /** EIM's own experiment (never set without EIM material). */
  official: boolean;
  schematic: string;
  breadboard: string;
  /** Builds to check against the schematic: other correct layouts and builds with one mistake each. */
  builds: { file: string; title: string; correct: boolean }[];
}

export const TEMPLATE_NOTE =
  'Practice examples of EIM Circuit Studio, not official EIM experiments. Official experiments will be added when EIM provides them.';

export const EXPERIMENTS: ExperimentTemplate[] = [
  { id: '29-divider', title: 'Voltage divider', summary: 'MEGO 9 V, 1 kΩ and 2 kΩ: Vout = 6 V.', official: false, schematic: '29-divider-schematic', breadboard: '29-divider-breadboard', builds: [{ file: 'verify/29-divider-equivalent', title: 'Another layout', correct: true }, { file: 'verify/29-divider-wrong-column', title: 'Find the mistake: wrong column', correct: false }] },
  { id: '30-led-switch', title: 'LED and switch', summary: 'MEGO 5 V, a switch, 330 Ω and a red LED.', official: false, schematic: '30-led-switch-schematic', breadboard: '30-led-switch-breadboard', builds: [{ file: 'verify/30-led-switch-equivalent', title: 'Another layout', correct: true }, { file: 'verify/30-led-switch-led-reversed', title: 'Find the mistake: the LED', correct: false }] },
  { id: '31-potentiometer', title: 'Potentiometer', summary: 'A 10 kΩ potentiometer as a divider, loaded by 10 kΩ, measured with VEGO.', official: false, schematic: '31-potentiometer-schematic', breadboard: '31-potentiometer-breadboard', builds: [] },
  { id: '32-rc-charging', title: 'RC charging', summary: 'MEGO, 10 kΩ and a 100 µF electrolytic capacitor charging (transient).', official: false, schematic: '32-rc-charging-schematic', breadboard: '32-rc-charging-breadboard', builds: [{ file: 'verify/32-rc-charging-cap-reversed', title: 'Find the mistake: the capacitor', correct: false }] },
  { id: '33-zoolark-low-pass', title: 'RC low-pass with Zoolark', summary: 'Zoolark generator and scope on a 1 kΩ / 159 nF low-pass filter.', official: false, schematic: '33-zoolark-low-pass-schematic', breadboard: '33-zoolark-low-pass-breadboard', builds: [{ file: 'verify/33-low-pass-cap-shorted', title: 'Find the mistake: the capacitor', correct: false }] },
  { id: '34-bjt-switch', title: 'Transistor switch', summary: 'A 2N3904 switching a red LED (a slide switch on the breadboard).', official: false, schematic: '34-bjt-switch-schematic', breadboard: '34-bjt-switch-breadboard', builds: [{ file: 'verify/34-bjt-transistor-reversed', title: 'Find the mistake: the transistor', correct: false }] },
  { id: '35-555-astable', title: '555 astable', summary: 'An NE555 astable blinking a red LED, powered by MEGO.', official: false, schematic: '35-555-astable-schematic', breadboard: '35-555-astable-breadboard', builds: [{ file: 'verify/35-555-missing-jumper', title: 'Find the mistake: it does not blink', correct: false }] },
  {
    id: '36-rc-charge-discharge',
    title: 'RC charging and discharging',
    summary: 'Zoolark 100 Hz square wave (0 V ↔ 2 V) on 1 kΩ and 1 µF: the capacitor charges and discharges.',
    official: false,
    schematic: '36-rc-charge-discharge-schematic',
    breadboard: '36-rc-charge-discharge-breadboard',
    builds: [{ file: 'verify/36-rc-no-ground', title: 'Find the mistake: no discharge', correct: false }],
  },
  { id: '37-battery-led', title: 'Battery and LED', summary: 'A 9 V battery pack, 470 Ω and a red LED: about 15 mA.', official: false, schematic: '37-battery-led-schematic', breadboard: '37-battery-led-breadboard', builds: [] },
];

// The files are bundled as separate chunks, fetched only when a template is opened.
const FILES = import.meta.glob(['../../../examples/v2/{29,30,31,32,33,34,35,36,37}-*.schematic.json', '../../../examples/v2/verify/*.schematic.json'], { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;

/** The text of a template file (`29-divider-schematic`, `verify/29-divider-wrong-column` …). */
export async function templateText(file: string): Promise<string> {
  const load = FILES[`../../../examples/v2/${file}.schematic.json`];
  if (!load) throw new Error(`The template file ${file} is missing.`);
  return load();
}
