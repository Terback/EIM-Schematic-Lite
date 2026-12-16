// EIM Schematic Lite v0.9.10 checks, Microsoft Edge via playwright-core: MPU6050 and AD9833
// modules (library, placement, every connection point accepts a wire, the AD9833 right-angle
// header included), the EIM logos in the Graphics & Icons gallery, and SVG / PNG export.
//   node v0910.mjs <app url> <output folder>
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-v0910';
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
await page.goto(BASE);
await page.waitForFunction(() => !!window.__schematic && Object.keys(window.__schematic.getState().officialLibrary).length > 0);
await sleep(600);
const state = () => page.evaluate(() => { const s = window.__schematic.getState(); return { doc: s.doc, tool: s.tool, view: s.view }; });
const box = await page.locator('[data-testid=canvas]').boundingBox();
const look = (x, y, zoom) => page.evaluate((v) => window.__schematic.getState().setView(v), { zoom, offsetX: box.width / 2 - x * zoom, offsetY: box.height / 2 - y * zoom });
const scr = async (x, y) => { const v = (await state()).view; return { x: box.x + v.offsetX + x * v.zoom, y: box.y + v.offsetY + y * v.zoom }; };
const clickAt = async (x, y) => { const p = await scr(x, y); await page.mouse.move(p.x, p.y, { steps: 3 }); await sleep(40); await page.mouse.click(p.x, p.y); await sleep(60); };
const IDS = ['mpu6050-module-board', 'mpu6050-module-block', 'ad9833-module-board', 'ad9833-module-block'];

// ── Library ──
{
  const cat = '[data-testid="cat-Sensors & Modules"]';
  const n = await Promise.all(IDS.map((id) => page.locator(`${cat} [data-testid="sym-${id}"]`).count()));
  check('Sensors & Modules lists the MPU6050 and AD9833 Board Views and Block Diagrams', n.every((v) => v === 1), n.join(','));
  for (const [q, id] of [['MPU6050', 'mpu6050-module-board'], ['GY-521', 'mpu6050-module-board'], ['AD9833', 'ad9833-module-board'], ['DDS', 'ad9833-module-block']]) {
    await page.fill('[data-testid=sidebar-search]', q);
    await sleep(120);
    check(`search "${q}" finds ${id}`, (await page.locator(`[data-testid=search-results] [data-testid="sym-${id}"]`).count()) === 1);
  }
  await page.fill('[data-testid=sidebar-search]', '');
  await page.evaluate(() => document.activeElement?.blur());
}

// ── Place all four and wire every connection point through the UI ──
await page.evaluate(() => { const s = window.__schematic.getState(); s.commit({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }); });
await look(300, 200, 1);
const SPOTS = { 'mpu6050-module-board': [80, 60], 'mpu6050-module-block': [80, 330], 'ad9833-module-board': [460, 60], 'ad9833-module-block': [520, 330] };
for (const id of IDS) {
  await page.click(`[data-testid="sym-${id}"]`);
  await clickAt(...SPOTS[id]);
  await key('Escape');
}
let st = await state();
check('all four placed', IDS.every((id) => st.doc.components.some((c) => c.symbolId === id)), st.doc.components.map((c) => c.symbolId).join());
const pinsOf = (symbolId) =>
  page.evaluate((sid) => {
    const s = window.__schematic.getState();
    const c = s.doc.components.find((k) => k.symbolId === sid);
    const sym = s.getSym(c.symbolId);
    return sym.pins.map((p) => ({ id: p.id, name: p.name, x: c.x + p.x, y: c.y + p.y }));
  }, symbolId);
await page.screenshot({ path: path.join(OUT, 'modules.png') });
for (const id of IDS) {
  const pins = await pinsOf(id);
  const before = (await state()).doc.wires.length;
  for (const p of pins) {
    // A short wire from the pin away from the part: click on the pin, then 30 units outward.
    const out = id.endsWith('board') ? (id.startsWith('ad9833') && p.name !== 'MCLK' && p.name !== 'VOUT' ? [40, 0] : [0, id.startsWith('ad9833') ? -30 : 30]) : [p.x < (SPOTS[id][0]) ? -30 : 30, 0];
    await key('w');
    await clickAt(p.x, p.y);
    await clickAt(p.x + out[0], p.y + out[1]);
    await page.mouse.dblclick((await scr(p.x + out[0], p.y + out[1])).x, (await scr(p.x + out[0], p.y + out[1])).y);
    await key('Escape');
    await key('Escape');
  }
  st = await state();
  const ends = st.doc.wires.flatMap((w) => [w.a, w.b]);
  const attached = pins.filter((p) => ends.some((e) => Math.abs(e.x - p.x) < 1e-6 && Math.abs(e.y - p.y) < 1e-6));
  check(`${id}: every connection point accepts a wire (${pins.length})`, attached.length === pins.length && st.doc.wires.length - before >= pins.length, `${attached.length}/${pins.length}: missing ${pins.filter((p) => !attached.includes(p)).map((p) => p.name).join(' ')}`);
  if (id === 'ad9833-module-board') {
    const header = pins.filter((p) => ['SFY', 'CLK', 'DAT', 'GND', 'VCC'].includes(p.name));
    check('AD9833 right-angle header (SFY, CLK, DAT, GND, VCC): all five wired, one column at 2.54 mm', header.length === 5 && header.every((p) => attached.includes(p)) && new Set(header.map((p) => p.x)).size === 1 && header.every((p, i) => i === 0 || p.y - header[i - 1].y === 10));
  }
}
await page.screenshot({ path: path.join(OUT, 'modules-wired.png') });

// ── EIM logos in the Graphics & Icons gallery ──
{
  await page.click('[data-testid=graphics-btn]');
  await page.waitForSelector('[data-testid=graphics-popup]');
  check('gallery has an EIM Logos tab', (await page.locator('[data-testid="gfx-tab-EIM Logos"]').count()) === 1);
  await page.click('[data-testid="gfx-tab-EIM Logos"]');
  check('EIM logo and EIM Technology logo listed', (await page.locator('[data-testid=gfx-eim-logo-mark]').count()) === 1 && (await page.locator('[data-testid=gfx-eim-logo-wordmark]').count()) === 1);
  await page.screenshot({ path: path.join(OUT, 'gallery-logos.png') });
  await page.click('[data-testid=gfx-eim-logo-mark]');
  await clickAt(150, 470);
  await key('Escape');
  await page.click('[data-testid=graphics-btn]');
  await page.click('[data-testid="gfx-tab-EIM Logos"]');
  await page.click('[data-testid=gfx-eim-logo-wordmark]');
  await clickAt(400, 470);
  await key('Escape');
  st = await state();
  const g = st.doc.shapes.filter((s) => s.type === 'graphic').map((s) => [s.graphic.template, s.w, s.h, !!s.lockAspect]);
  check('both logos placed, aspect locked', g.some((v) => v[0] === 'eim-logo-mark' && v[1] === v[2] && v[3]) && g.some((v) => v[0] === 'eim-logo-wordmark' && v[3]), JSON.stringify(g));
  const html = await page.$eval('[data-testid=canvas]', (e) => e.innerHTML);
  check('logos drawn on the canvas (vector mark, PNG wordmark)', html.includes('fill="#1464a0"') && html.includes('href="data:image/png;base64,iVBOR'));
  await page.screenshot({ path: path.join(OUT, 'logos-placed.png') });
}

// ── Exports ──
const exportAs = async (fmt, file) => {
  await key('Control+e');
  await page.waitForSelector('[data-testid=export-go]');
  await page.click('[data-testid=export-area-drawing]');
  await page.click(`button:text-is("${fmt}")`);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
  await dl.saveAs(file);
  return file;
};
{
  await page.evaluate(() => { window.__schematic.getState().setSelection([]); document.activeElement?.blur(); });
  const svg = fs.readFileSync(await exportAs('SVG', path.join(OUT, 'v0910.svg')), 'utf8');
  check('SVG export: module artwork, block labels and both logos', svg.includes('MPU-6050') && svg.includes('AD9833') && svg.includes('fill="#1464a0"') && svg.includes('data:image/png;base64,iVBOR'));
  const png = await exportAs('PNG', path.join(OUT, 'v0910.png'));
  check('PNG export written', fs.statSync(png).size > 20000, String(fs.statSync(png).size));
}
{
  // Save / reopen keeps the modules (official definitions embedded) and logos.
  const saved = (await state()).doc;
  const [dl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
  const file = path.join(OUT, 'v0910.schematic.json');
  await dl.saveAs(file);
  await page.evaluate(() => window.__schematic.getState().commit({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
  await fc.setFiles(file);
  await page.waitForFunction((n) => window.__schematic.getState().doc.components.length === n, saved.components.length);
  const now = (await state()).doc;
  check('save / reopen keeps modules, wires and logos', now.wires.length === saved.wires.length && now.shapes.length === saved.shapes.length && IDS.every((id) => now.symbols[id]));
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
await browser.close();
process.exit(failed.length ? 1 : 0);
