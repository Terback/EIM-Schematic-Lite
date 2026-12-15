# EIM Schematic Lite — Development Roadmap

Current release: **v0.7.0**; in development: **v0.8.2** (see [CHANGELOG.md](CHANGELOG.md)).
Live application: **https://terback.github.io/EIM-Schematic-Lite/** (deployed automatically from `main`
by GitHub Actions; see the deployment section in [CLAUDE.md](CLAUDE.md)).

## Implementation plan

1. **Foundation**: Vite/React/TS/Tailwind scaffold, data model (`src/types`), and pure geometry
   (view transform, orientation, snapping, bounds, hit-testing) with unit tests.
2. **Rendering**: a single `renderScene()` that turns the document into SVG markup. The editor
   canvas and the SVG/PNG export both use it, so the output matches the screen.
3. **Editor core**: Zustand store with snapshot history; canvas with grid, zoom, pan; mouse state
   machine (select, box-select, drag, place, wire, move); KiCad-style keyboard layer.
4. **UI**: toolbar, collapsible library sidebar, status bar, add-component popup, property dialog.
5. **MVP completion**: copy/paste/duplicate, save/open, autosave, PNG/SVG export.
6. **Extended**: SVG import (sanitised, IndexedDB), IC generator, reference image, themes.

## Progress checklist

### Phase 1: Core drawing engine
- [x] Application layout
- [x] SVG canvas, dotted grid, snapping
- [x] Mouse-centred zoom, middle-mouse pan, Home = fit
- [x] Built-in component library
- [x] Component placement (click or drag from the sidebar, `A` popup, ghost follows the cursor)
- [x] Selection, box selection (window L→R / crossing R→L), multi-selection, highlighting
- [x] Move (`M`), drag with wires (`G` and mouse drag), rotate (`R`)
- [x] Keyboard shortcuts layer (hover-targeted)
- [x] Orthogonal wire drawing with anchor snapping
- [x] Junction dots
- [x] Component reference/value labels

### Phase 2: MVP
- [x] Property editor (`E` / double-click), draggable labels, reset label positions
- [x] Mirror (`X`/`Y`) and duplicate (`Ctrl+D`)
- [x] Undo / redo
- [x] Copy / paste
- [x] Project save / open (`.schematic.json`, File System Access API with download fallback)
- [x] Autosave and recovery, unsaved-changes prompt
- [x] PNG export (1–4×, white/transparent, padding)
- [x] SVG export
- [x] Complete standard library (35 symbols)

### Phase 3: Extended
- [x] Custom SVG import with sanitisation and anchor editing
- [x] Persistent custom library (IndexedDB, localStorage fallback)
- [x] IC / module generator
- [x] Reference image tracing mode
- [x] Global themes (Monochrome, KiCad-inspired, Modern)

### V0.2: Drawing and usability
- [x] Automatic junction dots derived from geometry (T-joints, connected 4-ways), order-independent
- [x] Wire splitting when a wire starts/ends mid-segment; `J` at a crossing connects it
- [x] `G` slides T-joints along their bar; elbows never overlap the bar
- [x] Branch deletion re-joins split segments; orphaned explicit junctions removed
- [x] IC generator: any pin count, order/duplicate/reorder, bulk entry, edit placed instances (`E`)
- [x] LED colour per instance (presets, custom, none), kept across themes and exports
- [x] Grid settings: show, snap, spacing (5/10/20/25/50/custom), dots/lines, opacity
- [x] Branding: EIM Schematic Lite name, logo and favicon; version 0.2.0

### V0.3: Wire colours, libraries, illustrations
- [x] Optional colour per wire segment; `E` / double-click dialog (presets, custom, reset, live
      preview, cancel); bulk edit of selected wires; toolbar colour for new wires
- [x] Colour preserved through split, `J`, drag/`G` elbows, move, rotate, mirror, paste, undo/redo,
      save/load and recovery; collinear halves only re-join when colours match
- [x] Junction dot colour = shared branch colour, mixed → theme; never affects connectivity
- [x] Standard Library (built-ins + `public/library` official symbols via `manifest.json`, loaded
      from `BASE_URL`, non-blocking warnings) and My Library; new category list
- [x] Read-only official symbols: place, duplicate to My Library, export
- [x] `.symbol.json` export/import and `.library.json` packs with validation, conflict handling and
      an import summary
- [x] `npm run library:sync` / `library:validate`; validation in CI
- [x] Representation types (schematic / illustration / block); full-colour artwork kept as authored;
      SVG ids scoped per definition
- [x] Per-instance size with wires following; optional product label
- [x] Version 0.3.0 released

### V0.4: Basic annotation tools
- [x] Shapes menu: rectangle, rounded rectangle, ellipse, circle, line, arrow, double arrow, text box;
      drag to draw with grid snap and Shift constraint
- [x] Shape editor (E / double-click / right-click): outline, fill, opacity, width, dash, arrowheads,
      radius, rotation; live preview, cancel, one undo step; bulk edit of several shapes
- [x] Text boxes and free text: size, colour, bold, italic, alignment, multiline
- [x] Move, resize handles, rotate, mirror, duplicate, copy/paste, delete, undo/redo
- [x] Right-click stacking with the circuit as one layer (`doc.shapes[].layer`); hit order follows
- [x] Shapes never touch connectivity (no anchors, junctions, snapping)
- [x] Save/load (defensive parsing), autosave, PNG/SVG export and bounds; old files compatible

### V0.5: EIM Library and configurable instruments
- [x] Three top-level libraries (Standard, EIM, My Library), collapsible; EIM Library = official
      symbols under `public/library/eim/` (runtime `library: 'eim'`); search and A cover all three
- [x] Original MEGO / VEGO / Zoolark SVGs kept; symbol files derived by `scripts/eim-instruments.mts`
- [x] MEGO: per-instance output voltage, red seven-segment display (3 digits), four terminal dots
- [x] Zoolark: Function Generator / Oscilloscope per instance, FG values with show/hide, four dots
      (WAV, CH1, CH2, GND), settings kept across mode switches
- [x] VEGO: modes A / mA / V / Ω on the LCD, optional reading (hidden by default), three terminals
- [x] Properties dialog controls (E, double-click, right-click → Edit), live preview, cancel, undo
- [x] Settings survive save/load, autosave, copy/paste, duplicate; themes never recolour them;
      PNG / SVG export with only the screens in use

### V0.7: EIM development boards and MEGO Dual
- [x] STEPico and STEPFPGA Board Views from the supplied SVGs (turned clockwise, USB up; STEPico
      gold pads removed), 40 anchors `pin-1`…`pin-40`, coloured hole indicators
- [x] Block Diagrams from the Generic IC generator; one shared pin map (`src/library/eim/boards.ts`)
      for both representations, generated by `scripts/eim-boards.mts`
- [x] Per-instance pin name / number toggles, opacity, size, product label; tooltips with pin
      number and alternate functions
- [x] MEGO Dual: four anchors (VCC+, GND, GND, VCC-), positive / negative voltages on a split
      red / blue display, opacity
- [x] Persistence, clipboard, undo/redo, PNG / SVG export; unit tests and `e2e/boards.mjs`

### V0.8: LTspice schematic import
- [x] `.asc` parser (`src/import/ltspice/asc.ts`): Version, SHEET, WIRE, FLAG, IOPIN, SYMBOL,
      SYMATTR, WINDOW, TEXT, LINE / RECTANGLE / CIRCLE / ARC; UTF-8, Windows-1252, UTF-16 (with or
      without BOM), CRLF, variable whitespace, negative coordinates; unknown records reported;
      malformed files rejected with the line number
- [x] Explicit pin maps for res, res2, cap, polcap, ind, ind2, voltage, current, diode, zener,
      schottky, LED, npn, pnp, nmos, pmos, Opamps/opamp, opamp2, UniversalOpamp2, each verified
      against real schematics (737 public files, 6,700+ placements); all eight orientations
- [x] Topology-first conversion: wires split at every connection point, deduplicated, merged;
      FLAG 0 → GND, other flags → net labels; placeholders for unsupported symbols
- [x] Connectivity check after every import (native nets vs LTspice nets) with placement repair;
      remaining differences listed as unresolved; complete / partial status
- [x] Import dialog (More menu): summary, unsupported parts, unresolved connections, warnings,
      "Include SPICE Directives as Text" (off by default); unsaved-changes protection; cancel
      changes nothing; result opens as a new unsaved drawing, fitted to the view
- [x] 14 synthetic and 8 real fixtures, connectivity comparison and fault-injection tests,
      `e2e/ltspice.mjs`

### V0.8.1: LTspice import layout compaction
- [x] `src/import/ltspice/compact.ts`: per-axis constraint compaction (gaps between facing objects
      shrink: up to the threshold kept, above it threshold + keep × rest; whole grid steps;
      rows / columns stay aligned; no gap grows, so no wire gets longer; order kept, so
      connectivity, crossings and non-overlap are preserved)
- [x] Layout option in the import dialog: Preserve original / Compact slightly (default) /
      Compact strongly, with the drawing size before → after
- [x] Nets re-checked after compaction with fallback to the original spacing; unit tests on all
      22 fixtures × 2 modes (same nets, no longer wires, no new overlaps, alignment, grid), solver
      tests, save/reopen; sweep of 737 real files; browser checks of the option

### V0.8.2: Drawing & export enhancements
- [x] No Connect markers: `doc.noConnects` ({ id, component, pin }), `X` on a pin toggles,
      hover / select / delete, follow every transform, clipboard and duplicate, pruned in
      `commit` when the pin is wired (same undo step), save / load (old files unchanged), export
- [x] Selected Region export: Area option in the export dialog, region mode on the canvas (draw in
      any direction, move, resize, dimmed outside, Enter / Esc), true clipping via one SVG clip
      path, viewBox = region + padding, PNG from the same SVG, never edits the document
- [x] Unit tests (`noConnect.test.ts`, `regionExport.test.ts`) and `e2e/v082.mjs`

### V0.9.0: Breadboard Library
- [x] Phase 0 checkpoint: `stable/pre-breadboard-v0.8.2` + tag `checkpoint-pre-breadboard-v0.8.2`,
      [docs/PRE_BREADBOARD_CHECKPOINT.md](docs/PRE_BREADBOARD_CHECKPOINT.md)
- [x] Breadboard Library group; half (400) and full (830) boards on one 2.54 mm pitch, stable hole
      anchors, procedural original artwork (Fritzing = geometric reference, THIRD_PARTY_ASSETS.md)
- [x] Physical parts: resistor (colour bands), ceramic / electrolytic capacitor, 5 mm LED, diode,
      TO-92, tactile button, Generic DIP IC (4–20 pins, editable top label)
- [x] Footprint snapping with seat preview, mounts, assemblies (move / rotate / copy / delete as
      one undo step, outside wires rubber-banded), detach, board-to-board moves, explicit
      annotation attachment, hole tooltip
- [x] Jumper wires: colour, thickness, corner radius, five end connectors, wire dialog and
      toolbar style, persistence and export
- [x] EIM: MEGO / MEGO Dual terminal pairs calibrated to the power rails (MEGO seats; geometric
      only, unverified), VEGO / Zoolark via jumpers
- [x] Unit tests (`breadboard.test.ts`, `jumper.test.ts`), `e2e/v090.mjs`, `e2e/examples.mjs`,
      three example projects in `examples/`

### V0.9.1: more breadboard parts (released with 0.8.0 – 0.9.0)
- [x] Sliding Switch (3-pin) with a Left / Right knob position, MOSFET (TO-220, 3-pin) with an
      editable top label and optional G / D / S letters, Passive Buzzer (2-pin), Electret
      Microphone (2-pin); Audio category
- [x] Unit tests (`breadboardParts.test.ts`) and `e2e/v091.mjs`

### V0.9.2: EIM Library reorganisation and instrument artwork
- [x] EIM categories Instruments (MEGO, VEGO, Zoolark), Development Boards (unchanged) and
      Circuit Modules (MEGO Dual moved with the same id; 10-bit R2R DAC, Rotary Encoder &
      Pushbuttons, Speaker Module from `scripts/eim-modules.mts`, instrument type `module`)
- [x] One terminal colour standard; a stable anchor and a dot on every contact
- [x] MEGO: new artwork, landscape display, four bottom-edge terminals; turned 90° it seats on the
      rails of both boards (red, black, red, black from top to bottom)
- [x] VEGO: new artwork, fifth mode °C, selector layer per mode (`VEGO_LAYERS`), unit / reading
      fields in the LCD
- [x] Zoolark: new enclosure, screen images clipped into it, 12 header terminals (legacy ids kept)
- [x] Older projects keep their embedded definitions (no migration needed)
- [x] Placing always uses the current library definition (older embedded copies kept as `--earlier`)
- [x] MEGO Dual seats on the rails; STEPico / STEPFPGA Board Views attach / detach (optional)
- [x] Layer order: wires above parts by default, right-click → Layer Order for parts, wire paths,
      texts and shapes; breadboards always at the bottom (`layerOrder.ts`, optional `z`)
- [x] `circuitModules.test.ts`, `librarySymbols.test.ts`, `layerOrder.test.ts`, updated unit tests,
      `e2e/v092.mjs`, `e2e/layers.mjs`, updated e2e suites

### V0.9.3: flexible jumpers, images, attachment, new boards and displays
- [x] Jumper routing: orthogonal / angled (15° snap) / free curve (`jumperPath.ts`, Catmull-Rom
      through `via`), bend handles (tool `bend`), route conversion, connector angles
      (`angleA` / `angleB`), `mapWire` for every transform, hit testing on the centreline
- [x] Attachment for circuit modules and future Board Views / displays (`isAttachable`), seating
      only on `instrument.mountPins` (DAC 11, encoder 5, speaker 4)
- [x] Sidebar tile menus in a portal (never clipped), upward near the sidebar footer
- [x] Insert Image: `editor/images/` (assets by content key in `doc.images`, `pruneImages`,
      sanitised SVG, crop in image units with `withCrop`, crop tool), Image dialog, crop bar
- [x] Standard Library Development Boards / Display Modules: `src/library/devboards/pinmaps.ts`
      + `scripts/std-boards.mts` (Arduino Uno R3, ESP32-S3-DevKitC-1, XIAO ESP32S3, SSD1306, ST7789)
- [x] `jumperPath.test.ts`, `moduleMounts.test.ts`, `images.test.ts`, `devBoards.test.ts`,
      `e2e/v093.mjs`, `e2e/review-v093.mjs` (examples in `review/v0.9.3/`)

### V0.9.4: usability and visual refinement
- [x] MEGO 3–24 V validation (no clamping); VEGO four-digit LCD with Ω / kΩ / MΩ and suffix input;
      selector pointer recalibrated
- [x] 2.5D microphone / buzzer; MicroSD Card Module and ESP-01S (Sensors & Modules, one pin map)
- [x] Stretchable leads (`physical.leads`, `ComponentInstance.leads`, tool `leads` / B)
- [x] White Block Diagram bodies (`IcSpec.fill`), smart snap and alignment guides
      (`smartSnap.ts`), elbow hysteresis, drawn-path cleanup, junction dots in the layer band
- [x] Text box layouts (`editor/text/textLayout.ts`: wrap / fit / manual, canvas measurer)
- [x] Continuous jumper drawing (Quick connect / Continuous, Free Curve default, remembered)
- [x] `leads.test.ts`, `smartSnap.test.ts`, `v094Drawing.test.ts`, `textLayout.test.ts`,
      `v094Modules.test.ts`, `jumperDrawing.test.ts`, `e2e/v094.mjs`, `e2e/review-v094.mjs` (examples in `review/v0.9.4/`)

## Testing

Run unit tests with `npm test` (it goes through `scripts/test.mjs`). On Windows a bare `npx vitest`
started from a lower-case drive path (`c:\...`) loads two copies of the Vitest runner and every file
fails at `describe` with "Cannot read properties of undefined (reading 'config')"; the script starts
Vitest from the canonical path instead.

- **Unit (Vitest, `npm test`)**: view transform, orientation (all 8 orientations), snapping and
  routing, hit-testing, box selection, rubber-band drag, references, clipboard, label layout at every
  rotation for every symbol, serialization round-trip, malicious-file handling, SVG sanitiser, export,
  automatic junctions / wire splitting / branch deletion / T-joint dragging, IC generator and pin
  edits, LED colours, settings compatibility, wire colours, symbol/library validation and
  import/export, Standard Library loading (both base paths), SVG id scoping, resizing, internal text
  of resized modules (50–300 % × rotation × mirror), annotation
  shapes (creation, style edits, resize / rotate / mirror, stacking and hit order, no effect on
  connectivity, text styles, save/load and sanitising, undo/redo, SVG export and bounds), EIM
  instruments (library files and loader, voltage formatting, displays, modes, transformations
  with attached wires, settings persistence and sanitising, themes, export), math equations
  (LaTeX validation and unsafe commands, fractions / scripts / multi-line, sizing, colour,
  rotation, id scoping, clipboard, save/load and sanitising, export, undo/redo), EIM boards and
  MEGO Dual (pin mappings, anchors, indicators, label toggles, opacity, transformations with
  wires, persistence, voltages and display), LTspice import (parser, encodings, malformed files,
  pin maps, every fixture's nets, fault injection, save/reopen, editing, layout compaction),
  No Connect markers (placement, toggle, connected pins, every symbol kind, transforms, delete,
  clipboard, wiring removes the marker in one step, persistence, export) and region export
  (geometry, viewBox / size / clip path, exclusion, partial objects, transparency, unique ids,
  document unchanged), breadboards (hole counts and ids, lattice, artwork per anchor, footprints,
  DIP across the channel, fitting, rotation, scaling, independent boards, mounts, assemblies,
  clipboard, delete, persistence, junction rules, layer order) and jumper wires (runs, rounded
  paths, connectors, splits / merges, colour, dots, hit-testing, style editing, export,
  persistence), the v0.9.1 parts (footprints, seating, knob, labels, settings, persistence,
  export) and the v0.9.2 EIM products (categories, module terminals and colours, MEGO rail seating,
  VEGO modes and layers, Zoolark terminals and screens, older embedded definitions) (469 tests).
- **Standard Library**: `npm run library:validate` (also in CI).
- **Browser acceptance** (optional, Microsoft Edge): [`e2e/acceptance.mjs`](e2e/acceptance.mjs) has
  its own `package.json` (`cd e2e && npm install`), so `playwright-core` never becomes an app
  dependency. It covers libraries and search, wire colours (draw, E, double-click, bulk, cancel,
  undo, drag elbows, paste, recovery, export), illustrations (ids, themes, resize) and library
  import/export, and fails on console errors or failed requests. Run it against `npm run dev` and
  against `npm run preview` (`/EIM-Schematic-Lite/`).
  [`e2e/annotations.mjs`](e2e/annotations.mjs) (`npm run annotations` in `e2e/`) annotates an
  educational schematic through the UI and checks drawing, editing, handles, stacking, clipboard,
  undo/redo, autosave recovery and PNG/SVG export.
  [`e2e/instruments.mjs`](e2e/instruments.mjs) (`npm run instruments` in `e2e/`) builds a diagram
  with two MEGO, two Zoolark, VEGO, standard parts, coloured wires, shapes and text through the UI
  and checks the libraries, settings dialogs, displays, wiring through rotate / resize / mode
  switches, undo/redo, themes, autosave, save/open and PNG/SVG export.
  [`e2e/equations.mjs`](e2e/equations.mjs) (`npm run equations` in `e2e/`) draws a voltage
  divider, inserts its equation from the template, edits size and colour, duplicates it with a
  numerical example, and checks lazy loading (no other hosts), handles, R / M, clipboard,
  stacking, autosave, save/open and standalone PNG/SVG export.
  [`e2e/boards.mjs`](e2e/boards.mjs) (`npm run boards` in `e2e/`) places all four board symbols
  and MEGO Dual, checks search, tooltips, pin label toggles, opacity, voltages, coloured wiring,
  resize / rotate, an equation, clipboard, undo, autosave, save/open and PNG/SVG export.
  [`e2e/ltspice.mjs`](e2e/ltspice.mjs) (`npm run ltspice` in `e2e/`) imports real and synthetic
  `.asc` files through the menu and checks the summary (complete / partial / malformed), cancel,
  unsaved-changes protection, the directives option, then edits the result (rotate, mirror,
  delete, drag with rubber-band wires, properties, duplicate, paste, undo/redo), adds a MEGO, a
  STEPico board and an equation, and checks save/open and PNG/SVG export. `LT_FIXTURES`
  overrides the fixture folder.
  [`e2e/v082.mjs`](e2e/v082.mjs) (`npm run v082` in `e2e/`) builds an acceptance drawing (an
  imported LTspice circuit, an LED circuit with coloured wires, a STEPico board with No Connect
  markers, a MEGO, text, an arrow and an equation) and checks X on pins (toggle, connected pins,
  mirror kept elsewhere), delete, drag / rotate / mirror / resize, duplicate, paste, wiring a
  marked pin, undo / redo, autosave, save / open, then region mode (zoom and pan, reverse drag,
  move, resize, blocked keys, Esc / Cancel / Enter) and four region exports (PNG and SVG sizes,
  viewBox, clip path, contents, transparency, unique ids, no network, document unchanged).
  [`e2e/v090.mjs`](e2e/v090.mjs) (`npm run v090` in `e2e/`) places boards and every physical part
  through the sidebar, checks seat preview, snapping, mounts, undo, DIP pin-count swap, assembly
  drag / rotate / undo, mirror refusal, moving between boards, Detach, annotation attachment,
  jumper drawing and styling, MEGO seating, VEGO via jumpers, autosave, save / open, full and
  region PNG / SVG export, and times a scene with 6 boards, 36 parts and 60 jumpers.
  [`e2e/v091.mjs`](e2e/v091.mjs) (`npm run v091` in `e2e/`) places the switch, MOSFET, buzzer
  and microphone on and off a board and checks seating, the switch position and MOSFET label /
  letters in Properties, rotation, the board assembly, copy / paste, duplicate, delete, undo / redo,
  the MEGO / MEGO Dual rail alignment, autosave, save / open and full / region PNG / SVG export.
  [`e2e/v092.mjs`](e2e/v092.mjs) (`npm run v092` in `e2e/`) checks the EIM
  categories, places and wires the three circuit modules, edits size / opacity / labels / rotation,
  checks MEGO's terminal order in all four rotations, seats MEGO and MEGO Dual on both boards
  and moves them with the board, checks the DAC pitch on a board, attaches and detaches STEPico /
  STEPFPGA, opens a v0.9.1 project and places new products beside the old ones, steps VEGO through its five modes and Zoolark
  through both, exports full and region PNG / SVG (unique ids, self-contained) and writes
  screenshots of each product for visual review.
  [`e2e/layers.mjs`](e2e/layers.mjs) (`npm run layers` in `e2e/`) checks the layer order: a
  jumper in front of, between and behind Zoolark and VEGO (rendered pixels, connectors included),
  the Layer Order submenu, undo / redo, an R2R DAC and an attached STEPico on a breadboard (never
  below the board, assembly unchanged), annotations on top, duplicate, autosave, save / reopen and
  full / region PNG / SVG export in the same order.
  [`e2e/examples.mjs`](e2e/examples.mjs) (`npm run examples` in `e2e/`) rebuilds the projects in
  `examples/` and checks seating and jumper ends.
  [`e2e/v093.mjs`](e2e/v093.mjs) (`npm run v093` in `e2e/`) checks the sidebar menus, flexible
  jumpers (drawing, bend points, angles, conversion, moves, layer order, clipboard, persistence,
  export), module attachment and seating, Insert Image (insert, limits, drop, transforms, crop,
  opacity, clipboard, undo, layer order, save / autosave, PNG transparency, SVG export) and the new
  boards / displays (listing, off-grid contacts, pin names, attach).
  [`e2e/review-v093.mjs`](e2e/review-v093.mjs) (`npm run review-v093` in `e2e/`) rebuilds the
  review examples A–D in `review/v0.9.3/` (projects, PNG / SVG exports, editor screenshots).
  [`e2e/v094.mjs`](e2e/v094.mjs) (`npm run v094` in `e2e/`) checks stretchable leads (handles,
  hole snapping, wires, unseating, undo, round trip, reset), smart snap (off-grid pins with Snap on
  and off, guides, hysteresis, zoom), stable elbows, junction layers, white Block Diagrams, text box
  layouts (wrap, reflow, overflow marker, fit, undo / redo, clipboard, export lines), the MEGO /
  VEGO dialog and continuous jumper drawing (bends over holes / wires, double-click / Enter,
  Backspace, Esc, bend handles, undo, save / reopen, exports, Quick connect, schematic wires). [`e2e/review-v094.mjs`](e2e/review-v094.mjs) rebuilds `review/v0.9.4/`.
- **LTspice import (unit)**: `src/import/ltspice/*.test.ts` compare the nets of every imported
  fixture with hand-written expected nets (tokens such as `R1.2`, `@label`, `GND`), check that
  wires have no zero-length, duplicate or overlapping segments, and inject faults (a removed wire,
  a moved part, a bridging wire) to prove the comparison catches them. A sweep over 737 public
  LTspice schematics (not in the repo) gave 0 parse errors and 0 connectivity differences.

## Known limitations / next steps

- Breadboards (v0.9.0): illustration only — no strips, nets, shorts or ERC; a jumper lying across
  holes does not connect to them (only its ends count). Physical parts are drawn front-on
  (capacitors, LED, TO-92 stand up), so a tall body can cover neighbouring holes; place parts so
  their bodies do not hide other leads. Footprints are fixed (resistor / diode 4 pitches, ceramic
  2, electrolytic / LED 1, button 2 × 3, slide switch / MOSFET 1, buzzer 3, microphone 1); there
  are no alternative lead spacings (real buzzers are about 6.5–7.6 mm). TO-92 pinout depends on the
  device and is not assumed; the MOSFET's optional G / D / S letters show the common N-channel
  order only. The slide switch, buzzer and microphone are drawn from above, so their pins sit under
  the body. Some full-size boards split their power rails in the
  middle; the drawing does not show this.
- MEGO / MEGO Dual on breadboards: the terminal pairs are calibrated to a breadboard's power rails
  (one pitch within a pair, 18 pitches pair to pair). Turned 90° beside a board (MEGO origin 100
  units left of the first rail column, MEGO Dual 60), MEGO's terminals read red, black, red, black
  from top to bottom (red on TN / BN, black on TP / BP: the order requested for v0.9.2, which does
  not follow the board's +/− markings), and both seat (MEGO Dual: VCC+ / GND on BP / BN, GND /
  VCC− on TP / TN). An upright MEGO does not fit a board. This is an editor
  calibration, not checked against the real products. Corrections only need the terminal positions
  in `scripts/eim-instruments.mts`.
- EIM anchors and artwork (v0.9.2): anchors are on the 10-unit grid unless a second connector of a
  product has a different pitch; those keep their exact positions, as the board header columns do:
  the R2R DAC output header (GND / GND / AOUT, up to 3.6 units off the grid) and the encoder's
  3V3 / GND pair. Other anchors are within 0.5 units of the artwork contact (Speaker ≤ 0.31,
  Zoolark ≤ 0.25); the dot is drawn on the anchor. VEGO's three sockets cannot all be on the grid at
  one scale: the anchors keep their earlier positions and the COM socket is redrawn on its anchor,
  2.9 units above its spot in the artwork.
- Projects embed the official definitions they use, so a project saved before v0.9.2 keeps the old
  MEGO / VEGO / Zoolark artwork and anchors (wires stay attached). To use the new artwork, place the
  product again and re-wire it.
- Jumper connectors have one fixed design each; the dialog styles a whole drawn path (segments
  joined end to end), not single segments.
- Flexible jumpers (v0.9.3) connect only at their two ends: a wire ending on the middle of a curve
  does not split it, and they never merge with other wires. Bend points are kept when one end
  moves, so a long move can leave an awkward curve until the points are dragged.
- Images (v0.9.3): no image editing besides crop and opacity; SVG text uses the viewer's fonts;
  very large pictures make project files (and autosave) large, and autosave reports when browser
  storage is full (Save still works).
- Development boards / displays (v0.9.3): Board View contacts are at the artwork's exact header
  positions, so the Uno's offset header, the second header row of each board and the XIAO's lower
  row are off the 10-unit grid (a wire ending on such a contact ends with a short stub to the
  grid). No insertion footprint: the header rows are not a whole number of 2.54 mm pitches apart
  in the artwork, so they attach but never seat. Which header lies on which board edge follows the
  supplied artwork; the sources give the order along each header, not the edge.
- Performance (measured for v0.9.3 on the production build, headless Edge): every change
  re-renders the whole scene markup, so editing speed depends on how much artwork is on the page.
  With 24 development boards and 300 jumpers, continuous edits run at about 19 frames per second
  (2 boards: about 32); curved / angled jumpers and images add no measurable cost (PNG images are
  drawn from cached object URLs in the editor). Panning and zooming only move the view and kept
  up with the display refresh in the same test. Loading such a drawing takes about 0.1–0.2 s.

- LTspice import: only the symbols listed in the README are mapped; others are placeholders with
  their pins reported as unresolved. The EIM Op-Amp has no supply pins, so V+ / V− connections of
  `opamp2` / `UniversalOpamp2` stay open (reported). The drawing is scaled by 1.25 and short lead
  wires join the smaller EIM symbols to the LTspice pin positions. Layout compaction is mild by
  design: it never re-routes or reorders, so gaps beside a crowded area in the same row or column
  stay, and the result depends slightly on font metrics (browser text widths vs. tests); text positions are approximate
  and reference / value labels use EIM default positions. `ARC`, `BUSTAP` and `DATAFLAG` are
  skipped (reported); IOPIN directions and the `ind2` phase dot are not drawn; diagonal wires are
  kept as they are.

- `G` keeps routing orthogonal by sliding one adjacent corner / T-joint or adding an elbow. It does
  not re-route complex paths.
- Editing an IC re-centres pins on each edge, so a kept pin may land where a deleted pin used to be;
  a wire left on the deleted pin would then touch the new pin.
- Reference image edits (move, scale, opacity) are not part of undo history.
- Resizing scales stroke widths with the part, and non-integer sizes can put pins off the 10-unit
  grid (wires still attach). The size is set in the Properties dialog; there are no canvas handles.
- The product label is not auto-stacked with the reference/value labels; drag it if they overlap.
- If the Standard / EIM Library cannot load (e.g. offline) when a project containing official
  symbols is opened, those symbols are copied into My Library like any other project symbol.
- A project keeps the copy of a Standard Library symbol it embedded; later library updates apply to
  newly placed parts only.
- Imported SVG symbols keep their own colours; themes apply to built-in and generated symbols.
- PNG export uses system fonts (Arial/Helvetica, Segoe UI for the Modern theme).
- Shapes: resize handles appear for one selected shape at a time; rotation is about the shape's
  centre (R: 90°, any angle in the editor), with no rotation handle. Text inside a text box does not
  wrap automatically; use line breaks. Grid snap applies while drawing and resizing.
- EIM instruments are illustrations: values are typed in, never calculated. The Zoolark screens are
  the supplied bitmaps (sharp at normal zoom, soft when greatly enlarged); the Oscilloscope screen
  is static. VEGO's terminals sit on the front of the meter, so a wire arriving from above runs
  under the artwork; route wires to them from below. Display text uses system fonts.
- Board Views use a header pitch of exactly 10 units, so every pin's y is on the grid, but the two
  pin columns are where the holes are (STEPico x = ±30.96, STEPFPGA ±29.34): the row spacing is not
  a whole number of pitches and the artwork is not distorted. Wires still attach (pin snapping is
  always on); after a 90° rotation the pins' x is on the grid and y is not. Board artwork is traced
  vector art and the MEGO Dual artwork a bitmap (soft when greatly enlarged).
- Board View pin labels sit on the pins' rows, so a wire leaving a pin sideways runs through that
  pin's label; hide the labels or route the wire away when that matters. Official boards have no
  "Edit pins…" (their pinout is fixed); build a custom module with the IC Builder instead.
- MEGO Dual's display shows magnitudes up to 99.9 V (one decimal): a display limit, not a hardware
  limit. The supplied artwork's title reads "MEGO_DUEL_Module" and is kept as supplied.
- No Connect markers have a fixed size and colour (they do not scale with a resized part). `X` on
  a pin places a marker only when nothing is selected and the pointer is within 8 screen pixels of
  the pin; otherwise `X` mirrors as before.
- Region export: a new region must be started outside the current one (a drag inside moves it);
  Esc in region mode leaves without reopening the dialog; the region is kept for the session only.
  Clipping uses an SVG clip path, so objects partly inside keep their full geometry in the SVG file
  (hidden outside the region); embedded bitmap artwork (Zoolark screens, MEGO Dual) stays bitmap.
