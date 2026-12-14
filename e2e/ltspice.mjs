// EIM Schematic Lite v0.8 checks: LTspice (.asc) import (Microsoft Edge via playwright-core).
// Optional and self-contained, like the other scripts here: install with `npm install` inside e2e/.
//   node ltspice.mjs <app url> <output folder>
// Imports the test fixtures from src/import/ltspice/fixtures through the UI (More → Import
// LTspice), and checks the summary, cancel / unsaved-changes protection, mapping, connections,
// editing after import, adding EIM products, save / reopen and PNG / SVG export.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.argv[2] ?? 'http://localhost:4317/';
const OUT = process.argv[3] ?? 'output-ltspice';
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
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
// window.confirm ("discard unsaved changes?"): answered by `confirmAnswer`, and recorded.
let confirmAnswer = true;
const confirms = [];
page.on('dialog', (d) => {
  confirms.push(d.message());
  return confirmAnswer ? d.accept() : d.dismiss();
});

const results = [];
const check = (name, ok, info = '') => {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};
const state = () =>
  page.evaluate(() => {
    const s = window.__schematic.getState();
    return { doc: s.doc, dirty: s.dirty, fileName: s.fileName, dialog: s.dialog?.type ?? null, view: s.view, past: s.past.length };
  });
const comp = async (ref) => (await state()).doc.components.find((c) => c.ref === ref);
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([a], [b]) => a.localeCompare(b))) : x));
const key = (k) => page.keyboard.press(k);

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
/** Click inside the visible canvas, at a fraction of its size. */
const clickView = async (fx, fy) => {
  const x = box.x + box.width * fx;
  const y = box.y + box.height * fy;
  await page.mouse.move(x, y, { steps: 2 });
  await page.mouse.click(x, y);
};
/** World positions of a component's pins (same maths as the editor). */
const pins = (ref) =>
  page.evaluate((r) => {
    const s = window.__schematic.getState();
    const c = s.doc.components.find((k) => k.ref === r);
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
  }, ref);
/** Number of wire ends at a point. */
const endsAt = (doc, p) => doc.wires.reduce((n, w) => n + (w.a.x === p.x && w.a.y === p.y ? 1 : 0) + (w.b.x === p.x && w.b.y === p.y ? 1 : 0), 0);

async function openImport(file) {
  await page.click('[data-testid=more-menu]');
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-testid=import-ltspice]')]);
  check(`file chooser accepts .asc (${path.basename(file)})`, (await fc.element().getAttribute('accept')) === '.asc');
  await fc.setFiles(file);
  await page.waitForSelector('[role=dialog][aria-label="Import LTspice Schematic"]');
}
const count = async (id) => (await page.textContent(`[data-testid=lt-count-${id}]`)).trim();

// ── An existing, unsaved project ──
await page.click('[data-testid="sym-resistor_us"]');
await move(0, 0);
await clickAt(0, 0);
await key('Escape');
const original = await state();
check('starting project has unsaved changes', original.dirty && original.doc.components.length === 1);

// ── Malformed file: clear error, nothing changes ──
const badFile = path.join(OUT, 'not-ltspice.asc');
fs.writeFileSync(badFile, 'Hello, this is not a schematic\n');
await openImport(badFile);
check('malformed file: error shown, no Import button', (await page.textContent('[data-testid=lt-error]')).includes('must start with a "Version" line') && (await page.locator('[data-testid=lt-import]').count()) === 0);
await page.screenshot({ path: `${OUT}/01-malformed.png` });
await page.click('[data-testid=lt-cancel]');
check('malformed file: project unchanged', canon((await state()).doc) === canon(original.doc));

// ── Summary, then Cancel ──
await openImport(path.join(FIX, 'real/ce-amplifier.asc'));
check('summary: file name and complete status', (await page.textContent('[data-testid=lt-file]')) === 'ce-amplifier.asc' && (await page.getAttribute('[data-testid=lt-status]', 'data-status')) === 'complete');
check(
  'summary: counts',
  (await count('components')) === '12' && (await count('mapped')) === '12' && (await count('unsupported')) === '0' && (await count('grounds')) === '6' && (await count('labels')) === '2' && (await count('unresolved')) === '0',
  `wires ${await count('wires')}, texts ${await count('texts')}, directives ${await count('directives')}, nets ${await count('nets')}`,
);
check('summary: SPICE directives option is off by default', !(await page.isChecked('[data-testid=lt-directives]')) && (await count('directives')) === '0 of 1');
// Layout option: compact by default; every mode keeps the summary (same connections).
const sizeText = async () => (await page.textContent('[data-testid=lt-size]')).trim();
const sizes = (t) => (t.match(/(\d+) × (\d+)/g) ?? []).map((m) => m.split(' × ').map(Number));
const summary = async () => [await page.getAttribute('[data-testid=lt-status]', 'data-status'), await count('wires'), await count('nets'), await count('unresolved')].join();
const sumCompact = await summary();
const tCompact = await sizeText();
check('layout: "Compact layout slightly" is the default and shows the size reduction', (await page.inputValue('[data-testid=lt-layout]')) === 'compact' && tCompact.includes('→'), tCompact);
await page.selectOption('[data-testid=lt-layout]', 'original');
const tOriginal = await sizeText();
const sumOriginal = await summary();
await page.selectOption('[data-testid=lt-layout]', 'strong');
const tStrong = await sizeText();
const sumStrong = await summary();
const [o0] = sizes(tOriginal);
const [, c1] = sizes(tCompact);
const [, s1] = sizes(tStrong);
check('layout: original > slightly > strongly compacted, both dimensions', !tOriginal.includes('→') && c1[0] < o0[0] && c1[1] < o0[1] && s1[0] < c1[0] && s1[1] < c1[1], `${tOriginal} | ${tCompact} | ${tStrong}`);
check('layout: status, wire segments, nets and unresolved identical in every mode', sumCompact === sumOriginal && sumStrong === sumOriginal && sumOriginal.startsWith('complete'), `${sumOriginal} | ${sumCompact} | ${sumStrong}`);
await page.selectOption('[data-testid=lt-layout]', 'compact');
await page.screenshot({ path: `${OUT}/02-summary-complete.png` });
await page.click('[data-testid=lt-cancel]');
let st = await state();
check('Cancel leaves the project unchanged', canon(st.doc) === canon(original.doc) && st.dirty && st.dialog === null);

// ── Import, but decline discarding the unsaved changes ──
await openImport(path.join(FIX, 'real/ce-amplifier.asc'));
confirmAnswer = false;
await page.click('[data-testid=lt-import]');
await page.waitForTimeout(200);
st = await state();
check('unsaved changes are asked about; "no" keeps the project and the dialog', confirms.at(-1)?.includes('unsaved changes') && canon(st.doc) === canon(original.doc) && st.dialog === 'import-ltspice');

// ── Import with directives, accept ──
confirmAnswer = true;
await page.check('[data-testid=lt-directives]');
check('directive option updates the summary', (await count('directives')) === '1 of 1');
await page.click('[data-testid=lt-import]');
await page.waitForFunction(() => window.__schematic.getState().dialog === null);
await page.waitForTimeout(300);
st = await state();
check('import replaces the drawing with a new unsaved project', st.doc.components.length === 18 && st.dirty && st.fileName === 'ce-amplifier.schematic.json', `${st.doc.components.length} components incl. grounds`);
check('fit to view after import', await page.evaluate(() => {
  const s = window.__schematic.getState();
  const xs = s.doc.wires.flatMap((w) => [w.a.x, w.b.x]).map((x) => x * s.view.zoom + s.view.offsetX);
  const ys = s.doc.wires.flatMap((w) => [w.a.y, w.b.y]).map((y) => y * s.view.zoom + s.view.offsetY);
  return Math.min(...xs) >= 0 && Math.max(...xs) <= s.viewport.width && Math.min(...ys) >= 0 && Math.max(...ys) <= s.viewport.height;
}));
await page.screenshot({ path: `${OUT}/03-imported.png` });

const byRef = Object.fromEntries(st.doc.components.map((c) => [c.ref, c]));
check('resistors use the zigzag (US) symbol', ['R1', 'R2', 'RC', 'Rs', 'RL', 'RB'].every((r) => byRef[r]?.symbolId === 'resistor_us') && !st.doc.components.some((c) => c.symbolId === 'resistor_iec'));
check('mapped symbols and values', byRef.Q1?.symbolId === 'npn' && byRef.Q1.value === '2N3904' && byRef.CB?.value === '10µ' && byRef.V1?.value === 'SINE(0 50m 100) AC 1' && byRef.Vcc?.symbolId === 'vsource_dc');
check('orientation kept (Vcc is R180: + at the bottom)', byRef.Vcc.rotation === 180);
check('SPICE directive imported as text', st.doc.texts.some((t) => t.kind === 'text' && t.text === '.ac dec 100 10 1Meg'));
check('net labels and grounds', st.doc.texts.filter((t) => t.kind === 'label').map((t) => t.text).sort().join() === 'Vin,Vout' && st.doc.components.filter((c) => c.symbolId === 'gnd').length === 6);
const q = await pins('Q1');
check('wires attached to Q1 base, collector and emitter', ['B', 'C', 'E'].every((p) => endsAt(st.doc, q[p]) >= 1));
check('junction dots drawn', (await page.locator('[data-testid=canvas] circle[r="3"]').count()) >= 3);
const svgCanvas = await page.innerHTML('[data-testid=canvas]');
check('zigzag body drawn on the canvas', svgCanvas.includes('-15,0 -12.5,-5 -7.5,5'));

// ── Editing after import ──
await page.evaluate(() => {
  const s = window.__schematic.getState();
  s.setSelection([s.doc.components.find((c) => c.ref === 'Q1').id]);
});
let before = await state();
await key('r');
st = await state();
check('R rotates an imported part', (await comp('Q1')).rotation === 90 && st.past === before.past + 1);
await key('Control+z');
check('undo restores it', canon((await state()).doc) === canon(before.doc));
await key('Control+y');
check('redo', (await comp('Q1')).rotation === 90);
await key('Control+z');
await key('x');
check('X mirrors an imported part', (await comp('Q1')).mirror !== before.doc.components.find((c) => c.ref === 'Q1').mirror);
await key('Control+z');
await page.evaluate(() => {
  const s = window.__schematic.getState();
  s.setSelection([s.doc.components.find((c) => c.ref === 'RC').id]);
});
before = await state();
await key('Delete');
check('Delete removes an imported part', !(await comp('RC')));
await key('Control+z');
check('undo brings it back', canon((await state()).doc) === canon(before.doc));
// Drag Q1 by its body: the wires follow (rubber band) and stay attached.
const q1 = await comp('Q1');
const p0 = await scr(q1.x + 2, q1.y);
const p1 = await scr(q1.x + 42, q1.y);
await page.mouse.move(p0.x, p0.y);
await page.mouse.down();
await page.mouse.move(p1.x, p1.y, { steps: 8 });
await page.mouse.up();
st = await state();
const q2 = await pins('Q1');
check('drag moves the part, wires follow', (await comp('Q1')).x === q1.x + 40 && ['B', 'C', 'E'].every((p) => endsAt(st.doc, q2[p]) >= 1));
await key('Control+z');
// Properties: double-click edits the value.
const rl = await comp('RL');
const rp = await scr(rl.x, rl.y);
await page.mouse.dblclick(rp.x, rp.y);
await page.waitForSelector('[data-testid=props-value]');
await page.fill('[data-testid=props-value]', '22k');
await page.click('[data-testid=props-ok]');
await page.waitForTimeout(150);
check('Properties edits an imported value', (await comp('RL')).value === '22k');
// Copy / paste and duplicate.
await page.evaluate(() => {
  const s = window.__schematic.getState();
  s.setSelection([s.doc.components.find((c) => c.ref === 'R2').id]);
});
const n0 = (await state()).doc.components.length;
await key('Control+d');
await clickView(0.12, 0.85);
await key('Escape');
check('duplicate', (await state()).doc.components.length === n0 + 1);
await page.evaluate(() => {
  const s = window.__schematic.getState();
  s.setSelection([s.doc.components.find((c) => c.ref === 'R1').id]);
});
await key('Control+c');
await key('Control+v');
await clickView(0.2, 0.85);
await key('Escape');
check('copy and paste', (await state()).doc.components.length === n0 + 2);

// ── Add EIM products, a board and an equation to the imported circuit ──
await page.fill('[data-testid=sidebar-search]', '');
await page.click('[data-testid="sym-eim-mego"]');
await clickView(0.1, 0.15);
await key('Escape');
await page.click('[data-testid="sym-eim-stepico-board"]');
await clickView(0.9, 0.3);
await key('Escape');
await page.click('[data-testid=shapes-menu]');
await page.click('[data-testid=shape-equation]');
await page.waitForSelector('[data-testid=eq-latex]');
await page.waitForFunction(() => !document.querySelector('[data-testid=eq-preview]').textContent.includes('Loading'));
await page.selectOption('[data-testid=eq-template]', 'divider');
await page.click('[data-testid=eq-ok]');
await clickView(0.3, 0.92);
await page.waitForTimeout(200);
await key('Escape');
st = await state();
check('EIM instrument, board and equation added', st.doc.components.some((c) => c.symbolId === 'eim-mego') && st.doc.components.some((c) => c.symbolId === 'eim-stepico-board') && st.doc.shapes.some((s) => s.type === 'equation'));
await key('Home');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/04-edited.png` });

// ── Save and reopen ──
before = await state();
const [saveDl] = await Promise.all([page.waitForEvent('download'), key('Control+s')]);
check('save suggests the LTspice file name', saveDl.suggestedFilename() === 'ce-amplifier.schematic.json');
const savedPath = path.join(OUT, saveDl.suggestedFilename());
await saveDl.saveAs(savedPath);
await page.evaluate(() => window.__schematic.getState().loadDocument({ components: [], wires: [], junctions: [], texts: [], shapes: [], symbols: {} }));
const [fc] = await Promise.all([page.waitForEvent('filechooser'), key('Control+o')]);
await fc.setFiles(savedPath);
await page.waitForFunction(() => window.__schematic.getState().doc.components.length > 0);
const after = await state();
check('reopened project equals the saved one', canon(after.doc.components) === canon(before.doc.components) && canon(after.doc.wires) === canon(before.doc.wires) && canon(after.doc.texts) === canon(before.doc.texts));

// ── Export ──
await key('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("SVG")');
let [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
await dl.saveAs(`${OUT}/ce-amplifier.svg`);
const svg = fs.readFileSync(`${OUT}/ce-amplifier.svg`, 'utf8');
check('SVG export: values, labels, directive', ['>2N3904</text>', '>10µ</text>', '>Vout</text>', '>.ac dec 100 10 1Meg</text>', '>22k</text>'].every((s) => svg.includes(s)));
check('SVG export: zigzag resistors, self-contained', svg.includes('-15,0 -12.5,-5 -7.5,5') && !/data-id|<script/.test(svg) && !/href="(?!#|data:image)/.test(svg));
await key('Control+e');
await page.waitForSelector('[data-testid=export-go]');
await page.click('button:text-is("PNG")');
[dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=export-go]')]);
await dl.saveAs(`${OUT}/ce-amplifier.png`);
const png = fs.readFileSync(`${OUT}/ce-amplifier.png`);
check('PNG export written', png.length > 20000 && png.subarray(1, 4).toString() === 'PNG', `${png.length} bytes`);

// ── Partial import: unsupported component and op-amp supplies ──
await openImport(path.join(FIX, 'real/timer-555.asc'));
check('partial status and unsupported list', (await page.getAttribute('[data-testid=lt-status]', 'data-status')) === 'partial' && (await page.textContent('[data-testid=lt-unsupported]')).includes('Misc\\NE555') && (await count('unsupported')) === '1');
check('unresolved connections listed', (await page.textContent('[data-testid=lt-unresolved]')).includes('wire end(s) nearby are left unconnected'));
await page.screenshot({ path: `${OUT}/05-summary-partial.png` });
await page.click('[data-testid=lt-import]');
await page.waitForFunction(() => window.__schematic.getState().dialog === null);
st = await state();
check('placeholder drawn for the unsupported part, no pins invented', st.doc.shapes.some((s) => s.type === 'textbox' && s.label?.text.startsWith('Unsupported: Misc\\NE555')) && !st.doc.components.some((c) => c.ref === 'U1'));
await key('Home');
await page.waitForTimeout(300);
await page.screenshot({ path: `${OUT}/06-placeholder.png` });

await openImport(path.join(FIX, 'real/rectifiers.asc'));
check('op-amp supply pins reported', (await page.textContent('[data-testid=lt-unresolved]')).includes('has no V+ pin'));
await page.click('[data-testid=lt-import]');
await page.waitForFunction(() => window.__schematic.getState().dialog === null);
st = await state();
check('UTF-16 / mirrored op-amp file imported', st.doc.components.filter((c) => c.symbolId === 'opamp').length === 1 && st.doc.components.filter((c) => c.symbolId === 'diode').length === 9);

await openImport(path.join(FIX, 'real/opamp2-filters.asc'));
check('UTF-16LE file (no BOM) reads as complete', (await page.getAttribute('[data-testid=lt-status]', 'data-status')) === 'complete');
await page.click('[data-testid=lt-cancel]');

// ── Compaction keeps junctions and crossings: same dots in every layout mode ──
const dotsFor = async (mode) => {
  await openImport(path.join(FIX, 'synthetic/10-junctions-crossings.asc'));
  await page.selectOption('[data-testid=lt-layout]', mode);
  await page.click('[data-testid=lt-import]');
  await page.waitForFunction(() => window.__schematic.getState().dialog === null);
  await page.waitForTimeout(200);
  const s = await state();
  const r = await page.evaluate(() => {
    const s = window.__schematic.getState();
    return { dots: document.querySelectorAll('[data-testid=canvas] circle[r="3"]').length, wires: s.doc.wires.length };
  });
  return { ...r, w: Math.max(...s.doc.wires.flatMap((w) => [w.a.x, w.b.x])) - Math.min(...s.doc.wires.flatMap((w) => [w.a.x, w.b.x])) };
};
const dOrig = await dotsFor('original');
const dStrong = await dotsFor('strong');
await page.screenshot({ path: `${OUT}/07-junctions-strong.png` });
check('junction dots and wire count unchanged by strong compaction; drawing narrower', dOrig.dots === dStrong.dots && dOrig.dots >= 3 && dOrig.wires === dStrong.wires && dStrong.w < dOrig.w, JSON.stringify([dOrig, dStrong]));

check('no page errors', errors.length === 0, errors.join(' | '));
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} checks passed`);
await browser.close();
process.exit(failed ? 1 : 0);
