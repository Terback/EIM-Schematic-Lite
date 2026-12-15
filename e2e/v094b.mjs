// EIM Schematic Lite v0.9.4 (second part) checks, Microsoft Edge via playwright-core:
// Smart Guides (move / resize), Align & Distribute, Graphics & Icons Library.
//   node v094b.mjs <app url> <output folder>
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-v094b';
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
const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};
const key = (k) => page.keyboard.press(k);
const sleep = (ms) => page.waitForTimeout(ms);
await page.goto(BASE);
await page.waitForFunction(() => !!window.__schematic && Object.keys(window.__schematic.getState().officialLibrary).length > 0);
await sleep(600);
const state = () => page.evaluate(() => { const s = window.__schematic.getState(); return { doc: s.doc, tool: s.tool, guides: s.guides, view: s.view, selection: s.selection }; });
const box = await page.locator('[data-testid=canvas]').boundingBox();
const look = (x, y, zoom) => page.evaluate((v) => window.__schematic.getState().setView(v), { zoom, offsetX: box.width / 2 - x * zoom, offsetY: box.height / 2 - y * zoom });
const scr = async (x, y) => { const v = (await state()).view; return { x: box.x + v.offsetX + x * v.zoom, y: box.y + v.offsetY + y * v.zoom }; };
const rect = (id, x, y, w, h, extra = {}) => ({ id, type: 'rect', x, y, w, h, rotation: 0, stroke: '#1e88e5', strokeWidth: 2, dash: 'solid', fill: '#bfdbfe', fillOpacity: 1, layer: 'front', ...extra });
const setDoc = (shapes) => page.evaluate((shapes) => { const s = window.__schematic.getState(); s.commit({ components: [], wires: [], junctions: [], texts: [], shapes, symbols: {} }); s.setSelection([]); }, shapes);
const shape = async (id) => (await state()).doc.shapes.find((s) => s.id === id);
await page.evaluate(() => window.__schematic.getState().setSettings({ snap: false }));

// ════════════ Smart Guides: move ════════════
await setDoc([rect('a', 0, 0, 100, 60), rect('b', 200, 150, 80, 40), rect('c', 400, 0, 100, 60)]);
await look(250, 100, 1.5);
{
  // Drag b so its left edge comes within a few pixels of a's left edge (x = 0).
  const p = await scr(240, 170);
  const q = await scr(240 - 197, 170);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(q.x, q.y, { steps: 10 });
  const mid = await state();
  check('guides shown while moving', mid.guides.some((g) => !g.kind) && (await page.locator('[data-testid=object-guide]').count()) > 0);
  await page.mouse.up();
  check('moved shape snaps to the left edge (Grid Snap off)', Math.abs((await shape('b')).x) < 0.01, String((await shape('b')).x));
  check('guides gone after the move', (await state()).guides.length === 0 && (await page.locator('[data-testid=object-guide]').count()) === 0);
}
{
  // Equal spacing: move b between a and c on their row.
  const p = await scr(40, 170);
  const q = await scr(40 + 207 + 3, 170 - 150 + 0);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(q.x, q.y, { steps: 10 });
  const gaps = (await state()).guides.filter((g) => g.kind === 'gap').length;
  await page.mouse.up();
  const b = await shape('b');
  check('equal spacing snaps between neighbours', Math.abs(b.x - 210) < 0.01, JSON.stringify([b.x, b.y, gaps]));
  check('equal-spacing marks shown', gaps >= 2, String(gaps));
}
{
  // Alt bypasses the guides.
  const b0 = await shape('b');
  const p = await scr(b0.x + 40, b0.y + 20);
  const q = await scr(b0.x + 40 + 3, b0.y + 20 + 80);
  await page.mouse.move(p.x, p.y);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.move(q.x, q.y, { steps: 8 });
  const g = (await state()).guides.length;
  await page.mouse.up();
  await page.keyboard.up('Alt');
  const b = await shape('b');
  check('Alt: no guides, no snapping', g === 0 && Math.abs(b.x - (b0.x + 3)) < 0.2, JSON.stringify([g, b.x]));
}
// Resize: right edge snaps to c's left edge / equal width.
await setDoc([rect('a', 0, 0, 100, 60), rect('b', 0, 150, 80, 40)]);
await page.evaluate(() => window.__schematic.getState().setSelection(['b']));
await sleep(100);
{
  const h = page.locator('[data-testid=shape-handle]').nth(4); // middle right (row 0,1 order: 3 top, 2 middle, 3 bottom)
  const hb = await h.boundingBox();
  const target = await scr(97, 170);
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x, hb.y + hb.height / 2, { steps: 8 });
  const g = (await state()).guides;
  await page.mouse.up();
  const b = await shape('b');
  check('resize snaps to equal width / edge', Math.abs(b.w - 100) < 0.01, JSON.stringify([b.w, g.length]));
  check('resize guides shown', g.length > 0);
}
await key('Escape');

// ════════════ Align & Distribute ════════════
await setDoc([rect('a', 0, 0, 40, 30), rect('b', 130, 60, 60, 20), rect('c', 300, 120, 20, 50)]);
await look(160, 80, 1.5);
const menuAlign = async (op) => {
  await page.evaluate(() => window.__schematic.getState().setSelection(['a', 'b', 'c']));
  const b = await shape('b');
  const p = await scr(b.x + b.w / 2, b.y + b.h / 2);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.hover('[data-testid=menu-align]');
  await page.click(`[data-testid=align-${op}]`);
};
await menuAlign('left');
let xs = await Promise.all(['a', 'b', 'c'].map(async (i) => (await shape(i)).x));
check('Align Left through the menu', xs.every((x) => x === 0), JSON.stringify(xs));
await key('Control+z');
check('one undo restores the positions', (await shape('b')).x === 130 && (await shape('c')).x === 300);
await menuAlign('dist-h');
{
  const [a, b, c] = await Promise.all(['a', 'b', 'c'].map(shape));
  check('Distribute Horizontally: equal gaps', Math.abs(b.x - (a.x + a.w) - (c.x - (b.x + b.w))) < 0.01, JSON.stringify([a.x, b.x, c.x]));
}
await menuAlign('match-size');
{
  const [a, b, c] = await Promise.all(['a', 'b', 'c'].map(shape));
  check('Match Size to the first selected', b.w === a.w && b.h === a.h && c.w === a.w && c.h === a.h, JSON.stringify([b.w, b.h, c.w, c.h]));
}
await page.screenshot({ path: path.join(OUT, 'align.png') });

// @@GRAPHICS@@

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
