import type { Point, Rect, Rotation, TextAnchor } from '../../types';

/**
 * Orientation of a symbol: local point p → mirror (x → −x if mirror) → rotate CCW by `rotation`.
 * Screen coordinates have y pointing down, so a CCW rotation by 90° maps (x, y) → (y, −x).
 */
export interface Orientation {
  rotation: Rotation;
  mirror: boolean;
  /** Uniform size factor applied first (local p → s·p); undefined = 1. */
  scale?: number;
}

const sc = (o: Orientation) => (o.scale && o.scale > 0 ? o.scale : 1);

export function normRot(r: number): Rotation {
  return ((((Math.round(r / 90) * 90) % 360) + 360) % 360) as Rotation;
}

export function rotatePoint(p: Point, rotation: Rotation): Point {
  switch (rotation) {
    case 0:
      return { x: p.x, y: p.y };
    case 90:
      return { x: p.y, y: -p.x };
    case 180:
      return { x: -p.x, y: -p.y };
    case 270:
      return { x: -p.y, y: p.x };
  }
}

/** Apply orientation (no translation). Results are normalised to avoid −0. */
export function orientPoint(p: Point, o: Orientation): Point {
  const s = sc(o);
  const q = s === 1 ? p : { x: p.x * s, y: p.y * s };
  const m = o.mirror ? { x: -q.x, y: q.y } : q;
  const r = rotatePoint(m, o.rotation);
  return { x: r.x + 0, y: r.y + 0 };
}

export function inverseOrientPoint(p: Point, o: Orientation): Point {
  const r = rotatePoint(p, normRot(360 - o.rotation));
  const m = o.mirror ? { x: -r.x, y: r.y } : r;
  const s = sc(o);
  return { x: m.x / s + 0, y: m.y / s + 0 };
}

/** Local → world for a placed item at (x, y). */
export function localToWorld(p: Point, o: Orientation & Point): Point {
  const q = orientPoint(p, o);
  return { x: q.x + o.x, y: q.y + o.y };
}

export function worldToLocal(p: Point, o: Orientation & Point): Point {
  return inverseOrientPoint({ x: p.x - o.x, y: p.y - o.y }, o);
}

/** SVG transform attribute equivalent of localToWorld. */
export function orientTransform(o: Orientation & Point): string {
  const parts = [`translate(${o.x} ${o.y})`];
  if (o.rotation) parts.push(`rotate(${-o.rotation})`);
  if (o.mirror) parts.push('scale(-1 1)');
  const s = sc(o);
  if (s !== 1) parts.push(`scale(${Math.round(s * 10000) / 10000})`);
  return parts.join(' ');
}

/** Rotate 90° CCW in world space. */
export function rotateCCW(o: Orientation): Orientation {
  return { rotation: normRot(o.rotation + 90), mirror: o.mirror };
}

/** World mirror across the Y axis (x → −x): F·R(r)·M^m = R(−r)·M^(m⊕1). */
export function mirrorY(o: Orientation): Orientation {
  return { rotation: normRot(-o.rotation), mirror: !o.mirror };
}

/** World mirror across the X axis (y → −y): = R(180)·F_y, so rotation 180 − r, toggled mirror. */
export function mirrorX(o: Orientation): Orientation {
  return { rotation: normRot(180 - o.rotation), mirror: !o.mirror };
}

/** Rotate a world point CCW by 90° around a pivot. */
export function rotateAround(p: Point, pivot: Point): Point {
  const r = rotatePoint({ x: p.x - pivot.x, y: p.y - pivot.y }, 90);
  return { x: r.x + pivot.x, y: r.y + pivot.y };
}

export function mirrorAroundX(p: Point, pivot: Point): Point {
  return { x: p.x, y: 2 * pivot.y - p.y + 0 };
}

export function mirrorAroundY(p: Point, pivot: Point): Point {
  return { x: 2 * pivot.x - p.x + 0, y: p.y };
}

export function orientRect(r: Rect, o: Orientation & Point): Rect {
  const pts = [
    { x: r.x, y: r.y },
    { x: r.x + r.w, y: r.y },
    { x: r.x, y: r.y + r.h },
    { x: r.x + r.w, y: r.y + r.h },
  ].map((p) => localToWorld(p, o));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

const flip: Record<TextAnchor, TextAnchor> = { start: 'end', middle: 'middle', end: 'start' };

/**
 * Keep symbol body text readable: given local direction (horizontal or bottom-to-top vertical)
 * and anchor, returns the world angle (0 or −90) and possibly flipped anchor.
 */
export function readableText(
  vertical: boolean,
  anchor: TextAnchor,
  o: Orientation,
): { angle: 0 | -90; anchor: TextAnchor } {
  // Direction only: rotation and mirror decide which way text reads; the instance size must not
  // (a scaled unit vector such as (2, 0) used to fall through to the rotated case).
  const axis = orientPoint(vertical ? { x: 0, y: -1 } : { x: 1, y: 0 }, { rotation: o.rotation, mirror: o.mirror });
  if (axis.x > 0.5) return { angle: 0, anchor };
  if (axis.x < -0.5) return { angle: 0, anchor: flip[anchor] };
  if (axis.y < -0.5) return { angle: -90, anchor };
  return { angle: -90, anchor: flip[anchor] };
}

/** Anchor for an upright label placed at offset `v` from the symbol origin. */
export function labelAnchorFor(v: Point): TextAnchor {
  if (Math.abs(v.x) > Math.abs(v.y) + 0.001) return v.x < 0 ? 'end' : 'start';
  return 'middle';
}
