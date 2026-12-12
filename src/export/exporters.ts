import type { Rect, ReferenceImage, SchematicDoc, Theme } from '../types';
import { docBounds, unionRect } from '../editor/geometry/bounds';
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

/** Rasterise the export SVG at `scale`× to a PNG blob. */
export async function exportPng(doc: SchematicDoc, o: ExportOptions, scale: number): Promise<Blob | null> {
  const res = buildExportSvg(doc, o);
  if (!res) return null;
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
    if (o.background === 'white') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(img, 0, 0, w, h);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}
