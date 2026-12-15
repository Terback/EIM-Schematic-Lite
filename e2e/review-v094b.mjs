// Builds the v0.9.4 review examples F–H in the running app (Microsoft Edge via playwright-core):
// F automatic schematic / jumper wire type, G Smart Guides + Align & Distribute, H an educational
// breadboard illustration with step markers, arrows, highlights, icons and callouts.
//   node review-v094b.mjs <app url> <output folder>
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'review-v094b';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true });
await ctx.addInitScript(() => {
  delete window.showOpenFilePicker;
  delete window.showSaveFilePicker;
});
const page = await ctx.newPage();
page.on('dialog', (d) => d.accept());
let failed = 0;
const check = (n, ok, info = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${info ? `  (${info})` : ''}`);
};
await page.goto(BASE);
await page.waitForFunction(() => !!window.__schematic && Object.keys(window.__schematic.getState().officialLibrary).length > 0);
await page.waitForTimeout(600);
const box = await page.locator('[data-testid=canvas]').boundingBox();
const scr = async (p) => {
  const v = await page.evaluate(() => window.__schematic.getState().view);
  return { x: box.x + v.offsetX + p.x * v.zoom, y: box.y + v.offsetY + p.y * v.zoom };
};
const fit = async () => {
  await page.mouse.move(5, 5);
  await page.keyboard.press('Home');
  await page.waitForTimeout(400);
};
const outputs = async (name) => {
  await fit();
  await page.screenshot({ path: path.join(OUT, `${name}-editor.png`) });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')]);
  await dl.saveAs(path.join(OUT, `${name}.schematic.json`));
  await page.keyboard.press('Control+e');
  await page.waitForSelector('[data-testid=export-go]');
  if (await page.locator('[data-testid=export-area-drawing]').count()) await page.click('[data-testid=export-area-drawing]');
  await page.click('button:text-is("PNG")');
  const [d2] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
  await d2.saveAs(path.join(OUT, `${name}.png`));
};
/** Build a document in the page: B.C(symbol, x, y, o) component, B.G(template, cx, cy, o) graphic, B.T text. */
const build = (fn, arg) =>
  page.evaluate(
    ([src, arg]) => {
      const s = window.__schematic.getState();
      const comps = [];
      const shapes = [];
      const texts = [];
      let n = 0;
      const pinsOf = (c) => {
        const d = s.getSym(c.symbolId);
        return Object.fromEntries(d.pins.map((p) => [p.id, { x: c.x + p.x, y: c.y + p.y }]));
      };
      const B = {
        C: (symbolId, x, y, o = {}) => {
          const c = { id: `c${++n}`, symbolId, name: '', ref: o.ref ?? '', value: o.value ?? '', x, y, rotation: 0, mirror: false, showRef: !!o.ref, showValue: !!o.value, ...o };
          comps.push(c);
          return c;
        },
        P: pinsOf,
        S: (o) => shapes.push({ id: `s${++n}`, rotation: 0, stroke: '#1e88e5', strokeWidth: 2, dash: 'solid', fill: null, fillOpacity: 1, layer: 'front', ...o }),
        T: (x, y, text, size = 12, bold = false) => texts.push({ id: `t${++n}`, kind: 'text', x, y, text, size, ...(bold ? { bold: true } : {}) }),
      };
      // eslint-disable-next-line no-new-func
      new Function('B', 'arg', src)(B, arg);
      s.commit({ components: comps, wires: [], junctions: [], texts, shapes, symbols: {} });
      s.setSelection([]);
      return { comps };
    },
    [fn, arg],
  );
// ═══════ F — Automatic wire type ═══════
await build(`
  const bb = B.C('bb-half-400', 0, 0, { ref: 'BB1' });
  B.C('bb-led', -60, -30, { ref: 'D1', value: 'Red', color: '#e5322d' });
  B.C('resistor_us', 0, -260, { ref: 'R1', value: '220' });
  B.C('led', 160, -260, { ref: 'D2' });
  B.T(-160, -340, 'Example F — Automatic wire type (Auto is the default)', 16, true);
  B.T(-160, -320, 'Both wires were drawn with W in Auto: the one starting on a breadboard hole became a jumper wire, the one starting on a schematic pin a schematic wire.');
`);
await page.evaluate(() => window.__schematic.getState().setWireType('auto'));
await fit();
const fdoc = await page.evaluate(() => window.__schematic.getState().doc);
const pin = async (cid, i) => page.evaluate(([cid, i]) => { const s = window.__schematic.getState(); const c = s.doc.components.find((x) => x.id === cid); const p = s.getSym(c.symbolId).pins[i]; return { x: c.x + p.x, y: c.y + p.y }; }, [cid, i]);
const draw = async (a, b) => {
  const p = await scr(a);
  await page.mouse.move(p.x, p.y, { steps: 3 });
  await page.keyboard.press('w');
  const q = await scr(b);
  await page.mouse.move(q.x, q.y, { steps: 5 });
  await page.mouse.click(q.x, q.y);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
};
const bbId = fdoc.components[0].id;
await draw(await pin(bbId, 100), await pin(fdoc.components[2].id, 0));
await draw(await pin(fdoc.components[2].id, 1), await pin(fdoc.components[3].id, 0));
{
  const w = (await page.evaluate(() => window.__schematic.getState().doc)).wires;
  check('F: hole start → jumper wire; symbol start → schematic wire', w.some((x) => x.style === 'jumper') && w.some((x) => !x.style), JSON.stringify(w.map((x) => x.style ?? 'schematic')));
}
await outputs('F-auto-wire-type');

// ═══════ G — Smart Guides, Align & Distribute ═══════
await build(`
  const colors = ['#bfdbfe', '#bbf7d0', '#fde68a', '#fecaca'];
  [[0, 0, 70, 40], [110, 25, 90, 30], [230, 5, 60, 55], [330, 18, 80, 35]].forEach(([x, y, w, h], i) =>
    B.S({ type: 'rect', x, y, w, h, fill: colors[i], stroke: '#334155', strokeWidth: 1.5, radius: 6 }));
  [[0, 150, 50, 50], [140, 160, 70, 30], [260, 140, 40, 60], [380, 150, 30, 40]].forEach(([x, y, w, h], i) =>
    B.S({ type: 'ellipse', x, y, w, h, fill: colors[i], stroke: '#334155', strokeWidth: 1.5 }));
  B.T(0, -80, 'Example G — Align & Distribute, Smart Guides', 16, true);
  B.T(0, -60, 'Top row: Align Middle + Distribute Horizontally (equal gaps). Bottom row: Align Top + Match Size to the first circle.');
`);
await page.evaluate(() => {
  const s = window.__schematic.getState();
  const ids = s.doc.shapes.map((x) => x.id);
  s.setSelection(ids.slice(0, 4));
});
const ids = await page.evaluate(() => window.__schematic.getState().doc.shapes.map((x) => x.id));
const menu = async (sel, op) => {
  await page.evaluate((sel) => window.__schematic.getState().setSelection(sel), sel);
  const s = (await page.evaluate(() => window.__schematic.getState().doc)).shapes.find((x) => x.id === sel[0]);
  const p = await scr({ x: s.x + s.w / 2, y: s.y + s.h / 2 });
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.hover('[data-testid=menu-align]');
  await page.click(`[data-testid=align-${op}]`);
};
await fit();
await menu(ids.slice(0, 4), 'middle');
await menu(ids.slice(0, 4), 'dist-h');
await menu(ids.slice(4, 8), 'top');
await menu(ids.slice(4, 8), 'match-size');
{
  const sh = (await page.evaluate(() => window.__schematic.getState().doc)).shapes;
  const top = sh.slice(0, 4).sort((a, b) => a.x - b.x);
  const gaps = top.slice(1).map((s, i) => Math.round((s.x - (top[i].x + top[i].w)) * 100) / 100);
  check('G: equal gaps, middles aligned', new Set(gaps).size === 1 && new Set(top.map((s) => s.y + s.h / 2)).size === 1, JSON.stringify(gaps));
}
// Editor screenshot during a drag: a dashed guide and equal-spacing marks (never exported).
{
  await page.evaluate(() => window.__schematic.getState().setSettings({ snap: false }));
  const sh = (await page.evaluate(() => window.__schematic.getState().doc)).shapes[5];
  const p = await scr({ x: sh.x + sh.w / 2, y: sh.y + sh.h / 2 });
  const q = await scr({ x: sh.x + sh.w / 2 + 4, y: sh.y + sh.h / 2 + 40 });
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(q.x, q.y, { steps: 10 });
  await page.screenshot({ path: path.join(OUT, 'G-smart-guides-drag.png') });
  check('G: guides visible during the drag', (await page.locator('[data-testid=object-guide]').count()) > 0);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await page.evaluate(() => window.__schematic.getState().setSettings({ snap: true }));
}
await outputs('G-align-and-guides');

// ═══════ H — Educational breadboard illustration ═══════
await build(`
  const bb = B.C('bb-half-400', 0, 0, { ref: 'BB1' });
  const h = B.P(bb);
  B.C('bb-led', h.E10.x, h.E10.y, { ref: 'D1', value: 'Red', color: '#e5322d' });
  B.C('bb-resistor', h.F16.x, h.F16.y, { ref: 'R1', value: '220Ω' });
  B.T(h.TP2.x - 10, h.TP2.y - 175, 'Light an LED on a breadboard', 20, true);
  B.T(h.TP2.x - 10, h.TP2.y - 152, 'Example H — step markers, arrows, highlights, icons and callouts from the Graphics & Icons gallery.', 12);
`);
await page.evaluate(() => window.__schematic.getState().setSettings({ snap: false }));
await fit();
const H = await page.evaluate(() => { const s = window.__schematic.getState(); const b = s.doc.components[0]; return Object.fromEntries(s.getSym(b.symbolId).pins.map((p) => [p.id, { x: b.x + p.x, y: b.y + p.y }])); });
const topY = H.TN2.y - 12;
const place = async (tpl, x, y) => {
  await page.click('[data-testid=graphics-btn]');
  await page.click('[data-testid=gfx-gallery] [data-testid=gfx-' + tpl + ']');
  const p = await scr({ x, y });
  await page.mouse.move(p.x, p.y, { steps: 2 });
  await page.mouse.click(p.x, p.y);
  await page.keyboard.press('Escape');
  const d = await page.evaluate(() => window.__schematic.getState().doc);
  return d.shapes[d.shapes.length - 1].id;
};
await page.evaluate(() => { const s = window.__schematic.getState(); s.setStepNext(1); s.setStepAuto(true); });
// Callouts (text set below), then markers 1–3 on their corners (auto-numbered).
const c1 = { x: H.J1.x - 150, y: H.E10.y - 10, w: 180, h: 64 };
const c2 = { x: H.F16.x, y: topY - 62, w: 190, h: 64 };
const c3 = { x: H.J30.x + 160, y: H.F16.y + 10, w: 190, h: 70 };
const hid = {};
const at = (k) => [H[k].x, H[k].y];
hid.c1 = await place('callout-right', ...at('A5'));
hid.c2 = await place('callout-rect', ...at('A12'));
hid.c3 = await place('callout-note', ...at('A20'));
await page.click('[data-testid=graphics-btn]');
await page.click('[data-testid=gfx-gallery] [data-testid=gfx-step-circle]');
for (const k of ['C5', 'C12', 'C20']) {
  const p = await scr(H[k]);
  await page.mouse.move(p.x, p.y, { steps: 2 });
  await page.mouse.click(p.x, p.y);
}
await page.keyboard.press('Escape');
{
  const sh = (await page.evaluate(() => window.__schematic.getState().doc)).shapes;
  const m = sh.filter((x) => x.graphic?.template === 'step-circle').map((x) => x.id);
  hid.m1 = m[0]; hid.m2 = m[1]; hid.m3 = m[2];
}
hid.hl1 = await place('hl-round', ...at('E10'));
hid.hl2 = await place('frame-dashed-round', ...at('F16'));
hid.arrow = await place('arrow-curved', ...at('H25'));
hid.bulb = await place('icon-lightbulb', ...at('B25'));
hid.warn = await place('icon-warning', ...at('B3'));
hid.bolt = await place('sci-bolt', ...at('TP3'));
await page.evaluate(([hid, c1, c2, c3, H]) => {
  const s = window.__schematic.getState();
  const box = (c) => ({ x: c.x - c.w / 2, y: c.y - c.h / 2, w: c.w, h: c.h });
  const patch = {
    [hid.c1]: { ...box(c1), label: { text: 'Push the LED into row E. Long leg (+) on the right.' } },
    [hid.c2]: { ...box(c2), label: { text: 'Add the 220 Ω resistor from the LED to column 18.' } },
    [hid.c3]: { ...box(c3), label: { text: 'Connect the battery: the LED lights up!' } },
    [hid.hl1]: { w: 40, h: 70, x: H.E10.x - 15, y: H.E10.y - 55 },
    [hid.hl2]: { w: 70, h: 26, x: H.F16.x - 35, y: H.F16.y - 13 },
    [hid.arrow]: { w: 70, h: 40, rotation: 180, x: H.J30.x + 20, y: H.F16.y - 70 },
    [hid.m1]: { x: c1.x - c1.w / 2 - 14, y: c1.y - c1.h / 2 - 14 },
    [hid.m2]: { x: c2.x - c2.w / 2 - 14, y: c2.y - c2.h / 2 - 14 },
    [hid.m3]: { x: c3.x - c3.w / 2 - 14, y: c3.y - c3.h / 2 - 14 },
    [hid.bulb]: { x: c3.x + c3.w / 2 - 20, y: c3.y - c3.h / 2 - 22 },
    [hid.warn]: { x: c1.x - c1.w / 2, y: c1.y + c1.h / 2 + 8 },
    [hid.bolt]: { x: H.TP2.x - 40, y: H.TP2.y - 14 },
  };
  s.commit({ ...s.doc, shapes: s.doc.shapes.map((x) => (patch[x.id] ? { ...x, ...patch[x.id], ...(patch[x.id].label ? { label: { ...x.label, ...patch[x.id].label, size: 13 } } : {}) } : x)) });
  s.setSettings({ snap: true });
}, [hid, c1, c2, c3, H]);
{
  const sh = (await page.evaluate(() => window.__schematic.getState().doc)).shapes;
  const nums = sh.filter((s) => s.graphic?.template === 'step-circle').map((s) => s.graphic.text);
  check('H: auto-numbered steps 1, 2, 3', JSON.stringify(nums) === '["1","2","3"]', JSON.stringify(nums));
  check('H: arrows, highlights, icons and callouts placed', sh.length >= 12, String(sh.length));
}
await outputs('H-educational-illustration');

await browser.close();
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
