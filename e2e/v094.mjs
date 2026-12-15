// EIM Schematic Lite v0.9.4 checks (Microsoft Edge via playwright-core). Optional and
// self-contained, like the other scripts here.
//   node v094.mjs <app url> <output folder>
// MEGO 3–24 V validation in the Properties dialog, VEGO four-digit display, stretchable leads
// (handles, hole snapping, wires follow, reset, undo, save / reopen, export), smart snap for
// ordinary wires (off-grid pins with Grid Snap on and off, dashed alignment guides, stable
// elbows, cleanup), junction dots on the layer of their wires, white Block Diagram bodies and
// text box layout modes. Screenshots are written to the output folder for visual review.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-v094';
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
const shot = (name) => page.screenshot({ path: path.join(OUT, name) });

await page.goto(BASE);
await page.waitForFunction(() => Object.values(window.__schematic.getState().officialLibrary).some((s) => s.library === 'eim'));
await sleep(600);

const state = () =>
  page.evaluate(() => {
    const s = window.__schematic.getState();
    return { doc: s.doc, view: s.view, past: s.past.length, tool: s.tool, settings: s.settings, cursor: s.cursor, guides: s.guides };
  });
const box = await page.locator('[data-testid=canvas]').boundingBox();
const setView = (v) => page.evaluate((v) => window.__schematic.getState().setView(v), v);
const look = (x, y, zoom) => setView({ zoom, offsetX: box.width / 2 - x * zoom, offsetY: box.height / 2 - y * zoom });
const scr = async (x, y) => {
  const v = (await state()).view;
  return { x: box.x + v.offsetX + x * v.zoom, y: box.y + v.offsetY + y * v.zoom };
};
const move = async (x, y, steps = 4) => {
  const p = await scr(x, y);
  await page.mouse.move(p.x, p.y, { steps });
};
const clickAt = async (x, y) => {
  const p = await scr(x, y);
  await page.mouse.click(p.x, p.y);
};
const clear = () => page.evaluate(() => window.__schematic.getState().commit({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
const setSnap = (on) => page.evaluate((on) => window.__schematic.getState().setSettings({ snap: on }), on);
const place = async (symbolId, x, y) => {
  await page.click(`[data-testid="sym-${symbolId}"]`);
  await move(x + 3, y + 2);
  await move(x, y);
  await clickAt(x, y);
  await key('Escape');
  const d = (await state()).doc;
  return d.components[d.components.length - 1].id;
};
/** World pin positions of a component, from the app itself (orientation, leads included). */
const pins = (id) =>
  page.evaluate((id) => {
    const s = window.__schematic.getState();
    // Rotation 0, no mirror, scale 1 in these checks: pin = position + (stretched tip or pin).
    const c = s.doc.components.find((x) => x.id === id);
    const sym = s.getSym(c.symbolId);
    return Object.fromEntries(sym.pins.map((p) => [p.id, { x: c.x + (c.leads?.[p.id]?.x ?? p.x), y: c.y + (c.leads?.[p.id]?.y ?? p.y) }]));
  }, id);
const same = (p, q) => !!p && !!q && Math.abs(p.x - q.x) < 0.01 && Math.abs(p.y - q.y) < 0.01;
const comp = async (id) => (await state()).doc.components.find((c) => c.id === id);

// ════════════ Stretchable leads ════════════
await clear();
await look(150, 120, 2.5);
const board = await place('bb-half-400', 0, 0);
const holes = await pins(board);
// An LED seated at E10 / E11 (rotation 0, no mirror).
const e10 = holes.E10;
const led = await place('bb-led', e10.x, e10.y);
check('LED seats on the board', !!(await comp(led)).mount, JSON.stringify((await comp(led)).mount));
// A wire from the LED's pin 2 to the right.
const p2 = (await pins(led))['2'];
await move(p2.x, p2.y);
await key('w');
await clickAt(p2.x, p2.y);
await move(p2.x + 60, p2.y + 40);
await clickAt(p2.x + 60, p2.y + 40);
await key('Escape');
await key('Escape');
const wiresBefore = (await state()).doc.wires.length;
check('wire drawn from the LED pin', wiresBefore >= 1);
// Select the LED and press B: lead handles appear.
await page.evaluate((id) => window.__schematic.getState().setSelection([id]), led);
await move(e10.x + 5, e10.y - 10);
await key('b');
await sleep(100);
check('B enters lead editing (tool "leads")', (await state()).tool.kind === 'leads');
const handleCount = await page.locator('[data-testid=lead-handle]').count();
check('one handle per lead tip', handleCount === 2, String(handleCount));
await shot('leads-1-handles.png');
// Drag pin 2's tip to C12 (two rows down, one column right): snaps to the real hole.
const target = holes.C12;
const h = await page.locator('[data-testid=lead-handle][data-pin="2"]').boundingBox();
await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
await page.mouse.down();
const tp = await scr(target.x + 1.2, target.y - 0.9);
await page.mouse.move(tp.x, tp.y, { steps: 10 });
check('hole target ring while dragging over a hole', (await page.locator('[data-testid=lead-hole-target]').count()) === 1);
await page.mouse.up();
const after = await pins(led);
check('dragged tip lands exactly on the hole', same(after['2'], target), JSON.stringify(after['2']));
check('other tip unchanged', same(after['1'], holes.E10));
const ledC = await comp(led);
check('body did not move', ledC.x === e10.x && ledC.y === e10.y);
check('still seated after stretching onto a hole', !!ledC.mount);
const w = (await state()).doc.wires;
// On a board the wire is plugged into hole E11 itself: it stays in that hole (by design).
check('a wire plugged into the hole the tip left stays in that hole', w.some((x) => same(x.a, holes.E11) || same(x.b, holes.E11)) && !w.some((x) => same(x.a, target) || same(x.b, target)));
await shot('leads-2-stretched.png');
// Free placement with Alt (no grid; holes still catch the tip, so aim between four holes).
const h2 = await page.locator('[data-testid=lead-handle][data-pin="1"]').boundingBox();
await page.mouse.move(h2.x + h2.width / 2, h2.y + h2.height / 2);
await page.mouse.down();
await page.keyboard.down('Alt');
const fp = await scr(e10.x - 14.7, e10.y + 5.2);
await page.mouse.move(fp.x, fp.y, { steps: 8 });
await page.mouse.up();
await page.keyboard.up('Alt');
const free = (await pins(led))['1'];
check('Alt places the tip freely (off grid)', Math.abs(free.x - (e10.x - 14.7)) < 0.6 && Math.abs(free.y - (e10.y + 5.2)) < 0.6, JSON.stringify(free));
check('a tip off the holes unseats the part', !(await comp(led)).mount);
// Undo restores the previous tip.
await key('Escape');
await key('Control+z');
check('undo restores the previous lead', same((await pins(led))['1'], holes.E10) && same((await pins(led))['2'], target));
// Save / reopen keeps the tips.
const saved = (await state()).doc;
await clear();
await page.evaluate((d) => window.__schematic.getState().commit(d), saved);
check('document round trip keeps the stretched lead', same((await pins(led))['2'], target));
// The rendered scene (the same markup the exports use) draws the stretched lead to the tip.
const tipLocal = (await comp(led)).leads['2'];
check('scene draws the stretched lead to the tip', (await page.locator('[data-testid=canvas]').innerHTML()).includes(`${tipLocal.x},${tipLocal.y}"`), JSON.stringify(tipLocal));
// Reset Leads through the context menu.
await page.evaluate((id) => window.__schematic.getState().setSelection([id]), led);
const ledPos = await scr(e10.x + 5, e10.y - 12);
await page.mouse.click(ledPos.x, ledPos.y, { button: 'right' });
await sleep(100);
const resetItem = page.locator('[data-testid=menu-reset-leads]');
check('context menu offers Reset Leads', (await resetItem.count()) === 1);
if (await resetItem.count()) await resetItem.click();
const reset = await pins(led);
check('Reset Leads restores both pins', same(reset['1'], holes.E10) && same(reset['2'], holes.E11));
check('reset leads re-seat the part', !!(await comp(led)).mount);
check('wire followed back to the default pin', (await state()).doc.wires.some((x) => same(x.a, holes.E11) || same(x.b, holes.E11)));
// Off the board: a wire on a stretched pin follows the tip.
await key('Escape');
await look(330, 300, 2.5);
const res = await place('bb-resistor', 300, 300);
const rp2 = (await pins(res))['2'];
await move(rp2.x, rp2.y);
await key('w');
await clickAt(rp2.x, rp2.y);
await move(rp2.x + 40, rp2.y + 30);
await clickAt(rp2.x + 40, rp2.y + 30);
await key('Escape');
await key('Escape');
await page.evaluate((id) => window.__schematic.getState().setSelection([id]), res);
await key('b');
const rh = await page.locator('[data-testid=lead-handle][data-pin="2"]').boundingBox();
await page.mouse.move(rh.x + rh.width / 2, rh.y + rh.height / 2);
await page.mouse.down();
const rt = await scr(rp2.x + 20, rp2.y - 20);
await page.mouse.move(rt.x, rt.y, { steps: 8 });
await page.mouse.up();
const rTip = (await pins(res))['2'];
check('off-board tip snaps to the grid', same(rTip, { x: rp2.x + 20, y: rp2.y - 20 }), JSON.stringify(rTip));
check('connected wire followed the tip', (await state()).doc.wires.some((x) => same(x.a, rTip) || same(x.b, rTip)));
await key('Escape');
// DIP / modules never get handles.
await look(150, 120, 2.5);
const dip = await place('bb-dip-8', holes.E20.x, holes.E20.y);
await page.evaluate((id) => window.__schematic.getState().setSelection([id]), dip);
await key('b');
check('DIP has no lead editing', (await state()).tool.kind !== 'leads');
await key('Escape');

// ════════════ Smart snap for ordinary wires ════════════
await clear();
await look(200, 100, 2);
// An off-grid pin: the XIAO block diagram has grid pins; use the ESP32-S3 Board View (off grid).
const offId = 'esp32-s3-devkitc-1-board';
const off = await place(offId, 300, 100);
const offPins = await page.evaluate((id) => {
  const s = window.__schematic.getState();
  const c = s.doc.components.find((x) => x.id === id);
  const sym = s.getSym(c.symbolId);
  return sym.pins.map((p) => ({ id: p.id, x: c.x + p.x, y: c.y + p.y })).filter((p) => Math.abs(p.x - Math.round(p.x / 10) * 10) > 0.5 || Math.abs(p.y - Math.round(p.y / 10) * 10) > 0.5);
}, off);
check('the test part has off-grid pins', offPins.length > 0, String(offPins.length));
const op = offPins[0];
for (const snapOn of [true, false]) {
  await setSnap(snapOn);
  const n0 = (await state()).doc.wires.length;
  // A different start each time (the first wire's end would otherwise catch the second start).
  const st0 = snapOn ? { x: op.x - 80, y: op.y - 40 } : { x: op.x - 70, y: op.y + 50 };
  await move(st0.x, st0.y);
  await key('w');
  await clickAt(st0.x, st0.y);
  // Approach the pin from 3 world units away: the cursor locks onto the true pin coordinate.
  await move(op.x + 2.4, op.y + 1.8, 6);
  const cur = (await state()).cursor;
  check(`off-grid pin reached exactly (Grid Snap ${snapOn ? 'on' : 'off'})`, same(cur, op), JSON.stringify(cur));
  await clickAt(op.x + 2.4, op.y + 1.8);
  await key('Escape');
  const nw = (await state()).doc.wires.slice(n0);
  const ends = nw.flatMap((x) => [x.a, x.b]);
  check(`wire ends on the off-grid pin without a stub (Grid Snap ${snapOn ? 'on' : 'off'})`, ends.some((e) => same(e, op)) && nw.every((x) => Math.hypot(x.a.x - x.b.x, x.a.y - x.b.y) > 1));
}
await setSnap(true);

// Alignment guides: start a wire, move near the X of a pin elsewhere.
await clear();
await look(200, 100, 2);
const r1 = await place('resistor_us', 100, 50);
const rp = (await pins(r1));
const pinA = Object.values(rp)[0];
await setSnap(false);
await move(pinA.x + 120, pinA.y + 90);
await key('w');
await clickAt(pinA.x + 120, pinA.y + 90);
await move(pinA.x + 1.5, pinA.y + 140, 6);
let st = await state();
check('vertical alignment guide appears near a pin X (Grid Snap off)', st.guides.some((g) => g.axis === 'x' && Math.abs(g.value - pinA.x) < 0.01), JSON.stringify(st.guides));
check('cursor aligned exactly to the pin X', Math.abs(st.cursor.x - pinA.x) < 0.01);
check('a guide is drawn in the overlay', (await page.locator('[data-testid=snap-guide]').count()) >= 1);
await shot('smart-guide.png');
// Hysteresis: still held a little further away, released when clearly away.
await move(pinA.x + 4.5, pinA.y + 140, 2);
check('alignment held within the release distance', Math.abs((await state()).cursor.x - pinA.x) < 0.01);
await move(pinA.x + 30, pinA.y + 140, 2);
check('alignment released when clearly away', !(await state()).guides.some((g) => g.axis === 'x' && Math.abs(g.value - pinA.x) < 0.01));
// Guides at another zoom (screen-space tolerance).
await key('Escape');
await key('Escape');
await look(pinA.x + 30, pinA.y + 50, 5);
await move(pinA.x + 60, pinA.y + 50);
await key('w');
await clickAt(pinA.x + 60, pinA.y + 50);
await move(pinA.x + 0.8, pinA.y + 70, 6);
check('guides at zoom 5 (screen-space tolerance)', (await state()).guides.some((g) => g.axis === 'x'));
await move(pinA.x + 4, pinA.y + 70, 2);
check('at zoom 5 the same world distance is already outside the radius', !(await state()).guides.some((g) => g.axis === 'x' && Math.abs(g.value - pinA.x) < 0.01));
await key('Escape');
await key('Escape');
check('guides vanish with the wire tool', (await state()).guides.length === 0 && (await page.locator('[data-testid=snap-guide]').count()) === 0);
// Guides never appear in the document or in exports.
check('guides are not stored in the document', !JSON.stringify((await state()).doc).includes('guide'));
await setSnap(true);

// Stable elbows: a wobble near the diagonal does not flip the elbow.
await clear();
await look(100, 100, 2);
await move(0, 0);
await key('w');
await clickAt(0, 0);
await move(30, 4, 4); // clearly horizontal first
for (const [x, y] of [[60, 58], [62, 66], [66, 62], [70, 72], [80, 80]]) await move(x, y, 2);
await clickAt(80, 80);
await key('Escape');
await key('Escape');
const elbow = (await state()).doc.wires;
check('elbow stays horizontal-first despite diagonal wobble', elbow.some((x) => same(x.a, { x: 0, y: 0 }) && x.b.y === 0) || elbow.some((x) => same(x.b, { x: 0, y: 0 }) && x.a.y === 0), JSON.stringify(elbow.map((x) => [x.a, x.b])));
check('no extra tiny segments', elbow.length === 2 && elbow.every((x) => Math.hypot(x.a.x - x.b.x, x.a.y - x.b.y) >= 10));
// Intentional bend still possible: move along the other axis clearly.
await move(0, 200);
await key('w');
await clickAt(0, 200);
await move(30, 203, 4);
await move(4, 240, 6); // back to the corner's column, then clearly vertical
await move(60, 280, 4);
await clickAt(60, 280);
await key('Escape');
await key('Escape');
const bend = (await state()).doc.wires.filter((x) => x.a.y >= 200 || x.b.y >= 200);
check('a clear change of direction flips the elbow (vertical first)', bend.some((x) => (same(x.a, { x: 0, y: 200 }) && x.b.x === 0) || (same(x.b, { x: 0, y: 200 }) && x.a.x === 0)), JSON.stringify(bend.map((x) => [x.a, x.b])));

// ════════════ Junction dots on the layer of their wires ════════════
await clear();
await look(100, 0, 3);
await page.evaluate(() => {
  const s = window.__schematic.getState();
  s.commit({
    components: [],
    wires: [
      { id: 'j1', a: { x: 0, y: 0 }, b: { x: 100, y: 0 } },
      { id: 'j2', a: { x: 100, y: 0 }, b: { x: 200, y: 0 } },
      { id: 'j3', a: { x: 100, y: 0 }, b: { x: 100, y: 100 } },
    ],
    junctions: [], texts: [], shapes: [], symbols: {},
  });
});
const blk = await place('std-generic-sensor-module', 100, 10);
const dotAbovePart = () =>
  page.evaluate(() => {
    const layer = document.querySelector('[data-testid=canvas]');
    const html = layer.innerHTML;
    const dot = html.indexOf('<circle cx="100" cy="0"');
    const part = html.lastIndexOf('<use href=');
    return { dot, part };
  });
let o = await dotAbovePart();
check('default: junction dot drawn above the part (wires above parts)', o.dot > o.part, JSON.stringify(o));
await shot('junction-front.png');
await page.evaluate(() => window.__schematic.getState().setSelection(['j1', 'j2', 'j3']));
// Right-click a wire → Layer Order → Send to Back.
const pt = await scr(40, 0);
await page.mouse.click(pt.x, pt.y, { button: 'right' });
await sleep(100);
await page.waitForSelector('[data-testid=menu-layer]');
await page.hover('[data-testid=menu-layer]');
await page.hover('[data-testid=stack-back]');
await page.click('[data-testid=stack-back]');
await sleep(100);
o = await dotAbovePart();
check('wires sent to the back take the dot behind the part', o.dot >= 0 && o.dot < o.part, JSON.stringify(o));
await shot('junction-behind.png');
void blk;

// ════════════ White Block Diagram bodies ════════════
const fills = await page.evaluate(() => {
  const s = window.__schematic.getState();
  return Object.values(s.officialLibrary).filter((x) => x.representation === 'block').map((x) => [x.id, /<rect\b[^>]*fill="#ffffff"/.test(x.body)]);
});
check('every Block Diagram in the libraries has a white body', fills.length >= 11 && fills.every(([, f]) => f), JSON.stringify(fills.filter(([, f]) => !f)));

// ════════════ Text boxes: Auto Wrap, Fit Text to Box, Manual ════════════
await clear();
await look(150, 60, 2);
const dragBox = async (a, b) => {
  const pa = await scr(a[0], a[1]);
  const pb = await scr(b[0], b[1]);
  await page.mouse.move(pa.x, pa.y);
  await page.mouse.down();
  await page.mouse.move((pa.x + pb.x) / 2, (pa.y + pb.y) / 2, { steps: 4 });
  await page.mouse.move(pb.x, pb.y, { steps: 4 });
  await page.mouse.up();
};
const PARA = 'Auto wrap keeps the chosen size and wraps the paragraph to the width of the box. 中文段落也会自动换行，无需手动插入换行符。 https://terback.github.io/EIM-Schematic-Lite/';
await page.click('[data-testid=shapes-menu]');
await page.click('[data-testid=shape-textbox]');
await dragBox([0, 0], [160, 120]);
await page.waitForSelector('[data-testid=shape-text]');
check('new text box defaults to Auto wrap', (await page.getAttribute('[data-testid=shape-layout-wrap]', 'class')).includes('bg-blue-600'));
await page.fill('[data-testid=shape-text]', PARA);
await page.click('[data-testid=shape-ok]');
let tb = (await state()).doc.shapes.at(-1);
check('text stored unchanged (no visual line breaks)', tb.label.text === PARA && tb.label.layout === 'wrap');
const lineInfo = () =>
  page.evaluate((id) => {
    const g = document.querySelector(`[data-testid=canvas] g[data-id="${id}"]`);
    const r = g.querySelector('rect').getBoundingClientRect();
    const spans = [...g.querySelectorAll('tspan')];
    return { box: { l: r.left, r: r.right, t: r.top, b: r.bottom }, n: spans.length, maxR: Math.max(...spans.map((s) => s.getBoundingClientRect().right)), minL: Math.min(...spans.map((s) => s.getBoundingClientRect().left)), bottom: Math.max(...spans.map((s) => s.getBoundingClientRect().bottom)), size: g.querySelector('text').getAttribute('font-size') };
  }, tb.id);
let li = await lineInfo();
check('Auto wrap: several lines, none wider than the box (real browser metrics)', li.n >= 4 && li.maxR <= li.box.r + 0.5 && li.minL >= li.box.l - 0.5, JSON.stringify(li));
await shot('textbox-wrap.png');
// Resize the box through the store (as a handle drag does): the text reflows.
await page.evaluate((id) => {
  const s = window.__schematic.getState();
  s.commit({ ...s.doc, shapes: s.doc.shapes.map((x) => (x.id === id ? { ...x, w: 300 } : x)) });
}, tb.id);
const li2 = await lineInfo();
check('wider box: the text reflows to fewer lines', li2.n < li.n, `${li.n} → ${li2.n}`);
// Narrow and short: overflow is flagged, nothing is cut.
await page.evaluate((id) => {
  const s = window.__schematic.getState();
  s.commit({ ...s.doc, shapes: s.doc.shapes.map((x) => (x.id === id ? { ...x, w: 120, h: 40 } : x)) });
}, tb.id);
check('overflowing text shows the overflow marker', (await page.locator('[data-testid=textbox-overflow]').count()) === 1);
await shot('textbox-overflow.png');
// Fit Text to Box: smaller font, fits, marker gone.
await page.evaluate((id) => window.__schematic.getState().setSelection([id]), tb.id);
await key('e');
await page.waitForSelector('[data-testid=shape-layout-fit]');
await page.click('[data-testid=shape-layout-fit]');
await page.click('[data-testid=shape-ok]');
li = await lineInfo();
check('Fit to box: smaller font, all lines inside the box', Number(li.size) < 12 && li.bottom <= li.box.b + 0.5 && li.maxR <= li.box.r + 0.5, JSON.stringify(li));
check('Fit to box: no overflow marker', (await page.locator('[data-testid=textbox-overflow]').count()) === 0);
await shot('textbox-fit.png');
// Undo goes back to Auto wrap.
await key('Control+z');
check('undo restores the previous mode', (await state()).doc.shapes.at(-1).label.layout === 'wrap');
await key('Control+y');
check('redo re-applies Fit to box', (await state()).doc.shapes.at(-1).label.layout === 'fit');
// Manual keeps lines as typed; an old box without a mode is Manual.
const old = { ...(await state()).doc.shapes.at(-1), id: 'oldbox', x: 200, y: 0, w: 80, h: 40, label: { text: 'Old box\nas typed in v0.9.3', size: 12, color: '#1f2937', align: 'left' } };
await page.evaluate((o) => {
  const s = window.__schematic.getState();
  s.commit({ ...s.doc, shapes: [...s.doc.shapes, o] });
}, old);
const oldSpans = await page.evaluate(() => [...document.querySelectorAll('[data-testid=canvas] g[data-id="oldbox"] tspan')].map((t) => t.textContent));
check('old text box (no mode) keeps its lines as typed', JSON.stringify(oldSpans) === JSON.stringify(['Old box', 'as typed in v0.9.3']));
// Copy / paste keeps the mode.
await page.evaluate((id) => window.__schematic.getState().setSelection([id]), tb.id);
await key('Control+c');
await key('Control+v');
await move(260, 160);
await clickAt(260, 160);
const pasted = (await state()).doc.shapes.filter((x) => x.label?.text === PARA);
check('copy / paste keeps the text layout settings', pasted.length === 2 && pasted.every((x) => x.label.layout === 'fit'));
// Exported SVG wraps identically (same lines, same size) to the canvas.
const editorLines = await page.evaluate((id) => [...document.querySelectorAll(`[data-testid=canvas] g[data-id="${id}"] tspan`)].map((t) => t.textContent), tb.id);
const exported = await page.evaluate(async (id) => {
  const s = window.__schematic.getState();
  const mod = await import('/src/export/exporters.ts').catch(() => null);
  if (!mod) return null;
  const { THEMES } = await import('/src/editor/renderer/themes.ts');
  const r = mod.buildExportSvg(s.doc, { theme: THEMES[s.settings.theme], getSym: s.getSym, background: 'transparent', padding: 10, includeRefImage: false, refImage: null });
  const d = new DOMParser().parseFromString(r.svg, 'image/svg+xml');
  return [...d.querySelectorAll('tspan')].map((t) => t.textContent);
}, tb.id);
if (exported) check('SVG export has the same wrapped lines as the canvas', editorLines.every((l) => exported.includes(l)) && editorLines.length > 1, `${editorLines.length} lines`);
else console.log('(export module not importable on this server: checked by the unit tests)');

// ════════════ MEGO 3–24 V and VEGO display in the dialog ════════════
await clear();
await look(0, 0, 1.5);
const mego = await place('eim-mego', 0, 0);
await page.evaluate((id) => window.__schematic.getState().setSelection([id]), mego);
await key('e');
await page.waitForSelector('[data-testid=inst-voltage]');
for (const [v, ok] of [['3', true], ['24', true], ['12.5', true], ['2.9', false], ['24.1', false]]) {
  await page.fill('[data-testid=inst-voltage]', v);
  await page.locator('[data-testid=inst-voltage]').blur();
  const disabled = await page.isDisabled('[data-testid=props-ok]');
  const msg = (await page.locator('[data-testid=inst-errors]').count()) ? await page.textContent('[data-testid=inst-errors]') : '';
  check(`MEGO ${v} V ${ok ? 'accepted' : 'rejected with the range message'}`, ok ? !disabled : disabled && msg.includes('MEGO output voltage range is 3–24 V.'), msg);
}
await page.fill('[data-testid=inst-voltage]', '');
const emptyV = (await comp(mego)).config?.outputVoltage;
check('empty voltage while typing keeps a valid value (the one the dialog opened with)', emptyV === undefined || (emptyV >= 3 && emptyV <= 24), String(emptyV));
await page.fill('[data-testid=inst-voltage]', '30');
check('an invalid value is never applied (no clamping)', (await comp(mego)).config?.outputVoltage !== 30 && (await comp(mego)).config?.outputVoltage !== 24);
await page.click('[role=dialog] button:text-is("Cancel")');
const vego = await place('eim-vego', 300, 0);
await page.evaluate((id) => window.__schematic.getState().setSelection([id]), vego);
await key('e');
await page.waitForSelector('[data-testid=inst-measure-Ω]');
await page.click('[data-testid=inst-measure-Ω]');
if (!(await page.isChecked('[data-testid=inst-show-reading]'))) await page.click('[data-testid=inst-show-reading]');
for (const [inp, want] of [['2.2k', '2.2 kΩ'], ['1M', '1 MΩ'], ['999.95', '1 kΩ'], ['47', '47 Ω'], ['12345', '12.35 kΩ']]) {
  await page.fill('[data-testid=inst-reading]', inp);
  const shown = await page.textContent('[data-testid=inst-reading-display]');
  check(`VEGO ${inp} → ${want}`, shown.replace(/\s+/g, ' ').trim() === want, shown);
}
await page.click('[data-testid=props-ok]');
await shot('vego-1M-dialog.png');

// ════════════ Summary ════════════
check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
fs.writeFileSync(path.join(OUT, 'results-v094.json'), JSON.stringify(results, null, 2));
process.exit(failed ? 1 : 0);
