import { describe, expect, it } from 'vitest';
import { pinAlign, pinGuides } from './pinGuides';

describe('pinAlign', () => {
  const targets = [
    { x: 100, y: 50 },
    { x: 100, y: 70 },
  ];
  it('snaps a moving pin onto a target row across a gap', () => {
    const r = pinAlign([{ x: 300, y: 53 }], targets, 6);
    expect(r.d).toEqual({ x: 0, y: -3 });
    expect(r.lock).toEqual({ y: 50 });
    expect(r.guides).toEqual([{ axis: 'y', value: 50, from: { x: 100, y: 50 }, to: { x: 300, y: 50 } }]);
  });
  it('does nothing outside the tolerance', () => {
    const r = pinAlign([{ x: 300, y: 60 }], targets, 6);
    expect(r.d).toEqual({ x: 0, y: 0 });
    expect(r.guides).toEqual([]);
  });
  it('uses any moving pin (smallest offset wins)', () => {
    const r = pinAlign([{ x: 300, y: 40 }, { x: 300, y: 68 }], targets, 6);
    expect(r.d.y).toBe(2);
  });
  it('holds a locked row instead of jumping to a nearer pin', () => {
    const near = [{ x: 0, y: 50 }, { x: 0, y: 58 }];
    // 57 is 1 from 58 but the lock on 50 is within 1.5 × 6.
    const r = pinAlign([{ x: 300, y: 57 }], near, 6, { y: 50 });
    expect(r.d.y).toBe(-7);
    const free = pinAlign([{ x: 300, y: 57 }], near, 6);
    expect(free.d.y).toBe(1);
  });
  it('tol 0 only reports exact alignment (Grid Snap on)', () => {
    expect(pinAlign([{ x: 300, y: 53 }], targets, 0).d).toEqual({ x: 0, y: 0 });
    expect(pinAlign([{ x: 300, y: 50 }], targets, 0).guides).toHaveLength(1);
  });
  it('aligns both axes independently', () => {
    const r = pinAlign([{ x: 98, y: 200 }], targets, 6);
    expect(r.d).toEqual({ x: 2, y: 0 });
    expect(r.guides[0]).toMatchObject({ axis: 'x', value: 100, from: { x: 100, y: 50 }, to: { x: 100, y: 200 } });
  });
});

describe('pinGuides', () => {
  it('draws no guide for pins that only touch', () => {
    expect(pinGuides([{ x: 100, y: 50 }], [{ x: 100, y: 50 }])).toEqual([]);
  });
});
