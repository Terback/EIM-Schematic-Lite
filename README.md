# EEDraw by EIM Technology

*Draw. Build. Simulate. Learn.* — formerly **EIM Schematic Lite**. V2.0 is a public beta.

<img src="public/logoOnly.svg" alt="EIM logo" width="64" height="64" />

### 🚀 [Launch EEDraw Online](https://terback.github.io/EIM-Schematic-Lite/)

**https://terback.github.io/EIM-Schematic-Lite/** — runs entirely in your browser; nothing to install.

**Version 2.0.0 (Public Beta)** · [Changelog](CHANGELOG.md) · also at https://eimtechnology.com/schematiclite/

A lightweight, browser-based schematic drawing application for educators, engineers, students and
technical writers who need clean, professional electronic schematic diagrams — fast.

> Not an EDA tool. No simulation, netlists or PCB. Just drawing, with KiCad-style controls and
> one-click image export.

## Features

- Infinite SVG canvas with a configurable grid (dots/lines, spacing, opacity; display and snap are
  independent), mouse-centred zoom and middle-mouse panning
- Four libraries: **Standard Library** (built-in and generic official symbols), **Breadboard
  Library** (breadboards and physical parts), **EIM Library** (official EIM Technology products)
  and **My Library** (your own symbols, stored in the browser),
  with search across names, categories, manufacturer, product, family, keywords and symbol type
- **Configurable EIM instruments**: MEGO (output voltage 3–24 V on a red three-digit display), VEGO
  (measurement mode V / mA / A / Ω / °C with the selector on its marking, optional four-digit
  reading with Ω / kΩ / MΩ) and
  Zoolark (Function Generator with amplitude / frequency / offset, or Oscilloscope screen; 12
  header terminals), each set per placed instrument with **E**. Values are illustrative; nothing is
  simulated.
- **EIM circuit modules**: MEGO Dual (positive and negative output voltages), 10-bit R2R DAC,
  Rotary Encoder & Pushbuttons and Speaker Module, with a coloured, named anchor on every contact
- **Development boards, display modules and modules** (Standard Library): Arduino Uno R3,
  ESP32-S3-DevKitC-1, XIAO ESP32S3, SSD1306 OLED, ST7789 LCD, MicroSD Card Module (SPI) and
  ESP-01S Wi-Fi Module (ESP8266), each as a Board View and a Block Diagram (solid white body)
  with every header contact as a named, coloured anchor
- **EIM development boards**: STEPico and STEPFPGA, each as a Board View (product artwork, 40
  coloured pin indicators) and a Block Diagram, with switchable pin names / numbers
- Schematic, **full-colour illustration** and block symbols, all wired the same way; optional
  per-part resizing (aspect ratio kept, wires follow)
- Exchange symbols as `.symbol.json` and whole libraries as `.library.json` packs
- KiCad-style hover shortcuts: **A** add · **W** wire · **R** rotate · **M** move · **G** drag ·
  **E** edit · **X/Y** mirror · **J** junction · **T** text · **L** label · **P** power ·
  **X** on a pin: No Connect marker
- Orthogonal wire drawing with **smart snap** (pins, then wire ends and junctions, then dashed
  horizontal / vertical alignment guides, then the grid), stable elbows and automatic cleanup of
  accidental jogs; wires follow components when dragged (**G**)
- Automatic junction dots where three or more branches meet; crossings stay unconnected unless you
  press **J** on them. Dots follow the layer of their wires (a wire sent behind a part takes its
  dot with it)
- IC/module generator with any number of pins, bulk pin entry, and editing of placed ICs (**E**)
- Per-LED colours and **individual wire colours** (press **E** on a wire, or pick a colour for new
  wires in the toolbar); junction dots take the shared colour of their wires
- **Annotation shapes** (toolbar Shapes menu): rectangles, rounded rectangles, ellipses, circles,
  lines, arrows and text boxes with outline / fill / opacity / dash / arrowhead styles, resize
  handles and right-click stacking (behind or above the circuit). Free text has colour, bold,
  italic and alignment. Text boxes **wrap to their width** (Auto wrap), **shrink to fit** (Fit to
  box) or keep lines as typed (Manual), with vertical alignment, padding and font. Shapes never
  affect connections.
- **Math equations** (Shapes → Math Equation): type LaTeX (or start from a template such as the
  voltage divider) with a live preview, font size and colour; equations move, resize, rotate and
  export as vector graphics like other annotations, and stay editable from their source.
- Box / multi-selection, copy/paste, duplicate, undo/redo
- PNG (1×–4×, white or transparent) and standalone SVG export, auto-cropped to content, of the
  entire drawing or of a **selected region** (true clipping at the region edge)
- **No Connect markers** (**X** on a pin) to show that a pin is left unconnected on purpose
- **Breadboards on the same canvas**: half (400 holes) and full (830 holes) breadboards, physical
  resistors (colour bands), capacitors, LED, diode, TO-92, TO-220 MOSFET, push button, slide
  switch, passive buzzer, electret microphone and a Generic DIP IC with any label; parts snap into holes and move, rotate and copy with their board; **stretchable leads** on resistors,
  diodes, capacitors, LEDs and TO-92 parts (**B**); **jumper wires** with
  thickness, rounded corners and Dupont / bare / alligator-clip ends. Illustration only: nothing
  is simulated or checked electrically.
- **Flexible jumper wires**: orthogonal, angled or free-curve routing with draggable bend points
  and Dupont connectors at any angle
- **Insert Image**: PNG / SVG pictures in the drawing with rotation, opacity and non-destructive
  crop, stored in the project file
- `.schematic.json` project files, local autosave and recovery
- Custom SVG symbol import, IC/module symbol generator, reference image tracing, three themes
- **LTspice import** (`.asc`): rebuilds an LTspice schematic as an editable EIM drawing with
  Standard Library parts, checks that the connections match and reports anything it could not map

## Getting started

Requires Node.js 20+.

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # unit tests
npm run build    # static build in dist/ (for the GitHub Pages sub-path)
npm run preview  # serve that build at http://localhost:4173/EIM-Schematic-Lite/

npm run library:sync      # after adding/changing Standard Library symbols: validate + rebuild manifest
npm run library:validate  # read-only check (also run by CI before every deployment)
```

Optional browser acceptance checks (Microsoft Edge) live in [`e2e/`](e2e/acceptance.mjs); they have
their own `package.json` and are not part of the app or CI.

## Deployment (GitHub Pages)

Every push to `main` runs [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml): `npm ci` →
Standard Library validation → type check → unit tests → build → deploy to
[terback.github.io/EIM-Schematic-Lite](https://terback.github.io/EIM-Schematic-Lite/). It deploys only
if all of these pass, and can also be started manually from the **Actions** tab ("Run workflow").

Production builds use the base path `/EIM-Schematic-Lite/` (set in `vite.config.ts`); `npm run dev`
still serves from `/`. To host at a domain root instead (e.g. Cloudflare Pages), build with
`npx tsc -b && npx vite build --base=/` and publish `dist`.

Note: saved work and My Library live in the browser's storage, which is per site. Work saved on
`localhost` or another domain does not appear on the GitHub Pages site: move projects with
**Save** / **Open** (`.schematic.json` files) and your symbols with **My Library → Export… /
Import…** — see [Moving My Library to another site or computer](docs/moving-my-library.md).

## Libraries

- **Standard Library** — the built-in symbols plus official symbols kept in this repository under
  [`public/library/`](public/library/) and listed in its `manifest.json`. They are read-only: place
  them, **Duplicate to My Library** to customise a copy, or **Export symbol…**. Maintainers: see
  [How to Add a New Official Symbol to Standard Library](docs/standard-library.md).

  **Development Boards / Display Modules** (v0.9.3), each as a **Board View** (product
  illustration, names hidden by default) and a **Block Diagram** (names shown), with the same
  anchors so wires stay when you swap one for the other:
  - **Arduino Uno R3**: D0–D13, A0–A5, SDA, SCL, AREF, IOREF, RESET, 3V3, 5V, VIN, NC and three
    separate GND contacts; pin numbers are the datasheet header positions (JDIGITAL 1–18,
    JANALOG 1–14). The offset between D8 and D7 is drawn as on the board.
  - **ESP32-S3-DevKitC-1** (v1.1, two USB-C ports): J1 1–22 along the top, J3 1–22 along the
    bottom, as in Espressif's header tables. GPIO35–37 are used internally on octal-PSRAM modules.
  - **XIAO ESP32S3**: D0–D10, 5V, GND, 3V3 (D0 = GPIO1 … D5 = GPIO6, D6 = GPIO43 TX, D7 = GPIO44 RX,
    D8–D10 = GPIO7–9). Hover a contact for its GPIO and functions.
  - **SSD1306 OLED** (I2C): GND, VCC, SCL, SDA. **ST7789 LCD** (SPI, not I2C): GND, VCC, SCL, SDA,
    RES, DC, CS, BLK, as printed on the module.

  **Sensors & Modules** (v0.9.4):
  - **MicroSD Card Module (SPI)**: one 6-pin header, VCC, CS, MOSI, CLK, MISO, GND as printed on
    the module. It seats in a breadboard row (all six contacts in one straight 2.54 mm row).
    Check your module's supply voltage: 3.3 V-only and 5 V (with regulator) variants look alike.
  - **ESP-01S Wi-Fi Module (ESP8266)**: 2 × 4 header, antenna at the top, component side up:
    upper row GND, GPIO2, GPIO0, RXD; lower row TXD, EN, RST, VCC (pins 1–8, the AZ-Delivery
    datasheet drawing). 3.3 V only. Attach only (a 2 × 4 header does not straddle a breadboard).
  - **Generic I²C Module** and **Generic Sensor Module** blocks.

  All Block Diagrams (these modules, the boards and displays, the EIM boards and the generic
  modules) have a solid white body, also in transparent exports, so they hide what is behind them.

  Colours: power red, GND black, signal green, analog yellow, NC hollow. Contacts sit exactly on
  the artwork's header holes, so some are off the 10-unit grid; wires still snap to them. Board
  Views can be attached to a breadboard (right-click → Attach to) but are never seated in holes.
- **EIM Library** — official EIM Technology products under
  [`public/library/eim/`](public/library/eim/) (categories Instruments, Development Boards, Circuit
  Modules). Read-only like the Standard Library. The instruments are configured per placed
  instance:
  - **MEGO** (DC power supply): output voltage 3–24 V (decimals allowed; anything outside the
    range is refused with "MEGO output voltage range is 3–24 V." and never applied or clamped),
    shown as 3.00–9.99 / 10.0–24.0 on its display; four
    terminals on the bottom edge in two red (+) / black (GND) pairs. Turned 90° (**R**) beside a
    breadboard it plugs into the power rails: red on +, black on −.
  - **VEGO** (multimeter): mode V, mA, A, Ω or °C; the selector knob points at the mode's marking
    and the LCD shows the unit. An optional reading (hidden by default; with it hidden the unit and
    knob stay) on a four-digit display (the decimal point and minus take no digit; values that need
    more digits are rounded, "OL" when out of range). Resistance accepts 2.2k / 1M and shows Ω, kΩ
    (lowercase k) or MΩ, the k / M beside Ω; its three sockets are the anchors (red, black COM, red).
  - **Zoolark**: Function Generator or Oscilloscope screen; Function Generator amplitude,
    frequency (Hz / kHz / MHz) and DC offset, shown on the screen on request. Twelve header
    terminals (2 × 6): +5V, −5V, 3.3V (red), PWM, DC (green), WAV (brown), CH1 (yellow), CH2 (cyan)
    and a GND (black) beside WAV, DC, CH1 and CH2 — hover a dot to see its name.

  **Circuit Modules** (no settings besides size, opacity and labels):
  - **MEGO Dual** (positive / negative supply): Positive voltage (≥ 0) and Negative voltage (≤ 0,
    typed with its minus sign), shown as "+ 4.5" (red) and "− 4.5" (blue) on the two halves of its
    screen; four anchors at the bottom holes: VCC+, GND (Left), GND (Right), VCC-.
  - **10-bit R2R DAC**: D9…D0 and GND along the bottom; GND, GND and AOUT on the output header.
  - **Rotary Encoder & Pushbuttons**: 3V3, GND, A, B, S1, K1, K2.
  - **Speaker Module**: GND, GND, VCC, AIN.

  Terminal colours: power red, GND black, signal green, analog / CH1 yellow, CH2 cyan, WAV brown,
  negative supply blue.

  **Development Boards**: STEPico and STEPFPGA, each as **Board View** (the board artwork, USB at
  the top, a coloured indicator on each of the 40 header holes) and **Block Diagram** (generated
  block with the same pins). Pins 1–20 run down the left side, 40–21 down the right side; hover a
  pin for its number and name. **Show pin names** and **Show pin numbers** are set per part (Board
  View: off by default; Block Diagram: on).

  Every instrument, module and board also has an **Opacity (%)** setting that fades the product
  illustration while its terminals, wires and labels stay fully visible.

  Open the settings with **E**, a double-click, or right-click → **Edit**.
- **Breadboard Library** — a half breadboard (400 holes), a full breadboard (830 holes) and
  physical parts with real 2.54 mm footprints: axial resistor and diode, ceramic and electrolytic
  capacitors, 5 mm LED, TO-92, TO-220 MOSFET, tactile push button, 3-pin slide switch, passive
  buzzer, electret microphone (both drawn slightly from above, leads ending on their holes) and
  a **Generic DIP IC (physical)**. See
  [Breadboards and jumper wires](#breadboards-and-jumper-wires).
- **My Library** — symbols you create (Import SVG, IC Builder, duplicates, imports). Use the `⋯`
  button on a symbol (or right-click it) for Export / Delete, and **Import… / Export…** in the
  section header for `.symbol.json` files and `.library.json` packs. Imports are checked first:
  files with scripts, event handlers, external references or invalid numbers are rejected. When an
  id already exists you choose *Replace*, *Keep both* or *Skip*; Standard and EIM Library symbols
  are never replaced and nothing is deleted.

Projects embed the definitions of the symbols they use, so they keep opening even if a library
symbol later changes or disappears.

## Keyboard shortcuts

| Key | Action | Key | Action |
|---|---|---|---|
| A | Add component | Del | Delete |
| W | Wire | Esc | Cancel |
| R | Rotate 90° CCW | Ctrl+D | Duplicate |
| M | Move (detach wires) | Ctrl+Z | Undo |
| G | Drag (keep wires) | Ctrl+Y / Ctrl+Shift+Z | Redo |
| E | Edit properties / wire colour / shape style | Ctrl+S / Ctrl+O | Save / Open |
| X / Y | Mirror | Ctrl+A | Select all |
| J | Junction | Ctrl+C / Ctrl+V | Copy / Paste |
| T / L | Text / Label | Home | Fit to view |
| P | Power symbol | Wheel / Middle drag | Zoom / Pan |
| X on a pin | No Connect marker on / off | Ctrl+E | Export |
| B | Edit leads of a breadboard part | Alt (dragging a lead) | Place the tip off the grid |

Shortcuts act on the selection, or on the object under the mouse cursor if nothing is selected.

## Mouse

- **Click** selects; **Shift/Ctrl+click** adds to the selection; **drag** on an object moves it
  (wires follow). Drag a reference or value label to reposition it.
- **Drag on empty canvas**: left→right selects enclosed objects; right→left selects anything touched.
- **Double-click** a component, text, wire or shape to edit it. **Right-click** finishes or cancels
  the current tool; on a part, wire, text or shape it opens a menu with **Layer Order** (Bring to
  Front, Bring Forward, Send Backward, Send to Back). Wires are drawn above parts by default; a
  wire path moves as one object with its jumper connectors. Breadboards always stay at the bottom,
  under the parts and wires on them. Shapes stack against the circuit as one block.
- **Shapes**: pick one from the toolbar Shapes menu and drag to draw (**Shift** for squares, circles
  and 45° lines). Drag the handles of a selected shape to resize it.
- **Math Equation**: choose it from the Shapes menu, type LaTeX (buttons insert fractions, powers,
  roots, Greek letters and operators; Enter starts a new line), pick a template if you like, then
  **Insert** and click to place. **E** edits it again.
- Drag a symbol from the library onto the canvas, or click it and then click on the canvas
  (repeat clicks to place several; `Esc` when done).

## No Connect markers

With nothing selected, point at a pin (or connection anchor) of any part, including generic ICs,
development boards and custom symbols, and press **X**: a small blue cross marks the pin as
intentionally unconnected. **X** on the same pin removes it again; a marker can also be hovered or
selected and deleted with **Del**. Elsewhere **X** still mirrors (and always mirrors a selection).

- Markers belong to the part and pin: they follow move, drag, rotate, mirror and resize, are copied
  by duplicate and copy / paste, and disappear with their part. Undo / redo, save / open, autosave
  and PNG / SVG export include them.
- A pin that already has a wire, a touching pin or a label gets no marker (the status bar says so).
  If you later wire a marked pin, the marker is removed in the same undoable step; wires are never
  removed for a marker.
- Markers are graphics only: there is no ERC, netlist or connection checking.

## Breadboards and jumper wires

Breadboards are ordinary parts on the same canvas as your schematic: there is no separate mode.

- **Holes**: hover a hole to see its name (`A1`…`J30` / `J63`, rails `TN` / `TP` (top − / +),
  `BN` / `BP` (bottom)). Every hole is a 2.54 mm (one grid step) anchor; no junction dots are drawn
  on boards.
- **Placing parts**: drop a Breadboard Library part over a board. When every lead fits a hole, green
  squares show where it will go and the part snaps in. A part that does not fit stays where you drop
  it, standalone. Parts can be rotated while placing or moving (**R**).
- **Generic DIP IC**: a black DIP package with an editable top label (U5, LM358, NE555, CD4017 …).
  Choose 4–20 pins in Properties. It straddles the centre channel, pin 1 bottom left beside the
  notch. It has no chip-specific pin data: draw the schematic beside it.
- **Sliding Switch (3-pin)**: choose the knob position (Left / Right) in Properties.
- **MOSFET (TO-220, 3-pin)**: an editable top label (IRLZ34N, IRFZ44N, Q1 …) and optional G / D / S
  letters (Properties → Show pin letters; the common N-channel order, check the datasheet).
- **Stretchable leads** (resistor, diode, ceramic and electrolytic capacitors, LED, TO-92):
  select the part and press **B** (or right-click / Properties → Edit Leads). Drag a square handle
  to move one lead tip: it snaps to a real breadboard hole under it, else to the grid (**Alt**:
  anywhere). The body never stretches; wires on the pin follow, but a wire plugged into the hole
  the tip leaves stays in that hole. A part whose tips are all on holes stays seated (also across
  the centre channel); a tip off the holes unseats it. **Reset Leads** restores the footprint.
  **Esc**, **B** or a click elsewhere leaves lead editing. Leads are saved, copied, undone and
  exported like the rest of the part.
- **Resistor colour bands** follow the value (e.g. 4.7k → yellow, violet, red, gold) when four
  bands can show it exactly; otherwise the resistor is drawn without bands.
- **Assemblies**: moving or rotating a board moves everything plugged into it, the jumpers between
  its holes and annotations attached to it (one undo step). Wires to parts off the board stay
  attached and stretch. Moving a part to another board re-seats it there. **Detach** in a part's
  Properties unplugs it without moving it. Boards cannot be mirrored, and seated parts keep their
  true size.
- **Annotations**: select a board together with text or shapes, right-click → **Attach to
  breadboard**; **Detach from breadboard** undoes it. Overlap alone never attaches anything.
- **Jumper wires**: in the toolbar's wire colour menu choose **New wire style → Jumper**, then draw
  with **W** as usual. Choose the routing next to it: **Orthogonal** (corners at right angles),
  **Angled** (straight legs at any angle; **15° snap** optional) or **Free Curve** (each click adds a
  bend point the curve passes through; double-click or Enter finishes). New jumpers start as Free
  Curve, and the menu remembers your choice. **Drawing**: **Quick connect** finishes the wire on the
  first pin, hole or wire you click; **Continuous** lets you click bend points anywhere (over holes,
  pins or other wires) and finishes only on double-click or **Enter**; **Backspace** removes the last
  bend and **Esc** cancels. Either way the wire connects only at its two ends. Select an angled or curved
  jumper to edit it: drag a bend point, drag a midpoint marker to add one, double-click a point
  (or right-click) to remove it. The wire dialog converts between routing styles (both ends stay)
  and sets each connector's angle: **Auto** (along the wire) or **Manual** (0–359°, presets 0, 30,
  45, 60, 90). Double-click a wire (or **E**) to switch it between schematic and jumper
  style and to set colour, thickness, corner radius and the connector at each end: none, bare
  wire, Dupont male, Dupont female or alligator clip. The contact point is always the wire end.
- **EIM instruments**: VEGO and Zoolark connect with jumper wires. MEGO turned 90° seats on the
  power rails of the 400- and 830-hole boards, its terminals reading red, black, red, black from
  top to bottom; MEGO Dual turned 90° seats on them too, and both move with the board. STEPico /
  STEPFPGA Board Views, the circuit modules and the new development boards / display modules can be
  attached to a board (Properties → Attach to, or right-click → Attach to) and detached again;
  attached, they move with it. The R2R DAC (bottom row of 11), Rotary Encoder (A, B, S1, K1, K2) and
  Speaker Module (4-pin header) also seat in holes when that row lands exactly on them. This is an editor alignment; the real products' insertion geometry has not been
  checked against physical hardware.

Examples: [`examples/`](examples/) has an LED experiment, an NE555 blinker and a supply +
divider with VEGO and Zoolark, as editable projects with their exports.
[`review/v0.9.3/`](review/v0.9.3/) has the v0.9.3 examples: flexible breadboard wiring, images,
XIAO with displays, and the Arduino / ESP32-S3 boards. [`review/v0.9.4/`](review/v0.9.4/) has the
v0.9.4 examples: stretched leads, the new modules, block diagrams, smart guides, junction layers,
text box layouts and the MEGO / VEGO displays.

## Inserting images

**Insert Image** (sidebar, beside Import SVG) or drag a `.png` / `.svg` file onto the canvas.
The picture is stored inside the project (copies of it share one stored copy) and is not added to
My Library. PNG keeps its transparency; SVG stays vector and is cleaned of scripts, event handlers
and external references. Limits: 2 MB per PNG, 1 MB per SVG, 6 MB of pictures per project.

- Move, resize from the handles (aspect ratio locked; untick it in the image dialog), rotate
  (**R**, or a rotation angle with **E**), set opacity, copy, duplicate, Layer Order.
- **Crop**: right-click → **Crop…** (or **E** → Crop…). Drag an edge or corner of the crop frame,
  or drag inside it to move it; **Enter** / double-click applies, **Esc** cancels. The hidden part
  is kept, so you can crop again or choose **Reset Crop**.
- Exports show exactly what the canvas shows (crop, rotation, opacity, order, transparency).

## Exporting a selected region

In the **Export** dialog choose **Area → Selected region** (the default stays **Entire drawing**).
The dialog steps aside and the canvas dims around a dashed rectangle:

- drag anywhere to draw a region (any direction), drag inside it to move it, drag an edge or corner
  handle to resize it; zoom and pan work as usual, and nothing in the drawing can be selected or
  changed meanwhile;
- **Enter** or **Use region** returns to the dialog; **Esc** or **Cancel** leaves without exporting.

The dialog then shows the region and the output size; resolution, background and padding work as
before (padding is added around the region). Everything is cut exactly at the region edge:
wires, symbols, board and instrument artwork, shapes, equations and text. The grid and editor
decorations are never exported. SVG output is a vector file with a `viewBox` of the region plus
padding and one clip path; parts completely outside the region are left out. Exporting never
changes the drawing or its undo history. **Change…** picks a new region; the region is kept until
the page is reloaded.

## Importing LTspice schematics

**More menu (`⋯`) → Import LTspice (.asc)…** turns an LTspice schematic into an ordinary, fully
editable EIM drawing: Standard Library parts, native wires, GND symbols, net labels and text. It
is for redrawing and illustrating a circuit; nothing is simulated, no SPICE directive is run and no
model or `.asy` file is read. Everything happens in the browser.

1. Choose the `.asc` file. It is read and checked first; a file that is not a valid LTspice
   schematic shows an error and your drawing is not changed.
2. A summary lists the components (mapped / unsupported), wire segments, grounds, net labels,
   texts, SPICE directives, the nets checked and any unresolved connections, and says whether the
   import is **complete** or **partial**.
3. Optionally tick **Include SPICE Directives as Text** (off by default) to keep `.tran`, `.model`
   … lines as plain text. Comments are always imported.
   **Layout** chooses the spacing: **Compact layout slightly** (default) shortens long empty wire
   runs and gaps, **Compact layout strongly** shortens them further, **Preserve original layout**
   keeps the LTspice spacing. The drawing size before and after is shown next to it.
   Compaction only moves things closer along their rows and columns: connections, junctions,
   crossings, alignment and the arrangement of the circuit stay as they were, wires stay
   orthogonal, nothing is moved onto anything else and no wire gets longer.
4. **Import** opens the result as a new, unsaved drawing (you are asked first if the current one
   has unsaved changes) and fits it to the view. **Cancel** changes nothing.

Supported LTspice symbols (pins verified against real files):

| LTspice | EIM symbol |
| --- | --- |
| `res`, `res2` | Resistor (US, zigzag) |
| `cap` / `polcap` | Capacitor / Polarized Capacitor (`+` kept) |
| `ind`, `ind2` | Inductor |
| `voltage` / `current` | DC Voltage Source / Current Source (polarity and arrow kept) |
| `diode`, `zener`, `schottky`, `LED` | Diode, Zener Diode, Schottky Diode, LED (anode / cathode kept) |
| `npn`, `pnp` | NPN / PNP Transistor (C, B, E) |
| `nmos`, `pmos` | N-MOSFET / P-MOSFET (D, G, S) |
| `Opamps/opamp`, `Opamps/opamp2`, `Opamps/UniversalOpamp2` | Op-Amp (In+, In−, Out) |
| `FLAG 0` / other `FLAG` | GND symbol / net label |

All eight LTspice orientations (R0 … R270, M0 … M270) are supported. Other symbols (for example
`nmos4`, switches, controlled sources, vendor op-amps such as `LT1001`, ICs like `NE555` or your
own `.asy` symbols) are never replaced by a look-alike: they appear as a dashed placeholder box
with their name, reference and value, their wires are kept, and the summary lists their pins as
unresolved. After converting, the importer compares the connections of the drawing with those of
the LTspice file and reports every difference.

Known limitations: the EIM Op-Amp has no supply pins, so wires to the V+ / V− pins of `opamp2` /
`UniversalOpamp2` are left open (and reported). The drawing is scaled by 1.25 (one LTspice grid
step = two EIM grid steps) before the optional compaction; where an EIM symbol is shorter than the
LTspice one, short lead wires join it to the original pin positions. Compaction is deliberately
mild: it never re-routes wires or reorders parts, so a drawing with crowded and empty areas side
by side shrinks less. Text positions are approximate, reference / value labels use
the EIM default positions, `ARC`, `BUSTAP` and `DATAFLAG` records are skipped (and reported), IOPIN
directions are not drawn and the `ind2` phase dot is not shown.


## Project files

Projects are saved as human-readable, versioned JSON (`*.schematic.json`). Custom symbols used in a
project are embedded in it, so it opens on another computer. Work is also autosaved in the browser
and restored on reload. Project files and browser data from earlier versions (before the EIM
rebrand) open unchanged; the internal file-format id remains `schematic-lite`.

See [DEVELOPMENT.md](DEVELOPMENT.md) for the roadmap, [CHANGELOG.md](CHANGELOG.md) for release notes and
[CLAUDE.md](CLAUDE.md) for architecture notes.
