// Per-instance graphics of Breadboard Library parts (drawn over the shared body definition):
// resistor colour bands from the value, the value printed on the body (DIP top label, TO-92 /
// TO-220 marking), the slide switch knob and optional pin letters (MOSFET G / D / S). Pure string
// output, shared by the editor and export.

import type { ComponentInstance, SymbolDef } from '../../types';
import { localToWorld, orientPoint, orientTransform } from '../geometry/orientation';
import { BAND_COLORS, resistorBands } from '../../library/breadboard/resistorCode';
import { componentConfig } from '../instruments';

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
  const sl = ph.slider;
  if (sl) {
    // Slide switch knob: a dark block in the slot at the instance's position (default left).
    const x = sl.x[componentConfig(c, sym).switchPosition] ?? sl.x.left;
    s +=
      `<g transform="${orientTransform(c)}" stroke="none">` +
      `<rect x="${n(x - sl.w / 2)}" y="${n(sl.y - sl.h / 2)}" width="${n(sl.w)}" height="${n(sl.h)}" rx="0.8" fill="#1f1f22" stroke="#000000" stroke-width="0.4"/>` +
      [-1, 0, 1].map((i) => `<line x1="${n(x + i * 1.6)}" y1="${n(sl.y - sl.h / 2 + 1)}" x2="${n(x + i * 1.6)}" y2="${n(sl.y + sl.h / 2 - 1)}" stroke="#4a4a50" stroke-width="0.6"/>`).join('') +
      '</g>';
  }
  const L = ph.label;
  const text = c.value.trim();
  if (L && text) s += bodyText(c, L.x, L.y, text, L.size, L.color, L.maxWidth);
  if (ph.pinLabels && ph.pinLabelStyle && componentConfig(c, sym).showPinNames) {
    const st = ph.pinLabelStyle;
    for (const pl of ph.pinLabels) s += bodyText(c, pl.x, pl.y, pl.text, st.size, st.color, st.size * 2);
  }
  return s;
}

/**
 * Text printed on the body at local (x, y): it runs along the body's local x axis, flipped when
 * that would read right-to-left or top-to-bottom; never mirrored. Squeezed to maxWidth.
 */
function bodyText(c: ComponentInstance, x: number, y: number, text: string, fontSize: number, color: string, maxWidth: number): string {
  const p = localToWorld({ x, y }, c);
  const d = orientPoint({ x: 1, y: 0 }, { rotation: c.rotation, mirror: c.mirror });
  let angle = Math.round((Math.atan2(d.y, d.x) * 180) / Math.PI);
  if (angle === 180 || angle === -180) angle = 0;
  if (angle === 90) angle = -90;
  const k = c.scale && c.scale > 0 ? c.scale : 1;
  const size = fontSize * k;
  const maxW = maxWidth * k;
  const fit = text.length * EM * size > maxW ? ` textLength="${n(maxW)}" lengthAdjust="spacingAndGlyphs"` : '';
  const rot = angle ? ` transform="rotate(${angle} ${n(p.x)} ${n(p.y)})"` : '';
  return (
    `<text x="${n(p.x)}" y="${n(p.y)}" dy="0.35em" font-size="${n(size)}" font-family="Arial, Helvetica, sans-serif" ` +
    `font-weight="bold" text-anchor="middle" fill="${color}" stroke="none"${fit}${rot}>${esc(text)}</text>`
  );
}
