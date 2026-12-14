// EIM Schematic Lite v0.9.2 layer order checks (Microsoft Edge via playwright-core). Optional and
// self-contained, like the other scripts here.
//   node layers.mjs <app url> <output folder>
// Default order (breadboards, parts, wires, texts / annotations), the right-click Layer Order
// submenu on jumper wires, instruments and modules, a wire in front of and behind Zoolark / VEGO
// (sampled from the rendered pixels), jumper connectors moving with their wire, a seated R2R DAC and an
// attached STEPico on a breadboard (never below the board, assembly unchanged), undo / redo,
// duplicate, save / reopen, autosave, and full / region PNG / SVG export in the same order.
// Screenshots of each state are written to the output folder for visual review.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-layers';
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
const state = () =>
  page.evaluate(() => {
    const s = window.__schematic.getState();
    return { doc: s.doc, view: s.view, past: s.past.length, selection: s.selection, menu: s.contextMenu };
  });
const key = (k) => page.keyboard.press(k);
const sleep = (ms) => page.waitForTimeout(ms);

await page.goto(BASE);
await page.waitForFunction(() => Object.values(window.__schematic.getState().officialLibrary).some((s) => s.library === 'eim'));
await sleep(400);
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
const clickAt = async (x, y) => {
  const p = await scr(x, y);
  await page.mouse.click(p.x, p.y);
};
const lastComp = (doc) => doc.components[doc.components.length - 1];
const comp = (doc, id) => doc.components.find((c) => c.id === id);
const place = async (symbolId, x, y) => {
  await page.click(`[data-testid="sym-${symbolId}"]`);
  await move(x + 3, y + 2);
  await move(x, y);
  await clickAt(x, y);
  await key('Escape');
  return lastComp((await state()).doc).id;
};
const wire = async (from, ...pts) => {
  await move(from.x, from.y);
  await key('w');
  await clickAt(from.x, from.y);
  for (const p of pts) await clickAt(p.x, p.y);
  await key('Escape');
  await key('Escape');
};
/** World bounding box of an object's rendered element on the canvas. */
const worldBox = async (id) => {
  const b = await page.locator(`[data-testid=canvas] [data-id="${id}"]`).first().boundingBox();
  const v = (await state()).view;
  return { x: (b.x - box.x - v.offsetX) / v.zoom, y: (b.y - box.y - v.offsetY) / v.zoom, w: b.width / v.zoom, h: b.height / v.zoom };
};
const g10 = (v) => Math.round(v / 10) * 10;
/** Position of each id's first rendered element among all scene elements (drawing order). */
const drawIndex = (ids) =>
  page.evaluate((ids) => {
    const els = [...document.querySelectorAll('[data-testid=canvas] [data-id]')];
    return ids.map((id) => els.findIndex((e) => (Array.isArray(id) ? id : [id]).includes(e.getAttribute('data-id'))));
  }, ids);
/** RGB of the rendered pixels at world points (from a screenshot of the page). */
const pixels = async (points) => {
  await page.evaluate(() => window.__schematic.getState().setSelection([]));
  await page.mouse.move(box.x + 4, box.y + box.height - 4);
  await sleep(150);
  const b64 = (await page.screenshot()).toString('base64');
  const pts = [];
  for (const p of points) pts.push(await scr(p.x, p.y));
  return page.evaluate(async ({ b64, pts }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const cv = document.createElement('canvas');
    cv.width = img.width;
    cv.height = img.height;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0);
    return pts.map((p) => [...g.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data].slice(0, 3));
  }, { b64, pts });
};
const WIRE_RGB = [229, 57, 53]; // #e53935
const near = (rgb, ref) => rgb.every((v, i) => Math.abs(v - ref[i]) < 30);
const isWire = (rgb) => near(rgb, WIRE_RGB);
const BB_RGB = [251, 140, 0]; // #fb8c00, the jumper on the breadboard
const isBbWire = (rgb) => near(rgb, BB_RGB);
const shotAll = (name) => page.screenshot({ path: path.join(OUT, name) });
/** Right-click a world point, open Layer Order and pick a command. */
const layer = async (at, op, shotName) => {
  const p = await scr(at.x, at.y);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForSelector('[data-testid=menu-layer]');
  await page.hover('[data-testid=menu-layer]');
  if (shotName) {
    await page.hover(`[data-testid=stack-${op}]`);
    await page.screenshot({ path: path.join(OUT, shotName) });
  }
  await page.click(`[data-testid=stack-${op}]`);
};
/** Make the given wires a jumper path (default red) with male connectors at both ends. */
const toJumper = (ids, color = '#e53935') =>
  page.evaluate(({ ids, color }) => {
    const s = window.__schematic.getState();
    s.commit({ ...s.doc, wires: s.doc.wires.map((w) => (ids.includes(w.id) ? { ...w, style: 'jumper', color, width: 8, capA: 'male', capB: 'male' } : w)) });
  }, { ids, color });
/** The document without layer values: layer commands must change nothing else. */
const withoutZ = (doc) =>
  JSON.stringify({
    components: doc.components.map(({ z, ...c }) => c),
    wires: doc.wires.map(({ z, ...w }) => w),
    texts: doc.texts.map(({ z, ...t }) => t),
    shapes: doc.shapes,
    junctions: doc.junctions,
  });

// ════════════ Zoolark, VEGO and a jumper wire across both ════════════
await look(0, -150, 1);
const zoo = await place('eim-zoolark', -260, -200);
const vego = await place('eim-vego', 260, -200);
const zb = await worldBox(zoo);
const vb = await worldBox(vego);
check('Zoolark and VEGO placed side by side with a gap', zb.x + zb.w + 20 < vb.x, `${JSON.stringify(zb)} ${JSON.stringify(vb)}`);
const yA = g10(zb.y + zb.h * 0.45);
const vx = g10(vb.x + vb.w / 2);
const S = { x: g10(zb.x - 60), y: yA };
const C = { x: vx, y: yA };
const E = { x: vx, y: g10(vb.y + vb.h * 0.3) };
check('the wire path crosses both bodies', yA > vb.y && yA < vb.y + vb.h && E.y < yA, `yA ${yA} E ${E.y}`);
await wire(S, C, E);
let st = await state();
const path1 = st.doc.wires.slice(-2).map((w) => w.id);
check('one drawn path, two segments', path1.length === 2 && st.doc.wires.length === 2);
await toJumper(path1);
const P1 = { x: g10(zb.x + zb.w * 0.5), y: yA + 2.5 }; // on the wire over the Zoolark
const P2 = { x: vx + 2.5, y: g10((yA + E.y) / 2) }; // on the wire over the VEGO
const P0 = { x: g10((zb.x + zb.w + vb.x) / 2), y: yA }; // on the wire between the two
const Pend = { x: E.x, y: E.y + 1 }; // the male connector at the free end (inside the VEGO)

// Default: wires above part artwork.
let px = await pixels([P1, P2, Pend]);
const endFront = px[2];
check('default: the new jumper is drawn in front of the Zoolark', isWire(px[0]), `rgb(${px[0]})`);
check('default: … and in front of the VEGO', isWire(px[1]), `rgb(${px[1]})`);
let [iz, iv, iw] = await drawIndex([zoo, vego, path1]);
check('default drawing order: Zoolark, VEGO, wire', iz < iv && iv < iw, `${iz} ${iv} ${iw}`);
check('older-style document: no layer values stored', (await state()).doc.wires.every((w) => w.z === undefined));
await shotAll('01-wire-in-front.png');

// Send Backward: one step, below the VEGO (the next overlapping object) but still above the Zoolark.
const before = withoutZ((await state()).doc);
let past0 = (await state()).past;
await layer(P0, 'backward', '01b-layer-order-menu.png');
st = await state();
check('Layer Order closes the menu and is one undo step', !st.menu && st.past === past0 + 1);
check('both segments of the path carry the same layer value', st.doc.wires[0].z !== undefined && st.doc.wires[0].z === st.doc.wires[1].z, `${st.doc.wires.map((w) => w.z)}`);
check('layer commands change nothing but the order (geometry, connections, styles)', withoutZ(st.doc) === before);
px = await pixels([P1, P2, Pend]);
check('Send Backward: wire still in front of the Zoolark', isWire(px[0]), `rgb(${px[0]})`);
check('Send Backward: wire now behind the VEGO', !isWire(px[1]), `rgb(${px[1]})`);
check('the end connector moved behind the VEGO with its wire', JSON.stringify(px[2]) !== JSON.stringify(endFront), `${endFront} → ${px[2]}`);
[iz, iv, iw] = await drawIndex([zoo, vego, path1]);
check('drawing order: Zoolark, wire, VEGO', iz < iw && iw < iv, `${iz} ${iw} ${iv}`);
await shotAll('02-wire-between-zoolark-and-vego.png');

// Send to Back: behind both instruments.
await layer(P0, 'back');
px = await pixels([P1, P2]);
check('Send to Back: wire behind the Zoolark', !isWire(px[0]), `rgb(${px[0]})`);
check('Send to Back: wire behind the VEGO', !isWire(px[1]), `rgb(${px[1]})`);
await shotAll('03-wire-behind-both.png');

// Undo / redo.
await key('Control+z');
px = await pixels([P1, P2]);
check('undo: back to in front of the Zoolark, behind the VEGO', isWire(px[0]) && !isWire(px[1]));
await key('Control+y');
px = await pixels([P1, P2]);
check('redo: behind both again', !isWire(px[0]) && !isWire(px[1]));

// Bring Forward from the back: above the Zoolark only; Bring to Front: above both.
await layer(P0, 'forward');
px = await pixels([P1, P2]);
check('Bring Forward: in front of the Zoolark, behind the VEGO', isWire(px[0]) && !isWire(px[1]), `${px[0]} / ${px[1]}`);
await layer(P0, 'front');
px = await pixels([P1, P2, Pend]);
check('Bring to Front: in front of both, connector visible again', isWire(px[0]) && isWire(px[1]) && JSON.stringify(px[2]) === JSON.stringify(endFront), `${px.join(' / ')}`);

// An instrument brought to the front covers the wire; a module/instrument can be sent back again.
await layer({ x: zb.x + 30, y: zb.y + zb.h - 30 }, 'front');
px = await pixels([P1, P2]);
check('Zoolark brought to the front covers the wire; VEGO still below it', !isWire(px[0]) && isWire(px[1]), `${px[0]} / ${px[1]}`);
await layer({ x: zb.x + 30, y: zb.y + zb.h - 30 }, 'back');
px = await pixels([P1]);
check('Zoolark sent to the back: wire in front of it again', isWire(px[0]));
// Final state for persistence and export: between the two (above Zoolark, below VEGO).
await layer(P0, 'backward');
px = await pixels([P1, P2]);
check('wire between Zoolark and VEGO for the following checks', isWire(px[0]) && !isWire(px[1]));

// Annotations stay above: a filled box over the wire and the Zoolark, and a free text.
await page.evaluate(({ x, y }) => {
  const s = window.__schematic.getState();
  const shape = { id: 's_note', type: 'rect', x: x - 20, y: y - 20, w: 40, h: 40, rotation: 0, stroke: '#1d4ed8', strokeWidth: 2, dash: 'solid', fill: '#93c5fd', fillOpacity: 1, radius: 4, layer: 'front' };
  const text = { id: 't_note', kind: 'text', x: x + 30, y: y - 30, text: 'Annotation', size: 14, rotation: 0, color: '#1d4ed8' };
  s.commit({ ...s.doc, shapes: [...(s.doc.shapes ?? []), shape], texts: [...s.doc.texts, text] });
}, { x: P1.x - 60, y: yA });
const [ia, it2, iw2, iz2] = await drawIndex(['s_note', 't_note', path1, zoo]);
px = await pixels([{ x: P1.x - 60, y: yA + 2.5 }]);
check('annotation box and text are drawn above the wire and the instruments', ia > iw2 && ia > iz2 && it2 > iw2 && !isWire(px[0]), `box ${ia} text ${it2} wire ${iw2} zoolark ${iz2} rgb(${px[0]})`);
await shotAll('04-annotations-on-top.png');

// ════════════ Breadboard, R2R DAC and an attached STEPico ════════════
await look(60, 350, 1.4);
const board = await place('bb-half-400', 0, 350);
const dac = await place('eim-r2r-dac', -50, 280);
st = await state();
// v0.9.3: the DAC seats on its insertion footprint (the D9…D0 / GND row in holes; the GND / GND /
// AOUT header is off the 2.54 mm pitch and stays free), so it is part of the board's assembly.
check('R2R DAC seated on the breadboard by its bottom row (part of its assembly)', comp(st.doc, dac).mount?.board === board && !!comp(st.doc, dac).mount?.hole && comp(st.doc, dac).y === 280, JSON.stringify(comp(st.doc, dac).mount));
const pico = await place('eim-stepico-board', 230, 350);
await move(230, 290);
await key('e');
await page.waitForSelector('[data-testid=props-attach]');
await page.selectOption('[data-testid=props-attach-board]', board);
await page.click('[data-testid=props-attach-go]');
st = await state();
check('STEPico attached to the breadboard', JSON.stringify(comp(st.doc, pico).mount) === JSON.stringify({ board }));
// A jumper across the DAC body.
await wire({ x: -160, y: 270 }, { x: 40, y: 270 });
st = await state();
const jb = st.doc.wires[st.doc.wires.length - 1].id;
await toJumper([jb], '#fb8c00');
const Q1 = { x: -60, y: 272.5 }; // over the DAC
const Q2 = { x: -140, y: 272.5 }; // over the board only
px = await pixels([Q1, Q2]);
check('jumper drawn in front of the DAC and the breadboard', isBbWire(px[0]) && isBbWire(px[1]), `${px[0]} / ${px[1]}`);
await shotAll('05-breadboard-jumper-in-front.png');
const asm = withoutZ((await state()).doc);
await layer({ x: -140, y: 270 }, 'back');
px = await pixels([Q1, Q2]);
check('jumper sent to the back: behind the DAC …', !isBbWire(px[0]), `rgb(${px[0]})`);
check('… but still above the breadboard artwork', isBbWire(px[1]), `rgb(${px[1]})`);
let [ib, idac, ij, ip] = await drawIndex([board, dac, jb, pico]);
check('drawing order: board, jumper, DAC (STEPico above the board)', ib < ij && ij < idac && ib < ip, `${ib} ${ij} ${idac} ${ip}`);
await shotAll('06-breadboard-jumper-behind-dac.png');
// Parts sent to the back stay above their board; the board itself has no Layer Order.
await layer({ x: 230, y: 300 }, 'back');
await layer({ x: -60, y: 300 }, 'back');
st = await state();
[ib, idac, ij, ip] = await drawIndex([board, dac, jb, pico]);
check('DAC and STEPico sent to the back stay above the breadboard', ib < idac && ib < ip, `${ib} ${idac} ${ip}`);
check('… STEPico still attached, nothing moved', JSON.stringify(comp(st.doc, pico).mount) === JSON.stringify({ board }) && withoutZ(st.doc) === asm);
{
  const p = await scr(100, 330);
  await page.evaluate(() => window.__schematic.getState().setSelection([]));
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await sleep(150);
  check('right-click on the breadboard: no Layer Order', (await page.locator('[data-testid=menu-layer]').count()) === 0);
  await key('Escape');
}
// The assembly still moves as one.
{
  const d0 = (await state()).doc;
  await page.evaluate((id) => window.__schematic.getState().setSelection([id]), board);
  await key('g');
  await move(120, 330);
  await clickAt(140, 330);
  const d1 = (await state()).doc;
  const dx = (id) => comp(d1, id).x - comp(d0, id).x;
  check('moving the board carries the attached STEPico (layer value kept) and the seated DAC', dx(board) === 40 && dx(pico) === 40 && dx(dac) === 40 && comp(d1, pico).z === comp(d0, pico).z && comp(d1, dac).z === comp(d0, dac).z, `${dx(board)} ${dx(pico)} ${dx(dac)}`);
  [ib, idac, ij, ip] = await drawIndex([board, dac, jb, pico]);
  check('after the move: board still drawn first', ib < idac && ib < ip && ib < ij);
  await key('Control+z');
}
await shotAll('07-breadboard-assembly.png');

// ════════════ Duplicate, save / reopen, autosave ════════════
await look(0, -150, 1);
{
  const zs = (await state()).doc.wires.filter((w) => path1.includes(w.id)).map((w) => w.z);
  await page.evaluate((ids) => window.__schematic.getState().setSelection(ids), path1);
  await key('Control+d'); // the copy follows the cursor until clicked
  await move(0, 120);
  await clickAt(0, 120);
  await key('Escape');
  const d = (await state()).doc;
  const copies = d.wires.filter((w) => !path1.includes(w.id) && w.style === 'jumper' && w.color === '#e53935');
  check('duplicated wire path keeps its layer value', copies.length === 2 && copies.every((w) => w.z === zs[0]), `${copies.map((w) => w.z)} vs ${zs}`);
  await key('Control+z');
}
const saved = (await state()).doc;
await sleep(1500);
const auto = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem('schematic-lite:autosave')).project));
check('autosave holds the layer values', auto.wires.filter((w) => path1.includes(w.id)).every((w) => w.z === saved.wires.find((x) => x.id === w.id).z) && auto.components.find((c) => c.id === zoo).z === comp(saved, zoo).z);
const [saveDl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
const file = path.join(OUT, 'layers.schematic.json');
await saveDl.saveAs(file);
await page.evaluate(() => window.__schematic.getState().commit({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
{
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
  await fc.setFiles(file);
  await page.waitForFunction((n) => window.__schematic.getState().doc.components.length === n, saved.components.length);
}
st = await state();
const zOf = (doc) => JSON.stringify([...doc.components, ...doc.wires, ...doc.texts].map((o) => [o.id, o.z ?? null]));
check('save / reopen keeps every layer value', zOf(st.doc) === zOf(saved));
await look(0, -150, 1);
px = await pixels([P1, P2]);
check('reopened: wire still in front of the Zoolark and behind the VEGO', isWire(px[0]) && !isWire(px[1]));
await shotAll('08-reopened.png');

// ════════════ Export: SVG / PNG (full and region) in the canvas order ════════════
const svgOrder = (svg) => {
  const z = svg.search(/<use href="#sym-eim-zoolark"/);
  const v = svg.search(/<use href="#sym-eim-vego"/);
  const w = svg.indexOf('stroke="#e53935"');
  return { z, v, w, ok: z > -1 && v > -1 && w > -1 && z < w && w < v };
};
/** Mean per-channel difference between the PNG and the SVG rasterised at the PNG's size. */
const pngVsSvg = (pngFile, svgFile) =>
  page.evaluate(
    async ({ png, svg }) => {
      const load = async (src) => {
        const i = new Image();
        i.src = src;
        await i.decode();
        return i;
      };
      const a = await load(`data:image/png;base64,${png}`);
      const b = await load(`data:image/svg+xml;base64,${svg}`);
      const data = (img) => {
        const c = document.createElement('canvas');
        c.width = a.naturalWidth;
        c.height = a.naturalHeight;
        const g = c.getContext('2d');
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        return g.getImageData(0, 0, c.width, c.height).data;
      };
      const da = data(a);
      const db = data(b);
      let sum = 0;
      for (let i = 0; i < da.length; i += 4) sum += Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]);
      return sum / (da.length / 4) / 3;
    },
    { png: fs.readFileSync(pngFile).toString('base64'), svg: fs.readFileSync(svgFile).toString('base64') },
  );
const exportAs = async (fmt, name, region = false) => {
  await key('Control+e');
  await page.waitForSelector('[data-testid=export-go]');
  if (region) {
    await page.click('[data-testid=export-area-region]');
    await page.waitForSelector('[data-testid=export-region-info]');
  }
  await page.click(`button:text-is("${fmt}")`);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
  await dl.saveAs(path.join(OUT, name));
  return path.join(OUT, name);
};
let svgFile = await exportAs('SVG', 'layers.svg');
let o = svgOrder(fs.readFileSync(svgFile, 'utf8'));
check('full SVG: Zoolark, wire, VEGO in the canvas order', o.ok, JSON.stringify(o));
let pngFile = await exportAs('PNG', 'layers.png');
let diff = await pngVsSvg(pngFile, svgFile);
check('full PNG matches the SVG rendering', diff < 3, `mean difference ${diff.toFixed(2)}`);
// Region around the two instruments only.
await key('Control+e');
await page.waitForSelector('[data-testid=export-area-region]');
await page.click('[data-testid=export-area-region]');
if ((await page.locator('[data-testid=export-region-change]').count()) && !(await page.evaluate(() => window.__schematic.getState().tool.kind === 'region'))) await page.click('[data-testid=export-region-change]');
{
  const p = await scr(zb.x - 80, zb.y - 30);
  const q = await scr(vb.x + vb.w + 30, vb.y + vb.h + 30);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(q.x, q.y, { steps: 8 });
  await page.mouse.up();
}
await key('Enter');
await page.waitForSelector('[data-testid=export-region-info]');
await page.click('button:text-is("SVG")');
{
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
  svgFile = path.join(OUT, 'layers-region.svg');
  await dl.saveAs(svgFile);
}
const rs = fs.readFileSync(svgFile, 'utf8');
o = svgOrder(rs);
check('region SVG: clipped, Zoolark, wire, VEGO in the canvas order, breadboard dropped', rs.includes('id="eim-export-region"') && o.ok && !rs.includes('sym-bb-half-400'), JSON.stringify(o));
pngFile = await exportAs('PNG', 'layers-region.png', true);
diff = await pngVsSvg(pngFile, svgFile);
check('region PNG matches the region SVG rendering', diff < 3, `mean difference ${diff.toFixed(2)}`);

check('no page errors', errors.length === 0, errors.join(' | '));
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
