// Per-instance graphics of Breadboard Library parts (drawn over the shared body definition):
// resistor colour bands from the value, and the value printed on the body (DIP top label,
// TO-92 marking). Pure string output, shared by the editor and export.

import type { ComponentInstance, SymbolDef } from '../../types';
import { localToWorld, orientPoint, orientTransform } from '../geometry/orientation';
import { BAND_COLORS, resistorBands } from '../../library/breadboard/resistorCode';

const n = (v: number) => String(Math.round(v * 100) / 100);
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);

/** Average glyph width of Arial-like fonts in em (estimate; the label is squeezed when too wide). */
const EM = 0.58;

export function physicalOverlay(c: ComponentInstance, sym: SymbolDef): string {
  const ph = sym.physical;
  if (!ph || ph.kind !== 'part') return '';
  let s = '';
  if (ph.bands?.length) {
    const colors = resistorBands(c.value);
    if (colors) {
      s += `<g transform="${orientTransform(c)}" stroke="none">`;
      ph.bands.forEach((r, i) => {
        s += `<rect x="${n(r.x)}" y="${n(r.y)}" width="${n(r.w)}" height="${n(r.h)}" fill="${BAND_COLORS[colors[i]] ?? '#888'}"/>`;
      });
      s += '</g>';
    }
  }
  const L = ph.label;
  const text = c.value.trim();
  if (L && text) {
    // World position and a readable direction: the label runs along the body's local x axis,
    // flipped when that would read right-to-left or top-to-bottom; never mirrored.
    const p = localToWorld({ x: L.x, y: L.y }, c);
    const d = orientPoint({ x: 1, y: 0 }, { rotation: c.rotation, mirror: c.mirror });
    let angle = Math.round((Math.atan2(d.y, d.x) * 180) / Math.PI);
    if (angle === 180 || angle === -180) angle = 0;
    if (angle === 90) angle = -90;
    const k = c.scale && c.scale > 0 ? c.scale : 1;
    const size = L.size * k;
    const maxW = L.maxWidth * k;
    const fit = text.length * EM * size > maxW ? ` textLength="${n(maxW)}" lengthAdjust="spacingAndGlyphs"` : '';
    const rot = angle ? ` transform="rotate(${angle} ${n(p.x)} ${n(p.y)})"` : '';
    s +=
      `<text x="${n(p.x)}" y="${n(p.y)}" dy="0.35em" font-size="${n(size)}" font-family="Arial, Helvetica, sans-serif" ` +
      `font-weight="bold" text-anchor="middle" fill="${L.color}" stroke="none"${fit}${rot}>${esc(text)}</text>`;
  }
  return s;
}
