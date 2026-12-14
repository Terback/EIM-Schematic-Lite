// v0.9.3: inserted images (PNG / SVG): storage, crop geometry, persistence, clipboard, export.
import { describe, expect, it } from 'vitest';
import type { ImageAsset, SchematicDoc, Shape } from '../types';
import { resolveSymbol } from '../library/registry';
import { THEMES } from './renderer/themes';
import { renderShape } from './renderer/shapeRender';
import { addShape, emptyDoc, extractClipboard, pasteClipboard } from './tools/docOps';
import { boxCorners } from './geometry/shapes';
import {
  MAX_DOC_IMAGE_BYTES,
  MAX_PNG_BYTES,
  addImageAsset,
  assetBytes,
  assetProblems,
  clampCrop,
  createImageShape,
  cropOf,
  imageKey,
  imageToWorld,
  isFullCrop,
  pngSize,
  pruneImages,
  withCrop,
  worldToImage,
} from './images/images';
import { pngAsset, svgAsset } from './images/loadImage';
import { parseProject, parseShape, serializeProject } from '../persistence/serialize';
import { buildExportSvg, type ExportOptions } from '../export/exporters';
import { DEFAULT_SETTINGS } from '../store/editorStore';

/** A real 1 × 1 transparent PNG. */
const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** The same PNG with its header saying w × h (enough for the header reader; not decodable). */
function pngWith(w: number, h: number): string {
  const bin = atob(PNG_1X1);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  new DataView(bytes.buffer).setUint32(16, w);
  new DataView(bytes.buffer).setUint32(20, h);
  return btoa(String.fromCharCode(...bytes));
}

const png = (w = 400, h = 200): ImageAsset => ({ type: 'png', data: pngWith(w, h), w, h });

function docWithImage(a: ImageAsset = png(), patch: Partial<Shape> = {}): { doc: SchematicDoc; s: Shape } {
  const added = addImageAsset(emptyDoc(), a);
  const s = { ...createImageShape('img1', added.key, a, { x: 100, y: 100 }), ...patch };
  return { doc: addShape(added.doc, s), s };
}

const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 3);
  expect(a.y).toBeCloseTo(b.y, 3);
};

describe('image assets', () => {
  it('reads the PNG size from the header and rejects other data', () => {
    expect(pngSize(PNG_1X1)).toEqual({ w: 1, h: 1 });
    expect(pngSize(pngWith(640, 480))).toEqual({ w: 640, h: 480 });
    expect(pngSize(btoa('GIF89a' + 'x'.repeat(60)))).toBeNull();
    expect(pngSize('not base64 at all !!')).toBeNull();
  });

  it('keys by content: equal data shares one asset, different data does not', () => {
    const a = png();
    const b = { ...png(), data: pngWith(400, 201) };
    expect(imageKey(a)).toBe(imageKey({ ...a }));
    expect(imageKey(a)).not.toBe(imageKey(b));
    expect(imageKey(a)).toMatch(/^img-png-[0-9a-f]{16}-[0-9a-z]+$/);
    let doc = emptyDoc();
    const r1 = addImageAsset(doc, a);
    const r2 = addImageAsset(r1.doc, { ...a });
    expect(r2.key).toBe(r1.key);
    expect(r2.doc).toBe(r1.doc);
    doc = addImageAsset(r2.doc, b).doc;
    expect(Object.keys(doc.images ?? {})).toHaveLength(2);
  });

  it('reports size limits with readable messages', () => {
    expect(assetProblems(png())).toEqual([]);
    const big: ImageAsset = { ...png(), data: pngWith(400, 200) + 'A'.repeat(Math.ceil((MAX_PNG_BYTES * 4) / 3)) };
    expect(assetProblems(big).join(' ')).toMatch(/PNG images can be at most 2\.0 MB/);
    expect(assetProblems(png(20000, 10)).join(' ')).toMatch(/between 1 and 16384/);
    expect(assetProblems(png(), MAX_DOC_IMAGE_BYTES).join(' ')).toMatch(/at most 6\.0 MB together/);
    expect(() => pngAsset(new Uint8Array([1, 2, 3]))).toThrow(/not a valid PNG/);
    expect(assetBytes({ type: 'png', data: PNG_1X1, w: 1, h: 1 })).toBe(atob(PNG_1X1).length);
  });

  it('drops assets no image shape uses', () => {
    const { doc } = docWithImage();
    expect(pruneImages(doc)).toBe(doc);
    const gone = pruneImages({ ...doc, shapes: [] });
    expect(gone.images).toBeUndefined();
    const extra = addImageAsset(doc, png(10, 10)).doc;
    expect(Object.keys(pruneImages(extra).images ?? {})).toEqual(Object.keys(doc.images ?? {}));
  });

  it('inserts with the aspect ratio locked and the longest side 240', () => {
    const s = createImageShape('i', 'k', { w: 400, h: 200 }, { x: 0, y: 0 });
    expect([s.w, s.h, s.x, s.y, s.lockAspect, s.layer]).toEqual([240, 120, -120, -60, true, 'front']);
  });
});

describe('SVG images are sanitised', () => {
  it('removes scripts, handlers and external references; keeps root presentation', () => {
    const a = svgAsset(
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 50 20" fill="#f00" onload="alert(1)">` +
        `<script>alert(2)</script><rect id="r" width="10" height="10" onclick="x()"/>` +
        `<image href="https://example.com/x.png" width="5" height="5"/><use xlink:href="#r" x="20"/>` +
        `<a href="javascript:alert(3)"><circle r="2"/></a></svg>`,
    );
    expect(a.type).toBe('svg');
    expect(a.vb).toEqual({ x: 0, y: 0, w: 50, h: 20 });
    expect([a.w, a.h]).toEqual([50, 20]);
    expect(a.data).not.toMatch(/script|onload|onclick|example\.com|javascript:/i);
    expect(a.data).toMatch(/fill="#f00"/);
    expect(a.data).toMatch(/<rect/);
  });

  it('rejects invalid and empty SVG', () => {
    expect(() => svgAsset('<svg')).toThrow();
    expect(() => svgAsset('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>x()</script></svg>')).toThrow(/no drawable content/);
  });

  it('scopes element ids per shape so two copies never collide', () => {
    const a = svgAsset(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs><rect width="10" height="10" fill="url(#g)"/></svg>',
    );
    const key = imageKey(a);
    const s1 = createImageShape('one', key, a, { x: 0, y: 0 });
    const s2 = { ...s1, id: 'two' };
    const m1 = renderShape(s1, 'Arial', false, { [key]: a });
    const m2 = renderShape(s2, 'Arial', false, { [key]: a });
    expect(m1).toMatch(/id="img-one-g"/);
    expect(m1).toMatch(/url\(#img-one-g\)/);
    expect(m2).toMatch(/id="img-two-g"/);
  });
});

describe('crop geometry', () => {
  const a = { w: 400, h: 200 };

  it('clamps the crop inside the image with a minimum size', () => {
    expect(clampCrop({ x: -10, y: 190, w: 0, h: 50 }, a)).toEqual({ x: 0, y: 150, w: 4, h: 50 });
    expect(clampCrop({ x: 390, y: 0, w: 100, h: 500 }, a)).toEqual({ x: 300, y: 0, w: 100, h: 200 });
    expect(isFullCrop(cropOf(docWithImage().s, a), a)).toBe(true);
  });

  for (const rotation of [0, 30, 90, 217]) {
    it(`keeps visible image points fixed in the world (rotation ${rotation}°, resized)`, () => {
      const { s } = docWithImage(png(), { rotation, w: 300, h: 90 });
      const probe = { x: 150, y: 80 };
      const before = imageToWorld(s, a, probe);
      const cropped = withCrop(s, a, { x: 100, y: 40, w: 200, h: 120 });
      expect(cropped.image?.crop).toEqual({ x: 100, y: 40, w: 200, h: 120 });
      near(imageToWorld(cropped, a, probe), before);
      // Scale unchanged: 300 / 400 and 90 / 200.
      expect(cropped.w).toBeCloseTo(150, 4);
      expect(cropped.h).toBeCloseTo(54, 4);
      // Re-edit and reset: same world position, crop removed.
      const reset = withCrop(cropped, a, { x: 0, y: 0, w: 400, h: 200 });
      expect(reset.image?.crop).toBeUndefined();
      near({ x: reset.x, y: reset.y }, { x: s.x, y: s.y });
      expect([reset.w, reset.h]).toEqual([s.w, s.h]);
      near(worldToImage(cropped, a, before), probe);
    });
  }

  it('the crop box corners are the image points at the crop corners', () => {
    const { s } = docWithImage(png(), { rotation: 45 });
    const c = withCrop(s, a, { x: 40, y: 20, w: 100, h: 60 });
    const corners = boxCorners(c);
    near(corners[0], imageToWorld(c, a, { x: 40, y: 20 }));
    near(corners[2], imageToWorld(c, a, { x: 140, y: 80 }));
  });
});

describe('rendering, persistence, clipboard and export', () => {
  it('draws only the crop (nested viewBox), with opacity, as a PNG data image', () => {
    const { doc, s } = docWithImage();
    const c = { ...withCrop(s, png(), { x: 100, y: 50, w: 200, h: 100 }), image: { ...withCrop(s, png(), { x: 100, y: 50, w: 200, h: 100 }).image!, opacity: 0.5 } };
    const m = renderShape(c, 'Arial', false, doc.images);
    expect(m).toMatch(/viewBox="100 50 200 100"/);
    expect(m).toMatch(/preserveAspectRatio="none" overflow="hidden" opacity="0.5"/);
    expect(m).toMatch(/href="data:image\/png;base64,/);
    // A missing asset draws a placeholder, never fails.
    expect(renderShape(c, 'Arial', false, {})).toMatch(/stroke-dasharray/);
  });

  it('the editor can draw PNGs from its own URLs; SVG images and exports never use them', () => {
    const { doc, s } = docWithImage();
    const asked: string[] = [];
    const href = (key: string) => (asked.push(key), `blob:test/${key}`);
    const m = renderShape(s, 'Arial', true, doc.images, href);
    expect(m).toContain(`href="blob:test/${s.image!.asset}"`);
    expect(m).not.toContain('base64');
    expect(asked).toEqual([s.image!.asset]);
    const v = docWithImage(svgAsset('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'));
    expect(renderShape(v.s, 'Arial', true, v.doc.images, href)).not.toContain('blob:');
    expect(asked).toHaveLength(1);
    const o: ExportOptions = { theme: THEMES.monochrome, getSym: (id) => resolveSymbol(id, {}), background: 'white', padding: 4, includeRefImage: false, refImage: null };
    expect(buildExportSvg(doc, o)!.svg).toMatch(/href="data:image\/png;base64,/);
  });

  it('round-trips through the project file, unused assets dropped', () => {
    const { doc, s } = docWithImage();
    const cropped = withCrop(s, png(), { x: 10, y: 20, w: 100, h: 50 });
    const withOp: Shape = { ...cropped, rotation: 33, image: { ...cropped.image!, opacity: 0.4 } };
    const d2 = { ...addImageAsset(doc, png(8, 8)).doc, shapes: [withOp] };
    const text = serializeProject(d2, DEFAULT_SETTINGS, null);
    const back = parseProject(text).doc;
    expect(Object.keys(back.images ?? {})).toEqual([s.image!.asset]);
    expect(back.images?.[s.image!.asset]).toEqual(doc.images?.[s.image!.asset]);
    const b = back.shapes?.[0];
    expect(b?.type).toBe('image');
    expect(b?.image).toEqual({ asset: s.image!.asset, crop: { x: 10, y: 20, w: 100, h: 50 }, opacity: 0.4 });
    expect(b?.rotation).toBe(33);
  });

  it('rejects unsafe or malformed image data in files', () => {
    const { s } = docWithImage();
    expect(parseShape({ ...s, image: { asset: '../evil' } })).toBeNull();
    const file = JSON.parse(serializeProject(docWithImage().doc, DEFAULT_SETTINGS, null));
    const key = Object.keys(file.images)[0];
    file.images['img-svg-0000000000000000-1'] = { type: 'svg', data: '<script>alert(1)</script><rect onclick="x()" width="1" height="1"/>', vb: { x: 0, y: 0, w: 1, h: 1 } };
    file.images['img-png-0000000000000000-2'] = { type: 'png', data: btoa('not a png at all, really not one'), w: 1, h: 1 };
    file.shapes.push({ ...file.shapes[0], id: 'x2', image: { asset: 'img-svg-0000000000000000-1' } });
    file.shapes.push({ ...file.shapes[0], id: 'x3', image: { asset: 'img-png-0000000000000000-2' } });
    file.images[key].w = 99999; // the size always comes from the PNG header
    const back = parseProject(JSON.stringify(file)).doc;
    expect(back.images?.[key]?.w).toBe(400);
    expect(back.images?.['img-svg-0000000000000000-1']?.data).not.toMatch(/script|onclick/);
    expect(back.images?.['img-png-0000000000000000-2']).toBeUndefined();
  });

  it('copies carry their asset once; pasting into another drawing adds it', () => {
    const { doc, s } = docWithImage();
    const clip = extractClipboard(doc, new Set([s.id]));
    expect(Object.keys(clip.images ?? {})).toEqual([s.image!.asset]);
    const getSym = (id: string) => resolveSymbol(id, {});
    const same = pasteClipboard(doc, clip, { x: 20, y: 20 }, getSym).doc;
    expect(same.shapes).toHaveLength(2);
    expect(Object.keys(same.images ?? {})).toHaveLength(1);
    expect(same.shapes?.[1].image?.asset).toBe(s.image!.asset);
    const other = pasteClipboard(emptyDoc(), clip, { x: 0, y: 0 }, getSym).doc;
    expect(other.images?.[s.image!.asset]).toEqual(doc.images?.[s.image!.asset]);
  });

  it('exports the cropped, rotated image as vector SVG without editor handles', () => {
    const svg = svgAsset('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><path d="M0 0H100V50Z" fill="#0a0"/></svg>');
    const added = addImageAsset(emptyDoc(), svg);
    const s = withCrop({ ...createImageShape('pic', added.key, svg, { x: 0, y: 0 }), rotation: 20 }, svg, { x: 0, y: 0, w: 50, h: 50 });
    const doc = addShape(added.doc, s);
    const o: ExportOptions = { theme: THEMES.monochrome, getSym: (id) => resolveSymbol(id, {}), background: 'transparent', padding: 4, includeRefImage: false, refImage: null };
    const out = buildExportSvg(doc, o)!;
    expect(out.svg).toMatch(/<path d="M0 0H100V50Z" fill="#0a0"/);
    expect(out.svg).toMatch(/viewBox="0 0 50 50"/);
    expect(out.svg).toMatch(/rotate\(20 /);
    expect(out.svg).not.toMatch(/crop-handle|data-id=/);
    // Region export keeps the image and its data.
    const reg = buildExportSvg(doc, { ...o, region: { x: -60, y: -60, w: 120, h: 120 } })!;
    expect(reg.svg).toMatch(/viewBox="0 0 50 50"/);
  });
});
