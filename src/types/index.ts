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
}

/** Text that is part of a symbol body (pin names/numbers) but must stay readable when rotated. */
export interface SymbolText {
  x: number;
  y: number;
  text: string;
  size: number;
  anchor: TextAnchor;
  /** Reads bottom-to-top in local coordinates. */
  vertical?: boolean;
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
  /** Generated ICs: the spec they were built from (enables pin editing). */
  ic?: IcSpec;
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
}

export interface Wire {
  id: string;
  a: Point;
  b: Point;
  /** Optional colour (#rrggbb); undefined = theme wire colour. Never affects connectivity. */
  color?: string;
}

export interface Junction {
  id: string;
  x: number;
  y: number;
}

export type TextKind = 'text' | 'label';

export interface TextItem {
  id: string;
  kind: TextKind;
  x: number;
  y: number;
  text: string;
  size: number;
  /** 0 or 90 (90 = reads bottom-to-top). */
  rotation: 0 | 90;
}

export interface SchematicDoc {
  components: ComponentInstance[];
  wires: Wire[];
  junctions: Junction[];
  texts: TextItem[];
  /** Custom symbol definitions used by this document (built-ins are not embedded). */
  symbols: Record<string, SymbolDef>;
}

export type ItemType = 'component' | 'wire' | 'junction' | 'text';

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
  symbols: Record<string, SymbolDef>;
}
