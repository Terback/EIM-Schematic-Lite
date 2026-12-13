# Changelog

All notable changes to EIM Schematic Lite are documented here.
The project follows [Semantic Versioning](https://semver.org/).

## [0.6.0] - Unreleased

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
