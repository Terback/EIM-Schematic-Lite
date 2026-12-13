// EIM Schematic Lite v0.8.2 checks: No Connect markers and Selected Region export
// (Microsoft Edge via playwright-core). Optional and self-contained, like the other scripts here.
//   node v082.mjs <app url> <output folder>
// Builds an acceptance drawing (an imported LTspice circuit, a second circuit with coloured
// wires, a STEPico board with several No Connect markers, a MEGO, text, an arrow and an
// equation), exercises X / undo / transforms / clipboard / autosave / save-open, then exports
// several regions at different zoom and pan positions and inspects the PNG and SVG files.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-v082';
const FIX = process.env.LT_FIXTURES ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/import/ltspice/fixtures');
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
page.on('dialog', (d) => d.accept());

const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};
const state = () =>
  page.evaluate(() => {
    const s = window.__schematic.getState();
    return { doc: s.doc, dirty: s.dirty, dialog: s.dialog, tool: s.tool, view: s.view, past: s.past.length, hover: s.hover, exportRegion: s.exportRegion };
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
  await page.mouse.move(p.x, p.y, { steps: 3 });
};
const clickAt = async (x, y) => {
  const p = await scr(x, y);
  await page.mouse.click(p.x, p.y);
};
/** Show world point (x, y) at screen fraction (fx, fy) of the canvas at a zoom. */
const look = (x, y, zoom, fx = 0.5, fy = 0.5) => setView({ zoom, offsetX: box.width * fx - x * zoom, offsetY: box.height * fy - y * zoom });
/** World pin positions (same maths as the editor: scale, mirror, then CCW rotation). */
const pinsOf = (id) =>
  page.evaluate((id) => {
    const s = window.__schematic.getState();
    const c = s.doc.components.find((k) => k.id === id);
    const sym = s.getSym(c.symbolId);
    return Object.fromEntries(
      sym.pins.map((p) => {
        let x = p.x * (c.scale ?? 1);
        const y0 = p.y * (c.scale ?? 1);
        if (c.mirror) x = -x;
        const rot = { 0: [x, y0], 90: [y0, -x], 180: [-x, -y0], 270: [-y0, x] }[c.rotation];
        return [p.id, { x: rot[0] + c.x + 0, y: rot[1] + c.y + 0 }];
      }),
    );
  }, id);
/** Centre of each drawn No Connect cross on the canvas (from its SVG path), by marker id. */
const drawnMarkers = () =>
  page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('[data-testid=canvas] path[data-id^="n"]')].map((el) => {
        const [x, y] = el.getAttribute('d').slice(1).split(/[ L]/).map(Number);
        return [el.getAttribute('data-id'), { x: x + 4, y: y + 4 }];
      }),
    ),
  );
const near = (a, b, e = 0.05) => Math.abs(a.x - b.x) <= e && Math.abs(a.y - b.y) <= e;
/** Every marker of a component is drawn exactly on its pin. */
const markersAligned = async (compId) => {
  const st = await state();
  const pins = await pinsOf(compId);
  const drawn = await drawnMarkers();
  const mine = (st.doc.noConnects ?? []).filter((m) => m.component === compId);
  return mine.length > 0 && mine.every((m) => drawn[m.id] && near(drawn[m.id], pins[m.pin]));
};
const commitDoc = (fn, arg) => page.evaluate(fn, arg);

// ════════════ Acceptance drawing ════════════
// 1. Imported LTspice circuit (default compact layout).
await page.click('[data-testid=more-menu]');
const [fc0] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid=import-ltspice]')]);
await fc0.setFiles(path.join(FIX, 'real/ce-amplifier.asc'));
await page.waitForSelector('[data-testid=lt-import]');
await page.click('[data-testid=lt-import]');
await page.waitForFunction(() => window.__schematic.getState().dialog === null);
const lt = await page.evaluate(() => {
  const s = window.__schematic.getState();
  const xs = s.doc.wires.flatMap((w) => [w.a.x, w.b.x]);
  const ys = s.doc.wires.flatMap((w) => [w.a.y, w.b.y]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
});
// 2. Second circuit (left, coloured wires), STEPico + MEGO (right), text, all through store commits.
const X2 = lt.x0 - 400;
const XB = lt.x1 + 300;
const ids = await commitDoc(([X2, XB, Y]) => {
  const s = window.__schematic.getState();
  const mk = (symbolId, x, y, ref, extra = {}) => {
    const sym = s.getSym(symbolId);
    return { id: `c_${ref.toLowerCase()}`, symbolId, name: sym.name, ref, value: sym.defaultValue, x, y, rotation: 0, mirror: false, showRef: !sym.isPower, showValue: !sym.isPower, ...extra };
  };
  const r = mk('resistor_us', X2 + 100, Y + 100, 'R90', { value: '330' });
  const led = mk('led', X2 + 200, Y + 100, 'D90');
  const v = mk('vsource_dc', X2, Y + 160, 'V90', { rotation: 0, value: '5V' });
  const board = mk('eim-stepico-board', XB, Y + 220, 'U90');
  const mego = mk('eim-mego', XB + 260, Y + 120, 'PS90');
  const doc = s.doc;
  const pw = (c) => {
    const sym = s.getSym(c.symbolId);
    return sym.pins.map((p) => ({ x: c.x + p.x, y: c.y + p.y }));
  };
  const [ra, rb] = pw(r);
  const [la, lb] = pw(led);
  const [vp, vn] = pw(v);
  const w = (a, b, color) => ({ id: `w_${Math.random().toString(36).slice(2)}`, a, b, ...(color ? { color } : {}) });
  const wires = [
    w(rb, la, '#dc2626'),
    w(vp, { x: vp.x, y: ra.y }, '#dc2626'),
    w({ x: vp.x, y: ra.y }, ra, '#dc2626'),
    w(lb, { x: lb.x + 40, y: lb.y }, '#2563eb'),
    w({ x: lb.x + 40, y: lb.y }, { x: lb.x + 40, y: vn.y + 30 }, '#2563eb'),
    w({ x: lb.x + 40, y: vn.y + 30 }, { x: vn.x, y: vn.y + 30 }, '#2563eb'),
    w({ x: vn.x, y: vn.y + 30 }, vn, '#2563eb'),
  ];
  const texts = [
    { id: 't_title2', kind: 'text', x: X2, y: Y + 20, text: 'LED indicator', size: 14, rotation: 0, bold: true },
    { id: 't_board', kind: 'text', x: XB - 60, y: Y + 20, text: 'STEPico with unused pins', size: 14, rotation: 0 },
  ];
  s.commit({ ...doc, components: [...doc.components, r, led, v, board, mego], wires: [...doc.wires, ...wires], texts: [...doc.texts, ...texts] });
  return { board: board.id, mego: mego.id, r: r.id };
}, [X2, XB, lt.y0]);
// 3. Arrow (Shapes menu, drawn with the mouse) and an equation (Math Equation dialog).
await look(X2 + 150, lt.y0 + 260, 1);
await page.click('[data-testid=shapes-menu]');
await page.click('[data-testid=shape-arrow]');
let a = await scr(X2 + 80, lt.y0 + 300);
let b = await scr(X2 + 200, lt.y0 + 300);
await page.mouse.move(a.x, a.y);
await page.mouse.down();
await page.mouse.move(b.x, b.y, { steps: 6 });
await page.mouse.up();
await key('Escape');
await page.click('[data-testid=shapes-menu]');
await page.click('[data-testid=shape-equation]');
await page.waitForSelector('[data-testid=eq-latex]');
await page.waitForFunction(() => !document.querySelector('[data-testid=eq-preview]').textContent.includes('Loading'));
await page.selectOption('[data-testid=eq-template]', 'divider');
await page.click('[data-testid=eq-ok]');
await clickAt(X2 + 120, lt.y0 + 360);
await sleep(200);
await key('Escape');
let st = await state();
check(
  'acceptance drawing: LTspice circuit, second circuit, board, instrument, coloured wires, text, arrow, equation',
  st.doc.components.length >= 17 && st.doc.shapes.some((s) => s.type === 'line' && s.arrowEnd) && st.doc.shapes.some((s) => s.type === 'equation') && st.doc.wires.some((w) => w.color === '#dc2626') && st.doc.texts.length >= 4,
  `${st.doc.components.length} parts, ${st.doc.wires.length} wires, ${st.doc.shapes.length} shapes`,
);

// ════════════ No Connect markers ════════════
const boardPins = await pinsOf(ids.board);
await look(boardPins['pin-3'].x, boardPins['pin-3'].y, 2, 0.4, 0.5);
const hoverPin = async (pin, dx = 1.2, dy = -0.8) => {
  const p = (await pinsOf(ids.board))[pin];
  await move(p.x + dx, p.y + dy);
};
await hoverPin('pin-3');
await key('x');
st = await state();
const m3 = (st.doc.noConnects ?? []).find((m) => m.pin === 'pin-3');
check('X on a board pin places a marker attached to that component and pin', st.doc.noConnects?.length === 1 && m3?.component === ids.board);
check('the marker is drawn as a cross centred exactly on the pin', await markersAligned(ids.board));
const pastAfterAdd = st.past;
await key('x');
st = await state();
check('X again on the same pin removes it (toggle)', (st.doc.noConnects ?? []).length === 0 && st.past === pastAfterAdd + 1);
await key('x');
await key('Control+z');
check('undo removes the marker again; redo restores it', (await state()).doc.noConnects.length === 0 && (await (async () => (await key('Control+y'), (await state()).doc.noConnects.length === 1))()));
for (const pin of ['pin-4', 'pin-5', 'pin-38']) {
  await hoverPin(pin);
  await key('x');
}
st = await state();
check('several markers on one board, never two on the same pin', st.doc.noConnects.length === 4 && new Set(st.doc.noConnects.map((m) => m.pin)).size === 4);
await page.screenshot({ path: `${OUT}/01-markers.png` });

// X away from pins keeps its Mirror meaning; with a selection X mirrors the selection.
const rPins = await pinsOf(ids.r);
await look((rPins['1'].x + rPins['2'].x) / 2, rPins['1'].y, 2);
await move((rPins['1'].x + rPins['2'].x) / 2, rPins['1'].y);
const before = await state();
await key('x');
st = await state();
check('X over a component body (no pin) still mirrors it', st.doc.components.find((c) => c.id === ids.r).mirror === true && st.doc.noConnects.length === before.doc.noConnects.length);
await key('Control+z');
// Connected pin: no marker.
const lt0 = st.doc.components.find((c) => c.ref === 'Q1');
const q1 = await pinsOf(lt0.id);
await look(q1.B.x, q1.B.y, 2);
await move(q1.B.x + 1, q1.B.y);
const n0 = (await state()).doc.noConnects.length;
await key('x');
await sleep(100);
check('X on a connected pin adds nothing and keeps the wires', (await state()).doc.noConnects.length === n0 && canon((await state()).doc.wires) === canon(before.doc.wires) && (await page.textContent('body')).includes('already connected'));

// Hover → select / delete a marker on its own.
await look(boardPins['pin-3'].x, boardPins['pin-3'].y, 2, 0.4, 0.5);
const p38 = (await pinsOf(ids.board))['pin-38'];
await move(p38.x + 2, p38.y + 2);
st = await state();
check('a marker can be hovered (and so selected)', st.hover?.type === 'noconnect');
await key('Delete');
check('Delete removes only the hovered marker', (await state()).doc.noConnects.length === 3 && (await state()).doc.components.some((c) => c.id === ids.board));
await key('Control+z');

// Transformations: drag (G), rotate, mirror, resize — markers stay on their pins.
const bp = await pinsOf(ids.board);
const centre = await page.evaluate((id) => window.__schematic.getState().doc.components.find((c) => c.id === id), ids.board);
await look(centre.x, centre.y, 1);
const s0 = await scr(centre.x, centre.y + 40);
const s1 = await scr(centre.x + 60, centre.y + 80);
await page.mouse.move(s0.x, s0.y);
await page.mouse.down();
await page.mouse.move(s1.x, s1.y, { steps: 8 });
await page.mouse.up();
st = await state();
check('dragging the board moves its markers with it', st.doc.components.find((c) => c.id === ids.board).x === centre.x + 60 && (await markersAligned(ids.board)), JSON.stringify(bp['pin-3']));
await move(centre.x + 60, centre.y + 80);
await key('r');
check('rotate (R) keeps markers on their pins', (await state()).doc.components.find((c) => c.id === ids.board).rotation === 90 && (await markersAligned(ids.board)));
await key('y');
check('mirror (Y) keeps markers on their pins', (await state()).doc.components.find((c) => c.id === ids.board).mirror === true && (await markersAligned(ids.board)));
await key('e');
await page.waitForSelector('[data-testid=props-size]');
await page.fill('[data-testid=props-size]', '150');
await page.click('[data-testid=props-ok]');
await sleep(150);
check('resize (150 %) keeps markers on their pins', (await state()).doc.components.find((c) => c.id === ids.board).scale === 1.5 && (await markersAligned(ids.board)));
for (let i = 0; i < 3; i++) await key('Control+z');
check('undo of resize / mirror / rotate keeps markers aligned', (await state()).doc.components.find((c) => c.id === ids.board).rotation === 0 && (await markersAligned(ids.board)));

// Duplicate and copy / paste carry the markers.
const nBoard = (await state()).doc.noConnects.length;
await page.evaluate((id) => window.__schematic.getState().setSelection([id]), ids.board);
await key('Control+d');
await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5, { steps: 3 });
await page.mouse.click(box.x + box.width * 0.8, box.y + box.height * 0.5);
await key('Escape');
st = await state();
const dupBoard = st.doc.components.filter((c) => c.symbolId === 'eim-stepico-board').find((c) => c.id !== ids.board);
check(
  'duplicate copies the markers onto the new board, aligned',
  st.doc.noConnects.length === nBoard * 2 && st.doc.noConnects.filter((m) => m.component === dupBoard?.id).length === nBoard && (await markersAligned(dupBoard.id)),
);
await page.evaluate((id) => window.__schematic.getState().setSelection([id]), dupBoard.id);
await key('Control+c');
await key('Control+v');
await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.5);
await key('Escape');
st = await state();
const pasted = st.doc.components.filter((c) => c.symbolId === 'eim-stepico-board').find((c) => c.id !== ids.board && c.id !== dupBoard.id);
check('copy / paste copies the markers too', st.doc.noConnects.filter((m) => m.component === pasted?.id).length === nBoard && (await markersAligned(pasted.id)));
// Deleting a parent removes its markers.
await page.evaluate((id) => window.__schematic.getState().setSelection([id]), pasted.id);
await key('Delete');
check('deleting a component removes its markers', !(await state()).doc.noConnects.some((m) => m.component === pasted.id));
await page.evaluate((id) => window.__schematic.getState().setSelection([id]), dupBoard.id);
await key('Delete');
await key('Escape');

// A wire attached to a marked pin removes the marker in the same undo step.
const p4 = (await pinsOf(ids.board))['pin-4'];
await look(p4.x, p4.y, 2, 0.5, 0.5);
await move(p4.x, p4.y);
const preWire = await state();
await key('w');
const end = await scr(p4.x - 60, p4.y);
await page.mouse.move(end.x, end.y, { steps: 4 });
await page.mouse.dblclick(end.x, end.y);
await key('Escape');
await key('Escape');
st = await state();
const wireAdded = st.doc.wires.length === preWire.doc.wires.length + 1;
check('drawing a wire to a marked pin removes that marker (only that one)', wireAdded && !st.doc.noConnects.some((m) => m.pin === 'pin-4') && st.doc.noConnects.length === preWire.doc.noConnects.length - 1, `${st.doc.wires.length - preWire.doc.wires.length} wire(s)`);
check('…in the same undoable operation', st.past === preWire.past + 1);
await key('Control+z');
st = await state();
check('undo brings back the marker and removes the wire; no other wire changed', st.doc.noConnects.length === preWire.doc.noConnects.length && canon(st.doc.wires) === canon(preWire.doc.wires));
await key('Control+y');
await key('Control+z');

// Autosave / recovery and save / open.
let snapshot = await state();
await sleep(900);
await page.reload();
await page.waitForFunction(() => (window.__schematic.getState().doc.noConnects ?? []).length > 0);
st = await state();
check('autosave and recovery keep the markers', canon(st.doc.noConnects) === canon(snapshot.doc.noConnects) && canon(st.doc.components) === canon(snapshot.doc.components));
await page.waitForFunction(() => Object.values(window.__schematic.getState().officialLibrary).some((s) => s.library === 'eim'));
const [saveDl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
const savedPath = path.join(OUT, 'acceptance.schematic.json');
await saveDl.saveAs(savedPath);
const saved = JSON.parse(fs.readFileSync(savedPath, 'utf8'));
check('project file stores the markers by component and pin', saved.noConnects?.length === snapshot.doc.noConnects.length && saved.noConnects.every((m) => m.component === ids.board && /^pin-\d+$/.test(m.pin)));
await page.evaluate(() => window.__schematic.getState().loadDocument({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
const [fco] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
await fco.setFiles(savedPath);
await page.waitForFunction(() => window.__schematic.getState().doc.components.length > 0);
st = await state();
check('reopened project has the same markers, drawn on their pins', canon(st.doc.noConnects) === canon(snapshot.doc.noConnects) && (await markersAligned(ids.board)));

// ════════════ Export: Entire Drawing (default) ════════════
const docBefore = canon((await state()).doc);
const pastBefore = (await state()).past;
await key('Home');
await sleep(300);
await page.screenshot({ path: `${OUT}/02-drawing.png` });
await key('Control+e');
await page.waitForSelector('[data-testid=export-go]');
check('Entire drawing is the default export area', (await page.textContent('[data-testid=export-output]')).includes('Entire drawing'));
await page.click('button:text-is("SVG")');
let [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
const fullSvg = fs.readFileSync(await dl.path(), 'utf8');
fs.writeFileSync(`${OUT}/full.svg`, fullSvg);
check('Entire drawing SVG: no clip path, includes every part and the markers', !fullSvg.includes('clipPath') && (fullSvg.match(/stroke="#2f5bd3"/g) ?? []).length === 1 && fullSvg.includes('STEPico with unused pins') && fullSvg.includes('LED indicator'));

// ════════════ Selected Region ════════════
/** Drag a rectangle on the canvas between two world points (any direction). */
const dragWorld = async (from, to) => {
  const p = await scr(from.x, from.y);
  const q = await scr(to.x, to.y);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(q.x, q.y, { steps: 8 });
  await page.mouse.up();
};
const newRegion = async () => {
  await key('Control+e');
  await page.waitForSelector('[data-testid=export-area-region]');
  await page.click('[data-testid=export-area-region]');
  if ((await state()).tool.kind !== 'region') await page.click('[data-testid=export-region-change]');
};
/** Reopen the dialog on the last region (Entire drawing is the default on every open). */
const reopenRegion = async () => {
  await key('Control+e');
  await page.waitForSelector('[data-testid=export-area-region]');
  await page.click('[data-testid=export-area-region]');
  await page.waitForSelector('[data-testid=export-region-info]');
};
const openRegion = async () => {
  await key('Control+e');
  await page.waitForSelector('[data-testid=export-area-region]');
  await page.click('[data-testid=export-area-region]');
};

// Region 1: the LED circuit, zoom 1.5, panned; dragged from bottom-right to top-left.
await look(X2 + 120, lt.y0 + 200, 1.5, 0.45, 0.5);
await openRegion();
st = await state();
check('choosing Selected region closes the dialog and enters region mode', st.dialog === null && st.tool.kind === 'region' && (await page.isVisible('[data-testid=region-bar]')) && (await page.textContent('[data-testid=tool-indicator]')) === 'Export region');
const r1a = { x: X2 + 260, y: lt.y0 + 330 };
const r1b = { x: X2 - 50, y: lt.y0 + 5 };
await dragWorld(r1a, r1b);
st = await state();
const exp1 = { x: Math.round(r1b.x), y: Math.round(r1b.y), w: Math.round(r1a.x) - Math.round(r1b.x), h: Math.round(r1a.y) - Math.round(r1b.y) };
const close = (r, e, t = 1) => Math.abs(r.x - e.x) <= t && Math.abs(r.y - e.y) <= t && Math.abs(r.w - e.w) <= t && Math.abs(r.h - e.h) <= t;
check('reverse-direction drag gives the right world rectangle (zoom 1.5, panned)', close(st.tool.rect, exp1), `${JSON.stringify(st.tool.rect)} vs ${JSON.stringify(exp1)}`);
check('region mode dims the outside and shows the border; nothing selected or changed', (await page.isVisible('[data-testid=region-mask]')) && (await page.isVisible('[data-testid=region-box]')) && canon(st.doc) === docBefore);
await page.screenshot({ path: `${OUT}/03-region-mode.png` });
// Move by dragging inside, resize by the SE handle.
const rr = st.tool.rect;
await dragWorld({ x: rr.x + rr.w / 2, y: rr.y + rr.h / 2 }, { x: rr.x + rr.w / 2 + 20, y: rr.y + rr.h / 2 + 10 });
st = await state();
check('dragging inside moves the region', close(st.tool.rect, { ...rr, x: rr.x + 20, y: rr.y + 10 }), JSON.stringify(st.tool.rect));
const r2 = st.tool.rect;
await dragWorld({ x: r2.x + r2.w, y: r2.y + r2.h }, { x: r2.x + r2.w + 30, y: r2.y + r2.h + 40 });
st = await state();
check('dragging a corner handle resizes the region', close(st.tool.rect, { ...r2, w: r2.w + 30, h: r2.h + 40 }), JSON.stringify(st.tool.rect));
// Keys that would edit the drawing do nothing in region mode.
await key('Delete');
await key('r');
await key('Control+z');
check('Delete / R / Ctrl+Z do nothing while choosing a region', canon((await state()).doc) === docBefore && (await state()).tool.kind === 'region');
// Esc leaves without exporting.
await key('Escape');
st = await state();
check('Esc leaves region mode without exporting; the drawing and history are unchanged', st.tool.kind === 'select' && st.dialog === null && canon(st.doc) === docBefore && st.past === pastBefore && st.exportRegion === null);
// Cancel button: same.
await openRegion();
await dragWorld(r1b, r1a);
await page.click('[data-testid=region-cancel]');
st = await state();
check('Cancel button leaves without exporting', st.tool.kind === 'select' && st.dialog === null && canon(st.doc) === docBefore);
// Again, then Enter → back in the dialog with the region.
await openRegion();
await dragWorld(r1b, r1a);
const chosen1 = (await state()).tool.rect;
await key('Enter');
await page.waitForSelector('[data-testid=export-region-info]');
st = await state();
check('Enter returns to the export dialog with Selected region', st.dialog?.type === 'export' && canon(st.exportRegion) === canon(chosen1) && (await page.textContent('[data-testid=export-output]')).includes('Selected region'));
// PNG at 2×, white, padding 20.
await page.click('button:text-is("PNG")');
await page.click('button:text-is("2×")');
await page.click('button:text-is("White")');
await page.$eval('input[type=range]', (el) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(el, '20');
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.screenshot({ path: `${OUT}/04-dialog-region.png` });
const outText = await page.textContent('[data-testid=export-output]');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
const png1 = fs.readFileSync(await dl.path());
fs.writeFileSync(`${OUT}/region1-led@2x.png`, png1);
const dims = (png) => ({ w: png.readUInt32BE(16), h: png.readUInt32BE(20) });
const e1 = { w: (chosen1.w + 40) * 2, h: (chosen1.h + 40) * 2 };
check('region PNG: 2× of (region + padding), not limited by the viewport', canon(dims(png1)) === canon(e1) && outText.includes(`${e1.w} × ${e1.h}`), `${JSON.stringify(dims(png1))} vs ${JSON.stringify(e1)}`);
check('region PNG file name marks the region', dl.suggestedFilename().includes('-region'));

// Region 2: the board with markers and the MEGO, at zoom 0.6, transparent SVG, padding 8.
const bc = (await state()).doc.components.find((c) => c.id === ids.board);
const mg = (await state()).doc.components.find((c) => c.id === ids.mego);
await look((bc.x + mg.x) / 2, bc.y, 0.6);
await newRegion();
const r2a = { x: bc.x - 90, y: lt.y0 - 10 };
const r2b = { x: mg.x + 70, y: bc.y + 240 };
await dragWorld(r2a, r2b);
await page.click('[data-testid=region-ok]');
await page.waitForSelector('[data-testid=export-region-info]');
const chosen2 = (await state()).exportRegion;
await page.click('button:text-is("SVG")');
await page.click('button:text-is("Transparent")');
await page.$eval('input[type=range]', (el) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(el, '8');
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
const svg2 = fs.readFileSync(await dl.path(), 'utf8');
fs.writeFileSync(`${OUT}/region2-board.svg`, svg2);
const vb2 = `viewBox="${chosen2.x - 8} ${chosen2.y - 8} ${chosen2.w + 16} ${chosen2.h + 16}"`;
check('region SVG: viewBox and size = region + padding', svg2.includes(vb2) && svg2.includes(`width="${chosen2.w + 16}" height="${chosen2.h + 16}"`), vb2);
check(
  'region SVG: one clip path of exactly the region around the whole drawing',
  svg2.includes(`<clipPath id="eim-export-region" clipPathUnits="userSpaceOnUse"><rect x="${chosen2.x}" y="${chosen2.y}" width="${chosen2.w}" height="${chosen2.h}"/>`) && svg2.includes('<g clip-path="url(#eim-export-region)">'),
);
check('region SVG: board artwork, MEGO and No Connect markers included; LED circuit left out', svg2.includes('stroke="#2f5bd3"') && svg2.includes('eim-stepico-board') && svg2.includes('eim-mego') && !svg2.includes('LED indicator') && !svg2.includes('>330<'));
check('region SVG: transparent (no background rect), vector, self-contained, unique ids', !/<rect[^>]*fill="#ffffff"\/><defs><clipPath/.test(svg2) && !/<script|href="https?:/.test(svg2) && (() => {
  const all = [...svg2.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  return new Set(all).size === all.length;
})());

// Region 3: across the middle of the LTspice circuit and the equation edge (partial objects), 3×.
await look((lt.x0 + lt.x1) / 2, (lt.y0 + lt.y1) / 2, 0.8, 0.5, 0.5);
const q1c = (await state()).doc.components.find((c) => c.ref === 'Q1');
await newRegion();
// Cuts through Q1's body and several wires.
await dragWorld({ x: q1c.x - 260, y: q1c.y - 150 }, { x: q1c.x + 8, y: q1c.y + 150 });
await key('Enter');
await page.waitForSelector('[data-testid=export-region-info]');
const chosen3 = (await state()).exportRegion;
await page.click('button:text-is("SVG")');
await page.click('button:text-is("White")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
const svg3 = fs.readFileSync(await dl.path(), 'utf8');
fs.writeFileSync(`${OUT}/region3-partial.svg`, svg3);
await key('Control+e');
check('a fresh export dialog starts on Entire drawing again', (await page.textContent('[data-testid=export-output]')).includes('Entire drawing'));
await page.click('[data-testid=export-area-region]');
await page.click('button:text-is("PNG")');
await page.click('button:text-is("3×")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
const png3 = fs.readFileSync(await dl.path());
fs.writeFileSync(`${OUT}/region3-partial@3x.png`, png3);
check('reopening the dialog keeps the chosen region; PNG 3× size', canon(dims(png3)) === canon({ w: (chosen3.w + 16) * 3, h: (chosen3.h + 16) * 3 }), JSON.stringify(dims(png3)));

// Region 4: the equation and arrow (MathJax paths), PNG transparent.
const eq = (await state()).doc.shapes.find((s) => s.type === 'equation');
await look(eq.x + eq.w / 2, eq.y, 1.2);
await newRegion();
await dragWorld({ x: eq.x - 40, y: eq.y - 90 }, { x: eq.x + eq.w * 0.6, y: eq.y + eq.h + 20 });
await key('Enter');
await page.waitForSelector('[data-testid=export-region-info]');
await page.click('button:text-is("SVG")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
const svg4 = fs.readFileSync(await dl.path(), 'utf8');
fs.writeFileSync(`${OUT}/region4-equation.svg`, svg4);
check('equation region: MathJax geometry exported as vector paths', /<path[^>]*d="M/.test(svg4) && !/<image\b/.test(svg4));
await reopenRegion();
await page.click('button:text-is("PNG")');
await page.click('button:text-is("Transparent")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
const png4 = fs.readFileSync(await dl.path());
fs.writeFileSync(`${OUT}/region4-equation.png`, png4);

// Transparent PNG really is transparent at a corner, and the white one is not.
const alphaAt = (file) =>
  page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    return g.getImageData(1, 1, 1, 1).data[3];
  }, file.toString('base64'));
check('transparent PNG has a transparent background; white PNG is opaque', (await alphaAt(png4)) === 0 && (await alphaAt(png1)) === 255);

// Nothing about the project changed after all these exports.
st = await state();
check('exports never modify the project or its history', canon(st.doc) === docBefore && st.past === pastBefore);

// Render the exported SVGs standalone (no app, no network) for inspection.
const viewer = await ctx.newPage();
viewer.on('request', (r) => !r.url().startsWith('data:') && !r.url().startsWith('about:') && requests.push(r.url()));
for (const f of ['region2-board.svg', 'region3-partial.svg', 'region4-equation.svg', 'full.svg']) {
  const svg = fs.readFileSync(`${OUT}/${f}`, 'utf8').replace(/<\?xml[^>]*>/, '');
  const vb = svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number);
  const W = 1000;
  const H = Math.round((W * vb[3]) / vb[2]);
  await viewer.setViewportSize({ width: W, height: Math.min(H, 4000) });
  await viewer.setContent(`<html><body style="margin:0;background:#e2e8f0">${svg.replace('<svg ', `<svg style="display:block;background:repeating-conic-gradient(#fff 0 25%,#f1f5f9 0 50%) 0 0/16px 16px" width="${W}" height="${H}" `)}</body></html>`);
  await viewer.screenshot({ path: `${OUT}/${f.replace('.svg', '-rendered.png')}` });
}
check('standalone SVGs render without any network request', requests.length === 0, requests.join(' '));

check('no page errors', errors.length === 0, errors.join(' | '));
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
