import type { Rect, ReferenceImage, SchematicDoc, Theme } from '../types';
import { componentFullRect, docBounds, inflate, pinWorldPositions, rectsIntersect, textItemLayout, unionRect } from '../editor/geometry/bounds';
import { shapeBounds } from '../editor/geometry/shapes';
import { wireRect } from '../editor/geometry/jumperPath';
import { renderReferenceImage, renderScene } from '../editor/renderer/scene';
import type { GetSym } from '../editor/tools/docOps';

export interface ExportOptions {
  theme: Theme;
  getSym: GetSym;
  background: 'white' | 'transparent';
  /** Padding around the content in world units (= CSS px at 1×). */
  padding: number;
  includeRefImage: boolean;
  refImage: ReferenceImage | null;
  /**
   * Export only this world rectangle (Selected Region). The drawing is clipped exactly at its
   * edge; padding is added outside it. Omitted / null = Entire Drawing (cropped to the content).
   */
  region?: Rect | null;
}

/** Id of the export clip path (export-only; symbol ids are scoped per definition, never this). */
export const REGION_CLIP_ID = 'eim-export-region';

/**
 * The document reduced to what can show inside `r` (objects completely outside are left out of
 * the file). Clipping is still applied: this only keeps the SVG small. A small margin keeps
 * strokes, junction dots and markers that touch the edge.
 */
export function docInRegion(doc: SchematicDoc, r: Rect, getSym: ExportOptions['getSym']): SchematicDoc {
  const area = inflate(r, 6);
  const hit = (b: Rect) => rectsIntersect(area, b);
  const components = doc.components.filter((c) => {
    const sym = getSym(c.symbolId);
    let b = componentFullRect(c, sym);
    for (const p of pinWorldPositions(c, sym)) b = unionRect(b, { x: p.x, y: p.y, w: 0, h: 0 })!;
    return hit(b);
  });
  const keep = new Set(components.map((c) => c.id));
  return {
    ...doc,
    components,
    // Jumper connectors reach up to 24 units past a wire end.
    wires: doc.wires.filter((w) => hit(w.style === 'jumper' ? inflate(wireRect(w), 26) : wireRect(w))),
    junctions: doc.junctions.filter((j) => hit({ x: j.x, y: j.y, w: 0, h: 0 })),
    texts: doc.texts.filter((t) => hit(textItemLayout(t).rect)),
    shapes: (doc.shapes ?? []).filter((s) => hit(shapeBounds(s))),
    ...(doc.noConnects ? { noConnects: doc.noConnects.filter((m) => keep.has(m.component)) } : {}),
  };
}

export interface ExportResult {
  svg: string;
  /** Size at 1× in CSS pixels. */
  width: number;
  height: number;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

export function exportBounds(doc: SchematicDoc, o: Pick<ExportOptions, 'getSym' | 'includeRefImage' | 'refImage'>): Rect | null {
  let b = docBounds(doc, o.getSym);
  const img = o.refImage;
  if (o.includeRefImage && img?.visible) {
    b = unionRect(b, { x: img.x, y: img.y, w: img.naturalWidth * img.scale, h: img.naturalHeight * img.scale });
  }
  return b;
}

/**
 * Standalone SVG cropped to the content. No grid, selection, anchors or previews: those live
 * only in the editor overlay. Symbol definitions are embedded in <defs>.
 */
export function buildExportSvg(doc: SchematicDoc, o: ExportOptions): ExportResult | null {
  if (o.region) return buildRegionSvg(doc, o, o.region);
  const b = exportBounds(doc, o);
  if (!b) return null;
  const pad = Math.max(0, o.padding);
  const x = Math.floor(b.x - pad);
  const y = Math.floor(b.y - pad);
  const width = Math.ceil(b.x + b.w + pad) - x;
  const height = Math.ceil(b.y + b.h + pad) - y;
  const bg = o.background === 'white' ? `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="#ffffff"/>` : '';
  const img = o.includeRefImage && o.refImage?.visible ? renderReferenceImage(o.refImage) : '';
  const scene = renderScene(doc, { theme: o.theme, getSym: o.getSym });
  const svg =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${r2(width)}" height="${r2(height)}" viewBox="${x} ${y} ${width} ${height}">\n` +
    `<!-- Created with EIM Schematic Lite -->\n` +
    `${bg}${img}${scene}\n</svg>\n`;
  return { svg, width, height };
}

/**
 * Selected Region: viewBox = region + padding; everything is drawn inside one clip path of exactly
 * the region, so wires, symbols, text, equations and artwork are cut geometrically at its edge.
 * Vector output; the background (if any) covers the padding too.
 */
function buildRegionSvg(doc: SchematicDoc, o: ExportOptions, region: Rect): ExportResult | null {
  if (!(region.w > 0 && region.h > 0)) return null;
  const pad = Math.max(0, o.padding);
  const x = region.x - pad;
  const y = region.y - pad;
  const width = region.w + pad * 2;
  const height = region.h + pad * 2;
  const bg = o.background === 'white' ? `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(width)}" height="${r2(height)}" fill="#ffffff"/>` : '';
  const img = o.includeRefImage && o.refImage?.visible ? renderReferenceImage(o.refImage) : '';
  const scene = renderScene(docInRegion(doc, region, o.getSym), { theme: o.theme, getSym: o.getSym });
  const clip =
    `<defs><clipPath id="${REGION_CLIP_ID}" clipPathUnits="userSpaceOnUse">` +
    `<rect x="${r2(region.x)}" y="${r2(region.y)}" width="${r2(region.w)}" height="${r2(region.h)}"/></clipPath></defs>`;
  const svg =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ` +
    `width="${r2(width)}" height="${r2(height)}" viewBox="${r2(x)} ${r2(y)} ${r2(width)} ${r2(height)}">\n` +
    `<!-- Created with EIM Schematic Lite (selected region) -->\n` +
    `${bg}${clip}<g clip-path="url(#${REGION_CLIP_ID})">${img}${scene}</g>\n</svg>\n`;
  return { svg, width, height };
}

/** Rasterise the export SVG at `scale`× to a PNG blob. */
export async function exportPng(doc: SchematicDoc, o: ExportOptions, scale: number): Promise<Blob | null> {
  const res = buildExportSvg(doc, o);
  if (!res) return null;
  return rasterizeSvg(res, o.background, scale);
}

/** Rasterise an export SVG at `scale`× to a PNG blob (white or transparent background). */
export async function rasterizeSvg(res: ExportResult, background: ExportOptions['background'], scale: number): Promise<Blob | null> {
  const w = Math.round(res.width * scale);
  const h = Math.round(res.height * scale);
  const url = URL.createObjectURL(new Blob([res.svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const img = new Image();
    img.decoding = 'sync';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to render SVG for PNG export'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    if (background === 'white') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(img, 0, 0, w, h);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}
