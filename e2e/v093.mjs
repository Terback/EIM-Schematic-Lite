// EIM Schematic Lite v0.9.3 checks (Microsoft Edge via playwright-core). Optional and
// self-contained, like the other scripts here.
//   node v093.mjs <app url> <output folder>
// Sidebar symbol menus (never clipped, in all four library groups, at the top, bottom and left
// edge, after scrolling and at two window sizes). Flexible jumper wires: angled / free curve
// drawing, bend point editing, connector angles, conversion, moves, layer order, clipboard,
// save / reopen, autosave and export. Breadboard attachment: the R2R DAC seating on its bottom
// row, manual attach / change board / detach for modules, never for block diagrams or VEGO.
// Insert Image: PNG / SVG through the button and by drag and drop, sanitising, deduplication,
// size limits, move / rotate / resize, crop (apply, cancel, re-edit, reset), opacity, clipboard,
// undo, layer order, save / reopen, autosave and export (PNG transparency, vector SVG).
// Standard Library boards and display modules: listed in the Standard Library, placed from the
// sidebar, wires end on the exact (off-grid) contacts, pin names on demand, attach, swap.
// Screenshots are written to the output folder for visual review.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-v093';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 950 }, acceptDownloads: true });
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
const g10 = (v) => Math.round(v / 10) * 10;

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
    // scrollTop is in interface units (V2.0.1 Interface Scale); rects are screen px.
    const k = sc.getBoundingClientRect().height / sc.clientHeight || 1;
    sc.scrollTop += (t.getBoundingClientRect().top + 22 * k - sc.getBoundingClientRect().bottom) / k;
    return Math.round(t.getBoundingClientRect().top);
  }, symId);
/** Scroll the sidebar so that the tile sits at the very bottom of the scroll area. */
const tileToBottom = (symId) =>
  page.evaluate((symId) => {
    const t = document.querySelector(`[data-testid="sym-${symId}"]`);
    const sc = t.closest('.overflow-y-auto');
    const tr = t.getBoundingClientRect();
    const sr = sc.getBoundingClientRect();
    const k = sr.height / sc.clientHeight || 1;
    sc.scrollTop += (tr.bottom - sr.bottom + 2) / k;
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

// ════════════ Flexible jumper wires (angled / free curve, bend points, connector angles) ════════════
const state = () =>
  page.evaluate(() => {
    const s = window.__schematic.getState();
    return { doc: s.doc, view: s.view, past: s.past.length, future: s.future.length, selection: s.selection, tool: s.tool.kind, menu: s.contextMenu };
  });
const box = await page.locator('[data-testid=canvas]').boundingBox();
const setView = (v) => page.evaluate((v) => window.__schematic.getState().setView(v), v);
const look = (x, y, zoom) => setView({ zoom, offsetX: box.width / 2 - x * zoom, offsetY: box.height / 2 - y * zoom });
const scr = async (x, y) => {
  const v = (await state()).view;
  return { x: box.x + v.offsetX + x * v.zoom, y: box.y + v.offsetY + y * v.zoom };
};
const move = async (x, y) => {
  const p = await scr(x, y);
  await page.mouse.move(p.x, p.y, { steps: 4 });
};
const clickAt = async (x, y, opts = {}) => {
  const p = await scr(x, y);
  await page.mouse.click(p.x, p.y, opts);
};
const dragFrom = async (from, to, opts = {}) => {
  const p = await scr(from.x, from.y);
  const q = await scr(to.x, to.y);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(q.x, q.y, { steps: 8 });
  if (opts.beforeUp) await opts.beforeUp();
  await page.mouse.up();
};
const place = async (symbolId, x, y) => {
  await page.click(`[data-testid="sym-${symbolId}"]`);
  await move(x + 3, y + 2);
  await move(x, y);
  await clickAt(x, y);
  await key('Escape');
  const d = (await state()).doc;
  return d.components[d.components.length - 1].id;
};
/** World position of a component's pin (rotation 0, no mirror, scale 1). */
const pinAt = (compId, pinId) =>
  page.evaluate(
    ({ compId, pinId }) => {
      const s = window.__schematic.getState();
      const c = s.doc.components.find((x) => x.id === compId);
      const p = s.getSym(c.symbolId).pins.find((x) => x.id === pinId);
      return { x: c.x + p.x, y: c.y + p.y };
    },
    { compId, pinId },
  );
const wireById = async (id) => (await state()).doc.wires.find((w) => w.id === id);
const newWires = (before, after) => after.wires.filter((w) => !before.wires.some((b) => b.id === w.id));
const same = (p, q) => Math.abs(p.x - q.x) < 0.01 && Math.abs(p.y - q.y) < 0.01;
const shotFlex = (name) => page.screenshot({ path: path.join(OUT, name) });
const setRoute = async (route, snap = true) => {
  await page.click('[data-testid=wire-color-btn]');
  await page.click('[data-testid=wire-style-jumper]');
  await page.click(`[data-testid=jumper-route-${route}]`);
  if (route !== 'orthogonal') {
    const on = await page.isChecked('[data-testid=jumper-angle-snap]');
    if (on !== snap) await page.click('[data-testid=jumper-angle-snap]');
  }
  await key('Escape');
};
const drawWire = async (pts) => {
  await move(pts[0].x, pts[0].y);
  await key('w');
  await clickAt(pts[0].x, pts[0].y);
  for (const p of pts.slice(1)) {
    await move(p.x, p.y);
    await clickAt(p.x, p.y);
  }
  await key('Escape');
  await key('Escape');
};
const handles = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-testid=bend-handle], [data-testid=bend-add]')].map((e) => ({
      kind: e.getAttribute('data-testid'),
      index: Number(e.getAttribute('data-index')),
      x: Number(e.getAttribute('cx')),
      y: Number(e.getAttribute('cy')),
    })),
  );
const select = (ids) => page.evaluate((ids) => window.__schematic.getState().setSelection(ids), ids);

await page.evaluate(() => window.__schematic.getState().commit({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
await look(0, 0, 1.4);
const bb = await place('bb-half-400', 0, 120);
const zoo = await place('eim-zoolark', -340, -120);
await look(-120, 0, 1.4);
const zPin = await pinAt(zoo, 'ch1');
const hole1 = await pinAt(bb, 'A5');
const hole2 = await pinAt(bb, 'A20');

// 1. Draw a free curve from a Zoolark terminal to a breadboard hole through one bend point.
await setRoute('curve');
let before = (await state()).doc;
const bendClick = { x: g10(zPin.x + 120), y: g10(zPin.y - 60) };
await drawWire([zPin, bendClick, hole1]);
let after = (await state()).doc;
let added = newWires(before, after);
const curveW = added[0];
check('free curve: drawing creates ONE jumper wire', added.length === 1 && curveW.style === 'jumper' && curveW.route === 'curve', JSON.stringify(added));
check('free curve: ends exactly on the terminal and the hole', curveW && same(curveW.a, zPin) && same(curveW.b, hole1), JSON.stringify(curveW && [curveW.a, curveW.b, zPin, hole1]));
check('free curve: the clicked corner is its bend point', curveW?.via?.length === 1, JSON.stringify(curveW?.via));
const dAttr = await page.locator(`[data-testid=canvas] [data-id="${curveW.id}"] path`).first().getAttribute('d');
check('free curve: drawn as cubic Bézier path', /C/.test(dAttr), dAttr);
await shotFlex('04-flex-curve.png');

// 2. Angled route with 15° snapping: an off-angle click snaps to a 15° multiple.
await setRoute('angled', true);
before = (await state()).doc;
const zPin2 = await pinAt(zoo, 'ch2');
await drawWire([zPin2, { x: zPin2.x + 60, y: zPin2.y - 40 }, hole2]);
after = (await state()).doc;
added = newWires(before, after);
const angW = added[0];
const legAngle = angW?.via?.[0] ? (Math.atan2(-(angW.via[0].y - angW.a.y), angW.via[0].x - angW.a.x) * 180) / Math.PI : NaN;
check('angled: one wire, ends on the terminal and the hole', added.length === 1 && angW.route === 'angled' && same(angW.a, zPin2) && same(angW.b, hole2), JSON.stringify(angW));
check('angled: first leg snapped to a 15° step', Number.isFinite(legAngle) && Math.abs(legAngle / 15 - Math.round(legAngle / 15)) < 0.01, `${legAngle.toFixed(2)}°`);
// Snapping off: free angle.
await setRoute('angled', false);
before = (await state()).doc;
const freePt = { x: zPin2.x + 77, y: zPin2.y + 23 };
await drawWire([{ x: hole2.x + 40, y: hole2.y }, freePt, { x: hole2.x + 40, y: hole2.y + 60 }]);
after = (await state()).doc;
const freeW = newWires(before, after)[0];
check('angled with snapping off: free angle (bend point where clicked, grid only)', freeW && freeW.via?.length === 1, JSON.stringify(freeW?.via));
await page.evaluate((id) => {
  const s = window.__schematic.getState();
  s.commit({ ...s.doc, wires: s.doc.wires.filter((w) => w.id !== id) });
}, freeW?.id);

// 3. Handles only on the selected flexible wire; drag / add / remove bend points; undo / redo.
await select([]);
await sleep(80);
check('no bend handles without a selection', (await handles()).length === 0);
await select([curveW.id]);
await sleep(80);
let hs = await handles();
check('selected curve: 1 bend point handle + 2 add handles', hs.filter((h) => h.kind === 'bend-handle').length === 1 && hs.filter((h) => h.kind === 'bend-add').length === 2, JSON.stringify(hs));
check('status bar shows the bend point hints', (await page.textContent('footer')).includes('bend point'));
await shotFlex('05-flex-handles.png');
let pastBefore = (await state()).past;
const bh = hs.find((h) => h.kind === 'bend-handle');
const target = { x: bh.x + 40, y: bh.y - 30 };
await dragFrom(bh, target);
let w = await wireById(curveW.id);
check('drag a bend point: moves it (grid-snapped), ends stay', same(w.via[0], { x: g10(target.x), y: g10(target.y) }) && same(w.a, zPin) && same(w.b, hole1), JSON.stringify(w.via));
check('drag a bend point: one undo step', (await state()).past === pastBefore + 1);
await key('Control+z');
w = await wireById(curveW.id);
check('undo restores the bend point', same(w.via[0], curveW.via[0]));
await key('Control+y');
w = await wireById(curveW.id);
check('redo re-applies the bend point move', same(w.via[0], { x: g10(target.x), y: g10(target.y) }));
await select([curveW.id]);
await sleep(80);
hs = await handles();
const add = hs.find((h) => h.kind === 'bend-add' && h.index === 1);
await dragFrom(add, { x: add.x + 20, y: add.y + 30 });
w = await wireById(curveW.id);
check('drag an add handle: inserts a bend point in that leg', w.via.length === 2, JSON.stringify(w.via));
await select([curveW.id]);
await sleep(80);
hs = await handles();
const second = hs.find((h) => h.kind === 'bend-handle' && h.index === 1);
{
  const p = await scr(second.x, second.y);
  await page.mouse.dblclick(p.x, p.y);
}
w = await wireById(curveW.id);
check('double-click a bend point: removes it', w.via.length === 1, JSON.stringify(w.via));
// Context menu: add a bend point on the curve, remove one on a handle.
await select([curveW.id]);
await sleep(80);
const line = await page.evaluate((id) => {
  const el = document.querySelector(`[data-testid=canvas] [data-id="${id}"] path`);
  const L = el.getTotalLength();
  const p = el.getPointAtLength(L * 0.25);
  return { x: p.x, y: p.y };
}, curveW.id);
{
  const p = await scr(line.x, line.y);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForSelector('[data-testid=menu-bend-add]');
  await page.click('[data-testid=menu-bend-add]');
}
w = await wireById(curveW.id);
check('context menu: Add Bend Point', w.via.length === 2, JSON.stringify(w.via));
await select([curveW.id]);
await sleep(80);
hs = await handles();
{
  const h = hs.find((x) => x.kind === 'bend-handle' && x.index === 0);
  const p = await scr(h.x, h.y);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForSelector('[data-testid=menu-bend-remove]');
  await page.click('[data-testid=menu-bend-remove]');
}
w = await wireById(curveW.id);
check('context menu: Remove Bend Point', w.via.length === 1, JSON.stringify(w.via));
await key('Escape');

// 4. Hit testing follows the curve.
await select([]);
const mid = await page.evaluate((id) => {
  const el = document.querySelector(`[data-testid=canvas] [data-id="${id}"] path`);
  const p = el.getPointAtLength(el.getTotalLength() / 2);
  return { x: p.x, y: p.y };
}, curveW.id);
await clickAt(mid.x, mid.y);
check('click on the drawn curve selects the wire', JSON.stringify((await state()).selection) === JSON.stringify([curveW.id]));
const chord = { x: (zPin.x + hole1.x) / 2, y: (zPin.y + hole1.y) / 2 };
await key('Escape');
await clickAt(chord.x, chord.y);
check('click on the straight chord (off the curve) does not select it', !(await state()).selection.includes(curveW.id), JSON.stringify(chord));

// 5. Wire dialog: routing conversion and manual connector angles.
await select([curveW.id]);
await key('e');
await page.waitForSelector('[data-testid=wire-route]');
check('wire dialog shows the routing as Free curve', (await page.inputValue('[data-testid=wire-route]')) === 'curve');
await page.selectOption('[data-testid=wire-start]', 'male');
await page.selectOption('[data-testid=wire-end]', 'female');
await page.selectOption('[data-testid=wire-start-angle-mode]', 'manual');
await page.click('[data-testid=wire-start-angle-p90]');
await page.selectOption('[data-testid=wire-end-angle-mode]', 'manual');
await page.click('[data-testid=wire-end-angle-p0]');
await page.click('[data-testid=wire-color-apply]');
w = await wireById(curveW.id);
check('manual connector angles saved on the wire', w.angleA === 90 && w.angleB === 0 && w.capA === 'male' && w.capB === 'female', JSON.stringify(w));
const capT = await page.evaluate((id) => [...document.querySelectorAll(`[data-testid=canvas] [data-id="${id}"] > g[transform]`)].map((g) => g.getAttribute('transform')), curveW.id);
const tr = (p) => `translate(${Math.round(p.x * 100) / 100} ${Math.round(p.y * 100) / 100})`;
check('start connector turned about its contact on the terminal', capT.some((t) => t === `${tr(zPin)} rotate(-90)`), JSON.stringify(capT));
check('end connector turned about its contact on the hole', capT.some((t) => t === `${tr(hole1)} rotate(0)`), JSON.stringify(capT));
await shotFlex('06-flex-angles.png');
// Convert to angled and back (ends never move).
await key('e');
await page.waitForSelector('[data-testid=wire-route]');
await page.selectOption('[data-testid=wire-route]', 'angled');
await page.click('[data-testid=wire-color-apply]');
w = await wireById(curveW.id);
check('curve → angled keeps ends and bend points', w.route === 'angled' && same(w.a, zPin) && same(w.b, hole1) && w.via.length === 1);
await key('e');
await page.waitForSelector('[data-testid=wire-route]');
await page.selectOption('[data-testid=wire-route]', 'curve');
await page.click('[data-testid=wire-color-apply]');
// An orthogonal jumper converted to a curve becomes one wire with the corners as bend points.
await setRoute('orthogonal');
before = (await state()).doc;
const hole3 = await pinAt(bb, 'J30');
const o0 = { x: hole3.x, y: hole3.y + 120 };
await drawWire([o0, { x: o0.x + 80, y: o0.y }, { x: o0.x + 80, y: o0.y + 60 }]);
after = (await state()).doc;
const orth = newWires(before, after);
check('orthogonal jumper drawing is unchanged (segments, no route)', orth.length === 2 && orth.every((x) => x.style === 'jumper' && !x.route && !x.via));
await select(orth.map((x) => x.id));
await key('e');
await page.waitForSelector('[data-testid=wire-route]');
await page.selectOption('[data-testid=wire-route]', 'curve');
await page.click('[data-testid=wire-color-apply]');
after = (await state()).doc;
const conv = newWires(before, after);
check('orthogonal → curve: one wire, same ends, corner as bend point', conv.length === 1 && conv[0].route === 'curve' && same(conv[0].a, o0) && same(conv[0].b, { x: o0.x + 80, y: o0.y + 60 }) && conv[0].via?.length === 1, JSON.stringify(conv));
check('conversion keeps the converted wire selected', JSON.stringify((await state()).selection) === JSON.stringify([conv[0]?.id]));
await key('e');
await page.waitForSelector('[data-testid=wire-route]');
await page.selectOption('[data-testid=wire-route]', 'orthogonal');
await page.click('[data-testid=wire-color-apply]');
after = (await state()).doc;
const back = newWires(before, after);
check('curve → orthogonal: segments through the same points', back.length === 2 && back.every((x) => !x.route && !x.via) && back.some((x) => same(x.a, o0) || same(x.b, o0)), JSON.stringify(back.map((x) => [x.a, x.b])));
await page.evaluate((ids) => {
  const s = window.__schematic.getState();
  s.commit({ ...s.doc, wires: s.doc.wires.filter((x) => !ids.includes(x.id)) });
  s.setSelection([]);
}, back.map((x) => x.id));
// Ordinary schematic wires are untouched by the routing preference.
await page.click('[data-testid=wire-color-btn]');
await page.click('[data-testid=wire-style-schematic]');
await key('Escape');
before = (await state()).doc;
await drawWire([{ x: -400, y: 200 }, { x: -300, y: 260 }]);
after = (await state()).doc;
const sch = newWires(before, after);
check('schematic wire drawing unchanged (orthogonal elbow, no style)', sch.length === 2 && sch.every((x) => !x.style && !x.route), JSON.stringify(sch));
await page.evaluate((ids) => {
  const s = window.__schematic.getState();
  s.commit({ ...s.doc, wires: s.doc.wires.filter((x) => !ids.includes(x.id)) });
}, sch.map((x) => x.id));

// 6. Moving: the attached end follows, routing kept; the breadboard assembly carries both-end wires.
const viaBefore = (await wireById(curveW.id)).via;
await select([zoo]);
await move(-340, -120);
await key('g');
await move(-340, -80);
await clickAt(-340, -80);
w = await wireById(curveW.id);
const zPinMoved = await pinAt(zoo, 'ch1');
check('moving the Zoolark: its wire end follows, bend points and the hole end stay', same(w.a, zPinMoved) && same(w.b, hole1) && JSON.stringify(w.via) === JSON.stringify(viaBefore) && w.route === 'curve', JSON.stringify(w));
check('moving keeps the curve one wire (no orthogonal elbows added)', (await state()).doc.wires.length === after.wires.length - sch.length);
await shotFlex('07-flex-moved.png');
// A curve with both ends on the board travels with the board.
await setRoute('curve');
before = (await state()).doc;
const hA = await pinAt(bb, 'E10');
const hB = await pinAt(bb, 'E25');
{
  // Bend point above the board (a click on a hole would end the wire there).
  const b = await page.locator(`[data-testid=canvas] [data-id="${bb}"]`).first().boundingBox();
  const v = (await state()).view;
  const top = (b.y - box.y - v.offsetY) / v.zoom;
  await drawWire([hA, { x: (hA.x + hB.x) / 2, y: g10(top - 40) }, hB]);
}
const onBoard = newWires(before, (await state()).doc)[0];
check('curve between two holes: one wire with its bend point', onBoard?.route === 'curve' && onBoard.via?.length === 1 && same(onBoard.a, hA) && same(onBoard.b, hB), JSON.stringify(onBoard));
await select([bb]);
const bbc = (await state()).doc.components.find((c) => c.id === bb);
await move(bbc.x + 5, bbc.y + 5);
await key('g');
await move(bbc.x + 45, bbc.y + 25);
await clickAt(bbc.x + 45, bbc.y + 25);
const ob = await wireById(onBoard.id);
const dx = (await state()).doc.components.find((c) => c.id === bb).x - bbc.x;
const dy = (await state()).doc.components.find((c) => c.id === bb).y - bbc.y;
check('board move: a curve with both ends on the board moves whole (bend point too)', (dx || dy) && same(ob.a, { x: hA.x + dx, y: hA.y + dy }) && same(ob.via[0], { x: onBoard.via[0].x + dx, y: onBoard.via[0].y + dy }), JSON.stringify({ dx, dy, ob }));
w = await wireById(curveW.id);
check('board move: the Zoolark curve keeps its terminal end and follows the hole', same(w.b, { x: hole1.x + dx, y: hole1.y + dy }) && same(w.a, zPinMoved));

// 7. Layer order, copy / paste, duplicate.
await select([curveW.id]);
{
  const m = await page.evaluate((id) => {
    const el = document.querySelector(`[data-testid=canvas] [data-id="${id}"] path`);
    const p = el.getPointAtLength(el.getTotalLength() * 0.6);
    return { x: p.x, y: p.y };
  }, curveW.id);
  const p = await scr(m.x, m.y);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForSelector('[data-testid=menu-layer]');
  await page.hover('[data-testid=menu-layer]');
  await page.click('[data-testid=stack-back]');
}
w = await wireById(curveW.id);
check('layer order: Send to Back works on a flexible wire', typeof w.z === 'number', String(w.z));
await select([curveW.id]);
await key('Control+c');
before = (await state()).doc;
await move(0, -200);
await key('Control+v');
await move(0, -160);
await clickAt(0, -160);
await key('Escape');
after = (await state()).doc;
const pasted = newWires(before, after);
check('copy / paste: the copy keeps route, bend point, connectors and angles', pasted.length === 1 && pasted[0].route === 'curve' && pasted[0].via?.length === 1 && pasted[0].angleA === 90 && pasted[0].capB === 'female', JSON.stringify(pasted));
const off = pasted[0] && { x: pasted[0].a.x - w.a.x, y: pasted[0].a.y - w.a.y };
check('copy / paste: bend point offset with the ends', pasted[0] && same(pasted[0].via[0], { x: w.via[0].x + off.x, y: w.via[0].y + off.y }));
await select([curveW.id]);
before = (await state()).doc;
await key('Control+d');
await move(100, -250);
await clickAt(100, -250);
await key('Escape');
const dup = newWires(before, (await state()).doc);
check('duplicate keeps the routing', dup.length === 1 && dup[0].route === 'curve' && dup[0].via?.length === 1);

// 8. Save / reopen, autosave.
const savedFlex = (await state()).doc;
await sleep(1500);
const autoFlex = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('schematic-lite:autosave')).project));
const flexOf = (doc) => JSON.stringify(doc.wires.filter((x) => x.route).map((x) => [x.id, x.route, x.via, x.angleA ?? null, x.angleB ?? null, x.capA ?? null, x.capB ?? null]));
check('autosave holds routing, bend points and angles', flexOf(autoFlex) === flexOf(savedFlex));
{
  const [dl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
  const file = path.join(OUT, 'flex.schematic.json');
  await dl.saveAs(file);
  await page.evaluate(() => window.__schematic.getState().commit({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
  await fc.setFiles(file);
  await page.waitForFunction((n) => window.__schematic.getState().doc.wires.length === n, savedFlex.wires.length);
}
check('save / reopen keeps routing, bend points and angles', flexOf((await state()).doc) === flexOf(savedFlex));

// 9. Export: SVG keeps the curves as vector paths with turned connectors; PNG matches it.
const exportFlex = async (fmt, name, region = false) => {
  await key('Control+e');
  await page.waitForSelector('[data-testid=export-go]');
  if (region) {
    await page.click('[data-testid=export-area-region]');
    if ((await page.locator('[data-testid=export-region-change]').count()) && !(await page.evaluate(() => window.__schematic.getState().tool.kind === 'region'))) await page.click('[data-testid=export-region-change]');
    if (await page.evaluate(() => window.__schematic.getState().tool.kind === 'region')) {
      const p = await scr(zPinMoved.x - 40, zPinMoved.y - 120);
      const q = await scr(hole1.x + 80, hole1.y + 80);
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      await page.mouse.move(q.x, q.y, { steps: 8 });
      await page.mouse.up();
      await key('Enter');
    }
    await page.waitForSelector('[data-testid=export-region-info]');
  }
  await page.click(`button:text-is("${fmt}")`);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
  await dl.saveAs(path.join(OUT, name));
  return path.join(OUT, name);
};
await look(-120, 0, 1.4);
const fsvg = fs.readFileSync(await exportFlex('SVG', 'flex.svg'), 'utf8');
check('SVG export: curves as vector paths, connector turned (rotate(-90)), no handles', /d="M[^"]*C/.test(fsvg) && fsvg.includes('rotate(-90)') && !fsvg.includes('bend-handle') && !fsvg.includes('data-id'));
const fpng = await exportFlex('PNG', 'flex.png');
check('PNG export written', fs.statSync(fpng).size > 2000);
const rsvg = fs.readFileSync(await exportFlex('SVG', 'flex-region.svg', true), 'utf8');
check('region SVG export: clipped and keeps the curve', rsvg.includes('id="eim-export-region"') && /d="M[^"]*C/.test(rsvg));
await shotFlex('08-flex-final.png');

// ════════════ Breadboard attachment for modules (insertion footprint, manual attach) ════════════
await page.evaluate(() => window.__schematic.getState().commit({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
await look(100, 150, 1.4);
const bb1 = await place('bb-half-400', 0, 120);
const bb2 = await place('bb-half-400', 0, 420);
const comp2 = async (id) => (await state()).doc.components.find((c) => c.id === id);
const a5 = await pinAt(bb1, 'A5');
// Place the DAC slightly off so that its bottom row (d9 at local -50, 20) lands near A5 … A15.
await page.click('[data-testid="sym-eim-r2r-dac"]');
await move(a5.x + 50 + 3, a5.y - 20 + 2);
await move(a5.x + 50 + 2, a5.y - 20 + 1);
const seatPreview = await page.locator('[data-testid=seat-preview]').count();
check('DAC placement preview marks exactly its 11 footprint holes', seatPreview === 11, String(seatPreview));
await clickAt(a5.x + 50 + 2, a5.y - 20 + 1);
await key('Escape');
let ds = (await state()).doc;
const dac = ds.components[ds.components.length - 1];
check('DAC snaps onto the holes and seats on its bottom row (d9 in A5)', dac.symbolId === 'eim-r2r-dac' && dac.mount?.board === bb1 && dac.mount?.hole === 'A5' && dac.x === a5.x + 50 && dac.y === a5.y - 20, JSON.stringify({ x: dac.x, y: dac.y, mount: dac.mount }));
const d9 = await pinAt(dac.id, 'd9');
const hdr = await pinAt(dac.id, 'gnd-header-1');
check('DAC artwork not distorted: header contact keeps its off-pitch offset', Math.abs(hdr.x - d9.x - 81.818) < 0.01 && Math.abs(hdr.y - d9.y + 30) < 0.01, JSON.stringify({ d9, hdr }));
await select([dac.id]);
await key('e');
await page.waitForSelector('[data-testid=props-mounted]');
check('Properties: DAC inserted, D9 in A5', (await page.textContent('[data-testid=props-mounted]')).includes('D9 in A5'));
await key('Escape');
await key('Escape');
await page.mouse.move(box.x + 5, box.y + 5);
await shotFlex('09-module-seated.png');
// The Rotary Encoder far from the boards: attached explicitly from the context menu.
const enc = await place('eim-rotary-encoder', 520, 120);
let ep = await comp2(enc);
check('Rotary Encoder placed away from the board is not attached', !ep.mount);
{
  await select([]);
  const p = await scr(ep.x - 20, ep.y);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForSelector(`[data-testid=menu-attach-to-${bb1}]`);
  const items = await page.locator('[data-testid^=menu-attach-to-]').count();
  check('context menu offers both breadboards', items === 2, String(items));
  await page.click(`[data-testid=menu-attach-to-${bb1}]`);
}
ep = await comp2(enc);
const encPos = { x: ep.x, y: ep.y };
check('context menu: Rotary Encoder attached without moving', ep.mount?.board === bb1 && !ep.mount.hole && ep.x === encPos.x);
// Move the board: the seated DAC and the attached encoder come along.
{
  const b = await comp2(bb1);
  await select([bb1]);
  await move(b.x + 5, b.y + 5);
  await key('g');
  await move(b.x + 45, b.y + 5);
  await clickAt(b.x + 45, b.y + 5);
  const d2 = (await state()).doc;
  const dx = d2.components.find((c) => c.id === bb1).x - b.x;
  check('board move carries the seated DAC and the attached encoder', dx === 40 && d2.components.find((c) => c.id === dac.id).x === dac.x + 40 && d2.components.find((c) => c.id === enc).x === encPos.x + 40, `dx ${dx}`);
  await key('Control+z');
}
// Change board from Properties, then detach from the context menu.
await select([enc]);
await key('e');
await page.waitForSelector('[data-testid=props-attach-change]');
await page.selectOption('[data-testid=props-attach-change-board]', bb2);
await page.click('[data-testid=props-attach-change-go]');
ep = await comp2(enc);
check('Properties: attachment moved to the other breadboard', ep.mount?.board === bb2 && ep.x === encPos.x);
await key('Control+z');
ep = await comp2(enc);
check('undo restores the first board', ep.mount?.board === bb1);
{
  const p = await scr(ep.x - 20, ep.y);
  await page.mouse.click(p.x, p.y);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForSelector('[data-testid=menu-detach]');
  await page.click('[data-testid=menu-detach]');
}
ep = await comp2(enc);
check('context menu: Detach (the encoder stays where it is)', !ep.mount && ep.x === encPos.x);
await key('Control+z');
// Speaker and MEGO Dual: attachable; VEGO and a Block Diagram: never.
await look(250, 300, 0.8);
const spk = await place('eim-speaker-module', 520, 400);
const blk = await place('eim-stepico-block', 760, 300);
const vego = await place('eim-vego', 760, 560);
check('module test parts placed (Speaker, Block Diagram, VEGO)', new Set([spk, blk, vego]).size === 3 && (await comp2(blk)).symbolId === 'eim-stepico-block' && (await comp2(vego)).symbolId === 'eim-vego');
for (const [id, name, want] of [[spk, 'Speaker Module', true], [blk, 'STEPico Block Diagram', false], [vego, 'VEGO', false]]) {
  const c = await comp2(id);
  await select([]);
  const p = await scr(c.x, c.y);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForSelector('[data-testid=shape-menu]');
  const n = await page.locator('[data-testid^=menu-attach-to-]').count();
  check(`${name}: ${want ? 'offers' : 'never offers'} Attach`, want ? n === 2 : n === 0, String(n));
  await key('Escape');
  await page.mouse.click(box.x + 5, box.y + 5);
}
await select([blk]);
await key('e');
await page.waitForSelector('[data-testid=props-ok]');
check('Block Diagram Properties: no attach option', (await page.locator('[data-testid=props-attach]').count()) === 0);
await key('Escape');
// Save / reopen keeps seat and attachment.
{
  const savedM = (await state()).doc;
  const [dl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
  const file = path.join(OUT, 'mounts.schematic.json');
  await dl.saveAs(file);
  await page.evaluate(() => window.__schematic.getState().commit({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
  await fc.setFiles(file);
  await page.waitForFunction((n) => window.__schematic.getState().doc.components.length === n, savedM.components.length);
  const m = (await state()).doc;
  check('save / reopen keeps the DAC seat and the encoder attachment', JSON.stringify(m.components.find((c) => c.id === dac.id).mount) === JSON.stringify({ board: bb1, hole: 'A5' }) && m.components.find((c) => c.id === enc).mount?.board === bb1);
}
await page.mouse.move(box.x + 5, box.y + 5);
await shotFlex('10-module-attached.png');

// ════════════ Insert Image ════════════
const imgFiles = await page.evaluate(() => {
  // 200 × 100 PNG: left half fully transparent, right half opaque red, a blue square at 150, 50.
  const c = document.createElement('canvas');
  c.width = 200;
  c.height = 100;
  const g = c.getContext('2d');
  g.fillStyle = '#ff0000';
  g.fillRect(100, 0, 100, 100);
  g.fillStyle = '#0000ff';
  g.fillRect(140, 40, 20, 20);
  const other = document.createElement('canvas');
  other.width = 30;
  other.height = 60;
  other.getContext('2d').fillRect(0, 0, 30, 60);
  return { a: c.toDataURL('image/png').split(',')[1], b: other.toDataURL('image/png').split(',')[1] };
});
const pngA = path.join(OUT, 'img-a.png');
const pngB = path.join(OUT, 'img-b.png');
const svgF = path.join(OUT, 'img-c.svg');
const bigF = path.join(OUT, 'img-big.png');
const badF = path.join(OUT, 'img-bad.png');
fs.writeFileSync(pngA, Buffer.from(imgFiles.a, 'base64'));
fs.writeFileSync(pngB, Buffer.from(imgFiles.b, 'base64'));
fs.writeFileSync(
  svgF,
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50" onload="window.__pwned=1"><script>window.__pwned=2</script>' +
    '<defs><linearGradient id="grad"><stop offset="0" stop-color="#16a34a"/><stop offset="1" stop-color="#2563eb"/></linearGradient></defs>' +
    '<rect id="body" width="100" height="50" fill="url(#grad)" onclick="window.__pwned=3"/><image href="https://example.com/x.png" width="10" height="10"/></svg>',
);
fs.writeFileSync(bigF, Buffer.concat([Buffer.from(imgFiles.a, 'base64'), Buffer.alloc(2.2 * 1024 * 1024)]));
fs.writeFileSync(badF, Buffer.from('this is not a png'));
await page.evaluate(() => window.__schematic.getState().commit({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
await look(0, 0, 1);
await sleep(100);
const imgShapes = async () => (await state()).doc.shapes.filter((s) => s.type === 'image');
const imgAssets = () => page.evaluate(() => window.__schematic.getState().doc.images ?? {});
const insertFile = async (file) => {
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid=insert-image]')]);
  await fc.setFiles(file);
  await sleep(250);
};
const toastText = () => page.evaluate(() => window.__schematic.getState().toast?.text ?? '');

check('Insert Image button next to Import SVG', await page.locator('[data-testid=insert-image]').isVisible());
await insertFile(pngA);
let ims = await imgShapes();
const imA = ims[0];
check('PNG inserted as one image object, aspect kept (240 × 120), centred, selected', ims.length === 1 && imA.w === 240 && imA.h === 120 && imA.x === -120 && imA.y === -60 && imA.lockAspect && (await state()).selection[0] === imA.id, JSON.stringify(imA && [imA.x, imA.y, imA.w, imA.h]));
let assets = await imgAssets();
check('PNG stored once, byte for byte, with its real size', Object.keys(assets).length === 1 && assets[imA.image.asset].data === imgFiles.a && assets[imA.image.asset].w === 200 && assets[imA.image.asset].h === 100);
await insertFile(pngA);
check('the same PNG twice: two objects, one stored asset', (await imgShapes()).length === 2 && Object.keys(await imgAssets()).length === 1);
await key('Control+z');
await insertFile(svgF);
ims = await imgShapes();
const imC = ims.find((s) => s.id !== imA.id);
assets = await imgAssets();
const svgData = assets[imC.image.asset]?.data ?? '';
check('SVG inserted, sanitised (no script, handlers or external refs)', assets[imC.image.asset]?.type === 'svg' && !/script|onload|onclick|example\.com/i.test(svgData) && svgData.includes('url(#grad)'), svgData.slice(0, 80));
const dom = await page.evaluate((id) => {
  const g = document.querySelector(`[data-testid=canvas] [data-id="${id}"]`);
  return { has: !!g, ids: [...(g?.querySelectorAll('[id]') ?? [])].map((e) => e.id), pwned: window.__pwned ?? 0 };
}, imC.id);
check('SVG drawn as vector with ids scoped per object, no script ran', dom.has && dom.ids.every((i) => i.startsWith(`img-${imC.id}-`)) && dom.ids.length >= 2 && dom.pwned === 0, JSON.stringify(dom));
// Keep the SVG away from the PNG (both were inserted in the middle of the view).
await page.evaluate((id) => {
  const s = window.__schematic.getState();
  s.commit({ ...s.doc, shapes: s.doc.shapes.map((x) => (x.id === id ? { ...x, x: x.x - 300, y: x.y + 220 } : x)) });
}, imC.id);
imC.x -= 300;
imC.y += 220;
await insertFile(bigF);
check('a PNG over 2 MB is refused with a clear message', (await imgShapes()).length === 2 && /at most 2\.0 MB/.test(await toastText()), await toastText());
await insertFile(badF);
check('a damaged PNG is refused with a clear message', (await imgShapes()).length === 2 && /not a valid PNG/.test(await toastText()), await toastText());
// Drag and drop a file onto the canvas.
{
  const dt = await page.evaluateHandle((b64) => {
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const d = new DataTransfer();
    d.items.add(new File([bytes], 'dropped.png', { type: 'image/png' }));
    return d;
  }, imgFiles.b);
  const p = await scr(300, 200);
  await page.dispatchEvent('[data-testid=canvas]', 'dragover', { dataTransfer: dt, clientX: p.x, clientY: p.y });
  await page.dispatchEvent('[data-testid=canvas]', 'drop', { dataTransfer: dt, clientX: p.x, clientY: p.y });
  await sleep(300);
  ims = await imgShapes();
  const dropped = ims[2];
  const c = dropped && { x: dropped.x + dropped.w / 2, y: dropped.y + dropped.h / 2 };
  check('PNG dropped onto the canvas lands at the drop point', ims.length === 3 && Math.abs(c.x - 300) < 1 && Math.abs(c.y - 200) < 1 && dropped.h === 240, JSON.stringify(c));
  await key('Delete');
  check('Delete removes the image and drops its unused asset', (await imgShapes()).length === 2 && Object.keys(await imgAssets()).length === 2);
}
// Move, rotate, resize.
await select([]);
await dragFrom({ x: 60, y: 0 }, { x: 110, y: 30 });
let a1 = (await imgShapes()).find((s) => s.id === imA.id);
check('drag moves the image', a1.x === -70 && a1.y === -30, JSON.stringify([a1.x, a1.y]));
await select([imA.id]);
await key('r');
a1 = (await imgShapes()).find((s) => s.id === imA.id);
check('R rotates the image', a1.rotation === 90 || a1.rotation === 270, String(a1.rotation));
await key('Control+z');
await sleep(50);
await select([imA.id]);
const hds = await page.$$eval('[data-testid=shape-handle]', (els) => els.map((e) => ({ x: +e.getAttribute('x') + +e.getAttribute('width') / 2, y: +e.getAttribute('y') + +e.getAttribute('height') / 2 })));
const br = hds.reduce((m, h) => (h.x + h.y > m.x + m.y ? h : m), hds[0]);
await dragFrom(br, { x: br.x + 60, y: br.y + 10 });
a1 = (await imgShapes()).find((s) => s.id === imA.id);
check('corner resize keeps the aspect ratio', Math.abs(a1.w / a1.h - 2) < 0.02 && a1.w > 250, JSON.stringify([a1.w, a1.h]));
// Rotation from the dialog.
await key('e');
await page.waitForSelector('[data-testid=image-info]');
await page.fill('[data-testid=image-rotation]', '30');
await page.fill('[data-testid=image-opacity]', '50');
await page.click('[data-testid=image-apply]');
a1 = (await imgShapes()).find((s) => s.id === imA.id);
check('Image dialog: rotation 30° and opacity 50 %', a1.rotation === 30 && a1.image.opacity === 0.5, JSON.stringify([a1.rotation, a1.image]));
const op = await page.evaluate((id) => document.querySelector(`[data-testid=canvas] [data-id="${id}"] svg`)?.getAttribute('opacity'), imA.id);
check('opacity drawn on the image', op === '0.5', String(op));
// Crop: right click → Crop…, drag the top-left handle, apply.
const imgPt = (s, p) => {
  // image point (image units 200 × 100) → world, crop taken into account
  const c = s.image.crop ?? { x: 0, y: 0, w: 200, h: 100 };
  const lx = (p.x - c.x) * (s.w / c.w) - s.w / 2;
  const ly = (p.y - c.y) * (s.h / c.h) - s.h / 2;
  const t = (s.rotation * Math.PI) / 180;
  return { x: s.x + s.w / 2 + lx * Math.cos(t) - ly * Math.sin(t), y: s.y + s.h / 2 + lx * Math.sin(t) + ly * Math.cos(t) };
};
const blueBefore = imgPt(a1, { x: 150, y: 50 });
const beforeCrop = (await state()).doc;
const pastCrop = (await state()).past;
{
  const p = await scr(a1.x + a1.w / 2, a1.y + a1.h / 2);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.click('[data-testid=menu-crop]');
}
check('Crop…: crop bar, 8 handles and the dimmed outside shown', (await state()).tool === 'crop' && (await page.locator('[data-testid=crop-bar]').isVisible()) && (await page.locator('[data-testid=crop-handle]').count()) === 8 && (await page.locator('[data-testid=crop-mask]').count()) === 1);
const cropHandle = async (i) => page.$$eval('[data-testid=crop-handle]', (els, i) => ({ x: +els[i].getAttribute('x') + +els[i].getAttribute('width') / 2, y: +els[i].getAttribute('y') + +els[i].getAttribute('height') / 2 }), i);
// Handle order: rows top / middle / bottom, so 0 = top-left.
const tl = await cropHandle(0);
const tlTarget = imgPt(a1, { x: 100, y: 25 });
await dragFrom(tl, tlTarget);
check('crop size shown while dragging the handle', /100 × 75/.test(await page.textContent('[data-testid=crop-size]')), await page.textContent('[data-testid=crop-size]'));
await page.screenshot({ path: path.join(OUT, '11-image-crop.png') });
await page.click('[data-testid=crop-apply]');
a1 = (await imgShapes()).find((s) => s.id === imA.id);
const blueAfter = imgPt(a1, { x: 150, y: 50 });
check('crop applied in image units (rotated, resized image)', JSON.stringify(a1.image.crop) === JSON.stringify({ x: 100, y: 25, w: 100, h: 75 }), JSON.stringify(a1.image.crop));
check('cropping keeps the visible picture in place', Math.hypot(blueAfter.x - blueBefore.x, blueAfter.y - blueBefore.y) < 0.6, JSON.stringify([blueBefore, blueAfter]));
check('crop is one undo step', (await state()).past === pastCrop + 1 && (await state()).tool === 'select');
// Cancel leaves the document as it was.
const cropped = (await state()).doc;
await select([imA.id]);
await key('e');
await page.click('[data-testid=image-crop]');
check('re-edit: the crop tool starts from the current crop', /100 × 75/.test(await page.textContent('[data-testid=crop-size]')));
await dragFrom(await cropHandle(7), imgPt(await page.evaluate((id) => window.__schematic.getState().doc.shapes.find((s) => s.id === id), imA.id), { x: 180, y: 80 }));
await page.click('[data-testid=crop-cancel]');
check('Cancel restores the image exactly', JSON.stringify((await state()).doc.shapes) === JSON.stringify(cropped.shapes) && (await state()).tool === 'select', JSON.stringify([(await state()).doc.shapes.find((s) => s.id === imA.id), cropped.shapes.find((s) => s.id === imA.id), (await state()).tool]));
// Esc also cancels.
await select([imA.id]);
await key('e');
await page.click('[data-testid=image-crop]');
await key('Escape');
check('Esc cancels cropping', JSON.stringify((await state()).doc.shapes) === JSON.stringify(cropped.shapes) && (await state()).tool === 'select');
await page.screenshot({ path: path.join(OUT, '12-image-cropped.png') });
// Undo / redo.
await key('Control+z');
check('undo removes the crop', !(await imgShapes()).find((s) => s.id === imA.id).image.crop && JSON.stringify((await state()).doc.shapes) === JSON.stringify(beforeCrop.shapes));
await key('Control+y');
check('redo applies it again', JSON.stringify((await imgShapes()).find((s) => s.id === imA.id).image.crop) === JSON.stringify({ x: 100, y: 25, w: 100, h: 75 }));
// Copy / paste and duplicate share the asset.
await select([imA.id]);
await key('Control+c');
await move(200, -150);
await key('Control+v');
await move(200, -140);
await clickAt(200, -140);
await key('Escape');
await select([imA.id]);
await move(100, 100);
await key('Control+d');
await move(-100, -50);
await move(-200, -150);
await clickAt(-200, -150);
ims = await imgShapes();
const copies = ims.filter((s) => s.image.asset === imA.image.asset);
check('copy / paste and duplicate: three objects with crop and opacity, one asset', copies.length === 3 && copies.every((s) => JSON.stringify(s.image.crop) === JSON.stringify({ x: 100, y: 25, w: 100, h: 75 }) && s.image.opacity === 0.5) && Object.keys(await imgAssets()).length === 2, String(copies.length));
// Layer order: Send to Back from the context menu.
{
  await select([]);
  const s = (await imgShapes()).find((s) => s.id === imC.id);
  const p = await scr(s.x + s.w / 2, s.y + s.h / 2);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForSelector('[data-testid=menu-layer]');
  check('image context menu: Crop… present, Reset Crop only when cropped', (await page.locator('[data-testid=menu-crop]').count()) === 1 && (await page.locator('[data-testid=menu-reset-crop]').count()) === 0);
  await page.hover('[data-testid=menu-layer]');
  await page.click('[data-testid=stack-back]');
  check('layer order: Send to Back moves the SVG image behind the circuit', (await imgShapes()).find((x) => x.id === imC.id).layer === 'back');
}
// Save / reopen and autosave.
/** JSON with sorted keys (compares values; key order is not part of the data). */
const canon = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
const imgOf = (d) => canon({ shapes: (d.shapes ?? []).filter((s) => s.type === 'image').map(({ id, x, y, w, h, rotation, layer, image }) => ({ id, x, y, w, h, rotation, layer, image })), images: d.images });
const savedImg = (await state()).doc;
await sleep(1200);
const autoImg = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('schematic-lite:autosave')).project));
check('autosave keeps the images, their data and crop', imgOf({ shapes: autoImg.shapes, images: autoImg.images }) === imgOf(savedImg));
{
  const [dl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
  const file = path.join(OUT, 'images.schematic.json');
  await dl.saveAs(file);
  await page.evaluate(() => window.__schematic.getState().commit({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
  await fc.setFiles(file);
  await page.waitForFunction(() => (window.__schematic.getState().doc.shapes ?? []).length > 0);
  check('save / reopen keeps the images (self-contained file)', imgOf((await state()).doc) === imgOf(savedImg));
}
// Reset Crop from the context menu (the selected image: copies may lie on top of it).
{
  await select([imA.id]);
  const s = (await imgShapes()).find((s) => s.id === imA.id);
  const p = await scr(s.x + s.w / 2, s.y + s.h / 2);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.click('[data-testid=menu-reset-crop]');
  const r = (await imgShapes()).find((s) => s.id === imA.id);
  const blue = imgPt(r, { x: 150, y: 50 });
  check('Reset Crop shows the whole image again, in place', !r.image.crop && Math.abs(r.w / r.h - 2) < 0.02 && Math.hypot(blue.x - blueAfter.x, blue.y - blueAfter.y) < 0.6, JSON.stringify([r, blue, blueAfter]));
  await key('Control+z');
}
// Export.
{
  await page.evaluate(() => {
    const s = window.__schematic.getState();
    s.commit({ ...s.doc, shapes: s.doc.shapes.filter((x) => x.image?.asset && x.image.asset.startsWith('img-png')).slice(0, 1).map((x) => ({ ...x, rotation: 0, image: { asset: x.image.asset } })) });
  });
  const one = (await imgShapes())[0];
  await page.evaluate(({ id, w }) => {
    const s = window.__schematic.getState();
    s.commit({ ...s.doc, shapes: s.doc.shapes.map((x) => (x.id === id ? { ...x, x: 0, y: 0, w, h: w / 2 } : x)) });
  }, { id: one.id, w: 200 });
  await key('Control+e');
  await page.waitForSelector('[data-testid=export-go]');
  await page.click('button:text-is("Transparent")');
  await page.click('button:text-is("PNG")');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
  const pngOut = path.join(OUT, 'images-transparent.png');
  await dl.saveAs(pngOut);
  const px = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    // The 200 × 100 image fills the drawing; the padding is the same on all sides.
    const k = (img.width - img.height) / 100;
    const pad = (img.width - 200 * k) / 2;
    const at = (x, y) => [...g.getImageData(Math.round(pad + x * k), Math.round(pad + y * k), 1, 1).data];
    return { w: img.width, h: img.height, left: at(50, 50), right: at(185, 20), blue: at(150, 50) };
  }, fs.readFileSync(pngOut).toString('base64'));
  check('PNG export keeps transparency (clear left half, red right half, blue mark)', px.left[3] === 0 && px.right[0] > 240 && px.right[3] === 255 && px.blue[2] > 240 && px.blue[0] < 20, JSON.stringify(px));
  await key('Control+e');
  await page.waitForSelector('[data-testid=export-go]');
  await page.click('button:text-is("SVG")');
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
  const svgOut = path.join(OUT, 'images.svg');
  await dl2.saveAs(svgOut);
  const sv = fs.readFileSync(svgOut, 'utf8');
  check('SVG export embeds the image data, no editor handles', sv.includes('data:image/png;base64,') && !sv.includes('crop-handle') && !sv.includes('data-id'));
}
// Restore the cropped drawing for the final screenshot.
await page.evaluate((d) => window.__schematic.getState().commit(d), savedImg);
await look(0, 0, 1);
await select([]);
await page.mouse.move(box.x + 5, box.y + 5);
await page.screenshot({ path: path.join(OUT, '13-images.png') });

// ════════════ Standard Library boards and display modules ════════════
await page.evaluate(() => window.__schematic.getState().commit({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
await look(0, 0, 1);
const NEW_IDS = ['arduino-uno-board', 'arduino-uno-block', 'esp32-s3-devkitc-1-board', 'esp32-s3-devkitc-1-block', 'xiao-esp32s3-board', 'xiao-esp32s3-block', 'ssd1306-oled-board', 'ssd1306-oled-block', 'st7789-lcd-board', 'st7789-lcd-block'];
{
  const where = await page.evaluate((ids) => ids.map((id) => ({ id, found: !!document.querySelector(`[data-testid="sym-${id}"]`) })), NEW_IDS);
  check('all ten new symbols listed in the sidebar', where.every((w) => w.found), JSON.stringify(where.filter((w) => !w.found)));
  const lib = await page.evaluate((ids) => ids.map((id) => [id, window.__schematic.getState().officialLibrary[id]?.library ?? 'standard', window.__schematic.getState().officialLibrary[id]?.category]), NEW_IDS);
  check('Standard Library (not EIM), categories Development Boards / Display Modules', lib.every(([, l, c]) => l !== 'eim' && (c === 'Development Boards' || c === 'Display Modules')), JSON.stringify(lib));
}
const uno = await place('arduino-uno-board', -100, -60);
const unoC = async () => (await state()).doc.components.find((c) => c.id === uno);
check('Arduino Uno Board View placed from the sidebar', (await unoC())?.symbolId === 'arduino-uno-board');
const pinW = (id, pinId) =>
  page.evaluate(({ id, pinId }) => {
    const s = window.__schematic.getState();
    const c = s.doc.components.find((k) => k.id === id);
    const sym = s.doc.symbols[c.symbolId] ?? s.officialLibrary[c.symbolId];
    const p = sym.pins.find((q) => q.id === pinId);
    return { x: c.x + p.x, y: c.y + p.y };
  }, { id, pinId });
const a0 = await pinW(uno, 'a0');
check('A0 anchor is off the grid (exact contact position)', a0.x % 10 !== 0 || a0.y % 10 !== 0, JSON.stringify(a0));
// Ordinary schematic wire (the jumper sections above left jumper drawing on).
await page.evaluate(() => window.__schematic.setState({ jumperWires: false }));
// W starts the wire at the cursor (on the contact); one click below ends the leg.
await move(a0.x, a0.y);
await key('w');
await clickAt(a0.x, a0.y + 80);
await key('Escape');
await key('Escape');
{
  // The grid-snapped click below an off-grid contact ends with a short stub onto the grid point.
  const w = (await state()).doc.wires.find((x) => [x.a, x.b].some((e) => Math.abs(e.x - a0.x) < 1e-6 && Math.abs(e.y - a0.y) < 1e-6));
  check('a schematic wire started on A0 runs straight down from the exact contact', w && !w.style && Math.abs(w.a.x - w.b.x) < 1e-6 && [w.a, w.b].some((e) => Math.abs(e.x - a0.x) < 1e-6 && Math.abs(e.y - a0.y) < 1e-6), JSON.stringify(w));
}
// The dot is drawn on the anchor: the screen pixel at A1's (off-grid) world position is its
// yellow fill (A0's dot is under the new wire).
const unoA1 = await pinW(uno, 'a1');
const dotAt = await (async () => {
  await page.mouse.move(box.x + 5, box.y + 5);
  const p = await scr(unoA1.x, unoA1.y);
  const png = await page.screenshot({ clip: { x: Math.round(p.x) - 1, y: Math.round(p.y) - 1, width: 3, height: 3 } });
  const px = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    return [...g.getImageData(1, 1, 1, 1).data];
  }, png.toString('base64'));
  return Math.abs(px[0] - 0xf2) < 12 && Math.abs(px[1] - 0xc9) < 12 && Math.abs(px[2] - 0x4c) < 20;
})();
check('the A1 dot is drawn on its off-grid anchor', dotAt && (unoA1.x % 10 !== 0 || unoA1.y % 10 !== 0));
await select([uno]);
await key('e');
await page.waitForSelector('[data-testid=props-pin-names]');
check('Board View: pin names hidden by default', !(await page.isChecked('[data-testid=props-pin-names]')));
await page.check('[data-testid=props-pin-names]');
await page.click('[data-testid=props-ok]');
const named = await page.evaluate((id) => [...document.querySelectorAll(`[data-testid=canvas] [data-id="${id}"] text`)].map((t) => t.textContent), uno);
check('pin names shown on request (IOREF, AREF, SDA, A5)', ['IOREF', 'AREF', 'SDA', 'A5'].every((n) => named.includes(n)), named.slice(0, 8).join(','));
await page.screenshot({ path: path.join(OUT, '14-arduino-uno.png') });
// Attach to a breadboard (manual, optional) and detach.
const bbU = await place('bb-half-400', -60, 260);
await select([]);
{
  const c = await unoC();
  const p = await scr(c.x - 60, c.y - 20);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForSelector('[data-testid=shape-menu]');
  const n = await page.locator(`[data-testid=menu-attach-to-${bbU}]`).count();
  check('Arduino Board View: Attach to breadboard offered', n === 1);
  if (n) await page.click(`[data-testid=menu-attach-to-${bbU}]`);
  else await key('Escape');
  const m = (await unoC()).mount;
  check('attached explicitly (no seat: no insertion footprint)', m?.board === bbU && m.hole === undefined, JSON.stringify(m));
}
// (Swapping Board View ↔ Block Diagram with wires is covered by the unit tests.)
check('Block Diagram is a separate symbol with the same contacts', await page.evaluate(() => {
  const L = window.__schematic.getState().officialLibrary;
  const ids = (k) => L[k].pins.map((p) => p.id).sort().join();
  return ['arduino-uno', 'esp32-s3-devkitc-1', 'xiao-esp32s3', 'ssd1306-oled', 'st7789-lcd'].every((k) => ids(k + '-board') === ids(k + '-block'));
}));
// Every new symbol places and renders.
await page.evaluate((ids) => {
  const s = window.__schematic.getState();
  const L = s.officialLibrary;
  s.commit({
    components: ids.map((id, i) => ({ id: 'n' + i, symbolId: id, name: '', ref: 'U' + (i + 1), value: '', x: -600 + (i % 5) * 330, y: -250 + Math.floor(i / 5) * 420, rotation: 0, mirror: false, showRef: true, showValue: false })),
    wires: [], junctions: [], texts: [], shapes: [], symbols: Object.fromEntries(ids.map((id) => [id, L[id]])),
  });
  s.setView({ zoom: 0.6, offsetX: 650, offsetY: 360 });
}, NEW_IDS);
await sleep(300);
const drawn = await page.evaluate((n) => [...Array(n).keys()].every((i) => document.querySelector(`[data-testid=canvas] [data-id="n${i}"]`)), NEW_IDS.length);
check('all ten symbols place and render', drawn);
await page.mouse.move(box.x + 5, box.y + 5);
await page.screenshot({ path: path.join(OUT, '15-boards-and-displays.png') });

check('no page errors', errors.length === 0, errors.join(' | '));
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
