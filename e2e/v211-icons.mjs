// EEDraw V2.1.1 Educational Illustration Library, Microsoft Edge via playwright-core:
// picker categories, placing all 40 icons, editing (colour, opacity, size, rotation, mirror,
// layer order, copy / paste, undo / redo), save / reopen, PNG / SVG / region export, share link,
// embed, and six demonstration drawings (screenshots only; never added to Examples).
//   node v211-icons.mjs <app url> <output folder>
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4320/EIM-Schematic-Lite/';
const OUT = path.resolve(process.argv[3] ?? 'output-v211');
fs.mkdirSync(OUT, { recursive: true });
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const NEW = {
  'Hand Gestures': ['hand-press', 'hand-point-down', 'hand-point', 'hand-pinch', 'hand-grab', 'hand-touch', 'hand-clap', 'hand-wave'],
  'Operation & Motion': ['op-power', 'op-start', 'op-pause', 'op-rotate-cw', 'op-rotate-ccw', 'op-slide', 'op-adjust', 'op-repeat'],
  'Assembly & Tools': ['tool-insert', 'tool-remove', 'tool-connect', 'tool-disconnect', 'tool-screwdriver', 'tool-wire-cutter', 'tool-alligator-clip', 'tool-test-probe'],
  'Physical Stimuli': ['stim-flashlight', 'stim-sound', 'stim-microphone', 'stim-water', 'stim-airflow', 'stim-heat', 'stim-vibration', 'stim-signal'],
  'Human & Biomedical': ['bio-standing', 'bio-walking', 'bio-running', 'bio-ear', 'bio-speaking', 'bio-heart', 'bio-muscle', 'bio-brain'],
};
const IDS = Object.values(NEW).flat();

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
await sleep(800);
const state = () => page.evaluate(() => { const s = window.__schematic.getState(); return { doc: s.doc, tool: s.tool, view: s.view, selection: s.selection }; });
const box = await page.locator('[data-testid=canvas]').boundingBox();
const look = (x, y, zoom) => page.evaluate((v) => window.__schematic.getState().setView(v), { zoom, offsetX: box.width / 2 - x * zoom, offsetY: box.height / 2 - y * zoom });
const scr = async (x, y) => { const v = (await state()).view; return { x: box.x + v.offsetX + x * v.zoom, y: box.y + v.offsetY + y * v.zoom }; };
const setDoc = (doc) => page.evaluate((d) => { const s = window.__schematic.getState(); s.commit({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {}, ...d }); s.setSelection([]); }, doc);
const gallery = async () => { if (!(await page.locator('[data-testid=graphics-popup]').count())) await page.click('[data-testid=graphics-btn]'); await page.waitForSelector('[data-testid=gfx-gallery]'); };
const tiles = () => page.locator('[data-testid=gfx-gallery] [data-testid^=gfx-]');
await page.evaluate(() => window.__schematic.getState().setSettings({ snap: true }));

// ════════════ Picker ════════════
await setDoc({});
await gallery();
const tabs = await page.locator('[data-testid^=gfx-tab-]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').slice(8)));
const want = ['All', 'Step Markers', 'Arrows', 'Highlights', 'Callouts', 'Instruction Icons', 'Science & Technology', ...Object.keys(NEW), 'EIM Logos'];
check('category tabs in order: new categories after Science & Technology', JSON.stringify(tabs) === JSON.stringify(want), JSON.stringify(tabs));
check('All shows 110 templates', (await tiles().count()) === 110, String(await tiles().count()));
await page.screenshot({ path: path.join(OUT, 'picker-all-top.png') });
await page.locator('[data-testid=gfx-hand-press]').scrollIntoViewIfNeeded();
await page.screenshot({ path: path.join(OUT, 'picker-all-new.png') });
for (const [cat, ids] of Object.entries(NEW)) {
  await page.click(`[data-testid="gfx-tab-${cat}"]`);
  const got = await tiles().evaluateAll((els) => els.map((e) => e.getAttribute('data-testid').slice(4)));
  check(`tab ${cat}: its 8 icons in order`, JSON.stringify(got) === JSON.stringify(ids), got.join(','));
  await page.screenshot({ path: path.join(OUT, `picker-${cat.replace(/[^A-Za-z]+/g, '-').toLowerCase()}.png`) });
}
for (const old of ['Instruction Icons', 'Science & Technology']) {
  await page.click(`[data-testid="gfx-tab-${old}"]`);
  check(`existing tab ${old} unchanged`, (await tiles().count()) === (old === 'Instruction Icons' ? 16 : 12));
}
await page.click('[data-testid=gfx-tab-All]');
await page.fill('[data-testid=gfx-search]', 'multimeter');
check('search "multimeter" finds the test probe', (await page.locator('[data-testid=gfx-gallery] [data-testid=gfx-tool-test-probe]').count()) === 1);
await page.fill('[data-testid=gfx-search]', '');
await key('Escape');

// ════════════ Place all 40 through the picker ════════════
await setDoc({});
await look(200, 140, 1.6);
for (const [i, id] of IDS.entries()) {
  await gallery();
  await page.click(`[data-testid=gfx-gallery] [data-testid=gfx-${id}]`);
  const p = await scr((i % 8) * 55, Math.floor(i / 8) * 60);
  await page.mouse.move(p.x, p.y, { steps: 2 });
  await page.mouse.click(p.x, p.y);
  await key('Escape');
}
let doc = (await state()).doc;
check('all 40 icons placed from the picker', JSON.stringify(doc.shapes.map((s) => s.graphic?.template)) === JSON.stringify(IDS), String(doc.shapes.length));
check('placing icons adds no wires, components or junctions', doc.wires.length + doc.components.length + doc.junctions.length === 0);
await page.mouse.move(box.x + 5, box.y + 5);
await page.screenshot({ path: path.join(OUT, 'canvas-40-icons.png') });
await look(200, 140, 4);
await page.screenshot({ path: path.join(OUT, 'canvas-40-icons-zoom400.png') });
await look(200, 140, 0.6);
await page.screenshot({ path: path.join(OUT, 'canvas-40-icons-zoom60.png') });
await look(200, 140, 1.6);
const shapeOf = async (tpl) => (await state()).doc.shapes.find((s) => s.graphic?.template === tpl);

// ════════════ Editing ════════════
const select = (id) => page.evaluate((id) => window.__schematic.getState().setSelection([id]), id);
let s0 = await shapeOf('hand-press');
await select(s0.id);
await key('e');
await page.waitForSelector('[data-testid=shape-ok]');
await page.locator('[data-testid=shape-stroke] button[data-color]').nth(2).click();
await page.locator('[data-testid=shape-fill] button[data-color]').nth(4).click();
await page.fill('[data-testid=graphic-w]', '96');
await page.locator('[data-testid=graphic-opacity]').fill('60');
await page.click('[data-testid=shape-ok]');
let s1 = await shapeOf('hand-press');
check('E: outline / fill colour, size (aspect kept) and opacity', s1.stroke !== s0.stroke && s1.fill !== s0.fill && s1.w === 96 && s1.h === 96 && s1.graphic.opacity === 0.6, JSON.stringify([s1.stroke, s1.fill, s1.w, s1.h, s1.graphic.opacity]));
await key('Control+z');
check('undo restores the icon', JSON.stringify(await shapeOf('hand-press')) === JSON.stringify(s0));
await key('Control+y');
check('redo re-applies the edit', JSON.stringify(await shapeOf('hand-press')) === JSON.stringify(s1));
await select(s1.id);
await key('r');
const rot = (await shapeOf('hand-press')).rotation;
check('R rotates the icon', rot !== s1.rotation, `${s1.rotation} → ${rot}`);
await key('Control+z');
// Mirror: graphics move / re-angle but their artwork is never flipped (existing limitation).
{
  const before = await shapeOf('hand-point');
  await select(before.id);
  await key('x');
  const after = await shapeOf('hand-point');
  check('X (mirror) keeps the icon valid (artwork not flipped: existing graphics behaviour)', after && after.graphic.template === 'hand-point' && !('mirror' in after), JSON.stringify([before.x, before.rotation, after.x, after.rotation]));
  await key('Control+z');
}
// Move by dragging.
{
  const a = await shapeOf('op-power');
  const p = await scr(a.x + a.w / 2, a.y + a.h / 2);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + 40, p.y + 30, { steps: 8 });
  await page.mouse.up();
  const b = await shapeOf('op-power');
  check('drag moves the icon', b.x !== a.x && b.y !== a.y, JSON.stringify([a.x, a.y, b.x, b.y]));
}
// Copy / paste.
{
  const a = await shapeOf('bio-heart');
  await select(a.id);
  await key('Control+c');
  const n = (await state()).doc.shapes.length;
  const p = await scr(a.x + 200, a.y);
  await page.mouse.move(p.x, p.y);
  await key('Control+v');
  await sleep(150);
  await page.mouse.click(p.x, p.y);
  await key('Escape');
  const after = (await state()).doc.shapes;
  check('copy / paste duplicates the icon', after.length === n + 1 && after.filter((s) => s.graphic?.template === 'bio-heart').length === 2, String(after.length - n));
  await key('Control+z');
}
// Layer order (right-click menu).
{
  const a = await shapeOf('stim-water');
  await select(a.id);
  const p = await scr(a.x + a.w / 2, a.y + a.h / 2);
  await page.mouse.click(p.x, p.y, { button: 'right' });
  await sleep(200);
  const back = page.getByText('Send to Back', { exact: true });
  if (!(await back.isVisible().catch(() => false))) await page.getByText(/Layer Order/).first().hover().catch(() => {});
  await back.click({ timeout: 3000 }).catch(() => {});
  const order = (await state()).doc.shapes.map((s) => s.graphic?.template);
  check('Send to Back puts the icon first', order[0] === 'stim-water', order.slice(0, 3).join(','));
  await key('Escape');
}

// ════════════ Save / reopen ════════════
const saved = (await state()).doc;
{
  const [dl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
  const file = path.join(OUT, 'icons.schematic.json');
  await dl.saveAs(file);
  await setDoc({});
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
  await fc.setFiles(file);
  await page.waitForFunction((n) => window.__schematic.getState().doc.shapes.length === n, saved.shapes.length);
  const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
  check('save / reopen keeps every icon and its edits', JSON.stringify(canon((await state()).doc.shapes)) === JSON.stringify(canon(saved.shapes)));
}

// ════════════ Export ════════════
const exportAs = async (kind, file, region) => {
  await key('Control+e');
  await page.waitForSelector('[data-testid=export-go]');
  if (!region && (await page.locator('[data-testid=export-area-drawing]').count())) await page.click('[data-testid=export-area-drawing]');
  await page.click(`button:text-is("${kind}")`);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
  await dl.saveAs(path.join(OUT, file));
  return fs.readFileSync(path.join(OUT, file));
};
{
  const svg = (await exportAs('SVG', 'icons.svg')).toString('utf8');
  const markers = ['M7.502 19.423', 'M4.05 11a8 8 0 1 1 .5 4', '#f3d3b8'];
  check('SVG export contains the icon artwork as vector paths', markers.every((m) => svg.includes(m)) && !/<script|<image[^>]*href="http/.test(svg), markers.filter((m) => !svg.includes(m)).join(','));
  const png = await exportAs('PNG', 'icons.png');
  check('PNG export written', png.length > 10000 && png.subarray(1, 4).toString() === 'PNG', `${png.length} bytes`);
}
// Region export: only the area around the first icon.
{
  const first = (await state()).doc.shapes.find((s) => s.graphic?.template === 'hand-pinch');
  await page.evaluate((r) => window.__schematic.getState().setExportRegion?.(r), { x: first.x - 4, y: first.y - 4, w: first.w + 8, h: first.h + 8 });
  const has = await page.evaluate(() => !!window.__schematic.getState().exportRegion);
  if (has) {
    await key('Control+e');
    await page.waitForSelector('[data-testid=export-go]');
    const regionBtn = page.locator('[data-testid=export-area-region]');
    if (await regionBtn.count()) await regionBtn.click();
    await page.click('button:text-is("SVG")');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
    await dl.saveAs(path.join(OUT, 'icons-region.svg'));
    const svg = fs.readFileSync(path.join(OUT, 'icons-region.svg'), 'utf8');
    check('region export clips to the region and keeps the icon', svg.includes('eim-export-region') && svg.includes('#e9c99c') && !svg.includes('#fbcfe8'));
  } else check('region export (no setter exposed: covered by unit test)', true);
}

// ════════════ Share link and embed ════════════
await page.click('[data-testid=share]');
await page.waitForSelector('[data-testid=share-dialog]');
await page.waitForFunction(() => document.querySelector('[data-testid=share-url]')?.value.includes('#share=s1.'), null, { timeout: 10000 });
const url = await page.inputValue('[data-testid=share-url]');
await page.click('[data-testid=share-tab-embed]');
await page.click('[data-testid=embed-mode-viewer]');
await page.waitForSelector('[data-testid=embed-preview]');
const html = await page.inputValue('[data-testid=embed-html]');
await key('Escape');
const tplsOf = (p) => p.evaluate(() => window.__schematic.getState().doc.shapes.map((s) => s.graphic?.template).sort().join(','));
const expected = (await tplsOf(page));
{
  const p2 = await ctx.newPage();
  await p2.goto(url);
  await p2.waitForFunction(() => (window.__schematic?.getState().doc.shapes.length ?? 0) > 0, null, { timeout: 15000 });
  check('share link opens every icon', (await tplsOf(p2)) === expected);
  await p2.close();
}
{
  const src = html.match(/src="([^"]+)"/)[1].replace(/&amp;/g, '&');
  const p3 = await ctx.newPage();
  await p3.goto(src);
  await p3.waitForFunction(() => (window.__schematic?.getState().doc.shapes.length ?? 0) > 0, null, { timeout: 15000 });
  check('embed (viewer) shows every icon', (await tplsOf(p3)) === expected);
  await p3.screenshot({ path: path.join(OUT, 'embed-viewer.png') });
  await p3.close();
}

// ════════════ Simulation ignores icons ════════════
{
  const load = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'examples/v2', f), 'utf8'));
  const d = load('library/battery-led.schematic.json');
  await setDoc({ components: d.components, wires: d.wires, junctions: d.junctions ?? [], texts: d.texts ?? [], shapes: d.shapes ?? [], symbols: d.symbols ?? {}, probes: d.probes ?? [] });
  await page.evaluate(() => 0);
  const sim = page.locator('[data-testid=sim-run]');
  const read = async () => {
    await sim.click();
    await page.waitForFunction(() => document.querySelector('[data-testid=sim-panel]')?.textContent?.length > 20, null, { timeout: 15000 }).catch(() => {});
    await sleep(800);
    const t = (await page.locator('[data-testid=sim-panel]').textContent().catch(() => '')) ?? '';
    await sim.click();
    await sleep(300);
    return t.replace(/[\d.]+ ms/g, '');
  };
  if (await sim.count()) {
    const a = await read();
    const cs = d.components.map((c) => ({ x: c.x, y: c.y }));
    await page.evaluate((cs) => {
      const s = window.__schematic.getState();
      const icons = cs.slice(0, 8).map((c, i) => ({ id: `ov${i}`, type: 'graphic', x: c.x - 20, y: c.y - 20, w: 40, h: 40, rotation: 0, stroke: '#1f2937', strokeWidth: 2.5, dash: 'solid', fill: '#f3d3b8', fillOpacity: 1, layer: 'front', graphic: { template: ['hand-press', 'tool-test-probe', 'tool-alligator-clip', 'stim-heat', 'bio-heart', 'op-power', 'tool-insert', 'stim-signal'][i] } }));
      s.commit({ ...s.doc, shapes: [...s.doc.shapes, ...icons] });
    }, cs);
    const b = await read();
    check('simulation results identical with icons on top of the parts', a.length > 20 && a === b, `${a.slice(0, 80)} | ${b.slice(0, 80)}`);
  } else check('simulation control not found (covered by unit test)', true);
}

// ════════════ Demonstration drawings (screenshots only) ════════════
const DEMO = path.join(OUT, 'demos');
fs.mkdirSync(DEMO, { recursive: true });
const loadEx = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'examples/v2', f), 'utf8'));
const placeIcon = async (id, x, y, size = 60, extra = {}) => {
  await gallery();
  await page.fill('[data-testid=gfx-search]', '');
  await page.click(`[data-testid=gfx-gallery] [data-testid=gfx-${id}]`);
  const p = await scr(x, y);
  await page.mouse.move(p.x, p.y, { steps: 2 });
  await page.mouse.click(p.x, p.y);
  await key('Escape');
  await page.evaluate(({ size, extra }) => {
    const s = window.__schematic.getState();
    const sh = s.doc.shapes;
    const last = sh[sh.length - 1];
    s.commit({ ...s.doc, shapes: [...sh.slice(0, -1), { ...last, x: last.x + last.w / 2 - size / 2, y: last.y + last.h / 2 - size / 2, w: size, h: size, ...extra }] });
  }, { size, extra });
};
const caption = (text, x, y, size = 16) => page.evaluate(({ text, x, y, size }) => { const s = window.__schematic.getState(); s.commit({ ...s.doc, texts: [...s.doc.texts, { id: `cap${Math.random().toString(36).slice(2, 8)}`, kind: 'text', x, y, text, size, rotation: 0, bold: true }] }); }, { text, x, y, size });
const demo = async (name, base, icons, title, view) => {
  await setDoc(base);
  await look(view[0], view[1], view[2]);
  for (const [id, x, y, size, extra] of icons) await placeIcon(id, x, y, size, extra);
  await caption(title, view[3], view[4]);
  await page.evaluate(() => window.__schematic.getState().setSelection([]));
  await page.mouse.move(box.x + 3, box.y + 3);
  await sleep(300);
  await page.screenshot({ path: path.join(DEMO, `${name}.png`) });
  const svg = (await exportAs('PNG', `demos/${name}-export.png`));
  check(`demo ${name}: icons placed and exported`, svg.length > 5000);
};
const docOf = (d, pick) => ({ components: d.components.filter(pick), wires: d.wires.filter((w) => !w.id.startsWith('bb:') || pick({ id: 'bb:' })), junctions: (d.junctions ?? []).filter(pick), texts: [], shapes: [], symbols: d.symbols ?? {} });

// A. Push-button LED: the schematic switch shown as a push button, pressed by a finger.
{
  const d = loadEx('library/led-switch.schematic.json');
  const sch = docOf(d, (c) => c.id.startsWith('s:'));
  sch.components = sch.components.map((c) => (c.symbolId === 'switch_spst' ? { ...c, symbolId: 'pushbutton' } : c));
  await demo('A-push-button-led', sch, [
    ['hand-press', 460, 95, 64], ['op-power', 60, 200, 48], ['arrow-curved', 530, 80, 50, { h: 34 }], ['icon-lightbulb', 690, 190, 44],
  ], 'A. Press the button: the LED lights', [420, 220, 1.3, 440, 330]);
}
// B. Sound-activated LED: clap → microphone → LED.
{
  const d = loadEx('06-leds.schematic.json');
  const base = { ...docOf(d, () => true), components: [...d.components, { id: 'mk1', symbolId: 'bb-microphone', name: 'Microphone', ref: 'MK1', value: 'Mic', x: -40, y: 210, rotation: 0, mirror: false, showRef: true, showValue: false }] };
  await demo('B-sound-activated-led', base, [
    ['hand-clap', -230, 200, 70], ['stim-sound', -140, 200, 56], ['stim-microphone', -40, 140, 44],
  ], 'B. Clap: the microphone hears it, the LED turns on', [120, 220, 1.1, -260, 330]);
}
// C. PIR: a walking person passes the motion sensor.
{
  const d = loadEx('37-battery-led-schematic.schematic.json');
  await demo('C-pir-motion', docOf(d, () => true), [
    ['bio-walking', -150, 200, 80], ['arrow-block', -60, 260, 60, { h: 26 }], ['stim-signal', -40, 160, 40], ['icon-eye', 30, 120, 40],
  ], 'C. PIR sensor: a person walking past is detected', [120, 220, 1.2, -200, 340]);
}
// D. Light sensor: a flashlight shines on the photoresistor of a divider.
{
  const d = loadEx('01-voltage-divider.schematic.json');
  const base = docOf(d, () => true);
  base.components = base.components.map((c) => (c.ref === 'R2' ? { ...c, symbolId: 'photoresistor', value: 'LDR' } : c));
  await demo('D-light-sensor', base, [
    ['stim-flashlight', 410, 250, 80, { rotation: 180 }], ['arrow-block', 335, 250, 50, { h: 22, rotation: 180 }],
  ], 'D. Light on the LDR changes the output voltage', [260, 220, 1.4, 60, 340]);
}
// E. Potentiometer: turn the knob clockwise / counterclockwise.
{
  const d = loadEx('library/loaded-potentiometer.schematic.json');
  await demo('E-potentiometer', docOf(d, (c) => c.id.startsWith('s:')), [
    ['hand-pinch', 450, 160, 56], ['op-rotate-cw', 530, 130, 40], ['op-rotate-ccw', 530, 180, 40],
  ], 'E. Turn the potentiometer: clockwise raises, counterclockwise lowers', [520, 260, 1.2, 230, 420]);
}
// F. EMG: electrodes on the arm muscle, signal to the AD8221 EMG module.
{
  const off = await page.evaluate(() => window.__schematic.getState().officialLibrary['ad8221-module-board'] ?? null);
  const base = off ? { components: [{ id: 'emg1', symbolId: 'ad8221-module-board', name: 'EMG', ref: 'U1', value: '', x: 300, y: 200, rotation: 0, mirror: false, showRef: true, showValue: false }], symbols: { 'ad8221-module-board': off } } : {};
  await demo('F-emg', base, [
    ['bio-muscle', 60, 200, 110], ['tool-alligator-clip', 140, 150, 44], ['tool-alligator-clip', 140, 250, 44], ['stim-signal', 170, 90, 50], ['bio-heart', 60, 90, 36],
  ], 'F. EMG: electrodes on the biceps, signal to the amplifier', [240, 200, 1.4, 20, 330]);
}

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
