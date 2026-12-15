# v0.9.4 review assets

Visual acceptance examples for v0.9.4, built in the running app by
[`e2e/review-v094.mjs`](../../e2e/review-v094.mjs) (`npm run review-v094` in `e2e/` with the dev
server on port 4317). Each example has:

- `<name>.schematic.json`: the editable project (open it with **Open**),
- `<name>.png` / `<name>.svg`: the PNG (3×, white) and SVG exports of the whole drawing,
- `<name>-editor.png`: a screenshot of the editor after **Home** (fit to view).

| Example | Shows |
| --- | --- |
| **A** `A-stretched-leads` | Stretched leads on a half-size breadboard: LED cathode two rows down, an electrolytic across the centre channel, a resistor, a ceramic capacitor and a TO-92 with one lead moved, every tip in a real hole and every part still seated; the 2.5D microphone and buzzer; the MicroSD Card Module seated on row J. |
| **B** `B-modules-and-block-diagrams` | ESP-01S and MicroSD Card Module (Board View + Block Diagram), the generic I²C / sensor modules, the Arduino Uno R3 and STEPico Block Diagrams with solid white bodies over a yellow background shape; a junction in front of the I²C module and one whose wires are sent behind the sensor module (its dot is hidden with them). |
| **C** `C-text-boxes` | The same paragraph in Auto wrap, Fit to box and Manual; Chinese text; a URL and a long word (monospace); centred bottom text with 12 px padding; an Auto wrap box whose text is taller than the box and the same text with Fit to box. |
| **D** `D-instruments` | MEGO at 3.3 V and 24 V; VEGO 2.2 kΩ, 1 MΩ, 999.95 Ω → 1 kΩ, 12.34 mA, −1.5 A, 12.35 V and OL, selector on each mode's marking. |
| **E** `E-continuous-jumpers` | Jumpers drawn through the UI in **Continuous** mode: a Free Curve with 6 bends over holes and across another jumper (double-click), an Angled wire with 3 bends (Enter) and an Orthogonal one with a corner inside another jumper (not split). Every wire connects only at its two ends. Open it and select a wire to edit its bend points. |

`screenshots/` holds the editor screenshots of `e2e/v094.mjs`: lead handles and a stretched lead,
a smart alignment guide (dashed, editor only), junction dots in front of / behind a block, the
text box layouts with the overflow marker, and the VEGO dialog; `continuous-drawing.png` (Example E
being drawn: green start, hollow bends, dashed possible end, the status bar instruction and bend
count) and `continuous-end-candidate.png` (a continuous jumper about to finish on a resistor pin).

Examples F–H (`e2e/review-v094b.mjs`, drawn through the UI):

| Example | Shows |
| --- | --- |
| **F** `F-auto-wire-type` | Auto wire type: a wire started on a breadboard hole becomes a jumper, one started on a schematic symbol pin a schematic wire. |
| **G** `G-align-and-guides` | Shapes aligned (Middle), distributed with equal gaps and matched in size through Right-click → Align; `G-smart-guides-drag.png` shows the guides while dragging. |
| **H** `H-educational-illustration` | An educational breadboard illustration: auto-numbered steps 1–3, callouts, highlight, dashed frame, curved arrow and icons from the Graphics & Icons gallery. |

The circuits are illustrations: nothing is simulated or checked electrically.
