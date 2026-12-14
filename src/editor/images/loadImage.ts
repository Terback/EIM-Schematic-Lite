// Read an image file chosen or dropped by the user into an ImageAsset (browser only).
// PNG: checked by its header, kept byte for byte (transparency included). SVG: parsed and
// sanitised (no scripts, event handlers or external references; only url(#local) and embedded
// raster data), the root's presentation attributes kept on a wrapper group, ids scoped per shape
// when drawn. Every failure is a user-readable Error.

import type { ImageAsset } from '../../types';
import { sanitizeFragment, sanitizeSvgDocument } from '../../library/custom/svgSanitize';
import { MAX_PNG_BYTES, MAX_SVG_CHARS, assetProblems, pngSize } from './images';

/** Presentation attributes of the SVG root that its content inherits. */
const ROOT_ATTRS = [
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap',
  'stroke-linejoin', 'stroke-miterlimit', 'stroke-dasharray', 'opacity', 'font-family', 'font-size',
  'font-weight', 'font-style', 'color', 'style',
];

export const IMAGE_ACCEPT = '.png,.svg,image/png,image/svg+xml';

export function isImageFile(f: File): boolean {
  return /\.(png|svg)$/i.test(f.name) || f.type === 'image/png' || f.type === 'image/svg+xml';
}

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) bin += String.fromCharCode(...bytes.subarray(i, i + CH));
  return btoa(bin);
}

/** SVG text → asset (sanitised). */
export function svgAsset(text: string): ImageAsset {
  if (text.length > MAX_SVG_CHARS) throw new Error(`SVG images can be at most ${mb(MAX_SVG_CHARS)} (this file is ${mb(text.length)}).`);
  let res: ReturnType<typeof sanitizeSvgDocument>;
  try {
    res = sanitizeSvgDocument(text);
  } catch {
    throw new Error('This SVG file could not be read (it is not valid SVG).');
  }
  const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  const attrs = ROOT_ATTRS.flatMap((a) => {
    const v = root.getAttribute(a);
    return v ? [`${a}="${v.replace(/[&"<>]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' })[c]!)}"`] : [];
  });
  const markup = attrs.length ? sanitizeFragment(`<g ${attrs.join(' ')}>${res.inner}</g>`) : res.inner;
  if (!markup.trim()) throw new Error('This SVG file has no drawable content after removing unsafe parts.');
  const vb = res.viewBox;
  const asset: ImageAsset = { type: 'svg', data: markup, vb, w: vb.w, h: vb.h };
  const problems = assetProblems(asset);
  if (problems.length) throw new Error(problems.join(' '));
  return asset;
}

/** PNG bytes → asset. */
export function pngAsset(bytes: Uint8Array): ImageAsset {
  if (bytes.length > MAX_PNG_BYTES) throw new Error(`PNG images can be at most ${mb(MAX_PNG_BYTES)} (this file is ${mb(bytes.length)}).`);
  const data = toBase64(bytes);
  const size = pngSize(data);
  if (!size) throw new Error('This file is not a valid PNG image.');
  const asset: ImageAsset = { type: 'png', data, w: size.w, h: size.h };
  const problems = assetProblems(asset);
  if (problems.length) throw new Error(problems.join(' '));
  return asset;
}

/** Read a .png or .svg file. */
export async function readImageFile(file: File): Promise<ImageAsset> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.svg') || file.type === 'image/svg+xml') {
    if (file.size > MAX_SVG_CHARS * 4) throw new Error(`SVG images can be at most ${mb(MAX_SVG_CHARS)} (this file is ${mb(file.size)}).`);
    return svgAsset(await file.text());
  }
  if (name.endsWith('.png') || file.type === 'image/png') {
    if (file.size > MAX_PNG_BYTES) throw new Error(`PNG images can be at most ${mb(MAX_PNG_BYTES)} (this file is ${mb(file.size)}).`);
    return pngAsset(new Uint8Array(await file.arrayBuffer()));
  }
  throw new Error('Only PNG and SVG images can be inserted.');
}
