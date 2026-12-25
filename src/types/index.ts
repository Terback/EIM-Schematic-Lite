export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Counter-clockwise rotation in degrees (screen y points down). */
export type Rotation = 0 | 90 | 180 | 270;

export type TextAnchor = 'start' | 'middle' | 'end';

/** A geometric connection point of a symbol, in symbol-local coordinates. */
export interface PinDef {
  id: string;
  x: number;
  y: number;
  name?: string;
  /** Printed pin number (boards), shown in the terminal tooltip. */
  number?: string;
  /** Alternate functions (boards), shown in the terminal tooltip. Metadata only. */
  alt?: string;
}

/** Which pin label a body text is: instances can hide pin names and pin numbers separately. */
export type PinTextRole = 'pin-name' | 'pin-number';

/** Text that is part of a symbol body (pin names/numbers) but must stay readable when rotated. */
export interface SymbolText {
  x: number;
  y: number;
  text: string;
  size: number;
  anchor: TextAnchor;
  /** Reads bottom-to-top in local coordinates. */
  vertical?: boolean;
  role?: PinTextRole;
  /** Position used instead when the pin's other label (name ↔ number) is hidden. */
  solo?: Point;
  /** v0.9.9 pin-name text filled per instance from `config.pinNames` (pin id = number). */
  pin?: string;
}

export type SymbolKind = 'builtin' | 'svg' | 'ic';

/**
 * How a symbol looks; all use the same engine (pins, wires, rotation, export).
 *  - schematic: monochrome symbol drawn in the theme colour;
 *  - illustration: full-colour artwork kept exactly as authored (themes never recolour it);
 *  - block: a simplified labelled module/board block.
 */
export type Representation = 'schematic' | 'illustration' | 'block';

export type PinSide = 'left' | 'right' | 'top' | 'bottom';

// ── Configurable instruments (EIM Library) ──

/**
 * 'board': development boards (Board View and Block Diagram): no display, pin label toggles.
 * 'module': circuit modules (R2R DAC, Rotary Encoder, Speaker Module): no display, opacity only.
 */
export type InstrumentType = 'mego' | 'vego' | 'zoolark' | 'mego-dual' | 'board' | 'module';
export type ZoolarkMode = 'function-generator' | 'oscilloscope';
/** Zoolark function generator waveform (V2; absent = triangle, as the artwork shows). */
export type ZoolarkWave = 'triangle' | 'square' | 'sine';
export type MeasurementMode = 'A' | 'mA' | 'V' | 'Ω' | '°C';
/** Breadboard slide switch: where the slider knob is drawn. */
export type SwitchPosition = 'left' | 'right';
export type FrequencyUnit = 'Hz' | 'kHz' | 'MHz';

/** Where a value is drawn on an instrument screen (symbol-local; baseline-centred text). */
export interface InstrumentField {
  x: number;
  y: number;
  size: number;
  maxWidth: number;
}

/**
 * Data describing a configurable instrument illustration. The artwork stays in `body`; the app
 * draws the per-instance display content (`type` decides what) inside `display`.
 */
export interface InstrumentDef {
  type: InstrumentType;
  /** Screen area in symbol-local coordinates. */
  display: Rect;
  /** Mode-specific artwork drawn over the body (e.g. Zoolark screens), keyed by mode. */
  layers?: Record<string, string>;
  /** Text positions on the screen (Zoolark Function Generator values). */
  fields?: Record<string, InstrumentField>;
  /**
   * Connection terminal artwork, drawn over everything at full opacity (never faded). It is drawn
   * with the instance's symbol colour as currentColor (e.g. Block Diagram pin lines).
   */
  terminals?: string;
  /** Boards: default visibility of the pin names / pin numbers (instances can override). */
  pinLabels?: { names: boolean; numbers: boolean };
  /**
   * Insertion footprint (v0.9.3): ids of the pins that go into breadboard holes. Only these pins
   * must land on holes for the part to seat; other contacts (a second connector with a different
   * pitch) stay free. Every listed pin lies on the 10-unit (2.54 mm) lattice relative to the first.
   */
  mountPins?: string[];
}

/** Per-instance instrument settings. Missing values use the defaults (see editor/instruments). */
export interface InstrumentConfig {
  /** MEGO: illustrative output voltage shown on its display. */
  outputVoltage?: number;
  /** Zoolark: which screen is shown. */
  instrumentMode?: ZoolarkMode;
  /** Zoolark Function Generator values, as typed (numeric strings). */
  amplitude?: string;
  frequency?: string;
  frequencyUnit?: FrequencyUnit;
  dcOffset?: string;
  /** V2: Zoolark waveform (absent = triangle). */
  waveform?: ZoolarkWave;
  showValues?: boolean;
  /** VEGO */
  measurementMode?: MeasurementMode;
  showReading?: boolean;
  displayReading?: string;
  /** MEGO Dual: illustrative positive (≥ 0) and negative (≤ 0) output voltages, signed. */
  positiveVoltage?: number;
  negativeVoltage?: number;
  /** Boards: pin name / pin number labels (undefined = the symbol's default). */
  showPinNames?: boolean;
  showPinNumbers?: boolean;
  /** v0.9.9 Pin Header / Connector: custom pin names, index = pin number − 1. */
  pinNames?: string[];
  /** Breadboard slide switch: knob position (illustration only). */
  switchPosition?: SwitchPosition;
  /** V2 SPST switch: closed (absent = open). Used by the simulator; a normal document setting. */
  switchClosed?: boolean;
  /** V2 SPDT switch: the throw pin the common contact connects to ('2' or '3'; absent = '2'). */
  switchThrow?: '2' | '3';
  /** V2 potentiometer wiper position, 0–100 % from pin 1 to pin 2 (absent = 50). */
  wiper?: number;
  /** V2 waveform voltage source parameters (absent fields = defaults of the source shape). */
  wave?: WaveConfig;
  /** All instruments: opacity of the product illustration, 0–100 % (terminals stay opaque). */
  opacity?: number;
}

/** One pin of a generated IC. `id` is stable across edits (it becomes the PinDef id). */
export interface IcPinSpec {
  id?: string;
  number: string;
  name: string;
  side: PinSide;
}

/** Source description of a generated IC symbol; kept on the SymbolDef so it can be edited later. */
export interface IcSpec {
  id: string;
  name: string;
  refPrefix: string;
  category?: string;
  defaultValue?: string;
  /** Display order within each side = array order. */
  pins: IcPinSpec[];
  /**
   * v0.9.4: solid white body (Block Diagrams of boards and modules), so the box hides what is
   * behind it in the editor and in every export. Absent = unfilled (ordinary ICs, as before).
   */
  fill?: boolean;
}

/** A reusable symbol definition. Everything in local coordinates around (0,0). */
export interface SymbolDef {
  id: string;
  name: string;
  category: string;
  refPrefix: string;
  defaultValue: string;
  /** SVG inner markup. Use currentColor for strokes / solid fills so themes apply. */
  body: string;
  pins: PinDef[];
  /** Local bounding box of the body (used for hit-testing and export bounds). */
  bounds: Rect;
  refPos: Point;
  valuePos: Point;
  texts?: SymbolText[];
  keywords?: string[];
  kind: SymbolKind;
  /** Power symbols: reference hidden by default, value acts as the net name. */
  isPower?: boolean;
  /** Hide the reference label by default when placed. */
  hideRef?: boolean;
  hideValue?: boolean;
  /** Show the product label by default when placed. */
  showProduct?: boolean;
  /** Generated ICs: the spec they were built from (enables pin editing). */
  ic?: IcSpec;
  /** v0.9.9 generated Pin Header / Connector variant (rows × pins per row). */
  header?: { rows: 1 | 2; perRow: number };
  /** Configurable instrument (EIM Library products): display area, mode artwork, fields. */
  instrument?: InstrumentDef;
  /**
   * Symbols with a per-instance colour (e.g. LEDs): alternative body markup used when the
   * instance has a colour. Tokens: {{accent}} = the colour, {{edge}} = outline for light colours.
   */
  colorBody?: string;

  // ── Library metadata (all optional; used for search and the library browser) ──
  representation?: Representation;
  description?: string;
  manufacturer?: string;
  product?: string;
  family?: string;
  /** Version of the symbol definition (free text, e.g. "1.0"). */
  version?: string;
  /**
   * Set at runtime on symbols loaded from the Standard Library on the server (read-only).
   * Never trusted from files: parsers drop it.
   */
  official?: boolean;
  /**
   * Runtime only, like `official`: 'eim' for symbols loaded from the EIM Library folder
   * (public/library/eim/). Never written to or read from files.
   */
  library?: 'eim';
  /**
   * V2 electrical model (simulation). Absent = not simulated (reported, never guessed). Built-in
   * symbols only for now; runtime data from code, never read from files.
   */
  sim?: SimBinding;
  /**
   * Breadboard Library (physical illustrations, built-in only): breadboards and parts drawn
   * at the common 2.54 mm pitch. Runtime data from code; never read from files.
   */
  physical?: PhysicalDef;
}

/** V2: how a symbol maps to a simulation model: model id and model terminal → symbol pin id. */
export interface SimBinding {
  model: string;
  pins: Record<string, string>;
  /**
   * Dedicated IC symbols (src/library/ics): the part number the model is fixed to (the device of
   * the symbol). Absent = the part number comes from the instance value (generic symbols).
   */
  part?: string;
}

/** Text printed on a physical part's body (the instance value), in symbol-local coordinates. */
export interface PhysicalLabel {
  x: number;
  y: number;
  size: number;
  /** #rrggbb */
  color: string;
  maxWidth: number;
}

export interface PhysicalDef {
  /** 'breadboard': holes are anchors and parts mount on it; 'part': a physical component. */
  kind: 'breadboard' | 'part';
  /** Value text printed on the body (e.g. the generic DIP's top label). */
  label?: PhysicalLabel;
  /** Axial resistor: the four colour-band rectangles (colours come from the resistance value). */
  bands?: Rect[];
  /** Generic DIP family: the pin count of this variant. */
  dipPins?: number;
  /**
   * Slide switch: the knob (drawn per instance from `config.switchPosition`, default left), its
   * size and its centre x for each position, in symbol-local coordinates.
   */
  slider?: { y: number; w: number; h: number; x: Record<SwitchPosition, number> };
  /**
   * Optional pin letters printed on the body (e.g. G / D / S), shown when
   * `config.showPinNames` is true; hidden by default.
   */
  pinLabels?: { x: number; y: number; text: string }[];
  /** Style of the pin letters. */
  pinLabelStyle?: { size: number; color: string };
  /**
   * Stretchable leads (v0.9.4): the part's metal leads, drawn per instance below the body (not in
   * `body`). `path` is the default lead from where it leaves the body (`path[0]`) to its tip
   * (last point = the pin). An instance may move each tip (`ComponentInstance.leads`).
   */
  leads?: LeadDef[];
}

/** One stretchable lead of a physical part, in symbol-local coordinates. */
export interface LeadDef {
  /** Pin id whose anchor is this lead's tip. */
  pin: string;
  /** Default lead: from the body (first point) to the tip (last point, = the pin position). */
  path: Point[];
  /** Stroke width (default 1.3). */
  width?: number;
  /** Insulated wire colour (#rrggbb, e.g. a battery's red / black lead); absent = bare metal lead. */
  color?: string;
}

export interface ComponentInstance {
  id: string;
  symbolId: string;
  name: string;
  ref: string;
  value: string;
  x: number;
  y: number;
  rotation: Rotation;
  /** Local horizontal flip (x → −x), applied before rotation. */
  mirror: boolean;
  showRef: boolean;
  showValue: boolean;
  /** Label positions in symbol-local coordinates; undefined = symbol default. */
  refPos?: Point;
  valuePos?: Point;
  /** Per-instance colour (#rrggbb) for symbols with a colorBody; undefined = monochrome. */
  color?: string;
  /** Uniform size factor (1 = as defined). Pins, label anchors and bounds scale with it. */
  scale?: number;
  /** Optional product label (symbol product name, else component name). */
  showProduct?: boolean;
  productPos?: Point;
  /** Instrument settings (symbols with an `instrument`); belongs to this instance only. */
  config?: InstrumentConfig;
  /**
   * Breadboard attachment (v0.9+): the breadboard this part is inserted into and the hole its
   * first pin sits in. Kept only while every pin of the part sits on a hole of that board.
   */
  mount?: Mount;
  /**
   * Stretched leads (v0.9.4, physical parts with `physical.leads`): pin id → tip position in
   * symbol-local coordinates (before orientation, like PinDef x / y). The pin's anchor is the tip;
   * missing pins keep their default lead. Absent = every lead as designed.
   */
  leads?: Record<string, Point>;
  /** Layer order in the circuit band (editor/geometry/layerOrder.ts); undefined = default. Graphics only. */
  z?: number;
}

export interface Mount {
  /** Breadboard component id. */
  board: string;
  /**
   * Hole id (e.g. "E15") of the part's first pin, for a part seated in the board. Absent for a part
   * attached explicitly without being seated (EIM development Board Views): it moves with the
   * board until it is detached, wherever its pins are.
   */
  hole?: string;
}

/** Jumper wire end connector (graphics only; the contact point is always the wire end). */
export type WireEnd = 'none' | 'bare' | 'male' | 'female' | 'clip';

export interface Wire {
  id: string;
  a: Point;
  b: Point;
  /** Optional colour (#rrggbb); undefined = theme wire colour. Never affects connectivity. */
  color?: string;
  /** 'jumper' = insulated breadboard wire (v0.9+); undefined = schematic wire. Graphics only. */
  style?: 'jumper';
  /** Jumper wires: thickness and corner radius in world units (undefined = defaults). */
  width?: number;
  radius?: number;
  /** Jumper wires: connector drawn at end a / end b when that end is a free end of the run. */
  capA?: WireEnd;
  capB?: WireEnd;
  /**
   * Jumper wires (V2.1.10, editor/tools/autoEnds.ts): the connector ends follow the Auto rules
   * (breadboard / VEGO / Zoolark) and are re-set on every commit; absent = as stored (manual).
   */
  autoEnds?: true;
  /**
   * Jumper wires (v0.9.3, editor/geometry/jumperPath.ts): 'angled' or 'curve' = one flexible wire
   * from a through `via` to b, connected only at its ends; undefined = orthogonal segments.
   */
  route?: 'angled' | 'curve';
  /** Bend points of a flexible jumper wire, in order from a to b. */
  via?: Point[];
  /** Manual connector angle at end a / b (degrees, counter-clockwise from +x); undefined = Auto. */
  angleA?: number;
  angleB?: number;
  /** Layer order in the circuit band (editor/geometry/layerOrder.ts); undefined = default. Graphics only. */
  z?: number;
}

export interface Junction {
  id: string;
  x: number;
  y: number;
}

/**
 * No Connect marker: a graphical cross on an intentionally unused pin. Stored by component id
 * and pin id only (its position always comes from the pin), so it follows every move, rotation,
 * mirror and resize. Graphics only: never part of connectivity or junction detection.
 */
export interface NoConnect {
  id: string;
  component: string;
  pin: string;
}

export type TextKind = 'text' | 'label';

export type TextAlign = 'left' | 'center' | 'right';

export interface TextItem {
  id: string;
  kind: TextKind;
  x: number;
  y: number;
  text: string;
  size: number;
  /** 0 or 90 (90 = reads bottom-to-top). */
  rotation: 0 | 90;
  // Free text only (net labels keep the theme style). All optional: older files omit them.
  /** #rrggbb; undefined = theme text colour. */
  color?: string;
  bold?: boolean;
  italic?: boolean;
  /** Horizontal alignment relative to (x, y); undefined = left. */
  align?: TextAlign;
  /** Free text attached to a breadboard (board component id): moves with its assembly. */
  mount?: string;
  /** Layer order in the circuit band (editor/geometry/layerOrder.ts); undefined = default. Graphics only. */
  z?: number;
}

// ───────────────────────── Annotation shapes ─────────────────────────
// Purely graphical objects (PowerPoint-style). They never take part in wire connectivity,
// junctions or pin snapping.

export type ShapeType = 'rect' | 'ellipse' | 'line' | 'textbox' | 'equation' | 'image' | 'graphic' | 'table';

/**
 * v0.9.4 library graphic (Graphics & Icons): a parameterised template drawn in the shape's box
 * with the shape's fill / outline. Graphics only: never connection points.
 */
export interface ShapeGraphic {
  /** Template id (editor/graphics/templates.ts). */
  template: string;
  /** Step markers: the number / letter shown. */
  text?: string;
  /** Step markers: text colour #rrggbb. */
  textColor?: string;
  /** Whole graphic, 0–1; absent = 1. */
  opacity?: number;
  /** Arrows: shaft thickness and head size (world units). */
  shaft?: number;
  head?: number;
}

/**
 * An inserted picture (v0.9.3), stored once per document in `SchematicDoc.images` under a
 * content hash. PNG: base64 of the file (transparency kept). SVG: sanitised markup of the file's
 * root children plus its viewBox (kept as vector). Natural size `w` × `h`: PNG pixels or the
 * SVG viewBox size; crops are expressed in these units.
 */
export interface ImageAsset {
  type: 'png' | 'svg';
  data: string;
  w: number;
  h: number;
  /** SVG only: the source viewBox (origin of the markup's coordinates). */
  vb?: Rect;
}

/** Image shapes: which asset, the visible part of it and its opacity. */
export interface ShapeImage {
  /** Key into `SchematicDoc.images`. */
  asset: string;
  /** Visible rectangle in image units (0…w, 0…h); absent = the whole image. Non-destructive. */
  crop?: Rect;
  /** 0–1; absent = 1. */
  opacity?: number;
}
export type LineDash = 'solid' | 'dashed' | 'dotted';
/** 'back' = drawn behind the circuit, 'front' = above it. Array order stacks within a layer. */
export type ShapeLayer = 'back' | 'front';

/** v0.9.4 text box layout: wrap to the box, shrink to fit it, or the stored lines as typed. */
export type TextBoxLayout = 'wrap' | 'fit' | 'manual';
export type TextVAlign = 'top' | 'middle' | 'bottom';
export type TextFontFamily = 'sans' | 'serif' | 'mono';

export interface ShapeText {
  text: string;
  /** Font size; with layout 'fit' the largest size used. */
  size: number;
  /** #rrggbb */
  color: string;
  bold?: boolean;
  italic?: boolean;
  align: TextAlign;
  /** Absent = 'manual' (text boxes from before v0.9.4 keep their look); new boxes: 'wrap'. */
  layout?: TextBoxLayout;
  /** Absent = 'middle' (as before). */
  valign?: TextVAlign;
  /** Inner padding in world units; absent = 4 (as before). */
  padding?: number;
  /** Absent = the theme font. */
  font?: TextFontFamily;
}

/**
 * Math equation annotation: the LaTeX source (what the user edits) plus the vector geometry it
 * was rendered to, so drawing and export never need the renderer. The shape's box scales the
 * geometry: font size = w / vb.w × 1000 (1 em = 1000 units).
 */
export interface ShapeEquation {
  latex: string;
  /** #rrggbb */
  color: string;
  /** View box of `svg` in renderer units (1 em = 1000). */
  vb: Rect;
  /** Sanitised SVG fragment drawn in currentColor (no scripts, links or external references). */
  svg: string;
}


// ── v0.9.6 tables (one Table Object: blank tables and Component Lists / BOMs) ──

/** What a generated BOM column shows (refresh refills cells by key). */
export type BomColumnKey = 'ref' | 'name' | 'value' | 'model' | 'qty' | 'package';

export interface TableColumn {
  title: string;
  /** Relative width (the columns share the table width in proportion). */
  width: number;
  key?: BomColumnKey;
  align?: TextAlign;
}

export interface TableRow {
  cells: string[];
  /** A full-width section heading (cells[0]), e.g. "Schematic view". */
  section?: boolean;
  /** Ids of the source objects this row was generated from (components, jumper wires). */
  src?: string[];
  /** Generated BOM rows: the generated value of each keyed column at the last generate / refresh
   *  (a cell that differs from it was edited by hand). */
  gen?: Partial<Record<BomColumnKey, string>>;
  /** Generated BOM section rows: which view the heading stands for. */
  view?: 'schematic' | 'physical';
}

/** Text and fill styling of a table; border = shape stroke, background = shape fill. */
export interface TableStyle {
  fontSize: number;
  color: string;
  headerBg: string | null;
  headerColor: string;
  /** Alternate data row background, or null for none. */
  stripe: string | null;
  font?: TextFontFamily;
  /** Left / right cell padding in world units (absent = from the font size). */
  padding?: number;
}

/** Which views a BOM lists: both, one of them, or both in separate sections. */
export type BomFilter = 'all' | 'schematic' | 'physical' | 'separate';

export interface BomOptions {
  filter: BomFilter;
  mode: 'grouped' | 'detailed';
  /** Optional categories (ordinary parts are always listed). */
  boards: boolean;
  instruments: boolean;
  breadboards: boolean;
  jumpers: boolean;
}

/** Where a BOM table came from, so Refresh BOM can re-read it (by object id, never by label). */
export interface BomSource {
  scope: 'selection' | 'drawing';
  /** Selection scope: the source object ids. */
  ids: string[];
  options: BomOptions;
}

export interface ShapeTable {
  columns: TableColumn[];
  rows: TableRow[];
  style: TableStyle;
  /** Present on tables generated as a Component List / BOM. */
  bom?: BomSource;
}

export interface Shape {
  id: string;
  type: ShapeType;
  /**
   * Box shapes (rect, ellipse, textbox): top-left corner and size before rotation (w, h > 0).
   * Lines: start (x, y) and end (x + w, y + h); w / h may be negative.
   */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Box shapes: clockwise degrees around the box centre (0–359). Lines: always 0. */
  rotation: number;
  /** Outline #rrggbb, or null for none. */
  stroke: string | null;
  strokeWidth: number;
  dash: LineDash;
  /** Fill #rrggbb, or null for transparent. */
  fill: string | null;
  /** 0–1 */
  fillOpacity: number;
  /** Rectangle / text box corner radius. */
  radius?: number;
  /** Keep the aspect ratio when resizing (circles: w = h; equations). */
  lockAspect?: boolean;
  arrowStart?: boolean;
  arrowEnd?: boolean;
  /** Text boxes only. */
  label?: ShapeText;
  /** Math equations only. */
  equation?: ShapeEquation;
  /** Images only. The box shows `image.crop` scaled to w × h. */
  image?: ShapeImage;
  /** Library graphics only (callouts also use `label`). */
  graphic?: ShapeGraphic;
  /** v0.9.6 tables only (Component List / BOM). */
  table?: ShapeTable;
  layer: ShapeLayer;
  /** Attached to a breadboard (board component id): moves with its assembly (v0.9+). */
  mount?: string;
}

/** One step of an explanation's software guide. */
export interface GuideStep {
  text: string;
  /** data-testid of the application control to highlight (content/explanation.ts GUIDE_TARGETS). */
  target?: string;
  /** Shown only when the opened content has these (e.g. a breadboard for MEGO steps). */
  needs?: ('schematic' | 'breadboard' | 'circuit')[];
}

/** Explanation of a project (V2): Markdown subset with TeX formulas, guide, suggestions. */
export interface Explanation {
  title: string;
  body: string;
  guide?: GuideStep[];
  tryIt?: string[];
}

export interface SchematicDoc {
  components: ComponentInstance[];
  wires: Wire[];
  junctions: Junction[];
  texts: TextItem[];
  /** Annotation shapes, bottom to top within each layer. */
  shapes: Shape[];
  /** No Connect markers (v0.8.2+; absent in older documents: use `?? []`). */
  noConnects?: NoConnect[];
  /** Inserted image data by content key (v0.9.3; absent when there are none: use `?? {}`). */
  images?: Record<string, ImageAsset>;
  /** V2 pinned simulation probes (absent when there are none: use `?? []`). Never results. */
  probes?: Probe[];
  /** V2 simulation setup (analysis and transient settings; absent = DC, default transient). */
  simSetup?: SimSetup;
  /** V2 explanation (theory + software guide) shown in the Explanation panel; text only. */
  explanation?: Explanation;
  /** Custom symbol definitions used by this document (built-ins are not embedded). */
  symbols: Record<string, SymbolDef>;
}

/**
 * V2 pinned probe: a saved measurement location and its display preferences. Its value is always
 * computed while simulating and never stored.
 *  - voltage: the net of `component`.`pin`, relative to ground (or to `ref` when given);
 *  - current: through two-terminal-style part `component`, into its first pin.
 */
export interface Probe {
  id: string;
  kind: 'voltage' | 'current';
  component: string;
  /** Voltage probes: the pin whose net is measured. */
  pin?: string;
  /** Voltage probes: optional reference terminal (differential measurement). */
  ref?: { component: string; pin: string };
  /** Display name (absent = automatic, e.g. V(R1.2) / I(R1)). */
  label?: string;
  /** Tag colour #rrggbb (absent = default). */
  color?: string;
  /** Not drawn in the waveform viewer (absent = drawn). */
  hidden?: boolean;
  /** Tag moved by the user: offset from its default place in world units (absent = default). */
  tagOffset?: { x: number; y: number };
}

/**
 * V2 waveform source parameters (SI units: V, Hz, %, degrees, s). Which ones apply depends on the
 * source shape (src/sim/models/waves.ts).
 */
export interface WaveConfig {
  amplitude?: number;
  offset?: number;
  frequency?: number;
  duty?: number;
  phase?: number;
  delay?: number;
  low?: number;
  high?: number;
  rise?: number;
  fall?: number;
}

/** V2 simulation setup saved with the project (like an LTspice analysis directive). */
export interface SimSetup {
  /** Analysis run by Run (absent = 'dc'). */
  analysis?: 'dc' | 'tran';
  /** Transient stop time in seconds (absent = automatic: 5 periods of the slowest source, else 10 ms). */
  stop?: number;
  /** Largest time step in seconds (absent = automatic). */
  maxStep?: number;
  /** Initial state: DC operating point (absent) or every capacitor discharged / inductor current zero. */
  start?: 'op' | 'zero';
}

export type ItemType = 'component' | 'wire' | 'junction' | 'text' | 'shape' | 'noconnect';

export interface ReferenceImage {
  dataUrl: string;
  x: number;
  y: number;
  /** Natural pixel size of the image. */
  naturalWidth: number;
  naturalHeight: number;
  scale: number;
  opacity: number;
  locked: boolean;
  visible: boolean;
}

export type ThemeId = 'monochrome' | 'kicad' | 'modern';

export interface Theme {
  id: ThemeId;
  name: string;
  symbol: string;
  wire: string;
  junction: string;
  text: string;
  refText: string;
  valueText: string;
  label: string;
  background: string;
  font: string;
}

export interface ViewState {
  /** Screen = world * zoom + offset */
  offsetX: number;
  offsetY: number;
  zoom: number;
}

export type GridStyle = 'dots' | 'lines';

export interface Settings {
  theme: ThemeId;
  gridSize: number;
  gridVisible: boolean;
  snap: boolean;
  gridStyle: GridStyle;
  /** 0.1 – 1 */
  gridOpacity: number;
}

export interface Clipboard {
  components: ComponentInstance[];
  wires: Wire[];
  junctions: Junction[];
  texts: TextItem[];
  shapes: Shape[];
  /** Markers on copied components' pins (component ids are the copied ones). */
  noConnects?: NoConnect[];
  symbols: Record<string, SymbolDef>;
  /** Image data used by the copied image shapes. */
  images?: Record<string, ImageAsset>;
}
