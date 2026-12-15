import { describe, expect, it } from 'vitest';
import { guidesFor, moveGuides, resizeSnap } from './objectGuides';

const R = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

describe('object smart guides', () => {
  it('snaps an edge / centre within tolerance and reports the guide', () => {
    const r = moveGuides(R(103, 200, 40, 20), [R(100, 0, 60, 30)], 6);
    expect(r.d.x).toBe(-3);
    expect(r.guides.some((g) => !g.kind && g.value === 100)).toBe(true);
    const c = moveGuides(R(112, 200, 40, 20), [R(100, 0, 60, 30)], 6); // centres 132 vs 130
    expect(c.d.x).toBe(-2);
  });
  it('nothing near: no move, no guides', () => {
    const r = moveGuides(R(300, 300, 10, 10), [R(0, 0, 10, 10)], 6);
    expect(r.d).toEqual({ x: 0, y: 0 });
    expect(r.guides).toEqual([]);
  });
  it('equal spacing: snaps into the middle of two neighbours and after a pair', () => {
    const others = [R(0, 0, 20, 20), R(100, 0, 20, 20)];
    const mid = moveGuides(R(52, 300, 20, 20), others, 6); // y far away: no band → no spacing
    expect(mid.d.x).not.toBe(-2);
    const m = moveGuides(R(52, 0, 20, 20), others, 6);
    expect(m.d.x).toBe(-2); // gaps 30 / 30
    expect(m.guides.filter((g) => g.kind === 'gap')).toHaveLength(2);
    const after = moveGuides(R(147, 0, 20, 20), [R(0, 0, 20, 20), R(50, 0, 20, 20), R(100, 0, 20, 20)], 6);
    expect(after.d.x).toBe(3); // gap 30 after the third
  });
  it('lock keeps the previous snap within 1.5 × tolerance (no flicker)', () => {
    const others = [R(100, 0, 60, 30)];
    const a = moveGuides(R(103, 200, 40, 20), others, 6);
    const b = moveGuides(R(108, 200, 40, 20), others, 6, a.lock);
    expect(b.d.x).toBe(-8);
  });
  it('resize: edges and equal size', () => {
    expect(resizeSnap(97, 0, 'x', [R(200, 0, 100, 10)], 6)).toMatchObject({ v: 100 });
    expect(resizeSnap(33, 0, 'x', [R(500, 0, 30, 10)], 6)).toMatchObject({ v: 30, size: { w: 30 } });
    expect(guidesFor(R(0, 0, 10, 10), [R(0, 50, 30, 30)]).some((g) => g.value === 0)).toBe(true);
  });
});
