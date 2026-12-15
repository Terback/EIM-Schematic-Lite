// v0.9.6 table shapes: layout (shared by the renderer, the overlay column handles and the
// editor), drawing and edits. Pure and DOM-free; text is measured with the shared measurer, so
// the canvas and every export truncate cells the same way.

import type { Shape, ShapeTable, TableStyle } from '../../types';
import { FONT_FAMILIES, measureText } from '../text/textLayout';
import { cellPad } from './bom';

/** Smallest column width (world units) left by a column-width drag. */
export const MIN_COL = 12;

const fmt = (v: number) => String(Math.round(v * 100) / 100);
const HEX = /^#[0-9a-f]{6}$/i;
const color = (c: string | null | undefined) => (c && HEX.test(c) ? c.toLowerCase() : null);

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
}

/** Column edges (box-local x, 0 … w; n + 1 values) and the common row height. */
export function tableLayout(s: Shape): { xs: number[]; rh: number } {
  const t = s.table!;
  const total = t.columns.reduce((a, c) => a + Math.max(0, c.width), 0) || 1;
  const xs = [0];
  for (const c of t.columns) xs.push(xs[xs.length - 1] + (Math.max(0, c.width) / total) * s.w);
  xs[xs.length - 1] = s.w;
  return { xs, rh: s.h / (t.rows.length + 1) };
}

export const tableFont = (st: TableStyle, themeFont: string) => (st.font ? FONT_FAMILIES[st.font] : themeFont);

/** `text` cut with an ellipsis to fit `max` (the full text stays in the data). */
export function fitCell(text: string, max: number, size: number, font: string, bold = false): string {
  if (!text || measureText(text, size, font, bold, false) <= max) return text;
  const chars = [...text];
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measureText(chars.slice(0, mid).join('') + '…', size, font, bold, false) <= max) lo = mid;
    else hi = mid - 1;
  }
  return lo ? chars.slice(0, lo).join('') + '…' : '';
}

function cellText(x: number, y: number, text: string, size: number, anchor: string, fill: string, font: string, bold: boolean): string {
  if (!text) return '';
  return (
    `<text x="${fmt(x)}" y="${fmt(y)}" dy="0.35em" font-size="${fmt(size)}" font-family="${esc(font)}" text-anchor="${anchor}" fill="${fill}" stroke="none"` +
    ` xml:space="preserve"${bold ? ' font-weight="bold"' : ''}>${esc(text)}</text>`
  );
}

/**
 * The table as SVG (box-local, translated to the shape position): background (shape fill),
 * header and alternating row fills, cell text, then the grid in the shape's outline colour /
 * width. Section rows span the whole width in bold.
 */
export function tableBody(s: Shape, themeFont: string): string {
  const t = s.table;
  if (!t || !t.columns.length) return '';
  const st = t.style;
  const font = tableFont(st, themeFont);
  const { xs, rh } = tableLayout(s);
  const size = Math.max(1, Math.min(st.fontSize, rh * 0.8));
  const pad = cellPad(size);
  const text = color(st.color) ?? '#1f2937';
  const head = color(st.headerColor) ?? text;
  const parts: string[] = [];
  const bg = color(s.fill);
  if (bg && s.fillOpacity > 0) {
    const op = s.fillOpacity < 1 ? ` fill-opacity="${fmt(s.fillOpacity)}"` : '';
    parts.push(`<rect width="${fmt(s.w)}" height="${fmt(s.h)}" fill="${bg}"${op} stroke="none"/>`);
  }
  const hb = color(st.headerBg);
  if (hb) parts.push(`<rect width="${fmt(s.w)}" height="${fmt(rh)}" fill="${hb}" stroke="none"/>`);
  const stripe = color(st.stripe);
  t.rows.forEach((r, i) => {
    const y = rh * (i + 1);
    if (r.section && hb) parts.push(`<rect y="${fmt(y)}" width="${fmt(s.w)}" height="${fmt(rh)}" fill="${hb}" fill-opacity="0.6" stroke="none"/>`);
    else if (!r.section && stripe && i % 2 === 1) parts.push(`<rect y="${fmt(y)}" width="${fmt(s.w)}" height="${fmt(rh)}" fill="${stripe}" stroke="none"/>`);
  });
  const cell = (row: string[], y: number, fill: string, bold: boolean) =>
    t.columns.forEach((c, j) => {
      const w = xs[j + 1] - xs[j];
      const a = c.align ?? 'left';
      const x = a === 'center' ? (xs[j] + xs[j + 1]) / 2 : a === 'right' ? xs[j + 1] - pad : xs[j] + pad;
      const anchor = a === 'center' ? 'middle' : a === 'right' ? 'end' : 'start';
      parts.push(cellText(x, y, fitCell(row[j] ?? '', w - 2 * pad, size, font, bold), size, anchor, fill, font, bold));
    });
  cell(
    t.columns.map((c) => c.title),
    rh / 2,
    head,
    true,
  );
  t.rows.forEach((r, i) => {
    const y = rh * (i + 1.5);
    if (r.section) parts.push(cellText(pad, y, fitCell(r.cells[0] ?? '', s.w - 2 * pad, size, font, true), size, 'start', head, font, true));
    else cell(r.cells, y, text, false);
  });
  const line = color(s.stroke);
  if (line && s.strokeWidth > 0) {
    let d = '';
    for (let i = 1; i <= t.rows.length; i++) d += `M0,${fmt(rh * i)}H${fmt(s.w)}`;
    // Column lines stop at section rows.
    for (let j = 1; j < xs.length - 1; j++) {
      let y0 = 0;
      for (let i = 0; i <= t.rows.length; i++) {
        const sec = i > 0 && t.rows[i - 1].section;
        if (sec) {
          if (rh * i > y0) d += `M${fmt(xs[j])},${fmt(y0)}V${fmt(rh * i)}`;
          y0 = rh * (i + 1);
        }
      }
      if (s.h > y0) d += `M${fmt(xs[j])},${fmt(y0)}V${fmt(s.h)}`;
    }
    const sw = fmt(s.strokeWidth);
    parts.push(`<path d="${d}" fill="none" stroke="${line}" stroke-width="${sw}"/>`);
    parts.push(`<rect width="${fmt(s.w)}" height="${fmt(s.h)}" fill="none" stroke="${line}" stroke-width="${sw}"/>`);
  }
  return `<g transform="translate(${fmt(s.x)} ${fmt(s.y)})">${parts.join('')}</g>`;
}

/** Column `col`'s right edge moved to box-local x (the next column gives or takes the width). */
export function setColumnEdge(s: Shape, col: number, x: number): Shape {
  const t = s.table;
  if (!t || col < 0 || col >= t.columns.length - 1) return s;
  const { xs } = tableLayout(s);
  const nx = Math.min(xs[col + 2] - MIN_COL, Math.max(xs[col] + MIN_COL, x));
  const widths = xs.slice(1).map((v, i) => v - xs[i]);
  widths[col] = nx - xs[col];
  widths[col + 1] = xs[col + 2] - nx;
  return { ...s, table: { ...t, columns: t.columns.map((c, i) => ({ ...c, width: Math.round(widths[i] * 100) / 100 })) } };
}

/** Is this shape a table? */
export const isTable = (s: Shape): s is Shape & { table: ShapeTable } => s.type === 'table' && !!s.table;
