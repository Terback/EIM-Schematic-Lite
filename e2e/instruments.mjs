// EIM Schematic Lite v0.5 instrument checks (Microsoft Edge via playwright-core).
// Optional and self-contained, like acceptance.mjs: install with `npm install` inside e2e/.
//   node instruments.mjs <app url> <output folder>
// Builds an educational diagram with MEGO, VEGO, Zoolark, standard parts, coloured wires,
// annotation shapes and text through the UI, and checks settings, wiring, persistence and export.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-instruments';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
await ctx.addInitScript(() => {
  // Use the <input type=file> / download fallbacks so open and save can run headless.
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
    return { doc: s.doc, selection: s.selection, tool: s.tool.kind, dialog: s.dialog?.type ?? null, past: s.past.length, menu: s.contextMenu, theme: s.settings.theme };
  });
const comp = async (ref) => (await state()).doc.components.find((c) => c.ref === ref);
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([a], [b]) => a.localeCompare(b))) : x));

await page.goto(BASE);
await page.waitForFunction(() => Object.values(window.__schematic.getState().officialLibrary).some((s) => s.library === 'eim'));
await page.waitForTimeout(400);
await page.evaluate(() => window.__schematic.getState().setView({ zoom: 1.2, offsetX: 560, offsetY: 330 }));
const box = await page.locator('[data-testid=canvas]').boundingBox();
const scr = async (x, y) => {
  const v = await page.evaluate(() => window.__schematic.getState().view);
  return { x: box.x + v.offsetX + x * v.zoom, y: box.y + v.offsetY + y * v.zoom };
};
const move = async (x, y) => {
  const p = await scr(x, y);
  await page.mouse.move(p.x, p.y, { steps: 2 });
};
const clickAt = async (x, y, opts = {}) => {
  const p = await scr(x, y);
  await page.mouse.click(p.x, p.y, opts);
};
const drag = async (a, b) => {
  const pa = await scr(a[0], a[1]);
  const pb = await scr(b[0], b[1]);
  await page.mouse.move(pa.x, pa.y);
  await page.mouse.down();
  await page.mouse.move((pa.x + pb.x) / 2, (pa.y + pb.y) / 2, { steps: 4 });
  await page.mouse.move(pb.x, pb.y, { steps: 4 });
  await page.mouse.up();
};
const key = (k) => page.keyboard.press(k);
async function wire(...pts) {
  await move(...pts[0]);
  await key('w');
  for (const p of pts.slice(1)) await clickAt(...p);
  await key('Escape');
  await key('Escape');
}
async function placeFromSidebar(id, x, y) {
  await page.click(`[data-testid="sym-${id}"]`);
  await move(x, y);
  await clickAt(x, y);
  await key('Escape');
}
/** World positions of a component's pins, computed in the page (same as the editor). */
const pins = (ref) =>
  page.evaluate((r) => {
    const s = window.__schematic.getState();
    const c = s.doc.components.find((k) => k.ref === r);
    const sym = s.getSym(c.symbolId);
    const sc = c.scale ?? 1;
    return sym.pins.map((p) => {
      let x = p.x * sc;
      let y = p.y * sc;
      if (c.mirror) x = -x;
      for (let i = 0; i < c.rotation; i += 90) [x, y] = [y, -x];
      return { id: p.id, x: c.x + x, y: c.y + y };
    });
  }, ref);
/** Every pin of `ref` has exactly one wire end on it (and the count matches). */
async function wiredPins(ref) {
  const d = (await state()).doc;
  const ps = await pins(ref);
  const on = (p) => d.wires.filter((w) => [w.a, w.b].some((e) => Math.abs(e.x - p.x) < 0.01 && Math.abs(e.y - p.y) < 0.01)).length;
  return ps.map((p) => `${p.id}:${on(p)}`);
}
const allOne = (list) => list.every((s) => s.endsWith(':1'));
// VEGO with the reading hidden: four idle dashes in the light ink, no digits in the reading ink.
const idleOnly = (html) => html.includes('<g fill="#b5b2b0">') && !html.includes('<g fill="#544f4d"><polygon');
/** Markup of one component on the canvas. */
const compHtml = (id) => page.$eval(`[data-testid=canvas] g[data-id="${id}"]`, (e) => e.outerHTML);
const litSegments = (html) => (/<g fill="#ff3131">(.*?)<\/g><\/g>/.exec(html)?.[1].match(/<(polygon|circle)/g) ?? []).length;

// ── Library organisation ──
check('three top-level libraries in the sidebar', (await page.locator('[data-testid=lib-standard]').count()) === 1 && (await page.locator('[data-testid=lib-eim]').count()) === 1 && (await page.locator('[data-testid=lib-mine]').count()) === 1);
check('EIM Library → Instruments holds MEGO, VEGO, Zoolark', (await page.locator('[data-testid="eimcat-Instruments"] [data-testid^="sym-eim-"]').count()) === 3);
check('EIM Library → Circuit Modules holds MEGO Dual and the three modules', (await page.locator('[data-testid="eimcat-Circuit Modules"] [data-testid^="sym-eim-"]').count()) === 4);
check('no EIM categories inside the Standard Library', (await page.locator('[data-testid^="cat-EIM"]').count()) === 0);
await page.click('[data-testid=lib-standard-toggle]');
check('library groups collapse', (await page.locator('[data-testid="cat-Passive Components"]').count()) === 0);
await page.click('[data-testid=lib-standard-toggle]');
for (const [q, id] of [['power supply', 'eim-mego'], ['oscilloscope', 'eim-zoolark'], ['multimeter', 'eim-vego'], ['resistor', 'resistor_us']]) {
  await page.fill('[data-testid=sidebar-search]', q);
  check(`sidebar search "${q}" finds ${id}`, (await page.locator(`[data-testid=search-results] [data-testid="sym-${id}"]`).count()) === 1);
}
await page.fill('[data-testid=sidebar-search]', '');
await clickAt(-400, 300);
await key('a');
await page.fill('[data-testid=add-search]', 'function generator');
const addRow = await page.locator('[role=dialog] button[data-idx="0"]').textContent();
check('A dialog finds Zoolark and labels it EIM · Instruments', /Zoolark/.test(addRow) && /EIM · Instruments/.test(addRow), addRow);
await key('Escape');

// ── MEGO ──
await page.evaluate(() => window.__schematic.getState().setWireColor('#e53935'));
await placeFromSidebar('eim-mego', 0, 0);
await placeFromSidebar('eim-mego', -300, 0);
let st = await state();
const [m1, m2] = st.doc.components;
check('two MEGO placed from the EIM Library', st.doc.components.length === 2 && m1.symbolId === 'eim-mego' && m2.symbolId === 'eim-mego');
check('default display 5.00 V', litSegments(await compHtml(m1.id)) === 5 + 6 + 6 + 1);

// E on the hovered MEGO: 3.30 V with live preview; Cancel first.
await move(-5, -40);
await key('e');
await page.waitForSelector('[data-testid=inst-voltage]');
await page.fill('[data-testid=inst-voltage]', '9');
check('live preview while typing the voltage', (await comp(m1.ref)).config?.outputVoltage === 9 && litSegments(await compHtml(m1.id)) === 6 + 6 + 6 + 1);
await page.click('[role=dialog] button:text-is("Cancel")');
check('Cancel restores the previous voltage', (await comp(m1.ref)).config === undefined && litSegments(await compHtml(m1.id)) === 18);
await move(-5, -40);
await key('e');
await page.waitForSelector('[data-testid=inst-voltage]');
await page.fill('[data-testid=inst-voltage]', '-2');
check('negative voltage rejected (OK disabled)', (await page.isDisabled('[data-testid=props-ok]')) && (await page.locator('[data-testid=inst-errors]').count()) === 1);
await page.fill('[data-testid=inst-voltage]', '3.3');
check('dialog shows 3.30', (await page.textContent('[data-testid=inst-voltage-display]')) === '3.30');
await page.click('[data-testid=props-ok]');
// Double-click the second MEGO and use the 12.0 V preset.
const pm2 = await scr(-305, -40);
await page.mouse.dblclick(pm2.x, pm2.y);
await page.waitForSelector('[data-testid=inst-voltage]');
await page.click('[data-testid="inst-preset-12"]');
check('preset 12 shows 12.0', (await page.textContent('[data-testid=inst-voltage-display]')) === '12.0');
await page.click('[data-testid=props-ok]');
st = await state();
check('independent MEGO settings: 3.3 V and 12 V', st.doc.components[0].config?.outputVoltage === 3.3 && st.doc.components[1].config?.outputVoltage === 12);
check('displays: 3.30 (5+5+6 segments + point) and 12.0 (2+5+6 + point)', litSegments(await compHtml(m1.id)) === 17 && litSegments(await compHtml(m2.id)) === 14);
check('official MEGO definition unchanged', (await page.evaluate(() => JSON.stringify(window.__schematic.getState().officialLibrary['eim-mego'].instrument))) === JSON.stringify(st.doc.symbols['eim-mego'].instrument));

// Wires on all four terminals of the second MEGO, then rotate and resize it with its wires.
{ let i = 0; for (const p of await pins(m2.ref)) await wire([p.x, p.y], [p.x, p.y + 40 + 20 * i++]); } // staggered stubs down from the bottom edge
check('second MEGO: a wire on each of the four terminals', allOne(await wiredPins(m2.ref)), (await wiredPins(m2.ref)).join(' '));
await move(-300 + 10, -10);
const tipM = await (async () => {
  await move(-300 + 90, 100); // terminal-1
  await page.waitForTimeout(100);
  return page.locator('[data-testid=pin-tip]').textContent().catch(() => null);
})();
check('terminal name shown when hovering a terminal', tipM === 'Terminal 1 (+, red)', String(tipM));
await drag([-450, -140], [-155, 225]); // box-select the MEGO (with its label) and its wires
const selCount = (await state()).selection.length;
await key('r');
check('rotate MEGO with its wires: wires stay on the terminals', selCount === 5 && allOne(await wiredPins(m2.ref)) && (await comp(m2.ref)).rotation === 90, `sel=${selCount} ${(await wiredPins(m2.ref)).join(' ')}`);
check('rotated display keeps its value', litSegments(await compHtml(m2.id)) === 14);
await key('Escape');
const m2c = await comp(m2.ref);
await move(m2c.x, m2c.y + 30);
await key('e');
await page.waitForSelector('[data-testid=props-size]');
await page.fill('[data-testid=props-size]', '150');
await page.click('[data-testid=props-ok]');
check('resize MEGO to 150 %: wires follow the terminals', (await comp(m2.ref)).scale === 1.5 && allOne(await wiredPins(m2.ref)), (await wiredPins(m2.ref)).join(' '));
check('resized display keeps 12.0', litSegments(await compHtml(m2.id)) === 14 && (await comp(m2.ref)).config.outputVoltage === 12);
// Back to upright for the illustration (undo rotation and resize).
await key('Control+z');
await key('Control+z');
check('undo restores orientation and size', (await comp(m2.ref)).rotation === 0 && (await comp(m2.ref)).scale === undefined && allOne(await wiredPins(m2.ref)));

// ── Zoolark ──
await page.evaluate(() => window.__schematic.getState().setWireColor('#1e88e5'));
await placeFromSidebar('eim-zoolark', 0, 300);
await placeFromSidebar('eim-zoolark', 260, 300);
const z1 = await comp('U3');
const z2 = await comp('U4');
check('two Zoolark placed', z1?.symbolId === 'eim-zoolark' && z2?.symbolId === 'eim-zoolark');
for (const z of [z1, z2]) for (const p of await pins(z.ref)) await wire([p.x, p.y], [p.x + (p.x - z.x > 75 ? 40 : -40), p.y]);
check('wires on all twelve Zoolark terminals (both)', allOne(await wiredPins('U3')) && allOne(await wiredPins('U4')) && (await wiredPins('U3')).length === 12, (await wiredPins('U3')).join(' '));
await move(70, 300);
await page.waitForTimeout(100);
check('Zoolark terminal name on hover (WAV)', (await page.locator('[data-testid=pin-tip]').textContent().catch(() => '')) === 'WAV');
await move(80, 300);
await page.waitForTimeout(100);
check('Zoolark terminal name on hover (GND beside WAV)', (await page.locator('[data-testid=pin-tip]').textContent().catch(() => '')) === 'GND (WAV row)');

// Right-click → Edit on the first Zoolark: Function Generator values.
await key('Escape');
await clickAt(-20, 300, { button: 'right' });
await page.waitForSelector('[data-testid=shape-menu]');
check('right-click menu on an instrument: Layer Order, Edit, Duplicate, Delete', (await page.locator('[data-testid=menu-edit]').count()) === 1 && (await page.locator('[data-testid=menu-layer]').count()) === 1 && (await page.locator('[data-testid=menu-duplicate]').count()) === 1 && (await page.locator('[data-testid=menu-delete]').count()) === 1);
await page.click('[data-testid=menu-edit]');
await page.waitForSelector('[data-testid=inst-amplitude]');
await page.fill('[data-testid=inst-amplitude]', '2.5');
await page.fill('[data-testid=inst-frequency]', '440');
await page.selectOption('[data-testid=inst-frequency-unit]', 'Hz');
await page.fill('[data-testid=inst-offset]', '-0.5');
await page.click('[data-testid=props-ok]');
let h = await compHtml(z1.id);
check('Function Generator shows 2.5 / 440 Hz / -0.5', ['>2.5<', '>440<', '>Hz<', '>-0.5<'].every((s) => h.includes(s)));
// Hide values.
await move(-20, 300);
await key('e');
await page.waitForSelector('[data-testid=inst-show-values]');
await page.uncheck('[data-testid=inst-show-values]');
await page.click('[data-testid=props-ok]');
h = await compHtml(z1.id);
check('values hidden on the display, stored settings kept', !h.includes('>2.5<') && !h.includes('>440<') && h.includes('>Hz<') && (await comp('U3')).config.amplitude === '2.5');
await move(-20, 300);
await key('e');
await page.waitForSelector('[data-testid=inst-show-values]');
await page.check('[data-testid=inst-show-values]');
await page.click('[data-testid=props-ok]');
// Second Zoolark → Oscilloscope; wires stay.
const z2pins = await pins('U4');
await key('Escape'); // clear the selection left by the right-click (shortcuts act on it first)
await move(240, 300);
await key('e');
await page.waitForSelector('[data-testid=inst-mode-oscilloscope]');
await page.click('[data-testid=inst-mode-oscilloscope]');
check('FG controls hidden in Oscilloscope mode', (await page.locator('[data-testid=inst-amplitude]').count()) === 0 && (await page.locator('[data-testid=inst-osc-note]').count()) === 1);
await page.click('[data-testid=props-ok]');
h = await compHtml(z2.id);
check('Oscilloscope screen shown, no FG values', h.includes('__oscilloscope') && !h.includes('>kHz<'));
check('mode switch keeps the anchors and all twelve wires', JSON.stringify(await pins('U4')) === JSON.stringify(z2pins) && allOne(await wiredPins('U4')));
// First Zoolark: switch to Oscilloscope and back; FG values return.
for (const mode of ['oscilloscope', 'function-generator']) {
  await move(-20, 300);
  await key('e');
  await page.waitForSelector(`[data-testid=inst-mode-${mode}]`);
  await page.click(`[data-testid=inst-mode-${mode}]`);
  await page.click('[data-testid=props-ok]');
}
h = await compHtml(z1.id);
check('switching back restores the Function Generator values', ['>2.5<', '>440<', '>Hz<', '>-0.5<'].every((s) => h.includes(s)) && allOne(await wiredPins('U3')));
check('independent Zoolark modes', (await comp('U3')).config.instrumentMode === 'function-generator' && (await comp('U4')).config.instrumentMode === 'oscilloscope');

// ── VEGO + standard parts: a series circuit measured by VEGO ──
await page.evaluate(() => window.__schematic.getState().setWireColor('#e53935'));
await placeFromSidebar('resistor_us', 200, -60);
await placeFromSidebar('led', 320, -60);
await placeFromSidebar('eim-vego', 410, 60);
const v1 = await comp('U5');
check('VEGO placed from the EIM Library', v1?.symbolId === 'eim-vego');
let vh = await compHtml(v1.id);
check('VEGO default: mode V shown, no reading', vh.includes('>V<') && idleOnly(vh));
await wire([90, 100], [90, 150], [150, 150], [150, -60], [170, -60]); // MEGO terminal 1 (+, red) → R1
await wire([230, -60], [290, -60]); // R1 → D1
await wire([350, -60], [380, -60], [380, 110]); // D1 → VEGO left terminal
await page.evaluate(() => window.__schematic.getState().setWireColor('#212121'));
await wire([410, 120], [410, 190], [-100, 190], [-100, 100]); // VEGO centre → MEGO terminal 4 (GND, black)
await page.evaluate(() => window.__schematic.getState().setWireColor('#43a047'));
await wire([440, 110], [480, 110]); // right terminal
check('wires on all three VEGO terminals', allOne(await wiredPins('U5')), (await wiredPins('U5')).join(' '));
check('MEGO terminal 1 (+) and terminal 4 (GND) connected to the circuit', (await wiredPins(m1.ref)).filter((s, i) => (i === 0 || i === 3) && s.endsWith(':1')).length === 2, (await wiredPins(m1.ref)).join(' '));
check('no junction dots between separate terminals', (await page.$$eval('[data-testid=canvas] circle[r="3"]', (e) => e.length)) === 0);
for (const mode of ['A', 'mA', 'Ω', 'V']) {
  await move(410, 20);
  await key('e');
  await page.waitForSelector(`[data-testid="inst-measure-${mode}"]`);
  await page.click(`[data-testid="inst-measure-${mode}"]`);
  const live = await compHtml(v1.id);
  await page.click('[data-testid=props-ok]');
  check(`VEGO mode ${mode} shown immediately`, live.includes(`>${mode}<`) && (await comp('U5')).config.measurementMode === mode);
}
check('mode changes keep the VEGO wires', allOne(await wiredPins('U5')));
await move(410, 20);
await key('e');
await page.waitForSelector('[data-testid=inst-show-reading]');
await page.click('[data-testid="inst-measure-mA"]');
await page.check('[data-testid=inst-show-reading]');
await page.fill('[data-testid=inst-reading]', '35.2');
await page.click('[data-testid=props-ok]');
vh = await compHtml(v1.id);
check('optional reading 35.2 mA shown with the mode', vh.includes('<g fill="#544f4d"><polygon') && !vh.includes('<g fill="#b5b2b0">') && vh.includes('>mA<') && (await comp('U5')).config.displayReading === '35.2');
await move(410, 20);
await key('e');
await page.waitForSelector('[data-testid=inst-show-reading]');
await page.uncheck('[data-testid=inst-show-reading]');
await page.click('[data-testid=props-ok]');
vh = await compHtml(v1.id);
check('reading off: mode only, value kept for later', idleOnly(vh) && vh.includes('>mA<') && (await comp('U5')).config.displayReading === '35.2');
await move(410, 20);
await key('e');
await page.waitForSelector('[data-testid=inst-show-reading]');
await page.check('[data-testid=inst-show-reading]');
await page.click('[data-testid=props-ok]');

// ── Undo / redo of an instrument setting ──
const beforeUndo = (await comp('U5')).config;
await key('Escape');
await key('Control+z'); // undo "reading on"
check('undo reverts the last instrument setting', (await comp('U5')).config.showReading === false);
await key('Control+y');
check('redo re-applies it', canon((await comp('U5')).config) === canon(beforeUndo));

// ── VEGO GND terminal and instrument opacity ──
await key('Escape');
await move(410, 120);
await page.waitForTimeout(100);
check('VEGO centre terminal is named GND', (await page.locator('[data-testid=pin-tip]').textContent().catch(() => null)) === 'GND');
const m2p = await comp(m2.ref);
const openProps = async () => {
  await key('Escape');
  await move(m2p.x, m2p.y);
  await key('e');
  await page.waitForSelector('[data-testid=props-opacity]');
};
await openProps();
check('opacity defaults to 100 %', (await page.inputValue('[data-testid=props-opacity]')) === '100' && (await page.inputValue('[data-testid=props-opacity-slider]')) === '100');
await page.locator('[data-testid=props-opacity-slider]').fill('30');
let oh = await compHtml(m2.id);
check('slider fades the product immediately; field follows', oh.includes('<g opacity="0.3">') && (await page.inputValue('[data-testid=props-opacity]')) === '30');
check('terminals and labels drawn outside the faded group', /<g opacity="0.3">.*<\/g><use href="#sym-eim-mego--terminals"/.test(oh) && /--terminals"[^>]*(\/>|><\/use>)<text/.test(oh));
await page.getByRole('button', { name: 'Cancel' }).click();
oh = await compHtml(m2.id);
check('Cancel restores the previous opacity', !oh.includes('opacity=') && (await comp(m2.ref)).config.opacity === undefined);
const undoDepth = await page.evaluate(() => window.__schematic.getState().past.length);
await openProps();
await page.fill('[data-testid=props-opacity]', '0');
check('typed 0 % previews live', (await compHtml(m2.id)).includes('<g opacity="0">') && (await page.inputValue('[data-testid=props-opacity-slider]')) === '0');
await page.fill('[data-testid=props-opacity]', '');
check('empty opacity blocks OK', await page.isDisabled('[data-testid=props-ok]'));
await page.fill('[data-testid=props-opacity]', '0');
await page.click('[data-testid=props-ok]');
check('OK stores 0 % as one undo step', (await comp(m2.ref)).config.opacity === 0 && (await page.evaluate(() => window.__schematic.getState().past.length)) === undoDepth + 1);
check('other instances keep 100 %', (await comp(m1.ref)).config.opacity === undefined && !(await compHtml(m1.id)).includes('opacity='));
await key('Escape');
await clickAt(m2p.x - 20, m2p.y + 20);
check('0 % instrument is still selectable by clicking its body', (await state()).selection.includes(m2.id));
check('0 % instrument keeps its wires on the terminals', allOne(await wiredPins(m2.ref)));
await key('Escape');
await move(m2p.x + 90, m2p.y + 100); // terminal-1
await page.waitForTimeout(100);
check('0 % instrument terminals still respond (name tip)', (await page.locator('[data-testid=pin-tip]').textContent().catch(() => null)) === 'Terminal 1 (+, red)');
await key('Control+z');
check('undo restores full opacity', (await comp(m2.ref)).config.opacity === undefined);
await key('Control+y');
check('redo returns to 0 %', (await comp(m2.ref)).config.opacity === 0);
await openProps();
await page.fill('[data-testid=props-opacity]', '35');
await page.click('[data-testid=props-ok]');
check('0 % instrument is still editable: now 35 %, voltage kept', (await comp(m2.ref)).config.opacity === 35 && (await comp(m2.ref)).config.outputVoltage === 12);

// ── Annotations and text ──
await key('Escape');
const pickShape = async (preset) => {
  await page.click('[data-testid=shapes-menu]');
  await page.click(`[data-testid=shape-${preset}]`);
};
await pickShape('rect');
await drag([352, -80], [478, 168]);
await key('e');
await page.waitForSelector('[data-testid=shape-ok]');
await page.click('[data-testid=shape-dash-dashed]');
await page.click('[data-testid=shape-stroke] [data-color="#fb8c00"]');
await page.click('[data-testid=shape-fill] [data-color="#fdd835"]');
await page.locator('[data-testid=shape-opacity]').fill('25');
await page.click('[data-testid=shape-ok]');
await key('Escape');
await clickAt(470, 0, { button: 'right' });
await page.waitForSelector('[data-testid=menu-layer]');
await page.hover('[data-testid=menu-layer]'); // Layer Order submenu (v0.9.2)
await page.click('[data-testid=stack-back]');
await pickShape('arrow');
await drag([-150, -150], [-40, 20]);
await key('Escape');
await pickShape('textbox');
await drag([-200, -230], [10, -170]);
await page.waitForSelector('[data-testid=shape-text]');
await page.fill('[data-testid=shape-text]', 'MEGO supplies 3.30 V\nVEGO measures the current');
await page.click('[data-testid=shape-text-style-bold]');
await page.click('[data-testid=shape-text-style-align-center]');
await page.click('[data-testid=shape-fill] [data-color="#ffffff"]');
await page.locator('[data-testid=shape-opacity]').fill('100');
await page.click('[data-testid=shape-ok]');
await key('Escape');
await move(-60, 430);
await key('t');
await page.waitForSelector('[data-testid=text-input]');
await page.fill('[data-testid=text-input]', 'Zoolark: function generator (left) and oscilloscope (right)');
await page.click('[data-testid=text-style-italic]');
await page.click('[data-testid=text-ok]');
st = await state();
check('annotations added (highlight behind, arrow, text box, text)', st.doc.shapes.length === 3 && st.doc.shapes[0].layer === 'back' && st.doc.texts.length === 1);
await key('Escape');
await clickAt(410, 20);
check('VEGO inside the back highlight still clickable', (await state()).selection[0] === v1.id);
await key('Escape');

await page.mouse.move(box.x + 5, box.y + 5);
await key('Home');
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/diagram.png` });

// ── Theme switching: instruments keep their colours ──
const instMarkup = () => page.evaluate(() => [...document.querySelectorAll('[data-testid=canvas] g[data-id]')].filter((g) => g.innerHTML.includes('sym-eim')).map((g) => [...g.querySelectorAll(':scope > g')].map((x) => x.outerHTML).join('')).join('').replace(/ color="[^"]*"/g, '')); // the body <use> carries the theme colour; instrument artwork uses fixed fills
const mono = await instMarkup();
await page.click('[data-testid=more-menu]');
for (const name of ['KiCad Inspired', 'Modern']) {
  await page.click(`button:has-text("${name}")`);
  await page.waitForTimeout(150);
  check(`theme ${name}: instrument artwork and displays unchanged`, (await instMarkup()) === mono);
}
await page.screenshot({ path: `${OUT}/diagram-modern.png` });
check('instrument overlay compared (non-empty)', mono.length > 1000, String(mono.length));
await page.click('button:has-text("Monochrome")');
await page.click('[data-testid=more-menu]');
await page.mouse.move(box.x + 5, box.y + 5);

// ── Autosave / session recovery ──
const before = await state();
await page.waitForTimeout(900);
await page.reload();
await page.waitForFunction(() => window.__schematic.getState().doc.components.length > 0);
let after = await state();
check('autosave restores instruments and their settings', canon(after.doc.components) === canon(before.doc.components) && canon(after.doc.wires) === canon(before.doc.wires));

// ── Save, reopen ──
const [saveDl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
const savedPath = path.join(OUT, 'instruments.schematic.json');
await saveDl.saveAs(savedPath);
const saved = JSON.parse(fs.readFileSync(savedPath, 'utf8'));
check('saved file: per-instance settings and embedded instrument definitions', saved.components.filter((c) => c.config).length === 5 && !!saved.symbols['eim-zoolark']?.instrument && !JSON.stringify(saved.symbols).includes('"library"') && !JSON.stringify(saved.symbols).includes('"official"'));
await page.evaluate(() => window.__schematic.getState().loadDocument({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
await fc.setFiles(savedPath);
await page.waitForFunction(() => window.__schematic.getState().doc.components.length > 0);
after = await state();
check('reopened project equals the saved one', canon(after.doc.components) === canon(before.doc.components) && canon(after.doc.shapes) === canon(before.doc.shapes) && canon(after.doc.wires.map((w) => [w.a, w.b, w.color])) === canon(before.doc.wires.map((w) => [w.a, w.b, w.color])));
check('reopened displays: 3.30, 12.0, 35.2 mA, Oscilloscope', litSegments(await compHtml(m1.id)) === 17 && litSegments(await compHtml(m2.id)) === 14 && (await compHtml(v1.id)).includes('>mA<') && (await compHtml(z2.id)).includes('__oscilloscope'));

// Duplicate keeps the settings (Ctrl+D on the 12 V MEGO).
await key('Escape');
await clickAt(-305, -40);
await key('Control+d');
await move(-330, 330);
await clickAt(-330, 330);
st = await state();
const dup = st.doc.components.at(-1);
check('duplicate carries the instance settings', dup.symbolId === 'eim-mego' && dup.config?.outputVoltage === 12 && dup.id !== m2.id);
await key('Control+z');
check('undo removes the duplicate', (await state()).doc.components.length === before.doc.components.length);

// ── Export ──
await key('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("SVG")');
let [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
await dl.saveAs(`${OUT}/instruments.svg`);
const svg = fs.readFileSync(`${OUT}/instruments.svg`, 'utf8');
check('SVG export: MEGO digits, terminals, VEGO mode, Zoolark screens and dots', svg.includes('fill="#ff3131"') && svg.includes('fill="#dc2626"') && svg.includes('>mA<') && svg.includes('__oscilloscope') && svg.includes('__function-generator') && ['#8b5a2b', '#f2c94c', '#27c7d9', '#16a34a', '#111111'].every((c) => svg.includes(`fill="${c}"`)) && svg.includes('>440<'));
check('SVG export: per-instance opacity on the MEGO illustration; VEGO terminals red / black / red', svg.includes('<g opacity="0.35"><use href="#sym-eim-mego"') && svg.includes('sym-eim-mego--terminals') && svg.includes('fill="#dc2626"') && svg.includes('fill="#111111"'));
check('SVG export: no editor ids, scripts or remote assets', !/data-id|<script|pin-tip/.test(svg) && !/href="(?!#|data:image)/.test(svg));
// (An instance <use> names the symbol itself; artwork may contain <use> elements of its own.)
check('SVG export: highlight drawn before the instruments', svg.indexOf('fill="#fdd835"') < svg.search(/<use href="#sym-eim-(mego|vego|zoolark)"/));
await key('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("PNG")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
await dl.saveAs(`${OUT}/instruments.png`);
const png = fs.readFileSync(`${OUT}/instruments.png`);
check('PNG export written', png.length > 20000 && png.subarray(1, 4).toString() === 'PNG', `${png.length} bytes`);

check('no page errors', errors.length === 0, errors.join(' | '));
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
