// Pure geometry for annotation shapes (rectangles, ellipses, lines/arrows, text boxes).
// Shapes are graphics only: nothing here touches wires, pins or junctions.

import type { Point, Rect, SchematicDoc, Shape, ShapeGraphic, ShapeText, ShapeType } from '../../types';
import { distToSegment } from './snap';
import { FONT_FAMILIES, layoutMode, layoutTextBox } from '../text/textLayout';

export const MIN_SHAPE = 4;
const rad = (deg: number) => (deg * Math.PI) / 180;

export const normDeg = (d: number) => ((Math.round(d) % 360) + 360) % 360;

export const isLine = (s: Shape) => s.type === 'line';

export function lineEnds(s: Shape): [Point, Point] {
  return [
    { x: s.x, y: s.y },
    { x: s.x + s.w, y: s.y + s.h },
  ];
}

export function shapeCenter(s: Shape): Point {
  return { x: s.x + s.w / 2, y: s.y + s.h / 2 };
}

/** Rotate v clockwise (screen, y down) by deg. */
export function rotVec(v: Point, deg: number): Point {
  if (!deg) return { x: v.x, y: v.y };
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return { x: v.x * c - v.y * s + 0, y: v.x * s + v.y * c + 0 };
}

/** World point → shape-local coordinates (origin = box centre, unrotated). */
export function toLocal(s: Shape, p: Point): Point {
  const c = shapeCenter(s);
  return rotVec({ x: p.x - c.x, y: p.y - c.y }, -s.rotation);
}

export function toWorld(s: Shape, l: Point): Point {
  const c = shapeCenter(s);
  const v = rotVec(l, s.rotation);
  return { x: c.x + v.x, y: c.y + v.y };
}

/** Corners of a box shape in world coordinates (clockwise from top-left). */
export function boxCorners(s: Shape): Point[] {
  const hw = s.w / 2;
  const hh = s.h / 2;
  return [
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ].map((p) => toWorld(s, p));
}

export function arrowSize(s: Shape): number {
  return Math.max(6, s.strokeWidth * 4);
}

/** Axis-aligned world bounds including stroke and arrowheads (used for export and fit). */
export function shapeBounds(s: Shape): Rect {
  const pts = isLine(s) ? lineEnds(s) : boxCorners(s);
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  // v0.9.5: library graphics draw their outline inside the box, so their bounds are the box.
  const pad = (s.stroke && s.type !== 'graphic' ? s.strokeWidth / 2 : 0) + (isLine(s) && (s.arrowStart || s.arrowEnd) ? arrowSize(s) / 2 : 0);
  const x = Math.min(...xs) - pad;
  const y = Math.min(...ys) - pad;
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
}

/** v0.9.4 layout box for alignment and guides: the geometric box (no stroke) when unrotated. */
export function shapeBox(s: Shape): Rect {
  if (isLine(s) || s.rotation) {
    const pts = isLine(s) ? lineEnds(s) : boxCorners(s);
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  return { x: s.x, y: s.y, w: s.w, h: s.h };
}

/**
 * v0.9.4: an Auto Wrap / Fit text box whose text is taller than the box draws the extra lines
 * outside it (never cut off): their world bounds, so exports keep them. Null when the text fits
 * (and always for Manual boxes, whose bounds stay as before).
 */
export function textOverflowRect(s: Shape): Rect | null {
  const l = s.label;
  if (s.type !== 'textbox' || !l?.text || layoutMode(l) === 'manual') return null;
  const t = layoutTextBox(l, { x: s.x, y: s.y, w: s.w, h: s.h, stroke: s.stroke ? s.strokeWidth : 0 }, FONT_FAMILIES.sans);
  if (!t.overflow) return null;
  const c = shapeCenter(s);
  const top = t.cy - t.blockH / 2;
  const a = ((s.rotation || 0) * Math.PI) / 180;
  const pts = [
    { x: s.x, y: top },
    { x: s.x + s.w, y: top },
    { x: s.x + s.w, y: top + t.blockH },
    { x: s.x, y: top + t.blockH },
  ].map((p) => {
    const dx = p.x - c.x;
    const dy = p.y - c.y;
    return { x: c.x + dx * Math.cos(a) - dy * Math.sin(a), y: c.y + dx * Math.sin(a) + dy * Math.cos(a) };
  });
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Does a click inside the shape (not just on its outline) select it? */
export function solidInside(s: Shape): boolean {
  return s.type === 'textbox' || s.type === 'equation' || s.type === 'image' || s.type === 'graphic' || s.type === 'table' || (!!s.fill && s.fillOpacity > 0.02);
}

/** Hit test in world units. Unfilled shapes are picked on their outline only. */
export function hitShape(s: Shape, p: Point, tol: number): boolean {
  // v0.9.5: a library graphic paints its outline inside its box, so it is hit on the box itself.
  const edge = tol + (s.stroke && s.type !== 'graphic' ? s.strokeWidth / 2 : 0);
  if (isLine(s)) {
    const [a, b] = lineEnds(s);
    return distToSegment(p, a, b) <= edge;
  }
  const l = toLocal(s, p);
  const hw = s.w / 2;
  const hh = s.h / 2;
  if (s.type === 'ellipse') {
    const r = Math.hypot(l.x / Math.max(hw, 0.01), l.y / Math.max(hh, 0.01));
    if (r <= 1 && solidInside(s)) return true;
    return Math.abs(r - 1) * Math.min(hw, hh) <= edge;
  }
  const inOuter = Math.abs(l.x) <= hw + edge && Math.abs(l.y) <= hh + edge;
  if (!inOuter) return false;
  if (solidInside(s)) return true;
  return !(Math.abs(l.x) < hw - edge && Math.abs(l.y) < hh - edge);
}

// ───────────────────────── Handles and resizing ─────────────────────────

/** Resize handle: box shapes use (hx, hy) ∈ {−1, 0, 1}²; lines use their end index. */
export type ShapeHandle = { kind: 'box'; hx: -1 | 0 | 1; hy: -1 | 0 | 1 } | { kind: 'end'; end: 0 | 1 };

export function shapeHandles(s: Shape): { h: ShapeHandle; p: Point }[] {
  if (isLine(s)) {
    const [a, b] = lineEnds(s);
    return [
      { h: { kind: 'end', end: 0 }, p: a },
      { h: { kind: 'end', end: 1 }, p: b },
    ];
  }
  const out: { h: ShapeHandle; p: Point }[] = [];
  for (const hy of [-1, 0, 1] as const)
    for (const hx of [-1, 0, 1] as const) {
      if (!hx && !hy) continue;
      out.push({ h: { kind: 'box', hx, hy }, p: toWorld(s, { x: (hx * s.w) / 2, y: (hy * s.h) / 2 }) });
    }
  return out;
}

/**
 * Move a handle to world point p. Box shapes resize in their own (rotated) frame with the
 * opposite side fixed; size never drops below MIN_SHAPE and never flips.
 */
export function resizeShape(s: Shape, h: ShapeHandle, p: Point): Shape {
  if (h.kind === 'end') {
    const [a, b] = lineEnds(s);
    const [na, nb] = h.end === 0 ? [p, b] : [a, p];
    return { ...s, x: na.x, y: na.y, w: nb.x - na.x, h: nb.y - na.y };
  }
  if (h.kind !== 'box') return s;
  const l = toLocal(s, p);
  let left = -s.w / 2;
  let right = s.w / 2;
  let top = -s.h / 2;
  let bottom = s.h / 2;
  if (h.hx === 1) right = Math.max(left + MIN_SHAPE, l.x);
  if (h.hx === -1) left = Math.min(right - MIN_SHAPE, l.x);
  if (h.hy === 1) bottom = Math.max(top + MIN_SHAPE, l.y);
  if (h.hy === -1) top = Math.min(bottom - MIN_SHAPE, l.y);
  let w = right - left;
  let hh = bottom - top;
  if (s.lockAspect) {
    // Scale both sides by one factor (circles keep w = h, equations their own proportions).
    const f0 = h.hx && h.hy ? Math.max(w / s.w, hh / s.h) : h.hx ? w / s.w : hh / s.h;
    const f = Math.max(f0, MIN_SHAPE / Math.min(s.w, s.h));
    const nw = s.w * f;
    const nh = s.h * f;
    // Keep the fixed side / corner where it was.
    if (h.hx === -1) left = right - nw;
    else if (h.hx === 1) right = left + nw;
    else {
      const cx = (left + right) / 2;
      left = cx - nw / 2;
      right = cx + nw / 2;
    }
    if (h.hy === -1) top = bottom - nh;
    else if (h.hy === 1) bottom = top + nh;
    else {
      const cy = (top + bottom) / 2;
      top = cy - nh / 2;
      bottom = cy + nh / 2;
    }
    w = nw;
    hh = nh;
  }
  const c = toWorld(s, { x: (left + right) / 2, y: (top + bottom) / 2 });
  return { ...s, x: c.x - w / 2, y: c.y - hh / 2, w, h: hh };
}

// ───────────────────────── Rotation handle (v0.9.5) ─────────────────────────

/** Library graphics can be turned freely with a rotation handle above the selection. */
export const hasRotateHandle = (s: Shape) => s.type === 'graphic';

/** Distance of the rotation handle above the top edge, in screen px. */
export const ROTATE_HANDLE_PX = 22;

/** The rotation handle: above the centre of the top edge in the shape's own (rotated) frame. */
export function rotateHandlePos(s: Shape, gap: number): Point {
  return toWorld(s, { x: 0, y: -s.h / 2 - gap });
}

/**
 * Rotation (degrees clockwise) that turns the shape's top towards world point p, about its
 * centre. `step` > 0 snaps to multiples of step; otherwise whole degrees, with the right angles
 * caught within `magnet` degrees.
 */
export function rotationToward(s: Shape, p: Point, step = 0, magnet = 3): number {
  const c = shapeCenter(s);
  if (Math.hypot(p.x - c.x, p.y - c.y) < 1e-6) return s.rotation;
  const deg = (Math.atan2(p.x - c.x, -(p.y - c.y)) * 180) / Math.PI;
  if (step > 0) return normDeg(Math.round(deg / step) * step);
  const right = Math.round(deg / 90) * 90;
  return normDeg(Math.abs(deg - right) <= magnet ? right : deg);
}


// ───────────────────────── Rotate / mirror / move ─────────────────────────

/** Re-position a box shape so its centre is at c (size and rotation unchanged). */
function withCenter(s: Shape, c: Point): Shape {
  return { ...s, x: c.x - s.w / 2, y: c.y - s.h / 2 };
}

function mapLine(s: Shape, f: (p: Point) => Point): Shape {
  const [a, b] = lineEnds(s).map(f);
  return { ...s, x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
}

/** Rotate 90° counter-clockwise on screen around a pivot (same sense as R on components). */
export function rotateShape(s: Shape, f: (p: Point) => Point): Shape {
  if (isLine(s)) return mapLine(s, f);
  return { ...withCenter(s, f(shapeCenter(s))), rotation: normDeg(s.rotation - 90) };
}

/** Mirror (either axis): positions mirror, a rotated box's angle is negated. */
export function mirrorShape(s: Shape, f: (p: Point) => Point): Shape {
  if (isLine(s)) {
    const m = mapLine(s, f);
    return m;
  }
  return { ...withCenter(s, f(shapeCenter(s))), rotation: normDeg(-s.rotation) };
}

export function translateShape(s: Shape, d: Point): Shape {
  return { ...s, x: s.x + d.x, y: s.y + d.y };
}

// ───────────────────────── Creation ─────────────────────────

export type ShapePreset = 'rect' | 'roundrect' | 'ellipse' | 'circle' | 'line' | 'arrow' | 'double-arrow' | 'textbox';

export const SHAPE_PRESETS: { id: ShapePreset; label: string }[] = [
  { id: 'rect', label: 'Rectangle' },
  { id: 'roundrect', label: 'Rounded rectangle' },
  { id: 'ellipse', label: 'Ellipse' },
  { id: 'circle', label: 'Circle' },
  { id: 'line', label: 'Line' },
  { id: 'arrow', label: 'Arrow' },
  { id: 'double-arrow', label: 'Double arrow' },
  { id: 'textbox', label: 'Text box' },
];

export const presetType = (p: ShapePreset): ShapeType =>
  p === 'rect' || p === 'roundrect' ? 'rect' : p === 'ellipse' || p === 'circle' ? 'ellipse' : p === 'textbox' ? 'textbox' : 'line';

const DEFAULT_BOX = { w: 80, h: 50 };

/**
 * New shape from a drag a → b (already grid-snapped by the caller). A click without a real drag
 * creates a default-sized shape at a.
 */
export function createShape(preset: ShapePreset, a: Point, b: Point, id: string): Shape {
  const type = presetType(preset);
  const base: Shape = {
    id,
    type,
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    rotation: 0,
    stroke: '#1e88e5',
    strokeWidth: 2,
    dash: 'solid',
    fill: null,
    fillOpacity: 0.25,
    layer: 'front',
  };
  if (type === 'line') {
    const tiny = Math.hypot(b.x - a.x, b.y - a.y) < MIN_SHAPE;
    const end = tiny ? { x: a.x + DEFAULT_BOX.w, y: a.y } : b;
    return {
      ...base,
      stroke: preset === 'line' ? '#1f2937' : '#e53935',
      x: a.x,
      y: a.y,
      w: end.x - a.x,
      h: end.y - a.y,
      ...(preset !== 'line' ? { arrowEnd: true } : {}),
      ...(preset === 'double-arrow' ? { arrowStart: true } : {}),
    };
  }
  let x = Math.min(a.x, b.x);
  let y = Math.min(a.y, b.y);
  let w = Math.abs(b.x - a.x);
  let h = Math.abs(b.y - a.y);
  if (w < MIN_SHAPE && h < MIN_SHAPE) {
    w = type === 'textbox' ? 120 : DEFAULT_BOX.w;
    h = type === 'textbox' ? 30 : DEFAULT_BOX.h;
    x = a.x;
    y = a.y;
  }
  w = Math.max(MIN_SHAPE, w);
  h = Math.max(MIN_SHAPE, h);
  if (preset === 'circle') {
    const d = Math.max(w, h);
    if (b.x < a.x) x = a.x - d;
    if (b.y < a.y) y = a.y - d;
    w = h = d;
  }
  const shape: Shape = { ...base, x, y, w, h };
  if (preset === 'roundrect') shape.radius = 8;
  if (preset === 'circle') shape.lockAspect = true;
  if (type === 'textbox') {
    shape.stroke = null;
    shape.fill = null;
    shape.radius = 4;
    // v0.9.4: new text boxes wrap to their width, text from the top (older boxes: manual).
    shape.label = { text: '', size: 12, color: '#1f2937', align: 'left', layout: 'wrap', valign: 'top' };
  }
  return shape;
}

// ───────────────────────── Stacking order ─────────────────────────

export type StackOp = 'front' | 'forward' | 'backward' | 'back';

const CIRCUIT = Symbol('circuit');
type Token = Shape | typeof CIRCUIT;

/**
 * Change the stacking order of the selected shapes. The circuit (components, wires, junctions,
 * text) acts as one object in the order, so a shape can be sent behind the circuit or brought
 * above it. Unselected shapes keep their relative order.
 */
export function restack(doc: SchematicDoc, ids: Set<string>, op: StackOp): SchematicDoc {
  const sel = doc.shapes.filter((s) => ids.has(s.id));
  if (!sel.length) return doc;
  let tokens: Token[] = [...doc.shapes.filter((s) => s.layer === 'back'), CIRCUIT, ...doc.shapes.filter((s) => s.layer !== 'back')];
  const isSel = (t: Token) => t !== CIRCUIT && ids.has(t.id);
  if (op === 'front') tokens = [...tokens.filter((t) => !isSel(t)), ...tokens.filter(isSel)];
  else if (op === 'back') tokens = [...tokens.filter(isSel), ...tokens.filter((t) => !isSel(t))];
  else if (op === 'forward') {
    for (let i = tokens.length - 2; i >= 0; i--) {
      if (isSel(tokens[i]) && !isSel(tokens[i + 1])) swap(tokens, i, i + 1);
    }
  } else {
    for (let i = 1; i < tokens.length; i++) {
      if (isSel(tokens[i]) && !isSel(tokens[i - 1])) swap(tokens, i, i - 1);
    }
  }
  const ci = tokens.indexOf(CIRCUIT);
  const shapes = tokens
    .map((t, i) => (t === CIRCUIT ? null : ({ ...t, layer: i < ci ? 'back' : 'front' } as Shape)))
    .filter((t): t is Shape => !!t);
  const same = shapes.every((s, i) => s.id === doc.shapes[i]?.id && s.layer === doc.shapes[i].layer) && shapes.length === doc.shapes.length;
  return same ? doc : { ...doc, shapes };
}

function swap<T>(a: T[], i: number, j: number): void {
  const t = a[i];
  a[i] = a[j];
  a[j] = t;
}

/** Bottom-to-top drawing order (back layer, then front). */
export function shapesInLayer(doc: SchematicDoc, layer: 'back' | 'front'): Shape[] {
  return (doc.shapes ?? []).filter((s) => (layer === 'back' ? s.layer === 'back' : s.layer !== 'back'));
}

// ───────────────────────── Style edits ─────────────────────────

/** Style fields the shape editor can change (on one shape or several at once). */
export interface ShapeStyle {
  stroke?: string | null;
  strokeWidth?: number;
  dash?: Shape['dash'];
  fill?: string | null;
  fillOpacity?: number;
  radius?: number;
  rotation?: number;
  arrowStart?: boolean;
  arrowEnd?: boolean;
  label?: Partial<ShapeText>;
  graphic?: Partial<ShapeGraphic>;
  /** Box size (top-left kept); box shapes only. */
  w?: number;
  h?: number;
}

/**
 * Apply a style patch to one shape, keeping only the fields that make sense for its type
 * (lines: no fill / radius / rotation, always a visible stroke; arrowheads only on lines;
 * corner radius on rectangles and text boxes; text only on text boxes).
 */
export function applyShapeStyle(s: Shape, p: ShapeStyle): Shape {
  // Equations have no outline or fill; they are edited in their own dialog. Rotation still applies.
  if (s.type === 'equation' || s.type === 'image') return p.rotation !== undefined ? { ...s, rotation: normDeg(p.rotation) } : s;
  const line = isLine(s);
  const out: Shape = { ...s };
  if (p.stroke !== undefined && !(line && p.stroke === null)) out.stroke = p.stroke;
  if (p.strokeWidth !== undefined) out.strokeWidth = Math.min(20, Math.max(0.5, p.strokeWidth));
  if (p.dash !== undefined) out.dash = p.dash;
  if (!line) {
    if (p.fill !== undefined) out.fill = p.fill;
    if (p.rotation !== undefined) out.rotation = normDeg(p.rotation);
  }
  if (p.fillOpacity !== undefined) out.fillOpacity = Math.min(1, Math.max(0, p.fillOpacity));
  if (p.radius !== undefined && (s.type === 'rect' || s.type === 'textbox')) {
    const r = Math.max(0, Math.min(p.radius, Math.min(s.w, s.h) / 2));
    if (r > 0) out.radius = r;
    else delete out.radius;
  }
  if (line) {
    if (p.arrowStart !== undefined) setFlag(out, 'arrowStart', p.arrowStart);
    if (p.arrowEnd !== undefined) setFlag(out, 'arrowEnd', p.arrowEnd);
  }
  if (p.graphic && s.graphic) out.graphic = cleanGraphic({ ...s.graphic, ...p.graphic });
  if (!line && p.w !== undefined && Number.isFinite(p.w)) out.w = Math.min(1e5, Math.max(MIN_SHAPE, p.w));
  if (!line && p.h !== undefined && Number.isFinite(p.h)) out.h = Math.min(1e5, Math.max(MIN_SHAPE, p.h));
  if (p.label && (s.type === 'textbox' || s.type === 'graphic')) {
    const base = s.label ?? { text: '', size: 12, color: '#1f2937', align: 'left' as const };
    const l: ShapeText = { ...base, ...p.label };
    if (!l.bold) delete l.bold;
    if (!l.italic) delete l.italic;
    if (!l.font) delete l.font;
    if (l.padding !== undefined) l.padding = Math.min(100, Math.max(0, Number.isFinite(l.padding) ? l.padding : 4));
    out.label = l;
  }
  return out;
}

/** Graphic data clamped to its limits (also used for untrusted files). */
export function cleanGraphic(g: ShapeGraphic): ShapeGraphic {
  const out: ShapeGraphic = { template: g.template };
  if (typeof g.text === 'string' && g.text) out.text = g.text.slice(0, 12);
  if (g.textColor && /^#[0-9a-f]{6}$/i.test(g.textColor)) out.textColor = g.textColor.toLowerCase();
  if (typeof g.opacity === 'number' && Number.isFinite(g.opacity) && g.opacity < 1) out.opacity = Math.max(0.05, g.opacity);
  if (typeof g.shaft === 'number' && Number.isFinite(g.shaft)) out.shaft = Math.min(200, Math.max(0.5, g.shaft));
  if (typeof g.head === 'number' && Number.isFinite(g.head)) out.head = Math.min(400, Math.max(1, g.head));
  return out;
}

function setFlag(s: Shape, k: 'arrowStart' | 'arrowEnd', on: boolean) {
  if (on) s[k] = true;
  else delete s[k];
}

/** Apply a style patch to the given shapes of a document. */
export function styleShapes(doc: SchematicDoc, ids: Iterable<string>, p: ShapeStyle): SchematicDoc {
  const set = new Set(ids);
  return { ...doc, shapes: (doc.shapes ?? []).map((s) => (set.has(s.id) ? applyShapeStyle(s, p) : s)) };
}
