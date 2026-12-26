# Changelog

All notable changes to EIM Schematic Lite are documented here.
The project follows [Semantic Versioning](https://semver.org/).

## [2.2.1] - 2026-12-25 — EEDraw V2.2.1: Digital breadboard layouts and grouped simulation controls

### Changed
- **Digital Circuits & Logic breadboards redrawn** to the golden breadboard layout standard (all ten
  examples): parts placed before routing, straight horizontal / vertical jumpers in separate lanes,
  short straight drops to the rails, no stacked or end-to-end jumpers, no ambiguous crossings, no
  wire over a part body, LED, resistor bands or connector end, and one consistent high-contrast
  colour per signal. LEDs lie in fixed stations next to their resistors with the cathode straight
  into the ground rail. The seven-segment counters reach the display's far segments through the
  free strip above row J. Connections, values, readings and the schematic drawings are unchanged;
  every build is still equivalent to its schematic.
- **Simulation panel: controls grouped by circuit.** When a project holds both a schematic and a
  breadboard build (as the Example Library opens them), the panel shows two collapsible groups,
  Schematic and Breadboard, each with its own power supplies, instruments, push buttons, switches
  and potentiometers. Each part's group comes from the circuit it is connected to, not from its name,
  and the "· schematic" / "· breadboard" suffixes are gone. The two circuits stay independent: a
  control acts only on its own part, and push buttons remain momentary. Single-view projects keep
  the simple list. Part names have a fixed width with a tooltip, and rows wrap instead of
  overlapping at every Interface Scale.

## [2.2.0] - 2026-12-25 — EEDraw V2.2.0: Digital Electronics Library

### Added
- **Digital ICs** (new Standard Library category): CD4017B decade counter, CD4026B counter with
  seven-segment decoder, CD4013B dual D flip-flop, CD4093B quad Schmitt NAND and SN74HC595 8-bit
  shift register with output latches. Each comes as a schematic symbol, a functional block and a
  DIP breadboard package (Breadboard Library); Properties → Representation switches between them
  and keeps the wires. Pin assignments, truth tables and electrical values come only from the TI
  datasheets (SCHS027C, CD4026B, SCHS023E, CD4093B, SCLS041J). A Generic DIP-14 / DIP-16 with one
  of these part numbers as its value gets the same model.
- **Seven-segment display** (common cathode, SC56-11EWA): schematic symbol and breadboard part, the
  lit segments glow during simulation.
- **Digital simulation**: clocked counters, edge-triggered flip-flops with asynchronous set /
  reset, clock inhibit, shift and storage registers, seven-segment decoding, Schmitt hysteresis
  (CD4093B thresholds that depend on the supply voltage) and output drive that depends on the
  supply voltage and the logic family (CD4000B and 74HC are modelled separately). Works in DC
  (each button press or switch change advances the logic) and in Transient, together with NE555,
  MEGO, MEGO Dual, VEGO and Zoolark. Warnings: floating inputs (error), supply outside the
  operating range or above the absolute maximum, reversed supply, inputs beyond the rails,
  overloaded outputs.
- **Examples → Digital Circuits & Logic**: ten examples with a schematic and a breadboard build:
  Three LED Sequencer, Ten LED Chaser, Traffic Light Controller, Push Button Digital Counter,
  Automatic Digital Counter, Push Button Toggle, Clock Frequency Divider, Schmitt Trigger
  Oscillator, 8-bit LED Shift Register and LED Memory Register. Each has an explanation with the
  worked-out values, a guided experiment with the EIM instruments, and its model limitations.

### Changed
- Transient runs that start from zero leave capacitors open when they are joined only through
  voltage sources (a decoupling capacitor straight across a supply), so they no longer cause a
  spurious first step.
- The NE555 power-on check now compares the trigger with its threshold within a small tolerance, so
  a 555 whose trigger starts exactly at the threshold starts reliably.

### Limitations (documented in the examples)
- Logic is zero-delay: propagation delays, rise and fall times are not modelled. Push buttons do
  not bounce. Counters, flip-flops and registers start at 0 at power-on. Inputs draw no current.

## [2.1.11] - 2026-12-24 — EEDraw V2.1.11: Connector-to-wire alignment

### Fixed
- Some jumper wires seemed to come out of the side of a Female Dupont, Male Dupont or alligator
  clip connector instead of its back. The visible wire now leaves the exact rear centre of the
  connector along the connector's axis, and a curved wire continues from there without a kink,
  offset or gap. A wire whose first leg turns before the end of the connector now runs straight
  out of its back first and then bends. Same result in either drawing direction, with rotated or
  mirrored instruments and at every zoom level.
- Drawing only: contacts (connection points), automatic connector choice, wiring, simulation,
  project files and the connector artwork are unchanged. Wires that already left their connectors
  straight are drawn exactly as before.

### Regression baseline (owner-approved exception)
- The V1 byte-identical export guard gets a limited, approved exception: 18 hashes (examples
  B-ne555-blinker and C-mixed-instruments, review v0.9.3 A-flexible-breadboard-wiring,
  C-xiao-and-displays and D-third-party-boards, review v0.9.4 A-stretched-leads; each in the three
  themes). The only differences in their SVG exports: the path data of jumper wires that turned or
  curved inside a connector; in A-flexible-breadboard-wiring also the rotation of two automatic
  connectors (now along the wire) and the export height (475 → 476 units, curve bounds). Contact
  positions and everything else are byte-identical; every other file is unchanged.
- The untouched v1.0.0 baseline is kept in `src/regression/v1-golden-v1.0.0.json`; a test requires
  every hash to match it except exactly the listed exceptions.

## [2.1.10] - 2026-12-24 — EEDraw V2.1.10: Automatic jumper connectors

### Added
- New wire style menu → Connectors: **Auto** (default) or None. With Auto, a jumper wire you draw
  gets its connector ends from what each end touches, in either drawing direction: a VEGO or
  Zoolark end gets a female Dupont; a breadboard end gets an alligator clip when the other end is on
  VEGO, and a male Dupont when it is on Zoolark or another breadboard hole. Other ends (MEGO, MEGO
  Dual, modules, open ends) get none. The connectors follow when an end is reconnected; a connector
  you choose yourself (E) is kept. Instruments are recognised by their type, so rotation, mode,
  name or reference make no difference. The connector artwork is the one the examples use.
- Connector ends stay graphics only: wiring, colours, routing, simulation, Compare, Playback,
  exports and existing projects / examples are unchanged.

## [2.1.9] - 2026-12-24 — EEDraw V2.1.9: Grid dropdown fix

### Fixed
- Clicking "Grid 10" in the status bar showed no options. The status bar clips its content to one
  line, so the grid panel opening above it was cut off (and drawn under the library). The panel now
  opens upward above the button in its own layer, stays inside the window (it scrolls when the
  window is short) and follows the Interface Scale, browser zoom and window size. Its options, Snap
  and the design are unchanged.

## [2.1.8] - 2026-12-23 — EEDraw V2.1.8: Logo links to the EIM website

The EEDraw logo in the toolbar (the mark, "EEDraw" and "by EIM Technology") now opens
https://eimtechnology.com/ in a new tab; the editor stays open. The Beta badge still opens the
About dialog. Nothing else changes.

## [2.1.7] - 2026-12-23 — EEDraw V2.1.7: Search metadata and sitemap

Technical SEO for the official address https://eimtechnology.com/eedraw/. The application itself
is unchanged (same code bundle): editing, simulation, the Lesson Recorder, Share, Embed, Examples,
My Library, projects and browser storage are untouched.

### Added
- Page title "EEDraw – Free Online Circuit Simulator & Schematic Editor | EIM Technology" and a new
  meta description.
- Canonical URL https://eimtechnology.com/eedraw/ on every copy of the page (GitHub Pages, embeds
  and links with query strings included), Open Graph and Twitter card metadata with a 1200 × 630
  screenshot of the editor (`og-image.png`).
- SoftwareApplication structured data (JSON-LD): name, description, category, browser
  requirements, free offer, features and publisher EIM Technology. No ratings or reviews.
- A readable product description for browsers and crawlers without JavaScript.
- XML sitemap https://eimtechnology.com/eedraw/sitemap.xml listing the official address (the old
  /schematiclite/ address stays a permanent redirect and is never listed).

## [2.1.6] - 2026-12-22 — EEDraw V2.1.6: Official URL migration

The EIM website address of EEDraw is now **https://eimtechnology.com/eedraw/** (formerly
https://eimtechnology.com/schematiclite/). This release changes only the address.

### Changed
- The EIM website build is served under `/eedraw/` (base path, asset paths, Worker headers).
  Share links and embed snippets made there point to `/eedraw/`.
- Every old address `/schematiclite` / `/schematiclite/…` answers with a permanent redirect (301)
  to the same subpath under `/eedraw/`. The query string is kept, and browsers keep the
  `#fragment`, so existing share links and iframe embeds keep working.
- Autosave, preferences, Interface Scale and My Library stay available: browser storage belongs to
  the site (eimtechnology.com), not to the path, and the storage keys are unchanged.

No change to the editor, the simulator, the libraries, Examples, Experiments, the Lesson Recorder,
the file format or exports. GitHub Pages (https://terback.github.io/EIM-Schematic-Lite/) is
unchanged.

## [2.1.5] - 2026-12-22 — EEDraw V2.1.5: Physical Zener diode

### Added
- **Zener Diode (physical)** in the Breadboard Library (Semiconductors): a glass DO-35 Zener with
  stretchable leads, 10.16 mm (four holes) between leads. The black band marks the cathode (pin 2);
  pin 1 is the anode. Set the Zener voltage as its value (e.g. 5V1, 3.3V, 12V; 1–200 V). It uses
  the same simulation model as the schematic Zener symbol, so a breadboard shunt regulator gives
  the schematic's readings. Compare reports a Zener seated the wrong way round. An unreadable
  value is an error, never a default voltage. Component lists show the package as DO-35.

No change to existing parts, examples, the file format, share / embed links or Design Mode exports.

## [2.1.4] - 2026-12-22 — EEDraw V2.1.4: Example schematic labels

Labels in seven Example Library schematics no longer touch wires, parts or other text. Only
label positions (and the label's own short stub wire) moved: circuits, component values,
simulation settings and every documented reading are unchanged. No change to the editor, the
simulator, the file format, share / embed links, the Lesson Recorder or Design Mode exports.

### Changed
- **NE555 Astable** and **NE555 Monostable:** the NE555 value label sits beside the pin-1 wire
  instead of under it.
- **NE555 Astable:** C2's labels moved to the right of the capacitor, and the OUT label's stub is
  shorter, so the label clears the DIS wire.
- **LM358 Inverting** and **Non-Inverting Amplifier:** RF's name and value sit above the resistor,
  clear of the supply label.
- **LM358 Inverting Amplifier, Voltage Comparator** and **Voltage Follower:** the VREF / OUTA label
  moved clear of the VEGO artwork.
- **Active Low-Pass Filter:** the +12V label moved clear of the MEGO Dual artwork.

## [2.1.3] - 2026-12-21 — EEDraw V2.1.3: Example layout quality

All 29 public examples are laid out cleanly. The 13 older breadboard builds were rebuilt, and
probe tags were re-placed throughout. Circuits, component values, simulation settings and every
documented reading are unchanged; each build was checked against its schematic for equivalence
and identical simulated values. No change to the editor, the simulator, the file format, share /
embed links, the Lesson Recorder or Design Mode exports.

### Changed
- **Rebuilt breadboard layouts** for LED with Switch, Loaded Potentiometer, RC Charging, RC
  Low-Pass Filter, BJT LED Switch, NE555 Astable, RC Charge and Discharge, Battery and LED,
  Potentiometer LED Dimmer, and the four LM358 examples (Voltage Follower, Inverting and
  Non-Inverting Amplifier, Voltage Comparator):
  - no overlapping parts or instruments;
  - no wires across parts, and no crossing or stacked jumpers;
  - MEGO seated on the rails;
  - one Zoolark GND lead;
  - VEGO stands above the board with its leads straight down, instead of across its own display;
  - each LM358 amplifier is wired around the chip, not across it.
- **Probe tags** in all of these examples, and in nine others, are placed clear of parts,
  labels, other tags, wires and jumpers.
- Loaded Potentiometer schematic: VEGO stands above the wiper line. Its wire no longer crosses the
  meter's display.
- Breadboard guide steps for the four LM358 examples describe the new layouts.
- The two readings that differ in the fourth digit between views stay documented per view:
  - BJT LED Switch Vce: 54.04 mV in the schematic, 54.05 mV on the breadboard;
  - LM358 Comparator Vout A minimum: 5.044 mV in the schematic, 5.045 mV on the breadboard.

## [2.1.2] - 2026-12-21 — EEDraw V2.1.2: Complete Example Library

Every feasible example now has a schematic, a breadboard build with EIM instruments and a full
explanation. Fourteen builds were made or rebuilt with the EEDraw circuit tooling and checked
against theory, view against view and in the editor. No change to the editor, the simulator, the
file format, share / embed links, the Lesson Recorder or Design Mode exports.

### Added
- **Breadboard builds for eleven examples that were schematic-only:** Kirchhoff's Laws, RC
  High-Pass Filter, RL Circuit, RLC Step Response, Common-Emitter Amplifier, MOSFET Switch,
  Voltage Follower, Active Low-Pass Filter, NE555 Monostable, MEGO and VEGO: Ohm's Law, and
  Measuring Resistance with VEGO. Series and Parallel Resistors was redrawn to match.
- The rebuilt examples use EIM instruments in both views (MEGO, MEGO Dual ±12 V seated on the
  rails, VEGO, Zoolark) instead of ideal sources, with the EIM lead conventions (one Zoolark GND
  lead; VEGO red / black leads with clips; None–None internal jumpers).
- **Every explanation** now ends with three new sections: *Experiment* (numbered steps),
  *Measuring with EIM instruments* and *Model limitations*. The rebuilt examples have new
  explanations whose worked calculations match the simulated readings.

### Changed
- The TL072 Inverting and Non-Inverting Amplifier builds were re-laid out: no Zoolark leads cross
  or lie on each other, and probe tags no longer overlap.
- Half-Wave Rectifier stays schematic-only. Its note now explains why: Zoolark gives at most
  ±4 V and EEDraw has no transformer or mains source.

### Fixed
- Compare: a finding that named the same pin twice drew two focus rings for it (a React key
  warning in development builds).
- A test compared transient samples by index on two step grids that differ only by rounding. It
  now uses the nearest sample and checks the grids agree to within 1 ns.

## [2.1.1] - 2026-12-20 — EEDraw V2.1.1: Educational Illustration Library Expansion

Forty new illustration icons for lessons, worksheets and experiment instructions, in the existing
Graphics & Icons picker. Visual only: no change to simulation, models, Compare, the file format,
share / embed format, the Lesson Recorder or existing icons.

### Added
- **Hand Gestures:** Press, Point Down, Point, Pinch, Grab, Touch, Clap, Wave.
- **Operation & Motion:** Power On / Off, Start, Pause, Rotate Clockwise, Rotate
  Counterclockwise, Slide, Adjust, Repeat.
- **Assembly & Tools:** Insert Component, Remove Component (breadboard), Connect Wire,
  Disconnect Wire (Dupont connectors), Screwdriver, Wire Cutter, Alligator Clip, Test Probe.
- **Physical Stimuli:** Flashlight, Sound Waves, Microphone, Water Drop, Airflow, Heat Source,
  Vibration, Signal Waves.
- **Human & Biomedical:** Standing Person, Walking Person, Running Person, Ear, Speaking Person,
  Heart, Muscle / Arm, Brain.
- The new categories follow Instruction Icons and Science & Technology in the picker; every icon
  is searchable by name and keywords (e.g. "breadboard", "multimeter", "PIR", "EMG").

### Notes
- The icons behave like the existing ones: outline and fill colour, opacity, size, rotation,
  layer order, copy / paste, undo / redo, save / reopen, PNG / SVG / region / results export,
  share links and embeds. They are never electrical (no connection points, nets, simulation
  effect or Compare entries).
- Mirroring an icon (X / Y) moves and re-angles it but does not flip its artwork, as for all
  existing graphics.
- 24 icons are original artwork; 16 use path geometry from Tabler Icons (MIT), credited in
  THIRD_PARTY_ASSETS.md. All artwork is stored in the app; nothing is loaded from the internet.

## [2.1.0] - 2026-12-20 — EEDraw V2.1.0 Public Beta: Lesson Recorder — Built-in Screen and Audio Recording

Record a lesson in EEDraw itself: the whole EEDraw tab with your narration, saved as a video on
your computer. No extension, no desktop software, no upload. No change to simulation, models,
file format, share / embed format or exports.

### Added
- **Record** button next to Share: records the EEDraw tab (toolbar, library, canvas,
  Explanation, simulation and waveform panels, dialogs) — never other tabs, windows, the
  desktop, the address bar or the taskbar. If another tab, a window or the screen is chosen in
  the browser's dialog, the recording is refused and the dialog explains how to choose this tab.
- **Settings:** resolution 720p, 1080p (default), 1440p or Original (aspect ratio kept, never
  enlarged); 30 FPS (default) or 60 FPS; countdown Off, 3 s (default) or 5 s; microphone on /
  off with device choice, level meter and volume; the tab's own sound; the expected video size,
  format and free space are shown before starting. Remembered in this browser only.
- **Recording controls** in the toolbar: red indicator, elapsed time, Pause / Resume, microphone
  mute, Stop. Editing stays fully available while recording: draw, simulate, use Playback,
  Examples and Experiments, zoom and resize panels.
- **Completion dialog:** preview, duration, actual resolution, frame rate, format, file size and
  audio; Download, Discard, Close. File name `EEDraw-Lesson-YYYY-MM-DD-HHMMSS-<project>.mp4`.
- **MP4 (H.264 + AAC)** in current Chrome and Edge, detected at run time; WebM only where MP4
  recording is not available (never renamed to .mp4). The MP4 header carries the real duration,
  so common players show the length and can seek.
- **Long lessons:** the video is written to the browser's private storage while recording
  (memory stays flat; real recordings of 5, 15, 30 and 60 minutes). If the page is reloaded or closed while recording,
  the part saved so far is offered at the next start.

### Notes
- Recording needs Chrome or Edge on a desktop computer (tab capture). Firefox and Safari can
  only share windows or screens, which EEDraw refuses.
- Not available in embedded EEDraw (any embed mode) or when EEDraw runs inside another page.
- Everything stays on the computer: no upload, account or cloud service.
- Tested with real recordings in Edge 159 and Chrome 159 on Windows (Edge: 1, 5, 15, 30 and 60
  minutes, the 60-minute run made before the final audio-routing change; microphone narration, pause / resume, mute, window resizing, Interface Scale 150 / 200 %,
  reload recovery, the four acceptance lessons). Chrome on macOS, Firefox and Safari were not
  tested.
- Sync: with tab sound the audio is about 0.1 s behind the picture (measured 26–127 ms); the
  microphone alone at 100 % is recorded directly and was not measured.
- Details and measured results: `docs/v2/LESSON_RECORDER.md`.

## [2.0.1] - 2026-12-20 — EEDraw V2.0.1 Public Beta: Workspace & Usability Update

Interface readability and workspace customisation. No change to simulation, models, file format,
share / embed format, exports or the drawing.

### Added
- **Interface Scale** (More menu): 80 % Compact, 90 %, 100 % Default, 110 %, 125 % Large, 150 %,
  175 %, 200 % Presentation, and Reset to Default. It sizes the whole interface (toolbar and
  branding, library, menus, dialogs, Explanation, simulation and waveform panels, probe tags,
  instrument controls, status bar) and never the drawing: Canvas Zoom, coordinates, snapping,
  exports and share links are unchanged. Remembered in this browser only.
- **Resizable panels:** Explanation (drag its left edge), Simulation Results (left edge) and
  Waveforms (top edge; the chart grows with it), as well as the Component Library. Sizes are
  remembered in this browser; double-click a divider for its default size; More → **Reset
  Workspace Layout** restores all of them. Never stored in projects or links.

### Changed
- **Larger default interface on desktop screens:** the interface is drawn about 7.5 % larger
  when the window is at least 1440 CSS px wide and 15 % larger from 1800 CSS px (for example a
  2560 × 1440 monitor at Windows 125 %, a 1920 × 1080 or a 4K monitor). The size follows the
  CSS viewport, which already includes the operating system's display scaling and the browser
  zoom, so nothing is scaled twice; laptops below 1440 CSS px keep the V2.0 size. Toolbar 48 CSS px
  units (55 px on large screens), dialog titles 15 units.
- **Examples** (880 units wide) and **Experiments** (780) dialogs are wider; every dialog stays
  inside the window at any Interface Scale, scrolls inside, and keeps its close button visible.
- Display formulas in the Explanation keep their size and scroll sideways when wider than the
  panel (they were shrunk before).
- When the canvas area is narrow, the waveform viewer spans the full width and the simulation
  panel sits above it; the view fits into the free area when a simulation starts.
- When the toolbar does not fit (large Interface Scale on a smaller window) it wraps onto a
  second row instead of cutting off controls.
- Waveform readout table: no wrapped cells (scrolls sideways); the chart keeps at least 120 units.

### Notes
- Native tooltips (`title`) are drawn by the browser and do not follow the Interface Scale.
- Embeds use the automatic size only and still never read or write browser storage.

## [2.0.0] - 2026-12-19 — EEDraw V2.0 Public Beta

**EEDraw by EIM Technology** — *Draw. Build. Simulate. Learn.* The public beta of V2 (the app is
labelled Beta; the tag is `v2.0.0` because the website workflow deploys only `vX.Y.Z` tags).

### Release
- New product name **EEDraw**, with the attribution **by EIM Technology** under it in the toolbar
  (EIM logo and the Beta badge kept), page title "EEDraw – Circuit Design & Simulation | EIM
  Technology", tagline "Draw. Build. Simulate. Learn." in Help / About, the embed bar and the
  Share dialog. Exports stay clean (no watermark). File format id, saved `app` field, storage keys,
  component ids and the website addresses are unchanged, so V1 projects, autosave, preferences
  and My Library carry over.
- Toolbar fits 1000–1280 px windows: below 1280 px Share / Export / Run show their icons only
  (titles and labels for assistive technology kept); tool buttons are 34 px wide from 1000 to
  1180 px (38 px from 1180 px).
- Everything below (V2 milestones 1–7, examples, Share / Embed, IC library, Playback, MEGO Dual,
  physical inductors) is part of this release.

### V2 development history

### V2: MEGO Dual, physical inductors, Zoolark common ground (local, not deployed)
- **MEGO Dual mounts directly on the breadboard power rails,** like MEGO (seating, snapping and
  rail connections automatic). The TL072 breadboard examples now seat it at the right end of the
  board (+12 V on TN, COM on TP / BN, −12 V on BP) instead of four external power wires; readings
  unchanged. External wiring remains fully supported with identical results.
- **MEGO Dual simulation:** +VCC 0 … +12 V and −VCC −12 … 0 V (EIM documentation) around one
  common COM (both GND terminals), each output with its own On / Off; voltages set in the
  simulation panel (undoable), readings per output, DC and transient, playback, compare, results
  export. Ideal outputs: no current limit is documented, so none is simulated (info note). Found
  by "dual / bipolar / split supply" and similar searches.
- **Axial and radial inductors** in the Breadboard Library (µH / mH / H, stretchable leads), using
  the schematic inductor's model; RL / RLC circuits on a breadboard match the schematic.
- **TL072 examples on ±12 V** (inverting −4.7, non-inverting 5.7) now have a breadboard build with
  MEGO Dual, the TL072 DIP-8 and Zoolark.
- **Zoolark ground:** generated examples and experiments use one black GND lead per Zoolark (its
  GND pins are common inside); redundant ground wires removed, results unchanged. Projects with
  several GND wires keep working.

### V2: IC library, Simulation Playback, polish (local, not deployed)
- **IC library:** LM358, MCP6002, TL072, LM311 and NE555 each as schematic symbol, functional block
  and DIP-8 package from one device definition (Properties → Representation keeps wires). New
  models: MCP6002 (rail-to-rail), TL072 (TL07xC), LM311 open-collector comparator with separate
  emitter, pull-up warning and balance / strobe not simulated. Dedicated NE555 DIP-8.
- **Simulation Playback:** replay a finished transient run in the Waveforms panel (Play, Pause,
  Stop, Restart, Loop, 0.1–2×, timeline) with LEDs, instruments, Zoolark screen and the waveform
  playhead in step; editing is locked while it plays and restored on Stop or at the end.
- **Fixes:** the run auto-fit never interrupts a drag or a user action; Compare explains a missing
  view and offers canvas / file / practice experiment instead of listing every part as unmatched;
  instrument rows with the same reference in both views are labelled; probe tags no longer cover
  each other; the NE555 state badge no longer covers its pin names.

### V2: LM358 dual op-amp (local, not deployed)
- **LM358** in the Standard Library (one symbol per amplifier; Properties → Amplifier A / B,
  shared supply pins 8 / 4) and in the Breadboard Library as a DIP-8 that seats like every DIP-8
  (a Generic DIP-8 valued LM358 is the same part). TI datasheet pinout.
- Simulation (DC and transient) of both amplifiers at once on single or dual supplies, with probes
  and MEGO / VEGO / Zoolark: output swing up to VCC − 1.5 V (not rail-to-rail), input common-mode
  range 0 … VCC − 1.5 V (limited, with a warning outside), supply 3–32 V, current limits,
  quiescent current also for an unused amplifier. Offset, bias currents, noise and phase reversal
  are not modelled.
- Compare schematic ↔ breadboard: units A / B are matched to the amplifiers of one package by
  their connections; swapped inputs, missing supply connections (reported once) and wrong
  connections are found; simulation comparison works for LM358 builds.
- Four new examples with schematic, breadboard build, explanation and guide: LM358 Voltage
  Follower, Inverting Amplifier, Non-Inverting Amplifier and Voltage Comparator.

### V2: Examples, explanations, Share and Embed (local release candidate, not deployed)
- **Examples…** (More menu, next to Experiments, which are unchanged): 25 practice examples, 8 of
  them flagship (Voltage Divider, Potentiometer LED Dimmer, RC Charging and Discharging, RC
  Low-Pass Filter, Half-Wave Rectifier, BJT LED Switch, Op-Amp Inverting Amplifier, NE555
  Astable). Compact list with search, category filter, DC / Transient badges and per-row
  **Schematic / Breadboard / Explanation** checkboxes (any non-empty combination). Opens an
  untitled, editable copy (schematic left, breadboard right, fitted); **Reset** restores it;
  unsaved work: Save and Open / Discard and Open / Cancel. Examples without a breadboard build say
  why (rectifier: input beyond Zoolark's ±4 V; op-amps: no DIP op-amp model; RL / RLC: no
  breadboard inductor; others: no build made yet). Every example is
  checked in all view combinations, for no connection between its two drawings, and for M7
  equivalence (`docs/v2/EXAMPLE_LIBRARY.md`).
- **Explanation panel** beside the canvas (never over it; collapsible): objective, principle,
  formulas (MathJax), substitution, theory vs simulation; **Quick guide** with the application's
  own icons, Previous / Next and the control highlighted, adapted to the opened views; **Try it
  yourself**. Explanations travel with projects (`doc.explanation`, text only, sanitised).
- **Share** (toolbar): a link that carries the project in the URL fragment (nothing uploaded, no
  account). Recipients get an editable copy (run, operate instruments, edit, Save a copy, Reset);
  their own autosaved work is never replaced. Size and decompression limits with readable
  messages; content sanitised like opened files; official library artwork is left out of the link
  and restored only when identical (`docs/v2/SHARE_EMBED.md`).
- **Embed** (Share → Embed): `?embed=1&mode=viewer|interactive|editor&show=…` iframe snippet with
  live preview, size, Copy HTML / Direct Link; compact bar with Run, Explanation, Reset, Full
  screen and Open in Circuit Studio; read-only modes enforced; no session restore or autosave.
  Frame permissions on a public site still need an edge rule for the embed route only (not done).
- **Battery Pack** (Breadboard Library → Power): 1 × AA 1.5 V, 2 × AA 3.0 V, 3 × AA 4.5 V,
  4 × AA 6.0 V and 9 V, original artwork, red / black flexible leads that seat in rail holes, an
  ideal DC source in simulation with the voltage of the chosen pack (no custom voltage).
  Properties: type, read-only voltage and "Need an adjustable voltage? Use EIM MEGO Portable
  Power Supply." with **Add MEGO**. The schematic battery symbol is unchanged.
- **Search aliases** for MEGO, VEGO, Zoolark and the battery pack (e.g. "power supply", "multimeter",
  "oscilloscope", "function generator"); schematic results are unchanged.
- **Automatic 0 V reference** is an info message naming the supply ("Using the negative (−)
  terminal of MEGO U1 as the 0 V reference."); genuine floating nets remain warnings.
- **Simulation start** fits the drawing above the waveform viewer and simulation panel when they
  would cover it.
- When the full application is shown inside another page's frame, a notice offers its own tab.
- Documentation: `docs/v2/EXAMPLE_LIBRARY.md`, `docs/v2/SHARE_EMBED.md`,
  `docs/v2/RELEASE_AND_ROLLBACK.md` (local start-up, single-website deployment, rollback to
  v1.0.0, V1 / V2 project compatibility).
- Tests: `src/sim/examples/library.test.ts`, `src/share/shareLink.test.ts`, `src/share/embed.test.ts`,
  `src/sim/battery.test.ts`, `src/sim/reference.test.ts`; browser checks `e2e/example-library.mjs`,
  `e2e/share-embed.mjs`.

### V2 release candidate
- **Name:** the interface is **EIM Circuit Studio** with a small **Beta** badge (opens Help, which
  shows the name, stage, tagline "Design. Simulate. Verify. Learn." and the build). Name and stage
  are build settings (`VITE_PRODUCT_NAME`, `VITE_PRODUCT_STAGE`; `src/brand.ts`, index.html through
  `vite.config.ts`). Saved files, the file-format id, export comments and storage keys keep the
  "Schematic Lite" names, so V1 projects and V1 exports are unchanged.
- **Browser storage namespace** (`src/persistence/storageKeys.ts`): every key goes through
  `storageKey`; the default stays `schematic-lite`, so V2 at V1's address finds the existing
  autosave, preferences and My Library. `VITE_STORAGE_NS` gives a build its own namespace.
- **Compare:** a switch set differently in the two views (SPST closed / open, SPDT throw, slide
  knob) is a non-blocking notice; the simulation comparison then says the readings differ because
  of the switch.
- **Fixes:** starting an experiment drops the previous file handle (Save could overwrite the
  project opened before) and fits the view (the circuit could open off screen); the Compare panel
  stays above the simulation panel while a simulation runs.
- Tests: `e2e/rc.mjs` (release-candidate checks for any base path / namespace).

### V2 Milestone 7: educational verification
- **Compare schematic ↔ breadboard** (More menu): checks that a breadboard build is wired as its
  schematic. It compares how parts are connected (net topology through each part's simulation
  terminals), never positions or routing, so any electrically equivalent layout passes.
- **Matching parts** does not rely on equal references: your own pairings first, then the same
  reference with a compatible kind, then kind and value; parts that are still interchangeable are
  told apart by how they are connected. When that cannot decide, the panel asks (a choice per
  part, **Forget my pairings** to undo); equivalent choices (two equal resistors in parallel) are
  only a note. Pairings are session data and never change the drawing.
- **Findings**, in plain words with the breadboard strips named ("column 14, rows A–E",
  "rail TN (top)") and a hint: missing connections, unconnected pins ("not connected to any other
  part"), unintended connections and shorted parts ("That shorts out C1"), parts in only one view,
  different values (2k = 2000 = 2 kΩ), instrument settings and kinds, and polarity: LEDs, diodes,
  electrolytic capacitors and transistors turned round are one "wrong way round" error. Resistors
  and other non-polar parts may sit either way; a reversed potentiometer is a note; a slide switch
  may stand for an SPST.
- **On the canvas** (overlay only): every compared part is outlined as matching (green), wrong
  (red) or only in one view (amber); clicking a finding selects its parts, frames them, rings the
  pins and holes involved, highlights the wires and the strip.
- **Compare simulations**: runs both circuits (DC or transient as the reference is set up, or
  chosen) and compares node voltages, branch currents and waveforms (min / max / average,
  frequency when periodic) within stated tolerances (1 mV / 1 µA + 0.5 %, frequency 1 %).
  Results are labelled same / different / not compared (a part has no model) / simulation failed,
  so an unsupported model or a failed run is never reported as a wiring mistake. Transient runs in
  a worker and can be cancelled; editing marks the result as out of date.
- **Regions**: the reference and the build can each be chosen from the selection ("Use
  selection") inside one drawing, without changing it; Automatic tells the views apart by
  geometry (parts on a breadboard, and breadboard parts, are the build).
- Both views can be in one drawing, or the drawing can be compared with a file (**Compare with a
  file…**). A part that appears once in each view is no longer a duplicate-reference warning.
- **Experiments…** (More menu): read-only practice templates for the voltage divider, LED with
  switch, potentiometer, RC charging, RC low-pass, BJT LED switch, NE555 astable and the new RC
  charge / discharge pair (examples/v2/36, Zoolark square wave on 1 kΩ / 1 µF). **Build it** opens
  an untitled copy of the schematic, **Finished build** a copy of the solution, and nine further
  builds (`examples/v2/verify/`) are equivalent layouts or deliberate mistakes to find (wrong
  column, reversed LED / capacitor / transistor, shorted capacitor, missing jumper, missing
  ground). All are labelled as not official EIM experiments: official experiments need EIM's own
  material.
- The comparison, its reference, regions, pairings and simulation results are session only:
  never in the document, history, autosave or exports. Opening another drawing drops them.
- Tests: `src/sim/verify/compare.test.ts` (66), `e2e/compare.mjs` (45 checks).

### V2: owner decisions after M6
- Library search: exact component names and model / product names outrank descriptive keyword
  matches; a description that states the whole phrase breaks keyword ties. "Zoolark" and
  "function generator" list Zoolark before the AD9833 module (sidebar and the A dialog).
- Zoolark amplitude is labelled **Vpk** (peak; Vpp = 2 × Vpk) in Properties, the simulation panel
  and error messages. It is a simulation convention, not verified against a physical Zoolark.
- Breadboard internal connections are defined per board model (`sim/netlist/boardTopology.ts`):
  both boards keep continuous rails (provisional assumption for the EIM breadboard); split rails
  can be added as data. A board model without a definition joins nothing and is reported
  (`board-topology-unknown`).
- NE555 projects affected by the old "Edit pins…" Apply can be recovered: a custom IC that is
  still exactly the built-in NE555 (name, pins, positions, drawing) is reported with a
  **Restore NE555 Timer** button (one undoable step, wires unchanged). Nothing is restored
  automatically, and a genuinely edited IC never gets a model.
- Tests: `src/sim/decisions.test.ts`, `src/sim/ne555.test.ts`, `src/library/library.test.ts`,
  `e2e/decisions.mjs` (fixture `e2e/v2-fixtures/ne555-old-edit-pins.schematic.json`).

### V2: Simulation Results Export (before M7)
- The Export dialog has a **Simulation results** section with six independent options: probe
  readings, instrument readings, component states, waveforms, measurement table and simulation
  summary; presets Clean Diagram, Annotated Circuit, Waveform Analysis and Full Lab Report; result
  panels below or beside the circuit.
- Clean Diagram is the default every time the dialog opens and gives exactly the V1 export
  (same bytes). Entire drawing and Selected region work as before (the region is still clipped
  exactly); PNG keeps 1–4× resolution, SVG stays vector; the preview is the exported file.
- Only actual results are used: probe tags show the values on the canvas, instruments show their
  simulated displays, the waveform panel is drawn from the run with the viewer's time window,
  scales, colours, legend and cursors, and the table repeats the viewer's measurements. Failed,
  incomplete (still running) or outdated results are labelled on the export; without a
  simulation the options are disabled. Nothing in the document, history or view changes.
- When instrument readings are not included, Zoolark's screen says "NO DATA" and VEGO shows dashes:
  an export with simulation results never shows illustrative instrument values.
- The waveform viewer has an **Export** menu: PNG or SVG of the plot as shown, and CSV with time
  and every visible voltage / current trace (exact simulated values, one row per time point).
- Tests: `src/sim/exportResults.test.ts` and `e2e/results-export.mjs` (DC, RC transient, NE555,
  MEGO + VEGO and breadboard / Zoolark experiments).

### V2: fixes from M5 / M6 testing
- NE555 "has no simulation model": the Standard Library NE555 always had its model. Properties →
  **Edit pins…** → Apply replaced it with an identical custom IC that has no model. Apply without a
  change now does nothing, and a really edited IC (a drawing only) gets a clear message pointing to
  the NE555 Timer (or a Generic DIP-8 with the value NE555).
- LED colour: when the drawn colour and a colour word in the value disagree, the drawn colour is
  simulated and a warning (`sim-led-colour`) names the difference.
- Zoolark never shows its illustrative waveform while simulating: without a valid result its
  oscilloscope screen says NO DATA and why.

### V2 Milestone 6: breadboard electrical simulation
- Breadboard circuits simulate with the same engine and models as schematics (design §25).
  - Each five-hole strip (A–E, F–J) and each power rail is one node: rails run the whole board,
    as in the Fritzing bus data of the boards our layout follows.
  - Boards connect to each other only through what is plugged in or wired between them.
  - Part pins, stretched lead tips, jumper ends and instrument contacts connect wherever they
    sit in a hole. A pin alone in an empty strip counts as unconnected.
- Breadboard parts use the schematic models: resistor, capacitors, LED (red by default), diode,
  tactile button (the legs across the channel are always joined), slide switch (click it while
  running; undoable) and the new Trimmer Potentiometer (`bb-potentiometer`).
- TO-92, TO-220 and DIP-8 parts take their pinout from the part number in the value
  (datasheets): 2N3904, 2N3906, BC547B, BC557B, 2N7000, IRF510, IRF530, IRFZ44N, and the 555
  timers. Other part numbers, other DIPs, the buzzer and the microphone are reported as
  unsupported, never guessed.
- MEGO in its official rail installation, VEGO and Zoolark (with jumper wires) work on the board as
  in schematics. Tiny solver residue no longer shows as a MEGO current (below 1 nA = 0).
- Example pairs `examples/v2/29`–`35` (schematic and breadboard versions of the divider, LED +
  switch, potentiometer + VEGO, RC charging, Zoolark RC low-pass, BJT switch and NE555 astable).
- The ideal waveform sources no longer carry the keyword "function generator" (they are not instruments):
  searching it lists Zoolark and the AD9833 module as in V1.
- Tests: `src/sim/breadboard.test.ts` (numerical equivalence within the documented tolerances,
  strips and rails, part mapping, editing) and `e2e/breadboard-sim.mjs`.

### V2 Milestone 5: Virtual Lab on the Go (EIM instruments)
- MEGO, VEGO and Zoolark are simulated as idealized functional models (design §24). Ranges and
  terminals come from the official documentation only: MEGO [PPS-1024] user documentation,
  Zoolark TG491 Technical Documentation Rev 1.0, and VEGO's printed jack labels.
- MEGO: ideal adjustable DC source, 3–24 V (out-of-range values are errors, never clamped), with
  the same output on both breadboard pin pairs. Its ON/OFF button works on the canvas (runtime
  only, not saved). The voltage can be changed live in the panel (− / +, typed value) as an
  undoable edit. Its display goes dark when it is off, and a warning appears above the rated 6 W.
- VEGO: V, mA, A and Ω, using the correct jacks: VΩ / mA for V, mA and Ω, 10A for A, COM common.
  - It shows the simulated reading on its own LCD, auto-ranged to four digits (Ω / kΩ / MΩ).
  - OL appears beyond 600 V, 500 mA, 10 A or 9999 MΩ.
  - Ammeters are ideal shorts; the ohmmeter uses a 0.2 V test source.
  - Educational warnings: mA across a supply (OL, fuse, short circuit), lead in the wrong jack,
    Ω on a powered circuit (no reading). °C has no reading.
  - Click its dial on the canvas, or use the panel, to change the measurement (undoable).
- Zoolark: function generator on WAV with triangle / square / sine.
  - Ranges: 0.1 Hz–1 MHz, amplitude and offset ±4 V; the amplitude is a signed peak, see
    design §24.
  - The waveform can be chosen in Properties too; the Function Generator screen highlights it.
  - Two 1 MΩ oscilloscope inputs (CH1, CH2 to their GND pins).
  - Fixed supplies: +5 V, −5 V (50 mA), +3.3 V (200 mA), with current-limit warnings.
  - Common ground; DC / PWM pins are reported as not simulated.
  - The generator keeps running in Oscilloscope mode. The instrument's screen then shows the
    simulated CH1 / CH2 waveforms, with automatic V/div and time/div, a CH1 rising-edge trigger,
    and Max / Min / Freq.
  - "Expand" in the panel opens the maximized waveform viewer with Z1 CH1 / Z1 CH2 rows (session
    only, never saved as probes).
  - Click its screen to switch pages.
- Fixes from M1–M3 testing:
  - SPST, SPDT and push-button artwork shows the simulated state (closed, contact 3, pressed).
    This is editor-only: Design Mode and exports draw the definitions unchanged.
  - Grounded passive networks without a source now read 0 V / 0 A (info) instead of nothing.
    Networks without GND are still not simulated, and floating diagnostics are unchanged.
  - Duration, Max step and Start can be set before a transient run with the new settings button
    next to the analysis selector.
- Example projects `examples/v2/25`–`28`: MEGO + VEGO Ohm's law, VEGO ohmmeter, Zoolark RC
  low-pass with both channels, and meter mistakes. Each is checked by a test.
- Tests: `src/sim/instruments.test.ts` (models, analytical values), `src/sim/instrumentsUi.test.ts`
  (displays, scope view, artwork, exports unchanged), and `e2e/instruments-sim.mjs` (65 browser
  checks).

### V2 Milestone 4: analog electronics
- Bipolar transistors (NPN / PNP): Gummel–Poon DC subset (Is, Bf, Br, Vaf, Ikf, Rb / Rc / Re) with
  the published SPICE parameters of 2N3904, 2N3906, 2N2222, BC547B and BC557B. No junction
  capacitances: the models are for switching and audio-frequency amplifiers.
- MOSFETs (N / P): square-law model with threshold, transconductance, channel-length modulation,
  series resistances and the body diode, from the manufacturers' VDMOS models (2N7002, BSS123,
  IRF510, IRF530, IRFZ44N, IRLML6344, BSS84, IRF7204, IRLML6402) or, for the 2N7000, from the
  onsemi datasheet typical values.
- Op-amps with explicit supply pins (new symbol "Op-Amp (with supply pins)", V+ and V− must be
  connected; the 3-pin op-amp is reported as unsupported with that hint): open-loop gain, one
  dominant pole from the gain-bandwidth product, slew rate, output swing limits from each rail,
  source / sink current limits, output resistance and quiescent supply current. LM358, TL072,
  LM741 (TI datasheets) and MCP6002 (Microchip datasheet, rail-to-rail); outside the supply range
  or at the current limit there is a warning.
- NE555 / LM555 / SA555 / NA555 functional timer: 5 k divider (CV pin usable), trigger and
  threshold comparators, SR latch with reset, output stage with the datasheet drops, discharge
  transistor. In a transient run every comparator switching time is located exactly (the step is
  retaken onto it); a DC analysis of an oscillating 555 says so (info) and shows one state. A
  transient run with a 555 starts discharged unless set otherwise.
- Device states on the canvas (cut-off / active / saturated, off / linear / saturation, output
  limits, output high / low) and rating warnings over the whole run: Vce, Ic, Vds, Id, op-amp
  supply range and current limit, 555 supply and output current.
- Example projects `examples/v2/16`–`24`: BJT switch, common-emitter amplifier, MOSFET switch
  (PWM), inverting and non-inverting amplifiers, voltage follower (loaded divider vs buffer),
  Sallen–Key low-pass, 555 astable LED blinker and 555 monostable timer; each checked by a test.
- Validation (`src/sim/analog.test.ts`): analytical results (gains, follower, saturation levels,
  current limit, slew rate, closed-loop bandwidth, 555 period and pulse width from the model
  equations) and an independent reference: LTspice 26.2.1 run locally by
  `scripts/ltspice-reference.mjs` on our own netlists with the same parameters. Only the resulting
  numbers are stored (`src/sim/fixtures/ltspice-reference.json`); no LTspice model or library
  file is copied. DC operating points agree within 0.01 %, the CE amplifier within 2 mV, the
  Sallen–Key filter within 0.5 %, the 555 period within 1.5 % and the pulse width within 1 %.
- M3 follow-ups: circuits joined to ground only through capacitors (series capacitors, capacitive
  dividers, a source behind a coupling capacitor) are solved by charge conservation instead of
  being called floating; a current source may charge a capacitor in a transient run; probe tags
  can be dragged out of the way (saved, undoable; double-click resets); the waveform viewer has a
  maximize / restore button.

### V2 Milestone 3: transient simulation and waveform viewer
- Analysis selector next to Run: DC or Transient. The choice, the duration, the maximum time step
  and the initial state (DC operating point, or everything discharged) are saved with the project
  and undoable; empty duration / step = automatic (5 periods of the slowest source, else 10 ms;
  step ≤ duration / 1000 and ≤ period / 200).
- Ideal waveform voltage sources (Standard Library → Power): sine (amplitude, offset, frequency,
  phase, delay), square and triangle (amplitude, offset, frequency, duty cycle, delay) and pulse
  (low / high level, frequency, duty cycle, delay, rise / fall time). Set in the Properties dialog
  (SI prefixes: 1k, 10m, 500u …); invalid settings are errors, never clamped; the value text follows
  the waveform. In DC analysis a waveform source uses its value at t = 0 (a note says so).
- Capacitors and inductors store energy: trapezoidal integration (backward Euler at t = 0 and
  after every waveform corner), automatic time step from the local truncation error, steps onto
  every corner exactly, Newton step reduction on difficult steps. A run that cannot finish says
  where it stopped and why, and keeps the waveforms up to there; more than 200 000 points is
  reported with a hint.
- Runs in a background worker with a progress bar; every edit reruns it (an older run is
  cancelled); edits that do not change the circuit (probes, labels, moving parts) keep the result.
- Waveform viewer (docked below the canvas, resizable, collapsible): every pinned probe as a
  trace (voltages left axis, currents right axis), 10 × 8 grid, Time/div, V/div, A/div (1-2-5 or
  automatic), wheel zoom, drag pan, Fit; cursors A and B (click / Shift+click, draggable, snapped
  to computed points) with Δt and 1/Δt; per trace: value at A and B, B − A, peak-peak, min, max,
  average, RMS and frequency (over A–B, else the visible time; only for signals that really
  repeat). Traces can be hidden (saved with the probe). The schematic's probe tags, hover readings
  and the results panel show the values at cursor A, else at the end of the run.
- Short circuits and LED ratings are checked over the whole run (with the time of the worst case).
- Example projects `examples/v2/09`–`15`: RC charging / discharging, RL, RC low-pass and
  high-pass, series RLC (underdamped and critically damped), the four waveform sources, and a
  half-wave rectifier with a smoothing capacitor; each checked by a test.
- Accuracy tests against analytical solutions: RC charge (within 2 mV of 5 V), RC discharge, RL
  current rise, RC low-pass and high-pass driven by a sine including the start-up transient
  (within 3 mV), series RLC under / critically / over-damped (within 3 mV of 1 V), a nearly lossless
  LC (no numerical damping), and a rectifier against the ripple formula.
- Design Mode is unchanged: the V1 golden test still requires byte-identical exports; waveforms,
  cursors and readings are never in the document, history, autosave or exports.

### V2 Milestone 2: DC schematic simulation
- Run DC (toolbar): a DC operating point of the schematic, recomputed live on every edit (values,
  wiring, switch positions, undo / redo) in a Web Worker. Stop clears every reading.
- Ideal educational models (fidelity 'ideal'): resistors, potentiometers (wiper position),
  SPST / SPDT switches, push buttons, capacitors (open at DC), inductors (short at DC), diodes
  1N4148 / 1N914 / 1N4001–1N4007 / 1N5819, Zener diodes by voltage (5V1, 3.3V …), LEDs by colour
  (red, orange, yellow, green, blue, white, purple; typical forward voltage at 20 mA), batteries,
  DC voltage and current sources. Values such as 4k7, 2R2, 1meg, 10kΩ, 0.5mA are understood; a
  value that cannot be read, an unknown part number or a part without a model is an error naming
  the part, never replaced by a default.
- Solver: Modified Nodal Analysis with Newton–Raphson, junction limiting, gmin and source
  stepping, and warm starts. If it cannot converge it says so and shows no numbers.
- Readings: hover a wire, pin or label for the net voltage, a part for its voltage and current.
  Pinned probes (Probe tool): voltage at a pin / wire, current through a part, with a name and a
  colour. Probe locations and display settings are saved with the project; values never are.
- Interaction while running: click a switch to toggle it (an undoable document setting), hold a
  push button with the mouse (runtime only), potentiometer sliders in the simulation panel. LEDs
  glow in proportion to their current.
- Messages: short circuits (a wire across a source, or > 10 A), loops of voltage sources, current
  sources without a path, floating nodes, missing GND (the − terminal of a source is used and
  reported), power symbols that name a net but supply nothing, LED over-current (> 30 mA) and
  reverse voltage (> 5 V), unsupported parts and solver failures. Circuits that share only GND are
  checked separately, so a mistake in one does not stop the others.
- Example projects in `examples/v2/` (divider, series / parallel, Kirchhoff, potentiometer,
  diodes, LEDs, switches, common mistakes), each checked by a test.
- Numerical tests: hand-calculated circuits, random resistor networks checked against KCL, KVL
  and power balance, diode / LED / Zener circuits against independent bisection solutions.
- Design Mode is unchanged: the V1 golden test still requires byte-identical exports.

### V2 Milestone 1: electrical connectivity
- Electrical netlist extraction (`src/sim/netlist`): one connectivity core with schematic rules
  that follow the editor's complete connection rules (wire ends, wires passing through an end,
  pins, pin-to-pin contact, junctions, labels by exact name, power symbols by value, GND).
  Stable terminal identities (component id + pin id) and deterministic net keys.
- Net highlighting: point at a wire, pin or net label and press ` (Esc clears). The status bar
  shows the net, its pin count and whether it is ground.
- Connections panel (More → Check connections): live, plain-language diagnostics with markers on
  the canvas: pins inside a wire without a connection, near misses, open wire ends, wires that
  reach no part, unconnected pins and parts, labels attached to nothing, names differing only in
  capital letters, nets with two names, pin-to-pin contacts, No Connect pins that are connected,
  duplicate references or pin ids, unavailable symbols. Clicking an item selects and shows it.
- Simulation engine and model interfaces (types only) for Milestone 2, with model fidelity
  'ideal' or 'eim-instrument'.
- V1 regression guard: exports of the example, review and LTspice fixture drawings must stay
  byte-identical to v1.0.0. Highlighting and diagnostics never change the document, history,
  autosave or exports.

## [1.0.0] - 2026-12-18

First official stable release (V1). The application is identical to 0.9.12: no functional change.

V1 is the complete schematic and breadboard drawing tool: KiCad-style keyboard editing, the
Standard, EIM and Breadboard libraries, My Library, annotations, images, equations, tables and
Component Lists, LTspice import, and PNG / SVG export. Simulation is planned for V2 and is not
part of this release.

### Release
- Version 1.0.0; recovery branch `stable/v1.0.0`. All earlier release tags and `stable/*`
  branches are kept.

## [0.9.12] - 2026-12-15

Module connection points at the physical contacts, and MAX30102.

### Fixed
- Board View connection points of modules with protruding header pins now sit at the outer tip
  of each metal pin instead of the base of the header: AD8232 and AD8221 (legs), AD9833
  (right-angle pins). Wires snap to the tips and a seated module puts its pin tips in the
  breadboard holes. Pin ids, names, BOM data and Block Diagrams are unchanged. HC-SR04, MPU6050,
  microSD, ESP-01S and the display modules use through-hole pads, already at the pad centres.
- Existing projects are unchanged: they keep their embedded definitions, mounts and wires. Placing
  one of these modules again uses the corrected definition (the old one is kept as `--earlier`).

### Standard Library → Sensors & Modules
- MAX30102 Pulse Oximeter and Heart Rate Sensor Module: Board View from the redrawn artwork and a
  Block Diagram. Eight through-hole pads, component side up: lower row GND, SCL, SDA, VIN
  (pins 1–4), upper row INT, IRD, RD, GND (pins 5–8); both GND pins have their own connection
  point. Two rows: attach it to a breadboard explicitly.

### Module Inbox workflow
- Rule: connection points are the physical contacts (pin tips, pad or socket centres). The unit
  tests and module QA check them against the artwork geometry; module QA also checks breadboard
  seating.

## [0.9.11] - 2026-12-15

Three new modules from the Module Inbox.

### Standard Library → Sensors & Modules
- HC-SR04 Ultrasonic Distance Sensor: Board View from the supplied artwork and a Block Diagram.
  Connection points as printed on the module: VCC, TRIG, ECHO, GND, 2.54 mm pitch; the header
  row seats on a breadboard.
- AD8232 ECG Heart Rate Monitor Module: Board View and Block Diagram. Header GND, 3.3V, OUTPUT,
  LO-, LO+, SDN (as printed on the module in the EIM Academy Electrocardiogram lab); seats on a
  breadboard. The electrode jack and pads are not connection points.
- AD8221 EMG Muscle Sensor Module: Board View and Block Diagram. Supply pins +VS, GND, -VS (±9 V)
  and output pins SIG, GND, per the EIM Academy Electromyography lab; the 3 + 2 header (one empty
  position between the groups) seats on a breadboard. -VS uses the blue negative-supply colour.

### Not included
- MAX30102 pulse oximeter module: the supplied artwork has eight unlabelled pads; only four
  signals (VIN, SDA, SCL, GND) are documented and they cannot be tied to specific pads. It
  stays in the Module Inbox until its pinout is verified.

## [0.9.10] - 2026-12-15

New modules and EIM logos.

### Standard Library → Sensors & Modules
- MPU6050 Accelerometer + Gyroscope Module (I2C): Board View from the supplied artwork and a Block
  Diagram. Eight connection points as printed on the module: VCC, GND, SCL, SDA, XDA, XCL, AD0,
  INT (GY-521 order), 2.54 mm pitch; the single header row seats on a breadboard.
- AD9833 DDS Signal Generator Module (SPI): Board View and Block Diagram. Connection points on the
  right-angle (gold) header, as printed: SFY (FSYNC), CLK (SCLK), DAT (SDATA), GND, VCC, plus the
  MCLK and VOUT SMA connectors. Attach-only on breadboards (right-angle header).
- Generated from the one pin map (`src/library/devboards/pinmaps.ts`) like the microSD and
  ESP-01S modules; the source SVGs are used unchanged.

### Graphics & Icons
- New EIM Logos tab: the EIM logo (vector, from logoOnly.svg; recolourable fill, EIM blue by
  default) and the EIM Technology logo (logo-blue-01.png as supplied, transparent). Both keep
  their aspect ratio and export in SVG and PNG.

## [0.9.9] - 2026-12-15

Pin alignment and a configurable connector.

### Pin-based Smart Guides
- Schematic symbols and Block Diagrams now align by their connection points (pins, after rotation,
  mirror and size), not by their artwork boxes: dashed horizontal / vertical guides show where a
  pin lines up with another schematic pin, across any gap, also between different part types.
- Works while placing a new part (it showed no guides before: placement never looked for
  alignment), moving (M), dragging (G / mouse) and duplicating.
- Grid Snap off: parts move freely and snap to a pin row / column within 6 screen pixels (same at
  every zoom), held until the pins move clearly away, so they do not jump between nearby pins.
  Grid Snap on: the grid always wins; guides show exact pin alignment. Alt: no guides.
- Alignment never connects anything. Graphics, images, text, tables and breadboard parts keep
  their box alignment; breadboard seating is unchanged.

### Pin Header / Connector
- Connector (2-pin) and Pin Header (1x4) are replaced in the Standard Library by one
  configurable Pin Header / Connector (default 1x4). In Properties (E): single or double row,
  presets 1x2–1x6 and 2x2–2x6, custom 1–20 pins per row, optional pin numbers and pin names.
- Pin ids are the pin numbers, so wires on retained pins follow when the count changes; removing
  a connected pin asks first. Value (Conn_01x04 …) and the component list follow the configuration.
- Old projects keep their Connector (2-pin) / Pin Header (1x4) parts unchanged (same pins); they
  become the configurable header only when changed in Properties.

### Tests
- The library tile name test id is now `tile-name` (it matched `sym-*` selectors); two browser
  suites use a wider window since the v0.9.8 library width.

## [0.9.8] - 2026-12-15

Library readability.

### Library
- Larger, easier to read library: 60 px component previews (was 44), 13 px names, 14 px category
  headers, 15 px library headers, 14 px search box and bottom buttons. Default library width
  300 px (was 272) with three columns; the grid reflows as the library is resized.
- Tiles use less padding; names wrap to two lines instead of being cut off. Previews keep their
  aspect ratio. Same tiles in Recent, search results, Standard, Breadboard, EIM and My Library.
- New Library Display Size setting (grid button next to the search box): Compact (44 px icons,
  10 px names), Standard (default) and Large (72 px, 15 px), remembered in the browser.
- A library width saved by v0.9.7 is kept; resizing, double-click reset and collapse unchanged.
  No change to the canvas, drawings, exports, toolbar or status bar.

## [0.9.7] - 2026-12-15

Interface sizing and resizable library.

### Interface
- Top toolbar: 52 px high, 38 px buttons and 18 % larger icons (was 44 / 32 px); same layout, icons
  and functions. Below 1000 px window width it returns to the compact size and below 1180 px the
  product name is hidden, so no tool is clipped down to 900 px wide.
- Library sidebar: default width 272 px (was 240), larger component icons (44 px), names and
  category headers. Drag the divider between the library and the canvas to resize it
  (200–520 px, and never more than half the window); double-click it for the default width;
  arrow keys when focused. The width is remembered in this browser; collapsing still works. The
  component grid reflows to fit more components per row as the library widens.
- Status bar: 32 px high (was 28), larger text and shortcut keys.
- The canvas follows the library width; drawing coordinates, zoom and geometry are unchanged.

## [0.9.6] - 2026-12-15

Component List & BOM generator and an editable Table Object.

### Component List (BOM)
- Right-click a selection → **Generate Component List (BOM)**, or More → **Component List (BOM)…**
  for the whole drawing. Reads the parts' own data (reference, name, value, model, package where
  stated); nothing is guessed. Power symbols, wires, junctions, labels and annotations are left out.
- Filters: All / Schematic only / Physical / breadboard only / Separate by view; optional
  development boards & modules, instruments, breadboards and jumper wires (grouped by colour and
  connector ends). Parts are never merged by matching references.
- Grouped BOM (default; same name, value, model and package → one row with all references and the
  total) or Detailed list (one row per part); references sort naturally (R1, R2, R10).
- Preview with Insert Table to Canvas, Export CSV, Copy Table and Cancel; previewing never changes
  the drawing.

### Table Object
- One editable, reusable table for blank tables and Component Lists. Toolbar **Insert Table**
  (pick columns × rows on a grid or type them) places a blank table at the view centre.
- **Double-click** a cell or header to edit it in place (Enter = down, Tab / Shift+Tab = next /
  previous cell, Esc = cancel). Right-click a cell → **Table**: insert / delete / move rows and
  columns, sort by that column (natural order; sections sort separately), Export CSV, Copy.
- **E** (Table Properties): search / filter rows, sort, add / delete / reorder rows and columns,
  rename headers, column widths and alignment, cell padding, font and size, text / header colours,
  header background, border colour and width, background, alternating rows, CSV and Copy.
- Drag the handles on the top edge to set column widths. Move, resize, Layer Order, Align, copy /
  paste, duplicate, undo, save / autosave and full / region PNG / SVG export work as for other
  shapes; SVG keeps tables as vector text.

### Refresh BOM
- Re-reads the source parts by id and updates the generated cells in place. Manual rows, custom
  columns and their cells, row order, column titles, widths and styling are kept; new parts are
  inserted next to their neighbours, rows of deleted parts removed (and reported).
- A cell edited by hand stays while its source value is unchanged. When the source changed too,
  Refresh asks first: **Replace edits** or **Keep my edits**. A table never updates by itself.

## [0.9.5] - 2026-12-15

Graphics rotation and resize fix.

### Direct rotation of graphics
- A selected Graphics & Icons object shows a **rotation handle** above its top edge: drag to turn
  it to any angle about its centre (whole degrees; 0° / 90° / 180° / 270° are caught within 3°).
  Hold **Shift** for 15° steps; **Esc** cancels; one undo step. The angle is shown while dragging
  and is the same value as Rotation in E Properties. **R** still turns graphics 90° about their
  centre.

### Graphic resize geometry
- Stroke-drawn arrows (curved, S-curve, elbow, U-turn, rotate clockwise / counter-clockwise, line,
  dashed) keep the arrowhead on the end of the drawn path, pointing along it, at any width,
  height, corner stretch or rotation; the shaft ends under the head.
- The painted artwork fills its box exactly: selection box, hit area, Smart Guides, Align &
  Distribute and export bounds match what is drawn. Outlined templates draw their outline inside
  the box; the oval callout's tail joins the oval; the wavy underline spans its box (new default
  height 10); line arrows' heads span the box height (new default height 14); icons shrink rather
  than paint outside the box with a thick outline. All 68 templates were checked at seven sizes.
- Existing projects keep their graphics' size and position; affected templates (listed above)
  redraw with the corrected geometry.

## [0.9.4] - 2026-12-14

Usability, visual refinement and professional layout tools.

### Automatic wire type
- The wire tool has **Auto / Schematic / Jumper** (Auto is the default). Auto decides from the
  actual starting anchor: a breadboard hole, a breadboard part, a product illustration or an
  existing jumper starts a jumper; a schematic symbol, block diagram, label, junction or empty
  canvas starts a schematic wire. The type is locked until the wire is finished and shown in the
  status bar. Schematic / Jumper are manual overrides; jumper routing, Continuous / Quick connect
  and connector settings apply as before.

### Align & Distribute
- Right-click → **Align ▸**: Left / Center / Right, Top / Middle / Bottom, Distribute
  horizontally / vertically (equal gaps, 3 or more objects), Match Width / Height / Size (shapes
  only, reference = first selected). One undo step per command. Mounted parts, attached
  annotations and labels are left in place (a message says how many); breadboards move with their
  assemblies; wires rubber-band; components are never resized and move in whole grid steps when
  Grid Snap is on.

### Smart Guides
- Moving or resizing shows dashed alignment guides (edges and centres) and magenta equal-spacing /
  equal-size marks, with gentle snapping that holds (no flicker). Annotations snap even with Grid
  Snap off; circuit parts only show the guides unless Grid Snap is off. Hold **Alt** to bypass.
  Guides are editor-only and never exported.

### Graphics & Icons
- Toolbar **Graphics & Icons** button opens a searchable gallery with categories: Step Markers,
  Arrows, Highlights, Callouts, Instruction Icons, Science & Technology (68 original templates).
  Picking one places it on the canvas (Esc ends). Graphics are ordinary annotation shapes (type
  `graphic`): editable with E (colours, text, size, opacity, arrow shaft / head), layered,
  copied, saved and exported, never connection points.
- **Auto Number** for step markers: start number, reset, on/off; Esc or a cancelled placement
  does not use a number.

### Instruments
- **MEGO** output voltage range is **3–24 V** (both ends valid, decimals allowed). A value outside
  the range shows "MEGO output voltage range is 3–24 V." and is never applied or clamped: the
  previous valid voltage stays. An empty field while typing keeps the current value. Presets
  3.3 / 5 / 6 / 9 / 12 / 24 V. Projects saved with a voltage outside the new range still open
  unchanged. Artwork, terminals, polarity and breadboard placement are unchanged.
- **VEGO** reading on a **four-digit** display in every mode (the decimal point and minus sign
  take no digit cell; no overflow or scientific notation; "OL" when out of range; rounding
  carries into the next unit, e.g. 999.95 Ω → 1 kΩ).
- **VEGO resistance** in Ω, **kΩ** (lowercase k) and **MΩ**; type 2.2k, 4.7K or 1M (stored in
  ohms). The k / M sits beside Ω at the lower right of the LCD.
- **VEGO selector pointer** recalibrated to the printed mode markings (A and mA in particular),
  measured on the product artwork and the mode reference images.

### Breadboard parts and modules
- **Electret microphone** and **passive buzzer** are drawn as subtle 2.5D cylinders seen slightly
  from above, with visible leads ending exactly on their pins. Footprints, ids, seating, rotation
  and connections are unchanged; the schematic symbols are untouched.
- New **Sensors & Modules** in the Standard Library, from the supplied artwork (committed
  unmodified), each as a Board View and a Block Diagram from one pin map:
  - **MicroSD Card Module (SPI)**: VCC, CS, MOSI, CLK, MISO, GND (as printed). Seats in a
    breadboard row (one straight 2.54 mm row of six).
  - **ESP-01S Wi-Fi Module (ESP8266)**: 2 × 4 header, GND, GPIO2, GPIO0, RXD / TXD, EN, RST, VCC
    (pins 1–8 per the AZ-Delivery ESP8266-01S datasheet). Attach only.
  - Anchors exactly on the contacts: power red, GND black, signal green.

### Stretchable leads
- Resistors, diodes, ceramic and electrolytic capacitors, LEDs and TO-92 parts have
  **stretchable leads**: select the part and press **B** (or Edit Leads in the context menu /
  Properties), then drag a lead tip. Tips snap to real breadboard holes (also across the centre
  channel), else to the grid; Alt places them freely. The body never stretches; wires follow;
  seating, rotation, assemblies, No Connect markers, undo, save / load, autosave, copy / paste,
  duplicate, layer order and every export keep the leads. **Reset Leads** restores the footprint.
  DIP ICs, boards, headers, modules, instruments and schematic symbols are unchanged.

### Drawing
- **Block Diagrams** (generic modules, EIM boards, third-party boards, display modules and the
  new modules) have a **solid white body** in the editor and in SVG / PNG exports. The canvas,
  transparent exports, physical artwork, ordinary symbols and images are unchanged.
- **Smart snap** for ordinary wires: pins and connection anchors first (their true, possibly
  off-grid position, with Snap on or off), then wire ends and junctions, then horizontal /
  vertical **alignment guides** (dashed, editor only, never saved or exported), then the grid,
  then free. Tolerances are in screen pixels; alignment holds until you clearly move away.
- **Stable wire routing**: the elbow direction is decided by the first clear movement after each
  corner and kept despite small hand movements; a clear move along the other axis flips it.
- **Wire cleanup**: a newly drawn wire loses duplicate points, zero-length and back-tracking
  segments, redundant corners and tiny accidental jogs, only when that changes nothing it
  connects to. Saved drawings are never changed. Flexible jumper wires are unchanged.
- **Junction dots** follow the layer of their wires (the highest one when they differ), so a wire
  sent behind a part takes its dot with it; identical in the editor and every export.
- **Continuous jumper drawing**: the wire menu chooses how new jumper wires are drawn. **Quick
  connect** (as before) finishes on a pin, hole or wire; **Continuous** treats every click as a bend
  point, wherever it lands (holes, pins, other wires), and finishes only on double-click or
  **Enter**. **Backspace** removes the last bend, **Esc** cancels the wire being drawn. The editor
  marks the start, the bends and a possible end point; the status bar shows the instruction and
  the bend count (at most 32: the next click ends the wire, with a message). The wire connects
  only at its two ends: crossings and bends split nothing and add no junctions. Works with
  Orthogonal, Angled and Free Curve; the result is the same editable jumper wire as before.
- New jumper wires start as **Free Curve**; the routing style, drawing mode and 15° snap are
  remembered. Schematic wires and existing drawings are unchanged.

### Text boxes
- Three layouts: **Auto wrap** (default for new text boxes: keeps the size, wraps to the box
  width, explicit line breaks kept), **Fit to box** (wraps and makes the text smaller only when it
  would not fit, never larger than the chosen size) and **Manual** (lines as typed; text boxes
  from earlier versions stay Manual and look exactly as before).
- Vertical alignment (top / middle / bottom), padding and font (theme, sans-serif, serif,
  monospace). Wrapping uses real font metrics, handles long words, URLs and Chinese text, never
  changes the stored text, and reflows when the box is resized. Text that does not fit is never
  cut off: a red marker shows it in the editor and exports include it. Canvas and exports use the
  same layout.

### Verification
- New unit tests (leads, smart snap, drawing, continuous jumpers, text layout, modules, wire
  type, align, object guides, graphics), `e2e/v094.mjs` and `e2e/v094b.mjs`; review projects
  F–H in `review/v0.9.4/` (`e2e/review-v094b.mjs`).

## [0.9.3] - 2026-12-13

Flexible jumper wires, inserted images, attachment for more products and new Standard Library
boards and displays. This release also includes 0.9.2 (EIM Library reorganisation and new
product artwork), which was not released separately.

### Jumper wires
- Three routing styles for **jumper** wires (toolbar wire menu → Jumper, or the wire dialog):
  **Orthogonal** (as before), **Angled** (straight legs at any angle, optional 15° snap) and
  **Free Curve** (a smooth curve through its bend points). Ordinary schematic wires are unchanged.
- An angled or curved jumper is one wire from end to end. Select it to see its bend points: drag
  a point to move it, drag a midpoint marker (or right-click → Add Bend Point) to add one,
  double-click a point (or right-click → Remove Bend Point) to remove it. Up to 32 bend points.
- Converting between routing styles keeps both ends; orthogonal ↔ angled / curve keep the corners
  as bend points.
- **Connector angles**: each end's Dupont / clip connector points automatically along the wire, or
  at a manual angle (0–359°, presets 0 / 30 / 45 / 60 / 90) set in the wire dialog. The contact
  stays exactly on the anchor.
- Moving a part keeps the routing (only the attached end moves); moving a breadboard assembly
  moves the whole wire. Hit testing, selection, region export and layer order follow the curve.
  Saved, autosaved, copied, undone and exported (PNG / SVG) like other wires.

### Breadboard attachment
- **Circuit modules** (10-bit R2R DAC, Rotary Encoder, Speaker Module) and future Board Views /
  display modules can be attached to a breadboard and detached (Properties, or right-click →
  Attach to / Move attachment to / Detach). Attached parts move with the board.
- A product **seats** in holes only on a verified insertion footprint (`mountPins`): the DAC's
  bottom row of eleven contacts, the encoder's five, the speaker's four. Overlap never attaches
  anything; block diagrams and standalone instruments (VEGO, Zoolark) are never attachable.

### Inserted images
- **Insert Image** (sidebar, next to Import SVG) or drag a file onto the canvas: PNG and SVG
  pictures become objects in the drawing (not library symbols). PNG transparency is kept; SVG is
  sanitised (no scripts, event handlers or external references; ids made unique) and stays vector.
- Select, move, rotate, resize (aspect ratio locked by default), opacity, copy / paste, duplicate,
  delete, undo / redo and Layer Order like shapes.
- **Crop** (right-click → Crop…, or the image dialog): drag the edges / corners or move the crop
  rectangle; Apply / Cancel (Enter / Esc / double-click). Non-destructive and editable again;
  **Reset Crop** shows the whole picture. Correct after rotation and resizing.
- Images are stored inside the project file once per picture (copies share it). Limits: PNG 2 MB,
  SVG 1 MB, 6 MB of images per project, 16384 px per side, with clear messages.
- Exports (full drawing or selected region, PNG or SVG) include crop, rotation, opacity, order and
  transparency, never the crop handles.

### Standard Library: development boards and display modules
- **Arduino Uno R3**, **ESP32-S3-DevKitC-1** (v1.1, dual USB, WROOM-1), **XIAO ESP32S3**
  (categories Development Boards) and **SSD1306 OLED** (I2C), **ST7789 LCD** (SPI) (new category
  Display Modules), each as a Board View (the supplied artwork) and a Block Diagram with the same
  anchors, generated from one pin map (`src/library/devboards/pinmaps.ts`).
- Every header contact is a named anchor with an EIM terminal colour dot exactly on the contact
  (off the grid where the artwork is); separate anchors for every GND. Pin names hidden on Board
  Views, shown on Block Diagrams. Board Views can be attached to a breadboard (no seating).
- Pinout sources: Arduino A000066 datasheet; Espressif DevKitC-1 v1.1 header tables (J1 / J3);
  Seeed Studio XIAO ESP32S3 pin list (D0 = GPIO1 … D10 = GPIO9; not the ESP32-C6 map); module
  silkscreen for the displays.

### Other
- Sidebar symbol menus are rendered above the page, so they are never clipped by the scrolling
  sidebar (top, bottom, left edge, after scrolling, small windows); near the bottom they open
  upward rather than over the sidebar buttons.
- The editor draws PNG images from cached object URLs instead of re-parsing their data on every
  change (one 3 MB PNG: about 33 instead of 23 frames per second while editing); exports keep
  self-contained data URLs.

### Fixed
- Equation dialog: a key typed straight after an insertion button (± , Greek letters …) could be
  lost; focus and caret now return as soon as the text is updated.

## [0.9.2] - Not released separately (included in 0.9.3)

EIM Library reorganisation and new product artwork.

### EIM Library
- Three categories: **Instruments** (MEGO, VEGO, Zoolark), **Development Boards** (STEPico /
  STEPFPGA, unchanged) and **Circuit Modules** (MEGO Dual, moved from Instruments with the same id
  and calibration, plus three new modules).
- New circuit modules, drawn from the supplied artwork with a coloured dot and a named anchor on
  every contact: **10-bit R2R DAC** (14: D9…D0, GND, and a GND / GND / AOUT header),
  **Rotary Encoder & Pushbuttons** (7: 3V3, GND, A, B, S1, K1, K2) and **Speaker Module** (4: GND,
  GND, VCC, AIN; the test pads are not anchors). Size, rotation, opacity, reference and product
  label like the other products; no instrument settings. The DAC's D9…D0 / GND row uses one
  continuous 2.54 mm pitch (no skipped hole), so it seats in 11 neighbouring holes.
- One terminal colour standard: power red, GND black (thin light outline), signal green, analog /
  CH1 yellow, CH2 cyan, WAV brown, MEGO Dual negative blue.

### Instruments
- **MEGO**: new artwork with the seven-segment display in the new screen; four terminals on the
  bottom edge in two red / black pairs (ids `terminal-1`…`terminal-4` kept). Turned 90°, its
  installation orientation, the terminals read red, black, red, black from top to bottom; beside
  a 400- or 830-hole board it seats on the first rail column with the red terminals in the TN / BN
  rows and the black ones in TP / BP.
- **VEGO**: new artwork and a fifth mode, **°C**. The selector knob points at the printed marking
  of the mode (V, mA, A, Ω, °C) and the LCD shows the unit; size and terminals are the same in
  every mode. A light index line on the knob marks the pointing end. A reading is drawn in
  seven-segment digits over faint unlit segments; with the reading hidden the LCD shows four
  light dashes and keeps the unit and knob position. Terminal ids
  `left-terminal`, `center-terminal`, `right-terminal` kept.
- **Zoolark**: new enclosure with the Function Generator / Oscilloscope screen images clipped into
  its screen; the mode switches the screen only. Twelve header terminals (2 × 6): +5V, −5V, PWM,
  3.3V, WAV, DC, CH1, CH2 and a separate GND beside WAV, DC, CH1 and CH2. The old ids `wav`,
  `ch1`, `ch2` and `gnd` are kept (`gnd` is the GND in the WAV row).

### Breadboard attachment
- **MEGO Dual** seats on the power rails like MEGO (turned 90°, first rail column) and moves
  with the board as part of its assembly.
- **STEPico / STEPFPGA Board Views** can be attached to a breadboard and detached again
  (Properties → Attach to, or select the board and the development board and choose Attach /
  Detach from the context menu). An attached board moves with the breadboard; it is never seated
  in holes and never attached automatically. Stored as a mount without a hole
  (`mount: { board }`); older files are unaffected.

### Layer order
- Wires (schematic and jumper, with their end connectors) are now drawn **above** parts,
  instruments, modules and development boards by default, so product artwork no longer hides
  them. Order from bottom to top: back shapes, breadboards, parts, wires, texts, front shapes and
  equations.
- Right-click → **Layer Order** (Bring to Front, Bring Forward, Send Backward, Send to Back) on
  parts, instruments, modules, development boards, wires, jumper wires and texts, as before on
  shapes and equations. A drawn wire path moves as one object with its connectors; forward /
  backward step past the next overlapping object. One undo step each.
- Breadboards stay at the bottom: parts and wires sent to the back still draw above their board,
  and a breadboard has no Layer Order. Placement, anchors, snapping, junctions, connectivity and
  assemblies are unaffected; hit testing is unchanged (a wire behind a part can still be picked).
- The order is saved (optional `z` on components, wires and texts), autosaved, undone / redone,
  copied, duplicated and exported (PNG / SVG, full and region) exactly as on the canvas. Older
  projects have no `z` and use the default order.

### Compatibility
- Projects embed the definitions of the official symbols they use, so projects saved with an
  earlier version keep their MEGO / VEGO / Zoolark artwork and anchors, and their wires stay
  attached; newly placed products use the new artwork. Settings (voltages, modes, readings,
  opacity) load unchanged.
- Placing an EIM product always uses the current library definition, also in a project that
  already embeds an older one (previously the embedded copy was reused, so new parts showed the
  old artwork). Parts already in the project keep their definition, which is kept under
  `<id>--earlier`; pasting never replaces a different definition.
- File format additions (both optional, older files unaffected): the hole-less mount and `z`.

### Testing
- `circuitModules.test.ts`, `librarySymbols.test.ts`, `layerOrder.test.ts`, updated
  `instruments.test.ts` / `breadboard.test.ts` / `boards.test.ts` (485 unit tests), new
  `e2e/v092.mjs` and `e2e/layers.mjs`, updated e2e suites and regenerated examples (MEGO
  seated on the rails).

## [0.9.1] - 2026-12-13

First public release since 0.7.0: it includes 0.8.0, 0.8.1, 0.8.2 and 0.9.0 below.

### Breadboard Library
- Four more physical parts, each with one fixed footprint on the 2.54 mm pitch, seating in
  breadboard holes like the other parts:
  - **Sliding Switch (3-pin)**: miniature SPDT slide switch seen from above, 3 pins one pitch
    apart; the knob position (Left / Right) is set in Properties and drawn per instance. Two
    positions only: a centre position is not a resting state of this switch type.
  - **MOSFET (TO-220, 3-pin)**: generic TO-220 package (front view, metal tab with hole), leads one
    pitch apart, editable top label (IRLZ34N, IRFZ44N, Q1 …), optional G / D / S letters (hidden by
    default; the order common to N-channel TO-220 MOSFETs, check the datasheet).
  - **Passive Buzzer (2-pin)**: 12 mm buzzer from above, pins 3 pitches (7.62 mm) apart.
  - **Electret Microphone (2-pin)**: 9.7 mm capsule from above, pins one pitch apart.
- New **Audio** category for the buzzer and the microphone.
- The switch position and the pin letter toggle are stored in the part's `config` (optional
  fields `switchPosition`, `showPinNames`); invalid values in files are dropped. Older files open
  unchanged.

### EIM products
- MEGO and MEGO Dual are calibrated to the breadboard power rails (see 0.9.0 below): projects
  wired to their terminals with an earlier version need those wires re-attached.

### Testing
- `breadboardParts.test.ts` (13 tests) and `e2e/v091.mjs` for the new parts and the calibration.

## [0.9.0] - Not released separately (included in 0.9.1)

### Breadboard Library
- New library group between Standard and EIM: half breadboard (400 holes) and full breadboard
  (830 holes) on one 2.54 mm pitch, every hole a named anchor (hover to see it), original
  procedural artwork; no junction dots on boards.
- Physical parts with fixed footprints: axial resistor (colour bands from the value when four
  bands show it exactly), ceramic and electrolytic capacitors, 5 mm LED (per-instance colour),
  axial diode, TO-92, tactile push button and a **Generic DIP IC (physical)**: black package,
  4–20 pins, editable top label, no chip-specific pin data.
- Parts snap only when every lead fits a hole (green seat preview) and are then mounted on the
  board. Moving, rotating, copying or deleting a board takes its parts, internal jumpers and
  attached annotations with it in one undo step; outside wires stay attached. Detach (Properties),
  moving between boards, explicit **Attach / Detach** for text and shapes. Boards cannot be
  mirrored; mounted parts keep their true size.

### Jumper wires
- Wires can be drawn or switched to a jumper style (toolbar wire menu, wire dialog): colour,
  thickness, rounded corners and an end connector at each free end (none, bare, Dupont male,
  Dupont female, alligator clip). Graphics only: connections are unchanged and the contact point is
  the wire end. Saved, autosaved, undone and exported (full and region, PNG and SVG) like any wire.

### EIM products
- MEGO and MEGO Dual are calibrated to the breadboard power rails: placed beside a board (MEGO
  upright, MEGO Dual turned 90°) the top terminal pair lands on the first top rail pair and the
  bottom pair on the first bottom rail pair. MEGO is drawn larger (19/12) for this and seats on the
  board; the anchors of both moved (projects wired to them need their wires re-attached). The
  physical fit is not verified (see DEVELOPMENT.md). VEGO and Zoolark connect with jumper wires.
  STEPico and STEPFPGA are unchanged.

### Examples and documentation
- `examples/`: LED experiment, NE555 blinker, supply + divider with VEGO and Zoolark (editable
  projects with PNG / SVG exports). THIRD_PARTY_ASSETS.md records the Fritzing reference (no
  artwork copied).

### Compatibility
- All new fields are optional; v0.7 / v0.8 projects open unchanged and files without breadboards
  are written as before.

## [0.8.2] - Not released separately (included in 0.9.1)

### No Connect markers
- With nothing selected, press **X** on a pin (or connection anchor) to mark it as intentionally
  unconnected with a small blue cross; **X** again removes it. Markers can be hovered, selected and
  deleted. Elsewhere, and on a selection, **X** still mirrors.
- Markers are attached to the part and pin: they follow move, drag, rotate, mirror and resize, are
  copied by duplicate and copy / paste, disappear with their part, and work on built-in symbols,
  generic ICs, development boards and custom symbols.
- A connected pin gets no marker. Wiring a marked pin later removes its marker in the same undo
  step; wires are never removed. Graphics only: no ERC, netlist or connection checking.
- Saved in project files (only when present; older projects open unchanged), autosave and
  recovery, and included in PNG / SVG export.

### Selected region export
- The Export dialog has an **Area** option: **Entire drawing** (default, unchanged) or **Selected
  region**. Region mode dims the canvas around a rectangle that can be drawn in any direction,
  moved and resized at any zoom; **Enter** / **Use region** confirms, **Esc** / **Cancel** leaves.
- Exports are clipped exactly at the region edge (wires, symbols, artwork, shapes, equations and
  text), with resolution, background and padding as before. SVG keeps vector geometry, a viewBox of
  region + padding, one clip path and no outside objects; PNG is rendered from the same SVG and is
  not limited to the visible view. Exporting never changes the drawing or its history.

### Fixed
- `npm test` failed to load every test file ("Cannot read properties of undefined (reading
  'config')") when the shell's working directory used a lower-case Windows drive letter
  (`c:\...`): Vitest loaded its runner through `c:\` while test files imported it through `C:\`.
  `npm test` now starts Vitest from the canonical project path (`scripts/test.mjs`). Run tests with
  `npm test`, not a bare `npx vitest`.

## [0.8.1] - Not released separately (included in 0.9.1)

### LTspice import: layout compaction
- Imported schematics are now more compact by default. The import dialog has a **Layout** option:
  **Compact layout slightly** (default), **Compact layout strongly** or **Preserve original
  layout** (the 0.8.0 result), and shows the drawing size before and after.
- Long empty wire runs and gaps between parts, labels and texts that face each other are
  shortened (gaps up to 40 units are kept, longer ones lose half of the excess; strongly: 30 units,
  three quarters). Rows and columns stay aligned, the order of everything along a row or column is
  kept, wires stay orthogonal, nothing is moved onto anything else, no wire gets longer, and
  everything moves in whole grid steps.
- Connections are unchanged by construction, and the importer re-checks them after compacting; on
  any difference it keeps the original spacing and says so in the import notes.
- Typical results: the CE amplifier example shrinks from 1325 × 1107 to about 1045 × 935 (slightly)
  or 865 × 795 (strongly); over 737 real LTspice files the drawing area drops by 14 % on average
  (24 % strongly), with no connectivity difference in any file.

## [0.8.0] - Not released separately (included in 0.9.1)

### LTspice schematic import
- **More menu (`⋯`) → Import LTspice (.asc)…** rebuilds an LTspice schematic as an ordinary,
  fully editable drawing: Standard Library parts, native wires, GND symbols, net labels, text and
  dashed outline graphics. Nothing is simulated, no SPICE directive is run and no model or `.asy`
  file is read; everything happens in the browser.
- The file is checked before anything changes. A summary shows the file name, components (mapped /
  unsupported), wire segments, grounds, net labels, texts, SPICE directives, the nets checked,
  unresolved connections and warnings, and whether the import is **complete** or **partial**.
  Malformed files show an error with the line number and leave the drawing untouched. **Cancel**
  changes nothing; **Import** asks first if the current drawing has unsaved changes, then opens the
  result as a new, unsaved drawing fitted to the view.
- **Include SPICE Directives as Text** (off by default) keeps `.tran`, `.model` … lines as plain
  text. Comments are always imported.
- Supported symbols, with pins verified against real LTspice files: `res`, `res2` (always the
  zigzag Resistor (US)), `cap`, `polcap`, `ind`, `ind2`, `voltage`, `current`, `diode`, `zener`,
  `schottky`, `LED`, `npn`, `pnp`, `nmos`, `pmos`, `Opamps/opamp`, `Opamps/opamp2` and
  `Opamps/UniversalOpamp2`, in all eight orientations. `FLAG 0` becomes GND, other flags net labels.
  References, values (including `SpiceLine` text, kept exactly as written) and hidden labels are
  kept.
- Other symbols are never replaced by a look-alike: they become a dashed placeholder box with
  their name, reference and value, their wires are kept and the summary reports them.
- Every import is checked: the connections of the new drawing are compared with those of the
  LTspice file (junctions, T-joints, unconnected crossings and open pins included), and any
  difference is reported as unresolved.
- Reads UTF-8, Windows-1252 and UTF-16 files (with or without a byte-order mark), CRLF or LF.

### Known limitations
- The EIM Op-Amp has no supply pins: wires to V+ / V− of `opamp2` / `UniversalOpamp2` are left
  open and reported.
- The drawing is scaled by 1.25; short lead wires join the smaller EIM symbols to the original pin
  positions. Text positions are approximate; reference / value labels use EIM default positions.
- `ARC`, `BUSTAP` and `DATAFLAG` are skipped and reported; IOPIN directions and the `ind2` phase
  dot are not drawn; diagonal wires are kept as drawn.

## [0.7.0] - 2026-12-12

This release also contains the Math Equation annotations developed as 0.6.0 (see below):
version 0.6.0 was not released separately.

### EIM development boards
- New in **EIM Library → Development Boards**, each placed and searched on its own:
  **STEPico — Board View**, **STEPico — Block Diagram**, **STEPFPGA — Board View** and
  **STEPFPGA — Block Diagram**.
- Board Views are the supplied board artwork turned 90° clockwise (USB at the top) by one uniform
  transform. All 40 header holes are connection points (`pin-1` … `pin-40`): pins 1–20 down the
  left side, 40–21 down the right side. Each hole has a coloured indicator (STEPico: power red,
  GND black, GPIO green, RUN / 3V3_EN pink, ADC_VREF orange; STEPFPGA: power red, GND black,
  GPIO green, I2C blue, SPI magenta). Colours are fixed graphics: they never colour wires or
  affect connections, and same-name pins (GND) are not joined. STEPico's three gold pads at the
  far end are removed (no artwork, anchors or labels).
- Block Diagrams are generated by the Generic IC generator from the same pin map (20 pins per
  side, same numbers and names; STEPico's body shows RP2040). Both representations of a board read
  one mapping (`src/library/eim/boards.ts`), and the unit tests compare them.
- Hovering a pin shows its number and name; STEPFPGA's I2C and SPI pins add "also GPIO-capable".
- Properties (**E**, double-click, right-click → Edit): Reference, Value, Size, **Opacity**,
  **Show pin names**, **Show pin numbers** (independent) and Show product label, all per instance.
  Board Views start with pin labels hidden, Block Diagrams with both shown; the product label is on.
  Board View labels sit just outside the board on each hole's row (the number next to the board,
  the name beyond it), stay readable after rotate / mirror / resize, and are exported. Opacity
  fades only the artwork (Block Diagram: the body rectangle); indicators, pin lines, pin labels,
  reference / product labels and wires stay opaque, and a part at 0 % can still be selected.

### MEGO Dual
- New EIM instrument **MEGO Dual** (search: MEGO Dual, Dual / Bipolar Power Supply, Positive
  Negative Supply, DC Power Supply) from the supplied artwork. Four anchors at the bottom holes of
  its two terminal blocks, left to right: `vcc-positive` VCC+ (red), `gnd-left` GND (Left),
  `gnd-right` GND (Right) (black, outlined) and `vcc-negative` VCC- (blue); the two GNDs are
  separate connection points. Hover a dot to see its name.
- Per instance **Positive voltage** (≥ 0, default 4.5) and **Negative voltage** (≤ 0, entered with
  its minus sign, default −4.5). The screen shows "+ 4.5" in red on its left half and "− 4.5" in blue
  on its right half, one decimal, horizontal. A value with the wrong sign is rejected, never
  flipped. Live preview; Cancel restores; OK is one undo step. Opacity, Size, Show reference and
  Show product label work as for the other instruments.

### Development
- Generators: `node scripts/eim-boards.mts` (boards) and `scripts/eim-instruments.mts`
  (now also MEGO Dual); the source SVGs are kept unmodified next to the generated symbol files.
- Symbol data: pins may carry `number` and `alt` (tooltip metadata); body texts may carry a
  `role` (pin-name / pin-number) and a `solo` position; instruments may set `pinLabels`
  defaults; symbols may set `showProduct`. Generated IC symbols tag their pin texts. Older files
  load unchanged.
- Unit tests for the mappings, anchors, indicators, label toggles, opacity, transformations with
  wires, persistence and MEGO Dual voltages (245 tests). Optional Edge check `e2e/boards.mjs`.
- Version 0.7.0.

## [0.6.0] - Not released separately (included in 0.7.0)

### Math equation annotations
- **Shapes → Math Equation** (fx icon) opens a compact equation editor: LaTeX input with a live
  preview, font size and colour. Buttons insert a fraction, superscript, subscript, square root,
  ×, ÷, ±, ≈ and parentheses at the caret (wrapping any selected text), plus a Greek-letter list.
  Several lines (Enter, or \\) are drawn as centred rows. Invalid LaTeX shows the reason and
  Insert / OK stay disabled.
- Editable templates: Ohm's law, voltage divider, RC filter cutoff frequency, inverting amplifier,
  electrical power and RMS voltage.
- After **Insert** the equation follows the cursor; click to place it (Esc cancels). Equations are
  annotation shapes: select, move (**M** or drag), edit (**E**, double-click, right-click → Edit),
  resize with the handles (proportions kept; the font size follows), rotate (**R**), duplicate,
  copy / paste, delete, undo / redo and the stacking menu. They never create anchors, junctions,
  connections or snap targets.
- Rendering uses MathJax 3 (bundled, Apache-2.0) with the TeX `base` and `ams` packages only, so
  commands for links, styles, classes, HTML or extensions are unavailable. The output is checked by
  the same SVG sanitiser as imported symbols. MathJax is loaded only when the equation editor first
  opens (a separate file of about 570 kB gzipped); nothing is fetched from other hosts.
- Each equation stores its LaTeX source, colour and the vector geometry it was rendered to, so
  projects, autosave, copy / paste, PNG and SVG export never need MathJax. Exported SVG contains
  plain paths (no scripts, fonts or remote assets); ids are scoped per equation. Older projects
  load unchanged; untrusted equation data is sanitised and unusable equations are dropped.
- Resizing a shape with a locked aspect ratio now keeps its own proportions (circles: unchanged).

### Development
- Unit tests for LaTeX input, unsafe commands, fractions, scripts, multi-line, templates,
  insertion, sizing, colour, rotation, ids, clipboard, save / load, sanitising, export and
  undo / redo (225 tests). Optional Edge check `e2e/equations.mjs` (voltage divider walkthrough).
- Version 0.6.0.

## [0.5.0] - 2026-12-12

### Libraries
- Three top-level libraries in the sidebar, each collapsible: **Standard Library** (general
  components and generic official symbols), **EIM Library** (official EIM Technology products:
  Instruments, Development Boards, Circuit Modules) and **My Library** (unchanged, in the browser).
  Sidebar search and **A** cover all three; EIM results are labelled "EIM · …".
- EIM products live in `public/library/eim/` and use the existing manifest, validation and
  `library:sync`. The former "EIM …" categories of the Standard Library are removed (they were
  empty). Symbol ids, My Library data and project files are unchanged.

### EIM instruments
- **MEGO** (DC power supply): output voltage per placed instrument (presets 1.80, 3.30, 5.00, 6.00,
  9.00, 12.0 V) on a red three-digit seven-segment display drawn along the original black screen (turned 90° counter-clockwise):
  two decimals below 10 V, one from 10 V (rounding across 10 V handled), none from 100 V; negative
  or invalid values are rejected. Four terminals on the right edge in two red/black pairs: 10 units apart within a pair, 100 between the pairs (near the top and bottom of the case).
- **Zoolark**: one library item with a per-instance **Function Generator** or **Oscilloscope**
  screen (the supplied screens); size, anchors and wires are unchanged when switching. Function
  Generator amplitude, frequency (Hz / kHz / MHz) and DC offset, drawn on the screen when *Show
  values on display* is on; hidden values stay saved and return after switching modes. Four fixed-colour
  connection dots on the right: WAV (brown), CH1 (yellow), CH2 (cyan), GND (black).
- **VEGO** (digital measurement instrument): mode **A / mA / V / Ω**, always shown on the LCD; an
  optional reading (off by default) is shown with the unit. The three physical terminals are the
  anchors: left and right red, centre black (**GND**, with a light outline on the black case).
- **Opacity (%)** per placed instrument (0–100, default 100; slider and field below Size): fades
  the product illustration, screen and displayed values; terminals, wires and labels stay fully
  opaque. At 0 % the instrument can still be selected, edited and wired.
- Settings are edited in the Properties dialog (**E**, double-click, or right-click → Edit) with
  live preview, Cancel and one undo step; each placed instrument has its own settings. They are
  saved in projects and autosave, copied with copy/paste and duplicate, and kept in PNG/SVG export
  (only the screens in use are embedded). Themes never change the product colours.
- Hovering an instrument terminal shows its name (editor only).
- All values are illustrative: no simulation, measurement or real signal generation.

### Assets
- Original `MEGO.svg`, `VEGO.svg`, `Zoolark_FG.svg`, `Zoolark_Osc.svg` in
  `public/library/eim/instruments/`, unchanged. The `.symbol.json` files are derived by
  `scripts/eim-instruments.mts` (Inkscape metadata removed, placed on the grid, terminals drawn separately (VEGO rings recoloured),
  the printed numbers of the Function Generator screenshot covered so user values can be drawn).

### Development
- `e2e/instruments.mjs`: optional Edge check of the libraries, the three instruments, a combined
  educational diagram, themes, persistence and export. `acceptance.mjs` now expects the EIM Library.

## [0.4.0] - Not released separately (included in 0.5.0)

### Annotation shapes
- New **Shapes** menu in the toolbar: Rectangle, Rounded rectangle, Ellipse, Circle, Line, Arrow,
  Double arrow and Text box. Drag on the canvas to draw (grid snap applies; **Shift** keeps squares,
  circles and 45° lines). A click without a drag makes a default-sized shape.
- Shape style through **E**, double-click or right-click → Edit: outline colour (or none), fill
  colour (or transparent), fill opacity, line width, solid / dashed / dotted, arrowheads at either
  end, corner radius and rotation. Live preview; Cancel restores; OK is one undo step. With several
  shapes selected, a change applies to every shape it suits. Dashed boxes and translucent highlights
  are styles, not separate shape types.
- Text boxes: multiline text with size, colour, bold, italic and left / centre / right alignment,
  optional background fill and border. A new text box opens its editor; Cancel removes it again.
- Select, move (mouse, **M**, **G**), resize with handles (8 on boxes, 2 on lines; circles stay
  round), rotate (**R** 90° about the shape's centre, or any angle in the editor), mirror,
  duplicate, copy/paste, delete and undo/redo work like other objects.
- **Right-click** a shape: Bring to Front, Bring Forward, Send Backward, Send to Back (plus Edit,
  Duplicate, Delete). The circuit counts as one layer, so a translucent box can sit behind the
  components and wires while arrows and text stay above them. Shapes behind the circuit never
  block clicks on it; shapes without a fill are picked on their outline only.
- Shapes are annotations only: no pins, anchors or junctions, no effect on wire snapping,
  connections or junction dots.
- Shapes are saved in project files, autosaved, and included in PNG / SVG export and its bounds.
  Older projects open unchanged (no shapes).

### Text
- Free text (**T**) gains colour, bold, italic and alignment; multiline text was already
  supported. Existing text keeps the theme colour and left alignment. Net labels are unchanged.

### Fixed (from the unreleased 0.3.1 fix)
- Resized modules (e.g. the Generic I²C Module or generated ICs at any size other than 100 %) drew
  their internal pin names, pin numbers and body text rotated by 90°, re-anchored and overlapping.
  The text direction was computed from the scaled orientation, so a size factor made horizontal text
  look vertical. Internal text now keeps its orientation and relative position and scales in
  proportion with the module at every size, rotation and mirror state; reference and value labels
  keep the normal schematic font size. Canvas, PNG and SVG export are fixed alike.
- Regression tests cover 50 %, 100 %, 150 %, 200 % and 300 % for the official I²C module, a
  generated IC and an imported SVG illustration, including rotation, mirroring, attached wires,
  save/load and SVG export.

### Development
- `e2e/annotations.mjs`: optional Edge check that builds an annotated educational schematic
  through the UI and verifies editing, stacking, recovery and export.

## [0.3.0] - 2026-12-12

### Wire colours
- Optional colour per wire segment. Press `E` on a wire, or double-click it, to pick Default theme,
  Black, Red, Blue, Green, Yellow, Orange, Purple, Gray or a custom hex colour, with live preview,
  **Reset to default** and Cancel (restores the previous colour).
- `E` with several wires selected edits them all in one undo step; the dialog says how many wire
  segments are affected and that selected components, text and junctions are not.
- Toolbar colour control for newly drawn wires; the wire preview uses it. `W` is unchanged.
- Colours survive splitting, `J`, drag and `G` (inserted elbows take the wire's colour), move,
  rotate, mirror, copy/paste, duplicate, undo/redo, save/load and session recovery. Collinear
  halves only re-join when their colours match.
- Junction dots take the colour shared by all their wires; mixed colours use the theme colour.
  Colour never changes connections, junctions or snapping.
- PNG and SVG export match the screen. Older files load unchanged.

### Libraries
- Two libraries in the sidebar: **Standard Library** (built-in symbols plus official symbols from
  `public/library/` listed in `manifest.json`) and **My Library** (your symbols, stored in the
  browser under the existing storage keys).
- New categories: Passive Components, Semiconductors, Integrated Circuits, Microcontrollers,
  Development Boards, Sensors & Modules, Switches & Connectors, Power, Displays, EIM Instruments,
  EIM Development Boards, EIM Circuit Modules, Other Components. Buzzer, speaker and motor moved to
  Other Components. Symbol ids are unchanged.
- The Standard Library loads at startup relative to the site path (localhost and
  `/EIM-Schematic-Lite/`). Problems are shown as a non-blocking warning.
- Standard Library symbols are read-only: place, **Duplicate to My Library**, **Export symbol…**.
- Export / import single symbols (`.symbol.json`) and library packs (`.library.json`, all or
  selected symbols). Imports are validated and sanitised (scripts, event handlers, external
  references, bad numbers and unsafe paths are rejected). Id conflicts: Replace, Keep both or Skip;
  Standard Library symbols are never replaced and nothing is deleted. A summary lists imported,
  replaced, renamed, skipped and invalid symbols.
- Search in the sidebar and the `A` dialog covers names, categories, manufacturer, product, family,
  representation, description and keywords.
- `npm run library:sync` (validate + deterministic manifest) and `npm run library:validate`
  (read-only, run by CI before every deployment).
- The Standard Library currently contains generic example symbols only (sensor module and I²C
  module blocks, a generic module illustration).

### Illustrations and sizing
- Symbol types: schematic, illustration (full colour, kept exactly as authored in every theme) and
  block. The SVG importer asks for the type.
- SVG element ids are scoped per symbol definition, so gradients and clip paths never clash between
  symbols, previews or instances.
- Per-part size (25–800 %, aspect ratio kept) in the Properties dialog with live preview; pins,
  labels and pin text scale, attached wires follow, one undo step.
- Optional product label next to the reference / value visibility options.

### Other
- Optional Edge acceptance script in `e2e/` (separate package; not an app dependency).
- Docs: [How to Add a New Official Symbol to Standard Library](docs/standard-library.md) and
  [Moving My Library to another site or computer](docs/moving-my-library.md).

### Known limitations
- Size is set numerically (no canvas handles); stroke widths scale with the part and non-integer
  sizes can put pins off the grid.
- The product label is not auto-stacked with the reference / value labels.
- See [DEVELOPMENT.md](DEVELOPMENT.md) for the full list.

## [0.2.0] - 2026-12-12

First branded release of **EIM Schematic Lite**, a lightweight, client-side schematic drawing
tool: KiCad-style keyboard controls, PowerPoint-style editing, simple image export. It is not an
EDA tool: no simulation, netlists, ERC or PCB.

### Core drawing engine
- Infinite SVG canvas with mouse-centred zoom, middle-mouse panning and fit to view (`Home`).
- Immutable document model with snapshot history; one renderer shared by the editor and export.
- Component placement from the library sidebar (click or drag) or the `A` popup, with a ghost that
  follows the cursor.
- Selection, multi-selection, window (left→right) and crossing (right→left) box selection.
- Rotate, mirror (`X` / `Y`), move without wires (`M`), drag with rubber-banded wires (`G` and mouse
  drag), copy, paste, duplicate and delete.
- Reference and value labels that stay upright and can be dragged.
- Free text and net labels (`T` / `L`).

### KiCad-inspired keyboard shortcuts
- Single-key commands act on the selection, or on the object under the cursor when nothing is
  selected: `A` `W` `R` `M` `G` `E` `X` `Y` `J` `T` `L` `P` `Del` `Esc` `Home`, plus Ctrl
  shortcuts for undo, redo, save, open, copy, paste, duplicate, select all and export.
- `Esc` always cancels the current operation safely. The current mode is shown in the status bar.

### Component library
- About 35 built-in symbols: passives, semiconductors, op-amps, the NE555, a generic IC,
  switches, connectors, and power symbols and sources.
- Searchable sidebar with categories and recently used parts.

### Wires and junctions
- Orthogonal wire drawing with an elbow toggle (`/`), and snapping to pins, wire ends and wire
  segments.
- **Automatic junction detection:** a junction dot is drawn wherever three or more branches meet.
  Dots are computed from the geometry, so they do not depend on drawing order and stay correct
  after undo, redo and loading a file. Two wires that just cross never connect.
- **Wire splitting and geometric attachments:** a wire that starts or ends on the middle of
  another segment splits it. `J` at a crossing splits both wires and places a junction. Deleting a
  branch joins the split halves back together and removes explicit junctions left touching
  nothing. Zero-length and duplicate segments are never created.
- `G` slides T-junctions along their bar and keeps wires orthogonal.
- **Unconnected wire end indicators:** dangling wire ends show a small marker in the editor only.
  The marker never appears in exports.

### IC / module generator
- **Dynamic generic IC generator:** any number of pins on four sides, with number, name, side and
  display order for each pin. Pins can be added, deleted, duplicated and reordered. The body
  resizes to fit the pins and names, on the 10-unit grid, without overlapping labels. A live
  preview updates as you edit.
- **Bulk pin entry:** paste `number,name` lines (comma, tab or semicolon separated) onto a chosen
  side, either appending to or replacing the existing pins.
- **Editing placed IC pin configurations:** press `E` or double-click an IC, then **Edit pins…**.
  - The IC keeps its position and orientation, and each pin has a stable ID.
  - Wires follow pins that are kept. Wires on deleted pins stay in place as unconnected ends.
  - By default the edit changes that one instance. Optional checkboxes update the library symbol
    or save the result as a new one.
- IC symbols saved by earlier versions can be edited too.

### LED colours
- **Individual LED colours:** red, green, blue, yellow, orange, white, purple, a custom colour,
  or none. The colour previews live while you choose it.
- The triangle fill and the light arrows take the colour while the outline stays visible. White
  and other light colours get a dark edge on the arrows.
- Colours survive rotation, mirroring, copy and paste, undo and redo, save and load, theme changes,
  and PNG/SVG export. Existing LEDs look exactly as before.

### Grid and snapping
- **Configurable grid** from the status bar: show or hide, snap on or off (independent of
  showing), spacing of 5, 10, 20, 25, 50 or a custom value, dots or lines, and opacity.
- Pins and wires still snap to each other when grid snap is off. Changing the spacing never moves
  existing objects. Grid settings are saved locally and in project files. The grid never appears
  in exports.

### Custom symbols and tracing
- **Custom SVG import** with an allow-list sanitiser and pin anchor editing. Custom symbols are
  kept in a persistent library (IndexedDB, with a localStorage fallback) and embedded in projects
  that use them.
- **Reference image tracing:** an image underlay with position, scale, opacity and lock controls.
- Three global themes: Monochrome, KiCad-inspired and Modern.

### Export
- **PNG export** at 1×–4×, on a white or transparent background, with padding.
- **SVG export** as a standalone file cropped to the content, with no editor decorations.

### Projects and history
- **Project save and load** as human-readable, versioned `.schematic.json` files, using the File
  System Access API with a download fallback.
- Autosave and recovery in the browser, with a prompt before discarding unsaved changes.
- **Undo and redo** with snapshot history of up to 200 steps.

### Branding
- The application is renamed **EIM Schematic Lite** (package `eim-schematic-lite`, version 0.2.0).
- The EIM logo (`public/logoOnly.svg`, with `logoOnly.png` as fallback) is used in the toolbar,
  as the favicon and as the touch icon. The browser tab title, page metadata, exported SVG comment
  and saved-project `app` field are updated.
- **Compatibility:** the file-format id (`schematic-lite`) and the browser storage keys are
  unchanged, so existing projects, autosaved work, preferences and custom libraries keep working.

### Known limitations
- `G` keeps routing orthogonal by sliding one adjacent corner or T-junction, or by adding an
  elbow. It does not re-route complex paths.
- Editing an IC re-centres the pins on each side, so a kept pin can land where a deleted pin used
  to be. A wire left on the deleted pin would then touch the new pin.
- Reference image edits (move, scale, opacity) are not part of the undo history.
- Imported SVG symbols keep their own colours. Themes apply only to built-in and generated
  symbols.
- PNG export uses system fonts (Arial or Helvetica; Segoe UI for the Modern theme).
- The browser acceptance tests are run ad hoc with `playwright-core` and are not checked in, to
  keep dependencies minimal.
