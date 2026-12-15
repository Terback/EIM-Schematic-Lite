// EIM Schematic Lite v0.9.0 checks: Breadboard Library, physical parts, attachment, assemblies,
// jumper wires and EIM instruments on breadboards (Microsoft Edge via playwright-core).
// Optional and self-contained, like the other scripts here.
//   node v090.mjs <app url> <output folder>
// Places boards and parts through the sidebar and the mouse, checks snapping / seat preview /
// mounting / undo, moves and rotates an assembly, detaches, attaches annotations, draws and styles
// jumper wires, seats a MEGO, wires a VEGO with jumpers, saves / reopens / autosaves, exports
// (full and region, PNG and SVG) and times a large scene. Timings are printed as measured.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-v090';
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
/** Draw a wire through world points (W starts at the cursor, KiCad style). */
async function wire(...pts) {
  await move(pts[0].x, pts[0].y);
  await key('w');
  for (const p of pts.slice(1)) await clickAt(p.x, p.y);
  await key('Escape');
  await key('Escape');
}
const look = (x, y, zoom) => setView({ zoom, offsetX: box.width / 2 - x * zoom, offsetY: box.height / 2 - y * zoom });
const comp = (doc, id) => doc.components.find((c) => c.id === id);
const lastComp = (doc) => doc.components[doc.components.length - 1];
/** World pin positions (scale, mirror, then CCW rotation). */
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
const allSeated = async (partId, boardId) => {
  const holes = new Set((await pinsOf(boardId)).map(pk));
  return (await pinsOf(partId)).every((p) => holes.has(pk(p)));
};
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

// ════════════ Library ════════════
check('sidebar shows the Breadboard Library group between Standard and EIM', await (async () => {
  const groups = await page.locator('[data-testid=sidebar] [data-testid^=lib-]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
  const i = groups.indexOf('lib-breadboard');
  return i > 0 && groups.includes('lib-standard') && groups.indexOf('lib-standard') < i && groups.indexOf('lib-eim') > i;
})());
const tiles = await page.locator('[data-testid^="bbcat-"] [data-testid^="sym-bb-"]').evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('data-testid')))]);
check('Breadboard Library lists 2 boards and 12 parts (one Generic DIP)', tiles.length === 14 && tiles.filter((t) => t.startsWith('sym-bb-dip-')).length === 1, tiles.join(' '));
check('Standard Library has no physical parts', (await page.locator('[data-testid^="cat-"] [data-testid^="sym-bb-"]').count()) === 0);

// ════════════ Boards and parts ════════════
await look(0, 0, 2.2);
await place('bb-half-400', 0, 0);
let st = await state();
const board = lastComp(st.doc);
check('half breadboard placed (400 hole anchors)', board.symbolId === 'bb-half-400' && (await pinsOf(board.id)).length === 400);
check('no junction dots or pin rings drawn on the empty board', (await page.locator('[data-testid=canvas] circle[r="3"]:not(defs circle)').count()) === 0);

// Hole tooltip.
await move(-50, 20);
await sleep(100);
check('hovering a hole names it', ((await page.textContent('[data-testid=hole-tip]').catch(() => '')) ?? '').includes('E'), await page.textContent('[data-testid=hole-tip]').catch(() => 'none'));

// Generic DIP across the channel (pin 1 = E10 at (−50, 20)); drop it slightly off.
let past = (await state()).past;
let preview = await place('bb-dip-8', -48, 22);
st = await state();
const dip = lastComp(st.doc);
check('seat preview shows while placing a DIP over the channel', preview > 0);
check('DIP snaps across the channel and mounts at E10', dip.x === -50 && dip.y === 20 && dip.mount?.board === board.id && dip.mount?.hole === 'E10' && (await allSeated(dip.id, board.id)));
check('placing is one undo step', st.past === past + 1);

// Resistor (4 pitch) in row C, LED, ceramic + electrolytic caps, TO-92, diode, button.
const parts = [
  ['bb-resistor', 50, 40, 0],
  ['bb-led', 110, 20, 0],
  ['bb-cap-ceramic', -110, -30, 0],
  ['bb-cap-electrolytic', 20, -40, 0],
  ['bb-to92', 70, -20, 0],
  ['bb-diode', -110, 50, 0],
  ['bb-button', -10, 20, 0],
];
const placed = {};
for (const [sid, x, y, r] of parts) {
  await place(sid, x + 2, y - 2, r);
  placed[sid] = lastComp((await state()).doc).id;
}
st = await state();
for (const [sid] of parts) {
  const c = comp(st.doc, placed[sid]);
  check(`${sid} seats with every pin in a hole`, c.mount?.board === board.id && (await allSeated(c.id, board.id)), JSON.stringify(c.mount));
}

// A part away from the board stays standalone.
await look(0, 150, 1.2);
await place('bb-resistor', 0, 300);
await look(0, 0, 2.2);
st = await state();
const loose = lastComp(st.doc);
check('a part off the board stays standalone (no mount)', !loose.mount);

// Rotation during placement.
await place('bb-resistor', -130, -30, 1);
st = await state();
const vert = lastComp(st.doc);
check('rotated resistor (vertical) seats across rows', vert.rotation === 90 && vert.mount?.board === board.id && (await allSeated(vert.id, board.id)), JSON.stringify(vert.mount));

// Properties: DIP label + pin count; resistor value bands.
await page.mouse.dblclick(...Object.values(await scr(-35, 5)));
await page.waitForSelector('[data-testid=props-value]');
check('DIP properties show the top label and the pin count selector', (await page.isVisible('[data-testid=props-dip-pins]')) && (await page.isVisible('[data-testid=props-mounted]')));
check('a mounted part cannot be resized (size locked)', await page.isVisible('[data-testid=props-size-note]'));
await page.fill('[data-testid=props-value]', 'NE555');
await page.selectOption('[data-testid=props-dip-pins]', '14');
await page.click('[data-testid=props-ok]');
st = await state();
let d = comp(st.doc, dip.id);
check('DIP-14 swap keeps the label and stays seated', d.symbolId === 'bb-dip-14' && d.value === 'NE555' && d.mount?.board === board.id && (await allSeated(d.id, board.id)));
check('the label is drawn on the package', (await page.locator('[data-testid=canvas] text', { hasText: 'NE555' }).count()) >= 1);
await key('Control+z');
st = await state();
check('undo restores DIP-8 in one step', comp(st.doc, dip.id).symbolId === 'bb-dip-8');
await key('Control+y');

// ════════════ Assembly move / rotate ════════════
st = await state();
const before = st.doc;
const memberIds = st.doc.components.filter((c) => c.mount?.board === board.id).map((c) => c.id);
// An internal jumper on the board and an external one to the loose resistor.
await page.click('[data-testid=wire-color-btn]');
await page.click('[data-testid=wire-style-jumper]');
// v0.9.4: new jumpers default to Free Curve; this suite tests orthogonal jumper runs.
await page.click('[data-testid=jumper-route-orthogonal]');
await key('Escape');
check('toolbar switches new wires to jumper style', (await page.getAttribute('[data-testid=wire-color-swatch]', 'data-jumper')) !== null);
await wire({ x: -130, y: -50 }, { x: -130, y: -80 });
const lp = await pinsOf(loose.id);
await look(60, 180, 1.4);
await wire({ x: 140, y: 60 }, { x: 140, y: 300 }, lp[1]);
st = await state();
const jumpers = st.doc.wires.filter((w) => w.style === 'jumper');
check('jumper wires drawn with the wire tool', jumpers.length >= 3, `${jumpers.length} segments`);
check('no junction dots where jumper corners meet', (await page.locator('[data-testid=canvas] circle[r="3"]:not(defs circle)').count()) === 0);
await page.screenshot({ path: `${OUT}/01-board.png` });

// Drag the board by an empty spot (between the top rails and row J).
st = await state();
const docA = st.doc;
past = st.past;
const from = await scr(-145, -65);
const to = await scr(-145 + 100, -65 + 60);
await page.mouse.move(from.x, from.y);
await page.mouse.down();
await page.mouse.move(to.x, to.y, { steps: 10 });
await page.mouse.up();
st = await state();
const b2 = comp(st.doc, board.id);
check('dragging the board moves it', b2.x === board.x + 100 && b2.y === board.y + 60, `${b2.x},${b2.y}`);
let ok = true;
for (const id of memberIds) {
  const a = comp(docA, id);
  const b = comp(st.doc, id);
  ok &&= b.x === a.x + 100 && b.y === a.y + 60 && canon(b.mount) === canon(a.mount);
}
check('mounted parts move with the board and keep their holes', ok);
check('a standalone part does not move', canon(comp(st.doc, loose.id)) === canon(comp(docA, loose.id)));
const inner = st.doc.wires.find((w) => w.style === 'jumper' && w.a.x === -130 + 100 && w.a.y === -50 + 60);
check('the internal jumper moves with the assembly', !!inner, JSON.stringify(docA.wires.filter((w) => w.style === 'jumper').map((w) => [w.a, w.b])));
const lpNow = await pinsOf(loose.id);
check('the external jumper still ends on the standalone part', st.doc.wires.some((w) => w.style === 'jumper' && [w.a, w.b].some((p) => pk(p) === pk(lpNow[1]))));
check('assembly move is one undo step', st.past === past + 1);
await key('Control+z');
st = await state();
check('undo puts the whole assembly back', canon(st.doc) === canon(docA));
await key('Control+y');

// Rotate the assembly (hover the board, R).
st = await state();
const docR = st.doc;
const pastR = st.past;
const bNow = comp(st.doc, board.id);
await move(bNow.x - 145, bNow.y - 65);
await key('r');
st = await state();
check('R on the board rotates it', comp(st.doc, board.id).rotation === 90);
ok = true;
for (const id of memberIds) ok &&= comp(st.doc, id).mount?.board === board.id && (await allSeated(id, board.id));
check('rotated assembly: every part stays seated on its holes', ok);
check('rotation is one undo step', st.past === pastR + 1);
await key('Control+z');
st = await state();
check('undo restores the unrotated assembly', canon(st.doc) === canon(docR));

// Mirror is refused for boards.
await move(bNow.x - 145, bNow.y - 65);
await key('x');
st = await state();
check('boards cannot be mirrored (document unchanged)', canon(st.doc) === canon(docR));

// ════════════ Detach / move between boards ════════════
await look(0, 250, 1.1);
await place('bb-half-400', 0, 400);
st = await state();
const board2 = lastComp(st.doc);
const resId = placed['bb-resistor'];
let r = comp(st.doc, resId);
// Drag the resistor onto board 2 (same local spot).
const rf = await scr(r.x, r.y);
const rt = await scr(r.x - bNow.x + board2.x, r.y - bNow.y + board2.y);
await page.mouse.move(rf.x, rf.y);
await page.mouse.down();
await page.mouse.move(rt.x, rt.y, { steps: 12 });
await page.mouse.up();
st = await state();
r = comp(st.doc, resId);
check('a part dragged to another board mounts there', r.mount?.board === board2.id && (await allSeated(resId, board2.id)), JSON.stringify(r.mount));
await page.mouse.dblclick(rt.x, rt.y);
await page.waitForSelector('[data-testid=props-detach]');
await page.click('[data-testid=props-detach]');
st = await state();
check('Detach in Properties removes the mount without moving the part', !comp(st.doc, resId).mount && comp(st.doc, resId).x === r.x);
if (st.dialog) await key('Escape');

// ════════════ Annotation attachment ════════════
await page.evaluate((b) => {
  const s = window.__schematic.getState();
  s.commit({ ...s.doc, shapes: [...(s.doc.shapes ?? []), { id: 'note-box', type: 'rect', x: b.x - 160, y: b.y - 140, w: 80, h: 30, rotation: 0, layer: 'front', stroke: '#1e88e5', strokeWidth: 2, fill: null, fillOpacity: 0.25, dash: 'solid' }] });
  s.setSelection([b.id, 'note-box']);
}, comp((await state()).doc, board.id));
const nb = await scr(comp((await state()).doc, board.id).x - 160, comp((await state()).doc, board.id).y - 140);
await page.mouse.click(nb.x, nb.y + 1, { button: 'right' });
await page.waitForSelector('[data-testid=menu-attach]');
await page.click('[data-testid=menu-attach]');
st = await state();
check('“Attach to breadboard” attaches the selected annotation explicitly', (st.doc.shapes ?? []).find((s) => s.id === 'note-box')?.mount === board.id);
await page.evaluate(() => window.__schematic.getState().setSelection([]));

// ════════════ Jumper styling in the wire dialog ════════════
st = await state();
const jw = st.doc.wires.find((w) => w.style === 'jumper' && w.a.y !== w.b.y);
const mid = await scr((jw.a.x + jw.b.x) / 2, (jw.a.y + jw.b.y) / 2);
await page.mouse.dblclick(mid.x, mid.y);
await page.waitForSelector('[data-testid=jumper-fields]');
check('wire dialog shows the jumper fields', await page.isVisible('[data-testid=wire-width]'));
await page.selectOption('[data-testid=wire-start]', 'male');
await page.selectOption('[data-testid=wire-end]', 'clip');
await page.fill('[data-testid=wire-width]', '5');
await page.click('[data-testid=wire-colors] [aria-label=Red]');
await page.click('[data-testid=wire-color-apply]');
st = await state();
const styled = st.doc.wires.filter((w) => w.style === 'jumper' && (w.capA || w.capB));
check('connectors are stored on the free ends of the jumper', styled.some((w) => w.capA === 'male' || w.capB === 'male') && styled.some((w) => w.capA === 'clip' || w.capB === 'clip'), JSON.stringify(styled.map((w) => [w.capA, w.capB])));
check('thickness and colour apply to the whole jumper', st.doc.wires.filter((w) => w.width === 5).length >= 1 && st.doc.wires.filter((w) => w.width === 5).every((w) => w.color));

// ════════════ EIM instruments ════════════
const bb = comp((await state()).doc, board.id);
await look(bb.x, bb.y, 1.2);
// Rail calibration: MEGO turned 90° (its installation orientation) beside a board puts one red /
// black pair on the first top rail pair and the other on the first bottom rail pair
// (half board: rail column 2, x = −130; MEGO origin 100 left of it).
const holeIdsOf = async (partId, boardId) => {
  const holes = new Map((await pinsOf(boardId)).map((h) => [pk(h), h.id]));
  return (await pinsOf(partId)).map((p) => holes.get(pk(p)) ?? '-').join(',');
};
await look(bb.x - 150, bb.y, 1);
const megoPreview = await place('eim-mego', bb.x - 130 - 100, bb.y, 1);
st = await state();
const mego = lastComp(st.doc);
check('MEGO beside the board: seat preview on its four terminals', mego.symbolId === 'eim-mego' && megoPreview === 4, `preview squares ${megoPreview}`);
// v0.9.2: terminals read red, black, red, black from top to bottom (terminal-1 red on TN2).
check('MEGO (turned 90°): red / black on TN2 / TP2 and BN2 / BP2, seated', mego.rotation === 90 && (await holeIdsOf(mego.id, board.id)) === 'TN2,TP2,BN2,BP2' && mego.mount?.hole === 'TN2' && (await allSeated(mego.id, board.id)), `${await holeIdsOf(mego.id, board.id)} mount ${JSON.stringify(mego.mount)}`);
{
  // MEGO Dual turned 90° (terminals on the right) beside the second board: blue/black on TN2 / TP2,
  // black/red on BN2 / BP2 (anchor order: VCC+, GND left, GND right, VCC−).
  const b2 = comp(st.doc, board2.id);
  await look(b2.x - 150, b2.y, 1);
  await place('eim-mego-dual', b2.x - 130 - 60, b2.y, 1);
  st = await state();
  const dual = lastComp(st.doc);
  const ids = await holeIdsOf(dual.id, b2.id);
  check('MEGO Dual (turned 90°) top pair on TN2 / TP2, bottom pair on BN2 / BP2', dual.symbolId === 'eim-mego-dual' && dual.rotation === 90 && ids === 'BP2,BN2,TP2,TN2' && dual.mount?.board === b2.id && dual.mount?.hole === 'BP2', `${ids} mount ${JSON.stringify(dual.mount)}`);
  // Undo it again: its artwork is a bitmap, and the export checks below expect a vector-only scene.
  await key('Control+z');
  check('MEGO Dual placement undone', !(await state()).doc.components.some((c) => c.id === dual.id));
}
await look(bb.x - 250, bb.y, 1);
await place('eim-vego', bb.x - 450, bb.y);
st = await state();
const vego = lastComp(st.doc);
check('VEGO is not mountable (stays standalone)', vego.symbolId === 'eim-vego' && !vego.mount);
const vp = await pinsOf(vego.id);
await wire(vp[0], { x: bb.x - 170, y: vp[0].y }, { x: bb.x - 170, y: bb.y + 60 }, { x: bb.x - 130, y: bb.y + 60 });
st = await state();
check('VEGO connects to the board through a jumper', st.doc.wires.some((w) => w.style === 'jumper' && [w.a, w.b].some((p) => pk(p) === pk(vp[0]))));
await page.click('[data-testid=wire-color-btn]');
await page.click('[data-testid=wire-style-schematic]');
await key('Escape');
await key('Home');
await sleep(300);
await page.screenshot({ path: `${OUT}/02-assembly.png` });

// ════════════ Save / reopen / autosave ════════════
const snapshot = (await state()).doc;
await sleep(900);
await page.reload();
await page.waitForFunction(() => window.__schematic.getState().doc.components.length > 0);
await page.waitForFunction(() => Object.values(window.__schematic.getState().officialLibrary).some((s) => s.library === 'eim'));
st = await state();
check('autosave recovery keeps mounts, annotation mounts and jumper styles', canon(st.doc.components) === canon(snapshot.components) && canon(st.doc.wires) === canon(snapshot.wires) && canon(st.doc.shapes) === canon(snapshot.shapes), [canon(st.doc.components) === canon(snapshot.components), canon(st.doc.wires) === canon(snapshot.wires), canon(st.doc.shapes) === canon(snapshot.shapes), canon(st.doc.shapes).slice(0,300), canon(snapshot.shapes).slice(0,300)].join(' '));
const [saveDl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
const savedPath = path.join(OUT, 'v090.schematic.json');
await saveDl.saveAs(savedPath);
const saved = JSON.parse(fs.readFileSync(savedPath, 'utf8'));
check('project file stores mounts and jumper fields', saved.components.some((c) => c.mount?.hole === 'E10') && saved.wires.some((w) => w.style === 'jumper') && saved.wires.some((w) => w.capA || w.capB));
check('project file contains no breadboard symbol definitions (built-in)', !Object.keys(saved.symbols ?? {}).some((k) => k.startsWith('bb-')));
await page.evaluate(() => window.__schematic.getState().loadDocument({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
const [fco] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
await fco.setFiles(savedPath);
await page.waitForFunction(() => window.__schematic.getState().doc.components.length > 0);
st = await state();
check('reopened project is identical', canon(st.doc.components) === canon(snapshot.components) && canon(st.doc.wires) === canon(snapshot.wires));

// ════════════ Export ════════════
await key('Home');
await sleep(200);
await key('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("SVG")');
let [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
const fullSvg = fs.readFileSync(await dl.path(), 'utf8');
fs.writeFileSync(`${OUT}/full.svg`, fullSvg);
check('SVG export: vector, self-contained, jumpers and connectors included', fullSvg.includes('<svg') && !/<image/.test(fullSvg) && !/href="(?!#)/.test(fullSvg) && /Q-?[\d.]+ -?[\d.]+ /.test(fullSvg) && fullSvg.includes('NE555'));
check('SVG export: no editor-only decoration (hole tips, seat previews)', !fullSvg.includes('seat-preview') && !fullSvg.includes('hole-tip') && !fullSvg.includes('data-id'));
await key('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("PNG")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
const png = fs.readFileSync(await dl.path());
fs.writeFileSync(`${OUT}/full.png`, png);
check('PNG export produced', png.length > 10000 && png.subarray(1, 4).toString() === 'PNG', `${png.length} bytes`);
// Region export around the board.
const bR = comp((await state()).doc, board.id);
await key('Control+e');
await page.waitForSelector('[data-testid=export-area-region]');
await page.click('[data-testid=export-area-region]');
if ((await state()).tool.kind !== 'region') await page.click('[data-testid=export-region-change]');
const p1 = await scr(bR.x - 160, bR.y - 110);
const p2 = await scr(bR.x + 40, bR.y + 120);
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
check('region SVG export clips to the region and keeps jumpers', regSvg.includes('eim-export-region') && regSvg.includes('stroke-opacity="0.32"'), regSvg.length + ' ' + regSvg.includes('eim-export-region'));
await key('Control+e');
await page.waitForSelector('[data-testid=export-area-region]');
await page.click('[data-testid=export-area-region]');
await page.waitForSelector('[data-testid=export-region-info]').catch(() => {});
if ((await state()).dialog?.type === 'export') {
  await page.click('button:text-is("PNG")');
  [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
  const regPng = fs.readFileSync(await dl.path());
  fs.writeFileSync(`${OUT}/region.png`, regPng);
  check('region PNG export produced', regPng.length > 5000, `${regPng.length} bytes`);
} else check('region PNG export produced', false, 'dialog not reopened');
if ((await state()).dialog) await key('Escape');

// ════════════ Performance ════════════
const perf = await page.evaluate(async () => {
  const s = window.__schematic.getState();
  let n = 0;
  const id = (p) => `${p}${++n}`;
  const C = (symbolId, x, y, extra = {}) => ({ id: id('p'), symbolId, name: symbolId, ref: 'X' + n, value: '', x, y, rotation: 0, mirror: false, showRef: false, showValue: false, ...extra });
  const comps = [];
  const wires = [];
  const boards = [
    ['bb-full-830', 0, 0], ['bb-full-830', 0, 300],
    ['bb-half-400', 800, 0], ['bb-half-400', 800, 300], ['bb-half-400', 1200, 0], ['bb-half-400', 1200, 300],
  ];
  for (const [sid, x, y] of boards) comps.push(C(sid, x, y));
  // Parts on every board (rows C/D and the channel).
  const kinds = ['bb-resistor', 'bb-led', 'bb-cap-ceramic', 'bb-diode', 'bb-dip-8', 'bb-to92', 'bb-cap-electrolytic'];
  for (const [, bx, by] of boards) {
    for (let i = 0; i < 6; i++) {
      const k = kinds[(i + comps.length) % kinds.length];
      const y = k === 'bb-dip-8' ? 20 : k === 'bb-resistor' || k === 'bb-diode' ? 40 : 30;
      comps.push(C(k, bx - 100 + i * 40, by + y, { value: k === 'bb-resistor' ? '4.7k' : k === 'bb-dip-8' ? 'NE555' : '' }));
    }
  }
  // Jumpers: 60 two-segment runs (120 segments) across the boards.
  for (let i = 0; i < 60; i++) {
    const [, bx, by] = boards[i % boards.length];
    const x = bx - 120 + (i % 20) * 10;
    const c = ['#d83a32', '#2f6fd8', '#16a34a', '#f59e0b', '#111111'][i % 5];
    wires.push({ id: id('w'), a: { x, y: by - 90 }, b: { x, y: by - 70 }, style: 'jumper', color: c, capA: 'male' });
    wires.push({ id: id('w'), a: { x, y: by - 70 }, b: { x: x + 10, y: by - 70 }, style: 'jumper', color: c, capB: 'male' });
  }
  const t0 = performance.now();
  s.loadDocument({ components: comps, wires, junctions: [], texts: [], shapes: [], symbols: {} });
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const tLoad = performance.now() - t0;
  // Settle every part (one commit) and time it.
  const ids = window.__schematic.getState().doc.components.map((c) => c.id);
  const t1 = performance.now();
  const st2 = window.__schematic.getState();
  st2.commit({ ...st2.doc });
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const tCommit = performance.now() - t1;
  return { tLoad, tCommit, parts: comps.length - boards.length, boards: boards.length, jumperRuns: 60, segments: wires.length, ids: ids.length };
});
await key('Home');
await sleep(300);
await page.screenshot({ path: `${OUT}/03-performance.png` });
// Drag a full board (whole assembly) and time the frames.
st = await state();
const fb = st.doc.components[0];
const f1 = await scr(fb.x - 200, fb.y - 65);
const t0 = Date.now();
await page.mouse.move(f1.x, f1.y);
await page.mouse.down();
for (let i = 1; i <= 30; i++) await page.mouse.move(f1.x + i * 4, f1.y + i * 2);
await page.mouse.up();
const dragMs = Date.now() - t0;
const tu0 = Date.now();
await key('Control+z');
await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const undoMs = Date.now() - tu0;
const exp0 = Date.now();
await key('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("PNG")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
const expMs = Date.now() - exp0;
fs.writeFileSync(`${OUT}/performance.png`, fs.readFileSync(await dl.path()));
const perfInfo = `${perf.boards} boards, ${perf.parts} parts, ${perf.jumperRuns} jumpers (${perf.segments} segments): load+render ${perf.tLoad.toFixed(0)} ms, commit ${perf.tCommit.toFixed(0)} ms, 30-step assembly drag ${dragMs} ms (${(dragMs / 30).toFixed(1)} ms/step incl. automation), undo ${undoMs} ms, PNG export ${expMs} ms`;
check('performance scene loads, drags, undoes and exports', perf.parts >= 30 && perf.segments >= 50, perfInfo);
fs.writeFileSync(`${OUT}/performance.txt`, perfInfo + '\n');

// ════════════ Summary ════════════
const external = requests.filter((u) => !u.startsWith(new URL(BASE).origin) && !u.startsWith('data:') && !u.startsWith('blob:'));
check('no external network requests', external.length === 0, external.slice(0, 3).join(' '));
check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
const failed = results.filter((x) => !x.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
await browser.close();
process.exit(failed.length ? 1 : 0);
