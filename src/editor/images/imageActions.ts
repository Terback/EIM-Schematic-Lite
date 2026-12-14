// Insert Image and the crop tool (v0.9.3). Store-bound actions; the geometry is in images.ts.
//
// Crop editing: while the tool is active the image is shown whole (transiently) with the crop
// rectangle on top; dragging its handles / inside changes the rectangle in image units. Apply
// commits the original shape with the new crop (one undo step, the visible part never moves);
// Cancel restores the document. Reset Crop shows the whole image again.

import type { ImageAsset, Point, Rect, SchematicDoc, Shape } from '../../types';
import { useEditor } from '../../store/editorStore';
import { screenToWorld } from '../geometry/view';
import { newId } from '../../utils/id';
import { addImageAsset, assetProblems, clampCrop, createImageShape, cropOf, docImageBytes, imageKey, imageToWorld, isFullCrop, withCrop, worldToImage } from './images';
import { readImageFile } from './loadImage';

const st = () => useEditor.getState();

/** Grip of the crop rectangle: a corner / edge (hx, hy ∈ −1…1, not both 0) or 'move'. */
export type CropGrip = { hx: -1 | 0 | 1; hy: -1 | 0 | 1 } | 'move';

/** Drag in progress (pointer down … up), outside the store like the region drag. */
let cropDrag: { grip: CropGrip; start: Point; crop0: Rect } | null = null;

/** The image shape and its asset, if `id` is an image with data. */
export function imageShape(doc: SchematicDoc, id: string): { s: Shape; a: ImageAsset } | null {
  const s = (doc.shapes ?? []).find((x) => x.id === id && x.type === 'image');
  const a = s?.image ? doc.images?.[s.image.asset] : undefined;
  return s && a ? { s, a } : null;
}

/** Insert an image asset at `at` (default: the middle of the view); selects it. */
export function insertImageAsset(a: ImageAsset, at?: Point, name?: string): string | null {
  const s = st();
  if (s.tool.kind !== 'select') s.setTool({ kind: 'select' });
  const known = !!s.doc.images?.[imageKey(a)];
  const problems = known ? [] : assetProblems(a, docImageBytes(s.doc));
  if (problems.length) {
    s.showToast(problems.join(' '));
    return null;
  }
  const { doc, key } = addImageAsset(s.doc, a);
  const centre = at ?? screenToWorld(s.view, { x: s.viewport.width / 2, y: s.viewport.height / 2 });
  const shape = createImageShape(newId('s'), key, a, centre);
  st().commit({ ...doc, shapes: [...(doc.shapes ?? []), shape] });
  st().setSelection([shape.id]);
  st().showToast(`Inserted ${name ?? 'image'} (${a.type.toUpperCase()}, ${Math.round(a.w)} × ${Math.round(a.h)})`);
  return shape.id;
}

/** Read a chosen / dropped file and insert it; errors are shown as a message. */
export async function insertImageFile(file: File, at?: Point): Promise<string | null> {
  try {
    const a = await readImageFile(file);
    return insertImageAsset(a, at, file.name);
  } catch (e) {
    st().showToast(e instanceof Error ? e.message : 'This image could not be inserted.');
    return null;
  }
}

// ───────────────────────── Crop tool ─────────────────────────

/** Start cropping image `id` (shows the whole image with the current crop on it). */
export function startCrop(id: string) {
  const s = st();
  const im = imageShape(s.doc, id);
  if (!im || s.tool.kind === 'move') return;
  const crop = cropOf(im.s, im.a);
  const full = withCrop(im.s, im.a, { x: 0, y: 0, w: im.a.w, h: im.a.h });
  const orig = s.doc;
  s.setDialog(null);
  s.setSelection([id]);
  s.setTool({ kind: 'crop', id, crop, orig });
  s.setDocTransient({ ...orig, shapes: (orig.shapes ?? []).map((x) => (x.id === id ? full : x)) });
}

/** The image being cropped (shown whole) and the current crop rectangle. */
export function cropState(): { s: Shape; a: ImageAsset; crop: Rect } | null {
  const t = st().tool;
  if (t.kind !== 'crop') return null;
  const im = imageShape(st().doc, t.id);
  return im ? { ...im, crop: t.crop } : null;
}

/** World corners (clockwise from top-left) of a rectangle in image units. */
export function cropCorners(c: { s: Shape; a: ImageAsset }, r: Rect): Point[] {
  return [
    { x: r.x, y: r.y },
    { x: r.x + r.w, y: r.y },
    { x: r.x + r.w, y: r.y + r.h },
    { x: r.x, y: r.y + r.h },
  ].map((p) => imageToWorld(c.s, c.a, p));
}

/** Handles of the crop rectangle in world coordinates. */
export function cropHandles(): { grip: { hx: -1 | 0 | 1; hy: -1 | 0 | 1 }; p: Point }[] {
  const c = cropState();
  if (!c) return [];
  const out: { grip: { hx: -1 | 0 | 1; hy: -1 | 0 | 1 }; p: Point }[] = [];
  for (const hy of [-1, 0, 1] as const) {
    for (const hx of [-1, 0, 1] as const) {
      if (!hx && !hy) continue;
      const q = { x: c.crop.x + ((hx + 1) / 2) * c.crop.w, y: c.crop.y + ((hy + 1) / 2) * c.crop.h };
      out.push({ grip: { hx, hy }, p: imageToWorld(c.s, c.a, q) });
    }
  }
  return out;
}

/** Pointer down while cropping: grab a handle, or the rectangle to move it. */
export function cropDown(p: Point, tol: number) {
  const c = cropState();
  if (!c) return;
  const h = cropHandles().find((x) => Math.hypot(x.p.x - p.x, x.p.y - p.y) <= tol);
  const q = worldToImage(c.s, c.a, p);
  const inside = q.x >= c.crop.x && q.x <= c.crop.x + c.crop.w && q.y >= c.crop.y && q.y <= c.crop.y + c.crop.h;
  cropDrag = h ? { grip: h.grip, start: q, crop0: c.crop } : inside ? { grip: 'move', start: q, crop0: c.crop } : null;
}

export function cropMove(p: Point) {
  const c = cropState();
  const t = st().tool;
  if (!c || !cropDrag || t.kind !== 'crop') return;
  const q = worldToImage(c.s, c.a, p);
  const r0 = cropDrag.crop0;
  let next: Rect;
  if (cropDrag.grip === 'move') {
    next = { ...r0, x: r0.x + q.x - cropDrag.start.x, y: r0.y + q.y - cropDrag.start.y };
  } else {
    let x0 = r0.x;
    let y0 = r0.y;
    let x1 = r0.x + r0.w;
    let y1 = r0.y + r0.h;
    const g = cropDrag.grip;
    const qx = Math.min(c.a.w, Math.max(0, q.x));
    const qy = Math.min(c.a.h, Math.max(0, q.y));
    if (g.hx === -1) x0 = Math.min(qx, x1 - 1);
    if (g.hx === 1) x1 = Math.max(qx, x0 + 1);
    if (g.hy === -1) y0 = Math.min(qy, y1 - 1);
    if (g.hy === 1) y1 = Math.max(qy, y0 + 1);
    next = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  st().setTool({ ...t, crop: clampCrop(next, c.a) });
}

export function cropUp() {
  cropDrag = null;
}

/** Show the whole image again (still in crop mode; Apply to keep it). */
export function resetCropRect() {
  const c = cropState();
  const t = st().tool;
  if (!c || t.kind !== 'crop') return;
  st().setTool({ ...t, crop: { x: 0, y: 0, w: c.a.w, h: c.a.h } });
}

/** Apply the crop: one undo step from the document as it was before cropping. */
export function applyCrop() {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'crop') return;
  cropDrag = null;
  const im = imageShape(t.orig, t.id);
  s.setTool({ kind: 'select' });
  if (!im) {
    s.setDocTransient(t.orig);
    return;
  }
  const next = withCrop(im.s, im.a, t.crop);
  s.setDocTransient(t.orig);
  if (JSON.stringify(next) === JSON.stringify(im.s)) return;
  s.commit({ ...t.orig, shapes: (t.orig.shapes ?? []).map((x) => (x.id === t.id ? next : x)) }, t.orig);
}

export function cancelCrop() {
  const s = st();
  const t = s.tool;
  if (t.kind !== 'crop') return;
  cropDrag = null;
  s.setTool({ kind: 'select' });
  s.setDocTransient(t.orig);
}

/** Reset Crop (outside crop mode): show the whole image, one undo step. */
export function resetCrop(id: string) {
  const s = st();
  const im = imageShape(s.doc, id);
  if (!im || !im.s.image?.crop || isFullCrop(cropOf(im.s, im.a), im.a)) return;
  const next = withCrop(im.s, im.a, { x: 0, y: 0, w: im.a.w, h: im.a.h });
  s.commit({ ...s.doc, shapes: (s.doc.shapes ?? []).map((x) => (x.id === id ? next : x)) });
}

/** Set an image's opacity (0–1; one undo step). */
export function imageOpacityDoc(doc: SchematicDoc, id: string, opacity: number): SchematicDoc {
  return {
    ...doc,
    shapes: (doc.shapes ?? []).map((x) => {
      if (x.id !== id || !x.image) return x;
      const { opacity: _o, ...img } = x.image;
      const o = Math.min(1, Math.max(0, Math.round(opacity * 100) / 100));
      return { ...x, image: o < 1 ? { ...img, opacity: o } : img };
    }),
  };
}
