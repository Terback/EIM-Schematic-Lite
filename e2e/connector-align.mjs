// V2.1.11 connector alignment, measured on the rendered canvas: at every jumper end with a
// connector (female / male Dupont, alligator clip) the visible wire must leave the REAR CENTRE of
// the connector along its axis. Bench: adjacent Zoolark header pins and the three VEGO jacks wired
// to breadboard holes with Auto connector ends, curved (with a bend point) and orthogonal, drawn
// in both directions; repeated with the instruments rotated and mirrored and at three zoom levels.
// Contacts (wire ends) must not move. Close-up screenshots go to the output folder.
// usage: node e2e/connector-align.mjs <base url> <out dir>
import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const BASE = process.argv[2] ?? 'http://localhost:4173/EIM-Schematic-Lite/';
const OUT = process.argv[3] ?? 'e2e-out/connector-align';
fs.mkdirSync(OUT, { recursive: true });
let pass = 0;
let fail = 0;
const check = (name, ok, extra = '') => {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`);
};

const BACK = { bare: 5.5, male: 19, female: 16, clip: 24 };
const OFF_TOL = 0.15; // world units (path sampled by the browser)
const DEG_TOL = 1.5; // degrees, tangent at the rear (extrapolated from two chords)

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
await ctx.addInitScript(() => {
  if (!sessionStorage.getItem('ca-test')) {
    localStorage.clear();
    sessionStorage.setItem('ca-test', '1');
  }
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('dialog', (d) => d.accept());
await page.goto(BASE);
await page.waitForFunction(() => Object.values(window.__schematic?.getState().officialLibrary ?? {}).some((s) => s.library === 'eim'), null, { timeout: 30000 });
await page.waitForTimeout(800);
const box = await page.locator('[data-testid=canvas]').boundingBox();

/** Builds the bench with the given instrument orientation, route and drawing direction. */
const bench = (opts) =>
  page.evaluate((o) => {
    const s = window.__schematic.getState();
    const lib = Object.values(s.officialLibrary);
    const by = (t) => lib.find((x) => x.instrument?.type === t && !x.id.includes('--')).id;
    const comp = (id, symbolId, x, y, ref, rotation = 0, mirror = false) => ({ id, symbolId, name: symbolId, ref, value: '', x, y, rotation, mirror, showRef: true, showValue: false });
    const comps = [comp('bb', 'bb-half-400', 0, 0, 'BB1'), comp('vego', by('vego'), 120, -330, 'U1', o.rot, o.mirror), comp('zl', by('zoolark'), -560, -60, 'U2', o.rot, o.mirror)];
    const doc0 = { ...s.doc, components: comps, wires: [], junctions: [], texts: [], shapes: [], symbols: {} };
    s.commit(doc0);
    const st = window.__schematic.getState();
    const world = (cid, pid) => {
      const c = st.doc.components.find((x) => x.id === cid);
      const sym = st.getSym(c.symbolId);
      const p = sym.pins.find((x) => x.id === pid);
      // orient: mirror (x → −x), then CCW rotation in screen y-down
      let x = o.mirror ? -p.x : p.x;
      let y = p.y;
      for (let r = 0; r < o.rot; r += 90) [x, y] = [y, -x];
      return { x: c.x + x, y: c.y + y };
    };
    const bbSym = st.getSym('bb-half-400');
    const hole = (id) => {
      const p = bbSym.pins.find((x) => x.id === id);
      return { x: p.x, y: p.y };
    };
    // Five adjacent Zoolark header contacts (sorted, nearest neighbours), three VEGO jacks.
    const zl = st.getSym(by('zoolark')).pins.slice().sort((a, b) => a.y - b.y || a.x - b.x);
    const zlPins = zl.slice(0, 5).map((p) => p.id);
    const vegoPins = ['left-terminal', 'center-terminal', 'right-terminal'].filter((id) => st.getSym(by('vego')).pins.some((p) => p.id === id));
    const runs = [];
    zlPins.forEach((pid, i) => runs.push([world('zl', pid), hole(`A${3 + i}`)]));
    vegoPins.forEach((pid, i) => runs.push([world('vego', pid), hole(`J${10 + i * 2}`)]));
    runs.push([hole('C20'), hole('H24')]);
    const wires = runs.map(([p, q], i) => {
      const [a, b] = o.reverse ? [q, p] : [p, q];
      const mid = { x: Math.round((a.x + b.x) / 2 / 10) * 10 + 20, y: Math.round((a.y + b.y) / 2 / 10) * 10 - 30 };
      const w = { id: `j${i}`, a, b, style: 'jumper', color: ['#dc2626', '#111111', '#16a34a', '#f2c94c', '#27c7d9'][i % 5], autoEnds: true };
      if (o.route === 'curve') return { ...w, route: 'curve', via: [mid] };
      return w;
    });
    // First leg shorter than the connector (10 units, then a turn), as in the bundled examples.
    const h1 = hole('C25');
    const h2 = hole('H26');
    const corner = { x: h2.x, y: h1.y };
    const [s1, s2] = o.reverse ? [h2, h1] : [h1, h2];
    const c1 = o.reverse ? { x: h1.x, y: h2.y } : corner;
    if (o.route === 'curve') wires.push({ id: 'short', a: s1, b: s2, style: 'jumper', color: '#8b5a2b', route: 'curve', via: [c1], autoEnds: true });
    else wires.push({ id: 'short-1', a: s1, b: c1, style: 'jumper', color: '#8b5a2b', autoEnds: true }, { id: 'short-2', a: c1, b: s2, style: 'jumper', color: '#8b5a2b', autoEnds: true });
    st.commit({ ...st.doc, wires });
    return { zlPins, vegoPins, ends: wires.flatMap((w) => [w.a, w.b]) };
  }, opts);

/** Measures every connector in the rendered scene: offset of the wire at the rear plane and its angle. */
const measure = () =>
  page.evaluate(
    ([BACK]) => {
      const st = window.__schematic.getState();
      const out = [];
      for (const g of document.querySelectorAll('[data-testid=canvas] g[data-id]')) {
        const w = st.doc.wires.find((x) => x.id === g.getAttribute('data-id'));
        if (!w || w.style !== 'jumper') continue;
        const path = g.querySelector('path');
        const L = path.getTotalLength();
        const pts = [];
        const N = Math.ceil(L * 8);
        for (let i = 0; i <= N; i++) pts.push(path.getPointAtLength((L * i) / N));
        const caps = [...g.querySelectorAll(':scope > g[transform]')];
        for (const cg of caps) {
          const m = cg.getAttribute('transform').match(/translate\(([-\d.]+) ([-\d.]+)\) rotate\(([-\d.]+)\)/);
          const p = { x: +m[1], y: +m[2] };
          const a = (+m[3] * Math.PI) / 180;
          const u = { x: Math.cos(a), y: Math.sin(a) };
          const same = (q) => Math.abs(q.x - p.x) < 0.01 && Math.abs(q.y - p.y) < 0.01;
          // A run is drawn under its first wire's id: the cap belongs to whichever wire ends here.
          const own = st.doc.wires.find((x) => x.style === 'jumper' && (same(x.a) || same(x.b)));
          const kind = own ? (same(own.a) ? own.capA : own.capB) : null;
          if (!kind || !BACK[kind]) {
            out.push({ id: w.id, kind, bad: 'contact moved or unknown connector' });
            continue;
          }
          const back = BACK[kind];
          const along = (q) => -((q.x - p.x) * u.x + (q.y - p.y) * u.y);
          const perp = (q) => -(q.x - p.x) * u.y + (q.y - p.y) * u.x;
          // Walk from the end nearest this contact.
          const seq = Math.hypot(pts[0].x - p.x, pts[0].y - p.y) < Math.hypot(pts[pts.length - 1].x - p.x, pts[pts.length - 1].y - p.y) ? pts : pts.slice().reverse();
          let hit = null;
          for (let i = 0; i < seq.length - 1; i++) {
            const pa = along(seq[i]);
            const pb = along(seq[i + 1]);
            if (pa === pb || (pa - back) * (pb - back) > 0) continue;
            const t = (back - pa) / (pb - pa);
            hit = { x: seq[i].x + (seq[i + 1].x - seq[i].x) * t, y: seq[i].y + (seq[i + 1].y - seq[i].y) * t, i };
            break;
          }
          if (!hit) {
            out.push({ id: w.id, kind, bad: 'the wire never reaches the rear of the connector' });
            continue;
          }
          // Tangent at the rear plane: signed chord angles over h and 2h behind it, extrapolated
          // (2·a(h) − a(2h)) so a bend that starts right at the rear does not read as a kink.
          const chordAngle = (h) => {
            let j = hit.i + 1;
            while (j < seq.length - 1 && Math.hypot(seq[j].x - hit.x, seq[j].y - hit.y) < h) j++;
            const d = { x: seq[j].x - hit.x, y: seq[j].y - hit.y };
            // angle between d and −u
            return Math.atan2(-(d.x * -u.y - d.y * -u.x), d.x * -u.x + d.y * -u.y);
          };
          const deg = Math.abs(2 * chordAngle(1) - chordAngle(2)) * (180 / Math.PI);
          out.push({ id: w.id, kind, off: Math.abs(perp(hit)), deg });
        }
      }
      return out;
    },
    [BACK],
  );

const zoomTo = (p, z) =>
  page.evaluate(([p, z, w, h]) => window.__schematic.getState().setView({ zoom: z, offsetX: w / 2 - p.x * z, offsetY: h / 2 - p.y * z }), [p, z, box.width, box.height]);
const shot = async (name, w = 520, h = 360) => {
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), clip: { x: box.x + box.width / 2 - w / 2, y: box.y + box.height / 2 - h / 2, width: w, height: h } });
};

for (const route of ['curve', 'orthogonal']) {
  for (const [rot, mirror] of [
    [0, false],
    [90, false],
    [0, true],
    [270, true],
  ]) {
    for (const reverse of [false, true]) {
      const label = `${route} rot ${rot}${mirror ? ' mirrored' : ''} ${reverse ? 'reversed' : 'forward'}`;
      const b = await bench({ route, rot, mirror, reverse });
      await page.waitForTimeout(150);
      const m = await measure();
      const kinds = new Set(m.map((x) => x.kind));
      const bad = m.filter((x) => x.bad || !(x.off < OFF_TOL) || !(x.deg < DEG_TOL));
      const worst = m.reduce((a, x) => ({ off: Math.max(a.off, x.off ?? Infinity), deg: Math.max(a.deg, x.deg ?? Infinity) }), { off: 0, deg: 0 });
      check(
        `${label}: ${m.length} connectors leave from the rear centre along the axis`,
        bad.length === 0 && m.length === 2 * (b.zlPins.length + b.vegoPins.length + 2) && kinds.has('female') && kinds.has('male') && kinds.has('clip'),
        bad.length ? JSON.stringify(bad.slice(0, 3)) : `worst off ${worst.off.toFixed(3)}, ${worst.deg.toFixed(2)}°`,
      );
      const ends = await page.evaluate(() => window.__schematic.getState().doc.wires.flatMap((w) => [w.a, w.b]));
      check(`${label}: contacts unchanged`, JSON.stringify(ends) === JSON.stringify(b.ends));
      if (rot === 0 && !mirror && !reverse) {
        // Close-ups: Zoolark header, VEGO jacks, breadboard holes, at three zoom levels.
        const st = await page.evaluate(() => window.__schematic.getState().doc.wires.map((w) => ({ a: w.a, b: w.b })));
        const zl = { x: st[2].a.x + 20, y: st[2].a.y };
        const vego = { x: st[6].a.x, y: st[6].a.y + 20 };
        const holes = { x: st[2].b.x, y: st[2].b.y + 10 };
        const short = { x: st[9].a.x + 5, y: st[9].a.y };
        for (const z of [1, 3, 6]) {
          await zoomTo(zl, z);
          await shot(`${route}-zoolark-z${z}`);
          await zoomTo(vego, z);
          await shot(`${route}-vego-z${z}`);
          await zoomTo(holes, z);
          await shot(`${route}-holes-z${z}`);
          await zoomTo(short, z);
          await shot(`${route}-short-leg-z${z}`);
          const mz = await measure();
          check(`${route} zoom ${z}: geometry identical at every zoom`, JSON.stringify(mz) === JSON.stringify(m));
        }
        await page.evaluate(([w, h]) => window.__schematic.getState().setView({ zoom: 1, offsetX: w / 2 + 200, offsetY: h / 2 + 150 }), [box.width, box.height]);
        await shot(`${route}-bench`, box.width - 40, box.height - 40);
      }
    }
  }
}

check('no page errors', errors.length === 0, errors.join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
