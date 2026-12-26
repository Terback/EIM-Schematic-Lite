// Example Library, V2.1.2: the hands-on part of every explanation (experiment steps, what to
// measure with the EIM instruments, and what the model leaves out), and the explanation bodies of
// the examples whose drawings were regenerated from circuit specs (EIM instruments in both
// views). Every number quoted here is a simulated value pinned by library.ts / library.test.ts or a
// formula worked out in the text.
//
// Practice material of the application, not official EIM curriculum.

import { DIGITAL_LAB, DIGITAL_TEXT } from './digitalText';

const T = String.raw;

export interface Lab {
  /** Numbered steps: build (or open) the circuit, run it, observe. */
  experiment: string[];
  /** What to measure on the real bench with MEGO / MEGO Dual / VEGO / Zoolark. */
  measure: string[];
  /** What the simulation model does not include. */
  limits: string[];
}

/** Explanation bodies that replace the earlier ideal-source texts (same headings as the others). */
export interface LabText {
  body: string;
  tryIt: string[];
}

const IDEAL_MEGO = 'MEGO is modelled as an ideal voltage source: no ripple, regulation error or current limit is simulated.';
const IDEAL_PARTS = 'Resistors and capacitors are exact and ideal (no tolerance, leakage or series resistance). Real resistors are typically ±1 % or ±5 %, so bench readings differ by a few percent.';
const SCOPE_1M = 'Each Zoolark scope channel is a 1 MΩ load, as on the real instrument; the generator is an ideal source whose amplitude is the peak value (Vpk).';
const VEGO_IDEAL = 'VEGO is an ideal meter: in V mode it draws no current and in mA mode it has no burden voltage. It shows four digits, as the real meter does.';
const LM358_MODEL = 'The LM358 is an idealised model from typical datasheet values: no offset voltage, bias current or noise.';

export const LAB: Record<string, Lab> = {
  'voltage-divider': {
    experiment: [
      'Open the breadboard view: MEGO is seated on the rails, R1 (1 kΩ) and R2 (2 kΩ) are in series between the + and GND rails.',
      'Set MEGO to 9 V and press Run: the Vout tag reads 6.000 V and I(R1) 3.000 mA.',
      'Swap R1 and R2 and run again: Vout becomes 3.000 V, because the output is now across the 1 kΩ resistor.',
    ],
    measure: [
      'VEGO in V mode: red lead on the R1–R2 junction, black lead (COM) on GND. Expect 6.000 V.',
      'VEGO in mA mode: break the circuit between the + rail and R1 and put the meter in series (red toward +). Expect 3.000 mA.',
      'Check that MEGO shows 9.00 V: the divider ratio does not depend on the supply, so 12 V gives 8 V.',
    ],
    limits: [IDEAL_MEGO, IDEAL_PARTS],
  },
  'potentiometer-led-dimmer': {
    experiment: [
      'Build the circuit as in the breadboard view: MEGO 5 V, R1 220 Ω, the potentiometer as a variable resistor and a red LED.',
      'Run the simulation and drag the potentiometer slider in the simulation panel: the LED brightness and I(LED) change.',
      'At 50 % the LED current is 4.489 mA; turn it to 0 % and note that R1 alone now limits the current.',
    ],
    measure: [
      'VEGO in mA mode in series with the LED: watch the current change while you turn the knob.',
      'VEGO in V mode across the LED: its voltage changes only a little (about 1.7–1.9 V) while the current changes a lot.',
    ],
    limits: [IDEAL_MEGO, 'The LED model uses a typical forward voltage for its colour; real LEDs of the same colour differ by about ±0.1 V.', 'The potentiometer track is ideal and linear.'],
  },
  'rc-charge-discharge': {
    experiment: [
      'Zoolark drives a 0 V ↔ 2 V square wave (1 Vpk, 1 V offset, 100 Hz) into R1 = 1 kΩ and C1 = 1 µF.',
      'Run the simulation: the waveform viewer shows Vin and the capacitor voltage Vout.',
      'Place cursor A at a rising edge and cursor B 1 ms later: Vout has covered 63 % of the step (one time constant).',
      'Use Playback to watch the charge and discharge slowly.',
    ],
    measure: [
      'Zoolark CH1 on the generator output and CH2 on the capacitor, one black GND lead to the circuit ground.',
      'Measure the time to 63 % of the step on CH2: it should be about 1 ms.',
    ],
    limits: [SCOPE_1M, IDEAL_PARTS],
  },
  'rc-low-pass': {
    experiment: [
      'Zoolark drives a 4 Vpp, 1 kHz sine into R1 = 1 kΩ and C1 = 159 nF ($f_c$ ≈ 1 kHz).',
      'Run and compare Vin and Vout in the waveform viewer: Vout is about 0.707 of Vin and lags it.',
      'Change the Zoolark frequency to 100 Hz and 10 kHz and run again: the output is almost the input at 100 Hz and about one tenth at 10 kHz.',
    ],
    measure: [
      'Zoolark CH1 on the input and CH2 on the capacitor: read the peak-to-peak values of both channels.',
      'Measure the time shift between the two sine peaks to find the phase lag (45° at $f_c$, that is 0.125 ms at 1 kHz).',
    ],
    limits: [SCOPE_1M, IDEAL_PARTS],
  },
  'half-wave-rectifier': {
    experiment: [
      'This example is schematic only: open it and press Run (Transient).',
      'Watch Vout ripple between the peaks and see the diode current flow only in short pulses near each peak.',
      'Change C1 to 470u and run again: the ripple shrinks, the current pulses become shorter and taller.',
    ],
    measure: [
      'Not built with EIM instruments: Zoolark can deliver only ±4 V and EEDraw has no transformer or mains source. A low-voltage version (Zoolark 4 Vpk, a 1N5819 Schottky diode, a smaller load) can be built and measured with Zoolark CH1 / CH2, but its numbers differ from this example.',
    ],
    limits: ['The source is an ideal 10 V, 50 Hz sine with no internal resistance; a real transformer winding would reduce the peak current and the output.', 'The 1N4001 model is a datasheet-based diode model; capacitor ESR and leakage are not modelled.'],
  },
  'bjt-led-switch': {
    experiment: [
      'Build the circuit as drawn: MEGO 5 V, a 2N3904 with its base resistor, and a red LED with its resistor in the collector.',
      'Run the simulation: Vce is only 54 mV, so the transistor is saturated (fully on).',
      'Increase the base resistor to 470k and run again: the base current is too small, the transistor leaves saturation and the LED dims.',
    ],
    measure: [
      'VEGO in V mode between collector (red) and emitter (COM): a saturated switch reads below about 0.2 V.',
      'VEGO in V mode between base and emitter: about 0.7 V.',
      'MEGO shows the total current (base plus collector), 9.795 mA in the simulation.',
    ],
    limits: [IDEAL_MEGO, 'The 2N3904 model is a DC Gummel–Poon subset with no junction capacitances: switching speed is not modelled.'],
  },
  'op-amp-inverting-amplifier': {
    experiment: [
      'Seat MEGO Dual on the rails (+12 V / −12 V) and build the TL072 inverting amplifier as drawn.',
      'Zoolark generates a 0.5 Vpk, 1 kHz sine; run the simulation and compare Vin and Vout.',
      'Note that Vout is 4.7 times larger and upside down (180° out of phase).',
      'Increase the Zoolark amplitude to 3 V and run again: the output would need ±14.1 V, more than the supply allows, so it clips.',
    ],
    measure: [
      'Zoolark CH1 on the input and CH2 on the output (one GND lead): compare amplitude and phase.',
      'VEGO in V mode on the inverting input: it stays near 0 V (virtual ground).',
    ],
    limits: ['MEGO Dual is modelled as two ideal outputs with one common COM; no current limit is documented, so none is simulated.', SCOPE_1M, 'The TL072 is modelled from typical datasheet values (gain, bandwidth, slew rate, output swing); no offset or noise.'],
  },
  'ne555-astable': {
    experiment: [
      'Build the astable as drawn: MEGO 9 V, NE555, timing resistors and capacitor, and a red LED on the output.',
      'Run the simulation (Transient) and watch Vc ramp between 3 V and 6 V while Vout switches.',
      'Use Playback to see the LED blink at about 6.8 Hz.',
      'Double the timing capacitor and run again: the frequency halves.',
    ],
    measure: [
      'Zoolark CH1 on the timing capacitor (3 V ↔ 6 V ramps) and CH2 on pin 3 (square wave).',
      'Read the frequency on CH2: about 6.8 Hz.',
    ],
    limits: [IDEAL_MEGO, 'The NE555 is a functional model (comparators, latch, discharge transistor) from typical datasheet values.', IDEAL_PARTS],
  },
  'battery-led': {
    experiment: [
      'Place the 9 V battery pack: its red lead goes to + and its black lead to −, as on the board.',
      'Run the simulation: the LED current is 15.03 mA.',
      'In Properties, change the battery pack to 2 × AA (3 V) and run again: the LED current drops sharply.',
    ],
    measure: [
      'VEGO in V mode across the LED: about 1.9 V.',
      'VEGO in mA mode in series with the LED (red toward the battery +): about 15 mA.',
    ],
    limits: ['The battery pack is an ideal source of 1.5 V per AA cell or 9 V: a real battery has internal resistance and its voltage falls as it discharges.', 'The LED model uses a typical forward voltage for red.'],
  },
  'led-switch': {
    experiment: [
      'Build the circuit as drawn: MEGO 5 V, a switch (SPST), 330 Ω and a red LED.',
      'Run the simulation and click the switch on the canvas: the LED turns on and off, and I(D1) follows.',
    ],
    measure: [
      'VEGO in V mode across the open switch: it reads the full supply, because no current flows and nothing else drops any voltage.',
      'VEGO in mA mode in series with the LED: about 9.5 mA with the switch closed.',
    ],
    limits: [IDEAL_MEGO, 'The switch is ideal (zero resistance closed, infinite resistance open, no bounce).'],
  },
  'rc-charging': {
    experiment: [
      'Build the circuit as drawn: MEGO 5 V, R1 10 kΩ and C1 100 µF (stripe to GND).',
      'Run the simulation from an empty capacitor: Vc reaches 3.161 V after 1 s (one time constant) and 4.966 V after 5 s.',
      'Use Playback at 1× to watch the charging in real time.',
    ],
    measure: [
      'VEGO in V mode across C1: read the voltage every second and plot it against time.',
      'Discharge the capacitor before each run (short it through a 100 Ω resistor, never directly).',
    ],
    limits: [IDEAL_MEGO, 'C1 is an ideal capacitor: a real electrolytic has ±20 % tolerance and some leakage current, so the bench time constant differs.'],
  },
  'series-parallel': {
    experiment: [
      'MEGO is seated on the rails and set to 12 V. R1 (1 kΩ) feeds node B; R2 (2 kΩ) and R3 (6 kΩ) both connect node B to node C; R4 (500 Ω) goes from C to GND.',
      'Press Run: I total = 4.000 mA, V(B) = 8.000 V, V(C) = 2.000 V.',
      'Read the branch currents: I(R2) = 3.000 mA and I(R3) = 1.000 mA. They add up to the total current (KCL).',
      'Remove R3 and run again: the total resistance becomes 3.5 kΩ and the current falls to 3.429 mA.',
    ],
    measure: [
      'VEGO in V mode from node B to node C: the voltage across both parallel resistors is the same, 6.000 V.',
      'VEGO in mA mode in series with R2, then with R3: 3.000 mA and 1.000 mA.',
      'MEGO itself shows the total current, 4 mA.',
    ],
    limits: [IDEAL_MEGO, IDEAL_PARTS],
  },
  'kirchhoff-laws': {
    experiment: [
      'U1 (MEGO, 10 V) is seated on the rails; U2 (a second MEGO, 5 V) stands beside the board and is wired with two jumpers.',
      'R1 (1 kΩ) connects U1 to node A, R2 (2 kΩ) connects U2 to node A, R3 (3 kΩ) connects node A to GND.',
      'Press Run: V(A) = 6.818 V, I1 = 3.182 mA, I2 = 909.1 µA, I3 = 2.273 mA.',
      'Check KCL at node A: 3.182 mA − 0.909 mA = 2.273 mA. The current in R2 flows from node A into U2.',
      'Set U2 to 10 V and run again: both sources now push current into node A.',
    ],
    measure: [
      'VEGO in V mode at node A (red) against GND (COM): 6.818 V.',
      'VEGO in mA mode in series with each resistor in turn. The R2 reading is negative if the red lead faces U2, because the current flows into U2.',
      'MEGO U1 shows about 3.18 mA. U2 is pushed backward by 0.91 mA.',
    ],
    limits: [
      IDEAL_MEGO,
      'An ideal source can also absorb current, as U2 does here (−909 µA). Whether a real MEGO accepts reverse current is not stated in its documentation: on the bench, set U2 high enough (above 6.82 V) that it only supplies current.',
      IDEAL_PARTS,
    ],
  },
  'rc-high-pass': {
    experiment: [
      'Zoolark generates a ±1 V, 200 Hz square wave into C1 (100 nF) and R1 (1 kΩ) to GND; CH1 watches the input, CH2 the output.',
      'Run the simulation: at every edge Vout jumps by twice the input step (±2.000 V), then decays to 0 V.',
      'Put cursor A on an edge and cursor B 0.1 ms later: Vout has fallen to 37 % (0.736 V).',
      'Change the Zoolark waveform to sine at 1 kHz and run again: the output is a slightly smaller sine that leads the input.',
    ],
    measure: [
      'Zoolark CH1 on the input (hole B14 side of C1) and CH2 on the output (R1). Use one GND lead.',
      'Set the scope time base so that one edge fills the screen, then measure the decay time to 37 %.',
    ],
    limits: [SCOPE_1M, IDEAL_PARTS, 'The square wave has perfectly sharp edges; a real generator has a finite rise time, which makes the spikes slightly smaller.'],
  },
  'rl-circuit': {
    experiment: [
      'Zoolark generates a 0–4 V square wave at 1 kHz (2 Vpk, 2 V offset) into R1 (470 Ω) and L1 (47 mH) to GND.',
      'Run the simulation: I(L1) rises toward 8.5 mA after each rising edge and falls back after each falling edge.',
      'Measure with the cursors: 0.1 ms after a rising edge the current has reached 63 % of its final value.',
      'Set R1 to 1k and run again: τ halves to 47 µs and the final current halves too.',
    ],
    measure: [
      'Zoolark CH1 on the input and CH2 on the R1–L1 junction (the inductor voltage): CH2 jumps to about +4 V at each rising edge and decays.',
      'A scope measures voltage, not current: to see the current on the bench, swap R1 and L1, so that the resistor goes to GND. CH2 across R1 then shows $I \cdot R_1$.',
    ],
    limits: [SCOPE_1M, 'L1 is an ideal inductor: a real 47 mH inductor has a winding resistance (often tens of ohms), which lowers the final current and shortens τ.', IDEAL_PARTS],
  },
  'rlc-step-response': {
    experiment: [
      'Zoolark generates a 0–4 V square wave at 100 Hz (each step lasts 5 ms) into R1 (200 Ω), L1 (100 mH) and C1 (100 nF) in series.',
      'Run the simulation: Vc overshoots to 6.912 V, then rings at about 1.6 kHz and settles at 4 V.',
      'Measure the ringing period between two peaks of Vc with the cursors (about 0.63 ms).',
      'Set R1 to 2k and run again: ζ = 1, the capacitor rises to 4 V without overshoot (critical damping).',
    ],
    measure: [
      'Zoolark CH1 on the input and CH2 on the capacitor (one GND lead).',
      'Count the visible ring peaks and measure their spacing; compare the first peak with the predicted 6.9 V.',
    ],
    limits: [SCOPE_1M, 'L1 is an ideal inductor. The winding resistance of a real 100 mH inductor adds to R1, so the bench ringing dies out faster than in the simulation.', IDEAL_PARTS],
  },
  'ce-amplifier': {
    experiment: [
      'MEGO (12 V) is seated on the rails. R1 / R2 (47k / 10k) bias the 2N3904 base, RC (2.2k) is the collector load and RE (1k) the emitter resistor; CIN (10 µF) couples the Zoolark signal.',
      'Zoolark generates a 0.1 Vpk (200 mVpp) sine at 1 kHz. Run the simulation.',
      'Compare Vin and Vout: Vout swings 429.2 mVpp around 8.923 V and is inverted.',
      'Replace RC with 4.7 kΩ and run again: the gain rises to about −4.6 and the collector settles lower, near 5.5 V.',
    ],
    measure: [
      'VEGO in V mode first (Zoolark off): emitter about 1.4 V, collector about 8.9 V. These DC values tell you the transistor is biased correctly.',
      'Zoolark CH1 on the input (before CIN) and CH2 on the collector; use AC reading or subtract the 8.9 V DC level to see the 0.43 Vpp signal.',
    ],
    limits: [IDEAL_MEGO, SCOPE_1M, 'The 2N3904 model is a DC Gummel–Poon subset with no junction capacitances, so the gain does not fall at high frequencies as a real amplifier would.'],
  },
  'mosfet-switch': {
    experiment: [
      'MEGO (12 V) is seated on the rails. The 2N7000 has its source on GND, the gate driven through RG (100 Ω), and RPD (100 kΩ) holding the gate low.',
      'RD (470 Ω) and the green LED go from +12 V to the drain.',
      'Zoolark generates a 0–4 V square wave at 1 Hz. Run the simulation, then use Playback: the LED is on for half a second, then off for half a second.',
      'Read the on state: Vds = 106.5 mV and I(D1) = 20.61 mA.',
      'Read the off state: Vds = 10.39 V, not 12 V. The scope’s 1 MΩ input on the drain draws 10 µA through the LED.',
      'Lower the Zoolark amplitude to 1 Vpk (0–2 V) and run again: 2 V is below the 2.1 V threshold, so the LED stays off.',
    ],
    measure: [
      'Zoolark CH1 on the gate drive and CH2 on the drain: the drain falls when the gate rises (an inverting switch).',
      'VEGO in mA mode in series with the LED, with the Zoolark set to a steady 4 V (offset 4 V, amplitude 0): about 20.6 mA.',
    ],
    limits: [
      IDEAL_MEGO,
      SCOPE_1M,
      'The 2N7000 model is a square-law MOSFET derived from onsemi datasheet typical values. Gate capacitance and the body diode are not modelled, and the real on-resistance at 4 V gate drive is somewhat lower than the 5.2 Ω simulated.',
    ],
  },
  'op-amp-non-inverting-amplifier': {
    experiment: [
      'Seat MEGO Dual on the rails (+12 V / −12 V) and build the TL072 non-inverting amplifier as drawn (RF 47k, RG 10k).',
      'Zoolark generates a 0.5 Vpk, 1 kHz sine; run and compare Vin and Vout: Vout is 5.7 times larger and in phase.',
      'Replace RF with 10k and run again: the gain becomes 2.',
    ],
    measure: [
      'Zoolark CH1 on the non-inverting input and CH2 on the output (one GND lead).',
      'MEGO Dual shows the supply voltages; both outputs share one COM, which is the circuit ground.',
    ],
    limits: ['MEGO Dual is modelled as two ideal outputs with one common COM; no current limit is documented, so none is simulated.', SCOPE_1M, 'The TL072 is modelled from typical datasheet values; no offset or noise.'],
  },
  'voltage-follower': {
    experiment: [
      'MEGO (9 V) is seated on the rails. On the left, a 10k / 10k divider (R1, R2) is loaded directly by RL1 (1 kΩ). On the right, an identical divider (R3, R4) feeds an LM358 follower that drives RL2 (1 kΩ).',
      'Press Run. V direct falls to 750.0 mV, because RL1 in parallel with R2 is only 909 Ω.',
      'V buffered stays at 4.500 V, and I(RL2) = 4.500 mA comes from the op-amp output, not through the divider.',
      'Remove RL1 and run again: V direct returns to 4.5 V.',
    ],
    measure: [
      'VEGO in V mode at both divider midpoints, then at the op-amp output (pin 1).',
      'MEGO shows the total current: 6.12 mA in the schematic and 6.47 mA on the breadboard. The breadboard LM358 package also powers its unused second amplifier.',
    ],
    limits: [IDEAL_MEGO, LM358_MODEL, 'The LM358 output reaches only VCC − 1.5 V (7.5 V here), so the follower works only for inputs below 7.5 V.'],
  },
  'active-low-pass-filter': {
    experiment: [
      'MEGO Dual is seated at the right end of the rails: +12 V on the top + rail and −12 V on the bottom rail.',
      'The LM358 (pin 1 in E12) is wired as a unity-gain Sallen–Key filter: R1 and R2 are 10 kΩ, C1 (22 nF) goes to the output and C2 (10 nF) to GND.',
      'Zoolark generates a 1 Vpk sine at 1 kHz. Run: Vout = 1.583 Vpp, 0.79 of the input.',
      'Set the Zoolark to 200 Hz and run again: the output equals the input. At 5 kHz it is less than one twentieth.',
    ],
    measure: [
      'Zoolark CH1 on the input and CH2 on the LM358 output: measure both amplitudes at several frequencies and plot the gain.',
      'The filter falls by 40 dB per decade above f0. At 10 kHz, expect about 1 % of the input.',
    ],
    limits: ['MEGO Dual is modelled as two ideal outputs with one common COM.', LM358_MODEL, SCOPE_1M, IDEAL_PARTS],
  },
  'ne555-monostable': {
    experiment: [
      'MEGO (9 V) is seated on the rails. The NE555 has pin 1 in E16; R1 (10 kΩ) and C1 (10 µF) set the pulse length, and C2 (10 nF) decouples pin 5.',
      'The Zoolark square wave (±4 V, 2 Hz) reaches pin 2 through C3 (10 nF). R2 (10 kΩ) holds pin 2 at 9 V, and D2 (1N4148) stops it from rising above about 10 V.',
      'Run the simulation, then use Playback: at every falling edge (every 0.5 s) the LED lights for 110 ms.',
      'Look at the Trigger trace: it dips to 1.020 V for about 0.1 ms, below the 3 V threshold (VCC / 3).',
      'Set R1 to 47k and run again: each pulse lasts about 0.52 s, longer than the 0.5 s between triggers. Watch what happens.',
    ],
    measure: [
      'Zoolark CH1 on pin 3 (the output pulse), and CH2 on C1 to see the ramp from 0 V to 6 V.',
      'Measure the pulse width on CH1 and compare it with $1.1 R_1 C_1$.',
    ],
    limits: [
      IDEAL_MEGO,
      'The NE555 is a functional model from typical datasheet values.',
      'C1 is ideal. A real 10 µF electrolytic has ±20 % tolerance, so the bench pulse length can differ by as much.',
      'The Zoolark has no pulse or duty-cycle setting, so the trigger pulse is made from the square wave edges by C3 and R2.',
    ],
  },
  'mego-vego-ohms-law': {
    experiment: [
      'MEGO (9 V) is seated on the rails. VEGO M2 (mA) is in series: its red lead goes to the + rail and its COM lead to R1.',
      'R1 (1 kΩ) and R2 (2 kΩ) are in series to GND. VEGO M1 (V) measures across R2.',
      'Press Run: M2 reads 3.000 mA and M1 reads 6.000 V. MEGO shows 3.00 mA.',
      'Check Ohm’s law for R2: 6 V / 3 mA = 2 kΩ.',
      'Move M1 across R1 and run again: 3.000 V. The two voltages add up to 9 V (KVL).',
    ],
    measure: [
      'Exactly as drawn: mA mode always in series (break the circuit), V mode always in parallel.',
      'Never connect a VEGO in mA mode directly across MEGO: it is almost a short circuit.',
    ],
    limits: [IDEAL_MEGO, VEGO_IDEAL, IDEAL_PARTS],
  },
  'vego-ohmmeter': {
    experiment: [
      'There is no supply on the board: an ohmmeter must only measure unpowered parts.',
      'VEGO M1 (Ω) is connected across R1 (4.7 kΩ) and R2 (2.2 kΩ) in series. VEGO M2 (Ω) is across R3 (1 MΩ).',
      'Press Run: M1 reads 6.9 kΩ (series resistances add) and M2 reads 1 MΩ.',
      'Move M1’s red lead to the R1–R2 junction and run again: it reads only R1, 4.7 kΩ.',
    ],
    measure: [
      'On the bench, remove a part from the circuit (or switch the supply off) before you measure its resistance.',
      'Do not hold both resistor leads with your fingers: your body resistance is in parallel with the resistor, which matters at 1 MΩ.',
    ],
    limits: [VEGO_IDEAL, 'The resistors are exact. A real 4.7 kΩ ±5 % resistor can read anywhere from 4.47 to 4.94 kΩ.'],
  },
  'loaded-potentiometer': {
    experiment: [
      'Build the circuit as drawn: MEGO 5 V across the potentiometer (3 kΩ above the wiper, 7 kΩ below it), with R2 (10 kΩ) as a load from the wiper to GND.',
      'Run: the wiper voltage is 2.893 V, not 3.5 V, because the load pulls it down.',
      'Remove R2 and run again: the wiper returns to 3.500 V.',
    ],
    measure: [
      'VEGO in V mode on the wiper (as drawn): compare loaded and unloaded readings.',
      'VEGO in mA mode in series with R2: 289.3 µA.',
    ],
    limits: [IDEAL_MEGO, 'The potentiometer track is ideal and linear.', IDEAL_PARTS],
  },
  'lm358-voltage-follower': {
    experiment: [
      'Build as drawn: MEGO 9 V, one LM358 whose two amplifiers buffer two dividers (4.5 V and 3.6 V) into 1 kΩ loads.',
      'Run: both outputs equal their divider voltages, and each load current comes from its op-amp output.',
      'Disconnect one follower input and connect its load directly to the divider: the voltage collapses (compare the Voltage Follower example).',
    ],
    measure: ['VEGO in V mode on each output (M1 shows 4.500 V).', 'MEGO shows 9.610 mA: the load currents plus the LM358 quiescent current.'],
    limits: [IDEAL_MEGO, LM358_MODEL],
  },
  'lm358-inverting-amplifier': {
    experiment: [
      'Build as drawn: MEGO 9 V. A follower makes a 4.5 V reference, and the second amplifier inverts the Zoolark sine (0.5 Vpk, 1 kHz) with a gain of −4.7 around that reference.',
      'Run: Vout swings from 2.15 V to 6.85 V, inverted, centred on 4.5 V.',
      'Raise the Zoolark amplitude to 1 Vpk: the output would need −0.2 V to 9.2 V and is clipped by the LM358 output range (about 5 mV … 7.5 V).',
    ],
    measure: ['Zoolark CH1 on the input and CH2 on the output.', 'VEGO in V mode on the 4.5 V reference (M1).'],
    limits: [IDEAL_MEGO, LM358_MODEL, SCOPE_1M],
  },
  'lm358-non-inverting-amplifier': {
    experiment: [
      'Build as drawn: MEGO 9 V. Amplifier A has a gain of 3.2 on a 1.0–2.0 V sine (0.5 Vpk on a 1.5 V offset); amplifier B is a follower.',
      'Run: Vout A swings from 3.2 V to 6.4 V, in phase with the input.',
      'Set the offset to 2 V: the output would need 8 V at the top, above VCC − 1.5 V, so it clips near 7.5 V.',
    ],
    measure: ['Zoolark CH1 on the input and CH2 on output A.'],
    limits: [IDEAL_MEGO, LM358_MODEL, SCOPE_1M],
  },
  'lm358-voltage-comparator': {
    experiment: [
      'Build as drawn: MEGO 9 V. A 100 Hz Zoolark triangle wave (around 4 V) is compared with a 4.5 V reference.',
      'Run, then use Playback: the red LED is on while the triangle is above 4.5 V, and the green LED while it is below.',
      'Change the reference divider so that it gives 3 V: the red LED is now on for a longer part of each period.',
    ],
    measure: ['Zoolark CH1 on the triangle and CH2 on output A: a rectangular wave whose duty cycle depends on the reference.', 'VEGO in V mode on the reference (M1, 4.500 V).'],
    limits: [IDEAL_MEGO, LM358_MODEL, 'The LM358 is an op-amp, not a dedicated comparator: its edges are slow (about 25 µs here).'],
  },
  // V2.2.0 Digital Circuits & Logic.
  ...DIGITAL_LAB,
};

/** Explanations of the examples whose drawings were regenerated with EIM instruments. */
export const LAB_TEXT: Record<string, LabText> = {
  'series-parallel': {
    body: T`## Objective
Combine series and parallel resistors into one equivalent resistance, then find every current and voltage.

## Principle
Resistors in series add. Two resistors in parallel combine as the product over the sum:

$$R_{series} = R_1 + R_2 \qquad R_{\parallel} = \frac{R_2 R_3}{R_2 + R_3}$$

The parallel resistors share one voltage, and the current divides in inverse proportion to the resistances.

## Substitution
$R_2 \parallel R_3 = \frac{2\ \mathrm{k\Omega} \cdot 6\ \mathrm{k\Omega}}{8\ \mathrm{k\Omega}} = 1.5\ \mathrm{k\Omega}$, so the total is $1\ \mathrm{k\Omega} + 1.5\ \mathrm{k\Omega} + 500\ \Omega = 3\ \mathrm{k\Omega}$:

$$I = \frac{12\ \mathrm{V}}{3\ \mathrm{k\Omega}} = 4.000\ \mathrm{mA} \qquad V_{BC} = 4\ \mathrm{mA} \cdot 1.5\ \mathrm{k\Omega} = 6.000\ \mathrm{V}$$

$$I(R_2) = \frac{6\ \mathrm{V}}{2\ \mathrm{k\Omega}} = 3.000\ \mathrm{mA} \qquad I(R_3) = \frac{6\ \mathrm{V}}{6\ \mathrm{k\Omega}} = 1.000\ \mathrm{mA}$$

## Theory and simulation
- $I_{total}$: theory 4.000 mA, simulated **4.000 mA** (MEGO shows 4.00 mA)
- $V(B)$: theory 12 − 1 k · 4 mA = 8.000 V, simulated **8.000 V**
- $V(C)$: theory 500 Ω · 4 mA = 2.000 V, simulated **2.000 V**
- $I(R_2)$ / $I(R_3)$: theory 3.000 / 1.000 mA, simulated **3.000 mA / 1.000 mA**: three times the current flows through the resistor with one third of the resistance`,
    tryIt: ['Set R3 to 2k: the two parallel branches carry equal currents.', 'Set MEGO to 6 V: every current and voltage halves.', 'Delete R3: the total resistance rises to 3.5 kΩ.'],
  },
  'kirchhoff-laws': {
    body: T`## Objective
Use Kirchhoff’s current law (KCL) and voltage law (KVL) to solve a circuit with two sources.

## Principle
KCL: the currents into a node add up to zero. With node voltage $V_A$ and each branch written with Ohm’s law:

$$\frac{V_1 - V_A}{R_1} + \frac{V_2 - V_A}{R_2} = \frac{V_A}{R_3}$$

KVL: around any closed loop the voltages add up to zero, which is what each branch term above uses.

## Substitution
$V_1 = 10\ \mathrm{V}$, $V_2 = 5\ \mathrm{V}$, $R_1 = 1\ \mathrm{k\Omega}$, $R_2 = 2\ \mathrm{k\Omega}$, $R_3 = 3\ \mathrm{k\Omega}$:

$$V_A = \frac{V_1/R_1 + V_2/R_2}{1/R_1 + 1/R_2 + 1/R_3} = \frac{10 + 2.5}{1.8333}\ \mathrm{V} = 6.818\ \mathrm{V}$$

$$I_1 = \frac{10 - 6.818}{1\ \mathrm{k\Omega}} = 3.182\ \mathrm{mA} \quad I_2 = \frac{5 - 6.818}{2\ \mathrm{k\Omega}} = -0.909\ \mathrm{mA} \quad I_3 = \frac{6.818}{3\ \mathrm{k\Omega}} = 2.273\ \mathrm{mA}$$

## Theory and simulation
- $V(A)$: theory 6.818 V, simulated **6.818 V**
- $I_1$: theory 3.182 mA, simulated **3.182 mA** (U1 shows 3.18 mA)
- $I_2$: theory 0.909 mA flowing from node A into U2, simulated **909.1 µA** (U2 shows −909 µA)
- $I_3$: theory 2.273 mA, simulated **2.273 mA**; KCL: 3.182 − 0.909 = 2.273 mA

The node voltage is higher than U2’s 5 V, so U2 absorbs current instead of supplying it.`,
    tryIt: ['Set U2 to 10 V: both sources now feed node A, and V(A) rises to 8.182 V.', 'Set U2 to 6.818 V: no current flows in R2 at all.', 'Change R3 to 1k and predict V(A) before you run.'],
  },
  'rc-high-pass': {
    body: T`## Objective
See how a series capacitor passes changes and blocks steady voltages (a high-pass filter).

## Principle
The output is taken across the resistor. A capacitor cannot change its voltage instantly, so every input step appears at the output at once and then decays with the time constant:

$$\tau = R C \qquad v_{out}(t) = \Delta V \, e^{-t/\tau}$$

For sine waves the cut-off frequency is

$$f_c = \frac{1}{2 \pi R C}$$

## Substitution
$R = 1\ \mathrm{k\Omega}$, $C = 100\ \mathrm{nF}$:

$$\tau = 1\ \mathrm{k\Omega} \cdot 100\ \mathrm{nF} = 0.1\ \mathrm{ms} \qquad f_c = \frac{1}{2\pi \cdot 0.1\ \mathrm{ms}} = 1.592\ \mathrm{kHz}$$

The square wave switches between +1 V and −1 V, so each edge is a step of $\Delta V = 2\ \mathrm{V}$. A half period (2.5 ms) is 25 τ, so the output fully settles to 0 V before the next edge.

## Theory and simulation
- $V_{in}$: ±1 V, simulated **1.000 V** maximum
- $V_{out}$ spike: theory ±2 V, simulated **2.000 V / −2.000 V**
- One τ after an edge: theory $2\ \mathrm{V} \cdot e^{-1} = 0.736\ \mathrm{V}$`,
    tryIt: ['Change the Zoolark waveform to sine at 1.6 kHz: the output is 0.707 of the input and leads it by 45°.', 'Set C1 to 1u: τ = 1 ms and the spikes decay ten times more slowly.', 'Set the frequency to 2 kHz with the square wave: the output no longer settles between edges.'],
  },
  'rl-circuit': {
    body: T`## Objective
See how an inductor opposes changes of current, and measure the RL time constant.

## Principle
After a voltage step $V$, the current in a series RL circuit approaches $V / R$ exponentially:

$$\tau = \frac{L}{R} \qquad i(t) = \frac{V}{R}\left(1 - e^{-t/\tau}\right)$$

At the moment of the step the current cannot change, so the whole step appears across the inductor: $v_L = L \, \frac{di}{dt}$.

## Substitution
$V = 4\ \mathrm{V}$ (0–4 V square wave), $R = 470\ \Omega$, $L = 47\ \mathrm{mH}$:

$$\tau = \frac{47\ \mathrm{mH}}{470\ \Omega} = 0.1\ \mathrm{ms} \qquad I_{final} = \frac{4\ \mathrm{V}}{470\ \Omega} = 8.511\ \mathrm{mA}$$

A half period of the 1 kHz square wave is 0.5 ms = 5 τ, so the current reaches $1 - e^{-5} = 99.3\,\%$ of its final value: 8.453 mA.

## Theory and simulation
- $I(L_1)$ maximum: theory 8.453 mA, simulated **8.454 mA**
- $I(L_1)$ minimum: theory $8.511\ \mathrm{mA} \cdot e^{-5} \approx 57\ \mu\mathrm{A}$, simulated **57.07 µA**
- $V(L_1)$ at each rising edge: theory $4\ \mathrm{V} - 470\ \Omega \cdot 57\ \mu\mathrm{A} = 3.973\ \mathrm{V}$, simulated **3.971 V**
- At $t = \tau$ (0.1 ms) after the first edge: theory 63.2 % = 5.38 mA, simulated **5.378 mA**`,
    tryIt: ['Set R1 to 1k: τ = 47 µs and the current settles faster at a lower value.', 'Set the Zoolark frequency to 5 kHz: a half period is only one τ, and the current becomes a triangle-like wave.', 'Set L1 to 10m and predict τ before you run.'],
  },
  'rlc-step-response': {
    body: T`## Objective
See a series RLC circuit ring after a step, and how the resistance damps it.

## Principle
The circuit has a natural frequency and a damping ratio:

$$\omega_0 = \frac{1}{\sqrt{L C}} \qquad \zeta = \frac{R}{2}\sqrt{\frac{C}{L}}$$

With $\zeta < 1$ the capacitor voltage overshoots and rings. The first peak is higher than the final value by the fraction

$$M_p = e^{-\pi \zeta / \sqrt{1 - \zeta^2}}$$

## Substitution
$R = 200\ \Omega$, $L = 100\ \mathrm{mH}$, $C = 100\ \mathrm{nF}$, step 0 → 4 V:

$$\omega_0 = \frac{1}{\sqrt{0.1 \cdot 10^{-7}}} = 10\,000\ \mathrm{s^{-1}} \ (f_0 = 1.592\ \mathrm{kHz}) \qquad \zeta = 100 \cdot \sqrt{10^{-6}} = 0.1$$

$$M_p = e^{-0.3158} = 0.729 \qquad V_{C,max} = 4\ \mathrm{V} \cdot 1.729 = 6.916\ \mathrm{V}$$

The ringing frequency is $f_d = f_0 \sqrt{1 - \zeta^2} = 1.584\ \mathrm{kHz}$, a period of 0.63 ms.

## Theory and simulation
- $V_{C,max}$: theory 6.916 V, simulated **6.912 V** (the scope’s 1 MΩ input adds a little damping)
- $I(L_1)$ peak: theory about 3.45 mA, simulated **3.451 mA**, then **−2.507 mA** on the first swing back
- Critical damping needs $R = 2\sqrt{L/C} = 2\ \mathrm{k\Omega}$`,
    tryIt: ['Set R1 to 2k: critically damped, no overshoot.', 'Set R1 to 50: ζ = 0.025 and the ringing lasts much longer.', 'Set C1 to 400n: f0 halves to about 0.8 kHz.'],
  },
  'ce-amplifier': {
    body: T`## Objective
Bias a bipolar transistor correctly and use it as a voltage amplifier.

## Principle
R1 and R2 set the base voltage, and the emitter sits one $V_{BE}$ lower, which fixes the emitter current through $R_E$. A small input change at the base moves the emitter by the same amount, so the collector current changes by $\Delta v / R_E$. The collector voltage then moves by that change times $R_C$, in the opposite direction:

$$V_B \approx V_{CC} \frac{R_2}{R_1 + R_2} \qquad A_v \approx -\frac{R_C}{R_E + r_e} \qquad r_e = \frac{26\ \mathrm{mV}}{I_E}$$

## Substitution
$V_{CC} = 12\ \mathrm{V}$, $R_1 = 47\ \mathrm{k\Omega}$, $R_2 = 10\ \mathrm{k\Omega}$, $R_C = 2.2\ \mathrm{k\Omega}$, $R_E = 1\ \mathrm{k\Omega}$:

$$V_B \approx 12 \cdot \frac{10}{57} = 2.105\ \mathrm{V} \quad (\text{slightly less under load}) \qquad V_E \approx 1.39\ \mathrm{V} \Rightarrow I_E \approx 1.39\ \mathrm{mA}$$

$$r_e \approx 19\ \Omega \qquad A_v \approx -\frac{2200}{1019} = -2.16$$

## Theory and simulation
- $V_E$ average: simulated **1.394 V**, so $I_E$ = 1.394 mA
- $V_{out}$ average (collector): theory $12 - 2.2\ \mathrm{k} \cdot 1.39\ \mathrm{mA} \approx 8.93\ \mathrm{V}$, simulated **8.923 V**
- $V_{in}$: **200.0 mVpp**; $V_{out}$: theory 432 mVpp, simulated **429.2 mVpp**, inverted (gain −2.15)
- Frequency: **1.000 kHz** in and out`,
    tryIt: ['Set RC to 4.7k: the gain becomes about −4.6 and the collector sits near 5.5 V.', 'Raise the Zoolark amplitude to 2 Vpk: the output would need about 8.6 Vpp around 8.9 V, more than the 12 V supply allows, so it clips.', 'Set RE to 2.2k: the emitter current halves and the gain falls to about −1.'],
  },
  'mosfet-switch': {
    body: T`## Objective
Use an N-channel MOSFET as a low-side switch controlled by a gate voltage.

## Principle
The MOSFET conducts when its gate–source voltage exceeds the threshold $V_{th}$. Driven well above $V_{th}$ it behaves like a small resistance $R_{DS(on)}$, so the load current is set by the supply, the LED and $R_D$:

$$V_{GS} > V_{th} \Rightarrow \text{on} \qquad I_D = \frac{V_{DD} - V_{LED} - V_{DS}}{R_D}$$

No gate current flows in DC: RG only limits charging current, and RPD keeps the gate at 0 V when nothing drives it.

## Substitution
$V_{DD} = 12\ \mathrm{V}$, $R_D = 470\ \Omega$, gate 0 / 4 V, 2N7000 $V_{th} = 2.1\ \mathrm{V}$. With $V_{LED} \approx 2.2\ \mathrm{V}$ (green) and $V_{DS} \approx 0.1\ \mathrm{V}$:

$$I_D \approx \frac{12 - 2.2 - 0.1}{470}\ \mathrm{A} = 20.6\ \mathrm{mA} \qquad R_{DS(on)} = \frac{V_{DS}}{I_D} = \frac{106.5\ \mathrm{mV}}{20.61\ \mathrm{mA}} = 5.2\ \Omega$$

## Theory and simulation
- $V_{GS}$: **3.996 V** when on (RG and RPD divide the 4 V by 100 / 100 100)
- $V_{DS}$ on: simulated **106.5 mV**; $I(D_1)$ on: theory about 20.6 mA, simulated **20.61 mA**
- $V_{DS}$ off: simulated **10.39 V**, not 12 V: the scope’s 1 MΩ channel on the drain draws 10.4 µA through the LED
- Frequency: **1.000 Hz**, the LED is on for 0.5 s of every second`,
    tryIt: ['Set the Zoolark amplitude to 1 (0–2 V): below the threshold, the LED stays off.', 'Set the frequency to 50 Hz and use Playback: the LED looks steadily half-bright.', 'Set RD to 1k: the LED current roughly halves.'],
  },
  'voltage-follower': {
    body: T`## Objective
See why a high-resistance source needs a buffer before it can drive a load.

## Principle
A loaded divider gives the voltage of $R_2$ in parallel with the load. A voltage follower copies its input to its output ($V_{out} = V_{in}$) while drawing almost no input current, and the load current comes from the op-amp supply:

$$V_{direct} = V_S \frac{R_2 \parallel R_L}{R_1 + R_2 \parallel R_L} \qquad V_{buffered} = V_S \frac{R_4}{R_3 + R_4}$$

## Substitution
$V_S = 9\ \mathrm{V}$, all divider resistors 10 kΩ, $R_L = 1\ \mathrm{k\Omega}$, so $R_2 \parallel R_L = 909.1\ \Omega$:

$$V_{direct} = 9\ \mathrm{V} \cdot \frac{909.1}{10\,909.1} = 0.750\ \mathrm{V} \qquad V_{buffered} = 4.500\ \mathrm{V} \qquad I(R_{L2}) = \frac{4.5\ \mathrm{V}}{1\ \mathrm{k\Omega}} = 4.500\ \mathrm{mA}$$

## Theory and simulation
- V direct: theory 0.750 V, simulated **750.0 mV**
- V buffered: theory 4.500 V, simulated **4.500 V**
- $I(R_{L2})$: theory 4.500 mA, simulated **4.500 mA**, far more than the 0.45 mA flowing in the divider`,
    tryIt: ['Set RL1 to 100k: the direct divider barely sags (4.28 V).', 'Set MEGO to 12 V: the buffered output follows to 6 V.', 'Set R4 to 47k: the buffered output would be 7.4 V, close to the LM358 limit of VCC − 1.5 V.'],
  },
  'active-low-pass-filter': {
    body: T`## Objective
Build a second-order active low-pass filter and measure its response.

## Principle
In the unity-gain Sallen–Key filter, C1 feeds the output back to the junction of R1 and R2. This gives a two-pole response with natural frequency $f_0$ and quality factor $Q$:

$$f_0 = \frac{1}{2\pi\sqrt{R_1 R_2 C_1 C_2}} \qquad Q = \frac{\sqrt{R_1 R_2 C_1 C_2}}{C_2 (R_1 + R_2)}$$

$$|H(f)| = \frac{1}{\sqrt{\left(1 - x^2\right)^2 + \left(x / Q\right)^2}} \qquad x = \frac{f}{f_0}$$

## Substitution
$R_1 = R_2 = 10\ \mathrm{k\Omega}$, $C_1 = 22\ \mathrm{nF}$, $C_2 = 10\ \mathrm{nF}$:

$$f_0 = \frac{1}{2\pi \cdot 10\ \mathrm{k\Omega} \cdot 14.83\ \mathrm{nF}} = 1.073\ \mathrm{kHz} \qquad Q = \frac{148.3\ \mu\mathrm{s}}{200\ \mu\mathrm{s}} = 0.742$$

At 1 kHz, $x = 0.932$ and $|H| = 0.791$, so a 2 Vpp input gives 1.583 Vpp.

## Theory and simulation
- $V_{in}$: **2.000 Vpp**, 1.000 kHz
- $V_{out}$: theory 1.583 Vpp, simulated **1.583 Vpp**
- Above $f_0$ the gain falls by 40 dB per decade (a factor of 100 per decade)`,
    tryIt: ['Set the Zoolark frequency to 3 kHz: the output falls to about one eighth of the input.', 'Set both resistors to 4.7k: f0 rises to 2.28 kHz.', 'Swap C1 and C2: Q drops to 0.34 and the response becomes softer.'],
  },
  'ne555-monostable': {
    body: T`## Objective
Make a timer that produces one pulse of fixed length for every trigger.

## Principle
A short dip of pin 2 below $V_{CC}/3$ sets the output high and releases the discharge pin. C1 then charges through R1 until it reaches $2 V_{CC}/3$, which ends the pulse:

$$V_C(t) = V_{CC}\left(1 - e^{-t / R_1 C_1}\right) \qquad T = R_1 C_1 \ln 3 \approx 1.1\, R_1 C_1$$

The Zoolark cannot make short pulses, so C3 and R2 turn each falling edge into a dip: the edge of $\Delta V = -8\ \mathrm{V}$ pulls pin 2 from 9 V down to $9 - 8 = 1\ \mathrm{V}$, and R2 recharges it with $\tau = R_2 C_3$.

## Substitution
$R_1 = 10\ \mathrm{k\Omega}$, $C_1 = 10\ \mu\mathrm{F}$, $V_{CC} = 9\ \mathrm{V}$, $R_2 C_3 = 10\ \mathrm{k\Omega} \cdot 10\ \mathrm{nF} = 0.1\ \mathrm{ms}$:

$$T = 0.1\ \mathrm{s} \cdot 1.0986 = 109.9\ \mathrm{ms} \qquad V_{C,end} = \frac{2}{3} \cdot 9\ \mathrm{V} = 6\ \mathrm{V}$$

## Theory and simulation
- Trigger minimum: theory 1 V, simulated **1.020 V**, below the 3 V threshold
- Pulse length: theory 109.9 ms, simulated **109.7 ms** for each of the three pulses (rising edge at 0.25 s, 0.75 s, 1.25 s)
- $V_C$ at the end of a pulse: theory 6 V, simulated **6.000 V**
- $V_{out}$ high: simulated **7.564 V** with the LED drawing 12.06 mA (the NE555 output stays about 1.4 V below $V_{CC}$)
- Trigger frequency: **2.000 Hz**`,
    tryIt: ['Set C1 to 4.7u: each pulse lasts about 52 ms.', 'Set the Zoolark frequency to 10 Hz: a new edge arrives every 0.1 s, before the pulse ends, and is ignored.', 'Remove D2 and run again: the trigger input now rises above VCC at every rising edge.'],
  },
  'mego-vego-ohms-law': {
    body: T`## Objective
Measure current and voltage with the EIM instruments and verify Ohm’s law.

## Principle
In a series circuit the same current flows everywhere, and it is the supply voltage divided by the total resistance. Each resistor drops $I \cdot R$:

$$I = \frac{V}{R_1 + R_2} \qquad V_{R_2} = I \cdot R_2 \qquad R = \frac{V}{I}$$

An ammeter goes in series (it replaces a piece of wire), a voltmeter in parallel (across the part).

## Substitution
$V = 9\ \mathrm{V}$, $R_1 = 1\ \mathrm{k\Omega}$, $R_2 = 2\ \mathrm{k\Omega}$:

$$I = \frac{9\ \mathrm{V}}{3\ \mathrm{k\Omega}} = 3.000\ \mathrm{mA} \qquad V_{R_2} = 3\ \mathrm{mA} \cdot 2\ \mathrm{k\Omega} = 6.000\ \mathrm{V}$$

## Theory and simulation
- M2 (mA mode, in series): theory 3.000 mA, shows **3.000 mA**
- M1 (V mode, across R2): theory 6.000 V, shows **6.000 V**
- MEGO: 9.00 V, **3.00 mA**
- Ohm’s law: 6.000 V / 3.000 mA = 2.000 kΩ = $R_2$`,
    tryIt: ['Set MEGO to 4.5 V: both readings halve.', 'Move M1 across R1: 3.000 V.', 'Set M2 to V mode while running: it now reads the voltage across itself, and the current stops.'],
  },
  'vego-ohmmeter': {
    body: T`## Objective
Measure resistance with VEGO and confirm that series resistances add.

## Principle
In Ω mode VEGO drives a small known current through the part and shows $R = V / I$. The circuit must be unpowered: any other source would falsify the reading. Resistors in series add:

$$R = \frac{V}{I} \qquad R_{total} = R_1 + R_2$$

## Substitution
$$R_{total} = 4.7\ \mathrm{k\Omega} + 2.2\ \mathrm{k\Omega} = 6.9\ \mathrm{k\Omega} \qquad R_3 = 1\ \mathrm{M\Omega}$$

## Theory and simulation
- M1 across R1 + R2: theory 6.9 kΩ, shows **6.9 kΩ**
- M2 across R3: theory 1 MΩ, shows **1 MΩ** (VEGO picks the kΩ / MΩ range by itself)`,
    tryIt: ['Set R2 to 4.7k: M1 shows 9.4 kΩ.', 'Add a 1k resistor across R3: M2 now reads about 999 Ω, the parallel combination.', 'Set M2 to V mode: it reads 0 V, because nothing in this circuit is powered.'],
  },
  ...DIGITAL_TEXT,
};

/** Headings every Example Library explanation carries, in this order, after its theory. */
export const LAB_HEADINGS = ['## Experiment', '## Measuring with EIM instruments', '## Model limitations'] as const;

/** The explanation body of an example: its theory followed by the three hands-on sections. */
export function labBody(id: string, theory: string): string {
  const lab = LAB[id];
  if (!lab) throw new Error(`example ${id} has no experiment / measurement / limitation text`);
  return [
    theory,
    `${LAB_HEADINGS[0]}\n${lab.experiment.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
    `${LAB_HEADINGS[1]}\n${lab.measure.map((s) => `- ${s}`).join('\n')}`,
    `${LAB_HEADINGS[2]}\n${lab.limits.map((s) => `- ${s}`).join('\n')}`,
  ].join('\n\n');
}

