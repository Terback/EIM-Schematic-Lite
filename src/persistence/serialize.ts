import { parseExplanation } from '../content/explanation';
import type {
  ShapeGraphic,
  ShapeTable,
  TableColumn,
  TableRow,
  BomColumnKey,
  ComponentInstance,
  IcSpec,
  InstrumentDef,
  InstrumentField,
  PinSide,
  Rect,
  Junction,
  Mount,
  NoConnect,
  Point,
  Probe,
  SimSetup,
  ReferenceImage,
  Representation,
  SchematicDoc,
  Settings,
  Shape,
  ShapeEquation,
  ShapeImage,
  ImageAsset,
  ShapeText,
  SymbolDef,
  TextAlign,
  TextItem,
  Wire,
  WireEnd,
} from '../types';
import { normRot } from '../editor/geometry/orientation';
import { normScale } from '../editor/tools/docOps';
import { pinWorldPositions } from '../editor/geometry/bounds';
import { pointKey, samePoint } from '../editor/geometry/snap';
import { newId } from '../utils/id';
import { sanitizeFragment } from '../library/custom/svgSanitize';
import { resolveSymbol } from '../library/registry';
import { DEFAULT_SETTINGS } from '../store/editorStore';
import { parseInstrumentConfig } from '../editor/instruments';
import { parseLeads } from '../editor/geometry/leads';
import { cleanGraphic } from '../editor/geometry/shapes';
import { DEFAULT_EQUATION_COLOR, MAX_EQUATION_SVG, MAX_LATEX } from '../editor/math/equation';
import { MAX_BEND_POINTS, normAngle } from '../editor/geometry/jumperPath';
import { MAX_SVG_CHARS, assetProblems, isBase64, pngSize, pruneImages } from '../editor/images/images';
import { PRODUCT_NAME } from '../brand';

/** Base for pruneImages on a partly parsed file. */
const emptyDocShape: SchematicDoc = { components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} };

// File-format id: kept as 'schematic-lite' (pre-rebrand) so existing project files stay compatible.
export const FORMAT = 'schematic-lite';
export const SCHEMA_VERSION = 1;
export const FILE_EXTENSION = '.schematic.json';

export interface Attachment {
  component: string;
  pin: string;
}

export interface ProjectFileV1 {
  format: typeof FORMAT;
  version: number;
  app: string;
  savedAt: string;
  settings: Settings;
  symbols: Record<string, SymbolDef>;
  components: ComponentInstance[];
  wires: (Wire & { attach?: { a?: Attachment; b?: Attachment } })[];
  junctions: Junction[];
  texts: TextItem[];
  /** Annotation shapes (v0.4+; absent in older files). */
  shapes?: Shape[];
  /** No Connect markers (v0.8.2+; written only when there are any). */
  noConnects?: NoConnect[];
  /** Inserted image data by content key (v0.9.3; written only when an image uses it). */
  images?: Record<string, ImageAsset>;
  /** V2 pinned probes (written only when there are any; never values). */
  probes?: Probe[];
  /** V2 simulation setup (written only when set). */
  simSetup?: SimSetup;
  referenceImage?: ReferenceImage | null;
}

/** Geometric pin attachments of wire endpoints (informational; recomputed on load). */
export function computeAttachments(doc: SchematicDoc): Map<string, { a?: Attachment; b?: Attachment }> {
  // Keyed by rounded position (breadboards add hundreds of pins); the first pin at a point wins.
  const pins = new Map<string, { p: Point; at: Attachment }[]>();
  for (const c of doc.components) {
    const sym = resolveSymbol(c.symbolId, doc.symbols);
    pinWorldPositions(c, sym).forEach((p, i) => {
      const k = pointKey(p);
      const l = pins.get(k);
      const e = { p, at: { component: c.id, pin: sym.pins[i].id } };
      if (l) l.push(e);
      else pins.set(k, [e]);
    });
  }
  const find = (q: Point) => pins.get(pointKey(q))?.find((x) => samePoint(x.p, q))?.at;
  const out = new Map<string, { a?: Attachment; b?: Attachment }>();
  for (const w of doc.wires) {
    const a = find(w.a);
    const b = find(w.b);
    if (a || b) out.set(w.id, { ...(a && { a }), ...(b && { b }) });
  }
  return out;
}

/** A symbol as written to files: runtime-only data (`official`, `library`, V2 `sim`) removed. */
export function portableSymbol(sym: SymbolDef): SymbolDef {
  if (!('official' in sym) && !('library' in sym) && !('sim' in sym)) return sym;
  const { official: _official, library: _library, sim: _sim, ...rest } = sym;
  return rest;
}

export function serializeProject(
  doc: SchematicDoc,
  settings: Settings,
  refImage: ReferenceImage | null,
  includeRefImage = true,
): string {
  const att = computeAttachments(doc);
  const file: ProjectFileV1 = {
    format: FORMAT,
    version: SCHEMA_VERSION,
    app: 'EIM Schematic Lite',
    savedAt: new Date().toISOString(),
    settings,
    symbols: Object.fromEntries(Object.entries(doc.symbols).map(([k, s]) => [k, portableSymbol(s)])),
    components: doc.components,
    wires: doc.wires.map((w) => (att.has(w.id) ? { ...w, attach: att.get(w.id) } : w)),
    junctions: doc.junctions,
    texts: doc.texts,
    shapes: doc.shapes ?? [],
    ...(doc.noConnects?.length ? { noConnects: doc.noConnects.map(({ id, component, pin }) => ({ id, component, pin })) } : {}),
    ...(() => {
      const images = pruneImages(doc).images;
      return images && Object.keys(images).length ? { images } : {};
    })(),
    ...(doc.probes?.length ? { probes: doc.probes } : {}),
    ...(doc.simSetup && Object.keys(doc.simSetup).length ? { simSetup: doc.simSetup } : {}),
    ...(doc.explanation ? { explanation: doc.explanation } : {}),
    ...(includeRefImage && refImage ? { referenceImage: refImage } : {}),
  };
  return JSON.stringify(file, null, 2);
}

// ───────────────────────── Parsing (defensive) ─────────────────────────

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, d = 0): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : d;
};
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const bool = (v: unknown, d = false): boolean => (typeof v === 'boolean' ? v : d);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const SAFE_ID = /^[A-Za-z0-9_\-:.]{1,80}$/;
const id = (v: unknown, prefix: string): string => (typeof v === 'string' && SAFE_ID.test(v) ? v : newId(prefix));
const pt = (v: unknown): Point => (isObj(v) ? { x: num(v.x), y: num(v.y) } : { x: 0, y: 0 });
const optPt = (v: unknown): Point | undefined => (isObj(v) ? pt(v) : undefined);
const anchor = (v: unknown) => (v === 'start' || v === 'end' ? v : 'middle');

const REPS = new Set(['schematic', 'illustration', 'block']);
const meta = (v: Obj, k: string, max = 500) => (typeof v[k] === 'string' && (v[k] as string).trim() ? { [k]: (v[k] as string).slice(0, max) } : {});

/**
 * Parse and sanitise a symbol definition from untrusted JSON (project files, symbol files,
 * library packs, the Standard Library). Markup goes through the allow-list sanitiser.
 * The runtime-only `official` flag is never taken from data.
 */
export function parseSymbolDef(v: unknown): SymbolDef | null {
  return parseSymbol(v);
}

function parseSymbol(v: unknown): SymbolDef | null {
  if (!isObj(v)) return null;
  const sid = str(v.id);
  if (!SAFE_ID.test(sid)) return null;
  const b = isObj(v.bounds) ? v.bounds : {};
  return {
    id: sid,
    name: str(v.name, sid),
    category: str(v.category, 'Custom'),
    refPrefix: str(v.refPrefix, 'U').replace(/[^\w#]/g, '') || 'U',
    defaultValue: str(v.defaultValue),
    body: sanitizeFragment(str(v.body)),
    pins: arr(v.pins)
      .filter(isObj)
      .map((p, i) => ({
        id: str(p.id, String(i + 1)),
        x: num(p.x),
        y: num(p.y),
        ...(p.name ? { name: str(p.name) } : {}),
        ...(typeof p.number === 'string' && p.number ? { number: p.number.slice(0, 40) } : {}),
        ...(typeof p.alt === 'string' && p.alt ? { alt: p.alt.slice(0, 200) } : {}),
      })),
    bounds: { x: num(b.x, -20), y: num(b.y, -20), w: num(b.w, 40), h: num(b.h, 40) },
    refPos: pt(v.refPos),
    valuePos: pt(v.valuePos),
    texts: arr(v.texts)
      .filter(isObj)
      .map((t) => ({
        x: num(t.x),
        y: num(t.y),
        text: str(t.text),
        size: num(t.size, 7),
        anchor: anchor(t.anchor),
        ...(t.vertical ? { vertical: true } : {}),
        ...(t.role === 'pin-name' || t.role === 'pin-number' ? { role: t.role } : {}),
        ...(isObj(t.solo) ? { solo: pt(t.solo) } : {}),
      })),
    keywords: arr(v.keywords).filter((k): k is string => typeof k === 'string'),
    kind: v.kind === 'ic' ? 'ic' : 'svg',
    ...(v.isPower ? { isPower: true } : {}),
    ...(v.hideRef === true ? { hideRef: true } : {}),
    ...(v.hideValue === true ? { hideValue: true } : {}),
    ...(v.showProduct === true ? { showProduct: true } : {}),
    ...(typeof v.colorBody === 'string' && v.colorBody ? { colorBody: sanitizeFragment(v.colorBody) } : {}),
    ...(parseIcSpec(v.ic, sid) ? { ic: parseIcSpec(v.ic, sid) } : {}),
    ...(parseInstrumentDef(v.instrument) ? { instrument: parseInstrumentDef(v.instrument) } : {}),
    ...(typeof v.representation === 'string' && REPS.has(v.representation) ? { representation: v.representation as Representation } : {}),
    ...meta(v, 'description', 2000),
    ...meta(v, 'manufacturer'),
    ...meta(v, 'product'),
    ...meta(v, 'family'),
    ...meta(v, 'version', 40),
  };
}

const INSTRUMENT_TYPES = new Set(['mego', 'vego', 'zoolark', 'mego-dual', 'board', 'module']);
const MODE_KEY = /^[a-z][a-z0-9-]{0,39}$/;

const rect = (v: unknown): Rect | null =>
  isObj(v) && [v.x, v.y, v.w, v.h].every((n) => typeof n === 'number' && Number.isFinite(n)) && (v.w as number) > 0 && (v.h as number) > 0
    ? { x: v.x as number, y: v.y as number, w: v.w as number, h: v.h as number }
    : null;

/** Instrument description on a symbol (EIM Library products). Markup is sanitised. */
function parseInstrumentDef(v: unknown): InstrumentDef | undefined {
  if (!isObj(v) || !INSTRUMENT_TYPES.has(str(v.type))) return undefined;
  const display = rect(v.display);
  if (!display) return undefined;
  const layers: Record<string, string> = {};
  if (isObj(v.layers)) for (const [k, m] of Object.entries(v.layers)) if (MODE_KEY.test(k) && typeof m === 'string') layers[k] = sanitizeFragment(m);
  const fields: Record<string, InstrumentField> = {};
  if (isObj(v.fields)) {
    for (const [k, f] of Object.entries(v.fields)) {
      if (!/^[A-Za-z]{1,40}$/.test(k) || !isObj(f)) continue;
      const [x, y, size, maxWidth] = [f.x, f.y, f.size, f.maxWidth].map((n) => (typeof n === 'number' && Number.isFinite(n) ? n : NaN));
      if ([x, y, size, maxWidth].every(Number.isFinite) && size > 0 && maxWidth > 0) fields[k] = { x, y, size, maxWidth };
    }
  }
  return {
    type: str(v.type) as InstrumentDef['type'],
    display,
    ...(Object.keys(layers).length ? { layers } : {}),
    ...(Object.keys(fields).length ? { fields } : {}),
    ...(typeof v.terminals === 'string' && v.terminals.trim() ? { terminals: sanitizeFragment(v.terminals) } : {}),
    ...(isObj(v.pinLabels) ? { pinLabels: { names: v.pinLabels.names !== false, numbers: v.pinLabels.numbers !== false } } : {}),
    ...mountPinsOf(v.mountPins),
  };
}

/** Insertion footprint pin ids (plain ids, at most 128); checked against the pins when used. */
function mountPinsOf(v: unknown): { mountPins?: string[] } {
  const ids = arr(v).filter((x): x is string => typeof x === 'string' && /^[A-Za-z0-9_.+-]{1,64}$/.test(x)).slice(0, 128);
  return ids.length ? { mountPins: [...new Set(ids)] } : {};
}

const SIDES = new Set(['left', 'right', 'top', 'bottom']);

/** The IC generator spec stored on generated symbols (optional; older files lack it). */
function parseIcSpec(v: unknown, sid: string): IcSpec | undefined {
  if (!isObj(v)) return undefined;
  const pins = arr(v.pins)
    .filter(isObj)
    .map((p) => ({
      ...(typeof p.id === 'string' && SAFE_ID.test(p.id) ? { id: p.id } : {}),
      number: str(p.number).slice(0, 40),
      name: str(p.name).slice(0, 80),
      side: (SIDES.has(str(p.side)) ? str(p.side) : 'left') as PinSide,
    }));
  return {
    id: sid,
    name: str(v.name, sid),
    refPrefix: str(v.refPrefix, 'U').replace(/[^\w#]/g, '') || 'U',
    ...(typeof v.category === 'string' ? { category: v.category } : {}),
    ...(typeof v.defaultValue === 'string' ? { defaultValue: v.defaultValue } : {}),
    pins,
    ...(v.fill === true ? { fill: true } : {}),
  };
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const hex = (v: unknown): string | undefined => (typeof v === 'string' && HEX_COLOR.test(v) ? v.toLowerCase() : undefined);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const align = (v: unknown): TextAlign => (v === 'center' || v === 'right' ? v : 'left');
const SHAPE_TYPES = new Set(['rect', 'ellipse', 'line', 'textbox', 'equation', 'image', 'graphic', 'table']);
const GRAPHIC_ID = /^[a-z0-9][a-z0-9-]{0,47}$/;
const IMAGE_KEY = /^img-(png|svg)-[0-9a-f]{16}-[0-9a-z]{1,12}$/;

/** Image shape data: an asset key, an optional crop (finite, positive size) and opacity. */
function parseShapeImage(v: unknown): ShapeImage | null {
  if (!isObj(v) || typeof v.asset !== 'string' || !IMAGE_KEY.test(v.asset)) return null;
  const crop = rect(v.crop);
  const op = typeof v.opacity === 'number' && Number.isFinite(v.opacity) ? clamp(v.opacity, 0, 1) : 1;
  return { asset: v.asset, ...(crop && crop.x >= 0 && crop.y >= 0 ? { crop } : {}), ...(op < 1 ? { opacity: op } : {}) };
}

/**
 * Inserted image data from untrusted JSON. PNG: whole base64 with a PNG header (its size read
 * from the header, never trusted from the file). SVG: sanitised again, with a valid viewBox.
 * Assets over the per-image limits are dropped (their shapes show a placeholder).
 */
function parseImages(v: unknown): Record<string, ImageAsset> {
  const out: Record<string, ImageAsset> = {};
  if (!isObj(v)) return out;
  for (const [k, a] of Object.entries(v)) {
    if (!IMAGE_KEY.test(k) || !isObj(a) || typeof a.data !== 'string') continue;
    if (a.type === 'png') {
      const size = isBase64(a.data) ? pngSize(a.data) : null;
      if (!size) continue;
      const asset: ImageAsset = { type: 'png', data: a.data, w: size.w, h: size.h };
      if (!assetProblems(asset).length) out[k] = asset;
    } else if (a.type === 'svg' && a.data.length <= MAX_SVG_CHARS) {
      const vb = rect(a.vb);
      if (!vb) continue;
      const asset: ImageAsset = { type: 'svg', data: sanitizeFragment(a.data), vb, w: vb.w, h: vb.h };
      if (!assetProblems(asset).length) out[k] = asset;
    }
  }
  return out;
}
const MAX_TEXT = 5000;

/**
 * Equation data from untrusted JSON: the LaTeX source, colour, view box and geometry. The
 * geometry is sanitised again (allow-list: no scripts, handlers, links or external references).
 * Null when it cannot be drawn: the shape is then dropped.
 */
function parseEquation(v: unknown): ShapeEquation | null {
  if (!isObj(v) || typeof v.latex !== 'string' || typeof v.svg !== 'string') return null;
  const vb = rect(v.vb);
  if (!vb || v.latex.length > MAX_LATEX || v.svg.length > MAX_EQUATION_SVG) return null;
  const svg = sanitizeFragment(v.svg);
  if (!svg) return null;
  return { latex: v.latex, color: hex(v.color) ?? DEFAULT_EQUATION_COLOR, vb, svg };
}

function parseShapeText(v: unknown): ShapeText {
  const t = isObj(v) ? v : {};
  return {
    text: str(t.text).slice(0, MAX_TEXT),
    size: clamp(num(t.size, 12), 2, 200),
    color: hex(t.color) ?? '#1f2937',
    ...(t.bold === true ? { bold: true } : {}),
    ...(t.italic === true ? { italic: true } : {}),
    align: align(t.align),
    ...(t.layout === 'wrap' || t.layout === 'fit' || t.layout === 'manual' ? { layout: t.layout } : {}),
    ...(t.valign === 'top' || t.valign === 'middle' || t.valign === 'bottom' ? { valign: t.valign } : {}),
    ...(typeof t.padding === 'number' && Number.isFinite(t.padding) ? { padding: clamp(Math.round(t.padding * 100) / 100, 0, 100) } : {}),
    ...(t.font === 'sans' || t.font === 'serif' || t.font === 'mono' ? { font: t.font } : {}),
  };
}

/** One annotation shape from untrusted JSON, or null when it cannot be used. */
const BOM_KEYS = new Set<BomColumnKey>(['ref', 'name', 'value', 'model', 'qty', 'package']);
const cellStr = (v: unknown) => str(v).slice(0, 500);

/** v0.9.6 table data from an untrusted file (limits: 20 columns, 2000 rows, 500 characters a cell). */
export function parseTable(v: unknown): ShapeTable | null {
  if (!isObj(v) || !Array.isArray(v.columns) || !Array.isArray(v.rows)) return null;
  const columns: TableColumn[] = v.columns
    .filter(isObj)
    .slice(0, 40)
    .map((c) => {
      const key = str(c.key) as BomColumnKey;
      const align = c.align === 'center' || c.align === 'right' ? c.align : null;
      return {
        title: cellStr(c.title),
        width: clamp(num(c.width, 60), 0.01, 1e5),
        ...(BOM_KEYS.has(key) ? { key } : {}),
        ...(align ? { align } : {}),
      };
    });
  if (!columns.length) return null;
  const rows: TableRow[] = v.rows
    .filter(isObj)
    .slice(0, 2000)
    .map((r) => {
      const cells = Array.isArray(r.cells) ? r.cells.slice(0, columns.length).map(cellStr) : [];
      while (cells.length < columns.length) cells.push('');
      const src = Array.isArray(r.src) ? r.src.filter((x): x is string => typeof x === 'string' && SAFE_ID.test(x)).slice(0, 5000) : [];
      // Generated values (Refresh BOM tells hand edits from them) and the view of a section heading.
      const gen: Partial<Record<BomColumnKey, string>> = {};
      if (isObj(r.gen)) for (const k of BOM_KEYS) if (typeof r.gen[k] === 'string') gen[k as BomColumnKey] = cellStr(r.gen[k]);
      const view = r.section === true && (r.view === 'schematic' || r.view === 'physical') ? r.view : null;
      return {
        cells,
        ...(r.section === true ? { section: true } : {}),
        ...(view ? { view } : {}),
        ...(src.length ? { src } : {}),
        ...(src.length && Object.keys(gen).length ? { gen } : {}),
      };
    });
  const st = isObj(v.style) ? v.style : {};
  const font = st.font === 'sans' || st.font === 'serif' || st.font === 'mono' ? (st.font as 'sans' | 'serif' | 'mono') : null;
  const style = {
    fontSize: clamp(num(st.fontSize, 10), 4, 72),
    color: hex(st.color) ?? '#1f2937',
    headerBg: st.headerBg === null ? null : (hex(st.headerBg) ?? '#eef2f7'),
    headerColor: hex(st.headerColor) ?? '#111827',
    stripe: hex(st.stripe) ?? null,
    ...(font ? { font } : {}),
    ...(typeof st.padding === 'number' && Number.isFinite(st.padding) ? { padding: clamp(st.padding, 0, 40) } : {}),
  };
  const out: ShapeTable = { columns, rows, style };
  const b = isObj(v.bom) ? v.bom : null;
  if (b && isObj(b.options)) {
    const o = b.options;
    const filter = o.filter === 'schematic' || o.filter === 'physical' || o.filter === 'separate' ? o.filter : 'all';
    out.bom = {
      scope: b.scope === 'selection' ? 'selection' : 'drawing',
      ids: Array.isArray(b.ids) ? b.ids.filter((x): x is string => typeof x === 'string' && SAFE_ID.test(x)).slice(0, 5000) : [],
      options: {
        filter,
        mode: o.mode === 'detailed' ? 'detailed' : 'grouped',
        boards: bool(o.boards, true),
        instruments: bool(o.instruments, true),
        breadboards: bool(o.breadboards, true),
        jumpers: bool(o.jumpers, false),
      },
    };
  }
  return out;
}

export function parseShape(v: unknown): Shape | null {
  if (!isObj(v) || !SHAPE_TYPES.has(str(v.type))) return null;
  const type = v.type as Shape['type'];
  const line = type === 'line';
  const equation = type === 'equation' ? parseEquation(v.equation) : null;
  if (type === 'equation' && !equation) return null;
  const image = type === 'image' ? parseShapeImage(v.image) : null;
  if (type === 'image' && !image) return null;
  const table = type === 'table' ? parseTable(v.table) : null;
  if (type === 'table' && !table) return null;
  const gv = isObj(v.graphic) ? v.graphic : null;
  if (type === 'graphic' && !(gv && typeof gv.template === 'string' && GRAPHIC_ID.test(gv.template))) return null;
  const graphic = type === 'graphic' && gv ? cleanGraphic(gv as unknown as ShapeGraphic) : null;
  const w = clamp(num(v.w, 80), line ? -1e5 : 1, 1e5);
  const h = clamp(num(v.h, line ? 0 : 50), line ? -1e5 : 1, 1e5);
  const stroke = v.stroke === null ? null : hex(v.stroke) ?? (type === 'textbox' ? null : '#1e88e5');
  return {
    id: id(v.id, 's'),
    type,
    x: num(v.x),
    y: num(v.y),
    w,
    h,
    rotation: line ? 0 : ((Math.round(num(v.rotation)) % 360) + 360) % 360,
    stroke: line && !stroke ? '#1f2937' : stroke,
    strokeWidth: clamp(num(v.strokeWidth, 2), 0.5, 20),
    dash: v.dash === 'dashed' || v.dash === 'dotted' ? v.dash : 'solid',
    fill: line ? null : (hex(v.fill) ?? null),
    fillOpacity: clamp(num(v.fillOpacity, 0.25), 0, 1),
    ...(typeof v.radius === 'number' && v.radius > 0 ? { radius: clamp(v.radius, 0, 1000) } : {}),
    ...(v.lockAspect === true || equation ? { lockAspect: true } : {}),
    ...(image ? { image, stroke: null, fill: null } : {}),
    ...(line && v.arrowStart === true ? { arrowStart: true } : {}),
    ...(line && v.arrowEnd === true ? { arrowEnd: true } : {}),
    ...(type === 'textbox' || (graphic && isObj(v.label)) ? { label: parseShapeText(v.label) } : {}),
    ...(graphic ? { graphic } : {}),
    ...(table ? { table } : {}),
    ...(equation ? { equation, stroke: null, fill: null } : {}),
    layer: v.layer === 'back' ? 'back' : 'front',
    ...(typeof v.mount === 'string' && SAFE_ID.test(v.mount) ? { mount: v.mount } : {}),
  };
}

export function parseSettings(v: unknown): Settings {
  const s = isObj(v) ? v : {};
  const theme = s.theme === 'kicad' || s.theme === 'modern' ? s.theme : 'monochrome';
  return {
    theme,
    gridSize: Math.min(100, Math.max(1, num(s.gridSize, DEFAULT_SETTINGS.gridSize))),
    gridVisible: bool(s.gridVisible, true),
    snap: bool(s.snap, true),
    gridStyle: s.gridStyle === 'lines' ? 'lines' : 'dots',
    gridOpacity: Math.min(1, Math.max(0.1, num(s.gridOpacity, 1))),
  };
}

function parseRefImage(v: unknown): ReferenceImage | null {
  if (!isObj(v)) return null;
  const url = str(v.dataUrl);
  if (!/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(url)) return null;
  return {
    dataUrl: url,
    x: num(v.x),
    y: num(v.y),
    naturalWidth: Math.max(1, num(v.naturalWidth, 100)),
    naturalHeight: Math.max(1, num(v.naturalHeight, 100)),
    scale: Math.max(0.01, num(v.scale, 1)),
    opacity: Math.min(1, Math.max(0, num(v.opacity, 0.5))),
    locked: bool(v.locked, false),
    visible: bool(v.visible, true),
  };
}

const WIRE_ENDS = new Set(['none', 'bare', 'male', 'female', 'clip']);

/**
 * Breadboard attachment of a part: board component id + hole id (both plain ids). Without a hole:
 * an explicit attachment (v0.9.2), kept by pruneMounts only for attachable parts.
 */
function parseMount(v: unknown): Mount | undefined {
  if (!isObj(v) || typeof v.board !== 'string' || !SAFE_ID.test(v.board)) return undefined;
  if (v.hole === undefined) return { board: v.board };
  return typeof v.hole === 'string' && /^[A-Z]{1,2}\d{1,3}$/.test(v.hole) ? { board: v.board, hole: v.hole } : undefined;
}

/**
 * V2 pinned probe: a measurement location on a component of this file (pin ids are free text from
 * symbols, so only length-checked) and display preferences. Never a value.
 */
export function parseProbe(v: unknown, compIds: Set<string>): Probe | null {
  if (!isObj(v) || (v.kind !== 'voltage' && v.kind !== 'current')) return null;
  if (typeof v.component !== 'string' || !compIds.has(v.component)) return null;
  const pinOk = (p: unknown): p is string => typeof p === 'string' && p.length > 0 && p.length <= 80;
  const out: Probe = { id: id(v.id, 'probe'), kind: v.kind, component: v.component };
  if (v.kind === 'voltage') {
    if (!pinOk(v.pin)) return null;
    out.pin = v.pin;
    if (isObj(v.ref) && typeof v.ref.component === 'string' && compIds.has(v.ref.component) && pinOk(v.ref.pin)) {
      out.ref = { component: v.ref.component, pin: v.ref.pin };
    }
  }
  if (typeof v.label === 'string' && v.label.trim()) out.label = v.label.trim().slice(0, 40);
  if (typeof v.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.color)) out.color = v.color.toLowerCase();
  if (v.hidden === true) out.hidden = true;
  const off = v.tagOffset;
  if (isObj(off) && typeof off.x === 'number' && typeof off.y === 'number' && Number.isFinite(off.x) && Number.isFinite(off.y) && Math.abs(off.x) <= 5000 && Math.abs(off.y) <= 5000 && (off.x || off.y)) {
    out.tagOffset = { x: off.x, y: off.y };
  }
  return out;
}

/** V2 simulation setup: known fields with valid values only; nothing valid = absent. */
export function parseSimSetup(v: unknown): SimSetup | undefined {
  if (!isObj(v)) return undefined;
  const out: SimSetup = {};
  if (v.analysis === 'dc' || v.analysis === 'tran') out.analysis = v.analysis;
  const time = (x: unknown) => typeof x === 'number' && Number.isFinite(x) && x > 0 && x <= 1e4;
  if (time(v.stop)) out.stop = v.stop as number;
  if (time(v.maxStep)) out.maxStep = v.maxStep as number;
  if (v.start === 'op' || v.start === 'zero') out.start = v.start;
  return Object.keys(out).length ? out : undefined;
}

/** Optional layer order (v0.9.2): a finite number within a sane range, else absent. */
function layerZ(v: unknown): { z?: number } {
  return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e6 ? { z: v } : {};
}

/** Jumper wire style fields (v0.9+); schematic wires have none. */
function parseJumper(w: Obj): Partial<Wire> {
  if (w.style !== 'jumper') return {};
  const end = (v: unknown) => (typeof v === 'string' && WIRE_ENDS.has(v) && v !== 'none' ? (v as WireEnd) : undefined);
  const capA = end(w.capA);
  const capB = end(w.capB);
  return {
    style: 'jumper',
    ...(typeof w.width === 'number' && Number.isFinite(w.width) ? { width: clamp(w.width, 1.5, 8) } : {}),
    ...(typeof w.radius === 'number' && Number.isFinite(w.radius) ? { radius: clamp(w.radius, 0, 40) } : {}),
    ...(capA ? { capA } : {}),
    ...(capB ? { capB } : {}),
    ...(w.autoEnds === true ? { autoEnds: true as const } : {}),
    ...parseRouting(w),
  };
}

/**
 * Flexible jumper routing (v0.9.3): route 'angled' / 'curve', bend points (finite numbers, at most
 * MAX_BEND_POINTS) and manual connector angles (normalised to 0…360). Anything else = orthogonal
 * / Auto, so files from older versions read exactly as before.
 */
function parseRouting(w: Obj): Partial<Wire> {
  const out: Partial<Wire> = {};
  if (w.route === 'angled' || w.route === 'curve') {
    out.route = w.route;
    const via = arr(w.via)
      .filter((p): p is Obj => isObj(p) && typeof p.x === 'number' && Number.isFinite(p.x) && typeof p.y === 'number' && Number.isFinite(p.y))
      .slice(0, MAX_BEND_POINTS)
      .map((p) => ({ x: num(p.x), y: num(p.y) }));
    if (via.length) out.via = via;
  }
  const angleA = normAngle(w.angleA);
  const angleB = normAngle(w.angleB);
  if (angleA !== undefined) out.angleA = angleA;
  if (angleB !== undefined) out.angleB = angleB;
  return out;
}

export interface ParsedProject {
  doc: SchematicDoc;
  settings: Settings;
  refImage: ReferenceImage | null;
}

/** Parse and validate a project file. Throws a user-readable Error on invalid input. */
export function parseProject(text: string): ParsedProject {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('The file is not valid JSON.');
  }
  if (!isObj(raw) || raw.format !== FORMAT) throw new Error(`This is not an ${PRODUCT_NAME} project file.`);
  const version = num(raw.version, 0);
  if (version > SCHEMA_VERSION) {
    throw new Error(`This project was saved by a newer version (schema ${version}). Please update ${PRODUCT_NAME}.`);
  }
  // Future migrations: if (version < 2) raw = migrateV1toV2(raw);

  const symbols: Record<string, SymbolDef> = {};
  if (isObj(raw.symbols)) {
    for (const v of Object.values(raw.symbols)) {
      const s = parseSymbol(v);
      if (s) symbols[s.id] = s;
    }
  }

  const components: ComponentInstance[] = arr(raw.components)
    .filter(isObj)
    .map((c) => ({
      id: id(c.id, 'c'),
      symbolId: str(c.symbolId).replace(/[^\w\-:.]/g, '_'),
      name: str(c.name),
      ref: str(c.ref),
      value: str(c.value),
      x: num(c.x),
      y: num(c.y),
      rotation: normRot(num(c.rotation)),
      mirror: bool(c.mirror),
      showRef: bool(c.showRef, true),
      showValue: bool(c.showValue, true),
      ...(optPt(c.refPos) ? { refPos: optPt(c.refPos) } : {}),
      ...(optPt(c.valuePos) ? { valuePos: optPt(c.valuePos) } : {}),
      ...(typeof c.color === 'string' && HEX_COLOR.test(c.color) ? { color: c.color.toLowerCase() } : {}),
      ...(typeof c.scale === 'number' && normScale(c.scale) !== 1 ? { scale: normScale(c.scale) } : {}),
      ...(c.showProduct === true ? { showProduct: true } : {}),
      ...(optPt(c.productPos) ? { productPos: optPt(c.productPos) } : {}),
      ...(parseInstrumentConfig(c.config) ? { config: parseInstrumentConfig(c.config) } : {}),
      ...(parseMount(c.mount) ? { mount: parseMount(c.mount) } : {}),
      ...(parseLeads(c.leads) ? { leads: parseLeads(c.leads) } : {}),
      ...layerZ(c.z),
    }));

  const wires: Wire[] = arr(raw.wires)
    .filter(isObj)
    .map((w) => ({
      id: id(w.id, 'w'),
      a: pt(w.a),
      b: pt(w.b),
      ...(typeof w.color === 'string' && HEX_COLOR.test(w.color) ? { color: w.color.toLowerCase() } : {}),
      ...parseJumper(w),
      ...layerZ(w.z),
    }));
  const junctions: Junction[] = arr(raw.junctions)
    .filter(isObj)
    .map((j) => ({ id: id(j.id, 'j'), x: num(j.x), y: num(j.y) }));
  const texts: TextItem[] = arr(raw.texts)
    .filter(isObj)
    .map((t) => ({
      id: id(t.id, 't'),
      kind: t.kind === 'label' ? 'label' : 'text',
      x: num(t.x),
      y: num(t.y),
      text: str(t.text),
      size: Math.min(200, Math.max(2, num(t.size, 10))),
      rotation: num(t.rotation) === 90 ? 90 : 0,
      ...(hex(t.color) ? { color: hex(t.color) } : {}),
      ...(t.bold === true ? { bold: true } : {}),
      ...(t.italic === true ? { italic: true } : {}),
      ...(t.align === 'center' || t.align === 'right' ? { align: t.align } : {}),
      ...(t.kind !== 'label' && typeof t.mount === 'string' && SAFE_ID.test(t.mount) ? { mount: t.mount } : {}),
      ...layerZ(t.z),
    }));
  const shapes: Shape[] = arr(raw.shapes)
    .map(parseShape)
    .filter((s): s is Shape => !!s);

  // No Connect markers: only on components of this file, one per pin.
  const compIds = new Set(components.map((c) => c.id));
  const ncSeen = new Set<string>();
  const noConnects: NoConnect[] = arr(raw.noConnects)
    .filter(isObj)
    .map((m) => ({ id: id(m.id, 'n'), component: str(m.component), pin: str(m.pin) }))
    .filter((m) => {
      const k = `${m.component}\u0000${m.pin}`;
      if (!compIds.has(m.component) || !m.pin || ncSeen.has(k)) return false;
      ncSeen.add(k);
      return true;
    });

  // V2 pinned probes: only on components of this file; values are never stored.
  const probes: Probe[] = arr(raw.probes).map((p) => parseProbe(p, compIds)).filter((p): p is Probe => !!p);
  const simSetup = parseSimSetup(raw.simSetup);
  const explanation = parseExplanation(raw.explanation);

  // Image data: only assets an image shape of this file uses.
  const images = pruneImages({ ...emptyDocShape, shapes, images: parseImages(raw.images) }).images;

  return {
    doc: { components, wires, junctions, texts, shapes, ...(noConnects.length ? { noConnects } : {}), ...(images ? { images } : {}), ...(probes.length ? { probes } : {}), ...(simSetup ? { simSetup } : {}), ...(explanation ? { explanation } : {}), symbols },
    settings: parseSettings(raw.settings),
    refImage: parseRefImage(raw.referenceImage),
  };
}
