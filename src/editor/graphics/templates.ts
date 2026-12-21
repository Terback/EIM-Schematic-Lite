// v0.9.4 Graphics & Icons Library: original, parameterised SVG templates (third-party geometry
// only in some V2.1.1 icons of eduIcons.ts, credited there). A graphic is an annotation box shape (`type: 'graphic'`) whose markup is generated
// from its template id and its own data (colours, size, number / text, arrow shaft and head),
// so every placed graphic stays editable and vector in every export. Pure and DOM-free.

import { arcSegs, cubicPath, fitArrow, lineSeg, quadSeg, type Cubic, type SpineBox } from './arrowPath';
import { EDU_ICONS } from './eduIcons';
import { EIM_MARK_PATH, EIM_MARK_VIEW, EIM_WORDMARK_PNG, EIM_WORDMARK_SIZE } from './eimLogos';

export type GraphicCategory = 'Step Markers' | 'Arrows' | 'Highlights' | 'Callouts' | 'Instruction Icons'
  | 'Science & Technology'
  | 'Hand Gestures'
  | 'Operation & Motion'
  | 'Assembly & Tools'
  | 'Physical Stimuli'
  | 'Human & Biomedical'
  | 'EIM Logos';

export const GRAPHIC_CATEGORIES: GraphicCategory[] = [
  'Step Markers',
  'Arrows',
  'Highlights',
  'Callouts',
  'Instruction Icons',
  'Science & Technology',
  // V2.1.1 Educational Illustration Library (eduIcons.ts)
  'Hand Gestures',
  'Operation & Motion',
  'Assembly & Tools',
  'Physical Stimuli',
  'Human & Biomedical',
  'EIM Logos',
];

/** What a template draws with: resolved colours and parameters in box units (0…w, 0…h). */
export interface GraphicCtx {
  w: number;
  h: number;
  /** Fill attributes (fill + fill-opacity, or fill="none"). */
  F: string;
  /** Stroke attributes (stroke, width, dash, joins), or stroke="none". */
  S: string;
  /** Main colour (fill, else stroke, else dark) for stroke-drawn arrows. */
  ink: string;
  sw: number;
  /** Raw dash setting of the shape (frames honour it). */
  dash: string | null;
  shaft: number;
  head: number;
}

export interface GraphicTemplate {
  id: string;
  name: string;
  category: GraphicCategory;
  /** Extra search words. */
  tags?: string;
  w: number;
  h: number;
  lockAspect?: boolean;
  fill: string | null;
  fillOpacity?: number;
  stroke: string | null;
  strokeWidth?: number;
  dash?: 'solid' | 'dashed' | 'dotted';
  /** Step markers: a number (or letter) drawn in the middle; auto-incremented on placement. */
  marker?: 'number' | 'letter';
  textColor?: string;
  /** Arrows: shaft thickness and head size (world units), editable. */
  arrow?: { shaft: number; head: number };
  /** Callouts: the text box (fraction of the box: x, y, w, h) laid out like a text box. */
  textArea?: [number, number, number, number];
  /**
   * v0.9.5: the outline is drawn on the box edge, so the artwork is drawn in a box inset by half
   * the outline width: the visible artwork, stroke included, stays exactly inside the box.
   */
  edge?: boolean;
  draw: (c: GraphicCtx) => string;
}

const f = (v: number) => String(Math.round(v * 100) / 100);
const pts = (p: [number, number][]) => p.map(([x, y]) => `${f(x)},${f(y)}`).join(' ');
const poly = (p: [number, number][], a: string) => `<polygon points="${pts(p)}"${a}/>`;

/**
 * A stroke-drawn arrow (v0.9.5): `spine` lays the centreline out in a box and ends at the head's
 * tip; `fitArrow` sizes it so shaft + head fill the shape box exactly and the head sits on the
 * path end, pointing along it, at any size (see arrowPath.ts).
 */
function strokeArrow(c: GraphicCtx, spine: (b: SpineBox) => Cubic[], extra = '', straight = false): string {
  // A straight arrow's head spans the box height (its box is exactly the line and its head).
  // A curved arrow's head is scaled down (proportions kept) when it is wider than the box.
  const room = Math.min(c.w, c.h);
  const full = Math.max(c.head * 1.1, c.shaft * 2.4);
  const k = straight ? 1 : Math.min(1, room / full);
  const wid = straight ? c.h : full * k;
  const sh = Math.min(c.shaft * k, c.h);
  const g = fitArrow(c.w, c.h, spine, sh, c.head * k, wid, straight ? 'x' : 'xy');
  return (
    `<path d="${cubicPath(g.shaft)}" fill="none" stroke="${c.ink}" stroke-width="${f(sh)}" stroke-linecap="round" stroke-linejoin="round"${extra}/>` +
    poly(g.head, ` fill="${c.ink}" stroke="none"`)
  );
}

/** Clockwise circular arrow from the top, ending (tip) at 240° (screen angles, y down). */
const rotateSpine = (b: SpineBox): Cubic[] => arcSegs((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2, -90, 240);

/** A spine mirrored left ↔ right inside its box. */
const mirrorSpine = (sp: (b: SpineBox) => Cubic[]) => (b: SpineBox): Cubic[] =>
  sp(b).map((c) => c.map(([x, y]) => [b.x0 + b.x1 - x, y]) as Cubic);

/**
 * A 24-unit icon centred in the box, drawn in the stroke colour; `$F` marks filled bodies.
 * Icon artwork stays within 0.9…23.1 of the grid, so a thick outline shrinks the icon (v0.9.5)
 * rather than letting it paint outside the box.
 */
function icon(body: string) {
  return (c: GraphicCtx) => {
    const m = Math.min(c.w, c.h);
    const k = Math.max(0.05, Math.min(m / 24, (m - c.sw) / 22.2));
    const ox = (c.w - 24 * k) / 2;
    const oy = (c.h - 24 * k) / 2;
    const stroke = /stroke="([^"]+)"/.exec(c.S)?.[1] ?? '#1f2937';
    return (
      `<g transform="translate(${f(ox)} ${f(oy)}) scale(${f(k)})" fill="none" stroke="${stroke}" stroke-width="${f(c.sw / k)}" stroke-linecap="round" stroke-linejoin="round">` +
      body.replace(/\$F/g, c.F.trim()) +
      '</g>'
    );
  };
}

function gearPath(): string {
  const out: string[] = [];
  const n = 8;
  for (let i = 0; i < n * 4; i++) {
    const a = (i / (n * 4)) * Math.PI * 2 - Math.PI / 2;
    const r = i % 4 === 0 || i % 4 === 1 ? 10 : 7.6;
    out.push(`${f(12 + r * Math.cos(a))},${f(12 + r * Math.sin(a))}`);
  }
  return `M${out.join('L')}z`;
}

const BLUE = '#2563eb';
const INK = '#1f2937';

// ───────────────────────── Step markers ─────────────────────────
const marker = (id: string, name: string, o: Partial<GraphicTemplate>, draw: GraphicTemplate['draw']): GraphicTemplate => ({
  id,
  name,
  category: 'Step Markers',
  tags: 'number step sequence badge',
  w: 32,
  h: 32,
  lockAspect: true,
  fill: BLUE,
  stroke: null,
  strokeWidth: 2,
  marker: 'number',
  textColor: '#ffffff',
  draw,
  ...o,
});

const STEP: GraphicTemplate[] = [
  marker('step-circle', 'Numbered circle', { edge: true }, (c) => `<ellipse cx="${f(c.w / 2)}" cy="${f(c.h / 2)}" rx="${f(c.w / 2)}" ry="${f(c.h / 2)}"${c.F}${c.S}/>`),
  marker('step-circle-outline', 'Outlined circle', { fill: '#ffffff', stroke: BLUE, strokeWidth: 2.5, textColor: BLUE }, (c) =>
    `<ellipse cx="${f(c.w / 2)}" cy="${f(c.h / 2)}" rx="${f(c.w / 2 - c.sw / 2)}" ry="${f(c.h / 2 - c.sw / 2)}"${c.F}${c.S}/>`),
  marker('step-rounded', 'Rounded square', { fill: '#16a34a', edge: true }, (c) => `<rect width="${f(c.w)}" height="${f(c.h)}" rx="${f(Math.min(c.w, c.h) * 0.25)}"${c.F}${c.S}/>`),
  marker('step-square-outline', 'Outlined square', { fill: '#ffffff', stroke: INK, strokeWidth: 2, textColor: INK }, (c) =>
    `<rect x="${f(c.sw / 2)}" y="${f(c.sw / 2)}" width="${f(c.w - c.sw)}" height="${f(c.h - c.sw)}" rx="3"${c.F}${c.S}/>`),
  marker('step-letter', 'Letter marker', { edge: true, marker: 'letter', fill: '#9333ea', tags: 'letter alphabet a b c' }, (c) =>
    `<ellipse cx="${f(c.w / 2)}" cy="${f(c.h / 2)}" rx="${f(c.w / 2)}" ry="${f(c.h / 2)}"${c.F}${c.S}/>`),
  marker('step-diamond', 'Diamond', { edge: true, fill: '#ea580c', w: 36, h: 36 }, (c) => poly([[c.w / 2, 0], [c.w, c.h / 2], [c.w / 2, c.h], [0, c.h / 2]], c.F + c.S)),
  marker('step-pin', 'Map pin', { edge: true, fill: '#dc2626', w: 28, h: 36, tags: 'location pin place' }, (c) => {
    const r = c.w / 2;
    return `<path d="M${f(r)},${f(c.h)}C${f(r * 0.7)},${f(c.h * 0.78)} 0,${f(r * 1.45)} 0,${f(r)}A${f(r)},${f(r)} 0 1 1 ${f(c.w)},${f(r)}C${f(c.w)},${f(r * 1.45)} ${f(r * 1.3)},${f(c.h * 0.78)} ${f(r)},${f(c.h)}z"${c.F}${c.S}/>`;
  }),
  marker('step-badge', 'Ringed badge', { fill: '#0f766e', stroke: '#ffffff', strokeWidth: 2 }, (c) =>
    `<ellipse cx="${f(c.w / 2)}" cy="${f(c.h / 2)}" rx="${f(c.w / 2)}" ry="${f(c.h / 2)}"${c.F} stroke="none"/>` +
    `<ellipse cx="${f(c.w / 2)}" cy="${f(c.h / 2)}" rx="${f(c.w / 2 - Math.max(3.5, c.sw / 2))}" ry="${f(c.h / 2 - Math.max(3.5, c.sw / 2))}" fill="none"${c.S}/>`),
];

// ───────────────────────── Arrows ─────────────────────────
const arrowT = (id: string, name: string, o: Partial<GraphicTemplate>, draw: GraphicTemplate['draw']): GraphicTemplate => ({
  id,
  name,
  category: 'Arrows',
  tags: 'arrow direction point',
  w: 90,
  h: 36,
  fill: '#e53935',
  stroke: null,
  strokeWidth: 1.5,
  arrow: { shaft: 14, head: 26 },
  draw,
  ...o,
});

const block = (c: GraphicCtx, both: boolean, notch: boolean): string => {
  const { w, h } = c;
  const cy = h / 2;
  const t = Math.min(c.shaft, h) / 2;
  const hl = Math.min(c.head, both ? w / 2 : w);
  const p: [number, number][] = [];
  if (both) p.push([0, cy], [hl, 0], [hl, cy - t]);
  else p.push([0, cy - t]);
  p.push([w - hl, cy - t], [w - hl, 0], [w, cy], [w - hl, h], [w - hl, cy + t]);
  if (both) p.push([hl, cy + t], [hl, h]);
  else {
    p.push([0, cy + t]);
    if (notch) p.push([Math.min(hl * 0.5, w - hl), cy]);
  }
  return poly(p, c.F + c.S);
};

const ARROWS: GraphicTemplate[] = [
  arrowT('arrow-block', 'Thick arrow', { edge: true }, (c) => block(c, false, false)),
  arrowT('arrow-block-double', 'Double thick arrow', { w: 110, edge: true }, (c) => block(c, true, false)),
  arrowT('arrow-notched', 'Notched arrow', { fill: '#2563eb', edge: true }, (c) => block(c, false, true)),
  arrowT('arrow-chevron', 'Chevron', { edge: true, w: 40, h: 48, fill: '#16a34a', arrow: { shaft: 14, head: 18 } }, (c) =>
    poly([[0, 0], [c.shaft, 0], [c.w, c.h / 2], [c.shaft, c.h], [0, c.h], [c.w - c.shaft, c.h / 2]], c.F + c.S)),
  arrowT('arrow-chevron-double', 'Double chevron', { edge: true, w: 60, h: 40, fill: '#ea580c', arrow: { shaft: 10, head: 18 } }, (c) => {
    const s = c.w / 2;
    const one = (x: number) => poly([[x, 0], [x + c.shaft, 0], [x + s, c.h / 2], [x + c.shaft, c.h], [x, c.h], [x + s - c.shaft, c.h / 2]], c.F + c.S);
    return one(0) + one(s);
  }),
  // v0.9.5: stroke arrows are laid out as a spine that ends at the head's tip and fitted to the
  // box (strokeArrow / fitArrow), so the head stays on the path end and nothing paints outside.
  arrowT('arrow-line', 'Line arrow', { h: 14, fill: INK, arrow: { shaft: 3, head: 12 } }, (c) =>
    strokeArrow(c, (b) => [lineSeg([b.x0, c.h / 2], [b.x1, c.h / 2])], '', true)),
  arrowT('arrow-dashed', 'Dashed arrow', { h: 14, fill: INK, arrow: { shaft: 3, head: 12 } }, (c) =>
    strokeArrow(c, (b) => [lineSeg([b.x0, c.h / 2], [b.x1, c.h / 2])], ` stroke-dasharray="${f(c.shaft * 2.5)} ${f(c.shaft * 2)}"`, true)),
  arrowT('arrow-curved', 'Curved arrow', { w: 90, h: 50, fill: '#e53935', arrow: { shaft: 5, head: 16 } }, (c) =>
    // An arch from bottom left to bottom right; the control point puts its top on the box top.
    strokeArrow(c, (b) => [quadSeg([b.x0, b.y1], [b.x0 + (b.x1 - b.x0) * 0.45, 2 * b.y0 - b.y1], [b.x1, b.y1])])),
  arrowT('arrow-s-curve', 'S-curve arrow', { w: 100, h: 50, fill: '#7c3aed', arrow: { shaft: 5, head: 16 } }, (c) =>
    strokeArrow(c, (b) => {
      const W = b.x1 - b.x0;
      return [[[b.x0, b.y1], [b.x0 + W * 0.5, b.y1], [b.x0 + W * 0.45, b.y0], [b.x1, b.y0]]];
    })),
  arrowT('arrow-elbow', 'Elbow arrow', { w: 70, h: 60, fill: '#0891b2', arrow: { shaft: 6, head: 16 } }, (c) =>
    strokeArrow(c, (b) => [lineSeg([b.x0, b.y0], [b.x1, b.y0]), lineSeg([b.x1, b.y0], [b.x1, b.y1])])),
  arrowT('arrow-u-turn', 'U-turn arrow', { w: 60, h: 60, fill: '#db2777', arrow: { shaft: 6, head: 16 } }, (c) =>
    strokeArrow(c, (b) => {
      // Up the left side, over a half-ellipse (never taller than the box allows), down the right.
      const rx = (b.x1 - b.x0) / 2;
      const ry = Math.min(rx, (b.y1 - b.y0) * 0.75);
      const yc = b.y0 + ry;
      return [lineSeg([b.x0, b.y1], [b.x0, yc]), ...arcSegs(b.x0 + rx, yc, rx, ry, 180, 360), lineSeg([b.x1, yc], [b.x1, b.y1])];
    })),
  arrowT('arrow-rotate-cw', 'Rotate clockwise', { w: 50, h: 50, lockAspect: true, fill: '#16a34a', arrow: { shaft: 5, head: 14 }, tags: 'turn rotate clockwise cw' }, (c) =>
    strokeArrow(c, rotateSpine)),
  arrowT('arrow-rotate-ccw', 'Rotate counter-clockwise', { w: 50, h: 50, lockAspect: true, fill: '#16a34a', arrow: { shaft: 5, head: 14 }, tags: 'turn rotate anticlockwise ccw' }, (c) =>
    strokeArrow(c, mirrorSpine(rotateSpine))),
  arrowT('arrow-triangle', 'Pointer triangle', { edge: true, w: 30, h: 34, fill: INK, tags: 'play pointer triangle' }, (c) => poly([[0, 0], [c.w, c.h / 2], [0, c.h]], c.F + c.S)),
];

// ───────────────────────── Highlights ─────────────────────────
const hl = (id: string, name: string, o: Partial<GraphicTemplate>, draw: GraphicTemplate['draw']): GraphicTemplate => ({
  id,
  name,
  category: 'Highlights',
  tags: 'highlight emphasis focus frame',
  w: 120,
  h: 60,
  fill: '#facc15',
  fillOpacity: 0.35,
  stroke: null,
  strokeWidth: 2.5,
  draw,
  ...o,
});
const frame = { fill: null, stroke: '#e53935', dash: 'dashed' as const };

const HIGHLIGHTS: GraphicTemplate[] = [
  hl('hl-rect', 'Highlight', { edge: true }, (c) => `<rect width="${f(c.w)}" height="${f(c.h)}"${c.F}${c.S}/>`),
  hl('hl-round', 'Rounded highlight', { edge: true }, (c) => `<rect width="${f(c.w)}" height="${f(c.h)}" rx="${f(Math.min(c.w, c.h) * 0.25)}"${c.F}${c.S}/>`),
  hl('hl-ellipse', 'Oval highlight', { edge: true, fill: '#22c55e', fillOpacity: 0.3 }, (c) => `<ellipse cx="${f(c.w / 2)}" cy="${f(c.h / 2)}" rx="${f(c.w / 2)}" ry="${f(c.h / 2)}"${c.F}${c.S}/>`),
  hl('frame-dashed', 'Dashed frame', frame, (c) => `<rect x="${f(c.sw / 2)}" y="${f(c.sw / 2)}" width="${f(c.w - c.sw)}" height="${f(c.h - c.sw)}"${c.F}${c.S}/>`),
  hl('frame-dashed-round', 'Rounded dashed frame', { ...frame, stroke: '#2563eb' }, (c) =>
    `<rect x="${f(c.sw / 2)}" y="${f(c.sw / 2)}" width="${f(c.w - c.sw)}" height="${f(c.h - c.sw)}" rx="10"${c.F}${c.S}/>`),
  hl('frame-dashed-circle', 'Dashed circle', { ...frame, w: 70, h: 70 }, (c) =>
    `<ellipse cx="${f(c.w / 2)}" cy="${f(c.h / 2)}" rx="${f(c.w / 2 - c.sw / 2)}" ry="${f(c.h / 2 - c.sw / 2)}"${c.F}${c.S}/>`),
  hl('hl-marker', 'Marker stroke', { edge: true, h: 26, fillOpacity: 0.5 }, (c) =>
    `<path d="M${f(c.w * 0.03)},${f(c.h * 0.18)}L${f(c.w)},0L${f(c.w * 0.97)},${f(c.h * 0.85)}L0,${f(c.h)}z"${c.F}${c.S}/>`),
  hl('hl-ring', 'Focus ring', { fill: null, stroke: '#e53935', strokeWidth: 5, w: 70, h: 70 }, (c) =>
    `<ellipse cx="${f(c.w / 2)}" cy="${f(c.h / 2)}" rx="${f(c.w / 2 - c.sw / 2)}" ry="${f(c.h / 2 - c.sw / 2)}"${c.F}${c.S}/>`),
  hl('frame-brackets', 'Corner brackets', { fill: null, stroke: '#2563eb', strokeWidth: 3, w: 100, h: 70 }, (c) => {
    const k = Math.min(c.w, c.h) * 0.25;
    const i = c.sw / 2;
    const r = c.w - i;
    const b = c.h - i;
    return `<path d="M${f(i)},${f(i + k)}V${f(i)}H${f(i + k)}M${f(r - k)},${f(i)}H${f(r)}V${f(i + k)}M${f(r)},${f(b - k)}V${f(b)}H${f(r - k)}M${f(i + k)},${f(b)}H${f(i)}V${f(b - k)}" fill="none"${c.S}/>`;
  }),
  hl('hl-underline-wave', 'Wavy underline', { fill: null, stroke: '#e53935', strokeWidth: 2.5, h: 10 }, (c) => {
    // v0.9.5: the wave (stroke included) spans the box exactly: ends inset by half the stroke,
    // control points chosen so the crests touch the top and bottom edges at any height.
    const i = c.sw / 2;
    const n = Math.max(2, Math.round((c.w - c.sw) / 14));
    const s = Math.max(0, c.w - c.sw) / n;
    const yc = c.sw - c.h / 2;
    let d = `M${f(i)},${f(c.h / 2)}`;
    for (let k = 0; k < n; k++) d += `Q${f(i + k * s + s / 4)},${f(yc)} ${f(i + k * s + s / 2)},${f(c.h / 2)}T${f(i + (k + 1) * s)},${f(c.h / 2)}`;
    return `<path d="${d}" fill="none"${c.S}/>`;
  }),
];

// ───────────────────────── Callouts ─────────────────────────
const co = (id: string, name: string, o: Partial<GraphicTemplate>, draw: GraphicTemplate['draw']): GraphicTemplate => ({
  id,
  name,
  category: 'Callouts',
  tags: 'callout bubble note text speech',
  w: 150,
  h: 80,
  fill: '#ffffff',
  fillOpacity: 1,
  stroke: INK,
  strokeWidth: 1.5,
  textArea: [0, 0, 1, 0.78],
  edge: true,
  draw,
  ...o,
});

const CALLOUTS: GraphicTemplate[] = [
  co('callout-round', 'Speech bubble', {}, (c) => {
    const b = c.h * 0.78;
    const r = Math.min(10, b / 2);
    return `<path d="M${f(r)},0H${f(c.w - r)}Q${f(c.w)},0 ${f(c.w)},${f(r)}V${f(b - r)}Q${f(c.w)},${f(b)} ${f(c.w - r)},${f(b)}H${f(c.w * 0.32)}L${f(c.w * 0.14)},${f(c.h)}L${f(c.w * 0.18)},${f(b)}H${f(r)}Q0,${f(b)} 0,${f(b - r)}V${f(r)}Q0,0 ${f(r)},0z"${c.F}${c.S}/>`;
  }),
  co('callout-oval', 'Oval bubble', { textArea: [0.12, 0.08, 0.76, 0.66] }, (c) => {
    // v0.9.5: the tail joins points that lie exactly on the oval (centre w/2, b/2), so the arc
    // is the oval itself and never bulges past the box.
    const b = c.h * 0.8;
    const p = (deg: number) => {
      const a = (deg * Math.PI) / 180;
      return `${f(c.w / 2 + (c.w / 2) * Math.cos(a))},${f(b / 2 + (b / 2) * Math.sin(a))}`;
    };
    return `<path d="M${p(114)}L${f(c.w * 0.18)},${f(c.h)}L${p(99)}A${f(c.w / 2)},${f(b / 2)} 0 1 0 ${p(114)}z"${c.F}${c.S}/>`;
  }),
  co('callout-rect', 'Callout box', {}, (c) => {
    const b = c.h * 0.78;
    return poly([[0, 0], [c.w, 0], [c.w, b], [c.w * 0.58, b], [c.w * 0.5, c.h], [c.w * 0.42, b], [0, b]], c.F + c.S);
  }),
  co('callout-right', 'Side callout', { textArea: [0, 0, 0.86, 1] }, (c) => {
    const r = c.w * 0.86;
    return poly([[0, 0], [r, 0], [r, c.h * 0.35], [c.w, c.h * 0.5], [r, c.h * 0.65], [r, c.h], [0, c.h]], c.F + c.S);
  }),
  co('callout-thought', 'Thought bubble', { textArea: [0, 0, 1, 0.74] }, (c) => {
    const b = c.h * 0.74;
    return (
      `<rect width="${f(c.w)}" height="${f(b)}" rx="${f(b / 2)}"${c.F}${c.S}/>` +
      `<circle cx="${f(c.w * 0.2)}" cy="${f(b + c.h * 0.08)}" r="${f(c.h * 0.06)}"${c.F}${c.S}/>` +
      `<circle cx="${f(c.w * 0.12)}" cy="${f(c.h * 0.95)}" r="${f(c.h * 0.04)}"${c.F}${c.S}/>`
    );
  }),
  co('callout-note', 'Note card', { fill: '#fef9c3', stroke: '#ca8a04', textArea: [0, 0, 1, 1] }, (c) => {
    const k = Math.min(c.w, c.h) * 0.22;
    return poly([[0, 0], [c.w, 0], [c.w, c.h - k], [c.w - k, c.h], [0, c.h]], c.F + c.S) + `<path d="M${f(c.w)},${f(c.h - k)}H${f(c.w - k)}V${f(c.h)}" fill="none"${c.S}/>`;
  }),
  co('callout-banner', 'Info banner', { edge: false, fill: '#eff6ff', stroke: BLUE, strokeWidth: 6, textArea: [0.06, 0, 0.94, 1] }, (c) =>
    `<rect width="${f(c.w)}" height="${f(c.h)}"${c.F} stroke="none"/><path d="M${f(c.sw / 2)},0V${f(c.h)}" fill="none"${c.S}/>`),
  co('callout-tag', 'Label tag', { fill: '#dcfce7', stroke: '#16a34a', h: 44, textArea: [0.2, 0, 0.78, 1] }, (c) => {
    const k = Math.min(c.h / 2, c.w * 0.18);
    return poly([[k, 0], [c.w, 0], [c.w, c.h], [k, c.h], [0, c.h / 2]], c.F + c.S) + `<circle cx="${f(k * 0.9)}" cy="${f(c.h / 2)}" r="${f(Math.min(3, k / 4))}" fill="#ffffff"${c.S}/>`;
  }),
];

// ───────────────────────── Icons ─────────────────────────
const ic = (id: string, name: string, category: GraphicCategory, body: string, o: Partial<GraphicTemplate> = {}): GraphicTemplate => ({
  id,
  name,
  category,
  w: 40,
  h: 40,
  lockAspect: true,
  fill: null,
  stroke: INK,
  strokeWidth: 2.5,
  draw: icon(body),
  ...o,
});
const CIRCLE = `<circle cx="12" cy="12" r="9.5" $F/>`;

const INSTRUCTION: GraphicTemplate[] = [
  ic('icon-flag', 'Flag', 'Instruction Icons', `<path d="M5 21V3.5"/><path d="M5 4h12.5l-3 4.5 3 4.5H5z" $F/>`, { fill: '#ef4444', tags: 'start finish milestone' }),
  ic('icon-target', 'Goal', 'Instruction Icons', `<circle cx="12" cy="12" r="9.5" $F/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="1.6"/>`, { tags: 'target goal aim objective' }),
  ic('icon-warning', 'Warning', 'Instruction Icons', `<path d="M12 3 2.3 20.5h19.4z" $F/><path d="M12 9.5v5"/><circle cx="12" cy="17.4" r=".35"/>`, { fill: '#facc15', fillOpacity: 1, tags: 'caution danger alert' }),
  ic('icon-check', 'Checkmark', 'Instruction Icons', `${CIRCLE}<path d="m7.5 12.5 3 3 6-6.5"/>`, { stroke: '#16a34a', tags: 'done ok correct tick' }),
  ic('icon-cross', 'Wrong', 'Instruction Icons', `${CIRCLE}<path d="m8.5 8.5 7 7M15.5 8.5l-7 7"/>`, { stroke: '#dc2626', tags: 'error wrong no cross' }),
  ic('icon-info', 'Information', 'Instruction Icons', `${CIRCLE}<path d="M12 11v6"/><circle cx="12" cy="7.4" r=".35"/>`, { stroke: BLUE, tags: 'info note' }),
  ic('icon-question', 'Question', 'Instruction Icons', `${CIRCLE}<path d="M9.3 9.2a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.2 1-1.2 1.8v.6"/><circle cx="12" cy="17.3" r=".35"/>`, { stroke: '#7c3aed', tags: 'help question' }),
  ic('icon-lightbulb', 'Lightbulb', 'Instruction Icons', `<path d="M9 17.5h6M10 21h4"/><path d="M8.6 14.5A6.5 6.5 0 1 1 15.4 14.5c-.6.6-.9 1.3-.9 2.1v.9h-5v-.9c0-.8-.3-1.5-.9-2.1z" $F/>`, { fill: '#fde047', fillOpacity: 1, tags: 'idea tip hint' }),
  ic('icon-star', 'Star', 'Instruction Icons', `<path d="m12 2.8 2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z" $F/>`, { fill: '#facc15', fillOpacity: 1, stroke: '#ca8a04', tags: 'important favourite' }),
  ic('icon-stop', 'Stop', 'Instruction Icons', `<path d="M8.2 2.5h7.6l5.7 5.7v7.6l-5.7 5.7H8.2l-5.7-5.7V8.2z" $F/><path d="M8 12h8"/>`, { fill: '#dc2626', fillOpacity: 1, stroke: '#ffffff', tags: 'stop halt' }),
  ic('icon-eye', 'Observe', 'Instruction Icons', `<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" $F/><circle cx="12" cy="12" r="3"/>`, { tags: 'look watch observe eye' }),
  ic('icon-clock', 'Timer', 'Instruction Icons', `${CIRCLE}<path d="M12 6.5V12l3.5 2.2"/>`, { tags: 'time wait clock' }),
  ic('icon-search', 'Inspect', 'Instruction Icons', `<circle cx="10.5" cy="10.5" r="6.5" $F/><path d="m15.5 15.5 5.5 5.5"/>`, { tags: 'search magnifier inspect zoom' }),
  ic('icon-gear', 'Settings', 'Instruction Icons', `<path d="${gearPath()}" $F/><circle cx="12" cy="12" r="3"/>`, { tags: 'gear settings configure' }),
  ic('icon-pencil', 'Write', 'Instruction Icons', `<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4z" $F/><path d="m14.5 5.5 3 3"/>`, { tags: 'edit note write' }),
  ic('icon-trophy', 'Achievement', 'Instruction Icons', `<path d="M7 4h10v5a5 5 0 0 1-10 0z" $F/><path d="M7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5A3.5 3.5 0 0 1 16.5 11M12 14v4M8 21h8M9.5 18h5"/>`, { fill: '#fde047', fillOpacity: 1, stroke: '#a16207', tags: 'goal win trophy' }),
];

const SCIENCE: GraphicTemplate[] = [
  ic('sci-atom', 'Atom', 'Science & Technology', `<circle cx="12" cy="12" r="1.7" $F/><ellipse cx="12" cy="12" rx="10" ry="4"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(120 12 12)"/>`, { stroke: BLUE, fill: BLUE, fillOpacity: 1, tags: 'physics atom' }),
  ic('sci-flask', 'Flask', 'Science & Technology', `<path d="M9.5 3h5M10 3v6L4.5 18.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3" $F/><path d="M7.2 15h9.6"/>`, { fill: '#86efac', fillOpacity: 0.6, tags: 'chemistry lab' }),
  ic('sci-beaker', 'Beaker', 'Science & Technology', `<path d="M4.5 3h15M6 3v16a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V3" $F/><path d="M6 12h12"/>`, { fill: '#93c5fd', fillOpacity: 0.5, tags: 'chemistry lab' }),
  ic('sci-magnet', 'Magnet', 'Science & Technology', `<path d="M5 3h4.5v8.5a2.5 2.5 0 0 0 5 0V3H19v8.5a7 7 0 0 1-14 0z" $F/><path d="M5 7h4.5M14.5 7H19"/>`, { fill: '#f87171', fillOpacity: 1, tags: 'magnetism' }),
  ic('sci-bolt', 'Lightning', 'Science & Technology', `<path d="M13.5 2 4.5 13.5h7l-1 8.5 9-11.5h-7z" $F/>`, { fill: '#facc15', fillOpacity: 1, stroke: '#a16207', tags: 'electricity power energy voltage' }),
  ic('sci-battery', 'Battery', 'Science & Technology', `<rect x="2.5" y="7" width="17" height="10" rx="2" $F/><path d="M22 10.5v3M6.5 12h4M8.5 10v4M13.5 12h3"/>`, { tags: 'power cell energy' }),
  ic('sci-thermometer', 'Thermometer', 'Science & Technology', `<path d="M14.5 14.8V4.5a2.5 2.5 0 0 0-5 0v10.3a4.5 4.5 0 1 0 5 0z" $F/><path d="M12 9v8"/>`, { stroke: '#dc2626', tags: 'temperature heat' }),
  ic('sci-chip', 'Microchip', 'Science & Technology', `<rect x="6" y="6" width="12" height="12" rx="1.5" $F/><rect x="9.5" y="9.5" width="5" height="5"/><path d="M9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5"/>`, { tags: 'ic processor microcontroller electronics' }),
  ic('sci-wifi', 'Wireless', 'Science & Technology', `<path d="M2.5 8.8a14 14 0 0 1 19 0M5.5 12.3a9.5 9.5 0 0 1 13 0M8.6 15.7a5 5 0 0 1 6.8 0"/><circle cx="12" cy="19.2" r="1.2" $F/>`, { fill: INK, fillOpacity: 1, tags: 'wifi signal wireless network' }),
  ic('sci-sun', 'Light', 'Science & Technology', `<circle cx="12" cy="12" r="4.5" $F/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>`, { fill: '#fde047', fillOpacity: 1, stroke: '#ca8a04', tags: 'sun light brightness' }),
  ic('sci-plug', 'Plug', 'Science & Technology', `<path d="M9 2.5V7M15 2.5V7"/><path d="M6.5 7h11v4a5.5 5.5 0 0 1-11 0z" $F/><path d="M12 16.5v5"/>`, { tags: 'power connect plug' }),
  ic('sci-ruler', 'Ruler', 'Science & Technology', `<rect x="2.5" y="7.5" width="19" height="9" rx="1" $F/><path d="M6 7.5v3M9.5 7.5v4.5M13 7.5v3M16.5 7.5v4.5"/>`, { fill: '#fef3c7', fillOpacity: 1, tags: 'measure length' }),
];

// V2.1.1: the Educational Illustration Library (hand gestures, operations, assembly & tools,
// physical stimuli, human & biomedical), drawn exactly like the icons above.
const EDUCATIONAL: GraphicTemplate[] = EDU_ICONS.map((e) => ic(e.id, e.name, e.category, e.body, e.o));

// ───────────────────────── EIM logos (v0.9.10) ─────────────────────────
// The company's own artwork (public/logoOnly.svg, public/logo-blue-01.png), aspect locked and
// centred in the box. The mark is vector and takes the fill colour (EIM blue by default); the
// wordmark is the PNG as supplied (transparent background), embedded so exports stay complete.
const fit = (c: GraphicCtx, w: number, h: number) => {
  const k = Math.min(c.w / w, c.h / h);
  return { k, x: (c.w - w * k) / 2, y: (c.h - h * k) / 2 };
};
const LOGOS: GraphicTemplate[] = [
  {
    id: 'eim-logo-mark',
    name: 'EIM logo',
    category: 'EIM Logos',
    tags: 'eim logo brand company technology mark icon',
    w: 48,
    h: 48,
    lockAspect: true,
    fill: '#1464a0',
    fillOpacity: 1,
    stroke: null,
    draw: (c) => {
      const p = fit(c, EIM_MARK_VIEW, EIM_MARK_VIEW);
      return `<g transform="translate(${f(p.x)} ${f(p.y)}) scale(${Math.round(p.k * 1e5) / 1e5})"><path d="${EIM_MARK_PATH}"${c.F} stroke="none"/></g>`;
    },
  },
  {
    id: 'eim-logo-wordmark',
    name: 'EIM Technology logo',
    category: 'EIM Logos',
    tags: 'eim logo brand company technology wordmark name',
    w: 182,
    h: 32, // 1434 × 252 fitted (182 × 31.98), whole units keep the box exact
    lockAspect: true,
    fill: null,
    stroke: null,
    draw: (c) => {
      const p = fit(c, EIM_WORDMARK_SIZE.w, EIM_WORDMARK_SIZE.h);
      return `<image x="${f(p.x)}" y="${f(p.y)}" width="${f(EIM_WORDMARK_SIZE.w * p.k)}" height="${f(EIM_WORDMARK_SIZE.h * p.k)}" preserveAspectRatio="none" href="data:image/png;base64,${EIM_WORDMARK_PNG}"/>`;
    },
  },
];

export const GRAPHIC_TEMPLATES: GraphicTemplate[] = [...STEP, ...ARROWS, ...HIGHLIGHTS, ...CALLOUTS, ...INSTRUCTION, ...SCIENCE, ...EDUCATIONAL, ...LOGOS];
export const GRAPHIC_BY_ID: Record<string, GraphicTemplate> = Object.fromEntries(GRAPHIC_TEMPLATES.map((t) => [t.id, t]));

/** Marker text for sequence number n (letters: 1 → A … 26 → Z, 27 → AA). */
export function markerText(kind: 'number' | 'letter', n: number): string {
  if (kind === 'number') return String(n);
  let s = '';
  let v = Math.max(1, Math.floor(n));
  while (v > 0) {
    v--;
    s = String.fromCharCode(65 + (v % 26)) + s;
    v = Math.floor(v / 26);
  }
  return s;
}

/** Templates matching a search (name, category, tags); all when the query is empty. */
export function searchGraphics(q: string): GraphicTemplate[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return GRAPHIC_TEMPLATES;
  return GRAPHIC_TEMPLATES.filter((t) => {
    const hay = `${t.name} ${t.category} ${t.tags ?? ''} ${t.id}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/**
 * A template's markup for the box in `c` (v0.9.5): `edge` templates with a visible outline are
 * drawn in a box inset by half the outline width, so the painted artwork matches the box.
 */
export function drawTemplate(t: GraphicTemplate, c: GraphicCtx): string {
  const i = t.edge && !c.S.includes('stroke="none"') ? c.sw / 2 : 0;
  if (!i) return t.draw(c);
  const body = t.draw({ ...c, w: Math.max(0.5, c.w - 2 * i), h: Math.max(0.5, c.h - 2 * i) });
  return `<g transform="translate(${f(i)} ${f(i)})">${body}</g>`;
}
