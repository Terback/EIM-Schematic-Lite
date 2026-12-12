import { describe, expect, it } from 'vitest';
import { screenToWorld, worldToScreen, zoomAt, fitRect } from './view';
import {
  inverseOrientPoint,
  labelAnchorFor,
  mirrorX,
  mirrorY,
  orientPoint,
  readableText,
  rotateCCW,
  type Orientation,
} from './orientation';
import { orthoRoute, snapPoint, nearestPoint, distToSegment } from './snap';
import type { Rotation } from '../../types';

const ALL: Orientation[] = ([0, 90, 180, 270] as Rotation[]).flatMap((rotation) => [
  { rotation, mirror: false },
  { rotation, mirror: true },
]);

describe('view transform', () => {
  const view = { offsetX: 120, offsetY: -40, zoom: 2.5 };
  it('screen ↔ world round-trips', () => {
    const p = { x: 37, y: -12 };
    const back = screenToWorld(view, worldToScreen(view, p));
    expect(back.x).toBeCloseTo(p.x);
    expect(back.y).toBeCloseTo(p.y);
  });
  it('zoomAt keeps the world point under the mouse fixed', () => {
    const mouse = { x: 300, y: 200 };
    const before = screenToWorld(view, mouse);
    const after = screenToWorld(zoomAt(view, mouse, 1.7), mouse);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });
  it('fitRect centres the rectangle', () => {
    const v = fitRect({ x: 100, y: 100, w: 200, h: 100 }, 800, 600, 40, 10);
    const c = worldToScreen(v, { x: 200, y: 150 });
    expect(c.x).toBeCloseTo(400);
    expect(c.y).toBeCloseTo(300);
  });
});

describe('orientation', () => {
  it('rotates counter-clockwise on screen (y down)', () => {
    expect(orientPoint({ x: 10, y: 0 }, { rotation: 90, mirror: false })).toEqual({ x: 0, y: -10 });
    expect(orientPoint({ x: 10, y: 0 }, { rotation: 180, mirror: false })).toEqual({ x: -10, y: 0 });
    expect(orientPoint({ x: 10, y: 0 }, { rotation: 270, mirror: false })).toEqual({ x: 0, y: 10 });
  });
  it('four rotations are the identity', () => {
    let o: Orientation = { rotation: 0, mirror: true };
    for (let i = 0; i < 4; i++) o = rotateCCW(o);
    expect(o).toEqual({ rotation: 0, mirror: true });
  });
  it('inverse undoes orientation for all 8 orientations', () => {
    const p = { x: 30, y: -10 };
    for (const o of ALL) expect(inverseOrientPoint(orientPoint(p, o), o)).toEqual(p);
  });
  it('mirrorY flips world x, mirrorX flips world y, for every orientation', () => {
    const p = { x: 30, y: -10 };
    for (const o of ALL) {
      const q = orientPoint(p, o);
      expect(orientPoint(p, mirrorY(o))).toEqual({ x: -q.x + 0, y: q.y });
      expect(orientPoint(p, mirrorX(o))).toEqual({ x: q.x, y: -q.y + 0 });
    }
  });
  it('body text stays readable', () => {
    expect(readableText(false, 'start', { rotation: 0, mirror: false })).toEqual({ angle: 0, anchor: 'start' });
    expect(readableText(false, 'start', { rotation: 180, mirror: false })).toEqual({ angle: 0, anchor: 'end' });
    expect(readableText(false, 'start', { rotation: 90, mirror: false })).toEqual({ angle: -90, anchor: 'start' });
    expect(readableText(false, 'start', { rotation: 270, mirror: false })).toEqual({ angle: -90, anchor: 'end' });
    expect(readableText(false, 'start', { rotation: 0, mirror: true })).toEqual({ angle: 0, anchor: 'end' });
  });
  it('labels anchor away from the body', () => {
    expect(labelAnchorFor({ x: -15, y: 0 })).toBe('end');
    expect(labelAnchorFor({ x: 15, y: 0 })).toBe('start');
    expect(labelAnchorFor({ x: 0, y: -13 })).toBe('middle');
  });
});

describe('snapping & routing', () => {
  it('snaps to grid', () => {
    expect(snapPoint({ x: 14, y: -16 }, 10)).toEqual({ x: 10, y: -20 });
    expect(snapPoint({ x: 14, y: -16 }, 10, false)).toEqual({ x: 14, y: -16 });
  });
  it('finds the nearest anchor within radius', () => {
    const c = [{ x: 0, y: 0 }, { x: 10, y: 0 }];
    expect(nearestPoint({ x: 8, y: 1 }, c, 5)).toEqual({ x: 10, y: 0 });
    expect(nearestPoint({ x: 50, y: 50 }, c, 5)).toBeNull();
  });
  it('routes orthogonally with one elbow', () => {
    expect(orthoRoute({ x: 0, y: 0 }, { x: 50, y: 30 }, true)).toEqual([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 30 }]);
    expect(orthoRoute({ x: 0, y: 0 }, { x: 50, y: 30 }, false)).toEqual([{ x: 0, y: 0 }, { x: 0, y: 30 }, { x: 50, y: 30 }]);
    expect(orthoRoute({ x: 0, y: 0 }, { x: 50, y: 0 }, false)).toHaveLength(2);
  });
  it('distance to segment', () => {
    expect(distToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);
    expect(distToSegment({ x: -4, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
  });
});
