import { markAutoEnds } from './tools/autoEnds';
import type { Point, Rect, SchematicDoc, Shape, SymbolDef, TextAlign } from '../types';
import { useEditor, type ToolState } from '../store/editorStore';
import { cellUnder, finishColDrag } from './table/tableActions';
import {
  cleanWires,
  commitFlexibleWire,
  addComponent,
  addShape,
  addText,
  allIds,
  commitWirePath,
  connectAt,
  createComponent,
  deleteItems,
  dragItems,
  extractClipboard,
  addWirePath,
  splitWiresAt,
  isEmptyDoc,
  mirrorItems,
  normalizeAfterEdit,
  pasteClipboard,
  rotateItems,
  rubberBand,
  selectionRect,
  stackShapes,
  transformPivot,
  translateItems,
  updateComponent,
  updateText,
} from './tools/docOps';
import { allAnchors, wireAt, wireEndpoints } from './geometry/hitTest';
import { componentOrientation, docBounds, pinWorldPositions } from './geometry/bounds';
import { hasCustomLeads, hasLeads } from './geometry/leads';
import { resetLeads, setLeadTip } from './tools/leads';
import { fitRect, zoomAt } from './geometry/view';
import { mirrorX, mirrorY, rotateCCW, worldToLocal } from './geometry/orientation';
import { distToSegment, nearestPoint, orthoRoute, pointKey, samePoint, snapPoint } from './geometry/snap';
import { projectOnSegment, wireIntersections } from './geometry/junctions';
import { ALIGN_PX, CONNECT_PX, cleanWirePath, routePosture, smartSnap, type AlignLock } from './geometry/smartSnap';
import { visibleWorldRect } from './geometry/view';
import { layerTargetIds, reorderLayers } from './geometry/layerOrder';
import { MAX_BEND_POINTS, bendInsertIndex, isFlexible, snapAngle, wireCenterline, wirePoints, type JumperRoute } from './geometry/jumperPath';
import { cancelCrop } from './images/imageActions';
import {
  createShape,
  hasRotateHandle,
  isLine,
  resizeShape,
  rotateHandlePos,
  rotationToward,
  ROTATE_HANDLE_PX,
  shapeBox,
  shapeHandles,
  type ShapeHandle,
  type ShapePreset,
  type StackOp,
} from './geometry/shapes';
import { newId } from '../utils/id';
import { toggleNoConnect } from './tools/noConnect';
import { autoIsJumper, symbolWireKind } from './tools/wireType';
import { pinAlign, type PinLock } from './geometry/pinGuides';
import { alignDoc, alignUnits, type AlignOp } from './tools/align';
import { createGraphic } from './graphics/create';
import { GRAPHIC_BY_ID } from './graphics/templates';
import { moveGuides, resizeSnap, sizeGuides } from './geometry/objectGuides';
import { componentBodyRect, textItemLayout, unionRect } from './geometry/bounds';
import type { SnapGuide } from './geometry/smartSnap';
import { dragRegion, regionFromPoints, regionGripAt, validRegion, type RegionGrip } from './tools/region';
import { attachAnnotations, attachParts, boardFit, detachParts, hasBoard, holeUnder, settleMounts, withAssemblies } from './tools/breadboard';
import { isAttachable, isBreadboard, isMountable } from '../library/breadboard';
import { PITCH } from '../library/breadboard/geometry';

/** How far (world units) a moved / placed part may jump to seat its whole footprint in holes. */
const SEAT_TOL = PITCH * 0.6;

const st = () => useEditor.getState();

// ───────────────────────── Targets ─────────────────────────

/** KiCad-style target: the selection if any, otherwise the object under the cursor. */
export function targetIds(): string[] {
  const s = st();
  if (s.selection.length) return s.selection;
  const h = s.hover;
  if (!h || h.type === 'refimage') return [];
  return [h.id];
}

export function select(ids: string[]) {
  st().setSelection(ids);
}

export function selectAll() {
  const s = st();
  s.setTool({ kind: 'select' });
  s.setSelection(allIds(s.doc));
}

// ───────────────────────── Cancel ─────────────────────────

/** Escape: safely cancel whatever is in progress, then clear the selection. */
export function escape() {
  const s = st();
  const t = s.tool;
  if (s.contextMenu) s.setContextMenu(null);
  if (t.kind === 'move') {
    cancelMove();
    return;
  }
  if (t.kind === 'resize') {
    finishResize(true);
    return;
  }
  if (t.kind === 'rotate') {
    finishRotate(true);
    return;
  }
  if (t.kind === 'tableCol') {
    finishColDrag(true);
    return;
  }
  if (t.kind === 'bend') {
    finishBend(true);
    return;
  }
  if (t.kind === 'leads') {
    // Esc while dragging a tip cancels that drag; otherwise it leaves lead editing.
    if (t.drag) finishLeadDrag(true);
    else exitLeadEdit();
    return;
  }
  if (t.kind === 'crop') {
    cancelCrop();
    return;
  }
  if (t.kind === 'region') {
    cancelRegion();
    return;
  }
  if (t.kind === 'wire') {
    if (t.points.length && continuousJumper()) {
      // Continuous jumper drawing: Esc cancels the whole wire being drawn (nothing is added).
      s.setTool({ kind: 'wire', points: [], horizontalFirst: null });
      return;
    }
    if (t.points.length >= 2) {
      // Keep the clicked part, discard the live preview.
      s.commit(commitDrawnWire(s.doc, t.points));
    }
    if (t.points.length) s.setTool({ kind: 'wire', points: [], horizontalFirst: null });
    else s.setTool({ kind: 'select' });
    return;
  }
  if (t.kind !== 'select') {
    s.setTool({ kind: 'select' });
    return;
  }
  s.setSelection([]);
}

export function setSelectTool() {
  const s = st();
  if (s.tool.kind === 'move') cancelMove();
  if (s.tool.kind === 'wire' && s.tool.points.length >= 2) escape();
  s.setTool({ kind: 'select' });
}

// ───────────────────────── Placement ─────────────────────────

export function startPlace(symbolId: string) {
  const s = st();
  if (s.tool.kind === 'move') cancelMove();
  s.setSelection([]);
  s.setTool({ kind: 'place', symbolId, rotation: 0, mirror: false });
  s.pushRecent(symbolId);
}

export function placeAt(p: Point) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'place') return;
  const sym = s.placeSym(t.symbolId);
  const c = createComponent(s.doc, sym, p, t.rotation, t.mirror);
  s.commit(settleMounts(addComponent(s.doc, c, sym), [c.id], s.getSym));
  s.setSelection([]);
}

// ───────────────────────── Rotate / mirror ─────────────────────────

export function rotate() {
  const s = st();
  const t = s.tool;
  if (t.kind === 'place') {
    s.setTool({ ...t, ...rotateCCW(t) });
    return;
  }
  if (t.kind === 'move') {
    transformMoving((doc, ids) => rotateItems(doc, ids, s.cursor));
    return;
  }
  const targets = new Set(targetIds());
  if (!targets.size) return;
  const pivot = transformPivot(s.doc, targets, s.getSym, s.settings.gridSize);
  if (!pivot) return;
  s.commit(transformTargets(targets, (doc, ids) => rotateItems(doc, ids, pivot)));
}

/**
 * Rotate / mirror targets. A breadboard takes its whole assembly along and wires to outside parts
 * follow their holes; parts rotated on a board stay attached only if all pins land on holes.
 */
function transformTargets(targets: Set<string>, fn: (doc: SchematicDoc, ids: Set<string>) => SchematicDoc): SchematicDoc {
  const s = st();
  const ids = withAssemblies(s.doc, targets, s.getSym);
  if (hasBoard(s.doc, ids, s.getSym)) return rubberBand(s.doc, ids, fn(s.doc, ids), s.getSym);
  return settleMounts(fn(s.doc, ids), ids, s.getSym);
}

export function mirror(axis: 'x' | 'y') {
  const s = st();
  const t = s.tool;
  if (t.kind === 'place') {
    s.setTool({ ...t, ...(axis === 'x' ? mirrorX(t) : mirrorY(t)) });
    return;
  }
  if (t.kind === 'move') {
    if (hasBoard(t.orig, new Set(t.ids), s.getSym)) {
      s.showToast('Breadboards cannot be mirrored; rotate them instead');
      return;
    }
    transformMoving((doc, ids) => mirrorItems(doc, ids, s.cursor, axis));
    return;
  }
  const targets = new Set(targetIds());
  if (!targets.size) return;
  if (hasBoard(s.doc, targets, s.getSym)) {
    s.showToast('Breadboards cannot be mirrored (their printed labels would read backwards); rotate them instead');
    return;
  }
  const pivot = transformPivot(s.doc, targets, s.getSym, s.settings.gridSize);
  if (!pivot) return;
  s.commit(transformTargets(targets, (doc, ids) => mirrorItems(doc, ids, pivot, axis)));
}

/** Pick radius for a pin under the pointer (X = No Connect), in screen pixels. */
const PIN_PICK_PX = 8;

/**
 * X key. Mirror (X) keeps priority while placing or moving and for a selection. Otherwise, with
 * the pointer on a pin, X toggles a No Connect marker there (KiCad-style); on a marker it removes
 * it; anywhere else it mirrors the hovered object as before.
 */
export function xKey() {
  const s = st();
  const t = s.tool;
  if (t.kind === 'place' || t.kind === 'move' || s.selection.length) {
    mirror('x');
    return;
  }
  if (t.kind === 'select' || t.kind === 'wire') {
    const h = s.hover;
    if (h?.type === 'noconnect') {
      s.commit(deleteItems(s.doc, [h.id]));
      s.setHover(null);
      return;
    }
    const r = toggleNoConnect(s.doc, s.pointer, PIN_PICK_PX / s.view.zoom, s.getSym);
    if (r.doc) {
      s.commit(r.doc);
      s.setHover(null);
      return;
    }
    if (r.outcome === 'connected') {
      s.showToast('This pin is already connected: no No Connect marker added');
      return;
    }
  }
  mirror('x');
}

/** Apply a transform to items being moved: rebase the move on the transformed state. */
function transformMoving(fn: (doc: SchematicDoc, ids: Set<string>) => SchematicDoc) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'move') return;
  const ids = new Set(t.ids);
  // Bake the current displacement into the origin document, then transform it.
  const d = { x: s.cursor.x - t.origin.x, y: s.cursor.y - t.origin.y };
  let orig: SchematicDoc;
  if (t.keepWires && hasBoard(t.orig, ids, s.getSym)) {
    // A breadboard assembly: wires to outside parts stay on their holes through the rotation.
    const current = dragItems(t.orig, ids, d, s.getSym);
    orig = rubberBand(current, ids, fn(current, ids), s.getSym);
  } else {
    orig = fn(translateItems(t.orig, ids, d), ids);
  }
  s.setTool({ ...t, orig, origin: { ...s.cursor } });
  s.setDocTransient(orig);
}

// ───────────────────────── Move / drag ─────────────────────────

/** M (keepWires=false) / G (keepWires=true): the targets follow the cursor until click or Esc. */
export function startMove(keepWires: boolean, viaMouse = false, targets = targetIds(), origin = st().cursor) {
  const s = st();
  if (!targets.length || s.tool.kind === 'move') return;
  // A breadboard moves with everything inserted into or attached to it.
  const ids = [...withAssemblies(s.doc, new Set(targets), s.getSym)];
  s.setSelection(ids);
  s.setTool({
    kind: 'move',
    ids,
    origin: { ...origin },
    orig: s.doc,
    keepWires,
    viaMouse,
    historyBase: s.doc,
    label: keepWires ? 'Drag' : 'Move',
  });
}

export function updateMove(p: Point, free = false) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'move') return;
  let d = { x: p.x - t.origin.x, y: p.y - t.origin.y };
  const ids = new Set(t.ids);
  const d0 = d;
  // Without grid snap, still let pins / wire ends lock onto nearby connection points.
  if (!s.settings.snap) d = snapDeltaToAnchors(movingAnchors(t.orig, ids), staticAnchors(t.orig, ids), d);
  d = seatDelta(t.orig, ids, d);
  d = guideDelta(t.orig, ids, d, free, d.x !== d0.x || d.y !== d0.y);
  s.setDocTransient(t.keepWires ? dragItems(t.orig, ids, d, s.getSym) : translateItems(t.orig, ids, d));
}

export function finishMove() {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'move') return;
  s.setTool({ kind: 'select' });
  if (s.doc === t.historyBase) return;
  const doc = settleMounts(normalizeAfterEdit(t.historyBase, s.doc), t.ids, s.getSym);
  s.commit(doc, t.historyBase);
  s.setSelection(s.selection.filter((id) => allIds(doc).includes(id)));
}

// ───────────────────────── Smart Guides (v0.9.4) ─────────────────────────

/** Screen pixels within which a moved / resized object snaps to a guide. */
export const GUIDE_PX = 6;
let guideLock: { x?: number; y?: number } = {};
let guideCache: { orig: SchematicDoc; key: string; base: Rect | null; others: Rect[]; pins: { moving: Point[]; targets: Point[] } | null } | null = null;
let pinLock: PinLock = {};
let placeCache: { doc: SchematicDoc; targets: Point[] } | null = null;

/** Is this symbol aligned by its pins (schematic symbols and Block Diagrams)? */
const pinAligned = (sym: SymbolDef) => {
  const k = symbolWireKind(sym);
  return k === 'symbol' || k === 'block';
};

/** World pin positions (rotation, mirror, scale applied) of the pin-aligned components passing `keep`. */
function schematicPins(doc: SchematicDoc, keep: (id: string) => boolean): Point[] {
  const s = st();
  const out: Point[] = [];
  for (const c of doc.components) {
    if (!keep(c.id)) continue;
    const sym = s.getSym(c.symbolId);
    if (pinAligned(sym)) out.push(...pinWorldPositions(c, sym));
  }
  return out;
}

/** Pins of other schematic components near the visible area (what moving / placed pins align to). */
function pinTargets(doc: SchematicDoc, ids: Set<string>): Point[] {
  const s = st();
  const vr = visibleWorldRect(s.view, s.viewport.width, s.viewport.height);
  const m = 200 / s.view.zoom;
  const near = (p: Point) => p.x > vr.x - m && p.x < vr.x + vr.w + m && p.y > vr.y - m && p.y < vr.y + vr.h + m;
  return schematicPins(doc, (id) => !ids.has(id)).filter(near).slice(0, 2000);
}

/** Bounds of the other objects worth aligning to: shapes, components and texts near the view. */
function guideTargets(doc: SchematicDoc, ids: Set<string>): Rect[] {
  const s = st();
  const vr = visibleWorldRect(s.view, s.viewport.width, s.viewport.height);
  const m = 200 / s.view.zoom;
  const near = (r: Rect) => r.x < vr.x + vr.w + m && r.x + r.w > vr.x - m && r.y < vr.y + vr.h + m && r.y + r.h > vr.y - m;
  const out: Rect[] = [];
  for (const r of objectRects(doc, (id) => !ids.has(id))) out.push(r);
  return out.filter(near).slice(0, 400);
}

/** Layout boxes of shapes, components and texts passing `keep` (what guides align). */
function objectRects(doc: SchematicDoc, keep: (id: string) => boolean): Rect[] {
  const s = st();
  const out: Rect[] = [];
  for (const sh of doc.shapes ?? []) if (keep(sh.id)) out.push(shapeBox(sh));
  for (const c of doc.components) if (keep(c.id)) out.push(componentBodyRect(c, s.getSym(c.symbolId)));
  for (const t of doc.texts) if (keep(t.id)) out.push(textItemLayout(t).rect);
  return out;
}

/**
 * Smart Guides while moving: dashed edge / centre / equal-spacing guides (overlay only). Moves of
 * annotations snap gently to them (also with Grid Snap off); moves of circuit objects (parts,
 * wires, labels) snap only with Grid Snap off and when no pin / seat snap is active, so pins
 * stay on the grid; otherwise guides show only exact alignment. `free` (Alt): no guides.
 */
function guideDelta(orig: SchematicDoc, ids: Set<string>, d: Point, free: boolean, pinned: boolean): Point {
  const s = st();
  if (free) {
    guideLock = {};
    s.setGuides([]);
    return d;
  }
  const key = [...ids].join(',');
  if (!guideCache || guideCache.orig !== orig || guideCache.key !== key) {
    const own = objectRects(orig, (id) => ids.has(id)).reduce<Rect | null>((a, r) => unionRect(a, r), null);
    const moving = schematicPins(orig, (id) => ids.has(id));
    guideCache = {
      orig,
      key,
      base: own ?? selectionRect(orig, ids, s.getSym),
      others: guideTargets(orig, ids),
      pins: moving.length ? { moving, targets: pinTargets(orig, ids) } : null,
    };
    guideLock = {};
    pinLock = {};
  }
  // v0.9.9: schematic symbols / Block Diagrams align by their pins (connection points).
  if (guideCache.pins) {
    const { moving, targets } = guideCache.pins;
    const tol = !s.settings.snap && !pinned ? GUIDE_PX / s.view.zoom : 0;
    const r = pinAlign(moving.map((p) => ({ x: p.x + d.x, y: p.y + d.y })), targets, tol, tol ? pinLock : {});
    pinLock = tol ? r.lock : {};
    s.setGuides(r.guides);
    return { x: d.x + r.d.x, y: d.y + r.d.y };
  }
  const base = guideCache.base;
  if (!base) return d;
  const circuit =
    orig.components.some((c) => ids.has(c.id)) || orig.wires.some((w) => ids.has(w.id)) || orig.junctions.some((j) => ids.has(j.id)) || orig.texts.some((t) => ids.has(t.id) && t.kind === 'label');
  const snap = !circuit || (!s.settings.snap && !pinned);
  const r = moveGuides({ ...base, x: base.x + d.x, y: base.y + d.y }, guideCache.others, snap ? GUIDE_PX / s.view.zoom : 0.01, snap ? guideLock : {});
  guideLock = snap ? r.lock : {};
  s.setGuides(r.guides);
  return snap ? { x: d.x + r.d.x, y: d.y + r.d.y } : d;
}

/** Connection points carried by the moving items. */
function movingAnchors(doc: SchematicDoc, ids: Set<string>): Point[] {
  const s = st();
  const out: Point[] = [];
  for (const c of doc.components) if (ids.has(c.id)) out.push(...pinWorldPositions(c, s.getSym(c.symbolId)));
  for (const w of doc.wires) if (ids.has(w.id)) out.push(w.a, w.b);
  return out;
}

/** Connection points that stay put (pins of other parts, ends of other wires). */
function staticAnchors(doc: SchematicDoc, ids: Set<string>): Point[] {
  const s = st();
  const moving = new Set(movingAnchors(doc, ids).map(pointKey));
  const out: Point[] = [];
  for (const c of doc.components) if (!ids.has(c.id)) out.push(...pinWorldPositions(c, s.getSym(c.symbolId)));
  for (const w of doc.wires) if (!ids.has(w.id)) out.push(w.a, w.b);
  return out.filter((p) => !moving.has(pointKey(p)));
}

/** Adjust a displacement so the closest moving anchor lands exactly on a static one (if near). */
export function snapDeltaToAnchors(moving: Point[], fixed: Point[], d: Point): Point {
  if (!moving.length || !fixed.length) return d;
  const r = ANCHOR_SNAP_PX / st().view.zoom;
  let best: Point | null = null;
  let bestD = r;
  for (const m of moving) {
    const at = { x: m.x + d.x, y: m.y + d.y };
    for (const f of fixed) {
      const dd = Math.hypot(at.x - f.x, at.y - f.y);
      if (dd <= bestD) {
        bestD = dd;
        best = { x: f.x - m.x, y: f.y - m.y };
      }
    }
  }
  return best ?? d;
}

/**
 * Moving physical parts over a breadboard (not the board itself): shift the displacement so the
 * lead part's whole footprint sits in holes, when such a seat is within SEAT_TOL.
 */
function seatDelta(orig: SchematicDoc, ids: Set<string>, d: Point): Point {
  const s = st();
  if (hasBoard(orig, ids, s.getSym)) return d;
  const lead = orig.components.find((c) => ids.has(c.id) && isMountable(s.getSym(c.symbolId)));
  if (!lead) return d;
  const moved = { ...lead, x: lead.x + d.x, y: lead.y + d.y };
  const fit = boardFit(orig, moved, s.getSym(lead.symbolId), s.getSym, SEAT_TOL, ids);
  return fit ? { x: d.x + fit.d.x, y: d.y + fit.d.y } : d;
}

/** Placement cursor: grid (or pins onto nearby anchors without grid), then seat on a breadboard. */
export function placeSnap(raw: Point, free = false): Point {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'place') return snapPoint(raw, s.settings.gridSize, s.settings.snap);
  const p = placeSnapBase(raw);
  const sym = s.placeSym(t.symbolId);
  if (pinAligned(sym)) return placePinGuides(raw, p, sym, free);
  if (!isMountable(sym)) return p;
  const ghost = { id: '', symbolId: sym.id, name: '', ref: '', value: '', x: p.x, y: p.y, rotation: t.rotation, mirror: t.mirror, showRef: false, showValue: false };
  const fit = boardFit(s.doc, ghost, sym, s.getSym, SEAT_TOL);
  return fit ? { x: p.x + fit.d.x, y: p.y + fit.d.y } : p;
}

/**
 * v0.9.9 initial placement of a schematic symbol: pin alignment guides to other schematic pins.
 * Grid Snap off: snaps within GUIDE_PX (unless a pin already locked onto a connection point);
 * Grid Snap on: guides for exact alignment only, so the grid holds. Alt: no guides.
 */
function placePinGuides(raw: Point, p: Point, sym: SymbolDef, free: boolean): Point {
  const s = st();
  const t = s.tool;
  if (free || t.kind !== 'place') {
    pinLock = {};
    s.setGuides([]);
    return p;
  }
  if (!placeCache || placeCache.doc !== s.doc) placeCache = { doc: s.doc, targets: pinTargets(s.doc, new Set()) };
  const pins = pinWorldPositions({ id: '', symbolId: sym.id, name: '', ref: '', value: '', x: p.x, y: p.y, rotation: t.rotation, mirror: t.mirror, showRef: false, showValue: false }, sym);
  const pinned = !s.settings.snap && (p.x !== raw.x || p.y !== raw.y);
  const tol = !s.settings.snap && !pinned ? GUIDE_PX / s.view.zoom : 0;
  const r = pinAlign(pins, placeCache.targets, tol, tol ? pinLock : {});
  pinLock = tol ? r.lock : {};
  s.setGuides(r.guides);
  return { x: p.x + r.d.x, y: p.y + r.d.y };
}

function placeSnapBase(raw: Point): Point {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'place' || s.settings.snap) return snapPoint(raw, s.settings.gridSize, s.settings.snap);
  const sym = s.placeSym(t.symbolId);
  const pins = pinWorldPositions(
    { id: '', symbolId: sym.id, name: '', ref: '', value: '', x: 0, y: 0, rotation: t.rotation, mirror: t.mirror, showRef: false, showValue: false },
    sym,
  );
  const all = [...allAnchors(s.doc, s.getSym), ...wireEndpoints(s.doc)];
  return snapDeltaToAnchors(pins, all, raw);
}

export function cancelMove() {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'move') return;
  s.setDocTransient(t.historyBase);
  s.setTool({ kind: 'select' });
  s.setSelection(s.selection.filter((id) => allIds(t.historyBase).includes(id)));
}

// ───────────────────────── Delete / clipboard ─────────────────────────

export function deleteTargets() {
  const s = st();
  if (s.tool.kind === 'move') return;
  if (s.tool.kind === 'wire' && s.tool.points.length) {
    // Backspace-like: remove the last corner of an unfinished wire.
    const pts = s.tool.points.slice(0, -1);
    s.setTool({ ...s.tool, points: pts });
    return;
  }
  const ids = targetIds();
  if (!ids.length) return;
  s.commit(deleteItems(s.doc, ids, s.getSym));
  s.setSelection([]);
  s.setHover(null);
}

export function copy() {
  const s = st();
  const ids = [...withAssemblies(s.doc, new Set(targetIds()), s.getSym)];
  if (!ids.length) return;
  s.setClipboard(extractClipboard(s.doc, new Set(ids)));
  s.showToast(`Copied ${ids.length} object${ids.length > 1 ? 's' : ''}`);
}

/** Paste: pasted objects follow the cursor until clicked into place (Esc cancels). */
export function paste() {
  const s = st();
  const clip = s.clipboard;
  if (!clip || s.tool.kind === 'move') return;
  const tmpDoc: SchematicDoc = { ...clip, symbols: clip.symbols };
  const r = selectionRect(tmpDoc, new Set(allIds(tmpDoc)), s.getSym);
  if (!r) return;
  const anchor = snapPoint({ x: r.x + r.w / 2, y: r.y + r.h / 2 }, s.settings.gridSize);
  const offset = { x: s.cursor.x - anchor.x, y: s.cursor.y - anchor.y };
  beginFloating(pasteClipboard(s.doc, clip, offset, s.getSym), 'Paste');
}

/** Ctrl+D: duplicate the targets; the copy follows the cursor. */
export function duplicate() {
  const s = st();
  const ids = withAssemblies(s.doc, new Set(targetIds()), s.getSym);
  if (!ids.size || s.tool.kind === 'move') return;
  const clip = extractClipboard(s.doc, ids);
  // KiCad-style: the copy starts on top of the original and follows the cursor.
  beginFloating(pasteClipboard(s.doc, clip, { x: 0, y: 0 }, s.getSym), 'Duplicate');
}

function beginFloating(res: { doc: SchematicDoc; ids: string[] }, label: string) {
  const s = st();
  const base = s.doc;
  s.setDocTransient(res.doc);
  s.setSelection(res.ids);
  s.setTool({
    kind: 'move',
    ids: res.ids,
    origin: { ...s.cursor },
    orig: res.doc,
    keepWires: false,
    viaMouse: false,
    historyBase: base,
    label,
  });
}

// ───────────────────────── Wires ─────────────────────────

/** Snap radius for anchors, in screen pixels. */
const ANCHOR_SNAP_PX = 10;
/** Grab tolerance of bend handles, in screen pixels (as the canvas uses for shape handles). */
export const HANDLE_TOL_PX = 6;

/** Alignment held from the previous pointer move (smart guide hysteresis). */
let alignLock: AlignLock = {};

/**
 * Cursor position for wire drawing (v0.9.4 smart snap, `geometry/smartSnap.ts`): pin anchors
 * win, then wire ends / junctions, then a point on a nearby wire (T-connections), then
 * horizontal / vertical alignment with pins, wire ends, junctions, straight wires and the wire
 * being drawn (dashed guides, visual only), then the grid (Snap On), else the free cursor.
 * Connection snaps stay active when grid snap is off and use the true (possibly off-grid)
 * coordinate. Tolerances are in screen pixels, so they behave the same at every zoom.
 */
export function wireSnap(raw: Point, guides = true): { p: Point; anchor: boolean } {
  const s = st();
  const z = s.view.zoom;
  const ordinary = s.doc.wires.filter((w) => !isFlexible(w));
  // Alignment targets: on screen (plus a margin), never breadboard holes (all on one lattice).
  const vr = visibleWorldRect(s.view, s.viewport.width, s.viewport.height);
  const m = 40 / z;
  const visible = (p: Point) => p.x >= vr.x - m && p.x <= vr.x + vr.w + m && p.y >= vr.y - m && p.y <= vr.y + vr.h + m;
  const holes = new Set(s.doc.components.filter((c) => isBreadboard(s.getSym(c.symbolId))).map((c) => c.id));
  const t = s.tool;
  const drawn = t.kind === 'wire' ? t.points : [];
  const alignPoints = guides
    ? [...allAnchors(s.doc, s.getSym, holes), ...wireEndpoints(s.doc), ...s.doc.junctions, ...drawn].filter(visible)
    : [];
  const r = smartSnap({
    raw,
    connectR: CONNECT_PX / z,
    alignR: ALIGN_PX / z,
    pins: allAnchors(s.doc, s.getSym),
    ends: [...wireEndpoints(s.doc), ...s.doc.junctions],
    wires: ordinary,
    alignPoints,
    alignSegments: guides ? ordinary.filter((w) => visible(w.a) || visible(w.b)) : [],
    grid: s.settings.gridSize,
    gridOn: s.settings.snap,
    lock: alignLock,
  });
  alignLock = r.lock;
  s.setGuides(r.guides);
  return { p: r.p, anchor: r.kind === 'pin' };
}

const round2 = (v: number) => Math.round(v * 100) / 100;

function nearestWire(p: Point, r: number) {
  let best: { a: Point; b: Point } | null = null;
  let bestD = r;
  for (const w of st().doc.wires) {
    // Flexible jumpers only connect at their ends (wire ends are snapped separately).
    if (isFlexible(w)) continue;
    const d = distToSegment(p, w.a, w.b);
    if (d <= bestD) {
      bestD = d;
      best = w;
    }
  }
  return best;
}

/** J target: a nearby wire crossing or wire end, else a point on a nearby wire, else the cursor. */
export function junctionSnap(p: Point): Point {
  const s = st();
  const r = ANCHOR_SNAP_PX / s.view.zoom;
  const c = nearestPoint(p, [...wireIntersections(s.doc.wires), ...wireEndpoints(s.doc)], r);
  if (c) return c;
  const w = nearestWire(p, r);
  return w ? projectOnSegment(p, w.a, w.b) : p;
}

export function startWireTool() {
  const s = st();
  if (s.tool.kind === 'move') cancelMove();
  s.setSelection([]);
  // KiCad: W starts drawing immediately at the cursor (locked onto a nearby pin / wire if any).
  const start = wireSnap(s.cursor).p;
  s.setCursor(start);
  beginWireType(start);
  s.setTool({ kind: 'wire', points: [start], horizontalFirst: null });
}

/**
 * v0.9.4 Automatic Wire Type: decide schematic / jumper once, from the anchor the wire starts
 * on; it stays locked until the wire is finished. Manual choices are left alone.
 */
function beginWireType(start: Point) {
  const s = st();
  if (s.wireType !== 'auto') return;
  const jumper = autoIsJumper(s.doc, start, s.getSym);
  if (jumper !== s.jumperWires) s.setJumperWires(jumper);
}

/** Route of newly drawn wires: angled / curve only for jumper wires. */
export function drawRoute(): JumperRoute {
  const s = st();
  return s.jumperWires ? s.jumperRoute : 'orthogonal';
}

/** Screen pixels: a jog shorter than this inside a freshly drawn path is treated as accidental. */
const TINY_JOG_PX = 4;

/**
 * v0.9.4: clean a freshly drawn orthogonal path (duplicate points, zero-length and back-tracking
 * segments, redundant collinear corners, tiny accidental jogs). Ends never move. The cleaned
 * path is used only if it touches exactly the same pins, wire ends and junctions as the drawn
 * one, so cleanup can never change what the wire connects to.
 */
function cleanDrawnPath(doc: SchematicDoc, pts: Point[]): Point[] {
  const s = st();
  const clean = cleanWirePath(pts, TINY_JOG_PX / s.view.zoom);
  const targets = [...allAnchors(doc, s.getSym), ...wireEndpoints(doc), ...doc.junctions];
  const touched = (path: Point[]) =>
    targets
      .filter((q) => path.some((a, i) => i > 0 && distToSegment(q, path[i - 1], a) < 0.01))
      .map(pointKey)
      .sort()
      .join(';');
  return touched(clean) === touched(pts) ? clean : pts;
}

/**
 * Continuous jumper drawing (v0.9.4): clicks add bend points and never finish the wire; it
 * connects only at its confirmed start and end. Schematic wires always use Quick connect.
 */
export function continuousJumper(): boolean {
  const s = st();
  return s.jumperWires && s.jumperMode === 'continuous';
}

/**
 * Commit a continuously drawn orthogonal jumper: its segments connect ONLY at the two outer
 * ends (another segment split where an end lands inside it). Corners never split other wires,
 * and other wires' ends never split the new path.
 */
function commitContinuousOrtho(doc: SchematicDoc, pts: Point[], color?: string): { doc: SchematicDoc; ids: string[] } {
  const others = new Set(doc.wires.map((w) => w.id));
  const r = addWirePath(doc, pts, color, true);
  if (!r.ids.length) return { doc, ids: [] };
  return { doc: cleanWires(splitWiresAt(r.doc, [pts[0], pts[pts.length - 1]], others)), ids: r.ids };
}

/**
 * Commit a drawn polyline as the current wire style (orthogonal segments or one flexible jumper).
 * V2.1.10: with Connectors = Auto a new jumper is flagged `autoEnds`; the commit then gives it
 * the connector ends of the Auto rules (editor/tools/autoEnds.ts).
 */
function commitDrawnWire(doc: SchematicDoc, pts: Point[]): SchematicDoc {
  const s = st();
  const route = drawRoute();
  const r =
    route === 'orthogonal' && continuousJumper()
      ? commitContinuousOrtho(doc, cleanDrawnPath(doc, pts), s.wireColor)
      : route === 'orthogonal'
        ? commitWirePath(doc, cleanDrawnPath(doc, pts), s.wireColor, s.jumperWires)
        : commitFlexibleWire(doc, pts, route, s.wireColor);
  return s.jumperWires && s.jumperEnds === 'auto' ? markAutoEnds(r.doc, r.ids) : r.doc;
}

/**
 * Next point of an angled / curve jumper leg: the cursor, turned to a 15° step when angle snap is
 * on. Pins and wire ends are never moved off (the snapped cursor already sits on them).
 */
function flexibleLegEnd(last: Point, cursor: Point): Point {
  const s = st();
  if (!s.angleSnap) return cursor;
  const targets = [...allAnchors(s.doc, s.getSym), ...wireEndpoints(s.doc)];
  if (targets.some((q) => samePoint(q, cursor))) return cursor;
  const q = snapAngle(last, cursor, 15);
  return { x: round2(q.x), y: round2(q.y) };
}

export function wirePreview(cursor: Point): Point[] {
  const t = st().tool;
  if (t.kind !== 'wire' || !t.points.length) return [];
  const last = t.points[t.points.length - 1];
  if (drawRoute() !== 'orthogonal') return [last, flexibleLegEnd(last, cursor)];
  const hf = t.horizontalFirst ?? Math.abs(cursor.x - last.x) >= Math.abs(cursor.y - last.y);
  return orthoRoute(last, cursor, hf);
}

/** Screen pixels the pointer must travel from a corner before the elbow posture is decided. */
export const POSTURE_PX = 8;

/**
 * Track the elbow posture of the leg being drawn (v0.9.4): decided by the first clear movement
 * after each corner and then held (direction hysteresis), so small hand movements near the
 * diagonal no longer flip the elbow. Uses the unsnapped pointer and a screen-space threshold.
 */
export function wireTrack(pointer: Point) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'wire' || !t.points.length || drawRoute() !== 'orthogonal') return;
  const last = t.points[t.points.length - 1];
  const next = routePosture(last, pointer, t.horizontalFirst, POSTURE_PX / s.view.zoom);
  if (next !== t.horizontalFirst) s.setTool({ ...t, horizontalFirst: next });
}

export function toggleWirePosture() {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'wire' || !t.points.length) return;
  const last = t.points[t.points.length - 1];
  const cur = t.horizontalFirst ?? Math.abs(s.cursor.x - last.x) >= Math.abs(s.cursor.y - last.y);
  s.setTool({ ...t, horizontalFirst: !cur });
}

/** Left click while the wire tool is active. */
export function wireClick(p: Point, isAnchor: boolean, finish = false) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'wire') return;
  if (!t.points.length) {
    beginWireType(p);
    s.setTool({ ...t, points: [p], horizontalFirst: null });
    return;
  }
  if (continuousJumper()) {
    continuousClick(p, finish);
    return;
  }
  const last = t.points[t.points.length - 1];
  const sameAsLast = samePoint(last, p);
  // Clicking the start point before anything was drawn does nothing.
  if (sameAsLast && t.points.length === 1) return;
  const route = wirePreview(p);
  const pts = sameAsLast ? t.points : [...t.points, ...route.slice(1)];
  // Finish on: explicit finish (double-click), a pin anchor, an existing wire, or clicking the same spot twice.
  const onWire = !sameAsLast && wireAt(s.doc, p) !== null;
  // A flexible jumper ends automatically once it has the most bend points it may hold.
  const full = drawRoute() !== 'orthogonal' && pts.length - 2 >= MAX_BEND_POINTS;
  if (finish || sameAsLast || isAnchor || onWire || full) {
    if (pts.length >= 2) s.commit(commitDrawnWire(s.doc, pts));
    s.setTool({ kind: 'wire', points: [], horizontalFirst: null });
    return;
  }
  s.setTool({ ...t, points: pts, horizontalFirst: null });
}

/** Screen pixels: a double-click second press this close to the last point finishes there. */
const DOUBLE_CLICK_PX = 4;

/**
 * A click (or Enter / double-click when `finish`) while drawing a continuous jumper. Single clicks
 * add bend points, wherever they land (holes, pins, wires): nothing auto-completes. Finishing
 * uses the last placed point when the finishing press is on it (no duplicate bend from a
 * double-click), else the given point becomes the end.
 */
function continuousClick(p: Point, finish: boolean) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'wire') return;
  const last = t.points[t.points.length - 1];
  const steps = t.steps ?? [];
  const near = Math.hypot(p.x - last.x, p.y - last.y) <= (finish ? DOUBLE_CLICK_PX / s.view.zoom : 0.01);
  const done = (pts: Point[]) => {
    if (pts.length >= 2) s.commit(commitDrawnWire(s.doc, pts));
    s.setTool({ kind: 'wire', points: [], horizontalFirst: null });
  };
  if (near) {
    // Same spot again: a double-click's second press (or Enter on the last point) finishes.
    if (finish && t.points.length >= 2) done(t.points);
    return;
  }
  const pts = [...t.points, ...wirePreview(p).slice(1)];
  if (finish) return done(pts);
  const full = drawRoute() !== 'orthogonal' && pts.length - 2 >= MAX_BEND_POINTS;
  if (full) {
    s.showToast(`A jumper wire can have at most ${MAX_BEND_POINTS} bend points: finished at the last click.`);
    return done(pts);
  }
  s.setTool({ ...t, points: pts, horizontalFirst: null, steps: [...steps, t.points.length] });
}

/** Backspace while drawing a continuous jumper: remove the most recent bend point. */
export function wireBackspace(): boolean {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'wire' || !continuousJumper() || !t.points.length) return false;
  const steps = t.steps ?? [];
  if (!steps.length) return true; // only the start: nothing to remove (Esc cancels)
  const keep = steps[steps.length - 1];
  s.setTool({ ...t, points: t.points.slice(0, keep), horizontalFirst: null, steps: steps.slice(0, -1) });
  return true;
}

/** Bend points placed so far in the jumper being drawn (continuous drawing status). */
export function drawnBendCount(): number {
  const t = st().tool;
  return t.kind === 'wire' ? (t.steps ?? []).length : 0;
}

// ───────────────────────── Junction / text / edit ─────────────────────────

/** J: explicitly connect wires at the cursor (splitting a crossing) and place a junction. */
export function addJunctionAtCursor() {
  const s = st();
  if (s.tool.kind === 'move') return;
  s.commit(connectAt(s.doc, junctionSnap(s.cursor)));
}

export function openTextDialog(kind: 'text' | 'label') {
  const s = st();
  if (s.tool.kind === 'move') return;
  s.setDialog({ type: 'text', at: { ...s.cursor }, textKind: kind });
}

export interface TextStyle {
  size?: number;
  rotation?: 0 | 90;
  color?: string;
  bold?: boolean;
  italic?: boolean;
  align?: TextAlign;
}

export function createText(at: Point, text: string, kind: 'text' | 'label', opts: TextStyle = {}) {
  const s = st();
  if (!text.trim()) return;
  const r = addText(s.doc, at, text, kind);
  s.commit(updateText(r.doc, r.id, opts));
  s.setSelection([]);
}

/** Open the wire colour editor for these wire ids (others = unaffected selected objects). */
export function editWireColor(ids: string[], others = 0) {
  const s = st();
  if (s.tool.kind === 'move' || !ids.length) return;
  s.setDialog({ type: 'wire-color', ids, others });
}

export function editTarget() {
  const s = st();
  const h = s.hover;
  if (s.selection.length > 1) {
    // Bulk edit: several shapes → shared shape style; otherwise the colour of the selected wires.
    const shapes = selectedShapeIds(s.selection);
    if (shapes.length) {
      editShapes(shapes);
      return;
    }
    const wireSet = new Set(s.doc.wires.map((w) => w.id));
    const wires = s.selection.filter((id) => wireSet.has(id));
    if (wires.length) editWireColor(wires, s.selection.length - wires.length);
    return;
  }
  const ids = s.selection.length === 1 ? s.selection : h && h.type !== 'refimage' ? [h.id] : [];
  const id = ids[0];
  if (!id) return;
  if ((s.doc.shapes ?? []).some((x) => x.id === id)) editShapes([id]);
  else if (s.doc.wires.some((w) => w.id === id)) editWireColor([id]);
  else if (s.doc.components.some((c) => c.id === id)) s.setDialog({ type: 'props', id });
  else {
    const t = s.doc.texts.find((x) => x.id === id);
    if (t) s.setDialog({ type: 'text', id, textKind: t.kind });
  }
}

export { updateComponent, updateText };

// ───────────────────────── Annotation shapes ─────────────────────────

const selectedShapeIds = (ids: string[]) => {
  const set = new Set(ids);
  return (st().doc.shapes ?? []).filter((x) => set.has(x.id)).map((x) => x.id);
};

/** Choose a shape from the Shapes menu: the next drag draws it. */
export function startShapeTool(preset: ShapePreset) {
  const s = st();
  if (s.tool.kind === 'move') cancelMove();
  if (s.tool.kind === 'wire' && s.tool.points.length >= 2) escape();
  s.setSelection([]);
  s.setHover(null);
  s.setTool({ kind: 'shape', preset });
}

/** Shift while drawing: lines snap to 45° steps, boxes become squares. */
function constrain(preset: ShapePreset, a: Point, b: Point, on: boolean): Point {
  if (!on) return b;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (preset === 'line' || preset === 'arrow' || preset === 'double-arrow') {
    const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    const len = Math.hypot(dx, dy);
    return { x: a.x + Math.round(Math.cos(ang) * len), y: a.y + Math.round(Math.sin(ang) * len) };
  }
  const m = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: a.x + Math.sign(dx || 1) * m, y: a.y + Math.sign(dy || 1) * m };
}

export function shapeDown(p: Point) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'shape') return;
  s.setTool({ ...t, draft: { a: { ...p }, b: { ...p } } });
}

export function shapeDrag(p: Point, shift: boolean) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'shape' || !t.draft) return;
  s.setTool({ ...t, draft: { a: t.draft.a, b: constrain(t.preset, t.draft.a, p, shift) } });
}

/** Mouse release: add the drawn shape, select it and return to the select tool. */
export function shapeUp() {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'shape' || !t.draft) return;
  const shape = createShape(t.preset, t.draft.a, t.draft.b, newId('s'));
  const base = s.doc;
  const doc = addShape(base, shape);
  s.setTool({ kind: 'select' });
  s.setSelection([shape.id]);
  if (shape.type === 'textbox') {
    // A new text box goes straight to its editor; Cancel removes it again.
    s.setDocTransient(doc);
    s.setDialog({ type: 'shape', ids: [shape.id], base });
  } else {
    s.commit(doc, base);
  }
}

/** Draft shape for the overlay preview. */
export function shapeDraft() {
  const t = st().tool;
  if (t.kind !== 'shape' || !t.draft) return null;
  return createShape(t.preset, t.draft.a, t.draft.b, 'draft');
}

/** Resize handle of the single selected shape under a world point (tolerance in world units). */
export function handleAt(p: Point, tol: number): { id: string; handle: ShapeHandle } | null {
  const s = st();
  if (s.selection.length !== 1) return null;
  const shape = (s.doc.shapes ?? []).find((x) => x.id === s.selection[0]);
  if (!shape) return null;
  for (const { h, p: hp } of shapeHandles(shape)) {
    if (Math.abs(hp.x - p.x) <= tol && Math.abs(hp.y - p.y) <= tol) return { id: shape.id, handle: h };
  }
  return null;
}

// ───────────────────────── Bend points (flexible jumper wires) ─────────────────────────

/** The one selected flexible jumper wire, if any (its bend handles are shown). */
export function bendWire() {
  const s = st();
  if (s.selection.length !== 1 || s.tool.kind === 'move') return null;
  const w = s.doc.wires.find((x) => x.id === s.selection[0]);
  return w && isFlexible(w) ? w : null;
}

/**
 * Handles of the selected flexible wire: one per bend point, plus one "add" handle in the middle
 * of every leg (on the drawn wire) that creates a bend point when dragged.
 */
export function bendHandles(): { p: Point; index: number; insert: boolean }[] {
  const w = bendWire();
  if (!w) return [];
  const pts = wirePoints(w);
  const line = wireCenterline(w);
  const out: { p: Point; index: number; insert: boolean }[] = (w.via ?? []).map((p, i) => ({ p, index: i, insert: false }));
  if ((w.via?.length ?? 0) >= MAX_BEND_POINTS) return out;
  for (let i = 0; i < pts.length - 1; i++) {
    const m = { x: (pts[i].x + pts[i + 1].x) / 2, y: (pts[i].y + pts[i + 1].y) / 2 };
    // The drawn wire point nearest the leg's middle (a curve does not pass through it).
    let best = m;
    let bd = Infinity;
    for (const q of line) {
      const d = Math.hypot(q.x - m.x, q.y - m.y);
      if (d < bd) (bd = d), (best = q);
    }
    out.push({ p: { x: round2(best.x), y: round2(best.y) }, index: i, insert: true });
  }
  return out;
}

/** Bend handle under a world point (tolerance in world units); bend points win over add handles. */
export function bendHandleAt(p: Point, tol: number): { id: string; index: number; insert: boolean } | null {
  const w = bendWire();
  if (!w) return null;
  const hs = bendHandles();
  const near = (h: { p: Point }) => Math.hypot(h.p.x - p.x, h.p.y - p.y) <= tol;
  const h = hs.find((x) => !x.insert && near(x)) ?? hs.find((x) => x.insert && near(x));
  return h ? { id: w.id, index: h.index, insert: h.insert } : null;
}

export function startBend(id: string, index: number, insert: boolean) {
  const s = st();
  s.setTool({ kind: 'bend', id, index, insert, orig: s.doc });
}

/** Bend point list of `w` with point `index` at p (inserted there when `insert`). */
function viaWith(via: Point[], index: number, insert: boolean, p: Point): Point[] {
  const v = via.map((q) => ({ ...q }));
  if (insert) v.splice(index, 0, { ...p });
  else v[index] = { ...p };
  return v;
}

export function updateBend(p: Point) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'bend') return;
  const q = { x: round2(p.x), y: round2(p.y) };
  s.setDocTransient({
    ...t.orig,
    wires: t.orig.wires.map((w) => (w.id === t.id ? { ...w, via: viaWith(w.via ?? [], t.index, t.insert, q) } : w)),
  });
}

export function finishBend(cancel = false) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'bend') return;
  s.setTool({ kind: 'select' });
  if (cancel) s.setDocTransient(t.orig);
  else if (s.doc !== t.orig) s.commit(s.doc, t.orig);
}

/** Add a bend point to a flexible wire at p (in the leg nearest to it). */
export function addBendPoint(id: string, p: Point) {
  const s = st();
  const w = s.doc.wires.find((x) => x.id === id);
  if (!w || !isFlexible(w)) return;
  if ((w.via?.length ?? 0) >= MAX_BEND_POINTS) {
    s.showToast(`A jumper wire can have at most ${MAX_BEND_POINTS} bend points.`);
    return;
  }
  const index = bendInsertIndex(w, p);
  const q = { x: round2(p.x), y: round2(p.y) };
  s.commit({ ...s.doc, wires: s.doc.wires.map((x) => (x.id === id ? { ...x, via: viaWith(x.via ?? [], index, true, q) } : x)) });
}

/** Remove bend point `index` of a flexible wire. */
export function removeBendPoint(id: string, index: number) {
  const s = st();
  const w = s.doc.wires.find((x) => x.id === id);
  if (!w || !isFlexible(w) || !w.via || index < 0 || index >= w.via.length) return;
  const via = w.via.filter((_, i) => i !== index);
  s.commit({
    ...s.doc,
    wires: s.doc.wires.map((x) => {
      if (x.id !== id) return x;
      const { via: _v, ...rest } = x;
      return via.length ? { ...rest, via } : rest;
    }),
  });
}

export function startResize(id: string, handle: ShapeHandle) {
  const s = st();
  s.setTool({ kind: 'resize', id, handle, orig: s.doc });
}

export function updateResize(p: Point, free = false) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'resize') return;
  const orig = (t.orig.shapes ?? []).find((x) => x.id === t.id);
  if (!orig) return;
  let q = p;
  const guides: SnapGuide[] = [];
  const h = t.handle;
  // Smart Guides on unrotated boxes: the moved edge snaps to other edges / centres / sizes.
  if (!free && h.kind === 'box' && !orig.rotation) {
    const others = guideTargets(t.orig, new Set([t.id]));
    const tol = GUIDE_PX / s.view.zoom;
    const sized: [Rect, 'x' | 'y'][] = [];
    if (h.hx) {
      const r = resizeSnap(p.x, h.hx > 0 ? orig.x : orig.x + orig.w, 'x', others, tol);
      q = { ...q, x: r.v };
      if (r.size) sized.push([r.size, 'x']);
    }
    if (h.hy) {
      const r = resizeSnap(p.y, h.hy > 0 ? orig.y : orig.y + orig.h, 'y', others, tol);
      q = { ...q, y: r.v };
      if (r.size) sized.push([r.size, 'y']);
    }
    const nb = shapeBox(resizeShape(orig, h, q));
    for (const [o, a] of sized) guides.push(...sizeGuides(nb, o, a));
    const edge = (v: number, a: 'x' | 'y') =>
      others.filter((o) => [a === 'x' ? o.x : o.y, a === 'x' ? o.x + o.w / 2 : o.y + o.h / 2, a === 'x' ? o.x + o.w : o.y + o.h].some((l) => Math.abs(l - v) < 0.01));
    if (h.hx) {
      const hits = edge(q.x, 'x');
      if (hits.length) guides.push({ axis: 'x', value: q.x, from: { x: q.x, y: Math.min(nb.y, ...hits.map((o) => o.y)) }, to: { x: q.x, y: Math.max(nb.y + nb.h, ...hits.map((o) => o.y + o.h)) } });
    }
    if (h.hy) {
      const hits = edge(q.y, 'y');
      if (hits.length) guides.push({ axis: 'y', value: q.y, from: { x: Math.min(nb.x, ...hits.map((o) => o.x)), y: q.y }, to: { x: Math.max(nb.x + nb.w, ...hits.map((o) => o.x + o.w)), y: q.y } });
    }
  }
  s.setGuides(guides);
  const next = resizeShape(orig, t.handle, q);
  s.setDocTransient({ ...t.orig, shapes: (t.orig.shapes ?? []).map((x) => (x.id === t.id ? next : x)) });
}

export function finishResize(cancel = false) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'resize') return;
  s.setTool({ kind: 'select' });
  if (cancel) s.setDocTransient(t.orig);
  else if (s.doc !== t.orig) s.commit(s.doc, t.orig);
}

// ───────────────────────── Rotation handle (v0.9.5) ─────────────────────────

/** The one selected shape that shows a rotation handle (library graphics), if any. */
export function rotatableShape(): Shape | null {
  const s = st();
  if (s.selection.length !== 1 || s.tool.kind === 'move' || s.tool.kind === 'crop') return null;
  const shape = (s.doc.shapes ?? []).find((x) => x.id === s.selection[0]);
  return shape && hasRotateHandle(shape) ? shape : null;
}

/** Rotation handle under a world point (tolerance in world units). */
export function rotateHandleAt(p: Point, tol: number): string | null {
  const shape = rotatableShape();
  if (!shape) return null;
  const hp = rotateHandlePos(shape, ROTATE_HANDLE_PX / st().view.zoom);
  return Math.hypot(hp.x - p.x, hp.y - p.y) <= tol ? shape.id : null;
}

export function startRotate(id: string) {
  const s = st();
  s.setTool({ kind: 'rotate', id, orig: s.doc });
}

/** Turn the graphic about its centre towards p; `snap`: 15° steps (Shift). */
export function updateRotate(p: Point, snap = false) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'rotate') return;
  const orig = (t.orig.shapes ?? []).find((x) => x.id === t.id);
  if (!orig) return;
  const rotation = rotationToward(orig, p, snap ? 15 : 0);
  s.setDocTransient({ ...t.orig, shapes: (t.orig.shapes ?? []).map((x) => (x.id === t.id ? { ...x, rotation } : x)) });
}

export function finishRotate(cancel = false) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'rotate') return;
  s.setTool({ kind: 'select' });
  if (cancel) s.setDocTransient(t.orig);
  else if (s.doc !== t.orig) s.commit(s.doc, t.orig);
}


/** Open the shape editor (one shape, or the shared style of several). */
export function editShapes(ids: string[]) {
  const s = st();
  if (s.tool.kind === 'move' || !ids.length) return;
  // One equation: its own editor (LaTeX, size, colour). One image: the image editor. Mixed
  // selections use the style editor.
  const one = ids.length === 1 ? (s.doc.shapes ?? []).find((x) => x.id === ids[0]) : undefined;
  if (one?.type === 'equation') s.setDialog({ type: 'equation', id: one.id });
  else if (one?.type === 'image') s.setDialog({ type: 'image', id: one.id });
  else if (one?.type === 'table') s.setDialog({ type: 'table', id: one.id });
  else s.setDialog({ type: 'shape', ids });
}

/** Shapes → Math Equation: open the equation editor for a new equation. */
export function startEquation() {
  const s = st();
  if (s.tool.kind === 'move') cancelMove();
  if (s.tool.kind === 'wire' && s.tool.points.length >= 2) escape();
  s.setTool({ kind: 'select' });
  s.setHover(null);
  s.setDialog({ type: 'equation' });
}

/** A new equation from the editor follows the cursor until clicked into place (Esc cancels). */
export function placeEquation(shape: Shape) {
  const s = st();
  if (s.tool.kind === 'move') return;
  const c = s.cursor;
  const placed = { ...shape, x: c.x - shape.w / 2, y: c.y - shape.h / 2 };
  beginFloating({ doc: addShape(s.doc, placed), ids: [placed.id] }, 'Place equation');
}

/** Shapes the stacking commands act on (selection if any, else the hovered shape). */
export function stackTargets(): string[] {
  return selectedShapeIds(targetIds());
}

/** Components (not breadboards), wires and texts the layer commands act on. */
export function layerTargets(): string[] {
  const s = st();
  return layerTargetIds(s.doc, targetIds(), s.getSym);
}

/**
 * Layer Order: annotation shapes move in their stack (the circuit is one block there); parts,
 * wire paths and texts move within the circuit band. One undo step.
 */
export function stack(op: StackOp) {
  const s = st();
  const shapes = stackTargets();
  const parts = layerTargets();
  if (!shapes.length && !parts.length) return;
  let doc = s.doc;
  if (shapes.length) doc = stackShapes(doc, shapes, op);
  if (parts.length) doc = reorderLayers(doc, parts, op, s.getSym);
  if (doc !== s.doc) s.commit(doc);
}

/**
 * Right click on the canvas (select tool): the shape menu if a shape is involved, the
 * Edit / Duplicate / Delete menu for a single configurable instrument, the attach menu for a
 * breadboard with parts, else the Layer Order menu for parts, wires and texts.
 */
export function openContextMenu(screen: Point, hitId: string | null, world?: Point) {
  const s = st();
  // Right-click on a bend handle of the selected flexible wire, or on the wire itself.
  const bw = bendWire();
  if (bw && world) {
    const h = bendHandleAt(world, HANDLE_TOL_PX / s.view.zoom);
    if ((h && !h.insert) || hitId === bw.id) {
      s.setContextMenu({ x: screen.x, y: screen.y, bend: { wire: bw.id, at: world, ...(h && !h.insert ? { index: h.index } : {}) } });
      return;
    }
  }
  if (hitId && !s.selection.includes(hitId)) s.setSelection([hitId]);
  else if (!hitId && !s.selection.length) return;
  if (stackTargets().length) {
    // v0.9.6: on a cell of the one selected table, the menu also offers the table commands.
    const sel = st().selection;
    const cell = world && sel.length === 1 ? cellUnder(sel[0], world) : null;
    s.setContextMenu({ x: screen.x, y: screen.y, ...(cell ? { cell } : {}) });
    return;
  }
  const ids = targetIds();
  const c = ids.length === 1 ? s.doc.components.find((k) => k.id === ids[0]) : undefined;
  const sym = c && s.getSym(c.symbolId);
  if (c && sym && (sym.instrument || sym.physical)) {
    s.setContextMenu({ x: screen.x, y: screen.y, component: c.id });
    return;
  }
  if (ids.length > 1) {
    // A breadboard selected with parts that can be attached to it (or attached parts).
    const att = attachState();
    if ((att.board && att.parts.length) || att.attached.length) {
      s.setContextMenu({ x: screen.x, y: screen.y, attach: true });
      return;
    }
  }
  s.setContextMenu(layerTargets().length || alignCount() >= 2 ? { x: screen.x, y: screen.y } : null);
}

// ───────────────────────── Graphics & Icons (v0.9.4) ─────────────────────────

/** Start placing library graphic `template` (each click places one; Esc ends). */
export function startGraphic(template: string) {
  const s = st();
  if (!GRAPHIC_BY_ID[template]) return;
  if (s.tool.kind === 'move') cancelMove();
  s.setSelection([]);
  s.setTool({ kind: 'graphic', template });
}

/** The graphic the next click would place at `at` (ghost preview; nothing is consumed). */
export function graphicDraft(at: Point, id = '__ghost__'): Shape | null {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'graphic') return null;
  const tpl = GRAPHIC_BY_ID[t.template];
  return tpl ? createGraphic(tpl, at, id, s.stepNext) : null;
}

/**
 * Place the current graphic centred at `p` (one undo step). Step markers use the next number;
 * with Auto Increment on, the sequence advances only when a marker is actually placed.
 */
export function placeGraphic(p: Point) {
  const s = st();
  const shape = graphicDraft(p, newId('s'));
  if (!shape) return;
  s.commit(addShape(s.doc, shape));
  if (GRAPHIC_BY_ID[shape.graphic!.template]?.marker && s.stepAuto) s.setStepNext(s.stepNext + 1);
}

// ───────────────────────── Align & Distribute (v0.9.4) ─────────────────────────

/** Number of selected units that Align can move (mounted parts and net labels excluded). */
export function alignCount(): number {
  const s = st();
  return s.selection.length < 2 ? 0 : alignUnits(s.doc, s.selection, s.getSym).units.length;
}

/** Align / Distribute / Match Size on the selection: one undo step. */
export function alignSelection(op: AlignOp) {
  const s = st();
  const ids = s.selection;
  const { skipped } = alignUnits(s.doc, ids, s.getSym);
  const doc = alignDoc(s.doc, ids, op, s.getSym, s.settings.snap ? s.settings.gridSize : 0);
  if (doc !== s.doc) s.commit(settleMounts(normalizeAfterEdit(s.doc, doc), ids, s.getSym));
  if (skipped) s.showToast(`${skipped} mounted, attached or connecting object${skipped > 1 ? 's were' : ' was'} left in place.`);
}

// ───────────────────────── Breadboard attachment ─────────────────────────

/** What the attach / detach commands would do for the current targets. */
export function attachState(): { board: string | null; annotations: string[]; parts: string[]; attached: string[] } {
  const s = st();
  const ids = new Set(targetIds());
  const boards = s.doc.components.filter((c) => ids.has(c.id) && isBreadboard(s.getSym(c.symbolId)));
  const annotations = [...(s.doc.shapes ?? []).filter((x) => ids.has(x.id)).map((x) => x.id), ...s.doc.texts.filter((x) => ids.has(x.id) && x.kind === 'text').map((x) => x.id)];
  // Parts attached explicitly (development Board Views), not yet on the selected board.
  const parts = s.doc.components.filter((c) => ids.has(c.id) && isAttachable(s.getSym(c.symbolId)) && !(boards.length === 1 && c.mount?.board === boards[0].id)).map((c) => c.id);
  const attached = [
    ...(s.doc.shapes ?? []).filter((x) => ids.has(x.id) && x.mount).map((x) => x.id),
    ...s.doc.texts.filter((x) => ids.has(x.id) && x.mount).map((x) => x.id),
    ...s.doc.components.filter((x) => ids.has(x.id) && x.mount).map((x) => x.id),
  ];
  return { board: boards.length === 1 ? boards[0].id : null, annotations, parts, attached };
}

/**
 * Attach the selected annotations (shapes, free text) and development Board Views to the one
 * selected breadboard.
 */
export function attachToBoard() {
  const s = st();
  const { board, annotations, parts } = attachState();
  if (!board || !(annotations.length + parts.length)) {
    s.showToast('Select one breadboard and the annotations or development boards to attach to it');
    return;
  }
  s.commit(attachParts(attachAnnotations(s.doc, new Set(annotations), board), new Set(parts), board, s.getSym));
  const n = annotations.length + parts.length;
  s.showToast(`Attached ${n} object${n > 1 ? 's' : ''} to the breadboard`);
}

/** Detach the selected annotations and parts from their breadboard (nothing moves). */
/**
 * Right-click Attach for one part: the breadboards an attachable product illustration (not yet on
 * a board, or attached explicitly to another one) can be attached to.
 */
export function attachChoices(compId: string): { id: string; name: string }[] {
  const s = st();
  const c = s.doc.components.find((x) => x.id === compId);
  if (!c || !isAttachable(s.getSym(c.symbolId)) || c.mount?.hole) return [];
  return s.doc.components
    .filter((b) => b.id !== c.id && b.id !== c.mount?.board && isBreadboard(s.getSym(b.symbolId)))
    .map((b) => ({ id: b.id, name: b.ref || s.getSym(b.symbolId).name }));
}

/** Attach one part to `board` (explicitly, without moving it). */
export function attachComponent(compId: string, board: string) {
  const s = st();
  const next = attachParts(s.doc, new Set([compId]), board, s.getSym);
  if (next === s.doc) return;
  s.commit(next);
  s.showToast('Attached to the breadboard: it moves with the board until detached');
}

export function detachFromBoard() {
  const s = st();
  const { attached } = attachState();
  if (!attached.length) return;
  const ids = new Set(attached);
  s.commit(detachParts(attachAnnotations(s.doc, ids, null), ids));
  s.showToast(`Detached ${attached.length} object${attached.length > 1 ? 's' : ''} from the breadboard`);
}

export { isLine };

// ───────────────────────── View ─────────────────────────

export function fitAll() {
  const s = st();
  const b = docBounds(s.doc, s.getSym);
  const { width, height } = s.viewport;
  if (!b || isEmptyDoc(s.doc)) {
    s.setView({ zoom: 1.5, offsetX: width / 2, offsetY: height / 2 });
    return;
  }
  s.setView(fitRect(b, width, height, 60, 3));
}

export function zoomBy(factor: number) {
  const s = st();
  s.setView(zoomAt(s.view, { x: s.viewport.width / 2, y: s.viewport.height / 2 }, factor));
}

export function toolLabel(t: ToolState): string {
  switch (t.kind) {
    case 'select':
      return 'Select';
    case 'place':
      return 'Place';
    case 'wire':
      return t.points.length ? 'Wire (drawing)' : 'Wire';
    case 'move':
      return t.label;
    case 'text':
      return t.textKind === 'label' ? 'Label' : 'Text';
    case 'shape':
      return t.draft ? 'Shape (drawing)' : 'Shape';
    case 'graphic':
      return `Place ${GRAPHIC_BY_ID[t.template]?.name ?? 'graphic'}`;
    case 'resize':
      return 'Resize';
    case 'rotate':
      return 'Rotate';
    case 'tableCol':
      return 'Column width';
    case 'region':
      return 'Export region';
    case 'bend':
      return 'Bend point';
    case 'leads':
      return t.drag ? 'Edit leads (dragging a lead tip)' : 'Edit leads';
    case 'crop':
      return 'Crop image';
    case 'probe':
      return 'Probe';
  }
}

// ───────────────────────── Selected Region export ─────────────────────────

/** Region drag in progress (pointer down … up). */
let regionDrag: { grip: RegionGrip | 'new'; start: Point; orig: Rect | null } | null = null;

/** Leave the export dialog and choose a rectangle on the canvas (starts from the last region). */
export function startRegionSelect() {
  const s = st();
  if (s.tool.kind === 'move') cancelMove();
  regionDrag = null;
  s.setDialog(null);
  s.setHover(null);
  s.setContextMenu(null);
  s.setTool({ kind: 'region', rect: s.exportRegion });
}

/** Pointer down in region mode: grab a handle / the inside, or start a new rectangle. */
export function regionDown(p: Point, tol: number) {
  const t = st().tool;
  if (t.kind !== 'region') return;
  const grip = regionGripAt(t.rect, p, tol);
  regionDrag = grip ? { grip, start: p, orig: t.rect } : { grip: 'new', start: p, orig: t.rect };
}

export function regionMove(p: Point) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'region' || !regionDrag) return;
  const d = { x: p.x - regionDrag.start.x, y: p.y - regionDrag.start.y };
  const rect =
    regionDrag.grip === 'new' || !regionDrag.orig ? regionFromPoints(regionDrag.start, p) : dragRegion(regionDrag.orig, regionDrag.grip, d);
  s.setTool({ ...t, rect });
}

export function regionUp() {
  const s = st();
  const t = s.tool;
  if (t.kind === 'region' && regionDrag?.grip === 'new' && !validRegion(t.rect)) {
    // A click without a real drag keeps the previous rectangle.
    s.setTool({ ...t, rect: regionDrag.orig });
  }
  regionDrag = null;
}

/** Enter / "Use region": back to the export dialog with this region. */
export function confirmRegion() {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'region' || !validRegion(t.rect)) return;
  regionDrag = null;
  s.setExportRegion(t.rect);
  s.setTool({ kind: 'select' });
  s.setDialog({ type: 'export', area: 'region' });
}

/** Esc / Cancel: leave region mode without exporting; the drawing is untouched. */
export function cancelRegion() {
  regionDrag = null;
  st().setTool({ kind: 'select' });
}

// ───────────────────────── Stretchable leads (v0.9.4) ─────────────────────────
// Lead editing is a mode for ONE selected physical part with stretchable leads (resistor, diode,
// capacitors, LED, TO-92): its lead tips get handles (overlay only, never exported); dragging one
// moves that tip, snapping to a real breadboard hole under the cursor, else to the grid (Alt =
// free). The body and the other leads stay. B / the context menu / Properties enter it; Esc, B or a
// click away leaves it.

/** Screen distance at which a dragged lead tip snaps to a breadboard hole. */
export const LEAD_HOLE_PX = 9;

/** The one eligible part the selection (else the hover) points at, or null. */
export function leadTarget(): string | null {
  const s = st();
  const ids = targetIds();
  if (ids.length !== 1) return null;
  const c = s.doc.components.find((k) => k.id === ids[0]);
  return c && hasLeads(s.getSym(c.symbolId)) ? c.id : null;
}

/** Enter lead editing for `id` (default: the target), or leave it when already editing. */
export function toggleLeadEdit(id: string | null = leadTarget()): void {
  const s = st();
  if (s.tool.kind === 'leads') {
    exitLeadEdit();
    return;
  }
  if (!id) {
    if (targetIds().length) s.showToast('Lead editing works on one resistor, diode, capacitor, LED or TO-92 part.');
    return;
  }
  if (s.contextMenu) s.setContextMenu(null);
  s.setSelection([id]);
  s.setTool({ kind: 'leads', id });
}

export function exitLeadEdit(): void {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'leads') return;
  if (t.drag) s.setDocTransient(t.drag.orig);
  s.setTool({ kind: 'select' });
}

/** World positions of the lead tips being edited (with their pin ids). */
export function leadHandles(): { pin: string; p: Point; custom: boolean }[] {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'leads') return [];
  const c = s.doc.components.find((k) => k.id === t.id);
  if (!c) return [];
  const sym = s.getSym(c.symbolId);
  const pos = pinWorldPositions(c, sym);
  return (sym.physical?.leads ?? []).flatMap((l) => {
    const i = sym.pins.findIndex((p) => p.id === l.pin);
    return i < 0 ? [] : [{ pin: l.pin, p: pos[i], custom: !!c.leads?.[l.pin] }];
  });
}

export function leadHandleAt(p: Point, tol: number): string | null {
  let best: string | null = null;
  let bd = Infinity;
  for (const h of leadHandles()) {
    const d = Math.hypot(h.p.x - p.x, h.p.y - p.y);
    if (d <= tol && d < bd) (bd = d), (best = h.pin);
  }
  return best;
}

export function startLeadDrag(pin: string): void {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'leads') return;
  s.setTool({ ...t, drag: { pin, orig: s.doc } });
}

/** Where a dragged tip lands: a breadboard hole near `raw`, else `snapped` (grid), else free. */
export function leadDropPoint(raw: Point, snapped: Point, free: boolean): { p: Point; hole: string | null } {
  const s = st();
  const h = holeUnder(s.doc, raw, s.getSym, LEAD_HOLE_PX / s.view.zoom);
  if (h) return { p: h.at, hole: h.name };
  return { p: free ? raw : snapped, hole: null };
}

export function updateLeadDrag(raw: Point, free: boolean): void {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'leads' || !t.drag) return;
  const c = t.drag.orig.components.find((k) => k.id === t.id);
  if (!c) return;
  // Grid only (never pin anchors: the tip itself would hold the cursor back).
  const { p } = leadDropPoint(raw, snapPoint(raw, s.settings.gridSize, s.settings.snap), free);
  s.setDocTransient(setLeadTip(t.drag.orig, t.id, t.drag.pin, worldToLocal(p, componentOrientation(c)), s.getSym));
}

export function finishLeadDrag(cancel = false): void {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'leads' || !t.drag) return;
  const orig = t.drag.orig;
  s.setTool({ kind: 'leads', id: t.id });
  if (cancel) s.setDocTransient(orig);
  else if (s.doc !== orig) s.commit(s.doc, orig);
}

/** Reset Leads: every lead of the eligible targets back to its designed shape. */
export function resetLeadsOf(ids: string[] = targetIds()): void {
  const s = st();
  const doc = resetLeads(s.doc, ids, s.getSym);
  if (doc !== s.doc) s.commit(doc);
}

/** Do any of these components have stretched leads? */
export function hasStretchedLeads(ids: string[] = targetIds()): boolean {
  const s = st();
  return ids.some((id) => {
    const c = s.doc.components.find((k) => k.id === id);
    return !!c && hasCustomLeads(c, s.getSym(c.symbolId));
  });
}
