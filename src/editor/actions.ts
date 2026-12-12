import type { Point, SchematicDoc } from '../types';
import { useEditor, type ToolState } from '../store/editorStore';
import {
  addComponent,
  addText,
  allIds,
  commitWirePath,
  connectAt,
  createComponent,
  deleteItems,
  dragItems,
  extractClipboard,
  isEmptyDoc,
  mirrorItems,
  normalizeAfterEdit,
  pasteClipboard,
  rotateItems,
  selectionRect,
  transformPivot,
  translateItems,
  updateComponent,
  updateText,
} from './tools/docOps';
import { allAnchors, wireAt, wireEndpoints } from './geometry/hitTest';
import { docBounds, pinWorldPositions } from './geometry/bounds';
import { fitRect, zoomAt } from './geometry/view';
import { mirrorX, mirrorY, rotateCCW } from './geometry/orientation';
import { distToSegment, nearestPoint, orthoRoute, pointKey, samePoint, snapPoint } from './geometry/snap';
import { projectOnSegment, wireIntersections } from './geometry/junctions';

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
  if (t.kind === 'move') {
    cancelMove();
    return;
  }
  if (t.kind === 'wire') {
    if (t.points.length >= 2) {
      // Keep the clicked part, discard the live preview.
      const { doc } = commitWirePath(s.doc, t.points, s.wireColor);
      s.commit(doc);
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
  const sym = s.getSym(t.symbolId);
  const c = createComponent(s.doc, sym, p, t.rotation, t.mirror);
  s.commit(addComponent(s.doc, c, sym));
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
  const ids = new Set(targetIds());
  if (!ids.size) return;
  const pivot = transformPivot(s.doc, ids, s.getSym, s.settings.gridSize);
  if (!pivot) return;
  s.commit(rotateItems(s.doc, ids, pivot));
}

export function mirror(axis: 'x' | 'y') {
  const s = st();
  const t = s.tool;
  if (t.kind === 'place') {
    s.setTool({ ...t, ...(axis === 'x' ? mirrorX(t) : mirrorY(t)) });
    return;
  }
  if (t.kind === 'move') {
    transformMoving((doc, ids) => mirrorItems(doc, ids, s.cursor, axis));
    return;
  }
  const ids = new Set(targetIds());
  if (!ids.size) return;
  const pivot = transformPivot(s.doc, ids, s.getSym, s.settings.gridSize);
  if (!pivot) return;
  s.commit(mirrorItems(s.doc, ids, pivot, axis));
}

/** Apply a transform to items being moved: rebase the move on the transformed state. */
function transformMoving(fn: (doc: SchematicDoc, ids: Set<string>) => SchematicDoc) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'move') return;
  const ids = new Set(t.ids);
  // Bake the current displacement into the origin document, then transform it.
  const current = translateItems(t.orig, ids, { x: s.cursor.x - t.origin.x, y: s.cursor.y - t.origin.y });
  const orig = fn(current, ids);
  s.setTool({ ...t, orig, origin: { ...s.cursor } });
  s.setDocTransient(orig);
}

// ───────────────────────── Move / drag ─────────────────────────

/** M (keepWires=false) / G (keepWires=true): the targets follow the cursor until click or Esc. */
export function startMove(keepWires: boolean, viaMouse = false, ids = targetIds(), origin = st().cursor) {
  const s = st();
  if (!ids.length || s.tool.kind === 'move') return;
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

export function updateMove(p: Point) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'move') return;
  let d = { x: p.x - t.origin.x, y: p.y - t.origin.y };
  const ids = new Set(t.ids);
  // Without grid snap, still let pins / wire ends lock onto nearby connection points.
  if (!s.settings.snap) d = snapDeltaToAnchors(movingAnchors(t.orig, ids), staticAnchors(t.orig, ids), d);
  s.setDocTransient(t.keepWires ? dragItems(t.orig, ids, d, s.getSym) : translateItems(t.orig, ids, d));
}

export function finishMove() {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'move') return;
  s.setTool({ kind: 'select' });
  if (s.doc === t.historyBase) return;
  const doc = normalizeAfterEdit(t.historyBase, s.doc);
  s.commit(doc, t.historyBase);
  s.setSelection(s.selection.filter((id) => allIds(doc).includes(id)));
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

/** Placement cursor without grid snap: lock the ghost's pins onto nearby connection points. */
export function placeSnap(raw: Point): Point {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'place' || s.settings.snap) return snapPoint(raw, s.settings.gridSize, s.settings.snap);
  const sym = s.getSym(t.symbolId);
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
  const ids = targetIds();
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
  const ids = targetIds();
  if (!ids.length || s.tool.kind === 'move') return;
  const clip = extractClipboard(s.doc, new Set(ids));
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

/**
 * Cursor position for wire drawing: pin anchors win, then wire ends, then a point on a nearby
 * wire segment (so T-connections work with or without the grid), then the grid.
 * These connection snaps stay active when grid snap is off.
 */
export function wireSnap(raw: Point): { p: Point; anchor: boolean } {
  const s = st();
  const r = ANCHOR_SNAP_PX / s.view.zoom;
  const a = nearestPoint(raw, allAnchors(s.doc, s.getSym), r);
  if (a) return { p: a, anchor: true };
  const e = nearestPoint(raw, wireEndpoints(s.doc), r);
  if (e) return { p: e, anchor: false };
  const grid = snapPoint(raw, s.settings.gridSize, s.settings.snap);
  const w = nearestWire(raw, r);
  if (w) {
    // Keep the grid coordinate along the wire when it falls on it; otherwise use the raw projection.
    const onGrid = projectOnSegment(grid, w.a, w.b);
    const p = distToSegment(onGrid, w.a, w.b) < 0.01 && Math.hypot(onGrid.x - raw.x, onGrid.y - raw.y) <= r * 1.5 ? onGrid : projectOnSegment(raw, w.a, w.b);
    return { p: { x: round2(p.x), y: round2(p.y) }, anchor: false };
  }
  return { p: grid, anchor: false };
}

const round2 = (v: number) => Math.round(v * 100) / 100;

function nearestWire(p: Point, r: number) {
  let best: { a: Point; b: Point } | null = null;
  let bestD = r;
  for (const w of st().doc.wires) {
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
  s.setTool({ kind: 'wire', points: [start], horizontalFirst: null });
}

export function wirePreview(cursor: Point): Point[] {
  const t = st().tool;
  if (t.kind !== 'wire' || !t.points.length) return [];
  const last = t.points[t.points.length - 1];
  const hf = t.horizontalFirst ?? Math.abs(cursor.x - last.x) >= Math.abs(cursor.y - last.y);
  return orthoRoute(last, cursor, hf);
}

/** Track the first axis the cursor moves along after each corner (sets the elbow posture). */
export function wireTrack(cursor: Point) {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'wire' || !t.points.length) return;
  const last = t.points[t.points.length - 1];
  const dx = Math.abs(cursor.x - last.x);
  const dy = Math.abs(cursor.y - last.y);
  if (dx === 0 && dy === 0) {
    if (t.horizontalFirst !== null) s.setTool({ ...t, horizontalFirst: null });
  } else if (t.horizontalFirst === null) {
    s.setTool({ ...t, horizontalFirst: dx >= dy });
  }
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
    s.setTool({ ...t, points: [p], horizontalFirst: null });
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
  if (finish || sameAsLast || isAnchor || onWire) {
    if (pts.length >= 2) s.commit(commitWirePath(s.doc, pts, s.wireColor).doc);
    s.setTool({ kind: 'wire', points: [], horizontalFirst: null });
    return;
  }
  s.setTool({ ...t, points: pts, horizontalFirst: null });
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

export function createText(
  at: Point,
  text: string,
  kind: 'text' | 'label',
  opts: { size?: number; rotation?: 0 | 90 } = {},
) {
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
    // Bulk edit: E with several objects selected edits the colour of the selected wires.
    const wireSet = new Set(s.doc.wires.map((w) => w.id));
    const wires = s.selection.filter((id) => wireSet.has(id));
    if (wires.length) editWireColor(wires, s.selection.length - wires.length);
    return;
  }
  const ids = s.selection.length === 1 ? s.selection : h && h.type !== 'refimage' ? [h.id] : [];
  const id = ids[0];
  if (!id) return;
  if (s.doc.wires.some((w) => w.id === id)) editWireColor([id]);
  else if (s.doc.components.some((c) => c.id === id)) s.setDialog({ type: 'props', id });
  else {
    const t = s.doc.texts.find((x) => x.id === id);
    if (t) s.setDialog({ type: 'text', id, textKind: t.kind });
  }
}

export { updateComponent, updateText };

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
  }
}
