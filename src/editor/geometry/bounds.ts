import type { ComponentInstance, Point, Rect, SchematicDoc, SymbolDef, SymbolText, TextAnchor, TextItem } from '../../types';
import { labelAnchorFor, localToWorld, orientPoint, orientRect, readableText } from './orientation';
import { shapeBounds, textOverflowRect } from './shapes';
import { wireRect } from './jumperPath';
import { pinLabelsShown } from '../instruments';
import { customLeadPoints, instancePins } from './leads';

export const LABEL_SIZE = 10;

let ctx: CanvasRenderingContext2D | null | undefined;

/** Approximate text width; uses canvas measurement in the browser, a heuristic elsewhere. */
export function measureText(text: string, size: number, font = 'Arial, Helvetica, sans-serif'): number {
  if (ctx === undefined) {
    try {
      const isJsdom = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
      const c = typeof document !== 'undefined' && !isJsdom ? document.createElement('canvas') : null;
      ctx = c?.getContext('2d') ?? null;
    } catch {
      ctx = null;
    }
  }
  if (ctx) {
    ctx.font = `${size}px ${font}`;
    const w = ctx.measureText(text).width;
    if (w > 0) return w;
  }
  return text.length * size * 0.6;
}

export function emptyRect(): Rect | null {
  return null;
}

export function unionRect(a: Rect | null, b: Rect | null): Rect | null {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

export function rectContains(outer: Rect, inner: Rect): boolean {
  return (
    inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h
  );
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
}

export function rectFromPoints(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

export function inflate(r: Rect, d: number): Rect {
  return { x: r.x - d, y: r.y - d, w: r.w + 2 * d, h: r.h + 2 * d };
}

/** Bounding box of text drawn with dominant-baseline: central. */
export function textRect(
  x: number,
  y: number,
  text: string,
  size: number,
  anchor: TextAnchor,
  angle: 0 | -90 = 0,
): Rect {
  const w = measureText(text, size);
  const h = size * 1.2;
  const start = anchor === 'start' ? 0 : anchor === 'middle' ? -w / 2 : -w;
  if (angle === 0) return { x: x + start, y: y - h / 2, w, h };
  // Rotated −90°: text reads bottom-to-top; "start" is below the anchor point.
  return { x: x - h / 2, y: y - start - w, w: h, h: w };
}

export function componentOrientation(c: ComponentInstance) {
  return { x: c.x, y: c.y, rotation: c.rotation, mirror: c.mirror, scale: c.scale };
}

/** Default symbol-local position of the optional product label: one line beyond the value. */
export function defaultProductPos(sym: SymbolDef): Point {
  const dir = sym.valuePos.y >= sym.refPos.y ? 1 : -1;
  return { x: sym.valuePos.x, y: sym.valuePos.y + dir * 12 };
}

/** Text of the product label: the symbol's product name, else the component name. */
export function productLabelText(c: ComponentInstance, sym: SymbolDef): string {
  return sym.product || c.name || sym.name;
}

export function componentBodyRect(c: ComponentInstance, sym: SymbolDef): Rect {
  // Stretched leads (v0.9.4) reach beyond the drawn body: their tips widen the rectangle.
  const tips = customLeadPoints(c, sym);
  let b = sym.bounds;
  for (const t of tips) {
    const x0 = Math.min(b.x, t.x - 1);
    const y0 = Math.min(b.y, t.y - 1);
    b = { x: x0, y: y0, w: Math.max(b.x + b.w, t.x + 1) - x0, h: Math.max(b.y + b.h, t.y + 1) - y0 };
  }
  return orientRect(b, componentOrientation(c));
}

/** World positions of the pins (a stretched lead's pin is at its tip), in `sym.pins` order. */
export function pinWorldPositions(c: ComponentInstance, sym: SymbolDef): Point[] {
  const o = componentOrientation(c);
  return instancePins(c, sym).map((p) => localToWorld(p, o));
}

export type LabelKind = 'ref' | 'value' | 'product';

export interface LabelLayout {
  kind: LabelKind;
  text: string;
  x: number;
  y: number;
  anchor: TextAnchor;
  rect: Rect;
}

/** World layout of reference and value labels (always upright). */
export function componentLabels(c: ComponentInstance, sym: SymbolDef): LabelLayout[] {
  const o = componentOrientation(c);
  const out: LabelLayout[] = [];
  const entries: [LabelKind, boolean, string, Point, boolean][] = [
    ['ref', c.showRef, c.ref, c.refPos ?? sym.refPos, !!c.refPos],
    ['value', c.showValue, c.value, c.valuePos ?? sym.valuePos, !!c.valuePos],
    ['product', !!c.showProduct, productLabelText(c, sym), c.productPos ?? defaultProductPos(sym), !!c.productPos],
  ];
  for (const [kind, show, text, local, custom] of entries) {
    if (!show || !text) continue;
    const v = orientPoint(local, o);
    const anchor = custom ? 'middle' : labelAnchorFor(v);
    const x = c.x + v.x;
    const y = c.y + v.y;
    out.push({ kind, text, x, y, anchor, rect: textRect(x, y, text, LABEL_SIZE, anchor) });
  }
  const ref = out.find((l) => l.kind === 'ref');
  const val = out.find((l) => l.kind === 'value');
  if (ref && val && !c.refPos && !c.valuePos) stackIfOverlapping(ref, val, c.y);
  return out;
}

/**
 * Rotation can bring default ref/value positions onto each other (e.g. a transistor's
 * side labels end up both above it). Stack them as two lines, growing away from the body.
 */
function stackIfOverlapping(ref: LabelLayout, val: LabelLayout, bodyY: number) {
  const r1 = inflate(ref.rect, 1);
  const r2 = inflate(val.rect, 1);
  const overlap = r1.x < r2.x + r2.w && r2.x < r1.x + r1.w && r1.y < r2.y + r2.h && r2.y < r1.y + r1.h;
  if (!overlap) return;
  const lh = LABEL_SIZE * 1.2;
  const anchor = ref.anchor === val.anchor ? ref.anchor : 'middle';
  const x = anchor === 'start' ? Math.min(ref.x, val.x) : anchor === 'end' ? Math.max(ref.x, val.x) : (ref.x + val.x) / 2;
  const top = Math.min(ref.y, val.y);
  const bottom = Math.max(ref.y, val.y);
  const mid = (ref.y + val.y) / 2;
  if (Math.abs(mid - bodyY) < lh / 2) {
    ref.y = mid - lh / 2;
    val.y = mid + lh / 2;
  } else if (mid < bodyY) {
    val.y = bottom;
    ref.y = bottom - lh;
  } else {
    ref.y = top;
    val.y = top + lh;
  }
  for (const l of [ref, val]) {
    l.x = x;
    l.anchor = anchor;
    l.rect = textRect(l.x, l.y, l.text, LABEL_SIZE, l.anchor);
  }
}

export interface BodyTextLayout {
  x: number;
  y: number;
  text: string;
  size: number;
  anchor: TextAnchor;
  angle: 0 | -90;
}

export function componentBodyTexts(c: ComponentInstance, sym: SymbolDef): BodyTextLayout[] {
  const o = componentOrientation(c);
  const shown = pinLabelsShown(c, sym);
  const visible = (role: SymbolText['role']) => (role === 'pin-name' ? shown.names : role === 'pin-number' ? shown.numbers : true);
  const names = sym.header ? c.config?.pinNames : undefined;
  // v0.9.9 per-instance pin names (Pin Header / Connector); an empty name draws nothing.
  const textOf = (t: SymbolText) => (t.pin && names ? (names[Number(t.pin) - 1] ?? '').trim() : t.text);
  return (sym.texts ?? []).filter((t) => visible(t.role) && textOf(t) !== '').map((t) => {
    // A pin label alone (its partner hidden) may sit closer to the pin.
    const alone = t.solo && !visible(t.role === 'pin-name' ? 'pin-number' : 'pin-name');
    const p = localToWorld(alone ? t.solo! : t, o);
    const r = readableText(!!t.vertical, t.anchor, o);
    return { x: p.x, y: p.y, text: textOf(t), size: t.size * (c.scale ?? 1), anchor: r.anchor, angle: r.angle };
  });
}

export function textItemLayout(t: TextItem): { anchor: TextAnchor; angle: 0 | -90; rect: Rect } {
  const angle = t.rotation === 90 ? -90 : 0;
  // Labels sit just above their anchor point; free text is centred on its baseline-ish point.
  const anchor: TextAnchor = 'start';
  const ly = t.kind === 'label' ? labelBaselineOffset(t) : 0;
  const lines = t.text.split('\n');
  const w = Math.max(...lines.map((l) => measureText(l, t.size))) * (t.bold && t.kind !== 'label' ? 1.08 : 1);
  const h = t.size * 1.2 * lines.length;
  // Alignment shifts the text along its reading direction (labels are always left-aligned).
  const align = t.kind === 'label' ? 'left' : (t.align ?? 'left');
  const shift = align === 'center' ? w / 2 : align === 'right' ? w : 0;
  if (angle === 0) return { anchor, angle, rect: { x: t.x - shift, y: t.y + ly - t.size * 0.6, w, h } };
  return { anchor, angle, rect: { x: t.x + ly - t.size * 0.6, y: t.y - w + shift, w: h, h: w } };
}

/** Net labels are drawn above the connection point. */
export function labelBaselineOffset(t: TextItem): number {
  return t.kind === 'label' ? -t.size * 0.75 : 0;
}

export function componentFullRect(c: ComponentInstance, sym: SymbolDef): Rect {
  let r: Rect | null = componentBodyRect(c, sym);
  for (const l of componentLabels(c, sym)) r = unionRect(r, l.rect);
  for (const t of componentBodyTexts(c, sym)) r = unionRect(r, textRect(t.x, t.y, t.text, t.size, t.anchor, t.angle));
  return r!;
}

export const JUNCTION_R = 3;

/** Bounds of all drawable content (used for export cropping and fit-to-view). */
export function docBounds(doc: SchematicDoc, getSym: (id: string) => SymbolDef): Rect | null {
  let r: Rect | null = null;
  for (const c of doc.components) r = unionRect(r, componentFullRect(c, getSym(c.symbolId)));
  for (const w of doc.wires) {
    r = unionRect(r, inflate(wireRect(w), 1));
    // A connector turned by a manual angle may point away from the wire (at most 24 long).
    if (w.angleA !== undefined) r = unionRect(r, inflate({ x: w.a.x, y: w.a.y, w: 0, h: 0 }, 24));
    if (w.angleB !== undefined) r = unionRect(r, inflate({ x: w.b.x, y: w.b.y, w: 0, h: 0 }, 24));
  }
  for (const j of doc.junctions) r = unionRect(r, { x: j.x - JUNCTION_R, y: j.y - JUNCTION_R, w: JUNCTION_R * 2, h: JUNCTION_R * 2 });
  for (const t of doc.texts) r = unionRect(r, textItemLayout(t).rect);
  for (const s of doc.shapes ?? []) {
    r = unionRect(r, shapeBounds(s));
    const o = textOverflowRect(s);
    if (o) r = unionRect(r, o);
  }
  return r;
}
