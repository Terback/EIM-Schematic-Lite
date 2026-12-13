# LTspice import test fixtures

Used by `src/import/ltspice/*.test.ts`. Nothing here is shipped with the app.

## `synthetic/` — written for these tests

Hand-written (and, for `09-orientations.asc`, script-generated) files in the exact LTspice
`.asc` format, using the pin positions of the standard LTspice symbols. They were **not** saved by
LTspice. Each one targets one situation:

| File | What it covers |
|---|---|
| `01-voltage-divider.asc` | resistors, voltage source, ground, net label, T junction |
| `02-rc-lowpass.asc` | rotated resistor, capacitor, source with spaces in its value, ground flag on a wire's middle |
| `03-rlc-and-current-source.asc` | inductor, `SpiceLine` parameters, current source polarity |
| `04-led.asc` | LED |
| `05-diode-rectifier.asc` | diode (R270), polarised capacitor, T junction |
| `06-bjt-amplifier.asc` | NPN, repeated net labels, flag on a pin; **CRLF line endings** |
| `07-mosfet-switch.asc` | NMOS, mirrored PMOS (M0), flags on pins |
| `08-opamp-inverting.asc` | `Opamps\opamp` (In−, In+, OUT) |
| `08b-opamp-supplies.asc` | `Opamps\UniversalOpamp2` with connected supply pins (reported as a limitation) |
| `09-orientations.asc` | every mapped part type in all eight orientations, a label on every pin |
| `10-junctions-crossings.asc` | crossing without connection, 4-way junction, T junction, pin on a wire's middle, wire across a body |
| `11-ground-and-labels.asc` | several grounds, repeated labels, `IOPIN` port |
| `12-unsupported.asc` | unsupported symbols (`sw`, `e`, `nmos4`) |
| `14-directives-comments.asc` | SPICE directives and comments, multi-line text, alignments |

Malformed input (case 13) is tested with inline strings in `asc.test.ts`.

## `real/` — saved by LTspice

Unmodified files created with LTspice and published under the MIT licence. They are kept
byte-for-byte (including their original encodings: Windows-1252, UTF-16LE without BOM, ASCII).

| File | Source | Copyright |
|---|---|---|
| `ce-amplifier.asc` | [ErfanKh127/Digital-Electronics-LTspice](https://github.com/ErfanKh127/Digital-Electronics-LTspice) — `Common Emitter Amplifier/CEAmplifier.asc` | Copyright (c) 2026 Erfan |
| `push-pull-driver.asc` | [AliRezaJoodi/Electronics_Exercises](https://github.com/AliRezaJoodi/Electronics_Exercises) — `Driver_PushPull/Simulate/v1.0.asc` | Copyright (c) 2022 Ali Reza Joodi |
| `led-indicator.asc` | [AliRezaJoodi/Electronics_Exercises](https://github.com/AliRezaJoodi/Electronics_Exercises) — `AcLine_IndicatorLight_1Phase_1xLED/Simulate/v1.0.asc` | Copyright (c) 2022 Ali Reza Joodi |
| `rectifiers.asc` | [alfy7/LTspice-Basics](https://github.com/alfy7/LTspice-Basics) — `4 - Rectifiers/Rectifiers.asc` | Copyright (c) 2017 Alfred Festus Davidson |
| `rlc-circuits.asc` | [alfy7/LTspice-Basics](https://github.com/alfy7/LTspice-Basics) — `3 - RLC Circuits/RLC Circuits.asc` | Copyright (c) 2017 Alfred Festus Davidson |
| `timer-555.asc` | [alfy7/LTspice-Basics](https://github.com/alfy7/LTspice-Basics) — `7 - 555 Timer/555 Timer - I.asc` | Copyright (c) 2017 Alfred Festus Davidson |
| `mosfet-amplifier.asc` | [kfksbtry/HacettepeEEE](https://github.com/kfksbtry/HacettepeEEE) — `Year_2/Spring/ELE214/EXP6/PRE/pre6.asc` | Copyright (c) 2026 Baturay Kafkas |
| `opamp2-filters.asc` | [kfksbtry/HacettepeEEE](https://github.com/kfksbtry/HacettepeEEE) — `Year_2/Spring/ELE228/EXP3/PRE/pre3.asc` | Copyright (c) 2026 Baturay Kafkas |

Each of these files is provided under the following licence:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software
> and associated documentation files (the "Software"), to deal in the Software without
> restriction, including without limitation the rights to use, copy, modify, merge, publish,
> distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
> Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or
> substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
> BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
> NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
> DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
