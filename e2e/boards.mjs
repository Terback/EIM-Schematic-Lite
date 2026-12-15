// EIM Schematic Lite v0.7 checks: development boards (STEPico, STEPFPGA; Board View and Block
// Diagram) and MEGO Dual (Microsoft Edge via playwright-core). Optional and self-contained,
// like the other scripts here: install with `npm install` inside e2e/.
//   node boards.mjs <app url> <output folder>
// Builds an acceptance diagram through the UI (all four board symbols, MEGO Dual with custom
// voltages, coloured wires and one equation) and checks settings, wiring, persistence and export.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-boards';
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
const state = () =>
  page.evaluate(() => {
    const s = window.__schematic.getState();
    return { doc: s.doc, selection: s.selection, tool: s.tool.kind, dialog: s.dialog?.type ?? null, past: s.past.length };
  });
const comp = async (ref) => (await state()).doc.components.find((c) => c.ref === ref);
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([a], [b]) => a.localeCompare(b))) : x));

await page.goto(BASE);
await page.waitForFunction(() => Object.values(window.__schematic.getState().officialLibrary).some((s) => s.library === 'eim'));
await page.waitForTimeout(400);
await page.evaluate(() => window.__schematic.getState().setView({ zoom: 1, offsetX: 380, offsetY: 300 }));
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
/** World positions of a component's pins (same maths as the editor). */
const pins = (ref) =>
  page.evaluate((r) => {
    const s = window.__schematic.getState();
    const c = s.doc.components.find((k) => k.ref === r);
    const sym = s.getSym(c.symbolId);
    const sc = c.scale ?? 1;
    return Object.fromEntries(
      sym.pins.map((p) => {
        let x = p.x * sc;
        let y = p.y * sc;
        if (c.mirror) x = -x;
        for (let i = 0; i < c.rotation; i += 90) [x, y] = [y, -x];
        return [p.id, { x: c.x + x, y: c.y + y }];
      }),
    );
  }, ref);
const wireEndsAt = async (p) => (await state()).doc.wires.filter((w) => [w.a, w.b].some((e) => Math.abs(e.x - p.x) < 0.01 && Math.abs(e.y - p.y) < 0.01)).length;
const compHtml = (id) => page.$eval(`[data-testid=canvas] g[data-id="${id}"]`, (e) => e.outerHTML);
const textCount = (html) => (html.match(/<text/g) ?? []).length;
const tipText = async () => ((await page.locator('[data-testid=pin-tip]').count()) ? await page.locator('[data-testid=pin-tip]').textContent() : '');

// ── Library ──
check('EIM Library → Development Boards holds the four board symbols', (await page.locator('[data-testid="eimcat-Development Boards"] [data-testid^="sym-eim-"]').count()) === 4);
check('EIM Library → Circuit Modules includes MEGO Dual', (await page.locator('[data-testid="eimcat-Circuit Modules"] [data-testid="sym-eim-mego-dual"]').count()) === 1);
for (const [q, ids] of [
  ['STEPico', ['eim-stepico-board', 'eim-stepico-block']],
  ['STEPFPGA', ['eim-stepfpga-board', 'eim-stepfpga-block']],
  ['Bipolar Power Supply', ['eim-mego-dual']],
  ['Positive Negative Supply', ['eim-mego-dual']],
  ['block diagram', ['eim-stepico-block', 'eim-stepfpga-block']],
]) {
  await page.fill('[data-testid=sidebar-search]', q);
  let ok = true;
  for (const id of ids) ok &&= (await page.locator(`[data-testid=search-results] [data-testid="sym-${id}"]`).count()) === 1;
  check(`search "${q}" finds ${ids.join(', ')}`, ok);
}
await page.fill('[data-testid=sidebar-search]', '');

// ── Place all five ──
await placeFromSidebar('eim-stepico-board', 0, 0);
await placeFromSidebar('eim-stepico-block', 260, 0);
await placeFromSidebar('eim-stepfpga-board', 560, 0);
await placeFromSidebar('eim-stepfpga-block', 820, 0);
await placeFromSidebar('eim-mego-dual', 300, 420);
let st = await state();
const [pico, picoBlock, fpga, fpgaBlock, dual] = st.doc.components;
check('five symbols placed', st.doc.components.map((c) => c.symbolId).join() === 'eim-stepico-board,eim-stepico-block,eim-stepfpga-board,eim-stepfpga-block,eim-mego-dual');
check('boards: product label shown by default; value hidden; reference shown', st.doc.components.slice(0, 4).every((c) => c.showProduct === true && c.showValue === false && c.showRef === true));
check('Board View: no pin labels by default (ref + product only)', textCount(await compHtml(pico.id)) === 2 && textCount(await compHtml(fpga.id)) === 2);
check('Block Diagram: pin names and numbers by default', textCount(await compHtml(picoBlock.id)) === 2 + 81 && textCount(await compHtml(fpgaBlock.id)) === 2 + 80);
check('MEGO Dual default display + 4.5 / − 4.5', (await compHtml(dual.id)).includes('>+ 4.5</text>') && (await compHtml(dual.id)).includes('>− 4.5</text>'));
const html0 = await compHtml(pico.id);
check('STEPico Board View: 40 coloured indicators, no gold pads', html0.includes('--terminals') && !/#AA9266|#B19A70|#A38A5C/.test(await page.content()));

// ── Tooltips ──
let P = await pins(pico.ref);
await move(P['pin-35'].x, P['pin-35'].y);
check('hover tip: STEPico pin 35 is ADC_VREF', (await tipText()) === 'Pin 35 · ADC_VREF', await tipText());
const F = await pins(fpga.ref);
await move(F['pin-2'].x, F['pin-2'].y);
check('hover tip: STEPFPGA pin 2 shows its GPIO capability', (await tipText()) === 'Pin 2 · I2C SCL (also GPIO-capable)', await tipText());
const D = await pins(dual.ref);
const tips = [];
for (const id of ['vcc-positive', 'gnd-left', 'gnd-right', 'vcc-negative']) {
  await move(D[id].x, D[id].y);
  tips.push(await tipText());
}
check('MEGO Dual terminal tips in order', tips.join('|') === 'VCC+|GND (Left)|GND (Right)|VCC-', tips.join('|'));

// ── Board properties: live preview, Cancel, OK = one undo step ──
await move(0, 30);
await key('e');
await page.waitForSelector('[data-testid=props-pin-names]');
check('Board View properties: names and numbers off; opacity 100', !(await page.isChecked('[data-testid=props-pin-names]')) && !(await page.isChecked('[data-testid=props-pin-numbers]')) && (await page.inputValue('[data-testid=props-opacity]')) === '100');
check('no "Edit pins…" for official boards', (await page.locator('[data-testid=props-edit-pins]').count()) === 0);
await page.check('[data-testid=props-pin-names]');
check('live preview: pin names appear', (await compHtml(pico.id)).includes('>GP0</text>') && !(await compHtml(pico.id)).includes('>40</text>'));
await page.click('[role=dialog] button:text-is("Cancel")');
check('Cancel restores (no pin labels)', textCount(await compHtml(pico.id)) === 2 && (await comp(pico.ref)).config === undefined);
let past = (await state()).past;
await move(0, 30);
await key('e');
await page.waitForSelector('[data-testid=props-pin-names]');
await page.check('[data-testid=props-pin-names]');
await page.check('[data-testid=props-pin-numbers]');
await page.fill('[data-testid=props-opacity]', '40');
await page.fill('[data-testid=props-size]', '150');
await page.click('[data-testid=props-ok]');
let c1 = await comp(pico.ref);
check('OK stores names + numbers + opacity, size 150 %', canon(c1.config) === canon({ showPinNames: true, showPinNumbers: true, opacity: 40 }) && c1.scale === 1.5);
check('OK is one undo step', (await state()).past === past + 1);
let h = await compHtml(pico.id);
check('labels and indicators stay opaque, artwork faded', /<g opacity="0.4"><use href="#sym-eim-stepico-board"/.test(h) && h.indexOf('>GP0</text>') > h.indexOf('--terminals'));
// Numbers only on the FPGA board, names only on the block diagram.
await move(560, 40);
await key('e');
await page.waitForSelector('[data-testid=props-pin-numbers]');
await page.check('[data-testid=props-pin-numbers]');
await page.click('[data-testid=props-ok]');
h = await compHtml(fpga.id);
check('independent toggles: numbers without names', h.includes('>25</text>') && !h.includes('>SPI CS</text>'));
await move(820, 100);
await key('e');
await page.waitForSelector('[data-testid=props-pin-numbers]');
check('Block Diagram properties: names and numbers on', (await page.isChecked('[data-testid=props-pin-names]')) && (await page.isChecked('[data-testid=props-pin-numbers]')));
await page.uncheck('[data-testid=props-pin-numbers]');
await page.fill('[data-testid=props-opacity]', '30');
await page.click('[data-testid=props-ok]');
h = await compHtml(fpgaBlock.id);
check('Block Diagram: names without numbers; body faded, pin lines opaque', h.includes('>SPI CS</text>') && !h.includes('>25</text>') && /<g opacity="0.3"><use href="#sym-eim-stepfpga-block"[^]*<\/g><use href="#sym-eim-stepfpga-block--terminals"/.test(h));

// ── MEGO Dual properties ──
await move(300, 400);
await key('e');
await page.waitForSelector('[data-testid=inst-positive]');
await page.fill('[data-testid=inst-positive]', '9');
check('MEGO Dual live preview', (await compHtml(dual.id)).includes('>+ 9.0</text>'));
await page.click('[role=dialog] button:text-is("Cancel")');
check('Cancel restores + 4.5', (await compHtml(dual.id)).includes('>+ 4.5</text>') && (await comp(dual.ref)).config === undefined);
past = (await state()).past;
await move(300, 400);
await key('e');
await page.waitForSelector('[data-testid=inst-negative]');
await page.fill('[data-testid=inst-negative]', '5');
check('a positive value on the negative side is rejected', (await page.isDisabled('[data-testid=props-ok]')) && /Negative voltage/.test(await page.textContent('[data-testid=inst-errors]')));
await page.fill('[data-testid=inst-positive]', '12');
await page.fill('[data-testid=inst-negative]', '-5');
check('dialog shows + 12.0 / − 5.0', (await page.textContent('[data-testid=inst-positive-display]')) === '+ 12.0' && (await page.textContent('[data-testid=inst-negative-display]')) === '− 5.0');
await page.click('[data-testid=props-ok]');
const cd = await comp(dual.ref);
check('MEGO Dual stores both voltages; one undo step', canon(cd.config) === canon({ positiveVoltage: 12, negativeVoltage: -5 }) && (await state()).past === past + 1);
h = await compHtml(dual.id);
check('display: + 12.0 red, − 5.0 blue', /fill="#ff5c5c"[^>]*>\+ 12\.0</.test(h) && /fill="#5aa9ff"[^>]*>− 5\.0</.test(h));

// ── Coloured wires to the anchors ──
P = await pins(pico.ref);
const D2 = await pins(dual.ref);
await page.evaluate(() => window.__schematic.getState().setWireColor('#e53935'));
await wire([P['pin-40'].x, P['pin-40'].y], [130, P['pin-40'].y], [130, D2['vcc-positive'].y], [D2['vcc-positive'].x, D2['vcc-positive'].y]);
await page.evaluate(() => window.__schematic.getState().setWireColor('#222222'));
await wire([P['pin-38'].x, P['pin-38'].y], [110, P['pin-38'].y], [110, 520], [D2['gnd-left'].x, 520], [D2['gnd-left'].x, D2['gnd-left'].y]);
await page.evaluate(() => window.__schematic.getState().setWireColor('#1e88e5'));
await wire([P['pin-1'].x, P['pin-1'].y], [P['pin-1'].x - 60, P['pin-1'].y]);
const F2 = await pins(fpga.ref);
await page.evaluate(() => window.__schematic.getState().setWireColor('#8e24aa'));
await wire([F2['pin-25'].x, F2['pin-25'].y], [F2['pin-25'].x + 50, F2['pin-25'].y]);
st = await state();
const ends = [await wireEndsAt(P['pin-40']), await wireEndsAt(D2['vcc-positive']), await wireEndsAt(P['pin-38']), await wireEndsAt(D2['gnd-left']), await wireEndsAt(P['pin-1']), await wireEndsAt(F2['pin-25'])];
check('wires attach to board pins and MEGO Dual terminals', ends.every((n) => n === 1), ends.join());
check('wire colours kept', ['#e53935', '#222222', '#1e88e5', '#8e24aa'].every((c) => st.doc.wires.some((w) => w.color === c)));
check('neighbouring pins are not joined (no junction dots near the boards)', (await page.locator('[data-testid=canvas] circle[r="3"]').count()) === 0);

// Resize the wired board: wires follow.
await move(0, 30);
await key('e');
await page.waitForSelector('[data-testid=props-size]');
await page.fill('[data-testid=props-size]', '100');
await page.click('[data-testid=props-ok]');
P = await pins(pico.ref);
check('resize: wires follow the moved pins', (await wireEndsAt(P['pin-40'])) === 1 && (await wireEndsAt(P['pin-38'])) === 1 && (await wireEndsAt(P['pin-1'])) === 1);
// Rotate the unwired block diagram with the keyboard (hover target).
await move(260, 60);
await key('r');
st = await state();
const pb = st.doc.components.find((c) => c.id === picoBlock.id);
check('R rotates the Block Diagram; labels still drawn', pb.rotation === 90 && textCount(await compHtml(picoBlock.id)) === 83);
await key('Control+z'); // keep the acceptance diagram uncluttered
check('undo restores the rotation', (await comp(picoBlock.ref)).rotation === 0);

// ── Equation ──
await page.click('[data-testid=shapes-menu]');
await page.click('[data-testid=shape-equation]');
await page.waitForSelector('[data-testid=eq-latex]');
await page.waitForFunction(() => !document.querySelector('[data-testid=eq-preview]').textContent.includes('Loading'));
await page.fill('[data-testid=eq-latex]', 'V_{+}-V_{-}=12\\,\\mathrm{V}-(-5\\,\\mathrm{V})');
await page.waitForFunction(() => !document.querySelector('[data-testid=eq-ok]').disabled);
await page.click('[data-testid=eq-ok]');
await move(560, 380);
await clickAt(560, 380);
check('one equation placed', ((await state()).doc.shapes ?? []).filter((s) => s.type === 'equation').length === 1);

// ── Copy / paste and duplicate keep settings; undo ──
await key('Escape');
await clickAt(300, 400);
await key('Control+c');
await move(700, 420);
await key('Control+v');
await clickAt(700, 420);
st = await state();
const pasted = st.doc.components.at(-1);
check('paste carries the MEGO Dual voltages', pasted.symbolId === 'eim-mego-dual' && pasted.config?.positiveVoltage === 12 && pasted.config?.negativeVoltage === -5);
await key('Control+z');
check('undo removes the pasted copy', (await state()).doc.components.length === 5);
await key('Escape');
await clickAt(560, 40);
await key('Control+d');
await move(460, 250);
await clickAt(460, 250);
st = await state();
const dupB = st.doc.components.at(-1);
check('duplicate carries the board settings', dupB.symbolId === 'eim-stepfpga-board' && dupB.config?.showPinNumbers === true && dupB.config?.showPinNames === false);
await key('Control+z');
check('undo removes the duplicate', (await state()).doc.components.length === 5, String((await state()).doc.components.length));
await key('Escape');

// Opacity 0: still selectable.
await page.evaluate((id) => {
  const s = window.__schematic.getState();
  s.commit({ ...s.doc, components: s.doc.components.map((c) => (c.id === id ? { ...c, config: { ...c.config, opacity: 0 } } : c)) }, s.doc);
}, fpga.id);
await clickAt(560, 40);
check('at 0 % opacity a board is still selectable', (await state()).selection[0] === fpga.id);
await key('Control+z');
await key('Escape');

await page.mouse.move(box.x + 5, box.y + 5);
await key('Home');
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/diagram.png` });

// ── Autosave / session recovery ──
const before = await state();
await page.waitForTimeout(900);
await page.reload();
await page.waitForFunction(() => window.__schematic.getState().doc.components.length > 0);
let after = await state();
check('autosave restores boards, MEGO Dual and their settings', canon(after.doc.components) === canon(before.doc.components) && canon(after.doc.wires) === canon(before.doc.wires) && canon(after.doc.shapes) === canon(before.doc.shapes));

// ── Save, reopen ──
const [saveDl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
const savedPath = path.join(OUT, 'boards.schematic.json');
await saveDl.saveAs(savedPath);
const saved = JSON.parse(fs.readFileSync(savedPath, 'utf8'));
check('saved file embeds all five definitions with 40 / 4 pins', ['eim-stepico-board', 'eim-stepico-block', 'eim-stepfpga-board', 'eim-stepfpga-block'].every((id) => saved.symbols[id]?.pins.length === 40) && saved.symbols['eim-mego-dual']?.pins.length === 4 && !JSON.stringify(saved.symbols).includes('"official"'));
await page.evaluate(() => window.__schematic.getState().loadDocument({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
await fc.setFiles(savedPath);
await page.waitForFunction(() => window.__schematic.getState().doc.components.length > 0);
after = await state();
check('reopened project equals the saved one', canon(after.doc.components) === canon(before.doc.components) && canon(after.doc.wires.map((w) => [w.a, w.b, w.color])) === canon(before.doc.wires.map((w) => [w.a, w.b, w.color])));
check('reopened display + 12.0 / − 5.0 and pin labels', (await compHtml(dual.id)).includes('>+ 12.0</text>') && (await compHtml(pico.id)).includes('>ADC_VREF</text>'));

// ── Export ──
await key('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("SVG")');
let [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
await dl.saveAs(`${OUT}/boards.svg`);
const svg = fs.readFileSync(`${OUT}/boards.svg`, 'utf8');
check('SVG export: pin labels, indicators, voltages, equation', svg.includes('>ADC_VREF</text>') && svg.includes('>SPI CS</text>') && svg.includes('>+ 12.0</text>') && svg.includes('>− 5.0</text>') && ['#36a353', '#dc2626', '#2878d0', '#db2777', '#ea580c', '#2563eb'].every((c) => svg.includes(`fill="${c}"`)) && /scale\([^"]*\) translate\([^"]*\)" color="#[0-9a-f]{6}" fill="currentColor"/.test(svg));
check('SVG export: no gold pads', !/#AA9266|#B19A70|#A38A5C/.test(svg));
const ids = [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
check('SVG export: element ids are unique', new Set(ids).size === ids.length, `${ids.length} ids`);
check('SVG export: self-contained (no editor ids, scripts or remote assets)', !/data-id|<script|pin-tip/.test(svg) && !/href="(?!#|data:image)/.test(svg));
await key('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("PNG")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
await dl.saveAs(`${OUT}/boards.png`);
const png = fs.readFileSync(`${OUT}/boards.png`);
check('PNG export written', png.length > 20000 && png.subarray(1, 4).toString() === 'PNG', `${png.length} bytes`);

check('no page errors', errors.length === 0, errors.join(' | '));
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
