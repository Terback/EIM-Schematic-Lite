// EIM Schematic Lite v0.9.5 checks, Microsoft Edge via playwright-core:
// Graphics rotation handle / R / Properties, and resize geometry (artwork = box) on canvas and in
// PNG / SVG exports.
//   node v095.mjs <app url> <output folder>
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-v095';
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
await page.waitForFunction(() => !!window.__schematic && Object.keys(window.__schematic.getState().officialLibrary).length > 0);
await sleep(600);
const state = () => page.evaluate(() => { const s = window.__schematic.getState(); return { doc: s.doc, tool: s.tool, view: s.view, selection: s.selection, past: s.past.length }; });
const box = await page.locator('[data-testid=canvas]').boundingBox();
const look = (x, y, zoom) => page.evaluate((v) => window.__schematic.getState().setView(v), { zoom, offsetX: box.width / 2 - x * zoom, offsetY: box.height / 2 - y * zoom });
const scr = async (x, y) => { const v = (await state()).view; return { x: box.x + v.offsetX + x * v.zoom, y: box.y + v.offsetY + y * v.zoom }; };
const shape = async (id) => (await state()).doc.shapes.find((s) => s.id === id);
const graphic = (id, template, x, y, w, h, extra = {}) => ({
  id, type: 'graphic', x, y, w, h, rotation: 0, stroke: null, strokeWidth: 1.5, dash: 'solid', fill: '#e53935', fillOpacity: 1, layer: 'front',
  graphic: { template, ...(template.startsWith('arrow-') ? {} : {}) }, ...extra,
});
const setDoc = (shapes) => page.evaluate((shapes) => { const s = window.__schematic.getState(); s.commit({ components: [], wires: [], junctions: [], texts: [], shapes, symbols: {} }); s.setSelection([]); }, shapes);
const select = (ids) => page.evaluate((ids) => window.__schematic.getState().setSelection(ids), ids);
const center = (s) => ({ x: s.x + s.w / 2, y: s.y + s.h / 2 });
const near = (a, b, t = 0.01) => Math.abs(a - b) <= t;

/** Bounds (world units) of the red artwork painted on the canvas inside the given world rect. */
async function redBounds(r) {
  const a = await scr(r.x, r.y);
  const b = await scr(r.x + r.w, r.y + r.h);
  const clip = { x: Math.floor(a.x), y: Math.floor(a.y), width: Math.ceil(b.x - a.x), height: Math.ceil(b.y - a.y) };
  const png = (await page.screenshot({ clip })).toString('base64');
  const px = await page.evaluate(async (png) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + png;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < c.height; y++)
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        if (d[i] > 170 && d[i + 1] < 110 && d[i + 2] < 110) {
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
      }
    return { x0, y0, x1: x1 + 1, y1: y1 + 1 };
  }, png);
  const z = (await state()).view.zoom;
  const v = (await state()).view;
  const wx = (sx) => (sx + clip.x - box.x - v.offsetX) / z;
  const wy = (sy) => (sy + clip.y - box.y - v.offsetY) / z;
  return { x0: wx(px.x0), y0: wy(px.y0), x1: wx(px.x1), y1: wy(px.y1) };
}
const within = (rb, s, tol) => {
  // Axis-aligned world box of the (possibly rotated by a multiple of 90°) shape.
  const c = center(s);
  const swap = s.rotation % 180 === 90;
  const w = swap ? s.h : s.w;
  const h = swap ? s.w : s.h;
  const d = [rb.x0 - (c.x - w / 2), rb.y0 - (c.y - h / 2), c.x + w / 2 - rb.x1, c.y + h / 2 - rb.y1];
  return { ok: d.every((v) => Math.abs(v) <= tol), d: d.map((v) => Math.round(v * 10) / 10) };
};
await page.evaluate(() => window.__schematic.getState().setSettings({ snap: false }));

// ════════════ Rotation handle ════════════
await setDoc([graphic('g', 'arrow-curved', 0, 0, 90, 50)]);
await look(45, 25, 2);
await select(['g']);
await sleep(100);
check('selected graphic shows a rotation handle', (await page.locator('[data-testid=rotate-handle]').count()) === 1);
{
  const s0 = await shape('g');
  const hb = await page.locator('[data-testid=rotate-handle]').boundingBox();
  const c = await scr(center(s0).x, center(s0).y);
  check('handle sits above the top edge centre', near(hb.x + hb.width / 2, c.x, 1) && hb.y + hb.height / 2 < (await scr(0, 0)).y);
  const past0 = (await state()).past;
  // Drag the handle to the right of the centre (90°) via a 60° point.
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  const p60 = await scr(center(s0).x + Math.sin(Math.PI / 3) * 80, center(s0).y - Math.cos(Math.PI / 3) * 80);
  await page.mouse.move(p60.x, p60.y, { steps: 8 });
  const mid = await state();
  check('dragging rotates live, status bar shows Rotate and the angle', mid.tool.kind === 'rotate' && near((await shape('g')).rotation, 60, 1) && (await page.locator('[data-testid=rotate-angle]').count()) === 1, String((await shape('g')).rotation));
  await page.mouse.up();
  const s1 = await shape('g');
  check('rotation about the centre: position and size unchanged', near(center(s1).x, center(s0).x) && near(center(s1).y, center(s0).y) && s1.w === 90 && s1.h === 50, JSON.stringify(s1));
  check('one undo step', (await state()).past === past0 + 1);
  // Shift: 15° steps.
  const hb2 = await page.locator('[data-testid=rotate-handle]').boundingBox();
  await page.mouse.move(hb2.x + hb2.width / 2, hb2.y + hb2.height / 2);
  await page.mouse.down();
  await page.keyboard.down('Shift');
  const p = await scr(center(s0).x + 80 * Math.sin((107 * Math.PI) / 180), center(s0).y - 80 * Math.cos((107 * Math.PI) / 180));
  await page.mouse.move(p.x, p.y, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  check('Shift snaps to 15° steps', (await shape('g')).rotation === 105, String((await shape('g')).rotation));
  // Esc cancels a drag in progress.
  const hb3 = await page.locator('[data-testid=rotate-handle]').boundingBox();
  await page.mouse.move(hb3.x + hb3.width / 2, hb3.y + hb3.height / 2);
  await page.mouse.down();
  const q = await scr(center(s0).x - 80, center(s0).y + 5);
  await page.mouse.move(q.x, q.y, { steps: 5 });
  await key('Escape');
  await page.mouse.up();
  check('Esc cancels the rotation drag', (await shape('g')).rotation === 105 && (await state()).tool.kind === 'select', String((await shape('g')).rotation));
  await key('Control+z');
  check('Ctrl+Z undoes the rotation', (await shape('g')).rotation === 60, String((await shape('g')).rotation));
}
// Properties stay in sync both ways.
await select(['g']);
await key('e');
await page.waitForSelector('[data-testid=shape-rotation]');
check('Properties show the handle rotation', (await page.inputValue('[data-testid=shape-rotation]')) === '60');
await page.fill('[data-testid=shape-rotation]', '120');
await page.click('[data-testid=shape-ok]');
check('Properties rotation applies to the graphic', (await shape('g')).rotation === 120);
// R: 90° about the centre (selection, then hover).
{
  const s0 = await shape('g');
  await select(['g']);
  await key('r');
  const s1 = await shape('g');
  check('R rotates the selected graphic 90° about its centre', s1.rotation === 30 && near(center(s1).x, center(s0).x) && near(center(s1).y, center(s0).y), String(s1.rotation));
  await select([]);
  const c = await scr(center(s1).x, center(s1).y);
  await page.mouse.move(c.x, c.y, { steps: 3 });
  await key('r');
  check('R rotates the hovered graphic', (await shape('g')).rotation === 300, String((await shape('g')).rotation));
}
check('no rotation handle on ordinary shapes', await (async () => {
  await setDoc([{ id: 'r', type: 'rect', x: 0, y: 0, w: 80, h: 50, rotation: 0, stroke: '#1e88e5', strokeWidth: 2, dash: 'solid', fill: null, fillOpacity: 0.25, layer: 'front' }]);
  await select(['r']);
  await sleep(50);
  return (await page.locator('[data-testid=rotate-handle]').count()) === 0;
})());

// ════════════ Resize geometry: artwork = box on the canvas ════════════
await setDoc([graphic('c', 'arrow-curved', 0, 0, 90, 50)]);
await look(120, 60, 2);
await select(['c']);
await sleep(100);
{
  const rb = await redBounds({ x: -40, y: -40, w: 170, h: 130 });
  const w = within(rb, await shape('c'), 1.2);
  check('curved arrow: painted artwork = selection box', w.ok, JSON.stringify(w.d));
}
// Horizontal, vertical and corner handle drags.
const dragHandle = async (id, hx, hy, dx, dy) => {
  const s = await shape(id);
  const c = center(s);
  const a = s.rotation * Math.PI / 180;
  const lx = hx * s.w / 2;
  const ly = hy * s.h / 2;
  const wx = c.x + lx * Math.cos(a) - ly * Math.sin(a);
  const wy = c.y + lx * Math.sin(a) + ly * Math.cos(a);
  const p = await scr(wx, wy);
  const q = await scr(wx + dx, wy + dy);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(q.x, q.y, { steps: 6 });
  await page.mouse.up();
};
for (const [name, hx, hy, dx, dy] of [['horizontal', 1, 0, 150, 0], ['vertical', 0, 1, 0, 90], ['corner', -1, -1, 40, 20]]) {
  await dragHandle('c', hx, hy, dx, dy);
  const s = await shape('c');
  await look(center(s).x, center(s).y, Math.min(2, 1000 / (s.w + 80), 700 / (s.h + 80)));
  await sleep(80);
  const rb = await redBounds({ x: s.x - 30, y: s.y - 30, w: s.w + 60, h: s.h + 60 });
  const w = within(rb, s, 1.5);
  check(`${name} stretch: artwork stays exactly in the box`, w.ok, JSON.stringify({ size: [s.w, s.h], d: w.d }));
}
await page.screenshot({ path: path.join(OUT, 'curved-stretched.png') });
// Rotate then resize: still exact.
await select(['c']);
await key('r');
await dragHandle('c', 1, 0, 0, -60);
{
  const s = await shape('c');
  await look(center(s).x, center(s).y, Math.min(2, 1000 / (s.h + 80), 700 / (s.w + 80)));
  await sleep(80);
  const rb = await redBounds({ x: center(s).x - s.h / 2 - 30, y: center(s).y - s.w / 2 - 30, w: s.h + 60, h: s.w + 60 });
  const w = within(rb, s, 1.5);
  check('rotated 90° then resized: artwork matches the rotated box', s.rotation === 270 && w.ok, JSON.stringify({ rot: s.rotation, size: [s.w, s.h], d: w.d }));
  await page.screenshot({ path: path.join(OUT, 'curved-rotated-resized.png') });
}
// Locked aspect (rotate arrow) on a side handle.
await setDoc([graphic('k', 'arrow-rotate-cw', 0, 0, 50, 50, { fill: '#e53935', lockAspect: true })]);
await look(60, 40, 2);
await select(['k']);
await dragHandle('k', 1, 0, 50, 0);
{
  const s = await shape('k');
  check('aspect-locked graphic keeps its proportions', near(s.w, s.h) && s.w > 90, JSON.stringify([s.w, s.h]));
  const rb = await redBounds({ x: s.x - 30, y: s.y - 30, w: s.w + 60, h: s.h + 60 });
  const w = within(rb, s, 1.5);
  check('rotate arrow artwork = box after resize', w.ok, JSON.stringify(w.d));
}

// ════════════ Exports match the canvas ════════════
await setDoc([
  graphic('e1', 'arrow-curved', 0, 0, 240, 60),
  graphic('e2', 'arrow-u-turn', 300, 0, 150, 60, { rotation: 37 }),
  graphic('e3', 'callout-oval', 0, 120, 200, 90, { fill: '#ffffff', stroke: '#1f2937' }),
]);
await look(220, 100, 1.5);
await select([]);
await sleep(100);
const canvasMarkup = await page.evaluate(() =>
  ['e1', 'e2', 'e3'].map((id) => document.querySelector(`[data-testid=canvas] [data-id="${id}"]`)?.outerHTML ?? ''),
);
const exportAs = async (fmt, name) => {
  await key('Control+e');
  await page.waitForSelector('[data-testid=export-go]');
  if (await page.locator('[data-testid=export-area-drawing]').count()) await page.click('[data-testid=export-area-drawing]');
  await page.click(`button:text-is("${fmt}")`);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
  await dl.saveAs(path.join(OUT, name));
  return path.join(OUT, name);
};
const svg = fs.readFileSync(await exportAs('SVG', 'graphics.svg'), 'utf8');
{
  // Same geometry: every polygon / path / transform of the canvas graphics appears in the export.
  const geo = (m) => [...m.matchAll(/ (points|d|transform)="([^"]+)"/g)].map((x) => x[0]);
  const parts = canvasMarkup.flatMap(geo);
  const missing = parts.filter((p) => !svg.includes(p));
  check('SVG export draws the graphics with the canvas geometry', canvasMarkup.every(Boolean) && parts.length > 6 && !missing.length && !svg.includes('rotate-handle'), missing.slice(0, 2).join(' | '));
  // Rasterise the exported SVG: the red curved arrow fills its share of the export like on canvas.
  const r = await page.evaluate(async (svg) => {
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode();
    const vb = svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
    const k = 4;
    const c = document.createElement('canvas');
    c.width = vb[2] * k;
    c.height = vb[3] * k;
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < c.height / 2; y++)
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        if (d[i] > 170 && d[i + 1] < 110 && d[i + 2] < 110 && x / k + vb[0] < 260) {
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
      }
    return { x0: x0 / k + vb[0], y0: y0 / k + vb[1], x1: (x1 + 1) / k + vb[0], y1: (y1 + 1) / k + vb[1] };
  }, svg);
  const d = [r.x0 - 0, r.y0 - 0, 240 - r.x1, 60 - r.y1].map((v) => Math.round(v * 10) / 10);
  check('SVG export: curved arrow artwork = its box', d.every((v) => Math.abs(v) <= 0.5), JSON.stringify(d));
}
const png = await exportAs('PNG', 'graphics.png');
{
  const b64 = fs.readFileSync(png).toString('base64');
  const r = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    c.getContext('2d').drawImage(img, 0, 0);
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    // Red pixels in the top-left part (the curved arrow only).
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < c.height * 0.4; y++)
      for (let x = 0; x < c.width * 0.5; x++) {
        const i = (y * c.width + x) * 4;
        if (d[i] > 170 && d[i + 1] < 110 && d[i + 2] < 110) {
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
      }
    return { w: x1 - x0 + 1, h: y1 - y0 + 1, W: c.width };
  }, b64);
  check('PNG export: curved arrow keeps the box proportions (240 × 60)', Math.abs(r.w / r.h - 4) < 0.08, JSON.stringify(r));
}
await page.screenshot({ path: path.join(OUT, 'export-scene.png') });

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
