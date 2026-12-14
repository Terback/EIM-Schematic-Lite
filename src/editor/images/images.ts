// Inserted images (v0.9.3): pure, DOM-free helpers shared by the editor, the renderer and the
// file loader. An image is a box shape (`type: 'image'`) that shows part of an asset stored once
// per document in `doc.images` under a content key, so copies and duplicates share the data.
//
// Crop: `image.crop` is the visible rectangle in image units (PNG pixels / SVG viewBox units).
// The box shows that rectangle scaled to w × h (scale kx = w / crop.w, ky = h / crop.h). Changing
// the crop keeps every visible image point where it was in the world (rotation included), so a
// crop can be edited again, or reset, without moving the picture.

import type { ImageAsset, Point, Rect, SchematicDoc, Shape } from '../../types';
import { toLocal, toWorld } from '../geometry/shapes';

/** Largest PNG file accepted (bytes). */
export const MAX_PNG_BYTES = 2 * 1024 * 1024;
/** Largest SVG accepted (characters, before and after sanitising). */
export const MAX_SVG_CHARS = 1024 * 1024;
/** Largest total image data in one document (bytes as stored). */
export const MAX_DOC_IMAGE_BYTES = 6 * 1024 * 1024;
/** Largest natural size on either side (PNG pixels / SVG units). */
export const MAX_IMAGE_SIDE = 16384;
/** Longest side of a newly inserted image, in world units. */
export const INSERT_SIDE = 240;
/** Smallest crop, in image units (and never less than 1 % of the side). */
export const MIN_CROP = 2;

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Bytes an asset takes as stored (base64 decoded size for PNG, characters for SVG). */
export function assetBytes(a: ImageAsset): number {
  if (a.type === 'svg') return a.data.length;
  const pad = a.data.endsWith('==') ? 2 : a.data.endsWith('=') ? 1 : 0;
  return Math.floor((a.data.length * 3) / 4) - pad;
}

/** Total stored image data of a document. */
export function docImageBytes(doc: SchematicDoc): number {
  return Object.values(doc.images ?? {}).reduce((n, a) => n + assetBytes(a), 0);
}

/** PNG size from its header (IHDR), or null when the data is not a PNG. */
export function pngSize(base64: string): { w: number; h: number } | null {
  if (!B64.test(base64.slice(0, 64).replace(/=+$/, '')) || base64.length < 44) return null;
  let bin: string;
  try {
    bin = atob(base64.slice(0, 44));
  } catch {
    return null;
  }
  const b = (i: number) => bin.charCodeAt(i);
  if (PNG_SIG.some((v, i) => b(i) !== v)) return null;
  if (bin.slice(12, 16) !== 'IHDR') return null;
  const u32 = (i: number) => ((b(i) << 24) >>> 0) + (b(i + 1) << 16) + (b(i + 2) << 8) + b(i + 3);
  const w = u32(16);
  const h = u32(20);
  return w > 0 && h > 0 ? { w, h } : null;
}

/** Is this base64 text a whole, well-formed base64 string? */
export function isBase64(s: string): boolean {
  return s.length % 4 === 0 && B64.test(s);
}

/** Content key of an asset: equal data → equal key (FNV-1a, two seeds, plus the length). */
export function imageKey(a: ImageAsset): string {
  const text = `${a.type}|${a.data}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x01000193) ^ (h2 >>> 13);
  }
  const hex = (v: number) => (v >>> 0).toString(16).padStart(8, '0');
  return `img-${a.type}-${hex(h1)}${hex(h2)}-${text.length.toString(36)}`;
}

/**
 * Problems that keep an asset out of a document (sizes and format), as user-readable sentences.
 * `existing` = bytes already stored in the document (the asset itself excluded).
 */
export function assetProblems(a: ImageAsset, existing = 0): string[] {
  const out: string[] = [];
  if (!(a.w > 0 && a.h > 0) || a.w > MAX_IMAGE_SIDE || a.h > MAX_IMAGE_SIDE) out.push(`The image size must be between 1 and ${MAX_IMAGE_SIDE} on each side.`);
  if (a.type === 'png') {
    if (!isBase64(a.data) || !pngSize(a.data)) out.push('The file is not a valid PNG image.');
    if (assetBytes(a) > MAX_PNG_BYTES) out.push(`PNG images can be at most ${mb(MAX_PNG_BYTES)} (this one is ${mb(assetBytes(a))}).`);
  } else if (a.data.length > MAX_SVG_CHARS) {
    out.push(`SVG images can be at most ${mb(MAX_SVG_CHARS)} after cleaning (this one is ${mb(a.data.length)}).`);
  }
  if (existing + assetBytes(a) > MAX_DOC_IMAGE_BYTES) {
    out.push(`Images in one project can take at most ${mb(MAX_DOC_IMAGE_BYTES)} together; this one would make ${mb(existing + assetBytes(a))}.`);
  }
  return out;
}

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(n < 1024 * 1024 ? 2 : 1)} MB`;

/** Add an asset to the document (once per content) and return its key. */
export function addImageAsset(doc: SchematicDoc, a: ImageAsset): { doc: SchematicDoc; key: string } {
  const key = imageKey(a);
  if (doc.images?.[key]) return { doc, key };
  return { doc: { ...doc, images: { ...(doc.images ?? {}), [key]: a } }, key };
}

/** Drop assets no image shape uses (run on every commit; history keeps older snapshots whole). */
export function pruneImages(doc: SchematicDoc): SchematicDoc {
  const imgs = doc.images;
  if (!imgs) return doc;
  const used = new Set((doc.shapes ?? []).flatMap((s) => (s.type === 'image' && s.image ? [s.image.asset] : [])));
  const keys = Object.keys(imgs);
  if (keys.every((k) => used.has(k))) return keys.length ? doc : withoutImages(doc);
  const kept = Object.fromEntries(keys.filter((k) => used.has(k)).map((k) => [k, imgs[k]]));
  return Object.keys(kept).length ? { ...doc, images: kept } : withoutImages(doc);
}

function withoutImages(doc: SchematicDoc): SchematicDoc {
  const { images: _i, ...rest } = doc;
  return rest as SchematicDoc;
}

/** The assets used by some shapes (for the clipboard). */
export function imagesFor(doc: SchematicDoc, shapes: Shape[]): Record<string, ImageAsset> | undefined {
  const out: Record<string, ImageAsset> = {};
  for (const s of shapes) {
    const k = s.type === 'image' ? s.image?.asset : undefined;
    if (k && doc.images?.[k]) out[k] = doc.images[k];
  }
  return Object.keys(out).length ? out : undefined;
}

/** The visible rectangle of an image shape in image units (clamped to the image). */
export function cropOf(s: Shape, a: Pick<ImageAsset, 'w' | 'h'>): Rect {
  return clampCrop(s.image?.crop ?? { x: 0, y: 0, w: a.w, h: a.h }, a);
}

/** A crop rectangle kept inside the image and at least MIN_CROP (or 1 %) on each side. */
export function clampCrop(c: Rect, a: Pick<ImageAsset, 'w' | 'h'>): Rect {
  const minW = Math.min(a.w, Math.max(MIN_CROP, a.w * 0.01));
  const minH = Math.min(a.h, Math.max(MIN_CROP, a.h * 0.01));
  const w = Math.min(a.w, Math.max(minW, c.w));
  const h = Math.min(a.h, Math.max(minH, c.h));
  const x = Math.min(a.w - w, Math.max(0, c.x));
  const y = Math.min(a.h - h, Math.max(0, c.y));
  return { x: r4(x), y: r4(y), w: r4(w), h: r4(h) };
}

const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** Is the crop the whole image? */
export function isFullCrop(c: Rect, a: Pick<ImageAsset, 'w' | 'h'>): boolean {
  return Math.abs(c.x) < 1e-6 && Math.abs(c.y) < 1e-6 && Math.abs(c.w - a.w) < 1e-6 && Math.abs(c.h - a.h) < 1e-6;
}

/**
 * The image shape showing `crop` instead of its current crop, with every visible image point
 * staying where it is in the world (same scale and rotation; the box moves and resizes).
 */
export function withCrop(s: Shape, a: Pick<ImageAsset, 'w' | 'h'>, crop: Rect): Shape {
  const cur = cropOf(s, a);
  const c = clampCrop(crop, a);
  const kx = s.w / cur.w;
  const ky = s.h / cur.h;
  // Centre of the new crop, in the shape's local (unrotated, centred) frame.
  const local: Point = { x: (c.x + c.w / 2 - cur.x) * kx - s.w / 2, y: (c.y + c.h / 2 - cur.y) * ky - s.h / 2 };
  const centre = toWorld(s, local);
  const w = c.w * kx;
  const h = c.h * ky;
  const { crop: _old, ...rest } = s.image!;
  const img = isFullCrop(c, a) ? rest : { ...rest, crop: c };
  return { ...s, x: r4(centre.x - w / 2), y: r4(centre.y - h / 2), w: r4(w), h: r4(h), image: img };
}

/** Image point (image units) → world point, for the shape as it is drawn. */
export function imageToWorld(s: Shape, a: Pick<ImageAsset, 'w' | 'h'>, p: Point): Point {
  const cur = cropOf(s, a);
  const kx = s.w / cur.w;
  const ky = s.h / cur.h;
  return toWorld(s, { x: (p.x - cur.x) * kx - s.w / 2, y: (p.y - cur.y) * ky - s.h / 2 });
}

/** World point → image point (image units), for the shape as it is drawn. */
export function worldToImage(s: Shape, a: Pick<ImageAsset, 'w' | 'h'>, p: Point): Point {
  const cur = cropOf(s, a);
  const kx = s.w / cur.w;
  const ky = s.h / cur.h;
  const l = toLocal(s, p);
  return { x: (l.x + s.w / 2) / kx + cur.x, y: (l.y + s.h / 2) / ky + cur.y };
}

/** A new image shape centred at `at`, longest side `side` world units, aspect kept. */
export function createImageShape(id: string, key: string, a: Pick<ImageAsset, 'w' | 'h'>, at: Point, side = INSERT_SIDE): Shape {
  const k = side / Math.max(a.w, a.h);
  const w = r4(a.w * k);
  const h = r4(a.h * k);
  return {
    id,
    type: 'image',
    x: r4(at.x - w / 2),
    y: r4(at.y - h / 2),
    w,
    h,
    rotation: 0,
    stroke: null,
    strokeWidth: 1,
    dash: 'solid',
    fill: null,
    fillOpacity: 0,
    lockAspect: true,
    image: { asset: key },
    layer: 'front',
  };
}
