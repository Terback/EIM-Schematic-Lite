// V2.2.0 Example Library, "Digital Circuits & Logic": the explanation bodies and the hands-on
// sections of the ten digital examples (src/sim/examples/digital.ts). Every number is either worked
// out in the text (NE555 formulas, RC equations, LED currents from the datasheet output
// characteristics) or a simulated value pinned by library.test.ts / digitalExamples.test.ts.
//
// Practice material of the application, not official EIM curriculum.
import type { Lab, LabText } from './libraryLab';

const T = String.raw;

const LOGIC_MODEL =
  'The logic ICs are functional models: inputs switch at half the supply (the CD4093B at its datasheet Schmitt thresholds) and outputs follow the typical static output characteristics of the datasheet. Propagation delay, rise and fall times, input capacitance and supply current are not simulated.';
const IDEAL_MEGO = 'MEGO is modelled as an ideal voltage source: no ripple, regulation error or current limit is simulated.';
const NE555_MODEL = 'The NE555 is a functional model (comparators at 1/3 and 2/3 of the supply, ideal discharge switch); it runs about 1 % slower than the textbook formula, like a real timer whose thresholds are not exact.';
const NO_BOUNCE = 'Push buttons are ideal: contact bounce is not simulated, so the debounce network works on a clean edge here. On the bench it is what stops one press from counting several times.';
const SCOPE_1M = 'Each Zoolark scope channel is a 1 MΩ load, as on the real instrument; the generator is an ideal source whose amplitude is the peak value (Vpk).';
const DECOUPLE = 'Each IC has a 100 nF decoupling capacitor between its supply pins, as the datasheets recommend; with an ideal MEGO it changes nothing in the simulation, on the bench it keeps switching spikes off the supply.';

export const DIGITAL_LAB: Record<string, Lab> = {
  'three-led-sequencer': {
    experiment: [
      'Open the breadboard view: MEGO (9 V) is seated on the rails, the NE555 on the left, the CD4017B in the middle and three LED stations on the right.',
      'Press Run: the transient run shows CLK and the three LED currents. The LEDs light red, yellow, green, then red again.',
      'Move the RESET jumper from Q3 to another output (Q4, Q5 …) and run again: the cycle gets longer by one step for each output you skip.',
    ],
    measure: [
      'Zoolark CH1 on NE555 pin 3 (CLK) and CH2 on one LED anode, one black GND lead: CLK is about 2.1 Hz, each LED is on for one clock period.',
      'VEGO in mA mode in series with one LED: about 5.8 mA while it is on.',
    ],
    limits: [LOGIC_MODEL, NE555_MODEL, IDEAL_MEGO],
  },
  'ten-led-chaser': {
    experiment: [
      'Open the breadboard view: the NE555 clocks the CD4017B, whose ten outputs Q0 … Q9 each drive an LED through 1 kΩ.',
      'Press Run: the LEDs light one after another; CARRY goes high for the first five counts of every ten.',
      'Change C1 to 10 µF and run again: the chaser runs about half as fast.',
    ],
    measure: [
      'Zoolark CH1 on CLK (pin 3 of the NE555) and CH2 on CARRY OUT (pin 12 of the CD4017B): CARRY is CLK divided by 10.',
      'VEGO in V mode on one CD4017B output: about 7.6 V while its LED is lit (the output sags under the 5.8 mA load), 0 V otherwise.',
    ],
    limits: [LOGIC_MODEL, NE555_MODEL, IDEAL_MEGO],
  },
  'traffic-light-controller': {
    experiment: [
      'Open the breadboard view: CARRY OUT drives the red LED, Q9 the yellow one, and four 1N4148 diodes combine Q5 … Q8 into the green LED.',
      'Press Run (6 s): red for five clock periods, green for four, yellow for one, then red again.',
      'Remove one diode (for example the one on Q8) and run: the green phase gets one period shorter and nothing lights during that step.',
    ],
    measure: [
      'Zoolark CH1 on the green LED anode and CH2 on the red LED anode: the two never overlap.',
      'VEGO in mA mode in series with the green LED: about 5.1 mA, lower than red or yellow because of the diode drop.',
    ],
    limits: [LOGIC_MODEL, NE555_MODEL, 'The 1N4148 uses its SPICE parameters (no reverse recovery time).', IDEAL_MEGO],
  },
  'push-button-digital-counter': {
    experiment: [
      'Open the breadboard view: the push button feeds the RC debounce network and two CD4093B Schmitt gates, whose output clocks the CD4026B.',
      'Press Run, then click the push button: the display counts 0, 1, 2 … 9 and rolls over to 0.',
      'Hover the capacitor C5 while holding the button: it charges to about 8.2 V, well above the gate threshold.',
    ],
    measure: [
      'VEGO in V mode on C5 (+ lead) and GND: 0 V released, about 8.2 V while the button is held.',
      'VEGO in mA mode in series with one segment resistor: about 5.8 mA when that segment is lit.',
    ],
    limits: [LOGIC_MODEL, NO_BOUNCE, DECOUPLE, IDEAL_MEGO],
  },
  'automatic-digital-counter': {
    experiment: [
      'Open the breadboard view: the NE555 clocks the CD4026B, which drives the seven-segment display through seven 1 kΩ resistors.',
      'Press Run (6 s) and open the waveform viewer: the segment currents step through the digits 0 … 9 at about 4.5 counts per second.',
      'Change C1 to 22 µF and run again: the count slows down tenfold.',
    ],
    measure: [
      'Zoolark CH1 on CLK and CH2 on CARRY OUT (pin 5 of the CD4026B): CARRY repeats at CLK / 10.',
      'VEGO in mA mode in series with the a-segment resistor: about 5.8 mA when lit.',
    ],
    limits: [LOGIC_MODEL, NE555_MODEL, DECOUPLE, IDEAL_MEGO],
  },
  'push-button-toggle': {
    experiment: [
      'Open the breadboard view: the debounced button clocks flip-flop 1 of the CD4013B, whose Q̄ output is wired back to D.',
      'Press Run, then click the push button: the LED turns on; click again: it turns off.',
      'Disconnect the Q̄ → D wire and tie D to +9 V: now every press sets Q = 1 and the LED stays on.',
    ],
    measure: [
      'VEGO in V mode on Q (pin 1) and on Q̄ (pin 2): they are always opposite, about 7.6 V and 0 V while the LED is on.',
      'VEGO in mA mode in series with the LED: about 5.8 mA when on.',
    ],
    limits: [LOGIC_MODEL, NO_BOUNCE, DECOUPLE, IDEAL_MEGO],
  },
  'clock-frequency-divider': {
    experiment: [
      'Open the breadboard view: Zoolark drives a 0–4 V, 1 kHz square wave into CLOCK 1 of the CD4013B; Q1 clocks flip-flop 2.',
      'Press Run (10 ms): CLK, Q1 and Q2 appear in the waveform viewer; the Zoolark screen shows Q1 and Q2.',
      'Set the Zoolark frequency to 2 kHz and run again: Q1 becomes 1 kHz and Q2 500 Hz.',
    ],
    measure: [
      'Zoolark CH1 on Q1 (pin 1) and CH2 on Q2 (pin 13), one black GND lead: 500 Hz and 250 Hz.',
      'The generator high level (4 V) is above the 2.5 V switching point of the CD4013B at 5 V, so every rising edge is counted.',
    ],
    limits: [LOGIC_MODEL, SCOPE_1M, DECOUPLE, IDEAL_MEGO],
  },
  'schmitt-trigger-oscillator': {
    experiment: [
      'Open the breadboard view: gate 1 of the CD4093B has both inputs on the capacitor C1; R1 (100 kΩ) feeds the output back to it.',
      'Press Run (10 ms): the capacitor voltage ramps between 2.3 V and 3.3 V, the output is a square wave.',
      'Change C1 to 22 nF and run again: the frequency drops to less than half.',
    ],
    measure: [
      'Zoolark CH1 on the capacitor and CH2 on the output (pin 3): about 1.15 kHz.',
      'Remove the CH1 lead and run: the frequency rises to about 1.2 kHz, because the 1 MΩ scope input no longer loads the capacitor.',
    ],
    limits: [LOGIC_MODEL, 'The Schmitt thresholds are the typical datasheet values; real parts differ from chip to chip, so the bench frequency can differ by 10 % or more.', SCOPE_1M, DECOUPLE, IDEAL_MEGO],
  },
  'shift-register-8-led': {
    experiment: [
      'Open the breadboard view: the DATA slide switch, the CLOCK button and the LATCH button drive the SN74HC595; eight LEDs show QA … QH.',
      'Press Run. Set DATA, click CLOCK: nothing changes on the LEDs yet. Click LATCH: the bit appears on QA.',
      'Clock in the pattern 1, 0, 1, 1 (setting DATA before each CLOCK), then click LATCH: the LEDs show it, the first bit furthest along.',
    ],
    measure: [
      'VEGO in V mode on SER (pin 14) while switching DATA: 5 V or 0 V.',
      'VEGO in mA mode in series with a lit LED: about 6.4 mA.',
    ],
    limits: [LOGIC_MODEL, 'The 74HC595 outputs are modelled as resistances from the datasheet typical output voltages; above 6 V the IC would be out of range (a rating warning is shown).', 'Push buttons are ideal (no contact bounce); a real CLOCK button without debouncing can shift several bits per press.', DECOUPLE, IDEAL_MEGO],
  },
  'led-memory-register': {
    experiment: [
      'Open the breadboard view: as the shift register example, plus a CLEAR button (active low, pull-up) and an OE slide switch.',
      'Press Run, clock in 1, 1, 0, 1 and click LATCH: the LEDs show 1011 from QA. Now clock in more bits: the LEDs do not change.',
      'Move OE to +5V: the LEDs go dark; move it back: the same pattern returns. Click CLEAR, then LATCH: all LEDs go off.',
    ],
    measure: [
      'VEGO in V mode on QA (pin 15) with OE at +5V: the output floats (no defined voltage).',
      'VEGO in V mode on SRCLR (pin 10): 5 V released, 0 V while CLEAR is held.',
    ],
    limits: [LOGIC_MODEL, 'With OE high the outputs are high-impedance; the simulation leaves them unconnected. QH′ (pin 9) is not switched off by OE, as on the real IC.', 'Push buttons are ideal (no contact bounce).', DECOUPLE, IDEAL_MEGO],
  },
};

export const DIGITAL_TEXT: Record<string, LabText> = {
  'three-led-sequencer': {
    body: T`## Objective
Step three LEDs in a repeating red → yellow → green sequence with an NE555 clock and a CD4017B counter.

## Principle
The NE555 astable makes the clock. A CD4017B decade counter (TI SCHS027C) advances one output on each rising clock edge: exactly one of Q0 … Q9 is high. Wiring Q3 back to RESET makes the count restart after Q2, so the cycle has three steps:

$$f_{CLK} = \frac{1}{\ln 2\,(R_1 + 2R_2)\,C_1} \qquad f_{cycle} = \frac{f_{CLK}}{3}$$

An output drives its LED through 1 kΩ. Under load the CD4017B output sags (datasheet output characteristics), so

$$I_{LED} = \frac{V_{OH}(I) - V_{LED}}{R}$$

## Substitution
$R_1 = 10\ \mathrm{k\Omega}$, $R_2 = 68\ \mathrm{k\Omega}$, $C_1 = 4.7\ \mathrm{\mu F}$: $T = \ln 2 \cdot 146\ \mathrm{k\Omega} \cdot 4.7\ \mathrm{\mu F} = 0.476\ \mathrm{s}$, $f_{CLK} = 2.102\ \mathrm{Hz}$ and $f_{cycle} = 0.701\ \mathrm{Hz}$.

At 9 V the output falls to $V_{OH} = 7.59\ \mathrm{V}$ while delivering 5.8 mA; the red LED then drops 1.79 V:

$$I_{LED} = \frac{7.59\ \mathrm{V} - 1.79\ \mathrm{V}}{1\ \mathrm{k\Omega}} = 5.79\ \mathrm{mA}$$

## Theory and simulation
- Clock: theory 2.102 Hz, simulated **2.099 Hz**
- Sequence: theory 0.701 Hz, simulated **699.7 mHz**
- Red LED current: theory 5.79 mA, simulated **5.793 mA**

The first clock period is longer (the capacitor starts empty and charges from 0 V, not from 3 V).`,
    tryIt: ['Move the RESET connection from Q3 to Q5: five steps, the last two dark.', 'Change R2 to 33k: the sequence runs about twice as fast.', 'Hover the CD4017B outputs while running: exactly one is high at a time.'],
  },
  'ten-led-chaser': {
    body: T`## Objective
Make ten LEDs light one after another with a CD4017B decade counter clocked by an NE555.

## Principle
Each rising clock edge moves the high output from $Q_n$ to $Q_{n+1}$; after $Q_9$ it returns to $Q_0$. CARRY OUT is high for counts 0 … 4 and low for 5 … 9, so it is the clock divided by ten:

$$f_{CLK} = \frac{1.44}{(R_1 + 2R_2)\,C_1} \qquad f_{CARRY} = \frac{f_{CLK}}{10}$$

## Substitution
$R_1 = 1\ \mathrm{k\Omega}$, $R_2 = 33\ \mathrm{k\Omega}$, $C_1 = 4.7\ \mathrm{\mu F}$:

$$f_{CLK} = \frac{1.44}{67\ \mathrm{k\Omega} \cdot 4.7\ \mathrm{\mu F}} = 4.573\ \mathrm{Hz} \qquad f_{CARRY} = 457.3\ \mathrm{mHz}$$

Each LED is on for $1/f_{CLK} \approx 0.22\ \mathrm{s}$; a full chase takes about 2.2 s.

## Theory and simulation
- Clock: theory 4.573 Hz, simulated **4.507 Hz**
- CARRY OUT: theory 457.3 mHz, simulated **450.7 mHz**
- LED current (each LED): theory 5.79 mA, simulated **5.793 mA**

With a small $R_1$ the 1.44 formula is least accurate; the simulated NE555 runs 1.4 % slower, like the NE555 Astable example.`,
    tryIt: ['Change C1 to 2.2u: the chase doubles its speed.', 'Connect CLOCK INHIBIT (pin 13) to +9V: the chaser freezes on the current LED.', 'Connect RESET (pin 15) to +9V while running: Q0 stays lit.'],
  },
  'traffic-light-controller': {
    body: T`## Objective
Use one CD4017B counter to make the red, green and yellow phases of a traffic light with different lengths.

## Principle
One cycle is ten clock periods $T$. CARRY OUT is high for counts 0 … 4: it lights red for $5T$. Outputs Q5 … Q8 are combined by four diodes (a diode OR) to light green for $4T$. Q9 lights yellow for $1T$:

$$t_{red} = 5T \qquad t_{green} = 4T \qquad t_{yellow} = T$$

The green path has one extra diode drop $V_D$:

$$I_{green} = \frac{V_{OH} - V_D - V_{LED}}{R}$$

## Substitution
With the NE555 of the sequencer, $T = 0.476\ \mathrm{s}$: red 2.38 s, green 1.90 s, yellow 0.48 s, a full cycle 4.76 s.

For green, the 1N4148 drops 0.66 V and the green LED 1.98 V; the output stays higher ($V_{OH} = 7.76\ \mathrm{V}$) because the current is smaller:

$$I_{green} = \frac{7.76 - 0.66 - 1.98}{1\ \mathrm{k\Omega}} = 5.12\ \mathrm{mA}$$

## Theory and simulation
- Clock: theory 2.102 Hz, simulated **2.099 Hz**
- Red (count 2, t = 1.5 s): on, simulated **5.793 mA**
- Green (count 6, t = 3.5 s): theory 5.12 mA, simulated **5.121 mA**
- Yellow (count 9, t = 4.6 s): simulated **5.715 mA**`,
    tryIt: ['Add a fifth diode from Q4 to the green line: red gets shorter and the green and red phases overlap for one step.', 'Change C1 to 10u: every phase becomes about twice as long.', 'Hover the diode anodes while running: only the active output is high, the others are blocked by their diodes.'],
  },
  'push-button-digital-counter': {
    body: T`## Objective
Count button presses on a seven-segment display with a debounced button, a CD4093B and a CD4026B.

## Principle
While the button is held, C5 charges through R6 towards the divider voltage set by R6 and R7; released, it discharges through R7:

$$v_C(t) = V_{th}\left(1 - e^{-t/\tau_1}\right) \qquad V_{th} = V\,\frac{R_7}{R_6 + R_7} \qquad \tau_1 = (R_6 \parallel R_7)\,C_5$$

Two CD4093B Schmitt NAND gates with tied inputs turn the slow ramp into one clean edge: their thresholds differ ($V_P$ rising, $V_N$ falling), so noise or bounce near one threshold cannot switch the output back. The CD4026B (TI datasheet) counts each rising edge and drives the segments a … g of the SC56-11EWA common-cathode display directly.

## Substitution
$V = 9\ \mathrm{V}$, $R_6 = 10\ \mathrm{k\Omega}$, $R_7 = 100\ \mathrm{k\Omega}$, $C_5 = 1\ \mathrm{\mu F}$: $V_{th} = 8.18\ \mathrm{V}$ and $\tau_1 = 9.09\ \mathrm{ms}$. At 9 V the tied-input thresholds are $V_P = 6.26\ \mathrm{V}$ and $V_N = 4.54\ \mathrm{V}$ (datasheet typical values interpolated between 5 V and 10 V):

$$t_{press} = \tau_1 \ln\frac{V_{th}}{V_{th} - V_P} = 13.2\ \mathrm{ms} \qquad t_{release} = R_7 C_5 \ln\frac{V_{th}}{V_N} = 58.9\ \mathrm{ms}$$

Each lit segment: the output sags to about 7.59 V and the segment drops 1.83 V, so $I = (7.59 - 1.83)/1\ \mathrm{k\Omega} = 5.77\ \mathrm{mA}$.

## Theory and simulation
- Segment current (digit 0, segment a): theory 5.77 mA, simulated **5.765 mA**
- Segment g at digit 0: simulated **0 A** (g is the only segment off for 0)

Each press advances the display by one: 0 → 1 → … → 9 → 0.`,
    tryIt: ['Run the simulation and click the button ten times: the display returns to 0.', 'Connect CLOCK INHIBIT (pin 2) of the CD4026B to +9V: presses are ignored.', 'Change C5 to 10u: the button has to be held about ten times longer before it counts (on the bench).'],
  },
  'automatic-digital-counter': {
    body: T`## Objective
Count automatically from 0 to 9 on a seven-segment display, clocked by an NE555.

## Principle
The NE555 astable clocks the CD4026B; the counter decodes its count straight into the seven segment lines. CARRY OUT completes one period every ten counts:

$$f_{CLK} = \frac{1.44}{(R_1 + 2R_2)\,C_1} \qquad f_{CARRY} = \frac{f_{CLK}}{10}$$

## Substitution
$R_1 = 10\ \mathrm{k\Omega}$, $R_2 = 68\ \mathrm{k\Omega}$, $C_1 = 2.2\ \mathrm{\mu F}$:

$$f_{CLK} = \frac{1.44}{146\ \mathrm{k\Omega} \cdot 2.2\ \mathrm{\mu F}} = 4.483\ \mathrm{Hz} \qquad f_{CARRY} = 448.3\ \mathrm{mHz}$$

Each digit is shown for about 0.22 s.

## Theory and simulation
- Clock: theory 4.483 Hz, simulated **4.485 Hz**
- CARRY OUT: theory 448.3 mHz, simulated **448.5 mHz**
- Segment current: theory 5.77 mA, simulated **5.765 mA**
- Segment g at t = 0.3 s (digit 1: only b and c lit): simulated **0 A**`,
    tryIt: ['Change C1 to 22u: about one count every two seconds.', 'Connect DISPLAY ENABLE IN (pin 3) to GND: the display goes dark while the count continues.', 'Use the waveform cursors on I(a) and I(g) to see which digits light each segment.'],
  },
  'push-button-toggle': {
    body: T`## Objective
Turn an LED on and off with one push button: a CD4013B D flip-flop wired as a toggle.

## Principle
A D flip-flop copies D to Q on each rising clock edge. With $\bar Q$ wired to D, the next state is always the opposite of the present one:

$$Q_{n+1} = D = \bar Q_n$$

The debounced button (as in the digital counter) gives one clean rising edge per press, so each press toggles Q. SET and RESET are tied low (inactive).

## Substitution
Q drives the red LED through 1 kΩ from 9 V. The output sags to $V_{OH} = 7.59\ \mathrm{V}$ at this load and the LED drops 1.79 V:

$$I_{LED} = \frac{7.59\ \mathrm{V} - 1.79\ \mathrm{V}}{1\ \mathrm{k\Omega}} = 5.79\ \mathrm{mA}$$

## Theory and simulation
- Before the first press: $Q = 0$, $\bar Q$ = 9 V, simulated **9.000 V**; LED simulated **0 A**
- After one press: LED theory 5.79 mA, simulated 5.793 mA
- After two presses: off again

The flip-flop starts with Q = 0 at power-on in the simulation; a real CD4013B can start either way unless RESET is pulsed.`,
    tryIt: ['Click the button several times while running: the LED alternates.', 'Connect SET (pin 6) to +9V: Q is forced high and presses do nothing.', 'Connect D (pin 5) to +9V instead of Q̄: the first press turns the LED on and it stays on.'],
  },
  'clock-frequency-divider': {
    body: T`## Objective
Divide a 1 kHz clock by 2 and by 4 with the two toggle flip-flops of a CD4013B.

## Principle
Each flip-flop has $\bar Q$ wired to D, so it toggles on every rising edge of its clock and produces one output period for every two clock periods. Flip-flop 2 is clocked by Q1:

$$f_{Q1} = \frac{f_{CLK}}{2} \qquad f_{Q2} = \frac{f_{CLK}}{4}$$

## Substitution
Zoolark generates a square wave of $2 \pm 2\ \mathrm{V}$ (0 V to 4 V) at 1 kHz. At 5 V the CD4013B switches at 2.5 V, so every edge is seen:

$$f_{Q1} = \frac{1000\ \mathrm{Hz}}{2} = 500\ \mathrm{Hz} \qquad f_{Q2} = \frac{1000\ \mathrm{Hz}}{4} = 250\ \mathrm{Hz}$$

## Theory and simulation
- Clock: 1 kHz, simulated **1.000 kHz**
- Q1: theory 500 Hz, simulated **500.0 Hz**
- Q2: theory 250 Hz, simulated **250.0 Hz**
- Output high level: simulated **4.998 V** (the 1 MΩ scope input draws 5 µA)`,
    tryIt: ['Set the Zoolark frequency to 100 Hz: Q1 50 Hz, Q2 25 Hz.', 'Lower the Zoolark amplitude to 1 V with 1 V offset (0–2 V): the clock never reaches 2.5 V and nothing toggles.', 'Use the cursors on Q1 to check that it changes only on rising CLK edges.'],
  },
  'schmitt-trigger-oscillator': {
    body: T`## Objective
Build an oscillator from one CD4093B Schmitt NAND gate, a resistor and a capacitor.

## Principle
With both inputs on the capacitor the gate is an inverter with hysteresis. When the capacitor rises to $V_P$ the output goes low and discharges it through R; when it falls to $V_N$ the output goes high and charges it again:

$$t_{charge} = \tau \ln\frac{V_{th} - V_N}{V_{th} - V_P} \qquad t_{discharge} = \tau \ln\frac{V_P}{V_N} \qquad f = \frac{1}{t_{charge} + t_{discharge}}$$

The Zoolark scope channel on the capacitor is a 1 MΩ load: with the output high the capacitor sees the Thevenin source $V_{th} = 5\ \mathrm{V} \cdot \frac{1\ \mathrm{M\Omega}}{1.1\ \mathrm{M\Omega}}$ through $R \parallel 1\ \mathrm{M\Omega}$.

## Substitution
Datasheet typical thresholds with tied inputs at 5 V: $V_P = 3.3\ \mathrm{V}$, $V_N = 2.3\ \mathrm{V}$. $V_{th} = 4.545\ \mathrm{V}$, $\tau = 90.9\ \mathrm{k\Omega} \cdot 10\ \mathrm{nF} = 0.909\ \mathrm{ms}$:

$$t_{charge} = 0.536\ \mathrm{ms} \qquad t_{discharge} = 0.328\ \mathrm{ms} \qquad f = 1157\ \mathrm{Hz}$$

Without the scope load ($\tau = 1\ \mathrm{ms}$, $V_{th} = 5\ \mathrm{V}$) it would be 1214 Hz.

## Theory and simulation
- Frequency: theory 1157 Hz, simulated **1.152 kHz**
- Capacitor: theory 2.3 V to 3.3 V, simulated **2.300 V to 3.300 V**
- Output high: simulated **4.991 V**

The output is not exactly 0 V and 5 V under load, which makes the simulated frequency 0.4 % lower.`,
    tryIt: ['Change R1 to 47k: about twice the frequency.', 'Remove the CH1 scope lead from the capacitor: the frequency rises towards 1.2 kHz.', 'Move pin 2 of the gate from the capacitor to GND: the oscillation stops (a NAND with a low input stays high).'],
  },
  'shift-register-8-led': {
    body: T`## Objective
Load eight bits into a 74HC595 one at a time and show them on eight LEDs.

## Principle
The SN74HC595 (TI SCLS041J) has two registers. Each rising edge on SRCLK (CLOCK) shifts the register by one place and copies SER (DATA) into the first place:

$$Q_A \leftarrow SER \qquad Q_{k+1} \leftarrow Q_k$$

The outputs show the storage register, which takes a copy of the shift register only on a rising edge of RCLK (LATCH). So you can shift a whole byte in without the LEDs flickering, then show it at once.

## Substitution
Unlike the CD4000 parts, the 74HC595 has strong outputs: the datasheet gives a typical $V_{OH} = 4.3\ \mathrm{V}$ at $-6\ \mathrm{mA}$ from a 4.5 V supply, about $R_{out} \approx 31\ \Omega$ at 5 V. A lit red LED drops $V_{LED} = 1.80\ \mathrm{V}$ at this current; through 470 Ω:

$$I_{LED} = \frac{5\ \mathrm{V} - 1.80\ \mathrm{V}}{470\ \Omega + 31\ \Omega} = 6.38\ \mathrm{mA}$$

## Theory and simulation
- At power-on all LEDs are off: QA simulated **0 A**, QH simulated **0 A**
- DATA high: SER simulated **5.000 V**
- A lit LED: theory 6.38 mA, simulated 6.381 mA

After eight CLOCK presses the first bit has reached QH; one more pushes it out at QH′ (pin 9).`,
    tryIt: ['Clock in 1, 0, 1, 0, 1, 0, 1, 0 and click LATCH: every other LED lights.', 'Hold DATA high and press CLOCK and LATCH alternately: the LEDs fill up one by one.', 'Set MEGO to 7 V: the 74HC595 is out of its 2–6 V range and a rating warning appears.'],
  },
  'led-memory-register': {
    body: T`## Objective
See the difference between shifting data and updating the outputs: the storage register of a 74HC595 is a memory.

## Principle
The outputs follow the storage register. It changes only on a rising LATCH (RCLK) edge, so new bits can shift in behind a displayed pattern without changing it. OUTPUT ENABLE ($\overline{OE}$, active low) disconnects the outputs without forgetting anything. CLEAR ($\overline{SRCLR}$, active low) empties only the shift register:

$$Q_{out} = \begin{cases} \text{storage register} & \overline{OE} = 0 \\ \text{high impedance} & \overline{OE} = 1 \end{cases}$$

## Substitution
Shift in 1, 1, 0, 1 and latch: QA … QD = 1, 0, 1, 1 (the first bit has moved furthest). Two more CLOCK presses change the shift register to 0, 0, 1, 0, 1, 1 but the LEDs still show 1011. With OE at +5 V all LEDs are dark; back at GND the pattern returns. CLEAR then LATCH shows all zeros. A lit LED draws the same current as in the shift register example:

$$I_{LED} = \frac{5\ \mathrm{V} - 1.80\ \mathrm{V}}{501\ \Omega} = 6.38\ \mathrm{mA}$$

## Theory and simulation
- At power-on: QA simulated **0 A**, QH simulated **0 A**, DATA simulated **5.000 V**
- Every step above is checked against the datasheet function table in both views.`,
    tryIt: ['Latch a pattern, then hold CLEAR: the LEDs stay as they are until the next LATCH.', 'Switch OE to +5V, clock in a new pattern and latch it, then switch OE back: the new pattern appears at once.', 'Hover QH′ (pin 9) while OE is +5V: it still follows the shift register.'],
  },
};
