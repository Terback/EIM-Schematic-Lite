import type { PinDef, Representation, SymbolDef } from '../../types';
import { newId } from '../../utils/id';
import type { SanitizedSvg } from './svgSanitize';

export interface SvgImportOptions {
  svg: SanitizedSvg;
  /** Target width in world units (height follows the aspect ratio). */
  width: number;
  name: string;
  category: string;
  refPrefix: string;
  defaultValue: string;
  /** Pins in symbol-local coordinates (origin = centre of the symbol). */
  pins: PinDef[];
  /** How the artwork is meant (colours are always kept as authored). */
  representation?: Representation;
}

export function importedSize(svg: SanitizedSvg, width: number): { w: number; h: number } {
  const w = Math.max(10, width);
  return { w, h: Math.max(10, Math.round((w * svg.viewBox.h) / svg.viewBox.w)) };
}

/** Build a SymbolDef from sanitised SVG content. Content keeps its own colours. */
export function buildSvgSymbol(o: SvgImportOptions): SymbolDef {
  const { w, h } = importedSize(o.svg, o.width);
  const vb = o.svg.viewBox;
  // Reset the inherited symbol styles (fill:none, currentColor stroke) to SVG defaults so
  // imported artwork renders as authored.
  const body =
    `<svg x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" ` +
    `viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" preserveAspectRatio="xMidYMid meet" overflow="visible">` +
    `<g fill="#000" stroke="none" stroke-width="1">${o.svg.inner}</g></svg>`;
  const pinExt = o.pins.reduce(
    (r, p) => ({
      x1: Math.min(r.x1, p.x),
      y1: Math.min(r.y1, p.y),
      x2: Math.max(r.x2, p.x),
      y2: Math.max(r.y2, p.y),
    }),
    { x1: -w / 2, y1: -h / 2, x2: w / 2, y2: h / 2 },
  );
  return {
    id: newId('custom'),
    name: o.name || 'Custom symbol',
    category: o.category || 'Custom',
    refPrefix: o.refPrefix || 'U',
    defaultValue: o.defaultValue,
    body,
    pins: o.pins,
    bounds: { x: pinExt.x1, y: pinExt.y1, w: pinExt.x2 - pinExt.x1, h: pinExt.y2 - pinExt.y1 },
    refPos: { x: 0, y: pinExt.y1 - 8 },
    valuePos: { x: 0, y: pinExt.y2 + 8 },
    kind: 'svg',
    ...(o.representation ? { representation: o.representation } : {}),
    keywords: [o.name.toLowerCase(), 'custom'],
  };
}
