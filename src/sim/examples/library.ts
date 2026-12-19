// Example Library generator (V2): builds examples/v2/library/<id>.schematic.json from the validated
// drawings of build.ts (schematic left, breadboard right, `combineViews`) and adds the explanation.
// Written by src/sim/examples/library.test.ts with UPDATE_V2_EXAMPLES=1; the same test checks every
// file. Not imported by the app (the app reads the generated files through src/content/examples.ts).
//
// Theory values are worked out in the text; "simulated" values are the ones the test pins.

import type { Explanation, GuideStep, SchematicDoc, SymbolDef } from '../../types';
import { BUILTIN_BY_ID } from '../../library/builtin/symbols';
import { combineViews } from '../../content/exampleViews';
import { EXAMPLES, type ExampleEntry } from '../../content/examples';
import { MEGO, VEGO, ZOOLARK } from '../testSymbols';
import { libraryParts, type Example } from './build';

const OFFICIAL: Record<string, SymbolDef> = { [MEGO.id]: MEGO, [VEGO.id]: VEGO, [ZOOLARK.id]: ZOOLARK };
const symOf = (id: string): SymbolDef => BUILTIN_BY_ID[id] ?? OFFICIAL[id];

const T = String.raw;

/** Guide steps shared by every example; `needs` skips what the opened views do not contain. */
function guide(e: ExampleEntry, extra: GuideStep[] = []): GuideStep[] {
  const steps: GuideStep[] = [
    {
      text:
        e.analysis === 'dc'
          ? 'Press {run} to simulate. The DC operating point is solved and every probe tag shows its reading.'
          : 'Press {run} to simulate. This example is set to **Transient**: the waveforms of the probes open in the waveform viewer.',
      target: 'sim-run',
      needs: ['circuit'],
    },
    { text: 'The analysis selector next to Run switches between **DC** and **Transient**. {setup} sets the run time.', target: 'sim-analysis', needs: ['circuit'] },
    { text: 'While the simulation runs, hover any pin or wire to read its voltage. Press {stop} to return to editing.', needs: ['circuit'] },
    { text: 'To measure somewhere else, choose {probe} and click a pin (voltage) or a part (current). Click the probe again to remove it.', target: 'probe-tool', needs: ['circuit'] },
    ...extra,
    {
      text: 'On the breadboard, each column of five holes (A–E, F–J) is one metal strip, and each rail row is one strip. Drag a part to another column and run again to see what changes.',
      needs: ['breadboard'],
    },
    {
      text: 'With both drawings open, **More → Compare schematic ↔ breadboard** checks that the build matches the schematic.',
      target: 'more-menu',
      needs: ['schematic', 'breadboard'],
    },
    { text: '{export} saves a PNG or SVG image, optionally with the simulation results.', target: 'export', needs: ['circuit'] },
    { text: 'This is your own copy: edit anything. **Reset** at the top of this panel restores the example as it was opened.', target: 'content-reset' },
  ];
  return steps;
}

interface Text {
  body: string;
  tryIt: string[];
  extra?: GuideStep[];
}

const TEXT: Record<string, Text> = {
  'voltage-divider': {
    body: T`## Objective
See how two resistors in series divide a voltage.

## Principle
The same current $I$ flows through $R_1$ and $R_2$. By Ohm's law it is set by the total resistance, and the output is the voltage across $R_2$:

$$I = \frac{V_{in}}{R_1 + R_2} \qquad V_{out} = V_{in}\,\frac{R_2}{R_1 + R_2}$$

## Substitution
$V_{in} = 9\ \mathrm{V}$, $R_1 = 1\ \mathrm{k\Omega}$, $R_2 = 2\ \mathrm{k\Omega}$:

$$I = \frac{9\ \mathrm{V}}{3\ \mathrm{k\Omega}} = 3.000\ \mathrm{mA} \qquad V_{out} = 9\ \mathrm{V} \cdot \frac{2}{3} = 6.000\ \mathrm{V}$$

## Theory and simulation
- $V_{out}$: theory 6.000 V, simulated **6.000 V**
- $I(R_1)$: theory 3.000 mA, simulated **3.000 mA**

Ideal resistors and an ideal source: the simulation equals the formula.`,
    tryIt: ['Double-click R2 and set it to 1k: $V_{out}$ becomes 4.5 V.', 'Set MEGO to 12 V: $V_{out}$ scales to 8 V, the ratio stays 2/3.', 'Add a 2k load across R2: the output drops, because $R_2$ in parallel with the load is only 1 kΩ.'],
  },
  'potentiometer-led-dimmer': {
    body: T`## Objective
Control the brightness of an LED with a potentiometer used as a variable resistor.

## Principle
The wiper of RV1 is tied to one end, so RV1 is a resistance from 0 to 1 kΩ set by the wiper position $w$. The LED current is the voltage left after the LED, divided by the total resistance:

$$I = \frac{V_{S} - V_{LED}}{R_1 + w \cdot R_{RV1}}$$

## Substitution
$V_S = 5\ \mathrm{V}$, $R_1 = 220\ \Omega$, $w = 50\,\%$ of $1\ \mathrm{k\Omega} = 500\ \Omega$. The red LED drops $V_{LED} = 1.768\ \mathrm{V}$ at this current (simulated):

$$I = \frac{5\ \mathrm{V} - 1.768\ \mathrm{V}}{220\ \Omega + 500\ \Omega} = 4.489\ \mathrm{mA}$$

## Theory and simulation
- $I(LED)$: formula 4.489 mA, simulated **4.489 mA**
- $V_{LED}$: simulated **1.768 V**

$R_1$ limits the current when the potentiometer is turned to 0 Ω: $I$ can never exceed $(5\ \mathrm{V} - V_{LED}) / 220\ \Omega$.`,
    tryIt: ['While running, drag the potentiometer slider in the simulation panel: the LED brightness and I(LED) follow.', 'Turn the wiper to 0 %: only R1 limits the current.', 'Replace R1 with 1k: the LED gets dimmer at every wiper position.'],
  },
  'rc-charge-discharge': {
    body: T`## Objective
Watch a capacitor charge and discharge through a resistor.

## Principle
The time constant is $\tau = RC$. While the square wave is high the capacitor charges towards $V$; while it is low it discharges towards 0:

$$v_C(t) = V\left(1 - e^{-t/\tau}\right) \qquad v_C(t) = V\,e^{-t/\tau}$$

After $5\tau$ the capacitor is within 1 % of its final value.

## Substitution
$R = 1\ \mathrm{k\Omega}$, $C = 1\ \mathrm{\mu F}$: $\tau = 1\ \mathrm{ms}$. The 100 Hz square wave (0 V ↔ 2 V) stays high for 5 ms $= 5\tau$. In the steady state the peaks are

$$V_{max} = \frac{2\ \mathrm{V}}{1 + e^{-5}} = 1.987\ \mathrm{V} \qquad V_{min} = \frac{2\ \mathrm{V}\,e^{-5}}{1 + e^{-5}} = 13.4\ \mathrm{mV}$$

## Theory and simulation
- $V_{max}$: theory 1.987 V, simulated **1.985 V**
- $V_{min}$: theory 13.4 mV, simulated **13.30 mV**
- Frequency: 100 Hz, simulated **100.0 Hz**

The small difference comes from the 1 MΩ input of the Zoolark channel connected to the capacitor.`,
    tryIt: ['Change C1 to 2.2u: $\\tau$ = 2.2 ms, a half-period is only about 2.3 $\\tau$, and the peaks drop to about 1.8 V.', 'Move cursor A to a rising edge and cursor B one millisecond later: the capacitor is at 63 % of the step.', 'Set the generator to 1 kHz: the output becomes a small, almost triangular wave around 1 V.'],
  },
  'rc-low-pass': {
    body: T`## Objective
Measure the response of an RC low-pass filter at its cut-off frequency.

## Principle
The capacitor shorts high frequencies to ground. The cut-off frequency and the gain at frequency $f$ are

$$f_c = \frac{1}{2\pi RC} \qquad |H(f)| = \frac{1}{\sqrt{1 + (f/f_c)^2}}$$

At $f = f_c$ the gain is $1/\sqrt{2}$ (−3 dB) and the output lags the input by 45°.

## Substitution
$R = 1\ \mathrm{k\Omega}$, $C = 159\ \mathrm{nF}$:

$$f_c = \frac{1}{2\pi \cdot 1\ \mathrm{k\Omega} \cdot 159\ \mathrm{nF}} = 1.001\ \mathrm{kHz}$$

The input is 4 Vpp at 1 kHz, so $V_{out} = 4\ \mathrm{Vpp} \cdot 0.7075 = 2.830\ \mathrm{Vpp}$.

## Theory and simulation
- $V_{out}$: theory 2.830 Vpp, simulated **2.828 Vpp** (the scope's 1 MΩ input loads the filter by 0.1 %)
- Frequency: **1.000 kHz**`,
    tryIt: ['Click the Zoolark screen to open the generator page and set 100 Hz: the output is almost the full 4 Vpp.', 'Set 10 kHz: the output falls to about a tenth of the input.', 'Use the cursors to measure the delay between the input and output peaks: a 45° lag at 1 kHz is 0.125 ms.'],
  },
  'half-wave-rectifier': {
    body: T`## Objective
Turn an AC voltage into DC with one diode and a smoothing capacitor.

## Principle
The diode conducts only when the input is higher than the capacitor voltage plus its forward drop. Near each positive peak it recharges $C_1$ in a short current pulse; between peaks $C_1$ supplies the load alone and its voltage falls. The ripple is about

$$V_{ripple} \approx \frac{I_{load}}{f\,C}$$

## Substitution
Peak input 10 V, so $V_{out,max} \approx 10\ \mathrm{V} - V_D$. With $I_{load} \approx 8.5\ \mathrm{V} / 1\ \mathrm{k\Omega} = 8.5\ \mathrm{mA}$, $f = 50\ \mathrm{Hz}$, $C = 100\ \mathrm{\mu F}$:

$$V_{ripple} \approx \frac{8.5\ \mathrm{mA}}{50\ \mathrm{Hz} \cdot 100\ \mathrm{\mu F}} = 1.7\ \mathrm{V}$$

## Theory and simulation
- $V_{out,max}$: simulated **9.280 V**, so the diode drops about 0.72 V at the peak
- Ripple: estimate 1.7 V, simulated **1.509 Vpp**
- Diode current peak: simulated **157.5 mA**, much more than the 8.5 mA load

The estimate assumes the capacitor discharges for the whole period; in fact the diode recharges it before the period ends, so the real ripple is smaller.`,
    tryIt: ['Change C1 to 470u: the ripple shrinks and the diode current pulses become taller and shorter.', 'Delete C1: the output is a pure half-wave.', 'Change RL to 470: more load current, more ripple.'],
  },
  'bjt-led-switch': {
    body: T`## Objective
Use a transistor as a switch: a small base current controls a larger LED current.

## Principle
The base current is set by $R_B$. If $\beta \cdot I_B$ is larger than the current the collector circuit can carry, the transistor saturates: $V_{CE}$ is only tens of millivolts and the LED current is set by its resistor:

$$I_B = \frac{V_S - V_{BE}}{R_B} \qquad I_C = \frac{V_S - V_{LED} - V_{CE(sat)}}{R_{LED}}$$

## Substitution
$V_S = 5\ \mathrm{V}$, $R_B = 10\ \mathrm{k\Omega}$, $V_{BE} = 0.728\ \mathrm{V}$ (simulated):

$$I_B = \frac{5\ \mathrm{V} - 0.728\ \mathrm{V}}{10\ \mathrm{k\Omega}} = 0.427\ \mathrm{mA}$$

The LED current is 9.368 mA, so the forced gain $I_C / I_B \approx 22$ is far below the 2N3904's $\beta$: the transistor is saturated.

## Theory and simulation
- $V_{CE}$: simulated **54.04 mV** (saturated)
- $V_{BE}$: simulated **728.1 mV**
- $I(LED)$: simulated **9.368 mA**; MEGO supplies $I_B + I_C = 9.795\ \mathrm{mA}$`,
    tryIt: ['Click the switch while running: the base current stops and the LED goes out.', 'Change RB to 1M: the base current is too small to saturate the transistor, and $V_{CE}$ rises.', 'Hover the base and the collector to compare their voltages.'],
  },
  'op-amp-inverting-amplifier': {
    body: T`## Objective
Amplify a signal with an op-amp and see the inversion.

## Principle
Negative feedback keeps the inverting input at the same voltage as the non-inverting input: 0 V (a virtual ground). The input current $V_{in}/R_{in}$ must flow through $R_F$, so

$$V_{out} = -\frac{R_F}{R_{in}}\,V_{in}$$

## Substitution
$R_F = 47\ \mathrm{k\Omega}$, $R_{in} = 10\ \mathrm{k\Omega}$: gain $= -4.7$. The input is a 1 kHz sine of 0.5 V amplitude (1 Vpp):

$$V_{out} = 4.7 \cdot 1\ \mathrm{Vpp} = 4.700\ \mathrm{Vpp}$$

## Theory and simulation
- $V_{out}$: theory 4.700 Vpp, simulated **4.700 Vpp**, inverted
- Frequency: **1.000 kHz**

The TL072 needs its supply pins connected: V+ to +12 V and V− to −12 V (net labels).`,
    tryIt: ['Change RF to 470k: the output would need ±23.5 V, so it clips at the TL072 swing limit.', 'Hover the inverting input while running: it stays near 0 V.', 'Swap RIN to 4.7k: the gain becomes −10.'],
  },
  'ne555-astable': {
    body: T`## Objective
Make an LED blink with an NE555 timer.

## Principle
$C_1$ charges through $R_1 + R_2$ until it reaches $\tfrac{2}{3}V_{CC}$, then discharges through $R_2$ into the DIS pin until it falls to $\tfrac{1}{3}V_{CC}$. The output is high while charging:

$$t_H = \ln 2\,(R_1 + R_2)\,C_1 \qquad t_L = \ln 2\,R_2\,C_1 \qquad f = \frac{1.44}{(R_1 + 2R_2)\,C_1}$$

## Substitution
$V_{CC} = 9\ \mathrm{V}$, $R_1 = 1\ \mathrm{k\Omega}$, $R_2 = 10\ \mathrm{k\Omega}$, $C_1 = 10\ \mathrm{\mu F}$:

$$t_H = 76.2\ \mathrm{ms} \qquad t_L = 69.3\ \mathrm{ms} \qquad f = \frac{1.44}{21\ \mathrm{k\Omega} \cdot 10\ \mathrm{\mu F}} = 6.857\ \mathrm{Hz}$$

The capacitor swings between 3 V and 6 V.

## Theory and simulation
- $V_C$: theory 3 V to 6 V, simulated **3.000 V to 6.000 V**
- Frequency: theory 6.857 Hz, simulated **6.759 Hz**

The formula assumes ideal switching; the simulated frequency is 1.4 % lower.`,
    tryIt: ['Change C1 to 1u: the LED blinks ten times faster.', 'Change R2 to 4.7k and measure the new frequency with the cursors.', 'Hover pin 6 (THR) and pin 2 (TRIG) while running: they follow the capacitor.'],
  },
  'battery-led': {
    body: T`## Objective
Light an LED from a battery and calculate its current.

## Principle
The resistor takes the voltage the LED does not use:

$$I = \frac{V_{BAT} - V_{LED}}{R}$$

## Substitution
$V_{BAT} = 9\ \mathrm{V}$, $R = 470\ \Omega$, $V_{LED} = 1.936\ \mathrm{V}$ (simulated):

$$I = \frac{9\ \mathrm{V} - 1.936\ \mathrm{V}}{470\ \Omega} = 15.03\ \mathrm{mA}$$

## Theory and simulation
- $I(D1)$: formula 15.03 mA, simulated **15.03 mA**

The battery pack is an ideal source: 1.5 V per AA cell or 9 V. For an adjustable voltage use EIM MEGO.`,
    tryIt: ['Double-click the battery pack and choose 2 × AA (3.0 V): the current drops sharply.', 'Choose 1 × AA (1.5 V): it is below the LED forward voltage, so only about 0.04 mA flows and the LED stays practically dark.', 'Change R1 to 1k: about half the current.'],
  },
  'led-switch': {
    body: T`## Objective
Switch an LED on and off and calculate its current.

## Principle
$$I = \frac{V_S - V_{LED}}{R}$$

## Substitution
$V_S = 5\ \mathrm{V}$, $R = 330\ \Omega$, $V_{LED} = 1.857\ \mathrm{V}$ (simulated):

$$I = \frac{5\ \mathrm{V} - 1.857\ \mathrm{V}}{330\ \Omega} = 9.524\ \mathrm{mA}$$

## Theory and simulation
- $I(D1)$: formula 9.524 mA, simulated **9.525 mA** (the formula uses the rounded LED voltage)`,
    tryIt: ['Click the switch while running: the LED goes out and the current falls to 0.', 'Change R1 to 150: more current, a brighter LED.'],
  },
  'rc-charging': {
    body: T`## Objective
Follow a capacitor charging from empty.

## Principle
$$v_C(t) = V\left(1 - e^{-t/\tau}\right) \qquad i(t) = \frac{V}{R}\,e^{-t/\tau} \qquad \tau = RC$$

## Substitution
$V = 5\ \mathrm{V}$, $R = 10\ \mathrm{k\Omega}$, $C = 100\ \mathrm{\mu F}$: $\tau = 1\ \mathrm{s}$.

$$v_C(1\ \mathrm{s}) = 5\ \mathrm{V}\,(1 - e^{-1}) = 3.161\ \mathrm{V} \qquad i(1\ \mathrm{s}) = 0.5\ \mathrm{mA} \cdot e^{-1} = 183.9\ \mathrm{\mu A}$$

## Theory and simulation
- $V_C(1\ \mathrm{s})$: theory 3.161 V, simulated **3.161 V**
- $V_C(5\ \mathrm{s})$: theory 4.966 V, simulated **4.966 V**
- $I(R_1)$ at 1 s: theory 183.9 µA, simulated **183.9 µA**`,
    tryIt: ['Put cursor A at 1 s: the capacitor is at 63 % of 5 V.', 'Change R1 to 4.7k: $\\tau$ = 0.47 s, it charges about twice as fast.'],
  },
  'loaded-potentiometer': {
    body: T`## Objective
See how a load changes the output of a potentiometer divider.

## Principle
The wiper splits the potentiometer into $R_{top}$ and $R_{bottom}$. A load $R_L$ is in parallel with $R_{bottom}$:

$$V_w = V_S\,\frac{R_{bottom} \parallel R_L}{R_{top} + R_{bottom} \parallel R_L}$$

## Substitution
Wiper at 30 % of 10 kΩ from the + end: $R_{top} = 3\ \mathrm{k\Omega}$, $R_{bottom} = 7\ \mathrm{k\Omega}$, $R_L = 10\ \mathrm{k\Omega}$: $7\ \mathrm{k\Omega} \parallel 10\ \mathrm{k\Omega} = 4.118\ \mathrm{k\Omega}$.

$$V_w = 5\ \mathrm{V} \cdot \frac{4.118}{3 + 4.118} = 2.893\ \mathrm{V}$$

Without the load it would be $5\ \mathrm{V} \cdot 0.7 = 3.5\ \mathrm{V}$.

## Theory and simulation
- $V_w$: theory 2.893 V, simulated **2.893 V** (VEGO shows the same)
- $I(R_2)$: theory 289.3 µA, simulated **289.3 µA**`,
    tryIt: ['Delete R2 and run again: $V_w$ rises to 3.5 V.', 'Drag the wiper in the simulation panel and watch VEGO follow.'],
  },
};

/** Which build.ts drawings make each example. */
const SOURCES: Record<string, string> = {
  'voltage-divider': 'divider',
  'potentiometer-led-dimmer': 'dimmer',
  'rc-charge-discharge': 'rcSquare',
  'rc-low-pass': 'lowPass',
  'half-wave-rectifier': 'rectifier',
  'bjt-led-switch': 'bjt',
  'op-amp-inverting-amplifier': 'inverting',
  'ne555-astable': 'timer',
  'battery-led': 'battery',
  'led-switch': 'ledSwitch',
  'rc-charging': 'rcCharging',
  'loaded-potentiometer': 'pot',
};

export interface LibraryExample {
  entry: ExampleEntry;
  doc: SchematicDoc;
  /** The source drawings with their expected readings. */
  schematic: Example | null;
  breadboard: Example | null;
}

export function buildLibrary(): LibraryExample[] {
  const parts = libraryParts();
  return EXAMPLES.map((entry) => {
    const src = parts[SOURCES[entry.id]];
    const text = TEXT[entry.id];
    if (!src || !text) throw new Error(`example ${entry.id} has no source or text`);
    const doc = combineViews(src.schematic?.doc ?? null, src.breadboard?.doc ?? null, symOf);
    const explanation: Explanation = { title: entry.title, body: text.body, guide: guide(entry, text.extra), tryIt: text.tryIt };
    return { entry, doc: { ...doc, explanation }, schematic: src.schematic, breadboard: src.breadboard };
  });
}
