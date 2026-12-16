// Module QA (Module Inbox workflow, see CLAUDE.md): browser checks for Standard Library modules
// generated from src/library/devboards/pinmaps.ts. For every product key given:
//   library entries (Board View + Block Diagram), same pin ids and names in both views,
//   terminal dots on the Board View exactly on the anchors, and every anchor accepting a wire at
//   rotation 0 / 90 / 180 + mirror / 270 + scale 1.5; a wire drawn through the UI on every pin;
//   BOM row; then save / reopen and SVG / PNG export of all of them together.
//   node module-qa.mjs <app url> <output folder> <product key> [<product key> …]
// Example: node module-qa.mjs http://localhost:4317/EIM-Schematic-Lite/ out mpu6050-module ad9833-module
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const [BASE = 'http://localhost:4317/', OUT = 'output-module-qa', ...KEYS] = process.argv.slice(2);
if (!KEYS.length) {
  console.error('usage: node module-qa.mjs <app url> <output folder> <product key>…');
  process.exit(2);
}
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
const box = await page.locator('[data-testid=canvas]').boundingBox();
const state = () => page.evaluate(() => { const s = window.__schematic.getState(); return { doc: s.doc, view: s.view, cursor: s.cursor }; });
const look = (x, y, zoom) => page.evaluate((v) => window.__schematic.getState().setView(v), { zoom, offsetX: box.width / 2 - x * zoom, offsetY: box.height / 2 - y * zoom });
const scr = async (x, y) => { const v = (await state()).view; return { x: box.x + v.offsetX + x * v.zoom, y: box.y + v.offsetY + y * v.zoom }; };
const setDoc = (doc) => page.evaluate((d) => { const s = window.__schematic.getState(); s.setTool({ kind: 'select' }); s.setSelection([]); s.commit({ junctions: [], texts: [], shapes: [], symbols: {}, wires: [], ...d }); }, doc);
const symOf = (id) => page.evaluate((i) => { const s = window.__schematic.getState().getSym(i); return s && { id: s.id, name: s.name, category: s.category, pins: s.pins, bounds: s.bounds, instrument: s.instrument && { type: s.instrument.type, mountPins: s.instrument.mountPins, terminals: s.instrument.terminals ?? '' } }; }, id);

/** Symbol-local point → world: scale, mirror (x → −x), then rotation counter-clockwise (y down). */
function world(c, p) {
  const k = c.scale ?? 1;
  let x = p.x * k;
  let y = p.y * k;
  if (c.mirror) x = -x;
  const r = ((c.rotation % 360) + 360) % 360;
  [x, y] = r === 90 ? [y, -x] : r === 180 ? [-x, -y] : r === 270 ? [-y, x] : [x, y];
  return { x: c.x + x, y: c.y + y };
}
const near = (a, b, tol) => Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol;
const CX = 300;
const CY = 220;
const TRANSFORMS = [
  { rotation: 0, mirror: false },
  { rotation: 90, mirror: false },
  { rotation: 180, mirror: true },
  { rotation: 270, mirror: false, scale: 1.5 },
];

for (const k of KEYS) {
  const ids = [`${k}-board`, `${k}-block`];
  const [board, block] = await Promise.all(ids.map(symOf));
  check(`${k}: Board View and Block Diagram load from the library`, board && block, ids.join(', '));
  if (!board || !block) continue;
  const tiles = await Promise.all(ids.map((id) => page.locator(`[data-testid=sidebar] [data-testid="sym-${id}"]`).count()));
  check(`${k}: both listed in the library (${board.category})`, tiles.every((n) => n === 1));
  const names = (s) => JSON.stringify(s.pins.map((p) => [p.id, p.name]).sort());
  check(`${k}: same pin ids and names in both views (${board.pins.length})`, names(board) === names(block) && new Set(board.pins.map((p) => p.id)).size === board.pins.length && board.pins.every((p) => p.name));
  // Board View terminal dots (EIM colours, hollow NC) drawn exactly on the anchors, in symbol
  // coordinates (the artwork, dots and anchors share one transform, checked below by snapping).
  const dots = [...(board.instrument?.terminals ?? '').matchAll(/<circle cx="([-\d.]+)" cy="([-\d.]+)"/g)].map((m) => ({ x: +m[1], y: +m[2] }));
  const nodot = board.pins.filter((p) => !dots.some((d) => near(d, p, 1e-6)));
  check(`${k}: a terminal dot on every Board View anchor`, !nodot.length && dots.length === board.pins.length, nodot.map((p) => p.name).join(' '));
  check(`${k}: Block Diagram pins on the 10-unit grid`, block.pins.every((p) => p.x % 10 === 0 && p.y % 10 === 0));

  for (const sym of [board, block]) {
    for (const t of TRANSFORMS) {
      const c = { id: 'qa', symbolId: sym.id, name: sym.name, ref: 'U1', value: '', x: CX, y: CY, showRef: true, showValue: false, ...t };
      await setDoc({ components: [c] });
      await look(CX, CY, 2);
      await sleep(80);
      const expect = sym.pins.map((p) => ({ ...p, w: world(c, p) }));
      const label = `${sym.id} r${t.rotation}${t.mirror ? ' mirror' : ''}${t.scale ? ` ×${t.scale}` : ''}`;
      // Wire tool: the cursor 3 px off each anchor snaps exactly onto it.
      await key('w');
      const off = [];
      for (const p of expect) {
        const s = await scr(p.w.x, p.w.y);
        await page.mouse.move(s.x + 3, s.y - 2);
        const cur = (await state()).cursor;
        if (!near(cur, p.w, 1e-6)) off.push(`${p.name}@${cur.x},${cur.y}≠${p.w.x},${p.w.y}`);
      }
      await key('Escape');
      check(`${label}: every anchor accepts a wire (snap)`, !off.length, off.slice(0, 3).join(' '));
      if (t.rotation === 0) await page.screenshot({ path: path.join(OUT, `${sym.id}.png`) });
    }
  }

  // Wires drawn through the UI on every Board View pin; the BOM lists the module.
  const c = { id: 'qa', symbolId: board.id, name: board.name, ref: 'U1', value: board.name, x: CX, y: CY, rotation: 0, mirror: false, showRef: true, showValue: false };
  await setDoc({ components: [c] });
  await look(CX, CY, 1.5);
  const out = { x: CX + board.bounds.x + board.bounds.w / 2, y: CY + board.bounds.y + board.bounds.h / 2 };
  for (const p of board.pins) {
    const a = world(c, p);
    const dir = { x: Math.sign(a.x - out.x) || 1, y: 0 };
    const b = { x: a.x + dir.x * 30, y: a.y };
    await key('w');
    for (const q of [a, b]) {
      const s = await scr(q.x, q.y);
      await page.mouse.move(s.x, s.y, { steps: 2 });
      await page.mouse.click(s.x, s.y);
    }
    const s = await scr(b.x, b.y);
    await page.mouse.dblclick(s.x, s.y);
    await key('Escape');
    await key('Escape');
  }
  let st = await state();
  const ends = st.doc.wires.flatMap((w) => [w.a, w.b]);
  const unwired = board.pins.filter((p) => !ends.some((e) => near(e, world(c, p), 1e-6)));
  check(`${k}: a wire drawn through the UI ends on every pin`, !unwired.length, unwired.map((p) => p.name).join(' '));
  await page.evaluate(() => window.__schematic.getState().setSelection(['qa']));
  const mid = await scr(out.x, out.y);
  await page.mouse.click(mid.x, mid.y, { button: 'right' });
  await page.waitForSelector('[data-testid=menu-bom]', { timeout: 3000 }).catch(() => {});
  if (await page.locator('[data-testid=menu-bom]').count()) {
    await page.click('[data-testid=menu-bom]');
    await page.waitForSelector('[data-testid=bom-preview]');
    const rows = await page.$$eval('[data-testid=bom-preview] tbody tr', (rs) => rs.map((r) => r.textContent));
    check(`${k}: BOM lists the module`, rows.some((r) => r.includes('U1')), rows.join(' / '));
    await page.evaluate(() => window.__schematic.getState().setDialog(null));
  } else check(`${k}: BOM lists the module`, false, 'no Component List menu');
  await key('Escape');
}

// ── All modules together: placed from the library, saved, reopened, exported ──
{
  await setDoc({ components: [] });
  await look(120 + (KEYS.length * 2 - 1) * 130, 300, Math.min(0.6, (box.width - 200) / (KEYS.length * 2 * 260)));
  let x = 120;
  for (const k of KEYS)
    for (const id of [`${k}-board`, `${k}-block`]) {
      await page.click(`[data-testid="sym-${id}"]`);
      const s = await scr(x, 300);
      await page.mouse.move(s.x, s.y, { steps: 2 });
      await page.mouse.click(s.x, s.y);
      await key('Escape');
      x += 260;
    }
  await page.evaluate(() => document.activeElement?.blur());
  const saved = (await state()).doc;
  check('all module views placed from the library', saved.components.length === KEYS.length * 2, String(saved.components.length));
  await page.screenshot({ path: path.join(OUT, 'all-modules.png') });
  const [dl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
  const file = path.join(OUT, 'modules.schematic.json');
  await dl.saveAs(file);
  await setDoc({ components: [] });
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
  await fc.setFiles(file);
  await page.waitForFunction((n) => window.__schematic.getState().doc.components.length === n, saved.components.length);
  const now = (await state()).doc;
  check('save / reopen keeps every module and its embedded definition', JSON.stringify(now.components) === JSON.stringify(saved.components) && KEYS.every((k) => now.symbols[`${k}-board`] && now.symbols[`${k}-block`]));
  const exportAs = async (fmt, f) => {
    await key('Control+e');
    await page.waitForSelector('[data-testid=export-go]');
    await page.click('[data-testid=export-area-drawing]');
    await page.click(`button:text-is("${fmt}")`);
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
    await d.saveAs(f);
    return f;
  };
  const svg = fs.readFileSync(await exportAs('SVG', path.join(OUT, 'modules.svg')), 'utf8');
  check('SVG export contains every module', svg.length > 5000 && (svg.match(/<g\b/g) ?? []).length >= KEYS.length * 2, String(svg.length));
  const png = await exportAs('PNG', path.join(OUT, 'modules.png'));
  check('PNG export written', fs.statSync(png).size > 10000, String(fs.statSync(png).size));
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
await browser.close();
process.exit(failed.length ? 1 : 0);
