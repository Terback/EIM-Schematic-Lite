# Example Library and Explanations (V2)

Status: implemented and tested locally on `develop/v2`; not deployed.

## Using it

More → **Examples…** (next to Experiments, which is a separate feature and unchanged).

- A compact list: title, DC / Transient badge, category, a one-line description, and a limitation
  note when an example has no breadboard build. Search box and category filter.
- Each row has **Schematic**, **Breadboard** and **Explanation** checkboxes, all ticked by default.
  Every non-empty combination opens (7); the empty one cannot. Explanation only opens the theory
  without a circuit.
- **Open** makes an untitled, editable copy, fitted into view: schematic on the left, breadboard on
  the right, the Explanation panel beside the canvas (it never covers the circuit and collapses to
  a slim tab). The bundled example never changes; **Reset** (Explanation panel) restores the copy
  as it was opened.
- Unsaved work: **Save and Open** / **Discard and Open** / **Cancel**.
- Probes and the simulation setup (DC / transient, run time) are preconfigured.

These are practice examples of the application, not official EIM curriculum.

## Examples (29; flagship ★)

| Example | Analysis | Views | Checked values (simulated) |
|---|---|---|---|
| ★ Voltage Divider | DC | S + B | Vout 6.000 V, I 3.000 mA |
| ★ Potentiometer LED Dimmer | DC | S + B | I(LED) 4.489 mA at 50 % (500 Ω) |
| ★ RC Charging and Discharging | Transient | S + B | 1.985 V / 13.30 mV, 100.0 Hz |
| ★ RC Low-Pass Filter | Transient | S + B | 2.828 Vpp at 1.000 kHz (theory 2.830) |
| ★ Half-Wave Rectifier | Transient | S | 9.280 V peak, 1.509 Vpp ripple |
| ★ BJT LED Switch | DC | S + B | Vce 54.04 mV, I(LED) 9.368 mA |
| ★ Op-Amp Inverting Amplifier | Transient | S | 4.700 Vpp (gain −4.7) |
| ★ NE555 Astable | Transient | S + B | 3–6 V, 6.759 Hz (formula 6.857 Hz) |
| Battery and LED (Battery Pack) | DC | S + B | 15.03 mA |
| LED and Switch | DC | S + B | 9.525 mA |
| RC Charging | Transient | S + B | 3.161 V at 1 s |
| Loaded Potentiometer | DC | S + B | 2.893 V |
| Series and Parallel Resistors | DC | S | 4.000 mA, 8.000 V / 2.000 V, 3 : 1 split |
| Kirchhoff's Laws | DC | S | V(A) 6.818 V, 3.182 mA / 909.1 µA / 2.273 mA |
| RC High-Pass Filter | Transient | S | 1.064 Vpp sine, ±2.000 V square spikes |
| RL Circuit | Transient | S | 31.61 mA at τ, 49.66 mA at 0.5 ms |
| RLC Step Response | Transient | S | 8.645 V overshoot (ζ 0.1), 5.000 V (ζ 1) |
| Common-Emitter Amplifier | Transient | S | 430.2 mVpp from 200 mVpp |
| MOSFET LED Switch | Transient | S | Vds 68.87 mV, 20.69 mA, 500 Hz |
| Op-Amp Non-Inverting Amplifier | Transient | S | 5.700 Vpp (gain 5.7) |
| Voltage Follower | DC | S | 750.0 mV direct, 4.500 V buffered |
| Active Low-Pass Filter | Transient | S | 1.583 Vpp at 1 kHz (theory 1.584) |
| NE555 Monostable | Transient | S | 110 ms pulse, Vc max 6.000 V |
| MEGO and VEGO: Ohm's Law | DC | S | 3.000 mA, 6.000 V |
| VEGO as an Ohmmeter | DC | S | 6.9 kΩ, 1 MΩ |
| LM358 Voltage Follower | DC | S + B | 4.500 V and 3.600 V (both amplifiers), MEGO 9.610 mA |
| LM358 Inverting Amplifier | Transient | S + B | 4.700 Vpp around 4.5 V (6.853 / 2.154 V) |
| LM358 Non-Inverting Amplifier | Transient | S + B | 3.200–6.400 V (gain 3.2), follower 1.000 Vpp |
| LM358 Voltage Comparator | Transient | S + B | 7.443 V / 5.044 mV, averages 2.805 V / 4.658 V |

Without a breadboard build (reported in the list, never faked):

- Half-Wave Rectifier: the 10 V peak input is beyond the ±4 V of the Zoolark generator.
- Op-Amp Inverting / Non-Inverting Amplifier: no breadboard build yet for these TL072 circuits on ±12 V (the TL072 DIP-8 package exists in the Breadboard Library since the IC library expansion; builds are left to the owner's example design).
- Voltage Follower, Active Low-Pass Filter (LM358): no breadboard build has been made yet; the four LM358 examples have builds.
- RL Circuit, RLC Step Response: no breadboard build yet (the Breadboard Library has axial and radial inductors since V2).
- The other schematic-only examples: no breadboard build has been made yet (the list says so).

## How an example is made

- Source drawings are the validated example drawings of `src/sim/examples/build.ts` (the same
  ones as `examples/v2`, M6 / M7 pairs; the dimmer pair `38-led-dimmer-*` is new and is not an
  Experiment).
- `src/sim/examples/library.ts` combines the schematic and the build into ONE document
  (`combineViews`, `src/content/exampleViews.ts`): developer notes removed, the build placed to the
  right of the schematic with a 160-unit gap, tops aligned, every object id prefixed with its view
  (`s:` / `bb:`), and adds the explanation. `selectViews` opens any combination by id prefix alone.
- Files: `examples/v2/library/<id>.schematic.json`, written by
  `UPDATE_V2_EXAMPLES=1 npx vitest run src/sim/examples` (afterwards restore the unrelated
  `examples/v2` files with `git checkout`: they get fresh ids).
- Registry for the app: `src/content/examples.ts` (`EXAMPLES`: id, title, summary, category,
  analysis, views, limitation, flagship). Files are lazy chunks.

`src/sim/examples/library.test.ts` checks every example: a file per entry; each view combination
opens and simulates to the documented values (DC probe readings, transient measurements, no
warnings); **no net joins the schematic and the build**; the build lies right of the schematic;
the two views are equivalent for M7 (`compareDocument`); the explanation is clean, its guide
targets exist, and every formula renders with MathJax.

## Explanations

`doc.explanation = { title, body, guide?, tryIt? }` travels with a project (examples, shared links,
embeds). Untrusted explanations go through `parseExplanation` (text only; body ≤ 20 000
characters, ≤ 24 guide steps, ≤ 12 Try-it lines; unknown fields dropped).

- **Body**: a small Markdown subset rendered as React elements (`Markdown.tsx`): `##` / `###`
  headings, paragraphs, `-` and `1.` lists, `**bold**`, `*italic*`, `` `code` ``, `$inline$` and
  `$$display$$` TeX (MathJax, lazily loaded, sanitised SVG). Example bodies follow: Objective,
  Principle (formulas), Substitution, Theory and simulation (theoretical vs simulated values and
  the reason for any difference).
- **Quick guide**: steps with optional `target` (a control's test id from `GUIDE_TARGETS`, ringed
  while the step is shown) and `needs` (`schematic`, `breadboard`, `circuit`: steps that do not
  apply to the opened views are skipped; Explanation only keeps one step). Previous / Next. Text
  may show the application's own control icons: `{run}`, `{stop}`, `{probe}`, `{setup}`,
  `{export}`, `{more}`, `{fit}`. The guide is optional and never blocks the drawing.
- **Try it yourself**: suggestions with their expected effect.

## LM358 examples

All four run from MEGO at 9 V (single supply) with one LM358: the schematic draws units U1A and U1B,
the build one DIP-8 with pin 1 in E10 (row E: 1OUT, 1IN−, 1IN+, GND; row F: VCC, 2OUT, 2IN−,
2IN+). Every input stays inside 0 … 7.5 V (VCC − 1.5 V) and every output inside the LM358's swing:
the inverting amplifier is biased at a 4.5 V reference buffered by amplifier B; the non-inverting
amplifier's input carries a 1.5 V offset from Zoolark (1.0 … 2.0 V in, 3.2 … 6.4 V out); the
comparator's triangle spans 2 … 6 V. Instrument leads follow the generated-layout conventions
(VEGO female–clip, Zoolark female–male, internal jumpers None–None, MEGO unchanged). Both
amplifiers work in every example; `src/sim/lm358.test.ts` and `e2e/lm358.mjs` check them.
