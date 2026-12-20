// EIM Schematic Lite v0.9.8 checks, Microsoft Edge via playwright-core: library readability
// (tile / text sizes, three columns at the default width, reflow, two-line names), the Library
// Display Size setting (remembered), saved widths kept, and nothing outside the library changed.
//   node v098.mjs <app url> <output folder>
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-v098';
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
await page.evaluate(() => {
  localStorage.removeItem('schematic-lite:sidebar-width');
  localStorage.removeItem('schematic-lite:library-size');
});
await page.reload();
await ready();

const rect = (sel) => page.locator(sel).first().boundingBox();
const px = (sel) => page.$eval(sel, (e) => parseFloat(getComputedStyle(e).fontSize));
const TILE = '[data-testid=sidebar] button[data-testid^="sym-"]:not([data-testid^="sym-menu"])';
const perRow = (scope = '[data-testid^="cat-"]') =>
  page.$$eval(`${scope} button[data-testid^="sym-"]:not([data-testid^="sym-menu"])`, (els) => {
    const tops = els.slice(0, 12).map((e) => Math.round(e.getBoundingClientRect().top));
    return tops.filter((t) => t === tops[0]).length;
  });
const iconOf = (id) => page.$eval(`[data-testid=sym-${id}] svg`, (e) => { const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; });
const nameFont = (id) => page.$eval(`[data-testid=sym-${id}] [data-testid=tile-name]`, (e) => parseFloat(getComputedStyle(e).fontSize));
const setSize = async (k) => {
  await page.click('[data-testid=lib-size-btn]');
  await page.click(`[data-testid=lib-size-${k}]`);
  await sleep(100);
};
const state = () => page.evaluate(() => { const s = window.__schematic.getState(); return JSON.stringify({ doc: s.doc, view: s.view }); });

// ── Standard sizes at the default width ──
{
  const sb = await rect('[data-testid=sidebar]');
  check('default sidebar width 300 px', Math.round(sb.width) === 300, String(sb.width));
  const ic = await iconOf('resistor_us');
  check('Standard: 60 px icons, square box (aspect kept)', ic.w === 60 && ic.h === 60, `${ic.w}×${ic.h}`);
  check('Standard: 13 px names', (await nameFont('resistor_us')) === 13);
  check('three columns at the default width', (await perRow()) === 3, String(await perRow()));
  check('category headers 14 px', (await page.$eval('[data-testid^="cat-"] > button', (e) => parseFloat(getComputedStyle(e).fontSize))) === 14);
  check('library section headers 15 px', (await px('[data-testid=lib-standard-toggle]')) === 15);
  check('search box 14 px', (await px('[data-testid=sidebar-search]')) === 14);
  check('bottom buttons 14 px', (await px('[data-testid=insert-image]')) === 14);
  // Names wrap to at most two lines (no single-line ellipsis), clamp at two.
  const wrap = await page.$$eval(`${TILE} [data-testid=tile-name]`, (els) => {
    let two = 0, over = 0;
    for (const e of els) {
      const lh = parseFloat(getComputedStyle(e).lineHeight) || parseFloat(getComputedStyle(e).fontSize) * 1.25;
      const lines = Math.round(e.getBoundingClientRect().height / lh);
      if (lines === 2) two++;
      if (lines > 2) over++;
    }
    return { two, over, ws: getComputedStyle(els[0]).whiteSpace };
  });
  check('long names wrap to two lines, never more', wrap.two > 0 && wrap.over === 0 && wrap.ws !== 'nowrap', JSON.stringify(wrap));
  await page.screenshot({ path: path.join(OUT, 'standard-300.png') });
}

// ── Every library uses the same tiles ──
{
  const groups = await page.$$eval('[data-testid=sidebar] [data-testid^="bbcat-"], [data-testid=sidebar] [data-testid^="eimcat-"], [data-testid=sidebar] [data-testid^="cat-"]', (els) =>
    els.map((g) => { const s = g.querySelector('button[data-testid^="sym-"] svg'); return s ? Math.round(s.getBoundingClientRect().width) : null; }).filter((v) => v !== null));
  check('Standard / Breadboard / EIM tiles all 60 px', groups.length > 3 && groups.every((w) => w === 60), groups.join(','));
  await page.click('[data-testid=sym-resistor_us]');
  await page.keyboard.press('Escape');
  await sleep(100);
  check('Recent uses the same tiles', (await page.$eval('[data-testid=recent] button[data-testid^="sym-"] svg', (e) => Math.round(e.getBoundingClientRect().width)).catch(() => -1)) === 60);
  await page.fill('[data-testid=sidebar-search]', 'resistor');
  await sleep(150);
  check('search results use the same tiles', (await iconOf('resistor_us')).w === 60);
  await page.fill('[data-testid=sidebar-search]', '');
}

// ── Display size setting ──
{
  const before = await state();
  const hdr = await rect('header');
  const ftr = await rect('footer');
  await setSize('compact');
  let ic = await iconOf('resistor_us');
  check('Compact: 44 px icons, 10 px names', ic.w === 44 && (await nameFont('resistor_us')) === 10, `${ic.w}`);
  check('Compact fits more columns', (await perRow()) >= 4, String(await perRow()));
  await setSize('large');
  ic = await iconOf('resistor_us');
  check('Large: 72 px icons, 15 px names', ic.w === 72 && (await nameFont('resistor_us')) === 15, `${ic.w}`);
  check('Large keeps three columns at 300 px', (await perRow()) === 3, String(await perRow()));
  await page.screenshot({ path: path.join(OUT, 'large-300.png') });
  check('drawing, view, toolbar and status bar unchanged', (await state()) === before && JSON.stringify(await rect('header')) === JSON.stringify(hdr) && JSON.stringify(await rect('footer')) === JSON.stringify(ftr));
  await page.reload();
  await ready();
  check('display size remembered after reload', (await iconOf('resistor_us')).w === 72 && (await page.evaluate(() => localStorage.getItem('schematic-lite:library-size'))) === 'large');
  await setSize('standard');
  check('Standard is the default (key removed)', (await page.evaluate(() => localStorage.getItem('schematic-lite:library-size'))) === null && (await iconOf('resistor_us')).w === 60);
}

// ── Reflow and saved widths ──
{
  const r = await rect('[data-testid=sidebar-resizer]');
  await page.mouse.move(r.x + r.width / 2, r.y + 200);
  await page.mouse.down();
  await page.mouse.move(r.x + r.width / 2 + 160, r.y + 200, { steps: 6 });
  await page.mouse.up();
  await sleep(150);
  check('grid reflows when the sidebar is widened', (await perRow()) === 5, String(await perRow()));
  await page.evaluate(() => localStorage.setItem('schematic-lite:sidebar-width', '250'));
  await page.reload();
  await ready();
  check('a previously saved width is kept', Math.round((await rect('[data-testid=sidebar]')).width) === 250);
  check('narrow sidebar reflows to fewer columns', (await perRow()) === 2, String(await perRow()));
  await page.dblclick('[data-testid=sidebar-resizer]');
  await sleep(100);
  check('double-click resets to 300 px', Math.round((await rect('[data-testid=sidebar]')).width) === 300);
  await page.click('[title="Hide library"]');
  await page.click('[title="Show library"]');
  check('collapse / expand still work', Math.round((await rect('[data-testid=sidebar]')).width) === 300);
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
await browser.close();
process.exit(failed.length ? 1 : 0);
