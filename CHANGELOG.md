# Changelog

All notable changes to EIM Schematic Lite are documented here.
The project follows [Semantic Versioning](https://semver.org/).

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
