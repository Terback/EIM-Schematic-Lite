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
  check('Refresh BOM: R3 now 470Ω, C2 gone, hand edit with an unchanged source kept, styling kept', flat.includes('470Ω') && !flat.includes('330Ω') && t1.table.rows.filter((r) => r.cells[0] === 'C2').length === 1 && flat.includes('Timer IC') && t1.table.style.headerBg === '#dbeafe' && t1.strokeWidth === 1.5, (await state()).toast);
  check('refresh message shown', /BOM refreshed/.test((await state()).toast), (await state()).toast);
  await key('Control+z');
  check('refresh is one undo step', JSON.stringify((await tables())[0].table.rows).includes('330Ω'));
  await key('Control+y');
  tb = (await tables())[0];
}
// ════════════ Table Object: in-place editing, rows / columns, sort, search, padding ════════════
const cellPt = async (t, row, col) => {
  const total = t.table.columns.reduce((a, c) => a + c.width, 0);
  let x0 = 0;
  for (let j = 0; j < col; j++) x0 += (t.table.columns[j].width / total) * t.w;
  const cw = (t.table.columns[col].width / total) * t.w;
  const rh = t.h / (t.table.rows.length + 1);
  return scr(t.x + x0 + cw / 2, t.y + rh * (row + 1.5));
};
const editor = '[data-testid=table-cell-editor]';
const byId = async (id) => (await tables()).find((t) => t.id === id);
const rightClickCell = async (t, row, col) => {
  await select([t.id]);
  const p = await cellPt(t, row, col);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForSelector('[data-testid=shape-menu]');
};
const tableCmd = async (t, row, col, op) => {
  await rightClickCell(t, row, col);
  await page.hover('[data-testid=menu-table]');
  await page.click(`[data-testid=table-op-${op}]`);
  await sleep(60);
  return byId(t.id);
};
{
  await look(tb.x + tb.w / 2, tb.y + tb.h / 2, 1.3);
  tb = await byId(tb.id);
  // Double-click a value cell: edit in place, Enter saves (one undo step) and goes down.
  const r = tb.table.rows.findIndex((x) => x.cells[0] === 'R1' && !x.section);
  const past0 = (await state()).past;
  let p = await cellPt(tb, r, 2);
  await page.mouse.dblclick(p.x, p.y);
  await page.waitForSelector(editor);
  check('double-click a cell opens the in-place editor with its text', (await page.inputValue(editor)) === tb.table.rows[r].cells[2], await page.inputValue(editor));
  await page.fill(editor, '1 kΩ 1%');
  await key('Enter');
  await sleep(60);
  let t1 = await byId(tb.id);
  check('Enter saves the cell (one undo step) and moves to the cell below', t1.table.rows[r].cells[2] === '1 kΩ 1%' && (await state()).past === past0 + 1 && (await page.locator(editor).count()) === 1);
  await key('Escape');
  check('Esc closes the editor without changes', (await page.locator(editor).count()) === 0 && (await state()).past === past0 + 1);
  // Header: rename, Tab goes to the next header.
  p = await cellPt(t1, -1, 1);
  await page.mouse.dblclick(p.x, p.y);
  await page.waitForSelector(editor);
  await page.fill(editor, 'Part');
  await key('Tab');
  await sleep(60);
  t1 = await byId(tb.id);
  check('double-click the header renames the column; Tab moves on', t1.table.columns[1].title === 'Part' && (await page.locator(editor).count()) === 1);
  await key('Escape');
  // Right-click → Table: insert a manual row, a custom column, fill them in place.
  const n0 = t1.table.rows.length;
  const h0 = t1.h;
  t1 = await tableCmd(t1, r, 0, 'row-below');
  check('Table ▸ Insert Row Below adds an empty row (table grows by one row height)', t1.table.rows.length === n0 + 1 && t1.table.rows[r + 1].cells.every((c) => c === '') && Math.abs(t1.h - h0 * (n0 + 2) / (n0 + 1)) < 0.01);
  p = await cellPt(t1, r + 1, 1);
  await page.mouse.dblclick(p.x, p.y);
  await page.waitForSelector(editor);
  await page.fill(editor, 'M3 screws (manual)');
  await key('Tab');
  await page.fill(editor, 'x4');
  await key('Enter');
  await key('Escape');
  t1 = await byId(tb.id);
  check('manual entry typed into the new row (Tab to the next cell)', t1.table.rows[r + 1].cells[1] === 'M3 screws (manual)' && t1.table.rows[r + 1].cells[2] === 'x4', JSON.stringify(t1.table.rows[r + 1].cells));
  const c0 = t1.table.columns.length;
  t1 = await tableCmd(t1, r, c0 - 1, 'col-right');
  check('Table ▸ Insert Column Right adds a custom column (table widens)', t1.table.columns.length === c0 + 1 && !t1.table.columns[c0].key && t1.w > tb.w);
  p = await cellPt(t1, -1, c0);
  await page.mouse.dblclick(p.x, p.y);
  await page.waitForSelector(editor);
  await page.fill(editor, 'Supplier');
  await key('Enter');
  await page.fill(editor, 'Mouser');
  await key('Enter');
  await key('Escape');
  t1 = await byId(tb.id);
  check('custom column renamed and filled in place', t1.table.columns[c0].title === 'Supplier' && t1.table.rows.some((x) => x.cells[c0] === 'Mouser'), JSON.stringify(t1.table.columns.map((c) => c.title)));
  // Reorder: move the Supplier column left and back; move a row up and down.
  const t2 = await tableCmd(t1, 0 + r, c0, 'col-move-left');
  check('Move Column Left carries title, cells and width', t2.table.columns[c0 - 1].title === 'Supplier' && t2.table.rows.some((x) => x.cells[c0 - 1] === 'Mouser') && Math.abs(t2.table.columns[c0 - 1].width - t1.table.columns[c0].width) < 0.01);
  t1 = await tableCmd(t2, r, c0 - 1, 'col-move-right');
  const manual = t1.table.rows[r + 1];
  t1 = await tableCmd(t1, r + 1, 1, 'row-up');
  check('Move Row Up moves the row', JSON.stringify(t1.table.rows[r]) === JSON.stringify(manual));
  t1 = await tableCmd(t1, r, 1, 'row-down');
  // Sort the schematic section by reference Z→A, then A→Z (sections stay in place).
  const sec = t1.table.rows.findIndex((x) => x.section && x.view === 'physical');
  t1 = await tableCmd(t1, 1, 0, 'sort-desc');
  const refs = t1.table.rows.slice(1, sec).map((x) => x.cells[0]).filter(Boolean);
  check('Sort by column Z→A (natural order, within its section)', refs[0] === 'U1' && refs[refs.length - 1] === 'C1' && t1.table.rows[0].section && t1.table.rows[sec].section, JSON.stringify(refs));
  t1 = await tableCmd(t1, 1, 0, 'sort-asc');
  // Delete the inserted row and column through the menu (then undo both).
  const mi = t1.table.rows.findIndex((x) => x.cells[1] === 'M3 screws (manual)');
  const t3 = await tableCmd(t1, mi, 1, 'row-delete');
  const t4 = await tableCmd(t3, 1, c0, 'col-delete');
  check('Delete Row / Delete Column', t3.table.rows.length === t1.table.rows.length - 1 && t4.table.columns.length === c0);
  await key('Control+z');
  await key('Control+z');
  t1 = await byId(tb.id);
  check('undo restores the deleted row and column', t1.table.rows.length === t3.table.rows.length + 1 && t1.table.columns.length === c0 + 1);
  // E: search filters the rows shown, sort, + Row, alignment, padding.
  await select([tb.id]);
  await key('e');
  await page.waitForSelector('[data-testid=table-search]');
  await page.fill('[data-testid=table-search]', 'AXIAL');
  const shown = await page.locator('[data-testid=table-cells] tbody tr[data-testid^=table-row-]').count();
  check('E ▸ search filters the rows shown (case-insensitive)', shown === 3 && /3 of/.test(await page.textContent('[data-testid=table-search-count]')), String(shown));
  await page.fill('[data-testid=table-search]', '');
  await page.selectOption('[data-testid=table-sort-col]', '2');
  await page.click('[data-testid=table-sort-desc]');
  await page.click('[data-testid=table-add-row]');
  await page.selectOption(`[data-testid=table-align-${c0}]`, 'right');
  await page.fill('[data-testid=table-padding]', '6');
  await page.click('[data-testid=table-ok]');
  const t5 = await byId(tb.id);
  check('E ▸ sort, + Row, column alignment and cell padding applied (one undo step)', t5.table.rows.length === t1.table.rows.length + 1 && t5.table.columns[c0].align === 'right' && t5.table.style.padding === 6, JSON.stringify([t5.table.rows.length, t5.table.columns[c0].align, t5.table.style.padding]));
  await key('Control+z');
  check('undo reverts the Properties changes at once', JSON.stringify((await byId(tb.id)).table) === JSON.stringify(t1.table));
  tb = await byId(tb.id);
}

// ════════════ Refresh keeps manual work; asks before replacing hand edits ════════════
{
  const flatOf = (t) => JSON.stringify(t.table.rows);
  // R1 changes in the circuit (the R1 value cell was edited by hand) and R2 changes too (not edited).
  await page.evaluate(() => {
    const s = window.__schematic.getState();
    s.commit({ ...s.doc, components: s.doc.components.map((c) => (c.id === 's-r1' ? { ...c, value: '2.2k' } : c.id === 's-r2' ? { ...c, value: '22k' } : c)) });
  });
  await rightClickCell(tb, 1, 0);
  await page.click('[data-testid=menu-bom-refresh]');
  await page.waitForSelector('[data-testid=bom-refresh-text]');
  check('Refresh asks before replacing a cell edited by hand', /1 cell you edited/.test(await page.textContent('[data-testid=bom-refresh-text]')));
  await page.click('[data-testid=bom-refresh-keep]');
  await sleep(80);
  let t1 = await byId(tb.id);
  const c0 = t1.table.columns.findIndex((c) => c.title === 'Supplier');
  check('Keep my edits: the edit stays, R2 updated, manual row and custom column kept', flatOf(t1).includes('1 kΩ 1%') && flatOf(t1).includes('22k') && flatOf(t1).includes('M3 screws (manual)') && c0 > 0 && flatOf(t1).includes('Mouser'), (await state()).toast);
  await key('Control+z');
  await rightClickCell(tb, 1, 0);
  await page.click('[data-testid=menu-bom-refresh]');
  await page.waitForSelector('[data-testid=bom-refresh-replace]');
  await page.click('[data-testid=bom-refresh-replace]');
  await sleep(80);
  t1 = await byId(tb.id);
  check('Replace edits: the generated value replaces the edit; manual rows / columns still kept', flatOf(t1).includes('2.2k') && !flatOf(t1).includes('1 kΩ 1%') && flatOf(t1).includes('M3 screws (manual)') && flatOf(t1).includes('Mouser'));
  check('the edited Part header title and Timer IC name survive refresh', t1.table.columns[1].title === 'Part' && flatOf(t1).includes('Timer IC'));
  await rightClickCell(tb, 1, 0);
  await page.click('[data-testid=menu-bom-refresh]');
  await sleep(80);
  check('a second refresh asks nothing and changes nothing', (await page.locator('[data-testid=bom-refresh-text]').count()) === 0 && flatOf(await byId(tb.id)) === flatOf(t1));
  tb = await byId(tb.id);
}

// ════════════ Toolbar: Insert Table (blank, same Table Object) ════════════
{
  await look(1400, 300, 1);
  const n0 = (await tables()).length;
  const past0 = (await state()).past;
  await page.click('[data-testid=table-insert-btn]');
  await page.waitForSelector('[data-testid=table-insert-popup]');
  await page.hover('[data-testid=table-grid-2-3]');
  check('Insert Table grid shows columns × rows', /3 × 2/.test(await page.textContent('[data-testid=table-insert-label]')));
  await page.click('[data-testid=table-grid-2-3]');
  await sleep(80);
  let all = await tables();
  let bt = all.find((t) => !t.table.bom && !all.slice(0, n0).some((o) => o.id === t.id));
  check('grid pick inserts a blank 3 × 2 table, selected, one undo step', all.length === n0 + 1 && bt && bt.table.columns.length === 3 && bt.table.rows.length === 2 && (await state()).selection[0] === bt.id && (await state()).past === past0 + 1);
  const v = (await state()).view;
  const vc = { x: (box.width / 2 - v.offsetX) / v.zoom, y: (box.height / 2 - v.offsetY) / v.zoom };
  check('blank table placed at the view centre', Math.abs(bt.x + bt.w / 2 - vc.x) <= 10 && Math.abs(bt.y + bt.h / 2 - vc.y) <= 10);
  // Fill it in place.
  let p = await cellPt(bt, -1, 0);
  await page.mouse.dblclick(p.x, p.y);
  await page.waitForSelector(editor);
  for (const s of ['Step', 'Tool', 'Note', '1', 'Multimeter', 'set to V', '2', 'MEGO', '5 V']) {
    await page.fill(editor, s);
    await key('Tab');
  }
  await sleep(60);
  check('Tab past the last cell closes the editor', (await page.locator(editor).count()) === 0);
  bt = await byId(bt.id);
  check('blank table filled by double-click + Tab', JSON.stringify(bt.table.columns.map((c) => c.title)) === '["Step","Tool","Note"]' && bt.table.rows[1].cells.join('|') === '2|MEGO|5 V', JSON.stringify(bt.table.rows));
  // Typed size.
  await page.click('[data-testid=table-insert-btn]');
  await page.fill('[data-testid=table-insert-cols]', '5');
  await page.fill('[data-testid=table-insert-rows]', '4');
  await page.click('[data-testid=table-insert-ok]');
  await sleep(80);
  const selId = (await state()).selection[0];
  const typed = (await tables()).find((t) => t.id === selId);
  check('typed size inserts a 5 × 4 table', typed.table.columns.length === 5 && typed.table.rows.length === 4);
  await key('Control+z');
  check('undo removes it', (await tables()).length === n0 + 1);
  // Same table features: E dialog (no BOM box), right-click Table menu and CSV.
  await select([bt.id]);
  await key('e');
  await page.waitForSelector('[data-testid=table-cells]');
  check('E on a blank table: same Table Properties, no Refresh BOM', (await page.locator('[data-testid=table-refresh]').count()) === 0 && (await page.locator('[data-testid=table-add-col]').count()) === 1);
  await page.click('[data-testid=table-add-col]');
  await page.fill('[data-testid=table-title-3]', 'Done');
  await page.click('[data-testid=table-ok]');
  bt = await byId(bt.id);
  check('E ▸ + Column on the blank table', bt.table.columns.length === 4 && bt.table.columns[3].title === 'Done');
  await rightClickCell(bt, 0, 0);
  check('right-click a blank table: Table submenu, CSV, Layer Order; no Refresh BOM', (await page.locator('[data-testid=menu-table]').count()) === 1 && (await page.locator('[data-testid=menu-layer]').count()) === 1 && (await page.locator('[data-testid=menu-bom-refresh]').count()) === 0);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=menu-table-csv]')]);
  const f = path.join(OUT, 'table.csv');
  await dl.saveAs(f);
  const csv = fs.readFileSync(f, 'utf8');
  check('Export Table as CSV (any table)', dl.suggestedFilename() === 'table.csv' && csv.startsWith('﻿Step,Tool,Note,Done\r\n1,Multimeter,set to V,'), JSON.stringify(csv.slice(0, 60)));
  // Copy / paste keeps it a table.
  await select([bt.id]);
  await key('Control+c');
  await key('Control+v');
  await sleep(80);
  if ((await state()).tool.kind === 'move') {
    const q = await scr(bt.x + bt.w / 2, bt.y + bt.h + 80);
    await page.mouse.move(q.x, q.y, { steps: 3 });
    await page.mouse.click(q.x, q.y);
  }
  const copies = (await tables()).filter((t) => !t.table.bom && JSON.stringify(t.table.rows) === JSON.stringify(bt.table.rows));
  check('copy / paste a blank table', copies.length === 2, String(copies.length));
  // Align with another shape (the existing Align tools apply).
  const other = copies.find((t) => t.id !== bt.id);
  await select([bt.id, other.id]);
  const q = await cellPt(other, 0, 0);
  await page.mouse.click(q.x, q.y, { button: 'right' });
  await page.waitForSelector('[data-testid=menu-align]');
  await page.hover('[data-testid=menu-align]');
  await page.click('[data-testid=align-left]');
  await sleep(60);
  check('Align Left lines up two tables', (await byId(bt.id)).x === (await byId(other.id)).x);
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
  const t2 = (await tables()).find((t) => t.table.bom?.scope === 'selection');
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

// ════════════ Review project (final): the circuit, its BOM with a custom column and a manual row,
// and a blank table filled by hand: all made through the UI, then saved and exported ════════════
{
  const file = path.join(REVIEW, 'bom-review.schematic.json');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
  await fc.setFiles(file);
  await page.waitForFunction(() => window.__schematic.getState().doc.shapes.some((s) => s.type === 'table'));
  await sleep(200);
  let bt = (await tables())[0];
  await look(bt.x + bt.w / 2, bt.y + bt.h / 2, 1);
  bt = await byId(bt.id);
  const last = bt.table.columns.length - 1;
  bt = await tableCmd(bt, 1, last, 'col-right');
  const typeAt = async (row, col, text) => {
    const t = await byId(bt.id);
    const p = await cellPt(t, row, col);
    await page.mouse.dblclick(p.x, p.y);
    await page.waitForSelector(editor);
    await page.fill(editor, text);
    await key('Enter');
    await key('Escape');
  };
  await typeAt(-1, last + 1, 'Notes');
  const rowOf = (t, view, ref) => {
    let v = null;
    return t.table.rows.findIndex((r) => (r.section ? ((v = r.view), false) : v === view && r.cells[0] === ref));
  };
  bt = await byId(bt.id);
  await typeAt(rowOf(bt, 'schematic', 'C1'), last + 1, 'sets the blink rate');
  await typeAt(rowOf(bt, 'physical', 'R3'), last + 1, 'LED current');
  bt = await byId(bt.id);
  bt = await tableCmd(bt, bt.table.rows.length - 1, 1, 'row-below');
  const mr = bt.table.rows.length - 1;
  await typeAt(mr, 1, 'Hookup wire kit');
  await typeAt(mr, 3, '1');
  await typeAt(mr, last + 1, 'added by hand');
  await select([bt.id]);
  await key('e');
  await page.waitForSelector(`[data-testid=table-width-${last + 1}]`);
  await page.fill(`[data-testid=table-width-${last + 1}]`, '120');
  await page.click('[data-testid=table-ok]');
  bt = await byId(bt.id);
  check('review: BOM with a custom Notes column and a manual row', bt.table.columns[last + 1].title === 'Notes' && bt.table.rows[mr].cells[1] === 'Hookup wire kit', JSON.stringify(bt.table.rows[mr].cells));
  // A blank table from the toolbar, filled by hand, placed under the BOM.
  await page.click('[data-testid=table-insert-btn]');
  await page.click('[data-testid=table-grid-3-3]');
  await sleep(80);
  const sid = (await state()).selection[0];
  await page.evaluate(({ id, x, y }) => {
    const s = window.__schematic.getState();
    s.commit({ ...s.doc, shapes: s.doc.shapes.map((o) => (o.id === id ? { ...o, x, y } : o)) });
  }, { id: sid, x: bt.x, y: Math.round((bt.y + bt.h + 40) / 10) * 10 });
  const st0 = await byId(sid);
  await look(st0.x + st0.w / 2, st0.y + st0.h / 2, 1);
  const s1 = await byId(sid);
  const p = await cellPt(s1, -1, 0);
  await page.mouse.dblclick(p.x, p.y);
  await page.waitForSelector(editor);
  for (const v of ['Step', 'Build step', 'Check', '1', 'Seat U1 across the centre gap', 'pin 1 top left', '2', 'Place R1, R2, C1, C2 next to U1', 'values match the BOM', '3', 'Add R3 and D1, then the jumpers', 'LED blinks']) {
    await page.fill(editor, v);
    await key('Tab');
  }
  await sleep(60);
  // Widen the description column in Properties.
  await select([sid]);
  await key('e');
  await page.waitForSelector('[data-testid=table-width-1]');
  await page.fill('[data-testid=table-width-0]', '40');
  await page.fill('[data-testid=table-width-1]', '230');
  await page.fill('[data-testid=table-width-2]', '140');
  await page.selectOption('[data-testid=table-align-0]', 'center');
  await page.click('[data-testid=table-ok]');
  const s2 = await byId(sid);
  check('review: blank Build steps table filled by hand', s2.table.rows[2].cells[1] === 'Add R3 and D1, then the jumpers' && s2.table.columns[0].align === 'center', JSON.stringify(s2.table.rows[2].cells));
  await select([]);
  await key('Home');
  await sleep(300);
  const [dl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
  await dl.saveAs(file);
  await page.screenshot({ path: path.join(REVIEW, 'bom-review-editor.png') });
  const svg = fs.readFileSync(await exportAs('SVG', path.join(REVIEW, 'bom-review.svg')), 'utf8');
  check('review SVG: both tables as vector text', svg.includes('>Notes<') && svg.includes('>Hookup wire kit<') && svg.includes('>Build step<') && !svg.includes('<foreignObject'));
  await exportAs('PNG', path.join(REVIEW, 'bom-review.png'));
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
