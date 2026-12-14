// EIM Schematic Lite v0.9.1 checks: four more Breadboard Library parts (Sliding Switch,
// TO-220 MOSFET, Passive Buzzer, Electret Microphone) and the MEGO / MEGO Dual rail calibration
// (Microsoft Edge via playwright-core). Optional and self-contained, like the other scripts here.
//   node v091.mjs <app url> <output folder>
// Places every new part from the sidebar onto a breadboard and off it, checks seat preview /
// mounting / undo, edits the switch position and the MOSFET label / pin letters in Properties,
// rotates, copies, pastes, duplicates, deletes, saves / reopens / autosaves and exports
// (full and region, PNG and SVG).
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-v091';
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const ctx = await browser.newContext({ viewport: { width: 1500, height: 950 }, acceptDownloads: true });
await ctx.addInitScript(() => {
  delete window.showOpenFilePicker;
  delete window.showSaveFilePicker;
});
const page = await ctx.newPage();
const errors = [];
const requests = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('request', (r) => requests.push(r.url()));
page.on('dialog', (d) => d.accept());

const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};
const state = () =>
  page.evaluate(() => {
    const s = window.__schematic.getState();
    return { doc: s.doc, dialog: s.dialog, tool: s.tool, view: s.view, past: s.past.length, selection: s.selection };
  });
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([a], [b]) => a.localeCompare(b))) : x));
const key = (k) => page.keyboard.press(k);
const sleep = (ms) => page.waitForTimeout(ms);

await page.goto(BASE);
await page.waitForFunction(() => Object.values(window.__schematic.getState().officialLibrary).some((s) => s.library === 'eim'));
await sleep(400);
const box = await page.locator('[data-testid=canvas]').boundingBox();
const setView = (v) => page.evaluate((v) => window.__schematic.getState().setView(v), v);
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
const dblAt = async (x, y) => {
  const p = await scr(x, y);
  await page.mouse.dblclick(p.x, p.y);
};
const look = (x, y, zoom) => setView({ zoom, offsetX: box.width / 2 - x * zoom, offsetY: box.height / 2 - y * zoom });
const comp = (doc, id) => doc.components.find((c) => c.id === id);
const lastComp = (doc) => doc.components[doc.components.length - 1];
const pinsOf = (id) =>
  page.evaluate((id) => {
    const s = window.__schematic.getState();
    const c = s.doc.components.find((k) => k.id === id);
    const sym = s.getSym(c.symbolId);
    return sym.pins.map((p) => {
      let x = p.x * (c.scale ?? 1);
      const y0 = p.y * (c.scale ?? 1);
      if (c.mirror) x = -x;
      const rot = { 0: [x, y0], 90: [y0, -x], 180: [-x, -y0], 270: [-y0, x] }[c.rotation];
      return { id: p.id, x: rot[0] + c.x + 0, y: rot[1] + c.y + 0 };
    });
  }, id);
const pk = (p) => `${Math.round(p.x * 100) / 100},${Math.round(p.y * 100) / 100}`;
/** Hole ids under a part's pins, in pin order ('-' = not on a hole). */
const holeIdsOf = async (partId, boardId) => {
  const holes = new Map((await pinsOf(boardId)).map((h) => [pk(h), h.id]));
  return (await pinsOf(partId)).map((p) => holes.get(pk(p)) ?? '-').join(',');
};
const compHtml = (id) => page.evaluate((id) => document.querySelector(`[data-testid=canvas] [data-id="${id}"]`)?.outerHTML ?? '', id);
const place = async (symbolId, x, y, rotations = 0) => {
  await page.click(`[data-testid="sym-${symbolId}"]`);
  for (let i = 0; i < rotations; i++) await key('r');
  await move(x + 3, y + 2);
  await move(x, y);
  const preview = await page.locator('[data-testid=seat-preview]').count();
  await clickAt(x, y);
  await key('Escape');
  return preview;
};
/** Knob x (local, from the knob rect in the scene) of a slide switch. */
const knobX = async (id) => Number(/<rect x="(-?[\d.]+)"[^>]*fill="#1f1f22"/.exec(await compHtml(id))?.[1]);

// ════════════ Library ════════════
const NEW = { 'bb-slide-switch': 'Sliding Switch (3-pin)', 'bb-mosfet-to220': 'MOSFET (TO-220, 3-pin)', 'bb-buzzer': 'Passive Buzzer (2-pin)', 'bb-microphone': 'Electret Microphone (2-pin)' };
const tiles = await page.locator('[data-testid^="bbcat-"] [data-testid^="sym-bb-"]').evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('data-testid')))]);
check('Breadboard Library lists the four new parts (14 entries)', tiles.length === 14 && Object.keys(NEW).every((id) => tiles.includes(`sym-${id}`)), tiles.join(' '));
check('Audio category holds the buzzer and the microphone', (await page.locator('[data-testid="bbcat-Audio"] [data-testid^="sym-bb-"]').count()) === 2);
check('Standard Library still has no physical parts', (await page.locator('[data-testid^="cat-"] [data-testid^="sym-bb-"]').count()) === 0);

// ════════════ Placement on a board ════════════
await look(0, 0, 2.2);
await place('bb-half-400', 0, 0);
let st = await state();
const board = lastComp(st.doc);
// Pin 1 positions: switch E10–E12, MOSFET E16–E18, buzzer H10 / H13, microphone H20 / H21.
const spots = [
  ['bb-slide-switch', -40, 20, 'E10,E11,E12'],
  ['bb-mosfet-to220', 20, 20, 'E16,E17,E18'],
  ['bb-buzzer', -50, -30, 'H10,H13'],
  ['bb-microphone', 50, -30, 'H20,H21'],
];
const ids = {};
for (const [sym, x, y, holes] of spots) {
  const past = (await state()).past;
  // Drop slightly off the holes: the part snaps onto them.
  const preview = await place(sym, x - 2, y + 3);
  st = await state();
  const c = lastComp(st.doc);
  ids[sym] = c.id;
  const got = await holeIdsOf(c.id, board.id);
  check(`${NEW[sym]}: seat preview, snaps into ${holes}, mounted, one undo step`, c.symbolId === sym && preview === holes.split(',').length && got === holes && c.mount?.board === board.id && st.past === past + 1, `preview ${preview} holes ${got} mount ${JSON.stringify(c.mount)}`);
}
await page.screenshot({ path: `${OUT}/01-placed.png` });

// Off the board: standalone.
await look(300, 0, 1.6);
for (const [sym] of spots) {
  await place(sym, 320, -60 + 40 * Object.keys(NEW).indexOf(sym));
  st = await state();
  check(`${NEW[sym]}: placed off the board stays standalone`, lastComp(st.doc).symbolId === sym && !lastComp(st.doc).mount);
}
await look(0, 0, 2.2);

// ════════════ Sliding switch: position in Properties ════════════
const sw = ids['bb-slide-switch'];
const leftX = await knobX(sw);
await dblAt(-40, 20);
await page.waitForSelector('[data-testid=props-switch]');
check('switch Properties offer Left / Right (left by default)', (await page.isChecked('[data-testid=props-switch-left]')) && !(await page.isVisible('[data-testid=props-pin-letters]')));
let past = (await state()).past;
await page.click('[data-testid=props-switch-right]');
await sleep(80);
const previewX = await knobX(sw);
check('switch position previews live', previewX > leftX, `${leftX} → ${previewX}`);
await page.click('[data-testid=props-ok]');
st = await state();
check('switch position stored as one undo step; knob drawn on the right', comp(st.doc, sw).config?.switchPosition === 'right' && st.past === past + 1 && (await knobX(sw)) > leftX && comp(st.doc, sw).mount);
await key('Control+z');
check('undo returns the knob to the left', !(await state()).doc.components.find((c) => c.id === sw).config && (await knobX(sw)) === leftX);
await key('Control+y');
check('redo moves it right again', comp((await state()).doc, sw).config?.switchPosition === 'right');

// ════════════ MOSFET: top label and pin letters ════════════
const q = ids['bb-mosfet-to220'];
check('MOSFET shows its default top label, no pin letters', (await compHtml(q)).includes('>MOSFET<') && !(await compHtml(q)).includes('>G<'));
await dblAt(20, -10);
await page.waitForSelector('[data-testid=props-pin-letters]');
check('MOSFET Properties: Top label field and a pin letter toggle (off)', (await page.textContent('form')).includes('Top label') && !(await page.isChecked('[data-testid=props-pin-letters]')));
past = (await state()).past;
await page.fill('[data-testid=props-value]', 'IRLZ34N');
await page.check('[data-testid=props-pin-letters]');
await page.click('[data-testid=props-ok]');
st = await state();
let h = await compHtml(q);
check('MOSFET label IRLZ34N and G / D / S shown (one undo step)', h.includes('>IRLZ34N<') && ['>G<', '>D<', '>S<'].every((s) => h.includes(s)) && comp(st.doc, q).config?.showPinNames === true && st.past === past + 1);
await move(20, -10);
await key('r');
st = await state();
h = await compHtml(q);
check('R rotates the MOSFET; letters stay upright', comp(st.doc, q).rotation === 90 && ['>G<', '>D<', '>S<'].every((s) => h.includes(s)) && !/rotate\(90 /.test(h));
await key('Control+z');
st = await state();
check('undo restores the seated MOSFET', comp(st.doc, q).rotation === 0 && comp(st.doc, q).mount?.hole === 'E16');

// ════════════ Board assembly, copy / paste, duplicate, delete ════════════
await key('Escape');
const beforeMove = (await state()).doc;
await move(0, 75); // board body, between rows A and the bottom rails
const a = await scr(0, 75);
await page.mouse.down();
await page.mouse.move(a.x + 60, a.y + 44, { steps: 6 });
await page.mouse.up();
st = await state();
const dx = comp(st.doc, board.id).x - comp(beforeMove, board.id).x;
const dy = comp(st.doc, board.id).y - comp(beforeMove, board.id).y;
check('dragging the board moves the four new parts with it, still seated', (dx || dy) && Object.values(ids).every((id) => comp(st.doc, id).x === comp(beforeMove, id).x + dx && comp(st.doc, id).y === comp(beforeMove, id).y + dy && comp(st.doc, id).mount), `d=${dx},${dy}`);
await key('Control+z');
st = await state();
check('undo puts the assembly back', canon(st.doc.components) === canon(beforeMove.components));

await key('Escape');
// Zoom out so every drop point below and beside the board is on screen (a click outside the
// canvas does not place a paste).
await look(60, 80, 1.2);
await clickAt(-40, 20);
await key('Control+c');
past = (await state()).past;
await move(-40, 200);
await key('Control+v');
await move(-40, 200);
await clickAt(-40, 200);
st = await state();
const pasted = st.doc.components.filter((c) => c.symbolId === 'bb-slide-switch' && c.id !== sw && c.config?.switchPosition === 'right');
check('copy / paste carries the switch position (committed as one undo step)', pasted.length === 1 && !pasted[0].mount && st.past === past + 1 && st.tool.kind === 'select', `n=${pasted.length} past ${past}→${st.past} tool ${st.tool.kind}`);
const pastedId = pasted[0]?.id;
await key('Control+z');
check('undo removes the pasted switch', !comp((await state()).doc, pastedId));
await key('Control+y');
check('redo restores it with its position', comp((await state()).doc, pastedId)?.config?.switchPosition === 'right');
await key('Escape');
await clickAt(55, -30);
past = (await state()).past;
await key('Control+d');
await move(200, 220);
await clickAt(200, 220);
st = await state();
const mics = st.doc.components.filter((c) => c.symbolId === 'bb-microphone');
check('Ctrl+D duplicates the microphone (committed as one undo step)', mics.length === 3 && st.past === past + 1 && st.tool.kind === 'select', `n=${mics.length} past ${past}→${st.past} tool ${st.tool.kind}`);
const dupId = mics[mics.length - 1].id;
await key('Control+z');
check('undo removes the duplicate', (await state()).doc.components.filter((c) => c.symbolId === 'bb-microphone').length === 2);
await key('Control+y');
check('redo restores the duplicate', !!comp((await state()).doc, dupId));
await key('Escape');
await look(0, 0, 2.2);
await clickAt(-35, -30);
const nBefore = (await state()).doc.components.length;
await key('Delete');
st = await state();
check('Delete removes the buzzer', st.doc.components.length === nBefore - 1 && !comp(st.doc, ids['bb-buzzer']));
await key('Control+z');
st = await state();
check('undo brings it back, still mounted', comp(st.doc, ids['bb-buzzer'])?.mount?.hole === 'H10');
await key('Escape');

// ════════════ MEGO / MEGO Dual rail calibration ════════════
await look(-150, 0, 1);
await place('eim-mego', -230, 0, 1);
st = await state();
const mego = lastComp(st.doc);
// v0.9.2: terminals read red, black, red, black from top to bottom (terminal-1 red on TN2).
check('MEGO turned 90° beside the board: red / black on TN2 / TP2 and BN2 / BP2, seated', mego.rotation === 90 && (await holeIdsOf(mego.id, board.id)) === 'TN2,TP2,BN2,BP2' && mego.mount?.hole === 'TN2', await holeIdsOf(mego.id, board.id));
await key('Control+z');
await place('eim-mego-dual', -190, 0, 1);
st = await state();
const dual = lastComp(st.doc);
check('MEGO Dual turned 90°: blue/black on TN2 / TP2, black/red on BN2 / BP2', dual.rotation === 90 && (await holeIdsOf(dual.id, board.id)) === 'BP2,BN2,TP2,TN2' && dual.mount?.board === board.id && dual.mount?.hole === 'BP2', `${await holeIdsOf(dual.id, board.id)} mount ${JSON.stringify(dual.mount)}`);
await key('Control+z');
st = await state();
check('both calibration placements undone', !st.doc.components.some((c) => c.symbolId.startsWith('eim-')));
await page.screenshot({ path: `${OUT}/02-edited.png` });

// ════════════ Save / reopen / autosave ════════════
const snapshot = (await state()).doc;
await sleep(900);
await page.reload();
await page.waitForFunction(() => window.__schematic.getState().doc.components.length > 0);
st = await state();
check('autosave recovery keeps the new parts, settings and mounts (pasted and duplicated ones too)', canon(st.doc.components) === canon(snapshot.components) && snapshot.components.some((c) => c.id === pastedId) && snapshot.components.some((c) => c.id === dupId));
const [saveDl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
const savedPath = path.join(OUT, 'v091.schematic.json');
await saveDl.saveAs(savedPath);
const saved = JSON.parse(fs.readFileSync(savedPath, 'utf8'));
check(
  'project file stores the switch position, MOSFET label / letters and mounts, no definitions',
  saved.components.some((c) => c.symbolId === 'bb-slide-switch' && c.config?.switchPosition === 'right' && c.mount) &&
    saved.components.some((c) => c.symbolId === 'bb-mosfet-to220' && c.value === 'IRLZ34N' && c.config?.showPinNames === true) &&
    saved.components.some((c) => c.id === pastedId && c.config?.switchPosition === 'right') &&
    saved.components.some((c) => c.id === dupId) &&
    !Object.keys(saved.symbols ?? {}).some((k) => k.startsWith('bb-')),
);
await page.evaluate(() => window.__schematic.getState().loadDocument({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
const [fco] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
await fco.setFiles(savedPath);
await page.waitForFunction(() => window.__schematic.getState().doc.components.length > 0);
st = await state();
check('reopened project is identical', canon(st.doc.components) === canon(snapshot.components));

// ════════════ Export ════════════
await key('Home');
await sleep(200);
await key('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("SVG")');
let [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
const fullSvg = fs.readFileSync(await dl.path(), 'utf8');
fs.writeFileSync(`${OUT}/full.svg`, fullSvg);
check('SVG export: vector, self-contained, knob, label and letters included', fullSvg.includes('<svg') && !/<image/.test(fullSvg) && !/href="(?!#)/.test(fullSvg) && fullSvg.includes('>IRLZ34N<') && fullSvg.includes('>G<') && fullSvg.includes('fill="#1f1f22"') && !fullSvg.includes('data-id'));
await key('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("PNG")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
const png = fs.readFileSync(await dl.path());
fs.writeFileSync(`${OUT}/full.png`, png);
check('PNG export produced', png.length > 10000 && png.subarray(1, 4).toString() === 'PNG', `${png.length} bytes`);
// Region around the left half of the board (switch and buzzer inside, MOSFET outside).
const bR = comp((await state()).doc, board.id);
await look(bR.x, bR.y, 2.2);
await key('Control+e');
await page.waitForSelector('[data-testid=export-area-region]');
await page.click('[data-testid=export-area-region]');
if ((await state()).tool.kind !== 'region') await page.click('[data-testid=export-region-change]');
const p1 = await scr(bR.x - 70, bR.y - 60);
const p2 = await scr(bR.x - 10, bR.y + 40);
await page.mouse.move(p1.x, p1.y);
await page.mouse.down();
await page.mouse.move(p2.x, p2.y, { steps: 8 });
await page.mouse.up();
await key('Enter');
await page.waitForSelector('[data-testid=export-region-info]');
await page.click('button:text-is("SVG")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
const regSvg = fs.readFileSync(await dl.path(), 'utf8');
fs.writeFileSync(`${OUT}/region.svg`, regSvg);
check('region SVG export clips to the region (switch in, MOSFET out)', regSvg.includes('eim-export-region') && regSvg.includes('fill="#1f1f22"') && !regSvg.includes('>IRLZ34N<'));
await key('Control+e');
await page.waitForSelector('[data-testid=export-area-region]');
await page.click('[data-testid=export-area-region]');
await page.waitForSelector('[data-testid=export-region-info]');
await page.click('button:text-is("PNG")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
const regPng = fs.readFileSync(await dl.path());
fs.writeFileSync(`${OUT}/region.png`, regPng);
check('region PNG export produced', regPng.length > 2000 && regPng.subarray(1, 4).toString() === 'PNG', `${regPng.length} bytes`);
await key('Escape');

const external = requests.filter((u) => !u.startsWith(new URL(BASE).origin) && !u.startsWith('data:') && !u.startsWith('blob:'));
check('no external network requests', external.length === 0, external.slice(0, 3).join(' '));
check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} passed`);
process.exit(passed === results.length ? 0 : 1);
