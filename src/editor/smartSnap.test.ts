// v0.9.4: smart snap, alignment guides, routing posture and drawn-path cleanup.
import { describe, expect, it } from 'vitest';
import type { Point } from '../types';
import { ALIGN_RELEASE, cleanWirePath, routePosture, smartSnap, type SmartSnapInput } from './geometry/smartSnap';

const base = (o: Partial<SmartSnapInput>): SmartSnapInput => ({
  raw: { x: 0, y: 0 },
  connectR: 10,
  alignR: 6,
  pins: [],
  ends: [],
  wires: [],
  alignPoints: [],
  grid: 10,
  gridOn: true,
  ...o,
});

describe('target priority', () => {
  const offGridPin = { x: 101.27, y: 53.81 };
  it('an off-grid pin is reached exactly, with Grid Snap on and off', () => {
    for (const gridOn of [true, false]) {
      const r = smartSnap(base({ raw: { x: 104, y: 50 }, pins: [offGridPin], gridOn }));
      expect(r.p).toEqual(offGridPin);
      expect(r.kind).toBe('pin');
    }
  });
  it('pins beat wire ends; wire ends beat wires; wires beat alignment; alignment beats the grid', () => {
    const pin = { x: 0, y: 0 };
    const end = { x: 3, y: 0 };
    expect(smartSnap(base({ raw: { x: 2, y: 0 }, pins: [pin], ends: [end] })).kind).toBe('pin');
    expect(smartSnap(base({ raw: { x: 11, y: 1 }, pins: [pin], ends: [end] })).kind).toBe('end');
    const wire = { a: { x: 0, y: 40 }, b: { x: 100, y: 40 } };
    expect(smartSnap(base({ raw: { x: 52, y: 43 }, wires: [wire], alignPoints: [{ x: 51.5, y: 0 }] })).kind).toBe('wire');
    const r = smartSnap(base({ raw: { x: 63, y: 77 }, alignPoints: [{ x: 61.27, y: 0 }] }));
    expect(r.kind).toBe('align');
    expect(r.p).toEqual({ x: 61.27, y: 80 });
    expect(smartSnap(base({ raw: { x: 63, y: 77 } })).p).toEqual({ x: 60, y: 80 });
    expect(smartSnap(base({ raw: { x: 63.4, y: 77.2 }, gridOn: false }))).toMatchObject({ p: { x: 63.4, y: 77.2 }, kind: 'free' });
  });
  it('tolerances are the radii given (screen px / zoom), so they follow the zoom', () => {
    const pins = [{ x: 0, y: 0 }];
    // 8 world units away: caught at zoom 1 (r 10), not at zoom 4 (r 2.5).
    expect(smartSnap(base({ raw: { x: 8, y: 0 }, pins, connectR: 10 })).kind).toBe('pin');
    expect(smartSnap(base({ raw: { x: 8, y: 0 }, pins, connectR: 2.5, alignR: 1.5 })).kind).not.toBe('pin');
  });
});

describe('alignment guides', () => {
  const pts: Point[] = [{ x: 31.3, y: 0 }, { x: 200, y: 87.5 }];
  it('horizontal and vertical guides at once, from the target to the cursor', () => {
    const r = smartSnap(base({ raw: { x: 33, y: 85 }, alignPoints: pts, gridOn: false }));
    expect(r.p).toEqual({ x: 31.3, y: 87.5 });
    expect(r.guides.map((g) => g.axis).sort()).toEqual(['x', 'y']);
    const gx = r.guides.find((g) => g.axis === 'x')!;
    expect(gx.from).toEqual({ x: 31.3, y: 0 });
    expect(gx.to).toEqual(r.p);
  });
  it('at most one guide per axis (the nearest target, ties by distance along the other axis)', () => {
    const many = [{ x: 50, y: 0 }, { x: 50, y: 90 }, { x: 52, y: 10 }, { x: 49, y: 300 }];
    const r = smartSnap(base({ raw: { x: 50.5, y: 100 }, alignPoints: many, gridOn: false }));
    expect(r.guides.filter((g) => g.axis === 'x')).toHaveLength(1);
    expect(r.guides[0].from).toEqual({ x: 50, y: 90 });
  });
  it('straight wire segments are alignment targets on their fixed axis', () => {
    const r = smartSnap(base({ raw: { x: 300, y: 42 }, alignSegments: [{ a: { x: 0, y: 44.5 }, b: { x: 100, y: 44.5 } }], gridOn: false }));
    expect(r.p.y).toBe(44.5);
    expect(r.guides[0].from).toEqual({ x: 100, y: 44.5 });
  });
  it('hysteresis: acquired within the radius, held until clearly away, then released', () => {
    const a = [{ x: 0, y: 0 }];
    const at = (x: number, lock = {}) => smartSnap(base({ raw: { x, y: 100 }, alignPoints: a, gridOn: false, lock }));
    expect(at(7).kind).toBe('free');
    const got = at(5);
    expect(got.lock).toEqual({ x: 0 });
    const held = at(6 * ALIGN_RELEASE - 0.5, got.lock);
    expect(held.p.x).toBe(0);
    expect(at(6 * ALIGN_RELEASE + 0.5, held.lock).kind).toBe('free');
  });
  it('alignment never makes a connection: a guide target is not a pin or end', () => {
    const r = smartSnap(base({ raw: { x: 3, y: 100 }, alignPoints: [{ x: 0, y: 0 }], pins: [{ x: 0, y: 0 }] }));
    expect(r.kind).toBe('align');
    expect(r.p).toEqual({ x: 0, y: 100 });
  });
});

describe('routing posture (direction hysteresis)', () => {
  const last = { x: 0, y: 0 };
  const T = 8;
  it('undecided until a clear movement, then held near the diagonal', () => {
    expect(routePosture(last, { x: 3, y: 2 }, null, T)).toBeNull();
    const h = routePosture(last, { x: 12, y: 3 }, null, T);
    expect(h).toBe(true);
    // Wobbling across the diagonal does not flip it.
    expect(routePosture(last, { x: 30, y: 34 }, h, T)).toBe(true);
    expect(routePosture(last, { x: 20, y: 60 }, h, T)).toBe(true);
  });
  it('a clear movement along the other axis flips it; returning to the corner releases it', () => {
    expect(routePosture(last, { x: 4, y: 40 }, true, T)).toBe(false);
    expect(routePosture(last, { x: 40, y: 3 }, false, T)).toBe(true);
    expect(routePosture(last, { x: 1, y: 2 }, true, T)).toBeNull();
    // Between release and decision: kept.
    expect(routePosture(last, { x: 6, y: 1 }, true, T)).toBe(true);
  });
});

describe('cleanup of a freshly drawn path', () => {
  const P = (x: number, y: number) => ({ x, y });
  it('duplicates, zero-length segments, collinear and back-tracking points', () => {
    expect(cleanWirePath([P(0, 0), P(0, 0), P(50, 0), P(80, 0), P(80, 0), P(80, 40)], 3)).toEqual([P(0, 0), P(80, 0), P(80, 40)]);
    expect(cleanWirePath([P(0, 0), P(100, 0), P(60, 0)], 3)).toEqual([P(0, 0), P(60, 0)]);
  });
  it('a tiny accidental jog is absorbed by the next leg; the ends never move', () => {
    const drawn = [P(0, 0), P(50, 0), P(50, 1.5), P(100, 1.5), P(100, 60)];
    expect(cleanWirePath(drawn, 3)).toEqual([P(0, 0), P(100, 0), P(100, 60)]);
  });
  it('a jog the off-grid end needs is kept; intentional bends are kept', () => {
    const toOffGridPin = [P(0, 0), P(60, 0), P(60, 1.27), P(90, 1.27)];
    expect(cleanWirePath(toOffGridPin, 3)).toEqual(toOffGridPin);
    const bends = [P(0, 0), P(40, 0), P(40, 30), P(80, 30), P(80, 0)];
    expect(cleanWirePath(bends, 3)).toEqual(bends);
  });
});
