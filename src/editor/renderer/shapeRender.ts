import type { ImageAsset, Point, Shape, TextAlign } from '../../types';
import { arrowSize, isLine, lineEnds, shapeCenter } from '../geometry/shapes';
import { scopeSvgIds } from '../../library/svgIds';
import { cropOf } from '../images/images';
import { layoutTextBox } from '../text/textLayout';
import { GRAPHIC_BY_ID, drawTemplate } from '../graphics/templates';
import { tableBody } from '../table/table';

const fmt = (v: number) => String(Math.round(v * 100) / 100);
const HEX = /^#[0-9a-f]{6}$/i;
const color = (c: string | null | undefined) => (c && HEX.test(c) ? c.toLowerCase() : null);

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
}

export function dashArray(dash: Shape['dash'], sw: number): string | null {
  if (dash === 'dashed') return `${fmt(sw * 4)} ${fmt(sw * 3)}`;
  if (dash === 'dotted') return `0 ${fmt(sw * 2.5)}`;
  return null;
}

function strokeAttrs(s: Shape): string {
  const c = color(s.stroke);
  if (!c || s.strokeWidth <= 0) return ' stroke="none"';
  const d = dashArray(s.dash, s.strokeWidth);
  const cap = s.dash === 'dotted' || isLine(s) ? 'round' : 'butt';
  return (
    ` stroke="${c}" stroke-width="${fmt(s.strokeWidth)}" stroke-linecap="${cap}" stroke-linejoin="round"` +
    (d ? ` stroke-dasharray="${d}"` : '')
  );
}

function fillAttrs(s: Shape): string {
  const c = color(s.fill);
  if (!c || s.fillOpacity <= 0) return ' fill="none"';
  return ` fill="${c}"` + (s.fillOpacity < 1 ? ` fill-opacity="${fmt(Math.max(0, Math.min(1, s.fillOpacity)))}"` : '');
}

/** Filled triangle at `tip`, pointing away from `from`. */
function arrowHead(tip: Point, from: Point, size: number, fill: string): string {
  const len = Math.hypot(tip.x - from.x, tip.y - from.y) || 1;
  const ux = (tip.x - from.x) / len;
  const uy = (tip.y - from.y) / len;
  const bx = tip.x - ux * size;
  const by = tip.y - uy * size;
  const hw = size * 0.45;
  const pts = [tip, { x: bx - uy * hw, y: by + ux * hw }, { x: bx + uy * hw, y: by - ux * hw }];
  return `<polygon points="${pts.map((p) => `${fmt(p.x)},${fmt(p.y)}`).join(' ')}" fill="${fill}" stroke="none"/>`;
}

function renderLine(s: Shape, data: string): string {
  let [a, b] = lineEnds(s);
  const c = color(s.stroke);
  const size = arrowSize(s);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  let heads = '';
  if (c && len > 0.01) {
    // Shorten the stroke under each arrowhead so the line never pokes through the tip.
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    const cut = Math.min(size * 0.8, len / 2.2);
    if (s.arrowEnd) heads += arrowHead(b, a, size, c);
    if (s.arrowStart) heads += arrowHead(a, b, size, c);
    if (s.arrowEnd) b = { x: b.x - ux * cut, y: b.y - uy * cut };
    if (s.arrowStart) a = { x: a.x + ux * cut, y: a.y + uy * cut };
  }
  return (
    `<g${data}><line x1="${fmt(a.x)}" y1="${fmt(a.y)}" x2="${fmt(b.x)}" y2="${fmt(b.y)}"${strokeAttrs(s)} fill="none"/>` + heads + '</g>'
  );
}

/** The box a text box label is laid out in (outline width only when it has an outline). */
export const textBoxGeometry = (s: Shape) => ({ x: s.x, y: s.y, w: s.w, h: s.h, stroke: s.stroke ? s.strokeWidth : 0 });

const anchorFor = (a: TextAlign) => (a === 'center' ? 'middle' : a === 'right' ? 'end' : 'start');

/** Multi-line text block; `y` is the vertical centre of the block. */
export function textBlock(
  x: number,
  y: number,
  text: string,
  size: number,
  align: TextAlign,
  fill: string,
  font: string,
  bold?: boolean,
  italic?: boolean,
): string {
  const lines = text.split('\n');
  const lh = size * 1.2;
  const y0 = y - ((lines.length - 1) * lh) / 2;
  const style = (bold ? ' font-weight="bold"' : '') + (italic ? ' font-style="italic"' : '');
  const tspans = lines.map((l, i) => `<tspan x="${fmt(x)}" y="${fmt(y0 + i * lh)}" dy="0.35em">${esc(l) || ' '}</tspan>`).join('');
  return (
    `<text font-size="${fmt(size)}" font-family="${esc(font)}" text-anchor="${anchorFor(align)}" fill="${fill}" stroke="none"` +
    ` xml:space="preserve"${style}>${tspans}</text>`
  );
}

const num = (v: number) => String(Math.round(v * 10000) / 10000);

/**
 * Stored equation geometry fitted to the shape's box, in the equation's own colour (the
 * geometry draws in currentColor). Ids are scoped per shape so equations never share ids.
 */
function equationBody(s: Shape): string {
  const eq = s.equation;
  if (!eq || !(eq.vb.w > 0) || !(eq.vb.h > 0)) return '';
  const kx = s.w / eq.vb.w;
  const ky = s.h / eq.vb.h;
  const t = `translate(${num(s.x)} ${num(s.y)}) scale(${num(kx)} ${num(ky)}) translate(${num(-eq.vb.x)} ${num(-eq.vb.y)})`;
  return `<g transform="${t}" color="${color(eq.color) ?? '#1f2937'}" fill="currentColor" stroke="none">${scopeSvgIds(eq.svg, `eq-${s.id}-`)}</g>`;
}

/** The URL a PNG asset is drawn from. Default (exports): an inline data URL. */
export type ImageHref = (key: string, asset: ImageAsset) => string;

/**
 * An inserted image: the visible (cropped) part of its asset scaled to the box, as a nested
 * <svg> whose viewBox is the crop (it clips by itself: no clip-path ids). PNG data stays a PNG
 * (transparency kept); SVG markup stays vector, its ids scoped per shape. A missing asset is
 * drawn as a dashed placeholder.
 */
function imageBody(s: Shape, images: Record<string, ImageAsset> | undefined, href?: ImageHref): string {
  const a = s.image ? images?.[s.image.asset] : undefined;
  const box = `x="${fmt(s.x)}" y="${fmt(s.y)}" width="${fmt(s.w)}" height="${fmt(s.h)}"`;
  if (!a) return `<rect ${box} fill="#f1f5f9" stroke="#94a3b8" stroke-width="1" stroke-dasharray="4 3"/>`;
  const c = cropOf(s, a);
  let content: string;
  if (a.type === 'png') {
    content = `<image x="0" y="0" width="${num(a.w)}" height="${num(a.h)}" preserveAspectRatio="none" href="${href ? href(s.image!.asset, a) : `data:image/png;base64,${a.data}`}"/>`;
  } else {
    const vb = a.vb ?? { x: 0, y: 0, w: a.w, h: a.h };
    const t = `scale(${num(a.w / vb.w)} ${num(a.h / vb.h)}) translate(${num(-vb.x)} ${num(-vb.y)})`;
    content = `<g transform="${t}" fill="#000" stroke="none">${scopeSvgIds(a.data, `img-${s.id}-`)}</g>`;
  }
  const op = s.image?.opacity;
  const opacity = op !== undefined && op < 1 ? ` opacity="${num(Math.max(0, op))}"` : '';
  return `<svg ${box} viewBox="${num(c.x)} ${num(c.y)} ${num(c.w)} ${num(c.h)}" preserveAspectRatio="none" overflow="hidden"${opacity}>${content}</svg>`;
}

/**
 * A library graphic (v0.9.4): its template drawn in the box with the shape's colours; step
 * markers add their number, callouts their text (same layout as text boxes). Unknown templates
 * (e.g. from a newer version) draw as a dashed placeholder.
 */
function graphicBody(s: Shape, font: string): string {
  const g = s.graphic;
  const t = g ? GRAPHIC_BY_ID[g.template] : undefined;
  if (!g || !t) return `<rect x="${fmt(s.x)}" y="${fmt(s.y)}" width="${fmt(s.w)}" height="${fmt(s.h)}" fill="none" stroke="#94a3b8" stroke-width="1" stroke-dasharray="4 3"/>`;
  const ink = color(s.fill) ?? color(s.stroke) ?? '#1f2937';
  let body = drawTemplate(t, {
    w: s.w,
    h: s.h,
    F: fillAttrs(s),
    S: strokeAttrs(s),
    ink,
    sw: s.strokeWidth,
    dash: s.dash === 'solid' ? null : s.dash,
    shaft: g.shaft ?? t.arrow?.shaft ?? 10,
    head: g.head ?? t.arrow?.head ?? 20,
  });
  if (t.marker && g.text) {
    // Centre of the marker (the pin's round head for map pins); size fits the text.
    const cy = t.id === 'step-pin' ? s.w / 2 : s.h / 2;
    const room = t.id === 'step-pin' ? s.w : Math.min(s.w, s.h);
    const size = Math.min(room * 0.55, (room * 0.86) / Math.max(1, g.text.length * 0.62));
    body += textBlock(s.w / 2, cy, g.text, size, 'center', color(g.textColor) ?? '#ffffff', font, true);
  }
  if (t.textArea && s.label?.text) {
    const [ax, ay, aw, ah] = t.textArea;
    const L = s.label;
    const r = layoutTextBox(L, { x: ax * s.w, y: ay * s.h, w: aw * s.w, h: ah * s.h, stroke: 0 }, font);
    body += textBlock(r.x, r.cy, r.lines.join('\n'), r.size, L.align, color(L.color) ?? '#1f2937', r.font, L.bold, L.italic);
  }
  const op = g.opacity !== undefined && g.opacity < 1 ? ` opacity="${num(Math.max(0, g.opacity))}"` : '';
  return `<g transform="translate(${num(s.x)} ${num(s.y)})"${op}>${body}</g>`;
}

/** One annotation shape as SVG markup. `data` adds a data-id (editor only). */
export function renderShape(
  s: Shape,
  font: string,
  editor: boolean,
  images?: Record<string, ImageAsset>,
  imageHref?: ImageHref,
): string {
  const data = editor ? ` data-id="${s.id}"` : '';
  if (isLine(s)) return renderLine(s, data);
  const c = shapeCenter(s);
  const rot = s.rotation ? ` transform="rotate(${fmt(s.rotation)} ${fmt(c.x)} ${fmt(c.y)})"` : '';
  if (s.type === 'equation') return `<g${data}${rot}>${equationBody(s)}</g>`;
  if (s.type === 'image') return `<g${data}${rot}>${imageBody(s, images, imageHref)}</g>`;
  if (s.type === 'graphic') return `<g${data}${rot}>${graphicBody(s, font)}</g>`;
  if (s.type === 'table') return `<g${data}${rot}>${tableBody(s, font)}</g>`;
  let body: string;
  if (s.type === 'ellipse') {
    body = `<ellipse cx="${fmt(c.x)}" cy="${fmt(c.y)}" rx="${fmt(s.w / 2)}" ry="${fmt(s.h / 2)}"${fillAttrs(s)}${strokeAttrs(s)}/>`;
  } else {
    const r = Math.max(0, Math.min(s.radius ?? 0, s.w / 2, s.h / 2));
    const rr = r ? ` rx="${fmt(r)}" ry="${fmt(r)}"` : '';
    body = `<rect x="${fmt(s.x)}" y="${fmt(s.y)}" width="${fmt(s.w)}" height="${fmt(s.h)}"${rr}${fillAttrs(s)}${strokeAttrs(s)}/>`;
  }
  if (s.type === 'textbox' && s.label && s.label.text) {
    // Shared layout (editor/text/textLayout.ts): the same lines and size in the editor and every
    // export. Manual boxes with default settings draw exactly as before v0.9.4.
    const L = s.label;
    const t = layoutTextBox(L, textBoxGeometry(s), font);
    body += textBlock(t.x, t.cy, t.lines.join('\n'), t.size, L.align, color(L.color) ?? '#1f2937', t.font, L.bold, L.italic);
  }
  return `<g${data}${rot}>${body}</g>`;
}
