// EIM Schematic Lite v0.9.7 checks, Microsoft Edge via playwright-core: larger toolbar / status
// bar, resizable sidebar (drag, limits, reflow, remembered width, collapse), canvas following
// the sidebar without changing the drawing, and no toolbar overflow on smaller screens.
//   node v097.mjs <app url> <output folder>
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-v097';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
// V2.0.1: 1400 px keeps the automatic Interface Scale base at 1 (below 1440 px), so these
// v0.9.7 / v0.9.8 sizes are checked exactly as designed; scaled sizes are covered by ui-scale.mjs.
const ctx = await browser.newContext({ viewport: { width: 1400, height: 950 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};
const sleep = (ms) => page.waitForTimeout(ms);
const ready = async () => {
  await page.waitForFunction(() => !!window.__schematic && Object.keys(window.__schematic.getState().officialLibrary).length > 0);
  await sleep(500);
};
await page.goto(BASE);
await page.evaluate(() => localStorage.removeItem('schematic-lite:sidebar-width'));
await page.reload();
await ready();

const rect = (sel) => page.locator(sel).first().boundingBox();
const st = () => page.evaluate(() => { const s = window.__schematic.getState(); return { view: s.view, viewport: s.viewport, doc: s.doc, tool: s.tool }; });
// Tiles per row in the first open tile grid of the sidebar.
const perRow = () =>
  page.$$eval('[data-testid=sidebar] [data-testid^="sym-"]:not([data-testid^="sym-menu"])', (els) => {
    const tops = els.slice(0, 12).map((e) => Math.round(e.getBoundingClientRect().top));
    return tops.filter((t) => t === tops[0]).length;
  });

// ── Sizes ──
{
  const h = await rect('header');
  const b = await rect('[data-testid=undo]');
  const f = await rect('footer');
  const sb = await rect('[data-testid=sidebar]');
  check('toolbar 48 px high since V2.0.1 (52 in v0.9.7), buttons 38 px', Math.round(h.height) === 48 && Math.round(b.width) === 38 && Math.round(b.height) === 38, `${h.height} / ${b.width}×${b.height}`);
  check('status bar 32 px high (was 28)', Math.round(f.height) === 32, String(f.height));
  check('sidebar default width 300 px (v0.9.8)', Math.round(sb.width) === 300, String(sb.width));
  const kbd = await page.$eval('footer .kbd', (e) => parseFloat(getComputedStyle(e).fontSize));
  check('status bar shortcut keys larger (11.5 px)', kbd === 11.5, String(kbd));
  const icon = await page.$eval('[data-testid=sym-resistor_us] svg', (e) => e.getBoundingClientRect().width);
  check('component icons 60 px (v0.9.8 Standard)', Math.round(icon) === 60, String(icon));
  await page.screenshot({ path: path.join(OUT, 'layout-1500.png') });
}

// ── Drag the divider: sidebar widens, grid reflows, canvas follows, drawing unchanged ──
{
  await page.evaluate(() => {
    const s = window.__schematic.getState();
    s.setView({ zoom: 1.5, offsetX: 120, offsetY: 80 });
  });
  const before = await st();
  const cols0 = await perRow();
  const c0 = await rect('[data-testid=canvas]');
  const r = await rect('[data-testid=sidebar-resizer]');
  await page.mouse.move(r.x + r.width / 2, r.y + 200);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width / 2 + 160, r.y + 200, { steps: 8 });
  await page.mouse.up();
  await sleep(150);
  const sb = await rect('[data-testid=sidebar]');
  const c1 = await rect('[data-testid=canvas]');
  const after = await st();
  const cols1 = await perRow();
  check('dragging the divider widens the sidebar', Math.round(sb.width) === 460, String(sb.width));
  check('component grid reflows to more columns', cols1 > cols0, `${cols0} → ${cols1}`);
  check('canvas follows (narrower by the same amount), viewport updated', Math.round(c0.width - c1.width) === 160 && Math.round(after.viewport.width) === Math.round(c1.width), `${c0.width} → ${c1.width}, viewport ${after.viewport.width}`);
  check('zoom, view offset and drawing unchanged', JSON.stringify(after.view) === JSON.stringify(before.view) && JSON.stringify(after.doc) === JSON.stringify(before.doc));
  await page.screenshot({ path: path.join(OUT, 'sidebar-wide.png') });
}

// ── Limits ──
{
  const drag = async (dx) => {
    const r = await rect('[data-testid=sidebar-resizer]');
    await page.mouse.move(r.x + r.width / 2, r.y + 200);
    await page.mouse.down();
    await page.mouse.move(r.x + r.width / 2 + dx, r.y + 200, { steps: 6 });
    await page.mouse.up();
    await sleep(100);
    return Math.round((await rect('[data-testid=sidebar]')).width);
  };
  check('minimum width 200 px', (await drag(-900)) === 200);
  check('maximum width 520 px', (await drag(1200)) === 520);
  await drag(-140);
}

// ── Remembered, reset, collapse ──
{
  const w = Math.round((await rect('[data-testid=sidebar]')).width);
  await page.reload();
  await ready();
  check('width remembered after reload', Math.round((await rect('[data-testid=sidebar]')).width) === w, String(w));
  await page.click('[title="Hide library"]');
  check('collapse still works', (await page.locator('[data-testid=sidebar]').count()) === 0);
  await page.click('[title="Show library"]');
  check('expand restores the chosen width', Math.round((await rect('[data-testid=sidebar]')).width) === w);
  await page.dblclick('[data-testid=sidebar-resizer]');
  await sleep(100);
  check('double-click the divider resets to 300 px', Math.round((await rect('[data-testid=sidebar]')).width) === 300);
  await page.focus('[data-testid=sidebar-resizer]');
  await page.keyboard.press('ArrowRight');
  check('arrow keys resize the focused divider', Math.round((await rect('[data-testid=sidebar]')).width) === 316);
}

// ── Placing still lands where clicked after a resize ──
{
  await page.evaluate(() => window.__schematic.getState().setView({ zoom: 1, offsetX: 0, offsetY: 0 }));
  await page.click('[data-testid=sym-resistor_us]');
  const c = await rect('[data-testid=canvas]');
  await page.mouse.move(c.x + 300, c.y + 200);
  await page.mouse.click(c.x + 300, c.y + 200);
  await page.keyboard.press('Escape');
  const comp = (await st()).doc.components.at(-1);
  check('placing after a resize lands under the cursor', comp && comp.x === 300 && comp.y === 200, comp ? `${comp.x},${comp.y}` : 'none');
}

// ── Smaller screens: nothing in the toolbar is clipped or overflows ──
for (const [w, h] of [[1280, 800], [1024, 700], [900, 650]]) {
  await page.setViewportSize({ width: w, height: h });
  await sleep(250);
  const m = await page.evaluate(() => {
    const hd = document.querySelector('header');
    const ex = document.querySelector('[data-testid=export]').getBoundingClientRect();
    const btns = [...hd.querySelectorAll('button')].map((b) => b.getBoundingClientRect());
    return {
      over: hd.scrollWidth - hd.clientWidth,
      exportRight: ex.right,
      allIn: btns.every((r) => r.right <= window.innerWidth + 0.5 && r.width > 0),
      docOver: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  const cv = await rect('[data-testid=canvas]');
  check(`${w}×${h}: toolbar fits (no overflow, every button visible), canvas ${Math.round(cv.width)}×${Math.round(cv.height)}`, m.over <= 0 && m.docOver <= 0 && m.allIn && m.exportRight <= w, JSON.stringify(m));
  await page.screenshot({ path: path.join(OUT, `layout-${w}.png`) });
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
