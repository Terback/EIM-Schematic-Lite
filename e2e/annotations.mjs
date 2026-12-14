// EIM Schematic Lite v0.4 annotation checks (Microsoft Edge via playwright-core).
// Optional and self-contained, like acceptance.mjs: install with `npm install` inside e2e/.
//   1. start the app:  npm run dev -- --port 4317
//   2. run:            cd e2e && npm run annotations
// usage: node annotations.mjs <baseUrl> <outputDir>
// Builds a small educational schematic (battery, resistor, LED, coloured wires) and annotates it
// through the real UI: dashed translucent highlight sent behind the circuit, ellipse, arrow,
// multiline text box and styled text; then resize, move, rotate, duplicate, copy/paste, delete,
// undo/redo, stacking, autosave recovery and PNG/SVG export. Runs headless in a fresh profile.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output/annotations';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};
const state = () => page.evaluate(() => {
  const s = window.__schematic.getState();
  return { doc: s.doc, selection: s.selection, tool: s.tool.kind, dialog: s.dialog?.type ?? null, past: s.past.length, menu: s.contextMenu };
});

await page.goto(BASE);
await page.waitForFunction(() => Object.keys(window.__schematic.getState().officialLibrary).length > 0);
await page.waitForTimeout(400);

// ── Circuit: battery → resistor → LED, coloured wires ──
await page.evaluate(() => {
  const s = window.__schematic.getState();
  const comp = (id, symbolId, ref, value, x, y) => ({ id, symbolId, name: symbolId, ref, value, x, y, rotation: 0, mirror: false, showRef: true, showValue: true });
  const red = '#e53935', blue = '#1e88e5';
  s.loadDocument({
    components: [comp('bt', 'battery', 'BT1', '9V', 0, 0), comp('r1', 'resistor_us', 'R1', '470Ω', 120, 0), { ...comp('d1', 'led', 'D1', 'Red', 240, 0), color: '#e53935' }],
    wires: [
      { id: 'w1', a: { x: 30, y: 0 }, b: { x: 90, y: 0 }, color: red },
      { id: 'w2', a: { x: 150, y: 0 }, b: { x: 210, y: 0 }, color: red },
      { id: 'w3', a: { x: 270, y: 0 }, b: { x: 270, y: 80 }, color: blue },
      { id: 'w4', a: { x: 270, y: 80 }, b: { x: -30, y: 80 }, color: blue },
      { id: 'w5', a: { x: -30, y: 80 }, b: { x: -30, y: 0 }, color: blue },
    ],
    junctions: [],
    texts: [],
    shapes: [],
    symbols: {},
  });
});
// Frame a fixed view so world → screen is predictable.
await page.evaluate(() => window.__schematic.getState().setView({ zoom: 2, offsetX: 300, offsetY: 400 }));
const box = await page.locator('[data-testid=canvas]').boundingBox();
const scr = async (x, y) => {
  const v = await page.evaluate(() => window.__schematic.getState().view);
  return { x: box.x + v.offsetX + x * v.zoom, y: box.y + v.offsetY + y * v.zoom };
};
const move = async (x, y) => {
  const p = await scr(x, y);
  await page.mouse.move(p.x, p.y, { steps: 2 });
};
const drag = async (a, b, opts = {}) => {
  const pa = await scr(a[0], a[1]);
  const pb = await scr(b[0], b[1]);
  await page.mouse.move(pa.x, pa.y);
  await page.mouse.down(opts);
  await page.mouse.move((pa.x + pb.x) / 2, (pa.y + pb.y) / 2, { steps: 4 });
  await page.mouse.move(pb.x, pb.y, { steps: 4 });
  await page.mouse.up(opts);
};
const clickAt = async (x, y, opts = {}) => {
  const p = await scr(x, y);
  await page.mouse.click(p.x, p.y, opts);
};

const sceneCircles = await page.evaluate(() => document.querySelector('[data-testid=canvas] > g > g:nth-child(1)')?.innerHTML.match(/<circle/g)?.length ?? 0);

const pickShape = async (preset) => {
  await page.click('[data-testid=shapes-menu]');
  await page.click(`[data-testid=shape-${preset}]`);
};

// ── 1. Dashed translucent highlight rectangle around the resistor ──
await pickShape('rect');
let st = await state();
check('shape tool active and shown in status bar', st.tool === 'shape' && (await page.textContent('[data-testid=tool-indicator]')) === 'Shape');
await drag([70, -40], [170, 40]);
st = await state();
const hl = st.doc.shapes[0];
check('rectangle drawn by drag, snapped to grid', hl && hl.type === 'rect' && hl.x === 70 && hl.y === -40 && hl.w === 100 && hl.h === 80, JSON.stringify(hl && { x: hl.x, y: hl.y, w: hl.w, h: hl.h }));
check('after drawing: select tool, new shape selected, one undo step', st.tool === 'select' && st.selection[0] === hl.id && st.past === 1);

await page.keyboard.press('e');
await page.waitForSelector('[data-testid=shape-ok]');
await page.click('[data-testid=shape-dash-dashed]');
await page.click('[data-testid=shape-stroke] [data-color="#e53935"]');
const livePreview = await page.evaluate(() => window.__schematic.getState().doc.shapes[0]);
check('live preview while editing', livePreview.dash === 'dashed' && livePreview.stroke === '#e53935');
await page.click('[data-testid=shape-cancel]');
st = await state();
check('Cancel restores the shape', st.doc.shapes[0].dash === 'solid' && st.doc.shapes[0].stroke === '#1e88e5' && st.past === 1);

await page.keyboard.press('e');
await page.waitForSelector('[data-testid=shape-ok]');
await page.click('[data-testid=shape-dash-dashed]');
await page.click('[data-testid=shape-stroke] [data-color="#fb8c00"]');
await page.click('[data-testid=shape-fill] [data-color="#fdd835"]');
await page.locator('[data-testid=shape-opacity]').fill('30');
await page.click('[data-testid=shape-ok]');
st = await state();
check('highlight style: dashed orange, yellow 30 % fill', st.doc.shapes[0].dash === 'dashed' && st.doc.shapes[0].fill === '#fdd835' && Math.abs(st.doc.shapes[0].fillOpacity - 0.3) < 1e-9 && st.past === 2);

// Layer Order is a submenu of the right-click menu (v0.9.2): open it, then pick the command.
const layerCmd = async (op) => {
  await page.hover('[data-testid=menu-layer]');
  await page.click(`[data-testid=stack-${op}]`);
};
// Right-click → Send to Back (behind the circuit).
await page.keyboard.press('Escape');
await clickAt(160, 30, { button: 'right' });
await page.waitForSelector('[data-testid=shape-menu]');
check('right-click opens the shape menu', true);
await layerCmd('back');
st = await state();
check('Send to Back puts the highlight behind the circuit', st.doc.shapes[0].layer === 'back' && !st.menu);
const order = await page.evaluate(() => {
  const html = document.querySelector('[data-testid=canvas] g[pointer-events=none]:not([opacity])')?.innerHTML ?? '';
  return { hl: html.indexOf('fill="#fdd835"'), comp: html.indexOf('<use') };
});
check('canvas draws the highlight before the components', order.hl > -1 && order.hl < order.comp, JSON.stringify(order));
// The resistor inside the highlight still gets the click.
await page.keyboard.press('Escape');
await clickAt(120, 0);
st = await state();
check('component inside a back-layer highlight is still clickable', st.selection[0] === 'r1');
await page.keyboard.press('Escape');

// ── 2. Ellipse around the LED ──
await pickShape('ellipse');
await drag([200, -30], [280, 30]);
st = await state();
const el = st.doc.shapes.at(-1);
check('ellipse drawn', el.type === 'ellipse' && el.w === 80 && el.h === 60 && el.layer === 'front');
await page.keyboard.press('e');
await page.waitForSelector('[data-testid=shape-ok]');
await page.click('[data-testid=shape-stroke] [data-color="#43a047"]');
await page.selectOption('[data-testid=shape-width]', '3');
await page.click('[data-testid=shape-ok]');
// Send the ellipse backward once: it goes behind the circuit too.
await page.keyboard.press('Escape');
await clickAt(240, -30, { button: 'right' });
await page.waitForSelector('[data-testid=shape-menu]');
await layerCmd('backward');
st = await state();
check('Send Backward moves the ellipse behind the circuit (above the highlight)', st.doc.shapes.map((s) => s.layer).join() === 'back,back' && st.doc.shapes[1].id === el.id);
await clickAt(240, -30, { button: 'right' });
await page.waitForSelector('[data-testid=shape-menu]');
await layerCmd('forward');
st = await state();
check('Bring Forward brings it back above the circuit', st.doc.shapes.find((s) => s.id === el.id).layer === 'front');
await page.keyboard.press('Escape');

// ── 3. Arrow pointing at the LED ──
await pickShape('arrow');
await drag([340, -90], [290, -20]);
st = await state();
const ar = st.doc.shapes.at(-1);
check('arrow drawn with an end arrowhead', ar.type === 'line' && ar.arrowEnd && !ar.arrowStart && ar.x === 340 && ar.w === -50 && ar.h === 70, JSON.stringify({ x: ar.x, y: ar.y, w: ar.w, h: ar.h }));
await page.keyboard.press('Escape');

// ── 4. Explanatory text box (dialog opens straight after drawing) ──
await pickShape('textbox');
await drag([300, -150], [480, -100]);
await page.waitForSelector('[data-testid=shape-text]');
await page.fill('[data-testid=shape-text]', 'LED lights when current\nflows through R1');
await page.click('[data-testid=shape-text-style-bold]');
await page.click('[data-testid=shape-text-style-align-center]');
await page.selectOption('[data-testid=shape-text-style-size]', '14');
await page.click('[data-testid=shape-fill] [data-color="#ffffff"]');
await page.locator('[data-testid=shape-opacity]').fill('100');
await page.click('[data-testid=shape-stroke] [data-color="#757575"]');
await page.click('[data-testid=shape-ok]');
st = await state();
const tb = st.doc.shapes.at(-1);
check('text box with multiline bold centred text, white fill and border', tb.type === 'textbox' && tb.label.text.includes('\n') && tb.label.bold && tb.label.align === 'center' && tb.label.size === 14 && tb.fill === '#ffffff' && tb.stroke === '#757575');
check('text box creation is one undo step', st.past === 9, `past=${st.past}`);
const tspans = await page.$$eval(`[data-testid=canvas] g[data-id="${tb.id}"] tspan`, (e) => e.length);
check('text box renders two lines', tspans === 2);

// Cancel on a new text box removes it.
await pickShape('textbox');
await drag([0, 150], [100, 180]);
await page.waitForSelector('[data-testid=shape-cancel]');
await page.click('[data-testid=shape-cancel]');
st = await state();
check('Cancel on a new text box discards it', st.doc.shapes.length === 4 && st.past === 9);

// ── 5. Styled free text (T) ──
await page.keyboard.press('Escape');
await move(-30, 130);
await page.keyboard.press('t');
await page.waitForSelector('[data-testid=text-input]');
await page.fill('[data-testid=text-input]', 'Series circuit: battery → resistor → LED');
await page.click('[data-testid=text-style-italic]');
await page.click('[data-testid=text-style-color] [data-color="#1e88e5"]');
await page.selectOption('[data-testid=text-style-size]', '12');
await page.click('[data-testid=text-ok]');
st = await state();
const tx = st.doc.texts[0];
check('free text with colour, italic and size', tx && tx.italic && tx.color === '#1e88e5' && tx.size === 12 && !tx.bold);

// ── 6. Circuit untouched by the annotations ──
const sceneAfter = await page.evaluate(() => document.querySelector('[data-testid=canvas] > g > g:nth-child(1)')?.innerHTML.match(/<circle/g)?.length ?? 0);
check('no junction dots added by shapes', sceneAfter === sceneCircles, `${sceneCircles} → ${sceneAfter}`);
check('wires unchanged', JSON.stringify(st.doc.wires.map((w) => [w.a, w.b])) === JSON.stringify([[{ x: 30, y: 0 }, { x: 90, y: 0 }], [{ x: 150, y: 0 }, { x: 210, y: 0 }], [{ x: 270, y: 0 }, { x: 270, y: 80 }], [{ x: 270, y: 80 }, { x: -30, y: 80 }], [{ x: -30, y: 80 }, { x: -30, y: 0 }]]));

await page.keyboard.press('Escape');
await page.mouse.move(box.x + 5, box.y + 5);
await page.waitForTimeout(150);
await page.screenshot({ path: `${OUT}/educational.png` });

// ── 7. Manipulation: resize, move, rotate, duplicate, copy/paste, delete, undo/redo ──
const pastBefore = (await state()).past;
await clickAt(240, -30); // ellipse outline (top)
st = await state();
check('click selects the ellipse', st.selection[0] === el.id);
const handles = await page.$$('[data-testid=shape-handle]');
check('8 resize handles on a selected box shape', handles.length === 8);
await drag([280, 30], [300, 40]); // bottom-right handle
st = await state();
let e2 = st.doc.shapes.find((s) => s.id === el.id);
check('handle drag resizes (opposite corner fixed)', e2.x === 200 && e2.y === -30 && e2.w === 100 && e2.h === 70, JSON.stringify({ x: e2.x, y: e2.y, w: e2.w, h: e2.h }));
await page.keyboard.press('Control+z');
e2 = (await state()).doc.shapes.find((s) => s.id === el.id);
check('undo restores the size', e2.w === 80 && e2.h === 60);
await page.keyboard.press('Control+y');
e2 = (await state()).doc.shapes.find((s) => s.id === el.id);
check('redo re-applies it', e2.w === 100 && e2.h === 70);

// Line end handle.
await clickAt(315, -55);
st = await state();
check('click selects the arrow', st.selection[0] === ar.id, JSON.stringify(st.selection));
check('2 end handles on a line', (await page.$$('[data-testid=shape-handle]')).length === 2);
await drag([290, -20], [300, -40]);
const ar2 = (await state()).doc.shapes.find((s) => s.id === ar.id);
check('arrow end handle moves only that end', ar2.x === 340 && ar2.y === -90 && ar2.x + ar2.w === 300 && ar2.y + ar2.h === -40, JSON.stringify(ar2));

// Mouse move of the text box.
const tb0 = (await state()).doc.shapes.find((s) => s.id === tb.id);
await drag([390, -110], [400, -120]);
const tb1 = (await state()).doc.shapes.find((s) => s.id === tb.id);
check('drag moves a text box (grid snapped)', tb1.x === tb0.x + 10 && tb1.y === tb0.y - 10);

// R rotates the selected text box 90° about its centre.
await page.keyboard.press('r');
const tb2 = (await state()).doc.shapes.find((s) => s.id === tb.id);
check('R rotates a shape about its centre', tb2.rotation === 270 && tb2.x === tb1.x && tb2.y === tb1.y);
await page.keyboard.press('Control+z');

// Duplicate (Ctrl+D) the ellipse, place it, then delete it.
await page.keyboard.press('Escape');
await clickAt(250, -30);
const selBeforeDup = (await state()).selection;
await page.keyboard.press('Control+d');
const toolAfterDup = (await state()).tool;
await move(260, -120);
await clickAt(260, -120);
st = await state();
check('Ctrl+D duplicates a shape', st.doc.shapes.length === 5 && st.selection[0] !== el.id, `sel=${selBeforeDup} tool=${toolAfterDup} n=${st.doc.shapes.length}`);
const dupId = st.selection[0];
await page.keyboard.press('Delete');
st = await state();
check('Delete removes it', st.doc.shapes.length === 4 && !st.doc.shapes.some((s) => s.id === dupId));

// Copy / paste the arrow.
await clickAt(320, -65);
await page.keyboard.press('Control+c');
await move(100, 140);
await page.keyboard.press('Control+v');
await clickAt(100, 140);
st = await state();
check('copy / paste a shape', st.doc.shapes.length === 5 && st.doc.shapes.filter((s) => s.type === 'line').length === 2);
await page.keyboard.press('Control+z');
st = await state();
check('undo removes the pasted shape', st.doc.shapes.length === 4);
await page.keyboard.press('Escape');

// Right-click menu Edit / Duplicate / Delete entries exist; Escape closes the menu.
await clickAt(70, -30, { button: 'right' });
await page.waitForSelector('[data-testid=shape-menu]');
const menuItems = await page.$$eval('[data-testid=shape-menu] button', (b) => b.map((x) => x.textContent));
check('menu lists Layer Order plus edit/duplicate/delete', menuItems.length === 4 && menuItems[0].startsWith('Layer Order'), menuItems.join(' | '));
await page.hover('[data-testid=menu-layer]');
const layerItems = await page.$$eval('[data-testid=layer-menu] button', (b) => b.map((x) => x.textContent));
check('Layer Order submenu lists the four stacking commands', layerItems.join() === 'Bring to Front,Bring Forward,Send Backward,Send to Back', layerItems.join(' | '));
await page.keyboard.press('Escape');
check('Escape closes the menu', !(await state()).menu);
// Right-click on a component with nothing selected: no shape menu.
await page.keyboard.press('Escape');
await clickAt(0, 0, { button: 'right' });
await page.waitForSelector('[data-testid=shape-menu]');
check('circuit objects get the Layer Order menu, without the shape Edit command', (await page.locator('[data-testid=menu-layer]').count()) === 1 && (await page.locator('[data-testid=menu-edit]').count()) === 0);
await page.keyboard.press('Escape');

// ── 8. Autosave + reload ──
const before = await state();
await page.waitForTimeout(900);
await page.reload();
await page.waitForFunction(() => window.__schematic.getState().doc.shapes?.length > 0);
const after = await state();
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([a], [b]) => a.localeCompare(b))) : x));
const sameShapes = canon(after.doc.shapes) === canon(before.doc.shapes);
const sameTexts = canon(after.doc.texts) === canon(before.doc.texts);
check('autosave restores shapes and styled text after reload', sameShapes && sameTexts && after.doc.shapes.length === 4, `shapes=${sameShapes} texts=${sameTexts}${sameShapes ? '' : ` ${canon(before.doc.shapes)} VS ${canon(after.doc.shapes)}`}`);
check('undo history starts fresh after reload', after.past === 0);

// ── 9. Export SVG + PNG ──
await page.keyboard.press('Home');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/after-reload.png` });
await page.keyboard.press('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("SVG")');
let [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
await dl.saveAs(`${OUT}/export.svg`);
const svg = fs.readFileSync(`${OUT}/export.svg`, 'utf8');
check('SVG export contains highlight, ellipse, arrowhead, text box and text', svg.includes('fill="#fdd835"') && svg.includes('<ellipse') && svg.includes('<polygon') && svg.includes('LED lights when current') && svg.includes('Series circuit'));
check('SVG export has no editor ids', !svg.includes('data-id'));
check('SVG export draws the highlight behind the circuit', svg.indexOf('fill="#fdd835"') < svg.indexOf('<use'));
await page.keyboard.press('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("PNG")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
await dl.saveAs(`${OUT}/export.png`);
const png = fs.readFileSync(`${OUT}/export.png`);
check('PNG export written', png.length > 5000 && png.subarray(1, 4).toString() === 'PNG', `${png.length} bytes`);

// Export bounds cover the text box (highest shape) and the free text (lowest item).
const vb = svg.match(/viewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"/);
const shapesNow = (await state()).doc.shapes;
const top = Math.min(...shapesNow.map((s) => Math.min(s.y, s.y + s.h)));
check('export bounds include the shapes', vb && Number(vb[2]) <= top - 1 && Number(vb[1]) <= -40, vb?.slice(1).join(' '));

check('no page errors', errors.length === 0, errors.join(' | '));
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
