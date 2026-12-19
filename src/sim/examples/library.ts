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
import { MEGO, MEGO_DUAL, VEGO, ZOOLARK } from '../testSymbols';
import { libraryParts, type Example } from './build';

const OFFICIAL: Record<string, SymbolDef> = { [MEGO.id]: MEGO, [MEGO_DUAL.id]: MEGO_DUAL, [VEGO.id]: VEGO, [ZOOLARK.id]: ZOOLARK };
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

$$v_C(t) = V\left(1 - e^{-t/\tau}\right)$$

$$v_C(t) = V\,e^{-t/\tau}$$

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
Amplify and invert a 1 kHz sine with a TL072 on a ±12 V dual supply (EIM MEGO Dual), and watch input and output on Zoolark.

## Principle
Negative feedback keeps the inverting input at the voltage of the non-inverting input. That input is on COM (0 V), so the inverting input is a virtual ground. The input current $v_{in}/R_{in}$ must flow on through $R_F$:

$$V_{out} = -\frac{R_F}{R_{in}}\,V_{in}$$

With a dual supply the output can swing above and below 0 V, so no bias reference or coupling capacitor is needed (compare the LM358 example on a single 9 V supply).

## Substitution
$R_F = 47\ \mathrm{k\Omega}$, $R_{in} = 10\ \mathrm{k\Omega}$. Zoolark: 1 kHz sine, 0.5 Vpk (1 Vpp), no offset:

$$A = -\frac{47\ \mathrm{k\Omega}}{10\ \mathrm{k\Omega}} = -4.7 \qquad V_{out,pp} = 4.7 \cdot 1\ \mathrm{V} = 4.700\ \mathrm{V}$$

$$V_{out} = \pm 4.7 \cdot 0.5\ \mathrm{V} = \pm 2.350\ \mathrm{V}$$

The TL072's output swings to about ±10.5 V on ±12 V, so ±2.35 V is far from clipping. Its inputs must stay at least 3 V above V− (−9 V here): they sit at 0 V.

## Theory and simulation
- $V_{out}$ peak to peak: theory 4.700 V, simulated **4.700 V**
- $V_{out}$ maximum / minimum: theory ±2.350 V, simulated **2.350 V / −2.350 V**
- Phase: at the input peak (t = 2.25 ms, $V_{in}$ = **500.0 mV**) the output is at its minimum, **−2.350 V**: inverted (180°)
- Virtual ground: the inverting input stays within **447.9 µV** of 0 V (the TL072's finite gain at 1 kHz)
- Frequency: **1.000 kHz** (Zoolark CH1 input, CH2 output)
- MEGO Dual: **+12.00 V / −12.00 V** (24 V between +VCC and −VCC), COM = circuit ground. At the end of the run the output crosses 0 V, so each output then supplies only the TL072's quiescent current: **1.40 mA** in the schematic (amplifier A only) and **2.80 mA** on the breadboard, where the DIP-8 package also powers the unused amplifier B

## Simulation model
TL072 (TL07xC, TI SLOS080W typical values) as a behavioural op-amp: gain, 3 MHz bandwidth, slew rate, output swing and input range. MEGO Dual is an ideal ±12 V supply; its documentation states no current limit, so none is simulated.`,
    tryIt: ['Change RF to 470k: the output would need ±23.5 V, so it clips at the TL072 swing limit (about ±10.5 V).', 'Hover the inverting input while running: it stays near 0 V.', 'Change RIN to 4.7k: the gain becomes −10.', 'Lower MEGO Dual to ±5 V in the simulation panel and set RF to 100k: the output clips earlier.'],
    extra: [
      { text: 'MEGO Dual supplies +12 V (red) and −12 V (blue) around one common COM (black). Each output has its own On / Off in the simulation panel.', needs: ['circuit'] },
      { text: 'Zoolark generates the sine on WAV; its screen shows CH1 (input) and CH2 (output). One black GND lead is enough: Zoolark\'s GND pins are common inside.', needs: ['circuit'] },
      { text: 'In the waveform viewer, place cursor A on a peak of Vin and read Vout there: it is at its minimum (inverted).', target: 'wave-viewer', needs: ['circuit'] },
      { text: 'On the breadboard MEGO Dual plugs straight into the power rails at the right end (no power wires): TN = +12 V, TP and BN = COM, BP = −12 V. The TL072 (pin 1 in E10) takes +12 V from TN on pin 8 and −12 V from BP on pin 4. RIN feeds pin 2 from column 7; RF returns pin 1 (column 10) to pin 2 through the blue jumper; pin 3 goes to COM.', needs: ['breadboard'] },
    ],
  },

  'ne555-astable': {
    body: T`## Objective
Make an LED blink with an NE555 timer.

## Principle
$C_1$ charges through $R_1 + R_2$ until it reaches $\tfrac{2}{3}V_{CC}$, then discharges through $R_2$ into the DIS pin until it falls to $\tfrac{1}{3}V_{CC}$. The output is high while charging:

$$t_H = \ln 2\,(R_1 + R_2)\,C_1$$

$$t_L = \ln 2\,R_2\,C_1$$

$$f = \frac{1.44}{(R_1 + 2R_2)\,C_1}$$

## Substitution
$V_{CC} = 9\ \mathrm{V}$, $R_1 = 1\ \mathrm{k\Omega}$, $R_2 = 10\ \mathrm{k\Omega}$, $C_1 = 10\ \mathrm{\mu F}$:

$$t_H = 76.2\ \mathrm{ms}$$

$$t_L = 69.3\ \mathrm{ms}$$

$$f = \frac{1.44}{21\ \mathrm{k\Omega} \cdot 10\ \mathrm{\mu F}} = 6.857\ \mathrm{Hz}$$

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
$$v_C(t) = V\left(1 - e^{-t/\tau}\right)$$

$$i(t) = \frac{V}{R}\,e^{-t/\tau}$$

$$\tau = RC$$

## Substitution
$V = 5\ \mathrm{V}$, $R = 10\ \mathrm{k\Omega}$, $C = 100\ \mathrm{\mu F}$: $\tau = 1\ \mathrm{s}$.

$$v_C(1\ \mathrm{s}) = 5\ \mathrm{V}\,(1 - e^{-1}) = 3.161\ \mathrm{V}$$

$$i(1\ \mathrm{s}) = 0.5\ \mathrm{mA} \cdot e^{-1} = 183.9\ \mathrm{\mu A}$$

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
  'series-parallel': {
    body: T`## Objective
Reduce a series-parallel network to one resistance and find every current.

## Principle
Parallel resistors combine as $R_2 \parallel R_3 = \dfrac{R_2 R_3}{R_2 + R_3}$; series resistors add. In the parallel branch the current splits in inverse proportion to the resistances.

## Substitution
$R_2 \parallel R_3 = \dfrac{2\ \mathrm{k\Omega} \cdot 6\ \mathrm{k\Omega}}{8\ \mathrm{k\Omega}} = 1.5\ \mathrm{k\Omega}$, so $R_{total} = 1\ \mathrm{k\Omega} + 1.5\ \mathrm{k\Omega} + 500\ \Omega = 3\ \mathrm{k\Omega}$:

$$I = \frac{12\ \mathrm{V}}{3\ \mathrm{k\Omega}} = 4.000\ \mathrm{mA}$$

$$V_B = 12\ \mathrm{V} - 4\ \mathrm{mA} \cdot 1\ \mathrm{k\Omega} = 8.000\ \mathrm{V}$$

$$V_C = 4\ \mathrm{mA} \cdot 500\ \Omega = 2.000\ \mathrm{V}$$

The parallel branch has $6\ \mathrm{V}$ across it: $I(R_2) = 6\ \mathrm{V} / 2\ \mathrm{k\Omega} = 3\ \mathrm{mA}$, $I(R_3) = 6\ \mathrm{V} / 6\ \mathrm{k\Omega} = 1\ \mathrm{mA}$.

## Theory and simulation
- $I$: theory 4.000 mA, simulated **4.000 mA**
- $V_B$ / $V_C$: theory 8.000 V / 2.000 V, simulated **8.000 V** / **2.000 V**
- $I(R_2)$ / $I(R_3)$: theory 3.000 mA / 1.000 mA, simulated **3.000 mA** / **1.000 mA**`,
    tryIt: ['Change R3 to 2k: the branch becomes 1 kΩ and the total current 4.8 mA.', 'Delete R3: only R2 is left in the branch, and the current falls to 3.43 mA.'],
  },
  'kirchhoff-laws': {
    body: T`## Objective
Use Kirchhoff's current and voltage laws on a circuit with two sources.

## Principle
**KCL:** the currents leaving node A add up to zero. With node voltage $V_A$:

$$\frac{V_A - V_1}{R_1} + \frac{V_A - V_2}{R_2} + \frac{V_A}{R_3} = 0$$

**KVL:** around any loop the voltages add up to zero, e.g. $V_1 - I_1 R_1 - V_A = 0$.

## Substitution
$V_1 = 10\ \mathrm{V}$, $V_2 = 5\ \mathrm{V}$, $R_1 = 1\ \mathrm{k\Omega}$, $R_2 = 2\ \mathrm{k\Omega}$, $R_3 = 3\ \mathrm{k\Omega}$. Multiplying by $6\ \mathrm{k\Omega}$: $6(V_A - 10) + 3(V_A - 5) + 2V_A = 0$, so

$$V_A = \frac{75}{11}\ \mathrm{V} = 6.818\ \mathrm{V}$$

$$I_1 = \frac{10 - 6.818}{1\ \mathrm{k\Omega}} = 3.182\ \mathrm{mA}$$

$$I_2 = \frac{6.818 - 5}{2\ \mathrm{k\Omega}} = 909.1\ \mathrm{\mu A}$$

$$I_3 = \frac{6.818}{3\ \mathrm{k\Omega}} = 2.273\ \mathrm{mA}$$

$I_1 = I_2 + I_3$: because $V_A > 5\ \mathrm{V}$, $R_2$ carries current into the + terminal of $V_2$.

## Theory and simulation
- $V_A$: theory 6.818 V, simulated **6.818 V**
- $I_1$, $I_2$, $I_3$: theory 3.182 mA, 909.1 µA, 2.273 mA; simulated **3.182 mA**, **909.1 µA**, **2.273 mA**`,
    tryIt: ['Set V2 to 8V: now $V_A$ is below 8 V and the current in R2 reverses.', 'Hover node A while running and check KVL around the left loop.'],
  },
  'rc-high-pass': {
    body: T`## Objective
See what a high-pass filter does to a sine wave and to a square wave.

## Principle
The capacitor blocks slow changes and passes fast ones. The cutoff frequency and the gain of the RC high-pass are

$$f_c = \frac{1}{2\pi R C}$$

$$\left|\frac{V_{out}}{V_{in}}\right| = \frac{1}{\sqrt{1 + (f_c/f)^2}}$$

## Substitution
$R = 1\ \mathrm{k\Omega}$, $C = 100\ \mathrm{nF}$: $f_c = 1.592\ \mathrm{kHz}$. At $f = 1\ \mathrm{kHz}$:

$$\left|\frac{V_{out}}{V_{in}}\right| = \frac{1}{\sqrt{1 + 1.592^2}} = 0.532$$

$$V_{out} = 0.532 \cdot 2\ \mathrm{Vpp} = 1.064\ \mathrm{Vpp}$$

On the right, a ±1 V square wave at 200 Hz: $\tau = RC = 0.1\ \mathrm{ms}$ is much shorter than the 2.5 ms half period, so only the edges pass. Each 2 V step appears as a 2 V spike that decays to 0.

## Theory and simulation
- Sine output: theory 1.064 Vpp, simulated **1.064 Vpp**
- Square output: theory spikes of ±2 V, simulated **+2.000 V** / **−2.000 V**`,
    tryIt: ['Set the sine to 10 kHz: the output is almost the whole input.', 'Change C2 to 10u: $\\tau$ = 10 ms and the square wave passes with only a slight tilt.', 'Zoom into one edge of the square wave with the mouse wheel.'],
  },
  'rl-circuit': {
    body: T`## Objective
Watch the current in an inductor rise and fall gradually.

## Principle
An inductor opposes changes in current ($v_L = L\,di/dt$). After a step of $V$ the current rises with time constant $\tau = L/R$:

$$i(t) = \frac{V}{R}\left(1 - e^{-t/\tau}\right)$$

$$v_L(t) = V\,e^{-t/\tau}$$

## Substitution
$V = 5\ \mathrm{V}$ (0–5 V pulse, 1 kHz), $R = 100\ \Omega$, $L = 10\ \mathrm{mH}$: $\tau = 0.1\ \mathrm{ms}$, final current $50\ \mathrm{mA}$.

$$i(\tau) = 50\ \mathrm{mA}\,(1 - e^{-1}) = 31.61\ \mathrm{mA}$$

$$i(0.5\ \mathrm{ms}) = 50\ \mathrm{mA}\,(1 - e^{-5}) = 49.66\ \mathrm{mA}$$

$$v_L(\tau) = 5\ \mathrm{V} \cdot e^{-1} = 1.839\ \mathrm{V}$$

When the source falls back to 0 V, the inductor keeps the 49.66 mA flowing: $v_L$ jumps to $-49.66\ \mathrm{mA} \cdot 100\ \Omega \approx -4.97\ \mathrm{V}$.

## Theory and simulation
- $I(L_1)$ at 0.1 ms / 0.5 ms: theory 31.61 mA / 49.66 mA, simulated **31.61 mA** / **49.66 mA**
- $V(L_1)$ at 0.1 ms: theory 1.839 V, simulated **1.839 V**
- $V(L_1)$ minimum: theory about −4.97 V, simulated **−4.967 V**`,
    tryIt: ['Change L1 to 47m: $\\tau$ = 0.47 ms and the current no longer reaches 50 mA in each half period.', 'Put cursor A at 0.1 ms and read the current.'],
  },
  'rlc-step-response': {
    body: T`## Objective
Compare a ringing (underdamped) and a critically damped series RLC circuit.

## Principle
$L$ and $C$ exchange energy at the natural frequency; $R$ damps it. The damping ratio decides whether the capacitor voltage overshoots:

$$f_0 = \frac{1}{2\pi\sqrt{LC}}$$

$$\zeta = \frac{R}{2}\sqrt{\frac{C}{L}}$$

$$\text{overshoot} = e^{-\pi\zeta/\sqrt{1-\zeta^2}}$$

## Substitution
$L = 10\ \mathrm{mH}$, $C = 1\ \mathrm{\mu F}$: $f_0 = 1.59\ \mathrm{kHz}$, $\sqrt{L/C} = 100\ \Omega$. The source steps from 0 to 5 V.

Left, $R = 20\ \Omega$: $\zeta = 0.1$, overshoot $e^{-0.316} = 0.729$:

$$V_{C,max} = 5\ \mathrm{V}\,(1 + 0.729) = 8.646\ \mathrm{V}$$

Right, $R = 200\ \Omega$: $\zeta = 1$, critically damped: $V_C$ rises to 5 V without overshoot.

## Theory and simulation
- $V_C$ maximum, $R = 20\ \Omega$: theory 8.646 V, simulated **8.645 V**
- $I(L_1)$ maximum: theory about 43.1 mA, simulated **43.11 mA**
- $V_C$ maximum, $R = 200\ \Omega$: theory 5.000 V, simulated **5.000 V**`,
    tryIt: ['Change R1 to 50: $\\zeta$ = 0.25 and the ringing dies out faster.', 'Change R2 to 1k: overdamped, the rise becomes slower.'],
  },
  'ce-amplifier': {
    body: T`## Objective
Amplify a small sine wave with a transistor.

## Principle
$R_1$ and $R_2$ bias the base so that the transistor conducts all the time. A small change in base voltage changes the emitter current, and that current flows through $R_C$. With an unbypassed emitter resistor the voltage gain is

$$A_v \approx -\frac{R_C}{R_E + r_e}$$

$$r_e = \frac{V_T}{I_C} \approx \frac{26\ \mathrm{mV}}{I_C}$$

## Substitution
The simulated collector sits at 8.943 V on average: $I_C = (12 - 8.943)\ \mathrm{V} / 2.2\ \mathrm{k\Omega} = 1.39\ \mathrm{mA}$, $r_e \approx 18.7\ \Omega$:

$$A_v \approx -\frac{2.2\ \mathrm{k\Omega}}{1\ \mathrm{k\Omega} + 18.7\ \Omega} = -2.16$$

$$V_{out} \approx 2.16 \cdot 200\ \mathrm{mVpp} = 432\ \mathrm{mVpp}$$

## Theory and simulation
- $V_{in}$: **200.0 mVpp**
- $V_{out}$: estimate 432 mVpp, simulated **430.2 mVpp**, inverted
- $V_{out}$ average: simulated **8.943 V**

The estimate is a small-signal approximation; the simulation uses the 2N3904 model.`,
    tryIt: ['Change RE to 470: the gain roughly doubles.', 'Set the input amplitude to 1 V: the output clips when Q1 saturates or cuts off.'],
  },
  'mosfet-switch': {
    body: T`## Objective
Switch an LED with a MOSFET driven by a logic-level signal.

## Principle
Above its threshold voltage the MOSFET conducts between drain and source; below it, it is off. When it is fully on, almost the whole supply is across the resistor and the LED:

$$I_D = \frac{V_{DD} - V_{LED} - V_{DS}}{R_D}$$

No gate current flows at DC: RG and the 100 kΩ pull-down only set the gate voltage.

## Substitution
$V_{DD} = 12\ \mathrm{V}$, $R_D = 470\ \Omega$, gate 0–5 V at 500 Hz. With the simulated on-state $V_{DS} = 68.87\ \mathrm{mV}$ and $I_D = 20.69\ \mathrm{mA}$:

$$R_{DS(on)} = \frac{68.87\ \mathrm{mV}}{20.69\ \mathrm{mA}} \approx 3.3\ \Omega$$

## Theory and simulation
- $V_{DS}$ when on: simulated **68.87 mV**
- $I(D_1)$ when on: simulated **20.69 mA**
- Switching frequency: **500.0 Hz**

Model: square law fitted to the onsemi 2N7000 datasheet ($V_{GS(th)}$ 2.1 V).`,
    tryIt: ['Double-click VG and set the high level to 3 V: the MOSFET only partly turns on and $V_{DS}$ rises.', 'Change RD to 1k: about half the LED current.'],
  },
  'op-amp-non-inverting-amplifier': {
    body: T`## Objective
Amplify a 1 kHz sine without inverting it: a TL072 on a ±12 V dual supply (EIM MEGO Dual), input and output on Zoolark.

## Principle
Negative feedback makes the inverting input follow the input voltage. $R_F$ and $R_G$ divide the output back to the inverting input, so

$$V_{out} = \left(1 + \frac{R_F}{R_G}\right) V_{in}$$

The source sees only the op-amp input, so it is not loaded.

## Substitution
$R_F = 47\ \mathrm{k\Omega}$, $R_G = 10\ \mathrm{k\Omega}$. Zoolark: 1 kHz sine, 0.5 Vpk (1 Vpp), no offset:

$$A = 1 + \frac{47\ \mathrm{k\Omega}}{10\ \mathrm{k\Omega}} = 5.7 \qquad V_{out,pp} = 5.7 \cdot 1\ \mathrm{V} = 5.700\ \mathrm{V}$$

$$V_{out} = \pm 5.7 \cdot 0.5\ \mathrm{V} = \pm 2.850\ \mathrm{V}$$

Well inside the TL072's ±10.5 V output swing on ±12 V: no clipping.

## Theory and simulation
- $V_{out}$ peak to peak: theory 5.700 V, simulated **5.700 V**
- $V_{out}$ maximum / minimum: theory ±2.850 V, simulated **2.850 V / −2.850 V**
- Phase: at the input peak (t = 2.25 ms, $V_{in}$ = **500.0 mV**) the output is at its maximum, **2.850 V**: in phase
- Frequency: **1.000 kHz** (Zoolark CH1 input, CH2 output)
- MEGO Dual: **+12.00 V / −12.00 V** (24 V between +VCC and −VCC), COM = circuit ground; when the output crosses 0 V (end of the run) each supply carries only the quiescent current: 1.40 mA in the schematic (amplifier A) and 2.80 mA on the breadboard (both amplifiers of the DIP-8 are powered)

## Simulation model
TL072 (TL07xC, TI SLOS080W typical values) as a behavioural op-amp. MEGO Dual is an ideal ±12 V supply (no documented current limit).`,
    tryIt: ['Change RG to 4.7k: the gain becomes 11, 11 Vpp at the output.', 'Set the Zoolark amplitude to 2 V: the output would need ±11.4 V and clips near ±10.5 V.', 'Change RF to 22k: the gain becomes 1 + 2.2 = 3.2, 3.2 Vpp at the output.'],
    extra: [
      { text: 'MEGO Dual supplies +12 V (red) and −12 V (blue) around one common COM (black).', needs: ['circuit'] },
      { text: 'Zoolark generates the sine on WAV; CH1 shows the input, CH2 the output. One black GND lead connects Zoolark to COM.', needs: ['circuit'] },
      { text: 'On the breadboard MEGO Dual plugs straight into the power rails at the right end (no power wires): TN = +12 V, TP and BN = COM, BP = −12 V. The TL072 (pin 1 in E10) takes +12 V from TN on pin 8 and −12 V from BP on pin 4. The input goes to pin 3 (column 12); RF from pin 2 to column 15, jumpered to the output (pin 1); RG from pin 2 to column 7 and COM.', needs: ['breadboard'] },
    ],
  },

  'voltage-follower': {
    body: T`## Objective
See why a buffer is needed to drive a load from a voltage divider.

## Principle
A loaded divider drops because the load is in parallel with the lower resistor. A voltage follower ($V_{out} = V_{in}$) takes no input current and drives the load itself.

$$V_{direct} = V_S\,\frac{R_2 \parallel R_L}{R_1 + R_2 \parallel R_L}$$

## Substitution
$V_S = 9\ \mathrm{V}$, $R_1 = R_2 = 10\ \mathrm{k\Omega}$, $R_L = 1\ \mathrm{k\Omega}$: $R_2 \parallel R_L = 909.1\ \Omega$.

$$V_{direct} = 9\ \mathrm{V} \cdot \frac{909.1}{10909.1} = 0.750\ \mathrm{V}$$

$$V_{buffered} = 4.500\ \mathrm{V}$$

$$I(R_{L2}) = \frac{4.5\ \mathrm{V}}{1\ \mathrm{k\Omega}} = 4.500\ \mathrm{mA}$$

## Theory and simulation
- Divider with load: theory 750.0 mV, simulated **750.0 mV**
- Follower output: theory 4.500 V, simulated **4.500 V**
- $I(R_{L2})$: theory 4.500 mA, simulated **4.500 mA**`,
    tryIt: ['Delete RL1: the direct divider returns to 4.5 V.', 'Change R4 to 100k: the input is 8.2 V, above what the LM358 output can reach on 9 V, and the output stops near 7.4 V.'],
  },
  'active-low-pass-filter': {
    body: T`## Objective
Build a second-order low-pass filter with an op-amp.

## Principle
In the unity-gain Sallen–Key filter, $C_1$ feeds the output back and sharpens the corner. Above $f_0$ the response falls 40 dB per decade:

$$f_0 = \frac{1}{2\pi\sqrt{R_1 R_2 C_1 C_2}}$$

$$Q = \frac{\sqrt{R_1 R_2 C_1 C_2}}{C_2\,(R_1 + R_2)}$$

$$|H(f)| = \frac{1}{\sqrt{\left(1 - (f/f_0)^2\right)^2 + \left(\dfrac{f}{f_0 Q}\right)^2}}$$

## Substitution
$R_1 = R_2 = 10\ \mathrm{k\Omega}$, $C_1 = 22\ \mathrm{nF}$, $C_2 = 10\ \mathrm{nF}$: $f_0 = 1.07\ \mathrm{kHz}$, $Q = 0.74$. At 1 kHz, $|H| = 0.792$:

$$V_{out} = 0.792 \cdot 2\ \mathrm{Vpp} = 1.584\ \mathrm{Vpp}$$

## Theory and simulation
- $V_{in}$: **2.000 Vpp**
- $V_{out}$: theory 1.584 Vpp, simulated **1.583 Vpp**`,
    tryIt: ['Set the source to 3 kHz: the output falls to about 0.12 of the input.', 'Set the source to 300 Hz: the output is almost the whole input.'],
  },
  'ne555-monostable': {
    body: T`## Objective
Make one pulse of fixed length for every trigger.

## Principle
A short low pulse on TRIG sets the output high and releases $C_1$. $C_1$ charges through $R_1$ until it reaches $\tfrac{2}{3}V_{CC}$; then the output goes low and DIS empties $C_1$. The pulse width is

$$T = \ln 3 \cdot R_1 C_1 \approx 1.1\,R_1 C_1$$

## Substitution
$R_1 = 10\ \mathrm{k\Omega}$, $C_1 = 10\ \mathrm{\mu F}$, $V_{CC} = 9\ \mathrm{V}$:

$$T = 1.1 \cdot 10\ \mathrm{k\Omega} \cdot 10\ \mathrm{\mu F} = 110\ \mathrm{ms}$$

$$V_{C,max} = \tfrac{2}{3} \cdot 9\ \mathrm{V} = 6\ \mathrm{V}$$

The first trigger comes at 0.1 s, so the output is high at 0.15 s and low again at 0.25 s.

## Theory and simulation
- $V_C$ maximum: theory 6.000 V, simulated **6.000 V**
- Output at 0.15 s: high, simulated **7.564 V** (the NE555 output stays below $V_{CC}$)
- Output at 0.25 s: low, simulated **50.00 mV**`,
    tryIt: ['Change R1 to 47k: the pulse becomes about 0.52 s long.', 'Put the cursors on the rising and falling edges of the output to measure the pulse width.'],
  },
  'mego-vego-ohms-law': {
    body: T`## Objective
Check Ohm's law with the Virtual Lab: EIM MEGO as the supply, two EIM VEGO meters.

## Principle
An ammeter goes **in series** with the circuit; a voltmeter goes **in parallel** with the part it measures.

$$I = \frac{V}{R_1 + R_2}$$

$$V_{R_2} = I\,R_2$$

## Substitution
MEGO at 9 V, $R_1 = 1\ \mathrm{k\Omega}$, $R_2 = 2\ \mathrm{k\Omega}$:

$$I = \frac{9\ \mathrm{V}}{3\ \mathrm{k\Omega}} = 3.000\ \mathrm{mA}$$

$$V_{R_2} = 3\ \mathrm{mA} \cdot 2\ \mathrm{k\Omega} = 6.000\ \mathrm{V}$$

## Theory and simulation
- VEGO M2 (mA): theory 3.000 mA, simulated **3.000 mA**
- VEGO M1 (V): theory 6.000 V, simulated **6.000 V**
- MEGO display: **9.000 V, 3.000 mA**

The instruments are idealized functional models.`,
    tryIt: ['Change the MEGO voltage in the simulation panel: both readings follow.', 'Switch M2 to V: a voltmeter in series blocks the current and M1 drops to 0.', 'Click the ON/OFF button on MEGO.'],
  },
  'vego-ohmmeter': {
    body: T`## Objective
Measure resistance with EIM VEGO.

## Principle
In Ω mode VEGO measures the resistance between its leads. Resistors in series add:

$$R = R_1 + R_2$$

## Substitution
$R_1 = 4.7\ \mathrm{k\Omega}$, $R_2 = 2.2\ \mathrm{k\Omega}$: $R = 6.9\ \mathrm{k\Omega}$. $R_3 = 1\ \mathrm{M\Omega}$.

## Theory and simulation
- VEGO M1: theory 6.9 kΩ, simulated **6.9 kΩ**
- VEGO M2: theory 1 MΩ, simulated **1 MΩ**

VEGO picks Ω, kΩ or MΩ automatically. Measure resistance only with the circuit unpowered: on a live circuit VEGO shows dashes and a warning.`,
    tryIt: ['Delete one lead of M2: VEGO shows OL (open circuit).', 'Change R3 to 22Meg.'],
  },
  'lm358-voltage-follower': {
    body: T`## Objective
Use both amplifiers of one LM358 as voltage followers: each one copies a divider voltage and drives a 1 kΩ load that the divider alone could not.

## Principle
In a follower the output is wired to the inverting input. The op-amp drives its output until both inputs are equal, so the output copies the input, while the input draws almost no current and does not load the divider:

$$V_{out} = V_{in} \qquad V_{in} = V_{CC}\,\frac{R_{bottom}}{R_{top} + R_{bottom}}$$

The LM358 is **not** a rail-to-rail op-amp. On a single supply its inputs work from 0 V up to $V_{CC} - 1.5\ \mathrm{V}$, and its output reaches from about 5 mV up to about $V_{CC} - 1.5\ \mathrm{V}$:

$$0\ \mathrm{V} \le V_{in} \le V_{CC} - 1.5\ \mathrm{V} = 7.5\ \mathrm{V}$$

## Substitution
$V_{CC} = 9\ \mathrm{V}$ from MEGO. Amplifier A: $R_1 = R_2 = 10\ \mathrm{k\Omega}$, load $R_{L1} = 1\ \mathrm{k\Omega}$. Amplifier B: $R_3 = 15\ \mathrm{k\Omega}$, $R_4 = 10\ \mathrm{k\Omega}$, load $R_{L2} = 1\ \mathrm{k\Omega}$:

$$V_{in,A} = 9\ \mathrm{V} \cdot \frac{10}{20} = 4.500\ \mathrm{V} \qquad I_{RL1} = \frac{4.5\ \mathrm{V}}{1\ \mathrm{k\Omega}} = 4.500\ \mathrm{mA}$$

$$V_{in,B} = 9\ \mathrm{V} \cdot \frac{10}{25} = 3.600\ \mathrm{V} \qquad I_{RL2} = \frac{3.6\ \mathrm{V}}{1\ \mathrm{k\Omega}} = 3.600\ \mathrm{mA}$$

Both inputs are inside 0 … 7.5 V. MEGO supplies the two dividers, the two loads and the LM358 itself (about 0.35 mA per amplifier):

$$I_{MEGO} = 0.450 + 0.360 + 4.500 + 3.600 + 0.700 = 9.610\ \mathrm{mA}$$

## Theory and simulation
- $V_{out,A}$: theory 4.500 V, simulated **4.500 V** (VEGO M1 shows 4.500 V)
- $V_{out,B}$: theory 3.600 V, simulated **3.600 V**
- $I(R_{L1})$ / $I(R_{L2})$: theory 4.500 mA / 3.600 mA, simulated **4.500 mA / 3.600 mA**
- MEGO: theory 9.610 mA, simulated **9.610 mA**

The load currents come from the op-amp outputs (powered from pin 8), not through the dividers. A 1 kΩ load hung directly on the 10k / 10k divider would pull it down to 0.75 V.

## Simulation model
The LM358 is an idealised educational model from typical datasheet values: open-loop gain 100 000, gain–bandwidth 0.7 MHz, slew rate 0.3 V/µs, output from 5 mV above pin 4 to 1.5 V below pin 8 (10 Ω output resistance, 40 mA source / 20 mA sink limit), 0.35 mA per amplifier, 3–32 V supply. An input outside its common-mode range gives a warning. Input offset voltage, bias currents, noise and temperature effects are not modelled.`,
    tryIt: ['Change R4 to 100k: amplifier B’s input becomes 7.8 V, above 7.5 V. A warning names the input common-mode range and the output stops near 7.5 V.', 'Set MEGO to 5 V: both inputs and outputs scale to 2.5 V and 2.0 V.', 'Delete the wire to pin 8 of U1A (or the red rail jumper on the build): the simulation reports the missing supply.'],
    extra: [
      { text: 'MEGO supplies 9 V. While the simulation runs, click its ON/OFF button: both outputs fall to 0 V, then return.', needs: ['circuit'] },
      { text: 'VEGO M1 measures amplifier A’s output in V mode (red lead on the output, black on 0 V). Click its dial to see the other modes.', needs: ['circuit'] },
      { text: 'Hover pin 3 and pin 1 of amplifier A, then pin 5 and pin 7 of amplifier B: each output equals its own input. Both amplifiers work at the same time from one supply.', needs: ['circuit'] },
      { text: 'On the breadboard both amplifiers are ONE LM358 (DIP-8, pin 1 in E10): amplifier A uses pins 1–3 (row E), amplifier B pins 5–7 (row F). Pin 8 (VCC) goes to the +9 V rail fed by MEGO’s red terminal, pin 4 (GND) to the 0 V rail.', needs: ['breadboard'] },
    ],
  },
  'lm358-inverting-amplifier': {
    body: T`## Objective
Amplify and invert a 1 kHz sine with an LM358 on a single 9 V supply, biased at mid-supply.

## Principle
With feedback the inverting input stays at the voltage of the non-inverting input. On a single supply that cannot be 0 V, so it is a reference at half the supply, $V_{ref}$. Amplifier B buffers the 10k / 10k divider to make it. $C_{IN}$ blocks the DC, so the output rests at $V_{ref}$ and the signal swings around it:

$$V_{out} = V_{ref} - \frac{R_F}{R_{IN}}\,v_{in} \qquad f_c = \frac{1}{2\pi R_{IN} C_{IN}}$$

Every voltage must stay inside the LM358's ranges: inputs 0 … 7.5 V, output about 5 mV … 7.5 V.

## Substitution
$V_{CC} = 9\ \mathrm{V}$, $V_{ref} = 4.5\ \mathrm{V}$, $R_{IN} = 10\ \mathrm{k\Omega}$, $R_F = 47\ \mathrm{k\Omega}$, $C_{IN} = 10\ \mathrm{\mu F}$. Zoolark: 0.5 Vpk (1 Vpp), 1 kHz:

$$A = -\frac{47\ \mathrm{k\Omega}}{10\ \mathrm{k\Omega}} = -4.7 \qquad V_{out,pp} = 4.7 \cdot 1\ \mathrm{V} = 4.700\ \mathrm{V}$$

$$V_{out} = 4.5\ \mathrm{V} \pm 2.35\ \mathrm{V} = 2.150 \ldots 6.850\ \mathrm{V}$$

$$f_c = \frac{1}{2\pi \cdot 10\ \mathrm{k\Omega} \cdot 10\ \mathrm{\mu F}} = 1.59\ \mathrm{Hz}$$

The output stays inside 5 mV … 7.5 V and both inputs sit at 4.5 V. 1 kHz is far above $f_c$, so $C_{IN}$ passes the signal unchanged.

## Theory and simulation
- $V_{out}$ peak to peak: theory 4.700 V, simulated **4.700 V**
- $V_{out}$ maximum / minimum: theory 6.850 V / 2.150 V, simulated **6.853 V / 2.154 V**
- $V_{ref}$: theory 4.500 V, simulated **4.500 V** (VEGO M1)
- Frequency: **1.000 kHz**, output inverted (Zoolark CH1 input, CH2 output)

The sine starts at 0 V and rises, so $C_{IN}$ first gains a little charge: an offset of about 0.8 mV at the input, 3.7 mV at the output, which decays with $\tau = R_{IN} C_{IN} = 0.1\ \mathrm{s}$.

## Simulation model
Idealised LM358 from typical datasheet values (gain 100 000, 0.7 MHz, 0.3 V/µs, output 5 mV … $V_{CC} - 1.5$ V, input range 0 … $V_{CC} - 1.5$ V with a warning outside). No offset voltage, bias current or noise.`,
    tryIt: ['Set the Zoolark amplitude to 1 V: the output would need 4.5 ± 4.7 V and is clipped near 7.5 V and near 0 V.', 'Change RF to 22k: gain −2.2, 2.2 Vpp at the output.', 'Measure the inversion with the cursors: the output peak comes half a period (0.5 ms) after the input peak.'],
    extra: [
      { text: 'Zoolark generates the sine on WAV; its screen shows CH1 (input) and CH2 (output). Click the Zoolark screen to open the Function Generator page.', needs: ['circuit'] },
      { text: 'VEGO M1 reads the 4.5 V reference made by amplifier B. MEGO supplies 9 V to both amplifiers.', needs: ['circuit'] },
      { text: 'In the waveform viewer, place cursor A on a peak of Vin and read Vout there: it is at a minimum (inverted).', target: 'wave-viewer', needs: ['circuit'] },
      { text: 'On the breadboard: the LM358 (pin 1 in E10). Amplifier B (pins 5–7, row F) buffers R1 / R2; the purple jumper takes its output to pin 3 of amplifier A. CIN (stripe = − toward Zoolark) and RIN feed pin 2; RF returns pin 1 to pin 2.', needs: ['breadboard'] },
    ],
  },
  'lm358-non-inverting-amplifier': {
    body: T`## Objective
Amplify a sine without inverting it, with an LM358 on a single 9 V supply, and compare gain 3.2 with a follower on the second amplifier.

## Principle
The input drives the non-inverting input directly; $R_F$ and $R_G$ feed back a fraction of the output:

$$V_{out} = \left(1 + \frac{R_F}{R_G}\right) V_{in}$$

$R_G$ goes to 0 V, so the DC part of the input is amplified too. On a single supply the input therefore needs a DC offset that keeps the output inside the LM358's range (about 5 mV … $V_{CC} - 1.5$ V), here from the Zoolark generator. Amplifier B is a follower of the same input (gain 1).

## Substitution
$R_F = 22\ \mathrm{k\Omega}$, $R_G = 10\ \mathrm{k\Omega}$. Zoolark: 0.5 Vpk, offset 1.5 V, 1 kHz, so $V_{in} = 1.0 \ldots 2.0\ \mathrm{V}$:

$$A = 1 + \frac{22\ \mathrm{k\Omega}}{10\ \mathrm{k\Omega}} = 3.2$$

$$V_{out,A} = 3.2 \cdot (1.0 \ldots 2.0\ \mathrm{V}) = 3.200 \ldots 6.400\ \mathrm{V} \qquad V_{out,B} = 1.000 \ldots 2.000\ \mathrm{V}$$

The largest input that still fits is $7.5\ \mathrm{V} / 3.2 = 2.34\ \mathrm{V}$.

## Theory and simulation
- $V_{out,A}$ maximum / minimum: theory 6.400 V / 3.200 V, simulated **6.400 V / 3.200 V**
- $V_{out,B}$ peak to peak: theory 1.000 V, simulated **1.000 V**
- Frequency: **1.000 kHz**, in phase with the input

## Simulation model
Idealised LM358 from typical datasheet values (gain 100 000, 0.7 MHz, 0.3 V/µs, output 5 mV … $V_{CC} - 1.5$ V, input range 0 … $V_{CC} - 1.5$ V with a warning outside). No offset voltage, bias current or noise.`,
    tryIt: ['Set the Zoolark offset to 2 V: the output would need 8 V at the peaks and is clipped at about 7.5 V: the LM358 is not rail-to-rail.', 'Set the offset to 0 V: the negative half of the sine is below 0 V, outside the input range, and the output stays near 0 V for it.', 'Change RG to 22k: gain 2, 2.0 … 4.0 V at the output.'],
    extra: [
      { text: 'Zoolark generates the input (WAV) and shows CH1 (input) and CH2 (amplifier A output) on its screen. Click the screen to change the amplitude or offset on the Function Generator page.', needs: ['circuit'] },
      { text: 'Compare Vout A and Vout B in the waveform viewer: the same input, gain 3.2 and gain 1, both in phase.', target: 'wave-viewer', needs: ['circuit'] },
      { text: 'On the breadboard: Zoolark WAV feeds pin 3 (column 12); the orange jumper also takes it to pin 5 of amplifier B. RF (pin 2 → column 15, jumpered to pin 1) and RG (pin 2 → 0 V rail) set the gain.', needs: ['breadboard'] },
    ],
  },
  'lm358-voltage-comparator': {
    body: T`## Objective
Use the two amplifiers of an LM358 without feedback as comparators: a red LED lights while a triangle wave is above 4.5 V, a green LED while it is below.

## Principle
Without feedback the huge gain drives the output to one of its limits:

$$V_{out} = \begin{cases} V_{OH} \approx V_{CC} - 1.5\ \mathrm{V} & v_+ > v_- \\ V_{OL} \approx 5\ \mathrm{mV} & v_+ < v_- \end{cases}$$

Amplifier A gets the triangle on + and the reference on −; amplifier B gets them the other way round, so it is high exactly when A is low. A triangle spends a time in proportion to the voltage range above the reference:

$$D_A = \frac{V_{max} - V_{ref}}{V_{max} - V_{min}} \qquad D_B = 1 - D_A$$

## Substitution
$V_{CC} = 9\ \mathrm{V}$, $V_{ref} = 4.5\ \mathrm{V}$ (10k / 10k). Zoolark: triangle 2 Vpk, offset 4 V, 100 Hz, so 2 … 6 V (inside the 0 … 7.5 V input range):

$$D_A = \frac{6 - 4.5}{6 - 2} = 0.375 \qquad D_B = 0.625$$

$$V_{OH} = 9 - 1.5 = 7.5\ \mathrm{V} \qquad I_{LED} \approx \frac{7.5\ \mathrm{V} - 1.8\ \mathrm{V}}{1\ \mathrm{k\Omega}} = 5.7\ \mathrm{mA}$$

$$\overline{V_{out,A}} \approx 0.375 \cdot 7.44\ \mathrm{V} = 2.79\ \mathrm{V} \qquad \overline{V_{out,B}} \approx 0.625 \cdot 7.44\ \mathrm{V} = 4.65\ \mathrm{V}$$

## Theory and simulation
- $V_{out}$ high: theory about 7.5 V, simulated **7.443 V** (10 Ω output resistance at 5.65 mA)
- $V_{out}$ low: theory about 5 mV, simulated **5.044 mV**
- $I(D_1)$ while lit: theory about 5.7 mA, simulated **5.652 mA**
- Average outputs: theory 2.79 V / 4.65 V, simulated **2.805 V / 4.658 V** (each edge takes about 25 µs at 0.3 V/µs)
- $V_{ref}$: theory 4.500 V, simulated **4.500 V** (VEGO M1)

## Simulation model
Idealised LM358 from typical datasheet values (gain 100 000, 0.7 MHz, slew rate 0.3 V/µs, output 5 mV … $V_{CC} - 1.5$ V, input range 0 … $V_{CC} - 1.5$ V with a warning outside). The LM358 is an op-amp, not a dedicated comparator: it switches slowly, and this model has no hysteresis, offset or noise.`,
    tryIt: ['Change R2 to 22k: the reference rises to 6.2 V, above the triangle, and the red LED stays off.', 'Set the Zoolark offset to 4.5 V: both LEDs are on for half of each period.', 'Raise the frequency to 10 kHz and zoom in on an edge: the 0.3 V/µs slew rate makes the edges visibly slow.'],
    extra: [
      { text: 'Zoolark generates the triangle (WAV); its screen shows CH1 (triangle) and CH2 (amplifier A output). VEGO M1 reads the 4.5 V reference.', needs: ['circuit'] },
      { text: 'Watch the two LEDs while the waveforms run: red lights while the triangle is above 4.5 V, green while it is below. The panel shows each LED’s current.', target: 'sim-panel', needs: ['circuit'] },
      { text: 'In the waveform viewer, use cursors A and B on one high pulse of Vout A: it lasts 3.75 ms of the 10 ms period.', target: 'wave-viewer', needs: ['circuit'] },
      { text: 'On the breadboard: the orange jumper takes the triangle (pin 3) to pin 6, the purple jumper the reference (pin 5) to pin 2. RLED1 and the red LED hang on pin 1, RLED2 and the green LED on pin 7.', needs: ['breadboard'] },
    ],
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
  'series-parallel': 'seriesParallel',
  'kirchhoff-laws': 'kirchhoff',
  'rc-high-pass': 'rcHighPass',
  'rl-circuit': 'rl',
  'rlc-step-response': 'rlc',
  'ce-amplifier': 'ce',
  'mosfet-switch': 'mosfet',
  'op-amp-non-inverting-amplifier': 'nonInverting',
  'voltage-follower': 'follower',
  'active-low-pass-filter': 'activeFilter',
  'ne555-monostable': 'monostable',
  'mego-vego-ohms-law': 'megoVego',
  'vego-ohmmeter': 'ohmmeter',
  'lm358-voltage-follower': 'lmFollower',
  'lm358-inverting-amplifier': 'lmInverting',
  'lm358-non-inverting-amplifier': 'lmNonInverting',
  'lm358-voltage-comparator': 'lmComparator',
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
