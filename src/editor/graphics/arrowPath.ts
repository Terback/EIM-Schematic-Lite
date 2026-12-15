// v0.9.5: geometry of the stroke-drawn library arrows (curved, S-curve, elbow, U-turn, rotate,
// line). Pure and DOM-free. An arrow is a centreline ("spine") of cubic Béziers that ENDS at the
// arrowhead tip; the head is aligned with the last head-length of that centreline and the shaft
// is cut under the head, so the head always sits on the drawn path, at any size. The spine is
// fitted so that the painted artwork (shaft stroke + head) fills the shape box exactly: the
// selection box, hit area, guides and exports all equal the visible arrow.

export type Pt = [number, number];
export type Cubic = [Pt, Pt, Pt, Pt];
/** Box the spine is laid out in (x0, y0) – (x1, y1). */
export interface SpineBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

export const lineSeg = (a: Pt, b: Pt): Cubic => [a, lerp(a, b, 1 / 3), lerp(a, b, 2 / 3), b];

/** Quadratic a → c → b as a cubic. */
export const quadSeg = (a: Pt, c: Pt, b: Pt): Cubic => [a, lerp(a, c, 2 / 3), lerp(b, c, 2 / 3), b];

/**
 * Elliptical arc (centre, radii) from angle a0 to a1 in degrees (screen: y down, so increasing
 * angles turn clockwise), as cubics of at most 90° each.
 */
export function arcSegs(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): Cubic[] {
  const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 90));
  const d = ((a1 - a0) / n) * (Math.PI / 180);
  const k = (4 / 3) * Math.tan(d / 4);
  const out: Cubic[] = [];
  for (let i = 0; i < n; i++) {
    const s = (a0 * Math.PI) / 180 + i * d;
    const e = s + d;
    const p0: Pt = [cx + rx * Math.cos(s), cy + ry * Math.sin(s)];
    const p3: Pt = [cx + rx * Math.cos(e), cy + ry * Math.sin(e)];
    out.push([p0, [p0[0] - k * rx * Math.sin(s), p0[1] + k * ry * Math.cos(s)], [p3[0] + k * rx * Math.sin(e), p3[1] - k * ry * Math.cos(e)], p3]);
  }
  return out;
}

export function bezPoint(c: Cubic, t: number): Pt {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const d = 3 * u * t * t;
  const e = t * t * t;
  return [a * c[0][0] + b * c[1][0] + d * c[2][0] + e * c[3][0], a * c[0][1] + b * c[1][1] + d * c[2][1] + e * c[3][1]];
}

/** The part of c from t = 0 to t (de Casteljau). */
export function bezHead(c: Cubic, t: number): Cubic {
  const ab = lerp(c[0], c[1], t);
  const bc = lerp(c[1], c[2], t);
  const cd = lerp(c[2], c[3], t);
  const abc = lerp(ab, bc, t);
  const bcd = lerp(bc, cd, t);
  return [c[0], ab, abc, lerp(abc, bcd, t)];
}

const SAMPLES = 48;

/** Arc-length table of a spine: every sample with its segment, parameter and distance. */
function measure(segs: Cubic[]): { p: Pt; seg: number; t: number; s: number }[] {
  const out: { p: Pt; seg: number; t: number; s: number }[] = [];
  let s = 0;
  let prev: Pt | null = null;
  segs.forEach((c, i) => {
    for (let k = i === 0 ? 0 : 1; k <= SAMPLES; k++) {
      const t = k / SAMPLES;
      const p = bezPoint(c, t);
      if (prev) s += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      out.push({ p, seg: i, t, s });
      prev = p;
    }
  });
  return out;
}

/** Sample at arc length s (linear between table entries). */
function at(tab: ReturnType<typeof measure>, s: number) {
  if (s <= 0) return tab[0];
  for (let i = 1; i < tab.length; i++) {
    const b = tab[i];
    if (b.s >= s) {
      const a = tab[i - 1];
      const f = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
      const seg = b.seg;
      const ta = a.seg === seg ? a.t : 0;
      return { p: lerp(a.p, b.p, f), seg, t: ta + (b.t - ta) * f, s };
    }
  }
  return tab[tab.length - 1];
}

export interface ArrowGeometry {
  /** Shaft centreline (cut under the head). */
  shaft: Cubic[];
  /** Head triangle: tip, then the two base corners. */
  head: [Pt, Pt, Pt];
  /** Painted bounds (shaft stroke with round caps + head). */
  bounds: SpineBox;
}

/**
 * Arrow along `segs`: the tip is the spine's end; the head points along the chord over its own
 * length (so it follows the curve it sits on); the shaft stops under the head.
 */
export function arrowAlong(segs: Cubic[], shaft: number, headLen: number, headWid: number): ArrowGeometry {
  const tab = measure(segs);
  const L = tab[tab.length - 1].s;
  const len = Math.max(0.5, Math.min(headLen, L * 0.6));
  const wid = headWid * (len / Math.max(headLen, 1e-6));
  const tip = tab[tab.length - 1].p;
  const base = at(tab, L - len).p;
  let ux = tip[0] - base[0];
  let uy = tip[1] - base[1];
  const ul = Math.hypot(ux, uy) || 1;
  ux /= ul;
  uy /= ul;
  const bx = tip[0] - ux * len;
  const by = tip[1] - uy * len;
  const head: [Pt, Pt, Pt] = [tip, [bx - uy * (wid / 2), by + ux * (wid / 2)], [bx + uy * (wid / 2), by - ux * (wid / 2)]];
  // Cut the shaft where the head is still wider than the shaft (its round cap stays hidden).
  const cut = at(tab, Math.max(0, L - len * 0.8));
  const shaftSegs = segs.slice(0, cut.seg);
  if (cut.t > 1e-6) shaftSegs.push(bezHead(segs[cut.seg], cut.t));
  const half = shaft / 2;
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const add = (p: Pt, r: number) => {
    b.x0 = Math.min(b.x0, p[0] - r);
    b.y0 = Math.min(b.y0, p[1] - r);
    b.x1 = Math.max(b.x1, p[0] + r);
    b.y1 = Math.max(b.y1, p[1] + r);
  };
  for (const e of tab) if (e.s <= cut.s + 1e-9) add(e.p, half);
  add(cut.p, half);
  for (const p of head) add(p, 0);
  return { shaft: shaftSegs, head, bounds: b };
}

/**
 * Fit a spine to a w × h box: the spine box is adjusted until the painted bounds of the arrow
 * equal the box on the fitted axes (both by default; 'x' keeps the spine's own vertical layout).
 */
export function fitArrow(
  w: number,
  h: number,
  spine: (b: SpineBox) => Cubic[],
  shaft: number,
  headLen: number,
  headWid: number,
  axes: 'xy' | 'x' = 'xy',
): ArrowGeometry {
  let box: SpineBox = { x0: 0, y0: 0, x1: w, y1: h };
  let g = arrowAlong(spine(box), shaft, headLen, headWid);
  for (let i = 0; i < 12; i++) {
    const b = g.bounds;
    const err = Math.max(Math.abs(b.x0), Math.abs(b.x1 - w), axes === 'xy' ? Math.max(Math.abs(b.y0), Math.abs(b.y1 - h)) : 0);
    if (err < 0.01) break;
    const next = { ...box, x0: box.x0 - b.x0, x1: box.x1 + (w - b.x1) };
    if (axes === 'xy') {
      next.y0 = box.y0 - b.y0;
      next.y1 = box.y1 + (h - b.y1);
    }
    // Never invert the spine box (a box too small for the head keeps a minimal spine).
    if (next.x1 - next.x0 < 1) {
      const m = (next.x0 + next.x1) / 2;
      next.x0 = m - 0.5;
      next.x1 = m + 0.5;
    }
    if (next.y1 - next.y0 < 1) {
      const m = (next.y0 + next.y1) / 2;
      next.y0 = m - 0.5;
      next.y1 = m + 0.5;
    }
    box = next;
    g = arrowAlong(spine(box), shaft, headLen, headWid);
  }
  return g;
}

const f = (v: number) => String(Math.round(v * 100) / 100);

/** SVG path data of a run of cubics. */
export function cubicPath(segs: Cubic[]): string {
  if (!segs.length) return '';
  let d = `M${f(segs[0][0][0])},${f(segs[0][0][1])}`;
  for (const c of segs) d += `C${f(c[1][0])},${f(c[1][1])} ${f(c[2][0])},${f(c[2][1])} ${f(c[3][0])},${f(c[3][1])}`;
  return d;
}
