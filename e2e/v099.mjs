// EIM Schematic Lite v0.9.9 checks, Microsoft Edge via playwright-core: pin-based Smart Guides
// for schematic symbols (placement, move / drag, duplicate, rotation, scale, Grid Snap on / off,
// Alt bypass, no connections made) and the configurable Pin Header / Connector (library entry,
// presets, stable pins, warning, names, undo / redo, BOM, save / load, exports, old projects).
//   node v099.mjs <app url> <output folder>
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-v099';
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
let dialogAction = 'accept';
let lastDialog = '';
page.on('dialog', (d) => {
  lastDialog = d.message();
  void (dialogAction === 'accept' ? d.accept() : d.dismiss());
});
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
const state = () => page.evaluate(() => { const s = window.__schematic.getState(); return { doc: s.doc, tool: s.tool, view: s.view, cursor: s.cursor, guides: s.guides, past: s.past.length }; });
const box = await page.locator('[data-testid=canvas]').boundingBox();
const look = (x, y, zoom) => page.evaluate((v) => window.__schematic.getState().setView(v), { zoom, offsetX: box.width / 2 - x * zoom, offsetY: box.height / 2 - y * zoom });
const scr = async (x, y) => { const v = (await state()).view; return { x: box.x + v.offsetX + x * v.zoom, y: box.y + v.offsetY + y * v.zoom }; };
const moveTo = async (x, y, steps = 4) => { const p = await scr(x, y); await page.mouse.move(p.x, p.y, { steps }); await sleep(60); };
const setDoc = (doc) => page.evaluate((d) => { const s = window.__schematic.getState(); s.setTool({ kind: 'select' }); s.setSelection([]); s.commit({ junctions: [], texts: [], shapes: [], symbols: {}, ...d }); }, doc);
const setSnap = (snap) => page.evaluate((v) => window.__schematic.getState().setSettings({ snap: v }), snap);
const C = (id, symbolId, x, y, extra = {}) => ({ id, symbolId, name: '', ref: id.toUpperCase(), value: '', x, y, rotation: 0, mirror: false, showRef: true, showValue: true, ...extra });
const comp = async (id) => (await state()).doc.components.find((c) => c.id === id);
const pinGuides = (g, axis, v) => g.some((q) => q.axis === axis && Math.abs(q.value - v) < 0.01);
const overlayGuides = () => page.locator('[data-testid=object-guide]').count();

await look(300, 250, 1);
// A 1x4 connector J1 at (200, 200): pins at x = 170, y = 170 / 190 / 210 / 230.
const base = { components: [C('j1', 'pin_header_1x4', 200, 200, { value: 'Conn_01x04' })], wires: [] };

// ════════════ 1. Pin alignment during initial placement ════════════
{
  await setDoc(base);
  await setSnap(false);
  await page.click('[data-testid=sym-resistor_us]');
  // Resistor pins at (∓30, 0): at y = 172.8 they are 2.8 units off the row of pin 1 (y = 170).
  await moveTo(400.4, 172.8);
  let s = await state();
  check('Grid Snap OFF: placing a resistor across a gap snaps its pins to the connector row', s.cursor.y === 170 && Math.abs(s.cursor.x - 400.4) < 0.01, JSON.stringify(s.cursor));
  check('… and shows a horizontal dashed guide through the shared row', pinGuides(s.guides, 'y', 170) && (await overlayGuides()) >= 1, String(s.guides.length));
  await page.screenshot({ path: path.join(OUT, 'place-guides-snap-off.png') });
  await moveTo(400.4, 180);
  s = await state();
  check('… free movement outside the tolerance (no guide)', Math.abs(s.cursor.y - 180) < 0.01 && s.guides.length === 0, JSON.stringify(s.cursor));
  // Stable: once locked on 170, moving 8 units away still holds (within 1.5 × tolerance).
  await moveTo(400.4, 173);
  await moveTo(400.4, 178);
  s = await state();
  check('… stable snapping: a held row is kept within the release distance', s.cursor.y === 170, String(s.cursor.y));
  await moveTo(202.5, 320);
  s = await state();
  check('… vertical guide when a pin lines up with a column of pins', s.cursor.x === 200 && pinGuides(s.guides, 'x', 170), JSON.stringify(s.cursor));
  await page.keyboard.down('Alt');
  await moveTo(400.4, 172.8);
  s = await state();
  await page.keyboard.up('Alt');
  check('… Alt bypasses the guides', Math.abs(s.cursor.y - 172.8) < 0.01 && s.guides.length === 0, JSON.stringify(s.cursor));
  await moveTo(400.4, 172.8);
  const p = await scr(400.4, 172.8);
  await page.mouse.click(p.x, p.y);
  await sleep(100);
  s = await state();
  const r = s.doc.components.find((c) => c.symbolId === 'resistor_us');
  check('placed exactly on the aligned position, no wire or connection created', r && r.y === 170 && s.doc.wires.length === 0 && s.doc.junctions.length === 0, r ? `${r.x},${r.y}` : 'none');
  await key('Escape');
}
{
  await setDoc(base);
  await setSnap(true);
  await page.click('[data-testid=sym-resistor_us]');
  await moveTo(401, 172);
  let s = await state();
  check('Grid Snap ON: the grid holds and guides show the exact pin alignment', s.cursor.x === 400 && s.cursor.y === 170 && pinGuides(s.guides, 'y', 170), JSON.stringify(s.cursor));
  await moveTo(401, 182);
  s = await state();
  check('… no guide (and no pull) when no pin lines up', s.cursor.y === 180 && s.guides.length === 0, JSON.stringify(s.cursor));
  // Rotated placement: R turns the resistor, its pins are on one row.
  await key('r');
  await moveTo(401, 221);
  s = await state();
  check('… rotated resistor: transformed pins (y ∓ 30) align on the row', s.cursor.y === 220 && pinGuides(s.guides, 'y', 190) && !pinGuides(s.guides, 'y', 220), JSON.stringify(s.guides.map((g) => g.axis + g.value)));
  await page.screenshot({ path: path.join(OUT, 'place-guides-rotated.png') });
  await key('Escape');
  check('Esc ends placement and clears the guides', (await state()).guides.length === 0 && (await overlayGuides()) === 0);
}

// ════════════ 2. Moving, dragging, duplicating, scale ════════════
{
  await setSnap(false);
  await setDoc({ components: [...base.components, C('r1', 'resistor_us', 400, 260, { value: '10k' })], wires: [] });
  // Mouse drag (G behaviour): grab the body and drag it up by 87: pins at y 173 → snap to 170.
  const a = await scr(400, 260);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  const b = await scr(400, 173);
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await sleep(80);
  let s = await state();
  check('dragging a resistor shows pin guides (Grid Snap off)', pinGuides(s.guides, 'y', 170) && (await overlayGuides()) >= 1, JSON.stringify(s.guides.map((g) => g.axis + g.value)));
  await page.mouse.up();
  await sleep(80);
  check('… and drops it with its pins exactly on the rows', (await comp('r1')).y === 170, String((await comp('r1')).y));
  check('… without creating wires', (await state()).doc.wires.length === 0);
  // Duplicate (Ctrl+D): the copy follows the cursor and aligns too.
  await page.evaluate(() => window.__schematic.getState().setSelection(['r1']));
  await moveTo(400, 170);
  await key('Control+d');
  await moveTo(500, 233, 6);
  s = await state();
  check('duplicate: the floating copy aligns by its pins', s.tool.kind === 'move' && pinGuides(s.guides, 'y', 230), JSON.stringify(s.guides.map((g) => g.axis + g.value)));
  await key('Escape');
  // Keyboard move (M) also aligns.
  await page.evaluate(() => window.__schematic.getState().setSelection(['r1']));
  await moveTo(400, 170);
  await key('m');
  await moveTo(470, 192, 6);
  s = await state();
  check('M move: pin guides while moving', pinGuides(s.guides, 'y', 190) || pinGuides(s.guides, 'y', 210), JSON.stringify(s.guides.map((g) => g.axis + g.value)));
  await key('Escape');
  // Scaled component: guides use the scaled pin positions (pins at x ∓ 60 for scale 2).
  await setDoc({ components: [C('r9', 'resistor_us', 600, 400, { scale: 2 })], wires: [] });
  await page.click('[data-testid=sym-resistor_us]');
  await moveTo(572, 300);
  s = await state();
  check('scaled component: alignment uses its transformed pins', s.cursor.x === 570 && pinGuides(s.guides, 'x', 540), JSON.stringify(s.cursor));
  await key('Escape');
  // Annotations keep box alignment.
  await setDoc({ components: [], wires: [], shapes: [{ id: 'sh1', type: 'rect', x: 100, y: 100, w: 80, h: 40, rotation: 0, layer: 'front', stroke: '#000000', strokeWidth: 1.5 }, { id: 'sh2', type: 'rect', x: 300, y: 300, w: 80, h: 40, rotation: 0, layer: 'front', stroke: '#000000', strokeWidth: 1.5 }] });
  await page.evaluate(() => window.__schematic.getState().setSelection(['sh2']));
  await moveTo(340, 320);
  await key('m');
  await moveTo(340, 122, 6);
  s = await state();
  check('shapes still align by their boxes', s.guides.some((g) => g.axis === 'y' && [100, 120, 140].includes(g.value)), JSON.stringify(s.guides.map((g) => g.axis + g.value)));
  await key('Escape');
  await setSnap(true);
}

// ════════════ 3. Configurable Pin Header / Connector ════════════
const openProps = async (id) => {
  await page.evaluate((cid) => window.__schematic.getState().setDialog({ type: 'props', id: cid }), id);
  await page.waitForSelector('[data-testid=props-header]');
};
{
  const tiles = async (id) => page.locator(`[data-testid=sidebar] [data-testid="sym-${id}"]`).count();
  check('library: one Pin Header / Connector, old Connector / Pin Header entries hidden', (await tiles('pin_header_1x4')) === 1 && (await tiles('conn_2')) === 0 && (await tiles('pin_header')) === 0);
  await page.fill('[data-testid=sidebar-search]', 'connector');
  await sleep(150);
  check('search finds only the configurable header', (await tiles('pin_header_1x4')) === 1 && (await tiles('conn_2')) === 0);
  await page.fill('[data-testid=sidebar-search]', '');
  // J1 with wires on pins 1 (170,170) and 4 (170,230).
  await setDoc({
    components: [C('j1', 'pin_header_1x4', 200, 200, { value: 'Conn_01x04' })],
    wires: [{ id: 'w1', a: { x: 100, y: 170 }, b: { x: 170, y: 170 } }, { id: 'w4', a: { x: 100, y: 230 }, b: { x: 170, y: 230 } }],
  });
  const past0 = (await state()).past;
  await openProps('j1');
  await page.selectOption('[data-testid=props-header-preset]', '2x3');
  await page.click('[data-testid=props-ok]');
  await sleep(100);
  let s = await state();
  let j = s.doc.components.find((c) => c.id === 'j1');
  const ends = s.doc.wires.flatMap((w) => [w.a, w.b]);
  const at = (x, y) => ends.some((p) => p.x === x && p.y === y);
  check('preset 2x3: generated symbol, value Conn_02x03', j.symbolId === 'pin_header_2x3' && j.value === 'Conn_02x03', `${j.symbolId} ${j.value}`);
  check('… retained pins keep their wires (pin 1 → (150,180), pin 4 → (250,200))', at(150, 180) && at(250, 200), JSON.stringify(ends));
  check('… one undo step', s.past === past0 + 1);
  await key('Control+z');
  await sleep(80);
  check('undo restores the 1x4 and its wires', (await comp('j1')).symbolId === 'pin_header_1x4' && (await state()).doc.wires.some((w) => w.b.x === 170 && w.b.y === 230));
  await key('Control+y');
  await sleep(80);
  check('redo re-applies the 2x3', (await comp('j1')).symbolId === 'pin_header_2x3');
  // Shrinking to 1x2 would remove the connected pin 4: warned; Cancel keeps everything.
  await openProps('j1');
  await page.selectOption('[data-testid=props-header-preset]', '1x2');
  dialogAction = 'dismiss';
  lastDialog = '';
  await page.click('[data-testid=props-ok]');
  await sleep(100);
  check('removing a connected pin asks first (names the pin)', /Pin 4 is connected/.test(lastDialog), lastDialog);
  check('… declining keeps the dialog open and the document unchanged', (await page.locator('[data-testid=props-header]').count()) === 1);
  await page.click('button:text-is("Cancel")');
  await sleep(80);
  check('… after Cancel the header is still 2x3', (await comp('j1')).symbolId === 'pin_header_2x3');
  dialogAction = 'accept';
  await openProps('j1');
  await page.selectOption('[data-testid=props-header-rows]', '1');
  await page.fill('[data-testid=props-header-per-row]', '12');
  await page.click('[data-testid=props-ok]');
  await sleep(100);
  j = await comp('j1');
  check('custom pins per row (1x12), value follows', j.symbolId === 'pin_header_1x12' && j.value === 'Conn_01x12', `${j.symbolId} ${j.value}`);
  // Names and pin numbers.
  await openProps('j1');
  await page.selectOption('[data-testid=props-header-preset]', '1x4');
  await page.fill('[data-testid=props-header-name-1]', 'VCC');
  await page.fill('[data-testid=props-header-name-2]', 'GND');
  await page.fill('[data-testid=props-header-name-3]', 'SDA');
  await page.fill('[data-testid=props-header-name-4]', 'SCL');
  await page.uncheck('[data-testid=props-header-numbers]');
  await page.click('[data-testid=props-ok]');
  await sleep(100);
  j = await comp('j1');
  check('pin names and hidden numbers stored per instance', JSON.stringify(j.config) === JSON.stringify({ showPinNumbers: false, pinNames: ['VCC', 'GND', 'SDA', 'SCL'] }), JSON.stringify(j.config));
  const sceneText = await page.$$eval('[data-testid=canvas] text', (ts) => ts.map((t) => t.textContent));
  check('names drawn on the canvas, numbers hidden', ['VCC', 'GND', 'SDA', 'SCL'].every((n) => sceneText.includes(n)) && !sceneText.includes('3'), sceneText.join(','));
  await page.screenshot({ path: path.join(OUT, 'header-names.png') });
  // A double-row header with names and numbers, for the review image.
  await page.evaluate(() => {
    const s = window.__schematic.getState();
    s.commit({ ...s.doc, components: [...s.doc.components, { id: 'j2', symbolId: 'pin_header_2x5', name: '', ref: 'J2', value: 'Conn_02x05', x: 420, y: 220, rotation: 0, mirror: false, showRef: true, showValue: true, config: { pinNames: ['5V', '5V', 'SDA', 'GND', 'SCL', 'TX', 'GND', 'RX', 'IO4', 'IO5'] } }] });
  });
  await sleep(100);
  await page.screenshot({ path: path.join(OUT, 'header-2x5.png') });
}
{
  // BOM
  await page.evaluate(() => window.__schematic.getState().setSelection(['j1', 'j2']));
  const p = await scr(200, 200);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await page.waitForSelector('[data-testid=menu-bom]');
  await page.click('[data-testid=menu-bom]');
  await page.waitForSelector('[data-testid=bom-preview]');
  const rows = await page.$$eval('[data-testid=bom-preview] tbody tr', (rs) => rs.map((r) => r.textContent));
  check('BOM lists both headers with their configuration', rows.some((r) => r.includes('Conn_01x04')) && rows.some((r) => r.includes('Conn_02x05')) && rows.some((r) => r.includes('Pin Header / Connector')), rows.join(' / '));
  await page.evaluate(() => { window.__schematic.getState().setDialog(null); document.activeElement?.blur(); });
  await sleep(100);
}
{
  // Save / load
  const saved = (await state()).doc;
  const [dl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
  const file = path.join(OUT, 'headers.schematic.json');
  await dl.saveAs(file);
  await setDoc({ components: [], wires: [] });
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
  await fc.setFiles(file);
  await page.waitForFunction(() => window.__schematic.getState().doc.components.length === 2);
  const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
  const now = (await state()).doc;
  check('save / reopen keeps headers, names and wires exactly', JSON.stringify(canon(now.components)) === JSON.stringify(canon(saved.components)) && JSON.stringify(canon(now.wires)) === JSON.stringify(canon(saved.wires)));
  check('project file embeds no symbol definitions for headers (built-in)', Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')).symbols ?? {}).length === 0);
}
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
  const svg = fs.readFileSync(await exportAs('SVG', path.join(OUT, 'headers.svg')), 'utf8');
  check('SVG export draws the pin names', ['VCC', 'SCL', 'IO5'].every((n) => svg.includes(`>${n}<`)) && !svg.includes('object-guide'));
  const png = await exportAs('PNG', path.join(OUT, 'headers.png'));
  check('PNG export written', fs.statSync(png).size > 5000, String(fs.statSync(png).size));
}
{
  // Old projects: Connector (2-pin) and Pin Header (1x4) still load, draw and keep their wires.
  await setDoc({
    components: [C('o1', 'conn_2', 200, 200, { value: 'Conn_01x02', name: 'Connector (2-pin)' }), C('o2', 'pin_header', 400, 200, { value: 'Conn_01x04', name: 'Pin Header (1x4)' })],
    wires: [{ id: 'ow', a: { x: 100, y: 190 }, b: { x: 170, y: 190 } }],
  });
  await sleep(100);
  const g = await page.locator('[data-testid=canvas] [data-id="o1"], [data-testid=canvas] [data-component="o1"]').count();
  const s0 = await state();
  check('old Connector / Pin Header components still resolve and render', s0.doc.components.length === 2 && (await page.$$eval('[data-testid=canvas] text', (ts) => ts.map((t) => t.textContent))).includes('O2'), String(g));
  await openProps('o1');
  await page.click('[data-testid=props-ok]');
  await sleep(80);
  const s1 = await state();
  check('OK on an old connector without changes keeps it as it is (no undo step)', (await comp('o1')).symbolId === 'conn_2' && s1.past === s0.past);
  await openProps('o1');
  await page.selectOption('[data-testid=props-header-preset]', '1x3');
  await page.click('[data-testid=props-ok]');
  await sleep(80);
  check('… configuring it converts to the generated header and keeps its wire on pin 1', (await comp('o1')).symbolId === 'pin_header_1x3' && (await state()).doc.wires.some((w) => w.b.x === 170 && w.b.y === 180), JSON.stringify((await state()).doc.wires));
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
await browser.close();
process.exit(failed.length ? 1 : 0);
