// Jumper wires (Wire.style 'jumper'): insulated breadboard wires drawn with rounded corners and
// optional end connectors. The geometry is the ordinary wire data (independent orthogonal
// segments); here consecutive jumper segments of the same style are joined into runs so corners
// can be rounded. Graphics only: connectivity, snapping and junction rules never look at this.
//
// Contact points: every connector is drawn so its contact (bare tip, Dupont pin tip, Dupont
// socket face, alligator jaw tip) is exactly the wire end, i.e. the anchor it is attached to.
// The graphic extends back along the wire, never past the end.

import type { Point, Wire, WireEnd } from '../../types';
import { pointKey } from '../geometry/snap';
import { isFlexible, jumperShape, roundedPath, routeOf, wirePoints, type JumperRoute } from '../geometry/jumperPath';

export { roundedPath };

export const JUMPER_WIDTH = 3.5;
export const JUMPER_RADIUS = 6;
export const JUMPER_COLOR = '#2f6fd8';
export const MIN_JUMPER_WIDTH = 1.5;
export const MAX_JUMPER_WIDTH = 8;
export const MAX_JUMPER_RADIUS = 40;

export const WIRE_ENDS: { id: WireEnd; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'bare', label: 'Bare wire' },
  { id: 'male', label: 'Dupont male' },
  { id: 'female', label: 'Dupont female' },
  { id: 'clip', label: 'Alligator clip' },
];

export const isJumper = (w: Wire) => w.style === 'jumper';
export const jumperWidth = (w: Wire) => clampNum(w.width, MIN_JUMPER_WIDTH, MAX_JUMPER_WIDTH, JUMPER_WIDTH);
export const jumperRadius = (w: Wire) => clampNum(w.radius, 0, MAX_JUMPER_RADIUS, JUMPER_RADIUS);

function clampNum(v: number | undefined, lo: number, hi: number, d: number) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
}

const sameStyle = (a: Wire, b: Wire) =>
  (a.color ?? '') === (b.color ?? '') && jumperWidth(a) === jumperWidth(b) && jumperRadius(a) === jumperRadius(b);

export interface JumperRun {
  wires: Wire[];
  /** Polyline from start to end. */
  points: Point[];
  /** Connector at each free end (undefined = the run continues into another jumper there). */
  start?: WireEnd;
  end?: WireEnd;
  /** Routing style (flexible wires are always a run of their own). */
  route?: JumperRoute;
  /** Manual connector angles at the free ends (degrees); undefined = Auto. */
  startAngle?: number;
  endAngle?: number;
}

/**
 * Join jumper segments into runs: a point where exactly two jumper ends of the same style meet is
 * a corner; anything else ends a run. A run starts at a segment's `a` end where possible, so the
 * start / end connectors keep the drawing direction.
 */
export function jumperRuns(wires: Wire[]): JumperRun[] {
  const js = wires.filter(isJumper);
  const at = new Map<string, { w: Wire; end: 'a' | 'b' }[]>();
  for (const w of js) {
    for (const end of ['a', 'b'] as const) {
      const k = pointKey(w[end]);
      const l = at.get(k);
      if (l) l.push({ w, end });
      else at.set(k, [{ w, end }]);
    }
  }
  const corner = (k: string, w: Wire) => {
    const l = at.get(k)!;
    if (isFlexible(w)) return null;
    return l.length === 2 && !isFlexible(l[0].w) && !isFlexible(l[1].w) && sameStyle(l[0].w, l[1].w) && l.some((e) => e.w !== w) ? l.find((e) => e.w !== w)! : null;
  };
  const used = new Set<string>();
  const runs: JumperRun[] = [];
  // Flexible wires: one run each, always from a to b, in array order.
  const flex = new Map<string, JumperRun>();
  for (const w of js) {
    if (!isFlexible(w)) continue;
    used.add(w.id);
    const free = (end: 'a' | 'b') => at.get(pointKey(w[end]))!.length === 1;
    flex.set(w.id, {
      wires: [w],
      points: wirePoints(w),
      route: routeOf(w),
      start: free('a') ? (w.capA ?? 'none') : undefined,
      end: free('b') ? (w.capB ?? 'none') : undefined,
      startAngle: free('a') ? w.angleA : undefined,
      endAngle: free('b') ? w.angleB : undefined,
    });
  }
  const walk = (first: Wire, fromEnd: 'a' | 'b'): JumperRun => {
    const run: JumperRun = { wires: [], points: [first[fromEnd]] };
    let w = first;
    let end = fromEnd;
    const startList = at.get(pointKey(first[fromEnd]))!;
    if (startList.length === 1) {
      run.start = (fromEnd === 'a' ? first.capA : first.capB) ?? 'none';
      run.startAngle = fromEnd === 'a' ? first.angleA : first.angleB;
    }
    for (;;) {
      used.add(w.id);
      run.wires.push(w);
      const other = end === 'a' ? 'b' : 'a';
      const p = w[other];
      run.points.push(p);
      const k = pointKey(p);
      const next = corner(k, w);
      if (!next || used.has(next.w.id)) {
        if (at.get(k)!.length === 1) {
          run.end = (other === 'a' ? w.capA : w.capB) ?? 'none';
          run.endAngle = other === 'a' ? w.angleA : w.angleB;
        }
        return run;
      }
      w = next.w;
      end = next.end;
    }
  };
  // Start at run ends (prefer a segment's `a` end), then close any loops.
  const isRunEnd = (w: Wire, end: 'a' | 'b') => !corner(pointKey(w[end]), w);
  for (const pass of ['a', 'b'] as const) {
    for (const w of js) if (!used.has(w.id) && isRunEnd(w, pass)) runs.push(walk(w, pass));
  }
  for (const w of js) if (!used.has(w.id)) runs.push(walk(w, 'a'));
  if (!flex.size) return runs;
  // Keep runs in the order of their first wire so output stays stable.
  const order = new Map(js.map((w, i) => [w.id, i]));
  return [...runs, ...flex.values()].sort((x, y) => order.get(x.wires[0].id)! - order.get(y.wires[0].id)!);
}

const n = (v: number) => String(Math.round(v * 100) / 100);

/** Darker shade of a #rrggbb colour (insulation edge). */
export function shade(hex: string, f: number): string {
  const v = (i: number) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * f)));
  return `#${[v(1), v(3), v(5)].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

const METAL = '#b9bdc4';
const METAL_EDGE = '#7e838b';
const HOUSING = '#202124';

/**
 * Connector graphic with its contact point at the origin, the wire arriving from −x.
 * `w` = wire thickness, `color` = insulation colour.
 */
export function connectorMarkup(kind: WireEnd, w: number, color: string): string {
  switch (kind) {
    case 'none':
      return '';
    case 'bare':
      return `<line x1="-5.5" y1="0" x2="-0.4" y2="0" stroke="${METAL_EDGE}" stroke-width="${n(Math.max(1.4, w * 0.5) + 0.5)}" stroke-linecap="round"/>` +
        `<line x1="-5.5" y1="0" x2="-0.4" y2="0" stroke="${METAL}" stroke-width="${n(Math.max(1.4, w * 0.5))}" stroke-linecap="round"/>`;
    case 'male': {
      const h = Math.max(6, w + 2.5);
      return `<line x1="-6" y1="0" x2="-0.5" y2="0" stroke="${METAL_EDGE}" stroke-width="1.9" stroke-linecap="round"/>` +
        `<line x1="-6" y1="0" x2="-0.5" y2="0" stroke="${METAL}" stroke-width="1.3" stroke-linecap="round"/>` +
        `<rect x="-19" y="${n(-h / 2)}" width="14" height="${n(h)}" rx="0.9" fill="${HOUSING}" stroke="#000" stroke-width="0.4"/>` +
        `<line x1="-17.5" y1="${n(-h / 2 + 1)}" x2="-6.5" y2="${n(-h / 2 + 1)}" stroke="#4a4b50" stroke-width="0.7"/>` +
        `<rect x="-10.5" y="${n(-h / 2 + 0.8)}" width="2.2" height="${n(h - 1.6)}" fill="#33353a" stroke="none"/>`;
    }
    case 'female': {
      const h = Math.max(6.4, w + 2.8);
      return `<rect x="-16" y="${n(-h / 2)}" width="16" height="${n(h)}" rx="0.9" fill="${HOUSING}" stroke="#000" stroke-width="0.4"/>` +
        `<line x1="-14.5" y1="${n(-h / 2 + 1)}" x2="-1.5" y2="${n(-h / 2 + 1)}" stroke="#4a4b50" stroke-width="0.7"/>` +
        `<rect x="-1.6" y="-1.3" width="1.6" height="2.6" fill="#6d7077" stroke="none"/>` +
        `<rect x="-0.9" y="-0.75" width="0.9" height="1.5" fill="#0b0b0c" stroke="none"/>`;
    }
    case 'clip': {
      const h = Math.max(7, w + 3.4);
      const boot = `M-24 ${n(-h / 2 + 0.6)}L-11 ${n(-h / 2)}L-9 ${n(-h / 2 + 1.2)}L-9 ${n(h / 2 - 1.2)}L-11 ${n(h / 2)}L-24 ${n(h / 2 - 0.6)}Z`;
      const jaw = (s: 1 | -1) =>
        `<path d="M-10 ${n(s * 0.6)}L-10 ${n(s * 3)}L-4 ${n(s * 2.1)}L0 ${n(s * 0.35)}L0 0L-1.2 ${n(s * 0.35)}L-2.4 0L-3.6 ${n(s * 0.45)}L-4.8 0L-6 ${n(s * 0.5)}L-10 ${n(s * 0.6)}Z" fill="${METAL}" stroke="${METAL_EDGE}" stroke-width="0.4" stroke-linejoin="round"/>`;
      return `<path d="${boot}" fill="${color}" stroke="${shade(color, 0.6)}" stroke-width="0.6" stroke-linejoin="round"/>` +
        `<line x1="-22" y1="${n(-h / 2 + 1.6)}" x2="-12" y2="${n(-h / 2 + 1.2)}" stroke="#ffffff" stroke-width="0.8" opacity="0.35" stroke-linecap="round"/>` +
        jaw(-1) + jaw(1);
    }
  }
}

export interface JumperRenderOptions {
  editor: boolean;
  highlight: Set<string>;
  highlightColor?: string;
}

/** All jumper runs as SVG markup. */
export function renderJumpers(wires: Wire[], o: JumperRenderOptions): string {
  return jumperRuns(wires).map((run) => renderJumperRun(run, o)).join('');
}

/** One jumper run (insulated path plus its end connectors) as one SVG group. */
export function renderJumperRun(run: JumperRun, o: JumperRenderOptions): string {
  let s = '';
  const w0 = run.wires[0];
  const hl = run.wires.some((w) => o.highlight.has(w.id));
  const color = hl && o.highlightColor ? o.highlightColor : (w0.color ?? JUMPER_COLOR);
  const width = jumperWidth(w0);
  const radius = jumperRadius(w0);
  const start = run.start ?? 'none';
  const end = run.end ?? 'none';
  const shape = jumperShape({ points: run.points, route: run.route ?? 'orthogonal', radius, start, end, startAngle: run.startAngle, endAngle: run.endAngle });
  const d = shape.d;
  const data = o.editor ? ` data-id="${w0.id}"` : '';
  s +=
    `<g${data}>` +
    `<path d="${d}" fill="none" stroke="${shade(color, 0.62)}" stroke-width="${n(width + 1)}" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="${d}" fill="none" stroke="#ffffff" stroke-opacity="0.32" stroke-width="${n(Math.max(0.6, width * 0.28))}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const cap = (kind: WireEnd, p: Point, u: Point) => {
    if (kind === 'none') return '';
    const ang = Math.round((Math.atan2(u.y, u.x) * 180) / Math.PI * 100) / 100;
    return `<g transform="translate(${n(p.x)} ${n(p.y)}) rotate(${ang})">${connectorMarkup(kind, width, color)}</g>`;
  };
  const P = run.points;
  s += cap(start, P[0], shape.startDir) + cap(end, P[P.length - 1], shape.endDir) + '</g>';
  return s;
}
