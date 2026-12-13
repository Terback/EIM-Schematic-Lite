# EIM Schematic Lite

<img src="public/logoOnly.svg" alt="EIM logo" width="64" height="64" />

### 🚀 [Launch EIM Schematic Lite Online](https://terback.github.io/EIM-Schematic-Lite/)

**https://terback.github.io/EIM-Schematic-Lite/** — runs entirely in your browser; nothing to install.

**Version 0.3.0** · [Changelog](CHANGELOG.md)

A lightweight, browser-based schematic drawing application for educators, engineers, students and
technical writers who need clean, professional electronic schematic diagrams — fast.

> Not an EDA tool. No simulation, netlists or PCB. Just drawing, with KiCad-style controls and
> one-click image export.

## Features

- Infinite SVG canvas with a configurable grid (dots/lines, spacing, opacity; display and snap are
  independent), mouse-centred zoom and middle-mouse panning
- Three libraries: **Standard Library** (built-in and generic official symbols), **EIM Library**
  (official EIM Technology products) and **My Library** (your own symbols, stored in the browser),
  with search across names, categories, manufacturer, product, family, keywords and symbol type
- **Configurable EIM instruments**: MEGO (output voltage on a red three-digit display), VEGO
  (measurement mode A / mA / V / Ω, optional reading) and Zoolark (Function Generator with
  amplitude / frequency / offset, or Oscilloscope screen) and MEGO Dual (positive and negative
  output voltages), each set per placed instrument with **E**. Values are illustrative; nothing is
  simulated.
- **EIM development boards**: STEPico and STEPFPGA, each as a Board View (product artwork, 40
  coloured pin indicators) and a Block Diagram, with switchable pin names / numbers
- Schematic, **full-colour illustration** and block symbols, all wired the same way; optional
  per-part resizing (aspect ratio kept, wires follow)
- Exchange symbols as `.symbol.json` and whole libraries as `.library.json` packs
- KiCad-style hover shortcuts: **A** add · **W** wire · **R** rotate · **M** move · **G** drag ·
  **E** edit · **X/Y** mirror · **J** junction · **T** text · **L** label · **P** power
- Orthogonal wire drawing with anchor snapping; wires follow components when dragged (**G**)
- Automatic junction dots where three or more branches meet; crossings stay unconnected unless you
  press **J** on them
- IC/module generator with any number of pins, bulk pin entry, and editing of placed ICs (**E**)
- Per-LED colours and **individual wire colours** (press **E** on a wire, or pick a colour for new
  wires in the toolbar); junction dots take the shared colour of their wires
- **Annotation shapes** (toolbar Shapes menu): rectangles, rounded rectangles, ellipses, circles,
  lines, arrows and text boxes with outline / fill / opacity / dash / arrowhead styles, resize
  handles and right-click stacking (behind or above the circuit). Free text has colour, bold,
  italic and alignment. Shapes never affect connections.
- **Math equations** (Shapes → Math Equation): type LaTeX (or start from a template such as the
  voltage divider) with a live preview, font size and colour; equations move, resize, rotate and
  export as vector graphics like other annotations, and stay editable from their source.
- Box / multi-selection, copy/paste, duplicate, undo/redo
- PNG (1×–4×, white or transparent) and standalone SVG export, auto-cropped to content
- `.schematic.json` project files, local autosave and recovery
- Custom SVG symbol import, IC/module symbol generator, reference image tracing, three themes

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
- **EIM Library** — official EIM Technology products under
  [`public/library/eim/`](public/library/eim/) (categories Instruments, Development Boards, Circuit
  Modules). Read-only like the Standard Library. The instruments are configured per placed
  instance:
  - **MEGO** (DC power supply): output voltage, shown as 0.00–9.99 / 10.0–99.9 on its display; four
    terminals on the right in two red/black pairs, with a wider gap between the pairs.
  - **VEGO** (multimeter): mode A, mA, V or Ω, always visible on the LCD; an optional reading,
    hidden by default; its three physical terminals are the anchors (red, black GND, red).
  - **Zoolark**: Function Generator or Oscilloscope screen; Function Generator amplitude,
    frequency (Hz / kHz / MHz) and DC offset, shown on the screen on request; four connection dots
    (WAV brown, CH1 yellow, CH2 cyan, GND black — hover a dot to see its name).
  - **MEGO Dual** (positive / negative supply): Positive voltage (≥ 0) and Negative voltage (≤ 0,
    typed with its minus sign), shown as "+ 4.5" (red) and "− 4.5" (blue) on the two halves of its
    screen; four anchors at the bottom holes: VCC+, GND (Left), GND (Right), VCC-.

  **Development Boards**: STEPico and STEPFPGA, each as **Board View** (the board artwork, USB at
  the top, a coloured indicator on each of the 40 header holes) and **Block Diagram** (generated
  block with the same pins). Pins 1–20 run down the left side, 40–21 down the right side; hover a
  pin for its number and name. **Show pin names** and **Show pin numbers** are set per part (Board
  View: off by default; Block Diagram: on).

  Every instrument and board also has an **Opacity (%)** setting that fades the product
  illustration while its terminals, wires and labels stay fully visible.

  Open the settings with **E**, a double-click, or right-click → **Edit**.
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

Shortcuts act on the selection, or on the object under the mouse cursor if nothing is selected.

## Mouse

- **Click** selects; **Shift/Ctrl+click** adds to the selection; **drag** on an object moves it
  (wires follow). Drag a reference or value label to reposition it.
- **Drag on empty canvas**: left→right selects enclosed objects; right→left selects anything touched.
- **Double-click** a component, text, wire or shape to edit it. **Right-click** finishes or cancels
  the current tool; on a shape it opens the stacking menu (Bring to Front / Forward, Send
  Backward / to Back).
- **Shapes**: pick one from the toolbar Shapes menu and drag to draw (**Shift** for squares, circles
  and 45° lines). Drag the handles of a selected shape to resize it.
- **Math Equation**: choose it from the Shapes menu, type LaTeX (buttons insert fractions, powers,
  roots, Greek letters and operators; Enter starts a new line), pick a template if you like, then
  **Insert** and click to place. **E** edits it again.
- Drag a symbol from the library onto the canvas, or click it and then click on the canvas
  (repeat clicks to place several; `Esc` when done).

## Project files

Projects are saved as human-readable, versioned JSON (`*.schematic.json`). Custom symbols used in a
project are embedded in it, so it opens on another computer. Work is also autosaved in the browser
and restored on reload. Project files and browser data from earlier versions (before the EIM
rebrand) open unchanged; the internal file-format id remains `schematic-lite`.

See [DEVELOPMENT.md](DEVELOPMENT.md) for the roadmap, [CHANGELOG.md](CHANGELOG.md) for release notes and
[CLAUDE.md](CLAUDE.md) for architecture notes.
