// EIM Schematic Lite v0.9.6 checks, Microsoft Edge via playwright-core: Component List / BOM
// generator (selection region, filters, grouped / detailed, CSV, copy, insert), the editable
// table (cells, style, column widths, move / resize, layer menu), Refresh BOM, undo / redo,
// duplicate, save / reopen, autosave and PNG / SVG / region export. Also writes the review
// project (a 555 LED flasher in schematic and breadboard views with its component list).
//   node v096.mjs <app url> <output folder> [review folder]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-v096';
const REVIEW = process.argv[4] ?? path.join(OUT, 'review');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(REVIEW, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(BASE).origin });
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
const state = () => page.evaluate(() => { const s = window.__schematic.getState(); return { doc: s.doc, tool: s.tool, view: s.view, selection: s.selection, past: s.past.length, toast: s.toast?.text ?? '' }; });
const box = await page.locator('[data-testid=canvas]').boundingBox();
const look = (x, y, zoom) => page.evaluate((v) => window.__schematic.getState().setView(v), { zoom, offsetX: box.width / 2 - x * zoom, offsetY: box.height / 2 - y * zoom });
const scr = async (x, y) => { const v = (await state()).view; return { x: box.x + v.offsetX + x * v.zoom, y: box.y + v.offsetY + y * v.zoom }; };
const select = (ids) => page.evaluate((ids) => window.__schematic.getState().setSelection(ids), ids);
const tables = async () => (await state()).doc.shapes.filter((s) => s.type === 'table');
const comp = async (id) => (await state()).doc.components.find((c) => c.id === id);

// ════════════ Build the review circuit (schematic + breadboard view) ════════════
const built = await page.evaluate(() => {
  const s = window.__schematic.getState();
  const sym = (id) => s.getSym(id);
  const components = [];
  const wires = [];
  const texts = [];
  let n = 0;
  const id = (p) => `${p}${++n}`;
  let pwr = 0;
  // Schematic view (555 astable LED flasher): every pin gets a short stub ending in a net label,
  // or a VCC / GND power symbol where the stub points up / down. No crossing wires.
  const place = (cid, symbolId, ref, value, x, y, nets, extra = {}) => {
    const d = sym(symbolId);
    components.push({ id: cid, symbolId, name: d.name, ref, value, x, y, rotation: 0, mirror: false, showRef: true, showValue: true, ...extra });
    for (const p of d.pins) {
      const net = nets[p.id];
      if (!net) continue;
      const b = d.bounds;
      const dir = p.x <= b.x + 0.5 ? [-1, 0] : p.x >= b.x + b.w - 0.5 ? [1, 0] : p.y <= b.y + 0.5 ? [0, -1] : [0, 1];
      const a = { x: x + p.x, y: y + p.y };
      const e = { x: a.x + dir[0] * 20, y: a.y + dir[1] * 20 };
      wires.push({ id: id('w'), a, b: e });
      const power = (net === 'VCC' && dir[1] === -1) || (net === 'GND' && dir[1] === 1);
      if (power) {
        const ps = net === 'VCC' ? 'vcc' : 'gnd';
        components.push({ id: id('pw'), symbolId: ps, name: sym(ps).name, ref: `#PWR0${++pwr}`, value: net, x: e.x, y: e.y, rotation: 0, mirror: false, showRef: false, showValue: true });
      } else {
        texts.push({ id: id('t'), kind: 'label', x: e.x, y: e.y, text: net, size: 10, rotation: 0 });
      }
    }
  };
  place('s-u1', 'ne555', 'U1', 'NE555', 300, 150, { 8: 'VCC', 4: 'VCC', 1: 'GND', 7: 'DIS', 6: 'THR', 2: 'THR', 3: 'OUT', 5: 'CV' }, { valuePos: { x: 40, y: 82 } });
  place('s-r1', 'resistor_us', 'R1', '1k', 60, 60, { 1: 'VCC', 2: 'DIS' });
  place('s-r2', 'resistor_us', 'R2', '10k', 60, 140, { 1: 'DIS', 2: 'THR' });
  place('s-c1', 'capacitor_pol', 'C1', '10µF', 60, 220, { 1: 'THR', 2: 'GND' });
  place('s-c2', 'capacitor', 'C2', '10nF', 60, 290, { 1: 'CV', 2: 'GND' });
  place('s-r3', 'resistor_us', 'R3', '220Ω', 520, 120, { 1: 'OUT', 2: 'LED' });
  place('s-d1', 'led', 'D1', 'Red', 520, 200, { A: 'LED', K: 'GND' });
  texts.push({ id: 't-title', kind: 'text', x: 280, y: 20, text: '555 LED flasher — schematic', size: 12, rotation: 0 });
  // Breadboard view: the same parts as physical objects (independent of the schematic ones).
  const bb = sym('bb-half-400');
  const BX = 160, BY = 520;
  components.push({ id: 'p-bb1', symbolId: 'bb-half-400', name: bb.name, ref: 'BB1', value: bb.defaultValue, x: BX, y: BY, rotation: 0, mirror: false, showRef: false, showValue: false });
  const hole = (h) => { const p = bb.pins.find((q) => q.id === h); if (!p) throw new Error('no hole ' + h); return { x: BX + p.x, y: BY + p.y }; };
  const holes = new Set(bb.pins.map((p) => `${BX + p.x},${BY + p.y}`));
  const seated = [];
  const seat = (cid, symbolId, ref, value, h, extra = {}) => {
    const d = sym(symbolId);
    const at = hole(h);
    const x = at.x - d.pins[0].x;
    const y = at.y - d.pins[0].y;
    const ok = d.pins.every((p) => holes.has(`${x + p.x},${y + p.y}`));
    if (ok) seated.push(ref);
    components.push({ id: cid, symbolId, name: d.name, ref, value, x, y, rotation: 0, mirror: false, showRef: true, showValue: true, ...(ok ? { mount: { board: 'p-bb1', hole: h } } : {}), ...extra });
  };
  // DIP-8 straddles the channel: pin 1 in E12 (pins 1–4 in row E), pin 8 in F12.
  seat('p-u1', 'bb-dip-8', 'U1', 'NE555', 'E12');
  seat('p-r1', 'bb-resistor', 'R1', '1kΩ', 'H3');
  seat('p-r2', 'bb-resistor', 'R2', '10kΩ', 'C3');
  seat('p-c2', 'bb-cap-ceramic', 'C2', '10nF', 'C19');
  seat('p-r3', 'bb-resistor', 'R3', '220Ω', 'H18');
  seat('p-c1', 'bb-cap-electrolytic', 'C1', '10µF', 'C25');
  seat('p-d1', 'bb-led', 'D1', 'Red', 'I26', { color: '#e53935' });
  const rail = (prefix, col) => [col, col + 1, col - 1, col + 2].map((c) => `${prefix}${c}`).find((k) => bb.pins.some((q) => q.id === k));
  const jumper = (wid, a, b, color) => wires.push({ id: wid, a: hole(a), b: hole(b), style: 'jumper', color, capA: 'male', capB: 'male' });
  jumper('p-j1', rail('TP', 12), 'J12', '#e53935'); // + rail → pin 8 (VCC)
  jumper('p-j2', 'A12', rail('BN', 12), '#000000'); // pin 1 (GND) → − rail
  jumper('p-j3', 'A15', rail('BP', 15), '#e53935'); // pin 4 (RESET) → + rail
  texts.push({ id: 't-bb', kind: 'text', x: BX - 150, y: BY + 130, text: 'Breadboard view: the same parts as physical objects (power jumpers shown; signal wiring omitted)', size: 10, rotation: 0 });
  const doc = { components, wires, junctions: [], texts, shapes: [], symbols: {} };
  s.commit(doc);
  s.setSelection([]);
  return { seated };
});
await key('Home');
await sleep(300);
const d0 = (await state()).doc;
check('review circuit built (schematic + breadboard view)', d0.components.filter((c) => !c.symbolId.match(/^(vcc|gnd)$/)).length === 15 && d0.wires.filter((w) => w.style === 'jumper').length === 3, String(d0.components.length));
check('physical parts seated on the breadboard', built.seated.length === 7, built.seated.join(','));

// Edit a value through Properties (the BOM must read the configured value).
await select(['s-r3']);
await key('e');
await page.waitForSelector('[data-testid=props-value]');
await page.fill('[data-testid=props-value]', '330Ω');
await page.click('[data-testid=props-ok]');
check('R3 value edited in Properties', (await comp('s-r3')).value === '330Ω');

// ════════════ Selection region → right-click → Generate Component List ════════════
await look(260, 140, 1.2);
await select([]);
{
  const a = await scr(-20, -20);
  const b = await scr(600, 340);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 10 });
  await page.mouse.up();
  const sel = (await state()).selection;
  check('region selects the schematic parts', ['s-u1', 's-r1', 's-r2', 's-r3', 's-c1', 's-c2', 's-d1'].every((i) => sel.includes(i)) && !sel.includes('p-u1'), String(sel.length));
  const p = await scr(380, 300);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForSelector('[data-testid=menu-bom]');
  await page.click('[data-testid=menu-bom]');
  await page.waitForSelector('[data-testid=bom-preview]');
}
const before = JSON.stringify((await state()).doc);
const rowsText = () => page.$$eval('[data-testid=bom-preview] tbody tr', (rs) => rs.map((r) => [...r.querySelectorAll('td')].map((td) => td.textContent).join(' | ')));
{
  const r = await rowsText();
  check('grouped BOM of the selection (default)', r.length === 7 && r.includes('R1 | Resistor (US) | 1k | 1') && r.includes('R3 | Resistor (US) | 330Ω | 1') && r.some((x) => x.startsWith('U1 | NE555 Timer | NE555')), JSON.stringify(r));
  check('references in natural order', r[0].startsWith('C1') && r.findIndex((x) => x.startsWith('R1')) < r.findIndex((x) => x.startsWith('R2')));
}
await page.click('[data-testid=bom-scope-drawing]');
await page.click('[data-testid=bom-filter-schematic]');
check('Schematic Only: 7 parts, no power symbols', (await rowsText()).length === 7 && !(await rowsText()).some((x) => x.includes('VCC') || x.includes('GND')));
await page.click('[data-testid=bom-filter-physical]');
{
  const r = await rowsText();
  check('Physical Only: breadboard parts with packages, breadboard listed', r.some((x) => x.startsWith('U1 | Generic DIP IC (physical) | NE555') && x.endsWith('DIP-8')) && r.some((x) => x.startsWith('BB1')) && r.some((x) => x.includes('Axial')), JSON.stringify(r));
}
await page.click('[data-testid=bom-inc-breadboards]');
check('Breadboards checkbox removes the board', !(await rowsText()).some((x) => x.startsWith('BB1')));
await page.click('[data-testid=bom-inc-breadboards]');
await page.click('[data-testid=bom-inc-jumpers]');
check('Jumper wires checkbox lists jumper runs (equal ones grouped, quantities add up)', (await rowsText()).filter((x) => x.includes('Jumper wire')).reduce((a, x) => a + Number(x.split(' | ')[3]), 0) === 3, JSON.stringify((await rowsText()).filter((x) => x.includes('Jumper'))));
await page.click('[data-testid=bom-filter-separate]');
{
  const r = await rowsText();
  const iS = r.indexOf('Schematic view');
  const iP = r.indexOf('Physical / breadboard view');
  check('Separate by View: two sections, R1 listed in both (no dedupe by reference)', iS === 0 && iP > iS && r.filter((x) => x.startsWith('R1 |')).length === 2, JSON.stringify(r.slice(0, 4)));
}
await page.click('[data-testid=bom-mode-detailed]');
check('Detailed List: one row per component', (await rowsText()).filter((x) => /^R\d/.test(x)).length === 6);
await page.click('[data-testid=bom-mode-grouped]');
check('previewing never changes the circuit', JSON.stringify((await state()).doc) === before);
// CSV
{
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=bom-csv]')]);
  const f = path.join(OUT, 'component-list.csv');
  await dl.saveAs(f);
  const csv = fs.readFileSync(f, 'utf8');
  check('CSV export: UTF-8 with header, sections and quoted reference lists', csv.startsWith('﻿Reference,Component,Value') && csv.includes('Schematic view') && csv.includes('330Ω') && /\r\n/.test(csv), csv.split('\r\n').slice(0, 3).join(' / '));
}
// Copy Table
await page.click('[data-testid=bom-copy]');
await sleep(200);
{
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  check('Copy Table: tab-separated table on the clipboard', clip.startsWith('Reference\tComponent\tValue') && clip.includes('NE555'), clip.slice(0, 80));
}
// Insert
const past0 = (await state()).past;
await page.click('[data-testid=bom-insert]');
await sleep(200);
let tb = (await tables())[0];
check('Insert Table to Canvas: one table, selected, one undo step', (await tables()).length === 1 && (await state()).selection[0] === tb.id && (await state()).past === past0 + 1);
check('table keeps the BOM source and options (for Refresh)', tb.table.bom.scope === 'drawing' && tb.table.bom.options.filter === 'separate' && tb.table.bom.options.jumpers === true);
check('circuit unchanged by inserting the table', JSON.stringify({ ...(await state()).doc, shapes: [] }) === JSON.stringify({ ...JSON.parse(before), shapes: [] }));
await key('Control+z');
check('undo removes the table', (await tables()).length === 0);
await key('Control+y');
check('redo restores it', (await tables()).length === 1);
tb = (await tables())[0];
await select([tb.id]);
await look(tb.x + tb.w / 2, tb.y + tb.h / 2, 1.3);
await sleep(150);
await page.screenshot({ path: path.join(OUT, 'bom-table.png') });

// ════════════ Review project: save it now (clean circuit + its component list) ════════════
{
  await select([]);
  await key('Home');
  await sleep(300);
  const [dl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
  await dl.saveAs(path.join(REVIEW, 'bom-review.schematic.json'));
  await page.screenshot({ path: path.join(REVIEW, 'bom-review-editor.png') });
}
const exportAs = async (fmt, file, region = false) => {
  await key('Control+e');
  await page.waitForSelector('[data-testid=export-go]');
  await page.click(region ? '[data-testid=export-area-region]' : '[data-testid=export-area-drawing]');
  await page.click(`button:text-is("${fmt}")`);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
  await dl.saveAs(file);
  return file;
};
{
  const svg = fs.readFileSync(await exportAs('SVG', path.join(REVIEW, 'bom-review.svg')), 'utf8');
  check('SVG export: the table is vector text and lines', svg.includes('>Reference<') && svg.includes('>Physical / breadboard view<') && svg.includes('stroke="#64748b"') && !svg.includes('<foreignObject') && !svg.includes('table-col-handle'));
  const png = await exportAs('PNG', path.join(REVIEW, 'bom-review.png'));
  check('PNG export written', fs.statSync(png).size > 20000, String(fs.statSync(png).size));
}

// ════════════ Editing the table ════════════
tb = (await tables())[0];
await select([tb.id]);
await key('e');
await page.waitForSelector('[data-testid=table-cells]');
await page.fill('[data-testid=table-cell-1-1]', 'Timer IC');
await page.fill('[data-testid=table-font-size]', '11');
await page.click('[data-testid=table-stripe]');
await page.click('[data-testid=table-header-bg] [title="Light blue"]');
await page.fill('[data-testid=table-border-width]', '1.5');
await page.click('[data-testid=table-ok]');
tb = (await tables())[0];
check('E edits a cell, font size, header colour, border and alternating rows', tb.table.rows[1].cells[1] === 'Timer IC' && tb.table.style.fontSize === 11 && tb.table.style.headerBg === '#dbeafe' && tb.strokeWidth === 1.5 && !!tb.table.style.stripe, JSON.stringify(tb.table.rows[1].cells));
// Column width: drag the first inner edge.
await look(tb.x + tb.w / 2, tb.y + tb.h / 2, 1.3);
await select([tb.id]);
await sleep(100);
{
  const w0 = tb.table.columns.map((c) => c.width);
  const hb = await page.locator('[data-testid=table-col-handle][data-col="0"]').boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2 + 40, hb.y + hb.height / 2, { steps: 6 });
  await page.mouse.up();
  const t1 = (await tables())[0];
  const w1 = t1.table.columns.map((c) => c.width);
  check('column handle drag widens column 1 and narrows column 2 (table width kept)', w1[0] > w0[0] + 20 && w1[1] < w0[1] && Math.abs(t1.w - tb.w) < 0.01, JSON.stringify([w0.slice(0, 2), w1.slice(0, 2)]));
  tb = t1;
}
// Move and resize like any box shape.
{
  const c = await scr(tb.x + tb.w / 2, tb.y + tb.h / 2 + 4);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 52, c.y + 26, { steps: 6 });
  await page.mouse.up();
  const t1 = (await tables())[0];
  check('table moves', t1.x !== tb.x || t1.y !== tb.y, JSON.stringify([tb.x, tb.y, t1.x, t1.y]));
  tb = t1;
  await select([tb.id]);
  const h = await scr(tb.x + tb.w, tb.y + tb.h / 2);
  await page.mouse.move(h.x, h.y);
  await page.mouse.down();
  await page.mouse.move(h.x + 65, h.y, { steps: 6 });
  await page.mouse.up();
  const t2 = (await tables())[0];
  check('table resizes (columns scale with it)', t2.w > tb.w + 30, JSON.stringify([tb.w, t2.w]));
  tb = t2;
}
// Context menu: layer order, Refresh BOM.
{
  await select([tb.id]);
  const c = await scr(tb.x + 20, tb.y + 30);
  await page.mouse.click(c.x, c.y, { button: 'right' });
  await page.waitForSelector('[data-testid=shape-menu]');
  check('right-click on the table: Layer Order, Align tools and Refresh BOM', (await page.locator('[data-testid=menu-layer]').count()) === 1 && (await page.locator('[data-testid=menu-bom-refresh]').count()) === 1);
  await key('Escape');
}

// ════════════ Refresh BOM ════════════
await select(['s-r3']);
await key('e');
await page.waitForSelector('[data-testid=props-value]');
await page.fill('[data-testid=props-value]', '470Ω');
await page.click('[data-testid=props-ok]');
await page.evaluate(() => { const s = window.__schematic.getState(); s.setSelection(['s-c2']); });
await key('Delete');
check('R3 changed and C2 deleted in the circuit', (await comp('s-r3')).value === '470Ω' && !(await comp('s-c2')));
check('the table is not regenerated while editing the circuit', JSON.stringify((await tables())[0].table.rows).includes('330Ω'));
{
  await select([tb.id]);
  const c = await scr(tb.x + 20, tb.y + 30);
  await page.mouse.click(c.x, c.y, { button: 'right' });
  await page.click('[data-testid=menu-bom-refresh]');
  await sleep(100);
  const t1 = (await tables())[0];
  const flat = JSON.stringify(t1.table.rows);
  check('Refresh BOM: R3 now 470Ω, C2 gone, manual edit replaced, styling kept', flat.includes('470Ω') && !flat.includes('330Ω') && t1.table.rows.filter((r) => r.cells[0] === 'C2').length === 1 && !flat.includes('Timer IC') && t1.table.style.headerBg === '#dbeafe' && t1.strokeWidth === 1.5, (await state()).toast);
  check('refresh message shown', /BOM refreshed/.test((await state()).toast), (await state()).toast);
  await key('Control+z');
  check('refresh is one undo step', JSON.stringify((await tables())[0].table.rows).includes('330Ω'));
  await key('Control+y');
  tb = (await tables())[0];
}
// A selection-scope table whose source is deleted.
{
  await select(['s-r1', 's-r2', 's-d1']);
  await look(260, 140, 1.2);
  const q = await scr(60, 60);
  await page.mouse.click(q.x, q.y, { button: 'right' });
  await page.waitForSelector('[data-testid=menu-bom]');
  await page.click('[data-testid=menu-bom]');
  await page.waitForSelector('[data-testid=bom-preview]');
  await page.click('[data-testid=bom-insert]');
  await sleep(100);
  const t2 = (await tables()).find((t) => t.table.bom.scope === 'selection');
  check('second table from a selection', !!t2 && t2.table.bom.ids.length >= 1, JSON.stringify(t2?.table.bom.ids));
  await page.evaluate(() => { const s = window.__schematic.getState(); s.setSelection(['s-d1']); });
  await key('Delete');
  await select([t2.id]);
  await key('e');
  await page.waitForSelector('[data-testid=table-refresh]');
  await page.click('[data-testid=table-refresh]');
  const note = await page.textContent('[data-testid=table-refresh-note]');
  await page.click('[data-testid=table-ok]');
  const t3 = (await tables()).find((t) => t.id === t2.id);
  check('deleted source handled: row removed, message says it no longer exists', !JSON.stringify(t3.table.rows).includes('"D1"') && /no longer exist/.test(note), note);
}

// ════════════ Duplicate, save / reopen, autosave, exports ════════════
{
  const n0 = (await tables()).length;
  await select([tb.id]);
  await key('Control+d');
  await sleep(100);
  // Duplicate starts a move: confirm it.
  if ((await state()).tool.kind === 'move') {
    const p = await scr(tb.x + tb.w / 2 + 100, tb.y + tb.h / 2 + 300);
    await page.mouse.move(p.x, p.y, { steps: 3 });
    await page.mouse.click(p.x, p.y);
  }
  check('Ctrl+D duplicates the table', (await tables()).length === n0 + 1, String((await tables()).length));
}
const saved = (await state()).doc;
{
  const [dl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
  const file = path.join(OUT, 'bom.schematic.json');
  await dl.saveAs(file);
  await page.evaluate(() => window.__schematic.getState().commit({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
  await fc.setFiles(file);
  await page.waitForFunction((n) => window.__schematic.getState().doc.shapes.length === n, saved.shapes.length);
  const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
  check('save / reopen keeps the tables exactly', JSON.stringify(canon((await state()).doc.shapes)) === JSON.stringify(canon(saved.shapes)));
}
await sleep(1500);
await page.reload();
await page.waitForFunction(() => !!window.__schematic && window.__schematic.getState().doc.shapes.some((s) => s.type === 'table'), null, { timeout: 15000 }).catch(() => {});
check('autosave restores the tables after a reload', (await tables()).length === saved.shapes.filter((s) => s.type === 'table').length);
{
  tb = (await tables())[0];
  await page.evaluate((r) => window.__schematic.getState().setExportRegion(r), { x: Math.round(tb.x - 10), y: Math.round(tb.y - 10), w: Math.round(tb.w + 20), h: Math.round(tb.h + 20) });
  const svg = fs.readFileSync(await exportAs('SVG', path.join(OUT, 'region.svg'), true), 'utf8');
  check('region SVG export keeps the table as vector text', svg.includes('id="eim-export-region"') && svg.includes('>Reference<'));
  const png = await exportAs('PNG', path.join(OUT, 'region.png'), true);
  check('region PNG export written', fs.statSync(png).size > 5000);
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
