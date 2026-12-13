import type { Point, Rect, ReferenceImage, SchematicDoc } from '../../types';
import type { GetSym } from '../tools/docOps';
import {
  componentBodyRect,
  componentFullRect,
  componentLabels,
  inflate,
  JUNCTION_R,
  pinWorldPositions,
  rectContains,
  rectsIntersect,
  textItemLayout,
  type LabelKind,
} from './bounds';
import { dist, distToSegment } from './snap';
import { hitShape, shapeBounds, shapesInLayer } from './shapes';
import { NC_HALF, placedNoConnects } from '../tools/noConnect';

export type Hit =
  | { type: 'component'; id: string }
  | { type: 'wire'; id: string }
  | { type: 'junction'; id: string }
  | { type: 'text'; id: string }
  | { type: 'label'; id: string; which: LabelKind }
  | { type: 'shape'; id: string }
  | { type: 'noconnect'; id: string }
  | { type: 'refimage' };

const inRect = (p: Point, r: Rect) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

/**
 * Find the object under a world point. Small objects win over large ones:
 * junction → text → component label → wire → component body → reference image.
 * Annotation shapes follow their stacking: front-layer shapes are tested before the circuit
 * (topmost first), back-layer shapes after it. Unfilled shapes are picked on their outline only,
 * so an empty highlight box never hides what it surrounds.
 * `tol` is the pick tolerance in world units (screen pixels / zoom).
 */
export function hitTest(
  doc: SchematicDoc,
  p: Point,
  tol: number,
  getSym: GetSym,
  refImage?: ReferenceImage | null,
): Hit | null {
  const shapeHit = (layer: 'back' | 'front'): Hit | null => {
    const list = shapesInLayer(doc, layer);
    for (let i = list.length - 1; i >= 0; i--) if (hitShape(list[i], p, tol)) return { type: 'shape', id: list[i].id };
    return null;
  };
  const front = shapeHit('front');
  if (front) return front;
  const hit = circuitHit(doc, p, tol, getSym);
  if (hit) return hit;
  const back = shapeHit('back');
  if (back) return back;
  if (refImage && refImage.visible && !refImage.locked) {
    const r = { x: refImage.x, y: refImage.y, w: refImage.naturalWidth * refImage.scale, h: refImage.naturalHeight * refImage.scale };
    if (inRect(p, r)) return { type: 'refimage' };
  }
  return null;
}

function circuitHit(doc: SchematicDoc, p: Point, tol: number, getSym: GetSym): Hit | null {
  // No Connect markers are the smallest objects: they win over the pin's component and wires.
  for (const { m, p: at } of placedNoConnects(doc, getSym)) {
    if (Math.abs(p.x - at.x) <= NC_HALF + tol * 0.5 && Math.abs(p.y - at.y) <= NC_HALF + tol * 0.5) return { type: 'noconnect', id: m.id };
  }
  for (let i = doc.junctions.length - 1; i >= 0; i--) {
    const j = doc.junctions[i];
    if (dist(p, j) <= JUNCTION_R + tol) return { type: 'junction', id: j.id };
  }
  for (let i = doc.texts.length - 1; i >= 0; i--) {
    const t = doc.texts[i];
    if (inRect(p, inflate(textItemLayout(t).rect, tol * 0.5))) return { type: 'text', id: t.id };
  }
  for (let i = doc.components.length - 1; i >= 0; i--) {
    const c = doc.components[i];
    for (const l of componentLabels(c, getSym(c.symbolId))) {
      if (inRect(p, inflate(l.rect, tol * 0.3))) return { type: 'label', id: c.id, which: l.kind };
    }
  }
  let bestWire: { id: string; d: number } | null = null;
  for (const w of doc.wires) {
    // Jumper wires are drawn thick: their whole width is clickable.
    const d = distToSegment(p, w.a, w.b) - (w.style === 'jumper' ? (w.width ?? 3.5) / 2 : 0);
    if (d <= tol && (!bestWire || d < bestWire.d)) bestWire = { id: w.id, d };
  }
  if (bestWire) return { type: 'wire', id: bestWire.id };
  // Smallest containing component body wins (nested/overlapping parts).
  let bestComp: { id: string; area: number } | null = null;
  for (const c of doc.components) {
    const r = inflate(componentBodyRect(c, getSym(c.symbolId)), tol * 0.5);
    if (inRect(p, r)) {
      const area = r.w * r.h;
      if (!bestComp || area < bestComp.area) bestComp = { id: c.id, area };
    }
  }
  if (bestComp) return { type: 'component', id: bestComp.id };
  return null;
}

/**
 * Box selection. `crossing` (drag right→left, KiCad style) selects anything touching the box;
 * otherwise only fully enclosed objects are selected.
 */
export function boxSelect(doc: SchematicDoc, box: Rect, crossing: boolean, getSym: GetSym): string[] {
  const test = (r: Rect) => (crossing ? rectsIntersect(box, r) : rectContains(box, r));
  const ids: string[] = [];
  for (const c of doc.components) {
    const sym = getSym(c.symbolId);
    if (test(crossing ? componentBodyRect(c, sym) : componentFullRect(c, sym))) ids.push(c.id);
  }
  for (const w of doc.wires) {
    const r = { x: Math.min(w.a.x, w.b.x), y: Math.min(w.a.y, w.b.y), w: Math.abs(w.a.x - w.b.x), h: Math.abs(w.a.y - w.b.y) };
    if (test(r)) ids.push(w.id);
  }
  for (const j of doc.junctions) if (test({ x: j.x, y: j.y, w: 0, h: 0 })) ids.push(j.id);
  for (const t of doc.texts) if (test(textItemLayout(t).rect)) ids.push(t.id);
  for (const s of doc.shapes ?? []) if (test(shapeBounds(s))) ids.push(s.id);
  for (const { m, p } of placedNoConnects(doc, getSym)) if (test({ x: p.x - NC_HALF, y: p.y - NC_HALF, w: NC_HALF * 2, h: NC_HALF * 2 })) ids.push(m.id);
  return ids;
}

/** World positions of all pins (anchor points) in the document. */
export function allAnchors(doc: SchematicDoc, getSym: GetSym, exclude?: Set<string>): Point[] {
  const out: Point[] = [];
  for (const c of doc.components) {
    if (!exclude?.has(c.id)) out.push(...pinWorldPositions(c, getSym(c.symbolId)));
  }
  return out;
}

/** Wire endpoints, used as secondary snap targets while drawing wires. */
export function wireEndpoints(doc: SchematicDoc): Point[] {
  return doc.wires.flatMap((w) => [w.a, w.b]);
}

/** Is p on any wire (including interior)? Returns the wire id. */
export function wireAt(doc: SchematicDoc, p: Point, eps = 0.5): string | null {
  for (const w of doc.wires) if (distToSegment(p, w.a, w.b) <= eps) return w.id;
  return null;
}
