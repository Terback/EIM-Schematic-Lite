// v0.9.9 Pin-based Smart Guides: schematic symbols and Block Diagrams align by their electrical
// connection points (transformed pin positions), not by their artwork boxes. Pure and DOM-free;
// the guides are overlay-only (never saved or exported) and never create a connection.

import type { Point } from '../../types';
import type { SnapGuide } from './smartSnap';

const EPS = 0.01;
type Axis = 'x' | 'y';
const other = (a: Axis): Axis => (a === 'x' ? 'y' : 'x');

/** Absolute coordinate held on each axis (hysteresis: kept until the pins move 1.5 × tol away). */
export interface PinLock {
  x?: number;
  y?: number;
}

export interface PinAlignResult {
  /** Offset to add to the moving pins (0 on an axis with nothing within `tol`). */
  d: Point;
  guides: SnapGuide[];
  lock: PinLock;
}

/** Release factor for a held alignment (stable snapping, no jumping between nearby pins). */
export const PIN_RELEASE = 1.5;

/**
 * Snap moving pins to the rows / columns of `targets`. On each axis the smallest offset that
 * puts any moving pin exactly on any target coordinate within `tol` wins; a previous result
 * (`lock`) stays while some moving pin is still within PIN_RELEASE × tol of it. `tol` = 0 only
 * reports exact alignment (no offset), e.g. with Grid Snap on.
 */
export function pinAlign(moving: Point[], targets: Point[], tol: number, lock: PinLock = {}): PinAlignResult {
  const d = { x: 0, y: 0 };
  const next: PinLock = {};
  if (moving.length && targets.length && tol > 0) {
    for (const a of ['x', 'y'] as Axis[]) {
      let off: number | null = null;
      const held = lock[a];
      if (held !== undefined && targets.some((t) => Math.abs(t[a] - held) < EPS)) {
        for (const m of moving) {
          const o = held - m[a];
          if (Math.abs(o) <= tol * PIN_RELEASE && (off === null || Math.abs(o) < Math.abs(off))) off = o;
        }
      }
      if (off === null) {
        for (const m of moving)
          for (const t of targets) {
            const o = t[a] - m[a];
            if (Math.abs(o) <= tol && (off === null || Math.abs(o) < Math.abs(off) - EPS)) off = o;
          }
      }
      if (off !== null) {
        d[a] = off;
        // Remember the target coordinate (absolute), so the lock follows the row, not the pin.
        const m = moving.find((p) => targets.some((t) => Math.abs(t[a] - (p[a] + off!)) < EPS));
        if (m) next[a] = m[a] + off;
      }
    }
  }
  const placed = moving.map((p) => ({ x: p.x + d.x, y: p.y + d.y }));
  return { d, guides: pinGuides(placed, targets), lock: next };
}

/**
 * Guides that hold exactly for pins at `placed`: one dashed line per shared row / column, from
 * the farthest target pin on it to the farthest moving pin on it. Pins that coincide (touching)
 * draw no guide on the axis they share with nothing else in between.
 */
export function pinGuides(placed: Point[], targets: Point[]): SnapGuide[] {
  const out: SnapGuide[] = [];
  for (const a of ['x', 'y'] as Axis[]) {
    const c = other(a);
    const seen = new Set<number>();
    for (const m of placed) {
      const v = m[a];
      const k = Math.round(v * 100);
      if (seen.has(k)) continue;
      const hits = targets.filter((t) => Math.abs(t[a] - v) < EPS);
      if (!hits.length) continue;
      seen.add(k);
      const mine = placed.filter((p) => Math.abs(p[a] - v) < EPS);
      const along = [...hits, ...mine].map((p) => p[c]);
      const from = Math.min(...along);
      const to = Math.max(...along);
      if (to - from < EPS) continue;
      // axis 'x' guides are vertical lines at x = v (SnapGuide: axis = coordinate held).
      out.push(a === 'x' ? { axis: 'x', value: v, from: { x: v, y: from }, to: { x: v, y: to } } : { axis: 'y', value: v, from: { x: from, y: v }, to: { x: to, y: v } });
    }
  }
  return out;
}
