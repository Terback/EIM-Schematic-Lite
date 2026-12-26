# CLAUDE.md — EIM Schematic Lite

Guidance for AI assistants and contributors working in this repository.

## What this is

A client-side, browser-based **schematic drawing** tool (not EDA). Philosophy:
KiCad-style keyboard controls + PowerPoint-style editing flexibility + simple image export.
It should feel like a fast, minimal schematic sketchbook.

## Commands

```
npm run dev        # Vite dev server
npm run build      # tsc -b && vite build  → dist/ (static; base /EIM-Schematic-Lite/ for GitHub Pages)
npm run preview    # serve dist/ at /EIM-Schematic-Lite/ exactly as GitHub Pages does
npm run typecheck  # TypeScript only
npm test           # Vitest unit tests (src/**/*.test.ts)
npm run library:sync      # validate public/library/**/*.symbol.json and rewrite manifest.json
npm run library:validate  # read-only check; CI runs it before building
```

Optional Edge acceptance checks: `e2e/acceptance.mjs` (own package.json; never a root dependency).

## Architecture

```
src/
  types/            Shared data model (SchematicDoc, ComponentInstance, Wire, SymbolDef …)
  editor/geometry/  Pure math: view transform, orientation (D4 group), snapping, bounds, hit-testing
  editor/renderer/  scene.ts — the ONE renderer: document → SVG markup (editor and export share it)
  editor/tools/     Pure document operations (place, rotate, mirror, rubber-band drag, delete, paste, shapes …)
  editor/instruments.ts  EIM instrument settings: defaults, formatting, validation (renderer/instrumentRender.ts draws them)
  editor/interactions/ Mouse state machine for the canvas (useCanvasInteractions)
  editor/shortcuts/ Global keyboard handler (KiCad-style, hover-targeted)
  editor/canvas/    <SchematicCanvas/> — grid, scene layer, overlay layer
  library/builtin/  Built-in SymbolDefs (+ CATEGORIES = Standard Library category order)
  library/breadboard/ Breadboard Library: geometry.ts (ONE hole layout + artwork), parts.ts,
                    resistorCode.ts (physical, procedural, original artwork)
  library/custom/   My Library IndexedDB store + IC generator + SVG import/sanitiser
  library/official.ts     Standard + EIM Library loader (BASE_URL/library/manifest.json, non-blocking)
  library/symbolCheck.ts  DOM-free validator shared by the app and scripts/library.mts
  library/symbolFiles.ts  .symbol.json / .library.json formats, conflict planning
  store/            Zustand store: document, history, view, tool state, settings
  export/           PNG (canvas raster of scene SVG) and SVG export
  persistence/      .schematic.json (de)serialization, autosave, file open/save
  import/ltspice/   LTspice .asc import: asc.ts (parser), symbols.ts (verified pin maps),
                    convert.ts (→ SchematicDoc + report), connectivity.ts (source vs native nets)
  components/       React UI: toolbar, sidebar, statusbar, dialogs
```

Key separations:
- **Document** (`SchematicDoc`) is immutable data. Every edit produces a new doc; history stores whole doc
  snapshots (`commit`). Drags update the doc transiently and commit once at the end.
- **Geometry is pure** and unit-tested. No DOM access in `editor/geometry` or `editor/tools`.
- **Rendering is a pure function** (`renderScene`) returning an SVG string. The editor injects it; export
  wraps it in a standalone `<svg>`. Editor-only decoration (selection, hover, anchors) lives in the overlay.

## Coordinate system & units

- World units: 1 unit = 1 CSS px at 100 % zoom. `GRID = 10` units. All pins sit on multiples of 10.
- Screen ↔ world only via `editor/geometry/view.ts` (`screenToWorld`, `worldToScreen`, `zoomAt`).
- Component orientation = `rotation` (0/90/180/270, **counter-clockwise**, screen y-down) + `mirror`
  (local x → −x, applied before rotation). Use `orientPoint` / `orientTransform` — never hand-roll.
  World mirror operations are composed in `orientation.ts` (`mirrorX`, `mirrorY`).
- Label positions are stored in symbol-local coordinates so they follow rotation; text is always drawn
  upright (anchor chosen from the rotated direction).

## Conventions

- TypeScript strict. No `any` unless interfacing with the DOM/untyped JSON (then narrow immediately).
- Symbols are data (`SymbolDef`), never special-cased in the engine. Add a symbol = add a def.
- Symbol body markup uses `currentColor` for strokes/solid fills so themes apply globally.
- Per-instance colour (LEDs) is data, not a special case: a symbol with `colorBody` (tokens
  `{{accent}}`, `{{edge}}`) is rendered from a per-colour `<defs>` variant when the instance has `color`.
- Generated ICs keep their `IcSpec` on the SymbolDef (`ic`); pin ids are stable so `swapSymbol` can
  carry wires to moved pins. Older IC symbols without `ic` are reconstructed by `icSpecFromSymbol`.
- Stroke widths: symbol 1.5, wire 1.5, junction r = 3, text 10 (ref/value), pin text 7.
- Wire colour is optional data (`Wire.color`, #rrggbb). New segments derived from a wire (splits,
  elbows) must inherit it (`wireLike`, spread `...w`); collinear merge requires `sameWireColor`.
  Colour never influences junction detection, snapping or connectivity. Dot colour = shared
  branch colour, else theme (`dotColor`).
- Instance size is `ComponentInstance.scale`, applied inside `orientPoint`/`orientTransform`
  (scale first). Never scale pins by hand; resize with `scaleComponents` so wires follow.
- Symbol body element ids are scoped per definition in `symbolDef` (`scopeSvgIds`); do not render
  a body without going through it.
- Annotation shapes (`doc.shapes`, `editor/geometry/shapes.ts`, `renderer/shapeRender.ts`) are
  graphics only: never add them to anchors, junction detection, wire snapping or connectivity.
  Stacking: `layer` 'back' draws before the circuit, 'front' after; array order within a layer.
  `restack` treats the circuit as one token (shapes never interleave with circuit objects). Hit order: front shapes (topmost first) → circuit →
  back shapes; unfilled shapes hit on their outline only. Box shapes rotate clockwise in degrees
  about their centre; lines store start (x, y) and end (x + w, y + h). Untrusted shape JSON goes
  through `parseShape`. `doc.shapes` may be missing in data from older code paths: use `?? []`.
- Inserted images (v0.9.3, `editor/images/`) are box shapes (`type: 'image'`, layer 'front' by
  default) with `image = { asset, crop?, opacity? }`; the data lives once per document in
  `doc.images` under a content key (`imageKey`), so copies share it. `store.commit` runs
  `pruneImages` (after `pruneMounts`); the clipboard carries the assets it needs. Never put images in
  My Library. PNG is kept byte for byte (size from its header, never from the file); SVG is
  sanitised on load and again in `parseImages`, ids scoped `img-<shapeId>-` at render time. The
  editor draws PNGs from cached object URLs (`SceneOptions.imageHref`, `images/imageUrls.ts`);
  exports never pass it and keep self-contained data URLs. Crop
  is in image units and non-destructive: the shape draws a nested `<svg viewBox=crop>`;
  `withCrop` changes it while keeping every visible point fixed in the world (rotation and size
  included). The crop tool (`tool.kind 'crop'`) shows the whole image transiently and commits one
  step with the document from before (`orig`); autosave skips it. Limits: `MAX_PNG_BYTES`,
  `MAX_SVG_CHARS`, `MAX_DOC_IMAGE_BYTES`, `MAX_IMAGE_SIDE`; failures are user-readable messages.
- Math equations are box shapes (`type: 'equation'`, `editor/math/`). They store the LaTeX
  source, colour and the rendered geometry (`equation.svg` + `vb`, 1 em = 1000 units); the box
  scales it (font size = w / vb.w × 1000, `lockAspect`). Rendering and export use only the stored
  geometry: MathJax (`mathjaxRender.ts`, TeX `base` + `ams` only, `fontCache: 'none'`) is imported
  dynamically by `EquationDialog` and must never be imported statically. Geometry is sanitised
  when rendered and again in `parseShape`; ids are scoped per shape at render time.
- Placing (`placeAt`, drop, ghost) resolves symbols with `placeSym` (library first), never
  `getSym` (document first). `addComponent` adopts the library definition of an official symbol
  (`adoptLibrarySymbol`): an older embedded copy still in use is renamed `<id>--earlier` (then
  `-2` …) with its components re-pointed. Paste never overwrites a different definition
  (`freeSymbolId`); `sameSymbolDef` ignores id / official / library.
- Libraries: Standard Library = built-ins + official (`official: true`, runtime only, stripped by
  `portableSymbol`, never parsed from files). EIM Library = official symbols whose manifest path
  starts with `eim/` (`library: 'eim'`, runtime only like `official`); one manifest serves both.
  My Library may never hold a built-in/official id
  (`saveCustomSymbol` refuses; `isProtectedId`). Untrusted symbol JSON: `checkSymbol` (reject) then
  `parseSymbolDef` (sanitise). Manifest paths go through `checkLibraryPath`.
- EIM instruments (MEGO, VEGO, Zoolark) are data: `SymbolDef.instrument` (type, display rect, mode
  `layers`, text `fields`) + per-instance `ComponentInstance.config` (parsed by
  `parseInstrumentConfig`; defaults in `DEFAULT_CONFIG`, so a missing config is valid). Display
  content is drawn inside the component's `orientTransform` group (moves/rotates/scales with the
  product; text un-mirrored), in fixed colours, never themed. Values are illustrative: no
  simulation. Only screens in use go into `<defs>`. Terminal artwork lives in `instrument.terminals`
  and is drawn after the illustration; `config.opacity` (0–100, stored only when not 100) wraps the
  body, layer and display in one `<g opacity>` and never the terminals, labels or wires. The symbol files are generated from the original
  SVGs by `scripts/eim-instruments.mts` (MEGO, VEGO, Zoolark in `eim/instruments/`, MEGO Dual in
  `eim/circuit-modules/`); never edit those SVGs. Plain-SVG artwork is wrapped in a group that
  restores SVG defaults (fill #000, stroke none), because `symbolDef` sets fill none /
  stroke currentColor. MEGO Dual (`mego-dual`, category Circuit Modules): signed
  `positiveVoltage` ≥ 0 / `negativeVoltage` ≤ 0; a wrong sign is invalid, never flipped.
- EIM products (v0.9.2): one terminal colour standard (power #dc2626, GND #111111 with a light
  outline, signal #16a34a, analog / CH1 #f2c94c, CH2 #27c7d9, WAV #8b5a2b, negative blue); every
  contact has its own stable anchor and its dot is drawn on the anchor. Anchors on the grid within
  0.5 units of the contact, except a second connector with a different pitch (exact position, as
  the board header columns). MEGO: four terminals on the bottom edge, ids `terminal-1`…`4`
  (R / B / R / B); its installation orientation is rotation 90 at x = first rail column − 100,
  reading red, black, red, black top to bottom: red on TN / BN, black on TP / BP (as requested;
  the board's rail markings are not taken into account). VEGO: modes A / mA / V / Ω / °C; `VEGO_LAYERS`
  maps the mode to a selector layer, `fields.unit` / `fields.reading` place the LCD text (old
  definitions without them use the old layout). Zoolark: 12 header pins; legacy ids `wav`,
  `ch1`, `ch2`, `gnd` (= GND in the WAV row) kept. Circuit modules (R2R DAC, Rotary
  Encoder, Speaker) are instrument type `module` (no settings, no display) generated by
  `scripts/eim-modules.mts`. Projects embed official definitions (`doc.symbols`), so old
  projects keep old artwork and anchors: keep the renderer's fallbacks for old definitions
  (portrait MEGO display, VEGO without fields / layers) and never migrate anchors.
- EIM development boards are instruments of type `board` (no display): STEPico / STEPFPGA, each a
  Board View (artwork turned clockwise, pitch 10, indicators in `terminals`) and a Block Diagram
  (IC generator output, pin lines moved into `terminals`). Both come from ONE pin map,
  `src/library/eim/boards.ts`, via `scripts/eim-boards.mts`; anchors are `pin-1`…`pin-40`
  (1–20 left top→bottom, 40–21 right top→bottom). Pin label visibility: body texts with
  `role` 'pin-name' / 'pin-number' are filtered by `config.showPinNames` / `showPinNumbers`
  (defaults `instrument.pinLabels`) in `componentBodyTexts`; `solo` is the position used when the
  partner label is hidden. Indicator colours are graphics only: never on wires or connectivity.
- LTspice import (`src/import/ltspice`, More menu → Import LTspice) is a one-way converter to
  ordinary native data: built-in symbols only (`doc.symbols` stays `{}`), wires, `gnd`, labels,
  texts and back-layer shapes. Pure and DOM-free; never evaluates SPICE, never reads `.asy` or
  model files. LTspice orientation: Rn = n × 90° clockwise, Mn = Rn then x → −x (`ltTransform`).
  A symbol is mapped only through an explicit `LtMapping` in `symbols.ts` whose pins were verified
  against real files; anything else becomes a placeholder text box and is reported, never
  substituted by a look-alike. Resistors always map to the zigzag `resistor_us`. `convert.ts`
  scales by `LT_SCALE` (1.25), bridges native pins to LTspice pin positions with lead wires, then
  compares the native partition (EIM junction rules) with the source partition (LTspice rules:
  any end, pin or flag on a wire connects; crossings do not) and repairs placements; any
  remaining difference is reported as unresolved and makes the import partial. Layout
  compaction (`compact.ts`, default 'compact', option 'original' / 'strong') runs last: 1-D
  constraint compaction per axis (y then x) that only shrinks gaps between objects facing each
  other, keeps their order, keeps rows / columns aligned, never lengthens a wire and moves in whole
  grid steps. Keep it order-preserving (that is what guarantees connectivity); the importer
  re-checks the nets after it and falls back to the original spacing on any difference. Directives import
  only as text and only when the option is ticked. Fixtures: `fixtures/synthetic` (hand-written)
  and `fixtures/real` (unmodified MIT-licensed files, attribution in `fixtures/README.md`).
- No Connect markers (`doc.noConnects`, `editor/tools/noConnect.ts`) are graphics only, stored as
  `{ id, component, pin }`; their position is always computed from the pin (`localToWorld`), so
  transforms need no special handling. `store.commit` runs `pruneNoConnects`: markers whose part or
  pin is gone, whose pin is now attached (wire end, another pin or a label there) or duplicates are
  dropped in the same history step; markers on unresolved symbols are kept. Never remove wires for
  a marker, and never use markers for connectivity, junctions or snapping. `doc.noConnects` may be
  missing: use `?? []`; files write it only when non-empty. `X` (`A.xKey`): selection / place /
  move → mirror; else a hovered marker → remove; else a pin within 8 screen px → toggle; else
  mirror the hovered object.
- Region export (`ExportOptions.region`, `buildRegionSvg` in `export/exporters.ts`): viewBox =
  region ± padding, one `<clipPath id="eim-export-region">` (`REGION_CLIP_ID`) of exactly the region
  around the whole scene, objects fully outside dropped by `docInRegion`. PNG rasterises the same
  SVG. The region tool (`tool.kind 'region'`, `editor/tools/region.ts`) only edits the session
  `exportRegion`: it never changes the document or history, and only Enter / Esc / zoom keys work.
- Standard Library development boards / display modules (v0.9.3: Arduino Uno R3,
  ESP32-S3-DevKitC-1, XIAO ESP32S3, SSD1306, ST7789): ONE pin map, `src/library/devboards/pinmaps.ts`
  (contact centres read from the supplied artwork in `public/library/symbols/other/`, never edited),
  generated by `scripts/std-boards.mts` into `symbols/development-boards/` and
  `symbols/display-modules/`: a Board View (artwork as authored, pitch 25.4 → 10 units, instrument
  type `board`, names hidden) and a Block Diagram (IC generator, names shown) with the same anchor
  ids. Anchors are the exact contact centres (off-grid where the artwork is), dots drawn on them.
  No `mountPins` (header rows are not a whole number of pitches apart): attach is manual only.
  Never substitute pin maps (e.g. XIAO ESP32-C6 for S3); ST7789 is SPI.
- Breadboard Library (v0.9.0, `src/library/breadboard`): ONE pitch, `BREADBOARD_PITCH_MM` = 2.54 =
  `PITCH` 10 units = GRID. Boards (`physical.kind 'breadboard'`, `bb-half-400` / `bb-full-830`)
  expose every hole as a pin anchor (ids `A1`…`J63`, `TN`/`TP`/`BN`/`BP` + column), generated
  from `breadboardLayout`, the single source of hole positions and artwork. Physical parts
  (`physical.kind 'part'`, ids `bb-*`) have one fixed footprint each; the Generic DIP is
  `bb-dip-N` (N = 4…20, only DIP-8 listed, others via `swapSymbol`), pin 1 at the origin, no
  chip-specific pin data. Built-in only (`BUILTIN_BY_ID`), never in `BUILTIN_SYMBOLS`. Artwork is
  original: Fritzing (CC BY-SA) was a geometric reference only, see THIRD_PARTY_ASSETS.md; never
  copy its SVGs. Resistor bands come from `resistorBands(value)` (null = draw none).
  Per-instance part settings live in `ComponentInstance.config` (`physicalConfig`,
  `hasPhysicalConfig`): `physical.slider` + `config.switchPosition` ('left' | 'right', default
  left) draws the slide switch knob; `physical.pinLabels` + `config.showPinNames` (default hidden)
  prints pin letters (MOSFET G / D / S). Both are drawn in `physicalOverlay`.
- Attachment (`editor/tools/breadboard.ts`): `ComponentInstance.mount = { board, hole }` (hole of
  the first footprint pin); `hole` absent = an explicit attachment (`attachParts`, only
  `isAttachable`: product illustrations of type board / module / mego-dual, i.e. development Board
  Views, circuit and display modules, MEGO Dual; never block diagrams or MEGO / VEGO / Zoolark),
  never seated, never created automatically, left alone by `settleMounts`; attaching to another
  board changes it. `Shape.mount` / `TextItem.mount` = board id (explicit Attach only, never from overlap).
  A part seats only when every pin of its insertion footprint is exactly on a hole of one board
  (`boardFit` / `seatedOn` via `mountPinPositions`), at scale 1 on an unscaled board. The
  footprint is `instrument.mountPins` (v0.9.3; validated to lie on the 10-unit lattice, written by
  the generator only for rows drawn at the 2.54 mm pitch, e.g. the R2R DAC's bottom eleven) or, without
  it, every pin. Never add `mountPins` for an unverified connector. `store.commit` runs `pruneMounts` after `pruneNoConnects`;
  placing / moving calls `settleMounts`. Mountable = physical parts, MEGO, MEGO Dual and illustrations
  with `mountPins`. `withAssemblies`
  expands a board to its mounted parts, attached annotations and wires with both ends on the
  assembly; rotating an assembly uses `rubberBand` so outside wires follow. Boards refuse mirror.
  Breadboard holes count as `holes` (not `pins`) in junction detection: they make a wire end
  attached but never add a branch, so no dots on boards. Boards are always drawn first, below
  the layer band. Geometry only: no strips, nets or electrical rules.
- Layer order (v0.9.2, `editor/geometry/layerOrder.ts`): drawing order is back shapes →
  breadboards → the layer band → junction dots / No Connect markers → front shapes. The band holds
  every other component, every wire (schematic lines and jumper runs) and every text, sorted by
  `compareKeys`: optional `z` (default component 0, wire 1, text 2), then that rank, then array
  index, so by default wires sit above part artwork. `reorderLayers` (right-click → Layer Order,
  `A.stack`) acts on whole units: a component, a text, or a wire path (`wirePaths`: segments
  joined where exactly two ends meet; a jumper run is drawn at its topmost segment's key). It
  writes z = position − count on every band object, so later objects (no z) appear on top.
  Breadboards never get layer commands. `z` is graphics only: never use it for hit testing,
  snapping, junctions, connectivity, mounts or assemblies. Splits / copies keep it (spread).
- Jumper wires are ordinary wires with `style: 'jumper'` and optional `width` (1.5–8), `radius`
  (0–40), `capA` / `capB` (`WireEnd`: bare, male, female, clip; none = absent).
  `renderer/jumperRender.ts` joins segments into runs where exactly two jumper ends of the same
  style meet and draws one rounded path; connectors are drawn with the contact at the wire end.
  Splits keep `capA` on the first piece and `capB` on the last; merges need `sameWireStyle`.
  No junction dots where a jumper is involved. Style edits go through `editor/tools/wireStyle.ts`
  (whole drawn path).
- Continuous jumper drawing (v0.9.4, `continuousJumper` in `actions.ts`): `jumperMode`
  'quick' | 'continuous' (prefs, with `jumperRoute` default 'curve' and `angleSnap`) applies to
  jumper wires only. Continuous: clicks only add points (`tool.steps` records each click for
  Backspace), double-click (`onDoubleClick`) / Enter finish, Esc discards. Orthogonal continuous
  jumpers commit with `commitContinuousOrtho` (split other wires at the two outer ends only).
  Schematic wires and Quick connect keep `wireClick`'s original path unchanged.
- Flexible jumpers (v0.9.3, `editor/geometry/jumperPath.ts`): `route` 'angled' | 'curve' (absent =
  orthogonal, as before) makes a jumper ONE wire from `a` through `via` (≤ `MAX_BEND_POINTS`) to `b`;
  a curve is Catmull-Rom through the points, drawn as cubic Béziers. They connect only at their two
  ends: `inWireInterior` / `connectableDistance` ignore their legs, they never split, merge or
  join runs / layer paths / style chains with other wires. Moves: `stretchWires` moves only the
  attached end (bend points stay; both ends moving together = whole wire); never add elbows to
  them. Every transform goes through `mapWire` (ends, bend points and manual angles). `angleA` /
  `angleB` (degrees CCW from +x, the direction the connector points into its contact; absent =
  Auto) turn the connector about its contact; they travel with `capA` / `capB` on splits and
  merges. Hit testing, bounds, box select and region export use `wireCenterline` / `wireRect`.
  Bend handles (tool `bend`) exist only in the overlay, for one selected flexible wire.
- Stretchable leads (v0.9.4, `editor/geometry/leads.ts`, `editor/tools/leads.ts`): parts with
  `physical.leads` (resistor, diode, ceramic / electrolytic capacitor, LED, TO-92, axial / radial
  inductor, battery pack, Zener only; never DIP,
  boards, headers, modules, instruments or schematic symbols) draw their leads from that data,
  not from `body`. `ComponentInstance.leads` = moved tips in symbol-local coordinates, stored only
  when not the default. Pin positions always go through `instancePins` / `pinWorldPositions`
  (never `sym.pins` for world positions). `setLeadTips` rubber-bands wires (a wire end on a
  board hole stays), then `settleMounts`. The body never stretches. Tool `leads` (B) is
  overlay-only; tips snap to `holeUnder` holes, else the grid (Alt: free).
- Smart snap (v0.9.4, `editor/geometry/smartSnap.ts`) for ordinary wire drawing only: pins →
  wire ends / junctions → point on a wire → H/V alignment → grid → free, radii in screen px.
  Alignment is visual (dashed `guides` in the store, overlay only, never saved or exported)
  and never connects. `routePosture` (threshold + hysteresis) sets the elbow; `cleanWirePath`
  cleans only a freshly drawn path and is used only if the touched pins / ends / junctions are
  unchanged. Flexible jumpers: never aligned, cleaned or re-postured.
- Junction dots are drawn inside the layer band at `dotLayerKey` (highest wire key, after
  everything with that z and rank), so they are occluded with their wires; a dot without wires
  stays on top. `junctionDots` output is unchanged (`junctionDotsWithWires` adds the wires).
- Block Diagram bodies are filled white (`IcSpec.fill` → `BLOCK_FILL` on the generator's body
  rect; generic modules carry it in their JSON). Never fill ordinary ICs, schematic symbols or
  Board Views; regenerate with `scripts/std-boards.mts` / `scripts/eim-boards.mts`.
- Text box layout (v0.9.4, `editor/text/textLayout.ts`): `ShapeText.layout` 'wrap' | 'fit' |
  'manual' (absent = manual = the pre-v0.9.4 drawing, byte for byte), `valign` (absent =
  middle), `padding` (absent = 4), `font`. `layoutTextBox` is the one layout for the canvas and
  exports; visual line breaks are never stored. Width comes from `measureText`: the app installs
  a canvas measurer at start-up, tests use the deterministic `approxMeasure`. Fit only shrinks.
  Overflowing wrap / fit text is never clipped: editor marker + `textOverflowRect` in bounds.
- MEGO output voltage is 3–24 V (`MEGO_MIN_V` / `MEGO_MAX_V`): out-of-range input is an error,
  never applied or clamped; an unchanged out-of-range value from an old project stays valid.
  VEGO readings are four digits (`vegoReading`): sign and point take no cell, Ω picks Ω / kΩ / MΩ
  after rounding, 'over' → OL. Do not change MEGO artwork, terminals or placement.
- Auto wire type (v0.9.4, `editor/tools/wireType.ts`): store `wireType` 'auto' | 'schematic' |
  'jumper'; Auto classifies the start anchor (`startKind`: hole / physical / product → jumper;
  symbol / block / label / junction / empty → schematic) once per wire and locks it.
- Connector alignment (V2.1.11, `jumperShape`): at an end with a connector the visible wire leaves
  the rear centre (contact − dir × `CONNECTOR_BACK`, the artwork's back edge) along the axis.
  Curves start there with the tangent on the axis (hidden piece contact side → rear first);
  polylines whose first leg turns inside the body get a straight run to BACK + radius, then a jog.
  Ends already straight keep the exact old `roundedPath` output. Contacts never move. Checks:
  `connectorAlign.test.ts`, `e2e/connector-align.mjs`.
- Auto connector ends (V2.1.10, `editor/tools/autoEnds.ts`): store `jumperEnds` 'auto' | 'none'
  (prefs). Auto flags a drawn jumper `Wire.autoEnds` (`markAutoEnds` in `commitDrawnWire`);
  `store.commit` runs `keepManualEnds` (a cap changed with both ends unmoved = manual: flag dropped)
  then `applyAutoEnds` (runs whose wires are all flagged). Per END, never by drawing direction:
  VEGO / Zoolark (`instrument.type`) → female; hole → clip to VEGO, male to Zoolark / hole; else
  (MEGO, MEGO Dual, modules, open) none. The wire dialog clears the flag when a connector is chosen.
  Never flag example or importer wires; caps stay graphics only.
- Align & Distribute (`editor/tools/align.ts`, `alignDoc`): units = shapes, plain texts, unmounted
  components, breadboards with their assemblies; mounted items and labels are skipped. Uses the
  geometric `shapeBox` (not stroke-inflated `shapeBounds`). Never resizes components.
- Smart Guides (`editor/geometry/objectGuides.ts`): overlay-only `guides` (kind align / gap /
  size); circuit items snap to them only with grid snap off; Alt bypasses. Never exported.
- Pin guides (v0.9.9, `editor/geometry/pinGuides.ts`): schematic symbols and Block Diagrams
  (`symbolWireKind` symbol / block) align by `pinWorldPositions`, never by artwork boxes, when
  placing (`placeSnap`), moving, dragging and duplicating (`guideDelta`). Grid Snap off: snap
  within `GUIDE_PX` screen px with a held lock (`PIN_RELEASE`); Grid Snap on or a pin already
  locked onto an anchor: exact guides only. Never connects, never applies to breadboard parts.
- Pin Header / Connector (v0.9.9, `library/builtin/pinHeader.ts`): ONE generator, built-in
  variants `pin_header_<rows>x<n>` (1–2 rows, 1–20 per row; only 1x4 listed). Pin id = pin
  number (double row: odd left, even right), so `swapSymbol` keeps wires. Names per instance
  (`config.pinNames`, index = number − 1, filled into empty 'pin-name' texts with `pin` by
  `componentBodyTexts`); `config.showPinNumbers` false hides numbers. `conn_2` / `pin_header`
  are `LEGACY_SYMBOLS`: resolvable, never listed, same pin positions as 1x2 / 1x4.
- Graphics & Icons (`editor/graphics/`): box shapes `type: 'graphic'` with `graphic.template`
  (id from `GRAPHIC_BY_ID`); artwork is original and parameterised, rendered by `shapeRender`.
  Gallery is a toolbar popup (`components/toolbar/GraphicsGallery.tsx`), not the sidebar. Step
  numbers (`stepAuto` / `stepNext`) advance only on a committed marker placement.
  v0.9.5: the painted artwork of a graphic equals its box (bounds, hit area, guides, exports use
  the box; no stroke padding). Stroke arrows are a spine ending at the head tip, fitted to the
  box (`graphics/arrowPath.ts`, `fitArrow`); never place a head by a fixed direction. Templates
  with an outline on the box edge set `edge` (drawn inset by half the outline via
  `drawTemplate`). Rotation handle (`tool.kind 'rotate'`, overlay only) exists for graphics
  only (`hasRotateHandle`); Shift = 15° steps.
  V2.1.1 Educational Illustration Library (`graphics/eduIcons.ts`, pure data, type-only imports):
  40 icons in Hand Gestures / Operation & Motion / Assembly & Tools / Physical Stimuli / Human &
  Biomedical (after Science & Technology), drawn by the same `ic()` / `icon()` 24 grid. Ids are
  saved in projects: never rename. Earlier templates must render byte-identically
  (`OLD_IDS_HASH` in `eduIcons.test.ts`). Tabler-derived geometry (MIT) only for the ids in
  `TABLER_DERIVED` (notice in THIRD_PARTY_ASSETS.md); hands and lab actions are original. No
  `<text>`, `<image>`, links or scripts in icon bodies. Graphic artwork is never mirrored
  (`mirrorShape` moves / re-angles the box only).
- Sensors & Modules (v0.9.4): MicroSD Card Module (SPI, 6-pin row, `seat: true`) and ESP-01S
  (ESP8266, 2 × 4, attach only) are dev-board products in `devboards/pinmaps.ts` (`artDir`
  'sensors-modules'); source SVGs in `public/library/symbols/sensors-modules/` are never edited.
  v0.9.10: MPU6050 (8-pin row as printed, `seat: true`) and AD9833 (right-angle header SFY / CLK /
  DAT / GND / VCC at the centre of each exposed gold pin, `edge: 'right'` = horizontal names right
  of the artwork; MCLK / VOUT SMA centre pins; attach only).
  v0.9.12: contacts are PHYSICAL connection points: the outer tip of a protruding header pin
  (AD8232 / AD8221 legs, AD9833 right-angle pins), else the pad / socket centre; tested against
  the artwork geometry (`devBoards.test.ts`, `e2e/module-qa.mjs`). Moving anchors changes only
  new placements: projects keep their embedded definitions (old ones become `--earlier` when the
  module is placed again). MAX30102 (2 × 4 through-hole pads, pitch 40, attach only, `gnd` /
  `gnd-2`).
  v0.9.11: HC-SR04, AD8232 ECG and AD8221 EMG (Standard Library, no EIM branding; mm-unit
  artwork with `pitch: 2.54`, contact = header housing rect centre). `seat` rows may have gaps
  of whole pitches (AD8221 3 + 2). Contact group `negative` (#2563eb) for negative supplies.
- EIM Logos (v0.9.10, graphics category 'EIM Logos', `graphics/eimLogos.ts`): the mark is the
  path of `public/logoOnly.svg` (fill = shape fill); the wordmark is `public/logo-blue-01.png`
  embedded byte for byte as a data URL. Tests compare both with the files; regenerate if they change.
- Table Object (v0.9.6, `editor/table/`): ONE implementation for blank tables (toolbar Insert
  Table) and Component Lists: box shape `type: 'table'` (`Shape.table`; border = shape stroke,
  background = fill), graphics only like other shapes. `table.ts` is pure (layout, drawing, every
  content edit, sort, search, CSV, cell hit test); `tableActions.ts` is the store side. All rows share
  one height (h / (rows + 1)); column widths are relative. In-place editing (`tableEdit`, overlay
  input `TableCellEditor`) is session-only. Never give the BOM its own table code.
- Component List / BOM (`editor/bom/`): `bom.ts` is pure (reads component data only, never
  guesses; power symbols excluded; view = physical if `sym.physical` or an illustration).
  `table.bom` = source (scope, ids, options). Generated rows carry `src` (source ids) and `gen`
  (generated value per keyed column; a cell differing from it was edited by hand); section rows
  carry `view`. Refresh matches rows by shared source ids and updates in place: rows without `src`
  (manual) and columns without `key` (custom) are kept, row order kept; a hand edit stands while
  its generated value is unchanged, else it is a conflict the UI confirms (`bom-refresh`). Never
  regenerate automatically. Paste remaps `bom.ids` / row `src`. Untrusted table JSON goes through
  `parseTable`.
- Layout (v0.9.7; V2.0.1 sizes are interface units): toolbar 48 (52 px before V2.0.1) / buttons 38 from 1000 units (compact below), status
  bar 32 px. The library width is a browser preference (`schematic-lite:sidebar-width`, 200–520 px,
  default 300 since v0.9.8), never stored in projects; the canvas size comes only from its
  ResizeObserver, so resizing the library never changes the view or the drawing. Library Display
  Size (v0.9.8, `LIBRARY_SIZES` in `Sidebar.tsx`, key `schematic-lite:library-size`, absent =
  standard): icon / name px and grid column minimum; Standard and Large give 3 columns at 300 px.
  Tile size is sidebar-only: never touch canvas, symbol or export geometry for it.
- Interface Scale (V2.0.1, `src/ui/scale.ts`): ONE CSS variable `--ui` = automatic base (CSS
  viewport width, which already includes OS scaling and browser zoom: < 1440 → 1, < 1800 → 1.075,
  else 1.15; never DPR or screen resolution) × the user's choice (`UI_SCALES` 80 … 200 %, More
  menu, key `schematic-lite:ui-scale`, absent = 100 %). Applied with CSS `zoom` through the classes
  `ui-zoom` / `ui-layer` (panels over the canvas) to every interface region: toolbar (an
  `@container`, so its breakpoints are `@min-[…]` container queries in interface units), library,
  status bar, explanation, simulation / waveform / compare panels, dialogs (`Modal`), menus,
  toasts, embed bar. NEVER zoom the canvas or anything drawn in world coordinates: Canvas Zoom
  stays the only drawing scale. Inside a zoomed region: lengths are interface units; pointer
  deltas are visual px (divide by the zoom: `startResize`, `plotUnits`); viewport units need
  `calc(Nvh / var(--ui))`; a portal on `<body>` is unzoomed (add `ui-zoom` and convert insets, as
  `TileMenu`; the status bar clips its content, so its popups are portals too: `GridSettings`,
  `placeGridPanel`, checked by `e2e/grid-dropdown.mjs`), and a visual-px overlay (guide `Highlight`) must be portalled out of a zoomed panel.
  Screen-sized canvas decoration that is UI (probe tags) uses `zoom / --ui`. Embeds use the base
  only and never touch storage. Native `title` tooltips are drawn by the browser and do not scale.
- Workspace layout (V2.0.1, `src/ui/workspace.ts`): panel sizes in interface units, local
  preferences only (library keeps `schematic-lite:sidebar-width`; explanation / sim / waves in
  `schematic-lite:workspace`), never in projects, share links, embeds or history. `Divider`
  (drag, double-click = default, arrow keys); More → Reset Workspace Layout. `clampPanel`: limits
  `PANEL_LIMITS`, room left for the canvas, proportional caps when the window is under 1200
  interface units. `useSimLayout`: the waveform viewer beside the results panel, or stacked (full
  width, results panel above) when the canvas area is narrow; `FitOnRun` fits into the free area.
- Lesson Recorder (V2.1, `src/recorder/`, docs/v2/LESSON_RECORDER.md): records THIS tab only
  (`displaySurface` 'browser' + Region Capture `cropTo` self-check, Capture Handle fallback;
  anything else is refused and its tracks stopped). Never locks editing and never touches the
  document, history, simulation or exports; its dialogs ('recorder' / 'recording') exist only
  before / after a recording. Video goes through `frameWorker.ts` (one size fixed by the first
  frame, every frame drawn through the canvas: H.264 breaks on size or format changes). Format
  order in `capabilities.ts`: MP4 `avc3` first, then `avc1`, then WebM; the extension follows the
  actual container (never rename WebM). `mp4.ts` writes the duration into the fragmented MP4
  header in place. Chunks go to OPFS through `storageWorker.ts` (sync access handle); one stored
  recording, recovery after reload, Web Lock while recording. Mic only while switched on; every
  track stopped at the end. Microphone alone at 100 % recorded directly; tab sound always goes
  through the Web Audio mix (recorded directly its start was sometimes late, making the whole sound
  track 0.1–0.24 s early); the mix is about 0.1 s late, measured, and cannot be compensated
  (MediaRecorder stamps frames itself). Not offered in embeds or frames. Settings key
  `recorder` (local only). Browser checks: `e2e/recorder.mjs` (suites basic, resize, sync,
  sync-mix, othertab, lessons, long:<min>; headed Edge, `REC_BROWSER=chrome`).
- Keep dependencies minimal: React, Zustand, Tailwind, and MathJax (loaded lazily, equations only). No backend.

## V2: simulation and Virtual Lab (branch `develop/v2` only, not released)

Design: `docs/v2/SIMULATION_DESIGN.md` (approved, decisions in §17). V2 never merges into `main` or
deploys without the owner's approval. Design Mode must stay exactly V1: `src/regression/v1Golden.test.ts`
requires every export of the example / review / LTspice fixtures to be byte-identical to v1.0.0
(regenerate `v1-golden.json` only from a V1 commit, never to make a V2 change pass). Owner-approved exceptions only (V2.1.11 connector alignment, 18 hashes): update just those hashes, list them in `APPROVED_EXCEPTIONS` with their exact visual difference; the v1.0.0 baseline stays in `v1-golden-v1.0.0.json` and must match everything else.

- Electrical connectivity (Milestone 1, `src/sim/netlist/`): ONE core (`extractNetlist`, union-find
  over coincident points) with rule modules (`schematicRules` now, physical breadboard rules in M5).
  It follows the editor's complete rules, not only where a dot is drawn: a wire end joins every wire
  end, wire passing through, pin, label and junction at its point (two branches connect too);
  crossings without an end never connect; a pin inside a wire with no end there is NOT connected
  (diagnostic); pins touching pins connect; labels join by exact, case-sensitive text (and attach to
  a wire passing through their anchor); power symbols name their net by value and supply nothing;
  `gnd` / GND = ground. Colour, style, z, NC markers, shapes and texts are never electrical.
  Invariant tests tie it to `endpointInfo` / `danglingEnds`: keep them passing.
- Identity: a terminal is (component id, pin id); net indices belong to one extraction; net keys are
  deterministic (name, else `N(<ref>.<pin>)`). Highlights / probes anchor to object ids
  (`NetAnchor`), never to net indices.
- Net highlight (`` ` ``, KiCad style; Esc clears) and the Connections panel (More menu) are session
  state (`netHighlight`, `connectionsOpen`) drawn in `NetOverlay`: never in `renderScene`, the
  document, history, autosave or exports.
- Priorities (design §20): generic schematic simulation first (ideal sources, passives, probes,
  generic waveform viewer; DC in M2, transient in M3), independent of MEGO / VEGO / Zoolark and the
  breadboard. Instruments come later as IDEALIZED functional models (ranges, terminals and
  interaction from the official documentation only; no internal circuitry, ripple, ADC error,
  fuses or other hardware non-idealities), built from generic elements, with basic educational
  warnings. Do not implement instruments before that milestone.
- Never guess: unsupported parts are reported and unknown part numbers / values are errors.
  Models declare `fidelity` 'ideal' or 'eim-instrument' (`src/sim/engine/interfaces.ts`).
- Persistent settings changed during simulation (MEGO voltage, VEGO mode, Zoolark settings, values,
  switch and potentiometer positions) are normal undoable document edits; button presses, instrument
  power, readings, LED brightness and waveforms are runtime state only.
- DC simulation (Milestone 2): `SymbolDef.sim` (`SimBinding`: model id + model terminal → pin id) is
  runtime data from code (`SIM_BINDINGS` in `builtin/symbols.ts`, `connector` for pin headers),
  stripped by `portableSymbol` and ignored by `sameSymbolDef`; `simBindingOf` falls back to the
  built-in definition with the same id and pins. Pipeline: `extractNetlist` → `compileDc`
  (`models/compile.ts`: values, clusters, topology checks, reference, primitives R / V / I / D) →
  `solveDc` (`engine/dc.ts`, dense MNA + Newton, in `worker/dcWorker.ts` via `solveAsync`) →
  `finishDc` (`analyze.ts`: readings, ratings). Error scope = a cluster of parts joined through
  nets other than GND (circuits sharing only GND are independent). Closed switches / inductors are
  `R_ON` (1 mΩ). Model parameters live in `models/catalog.ts`; never add a part number or colour
  without stated parameters, and never fall back to a default value (`parseValue` errors).
- Settings: `config.switchClosed` (SPST, default open), `config.switchThrow` '2' | '3' (SPDT,
  default 2), `config.wiper` 0–100 % from pin 1 (default 50): document data, undoable.
  Push buttons are pressed only while held (`useSim.pressed`).
- Probes (D17): `doc.probes` (`Probe`: voltage = component + pin [+ ref terminal], current =
  component; optional label / colour) are saved only when non-empty, parsed by `parseProbe`,
  pruned by `store.commit` (`pruneProbes`, after `pruneImages`). Values are never stored; hover
  readings are not data. `SimOverlay` / `SimPanel` / `SimChip` are editor UI only: never in
  `renderScene`, exports or autosave. Tool `probe` (toolbar) pins / unpins with each click.
- Simulation runtime: `sim/ui/simStore.ts` (`useSim`: running, result, pressed); it subscribes to
  the document while running and coalesces solves. Canvas hooks (`simPointerDown`, `simClick`,
  `release`) do nothing unless running, so Design Mode input is unchanged.
- Transient (Milestone 3): `doc.simSetup` (`SimSetup`: analysis 'dc' | 'tran', stop, maxStep, start
  'op' | 'zero'; absent = DC / automatic; `withSimSetup` drops defaults, `parseSimSetup` sanitises)
  is document data. Waveform sources (`vsource_sine` / `_square` / `_triangle` / `_pulse`, models
  vsine … vpulse) keep their settings in `config.wave` (`WaveConfig`, only non-default fields,
  `storedWave`); `resolveWave` validates (errors, never clamped). Engine: `engine/tran.ts`
  (`solveTran`: companion models through `newton(…, { reactive })`, TR with BE after corners, LTE
  step control, `circuitBreakpoints`); `transient.ts` (`simulateTran`, `finishTran`,
  `snapshotAt` = a DC-style `SimResult` at a time point so overlays / panel are unchanged,
  `probeTrace`, `measure`). Worker: `worker/tranWorker.ts` via `tranAsync` (cancel = terminate).
  Viewer: `ui/WaveViewer.tsx` + pure `ui/plot.ts`; cursors (`useSim.cursorA/B`, snapped to points),
  zoom and waveforms are session state; `Probe.hidden` (trace visibility) is document data.
  Frequency is shown only for signals that repeat (`repeats`): never a misleading number.
- DC groups tied to the reference only through capacitors are solved with charge-conservation rows
  (`DcCircuit.charge`, info `sim-cap-coupled`), applied only outside transient steps; genuinely
  underdetermined nets stay `sim-floating`. `Probe.tagOffset` (world units) is a saved display
  preference for the tag position (drag; double-click resets).
- Analog devices (Milestone 4, `engine/devices.ts`): elements `Q` / `M` / `OA` / `T` / `P` stamped
  generically (`deviceStamp`: terminal currents + Jacobian); series resistances, body diodes, the
  op-amp compensation C and the 555 divider are ordinary R / D / C elements from `compile.ts`.
  Newton accepts a solution only when every control voltage equals its linearisation point
  (`CTL_TOL`); keep the per-device step limits (pnjlim, Vgs, op-amp / 555 drive bounds). Models:
  BJT Gummel–Poon DC subset, MOSFET VDMOS square law, behavioural op-amp (GBW, slew, swing, current
  limits, Iq; only the `opamp_supply` symbol, the 3-pin op-amp stays unsupported), functional 555
  (latch `logic` held fixed per solve; DC fixed point → `sim-timer-dc` when it oscillates;
  transient locates each comparator crossing and retakes the step; a run with a 555 starts 'zero'
  by default). Parameters only in `models/catalog.ts` with a stated `source` (manufacturer SPICE
  models or datasheet typical values); never add a part number without them. States and ratings:
  `deviceReadings.ts` (`sim-rating` warnings, worst case over a run).
- EIM instruments (Milestone 5, design §24): idealized functional models bound by symbol id
  (`INSTRUMENT_BINDINGS` in `models/instruments.ts`; an `--earlier` copy binds too, only with every
  pin present). Ranges only from the official documents (MEGO 3–24 V / 6 W; VEGO jack labels
  600 V / 500 mA / 10 A; Zoolark TG491: generator 0.1 Hz–1 MHz, amplitude / offset ±4 V, scope
  1 MΩ, supplies). Out-of-range settings are errors, never clamped. MEGO power is runtime only
  (`useSim.off` → `SimRuntime.off`); voltage / VEGO mode / Zoolark settings are undoable edits
  (`setInstrument`). Live displays go through `SceneOptions.simLive` (editor only: exports never
  pass it, so they stay byte-identical); switch state artwork through `SceneOptions.simBody`
  (`SIM_STATE_BODIES`, only for unedited built-in bodies). Zoolark's scope screen
  (`ui/scopeScreen.ts`) is drawn over the official artwork (never edit the SVGs); its viewer rows
  (`scopeProbes`, ids `scope:`) are session only. DC / PWM pins of Zoolark are not simulated
  (warning).
- Breadboard simulation (Milestone 6, design §25): `physicalRules` (default after `schematicRules`)
  joins the holes of each strip by hole id (`breadboardStrip`: A–E / F–J of a column, each rail row
  over the whole board, as the Fritzing bus data of the boards our layout follows; EIM's own rail
  continuity still to confirm). Pins, lead tips, jumper ends and instrument contacts join a hole by
  coincidence; board holes never count as partners (a pin alone in a strip is unconnected).
  Breadboard parts map to the schematic models in `models/physical.ts` (`physicalModel`, used by
  `simBindingOf(sym, c)`): TO-92 / TO-220 / DIP-8 pinouts only from a datasheet per part number in
  the value, anything else `sim-unsupported`; never add a pinout without its source. Button legs
  across the channel are `ties` (R_ON); the slide switch is model `slide` (`config.switchPosition`).
  Equivalence pairs `examples/v2/29`–`35` (`breadboardPairs` in `examples/build.ts`) are
  compared by `src/sim/breadboard.test.ts` with the documented tolerances.
- LTspice reference (`scripts/ltspice-reference.mjs`): runs a locally installed LTspice in batch
  mode on netlists the script writes and stores only numbers in
  `src/sim/fixtures/ltspice-reference.json`. Never copy LTspice models, libraries or other
  proprietary files into the repository; regenerate the fixture only when a reference circuit
  changes.
- Verification (Milestone 7, `src/sim/verify/`): `compareViews` compares PARTITIONS of model
  terminals (`simBindingOf`; MEGO / Zoolark internal ties, button `ties`), never pin ids,
  positions or routing. Matching order: user `pairs` → same unique ref with a compatible kind →
  compatibility clusters scored value diff × 1000 + partition mismatch (ties = 'ambiguous' with
  `choices`; info when equivalent). Candidate maps per part: identity, swap for non-polar
  two-terminal parts (and the potentiometer ends, an info note), swap of LED / diode / zener /
  polar capacitor / BJT c↔e / MOSFET d↔s = one "reversed" error, SPST ↔ slide (common + one
  throw). Views of one document come from GEOMETRIC connectivity
  (`extractNetlist(doc, getSym, { names: false })`, `splitViews` / `viewsOf`; physical
  breadboard parts are always the build): labels and power symbols must never merge the views.
  `Regions` (selection ids) override the split, session only. Diagnostics get the views lazily
  (`DiagnosticInput.views`); one part per view is not a duplicate ref. `simCompare.ts`
  (`simulateAndCompare`): nodes / branches from the comparison, tolerances 1 mV / 1 µA + 0.5 %
  (transient relative to span; frequency 1 %, second half, only when periodic), status match /
  mismatch / unsupported / failed / nothing: never report an unsupported model or a failed run as
  a wiring mistake. Overlay `sim/ui/CompareOverlay.tsx` (editor only). Templates
  (`verify/experiments.ts`) are the examples/v2/29–36 pairs plus `examples/v2/verify/` builds
  (`verifyBuilds()` in `examples/build.ts`, written by `UPDATE_V2_EXAMPLES`), loaded lazily
  (`import.meta.glob`), `official: false`, labelled as practice; never mark one official without
  EIM material. Starting one opens an untitled copy; the reference stays the bundled original.
  `useCompare` (`sim/ui/compareUi.ts`: reference, regions, pairs, sim result) is session state
  only; loading another document drops it.
- Branding (V2): the interface name comes from `src/brand.ts` (`PRODUCT_NAME`, `PRODUCT_STAGE`,
  `TAGLINE`; build settings `VITE_PRODUCT_NAME` / `VITE_PRODUCT_STAGE`, index.html via the
  `brand-html` plugin in `vite.config.ts`). Never rename the file-format id, saved `app` field, export
  comments or storage keys for it. Browser storage keys go only through `storageKey` /
  `STORAGE_NS` (`persistence/storageKeys.ts`, default `schematic-lite`, `VITE_STORAGE_NS`).
- Battery packs (V2, `library/breadboard/battery.ts`): five fixed physical configurations
  `bb-battery-1aa` … `-4aa`, `-9v` (only `-2aa` listed; Properties swaps the symbol). Same pins at
  the same place in every configuration (pin 1 = red + lead tip at (0, 10), pin 2 = black − at the
  origin, matching the board rail markings). Leads are `physical.leads` with `color` (insulated
  wire); the B tool moves the tips. Simulation: `vdc` with the voltage from the configuration,
  never from the value text (`batteryPackOf`). Never add a custom voltage to it; the schematic
  `battery` symbol is unchanged. Search aliases (`SEARCH_ALIASES` in `library/search.ts`) are
  search data only, never symbol keywords.
- Instrument leads in generated breadboard layouts (examples, experiment builds and any future
  generated layout; `Sheet.jumper` in `src/sim/examples/build.ts` applies them by default):
  **VEGO**: female Dupont at the VEGO jack, alligator clip at the circuit end; red lead on a
  measuring jack (V/Ω/mA, 10A), black lead on COM (`center-terminal`). **Zoolark**: female Dupont
  at the Zoolark header, male Dupont at the breadboard; keep its terminal colours (WAV, CH1 / CH2,
  GND black). **Internal breadboard wiring** (a jumper with both ends on breadboard holes): no
  connector ends, None–None (`capA` / `capB` absent). Any other generated jumper (e.g. on MEGO)
  keeps male–male; MEGO's connector styles are unchanged. Connector ends are graphics only (never
  connectivity or simulation) and every manual wire end option stays available to the user;
  `src/sim/examples/leadEnds.test.ts` checks every file. Do not apply this to MEGO.
  **Zoolark ground:** Zoolark has a shared internal ground. Generated circuits with a common circuit ground should use one external black GND wire per Zoolark instrument. Separate GND wires for the generator, CH1 and CH2 are unnecessary.
  `Sheet.wire` / `Sheet.jumper` throw on a second wire from any Zoolark GND pin
  (`ZOOLARK_GROUND_PINS`); `src/sim/examples/zoolarkGround.test.ts` checks every bundled file,
  any single GND pin as the reference, and identical results with the old redundant wires (user
  projects with several GND wires keep working; a disconnected Zoolark is never grounded
  automatically). **Direct mounting:** Both MEGO and MEGO Dual are direct-mount breadboard power supplies. Generated breadboard circuits should seat these instruments directly onto compatible breadboard power rails rather than using unnecessary external power wires.
  `Sheet.jumper` throws on a jumper from a MEGO / MEGO Dual terminal to a breadboard hole unless the
  sheet calls `externalSupply()` (a layout that deliberately shows external wiring). External wiring
  stays a valid, fully supported user setup with identical results (`src/sim/megoDualMount.test.ts`).
  MEGO Dual's terminals (10 / 170 / 10 apart) match the rail spacing like MEGO's; it is mountable and
  attachable, seating uses the ordinary `settleMounts` and its contacts join the rail holes by
  coincidence. **MEGO Dual** (generated layouts): seated at the right end of a half board, rotation
  270, terminals in column 30: +VCC → TN (+12 V), GND Left → TP and GND Right → BN (COM), −VCC → BP
  (−12 V). (Rotation 90 at the left end, as MEGO, gives the reverse: polarity follows the terminals,
  never the rail names.) Any other generated jumper to it: +VCC red (#dc2626), COM black (#111111),
  −VCC blue (#2563eb), male–male.
- Example Library (`src/content/`, More → Examples…; Experiments stay separate and unchanged):
  ONE generated document per example (`examples/v2/library/<id>.schematic.json`, built by
  `src/sim/examples/library.ts` from build.ts drawings with `combineViews`): schematic left,
  build right, every object id prefixed `s:` / `bb:` (characters `parseProject` keeps);
  `selectViews` opens any non-empty combination by prefix only. Registry `EXAMPLES` in
  `content/examples.ts`. Never expose an example `library.test.ts` does not check (readings in
  every view combination, no net joining the views, M7 equivalence, formulas render); an example
  without a build carries a `limitation`, never a fake. V2.1.2: examples listed in `PINNED`
  (library.ts) take their two views from `examples/v2/library-sources/<id>-{schematic,breadboard}`
  (generated from circuit specs, data only) with pinned readings; every explanation =
  theory (Objective / Principle / Substitution / Theory and simulation) + `libraryLab.ts`
  (Experiment / Measuring with EIM instruments / Model limitations), enforced by library.test.ts;
  numbers quoted there must be simulated or worked out, never invented. V2.1.3: every
  example except voltage-divider / half-wave-rectifier is in `PINNED`; the older schematics are the
  build.ts drawings with only probe tags moved (Loaded Potentiometer: VEGO above the wiper line),
  with the readings of build.ts; `Pinned.breadboard` holds a reading that differs in the last digit
  between views. Layout rule for builds: no overlaps, wires over parts, crossing / stacked
  jumpers, tags on parts / labels / wires; VEGO above the board with leads straight down. Opening = untitled copy + `useContent`
  origin (session only, dropped on any other document load); Reset reloads the origin.
- Explanations: `doc.explanation` (title, Markdown-subset body with TeX, guide steps with
  `target` from `GUIDE_TARGETS` and `needs`, tryIt) parsed by `parseExplanation`; rendered as
  React text by `Markdown.tsx` (never HTML), TeX via the lazy MathJax chunk. The Explanation panel
  is a flex sibling of `<main>` (never over the canvas).
- Share links (`src/share/shareLink.ts`): `#share=s1.<base64url(deflate-raw(envelope))>`; only
  the drawing (default settings, no file name / prefs / storage). Official definitions identical
  to the library go in `lib` (FNV hash) and are restored only on a hash match: never substitute.
  Keep the limits (`MAX_SHARE_CHARS`, streamed `MAX_SHARE_JSON`), `parseProject` as the only
  gate, readable `ShareError`s, no truncation. A shared copy (`origin.kind 'share'`) is never
  autosaved (`setAutosaveGuard`); a failed link restores the user's session.
- Embeds (`src/share/embed.ts`, `?embed=1&mode=…&show=…`): no restoreSession, no autosave, no
  My Library. Read-only modes are enforced at canvas input, shortcuts, drop and
  `setCommitGuard(embedAllows)` (viewer: nothing; interactive: component `config` only). Public
  address from `VITE_PUBLIC_URL`. Frame permissions belong to the embed route only (edge rule,
  owner's authorisation): never add a global `frame-ancestors *`. Never claim public share /
  embed availability from localhost tests.
- Board topology is per board MODEL (`sim/netlist/boardTopology.ts`, `BOARD_TOPOLOGY` keyed by
  base symbol id, `--earlier` copies included): continuous rails are a provisional assumption;
  split rails are `{ segments }`. Unknown models join nothing (`board-topology-unknown`).
- Unchanged "Edit pins…" copies of a modelled built-in IC (`builtinTwin`, `sim/models/recover.ts`:
  name, ref prefix, pins, body, bounds identical) get a diagnostic `fix` (Restore, `applyFix`);
  never restore or bind a model automatically; any real edit = a drawing only.
- LM358 dual op-amp (`library/builtin/lm358.ts`, `bb-lm358`, design §30): schematic units
  `lm358_a` (listed) / `lm358_b` (Properties → Amplifier; same pin positions, so exchanging them keeps
  wires) with shared pins 8 / 4; the package (and a DIP-8 valued LM358) is model `opamp2` =
  two `OA` on shared vp / vn (`unitTerm`). Pinout only from the TI datasheet. LM358 is NOT
  rail-to-rail: swing V− + 5 mV … VCC − 1.5 V, input common-mode range V− … VCC − 1.5 V
  (`OpAmpModel.cm`: smooth input limit + rating warning, an approximation). Unused amplifier =
  quiescent current only, info, not floating. Compare splits a package into amplifier parts
  (`unitsOf`, `bUnit`); swapped inputs = 'reversed' error; a shared pin is named once. Generated
  LM358 layouts keep every input within 0 … VCC − 1.5 V and every output inside the swing.
- IC library standard (design §31, `library/ics/`): ONE `IcDevice` per part (`devices.ts`: datasheet
  pin names, binding, supply pins, `source`) drives three representations that share its model:
  A = schematic symbol (dual op-amps: units `<key>_a` listed / `<key>_b`, same pin positions;
  LM311 one symbol `lm311`), B = functional block `<key>_block` (white `BLOCK_FILL` box, pin numbers
  outside, datasheet names inside, both channels drawn; NE555 keeps its existing `ne555` symbol),
  C = DIP-8 package `bb-<key>` (`icPackage`, a Generic DIP-8 clone with the device's pin names).
  Pin id = physical pin number everywhere, so Properties → Representation (`icRepresentations`,
  `swapSymbol`) keeps wires and settings. Bindings carry `part` (`SimBinding.part`), so the model
  never depends on the value text (a different value = `sim-ic-value` warning). Only one entry per
  device is listed; the others are reached through Properties (no search clutter). Models: LM358,
  MCP6002 (rail-to-rail in / out, short-circuit current vs supply `isc`, 1.8–6 V), TL072 = TL07xC
  (SLOS080W; never substitute TL072H; inputs above V− + 3 V, not rail-to-rail), LM311 = model
  `comparator` (never a push-pull op-amp: OA driving an NPN with separate collector pin 7 and
  emitter pin 1; needs a pull-up, `sim-comparator-pullup`; balance / strobe pins 5 / 6 not
  simulated, `sim-comparator-pins`), NE555 (`bb-ne555` = the generic DIP-8 NE555 model).
- Simulation Playback (design §32, `sim/playback/`): replays a FINISHED transient run only
  (`playBlocker`: running, Transient, complete, ok, `docOf` = the editor document); never solves.
  `usePlayback` (lock.ts, session only) mode idle / playing / paused; while not idle the drawing is
  locked: `playbackAllows` in `commit` / `setDocTransient` (only `Probe.hidden` / `tagOffset`
  may change), undo / redo, `readOnly()` / `controlsEnabled()` (canvas, shortcuts, drop, panel
  controls), setup fields and the analysis selector. Stop, Esc, or the end without Loop restores
  editing; a new run, stopped simulation or another document ends playback. Values shown =
  `playbackSnapshot` (computed point ≤ t; LED brightness time-averaged over `ledWindow` = 1/12 s
  of wall time); `SimRun.playT` carries the instant to `simLive` / `scopeView(…, until)` (Zoolark
  time base from the whole run) and to exports (static snapshot labelled instantaneous; rating
  warnings whole-run). 1× = real time, slowed so a run lasts ≥ 5 s (`baseRate`). No autoplay;
  embeds show it only with `show=playback`. Outside playback the interactive recalculation is
  unchanged.
- Probe tags are kept clear of each other by `placeTags` (`sim/ui/tagLayout.ts`, editor and
  export); a tag the user dragged (`tagOffset`) is never moved. Simulation panel controls
  (V2.2.1, `sim/ui/controlGroups.ts`): a document with both views shows collapsible Schematic /
  Breadboard groups (each with its own instruments and controls, no view suffixes), ownership from
  the geometric `viewsOf` split, never names; single-view documents keep one plain list. Grouping
  never changes what a control acts on (no synchronisation). Checks: `simPanelGroups.test.ts`,
  `e2e/sim-groups.mjs` (overlaps at every Interface Scale). Compare with one view
  absent (no reference, no regions) reports `absent` and offers canvas / file / experiment, never
  "only in one view" findings.
- Zoolark amplitude = peak, labelled Vpk (`ZOOLARK_AMPLITUDE_NOTE`); never claim hardware equivalence.
- MEGO Dual (design §33, model `mego-dual`, `INSTRUMENT_BINDINGS['eim-mego-dual']`): two ideal
  outputs referred to ONE common COM (GND Left and GND Right tied with R_ON, owner's decision):
  +VCC 0 … +12 V, −VCC −12 … 0 V (`MEGO_DUAL_MAX_V`, EIM MEGO Dual documentation: "up to +12V" /
  "up to -12V"); out of range = error (`megoDualVoltages`), never clamped or sign-flipped. Each
  channel has its own runtime ON/OFF (`dualChannelKey(id, 'pos' | 'neg')` in `useSim.off`, panel
  controls; an off channel's half of the display goes dark via `simLive`). No current / power limit
  is documented: none is simulated (info note); > 10 A = "practically a short circuit" warning.
  Voltages are undoable document edits (`setInstrument`, `stepDual`), locked during playback.
  Compare: `MODEL_TIES['mego-dual'] = { g2: 'g' }`. Search aliases in `SEARCH_ALIASES`. Never
  edit the MEGO Dual symbol file for this (its description predates the model).
- Physical Zener diode (V2.1.5, `bb-zener`, DO-35 glass, original artwork): pin 1 = anode, pin 2 =
  cathode = the black band; model `zener` via `physicalModel` (the schematic `diode_zener` model,
  voltage from the value text, 1–200 V, never a default). Checks in `src/sim/zener.test.ts`.
- Physical inductors (`bb-inductor-axial` 10.16 mm, `bb-inductor-radial` 5.08 mm, original artwork):
  model `inductor` via `physicalModel` (the schematic inductor's model, never a second one), value
  in µH / mH / H, stretchable leads. RL / RLC checks in `src/sim/inductors.test.ts`.
- TL072 examples (op-amp-inverting / non-inverting, files 43 / 44): MEGO Dual ±12 V (pin 8 +12 V,
  pin 4 −12 V; seated on the rails in the build, no power wires), `bb-tl072`, Zoolark WAV in / CH1 input / CH2 output, one GND lead; both views.
- Results export (`src/sim/export/results.ts`, Export dialog section, viewer Export menu):
  `buildResultsSvg` with every option off returns `buildExportSvg` unchanged (V1 bytes; Clean is
  the default each time the dialog opens, options are never saved). With options it renders the
  scene with `simBody` / `simLive` (instruments off → `withheldLive`: VEGO dashes, Zoolark NO
  DATA, never illustrative values), marks at 100 % (LED glow, state badges, probe tags) and panels
  (waveforms from `waveData.ts`, shared with the viewer; the viewer publishes `useSim.plotView`).
  Status from `resultsStatus` (`useSim.docOf` = document of the results); non-ok results are
  labelled. Read-only: never touches the document, history or view. CSV = `waveformCsv`.
- Digital ICs (V2.2.0, `library/ics/digital.ts`, `digitalSymbols.ts`, engine `engine/logic.ts`):
  CD4017B, CD4026B, CD4013B, CD4093B, SN74HC595 as `IcDevice` family 'logic' (symbol `<key>`,
  block `<key>_block`, package `bb-<key>`; pin id = pin number; category 'Digital ICs', package in
  the Breadboard Library). Pinouts / tables only from the TI datasheets in `source`; never add a
  part without them. ONE element `G` per IC (model 'logic', `SimBinding.part`): state is an integer
  held fixed per Newton solve and advanced between solves (`logicNext`, like the 555 latch);
  between DC solves it travels in `SimResult.digital` (`simulateDc(…, { digital })`), so presses /
  switch edits advance counters. Inputs: VDD/2 ± 1 %, CD4093B Schmitt VP / VN from
  `CD4093_SCHMITT` (interpolated in VDD). Outputs: I = Isat·tanh(ΔV/(Ron·Isat)) from
  `CMOS4000_SRC` / `HC_SRC` (separate families; never merge them); 74HC595 OE high = Z. Zero delay,
  power-on state 0, inputs draw no current (documented limitations). Floating inputs =
  `sim-logic-floating` error; supply / input / output limits in `logicRatings` (deviceReadings).
  Seven-segment display `seg7_cc` / `bb-seg7-cc` (model 'seg7', one LED junction per segment,
  `segment-glow`). Engine fixes from this release: `sourceLoopCaps` (zero start leaves caps joined
  only through V sources open) and `POWER_ON_TOL` (555 power-on trigger tie).
- Digital examples (`sim/examples/digital.ts` + `digitalText.ts`, files 45–54, category
  'Digital Circuits & Logic'): both views, pinned readings; independent oracles in
  `src/sim/digitalExamples.test.ts` (NE555 formulas, LED current from the driver tables, 7-segment
  table, 595 shift model, RC Schmitt oscillator) and engine checks in `digital.test.ts`. With both
  drawings opened only the schematic's probes are kept (`selectViews`). Browser check:
  `e2e/digital.mjs`. V2.2.1 builds follow the golden layout standard: LED stations (`stationB`,
  `stationTopB`, `lyingLowB`: resistor across the channel, LED lying with its cathode in a rail),
  straight jumpers in separate lanes (two lanes in one row never end within two holes of each
  other), and `gapJumper` (orthogonal flexible jumper through the free strip between row J / A and
  the rail) where a display blocks the direct path. Never route over a part body or change a
  schematic to suit a build.
- Tests: `src/sim/dc.test.ts` (accuracy), `tran.test.ts` (analytical transient solutions),
  `tranUi.test.ts`, `probes.test.ts`, `analog.test.ts` (devices: analytical + LTspice fixture),
  `instruments.test.ts` / `instrumentsUi.test.ts` (M5), `breadboard.test.ts` (M6),
  `exportResults.test.ts`, `ne555.test.ts`, `lm358.test.ts`, `ledColour.test.ts`, `decisions.test.ts`, `verify/compare.test.ts`,
  `examples/examples.test.ts` (every `examples/v2` file;
  regenerate with `UPDATE_V2_EXAMPLES=1 npx vitest run src/sim/examples`).
  Browser checks: `e2e/sim.mjs`, `e2e/transient.mjs`, `e2e/analog.mjs`, `e2e/instruments-sim.mjs`, `e2e/breadboard-sim.mjs`,
  `e2e/ne555-sim.mjs`, `e2e/lm358.mjs`, `e2e/results-export.mjs`, `e2e/decisions.mjs`, `e2e/compare.mjs`,
  `e2e/ic-library.mjs`, `e2e/playback.mjs`, `e2e/mego-dual.mjs`. Unit: `ics.test.ts`, `playback/playback.test.ts`,
  `megoDual.test.ts`, `megoDualMount.test.ts`, `inductors.test.ts`, `examples/zoolarkGround.test.ts`.

## Interaction rules (do not break)

- Shortcuts target **selection if non-empty, otherwise the hovered object** (KiCad style).
- Shortcuts are ignored while focus is in an input/textarea/select or a dialog is open.
- `Escape` always cancels the current operation and returns to the select tool safely.
- `R` works on placed parts, during placement, and during moves.
- `M` moves without wires; `G` (and mouse drag) moves with rubber-banded wires.
- Wires are orthogonal segments; each segment is an independent object. No netlist, no ERC.
- Junction dots are **derived from geometry** at render time (`editor/geometry/junctions.ts`), never
  stored: at a point where at least one wire *ends*, branches = wire ends + 2 × wires passing through
  + pins; ≥ 3 → dot. So plain crossings (no end there) never connect, and dots are order-independent
  and correct after undo/redo/load automatically. `doc.junctions` holds only explicit `J` junctions.
- A wire end landing mid-segment splits that segment (`commitWirePath` / `connectWires`); `J` at a
  crossing splits both wires (`connectAt`). Deleting re-joins collinear halves (`mergeCollinearAt`)
  and drops explicit junctions left touching nothing.
- Wire "attachment" is purely geometric (endpoint coincides with a pin); computed when needed.
- Pin and wire connection snapping stays active when grid snap is off.
- The current mode is always shown in the status bar.

## Branding & compatibility

- Product name (V2.0, public beta): **EEDraw**, attribution **by EIM Technology** always shown with it
  (`src/brand.ts`: `PRODUCT_NAME`, `BRAND_BY`, `TAGLINE` "Draw. Build. Simulate. Learn.", `PAGE_TITLE`
  "EEDraw – Free Online Circuit Simulator & Schematic Editor | EIM Technology", same text in
  `vite.config.ts` for index.html).
- Search metadata (V2.1.7, `brandHtml` in `vite.config.ts`, placeholders in `index.html`): title,
  description, ONE canonical = `CANONICAL_URL` https://eimtechnology.com/eedraw/ in EVERY build (GitHub
  Pages included; override only with `VITE_CANONICAL_URL`, never `VITE_PUBLIC_URL`), Open Graph /
  Twitter with `public/og-image.png` (1200 × 630, a real screenshot of the editor), one
  SoftwareApplication JSON-LD with facts only (never ratings, reviews or invented numbers), and a
  `<noscript>` description. `deploy/eim/assemble.mjs` writes `/eedraw/sitemap.xml` (the canonical
  only, never `/schematiclite/`). Checks: `e2e/seo.mjs`. Never change the app bundle for SEO.
  Formerly EIM Schematic Lite / EIM Circuit Studio; package `eim-schematic-lite`, repository and site
  addresses unchanged. Never watermark exports. Logo/favicon: `public/logoOnly.svg`
  (PNG fallback `public/logoOnly.png`). Versions are recorded in `CHANGELOG.md`. Release tags must be
  plain `vX.Y.Z` (`deploy-eim.yml` rejects anything else); the Beta stage is the in-app badge.
- Do **not** rename the file-format id `schematic-lite` (`FORMAT` in `persistence/serialize.ts`) or the
  `schematic-lite:*` localStorage keys / `schematic-lite` IndexedDB name: existing projects and saved
  user data depend on them.

## Module Inbox workflow

When asked to "process the Module Inbox", follow `docs/module-inbox.md` step by step.
The inbox is `module inbox/` at the repository root (with a space). It is git-ignored and
outside `public/` and `src/`, so it is never built, served or tested.

1. **Scan.** Run `node scripts/module-inbox.mts scan`. It reports duplicates (against the
   library and within the inbox), artwork problems, printed labels and contact candidates with
   2.54 mm rows.
2. **Research.** For each module, research the real pinout in a datasheet or the maker's docs.
   The printed labels on the artwork are the primary ground truth. **Never guess.**
   Connection points are the physical contacts: pin tips for protruding pins, pad / socket
   centres otherwise (never the PCB edge or the base of a header). If the
   pinout is uncertain, a contact position cannot be read, the module cannot be identified, or
   the file is a duplicate, leave the file in the inbox and report the reason.
3. **Promote.** Run `node scripts/module-inbox.mts promote <file> <Name.svg> [dir]`. It copies
   the bytes unchanged and never overwrites. Replacing existing modules or artwork needs the
   user's approval.
4. **Pin map.** Add a `DevProduct` entry to `src/library/devboards/pinmaps.ts` (template in
   the doc). Then run `node scripts/std-boards.mts && npm run library:sync`. This generates the
   Board View and Block Diagram, stable ids `<key>-board` / `<key>-block`, product and BOM
   metadata. Category: Sensors & Modules, Display Modules or Development Boards.
5. **QA.** Run the release checks, then
   `node e2e/module-qa.mjs <url> <out> <new keys…> mpu6050-module`. It covers library entries,
   pin consistency, dots, snapping under rotation / mirror / scale, UI wires, BOM, save / load
   and export. Also review the screenshots.
6. **Release.** Release the next patch version (below), verify both sites, and only then run
   `node scripts/module-inbox.mts clean <files>`. It deletes only files whose drawing is on
   origin/main.

Quality references: mpu6050-module, ad9833-module, microsd-module, esp-01s.

## Production deployment (GitHub Pages)

- Live site: https://terback.github.io/EIM-Schematic-Lite/ — repo https://github.com/Terback/EIM-Schematic-Lite
- `.github/workflows/deploy.yml` runs on every push to `main` (and manual dispatch): Node 24 LTS,
  `npm ci` → `npm run library:validate` → `npm run typecheck` → `npm test` → `npm run build` →
  upload `dist/` → `actions/deploy-pages`.
  The deploy job needs the build job, so nothing deploys unless type check, tests and build pass.
  Pushing to `main` **is** a production release.
- Repo setting required once: Settings → Pages → Build and deployment → Source = **GitHub Actions**.
- Base path: `vite.config.ts` uses `/EIM-Schematic-Lite/` for `build` and `preview`, `/` for `dev`.
  Never hard-code root-absolute asset URLs in code: use `import.meta.env.BASE_URL` (e.g. the toolbar
  logo, the Standard Library manifest). Root-relative `href`/`src` in `index.html` are fine; Vite
  rewrites them at build time.
  For a root-domain host build with `vite build --base=/`.
- EIM website (`https://eimtechnology.com/eedraw/` since V2.1.6, docs/EIM_WEBSITE_DEPLOYMENT.md):
  `npm run build:eim` (base `/eedraw/`) → `dist-eim/`, deployed by `deploy-eim.yml` only for
  annotated `vX.Y.Z` tags on `main` (or by hand with a tag, for rollback) as the static-assets
  Worker `eim-schematic-lite` (`deploy/eim/wrangler.jsonc`; keep the Worker name). Never add routes
  to that config: the four Worker routes (`/eedraw`, `/eedraw/*`, `/schematiclite`,
  `/schematiclite/*`) are managed by hand in Cloudflare and the token has no zone permission. The
  former address `/schematiclite/` is a permanent 301 to the same subpath and query under
  `/eedraw/` (`deploy/eim/_redirects`): never remove it or its routes, old share links and
  embeds depend on it (`e2e/url-migration.mjs`). Never change `deploy.yml` or the Pages base for it.
- Browser storage (autosave, prefs, custom symbols) is per origin: the Pages site does not see data
  saved on localhost or other hosts.
- Releases: bump `package.json` + `package-lock.json` versions, add a `CHANGELOG.md` entry, tag
  `vX.Y.Z`. Never move or recreate an existing tag; never force-push `main`.

## Product constraints

Excluded on purpose: PCB, footprints, auto-routing, collaboration, accounts, servers, AI
recognition, hierarchy. Prefer simplicity over features. V1 (`main`) has no simulation, ERC or
netlists; V2 (`develop/v2`) adds connectivity and educational simulation only as designed in
`docs/v2/SIMULATION_DESIGN.md`. Still out of scope in V2: MCU firmware / ESP32 / RP2040 / FPGA
emulation, code editors, I2C / SPI protocol simulation and complex third-party module models.
The LTspice importer reads schematics for redrawing only: no simulation, RAW files, ASY parsing or
LTspice export.
