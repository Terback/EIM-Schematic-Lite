// EIM Schematic Lite v0.9.3 checks (Microsoft Edge via playwright-core). Optional and
// self-contained, like the other scripts here.
//   node v093.mjs <app url> <output folder>
// Sidebar symbol menus (never clipped, in all four library groups, at the top, bottom and left
// edge, after scrolling and at two window sizes).
// Screenshots are written to the output folder for visual review.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-v093';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
await ctx.addInitScript(() => {
  delete window.showOpenFilePicker;
  delete window.showSaveFilePicker;
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('dialog', (d) => d.accept());

const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};
const key = (k) => page.keyboard.press(k);
const sleep = (ms) => page.waitForTimeout(ms);

await page.goto(BASE);
await page.waitForFunction(() => Object.values(window.__schematic.getState().officialLibrary).some((s) => s.library === 'eim'));
await sleep(400);

// ════════════ Sidebar symbol menus ════════════
/** Is the whole menu inside the viewport and actually visible (topmost at its corners)? */
const menuVisible = () =>
  page.evaluate(() => {
    const m = document.querySelector('[data-testid=tile-menu]');
    if (!m) return { ok: false, why: 'no menu' };
    const r = m.getBoundingClientRect();
    const inView = r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight && r.width > 100 && r.height > 40;
    const pts = [
      [r.left + 3, r.top + 3],
      [r.right - 3, r.top + 3],
      [r.left + 3, r.bottom - 3],
      [r.right - 3, r.bottom - 3],
    ];
    const onTop = pts.every(([x, y]) => m.contains(document.elementFromPoint(x, y)));
    return { ok: inView && onTop, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)], inView, onTop };
  });
const openTileMenu = async (symId) => {
  const tile = page.locator(`[data-testid="sym-${symId}"]`).first();
  await tile.scrollIntoViewIfNeeded();
  await tile.hover();
  await page.click(`[data-testid="sym-menu-${symId}"]`);
  await page.waitForSelector('[data-testid=tile-menu]');
  await sleep(50);
};
const closeMenu = async () => {
  await key('Escape');
  await sleep(50);
};
/** Scroll the sidebar so that only the top 22 px of the tile (with its ⋯ button) remain visible at the bottom. */
const buttonToBottom = (symId) =>
  page.evaluate((symId) => {
    const t = document.querySelector(`[data-testid="sym-${symId}"]`);
    const sc = t.closest('.overflow-y-auto');
    sc.scrollTop += t.getBoundingClientRect().top + 22 - sc.getBoundingClientRect().bottom;
    return Math.round(t.getBoundingClientRect().top);
  }, symId);
/** Scroll the sidebar so that the tile sits at the very bottom of the scroll area. */
const tileToBottom = (symId) =>
  page.evaluate((symId) => {
    const t = document.querySelector(`[data-testid="sym-${symId}"]`);
    const sc = t.closest('.overflow-y-auto');
    const tr = t.getBoundingClientRect();
    const sr = sc.getBoundingClientRect();
    sc.scrollTop += tr.bottom - sr.bottom + 2;
    return Math.round(t.getBoundingClientRect().bottom);
  }, symId);
/** Symbol ids of a library group's tiles: tiles after its header and before the next group header. */
const groupTiles = (group) =>
  page.evaluate((group) => {
    const heads = [...document.querySelectorAll('[data-testid=lib-standard], [data-testid=lib-breadboard], [data-testid=lib-eim], [data-testid=lib-mine]')];
    const head = document.querySelector(`[data-testid=${group}]`);
    const next = heads[heads.indexOf(head) + 1];
    const after = (x, y) => !!(x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING);
    return [...document.querySelectorAll('[data-testid^="sym-"]:not([data-testid^="sym-menu-"])')]
      .filter((t) => after(head, t) && (!next || after(t, next)))
      .map((t) => t.getAttribute('data-testid').slice(4));
  }, group);
const groupFirst = async (group) => (await groupTiles(group))[0] ?? null;
const groupLast = async (group) => (await groupTiles(group)).at(-1) ?? null;

// A My Library symbol to test with (duplicated from a read-only Standard symbol).
{
  await openTileMenu('std-generic-sensor-module');
  await page.click('[data-testid=tile-duplicate]');
  await page.waitForFunction(() => Object.keys(window.__schematic.getState().customLibrary ?? {}).length > 0 || document.querySelectorAll('[data-testid=lib-mine] ~ * [data-testid^="sym-"]').length > 0, null, { timeout: 5000 }).catch(() => {});
  await sleep(300);
}
const groups = ['lib-standard', 'lib-breadboard', 'lib-eim', 'lib-mine'];
for (const g of groups) {
  for (const which of ['first', 'last']) {
    const id = which === 'first' ? await groupFirst(g) : await groupLast(g);
    if (!id) {
      check(`${g}: has symbols to test`, false);
      continue;
    }
    await openTileMenu(id);
    const v = await menuVisible();
    check(`${g} ${which} tile (${id}): menu fully visible`, v.ok, JSON.stringify(v));
    const items = await page.$$eval('[data-testid=tile-menu] button', (b) => b.map((x) => x.textContent));
    if (g === 'lib-mine') check(`${g}: My Library menu offers Delete`, items.some((t) => t.startsWith('Delete')), items.join(' | '));
    else check(`${g}: read-only menu has no Delete`, !items.some((t) => t.startsWith('Delete')), items.join(' | '));
    if (g === 'lib-standard' && which === 'first') await page.screenshot({ path: path.join(OUT, '01-sidebar-menu-top.png') });
    await closeMenu();
    check(`${g} ${which}: Escape closes the menu`, (await page.locator('[data-testid=tile-menu]').count()) === 0);
  }
}

// Bottom of the sidebar: the menu opens upward and stays visible.
{
  const id = await groupFirst('lib-eim');
  const top = await buttonToBottom(id);
  await page.locator(`[data-testid="sym-${id}"]`).hover({ position: { x: 20, y: 8 } });
  await page.click(`[data-testid="sym-menu-${id}"]`);
  await page.waitForSelector('[data-testid=tile-menu]');
  await sleep(50);
  const v = await menuVisible();
  const btnTop = await page.locator(`[data-testid="sym-menu-${id}"]`).evaluate((e) => e.getBoundingClientRect().top);
  check('⋯ button at the bottom edge: menu opens upward, fully visible', v.ok && v.rect[3] <= btnTop, `${JSON.stringify(v)} button top ${Math.round(btnTop)} tile top ${top}`);
  await page.screenshot({ path: path.join(OUT, '02-sidebar-menu-bottom.png') });
  // Scrolling the sidebar closes it (it would otherwise float away from its tile).
  await page.evaluate(() => (document.querySelector('[data-testid=sidebar] .overflow-y-auto').scrollTop -= 60));
  await sleep(100);
  check('scrolling the sidebar closes the menu; sidebar still scrolls', (await page.locator('[data-testid=tile-menu]').count()) === 0);
}
// Left edge: the first column touches the viewport's left edge.
{
  const id = await groupFirst('lib-standard');
  await openTileMenu(id);
  const v = await menuVisible();
  const tileLeft = await page.locator(`[data-testid="sym-${id}"]`).evaluate((e) => e.getBoundingClientRect().left);
  check('left-column tile near the viewport edge: menu inside the viewport', v.ok && v.rect[0] >= 0, `${JSON.stringify(v)} tile left ${Math.round(tileLeft)}`);
  // Outside click closes; the actions still work (Place).
  await page.mouse.click(900, 500);
  check('clicking outside closes the menu', (await page.locator('[data-testid=tile-menu]').count()) === 0);
  await openTileMenu(id);
  await page.click('[data-testid=tile-menu] button:text-is("Place")');
  check('menu action Place still works', await page.evaluate((id) => window.__schematic.getState().tool.kind === 'place' && window.__schematic.getState().tool.symbolId === id, id));
  await key('Escape');
}
// Right-click a tile: the same menu at the pointer, kept on screen.
{
  const id = await groupLast('lib-mine');
  await page.locator(`[data-testid="sym-${id}"]`).scrollIntoViewIfNeeded();
  await page.locator(`[data-testid="sym-${id}"]`).click({ button: 'right' });
  await page.waitForSelector('[data-testid=tile-menu]');
  const v = await menuVisible();
  check('right-click on a My Library tile: menu fully visible', v.ok, JSON.stringify(v));
  await closeMenu();
}
// A small window.
await page.setViewportSize({ width: 900, height: 560 });
await sleep(300);
for (const g of groups) {
  const id = await groupLast(g);
  if (!id) continue;
  await tileToBottom(id);
  await page.locator(`[data-testid="sym-${id}"]`).hover();
  await page.click(`[data-testid="sym-menu-${id}"]`);
  await page.waitForSelector('[data-testid=tile-menu]');
  await sleep(50);
  const v = await menuVisible();
  check(`900 × 560 window, ${g} last tile at the bottom: menu fully visible`, v.ok, JSON.stringify(v));
  if (g === 'lib-mine') await page.screenshot({ path: path.join(OUT, '03-sidebar-menu-small-window.png') });
  await closeMenu();
}
await page.setViewportSize({ width: 1500, height: 950 });
await sleep(300);

check('no page errors', errors.length === 0, errors.join(' | '));
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
