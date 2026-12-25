import { create } from 'zustand';
import { playbackAllows, playbackLocked } from '../sim/playback/lock';
import type {
  Clipboard,
  Point,
  Rect,
  ReferenceImage,
  Rotation,
  SchematicDoc,
  Settings,
  SymbolDef,
  ViewState,
} from '../types';
import { emptyDoc, type GetSym } from '../editor/tools/docOps';
import type { Hit } from '../editor/geometry/hitTest';
import type { ShapeHandle, ShapePreset } from '../editor/geometry/shapes';
import type { JumperRoute } from '../editor/geometry/jumperPath';
import type { SnapGuide } from '../editor/geometry/smartSnap';
import type { NetAnchor } from '../sim/netlist/query';

export type JumperMode = 'quick' | 'continuous';
/** V2.1.10 connector ends of new jumper wires: 'auto' (from what the ends touch) or 'none'. */
export type JumperEnds = 'auto' | 'none';
export type { WireType } from '../editor/tools/wireType';
import type { WireType } from '../editor/tools/wireType';
import { resolveSymbol } from '../library/registry';
import { GRID } from '../editor/geometry/snap';
import { pruneNoConnects } from '../editor/tools/noConnect';
import { pruneProbes } from '../sim/probes';
import { pruneMounts } from '../editor/tools/breadboard';
import { pruneImages } from '../editor/images/images';
import { applyAutoEnds, keepManualEnds } from '../editor/tools/autoEnds';

export type ToolState =
  | { kind: 'select' }
  | { kind: 'place'; symbolId: string; rotation: Rotation; mirror: boolean }
  /** points = committed polyline (start + corners); empty until the first click. */
  /** `steps`: continuous jumper drawing only, the length of `points` before each click (Backspace). */
  | { kind: 'wire'; points: Point[]; horizontalFirst: boolean | null; steps?: number[] }
  | {
      kind: 'move';
      ids: string[];
      origin: Point;
      orig: SchematicDoc;
      keepWires: boolean;
      /** Started by a mouse drag: ends on mouse-up instead of click. */
      viaMouse: boolean;
      /** Doc before the operation began (for history; differs from orig for paste/duplicate). */
      historyBase: SchematicDoc;
      label: string;
    }
  | { kind: 'text'; textKind: 'text' | 'label' }
  /** Draw an annotation shape by dragging from `draft.a` to `draft.b`. */
  | { kind: 'shape'; preset: ShapePreset; draft?: { a: Point; b: Point } }
  /** v0.9.4: place library graphic `template` with each click (Esc ends). */
  | { kind: 'graphic'; template: string }
  /** Dragging a resize handle of one shape (mouse only; commits on release). */
  | { kind: 'resize'; id: string; handle: ShapeHandle; orig: SchematicDoc }
  /** v0.9.5: turning library graphic `id` with its rotation handle (mouse only; commits on release). */
  | { kind: 'rotate'; id: string; orig: SchematicDoc }
  /** v0.9.6: dragging the edge after column `col` of table `id` (mouse only; commits on release). */
  | { kind: 'tableCol'; id: string; col: number; orig: SchematicDoc }
  /** Choosing the rectangle for Selected Region export (never changes the document). */
  | { kind: 'region'; rect: Rect | null }
  /**
   * Dragging bend point `index` of a flexible jumper wire (mouse only; commits on release).
   * `insert`: the point is new (dragged out of a leg's midpoint handle).
   */
  | { kind: 'bend'; id: string; index: number; insert: boolean; orig: SchematicDoc }
  /** Cropping image `id`: `crop` in image units; the doc shows the whole image meanwhile. */
  | { kind: 'crop'; id: string; crop: Rect; orig: SchematicDoc }
  /**
   * Editing the stretchable leads of part `id` (v0.9.4): its lead tips show handles. `drag`: a
   * tip is being dragged (mouse only; commits on release, `orig` = the document before).
   */
  | { kind: 'leads'; id: string; drag?: { pin: string; orig: SchematicDoc } }
  /** V2: pin / unpin simulation probes with each click (Esc ends). Probes are document data. */
  | { kind: 'probe' };

export type Dialog =
  | null
  | { type: 'add'; category?: string }
  | { type: 'props'; id: string }
  | { type: 'text'; id?: string; at?: Point; textKind: 'text' | 'label' }
  /** area 'region': reopened after choosing a region (Entire Drawing is the default). */
  | { type: 'export'; area?: 'drawing' | 'region' }
  | { type: 'import-svg' }
  /** componentId: edit the pins of a placed IC instead of creating a new symbol. */
  | { type: 'ic'; componentId?: string }
  /** Wire colour editor; `others` = selected non-wire objects that are not affected. */
  | { type: 'wire-color'; ids: string[]; others?: number }
  | { type: 'library-import' }
  | { type: 'library-export' }
  | { type: 'refimage' }
  /** Annotation shape style editor (several shapes: shared style fields). */
  /** `base`: document to restore on Cancel and to record history against (a just-drawn text box). */
  | { type: 'shape'; ids: string[]; base?: SchematicDoc }
  /** Math equation editor: a new equation (no id) or an existing one. */
  | { type: 'equation'; id?: string }
  /** Image properties (opacity, aspect lock, rotation, crop). */
  | { type: 'image'; id: string }
  /** v0.9.6 Component List / BOM preview (selection or entire drawing). */
  | { type: 'bom'; scope: 'selection' | 'drawing' }
  /** v0.9.6 table editor (cells, column widths, style, Refresh BOM). */
  | { type: 'table'; id: string }
  /** Refresh BOM would replace cells edited by hand: ask first. */
  | { type: 'bom-refresh'; id: string; conflicts: number }
  /** LTspice import summary: the chosen file's bytes, or why it could not be read. */
  | { type: 'import-ltspice'; fileName: string; bytes?: Uint8Array; error?: string }
  /** V2 M7: experiment templates (read-only; starting one opens a copy). */
  | { type: 'experiments' }
  | { type: 'examples' }
  | { type: 'share' }
  /** V2.1 Lesson Recorder: settings before, result after a recording (never during one). */
  | { type: 'recorder' }
  | { type: 'recording' }
  | { type: 'help' };

/** Right-click menu for annotation shapes (screen coordinates inside the canvas). */
export interface ContextMenu {
  x: number;
  y: number;
  /** Set for a configurable instrument (no stacking commands, Edit opens its properties). */
  component?: string;
  /** Several parts selected with a breadboard: attach / detach, duplicate and delete only. */
  attach?: boolean;
  /** Right-click on a selected flexible jumper wire: add a bend point at `at` / remove `index`. */
  bend?: { wire: string; at: Point; index?: number };
  /** Right-click on a cell of the one selected table (row -1 = header). */
  cell?: TableCell;
}

/** A table cell (v0.9.6): table shape id, row (-1 = header) and column. */
export interface TableCell {
  id: string;
  row: number;
  col: number;
}

const HISTORY_LIMIT = 200;

export interface EditorState {
  doc: SchematicDoc;
  past: SchematicDoc[];
  future: SchematicDoc[];
  dirty: boolean;
  fileName: string | null;

  view: ViewState;
  viewport: { width: number; height: number };
  settings: Settings;
  selection: string[];
  hover: Hit | null;
  /** Cursor in world coordinates (snapped). */
  cursor: Point;
  /** Pointer in world coordinates (not snapped): picks pins for No Connect markers. */
  pointer: Point;
  /** v0.9.4: temporary smart alignment guides (editor overlay only, never saved or exported). */
  guides: SnapGuide[];
  tool: ToolState;
  dialog: Dialog;
  contextMenu: ContextMenu | null;
  /** The table cell being edited in place (session only, never saved). */
  tableEdit: TableCell | null;
  toast: { text: string; id: number } | null;
  sidebarOpen: boolean;

  customLibrary: Record<string, SymbolDef>;
  /** Standard Library symbols loaded from the server (read-only, `official: true`). */
  officialLibrary: Record<string, SymbolDef>;
  /** Problems while loading the Standard Library (shown as a non-blocking notice). */
  libraryWarnings: string[];
  recent: string[];
  clipboard: Clipboard | null;
  refImage: ReferenceImage | null;
  /** Colour applied to newly drawn wires; undefined = theme default. */
  wireColor: string | undefined;
  /**
   * The wire being drawn (or the next one) is a jumper wire. With `wireType` 'auto' it is set
   * when a wire starts, from its starting anchor, and stays until the wire is finished.
   */
  jumperWires: boolean;
  /** v0.9.4: new wire type: 'auto' (from the starting anchor, default), or a manual choice. */
  wireType: WireType;
  /** v0.9.4 step markers: Auto Increment, and the number the next marker shows. */
  stepAuto: boolean;
  stepNext: number;
  /** Routing of newly drawn jumper wires (v0.9.3; v0.9.4: Free Curve by default, remembered). */
  jumperRoute: JumperRoute;
  /**
   * v0.9.4 creation mode of new jumper wires: 'quick' (Quick Connect: a click on a pin, hole or
   * wire finishes, as before) or 'continuous' (clicks only add bend points; double-click / Enter
   * finishes, Backspace removes the last bend). Never used for schematic wires.
   */
  jumperMode: JumperMode;
  /** V2.1.10: connector ends of new jumper wires (Auto = editor/tools/autoEnds.ts rules). */
  jumperEnds: JumperEnds;
  /** Angled / curve jumper legs snap to 15° steps while drawing (off = free angles). */
  angleSnap: boolean;
  /** Last region chosen for Selected Region export (world units; session only, not saved). */
  exportRegion: Rect | null;
  /**
   * V2: the highlighted electrical net, anchored to a stable object id (session only, never saved;
   * re-resolved after every edit, drawn in the overlay only).
   */
  netHighlight: NetAnchor | null;
  /** V2: the Connections panel (connectivity diagnostics) is open. Session only. */
  connectionsOpen: boolean;

  // ── actions ──
  getSym: GetSym;
  /**
   * Definition used when placing a new part: the current library version of an official symbol,
   * even when the document still embeds an older copy of it (see adoptLibrarySymbol).
   */
  placeSym: GetSym;
  /** Replace the document and record history. */
  commit: (doc: SchematicDoc, base?: SchematicDoc) => void;
  /** Replace the document without history (live drag previews). */
  setDocTransient: (doc: SchematicDoc) => void;
  undo: () => void;
  redo: () => void;
  loadDocument: (doc: SchematicDoc, opts?: { fileName?: string | null; dirty?: boolean }) => void;
  markSaved: (fileName?: string | null) => void;

  setView: (v: ViewState) => void;
  setViewport: (w: number, h: number) => void;
  setSettings: (s: Partial<Settings>) => void;
  setSelection: (ids: string[]) => void;
  setHover: (h: Hit | null) => void;
  setCursor: (p: Point) => void;
  setPointer: (p: Point) => void;
  setGuides: (g: SnapGuide[]) => void;
  setTool: (t: ToolState) => void;
  setDialog: (d: Dialog) => void;
  setContextMenu: (m: ContextMenu | null) => void;
  setTableEdit: (c: TableCell | null) => void;
  showToast: (text: string) => void;
  toggleSidebar: () => void;

  setCustomLibrary: (lib: Record<string, SymbolDef>) => void;
  setOfficialLibrary: (lib: Record<string, SymbolDef>, warnings: string[]) => void;
  pushRecent: (symbolId: string) => void;
  setClipboard: (c: Clipboard | null) => void;
  setRefImage: (r: ReferenceImage | null) => void;
  setWireColor: (c: string | undefined) => void;
  setJumperWires: (on: boolean) => void;
  setWireType: (t: WireType) => void;
  setStepAuto: (on: boolean) => void;
  setStepNext: (n: number) => void;
  setJumperRoute: (r: JumperRoute) => void;
  setAngleSnap: (on: boolean) => void;
  setJumperMode: (m: JumperMode) => void;
  setJumperEnds: (e: JumperEnds) => void;
  setExportRegion: (r: Rect | null) => void;
  setNetHighlight: (a: NetAnchor | null) => void;
  setConnectionsOpen: (open: boolean) => void;
}

let toastId = 0;

export const DEFAULT_SETTINGS: Settings = {
  theme: 'monochrome',
  gridSize: GRID,
  gridVisible: true,
  snap: true,
  gridStyle: 'dots',
  gridOpacity: 1,
};

/**
 * V2 embeds: a guard that can refuse a commit (read-only embed modes, `share/embed.ts`). Absent in
 * the normal application, so editing is unchanged there.
 */
let commitGuard: ((next: SchematicDoc, prev: SchematicDoc) => boolean) | null = null;
// V2 Simulation Playback: while a run is replayed the drawing is locked (sim/playback/lock.ts).
export function setCommitGuard(g: typeof commitGuard) {
  commitGuard = g;
}

export const useEditor = create<EditorState>((set, get) => ({
  doc: emptyDoc(),
  past: [],
  future: [],
  dirty: false,
  fileName: null,

  view: { offsetX: 400, offsetY: 300, zoom: 1.5 },
  viewport: { width: 800, height: 600 },
  settings: { ...DEFAULT_SETTINGS },
  selection: [],
  hover: null,
  cursor: { x: 0, y: 0 },
  pointer: { x: 0, y: 0 },
  guides: [],
  tool: { kind: 'select' },
  dialog: null,
  contextMenu: null,
  tableEdit: null,
  toast: null,
  sidebarOpen: true,

  customLibrary: {},
  officialLibrary: {},
  libraryWarnings: [],
  recent: [],
  clipboard: null,
  refImage: null,
  wireColor: undefined,
  jumperWires: false,
  wireType: 'auto',
  stepAuto: true,
  stepNext: 1,
  jumperRoute: 'curve',
  jumperMode: 'quick',
  jumperEnds: 'auto',
  angleSnap: true,
  exportRegion: null,
  netHighlight: null,
  connectionsOpen: false,

  getSym: (id) => resolveSymbol(id, get().doc.symbols, get().officialLibrary, get().customLibrary),
  placeSym: (id) => resolveSymbol(id, get().officialLibrary, get().doc.symbols, get().customLibrary),

  commit: (next, base) =>
    set((s) => {
      const prev = base ?? s.doc;
      // A refused edit also undoes its live preview (the document before the operation).
      if ((commitGuard && !commitGuard(next, prev)) || !playbackAllows(next, prev)) return prev === s.doc ? {} : { doc: prev };
      // No Connect markers stay consistent in the same undo step: a marker whose pin got a wire
      // (or whose component was deleted) is removed here, whatever operation caused it.
      // Breadboard attachments likewise: a part stays mounted only while all its pins sit in holes
      // of its board; annotation attachments end with their board.
      const sym = (id: string) => resolveSymbol(id, next.symbols, s.officialLibrary, s.customLibrary);
      // Image data no image uses any more is dropped (undo restores it with the older snapshot).
      // V2 pinned probes on deleted parts / pins go in the same step.
      // V2.1.10: Auto connector ends follow what each flagged jumper touches now (drawn,
      // reconnected or moved), in the same step; a connector set by this edit is a manual choice.
      const doc = pruneProbes(pruneImages(pruneMounts(pruneNoConnects(applyAutoEnds(keepManualEnds(next, prev), sym), sym), sym)), sym);
      if (prev === doc) return {};
      return { doc, past: [...s.past, prev].slice(-HISTORY_LIMIT), future: [], dirty: true };
    }),
  setDocTransient: (doc) => {
    if (playbackAllows(doc, get().doc)) set({ doc });
  },
  undo: () =>
    set((s) => {
      if (!s.past.length || s.tool.kind === 'move' || playbackLocked()) return {};
      const prev = s.past[s.past.length - 1];
      return {
        doc: prev,
        past: s.past.slice(0, -1),
        future: [s.doc, ...s.future],
        selection: s.selection.filter((id) => existsIn(prev, id)),
        dirty: true,
      };
    }),
  redo: () =>
    set((s) => {
      if (!s.future.length || s.tool.kind === 'move' || playbackLocked()) return {};
      const next = s.future[0];
      return {
        doc: next,
        past: [...s.past, s.doc],
        future: s.future.slice(1),
        selection: s.selection.filter((id) => existsIn(next, id)),
        dirty: true,
      };
    }),
  loadDocument: (doc, opts) =>
    set({
      // Documents built before v0.4 have no shapes list.
      doc: doc.shapes ? doc : { ...doc, shapes: [] },
      past: [],
      future: [],
      selection: [],
      hover: null,
      tool: { kind: 'select' },
      netHighlight: null,
      dirty: opts?.dirty ?? false,
      fileName: opts?.fileName ?? null,
    }),
  markSaved: (fileName) => set((s) => ({ dirty: false, fileName: fileName === undefined ? s.fileName : fileName })),

  setView: (view) => set({ view }),
  setViewport: (width, height) => set({ viewport: { width, height } }),
  setSettings: (p) => set((s) => ({ settings: { ...s.settings, ...p } })),
  setSelection: (selection) => set({ selection }),
  setHover: (hover) => {
    const h = get().hover;
    if (h === hover) return;
    if (h && hover && h.type === hover.type && 'id' in h && 'id' in hover && h.id === hover.id &&
      (h.type !== 'label' || (hover.type === 'label' && h.which === hover.which))) return;
    set({ hover });
  },
  setCursor: (cursor) => {
    const c = get().cursor;
    if (c.x !== cursor.x || c.y !== cursor.y) set({ cursor });
  },
  setPointer: (pointer) => set({ pointer }),
  setGuides: (guides) => {
    const g = get().guides;
    if (!g.length && !guides.length) return;
    if (g.length === guides.length && g.every((a, i) => a.axis === guides[i].axis && a.value === guides[i].value && a.from.x === guides[i].from.x && a.from.y === guides[i].from.y && a.to.x === guides[i].to.x && a.to.y === guides[i].to.y && a.kind === guides[i].kind)) return;
    set({ guides });
  },
  // Guides belong to the wire tool: any tool change clears them.
  setTool: (tool) => set(tool.kind === 'wire' ? { tool } : { tool, guides: [] }),
  setDialog: (dialog) => set({ dialog, contextMenu: null }),
  setContextMenu: (contextMenu) => set({ contextMenu }),
  setTableEdit: (tableEdit) => set({ tableEdit }),
  showToast: (text) => set({ toast: { text, id: ++toastId } }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),

  setCustomLibrary: (customLibrary) => set({ customLibrary }),
  setOfficialLibrary: (officialLibrary, libraryWarnings) => set({ officialLibrary, libraryWarnings }),
  pushRecent: (id) => set((s) => ({ recent: [id, ...s.recent.filter((r) => r !== id)].slice(0, 8) })),
  setClipboard: (clipboard) => set({ clipboard }),
  setRefImage: (refImage) => set({ refImage, dirty: true }),
  setWireColor: (wireColor) => set({ wireColor }),
  setJumperWires: (jumperWires) => set({ jumperWires }),
  setStepAuto: (stepAuto) => set({ stepAuto }),
  setStepNext: (n) => set({ stepNext: Math.min(9999, Math.max(1, Math.floor(Number.isFinite(n) ? n : 1))) }),
  setWireType: (wireType) => set(wireType === 'auto' ? { wireType } : { wireType, jumperWires: wireType === 'jumper' }),
  setJumperRoute: (jumperRoute) => set({ jumperRoute }),
  setAngleSnap: (angleSnap) => set({ angleSnap }),
  setJumperMode: (jumperMode) => set({ jumperMode }),
  setJumperEnds: (jumperEnds) => set({ jumperEnds }),
  setExportRegion: (exportRegion) => set({ exportRegion }),
  setNetHighlight: (netHighlight) => set({ netHighlight }),
  setConnectionsOpen: (connectionsOpen) => set({ connectionsOpen }),
}));

function existsIn(doc: SchematicDoc, id: string): boolean {
  return (
    doc.components.some((c) => c.id === id) ||
    doc.wires.some((w) => w.id === id) ||
    doc.junctions.some((j) => j.id === id) ||
    doc.texts.some((t) => t.id === id) ||
    (doc.shapes ?? []).some((s) => s.id === id) ||
    (doc.noConnects ?? []).some((m) => m.id === id)
  );
}

export const getSym: GetSym = (id) => useEditor.getState().getSym(id);
