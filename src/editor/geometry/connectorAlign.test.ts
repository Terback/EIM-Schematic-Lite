// V2.1.11 connector alignment: at every jumper end with a connector (female / male Dupont,
// alligator clip, bare) the visible wire leaves the REAR CENTRE of the connector body along the
// connector's axis, and a curve continues from there without a kink, offset or gap. Same result
// whatever the drawing direction, rotation or mirroring; ends that already left straight keep
// their exact previous geometry; contacts (electrical anchors) never move.
import { describe, expect, it, vi } from 'vitest';

import type { Point, WireEnd } from '../../types';
import { parseProject } from '../../persistence/serialize';
import { jumperRadius, jumperRuns } from '../renderer/jumperRender';
import { CONNECTOR_BACK, TRIM, jumperShape, roundedPath, type JumperRoute, type JumperShape } from './jumperPath';

// These checks sweep every example file (V2.2.0 added 30 large ones): allow more than the
// 5 s default on slower CI runners. The assertions are unchanged.
vi.setConfig({ testTimeout: 30_000 });

const fs: { readdirSync(p: string): string[]; readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');

const KINDS: WireEnd[] = ['female', 'male', 'clip', 'bare'];
const TOL = 0.05; // world units
// Direction is read from the sampled polyline (chords of 1/14 of a Bézier), so a curve's sampled
// direction can differ from its exact tangent by about a degree; the exact tangent is checked on
// the Bézier control points below ('smooth transition'). The old defect was several degrees.
const DEG = 2;

/** Where the path crosses the connector's rear plane (projection = BACK behind the contact). */
function rearCrossing(samples: Point[], p: Point, u: Point, back: number): { q: Point; dir: Point } | null {
  const along = (a: Point) => -((a.x - p.x) * u.x + (a.y - p.y) * u.y);
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i];
    const b = samples[i + 1];
    const pa = along(a);
    const pb = along(b);
    if (pa === pb || (pa - back) * (pb - back) > 0) continue;
    const t = (back - pa) / (pb - pa);
    const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { q, dir: { x: (b.x - a.x) / l, y: (b.y - a.y) / l } };
  }
  return null;
}

/** Off-axis distance and direction error (degrees) of the wire at the rear of the connector at `end`. */
function exitError(sh: JumperShape, pts: Point[], end: 'start' | 'end', kind: WireEnd) {
  const s = end === 'start' ? sh.samples : [...sh.samples].reverse();
  const p = end === 'start' ? pts[0] : pts[pts.length - 1];
  const u = end === 'start' ? sh.startDir : sh.endDir;
  const x = rearCrossing(s, p, u, CONNECTOR_BACK[kind]);
  if (!x) return { off: Infinity, deg: Infinity };
  const off = Math.abs(-(x.q.x - p.x) * u.y + (x.q.y - p.y) * u.x);
  // The wire leaves along −u (away from the contact).
  const cos = -(x.dir.x * u.x + x.dir.y * u.y);
  return { off, deg: (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI };
}

/**
 * Curves, exactly: the path is M c L rear C k1 … (start) / … C k2 rear L c (end). The rear point
 * must lie on the axis and the adjacent control point on the axis behind it (tangent = axis).
 */
function curveEndExact(sh: JumperShape, pts: Point[], end: 'start' | 'end'): { off: number; tangent: number } {
  const num = '(-?[\\d.]+)';
  const m =
    end === 'start'
      ? sh.d.match(new RegExp(`^M${num} ${num}L${num} ${num}C${num} ${num}`))
      : sh.d.match(new RegExp(`C-?[\\d.]+ -?[\\d.]+ ${num} ${num} ${num} ${num}L${num} ${num}$`));
  if (!m) return { off: Infinity, tangent: Infinity };
  const v = m.slice(1).map(Number);
  const p = end === 'start' ? pts[0] : pts[pts.length - 1];
  const u = end === 'start' ? sh.startDir : sh.endDir;
  const rear = end === 'start' ? { x: v[2], y: v[3] } : { x: v[2], y: v[3] };
  const ctrl = end === 'start' ? { x: v[4], y: v[5] } : { x: v[0], y: v[1] };
  const perp = (q: Point) => Math.abs(-(q.x - p.x) * u.y + (q.y - p.y) * u.x);
  const along = (q: Point) => -((q.x - p.x) * u.x + (q.y - p.y) * u.y);
  return { off: perp(rear), tangent: along(ctrl) > along(rear) ? perp(ctrl) : Infinity };
}

const shape = (points: Point[], route: JumperRoute, start: WireEnd, end: WireEnd, radius = 6) => jumperShape({ points, route, radius, start, end });

describe('the wire leaves the rear centre along the axis', () => {
  // Zoolark-like header: adjacent contacts 10 apart, leads fanning out to breadboard holes,
  // with a bend point (bow) as the examples draw them, and VEGO jacks 30 apart.
  const zoolark = [0, 10, 20, 30, 40].map((dy) => ({ x: 0, y: dy }));
  const holes = [0, 1, 2, 3, 4].map((i) => ({ x: 140 + i * 10, y: -60 }));
  for (const kind of KINDS) {
    for (const route of ['curve', 'angled', 'orthogonal'] as const) {
      it(`${kind}, ${route}: adjacent Zoolark-style leads, both ends, both directions`, () => {
        zoolark.forEach((c, i) => {
          const h = holes[i];
          const bow = { x: (c.x + h.x) / 2 + 9, y: (c.y + h.y) / 2 - 14 };
          const mid = route === 'orthogonal' ? [{ x: h.x, y: c.y }] : [bow];
          for (const pts of [[c, ...mid, h], [h, ...[...mid].reverse(), c]]) {
            const sh = shape(pts, route, kind, kind);
            for (const end of ['start', 'end'] as const) {
              const e = exitError(sh, pts, end, kind);
              expect(e.off, `${end} offset`).toBeLessThan(TOL);
              expect(e.deg, `${end} angle`).toBeLessThan(DEG);
            }
          }
        });
      });
    }
  }

  it('short first legs that used to turn inside the body (one hole, then a corner)', () => {
    for (const kind of KINDS) {
      const pts = [{ x: 0, y: 0 }, { x: 0, y: -10 }, { x: 80, y: -10 }, { x: 80, y: 0 }];
      const sh = shape(pts, 'orthogonal', kind, kind);
      for (const end of ['start', 'end'] as const) expect(exitError(sh, pts, end, kind).off).toBeLessThan(TOL);
    }
  });

  it('manual connector angles leave on their own axis too', () => {
    const pts = [{ x: 0, y: 0 }, { x: 60, y: -40 }, { x: 120, y: 0 }];
    for (const route of ['curve', 'angled'] as const) {
      const sh = jumperShape({ points: pts, route, radius: 6, start: 'female', end: 'clip', startAngle: 30, endAngle: 200 });
      expect(exitError(sh, pts, 'start', 'female').off).toBeLessThan(TOL);
      expect(exitError(sh, pts, 'end', 'clip').off).toBeLessThan(TOL);
    }
  });
});

describe('smooth transition, no gap', () => {
  it('the curve is tangent-continuous at the rear and the hidden piece reaches it', () => {
    const pts = [{ x: 0, y: 0 }, { x: 50, y: -45 }, { x: 140, y: -60 }];
    for (const kind of KINDS) {
      const sh = shape(pts, 'curve', kind, kind);
      // d = M c L rear C …: the first Bézier starts exactly at the rear centre, its first control
      // point lies on the axis behind it (no kink), and the hidden piece starts inside the body.
      const m = sh.d.match(/^M(-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)C(-?[\d.]+) (-?[\d.]+)/)!;
      const [cx, cy, rx, ry, k1x, k1y] = m.slice(1).map(Number);
      const u = sh.startDir;
      const rear = { x: -u.x * CONNECTOR_BACK[kind], y: -u.y * CONNECTOR_BACK[kind] };
      expect(Math.hypot(rx - rear.x, ry - rear.y)).toBeLessThan(0.01);
      expect(Math.hypot(cx + u.x * TRIM[kind], cy + u.y * TRIM[kind])).toBeLessThan(0.01);
      const cross = (k1x - rx) * u.y - (k1y - ry) * u.x;
      expect(Math.abs(cross)).toBeLessThan(0.02);
      expect((k1x - rx) * -u.x + (k1y - ry) * -u.y).toBeGreaterThan(0);
    }
  });
});

describe('invariance', () => {
  const pts = [{ x: 10, y: 20 }, { x: 70, y: -25 }, { x: 160, y: -40 }];
  const rot = (p: Point): Point => ({ x: -p.y, y: p.x }); // 90°
  const mir = (p: Point): Point => ({ x: -p.x, y: p.y });
  const sameGeom = (a: Point[], b: Point[]) => a.length === b.length && a.every((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y) < 1e-6);
  for (const route of ['curve', 'angled', 'orthogonal'] as const) {
    const P = route === 'orthogonal' ? [pts[0], { x: 160, y: 20 }, pts[2]] : pts;
    it(`${route}: reversing the drawing direction gives the same wire`, () => {
      const a = shape(P, route, 'female', 'clip').samples;
      const b = shape([...P].reverse(), route, 'clip', 'female').samples;
      expect(sameGeom(a, [...b].reverse())).toBe(true);
    });
    it(`${route}: rotation and mirroring transform the wire exactly`, () => {
      for (const t of [rot, mir, (p: Point) => rot(rot(mir(p)))]) {
        const a = shape(P, route, 'male', 'female').samples.map(t);
        const b = shape(P.map(t), route, 'male', 'female').samples;
        expect(sameGeom(a, b)).toBe(true);
      }
    });
  }
});

describe('compatibility', () => {
  it('ends that already left straight keep their exact previous path', () => {
    const pts = [{ x: 0, y: 0 }, { x: 0, y: -60 }, { x: 90, y: -60 }, { x: 90, y: 0 }];
    for (const kind of KINDS) expect(shape(pts, 'orthogonal', kind, kind).d).toBe(roundedPath(pts, 6, TRIM[kind], TRIM[kind]));
    expect(shape(pts, 'orthogonal', 'none', 'none').d).toBe(roundedPath(pts, 6, 0, 0));
  });
  it('wires without connectors are unchanged (curve and polyline)', () => {
    const pts = [{ x: 0, y: 0 }, { x: 50, y: -45 }, { x: 140, y: -60 }];
    const sh = shape(pts, 'curve', 'none', 'none');
    expect(sh.d.startsWith('M0 0C')).toBe(true);
    expect(sh.d.endsWith(' 140 -60')).toBe(true);
  });
  it('the contacts (electrical anchors) are never moved: connector directions only', () => {
    const pts = [{ x: 0, y: 0 }, { x: 50, y: -45 }, { x: 140, y: -60 }];
    const sh = shape(pts, 'curve', 'clip', 'female');
    expect(pts).toEqual([{ x: 0, y: 0 }, { x: 50, y: -45 }, { x: 140, y: -60 }]);
    expect(Math.hypot(sh.startDir.x, sh.startDir.y)).toBeCloseTo(1);
  });
});

describe('every connector end in the bundled projects', () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of fs.readdirSync(dir)) {
      if (name.endsWith('.schematic.json')) files.push(`${dir}/${name}`);
      else if (!name.includes('.')) walk(`${dir}/${name}`);
    }
  };
  for (const d of ['examples', 'review/v0.9.3', 'review/v0.9.4', 'e2e/fixtures']) walk(d);
  it('leaves its connector rear centre along the axis (or is fully covered by it)', () => {
    let ends = 0;
    const bad: string[] = [];
    for (const f of files) {
      const doc = parseProject(fs.readFileSync(f, 'utf8')).doc;
      for (const r of jumperRuns(doc.wires)) {
        const sh = jumperShape({ points: r.points, route: r.route ?? 'orthogonal', radius: jumperRadius(r.wires[0]), start: r.start ?? 'none', end: r.end ?? 'none', startAngle: r.startAngle, endAngle: r.endAngle });
        for (const end of ['start', 'end'] as const) {
          const kind = r[end];
          if (!kind || kind === 'none') continue;
          ends++;
          if (r.route === 'curve') {
            const c = curveEndExact(sh, r.points, end);
            if (!(c.off < TOL && c.tangent < 0.02)) bad.push(`${f} curve ${kind} rear off ${c.off.toFixed(2)} tangent off ${c.tangent.toFixed(2)}`);
            continue;
          }
          const e = exitError(sh, r.points, end, kind);
          // A wire shorter than its two connectors is entirely covered: nothing visible to align.
          const total = r.points.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - r.points[i].x, p.y - r.points[i].y), 0);
          if (e.off === Infinity && total <= CONNECTOR_BACK[r.start ?? 'none'] + CONNECTOR_BACK[r.end ?? 'none']) continue;
          if (!(e.off < TOL && e.deg < DEG)) bad.push(`${f} ${r.route ?? 'orth'} ${kind} off ${e.off.toFixed(2)} ${e.deg.toFixed(1)}°`);
        }
      }
    }
    expect(bad).toEqual([]);
    expect(ends).toBeGreaterThan(300);
  });
});
