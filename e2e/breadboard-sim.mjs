// EIM Schematic Lite V2 Milestone 6: breadboard circuits in the browser (Microsoft Edge via
// playwright-core). Optional and self-contained, like sim.mjs: install with `npm install` in e2e/.
//   1. start the app:  npm run dev -- --port 4317
//   2. run:            cd e2e && npm run breadboard-sim
// usage: node breadboard-sim.mjs <baseUrl> <outputDir>
// The seven schematic / breadboard pairs of examples/v2/29–35 give the same readings in the app;
// MEGO / VEGO / Zoolark and the slide switch on the board; moving the board (assembly) and a part
// (connectivity change), undo / redo, save / reopen, exports unchanged while simulating.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output/breadboard-sim';
const EXAMPLES = new URL('../examples/v2/', import.meta.url);
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
await ctx.addInitScript(() => {
  delete window.showOpenFilePicker;
  delete window.showSaveFilePicker;
});
const page = await ctx.newPage();
const errors = [];
page.on('dialog', (d) => d.accept());
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};

await page.goto(BASE);
await page.waitForFunction(() => Object.keys(window.__schematic.getState().officialLibrary).length > 0);
await page.waitForTimeout(500);
const box = await page.locator('[data-testid=canvas]').boundingBox();

async function load(name) {
  const file = JSON.parse(fs.readFileSync(new URL(`${name}.schematic.json`, EXAMPLES), 'utf8'));
  await page.evaluate((f) => {
    const { components, wires, junctions, texts, shapes, symbols, probes, simSetup } = f;
    const s = window.__schematic.getState();
    s.loadDocument({ components, wires, junctions, texts, shapes: shapes ?? [], symbols: symbols ?? {}, ...(probes ? { probes } : {}), ...(simSetup ? { simSetup } : {}) });
  }, file);
  await page.waitForTimeout(150);
  await page.keyboard.press('Home');
  await page.waitForTimeout(300);
}
const scr = async (x, y) => {
  const v = await page.evaluate(() => window.__schematic.getState().view);
  return { x: box.x + x * v.zoom + v.offsetX, y: box.y + y * v.zoom + v.offsetY };
};
const comp = (ref) => page.evaluate((r) => window.__schematic.getState().doc.components.find((x) => x.ref === r), ref);
const state = () =>
  page.evaluate(() => {
    const s = window.__schematic.getState();
    return { doc: JSON.stringify(s.doc), past: s.past.length };
  });
const sceneHtml = () => page.evaluate(() => document.querySelector('[data-testid=canvas] > g > g:nth-of-type(1)')?.innerHTML ?? '');
const running = () => page.evaluate(() => !!document.querySelector('[data-testid=sim-panel]'));
const run = () => page.click('[data-testid=sim-run]');
const stopSim = async () => {
  if (await running()) await run();
  await page.waitForTimeout(150);
};
const instValue = (ref) => page.locator(`[data-testid=inst-control][data-part="${ref}"] [data-testid=inst-value]`).textContent().catch(() => null);
const SI = { f: 1e-15, p: 1e-12, n: 1e-9, 'µ': 1e-6, m: 1e-3, '': 1, k: 1e3, M: 1e6 };
const parseSi = (t) => {
  const m = /^\s*(-?[\d.]+)\s*([fpnµmkM]?)[A-Za-zΩ]+/.exec(t ?? '');
  return m ? +m[1] * SI[m[2]] : NaN;
};
/** Probe label → reading text, from the panel. */
const probeTexts = () =>
  page.evaluate(() => {
    const s = window.__schematic.getState();
    return Object.fromEntries((s.doc.probes ?? []).map((p) => [p.label, document.querySelector(`[data-testid=probe-row][data-probe="${p.id}"] [data-testid=probe-value]`)?.textContent ?? null]));
  });
const waitFor = async (fn, ms = 5000) => {
  const t0 = Date.now();
  let v;
  while (Date.now() - t0 < ms) {
    v = await fn();
    if (v.ok) return v;
    await page.waitForTimeout(100);
  }
  return v;
};
const waitProbe = (label, re, ms) => waitFor(async () => {
  const v = (await probeTexts())[label];
  return { ok: v !== null && v !== undefined && re.test(v), v };
}, ms);
const waitInst = (ref, re, ms) => waitFor(async () => {
  const v = await instValue(ref);
  return { ok: v !== null && re.test(v), v };
}, ms);
const diagCodes = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=sim-diagnostic]')].map((d) => d.getAttribute('data-code')));
const waitDone = async (ms = 20000) => {
  try {
    await page.waitForFunction(() => document.querySelector('[data-testid=wave-status]')?.getAttribute('data-state') === 'done', null, { timeout: ms });
    return true;
  } catch {
    return false;
  }
};
const key = async (k) => {
  if (!/^Escape$/.test(k)) await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.press(k);
};
const unselect = () => page.evaluate(() => window.__schematic.getState().setSelection([]));
const exportSvg = async (name) => {
  await key('Control+e');
  await page.waitForSelector('[data-testid=export-go]');
  await page.click('button:text-is("SVG")');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
  const file = path.join(OUT, name);
  await dl.saveAs(file);
  return fs.readFileSync(file, 'utf8');
};
const ppRows = () =>
  page.evaluate(() => {
    const probes = window.__schematic.getState().doc.probes ?? [];
    return Object.fromEntries([...document.querySelectorAll('[data-testid=wave-row]')].map((x) => [probes.find((p) => p.id === x.getAttribute('data-probe'))?.label ?? x.getAttribute('data-probe'), x.querySelector('[data-testid=wave-pp]')?.textContent ?? '']));
  });
const BAD = new Set(['sim-floating', 'sim-unsupported', 'sim-error', 'sim-short-circuit']);

// ── 1. Every pair: same readings in the app ──
const PAIRS = ['29-divider', '30-led-switch', '31-potentiometer', '32-rc-charging', '33-zoolark-low-pass', '34-bjt-switch', '35-555-astable'];
for (const name of PAIRS) {
  const got = {};
  for (const kind of ['schematic', 'breadboard']) {
    await stopSim();
    await load(`${name}-${kind}`);
    const tran = await page.evaluate(() => window.__schematic.getState().doc.simSetup?.analysis === 'tran');
    await run();
    if (tran) {
      await waitDone();
      await page.waitForTimeout(200);
      // Zoolark's session rows are named after the component id: compare them by channel.
      got[kind] = Object.fromEntries(Object.entries(await ppRows()).map(([k, v]) => [k.replace(/^scope:.*:(ch\d)$/, 'scope $1'), v]));
    } else {
      await waitFor(async () => {
        const t = await probeTexts();
        return { ok: Object.values(t).every((v) => v && /\d/.test(v)), v: t };
      });
      got[kind] = { ...(await probeTexts()) };
      for (const ref of ['U1', 'M1']) {
        const v = await instValue(ref);
        if (v) got[kind][`inst ${ref}`] = v;
      }
    }
    got[`${kind} problems`] = (await diagCodes()).filter((c) => BAD.has(c));
    if (kind === 'breadboard') await page.screenshot({ path: `${OUT}/${name}-breadboard.png` });
  }
  const a = got.schematic;
  const b = got.breadboard;
  const keys = Object.keys(a);
  const same = keys.length > 0 && keys.length === Object.keys(b).length && keys.every((k) => {
    if (a[k] === b[k]) return true;
    const x = parseSi(a[k]);
    const y = parseSi(b[k]);
    return Number.isFinite(x) && Math.abs(x - y) <= 5e-3 * Math.abs(x) + 1e-12;
  });
  check(`${name}: breadboard = schematic in the app`, same, `${JSON.stringify(a)} | ${JSON.stringify(b)}`);
  check(`${name}: no connection / model problems`, got['schematic problems'].length === 0 && got['breadboard problems'].length === 0, JSON.stringify([got['schematic problems'], got['breadboard problems']]));
}
await stopSim();

// ── 2. Divider on the board: MEGO, exports, moving the board, moving a part ──
await load('29-divider-breadboard');
const scene0 = await sceneHtml();
const svg0 = await exportSvg('29-design.svg');
const before = await state();
await run();
let r = await waitProbe('Vout', /^6\.000 V$/);
check('divider on the board: Vout 6.000 V', r.ok, r.v);
check('Run changes neither the document nor history', JSON.stringify(await state()) === JSON.stringify(before));
check('export while simulating = Design Mode export (byte for byte)', (await exportSvg('29-running.svg')) === svg0);
{
  // MEGO's ON/OFF button, MEGO rotated 90° on the rails: local (−99.6, 41.36) → world (+41.36, +99.6).
  const u1 = await comp('U1');
  const docBefore = await state();
  const p = await scr(u1.x + 41.36, u1.y + 99.6);
  await page.mouse.click(p.x, p.y);
  r = await waitInst('U1', /^Off$/);
  check('ON/OFF on the installed MEGO switches it off', r.ok, r.v);
  const off = await probeTexts();
  check('… the board circuit goes dead', !/^6\.000/.test(off.Vout ?? ''), JSON.stringify(off));
  check('… power is runtime only', (await state()).doc === docBefore.doc);
  await page.mouse.click(p.x, p.y);
  r = await waitProbe('Vout', /^6\.000 V$/);
  check('on again: 6.000 V', r.ok, r.v);
  const past0 = (await state()).past;
  await page.click('[data-testid=mego-up]');
  r = await waitProbe('Vout', /^6\.067 V$/);
  check('MEGO +0.1 V → Vout 6.067 V (live, undoable edit)', r.ok && (await state()).past === past0 + 1, r.v);
  await key('Control+z');
  r = await waitProbe('Vout', /^6\.000 V$/);
  check('undo → 6.000 V', r.ok, r.v);
}
{
  // Drag the board by an empty hole: the whole assembly (parts, MEGO, jumpers) moves with it.
  const bb = await comp('BB1');
  const r1 = await comp('R1');
  const u1 = await comp('U1');
  const w0 = await page.evaluate(() => window.__schematic.getState().doc.wires[0]);
  const from = await scr(bb.x + 120, bb.y - 30); // hole H27: empty
  const to = await scr(bb.x + 220, bb.y + 20);
  await unselect();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const bb2 = await comp('BB1');
  const dx = bb2.x - bb.x;
  const dy = bb2.y - bb.y;
  const r1b = await comp('R1');
  const u1b = await comp('U1');
  const w1 = await page.evaluate(() => window.__schematic.getState().doc.wires[0]);
  check('dragging the board moves it', dx === 100 && dy === 50, `${dx}, ${dy}`);
  check('… with its parts, MEGO and jumpers (assembly)', r1b.x - r1.x === dx && r1b.y - r1.y === dy && u1b.x - u1.x === dx && w1.a.x - w0.a.x === dx && w1.a.y - w0.a.y === dy);
  r = await waitProbe('Vout', /^6\.000 V$/);
  check('… and the readings are unchanged', r.ok, r.v);
  await page.screenshot({ path: `${OUT}/moved-board.png` });
  await key('Control+z');
  await page.waitForTimeout(200);
  check('undo puts the board back', (await comp('BB1')).x === bb.x);
}
{
  // Move R2 three columns to the left (a seated part keeps its holes for smaller drags): it
  // leaves column 14 and the circuit opens.
  const r2 = await comp('R2');
  await unselect();
  const from = await scr(r2.x + 8, r2.y + 3); // the lower edge of the body: the probe tags cover its top
  const to = await scr(r2.x - 22, r2.y + 3); // leftwards: the panel covers the right of the canvas
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(400);
  const moved = (await comp('R2')).x - r2.x;
  const dbg = await page.evaluate(() => { const s = window.__schematic.getState(); return { sel: s.selection, past: s.past.length }; });
  check('R2 moved by three holes (columns 11–15, still seated)', moved === -30 && (await comp('R2')).mount?.hole === 'D11', `${moved} ${JSON.stringify(dbg)} ${JSON.stringify(from)} ${JSON.stringify(to)}`);
  r = await waitInst('U1', /9\.0+ V · 0 A/);
  check('… the circuit is open: MEGO delivers 0 A', r.ok, r.v);
  await page.screenshot({ path: `${OUT}/moved-part.png` });
  await key('Control+z');
  r = await waitProbe('Vout', /^6\.000 V$/);
  check('undo → back in column 14: 6.000 V', r.ok, r.v);
  await key('Control+y');
  r = await waitInst('U1', /9\.0+ V · 0 A/);
  check('redo → open again', r.ok, r.v);
  await key('Control+z');
  r = await waitProbe('Vout', /^6\.000 V$/);
  check('undo again → 6.000 V', r.ok, r.v);
}
await stopSim();
await unselect();
check('Stop: the Design Mode scene is back', (await sceneHtml()) === scene0);

// ── 3. Slide switch on the board ──
await load('30-led-switch-breadboard');
await run();
r = await waitProbe('I(D1)', /^9\.525 mA$/);
check('LED + slide switch: 9.525 mA', r.ok, r.v);
{
  const sw = await comp('SW1');
  const past0 = (await state()).past;
  const sceneOn = await sceneHtml();
  await unselect();
  const p = await scr(sw.x, sw.y - 8);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(300);
  check('clicking the slide switch moves the knob left (document data)', (await comp('SW1')).config?.switchPosition === undefined && (await state()).past === past0 + 1, JSON.stringify((await comp('SW1')).config));
  r = await waitProbe('I(D1)', /^0(\.0+)? A$|^-?\d+(\.\d+)? [fp]A$/);
  check('… the LED goes out', r.ok, r.v);
  await unselect();
  check('… and the knob is drawn on the left', (await sceneHtml()) !== sceneOn);
  await page.screenshot({ path: `${OUT}/slide-left.png` });
  await key('Control+z');
  r = await waitProbe('I(D1)', /^9\.525 mA$/);
  check('undo → knob right, 9.525 mA', r.ok, r.v);
}
await stopSim();

// ── 4. Potentiometer + VEGO on the board ──
await load('31-potentiometer-breadboard');
await run();
r = await waitInst('M1', /^2\.893 V$/);
check('VEGO (jumpered to the wiper) reads 2.893 V', r.ok, r.v);
{
  const slider = page.locator('[data-testid=sim-control][data-part="RV1"] [data-testid=pot-slider]');
  await slider.fill('0');
  await page.waitForTimeout(300);
  r = await waitInst('M1', /^5\.000 V$/);
  check('wiper at 0 % (pin 1, + side): VEGO reads 5.000 V', r.ok, r.v);
  await key('Control+z');
  r = await waitInst('M1', /^2\.893 V$/);
  check('undo → 2.893 V', r.ok, r.v);
  const m1 = await comp('M1');
  const p = await scr(m1.x - 0.7, m1.y + 4);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(300);
  check('clicking the VEGO dial changes the measurement', (await comp('M1')).config.measurementMode !== 'V');
  await key('Control+z');
  r = await waitInst('M1', /^2\.893 V$/);
  check('undo → V, 2.893 V', r.ok, r.v);
}
await stopSim();

// ── 5. Zoolark on the board ──
await load('33-zoolark-low-pass-breadboard');
const zScene = await sceneHtml();
const zSvg = await exportSvg('33-design.svg');
await run();
check('Zoolark transient on the board finishes', await waitDone());
await page.waitForTimeout(300);
const rows = await ppRows();
check('viewer: Vin 4.000 V pp', /^4\.000 V/.test(rows.Vin ?? ''), JSON.stringify(rows));
check('Zoolark\'s screen shows the board signals (editor only)', (await sceneHtml()) !== zScene);
check('Zoolark has its panel controls', (await page.locator('[data-testid=inst-control][data-part="Z1"] [data-testid=zoolark-expand]').count()) === 1);
await page.screenshot({ path: `${OUT}/zoolark-board.png` });
check('export while simulating = Design Mode export', (await exportSvg('33-running.svg')) === zSvg);
await stopSim();

// ── 6. 555 on the board: save / reopen ──
await load('35-555-astable-breadboard');
const tScene = await sceneHtml();
const tSvg = await exportSvg('35-design.svg');
{
  const saved = JSON.parse((await state()).doc);
  const [dl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
  const file = path.join(OUT, '555-breadboard.schematic.json');
  await dl.saveAs(file);
  await page.evaluate(() => window.__schematic.getState().commit({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
  await fc.setFiles(file);
  await page.waitForTimeout(500);
  const reopened = JSON.parse((await state()).doc);
  const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
  const shape = (d) => JSON.stringify(sorted({ c: d.components.map(({ id, ref, x, y, rotation, config, mount, leads, value }) => ({ id, ref, x, y, rotation, config, mount, leads, value })), w: d.wires.map(({ attach, ...w }) => w), p: d.probes, s: d.simSetup }));
  const sa = shape(saved);
  const ra = shape(reopened);
  let at = 0;
  while (at < sa.length && sa[at] === ra[at]) at++;
  check('save / reopen keeps parts, mounts, stretched leads, jumpers, probes and analysis', sa === ra, `${sa.slice(at - 80, at + 80)} ≠ ${ra.slice(at - 80, at + 80)}`);
  await page.keyboard.press('Home');
  await page.waitForTimeout(200);
  check('reopened scene = original scene', (await sceneHtml()) === tScene);
  await run();
  check('555 on the board runs after reopening', await waitDone(30000));
  await page.waitForTimeout(300);
  const t = await ppRows();
  check('… Vc swings 3 → 6 V (pp ≈ 6 V from the empty start)', /^[56]\.\d+ V/.test(t.Vc ?? ''), JSON.stringify(t));
  await page.screenshot({ path: `${OUT}/555-board.png` });
  check('export while simulating = Design Mode export', (await exportSvg('35-running.svg')) === tSvg);
  await stopSim();
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
await browser.close();
process.exit(failed.length ? 1 : 0);
